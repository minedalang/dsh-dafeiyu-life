import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {lifeSettingsV2,planLifeSettingsV2} from '../lib/life-settings-control.mjs'
import {createLifeAgentEvents,lifeEventDebugRef} from '../lib/life-agent-events.mjs'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
const TAG_A='a'.repeat(16),TAG_B='b'.repeat(16),AT=Date.parse('2026-11-06T12:00:00.000Z')
const withDir=async fn=>{const dir=mkdtempSync(join(tmpdir(),'dsh-life-a-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
const settings=(config,pace,confirm=false)=>planLifeSettingsV2(config,{schemaVersion:2,
  revision:lifeSettingsV2(config).revision,mode:'active',pace,paceSelected:['quiet','natural','lively'].includes(pace),previewOnly:!confirm,
  ...(confirm?{confirm:'APPLY_LIFE_SETTINGS_V2'}:{})})

test('new pace values are explicit and saved legacy presets are never silently migrated',()=>{
  const config={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,
    autonomousPlannerMinutes:30,autonomousPlannerDailyLimit:20,autonomousPlannerStartHour:9,autonomousPlannerEndHour:23,peakValley:false}
  assert.equal(lifeSettingsV2(config).pace,'legacy-lively')
  assert.deepEqual(settings(config,'legacy-lively',true).patch,{})
  assert.deepEqual(settings(config,'lively',false).patch,{autonomousPlannerMinutes:10,autonomousPlannerDailyLimit:720,autonomousSocialAttentionDailyLimit:240,videoAgentMinIntervalMinutes:15,videoAgentReadTargetPerRound:8,videoAgentPickTargetPerRound:5})
  assert.deepEqual(settings(config,'natural').patch,{autonomousPlannerMinutes:15,autonomousPlannerDailyLimit:480,autonomousSocialAttentionDailyLimit:150,videoAgentMinIntervalMinutes:20,videoAgentReadTargetPerRound:5,videoAgentPickTargetPerRound:5})
  assert.deepEqual(settings(config,'quiet').patch,{autonomousPlannerDailyLimit:240,autonomousSocialAttentionDailyLimit:60,videoAgentMinIntervalMinutes:30,videoAgentReadTargetPerRound:3,videoAgentPickTargetPerRound:3})
  assert.throws(()=>settings(config,'legacy-quiet'),/只允许保留/)
  assert.equal(config.autonomousPlannerDailyLimit,20)
})
test('saved 2.8.2 presets remain unchanged until the user selects a new plan',()=>{
 for(const [minutes,dailyLimit,oldName,newName,newValues] of [
  [80,50,'legacy-282-quiet','quiet',[30,240]],
  [30,100,'legacy-282-natural','natural',[15,480]],
  [10,200,'legacy-282-lively','lively',[10,720]]]){
  const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,
   autonomousPlannerMinutes:minutes,autonomousPlannerDailyLimit:dailyLimit,peakValley:false}
  assert.equal(lifeSettingsV2(cfg).pace,oldName)
  assert.deepEqual(settings(cfg,oldName,false).patch,{})
  assert.equal(settings(cfg,newName,false).patch.autonomousPlannerDailyLimit,newValues[1])
  assert.equal(cfg.autonomousPlannerDailyLimit,dailyLimit)
 }
})
function make(dir,{lifeLimit=1,mode='active',result=null,tag=TAG_A,video=false}={}){
  let current=AT,scope=tag,modelCalls=0,videoCalls=0
  const events=createLifeAgentEvents({stateDir:dir,now:()=>current,getAccountTag:()=>scope})
  const cfg={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:mode,
    autonomousPlannerMinutes:120,autonomousPlannerDailyLimit:lifeLimit,
    autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,autonomousSocialAttentionDailyLimit:24}
  const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>cfg,getTodos:()=>[],
    getLifeAccountTag:()=>scope,getLifeEvents:()=>events.peek(4),getLifeEventStatus:()=>events.status(),
    getLifeCapabilities:()=>video?[{id:'bilibili.video-explore'}]:[],
    runLifeCapability:()=>{videoCalls++;return {started:true}},recordVideoStart:()=>{videoCalls++;return {ok:true}},
    offerLifeWake:e=>events.offer(e),settleLifeEvents:(ids,reason)=>events.settle(ids,reason),
    recordLifeDecision:e=>events.recordDecision(e),now:()=>current,
    invokeModel:async prompt=>{modelCalls++;const options=JSON.parse(prompt.split('\n').find(line=>line.startsWith('{')&&line.includes('"lifeCapabilityOpportunities"'))).lifeCapabilityOpportunities
      assert.equal(options.capabilities.length,0,'social fast lane cannot offer a video launch')
      if(result)return result
      return JSON.stringify({action:'consider_social',id:options.events.find(x=>x.kind==='dm-received'||x.kind==='comment-received')?.id})},
    executeRead:async()=>({ok:true}),updateTodo:async()=>{},reflect:async()=>({ok:true})})
  return {events,planner,cfg,get modelCalls(){return modelCalls},get videoCalls(){return videoCalls},setScope:x=>scope=x,advance:ms=>{current+=ms}}
}
test('verified DM bypasses ordinary cooldown and exhausted LIFE quota, but uses social-only budget',()=>withDir(async dir=>{
  const r=make(dir,{lifeLimit:1,video:true})
  assert.equal((await r.planner.tick({socialWake:true})).skipped,'social-no-pending')
  // The original persisted global ledger has no category fields.
  writeFileSync(join(dir,'autonomous-planner.json'),JSON.stringify({version:1,day:'2026-11-06',runs:1,
    lastAt:AT,recent:[],lastError:'',lastResult:''}))
  r.events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'sensitive-uid:sensitive-private-id'})
  const outcome=await r.planner.tick()
  assert.equal(outcome.result,'social-signal-considered')
  assert.equal(r.modelCalls,1)
  assert.equal(r.videoCalls,0)
  const status=r.planner.status()
  assert.equal(status.lifeRuns,1)
  assert.equal(status.socialRuns,1)
  assert.equal(status.runs,2)
  assert.equal(status.dailyGlobalLimit,25) // only optional planner + read-only social attention
  assert.equal(r.events.status().pendingSocial,0)
  const raw=readFileSync(join(dir,'autonomous-planner.json'),'utf8')
  assert.doesNotMatch(raw,/sensitive-uid|sensitive-private-id/)
}))
test('social quota exhaustion does not starve the ordinary Life poll',()=>withDir(async dir=>{
  const r=make(dir,{lifeLimit:1})
  r.events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'incoming-a'})
  writeFileSync(join(dir,'autonomous-planner.json'),JSON.stringify({version:1,day:'2026-11-06',
    runs:24,lifeRuns:0,socialRuns:24,lastAt:0,recent:[],lastError:'',lastResult:''}))
  assert.equal((await r.planner.tick({socialWake:true})).skipped,'social-quota')
  assert.equal(r.modelCalls,0)
  const ordinary=await r.planner.tick()
  assert.equal(ordinary.result,'social-signal-considered')
  assert.equal(r.modelCalls,1)
  assert.deepEqual([r.planner.status().lifeRuns,r.planner.status().socialRuns,r.planner.status().runs],[1,24,25])
}))
test('a fast social tick never authorizes video or platform send, even if model requests it',()=>withDir(async dir=>{
  const r=make(dir,{result:'{"action":"use_capability","capability":"bilibili.video-explore"}',video:true})
  r.events.offer({kind:'comment-received',platform:'bilibili',sourceKey:'comment-a'})
  const outcome=await r.planner.tick({socialWake:true})
  assert.equal(outcome.result,'invalid-decision')
  assert.equal(r.videoCalls,0)
  assert.equal(r.planner.status().socialRuns,1)
}))
test('disabled Life mode and unknown account do not fast-wake on social input',()=>withDir(async dir=>{
  const r=make(dir,{mode:'off'})
  r.events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'a'})
  assert.equal((await r.planner.tick({socialWake:true})).skipped,'social-no-pending')
  assert.equal(r.modelCalls,0)
  r.cfg.lifeAgentMode='active';r.setScope(TAG_B)
  assert.equal((await r.planner.tick({socialWake:true})).skipped,'social-no-pending')
  assert.equal(r.modelCalls,0)
}))
test('anon event references correlate the trace and timeline, but reveal no external message identity',()=>withDir(async dir=>{
  const r=make(dir)
  const offered=r.events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'123456789:secret-id'})
  const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>TAG_A,now:()=>AT})
  const ref=lifeEventDebugRef(offered.id)
  assert.match(ref,/^[a-f0-9]{16}$/)
  const entry=trace.begin({trigger:'social',mode:'active'})
  entry.step('candidate-scan',{eventRefs:[ref,'secret-id'],social:1})
  entry.finish({state:'finished'})
  assert.deepEqual(trace.get(entry.id).run.steps[0].eventRefs,[ref])
  assert.equal(r.events.status().recent[0].ref,ref)
  await r.planner.tick({socialWake:true})
  assert.deepEqual(r.events.status().timeline[0].eventRefs,[ref])
  const ledger=readFileSync(join(dir,'life-agent-events',TAG_A+'.json'),'utf8')
  assert.doesNotMatch(ledger,/123456789|secret-id/)
}))

