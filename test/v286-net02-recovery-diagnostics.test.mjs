import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'
import {listSessions} from '../lib/dm.mjs'
import {createHttpDiagnostics,readScopedHttpDiagnostics} from '../lib/bili-http-diagnostics.mjs'
const M=60_000,H=60*M
const silent={warn(){},error(){}}

test('NET-02 two-hour observation survives restart; each completed list read lowers one level',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'net02-budget-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let now=1_800_000_000_000
 const make=()=>createBiliReadBudget({dataDir:dir,now:()=>now,logger:silent})
 const first=now;make().noteError(Error('HTTP 200 code=-509'),'dm-list')
 now+=30*M;make().noteError(Error('HTTP 200 code=-509'),'dm-list')
 const latest=now;now+=H
 let state=make().status();assert.equal(state.blocked,false);assert.equal(state.dmListRateLevel,2);assert.equal(state.dmListIntervalMinutes,30);assert.equal(state.dmUnreadIntervalMinutes,20)
 assert.equal(state.dmListDecayEligibleAt,latest+2*H);assert.equal(state.dmListLastDecayAt,0)
 assert.equal(state.rateLimitEvents[0].at,first)
 const original=globalThis.fetch;let calls=0;let payload={session_list:{invalid:true}}
 globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({code:0,data:payload}),{status:200})}
 try{
  now=latest+2*H;const cred={sessdata:'fixture'}
  await assert.rejects(()=>listSessions(cred,{readBudget:make()}),/结构不完整/)
  state=make().status();assert.equal(state.dmListRateLevel,2);assert.equal(state.dmListLastDecayAt,0);assert.equal(state.dmListDecayEligibleAt,now)
  await assert.rejects(()=>listSessions(cred,{readBudget:make()}),e=>e.reason==='dm-list-interval')
  assert.equal(calls,1,'malformed reply still consumes the original request token')
  now+=30*M;payload={session_list:[],has_more:0};assert.deepEqual(await listSessions(cred,{readBudget:make()}),[])
  state=make().status();assert.equal(state.dmListRateLevel,1);assert.equal(state.dmListLastDecayAt,now);assert.equal(state.dmListDecayEligibleAt,latest+2*H)
  make().noteSuccess('dm-messages');assert.equal(make().status().dmListRateLevel,1)
  now+=29*M;await assert.rejects(()=>listSessions(cred,{readBudget:make()}),e=>e.reason==='dm-list-interval')
  assert.equal(calls,2,'downgrade does not bypass the 30-minute list floor')
  now+=M;await listSessions(cred,{readBudget:make()});assert.equal(make().status().dmListRateLevel,0);assert.equal(make().status().dmListDecayEligibleAt,0)
  assert.equal(calls,3,'recovery uses only the normal list reads')
  assert.equal(make().status().rateLimitEvents.length,2)
 }finally{globalThis.fetch=original}
})

