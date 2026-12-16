import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {PRIVATE_CONVERSATION_MAX_SEGMENTS} from '../lib/private-conversation-limits.mjs'
import {createMainSessionSource} from '../lib/main-session-source.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {mainSessionSourceIdentity} from '../lib/life-general-experience.mjs'
import {createMainSessionExperienceConsumer,createPrivateConversationExperiences} from '../lib/private-conversation-experiences.mjs'

const stamp=1780000000000
function host(id='main',seq=20){
 const listeners=new Map(),session={id,seq}
 // No old synchronous history API or on-disk access is available.
 const agent={id:'session-'+id,session,status:'idle',followup:async()=>{},ctx:{on(name,handler){
  let rows=listeners.get(name);if(!rows)listeners.set(name,rows=new Set());rows.add(handler);return ()=>rows.delete(handler)
 }}}
 const send=(type,data,surfaceOp)=>{
  const e=Object.freeze({type,data,seq:session.seq++,time:stamp+session.seq,...(surfaceOp===undefined?{}:{surfaceOp})})
  for(const fn of listeners.get('session/event')||[])fn(session,e)
  return e
 }
 return {agent,session,listeners,send,begin:()=>send('turn/start',{turn:4}),step:()=>send('step/start',{turn:4,step:2}),end:reason=>send('turn/end',{turn:4,reason:{kind:reason}}),
  user:(id='human',kind='user',op='append')=>send('user/message',{id,role:'user',source:{kind},content:[{type:'text',text:'PRIVATE-MESSAGE'}]},op),
  assistant:(id='reply',interrupted=false)=>send('assistant/message',{turn:4,step:2,interrupted,message:{id,role:'assistant',source:{kind:'model'},content:[{type:'text',text:'PRIVATE-REPLY'}]}},'append'),
  call:(id='call')=>send('tool/call',{turn:4,step:2,callId:id,name:'fixture_tool',arguments:'PRIVATE-ARGS'}),
  result:(id='call',{role='tool',error=false,op='append',step=2,callId=id}={})=>send('tool/result',{turn:4,step,message:{id:'r-'+id,role,source:{kind:'tool',callId:id},...(role==='tool'?{toolCallId:callId}:{}),isError:error,content:[{type:'text',text:'PRIVATE-RESULT'}]},meta:'PRIVATE-META'},op)}
}
function fixture(){
 const h=host(),p={id:'main',allowed:true,revision:3,epoch:1,accountTag:'0123456789abcdef'},sources=[]
 let agent=h.agent
 const source=createMainSessionSource({getPolicy:()=>p,getAgent:()=>agent,onSource:row=>sources.push(row)})
 source.refresh()
 return {h,p,source,sources,setAgent:v=>{agent=v}}
}
test('committed host records preserve exact source sequence, identity, timestamp and call correlation without copying payload',()=>{
 const {h,source,sources}=fixture()
 assert.equal(source.status().fromSeq,20);assert.equal(source.status().settlement,'not-implemented')
 h.begin();const u=h.user();h.user('injected','plugin:dafeiyu');h.user('summary','user',{op:'replace',startSeq:0,endSeq:1})
 h.step();const a=h.assistant();h.assistant('partial',true)
 h.call('one');const call=h.call('two');h.result('one',{error:true});const r=h.result('two');h.result('unmatched');h.end('completed')
 assert.deepEqual(sources.map(s=>s.kind),['user','assistant','tool-result','tool-result'])
 assert.equal(sources[0].seq,u.seq);assert.equal(sources[0].time,u.time);assert.equal(sources[0].messageId,'human');assert.equal(sources[1].seq,a.seq)
 assert.equal(sources[3].seq,r.seq);assert.equal(sources[3].callSeq,call.seq);assert.equal(sources[3].toolName,'fixture_tool')
 assert.equal(sources[2].reportedError,true);assert.equal(sources[3].reportedError,false)
 const status=source.status();assert.equal(status.users,1);assert.equal(status.assistantMessages,1);assert.equal(status.interruptedMessages,1);assert.equal(status.toolResults,2);assert.equal(status.toolErrors,1);assert.equal(status.completedTurns,1);assert.equal(status.gapDetected,false)
 assert.equal(source.latestSources().length,3);assert.ok(!JSON.stringify({sources,status,latest:source.latestSources()}).includes('PRIVATE'))
 assert.ok(!JSON.stringify(status).includes('0123456789abcdef'));assert.ok(!JSON.stringify(status).includes('fixture_tool'))
 source.stop()
})
test('wrong session, duplicate callback, replacement, wrong step or call identity and duplicate calls cannot manufacture a tool result',()=>{
 const {h,source,sources}=fixture(),other=host('other')
 h.begin();const user=h.user();const handler=[...h.listeners.get('session/event')][0]
 handler(other.session,user);handler(h.session,user)
 h.step();h.call('dup');h.call('dup');h.result('dup');h.call('wrong');h.result('wrong',{callId:'another'});h.result('wrong',{step:3});h.result('wrong',{op:{op:'replace',startSeq:0,endSeq:1}})
 h.call('old');h.result('old',{role:'user'});h.call('old');h.result('old',{role:'user'});h.end('aborted')
 assert.deepEqual(sources.map(x=>x.kind),['user','tool-result']);assert.equal(source.status().toolResults,1);assert.equal(source.status().otherEndedTurns,1)
 source.stop()
})
test('mid-turn attach and sequence gaps never bridge partial turns, and silent gaps are reported',()=>{
 const {h,source,sources}=fixture()
 h.user('before-start');h.step();h.assistant();assert.equal(sources.length,0)
 h.begin();h.user();h.step();h.call();h.session.seq++ // host event missed
 h.result();h.assistant();h.end('completed');assert.equal(source.status().gapDetected,true);assert.equal(source.status().toolResults,0);assert.equal(source.status().completedTurns,0);assert.equal(source.latestSources().length,0)
 h.begin();h.user('next');h.step();h.assistant();h.end('completed');assert.equal(source.status().completedTurns,1)
 h.session.seq+=2;source.refresh();assert.equal(source.status().gapDetected,true);assert.equal(source.latestSources().length,0)
 source.stop()
})
test('host event context captures only the exact bound Session even if the agent-scoped listener receives nothing',()=>{
 const h=host(),other=host('other'),callbacks=new Set(),p={id:'main',allowed:true,revision:3,epoch:1,accountTag:'0123456789abcdef'}
 const root={on(name,fn){assert.equal(name,'session/event');callbacks.add(fn);return ()=>callbacks.delete(fn)}}
 const source=createMainSessionSource({getPolicy:()=>p,getAgent:()=>h.agent,getEventContext:()=>root})
 source.refresh();assert.equal(callbacks.size,1);assert.equal(h.listeners.get('session/event')?.size||0,0)
 const publish=e=>{for(const fn of callbacks)fn(h.session,e)}
 // A foreign event must be ignored before even accessing its payload.
 for(const fn of callbacks)fn(other.session,new Proxy({},{get(){assert.fail('foreign event body accessed')}}))
 for(const next of [()=>h.begin(),()=>h.user(),()=>h.step(),()=>h.assistant(),()=>h.end('completed')])publish(next())
 assert.equal(source.status().completedTurns,1);assert.equal(source.status().receivedEvents,5);assert.equal(source.nextPendingTurn().sources.length,2)
 p.allowed=false;source.refresh();assert.equal(callbacks.size,0);assert.equal(source.nextPendingTurn(),null)
 p.allowed=true;source.refresh();assert.equal(callbacks.size,1);source.stop();assert.equal(callbacks.size,0)
})
test('committed batch publication does not make reentrant maintenance skip undelivered events',()=>{
 const {h,source}=fixture(),events=[['turn/start',{turn:4}],['user/message',{id:'u',role:'user',source:{kind:'user'},content:[{type:'text',text:'human'}]},'append'],['step/start',{turn:4,step:2}],['assistant/message',{turn:4,step:2,message:{id:'a',role:'assistant',source:{kind:'model'},content:[{type:'text',text:'reply'}]}},'append'],['turn/end',{turn:4,reason:{kind:'completed'}}]]
 const committed=events.map(([type,data,surfaceOp])=>({type,data,surfaceOp,seq:h.session.seq++,time:stamp+h.session.seq}))
 for(const event of committed){h.session.currentBatchPublication=event;source.refresh();for(const fn of h.listeners.get('session/event'))fn(h.session,event)}
 delete h.session.currentBatchPublication;source.refresh();assert.equal(source.status().gapDetected,false);assert.equal(source.status().completedTurns,1);assert.equal(source.nextPendingTurn().sources.length,2);source.stop()
})
test('master pause, account epoch, binding changes and stop invalidate previous callbacks and latest handles',()=>{
 const {h,p,source,sources,setAgent}=fixture();h.begin();h.user()
 const old=[...h.listeners.get('session/event')][0]
 p.allowed=false;assert.equal(source.status().phase,'paused');assert.deepEqual(source.latestSources(),[]);h.user('paused');assert.equal(h.listeners.get('session/event').size,0)
 p.allowed=true;source.refresh();h.begin();h.user('reopened');p.epoch++;h.assistant();assert.equal(source.status().users,0);source.refresh();h.begin();h.user('new-account')
 const second=host('main',100);setAgent(second.agent);assert.deepEqual(source.latestSources(),[]);source.refresh();old(h.session,{seq:h.session.seq-1,time:stamp,type:'user/message',data:{id:'stale',role:'user',source:{kind:'user'}},surfaceOp:'append'})
 second.begin();second.user('new-agent');assert.deepEqual(source.latestSources().map(x=>x.messageId),['new-agent'])
 p.id='other';source.refresh();assert.equal(source.status().phase,'offline');assert.equal(second.listeners.get('session/event').size,0)
 source.stop();source.refresh();assert.equal(source.status().phase,'stopped');assert.equal(sources.filter(s=>s.messageId==='paused'||s.messageId==='stale').length,0)
})
test('old host with missing sequence, Session identity or unsubscribe remains unavailable/offline and no history is guessed',()=>{
 const {h,source}=fixture();delete h.session.seq;source.refresh();assert.equal(source.status().phase,'unavailable');assert.equal(h.listeners.get('session/event').size,0)
 h.session.seq=40;h.session.id='elsewhere';source.refresh();assert.equal(source.status().phase,'offline')
 h.session.id='main';let subscriptions=0;h.agent.ctx.on=()=>{subscriptions++};source.refresh();assert.equal(source.status().phase,'unavailable');source.refresh();assert.equal(subscriptions,1);source.stop()
})
test('production admission and existing bridge lifecycle work without platform login; status is content-free and directory stays lightweight',async()=>{
 const home=mkdtempSync(join(tmpdir(),'dsh-dev7-source-'));let bridge
 try{
  const h=host(),cfg={mainSessionId:'main',masterEnabled:true,mainSessionBridgeEnabled:false};let account={blocked:true,reason:'unbound'},tag='',epoch=0,automaticMemory=true,maintenance=false,revision=1,refreshes=0
  const deps={createMainSessionSource,createMainSessionRecovery:()=>null,stateDir:home,ctx:{},cfg,refreshCfg:()=>refreshes++,getSessionIntegration:()=>({mode:'memory-foundation',revision}),sessionIntegration:{getCapabilities:()=>({automaticMemory})},integrationAvailable:()=>true,
   semanticRuntimeClosing:false,disasterPending:()=>maintenance,migrationPending:()=>false,accountBinding:{status:()=>account,generation:()=>epoch,characterId:()=>'test-character'},trustedLifeAccountTag:()=>tag}
  const src=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
  const start=src.indexOf('  const mainSessionSource = createMainSessionSource({'),end=src.indexOf('  mainSessionBridge = createMainSessionBridge({',start)
  assert.ok(start>=0&&end>start);assert.match(src.slice(end),/sourceObserver:mainSessionSource/)
  const source=new Function(...Object.keys(deps),'getBridge',`let mainSessionRecoveryObserver;let mainSessionBridge={boundLiveAgent:()=>getBridge().boundLiveAgent()};${src.slice(start,end)}\nreturn mainSessionSource`)(...Object.values(deps),()=>bridge)
  bridge=createMainSessionBridge({dataDir:home,agents:{list:()=>[h.agent]},getConfig:()=>cfg,getWatched:()=>[],getComments:()=>({rows:[]}),sourceObserver:source})
  bridge.start();h.begin();h.user();h.step();h.assistant();h.end('completed')
  assert.equal(source.latestSources()[0].accountTag,'');assert.equal(bridge.status().sourceObservation.users,1);assert.equal(bridge.sessionDirectory().sourceObservation,undefined)
  const before=refreshes;source.status();assert.equal(refreshes,before)
  assert.ok(!JSON.stringify(bridge.status().sourceObservation).includes('PRIVATE'));assert.deepEqual(readdirSync(home),[])
  cfg.masterEnabled=false;bridge.refreshSourceObservation();assert.equal(source.status().suspendedCompletedTurns,1);assert.equal(h.listeners.get('session/event').size,0)
  cfg.masterEnabled=true;bridge.refreshSourceObservation(true);assert.equal(source.status().resumedCompletedTurns,1);assert.equal(source.status().pendingCompletedTurns,1)
  automaticMemory=false;h.begin();assert.equal(source.status().phase,'paused');automaticMemory=true;account={blocked:true,reason:'uid-mismatch'};source.refresh();assert.equal(source.status().phase,'paused')
  account={blocked:false,reason:'ready'};tag='fedcba9876543210';epoch++;source.refresh();h.begin();h.user('bound');assert.equal(source.latestSources()[0].accountTag,tag)
  maintenance=true;h.step();assert.equal(source.status().phase,'paused');maintenance=false;revision++;source.refresh();h.begin();h.user('again');assert.equal(await bridge.closeAndWait(),true);assert.equal(source.status().phase,'stopped');assert.equal(h.listeners.get('session/event').size,0);bridge.start();assert.equal(h.listeners.get('session/event').size,0)
 }finally{bridge?.stop();rmSync(home,{recursive:true,force:true})}
})

 test('dev.9 completed handoff retains all observed same-turn source references, never raw payload or settlement',()=>{
 const {h,p,source}=fixture();assert.equal(source.latestCompletedTurn(),null)
 const start=h.begin();const u=h.user();h.step();const a=h.assistant('a');h.call('one');const r=h.result('one');const a2=h.assistant('a2');assert.equal(source.latestCompletedTurn(),null);const end=h.end('completed')
 const batch=source.latestCompletedTurn();assert.equal(batch.fromSeq,start.seq);assert.equal(batch.throughSeq,end.seq);assert.deepEqual(batch.sources.map(x=>x.seq),[u.seq,a.seq,r.seq,a2.seq]);assert.ok(Object.isFrozen(batch)&&Object.isFrozen(batch.sources));assert.ok(!JSON.stringify(batch).includes('PRIVATE'));assert.equal(source.status().settlement,'not-implemented');assert.ok(!JSON.stringify(source.status()).includes('a2'))
 h.begin();h.user('aborted');h.end('aborted');assert.equal(source.latestCompletedTurn(),batch)
 h.begin();h.user('next');h.session.seq++;h.step();assert.equal(source.latestCompletedTurn(),null);h.end('completed');assert.equal(source.latestCompletedTurn(),null)
 h.begin();h.user('new');h.step();h.assistant();h.end('completed');assert.ok(source.latestCompletedTurn());p.epoch++;assert.equal(source.latestCompletedTurn(),null);source.refresh();assert.equal(source.latestCompletedTurn(),null);source.stop()
 })

