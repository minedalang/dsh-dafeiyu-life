import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInstanceWork} from '../lib/instance-shutdown.mjs'
import {runHostModelText,resolveHostModelRoute} from '../lib/host-model-call.mjs'
import {withDefaultModelEffort,configuredTaskModelRoute,taskModelEffortSource} from '../lib/model-routing.mjs'
import {createPrivateConversationExperiences} from '../lib/private-conversation-experiences.mjs'

const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
// Git may check out index.js with LF or CRLF; normalize only the test input.
function slice(from,to,source=src){
 const normalized=source.replace(/\r\n/g,'\n')
 const start=normalized.indexOf(from)
 assert.ok(start>=0,`missing source start: ${from}`)
 const end=normalized.indexOf(to,start+from.length)
 assert.ok(end>start,`missing source end: ${to}`)
 return normalized.slice(start,end)
}
// Execute the actual production composition callbacks and router bodies, with
// an isolated host service and admission fixture. No real providers or platform.
function callback(section,tail){
 const body=slice(section,tail),line=body.split('\n').find(x=>x.trim().startsWith('invokeModel:'))
 assert.ok(line);return line.trim().slice('invokeModel:'.length).split(',getConfig:')[0].replace(/,$/,'')
}
function setup(){
 const cfg={masterEnabled:true,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,
  mainSessionReflectionModelProvider:'reflect-provider',mainSessionReflectionModelId:'reflect-model',mainSessionReflectionReasoningEffort:'high',
  mainSessionMemoryModelProvider:'recall-provider',mainSessionMemoryModelId:'recall-model',mainSessionMemoryReasoningEffort:'low',
  interactionModelProvider:'chat-provider',interactionModelId:'chat-model'}
 const requests=[],tasks=[],journal=[],lanes=[]
 let standalone=false,verified=true,current=true,epoch=1,mode='autonomous-life',modeRevision=1,tag='0123456789abcdef',account={blocked:false},automaticMemory=true,maintenance=false,answer=()=>'{"experiences":[]}',fail=false
 const llm={listProviders:()=>['reflect-provider','recall-provider','chat-provider'],async *stream(req){requests.push(req);if(fail)throw Error('fixture provider error');yield {type:'text-delta',text:answer(req)};yield {type:'finish',reason:{kind:'stop'}}}}
 const model=async(native,prompt,custom,maxChars,timeoutMs)=>runHostModelText({llm:native,prompt,custom:withDefaultModelEffort(cfg,custom),maxChars,timeoutMs})
 const deps={instanceWork:createInstanceWork(),cfg,localMemoryReady:()=>true,platformReady:()=>!standalone,standaloneMemoryModelReady:()=>verified,
  getSessionIntegration:()=>({mode,revision:modeRevision}),trustedLifeAccountTag:()=>tag,accountBinding:{generation:()=>epoch,status:()=>account},sessionIntegration:{getCapabilities:()=>({automaticMemory})},integrationAvailable:()=>mode!=='unavailable',semanticRuntimeClosing:false,disasterPending:()=>maintenance,migrationPending:()=>false,automaticSession:{current:()=>current},sessionIntegrationPaused:()=>Error('session-integration-paused'),
  lifeResourceScheduler:{run:async(opt,work)=>{lanes.push(opt.lane);return work()},runOwnerMemory:async(work)=>{lanes.push('owner-memory');return work()}},lifeSocialScope:{getStore:()=>null},
  modelInvocationJournal:{record:r=>journal.push(r)},refreshCfg:()=>{},hostModel:()=>llm,hostText:model,hostSelection:()=>({}),runHostModelText,withDefaultModelEffort,configuredTaskModelRoute,taskModelEffortSource,resolveHostModelRoute,hostUnavailable:()=>Error('host unavailable'),boundedText:(s,n)=>s.slice(0,n),recordModelTask:(_dir,task)=>tasks.push(task),stateDir:'fixture'}
 const code=slice('  const reflectionModelConfig=', '  const hostUnavailable=')+slice('  async function invokeMemoryPrompt(', '  const replyIdentityContext =')
 const reflect=callback('lifeReflection = createLifeReflection({',"  instanceShutdown.register('reflection-work'"),extract=callback('privateConversationExperiences=createPrivateConversationExperiences({','  privateConversationExperiences.start()'),consolidate=callback('memoryConsolidator=createMemoryConsolidator({','  const captureConsolidationCurrent=')
 const independentScope=slice('    getIndependentMainSessionScope:()=>{','    onIndependentIdle:').trim().replace(/^getIndependentMainSessionScope:/,'').replace(/,$/,'')
 const router=new Function(...Object.keys(deps),code+`\nreturn {independentScope:${independentScope},reflect:${reflect},extract:${extract},consolidate:${consolidate},recall:invokeMemoryPrompt}`)(...Object.values(deps))
 return {cfg,requests,tasks,journal,lanes,router,setStandalone:v=>standalone=v,setVerified:v=>verified=v,setCurrent:v=>current=v,setAnswer:v=>answer=v,setFail:v=>fail=v,changeEpoch:()=>epoch++,setMode:v=>{mode=v;modeRevision++},setAccount:(t,a)=>{tag=t;account=a},setAutomaticMemory:v=>automaticMemory=v,setMaintenance:v=>maintenance=v}
}

