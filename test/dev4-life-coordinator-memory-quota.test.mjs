import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createLongTermMemory,__test as memory} from '../lib/long-term-memory.mjs'
import {createMemoryConsolidator} from '../lib/memory-consolidation.mjs'
const temp=()=>mkdtempSync(join(tmpdir(),'dafeiyu-life-sync-'))

test('LifeMemoryCoordinator：反思 sink 失败后重启补偿，不重做已完成的经历和兴趣写入',async()=>{
 const dir=temp();let gatewayWrites=0,candidateWrites=0,shouldFail=true
 try{
  const mk=()=>createLifeMemoryCoordinator({dataDir:dir,logger:{warn(){}},memoryGateway:{recordEvents:()=>{gatewayWrites++;return {added:1}}},
    lifeReflection:{addEvents:()=>{candidateWrites++;if(shouldFail)throw Error('synthetic failure');return {added:1}}}})
  const events=[{kind:'social',key:'social:123:BV1bWHT6xEJg:98765',bvid:'BV1bWHT6xEJg',actorUid:'123',text:'公开评论',at:Date.now()}]
  const first=mk()
  const written=await first.recordEvents(events,{reflect:true})
  assert.equal(written.ok,false);assert.equal(written.pending,1)
  assert.equal(gatewayWrites,1);assert.equal(candidateWrites,1)
  const logged=readFileSync(first.file,'utf8')
  assert.match(logged,/"episode": true/)
  first.stop();shouldFail=false
  const restored=mk()
  const recovered=await restored.flush()
  assert.equal(recovered.pending,0)
  assert.equal(gatewayWrites,1,'gateway already completed; must not re-run')
  assert.equal(candidateWrites,2)
  const duplicate=await restored.recordEvents(events,{reflect:true})
  assert.equal(duplicate.duplicate,true)
  assert.equal(gatewayWrites,1);restored.stop()
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('旧主动写入额度不再限制新增：重复强化和事实键更新继续有效',()=>{
 const data={policy:{dailyQuota:2},memories:[],traces:[],deleted:[]}
 const write=(text,opts={})=>memory.addSemanticMemoryToStore(data,{text,category:'stable_profile',source:'main-session-ai',...opts})
 assert.equal(write('主人最近在学习水彩绘画').ok,true)
 assert.equal(write('主人打算系统学习交互设计').ok,true)
 const quota=write('主人决定每周学习编程课程')
 assert.equal(quota.ok,true);assert.equal(quota.quotaExceeded,undefined)
 assert.equal(data.memories.length,3)
 const duplicate=write('主人最近在学习水彩绘画')
 assert.equal(duplicate.duplicate,true)
 const latest=write('主人最近改为专注油画练习',{fact_key:'主人.近期绘画项目',supersedes:data.memories[0].id})
 assert.equal(latest.ok,true)
 assert.equal(latest.quotaExceeded,undefined)
 assert.equal(data.memories[0].已被取代.by,latest.id)
})

test('记忆压缩：不达标不删除、正常凝练必须保留源 ID、不可混入稳定事实',async()=>{
 const groups=[
  {id:'a',source:'main-session-ai',importance:.6,text:'喜欢 科技 视频 AI 本地 模型 研究',createdAt:'2026-10-20'},
  {id:'b',source:'main-session-ai',importance:.6,text:'喜欢 科技 视频 AI 本地 模型 应用',createdAt:'2026-10-21'},
  {id:'c',source:'main-session-ai',importance:.6,text:'喜欢 科技 视频 AI 本地 模型 学习',createdAt:'2026-10-22'},
  {id:'hidden',source:'owner-manual',importance:1,category:'stable_profile',text:'喜欢 科技 视频 AI 本地 模型 研究'},
 ]
 const commits=[]
 const c=createMemoryConsolidator({getMemories:()=>groups,commit:input=>{commits.push(input);return {ok:true}},
  invokeModel:async()=>JSON.stringify({reviewed_ids:['m1','m2','m3'],proposals:[{source_ids:['m1','m2','m3'],text:'主人 喜欢 科技 视频 AI 本地 模型 研究'}]}),getConfig:()=>({mainSessionMemoryConsolidationEnabled:false})})
 assert.equal((await c.run()).reason,'disabled')
 const result=await c.run({force:true})
 assert.equal(result.added,1)
 assert.equal(commits.length,1)
 assert.deepEqual(commits[0].sourceIds,['a','b','c'])
 assert.ok(!commits[0].sourceIds.includes('hidden'))
})

test('queued event account is captured before asynchronous serialization, never inferred from later login',async()=>{
 const dir=temp(),A='a'.repeat(16),B='b'.repeat(16);let tag=A;const scopes=[]
 try{
  const c=createLifeMemoryCoordinator({dataDir:dir,getAccountTag:()=>tag,memoryGateway:{recordEvents:rows=>{scopes.push(rows[0].accountTag||'');return {added:1}}},lifeReflection:{addEvents:()=>({added:1})},logger:{warn(){}}})
  const event=i=>({kind:'watch',key:'queue-account:'+i,bvid:'BV1bWHT6xEJg',title:'公开观察',at:Date.now()})
  const a=c.recordEvents([event(1)]);tag=B;const b=c.recordEvents([event(2)]);tag='';const unknown=c.recordEvents([event(3)]);tag=B
  await Promise.all([a,b,unknown]);assert.deepEqual(scopes,[A,B,'']);c.stop()
 }finally{rmSync(dir,{recursive:true,force:true})}
})

// Use the actual identity store and the same synchronous commit adapter as index.js.
function consolidationFixture(dir,{protectedTarget=false}={}){
 const store=createLongTermMemory({dataDir:dir,getConfig:()=>({mainSessionId:'owner',mainSessionMemoryEnabled:true}),defineTool:x=>x})
 const text='Owner enjoys telescope astronomy and night sky photography'
 const rows=['winter','summer','autumn'].map((season,i)=>({id:'chat-'+i,source:'main-session-ai',category:'event',importance:.6,
  text:`Owner enjoys astronomy telescope observations and night sky photography during ${season}`,createdAt:'2026-10-01T00:00:00Z',tags:[]}))
 const target={id:'protected',source:'life-reflection',category:'stable_profile',importance:.98,text,createdAt:'2026-10-01T00:00:00Z',tags:[],evidenceKeys:['original-reflection']}
 store.restoreBackup({version:3,memories:protectedTarget?[target,...rows]:rows,traces:[],deleted:[]})
 const make=invokeModel=>createMemoryConsolidator({getMemories:()=>store.activeMemories(),commit:input=>store.consolidate(input),invokeModel,logger:{warn(){}}})
 return {store,rows,text,make}
}

test('dev114: condensation cannot replace source memories with a duplicate protected reflection',async()=>{
 const dir=temp();try{
  const {store,text,make}=consolidationFixture(dir,{protectedTarget:true}),before=store.exportBackup().memory
  const r=await make(async()=>JSON.stringify({reviewed_ids:['m1','m2','m3'],proposals:[{source_ids:['m1','m2','m3'],text}]})).run({force:true})
  assert.equal(r.ok,false);assert.equal(r.added,0);assert.equal(r.failed,1)
  assert.deepEqual(store.exportBackup().memory,before,'no replacements, reinforcement or lost source references')
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev114: restoring changed contents under the same IDs during model wait invalidates the old condensation',async()=>{
 const dir=temp();try{
  const {store,rows,text,make}=consolidationFixture(dir)
  let resolveModel,started=false
  const worker=make(()=>{started=true;return new Promise(resolve=>{resolveModel=resolve})})
  const pending=worker.run({force:true});assert.equal(started,true)
  assert.equal((await worker.run({force:true})).reason,'busy')
  store.restoreBackup({version:3,memories:rows.map((row,i)=>({...row,text:`Owner now focuses on unrelated gardening project ${i}`})),traces:[],deleted:[]})
  const restored=store.exportBackup().memory
  resolveModel(JSON.stringify({reviewed_ids:['m1','m2','m3'],proposals:[{source_ids:['m1','m2','m3'],text}]}));const r=await pending
  assert.equal(r.ok,false);assert.equal(r.added,0);assert.equal(r.failed,1)
  assert.deepEqual(store.exportBackup().memory,restored)
  assert.equal(worker.status().busy,false)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev114: successful condensation creates its own summary and preserves all original evidence IDs',async()=>{
 const dir=temp();try{
  const {store,rows,text,make}=consolidationFixture(dir)
  const r=await make(async()=>JSON.stringify({reviewed_ids:['m1','m2','m3'],proposals:[{source_ids:['m1','m2','m3'],text}]})).run({force:true})
  assert.equal(r.ok,true);assert.equal(r.added,1)
  const all=store.exportBackup().memory.memories,summary=all.find(row=>row.source==='memory-consolidation')
  assert.ok(summary);assert.deepEqual(summary.evidenceKeys,rows.map(row=>row.id));assert.equal(all.length,4)
  assert.ok(rows.every(row=>all.find(item=>item.id===row.id)?.已被取代?.by===summary.id))
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev114: condensation at existing storage capacity must not evict an original memory',async()=>{
 const dir=temp();try{
  const {store,rows,text,make}=consolidationFixture(dir)
  const fillers=Array.from({length:4997},(_,i)=>({id:'old-'+i,source:'owner-manual',category:'event',importance:.5,text:'Archived unrelated entry '+i,tags:[]}))
  store.restoreBackup({version:3,memories:[...rows,...fillers],traces:[],deleted:[]})
  const before=store.exportBackup().memory
  const r=await make(async()=>JSON.stringify({reviewed_ids:['m1','m2','m3'],proposals:[{source_ids:['m1','m2','m3'],text}]})).run({force:true})
  assert.equal(r.ok,false);assert.equal(r.added,0)
  assert.deepEqual(store.exportBackup().memory,before)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev114: restored/deleted sources cannot enter a second model request or commit',async()=>{
 const dir=temp();try{
  const {store,rows,make}=consolidationFixture(dir)
  const other=['winter','summer','autumn'].map((season,i)=>({...rows[i],id:'other-'+i,text:`Baking vegetables bread recipes kitchen dishes with herbs ${season}`}))
  store.restoreBackup({version:3,memories:[...rows,...other],traces:[],deleted:[]})
  let calls=0
  const worker=make(async()=>{calls++;if(calls===1)store.restoreBackup({version:3,memories:[],traces:[],deleted:[]});return JSON.stringify({reviewed_ids:[],proposals:[]})})
  const r=await worker.run({force:true})
  assert.equal(calls,1);assert.equal(r.added,0);assert.equal(r.attempted,1);assert.equal(r.failed,1)
  assert.deepEqual(store.activeMemories(),[])
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev115: outbox read failure releases busy and permits recovery of the original queue',async()=>{
 const dir=temp();let writes=0,fail=true
 try{
  const c=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:{recordEvents:()=>{writes++;return {ok:true}}},lifeReflection:{addEvents:()=>({ok:!fail})},logger:{warn(){}}})
  const e={kind:'watch',key:'outbox-recovery',bvid:'BV1bWHT6xEJg',title:'公开观察'}
  assert.equal((await c.recordEvents([e])).pending,1)
  const original=readFileSync(c.file,'utf8');writeFileSync(c.file,'{broken')
  await assert.rejects(c.flush());assert.equal(readFileSync(c.file,'utf8'),'{broken')
  writeFileSync(c.file,original);fail=false
  const r=await c.flush();assert.equal(r.ok,true);assert.equal(r.pending,0);assert.equal(writes,1)
  assert.equal((await c.recordEvents([e])).duplicate,true)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev116: a successful later event must not erase the error of an unfinished Life projection',async()=>{
 const dir=temp();let fail=true
 try{
  const c=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:{recordEvents:rows=>{if(fail&&rows[0].key==='failed')return {ok:false};return {ok:true}}},lifeReflection:{addEvents:()=>({ok:true})},logger:{warn(){}}})
  const event=key=>({kind:'social',key,text:'公开观察',at:Date.now()})
  await c.recordEvents([event('failed')]);const r=await c.recordEvents([event('later')]);assert.equal(r.pending,1);assert.equal(r.ok,false);assert.ok(r.lastError);assert.ok(c.status().lastError)
  fail=false;const repaired=await c.flush();assert.equal(repaired.pending,0);assert.equal(repaired.lastError,'');c.stop()
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev120 Life outbox error diagnostics cannot contain provider private text, including legacy export',async()=>{
 const dir=temp(),secret='synthetic-private-diagnostic-xyz',warnings=[];let fail=true
 try{
  const c=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:{recordEvents:()=>{if(fail)throw Error(secret);return {ok:true}}},lifeReflection:{addEvents:()=>({ok:true})},logger:{warn:m=>warnings.push(m)}})
  const result=await c.recordEvents([{kind:'social',key:'diagnostic',text:'公开观察',at:Date.now()}]);assert.equal(result.pending,1);assert.ok(result.lastError);assert.ok(c.status().lastError)
  assert.ok(!JSON.stringify(result).includes(secret));assert.ok(!readFileSync(c.file,'utf8').includes(secret));assert.ok(warnings.every(m=>!m.includes(secret)))
  const old=JSON.parse(readFileSync(c.file,'utf8'));old.lastError=secret;writeFileSync(c.file,JSON.stringify(old))
  assert.ok(!c.status().lastError.includes(secret));assert.equal(JSON.parse(readFileSync(c.file,'utf8')).lastError,secret,'read-only diagnosis must not rewrite old data')
  const {collectBackupFiles}=await import('../lib/data-backup.mjs');for(const includePrivate of [false,true]){const backup=collectBackupFiles(dir,{includePrivate});assert.ok(!JSON.stringify(backup).includes(secret))}
  fail=false;assert.equal((await c.flush()).pending,0);assert.equal(c.status().lastError,'')
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev120 Life periodic compensation coalesces queued ticks without skipping a manual flush',async t=>{
 const dir=temp();let calls=0,tick;let release
 const {withDurableFileLockAsync}=await import('../lib/durable-file-lock.mjs')
 const c=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:{recordEvents:()=>{calls++;return {ok:false}}},lifeReflection:{addEvents:()=>({ok:true})},logger:{warn(){}}})
 try{
  await c.recordEvents([{kind:'social',key:'periodic',text:'公开观察',at:Date.now()}]);calls=0
  let entered;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r)
  const locked=withDurableFileLockAsync(c.file+'.lock',async()=>{entered();await gate});await ready
  t.mock.method(globalThis,'setInterval',fn=>{tick=fn;return {unref(){}}});t.mock.method(globalThis,'clearInterval',()=>{})
  c.start();for(let i=0;i<5;i++)tick();c.stop();release();await locked
  const r=await c.flush();assert.equal(r.pending,1);assert.equal(calls,2,'one periodic attempt plus one explicit flush')
 }finally{release?.();c.stop();rmSync(dir,{recursive:true,force:true})}
})

test('dev.9 durable admission receipt applies to this batch, not the queue-wide completion flag',async()=>{
 const dir=temp();let fail=true
 try{
  const c=createLifeMemoryCoordinator({dataDir:dir,logger:{warn(){}},memoryGateway:{recordEvents:()=>fail?{ok:false}:{ok:true}},lifeReflection:{addEvents:()=>({ok:true})}})
  const row={kind:'social',key:'dev9-admission',text:'真实观察',at:Date.now()}
  const accepted=await c.recordEvents([row]);assert.equal(accepted.ok,false);assert.equal(accepted.admitted,true);assert.equal(accepted.pending,1)
  const invalid=await c.recordEvents([{kind:'private-social',key:'invalid'}]);assert.equal(invalid.ok,false);assert.notEqual(invalid.admitted,true)
  fail=false;assert.equal((await c.flush()).ok,true);const repeat=await c.recordEvents([row]);assert.equal(repeat.duplicate,true);assert.equal(repeat.admitted,true)
  c.stop()
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev116 Life outbox enforces its readable byte ceiling before admission and recovers existing work',async()=>{
 const dir=temp();let writes=0
 try{
  const c=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:{recordEvents:()=>{writes++;return {ok:true}}},lifeReflection:{addEvents:()=>({ok:true})},logger:{warn(){}}})
  mkdirSync(dirname(c.file),{recursive:true})
  const max=2*1024*1024
  const prior={schema:1,pending:[{id:'a'.repeat(32),events:[{kind:'social',key:'prior-large-row',text:'x'.repeat(max-700)}],reflect:false,accountTag:'',episode:false,candidate:false,interest:false}],complete:[],lastError:'',updatedAt:1}
  const original=JSON.stringify(prior,null,2)+'\n'
  const originalBytes=Buffer.byteLength(original,'utf8')
  assert.ok(originalBytes<max&&originalBytes>max-1100,`fixture bytes ${originalBytes}`)
  writeFileSync(c.file,original,{mode:0o600})
  const rejected=await c.recordEvents([{kind:'social',key:'new-event',text:'small new event'}],{reflect:false})
  assert.deepEqual({ok:rejected.ok,reason:rejected.reason,notWritten:rejected.notWritten},{ok:false,reason:'outbox-full',notWritten:true})
  assert.equal(writes,0,'no downstream sink runs when durable admission is refused')
  assert.equal(readFileSync(c.file,'utf8'),original,'capacity refusal preserves the original pending row byte-for-byte')
  assert.equal(c.status().pending,1,'the existing near-limit ledger remains readable')
  const recovered=await c.flush()
  assert.equal(recovered.ok,true);assert.equal(recovered.pending,0);assert.equal(writes,1)
  assert.equal(c.status().pending,0,'settlement frees capacity without dropping the existing event')
  c.stop()
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('selection-only replay never writes new memory or reflection; real observation in same queue survives',async()=>{
 const dir=temp(),scope='a'.repeat(16),day='2026-12-27',bvid='BV1234567890',at=Date.parse(day+'T12:00:00Z'),calls=[]
 try{
  const coordinator=createLifeMemoryCoordinator({dataDir:dir,getAccountTag:()=>scope,now:()=>at,
    memoryGateway:{recordEvents:e=>{calls.push(['episode',e.map(x=>x.key)]);return {ok:true}}},
    lifeReflection:{addEvents:e=>{calls.push(['reflection',e.map(x=>x.key)]);return {ok:true}}}})
  const pick={kind:'watch',key:'watch:'+day+':'+bvid,day,bvid,title:'仅选中',autonomousSelected:true}
  const actual={kind:'watch',key:'video-explore:fixture',day,bvid,title:'核验的资料',experience:{source:'bili-life',metadata:true},accountTag:scope,at}
  assert.equal((await coordinator.recordEvents([pick])).skipped,'selection-only')
  assert.deepEqual(calls,[])
  mkdirSync(dirname(coordinator.file),{recursive:true})
  writeFileSync(coordinator.file,JSON.stringify({schema:1,complete:[],pending:[
   {id:'old-pick-only',accountTag:scope,events:[pick],reflect:true,episode:false,candidate:false,interest:false},
   {id:'old-mixed',accountTag:scope,events:[pick,actual],reflect:true,episode:false,candidate:false,interest:false}
  ]}))
  const replay=await coordinator.flush();assert.equal(replay.pending,0)
  assert.deepEqual(calls,[['episode',[actual.key]],['reflection',[actual.key]]])
  const persisted=JSON.parse(readFileSync(coordinator.file,'utf8'));assert.equal(persisted.complete.length,2);assert.deepEqual(persisted.pending,[])
  coordinator.stop()
 }finally{rmSync(dir,{recursive:true,force:true})}
})
