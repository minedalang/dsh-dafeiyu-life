import test from 'node:test'
import assert from 'node:assert/strict'
import fs,{mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {createMainSessionSource} from '../lib/main-session-source.mjs'
import {createMainSessionRecovery,MAIN_SESSION_RECOVERY_FILE} from '../lib/main-session-recovery.mjs'
import {createMainSessionExperienceConsumer} from '../lib/private-conversation-experiences.mjs'
import {allowedPath,createLifeMemoryBackup,restoreLifeMemoryBackup} from '../lib/data-backup.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {mainSessionExperienceEventId} from '../lib/life-general-experience.mjs'
const tag='0123456789abcdef',stamp=1780000000000
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'main-session-recovery-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const log=[],rows=[],listeners=new Set(),session={id:'main',seq:0,header:{id:'main',createdAt:stamp,isSeeded:false},inheritedEventCount:0,deriveMessages:async()=>rows}
 const agent={session,ctx:{on:(name,fn)=>{assert.equal(name,'session/event');listeners.add(fn);return ()=>listeners.delete(fn)}}}
 const p={id:'main',characterId:'test-role',allowed:true,pausedByMaster:false,revision:2,epoch:1,accountTag:tag}
 let source,readPage,confirmQueuedReceipts,discoverQueuedReceipts,requests=[]
 const send=(type,data,surfaceOp)=>{const e={type,data,seq:session.seq++,time:stamp+session.seq,surfaceOp};log.push(structuredClone(e));for(const fn of listeners)fn(session,e);return e}
 const begin=n=>send('turn/start',{turn:n})
 const user=(n,principal,text='观察夜空的星星 '+n)=>{const m={id:'u'+n,role:'user',source:{kind:'user',...(principal?{principal}:{})},content:[{type:'text',text}]};rows.push(m);return send('user/message',m,'append')}
 const end=n=>{send('step/start',{turn:n,step:0});const m={id:'a'+n,role:'assistant',source:{kind:'model'},content:[{type:'text',text:'我也喜欢观测星星 '+n}]};rows.push(m);send('assistant/message',{turn:n,step:0,message:m},'append');send('step/end',{turn:n,step:0});return send('turn/end',{turn:n,reason:{kind:'completed'}})}
 const turn=(n,principal)=>{begin(n);user(n,principal);end(n)}
 const defaultPage=async(req,signal)=>{requests.push(req);assert.equal(req.address.sessionId,'main');assert.ok(!signal.aborted);const start=Math.max(0,req.beforeSeq-3);return {cursor:req.throughSeq,hasMore:start>0,records:log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}}
 readPage=defaultPage
 const ledger=()=>{const raw=JSON.parse(readFileSync(join(root,MAIN_SESSION_RECOVERY_FILE),'utf8'));if(raw.scanStorage?.encoding==='gzip-json-v1'){const scan=JSON.parse(gunzipSync(Buffer.from(raw.scanStorage.data,'base64')).toString('utf8'));delete raw.scanStorage;raw.scan=scan}return raw}
 const restart=()=>{source?.stop();source=createMainSessionSource({getPolicy:()=>p,getAgent:()=>agent,recovery:createMainSessionRecovery({dataDir:root}),readHistoryPage:(...args)=>readPage(...args),confirmQueuedReceipts:input=>confirmQueuedReceipts?.(input)||[],discoverQueuedReceipts:input=>discoverQueuedReceipts?.(input)||[]});source.refresh();return source}
 const pause=()=>{p.allowed=false;p.pausedByMaster=true;source.refresh()}
 const resume=()=>{p.allowed=true;p.pausedByMaster=false;source.refresh()}
 const tick=(invokeModel=async()=>'{"experiences":[]}',remember=()=>assert.fail('unexpected write'),groupPendingTurns=false)=>createMainSessionExperienceConsumer({source,invokeModel,remember,groupPendingTurns,logger:{warn(){}}}).tick()
 return {root,log,rows,session,agent,p,send,turn,begin,user,end,requests,defaultPage,setReader:v=>{readPage=v},setConfirm:v=>{confirmQueuedReceipts=v},setDiscover:v=>{discoverQueuedReceipts=v},ledger,restart,pause,resume,tick,get source(){return source}}
}

test('baseline never sweeps pre-upgrade chat; pause and restart recover only verified new pages, with no history while off',async t=>{
 const f=fixture(t);f.turn(0);f.restart();assert.equal(f.ledger().floor,6);assert.equal((await f.tick()).skipped,'no-new-turn');assert.equal(f.requests.length,0)
 f.turn(1);assert.equal((await f.tick()).empty,true);assert.equal(f.ledger().floor,12)
 f.pause();f.turn(2);await f.source.recoverPending();assert.equal(f.requests.length,0)
 f.restart();await f.source.recoverPending();assert.equal(f.requests.length,0)
 f.resume();let calls=0;assert.equal((await f.tick(async prompt=>{calls++;assert.match(prompt,/星星 2/);assert.doesNotMatch(prompt,/星星 [01]/);return '{"experiences":[]}' })).empty,true)
 assert.equal(calls,1);assert.ok(f.requests.length>1);assert.ok(f.requests.every(r=>r.throughSeq===17));assert.equal(f.ledger().floor,18);assert.equal(f.ledger().turns.length,0)
 f.restart();assert.equal((await f.tick()).skipped,'no-new-turn');assert.doesNotMatch(JSON.stringify(f.ledger()),/星星|test-role|0123456789abcdef/);assert.equal(allowedPath(MAIN_SESSION_RECOVERY_FILE),false)
})
test('attempt persisted before model and survives shutdown/crash, with unknown result never reinterpreted',async t=>{
 const f=fixture(t);f.restart();f.turn(1);const b=f.source.nextPendingTurn();assert.equal(f.source.markPendingAttempt([b]),true);assert.equal(f.ledger().turns[0].state,'attempted');assert.equal(f.ledger().turns[0].sources.length,1)
 f.p.allowed=false;f.p.preserveRecovery=true;f.source.refresh();f.source.stop();f.p.allowed=true;delete f.p.preserveRecovery
 f.turn(2);f.restart();assert.equal((await f.tick(async prompt=>{assert.doesNotMatch(prompt,/星星 1/);assert.match(prompt,/星星 2/);return '{"experiences":[]}' })).empty,true);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().floor,12)
})
test('explicit write fence survives restart even with no surviving memory row; real-time same-source explicit writes stay permitted',async t=>{
 const f=fixture(t);f.restart();f.pause();f.begin(1);f.user(1);assert.equal(f.source.guardExplicitExperience({sessionId:'main',messageId:'u1'}),true);assert.equal(f.source.guardExplicitExperience({sessionId:'main',messageId:'u1'}),true);assert.equal(f.ledger().fences.length,1);f.end(1);f.turn(2)
 f.restart();f.resume();assert.equal((await f.tick(async prompt=>{assert.doesNotMatch(prompt,/星星 1/);assert.match(prompt,/星星 2/);return '{"experiences":[]}' })).empty,true);assert.equal(f.ledger().fences.length,0);assert.equal(f.ledger().uncertain,1)
})
test('gap or cursor mismatch stays unknown; no model call until real contiguous page returns',async t=>{
 const f=fixture(t);f.restart();f.pause();f.turn(1);f.resume();f.setReader(async req=>({...await f.defaultPage(req,new AbortController().signal),cursor:req.throughSeq-1}));assert.equal((await f.tick(()=>assert.fail('unknown history'))).skipped,'no-new-turn');assert.equal(f.source.status().historyRecovery,'history-gap');assert.equal(f.ledger().floor,0)
 f.setReader(f.defaultPage);assert.equal((await f.tick()).empty,true);assert.equal(f.ledger().floor,6)
})
test('source projection edit or removal blocks history from becoming memory; non-owner injected messages and replacement are excluded',async t=>{
 const f=fixture(t);f.restart();f.pause();f.turn(1);f.turn(2,'plugin');f.turn(3);const changed=f.rows.find(m=>m.id==='u1');changed.content=[{type:'text',text:'replaced'}];f.send('system/message',{message:{id:'sys'}},{op:'replace',startSeq:13,endSeq:13});f.resume()
 const r=await f.tick(()=>assert.fail('invalid turn'));assert.equal(r.reason,'source-unavailable');assert.equal((await f.tick(()=>assert.fail('non-owner or replaced'))).skipped,'no-new-turn');assert.equal(f.ledger().floor,19)
})
test('account generation change and changed Session header reset to a new baseline, never scan old scope',async t=>{
 const f=fixture(t);f.restart();f.pause();f.turn(1);f.p.epoch++;f.source.refresh();f.p.epoch++;f.resume();assert.equal((await f.tick(()=>assert.fail('ABA'))).skipped,'no-new-turn');assert.equal(f.ledger().floor,6);f.pause();f.turn(2);f.session.header.createdAt++;f.resume();assert.equal((await f.tick(()=>assert.fail('new header'))).skipped,'no-new-turn');assert.equal(f.ledger().floor,12);assert.equal(f.requests.length,0)
})
test('incomplete tail is held open until it completes, never invent an assistant reply',async t=>{
 const f=fixture(t);f.restart();f.pause();f.begin(1);f.user(1);f.resume();assert.equal((await f.tick(()=>assert.fail('incomplete'))).skipped,'no-new-turn');assert.equal(f.ledger().floor,0);f.end(1);assert.equal((await f.tick()).empty,true);assert.equal(f.ledger().floor,6)
})
test('pause during history page aborts and rejects late response, no model or cursor advance',async t=>{
 const f=fixture(t);f.restart();f.pause();f.turn(1);f.resume();let entered,release;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);let signal
 f.setReader(async(req,s)=>{signal=s;entered();await gate;return {cursor:req.throughSeq,hasMore:false,records:f.log.map(event=>({type:'event',event}))}})
 const job=f.tick(()=>assert.fail('late result'));await ready;f.pause();assert.equal(signal.aborted,true);release();await job;assert.equal(f.ledger().floor,0);f.setReader(f.defaultPage);f.resume();assert.equal((await f.tick()).empty,true)
})
test('corrupt ledger cannot be reset to a new replay permission; old host without API degrades to live',async t=>{
 const f=fixture(t);f.restart();f.pause();f.turn(1);f.resume();writeFileSync(join(f.root,MAIN_SESSION_RECOVERY_FILE),'bad');f.restart();assert.equal((await f.tick(()=>assert.fail('corrupt'))).skipped,'no-new-turn');assert.equal(f.source.status().historyRecovery,'history-ledger-unavailable');assert.equal(readFileSync(join(f.root,MAIN_SESSION_RECOVERY_FILE),'utf8'),'bad')
 const g=fixture(t);g.restart();g.pause();g.turn(1);g.resume();g.setReader(()=>{throw Error('unsupported')});assert.equal((await g.tick()).skipped,'no-new-turn');assert.equal(g.source.status().historyRecovery,'history-unavailable','legacy host remains live-only without claiming historical coverage');g.turn(2);assert.equal((await g.tick(async prompt=>{assert.doesNotMatch(prompt,/星星 1/);return '{"experiences":[]}'})).empty,true)
})
test('group fallback releases only pre-write attempt and allows individual after same scope pause',async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.turn(2);assert.equal((await f.tick(async()=>'{"groupComplete":false,"experiences":[]}',undefined,true)).reason,'group-incomplete');assert.equal(f.ledger().turns[0].state,'retry-single');f.pause();f.restart();f.resume();assert.equal((await f.tick(async prompt=>{assert.doesNotMatch(prompt,/星星 2/);return '{"experiences":[]}'},undefined,true)).empty,true);assert.equal(f.ledger().floor,6)
})

function realMemory(f,t,{fail=false}={}){
 let clock=stamp+1000,blocked=fail
 const logger={warn(){},info(){}},config=()=>({mainSessionId:'main',mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}),integration=()=>({mode:'autonomous-life',revision:f.p.revision})
 const gateway=createLifeMemoryGateway({dataDir:f.root,getAccountTag:()=>f.p.accountTag,now:()=>clock,getConfig:config,logger})
 const coordinator=createLifeMemoryCoordinator({dataDir:f.root,getAccountTag:()=>f.p.accountTag,getAccountEpoch:()=>f.p.epoch,now:()=>clock,memoryGateway:{...gateway,recordEvents:(...args)=>{if(blocked)throw Error('test IO failure');return gateway.recordEvents(...args)}},lifeReflection:{addEvents:()=>assert.fail('no public reflection')},logger})
 const memory=createLongTermMemory({dataDir:f.root,dshHome:f.root,getConfig:config,getSessionIntegration:integration,defineTool:x=>x,captureRecallObservation:()=>({accountTag:f.p.accountTag,epoch:f.p.epoch}),writeSelfExperience:(input,current,{internal}={})=>{if(!internal&&!f.source.guardExplicitExperience(input.mainSessionSource))return {ok:false};return coordinator.recordExperience(input,current)},logger})
 t.after(()=>{memory.stop();coordinator.stop();gateway.close()})
 return {gateway,coordinator,memory,unblock:()=>blocked=false,clock:v=>clock=v}
}
const summary='我与主人交流了观测夜空的学习方法，对这次观测有了新的认识。'
test('real history consumer uses original outbox for queued writes, never repeats model after compensation or restart',async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true});f.restart();f.pause();f.turn(1);f.resume()
 const model=()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]})
 const result=await f.tick(model,input=>m.memory.rememberCompletedExperience(input));assert.equal(result.admitted,1,JSON.stringify(result));assert.equal(result.persistence.queued,1);assert.equal(m.coordinator.status().pending,1);assert.equal(f.ledger().uncertain,1)
 f.restart();m.unblock();assert.equal((await m.coordinator.flush()).ok,true);assert.equal(m.coordinator.status().pending,0);assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,1)
 assert.equal((await f.tick(()=>assert.fail('no second model'))).skipped,'no-new-turn');assert.equal(f.ledger().uncertain,1) // aggregate unknown history is not a settlement proof
})
test('crash after durable outbox admission but before turn checkpoint recovers exact partial receipt without replay',async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true})
 f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input))
 f.setDiscover(async input=>[...m.gateway.discoverMainSessionSettlementReceipts(input),...await m.coordinator.discoverPendingMainSessionSettlementReceipts(input)])
 f.restart();f.turn(1)
 const model=()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]})
 // Simulate process loss after the shared outbox has durably queued the exact
 // experience but before the independent history ledger can save its outcome.
 const finish=f.source.finishPendingTurn
 f.source.finishPendingTurn=()=>false
 const result=await f.tick(model,input=>m.memory.rememberCompletedExperience(input))
 assert.equal(result.persistence.queued,1);assert.equal(f.ledger().turns[0].state,'attempted');assert.equal(f.ledger().turns[0].receipts,undefined)
 f.source.finishPendingTurn=finish;f.restart();await f.source.recoverPending()
 let ledger=f.ledger();assert.equal(ledger.turns.length,0);assert.equal(ledger.closedReceipts.length,1);assert.equal(ledger.closedReceipts[0].proofs.length,1);assert.equal(ledger.uncertain,1)
 // Queue discovery is not a success receipt. It remains pending until the
 // original outbox completes, then the exact committed fingerprint is cleared.
 assert.equal(f.source.status().recoveryEvidence.queuedReceiptProofsPending,1)
 m.unblock();assert.equal((await m.coordinator.flush()).ok,true)
 await f.source.recoverPending();ledger=f.ledger();assert.equal(ledger.closedReceipts.length,0);assert.equal(ledger.uncertain,1);assert.equal(f.source.status().recoveryEvidence.queuedReceiptProofsPending,0)
 assert.equal((await f.tick(()=>assert.fail('attempted turn must never replay'))).skipped,'no-new-turn')
})

