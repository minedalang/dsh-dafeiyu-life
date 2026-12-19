import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createDmLifeInbox} from '../lib/dm-life-inbox.mjs'
import {createDmDetailQueue} from '../lib/dm-detail-queue.mjs'
import {createDmPollCursor} from '../lib/dm-poll-cursor.mjs'
import {createDmAutoReply} from '../lib/dm-autoreply.mjs'
import {collectDmInbox} from '../lib/dm-inbox.mjs'
import {createPrivateConversationExperiences} from '../lib/private-conversation-experiences.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'

const clock=1800000000000,scope={tag:'0123456789abcdef',generation:1},uid='224',own='912'
const row={uid,unread:1,lastTs:clock/1000}
const remote={fromMe:false,key:'fixture',ts:clock,text:'本次真实交流关于星空观测方法',kind:1}
const dir=t=>{const d=fs.mkdtempSync(join(tmpdir(),'dsh-durable-handoff-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d}
const quiet={warn(){},error(){}}
const ioError=()=>Object.assign(Error('fixture fsync failure'),{code:'EIO'})
// Observe actual file descriptors, not a fake ledger or substitute filesystem.
function faultIO(t,match){
 const open=fs.openSync,sync=fs.fsyncSync,close=fs.closeSync,asyncOpen=fs.promises.open
 const paths=new Map(),seen=[]
 let active=false,failed=0
 function intercept(p){seen.push(String(p));if(active&&match(String(p))){failed++;throw ioError()}}
 fs.openSync=function(path,...args){const fd=open.call(this,path,...args);paths.set(fd,String(path));return fd}
 fs.fsyncSync=function(fd){intercept(paths.get(fd));return sync.call(this,fd)}
 fs.closeSync=function(fd){paths.delete(fd);return close.call(this,fd)}
 fs.promises.open=async function(path,...args){const handle=await asyncOpen.call(this,path,...args),sync=handle.sync.bind(handle);handle.sync=async()=>{intercept(path);return sync()};return handle}
 syncBuiltinESMExports()
 t.after(()=>{fs.openSync=open;fs.fsyncSync=sync;fs.closeSync=close;fs.promises.open=asyncOpen;syncBuiltinESMExports()})
 return {enable:()=>active=true,disable:()=>active=false,failed:()=>failed,seen}
}
test('DM continuation observation is atomic in memory as well as on disk after failed flush',t=>{
 const d=dir(t),make=()=>createDmLifeInbox({dataDir:d,now:()=>clock}),a=make()
 const io=faultIO(t,p=>p.includes('dm-life-inbox.json.')&&p.endsWith('.tmp'))
 const rows=[{uid,id:'fixture',time:clock,text:remote.text}]
 io.enable();assert.throws(()=>a.observe(rows),/fixture fsync failure/)
 assert.equal(io.failed(),1);assert.equal(make().has(uid,'fixture'),false)
 io.disable();a.observe(rows);assert.equal(make().has(uid,'fixture'),true)
 assert.equal(JSON.parse(fs.readFileSync(join(d,'dm-life-inbox.json'))).rows.length,1)
 assert.doesNotMatch(fs.readFileSync(join(d,'dm-life-inbox.json'),'utf8'),/星空/)
})
test('DM continuation capacity rejection does not retain uncommitted partial admission in memory',t=>{
 const d=dir(t),file=join(d,'dm-life-inbox.json')
 const old=Array.from({length:2499},(_,i)=>({uid,id:'old'+i,sourceAt:clock,at:clock,status:'pending',retryAt:0,attempts:0}))
 fs.writeFileSync(file,JSON.stringify({version:1,rows:old}))
 const a=createDmLifeInbox({dataDir:d,now:()=>clock})
 assert.throws(()=>a.observe([{uid,id:'first',time:clock},{uid,id:'second',time:clock}]),/账本已满/)
 assert.equal(a.has(uid,'first'),false)
 assert.deepEqual(JSON.parse(fs.readFileSync(file)),{version:1,rows:old})
 a.observe([{uid,id:'first',time:clock}])
 assert.equal(createDmLifeInbox({dataDir:d,now:()=>clock}).has(uid,'first'),true)
})
test('visible Life continuation reservation remains unconfirmed until its directory flush succeeds',{skip:process.platform==='win32'},t=>{
 const d=dir(t),make=()=>createDmLifeInbox({dataDir:d,now:()=>clock}),a=make()
 a.observe([{uid,id:'fixture',time:clock}])
 const io=faultIO(t,p=>p===d)
 io.enable();assert.throws(()=>a.uncertain(uid,'fixture'),/fixture fsync failure/)
 assert.throws(()=>a.isUncertain(uid,'fixture'),/fixture fsync failure/)
 assert.equal(make().isUncertain(uid,'fixture'),true)
 io.disable();assert.equal(a.isUncertain(uid,'fixture'),true)
 assert.equal(a.eligible(uid,'fixture'),false)
 assert.equal(make().isUncertain(uid,'fixture'),true)
})
test('verified discovery survives uncertain directory durability before advancing discovery cursor', {skip:process.platform==='win32'},t=>{
 const d=dir(t),q=createDmDetailQueue({dataDir:d,now:()=>clock}),io=faultIO(t,p=>p===d)
 io.enable();assert.throws(()=>q.mergeIncremental(scope,[row]),/fixture fsync failure/)
 assert.equal(io.failed(),1)
 assert.equal(createDmDetailQueue({dataDir:d,now:()=>clock}).hasPending(uid),true)
 assert.throws(()=>q.commitDiscoveryCursor(scope,clock/1000),/fixture fsync failure/)
 assert.equal(createDmDetailQueue({dataDir:d,now:()=>clock}).readDiscoveryCursor(scope),null)
 io.disable();q.mergeIncremental(scope,[row]);q.commitDiscoveryCursor(scope,clock/1000)
 const reopened=createDmDetailQueue({dataDir:d,now:()=>clock})
 assert.deepEqual(reopened.getSnapshot(scope).sessions,[row]);assert.equal(reopened.readDiscoveryCursor(scope),clock/1000)
})
test('partial discovery gap survives uncertain directory durability and cannot advance the old cursor',{skip:process.platform==='win32'},t=>{
 const d=dir(t),q=createDmDetailQueue({dataDir:d,now:()=>clock})
 q.commitDiscoveryCursor(scope,100)
 const io=faultIO(t,p=>p===d)
 io.enable();assert.throws(()=>q.markFullDiscoveryGap(scope),/fixture fsync failure/)
 assert.equal(createDmDetailQueue({dataDir:d}).hasFullDiscoveryGap(scope),true)
 assert.throws(()=>q.commitDiscoveryCursor(scope,200),/fixture fsync failure/)
 assert.equal(createDmDetailQueue({dataDir:d}).readDiscoveryCursor(scope),100)
 io.disable();assert.equal(q.hasFullDiscoveryGap(scope),true)
 assert.equal(q.commitDiscoveryCursor(scope,200),false)
 const snapshot=q.setSnapshot(scope,2,[]);snapshot.listCursor=200
 assert.equal(q.finishFullDiscovery(scope,2,snapshot.version),true)
 assert.equal(createDmDetailQueue({dataDir:d}).hasFullDiscoveryGap(scope),false)
 assert.equal(createDmDetailQueue({dataDir:d}).readDiscoveryCursor(scope),200)
})
test('cursor failure does not drop durable discovery; restart reconciles the same inbound without a second decision',async t=>{
 const d=dir(t),io=faultIO(t,p=>p.includes('dm-poll-cursor.json.')&&p.endsWith('.tmp'))
 let q,c,engine,decisions=0,settles=0,rows=[]
 const make=()=>{
  q=createDmDetailQueue({dataDir:d,now:()=>clock});c=createDmPollCursor({dataDir:d,now:()=>clock})
  engine=createDmAutoReply({dataDir:d,selfUid:own,now:()=>clock,getConfig:()=>({enabled:true,whitelist:[uid],whitelistCooldownSeconds:0,p6Enabled:false}),
   fetchIncoming:async({onScanProgress,onConversation})=>{c.discard();q.beginCompletionBatch(scope);const snap=q.getSnapshot(scope)??q.setSnapshot(scope,1,[]);return collectDmInbox({sessions:snap.sessions,ownUid:own,detailQueue:q,stageQueueCompletion:true,now:()=>clock,readConversation:async()=>rows,onRead:c.observed,onConversation,onScanProgress:p=>onScanProgress({...p,incrementalDiscovery:snap.incremental===true}),logger:quiet})},
   generateReply:async()=>{decisions++;return {action:'skip',messages:[]}},send:async()=>assert.fail('skip never sends'),
   onScanSettled:()=>{c.commit();q.commitCompleted(scope);settles++},logger:quiet})
 }
 make();assert.equal((await engine.poll()).initialized,true)
 q.mergeIncremental(scope,[row]);rows=[remote]
 io.enable();const failure=await engine.poll();assert.match(failure.error,/fixture fsync failure/)
 assert.equal(decisions,1);assert.equal(settles,1)
 assert.equal(createDmDetailQueue({dataDir:d,now:()=>clock}).hasPending(uid),true)
 assert.equal(createDmPollCursor({dataDir:d,now:()=>clock}).shouldRead(row,{initializing:true}),true)
 io.disable();make();assert.equal((await engine.poll()).ok,true)
 assert.equal(decisions,1);assert.equal(settles,2);assert.equal(q.hasPending(uid),false)
})
test('ordinary DM state reservation file flush failure prevents sender invocation',async t=>{
 const d=dir(t);let rows=[],sent=0,decided=0
 const io=faultIO(t,p=>p.includes('dm-autoreply-state.')&&p.endsWith('.tmp')&&JSON.parse(fs.readFileSync(p,'utf8')).people[uid]?.seenDispositions?.some(x=>x.status==='send-reserved'))
 const engine=createDmAutoReply({dataDir:d,selfUid:own,now:()=>clock,getConfig:()=>({enabled:true,whitelist:[uid],whitelistCooldownSeconds:0,p6Enabled:false}),fetchIncoming:async()=>rows,
  generateReply:async()=>{decided++;return '我记得这次交流的内容。'},send:async()=>{sent++;return {ok:true}},logger:quiet})
 assert.equal((await engine.poll()).initialized,true)
 rows=[{senderUid:uid,messageId:uid+':fixture',timestampMs:clock,incoming:true,text:remote.text}]
 io.enable();await engine.poll();assert.ok(io.failed()>0);assert.equal(sent,0);assert.equal(decided,1)
})

test('private conversation claim flush failure never invokes extraction; same live worker can recover claim',async t=>{
 const d=dir(t),io=faultIO(t,p=>process.platform==='win32'?p.includes('private-conversation-buffer.json.')&&p.endsWith('.tmp'):p===join(d,'life-memory'))
 let models=0
 const worker=createPrivateConversationExperiences({dataDir:d,now:()=>clock,getAccountTag:()=>scope.tag,invokeModel:async()=>{models++;return '{"experiences":[]}'},recordEvents:async()=>assert.fail('empty extraction never writes an experience'),logger:quiet})
 await worker.observe({uid,eventId:'fixture',text:remote.text});await worker.markSettled({uid})
 io.enable();await assert.rejects(worker.tick(),/fixture fsync failure/)
 assert.equal(models,0);assert.equal(worker.status().pendingMessages,1)
 io.disable();await worker.tick();if(!models)await worker.tick()
 assert.equal(models,1);assert.equal(worker.status().pendingMessages,0)
})
test('private experience final directory failure retries settlement without a second model or write',{skip:process.platform==='win32'},async t=>{
 const d=dir(t),io=faultIO(t,p=>p===join(d,'life-memory'))
 let models=0,writes=0
 const getConfig=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryAutoBili:true,mainSessionReflectionAuto:true})
 const deps={dataDir:d,getConfig,getAccountTag:()=>scope.tag,now:()=>clock,logger:quiet}
 const gateway=createLifeMemoryGateway(deps);t.after(()=>gateway.close())
 const reflection=createLifeReflection({...deps,memoryGateway:gateway,invokeModel:async()=>assert.fail('admission never runs reflection'),commitMemories:()=>assert.fail('admission never writes long-term memory')})
 const coordinator=createLifeMemoryCoordinator({...deps,memoryGateway:gateway,lifeReflection:reflection})
 const worker=createPrivateConversationExperiences({dataDir:d,now:()=>clock,getAccountTag:()=>scope.tag,
  invokeModel:async prompt=>{models++;const evidence=JSON.parse(prompt.match(/<conversation_data>(\[.*?\])<\/conversation_data>/s)[1]).map(x=>x.id);return JSON.stringify({experiences:[{kind:'reported',text:'对方在这次交流中提到了星空观测的实际方法。',evidence}]})},
  recordEvents:async(rows,options)=>{writes++;const receipt=await coordinator.recordEvents(rows,options);assert.equal(receipt.admitted,true);assert.equal(receipt.pending,0);io.enable();return receipt},logger:quiet})
 await worker.observe({uid,eventId:'fixture',text:remote.text});await worker.markSettled({uid})
 await assert.rejects(worker.tick(),/fixture fsync failure/);assert.equal(models,1);assert.equal(writes,1)
 io.disable()
 const concurrent=createPrivateConversationExperiences({...deps,invokeModel:async()=>assert.fail('new segment is not extracted yet'),recordEvents:async()=>assert.fail('new segment is not settled yet')})
 await concurrent.observe({uid,eventId:'second',text:'另一场独立的交流'})
 const recovered=await worker.tick();assert.equal(recovered.processed,1);assert.equal(recovered.created,1)
 assert.equal(models,1);assert.equal(writes,1);assert.equal(worker.status().pendingMessages,1)
 assert.match(fs.readFileSync(worker.file,'utf8'),/另一场独立的交流/)
 assert.doesNotMatch(fs.readFileSync(worker.file,'utf8'),/本次真实交流/)
 assert.equal(reflection.list('all').length,1)
 assert.ok(gateway.recall({query:'星空观测',domain:'bili-dm',role:'friend',actorUid:uid}).some(x=>x.summary.includes('星空观测')))
 assert.equal(gateway.recall({query:'星空观测',domain:'bili-dm',role:'friend',actorUid:'999'}).length,0)
})
