import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {attachVideoObservationReceipt,verifyEpisodeVideoVisual} from '../lib/life-episode-video-visual.mjs'
import {createLifeAgentEvents,publicVisualExperienceCueSource,publicVisualExperienceCueId} from '../lib/life-agent-events.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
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
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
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
function rig(dir,{choices=['inspect_exploration','observe_video','stop'],proof=candidates,changeDuringRead=false,visual=validVisual,selectionMode='ok',native=false,homeEnabled=true,primary='browse_home',searchChoice='search',capabilityUnavailable=false,now=()=>T,primaryChoice=null,encounter=null,searchMemory={},onSearchPrompt=null,onContinuationPrompt=null}={}){
 const cfg={...config(),homeRecommendationsEnabled:homeEnabled,agentFollowEnabled:Boolean(encounter)},calls=[],prompts=[];let current=true,modelCalls=0,accountGeneration=0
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
  ...searchMemory,getLifeIntentions:()=>store.continuations({limit:20}),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),getLifeEpisodeSourceState:ref=>episodes.sourceState(ref),onEpisodeAction:p=>episodes.record(p),
  completeLifeExploration:(...a)=>store.completeExploration(...a),failLifeExploration:(...a)=>store.failExplorationRead(...a),pauseLifeExploration:(...a)=>store.pauseExploration(...a),abandonLifeExploration:(...a)=>store.abandonExploration(...a),
  inspectLifeCreatorSpace:(...a)=>store.inspectCreatorSpace(...a),executeCreatorSpace:async bvid=>{calls.push('creator');return {ok:true,bvid,creatorUid:'333',accountUid:cred.dedeuserid,videos:[{bvid:'BV1abcde1259',title:'新的公开作品'}]}},
  executeOpportunityRead:async bvid=>{calls.push('metadata');return {ok:true,bvid,title:'实际核验标题'}},canLifeObserveVideo:()=>true,
  recordLifeVideoSelection:async args=>{calls.push('selection');assert.equal(args.bvid,BV);assert.equal(args.title,'实际核验标题');assert.equal(args.scope,scope);assert.equal(args.isCurrent(),true);if(selectionMode==='revoked')accountGeneration++;if(selectionMode==='error')throw Error('ledger unavailable');return {ok:selectionMode==='ok',...(encounter?{creatorEncounter:encounter}:{})}},
  getLifeWriteEvidence:async bvid=>({ok:true,bvid,title:'实际核验标题'}),
  executeLifeVideoObservation:async args=>{calls.push('visual');assert.equal(args.bvid,BV);assert.equal(args.isCurrent(),true);return typeof visual==='function'?visual():visual},
  recordLifeVideoVisual:(...a)=>store.recordVideoVisual(...a),hasVerifiedLifeVideoVisual:(...a)=>store.hasVerifiedVideoVisual(...a),
  canLifeSearchPublicTopic:()=>native,publicTopicAvailable:(...a)=>store.publicTopicAvailable(...a),beginLifePublicTopic:(...a)=>store.beginPublicTopicExploration(...a),
  executeLifePublicTopicSearch:async(topic,tag,generation,isCurrent)=>{assert.equal(tag,scope);assert.equal(isCurrent(),true);calls.push('search');return {ok:true,topic,videos:candidates.videos}},
  invokeModel:async prompt=>{prompts.push(prompt);const n=modelCalls++;if(n===0&&primaryChoice)return JSON.stringify(primaryChoice(store));if(n===0)return JSON.stringify(primary==='search_public_topic'?{action:primary}:{action:primary,reason:'想随便看看',...(primary==='use_capability'?{capability:'bilibili.video-explore'}:{})});
    if(prompt.includes('【Life 公开主题独立上下文】'))return JSON.stringify(onSearchPrompt?onSearchPrompt(prompt):searchChoice==='stop'?{action:'stop'}:{action:'search',topic:'天文科普'});
    const action=choices[n-(primary==='search_public_topic'?2:1)]||'stop',id=(primary==='browse_home'?store.continuations({limit:20}).find(x=>x.sourceId===READ):store.continuations()[0])?.id
    const override=onContinuationPrompt?.(prompt,action,id,()=>{accountGeneration++});if(override)return JSON.stringify(override)
    return JSON.stringify(action==='stop'?{action,stopReasonCode:'rest'}:action==='search_public_topic'?{action,id}:action==='talk_to_owner'?{action,id,reason:'想讨论刚才的想法'}:{action,id,bvid:BV,...(action==='observe_video'?{viewDepth:'standard'}:{})})},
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
for(const action of ['inspect_exploration','inspect_creator_space'])test('top-level '+action+' past the former boundary preserves actual read and same context',()=>temp(async dir=>{
 let seed
 const r=rig(dir,{native:true,choices:['stop'],primaryChoice:()=>({action,id:seed.id,...(action==='inspect_exploration'?{bvid:seed.videos[3].bvid}:{}),reason:'继续了解公开主题'})})
 seed=boundarySeed(r.store)
 const sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now:()=>T})
 assert.equal(sessions.append({episodeId:seed.id,type:'decision',action:'inspect_exploration',reason:'先前的公开探索兴趣'}).ok,true)
 const result=await r.planner.tick(),rows=r.store.intentions({includeClosed:true,limit:20}),parent=rows.find(x=>x.id===seed.id),child=rows.find(x=>x.id===parent.carryForwardId)
 assert.equal(result.action,action,JSON.stringify(result));assert.equal(result.result,action==='inspect_exploration'?'verified-metadata':'verified-creator-videos')
 assert.equal(result.continuation.reason,'fish-chose-rest');assert.equal(r.modelCalls,2);assert.equal(parent.episodeSteps,5);assert.equal(parent.receipt,'fish-chose-rest');assert.equal(child,undefined)
 assert.equal(r.calls.length,1);assert.ok(!r.store.continuations().some(x=>x.id===seed.id))
 const context=sessions.context({episodeId:seed.id});assert.equal(context.events[0].reason,'先前的公开探索兴趣');const receipt=context.events.find(x=>x.type==='result'&&x.action===action);assert.equal(receipt.outcome,'verified');assert.equal(receipt.evidence.verified,true);assert.equal(r.store.hasVerifiedVideoVisual(seed.videos[3].bvid,scope),false)
}))

