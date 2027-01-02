import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {projectInnerLifeReceipt} from '../lib/life-decision-trace.mjs'
import {LifeResourceAdmissionError} from '../lib/life-resource-scheduler.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {prepareGeneralExperience,mainSessionExperienceEventId} from '../lib/life-general-experience.mjs'
import {resolveLocalOwnerContactScope,resolveLocalLifeScope} from '../lib/local-owner-contact-scope.mjs'

const SCOPE='b'.repeat(16)
const NOW=Date.parse('2026-12-11T10:00:00')
const temp=()=>mkdtempSync(join(tmpdir(),'dsh-local-owner-life-'))
const baseConfig=()=>({masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',
  ownerSpontaneousChatEnabled:true,autonomousPlannerMinutes:5,autonomousPlannerDailyLimit:24,
  autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,ownerContactPreset:'custom',
  ownerContactStartHour:0,ownerContactEndHour:24,ownerContactCooldownMinutes:1,ownerContactDailyLimit:0,
  mainSessionId:'owner-session'})

function plannerFixture(t,{answer='{"action":"talk_to_owner","id":"owner-idle","reason":"想和主人聊聊"}',onModel=()=>{},ready=true,extra={},stateDir=null,startAt=NOW}={}){
  const dir=stateDir||temp();if(!stateDir)t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const cfg=baseConfig(),calls=[],traces=[]
  let scope=SCOPE,generation=4,modelCalls=0,ownerCalls=0,clock=startAt
  const ledger=createLifeOpportunities({stateDir:dir,getCredential:()=>null,getAccountTag:()=>'',getThoughtScope:()=>scope,now:()=>clock})
  const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock,getConfig:()=>cfg,getTodos:()=>{throw Error('local-only lane must not read platform TODOs')},
    getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>generation,
    isLocalOwnerMode:()=>Boolean(scope),getLocalOwnerScope:()=>scope,
    isLocalOwnerSessionCurrent:expected=>Boolean(scope)&&scope===expected,
    getOwnerChatReadiness:()=>typeof ready==='function'?ready():ready?{eligible:true,idleEligible:true,idleSourceKey:scope+':idle:2026-12-11'}:{eligible:false,reason:'owner-contact-disabled'},
    getLifeEvents:()=>{throw Error('local-only lane must not read platform events')},
    getLifeEventStatus:()=>{throw Error('local-only lane must not read platform status')},
    getLifeCapabilities:()=>{throw Error('local-only lane must not inspect platform capabilities')},
    getLifeVoice:()=> '本地角色语境',getRetainedThoughts:s=>ledger.retainedThoughts(s),hasRetainedThoughts:s=>ledger.hasRetainedThoughts(s),updateRetainedThoughts:r=>ledger.updateThoughts(r),...extra,
    getLocalInnerExperiences:options=>{const x=extra.getLocalInnerExperiences?.(options);return options.availabilityOnly?Boolean(x?.rows?.length&&x.isCurrent()):x},
    invokeModel:async prompt=>{modelCalls++;calls.push(prompt);onModel({setScope:v=>scope=v,setGeneration:v=>generation=v});return typeof answer==='function'?answer(prompt):answer},
    runOwnerChat:async args=>{ownerCalls++;traces.push(args);return {ok:true,queued:true,delivered:false,reason:'host-followup-accepted'}},
    beginDecisionTrace:()=>({id:'trace-local',step:(stage,fields)=>traces.push({stage,at:clock,...fields}),finish:row=>traces.push({finish:row})}),
    executeRead:async()=>{throw Error('not used')},updateTodo:async()=>{throw Error('not used')},reflect:async()=>{throw Error('not used')},
  })
  return {planner,cfg,calls,traces,ledger,dir,advance:()=>{clock+=360000},get modelCalls(){return modelCalls},get ownerCalls(){return ownerCalls},setScope:v=>scope=v,setGeneration:v=>generation=v}
}


test('local owner scope requires explicit saved permission and every existing local capability',()=>{
  const config={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',ownerSpontaneousChatEnabled:true}
  const capabilities={autonomous:true,persona:true,bridge:true}
  const base={platformReady:false,config,capabilities,standaloneMemoryModelReady:true,explicitPermission:true,localSessionScope:SCOPE}
  assert.equal(resolveLocalOwnerContactScope(base),SCOPE)
  assert.equal(resolveLocalOwnerContactScope({...base,explicitPermission:false}),'')
  assert.equal(resolveLocalOwnerContactScope({...base,platformReady:true}),'')
  assert.equal(resolveLocalOwnerContactScope({...base,standaloneMemoryModelReady:false}),'')
  assert.equal(resolveLocalOwnerContactScope({...base,capabilities:{...capabilities,bridge:false}}),'')
  assert.equal(resolveLocalOwnerContactScope({...base,localSessionScope:'not-an-account-scope'}),'')
  assert.equal(resolveLocalOwnerContactScope({...base,config:{...config,ownerSpontaneousChatEnabled:false}}),'')
})

test('local-only Life planner makes one voluntary owner choice without reading platform candidates',async t=>{
  const x=plannerFixture(t)
  const result=await x.planner.tick()
  assert.equal(result.action,'talk_to_owner')
  assert.equal(result.result,'owner-chat-queued')
  assert.equal(result.modelCalled,true)
  assert.equal(x.modelCalls,1)
  assert.equal(x.ownerCalls,1)
  assert.equal(x.traces.find(row=>row?.id===undefined&&row?.stage==='execution-result')?.delivery,'host-queued-not-delivered')
  assert.equal(x.traces.find(row=>row.stage==='model-input')?.ownerIdleGate,'eligible')
  assert.equal(x.traces.find(row=>row.stage==='model-input')?.ownerSilenceGate,'not-checked')
  assert.match(x.calls[0],/本地 DSH 主 Session 模式/)
  assert.match(x.calls[0],/不提供 B站账号、联系人、私信、评论、视频/)
  assert.doesNotMatch(x.calls[0],/B站 UID|BV1[A-Za-z0-9]{9,}/)
  const resultAgain=await x.planner.tick()
  assert.equal(resultAgain.skipped,'cooldown')
  assert.equal(x.modelCalls,1)
})

test('local Life can freely skip; no owner contact is queued',async t=>{
  const x=plannerFixture(t,{answer:'{"action":"skip","reason":"想先休息"}'})
  const result=await x.planner.tick()
  assert.equal(result.action,'skip')
  assert.equal(result.result,'voluntary-rest')
  assert.equal(x.ownerCalls,0)
})

test('invalid local action and stale local Session generation cannot trigger owner contact',async t=>{
  const invalid=plannerFixture(t,{answer:'{"action":"reach_out_friend","id":"friend-1"}'})
  const rejected=await invalid.planner.tick()
  assert.equal(rejected.result,'invalid-decision')
  assert.equal(invalid.ownerCalls,0)
  const stale=plannerFixture(t,{onModel:({setScope})=>setScope('c'.repeat(16))})
  const expired=await stale.planner.tick()
  assert.equal(expired.skipped,'local-scope-changed')
  assert.equal(stale.ownerCalls,0)
})

test('local owner bridge reuses the existing contact receipt ledger without enabling platform collection',async t=>{
  const dir=temp();t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const cfg=baseConfig(),messages=[]
  const agent={id:'owner-session',followup:async message=>{messages.push(message)}}
  let scope=SCOPE
  const bridge=createMainSessionBridge({dataDir:dir,agents:{list:()=>[agent],get:()=>agent},getConfig:()=>cfg,
    getWatched:()=>{assert.fail('platform watch collection must remain disabled')},getComments:()=>{assert.fail('platform comment collection must remain disabled')},
    getAccountTag:()=>'',getLocalOwnerContactScope:()=>scope,
    getSessionIntegration:()=>({mode:'memory-foundation',revision:7}),now:()=>NOW,logger:{info(){},warn(){}}})
  const readiness=bridge.idleContactCandidate(SCOPE)
  assert.equal(readiness.eligible,true)
  const result=await bridge.initiateOwnerChat({sourceKey:readiness.sourceKey,eventKind:'self-initiated',reason:'自主选择',isCurrent:()=>scope===SCOPE})
  assert.equal(result.queued,true)
  assert.equal(result.delivered,false)
  assert.equal(messages.length,1)
  assert.match(messages[0].content[0].text,/可信本地通知/)
  assert.equal(bridge.status().config.enabled,false)
  assert.equal(bridge.status().config.memoryCollect,false)
  assert.equal(bridge.status().ownerChat.enabled,true)
  assert.equal(bridge.collect().added,0)
  assert.equal((await bridge.deliver()).skipped,'integration-paused')
  assert.equal(bridge.status().ownerChat.attempts.at(-1).status,'queued')
  scope='c'.repeat(16)
  const changed=await bridge.initiateOwnerChat({sourceKey:readiness.sourceKey,eventKind:'self-initiated',isCurrent:()=>false})
  assert.equal(changed.ok,false)
  assert.equal(messages.length,1)
})

test('local owner contact resumes only the exact bound host Session under the local generation',async t=>{
  const dir=temp();t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const cfg=baseConfig(),messages=[],calls=[]
  let scope=SCOPE
  const agent={id:'owner-session',followup:async message=>{calls.push('followup');messages.push(message)}}
  const rows=[]
  const bridge=createMainSessionBridge({dataDir:dir,agents:{list:()=>rows,get:id=>rows.find(x=>x.id===id)||null},getConfig:()=>cfg,getWatched:()=>[],getComments:()=>({rows:[]}),
    getAccountTag:()=>'',getLocalOwnerContactScope:()=>scope,getSessionIntegration:()=>({mode:'memory-foundation',revision:1}),
    getWorkspaceRegistry:()=>({list:()=>[{id:'workspace',sessionIds:['owner-session']}],archivedSessionIds:[]}),
    getSessionController:()=>({resolveAgent:async id=>{calls.push('resolve:'+id);rows.push(agent);return {agent}}}),
    getRecoveryGeneration:()=>9,now:()=>NOW,logger:{info(){},warn(){}}})
  const readiness=bridge.idleContactCandidate(SCOPE)
  assert.equal(readiness.eligible,true)
  const result=await bridge.initiateOwnerChat({sourceKey:readiness.sourceKey,eventKind:'self-initiated',isCurrent:()=>scope===SCOPE})
  assert.equal(result.queued,true)
  assert.deepEqual(calls,['resolve:owner-session','followup'])
  assert.equal(messages.length,1)
  assert.equal(bridge.status().ownerChat.attempts.at(-1).status,'queued')
})

 test('local owner contact refuses a host resume if the local Session scope changes while resolving',async t=>{
  const dir=temp();t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const cfg=baseConfig(),calls=[];let scope=SCOPE
  const agent={id:'owner-session',followup:async()=>calls.push('followup')},rows=[]
  const bridge=createMainSessionBridge({dataDir:dir,agents:{list:()=>rows,get:id=>rows.find(x=>x.id===id)||null},getConfig:()=>cfg,getWatched:()=>[],getComments:()=>({rows:[]}),
    getAccountTag:()=>'',getLocalOwnerContactScope:()=>scope,getSessionIntegration:()=>({mode:'memory-foundation',revision:1}),
    getWorkspaceRegistry:()=>({list:()=>[{id:'workspace',sessionIds:['owner-session']}],archivedSessionIds:[]}),
    getSessionController:()=>({resolveAgent:async id=>{calls.push('resolve:'+id);rows.push(agent);scope='c'.repeat(16);return {agent}}}),
    getRecoveryGeneration:()=>9,now:()=>NOW,logger:{info(){},warn(){}}})
  const readiness=bridge.idleContactCandidate(SCOPE)
  const result=await bridge.initiateOwnerChat({sourceKey:readiness.sourceKey,eventKind:'self-initiated',isCurrent:()=>scope===SCOPE})
  assert.equal(result.ok,false)
  assert.deepEqual(calls,['resolve:owner-session'])
})

test('production wiring keeps local scope separate from the platform account tag',()=>{
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  assert.match(index,/getLifeAccountTag:\(\)=>platformReady\(\)\?trustedLifeAccountTag\(\):localLifeScope\(\)/)
  assert.match(index,/getLocalOwnerContactScope:localOwnerContactScope/)
  assert.match(index,/localOwnerContactExplicit=\(\)=>touchedKeys\.has\('ownerSpontaneousChatEnabled'\)\|\|settingsDesc\(\)\?\.user\?\.ownerSpontaneousChatEnabled!==undefined/)
  assert.match(index,/isLocalOwnerSessionCurrent:scope=>isLocalLifeScope\(scope\)/)
  assert.match(index,/if\(isLocalOwnerContactScope\(expectedAccount\)\)/)
})


test('local Planner admits exact silence source, does not reuse changed source or add platform candidates',async t=>{
 let key=SCOPE+':main-silence:one';const readiness=()=>({eligible:true,idleEligible:false,silenceEligible:true,silenceSourceKey:key})
 const answer='{"action":"talk_to_owner","id":"owner-silence","reason":"想继续聊"}'
 const a=plannerFixture(t,{answer,ready:readiness});assert.equal((await a.planner.tick()).result,'owner-chat-queued');assert.equal(a.traces.find(x=>x.id==='owner-silence')?.silenceSourceKey,key)
 const b=plannerFixture(t,{answer,ready:readiness,onModel:()=>{key=SCOPE+':main-silence:two'}});assert.equal((await b.planner.tick()).result,'owner-chat-blocked');assert.equal(b.ownerCalls,0)
})

test('local bridge observes only real completed dialogue, cancels old silence after new turn or permission loss',async t=>{
 const dir=temp();t.after(()=>rmSync(dir,{recursive:true,force:true}));const cfg={...baseConfig(),mainSessionSilenceFollowupEnabled:true,ownerContactSilenceMinutes:20}
 const handlers=new Map(),messages=[],session={};let at=NOW,scope=SCOPE
 const agent={id:'owner-session',session,ctx:{on:(name,fn)=>{handlers.set(name,fn);return ()=>handlers.delete(name)}},followup:async x=>messages.push(x)}
 const bridge=createMainSessionBridge({dataDir:dir,agents:{list:()=>[agent],get:()=>agent},getConfig:()=>cfg,getWatched:()=>assert.fail('no platform'),getComments:()=>assert.fail('no platform'),getAccountTag:()=>'',getLocalOwnerContactScope:()=>scope,getSessionIntegration:()=>({mode:'memory-foundation',revision:1}),now:()=>at,logger:{info(){},warn(){}}})
 assert.equal(bridge.mainSilenceCandidate().eligible,false)
 const userMessage={id:'user-turn',role:'user',source:{kind:'user'},content:[{type:'text',text:'今天聊聊音乐'}]}
 const event=(type,data,surfaceOp)=>handlers.get('session/event')(session,{type,data,surfaceOp})
 handlers.get('agent/inbox/inserted')({message:userMessage});event('turn/start',{turn:1});event('user/message',userMessage,'append');event('assistant/message',{turn:1,message:{id:'assistant-turn',role:'assistant',source:{kind:'model'},content:[{type:'text',text:'好呀'}]}},'append');event('turn/end',{turn:1,reason:{kind:'completed'}})
 at+=21*60_000;const candidate=bridge.mainSilenceCandidate();assert.equal(candidate.eligible,true,JSON.stringify(candidate));assert.match(candidate.sourceKey,/main-silence/)
 handlers.get('agent/inbox/inserted')({message:{...userMessage,id:'new-turn'}});assert.equal(bridge.mainSilenceCandidate().eligible,false)
 assert.equal((await bridge.initiateOwnerChat({sourceKey:candidate.sourceKey,eventKind:'owner-silence'})).ok,false);assert.equal(messages.length,0)
 scope='';assert.equal(bridge.mainSilenceCandidate().eligible,false)
})

test('local inner life uses exact bound Session experience then its own durable thought, and can rest with no remaining material',async t=>{
 const summary='我尝试整理纸飞机的折叠技巧并发现了新的学习方法。',thought='以后想多理解纸飞机为什么飞得远'
 const gatewayDir=temp();t.after(()=>rmSync(gatewayDir,{recursive:true,force:true}))
 const gateway=createLifeMemoryGateway({dataDir:gatewayDir,getAccountTag:()=>'',getConfig:()=>({mainSessionMemoryEnabled:true}),now:()=>NOW})
 t.after(()=>gateway.close())
 const ref={kind:'user',accountTag:'',sessionId:'owner-session',messageId:'m1',seq:10,time:NOW-1000}
 const event=prepareGeneralExperience({memoryKind:'learning',eventId:mainSessionExperienceEventId(ref.sessionId,ref.messageId,'learning',summary),semanticSummary:summary,accountTag:'',at:ref.time,mainSessionSource:{sessionId:ref.sessionId,messageId:ref.messageId}})
 assert.ok(event);assert.equal(gateway.recordEvents([event]).added,1)
 assert.deepEqual(gateway.sameSourceExperienceCandidates({accountTag:'',sources:[{...ref,sessionId:'another-room'}]}),[])
 const read=()=>gateway.sameSourceExperienceCandidates({accountTag:'',sources:[ref]})
 const snapshot=read();assert.equal(snapshot.length,1)
 let eligible=true,round=0,x
 x=plannerFixture(t,{ready:false,extra:{getLocalInnerExperiences:()=>eligible?{rows:snapshot,isCurrent:()=>eligible&&JSON.stringify(read())===JSON.stringify(snapshot)}:null},answer:p=>{
   assert.match(p,/"action":"consider_inner_life"/);assert.doesNotMatch(p,/"action":"talk_to_owner"/)
   if(round++===0){assert.ok(p.includes(summary));return JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'retain',text:thought}]})}
   assert.ok(!p.includes(summary));if(round>2){assert.ok(!p.includes(thought));return JSON.stringify({action:'skip'})}assert.ok(p.includes(thought));return JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'release',id:x.ledger.retainedThoughts(SCOPE)[0].id}]})
 }})
 assert.equal((await x.planner.tick()).result,'inner-life-considered')
 assert.equal(x.ledger.retainedThoughts(SCOPE)[0].text,thought)
 assert.equal(x.traces.findLast(row=>row.kind==='inner-life-persistence')?.code,'saved');assert.equal(x.traces.findLast(row=>row.kind==='inner-life-persistence')?.observations,1)
 const reopened=createLifeOpportunities({stateDir:x.dir,getCredential:()=>null,getAccountTag:()=>'',getThoughtScope:()=>SCOPE})
 assert.equal(reopened.retainedThoughts(SCOPE)[0].text,thought)
 assert.equal(reopened.retainedThoughts('a'.repeat(16)),null)
 eligible=false;x.advance();assert.equal((await x.planner.tick()).result,'inner-life-considered')
 assert.equal(x.traces.findLast(row=>row.kind==='inner-life-persistence')?.code,'saved');assert.deepEqual(x.ledger.retainedThoughts(SCOPE),[])
 x.advance();assert.equal((await x.planner.tick()).result,'voluntary-rest');assert.equal(x.ownerCalls,0);assert.equal(x.modelCalls,3)
})
test('local private context never enters owner followup reason; changed source cannot commit thought',async t=>{
 const summary='这是本地独处时才能使用的私人经历摘要。'
 let live=true
 const x=plannerFixture(t,{extra:{getLocalInnerExperiences:()=>({rows:[{summary}],isCurrent:()=>live})},answer:JSON.stringify({action:'consider_inner_life'}),onModel:()=>{live=false}})
 assert.equal((await x.planner.tick()).result,'local-scope-changed');assert.deepEqual(x.ledger.retainedThoughts(SCOPE),[]);assert.equal(x.ownerCalls,0)
 live=true
 const y=plannerFixture(t,{extra:{getLocalInnerExperiences:()=>({rows:[{summary}],isCurrent:()=>live})},answer:JSON.stringify({action:'talk_to_owner',id:'owner-idle',reason:summary})})
 assert.equal((await y.planner.tick()).result,'owner-chat-queued');assert.equal(y.traces.find(r=>r.id==='owner-idle').reason,'')
})