for(const failedAuthority of ['outbox-readback','receipt-attachment'])test('temporary '+failedAuthority+' failure cannot erase the original attempted source before exact recovery',async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true})
 f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input))
 f.setDiscover(async input=>[...m.gateway.discoverMainSessionSettlementReceipts(input),...await m.coordinator.discoverPendingMainSessionSettlementReceipts(input)])
 f.restart();f.turn(1);f.source.finishPendingTurn=()=>false
 const model=()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]})
 assert.equal((await f.tick(model,input=>m.memory.rememberCompletedExperience(input))).persistence.queued,1)
 const old=f.ledger().turns[0];assert.equal(old.state,'attempted');assert.equal(old.sources.length,1)
 const open=fs.openSync,close=fs.closeSync,sync=fs.fsyncSync,opened=new Map()
 let active=true,failures=0
 fs.openSync=function(path,...args){const fd=open.call(this,path,...args);opened.set(fd,String(path));return fd}
 fs.closeSync=function(fd){opened.delete(fd);return close.call(this,fd)}
 fs.fsyncSync=function(fd){
  const path=opened.get(fd)
  const match=failedAuthority==='outbox-readback'?path===m.coordinator.file:
   path?.startsWith(join(f.root,MAIN_SESSION_RECOVERY_FILE)+'.')&&path.endsWith('.tmp')&&readFileSync(path,'utf8').includes('"receipts"')
  if(active&&match){failures++;throw Object.assign(Error('fixture receipt flush failure'),{code:'EIO'})}
  return sync.call(this,fd)
 }
 syncBuiltinESMExports()
 try{
  f.restart();await f.source.recoverPending()
  assert.ok(failures>0);assert.equal(f.ledger().floor,old.from);assert.deepEqual(f.ledger().turns[0].sources,old.sources)
  assert.equal(f.ledger().turns[0].state,'attempted');assert.equal(f.ledger().turns[0].receipts,undefined)
  f.restart();await f.source.recoverPending()
  assert.deepEqual(f.ledger().turns[0].sources,old.sources);assert.equal(f.ledger().floor,old.from)
  f.turn(2)
  active=false
  await f.source.recoverPending();let models=0
  for(let i=0;i<3;i++)await f.tick(async prompt=>{models++;assert.doesNotMatch(prompt,/星星 1/);assert.match(prompt,/星星 2/);return '{"experiences":[]}'})
  let ledger=f.ledger();assert.equal(models,1);assert.equal(ledger.floor,12)
  assert.equal(ledger.closedReceipts.length,1);assert.equal(ledger.closedReceipts[0].proofs.length,1);assert.equal(ledger.uncertain,1)
  assert.equal(f.source.status().recoveryEvidence.queuedReceiptProofsPending,1)
  m.unblock();assert.equal((await m.coordinator.flush()).ok,true)
  await f.source.recoverPending();ledger=f.ledger();assert.equal(ledger.closedReceipts.length,0);assert.equal(ledger.uncertain,1)
  assert.equal((await f.tick(()=>assert.fail('attempted turn must not replay'))).skipped,'no-new-turn')
 }finally{fs.openSync=open;fs.closeSync=close;fs.fsyncSync=sync;syncBuiltinESMExports()}
})

test('crash-window receipt is also recovered when the outbox completed before replay-ledger restart',async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true})
 f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input))
 f.setDiscover(async input=>[...m.gateway.discoverMainSessionSettlementReceipts(input),...await m.coordinator.discoverPendingMainSessionSettlementReceipts(input)])
 f.restart();f.turn(1)
 const model=()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]})
 f.source.finishPendingTurn=()=>false
 const result=await f.tick(model,input=>m.memory.rememberCompletedExperience(input));assert.equal(result.persistence.queued,1)
 m.unblock();assert.equal((await m.coordinator.flush()).ok,true);assert.equal(m.coordinator.status().pending,0)
 f.restart();await f.source.recoverPending()
 const ledger=f.ledger();assert.equal(ledger.turns.length,0);assert.equal(ledger.closedReceipts?.length||0,0);assert.equal(ledger.uncertain,1)
 assert.equal(f.source.status().recoveryEvidence.queuedReceiptProofsPending,0)
 assert.equal((await f.tick(()=>assert.fail('attempted turn must never replay'))).skipped,'no-new-turn')
})

// The original writer already returns an exact queued fingerprint. A normal
// mixed result must keep that partial evidence just like the crash window.
for(const failure of ['unknown','throws','rejected'])test('mixed turn preserves real partial queued receipt without admitting an unfinished proposal: '+failure,async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true})
 f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input))
 f.setDiscover(async input=>[...m.gateway.discoverMainSessionSettlementReceipts(input),...await m.coordinator.discoverPendingMainSessionSettlementReceipts(input)])
 f.restart();f.turn(1);f.turn(2)
 let models=0,writes=0,first
 const model=()=>{models++;return JSON.stringify({groupComplete:true,experiences:[
  {kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3','7','9']},
  {kind:'mutual',text:'我与主人交流了观察星空的感受，对天文学产生好奇。',memory_kind:'experience',evidence:['1','3']}]})}
 const result=await f.tick(model,async input=>{
  if(++writes===1){first=await m.memory.rememberCompletedExperience(input);return first}
  if(failure==='throws')throw Error('writer result unavailable')
  if(failure==='rejected')return {ok:false,admitted:false}
  return {ok:false,admitted:true}
 },true)
 assert.equal(models,1);assert.equal(writes,2);assert.equal(first.queued,true);assert.match(first.settlementFingerprint,/^[a-f0-9]{64}$/)
 assert.equal(result.ok,failure==='unknown')
 let d=f.ledger();assert.equal(d.floor,12);assert.equal(d.uncertain,2);assert.equal(d.closedAdmitted,0)
 // Shared proposal covers both turns, but only the second has no unresolved
 // independent proposal. The first keeps a partial receipt, not a certificate.
 assert.deepEqual(d.closedReceipts?.map(r=>r.proofs),[[first.settlementFingerprint]])
 assert.deepEqual(d.closedQueued?.map(r=>r.proofs),[[first.settlementFingerprint]])
 f.restart();assert.equal(f.source.status().recoveryEvidence.queuedReceiptProofsPending,2)
 await f.source.recoverPending();assert.equal(f.ledger().uncertain,2)
 m.unblock();assert.equal((await m.coordinator.flush()).ok,true)
 await f.source.recoverPending();d=f.ledger();assert.equal(d.closedReceipts.length,0);assert.equal(d.closedQueued.length,0)
 assert.equal(d.uncertain,1);assert.equal(d.closedAdmitted,1);assert.equal(d.floor,12)
 f.restart();assert.equal((await f.tick(()=>assert.fail('no model replay'),()=>assert.fail('no writer replay'),true)).skipped,'no-new-turn')
 assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u2'}).counts.clear,1)
})

test('single turn with a real queued receipt and another queued result without a fingerprint remains uncertain after compensation',async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true});f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input))
 f.restart();f.turn(1);let writes=0,first
 const model=()=>JSON.stringify({experiences:[
  {kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']},
  {kind:'mutual',text:'我与主人交流了观察星空的感受，对天文学产生好奇。',memory_kind:'experience',evidence:['1','3']}]})
 const result=await f.tick(model,async input=>{if(++writes===1){first=await m.memory.rememberCompletedExperience(input);return first}return {admitted:true,queued:true}})
 assert.equal(result.persistence.queued,2);assert.equal(writes,2)
 const before=f.ledger();assert.equal(before.uncertain,1);assert.equal(before.closedQueued?.length||0,0);assert.deepEqual(before.closedReceipts[0].proofs,[first.settlementFingerprint])
 f.restart();m.unblock();await m.coordinator.flush()
 await f.source.recoverPending();const after=f.ledger();assert.equal(after.closedReceipts.length,0);assert.equal(after.uncertain,1);assert.equal(after.closedAdmitted,0)
 assert.equal((await f.tick(()=>assert.fail('no repeated model'))).skipped,'no-new-turn')
})

test('finish of an already attached partial receipt keeps the partial set and never certifies unknown',t=>{
 const f=fixture(t);f.restart();f.turn(1);const batch=f.source.nextPendingTurn(),d=f.ledger(),key={policy:d.policy,scope:d.scope}
 const r=createMainSessionRecovery({dataDir:f.root}),a='a'.repeat(64),z='b'.repeat(64)
 r.claim(key,[batch]);r.attachReceipts(key,f.ledger().turns[0].key,[a]);r.finish(key,[batch],['unknown'],[[z]])
 assert.equal(f.ledger().turns[0].state,'attempted');assert.deepEqual(f.ledger().turns[0].receipts,[a,z])
 r.advance(key,6);r.confirmClosedQueued(key,[a,z]);assert.equal(f.ledger().closedReceipts.length,0);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().closedAdmitted,0)
})

test('actual explicit writer, four-stage fading and capacity eviction cannot re-open a still eligible historical source; backup does not export ledger',async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.pause();f.begin(1);f.user(1);const source={sessionId:'main',messageId:'u1'}
 assert.equal(f.source.guardExplicitExperience(source),true)
 assert.equal((await m.coordinator.recordExperience({mainSessionSource:source,eventId:mainSessionExperienceEventId('main','u1','learning',summary),memoryKind:'learning',semanticSummary:summary,sourceText:'观察夜空的星星',importance:.7,at:stamp+1000})).ok,true)
 f.end(1);const backup=createLifeMemoryBackup(f.root);assert.equal(Object.hasOwn(backup.files,MAIN_SESSION_RECOVERY_FILE),false)
 const episodeFile=join(f.root,'life-memory','episodic.json');m.clock(stamp+2000*86400000);m.gateway.decay();const snap=JSON.parse(readFileSync(episodeFile,'utf8'));assert.equal(snap.episodes[0].stage,'forgotten');snap.episodes=[];snap.archiveKeys=[];writeFileSync(episodeFile,JSON.stringify(snap))
 f.turn(2);f.restart();f.resume();assert.equal((await f.tick(async prompt=>{assert.doesNotMatch(prompt,/星星 1/);assert.match(prompt,/星星 2/);return '{"experiences":[]}' })).empty,true)
 assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,0)
 f.pause();f.turn(3);restoreLifeMemoryBackup(f.root,backup);assert.equal(f.ledger().scope,null);f.restart();f.resume();assert.equal((await f.tick(()=>assert.fail('backup must not reopen old range'))).skipped,'no-new-turn')
})
test('fresh fork excludes inherited history; independent local/no-platform scope is supported',async t=>{
 const f=fixture(t);f.turn(1);f.session.header.isSeeded=true;f.session.inheritedEventCount=f.session.seq;f.p.accountTag='';f.p.epoch=0;f.restart();f.pause();f.turn(2);f.resume();assert.equal((await f.tick(async prompt=>{assert.doesNotMatch(prompt,/星星 1/);assert.match(prompt,/星星 2/);return '{"experiences":[]}' })).empty,true);assert.equal(f.ledger().floor,12)
})

// dev.16: only the exact reviewed source receives its writer's durable result.
// The existing replay floor still closes unknown attempts; it is not a compact proof.
test('mixed grouped receipts retain confirmed, queued and explicit no-memory counts separately across restart',async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.turn(2);f.turn(3)
 const model=()=>JSON.stringify({groupComplete:true,experiences:[
  {kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']},
  {kind:'mutual',text:summary,memory_kind:'learning',evidence:['7','9']}]})
 let writes=0
 const r=await f.tick(model,async()=>++writes===1?{admitted:true,ok:true}:{admitted:true,queued:true},true)
 assert.equal(r.ok,true,JSON.stringify(r));assert.equal(writes,2);assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().closedNoMemory,1);assert.equal(f.ledger().uncertain,1)
 f.restart();const status=f.source.status();assert.equal(status.recoveryAdmitted,1);assert.equal(status.recoveryNoMemory,1);assert.equal(status.recoveryEvidence.closedUncertain,1);assert.equal(status.settlement,'not-implemented');assert.equal((await f.tick(()=>assert.fail('do not replay'))).skipped,'no-new-turn')
})
test('admitted duplicate without positive persistence receipt is unknown, not saved',async t=>{
 const f=fixture(t);f.restart();f.turn(1)
 const r=await f.tick(()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]}),()=>({ok:false,admitted:true,duplicate:true}))
 assert.equal(r.duplicates,1);assert.equal(f.ledger().closedAdmitted,0);assert.equal(f.ledger().uncertain,1);assert.equal(f.source.status().settlement,'not-implemented')
 f.restart();assert.equal((await f.tick(()=>assert.fail('unknown duplicate cannot replay'))).skipped,'no-new-turn')
})
test('grouped receipt linked to multiple source turns preserves the same queued outcome, with unknown taking precedence',async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.turn(2)
 const model=()=>JSON.stringify({groupComplete:true,experiences:[
  {kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3','7','9']},
  {kind:'mutual',text:summary,memory_kind:'experience',evidence:['1','3']}]})
 let writes=0;const r=await f.tick(model,()=>++writes===1?{admitted:true,queued:true}:{admitted:true,ok:false},true)
 assert.equal(r.ok,true,JSON.stringify(r));assert.equal(writes,2);assert.equal(f.ledger().closedAdmitted,0);assert.equal(f.ledger().uncertain,2)
})
test('group retry is an unresolved replay state, not completed settlement, and status does not mutate ledger',async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.turn(2)
 assert.equal((await f.tick(async()=>' {"groupComplete":false,"experiences":[]} ',undefined,true)).reason,'group-incomplete')
 const before=readFileSync(join(f.root,MAIN_SESSION_RECOVERY_FILE));const s=f.source.status();assert.equal(s.recoveryEvidence.open.retrySingle,1);assert.equal(s.recoveryUncertain,1);assert.equal(s.settlement,'not-implemented');assert.deepEqual(readFileSync(join(f.root,MAIN_SESSION_RECOVERY_FILE)),before)
})