test('NET-02 highest level recovers one step per parsed list after two hours; new DM restriction restarts observation',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'net02-reset-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const other=mkdtempSync(join(tmpdir(),'net02-other-account-'));t.after(()=>rmSync(other,{recursive:true,force:true}))
 let now=1_800_000_000_000
 const make=(dataDir=dir)=>createBiliReadBudget({dataDir,now:()=>now,logger:silent})
 for(const kind of ['dm-list','dm-unread','dm-messages']){make().noteError(Error('HTTP 200 code=-509'),kind);now+=30*M}
 const latest=now-30*M,eligible=latest+2*H
 const original=globalThis.fetch;let calls=0;let code=0
 globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({code,data:{session_list:[],has_more:0}}),{status:200})}
 const read=()=>listSessions({sessdata:'fixture'},{readBudget:make()})
 try{
  now=eligible-30*M;await read();assert.equal(make().status().dmListRateLevel,3)
  now=eligible;assert.equal(make().status().dmListRateLevel,3,'elapsed time alone does not lower the level')
  await read();let state=make().status();assert.equal(state.dmListRateLevel,2);assert.equal(state.dmListDecayEligibleAt,eligible);assert.equal(state.dmListNextAt,now+30*M)
  now+=30*M;code=-509;await assert.rejects(read,/code=-509/)
  const resetAt=now;state=make().status();assert.equal(state.dmListRateLevel,3);assert.equal(state.lastDmRateLimitAt,resetAt);assert.equal(state.dmListDecayEligibleAt,resetAt+2*H);assert.equal(state.dmListLastDecayAt,0);assert.equal(state.rateLimitEvents.length,4);assert.equal(state.blocked,true)
  assert.equal(make(other).status().dmListRateLevel,0);assert.equal(make(other).status().rateLimitEvents.length,0)
  await assert.rejects(read,e=>e.reason==='platform-cooldown');assert.equal(calls,3)
  now=resetAt+30*M;code=0;await read();assert.equal(make().status().dmListRateLevel,3)
  now=resetAt+2*H;await read();state=make().status();assert.equal(state.dmListRateLevel,2);assert.equal(state.dmListNextAt,now+30*M)
  now+=30*M;await read();state=make().status();assert.equal(state.dmListRateLevel,1);assert.equal(state.dmListNextAt,now+30*M)
  now+=30*M;await read();state=make().status();assert.equal(state.dmListRateLevel,0);assert.equal(state.dmListIntervalMinutes,10);assert.equal(state.dmUnreadIntervalMinutes,5);assert.equal(state.rateLimitEvents.length,4);assert.equal(calls,7)
 }finally{globalThis.fetch=original}
})

test('NET-02 scheduler status uses actual private sentinel minimum without changing its base or dispatch',t=>{
 const dir=mkdtempSync(join(tmpdir(),'net02-scheduler-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const now=1_800_000_000_000
 const budget=createBiliReadBudget({dataDir:dir,now:()=>now,logger:silent});budget.noteError(Error('HTTP 200 code=-509'),'dm-list');budget.noteError(Error('HTTP 200 code=-509'),'dm-list')
 let calls=0;const scheduler=createInteractionScheduler({dataDir:dir,now:()=>now,logger:silent,getAccountTag:()=> 'a'.repeat(16),readBudget:budget,
  getConfig:()=>({masterEnabled:true,dmWatch:true}),dm:{poll:async()=>{calls++;return {ok:true}}},comments:{}})
 const status=scheduler.status();assert.equal(status.checks.dm.configuredIntervalMinutes,10);assert.equal(status.checks.dm.intervalMinutes,20);assert.equal(status.sentinels.private.intervalMinutes,20);assert.equal(status.dmAdaptive.sentinelIntervalMinutes,10);assert.equal(status.dmAdaptive.effectiveSentinelIntervalMinutes,20);assert.equal(status.sentinels.interaction.intervalMinutes,10);assert.equal(calls,0)
})

test('NET-02 latest known HTTP/business success is scoped, excludes failed or blocked requests and never leaks future observations into incident report',t=>{
 const dir=mkdtempSync(join(tmpdir(),'net02-http-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let now=1_800_000_000_000;const obs=createHttpDiagnostics({dataDir:dir,now:()=>now});const initial=now
 obs.begin('dm-list')({status:200,code:0});now+=1000;obs.begin('dm-list')({status:200,code:-509});now+=1000;obs.begin('dm-messages')({status:200,code:0});const detail=now
 now+=1000;obs.begin('dm-list')({status:403,code:0});obs.begin('dm-unread')({status:200});obs.blocked('dm-list')
 now+=1000;obs.begin('dm-list')({status:200,code:0});const last=now
 const opts={dataDir:dir,expectedScope:'fixture',getScope:()=> 'fixture',now}
 const got=readScopedHttpDiagnostics(opts);assert.equal(got.ok,true);assert.deepEqual(got.report.lastObservedSuccessByKind,{'dm-list':last,'dm-messages':detail});assert.deepEqual(got.beforeLatest509.lastObservedSuccessByKind,{'dm-list':initial})
 let checks=0;assert.deepEqual(readScopedHttpDiagnostics({...opts,getScope:()=>++checks===1?'fixture':'changed'}),{ok:false,reason:'account-changed'})
})
