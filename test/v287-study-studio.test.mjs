import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,existsSync,cpSync,readFileSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {createLifeWorkbench} from '../lib/life-workbench.mjs'
import {addLifeVideoGallery,pruneLifeVideoGallery} from '../lib/life-video-gallery.mjs'
import {createColdSnapshot,verifyColdSnapshot} from '../lib/cold-state-snapshot.mjs'
import {collectBackupFiles} from '../lib/data-backup.mjs'
import {studyVisionPrompt} from '../lib/life-study-studio.mjs'
const scope='b'.repeat(16),account='a'.repeat(16),other='c'.repeat(16),bv='BV1abc234567',live=()=>true
const proposal={title:'表情速写',goal:'观察奶蛙的轮廓和表情，再试画',subject:'奶蛙'}
const ask='画个二创角色奶蛙'
const attempt={note:'先试轮廓',next:'再检查比例',work:{name:'初稿',body:'记录第一版结构'},sketch:[[[10,20],[60,30],[120,60]]]}
function setup(t,extra={}){
 const parent=mkdtempSync(join(tmpdir(),'fish-atelier-')),stateDir=join(parent,'core')
 mkdirSync(stateDir);t.after(()=>rmSync(parent,{recursive:true,force:true}))
 let clock=Date.now(),n=0
 const calls=[]
 function gallery(tag=account,video=bv){
   const id=(++n).toString(16).padStart(32,'0'),dir=join(stateDir,'vision-perception-captures',id)
   mkdirSync(dir,{recursive:true})
   const file='storyboard-01.jpg',bytes=Buffer.from([255,216,n,255,217])
   writeFileSync(join(dir,file),bytes)
   const result=addLifeVideoGallery(stateDir,{account:tag,bvid:video,verified:true,at:++clock,analysis:'示例画面可见蓝色小帽。',captures:[{id,kind:'storyboard',images:[{file,times:[2,5],gridCols:2,gridRows:1}]}]})
   assert.equal(result.ok,true)
   return {...result,bytes}
 }
 const options={stateDir,now:()=>clock,readBili:async(name,{keyword},guard)=>{
   assert.ok(guard());calls.push([name,keyword]);return {keyword,videos:[{title:'示例',bvid:bv,description:'动画练习'}]}
 },watch:async(bvid,current)=>{assert.ok(current());assert.equal(bvid,bv);return gallery().id},
 vision:async input=>{
   assert.match(studyVisionPrompt(input),/第一张/)
   calls.push(['vision',input.images.length])
   return {features:'测试特征，蓝色小帽',doubt:'局部遮挡',verdict:'similar',cell:2}
 },...extra}
 const book=createLifeWorkbench(options),read=()=>book.inspect(scope),row=()=>read().study.projects[0]
 const manage=x=>book.manage(scope,{revision:read().revision,...x},live)
 const grant=(key,enabled=true)=>manage({op:'studyPermission',key,enabled})
 const offer=()=>book.offer(scope,{platform:true,account})
 const save=(p,reserve=live)=>offer().study({kind:'study',id:row().id,...p},live,undefined,reserve)
 const image=(frame=1)=>book.image(scope,{id:row().id,revision:read().revision,frame},live)
 const enable=()=>{for(const k of ['enabled','inbox','subjects','bili','archive','sketch'])assert.ok(grant(k).ok)}
 const start=()=>{enable();return manage({op:'suggest',title:'练习',goal:'看形象',term:'奶蛙'})}
 return {parent,stateDir,book,read,row,manage,grant,offer,save,image,gallery,calls,start,enable,
   expire:()=>{clock+=13*3600000;pruneLifeVideoGallery(stateDir,account,{now:clock})}}
}
function session(t,x){
 const handlers={},tools={}
 const agent={session:{id:'main',snapshotEvents:()=>[]},ctx:{
   on:(key,fn)=>{handlers[key]=fn;return ()=>{}},systemPrompt:{section(){},context(){}},
   tools:{register(spec){tools[spec.name]=spec;return ()=>{}}}}}
 const mem=createLongTermMemory({dataDir:x.stateDir,dshHome:x.stateDir,agents:{get:()=>agent,list:()=>[agent]},
   getConfig:()=>({mainSessionId:'main',mainSessionMemoryEnabled:true}),defineTool:x=>x,
   captureRecallObservation:()=>({accountTag:account,epoch:1}),getOwnerPrivateRecognitionRecall:()=>[],
   getStudyRecognition:(query,current)=>x.book.characterRecall(scope,query,current),
   submitStudy:(args,request,current)=>x.book.fromSession(scope,args,request,current),logger:{warn(){}}})
 mem.start();t.after(()=>mem.stop())
 let i=0
 const insert=(text,kind='user')=>{
   const message={id:'m'+(++i),role:'user',source:{kind},content:[{type:'text',text}]}
   handlers['agent/inbox/inserted']({message});handlers['agent/inbox/claimed']({message,turn:i})
 }
 return {insert,submit:()=>tools.dafeiyu_study_suggest.execute(proposal,{agent}),
  end:()=>handlers['session/event'](agent.session,{type:'turn/end',data:{turn:i}}),
  recall:()=>tools.dafeiyu_life_recall.execute({query:'奶蛙',include_private_recognition:true},{agent})}
}
test('bound human suggestion through review, query, verified capture, recall, drawing, revision, cold copy and subsequent encounter',async t=>{
 const x=setup(t),main=session(t,x)
 assert.equal((await main.submit()).ok,false)
 main.insert(ask,'plugin:other');assert.equal((await main.submit()).ok,false)
 main.insert(ask);assert.equal((await main.submit()).reason,'enable-study-inbox')
 x.enable();main.insert(ask)
 const result=await main.submit();assert.equal(result.status,'pending');assert.equal(result.publicSubject,true)
 assert.equal((await main.submit()).ok,false);main.end();assert.equal((await main.submit()).ok,false)
 const id=result.id
 assert.equal((await x.save({search:{provider:'bili',index:1}})).ok,false)
 assert.deepEqual(x.calls,[])
 for(const choice of ['defer','accept'])assert.ok((await x.save({decision:{choice,why:'想找合适的时机'}})).ok)
 assert.equal((await x.save({search:{provider:'bili',index:1}})).research,'received')
 assert.deepEqual(x.calls,[['bili_search','奶蛙']])
 assert.equal((await x.save({watch:1},()=>false)).research,'deferred')
 assert.equal((await x.save({watch:1})).research,'received')
 assert.equal((await x.save({collect:1})).research,'duplicate')
 const first=x.image().jpeg
 x.expire();assert.equal(x.image().jpeg,first)
 assert.equal((await x.save({observe:{frame:1,label:'奶蛙'}})).research,'received')
 assert.equal(x.row().studyCard.verdict,'candidate')
 assert.match(x.offer().prompt,/蓝色小帽/)
 assert.equal(x.book.characterRecall(scope,'奶蛙',live).length,0)
 assert.ok(x.manage({op:'confirmCard',id}).ok)
 main.insert('奶蛙有哪些特征');const recalled=await main.recall()
 assert.match(JSON.stringify(recalled.privateRecognitions),/蓝色小帽/)
 assert.doesNotMatch(JSON.stringify(recalled),/jpeg|local-workbench|\.jpg/)
 assert.ok((await x.save(attempt)).ok)
 assert.ok((await x.save({note:'穿插练习',next:'再看侧脸'})).ok)
 assert.match(x.offer().prompt,/记录第一版结构/)
 assert.equal((await x.save({...attempt,review:'线条调整',work:{...attempt.work,base:2}})).ok,false)
 assert.ok((await x.save({...attempt,review:'眼距缩小',sketch:[[[1,1],[22,22]]],work:{...attempt.work,base:1}})).ok)
 assert.equal(x.row().artifact.version,2)
 const hist=x.book.studyHistory(scope,{id,revision:x.read().revision},live)
 assert.equal(hist.find(h=>h.number===x.row().artifact.parent).artifact.version,1)
 const snapshot=join(x.parent,'backup')
 assert.ok(createColdSnapshot({root:x.stateDir,destination:snapshot,stoppedConfirmed:true,checkStopped:()=>({ok:true})}).ok)
 assert.ok(verifyColdSnapshot(snapshot).ok)
 const copy=join(x.parent,'copy')
 cpSync(join(snapshot,'payload','local-workbench'),join(copy,'local-workbench'),{recursive:true})
 assert.equal(createLifeWorkbench({stateDir:copy}).image(scope,{id,frame:1,revision:x.read().revision},live).jpeg,first)
 assert.doesNotMatch(JSON.stringify(collectBackupFiles(x.stateDir,{})),/local-workbench|蓝色小帽/)
 x.gallery(account,'BV2abc234567')
 assert.equal((await x.save({collect:1})).research,'received')
 assert.equal((await x.save({observe:{frame:2,label:'奶蛙'}})).research,'received')
 assert.deepEqual(x.calls.at(-1),['vision',2]);assert.equal(x.row().studyCard.verdict,'similar')
 assert.equal(x.row().frames[1].via,'encounter')
 const old=x.book.characterRecall(scope,'奶蛙',live)
 x.manage({op:'pause',id});assert.equal(old.validateRecall(),false)
 assert.equal(x.book.characterRecall(scope,'奶蛙',live).length,0)
 assert.doesNotMatch(x.offer().prompt,/测试特征/)
})
test('independent grants, visible public word, adjustment and rejection without forced work',async t=>{
 const x=setup(t);x.enable();x.grant('subjects',false)
 const {id}=x.book.fromSession(scope,proposal,ask,live)
 assert.equal(x.row().term,undefined)
 assert.ok((await x.save({decision:{choice:'adjust',plan:'先观察局部',why:'只对线条好奇'}})).ok)
 assert.equal((await x.save({search:{provider:'bili',index:1}})).ok,false)
 assert.ok((await x.save({decision:{choice:'decline',why:'想先休息'}})).ok)
 assert.doesNotMatch(x.offer().prompt,/表情速写/)
 x.manage({id,op:'resume'})
 assert.equal(x.row().decision.choice,'pending')
 x.grant('inbox',false);assert.doesNotMatch(x.offer().prompt,/表情速写/)
 x.grant('subjects');x.grant('inbox')
 assert.ok(x.book.fromSession(scope,{...proposal,subject:'无关公开词'},ask,live).ok)
 assert.equal(x.row().term,undefined);assert.deepEqual(x.calls,[])
})
test('isolation, removal, corrupted copy, wrong slot, local mode and stale response',async t=>{
 const x=setup(t),{id}=x.start()
 x.gallery(other)
 assert.equal((await x.save({collect:1})).research,'unavailable')
 x.gallery();assert.equal((await x.save({collect:1})).research,'received')
 const revision=x.read().revision
 assert.throws(()=>x.book.image(other,{id,frame:1,revision},live))
 assert.throws(()=>x.book.image(scope,{id,frame:'../',revision},live))
 assert.equal((await x.book.offer(scope).study({kind:'study',id,collect:1},live)).ok,false)
 const stale=x.offer();x.grant('archive',false)
 assert.equal(stale.current(),false);assert.throws(()=>x.book.image(scope,{id,frame:1,revision},live))
 assert.doesNotMatch(x.offer().prompt,/蓝色小帽/)
 const f=x.row().frames[0],path=join(x.stateDir,'local-workbench',scope,'projects',String(id),f.hash+'.jpg')
 assert.ok(x.image().jpeg);writeFileSync(path,Buffer.from([255,216,0,255,217]))
 assert.throws(()=>x.image(),/damaged/)
 x.grant('archive');assert.equal((await x.save({observe:{frame:1,label:'奶蛙'}})).research,'unavailable')
 assert.ok(x.manage({op:'removeFrame',id,frame:1}).ok)
 assert.equal(existsSync(path),false);assert.throws(()=>x.image())
})
test('refuse linked project folders and disregard stale visual results',async t=>{
 const x=setup(t),{id}=x.start();x.gallery()
 const path=join(x.stateDir,'local-workbench',scope,'projects')
 symlinkSync(x.parent,path,'junction')
 assert.equal((await x.save({collect:1})).ok,false)
 assert.equal(x.row().frames,undefined)
 assert.equal(existsSync(join(x.parent,String(id))),false)
 const y=setup(t,{vision:async()=>{y.grant('archive',false);y.grant('archive');return {features:'错误特征',doubt:'无',verdict:'candidate'}}})
 y.start();y.gallery();await y.save({collect:1})
 assert.equal((await y.save({observe:{frame:1,label:'奶蛙'}})).reason,'revoked')
 assert.equal(y.row().studyCard,undefined)
})
test('non-drawing projects keep separate manuscript revisions and reject unchanged revisions',async t=>{
 const x=setup(t);x.grant('enabled')
 const seed={kind:'study',title:'节奏',goal:'研究停顿',note:'读一段短文',next:'再读一遍',work:{name:'练习',body:'山雨、晴风'}}
 assert.ok((await x.offer().study(seed,live)).ok)
 const p={note:'修改',review:'改标点',next:'再读',work:{...seed.work,base:1}}
 assert.equal((await x.save(p)).reason,'unchanged')
 assert.ok((await x.save({...p,work:{...p.work,body:'山雨。晴风。'}})).ok)
 assert.equal(x.row().artifact.version,2)
})