// dev.16: a later independent writer failure cannot erase an earlier receipt.
test('partial group failure retains only fully received source turns and does not replay',async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.turn(2);f.turn(3)
 const model=()=>JSON.stringify({groupComplete:true,experiences:[
  {kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']},
  {kind:'mutual',text:summary,memory_kind:'learning',evidence:['7','9']}]})
 let writes=0
 const result=await f.tick(model,async()=>++writes===1?{admitted:true,ok:true}:{admitted:false},true)
 assert.equal(result.reason,'experience-not-admitted');assert.equal(writes,2)
 assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().closedNoMemory,0);assert.equal(f.ledger().uncertain,2)
 f.restart();assert.equal((await f.tick(()=>assert.fail('no replay'))).skipped,'no-new-turn')
})
test('partial shared source receipt does not settle a turn with another unfinished proposal',async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.turn(2)
 const model=()=>JSON.stringify({groupComplete:true,experiences:[
  {kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3','7','9']},
  {kind:'mutual',text:summary,memory_kind:'experience',evidence:['1','3']}]})
 let writes=0
 const result=await f.tick(model,async()=>{if(++writes===1)return {admitted:true,ok:true};throw Error('fixture writer failed')},true)
 assert.equal(result.reason,'extraction-unavailable');assert.equal(writes,2)
 assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().uncertain,1)
 f.restart();assert.equal((await f.tick(()=>assert.fail('no replay'))).skipped,'no-new-turn')
})
test('bounded recovery retains paired tool references across pages, not tool payload or false results',async t=>{
 const f=fixture(t);f.restart();f.pause();f.begin(1);f.user(1);f.send('step/start',{turn:1,step:2})
 const call=(callId)=>f.send('tool/call',{turn:1,step:2,callId,name:'fixture_tool',arguments:'PRIVATE-ARGS'})
 const result=(id,callId,step=2,toolCallId=callId)=>f.send('tool/result',{turn:1,step,message:{id,role:'tool',source:{kind:'tool',callId},toolCallId,isError:true,content:[{type:'text',text:'PRIVATE-RESULT'}]}},'append')
 const c=call('valid');call('dup');call('dup');result('duplicate','dup');result('wrong-step','valid',3);result('wrong-id','valid',2,'other');result('unmatched','missing');const r=result('good','valid');result('repeated','valid')
 f.send('step/end',{turn:1,step:2});f.end(1);f.resume();await f.source.recoverPending()
 const batch=f.source.nextPendingTurn();assert.ok(batch?.historical)
 const refs=batch.sources.filter(s=>s.kind==='tool-result');assert.equal(refs.length,1);assert.equal(refs[0].messageId,'good');assert.equal(refs[0].seq,r.seq);assert.equal(refs[0].callSeq,c.seq);assert.equal(refs[0].toolName,'fixture_tool');assert.equal(refs[0].reportedError,true)
 assert.doesNotMatch(JSON.stringify(batch),/PRIVATE-ARGS|PRIVATE-RESULT/)
 const projection=await f.source.readPendingTurn(batch);assert.equal(projection.ok,true);assert.deepEqual(projection.messages.map(m=>m.role),['user','assistant']);assert.doesNotMatch(JSON.stringify(projection),/PRIVATE-RESULT|fixture_tool/)
 assert.equal(f.source.status().settlement,'not-implemented');assert.ok(f.requests.length>1)
})

test('history replacement of a tool call or result drops that reference without losing verified chat',async t=>{
 const f=fixture(t);f.restart();f.pause();f.begin(1);f.user(1);f.send('step/start',{turn:1,step:2})
 const pair=id=>{const c=f.send('tool/call',{turn:1,step:2,callId:id,name:'fixture_tool'});const r=f.send('tool/result',{turn:1,step:2,message:{id:'result-'+id,role:'tool',source:{kind:'tool',callId:id},toolCallId:id,isError:false}},'append');return {c,r}}
 const a=pair('removed-call'),b=pair('removed-result');pair('kept')
 f.send('step/end',{turn:1,step:2});f.end(1)
 for(const event of [a.c,b.r])f.send('fixture-replace',{}, {op:'replace',startSeq:event.seq,endSeq:event.seq})
 f.resume();await f.source.recoverPending();const batch=f.source.nextPendingTurn();assert.ok(batch)
 assert.deepEqual(batch.sources.filter(x=>x.kind==='tool-result').map(x=>x.messageId),['result-kept'])
 assert.equal((await f.source.readPendingTurn(batch)).ok,true)
})

// A later writer may have compensated the earlier one before failing itself.
for(const confirmed of [true,false])test(`partial failure rechecks earlier queued receipt (confirmed=${confirmed}) without replay`,async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.turn(2);let writes=0,reads=0,compensated=false
 const model=()=>JSON.stringify({groupComplete:true,experiences:[
  {kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']},
  {kind:'mutual',text:summary,memory_kind:'experience',evidence:['7','9']}]})
 const result=await f.tick(model,async()=>{
  if(++writes===1)return {admitted:true,queued:true,recheckSaved:async()=>{reads++;return compensated&&confirmed}}
  compensated=true;throw Error('later writer failure')
 },true)
 assert.equal(result.reason,'extraction-unavailable');assert.equal(writes,2);assert.equal(reads,1)
 assert.equal(f.ledger().closedAdmitted,confirmed?1:0);assert.equal(f.ledger().uncertain,confirmed?1:2)
 f.restart();assert.equal((await f.tick(()=>assert.fail('no replay'))).skipped,'no-new-turn')
})

 test('new exact queued receipt survives source restart and closes only on the actual saved experience, never replaying',async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true});f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input));f.restart();f.turn(1)
 const model=()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]})
 const result=await f.tick(model,input=>m.memory.rememberCompletedExperience(input));assert.equal(result.persistence.queued,1);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().closedQueued.length,1);assert.equal(f.ledger().closedQueued[0].proofs.length,1);assert.doesNotMatch(JSON.stringify(f.ledger()),/观测夜空|0123456789abcdef|u1/)
 f.restart();assert.equal((await f.tick(()=>assert.fail('must not replay queued memory'))).skipped,'no-new-turn');assert.equal(f.ledger().uncertain,1)
 m.unblock();assert.equal((await m.coordinator.flush()).ok,true);assert.equal((await f.tick(()=>assert.fail('must not replay saved memory'))).skipped,'no-new-turn');assert.equal(f.ledger().uncertain,0);assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().closedQueued.length,0);assert.equal(f.ledger().floor,6);assert.equal(f.source.status().settlement,'not-implemented')
 f.restart();await f.tick(()=>assert.fail('must not replay after settlement'));assert.equal(f.ledger().closedAdmitted,1)
 })
 test('unavailable receipt lookup does not block new source turns or settle legacy unknowns',async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true});f.restart();f.turn(1)
 await f.tick(()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]}),input=>m.memory.rememberCompletedExperience(input));assert.equal(f.ledger().closedQueued.length,1)
 f.setConfirm(()=>{throw Error('read unavailable')});f.restart();f.turn(2);assert.equal((await f.tick()).empty,true);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().closedNoMemory,1);assert.equal(f.ledger().floor,12)
 })
 test('queued proof requires all exact proposal confirmations; no partial or foreign receipt resolves a closed turn',async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true});f.restart();f.turn(1)
 const result=await f.tick(()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']},{kind:'mutual',text:'我和主人分享了观察星空的感受，对天文学产生了好奇。',memory_kind:'experience',evidence:['1','3']}]}),input=>m.memory.rememberCompletedExperience(input));assert.equal(result.persistence.queued,2);const proofs=f.ledger().closedQueued[0].proofs;assert.equal(proofs.length,2)
 f.setConfirm(()=>[proofs[0],'a'.repeat(64)]);f.restart();await f.tick();assert.equal(f.ledger().uncertain,1)
 f.setConfirm(input=>m.gateway.confirmMainSessionSettlements({...input,accountTag:'abcdef0123456789'}));m.unblock();await m.coordinator.flush();await f.tick();assert.equal(f.ledger().uncertain,1)
 f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input));await f.tick();assert.equal(f.ledger().uncertain,0);assert.equal(f.ledger().closedAdmitted,1)
 })


test('successive compaction replaces by surface position, not numeric event interval',async t=>{
 const f=fixture(t);f.restart();f.pause();f.turn(1);f.turn(2);f.turn(3)
 const first=f.send('fixture-replace',{}, {op:'replace',startSeq:1,endSeq:3})
 f.send('fixture-replace',{}, {op:'replace',startSeq:first.seq,endSeq:9})
 f.resume();await f.source.recoverPending()
 assert.deepEqual(f.source.pendingTurns().map(b=>b.turn),[3]);assert.equal((await f.source.readPendingTurn(f.source.nextPendingTurn())).ok,true)
})
test('compaction wholly before replay baseline does not block new verified turns',async t=>{
 const f=fixture(t);f.turn(0);f.restart();f.pause();f.turn(1)
 f.send('fixture-replace',{}, {op:'replace',startSeq:1,endSeq:3});f.resume();await f.source.recoverPending()
 assert.deepEqual(f.source.pendingTurns().map(b=>b.turn),[1]);assert.equal((await f.source.readPendingTurn(f.source.nextPendingTurn())).ok,true)
})
test('open queued receipt settles before floor advances, without replay or partial confirmation',t=>{
 const f=fixture(t);f.restart();f.turn(1);const b=f.source.nextPendingTurn(),d=f.ledger(),k={policy:d.policy,scope:d.scope};const recovery=createMainSessionRecovery({dataDir:f.root});const a='a'.repeat(64),z='b'.repeat(64)
 recovery.claim(k,[b]);recovery.finish(k,[b],['queued'],[[a,z]])
 recovery.confirmClosedQueued(k,[a]);assert.equal(f.ledger().turns[0].state,'queued')
 recovery.confirmClosedQueued(k,[a,z]);assert.equal(f.ledger().turns[0].state,'admitted');assert.equal(f.ledger().turns[0].proofs,undefined);assert.equal(f.ledger().floor,0)
 assert.equal(recovery.blocked(f.ledger(),b),true);recovery.advance(k,6);assert.equal(f.ledger().uncertain,0);assert.equal(f.ledger().closedAdmitted,1)
})


test('recovery maintenance confirms open queued records using original scoped receipt reader',async t=>{
 const f=fixture(t);f.restart();f.turn(1);const b=f.source.nextPendingTurn(),d=f.ledger(),k={policy:d.policy,scope:d.scope};const recovery=createMainSessionRecovery({dataDir:f.root}),proof='a'.repeat(64)
 recovery.claim(k,[b]);recovery.finish(k,[b],['queued'],[[proof]])
 let calls=0;f.setConfirm(({accountTag,fingerprints})=>{calls++;assert.equal(accountTag,tag);assert.deepEqual(fingerprints,[proof]);return [proof]})
 await f.source.recoverPending();assert.equal(calls,1);assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().uncertain,0);assert.equal(f.source.nextPendingTurn(),null)
})


test('completed live turn without usable sources remains unknown just like recovered history',async t=>{
 const f=fixture(t);f.restart();f.begin(1);f.send('turn/end',{turn:1,reason:{kind:'completed'}})
 assert.equal(f.source.latestCompletedTurn(),null)
 f.source.refresh();assert.equal(f.ledger().floor,0)
 const derive=f.session.deriveMessages;let reads=0;f.session.deriveMessages=async()=>{reads++;throw Error('host projection unavailable')}
 assert.equal((await f.tick(()=>assert.fail('no evidence for model'))).skipped,'no-conversation');assert.equal(reads,0);f.session.deriveMessages=derive
 assert.equal(f.ledger().floor,2);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().closedAdmitted,0);assert.equal(f.ledger().closedNoMemory,0)
 f.restart();assert.equal(f.source.status().recoveryUncertain,1);assert.equal((await f.tick(()=>assert.fail('never replay unknown'))).skipped,'no-new-turn')
 f.turn(2);assert.equal((await f.tick()).empty,true);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().closedNoMemory,1)
 const g=fixture(t);g.restart();g.pause();g.begin(1);g.send('turn/end',{turn:1,reason:{kind:'completed'}});g.resume()
 assert.equal((await g.tick(()=>assert.fail('no recovered evidence'))).skipped,'no-new-turn');assert.equal(g.ledger().uncertain,1)
})


test('exact queued receipts accumulate across separate maintenance ticks and restarts without replay',async t=>{
 const f=fixture(t);f.restart();f.turn(1);const batch=f.source.nextPendingTurn(),d=f.ledger(),key={policy:d.policy,scope:d.scope};const recovery=createMainSessionRecovery({dataDir:f.root}),a='a'.repeat(64),b='b'.repeat(64),foreign='c'.repeat(64)
 recovery.claim(key,[batch]);recovery.finish(key,[batch],['queued'],[[a,b]])
 recovery.confirmClosedQueued(key,[a,foreign]);assert.deepEqual(f.ledger().turns[0].proofs,[b]);assert.equal(f.ledger().turns[0].state,'queued')
 recovery.advance(key,6);assert.equal(f.ledger().uncertain,1);assert.deepEqual(f.ledger().closedQueued[0].proofs,[b]);f.restart()
 f.setConfirm(({accountTag,fingerprints})=>{assert.equal(accountTag,tag);assert.deepEqual(fingerprints,[b]);return [b]})
 assert.equal((await f.tick(()=>assert.fail('must not replay a settled source'))).skipped,'no-new-turn');assert.equal(f.ledger().uncertain,0);assert.equal(f.ledger().closedAdmitted,1);assert.deepEqual(f.ledger().closedQueued,[]);assert.equal(f.ledger().floor,6)
 f.restart();await f.tick(()=>assert.fail('must not replay after restart'));assert.equal(f.ledger().closedAdmitted,1)
})

test('closed queued receipts keep partial confirmation without settling unknowns or advancing the floor',t=>{
 const f=fixture(t);f.restart();f.turn(1);const batch=f.source.nextPendingTurn(),d=f.ledger(),key={policy:d.policy,scope:d.scope};const recovery=createMainSessionRecovery({dataDir:f.root}),a='a'.repeat(64),b='b'.repeat(64)
 recovery.claim(key,[batch]);recovery.finish(key,[batch],['queued'],[[a,b]]);recovery.advance(key,6)
 recovery.confirmClosedQueued(key,[a]);assert.deepEqual(f.ledger().closedQueued[0].proofs,[b]);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().floor,6)
 recovery.confirmClosedQueued(key,[a]);assert.equal(f.ledger().uncertain,1);recovery.confirmClosedQueued(key,[b]);assert.equal(f.ledger().uncertain,0);assert.equal(f.ledger().closedAdmitted,1)
})