test('reflection, private extraction and platform consolidation use the configured reflection model; retrieval remains separate',async()=>{
 const s=setup()
 await s.router.reflect('reflect',100)
 await s.router.extract('extract',100)
 await s.router.consolidate('consolidate',100)
 await s.router.recall('recall',100)
 assert.deepEqual(s.requests.map(x=>[x.provider,x.model,x.reasoningEffort]),[
  ...Array.from({length:3},()=>['reflect-provider','reflect-model','high']),['recall-provider','recall-model','low']])
 assert.ok(s.requests.every(x=>x.tools.length===0))
 assert.deepEqual(s.tasks,['reflection','reflection','reflection','memory'])
 assert.deepEqual(s.journal.map(x=>x.scene),s.tasks)
 assert.deepEqual(s.lanes,['background','background','background','background'])
 s.cfg.mainSessionMemorySemanticEnabled=false
 await s.router.extract('still extract',100)
 assert.equal(s.requests.at(-1).model,'reflect-model')
 await assert.rejects(s.router.consolidate('disabled',100),/独立记忆检索没有开启/)
 await assert.rejects(s.router.recall('disabled',100),/独立记忆检索没有开启/)
 assert.equal(s.requests.length,5)
})

test('existing standalone consolidation and retrieval retain the verified independent memory route',async()=>{
 const s=setup();s.setStandalone(true);s.setMode('memory-foundation')
 await s.router.consolidate('local consolidation',100);await s.router.recall('local recall',100)
 assert.deepEqual(s.requests.map(x=>x.model),['recall-model','recall-model'])
 assert.deepEqual(s.lanes,['owner-memory','owner-memory'])
 // Platform automaticSession is deliberately unavailable in memory-foundation;
 // the standalone memory route is pinned to its own host mode/revision instead.
 s.setCurrent(false);await s.router.recall('local-only while platform scope is paused',100)
 assert.equal(s.requests.length,3)
 s.setAnswer(()=>{s.setMode('autonomous-life');return '{"experiences":[]}'});
 await assert.rejects(s.router.recall('stale local mode',100),/session-integration-paused/)
 s.setVerified(false);await assert.rejects(s.router.consolidate('not verified',100),/session-integration-paused/)
 assert.equal(s.requests.length,4)
})

test('reflection failure does not silently switch to another model; master and stale result gates remain',async()=>{
 const s=setup();s.setFail(true)
 await assert.rejects(s.router.extract('failure',100),/fixture provider error/)
 await assert.rejects(s.router.consolidate('failure',100),/fixture provider error/)
 assert.deepEqual(s.requests.map(x=>x.model),['reflect-model','reflect-model'])
 s.setFail(false);s.cfg.masterEnabled=false
 await assert.rejects(s.router.extract('paused',100),/大肥鱼已暂停/)
 assert.equal(s.requests.length,2)
 s.cfg.masterEnabled=true;s.setAnswer(()=>{s.changeEpoch();return '{"experiences":[]}'})
 await assert.rejects(s.router.extract('stale',100),/scope-changed/)
 await assert.rejects(s.router.consolidate('stale',100),/session-integration-paused/)
 assert.equal(s.requests.length,4)
})

