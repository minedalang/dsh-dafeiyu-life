import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {readNewSessions,listSessions} from '../lib/dm.mjs'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'
import {createDmDetailQueue} from '../lib/dm-detail-queue.mjs'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'
import {createNotificationSentinelState} from '../lib/notification-sentinel-state.mjs'
const tag='0123456789abcdef',start=1800000000000,ts=start*1000,scope={tag,generation:1}
const cred={sessdata:'fixture',dedeuserid:'12345'}
const row=(extra={})=>({session_type:1,talker_id:222,unread_count:1,session_ts:ts+1,last_msg:{sender_uid:222,receiver_id:12345,timestamp:start/1000,content:'PRIVATE'},...extra})
const body=(rows=[row()],more=0)=>({code:0,data:{session_list:rows,has_more:more}})
const response=(b,status=200)=>({status,json:async()=>b})
const dir=t=>{const d=mkdtempSync(join(tmpdir(),'host-dm-delta-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d}
const flush=()=>new Promise(r=>setImmediate(r))

test('host uses server microsecond cursor, same budget and only same-account inbound metadata',async t=>{
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original})
 const budget=createBiliReadBudget({dataDir:dir(t),now:()=>start,logger:{warn(){}}});let requests=[]
 globalThis.fetch=async(u,o)=>{requests.push(new URL(u));return response(body())}
 const result=await readNewSessions(cred,ts,{readBudget:budget,isCurrent:()=>true})
 assert.deepEqual(result,{rows:[{uid:'222',unread:1,lastTs:start/1000}],complete:true,nextTs:ts+1})
 assert.equal(requests.length,1);assert.equal(requests[0].searchParams.get('begin_ts'),String(ts));assert.match(requests[0].pathname,/\/new_sessions$/)
 assert.equal(requests[0].searchParams.has('w_rid'),false);assert.equal(budget.status().byKind.find(x=>x.kind==='dm-delta').hour,1)
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE/)
 globalThis.fetch=async()=>response(body([row()],1));assert.equal((await readNewSessions(cred,ts,{readBudget:budget})).complete,false)
 globalThis.fetch=async()=>response(body([row({last_msg:{sender_uid:222,receiver_id:999,timestamp:1800000000}})]));assert.equal((await readNewSessions(cred,ts,{readBudget:budget})).complete,false)
 globalThis.fetch=async()=>response(body([]));assert.equal((await readNewSessions(cred,ts,{readBudget:budget})).nextTs,null)
 globalThis.fetch=async()=>response({code:-509});await assert.rejects(readNewSessions(cred,ts,{readBudget:budget}),/code=-509/);assert.equal(budget.status().blocked,true)
 await assert.rejects(readNewSessions(cred,ts,{readBudget:budget}),{name:'BiliReadDeferredError'})
})
test('explicit null empty incremental response is successful transport but cannot settle an unknown hint',async t=>{
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original})
 const successful=[];const readBudget={acquire(){},noteSuccess:k=>successful.push(k)}
 globalThis.fetch=async()=>response(body(null))
 assert.deepEqual(await readNewSessions(cred,ts,{readBudget}),{rows:[],complete:false,nextTs:null})
 assert.deepEqual(successful,['dm-delta'])
 for(const data of [{},{session_list:0},{session_list:{}},null]){
  globalThis.fetch=async()=>response({code:0,data})
  await assert.rejects(readNewSessions(cred,ts,{readBudget}),/响应结构不完整/)
 }
 assert.deepEqual(successful,['dm-delta'])
})
test('host rejects stale account after HTTP result and uses list session_ts rather than message timestamp',async t=>{
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original});let current=true,calls=0
 globalThis.fetch=async()=>{calls++;return {status:200,json:async()=>{current=false;return body()}}}
 await assert.rejects(readNewSessions(cred,ts,{isCurrent:()=>current}),/session-or-account-not-current/)
 assert.equal(calls,1);current=true;let cursor=null
 globalThis.fetch=async()=>response(body());await listSessions(cred,{onSessionCursor:x=>{cursor=x}});assert.equal(cursor,ts+1)
})
test('queue metadata survives restart before cursor settlement; cursor is account generation bound',t=>{
 const d=dir(t);let q=createDmDetailQueue({dataDir:d,now:()=>start});const meta={uid:'222',lastTs:start/1000,unread:1}
 q.mergeIncremental(scope,[meta]);q=createDmDetailQueue({dataDir:d,now:()=>start});assert.equal(q.readDiscoveryCursor(scope),null);assert.equal(q.hasPending('222'),true)
 q.commitDiscoveryCursor(scope,ts+1);q=createDmDetailQueue({dataDir:d,now:()=>start});assert.equal(q.readDiscoveryCursor(scope),ts+1);assert.equal(q.readDiscoveryCursor({...scope,generation:2}),null);assert.equal(q.commitDiscoveryCursor(scope,ts),false);assert.equal(q.hasPending('222'),true)
 assert.doesNotMatch(readFileSync(join(d,'dm-detail-queue.json'),'utf8'),/PRIVATE/)
})
async function scenario(t,{complete=true,sourceMode='http',fail=false}={}){
 const d=dir(t);let now=start,lists=0,incremental=0,detail=0,queued=false,unread=0,cursor=false,floor=0
 const counts=()=>({followUnread:unread,unfollowUnread:0,dustbinUnread:0})
 const ledger=createNotificationSentinelState({dataDir:d,getAccountTag:()=>tag,now:()=>now})
 const scheduler=createInteractionScheduler({dataDir:d,getAccountTag:()=>tag,getAccountGeneration:()=>1,now:()=>now,getConfig:()=>({masterEnabled:true,dmWatch:true,dmSentinelMinutes:10,dmReconciliationMinutes:60}),readPrivateUnread:async()=>counts(),readBudget:{status:()=>({blocked:false,dmListNextAt:floor})},comments:{poll:async()=>({ok:true})},logger:{error(){}},dm:{hasDiscoverySnapshot:()=>queued,hasIncrementalDiscoverySnapshot:()=>queued,hasHostIncrementalSnapshot:()=>queued,hasIncrementalCursor:()=>cursor,readIncremental:async()=>{incremental++;if(fail)throw Error('HTTP 400 code=-400');queued=true;return {ok:true,complete,identified:1}},poll:async o=>{if(queued&&!o.forceFullDiscovery){detail++;queued=false;return {ok:true,incrementalDiscovery:true,discoveryRevision:o.discoveryRevision}}lists++;cursor=true;floor=now+600000;queued=false;return {ok:true,discoveryRevision:o.discoveryRevision}}}})
 t.after(()=>scheduler.closeAndWait());scheduler.start();await new Promise(r=>setTimeout(r,25));assert.equal(lists,1);const baseline=ledger.status().dm.lastDetailAt
 now+=1000;ledger.recordNotificationHints({dm:true});await scheduler.tick();assert.equal(incremental,1);assert.equal(lists,1)
 if(complete&&!fail){assert.equal(ledger.status().dm.pending,false);assert.equal(ledger.status().dm.lastDetailAt,baseline);now+=5000;await scheduler.tick();assert.equal(detail,1);assert.equal(lists,1);now+=60*60000;await scheduler.tick();assert.equal(lists,2)}
 else{assert.equal(ledger.status().dm.pending,true);now+=5000;await scheduler.tick();assert.equal(incremental,1);now+=600000;await scheduler.tick();assert.equal(lists,2);assert.equal(ledger.status().dm.pending,false)}
}
test('host delta proceeds under full-list floor, settles only notification, still reconciles periodically',t=>scenario(t))
test('partial host response queues identified targets but retains full discovery; no repeat per revision',t=>scenario(t,{complete:false}))
test('unsupported incremental response preserves full-list fallback without rapid retry',t=>scenario(t,{fail:true}))