// A native surface replacement may race a pending host projection even while
// the exact same Session/turn references remain in the observer queue.
test('stale host projection crossing compaction is not memory evidence or no-memory settlement',async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.turn(2)
 const derive=f.session.deriveMessages;let reads=0,models=0,writes=0
 f.session.deriveMessages=async()=>{
  reads++
  const snapshot=structuredClone(await derive())
  if(reads===1){f.send('fixture-replace',{}, {op:'replace',startSeq:1,endSeq:3});f.rows.splice(0,2)}
  return snapshot
 }
 const model=()=>{models++;return '{"experiences":[]}'}
 const remember=()=>{writes++;return {ok:true,admitted:true}}
 assert.equal((await f.tick(model,remember)).reason,'source-changed')
 assert.equal(models,0);assert.equal(writes,0);assert.equal(f.ledger().floor,0)
 assert.equal((await f.tick(model,remember)).reason,'source-unavailable')
 assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().floor,6)
 assert.equal((await f.tick(model,remember)).empty,true)
 assert.equal(models,1);assert.equal(writes,0);assert.equal(f.ledger().closedNoMemory,1)
 f.restart();assert.equal((await f.tick(()=>assert.fail('must not replay'))).skipped,'no-new-turn')
 assert.equal(f.ledger().uncertain,1)
})

 test('replacement during post-model source verification keeps the attempted range unknown without writing stale memory',async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.turn(2)
 const derive=f.session.deriveMessages;let reads=0,writes=0
 f.session.deriveMessages=async()=>{
  const snapshot=structuredClone(await derive())
  if(++reads===2){f.send('fixture-replace',{}, {op:'replace',startSeq:1,endSeq:3});f.rows.splice(0,2)}
  return snapshot
 }
 const result=await f.tick(()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]}),()=>{writes++;return {ok:true,admitted:true}})
 assert.equal(result.reason,'source-changed');assert.equal(writes,0);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().floor,6)
 f.restart();assert.equal((await f.tick()).empty,true);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().closedNoMemory,1)
 })

test('live delegated user input stays unknown like recovered history; genuine next turn still settles',async t=>{
 const f=fixture(t);f.restart();f.turn(1,'plugin');f.turn(2)
 let reads=0,models=0;const derive=f.session.deriveMessages;f.session.deriveMessages=async()=>{reads++;return derive()}
 assert.equal(f.source.nextPendingTurn().sources.length,0)
 await f.tick(()=>assert.fail('delegated source must not reach model'))
 assert.equal(reads,0);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().floor,6)
 assert.equal((await f.tick(prompt=>{models++;assert.doesNotMatch(prompt,/星星 1/);assert.match(prompt,/星星 2/);return '{"experiences":[]}' })).empty,true)
 assert.equal(models,1);assert.equal(f.ledger().closedNoMemory,1);f.restart()
 assert.equal((await f.tick(()=>assert.fail('no replay'))).skipped,'no-new-turn');assert.equal(f.ledger().uncertain,1)
})
test('live projection cannot accept a user identity changed to a delegated principal after observation',async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.rows[0].source.principal='plugin'
 const r=await f.tick(()=>assert.fail('changed user principal must not reach model'))
 assert.equal(r.reason,'source-unavailable');assert.equal(f.ledger().uncertain,1)
})


test('live mixed owner and plugin user source remains unknown like historical recovery',async t=>{
 const f=fixture(t);f.restart();f.begin(1);f.user(1);const injected={id:'plugin-message',role:'user',source:{kind:'plugin:fixture'},content:[{type:'text',text:'not the owner'}]};f.rows.push(injected);f.send('user/message',injected,'append');f.end(1);f.turn(2)
 assert.equal(f.source.nextPendingTurn().sources.length,0);await f.tick(()=>assert.fail('mixed source must not reach model'));assert.equal(f.ledger().uncertain,1)
 assert.equal((await f.tick(prompt=>{assert.match(prompt,/星星 2/);assert.doesNotMatch(prompt,/星星 1|not the owner/);return '{"experiences":[]}' })).empty,true);f.restart();assert.equal((await f.tick()).skipped,'no-new-turn');assert.equal(f.ledger().uncertain,1)
})


test('overlapping excluded history retains the uncovered ranges as unknown without replacing prior settlement',t=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-overlapping-excluded-'));t.after(()=>rmSync(root,{recursive:true,force:true}));const recovery=createMainSessionRecovery({dataDir:root}),key={policy:'a'.repeat(64),scope:'b'.repeat(64)};
 recovery.bind(key,5);recovery.exclude(key,[{fromSeq:7,throughSeq:9}]);recovery.exclude(key,[{fromSeq:4,throughSeq:12},{fromSeq:11,throughSeq:14}]);
 const spans=()=>recovery.inspect(key).turns.map(({from,through,state})=>[from,through,state]).sort((a,b)=>a[0]-b[0]);assert.deepEqual(spans(),[[5,6,'unknown'],[7,9,'unknown'],[10,12,'unknown'],[13,14,'unknown']]);
 recovery.exclude(key,[{fromSeq:5,throughSeq:14}]);assert.equal(spans().length,4);recovery.advance(key,15);assert.equal(recovery.inspect(key).uncertain,4);assert.equal(recovery.inspect(key).closedAdmitted,0)
})


test('historical duplicate source suppression preserves the other unclassified range without replay',async t=>{
 const f=fixture(t);f.restart();f.turn(1);const attempted=f.source.nextPendingTurn();assert.equal(f.source.markPendingAttempt([attempted]),true)
 f.pause();f.turn(1);f.turn(2);f.restart();f.resume()
 let models=0;const r=await f.tick(prompt=>{models++;assert.doesNotMatch(prompt,/星星 1/);assert.match(prompt,/星星 2/);return '{"experiences":[]}'})
 assert.equal(r.empty,true);assert.equal(models,1);assert.equal(f.ledger().floor,18);assert.equal(f.ledger().uncertain,2);assert.equal(f.ledger().closedNoMemory,1)
 f.restart();assert.equal((await f.tick(()=>assert.fail('suppressed source must not replay'))).skipped,'no-new-turn');assert.equal(f.ledger().uncertain,2)
})


test('live and historical mixed assistant provenance never settle a partial completed conversation',async t=>{
 for(const historical of [false,true]){
  const f=fixture(t);f.restart();if(historical)f.pause();f.begin(1);f.user(1);f.send('step/start',{turn:1,step:0})
  const stray={id:'stray-assistant',role:'assistant',source:{kind:'model'},content:[{type:'text',text:'unverified assistant body'}]};f.rows.push(stray);f.send('assistant/message',{turn:1,step:99,message:stray},'append')
  f.send('step/end',{turn:1,step:0});f.end(1);f.turn(2);if(historical)f.resume()
  let models=0;const model=prompt=>{models++;assert.doesNotMatch(prompt,/星星 1|unverified assistant body/);assert.match(prompt,/星星 2/);return '{"experiences":[]}'}
  if(!historical){assert.equal(f.source.nextPendingTurn().sources.length,0);await f.tick(()=>assert.fail('partial turn must not enter model'))}
  assert.equal((await f.tick(model)).empty,true);assert.equal(models,1);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().closedNoMemory,1)
  f.restart();assert.equal((await f.tick(()=>assert.fail('no replay'))).skipped,'no-new-turn');assert.equal(f.ledger().uncertain,1)
 }
})


test('live and historical owner source without original content never admits a later unrelated projection',async t=>{
 for(const historical of [false,true]){
  const f=fixture(t);f.restart();if(historical)f.pause();f.begin(1)
  const owner={id:'missing-original',role:'user',source:{kind:'user'}}
  f.send('user/message',owner,'append')
  // The current surface may return a body, but the original event did not
  // establish which body belongs to this source. Do not grant a digest later.
  f.rows.push({...owner,content:[{type:'text',text:'UNVERIFIED-OWNER-BODY'}]})
  f.end(1);f.turn(2);if(historical)f.resume()
  let models=0
  const model=prompt=>{models++;assert.doesNotMatch(prompt,/UNVERIFIED-OWNER-BODY/);assert.match(prompt,/星星 2/);return '{"experiences":[]}'}
  if(!historical){assert.equal((await f.tick(()=>assert.fail('unverified owner source must not enter model'))).skipped,'no-conversation')}
  assert.equal((await f.tick(model)).empty,true);assert.equal(models,1);assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().closedNoMemory,1)
  f.restart();assert.equal((await f.tick(()=>assert.fail('no replay'))).skipped,'no-new-turn');assert.equal(f.ledger().uncertain,1)
 }
})


function nativeCompactFixture(f,start,end,id='compact-fixture'){
 f.send('compaction/start',{compactionId:id,turn:null});f.send('compaction/summary',{compactionId:id,shadowedRange:{start,end},shadowedSeqs:[start,end]});
 const m={id,role:'user',source:{kind:'compact-checkpoint',compactionId:id},content:[{type:'text',text:'SUMMARY NOT ORIGINAL'}]};const checkpoint=f.send('user/message',m,{op:'replace',startSeq:start,endSeq:end});f.send('compaction/end',{compactionId:id,turn:null});f.rows.splice(0,2,m);return checkpoint
}
test('native compaction retains an unattempted original turn through the scoped raw event reader and restart',async t=>{
 const f=fixture(t);f.restart();f.turn(1);nativeCompactFixture(f,1,3);f.restart();await f.source.recoverPending();assert.equal(f.source.pendingTurns().length,1)
 const r=await f.tick(prompt=>{assert.match(prompt,/星星 1/);assert.doesNotMatch(prompt,/SUMMARY NOT ORIGINAL/);return '{"experiences":[]}'})
 assert.equal(r.empty,true);assert.equal(f.ledger().closedNoMemory,1);assert.equal(f.ledger().uncertain,0);f.restart();assert.equal((await f.tick(()=>assert.fail('no replay'))).skipped,'no-new-turn')
})
test('a generic replacement of native checkpoint invalidates its shadowed originals; no restoration of edited content',async t=>{
 const f=fixture(t);f.restart();f.turn(1);const c=nativeCompactFixture(f,1,3);f.send('fixture-replace',{}, {op:'replace',startSeq:c.seq,endSeq:c.seq});f.rows.length=0;f.restart();await f.source.recoverPending();assert.equal(f.source.pendingTurns().length,0);assert.equal(f.ledger().uncertain,1)
})
test('active native maintenance prevents a new semantic consumer from starting, then preserves normal future turns',async t=>{
 const f=fixture(t);f.restart();f.turn(1);let blocked=true,models=0;const c=createMainSessionExperienceConsumer({source:f.source,canStart:()=>!blocked,invokeModel:()=>{models++;return '{"experiences":[]}'},remember:()=>assert.fail('no write'),logger:{warn(){}}});assert.equal((await c.tick()).skipped,'busy');assert.equal(models,0);assert.equal(c.active(),false);blocked=false;assert.equal((await c.tick()).empty,true);assert.equal(models,1)
})

test('end-to-end native maintenance with automatic memory: exact original survives compaction, real memory writes once and normal next turn remains eligible',async t=>{
 const {createMainSessionCompactor}=await import('../lib/main-session-compaction.mjs');const f=fixture(t),m=realMemory(f,t);f.agent.id='main';f.agent.status='idle';f.restart();f.turn(1);let tokens=240431,calls=0,models=0,consumer;
 const c=createMainSessionCompactor({getPolicy:()=>({id:'main',allowed:true,historyRequired:true,memoryBusy:consumer?.active()===true}),getAgent:()=>f.agent,getServices:()=>({verifyHistory:(s,signal)=>f.source.verifyCompactionHistory(s,signal),tokenMeter:{measure:()=>({totalTokens:tokens})},compaction:{compactNow:()=>{calls++;nativeCompactFixture(f,1,3);tokens=29000;return {summary:'native'}}}})});
 consumer=createMainSessionExperienceConsumer({source:f.source,canStart:()=>!c.nativeActive(),invokeModel:prompt=>{models++;assert.match(prompt,/星星 1/);assert.doesNotMatch(prompt,/SUMMARY NOT ORIGINAL/);return JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]})},remember:input=>m.memory.rememberCompletedExperience(input),logger:{warn(){}}});
 await c.check();assert.equal(c.status().phase,'settled');assert.equal(c.status().tokens,29000);assert.equal(calls,1);const result=await consumer.tick();assert.equal(result.admitted,1,JSON.stringify(result));assert.equal(models,1);assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,1);f.restart();assert.equal((await f.tick(()=>assert.fail('no second model'))).skipped,'no-new-turn');f.turn(2);assert.equal((await f.tick(prompt=>{assert.match(prompt,/星星 2/);return '{"experiences":[]}'})).empty,true);assert.equal(calls,1)
})

test('native preflight verifies the entire unsettled range, not just the final page; keeps the ledger unchanged',async t=>{
 const f=fixture(t);f.restart();f.turn(1);f.turn(2);const original=f.ledger();const signal=new AbortController().signal
 assert.equal(await f.source.verifyCompactionHistory(f.session,signal),true);assert.ok(f.requests.some(r=>r.beforeSeq===3));assert.deepEqual(f.ledger(),original)
 f.setReader(async(req,s)=>{const page=await f.defaultPage(req,s);return req.beforeSeq===3?{...page,records:page.records.slice(1)}:page})
 assert.equal(await f.source.verifyCompactionHistory(f.session,signal),false);assert.deepEqual(f.ledger(),original)
 f.setReader(async(req,s)=>{const page=await f.defaultPage(req,s);return {...page,records:page.records.map(r=>r.event.seq===1?{...r,event:{...r.event,data:{...r.event.data,content:[{type:'text',text:'changed original with same seq'}]}}}:r)}})
 assert.equal(await f.source.verifyCompactionHistory(f.session,signal),false);assert.deepEqual(f.ledger(),original)
 f.setReader(f.defaultPage);assert.equal(await f.source.verifyCompactionHistory(f.session,signal),true)
 f.begin(3);f.user(3);assert.equal(await f.source.verifyCompactionHistory(f.session,signal),false)
})
test('preflight rejects a changed ledger/session incarnation while awaiting the raw page',async t=>{
 const f=fixture(t);f.restart();f.turn(1);let release,entered;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r)
 f.setReader(async(req,s)=>{entered();await gate;return f.defaultPage(req,s)})
 const check=f.source.verifyCompactionHistory(f.session,new AbortController().signal);await ready;f.session.header.createdAt++;release();assert.equal(await check,false)
 f.setReader(f.defaultPage);f.source.refresh();assert.equal(f.ledger().floor,6);assert.equal(f.source.pendingTurns().length,0)
})
test('compaction history preflight rejects a newly pending settlement despite unchanged durable ledger',async t=>{
 const f=fixture(t);f.restart();f.turn(1);const batch=f.source.nextPendingTurn();assert.ok(f.source.markPendingAttempt([batch]))
 const original=f.ledger(),lock=join(f.root,MAIN_SESSION_RECOVERY_FILE+'.lock')
 let entered,release;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r)
 f.setReader(async(req,signal)=>{entered();await gate;return f.defaultPage(req,signal)})
 const check=f.source.verifyCompactionHistory(f.session,new AbortController().signal);await ready
 writeFileSync(lock,JSON.stringify({pid:process.pid,token:'a'.repeat(32),at:Date.now()}))
 try{assert.equal(f.source.finishPendingTurn(batch,'no-memory'),false)}finally{rmSync(lock)}
 assert.deepEqual(f.ledger(),original);release();assert.equal(await check,false)
 f.setReader(f.defaultPage);await f.source.recoverPending();assert.equal(f.ledger().closedNoMemory,1)
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),true)
})

