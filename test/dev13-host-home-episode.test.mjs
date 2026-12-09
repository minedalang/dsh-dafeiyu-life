import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createLifeAgentEvents} from '../lib/life-agent-events.mjs'
import {createUniversalLifeEpisodes} from '../lib/life-universal-episodes.mjs'
import {createLifeCapabilities} from '../lib/life-capabilities.mjs'
import {openLifeHomeEpisode} from '../lib/life-home-feed-evidence.mjs'
import {createAutonomousPlanner,plannerActionMenu} from '../lib/autonomous-planner.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
import {buildLifeTimeline} from '../lib/life-timeline.mjs'
import {projectEpisodeVideoReport} from '../lib/video-round-funnel.mjs'
import {dayKey} from '../lib/state.mjs'
import {lifeSubagentHandoff} from '../lib/life-subagent-continuity.mjs'
import {continuationMenu} from '../lib/life-continuation.mjs'
import {createLifeEpisodeSessions} from '../lib/life-episode-session.mjs'
const T=new Date(2026,11,6,12).getTime(), BV='BV1abcde1234', OTHER='BV1abcde1235', READ='a'.repeat(24)
const cred={dedeuserid:'1234567',sessdata:'home-episode-fixture'}, scope=discussionAccountTag(cred)
const config=()=>({masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',homeRecommendationsEnabled:true,visionEnabled:true,
 autonomousPlannerDailyLimit:24,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,interactionRepliesEnabled:false,autoComment:false,autoVideoLike:false})
const candidates={ok:true,verified:true,videos:[{bvid:BV,title:'真实首页候选甲'},{bvid:OTHER,title:'真实首页候选乙'}]}
const validVisual={ok:true,action:'watch',bvid:BV,viewDepth:'standard',info:{bvid:BV,title:'真实视频',duration:120},
 visual:{ok:true,bvid:BV,status:'analyzed',times:[5,10],description:'实际观察到画面',sampling:{review_candidates_seconds:[5,10],sprite_bytes:4000}},
 videoEvidence:{bvid:BV,verifiedContent:true,sources:[{kind:'preview_frames',status:'sampled',timePointsMs:[5000,10000]},
 {kind:'preview_visual_analysis',status:'analyzed',timePointsMs:[5000,10000]}]},
 perceptionHandoff:{video:{source:'low-resolution-preview',frameCount:2,frameTimesMs:[5000,10000],modelDescription:'真实场景变化'}}}
