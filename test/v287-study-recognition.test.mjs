import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {studyVisionPrompt} from '../lib/life-study-studio.mjs'
import {addLifeVideoGallery} from '../lib/life-video-gallery.mjs'
import {validRecognition,validRegion} from '../lib/study-recognition.mjs'
import {createColdSnapshot,verifyColdSnapshot} from '../lib/cold-state-snapshot.mjs'
const scope='b'.repeat(16),account='a'.repeat(16),other='c'.repeat(16),live=()=>true
const first={cell:1,box:[100,200,400,900],features:'圆脸和宽帽檐',doubt:'侧脸遮挡'}
const second={cell:2,box:[500,0,950,800],features:'长耳和短披风',doubt:'没有正面'}
const report={features:'圆脸，短脚',doubt:'遮挡耳朵',verdict:'candidate',cell:1}
const lines=[[[10,10],[20,30],[100,100]]]
const draw={note:'尝试圆脸外形',lines,review:'头身比例需调整',next:'换个视角核对'}
const reference={label:'示例甲',features:'圆脸和帽檐',edition:'版本甲'}
function fixture(t){
  const parent=mkdtempSync(join(tmpdir(),'fish-recognition-')),stateDir=join(parent,'core')
  mkdirSync(stateDir);t.after(()=>rmSync(parent,{recursive:true,force:true}))
  let clock=Date.now(),n=0,calls=[],handler=()=>report
  const gallery=(tag=account,video='BV'+String(++n).padStart(10,'0'))=>{
    if(n===0)n++
    const id=(++n).toString(16).padStart(32,'0'),dir=join(stateDir,'vision-perception-captures',id)
    mkdirSync(dir,{recursive:true})
    const file='storyboard-01.jpg',bytes=Buffer.from([255,216,n,255,217])
    writeFileSync(join(dir,file),bytes)
    const result=addLifeVideoGallery(stateDir,{account:tag,bvid:video,verified:true,at:++clock,analysis:'示例画面有两个主体',
      captures:[{id,kind:'storyboard',images:[{file,times:[1,3],gridCols:2,gridRows:1}]}]})
    assert.ok(result.ok);return {bytes,video}
  }
  const book=createLifeSkillLearning({stateDir,now:()=>++clock,vision:async input=>{
    calls.push(input);assert.ok(input.live());assert.ok(studyVisionPrompt(input).length);return handler(input)
  }})
  const inspect=(s=scope)=>book.inspect(s),find=id=>inspect().study.projects.find(r=>r.id===id)
  const manage=(args,s=scope)=>book.manage(s,{...args,revision:inspect(s).revision},live)
  const grant=(key,enabled=true,s=scope)=>assert.ok(manage({op:'studyPermission',key,enabled},s).ok)
  const suggest=(ref,s=scope)=>{const result=manage({op:'suggest',title:'形象练习',goal:'观察场景中的形象',...(ref?{reference:ref}:{})},s)
    assert.ok(result.ok);return result.id}
  const offer=(s=scope)=>book.offer(s,{platform:true,account})
  const save=(id,args,reserve=live,current=live)=>offer().study({kind:'study',id,...args},current,null,reserve)
  const ready=()=>{for(const key of ['enabled','archive','bili','sketch','visualPractice','inbox'])grant(key)}
  const focus=id=>save(id,{focus:true})
  const setupAnchor=async()=>{
    const id=suggest(),g=gallery()
    assert.equal((await save(id,{collect:1})).research,'received')
    handler=()=>report
    assert.equal((await save(id,{observe:{frame:1,label:reference.label}})).research,'received')
    assert.ok(manage({op:'confirmCard',id}).ok)
    assert.ok(manage({op:'guide',id,guidance:'核对作品版本',term:'',reference:{...find(id).reference,edition:reference.edition}}).ok)
    return {id,g}
  }
  return {parent,stateDir,book,inspect,find,manage,grant,suggest,offer,save,ready,focus,gallery,setupAnchor,calls,setHandler:fn=>{handler=fn}}
}
test('多主体定位走原课题与视觉授权，区域校验和撤权失败不覆盖当前结果',async t=>{
  const x=fixture(t);x.ready()
  const id=x.suggest();x.gallery();assert.equal((await x.save(id,{collect:1})).research,'received')
  assert.equal(x.inspect().study.visualRecognition,true)
  x.grant('visualRecognition',false)
  assert.equal((await x.save(id,{locate:{frame:1}})).ok,false)
  x.grant('visualRecognition');x.setHandler(()=>({subjects:[first,second]}))
  assert.equal((await x.save(id,{locate:{frame:1}},()=>false)).research,'deferred')
  assert.equal(x.calls.length,0)
  assert.equal((await x.save(id,{locate:{frame:1}})).research,'received')
  const rec=x.find(id).recognition
  assert.deepEqual(rec.subjects,[first,second])
  assert.match(x.offer().prompt,/recognize/)
  for(const subjects of [[{...first,box:[900,0,10,50]}],[{...first,cell:3}],[first,first],[{...first,evil:'x'}],Array(9).fill(first)]){
    x.setHandler(()=>({subjects}))
    assert.equal((await x.save(id,{locate:{frame:1}})).research,'unavailable')
    assert.deepEqual(x.find(id).recognition,rec)
  }
  x.setHandler(()=>{x.grant('visualRecognition',false);return {subjects:[]}})
  assert.equal((await x.save(id,{locate:{frame:1}})).reason,'revoked')
  assert.deepEqual(x.find(id).recognition,rec)
  assert.doesNotMatch(x.offer().prompt,/主体序号/)
  x.grant('visualRecognition')
  assert.ok(x.manage({op:'dismissRecognition',id}).ok)
  assert.equal(x.find(id).recognition,undefined)
  x.setHandler(()=>({subjects:[]}))
  assert.equal((await x.save(id,{locate:{frame:1}})).research,'empty')
  assert.deepEqual(x.find(id).recognition.subjects,[])
  assert.ok(x.manage({op:'removeFrame',id,frame:1}).ok)
  assert.equal(x.find(id).recognition,undefined)
  assert.equal(validRegion([0,0,1000,1000]),true)
  assert.equal(validRegion([0,0,1000,1001]),false)
  assert.equal(validRecognition(rec,[]),false)
})
test('已确认参考图原件损坏时旧角色回忆失效，历史确认记录不被覆写',async t=>{
 const x=fixture(t);x.ready()
 const {id,g}=await x.setupAnchor()
 const {anchor,reference:before}=x.find(id)
 const original=join(x.stateDir,'local-workbench',scope,'projects',String(id),anchor+'.jpg')
 assert.deepEqual(readFileSync(original),g.bytes)
 const first=x.book.characterRecall(scope,before.label,live)
 assert.match(first[0].summary,/有已确认参考图/)
 assert.equal(first.validateRecall(),true)
 writeFileSync(original,Buffer.from([255,216,0,255,217]))
 assert.equal(first.validateRecall(),false)
 const later=x.book.characterRecall(scope,before.label,live)
 assert.match(later[0].summary,/曾确认参考图，原件当前不可用/)
 assert.equal(later.validateRecall(),true)
 assert.deepEqual(x.find(id).reference,before);assert.equal(x.find(id).anchor,anchor)
 writeFileSync(original,g.bytes)
 assert.match(x.book.characterRecall(scope,before.label,live)[0].summary,/有已确认参考图/)
})
test('无需名字，分批覆盖全部开放档案，保留同名异版，真实参考图复核且没有跨域候选',async t=>{
  const x=fixture(t);x.ready();x.grant('visualRecognition')
  const {id:anchor,g}=await x.setupAnchor()
  const candidates=[anchor]
  for(let i=0;i<9;i++)candidates.push(x.suggest({label:'示例甲',features:'另一幅图像描述 '+i,edition:'版本 '+i}))
  const paused=x.suggest({label:'不开放身份',features:'不能调取'});assert.ok(x.manage({op:'pause',id:paused}).ok)
  const hidden=x.suggest({label:'异域身份',features:'不能调取'},other)
  const id=x.suggest(),sample=x.gallery()
  assert.equal((await x.save(id,{collect:1})).research,'received')
  x.setHandler(input=>{assert.deepEqual(input.images,[sample.bytes]);return {subjects:[first,second]}})
  assert.equal((await x.save(id,{locate:{frame:1}})).research,'received')
  const pages=[]
  x.setHandler(input=>{
    assert.equal(input.task,'recognize');assert.deepEqual(input.subject,second)
    assert.deepEqual(input.images,[sample.bytes])
    const prompt=studyVisionPrompt(input)
    assert.doesNotMatch(prompt,/异域身份|不开放身份|local-workbench|\.jpg/)
    const ids=input.catalog.map(c=>c.id);pages.push(ids)
    return {matches:[{id:ids[0],reason:'帽檐相近，可能存在不同版本'}]}
  })
  assert.equal((await x.save(id,{recognize:{subject:2}})).research,'received')
  assert.equal(x.find(id).recognition.scan.checked,8)
  // Focus changes sort project heads but must not change the scan ordering.
  await x.focus(anchor);await x.focus(id)
  assert.equal((await x.save(id,{recognize:{subject:2}})).research,'received')
  assert.deepEqual(pages.flat(),candidates);assert.equal(x.find(id).recognition.scan.checked,10)
  assert.equal((await x.save(id,{recognize:{subject:2}})).research,'duplicate')
  assert.equal(pages.length,2)
  assert.equal((await x.save(id,{verifyRecognition:{id:paused}})).ok,false)
  assert.equal((await x.save(id,{verifyRecognition:{id:pages[1][0]}})).research,'unavailable')
  x.setHandler(input=>{
    assert.equal(input.task,'verifyRecognition');assert.deepEqual(input.images,[sample.bytes,g.bytes])
    assert.equal(input.reference.edition,reference.edition)
    return {verdict:'uncertain',evidence:'背面和遮挡较多'}
  })
  assert.equal((await x.save(id,{verifyRecognition:{id:anchor}})).research,'received')
  assert.deepEqual(x.find(id).recognitionView.scan.matches[0].comparison,{verdict:'uncertain',evidence:'背面和遮挡较多'})
  assert.equal(x.find(id).reference,undefined);assert.equal(x.find(id).studyCard,undefined)
  x.setHandler(()=>({verdict:'similar',evidence:'帽檐和脸部位置接近'}))
  assert.equal((await x.save(id,{verifyRecognition:{id:anchor}})).research,'received')
  x.setHandler(input=>{assert.equal(input.reference.edition,reference.edition);assert.deepEqual(input.images,[sample.bytes,g.bytes]);return {...report,cell:2,verdict:'similar'}})
  assert.equal((await x.save(id,{observe:{frame:1,label:reference.label,subject:2,compareTo:anchor}})).research,'received')
  assert.equal(x.find(id).studyCard.compared.id,anchor)
  assert.deepEqual(x.find(id).studyCard.region,second.box)
  assert.ok(x.manage({op:'dismissCard',id}).ok)
  assert.equal(x.book.characterRecall(scope,'示例甲',live).length,2)
  x.manage({op:'guide',id:anchor,guidance:'改版',term:'',reference:{...reference,edition:'新版本'}})
  assert.equal(x.find(id).recognitionView.stale,true)
  assert.deepEqual(x.find(id).recognitionView.unscanned,[1,2])
  assert.equal(x.find(id).recognitionView.scan,undefined)
  assert.equal((await x.save(id,{verifyRecognition:{id:anchor}})).ok,false)
  // Unknown or out-of-batch references cannot be injected by model output.
  x.setHandler(()=>({matches:[{id:999999,reason:'不存在的档案'}]}))
  assert.equal((await x.save(id,{recognize:{subject:2}})).research,'unavailable')
  assert.equal(x.find(id).recognitionView.stale,true)
  x.setHandler(()=>({matches:[]}))
  assert.equal((await x.save(id,{recognize:{subject:2}})).research,'received')
  assert.equal(x.find(id).recognition.scan.checked,8)
  assert.equal(x.find(id).recognitionView.stale,undefined)
  assert.throws(()=>x.book.image(other,{id,frame:1,revision:x.inspect().revision},live))
  assert.ok(hidden)
})
test('选区可用于实际观察、确认及试画；新视频验证必须晚于冻结画稿且来自另一作品',async t=>{
  const x=fixture(t);x.ready();x.grant('visualRecognition')
  const id=x.suggest(),old=x.gallery();await x.save(id,{collect:1})
  x.setHandler(()=>({subjects:[first,second]}));await x.save(id,{locate:{frame:1}})
  x.setHandler(input=>{assert.deepEqual(input.subject,first);return report})
  assert.equal((await x.save(id,{observe:{frame:1,label:reference.label,subject:1}})).research,'received')
  assert.deepEqual(x.find(id).studyCard.region,first.box)
  assert.ok(x.manage({op:'confirmCard',id}).ok)
  assert.deepEqual(x.find(id).anchorRegion,first.box)
  x.setHandler(input=>{assert.equal(input.task,'draw');assert.deepEqual(input.region,first.box);return draw})
  assert.equal((await x.save(id,{draw:{frame:1}})).research,'received')
  const draft=x.find(id).artifact,source=x.find(id).drawingSource
  assert.ok(source);assert.equal(source.entry,draft.entry)
  assert.equal((await x.save(id,{validateDrawing:{recent:1,base:draft.version}})).research,'duplicate')
  x.gallery(account,old.video)
  assert.equal((await x.save(id,{validateDrawing:{recent:1,base:draft.version}})).research,'duplicate')
  const fresh=x.gallery()
  assert.equal((await x.save(id,{validateDrawing:{recent:1,base:99}})).ok,false)
  x.setHandler(input=>{
    assert.equal(input.task,'validateDrawing');assert.deepEqual(input.images[0],fresh.bytes)
    assert.equal(input.images[1].subarray(0,8).toString('hex'),'89504e470d0a1a0a')
    assert.deepEqual(input.images[2],old.bytes);assert.deepEqual(input.reference.region,first.box)
    return {verdict:'similar',review:'帽檐结构可对应，比例仍需检查',next:'尝试侧视角'}
  })
  assert.equal((await x.save(id,{validateDrawing:{recent:1,base:draft.version}},()=>false)).research,'deferred')
  assert.equal(x.find(id).frames.length,1)
  assert.equal((await x.save(id,{validateDrawing:{recent:1,base:draft.version}})).research,'received')
  const result=x.find(id)
  assert.deepEqual(result.artifact,draft)
  assert.equal(result.frames.length,2);assert.equal(result.transferReview.entry,draft.entry)
  assert.equal(result.transferReview.hash,result.frames[1].hash)
  assert.equal(result.transferReview.verdict,'similar')
  assert.match(x.offer().prompt,/尝试侧视角/)
  assert.equal((await x.save(id,{validateDrawing:{recent:1,base:draft.version}})).research,'duplicate')
  const snapshot=join(x.parent,'snapshot')
  assert.ok(createColdSnapshot({root:x.stateDir,destination:snapshot,stoppedConfirmed:true,checkStopped:()=>({ok:true})}).ok)
  assert.ok(verifyColdSnapshot(snapshot).ok)
  assert.ok(x.manage({op:'removeFrame',id,frame:2}).ok)
  assert.equal(x.find(id).transferReview,undefined)
  x.manage({op:'guide',id,guidance:'修正版本',term:'',reference:{...x.find(id).reference,edition:'修订'}})
  assert.equal(x.find(id).drawingSource,undefined)
  assert.equal((await x.save(id,{validateDrawing:{recent:1,base:draft.version}})).ok,false)
})
test('原图字节被篡改或模型输出无效，不产生定位结果、虚假核验或新图稿',async t=>{
  const x=fixture(t);x.ready();x.grant('visualRecognition')
  const {id}=await x.setupAnchor()
  x.setHandler(()=>draw);assert.equal((await x.save(id,{draw:{frame:1}})).research,'received')
  x.gallery()
  x.setHandler(()=>({verdict:'pass',review:'错误',next:'错误'}))
  assert.equal((await x.save(id,{validateDrawing:{recent:1,base:1}})).research,'unavailable')
  assert.equal(x.find(id).frames.length,1)
  assert.equal(x.find(id).transferReview,undefined)
  const f=x.find(id).frames[0],path=join(x.stateDir,'local-workbench',scope,'projects',String(id),f.hash+'.jpg')
  const bytes=readFileSync(path);bytes[2]^=1;writeFileSync(path,bytes)
  const count=x.calls.length
  assert.equal((await x.save(id,{locate:{frame:1}})).research,'unavailable')
  assert.equal((await x.save(id,{validateDrawing:{recent:1,base:1}})).research,'unavailable')
  assert.equal(x.calls.length,count)
  assert.equal(x.find(id).recognition,undefined)
})