test('completed original write survives a transient recovery ledger lock; settle only bookkeeping, no duplicate model/writer',async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.turn(1);const lock=join(f.root,MAIN_SESSION_RECOVERY_FILE+'.lock');let models=0,writes=0
 const result=await f.tick(()=>{models++;return JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]})},async input=>{writes++;const receipt=await m.memory.rememberCompletedExperience(input);assert.equal(receipt.ok,true);writeFileSync(lock,JSON.stringify({pid:process.pid,token:'a'.repeat(32),at:Date.now()}));return receipt})
 assert.equal(result.admitted,1);assert.equal(f.ledger().turns[0].state,'attempted');assert.equal(f.source.status().pendingCompletedTurns,1);assert.equal(f.source.status().recoveryEvidence.checkpointPending,true)
 assert.equal((await f.tick(()=>assert.fail('no duplicate model'))).skipped,'no-new-turn');rmSync(lock)
 assert.equal((await f.tick(()=>assert.fail('only settle original bookkeeping'))).skipped,'no-new-turn');assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().uncertain,0);assert.equal(models,1);assert.equal(writes,1);assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,1);assert.equal(f.source.status().recoveryEvidence.scopedSettlement,'settled');assert.equal(f.source.status().recoveryEvidence.checkpointPending,false)
 f.restart();assert.equal((await f.tick(()=>assert.fail('no restart replay'))).skipped,'no-new-turn')
})
// Actual file descriptor faults on the existing recovery authority. Only
// test-local IO is changed; production source, consumer and outbox stay real.
function recoveryFlushFault(t,f,{stage='file',select=()=>true}={}){
 const path=join(f.root,MAIN_SESSION_RECOVERY_FILE),open=fs.openSync,close=fs.closeSync,sync=fs.fsyncSync,rename=fs.renameSync
 const opened=new Map();let enabled=false,failures=0,replacements=0,selected=false
 fs.openSync=function(name,...args){const fd=open.call(this,name,...args);opened.set(fd,String(name));return fd}
 fs.closeSync=function(fd){opened.delete(fd);return close.call(this,fd)}
 fs.renameSync=function(a,b){const r=rename.call(this,a,b);if(String(b)===path){replacements++;selected=select(JSON.parse(readFileSync(path,'utf8')))}return r}
 fs.fsyncSync=function(fd){
  const name=opened.get(fd)
  const tmp=name?.startsWith(path+'.')&&name.endsWith('.tmp')
  if(enabled&&((stage==='file'&&tmp&&select(JSON.parse(readFileSync(name,'utf8'))))||
    (stage==='directory'&&name===f.root&&selected)||(stage==='readback'&&name===path))){
   failures++;throw Object.assign(Error('fixture recovery flush failure'),{code:'EIO'})
  }
  return sync.call(this,fd)
 }
 syncBuiltinESMExports()
 t.after(()=>{fs.openSync=open;fs.closeSync=close;fs.fsyncSync=sync;fs.renameSync=rename;syncBuiltinESMExports()})
 return {enable:()=>enabled=true,disable:()=>enabled=false,failures:()=>failures,replacements:()=>replacements}
}
for(const stage of ['file','directory'])test('recovery '+stage+' fault after a real memory writer keeps original settlement, continues without model replay',{skip:stage==='directory'&&process.platform==='win32'},async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.turn(1)
 const io=recoveryFlushFault(t,f,{stage,select:d=>d.turns?.some(r=>r.state==='admitted')})
 let models=0,writes=0
 const result=await f.tick(()=>{models++;return JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]})},
  async input=>{writes++;const receipt=await m.memory.rememberCompletedExperience(input);assert.equal(receipt.ok,true);io.enable();return receipt})
 assert.equal(result.admitted,1);assert.ok(io.failures()>0)
 assert.equal(f.ledger().turns[0].state,stage==='file'?'attempted':'admitted')
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),false)
 assert.equal((await f.tick(()=>assert.fail('no repeated model'))).skipped,'no-new-turn')
 const before=io.replacements();io.disable()
 assert.equal((await f.tick(()=>assert.fail('only original settlement'))).skipped,'no-new-turn')
 assert.equal(io.replacements()-before,stage==='file'?2:1,'already visible result is reconfirmed, not rewritten')
 assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().uncertain,0);assert.equal(f.ledger().floor,6)
 assert.equal(f.source.status().recoveryEvidence.scopedSettlement,'settled')
 assert.equal(models,1);assert.equal(writes,1);assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,1)
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),true)
 f.turn(2);assert.equal((await f.tick(prompt=>{assert.match(prompt,/星星 2/);assert.doesNotMatch(prompt,/星星 1/);return '{"experiences":[]}'})).empty,true)
 f.restart();assert.equal((await f.tick(()=>assert.fail('no restart replay'))).skipped,'no-new-turn');assert.equal(f.ledger().closedNoMemory,1)
})
for(const stage of ['file','directory'])test('recovery '+stage+' fault confirming exact queued receipt is retried without recreating experience',{skip:stage==='directory'&&process.platform==='win32'},async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true});f.restart();f.turn(1)
 f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input))
 let models=0
 const result=await f.tick(()=>{models++;return JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]})},input=>m.memory.rememberCompletedExperience(input))
 assert.equal(result.persistence.queued,1);assert.equal(f.ledger().closedQueued.length,1)
 m.unblock();assert.equal((await m.coordinator.flush()).ok,true)
 const io=recoveryFlushFault(t,f,{stage,select:d=>d.closedAdmitted===1})
 io.enable();await f.source.recoverPending();assert.ok(io.failures()>0)
 assert.equal(f.source.status().historyRecovery,'history-ledger-unavailable')
 assert.notEqual(f.source.status().recoveryEvidence?.scopedSettlement,'settled')
 io.disable();await f.source.recoverPending()
 assert.equal(f.ledger().uncertain,0);assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().closedQueued.length,0)
 assert.equal(f.source.status().recoveryEvidence.scopedSettlement,'settled')
 assert.equal((await f.tick(()=>assert.fail('no repeated model'))).skipped,'no-new-turn');assert.equal(models,1)
 f.turn(2);assert.equal((await f.tick()).empty,true);assert.equal(f.ledger().floor,12)
})
for(const stage of ['file','directory'])test('recovery '+stage+' fault advancing completed prefix does not permanently disable later turns',{skip:stage==='directory'&&process.platform==='win32'},async t=>{
 const f=fixture(t);f.restart();f.turn(1)
 const io=recoveryFlushFault(t,f,{stage,select:d=>d.floor===6});let models=0
 io.enable();assert.equal((await f.tick(()=>{models++;return '{"experiences":[]}'})).empty,true)
 assert.ok(io.failures()>0);assert.equal(f.ledger().floor,stage==='file'?0:6)
 assert.notEqual(f.source.status().recoveryEvidence?.scopedSettlement,'settled')
 io.disable();await f.source.recoverPending()
 assert.equal(f.ledger().closedNoMemory,1);assert.equal(f.ledger().floor,6)
 f.turn(2);assert.equal((await f.tick(prompt=>{models++;assert.match(prompt,/星星 2/);assert.doesNotMatch(prompt,/星星 1/);return '{"experiences":[]}'})).empty,true)
 assert.equal(models,2);assert.equal(f.ledger().closedNoMemory,2);assert.equal(f.ledger().floor,12)
})
test('initial recovery binding file fault retries the original baseline, including turns arriving during failure',async t=>{
 const f=fixture(t);f.turn(0)
 const io=recoveryFlushFault(t,f);io.enable();f.restart();f.turn(1)
 assert.ok(io.failures()>0);assert.equal((await f.tick(()=>assert.fail('unconfirmed binding'))).skipped,'no-new-turn')
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),false)
 io.disable();let models=0
 assert.equal((await f.tick(prompt=>{models++;assert.match(prompt,/星星 1/);assert.doesNotMatch(prompt,/星星 0/);return '{"experiences":[]}'})).empty,true)
 assert.equal(models,1);assert.equal(f.ledger().closedNoMemory,1);assert.equal(f.ledger().floor,12)
})
test('initial recovery binding survives same-scope pause and explicit source fence without losing intervening turns',async t=>{
 const f=fixture(t);f.turn(0)
 const io=recoveryFlushFault(t,f);io.enable();f.restart();f.turn(1);f.pause();f.begin(2);f.user(2)
 assert.equal(f.source.guardExplicitExperience({sessionId:'main',messageId:'u2'}),false)
 io.disable();assert.equal(f.source.guardExplicitExperience({sessionId:'main',messageId:'u2'}),true)
 assert.equal(f.ledger().floor,6);assert.equal(f.ledger().fences.length,1);f.end(2);f.resume()
 let models=0
 assert.equal((await f.tick(prompt=>{models++;assert.match(prompt,/星星 1/);assert.doesNotMatch(prompt,/星星 [02]/);return '{"experiences":[]}'})).empty,true)
 assert.equal((await f.tick(()=>assert.fail('explicit fence is not a replay permission'))).skipped,'no-new-turn')
 assert.equal(models,1);assert.equal(f.ledger().floor,18)
})
test('initial recovery binding fault does not allow explicit fence to move live baseline',async t=>{
 const f=fixture(t);f.turn(0)
 const io=recoveryFlushFault(t,f);io.enable();f.restart();f.turn(1);f.begin(2);f.user(2)
 assert.equal(f.source.guardExplicitExperience({sessionId:'main',messageId:'u2'}),false)
 io.disable();assert.equal(f.source.guardExplicitExperience({sessionId:'main',messageId:'u2'}),true)
 assert.equal(f.ledger().floor,6);f.end(2)
 assert.equal((await f.tick(prompt=>{assert.match(prompt,/星星 1/);assert.doesNotMatch(prompt,/星星 [02]/);return '{"experiences":[]}'})).empty,true)
 assert.equal((await f.tick(()=>assert.fail('explicit fence is not a replay permission'))).skipped,'no-new-turn')
 assert.equal(f.ledger().floor,18)
})
test('reopened recovery ledger must reconfirm original snapshot before model or compaction',async t=>{
 const f=fixture(t);f.restart();f.turn(1)
 const io=recoveryFlushFault(t,f,{stage:'readback'});io.enable();f.restart()
 assert.ok(io.failures()>0);assert.equal(f.ledger().floor,0)
 f.turn(2);assert.equal((await f.tick(()=>assert.fail('unconfirmed existing ledger'))).skipped,'no-new-turn')
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),false)
 io.disable();let models=0
 for(let i=1;i<=2;i++)assert.equal((await f.tick(prompt=>{models++;assert.match(prompt,new RegExp('星星 '+i));return '{"experiences":[]}'})).empty,true)
 assert.equal(models,2);assert.equal(f.ledger().closedNoMemory,2);assert.equal(f.ledger().floor,12)
})
test('visible pre-model no-conversation claim failure only resumes original unknown finish',{skip:process.platform==='win32'},async t=>{
 const f=fixture(t);f.restart();f.begin(1);f.user(1,undefined,'');f.end(1)
 const io=recoveryFlushFault(t,f,{stage:'directory',select:d=>d.turns?.some(r=>r.state==='attempted')});io.enable()
 assert.equal((await f.tick(()=>assert.fail('no conversation model'))).skipped,'no-conversation')
 assert.ok(io.failures()>0);assert.equal(f.ledger().turns[0].state,'attempted')
 io.disable();assert.equal((await f.tick(()=>assert.fail('only original unknown finish'))).skipped,'no-new-turn')
 assert.equal(f.ledger().floor,6);assert.equal(f.ledger().uncertain,1)
 f.turn(2);assert.equal((await f.tick()).empty,true);assert.equal(f.ledger().floor,12)
})
test('verified native compaction retains paired tool and attachment source references without raw payload',async t=>{
 const f=fixture(t);f.restart();f.begin(1);f.user(1);f.send('step/start',{turn:1,step:2});const call=f.send('tool/call',{turn:1,step:2,callId:'paired',name:'fixture_tool',arguments:'PRIVATE-ARGS'})
 const result=f.send('tool/result',{turn:1,step:2,message:{id:'image-result',role:'tool',source:{kind:'tool',callId:'paired'},toolCallId:'paired',isError:false,content:[{type:'image',attachment:{attachmentId:'PRIVATE-ATTACHMENT',mediaType:'image/png',bytes:22,width:2,height:2}},{type:'text',text:'PRIVATE-RESULT'}]}},'append')
 f.send('step/end',{turn:1,step:2});f.end(1);const assistant=f.log.find(e=>e.type==='assistant/message');const id='compacted-with-tool';f.send('compaction/start',{compactionId:id,turn:null});f.send('compaction/summary',{compactionId:id,shadowedRange:{start:1,end:assistant.seq},shadowedSeqs:[1,result.seq,assistant.seq]});const m={id,role:'user',source:{kind:'compact-checkpoint',compactionId:id},content:[{type:'text',text:'SUMMARY NOT ORIGINAL'}]};f.send('user/message',m,{op:'replace',startSeq:1,endSeq:assistant.seq});f.send('compaction/end',{compactionId:id,turn:null});f.rows.splice(0,f.rows.length,m)
 f.restart();await f.source.recoverPending();const b=f.source.nextPendingTurn(),r=b.sources.find(s=>s.kind==='tool-result');assert.equal(r.callSeq,call.seq);assert.equal(r.seq,result.seq);assert.equal(r.reportedError,false);assert.match(r.attachmentDigest,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(b),/PRIVATE-ARGS|PRIVATE-RESULT|PRIVATE-ATTACHMENT/)
 const projection=await f.source.readPendingTurn(b);assert.equal(projection.ok,true);assert.doesNotMatch(JSON.stringify(projection),/PRIVATE|fixture_tool|SUMMARY NOT ORIGINAL/)
})
test('same text with changed host attachment identity is not the same original source',async t=>{
 const f=fixture(t);f.restart();f.begin(1);const attachment={type:'image',attachment:{attachmentId:'original-attachment',mediaType:'image/png',bytes:22,width:2,height:2}},m={id:'u1',role:'user',source:{kind:'user'},content:[{type:'text',text:'这张图片'},attachment]};f.rows.push(m);f.send('user/message',m,'append');f.end(1)
 const b=f.source.nextPendingTurn();assert.match(b.sources[0].attachmentDigest,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(b),/original-attachment/);assert.equal((await f.source.readPendingTurn(b)).ok,true)
 attachment.attachment.attachmentId='different-attachment';assert.equal((await f.source.readPendingTurn(b)).reason,'source-unavailable')
})