test('local control eligibility is prospective and never enables Bilibili replies or vision',async()=>{
 const {runtimeControls,planRuntimeControl}=await import('../lib/runtime-controls.mjs')
 const cfg=baseConfig(),options={localScope:SCOPE}
 const state=runtimeControls(cfg,'local',false,false,options)
 assert.equal(state.lifeRunning,true);assert.equal(state.localReady,true);assert.equal(state.platformReady,false)
 assert.equal(state.repliesAvailable,false);assert.equal(state.visionAvailable,false)
 const pause=planRuntimeControl(cfg,{control:'master',enabled:false,revision:state.revision},'local',false,false,options)
 const off={...cfg,...pause},paused=runtimeControls(off,'local',false,false,options)
 assert.equal(paused.lifeRunning,false);assert.equal(paused.masterAvailable,true)
 assert.deepEqual(planRuntimeControl(off,{control:'master',enabled:true,revision:paused.revision},'local',false,false,options),{masterEnabled:true})
 assert.throws(()=>planRuntimeControl(off,{control:'master',enabled:true,revision:paused.revision},'local',false,false,{localScope:''}),/状态已变化/)
 assert.throws(()=>planRuntimeControl(cfg,{control:'replies',enabled:true,revision:state.revision},'local',false,false,options),/先完成/)
 const stopped={...cfg,lifeAgentMode:'off',autonomousPlannerEnabled:false}
 assert.deepEqual(planRuntimeControl(stopped,{control:'life',enabled:true,revision:runtimeControls(stopped,'local',false,false,options).revision},'local',false,false,options),{lifeAgentMode:'active',autonomousPlannerEnabled:true,peakValley:false})
})
test('local thought status is only the current local scope, even while master is paused',async t=>{
 const dir=temp();t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let active=SCOPE,readScope=SCOPE
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>null,getAccountTag:()=>'',getThoughtScope:()=>active,getThoughtReadScope:()=>readScope})
 assert.equal(store.updateThoughts({accountTag:SCOPE,offered:[],updates:[{op:'retain',text:'想学习星空观察'}],isCurrent:()=>true}).ok,true)
 assert.equal(store.status().retainedThoughts.length,1)
 active=''
 const state=store.status({localOnly:true});assert.equal(state.retainedThoughts.length,1);assert.deepEqual(state.intentions,[]);assert.deepEqual(state.opportunities,[]);assert.equal(state.accountReady,false)
 readScope='';assert.deepEqual(store.status({localOnly:true}).retainedThoughts,[])
})


test('local mixed solitude exposes a rejected thought write without misreporting the solitude choice',async t=>{
 const summary='本地经历：想研究纸飞机的气流',thought='本地私密想法：想慢慢理解风的方向'
 const x=plannerFixture(t,{extra:{getLocalInnerExperiences:()=>({rows:[{summary}],isCurrent:()=>true}),
  updateRetainedThoughts:()=>({ok:false,error:'life-opportunities-ledger-busy'})},answer:p=>p.startsWith('【Life 自主选择后的私域独处】')?
  JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'retain',text:'下次继续想想风的方向'}]}):'{"action":"consider_inner_life","deepen_inner_life":true}'})
 assert.equal(x.ledger.updateThoughts({accountTag:SCOPE,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok,true)
 const result=await x.planner.tick()
 assert.equal(result.ok,true)
 assert.equal(result.result,'inner-life-considered')
 assert.deepEqual(result.thoughtReceipt,{status:'rejected',code:'storage-busy',changed:0})
 assert.deepEqual(x.ledger.retainedThoughts(SCOPE).map(row=>row.text),[thought])
 assert.equal(x.modelCalls,2)
})

