import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,existsSync,cpSync,readFileSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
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
 function gallery(tag=account,video=bv,fixture,cid){
   const id=(++n).toString(16).padStart(32,'0'),dir=join(stateDir,'vision-perception-captures',id)
   mkdirSync(dir,{recursive:true})
   const file='storyboard-01.jpg',bytes=fixture||Buffer.from([255,216,n,255,217])
   writeFileSync(join(dir,file),bytes)
   const result=addLifeVideoGallery(stateDir,{account:tag,bvid:video,cid,verified:true,at:++clock,analysis:'示例画面可见蓝色小帽。',captures:[{id,kind:'storyboard',images:[{file,times:[2,5],gridCols:2,gridRows:1}]}]})
   assert.equal(result.ok,true)
   return {...result,bytes,cid}
 }
 const options={stateDir,now:()=>clock,readBili:async(name,{keyword},guard)=>{
   assert.ok(guard());calls.push([name,keyword]);return {keyword,videos:[{title:'示例',bvid:bv,description:'动画练习'}]}
 },watch:async(bvid,current)=>{assert.ok(current());assert.equal(bvid,bv);return gallery().id},
 vision:async input=>{
   assert.match(studyVisionPrompt(input),/第一张/)
   calls.push(['vision',input.images.length])
   return {features:'测试特征，蓝色小帽',doubt:'局部遮挡',verdict:'similar',cell:2}
 },...extra}
 const book=createLifeSkillLearning(options),read=()=>book.inspect(scope),row=()=>read().study.projects[0]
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
function session(t,x,writeSelfExperience,getAttachmentService,recallOptions={}){
 const handlers={},tools={}
 const agent={session:{id:'main',snapshotEvents:()=>[],requestHeader:()=>({config:{provider:'mock',model:'image'}})},ctx:{
   on:(key,fn)=>{handlers[key]=fn;return ()=>{}},systemPrompt:{section(){},context(){}},
   tools:{register(spec){tools[spec.name]=spec;return ()=>{}}}}}
 const mem=createLongTermMemory({dataDir:x.stateDir,dshHome:x.stateDir,agents:{get:()=>agent,list:()=>[agent]},
   getConfig:()=>({mainSessionId:'main',mainSessionMemoryEnabled:true}),defineTool:x=>x,
   captureRecallObservation:()=>({accountTag:account,epoch:1}),getOwnerPrivateRecognitionRecall:()=>[],
   getStudyRecognition:(query,current)=>query==='展示表情'?x.book.skillRecall(scope,query,current,{owner:true,stickers:true}):x.book.characterRecall(scope,query,current),
   getStudySticker:(asset,current)=>x.book.stickerFrame(scope,asset,current),
   writeSelfExperience,getAttachmentService,...recallOptions,sessionImagesEnabled:()=>x.book.sessionImagesEnabled(scope),submitStudy:(args,request,current,source)=>x.book.fromSession(scope,args,request,current,source),logger:{warn(){}}})
 mem.start();t.after(()=>mem.stop())
 let i=0
 const insert=(text,kind='user',parts=[],claimedParts=parts)=>{
   const message={id:'m'+(++i),role:'user',source:{kind},content:[{type:'text',text},...parts]}
   handlers['agent/inbox/inserted']({message});handlers['agent/inbox/claimed']({message:{...message,content:[{type:'text',text},...claimedParts]},turn:i})
 }
 return {insert,remember:args=>tools.dafeiyu_remember.execute(args,{agent}),submit:(args=proposal,signal)=>tools.dafeiyu_study_suggest.execute(args,{agent,signal}),
  end:()=>handlers['session/event'](agent.session,{type:'turn/end',data:{turn:i}}),
  share:stickerRef=>tools.dafeiyu_share_sticker.execute({stickerRef},{agent}),
  render:r=>tools.dafeiyu_share_sticker.output.render({},r),
  read:args=>tools.dafeiyu_life_recall.execute(args,{agent}),
  recall:(query='奶蛙')=>tools.dafeiyu_life_recall.execute({query,include_private_recognition:true},{agent})}
}
test('bound human suggestion through review, query, verified capture, recall, drawing, revision, cold copy and subsequent encounter',async t=>{
 const x=setup(t),main=session(t,x)
 assert.equal((await main.submit()).ok,false)
 main.insert(ask,'plugin:other');assert.equal((await main.submit()).ok,false)
 assert.ok(x.grant('enabled',false).ok)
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
 assert.equal(createLifeSkillLearning({stateDir:copy}).image(scope,{id,frame:1,revision:x.read().revision},live).jpeg,first)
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
 const {createLifeDecisionTrace}=await import('../lib/life-decision-trace.mjs')
 const trace=createLifeDecisionTrace({dataDir:x.stateDir,getAccountTag:()=>account,pluginVersion:'2.8.8-dev.42',now})
 const planner=createAutonomousPlanner({beginDecisionTrace:o=>trace.begin(o),dataDir:x.stateDir,getConfig:()=>cfg,now,getTodos:()=>[],executeRead:forbidden,updateTodo:forbidden,reflect:forbidden,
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
 const runs=trace.list().runs.map(r=>trace.get(r.id).run)
 assert.ok(runs.length&&runs.every(r=>r.pluginVersion==='2.8.8-dev.42'))
 const steps=runs.flatMap(r=>[...r.steps,...r.continuityTail])
 for(const code of ['watch-received','observe-received','bili-received'])
   assert.equal(steps.filter(s=>s.kind==='study-outcome'&&s.code===code).length,1)
 assert.doesNotMatch(JSON.stringify(steps),/奶蛙|表情速写|蓝色小帽/)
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
 const block=src.slice(src.indexOf('  let skillLearningView='),src.indexOf('  const loadSkillLearning='))
 const node=(tag,text='',kind='')=>({tag,text,kind,isConnected:true,children:[],dataset:{},classList:{add(){}},listeners:{},get options(){return this.children},prepend(el){this.children.unshift(el)},
   appendChild(el){this.children.push(el)},replaceChildren(...items){this.children=items},
   setAttribute(key,value){this[key]=value},addEventListener(name,fn){this.listeners[name]=fn},querySelector(){return null}})
 const add=(el,...items)=>{for(const item of items)if(item)el.appendChild(item);return el}
 const root=node('main')
 const ctx={$:id=>node('div',id),node,add,btn:(text,run)=>Object.assign(node('button',text),{run}),info:text=>node('p',text),
  skillLearningContent:root,mobileViewOnly:false,formatLocalTime:String,confirmAction:async()=>true,
  request:async(path,body)=>{
   assert.equal(path,'/local-skill-learning');assert.equal(body.localLifePlansRevision,'identity')
   assert.equal(body.op,'studyImage')
   return {...x.book.image(scope,body,live),localLifePlansRevision:'identity'}
  }}
 const render=vm.runInNewContext(block+'\nrenderStudy',ctx)
 const find=(p,test)=>test(p)?p:p.children.map(el=>find(el,test)).find(Boolean)
 const data=x.read()
 render({...data.study,workspaceReady:true},false,x.manage,live,'identity',data.revision)
 const filter=find(root,e=>e['aria-label']==='更多课题筛选');filter.value='unclassified';filter.listeners.change()
 find(root,e=>e.dataset.section==='records').listeners.click()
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
 const {createNativeStudyHost}=await import('../lib/study-native-host.mjs')
 const block=src.slice(src.indexOf('  const studyVisualCurrent='),src.indexOf('  const studyThoughtSettlement=createStudyThoughtSettlement('))
 const route={provider:'test',model:'demo'},cfg={visionEnabled:true}
 let reads=0,vision=0
 const {createModelInvocationJournal}=await import('../lib/model-invocation-journal.mjs')
 const modelInvocationJournal=createModelInvocationJournal({dataDir:x.stateDir,getAccountTag:()=>account})
 const ctx={cfg,live,studyVisionPrompt,createLifeSkillLearning,stateDir:x.stateDir,modelInvocationJournal,dshm:true,venvReadyNow:()=>false,refreshCfg(){},
   platformPracticeActive:live,platformReady:live,lifeOpportunityAccountReady:live,automaticSession:{current:live},
   accountBinding:{status:()=>({blocked:false})},trustedLifeAccountTag:()=>account,videoVisionState:{epoch:'one'},
   videoVisionCurrent:e=>cfg.visionEnabled&&e==='one',withLifeVideoVisualLease,freshVideoReplayId,
   lifeResourceScheduler:{run:async(opts,fn)=>fn(()=>{})},readActionContext:{run:(opts,fn)=>fn()},
   randomUUID:()=> 'a'.repeat(32),parseMaybeJson:r=>r,call:async(name,args)=>({keyword:args.keyword,videos:[{title:'动画',bvid:bv,description:'练习'}]}),
   executeWatchVideo:async(args,options)=>{
    reads++;assert.equal(args.bvid,bv);assert.equal(args.include_comments,false);assert.equal(args.record_session,false)
    assert.equal(options.readCurrent(),true)
    return {observationReceipt:{accountTag:account,bvid:bv,kind:'fresh',visualGalleryId:x.gallery().id}}
   },resolvedVisionMode:()=> 'independent_dsh',createNativeStudyHost,ctx:{effect(){} },hostAttachmentStore:()=>null,hostModel:()=>({}),hostSelection:()=>route,
   resolveVisionModelRoute:()=>route,resolveHostModelRoute:()=>route,hostSourceIdentity:()=> 'one',
   recordModelTask(){},instanceWork:{run:fn=>fn()},pauseableHostModels:{run:fn=>fn()},runHostModelText:async packet=>{
     packet.probePhase('stream');packet.onUsage({totalTokens:19})
     vision++;assert.equal(packet.images[0].data,x.image().jpeg);assert.equal(packet.images[0].mimeType,'image/jpeg')
     assert.doesNotMatch(packet.prompt,/local-workbench|\.jpg|主人原话/)
     return JSON.stringify({features:'测试图形',verdict:'candidate',doubt:'没有侧面'})
   }}
 const book=vm.runInNewContext(block+'\nlocalSkillLearning',ctx)
 const {id}=x.start()
 const save=p=>book.offer(scope,{platform:true,account}).study({kind:'study',id,...p},live,null,live)
 assert.equal((await save({search:{provider:'bili',index:1}})).research,'received')
 assert.equal((await save({watch:1})).research,'received')
 assert.equal((await save({observe:{frame:1,label:'奶蛙'}})).research,'received')
 cfg.visionEnabled=false
 assert.equal((await save({observe:{frame:1,label:'奶蛙'}})).research,'unavailable')
 assert.equal(reads,1);assert.equal(vision,1)
 assert.equal(modelInvocationJournal.usageHistory()[0].reportedTokens,19)
 assert.equal(modelInvocationJournal.recent()[0].trigger,'study')
 cfg.visionEnabled=true;cfg.visionLocalModel='qwen3.5-4b'
 const {localStudyVision}=await import('../lib/life-study-vision.mjs')
 const answer=JSON.stringify({features:'本地模型测试',verdict:'candidate',doubt:'局部遮挡'})
 Object.assign(ctx,{localStudyVision,embeddingRuntime:{withVisionRuntime:(model,fn)=>fn({model,
   signal:new AbortController().signal,request:async body=>{
    assert.equal(body.messages[0].content[1].image_url.url,'data:image/jpeg;base64,'+x.image().jpeg)
    return {choices:[{finish_reason:'stop',message:{content:answer}}]}
   }})},localVisionModels:{reviewStudyImages:async(id,prompt,images)=>{
     assert.equal(id,'qwen3.5-4b');assert.equal(images[0],x.image().jpeg);return answer
   }}})
 for(const mode of ['independent_native','independent_local']){
   ctx.resolvedVisionMode=()=>mode
   assert.equal((await save({observe:{frame:1,label:'奶蛙'}})).research,'received')
   assert.equal(x.row().studyCard.features,'本地模型测试')
 }
 ctx.localVisionModels.reviewStudyImages=async()=>{cfg.visionLocalModel='qwen3.5-2b';return answer}
 assert.equal((await save({observe:{frame:1,label:'奶蛙'}})).research,'unavailable')
 assert.equal(vision,1)
})

test('主会话看见的第一板可手动立题，同 BV 的新回放不会替代旧图',async t=>{
 const {createStudyActivity}=await import('../lib/study-session-activity.mjs')
 const {attachVideoObservationReceipt}=await import('../lib/life-episode-video-visual.mjs')
 const x=setup(t),a=createStudyActivity(),first=x.gallery()
 const value=attachVideoObservationReceipt({ok:true,bvid:bv},{proof:{bvid:bv},accountTag:account,bvid:bv,
   visual:{status:'analyzed'},visualGalleryId:first.id,frameTimesMs:[2000,5000]})
 const opts={identity:()=>scope,current:live,account,bvid:bv,name:'bili_watch_video'}
 assert.equal(await a.track(opts,async()=>value),value)
 const [event]=a.snapshot(scope)
 assert.equal(event.state,'seen');assert.ok(event.token)
 assert.equal(x.read().study.projects.length,0)
 assert.equal(a.resolve(scope,event.token,other),null)
 assert.equal(a.resolve(other,event.token,account),null)
 assert.equal(a.resolve(scope,first.id,account),null)
 const source=a.resolve(scope,event.token,account)
 const suggest=()=>x.book.manage(scope,{op:'suggest',title:proposal.title,goal:proposal.goal,replayToken:event.token,revision:x.read().revision},live,source)
 assert.ok(x.grant('enabled',false).ok)
 assert.equal(suggest().reason,'replay-expired')
 x.enable()
 x.gallery()
 assert.ok(suggest().ok)
 assert.equal(x.image().jpeg,first.bytes.toString('base64'))
 assert.deepEqual(x.row().frames[0].grid,[2,1])
 x.expire()
 assert.equal(suggest().reason,'replay-expired')
 assert.equal(x.read().study.projects.length,1)
 assert.equal(x.image().jpeg,first.bytes.toString('base64'))
})

test('视觉原图试画、自检和改稿使用原始笔迹，撤权、旧版本和无效输出不改稿',async t=>{
 const inputs=[]
 let bad=false,switched=false
 const x=setup(t,{vision:async input=>{
   inputs.push(input)
   if(switched)x.grant('visualPractice',false)
   if(input.task)return {lines:bad?[[[7,0],[258,12]]]:[[[8,12],[input.feedback?150:110,170]]],
     note:'保留帽檐曲线',review:'右侧偏短',next:'抬高右侧'}
   return {features:'测试蓝色帽子',traits:{palette:'蓝白',view:'正面',marks:'圆帽'},verdict:'candidate',cell:2,doubt:'侧脸未见'}
 }})
 const {id}=x.start(),pic=x.gallery()
 await x.save({collect:1})
 const draw={draw:{frame:1}},check={critique:{frame:1,base:1}},redraw={draw:{frame:1,base:1}}
 assert.equal((await x.save(draw)).ok,false)
 await x.save({observe:{frame:1,label:'奶蛙'}})
 assert.ok(x.manage({op:'confirmCard',id}).ok)
 assert.equal(x.row().anchorCell,2)
 assert.equal(x.row().reference.traits.palette,'蓝白')
 assert.ok(x.grant('visualPractice',false).ok)
 assert.equal((await x.save(draw)).ok,false)
 assert.ok(x.grant('visualPractice').ok)
 assert.equal((await x.save(draw,()=>false)).research,'deferred')
 assert.equal((await x.save(draw)).research,'received')
 const v1=x.row().artifact
 assert.equal(v1.version,1);assert.equal(inputs.at(-1).cell,2)
 assert.deepEqual(inputs.at(-1).images,[pic.bytes])
 assert.equal((await x.save(redraw)).ok,false)
 assert.equal((await x.save(check)).research,'received')
 const pair=inputs.at(-1)
 assert.equal(pair.images.length,2);assert.deepEqual(pair.images[0],pic.bytes)
 assert.equal(pair.images[1].toString('hex',0,8),'89504e470d0a1a0a')
 assert.match(studyVisionPrompt(pair),/第二张为实际旧稿/)
 assert.match(x.offer().prompt,/抬高右侧/)
 const {inflateSync}=await import('node:zlib')
 const png=pair.images[1],pixels=inflateSync(png.subarray(41,41+png.readUInt32BE(33)))
 assert.equal(pixels[12*258+9],0);assert.equal(pixels[12*258+200],255)
 bad=true
 assert.equal((await x.save(redraw)).research,'unavailable')
 assert.deepEqual(x.row().artifact,v1)
 bad=false
 assert.equal((await x.save(redraw)).research,'received')
 assert.equal(inputs.at(-1).feedback.next,'抬高右侧')
 assert.equal(x.row().artifact.version,2);assert.equal(x.row().artifact.parent,v1.entry)
 assert.equal(x.row().visualReview,undefined)
 assert.equal(x.row().progress.revisions,1)
 assert.equal((await x.save(check)).ok,false)
 const compare={critique:{frame:1,base:2,compare:true}}
 assert.equal((await x.save(compare)).research,'received')
 const triple=inputs.at(-1)
 assert.equal(triple.images.length,3)
 assert.deepEqual(triple.images[2],pair.images[1])
 assert.notDeepEqual(triple.images[1],pair.images[1])
 assert.match(studyVisionPrompt(triple),/直接上一稿/)
 assert.equal(x.row().visualReview.comparedEntry,v1.entry)
 assert.equal(x.row().artifact.version,2)
 const old=x.row().visualReview
 switched=true
 assert.equal((await x.save({critique:{frame:1,base:2}})).reason,'revoked')
 assert.deepEqual(x.row().visualReview,old)
 assert.ok(x.manage({op:'restoreWork',id,entry:v1.entry}).ok)
 assert.deepEqual(x.row().artifact.lines,v1.lines)
 assert.ok(x.manage({op:'removeFrame',id,frame:1}).ok)
 assert.equal(x.row().anchorCell,undefined);assert.equal(x.row().reference,undefined)
})

test('别名只用于候选检索，版本与跨题参考不自动合并，来源变化后重新核对',async t=>{
 const x=setup(t)
 const {id}=x.start()
 x.gallery()
 await x.save({collect:1});await x.save({observe:{frame:1,label:'奶蛙'}})
 assert.ok(x.manage({op:'confirmCard',id}).ok)
 const anchor=x.row().anchor
 const reference={...x.row().reference,aliases:['小白蛙'],edition:'画册甲'}
 assert.ok(x.manage({op:'guide',id,term:'',guidance:'',reference}).ok)
 assert.equal(x.row().anchor,anchor)
 assert.match(x.book.characterRecall(scope,'小白蛙',live)[0].summary,/画册甲/)
 const second=x.manage({op:'suggest',title:'画册乙',goal:'对照新版',reference:{...reference,edition:'画册乙',features:'蓝靴子'}})
 assert.ok(second.ok)
 const matches=x.book.characterRecall(scope,'小白蛙',live)
 assert.equal(matches.length,2);assert.match(matches[0].summary,/区分作品版本/)
 const exact=x.book.characterRecall(scope,'画册乙里的小白蛙',live)
 assert.equal(exact.length,1);assert.match(exact[0].summary,/蓝靴子/)
 x.gallery(account,'BV2abc234567')
 await x.save({collect:1})
 assert.equal((await x.save({observe:{frame:1,label:'其他角色',compareTo:id}})).ok,false)
 const p={kind:'study',id:second.id,observe:{frame:1,label:'小白蛙',compareTo:id}}
 assert.equal((await x.save(p)).research,'received')
 assert.deepEqual(x.calls.at(-1),['vision',2])
 assert.equal(x.row().studyCard.verdict,'similar')
 assert.equal(x.row().reference.edition,'画册乙')
 assert.ok(x.manage({op:'pause',id}).ok)
 assert.equal(matches.validateRecall(),false)
 assert.equal(x.manage({op:'confirmCard',id:second.id}).reason,'conflict')
 assert.equal((await x.save(p)).ok,false)
 assert.equal(x.book.characterRecall(other,'奶蛙',live).length,0)
})

test('同一主会话即时自述不建题，关闭联动后拒绝，不能夹带公开检索词',t=>{
 const x=setup(t);x.enable()
 const report={instant:true,title:'速写',goal:'只按字幕尝试，未取得形象'}
 assert.equal(x.book.fromSession(scope,report,ask,live).status,'instant')
 assert.equal(x.book.fromSession(scope,{...report,subject:'奶蛙'},ask,live).ok,false)
 assert.equal(x.book.fromSession(scope,report,ask,()=>false).ok,false)
 assert.equal(x.read().study.projects.length,0)
 x.grant('inbox',false)
 assert.equal(x.book.fromSession(scope,report,ask,live).reason,'enable-study-inbox')
})

test('工作台繁忙回执与观看无画面、预约失败分开',async t=>{
 const busy=async()=>{throw Object.assign(Error('private'),{code:'vision-native-runtime-busy'})}
 const x=setup(t,{watch:busy,vision:busy});x.start()
 await x.save({search:{provider:'bili',index:1}})
 assert.equal((await x.save({watch:1})).research,'busy')
 x.gallery();await x.save({collect:1})
 assert.equal((await x.save({observe:{frame:1,label:'奶蛙'}})).research,'busy')
 assert.equal(x.row().studyCard,undefined)
})

test('同版多视角由主人选择，补充不覆盖主图，移除主图解除关联而不删除其他分镜',async t=>{
 let seen=0
 const x=setup(t,{vision:async()=>({features:'戴小帽',verdict:'similar',doubt:'看不到脚',cell:2,
   traits:{view:++seen===1?'正面':'左侧面',expression:'微笑'}})})
 const {id}=x.start()
 for(const additional of [false,true]){
   x.gallery()
   assert.equal((await x.save({collect:1})).research,'received')
   assert.equal((await x.save({observe:{frame:seen+1,label:'奶蛙'}})).research,'received')
   assert.ok(x.manage({op:'confirmCard',id,additional}).ok)
 }
 const row=x.row()
 assert.equal(row.reference.traits.view,'正面')
 assert.equal(row.frames[1].portrait.traits.view,'左侧面')
 assert.match(x.book.characterRecall(scope,'奶蛙',live)[0].summary,/左侧面/)
 assert.match(x.offer().prompt,/左侧面/)
 assert.ok(x.manage({op:'removeFrame',id,frame:1}).ok)
 assert.equal(x.row().frames.length,1)
 assert.equal(x.row().frames[0].portrait,undefined)
 assert.equal(x.row().reference,undefined)
 assert.equal(x.book.characterRecall(scope,'奶蛙',live).length,0)
 assert.ok(x.image().jpeg)
})

const expressionJpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAgAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDNooor5c+gCiiigDm6KKK+6PiwooooA6SiiivhT7QKKKKAObooor7o+LCiiigD/9k=','base64')
test('voluntary expression collection reuses verified public frame, actual crop and exclusive gallery receipts',async t=>{
 const bytes=expressionJpeg
 let mode='good',calls=0,crops=0,x,original
 x=setup(t,{vision:async input=>{
   assert.equal(input.task,'collectExpression');assert.match(studyVisionPrompt(input),/真人|聊天/)
   assert.deepEqual(input.images,[original]);calls++
   return mode==='decline'?{usable:false}:mode==='bad'?{usable:true,label:'../路径',box:[0,0,900,900],cell:1}:{usable:true,label:'开心大笑',box:[10,10,950,950],cell:1}
 },cropExpression:async(input,loc,current)=>{
   assert.deepEqual(input,original);assert.deepEqual(loc,{box:[10,10,950,950],grid:[2,1],cell:1});assert.ok(current());crops++
   if(mode==='revoke')assert.ok(x.grant('archive',false).ok)
   return bytes
 }})
 assert.ok(x.start().ok)
 original=x.gallery().bytes
 assert.equal((await x.save({collect:1})).research,'received')
 assert.match(x.offer().prompt,/collectExpression/)
 assert.equal((await x.save({collectExpression:{frame:2}})).ok,false)
 const before=x.read().revision
 assert.equal((await x.save({collectExpression:{frame:1}},()=>false)).research,'deferred')
 assert.equal(x.read().revision,before+1);assert.equal(calls,0)
 mode='decline';assert.equal((await x.save({collectExpression:{frame:1}})).research,'declined');assert.equal(crops,0)
 mode='bad';assert.equal((await x.save({collectExpression:{frame:1}})).research,'unavailable');assert.equal(crops,0)
 mode='good';const saved=await x.save({collectExpression:{frame:1}})
 assert.equal(saved.research,'received');assert.equal(saved.expression.ok,true)
 assert.match(saved.expression.name,/^自主收集\/开心大笑-BV/)
 const file=join(x.stateDir,'comment-memes',saved.expression.name+'.jpg')
 assert.deepEqual(readFileSync(file),bytes)
 const {listCommentMemes}=await import('../lib/comment-meme-library.mjs')
 assert.deepEqual(listCommentMemes(join(x.stateDir,'comment-memes')).names,[saved.expression.name])
 assert.equal(x.row().lookup.provider,'collectExpression')
 const again=await x.save({collectExpression:{frame:1}});assert.equal(again.research,'duplicate');assert.equal(again.expression.name,saved.expression.name)
 mode='revoke';assert.equal((await x.save({collectExpression:{frame:1}})).ok,false)
 assert.deepEqual(listCommentMemes(join(x.stateDir,'comment-memes')).names,[saved.expression.name])
 assert.doesNotMatch(x.offer()?.prompt||'',/collectExpression:\{/);assert.equal((await x.save({collectExpression:{frame:1}})).ok,false)
})

test('without a project, fish may collect a verified recent public expression without creating a task',async t=>{
 let x,source,calls=0
 x=setup(t,{vision:async i=>{assert.deepEqual(i.images,[source]);calls++;return {usable:true,label:'快乐挥手',box:[0,0,800,800],cell:2}},
   cropExpression:async(b,{cell},current)=>{assert.deepEqual(b,source);assert.equal(cell,2);assert.ok(current());return expressionJpeg}})
 x.enable();source=x.gallery().bytes
 const offer=x.offer();assert.match(offer.prompt,/不填 id/)
 const before=x.read().revision
 const result=await offer.study({kind:'study',collectExpression:{recent:1}},live,undefined,live)
 assert.equal(result.ok,true);assert.equal(result.research,'received');assert.equal(calls,1)
 assert.equal(x.read().revision,before);assert.deepEqual(x.read().study.projects,[])
 assert.deepEqual(readFileSync(join(x.stateDir,'comment-memes',result.expression.name+'.jpg')),expressionJpeg)
 const local=x.book.offer(scope,{platform:false})
 assert.doesNotMatch(local.prompt,/collectExpression:\{/)
 assert.equal((await local.study({kind:'study',collectExpression:{recent:1}},live,undefined,live)).ok,false)
})

test('日常公开分镜可自主立题，过期和撤权不留空题，跨重启可定位、记笔记和续作',async t=>{
 const x=setup(t);x.enable();x.gallery()
 const draft={kind:'study',title:'侧面速写',goal:'试着找到面部角度',collect:1}
 const expired=x.offer();assert.match(expired.prompt,/只在核验并保存原图后立题/)
 x.expire()
 assert.equal((await expired.study(draft,live)).ok,false)
 assert.equal(x.read().study.projects.length,0)
 const g=x.gallery(),stale=x.offer();x.grant('archive',false)
 assert.equal((await stale.study(draft,live)).reason,'revoked')
 assert.equal((await x.offer().study(draft,live)).ok,false)
 x.grant('archive')
 assert.equal((await x.offer().study({...draft,note:'不能伪造练习'},live)).ok,false)
 assert.equal((await x.offer().study({...draft,collect:99},live)).ok,false)
 assert.equal(x.read().study.projects.length,0)
 const r=await x.offer().study(draft,live)
 assert.ok(r.ok,JSON.stringify(r));assert.equal(r.research,'received')
 assert.equal(x.row().origin,'self');assert.equal(x.row().step,undefined)
 assert.equal(x.image().jpeg,g.bytes.toString('base64'))
 assert.equal((await x.offer().study(draft,live)).reason,'unchanged')
 const reopened=createLifeSkillLearning({stateDir:x.stateDir,vision:async()=>({subjects:[{cell:1,box:[20,40,640,800],features:'蓝帽',doubt:'背光'}]})})
 const act=p=>reopened.offer(scope,{platform:true,account}).study({kind:'study',id:r.id,...p},live,null,live)
 assert.equal((await act({locate:{frame:1}})).research,'received')
 assert.equal(x.row().recognitionView.subjects[0].features,'蓝帽')
 assert.ok((await act(attempt)).ok)
 assert.equal(x.row().progress.attempts,1);assert.equal(x.row().frames.length,1)
 assert.deepEqual(reopened.offerStudyStart(scope).overview,{open:1,invitations:0,attempts:1,questions:0,methods:0,revisitable:0,untried:0,pictured:0,works:1,unsorted:1})
})
test('用已登记别名确认同版新主图保留名称、版本和别名',async t=>{
 const x=setup(t);const {id}=x.start()
 const reference={label:'奶蛙',edition:'画册甲',features:'浅色的帽子',aliases:['小白蛙']}
 assert.ok(x.manage({op:'guide',id,term:'',guidance:'',reference}).ok)
 x.gallery();await x.save({collect:1});await x.save({observe:{frame:1,label:'小白蛙'}})
 assert.equal(x.manage({op:'confirmCard',id}).ok,true)
 assert.deepEqual(x.row().reference,{...reference,features:'测试特征，蓝色小帽'})
 assert.equal(x.row().anchor,x.row().frames[0].hash)
})

test('private standalone expression records its own receipt and a duplicate is not a second success',async t=>{
 const {createAutonomousPlanner}=await import('../lib/autonomous-planner.mjs')
 const {createLifeOpportunities}=await import('../lib/life-opportunities.mjs')
 const x=setup(t,{vision:async()=>({usable:true,label:'快乐挥手',box:[0,0,800,800],cell:2}),
   cropExpression:async()=>expressionJpeg})
 x.enable();x.gallery()
 const cfg={masterEnabled:true,lifeAgentMode:'active',mainSessionId:'home',ownerSpontaneousChatEnabled:true,
  autonomousPlannerEnabled:true,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,
  autonomousPlannerMinutes:5,autonomousPlannerDailyLimit:36,autonomousSocialAttentionDailyLimit:0,
  autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,interactionRepliesEnabled:false,homeRecommendationsEnabled:false,
  ownerContactPreset:'custom',ownerContactCooldownMinutes:1,ownerContactStartHour:0,ownerContactEndHour:24}
 let clock=new Date(2026,11,18,12).getTime()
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
   return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',collectExpression:{recent:1}}})
  }})
 for(const [state,expression] of [['saved','received'],['unchanged','duplicate']]){
   const result=await planner.tick()
   assert.deepEqual(planner.inspectLocalPractice(account),{at:clock,state,expression},JSON.stringify(result))
   assert.equal(planner.inspectLocalPractice(other),null)
   clock+=600000
 }
 assert.deepEqual(x.read().study.projects,[])
})

test('同句指定版本只限定同名候选，英文别名可跨大小写和全角查询',t=>{
 const x=setup(t);x.enable();x.grant('inbox')
 for(const [label,edition,alias] of [['青蛙','原版','Frog'],['青蛙','新版','Frog'],['白兔','绘本','Bunny']]){
   assert.ok(x.manage({op:'suggest',title:edition,goal:'比较轮廓',reference:{label,edition,aliases:[alias],features:'圆眼睛'}}).ok)
 }
 const result=x.book.characterRecall(scope,'新版ＦＲＯＧ和bunny',live)
 assert.equal(result.length,2)
 assert.match(JSON.stringify(result),/白兔/);assert.doesNotMatch(JSON.stringify(result),/原版/)
 x.grant('inbox',false);assert.equal(result.validateRecall(),false)
})

const tiny='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGl8AAAAASUVORK5CYII='
const picture={type:'image',mimeType:'image/png',data:tiny}
const learning={memory_kind:'learning',text:'主人更新了奶蛙的画册参考，第二版换了帽子。',tags:['奶蛙','绘画参考'],importance:0.7}
const reference={reference_label:'奶蛙',reference_features:'第二版戴黄橙色小帽，第一版的围巾已去掉。',save_image:true}
const recorded=async()=>({experienceReceipt:{episode:{stage:'clear',id:'private',sameSummary:true,sameTags:true}}})
test('主会话 learning 和真实课题各有回执，图不入模型，确认后学习与主会话使用同一版本',async t=>{
 const x=setup(t),main=session(t,x,recorded)
 x.enable();x.grant('sessionImages')
 main.insert('这是两只奶蛙的图','user',[picture])
 const receipt=await main.remember({...learning,...reference})
 assert.equal(receipt.ok,true);assert.equal(receipt.study?.imageState,'stored',JSON.stringify(receipt))
 assert.equal(receipt.study.referenceState,'needs-review');assert.equal(receipt.study.publicSubject,false)
 assert.equal(x.read().cognition.count,0);assert.equal(x.row().decision.choice,'pending')
 assert.equal(x.row().sessionCandidate.label,'奶蛙');assert.equal(x.row().term,undefined)
 assert.equal((await main.submit()).ok,false);assert.equal(x.read().study.projects.length,1)
 const id=x.row().id,revision=x.read().revision
 assert.doesNotMatch(JSON.stringify(x.read())+x.offer().prompt,/iVBOR|owner-.*png/)
 assert.match(x.offer().prompt,/pendingDescription/)
 assert.equal(x.book.ownerImage(scope,{id,revision},live).data,tiny)
 assert.throws(()=>x.book.ownerImage(other,{id,revision},live))
 assert.throws(()=>x.book.ownerImage(scope,{id,revision},()=>false))
 assert.equal((await x.save({decision:{choice:'accept',why:'想练习画小帽'}})).ok,true)
 assert.equal(x.read().cognition.count,0)
 assert.equal(x.book.characterRecall(scope,'奶蛙',live).length,0)
 assert.ok(x.manage({op:'guide',id,reference:x.row().sessionCandidate,term:'',guidance:''}).ok)
 assert.equal(x.read().cognition.count,1);assert.equal(x.row().sessionCandidate,undefined)
 assert.equal(x.read().cognition.profiles[0].confidence,'text-reference')
 assert.match(x.offer().prompt,/黄橙色/);assert.match(JSON.stringify(await main.recall()),/黄橙色/)
 assert.throws(()=>x.book.ownerImage(scope,{id,revision},live))
 const dir=join(x.parent,'snapshot')
 assert.ok(createColdSnapshot({root:x.stateDir,destination:dir,stoppedConfirmed:true,checkStopped:()=>({ok:true})}).ok)
 assert.ok(verifyColdSnapshot(dir).ok)
 const restored=createLifeSkillLearning({stateDir:join(dir,'payload')})
 assert.equal(restored.ownerImage(scope,{id,revision:x.read().revision},live).data,tiny)
 assert.doesNotMatch(JSON.stringify(collectBackupFiles(x.stateDir,{})),/local-workbench|黄橙色/)
 const file=join(x.stateDir,'local-workbench',scope,'projects',String(id),'owner-'+x.row().ownerPicture.hash+'.png')
 assert.ok(existsSync(file))
 x.grant('sessionImages',false)
 assert.throws(()=>x.book.ownerImage(scope,{id,revision:x.read().revision},live))
 assert.ok(x.manage({op:'removeOwnerImage',id}).ok)
 assert.equal(existsSync(file),false);assert.equal(x.read().cognition.count,1)
})
test('只发 learning 的旧调用：图像联动撤权有效，附件编号不当作图，支持随后人工补图',async t=>{
 const x=setup(t),main=session(t,x,recorded);x.enable();x.grant('sessionImages',false)
 main.insert(ask,'user',[picture]);const first=await main.remember(learning)
 assert.ok(first.ok);assert.equal(first.study.reason,'enable-session-images');assert.equal(x.read().study.projects.length,0)
 assert.ok((await main.submit()).ok,'关闭自动联动不会消费主人主动提议机会')
 x.grant('sessionImages')
 main.insert(ask,'user',[picture]);const original=(await main.remember(learning)).study
 assert.equal(original.imageState,'stored')
 main.insert(ask,'user',[{type:'image',attachment:{attachmentId:'opaque',mediaType:'image/png'}}])
 const second=await main.remember(learning)
 assert.equal(second.study.imageState,'unavailable')
 const id=second.study.id
 assert.equal(second.study.imageIssue,'attachment-only')
 assert.equal(id,original.id);assert.equal(x.read().study.projects.length,1)
 assert.equal(x.row().otherPictures,undefined);assert.equal(x.row().reference,undefined)
 assert.equal(x.book.ownerImage(scope,{id,revision:x.read().revision},live).data,tiny)
 assert.ok(x.manage({op:'removeOwnerImage',id}).ok)
 assert.equal(x.row().ownerPicture,undefined)
 assert.equal(x.manage({op:'ownerImage',id,data:'file:///tmp/invalid'}).ok,false)
 assert.ok(x.manage({op:'ownerImage',id,data:tiny}).ok)
 assert.equal(x.manage({op:'ownerImage',id,data:tiny}).ok,false)
 assert.equal(x.book.ownerImage(scope,{id,revision:x.read().revision},live).data,tiny)
})
test('未确认经历、过期轮次、内部来源均不能带出新课题，旧图片不可复用',async t=>{
 const x=setup(t),main=session(t,x,async()=>({experienceReceipt:{queued:true}}));x.enable();x.grant('sessionImages')
 main.insert(ask,'user',[picture]);assert.equal((await main.remember({...learning,...reference})).ok,false)
 main.end();assert.equal((await main.submit()).ok,false)
 main.insert(ask,'plugin:other',[picture]);assert.equal((await main.submit()).ok,false)
 assert.equal(x.read().study.projects.length,0)
 for(const parts of [[],[picture,picture],[{...picture,data:'broken'}]]){
  main.insert(ask,'user',parts)
  assert.equal((await main.submit({...proposal,...reference})).imageState,'unavailable')
 }
 main.insert(ask,'user',[picture],[])
 assert.equal((await main.submit({...proposal,...reference})).imageState,'unavailable')
 main.insert(ask,'user',[picture])
 assert.equal((await main.submit({...proposal,...reference,data:tiny})).ok,false)
 assert.ok(x.read().study.projects.every(r=>!r.ownerPicture))
})
test('同一消息回放不重复建题，补图权限、内容损坏和过期修订各自独立',t=>{
 const x=setup(t);x.enable()
 x.grant('sessionImages',false)
 const args={...proposal,...reference},source={key:'a'.repeat(64),data:tiny}
 const r=x.book.fromSession(scope,args,ask,live,source)
 assert.equal(r.imageState,'disabled')
 assert.equal(x.book.fromSession(scope,args,ask,live,source).duplicate,true)
 assert.equal(x.read().study.projects.length,1)
 const id=r.id
 assert.equal(x.manage({op:'ownerImage',id,data:tiny}).ok,false)
 x.grant('sessionImages')
 assert.equal(x.manage({op:'ownerImage',id,data:tiny,revision:0}).reason,'conflict')
 assert.equal(x.manage({op:'ownerImage',id,data:tiny}).ok,true)
 const file=join(x.stateDir,'local-workbench',scope,'projects',String(id),'owner-'+x.row().ownerPicture.hash+'.png')
 writeFileSync(file,Buffer.alloc(x.row().ownerPicture.size))
 assert.throws(()=>x.book.ownerImage(scope,{id,revision:x.read().revision},live))
 assert.ok(x.manage({op:'removeOwnerImage',id}).ok)
 assert.equal(x.row().sessionCandidate.label,'奶蛙')
})

test('旧版只记录学习摘要且本轮有图时，登记待考虑课题，首标签只用于标题',async t=>{
 const x=setup(t),main=session(t,x,recorded)
 for(const key of ['enabled','inbox','sessionImages'])assert.ok(x.grant(key).ok)
 main.insert(ask,'user',[picture])
 const receipt=await main.remember(learning)
 assert.ok(receipt.ok&&receipt.study.ok)
 assert.equal(receipt.study.imageState,'stored')
 const row=x.row()
 assert.equal(row.title,learning.tags[0])
 assert.equal(row.goal,learning.text)
 assert.equal(row.decision.choice,'pending')
 assert.equal(row.reference,undefined)
 assert.equal(row.term,undefined)
 assert.equal(x.read().cognition.count,0)
 assert.equal(x.book.ownerImage(scope,{id:row.id,revision:x.read().revision},live).data,tiny)
})

test('主会话追加奶蛙参考，原题待定与练习不重置，多张图逐一回读、去重和移除',async t=>{
 const x=setup(t),main=session(t,x)
 x.enable()
 main.insert(ask)
 const initial=await main.submit({...proposal,title:'学习绘制奶蛙'})
 const upload={...proposal,...reference,title:'奶蛙绘画参考',goal:'对照两只不同姿态'}
 main.insert('你最近不是在学习画奶蛙吗？看看这两只','user',[picture])
 const r=await main.submit(upload)
 assert.equal(r.id,initial.id);assert.equal(r.status,'attached');assert.equal(r.imageState,'stored')
 assert.equal(x.row().sessionPictureRequested,undefined);assert.equal(x.row().title,'学习绘制奶蛙')
 assert.equal(x.row().goal,proposal.goal);assert.equal(x.row().decision.choice,'pending')
 assert.equal(x.read().study.projects.length,1)
 assert.ok((await x.save({decision:{choice:'accept',why:'我想试画'}})).ok)
 assert.ok((await x.save(attempt)).ok)
 const extra={type:'image_url',image_url:{url:'data:image/jpeg;base64,'+expressionJpeg.toString('base64')}}
 for(let i=0;i<2;i++){
   main.insert(ask,'user',[extra]);const saved=await main.submit(upload)
   assert.equal(saved.id,r.id);assert.equal(saved.reused, i?true:undefined)
 }
 const read=position=>x.book.ownerImage(scope,{revision:x.read().revision,id:r.id,position},live).data
 assert.equal(read(1),expressionJpeg.toString('base64'));assert.equal(read(2),tiny)
 assert.throws(()=>read(3));assert.equal(x.row().decision.choice,'accept')
 assert.equal(x.row().progress.attempts,1);assert.equal(x.row().artifact.version,1)
 assert.doesNotMatch(x.offer().prompt,/iVBOR|otherPictures|ownerPicture|supplementReceipts/)
 assert.ok(x.manage({op:'removeOwnerImage',id:r.id,position:2}).ok)
 assert.throws(()=>read(2));assert.equal(read(1),expressionJpeg.toString('base64'))
})
test('只有图片的主人消息也能建立当前学习建议并保存附图',async t=>{
 const x=setup(t),main=session(t,x);x.enable()
 main.insert('', 'user', [picture])
 const saved=await main.submit({...proposal,title:'奶蛙图片练习',save_image:true})
 assert.equal(saved.ok,true)
 assert.equal(saved.imageState,'stored')
 assert.equal(x.row().ownerPicture.type,'png')
})
test('同名歧义和暂停不新建，不启用被关闭的留图，准确标题可定位已有建议',t=>{
 const x=setup(t);x.enable()
 const a=x.manage({op:'suggest',title:'学习绘制奶蛙',goal:'对照画法'})
 const b=x.manage({op:'suggest',title:'奶蛙第二版',term:'奶蛙',goal:'比较笑脸'})
 const args={...proposal,...reference},src={key:'d'.repeat(64),data:tiny}
 const run=(fields={},source=src)=>x.book.fromSession(scope,{...args,...fields},ask,live,source)
 assert.equal(run().reason,'ambiguous-project')
 assert.equal(run({project_title:'不存在'}).reason,'project-not-found')
 assert.ok(x.manage({op:'pause',id:b.id}).ok)
 assert.equal(run({project_title:'奶蛙第二版'}).reason,'project-not-open')
 const pick={project_title:'学习绘制奶蛙'}
 x.grant('sessionImages',false)
 const off=run(pick);assert.equal(off.id,a.id);assert.equal(off.imageState,'disabled');assert.match(off.message,/开启后重发/)
 assert.equal(x.row().ownerPicture,undefined);assert.equal(x.read().study.projects.length,2)
 x.grant('sessionImages')
 assert.equal(run(pick,{...src,key:'e'.repeat(64)}).imageState,'stored')
 assert.equal(run(pick).duplicate,true)
 assert.equal(x.row().term,undefined);assert.equal(x.row().reference,undefined)
})
test('仅从插入与认领一致的当前附件取字节，暂停留图或换轮拒绝读取或提交',async t=>{
 const x=setup(t);x.enable()
 let calls=0,change=false
 const main=session(t,x,recorded,()=>({readImage:async(ref,signal)=>{
   calls++;assert.equal(signal,undefined);assert.equal(ref.attachmentId,'a')
   if(change)main.end()
   return Buffer.from(tiny,'base64')
 }}))
 const ref={type:'image',attachment:{attachmentId:'a',mediaType:'image/png',bytes:68,width:1,height:1}}
 const args={...proposal,...reference}
 x.grant('sessionImages',false);main.insert(ask,'user',[ref])
 assert.equal((await main.submit(args)).imageState,'disabled');assert.equal(calls,0)
 x.grant('sessionImages')
 main.insert(ask,'user',[ref],[{...ref,attachment:{...ref.attachment,attachmentId:'b'}}])
 assert.equal((await main.submit(args)).imageState,'unavailable');assert.equal(calls,0)
 change=true;main.insert(ask,'user',[ref]);assert.equal((await main.submit(args)).ok,false)
 assert.equal(x.row().ownerPicture,undefined)
 change=false;main.insert(ask,'user',[ref]);assert.equal((await main.submit(args)).imageState,'stored')
 assert.equal(calls,2);assert.equal(x.read().study.projects.length,1)
})

test('表情习作从选主体、真实裁剪配字、视觉复看、改版到入库和撤下，不能改动用户素材',async t=>{
 const {cropStudyImage}=await import('../lib/study-image-crop.mjs')
 const {listCommentMemes}=await import('../lib/comment-meme-library.mjs')
 const localized=process.platform!=='linux'||existsSync('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc')
 const caption=localized?'笑出声啦':'Ha ha!'
 let pass=false,focus=true,calls=0,changed=false
 const box=[40,60,910,880]
 const x=setup(t,{vision:async input=>{
   calls++
   if(input.task==='locate')return {subjects:[{cell:2,box,features:'笑脸',doubt:'手势模糊'}]}
   if(input.task==='expressionDraft'){
     assert.match(studyVisionPrompt(input),/原创/)
     if(focus)assert.deepEqual(input.focus,{cell:2,box})
     return {usable:true,box,cell:2,label:'开心大笑',caption:pass?caption:(localized?'哈哈哈哈':'Aha!')}
   }
   assert.equal(input.task,'expressionReview')
   assert.match(studyVisionPrompt(input),/成图/)
   assert.ok(input.images[0].length>expressionJpeg.length)
   return {usable:pass,review:pass?'笑脸与文字相配':'换个更清晰的短句'}
 },cropExpression:async (image,loc)=>{
   assert.deepEqual(image,expressionJpeg)
   return changed?image:cropStudyImage(image,loc,{python:process.env.PYTHON||'python'})
 }})
 x.start();x.gallery(account,bv,expressionJpeg)
 assert.equal((await x.save({collect:1})).research,'received')
 const act=(action,more={},reserve=live)=>x.save({expression:{action,...(x.row().expression?{base:x.row().expression.version}:{}),...more}},reserve)
 assert.match(x.offer().prompt,/expression:.*draft/)
 const pick={frame:1,lettering:true,subject:1}
 assert.equal((await act('draft',pick)).ok,false)
 assert.equal((await x.save({locate:{frame:1}})).research,'received')
 assert.equal((await act('draft',{...pick,caption:'禁止私域注入'})).ok,false)
 assert.equal((await act('draft',pick,()=>false)).research,'deferred')
 assert.equal((await act('draft',pick)).research,'received')
 const draft=x.row().expression
 assert.equal(draft.stage,'draft')
 assert.equal((await act('save')).ok,false)
 assert.equal((await act('review')).research,'received');assert.equal(x.row().expression.stage,'revise')
 assert.match(x.offer().prompt,/换个更清晰的短句/)
 const bad=x.row().trials.findIndex(t=>t.tool==='expression.review')+1
 assert.ok(bad>0)
 assert.equal((await x.save({note:'试过了',next:'换字',method:'先复看',review:'未通过',keepSteps:[bad]})).ok,false)
 pass=true;focus=false
 assert.equal((await act('draft',{frame:1,lettering:true,base:draft.version})).ok,false)
 assert.equal((await act('draft',{frame:1,lettering:true})).research,'received')
 changed=true;assert.equal((await act('review')).research,'unavailable');changed=false
 assert.equal((await act('review')).research,'received')
 assert.equal(x.row().expression.stage,'ready')
 const result=await x.save({use:{tool:'expression.save',input:{base:x.row().expression.version}}})
 assert.equal(result.expression.status,'received')
 assert.equal(x.row().expression.stage,'saved')
 assert.match(x.offer().prompt,/"inLibrary":true/)
 const dir=join(x.stateDir,'comment-memes'),path=join(dir,result.expression.name+'.jpg')
 assert.equal(listCommentMemes(dir).total,1);assert.equal(calls,5)
 const {collectExtendedVideoWrites}=await import('../lib/life-extended-write.mjs')
 const published=()=>x.book.publishedStickers(scope,live)
 assert.equal(published().length,1)
 const candidates=await collectExtendedVideoWrites({published,scope,bvid:bv,uid:'123',folder:dir,title:'开心大笑',
   config:{autoComment:true,commentMemesEnabled:true,commentMemesPerDay:1,commentMemesPerRound:1},
   read:async()=>({ok:true,matches:[]}),isCurrent:live})
 assert.equal(candidates.extendedWrites[0].label,'自己做的表情 · 开心大笑 · '+caption)
 assert.equal(candidates.extendedWrites[0].detail.name,result.expression.name)
 const images=[],main=session(t,x,null,name=>name==='llm'?{resolveModelInfo:async()=>({inputModalities:['image']})}:{
   saveImages:async rows=>{images.push(...rows);return [{attachmentId:'local-id',mediaType:'image/jpeg',bytes:rows[0].data.length,width:100,height:100}]}})
 main.insert('可以看看你做的表情吗')
 const getRef=async()=>{const found=await main.recall('展示表情');assert.ok(found.ok,JSON.stringify(found));return found.privateRecognitions[0].stickerRef}
 const ref=await getRef()
 assert.ok(ref)
 assert.equal((await main.share('forged')).ok,false)
 const shown=await main.share(ref)
 assert.ok(shown.ok,JSON.stringify(shown));assert.equal(shown.deliveryConfirmed,false)
 assert.equal(main.render(shown)[1].type,'image')
 assert.deepEqual(images[0].data,readFileSync(path))
 assert.equal((await main.share(ref)).ok,false)
 main.insert('再看看');const old=await getRef()
 main.end();main.insert('下一轮');assert.equal((await main.share(old)).ok,false)
 const stale=await getRef()
 assert.equal((await act('withdraw',{path})).ok,false)
 assert.equal((await act('withdraw')).research,'received');assert.equal(existsSync(path),false)
 assert.equal(x.row().expression.stage,'ready')
 assert.deepEqual(published(),[])
 assert.equal((await main.share(stale)).ok,false)
 assert.equal(images.length,1)
 assert.equal((await act('save')).research,'received')
 writeFileSync(path,expressionJpeg)
 assert.match(x.offer().prompt,/"inLibrary":false/)
 assert.equal((await act('withdraw')).research,'unavailable')
 assert.deepEqual(readFileSync(path),expressionJpeg)
 x.grant('archive',false);assert.equal((await act('withdraw')).ok,false)
 assert.ok(!x.offer().prompt.includes(caption))
})

test('日常意愿进入独处，无主人布置时自主选题、取材、定位、保留可复用步骤',async t=>{
 let turn=0
 const {createAutonomousPlanner}=await import('../lib/autonomous-planner.mjs')
 const {createLifeOpportunities}=await import('../lib/life-opportunities.mjs')
 const x=setup(t,{vision:async input=>{
   assert.equal(input.task,'locate')
   return {subjects:[{cell:1,box:[10,20,960,935],features:'深色翅膀',doubt:'看不清尾羽'}]}
 }})
 x.enable();x.gallery()
 const cfg={masterEnabled:true,lifeAgentMode:'active',mainSessionId:'home',ownerSpontaneousChatEnabled:true,
  autonomousPlannerEnabled:true,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,
  autonomousPlannerMinutes:5,autonomousPlannerDailyLimit:36,autonomousSocialAttentionDailyLimit:0,
  autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,interactionRepliesEnabled:false,homeRecommendationsEnabled:false,
  ownerContactPreset:'custom',ownerContactCooldownMinutes:1,ownerContactStartHour:0,ownerContactEndHour:24}
 let clock=new Date(2026,11,18,12).getTime()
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
   assert.match(prompt,/gallery.collect/);assert.match(prompt,/vision.locate/)
   const id=x.row()?.id
   if(turn===2)assert.match(prompt,/深色翅膀/)
   const practice=[
     {title:'辨认画面里的鸟',goal:'找出观察角度的问题',collect:1},
     {id,use:{tool:'vision.locate',input:{frame:1}}},
     {id,note:'第一格翅膀比较清楚',method:'先留图再找主体',review:'尾羽不清晰，下次换视角',next:'试试另一段',keepSteps:[1,2]}
   ][turn++]
   return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',...practice}})
  }})
 for(let i=0;i<3;i++){
   const result=await planner.tick()
   assert.equal(planner.inspectLocalPractice(account)?.state,'saved',JSON.stringify(result))
   clock+=600000
 }
 assert.equal(turn,3)
 assert.equal(x.row().origin,'self')
 assert.deepEqual(x.row().routine.route,['gallery.collect','vision.locate'])
 assert.equal(x.read().study.projects.length,1)
 assert.equal(existsSync(join(x.stateDir,'comment-memes')),false)
})