test('native compaction then real queued memory, restart, exact compensation and fading keep scoped settlement truthful',async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true});f.restart();f.turn(1)
 assert.equal(f.source.status().recoveryEvidence.scopedSettlement,'pending')
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),true)
 nativeCompactFixture(f,1,3);f.restart();f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input));let models=0
 const r=await f.tick(()=>{models++;return JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]})},input=>m.memory.rememberCompletedExperience(input));assert.equal(r.persistence.queued,1);assert.equal(f.ledger().closedQueued.length,1);assert.equal(f.source.status().recoveryEvidence.scopedSettlement,'uncertain')
 f.restart();m.unblock();assert.equal((await m.coordinator.flush()).ok,true);assert.equal((await f.tick(()=>assert.fail('no second extraction after compensation'))).skipped,'no-new-turn');assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.source.status().recoveryEvidence.scopedSettlement,'settled');assert.equal(models,1)
 m.clock(stamp+2000*86400000);m.gateway.decay();f.restart();assert.equal((await f.tick(()=>assert.fail('no resurrection after fading'))).skipped,'no-new-turn');assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,0);assert.equal(f.ledger().closedAdmitted,1)
})


test('idle recovery reconciles a silent event gap before the next maintenance tick and consumes the exact history once',async t=>{
 const f=fixture(t);f.restart(); // capture genuine committed host events with the listener disconnected
 // Recreate a binding, then suppress only callback delivery while the host advances.
 const saved=f.agent.ctx.on;let fn;f.agent.ctx.on=(name,cb)=>{fn=cb;return saved(name,()=>{})};f.restart()
 f.turn(1);assert.equal(f.source.status().completedTurns,0);assert.equal(f.source.status().gapDetected,true)
 let calls=0;assert.equal((await f.tick(prompt=>{calls++;assert.match(prompt,/星星 1/);return '{"experiences":[]}'})).empty,true)
 assert.equal(calls,1);assert.equal(f.source.status().resumedCompletedTurns,1);assert.equal(f.ledger().floor,6);assert.equal((await f.tick(()=>assert.fail('duplicate replay'))).skipped,'no-new-turn');assert.equal(typeof fn,'function')
})

test('verified technical context in a real owner turn is excluded from both live and recovered memory evidence',async t=>{
 for(const historical of [false,true]){
  const f=fixture(t),m=realMemory(f,t);f.restart();if(historical)f.pause();f.begin(1);f.user(1)
  const sources=[{kind:'plugin:dsh-dafeiyu-life'},{kind:'runtime-context',form:'snapshot',sections:[{name:'runtime',text:'TECHNICAL ONLY'}]},{kind:'time-context',form:'snapshot',sections:[]},{kind:'model-selection',form:'notice',summary:'route change'}]
  for(const [i,source] of sources.entries()){const message={id:'technical-'+i,role:'user',source,content:[{type:'text',text:'TECHNICAL ONLY '+i}]};f.rows.push(message);f.send('user/message',message,'append')}
  f.end(1);if(historical)f.resume();let calls=0
  const result=await f.tick(prompt=>{calls++;assert.match(prompt,/星星 1/);assert.doesNotMatch(prompt,/TECHNICAL ONLY|route change/);return JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','7']}]})},input=>m.memory.rememberCompletedExperience(input))
  assert.equal(calls,1);assert.equal(result.admitted,1,JSON.stringify(result));assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,1);assert.equal(f.ledger().uncertain,0)
  f.restart();assert.equal((await f.tick(()=>assert.fail('never replay saved turn'))).skipped,'no-new-turn')
 }
})

test('technical context alone, delegated known kinds and unknown plugin sources cannot grant memory admission',async t=>{
 for(const historical of [false,true])for(const mode of ['no-owner','principal','unknown']){
  const f=fixture(t);f.restart();if(historical)f.pause();f.begin(1);if(mode!=='no-owner')f.user(1)
  const message={id:'technical',role:'user',source:mode==='principal'?{kind:'runtime-context',principal:'delegate'}:mode==='unknown'?{kind:'plugin:unknown'}:{kind:'time-context'},content:[{type:'text',text:'NOT HUMAN EVIDENCE'}]};f.rows.push(message);f.send('user/message',message,'append');f.end(1);f.turn(2);if(historical)f.resume()
  if(!historical)await f.tick(()=>assert.fail('not owner evidence'))
  assert.equal((await f.tick(prompt=>{assert.match(prompt,/星星 2/);assert.doesNotMatch(prompt,/NOT HUMAN EVIDENCE|星星 1/);return '{"experiences":[]}' })).empty,true);assert.equal(f.ledger().uncertain,1)
 }
})

// The original group fallback must run before the first durable writer, even
// when a later proposal only fails the writer's existing deterministic review.
for(const invalidFirst of [true,false])test(`group writer preflight preserves independent valid turn (invalidFirst=${invalidFirst})`,async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.turn(1);f.turn(2)
 const invalid=invalidFirst?1:2,valid=invalidFirst?2:1
 const proposal=n=>({kind:'mutual',text:summary,memory_kind:'learning',evidence:n===1?['1','3']:['7','9'],...(n===invalid?{tags:['token=fixture-secret']}: {})})
 let calls=0,writes=0
 const consumer=createMainSessionExperienceConsumer({source:f.source,groupPendingTurns:true,logger:{warn(){}},reviewCompletedExperience:input=>m.memory.reviewCompletedExperience(input),remember:input=>{writes++;return m.memory.rememberCompletedExperience(input)},invokeModel:async prompt=>{
  calls++;const turns=JSON.parse(prompt.match(/<conversation_data>(\[.*?\])<\/conversation_data>/s)[1]);const n=turns[0].id==='1'?1:2
  return JSON.stringify(calls===1?{groupComplete:true,experiences:[proposal(1),proposal(2)]}:{experiences:[proposal(n)]})
 }})
 const first=await consumer.tick();assert.equal(first.reason,'invalid-private-summary');assert.equal(writes,0);assert.equal(m.coordinator.status().pending,0);assert.equal(m.coordinator.status().completed,0);assert.equal(f.source.status().pendingCompletedTurns,2)
 const second=await consumer.tick(),third=await consumer.tick();assert.equal(second.ok,!invalidFirst);assert.equal(third.ok,invalidFirst);assert.equal(calls,3)
 assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u'+valid}).counts.clear,1)
 assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u'+invalid}).counts.clear,0)
 assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().uncertain,1)
 f.restart();assert.equal((await f.tick(()=>assert.fail('closed turns cannot replay'))).skipped,'no-new-turn')
})
test('preflight source loss cannot reopen a grouped decision or invoke a writer',async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.turn(1);f.turn(2)
 let reviews=0
 const consumer=createMainSessionExperienceConsumer({source:f.source,groupPendingTurns:true,logger:{warn(){}},reviewCompletedExperience:input=>{reviews++;const checked=m.memory.reviewCompletedExperience(input);f.p.epoch++;return checked},remember:()=>assert.fail('stale source cannot write'),invokeModel:()=>JSON.stringify({groupComplete:true,experiences:[{kind:'mutual',text:summary,evidence:['1','3']}]})})
 assert.equal((await consumer.tick()).reason,'source-changed');assert.equal(reviews,1);assert.equal(m.coordinator.status().completed,0);assert.equal(f.source.nextPendingTurn(),null)
})

for(const fail of [false,true])test(`valid grouped writer review preserves real ${fail?'queued':'saved'} receipts without a second model`,async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail});f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input));f.restart();f.turn(1);f.turn(2)
 let models=0,writes=0
 const consumer=createMainSessionExperienceConsumer({source:f.source,groupPendingTurns:true,logger:{warn(){}},reviewCompletedExperience:input=>m.memory.reviewCompletedExperience(input),remember:input=>{writes++;return m.memory.rememberCompletedExperience(input)},invokeModel:()=>{models++;return JSON.stringify({groupComplete:true,experiences:[{kind:'mutual',text:summary,evidence:['1','3']},{kind:'mutual',text:summary,evidence:['7','9']}]})}})
 const result=await consumer.tick();assert.equal(result.ok,true);assert.equal(result.admitted,2);assert.equal(result.persistence[fail?'queued':'saved'],2);assert.equal(models,1);assert.equal(writes,2)
 assert.equal(f.ledger().closedAdmitted,fail?0:2);assert.equal(f.ledger().uncertain,fail?2:0)
 if(fail){assert.equal(f.ledger().closedQueued.length,2);m.unblock();assert.equal((await m.coordinator.flush()).ok,true)}
 f.restart();assert.equal((await f.tick(()=>assert.fail('confirmed or queued writes must not replay'))).skipped,'no-new-turn');assert.equal(f.ledger().closedAdmitted,2);assert.equal(f.ledger().uncertain,0)
})

// §7.73: use the real owner projection, original model call, exact writer and
// durable authority. The quoted basis is transient evidence, not a new fact key.
for(const [mode,ownerText,basis,expected] of [
 ['correction','你怎么又忘了，我现在更喜欢纯音乐了呀？',{owner_id:'1',text:'我现在更喜欢纯音乐了'},true],
 ['old-wire','你怎么又忘了，我现在更喜欢纯音乐了呀？',undefined,false],
 ['pure-question','你还记得我最喜欢什么音乐吗？',{owner_id:'1',text:'我最喜欢什么音乐'},false],
 ['invented-quote','你还记得我最喜欢什么音乐吗？',{owner_id:'1',text:'我现在更喜欢纯音乐了'},false],
 ['assistant-quote','你怎么又忘了，我现在更喜欢纯音乐了呀？',{owner_id:'3',text:'我现在更喜欢纯音乐了'},false],
])test(`owner correction evidence is source-bound, not a question-shaped automatic veto (${mode})`,async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.begin(1);f.user(1,undefined,ownerText);f.end(1)
 const note='主人这次纠正了我对音乐偏好的理解，明确表达了更喜欢纯音乐的想法。';let models=0,writes=0
 const consumer=createMainSessionExperienceConsumer({source:f.source,groupPendingTurns:true,logger:{warn(){}},reviewCompletedExperience:input=>m.memory.reviewCompletedExperience(input),remember:input=>{writes++;return m.memory.rememberCompletedExperience(input)},invokeModel:prompt=>{models++;assert.match(prompt,/new_fact_basis/);return JSON.stringify({experiences:[{kind:'reported',text:note,evidence:['1'],...(basis?{new_fact_basis:basis}:{})}]})}})
 const r=await consumer.tick();assert.equal(r.ok,expected,JSON.stringify(r));assert.equal(models,1);assert.equal(writes,expected?1:0)
 const stored=m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'});assert.equal(stored.counts.clear,expected?1:0)
 const ledger=JSON.stringify(f.ledger());assert.doesNotMatch(ledger,/new_fact_basis|纯音乐/)
 if(expected){const row=JSON.parse(readFileSync(join(f.root,'life-memory','episodic.json'),'utf8')).episodes[0];assert.match(row.text,/更喜欢纯音乐/);assert.equal(Object.hasOwn(row,'newFactBasis'),false);assert.doesNotMatch(JSON.stringify(row),/你怎么又忘了/)}
 f.restart();assert.equal((await f.tick(()=>assert.fail('closed turn must not replay'))).skipped,'no-new-turn')
})

test('ordinary token discussion survives real extraction, storage, recall and private backup without expanding other domains',async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.begin(1);f.user(1,undefined,'我们讨论了大模型十亿 token 的计算成本与用量');f.end(1)
 const note='主人和我讨论了大模型 token 用量与计算成本之间的关系。';let models=0
 const r=await f.tick(prompt=>{models++;assert.match(prompt,/普通技术概念/);assert.match(prompt,/十亿 token/);return JSON.stringify({experiences:[{kind:'reported',text:note,evidence:['1'],tags:['token']}]})},input=>m.memory.rememberCompletedExperience(input))
 assert.equal(r.ok,true,JSON.stringify(r));assert.equal(models,1);assert.equal(r.persistence.saved,1)
 const rows=m.gateway.semanticCandidates({domain:'main-session',role:'owner',kinds:['experience'],limit:5});assert.equal(rows.length,1);assert.match(rows[0].summary,/token 用量/)
 assert.equal(m.gateway.ownerExperienceReviewCandidates({accountTag:tag,query:'token',mainSession:true}).length,1)
 assert.equal(m.gateway.ownerExperienceReviewCandidates({accountTag:tag,query:'token'}).length,0)
 assert.deepEqual(m.gateway.semanticCandidates({domain:'bili-explore',kinds:['experience']}),[])
 const backup=createLifeMemoryBackup(f.root);assert.match(backup.files['life-memory/episodic.json'],/token 用量/);restoreLifeMemoryBackup(f.root,backup)
 assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,1)
 f.restart();assert.equal((await f.tick(()=>assert.fail('saved technical experience must not replay'))).skipped,'no-new-turn')
})

for(const raw of ['access_token=fixture-secret','token：fixture-secret','Bearer fixture-only-secret','sk-fixture-0123456789','eyJfixture.payload.signature'])test(`credential-shaped owner input is rejected before model (${raw.split(/[=： ]/)[0]})`,async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.begin(1);f.user(1,undefined,'这是测试用凭据 '+raw);f.end(1)
 const r=await f.tick(()=>assert.fail('credentials must not reach model'),()=>assert.fail('must not write'));assert.equal(r.reason,'sensitive-turn');assert.equal(m.coordinator.status().pending,0);assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,0)
})

test('same-turn known-invalid summary does not discard independently reviewed valid proposal',async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.turn(1);let writes=0
 const consumer=createMainSessionExperienceConsumer({source:f.source,groupPendingTurns:true,logger:{warn(){}},reviewCompletedExperience:input=>m.memory.reviewCompletedExperience(input),remember:input=>{writes++;return m.memory.rememberCompletedExperience(input)},invokeModel:()=>JSON.stringify({experiences:[{kind:'reported',text:'我保存了 token=fixture-secret 供以后使用。',evidence:['1']},{kind:'mutual',text:summary,evidence:['1','3']}]})})
 const r=await consumer.tick();assert.equal(r.reason,'experience-not-admitted');assert.equal(r.rejected,1);assert.equal(r.persistence.saved,1);assert.equal(writes,1);assert.equal(f.ledger().closedAdmitted,0);assert.equal(f.ledger().uncertain,1)
 assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,1)
 f.restart();assert.equal((await f.tick(()=>assert.fail('partial turn must not replay'))).skipped,'no-new-turn')
})

test('real writer legacy deletion rejects only its proposal after first write; later valid experience still persists',async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.turn(1)
 const blocked='主人和我讨论了星星的观测记录方式和以前的学习体会。',last='主人和我交流了观察夜空时整理笔记的不同方式。'
 const old=m.memory.addManual(blocked);assert.equal(old.ok,true);assert.equal(m.memory.remove(old.id),true)
 let writes=0,models=0
 const consumer=createMainSessionExperienceConsumer({source:f.source,groupPendingTurns:true,logger:{warn(){}},reviewCompletedExperience:input=>m.memory.reviewCompletedExperience(input),remember:input=>{writes++;return m.memory.rememberCompletedExperience(input)},invokeModel:()=>{models++;return JSON.stringify({experiences:[summary,blocked,last].map(text=>({kind:'mutual',text,evidence:['1','3']}))})}})
 const r=await consumer.tick();assert.equal(r.reason,'experience-not-admitted',JSON.stringify(r));assert.equal(r.rejected,1);assert.equal(r.persistence.saved,2);assert.equal(writes,3);assert.equal(models,1)
 const rows=m.gateway.semanticCandidates({domain:'main-session',role:'owner',kinds:['experience'],limit:5});assert.equal(rows.length,2);assert.ok(rows.every(row=>!row.summary.includes(blocked)));assert.equal(f.ledger().uncertain,1)
 f.restart();assert.equal((await f.tick(()=>assert.fail('partial turn never replays'))).skipped,'no-new-turn')
})