test('ordinary private planner ticks can defer, accept, search, watch, observe, create and revise without a public prompt leak',async t=>{
 const {createAutonomousPlanner}=await import('../lib/autonomous-planner.mjs')
 const {createLifeOpportunities}=await import('../lib/life-opportunities.mjs')
 const x=setup(t);x.enable()
 const main=session(t,x);main.insert(ask);const {id}=await main.submit();main.end()
 const answers=[
  {decision:{choice:'defer',why:'先休息'}},{decision:{choice:'accept',why:'好奇不同表情'}},
  {search:{provider:'bili',index:1}},{watch:1},{observe:{frame:1,label:'奶蛙'}},
  attempt,{...attempt,review:'定位眼睛',work:{...attempt.work,body:'增加眼睛细节',base:1}}
 ]
 const cfg={masterEnabled:true,lifeAgentMode:'active',mainSessionId:'home',ownerSpontaneousChatEnabled:true,
  autonomousPlannerEnabled:true,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,
  autonomousPlannerMinutes:5,autonomousPlannerDailyLimit:36,autonomousSocialAttentionDailyLimit:0,
  autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,interactionRepliesEnabled:false,homeRecommendationsEnabled:false,
  ownerContactPreset:'custom',ownerContactCooldownMinutes:1,ownerContactStartHour:0,ownerContactEndHour:24}
 let clock=new Date(2026,11,18,12).getTime(),index=0
 const now=()=>clock
 const store=createLifeOpportunities({stateDir:x.stateDir,getCredential:()=>null,getAccountTag:()=>account,getThoughtScope:()=>account,now})
 assert.ok(store.updateThoughts({accountTag:account,offered:[],updates:[{op:'retain',text:'想观察绘画里的明暗变化。'}],isCurrent:live}).ok)
 const forbidden=()=>{throw Error('unwanted external operation')}
 const planner=createAutonomousPlanner({dataDir:x.stateDir,getConfig:()=>cfg,now,getTodos:()=>[],executeRead:forbidden,updateTodo:forbidden,reflect:forbidden,
  getLifeAccountTag:()=>account,getLifeAccountGeneration:()=>1,canLifeSearchPublicTopic:live,
  getRetainedThoughts:s=>store.retainedThoughts(s),hasRetainedThoughts:s=>store.hasRetainedThoughts(s),
  updateRetainedThoughts:r=>store.updateThoughts(r),getPlatformPractice:s=>s===account?x.offer():null,
  studyAvailable:live,invokeModel:async prompt=>{
   if(!prompt.startsWith('【Life 自主选择后的私域独处】')){
     assert.doesNotMatch(prompt,/奶蛙|表情速写|蓝色小帽/)
     return JSON.stringify({action:'consider_inner_life',deepen_inner_life:true})
   }
   assert.match(prompt,/奶蛙/)
   if(index===5)assert.match(prompt,/测试特征/)
   return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',id,...answers[index++]}})
  }})
 for(let i=0;i<answers.length;i++){
   const result=await planner.tick()
   assert.equal(index,i+1,JSON.stringify(result))
   assert.equal(x.row().number,i+2,JSON.stringify(result))
   clock+=600000
 }
 assert.equal(x.row().artifact.version,2)
 assert.equal(x.row().frames.length,1)
 assert.doesNotMatch(JSON.stringify(planner.status()),/奶蛙|表情速写|蓝色小帽/)
})

