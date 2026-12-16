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
 let current=old,queued=0,chosen,change=true
 const cfg=config(),mainSessionBridge={mainSilenceCandidate:()=>({eligible:true,sourceKey:current}),initiateOwnerChat:async({sourceKey,isCurrent})=>{assert.equal(isCurrent(),true);assert.equal(sourceKey,current);queued++;return {ok:true,queued:true}}}
 const callback=compile('    runOwnerChat:async(','    // The planner can prioritize',s=>'return ({'+s+'}).runOwnerChat',{
  cfg,refreshCfg(){},isLocalOwnerContactScope:()=>false,trustedLifeAccountTag:()=>scope,accountBinding:{generation:()=>1},mainSessionBridge
 })
 const make=()=>createAutonomousPlanner({dataDir:dir,now:()=>at,getConfig:()=>cfg,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>1,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],getOwnerChatReadiness:()=>({eligible:true,mainAvailable:true,idleEligible:false,silenceEligible:true,silenceSourceKey:current}),
  runOwnerChat:async args=>{chosen=args;return callback(args)},invokeModel:async()=>{if(change)current=newer;return JSON.stringify({action:'talk_to_owner',id:'owner-silence',reason:'想接着聊'})},reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>assert.fail('not a read'),updateTodo:()=>assert.fail('not a todo'),reflect:()=>assert.fail('not reflection')})
 const rejected=await make().tick({force:true});assert.equal(chosen.silenceSourceKey,old);assert.equal(rejected.result,'owner-chat-blocked');assert.equal(queued,0)
 change=false;const accepted=await make().tick({force:true});assert.equal(chosen.silenceSourceKey,newer);assert.equal(accepted.result,'owner-chat-queued');assert.equal(queued,1)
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
