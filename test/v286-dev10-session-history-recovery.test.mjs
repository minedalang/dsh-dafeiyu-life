import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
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
 let source,readPage,requests=[]
 const send=(type,data,surfaceOp)=>{const e={type,data,seq:session.seq++,time:stamp+session.seq,surfaceOp};log.push(structuredClone(e));for(const fn of listeners)fn(session,e);return e}
 const begin=n=>send('turn/start',{turn:n})
 const user=(n,principal)=>{const m={id:'u'+n,role:'user',source:{kind:'user',...(principal?{principal}:{})},content:[{type:'text',text:'观察夜空的星星 '+n}]};rows.push(m);return send('user/message',m,'append')}
 const end=n=>{send('step/start',{turn:n,step:0});const m={id:'a'+n,role:'assistant',source:{kind:'model'},content:[{type:'text',text:'我也喜欢观测星星 '+n}]};rows.push(m);send('assistant/message',{turn:n,step:0,message:m},'append');send('step/end',{turn:n,step:0});return send('turn/end',{turn:n,reason:{kind:'completed'}})}
 const turn=(n,principal)=>{begin(n);user(n,principal);end(n)}
 const defaultPage=async(req,signal)=>{requests.push(req);assert.equal(req.address.sessionId,'main');assert.ok(!signal.aborted);const start=Math.max(0,req.beforeSeq-3);return {cursor:req.throughSeq,hasMore:start>0,records:log.filter(e=>e.seq>=start&&e.seq<req.beforeSeq).map(event=>({type:'event',event}))}}
 readPage=defaultPage
 const ledger=()=>JSON.parse(readFileSync(join(root,MAIN_SESSION_RECOVERY_FILE),'utf8'))
 const restart=()=>{source?.stop();source=createMainSessionSource({getPolicy:()=>p,getAgent:()=>agent,recovery:createMainSessionRecovery({dataDir:root}),readHistoryPage:(...args)=>readPage(...args)});source.refresh();return source}
 const pause=()=>{p.allowed=false;p.pausedByMaster=true;source.refresh()}
 const resume=()=>{p.allowed=true;p.pausedByMaster=false;source.refresh()}
 const tick=(invokeModel=async()=>'{"experiences":[]}',remember=()=>assert.fail('unexpected write'),groupPendingTurns=false)=>createMainSessionExperienceConsumer({source,invokeModel,remember,groupPendingTurns,logger:{warn(){}}}).tick()
 return {root,log,rows,session,agent,p,send,turn,begin,user,end,requests,defaultPage,setReader:v=>{readPage=v},ledger,restart,pause,resume,tick,get source(){return source}}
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
 f.restart();f.resume();assert.equal((await f.tick(async prompt=>{assert.doesNotMatch(prompt,/星星 1/);assert.match(prompt,/星星 2/);return '{"experiences":[]}' })).empty,true);assert.equal(f.ledger().fences.length,0)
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
 const g=fixture(t);g.restart();g.pause();g.turn(1);g.resume();g.setReader(()=>{throw Error('unsupported')});assert.equal((await g.tick()).skipped,'no-new-turn');g.turn(2);assert.equal((await g.tick(async prompt=>{assert.doesNotMatch(prompt,/星星 1/);return '{"experiences":[]}' })).empty,true)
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
