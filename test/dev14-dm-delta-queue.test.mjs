import {historicalNotificationReadKind} from '../lib/historical-notification-endpoints.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {EventEmitter} from 'node:events'
import {runInNewContext} from 'node:vm'
import {normalizeDmDelta} from '../lib/dm-delta.mjs'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'
import {createDmDetailQueue} from '../lib/dm-detail-queue.mjs'
import {collectDmInbox} from '../lib/dm-inbox.mjs'
const delta='https://api.vc.bilibili.com/session_svr/v1/session_svr/new_sessions?begin_ts=100&private=DO_NOT_LOG'
const nav='https://api.bilibili.com/x/web-interface/nav',doc='https://message.bilibili.com/'
const time=1800000000000,own='12345'
const row=(id,extra={})=>({session_type:1,talker_id:Number(id),unread_count:1,last_msg:{sender_uid:Number(id),receiver_id:Number(own),timestamp:time/1000,content:'DO_NOT_LOG'},...extra})
const body=(...rows)=>({code:0,data:{session_list:rows,has_more:0}})
const flush=()=>new Promise(r=>setImmediate(r))
test('incremental response yields only actual inbound same-account private session metadata',()=>{
 const actual=normalizeDmDelta(body(row(222),row(333,{session_type:2}),row(444,{last_msg:{sender_uid:444,receiver_id:999,timestamp:time/1000}}),row(555,{last_msg:{sender_uid:Number(own),receiver_id:555,timestamp:time/1000}}),row(666,{talker_id:Number.MAX_SAFE_INTEGER+1})),own)
 assert.deepEqual(actual,[{uid:'222',unread:1,lastTs:time/1000}]);assert.doesNotMatch(JSON.stringify(actual),/DO_NOT_LOG/)
 assert.equal(normalizeDmDelta({code:0,data:{}},own),null)
 assert.deepEqual(normalizeDmDelta(body(),own),[])
 assert.equal(normalizeDmDelta({code:-509},own),null)
 assert.equal(historicalNotificationReadKind(delta),'dm-delta');assert.equal(historicalNotificationReadKind(delta.replace('new_sessions','new_sessions_other')),null)
})
test('partial metadata shares existing FIFO, promotes familiar unread and cannot erase an overlapping snapshot',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-delta-queue-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const q=createDmDetailQueue({dataDir:dir,now:()=>time}),scope={tag:'fixture',generation:1}
 const first=q.setSnapshot(scope,1,[{uid:'111',lastTs:time/1000,unread:1}]);q.select(first.sessions,1)
 assert.equal(q.mergeIncremental(scope,[{uid:'222',lastTs:time/1000,unread:1}]),true)
 const snap=q.getSnapshot(scope);assert.ok(snap.incremental);assert.notEqual(snap.version,first.version);assert.deepEqual(snap.sessions.map(r=>r.uid),['111','222'])
 assert.equal(q.mergeIncremental(scope,[{uid:'222',lastTs:time/1000,unread:1}]),false)
 const read=[];await collectDmInbox({sessions:snap.sessions,ownUid:own,knownContactUids:['222'],preferKnown:true,priorityTried:snap.priorityTried,detailQueue:q,maxSessions:1,now:()=>time,readConversation:async uid=>{read.push(uid);return [{fromMe:false,key:'synthetic',ts:time,text:'hello',kind:1}]},logger:{warn(){}}});assert.deepEqual(read,['222']);assert.equal(q.hasPending('111'),true)
 assert.equal(q.getSnapshot({...scope,generation:2}),null)
})