test('DSH 原生附件回读使用取消信号，奶蛙补图与重发均留在原题',async t=>{
 const x=setup(t);x.enable()
 const controller=new AbortController(),seen=[]
 const main=session(t,x,recorded,()=>({readImage:async(ref,signal)=>{
   seen.push(signal)
   signal?.throwIfAborted()
   return {ref:{...ref},data:new Uint8Array(Buffer.from(tiny,'base64'))}
 }}))
 const title='学习绘制奶蛙',args={title,goal:'练习体型和神态',project_title:title,...reference}
 const {id}=x.manage({op:'suggest',title,goal:'原来目标'})
 const part={type:'image',attachment:{attachmentId:'opaque-id',mediaType:'image/png',bytes:68,width:1,height:1}}
 for(const text of ['这两只奶蛙可以看看','']){
   main.insert(text,'user',[part])
   const r=await main.submit(args,controller.signal)
   assert.equal(r.imageState,'stored',JSON.stringify(r))
   assert.equal(r.status,'attached');assert.equal(r.id,id)
   assert.equal(r.reused,text?undefined:true)
   assert.equal(x.book.ownerImage(scope,{id,revision:x.read().revision},live).data,tiny)
 }
 assert.deepEqual(seen,[controller.signal,controller.signal])
 assert.equal(x.row().goal,'原来目标');assert.equal(x.row().otherPictures,undefined)
 assert.equal(x.read().study.projects.length,1)
})
test('DSH 回执错配、取消、撤权和格式问题不留图，故障摘要可在原题补图后消除',async t=>{
 const x=setup(t);x.enable()
 const ref={attachmentId:'secret-opaque-id',mediaType:'image/png',bytes:68,width:1,height:1}
 const data=Buffer.from(tiny,'base64')
 let mode,calls=0
 const cancel=new AbortController()
 const main=session(t,x,recorded,()=>mode==='absent'?{}:{readImage:async()=>{
   calls++
   if(mode==='throw')throw Error('private disk location')
   if(mode==='abort')cancel.abort()
   if(mode==='revoke')x.grant('sessionImages',false)
   return {ref:{...ref,...mode},data}
 }})
 const submit=(attachment=ref,signal)=>{
   main.insert(ask,'user',[{type:'image',attachment}])
   return main.submit({...proposal,...reference},signal)
 }
 mode='throw'
 const failed=await submit()
 assert.equal(failed.imageIssue,'attachment-unavailable')
 assert.equal(x.row().sessionImageIssue,failed.imageIssue)
 assert.doesNotMatch(JSON.stringify([failed,x.row()]),/secret-opaque-id|private disk/)
 assert.ok(x.manage({op:'guide',id:failed.id,term:'',guidance:'',reference:{label:'奶蛙',features:'黄色'}}).ok)
 assert.equal(x.row().sessionPictureRequested,true)
 for(mode of [{width:2},{height:2},{mediaType:'image/jpeg'},{attachmentId:'b'},{bytes:69}]){
   assert.equal((await submit()).imageIssue,'attachment-mismatch')
   assert.equal(x.row().ownerPicture,undefined)
 }
 mode='absent'
 assert.equal((await submit()).imageIssue,'attachment-service-missing')
 mode='valid'
 assert.equal((await submit({...ref,bytes:600001})).imageIssue,'oversize')
 assert.equal((await submit({...ref,mediaType:'image/webp'})).imageIssue,'unsupported-format')
 assert.equal(calls,6)
 const n=x.row().number
 mode='abort';assert.equal((await submit(ref,cancel.signal)).reason,'revoked')
 mode='revoke';assert.equal((await submit()).reason,'revoked')
 assert.equal(x.row().number,n)
 assert.equal(x.row().ownerPicture,undefined)
 x.grant('sessionImages')
 mode='valid'
 main.insert(ask,'user',[{type:'image',attachment:ref}])
 const saved=await main.remember({...learning,...reference,project_title:proposal.title})
 assert.equal(saved.study.imageState,'stored');assert.equal(saved.study.id,failed.id)
 assert.equal(x.row().sessionImageIssue,undefined);assert.equal(x.row().sessionPictureRequested,undefined)
})
test('已有配置保留子开关的明确关闭，重新开启主会话联动恢复两项，不联动网页搜索',t=>{
 const x=setup(t);x.enable()
 for(const key of ['sessionImages','subjects','internet'])assert.ok(x.grant(key,false).ok)
 const restart=()=>createLifeSkillLearning({stateDir:x.stateDir}).inspect(scope).study
 assert.equal(restart().inbox,true);assert.equal(restart().sessionImages,false)
 assert.ok(x.grant('inbox',false).ok);assert.equal(restart().subjects,false)
 assert.ok(x.grant('inbox').ok)
 assert.equal(restart().sessionImages,true);assert.equal(restart().subjects,true)
 assert.equal(restart().internet,false)
 assert.ok(x.grant('publicSources',false).ok)
 assert.equal(restart().web,false);assert.equal(restart().library,false)
 assert.ok(x.grant('publicSources').ok)
 assert.equal(restart().web,true);assert.equal(restart().library,true)
})