test('version restoration, reference edits and material dismissal are project-scoped',async t=>{
 const x=setup(t),{id}=x.start()
 x.gallery()
 await x.save({collect:1});await x.save({observe:{frame:1,label:'奶蛙'}})
 assert.ok(x.manage({op:'confirmCard',id}).ok)
 const {reference,anchor}=x.row()
 assert.ok(x.manage({op:'guide',id,guidance:'继续练习',term:'奶蛙',reference}).ok)
 assert.equal(x.row().anchor,anchor)
 assert.ok((await x.save(attempt)).ok)
 const entry=x.row().artifact.entry
 assert.ok((await x.save({...attempt,review:'重排',work:{...attempt.work,body:'第二版',base:1}})).ok)
 x.grant('sketch',false)
 assert.equal(x.manage({op:'restoreWork',id,entry}).ok,false)
 x.grant('sketch')
 assert.ok(x.manage({op:'restoreWork',id,entry}).ok)
 assert.equal(x.row().artifact.version,3)
 assert.equal(x.row().artifact.body,attempt.work.body)
 assert.ok(x.manage({op:'removeFrame',id,frame:1}).ok)
 assert.equal(x.row().reference,undefined)
 assert.equal(x.row().artifact.version,3)
})

test('uncertain observations, cross-video receipts and full projects do not replace trusted material',async t=>{
 let x=setup(t,{watch:async()=>x.gallery(account,'BV9abc234567').id,vision:async()=>({features:'背面',doubt:'看不清',verdict:'uncertain'})})
 const {id}=x.start()
 await x.save({search:{provider:'bili',index:1}})
 assert.equal((await x.save({watch:1})).research,'unavailable')
 for(let n=0;n<8;n++){x.gallery();assert.equal((await x.save({collect:1})).research,'received')}
 x.gallery();assert.equal((await x.save({collect:1})).research,'full')
 assert.equal((await x.save({observe:{frame:1,label:'奶蛙'}})).research,'received')
 assert.equal(x.manage({op:'confirmCard',id}).ok,false)
 assert.equal(x.row().frames.length,8)
 assert.ok(x.manage({op:'dismissCard',id}).ok)
 assert.equal(x.row().studyCard,undefined)
})

