import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {deliverOrdinaryOwnerDm} from '../lib/owner-idle-dm.mjs'
import {createAutonomousPlanner,plannerActionMenu,validateOfferedLifeAction} from '../lib/autonomous-planner.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
import {LIFE_ACTION_NAMES} from '../lib/life-action-memory.mjs'
import {createEmotionalState} from '../lib/emotional-state.mjs'
import {createLifeWillingness} from '../lib/life-willingness.mjs'
const scope='a'.repeat(16),clock=new Date(2026,11,20,12).getTime(),key=scope+':idle:2026-12-20'
const raw=[{key:'message1',ts:clock-10_000,fromMe:false,kind:1,text:'主人刚才的话'},{key:'message2',ts:clock-5_000,fromMe:true,kind:1,text:'鱼的上一条话'}]
function temp(t){const dir=mkdtempSync(join(tmpdir(),'owner-channel-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
function dmRig({decision={action:'reply',text:'想和你聊聊。'},mode='confirmed'}={}){
 let rows=raw.slice(),current=true,reads=0,sends=0,reserves=0,confirmed=0,settlements=[]
 const params={isCurrent:()=>current,now:()=>clock,readConversation:async()=>{reads++;return rows},
  prepare:async(prompt,guard)=>{assert.equal(guard(),true);assert.match(prompt,/主人刚才的话/);assert.match(prompt,/鱼的上一条话/)
    if(mode==='changed')rows=[...rows,{key:'new',ts:clock,fromMe:false,kind:2,text:'[非文字消息]'}]
    if(mode==='revoked')current=false
    return decision},
  checkText:()=>mode!=='invalid-text',reserve:()=>{reserves++;return {ok:mode!=='reserve-rejected',reason:'blocked'}},
  settle:status=>{settlements.push(status);return {ok:mode!=='settle-unknown'}},
  send:async(text,beforeDispatch)=>{assert.equal(text,'想和你聊聊。')
    if(mode==='dispatch-changed')rows=[...rows,{key:'new',ts:clock,fromMe:true,kind:1,text:'新消息'}]
    if(!await beforeDispatch())return {ok:false,notAttempted:true}
    sends++;if(mode==='unknown')throw Error('transport')
    return {ok:true,receiptId:'receipt'}},
  onConfirmed:(_text,id)=>{assert.equal(id,'receipt');confirmed++}}
 return {params,stats:()=>({reads,sends,reserves,confirmed,settlements})}
}
for(const mode of ['confirmed','changed','revoked','invalid-text','reserve-rejected','dispatch-changed','unknown','settle-unknown'])test('ordinary owner DM reconsiders verified window and preserves exact outcome: '+mode,async()=>{
 const x=dmRig({mode}),r=await deliverOrdinaryOwnerDm(x.params),s=x.stats()
 if(mode==='confirmed'){assert.equal(r.delivered,true);assert.equal(s.confirmed,1);assert.deepEqual(s.settlements,['confirmed']);assert.equal(s.sends,1)}
 else if(mode==='unknown'||mode==='settle-unknown'){assert.equal(r.uncertain,true);assert.equal(s.sends,1);assert.equal(s.confirmed,0)}
 else{assert.equal(r.ok,false);assert.equal(s.sends,0);assert.equal(s.confirmed,0)}
 if(['changed','revoked','invalid-text'].includes(mode))assert.equal(s.reserves,0)
 if(mode==='dispatch-changed')assert.deepEqual(s.settlements,['blocked'])
})
test('explicit skip is a successful private choice, not an empty message, queue entry or failed send',async()=>{
 const x=dmRig({decision:{action:'skip'}})
 assert.deepEqual(await deliverOrdinaryOwnerDm(x.params),{ok:true,skipped:true,reason:'life-chose-not-to-contact',idleConsiderationRecorded:false})
 assert.equal(x.stats().reserves,0);assert.equal(x.stats().sends,0)
})
test('no obtainable current conversation is technical unavailable, not simulated silence',async()=>{
 const x=dmRig();x.params.readConversation=async()=>null
 assert.equal((await deliverOrdinaryOwnerDm(x.params)).reason,'owner-dm-context-unavailable')
 assert.equal(x.stats().reserves,0)
})
test('only offered owner channels are valid in active Life, and the main lane can be unavailable',()=>{
 const choice={action:'talk_to_owner',id:'owner-idle-dm'}
 const both=plannerActionMenu({ownerChatAvailable:true,ownerIdleAvailable:true,ownerDmIdleAvailable:true})
 assert.deepEqual(both.find(x=>x.action==='talk_to_owner').ids,['owner-idle','owner-idle-dm'])
 assert.equal(validateOfferedLifeAction(choice,both),true)
 assert.equal(validateOfferedLifeAction(choice,plannerActionMenu({ownerChatAvailable:true})),false)
 assert.deepEqual(plannerActionMenu({ownerChatAvailable:true,ownerMainChatAvailable:false,ownerDmIdleAvailable:true}).find(x=>x.action==='talk_to_owner').ids,['owner-idle-dm'])
})
test('main and DM ordinary idle candidates have identical original claim; reserved source cannot change channel',t=>{
 const dir=temp(t);let now=clock
 const cfg={masterEnabled:true,lifeAgentMode:'active',ownerSpontaneousChatEnabled:true,mainSessionId:'home',ownerDmAgentEnabled:true,dmWatch:true,ownerDmSilenceFollowupEnabled:true,dmOwnerUid:'123'}
 const agent={id:'home',followup:async()=>{}}
 const bridge=createMainSessionBridge({dataDir:dir,agents:{list:()=>[agent]},getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>now,getWatched:()=>[],getComments:()=>[],logger:{}})
 t.after(()=>bridge.stop())
 const main=bridge.idleContactCandidate(scope),dm=bridge.idleContactCandidate(scope,'owner-dm')
 assert.equal(main.sourceKey,dm.sourceKey);assert.equal(dm.eligible,true)
 assert.equal(bridge.reserveOwnerContact({channel:'owner-dm',sourceKey:dm.sourceKey}).ok,true)
 assert.equal(bridge.reserveOwnerContact({channel:'main',sourceKey:main.sourceKey}).ok,false)
 assert.equal(bridge.settleOwnerContact({sourceKey:dm.sourceKey,status:'confirmed'}).ok,true)
 now+=31*60_000
 assert.equal(bridge.idleContactCandidate(scope).sourceKey,bridge.idleContactCandidate(scope,'owner-dm').sourceKey)
 assert.notEqual(bridge.idleContactCandidate(scope).sourceKey,main.sourceKey)
})
for(const action of ['skip','reply'])test('actual Life planner offers DM-only, charges readback decision to original budget and does not fall back: '+action,async t=>{
 const dir=temp(t),prompts=[],ids=[],x=dmRig({decision:{action,text:'想和你聊聊。'}})
 const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock,getConfig:()=>cfg,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>3,
  getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
  getOwnerChatReadiness:()=>({eligible:true,mainAvailable:false,idleEligible:false,dmIdleEligible:true,dmIdleSourceKey:key,channelContext:{main:{available:false},ownerDm:{eligible:true,recentUnansweredMessages:2}}}),
  runOwnerChat:async input=>{ids.push(input.id);assert.equal(input.id,'owner-idle-dm');assert.equal(input.idleSourceKey,key);assert.equal(input.expectedGeneration,3)
    return deliverOrdinaryOwnerDm({...x.params,prepare:input.prepareOwnerContact})},
  invokeModel:async prompt=>{prompts.push(prompt);return JSON.stringify(prompts.length===1?{action:'talk_to_owner',id:'owner-idle-dm'}:action==='skip'?{action}:{action,text:'想和你聊聊。'})},
  reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true})
 assert.equal(result.result,action==='skip'?'owner-chat-skipped':'owner-chat-confirmed',JSON.stringify(result))
 assert.deepEqual(ids,['owner-idle-dm']);assert.equal(prompts.length,2)
 assert.match(prompts[0],/recentUnansweredMessages/);assert.doesNotMatch(prompts[0],/主人刚才的话/)
 assert.match(prompts[1],/主人刚才的话/)
 assert.equal(JSON.parse(readFileSync(join(dir,'autonomous-planner.json'),'utf8')).lifeRuns,2)
})
test('host adoption seals exact idle source, target and expression rather than inventing incoming reply',t=>{
 const dir=temp(t),w=createLifeWillingness({dataDir:dir,getAccountTag:()=>scope,now:()=>clock,enabled:()=>true,getContext:()=>({}),invokeModel:async()=>assert.fail('no extra willingness model')})
 const selected=w.adoptOwnerIdleDecision({uid:'123',sourceKey:key,text:'想和你聊聊。'})
 assert.equal(selected.ok,true,JSON.stringify(selected))
 assert.equal(w.verify(selected.proof,'followup',{uid:'124',targetKey:key,text:'想和你聊聊。'}).ok,false)
 assert.equal(w.verify(selected.proof,'followup',{uid:'123',targetKey:key,text:'改成别的'}).ok,false)
 assert.equal(w.verify(selected.proof,'followup',{uid:'123',targetKey:key,text:'想和你聊聊。'}).ok,true)
 assert.equal(w.adoptOwnerIdleDecision({uid:'123',sourceKey:'b'.repeat(16)+':idle:2026-12-20',text:'hi'}).ok,false)
})

for(const variant of ['confirmed','skip','revoked','unavailable','local','unknown'])test('production index owner-contact adapter connects only the selected channel: '+variant,async t=>{
 const dir=temp(t),source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const extract=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)))
 const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,ownerSpontaneousChatEnabled:true,
  ownerDmSilenceFollowupEnabled:true,ownerDmAgentEnabled:true,dmWatch:true,dmOwnerUid:'123',mainSessionId:'home'}
 let epoch=3,send=0,model=0,observed=0,queued=0,read=0
 const accountBinding={generation:()=>epoch,status:()=>({blocked:false}),accountUid:()=> '999'}
 const bridge=createMainSessionBridge({dataDir:dir,agents:{list:()=>[{id:'home',followup:async()=>{queued++}}]},getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>clock,getWatched:()=>[],getComments:()=>[],logger:{}})
 t.after(()=>bridge.stop())
 const lifeWillingness=createLifeWillingness({dataDir:dir,getAccountTag:()=>scope,getContext:()=>({}),invokeModel:async()=>assert.fail('no third model')})
 const deps={cfg,accountBinding,refreshCfg:()=>{},platformReady:()=>variant!=='unavailable',automaticSession:{current:()=>true},trustedLifeAccountTag:()=>scope,
  interactionRepliesAllowed:()=>true,socialPolicyGate:{actor:()=>({role:'owner'}),canSendDm:()=>({allowed:true})},dmCapabilityDenial:()=>null,mainSessionBridge:bridge,
  isLocalOwnerContactScope:()=>variant==='local',localOwnerContactScope:()=>scope,
  withReadReason:(_reason,fn)=>fn(),dmCred:()=>({dedeuserid:'999'}),stateDir:dir,
  readDmDetail:async(_cred,uid,limit)=>{assert.equal(uid,'123');assert.equal(limit,50);read++;return raw},
  deliverOrdinaryOwnerDm,lifeVoiceContext:()=> '鱼自己的表达',outboundFactCheck:()=>({ok:true}),lifeWillingness,
  lifeProofSettler:proof=>(status,receiptId)=>lifeWillingness.receipt(proof,{status,receiptId}),
  lifeDmWithReceipt:async({uid,text,isCurrent,beforeDispatch})=>{
    assert.equal(uid,'123');assert.equal(text,'新话题自然交流');assert.equal(isCurrent(),true);assert.equal(await beforeDispatch(),true)
    send++;return variant==='unknown'?{ok:false,no_retry:true}:{ok:true,receiptId:'platform-receipt'}
  },
  ownerDmAgent:{rememberConfirmedOutbound:()=>{observed++}},lifeActionAttribution:{verified:row=>{assert.equal(row.channel,'owner-dm');assert.equal(row.owner,'life')}}
 }
 const adapter=new Function(...Object.keys(deps),extract('  const ordinaryOwnerDmCurrent=','  const currentOwnerExploration=')+'\nreturn ({'+extract('    runOwnerChat:async','    // The planner can prioritize a real ongoing episode')+'})')(...Object.values(deps))
 const result=await adapter.runOwnerChat({id:'owner-idle-dm',idleSourceKey:key,expectedAccount:scope,expectedGeneration:3,ownerContactTestCurrent:()=>true,
   prepareOwnerContact:async(prompt,current)=>{model++;assert.match(prompt,/主人刚才的话/);assert.equal(current(),true);if(variant==='revoked')epoch++;return variant==='skip'?{action:'skip'}:{action:'reply',text:'新话题自然交流'}}})
 assert.equal(queued,0)
 if(variant==='confirmed'){assert.equal(result.delivered,true,JSON.stringify(result));assert.equal(send,1);assert.equal(observed,1);assert.equal(read,3);assert.equal(bridge.status().ownerChat.attempts[0].status,'confirmed')}
 else if(variant==='unknown'){assert.equal(result.uncertain,true);assert.equal(send,1);assert.equal(observed,0)}
 else{assert.equal(send,0);assert.equal(observed,0);if(variant==='skip')assert.equal(result.skipped,true);else assert.equal(result.ok,false)}
 if(['local','unavailable'].includes(variant))assert.equal(model,0)
})