const temp=async run=>{const dir=mkdtempSync(join(tmpdir(),'life-host-home-'));try{await run(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
function rig(dir,{choices=['inspect_exploration','observe_video','stop'],proof=candidates,changeDuringRead=false,visual=validVisual,selectionMode='ok',native=false,homeEnabled=true,primary='browse_home',searchChoice='search',capabilityUnavailable=false,now=()=>T,primaryChoice=null}={}){
 const cfg={...config(),homeRecommendationsEnabled:homeEnabled},calls=[],prompts=[];let current=true,modelCalls=0,accountGeneration=0
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now})
 const events=createLifeAgentEvents({stateDir:dir,getAccountTag:()=>scope,now})
 const episodes=createUniversalLifeEpisodes({stateDir:dir,getAccountTag:()=>scope,now})
 const capabilities=createLifeCapabilities([{id:'bilibili.video-explore',risk:'delegated-existing-permissions',description:'探索公开首页',available:()=>({ok:true}),execute:opts=>{
   assert.equal(opts.entryMode,'home')
   if(capabilityUnavailable)return {started:false,reason:'adapter-unavailable'}
   return openLifeHomeEpisode({readId:READ,isCurrent:()=>current,read:async()=>{calls.push('home');if(changeDuringRead)current=false;return proof},begin:(id,p)=>store.beginHomeDiscovery(id,p,scope)})
 }}])
 const planner=createAutonomousPlanner({dataDir:dir,now,getConfig:()=>cfg,getTodos:()=>[],getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>accountGeneration,
  getLifeEvents:()=>events.peek(),offerLifeWake:x=>events.offer(x),settleLifeEvents:(...a)=>events.settle(...a),getLifeEventStatus:()=>events.status(),recordVideoStart:()=>events.recordVideoStart(),recordLifeDecision:x=>events.recordDecision(x),
  hasNativeVideoExploration:()=>native,getLifeCapabilities:()=>capabilities.list(),getLifeCapabilityReadiness:()=>capabilities.inspect(),runLifeCapability:(...a)=>capabilities.run(...a),
  getLifeIntentions:()=>store.continuations({limit:20}),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),getLifeEpisodeSourceState:ref=>episodes.sourceState(ref),onEpisodeAction:p=>episodes.record(p),
  completeLifeExploration:(...a)=>store.completeExploration(...a),failLifeExploration:(...a)=>store.failExplorationRead(...a),pauseLifeExploration:(...a)=>store.pauseExploration(...a),abandonLifeExploration:(...a)=>store.abandonExploration(...a),
  inspectLifeCreatorSpace:(...a)=>store.inspectCreatorSpace(...a),executeCreatorSpace:async bvid=>{calls.push('creator');return {ok:true,bvid,creatorUid:'333',accountUid:cred.dedeuserid,videos:[{bvid:'BV1abcde1259',title:'新的公开作品'}]}},
  executeOpportunityRead:async bvid=>{calls.push('metadata');return {ok:true,bvid,title:'实际核验标题'}},canLifeObserveVideo:()=>true,
  recordLifeVideoSelection:async args=>{calls.push('selection');assert.equal(args.bvid,BV);assert.equal(args.title,'实际核验标题');assert.equal(args.scope,scope);assert.equal(args.isCurrent(),true);if(selectionMode==='revoked')accountGeneration++;if(selectionMode==='error')throw Error('ledger unavailable');return {ok:selectionMode==='ok'}},
  executeLifeVideoObservation:async args=>{calls.push('visual');assert.equal(args.bvid,BV);assert.equal(args.isCurrent(),true);return visual},
  recordLifeVideoVisual:(...a)=>store.recordVideoVisual(...a),hasVerifiedLifeVideoVisual:(...a)=>store.hasVerifiedVideoVisual(...a),
  canLifeSearchPublicTopic:()=>native,publicTopicAvailable:(...a)=>store.publicTopicAvailable(...a),beginLifePublicTopic:(...a)=>store.beginPublicTopicExploration(...a),
  executeLifePublicTopicSearch:async(topic,tag,generation,isCurrent)=>{assert.equal(tag,scope);assert.equal(isCurrent(),true);calls.push('search');return {ok:true,topic,videos:candidates.videos}},
  invokeModel:async prompt=>{prompts.push(prompt);const n=modelCalls++;if(n===0&&primaryChoice)return JSON.stringify(primaryChoice(store));if(n===0)return JSON.stringify(primary==='search_public_topic'?{action:primary}:{action:primary,reason:'想随便看看',...(primary==='use_capability'?{capability:'bilibili.video-explore'}:{})});
    if(primary==='search_public_topic'&&n===1)return JSON.stringify(searchChoice==='stop'?{action:'stop'}:{action:'search',topic:'天文科普'});
    const action=choices[n-(primary==='search_public_topic'?2:1)]||'stop',id=(primary==='browse_home'?store.continuations({limit:20}).find(x=>x.sourceId===READ):store.continuations()[0])?.id
    return JSON.stringify(action==='stop'?{action,stopReasonCode:'rest'}:{action,id,bvid:BV,...(action==='observe_video'?{viewDepth:'standard'}:{})})},
  executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 return {store,episodes,events,planner,calls,prompts,cfg,get modelCalls(){return modelCalls}}
}
test('host homepage candidate receipt is not a picked or visual receipt; exact replay and account scope are preserved',()=>temp(async dir=>{
 const r=rig(dir),s=r.store
 assert.equal(s.beginHomeDiscovery(READ,{...candidates,verified:false},scope).ok,false)
 assert.equal(s.beginHomeDiscovery(READ,candidates,'b'.repeat(16)).ok,false)
 assert.equal(s.beginHomeDiscovery(READ,candidates).ok,false)
 assert.equal(s.beginHomeDiscovery(READ,{...candidates,videos:[]},scope).ok,false)
 const opened=s.beginHomeDiscovery(READ,candidates,scope),row=s.continuations()[0]
 assert.equal(opened.receipt,'verified-home-candidates');assert.equal(row.selectedBvid,'');assert.deepEqual(row.visitedBvids,[])
 assert.equal(row.episodeSteps,1);assert.deepEqual(row.observedVideoBvids,[]);assert.equal(s.hasVerifiedVideoVisual(BV,scope),false)
 assert.equal(s.beginHomeDiscovery(READ,candidates,scope).created,false)
 assert.equal(continuationMenu(row,{at:T,writeActions:['comment_video']}).some(x=>x.action==='comment_video'),false)
}))
test('normal autonomous tick uses original Life decisions for home -> metadata -> visual -> voluntary stop',()=>temp(async dir=>{
 const r=rig(dir),result=await r.planner.tick()
 assert.equal(result.action,'browse_home');assert.equal(result.result,'verified-home-candidates')
 assert.deepEqual(r.calls,['home','metadata','selection','visual']);assert.equal(r.modelCalls,4)
 assert.equal(r.events.status().videoStartsToday,1);assert.equal(r.events.status().recentVideoRounds.length,0)
 assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),true)
 assert.equal(r.store.hasVerifiedVideoVisual(OTHER,scope),false)
 assert.ok(r.store.timelineEvidence({days:3}).some(x=>x.action==='observe-video'&&x.frameCount===2))
 const report=projectEpisodeVideoReport(r.store.timelineEvidence({days:3}),{day:dayKey(new Date(T)),now:T})
 assert.equal(report.state,'available');assert.equal(report.counts.homeSteps,1);assert.equal(report.counts.retainedCandidateVideos,2)
 assert.equal(report.counts.metadataVideos,1);assert.equal(report.counts.visualVideos,1);assert.equal(report.counts.discussionSteps,0)
 assert.doesNotMatch(JSON.stringify(report),/BV1abcde|真实核验标题|exitCode|pickedCount/)
 assert.equal(r.episodes.list({includeClosed:true})[0].history.some(x=>x.action==='browse_home'),true)
 assert.match(result.continuation.reason,/^fish-chose-rest/)
 assert.deepEqual(r.episodes.publicVideoState(BV)?.history.map(x=>x.action),['observe_video'])
 assert.equal(r.episodes.publicVideoState(OTHER),null)
 assert.deepEqual(lifeSubagentHandoff({agent:'comment',episodes:r.episodes,linkedPublicBvid:BV}).publicVideo?.history.map(x=>x.action),['observe_video'])
 assert.equal(lifeSubagentHandoff({agent:'dm',episodes:r.episodes,linkedPublicBvid:BV}).publicVideo,null)
}))
test('Life can stop after homepage discovery without selecting or observing any video',()=>temp(async dir=>{
 const r=rig(dir,{choices:['stop']}),result=await r.planner.tick()
 assert.equal(result.result,'verified-home-candidates');assert.deepEqual(r.calls,['home'])
 assert.equal(r.modelCalls,2);assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),false)
 assert.equal(r.store.intentions({includeClosed:true})[0].selectedBvid,'')
}))
test('successful empty home feed consumes original launch budget without inventing an episode or subprocess',()=>temp(async dir=>{
 const r=rig(dir,{proof:{ok:true,verified:true,videos:[]}}),result=await r.planner.tick()
 assert.equal(result.result,'verified-home-empty');assert.deepEqual(r.calls,['home']);assert.equal(r.modelCalls,1)
 assert.equal(r.events.status().videoStartsToday,1);assert.equal(r.events.status().recentVideoRounds.length,0)
 assert.equal(r.store.intentions({includeClosed:true}).length,0)
}))
test('failed feed and revoked scope create no episode, no visual request and no fake launch',()=>temp(async dir=>{
 for(const opts of [{proof:{ok:false,videos:candidates.videos}},{changeDuringRead:true}]){
  const d=mkdtempSync(join(dir,'scenario-')),r=rig(d,opts),result=await r.planner.tick()
  assert.equal(result.result,'capability-not-started');assert.deepEqual(r.calls,['home'])
  assert.equal(r.events.status().videoStartsToday,0);assert.equal(r.store.intentions({includeClosed:true}).length,0)
 }
}))
test('incomplete visual observation remains unverified without a same-round automatic retry',()=>temp(async dir=>{
 const r=rig(dir,{visual:{ok:true,bvid:BV,visual:{status:'model_unavailable'}}}),result=await r.planner.tick()
 assert.equal(result.result,'verified-home-candidates');assert.deepEqual(r.calls,['home','metadata','selection','visual'])
 assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),false)
 assert.equal(r.store.timelineEvidence({days:3}).some(x=>x.action==='observe-video'),false)
}))

