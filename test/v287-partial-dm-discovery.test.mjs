import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {listSessions,readNewSessions,fetchMsgsPage,fetchMsgs} from '../lib/dm.mjs'
import {createDmDetailQueue} from '../lib/dm-detail-queue.mjs'
import {createDmPollCursor} from '../lib/dm-poll-cursor.mjs'
import {collectDmInbox} from '../lib/dm-inbox.mjs'
import {createDmAutoReply} from '../lib/dm-autoreply.mjs'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'

const scope={tag:'0123456789abcdef',generation:1},own='999',stamp=Date.now()
const row=(id,ts=stamp,unread=1)=>({talker_id:id,unread_count:unread,session_ts:ts*1000,last_msg:{timestamp:Math.floor(ts/1000),content:'PRIVATE_BODY'}})
// Minimal synthetic wire fixture reconstructed from the maintainer's reported
// get_sessions customer-service row. No account names or actual message body.
const customer=(ts=stamp)=>({...row(0,ts,0),session_type:1,system_msg_type:8,can_fold:0,
 last_msg:{sender_uid:0,msg_type:10009,timestamp:Math.floor(ts/1000),content:'PRIVATE_SYSTEM_BODY'}})
const credential={sessdata:'PRIVATE_COOKIE',dedeuserid:own}
const root=t=>{const d=mkdtempSync(join(tmpdir(),'partial-dm-list-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d}
const quiet={warn(){},error(){}}
function endpoint(t,read){
 const prior=globalThis.fetch
 globalThis.fetch=async url=>{assert.match(String(url),/get_sessions/);return {status:200,json:async()=>({code:0,data:read()})}}
 t.after(()=>{globalThis.fetch=prior})
}

test('partial list isolates malformed/unsafe and both duplicate UIDs; legacy strict caller still fails',async t=>{
 let data={session_list:[row(42),row(43),row('42'),row(44),{...row(44),unread_count:'1'},row(0),row(9007199254740992),row(['45']),row({toString:null}),{...row(46),last_msg:{timestamp:{toString:null}}},row('47')]}
 endpoint(t,()=>data)
 let coverage,success=0,cursor=0
 const options={readBudget:{acquire(){},noteSuccess(){success++}},onSessionCursor(ts){cursor=ts}}
 const rows=await listSessions(credential,{...options,onListCoverage:c=>coverage=c})
 assert.deepEqual(rows.map(r=>r.uid),[43,47])
 assert.equal(coverage.complete,false);assert.equal(coverage.rejectedRows,9)
 assert.deepEqual(new Set(coverage.excludedUids),new Set(['42','44','46']))
 assert.doesNotMatch(coverage.diagnostic,/PRIVATE|9007199254740992/)
 assert.equal(success,0);assert.equal(cursor,0)
 await assert.rejects(listSessions(credential,options),/duplicate_talker_id/)
 data={session_list:[row(43),row('47')],has_more:0}
 assert.equal((await listSessions(credential,{...options,onListCoverage:c=>coverage=c})).length,2)
 assert.deepEqual(coverage,{complete:true,rejectedRows:0,excludedUids:[],diagnostic:''})
 assert.equal(success,1);assert.equal(cursor,stamp*1000)
 data={session_list:[{...row(0),session_type:1,system_msg_type:7,can_fold:1}]}
 assert.deepEqual(await listSessions(credential,{...options,onListCoverage:c=>coverage=c}),[])
 assert.equal(coverage.complete,false);assert.equal(success,1)
 assert.match(coverage.diagnostic,/UID形态=zero-number/)
 assert.match(coverage.diagnostic,/零UID结构=session_type:1,system_msg_type:positive,can_fold:one,unread_count:positive,last_msg:object/)
 assert.doesNotMatch(coverage.diagnostic,/PRIVATE_BODY|system_msg_type:7/)
 data={session_list:[{talker_id:0,unread_count:0,session_type:'PRIVATE_ID',system_msg_type:null,last_msg:null}]}
 assert.deepEqual(await listSessions(credential,{...options,onListCoverage:c=>coverage=c}),[])
 assert.match(coverage.diagnostic,/零UID结构=session_type:other,system_msg_type:null,can_fold:missing,unread_count:zero,last_msg:null/)
 assert.doesNotMatch(coverage.diagnostic,/PRIVATE_ID/)
 assert.equal(coverage.complete,false);assert.equal(success,1);assert.equal(cursor,stamp*1000)
 data={session_list:[row(-778899),row(43)]}
 assert.deepEqual((await listSessions(credential,{...options,onListCoverage:c=>coverage=c})).map(x=>x.uid),[43])
 assert.match(coverage.diagnostic,/UID形态=negative-number/);assert.doesNotMatch(coverage.diagnostic,/778899/)
 assert.equal(coverage.complete,false);assert.equal(success,1);assert.equal(cursor,stamp*1000)
 data={};coverage=null
 await assert.rejects(listSessions(credential,{...options,onListCoverage:c=>coverage=c}),/未将缺失列表解释为空/)
 assert.equal(coverage,null)
 data={session_list:null,has_more:0}
 assert.deepEqual(await listSessions(credential,{...options,onListCoverage:c=>coverage=c}),[])
 assert.equal(coverage.complete,true);assert.equal(success,2)
})


test('exact customer-service session does not become a contact, a rejected row or a discovery cursor',async t=>{
 let data,coverage,evidence,success=0,cursor=null
 endpoint(t,()=>data)
 const options={onListCoverage:c=>coverage=c,onPageEvidence:p=>evidence=p,onSessionCursor:ts=>cursor=ts,
  readBudget:{acquire(kind){assert.equal(kind,'dm-list')},noteSuccess(){success++}}}
 // System row newer than positive UID; another system type with a real UID
 // continues the existing positive-contact path, rather than a blanket filter.
 const community={...row(47,stamp-2000),system_msg_type:7}
 data={session_list:[customer(stamp+1000),row(43),community],has_more:0}
 const rows=await listSessions(credential,options)
 assert.deepEqual(rows.map(r=>r.uid),[43,47])
 assert.equal(coverage.complete,true);assert.equal(coverage.rejectedRows,0)
 assert.equal(coverage.ignoredSystemRows,1);assert.equal(cursor,stamp*1000);assert.equal(success,1)
 assert.equal(evidence.valid,true);assert.deepEqual(evidence.rows.map(r=>r.uid),['43','47'])
 assert.doesNotMatch(JSON.stringify({rows,coverage,evidence}),/PRIVATE_SYSTEM_BODY/)
 assert.deepEqual((await listSessions(credential)).map(r=>r.uid),[43,47],'strict caller may also skip the verified non-contact')
 cursor=null;data={session_list:[customer()],has_more:0}
 assert.deepEqual(await listSessions(credential,options),[])
 assert.equal(coverage.complete,true);assert.equal(cursor,null);assert.equal(evidence.valid,false)
 assert.equal(success,2)
 data={session_list:[row(43),customer(stamp+1000)],has_more:1}
 await listSessions(credential,options)
 assert.equal(coverage.complete,false);assert.equal(evidence.valid,false,'preserve system-row wire order for paging')
 data={session_list:[{...customer(),session_ts:undefined},row(43)],has_more:1}
 await listSessions(credential,options)
 assert.equal(coverage.complete,false);assert.equal(evidence.valid,false,'missing wire cursor cannot certify a page')
 data={session_list:[customer()],has_more:1}
 await listSessions(credential,options)
 assert.equal(coverage.complete,false);assert.equal(evidence.valid,false);assert.equal(success,2)
})

test('nearby but unproven zero-UID shapes and actual bad rows retain the gap',async t=>{
 let data,coverage,evidence,success=0
 endpoint(t,()=>data)
 const options={onListCoverage:c=>coverage=c,onPageEvidence:p=>evidence=p,
  readBudget:{acquire(){},noteSuccess(){success++}}}
 const known=customer()
 const mutations=[{talker_id:'0'},{session_type:2},{system_msg_type:7},{can_fold:1},{unread_count:1},
  {last_msg:{...known.last_msg,sender_uid:43}},{last_msg:{...known.last_msg,msg_type:1}},
  {last_msg:{...known.last_msg,timestamp:-1}},{last_msg:null}]
 for(const mutation of mutations){
  data={session_list:[{...known,...mutation},row(43)],has_more:0}
  assert.deepEqual((await listSessions(credential,options)).map(r=>r.uid),[43])
  assert.equal(coverage.complete,false);assert.equal(coverage.rejectedRows,1)
  assert.equal(evidence.valid,false)
  await assert.rejects(listSessions(credential),/校验失败/)
 }
 data={session_list:[known,row(43),row('43'),row(0),row(47)],has_more:0}
 assert.deepEqual((await listSessions(credential,options)).map(r=>r.uid),[47])
 assert.equal(coverage.rejectedRows,3);assert.equal(coverage.ignoredSystemRows,1)
 assert.deepEqual(coverage.excludedUids,['43']);assert.equal(coverage.complete,false)
 assert.equal(success,0)
 assert.doesNotMatch(JSON.stringify(coverage),/PRIVATE_SYSTEM_BODY/)
})

test('account revocation during a partial response prevents coverage callback and any success',async t=>{
 let current=true,coverage=0,success=0
 endpoint(t,()=>{current=false;return {session_list:[row(43),row(0)]}})
 await assert.rejects(listSessions(credential,{isCurrent:()=>current,readBudget:{acquire(){},noteSuccess(){success++}},onListCoverage(){coverage++}}),/session-or-account-not-current/)
 assert.equal(coverage,0);assert.equal(success,0)
})
test('original queue preserves gap across reload, refuses delta settlement, and clears only exact complete snapshot',t=>{
 const d=root(t),q=createDmDetailQueue({dataDir:d})
 q.commitDiscoveryCursor(scope,123)
 q.mergeIncremental(scope,[{uid:'42',lastTs:1,unread:1}])
 q.markFullDiscoveryGap(scope)
 const partial=q.setSnapshot(scope,1,[{uid:43,lastTs:2,unread:0}],{incomplete:true,excludedUids:['42']})
 partial.listCursor=456
 assert.deepEqual(partial.sessions.map(s=>String(s.uid)),['43'])
 assert.equal(q.hasPending('42'),true,'older durable obligation is not deleted')
 assert.equal(q.finishFullDiscovery(scope,1,partial.version),false)
 assert.equal(q.commitDiscoveryCursor(scope,456),false)
 const reopened=createDmDetailQueue({dataDir:d})
 assert.equal(reopened.hasFullDiscoveryGap({...scope,generation:2}),true)
 assert.equal(reopened.hasFullDiscoveryGap({tag:'fedcba9876543210',generation:2}),false)
 assert.equal(reopened.readDiscoveryCursor(scope),123)
 const complete=reopened.setSnapshot(scope,2,[{uid:43,lastTs:2,unread:0}]);complete.listCursor=456
 assert.equal(reopened.finishFullDiscovery(scope,1,complete.version),false)
 assert.equal(reopened.finishFullDiscovery(scope,2,complete.version+1),false)
 assert.equal(reopened.finishFullDiscovery(scope,2,complete.version),false,'pending exact contact cannot settle discovery')
 assert.equal(reopened.complete('42',complete.sessions.find(s=>String(s.uid)==='42'),reopened.readToken('42')),true)
 assert.equal(reopened.finishFullDiscovery(scope,2,complete.version),true)
 assert.equal(reopened.hasFullDiscoveryGap(scope),false)
 assert.equal(createDmDetailQueue({dataDir:d}).readDiscoveryCursor(scope),456)
})

const host=readFileSync(new URL('../index.js',import.meta.url),'utf8')
const incrementalCode=host.slice(host.indexOf('async function readHostDmIncremental('),host.indexOf('async function getNewDmMessages('))
function bindIncremental(deps){return new Function(...Object.keys(deps),incrementalCode+'\nreturn readHostDmIncremental')(...Object.values(deps))}
const readCode=host.slice(host.indexOf('async function getNewDmMessages('),host.indexOf('function dmChatPrompt('))
const wrapperStart=host.indexOf('poll:async({fastUid=',host.indexOf('const interactionScheduler = createInteractionScheduler('))
const wrapperCode=host.slice(wrapperStart,host.indexOf('readIncremental:readHostDmIncremental',wrapperStart))
function bindRead(deps){return new Function(...Object.keys(deps),readCode+'\nreturn getNewDmMessages')(...Object.values(deps))}
function bindPoll(deps){return new Function(...Object.keys(deps),'return ({'+wrapperCode+'}).poll')(...Object.values(deps))}

test('production host discovery + original queue, cursor, Life reply and scheduler: partial baseline, valid reply, restart, complete recovery',async t=>{
 const d=root(t)
 let clock=stamp,wire=[],listMore=0,deltaWire=[],q,c,engine,scheduler,models=0,lists=0,deltaReads=0
 const remote=new Map(),reads=[],sent=[],logs=[]
 const cfg={enabled:true,masterEnabled:true,dmWatch:true,dmSentinelMinutes:10,dmReconciliationMinutes:60,dmActivePollEnabled:false,dmOwnerPollEnabled:false,whitelist:['43','47','48','49'],whitelistCooldownSeconds:0,p6Enabled:false,commentWatchReplies:false,commentAtEnabled:false,dmDetailSpacingMs:1}
 const now=()=>clock,budget=createBiliReadBudget({dataDir:d,now,logger:quiet})
 const oldFetch=globalThis.fetch
 globalThis.fetch=async url=>{const u=new URL(url);const delta=u.pathname.endsWith('/new_sessions');if(delta)deltaReads++;else{assert.match(u.pathname,/get_sessions/);lists++}return {status:200,json:async()=>({code:0,data:delta?{session_list:deltaWire,has_more:0}:{session_list:wire,has_more:listMore}})}}
 t.after(()=>{globalThis.fetch=oldFetch})
 const accountBinding={generation:()=>scope.generation,enterPlatformOperation:()=>()=>{},assertReady(){}}
 function setup(){
  q=createDmDetailQueue({dataDir:d,now});c=createDmPollCursor({dataDir:d,now})
  const data={dmPollCursor:c,dmDetailQueue:q,accountRuntimeDir:d,automaticSession:{current:()=>true},accountBinding,
   dmCred:()=>credential,stateDir:d,trustedLifeAccountTag:()=>scope.tag,dmList:listSessions,biliReadBudget:budget,
   captureDmReadCurrent:()=>()=>true,dmConfig:()=>({whitelist:new Set(cfg.whitelist)}),collectDmInbox,cfg,
   readDmDetail:async(_cred,uid)=>{budget.acquire('dm-messages');reads.push(String(uid));return remote.get(String(uid))||[]},
   unifiedOwnerDmCutover:()=>0,log:m=>logs.push(m),withReadReason:(_reason,task)=>task(),currentReadReason:()=>''}
  const fetchIncoming=bindRead(data)
  engine=createDmAutoReply({dataDir:d,selfUid:own,now,getConfig:()=>cfg,fetchIncoming,
    canSendDm:({uid})=>({allowed:uid!=='48',reason:uid==='48'?'policy-denied':'trusted-dm'}),
    generateReply:async()=>{models++;return {action:'reply',messages:['收到']}},
    send:async req=>{sent.push(req.uid);return {ok:true,receiptId:'fixture-'+sent.length}},
    onScanSettled:()=>{c.commit();q.commitCompleted(scope)},logger:{...quiet,info:msg=>logs.push(msg)}})
  const poll=bindPoll({dmAutoreply:engine,dmDetailQueue:q,accountBinding,trustedLifeAccountTag:()=>scope.tag})
  scheduler=createInteractionScheduler({dataDir:d,getAccountTag:()=>scope.tag,getAccountGeneration:()=>scope.generation,
    now,getConfig:()=>cfg,readBudget:budget,comments:{poll:async()=>({ok:true})},
    dm:{poll,needsBootstrap:()=>engine.needsBootstrap(),status:()=>engine.status(),
      hasFullDiscoveryGap:()=>q.hasFullDiscoveryGap(scope),hasDiscoverySnapshot:()=>Boolean(q.getSnapshot(scope)),
      hasIncrementalDiscoverySnapshot:()=>q.getSnapshot(scope)?.incremental===true,
      hasHostIncrementalSnapshot:()=>q.getSnapshot(scope)?.incremental===true,hasIncrementalCursor:()=>Boolean(q.readDiscoveryCursor(scope)),
      readIncremental:bindIncremental({...data,readNewSessions,Date:{now}})},
    notificationSource:({tag,generation})=>({accountTag:tag,generation,dm:{mode:'push',snapshot:{followUnread:2,unfollowUnread:0,dustbinUnread:0}},social:{mode:'push'},acknowledge(){return true}}),
    logger:quiet})
 }
 const waitIdle=async()=>{for(let i=0;i<200&&scheduler.status().working;i++)await new Promise(r=>setTimeout(r,5));assert.equal(scheduler.status().working,false)}
 const add=(uid,key,ts=clock)=>remote.set(uid,[{fromMe:false,key,ts:ts>=1e11?Math.floor(ts/1000):ts,text:'真实来信',kind:1}])
 try{
  add('43','baseline');wire=[row(43,clock)];listMore=1
  setup();scheduler.start();await waitIdle()
  assert.deepEqual(reads,['43']);assert.equal(await engine.needsBootstrap(),true);assert.equal(models,0)
  assert.equal(q.hasFullDiscoveryGap(scope),true);assert.equal(q.readDiscoveryCursor(scope),null)
  assert.equal(scheduler.status().checks.dmDetails.lastResult,'partial')
  assert.equal(scheduler.status().sentinels.private.pending,true)
  assert.equal(scheduler.status().sentinels.private.bootstrapped,false)
  await scheduler.tick();assert.equal(lists,1,'no bypass of original list floor')
  // A valid full response completes the baseline; no old message is replayed.
  clock+=61*60_000;wire=[row(43,stamp)];listMore=0
  await scheduler.tick();assert.equal(await engine.needsBootstrap(),false)
  assert.equal(q.hasFullDiscoveryGap(scope),false);const baselineCursor=q.readDiscoveryCursor(scope)
  assert.equal(baselineCursor,stamp*1000);assert.equal(models,0)
  // A known contact has a durable earlier boundary; a genuinely newer
  // inbound turn may pass the strict historical-replay fence.
  clock+=61*60_000;c.observed({uid:'47',lastTs:Math.floor(clock/1000)-2,unread:0});c.commit()
  add('47','fresh');add('48','denied',clock-1000);wire=[row(47,clock),row(48,clock-1000),row(0),row(43,stamp)]
  await scheduler.tick();assert.deepEqual(sent,['47']);assert.equal(models,1)
  assert.equal(q.hasFullDiscoveryGap(scope),true);assert.equal(q.readDiscoveryCursor(scope),baselineCursor)
  assert.equal(scheduler.status().checks.dmDetails.lastResult,'partial')
  assert.equal(scheduler.status().checks.dmDetails.lastDetails.listIncomplete,true)
  assert.equal(deltaReads,0)
  const freshAt=clock
  for(let i=0;i<2;i++){clock+=10*60_000+1;await scheduler.tick()}
  assert.ok(reads.includes('48'),'a valid but not authorized contact is read through the original policy')
  assert.deepEqual(sent,['47']);assert.equal(models,1)
  assert.ok(reads.every(uid=>['43','47','48'].includes(uid)))
  // When the full snapshot has drained but its list floor is still active,
  // a genuine unknown-contact hint may identify a valid new correspondent.
  assert.equal(q.getSnapshot(scope),null)
  clock=Math.max(clock,budget.status().dmListNextAt)+1
  wire=[row(0)];const beforeRetry=lists;await scheduler.tick();assert.equal(lists,beforeRetry+1,'due full reconciliation takes priority');assert.equal(q.getSnapshot(scope),null)
  c.observed({uid:'49',lastTs:Math.floor(clock/1000)-2,unread:0});c.commit()
  add('49','delta-fresh');deltaWire=[{...row(49,clock),session_type:1,last_msg:{sender_uid:49,receiver_id:999,timestamp:Math.floor(clock/1000)}}]
  assert.ok(budget.status().dmListNextAt>clock)
  assert.equal(scheduler.recordVerifiedDmHint(scope),true)
  await scheduler.tick()
  assert.equal(deltaReads,1);assert.ok(q.hasPending('49'))
  assert.equal(q.readDiscoveryCursor(scope),baselineCursor)
  assert.equal(scheduler.status().checks.dmDelta.lastDetails.incrementalComplete,false)
  assert.equal(scheduler.status().checks.dmDetails.fullDiscoveryGap,true)
  assert.equal(scheduler.status().sentinels.private.pending,true)
  // Durable identified contact survives restart; not a complete baseline.
  await scheduler.closeAndWait();setup();assert.equal(q.hasFullDiscoveryGap(scope),true)
  scheduler.start();await waitIdle()
  assert.equal(q.readDiscoveryCursor(scope),baselineCursor)
  clock+=5_000;await scheduler.tick()
  assert.deepEqual(sent,['47','49'])
  assert.equal(q.hasFullDiscoveryGap(scope),true)
  assert.ok(logs.some(msg=>msg.includes('私信扫描结果')&&msg.includes('"incrementalDiscovery":true')&&msg.includes('"listIncomplete":true')),'delta detail log must not suggest full coverage')
  clock+=61*60_000;wire=[customer(freshAt+1000),row(47,freshAt),row(48,freshAt-1000),row(43,stamp)]
  const listCount=lists
  await scheduler.tick()
  for(let i=0;i<3&&q.hasFullDiscoveryGap(scope);i++){clock+=10*60_000+1;await scheduler.tick()}
  assert.equal(q.hasFullDiscoveryGap(scope),false)
  assert.equal(lists,listCount+1,'one complete list and bounded detail drain, not repeated list requests')
  assert.ok(q.readDiscoveryCursor(scope)>baselineCursor);assert.equal(models,2);assert.deepEqual(sent,['47','49'])
  assert.equal(scheduler.status().sentinels.private.pending,false)
  assert.ok(logs.some(x=>x.includes('私信会话列表部分覆盖')))
  assert.ok(logs.some(x=>x.includes('已识别非联系人客服会话：1 行')))
  assert.doesNotMatch(logs.join('\n'),/PRIVATE_SYSTEM_BODY/)
  assert.doesNotMatch(logs.filter(x=>x.includes('私信会话列表部分覆盖')).join('\n'),/PRIVATE_BODY|PRIVATE_COOKIE/)
 }finally{await scheduler?.closeAndWait()}
})


test('only explicit integer has_more=0 certifies full list coverage; valid rows still flow without extra requests',async t=>{
 let data,requests=0,coverage,success=0,cursor=0
 endpoint(t,()=>{requests++;return data})
 const options={readBudget:{acquire(){},noteSuccess(){success++}},onSessionCursor(ts){cursor=ts},onListCoverage:c=>coverage=c}
 for(const more of [1,false,'0',null,undefined]){
  data={session_list:[row(43)],...(more===undefined?{}:{has_more:more})}
  assert.deepEqual((await listSessions(credential,options)).map(r=>r.uid),[43])
  assert.equal(coverage.complete,false);assert.equal(coverage.rejectedRows,0)
  assert.match(coverage.diagnostic,/分页/);assert.equal(success,0);assert.equal(cursor,0)
 }
 data={session_list:[row(43)],has_more:0}
 await listSessions(credential,options)
 assert.equal(coverage.complete,true);assert.equal(success,1);assert.equal(cursor,stamp*1000)
 assert.equal(requests,6)
})

test('older complete list cannot overwrite durable pending metadata from an earlier full list',async t=>{
 const d=root(t),q=createDmDetailQueue({dataDir:d})
 const fresh={uid:'43',lastTs:Math.floor(stamp/1000),unread:2}
 const old={uid:'43',lastTs:fresh.lastTs-1,unread:1}
 const initial=q.setSnapshot(scope,1,[fresh])
 q.select(initial.sessions,1,{scope})
 const stale=q.setSnapshot(scope,2,[old])
 assert.equal(stale.sessions[0].lastTs,fresh.lastTs)
 assert.equal(stale.sessions[0].unread,2)
 q.beginCompletionBatch(scope)
 const seen=[]
 await collectDmInbox({sessions:stale.sessions,ownUid:own,detailQueue:q,discoveryScope:scope,stageQueueCompletion:true,
  readConversation:async()=>[
   {key:'one',fromMe:false,ts:fresh.lastTs-1,text:'a',kind:1},
   {key:'two',fromMe:false,ts:fresh.lastTs,text:'b',kind:1}],
  onRead:s=>seen.push(s.lastTs),logger:quiet})
 q.commitCompleted(scope)
 assert.deepEqual(seen,[fresh.lastTs]);assert.equal(q.hasPending('43'),false)
})

test('restarted queue preserves newer metadata but never imports it into another generation or excluded row',t=>{
 const d=root(t),q=createDmDetailQueue({dataDir:d})
 const fresh={uid:'43',lastTs:10,unread:2},old={uid:'43',lastTs:9,unread:1}
 q.select(q.setSnapshot(scope,1,[fresh]).sessions,1,{scope})
 const reopened=createDmDetailQueue({dataDir:d})
 assert.equal(reopened.setSnapshot(scope,2,[old]).sessions[0].lastTs,10)
 assert.equal(reopened.setSnapshot(scope,3,[old],{incomplete:true,excludedUids:['43']}).sessions.length,0)
 assert.equal(reopened.setSnapshot({...scope,generation:2},4,[old]).sessions[0].lastTs,9)
})


test('historical detail adapter uses the original read lane and an exclusive numeric sequence boundary',async t=>{
 const original=globalThis.fetch;let requests=[],success=0
 const message=n=>({msg_seqno:n,msg_type:1,sender_uid:43,timestamp:Math.floor(stamp/1000),content:'{"content":"fixture"}'})
 let data={messages:[message(12),message(11)],has_more:1}
 globalThis.fetch=async url=>{requests.push(new URL(url));return {status:200,json:async()=>({code:0,data})}}
 t.after(()=>globalThis.fetch=original)
 const options={readBudget:{acquire(kind){assert.equal(kind,'dm-messages')},noteSuccess(kind){assert.equal(kind,'dm-messages');success++}},isCurrent:()=>true}
 const first=await fetchMsgsPage(credential,43,50,options)
 assert.deepEqual(first.messages.map(m=>m.key),['seq:11','seq:12'])
 assert.deepEqual([first.complete,first.nextEndSeqno,first.oldestSeqno,first.newestSeqno],[false,11,11,12])
 assert.equal(requests[0].searchParams.has('end_seqno'),false)
 data={messages:[message(10),message(9)],has_more:0}
 const last=await fetchMsgsPage(credential,43,50,{...options,endSeqno:first.nextEndSeqno})
 assert.equal(requests[1].searchParams.get('end_seqno'),'11')
 assert.deepEqual(last.messages.map(m=>m.key),['seq:9','seq:10'])
 assert.equal(last.complete,true);assert.equal(last.nextEndSeqno,null)
 assert.equal(success,2)
 // Legacy callers retain their array shape and do not require pagination metadata.
 data={messages:[message(10)]}
 assert.deepEqual((await fetchMsgs(credential,43,50,options)).map(m=>m.key),['seq:10'])
 assert.equal(success,3)
})

test('historical page rejects missing terminal evidence, unsafe sequence, non-progress and wrong wire order',async t=>{
 const original=globalThis.fetch;let requests=0,success=0
 const m=n=>({msg_seqno:n,msg_type:1,sender_uid:43,timestamp:Math.floor(stamp/1000),content:'{}'})
 let data
 globalThis.fetch=async()=>{requests++;return {status:200,json:async()=>({code:0,data})}}
 t.after(()=>globalThis.fetch=original)
 const options={readBudget:{acquire(){},noteSuccess(){success++}},endSeqno:11}
 for(const fake of [{messages:[m(10)]},{messages:[m(10)],has_more:false},{messages:[],has_more:1},
  {messages:[m(11)],has_more:1},{messages:[m(9),m(10)],has_more:1},
  {messages:[m(Number.MAX_SAFE_INTEGER+1)],has_more:0},{messages:[{...m(10),msg_seqno:undefined,msg_key:10}],has_more:0}]){
  data=fake
  await assert.rejects(fetchMsgsPage(credential,43,50,options),e=>e.code==='dm-detail-invalid-window')
  assert.equal(success,0)
 }
 await assert.rejects(fetchMsgsPage(credential,43,50,{...options,endSeqno:'11'}),/游标无效/)
 assert.equal(requests,7)
 data={messages:[],has_more:0}
 assert.deepEqual(await fetchMsgsPage(credential,43,50,options),{messages:[],complete:true,nextEndSeqno:null,oldestSeqno:null,newestSeqno:null})
 assert.equal(success,1)
})

test('production detail gap resumes older pages through the same FIFO after settlement and restart, without admitting historical content',async t=>{
 const d=root(t),base=Math.floor(stamp/1000)-150
 const session={uid:43,lastTs:base+150,unread:0}
 let q,c,current=true,requests=[],conversations=[],logs=[],wire
 const msg=n=>({msg_seqno:n,msg_type:1,sender_uid:43,timestamp:base+n,content:JSON.stringify({content:n<=100?'PRIVATE_OLD_BODY':'new-head-'+n})})
 const page=(hi,lo,more)=>({messages:Array.from({length:hi-lo+1},(_,i)=>msg(hi-i)),has_more:more})
 wire=new Map([[null,page(150,101,1)],[101,page(100,51,1)],[51,page(50,1,1)],[1,{messages:[],has_more:0}]])
 const prior=globalThis.fetch
 globalThis.fetch=async url=>{
  const u=new URL(url);assert.match(u.pathname,/fetch_session_msgs/)
  const end=u.searchParams.has('end_seqno')?Number(u.searchParams.get('end_seqno')):null
  requests.push(end);assert.ok(wire.has(end),'unexpected historical cursor')
  return {status:200,json:async()=>({code:0,data:wire.get(end)})}
 }
 t.after(()=>{globalThis.fetch=prior})
 const budget={acquire(kind){assert.equal(kind,'dm-messages')},noteSuccess(){},status:()=>({})}
 const accountBinding={generation:()=>scope.generation,enterPlatformOperation:()=>()=>{},assertReady(){}}
 function load(){
  q=createDmDetailQueue({dataDir:d});c=createDmPollCursor({dataDir:d})
  return bindRead({dmPollCursor:c,dmDetailQueue:q,accountRuntimeDir:d,stateDir:d,automaticSession:{current:()=>current},accountBinding,dmCred:()=>credential,
   trustedLifeAccountTag:()=>scope.tag,dmList:async()=>assert.fail('must reuse original snapshot'),biliReadBudget:budget,
   captureDmReadCurrent:()=>()=>current,dmConfig:()=>({whitelist:new Set(['43'])}),collectDmInbox,cfg:{dmDetailSpacingMs:1},
   readDmDetail:async(_cred,uid)=>fetchMsgs(credential,uid,50,{readBudget:budget,isCurrent:()=>current}),
   dmFetchPage:fetchMsgsPage,unifiedOwnerDmCutover:()=>0,log:m=>logs.push(m)})
 }
 let read=load()
 c.observed({uid:'43',lastTs:base,unread:0});c.commit()
 q.setSnapshot(scope,1,[session])
 const run=()=>read({discoveryRevision:1,onConversation:(uid,rows)=>conversations.push([uid,rows])})
 const settle=()=>{c.commit();q.commitCompleted(scope)}
 const first=await run();assert.equal(first.length,50);assert.deepEqual(requests,[null])
 // No cursor before the receive ledger and its original settlement have completed.
 read=load();assert.equal(q.status().historyPending,0)
 await run();settle();assert.equal(q.status().historyPending,1)
 assert.equal(c.coverageBoundary(session),base);assert.equal(q.hasPending('43'),true)
 read=load()
 const before=conversations.length
 assert.deepEqual(await run(),[]);settle()
 assert.deepEqual(requests,[null,null,101]);assert.equal(conversations.length,before)
 read=load();assert.deepEqual(await run(),[]);settle()
 assert.deepEqual(requests,[null,null,101,51]);assert.equal(q.status().historyPending,1)
 read=load();assert.deepEqual(await run(),[]);settle()
 assert.deepEqual(requests,[null,null,101,51,1]);assert.equal(q.status().historyTerminalObserved,1)
 assert.equal(q.status().windowGaps,1);assert.equal(q.hasPending('43'),true);assert.equal(c.coverageBoundary(session),base)
 assert.equal(conversations.length,before);assert.doesNotMatch(readFileSync(join(d,'dm-detail-queue.json'),'utf8'),/PRIVATE_OLD_BODY|new-head-/)
 // The completed inspection is not repeatedly paged; ordinary live reads remain possible.
 read=load();await run();settle();assert.deepEqual(requests,[null,null,101,51,1,null]);assert.equal(q.status().historyTerminalObserved,1)
 assert.doesNotMatch(logs.join('\n'),/PRIVATE_OLD_BODY|new-head-/)
})

test('historical coverage-only adapter never projects old body, URL or card into memory or inbox data',async t=>{
 const prior=globalThis.fetch
 globalThis.fetch=async()=>({status:200,json:async()=>({code:0,data:{messages:[
  {msg_seqno:9,msg_type:7,sender_uid:43,timestamp:100,content:'{"title":"PRIVATE_OLD_BODY","url":"https://b23.tv/private"}'}
 ],has_more:0}})})
 t.after(()=>{globalThis.fetch=prior})
 const result=await fetchMsgsPage(credential,43,50,{endSeqno:10,coverageOnly:true})
 assert.deepEqual(result.messages,[{key:'seq:9',ts:100,fromMe:false}])
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE_OLD_BODY|b23.tv|text|imageUrl/)
})

const inspectedFixture=(t,{boundaryDelta=150}={})=>{
 const d=root(t),base=Math.floor(stamp/1000)-boundaryDelta,session={uid:43,lastTs:Math.floor(stamp/1000),unread:0}
 let q=createDmDetailQueue({dataDir:d}),currentScope=scope,boundary=base,headCalls=0,pageCalls=[],onReads=0,conversations=0,remaining
 const head=()=>Array.from({length:50},(_,i)=>({key:'seq:'+(101+i),ts:session.lastTs-49+i,fromMe:false,text:'LIVE_HEAD',kind:1}))
 const request=async(_uid,end)=>{pageCalls.push(end);return {messages:[{key:'seq:'+(end-1),ts:base,fromMe:false,text:'OLD_NEVER_DELIVER'}],complete:false,nextEndSeqno:end-1,oldestSeqno:end-1,newestSeqno:end-1}}
 let readPage=request
 q.setSnapshot(scope,1,[session])
 const run=async({commit=true}={})=>{
  q.beginCompletionBatch(currentScope)
  const result=await collectDmInbox({sessions:q.getSnapshot(currentScope)?.sessions||[],ownUid:own,detailQueue:q,discoveryScope:currentScope,
    stageQueueCompletion:true,coverageBoundary:()=>boundary,readConversation:async()=>{headCalls++;return head()},readHistoryPage:readPage,
    onRead:()=>{onReads++},onConversation:()=>{conversations++},onScanProgress:p=>remaining=p.remaining,logger:quiet})
  if(commit)q.commitCompleted(currentScope)
  return result
 }
 return {d,session,base,head,request,run,setPage:fn=>readPage=fn,scope:()=>currentScope,queue:()=>q,
  reopen:()=>{q=createDmDetailQueue({dataDir:d})},changeScope:value=>{currentScope=value},setBoundary:value=>{boundary=value},
  stats:()=>({headCalls,pageCalls:[...pageCalls],onReads,conversations,remaining})}
}

test('history boundary observation is not inbox completion, old content or a new decision',async t=>{
 const f=inspectedFixture(t)
 assert.equal((await f.run()).length,50)
 assert.equal(f.queue().status().historyPending,1)
 assert.deepEqual(await f.run(),[])
 assert.equal(f.queue().status().historyBoundaryObserved,1)
 assert.equal(f.queue().status().historyPending,0)
 assert.equal(f.queue().status().windowGaps,1)
 assert.deepEqual(f.stats(),{headCalls:1,pageCalls:[101],onReads:0,conversations:1,remaining:1})
 f.reopen();await f.run()
 assert.deepEqual(f.stats().pageCalls,[101]);assert.equal(f.queue().status().historyBoundaryObserved,1)
 assert.doesNotMatch(readFileSync(join(f.d,'dm-detail-queue.json'),'utf8'),/LIVE_HEAD|OLD_NEVER_DELIVER/)
})

test('malformed page does not advance; original live head is retried then same historical cursor resumes',async t=>{
 const f=inspectedFixture(t);await f.run()
 let bad=0
 f.setPage(async(_uid,end)=>{bad++;return {messages:[{key:'seq:'+end,ts:f.base,fromMe:false}],complete:false,oldestSeqno:end,newestSeqno:end,nextEndSeqno:end}})
 assert.deepEqual(await f.run(),[]);assert.equal(bad,1)
 assert.equal(f.queue().status().invalidWindows,1)
 assert.equal(f.queue().status().historyPending,1)
 f.reopen();f.setPage(f.request)
 assert.equal((await f.run()).length,50,'ordinary recent head is rechecked after invalid page')
 assert.equal(f.queue().status().invalidWindows,0)
 assert.deepEqual(await f.run(),[]);assert.deepEqual(f.stats().pageCalls,[101])
 assert.equal(f.queue().status().historyBoundaryObserved,1)
})

test('history page settlement races with new exact notification, preserving new head and forgetting the old checkpoint',async t=>{
 const f=inspectedFixture(t);await f.run()
 f.setPage(async(uid,end)=>{
  const result=await f.request(uid,end)
  f.queue().mergeContactHint(scope,43)
  return result
 })
 assert.deepEqual(await f.run(),[])
 assert.equal(f.queue().status().historyBoundaryObserved,0)
 assert.equal(f.queue().status().historyPending,0)
 f.reopen();f.setPage(f.request);assert.equal((await f.run()).length,50)
 assert.equal(f.stats().headCalls,2);assert.deepEqual(f.stats().pageCalls,[101])
 assert.equal(f.queue().status().historyPending,1)
 // A same-account new generation cannot reuse older scoped history or its metadata.
 const next={...scope,generation:scope.generation+1}
 f.changeScope(next);assert.equal(f.queue().getSnapshot(next),null)
 f.queue().setSnapshot(next,2,[f.session])
 assert.equal((await f.run()).length,50);assert.deepEqual(f.stats().pageCalls,[101])
})

test('history page crash before original settlement replays the same read, never an incoming turn',async t=>{
 const f=inspectedFixture(t);await f.run()
 assert.deepEqual(await f.run({commit:false}),[])
 assert.equal(f.queue().status().historyBoundaryObserved,0)
 f.reopen()
 assert.deepEqual(await f.run(),[])
 assert.deepEqual(f.stats().pageCalls,[101,101])
 assert.equal(f.queue().status().historyBoundaryObserved,1)
 assert.equal(f.stats().onReads,0)
})

test('no trusted earlier boundary means baseline window, not historical paging',async t=>{
 const f=inspectedFixture(t);f.setBoundary(0)
 assert.deepEqual(await f.run(),[])
 assert.equal(f.stats().onReads,1)
 assert.deepEqual(f.stats().pageCalls,[])
 assert.equal(f.queue().status().historyPending,0)
 assert.equal(f.queue().hasPending('43'),false)
})

test('shared read budget deferral leaves the exact historical checkpoint untouched',async t=>{
 const {BiliReadDeferredError}=await import('../lib/bili-read-budget.mjs')
 const f=inspectedFixture(t);await f.run()
 const saved=readFileSync(join(f.d,'dm-detail-queue.json'),'utf8')
 f.setPage(async()=>{throw new BiliReadDeferredError('rate-limit',stamp+60_000)})
 await assert.rejects(f.run(),e=>e.name==='BiliReadDeferredError')
 assert.equal(readFileSync(join(f.d,'dm-detail-queue.json'),'utf8'),saved)
 f.reopen();f.setPage(f.request);assert.deepEqual(await f.run(),[])
 assert.deepEqual(f.stats().pageCalls,[101]);assert.equal(f.queue().status().historyBoundaryObserved,1)
})

test('real private reply engine receives only the ordinary head, not historical inspection turns',async t=>{
 const d=root(t),base=Math.floor(stamp/1000)-150,q=createDmDetailQueue({dataDir:d}),cursor=createDmPollCursor({dataDir:d})
 let head=[{key:'seq:1',ts:base,fromMe:false,text:'BASELINE',kind:1}],revision=1,models=0,incoming=[],sends=0,older=0
 let session={uid:43,lastTs:base,unread:0}
 q.setSnapshot(scope,revision,[session])
 const config={enabled:true,whitelist:['43'],whitelistCooldownSeconds:0,dmStrangerOnce:false,dmActivePollEnabled:false}
 const fetchIncoming=async options=>{
  q.beginCompletionBatch(scope)
  const snapshot=q.getSnapshot(scope)
  return collectDmInbox({sessions:snapshot.sessions,ownUid:own,detailQueue:q,discoveryScope:scope,stageQueueCompletion:true,
   coverageBoundary:cursor.coverageBoundary,onRead:cursor.observed,readConversation:async()=>head,
   ...(!options.initializing?{readHistoryPage:async(_uid,end)=>{older++;assert.equal(end,101);return {messages:[{key:'seq:100',ts:base+100,fromMe:false,text:'OLD_STOP_OR_SHARE_NEVER_REPLAY'}],oldestSeqno:100,newestSeqno:100,complete:true,nextEndSeqno:null}}}:{}),
   onConversation:options.onConversation,onScanProgress:p=>options.onScanProgress?.({...p,discoveryRevision:revision,snapshotVersion:snapshot.version}),logger:quiet})
 }
 const engine=createDmAutoReply({dataDir:d,fetchIncoming,selfUid:own,now:()=>stamp,getConfig:()=>config,
  canSendDm:()=>({allowed:true}),getInboundFreshnessBoundary:uid=>({known:true,timestampMs:cursor.coverageBoundary({uid})*1000}),
  onIncoming:async row=>{incoming.push(row.messageId);return {ok:true}},
  generateReply:async()=>{models++;return {action:'skip',reason:'fixture'}},
  send:async()=>{sends++;return {ok:true,receiptId:'unexpected'}},
  onScanSettled:()=>{cursor.commit();q.commitCompleted(scope)},logger:quiet})
 assert.equal((await engine.poll({discoveryRevision:revision})).initialized,true)
 assert.equal(models,0);assert.equal(cursor.coverageBoundary(session),base)
 head=Array.from({length:50},(_,i)=>({key:'seq:'+(101+i),ts:base+101+i,fromMe:false,text:'NEW_HEAD',kind:1}))
 session={uid:43,lastTs:base+150,unread:0};q.setSnapshot(scope,++revision,[session])
 const first=await engine.poll({discoveryRevision:revision})
 assert.equal(first.ok,true);assert.equal(first.scanRemaining,1);assert.equal(q.status().historyPending,1)
 assert.ok(incoming.length>0,'normal new head still enters the real receive engine')
 assert.ok(models>0,'normal head still reaches Life decision')
 const before={incoming:[...incoming],models,sends}
 const inspected=await engine.poll({discoveryRevision:revision})
 assert.equal(inspected.ok,true);assert.equal(inspected.freshIncomingContacts,0)
 assert.equal(inspected.scanRemaining,1);assert.equal(older,1)
 assert.deepEqual({incoming,models,sends},before)
 assert.equal(cursor.coverageBoundary(session),base);assert.equal(q.status().historyTerminalObserved,1)
 assert.doesNotMatch(readFileSync(join(d,'dm-detail-queue.json'),'utf8'),/OLD_STOP_OR_SHARE_NEVER_REPLAY/)
})

test('scope revocation after historical HTTP response rejects coverage before success or body projection',async t=>{
 const prior=globalThis.fetch
 let current=true,success=0,requests=0
 globalThis.fetch=async()=>{requests++;return {status:200,json:async()=>{current=false;return {code:0,data:{messages:[{msg_seqno:9,msg_type:1,sender_uid:43,timestamp:100,content:'PRIVATE_REVOKED'}],has_more:0}}}}}
 t.after(()=>{globalThis.fetch=prior})
 await assert.rejects(fetchMsgsPage(credential,43,50,{endSeqno:10,coverageOnly:true,isCurrent:()=>current,readBudget:{acquire(){},noteSuccess(){success++}}}),/session-or-account-not-current/)
 assert.equal(requests,1);assert.equal(success,0)
})

test('new delta after a staged historical page cannot commit obsolete progress',async t=>{
 const f=inspectedFixture(t);await f.run()
 assert.deepEqual(await f.run({commit:false}),[])
 f.queue().mergeIncremental(scope,[{...f.session,lastTs:f.session.lastTs+1,unread:1}])
 f.queue().commitCompleted(scope)
 assert.equal(f.queue().status().historyBoundaryObserved,0)
 assert.equal(f.queue().status().historyPending,0)
 f.reopen();assert.equal((await f.run()).length,50)
 assert.deepEqual(f.stats().pageCalls,[101])
})

test('v1 rollback retaining opaque history under a later exact contact hint cannot resume its old cursor',async t=>{
 const f=inspectedFixture(t);await f.run()
 const path=join(f.d,'dm-detail-queue.json'),db=JSON.parse(readFileSync(path,'utf8'))
 // Prior v1 code spreads the existing row and replaces hint without knowing history.
 db.rows[0].hint={...scope,observedAt:stamp+1}
 writeFileSync(path,JSON.stringify(db)+'\n')
 f.reopen()
 assert.equal((await f.run()).length,50,'new hint forces the ordinary head before older history')
 assert.deepEqual(f.stats().pageCalls,[])
 assert.equal(f.queue().status().historyPending,1)
})

function pagedListFixture(t){
 const d=root(t),start=Date.now(),minute=60000
 let clock=start,activeScope=scope,current=true,q,c,read,readDelta,wire,deltaWire=[],requests=[],deltaRequests=[],details=[],logs=[],progress
 const now=()=>clock,budget=createBiliReadBudget({dataDir:d,now,logger:quiet})
 const first=[row(43,start-1000,0),row(44,start-2000,0)]
 const second=[first[1],row(45,start-3000,0)]
 const third=[second[1],row(46,start-4000,0),row(47,start-5000,0)]
 const pages=new Map([[null,{session_list:first,has_more:1}],[first[1].session_ts+1,{session_list:second,has_more:1}],[second[1].session_ts+1,{session_list:third,has_more:0}]])
 const previousFetch=globalThis.fetch
 globalThis.fetch=async raw=>{
  const url=new URL(raw)
  if(url.pathname.endsWith('/new_sessions')){deltaRequests.push(Number(url.searchParams.get('begin_ts')));return {status:200,json:async()=>({code:0,data:{session_list:deltaWire,has_more:0}})}}
  assert.match(url.pathname,/get_sessions$/)
  const end=url.searchParams.has('end_ts')?Number(url.searchParams.get('end_ts')):null
  requests.push(end);assert.ok(pages.has(end),'unexpected list boundary')
  const data=wire||pages.get(end)
  return {status:200,json:async()=>data instanceof Function?data():{code:0,data}}
 }
 t.after(()=>{globalThis.fetch=previousFetch})
 const accountBinding={generation:()=>activeScope.generation,enterPlatformOperation:()=>()=>{},assertReady(){}}
 function open(){
  q=createDmDetailQueue({dataDir:d,now});c=createDmPollCursor({dataDir:d,now})
  const deps={dmPollCursor:c,dmDetailQueue:q,accountRuntimeDir:d,stateDir:d,automaticSession:{current:()=>current},accountBinding,dmCred:()=>credential,
   trustedLifeAccountTag:()=>activeScope.tag,dmList:listSessions,biliReadBudget:budget,captureDmReadCurrent:()=>()=>current,
   dmConfig:()=>({whitelist:new Set(['43','44','45','46'])}),collectDmInbox,cfg:{dmDetailSpacingMs:1},Date:{now},
   readDmDetail:async(_cred,uid)=>{budget.acquire('dm-messages');details.push(String(uid));return [{key:'seq:1',ts:Math.floor(start/1000)-1,fromMe:false,text:'BASELINE_PRIVATE',kind:1}]},
   dmFetchPage:()=>assert.fail('list continuation must not use history page'),unifiedOwnerDmCutover:()=>0,log:m=>logs.push(m)}
  read=bindRead(deps);readDelta=bindIncremental({...deps,readNewSessions})
 }
 open()
 const scan=async({revision=7,initializing=true,commit=true}={})=>{
  let result=await read({discoveryRevision:revision,initializing,onScanProgress:p=>progress=p})
  if(commit){c.commit();q.commitCompleted(activeScope)}
  return result
 }
 return {d,first,second,third,pages,budget,scan,open,now,fetchIncoming:options=>read(options),settle:()=>{c.commit();q.commitCompleted(activeScope)},queue:()=>q,cursor:()=>c,progress:()=>progress,scope:()=>activeScope,
  requests,deltaRequests,readIncremental:()=>readDelta(),details,logs,advance:(minutes=10)=>{clock=Math.max(clock+minutes*minute+1,budget.status().dmListNextAt+1)},step:()=>{clock+=5_000},setDelta:rows=>{deltaWire=rows},
  setWire:value=>wire=value,setScope:value=>{activeScope=value;open()},setCurrent:value=>current=value}
}

test('production complete-list paging persists the exact overlapping boundary, respects list floor, resumes after restart, and settles only after tail details',async t=>{
 const f=pagedListFixture(t)
 assert.deepEqual(await f.scan({commit:false}),[])
 assert.deepEqual(f.requests,[null])
 // A failed/abandoned receive settlement must not persist list progression.
 f.open();assert.equal(f.queue().readFullListPage(scope),null)
 f.advance();await f.scan()
 assert.deepEqual(f.requests,[null,null]);assert.equal(f.queue().readFullListPage(scope).nextEndTs,f.first[1].session_ts+1)
 assert.equal(f.queue().readDiscoveryCursor(scope),null)
 f.open();await f.scan();assert.deepEqual(f.requests,[null,null],'cached details, not another list during its floor')
 f.advance();f.open();await f.scan({revision:8})
 assert.deepEqual(f.requests,[null,null,f.first[1].session_ts+1])
 assert.equal(f.queue().readFullListPage(scope).revision,7,'a new notification cannot be settled by the old head')
 assert.equal(f.queue().readFullListPage(scope).nextEndTs,f.second[1].session_ts+1)
 assert.equal(f.queue().hasFullDiscoveryGap(scope),true)
 f.advance();f.open();await f.scan({revision:8})
 assert.deepEqual(f.requests,[null,null,f.first[1].session_ts+1,f.second[1].session_ts+1])
 assert.equal(f.queue().readFullListPage(scope).terminal,true)
 assert.equal(f.progress().remaining,1);assert.equal(f.queue().finishFullDiscovery(scope,7,f.progress().snapshotVersion),false)
 // Reopening immediately after the terminal response must not start a new list.
 f.open();await f.scan({revision:8})
 assert.equal(f.requests.length,4)
 const p=f.progress(),snap=f.queue().getSnapshot(scope)
 assert.equal(p.discoveryRevision,7);assert.equal(p.listIncomplete,false)
 assert.equal(p.remaining,0);assert.equal(f.queue().finishFullDiscovery(scope,p.discoveryRevision,snap.version),true)
 assert.equal(f.queue().readDiscoveryCursor(scope),f.first[0].session_ts)
 assert.equal(f.queue().hasFullDiscoveryGap(scope),false)
 assert.deepEqual(new Set(f.details),new Set(['43','44','45','46','47']))
 assert.doesNotMatch(readFileSync(join(f.d,'dm-detail-queue.json'),'utf8'),/PRIVATE_BODY|BASELINE_PRIVATE/)
})


test('mixed customer-service rows preserve real overlapping contact pages and original durable settlement',async t=>{
 const f=pagedListFixture(t),firstBoundary=f.first[1].session_ts
 f.pages.set(null,{session_list:[customer(f.now()),...f.first],has_more:1})
 f.pages.set(firstBoundary+1,{session_list:[f.second[0],customer((firstBoundary-1000)/1000),f.second[1]],has_more:1})
 f.pages.set(f.second[1].session_ts+1,{session_list:[...f.third,customer(f.now()-6000)],has_more:0})
 await f.scan();assert.equal(f.queue().readFullListPage(scope).nextEndTs,firstBoundary+1)
 f.advance();f.open();await f.scan()
 assert.equal(f.queue().readFullListPage(scope).pages,2)
 f.advance();f.open();await f.scan()
 assert.equal(f.queue().readFullListPage(scope).terminal,true)
 f.open();await f.scan()
 for(let i=0;i<4&&f.progress().remaining;i++){f.step();await f.scan()}
 assert.equal(f.requests.length,3,'bounded details drain without another list request')
 const p=f.progress()
 assert.equal(p.remaining,0);assert.equal(p.listIncomplete,false)
 assert.equal(f.queue().finishFullDiscovery(scope,p.discoveryRevision,p.snapshotVersion),true)
 assert.equal(f.queue().readDiscoveryCursor(scope),f.first[0].session_ts)
 assert.equal(f.queue().hasFullDiscoveryGap(scope),false)
 assert.deepEqual(new Set(f.details),new Set(['43','44','45','46','47']))
 assert.doesNotMatch(readFileSync(join(f.d,'dm-detail-queue.json'),'utf8'),/PRIVATE_SYSTEM_BODY|"uid":"0"/)
})

test('recognized non-contact does not hide invalid page order or a missing real overlap',async t=>{
 const f=pagedListFixture(t)
 await f.scan();f.advance()
 f.setWire({session_list:[customer(f.now()),f.second[1]],has_more:0})
 await f.scan()
 assert.equal(f.queue().readFullListPage(scope),null)
 assert.equal(f.queue().hasFullDiscoveryGap(scope),true)
 assert.equal(f.queue().readDiscoveryCursor(scope),null)
})

test('continuation adapter cannot record adaptive success or full cursor from an isolated terminal page',async t=>{
 let data={session_list:[row(43),row(44,stamp-1000)],has_more:0},coverage,evidence,success=0,cursor=0
 endpoint(t,()=>data)
 const options={endTs:stamp*1000+1,onPageEvidence:p=>evidence=p,onListCoverage:c=>coverage=c,onSessionCursor:()=>cursor++,readBudget:{acquire(kind){assert.equal(kind,'dm-list')},noteSuccess(){success++}}}
 const rows=await listSessions(credential,options)
 assert.deepEqual(rows.map(r=>r.uid),[43,44])
 assert.equal(evidence.valid,true);assert.equal(evidence.hasMore,0);assert.equal(coverage.complete,false)
 assert.equal(success,0);assert.equal(cursor,0)
 assert.doesNotMatch(JSON.stringify(evidence),/PRIVATE_BODY|nickname|preview/)
 data={session_list:[row(44,stamp-1000),row(43)],has_more:1}
 await listSessions(credential,options);assert.equal(evidence.valid,false)
 data={session_list:[row(43),row(0)],has_more:0}
 assert.deepEqual((await listSessions(credential,options)).map(r=>r.uid),[43]);assert.equal(evidence.valid,false)
 await assert.rejects(listSessions(credential,{...options,endTs:String(stamp)}),/分页游标无效/)
 assert.equal(success,0)
})

test('non-progressing, missing-overlap, unordered and malformed pages retain full gap and prior cursor',async t=>{
 const variants=['repeated','missing-boundary','same-time-missing','unknown-upper','order','bad-uid','empty-terminal']
 for(const variant of variants)await t.test(variant,async st=>{
  const f=pagedListFixture(st)
  if(variant==='same-time-missing')f.pages.set(null,{session_list:[f.first[0],f.first[1],{...f.first[1],talker_id:48}],has_more:1})
  f.queue().commitDiscoveryCursor(scope,100)
  await f.scan();assert.equal(f.queue().readFullListPage(scope).pages,1)
  let invalid
  if(variant==='repeated')invalid={session_list:[f.first[1]],has_more:1}
  else if(variant==='missing-boundary')invalid={session_list:[f.second[1]],has_more:0}
  else if(variant==='same-time-missing')invalid={session_list:f.second,has_more:0}
  else if(variant==='unknown-upper')invalid={session_list:[{...f.first[1],talker_id:55,session_ts:f.first[1].session_ts+1},...f.second],has_more:0}
  else if(variant==='order')invalid={session_list:[...f.second].reverse(),has_more:0}
  else if(variant==='bad-uid')invalid={session_list:[f.first[1],row(0)],has_more:0}
  else invalid={session_list:null,has_more:0}
  f.advance();f.setWire(invalid);await f.scan()
  assert.equal(f.requests.at(-1),f.first[1].session_ts+1)
  assert.equal(f.queue().readFullListPage(scope),null)
  assert.equal(f.queue().readDiscoveryCursor(scope),100)
  assert.equal(f.queue().hasFullDiscoveryGap(scope),true);assert.equal(f.progress().listIncomplete,true)
  f.open();f.advance();f.setWire(null);await f.scan()
  assert.equal(f.requests.at(-1),null,'invalid chain starts a fresh head only at next admitted list slot')
  assert.equal(f.queue().readFullListPage(scope).pages,1)
 })
})

test('page overlap handles exact ties and the possible inclusive extra timestamp without dropping contacts',async t=>{
 const f=pagedListFixture(t),boundary=f.first[1].session_ts
 const upper={...f.first[0],session_ts:boundary+1}
 const tie={...f.first[1],talker_id:48}
 f.pages.set(null,{session_list:[upper,f.first[1],tie],has_more:1})
 f.pages.set(boundary+1,{session_list:[upper,f.first[1],tie,{...tie,talker_id:49},f.second[1]],has_more:1})
 await f.scan();f.advance();await f.scan()
 assert.equal(f.queue().readFullListPage(scope).pages,2)
 assert.equal(f.queue().readFullListPage(scope).nextEndTs,f.second[1].session_ts+1)
 assert.equal(f.queue().hasPending('48'),true);assert.equal(f.queue().hasPending('49'),true)
})

test('new account generation and uncommitted terminal response cannot reuse stale list progress',async t=>{
 const f=pagedListFixture(t);await f.scan()
 f.advance();await f.scan({commit:false})
 f.open();assert.equal(f.queue().readFullListPage(scope).pages,1)
 f.advance();await f.scan()
 assert.equal(f.queue().readFullListPage(scope).pages,2)
 f.advance();await f.scan({commit:false})
 f.open();assert.equal(f.queue().readFullListPage(scope).terminal,false)
 f.setScope({...scope,generation:2});assert.equal(f.queue().readFullListPage(f.scope()),null)
 f.advance();await f.scan();assert.equal(f.requests.at(-1),null)
 assert.equal(f.queue().readFullListPage(f.scope()).generation,2)
 assert.equal(f.queue().readDiscoveryCursor(f.scope()),null)
})

test('real scheduler and inbox continue full list across restart, preserve the old head revision and do not reply at baseline',async t=>{
 const f=pagedListFixture(t)
 let scheduler,engine,models=0,sends=0
 const cfg={enabled:true,masterEnabled:true,dmWatch:true,dmSentinelMinutes:10,dmReconciliationMinutes:60,dmActivePollEnabled:false,dmOwnerPollEnabled:false,whitelist:['43','44','45','46','47'],commentWatchReplies:false,commentAtEnabled:false}
 function setup(){
  const q=f.queue()
  engine=createDmAutoReply({dataDir:f.d,selfUid:own,now:f.now,getConfig:()=>cfg,fetchIncoming:f.fetchIncoming,
   canSendDm:()=>({allowed:true}),generateReply:async()=>{models++;return {action:'skip',reason:'fixture'}},send:async()=>{sends++;return {ok:true,receiptId:'unexpected'}},
   onScanSettled:f.settle,logger:quiet})
  const poll=bindPoll({dmAutoreply:engine,dmDetailQueue:q,accountBinding:{generation:()=>scope.generation},trustedLifeAccountTag:()=>scope.tag})
  scheduler=createInteractionScheduler({dataDir:f.d,getAccountTag:()=>scope.tag,getAccountGeneration:()=>scope.generation,now:f.now,getConfig:()=>cfg,readBudget:f.budget,
   comments:{poll:async()=>({ok:true})},dm:{poll,needsBootstrap:()=>engine.needsBootstrap(),status:()=>engine.status(),
    hasFullDiscoveryGap:()=>q.hasFullDiscoveryGap(scope),hasDiscoverySnapshot:()=>Boolean(q.getSnapshot(scope)),
    hasHostIncrementalSnapshot:()=>q.getSnapshot(scope)?.incremental===true,hasIncrementalDiscoverySnapshot:()=>q.getSnapshot(scope)?.incremental===true},
   notificationSource:({tag,generation})=>({accountTag:tag,generation,dm:{mode:'push',snapshot:{followUnread:1,unfollowUnread:0,dustbinUnread:0}},social:{mode:'push'},acknowledge(){return true}}),logger:quiet})
 }
 const wait=async()=>{for(let i=0;i<200&&scheduler.status().working;i++)await new Promise(r=>setTimeout(r,5));assert.equal(scheduler.status().working,false)}
 try{
  setup();scheduler.start();await wait()
  assert.deepEqual(f.requests,[null]);assert.equal(await engine.needsBootstrap(),true)
  const origin=f.queue().readFullListPage(scope).revision
  await scheduler.closeAndWait();f.open();setup();scheduler.start();await wait()
  assert.equal(f.requests.length,1)
  assert.equal(scheduler.recordVerifiedDmHint(scope),true)
  f.advance();await scheduler.tick()
  assert.equal(f.requests.at(-1),f.first[1].session_ts+1)
  assert.equal(f.queue().readFullListPage(scope).revision,origin)
  f.advance();await scheduler.tick()
  assert.equal(f.requests.at(-1),f.second[1].session_ts+1)
  assert.equal(f.queue().readFullListPage(scope).terminal,true)
  // Drain remaining terminal details under the existing floor (the real scheduler
  // needs its ordinary detail cadence; do not manufacture a second page).
  f.advance();await scheduler.tick()
  // A newer unknown notice may require a new head once the floor is due.
  assert.ok(f.requests.length<=4);assert.equal(models,0);assert.equal(sends,0)
  assert.equal(scheduler.status().sentinels.private.pending,true)
 }finally{await scheduler?.closeAndWait()}
})

test('an unresolved historical detail gap does not starve later list pages',async t=>{
 const f=pagedListFixture(t)
 f.pages.set(null,{session_list:[{...f.first[0],unread_count:2},f.first[1]],has_more:1})
 await f.scan()
 assert.equal(f.queue().hasPending('43'),true);assert.equal(f.queue().status().windowGaps,1)
 f.advance();await f.scan()
 assert.equal(f.requests.at(-1),f.first[1].session_ts+1)
 assert.equal(f.queue().readFullListPage(scope).pages,2)
 f.advance();await f.scan()
 assert.equal(f.requests.at(-1),f.second[1].session_ts+1)
 assert.equal(f.queue().readFullListPage(scope).terminal,true)
 assert.equal(f.queue().hasPending('43'),true)
 assert.equal(f.queue().finishFullDiscovery(scope,7,f.progress().snapshotVersion),false)
 assert.equal(f.queue().readDiscoveryCursor(scope),null)
})

test('list continuation -509 keeps the exact prior checkpoint and original protected floor',async t=>{
 const f=pagedListFixture(t);await f.scan();f.advance()
 const saved=JSON.parse(readFileSync(join(f.d,'dm-detail-queue.json'),'utf8')).fullDiscoveryGap.page
 f.setWire(()=>({code:-509,data:{}}));await assert.rejects(f.scan(),/code=-509/)
 assert.deepEqual(f.queue().readFullListPage(scope),saved)
 const status=f.budget.status();assert.ok(status.dmListRateLevel>0);assert.ok(status.dmListIntervalMinutes>=30)
 assert.equal(f.requests.length,2)
 await assert.rejects(f.scan(),/B站后台读取已暂停/)
 assert.equal(f.requests.length,2)
 f.open();f.advance();f.setWire(null);await f.scan()
 assert.equal(f.requests.at(-1),saved.nextEndTs)
 assert.equal(f.queue().readFullListPage(scope).pages,2)
})

test('list page scope is rejected after response and old v1 completion removes its opaque cursor',async t=>{
 const f=pagedListFixture(t);await f.scan();f.advance()
 const prior=f.queue().readFullListPage(scope)
 f.setWire(()=>{f.setCurrent(false);return {code:0,data:{session_list:f.second,has_more:1}}})
 await assert.rejects(f.scan(),/session-or-account-not-current/)
 assert.deepEqual(f.queue().readFullListPage(scope),prior)
 f.setCurrent(true)
 const path=join(f.d,'dm-detail-queue.json'),db=JSON.parse(readFileSync(path,'utf8'))
 // Previous v1 deletes the whole fullDiscoveryGap when its list completes.
 // A subsequent gap is a new object, not an independent stale page.
 delete db.fullDiscoveryGap;db.fullDiscoveryGap={tag:scope.tag}
 writeFileSync(path,JSON.stringify(db)+'\n')
 f.open();assert.equal(f.queue().readFullListPage(scope),null)
})

test('unknown push can identify a new contact under list floor while a verified partial page remains cached',async t=>{
 const f=pagedListFixture(t),q=f.queue(),cfg={enabled:true,masterEnabled:true,dmWatch:true,dmSentinelMinutes:10,dmReconciliationMinutes:60,dmActivePollEnabled:false,dmOwnerPollEnabled:false,whitelist:['43','44','45','46','47','48','49'],commentWatchReplies:false,commentAtEnabled:false}
 f.pages.set(null,{session_list:[f.first[0]],has_more:0})
 const engine=createDmAutoReply({dataDir:f.d,selfUid:own,now:f.now,getConfig:()=>cfg,fetchIncoming:f.fetchIncoming,
  canSendDm:()=>({allowed:true}),generateReply:async()=>assert.fail('fixture has no new trusted turn'),send:async()=>assert.fail('no send'),onScanSettled:f.settle,logger:quiet})
 const poll=bindPoll({dmAutoreply:engine,dmDetailQueue:q,accountBinding:{generation:()=>scope.generation},trustedLifeAccountTag:()=>scope.tag})
 const scheduler=createInteractionScheduler({dataDir:f.d,getAccountTag:()=>scope.tag,getAccountGeneration:()=>scope.generation,now:f.now,getConfig:()=>cfg,readBudget:f.budget,
  comments:{poll:async()=>({ok:true})},dm:{poll,needsBootstrap:()=>engine.needsBootstrap(),status:()=>engine.status(),
   hasFullDiscoveryGap:()=>q.hasFullDiscoveryGap(scope),hasFullListPage:()=>Boolean(q.readFullListPage(scope)),hasDiscoverySnapshot:()=>Boolean(q.getSnapshot(scope)),
   hasHostIncrementalSnapshot:()=>q.getSnapshot(scope)?.incremental===true,hasIncrementalDiscoverySnapshot:()=>q.getSnapshot(scope)?.incremental===true,
   hasIncrementalCursor:()=>Boolean(q.readDiscoveryCursor(scope)),latestContactHintAt:()=>q.latestContactHintAt(scope),readIncremental:f.readIncremental},
  notificationSource:({tag,generation})=>({accountTag:tag,generation,dm:{mode:'push',snapshot:{followUnread:1,unfollowUnread:0,dustbinUnread:0}},social:{mode:'push'},acknowledge(){return true}}),logger:quiet})
 const wait=async()=>{for(let i=0;i<200&&scheduler.status().working;i++)await new Promise(r=>setTimeout(r,5));assert.equal(scheduler.status().working,false)}
 try{
  scheduler.start();await wait()
  assert.equal(await engine.needsBootstrap(),false)
  assert.equal(q.readDiscoveryCursor(scope),f.first[0].session_ts)
  f.pages.set(null,{session_list:[f.first[0],{...f.first[0],talker_id:48,session_ts:f.first[0].session_ts-1},f.first[1]],has_more:1})
  f.advance(61);await scheduler.tick()
  assert.equal(f.requests.length,2)
  const page=q.readFullListPage(scope);assert.equal(page.pages,1);assert.equal(q.getSnapshot(scope).incremental,undefined);assert.ok(q.status().pending>0)
  const delta={...row(49,f.now()),session_type:1,last_msg:{sender_uid:49,receiver_id:Number(own),timestamp:Math.floor(f.now()/1000)}}
  f.setDelta([delta]);assert.equal(scheduler.recordVerifiedDmHint(scope),true)
  assert.ok(f.budget.status().dmListNextAt>f.now())
  await scheduler.tick()
  assert.deepEqual(f.deltaRequests,[f.first[0].session_ts])
  assert.equal(q.hasPending('49'),true)
  assert.deepEqual(q.readFullListPage(scope),page)
  assert.equal(q.readDiscoveryCursor(scope),f.first[0].session_ts)
  assert.equal(scheduler.status().sentinels.private.pending,true)
  f.step();await scheduler.tick()
  assert.deepEqual(f.deltaRequests,[f.first[0].session_ts],'same notification revision cannot spin on incrementals')
  assert.equal(f.requests.length,2)
 }finally{await scheduler.closeAndWait()}
})