for(const variant of ['recovered','unavailable','revoked'])test('ordinary Life checks existing receipt history before menu without another model or send: '+variant,async t=>{
 const dir=temp(t),prompts=[],order=[];let ready=false,generation=3
 const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock,getConfig:()=>cfg,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>generation,
  getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
  recoverOwnerContactExpressions:async()=>{order.push('history');if(variant==='revoked')generation++;if(variant==='recovered')ready=true;return {ok:variant==='recovered',recovered:ready?1:0,checked:1}},
  getOwnerChatReadiness:()=>({eligible:ready,mainAvailable:ready,idleEligible:ready,reason:ready?'eligible':'owner-contact-notification-pending',idleSourceKey:key,dmIdleEligible:false,dmIdleSourceKey:key}),
  runOwnerChat:async()=>assert.fail('skip must never contact'),
  invokeModel:async prompt=>{order.push('model');prompts.push(prompt);return JSON.stringify({action:'skip'})},
  reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true})
 assert.equal(order[0],'history')
 if(variant==='revoked'){assert.equal(result.skipped,'life-decision-scope-changed');assert.equal(prompts.length,0)}
 else if(variant==='recovered'){assert.equal(prompts.length,1);assert.match(prompts[0],/owner-idle/)}
 else{assert.equal(prompts.length,0);assert.equal(result.skipped,'nothing-to-do')}
})