test('homepage candidates and empty receipts remain discovery, not a watched-video timeline card',()=>{
 for(const result of ['verified-home-candidates','verified-home-empty']){
  const rows=buildLifeTimeline({now:T,lifeDecisions:[{at:T,mode:'active',action:'browse_home',result}]})
  assert.equal(rows.length,1);assert.match(rows[0].title,/逛了首页/);assert.equal(rows[0].bvid,undefined);assert.notEqual(rows[0].type,'video')
 }
})


test('manual native homepage uses the same candidate ledger and schedules continuation without forcing a model or a view',()=>temp(async dir=>{
 const r=rig(dir),result=await r.planner.startManualHome()
 assert.equal(result.started,true);assert.equal(result.homeStatus,'candidates');assert.equal(result.continuationQueued,true)
 assert.deepEqual(r.calls,['home']);assert.equal(r.modelCalls,0);assert.equal(r.events.status().videoStartsToday,1)
 assert.equal(r.store.continuations()[0].selectedBvid,'');assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),false)
 assert.equal(r.events.peek().some(e=>e.kind==='exploration-ready'),true)
}))
test('manual native home empty or revoked remains distinct from successful viewing',()=>temp(async dir=>{
 for(const opts of [{proof:{ok:true,verified:true,videos:[]}},{changeDuringRead:true}]){
  const d=mkdtempSync(join(dir,'manual-')),r=rig(d,opts),result=await r.planner.startManualHome()
  assert.equal(result.started,!opts.changeDuringRead);assert.equal(r.store.intentions({includeClosed:true}).length,0);assert.equal(r.modelCalls,0)
  assert.equal(r.events.status().videoStartsToday,opts.changeDuringRead?0:1)
 }
}))


test('metadata alone does not create an original selection ledger entry',()=>temp(async dir=>{
 const r=rig(dir,{choices:['inspect_exploration','stop']});await r.planner.tick()
 assert.deepEqual(r.calls,['home','metadata']);assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),false)
}))
test('local selection ledger failure does not turn an authorized public observation into a refusal',()=>temp(async dir=>{
 const r=rig(dir,{selectionMode:'error'});await r.planner.tick()
 assert.deepEqual(r.calls,['home','metadata','selection','visual']);assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),true)
}))
test('selection callback account generation change prevents old-scope visual read',()=>temp(async dir=>{
 const r=rig(dir,{selectionMode:'revoked'});await r.planner.tick()
 assert.deepEqual(r.calls,['home','metadata','selection']);assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),false)
}))