test('native hint to host delta: real HTTP adapter, FIFO, shared reservation and observation ledger (offline)',async t=>{
 const {createNativeNotificationReceive}=await import('../lib/native-notification-receive.mjs')
 const d=dir(t),original=globalThis.fetch;let now=start,lists=0,details=0,generation=1,notify=null,requests=[]
 const currentScope=()=>({tag,generation,uid:cred.dedeuserid})
 const budget=createBiliReadBudget({dataDir:d,now:()=>now,logger:{warn(){}}})
 const q=createDmDetailQueue({dataDir:d,now:()=>now})
 const counts=()=>({followUnread:0,unfollowUnread:0,dustbinUnread:0})
 globalThis.fetch=async url=>{const u=new URL(url);requests.push(u.pathname);return response(body())};t.after(()=>{globalThis.fetch=original})
 let scheduler
 const native=createNativeNotificationReceive({getScope:currentScope,getCredential:()=>({...cred,bili_jct:'fixture',buvid3:'fixture'}),canRun:()=>true,now:()=>now,readBudget:budget,
   fetchImpl:async()=>({ok:true,json:async()=>({code:0,data:{isLogin:true,mid:cred.dedeuserid}})}),openSocket:()=>({}),observe:opts=>new Promise(resolve=>{notify=opts.onNotification;opts.onHeartbeat();opts.signal.addEventListener('abort',()=>resolve({reason:'cancelled',closed:true}),{once:true})}),onContact:(s,uid)=>q.mergeContactHint(s,uid),onUnknown:s=>scheduler.recordVerifiedDmHint(s)})
 const ledger=createNotificationSentinelState({dataDir:d,getAccountTag:()=>tag,now:()=>now})
 scheduler=createInteractionScheduler({dataDir:d,getAccountTag:()=>tag,getAccountGeneration:()=>generation,now:()=>now,getConfig:()=>({masterEnabled:true,dmWatch:true,dmSentinelMinutes:10,dmReconciliationMinutes:60}),getNotificationSource:()=>s=>native.source(s),readPrivateUnread:async()=>counts(),readBudget:budget,comments:{poll:async()=>({ok:true})},logger:{error(){}},dm:{
  hasDiscoverySnapshot:()=>Boolean(q.getSnapshot(currentScope())),hasIncrementalDiscoverySnapshot:()=>q.getSnapshot(currentScope())?.incremental===true,hasHostIncrementalSnapshot:()=>q.getSnapshot(currentScope())?.incremental===true,latestContactHintAt:()=>q.latestContactHintAt(currentScope()),hasIncrementalCursor:()=>Boolean(q.readDiscoveryCursor(currentScope())),
  readIncremental:async()=>{const s=currentScope(),result=await readNewSessions(cred,q.readDiscoveryCursor(s),{readBudget:budget,isCurrent:()=>s.generation===generation});q.mergeIncremental(s,result.rows);if(result.complete)q.commitDiscoveryCursor(s,result.nextTs);return {ok:true,complete:result.complete,identified:result.rows.length}},
  poll:async o=>{const snap=q.getSnapshot(currentScope());if(snap?.incremental&&!o.forceFullDiscovery){details++;for(const r of snap.sessions)q.complete(r.uid,r,q.readToken(r.uid));q.clearSnapshot();return {ok:true,incrementalDiscovery:true,discoveryRevision:o.discoveryRevision}}lists++;budget.acquire('dm-list');q.commitDiscoveryCursor(currentScope(),ts);return {ok:true,discoveryRevision:o.discoveryRevision}}
 }})
 try{
  scheduler.start();await new Promise(r=>setTimeout(r,25));assert.equal(lists,1);assert.equal(q.readDiscoveryCursor(currentScope()),ts)
  native.maintain();await flush();assert.equal(typeof notify,'function');native.source(currentScope()).confirmDmHttpBaseline();assert.equal(native.source(currentScope()).dm.mode,'push')
  now+=1000;notify({contactUid:'333'});await scheduler.tick();assert.equal(details,1);assert.equal(requests.length,0);assert.deepEqual(budget.status().dmDeltaUsage,{minute:0,hour:0})
  now+=5000;notify({contactUid:null});await scheduler.tick();assert.equal(requests.length,1);assert.match(requests[0],/\/new_sessions$/);assert.equal(lists,1);assert.equal(q.readDiscoveryCursor(currentScope()),ts+1);assert.ok(q.hasPending('222'));assert.equal(ledger.status().dm.pending,false)
  assert.deepEqual(budget.status().dmDeltaUsage,{minute:1,hour:1});assert.equal(scheduler.status().checks.dmDelta.lastDetails.incrementalComplete,true);assert.equal(scheduler.status().checks.dmDelta.lastHttpRequests.dmDelta,1)
  const events=readFileSync(join(d,`bili-http-node-${Math.floor(now/3600000)}.jsonl`),'utf8').trim().split('\n').map(JSON.parse);assert.ok(events.some(e=>e.kind==='dm-delta'&&e.status===200&&e.code===0));assert.doesNotMatch(JSON.stringify(events),/PRIVATE|fixture|begin_ts/)
  now+=5000;await scheduler.tick();assert.equal(details,2);assert.equal(requests.length,1)
  now+=3600001;assert.deepEqual(budget.status().dmDeltaUsage,{minute:0,hour:0});assert.ok(budget.status().lastReadAtByKind['dm-delta']>0)
 }finally{await scheduler.closeAndWait();await native.shutdown()}
})