test('anonymous visual evidence compares actual unrelated boards, survives restart, retracts on correction',async t=>{
 const calls=[]
 const x=setup(t,{vision:async input=>{
  calls.push(input)
  return {subjects:[{features:'两侧翅膀像小扇子',doubt:'尾部遮挡',cell:1,box:[20,20,800,900]}],unidentified:[1],
    ...(input.images.length===2?{comparison:{subject:1,verdict:'similar',evidence:'两侧的三段扇形折痕相似'}}:{})}
 }})
 x.enable()
 const first=x.gallery()
 const receipt=await x.offer().study({kind:'study',title:'扇子翅膀',goal:'看看不同角度的折痕',collect:1,notice:true},live,null,live)
 assert.ok(receipt.ok,JSON.stringify(receipt))
 assert.equal(x.row().unidentified[0].count,1)
 x.gallery()
 assert.equal((await x.save({collect:1,notice:true})).research,'received')
 assert.equal(calls[1].images.length,1)
 const second=x.gallery(account,'BV1abc234568')
 assert.equal((await x.save({collect:1})).research,'received')
 assert.equal((await x.save({locate:{frame:3,compare:{project:receipt.id,frame:1,subject:1}}})).research,'received')
 assert.deepEqual(calls[2].images,[second.bytes,first.bytes])
 assert.match(studyVisionPrompt(calls[2]),/第二张是另一视频/)
 assert.equal(x.row().reference,undefined)
 assert.match(x.offer().prompt,/无名形象线索/)
 const reopened=createLifeSkillLearning({stateDir:x.stateDir})
 assert.deepEqual(reopened.inspect(scope).study.projects[0].unidentified.map(v=>v.count),[2,1,2])
 const recall=reopened.characterRecall(scope,'扇子一样的翅膀',live)
 assert.equal(recall.length,1)
 assert.match(recall[0].summary,/2 个不同视频/)
 assert.deepEqual(reopened.characterRecall(scope,'水晶鞋',live),[])
 assert.equal(x.manage({op:'forgetSighting',id:receipt.id,frame:1}).ok,true)
 assert.equal(recall.validateRecall(),false)
 assert.deepEqual(x.row().unidentified.map(v=>v.count),[1,1])
 assert.equal(x.row().frames.length,3)
 assert.equal(x.grant('visualRecognition',false).ok,true)
 assert.deepEqual(x.row().unidentified,[])
})