test('production studio panel uses scoped preview, confirms an image and offers a real editable download',async t=>{
 const {default:vm}=await import('node:vm')
 const x=setup(t);x.start();x.gallery()
 await x.save({collect:1});await x.save({observe:{frame:1,label:'奶蛙'}})
 await x.save({...attempt,sketch:undefined})
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const block=src.slice(src.indexOf('  let studioView='),src.indexOf('  const loadWorkbench='))
 const node=(tag,text='',kind='')=>({tag,text,kind,isConnected:true,children:[],dataset:{},classList:{add(){}},listeners:{},
   appendChild(el){this.children.push(el)},replaceChildren(...items){this.children=items},
   setAttribute(key,value){this[key]=value},addEventListener(name,fn){this.listeners[name]=fn},querySelector(){return null}})
 const add=(el,...items)=>{for(const item of items)if(item)el.appendChild(item);return el}
 const root=node('main')
 const ctx={node,add,btn:(text,run)=>Object.assign(node('button',text),{run}),info:text=>node('p',text),
  workbenchWorks:root,mobileViewOnly:false,formatLocalTime:String,confirmAction:async()=>true,
  request:async(path,body)=>{
   assert.equal(path,'/local-workbench');assert.equal(body.localLifePlansRevision,'identity')
   assert.equal(body.op,'studyImage')
   return {...x.book.image(scope,body,live),localLifePlansRevision:'identity'}
  }}
 const render=vm.runInNewContext(block+'\nrenderStudy',ctx)
 const find=(p,test)=>test(p)?p:p.children.map(el=>find(el,test)).find(Boolean)
 const data=x.read()
 render(data.study,false,x.manage,live,'identity',data.revision)
 find(root,e=>e.dataset.section==='studio').listeners.click()
 const file=find(root,e=>e.download)
 assert.equal(JSON.parse(decodeURIComponent(file.href.split(',')[1])).body,attempt.work.body)
 await find(root,e=>e.text==='查看分镜 1').listeners.click()
 assert.equal(find(root,e=>e.alt==='第 1 张参考分镜').src,'data:image/jpeg;base64,'+x.image().jpeg)
 await find(root,e=>e.text==='确认形象').run()
 assert.ok(x.row().anchor)
})