test('native capability menu preserves direct home and public search; no legacy delegation',()=>{
 const args={videoEligible:true,homeEnabled:true,publicSearchAvailable:true,lifeEvents:[{id:'wake',kind:'quiet-window'}],lifeSkills:[{id:'bilibili.video-explore'}]};
 const native=plannerActionMenu({...args,nativeVideoExploration:true});
 assert.equal(native.some(x=>x.action==='use_capability'),false);assert.ok(native.some(x=>x.action==='browse_home'));assert.ok(native.some(x=>x.action==='search_public_topic'));
 assert.ok(plannerActionMenu(args).some(x=>x.action==='use_capability'));
})
test('manual mixed native exploration can choose public search when home is disabled and continue observing',()=>temp(async dir=>{
 const r=rig(dir,{native:true,homeEnabled:false,primary:'search_public_topic'});const result=await r.planner.startManualVideo();
 assert.equal(result.started,true,JSON.stringify(result));assert.equal(result.result,'verified-search-results');
 assert.deepEqual(r.calls,['search','metadata','selection','visual']);assert.equal(r.events.status().videoStartsToday,1);assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),true);
}))
test('manual mixed native search can voluntarily stop without searching or consuming video start',()=>temp(async dir=>{
 const r=rig(dir,{native:true,homeEnabled:false,primary:'search_public_topic',searchChoice:'stop'});const result=await r.planner.startManualVideo();
 assert.equal(result.started,false);assert.equal(result.result,'public-search-voluntary-stop');assert.deepEqual(r.calls,[]);assert.equal(r.events.status().videoStartsToday,0);
}))
test('native stale generic delegation does not launch legacy video',()=>temp(async dir=>{
 const r=rig(dir,{native:true,primary:'use_capability'});const result=await r.planner.tick();
 assert.equal(result.result,'invalid-decision');assert.deepEqual(r.calls,[]);assert.equal(r.events.status().videoStartsToday,0);
 assert.doesNotMatch(r.prompts[0],/use_capability 仅当/);assert.doesNotMatch(r.prompts[0],/delegated-existing-permissions 是原专业 Agent/);
}))


test('a new home episode remains executable even while three older eligible episodes fill the decision menu',()=>temp(async dir=>{
 const r=rig(dir,{native:true})
 for(let i=0;i<3;i++){
  const bvid='BV1abcde125'+i,source=String(i+1).repeat(24)
  const seed=r.store.beginHomeDiscovery(source,{ok:true,verified:true,videos:[{bvid,title:'Earlier candidate '+i}]},scope)
  assert.equal(seed.ok,true)
  assert.equal(r.store.completeExploration(seed.id,bvid,{ok:true,bvid,title:'Earlier candidate '+i},scope).ok,true)
  for(const [step,action] of ['browse_home','inspect_exploration'].entries())
   assert.equal(r.episodes.record({accountTag:scope,sourceRef:'intention:'+seed.id,receiptId:'fixture-prior-'+i+'-'+step,action,kind:'exploration',outcome:'verified',owner:'life',channel:'planner'}).ok,true)
 }
 const result=await r.planner.tick()
 assert.equal(result.action,'browse_home')
 assert.deepEqual(r.calls,['home','metadata','selection','visual'])
 assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),true)
 assert.match(result.continuation.reason,/^fish-chose-rest/)
}))

 test('host adapter disappearance during selected home execution preserves the true diagnostic and records no launch',()=>temp(async dir=>{
 const r=rig(dir,{native:true,capabilityUnavailable:true}),result=await r.planner.tick()
 assert.equal(result.result,'capability-not-started');assert.equal(result.diagnosticCode,'adapter-unavailable')
 assert.deepEqual(r.calls,[]);assert.equal(r.events.status().videoStartsToday,0);assert.equal(r.store.intentions({includeClosed:true}).length,0)
 const manual=await r.planner.startManualHome();assert.equal(manual.started,false);assert.equal(manual.reason,'adapter-unavailable')
 assert.equal(r.events.status().videoStartsToday,0)
}))

// Seed through the real opportunity ledger, without fabricated private memories
// or a model that forcibly continues. The final top-level choice is explicit.
function boundarySeed(store){
 const videos=[0,1,2,3,4].map(i=>({bvid:'BV1abcde126'+i,title:'公开候选 '+i}))
 const {id}=store.beginHomeDiscovery(READ,{ok:true,verified:true,videos},scope)
 for(const v of videos.slice(0,3))assert.equal(store.completeExploration(id,v.bvid,{ok:true,...v},scope).ok,true)
 assert.equal(store.continuations()[0].episodeSteps,4)
 return {id,videos}
}
for(const action of ['inspect_exploration','inspect_creator_space'])test('top-level '+action+' at the boundary preserves actual read and chapter context without an extra model call',()=>temp(async dir=>{
 let seed
 const r=rig(dir,{native:true,primaryChoice:()=>({action,id:seed.id,...(action==='inspect_exploration'?{bvid:seed.videos[3].bvid}:{}),reason:'继续了解公开主题'})})
 seed=boundarySeed(r.store)
 const sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now:()=>T})
 assert.equal(sessions.append({episodeId:seed.id,type:'decision',action:'inspect_exploration',reason:'先前的公开探索兴趣'}).ok,true)
 const result=await r.planner.tick(),rows=r.store.intentions({includeClosed:true,limit:20}),parent=rows.find(x=>x.id===seed.id),child=rows.find(x=>x.id===parent.carryForwardId)
 assert.equal(result.action,action,JSON.stringify(result));assert.equal(result.result,action==='inspect_exploration'?'verified-metadata':'verified-creator-videos')
 assert.equal(result.continuation.episodeCompleted,true);assert.equal(r.modelCalls,1);assert.equal(parent.receipt,'episode-step-limit');assert.ok(child)
 assert.equal(r.calls.length,1);assert.ok(!r.store.continuations().some(x=>x.id===child.id));assert.equal(sessions.context({episodeId:seed.id}).events.length,0)
 const context=sessions.context({episodeId:child.id});assert.equal(context.events[0].reason,'先前的公开探索兴趣');assert.equal(context.events.at(-1).action,action);assert.equal(context.events.at(-1).outcome,'verified')
 assert.equal(context.events.at(-1).evidence.verified,true);assert.equal(r.store.hasVerifiedVideoVisual(seed.videos[3].bvid,scope),false)
}))