test('scheduler consumes incremental snapshot under list floor, retains unknown obligation and later reconciles',async t=>{
 const {createInteractionScheduler}=await import('../lib/interaction-scheduler.mjs')
 const {createNotificationSentinelState}=await import('../lib/notification-sentinel-state.mjs')
 const dir=mkdtempSync(join(tmpdir(),'dsh-delta-scheduler-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let clock=time,incremental=false,listFloor=0,lists=0,detail=0,forced=false,unread=0
 const tag='0123456789abcdef',now=()=>clock,minute=60000
 const counts=()=>({followUnread:unread,unfollowUnread:0,dustbinUnread:0,unfollowPushUnread:0,dustbinPushUnread:0,bizFollowUnread:0,bizUnfollowUnread:0,customUnread:0})
 const ledger=createNotificationSentinelState({dataDir:dir,getAccountTag:()=>tag,now})
 const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=>tag,now,getConfig:()=>({masterEnabled:true,dmWatch:true,dmSentinelMinutes:10,dmReconciliationMinutes:60}),readPrivateUnread:async()=>counts(),readBudget:{status:()=>({blocked:false,dmListNextAt:listFloor})},comments:{poll:async()=>({ok:true})},logger:{error(){}},dm:{hasDiscoverySnapshot:()=>incremental,hasIncrementalDiscoverySnapshot:()=>incremental,poll:async o=>{
  if(incremental&&!o.forceFullDiscovery){detail++;incremental=false;return {ok:true,incrementalDiscovery:true,discoveryRevision:o.discoveryRevision}}
  assert.ok(clock>=listFloor);lists++;forced=o.forceFullDiscovery===true;incremental=false;listFloor=clock+10*minute;return {ok:true,discoveryRevision:o.discoveryRevision}
 }}})
 try{
  scheduler.start();await new Promise(r=>setTimeout(r,20));assert.equal(lists,1);assert.equal(ledger.status().dm.pending,false)
  // A verified delta may be useful while the full list is unavailable.
  clock+=10*minute;listFloor=clock+10*minute;incremental=true;unread=1;ledger.recordNotificationHints({dm:true});await scheduler.tick()
  assert.equal(detail,1);assert.equal(lists,1);assert.equal(ledger.status().dm.pending,true)
  clock+=10*minute;await scheduler.tick();assert.equal(lists,2);assert.equal(ledger.status().dm.pending,false)
  // Continuous deltas cannot prevent the original periodic full check.
  clock+=60*minute;incremental=true;ledger.recordNotificationHints({dm:true});await scheduler.tick();assert.equal(lists,3);assert.equal(forced,true);assert.equal(ledger.status().dm.pending,false)
 }finally{await scheduler.closeAndWait()}
})


test('identified delta persists in the original FIFO and restores only for the same account generation',t=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-delta-restart-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const scope={tag:'fixture',generation:1},row={uid:'222',lastTs:time/1000,unread:1}
 let q=createDmDetailQueue({dataDir:dir,now:()=>time});assert.equal(q.mergeIncremental(scope,[row]),true)
 q=createDmDetailQueue({dataDir:dir,now:()=>time});assert.equal(q.getSnapshot({...scope,generation:2}),null)
 const snap=q.getSnapshot(scope);assert.equal(snap.incremental,true);assert.deepEqual(snap.sessions,[row]);assert.equal(q.hasPending(row.uid),true)
 const token=q.readToken(row.uid)
 const newer={...row,lastTs:row.lastTs+1,unread:2};assert.equal(q.mergeIncremental(scope,[newer]),true)
 assert.equal(q.complete(row.uid,row,token),false);assert.equal(q.hasPending(row.uid),true)
 q=createDmDetailQueue({dataDir:dir,now:()=>time});assert.deepEqual(q.getSnapshot(scope).sessions,[newer])
 assert.equal(q.complete(newer.uid,newer,q.readToken(newer.uid)),true);q.clearSnapshot();assert.equal(q.getSnapshot(scope),null)
})