test('a due ordinary Life turn keeps its own clock even with pending social reminders',()=>withDir(async dir=>{
  const r=make(dir,{lifeLimit:2,result:'{"action":"skip"}'})
  r.events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'pending-a'})
  assert.equal((await r.planner.tick()).result,'voluntary-rest')
  assert.equal(r.planner.status().lifeRuns,1)
  assert.equal(r.planner.status().socialRuns,0)
  r.events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'pending-b'})
  await r.planner.tick({socialWake:true})
  assert.equal(r.planner.status().lifeRuns,1)
  assert.equal(r.planner.status().socialRuns,1)
  r.advance(120*60_000)
  r.events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'pending-c'})
  await r.planner.tick()
  assert.equal(r.planner.status().lifeRuns,2)
  assert.equal(r.planner.status().socialRuns,1)
}))

test('explicit Life setting raises existing 24 cap without refunding existing reservations or changing ordinary cadence',()=>withDir(async dir=>{
 const r=make(dir,{lifeLimit:1})
 r.cfg.autonomousSocialAttentionDailyLimit=24
 r.events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'incoming-a'})
 writeFileSync(join(dir,'autonomous-planner.json'),JSON.stringify({version:1,day:'2026-11-06',runs:25,lifeRuns:1,socialRuns:24,lastAt:AT,recent:[]}))
 assert.equal((await r.planner.tick({socialWake:true})).skipped,'social-quota')
 assert.equal(r.modelCalls,0)
 const patch=planLifeSettingsV2(r.cfg,{schemaVersion:2,revision:lifeSettingsV2(r.cfg).revision,mode:'active',pace:'custom',advanced:{minutes:120,dailyLimit:1,startHour:0,endHour:24},socialAttentionDailyLimit:1200,confirm:'APPLY_LIFE_SETTINGS_V2'}).patch
 Object.assign(r.cfg,patch)
 assert.equal(r.planner.status().socialDailyLimit,1200)
 assert.equal(r.planner.status().dailyGlobalLimit,1201)
 assert.equal((await r.planner.tick({socialWake:true})).result,'social-signal-considered')
 assert.deepEqual([r.planner.status().lifeRuns,r.planner.status().socialRuns,r.planner.status().runs],[1,25,26])
 assert.equal(r.planner.status().lastAt,AT)
 assert.equal(r.modelCalls,1);assert.equal(r.videoCalls,0)
 r.cfg.autonomousSocialAttentionDailyLimit=Number.MAX_SAFE_INTEGER
 assert.equal(r.planner.status().dailyGlobalLimit,Number.MAX_SAFE_INTEGER)
 r.cfg.autonomousSocialAttentionDailyLimit=0
 r.events.offer({kind:'comment-received',platform:'bilibili',sourceKey:'incoming-b'})
 assert.equal((await r.planner.tick({socialWake:true})).skipped,'social-quota')
 assert.equal(r.modelCalls,1)
}))