test('dev.9 reads only the currently retained completed turn text from the actual host projection',async()=>{
 const {h,source,p}=fixture()
 h.begin();const u=h.user();h.user('injected','plugin:dafeiyu');h.step();const a=h.assistant();h.call();const tool=h.result();h.end('completed')
 const batch=source.latestCompletedTurn()
 assert.equal((await source.readCompletedTurn(batch)).reason,'host-read-unavailable')
 h.session.deriveMessages=()=>[tool.data.message,{id:'old',role:'user',source:{kind:'user'},content:[{type:'text',text:'OLD'}]},a.data.message,{...u.data,content:[...u.data.content,{type:'reasoning',text:'HIDDEN'},{type:'image',data:'IMAGE'}]}]
 const projected=await source.readCompletedTurn(batch)
 assert.equal(projected.ok,true);assert.deepEqual(projected.messages.map(m=>[m.role,m.text]),[['user','PRIVATE-MESSAGE'],['assistant','PRIVATE-REPLY']]);assert.equal(projected.messages[0].source.seq,u.seq)
 assert.ok(!JSON.stringify(projected).match(/PRIVATE-RESULT|PRIVATE-META|HIDDEN|IMAGE|OLD/));assert.ok(!JSON.stringify(source.status()).includes('PRIVATE'))
 assert.equal((await source.readCompletedTurn({...batch})).reason,'source-changed')
 h.session.deriveMessages=()=>[u.data];assert.equal((await source.readCompletedTurn(batch)).reason,'source-unavailable')
 h.session.deriveMessages=()=>[u.data,u.data,a.data.message];assert.equal((await source.readCompletedTurn(batch)).reason,'source-unavailable')
 h.session.deriveMessages=()=>[{...u.data,source:{kind:'plugin:dafeiyu'}},a.data.message];assert.equal((await source.readCompletedTurn(batch)).reason,'source-unavailable')
 h.session.deriveMessages=async()=>{p.epoch+=2;return [u.data,a.data.message]}
 assert.deepEqual(await source.readCompletedTurn(batch),{ok:false,reason:'source-changed',messages:[]});source.stop()
})

