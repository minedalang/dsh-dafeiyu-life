import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {inspectStudyHost} from '../lib/study-host.mjs'
import {validProcessing} from '../lib/study-transform.mjs'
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
  assert.doesNotMatch(w.offer().prompt,/workbench\.process|workRef/)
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
  assert.equal(w.open().offer('b'.repeat(16)),null)
  assert.ok(w.grant('enabled',false).ok)
  assert.equal(w.allow(a).ok,false)
  assert.ok(w.allow(b,false).ok)
  assert.equal(w.offer(),null)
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
