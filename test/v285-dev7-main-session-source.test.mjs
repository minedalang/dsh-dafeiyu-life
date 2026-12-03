import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMainSessionSource} from '../lib/main-session-source.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'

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
  const deps={createMainSessionSource,cfg,refreshCfg:()=>refreshes++,getSessionIntegration:()=>({mode:'memory-foundation',revision}),sessionIntegration:{getCapabilities:()=>({automaticMemory})},integrationAvailable:()=>true,
   semanticRuntimeClosing:false,disasterPending:()=>maintenance,migrationPending:()=>false,accountBinding:{status:()=>account,generation:()=>epoch},trustedLifeAccountTag:()=>tag}
  const src=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
  const start=src.indexOf('  const mainSessionSource = createMainSessionSource({'),end=src.indexOf('  mainSessionBridge = createMainSessionBridge({',start)
  assert.ok(start>=0&&end>start);assert.match(src.slice(end),/sourceObserver:mainSessionSource/)
  const source=new Function(...Object.keys(deps),'getBridge',`let mainSessionBridge={boundLiveAgent:()=>getBridge().boundLiveAgent()};${src.slice(start,end)}\nreturn mainSessionSource`)(...Object.values(deps),()=>bridge)
  bridge=createMainSessionBridge({dataDir:home,agents:{list:()=>[h.agent]},getConfig:()=>cfg,getWatched:()=>[],getComments:()=>({rows:[]}),sourceObserver:source})
  bridge.start();h.begin();h.user();h.step();h.assistant();h.end('completed')
  assert.equal(source.latestSources()[0].accountTag,'');assert.equal(bridge.status().sourceObservation.users,1);assert.equal(bridge.sessionDirectory().sourceObservation,undefined)
  const before=refreshes;source.status();assert.equal(refreshes,before)
  assert.ok(!JSON.stringify(bridge.status().sourceObservation).includes('PRIVATE'));assert.deepEqual(readdirSync(home),[])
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
