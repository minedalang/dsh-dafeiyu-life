import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {executeRegisteredLifeRead,executeRegisteredLifeWrite} from '../lib/life-agent-read-runtime.mjs'
import {validComposition} from '../lib/study-composition.mjs'
import {normalizeMemoryProvenance} from '../lib/life-autonomy-contract.mjs'

const scope='f'.repeat(16),live=()=>true,processTool='workbench.process'
const rows=o=>JSON.parse(o.prompt.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
const experiment=r=>({workRef:r.workRef,check:{required:['河岸\t7']},
  alternatives:[['sort'],[{op:'sum',columns:[1,2]}],['reverse']]})
const compose=(r,tool,input,route,choice=route?'act':'continue')=>({kind:'study',id:r.id,
  use:{tool,input},compose:{ref:r.capabilities.ref,intent:route?{choice,purpose:'比较陌生材料',method:'先查再核'}:{choice},
    ...(route?{route}:{})}})
async function fixture(t,options={}){
  const stateDir=mkdtempSync(join(tmpdir(),'study-route-'))
  t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
  const open=()=>createLifeSkillLearning({stateDir,...options})
  assert.ok(open().manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
  const read=()=>open().inspect(scope)
  const manage=p=>open().manage(scope,{...p,revision:read().revision},live)
  const offer=()=>open().offer(scope,{studyOnly:true,existingOnly:true,reviewNew:true})
  const start=async title=>{
    const a=await open().offer(scope).study({kind:'study',title,goal:'探索回声与地貌的关系',note:'记录',next:'按地点合计',
      work:{name:'自选观测',body:'河岸\t3\n河岸\t4'}},live)
    assert.ok(a.ok);return a.id
  }
  const id=await start('雾里回声')
  const row=()=>read().study.projects.find(r=>r.id===id)
  const turn=()=>{const o=offer();return [o,rows(o).find(p=>p.id===id)]}
  return {turn,read,row,manage,id,start,open,offer}
}

test('a new topic can combine planning, lookup, trial and verified save across fresh offers',async t=>{
  let calls=0
  const w=await fixture(t,{request:async()=>{calls++;return Response.json({query:{pages:[{ns:0,pageid:6,title:'回声',extract:'声音反射的现象。'}]}})}})
  const [o,a]=w.turn(),route=['sources.plan','sources.search',processTool]
  assert.equal(a.capabilities.needs['sources.search'],'queries')
  const p=compose(a,route[0],'声音反射',route)
  const result=await o.study(p,live,async()=>({terms:['回声']}))
  assert.equal(result.compositionStatus,'advance')
  assert.equal(calls,0)
  const [next,b]=w.turn()
  assert.equal(b.capabilities.previous.cursor,1)
  assert.ok(b.capabilities.ready.includes(route[1]))
  assert.equal((await next.study(p,live)).ok,false)
  assert.equal((await next.study(compose(b,route[1],{provider:'web',index:1}),live)).compositionStatus,'advance')
  assert.ok(calls>0)
  const [trial,c]=w.turn()
  const receipt=await trial.study(compose(c,processTool,experiment(c)),live)
  assert.equal(receipt.compositionStatus,'preview')
  assert.equal(receipt.experimentStatus,'selected')
  const row=w.row()
  assert.deepEqual(row.experiment,{selected:2,steps:3,outcomes:['mismatch','preview','mismatch']})
  assert.equal(row.composition.cursor,2)
  assert.equal(row.artifact.version,1)
  assert.equal(row.processingMethod,undefined)
  assert.equal(row.processingPreview.body,'河岸\t7')
  const [save,d]=w.turn()
  assert.equal((await save.study(compose(d,processTool,{workRef:d.workRef,previewRef:d.preview.previewRef,action:'save'}),live)).compositionStatus,'complete')
  const done=w.row()
  assert.equal(done.artifact.version,2)
  assert.equal(done.artifact.body,'河岸\t7')
  assert.deepEqual(done.processingMethod.steps,[{op:'sum',columns:[1,2]}])
  assert.equal(done.composition.cursor,3)
  assert.equal(done.progress.attempts,1)
  assert.ok(!JSON.stringify(done).includes(a.capabilities.ref))
  assert.equal(validComposition({...done,composition:{...done.composition,cursor:1}},()=>true),false)
  const [again,e]=w.turn()
  assert.equal((await again.study(compose(e,processTool,experiment(e)),live)).ok,false)
})

test('failed branches preserve the work, permit a changed method and cancel safely',async t=>{
  const w=await fixture(t),[o,a]=w.turn()
  const input=experiment(a);input.check.required=['无此结果']
  const x=await o.study(compose(a,processTool,input,[processTool]),live)
  assert.equal(x.compositionStatus,'waiting')
  assert.equal(x.experimentStatus,'no-match')
  assert.equal(w.row().composition.cursor,0)
  assert.equal(w.row().processingPreview,undefined)
  const [next,b]=w.turn()
  assert.equal((await next.study(compose(b,processTool,experiment(b),[processTool],'change-method'),live)).compositionStatus,'preview')
  const [cancel,c]=w.turn()
  const r=await cancel.study(compose(c,processTool,{workRef:c.workRef,previewRef:c.preview.previewRef,action:'cancel'}),live)
  assert.equal(r.processingOutcome,'cancelled')
  assert.equal(w.row().composition,undefined)
  assert.equal(w.row().artifact.version,1)
})

test('intent boundaries, skipped prerequisites, unknown tools, forged receipt and foreign turn fail before calls',async t=>{
  const w=await fixture(t)
  await w.start('海崖回声')
  const [o,r]=w.turn(),other=rows(o).find(p=>p.id!==r.id)
  const p=compose(r,'sources.plan','地形',['sources.plan','sources.search'])
  let n=0
  for(const bad of [{...p,id:other.id},{...p,emotion:'joy'},{...p,compose:{...p.compose,cursor:1}},
    {...p,compose:{...p.compose,intent:{...p.compose.intent,permission:true}}},
    {...p,compose:{...p.compose,route:['sources.plan','run_code']}},
    compose(r,'sources.search',{provider:'web',index:1},['sources.search']),
    compose(r,'sources.plan','声学',['sources.search']),compose(r,'sources.plan','声学')]){
    assert.equal((await o.study(bad,live,async()=>{n++})).ok,false)
  }
  assert.equal(n,0)
  assert.equal(w.row().number,1)
})

test('revocation during an asynchronous step does not commit a route or revive it after regrant',async t=>{
  const w=await fixture(t),[o,r]=w.turn()
  const p=compose(r,'sources.plan','地形',['sources.plan','sources.search'])
  const a=await o.study(p,live,async()=>{
    assert.ok(w.manage({op:'studyPermission',key:'web',enabled:false}).ok)
    return {terms:['声学']}
  })
  assert.equal(a.reason,'revoked')
  assert.equal(w.row().composition,undefined)
  assert.ok(w.manage({op:'studyPermission',key:'web',enabled:true}).ok)
  assert.equal(o.current(),false)
  assert.equal((await w.offer().study(p,live)).ok,false)
})

test('experiment limits, version binding, and invalid nested operations keep the original intact',async t=>{
  const w=await fixture(t),[o,r]=w.turn()
  for(const overrides of [{preview:false},{recipeRef:'bad'},{steps:['sort']},{alternatives:[['reverse'],['exec']]},
    {alternatives:[Array(8).fill('sort'),['sort']]},{workRef:'stale'},{alternatives:[['sort']]}]){
    const input={...experiment(r),...overrides}
    assert.equal((await o.study(compose(r,processTool,input,[processTool]),live)).ok,false)
  }
  assert.equal(w.row().number,1)
  assert.equal((await o.study(compose(r,processTool,experiment(r),[processTool]),live)).compositionStatus,'preview')
  const [save,a]=w.turn()
  assert.ok(w.manage({op:'processingPermission',id:r.id,enabled:false}).ok)
  assert.equal((await save.study(compose(a,processTool,{workRef:a.workRef,previewRef:a.preview.previewRef,action:'save'}),live)).reason,'revoked')
  assert.equal(w.row().artifact.version,1)
  const [,b]=w.turn()
  assert.equal(b.experiment,undefined)
  assert.equal(b.capabilities.ready.includes(processTool),false)
})

test('read and write reject malformed provenance before invoking a callback',async()=>{
  const source={domain:'skill',authority:'canonical-memory-store',source:'study-journal',visibility:'private'}
  let calls=0
  const invoke=()=>{calls++;return true}
  for(const bad of [null,{...source,body:'private'},{...source,eventRef:'a'.repeat(97)},{...source,version:2},{...source,domain:{}}]){
    assert.equal(normalizeMemoryProvenance(bad),null)
    assert.equal((await executeRegisteredLifeRead({scene:'main-session',actions:['dafeiyu_life_recall'],memoryProvenance:bad,isCurrent:live,read:invoke})).ok,false)
  }
  assert.equal((await executeRegisteredLifeWrite({scene:'episode',action:'like_video',memoryProvenance:source,isCurrent:live,write:invoke})).attempted,false)
  assert.equal(calls,0)
  assert.ok((await executeRegisteredLifeRead({scene:'main-session',actions:['dafeiyu_life_recall'],memoryProvenance:source,isCurrent:live,read:invoke})).ok)
  assert.equal(calls,1)
})

test('discover a learned sequence, select one real step and mix it with another operation on a new topic',async t=>{
  const w=await fixture(t),[o,r]=w.turn()
  const a=await o.study(compose(r,'sources.plan','声音传播',['sources.plan']),live,async()=>({terms:['回声']}))
  assert.equal(a.compositionStatus,'complete')
  const kept=await w.offer().study({kind:'study',id:w.id,note:'调整材料',next:'比较新问题',
    keepSteps:[1],method:'找出可对照的词',review:'要核实来源'},live)
  assert.ok(kept.ok)
  const second=await w.start('方言中的叠字'),offer=w.offer()
  const b=rows(offer).find(p=>p.id===second)
  const from={from:w.id,number:kept.number,step:1}
  const plan=async()=>({terms:['叠字']})
  const proposal=step=>compose(b,'sources.plan','叠字',[step,processTool],'branch')
  for(const bad of [{...from,step:2},{...from,number:kept.number+1},{...from,input:'extra'}])
    assert.equal((await offer.study(proposal(bad),live,plan)).ok,false)
  const result=await offer.study(proposal(from),live,plan)
  assert.equal(result.compositionStatus,'advance')
  const next=rows(w.offer()).find(p=>p.id===second)
  assert.deepEqual(next.capabilities.previous.route,['sources.plan',processTool])
  assert.deepEqual(next.queries,['叠字'])
  assert.deepEqual(w.row().terms,['回声'])
})

test('a grant change invalidates old routes even with the same tool list, project denials are local',async t=>{
  const w=await fixture(t),[o,r]=w.turn()
  const a=await o.study(compose(r,'sources.plan','声学',['sources.plan',processTool]),live,async()=>({terms:['声学']}))
  assert.equal(a.compositionStatus,'advance')
  for(const enabled of [false,true])assert.ok(w.manage({op:'studyPermission',key:'web',enabled}).ok)
  const [after,b]=w.turn()
  assert.equal(b.capabilities.previous,undefined)
  assert.equal((await after.study(compose(b,processTool,experiment(b)),live)).ok,false)
  await w.start('另一题')
  assert.ok(w.manage({op:'processingPermission',id:w.id,enabled:false}).ok)
  const [denied,x]=w.turn()
  assert.ok(rows(denied).some(p=>p.capabilities.ready.includes(processTool)))
  assert.ok(!x.capabilities.ready.includes(processTool))
  assert.ok(!Object.hasOwn(x.capabilities.needs,processTool))
  assert.equal((await denied.study(compose(x,'sources.plan','声学',['sources.plan',processTool]),live,()=>assert.fail())).ok,false)
})

test('quizzes and unexpanded directory entries receive no route token or study details',async t=>{
  const w=await fixture(t)
  const second=await w.start('海鸟'),third=await w.start('河床')
  assert.ok((await w.offer().study({kind:'study',id:third,note:'观察河流',next:'再问',quiz:{question:'深度',answer:'未知答案'}},live)).ok)
  const o=w.offer(),list=rows(o)
  assert.equal(list.find(p=>p.id===third).capabilities,undefined)
  assert.equal(list[2].capabilities,undefined)
  assert.ok(list.some(p=>p.id===second))
  assert.doesNotMatch(o.prompt,/未知答案/)
})

test('跨日暂停与放弃只写路线决定，重启后重新绑定，不重播或追加试验',async t=>{
  let now=Date.UTC(2026,11,1),calls=0
  const w=await fixture(t,{now:()=>now,request:async()=>{calls++;return Response.json({query:{pages:[{ns:0,pageid:6,title:'回声',extract:'声音反射的现象。'}]}})}})
  const [o,a]=w.turn(),plan=compose(a,'sources.plan','声学',['sources.plan','sources.search'])
  assert.equal((await o.study(plan,live,async()=>({terms:['声学']}))).compositionStatus,'advance')
  const attempts=w.row().progress.attempts
  const control=(p,choice)=>({kind:'study',id:p.id,compose:{ref:p.capabilities.ref,intent:{choice}}})
  const [s,b]=w.turn()
  for(const bad of [control(a,'defer'),control(b,'continue'),{...control(b,'defer'),use:{tool:'sources.search',input:{provider:'web',index:1}}}]){
    assert.equal((await s.study(bad,live)).ok,false)
  }
  assert.equal((await s.study(control(b,'defer'),live)).compositionStatus,'paused')
  assert.equal(w.row().event,'deferRoute')
  now+=86400000
  const [resume,c]=w.turn()
  assert.equal(c.capabilities.previous.paused,true)
  assert.equal(w.row().trials.length,1)
  assert.equal(w.row().progress.attempts,attempts)
  assert.equal((await resume.study(control(c,'defer'),live)).ok,false)
  assert.equal(calls,0)
  assert.equal((await resume.study(compose(c,'sources.search',{provider:'web',index:1}),live)).compositionStatus,'complete')
  assert.equal(calls,1)
  const [branch,d]=w.turn()
  assert.equal((await branch.study(compose(d,'sources.plan','山间回响',['sources.plan','sources.search']),live,async()=>({terms:['山风']}))).compositionStatus,'advance')
  const [end,e]=w.turn()
  assert.equal((await end.study(control(e,'abandon'),live)).compositionStatus,'abandoned')
  const [last,f]=w.turn()
  assert.equal(f.capabilities.previous,undefined)
  assert.equal((await last.study(compose(f,'sources.search',{provider:'web',index:1}),live)).ok,false)
  assert.equal(calls,1)
  assert.equal(w.row().artifact.version,1)
  assert.equal(w.row().progress.attempts,attempts)
})

test('自主翻看只在实际派发后轮换，自选双题顺序、失效与跨域隔离',async t=>{
  const w=await fixture(t)
  await w.start('河谷回响')
  await w.start('旧城回声')
  const book=w.open(),window=()=>book.offerStudyStart(scope,{context:{explore:true}}).window
  const cards=o=>JSON.parse(o.prompt.split('\n')[1])
  const first=window(),refs=cards(first).map(c=>c.ref)
  assert.equal(first.pick(refs),null)
  assert.deepEqual(cards(first).map(c=>c.title),cards(window()).map(c=>c.title))
  assert.doesNotMatch(first.prompt,/河岸|workRef|study_now/)
  assert.ok(first.prompt.length<=1000)
  first.delivered()
  assert.equal(first.pick([refs[0],refs[0]]),null)
  assert.equal(first.pick([cards(window())[0].ref]),null)
  const selection=first.pick(refs.reverse())
  assert.equal(first.pick(refs),null)
  assert.equal(selection('a'.repeat(16)),null)
  const params={studyOnly:true,existingOnly:true,reviewNew:true,studyQuestion:{selection}}
  assert.deepEqual(rows(book.offer(scope,params)).slice(0,2).map(p=>p.title),cards(first).map(c=>c.title).reverse())
  assert.equal(book.offer(scope,params),null)
  const next=window()
  assert.equal(cards(next)[0].title,'雾里回声')
  next.delivered()
  const picked=next.pick([cards(next)[0].ref])
  for(const enabled of [false,true])assert.ok(w.manage({op:'studyPermission',key:'web',enabled}).ok)
  assert.equal(book.offer(scope,{...params,studyQuestion:{selection:picked}}),null)
})