for(const mode of ['revise','release','retain','skip','contact','budget','source-revoked','thought-revoked','generation'])test('local mixed contact and solitude separates private content: '+mode,async t=>{
 const summary='合成主人本地经历：想研究纸飞机的气流。',thought='合成本地私密想法：想慢慢理解风的方向',revised='准备换一个角度继续思考气流';let x,live=true,privateCalls=0
 x=plannerFixture(t,{extra:{getLocalInnerExperiences:()=>({rows:[{summary}],isCurrent:()=>live})},answer:p=>{
  if(!p.startsWith('【Life 自主选择后的私域独处】')){
   assert.ok(!p.includes(summary));assert.equal(p.includes(thought),mode!=='retain');assert.match(p,mode==='retain'?/仅新增，不提供已有想法或引用/:/仅内部生活理解/);assert.match(p,/"action":"talk_to_owner"/);assert.match(p,/"action":"consider_inner_life"/)
   return JSON.stringify(mode==='skip'?{action:'skip'}:mode==='contact'?{action:'talk_to_owner',id:'owner-idle',reason:'想聊一会儿'}:{action:'consider_inner_life',deepen_inner_life:true})
  }
  privateCalls++;assert.ok(p.includes(summary));assert.doesNotMatch(p,/"action":"(?:talk_to_owner|search_public_topic|comment_shared_dynamic)"/)
  const row=x.ledger.retainedThoughts(SCOPE)[0]
  if(mode!=='retain'){assert.ok(p.includes(thought));assert.ok(p.includes(row.id))}
  if(mode==='source-revoked')live=false
  if(mode==='thought-revoked')assert.ok(x.ledger.updateThoughts({accountTag:SCOPE,offered:[row],updates:[{op:'release',id:row.id}],isCurrent:()=>true}).ok)
  if(mode==='generation')x.setGeneration(5)
  return JSON.stringify({action:'consider_inner_life',intention_updates:[mode==='retain'?{op:'retain',text:revised}:mode==='release'?{op:'release',id:row.id}:{op:'revise',id:row.id,text:revised}]})
 }})
 if(mode!=='retain')assert.ok(x.ledger.updateThoughts({accountTag:SCOPE,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok)
 if(mode==='budget')x.cfg.autonomousPlannerDailyLimit=1
 const out=await x.planner.tick();assert.equal(out.result,mode==='skip'?'voluntary-rest':mode==='contact'?'owner-chat-queued':['source-revoked','thought-revoked','generation'].includes(mode)?'local-scope-changed':'inner-life-considered',JSON.stringify(out))
 const trace=x.traces.filter(row=>row.stage).map(({stage,...row})=>({type:stage,...row}))
 const menu=trace.find(row=>row.type==='model-input');assert.ok(menu.menuActions.includes('consider_inner_life'))
 if(!['skip','contact'].includes(mode)){
  const receipt=projectInnerLifeReceipt({steps:trace})
  assert.ok(receipt)
  assert.equal(trace.filter(row=>row.type==='model-choice'&&row.action==='consider_inner_life').length,1)
  assert.equal(receipt.state,['source-revoked','thought-revoked','generation'].includes(mode)?'interrupted':'considered')
 }
 const expanded=!['skip','contact','budget'].includes(mode);assert.equal(privateCalls,expanded?1:0);assert.equal(x.modelCalls,expanded?2:1);assert.equal(x.planner.status().runs,expanded?2:1)
 assert.equal(x.ownerCalls,mode==='contact'?1:0);assert.deepEqual(x.ledger.retainedThoughts(SCOPE).map(r=>r.text),['release','thought-revoked'].includes(mode)?[]:['revise','retain'].includes(mode)?[revised]:[thought]);assert.ok(!JSON.stringify(x.planner.status()).includes(summary))
})

for(const action of ['talk_to_owner','skip','consider_inner_life','budget'])test('A2b local mixed admission reads own thoughts but not private experiences: '+action,async t=>{
 const thought='只供独处的私密想法：以后继续想想风',summary='只供独处的真实本地经历';let x,thoughtReads=0,experienceReads=0,presenceReads=0
 x=plannerFixture(t,{extra:{
  getLocalInnerExperiences:({availabilityOnly})=>{
   if(availabilityOnly){presenceReads++;return {rows:[{summary}],isCurrent:()=>true}}
   experienceReads++;return {rows:[{summary}],isCurrent:()=>true}
  },
  getRetainedThoughts:tag=>{thoughtReads++;return x.ledger.retainedThoughts(tag)},
 },answer:p=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){
   assert.ok(thoughtReads>0&&experienceReads>0);assert.ok(p.includes(thought)&&p.includes(summary));assert.ok(p.includes('本地角色语境'))
   return JSON.stringify({action:'consider_inner_life'})
  }
  assert.ok(presenceReads>0);assert.ok(thoughtReads>0);assert.equal(experienceReads,0)
  assert.ok(p.includes(thought)&&!p.includes(summary));assert.match(p,/仅内部生活理解/)
  return JSON.stringify(action==='talk_to_owner'?{action,id:'owner-idle'}:{action:action==='budget'?'consider_inner_life':action,...(['budget','consider_inner_life'].includes(action)?{deepen_inner_life:true}:{})})
 }})
 assert.ok(x.ledger.updateThoughts({accountTag:SCOPE,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok)
 assert.equal(x.ledger.hasRetainedThoughts(SCOPE),true);assert.equal(x.ledger.hasRetainedThoughts('c'.repeat(16)),false)
 if(action==='budget')x.cfg.autonomousPlannerDailyLimit=1
 const result=await x.planner.tick()
 assert.equal(result.result,action==='talk_to_owner'?'owner-chat-queued':action==='skip'?'voluntary-rest':'inner-life-considered')
 assert.equal(x.modelCalls,action==='consider_inner_life'?2:1)
 if(action!=='consider_inner_life'){assert.ok(thoughtReads>0);assert.equal(experienceReads,0)}
 assert.deepEqual(x.ledger.retainedThoughts(SCOPE).map(row=>row.text),[thought])
})

test('empty local scheduled window can independently retain the first thought within one existing call',async t=>{
 const thought='即使没有现成经历，也可以慢慢整理自己的想法'
 const x=plannerFixture(t,{ready:false,answer:p=>{
   assert.match(p,/没有材料也成立/);assert.doesNotMatch(p,/"action":"talk_to_owner"/)
   return JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'retain',text:thought}]})
 }})
 const result=await x.planner.tick()
 assert.equal(result.result,'inner-life-considered');assert.equal(x.modelCalls,1);assert.equal(x.ownerCalls,0)
 assert.equal(x.ledger.retainedThoughts(SCOPE)[0].text,thought)
 assert.equal((await x.planner.tick()).skipped,'cooldown')
})
test('empty local mixed menu admits solitude but opens an empty thought offer before choice',async t=>{
 let x,reads=0
 const thought='我想独自安静想一会'
 x=plannerFixture(t,{extra:{getRetainedThoughts:s=>{reads++;return x.ledger.retainedThoughts(s)}},answer:p=>{
   if(p.startsWith('【Life 自主选择后的私域独处】')){assert.ok(reads>0);return JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'retain',text:thought}]})}
   assert.ok(reads>0);assert.match(p,/owner-idle/);assert.match(p,/"action":"consider_inner_life"/);assert.match(p,/仅新增，不提供已有想法或引用/)
   return JSON.stringify({action:'consider_inner_life',deepen_inner_life:true})
 }})
 const result=await x.planner.tick()
 assert.equal(result.result,'inner-life-considered');assert.equal(x.modelCalls,2);assert.equal(x.ownerCalls,0)
 assert.equal(x.ledger.retainedThoughts(SCOPE)[0].text,thought)
})

test('local ordinary choice supplies the same sanitized state and explicit solitude form with request/return evidence',async t=>{
 let stateReads=0,offered
 const r=plannerFixture(t,{ready:false,answer:'{"action":"consider_inner_life"}',extra:{getLifeVoice:({decisionState})=>{offered=decisionState;return '本地角色语境'},getLifeState:()=>{stateReads++;return {energy:34,curiosity:48,sociality:57,layers:{status:'current',longTermMood:4,shortTermValence:-3,feelings:[{mood:'warm',intensity:32,cause:'PRIVATE STATE'}]},history:[{preview:'PRIVATE HISTORY'}]}}}})
 const result=await r.planner.tick()
 assert.equal(result.result,'inner-life-considered')
 assert.equal(stateReads,1)
 const prompt=r.calls[0],input=r.traces.find(x=>x.stage==='model-input'),output=r.traces.find(x=>x.stage==='model-output')
 assert.deepEqual(offered,input.lifeState)
 assert.match(prompt,/"lifeState":\{"status":"current","energy":34,"curiosity":48,"sociality":57/)
 assert.match(prompt,/只返回一个完整 JSON 对象：\{"action":"consider_inner_life"\} 或 \{"action":"skip"/)
 assert.doesNotMatch(prompt+JSON.stringify(input),/PRIVATE STATE|PRIVATE HISTORY/)
 assert.equal(input.lifeState.energy,34);assert.equal(input.inputChars,prompt.length)
 assert.equal(input.promptHash,createHash('sha256').update('life-prompt-or-target-v1\0'+prompt).digest('hex').slice(0,16))
 assert.equal(output.promptHash,input.promptHash);assert.ok(output.outputChars>0)
 assert.equal(r.modelCalls,1);assert.equal(r.ownerCalls,0)
})

test('local owner choice is valid independently of host acceptance or a later source change',async t=>{
 for(const mode of ['accepted','source-changed','invalid']){
  let ready=true
  const r=plannerFixture(t,{ready:()=>ready?{eligible:true,idleEligible:true,idleSourceKey:SCOPE+':idle:original'}:{eligible:false,reason:'cooldown'},
   answer:mode==='invalid'?'{"action":"talk_to_owner","id":"not-offered"}':'{"action":"talk_to_owner","id":"owner-idle"}',
   onModel:()=>{if(mode==='source-changed')ready=false}})
  const out=await r.planner.tick(),choices=r.traces.filter(x=>x.stage==='model-choice')
  assert.equal(choices.length,1)
  if(mode==='invalid'){
   assert.notEqual(choices[0].code,'valid');assert.equal(out.result,'invalid-decision');assert.equal(r.ownerCalls,0)
  }else{
   assert.equal(choices[0].action,'talk_to_owner');assert.equal(choices[0].code,'valid')
   assert.equal(out.result,mode==='accepted'?'owner-chat-queued':'owner-chat-blocked')
   const receipt=r.traces.find(x=>x.stage==='execution-result')
   assert.equal(receipt.result,out.result);assert.equal(receipt.delivery,mode==='accepted'?'host-queued-not-delivered':'not-proven')
   assert.ok(r.traces.indexOf(choices[0])<r.traces.indexOf(receipt))
   assert.equal(r.ownerCalls,mode==='accepted'?1:0)
  }
 }
})

for(const scenario of ['contact','rest','forged-revise','release','invalid-action','generation','revoked','omit'])test('ordinary local choice may retain a new thought with an isolated private motivation snapshot: '+scenario,async t=>{
 const prior='以前保留的独处想法',fresh='想找主人聊聊海洋里的声音'
 let x,reads=0
 x=plannerFixture(t,{extra:{getRetainedThoughts:tag=>{reads++;return x.ledger.retainedThoughts(tag)}},answer:p=>{
  assert.ok(reads>0);assert.ok(p.includes(prior)&&p.includes(x.ledger.retainedThoughts(SCOPE)[0].id));assert.match(p,/仅内部生活理解/)
  if(scenario==='generation')x.setGeneration(5)
  if(scenario==='revoked')x.cfg.ownerSpontaneousChatEnabled=false
  return JSON.stringify({action:scenario==='invalid-action'?'reach_out_friend':scenario==='rest'?'skip':'talk_to_owner',...(scenario==='rest'?{}:{id:'owner-idle'}),...(scenario==='omit'?{}:{intention_updates:[{op:'retain',text:fresh},...(['forged-revise','release'].includes(scenario)?[{op:'release',id:scenario==='forged-revise'?'unoffered-thought':x.ledger.retainedThoughts(SCOPE)[0].id}]:[])]})})
 }})
 assert.ok(x.ledger.updateThoughts({accountTag:SCOPE,offered:[],updates:[{op:'retain',text:prior}],isCurrent:()=>true}).ok)
 const result=await x.planner.tick()
 assert.equal(x.modelCalls,1);assert.ok(reads>0)
 assert.deepEqual(x.ledger.retainedThoughts(SCOPE).map(r=>r.text),scenario==='release'?[fresh]:['contact','rest'].includes(scenario)?[prior,fresh]:[prior])
 if(['contact','rest'].includes(scenario))assert.equal(result.thoughtReceipt.status,'saved')
 if(scenario==='forged-revise')assert.equal(result.thoughtReceipt.status,'rejected')
 assert.equal(x.ownerCalls,['contact','forged-revise','release','omit'].includes(scenario)?1:0)
 assert.ok(!JSON.stringify(x.traces).includes(fresh));assert.ok(!JSON.stringify(x.planner.status()).includes(fresh))
})


test('first local thought uses the existing full optional response envelope and does not export its reason',async t=>{
 const fresh='第一次自然保留的私人想法'
 const x=plannerFixture(t,{answer:p=>{
  assert.match(p,/可选保留想法/);assert.ok(!p.includes(fresh));
  return JSON.stringify({action:'talk_to_owner',id:'owner-idle',reason:fresh,intention_updates:[{op:'retain',text:fresh}]})+' '.repeat(800)
 }})
 const out=await x.planner.tick()
 assert.equal(out.action,'talk_to_owner');assert.equal(out.thoughtReceipt.status,'saved')
 assert.equal(x.ledger.retainedThoughts(SCOPE)[0].text,fresh);assert.equal(x.modelCalls,1);assert.equal(x.ownerCalls,1)
 assert.ok(!JSON.stringify(x.traces).includes(fresh));assert.ok(!JSON.stringify(x.planner.status()).includes(fresh))
})

for(const mode of ['retain','drop','budget'])test('local mixed solitude can independently settle or decline a volatile thought without platform access: '+mode,async t=>{
 let x;const draft='想起那杯茶，凉掉了好像也不错。',final='凉茶好像也挺好喝。'
 x=plannerFixture(t,{answer:p=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){
   assert.match(p,/备选念头（尚未保存）/);assert.ok(p.includes(draft))
   assert.deepEqual(x.ledger.retainedThoughts(SCOPE),[])
   return JSON.stringify({action:'consider_inner_life',...(mode==='retain'?{intention_updates:[{op:'retain',text:final}]}:{})})
  }
  return JSON.stringify({action:'consider_inner_life',deepen_inner_life:true,intention_updates:[{op:'retain',text:draft}]})
 }})
 if(mode==='budget')x.cfg.autonomousPlannerDailyLimit=1
 const result=await x.planner.tick()
 assert.equal(result.result,'inner-life-considered');assert.equal(x.modelCalls,mode==='budget'?1:2);assert.equal(x.ownerCalls,0)
 assert.deepEqual(x.ledger.retainedThoughts(SCOPE).map(r=>r.text),mode==='retain'?[final]:[])
 assert.doesNotMatch(JSON.stringify(x.traces),new RegExp(draft+'|'+final))
 assert.equal(result.thoughtReceipt.status,mode==='retain'?'saved':mode==='drop'?'not-requested':'not-attempted')
})