test('共享视觉输入裁剪只替换合法 JPEG 位置，保留第二张实际 PNG 线稿及撤权语义',async()=>{
  const {cropStudyInput}=await import('../lib/study-image-crop.mjs')
  const jpeg=n=>Buffer.from([255,216,n,255,217])
  const target=jpeg(1),anchor=jpeg(2),croppedTarget=jpeg(3),croppedRef=jpeg(4),png=Buffer.from('sketch')
  const calls=[]
  const crop=async(bytes,loc)=>{calls.push([bytes,loc]);return bytes===target?croppedTarget:croppedRef}
  const input={task:'verifyRecognition',images:[target,anchor],subject:first,grid:[2,1],
    reference:{grid:[2,1],region:second.box,cell:2},times:[1,3]}
  const result=await cropStudyInput(input,crop,live)
  assert.deepEqual(result.images,[croppedTarget,croppedRef])
  assert.equal(result.targetCropped,true);assert.equal(result.referenceCropped,true)
  assert.deepEqual(calls,[[target,{box:first.box,grid:[2,1],cell:1}],[anchor,{box:second.box,grid:[2,1],cell:2}]])
  assert.deepEqual(input.images,[target,anchor]);assert.match(studyVisionPrompt(result),/已经由宿主裁剪/)
  const transfer=await cropStudyInput({...input,subject:undefined,task:'validateDrawing',review:true,images:[target,png,anchor]},crop,live)
  assert.deepEqual(transfer.images,[target,png,croppedRef])
  const draft=await cropStudyInput({task:'critique',review:true,images:[target,png],region:first.box,cell:1,grid:[2,1]},crop,live)
  assert.deepEqual(draft.images,[croppedTarget,png])
  let active=true
  assert.equal(await cropStudyInput(input,async()=>{active=false;return croppedTarget},()=>active),null)
  assert.equal(await cropStudyInput(input,async()=>null,live),null)
})