test('canonical child selected after restart recovers existing bounded parent context before the continuation model call',()=>temp(async dir=>{
 let time=T,childId
 const now=()=>time,r=rig(dir,{native:true,now,primaryChoice:()=>({action:'resume_episode',id:childId,reason:'想接着了解'}),choices:['stop']})
 const {id,videos}=boundarySeed(r.store),sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now})
 assert.equal(sessions.append({episodeId:id,type:'decision',action:'inspect_exploration',reason:'前段保留的探索意愿'}).ok,true)
 // A completed canonical write, but no session transfer: interrupted process.
 assert.equal(r.store.completeExploration(id,videos[3].bvid,{ok:true,...videos[3]},scope).ok,true)
 const file=join(dir,'life-opportunities',scope+'.json'),data=JSON.parse(readFileSync(file,'utf8')),parent=data.intentions.find(x=>x.id===id)
 childId='f'.repeat(24);const child={...parent,id:childId,source:'episode-carryover',sourceId:id,status:'ready',episodeStatus:'active',episodeSteps:1,episodeMaxSteps:5,receipt:'chapter-offered-not-executed',nextAt:T+20*60_000,chapterDepth:1,episodeHistory:[{action:'episode-chapter',at:T}]}
 Object.assign(parent,{status:'completed',episodeStatus:'completed',receipt:'episode-step-limit',carryForwardId:childId,episodeMaxSteps:5});data.intentions.push(child);writeFileSync(file,JSON.stringify(data)+'\n')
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
test('full ledger preserves the same live intention and context across restart',()=>temp(async dir=>{
 let seed,time=T;const now=()=>time
 const r=rig(dir,{native:true,now,choices:['stop'],primaryChoice:()=>({action:'inspect_exploration',id:seed.id,bvid:seed.videos[3].bvid,reason:'继续了解公开主题'})})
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
 assert.equal(rows.length,20);assert.equal(parent?.receipt,'fish-chose-rest');assert.equal(parent.episodeSteps,5)
 assert.ok(!rows.some(x=>x.source==='episode-carryover'));assert.equal(parent.episodeHistory.at(-1).bvid,seed.videos[3].bvid)
 assert.equal(r.modelCalls,2);assert.deepEqual(r.calls,['metadata'])
 assert.equal(sessions.context({episodeId:seed.id}).events[0].reason,'原探索兴趣仍然保留')
 time=parent.nextAt+1
 const resumed=rig(dir,{native:true,now,primaryChoice:()=>({action:'resume_episode',id:seed.id}),choices:['stop']})
 assert.equal((await resumed.planner.tick()).action,'resume_episode');assert.deepEqual(resumed.calls,[])
 assert.match(resumed.prompts[1],/原探索兴趣仍然保留/)
}))

 test('top-level author read at the boundary carries only the current author portfolio',()=>temp(async dir=>{
 let seed;const r=rig(dir,{native:true,choices:['stop'],primaryChoice:()=>({action:'inspect_creator_space',id:seed.id,reason:'继续了解第二位作者'})})
 seed=r.store.beginHomeDiscovery(READ,candidates,scope)
 assert.equal(r.store.completeExploration(seed.id,BV,{ok:true,bvid:BV,title:'第一位作者视频'},scope).ok,true)
 assert.equal(r.store.inspectCreatorSpace(seed.id,{ok:true,bvid:BV,creatorUid:'222',accountUid:cred.dedeuserid,videos:[{bvid:'BV1abcde1258',title:'第一位作者作品'}]},scope).ok,true)
 assert.equal(r.store.completeExploration(seed.id,OTHER,{ok:true,bvid:OTHER,title:'第二位作者视频'},scope).ok,true)
 const result=await r.planner.tick();assert.equal(result.result,'verified-creator-videos');assert.equal(r.modelCalls,2)
 const parent=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.id===seed.id)
 const sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now:()=>T})
 assert.equal(parent.carryForwardId,undefined)
 const evidence=sessions.context({episodeId:seed.id}).events.find(x=>x.type==='result'&&x.action==='inspect_creator_space').evidence
 assert.deepEqual(evidence.videos.map(x=>x.bvid),['BV1abcde1259'])
 assert.equal(evidence.bvid,OTHER)
 }))