test('independent grouped legacy rejection preserves later source, but does not settle the rejected source as complete',async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.turn(1);f.turn(2)
 const blocked='主人和我讨论了观测星星的学习经历，后来改变了自己的看法。';const old=m.memory.addManual(blocked);assert.equal(m.memory.remove(old.id),true)
 const consumer=createMainSessionExperienceConsumer({source:f.source,groupPendingTurns:true,logger:{warn(){}},reviewCompletedExperience:input=>m.memory.reviewCompletedExperience(input),remember:input=>m.memory.rememberCompletedExperience(input),invokeModel:()=>JSON.stringify({groupComplete:true,experiences:[{kind:'mutual',text:blocked,evidence:['1','3']},{kind:'mutual',text:summary,evidence:['7','9']}]})})
 const r=await consumer.tick();assert.equal(r.rejected,1);assert.equal(r.persistence.saved,1);assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().uncertain,1)
 assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,0);assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u2'}).counts.clear,1)
 f.restart();assert.equal((await f.tick(()=>assert.fail('closed group never replays'))).skipped,'no-new-turn')
})

test('ambiguous writer refusal never authorizes remaining independent writes or retries',async t=>{
 const f=fixture(t);f.restart();f.turn(1);let writes=0
 const r=await f.tick(()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,evidence:['1','3']},{kind:'mutual',text:'我和主人进一步交流了夜空观测的心得。',evidence:['1','3']}]}),()=>{writes++;return {ok:false,admitted:false}})
 assert.equal(r.reason,'experience-not-admitted');assert.equal(writes,1);assert.equal(f.ledger().uncertain,1)
 f.restart();assert.equal((await f.tick(()=>assert.fail('unknown receipt never replays'))).skipped,'no-new-turn')
})

test('independent rejection cannot settle its turn when another exact queued source is later confirmed',async t=>{
 const f=fixture(t),m=realMemory(f,t,{fail:true});f.setConfirm(input=>m.gateway.confirmMainSessionSettlements(input));f.restart();f.turn(1);f.turn(2)
 const blocked='主人和我讨论了观测星星的学习经历，后来改变了自己的看法。';const old=m.memory.addManual(blocked);assert.equal(m.memory.remove(old.id),true)
 const consumer=createMainSessionExperienceConsumer({source:f.source,groupPendingTurns:true,logger:{warn(){}},reviewCompletedExperience:input=>m.memory.reviewCompletedExperience(input),remember:input=>m.memory.rememberCompletedExperience(input),invokeModel:()=>JSON.stringify({groupComplete:true,experiences:[{kind:'mutual',text:blocked,evidence:['1','3']},{kind:'mutual',text:summary,evidence:['7','9']}]})})
 const r=await consumer.tick();assert.equal(r.rejected,1);assert.equal(r.persistence.queued,1);assert.equal(f.ledger().uncertain,2);assert.equal(f.ledger().closedQueued.length,1)
 f.restart();assert.equal((await f.tick(()=>assert.fail('never replay partial group'))).skipped,'no-new-turn');m.unblock();assert.equal((await m.coordinator.flush()).ok,true);assert.equal((await f.tick(()=>assert.fail('never replay compensated group'))).skipped,'no-new-turn');assert.equal(f.ledger().uncertain,1);assert.equal(f.ledger().closedAdmitted,1);assert.equal(f.ledger().closedQueued.length,0)
 assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,0);assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u2'}).counts.clear,1)
})

test('119/120/121 complete turns: transport-page bound does not cap whole verified history; restart and live arrival preserve replay cursor',async t=>{
 for(const count of [119,120,121]){
  const f=fixture(t);f.restart();f.pause()
  for(let n=1;n<=count;n++)f.turn(n)
  const pages=async(req,signal)=>{
   assert.equal(req.address.sessionId,'main');assert.equal(signal.aborted,false)
   const start=Math.max(0,req.beforeSeq-48)
   return {cursor:req.throughSeq,hasMore:start>0,records:f.log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}
  }
  f.setReader(pages);f.resume()
  const wanted=n=>async prompt=>{assert.match(prompt,new RegExp('星星 '+n+'(?![0-9])'));return '{"experiences":[]}'}
  assert.equal((await f.tick(wanted(1))).empty,true);assert.equal(f.ledger().floor,6)
  assert.equal(f.source.status().pendingCompletedTurns,count-1)
  assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),true)
  assert.equal((await f.tick(wanted(2))).empty,true);assert.equal(f.ledger().floor,12)
  f.restart();assert.equal((await f.tick(wanted(3))).empty,true);assert.equal(f.ledger().floor,18)
  f.turn(count+1);assert.equal((await f.tick(wanted(4))).empty,true);assert.equal(f.ledger().floor,24)
  assert.equal((await f.tick(wanted(5))).empty,true);assert.equal(f.ledger().floor,30)
 }
})

test('A9 fixed-cut history scan persists only reference fingerprints and resumes across restarts within the original page budget',async t=>{
 const f=fixture(t);f.restart();f.pause()
 for(let i=0;i<1010;i++)f.turn(i)
 f.resume()
 f.setReader(async(req,signal)=>{f.requests.push(req);assert.equal(req.address.sessionId,'main');assert.ok(!signal.aborted);const start=Math.max(0,req.beforeSeq-50);return {cursor:req.throughSeq,hasMore:start>0,records:f.log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}})
 await f.source.recoverPending()
 assert.equal(f.requests.length,120,'the first run uses the existing 120-page ceiling, not a larger scan')
 assert.equal(f.source.status().historyRecovery,'history-scan-pending')
 const first=f.ledger(),scan=first.scan
 assert.ok(scan);assert.equal(scan.cut,f.session.seq-1);assert.equal(scan.before,60);assert.equal(scan.events.length,6000);assert.equal(scan.pages.length,120)
 const checkpointText=JSON.stringify(scan)
 assert.match(checkpointText,/textDigest/);assert.doesNotMatch(checkpointText,/观察夜空的星星|我也喜欢观测星星/,'checkpoint stores digests and exact event references, never conversation bodies')
 f.restart();await f.source.recoverPending()
 assert.deepEqual(f.requests.slice(120).map(x=>x.beforeSeq),[60,10],'resume begins at the persisted cursor, not at the original cut')
 assert.equal(f.ledger().scan.complete,true,'the completed reference-only scan is durable until its replay floor advances')
 assert.equal(f.ledger().scan.before,0);assert.equal(f.source.status().historyRecovery,'covered');assert.equal(f.source.status().pendingCompletedTurns,1010)
 const reads=f.requests.length;f.restart();await f.source.recoverPending();assert.equal(f.requests.length,reads,'a restart after scan completion reuses the completed checkpoint without rescanning')
 const firstTurn=f.source.nextPendingTurn();assert.equal(firstTurn.fromSeq,0)
 const projected=await f.source.readPendingTurn(firstTurn);assert.match(projected.messages[0].text,/观察夜空的星星 0/);assert.match(projected.messages[1].text,/喜欢观测星星 0/)
 assert.equal(f.ledger().floor,0,'the floor does not advance across recovered, still-unsettled turns')
 assert.equal((await f.tick(async prompt=>{assert.match(prompt,/星星 0/);return '{"experiences":[]}'})).empty,true)
 assert.equal(f.ledger().floor,6,'the replay floor advances only after the first exact turn settles')
 assert.equal(f.ledger().scan.complete,true);assert.equal(f.ledger().scan.before,6);assert.equal(f.ledger().scan.events[0].seq,6,'the durable checkpoint trims only the settled prefix')
 const afterSettle=f.requests.length;f.restart();await f.source.recoverPending();assert.equal(f.requests.length,afterSettle,'settled-prefix trimming remains restartable without rereading older pages')
 assert.equal(f.ledger().scan.before,6);assert.equal(f.source.status().pendingCompletedTurns,1009)
})



test('multi-thousand-turn history checkpoints stay compressed, bounded, and resume over repeated restarts',async t=>{
 const f=fixture(t);f.restart();f.pause();for(let i=0;i<10000;i++)f.turn(i);f.resume()
 f.setReader(async(req,signal)=>{f.requests.push(req);assert.equal(signal.aborted,false);const start=Math.max(0,req.beforeSeq-50);return {cursor:req.throughSeq,hasMore:start>0,records:f.log.slice(start,req.beforeSeq).map(event=>({type:'event',event}))}})
 await f.source.recoverPending()
 const path=join(f.root,MAIN_SESSION_RECOVERY_FILE),stored=JSON.parse(readFileSync(path,'utf8'))
 assert.deepEqual(stored.scan,{encoding:'gzip-json-v1'},'the marker makes older readers fail closed instead of silently dropping the checkpoint')
 assert.equal(stored.scanStorage.encoding,'gzip-json-v1')
 assert.ok(readFileSync(path).length<4*1024*1024)
 assert.equal(f.ledger().scan.events.length,6000)
 assert.doesNotMatch(JSON.stringify(f.ledger()),/观察夜空的星星|我也喜欢观测星星/,'decompressed checkpoint still contains only digests and references')
 f.restart();await f.source.recoverPending();assert.equal(f.ledger().scan.complete,false);assert.equal(f.ledger().scan.events.length,12000)
 for(const expected of [18000,24000,30000,36000,42000,48000,54000]){f.restart();await f.source.recoverPending();assert.equal(f.ledger().scan.complete,false);assert.equal(f.ledger().scan.events.length,expected)}
 f.restart();await f.source.recoverPending();assert.equal(f.ledger().scan.complete,true);assert.equal(f.ledger().scan.events.length,60000);assert.equal(f.source.status().pendingCompletedTurns,10000)
 const finalStored=JSON.parse(readFileSync(path,'utf8')),expandedBytes=Buffer.byteLength(JSON.stringify(f.ledger().scan),'utf8')
 assert.ok(expandedBytes>3*1024*1024,'the completed history exceeds the former 3 MiB scan ceiling')
 assert.ok(Buffer.byteLength(finalStored.scanStorage.data,'utf8')<expandedBytes)
 assert.ok(readFileSync(path).length<4*1024*1024,'the compressed recovery file remains within its original 4 MiB file ceiling')
})

test('legacy plain checkpoints remain readable and are rewritten in bounded compressed form on the next ledger update',async t=>{
 const f=fixture(t);f.restart();f.pause();for(let i=0;i<1010;i++)f.turn(i);f.resume()
 f.setReader(async(req,signal)=>{f.requests.push(req);assert.equal(signal.aborted,false);const start=Math.max(0,req.beforeSeq-50);return {cursor:req.throughSeq,hasMore:start>0,records:f.log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}})
 await f.source.recoverPending();f.restart();await f.source.recoverPending();assert.equal(f.ledger().scan.complete,true)
 const path=join(f.root,MAIN_SESSION_RECOVERY_FILE),legacy=f.ledger();writeFileSync(path,JSON.stringify(legacy))
 f.restart();await f.source.recoverPending();const batch=f.source.nextPendingTurn();assert.ok(batch);assert.equal(f.source.finishPendingTurns([batch],['no-memory']),true)
 const stored=JSON.parse(readFileSync(path,'utf8'));assert.equal(stored.scanStorage.encoding,'gzip-json-v1');assert.deepEqual(stored.scan,{encoding:'gzip-json-v1'});assert.equal(f.ledger().floor,6)
})

test('corrupt compressed history checkpoint fails closed without rescanning or resetting the replay floor',async t=>{
 const f=fixture(t);f.restart();f.pause();for(let i=0;i<1010;i++)f.turn(i);f.resume()
 f.setReader(async(req,signal)=>{f.requests.push(req);assert.equal(signal.aborted,false);const start=Math.max(0,req.beforeSeq-50);return {cursor:req.throughSeq,hasMore:start>0,records:f.log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}})
 await f.source.recoverPending();const path=join(f.root,MAIN_SESSION_RECOVERY_FILE),raw=JSON.parse(readFileSync(path,'utf8')),before=f.requests.length
 raw.scanStorage.data=raw.scanStorage.data.slice(0,-4)+'AAAA';writeFileSync(path,JSON.stringify(raw))
 f.restart();await f.source.recoverPending();assert.equal(f.source.status().historyRecovery,'history-ledger-unavailable');assert.equal(f.requests.length,before);assert.equal(JSON.parse(readFileSync(path,'utf8')).scanStorage.data,raw.scanStorage.data)
})

test('A9 completed long-history checkpoint supports native compaction and exact post-compaction settlement without a full rescan',async t=>{
 const f=fixture(t);f.restart();f.pause();for(let i=0;i<1010;i++)f.turn(i);f.resume()
 f.setReader(async(req,signal)=>{f.requests.push(req);assert.equal(signal.aborted,false);const start=Math.max(0,req.beforeSeq-50);return {cursor:req.throughSeq,hasMore:start>0,records:f.log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}})
 await f.source.recoverPending();assert.equal(f.source.status().historyRecovery,'history-scan-pending')
 f.restart();await f.source.recoverPending()
 assert.equal(f.ledger().scan.complete,true);assert.equal(f.ledger().scan.pages.length,122);assert.equal(f.source.status().pendingCompletedTurns,1010)
 const ownerEvent=f.log.find(event=>event.seq===1),originalOwnerData=structuredClone(ownerEvent.data)
 ownerEvent.data={...ownerEvent.data,content:[{type:'text',text:'tampered after the durable scan'}]}
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),false,'a changed original host page invalidates the saved proof')
 ownerEvent.data=originalOwnerData
 const beforePreflight=f.requests.length
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),true,'native compaction can reuse the complete durable scan and verify the exact original message pages')
 assert.equal(f.requests.length-beforePreflight,122,'preflight rechecks only the pages containing pending owner/model messages, not a second full chronological scan')
 const oldCut=f.ledger().scan.cut,compactionId='large-native-compaction',shadowedSeqs=f.log.filter(event=>event.surfaceOp==='append').map(event=>event.seq),shadowedRange={start:shadowedSeqs[0],end:shadowedSeqs.at(-1)}
 f.send('compaction/start',{compactionId,turn:null})
 f.send('compaction/summary',{compactionId,shadowedRange,shadowedSeqs})
 const summary={id:compactionId,role:'user',source:{kind:'compact-checkpoint',compactionId},content:[{type:'text',text:'SUMMARY MUST NOT REPLACE ORIGINAL OWNER WORDS'}]}
 f.send('user/message',summary,{op:'replace',startSeq:shadowedRange.start,endSeq:shadowedRange.end})
 f.send('compaction/end',{compactionId,turn:null});f.rows.splice(0,f.rows.length,summary)
 f.restart();await f.source.recoverPending()
 assert.equal(f.source.status().pendingCompletedTurns,1010,'restart reconstructs all pending turns from the durable scan')
 const requestsBeforeRead=f.requests.length,batch=f.source.nextPendingTurn(),projection=await f.source.readPendingTurn(batch)
 assert.equal(projection.ok,true,projection.reason);assert.match(projection.messages[0].text,/观察夜空的星星 0/);assert.match(projection.messages[1].text,/我也喜欢观测星星 0/)
 assert.doesNotMatch(JSON.stringify(projection),/SUMMARY MUST NOT REPLACE/)
 assert.ok(f.requests.length-requestsBeforeRead<=2,'only the compaction tail and exact original source page are read')
 assert.doesNotMatch(JSON.stringify(f.ledger()),/观察夜空的星星|喜欢观测星星/,'durable recovery still stores references and digests, not transcript text')
 let modelCalls=0
 assert.equal((await f.tick(prompt=>{modelCalls++;assert.match(prompt,/观察夜空的星星 0/);assert.match(prompt,/我也喜欢观测星星 0/);assert.doesNotMatch(prompt,/SUMMARY MUST NOT REPLACE/);return '{"experiences":[]}'})).empty,true)
 assert.equal(modelCalls,1);assert.equal(f.ledger().floor,6,'the first exact original turn settles after native compaction')
})