test('dev.9 a new completed turn or pause during host read does not deliver stale text',async()=>{
 const {h,p,source}=fixture();h.begin();const u=h.user();h.step();const a=h.assistant();h.end('completed');const batch=source.latestCompletedTurn()
 h.session.deriveMessages=async()=>{h.begin();h.user('next');h.step();h.assistant('next-reply');h.end('completed');return [u.data,a.data.message]}
 assert.equal((await source.readCompletedTurn(batch)).reason,'source-changed')
 const newer=source.latestCompletedTurn();h.session.deriveMessages=async()=>{p.allowed=false;return []};assert.equal((await source.readCompletedTurn(newer)).reason,'source-changed');source.stop()
})

function observedConversation(h,{input='主人今天分享了关于星空观测的想法',reply='我认真讨论了星空观测方法并提出自己的认识'}={}){
 h.begin();const u=h.user('sensitive-host-id-human');h.step();h.call();const tool=h.result();const a=h.assistant('sensitive-host-id-assistant');h.end('completed')
 h.session.deriveMessages=()=>[{...u.data,content:[{type:'text',text:input}]},tool.data.message,{...a.data.message,content:[{type:'text',text:reply},{type:'reasoning',text:'HIDDEN-REASONING'}]}]
 return [String(u.seq),String(a.seq)]
}
const autoSummary='我记得与主人围绕星空观测的方法进行了交流，获得了新的认识。'
test('dev.9 consumer reads a real observed turn and carries original self-experience proposal to existing writer, not raw IDs or tool data',async()=>{
 const {h,source}=fixture(),ids=observedConversation(h),saved=[];let calls=0
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:async(prompt,limit)=>{
  calls++;assert.equal(limit,1700);assert.match(prompt,/星空观测/);assert.doesNotMatch(prompt,/sensitive-host-id|PRIVATE-RESULT|HIDDEN-REASONING|PRIVATE-ARGS/)
  return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:ids,memory_kind:'learning',importance:.7,tags:['星空'],emotion_imprint:.65}]})
 },remember:async input=>{assert.equal(input.isCurrent(),true);saved.push(input);return {admitted:true}}})
 assert.deepEqual(await consumer.tick(),{ok:true,admitted:1,duplicates:0,persistence:{saved:0,queued:0,unconfirmed:1},empty:false});assert.equal(saved[0].source.messageId,'sensitive-host-id-human');assert.deepEqual(saved[0].proposal,{memory_kind:'learning',text:autoSummary,importance:.7,tags:['星空'],emotion_imprint:.65});assert.equal(saved[0].source.kind,'user')
 assert.equal((await consumer.tick()).skipped,'no-new-turn');assert.equal(calls,1);assert.equal(source.status().admittedCompletedTurns,1);source.stop()
})
test('dev.9 empty result is a valid autonomous decision, invalid evidence and stale model output never write',async()=>{
 for(const scenario of ['empty','wrong-evidence','oversize-summary','account-ABA','gap','unavailable']){
  const {h,p,source}=fixture(),ids=observedConversation(h);let calls=0,writes=0
  const consumer=createMainSessionExperienceConsumer({source,logger:{warn(){}},invokeModel:async()=>{
   calls++;if(scenario==='account-ABA')p.epoch+=2
   if(scenario==='gap'){h.session.seq++;source.refresh()}
   if(scenario==='unavailable')throw Error('provider-failure-with-private-body')
   const row={kind:'mutual',text:scenario==='oversize-summary'?'自主经历'.repeat(70):autoSummary,evidence:scenario==='wrong-evidence'?[ids[0],'foreign']:ids}
   return JSON.stringify({experiences:scenario==='empty'?[]:[row]})
  },remember:async()=>{writes++;return {admitted:true}}})
  const result=await consumer.tick();assert.equal(result.ok,scenario==='empty',scenario);assert.equal(writes,0,scenario);assert.equal(calls,1,scenario)
  if(['empty','wrong-evidence','oversize-summary','unavailable'].includes(scenario)){assert.equal((await consumer.tick()).skipped,'no-new-turn');assert.equal(calls,1)}
  source.stop()
 }
})
test('dev.9 sensitive or over-envelope turn never calls the configured model',async()=>{
 for(const input of ['我的密码：secret','学习'.repeat(2100)]){
  const {h,source}=fixture();observedConversation(h,{input});let calls=0
  const consumer=createMainSessionExperienceConsumer({source,invokeModel:async()=>{calls++;return '{}'},remember:async()=>{assert.fail('should not write')}})
  assert.equal((await consumer.tick()).ok,false);assert.equal(calls,0);source.stop()
 }
})

 test('dev.9 observed turn through shared worker and real writer persists exactly one private experience',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-dev9-main-pipeline-')), {h,p,source}=fixture(),ids=observedConversation(h),logger={warn(){},info(){}}
 const config=()=>({mainSessionId:'main',mainSessionMemoryEnabled:true}),integration=()=>({mode:'autonomous-life',revision:p.revision}),clock=()=>stamp+1000
 const gateway=createLifeMemoryGateway({dataDir:root,getAccountTag:()=>p.accountTag,now:clock,getConfig:config,logger})
 const coordinator=createLifeMemoryCoordinator({dataDir:root,getAccountTag:()=>p.accountTag,getAccountEpoch:()=>p.epoch,now:clock,memoryGateway:gateway,lifeReflection:{addEvents:()=>assert.fail('private experience not public reflection')},logger})
 const memory=createLongTermMemory({dataDir:root,dshHome:root,getConfig:config,getSessionIntegration:integration,defineTool:x=>x,captureRecallObservation:()=>({accountTag:p.accountTag,epoch:p.epoch}),writeSelfExperience:(input,isCurrent)=>coordinator.recordExperience(input,isCurrent),logger})
 let calls=0
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:async prompt=>{calls++;assert.match(prompt,/"from":"主人"/);assert.match(prompt,/"from":"鱼鱼"/);assert.match(prompt,/脱离原聊天的未来回忆仍能理解是谁、发生了什么/);return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:ids,memory_kind:'learning',importance:.7,tags:['星空'],emotion_imprint:.65}]})},remember:input=>memory.rememberCompletedExperience(input),logger})
 const worker=createPrivateConversationExperiences({dataDir:root,getAccountTag:()=>p.accountTag,getAccountEpoch:()=>p.epoch,getSessionIntegration:integration,now:clock,getConfig:config,invokeModel:()=>assert.fail('no DM batch'),recordEvents:()=>assert.fail('no DM batch'),onIdle:()=>consumer.tick(),logger})
 try{
  const result=await worker.tick();assert.equal(result.mainSession?.admitted,1,JSON.stringify(result));assert.equal(calls,1);assert.deepEqual(result.mainSession.persistence,{saved:1,queued:0,unconfirmed:0})
  const episodes=JSON.parse(readFileSync(join(root,'life-memory','episodic.json'),'utf8')).episodes
  assert.equal(episodes.length,1);assert.equal(episodes[0].visibility,'private-session');assert.equal(episodes[0].accountTag,p.accountTag);assert.deepEqual(episodes[0].tags,['星空']);assert.equal(episodes[0].emotionImprint,.65)
  assert.equal(episodes[0].sourceIdentity,mainSessionSourceIdentity(p.accountTag,'main','sensitive-host-id-human'))
  assert.equal(gateway.inspectMainSessionSource({accountTag:p.accountTag,sessionId:'main',messageId:'sensitive-host-id-human'}).counts.clear,1)
  assert.equal(gateway.semanticCandidates({kinds:['experience']}).length,1);assert.equal(gateway.semanticCandidates({kinds:['experience'],domain:'bili-explore'}).length,0)
  assert.equal((await worker.tick()).mainSession.skipped,'no-new-turn');assert.equal(calls,1)
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8');assert.match(index,/onIdle:\(\)=>mainSessionExperienceConsumer\?\.tick\(\)/);assert.match(index,/remember:input=>longTermMemory\.rememberCompletedExperience\(input\)/)
 }finally{await worker.closeAndWait();source.stop();memory.stop();coordinator.stop();gateway.close();rmSync(root,{recursive:true,force:true})}
})

