import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {deliverOrdinaryOwnerDm} from '../lib/owner-idle-dm.mjs'
import {createAutonomousPlanner,plannerActionMenu,validateOfferedLifeAction} from '../lib/autonomous-planner.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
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
 assert.deepEqual(await deliverOrdinaryOwnerDm(x.params),{ok:true,skipped:true,reason:'life-chose-not-to-contact'})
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