test('canonical child selected after restart recovers existing bounded parent context before the continuation model call',()=>temp(async dir=>{
 let time=T,childId
 const now=()=>time,r=rig(dir,{native:true,now,primaryChoice:()=>({action:'resume_episode',id:childId,reason:'想接着了解'}),choices:['stop']})
 const {id,videos}=boundarySeed(r.store),sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now})
 assert.equal(sessions.append({episodeId:id,type:'decision',action:'inspect_exploration',reason:'前段保留的探索意愿'}).ok,true)
 // A completed canonical write, but no session transfer: interrupted process.
 assert.equal(r.store.completeExploration(id,videos[3].bvid,{ok:true,...videos[3]},scope).ok,true)
 childId=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.id===id).carryForwardId;assert.ok(childId)
 const prior=sessions.context({episodeId:id});time+=20*60_000+1
 const resumed=rig(dir,{native:true,now,primaryChoice:()=>({action:'resume_episode',id:childId,reason:'想接着了解'}),choices:['stop']})
 const result=await resumed.planner.tick();assert.equal(result.action,'resume_episode',JSON.stringify(result));assert.equal(resumed.modelCalls,2);assert.deepEqual(resumed.calls,[])
 assert.match(resumed.prompts[1],/前段保留的探索意愿/)
 assert.equal(sessions.context({episodeId:id}).events.length,0)
 assert.deepEqual(sessions.context({episodeId:childId}).events[0],prior.events[0]);assert.match(result.continuation.reason,/fish-chose/)
}))


test('the next native Life decision receives canonical read and visual feedback without fabricated subprocess completion',()=>temp(async dir=>{
 let time=T;const now=()=>time,r=rig(dir,{native:true,now})
 await r.planner.tick();assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),true)
 time+=30*60_000
 const next=rig(dir,{native:true,now,primaryChoice:()=>({action:'skip'})}),result=await next.planner.tick()
 assert.equal(result.result,'voluntary-rest');assert.equal(next.modelCalls,1);assert.deepEqual(next.calls,[])
 assert.match(next.prompts[0],/"recentVideoRoundFeedback":\[\]/)
 assert.match(next.prompts[0],/"recentVideoEpisodeFeedback":\[\{"ageMinutes":30,"homeDiscoverySteps":1,"legacyHomeSelectionSteps":0,"unknownHomeSteps":0,"publicSearchSteps":0,"metadataSteps":1,"creatorSteps":0,"discussionSteps":0,"visualObservationSteps":1,"proof":"canonical-episode-steps-not-tool-totals-or-full-viewing"/)
 assert.doesNotMatch(next.prompts[0],/"action":"review_video_feedback"/)
 assert.equal(next.events.status().recentVideoRounds.length,0)
}))

