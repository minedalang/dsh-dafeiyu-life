import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
const scope='a'.repeat(16), at=new Date('2026-12-11T12:00:00').getTime()
const old=scope+':main-silence:'+'1'.repeat(24), newer=scope+':main-silence:'+'2'.repeat(24)
const config=()=>({masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,ownerSpontaneousChatEnabled:true})
const compile=(start,end,expr,deps)=>{const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a);return new Function(...Object.keys(deps),expr(source.slice(a,b)))(...Object.values(deps))}

test('Planner passes the original silence source to the actual host; a newer eligible turn cannot substitute for it',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'life-silence-source-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let current=old,queued=0,chosen,change=true,platform=true
 const cfg=config(),mainSessionBridge={mainSilenceCandidate:()=>({eligible:true,sourceKey:current}),initiateOwnerChat:async({sourceKey,isCurrent})=>{assert.equal(isCurrent(),true);assert.equal(sourceKey,current);queued++;return {ok:true,queued:true}}}
 const callback=compile('    runOwnerChat:async(','    // The planner can prioritize',s=>'return ({'+s+'}).runOwnerChat',{
  cfg,refreshCfg(){},platformReady:()=>platform,isLocalOwnerContactScope:()=>false,trustedLifeAccountTag:()=>scope,accountBinding:{generation:()=>1},mainSessionBridge
 })
 const make=()=>createAutonomousPlanner({dataDir:dir,now:()=>at,getConfig:()=>cfg,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>1,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],getOwnerChatReadiness:()=>({eligible:true,mainAvailable:true,idleEligible:false,silenceEligible:true,silenceSourceKey:current}),
  runOwnerChat:async args=>{chosen=args;return callback(args)},invokeModel:async()=>{if(change)current=newer;return JSON.stringify({action:'talk_to_owner',id:'owner-silence',reason:'想接着聊'})},reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>assert.fail('not a read'),updateTodo:()=>assert.fail('not a todo'),reflect:()=>assert.fail('not reflection')})
 const rejected=await make().tick({force:true});assert.equal(chosen.silenceSourceKey,old);assert.equal(rejected.result,'owner-chat-blocked');assert.equal(queued,0)
 change=false;const accepted=await make().tick({force:true});assert.equal(chosen.silenceSourceKey,newer);assert.equal(accepted.result,'owner-chat-queued');assert.equal(queued,1)
 platform=false
 assert.equal((await callback(chosen)).reason,'account-or-permission-changed')
 assert.equal(queued,1)
})

function friendFixture(mode){
 let permit=true,experience={memoryId:'original',title:'同一次观察',frameCount:2,untrustedSceneNotes:['窗边的角色']},epoch=7,currentScope=scope,submitted=0,recorded=0
 const cfg={...config(),lifeProactiveFriendDmEnabled:true},uid='123',accountBinding={generation:()=>epoch,status:()=>({blocked:false})}
 const callback=compile('  const runProactiveFriendChat=','  // Process-local provenance',s=>s+'\nreturn runProactiveFriendChat',{
  cfg,refreshCfg(){},accountBinding,trustedLifeAccountTag:()=>currentScope,automaticSession:{current:()=>true},lifeFriendInitiatives:{lookup:()=>({uid,outboundEnabled:permit,dmOpenness:'established',stage:'friend',lastAt:at})},relationshipDmBoundary:()=>false,socialPolicyGate:{canInitiateDm:()=>({allowed:permit}),actor:()=>({role:'friend'})},contactSharedExperience:()=>experience,lifeVoiceContext:()=>'',invokeInteractionPrompt:async()=>JSON.stringify({message:'那个视频的画面让我想到很多事情。'}),outboundFactCheck:()=>({ok:true}),
  lifeDmWithReceipt:async({isCurrent=()=>true})=>{assert.equal(isCurrent(),true);if(mode==='revoke')permit=false;if(mode==='forgotten')experience=null;if(mode==='generation')epoch++;if(!isCurrent())return {ok:false,notAttempted:true};submitted++;if(mode==='switch-after')currentScope='b'.repeat(16);return {ok:true,receiptId:'confirmed'}},socialInteractionCoordinator:{record:async()=>{recorded++}}
 })
 return {run:()=>callback('friend-proposal',{expectedScope:scope,expectedGeneration:7}),submitted:()=>submitted,recorded:()=>recorded}
}
for(const mode of ['revoke','forgotten','generation'])test('friend host final guard rejects '+mode+' during the original send wait',async()=>{
 const f=friendFixture(mode);const r=await f.run();assert.equal(r.ok,false);assert.equal(f.submitted(),0);assert.equal(f.recorded(),0)
})
test('valid friend expression still delivers, and a confirmed old account receipt is not attributed to a replacement account',async()=>{
 const f=friendFixture('valid');assert.equal((await f.run()).ok,true);assert.equal(f.submitted(),1);assert.equal(f.recorded(),1)
 const changed=friendFixture('switch-after');assert.equal((await changed.run()).ok,true);assert.equal(changed.submitted(),1);assert.equal(changed.recorded(),0)
})