for(const retain of [false,true])test('local mixed ordinary solitude is valid with one call and no private expansion: '+retain,async t=>{
 let x,reads=0,privateCalls=0
 const text='我刚才想多留意窗边的风'
 x=plannerFixture(t,{extra:{getLocalInnerExperiences:({availabilityOnly})=>{if(availabilityOnly)return true;reads++;return {rows:[{summary:'不应读取的私域经历'}],isCurrent:()=>true}}},answer:p=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){privateCalls++;return JSON.stringify({action:'consider_inner_life'})}
  assert.match(p,/普通独处无需追加模型/);assert.ok(!p.includes('不应读取的私域经历'))
  return JSON.stringify({action:'consider_inner_life',...(retain?{intention_updates:[{op:'retain',text}]}:{})})
 }})
 const result=await x.planner.tick();assert.equal(result.result,'inner-life-considered');assert.equal(x.modelCalls,1);assert.equal(x.ownerCalls,0)
 assert.equal(reads,0);assert.equal(privateCalls,0);assert.deepEqual(x.ledger.retainedThoughts(SCOPE).map(r=>r.text),retain?[text]:[])
 assert.ok(x.traces.some(row=>row.kind==='private-inner-experiences'&&row.code==='solitude-completed'))
})


for(const kind of ['provider','resource','revoked'])test('local chosen solitude preserves the choice and records only an actual provider failure: '+kind,async t=>{
 let x,recover=false,privateCalls=0
 x=plannerFixture(t,{extra:{getLocalInnerExperiences:()=>({rows:[{summary:'合成经历'}],isCurrent:()=>true})},answer:p=>{
  if(!p.startsWith('【Life 自主选择后的私域独处】'))return recover?'{"action":"skip"}':'{"action":"consider_inner_life","deepen_inner_life":true}'
  privateCalls++
  if(kind==='resource')throw new LifeResourceAdmissionError('life-resource-queue-full')
  if(kind==='revoked')x.setGeneration(5)
  throw Object.assign(Error('PRIVATE_LOCAL_ERROR'),{status:503})
 }})
 const result=await x.planner.tick(),status=x.planner.status()
 assert.equal(status.modelFailureStreak,kind==='provider'?1:0)
 assert.equal(status.runs,kind==='resource'?1:2);assert.equal(privateCalls,1)
 assert.equal(x.ownerCalls,0)
 if(kind==='revoked'){assert.equal(status.modelRetryAt,0);return}
 assert.equal(result.ok,true);assert.equal(result.result,'inner-life-considered')
 assert.equal(result.thoughtReceipt.code,'model-response-unavailable')
 assert.equal(status.recent.at(-1).result,'inner-life-considered')
 assert.doesNotMatch(JSON.stringify({result,status}),/PRIVATE_LOCAL_ERROR/)
 if(kind==='resource'){assert.equal(status.modelRetryAt,0);return}
 assert.equal(result.modelFailure.category,'upstream-gateway')
 assert.equal(status.modelFailureEvidence.httpStatus,503)
 assert.ok(status.modelRetryAt>NOW)
 assert.equal((await x.planner.tick()).skipped,'model-backoff');assert.equal(x.modelCalls,2)
 x.advance();recover=true
 assert.equal((await x.planner.tick()).result,'voluntary-rest')
 assert.equal(x.planner.status().modelFailureStreak,0)
 assert.equal(x.planner.status().modelRetryAt,0)
})

 test('local instant thought carries, releases and never enters owner contact',async t=>{
  const secret='今天想起了风的声音';let n=0
  const x=plannerFixture(t,{answer:p=>{n++;if(n===1)return JSON.stringify({action:'skip',current_thought:secret});if(n===2){assert.ok(p.includes(secret));return JSON.stringify({action:'talk_to_owner',id:'owner-idle',reason:secret,current_thought:null})}assert.ok(!p.includes(secret));return '{"action":"skip"}'}})
  assert.equal((await x.planner.tick()).result,'voluntary-rest');x.advance()
  assert.equal((await x.planner.tick()).result,'owner-chat-queued');x.advance()
  assert.equal((await x.planner.tick()).result,'voluntary-rest')
  assert.equal(x.ownerCalls,1);assert.ok(!JSON.stringify(x.traces).includes(secret));assert.deepEqual(x.ledger.retainedThoughts(SCOPE),[])
 })
 test('local instant thought is not carried across generation',async t=>{
  const secret='想看看云';let n=0
  const x=plannerFixture(t,{answer:p=>{if(++n===1)return JSON.stringify({action:'skip',current_thought:secret});assert.ok(!p.includes(secret));return '{"action":"skip"}'}})
  await x.planner.tick();x.advance();x.setGeneration(5);assert.equal((await x.planner.tick()).result,'voluntary-rest')
 })

for(const action of ['skip','consider_inner_life'])test('local quiet choice discards stale delivered experience before accepting instant thought: '+action,async t=>{
 let live=true,round=0
 const secret='由已撤回经历产生的念头'
 const x=plannerFixture(t,{ready:false,extra:{getLocalInnerExperiences:()=>live?{rows:[{summary:'本轮真实经历'}],isCurrent:()=>live}:null},answer:p=>{
  if(++round===1){assert.ok(p.includes('本轮真实经历'));live=false;return JSON.stringify({action,current_thought:secret})}
  assert.ok(!p.includes(secret));return '{"action":"skip"}'
 }})
 const result=await x.planner.tick();assert.equal(result.skipped,'local-scope-changed');assert.equal(x.ownerCalls,0)
 x.advance();assert.equal((await x.planner.tick()).result,'voluntary-rest')
 assert.ok(!JSON.stringify(x.traces).includes(secret))
})

for(const mode of ['omit','replace','release'])test('local deepening carries instant thought and settles only explicit update: '+mode,async t=>{
 let round=0;const first='想起窗外的风',second='想起雨后的树'
 const x=plannerFixture(t,{answer:p=>{
  if(++round===1)return JSON.stringify({action:'consider_inner_life',deepen_inner_life:true,current_thought:first})
  if(round===2){assert.ok(p.includes(first));return JSON.stringify({action:'consider_inner_life',...(mode==='replace'?{current_thought:second}:mode==='release'?{current_thought:null}:{})})}
  const currentLine=p.split('\n').find(line=>line.includes('【当前即时想法，仅供内部生活理解】'))||''
  assert.equal(currentLine.includes(first),mode==='omit');assert.equal(currentLine.includes(second),mode==='replace')
  assert.equal(p.includes(first),mode!=='release');if(mode==='replace')assert.ok(p.split('\n').some(line=>line.includes('先前曾关注')&&line.includes(first)))
  return '{"action":"skip"}'
 }})
 assert.equal((await x.planner.tick()).result,'inner-life-considered');assert.equal(x.modelCalls,2)
 x.advance();assert.equal((await x.planner.tick()).result,'voluntary-rest');assert.equal(x.modelCalls,3)
 assert.deepEqual(x.ledger.retainedThoughts(SCOPE),[]);assert.ok(!JSON.stringify(x.traces).includes(first));assert.ok(!JSON.stringify(x.traces).includes(second))
})

test('local private recall receives carried and retained thoughts only in private reads',async t=>{
 const instant='星空观测',retained='天文摄影';let round=0;const queries=[]
 const x=plannerFixture(t,{ready:false,extra:{getLocalInnerExperiences:({query,availabilityOnly})=>{if(!availabilityOnly)queries.push(query);return {rows:[{summary:'真实经历'}],isCurrent:()=>true}}},answer:()=>++round===1?JSON.stringify({action:'consider_inner_life',current_thought:instant,intention_updates:[{op:'retain',text:retained}]}):'{"action":"skip"}'})
 await x.planner.tick();x.advance();await x.planner.tick()
 assert.equal(queries[0],'');assert.ok(queries[1].includes(instant));assert.ok(queries[1].includes(retained));assert.equal(x.ownerCalls,0);assert.equal(x.modelCalls,2)
})

test('local same-source recall ranks only exact eligible experiences and preserves no-match fallback',t=>{
 const dir=temp();t.after(()=>rmSync(dir,{recursive:true,force:true}));const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>'',getConfig:()=>({mainSessionMemoryEnabled:true}),now:()=>NOW});t.after(()=>gateway.close())
 const refs=['我和主人讨论过厨房收纳与餐具整理。','我和主人讨论过星空观测与天文摄影。','我和主人讨论过星空观测摄影技巧。'].map((summary,i)=>{const ref={kind:'user',accountTag:'',sessionId:i===2?'other':'owner-session',messageId:'m'+i,seq:i+1,time:NOW-1000+i};const event=prepareGeneralExperience({memoryKind:'learning',eventId:mainSessionExperienceEventId(ref.sessionId,ref.messageId,'learning',summary),semanticSummary:summary,accountTag:'',at:ref.time,mainSessionSource:{sessionId:ref.sessionId,messageId:ref.messageId}});assert.ok(event);assert.equal(gateway.recordEvents([event]).added,1);return ref})
 const request={accountTag:'',sources:refs.slice(0,2)};const baseline=gateway.sameSourceExperienceCandidates(request);assert.equal(baseline.length,2)
 const ranked=gateway.sameSourceExperienceCandidates({...request,query:'星空观测'});assert.match(ranked[0].summary,/星空观测/);assert.deepEqual(new Set(ranked.map(r=>r.id)),new Set(baseline.map(r=>r.id)))
 assert.deepEqual(gateway.sameSourceExperienceCandidates({...request,query:'量子火星'}),baseline)
})