// At full capacity the chapter transaction must not evict its own parent.
test('full ledger preserves the completed parent receipt and transfers context into its optional chapter',()=>temp(async dir=>{
 let seed,time=T;const now=()=>time
 const r=rig(dir,{native:true,now,primaryChoice:()=>({action:'inspect_exploration',id:seed.id,bvid:seed.videos[3].bvid,reason:'继续了解公开主题'})})
 seed=boundarySeed(r.store)
 const sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now})
 assert.equal(sessions.append({episodeId:seed.id,type:'decision',action:'inspect_exploration',reason:'原探索兴趣仍然保留'}).ok,true)
 // Fill the existing 20-row ledger with real public receipts and voluntary stops.
 for(let i=1;i<20;i++){
  const extra=r.store.beginHomeDiscovery(i.toString(16).padStart(24,'0'),candidates,scope)
  assert.equal(extra.ok,true);assert.equal(r.store.abandonExploration(extra.id,'暂时休息',scope).ok,true)
 }
 assert.equal(r.store.intentions({includeClosed:true,limit:20}).length,20)
 const result=await r.planner.tick();assert.equal(result.result,'verified-metadata',JSON.stringify(result))
 const rows=r.store.intentions({includeClosed:true,limit:20}),parent=rows.find(x=>x.id===seed.id)
 assert.equal(rows.length,20);assert.equal(parent?.receipt,'episode-step-limit')
 const child=rows.find(x=>x.id===parent.carryForwardId);assert.equal(child?.sourceId,parent.id)
 assert.equal(parent.episodeHistory.at(-1).bvid,seed.videos[3].bvid)
 assert.equal(r.modelCalls,1);assert.deepEqual(r.calls,['metadata'])
 assert.equal(sessions.context({episodeId:seed.id}).events.length,0)
 assert.equal(sessions.context({episodeId:child.id}).events[0].reason,'原探索兴趣仍然保留')
 // New chapter remains optional; a later model choice can still resume it.
 time+=20*60_000+1
 const resumed=rig(dir,{native:true,now,primaryChoice:()=>({action:'resume_episode',id:child.id,reason:'接着了解'}),choices:['stop']})
 assert.equal((await resumed.planner.tick()).action,'resume_episode');assert.deepEqual(resumed.calls,[])
 assert.match(resumed.prompts[1],/原探索兴趣仍然保留/)
}))

 test('top-level author read at the boundary carries only the current author portfolio',()=>temp(async dir=>{
 let seed;const r=rig(dir,{native:true,primaryChoice:()=>({action:'inspect_creator_space',id:seed.id,reason:'继续了解第二位作者'})})
 seed=r.store.beginHomeDiscovery(READ,candidates,scope)
 assert.equal(r.store.completeExploration(seed.id,BV,{ok:true,bvid:BV,title:'第一位作者视频'},scope).ok,true)
 assert.equal(r.store.inspectCreatorSpace(seed.id,{ok:true,bvid:BV,creatorUid:'222',accountUid:cred.dedeuserid,videos:[{bvid:'BV1abcde1258',title:'第一位作者作品'}]},scope).ok,true)
 assert.equal(r.store.completeExploration(seed.id,OTHER,{ok:true,bvid:OTHER,title:'第二位作者视频'},scope).ok,true)
 const result=await r.planner.tick();assert.equal(result.result,'verified-creator-videos');assert.equal(r.modelCalls,1)
 const parent=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.id===seed.id)
 const sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now:()=>T})
 assert.ok(parent.carryForwardId)
 const evidence=sessions.context({episodeId:parent.carryForwardId}).events.at(-1).evidence
 assert.deepEqual(evidence.videos.map(x=>x.bvid),['BV1abcde1259'])
 assert.equal(evidence.bvid,OTHER)
 }))

// Root plus three later execution segments, through the actual ledger and
// Planner boundary/recovery path. Both candidate pools retain their old caps.
test('multi-chapter exploration crosses the five-read window without replaying an earlier BV',()=>temp(async dir=>{
 let time=T;const now=()=>time,base=rig(dir,{native:true,now})
 const videos=Array.from({length:10},(_,i)=>({bvid:'BV1abcde127'+i,title:'独立公开资料 '+i}))
 const s=base.store,rows=()=>s.intentions({includeClosed:true,limit:20})
 const read=(id,i)=>s.completeExploration(id,videos[i].bvid,{ok:true,...videos[i]},scope)
 const start=s.beginHomeDiscovery(READ,{ok:true,verified:true,videos:videos.slice(0,5)},scope)
 assert.equal(start.ok,true);const root=start.id
 const sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now})
 assert.equal(sessions.append({episodeId:root,type:'decision',action:'inspect_exploration',reason:'继续同一公开兴趣'}).ok,true)
 assert.equal(read(root,0).ok,true)
 assert.equal(s.inspectCreatorSpace(root,{ok:true,bvid:videos[0].bvid,creatorUid:'333',accountUid:cred.dedeuserid,videos:videos.slice(5)},scope).ok,true)
 assert.equal(read(root,1).ok,true);assert.equal(read(root,2).receipt,'episode-step-limit')
 const first=rows().find(x=>x.id===rows().find(x=>x.id===root).carryForwardId)
 assert.equal(first.chapterDepth,1);assert.equal(first.episodeSteps,1)
 assert.equal(first.goal,rows().find(x=>x.id===root).goal)
 assert.equal(read(first.id,3).ok,false,'metadata write must respect the existing cooldown')
 time+=20*60_000+1
 // Recover after the previous process stopped before moving its context.
 const resumed=rig(dir,{native:true,now,primaryChoice:()=>({action:'inspect_exploration',id:first.id,bvid:videos[3].bvid,reason:'继续同一兴趣'}),choices:['stop']})
 assert.equal((await resumed.planner.tick()).result,'verified-metadata')
 assert.ok(sessions.context({episodeId:first.id}).events.some(x=>x.reason==='继续同一公开兴趣'))
 // A model stop is a rest, not a forced new chapter. Let the original pause expire.
 time+=6*60*60_000+1
 assert.equal(read(first.id,4).ok,true);assert.equal(read(first.id,5).ok,true)
 const boundary=rig(dir,{native:true,now,primaryChoice:()=>({action:'inspect_exploration',id:first.id,bvid:videos[6].bvid,reason:'读新的候选'})})
 const result=await boundary.planner.tick();assert.equal(result.result,'verified-metadata');assert.equal(result.continuation.episodeCompleted,true)
 assert.equal(boundary.modelCalls,1);assert.deepEqual(boundary.calls,['metadata'])
 const second=rows().find(x=>x.id===rows().find(x=>x.id===first.id).carryForwardId)
 assert.ok(second,'depth 1 must be able to offer another optional chapter')
 assert.equal(second.chapterDepth,2);assert.equal(second.sourceId,first.id)
 assert.equal(second.expiresAt,first.expiresAt);assert.equal(second.episodeSteps,1)
 assert.deepEqual(second.visitedBvids,videos.slice(0,7).map(x=>x.bvid))
 assert.equal(sessions.context({episodeId:first.id}).events.length,0)
 assert.ok(sessions.context({episodeId:second.id}).events.some(x=>x.reason==='继续同一公开兴趣'))
 assert.ok(!s.continuations().some(x=>x.id===second.id))
 time+=20*60_000+1
 const live=s.continuations().find(x=>x.id===second.id)
 assert.deepEqual(continuationMenu(live,{at:time}).find(x=>x.action==='inspect_exploration').videos.map(x=>x.bvid),videos.slice(7).map(x=>x.bvid))
 assert.equal(read(second.id,0).ok,false,'first read must not reappear after six later reads')
 assert.equal(s.completeExploration(second.id,videos[7].bvid,{ok:true,...videos[7]},'b'.repeat(16)).ok,false)
 assert.equal(read(second.id,7).ok,true);assert.equal(read(second.id,8).ok,true);assert.equal(read(second.id,9).ok,true)
 assert.equal(s.inspectVideoDiscussion(second.id,{ok:true,verified:true,bvid:videos[9].bvid,count:1},scope).receipt,'episode-step-limit')
 const third=rows().find(x=>x.id===rows().find(x=>x.id===second.id).carryForwardId)
 assert.ok(third);assert.equal(third.chapterDepth,3);assert.equal(third.expiresAt,first.expiresAt)
 assert.deepEqual(third.visitedBvids,videos.map(x=>x.bvid));assert.deepEqual(third.discussionReadBvids,[videos[9].bvid])
 assert.equal(s.inspectVideoDiscussion(second.id,{ok:true,verified:true,bvid:videos[9].bvid,count:1},scope).ok,false)
 assert.equal(rows().filter(x=>x.sourceId===second.id).length,1)
 time+=20*60_000+1
 const menu=continuationMenu(s.continuations().find(x=>x.id===third.id),{at:time})
 assert.ok(!menu.some(x=>x.action==='inspect_exploration'||x.action==='inspect_video_discussion'))
 assert.equal(s.abandonExploration(third.id,'现在不想继续',scope).ok,true)
 assert.ok(!s.continuations().some(x=>x.id===third.id));assert.equal(rows().find(x=>x.id===third.id).carryForwardId,undefined)
}))

