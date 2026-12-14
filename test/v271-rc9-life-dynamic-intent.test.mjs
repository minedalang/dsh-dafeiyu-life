import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createAutomaticSessionScope} from '../lib/session-integration-policy.mjs'
import {createLifeWillingness} from '../lib/life-willingness.mjs'
import {createDailyDynamic} from '../lib/daily-dynamic.mjs'
const id='e-1234567890abcdefab'
const memory=[{id,ownText:'我觉得慢慢听听大家不同的想法，常常能遇到很有意思的小发现。',day:'2026-11-06'}]
const reply={should_post:true,text:'今天和大家聊着聊着，发现认真听听不同的想法还蛮有趣的，脑袋里多出了一个小问号。',source_bvids:[],source_memory_ids:[id],evidence_claims:[{type:'public_conversation',id}],reason:'有点好奇'}
const config=()=>({masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDraftOnly:false,dailyDynamicDailyLimit:2})
function set(t,{allow=true,proofValid=true,modelReply=reply,publishStatus='api_accepted_unverified'}={}){
  const dir=mkdtempSync(join(tmpdir(),'life-dynamic-p0-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  const events=[];let drafts=0,sends=0
  const obj=createDailyDynamic({dataDir:dir,getConfig:config,getPublicVideos:()=>[],getPublicSocial:()=>memory,
    getEmotion:()=>({label:'好奇',intensity:52}),
    invokeModel:async()=>{drafts++;return JSON.stringify(modelReply)},
    publish:async()=>{sends++;return {status:publishStatus}},
    chooseLife:async opts=>{events.push({type:'choice',opts});return allow?{ok:true,style:'feeling',proof:{id:'life-approved'}}:{ok:false,action:'skip'}},
    verifyLife:(proof,kind)=>({ok:proofValid&&proof?.id==='life-approved'&&kind==='write_dynamic'}),
    recordLife:(proof,row)=>events.push({type:'receipt',proof,row}),now:()=>Date.now()})
  return {obj,events,counts:()=>({drafts,sends}),dir}
}
test('Life skip is silence: no automatic dynamic draft or Bilibili write',async t=>{
 const x=set(t,{allow:false});await x.obj.tick()
 assert.deepEqual(x.counts(),{drafts:0,sends:0});assert.equal(x.events[0].opts.candidates[0].kind,'write_dynamic')
})
test('Life allows an evidenced public utterance and records the platform-accepted unverified receipt',async t=>{
 const x=set(t);await x.obj.tick()
 assert.deepEqual(x.counts(),{drafts:1,sends:1})
 assert.equal(x.events.at(-1).row.status,'accepted-unverified')
 const drafts=x.obj.list();assert.equal(drafts[0].status,'published')
 assert.equal(drafts[0].style,'feeling')
 assert.doesNotMatch(readFileSync(join(x.dir,'daily-dynamic','drafts.json'),'utf8'),/life-approved/)
})
test('Revoked willingness proof prevents automatic publish despite valid draft and consent',async t=>{
 const x=set(t,{proofValid:false});await x.obj.tick()
 assert.deepEqual(x.counts(),{drafts:1,sends:0})
 assert.equal(x.obj.list()[0].status,'draft')
})
test('Unconfirmed remote response does not claim a published dynamic or a verified intent',async t=>{
 const x=set(t,{publishStatus:'timeout'});await x.obj.tick()
 assert.equal(x.obj.list()[0].status,'uncertain')
 assert.equal(x.events.at(-1).row.status,'uncertain')
 await x.obj.tick();assert.equal(x.counts().sends,1)
})
test('No confirmed public evidence means an allowed choice cannot fabricate a dynamic',async t=>{
 const x=set(t,{modelReply:{should_post:false,reason:'没有依据'}});await x.obj.tick()
 assert.deepEqual(x.counts(),{drafts:1,sends:0})
})

function modeFixture(t,{onChoice,onModel,onPublish,verifyPublished}={}){
 const dir=mkdtempSync(join(tmpdir(),'dynamic-mode-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let policy={mode:'autonomous-life',revision:0};const scope=createAutomaticSessionScope(()=>policy)
 const switchMode=mode=>{policy={mode,revision:policy.revision+1}}
 const counts={choice:0,model:0,publish:0,verify:0},receipts=[]
 const engine=createDailyDynamic({dataDir:dir,getConfig:()=>({...config(),accountTag:'a'.repeat(16)}),getPublicVideos:()=>[],getPublicSocial:()=>memory,
   automaticSession:scope,chooseLife:async()=>{counts.choice++;await onChoice?.(switchMode);return {ok:true,style:'feeling',proof:{id:'life-approved'}}},
   verifyLife:()=>({ok:true}),recordLife:(_p,r)=>receipts.push(r.status),getEmotion:()=>({label:'平静'}),
   invokeModel:async()=>{counts.model++;await onModel?.(switchMode);return JSON.stringify(reply)},
   publish:async()=>{counts.publish++;return onPublish?onPublish(switchMode):{status:'api_accepted_unverified',dynamic_id:'1234567890123456789'}},
   verifyPublished:async()=>{counts.verify++;return verifyPublished?.()||{verified:false}}})
 return {engine,switchMode,counts,receipts}
}
test('dev24 mode blocks automatic dynamic tick, preserves explicit owner draft/publish and original receipt',async t=>{
 const x=modeFixture(t);x.switchMode('memory-foundation')
 assert.equal((await x.engine.tick()).skipped,'session-integration-paused')
 assert.equal((await x.engine.createDraft({auto:true})).skipped,'session-integration-paused')
 assert.deepEqual(x.counts,{choice:0,model:0,publish:0,verify:0})
 const d=await x.engine.createDraft();assert.equal(d.ok,true)
 assert.equal((await x.engine.sendDraft(d.draft.id)).status,'not-sent')
 assert.equal((await x.engine.sendDraft(d.draft.id,{manual:true})).status,'published')
 assert.equal(x.counts.publish,1)
 assert.equal((await x.engine.tick()).skipped,'session-integration-paused');assert.equal(x.counts.verify,1)
})
test('dev24 old dynamic choice cannot start draft after autonomous-life → memory-foundation → autonomous-life',async t=>{
 const x=modeFixture(t,{onChoice:s=>{s('memory-foundation');s('autonomous-life')}})
 assert.equal((await x.engine.tick()).skipped,'session-integration-paused')
 assert.deepEqual(x.counts,{choice:1,model:0,publish:0,verify:0});assert.deepEqual(x.receipts,['not-sent'])
 assert.deepEqual(x.engine.list(),[])
})
test('dev24 obsolete draft model result is not saved, attempted model remains counted',async t=>{
 const x=modeFixture(t,{onModel:s=>s('memory-foundation')})
 assert.equal((await x.engine.tick()).skipped,'session-integration-paused')
 assert.equal(x.counts.model,1);assert.equal(x.counts.publish,0);assert.deepEqual(x.engine.list(),[])
 assert.equal(x.engine.status().autoAttemptsToday,1);assert.deepEqual(x.receipts,['not-sent'])
})
test('dev24 accepted send settles without starting another verification read in stale generation',async t=>{
 const x=modeFixture(t,{onPublish:s=>{s('memory-foundation');return {status:'api_accepted_unverified',dynamic_id:'1234567890123456789'}}})
 await x.engine.tick();assert.deepEqual(x.receipts,['accepted-unverified']);assert.equal(x.engine.list()[0].status,'published');assert.equal(x.counts.verify,0)
 x.switchMode('autonomous-life');await x.engine.tick();assert.equal(x.counts.verify,1);assert.equal(x.counts.publish,1)
})
test('dev24 only unambiguous local mode refusal restores dynamic draft; contradictory outcome freezes',async t=>{
 for(const contradictory of [false,true]){
  const x=modeFixture(t,{onPublish:()=>({status:'session-integration-paused',notAttempted:true,...(contradictory?{accepted:true}: {})})})
  await x.engine.tick();assert.equal(x.engine.list()[0].status,contradictory?'uncertain':'draft')
  assert.deepEqual(x.receipts,[contradictory?'uncertain':'not-sent'])
 }
})

// Actual Life coordinator, not a synthetic ok/skip adapter. No external writes.
test('automatic dynamic distinguishes pre-model deferral, model silence, and exhausted decision quota',async t=>{
 for(const blocked of [true,false]){
  const dir=mkdtempSync(join(tmpdir(),'dynamic-diagnostic-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const logs=[],prompts=[];let drafts=0
  const life=createLifeWillingness({dataDir:dir,getAccountTag:()=> 'a'.repeat(16),getContext:()=>({}),invokeModel:async prompt=>{prompts.push(prompt);return JSON.stringify({action:'skip',reason:'private-test-rationale'})}})
  const hint=blocked?life.holdIncomingDmDecision():null
  const engine=createDailyDynamic({dataDir:dir,getConfig:()=>({...config(),dailyDynamicDailyLimit:1,accountTag:'a'.repeat(16)}),getPublicVideos:()=>[],getPublicSocial:()=>memory,
    chooseLife:params=>life.decide({...params,scene:'dynamic'},{queueIfBusy:true}),invokeModel:async()=>{drafts++;return '{}'},publish:async()=>assert.fail('no publish'),logger:{info:line=>logs.push(line)}})
  await engine.tick();hint?.release()
  assert.equal(engine.status().lastAutomaticCheck.stage,'choice')
  assert.equal(engine.status().lastAutomaticCheck.code,blocked?'life-dm-readiness-window':'skip')
  assert.equal(prompts.length,blocked?0:1);assert.equal(drafts,0)
  if(!blocked)assert.match(prompts[0],/慢慢听听大家不同的想法/)
  assert.match(logs[0],/"stage":"candidate","code":"submitted","videoCount":0,"socialCount":1/)
  assert.doesNotMatch(logs.join(''),/慢慢听听|private-test-rationale|e-1234567890abcdefab/)
  await engine.tick();assert.equal(engine.status().lastAutomaticCheck.code,'decision-quota');assert.equal(engine.status().autoAttemptsToday,1)
 }
})
test('selected dynamic can still be silent at the distinct draft stage',async t=>{
 const x=set(t,{modelReply:{should_post:false,reason:'无合适表达'}});await x.obj.tick()
 assert.equal(x.obj.status().lastAutomaticCheck.stage,'draft');assert.equal(x.obj.status().lastAutomaticCheck.code,'ai-silence')
 assert.deepEqual(x.counts(),{drafts:1,sends:0})
})
test('candidate source changes before actual Life decision cannot disclose stale evidence',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dynamic-evidence-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let sources=memory,calls=0
 const life=createLifeWillingness({dataDir:dir,getAccountTag:()=> 'a'.repeat(16),getContext:()=>({}),invokeModel:async()=>{calls++;return '{}'}})
 const engine=createDailyDynamic({dataDir:dir,getConfig:()=>({...config(),accountTag:'a'.repeat(16)}),getPublicVideos:()=>[],getPublicSocial:()=>sources,
 chooseLife:params=>{sources=[];assert.equal(params.isCurrent(),false);return life.decide({...params,scene:'dynamic'},{queueIfBusy:true})},invokeModel:async()=>assert.fail('no draft'),publish:async()=>assert.fail('no publish')})
 await engine.tick();assert.equal(calls,0);assert.equal(engine.status().lastAutomaticCheck.stage,'choice');assert.notEqual(engine.status().lastAutomaticCheck.code,'skip')
})

test('shared Life arbitration distinguishes another opportunity winning from global model rest',async t=>{
 for(const rest of [false,true]){
  const dir=mkdtempSync(join(tmpdir(),'dynamic-group-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let calls=0,submitted
  const ready=new Promise(resolve=>{submitted=resolve})
  const life=createLifeWillingness({dataDir:dir,getAccountTag:()=> 'a'.repeat(16),getContext:()=>({}),opportunityWindowMs:50,invokeModel:async prompt=>{calls++;assert.match(prompt,/慢慢听听大家不同的想法/);assert.match(prompt,/q1_other_video/);return JSON.stringify(rest?{action:'skip',reason:'本轮休息'}:{action:'act',candidateId:'q1_other_video',reason:'想看视频'})}})
  const engine=createDailyDynamic({dataDir:dir,getConfig:()=>({...config(),accountTag:'a'.repeat(16)}),getPublicVideos:()=>[],getPublicSocial:()=>memory,
  chooseLife:params=>{const choice=life.decide({...params,scene:'dynamic'},{queueIfBusy:true});submitted();return choice},invokeModel:async()=>assert.fail('no draft'),publish:async()=>assert.fail('no publish')})
  const tick=engine.tick();await ready
  const other=await life.decide({scene:'video',sourceKey:'other:video',candidates:[{id:'other_video',kind:'video_like',label:'另一个真实视频'}]},{queueIfBusy:true})
  await tick;assert.equal(calls,1)
  assert.equal(engine.status().lastAutomaticCheck.code,rest?'life-group-no-action':'another-life-opportunity-chosen')
  if(!rest){assert.equal(other.ok,true);life.receipt(other.proof,{status:'not-sent'})}
 }
})

test('later cooldown does not erase the latest dynamic choice outcome; scope change hides it',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dynamic-outcome-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let account='a'.repeat(16),calls=0
 const engine=createDailyDynamic({dataDir:dir,getConfig:()=>({...config(),accountTag:account}),getPublicVideos:()=>[],getPublicSocial:()=>memory,
   chooseLife:async()=>{calls++;return {ok:false,action:'skip',modelInvoked:true}},invokeModel:async()=>assert.fail('no draft'),publish:async()=>assert.fail('no publish')})
 await engine.tick();const outcome=engine.status().lastAutomaticOutcome
 assert.equal(outcome.code,'skip');assert.equal(outcome.stage,'choice')
 await engine.tick();assert.equal(calls,1);assert.equal(engine.status().lastAutomaticCheck.code,'cooldown');assert.deepEqual(engine.status().lastAutomaticOutcome,outcome)
 account='b'.repeat(16);assert.equal(engine.status().lastAutomaticOutcome,null);assert.equal(engine.status().lastAutomaticCheck,null)
})

test('automatic dynamic honors a switch withdrawn during queued choice or draft generation',async t=>{
 for(const phase of ['choice','draft'])for(const field of ['masterEnabled','dailyDynamicEnabled']){
  const dir=mkdtempSync(join(tmpdir(),'dynamic-switch-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const cfg={...config(),accountTag:'a'.repeat(16)},counts={choice:0,draft:0,publish:0},receipts=[]
  const engine=createDailyDynamic({dataDir:dir,getConfig:()=>cfg,getPublicVideos:()=>[],getPublicSocial:()=>memory,
   chooseLife:async params=>{counts.choice++;if(phase==='choice'){cfg[field]=false;assert.equal(params.isCurrent(),false,'queued candidate is no longer authorized')}
     return {ok:true,style:'feeling',proof:{id:'selected'}}},verifyLife:()=>({ok:true}),recordLife:(_p,r)=>receipts.push(r.status),
   invokeModel:async()=>{counts.draft++;if(phase==='draft')cfg[field]=false;return JSON.stringify(reply)},publish:async()=>{counts.publish++;return {status:'api_accepted_unverified'}}})
  await engine.tick()
  assert.deepEqual(counts,{choice:1,draft:phase==='choice'?0:1,publish:0});assert.deepEqual(engine.list(),[])
  assert.equal(engine.status().lastAutomaticOutcome.code,'disabled');assert.equal(engine.status().autoAttemptsToday,1)
  assert.deepEqual(receipts,['not-sent'])
 }
})

test('real Life choice completed after dynamic is disabled is a blocked candidate, not voluntary silence',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dynamic-live-switch-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const cfg={...config(),accountTag:'a'.repeat(16)};let modelCalls=0,draftCalls=0;
 const life=createLifeWillingness({dataDir:dir,getAccountTag:()=>cfg.accountTag,getContext:()=>({}),invokeModel:async()=>{modelCalls++;cfg.dailyDynamicEnabled=false;return JSON.stringify({action:'act',candidateId:'write_dynamic',style:'feeling'})}})
 const engine=createDailyDynamic({dataDir:dir,getConfig:()=>cfg,getPublicVideos:()=>[],getPublicSocial:()=>memory,
   chooseLife:params=>life.decide({...params,scene:'dynamic'},{queueIfBusy:true}),invokeModel:async()=>{draftCalls++;return JSON.stringify(reply)},publish:async()=>assert.fail('no publish')})
 await engine.tick();assert.equal(modelCalls,1);assert.equal(draftCalls,0);assert.deepEqual(engine.list(),[])
 assert.equal(engine.status().lastAutomaticOutcome.code,'disabled');assert.equal(engine.status().autoAttemptsToday,1)
})