test('selected ordinary owner channels can share an independent thought and update actual simulated mood, not the raw ledger',async t=>{
 for(const variant of ['main-reply','main-skip','main-invalid-feeling','main-released','main-instant-only','dm-reply','dm-skip','dm-changed']){
  await t.test(variant,async t=>{
   const dir=temp(t),dm=variant.startsWith('dm'),messages=[],prompts=[],outbound=[],emotion=createEmotionalState({dataDir:dir,now:()=>clock})
   let rows=raw.slice(),thoughts=[{id:'PRIVATE_LEDGER_ID',text:'我想弄明白等待和放下之间的区别。',createdAt:clock-100,updatedAt:clock-100}],reads=0,updates=0
   const instantThought='想问问主人最近的小鲸鱼画得怎么样。',privateThought=thoughts[0].text,expression='有时候等待本身也让我想起很多事情，想和你随便聊聊。'
   if(variant==='main-instant-only')thoughts=[]
   const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,
     mainSessionId:'home',mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,ownerSpontaneousChatEnabled:true,
     ownerDmAgentEnabled:true,ownerDmSilenceFollowupEnabled:true,dmWatch:true,dmOwnerUid:'123'}
   const session={id:'home',seq:5,deriveMessages:async()=>[{role:'assistant',source:{kind:'model'},content:[{type:'text',text:'主人还没有再次发来消息时的本人历史表达'}]}]}
   const agent={id:'home',session,followup:async msg=>messages.push(msg)}
   const stable=createMainSessionBridge({dataDir:dir,agents:{list:()=>[agent]},getConfig:()=>cfg,getAccountTag:()=>scope,getRecoveryGeneration:()=>3,now:()=>clock,getWatched:()=>[],getComments:()=>[],logger:{}})
   t.after(()=>stable.stop())
   const candidate=()=>stable.idleContactCandidate(scope,dm?'owner-dm':'main')
   const steps=[]
   const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock,getConfig:()=>cfg,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>3,
    beginDecisionTrace:()=>({step:(type,fields)=>steps.push({type,...fields}),finish:()=>{}}),
    getLifeState:()=>emotion.snapshot({includeHistory:false}),getLifeVoice:()=> '同一个拥有自己生活的鱼',
    getRetainedThoughts:()=>thoughts.slice(),hasRetainedThoughts:()=>thoughts.length>0,updateRetainedThoughts:()=>({ok:true,changed:0}),
    getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
    getOwnerChatReadiness:()=>{const c=candidate();return {...c,mainAvailable:!dm&&c.eligible,idleEligible:!dm&&c.eligible,idleSourceKey:!dm?c.sourceKey:undefined,
      dmIdleEligible:dm&&c.eligible,dmIdleSourceKey:dm?c.sourceKey:undefined,channelContext:{main:{pending:false,lastOwnerInputAt:clock-10000,observedUnansweredExpressions:1}}}},
    recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.equal(isCurrent(),true);updates++;return emotion.update({...feeling,eventKey,source:'life-reflection'})},
    runOwnerChat:async input=>{
      if(!dm)return stable.initiateOwnerChat({sourceKey:input.idleSourceKey,eventKind:'self-initiated',isCurrent:input.ownerContactTestCurrent,prepareOwnerContact:input.prepareOwnerContact,onOwnerFeeling:input.onOwnerFeeling})
      return deliverOrdinaryOwnerDm({isCurrent:input.ownerContactTestCurrent,readConversation:async()=>{reads++;return rows},prepare:input.prepareOwnerContact,onOwnerFeeling:input.onOwnerFeeling,now:()=>clock,
        checkText:()=>true,reserve:()=>stable.reserveOwnerContact({sourceKey:input.idleSourceKey,channel:'owner-dm'}),
        settle:status=>stable.settleOwnerContact({sourceKey:input.idleSourceKey,status}),send:async(text,beforeDispatch)=>{assert.equal(await beforeDispatch(),true);outbound.push(text);return {ok:true,receiptId:'verified'}}})
    },
    invokeModel:async prompt=>{prompts.push(prompt);if(prompts.length===1){assert.match(prompt,/observedUnansweredExpressions/);return JSON.stringify({action:'talk_to_owner',id:dm?'owner-idle-dm':'owner-idle',current_thought:instantThought})}
      assert.match(prompt,/末尾连续 1 条来自自己/)
      assert.doesNotMatch(prompt,dm?/本人历史表达/:/鱼的上一条话/)
      assert.ok(prompt.includes(instantThought));if(variant==='main-instant-only')assert.ok(!prompt.includes(privateThought));else assert.ok(prompt.includes(privateThought));assert.doesNotMatch(prompt,/PRIVATE_LEDGER_ID/);assert.match(prompt,/自己愿意分享/);assert.match(prompt,/mood_update/)
      if(variant==='main-released')thoughts=[]
      if(variant==='dm-changed')rows=[...rows,{key:'latest',ts:clock,fromMe:false,kind:1,text:'新的回复'}]
      const mood_update=variant==='main-invalid-feeling'?{mood:'sad',intensity:99}:{mood:'sad',intensity:2,additional_feelings:[{mood:'warm',intensity:1}]}
      return JSON.stringify(variant.endsWith('skip')?{action:'skip',mood_update}:{action:'reply',text:expression,mood_update})
    }, reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
   const result=await planner.tick({force:true})
   assert.equal(prompts.length,2,JSON.stringify(result))
   const accepted=steps.find(x=>x.kind==='instant-thought'&&x.code==='accepted');
   const reconsidered=steps.find(x=>x.kind==='instant-thought'&&x.code==='offered-for-owner-contact');
   assert.ok(accepted?.instantRef);assert.equal(reconsidered?.instantRef,accepted.instantRef);
   const blocked=['main-released','dm-changed'].includes(variant),skip=variant.endsWith('skip')
   if(blocked)assert.equal(result.result,'owner-chat-blocked',JSON.stringify(result))
   else if(skip)assert.equal(result.result,'owner-chat-skipped',JSON.stringify(result))
   else assert.equal(result.result,dm?'owner-chat-confirmed':'owner-chat-queued',JSON.stringify(result))
   assert.equal(updates,blocked||variant==='main-invalid-feeling'?0:1)
   assert.equal(emotion.snapshot().history.length,updates)
   if(updates){assert.equal(emotion.snapshot().history[0].mood,'sad');assert.deepEqual(emotion.snapshot().history[0].additionalFeelings,[{mood:'warm',intensity:1}])}
   if(blocked||skip){assert.equal(messages.length,0);assert.equal(outbound.length,0)}
   else if(dm){assert.deepEqual(outbound,[expression]);assert.equal(messages.length,0)}
   else {assert.equal(messages.length,1);assert.match(JSON.stringify(messages),new RegExp(expression));assert.doesNotMatch(JSON.stringify(messages),/PRIVATE_LEDGER_ID/);assert.ok(!JSON.stringify(messages).includes(privateThought))}
   assert.equal(JSON.parse(readFileSync(join(dir,'autonomous-planner.json'),'utf8')).lifeRuns,2)
   if(variant==='main-skip'){assert.equal(candidate().reason,'idle-considered-recently');assert.equal(stable.idleContactCandidate(scope,'main',{manual:true}).eligible,true);assert.deepEqual(JSON.parse(readFileSync(stable.file,'utf8')).ownerChatAttempts,[])}
   if(dm&&skip)assert.equal(reads,2)
  })
 }
})