test('a later five-step segment without new final evidence does not offer another chapter or extend expiry',()=>temp(async dir=>{
 let time=T;const now=()=>time,{store:s}=rig(dir,{native:true,now})
 const videos=Array.from({length:5},(_,i)=>({bvid:'BV1abcde128'+i,title:'公开作品 '+i}))
 const root=s.beginHomeDiscovery(READ,{ok:true,verified:true,videos},scope).id
 for(const v of videos.slice(0,4))assert.equal(s.completeExploration(root,v.bvid,{ok:true,...v},scope).ok,true)
 const rows=()=>s.intentions({includeClosed:true,limit:20}),parent=rows().find(x=>x.id===root),child=rows().find(x=>x.id===parent.carryForwardId)
 assert.ok(child);assert.ok(child.expiresAt<=parent.expiresAt)
 time+=20*60_000+1
 const v=videos[4];assert.equal(s.completeExploration(child.id,v.bvid,{ok:true,...v},scope).ok,true)
 assert.equal(s.inspectCreatorSpace(child.id,{ok:true,bvid:v.bvid,creatorUid:'333',accountUid:cred.dedeuserid,videos:[{bvid:'BV1abcde1289',title:'真实作者作品'}]},scope).ok,true)
 assert.equal(s.recordVideoVisual(child.id,{ok:true,bvid:v.bvid,depth:'standard',source:'decoded-public-video',frameCount:2},scope).ok,true)
 const empty=s.inspectVideoDiscussion(child.id,{ok:true,verified:true,bvid:v.bvid,count:0},scope)
 assert.equal(empty.receipt,'episode-step-limit');assert.equal(rows().find(x=>x.id===child.id).carryForwardId,undefined)
 assert.equal(rows().length,2);assert.equal(s.continuations().length,0)
 time=child.expiresAt+1;assert.equal(s.continuations().length,0)
}))