// Unique real host message IDs and a current surface containing all retained turns.
function appendConversation(h,rows,id){
 h.begin();const u=h.user('owner-'+id);h.step();const a=h.assistant('reply-'+id);h.end('completed')
 rows.push({...u.data,content:[{type:'text',text:'主人分享关于星空观测的想法 '+id}]},{...a.data.message,content:[{type:'text',text:'我认真讨论了星空观测方法 '+id}]})
 h.session.deriveMessages=()=>rows
 return [String(u.seq),String(a.seq)]
}
test('dev.9 pending references survive fast completed turns and a new turn during the model; exact source is consumed once in order',async()=>{
 const {h,source}=fixture(),rows=[],first=appendConversation(h,rows,'one'),second=appendConversation(h,rows,'two'),saved=[];let calls=0,third
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:async prompt=>{
  const ids=[first,second,third][calls++];assert.match(prompt,new RegExp('"id":"'+ids[0]+'"'));assert.doesNotMatch(prompt,/owner-one|reply-one|owner-two|reply-two/)
  if(calls===1)third=appendConversation(h,rows,'three')
  return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:ids,memory_kind:'learning'}]})
 },remember:async input=>{assert.equal(input.isCurrent(),true);saved.push(input.source.messageId);return {admitted:true}}})
 assert.equal(source.status().pendingCompletedTurns,2)
 for(let i=0;i<3;i++)assert.equal((await consumer.tick()).admitted,1)
 assert.deepEqual(saved,['owner-one','owner-two','owner-three']);assert.equal(source.status().pendingCompletedTurns,0);assert.equal((await consumer.tick()).skipped,'no-new-turn');assert.equal(calls,3);source.stop()
})
test('dev.9 temporary host read failure keeps the head; missing exact messages are not rebuilt and the following turn can proceed',async()=>{
 const {h,source}=fixture(),rows=[],first=appendConversation(h,rows,'one'),second=appendConversation(h,rows,'two');let calls=0
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:async()=>{calls++;return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:second}]})},remember:async input=>{assert.equal(input.source.messageId,'owner-two');return {admitted:true}}})
 h.session.deriveMessages=async()=>{throw Error('unavailable')};assert.equal((await consumer.tick()).reason,'host-read-unavailable');assert.equal(source.status().pendingCompletedTurns,2)
 h.session.deriveMessages=()=>rows.slice(2);assert.equal((await consumer.tick()).reason,'source-unavailable');assert.equal(source.status().pendingCompletedTurns,1);assert.equal(calls,0)
 assert.equal((await consumer.tick()).admitted,1);assert.equal(calls,1);source.stop()
})
test('dev.9 pending reference limit reuses the private segment ceiling, overflow and gaps are not settlement and scope changes clear pending',async()=>{
 const {h,p,source}=fixture(),rows=[]
 appendConversation(h,rows,'first');const first=source.nextPendingTurn()
 for(let i=1;i<=PRIVATE_CONVERSATION_MAX_SEGMENTS;i++)appendConversation(h,rows,String(i))
 assert.equal(source.nextPendingTurn(),first);assert.equal(source.status().pendingCompletedTurns,PRIVATE_CONVERSATION_MAX_SEGMENTS);assert.equal(source.status().droppedCompletedTurns,1);assert.equal(source.status().settlement,'not-implemented')
 assert.equal(source.finishPendingTurn({...first}),false);assert.equal(source.finishPendingTurn(first),true);assert.equal(source.finishPendingTurn(first),false)
 h.session.seq++;source.refresh();assert.equal(source.status().pendingCompletedTurns,0);assert.equal(source.status().droppedCompletedTurns,PRIVATE_CONVERSATION_MAX_SEGMENTS);assert.equal(source.nextPendingTurn(),null)
 appendConversation(h,rows,'new');p.epoch+=2;assert.equal(source.nextPendingTurn(),null);source.refresh();assert.equal(source.status().pendingCompletedTurns,0);source.stop()
})

test('dev.9 edited or compacted source during model extraction cannot write old text',async()=>{
 for(const change of ['edited','missing']){
  const {h,source}=fixture(),rows=[],ids=appendConversation(h,rows,'before');let writes=0
  const consumer=createMainSessionExperienceConsumer({source,invokeModel:async()=>{
   if(change==='edited')rows[0]={...rows[0],content:[{type:'text',text:'修改后的文字'}]};else rows.shift()
   return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:ids}]})
  },remember:async()=>{writes++;return {admitted:true}}})
  const result=await consumer.tick();assert.equal(result.ok,false,change);assert.equal(writes,0);assert.equal(source.status().pendingCompletedTurns,0);source.stop()
 }
})