test('identified delta alone is processed without generating a new full-list obligation',async t=>{
 const {createInteractionScheduler}=await import('../lib/interaction-scheduler.mjs')
 const {createNotificationSentinelState}=await import('../lib/notification-sentinel-state.mjs')
 const dir=mkdtempSync(join(tmpdir(),'dsh-delta-alone-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let clock=time,incremental=false,lists=0,detail=0
 const tag='0123456789abcdef',now=()=>clock,minute=60000
 const counts=()=>({followUnread:0,unfollowUnread:0,dustbinUnread:0})
 const ledger=createNotificationSentinelState({dataDir:dir,getAccountTag:()=>tag,now})
 const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=>tag,now,getConfig:()=>({masterEnabled:true,dmWatch:true,dmSentinelMinutes:10,dmReconciliationMinutes:60}),readPrivateUnread:async()=>counts(),readBudget:{status:()=>({blocked:false,dmListNextAt:0})},comments:{poll:async()=>({ok:true})},logger:{error(){}},dm:{hasDiscoverySnapshot:()=>incremental,hasIncrementalDiscoverySnapshot:()=>incremental,poll:async o=>{
  if(incremental&&!o.forceFullDiscovery){detail++;incremental=false;return {ok:true,incrementalDiscovery:true,discoveryRevision:o.discoveryRevision}}
  lists++;incremental=false;return {ok:true,discoveryRevision:o.discoveryRevision}
 }}})
 try{
  scheduler.start();await new Promise(r=>setTimeout(r,20));assert.equal(lists,1);assert.equal(ledger.status().dm.pending,false)
  clock+=10*minute;incremental=true;await scheduler.tick();assert.equal(detail,1);assert.equal(lists,1);assert.equal(ledger.status().dm.pending,false)
  clock+=10*minute;await scheduler.tick();assert.equal(lists,1)
  // Independent unknown notifications still require discovery.
  ledger.recordNotificationHints({dm:true});await scheduler.tick();assert.equal(lists,2);assert.equal(ledger.status().dm.pending,false)
  // Periodic reconciliation is not retired by the incremental path.
  clock+=60*minute;await scheduler.tick();assert.equal(lists,3)
 }finally{await scheduler.closeAndWait()}
})


test('a new delta during a real inbox detail read retains the updated durable item',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-delta-during-detail-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const scope={tag:'fixture',generation:1},row={uid:'222',lastTs:time/1000,unread:1},next={...row,lastTs:row.lastTs+2,unread:2}
 const q=createDmDetailQueue({dataDir:dir,now:()=>time});q.mergeIncremental(scope,[row]);let remaining
 await collectDmInbox({sessions:q.getSnapshot(scope).sessions,ownUid:own,detailQueue:q,maxSessions:1,now:()=>time,readConversation:async()=>{
  q.mergeIncremental(scope,[next]);return [{fromMe:false,key:'synthetic-old',ts:time,text:'fixture',kind:1}]
 },onScanProgress:x=>remaining=x.remaining,logger:{warn(){}}})
 assert.equal(remaining,1);assert.equal(q.hasPending(row.uid),true)
 const restarted=createDmDetailQueue({dataDir:dir,now:()=>time});assert.deepEqual(restarted.getSnapshot(scope).sessions,[next])
})

test('production-style staged detail completion retains delta on restart until the inbox and cursor settle',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-delta-commit-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const scope={tag:'fixture',generation:1},row={uid:'222',lastTs:time/1000,unread:1}
 const {createDmPollCursor}=await import('../lib/dm-poll-cursor.mjs')
 const cursor=createDmPollCursor({dataDir:dir,now:()=>time})
 let q=createDmDetailQueue({dataDir:dir,now:()=>time});q.mergeIncremental(scope,[row])
 const read=async()=>{q.beginCompletionBatch(scope);let remaining;await collectDmInbox({sessions:q.getSnapshot(scope).sessions,ownUid:own,detailQueue:q,stageQueueCompletion:true,now:()=>time,onRead:cursor.observed,readConversation:async()=>[{fromMe:false,key:'fixture',ts:time,text:'fixture',kind:1}],onScanProgress:x=>remaining=x.remaining,logger:{warn(){}}});assert.equal(remaining,0)}
 await read();assert.equal(q.hasPending(row.uid),true)
 // Simulate termination before the existing scan-settled callback.
 cursor.discard();q=createDmDetailQueue({dataDir:dir,now:()=>time});assert.deepEqual(q.getSnapshot(scope).sessions,[row]);assert.equal(cursor.shouldRead(row,{initializing:true}),true)
 await read();assert.throws(()=>q.commitCompleted({...scope,generation:2}),/账号已变化/);assert.equal(q.hasPending(row.uid),true)
 cursor.commit();q.commitCompleted(scope);assert.equal(q.hasPending(row.uid),false);assert.equal(cursor.shouldRead(row,{initializing:true}),false)
 q=createDmDetailQueue({dataDir:dir,now:()=>time});assert.equal(q.getSnapshot(scope),null)
})