test('真实工作台页面代码展示定位、局部裁剪、候选及清除当前判断',async t=>{
  const {default:vm}=await import('node:vm')
  const x=fixture(t);x.ready();x.grant('visualRecognition')
  x.suggest(reference);const id=x.suggest();x.gallery();await x.save(id,{collect:1})
  x.setHandler(()=>({subjects:[first,second]}));await x.save(id,{locate:{frame:1}})
  x.setHandler(input=>({matches:[{id:input.catalog[0].id,reason:'帽檐相近'}]}))
  await x.save(id,{recognize:{subject:1}})
  const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
  const block=src.slice(src.indexOf('  let skillLearningView='),src.indexOf('  const loadSkillLearning='))
  const crops=[]
  const node=(tag,text='',kind='')=>({tag,text,kind,isConnected:true,children:[],dataset:{},classList:{add(){}},removeAttribute(){},showModal(){this.open=true},listeners:{},naturalWidth:200,naturalHeight:100,get firstChild(){return this.children[0]},
    get options(){return this.children},prepend(el){this.children.unshift(el)},appendChild(el){this.children.push(el)},replaceChildren(...items){this.children=items},
    setAttribute(key,value){this[key]=value},addEventListener(name,fn){this.listeners[name]=fn},querySelector(){return null},
    getContext(){return {drawImage(...args){crops.push(args.slice(1))}}}})
  const add=(el,...items)=>{for(const item of items)if(item)el.appendChild(item);return el}
  const header=node('header'),description=node('p')
  const root=node('main'),ctx={node,add,$:id=>({'skill-page-actions':header,'skill-page-description':description})[id],btn:(text,run)=>Object.assign(node('button',text),{run}),info:text=>node('p',text),
    skillLearningContent:root,mobileViewOnly:false,formatLocalTime:String,confirmAction:async()=>true,
    request:async(path,body)=>body?.op==='nativeWorkspace'?{ok:true,workspace:{status:'empty'},localLifePlansRevision:'identity'}:({...x.book.image(scope,body,live),localLifePlansRevision:'identity'})}
  const render=vm.runInNewContext(block+'\nrenderStudy',ctx)
  const find=(p,predicate)=>predicate(p)?p:p.children.map(el=>find(el,predicate)).find(Boolean)
  x.grant('library',false)
  const data=x.inspect()
  render({...data.study,workspaceReady:true},false,x.manage,live,'identity',data.revision)
  const filter=find(root,e=>e['aria-label']==='更多课题筛选')
  assert.ok(filter.options.some(o=>o.value==='unclassified'))
  filter.value='unclassified';filter.listeners.change()
  const learning=find(header,e=>e.text==='学习设置'),workspace=find(header,e=>e.text==='配置工作区')
  const settings=find(root,e=>e.id==='study-settings'),workPane=find(root,e=>e.id==='study-workspace-settings')
  const learningPane=find(root,e=>e.id==='study-learning-settings'),home=find(root,e=>e.kind==='study-area')
  const back=find(root,e=>e.text==='返回学习课题')
  assert.equal(learning['aria-controls'],learningPane.id)
  assert.equal(workspace['aria-controls'],workPane.id)
  assert.equal(settings.hidden,true)
  workspace.listeners.click()
  assert.equal(settings.hidden,false)
  assert.equal(home.hidden,true)
  assert.equal(workPane.hidden,false)
  assert.equal(learningPane.hidden,true)
  assert.equal(workspace['aria-expanded'],'true')
  assert.equal(learning['aria-expanded'],'false')
  workspace.listeners.click()
  assert.equal(settings.hidden,true)
  assert.equal(home.hidden,false)
  learning.listeners.click()
  assert.equal(settings.hidden,false)
  assert.equal(learningPane.hidden,false)
  assert.equal(workPane.hidden,true)
  assert.equal(learning['aria-expanded'],'true')
  assert.equal(workspace['aria-expanded'],'false')
  assert.ok(find(learningPane,e=>e.text==='取材来源与主会话权限'))
  assert.ok(find(learningPane,e=>e.text==='开启常用取材'))
  assert.equal(find(workPane,e=>e.text==='开启常用取材'),undefined)
  assert.equal(find(root,e=>/开启课题绘图|关闭课题绘图|看图试画与自检|关闭角色再认/.test(e.text)),undefined)
  workspace.listeners.click()
  assert.equal(workPane.hidden,false)
  assert.equal(learningPane.hidden,true)
  back.listeners.click()
  assert.equal(settings.hidden,true)
  assert.equal(home.hidden,false)
  learning.listeners.click()
  learning.listeners.click()
  assert.equal(settings.hidden,true)
  assert.equal(home.hidden,false)
  assert.equal(x.inspect().revision,data.revision)
  // Ordinary re-render retains the intended page until the owner closes it.
  learning.listeners.click()
  root.replaceChildren()
  render({...data.study,workspaceReady:true},false,x.manage,live,'identity',data.revision)
  assert.equal(find(root,e=>e.id==='study-learning-settings').hidden,false)
  assert.equal(find(root,e=>e.id==='study-workspace-settings').hidden,true)
  find(root,e=>e.text==='返回学习课题').listeners.click()
  find(root,e=>e.dataset.section==='records').listeners.click()
  assert.ok(find(root,e=>e.text?.includes('主体定位 · 2 个')))
  assert.ok(find(root,e=>e.text?.includes('已检索 1 / 1')))
  assert.ok(find(root,e=>e.text?.includes('帽檐相近')))
  await find(root,e=>e.text==='查看分镜 1').listeners.click()
  find(root,e=>e.alt==='第 1 张参考分镜').onload()
  assert.deepEqual(crops[0].slice(0,4),[10,20,30,70])
  assert.deepEqual(crops[1].slice(0,4),[150,0,45,80])
  await find(root,e=>e.text==='主体 2 独立建档').run()
  const modal=find(root,e=>e.tag==='dialog')
  assert.ok(modal.open)
  const field=label=>find(modal,e=>e.tag==='label'&&e.children[0].text===label).children[1]
  assert.equal(field('辨识特征与画法').value,second.features)
  field('课题轨道').value='skill'
  field('想学什么').value='第二个主体'
  field('希望她能解决什么问题').value='观察耳朵'
  field('角色名或自定义代号').value='长耳'
  await find(modal,e=>e.text==='确认并独立建档').listeners.click()
  assert.deepEqual(x.inspect().study.projects[0].anchorRegion,second.box)
  await find(root,e=>e.text==='清除当前再认判断').run()
  assert.equal(x.find(id).recognition,undefined)
})