// Root plus three later execution segments, through the actual ledger and
// Planner boundary/recovery path. Both candidate pools retain their old caps.
test('one exploration crosses the five-read window and restart without replaying an earlier BV',()=>temp(async dir=>{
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
 for(let i=1;i<6;i++)assert.equal(read(root,i).ok,true)
 const expiry=rows().find(x=>x.id===root).expiresAt
 const restarted=rig(dir,{native:true,now}),fresh=restarted.store
 assert.equal(fresh.completeExploration(root,videos[0].bvid,{ok:true,...videos[0]},scope).ok,false)
 assert.equal(fresh.completeExploration(root,videos[6].bvid,{ok:true,...videos[6]},'b'.repeat(16)).ok,false)
 for(let i=6;i<10;i++)assert.equal(fresh.completeExploration(root,videos[i].bvid,{ok:true,...videos[i]},scope).ok,true)
 assert.equal(fresh.inspectVideoDiscussion(root,{ok:true,verified:true,bvid:videos[9].bvid,count:1},scope).ok,true)
 const live=fresh.continuations().find(x=>x.id===root);assert.equal(live.episodeSteps,13);assert.equal(live.expiresAt,expiry)
 assert.deepEqual(live.visitedBvids,videos.map(x=>x.bvid));assert.deepEqual(live.discussionReadBvids,[videos[9].bvid])
 assert.ok(!continuationMenu(live,{at:time}).some(x=>x.action==='inspect_exploration'||x.action==='inspect_video_discussion'))
 assert.ok(sessions.context({episodeId:root}).events.some(x=>x.reason==='继续同一公开兴趣'))
 assert.equal(fresh.abandonExploration(root,'现在不想继续',scope).ok,true);assert.equal(fresh.continuations().length,0);assert.equal(rows().length,1)
}))