test('method directory reuses reviewed techniques without disclosing notes or stale revisions',async t=>{
 const {createInteractionBatcher}=await import('../lib/interaction-batch.mjs')
 const x=setup(t);x.start()
 const method='先轻轻点出反差，再用一句短句收尾'
 const ask=(q,current=live,channel)=>x.book.skillRecall(scope,q,current,{publicOnly:true,channel})
 assert.ok((await x.save({note:'私下练习记录',method,review:'收尾有点长',next:'下次减字'})).ok)
 assert.deepEqual(ask('收尾'),[])
 assert.match(x.book.skillRecall(scope,'收尾',live,{owner:true})[0].summary,/收尾有点长/)
 const id=x.row().id
 assert.ok(x.manage({op:'shareMethod',id,enabled:true}).ok)
 const offered=ask('短句')
 assert.deepEqual(offered,[method])
 const seen=[]
 const batcher=createInteractionBatcher({delayMs:1,getPersona:()=>'肥鱼',expressionSkills:(q,current,channel)=>{assert.equal(channel,seen.length?'comment':'dm');return ask(q,current,channel)},invoke:async prompt=>{
   seen.push(prompt)
   return JSON.stringify({items:[{id:'0',action:'reply',reply:'听起来挺有意思的～',mood:'curious',intensity:1}]})
 }})
 t.after(()=>batcher.stop())
 const pending=[]
 for(const kind of ['dm','comment']){
   const reply=await batcher.generate({kind,role:'owner',canSkip:true,socialAutonomy:kind==='dm',lifeCommentMessages:kind==='comment',trigger:'incoming',uid:'1234',verifiedCommentSource:true,text:'你能说个短句吗',messages:['短句']})
   assert.ok(seen.at(-1).includes(method))
   assert.equal(reply.validateRevisit(),true)
   pending.push(reply)
   assert.doesNotMatch(seen.at(-1),/私下练习记录|收尾有点长/)
 }
 assert.ok((await x.save({note:'新的练习',method,review:'更好了',next:'继续'})).ok)
 assert.equal(offered.validateRecall(),false)
 for(const reply of pending)assert.equal(reply.validateRevisit(),false)
 assert.deepEqual(ask('收尾'),[])
 assert.ok(x.manage({op:'shareMethod',id,enabled:true}).ok)
 assert.ok(x.manage({op:'shareMethod',id,enabled:false}).ok)
 assert.deepEqual(ask('收尾'),[])
})

test('同图搬运、不同主体、歧义和补充确认不会叠加为独立的外形依据',async()=>{
 const {encounterDirectory,recordEncounter}=await import('../lib/study-encounters.mjs')
 const subject={features:'尾部有三角花纹',doubt:'背面不可见',box:[20,20,800,900]}
 const row=(id,c,bvid)=>({id,at:id,status:'active',frames:[{hash:c.repeat(64),bvid}],
  sightings:[{hash:c.repeat(64),entry:1,subjects:[subject]}]})
 const first=row(1,'a','A'),copy=row(2,'a','B'),second=row(3,'b','C')
 const index=encounterDirectory([first,copy])
 assert.equal(index.cards.length,1)
 assert.equal(index.choose(first.frames[0]),undefined)
 const target=index.choose(second.frames[0]).ref
 for(const verdict of ['different','uncertain','similar']){
   second.sightings[0].pair={target,subject:1,comparison:{verdict,evidence:'比较尾部花纹'}}
   assert.deepEqual(encounterDirectory([first,copy,second]).cards.map(c=>c.count),verdict==='similar'?[2,2]:[1,1])
 }
 assert.equal(recordEncounter({subjects:[subject]},first.frames[0],first,null,()=>12).sightings,undefined)
 first.anchor=first.frames[0].hash
 assert.deepEqual(encounterDirectory([copy,first,second]).cards.map(c=>c.count),[1])
})

test('分渠道借用只给对应回复，撤权再开相同文字也不能复活旧回执',async t=>{
 const x=setup(t);x.start()
 const method='开头说近况，然后用轻松的短句收尾'
 assert.ok((await x.save({note:'日常记录',method,review:'更自然',next:'再试'})).ok)
 const id=x.row().id
 const toggle=(channel,enabled)=>x.manage({op:'shareMethod',id,channel,enabled})
 const ask=(channel,book=x.book)=>book.skillRecall(scope,'短句',live,{publicOnly:true,channel})
 assert.equal(toggle('other',true).ok,false)
 assert.ok(toggle('dm',true).ok)
 assert.deepEqual(x.row().methodChannels,['dm'])
 assert.deepEqual(ask('comment'),[])
 assert.deepEqual(ask(undefined),[])
 const first=ask('dm')
 assert.deepEqual(first,[method])
 const reopened=createLifeSkillLearning({stateDir:x.stateDir})
 assert.deepEqual(ask('dm',reopened),[method])
 assert.deepEqual(ask('comment',reopened),[])
 assert.ok(toggle('dm',false).ok)
 assert.ok(toggle('dm',true).ok)
 assert.equal(first.validateRecall(),false)
 assert.ok(toggle('comment',true).ok)
 const pending=ask('dm')
 assert.deepEqual(ask('comment'),[method])
 assert.ok(toggle('dm',false).ok)
 assert.deepEqual(ask('dm'),[])
 assert.deepEqual(ask('comment'),[method])
 assert.equal(pending.validateRecall(),false)
 assert.deepEqual(reopened.skillRecall(other,'短句',live,{publicOnly:true,channel:'comment'}),[])
 assert.equal(x.manage({op:'shareMethod',id,enabled:false}).ok,true)
 assert.deepEqual(ask('comment'),[])
})

test('旧版双渠道授权可继续使用，缩小后不能被旧读取器扩大',async()=>{
 const {approvedChannels,approvedMethod,methodStamp}=await import('../lib/skill-directory.mjs')
 const r={status:'active',id:7,number:2,step:{at:2,method:'先试短句',review:'很好'}}
 const stamp=methodStamp(r)
 r.sharedMethod={entry:2,stamp}
 assert.deepEqual(approvedChannels(r),['comment','dm'])
 r.sharedMethod.channels=['comment']
 assert.deepEqual(approvedChannels(r),[])
 r.sharedMethod.stamp=methodStamp(r)
 assert.notEqual(r.sharedMethod.stamp,stamp)
 assert.equal(approvedMethod(r,'dm'),'')
 assert.equal(approvedMethod(r,'comment'),'先试短句')
 delete r.sharedMethod.channels
 assert.deepEqual(approvedChannels(r),[])
})