test('生产视觉适配器三条路线共用真实局部输入准备，不把未核验或撤权裁剪送入模型',async()=>{
  const {default:vm}=await import('node:vm'),{cropStudyInput}=await import('../lib/study-image-crop.mjs')
  const {localStudyVision}=await import('../lib/life-study-vision.mjs')
  const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  const {createNativeStudyHost}=await import('../lib/study-native-host.mjs')
  const block=src.slice(src.indexOf('  const studyVisualCurrent='),src.indexOf('  const studyThoughtSettlement=createStudyThoughtSettlement('))
  const raw=Buffer.from([255,216,1,255,217]),local=Buffer.from([255,216,2,255,217])
  const answer={matches:[]},route={provider:'test',model:'demo'},cfg={visionEnabled:true,visionLocalModel:'demo',pythonPath:'main-runtime'}
  let mode='independent_dsh',count=0,cropCount=0,fail=false,revoke=false
  const signal=new AbortController().signal
  const ctx={cfg,dshm:false,studyVisionPrompt,localStudyVision,cropStudyInput,
    modelInvocationJournal:{measureVision:({expectedScope},run)=>{assert.equal(expectedScope,account);return run({})}},stateDir:'test-state',refreshCfg(){},createLifeSkillLearning:args=>args,
    platformPracticeActive:live,platformReady:live,lifeOpportunityAccountReady:live,automaticSession:{current:live},
    accountBinding:{status:()=>({blocked:false})},trustedLifeAccountTag:()=>account,videoVisionState:{epoch:'one'},
    videoVisionCurrent:e=>cfg.visionEnabled&&e==='one',resolvedVisionMode:()=>mode,
    productionVisionPython:({mode,mainPython,selectedVisionPython})=>mode==='independent_local'?mainPython:selectedVisionPython,
    selectHealthyVisionPython:()=>({path:'vision-runtime'}),storagePyEnv:()=>({}),cropStudyImage:async(bytes,loc,opts)=>{
      cropCount++;assert.deepEqual(bytes,raw);assert.deepEqual(loc.box,first.box)
      assert.equal(opts.python,mode==='independent_local'?'main-runtime':'vision-runtime')
      if(revoke)cfg.visionEnabled=false
      return fail?null:local
    },lifeResourceScheduler:{run:async(opts,fn)=>fn(()=>{})},
    createNativeStudyHost,ctx:{effect(){} },hostAttachmentStore:()=>null,hostModel:()=>({}),hostSelection:()=>route,resolveVisionModelRoute:()=>route,resolveHostModelRoute:()=>route,hostSourceIdentity:()=> 'one',
    recordModelTask(){count++},instanceWork:{run:fn=>fn()},pauseableHostModels:{run:fn=>fn(signal)},
    runHostModelText:async packet=>{assert.equal(packet.images[0].data,local.toString('base64'));assert.match(packet.prompt,/已.*裁剪/);return JSON.stringify(answer)},
    embeddingRuntime:{withVisionRuntime:(model,fn)=>fn({model,signal,request:async body=>{
      const blocks=body.messages[0].content
      assert.equal(blocks[1].image_url.url,'data:image/jpeg;base64,'+local.toString('base64'))
      assert.match(blocks[0].text,/已.*裁剪/)
      return {choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]}
    }})},
    localVisionModels:{reviewStudyImages:async(model,prompt,images,{onDispatch})=>{
      assert.equal(images[0],local.toString('base64'));assert.match(prompt,/已.*裁剪/);onDispatch();return JSON.stringify(answer)
    }}}
  const api=vm.runInNewContext(block+'\nlocalSkillLearning',ctx)
  const input={task:'recognize',images:[raw],grid:[2,1],times:[1,3],subject:first,catalog:[],live}
  for(mode of ['independent_dsh','independent_native','independent_local'])assert.equal(JSON.stringify(await api.vision(input)),JSON.stringify(answer))
  assert.equal(count,3);assert.equal(cropCount,3)
  fail=true;assert.equal(await api.vision(input),null);assert.equal(count,3)
  fail=false;revoke=true;assert.equal(await api.vision(input),null);assert.equal(count,3)
})