test('dev.9 independent main Session uses the same source queue and real private experience store without a Bilibili account',async()=>{
 const {h,p,source}=fixture();p.accountTag='';source.refresh()
 const rows=[],ids=appendConversation(h,rows,'local'),root=mkdtempSync(join(tmpdir(),'fish-independent-experience-')),clock=()=>stamp+60000,logger={warn(){},info(){}}
 const config=()=>({mainSessionId:'main',mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,masterEnabled:true})
 const integration=()=>({mode:'memory-foundation',revision:p.revision})
 const gateway=createLifeMemoryGateway({dataDir:root,getAccountTag:()=>p.accountTag,getConfig:config,now:clock,logger})
 const coordinator=createLifeMemoryCoordinator({dataDir:root,memoryGateway:gateway,lifeReflection:{addEvents:()=>assert.fail('private experience not public reflection')},getAccountTag:()=>p.accountTag,getAccountEpoch:()=>p.epoch,now:clock,logger})
 const memory=createLongTermMemory({dataDir:root,dshHome:root,defineTool:x=>x,agents:{get:()=>h.agent,list:()=>[h.agent]},getConfig:config,getSessionIntegration:integration,
  getSessionCapabilities:()=>({persona:false,automaticMemory:true}),captureRecallObservation:()=>({accountTag:p.accountTag,epoch:p.epoch}),writeSelfExperience:(input,current)=>coordinator.recordExperience(input,current),logger})
 let calls=0,allow=true
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:()=>assert.fail('platform model forbidden'),remember:input=>memory.rememberCompletedExperience(input),logger})
 const worker=createPrivateConversationExperiences({dataDir:root,getAccountTag:()=>p.accountTag,getAccountEpoch:()=>p.epoch,getSessionIntegration:integration,now:clock,getConfig:config,
  getIndependentMainSessionScope:()=>allow?'local-scope':null,invokeModel:()=>assert.fail('DM model forbidden'),recordEvents:()=>assert.fail('DM commit forbidden'),
  onIndependentIdle:isCurrent=>consumer.tick({isCurrent,invokeModel:async()=>{calls++;return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:ids,memory_kind:'learning',importance:.7,tags:['星空']}]})}}),logger})
 try{
  allow=false;assert.equal((await worker.tick()).skipped,'session-integration-paused');assert.equal(source.status().pendingCompletedTurns,1);assert.equal(calls,0)
  allow=true;const result=await worker.tick();assert.equal(result.mainSession?.admitted,1,JSON.stringify(result));assert.equal(calls,1);assert.deepEqual(result.mainSession.persistence,{saved:1,queued:0,unconfirmed:0})
  const episodes=JSON.parse(readFileSync(join(root,'life-memory','episodic.json'),'utf8')).episodes
  assert.equal(episodes.length,1);assert.equal(episodes[0].visibility,'private-session');assert.equal(episodes[0].accountTag,'');assert.deepEqual(episodes[0].tags,['星空'])
  assert.equal(source.status().pendingCompletedTurns,0);assert.equal((await worker.tick()).mainSession.skipped,'no-new-turn')
 }finally{await worker.closeAndWait();source.stop();memory.stop();coordinator.stop();gateway.close();rmSync(root,{recursive:true,force:true})}
})

test('dev.9 independent readiness revoked during model prevents the write even with the same still-readable source',async()=>{
 const {h,source}=fixture(),rows=[],ids=appendConversation(h,rows,'revoked');let allowed=true
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:()=>assert.fail('platform model forbidden'),remember:()=>assert.fail('stale independent write'),logger:{warn(){}}})
 const result=await consumer.tick({isCurrent:()=>allowed,invokeModel:async()=>{allowed=false;return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:ids}]})}})
 assert.equal(result.ok,false);source.stop()
})

// Mainline: distinguish actual repeated source receipts from separate events;
// no text-similarity or new identity rule is introduced.
test('dev.9 reports known duplicate receipts separately from independently admitted experiences',async()=>{
 const {h,source}=fixture(),rows=[],first=appendConversation(h,rows,'one'),second=appendConversation(h,rows,'two');let calls=0
 const seen=new Set()
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:async()=>{
  const ids=calls++===0?first:second
  const entry={kind:'mutual',text:autoSummary,evidence:ids}
  return JSON.stringify({experiences:calls===1?[entry,entry]:[entry]})
 },remember:async({source:owner})=>{const duplicate=seen.has(owner.messageId);seen.add(owner.messageId);return {admitted:true,duplicate}}})
 try{assert.deepEqual(await consumer.tick(),{ok:true,admitted:2,duplicates:1,persistence:{saved:0,queued:0,unconfirmed:1},empty:false});assert.deepEqual(await consumer.tick(),{ok:true,admitted:1,duplicates:0,persistence:{saved:0,queued:0,unconfirmed:1},empty:false});assert.equal(seen.size,2)}finally{source.stop()}
})


test('dev.9 observed queue removal is distinct from explicit empty decisions and complete admission',async()=>{
 const {h,source}=fixture(),rows=[],ids=[appendConversation(h,rows,'partial'),appendConversation(h,rows,'empty'),appendConversation(h,rows,'success')];let models=0,writes=0
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:async()=>{
  const n=models++,entry={kind:'mutual',text:autoSummary,evidence:ids[n]}
  return JSON.stringify({experiences:n===0?[entry,{...entry,text:'我和主人继续讨论如何记录观察星空的真实经历。'}]:n===1?[]:[entry]})
 },remember:async()=>{writes++;return writes===2?{admitted:'unknown'}:{admitted:true,duplicate:writes===3}}})
 try{
  const partial=await consumer.tick();assert.equal(partial.ok,false);assert.equal(partial.reason,'experience-not-admitted');assert.equal(partial.admitted,1)
  assert.equal(source.status().unsettledCompletedTurns,1);assert.equal(source.status().admittedCompletedTurns,0);assert.equal(source.status().pendingCompletedTurns,2)
  assert.equal((await consumer.tick()).empty,true);assert.equal(source.status().noMemoryCompletedTurns,1)
  assert.equal((await consumer.tick()).duplicates,1);assert.equal(source.status().admittedCompletedTurns,1);assert.equal(source.status().pendingCompletedTurns,0);assert.equal(source.status().settlement,'not-implemented');assert.equal(models,3);assert.equal(writes,3)
  assert.doesNotMatch(JSON.stringify(source.status()),/owner-partial|星空/);source.stop();assert.equal(source.status().unsettledCompletedTurns,0)
 }finally{source.stop()}
})

test('dev.9 loss of exact source or model failure cannot be counted as a no-memory decision',async()=>{
 const {h,source}=fixture(),rows=[];appendConversation(h,rows,'missing');appendConversation(h,rows,'failure');let calls=0
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:async()=>{calls++;throw Error('private-model-error')},remember:()=>assert.fail('must not write'),logger:{warn(){}}})
 try{h.session.deriveMessages=()=>{throw Error('unavailable')};assert.equal((await consumer.tick()).reason,'host-read-unavailable');assert.equal(source.status().unsettledCompletedTurns,0);assert.equal(source.status().pendingCompletedTurns,2)
  h.session.deriveMessages=()=>rows.slice(2);assert.equal((await consumer.tick()).reason,'source-unavailable');assert.equal(source.status().unsettledCompletedTurns,1);assert.equal((await consumer.tick()).ok,false);assert.equal(source.status().unsettledCompletedTurns,2);assert.equal(source.status().noMemoryCompletedTurns,0);assert.equal(source.status().admittedCompletedTurns,0);assert.equal(calls,1)
 }finally{source.stop()}
})