test('同帧逐主体撤回保留其余主体编号和引用，拒绝旧版本、重复和越界',async t=>{
 const x=setup(t,{vision:async input=>({
   subjects:[{features:'左边小扇子',doubt:'翅膀遮挡',cell:1,box:[10,10,420,750]},
     {features:'右边小水壶',doubt:'底部遮挡',cell:1,box:[520,20,900,900]}],
   unidentified:[1,2],...(input.images.length===2?{comparison:{subject:2,verdict:'similar',evidence:'壶口相似'}}:{})
 })})
 x.enable();x.gallery()
 const {id}=await x.offer().study({kind:'study',title:'两件物品',goal:'学习区分轮廓',collect:1,notice:true},live,null,live)
 x.gallery(account,'BV1abc234568')
 assert.equal((await x.save({collect:1})).research,'received')
 assert.equal((await x.save({locate:{frame:2,compare:{project:id,frame:1,subject:2}}})).research,'received')
 const remove=(subject,rest={})=>x.manage({op:'forgetSighting',id,frame:1,subject,...rest})
 const revision=x.read().revision
 for(const bad of [0,3,'1',null])assert.equal(remove(bad).ok,false)
 assert.equal(remove(1).ok,true)
 assert.equal(remove(1).ok,false)
 assert.equal(remove(2,{revision}).ok,false)
 const read=()=>createLifeSkillLearning({stateDir:x.stateDir}).inspect(scope).study.projects[0].unidentified.map(i=>[i.frame,i.subject,i.count])
 assert.deepEqual(read(),[[1,2,2],[2,1,1],[2,2,2]])
 const peer={project:id,frame:1,subject:2}
 const unlink=extra=>x.manage({op:'unlinkSighting',id,frame:2,subject:2,peer,...extra})
 const stale=x.offer()
 for(const extra of [{subject:1},{peer:{...peer,subject:1}},{revision},{frame:0},{peer:null}])assert.equal(unlink(extra).ok,false)
 assert.equal(unlink().ok,true)
 assert.equal(stale.current(),false)
 assert.deepEqual(read(),[[1,2,1],[2,1,1],[2,2,1]])
 assert.equal(unlink().ok,false)
 assert.equal(x.row().frames.length,2)
 assert.equal((await x.save({locate:{frame:2,compare:peer}})).research,'received')
 assert.deepEqual(read(),[[1,2,2],[2,1,1],[2,2,2]])
 assert.equal(remove(2).ok,true)
 assert.deepEqual(read(),[[2,1,1],[2,2,1]])
 assert.equal(x.row().frames.length,2)
})

test('带图建议可以同次接受并留下第一稿，失败不接受，展示限当前版本',async t=>{
 const x=setup(t),main=session(t,x,recorded)
 x.enable();main.insert('画一只奶蛙','user',[picture]);await main.remember({...learning,...reference})
 const decision={choice:'accept',why:'想试试这顶小帽子的比例'}
 const firstAttempt={note:'用两段线对照帽檐的宽度',next:'尝试圆弧',sketch:[[[20,30],[90,30],[95,45]]]}
 assert.match(x.offer().reminder,/localReferences.*1/)
 assert.equal((await x.save({decision,firstAttempt:{...firstAttempt,sketch:[]}})).ok,false)
 assert.equal((await x.save({decision:{choice:'defer',why:'想休息'},firstAttempt})).ok,false)
 assert.equal(x.row().decision.choice,'pending')
 assert.equal((await x.save({decision,firstAttempt})).ok,true)
 assert.equal(x.row().progress.attempts,1);assert.equal(x.row().artifact.version,1)
 assert.equal(x.read().study.ownerShowcase,true)
 assert.equal(x.grant('ownerShowcase',false).reason,'study-showcase-retired')
 const preview=x.book.ownerProgress(scope,live)
 assert.equal(preview.rows[0].drawing,1)
 assert.equal(preview.drawing(1).bytes.subarray(1,4).toString(),'PNG')
 assert.notEqual(preview.drawing(1).bytes.toString('base64'),tiny)
 assert.doesNotMatch(JSON.stringify(preview.rows),/iVBOR|帽檐|owner-|reference/i)
 x.grant('inbox',false)
 assert.equal(preview.drawing(1),null);assert.equal(x.book.ownerProgress(scope,live),null)
})
test('参考图观察默认开启，可撤回，须课题已接受、预算充足，移除原图使描述失效',async t=>{
 let n=0
 const x=setup(t,{vision:async input=>{n++;assert.equal(input.images[0].toString('base64'),tiny)
   return {features:'像一顶圆形小帽',doubt:'看不到背面'}}}),main=session(t,x,recorded)
 x.enable();main.insert('一幅练习参考','user',[picture]);await main.remember({...learning,...reference})
 assert.equal((await x.save({inspectReference:1})).ok,false)
 await x.save({decision:{choice:'accept',why:'想自己画'}})
 assert.equal(x.read().study.ownerVision,true)
 assert.ok(x.grant('ownerVision',false).ok)
 assert.equal((await x.save({inspectReference:1})).ok,false)
 assert.ok(x.grant('ownerVision').ok)
 assert.equal((await x.save({inspectReference:1},()=>false)).ok,false)
 assert.equal(n,0);assert.equal((await x.save({inspectReference:1})).ok,true)
 assert.match(x.offer().prompt,/像一顶圆形小帽/);assert.doesNotMatch(x.offer().prompt,/iVBOR/)
 x.manage({op:'removeOwnerImage',id:x.row().id,position:1})
 assert.equal(x.row().pictureNote,undefined);assert.doesNotMatch(x.offer().prompt,/像一顶圆形小帽/)
})

test('旧资料默认授权迁移不破坏校验，保留明确关闭的参考图观察',t=>{
 const x=setup(t)
 x.enable()
 const file=join(x.stateDir,'local-workbench',scope,'index.json')
 const {checksum,...data}=JSON.parse(readFileSync(file,'utf8'))
 data.study.ownerVision=false;data.study.ownerShowcase=false
 const old={...data,checksum:createHash('sha256').update(JSON.stringify(data)).digest('hex')}
 writeFileSync(file,JSON.stringify(old))
 const book=createLifeSkillLearning({stateDir:x.stateDir})
 assert.equal(book.inspect(scope).study.ownerVision,false)
 assert.equal(book.inspect(scope).study.ownerShowcase,true)
 assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),old)
 assert.ok(book.manage(scope,{op:'studyPermission',key:'ownerVision',enabled:true,revision:old.revision},live).ok)
 assert.equal(book.inspect(scope).study.ownerVision,true)
 const ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 assert.doesNotMatch(ui,/setting\('ownerShowcase'/)
})