test('多主体各自续查、切换后复核补充视角，冲突不能作相似依据，主档失效同步清空当前投影',async t=>{
 const x=fixture(t)
 for(const k of ['enabled','archive','bili'])x.grant(k)
 const {id:ref,g}=await x.setupAnchor()
 const profile=x.gallery()
 await x.save(ref,{collect:1})
 x.setHandler(()=>({...report,verdict:'similar',traits:{view:'左侧面'},cell:2}))
 await x.save(ref,{observe:{frame:2,label:reference.label}})
 assert.ok(x.manage({op:'confirmCard',id:ref,additional:true}).ok)
 for(let i=0;i<8;i++)x.suggest({label:'参照'+i,features:'待核对'})
 const id=x.suggest(),target=x.gallery()
 await x.save(id,{collect:1})
 x.setHandler(()=>({subjects:[first,second]}))
 await x.save(id,{locate:{frame:1}})
 x.setHandler(({catalog})=>({matches:catalog.some(r=>r.id===ref)?[{id:ref,reason:'圆形帽檐相似'}]:[]}))
 for(const subject of [1,2,1])assert.equal((await x.save(id,{recognize:{subject}})).research,'received')
 const r=x.find(id).recognition
 assert.equal(r.scan.checked,9);assert.equal(r.others[0].checked,8)
 assert.equal(validRecognition({...r,others:[r.scan]},x.find(id).frames),false)
 assert.equal(validRecognition({...r,others:[{...r.others[0],total:8}]},x.find(id).frames),false)
 assert.equal(x.find(id).recognitionView.scan.matches[0].views[1],'左侧面')
 const verify=(subject,view)=>x.save(id,{verifyRecognition:{subject,view,id:ref}})
 x.setHandler(input=>{
   assert.deepEqual(input.subject,second)
   assert.deepEqual(input.images,[target.bytes,g.bytes])
   return {verdict:'similar',evidence:'主图相近'}
 })
 assert.equal((await verify(2,1)).research,'received')
 assert.equal(x.find(id).recognition.scan.subject,2)
 assert.equal(x.find(id).recognition.others[0].checked,9)
 x.setHandler(input=>{
   assert.deepEqual(input.images,[target.bytes,profile.bytes])
   assert.equal(input.reference.cell,2)
   assert.equal(input.reference.traits.view,'左侧面')
   return {verdict:'different',evidence:'侧面轮廓不一致'}
 })
 assert.equal((await verify(2,2)).research,'received')
 const m=x.find(id).recognitionView.scan.matches[0]
 assert.equal(m.state,'conflict');assert.equal(m.comparison.verdict,'similar')
 assert.equal(m.angles[0].comparison.verdict,'different')
 assert.match(x.offer().prompt,/"state":"conflict"/)
 const recall=x.book.characterRecall(scope,reference.label,live,{owner:false})
 assert.match(recall[0].summary,/多视角核对有分歧/)
 assert.doesNotMatch(recall[0].summary,/BV|local-workbench/)
 assert.equal((await x.save(id,{observe:{frame:1,label:reference.label,subject:2,compareTo:ref}})).ok,false)
 const calls=x.calls.length
 assert.equal((await verify(2,3)).research,'unavailable')
 assert.equal((await verify(3,1)).ok,false)
 assert.equal(x.calls.length,calls)
 assert.ok(x.manage({op:'removeFrame',id:ref,frame:2}).ok)
 assert.equal(x.find(id).recognitionView.stale,true)
 assert.equal(x.find(id).recognitionView.others,undefined)
 assert.equal(recall.validateRecall(),false)
 assert.doesNotMatch(x.book.characterRecall(scope,reference.label,live,{owner:false})[0].summary,/多视角核对有分歧/)
 assert.equal((await verify(2,1)).ok,false)
 assert.equal(x.calls.length,calls)
})