test('dev.9 grouped production consumer uses one semantic decision with exact evidence from two turns; appended turn stays pending',async()=>{
 const {h,source}=fixture(),rows=[],first=appendConversation(h,rows,'group-one'),second=appendConversation(h,rows,'group-two'),saved=[]
 const consumer=createMainSessionExperienceConsumer({source,groupPendingTurns:true,invokeModel:async prompt=>{
  const input=JSON.parse(prompt.match(/<conversation_data>(\[.*?\])<\/conversation_data>/s)[1]);assert.deepEqual(input.map(x=>x.id),[...first,...second]);assert.equal(new Set(input.map(x=>x.turnSource)).size,2)
  appendConversation(h,rows,'new');return JSON.stringify({groupComplete:true,experiences:[{kind:'mutual',text:autoSummary,evidence:[...first,...second]}]})
 },remember:async input=>{assert.equal(input.isCurrent(),true);saved.push(input.source.messageId);return {admitted:true}}})
 try{assert.equal((await consumer.tick()).admitted,1);assert.deepEqual(saved,['owner-group-two']);assert.equal(source.status().admittedCompletedTurns,2);assert.equal(source.status().pendingCompletedTurns,1)}finally{source.stop()}
})
test('dev.9 incomplete grouped decision keeps all references; next existing tick falls back to one turn',async()=>{
 const {h,source}=fixture(),rows=[],first=appendConversation(h,rows,'defer-one');appendConversation(h,rows,'defer-two');let calls=0,writes=0
 const consumer=createMainSessionExperienceConsumer({source,groupPendingTurns:true,invokeModel:async prompt=>{calls++;if(calls===1)return '{"groupComplete":false,"experiences":[]}';assert.doesNotMatch(prompt,/defer-two/);return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:first}]})},remember:async()=>{writes++;return {admitted:true}}})
 try{assert.equal((await consumer.tick()).reason,'group-incomplete');assert.equal(source.status().pendingCompletedTurns,2);assert.equal(source.status().unsettledCompletedTurns,0);assert.equal((await consumer.tick()).admitted,1);assert.equal(source.status().pendingCompletedTurns,1);assert.equal(writes,1)}finally{source.stop()}
})
test('dev.9 grouped empty decision cannot settle changed exact source',async()=>{
 const {h,source}=fixture(),rows=[];appendConversation(h,rows,'edit-one');appendConversation(h,rows,'edit-two')
 const consumer=createMainSessionExperienceConsumer({source,groupPendingTurns:true,invokeModel:async()=>{rows[2].content=[{type:'text',text:'changed owner message'}];return '{"groupComplete":true,"experiences":[]}'},remember:()=>assert.fail('no write')})
 try{assert.equal((await consumer.tick()).reason,'source-changed');assert.equal(source.status().noMemoryCompletedTurns,0);assert.equal(source.status().unsettledCompletedTurns,2)}finally{source.stop()}
})

test('dev.9 actual same-source candidate from an earlier autonomous write is reused by the existing model without a new episode or reinforcement',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-dev9-existing-')), {h,p,source,sources}=fixture(),ids=observedConversation(h),logger={warn(){},info(){}}
 const config=()=>({mainSessionId:'main',mainSessionMemoryEnabled:true}),integration=()=>({mode:'autonomous-life',revision:p.revision}),clock=()=>stamp+1000
 const gateway=createLifeMemoryGateway({dataDir:root,getAccountTag:()=>p.accountTag,now:clock,getConfig:config,logger})
 const coordinator=createLifeMemoryCoordinator({dataDir:root,getAccountTag:()=>p.accountTag,getAccountEpoch:()=>p.epoch,now:clock,memoryGateway:gateway,lifeReflection:{addEvents:()=>assert.fail('private experience not public reflection')},logger})
 const memory=createLongTermMemory({dataDir:root,dshHome:root,getConfig:config,getSessionIntegration:integration,defineTool:x=>x,captureRecallObservation:()=>({accountTag:p.accountTag,epoch:p.epoch}),writeSelfExperience:(input,isCurrent)=>coordinator.recordExperience(input,isCurrent),logger})
 const owner=sources.find(x=>x.kind==='user'),proposal={memory_kind:'learning',text:autoSummary}
 let calls=0,writes=0
 try{
  // Use the real reviewed writer shared with live dafeiyu_remember, not an
  // invented ID, archive, or unrelated search candidate.
  assert.equal((await memory.rememberCompletedExperience({source:owner,sourceText:'主人分享星空观测想法',proposal,isCurrent:()=>true})).ok,true)
  const candidates=gateway.sameSourceExperienceCandidates({accountTag:p.accountTag,sources:[owner]})
  assert.equal(candidates.length,1);assert.deepEqual(candidates[0].sourceSeqs,[ids[0]])
  assert.equal(candidates[0].summary,autoSummary)
  const original=JSON.parse(readFileSync(join(root,'life-memory','episodic.json'),'utf8')).episodes[0]
  const consumer=createMainSessionExperienceConsumer({source,lookupExisting:refs=>gateway.sameSourceExperienceCandidates({accountTag:p.accountTag,sources:refs}),invokeModel:async(prompt,limit)=>{
   calls++;assert.equal(limit,1700);assert.match(prompt,/<existing_experiences>/);assert.ok(prompt.includes(candidates[0].id));assert.doesNotMatch(prompt,/sensitive-host-id/)
   return JSON.stringify({experiences:[{kind:'mutual',memory_kind:'learning',text:'我和主人交流了星空观测的学习方法，对这个话题有了新认识。',evidence:ids,duplicate_of:candidates[0].id}]})
  },remember:input=>{writes++;return memory.rememberCompletedExperience(input)},logger})
  assert.deepEqual(await consumer.tick(),{ok:true,admitted:1,duplicates:1,persistence:{saved:0,queued:0,unconfirmed:0},empty:false});assert.equal(calls,1);assert.equal(writes,0)
  assert.deepEqual(JSON.parse(readFileSync(join(root,'life-memory','episodic.json'),'utf8')).episodes,[original])
  assert.equal(source.status().admittedCompletedTurns,1)
 }finally{source.stop();memory.stop();coordinator.stop();gateway.close();rmSync(root,{recursive:true,force:true})}
})

test('dev.9 duplicate model choices require a current exact source candidate and matching kind; new experiences are not silently merged',async()=>{
 for(const scenario of ['unknown','wrong-source','wrong-kind','stale','new']){
  const {h,source}=fixture(),ids=observedConversation(h),candidate={id:'e-0123456789abcdef01',memoryKind:'learning',summary:autoSummary,sourceSeqs:scenario==='wrong-source'?['999']: [ids[0]]}
  let lookups=0,writes=0,calls=0
  const consumer=createMainSessionExperienceConsumer({source,lookupExisting:()=>++lookups>1&&scenario==='stale'?[]:[candidate],invokeModel:async()=>{
   calls++;return JSON.stringify({experiences:[{kind:'mutual',memory_kind:scenario==='wrong-kind'?'creation':'learning',text:'我从主人的讨论中发现了一种新的实际观测思路。',evidence:ids,...(scenario==='new'?{}:{duplicate_of:scenario==='unknown'?'unknown':candidate.id})}]})
  },remember:async()=>{writes++;return {admitted:true}},logger:{warn(){}}})
  const result=await consumer.tick();assert.equal(calls,1,scenario);assert.equal(result.ok,scenario==='new',scenario);assert.equal(writes,scenario==='new'?1:0,scenario)
  if(scenario==='stale')assert.equal(result.reason,'duplicate-evidence-changed')
  if(scenario!=='new')assert.equal(source.status().unsettledCompletedTurns,1)
  source.stop()
 }
})

test('dev.9 history candidates need current owner evidence, verbatim excerpts, same kind and live revalidation',async()=>{
 for(const scenario of ['valid','wrong-owner','wrong-quote','wrong-kind','stale','new']){
  const {h,source}=fixture(),ids=observedConversation(h),candidate={id:'e-0123456789abcdef01',memoryKind:'experience',summary:'我和主人交流了星空观测的实际方法。',source:'owner-dm',at:stamp-1000};let calls=0,writes=0
  const consumer=createMainSessionExperienceConsumer({source,lookupPriorOwner:({ids})=>ids&&scenario==='stale'?[]:[candidate],invokeModel:async prompt=>{
   calls++;assert.match(prompt,/<prior_owner_experiences>/);return JSON.stringify({experiences:[{kind:'mutual',memory_kind:scenario==='wrong-kind'?'learning':'experience',text:'我和主人交流了星空观测的实际方法。',evidence:ids,...(scenario==='new'?{}:{duplicate_of:candidate.id,duplicate_basis:{owner_id:scenario==='wrong-owner'?ids[1]:ids[0],current_text:scenario==='wrong-quote'?'并不存在的主人消息内容':'主人今天分享了关于星空观测',stored_text:'主人交流了星空观测的实际方法'}})}]})
  },remember:async()=>{writes++;return {admitted:true}},logger:{warn(){}}})
  try{const result=await consumer.tick();assert.equal(calls,1,scenario);assert.equal(result.ok,['valid','new'].includes(scenario),scenario);assert.equal(writes,scenario==='new'?1:0,scenario);if(scenario==='valid')assert.equal(result.duplicates,1);if(scenario==='stale')assert.equal(result.reason,'duplicate-evidence-changed')}
  finally{source.stop()}
 }
})

