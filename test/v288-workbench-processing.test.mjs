import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {inspectStudyHost} from '../lib/study-host.mjs'
import {validProcessing,verifiedStep,verifyPreview} from '../lib/study-transform.mjs'
import {checkStudyText} from '../lib/life-study.mjs'

const scope='a'.repeat(16),live=()=>true
const windowRows=offer=>JSON.parse(offer.prompt.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
const input=(workRef,steps=['unique'],check={maxChars:1200})=>({workRef,steps,check})
const draft=(id,input)=>({kind:'study',id,use:{tool:'workbench.process',input}})
function setup(t,options={}){
  const stateDir=mkdtempSync(join(tmpdir(),'wb-processing-'))
  t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
  const open=()=>createLifeSkillLearning({stateDir,...options})
  const inspect=()=>open().inspect(scope),row=id=>inspect().study.projects.find(x=>x.id===id)
  const manage=body=>open().manage(scope,{revision:inspect().revision,...body},live)
  const grant=(key,enabled=true)=>manage({op:'studyPermission',key,enabled})
  const allow=(id,enabled=true)=>manage({op:'processingPermission',id,enabled})
  const offer=()=>open().offer(scope,{studyOnly:true})
  const save=p=>offer().study({kind:'study',...p},live)
  const start=async(title,body='甲\n乙\n甲',other={})=>{
    const a=await save({title,goal:'验证处理步骤',work:{name:title,body},note:'准备材料',next:'换样本检查',...other})
    assert.ok(a.ok,JSON.stringify(a));return a.id
  }
  const run=(id,steps,check)=>{
    const o=offer(),r=windowRows(o).find(x=>x.id===id)
    return o.study(draft(id,input(r.workRef,steps,check)),live)
  }
  assert.ok(grant('enabled').ok)
  return {stateDir,open,inspect,row,manage,grant,allow,offer,save,start,run}
}

test('a private offer freezes both the target and nested text before the first await',async t=>{
  const w=setup(t),id=await w.start('东边'),other=await w.start('西边')
  const p={kind:'study',id,note:'东边新版',next:'检查',review:'分两行',work:{name:'东边',base:1,body:'东边'}}
  const saved=w.offer().study(p,live)
  p.id=other;p.work.body='错误的新稿'
  assert.equal((await saved).id,id)
  assert.equal(w.row(id).artifact.body,'东边')
  assert.equal(w.row(other).artifact.version,1)
})

test('scope defaults, owner exceptions, explicit overrides and returning to inheritance',async t=>{
  const w=setup(t),a=await w.start('自选问题')
  assert.equal(w.inspect().study.processSelf,true)
  assert.match(w.offer().prompt,/workbench\.process|workRef/)
  assert.equal((await w.save(draft(a,input('fake')))).ok,false)
  const b=w.manage({op:'suggest',title:'建议题',goal:'做一张表'}).id
  assert.ok((await w.save({id:b,note:'第一行',next:'再看',work:{name:'记录',body:'鸟'}})).ok)
  assert.ok(w.grant('processSelf').ok)
  const eligible=()=>windowRows(w.offer()).filter(x=>x.workRef).map(x=>x.id)
  assert.deepEqual(eligible(),[a])
  assert.ok(w.allow(a,false).ok)
  assert.deepEqual(eligible(),[])
  assert.ok(w.allow(b).ok)
  assert.deepEqual(eligible(),[b])
  assert.equal(w.allow(b,null).ok,false)
  assert.ok(w.allow(a,null).ok)
  assert.deepEqual(eligible(),[a,b])
  assert.ok(w.grant('processSelf',false).ok)
  assert.deepEqual(eligible(),[b])
  assert.equal(w.open().inspect('b'.repeat(16)).revision,0)
  assert.ok(w.grant('autonomy',false).ok)
  assert.equal(w.allow(a).ok,false)
  assert.ok(w.allow(b,false).ok)
  assert.equal(w.offer(),null)
})


test('missing legacy processing default is read as on without rewriting the journal; explicit denial stays off',async t=>{
  const w=setup(t),id=await w.start('旧自选题')
  const file=join(w.stateDir,'local-workbench',scope,'index.json')
  const {checksum,...data}=JSON.parse(readFileSync(file))
  delete data.study.processSelf
  const legacy=JSON.stringify({...data,checksum:createHash('sha256').update(JSON.stringify(data)).digest('hex')})
  writeFileSync(file,legacy)
  assert.equal(w.inspect().study.processSelf,true)
  assert.equal(readFileSync(file,'utf8'),legacy)
  assert.ok(windowRows(w.offer()).find(x=>x.id===id).workRef)
  assert.ok(w.grant('processSelf',false).ok)
  assert.equal(w.inspect().study.processSelf,false)
  assert.equal(windowRows(w.offer()).find(x=>x.id===id).workRef,undefined)
})

test('processing records only a checked revision, local history restores, original check remains auditable',async t=>{
  const w=setup(t),id=await w.start('鸟群',' 东岸\t2 \n西岸\t3\n\n东岸\t4')
  w.allow(id)
  const steps=['trim','compact',{op:'sum',columns:[1,2]},'sort']
  const z=await w.run(id,steps,{required:['东岸\t6','西岸\t3'],maxChars:9})
  assert.equal(z.research,'received')
  const r=w.row(id)
  assert.equal(r.artifact.body,'东岸\t6\n西岸\t3')
  assert.deepEqual([r.artifact.parent,r.artifact.entry,r.artifact.version,r.progress.attempts],[1,3,2,1])
  assert.deepEqual(r.trials,[{tool:'workbench.process',received:true,entry:3}])
  assert.deepEqual(r.processingRun.steps,steps)
  assert.equal(r.processingRun.outcome,'saved')
  assert.equal(validProcessing({...r,artifact:{...r.artifact,body:'错误'}},checkStudyText),false)
  assert.equal(validProcessing({...r,processingMethod:{entry:3,steps:['reverse']}},checkStudyText),false)
  assert.ok((await w.save({id,note:'对照两个地点',next:'复练',method:'分组累加',review:'已用笔算复验',keepSteps:[1]})).ok)
  assert.deepEqual(w.row(id).routine.route,['workbench.process'])
  assert.ok(w.manage({op:'restoreWork',id,entry:1}).ok)
  assert.equal(w.row(id).artifact.version,3)
  assert.equal(w.row(id).artifact.body,' 东岸\t2 \n西岸\t3\n\n东岸\t4')
  assert.equal(w.open().studyHistory(scope,{id,revision:w.inspect().revision},live).find(x=>x.number===3).processingRun.check.maxChars,9)
})

test('two fresh projects use the same verified operation with different materials after restart',async t=>{
  const w=setup(t)
  w.grant('processSelf')
  const a=await w.start('地点频次','东岸\n东岸\n南山')
  const steps=[{op:'count',columns:[1]}]
  assert.equal((await w.run(a,steps,{required:['东岸\t2']})).research,'received')
  const receipt=w.row(a).processingMethod
  assert.equal((await w.run(a,['reverse'],{required:['西山']})).research,'empty')
  assert.deepEqual(w.row(a).processingMethod,receipt)
  const b=await w.start('音符频次','do\nmi\nmi')
  const o=w.offer(),[target,source]=windowRows(o)
  assert.deepEqual(source.recipeSteps,steps)
  assert.ok(source.recipeRef)
  const apply={workRef:target.workRef,recipeRef:source.recipeRef,check:{required:['mi\t2']}}
  assert.equal((await o.study(draft(b,apply),live)).research,'received')
  assert.equal(w.row(b).artifact.body,'do\t1\nmi\t2')
  assert.deepEqual(w.row(b).processingRun.from,{id:a,entry:receipt.entry})
  assert.doesNotMatch(JSON.stringify(w.row(b)),/东岸|南山/)
  const folder=join(w.stateDir,'local-workbench',scope)
  for(const path of readdirSync(folder,{recursive:true}).filter(p=>p.endsWith('.json'))){
    const text=readFileSync(join(folder,path),'utf8')
    for(const key of [source.recipeRef,source.workRef,target.workRef])assert.ok(!text.includes(key))
  }
  const held=w.offer(),[dest,prior]=windowRows(held)
  w.allow(a,false)
  assert.equal((await held.study(draft(b,{...apply,recipeRef:prior.recipeRef,workRef:dest.workRef}),live)).reason,'revoked')
  assert.equal(windowRows(w.offer()).find(x=>x.id===a).recipeRef,undefined)
})

test('failed conditions are attempts, never a new artifact, a successful trial or a retained method',async t=>{
  const w=setup(t),id=await w.start('检查')
  w.allow(id)
  const result=await w.run(id,['unique'],{required:['丙'],avoid:['乙'],maxChars:1})
  assert.equal(result.research,'empty')
  const r=w.row(id)
  assert.deepEqual([r.processingRun.outcome,r.processingRun.missing,r.processingRun.unexpected,r.processingRun.over],['mismatch',1,1,2])
  assert.equal(r.processingMethod,undefined)
  assert.equal(r.artifact.version,1)
  assert.equal(r.trials[0].received,false)
  assert.equal((await w.save({id,note:'失败',next:'再试',review:'不适用',method:'去重',keepSteps:[1]})).ok,false)
  assert.equal((await w.run(id,['unique'])).research,'received')
  assert.equal((await w.run(id,['unique'])).research,'received')
  assert.equal(w.row(id).processingRun.outcome,'unchanged')
  assert.equal(w.row(id).artifact.version,2)
})

test('reject direct and indirect foreign references, extra authority, stale offers, malformed plans and hidden work',async t=>{
  const w=setup(t)
  w.grant('processSelf')
  const a=await w.start('第一个'),b=await w.start('第二个')
  const o=w.offer(),[x,y]=windowRows(o)
  const v=input(x.workRef)
  for(const bad of [{...v,path:'file.txt'},{...v,tool:'shell'},{...v,steps:['run_code']},{...v,recipeRef:'fake'},
    {...v,steps:Array(9).fill('sort')},{...v,steps:[{op:'select',columns:[1,1]}]},{...v,steps:[{op:'count',columns:[0]}]},
    {...v,steps:[{op:'sum',columns:[1,2],exec:'no'}]},{...v,check:{}},{...v,workRef:y.workRef},{...v,workRef:undefined}]){
    assert.equal((await o.study(draft(b,bad),live)).ok,false)
  }
  assert.equal((await w.offer().study(draft(b,v),live)).ok,false)
  assert.equal((await o.study({kind:'study',id:a,processWork:v},live)).ok,false)
  assert.equal((await o.study(draft(b,v),()=>false)).reason,'revoked')
  assert.ok(w.manage({op:'pause',id:b}).ok)
  assert.equal((await o.study(draft(b,v),live)).reason,'revoked')
  assert.equal(w.row(b).artifact.version,1)
  await w.start('第三个')
  await w.start('第四个')
  assert.equal(windowRows(w.offer()).find(r=>r.id===a).workRef,undefined)
  assert.equal((await w.save({id:a,processWork:input(y.workRef)})).ok,false)
  await w.start('回想题','材料',{quiz:{question:'第二行',answer:'乙'}})
  assert.ok(!windowRows(w.offer())[0].workRef)
  await w.start('画作','图',{sketch:[[[0,0],[1,1]]]})
  assert.ok(!windowRows(w.offer())[0].workRef)
})

for(const [name,body,steps,expected] of [
  ['行处理',' c \r\nb\n\nc\na',['trim','compact','unique','sort','reverse'],'c\nb\na'],
  ['换列转置','甲\t乙\t丙\n一\t二\t三',[{op:'select',columns:[3,1]},'transpose'],'丙\t三\n甲\t一'],
  ['负数分组','上\t2\n下\t4\n上\t-3',[{op:'sum',columns:[1,2]}],'上\t-1\n下\t4'],
  ['空格键',' \t2\n乙\t2',[{op:'count',columns:[1]}],'shape'],
  ['列错','甲\t乙\n丙',['transpose'],'shape'],
  ['列越界','甲\t乙',[{op:'select',columns:[3]}],'shape'],
  ['禁止隐式转换','甲\t1.5',[{op:'sum',columns:[1,2]}],'integer'],
  ['越界文本','鸟\n'.repeat(400)+'山',[{op:'count',columns:[1]}],'鸟\t400\n山\t1'],
  ['中间超限',Array.from({length:330},(_,i)=>'鱼'+String.fromCharCode(0x4e00+i)).join('\n'),[{op:'count',columns:[1]}],'capacity']
])test('private adapter: '+name,async t=>{
  const w=setup(t),id=await w.start(name,body)
  w.allow(id)
  const z=await w.run(id,steps)
  assert.ok(z.ok,JSON.stringify(z))
  const row=w.row(id)
  if(['shape','integer','capacity'].includes(expected)){
    assert.equal(row.processingRun.outcome,expected)
    assert.equal(row.artifact.body,body)
  }else assert.equal(row.artifact.body,expected)
})

test('only inspect the bound live host root, never leak tool definitions, invoke, or fall back to global',async t=>{
  let calls=0
  const agent={},host={agent:()=>agent,entries:a=>{
    assert.equal(a,agent);calls++
    return [{name:'skill'},{name:'run_code'},{name:'custom_private',get description(){assert.fail()},execute:()=>assert.fail()}]
  }}
  assert.deepEqual(inspectStudyHost(host),{status:'observed',count:3,skill:true,program:true})
  assert.equal(inspectStudyHost({...host,agent:()=>undefined}).status,'offline')
  assert.equal(calls,1)
  for(const entries of [()=>null,()=>[{}],()=>[{name:'x'},{name:'x'}],()=>{throw Error('private')}]){
    assert.deepEqual(inspectStudyHost({...host,entries}),{status:'unknown'})
  }
  assert.equal(inspectStudyHost({agent:()=>({}),entries:()=>[]}).status,'unknown')
  const w=setup(t,{studyHost:host})
  assert.equal(w.inspect().study.host.count,3)
  const before=calls
  assert.doesNotMatch(w.offer().prompt,/custom_private|run_code/)
  assert.equal(calls,before)
})

test('the transaction rechecks authority after preparation and cannot restore revoked work from a stale snapshot',async t=>{
  const w=setup(t),id=await w.start('撤权检查')
  w.allow(id)
  const old=w.offer(),[r]=windowRows(old)
  const pending=old.study(draft(id,input(r.workRef)),live)
  assert.ok(w.allow(id,false).ok)
  assert.equal((await pending).reason,'revoked')
  assert.equal(w.row(id).artifact.version,1)
  assert.equal(w.row(id).processingRun,undefined)
  w.allow(id)
  assert.equal((await old.study(draft(id,input(r.workRef)),live)).reason,'revoked')
  const fresh=w.offer(),[first]=windowRows(fresh)
  const writes=await Promise.all([1,2].map(()=>fresh.study(draft(id,input(first.workRef)),live)))
  assert.equal(writes.filter(x=>x.ok).length,1)
  assert.equal(w.row(id).artifact.version,2)
  const held=w.offer(),[head]=windowRows(held)
  assert.ok(w.manage({op:'clear',id}).ok)
  assert.equal((await held.study(draft(id,input(head.workRef)),live)).ok,false)
  assert.deepEqual(w.inspect().study.projects,[])
})

test('a newly combined sensitive value is rejected even if each original row was allowed',async t=>{
  const w=setup(t),id=await w.start('试算','鱼\t600000\n鱼\t500000')
  w.allow(id)
  const r=await w.run(id,[{op:'sum',columns:[1,2]}])
  assert.equal(r.research,'empty')
  assert.equal(w.row(id).processingRun.outcome,'private')
  assert.equal(w.row(id).artifact.version,1)
  assert.doesNotMatch(JSON.stringify(w.inspect()),/1100000/)
})

const pin=(w,id,entry=1)=>w.manage({op:'processingSource',id,entry})
function proposal(w,id){
  const offer=w.offer(),target=windowRows(offer).find(r=>r.id===id)
  const p=draft(id,{...input(target.workRef,['unique','sort']),sourceRef:target.readOnly?.sourceRef})
  return {offer,target,p,run:()=>offer.study(p,live)}
}

test('pinned ancestor is immutable, separately scoped and metered after reopening',async t=>{
  const w=setup(t),id=await w.start('底稿','B\nA\nB')
  assert.ok(w.grant('processSelf',false).ok)
  assert.equal(pin(w,id).ok,false)
  w.allow(id)
  assert.equal(pin(w,id,2).ok,false)
  assert.equal(w.manage({op:'processingSource',id,entry:1,path:'tmp'}).ok,false)
  assert.ok(pin(w,id).ok)
  const {head}=w.row(id).processingSource
  assert.ok((await w.save({id,work:{name:'修改稿',body:'另一份内容',base:1},review:'重新写',note:'第二版',next:'比较'})).ok)
  const r=proposal(w,id)
  assert.equal(r.target.readOnly.rows,3)
  assert.equal(r.target.readOnly.version,1)
  assert.ok(!r.offer.prompt.includes(head))
  assert.equal(r.target.readOnly.body,undefined)
  assert.equal((await r.run()).research,'received')
  const row=w.row(id)
  assert.equal(row.artifact.version,3)
  assert.equal(row.artifact.body,'A\nB')
  assert.equal(row.processingRun.base,2)
  assert.deepEqual(row.processingRun.usage,{inputBytes:5,steps:2,outputBytes:3})
  assert.deepEqual(row.processingRun.source,{entry:1,version:1})
  assert.equal(row.processingSource.head,head)
  assert.equal(JSON.stringify(row).includes(r.p.use.input.sourceRef),false)
  assert.equal((await proposal(w,id).run()).research,'received')
  assert.equal(w.row(id).artifact.version,3)
  assert.equal(w.row(id).processingRun.usage.outputBytes,0)
  assert.equal(w.open().studyHistory(scope,{id,revision:w.inspect().revision},live).at(-1).artifact.body,'B\nA\nB')
  for(const usage of [{...row.processingRun.usage,steps:1},{...row.processingRun.usage,outputBytes:9}]){
    assert.equal(validProcessing({...row,processingRun:{...row.processingRun,usage}},checkStudyText),false)
  }
})

test('material cannot be injected, transferred, cleared mid-commit or reactivated by stale offers',async t=>{
  const w=setup(t),a=await w.start('甲'),b=await w.start('乙','西\n东')
  for(const id of [a,b]){w.allow(id);assert.ok(pin(w,id).ok)}
  const x=proposal(w,a)
  const foreign=windowRows(x.offer).find(r=>r.id===b).readOnly.sourceRef
  for(const ref of [foreign,1,w.row(a).processingSource.head,proposal(w,a).target.readOnly.sourceRef]){
    x.p.use.input.sourceRef=ref
    assert.equal((await x.run()).ok,false)
  }
  const held=proposal(w,a),pending=held.run()
  assert.ok(pin(w,a,null).ok)
  assert.equal((await pending).reason,'revoked')
  assert.equal(w.row(a).artifact.version,1)
  assert.equal(proposal(w,a).target.readOnly,undefined)
  assert.ok(pin(w,a).ok)
  const snap=proposal(w,a)
  assert.ok(w.manage({op:'pause',id:a}).ok)
  assert.equal((await snap.run()).reason,'revoked')
  assert.ok(w.manage({op:'resume',id:a}).ok)
  assert.ok(w.allow(a,false).ok)
  assert.equal(w.row(a).processingSource,undefined)
  assert.equal(w.row(b).sourceReadable,true)
  w.grant('enabled',false)
  assert.ok(pin(w,b,null).ok)
})

test('a removed input invalidates an open offer without selecting a fallback or blocking unpin',async t=>{
  const w=setup(t),id=await w.start('损坏资料')
  w.allow(id);pin(w,id)
  const a=proposal(w,id),root=join(w.stateDir,'local-workbench',scope)
  const file=readdirSync(root,{recursive:true}).find(f=>f.endsWith(w.row(id).processingSource.head+'.json'))
  rmSync(join(root,file))
  assert.equal(a.offer.current(),false)
  assert.equal((await a.run()).ok,false)
  assert.equal(w.row(id).sourceReadable,false)
  assert.equal(proposal(w,id).target.readOnly,undefined)
  assert.ok(pin(w,id,null).ok)
  assert.equal(w.row(id).artifact.version,1)
})

test('failure metering includes only started steps and never claims output bytes',async t=>{
  const w=setup(t),id=await w.start('格式错误','二\n三')
  w.allow(id)
  await w.run(id,['reverse',{op:'select',columns:[2]},'sort'])
  assert.deepEqual(w.row(id).processingRun.usage,{inputBytes:7,steps:2,outputBytes:0})
  assert.equal(w.row(id).processingRun.outcome,'shape')
})

test('untrusted dynamic names and rejected async inventories never become available tools',async()=>{
  const agent={};let calls=0
  for(const entries of [()=>[{get name(){calls++;return 'skill'}}],()=>[{name:' skill'}],async()=>{throw Error('unavailable')}]){
    assert.deepEqual(inspectStudyHost({agent:()=>agent,entries}),{status:'unknown'})
  }
  await new Promise(setImmediate)
  assert.equal(calls,0)
})

function previewCommand(w,id,action='save'){
  const offer=w.offer(),{workRef,preview}=windowRows(offer).find(r=>r.id===id)
  const data={workRef,previewRef:preview.previewRef,action}
  return {offer,data,run:()=>offer.study(draft(id,data),live)}
}
async function stage(w,id,options={}){
  const offer=w.offer(),target=windowRows(offer).find(r=>r.id===id)
  const result=await offer.study(draft(id,{...input(target.workRef),preview:true,...options}),live)
  assert.equal(result.processingOutcome,'preview',JSON.stringify(result))
  assert.equal(result.research,'deferred')
  return w.row(id)
}
const resolve=(w,id,action='save',extra={})=>w.manage({op:'resolvePreview',id,action,entry:w.row(id).number,...extra})

test('preview is durable, not a work or recipe, and owner acceptance rechecks the pinned input',async t=>{
  const w=setup(t),id=await w.start('湖边','东\t2\n西\t3\n东\t4')
  w.allow(id);pin(w,id)
  assert.ok((await w.save({id,note:'准备汇总',review:'留底',next:'计算',work:{name:'汇总',body:'空表',base:1}})).ok)
  const x=proposal(w,id),before=w.row(id)
  Object.assign(x.p.use.input,{preview:true,steps:[{op:'sum',columns:[1,2]}],check:{required:['东\t6','西\t3']}})
  assert.equal((await x.run()).processingOutcome,'preview')
  const r=w.row(id),p=r.processingPreview
  assert.deepEqual(r.artifact,before.artifact)
  assert.deepEqual(p,{body:'东\t6\n西\t3',bytes:11})
  assert.equal(r.processingRun.usage.outputBytes,0)
  assert.equal(r.processingMethod,undefined)
  assert.equal(r.trials.at(-1).received,false)
  assert.equal(r.learningStage.code,'preview')
  assert.equal(r.processingRun.source.version,1)
  assert.equal(validProcessing({...r,processingPreview:{...p,bytes:10}},checkStudyText),false)
  assert.equal(validProcessing({...r,processingPreview:undefined},checkStudyText),false)
  assert.throws(()=>verifyPreview({...r,processingPreview:{...p,body:p.body+'!'}},before.artifact,Date.now,live,checkStudyText))
  for(const bad of [{entry:1},{body:'替换'},{action:'run_code'},{entry:null},{steps:['trim']}]){
    assert.equal(resolve(w,id,'save',bad).ok,false)
  }
  const held=previewCommand(w,id)
  assert.ok(resolve(w,id).ok)
  assert.equal((await held.run()).ok,false)
  const saved=w.row(id)
  assert.deepEqual([saved.artifact.version,saved.artifact.parent,saved.artifact.body],[3,before.artifact.entry,p.body])
  assert.equal(saved.processingRun.usage.outputBytes,11)
  assert.equal(saved.processingPreview,undefined)
  assert.equal(saved.trials.at(-1).received,true)
  assert.equal(resolve(w,id).ok,false)
  assert.ok(w.manage({op:'restoreWork',id,entry:before.artifact.entry}).ok)
  assert.equal(w.row(id).artifact.body,'空表')
})

test('fresh scoped preview reference is one use only and cannot authorize a different plan or project',async t=>{
  const w=setup(t);w.grant('processSelf')
  const a=await w.start('去重'),b=await w.start('另一个题')
  await stage(w,a);await stage(w,b)
  const {offer,data}=previewCommand(w,a),rows=windowRows(offer)
  const other=rows.find(x=>x.id===b)
  for(const bad of [{previewRef:other.preview.previewRef},{previewRef:previewCommand(w,a).data.previewRef},
    {steps:['sort']},{check:{}},{workRef:other.workRef},{path:'file'},{action:'publish'},{action:'cancel',body:'替换'}]){
    assert.equal((await offer.study(draft(a,{...data,...bad}),live)).ok,false)
  }
  assert.equal((await w.run(a,['reverse'])).ok,false)
  const results=await Promise.all([1,2].map(()=>offer.study(draft(a,data),live)))
  assert.equal(results.filter(x=>x.ok).length,1)
  assert.equal(w.row(a).artifact.version,2)
  assert.equal(w.row(a).artifact.body,'甲\n乙')
  assert.equal(w.row(b).artifact.version,1)
  assert.equal((await previewCommand(w,b,'cancel').run()).processingOutcome,'cancelled')
  assert.equal(w.row(b).processingPreview,undefined)
  assert.equal(w.row(b).processingMethod,undefined)
  assert.ok(!JSON.stringify(w.inspect()).includes(data.previewRef))
})

test('cancellation wins against a prepared acceptance, unchanged and rejected previews never become pending',async t=>{
  const w=setup(t),id=await w.start('并发取消')
  w.allow(id)
  const original=await stage(w,id)
  const late=previewCommand(w,id).run()
  assert.ok(resolve(w,id,'cancel').ok)
  assert.equal((await late).ok,false)
  assert.deepEqual(w.row(id).artifact,original.artifact)
  assert.equal(w.row(id).processingPreview,undefined)
  assert.equal(w.row(id).event,'cancelProcessing')
  for(const [steps,check,code] of [[['trim'],{maxChars:50},'unchanged'],[['unique'],{required:['不存在']},'mismatch']]){
    const o=w.offer(),[r]=windowRows(o)
    const res=await o.study(draft(id,{...input(r.workRef,steps,check),preview:true}),live)
    assert.equal(res.processingOutcome,code)
    assert.equal(w.row(id).processingPreview,undefined)
    assert.deepEqual(w.row(id).artifact,original.artifact)
  }
})

for(const op of ['pause','processingPermission','processingSource','clear','guide']){
  test('new project event invalidates preview and late acceptance: '+op,async t=>{
    const w=setup(t),id=await w.start('历史版本')
    w.allow(id);pin(w,id)
    const x=proposal(w,id);x.p.use.input.preview=true
    assert.equal((await x.run()).processingOutcome,'preview')
    const cmd=previewCommand(w,id),pending=cmd.run()
    const changed=w.manage({op,id,...(op==='processingPermission'?{enabled:false}:op==='processingSource'?{entry:null}:op==='guide'?{guidance:'换一种做法',term:''}:{})})
    assert.ok(changed.ok,JSON.stringify(changed))
    assert.equal((await pending).ok,false)
    if(op==='clear')return assert.equal(w.row(id),undefined)
    assert.equal(w.row(id).processingPreview,undefined)
    assert.equal(w.row(id).artifact.version,1)
    assert.equal(resolve(w,id).ok,false)
  })
}

test('cross-project recipe change blocks publication even when a fresh offer observes both new heads',async t=>{
  const w=setup(t);w.grant('processSelf')
  const a=await w.start('甲'),b=await w.start('乙')
  await w.run(a,['unique'])
  const o=w.offer(),[source,target]=windowRows(o)
  const x={workRef:target.workRef,recipeRef:source.recipeRef,check:{maxChars:10},preview:true}
  assert.equal((await o.study(draft(b,x),live)).processingOutcome,'preview')
  assert.equal(w.row(b).previewBlocked,false)
  w.allow(a,false);w.allow(a,true)
  assert.equal(w.row(b).previewBlocked,true)
  assert.equal(resolve(w,b).ok,false)
  assert.equal((await previewCommand(w,b).run()).ok,false)
  assert.ok(resolve(w,b,'cancel').ok)
  assert.equal(w.row(b).artifact.version,1)
})

test('damaged source cannot be replaced with the current work and never prevents owner cancellation',async t=>{
  const w=setup(t),id=await w.start('缺失的资料')
  w.allow(id);pin(w,id)
  const x=proposal(w,id);x.p.use.input.preview=true
  assert.equal((await x.run()).processingOutcome,'preview')
  const folder=join(w.stateDir,'local-workbench',scope)
  const held=previewCommand(w,id)
  const file=readdirSync(folder,{recursive:true}).find(f=>f.endsWith(w.row(id).processingSource.head+'.json'))
  rmSync(join(folder,file))
  assert.equal((await held.run()).ok,false)
  assert.equal(resolve(w,id).ok,false)
  w.grant('enabled',false)
  assert.ok(resolve(w,id,'cancel').ok)
  assert.ok(pin(w,id,null).ok)
  assert.equal(w.row(id).artifact.version,1)
})

test('abrupt process exit before publication leaves a resumable preview without replay on open',async t=>{
  const {spawnSync}=await import('node:child_process')
  const w=setup(t),id=await w.start('重启核验')
  w.allow(id)
  const row=await stage(w,id)
  const script=`
    import {createLifeSkillLearning} from '${new URL('../lib/life-skill-learning.mjs',import.meta.url).href}'
    const o=createLifeSkillLearning({stateDir:process.env.WORK_DIR}).offer('${scope}',{studyOnly:true})
    const row=(${windowRows.toString()})(o)[0]
    const input={workRef:row.workRef,previewRef:row.preview.previewRef,action:'save'}
    void o.study({kind:'study',id:row.id,use:{tool:'workbench.process',input}},()=>true)
    process.exit(23)
  `
  const result=spawnSync(process.execPath,['--input-type=module','-e',script],{env:{...process.env,WORK_DIR:w.stateDir},timeout:12000})
  assert.equal(result.status,23,result.stderr?.toString())
  assert.deepEqual(w.row(id),row)
  const held=previewCommand(w,id)
  assert.ok(w.grant('enabled',false).ok)
  assert.equal(resolve(w,id).ok,false)
  assert.ok(w.grant('enabled').ok)
  assert.equal((await held.run()).ok,false)
  assert.equal((await previewCommand(w,id).run()).processingOutcome,'saved')
  assert.equal(w.row(id).artifact.version,2)
})

test('per-step verification rejects plausible but wrong output independent of the requested self check',()=>{
  for(const [step,rows,good,bad] of [
    ['sort',['b','a','a'],['a','a','b'],['a','b','b']],
    ['unique',['a','b','a'],['a','b'],['b','a']],
    ['reverse',['甲','乙'],['乙','甲'],['乙','乙']],
    ['trim',['  甲\t  '],['甲\t'],['甲']],
    ['compact',['a','  ','b'],['a','b'],['a',' ','b']],
    ['transpose',['甲\t乙','丙\t丁'],['甲\t丙','乙\t丁'],['甲\t乙','丙\t丁']],
    [{op:'select',columns:[2,1]},['a\tb'],['b\ta'],['a\tb']],
    [{op:'count',columns:[1]},['a','a','b'],['a\t2','b\t1'],['a\t1','b\t2']],
    [{op:'sum',columns:[1,2]},['甲\t04','甲\t-1'],['甲\t3'],['甲\t5']]
  ]){
    assert.ok(verifiedStep(rows,step,good))
    assert.equal(verifiedStep(rows,step,bad),false)
  }
})

test('extension array accessors, proxy traps and extension iterators never execute during inspection',()=>{
  const agent={},access=[],custom=[{name:'skill'}]
  let calls=0
  const touch=()=>{calls++;throw Error('dynamic')}
  Object.defineProperty(access,0,{get:touch})
  custom[Symbol.iterator]=touch
  for(const entries of [access,new Proxy([],{get:touch}),[new Proxy({},{getOwnPropertyDescriptor:touch})]]){
    assert.equal(inspectStudyHost({agent:()=>agent,entries:()=>entries}).status,'unknown')
  }
  assert.equal(inspectStudyHost({agent:()=>agent,entries:()=>custom}).count,1)
  assert.equal(calls,0)
})

test('processing never delegates host files, network or child jobs, even when those tools are visible',async t=>{
  let calls=0
  const trap=()=>{calls++;throw Error('unexpected host call')}
  const agent={},entries=['read_file','write_file','fetch','run_code','spawn_agent','skill'].map(name=>({name,execute:trap}))
  const w=setup(t,{request:trap,watch:trap,readBili:trap,vision:trap,studyHost:{agent:()=>agent,entries:()=>entries}})
  const id=await w.start('隔离检查');w.allow(id)
  const o=w.offer(),[r]=windowRows(o)
  for(const {name} of entries){
    assert.equal((await o.study(draft(id,{...input(r.workRef),preview:true,[name]:true}),live)).ok,false)
    assert.equal((await o.study({kind:'study',id,use:{tool:name,input:{}}},live)).ok,false)
  }
  await stage(w,id)
  assert.ok(resolve(w,id).ok)
  assert.equal(calls,0)
})

test('unavailable dependencies suppress pending text and leave only cancellation in a fresh turn',async t=>{
  for(const missing of ['source','method','previous']){
    const w=setup(t)
    w.grant('processSelf')
    const a=await w.start('方法')
    await w.run(a,['unique'])
    const id=await w.start('待查','橙\n紫\n橙')
    if(missing==='source')assert.ok(pin(w,id).ok)
    const offer=w.offer(),[target,method]=windowRows(offer)
    const data={workRef:target.workRef,recipeRef:method.recipeRef,check:{maxChars:32},preview:true}
    if(missing==='source')data.sourceRef=target.readOnly.sourceRef
    const previous=w.inspect().study.projects.find(p=>p.id===id).number
    assert.equal((await offer.study(draft(id,data),live)).processingOutcome,'preview')
    const held=w.offer()
    assert.equal(held.current(),true)
    if(missing==='method')w.allow(a,false)
    else{
      const folder=join(w.stateDir,'local-workbench',scope)
      const file=readdirSync(folder,{recursive:true}).find(f=>{
        if(!f.endsWith('.json'))return false
        const item=JSON.parse(readFileSync(join(folder,f),'utf8'))
        return item.id===id&&item.number===(missing==='source'?1:previous)
      })
      assert.ok(file)
      rmSync(join(folder,file))
    }
    assert.equal(held.current(),false,missing)
    const pending=windowRows(w.offer()).find(r=>r.id===id).preview
    assert.equal(pending.body,undefined,missing)
    assert.equal(pending.blocked,true)
    assert.equal(w.row(id).previewBlocked,true)
    assert.equal((await previewCommand(w,id).run()).ok,false)
    assert.equal((await previewCommand(w,id,'cancel').run()).processingOutcome,'cancelled')
    assert.equal(w.row(id).artifact.version,1)
  }
})

const processNow=(w,id,extra)=>{
  const o=w.offer(),rows=windowRows(o),target=rows.find(x=>x.id===id)
  return o.study(draft(id,{workRef:target.workRef,check:{maxChars:1200},...extra(target,rows)}),live)
}

test('learn on one layout, rebind two stages on a pinned version, confirm after reopening and reuse only the effective recipe',async t=>{
  const w=setup(t)
  w.grant('processSelf')
  const a=await w.start('树种','柏\t1\n松\t3\n柏\t4')
  const steps=[{op:'select',columns:[1,2]},{op:'sum',columns:[1,2]},'sort']
  assert.equal((await w.run(a,steps)).processingOutcome,'saved')
  const source=w.row(a)
  const b=await w.start('里程','-1\t日\t南\n3\t月\t北\n7\t星\t南')
  assert.ok(pin(w,b).ok)
  assert.ok((await w.save({id:b,work:{name:'另稿',body:'待核对',base:1},note:'另存',review:'保留原件',next:'核对'})).ok)
  const bindings=[{step:1,columns:[1,3]},{step:2,columns:[2,1]}]
  const table={rows:2,columns:2,integers:[2],uniqueBy:[1],totals:[{column:2,value:9}]}
  const result=await processNow(w,b,(target,rows)=>{
    assert.deepEqual(target.workShape,{rows:1,columns:1})
    assert.equal(target.readOnly.columns,3)
    assert.equal(target.readOnly.rows,3)
    assert.equal(target.readOnly.body,undefined)
    return {recipeRef:rows.find(r=>r.id===a).recipeRef,sourceRef:target.readOnly.sourceRef,bindings,table,preview:true}
  })
  assert.equal(result.processingOutcome,'preview')
  const pending=w.row(b)
  assert.equal(pending.processingPreview.body,'北\t3\n南\t6')
  assert.equal(pending.processingMethod,undefined)
  assert.equal(pending.previewBlocked,false)
  assert.deepEqual(pending.processingProof,{bindings,table,entry:pending.number})
  assert.equal((await previewCommand(w,b).run()).processingOutcome,'saved')
  const saved=w.row(b)
  assert.deepEqual(saved.processingProof,{bindings,table,entry:saved.number})
  assert.equal(saved.artifact.version,3)
  assert.equal(saved.artifact.body,pending.processingPreview.body)
  assert.equal(saved.processingRun.source.version,1)
  assert.equal(saved.processingRun.usage.steps,3)
  assert.equal(saved.processingRun.from.entry,source.processingMethod.entry)
  assert.deepEqual(w.row(a),source)
  assert.doesNotMatch(JSON.stringify(saved),/树种|柏|松|recipeRef|sourceRef|workRef/)
  const c=await w.start('另一题','2\t晨\t白\n9\t暮\t白')
  assert.equal((await processNow(w,c,(_,rows)=>({recipeRef:rows.find(x=>x.id===b).recipeRef}))).processingOutcome,'saved')
  assert.equal(w.row(c).artifact.body,'白\t11')
  assert.equal(w.row(c).processingProof,undefined)
  assert.deepEqual(w.row(c).processingMethod.steps,saved.processingMethod.steps)
})

test('a passing text substring does not mask a bad total, duplicate key or wrong result shape',async t=>{
  const w=setup(t),id=await w.start('核算','北\t20\n南\t1\n北\t3')
  w.allow(id)
  await w.run(id,['trim'])
  const prior=w.row(id)
  const table={columns:2,rows:2,uniqueBy:[1],totals:[{column:2,value:3}]}
  const attempt=await processNow(w,id,()=>({steps:['sort'],table,check:{required:['北\t2']},preview:true}))
  assert.equal(attempt.processingOutcome,'unverified')
  const row=w.row(id)
  assert.deepEqual(row.processingProof.failed,['rows','uniqueBy','totals'])
  assert.equal(row.processingRun.usage.outputBytes,0)
  assert.equal(row.trials.at(-1).received,false)
  assert.equal(row.processingPreview,undefined)
  assert.deepEqual(row.artifact,prior.artifact)
  assert.deepEqual(row.processingMethod,prior.processingMethod)
  assert.deepEqual(windowRows(w.offer())[0].processingProof,row.processingProof)
  assert.equal((await processNow(w,id,()=>({steps:[{op:'sum',columns:[1,2]}],table:{...table,totals:[{column:2,value:24}]}}))).processingOutcome,'saved')
  assert.equal(w.row(id).artifact.body,'北\t23\n南\t1')
  assert.equal(w.row(id).processingProof.failed,undefined)
  await w.run(id,['reverse'])
  assert.equal(w.row(id).processingProof,undefined)
})

test('rebind in place after changing a layout, reject forged inputs before starting, validate reopened evidence',async t=>{
  const w=setup(t),id=await w.start('列次','雨\t1\n雨\t2')
  w.allow(id)
  await w.run(id,[{op:'sum',columns:[1,2]},'sort'])
  assert.ok((await w.save({id,work:{name:'换列',body:'2\t河\n3\t河',base:2},note:'调换',review:'核对',next:'再算'})).ok)
  const before=w.inspect().revision
  const bind={step:1,columns:[2,1]}
  for(const bindings of [null,[],[bind,bind],[{...bind,step:0}],[{...bind,step:2}],[{...bind,step:3}],
    [{...bind,columns:[2,2]}],[{...bind,columns:[1]}],[{...bind,op:'count'}],[{...bind,columns:[-1,1]}]]){
    assert.equal((await processNow(w,id,r=>({recipeRef:r.recipeRef,bindings}))).ok,false)
  }
  for(const table of [null,{},[],{rows:0},{columns:'2'},{integers:[]},{uniqueBy:[1,1]},{columns:1,integers:[2]},
    {rows:1,path:'x'},{totals:[{column:1,value:1.5}]},{totals:[{column:1,value:0},{column:1,value:1}]}]){
    assert.equal((await processNow(w,id,()=>({steps:['trim'],table}))).ok,false)
  }
  assert.equal((await processNow(w,id,()=>({steps:['trim'],bindings:[bind]}))).ok,false)
  assert.equal(w.inspect().revision,before)
  assert.equal((await processNow(w,id,r=>({recipeRef:r.recipeRef,bindings:[bind],preview:true,table:{rows:1}}))).processingOutcome,'preview')
  const pending=w.row(id)
  for(const fake of [{table:{rows:2}},{bindings:[{step:1,columns:[1,2]}]},{failed:['rows']},{entry:pending.number+1}]){
    assert.equal(validProcessing({...pending,processingProof:{...pending.processingProof,...fake}},checkStudyText),false)
  }
  assert.ok(resolve(w,id).ok)
  assert.equal(w.row(id).artifact.body,'河\t5')
})

test('revoking a borrowed parameterized recipe prevents a prepared acceptance and permits cancellation',async t=>{
  const w=setup(t)
  w.grant('processSelf')
  const a=await w.start('来源','叶\n叶')
  await w.run(a,[{op:'count',columns:[1]}])
  const b=await w.start('新样','一\t夜\n二\t夜')
  const trial=columns=>processNow(w,b,(_,rows)=>({recipeRef:rows.find(r=>r.id===a).recipeRef,
    bindings:[{step:1,columns}],table:{rows:1},preview:true}))
  assert.equal((await trial([3])).processingOutcome,'shape')
  assert.equal(w.row(b).processingRun.usage.steps,1)
  assert.equal((await trial([2])).processingOutcome,'preview')
  const pending=previewCommand(w,b).run()
  w.allow(a,false)
  assert.equal((await pending).ok,false)
  w.allow(a,true)
  assert.equal(w.row(b).previewBlocked,true)
  assert.ok(resolve(w,b,'cancel').ok)
  assert.equal(w.row(b).artifact.version,1)
})

test('every permutation of a three-column unseen sample uses the same operation and preserves its source',async t=>{
  const layouts=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
  const observations=[['雁',-6,'晴'],['鸥',4,'雨'],['雁',9,'风'],['鸥',1,'雪']]
  for(const layout of layouts){
    const w=setup(t);w.grant('processSelf')
    const a=await w.start('旧样','晨\t1\n晨\t2')
    await w.run(a,[{op:'sum',columns:[1,2]}])
    const original=w.row(a)
    const body=observations.map(row=>layout.map(i=>row[i]).join('\t')).join('\n')
    const id=await w.start('新样',body)
    const input=(_,rows)=>({recipeRef:rows.find(r=>r.id===a).recipeRef,
      bindings:[{step:1,columns:[layout.indexOf(0)+1,layout.indexOf(1)+1]}],
      table:{columns:2,rows:2,uniqueBy:[1],integers:[2],totals:[{column:2,value:8}]}})
    assert.equal((await processNow(w,id,input)).processingOutcome,'saved')
    assert.equal(w.row(id).artifact.body,'雁\t3\n鸥\t5')
    assert.deepEqual(w.row(a),original)
  }
})

test('unseen layout: same grand total in two units, retry on original and recheck the preview after restart',async t=>{
  const w=setup(t)
  const a=await w.start('按地汇总','东\t1\n东\t2\n西\t4')
  assert.equal((await w.run(a,[{op:'sum',columns:[1,2]}])).processingOutcome,'saved')
  const b=await w.start('按批汇总','甲\t3\t南\t1\n乙\t1\t北\t4\n丙\t2\t南\t1')
  const table={totals:[{column:2,value:6}],groups:{by:1,column:2,values:[{key:'南',value:2},{key:'北',value:4}]}}
  const retry=column=>processNow(w,b,(_,rows)=>({recipeRef:rows.find(r=>r.id===a).recipeRef,
    bindings:[{step:1,columns:[3,column]}],preview:true,table}))
  const original=w.row(b).artifact
  assert.equal((await retry(2)).processingOutcome,'unverified')
  assert.deepEqual(w.row(b).processingProof.failed,['groups'])
  assert.deepEqual(w.row(b).artifact,original)
  assert.equal(w.row(b).processingPreview,undefined)
  assert.equal((await retry(4)).processingOutcome,'preview')
  assert.deepEqual(w.row(b).artifact,original)
  assert.equal(resolve(w,b).ok,true)
  assert.equal(w.row(b).artifact.body,'南\t2\n北\t4')
  assert.deepEqual(w.row(b).processingProof.table,table)
  assert.equal(w.row(a).processingProof,undefined)
})

test('整数指令按行执行、预览、重启后复算并跨题重绑，错列不覆盖作品',async t=>{
  const w=setup(t)
  const id=await w.start('按数量折算','东\t3\t5\n西\t1\t7')
  const code=[['mul','c1','c2'],['gt','v1',10],['sub','v1',2],['if','v2','v3','v1']]
  const step={op:'compute',columns:[2,3],code}
  const process=(id,input)=>{
    const o=w.offer(),row=windowRows(o).find(p=>p.id===id)
    return o.study(draft(id,{workRef:row.workRef,...input}),live)
  }
  const criteria={check:{required:['东\t3\t5\t13']},table:{columns:4,totals:[{column:4,value:20}]}}
  const receipt=await process(id,{steps:[step],preview:true,...criteria})
  assert.equal(receipt.computed,true)
  assert.equal(receipt.processingOutcome,'preview')
  assert.equal(w.row(id).processingMethod,undefined)
  const preview=windowRows(w.offer())[0].preview
  assert.equal(preview.body,'东\t3\t5\t13\n西\t1\t7\t7')
  assert.equal((await process(id,{previewRef:preview.previewRef,action:'save'})).ok,false)
  const o=w.offer(),r=windowRows(o)[0]
  const saved=await o.study(draft(id,{workRef:r.workRef,previewRef:r.preview.previewRef,action:'save'}),live)
  assert.equal(saved.processingOutcome,'saved')
  assert.deepEqual(w.row(id).processingMethod.steps,[step])
  assert.equal(verifiedStep(['东\t3\t5'],step,['东\t3\t5\t12']),false)
  const target=await w.start('换一个排版','4\t北\t6')
  const attempt=async columns=>{
    const o=w.offer(),[a,b]=windowRows(o)
    return o.study(draft(target,{workRef:a.workRef,recipeRef:b.recipeRef,bindings:[{step:1,columns}],
      check:{required:['北']},table:{totals:[{column:4,value:22}]}}),live)
  }
  assert.equal((await attempt([1,2])).processingOutcome,'integer')
  assert.equal(w.row(target).artifact.version,1)
  assert.equal((await attempt([1,3])).processingOutcome,'saved')
  assert.equal(w.row(target).artifact.body,'4\t北\t6\t22')
  assert.deepEqual(w.row(target).processingMethod.steps,[{...step,columns:[1,3]}])
  assert.deepEqual(w.row(id).processingMethod.steps,[step])
})

test('拒绝脚本、越界引用和伪造赋权，溢出或表格核验失败保留原稿',async t=>{
  const w=setup(t),id=await w.start('极值测算','100000')
  const before=w.inspect().revision
  const step=code=>({op:'compute',columns:[1],code})
  for(const code of [[],[['run','c1',2]],[['add','c1','v1']],[['gt','c2',0]],[['add',true,0]],
     [['if',1,1]],[['mul',2,{}]],Array(17).fill(['min','c1',2]),[['add','c1',12345678]],[['add','c1','process.env']]]){
    assert.equal((await w.run(id,[step(code)])).ok,false)
  }
  assert.equal((await w.run(id,[{...step([['min',1,2]]),emotion:1}])).ok,false)
  assert.equal(w.inspect().revision,before)
  const result=await w.run(id,[step([['mul','c1','c1'],['mul','v1','v1'],['min','v2',1]])])
  assert.equal(result.processingOutcome,'integer')
  assert.equal(w.row(id).artifact.version,1)
  assert.equal(w.row(id).processingMethod,undefined)
  assert.equal((await w.run(id,[step([['min','c1',2]])],{required:['缺失']})).processingOutcome,'mismatch')
  assert.equal(w.row(id).artifact.version,1)
  assert.ok(w.allow(id,false).ok)
  assert.equal((await w.run(id,[step([['min','c1',2]])])).ok,false)
})
