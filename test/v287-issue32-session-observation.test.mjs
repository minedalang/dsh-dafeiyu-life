import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {createRequire} from 'node:module'
import {createHostModelVerification,createHostSourceFingerprint,createHostSourceIdentity,hostSourceFingerprint} from '../lib/host-model-verification.mjs'
import {createMainSessionSource} from '../lib/main-session-source.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
import {resolveLocalOwnerContactScope} from '../lib/local-owner-contact-scope.mjs'

// Use the production index adapters, not a mock that silently ignores the
// refreshConfig flag or delegates observations to the full-refresh getters.
const index=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
const slice=(a,b)=>{
 const start=index.indexOf(a),end=index.indexOf(b,start)
 assert.ok(start>=0&&end>start)
 return index.slice(start,end)
}
const scope='0123456789abcdef',character='fixture-character'
function fixture(t,mode='autonomous-life',{realModel=false}={}){
 const dir=mkdtempSync(join(tmpdir(),'dsh-issue32-'))
 const cfg={mainSessionId:'main',masterEnabled:true,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,
  ownerSpontaneousChatEnabled:true,mainSessionShortPauseEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active'}
 const settingsRow={row:{user:{ownerSpontaneousChatEnabled:true}}},touchedKeys=new Set()
 const caps={automaticMemory:true,autonomous:true,persona:true,bridge:true}
 let generation=1,revision=1,account=mode==='autonomous-life'?scope:'',blocked=false,refreshes=0,describes=0,localChecks=0,now=1000000
 let nextPatch=null,failRefresh=false,observerReceipts=0
 const listeners=new Map(),session={id:'main',seq:0},ctx={on(name,fn){
  let set=listeners.get(name);if(!set)listeners.set(name,set=new Set());set.add(fn);return ()=>set.delete(fn)
 }}
 const agent={id:'session-main',session,ctx,status:'idle',followup:async()=>assert.fail('observation must not contact host')}
 const refreshCfg=()=>{refreshes++;if(failRefresh){cfg.masterEnabled=false;throw Error('bad config')}if(nextPatch){Object.assign(cfg,nextPatch);nextPatch=null}}
 const accountBinding={generation:()=>generation,characterId:()=>character,status:()=>({blocked:blocked||!account,reason:blocked?'uid-mismatch':account?'ready':'unbound'})}
 const getSessionIntegration=()=>({mode,revision}),sessionIntegration={getCapabilities:()=>caps}
 let standaloneMemoryModelReady=()=>true,changeModelSource
 if(realModel){
  // Exercise the production index verification adapter and actual memory-ready
  // function rather than replacing the model gate with a constant.
  const bootRoot=join(dir,'state'),stateDir=bootRoot,host={},route={provider:'fixture',model:'memory-model',reasoningEffort:''}
  const modelSource=join(dir,'cordis.patch.yml')
  const config=value=>`- id: llm-pi-ai\n  config:\n    providers:\n      fixture:\n        endpoint: !!js "${value}"\n`
  mkdirSync(stateDir)
  writeFileSync(modelSource,config('fixture-A'))
  const {hostVerification,hostSourceIdentity}=new Function('createHostModelVerification','createHostSourceFingerprint','createHostSourceIdentity','stateDir','hostLlmService','ctx','dirname','bootRoot',
   slice('  const hostFingerprint=createHostSourceFingerprint(', '  const hostDefaultRoute=')+';return {hostVerification,hostSourceIdentity}')(createHostModelVerification,createHostSourceFingerprint,createHostSourceIdentity,stateDir,()=>host,ctx,dirname,bootRoot)
  writeFileSync(join(stateDir,'host-model-verified-v1.json'),JSON.stringify({version:1,verified:[{...route,fingerprint:hostSourceFingerprint(dir,route),checkedAt:'2026-01-01T00:00:00Z'}]}))
  standaloneMemoryModelReady=new Function('cfg','localMemoryReady','platformReady','hostModel','hostVerification','currentHostMemoryRoute',
   slice('  function standaloneMemoryModelReady(){','  async function invokeMemoryPrompt(')+';return standaloneMemoryModelReady')(cfg,()=>true,()=>false,()=>host,hostVerification,()=>route)
  assert.equal(standaloneMemoryModelReady(),true)
  assert.equal(hostSourceIdentity(route),'source:'+hostSourceFingerprint(dir,route))
  changeModelSource=()=>writeFileSync(modelSource,config('fixture-B'))
 }
 const deps={cfg,settingsRow,touchedKeys,refreshCfg,accountBinding,getSessionIntegration,sessionIntegration,
  settingsDesc:()=>{describes++;return settingsRow.row},platformReady:()=>mode==='autonomous-life',
  standaloneMemoryModelReady,localSessionWillingnessScopeForConfig:c=>c.mainSessionId==='main'?scope:'',
  resolveLocalOwnerContactScope:input=>{localChecks++;return resolveLocalOwnerContactScope(input)}}
 const bridgeOptions=new Function(...Object.keys(deps),slice('  const localOwnerContactExplicit=','  const localOwnerResumeScope=')+
  'return ({getLocalOwnerContactScope:localOwnerContactScope,'+slice('    getRecoveryGeneration:','    bindSession:async')+'})')(...Object.values(deps))
 const policyDeps={cfg,refreshCfg,accountBinding,getSessionIntegration,sessionIntegration,
  semanticRuntimeClosing:false,integrationAvailable:()=>true,disasterPending:()=>false,migrationPending:()=>false,
  trustedLifeAccountTag:()=>blocked?'':account}
 const getPolicy=new Function(...Object.keys(policyDeps),'return ({'+slice('    getPolicy:({refreshConfig=true}','    getAgent:()=>mainSessionBridge?.boundLiveAgent()')+'}).getPolicy')(...Object.values(policyDeps))
 let bridge
 const source=createMainSessionSource({getPolicy,getAgent:()=>bridge.boundLiveAgent(),getEventContext:()=>ctx,
  onOwnerExpression:()=>{observerReceipts++}})
 bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:()=>cfg,
  getWatched:()=>[],getComments:()=>[],getSessionIntegration,getAccountTag:()=>blocked?'':account,
  sourceObserver:source,now:()=>now,...bridgeOptions})
 t.after(()=>{bridge.stop();rmSync(dir,{recursive:true,force:true})})
 source.refresh();bridge.refreshIntegration()
 const emit=(type,data={},surfaceOp)=>{
  const event={seq:session.seq++,time:now++,type,data,surfaceOp}
  for(const fn of [...(listeners.get('session/event')||[])])fn(session,event)
 }
 const message=(id='human',kind='user')=>({id,role:'user',source:{kind},content:[{type:'text',text:'real owner input'}]})
 const begin=(msg=message())=>{
  for(const fn of listeners.get('agent/inbox/inserted')||[])fn({message:msg})
  emit('turn/start',{turn:1});emit('user/message',msg,'append');emit('step/start',{turn:1,step:0})
 }
 const end=()=>{
  emit('assistant/message',{turn:1,step:0,message:{id:'reply',role:'assistant',source:{kind:'model'},content:[{type:'text',text:'real reply'}]}},'append')
  emit('turn/end',{turn:1,reason:{kind:'completed'}})
 }
 return {source,bridge,cfg,caps,session,listeners,begin,end,emit,message,settingsRow,changeModelSource,counts:()=>({refreshes,describes,localChecks,observerReceipts}),
  stage:patch=>{nextPatch=patch},fail:()=>{failRefresh=true},changeAccount:()=>{generation++;account='fedcba9876543210'},block:()=>{blocked=true},
  changeRevision:()=>{revision++},advance:()=>{now+=120000}}
}
for(const mode of ['autonomous-life','memory-foundation'])test('Issue 32: real adapters and both listeners do not reload configuration on ordinary events: '+mode,t=>{
 const x=fixture(t,mode)
 assert.equal(x.listeners.get('session/event').size,2)
 const before=x.counts()
 // A host-wide event for another Session must not read policy or its payload.
 const poison=new Proxy({},{get(){assert.fail('foreign event body accessed')}})
 for(const fn of x.listeners.get('session/event'))fn({id:'other'},poison)
 assert.deepEqual(x.counts(),before)
 x.begin()
 for(let i=0;i<1000;i++)x.emit('tool/call',{turn:1,step:0,callId:'call-'+i,name:'fixture_tool'})
 x.end()
 const after=x.counts()
 assert.equal(after.refreshes,before.refreshes)
 assert.equal(after.describes,before.describes)
 assert.equal(after.localChecks-before.localChecks,mode==='memory-foundation'?1006:0)
 assert.equal(x.source.status().completedTurns,1)
 const turn=x.source.nextPendingTurn()
 assert.equal(turn.sources.length,2)
 assert.ok(x.counts().refreshes>after.refreshes,'actual source consumption must refresh')
 if(mode==='autonomous-life'){
  x.advance();assert.equal(x.bridge.shortPauseReadiness().eligible,true,'owner dialogue timing still works')
 }
})
test('Issue 32: durable read rechecks config even when the observation snapshot was stale',t=>{
 const x=fixture(t);x.begin();x.end()
 x.stage({masterEnabled:false})
 assert.equal(x.source.nextPendingTurn(),null)
 assert.equal(x.source.status().phase,'paused')
 assert.equal(x.source.status().suspendedCompletedTurns,1)
 assert.equal(x.bridge.shortPauseReadiness().eligible,false)
})
test('Issue 32: fresh check on exceptional notification receipt blocks revoked or unreadable configuration',t=>{
 for(const kind of ['pause','failure']){
  const x=fixture(t);x.begin(x.message('notice','dafeiyu-life-owner-chat'))
  if(kind==='pause')x.stage({masterEnabled:false});else x.fail()
  x.end();assert.equal(x.counts().observerReceipts,0)
  assert.notEqual(x.source.status().phase,'observing')
 }
})
test('Issue 32: current live generations, account and capability revocations still retire observers',t=>{
 for(const change of ['changeAccount','block','changeRevision']){
  const x=fixture(t);x.begin();x[change]();x.end()
  assert.equal(x.source.nextPendingTurn(),null)
  assert.equal(x.listeners.get('session/event').size,0)
 }
})
test('Issue 32: local explicit grant removal is observed without describe or full refresh',t=>{
 const x=fixture(t,'memory-foundation')
 x.begin();const before=x.counts();x.settingsRow.row={user:{}}
 x.end();assert.equal(x.counts().refreshes,before.refreshes);assert.equal(x.counts().describes,before.describes)
 assert.equal(x.listeners.get('session/event').size,1,'local owner observer retired; independent memory remains')
 assert.equal(x.source.status().completedTurns,1)
})