test('主人核对同一分镜内两个主体后分别建档，原题不变，移图不串档，越权及伪造区域拒绝',async t=>{
 const x=fixture(t)
 x.grant('enabled');x.grant('inbox',false);x.grant('subjects',false);x.grant('internet',false);x.grant('platformSources')
 const state=x.inspect().study
 assert.ok(state.web&&state.library&&state.archive&&state.bili)
 assert.ok(!state.inbox&&!state.internet&&!state.subjects)
 const id=x.suggest(),original=x.gallery()
 await x.save(id,{collect:1})
 x.setHandler(()=>({subjects:[first,second]}))
 await x.save(id,{locate:{frame:1}})
 const before=x.find(id)
 const request=subject=>({op:'suggest',fromSubject:{id,subject},title:'多角色练习',goal:'练习侧脸',reference:{...reference,edition:'版本'+subject}})
 assert.equal(x.manage({...request(1),replayToken:'x'}).ok,false)
 assert.equal(x.manage({...request(1),fromSubject:{id,subject:1,box:first.box}}).ok,false)
 assert.equal(x.manage(request(3)).ok,false)
 assert.equal(x.manage(request(1),other).ok,false)
 const a=x.manage(request(1)),b=x.manage(request(2))
 assert.ok(a.ok&&b.ok);assert.notEqual(a.id,b.id)
 assert.deepEqual(x.find(a.id).anchorRegion,first.box)
 assert.deepEqual(x.find(b.id).anchorRegion,second.box)
 assert.equal(x.find(b.id).anchorCell,second.cell)
 assert.deepEqual(x.find(id),before)
 x.grant('archive',false);assert.equal(x.manage(request(1)).ok,false)
 x.grant('archive')
 assert.ok(x.manage({op:'removeFrame',id,frame:1}).ok)
 assert.ok(x.manage({op:'removeFrame',id:a.id,frame:1}).ok)
 assert.equal(x.book.image(scope,{id:b.id,frame:1,revision:x.inspect().revision},live).jpeg,original.bytes.toString('base64'))
 assert.equal(x.manage(request(1)).ok,false)
})