test('ordinary model ledger allows the 300th decision and blocks the 301st, not the 289th',()=>withDir(async dir=>{
 const at=new Date(2026,11,23,12).getTime()
 const cfg={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerMinutes:5,
  autonomousPlannerDailyLimit:300,autonomousSocialAttentionDailyLimit:0,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 writeFileSync(join(dir,'autonomous-planner.json'),JSON.stringify({version:1,day:'2026-12-23',runs:299,lifeRuns:299,socialRuns:0,lastAt:0,recent:[]}))
 let calls=0
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>cfg,getTodos:()=>[],getLifeEvents:()=>[],
  getLifeAccountTag:()=>TAG_A,getOwnerChatReadiness:()=>({eligible:true,mainAvailable:true,idleEligible:true,idleSourceKey:TAG_A+':idle:2026-12-23'}),now:()=>at,invokeModel:async()=>{calls++;return '{"action":"skip"}'},
  executeRead:async()=>({ok:true}),updateTodo:async()=>{},reflect:async()=>({ok:true})})
 assert.equal(planner.status().dailyGlobalLimit,300)
 const first=await planner.tick({force:true})
 assert.equal(calls,1,JSON.stringify(first));assert.equal(planner.status().lifeRuns,300)
 assert.equal((await planner.tick({force:true})).skipped,'quota');assert.equal(calls,1)
}))


test('manual social reset permits the original scheduler to reserve again without clearing ordinary or actual call history',()=>withDir(async dir=>{
 const r=make(dir,{lifeLimit:1})
 const day=r.planner.status().day
 writeFileSync(join(dir,'autonomous-planner.json'),JSON.stringify({version:1,willingnessBillingVersion:2,day,
   lifeRuns:1,socialRuns:24,runs:25,willingnessRuns:2,lastAt:AT,recent:[]}))
 r.events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'reset-budget-dm'})
 assert.equal((await r.planner.tick({socialWake:true})).skipped,'social-quota')
 assert.equal(r.modelCalls,0)
 const result=r.planner.resetDailyBudget({route:'social',day,used:24,confirm:true})
 assert.equal(result.ok,true)
 assert.equal(r.modelCalls,0)
 assert.equal((await r.planner.tick({socialWake:true})).result,'social-signal-considered')
 assert.equal(r.modelCalls,1)
 assert.deepEqual([r.planner.status().lifeRuns,r.planner.status().socialRuns,r.planner.status().runs,r.planner.status().willingnessRuns],[1,1,2,2])
 assert.equal(r.planner.status().lastAt,AT)
 assert.equal(r.planner.resetDailyBudget({route:'social',day,used:24,confirm:true}).reason,'budget-reset-stale')
}))