for(const variant of ['quiet','mixed','disabled','revoked','omitted','invalid'])test('private life may naturally change mood without requiring an owner message: '+variant,async t=>{
 const dir=temp(t),emotion=createEmotionalState({dataDir:dir,now:()=>clock}),prompts=[]
 const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,
   mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,emotionSystemEnabled:variant!=='disabled'}
 let generation=3,writes=0;const marker='独立想法，要不要再聊一会儿。',thoughts=[{id:'thought1',text:marker,createdAt:clock-100,updatedAt:clock-100}]
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock,getConfig:()=>cfg,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>generation,
  getLifeState:()=>emotion.snapshot({includeHistory:false}),getLifeVoice:()=> '同一个角色',
  getRetainedThoughts:()=>thoughts,hasRetainedThoughts:()=>true,updateRetainedThoughts:()=>({ok:true,changed:0}),getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
  getOwnerChatReadiness:()=>({eligible:variant==='mixed',mainAvailable:variant==='mixed',idleEligible:variant==='mixed',idleSourceKey:key,
    reason:'owner-contact-notification-pending',channelContext:{main:{pending:true,lastOwnerInputAt:clock-1000,observedUnansweredExpressions:1}}}),
  recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.equal(isCurrent(),true);writes++;return emotion.update({...feeling,eventKey,source:'life-reflection'})},
  runOwnerChat:async()=>assert.fail('private feeling must not contact owner'),invokeModel:async prompt=>{prompts.push(prompt);assert.match(prompt,/observedUnansweredExpressions/);assert.ok(prompt.includes(marker))
    if(variant==='mixed'&&prompts.length===1)return JSON.stringify({action:'consider_inner_life',deepen_inner_life:true})
    if(variant==='disabled'){assert.doesNotMatch(prompt,/【可选当前模拟感受】/);return JSON.stringify({action:'consider_inner_life'})}
    assert.match(prompt,/【可选当前模拟感受】/)
    if(variant==='revoked')generation++
    return JSON.stringify({action:'consider_inner_life',...(variant==='omitted'?{}:{mood_update:{mood:'irritated',intensity:variant==='invalid'?4:1}})})
  },reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick()
 if(variant!=='revoked')assert.equal(result.result,'inner-life-considered',JSON.stringify(result))
 assert.equal(writes,['quiet','mixed'].includes(variant)?1:0)
 if(writes)assert.equal(emotion.snapshot().history[0].mood,'irritated')
 const contract=prompts[0].split('\n').find(line=>line.startsWith('只返回一个纯 JSON 对象'))
 assert.ok(contract);if(variant==='disabled')assert.doesNotMatch(contract,/mood_update/);else assert.match(contract,/本轮原可选 mood_update/)
 assert.equal(prompts.length,variant==='mixed'?2:1)
})