test('actual private buffer uses the production extraction callback and only commits same-domain evidence',async()=>{
 const s=setup(),dir=mkdtempSync(join(tmpdir(),'fish-dev4-reflect-route-')),now=1_800_000_000_000,events=[]
 try{
  s.setAnswer(req=>{const prompt=req.messages[0].content[0].text,turns=JSON.parse(prompt.match(/<conversation_data>(\[.*?\])<\/conversation_data>/s)[1]);assert.equal(turns.length,1);return JSON.stringify({experiences:[{kind:'reported',text:'对方在本次交流中提到了对天文观察的兴趣。',evidence:[turns[0].id]}]})})
  const worker=createPrivateConversationExperiences({dataDir:dir,getConfig:()=>s.cfg,getAccountTag:()=> '0123456789abcdef',now:()=>now,invokeModel:s.router.extract,recordEvents:async rows=>{events.push(...rows);return {ok:true,admitted:true}},logger:{warn(){}}})
  await worker.observe({uid:'123',role:'friend',eventId:'fixture-one',text:'我最近喜欢天文观察',at:now})
  await worker.markSettled({uid:'123',role:'friend'})
  assert.equal((await worker.tick()).created,1);assert.equal(s.requests[0].model,'reflect-model')
  assert.equal(events[0].visibility,'friend-private');assert.equal(events[0].subjectUid,'123');assert.equal(events[0].kind,'private-social')
  assert.equal(worker.status().pendingMessages,0)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('invalid explicit host model routes do not silently fall back to a different model',()=>{
 assert.throws(()=>resolveHostModelRoute({}, {provider:'custom-provider'}),/没有可用的默认 Provider/)
 assert.throws(()=>resolveHostModelRoute({provider:'host-provider',model:'host-model'}, {provider:'custom-provider',model:'custom-model',reasoningEffort:'{\"budget\":3000}'}),/只支持字符串/)
})


test('dev.9 independent production scope allows verified local memory but cannot grant platform or maintenance access',async()=>{
 const s=setup();const scope=s.router.independentScope
 assert.equal(scope(),null)
 s.setStandalone(true);s.setMode('memory-foundation');s.setAccount('',{blocked:true,reason:'unbound'});const initial=scope();assert.ok(initial)
 const isCurrent=()=>scope()===initial
 await s.router.recall('owner only',100,{consolidation:true,isCurrent})
 assert.deepEqual(s.lanes,['owner-memory']);assert.equal(s.requests[0].model,'recall-model');assert.equal(s.requests[0].tools.length,0)
 s.setAnswer(()=>{s.changeEpoch();return '{"experiences":[]}'});await assert.rejects(s.router.recall('scope changed',100,{consolidation:true,isCurrent}),/session-integration-paused/)
 s.setVerified(false);assert.equal(scope(),null);s.setVerified(true)
 s.setMaintenance(true);assert.equal(scope(),null);s.setMaintenance(false)
 s.setAutomaticMemory(false);assert.equal(scope(),null);s.setAutomaticMemory(true)
 s.cfg.masterEnabled=false;assert.equal(scope(),null);s.cfg.masterEnabled=true
 s.setAccount('',{blocked:true,reason:'mismatch'});assert.equal(scope(),null)
 s.setAccount('0123456789abcdef',{blocked:false});s.setStandalone(false);s.setAnswer(()=>'{"experiences":[]}');assert.ok(scope())
 await s.router.recall('platform configured memory only',100,{consolidation:true,isCurrent:()=>Boolean(scope())});assert.equal(s.requests.at(-1).model,'reflect-model')
 s.setMode('autonomous-life');assert.equal(scope(),null)
})


test('standalone memory records actual route admission separately from pre-dispatch rejection',async()=>{
 const s=setup();s.setStandalone(true);s.setMode('memory-foundation')
 await assert.rejects(s.router.recall('revoked before dispatch',100,{isCurrent:()=>false}),/session-integration-paused/)
 assert.equal(s.requests.length,0);assert.equal(s.journal.at(-1).admitted,false)
 s.setFail(true)
 await assert.rejects(s.router.recall('provider rejected',100),/fixture provider error/)
 assert.equal(s.requests.length,1);assert.equal(s.journal.at(-1).admitted,true)
 s.setFail(false);await s.router.recall('recovered',100)
 assert.equal(s.journal.at(-1).admitted,true)
 assert.equal(s.journal.at(-1).error,undefined)
})