test('chosen local deepening uses newly accepted instant thought but mixed menu does not read private recall',async t=>{
 const instant='星空观测';const queries=[];let round=0
 const x=plannerFixture(t,{extra:{getLocalInnerExperiences:({query,availabilityOnly})=>{if(!availabilityOnly)queries.push(query);return {rows:[{summary:'真实经历'}],isCurrent:()=>true}}},answer:()=>{if(++round===1){assert.deepEqual(queries,[]);return JSON.stringify({action:'consider_inner_life',deepen_inner_life:true,current_thought:instant})}assert.deepEqual(queries,[instant]);return '{"action":"consider_inner_life"}'}})
 assert.equal((await x.planner.tick()).result,'inner-life-considered');assert.equal(x.modelCalls,2);assert.equal(x.ownerCalls,0)
})

test('local private choice presents actual experience, retained and carried thoughts before choosing a direction',async t=>{
 const instant='想起窗外的雨声',retained='有空再想想风的方向',summary='与主人交流时留下的真实生活经历'
 let round=0
 const x=plannerFixture(t,{ready:false,extra:{getLocalInnerExperiences:()=>({rows:[{summary}],isCurrent:()=>true})},answer:p=>{
  if(++round===1)return JSON.stringify({action:'consider_inner_life',current_thought:instant,intention_updates:[{op:'retain',text:retained}]})
  const direction=p.indexOf('【此刻的生活方向】')
  assert.ok(direction>=0)
  for(const text of [instant,retained,summary]){assert.ok(p.includes(text));assert.ok(p.indexOf(text)<direction,text)}
  return '{"action":"skip"}'
 }})
 assert.equal((await x.planner.tick()).result,'inner-life-considered')
 x.advance();assert.equal((await x.planner.tick()).result,'voluntary-rest')
 assert.equal(x.modelCalls,2);assert.equal(x.ownerCalls,0)
 assert.ok(!JSON.stringify(x.traces).includes(instant));assert.ok(!JSON.stringify(x.traces).includes(retained));assert.ok(!JSON.stringify(x.traces).includes(summary))
})

for(const mixed of [false,true])test('local solitude reports incomplete material truthfully at actual dispatch: '+(mixed?'chosen deeper':'ordinary private'),async t=>{
 const rows=[...Array.from({length:3},(_,i)=>({summary:String(i)+'合成私域经历长材料'.repeat(55)})),{summary:'短且完整的私域经历'}]
 let actual=[]
 const x=plannerFixture(t,{ready:mixed,extra:{getLocalInnerExperiences:()=>({rows,isCurrent:()=>true})},answer:p=>{
  if(mixed&&!p.startsWith('【Life 自主选择后的私域独处】')){
   assert.ok(!p.includes(rows[3].summary))
   return '{"action":"consider_inner_life","deepen_inner_life":true}'
  }
  assert.match(p,/private-life-material:partial/)
  const line=p.split('\n').find(l=>l.startsWith(mixed?'[{"summary"':'本地经历：[{"summary"')).replace(/^本地经历：/,'')
  actual=JSON.parse(line)
  assert.ok(line.length<=1100)
  return '{"action":"consider_inner_life"}'
 }})
 const result=await x.planner.tick()
 assert.equal(result.result,'inner-life-considered')
 assert.equal(x.modelCalls,mixed?2:1);assert.equal(x.ownerCalls,0);assert.equal(x.planner.status().runs,mixed?2:1)
 const coverage=x.traces.find(row=>row.kind===(mixed?'private-inner-material-projection':'local-inner-material-projection'))
 const full=rows.filter(row=>actual.some(a=>JSON.stringify(a)===JSON.stringify(row))).length
 assert.ok(full<rows.length&&full>0)
 assert.equal(coverage.code,'complete-row-coverage');assert.equal(coverage.candidateCount,rows.length);assert.equal(coverage.provided,full)
 const receipt=projectInnerLifeReceipt({steps:x.traces.filter(row=>row.stage).map(({stage,...row})=>({type:stage,...row}))})
 assert.equal(receipt.materialCount,full);assert.equal(receipt.state,'considered');assert.equal(receipt.persistence,'not-requested')
 assert.doesNotMatch(JSON.stringify(x.traces),/合成私域经历长材料|短且完整的私域经历/)
})

for(const variant of ['proceed','quota','scope'])test('local deeper solitude can request another natural choice without platform access: '+variant,async t=>{
 let x,n=0
 x=plannerFixture(t,{extra:{getLocalInnerExperiences:()=>({rows:[{summary:'合成经历'}],isCurrent:()=>true})},answer:p=>{
  n++
  if(n===1)return '{"action":"consider_inner_life","deepen_inner_life":true}'
  if(n===2){
   assert.match(p,/reselect_life/)
   if(variant==='scope')x.setGeneration(5)
   return '{"action":"consider_inner_life","reselect_life":true,"current_thought":"窗边的风"}'
  }
  assert.match(p,/刚才独处后你自愿/)
  assert.match(p,/窗边的风/)
  const line=p.split('\n').find(x=>x.includes('thought_ref（仅本轮编号'));const refs=JSON.parse(line.slice(line.indexOf('：[')+1,line.indexOf(']。')+1));return JSON.stringify({action:'skip',thought_ref:refs[0].ref})
 }})
 if(variant==='quota')x.cfg.autonomousPlannerDailyLimit=2
 const r=await x.planner.tick()
 assert.equal(x.ownerCalls,0)
 if(variant==='proceed'){assert.equal(n,3);assert.equal(r.reselection.result,'voluntary-rest');assert.equal(x.traces.find(s=>s.stage==='model-choice'&&s.action==='skip').thoughtLink,'instant')}
 else if(variant==='quota'){assert.equal(n,2);assert.equal(r.reselection.skipped,'quota')}
 else{assert.equal(n,2);assert.equal(r.reselection,undefined)}
})

for(const variant of ['proceed','manual','quota','quiet','revoked','provider','resource'])test('local ordinary mixed Life shares the menu-free intention phase: '+variant,async t=>{
  const idea='我突然想到风吹过树叶的声音'
  let x,motivations=0,reads=0
  x=plannerFixture(t,{ready:variant!=='quiet',extra:{
    getLocalInnerExperiences:()=>{reads++;return null},
    invokeMotivation:async p=>{
      motivations++
      assert.match(p,/尚未提供行为候选/)
      assert.doesNotMatch(p,/owner-idle|当前唯一候选菜单|talk_to_owner/)
      if(variant==='revoked')x.setGeneration(5)
      if(variant==='provider')throw Error('provider unavailable')
      if(variant==='resource')throw new LifeResourceAdmissionError('decision','deadline')
      return JSON.stringify({current_thought:idea})
    },
  },answer:p=>{
    assert.equal(p.includes(idea),['proceed','manual'].includes(variant))
    return '{"action":"skip"}'
  }})
  if(variant==='quota')x.cfg.autonomousPlannerDailyLimit=1
  const result=await x.planner.tick(variant==='manual'?{force:true}:{})
  assert.equal(motivations,['proceed','manual','revoked','provider','resource'].includes(variant)?1:0)
  assert.equal(x.modelCalls,['revoked','provider'].includes(variant)?0:1)
  if(variant==='revoked')assert.equal(result.skipped,'local-scope-changed')
  else if(variant==='provider')assert.equal(result.skipped,'model-call-failed')
  else assert.equal(result.result,'voluntary-rest')
  assert.equal(x.ownerCalls,0)
  assert.ok(!JSON.stringify(x.traces).includes(idea))
  assert.equal(x.ledger.retainedThoughts(SCOPE).length,0)
  if(['proceed','manual'].includes(variant))assert.ok(x.traces.some(r=>r.kind==='free-motivation'&&r.code==='accepted'))
  if(variant==='resource')assert.equal(x.planner.status().modelFailureStreak,0)
})


for(const variant of ['quiet','after-motivation','stale-admission','stale-provider','provider'])test('local ordinary choice settles only an actually started model reservation: '+variant,async t=>{
 let x,thinking=0,selectionCalls=0
 const idea='想在窗边安静听风'
 x=plannerFixture(t,{extra:variant==='quiet'?{}:{invokeMotivation:async p=>{if(++thinking===2){assert.ok(p.includes(idea));return '{}'}return JSON.stringify({current_thought:idea})}},answer:p=>{
   if(++selectionCalls===2){assert.ok(p.includes(idea));return '{"action":"skip"}'}
   if(['stale-admission','stale-provider'].includes(variant))x.setGeneration(5)
   if(['provider','stale-provider'].includes(variant))throw Error('provider failure after admission')
   throw new LifeResourceAdmissionError('life-resource-wait-timeout')
 }})
 const r=await x.planner.tick()
 const status=x.planner.status()
 assert.equal(status.lifeRuns,thinking+(['provider','stale-provider'].includes(variant)?1:0))
 assert.equal(status.runs,status.lifeRuns)
 assert.equal(status.modelFailureStreak,variant==='provider'?1:0)
 assert.equal(x.ownerCalls,0)
 assert.equal(x.ledger.retainedThoughts(SCOPE).length,0)
 if(variant==='provider')assert.equal(r.skipped,'model-call-failed')
 else if(['stale-admission','stale-provider'].includes(variant))assert.equal(r.skipped,'local-scope-changed')
 else {assert.equal(r.diagnosticCode,'life-resource-deferred');assert.equal(r.result,'resource-deferred')}
 if(variant==='quiet')assert.equal(status.lastAt,0)
 else assert.equal(status.lastAt,NOW)
 if(variant==='after-motivation'){x.advance();assert.equal((await x.planner.tick()).result,'voluntary-rest');assert.equal(selectionCalls,2)}
})


test('local menu-free long-only motivation is committed, carried privately, and released before the next menu',async t=>{
 const idea='想记住以后还愿意感受雨声',revised='想慢慢留意不同地方的雨声'
 let x,round=0,choice=0,id
 x=plannerFixture(t,{extra:{invokeMotivation:async p=>{
  if(round++===0)return JSON.stringify({intention_updates:[{op:'retain',text:idea}]})
  assert.ok(p.includes(choice===1?idea:revised))
  return JSON.stringify({intention_updates:[choice===1?{op:'revise',id,text:revised}:{op:'release',id}]})
 }},answer:p=>{
  const rows=x.ledger.retainedThoughts(SCOPE)
  if(choice===0){id=rows[0].id;assert.ok(p.includes(idea))}
  if(choice===1){assert.ok(p.includes(revised)&&!p.includes(idea))}
  if(choice===2){assert.ok(!p.includes(revised)&&!p.includes(idea));assert.equal(rows.length,0)}
  choice++;return '{"action":"skip"}'
 }})
 for(let i=0;i<3;i++){const r=await x.planner.tick({force:true});assert.equal(r.result,'voluntary-rest');assert.equal(r.thoughtReceipt.status,'saved');x.advance()}
 assert.equal(x.ownerCalls,0);assert.equal(x.modelCalls,3);assert.equal(round,3)
 assert.deepEqual(x.ledger.retainedThoughts(SCOPE),[])
 assert.doesNotMatch(JSON.stringify(x.traces),new RegExp(idea+'|'+revised+'|'+id))
})