test('production index adapter records only live current owner or solitude feelings using existing emotional ledger',t=>{
 const dir=temp(t),emotionalState=createEmotionalState({dataDir:dir,now:()=>clock})
 const cfg={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',emotionSystemEnabled:true}
 let generation=3,live=true,blocked=false,platform=true
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),a=host.indexOf('    recordLifePrivateFeeling:'),b=host.indexOf('    getSubagentEpisodeContext:',a)
 assert.ok(a>=0&&b>a)
 const local='local:fixture',adapter=new Function('refreshCfg','accountBinding','cfg','isLocalLifeScope','localLifeScope','platformReady','automaticSession','trustedLifeAccountTag','emotionalState','LIFE_ACTION_NAMES','return ({'+host.slice(a,b)+'})')(()=>{}, {generation:()=>generation,status:()=>({blocked})},cfg,s=>s===local,()=>local,()=>platform,{current:()=>true},()=>scope,emotionalState,LIFE_ACTION_NAMES)
 const record=(s,seq,eventKey,action)=>adapter.recordLifePrivateFeeling({scope:s,action,generation:seq,feeling:{mood:'warm',intensity:1},eventKey:Buffer.from(eventKey).toString('hex').padEnd(32,'0'),isCurrent:()=>live})
 assert.equal(record(scope,3,'fixture1','read_public_search').ok,true)
 assert.equal(record(scope,3,'fixture1','read_public_search').duplicate,true)
 assert.equal(emotionalState.snapshot().history[0].summary,LIFE_ACTION_NAMES.read_public_search)
 blocked=true;assert.equal(record(scope,3,'fixture2').ok,false);blocked=false
 generation++;assert.equal(record(scope,3,'fixture3').ok,false)
 platform=false;assert.equal(record(scope,4,'fixture4').ok,false)
 assert.equal(record(local,4,'fixture5').ok,true)
 live=false;assert.equal(record(local,4,'fixture6').ok,false);live=true
 cfg.emotionSystemEnabled=false;assert.equal(record(local,4,'fixture7').ok,false)
 assert.equal(emotionalState.snapshot().history.length,2)
 assert.ok(emotionalState.snapshot().history.every(x=>x.source==='life-reflection'))
})