test('empty discussion does not generate a chapter or extend expiry',()=>temp(async dir=>{
 let time=T;const now=()=>time,{store:s}=rig(dir,{native:true,now})
 const videos=Array.from({length:5},(_,i)=>({bvid:'BV1abcde128'+i,title:'公开作品 '+i}))
 const root=s.beginHomeDiscovery(READ,{ok:true,verified:true,videos},scope).id
 for(const v of videos.slice(0,4))assert.equal(s.completeExploration(root,v.bvid,{ok:true,...v},scope).ok,true)
 const rows=()=>s.intentions({includeClosed:true,limit:20}),expiry=rows().find(x=>x.id===root).expiresAt
 const v=videos[4];assert.equal(s.completeExploration(root,v.bvid,{ok:true,...v},scope).ok,true)
 assert.equal(s.inspectCreatorSpace(root,{ok:true,bvid:v.bvid,creatorUid:'333',accountUid:cred.dedeuserid,videos:[{bvid:'BV1abcde1289',title:'真实作者作品'}]},scope).ok,true)
 assert.equal(s.recordVideoVisual(root,{ok:true,bvid:v.bvid,depth:'standard',source:'decoded-public-video',frameCount:2},scope).ok,true)
 assert.equal(s.inspectVideoDiscussion(root,{ok:true,verified:true,bvid:v.bvid,count:0},scope).ok,true)
 assert.equal(rows().length,1);assert.equal(rows()[0].expiresAt,expiry);assert.ok(s.continuations().some(x=>x.id===root))
 time=expiry+1;assert.equal(s.continuations().length,0)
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


test('same Episode receives verified creator encounter facts after actual selection, with no added model vote',()=>temp(async dir=>{
 const encounter={bvid:BV,verifiedEncounters:{videos:2,days:2},followOpportunity:true,followCurrent:'not-following'}
 const r=rig(dir,{encounter});await r.planner.tick()
 assert.deepEqual(r.calls,['home','metadata','selection','visual'])
 assert.equal(r.modelCalls,4)
 assert.ok(r.prompts.slice(0,3).every(p=>!p.includes('本次入选时核验的创作者相遇')))
 assert.match(r.prompts[3],/本次入选时核验的创作者相遇/)
 assert.match(r.prompts[3],/"videos":2,"days":2/)
}))


for(const scenario of ['branch','forget-during-topic','unrelated-same-bv','voluntary-stop'])test('dev4 verified observation to independent public topic: '+scenario,()=>temp(async dir=>{
 let clock=T
 const cfg={mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>clock})
 try{
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>clock,getEpisodeCandidates:o=>gateway.semanticCandidates(o),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o)})
  const note='画面里展示了软件界面和正在编写的代码',oldNote='画面里展示了海边的鸟类和飞行姿态'
  const record=(key,scene)=>{assert.equal(gateway.recordEvents([{kind:'watch',key,bvid:BV,title:'PRIVATE_RAW_TITLE',at:clock-1000,accountTag:scope,experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[scene]}}]).added,1);return gateway.recentVisualExperienceContext({accountTag:scope,includeMemoryId:true})[0].memoryId}
  if(scenario==='unrelated-same-bv')record('video-explore:older',oldNote)
  const r=rig(dir,{native:true,choices:['inspect_exploration','observe_video','search_public_topic','stop'],searchMemory:{getLifeVoice:()=> 'PRIVATE_OUTER_VOICE',getRecentLifeVideoMemory:o=>retriever.contextualVisualRecall(o),validateLifeVideoMemory:o=>retriever.validateContextualVisualRecall(o)},
   visual:()=>{const result=structuredClone(validVisual);result.perceptionHandoff.video.modelDescription=note;const id=scenario==='unrelated-same-bv'?'e-'+'f'.repeat(18):record('video-explore:fresh',note);return attachVideoObservationReceipt(result,{observationId:'a'.repeat(32),bvid:BV,accountTag:scope,visual:result.visual,proof:verifyEpisodeVideoVisual({result,bvid:BV,depth:'standard'}),memoryWrite:{status:'recorded',memoryId:id}})},
   onSearchPrompt:p=>{assert.doesNotMatch(p,/PRIVATE_|BV1abcde|e-[a-f0-9]{18}/);if(scenario==='unrelated-same-bv'){assert.doesNotMatch(p,/publicObservations|海边的鸟类/)}else{assert.ok(p.includes(note));assert.match(p,/publicObservations/)}if(scenario==='forget-during-topic')clock+=30*86400000;return scenario==='voluntary-stop'?{action:'stop'}:{action:'search',topic:'软件界面设计'}}})
  const result=await r.planner.tick()
  const rows=r.store.intentions({includeClosed:true,limit:20}),original=rows.find(x=>x.sourceId===READ),branch=rows.find(x=>x.source==='self-public-search')
  assert.ok(original);assert.equal(original.episodeSteps,3);assert.equal(original.observedVideoBvids.includes(BV),true)
  if(['branch','unrelated-same-bv'].includes(scenario)){
   assert.equal(result.continuation.reason,'branched-to-public-topic');assert.equal(r.calls.filter(x=>x==='search').length,1);assert.ok(branch);assert.notEqual(branch.id,original.id);assert.equal(branch.topic,'软件界面设计');assert.equal(branch.episodeSteps,1);assert.notEqual(original.status,'completed');assert.notEqual(original.status,'abandoned')
   assert.equal(r.episodes.sourceState('intention:'+original.id).history.some(x=>x.action==='search_public_topic'),false);assert.equal(r.episodes.sourceState('intention:'+branch.id).lastAction,'search_public_topic');assert.equal(r.events.status().timeline[0].continuationResultCode,'branched-to-public-topic')
  }else{assert.equal(r.calls.includes('search'),false);assert.equal(branch,undefined)}
 }finally{gateway.close()}
}))


test('dev4 primary public topic reuses live public notes but not raw title or outer voice',()=>temp(async dir=>{
 const cfg={mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>T})
 try{
  const note='画面里展示了木工工具和木材加工过程'
  gateway.recordEvents([{kind:'watch',key:'video-explore:wood',bvid:BV,title:'PRIVATE_RAW_TITLE',at:T-1000,accountTag:scope,experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[note]}}])
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>T,getEpisodeCandidates:o=>gateway.semanticCandidates(o),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o)})
  const r=rig(dir,{native:true,primary:'search_public_topic',choices:['stop'],searchMemory:{getLifeVoice:()=> 'PRIVATE_OUTER_VOICE',getRecentLifeVideoMemory:o=>retriever.contextualVisualRecall(o),validateLifeVideoMemory:o=>retriever.validateContextualVisualRecall(o)},onSearchPrompt:p=>{assert.ok(p.includes(note));assert.doesNotMatch(p,/PRIVATE_|BV1abcde|e-[a-f0-9]{18}/);return {action:'search',topic:'木工榫卯结构'}}})
  const result=await r.planner.tick();assert.equal(result.result,'verified-search-results');assert.equal(r.store.intentions({includeClosed:true})[0].topic,'木工榫卯结构');assert.equal(r.modelCalls,3)
 }finally{gateway.close()}
}))