test('new browser delta arriving after detail read but before settlement is not removed',t=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-delta-commit-race-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const scope={tag:'fixture',generation:1},row={uid:'222',lastTs:time/1000,unread:1},next={...row,lastTs:row.lastTs+1,unread:2}
 const q=createDmDetailQueue({dataDir:dir,now:()=>time});q.mergeIncremental(scope,[row]);q.beginCompletionBatch(scope)
 assert.equal(q.stageComplete(row.uid,row,q.readToken(row.uid)),true);q.mergeIncremental(scope,[next]);q.commitCompleted(scope)
 assert.deepEqual(createDmDetailQueue({dataDir:dir,now:()=>time}).getSnapshot(scope).sessions,[next])
})

test('real DM engine settles staged discovery after durable inbound decision, not before model consideration',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-delta-engine-commit-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const scope={tag:'fixture',generation:1},row={uid:'222',lastTs:time/1000,unread:1}
 const {createDmPollCursor}=await import('../lib/dm-poll-cursor.mjs')
 const {createDmAutoReply}=await import('../lib/dm-autoreply.mjs')
 const cursor=createDmPollCursor({dataDir:dir,now:()=>time}),q=createDmDetailQueue({dataDir:dir,now:()=>time})
 let decisions=0,settlements=0,remote=[]
 q.setSnapshot(scope,1,[])
 const engine=createDmAutoReply({dataDir:dir,selfUid:own,now:()=>time,getConfig:()=>({enabled:true,whitelist:[row.uid],whitelistCooldownSeconds:0,p6Enabled:false}),
  fetchIncoming:async({onScanProgress,onConversation})=>{cursor.discard();q.beginCompletionBatch(scope);const snapshot=q.getSnapshot(scope);return collectDmInbox({sessions:snapshot.sessions,ownUid:own,detailQueue:q,stageQueueCompletion:true,now:()=>time,readConversation:async()=>remote,onRead:cursor.observed,onConversation,onScanProgress:p=>onScanProgress({...p,incrementalDiscovery:snapshot.incremental===true,discoveryRevision:snapshot.revision,snapshotVersion:snapshot.version}),logger:{warn(){}}})},
  generateReply:async()=>{decisions++;assert.equal(q.hasPending(row.uid),true);assert.equal(createDmDetailQueue({dataDir:dir,now:()=>time}).hasPending(row.uid),true);return {action:'skip',messages:[]}},send:async()=>{assert.fail('autonomous skip must not send')},
  onScanSettled:()=>{if(decisions){const db=JSON.parse(readFileSync(join(dir,'dm-autoreply-state.json'),'utf8'));assert.ok(db.people[row.uid].seen.includes(row.uid+':fixture'));assert.ok(q.hasPending(row.uid))}cursor.commit();q.commitCompleted(scope);settlements++},logger:{warn(){},error(){}}})
 assert.equal((await engine.poll()).initialized,true);q.clearSnapshot()
 q.mergeIncremental(scope,[row]);remote=[{fromMe:false,key:'fixture',ts:time,text:'fixture message',kind:1}]
 const result=await engine.poll();assert.equal(result.ok,true);assert.equal(result.sent,0);assert.equal(decisions,1);assert.equal(settlements,2);assert.equal(q.hasPending(row.uid),false)
})

test('full-list durable pending hints survive restart without a new unread notification',t=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-full-detail-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const scope={tag:'fixture',generation:1},row={uid:'222',lastTs:time/1000-3*86400,unread:0}
 let q=createDmDetailQueue({dataDir:dir,now:()=>time})
 q.setSnapshot(scope,1,[row]);q.select([row],1,{scope});q.defer(row.uid,{coverage:'read-failed'})
 q=createDmDetailQueue({dataDir:dir,now:()=>time})
 assert.equal(q.getSnapshot({...scope,generation:2}),null)
 assert.deepEqual(q.getSnapshot(scope).sessions,[row]);assert.equal(q.status().readFailed,1)
 q.defer(row.uid,{coverage:'window-gap'})
 q=createDmDetailQueue({dataDir:dir,now:()=>time});assert.equal(q.status().windowGaps,1);q.getSnapshot(scope)
 q.beginCompletionBatch(scope);assert.equal(q.stageComplete(row.uid,row,q.readToken(row.uid)),true)
 assert.equal(q.status().pending,1);q.commitCompleted(scope);assert.equal(q.status().pending,0)
})