test('declined idle opportunity is durable and distinct from sends; original rhythm and genuine input remain',async t=>{
 const dir=temp(t);let now=clock
 const cfg={masterEnabled:true,lifeAgentMode:'active',ownerSpontaneousChatEnabled:true,mainSessionId:'home',ownerDmAgentEnabled:true,dmWatch:true,ownerDmSilenceFollowupEnabled:true,dmOwnerUid:'123',ownerContactCooldownMinutes:30}
 const make=()=>createMainSessionBridge({dataDir:dir,agents:{list:()=>[{id:'home',followup:async()=>assert.fail('no send')}]},getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>now,getWatched:()=>[],getComments:()=>[],logger:{}})
 let bridge=make();t.after(()=>bridge.stop())
 const x=dmRig({decision:{action:'skip'}})
 const sourceKey=bridge.idleContactCandidate(scope,'owner-dm').sourceKey
 x.params.onDeclined=(ownerInputAt,isCurrent)=>bridge.recordOwnerIdleDecline({sourceKey,channel:'owner-dm',ownerInputAt,isCurrent})
 const declined=await deliverOrdinaryOwnerDm(x.params)
 assert.equal(declined.skipped,true);assert.equal(declined.idleConsiderationRecorded,true)
 assert.equal(x.stats().reserves,0);assert.equal(x.stats().sends,0)
 assert.deepEqual(JSON.parse(readFileSync(bridge.file,'utf8')).ownerChatAttempts,[])
 bridge.stop();bridge=make()
 now+=11*60_000
 assert.equal(bridge.idleContactCandidate(scope,'owner-dm',{ownerInputAt:clock-10_000}).reason,'idle-considered-recently')
 assert.equal(bridge.idleContactCandidate(scope,'main').reason,'idle-considered-recently')
 assert.equal(bridge.reserveOwnerContact({sourceKey,channel:'owner-dm'}).ok,false)
 assert.equal(bridge.idleContactCandidate(scope,'main',{manual:true}).eligible,true)
 assert.equal(bridge.idleContactCandidate(scope,'owner-dm',{ownerInputAt:clock+1}).eligible,true)
 assert.equal(bridge.ownerChatReadiness({sourceKey:scope+':dm-silence:'+'b'.repeat(24),channel:'owner-dm'}).eligible,true)
 cfg.ownerSpontaneousChatEnabled=false
 assert.equal(bridge.idleContactCandidate(scope,'main',{manual:true}).eligible,false)
 cfg.ownerSpontaneousChatEnabled=true
 now=clock+30*60_000
 assert.equal(bridge.idleContactCandidate(scope,'owner-dm').eligible,true)
 assert.equal(bridge.idleContactCandidate(scope,'owner-dm').sourceKey,sourceKey)
})