test('不同课题的相遇须完成全档扫描与复核，主人确认后拷贝选定局部，可单独撤销',async t=>{
  const x=fixture(t);x.ready()
  const {id}=await x.setupAnchor()
  const old=x.find(id),source=x.suggest(),sample=x.gallery()
  const add={op:'adoptView',id,fromSubject:{id:source,subject:2}}
  await x.save(source,{collect:1})
  x.setHandler(()=>({subjects:[first,second]}))
  await x.save(source,{locate:{frame:1}})
  x.setHandler(()=>({matches:[{id,reason:'相似的帽子'}]}))
  await x.save(source,{recognize:{subject:2}})
  assert.equal(x.find(id).encounters[0].canAdopt,false)
  assert.equal(x.manage(add).ok,false)
  for(const verdict of ['uncertain','different','similar']){
    x.setHandler(()=>({verdict,evidence:'侧面的帽檐和衣领'}))
    const result=await x.save(source,{verifyRecognition:{subject:2,id}})
    assert.equal(result.research,'received')
    const [link]=x.find(id).encounters
    assert.equal(link.state,verdict)
    assert.equal(link.canAdopt,verdict==='similar')
    if(verdict!=='similar')assert.equal(x.manage(add).ok,false)
  }
  assert.equal(x.manage({...add,fromSubject:{id:source,subject:1}}).ok,false)
  const revision=x.inspect().revision
  x.grant('archive',false)
  assert.equal(x.manage(add).ok,false)
  x.grant('archive')
  assert.equal(x.book.manage(scope,{...add,revision},live).reason,'conflict')
  assert.equal(x.manage(add,other).ok,false)
  assert.equal(x.manage(add).ok,true)
  const after=x.find(id)
  assert.deepEqual(after.reference,old.reference);assert.equal(after.anchor,old.anchor)
  assert.equal(after.frames[1].portrait.cell,2)
  assert.deepEqual(after.frames[1].portrait.region,second.box)
  assert.equal(after.frames[1].portrait.features,second.features)
  assert.equal(x.find(source).recognitionView.stale,true)
  assert.equal(x.manage(add).ok,false)
  assert.match(x.book.characterRecall(scope,'示例甲',live)[0].summary,/长耳/)
  assert.equal(x.manage({op:'removeFrame',id:source,frame:1}).ok,true)
  assert.equal(x.book.image(scope,{revision:x.inspect().revision,id,frame:2},live).jpeg,sample.bytes.toString('base64'))
  assert.equal(x.manage({op:'removeFrame',id,frame:2}).ok,true)
  assert.equal(x.find(id).anchor,old.anchor)
  assert.doesNotMatch(x.book.characterRecall(scope,'示例甲',live)[0].summary,/长耳/)
})

test('多页档案未扫描完、来源暂停或参考修订时不能把相似判断转成补充图',async t=>{
  const x=fixture(t);x.ready();const {id}=await x.setupAnchor()
  for(let n=0;n<8;n++)x.suggest({...reference,label:'其他形象'+n})
  const source=x.suggest();x.gallery()
  await x.save(source,{collect:1})
  x.setHandler(()=>({subjects:[first]}));await x.save(source,{locate:{frame:1}})
  x.setHandler(()=>({matches:[{id,reason:'侧面接近'}]}));await x.save(source,{recognize:{subject:1}})
  x.setHandler(()=>({verdict:'similar',evidence:'两幅图的形状接近'}));await x.save(source,{verifyRecognition:{id}})
  const add={op:'adoptView',id,fromSubject:{id:source,subject:1}}
  assert.equal(x.find(id).encounters[0].complete,false);assert.equal(x.manage(add).ok,false)
  x.setHandler(()=>({matches:[]}));await x.save(source,{recognize:{subject:1}})
  assert.ok(x.find(id).encounters[0].canAdopt)
  x.manage({op:'pause',id:source})
  assert.equal(x.find(id).encounters,undefined);assert.equal(x.manage(add).ok,false)
  x.manage({op:'resume',id:source})
  x.manage({op:'guide',id,reference:{...x.find(id).reference,edition:'其他版本'},guidance:'',term:''})
  assert.equal(x.find(source).recognitionView.stale,true);assert.equal(x.manage(add).ok,false)
})