test('dev.10 master pause retains untouched completed refs only, resumes same Session with new handles and no paused history',async()=>{
 const {h,p,source}=fixture(),rows=[],ids=appendConversation(h,rows,'before-pause'),old=source.nextPendingTurn()
 let modelCalls=0,writes=0,reads=0
 const project=h.session.deriveMessages;h.session.deriveMessages=()=>{reads++;return project()}
 p.allowed=false;p.pausedByMaster=true;source.refresh()
 assert.equal(source.status().phase,'paused');assert.equal(source.status().suspendedCompletedTurns,1);assert.equal(source.status().gapDetected,false);assert.equal(source.nextPendingTurn(),null);assert.equal(h.listeners.get('session/event').size,0);assert.equal(reads,0)
 appendConversation(h,rows,'while-off');assert.equal(source.status().gapDetected,true);source.refresh();assert.equal(source.status().suspendedCompletedTurns,1);assert.equal(source.status().gapDetected,true);assert.equal(reads,0)
 h.session.deriveMessages=()=>{reads++;return rows}
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:async prompt=>{modelCalls++;assert.doesNotMatch(prompt,/while-off/);return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:ids}]})},remember:async input=>{writes++;assert.equal(input.source.messageId,'owner-before-pause');assert.equal(input.isCurrent(),true);return {admitted:true}}})
 assert.equal((await consumer.tick()).skipped,'no-new-turn');assert.equal(modelCalls,0);assert.equal(reads,0)
 p.allowed=true;p.pausedByMaster=false;source.refresh();const resumed=source.nextPendingTurn()
 assert.ok(resumed);assert.notEqual(resumed,old);assert.deepEqual(resumed,old);assert.equal(source.status().resumedCompletedTurns,1);assert.equal(source.status().gapDetected,true)
 assert.equal((await source.readPendingTurn(old)).reason,'source-changed');assert.equal(source.finishPendingTurn(old,'admitted'),false)
 assert.equal((await consumer.tick()).admitted,1);assert.equal(writes,1);assert.equal(modelCalls,1);assert.equal(source.nextPendingTurn(),null);source.stop()
})

test('dev.10 pause and resume never replay in-flight model result, untouched later turn survives',async()=>{
 const {h,p,source}=fixture(),rows=[],first=appendConversation(h,rows,'first'),second=appendConversation(h,rows,'second');let release,entered,models=0,writes=[]
 const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve)
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:async()=>{models++;if(models===1){entered();await gate}return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:models===1?first:second}]})},remember:async input=>{writes.push(input.source.messageId);return {admitted:true}}})
 const inflight=consumer.tick();await started
 p.allowed=false;p.pausedByMaster=true;source.refresh();assert.equal(source.status().suspendedCompletedTurns,1);assert.equal(source.status().droppedCompletedTurns,1)
 p.allowed=true;p.pausedByMaster=false;source.refresh();assert.equal(source.status().resumedCompletedTurns,1);release()
 assert.equal((await inflight).ok,false);assert.deepEqual(writes,[]);assert.equal((await consumer.tick()).admitted,1);assert.deepEqual(writes,['owner-second']);source.stop()
})

test('dev.10 account ABA, capability revision, replacement Session, ordinary revocation and stop discard paused refs',()=>{
 for(const scenario of ['account','revision','session','revoke','stop','rollback']){
  const {h,p,source,setAgent}=fixture(),rows=[];appendConversation(h,rows,'old');p.allowed=false;p.pausedByMaster=true;source.refresh();assert.equal(source.status().suspendedCompletedTurns,1)
  if(scenario==='account')p.epoch+=2
  if(scenario==='revision')p.revision++
  if(scenario==='session')setAgent(host('main',h.session.seq).agent)
  if(scenario==='revoke'){p.pausedByMaster=false;source.refresh()}
  if(scenario==='stop')source.stop()
  if(scenario==='rollback')h.session.seq=0
  p.allowed=true;p.pausedByMaster=false;source.refresh();assert.equal(source.nextPendingTurn(),null,scenario);assert.equal(source.status().resumedCompletedTurns,0,scenario);source.stop()
 }
})

test('dev.10 operationally observed pause revokes old handles even without a maintenance tick',()=>{
 const {h,p,source}=fixture(),rows=[];appendConversation(h,rows,'old');const old=source.nextPendingTurn()
 p.allowed=false;p.pausedByMaster=true;assert.equal(source.isPendingTurn(old),false);assert.equal(source.status().suspendedCompletedTurns,1)
 p.allowed=true;p.pausedByMaster=false;assert.equal(source.isPendingTurn(old),false);source.refresh();assert.notEqual(source.nextPendingTurn(),old);assert.equal(source.status().resumedCompletedTurns,1);source.stop()
})

test('dev.10 a resumed reference missing from the current surface is not restored from history',async()=>{
 const {h,p,source}=fixture(),rows=[];appendConversation(h,rows,'old');p.allowed=false;p.pausedByMaster=true;source.refresh();h.session.deriveMessages=()=>[]
 p.allowed=true;p.pausedByMaster=false;source.refresh()
 const consumer=createMainSessionExperienceConsumer({source,invokeModel:async()=>assert.fail('must not invoke'),remember:async()=>assert.fail('must not save')})
 assert.equal((await consumer.tick()).reason,'source-unavailable');assert.equal(source.status().unsettledCompletedTurns,1);assert.equal(source.nextPendingTurn(),null);source.stop()
})

test('dev.10 existing group fallback survives master pause and keeps the single-turn retry without replaying an old handle',async()=>{
 for(const failure of ['incomplete','invalid-evidence']){
  const {h,p,source}=fixture(),rows=[],first=appendConversation(h,rows,'retry-one'),second=appendConversation(h,rows,'retry-two'),old=source.pendingTurns(),writes=[];let calls=0
  const consumer=createMainSessionExperienceConsumer({source,groupPendingTurns:true,invokeModel:async prompt=>{
   calls++
   const input=JSON.parse(prompt.match(/<conversation_data>(\[.*?\])<\/conversation_data>/s)[1]);assert.deepEqual(input.map(x=>x.id),calls===1?[...first,...second]:calls===2?first:second)
   if(calls===1)return failure==='incomplete'?' {"groupComplete":false,"experiences":[]} ':JSON.stringify({groupComplete:true,experiences:[{kind:'mutual',text:autoSummary,evidence:['not-a-real-message']}]})
   return JSON.stringify({experiences:[{kind:'mutual',text:autoSummary,evidence:calls===2?first:second}]})
  },remember:async input=>{assert.equal(input.isCurrent(),true);writes.push(input.source.messageId);return {admitted:true}}})
  try{
   assert.equal((await consumer.tick()).reason,failure==='incomplete'?'group-incomplete':'invalid-private-summary');assert.equal(writes.length,0)
   assert.equal(source.status().pendingCompletedTurns,2)
   p.allowed=false;p.pausedByMaster=true;source.refresh();assert.equal(source.status().suspendedCompletedTurns,2);assert.equal(source.status().droppedCompletedTurns,0)
   p.allowed=true;p.pausedByMaster=false;source.refresh();assert.equal(source.status().resumedCompletedTurns,2);assert.notEqual(source.nextPendingTurn(),old[0]);assert.equal(source.retryPendingIndividually(old),false)
   assert.equal((await consumer.tick()).admitted,1);assert.equal((await consumer.tick()).admitted,1);assert.deepEqual(writes,['owner-retry-one','owner-retry-two']);assert.equal(calls,3)
  }finally{source.stop()}
 }
})