for(const scenario of ['queued','unknown','stop','disabled','cooldown','forgotten-during-choice','generation-changed','revoked-during-choice','forgotten-before-host','same-bv-wrong-id','invalid-extra-field'])test('dev4 current Episode can independently choose exact owner contact: '+scenario,()=>temp(async dir=>{
 let clock=T,r,sourceId='',handoffs=0,choicePrompt='',preBranchExploration=[]
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15,ownerSpontaneousChatEnabled:scenario!=='disabled',mainSessionId:'main'}
 const messages=[],agent={id:'main',followup:async m=>{messages.push(m);if(scenario==='unknown')throw Error('simulated uncertain transport')}}
 const bridge=createMainSessionBridge({dataDir:dir,agents:{get:id=>id==='main'?agent:null,list:()=>[agent]},getConfig:()=>cfg,getAccountTag:()=>scope,now:()=>T,getWatched:()=>[],getComments:()=>({rows:[]}),logger:{warn(){}}})
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>clock,onPublicVisualExperiencesAdded:rows=>{for(const row of rows)r?.events.offer(publicVisualExperienceCueSource(row.memoryId))}})
 try{
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>clock,getEpisodeCandidates:o=>gateway.semanticCandidates(o),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o)})
  const note='画面里展示了木材加工工具和制作过程',oldNote='画面里展示了海边的鸟类和飞行姿态'
  const record=(key,scene)=>{assert.equal(gateway.recordEvents([{kind:'watch',key,bvid:BV,title:'真实公开标题',at:clock-1000,accountTag:scope,visualObservationState:'fresh',experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[scene]}}]).added,1);return gateway.recentVisualExperienceContext({accountTag:scope,includeMemoryId:true})[0].memoryId}
  if(scenario==='same-bv-wrong-id')record('video-explore:older',oldNote)
  if(scenario==='cooldown'){const key=scope+':'+'f'.repeat(24);assert.equal(bridge.reserveOwnerContact({sourceKey:key,channel:'main'}).ok,true);assert.equal(bridge.settleOwnerContact({sourceKey:key,status:'queued'}).ok,true)}
  const src=readFileSync(new URL('../index.js',import.meta.url),'utf8'),begin=src.indexOf('    runOwnerChat:async('),end=src.indexOf('    // The planner can prioritize',begin)
  const host=()=>new Function('cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','lifeAgentEvents','return ({'+src.slice(begin,end)+'}).runOwnerChat')(cfg,()=>{},()=>false,()=>scope,{generation:()=>1},bridge,r.events)
  r=rig(dir,{native:true,choices:['inspect_exploration','observe_video','talk_to_owner'],searchMemory:{getRecentLifeVideoMemory:o=>retriever.contextualVisualRecall(o),validateLifeVideoMemory:o=>retriever.validateContextualVisualRecall(o),getOwnerChatReadiness:()=>{const idle=bridge.idleContactCandidate(scope);return {...idle,mainAvailable:idle.eligible,idleEligible:idle.eligible}},runOwnerChat:async input=>{handoffs++;assert.equal(input.id,sourceId);assert.equal(input.ownerLifeContext.exactObservation,true);assert.equal(input.ownerLifeContext.visualExperiences.length,1);assert.ok(input.ownerLifeContext.visualExperiences[0].untrustedSceneNotes.includes(note));if(scenario==='forgotten-before-host')clock+=30*86400000;return host()(input)}},
   visual:()=>{const result=structuredClone(validVisual);result.perceptionHandoff.video.modelDescription=note;const id=scenario==='same-bv-wrong-id'?'e-'+'f'.repeat(18):record('video-explore:fresh',note);sourceId=publicVisualExperienceCueId(id);return attachVideoObservationReceipt(result,{observationId:'a'.repeat(32),bvid:BV,accountTag:scope,visual:result.visual,proof:verifyEpisodeVideoVisual({result,bvid:BV,depth:'standard'}),memoryWrite:{status:'recorded',memoryId:id}})},
   onContinuationPrompt:(prompt,action,id,revokeGeneration)=>{if(action!=='talk_to_owner')return;choicePrompt=prompt;preBranchExploration=r.events.peek().filter(e=>e.kind==='exploration-ready').map(e=>e.id);const offered=!['disabled','cooldown','same-bv-wrong-id'].includes(scenario);assert.equal(prompt.includes('【本次精确公开观察交流背景】'),offered);if(offered){assert.ok(prompt.includes(note));assert.ok(prompt.includes(sourceId))}assert.ok(!prompt.includes(oldNote));if(!offered||scenario==='stop')return {action:'stop',stopReasonCode:'rest'};if(scenario==='forgotten-during-choice')clock+=30*86400000;if(scenario==='generation-changed')revokeGeneration();if(scenario==='revoked-during-choice')cfg.ownerSpontaneousChatEnabled=false;if(scenario==='invalid-extra-field')return {action,id,text:'不允许模型直接发送正文'};return {action,id,reason:'想讨论刚才的想法'}}})
  const result=await r.planner.tick(),original=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.sourceId===READ)
  assert.ok(original);assert.equal(original.episodeSteps,3);assert.notEqual(original.status,'completed');assert.notEqual(original.status,'abandoned');assert.deepEqual(r.calls,['home','metadata','selection','visual']);assert.equal(r.modelCalls,4);assert.ok(choicePrompt);assert.equal(choicePrompt.includes('【本次精确公开观察交流背景】'),!['disabled','cooldown','same-bv-wrong-id'].includes(scenario));assert.ok(!choicePrompt.includes(oldNote))
  if(['queued','unknown'].includes(scenario)){
   assert.equal(handoffs,1);assert.equal(messages.length,1);assert.ok(messages[0].content[0].text.includes(note));assert.match(messages[0].content[0].text,/本次交流所对应的精确公开抽样观察/);assert.equal(result.continuation.reason,'owner-contact-branch-'+scenario);assert.equal(r.events.status().timeline[0].continuationResultCode,result.continuation.reason);assert.equal(r.events.status().timeline[0].continuationState,scenario==='queued'?'continued':'blocked');const diary=buildLifeTimeline({now:T,lifeDecisions:r.events.status().timeline});assert.ok(diary.some(x=>x.detail.includes(scenario==='queued'?'未确认送达':'受理结果未知')));assert.equal(r.events.peek().some(e=>e.id===sourceId),false);assert.equal(bridge.status().ownerChat.attempts[0].status,scenario);assert.deepEqual(r.events.peek().filter(e=>e.kind==='exploration-ready').map(e=>e.id),preBranchExploration)
  }else{assert.equal(messages.length,0);assert.equal(handoffs,scenario==='forgotten-before-host'?1:0);if(['cooldown','stop','revoked-during-choice'].includes(scenario))assert.ok(r.events.peek().some(e=>e.id===sourceId))}
 }finally{gateway.close()}
}))