test('only independent, current, uncontested resemblances produce familiarity',async()=>{
 const {visualFamiliarity}=await import('../lib/life-cognition-bridge.mjs')
 const {recognitionCatalog}=await import('../lib/study-recognition.mjs')
 const ref={id:1,status:'active',anchor:'a',frames:[{hash:'a'}],reference:{label:'奶蛙',features:'短腿'}}
 const stamp=recognitionCatalog([ref]).stamp
 const see=(id,hash,bvid)=>({id,status:'active',frames:[{hash,bvid}],recognition:{hash,subjects:[first],
   scan:{subject:1,total:1,checked:1,catalog:stamp,matches:[{id:1,comparison:{verdict:'similar'}}]}}})
 const a=see(2,'b','BV1234567890'),b=see(3,'c','BV1234567891')
 const count=(...observed)=>visualFamiliarity([ref,...observed])
 assert.equal(count(a).size,0)
 assert.equal(count(a,see(4,'b','BV1234567891')).size,0)
 assert.equal(count(a,see(5,'d','BV1234567890')).size,0)
 assert.match(count(a,b).get(1),/眼熟，身份未定/)
 assert.equal(count(a,{...b,status:'paused'}).size,0)
 b.recognition.scan.matches[0].angles=[{comparison:{verdict:'different'}}]
 assert.equal(count(a,b,see(6,'e','BV1234567892')).size,0)
 ref.reference.features='长腿'
 assert.equal(count(a,b,see(6,'e','BV1234567892')).size,0)
})

test('全档后复核漏选异版，按主体排除误认并阻止重用，保留另一主体',async t=>{
 const x=fixture(t);x.ready()
 const {id}=await x.setupAnchor(),otherId=x.suggest({...reference,edition:'另一版'}),source=x.suggest()
 const sample=x.gallery()
 await x.save(source,{collect:1});x.setHandler(()=>({subjects:[first,second]}))
 await x.save(source,{locate:{frame:1}})
 assert.deepEqual(x.find(source).recognitionView.unscanned,[1,2])
 const scan=subject=>x.save(source,{recognize:{subject}})
 x.setHandler(()=>({matches:[{id,reason:'相似的帽檐'}]}))
 await scan(1)
 let view=x.find(source).recognitionView
 assert.deepEqual(view.unscanned,[2]);assert.deepEqual(view.scan.matches[0].pendingViews,[1])
 assert.deepEqual(view.scan.possibleOmissions.map(r=>r.id),[otherId])
 await scan(2)
 x.setHandler(()=>({verdict:'similar',evidence:'帽檐相似，衣领不清'}))
 await x.save(source,{verifyRecognition:{id,subject:1}})
 const recheck=recheck=>x.save(source,{recognize:{subject:1,recheck}})
 assert.equal((await recheck(id)).ok,false)
 x.setHandler(()=>({matches:[]}))
 const otherScan=()=>x.save(source,{recognize:{subject:2,recheck:otherId}})
 assert.equal((await otherScan()).research,'empty')
 assert.equal(x.find(source).recognitionView.scan.recheckedEmpty,1)
 assert.equal((await otherScan()).ok,false)
 const inputs=[]
 x.setHandler(input=>{inputs.push(input);return {matches:[{id:otherId,reason:'另一版的轮廓也可能相符'}]}})
 assert.equal((await recheck(otherId)).research,'received')
 assert.deepEqual(inputs[0].images,[sample.bytes]);assert.deepEqual(inputs[0].catalog.map(v=>v.id),[otherId])
 assert.equal(x.find(id).encounters.find(v=>v.subject===1).canAdopt,false)
 view=x.find(source).recognitionView
 assert.equal(view.scan.checked,2);assert.equal(view.scan.matches.length,2)
 const cmd={op:'excludeMatch',id:source,subject:1,target:id}
 const previous=x.offer()
 assert.ok(x.manage(cmd).ok);assert.equal(previous.current(),false)
 assert.equal(x.manage(cmd).ok,false)
 view=x.find(source).recognitionView
 assert.equal(view.scan.matches[0].state,'excluded');assert.equal(view.scan.matches[0].comparison,undefined)
 assert.equal(view.others[0].matches[0].id,id);assert.notEqual(view.others[0].matches[0].state,'excluded')
 assert.equal(view.scan.matches[1].id,otherId)
 assert.equal((await recheck(id)).ok,false)
 assert.equal((await x.save(source,{verifyRecognition:{id,subject:1}})).ok,false)
 assert.equal(x.manage({op:'adoptView',id,fromSubject:{id:source,subject:1}}).ok,false)
 const corrected=x.book.characterRecall(scope,reference.label,live)
 assert.match(corrected.find(r=>r.summary.includes(reference.edition)).summary,/误认/)
 assert.doesNotMatch(corrected.find(r=>r.summary.includes('另一版')).summary,/误认/)
 x.grant('visualRecognition',false)
 assert.equal(x.manage({...cmd,target:otherId}).ok,false)
})
