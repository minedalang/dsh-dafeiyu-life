import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {parseContinuationDecision} from '../lib/life-continuation.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {createMemeLearning} from '../lib/meme-learning.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const at=Date.parse('2026-12-11T12:00:00Z'),tag='a'.repeat(16)
const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,autonomousPlannerMinutes:5,
  autonomousPlannerDailyLimit:30,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,
  mainSessionReflectionMinCandidates:30,mainSessionReflectionBatchSize:4,mainSessionReflectionIntervalHours:48,
  mainSessionReflectionDailyBatches:1,mainSessionMemoryEnabled:true,memeMemoryEnabled:true}
const bv=i=>'BV'+String(i).padStart(10,'0')
const events=n=>Array.from({length:n},(_,i)=>({kind:'watch',accountTag:tag,bvid:bv(i),title:'日常观察'+i,at,key:'watch:choice:'+i}))
function fixture(t,n,answer){
  const dir=mkdtempSync(join(tmpdir(),'life-choice-'))
  let epoch=0,calls=0,commits=0
  const opt={dataDir:dir,now:()=>at,getConfig:()=>cfg,getAccountTag:()=>tag,getAccountEpoch:()=>epoch}
  const g=createLifeMemoryGateway(opt)
  const life=createLifeReflection({...opt,memoryGateway:g,logger:{warn(){}},
    invokeModel:async p=>{
      const window=JSON.parse(p.split('\n<candidate_data>\n').at(-1).split('\n')[0])
      return JSON.stringify(await answer(window,++calls))
    },commitMemories:items=>{commits++;return {added:items.length,rows:items}}})
  g.recordEvents(events(n));life.addEvents(events(n))
  t.after(async()=>{await life.closeAndWait();g.close();rmSync(dir,{recursive:true,force:true})})
  const run=()=>life.opportunities()[0].run(()=>true)
  return {life,dir,run,change:()=>epoch++,counts:()=>[calls,commits]}
}
test('单条可选，已暂停的旧指针不依赖其他批次，明确放下不产生完成或记忆',async t=>{
  const f=fixture(t,1,(rows,i)=>({reviewed_ids:i===1?[]:[rows[0].id],memories:[]}))
  const data=JSON.parse(readFileSync(f.life.file))
  Object.assign(data.candidates[0],{retryCount:5,retryPaused:true,nextRetryAt:0})
  writeFileSync(f.life.file,JSON.stringify(data))
  assert.equal(f.life.status().canAutoReflect,true)
  const pass=await f.run()
  assert.equal(pass.skipped,'voluntary-pass');assert.equal(pass.receiptId,undefined);assert.equal(pass.pending,1)
  assert.deepEqual(f.counts(),[1,0])
  const r=await f.run()
  assert.equal(r.processed,1);assert.equal(r.pending,0);assert.match(r.receiptId,/^reflection-run:/)
})
test('同一时刻连续自选 1、5、1 条，旧批次和日限无效，未选项保持待选',async t=>{
  const f=fixture(t,7,(rows,i)=>({reviewed_ids:rows.slice(i===1?2:0,i===1?3:i===2?5:1).map(x=>x.id),memories:[]}))
  const before=f.life.list().map(x=>x.id).reverse()
  const r=await f.run();assert.equal(r.modelInput,7);assert.equal(r.processed,1)
  assert.deepEqual(f.life.list('reviewed').map(x=>x.id),[before[2]])
  assert.equal((await f.run()).processed,5);assert.equal((await f.run()).processed,1)
  assert.equal(f.life.status().pending,0)
})
test('选项快照排除新来经历，自动选择前切换账号代际则取消',async t=>{
  const f=fixture(t,1,rows=>({reviewed_ids:rows.map(r=>r.id),memories:[]}))
  const first=f.life.opportunities()[0]
  f.life.addEvents(events(2))
  assert.equal((await first.run(()=>true)).processed,1)
  assert.equal(f.life.status().pending,1)
  f.change()
  assert.equal((await first.run(()=>true)).skipped,'life-decision-scope-changed')
  assert.deepEqual(f.counts(),[1,1])
})
for(const wrong of ['missing','invented','duplicate','outside'])test('拒绝无效选择，保留原候选 '+wrong,async t=>{
  const f=fixture(t,2,([a,b])=>({reviewed_ids:wrong==='missing'?undefined:wrong==='duplicate'?[a.id,a.id]:wrong==='invented'?['c-forged']:[a.id],
    memories:wrong==='outside'?[{candidate_ids:[b.id]}]:[]}))
  const r=await f.run()
  assert.equal(r.ok,false);assert.equal(f.life.status().pending,2);assert.deepEqual(f.counts(),[1,0])
})
for(const choice of ['r1','r2','rest','forged','ambiguous'])test('普通 Life 在两池间自选，菜单不带原始内容 '+choice,async t=>{
  const f=fixture(t,1,rows=>({reviewed_ids:[rows[0].id],memories:[]}))
  let called=0,menu=''
  const culture=createMemeLearning({getConfig:()=>cfg,read:()=>({ok:true,rows:[{id:7,bvid:bv(4),name:'个人线索',evidence_type:'标题',evidence:'唯一观察'}]}),
    invokeModel:()=>{called++;return '{"considered_ids":[7],"entries":[]}'},
    commit:p=>{assert.equal(p.considered,1);assert.equal(p.entries.length,0);return {ok:true,reviewed:0}}})
  const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>at,getConfig:()=>cfg,getLifeAccountTag:()=>tag,getTodos:()=>[],executeRead:()=>assert.fail(),updateTodo:()=>assert.fail(),
    reflectionOpportunities:async()=>[...f.life.opportunities(),await culture.opportunity()],
    invokeModel:async p=>{menu=p;return JSON.stringify(choice==='rest'?{action:'skip'}:{action:'reflect',focus:choice==='ambiguous'?undefined:choice})}})
  const r=await planner.tick({force:true})
  assert.match(menu,/"focus":"r2"/);assert.doesNotMatch(menu,/个人线索|唯一观察|日常观察/)
  assert.equal(r.result==='completed',['r1','r2'].includes(choice),JSON.stringify(r))
  assert.equal(called,choice==='r2'?1:0);assert.equal(f.counts()[0],choice==='r1'?1:0)
})
test('探索续步只能选这次提供的反思方向',()=>{
  const id='a'.repeat(24),menu=[{action:'reflect',id,focuses:[{focus:'r1'},{focus:'r2'}]}]
  const read=focus=>parseContinuationDecision(JSON.stringify({action:'reflect',id,focus}),menu)
  assert.equal(read('r2').focus,'r2')
  assert.equal(read('r3').action,'stop');assert.equal(read().action,'stop')
})
test('四组提议通过真正的 Python 与 SQLite 提交，重读可见，单条线索保留',async t=>{
  const home=mkdtempSync(join(tmpdir(),'culture-choice-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const script=fileURLToPath(new URL('../lib/meme-learning-admin.py',import.meta.url))
  const call=(mode,data={})=>{
    const r=spawnSync(process.env.PYTHON||'python',[script,home,mode],{timeout:10000,input:JSON.stringify(data),encoding:'utf8'})
    assert.equal(r.status,0,r.stderr);const out=JSON.parse(r.stdout);assert.equal(out.ok,true,out.error);return out
  }
  const names=['山间飞鸟','清晨露珠','海边细浪','树下微光']
  const videos=[...names.flatMap((name,i)=>[1,2,3].map(j=>({bvid:bv(10*i+j),title:name,hint:name}))),{bvid:bv(99),title:'暂留线索',hint:'暂留线索'}]
  call('observe',{videos})
  const engine=createMemeLearning({getConfig:()=>cfg,read:()=>call('list'),commit:p=>call('commit',p),
    invokeModel:p=>{
      const rows=JSON.parse(p.split('\n').at(-1))
      return JSON.stringify({considered_ids:rows.map(x=>x.id),entries:names.map(name=>({name,kind:'系列',meaning:'几段公开短片中反复出现的同名系列，具体含义待核对',observation_ids:rows.filter(r=>r.name===name).map(r=>r.id)}))})
    }})
  const r=await (await engine.opportunity()).run(()=>true)
  assert.equal(r.created,4,JSON.stringify(r));assert.equal(r.reviewed,12)
  const after=call('list');assert.equal(after.pending,1);assert.equal(after.review.considered,13)
})
test('超过旧批量仍可见，选走窗口最后一条也能继续看见此前未展示的经历',async t=>{
  const windows=[]
  const f=fixture(t,90,rows=>{
    windows.push(rows.map(r=>r.id))
    return {reviewed_ids:[rows.at(-1).id],memories:[]}
  })
  assert.equal((await f.run()).processed,1)
  assert.equal((await f.run()).processed,1)
  assert.ok(windows[0].length>24&&windows[0].length<90)
  assert.ok(!windows[0].includes(windows[1][0]))
})
test('生活选择在模型运行中失效时不结算，也不退避尚未评估的经历',async t=>{
  let current=true
  const f=fixture(t,2,rows=>{
    current=false
    return {reviewed_ids:[rows[0].id],memories:[]}
  })
  const r=await f.life.opportunities()[0].run(()=>current)
  assert.equal(r.skipped,'life-decision-scope-changed')
  assert.equal(f.life.status().pending,2)
  assert.equal(f.life.status().retrying,0)
  assert.deepEqual(f.counts(),[1,0])
})