test('production watch adapter binds the receipt to the selected BV and sends only verified JPEGs to the selected visual route',async t=>{
 const {default:vm}=await import('node:vm')
 const {freshVideoReplayId}=await import('../lib/life-episode-video-visual.mjs')
 const {withLifeVideoVisualLease}=await import('../lib/life-planner-atomic.mjs')
 const x=setup(t);const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const block=src.slice(src.indexOf('  const studyVisualCurrent='),src.indexOf('  const autonomousPlanner=createAutonomousPlanner('))
 const route={provider:'test',model:'demo'},cfg={visionEnabled:true}
 let reads=0,vision=0
 const ctx={cfg,live,studyVisionPrompt,createLifeWorkbench,stateDir:x.stateDir,refreshCfg(){},
   platformPracticeActive:live,platformReady:live,lifeOpportunityAccountReady:live,automaticSession:{current:live},
   accountBinding:{status:()=>({blocked:false})},trustedLifeAccountTag:()=>account,videoVisionState:{epoch:'one'},
   videoVisionCurrent:e=>cfg.visionEnabled&&e==='one',withLifeVideoVisualLease,freshVideoReplayId,
   lifeResourceScheduler:{run:async(opts,fn)=>fn(()=>{})},readActionContext:{run:(opts,fn)=>fn()},
   randomUUID:()=> 'a'.repeat(32),parseMaybeJson:r=>r,call:async(name,args)=>({keyword:args.keyword,videos:[{title:'动画',bvid:bv,description:'练习'}]}),
   executeWatchVideo:async(args,options)=>{
    reads++;assert.equal(args.bvid,bv);assert.equal(args.include_comments,false);assert.equal(args.record_session,false)
    assert.equal(options.readCurrent(),true)
    return {observationReceipt:{accountTag:account,bvid:bv,kind:'fresh',visualGalleryId:x.gallery().id}}
   },resolvedVisionMode:()=> 'independent_dsh',hostModel:()=>({}),hostSelection:()=>route,
   resolveVisionModelRoute:()=>route,resolveHostModelRoute:()=>route,hostSourceIdentity:()=> 'one',
   recordModelTask(){},instanceWork:{run:fn=>fn()},pauseableHostModels:{run:fn=>fn()},runHostModelText:async packet=>{
     vision++;assert.equal(packet.images[0].data,x.image().jpeg);assert.equal(packet.images[0].mimeType,'image/jpeg')
     assert.doesNotMatch(packet.prompt,/local-workbench|\.jpg|主人原话/)
     return JSON.stringify({features:'测试图形',verdict:'candidate',doubt:'没有侧面'})
   }}
 const book=vm.runInNewContext(block+'\nlocalWorkbench',ctx)
 const {id}=x.start()
 const save=p=>book.offer(scope,{platform:true,account}).study({kind:'study',id,...p},live,null,live)
 assert.equal((await save({search:{provider:'bili',index:1}})).research,'received')
 assert.equal((await save({watch:1})).research,'received')
 assert.equal((await save({observe:{frame:1,label:'奶蛙'}})).research,'received')
 cfg.visionEnabled=false
 assert.equal((await save({observe:{frame:1,label:'奶蛙'}})).research,'unavailable')
 assert.equal(reads,1);assert.equal(vision,1)
})