test('local mixed Life free thought continues and rests without calling owner or the action choice',async t=>{
 let n=0
 const thought='突然想起安静的海边'
 const x=plannerFixture(t,{extra:{invokeMotivation:async p=>{
  n++
  if(n===1)return JSON.stringify({next:'think',current_thought:thought})
  assert.ok(p.includes(thought));assert.match(p,/restReasonCode/);return JSON.stringify({next:'rest',restReasonCode:'not-now'})
 }},answer:()=>assert.fail('no local menu invocation after explicitly resting')})
 const result=await x.planner.tick()
 assert.equal(result.result,'voluntary-rest',JSON.stringify(result));assert.equal(result.restReasonCode,'not-now');assert.equal(n,2)
 assert.ok(x.traces.some(x=>x.stage==='model-choice'&&x.restReasonCode==='not-now'))
 assert.equal(x.modelCalls,0);assert.equal(x.ownerCalls,0);assert.equal(x.planner.status().lifeRuns,2)
 assert.ok(x.traces.some(x=>x.kind==='instant-thought'&&x.code==='released'&&x.reason==='focus-not-renewed'))
})
test('local free motivation receives local-only previous history and elapsed time before rest',async t=>{
 let round=0
 const x=plannerFixture(t,{extra:{invokeMotivation:async p=>{
  round++
  assert.match(p,/本轮已有生活候选初次筛选的实际情况：有后续可了解的生活机会/)
  assert.doesNotMatch(p,/【本轮真正允许的动作|"action":"talk_to_owner"|platform-only-result|foreign-result|private-journal-reason/)
  if(round===1)assert.doesNotMatch(p,/上一次同作用域已结算的生活选择/)
  else assert.ok(p.includes(JSON.stringify({previousAction:'skip',previousResult:'voluntary-rest',previousAt:new Date(NOW).toISOString(),elapsedMinutes:6})),p)
  return JSON.stringify({next:'rest'})
 }},answer:()=>assert.fail('rest never calls the menu')})
 assert.equal((await x.planner.tick()).result,'voluntary-rest')
 const file=join(x.dir,'autonomous-planner.json'),journal=JSON.parse(readFileSync(file,'utf8'))
 journal.recent.push(
   {at:NOW+1000,accountTag:SCOPE,localLife:false,action:'skip',result:'platform-only-result',lifeChoice:true,reason:'private-journal-reason'},
   {at:NOW+2000,accountTag:'c'.repeat(16),localLife:true,action:'skip',result:'foreign-result',lifeChoice:true})
 writeFileSync(file,JSON.stringify(journal))
 x.advance()
 assert.equal((await x.planner.tick()).result,'voluntary-rest')
 assert.equal(round,2);assert.equal(x.modelCalls,0);assert.equal(x.ownerCalls,0);assert.equal(x.planner.status().lifeRuns,2)
 assert.deepEqual(x.traces.filter(e=>e.code==='history-delivered').map(e=>e.contextSources),[[],['previous-life-choice']])
})

test('local quiet Life explicitly enters deeper thought without any platform access',async t=>{
 let n=0
 const x=plannerFixture(t,{ready:false,extra:{invokeMotivation:()=>assert.fail('quiet entry keeps old single direction choice')},answer:p=>{
  n++
  if(n===1)return JSON.stringify({action:'consider_inner_life',deepen_inner_life:true,current_thought:'喜欢听海浪'})
  if(n===2){assert.ok(p.includes('喜欢听海浪'));return JSON.stringify({action:'consider_inner_life',next:'think',current_thought:'想起浪声留在耳边'})}
  assert.equal(n,3);assert.ok(p.includes('想起浪声留在耳边'));return JSON.stringify({action:'consider_inner_life',next:'rest',restReasonCode:'need-rest'})
 }})
 const result=await x.planner.tick()
 assert.equal(result.result,'inner-life-considered',JSON.stringify(result));assert.equal(n,3)
 assert.ok(x.traces.some(x=>x.kind==='free-motivation'&&x.phase==='solitude'&&x.selection==='rest'&&x.restReasonCode==='need-rest'))
 assert.equal(x.ownerCalls,0);assert.equal(x.planner.status().lifeRuns,3)
})

test('local mixed free-thinking explicitly deepens without selecting an outside action',async t=>{
 let free=0,privateCalls=0
 const x=plannerFixture(t,{extra:{invokeMotivation:async()=>{free++;return JSON.stringify({next:'deepen',current_thought:'自然地想想落叶'})}},answer:p=>{
  assert.match(p,/^【Life 自主选择后的私域独处】/);assert.ok(p.includes('自然地想想落叶'))
  privateCalls++;return JSON.stringify({action:'consider_inner_life',next:privateCalls===1?'think':'rest',keep_current_thought:true})
 }})
 const result=await x.planner.tick()
 assert.equal(result.result,'inner-life-considered',JSON.stringify(result));assert.equal(free,1);assert.equal(privateCalls,2)
 assert.equal(x.ownerCalls,0);assert.equal(x.planner.status().lifeRuns,3)
})


test('local menu-free private stage receives the existing owner relationship projection, without owner contact or deep private reads',async t=>{
 let calls=0
 const last='2026-12-10T09:20:00.000Z',context={lastIdleConsiderationAt:last,unverifiedNotifications:2}
 const x=plannerFixture(t,{ready:()=>({eligible:true,idleEligible:true,idleSourceKey:SCOPE+':idle:2026-12-11',channelContext:context}),extra:{
  getLocalInnerExperiences:()=>null,
  invokeMotivation:async p=>{
   calls++;assert.match(p,/【已知主人交流概况】/);assert.ok(p.includes(last))
   assert.ok(p.indexOf(last)<p.indexOf('【自主思考接续】'))
   assert.doesNotMatch(p,/owner-idle|talk_to_owner/)
   return '{"next":"rest"}'
  }
 },answer:()=>assert.fail('free rest has no menu')})
 const result=await x.planner.tick()
 assert.equal(result.result,'voluntary-rest');assert.equal(calls,1);assert.equal(x.ownerCalls,0);assert.equal(x.modelCalls,0)
 assert.equal(x.planner.status().lifeRuns,1)
 assert.doesNotMatch(JSON.stringify(x.traces),new RegExp(last.replaceAll('.','\\.')))
})

test('explicit local Life is independently admissible without an owner-contact grant',()=>{
 const config={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',ownerSpontaneousChatEnabled:false}
 const base={platformReady:false,config,capabilities:{autonomous:true,persona:true,bridge:true},standaloneMemoryModelReady:true,explicitLifePermission:true,localSessionScope:SCOPE}
 assert.equal(resolveLocalLifeScope(base),SCOPE)
 assert.equal(resolveLocalLifeScope({...base,explicitLifePermission:false}),'')
 assert.equal(resolveLocalOwnerContactScope({...base,explicitPermission:true}),'')
 for(const patch of [{platformReady:true},{standaloneMemoryModelReady:false},{localSessionScope:''},{capabilities:{...base.capabilities,persona:false}},{config:{...config,lifeAgentMode:'off'}},{config:{...config,masterEnabled:false}},{config:{...config,autonomousPlannerEnabled:false}}]){
  assert.equal(resolveLocalLifeScope({...base,...patch}),'')
 }
})

test('quiet local Life retains a real thought on its original ledger without checking contact or using platform model',async t=>{
 let x,localCalls=0
 x=plannerFixture(t,{extra:{
  getOwnerChatReadiness:()=>assert.fail('contact readiness must not be probed without permission'),
  invokeLocalModel:async(prompt,maxChars,{scope,isCurrent})=>{
   localCalls++;assert.equal(scope,SCOPE);assert.equal(isCurrent(),true);assert.doesNotMatch(prompt,/"action":"talk_to_owner"/)
   return JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'retain',text:'想试着做一张小画'}]})
  }
 }})
 x.cfg.ownerSpontaneousChatEnabled=false
 const result=await x.planner.tick()
 assert.equal(result.result,'inner-life-considered')
 assert.equal(result.thoughtReceipt.status,'saved')
 assert.equal(localCalls,1);assert.equal(x.modelCalls,0);assert.equal(x.ownerCalls,0)
 assert.equal(x.ledger.retainedThoughts(SCOPE)[0].text,'想试着做一张小画')
 assert.equal((await x.planner.tick()).skipped,'cooldown')
})

test('quiet local model cannot choose an unoffered contact even when fake readiness would permit it',async t=>{
 const x=plannerFixture(t)
 x.cfg.ownerSpontaneousChatEnabled=false
 const result=await x.planner.tick()
 assert.equal(result.result,'invalid-decision')
 assert.equal(x.ownerCalls,0)
})

test('local model receipt is discarded after quiet-life scope is revoked during inference',async t=>{
 let x
 x=plannerFixture(t,{extra:{invokeLocalModel:async(_prompt,_max,{isCurrent})=>{
  assert.equal(isCurrent(),true)
  x.cfg.lifeAgentMode='off'
  assert.equal(isCurrent(),false)
  return JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'retain',text:'失效的想法'}]})
 }}})
 x.cfg.ownerSpontaneousChatEnabled=false
 const result=await x.planner.tick()
 assert.equal(result.skipped,'local-scope-changed')
 assert.equal(x.ledger.retainedThoughts(SCOPE).length,0)
 assert.equal(x.ownerCalls,0)
})

test('revocation of contact in a mixed decision discards that response and next window can live quietly',async t=>{
 let x,first=true
 x=plannerFixture(t,{answer:()=>{
  if(first){first=false;x.cfg.ownerSpontaneousChatEnabled=false;return '{"action":"talk_to_owner","id":"owner-idle"}'}
  return '{"action":"consider_inner_life"}'
 }})
 assert.equal((await x.planner.tick()).skipped,'local-scope-changed')
 x.advance()
 assert.equal((await x.planner.tick()).result,'inner-life-considered')
 assert.equal(x.ownerCalls,0)
})

test('production local decision uses only the verified standalone route and exact live scope',async()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const a=source.indexOf('  async function invokeLocalLifePlannerDecision('),b=source.indexOf('  async function invokeInteractionPrompt(',a)
 assert.ok(a>=0&&b>a)
 let current=true,calls=0
 const invoke=new Function('isLocalLifeScope','sessionIntegrationPaused','invokeMemoryPrompt',source.slice(a,b)+';return invokeLocalLifePlannerDecision')(
  s=>current&&s===SCOPE,()=>Error('paused'),async(p,n,opts)=>{calls++;assert.equal(opts.privateLife,true);assert.equal(p,'private');assert.equal(n,700);assert.equal(opts.isCurrent(),true);current=false;assert.equal(opts.isCurrent(),false);return 'receipt'})
 assert.equal(await invoke('private',700,{scope:SCOPE,isCurrent:()=>true}),'receipt')
 await assert.rejects(()=>invoke('private',700,{scope:SCOPE,isCurrent:()=>true}),/paused/)
 assert.equal(calls,1)
 assert.match(source,/invokeLocalModel:invokeLocalLifePlannerDecision/)
 assert.match(source,/getLocalOwnerContactScope:localOwnerContactScope/)
 assert.match(source,/getLocalOwnerScope:localLifeScope/)
})

test('production local Life gate requires the actual saved setting, model and Session readiness; resume preview alone gives no grant',()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const a=source.indexOf('  const localLifeExplicit='),b=source.indexOf('  // One read-only local scope',a)
 const touchedKeys=new Set(),cfg={...baseConfig(),ownerSpontaneousChatEnabled:false,mainSessionMemoryEnabled:true}
 let mode='memory-foundation',migration=false,platform=false,modelReady=true,session=SCOPE
 const deps={cfg,touchedKeys,settingsDesc:()=>({user:{}}),getSessionIntegration:()=>({mode}),disasterPending:()=>false,migrationPending:()=>migration,
  resolveLocalLifeScope,platformReady:()=>platform,sessionIntegration:{getCapabilities:()=>({autonomous:true,persona:true,bridge:true})},
  standaloneMemoryModelReady:()=>modelReady,localOwnerScopeForConfig:()=>'',localSessionWillingnessScopeForConfig:()=>session,refreshCfg:()=>{}}
 const api=new Function(...Object.keys(deps),source.slice(a,b)+';return {localLifeScope,localLifeResumeScope,isLocalLifeScope}')(...Object.values(deps))
 assert.equal(api.localLifeResumeScope(),SCOPE)
 assert.equal(api.localLifeScope(),'')
 touchedKeys.add('lifeAgentMode')
 assert.equal(api.localLifeScope(),SCOPE)
 cfg.mainSessionMemoryEnabled=false;assert.equal(api.localLifeScope(),'');cfg.mainSessionMemoryEnabled=true
 modelReady=false;assert.equal(api.localLifeScope(),'');modelReady=true
 platform=true;assert.equal(api.localLifeScope(),'');platform=false
 migration=true;assert.equal(api.localLifeScope(),'');migration=false
 mode='work';assert.equal(api.localLifeScope(),'');mode='memory-foundation'
 session='c'.repeat(16);assert.equal(api.isLocalLifeScope(SCOPE),false)
 cfg.lifeAgentMode='off';assert.equal(api.localLifeScope(),'')
 assert.equal(api.localLifeResumeScope(),session)
})