test('A9 resumes pre-§7.103 partial checkpoint schema without resetting its saved cursor',async t=>{
 const f=fixture(t);f.restart();f.pause();for(let i=0;i<1010;i++)f.turn(i);f.resume()
 f.setReader(async(req,signal)=>{f.requests.push(req);assert.equal(signal.aborted,false);const start=Math.max(0,req.beforeSeq-50);return {cursor:req.throughSeq,hasMore:start>0,records:f.log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}})
 await f.source.recoverPending();const before=f.ledger().scan.before,legacy=f.ledger();delete legacy.scan.complete
 const {createHash}=await import('node:crypto');legacy.scan.digest=createHash('sha256').update(JSON.stringify([legacy.scan.policy,legacy.scan.scope,legacy.scan.floor,legacy.scan.cut,legacy.scan.before,legacy.scan.events,legacy.scan.pages])).digest('hex')
 writeFileSync(join(f.root,MAIN_SESSION_RECOVERY_FILE),JSON.stringify(legacy))
 f.restart();await f.source.recoverPending()
 assert.equal(f.requests[120].beforeSeq,before,'legacy checkpoint resumes from its exact prior beforeSeq')
 assert.equal(f.ledger().scan.complete,true,'the resumed legacy checkpoint is upgraded to the new complete reference-only format')
 assert.equal(f.source.status().historyRecovery,'covered')
})

test('A9 live arrivals after the fixed cut wait behind the recovered prefix, then scan only the uncovered tail',async t=>{
 const f=fixture(t);f.restart();f.pause();for(let i=0;i<1010;i++)f.turn(i);f.resume()
 f.setReader(async(req,signal)=>{f.requests.push(req);assert.equal(signal.aborted,false);const start=Math.max(0,req.beforeSeq-50);return {cursor:req.throughSeq,hasMore:start>0,records:f.log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}})
 await f.source.recoverPending();const fixedCut=f.ledger().scan.cut
 assert.equal(f.source.status().historyRecovery,'history-scan-pending')
 f.turn(1010)
 assert.equal(f.source.nextPendingTurn(),null,'a live post-cut turn cannot overtake an incomplete historical scan')
 await f.source.recoverPending()
 assert.equal(f.ledger().scan.complete,true);assert.equal(f.ledger().scan.cut,fixedCut)
 assert.equal(f.source.nextPendingTurn().fromSeq,0,'the oldest verified historical turn is first')
 assert.ok(f.source.pendingTurns().some(x=>x.fromSeq>fixedCut),'the live turn remains queued behind the fixed cut')
 while(f.source.pendingTurns().some(x=>x.throughSeq<=fixedCut)){
  const batch=f.source.pendingTurns().filter(x=>x.throughSeq<=fixedCut).slice(0,100)
  assert.ok(batch.length>0);assert.equal(f.source.finishPendingTurns(batch,batch.map(()=> 'no-memory')),true)
 }
 assert.equal(f.ledger().floor,fixedCut+1)
 assert.equal(f.source.nextPendingTurn(),null,'post-cut live turn waits for its own history slice')
 const requestsBeforeTail=f.requests.length
 await f.source.recoverPending()
 assert.equal(f.requests.length,requestsBeforeTail+1,'only the uncovered tail page is read; old 120 pages are not rescanned')
 const live=f.source.nextPendingTurn();assert.ok(live);const projected=await f.source.readPendingTurn(live)
 assert.match(projected.messages[0].text,/观察夜空的星星 1010/)
})

test('A9 checkpoint fingerprint corruption remains fail-closed and never resets the saved floor',async t=>{
 const f=fixture(t);f.restart();f.pause();for(let i=0;i<1010;i++)f.turn(i);f.resume()
 f.setReader(async(req,signal)=>{f.requests.push(req);assert.ok(!signal.aborted);const start=Math.max(0,req.beforeSeq-50);return {cursor:req.throughSeq,hasMore:start>0,records:f.log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}})
 await f.source.recoverPending();const before=f.ledger();assert.ok(before.scan);const corrupted={...before,scan:{...before.scan,digest:'f'.repeat(64)}}
 writeFileSync(join(f.root,MAIN_SESSION_RECOVERY_FILE),JSON.stringify(corrupted))
 const reads=f.requests.length;f.restart();await f.source.recoverPending()
 assert.equal(f.requests.length,reads,'invalid checkpoint is rejected before another host page is requested')
 assert.equal(f.source.status().historyRecovery,'history-ledger-unavailable')
 assert.equal(f.ledger().floor,before.floor,'the old floor is not advanced or reset')
 assert.equal(f.ledger().scan.digest,'f'.repeat(64),'corrupt evidence is not silently overwritten')
})

test('replacement in a newer page suppresses an older turn before large-backlog replay',async t=>{
 const f=fixture(t);f.restart();f.pause()
 for(let n=1;n<=121;n++)f.turn(n)
 // The later replacement invalidates the first owner message; no stale text admitted.
 f.send('system/message',{message:{id:'replace-first'}},{op:'replace',startSeq:1,endSeq:1})
 f.setReader(async(req,signal)=>{
  assert.equal(signal.aborted,false);const start=Math.max(0,req.beforeSeq-48)
  return {cursor:req.throughSeq,hasMore:start>0,records:f.log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}
 })
 f.resume()
 const result=await f.tick(async prompt=>{assert.doesNotMatch(prompt,/星星 1(?![0-9])/);assert.match(prompt,/星星 2(?![0-9])/);return '{"experiences":[]}'})
 assert.equal(result.empty,true);assert.equal(f.ledger().floor,12)
 assert.equal(f.ledger().uncertain,1)
})

test('A9 compaction preflight accepts a verified live tail on a page straddling the saved cut, then settles original text across repeated native compactions',async t=>{
 const f=fixture(t),m=realMemory(f,t);f.restart();f.pause()
 for(let i=0;i<142;i++)f.turn(i)
 f.resume()
 f.setReader(async(req,signal)=>{f.requests.push(req);assert.equal(signal.aborted,false);const start=Math.max(0,req.beforeSeq-7);return {cursor:req.throughSeq,hasMore:start>0,records:f.log.slice(start,req.beforeSeq).map(event=>({type:'event',event}))}})
 await f.source.recoverPending()
 const fixedCut=f.ledger().scan.cut
 f.turn(142)
 await f.source.recoverPending()
 assert.equal(f.ledger().scan.complete,true);assert.equal(f.source.pendingTurns().length,143)
 assert.equal(f.source.pendingTurns().at(-1).fromSeq,fixedCut+1)
 assert.equal(f.source.nextPendingTurn().fromSeq,0)
 // The final host page includes one old event, already covered by the
 // checkpoint. It must not be mistaken for part of the new tail page.
 const tailOwner=f.log.find(e=>e.seq===fixedCut+2),tailData=structuredClone(tailOwner.data)
 tailOwner.data.content=[{type:'text',text:'tampered tail owner text'}]
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),false)
 tailOwner.data=tailData
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),true)
 const compact=(seqs,id)=>{
  const range={start:seqs[0],end:seqs.at(-1)}
  f.send('compaction/start',{compactionId:id,turn:null})
  f.send('compaction/summary',{compactionId:id,shadowedRange:range,shadowedSeqs:seqs})
  const message={id,role:'user',source:{kind:'compact-checkpoint',compactionId:id},content:[{type:'text',text:'SUMMARY NOT ORIGINAL'}]}
  const event=f.send('user/message',message,{op:'replace',startSeq:range.start,endSeq:range.end})
  f.send('compaction/end',{compactionId:id,turn:null});f.rows.splice(0,f.rows.length,message)
  return event.seq
 }
 const {createMainSessionCompactor}=await import('../lib/main-session-compaction.mjs')
 f.agent.id='main';f.agent.status='idle'
 let first,nativeCalls=0,tokens=240000,clock=stamp
 const compactor=createMainSessionCompactor({now:()=>clock,getPolicy:()=>({id:'main',allowed:true,historyRequired:true}),getAgent:()=>f.agent,getServices:()=>({
  verifyHistory:(session,signal)=>f.source.verifyCompactionHistory(session,signal),tokenMeter:{measure:()=>({totalTokens:tokens})},
  compaction:{compactNow:()=>{nativeCalls++;if(nativeCalls===1)first=compact(f.log.filter(e=>e.surfaceOp==='append').map(e=>e.seq),'native-first')
   else compact([first,f.session.seq-5,f.session.seq-3],'native-second')
   tokens=29000;return {summary:'native'}}}
 })})
 t.after(()=>compactor.stop())
 await compactor.check();assert.equal(compactor.status().phase,'settled');assert.equal(nativeCalls,1)
 f.restart();await f.source.recoverPending()
 let models=0,writes=0
 const settle=async n=>f.tick(prompt=>{
  models++;assert.match(prompt,new RegExp('星星 '+n+'(?![0-9])'));assert.doesNotMatch(prompt,/SUMMARY NOT ORIGINAL/)
  return JSON.stringify({experiences:[{kind:'mutual',text:summary+' '+n,memory_kind:'learning',evidence:[String(6*n+1),String(6*n+3)]}]})
 },input=>{writes++;return m.memory.rememberCompletedExperience(input)})
 assert.equal((await settle(0)).admitted,1);assert.equal(f.ledger().floor,6)
 f.turn(143)
 assert.equal(await f.source.verifyCompactionHistory(f.session,new AbortController().signal),true)
 clock+=301000;tokens=240000
 await compactor.check();assert.equal(compactor.status().phase,'settled');assert.equal(nativeCalls,2)
 f.restart();await f.source.recoverPending()
 assert.equal((await settle(1)).admitted,1);assert.equal(f.ledger().floor,12)
 assert.equal(models,2);assert.equal(writes,2);assert.equal(f.ledger().closedAdmitted,2)
 assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u0'}).counts.clear,1)
 assert.equal(m.gateway.inspectMainSessionSource({accountTag:tag,sessionId:'main',messageId:'u1'}).counts.clear,1)
 assert.doesNotMatch(JSON.stringify(f.ledger()),/SUMMARY NOT ORIGINAL|观察夜空的星星/)
})


test('A9 grouped automatic settlement closes the last verified prefix before admitting a post-cut live turn',async t=>{
 const f=fixture(t);f.restart();f.pause()
 for(let i=0;i<61;i++)f.turn(i)
 f.resume()
 await f.source.recoverPending()
 const cut=f.ledger().scan.cut
 assert.equal(f.source.status().historyRecovery,'history-scan-pending')
 f.turn(61)
 await f.source.recoverPending()
 assert.equal(f.ledger().scan.complete,true)
 // Advance the already validated test prefix, leaving the last two old turns
 // and one live turn. The rest exercises the actual grouped consumer.
 const prior=f.source.pendingTurns().slice(0,59)
 assert.equal(f.source.finishPendingTurns(prior,prior.map(()=> 'no-memory')),true)
 assert.deepEqual(f.source.pendingTurns().map(b=>b.turn),[59,60,61])
 let models=0
 const old=await f.tick(prompt=>{models++;assert.match(prompt,/星星 59/);assert.match(prompt,/星星 60/);assert.doesNotMatch(prompt,/星星 61/);return '{"groupComplete":true,"experiences":[]}'},undefined,true)
 assert.equal(old.empty,true,JSON.stringify(old))
 assert.equal(f.ledger().floor,cut+1)
 assert.equal(f.source.nextPendingTurn(),null,'the new tail still requires its own verification')
 const live=await f.tick(prompt=>{models++;assert.match(prompt,/星星 61/);assert.doesNotMatch(prompt,/星星 59|星星 60/);return '{"experiences":[]}'},undefined,true)
 assert.equal(live.empty,true,JSON.stringify(live));assert.equal(models,2);assert.equal(f.ledger().floor,f.session.seq)
 assert.equal(f.ledger().closedNoMemory,62);assert.equal(f.ledger().uncertain,0)
 f.restart();assert.equal((await f.tick(()=>assert.fail('no settled turn may replay'))).skipped,'no-new-turn')
})

test('settled recovered owner references reach original same-source memory lookup without replacing live observation',async t=>{
 const f=fixture(t);f.p.accountTag='';const m=realMemory(f,t);f.restart();f.pause();f.turn(1);f.resume()
 assert.deepEqual(f.source.recoveredOwnerSources(),[])
 const r=await f.tick(()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]}),input=>m.memory.rememberCompletedExperience(input))
 assert.equal(r.persistence.saved,1,JSON.stringify(r));const refs=f.source.recoveredOwnerSources();assert.equal(refs.length,1)
 assert.equal(m.gateway.sameSourceExperienceCandidates({accountTag:'',sources:refs})[0].summary,summary)
 f.turn(2);assert.deepEqual(f.source.recoveredOwnerSources(),refs);assert.ok(f.source.latestSources().some(x=>x.messageId==='u2'))
 f.p.epoch++;assert.deepEqual(f.source.recoveredOwnerSources(),[])
})
test('queued recovered owner references are not exposed as settled',async t=>{
 const f=fixture(t);f.p.accountTag='';const m=realMemory(f,t,{fail:true});f.restart();f.pause();f.turn(1);f.resume()
 const r=await f.tick(()=>JSON.stringify({experiences:[{kind:'mutual',text:summary,memory_kind:'learning',evidence:['1','3']}]}),input=>m.memory.rememberCompletedExperience(input))
 assert.equal(r.persistence.queued,1);assert.deepEqual(f.source.recoveredOwnerSources(),[])
})