test('Issue 32: real standalone memory proof does not reparse unchanged Cordis YAML throughout 1000 tool events',async t=>{
 const YAML=createRequire(import.meta.url)('yaml'),parse=YAML.parse
 const calls=t.mock.method(YAML,'parse',function(...args){return parse.apply(this,args)})
 const warnings=[]
 const warning=w=>{if(w.code==='TAG_RESOLVE_FAILED')warnings.push(w)}
 process.on('warning',warning);t.after(()=>process.off('warning',warning))
 const x=fixture(t,'memory-foundation',{realModel:true})
 assert.equal(x.listeners.get('session/event').size,2)
 assert.ok(calls.mock.callCount()>0,'real source YAML must be parsed')
 const before=x.counts(),beforeParse=calls.mock.callCount()
 x.begin()
 for(let i=0;i<1000;i++)x.emit('tool/call',{turn:1,step:0,callId:'call-'+i,name:'fixture_tool'})
 x.end()
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(warnings,[])
 assert.equal(x.counts().refreshes,before.refreshes)
 assert.equal(x.counts().describes,before.describes)
 assert.equal(x.counts().localChecks-before.localChecks,1006)
 assert.equal(x.source.status().completedTurns,1)
 assert.equal(calls.mock.callCount(),beforeParse,'1000 events and turn lifecycle must not reparse unchanged YAML')
 t.diagnostic('real YAML.parse calls during 1000 tool events plus turn lifecycle: '+(calls.mock.callCount()-beforeParse))
 x.changeModelSource()
 x.emit('turn/start',{turn:2})
 assert.equal(calls.mock.callCount(),beforeParse+1,'changed source must be parsed on the very next event')
 assert.equal(x.listeners.get('session/event').size,1,'changed source invalidates local owner model proof; memory source remains independent')
})