for(const mode of ['valid','switch','same-account-new-generation','blocked','role-changed','switch-during-buffer'])test('incoming DM experience keeps original account and role across asynchronous projection: '+mode,async()=>{
 let tag=scope,epoch=1,blocked=false,role='friend',observed=0,wakes=0
 const callback=compile('    onIncoming:async({uid,text,messageId,time})=>{','    generateReply: async',s=>'return ({'+s+'}).onIncoming',{
  trustedLifeAccountTag:()=>tag,accountBinding:{generation:()=>epoch,status:()=>({blocked})},socialPolicyGate:{actor:()=>({role}),canLearn:()=>false},
  offerPrivateBiliLinkToLife(){},socialCognition:{prepareObservation:()=>null},socialPortrait:{observe(){}},
  socialInteractionCoordinator:{record:async()=>{if(mode==='switch')tag='b'.repeat(16);if(mode==='same-account-new-generation')epoch++;if(mode==='blocked')blocked=true;if(mode==='role-changed')role='stranger';return {ok:true}}},
  privateConversationExperiences:{observe:async req=>{assert.equal(req.expectedAccountTag,scope);assert.equal(req.role,'friend');observed++;if(mode==='switch-during-buffer')tag='b'.repeat(16);return {ok:true}}},offerSocialLifeWake(){wakes++},log(){}
 })
 assert.equal((await callback({uid:'123',text:'真实来信',messageId:'message',time:at})).ok,true)
 assert.equal(observed,['valid','switch-during-buffer'].includes(mode)?1:0)
 assert.equal(wakes,['valid','role-changed'].includes(mode)?1:0)
})

for(const mode of ['valid','forgotten','rest'])test('ordinary owner contact carries only live public history from its original Life choice: '+mode,async t=>{
 const dir=mkdtempSync(join(tmpdir(),'life-owner-history-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let live=true,handed=0,calls=0
 const actions=[{action:'dynamic_post',summary:'已核验公开行动'}],words=[{ownText:'自己曾公开表达的想法'}],reflections=[{insight:'公开经历形成的认识'}]
 const context=rows=>({rows,isCurrent:()=>live})
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,getConfig:config,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>1,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
  getOwnerChatReadiness:()=>({eligible:true,mainAvailable:true,idleEligible:true,idleSourceKey:scope+':idle:2026-12-11'}),
  getLifeCompletedActions:()=>context(actions),getLifePublicWords:()=>context(words),getLifeReflectionContext:()=>context(reflections),
  getLifeQuietOwnerExperiences:()=>assert.fail('mixed menu must not read private history'),
  invokeModel:async prompt=>{calls++;for(const rows of [actions,words,reflections])assert.ok(prompt.includes(JSON.stringify(rows)));if(mode==='forgotten')live=false;return JSON.stringify(mode==='rest'?{action:'skip'}:{action:'talk_to_owner',id:'owner-idle',reason:'想自然聊聊'})},
  runOwnerChat:async req=>{handed++;assert.equal(req.ownerLifeContext.isCurrent(),true);assert.deepEqual(req.ownerLifeContext.completedActions,actions);assert.deepEqual(req.ownerLifeContext.publicWords,words);assert.deepEqual(req.ownerLifeContext.reflections,reflections);return {ok:true,queued:true}},
  reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>assert.fail('unexpected read'),updateTodo:()=>assert.fail('unexpected todo'),reflect:()=>assert.fail('unexpected reflection')})
 const result=await planner.tick({force:true});assert.equal(calls,1);assert.equal(handed,mode==='valid'?1:0);assert.equal(result.result,mode==='valid'?'owner-chat-queued':mode==='rest'?'voluntary-rest':'decision-scope-changed')
})