test('补图后旧观察随当前图片序号移动，视觉能力异步撤回时不保存迟到观察',async t=>{
 let allowed=true,interrupted=false
 const x=setup(t,{canInspectOwner:()=>allowed,vision:async input=>{
   assert.ok(input.live())
   if(interrupted){allowed=false;assert.equal(input.live(),false)}
   return {features:'原参考轮廓',doubt:'未核另一侧'}
 }}),main=session(t,x,recorded)
 x.enable();main.insert('练习参考','user',[picture]);await main.remember({...learning,...reference})
 assert.ok((await x.save({decision:{choice:'accept',why:'试画轮廓'}})).ok)
 assert.ok((await x.save({inspectReference:1})).ok)
 assert.match(x.offer().prompt,/"localObservation":\{"position":1,"features":"原参考轮廓"/)
 assert.ok(x.manage({op:'ownerImage',id:x.row().id,data:expressionJpeg.toString('base64')}).ok)
 assert.match(x.offer().prompt,/"localObservation":\{"position":2,"features":"原参考轮廓"/)
 const prior=x.row().number
 interrupted=true
 assert.equal((await x.save({inspectReference:1})).ok,false)
 assert.equal(x.row().number,prior)
 assert.doesNotMatch(x.offer().prompt,/"localObservation":/)
 allowed=true
 assert.match(x.offer().prompt,/"localObservation":\{"position":2/)
 assert.ok(x.manage({op:'removeOwnerImage',id:x.row().id,position:2}).ok)
 assert.doesNotMatch(x.offer().prompt,/"localObservation":/)
})

test('邀请可自选同时看一张图，逐张观察跟随原件，删除与重加不恢复旧结论',async t=>{
 let calls=0
 const x=setup(t,{vision:async input=>{
   calls++
   return {features:input.images[0].toString('base64')===tiny?'圆形帽檐':'方形纽扣',doubt:'背面待核'}
 }}),main=session(t,x,recorded)
 x.enable();main.insert('练习参考','user',[picture]);await main.remember({...learning,...reference})
 const decision={choice:'adjust',why:'先看细节',plan:'比较轮廓'}
 const p={decision,inspectReference:1}
 for(const bad of [{...p,inspectReference:2},{...p,decision:{choice:'decline',why:'不想学'}},{...p,firstAttempt:{note:'额外动作'}}])
   assert.equal((await x.save(bad)).ok,false)
 assert.equal((await x.save(p,()=>false)).ok,false);assert.equal(calls,0)
 assert.equal(x.row().decision.choice,'pending')
 const r=await x.save(p)
 assert.equal(r.studyEvent,'prepare');assert.equal(x.row().decision.choice,'adjust')
 assert.equal(x.row().progress,undefined);assert.equal(calls,1)
 assert.equal(x.row().learningStage.code,'accepted')
 const id=x.row().id,extra={op:'ownerImage',id,data:expressionJpeg.toString('base64')}
 assert.ok(x.manage(extra).ok);assert.ok((await x.save({inspectReference:1})).ok)
 const reopen=()=>createLifeSkillLearning({stateDir:x.stateDir,vision:async()=>null}).offer(scope,{platform:true,account})
 assert.match(reopen().prompt,/"localObservation":\{"position":1,"features":"方形纽扣"/)
 assert.match(reopen().prompt,/"otherObservations":\[\{"position":2,"features":"圆形帽檐"/)
 const offered=reopen()
 assert.ok(x.grant('ownerVision',false).ok);assert.doesNotMatch(reopen().prompt,/圆形帽檐|方形纽扣/)
 assert.equal(offered.current(),false)
 x.grant('ownerVision')
 assert.ok(x.manage({op:'removeOwnerImage',id,position:1}).ok)
 assert.match(reopen().prompt,/"position":1,"features":"圆形帽檐"/)
 assert.ok(x.manage(extra).ok);assert.doesNotMatch(reopen().prompt,/方形纽扣/)
})

test('接受同时看图时撤权，决定和首次观察都不发布',async t=>{
 const x=setup(t,{vision:async()=>{x.grant('ownerVision',false);return {features:'迟到的观察',doubt:'缺少细节'}}})
 const main=session(t,x,recorded)
 x.enable();main.insert('练习参考','user',[picture]);await main.remember({...learning,...reference})
 const result=await x.save({decision:{choice:'accept',why:'好奇'},inspectReference:1})
 assert.equal(result.ok,false);assert.equal(x.row().decision.choice,'pending')
 assert.equal(x.row().pictureNote,undefined)
})

test('主人显式视觉回忆才关联当前角色，深层只取画面，不拿字幕认角色',async t=>{
 const x=setup(t),calls=[]
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8').split('getStudyRecognition:async')[1].split('getRecentObservations:currentRecentObservations')[0].trim().replace(/,$/,'')
 const {privateCognitionRows}=await import('../lib/life-cognition-bridge.mjs')
 const recognize=new Function('privateCognitionRows','localSkillLearning','refreshCfg','cfg','localOwnerThoughtReadScope','platformSkillLearningScope','platformReady','lifeOpportunityAccountReady','interactionMemeLookup','trustedLifeAccountTag','accountBinding','getSessionIntegration','studyRecallIdeas','return (async'+source+')')(
   privateCognitionRows,x.book,()=>{},{masterEnabled:true},()=>null,()=>scope,live,live,{recallCognition:async q=>{calls.push(q);return []}},
   ()=>account,{generation:()=>1},()=>({revision:1}),()=>[])
 const main=session(t,x,null,null,{
   getStudyRecognition:recognize,
   getVideoAssociationRecall:()=>[{untrustedSceneNotes:['桥边的蓝发少女']}],
   getVideoDetailRecall:()=>({ok:true,fragments:[{type:'observed-scene',content:'街上的蓝发少女'},{type:'source-transcript',content:'珊瑚发饰'}]})
 })
 x.enable()
 assert.ok(x.manage({op:'suggest',title:'头像',goal:'核对外形',reference:{label:'潮汐',features:'蓝发少女'}}).ok)
 assert.ok(x.manage({op:'suggest',title:'徽标',goal:'查看细节',reference:{label:'落日',features:'珊瑚发饰'}}).ok)
 const q={query:'桥边',visual_query:'旧桥'}
 main.insert('那次看到了什么')
 assert.equal((await main.read(q)).privateRecognitions,undefined)
 assert.equal(calls.length,0)
 for(const args of [q,{query:'街道',detail_bvid:bv}]){
   main.insert('想对照角色档案')
   const r=await main.read({...args,include_private_recognition:true})
   assert.equal(r.ok,true,JSON.stringify(r))
   const projected=JSON.stringify(r.privateRecognitions||[])
   assert.match(projected,/潮汐/);assert.doesNotMatch(projected,/落日|珊瑚发饰/)
 }
 assert.deepEqual(calls,['桥边','街道'])
})

import {attachVideoObservationReceipt as observedVideo} from '../lib/life-episode-video-visual.mjs'
import {createStudyActivity as sessionActivity} from '../lib/study-session-activity.mjs'
const sampled=(frame,title='奶蛙祝你圣诞快乐',tag=account)=>observedVideo({ok:true,bvid:bv,info:{bvid:bv,title}},
 {proof:{bvid:bv,...(frame.cid?{cid:frame.cid}:{})},accountTag:tag,bvid:bv,visual:{status:'analyzed'},visualGalleryId:frame.id,frameTimesMs:[2000,5000]})
function invited(x){
 x.enable();x.grant('visualRecognition');x.grant('visualPractice')
 assert.ok(x.book.fromSession(scope,{...proposal,title:'学习绘制奶蛙',reference_label:'奶蛙',reference_features:'待核轮廓'},ask,live).ok)
}
test('主人看视频，待决定原题收到可删除候选，接受并观察后真实试画',async t=>{
 const x=setup(t,{vision:async q=>q.task==='draw'?{lines:attempt.sketch,note:'试画帽沿',next:'对照眼睛位置',review:'弧度偏窄'}:{features:'小帽沿',doubt:'侧面遮挡',verdict:'candidate'}})
 invited(x)
 const frame=x.gallery(),value=sampled(frame),a=sessionActivity(),id=x.row().id
 const finish=x.book.offerVideoStudy(scope,account,'session',live)
 const opts={identity:()=>scope,current:live,account,bvid:bv,name:'bili_watch_video',link:v=>finish(v,bv)}
 assert.equal(await a.track(opts,async()=>value),value)
 assert.equal(a.snapshot(scope)[0].id,id)
 assert.equal(x.row().decision.choice,'pending');assert.equal(x.row().progress?.attempts||0,0)
 assert.equal(x.row().frames[0].linkedFrom,'session')
 assert.equal(x.book.offerStudyStart(scope,{platform:true}).overview.videoTopics,1)
 assert.match(x.book.skillRecall(scope,'奶蛙',live,{owner:true})[0].summary,/实际尝试 0 次/)
 assert.equal(x.book.offerVideoStudy(scope,account,'life',live)(value,bv).status,'duplicate')
 x.expire()
 assert.deepEqual(Buffer.from(x.image().jpeg,'base64'),frame.bytes)
 assert.match(x.offer().prompt,/linkedFrom/)
 const decision={choice:'accept',why:'想对照轮廓'}
 const r=await x.save({decision,observe:{frame:1,label:'奶蛙'}})
 assert.equal(r.research,'received',JSON.stringify(r))
 assert.equal(x.row().studyCard.verdict,'candidate');assert.equal(x.row().decision.choice,'accept')
 assert.equal((await x.save({draw:{frame:1}})).research,'received')
 assert.equal(x.row().progress.attempts,1);assert.deepEqual(x.row().artifact.lines,attempt.sketch)
 assert.equal(x.book.offerStudyStart(scope,{platform:true}).overview.videoTopics,undefined)
})
test('主会话和日常取材不借缓存，不抢同名课题，撤权、串号、重放失败均不落图',t=>{
 const x=setup(t);invited(x)
 const frame=x.gallery(),value=sampled(frame),finish=x.book.offerVideoStudy(scope,account,'life',live)
 assert.equal(finish({...value},bv).status,'unverified')
 assert.equal(finish(sampled(frame,'奶蛙',other),bv).status,'no-replay')
 assert.equal(finish(sampled(frame,'海边的桥'),bv).status,'unrelated')
 assert.equal(finish(sampled({id:'f'.repeat(32)}),bv).reason,'replay-expired')
 x.grant('archive',false)
 assert.equal(finish(value,bv).reason,'conflict')
 assert.equal(x.book.offerVideoStudy(scope,account,'session',live),undefined)
 x.grant('archive')
 assert.ok(x.manage({op:'suggest',title:'另一版',goal:'看看这版',term:'奶蛙'}).ok)
 assert.equal(x.book.offerVideoStudy(scope,account,'life',live)(value,bv).status,'ambiguous')
 assert.ok(x.read().study.projects.every(r=>!r.frames))
})
test('日常观看可关联已开放课题并回读，移除后候选和动机消失',t=>{
 const x=setup(t);x.start();x.grant('visualRecognition')
 const result=x.book.offerVideoStudy(scope,account,'life',live)(sampled(x.gallery()),bv)
 assert.ok(result.ok,JSON.stringify(result))
 assert.match(x.row().learningStage.next,/候选分镜/)
 assert.equal(x.row().frames[0].linkedFrom,'life')
 assert.ok(x.manage({op:'removeFrame',id:x.row().id,frame:1}).ok)
 assert.equal(x.book.offerStudyStart(scope,{platform:true}).overview.videoTopics,undefined)
})

test('素材库独立收集和导入可在主会话检索，按内容去重并核对真实附件格式',async t=>{
 const jpg=Buffer.from([255,216,6,255,217])
 const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64')
 const x=setup(t,{cropExpression:async()=>jpg});x.enable()
 const collect=x.book.publicStickerCollector(scope,bv,live)
 assert.equal((await collect(jpg,'image/jpeg','开心挥手')).status,'received')
 const dir=join(x.stateDir,'comment-memes')
 for(const file of ['点头.gif','点头同意.gif'])writeFileSync(join(dir,file),gif)
 writeFileSync(join(dir,'坏图.png'),jpg)
 const lookup=(q,browse=false)=>x.book.skillRecall(scope,q,live,{owner:true,stickers:true,browse})
 assert.equal(lookup('坏图').length,0)
 assert.equal(lookup('点头').length,1)
 assert.equal(lookup('不相关',true).length,2)
 assert.deepEqual(x.book.stickerFrame(scope,lookup('挥手')[0].asset,live).bytes,jpg)
 const images=[]
 const main=session(t,x,null,key=>key==='llm'?{resolveModelInfo:async()=>({inputModalities:['image']})}:{
   saveImages:async ([img])=>{images.push(img);return [{attachmentId:'gif',mediaType:img.mediaType,bytes:img.data.length,width:1,height:1}]}
 },{getStudyRecognition:(q,current,notes,browse)=>x.book.skillRecall(scope,q,current,{owner:true,stickers:true,browse})})
 main.insert('点头')
 const result=await main.recall('点头')
 assert.doesNotMatch(JSON.stringify(result),/comment-memes|\.gif|digest|stamp/)
 assert.ok((await main.share(result.privateRecognitions[0].stickerRef)).attachmentPrepared)
 assert.equal(images[0].mediaType,'image/gif')
 assert.deepEqual(images[0].data,gif)
 main.end();main.insert('随便看看')
 const browse=await main.read({query:'随便看看',include_private_recognition:true,browse_stickers:true})
 assert.equal(browse.privateRecognitions.filter(r=>r.stickerRef).length,2)
 const ref=browse.privateRecognitions[0].stickerRef
 x.grant('inbox',false)
 assert.equal((await main.share(ref)).ok,false)
 assert.equal(images.length,1)
})
test('导入重复图不再收藏，素材替换和同名冲突使旧引用失效',t=>{
 const x=setup(t);x.enable()
 const dir=join(x.stateDir,'comment-memes');mkdirSync(dir)
 const name=join(dir,'惊喜.jpg'),bytes=Buffer.from([255,216,5,255,217])
 writeFileSync(name,bytes)
 const lookup=()=>x.book.skillRecall(scope,'惊喜',live,{owner:true,stickers:true})
 const old=lookup(),asset=old[0].asset
 assert.ok(x.book.stickerFrame(scope,asset,live))
 writeFileSync(name,Buffer.from([255,216,7,255,217]))
 assert.equal(old.validateRecall(),false);assert.equal(x.book.stickerFrame(scope,asset,live),undefined)
 writeFileSync(join(dir,'惊喜.png'),bytes)
 assert.equal(lookup().length,0)
})
test('按内容跨类别去重不会给予用户原件的撤下权',async t=>{
 const {saveExpressionMaterial}=await import('../lib/expression-materials.mjs')
 const x=setup(t),dir=join(x.stateDir,'comment-memes','分类')
 mkdirSync(dir,{recursive:true})
 const bytes=Buffer.from([255,216,77,255,217]),path=join(dir,'原件.jpg')
 writeFileSync(path,bytes)
 const saved=saveExpressionMaterial(x.stateDir,{bytes,bvid:bv,label:'笑容'},live)
 assert.deepEqual(saved,{ok:true,status:'duplicate'})
 assert.deepEqual(readFileSync(path),bytes)
})

test('看完视频可在当前私下回忆后自愿接题交首稿，旧轮次和伪造引用无法练习',async t=>{
 const x=setup(t);invited(x)
 assert.ok(x.book.offerVideoStudy(scope,account,'session',live)(sampled(x.gallery()),bv).ok)
 const main=session(t,x,null,null,{
  getStudyRecognition:(q,current)=>x.book.skillRecall(scope,q,current,{owner:true}),
  practiceStudy:(target,args,current)=>x.book.practiceFromSession(scope,target,args,current)
 })
 const attemptArgs={practice_note:'试着把帽檐画成折线',practice_next:'再画侧脸',accept_reason:'想比较形状',sketch_json:JSON.stringify(attempt.sketch)}
 main.insert('对照画面试画')
 const read=async()=>{const r=await main.recall();assert.ok(r.ok);return r.privateRecognitions[0]}
 const expired=await read()
 assert.equal(expired.needsAcceptance,true)
 main.end();main.insert('看看奶蛙')
 const card=await read()
 assert.ok(card.practiceRef&&card.canSketch)
 for(const ref of ['forged',expired.practiceRef])assert.equal((await main.submit({...attemptArgs,practice_ref:ref})).ok,false)
 const submit=()=>main.submit({...attemptArgs,practice_ref:card.practiceRef})
 const result=await submit()
 assert.equal(result.status,'practiced',JSON.stringify(result))
 assert.equal(x.row().decision.choice,'accept')
 assert.deepEqual(x.row().artifact.lines,attempt.sketch)
 assert.equal((await submit()).ok,false)
 assert.equal(x.row().progress.attempts,1)
})
test('按课题查最新分镜，外形联想只取原观察，撤图使回忆和练习资格同时失效',async t=>{
 const x=setup(t);invited(x)
 const id=x.row().id
 for(const [title,label,features] of [['帽子','潮汐','蓝色小帽'],['夜景','落日','珊瑚发饰']])
   assert.ok(x.manage({op:'suggest',title,goal:'核对',reference:{label,features}}).ok)
 const value=sampled(x.gallery(),'奶蛙与珊瑚发饰')
 assert.ok(x.book.offerVideoStudy(scope,account,'life',live)(value,bv).ok)
 const recall=x.book.skillRecall(scope,'奶蛙',live,{owner:true})
 assert.match(recall[0].summary,/潮汐/);assert.doesNotMatch(recall[0].summary,/落日/)
 assert.equal(recall.validateRecall(),true)
 assert.ok(x.manage({op:'removeFrame',id,frame:1}).ok)
 assert.equal(recall.validateRecall(),false)
 assert.equal((await x.book.practiceFromSession(scope,recall[0].practice,{practice_note:'试着对照',practice_next:'继续',accept_reason:'好奇'},live)).ok,false)
})

function pictureTopic(x,title='学习绘制奶蛙'){
 x.enable()
 const saved=x.book.fromSession(scope,{...proposal,title,...reference},ask,live,{key:'d'.repeat(64),data:tiny})
 assert.equal(saved.imageState,'stored')
 return saved.id
}
test('本机参考图原题可自愿接题并留首稿，不依赖视频或调用视觉，重开后可见',async t=>{
 const x=setup(t),id=pictureTopic(x)
 x.grant('bili',false);x.grant('archive',false);x.grant('ownerVision',false)
 const main=session(t,x,null,null,{
   getStudyRecognition:(q,current)=>x.book.skillRecall(scope,q,current,{owner:true}),
   practiceStudy:(target,args,current)=>x.book.practiceFromSession(scope,target,args,current)
 })
 main.insert('我们试试画奶蛙的圆脸吧')
 const card=(await main.recall()).privateRecognitions[0]
 assert.ok(card?.practiceRef&&card.needsAcceptance&&card.canSketch)
 assert.match(card.summary,/本机参考图/)
 assert.doesNotMatch(JSON.stringify(card),/黄橙色|iVBOR|\.png|hash|已看过/)
 assert.equal(x.row().decision.choice,'pending')
 const args={practice_ref:card.practiceRef,accept_reason:'想试画圆脸',practice_note:'从记忆试画折线轮廓',
   practice_next:'下次比较比例',practice_review:'转角偏尖',sketch_json:JSON.stringify(attempt.sketch)}
 const receipt=await main.submit(args)
 assert.equal(receipt.status,'practiced',JSON.stringify(receipt))
 assert.equal(receipt.sketchSaved,true)
 assert.equal((await main.submit(args)).ok,false)
 const [row]=createLifeSkillLearning({stateDir:x.stateDir}).inspect(scope).study.projects
 assert.equal(row.id,id);assert.equal(row.decision.choice,'accept')
 assert.equal(row.progress.attempts,1);assert.equal(row.step.review,args.practice_review)
 assert.deepEqual(row.artifact.lines,attempt.sketch)
 assert.equal(row.pictureNote,undefined);assert.equal(row.frames?.length||0,0);assert.deepEqual(x.calls,[])
})
test('本机参考图原题仅限主人私下回忆，撤权、缺理由、过期与原图损坏均不落笔',async t=>{
 const x=setup(t),id=pictureTopic(x)
 const recall=()=>x.book.skillRecall(scope,'奶蛙',live,{owner:true})
 assert.equal(x.book.skillRecall(scope,'奶蛙',live).length,0)
 assert.equal(x.book.skillRecall(scope,'奶蛙',live,{owner:true,publicOnly:true}).length,0)
 assert.equal(x.book.skillRecall(scope,'海鸥',live,{owner:true}).length,0)
 const args={practice_note:'试画轮廓',practice_next:'再看',accept_reason:'愿意'}
 for(const key of ['sessionImages','visualRecognition','inbox']){
   const cards=recall();assert.ok(cards[0]?.practice)
   x.grant(key,false)
   assert.equal(cards.validateRecall(),false);assert.equal(recall().length,0)
   assert.equal((await x.book.practiceFromSession(scope,cards[0].practice,args,live)).ok,false)
   x.grant(key)
   assert.equal(cards.validateRecall(),false)
 }
 const cards=recall(),target=cards[0].practice
 assert.equal((await x.book.practiceFromSession(other,target,args,live)).ok,false)
 assert.equal((await x.book.practiceFromSession(scope,target,{...args,accept_reason:undefined},live)).ok,false)
 const file=join(x.stateDir,'local-workbench',scope,'projects',String(id),'owner-'+x.row().ownerPicture.hash+'.png')
 writeFileSync(file,Buffer.alloc(x.row().ownerPicture.size))
 assert.equal(cards.validateRecall(),false);assert.equal(recall().length,0)
 assert.equal((await x.book.practiceFromSession(scope,target,args,live)).ok,false)
 assert.equal(x.row().decision.choice,'pending');assert.equal(x.row().step,undefined)
})

test('并列课题不按目录顺序发放练习引用，完整题名可定位，暂停后失效',async t=>{
 const x=setup(t),id=pictureTopic(x)
 const other=x.book.fromSession(scope,{title:'奶蛙的服装',goal:'练习衣纹',save_image:true},ask,live,{key:'e'.repeat(64),data:tiny})
 assert.equal(other.imageState,'stored')
 assert.notEqual(other.id,id)
 const read=q=>x.book.skillRecall(scope,q,live,{owner:true})
 assert.equal(read('奶蛙').length,0)
 const cards=read('学习绘制奶蛙')
 assert.equal(cards[0].practice.id,id)
 assert.ok(x.manage({op:'pause',id}).ok)
 assert.equal(cards.validateRecall(),false)
 assert.equal((await x.book.practiceFromSession(scope,cards[0].practice,{practice_note:'初稿',practice_next:'再试',accept_reason:'感兴趣'},live)).ok,false)
})
test('同题有视频时保持原分镜路径，撤图后不能用旧引用改取本机图',async t=>{
 const x=setup(t),id=pictureTopic(x)
 assert.ok(x.book.offerVideoStudy(scope,account,'session',live)(sampled(x.gallery()),bv).ok)
 const recall=()=>x.book.skillRecall(scope,'奶蛙',live,{owner:true})
 const cards=recall()
 assert.equal(cards[0].practice.source,'frame')
 assert.ok(x.manage({op:'removeFrame',id,frame:1}).ok)
 assert.equal(cards.validateRecall(),false)
 assert.equal(recall()[0].practice.source,'picture')
 assert.equal((await x.book.practiceFromSession(scope,cards[0].practice,{practice_note:'试画',practice_next:'再试',accept_reason:'好奇'},live)).ok,false)
 assert.equal(x.row().decision.choice,'pending')
})

test('决定的等价写法仍拒绝歧义、额外字段、无效首练及撤权',async t=>{
 const x=setup(t),main=session(t,x,recorded)
 x.enable();main.insert('画一只奶蛙','user',[picture]);await main.remember({...learning,...reference})
 const id=x.row().id,decision={choice:'accept',why:'试一下'}
 for(const [draft,issue] of [
  [{id:'0'+id,decision},'decision-id'],[{decision,why:'其他理由'},'decision-fields'],
  [{decision:'adjust',why:'重排'},'decision-format'],
  [{decision,firstAttempt:{note:'未写下一步'}},'decision-attempt'],
  [{decision,inspectReference:88},'decision-material'],
  [{decision,note:'观察',next:'明天',sketch:[]},'decision-attempt'],
  [{decision,firstAttempt:{note:'观察',next:'明天'},note:'重复',next:'冲突'},'decision-fields']
 ]){
   const receipt=await x.save(draft)
   assert.equal(receipt.reason,'invalid');assert.equal(receipt.issue,issue)
   assert.equal(x.row().decision.choice,'pending')
 }
 const prior=x.offer()
 x.grant('inbox',false)
 assert.equal((await prior.study({kind:'study',id:String(id),decision:'accept',why:'再试一次'},live)).reason,'revoked')
 assert.equal(x.row().decision.choice,'pending')
})

test('主会话邀请可自愿调整后同次提交实作，格式不符不半接题',async t=>{
 const x=setup(t),main=session(t,x,recorded)
 x.enable();main.insert('画一只奶蛙','user',[picture]);await main.remember({...learning,...reference})
 const decision={choice:'adjust',why:'先练脚本',plan:'先写一段分镜说明'}
 const firstAttempt={note:'落笔时少了独白',next:'补独白',method:'从场景开始',work:{name:'第一幕',body:'小船离岸'},check:{required:['独白']}}
 assert.equal((await x.save({decision,firstAttempt:{...firstAttempt,work:{...firstAttempt.work,base:3}}})).ok,false)
 assert.equal(x.row().decision.choice,'pending')
 const r=await x.save({decision,firstAttempt})
 assert.ok(r.ok);assert.equal(r.studyChoice,'adjust');assert.equal(x.row().artifact.version,1)
 assert.deepEqual(x.row().step.textCheck.missing,['独白'])
 assert.equal(x.row().progress.attempts,1)
})

test('定向方法检索可以没有结果，浏览与公开渠道保持独立',async t=>{
 const x=setup(t);x.start()
 const method='短句里少用修饰语'
 assert.ok((await x.save({note:'练一下',method,review:'字少了',next:'再试'})).ok)
 assert.ok(x.manage({op:'shareMethod',id:x.row().id,channel:'comment',enabled:true}).ok)
 const ask=(q,opts)=>x.book.skillRecall(scope,q,live,opts)
 for(const q of ['','冰川地质']){
   assert.deepEqual(ask(q),[])
   assert.deepEqual(ask(q,{publicOnly:true,channel:'comment',browse:true}),[])
   assert.deepEqual(ask(q,{owner:true}),[])
   assert.deepEqual(ask(q,{owner:true,stickers:true,browse:true}),[])
 }
 assert.deepEqual(ask('写短句',{publicOnly:true,channel:'comment'}),[method])
 assert.deepEqual(ask('写短句',{publicOnly:true,channel:'dm'}),[])
})

test('主体引用只在本次展开的课题有效，跨能力裁剪、复看、入库和重启',async t=>{
 const {cropStudyImage}=await import('../lib/study-image-crop.mjs')
 const box=[40,60,910,880],seen=[]
 const x=setup(t,{vision:async input=>{
   seen.push(input.task)
   if(input.task==='locate')return {subjects:[{cell:2,box,features:'笑脸',doubt:'手势模糊'}]}
   if(input.task==='expressionDraft'){
     assert.deepEqual(input.focus,{cell:2,box})
     return {usable:true,box,cell:2,label:'笑脸'}
   }
   assert.equal(input.task,'expressionReview')
   return {usable:true,review:'表情清楚'}
 },cropExpression:(image,loc)=>cropStudyImage(image,loc,{python:process.env.PYTHON||'python'})})
 x.start();x.gallery(account,bv,expressionJpeg)
 assert.equal((await x.save({collect:1})).research,'received')
 assert.equal((await x.save({use:{tool:'vision.locate',input:{frame:1}}})).research,'received')
 const ref=o=>JSON.parse(o.prompt.match(/"subjectRefs":(\[.*?\])/)[1])[0]
 const id=x.row().id,draft=(o,subjectRef,extra={},project=id)=>o.study({kind:'study',id:project,
   use:{tool:'expression.draft',input:{subjectRef,lettering:false,...extra}}},live,undefined,live)
 const o=x.offer(),key=ref(o)
 assert.equal((await draft(x.offer(),key)).ok,false)
 assert.equal((await draft(o,key,{frame:1})).ok,false)
 assert.equal((await draft(o,key,{},id+1)).ok,false)
 assert.deepEqual(seen,['locate'])
 assert.equal((await draft(o,key)).research,'received')
 assert.equal((await draft(o,key)).ok,false)
 for(const tool of ['expression.review','expression.save']){
   const result=await x.save({use:{tool,input:{base:x.row().expression.version}}})
   assert.equal(result.research,'received')
 }
 const reopened=createLifeSkillLearning({stateDir:x.stateDir})
 assert.equal(reopened.publishedStickers(scope,live).length,1)
 assert.equal(JSON.stringify(x.row()).includes(key),false)
 const before=x.offer(),old=ref(before)
 assert.ok(x.grant('visualRecognition',false).ok)
 assert.doesNotMatch(x.offer().prompt,/subjectRefs/)
 assert.equal((await draft(before,old)).ok,false)
 assert.deepEqual(seen,['locate','expressionDraft','expressionReview'])
})

test('日常观看同名课题不足以归档画面，明确的角色线索只生成候选',t=>{
 const x=setup(t)
 x.enable();x.grant('visualRecognition')
 const title='理解逻辑门如何组成计算'
 assert.ok(x.manage({op:'suggest',title,goal:'理解门电路'}).ok)
 const frame=x.gallery()
 assert.equal(x.book.offerVideoStudy(scope,account,'life',live)(sampled(frame,title),bv).status,'unrelated')
 assert.equal(x.row().frames?.length||0,0)
 const y=setup(t);invited(y)
 assert.ok(y.book.offerVideoStudy(scope,account,'life',live)(sampled(y.gallery()),bv).ok)
 assert.equal(y.row().frames[0].linkBasis,'subject')
 assert.equal(y.row().frames[0].linkedFrom,'life')
 assert.equal(y.book.researchProjects(scope).length,0)
 assert.ok(y.manage({op:'setTrack',id:y.row().id,learningTrack:'research'}).ok)
 assert.equal(y.book.researchProjects(scope)[0].candidateCount,1)
 assert.equal(y.row().decision.choice,'pending')
})

test('主会话明确选择技能轨道仍需角色决定，未知轨道不能写入',async t=>{
 const x=setup(t),main=session(t,x)
 x.enable();main.insert(ask)
 assert.equal((await main.submit({...proposal,learningTrack:'other'})).ok,false)
 assert.equal(x.read().study.projects.length,0)
 main.insert(ask)
 assert.equal((await main.submit({...proposal,learningTrack:'skill'})).status,'pending')
 assert.equal(x.row().learningTrack,'skill')
 assert.deepEqual(x.book.researchProjects(scope),[])
 assert.equal(x.row().step,undefined)
})

test('多张分镜只写入唯一有依据的那张，两个匹配不取第一张',t=>{
 for(const ambiguous of [true,false]){
  const x=setup(t);invited(x)
  const id='e'.repeat(32),dir=join(x.stateDir,'vision-perception-captures',id)
  mkdirSync(dir,{recursive:true})
  const images=[2,5].map((time,i)=>{
   const file='storyboard-0'+i+'.jpg'
   writeFileSync(join(dir,file),Buffer.from([255,216,i,255,217]))
   return {file,times:[time],gridCols:1,gridRows:1}
  })
  const boardReceipts=images.map(({file,...grid},i)=>({...grid,index:i+1,status:'analyzed',
   description:'R1C1 [00:0'+grid.times[0]+']：'+(ambiguous||i?'奶蛙在画面中。':'一座石桥。')}))
  const frame=addLifeVideoGallery(x.stateDir,{account,bvid:bv,verified:true,at:Date.now()-1000,boardReceipts,
    captures:[{id,kind:'storyboard',images}]})
  assert.ok(frame.ok)
  const result=x.book.offerVideoStudy(scope,account,'life',live)(sampled(frame,'动画合集'),bv)
  if(ambiguous){
   assert.equal(result.status,'ambiguous')
   assert.equal(x.row().frames,undefined)
  }else{
   assert.equal(result.status,'linked')
   assert.equal(x.row().frames[0].linkBasis,'observation')
   assert.deepEqual([...Buffer.from(x.image().jpeg,'base64')],[255,216,1,255,217])
  }
 }
})

test('private visual selection reopens the exact board, adds a view and refuses stale, mixed and revoked choices',async t=>{
 const x=setup(t);x.start();x.grant('visualRecognition')
 const choose=(action,frame)=>({portrait:{action,frame,why:'眼睛位置和配色一致'}})
 x.gallery();await x.save({collect:1});await x.save({observe:{frame:1,label:'奶蛙'}})
 const stale=x.offer(),id=x.row().id
 assert.equal((await x.save(choose('keep',2))).ok,false)
 assert.equal((await x.save({...choose('keep',1),note:'跳过核对'})).ok,false)
 const selected=await x.save(choose('keep',1))
 assert.ok(selected.ok,JSON.stringify(selected))
 assert.equal(x.row().anchor,x.row().frames[0].hash);assert.equal(x.row().selection.reason,'眼睛位置和配色一致')
 assert.equal((await stale.study({kind:'study',id,...choose('keep',1)},live)).ok,false)
 x.gallery();await x.save({collect:1});await x.save({observe:{frame:2,label:'奶蛙'}})
 assert.equal((await x.save(choose('keep',2))).ok,false)
 assert.ok((await x.save(choose('another',2))).ok)
 assert.ok(x.row().frames[1].portrait)
 await x.save({observe:{frame:2,label:'奶蛙'}})
 const revoked=x.offer();x.grant('visualRecognition',false)
 assert.equal((await revoked.study({kind:'study',id,...choose('dismiss',2)},live)).ok,false)
 assert.ok(x.row().studyCard)
})
test('an uncertain observation never becomes an autonomous portrait',async t=>{
 const x=setup(t,{vision:async()=>({features:'圆形',doubt:'多人遮挡',cell:1,verdict:'uncertain'})})
 x.start();x.grant('visualRecognition');x.gallery();await x.save({collect:1});await x.save({observe:{frame:1,label:'奶蛙'}})
 const portrait={action:'keep',frame:1,why:'尚有疑点'}
 assert.equal((await x.save({portrait})).ok,false)
 assert.ok((await x.save({portrait:{...portrait,action:'dismiss'}})).ok)
 assert.equal(x.row().anchor,undefined);assert.equal(x.row().studyCard,undefined)
})

test('a self-chosen main portrait can be withdrawn without deleting the verified frame or editing owner references',async t=>{
 const x=setup(t);x.start();x.grant('visualRecognition');x.gallery()
 await x.save({collect:1});await x.save({observe:{frame:1,label:'奶蛙'}})
 assert.ok((await x.save({portrait:{action:'keep',frame:1,why:'位置一致'}})).ok)
 const undo={reconsider:{frame:1,why:'重新看发现帽檐不一致'}}
 assert.ok((await x.save(undo)).ok)
 assert.equal(x.row().reference,undefined);assert.equal(x.row().frames.length,1)
 assert.equal(x.row().correction.why,undo.reconsider.why)
 await x.save({observe:{frame:1,label:'奶蛙'}})
 assert.ok(x.manage({op:'confirmCard',id:x.row().id}).ok)
 assert.equal((await x.save(undo)).ok,false);assert.ok(x.row().anchor)
})

test('a voluntary decision can bind one authorized search, then watch, inspect and actually draw after reopening',async t=>{
 const x=setup(t);x.enable()
 const {id}=x.book.fromSession(scope,proposal,ask,live)
 const decision={choice:'accept',why:'想先看清轮廓'},search={provider:'bili',index:1}
 for(const bad of [{decision:{choice:'defer',why:'以后再试'},search},{decision,search,firstAttempt:attempt},
   {decision,search:{...search,index:9}},{decision,search:{...search,keyword:'别的内容'}}]){
   assert.equal((await x.save(bad)).ok,false)
 }
 assert.deepEqual(x.calls,[])
 const old=x.offer()
 const result=await x.save({decision,search})
 assert.equal(result.research,'received');assert.equal(x.row().decision.choice,'accept')
 assert.equal(x.row().progress,undefined);assert.equal(x.row().sources[0].bvid,bv)
 assert.equal((await old.study({kind:'study',id,decision,search},live)).ok,false)
 assert.deepEqual(x.calls,[['bili_search','奶蛙']])
 assert.equal((await x.save({watch:1})).research,'received')
 assert.equal((await x.save({observe:{frame:1,label:'奶蛙'}})).research,'received')
 const fresh=createLifeSkillLearning({stateDir:x.stateDir})
 const offer=fresh.offer(scope,{existingOnly:true,platform:true,account})
 assert.equal((await offer.study({kind:'study',id,...attempt,cite:1},live)).ok,true)
 assert.deepEqual(x.row().artifact.lines,attempt.sketch)
 assert.equal(x.row().progress.attempts,1)
 assert.equal(x.row().step.citation.bvid,bv)
})
test('revocation during the first lookup discards both the proposed acceptance and the response',async t=>{
 const x=setup(t,{readBili:async(name,{keyword})=>{
   x.grant('subjects',false)
   return {keyword,videos:[{title:'无效结果',bvid:bv}]}
 }})
 x.enable();x.book.fromSession(scope,proposal,ask,live)
 const result=await x.save({decision:{choice:'accept',why:'看看'},search:{provider:'bili',index:1}})
 assert.equal(result.ok,false)
 assert.equal(x.row().decision.choice,'pending')
 assert.deepEqual(x.row().sources,[])
})
test('approved text lead opens one private research project with real pixels, no automatic identification or public query',async t=>{
 const x=setup(t);x.enable();x.grant('visualRecognition')
 const roleNames=['海蓝','小青']
 const offer=()=>x.book.offer(scope,{platform:true,account,roleNames,existingOnly:true})
 const lead={kind:'study',roleIndex:1,goal:'核对蓝帽与侧面轮廓',collect:1}
 assert.equal((await offer().study(lead,live)).ok,false)
 assert.equal(x.read().study.projects.length,0)
 const source=x.gallery()
 assert.doesNotMatch(x.book.offer(scope,{roleNames}).prompt,/海蓝/)
 assert.match(offer().prompt,/海蓝/)
 for(const bad of [{roleIndex:3},{roleIndex:0},{title:'假名'},{term:'额外词'}])
   assert.equal((await offer().study({...lead,...bad},live)).ok,false)
 const held=offer()
 assert.equal((await held.study(lead,live)).ok,true)
 assert.equal((await held.study(lead,live)).ok,false)
 assert.equal(x.row().roleLead,'海蓝')
 assert.equal(x.row().anchor,undefined)
 assert.deepEqual(Buffer.from(x.image().jpeg,'base64'),source.bytes)
 assert.equal((await x.save({search:{provider:'bili',index:1}})).ok,false)
 assert.deepEqual(x.calls,[])
 assert.equal((await x.save({observe:{frame:1,label:'海蓝'}})).research,'received')
 assert.ok((await x.save({portrait:{action:'keep',frame:1,why:'核对了帽子和轮廓'}})).ok)
 const row=createLifeSkillLearning({stateDir:x.stateDir}).inspect(scope).study.projects[0]
 assert.equal(row.reference.label,'海蓝');assert.equal(row.anchor,row.frames[0].hash)
 assert.ok(!offer().prompt.includes('["海蓝","小青"]'))
 x.grant('visualRecognition',false)
 assert.equal((await offer().study({...lead,roleIndex:1},live)).ok,false)
})

test('gallery part identity survives collection and rejects same-BV same-time proof from another part',async t=>{
 const x=setup(t);invited(x)
 const first=x.gallery(account,bv,undefined,'51'),wrong=sampled({...first,cid:'52'})
 assert.equal(x.book.offerVideoStudy(scope,account,'life',live)(wrong,bv).reason,'replay-expired')
 const saved=x.book.offerVideoStudy(scope,account,'life',live)(sampled(first),bv)
 assert.ok(saved.ok)
 assert.equal(x.row().frames[0].cid,'51')
 const second=x.gallery(account,bv,undefined,'52')
 assert.ok(x.book.offerVideoStudy(scope,account,'life',live)(sampled(second),bv).ok)
 assert.deepEqual(x.row().frames.map(f=>f.cid),['51','52'])
})

test('an approved role can inspect a fresh encounter atomically and still needs a separate voluntary portrait decision',async t=>{
 const x=setup(t);x.enable();x.grant('visualRecognition')
 const file=x.gallery(account,bv,undefined,'552')
 const offer=()=>x.book.offer(scope,{platform:true,account,roleNames:['示例甲'],existingOnly:true})
 const draft={kind:'study',roleIndex:1,goal:'看帽檐',collect:1,inspect:true}
 assert.match(offer().reminder,/roleIndex/)
 assert.equal((await offer().study(draft,live,null,()=>false)).research,'deferred')
 assert.equal(x.read().study.projects.length,0)
 let used=0
 assert.equal((await offer().study(draft,live,null,()=>++used===1)).research,'received')
 assert.equal(used,1);assert.equal(x.row().studyCard.label,'示例甲')
 assert.equal(x.row().studyCard.method,'vision');assert.equal(x.row().anchor,undefined)
 assert.equal(x.row().frames[0].cid,'552')
 assert.deepEqual(Buffer.from(x.image().jpeg,'base64'),file.bytes)
 assert.ok((await x.save({portrait:{action:'keep',frame:1,why:'帽檐和配色清楚'}})).ok)
 assert.equal(x.row().anchor,x.row().frames[0].hash)
 assert.deepEqual(x.calls,[['vision',1]])
})

test('accepting a skill invitation with inspected material is atomic, stays unpracticed until real work and survives reopen',async t=>{
 const x=setup(t);x.enable();x.grant('visualRecognition')
 const {id}=x.book.fromSession(scope,{...proposal,learningTrack:'skill'},ask,live)
 const overview=()=>x.book.offerStudyStart(scope,{platform:true}).overview
 assert.equal(overview().pendingSkills,1)
 x.gallery()
 const decision={choice:'accept',why:'想看帽子画法'},draft={decision,collect:1,inspect:'奶蛙'}
 for(const bad of [{...draft,decision:{choice:'defer',why:'等下'}},{...draft,collect:9},{...draft,search:{}},{...draft,inspect:true}]){
   assert.equal((await x.save(bad)).ok,false)
 }
 assert.equal((await x.save(draft,()=>false)).research,'deferred')
 assert.equal(x.calls.length,0);assert.equal(x.row().decision.choice,'pending')
 const before=x.read().revision
 assert.equal((await x.save(draft)).research,'received')
 assert.equal(x.read().revision,before+1);assert.equal(x.row().step,undefined)
 assert.equal(overview().readySkills,1);assert.equal(overview().pendingSkills,undefined)
 const fresh=createLifeSkillLearning({stateDir:x.stateDir})
 assert.equal(fresh.inspect(scope).study.projects[0].studyCard.cell,2)
 assert.equal((await fresh.offer(scope,{platform:true,account}).study({kind:'study',id,...attempt},live)).ok,true)
 assert.equal(x.row().progress.attempts,1);assert.equal(overview().readySkills,undefined)
})

test('revocation and expired original during combined inspection publish neither invitation decision nor pixels',async t=>{
 for(const revoke of [true,false]){
   const x=setup(t,{vision:async()=>{
     if(revoke)x.grant('visualRecognition',false)
     else x.expire()
     return {features:'绿色',doubt:'边缘不明',verdict:'candidate'}
   }})
   x.enable();x.grant('visualRecognition');x.book.fromSession(scope,proposal,ask,live);x.gallery()
   assert.equal((await x.save({decision:{choice:'accept',why:'试试'},collect:1,inspect:'奶蛙'})).ok,false)
   assert.equal(x.row().decision.choice,'pending')
   assert.equal(x.row().frames?.length||0,0);assert.equal(x.row().studyCard,undefined)
 }
})

test('study watch pins part, caption window, current CID and actual captured times across restart',async t=>{
 let cid='87',calls=[]
 const x=setup(t,{readBili:async(name,args)=>name==='bili_search'?{keyword:args.keyword,videos:[{bvid:bv,title:'素材',description:'分集'}]}:
   {bvid:bv,cid:'88',part:2,subtitle_evidence:'caption_text',text:'画法',timed_segments:[
     {startSeconds:1.125,endSeconds:5.75,text:'线条'},{startSeconds:18,endSeconds:19,text:'配色'}]},
   watch:async(video,current,selection)=>{assert.ok(current());calls.push(selection);return x.gallery(account,video,undefined,cid).id}})
 x.start();await x.save({search:{provider:'bili',index:1}})
 assert.equal((await x.save({watch:1,part:0})).ok,false)
 await x.save({subtitle:{source:1,part:2}})
 for(const bad of [{part:1},{segment:3},{segment:0},{segment:'1'},{cid:'88'}])
   assert.equal((await x.save({watch:1,...bad})).ok,false)
 assert.equal(calls.length,0)
 assert.equal((await x.save({watch:1,segment:1})).research,'unavailable')
 cid='88'
 assert.equal((await x.save({watch:1,segment:2})).research,'unavailable')
 assert.deepEqual(calls[1].focus,{startSeconds:17,endSeconds:20})
 assert.equal(x.row().frames?.length||0,0)
 assert.equal((await x.save({watch:1,segment:1})).research,'received')
 assert.deepEqual(calls[2],{part:2,cid:'88',focus:{startSeconds:1.1,endSeconds:5.8}})
 const [frame]=createLifeSkillLearning({stateDir:x.stateDir}).inspect(scope).study.projects[0].frames
 assert.equal(frame.part,2);assert.equal(frame.cid,'88');assert.deepEqual(frame.times,[2,5])
})

test('focused review discovers an unnamed subject from a real board, with counts only before choice',async t=>{
 const shots=[]
 const x=setup(t,{vision:async input=>{
   shots.push(input.images)
   return {subjects:[{features:'两侧短翅',doubt:'尾部遮挡',cell:1,box:[20,20,800,900]}],unidentified:[1]}
 }})
 x.enable();x.grant('visualRecognition')
 const roleNames=['海蓝','海蓝','小青'],options={account,platform:true,roleNames}
 const preview=()=>x.book.offerStudyStart(scope,options).overview
 const focus=(o={})=>x.book.offer(scope,{...options,existingOnly:true,studyOnly:true,reviewNew:true,...o})
 const draft={kind:'study',title:'短翅',goal:'分辨翅膀的折痕',newReason:'与练习节奏无关',learningTrack:'research',collect:1,notice:true}
 assert.equal(preview().roleLeads,2)
 assert.equal(preview().discovery,undefined)
 assert.equal((await focus().study(draft,live,null,live)).ok,false)
 const board=x.gallery()
 assert.equal(preview().discovery,1)
 assert.doesNotMatch(JSON.stringify(preview()),/海蓝|小青|蓝色小帽|BV1/)
 assert.equal(focus().coverage.discovery,1)
 for(const options of [{reviewNew:false},{studyOnly:false},{account:other}]){
   assert.equal((await focus(options).study(draft,live,null,live)).ok,false)
 }
 for(const fields of [{newReason:''},{notice:false},{collect:2},{title:''},{id:0},{learningTrack:'skill'},{query:'越权'}])
   assert.equal((await focus().study({...draft,...fields},live,null,live)).ok,false)
 assert.equal(x.read().study.projects.length,0)
 assert.equal(shots.length,0)
 const stored=await focus().study(draft,live,null,live)
 assert.ok(stored.ok,JSON.stringify(stored))
 assert.equal(stored.subjectReceipt,'located')
 assert.deepEqual(shots,[[board.bytes]])
 assert.equal(x.row().unidentified.length,1)
 assert.equal(x.row().reference,undefined)
 assert.equal(x.row().step,undefined)
 assert.equal((await focus().study(draft,live,null,live)).ok,false)
 assert.equal(shots.length,1)
 const old=focus()
 x.grant('visualRecognition',false)
 assert.equal(preview().discovery,undefined)
 assert.equal(preview().roleLeads,undefined)
 assert.equal((await old.study({...draft,title:'换题'},live,null,live)).ok,false)
 assert.equal(x.read().study.projects.length,1)
})

test('board capture survives a declined visual reservation without inventing a subject',async t=>{
 const x=setup(t);x.enable();x.grant('visualRecognition');x.gallery()
 const focus=()=>x.book.offer(scope,{account,platform:true,existingOnly:true,studyOnly:true,reviewNew:true})
 const draft={kind:'study',title:'观察翅膀',goal:'看外形',newReason:'单独学习',learningTrack:'research',collect:1,notice:true}
 const result=await focus().study(draft,live,null,()=>false)
 assert.equal(result.subjectReceipt,'capture-only')
 assert.equal(x.row().frames.length,1)
 assert.equal(x.row().recognition,undefined)
 assert.equal(x.row().anchor,undefined)
 assert.deepEqual(x.calls,[])
})

test('practiced topics can surface a later linked frame without claiming identification',async t=>{
 const x=setup(t);x.start();x.grant('visualRecognition')
 assert.ok((await x.save({note:'第一次尝试画轮廓',next:'核对参考'})).ok)
 const receipt=x.book.offerVideoStudy(scope,account,'life',live)(sampled(x.gallery()),bv)
 assert.ok(receipt.ok)
 const preview=()=>x.book.offerStudyStart(scope,{platform:true}).overview
 assert.equal(preview().frameReview,1)
 assert.equal(x.offer().coverage.frameReview,1)
 assert.match(x.offer().prompt,/仍有待核观看分镜/)
 assert.equal(x.row().anchor,undefined)
 assert.ok(x.manage({op:'removeFrame',id:x.row().id,frame:1}).ok)
 assert.equal(preview().frameReview,undefined)
 assert.equal(x.offer().coverage.frameReview,undefined)
})

test('production study preview rechecks identity and moderation, never sends names to motivation',async t=>{
 const x=setup(t);x.enable();x.grant('visualRecognition');x.gallery()
 const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=index.indexOf('    getStudyStart:'),end=index.indexOf('    studyAvailable:',start)
 let revision=1,valid=true,reads=0
 const deps={isLocalLifeScope:()=>false,platformSkillLearningScope:()=>scope,platformSkillLearningRevision:()=>revision,
   trustedLifeAccountTag:()=>account,platformPracticeActive:live,localSkillLearning:x.book,
   interactionMemeLookup:{portraitLeads:async()=>{reads++;return {names:['小青'],valid:()=>valid}}}}
 const {getStudyStart}=new Function(...Object.keys(deps),'return ({'+index.slice(start,end)+'})')(...Object.values(deps))
 const preview=()=>getStudyStart(account,{preview:true})
 assert.equal(getStudyStart(other,{preview:true}),null)
 assert.equal(getStudyStart(account).overview.roleLeads,undefined)
 assert.equal(reads,0)
 const available=await preview()
 assert.equal(available.overview.roleLeads,1)
 assert.equal(available.overview.discovery,1)
 assert.doesNotMatch(JSON.stringify(available),/小青|蓝色小帽|BV1/)
 valid=false
 assert.equal((await preview()).overview.roleLeads,undefined)
 const pending=preview();revision++
 assert.equal(await pending,null)
 assert.equal(x.read().study.projects.length,0)
})

test('已有主参考只遮盖自己的图，后续两张不同视频逐图核对，重启和移除不串号',async t=>{
 const x=setup(t,{vision:async q=>q.task==='locate'?{subjects:[{cell:1,box:[10,10,950,900],features:'白色帽子',doubt:'不同角度'}]}:
   {features:'蓝色帽子',doubt:'遮挡',verdict:'candidate',cell:1}})
 const {id}=x.start()
 x.gallery()
 await x.save({collect:1});await x.save({observe:{frame:1,label:'奶蛙'}})
 assert.ok(x.manage({op:'confirmCard',id}).ok)
 const anchor=x.row().anchor
 for(const bvid of ['BV2abc234567','BV3abc234567']){
   const frame=x.gallery(account,bvid)
   const value=observedVideo({ok:true,bvid,info:{bvid,title:'奶蛙新的视角'}},
     {proof:{bvid},accountTag:account,bvid,visual:{status:'analyzed'},visualGalleryId:frame.id,frameTimesMs:[2000,5000]})
   assert.equal(x.book.offerVideoStudy(scope,account,'life',live)(value,bvid).status,'linked')
 }
 assert.deepEqual(x.row().pendingFrames,[2,3])
 assert.match(x.offer().prompt,/pendingReview/)
 assert.equal(x.offer().coverage.frameReview,1)
 await x.save({locate:{frame:2}},()=>false)
 assert.deepEqual(x.row().pendingFrames,[2,3])
 assert.equal((await x.save({locate:{frame:2}})).research,'received')
 assert.deepEqual(x.row().pendingFrames,[3])
 assert.equal((await x.save({locate:{frame:3}})).research,'received')
 assert.deepEqual(createLifeSkillLearning({stateDir:x.stateDir}).inspect(scope).study.projects[0].pendingFrames,[])
 assert.ok(x.manage({op:'removeFrame',id,frame:3}).ok)
 assert.deepEqual(x.row().pendingFrames,[])
 assert.equal(x.row().anchor,anchor)
 assert.equal(x.row().frames[1].portrait,undefined)
 assert.equal(x.row().progress?.attempts||0,0)
})

test('主人主会话可回忆并练习两格之外的文字技能，过期引用不能重放',async t=>{
 const x=setup(t);x.enable()
 const title='湖面短句节奏'
 for(const topic of [title,'木窗轮廓','木桥远近','溪谷回音']){
  assert.ok(x.book.fromSession(scope,{title:topic,goal:'练习'+topic,learningTrack:'skill'},'有空试试'+topic,live).ok)
 }
 const find=()=>x.read().study.projects.find(r=>r.title===title)
 assert.equal(x.read().study.projects.findIndex(r=>r.title===title),3)
 assert.equal(x.book.skillRecall(scope,title,live,{publicOnly:true}).length,0)
 const main=session(t,x,null,null,{
   getStudyRecognition:(q,current)=>x.book.skillRecall(scope,q,current,{owner:true}),
   practiceStudy:(target,args,current)=>x.book.practiceFromSession(scope,target,args,current)
 })
 main.insert('想练习'+title)
 const result=await main.recall(title)
 const card=result.privateRecognitions[0]
 assert.ok(card.needsAcceptance&&card.practiceRef)
 assert.match(card.summary,/湖面短句节奏/)
 const args={practice_ref:card.practiceRef,accept_reason:'试一试有停顿的短句',practice_note:'风停。湖醒。',practice_next:'再试长短交替'}
 assert.equal((await main.submit(args)).status,'practiced')
 assert.equal((await main.submit(args)).ok,false)
 assert.equal(find().progress.attempts,1)
 assert.equal(find().step.note,args.practice_note)
 assert.ok(x.read().study.projects.filter(r=>r.title!==title).every(r=>!r.step))
 assert.deepEqual(x.calls,[])
})

test('自编图像处理、复看真实成图、入库后跨题重组，原材料及授权不随方法迁移',async t=>{
 const {cropStudyImage}=await import('../lib/study-image-crop.mjs')
 const box=[30,50,930,950],reviews=[]
 let calls=0
 const x=setup(t,{canStyle:()=>true,vision:async input=>{
   calls++
   if(input.task==='expressionDraft')return {usable:true,box,cell:2,label:'微笑'}
   assert.equal(input.task,'expressionReview')
   reviews.push(input.images[0])
   return {usable:true,review:'轮廓清楚'}
 },cropExpression:(bytes,loc)=>cropStudyImage(bytes,loc,{python:process.env.PYTHON||'python'})})
 x.enable();x.gallery(account,bv,expressionJpeg)
 const start=title=>x.book.offerStudyStart(scope).save({title,goal:'表达不同情绪',learningTrack:'skill',note:'先找素材',next:'试构图'},live)
 const {id}=start('瞬间印象')
 assert.ok(id)
 const route=['gallery.collect','expression.draft','expression.review','expression.save']
 const projects=o=>JSON.parse(o.prompt.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
 const run=(i,input,o=x.offer())=>{
   const r=projects(o)[0]
   return o.study({kind:'study',id:r.id,use:{tool:route[i],input},compose:{ref:r.capabilities.ref,
     intent:i?{choice:'continue'}:{choice:'act',purpose:'留下想用的表情'},...(!i?{route}:{})}},live,undefined,live)
 }
 assert.equal((await run(0,1)).compositionStatus,'advance')
 const draft=effects=>({frame:1,lettering:false,effects})
 const effects=['right',{op:'contrast',percent:145},{op:'border',width:7,rgb:[35,96,180]},
   {op:'pixels',code:[['diff','r','b'],['max','v1','y']],rgb:['v2','g','r']}]
 const reflect={note:'试着偏转画面',method:'旋转后强调边缘',review:'外框很醒目',next:'下次换颜色',keepImage:true}
 for(const invalid of [[],['exec'],[...effects,{op:'path'}],Array(9).fill('gray'),[{op:'contrast',percent:201}],[{from:id,number:1,step:1}]]){
   assert.equal((await run(1,draft(invalid))).ok,false)
 }
 assert.equal(calls,0)
 assert.equal((await run(1,draft(effects))).compositionStatus,'advance')
 assert.equal((await x.save(reflect)).ok,false)
 const base=()=>({base:x.row().expression.version})
 assert.equal((await run(2,base())).compositionStatus,'advance')
 assert.equal((await x.save(reflect)).ok,false)
 const saved=await run(3,base())
 assert.equal(saved.compositionStatus,'complete')
 assert.deepEqual(readFileSync(join(x.stateDir,'comment-memes',saved.expression.name+'.jpg')),reviews[0])
 assert.equal(x.row().imageMethod,undefined)
 assert.ok((await x.save({...reflect,keepSteps:[1,2,3,4]})).ok)
 const {entry}=x.row().imageMethod
 assert.deepEqual(x.row().imageMethod,{entry,effects})
 assert.deepEqual(x.row().routine.route,route)
 assert.ok((await x.save({expression:{action:'finish',...base()}})).ok)
 assert.ok((await x.offer().study({kind:'study',title:'林间一瞬',goal:'寻找林间反应',learningTrack:'skill',note:'换一张画面',next:'比较色彩'},live)).ok)
 x.gallery(account,'BV1abc234568',expressionJpeg)
 assert.equal((await run(0,1)).compositionStatus,'advance')
 const borrowed={from:id,number:entry,step:3}
 assert.equal((await run(1,draft([{...borrowed,number:entry-1}]))).ok,false)
 assert.equal((await run(1,draft([{...borrowed,step:4},borrowed,'gray']))).compositionStatus,'advance')
 assert.deepEqual(x.row().expression.effects,[effects[3],effects[2],'gray'])
 assert.equal(x.row().imageMethod,undefined)
 assert.equal((await run(2,base())).compositionStatus,'advance')
 assert.notDeepEqual(reviews[0],reviews[1])
 const old=x.offer()
 assert.ok(x.grant('archive',false).ok)
 assert.equal((await run(3,base(),old)).ok,false)
 assert.doesNotMatch(x.offer().prompt,/imageMethod|偏转画面.*effects/)
 assert.equal(createLifeSkillLearning({stateDir:x.stateDir}).inspect(scope).study.projects.find(r=>r.id===id).imageMethod.entry,entry)
})

test('图像步骤不能进入公共规范化或在渲染器不可用时被静默忽略',async t=>{
 const {cropStudyImage}=await import('../lib/study-image-crop.mjs')
 const loc={box:[0,0,1000,1000],effects:['gray']}
 assert.equal(await cropStudyImage(expressionJpeg,loc,{allowNode:true}),null)
 assert.equal(await cropStudyImage(expressionJpeg,{...loc,publicMime:'image/jpeg'},{python:process.env.PYTHON||'python'}),null)
 let called=false
 const x=setup(t,{canStyle:()=>{throw Error('offline')},cropExpression:()=>{called=true}})
 x.start();x.gallery(account,bv,expressionJpeg)
 assert.equal((await x.save({collect:1})).research,'received')
 assert.doesNotMatch(x.offer().prompt,/自编 effects/)
 assert.equal((await x.save({expression:{action:'draft',frame:1,lettering:false,effects:['gray']}})).ok,false)
 assert.equal(called,false)
 assert.equal(x.row().expression,undefined)
})

test('渲染器在取材后或复看时退出，迟到的程序结果无权升级草稿',async t=>{
 let ready=true,reads=0,stop=false
 const x=setup(t,{canStyle:()=>ready,vision:async input=>{
   if(input.task==='expressionDraft')return {usable:true,box:[0,0,1000,1000],cell:1,label:'好奇'}
   if(stop)ready=false
   return {usable:true,review:'有层次'}
 },cropExpression:async bytes=>{reads++;return bytes}})
 x.start();x.gallery(account,bv,expressionJpeg)
 assert.equal((await x.save({collect:1})).research,'received')
 const effects=[{op:'pixels',code:[['max','x','r']],rgb:['v1','b','g']}]
 assert.equal((await x.save({expression:{action:'draft',frame:1,lettering:false,effects}})).pixelStatus,'pixels-draft')
 const draft=x.row().expression
 const review=()=>x.save({expression:{action:'review',base:draft.version}})
 ready=false
 assert.notEqual((await review()).research,'received')
 assert.deepEqual(x.row().expression,draft)
 assert.equal(reads,1)
 ready=true;stop=true
 assert.notEqual((await review()).research,'received')
 assert.deepEqual(x.row().expression,draft)
 assert.equal(reads,2)
})

test('图像程序先验证引用与跨步骤预算，拒绝时不调用视觉和渲染',async t=>{
 let calls=0
 const x=setup(t,{canStyle:live,vision:async()=>{calls++},cropExpression:async()=>{calls++}})
 x.start();x.gallery(account,bv,expressionJpeg)
 assert.equal((await x.save({collect:1})).research,'received')
 const pixel={op:'pixels',code:[['min','g',128]],rgb:['v1','g','b']}
 const before=x.read().revision
 for(const effects of [[{...pixel,rgb:['v2',0,0]}],[{...pixel,code:[['gt','v1',0]]}],
   [{...pixel,code:Array(16).fill(pixel.code[0])},pixel],[{...pixel,code:[['add','x',-1]]}],
   [{...pixel,code:[['run','r','g']]}],[{...pixel,mood:'joyful'}]]){
   const result=await x.save({expression:{action:'draft',frame:1,lettering:false,effects}})
   assert.equal(result.issue,'invalid-pixels')
 }
 assert.equal(x.read().revision,before)
 assert.equal(calls,0)
})