for(const lane of ['ordinary','local'])for(const variant of ['record','omitted','invalid','revoked','disabled','invalid-action'])test('same ordinary decision may voluntarily record current feelings before executing its action: '+lane+'/'+variant,async t=>{
 const dir=temp(t),emotion=createEmotionalState({dataDir:dir,now:()=>clock}),events=[]
 const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,ownerSpontaneousChatEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,mainSessionMemoryEnabled:true,emotionSystemEnabled:variant!=='disabled'}
 const local=lane==='local';let generation=3,calls=0,writes=0,contacts=0,capturedPrompt=''
 const thoughts=[{id:'thought1',text:'自主生活中的想法',createdAt:clock-100,updatedAt:clock-100}]
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock,getConfig:()=>cfg,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>generation,
  isLocalOwnerMode:()=>local,getLocalOwnerScope:()=>scope,isLocalOwnerSessionCurrent:s=>s===scope,
  getLifeState:()=>emotion.snapshot({includeHistory:false}),getLifeVoice:()=> '同一个角色',
  getRetainedThoughts:()=>thoughts,hasRetainedThoughts:()=>true,updateRetainedThoughts:()=>({ok:true,changed:0}),
  getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
  getOwnerChatReadiness:()=>({eligible:true,mainAvailable:true,idleEligible:true,idleSourceKey:key}),
  recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.equal(isCurrent(),true);writes++;events.push('feeling');return emotion.update({...feeling,eventKey,source:'life-reflection'})},
  runOwnerChat:async()=>{contacts++;events.push('contact');return {ok:true,queued:true,delivered:false}},
  invokeModel:async prompt=>{calls++;capturedPrompt=prompt;if(variant==='disabled')assert.doesNotMatch(prompt,/【可选当前模拟感受】/);else assert.match(prompt,/【可选当前模拟感受】/)
   if(variant==='revoked')generation++
   return JSON.stringify({action:variant==='invalid-action'?'unknown':'talk_to_owner',id:'owner-idle',...(variant==='omitted'||variant==='disabled'?{}:{mood_update:{mood:'curious',intensity:variant==='invalid'?99:2}})})
  },reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick()
 const contract=capturedPrompt.split('\n').find(line=>line.startsWith(local?'只返回一个完整 JSON 对象':'只返回一个纯 JSON 对象'))
 assert.ok(contract);if(variant==='disabled')assert.doesNotMatch(contract,/mood_update/);else assert.match(contract,/本轮原可选 mood_update/)
 assert.equal(calls,1,JSON.stringify(result));assert.equal(writes,variant==='record'?1:0,JSON.stringify(result))
 assert.equal(contacts,['revoked','invalid-action'].includes(variant)?0:1,JSON.stringify(result))
 if(variant==='record'){assert.deepEqual(events,['feeling','contact']);assert.equal(emotion.snapshot().history[0].mood,'curious')}
})

test('空会话没有角色推断，连续的主人消息按同一片段交给原模型',async()=>{
 const {ownerTurnContext}=await import('../lib/owner-contact-expression.mjs')
 assert.equal(ownerTurnContext([]),'')
 assert.match(ownerTurnContext(['assistant','user','user']),/末尾连续 2 条来自主人/)
 assert.match(ownerTurnContext(['assistant','assistant']),/末尾连续 2 条来自自己/)
})