for(const mode of ['selected','skip','invalid','stale','dynamic-only'])test('普通 Life 同次公开动态选择：'+mode,()=>temp(async dir=>{
 const {createDailyDynamic}=await import('../lib/daily-dynamic.mjs')
 const {createLifeWillingness}=await import('../lib/life-willingness.mjs')
 const gateway=createLifeMemoryGateway({dataDir:dir,getConfig:()=>({mainSessionMemoryHalfLifeDays:15}),getAccountTag:()=>scope,now:()=>T})
 try{
  gateway.recordEvents([{kind:'watch',key:'dynamic-exact',bvid:BV,title:'真实公开经历',note:'真实温暖的观察感受',at:T,accountTag:scope}])
  const exact=gateway.publicVideoEvidence()[0];assert.ok(exact?.id)
  const life=createLifeWillingness({dataDir:dir,getAccountTag:()=>scope,getContext:()=>({}),invokeModel:async()=>assert.fail('no independent willingness')})
  let drafts=0,prompt='',epoch=0
  const d=createDailyDynamic({dataDir:dir,now:()=>T,getAccountEpoch:()=>epoch,getConfig:()=>({accountTag:scope,masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDraftOnly:true,dailyDynamicDailyLimit:1}),
   plannerIntegrated:true,adoptPlannerDraft:p=>life.adoptOwnerDraftDecision(p),getPublicVideos:(ids,options)=>gateway.publicVideoEvidence(40,{ids,...options}),getPublicSocial:ids=>gateway.publicSocialEvidence(24,{ids}),chooseLife:async()=>assert.fail('no legacy willingness'),
   invokeModel:async p=>{drafts++;prompt=p;return JSON.stringify({should_post:true,text:'今天想到那个温暖的小画面，心里忽然变得软乎乎的，真想把这份温柔留久一点。',source_bvids:[BV],source_memory_ids:[],evidence_claims:[{type:'selected_video',bvid:BV}]})},publish:async()=>assert.fail('offline no publish')})
  const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
  const r=rig(dir,{native:mode!=='dynamic-only',homeEnabled:mode!=='dynamic-only',searchMemory:{getDynamicExpression:options=>d.preparePlannerExpression(options),beginDecisionTrace:opts=>trace.begin(opts)},primaryChoice:()=>{if(mode==='stale')epoch++;return mode==='skip'?{action:'skip'}:{action:'write_dynamic',sourceIds:[mode==='invalid'?'invented':exact.id],style:'feeling'}}})
  const result=await r.planner.tick()
  assert.match(r.prompts[0],/真实温暖的观察感受/);assert.match(r.prompts[0],/write_dynamic/);assert.equal(r.modelCalls,1)
  const steps=trace.get(result.traceId).run.steps
  assert.equal(steps.find(x=>x.type==='candidate-scan').dynamic,1)
  assert.ok(steps.some(x=>x.type==='candidate-detail'&&x.kind==='dynamic-expression'&&x.origin==='life'&&x.code==='prepared'&&x.candidateCount===1))
  assert.ok(steps.find(x=>x.type==='model-input').menuActions.includes('write_dynamic'))
  if(mode==='skip'){assert.equal(steps.find(x=>x.type==='model-choice').action,'skip');assert.equal(d.status().lastAutomaticCheck.code,'prepared');assert.equal(d.status().lastAutomaticOutcome,null)}
  assert.doesNotMatch(JSON.stringify(steps),/真实温暖的观察感受|BV1abcde1234/)
  if(mode==='selected'||mode==='dynamic-only'){assert.equal(result.result,'dynamic-draft-created',JSON.stringify(result));assert.equal(drafts,1);assert.match(prompt,/真实温暖的观察感受/);assert.equal(d.list()[0].sourceProof.videos[0].episodeId,exact.id);assert.equal(d.status().autoAttemptsToday,1)}
  else {assert.equal(drafts,0);assert.deepEqual(d.list(),[]);assert.equal(d.status().autoAttemptsToday,0)}
 }finally{gateway.close()}
}))