test('a quiet local model failure stays technical and does not fall through to the platform model',async t=>{
 let localCalls=0
 const x=plannerFixture(t,{extra:{invokeLocalModel:async()=>{localCalls++;throw Error('provider timeout')}}})
 x.cfg.ownerSpontaneousChatEnabled=false
 const result=await x.planner.tick()
 assert.equal(result.ok,false)
 assert.equal(localCalls,1);assert.equal(x.modelCalls,0);assert.equal(x.ownerCalls,0)
 assert.equal(x.ledger.retainedThoughts(SCOPE).length,0)
})

test('a schema default of owner contact enabled cannot expose a contact candidate without the explicit local grant',async t=>{
 const x=plannerFixture(t,{answer:'{"action":"consider_inner_life"}',extra:{
  isLocalOwnerContactAuthorized:()=>false,
  getOwnerChatReadiness:()=>assert.fail('no explicit contact permission')
 }})
 assert.equal(x.cfg.ownerSpontaneousChatEnabled,true)
 assert.equal((await x.planner.tick()).result,'inner-life-considered')
 assert.equal(x.ownerCalls,0)
})

test('retained quiet-life thought remains readable after the same authorized local ledger is reopened',async t=>{
 const x=plannerFixture(t,{answer:'{"action":"consider_inner_life","intention_updates":[{"op":"retain","text":"还想慢慢研究画画"}]}'})
 x.cfg.ownerSpontaneousChatEnabled=false
 assert.equal((await x.planner.tick()).thoughtReceipt.status,'saved')
 const reopened=createLifeOpportunities({stateDir:x.dir,getCredential:()=>null,getAccountTag:()=>'',getThoughtScope:()=>SCOPE,now:()=>NOW})
 assert.equal(reopened.retainedThoughts(SCOPE)[0].text,'还想慢慢研究画画')
 assert.equal(reopened.retainedThoughts('c'.repeat(16)),null)
})

test('private local practice reopens across planners, carries verified mood only and never reaches a contact menu',async t=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const stateDir=temp();t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
 const book=createLifeSkillLearning({stateDir})
 assert.ok(book.manage(SCOPE,{op:'permission',kind:'text',enabled:true,revision:0},()=>true).ok)
 const run=async({ready=false,respond=()=>{},mood=true,record=true,contact=false}={})=>{
  const x=plannerFixture(t,{ready,extra:{recordLifePrivateFeeling:()=>({ok:record}),getLocalPractice:(scope,opts)=>createLifeSkillLearning({stateDir}).offer(scope,opts)},
   answer:p=>JSON.stringify(respond(p))})
  x.cfg.ownerSpontaneousChatEnabled=contact;x.cfg.emotionSystemEnabled=mood
  const result=await x.planner.tick()
  assert.equal(x.ownerCalls,0);assert.equal(x.modelCalls,1)
  assert.doesNotMatch(JSON.stringify(x.traces),/练习甲|先想好结构/)
  if(result.practiceReceipt?.ok)assert.deepEqual(x.traces.filter(row=>row.kind==='local-practice').map(row=>row.code),['considering','saved'])
  return result
 }
 const answer={action:'consider_inner_life',practice:{kind:'text',title:'练习甲',body:'一场小雨',method:'先想好结构'},mood_update:{mood:'curious',intensity:2}}
 const first=await run({respond:p=>{assert.match(p,/本地自主技能学习/);return answer}})
 assert.equal(first.practiceReceipt?.number,1)
 assert.equal(book.inspect(SCOPE).works[0].latest.mood.mood,'curious')
 const second=await run({record:false,respond:p=>{assert.match(p,/先想好结构/);assert.match(p,/historicalMood/);return {...answer,practice:{...answer.practice,title:'换题',review:'仍然适合',useMethodFrom:1}}}})
 assert.equal(second.practiceReceipt?.number,2)
 assert.equal(book.inspect(SCOPE).works[0].latest.mood,undefined)
 await run({ready:true,contact:true,respond:p=>{assert.doesNotMatch(p,/本地自主技能学习|先想好结构/);return {action:'skip'}}})
 await run({mood:false,respond:p=>{assert.doesNotMatch(p,/historicalMood/);return {action:'skip'}}})
 const interrupted=await run({respond:()=>{
   book.manage(SCOPE,{op:'permission',kind:'text',enabled:false,revision:3},()=>true)
   return answer
 }})
 assert.equal(interrupted.practiceReceipt?.reason,'conflict')
 assert.equal(book.inspect(SCOPE).works[0].latest.number,2)
})

test('activity projection is scoped, transient and distinguishes no proposal from model failure',async t=>{
 for(const failed of [false,true]){
  const x=plannerFixture(t,{extra:{getLocalPractice:()=>({prompt:'合成私稿',current:()=>true})},answer:()=>{
   assert.equal(x.planner.inspectLocalPractice(SCOPE).state,'considering')
   assert.equal(x.planner.inspectLocalPractice('e'.repeat(16)),null)
   if(failed)throw Error('timeout')
   return JSON.stringify({action:'skip'})
  }})
  x.cfg.ownerSpontaneousChatEnabled=false
  await x.planner.tick()
  assert.deepEqual(x.planner.inspectLocalPractice(SCOPE),{at:NOW,state:failed?'interrupted':'no-draft'})
  assert.deepEqual(x.traces.filter(row=>row.kind==='local-practice').map(row=>row.code),['considering',failed?'interrupted':'no-draft'])
  assert.ok(x.traces.findIndex(row=>row.kind==='local-practice'&&row.code!=='considering')<x.traces.findIndex(row=>row.finish),'terminal activity evidence precedes trace finish')
  x.setGeneration(6)
  assert.equal(x.planner.inspectLocalPractice(SCOPE),null)
 }
})


test('revoked skills response cannot turn a scope interruption into model backoff',async t=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const stateDir=temp();t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
 const w=createLifeSkillLearning({stateDir})
 assert.ok(w.manage(SCOPE,{op:'permission',kind:'text',enabled:true,revision:0},()=>true).ok)
 let calls=0
 const x=plannerFixture(t,{extra:{
  getLocalPractice:(s,opts)=>w.offer(s,opts),
  invokeLocalModel:async(_prompt,_limit,{isCurrent})=>{
   calls++;assert.equal(isCurrent(),true)
   if(calls===1){
    assert.ok(w.manage(SCOPE,{op:'permission',kind:'text',enabled:false,revision:1},()=>true).ok)
    assert.equal(isCurrent(),false)
    // Real production memory route throws this on a stale response.
    throw Object.assign(Error('session-integration-paused'),{code:'session-integration-paused'})
   }
   assert.equal(isCurrent(),true)
   return '{"action":"skip"}'
  }
 }})
 x.cfg.ownerSpontaneousChatEnabled=false
 const first=await x.planner.tick()
 assert.equal(first.skipped,'local-scope-changed')
 assert.equal(x.planner.inspectLocalPractice(SCOPE).state,'interrupted')
 assert.equal(x.planner.status().modelFailureStreak,0)
 assert.equal(x.planner.status().modelRetryAt,0)
 assert.equal(x.planner.status().runs,1,'already offered call is not automatically refunded')
 assert.equal(w.inspect(SCOPE).works[0].latest,null)
 x.advance()
 assert.equal((await x.planner.tick()).result,'voluntary-rest')
 assert.equal(x.planner.status().runs,2)
 assert.equal(x.ownerCalls,0)
})

test('skills provider outage still backs off while unchanged grant remains current',async t=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const stateDir=temp();t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
 const w=createLifeSkillLearning({stateDir})
 assert.ok(w.manage(SCOPE,{op:'permission',kind:'text',enabled:true,revision:0},()=>true).ok)
 const x=plannerFixture(t,{extra:{
  getLocalPractice:(s,opts)=>w.offer(s,opts),
  invokeLocalModel:async(_prompt,_limit,{isCurrent})=>{
   assert.equal(isCurrent(),true);throw Object.assign(Error('upstream unavailable'),{status:503})
  }
 }})
 x.cfg.ownerSpontaneousChatEnabled=false
 assert.equal((await x.planner.tick()).skipped,'model-call-failed')
 assert.equal(x.planner.status().modelFailureStreak,1)
 assert.ok(x.planner.status().modelRetryAt>NOW)
 assert.equal((await x.planner.tick()).skipped,'model-backoff')
 assert.equal(w.inspect(SCOPE).works[0].latest,null)
})

test('daily restart continues one voluntary practice and retains real method evidence, then can rest and release an interest',async t=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const {retainedThoughtReference}=await import('../lib/life-opportunities.mjs')
 const dir=temp();t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const day=86400000,thought='想试试用声音描写不同天气',method='先记录声音，再描述环境'
 const open=(at,answer)=>{const w=createLifeSkillLearning({stateDir:dir,now:()=>at})
  const x=plannerFixture(t,{stateDir:dir,startAt:at,ready:false,extra:{getLocalPractice:(scope,opts)=>w.offer(scope,opts),recordLifePrivateFeeling:()=>({ok:true})},answer})
  x.cfg.ownerSpontaneousChatEnabled=false;x.cfg.emotionSystemEnabled=true
  return {x,w}
 }
 const {x:first,w}=open(NOW,()=>JSON.stringify({action:'consider_inner_life',practice:{kind:'text',title:'雨天',body:'雨滴敲窗',method},intention_updates:[{op:'retain',text:thought}],mood_update:{mood:'curious',intensity:2}}))
 assert.ok(w.manage(SCOPE,{op:'permission',kind:'text',enabled:true,revision:0},()=>true).ok)
 assert.equal((await first.planner.tick()).practiceReceipt.number,1)
 assert.equal(first.planner.status().lifeRuns,1)
 const id=first.ledger.retainedThoughts(SCOPE)[0].id
 const next=open(NOW+day,p=>{
  assert.ok(p.includes(thought));assert.ok(p.includes(method));assert.ok(p.includes('historicalMood'))
  const line=p.split('\n').find(x=>x.includes('thought_ref（仅本轮编号'))
  const refs=JSON.parse(line.slice(line.indexOf('：[')+1,line.indexOf(']。')+1))
  const retained=refs.find(r=>r.label==='上面保留想法列表第 1 条')
  return JSON.stringify({action:'consider_inner_life',thought_ref:retained.ref,practice:{kind:'text',title:'雪夜',body:'雪落无声，脚步轻响',method,review:'声音少时需要留白',useMethodFrom:1}})
 })
 assert.equal((await next.x.planner.tick()).practiceReceipt.number,2)
 assert.equal(next.x.planner.status().lifeRuns,1,'next day uses only its own normal slot')
 const latest=next.w.inspect(SCOPE).works[0].latest
 assert.equal(latest.appliedMethod,1)
 assert.equal(latest.thoughtRef,retainedThoughtReference(SCOPE,id))
 assert.equal(latest.mood,undefined)
 const rest=open(NOW+2*day,()=>JSON.stringify({action:'skip',intention_updates:[{op:'release',id}]}))
 assert.equal((await rest.x.planner.tick()).result,'voluntary-rest')
 assert.equal(rest.x.ledger.retainedThoughts(SCOPE).length,0)
 assert.equal(rest.w.inspect(SCOPE).works[0].latest.number,2)
 assert.equal(rest.x.ownerCalls,0)
})