test('dev.10 grouped memory writer in flight cannot acquire a single-turn retry after master pause',async()=>{
 const {h,p,source}=fixture(),rows=[],first=appendConversation(h,rows,'write-one'),second=appendConversation(h,rows,'write-two');let release,entered,calls=0,writes=0
 const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve)
 const consumer=createMainSessionExperienceConsumer({source,groupPendingTurns:true,invokeModel:async()=>{calls++;return JSON.stringify({groupComplete:true,experiences:[{kind:'mutual',text:autoSummary,evidence:first},{kind:'mutual',text:autoSummary,evidence:second}]})},remember:async()=>{writes++;entered();await gate;return {admitted:true}}})
 try{
  const inflight=consumer.tick();await started
  p.allowed=false;p.pausedByMaster=true;source.refresh();assert.equal(source.status().suspendedCompletedTurns,0);assert.equal(source.status().droppedCompletedTurns,2)
  p.allowed=true;p.pausedByMaster=false;source.refresh();release();assert.equal((await inflight).ok,false)
  assert.equal((await consumer.tick()).skipped,'no-new-turn');assert.equal(writes,1);assert.equal(calls,1)
 }finally{release();source.stop()}
})

test('dev.10 single-turn empty decision cannot report settled observation if the owner text changed during the model',async()=>{
 for(const change of ['edited','missing','unchanged']){
  const {h,source}=fixture(),rows=[];appendConversation(h,rows,'empty');let calls=0
  const consumer=createMainSessionExperienceConsumer({source,groupPendingTurns:true,invokeModel:async()=>{calls++;if(change==='edited')rows[0].content=[{type:'text',text:'changed owner text'}];if(change==='missing')rows.shift();return '{"experiences":[]}'},remember:()=>assert.fail('empty decision never writes')})
  try{
   const result=await consumer.tick();assert.equal(result.ok,change==='unchanged',change);assert.equal(source.status().noMemoryCompletedTurns,change==='unchanged'?1:0);assert.equal(source.status().unsettledCompletedTurns,change==='unchanged'?0:1);assert.equal(calls,1)
  }finally{source.stop()}
 }
})


test('dev.10 paused observation preserves a known gap and unfinished turn without reading history or marking settlement',()=>{
 for(const scenario of ['existing-gap','incomplete-turn']){
  const {h,p,source}=fixture()
  try{
   h.session.deriveMessages=()=>assert.fail('pause must not read history')
   if(scenario==='existing-gap'){h.session.seq++;source.refresh()}else{h.begin();h.user()}
   p.allowed=false;p.pausedByMaster=true;source.refresh()
   assert.equal(source.status().gapDetected,true,scenario)
   source.refresh();assert.equal(source.status().gapDetected,true,scenario)
   assert.equal(source.status().settlement,'not-implemented')
   assert.equal(source.status().pendingCompletedTurns,0)
   p.allowed=true;p.pausedByMaster=false;source.refresh()
   assert.equal(source.status().gapDetected,true,scenario)
   assert.equal(source.nextPendingTurn(),null)
  }finally{source.stop()}
 }
})


test('same grouped owner review settles earlier queued proposal after later writer compensates it, without a second model or writer call',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-dev16-compensation-')), {h,p,source}=fixture(),rows=[],first=appendConversation(h,rows,'queued-one'),second=appendConversation(h,rows,'saved-two'),logger={warn(){},info(){}}
 const config=()=>({mainSessionId:'main',mainSessionMemoryEnabled:true}),integration=()=>({mode:'autonomous-life',revision:p.revision}),clock=()=>stamp+1000
 const gateway=createLifeMemoryGateway({dataDir:root,getAccountTag:()=>p.accountTag,now:clock,getConfig:config,logger})
 let failed=false,models=0,writes=0
 const coordinator=createLifeMemoryCoordinator({dataDir:root,getAccountTag:()=>p.accountTag,getAccountEpoch:()=>p.epoch,now:clock,memoryGateway:{...gateway,recordEvents(...args){if(!failed){failed=true;throw Error('temporary disk failure')}return gateway.recordEvents(...args)}},lifeReflection:{addEvents:()=>assert.fail('private experience not public reflection')},logger})
 const memory=createLongTermMemory({dataDir:root,dshHome:root,getConfig:config,getSessionIntegration:integration,defineTool:x=>x,captureRecallObservation:()=>({accountTag:p.accountTag,epoch:p.epoch}),writeSelfExperience:(input,isCurrent)=>{writes++;return coordinator.recordExperience(input,isCurrent)},logger})
 const consumer=createMainSessionExperienceConsumer({source,groupPendingTurns:true,invokeModel:async()=>{models++;return JSON.stringify({groupComplete:true,experiences:[{kind:'mutual',text:autoSummary,evidence:first},{kind:'mutual',text:'我和主人讨论了新的阅读与学习计划',evidence:second}]})},remember:input=>memory.rememberCompletedExperience(input),logger})
 try{
  const result=await consumer.tick();assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(result.persistence,{saved:2,queued:0,unconfirmed:0});assert.equal(models,1);assert.equal(writes,2);assert.equal(coordinator.status().pending,0);assert.equal(gateway.semanticCandidates({kinds:['experience']}).length,2)
  assert.equal((await consumer.tick()).skipped,'no-new-turn');assert.equal(models,1);assert.equal(writes,2)
 }finally{source.stop();memory.stop();coordinator.stop();gateway.close();rmSync(root,{recursive:true,force:true})}
})

for(const tag of ['0123456789abcdef',''])test(`single owner extraction adopts a legal semantic impression after source settlement (${tag||'offline'})`,async()=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-owner-decay-')), {h,p,source}=fixture();p.accountTag=tag;source.refresh();observedConversation(h)
 let clock=stamp,offered,accepted=0,calls=0;const config=()=>({mainSessionId:'main',mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}),logger={warn(){},info(){}}
 const gateway=createLifeMemoryGateway({dataDir:root,getAccountTag:()=>p.accountTag,now:()=>clock,getConfig:config,logger})
 const coordinator=createLifeMemoryCoordinator({dataDir:root,getAccountTag:()=>p.accountTag,getAccountEpoch:()=>p.epoch,now:()=>clock,memoryGateway:gateway,lifeReflection:{addEvents:()=>assert.fail("private only")},logger})
 try{
  assert.equal((await coordinator.recordExperience({memoryKind:'learning',eventId:'old-owner-local',sourceText:'本次整理关于手工创作和耐心学习的真实经历',semanticSummary:'我认真整理了手工创作的学习笔记并逐渐理解从基础开始练习的过程',importance:.65})).ok,true)
  const row=JSON.parse(readFileSync(join(root,'life-memory','episodic.json'),'utf8')).episodes[0],due=Math.ceil(row.at+30*(.6+.65*1.35)*.6*86400000)+1;clock=due-43200000
  const summary='我还记得手工创作需要慢慢练习的体会',revision=p.revision,epoch=p.epoch
  const consumer=createMainSessionExperienceConsumer({source,prepareDecay:({isCurrent,maxChars})=>{offered=gateway.prepareSemanticDecay({scopes:[{visibility:'private-session',accountTag:tag}],isCurrent,canAdopt:()=>p.allowed&&p.accountTag===tag&&p.revision===revision&&p.epoch===epoch,maxChars});return {...offered,accept:raw=>{accepted+=gateway.acceptSemanticDecay(offered,raw)}}},invokeModel:async prompt=>{calls++;const data=JSON.parse(prompt.match(/<decay_data>(.*?)<\/decay_data>/s)[1]);assert.equal(data.length,1);return JSON.stringify({experiences:[],decay_candidates:[{ref:data[0].ref,summary}]})},remember:()=>assert.fail('no new experience'),logger})
  const result=await consumer.tick();assert.equal(result.ok,true,JSON.stringify(result));assert.equal(calls,1);assert.equal(accepted,1);clock=due;gateway.decay();const live=gateway.semanticCandidates({domain:'main-session',role:'owner',kinds:['experience']})[0];assert.equal(live.summary,summary)
 }finally{source.stop();coordinator.stop();gateway.close();rmSync(root,{recursive:true,force:true})}
})