for(const mode of ['disabled','no-public-events','source-read-unavailable'])test('动态未进入普通 Life 菜单仍有同次诊断：'+mode,()=>temp(async dir=>{
 const {createDailyDynamic}=await import('../lib/daily-dynamic.mjs')
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const d=createDailyDynamic({dataDir:dir,now:()=>T,getConfig:()=>({accountTag:scope,masterEnabled:true,dailyDynamicEnabled:mode!=='disabled',dailyDynamicDailyLimit:1}),plannerIntegrated:true,adoptPlannerDraft:()=>assert.fail('no choice'),
  getPublicVideos:()=>{if(mode==='source-read-unavailable')throw Error('private source error');return []},invokeModel:async()=>assert.fail('no draft'),publish:async()=>assert.fail('no publish')})
 const r=rig(dir,{native:true,primaryChoice:()=>({action:'skip'}),searchMemory:{getDynamicExpression:o=>d.preparePlannerExpression(o),beginDecisionTrace:o=>trace.begin(o)}})
 const result=await r.planner.tick(),steps=trace.get(result.traceId).run.steps
 assert.equal(steps.find(x=>x.type==='candidate-scan').dynamic,0)
 assert.ok(steps.some(x=>x.type==='candidate-detail'&&x.kind==='dynamic-expression'&&x.code===mode&&x.origin==='life'))
 assert.ok(!steps.find(x=>x.type==='model-input').menuActions.includes('write_dynamic'))
 assert.doesNotMatch(JSON.stringify(steps),/private source error/)
}))