test('local Planner continues its own subject, separates query preparation, chooses a slot and cites a later read',async t=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const dir=temp();t.after(()=>rmSync(dir,{force:true,recursive:true}))
 const calls=[]
 const book=createLifeSkillLearning({stateDir:dir,request:async url=>{
  calls.push(url.searchParams.get('gsrsearch'))
  return Response.json({query:{pages:[{pageid:7,ns:0,title:'毛细作用',extract:'液面在狭管内上升或下降。'}]}})
 }})
 for(const [i,key] of ['enabled','web'].entries())assert.ok(book.manage(SCOPE,{op:'studyPermission',key,enabled:true,revision:i},()=>true).ok)
 const q={learningTrack:'research',title:'窗边纸巾',goal:'想弄懂水怎么自己爬上去'}
 assert.ok(book.offerStudyStart(SCOPE).interest(q,()=>true).ok)
 const answers=[
  {id:3,method:'核对初始记录的两个端点',check:{required:['下端','顶端']},work:{name:'接触记录',body:'下端接触水面，顶端未浸湿'},review:'只记录了初始状态',note:'今天纸巾下端沾了水',next:'找个解释'},
  {id:3,hint:'润湿现象'},
  {id:3,search:{provider:'web',index:1}},
  {id:3,note:'我想比较纸和塑料上的水',review:'还需要对照',next:'考虑材料的影响',cite:1}
 ]
 const prompts=[]
 const x=plannerFixture(t,{stateDir:dir,ready:false,extra:{getLocalPractice:(scope,opts)=>book.offer(scope,opts)},
  answer:p=>{
    prompts.push(p)
    if(p.startsWith('【自由学习 · 独立公开选词】'))return JSON.stringify({terms:['毛细作用']})
    return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',...answers.shift()}})
  }})
 x.cfg.ownerSpontaneousChatEnabled=false
 for(let i=0;i<4;i++){
  const r=await x.planner.tick()
  assert.ok(r.practiceReceipt?.ok,JSON.stringify(r))
  x.advance()
 }
 assert.equal(prompts.length,5)
 assert.doesNotMatch(prompts[2],/纸巾|窗边|本地角色语境|水怎么/)
 assert.match(prompts[2],/润湿现象/)
 assert.match(prompts[3],/毛细作用/)
 assert.match(prompts[4],/狭管内上升/)
 assert.deepEqual(calls,['毛细作用'])
 assert.equal(book.inspect(SCOPE).study.projects[0].step.citation.page,7)
 assert.equal(x.ownerCalls,0)
 assert.doesNotMatch(JSON.stringify(x.traces),/纸巾|毛细作用|狭管内/)
})

test('mixed contact menu cannot see the suggestion, chosen local solitude can work on it',async t=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const dir=temp();t.after(()=>rmSync(dir,{force:true,recursive:true}))
 const book=createLifeSkillLearning({stateDir:dir})
 assert.ok(book.manage(SCOPE,{op:'studyPermission',key:'enabled',enabled:true,revision:0},()=>true).ok)
 const {id}=book.manage(SCOPE,{op:'suggest',title:'植物插画',goal:'区分叶脉的走向',revision:1},()=>true)
 const x=plannerFixture(t,{stateDir:dir,extra:{studyAvailable:s=>book.studyEnabled(s),getLocalPractice:(s,o)=>book.offer(s,o)},answer:p=>
   JSON.stringify(p.includes('叶脉的走向')?{action:'consider_inner_life',practice:{kind:'study',id,note:'先画主脉',next:'补画侧脉'}}:{action:'consider_inner_life',deepen_inner_life:true})})
 const r=await x.planner.tick()
 assert.equal(r.result,'inner-life-considered')
 assert.equal(x.calls.length,2)
 assert.doesNotMatch(x.calls[0],/植物插画|叶脉的走向/)
 assert.match(x.calls[1],/植物插画/)
 assert.equal(book.inspect(SCOPE).study.projects[0].step.note,'先画主脉')
 assert.equal(x.ownerCalls,0)
})

for(const variant of ['overlap','quota','outage','decline','private-result'])test('study research stays private and preserves the original ledger on '+variant,async t=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const dir=temp();t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let network=0
 const book=createLifeSkillLearning({stateDir:dir,request:async()=>{network++;throw Error('unexpected')}})
 for(const [i,key] of ['enabled','web'].entries())assert.ok(book.manage(SCOPE,{op:'studyPermission',key,enabled:true,revision:i},()=>true).ok)
 const {id}=book.manage(SCOPE,{op:'suggest',title:'云层',goal:'观察自家窗边的晚霞',revision:2},()=>true)
 const x=plannerFixture(t,{stateDir:dir,ready:false,extra:{getLocalPractice:(s,o)=>book.offer(s,o)},answer:p=>{
   if(!p.startsWith('【自由学习 · 独立公开选词】'))return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',id,hint:variant==='overlap'?'自家窗边':'大气光学'}})
   if(variant==='outage')throw Error('timeout')
   return JSON.stringify({terms:variant==='decline'?[]:['自家窗边']})
 }})
 x.cfg.ownerSpontaneousChatEnabled=false
 if(variant==='quota')x.cfg.autonomousPlannerDailyLimit=1
 const r=await x.planner.tick()
 assert.equal(network,0)
 assert.equal(x.modelCalls,['overlap','quota'].includes(variant)?1:2)
 assert.equal(r.practiceReceipt?.research,({overlap:'private',quota:'deferred',outage:'unavailable',decline:'declined','private-result':'private'})[variant])
 assert.equal(book.inspect(SCOPE).study.projects[0].goal,'观察自家窗边的晚霞')
 assert.deepEqual(book.inspect(SCOPE).study.projects[0].terms,[])
 if(variant==='outage')assert.ok(r.modelFailure)
})

for(const mode of ['question','first-attempt','bad-reference','no-focus','revoke','disabled','silence','conflict']){
 test('quiet local self-study with no contact, no prior project and no platform: '+mode,async t=>{
  const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
  const dir=temp();t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const book=createLifeSkillLearning({stateDir:dir,now:()=>NOW})
  const permission=enabled=>book.manage(SCOPE,{op:'studyPermission',key:'enabled',enabled,revision:book.inspect(SCOPE).revision},()=>true)
  assert.ok(permission(mode!=='disabled').ok)
  let calls=0,offered=false
  const x=plannerFixture(t,{ready:false,stateDir:dir,extra:{
    getStudyStart:s=>book.offerStudyStart(s),studyAvailable:s=>book.studyEnabled(s),
    getLocalPractice:(s,o)=>book.offer(s,o),invokeMotivation:()=>assert.fail('quiet choice should not request another motivation round')
  },answer:prompt=>{
    if(++calls===2){
      const project=book.inspect(SCOPE).study.projects[0]
      assert.ok(prompt.includes('描写雨声'))
      return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',id:project.id,note:'雨珠敲窗',next:'再试一次'},next:'rest'})
    }
    offered=prompt.includes('study_interest')
    if(mode==='revoke')assert.ok(permission(false).ok)
    if(mode==='silence')return JSON.stringify({action:'skip'})
    return JSON.stringify({action:'consider_inner_life',next:'study',study_interest:{learningTrack:'skill',title:'描写雨声',goal:'想试试拟声',
      ...(mode==='bad-reference'?{from:'fake'}:{})},...(mode!=='no-focus'?{current_thought:'雨点落在树上是什么声音'}:{}),
      ...(mode==='conflict'?{practice:{kind:'study'}}:{}),...(mode==='first-attempt'?{deepen_inner_life:true}:{})})
  }})
  x.cfg.ownerSpontaneousChatEnabled=false
  await x.planner.tick()
  const list=createLifeSkillLearning({stateDir:dir}).inspect(SCOPE).study.projects
  assert.equal(offered,mode!=='disabled')
  assert.equal(calls,mode==='first-attempt'?2:1)
  assert.equal(list.length,['question','first-attempt'].includes(mode)?1:0)
  assert.equal(x.ownerCalls,0)
  if(list.length){
    assert.equal(list[0].origin,'self')
    assert.equal(list[0].fromInstant,true)
    assert.equal(list[0].ideaRef,undefined)
    assert.equal(list[0].progress?.attempts||0,mode==='first-attempt'?1:0)
    assert.ok(x.traces.some(r=>r.kind==='study-entry'&&r.code==='suggest'))
  }
 })
}

test('quiet local practice and same-turn retention use the local scope only',async t=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const {createStudyThoughtSettlement,studyThoughtAuthority}=await import('../lib/study-thought-settlement.mjs')
 const dir=temp();t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const workbench=createLifeSkillLearning({stateDir:dir,now:()=>NOW})
 assert.ok(workbench.manage(SCOPE,{op:'studyPermission',key:'enabled',enabled:true,revision:0},()=>true).ok)
 const {id}=workbench.offerStudyStart(SCOPE).interest({learningTrack:'skill',title:'落叶',goal:'尝试不同视角'},()=>true)
 const local=createLifeOpportunities({stateDir:dir,getCredential:()=>null,getThoughtScope:()=>SCOPE,now:()=>NOW})
 const {createAutomaticSessionScope}=await import('../lib/session-integration-policy.mjs')
 let revision=1,platform=false,blocked=false
 const getSessionIntegration=()=>({mode:platform?'autonomous-life':'memory-foundation',revision})
 const automaticSession=createAutomaticSessionScope(()=>platform?getSessionIntegration():{mode:'unavailable',revision:-1})
 const resolve=studyThoughtAuthority({refreshCfg:()=>{},isLocalLifeScope:tag=>!platform&&tag===SCOPE,
   platformSkillLearningScope:()=>platform?'platform-book':'',platformPracticeActive:()=>platform,
   trustedLifeAccountTag:()=>'platform',accountBinding:{generation:()=>3,status:()=>({blocked})},
   automaticSession,getSessionIntegration,sessionId:()=>'local-main'})
 assert.equal(automaticSession.capture().mode,'unavailable')
 assert.deepEqual(resolve(SCOPE),{scope:SCOPE,identity:['memory-foundation',1,3,'local-main']})
 assert.equal(resolve('platform'),null)
 revision++
 assert.equal(resolve(SCOPE).identity[1],2)
 const settlement=createStudyThoughtSettlement({opportunities:local,workbench,resolve})
 const x=plannerFixture(t,{ready:false,stateDir:dir,extra:{
  getStudyStart:s=>workbench.offerStudyStart(s),studyThoughtSettlement:settlement,
  getLocalPractice:(s,o)=>workbench.offer(s,o)
 },answer:JSON.stringify({action:'consider_inner_life',practice:{kind:'study',id,note:'从落叶看天空',next:'改写成第一人称'},
  intention_updates:[{op:'retain',text:'风里会是什么感觉'}]})})
 const r=await x.planner.tick()
 assert.equal(r.thoughtReceipt?.status,'saved')
 assert.equal(local.retainedThoughts(SCOPE).length,1)
 assert.equal(local.pendingStudyLink(SCOPE),null)
 assert.equal(settlement.recover(SCOPE),'absent')
 assert.ok(x.traces.some(e=>e.kind==='study-thought'&&e.code==='settled'))
 assert.ok(x.traces.some(e=>e.kind==='study-progress'&&e.code==='first'&&e.origin==='self'))
 assert.equal(x.ownerCalls,0)
 platform=true
 assert.equal(resolve(SCOPE),null)
 assert.equal(resolve('platform').scope,'platform-book')
 blocked=true
 assert.equal(resolve('platform'),null)
 blocked=false
 await automaticSession.dispatch(()=>{revision++;assert.equal(resolve('platform'),null)})
})

test('local owner Life can freely select private memory reflection without any external platform access',async t=>{
  let invoked=0
  const x=plannerFixture(t,{ready:false,answer:'{"action":"reflect","focus":"r1"}',extra:{
    reflectionOpportunities:async({local})=>{assert.equal(local,true);return [{kind:'主人聊天记忆整理（私密）',count:1,run:current=>{assert.equal(current(),true);invoked++;return {ok:true,receiptId:'reflection-run:fixture'}}}]}
  }})
  const r=await x.planner.tick()
  assert.equal(r.action,'reflect');assert.equal(r.result,'reflection-branch-completed')
  assert.equal(invoked,1);assert.equal(x.ownerCalls,0);assert.match(x.calls[0],/主人聊天记忆整理/)
})
test('local owner Life can skip the offered private memory reflection',async t=>{
  const x=plannerFixture(t,{ready:false,answer:'{"action":"skip"}',extra:{
    reflectionOpportunities:async()=>[{kind:'主人聊天记忆整理（私密）',count:1,run:()=>assert.fail('not selected')}]
  }})
  assert.equal((await x.planner.tick()).result,'voluntary-rest')
  assert.equal(x.ownerCalls,0)
})