// General manual wake is a consideration opportunity, not a separate capability.
test('ordinary manual consideration can resume a real episode, observe and then voluntarily stop',()=>temp(async dir=>{
 let id
 const r=rig(dir,{native:true,primaryChoice:()=>({action:'resume_episode',id}),choices:['observe_video','stop']})
 id=r.store.beginHomeDiscovery(READ,candidates,scope).id
 assert.equal(r.store.completeExploration(id,BV,{ok:true,bvid:BV,title:'实际核验标题'},scope).ok,true)
 const result=await r.planner.tick({force:true})
 assert.equal(result.action,'resume_episode',JSON.stringify(result));assert.equal(result.result,'episode-continued');assert.deepEqual(r.calls,['selection','visual']);assert.equal(r.modelCalls,3)
 assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),true);assert.match(result.continuation.reason,/fish-chose-rest/)
 assert.equal(r.events.status().videoStartsToday,0,'continuing an existing episode is not another homepage launch')
}))
test('manual and automatic normal consideration offer the same actions; genuine rest never launches anything',()=>temp(async dir=>{
 const menus=[]
 for(const force of [false,true]){
  const sub=mkdtempSync(join(dir,'same-menu-')),r=rig(sub,{native:true,primary:'skip'})
  r.store.beginHomeDiscovery(READ,candidates,scope)
  const result=await r.planner.tick({force});assert.equal(result.result,'voluntary-rest');assert.equal(r.modelCalls,1);assert.deepEqual(r.calls,[])
  const menu=JSON.parse(r.prompts[0].split('【本轮真正允许的动作和精确目标（这些只是候选，执行仍要后端重新核验）】\n')[1].split('\n')[0]);menus.push(menu.map(x=>x.action))
  for(const a of ['skip','resume_episode','browse_home','search_public_topic'])assert.ok(menus.at(-1).includes(a),a)
  assert.doesNotMatch(r.prompts[0],/若没有适合的动作，就返回|没心情可以 skip/)
 }
 assert.deepEqual(menus[0],menus[1])
}))
test('manual consideration respects pause, zero model quota and scoped TODO entry',()=>temp(async dir=>{
 for(const kind of ['paused','quota','todo']){
  const r=rig(mkdtempSync(join(dir,kind+'-')),{native:true,primary:'skip'})
  r.store.beginHomeDiscovery(READ,candidates,scope)
  if(kind==='paused')r.cfg.autonomousPlannerEnabled=false
  if(kind==='quota')r.cfg.autonomousPlannerDailyLimit=0
  const result=await r.planner.tick({force:true,...(kind==='todo'?{todosOnly:true}:{})})
  if(kind==='todo')assert.ok(!r.prompts[0]?.includes('"action":"resume_episode"')&&!r.prompts[0]?.includes('"action":"search_public_topic"'))
  else assert.equal(result.skipped,kind==='paused'?'life-paused':'quota')
  assert.deepEqual(r.calls,[]);assert.equal(r.modelCalls,0)
 }
}))

 test('ordinary home decision prompt offers minimal action-only JSON and no irrelevant outbound schema',()=>temp(async dir=>{
 const r=rig(dir,{native:true,primaryChoice:()=>({action:'browse_home'}),choices:['stop']});const result=await r.planner.tick();
 assert.equal(result.result,'verified-home-candidates');assert.deepEqual(r.calls,['home']);
 const p=r.prompts[0];assert.match(p,/浏览首页只需 \{"action":"browse_home"\}/);assert.doesNotMatch(p,/点赞或评论动态必须填 reason|选择主人探索回聊目标时须填 text|execute_read 读取 watch_video 时可选 viewDepth/);
}))

 test('native manual video uses current home entry and continuation, or voluntarily rests without reading',()=>temp(async dir=>{
 const a=rig(mkdtempSync(join(dir,'home-')),{native:true,primary:'browse_home',choices:['inspect_exploration','observe_video','stop']});
 const started=await a.planner.startManualVideo();assert.equal(started.started,true);assert.equal(started.result,'verified-home-candidates');assert.deepEqual(a.calls,['home','metadata','selection','visual']);assert.equal(a.events.status().videoStartsToday,1);
 const b=rig(mkdtempSync(join(dir,'rest-')),{native:true,primary:'skip'});const rested=await b.planner.startManualVideo();assert.equal(rested.started,false);assert.equal(rested.result,'voluntary-rest');assert.deepEqual(b.calls,[]);assert.equal(b.modelCalls,1);assert.equal(b.events.status().videoStartsToday,0)
}))

// Reproduce the exported 14:40 failure followed by a successful multi-call round.
// The old error remains in history, never in the new round's status or HTTP result.
test('a previous invalid decision cannot overwrite a successful native manual video round through child quota reservations',()=>temp(async dir=>{
 let time=T;const now=()=>time
 const old=rig(dir,{native:true,now,primary:'unknown-fixture-action'})
 const failed=await old.planner.tick({force:true});assert.equal(failed.result,'invalid-decision');assert.equal(failed.diagnosticCode,'model-action-unknown');assert.match(old.planner.status().lastError,/model-action-unknown/)
 time+=1000
 const fresh=rig(dir,{native:true,now,primary:'browse_home',choices:['inspect_exploration','observe_video','stop']})
 fresh.cfg.autonomousPlannerMinutes=10
 const result=await fresh.planner.startManualVideo()
 assert.equal(result.started,true);assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.error,'');assert.equal(result.result,'verified-home-candidates')
 assert.deepEqual(fresh.calls,['home','metadata','selection','visual']);assert.equal(fresh.modelCalls,4)
 const status=fresh.planner.status();assert.equal(status.lastError,'');assert.equal(status.lifeRuns,5);assert.equal(status.runs,5);assert.equal(status.lastAt,time)
 assert.equal(status.nextDecisionAt,time+10*60_000);assert.ok(status.recent.some(row=>row.result==='invalid-decision'))
 const before=await fresh.planner.tick();assert.equal(before.skipped,'cooldown');assert.equal(fresh.modelCalls,4)
}))