// Same Episode, same Life choice, original exact public draft transaction.
// The actual gateway stores the visual observation; model/platform are fixtures.
for(const mode of ['draft','confirmed','unknown','skip','wrong-id','forgotten','roundtrip','during-draft','disabled','no-recorded-observation','private-source','silence'])test('自主活动内精确观察转向公开动态：'+mode,()=>temp(async dir=>{
 const {createDailyDynamic}=await import('../lib/daily-dynamic.mjs')
 const {createLifeWillingness}=await import('../lib/life-willingness.mjs')
 let memoryClock=T,epoch=0,account=scope,enabled=mode!=='disabled',freshId='',draftPrompt='',draftCalls=0,publishes=0,verified=0,choicePrompt='',beforeWake=[]
 const gateway=createLifeMemoryGateway({dataDir:dir,getConfig:()=>({mainSessionMemoryHalfLifeDays:15}),getAccountTag:()=>account,now:()=>memoryClock})
 const note='画面展示了木材雕刻成小鸟的制作过程',oldNote='画面展示了海边飞行的候鸟',privateNote='不应进入公开动态的私下观察内容'
 const record=(key,scene,tag=scope,source='bili-life')=>{
  assert.equal(gateway.recordEvents([{kind:'watch',key,bvid:BV,title:'手工制作片段',at:memoryClock,accountTag:tag,visualObservationState:'fresh',experience:{source,metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[scene]}}]).added,1)
  // Identity derives from the actual event key, not a same-BV lookup.
  const id='e-'+createHash('sha256').update(key).digest('hex').slice(0,18)
  return id
 }
 try{
  const oldId=record('video-explore:dynamic-older',oldNote)
  assert.equal(gateway.publicVideoEvidence(40,{ids:[oldId],includeVisual:true})[0]?.visualObservation?.sceneNotes[0],oldNote)
  record('video-explore:dynamic-private',privateNote,scope,'main-session')
  const life=createLifeWillingness({dataDir:dir,getAccountTag:()=>account,getContext:()=>({}),invokeModel:async()=>assert.fail('no second willingness')})
  const d=createDailyDynamic({dataDir:dir,now:()=>T,getAccountEpoch:()=>epoch,getConfig:()=>({accountTag:account,masterEnabled:true,dailyDynamicEnabled:enabled,dailyDynamicDraftOnly:!['confirmed','unknown'].includes(mode),dailyDynamicDailyLimit:1}),
   plannerIntegrated:true,adoptPlannerDraft:p=>life.adoptOwnerDraftDecision(p),verifyLife:(...a)=>life.verify(...a),recordLife:(...a)=>life.receipt(...a),
   getPublicVideos:(ids,options)=>gateway.publicVideoEvidence(40,{ids,...options}),getPublicSocial:ids=>gateway.publicSocialEvidence(24,{ids}),chooseLife:async()=>assert.fail('no legacy willingness'),
   invokeModel:async p=>{draftCalls++;draftPrompt=p;if(mode==='during-draft'){account='f'.repeat(16);epoch++;account=scope;epoch++}return JSON.stringify(mode==='silence'?{should_post:false}:{should_post:true,text:'小小的木头慢慢有了鸟儿的形状，光是想想这个过程就觉得很有趣呢。',source_bvids:[BV],source_memory_ids:[],evidence_claims:[{type:'selected_video',bvid:BV}]})},
   publish:async()=>{publishes++;if(mode==='unknown')throw Error('simulated uncertain publication');return {status:'api_accepted_unverified',dynamic_id:'123456789012345'}},
   verifyPublished:async()=>{verified++;return {verified:true,source:'platform-read-after-write'}},onVerifiedPublished:()=>true})
  const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
  const r=rig(dir,{native:true,choices:['inspect_exploration','observe_video','write_dynamic'],searchMemory:{getDynamicExpression:o=>d.preparePlannerExpression(o),beginDecisionTrace:o=>trace.begin(o)},
   visual:()=>{const result=structuredClone(validVisual);result.perceptionHandoff.video.modelDescription=note
    if(mode==='no-recorded-observation')return result
    freshId=record('video-explore:dynamic-fresh',note,scope,mode==='private-source'?'main-session':'bili-life')
    return attachVideoObservationReceipt(result,{observationId:'a'.repeat(32),bvid:BV,accountTag:scope,visual:result.visual,proof:verifyEpisodeVideoVisual({result,bvid:BV,depth:'standard'}),memoryWrite:{status:'recorded',memoryId:freshId}})},
   onContinuationPrompt:(prompt,action,id,revokeGeneration)=>{if(action!=='write_dynamic')return;choicePrompt=prompt;beforeWake=r.events.peek().filter(e=>e.kind==='exploration-ready').map(e=>e.id)
    const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1));const candidate=menu.find(x=>x.action==='write_dynamic')
    const offered=!['disabled','no-recorded-observation','private-source'].includes(mode)
    assert.equal(Boolean(candidate),offered)
    if(offered){assert.equal(candidate.sources.length,1);assert.equal(candidate.sources[0].id,freshId);assert.deepEqual(candidate.sources[0].visualObservation.sceneNotes,[note]);assert.ok(!JSON.stringify(candidate).includes(oldNote));assert.ok(!JSON.stringify(candidate).includes(privateNote))}
    if(!offered||mode==='skip')return {action:'stop',stopReasonCode:'rest'}
    if(mode==='forgotten')memoryClock+=240*86400000
    if(mode==='roundtrip'){revokeGeneration();revokeGeneration()}
    return {action,id,sourceIds:[mode==='wrong-id'?oldId:freshId],style:'feeling'}
   }})
  const result=await r.planner.tick(),original=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.sourceId===READ)
  assert.ok(choicePrompt);assert.deepEqual(r.calls,['home','metadata','selection','visual']);assert.equal(r.modelCalls,4)
  const steps=trace.get(result.traceId).run.steps
  const episodeDiagnostic=steps.filter(x=>x.type==='candidate-detail'&&x.kind==='dynamic-expression'&&x.origin==='episode')
  if(mode==='disabled')assert.ok(episodeDiagnostic.some(x=>x.code==='disabled'))
  else if(mode==='private-source')assert.ok(episodeDiagnostic.some(x=>x.code==='evidence-expired'))
  else if(mode!=='no-recorded-observation')assert.ok(episodeDiagnostic.some(x=>x.code==='prepared'&&x.candidateCount===1))
  assert.doesNotMatch(JSON.stringify(episodeDiagnostic),/画面展示了|BV1abcde1234/)
  assert.ok(original);assert.equal(original.episodeSteps,3);assert.notEqual(original.status,'completed');assert.notEqual(original.status,'abandoned')
  const expected={draft:'dynamic-draft-created',confirmed:'dynamic-publish-confirmed',unknown:'dynamic-publish-unknown',silence:'dynamic-expression-silence','during-draft':'dynamic-expression-not-sent'}[mode]
  if(expected){assert.equal(result.continuation.reason,expected,JSON.stringify(result));assert.equal(r.events.status().timeline[0].continuationResultCode,expected);assert.equal(draftCalls,1);assert.equal(d.status().autoAttemptsToday,1);assert.ok(draftPrompt.includes(note));assert.ok(!draftPrompt.includes(oldNote));assert.ok(!draftPrompt.includes(privateNote));assert.deepEqual(r.events.peek().filter(e=>e.kind==='exploration-ready').map(e=>e.id),beforeWake)
   if(['draft','confirmed','unknown'].includes(mode)){const row=d.list()[0];assert.equal(row.sourceProof.videos[0].episodeId,freshId);assert.equal(row.status,mode==='unknown'?'uncertain':mode)}else assert.deepEqual(d.list(),[])
   if(mode==='draft'||mode==='confirmed'||mode==='unknown'){const diary=buildLifeTimeline({now:T,lifeDecisions:r.events.status().timeline});assert.ok(diary.some(x=>x.detail.includes(mode==='draft'?'已保存草稿':mode==='confirmed'?'平台核验回执':'发布结果未知')),JSON.stringify(diary))}
  }else{assert.equal(draftCalls,0);assert.equal(d.status().autoAttemptsToday,0);assert.deepEqual(d.list(),[])}
  assert.equal(publishes,['confirmed','unknown'].includes(mode)?1:0);assert.equal(verified,mode==='confirmed'?1:0)
 }finally{gateway.close()}
}))
