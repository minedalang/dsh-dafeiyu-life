import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {addLifeVideoGallery} from '../lib/life-video-gallery.mjs'
import {createStudyActivity} from '../lib/study-session-activity.mjs'
// Exact history and offline model-protocol integration regression.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
let DatabaseSync;try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{}
import {createLifeMemoryGateway,episodeHalfLife,preserveLiveSocialFeeling,publicWatchFeelingUpdateId,originalPublicWatchDigest} from '../lib/life-memory-gateway.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {LifeResourceAdmissionError} from '../lib/life-resource-scheduler.mjs'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {projectSharedVideoObservation,sharedVideoReadFailure} from '../lib/shared-video-observation.mjs'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {buildVideoPerceptionHandoff,projectVideoModelView,projectVideoRevisitModelView,projectVideoTodoModelView} from '../lib/video-perception-handoff.mjs'
import {registeredLifeTool,registeredLifeRead,executeRegisteredLifeRead,executeMainSessionOwnerWrite} from '../lib/life-agent-read-runtime.mjs'
import {verifiedLifeActionEvent,verifiedOwnerDmActionProof,verifiedOwnerPlatformActionProof,verifiedOwnerTodoActionProof,isOwnerExperienceRead,verifiedOwnerDirectReadProof} from '../lib/life-action-memory.mjs'
import {createLifePublicReadCoalescer} from '../lib/life-public-read-coalescer.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createLifeWillingness} from '../lib/life-willingness.mjs'
import {createOwnerTodoEngine,WRITE_TODO_TYPES,READ_TODO_TYPES} from '../lib/owner-todos.mjs'
import {normalizeFriendDirectory} from '../lib/friend-directory.mjs'
import {AsyncLocalStorage} from 'node:async_hooks'
import {contentRef,validDynamicId,validCommentId} from '../lib/bili-content-ref.mjs'
import {createReadActionExecutionGate,readToolAction} from '../lib/read-action-execution-gate.mjs'
import {selectSearchVideos} from '../lib/owner-dm-agent.mjs'
import {selectRelevantSearchVideos} from '../lib/todo-search-context.mjs'
import {confirmedOwnerCommentReceipt} from '../lib/owner-comment-receipt.mjs'
import {buildVideoEvidenceBundle} from '../lib/video-evidence-bundle.mjs'
import {verifyVideoFocusReview} from '../lib/video-focus-review.mjs'
import {buildVideoExplorationEvent} from '../lib/video-experience.mjs'
import {settleVerifiedVideoFeeling,attachVideoObservationReceipt,verifyEpisodeVideoVisual,freshVideoReplayId,freshVideoExperienceObservationId,mainSessionVideoFeelingSource,carryVideoObservationReceipt} from '../lib/life-episode-video-visual.mjs'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
import {createEmotionalState,parseVideoFeelingSignal} from '../lib/emotional-state.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {verifiedCompletedVideoTodo,settleVideoTodoRead} from '../lib/life-video-episode-evidence.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
import {parseVideoFeelingDecision} from '../lib/life-continuation.mjs'
import {createLifeMemoryBackup,inspectLifeMemoryBackup,restoreLifeMemoryBackup,planMissingPublicEpisodes,previewPortableMemoryRepair,repairMissingPublicEpisodes} from '../lib/data-backup.mjs'
import {createLifeMemoryDetailStore} from '../lib/life-memory-details.mjs'
import {readAuthoritativeEpisodicSnapshot,createAuthoritativeEpisodicStorage,EPISODIC_SQLITE_FILE} from '../lib/episodic-authority.mjs'
import {expandVideoObservationGroups,packVideoObservationGroups} from '../lib/video-memory-observation-groups.mjs'
import {mkdirSync,writeFileSync,renameSync} from 'node:fs'
const A='a'.repeat(16),B='b'.repeat(16),BV='BV1234567890',T=Date.parse('2026-12-15T12:00:00Z')
const op=n=>n.toString(16).padStart(32,'0')
const id=n=>'e-'+createHash('sha256').update('video-explore:'+op(n)).digest('hex').slice(0,18)
const additional=[{mood:'sad',intensity:1}]
function fixture(t,{onEpisodesRemoved=()=>{}}={}){
 const dir=mkdtempSync(join(tmpdir(),'video-feeling-review-'));let clock=T,account=A,g;const events=[]
 const cfg={mainSessionMemoryEnabled:true,emotionSystemEnabled:true,masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerDailyLimit:24,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const open=()=>createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,now:()=>clock,getConfig:()=>cfg,onEpisodesRemoved,admitMemoryDetails:({sourceProof})=>sourceProof?.testFixture===true,logger:{warn(){}}})
 g=open();t.after(()=>{g.close();rmSync(dir,{recursive:true,force:true})})
 const observation=(n,{source='bili-life',cached=false,metadataOnly=false,phase='global',memoryStatus='recorded',tag=account,description=''}={})=>{
  const info={ok:true,bvid:BV,title:'真实公开视频',duration:30},visual={ok:true,bvid:BV,status:cached?'cached':'analyzed',times:[2,8,15],image_source:'B站低清预览',description:description||'看到了场景变化'}
  const event=buildVideoExplorationEvent({bvid:BV,info,visual:metadataOnly?undefined:visual,source,accountTag:tag,operationId:op(n),at:clock})
  assert.ok(event);g.recordEvents([event]);events.push(event);clock+=1000
  const result={ok:true,bvid:BV,viewDepth:'standard',info,visual,videoEvidence:{bvid:BV,verifiedContent:true,sources:[{kind:'preview_frames',status:'sampled',timePointsMs:[2000,8000,15000]},{kind:'preview_visual_analysis',status:visual.status,timePointsMs:[2000,8000,15000]}]},perceptionHandoff:{video:{source:'low-resolution-preview',frameCount:3,frameTimesMs:[2000,8000,15000],modelDescription:description||'看到了实际的场景变化'}}}
  const proof=verifyEpisodeVideoVisual({result,bvid:BV,depth:'standard'});assert.ok(proof)
  return attachVideoObservationReceipt(result,{observationId:op(n),bvid:BV,accountTag:tag,visual,proof,frameTimesMs:[2000,8000,15000],phase,memoryWrite:{status:memoryStatus,memoryId:id(n)}})
 }
 const focus=(n,{startSeconds=4,endSeconds=9,networkBudgetBytes=1048576,cached=false,tag=account}={})=>{
  const times=[Math.ceil(startSeconds+.5),Math.ceil(startSeconds+.5)+1].filter(v=>v<endSeconds)
  const info={ok:true,bvid:BV,title:'真实公开视频',duration:30},visual={ok:true,bvid:BV,status:cached?'cached':'analyzed',times,image_source:'B站公开视频片段（离线解码）',description:'局部画面中出现了新的手工纸飞机',focus_window:{startSeconds,endSeconds},sampling:{sampler_version:4,strategy:'decoded-scene-2fps',source_type:'bili-public-playurl-durl',clip_window:{startSeconds,endSeconds},frames_selected:times.length,candidates_examined:10,input_bytes:500000,network_budget_bytes:networkBudgetBytes,cid:'123'}}
  const evidence=buildVideoEvidenceBundle({bvid:BV,info,visual}),proof=verifyVideoFocusReview({bvid:BV,plan:{status:'ready',startSeconds,endSeconds,networkBudgetBytes},result:visual,evidence})
  assert.ok(proof,JSON.stringify(evidence));const event=buildVideoExplorationEvent({bvid:BV,info,visual,focusReview:proof,accountTag:tag,operationId:op(n),at:clock});assert.ok(event.experience.visualReceipt);g.recordEvents([event]);clock+=1000
  return attachVideoObservationReceipt({ok:true,bvid:BV,visual,videoEvidence:evidence},{observationId:op(n),bvid:BV,accountTag:tag,visual,proof,phase:'focus',memoryWrite:{status:'recorded',memoryId:id(n)}})
 }
 const record=(result,extra={})=>g.recordVideoObservationEmotion({result,accountTag:account,mood:'curious',intensity:2,additionalFeelings:additional,isCurrent:()=>true,...extra})
 const recall=(n,extra={})=>g.recentVisualExperienceContext({accountTag:account,memoryIds:[id(n)],includeEmotion:true,...extra})[0]
 const retriever=()=>createMemoryRetriever({getConfig:()=>cfg,getMemories:()=>[],getEpisodeCandidates:o=>g.semanticCandidates(o),getVisualExperiences:o=>g.recentVisualExperienceContext(o),now:()=>clock,logger:{warn(){}}})
 return {dir,cfg,events,observation,focus,record,recall,retriever,get g(){return g},get clock(){return clock},account:()=>account,switch(v){account=v},time(v){clock=v},reopen(){g.close();g=open()},migrate(){g.close();try{return migrateEpisodicAuthority({dataDir:dir,checkExclusive:()=>true})}finally{g=open()}}}
}
test('exact source, simultaneous feelings, duplicate protection and same BV separation',t=>{
 const f=fixture(t),one=f.observation(1);f.observation(2)
 assert.equal(f.recall(1).historicalFeeling,undefined);assert.equal(f.record(one).ok,true)
 const expected={mood:'curious',intensity:2,at:f.clock,source:'video-model',additionalFeelings:additional}
 assert.deepEqual(f.recall(1).historicalFeeling,expected);assert.equal(f.recall(2).historicalFeeling,undefined)
 assert.equal(f.record(one,{mood:'joyful',additionalFeelings:[]}).duplicate,true);assert.deepEqual(f.recall(1).historicalFeeling,expected)
 assert.equal(f.recall(1,{includeEmotion:false}).historicalFeeling,undefined)
 assert.ok(!JSON.stringify(f.g.publicVideoEvidence()).includes('historicalFeeling'))
 f.reopen();assert.deepEqual(f.recall(1).historicalFeeling,expected);assert.equal(f.recall(2).historicalFeeling,undefined)
})
test('reject cache, unrecorded/metadata, private, focus and wrong operation footprints',t=>{
 const f=fixture(t)
 for(const [n,options] of [[1,{cached:true}],[2,{metadataOnly:true}],[3,{source:'main-session'}],[4,{phase:'focus'}],[5,{memoryStatus:'coordination-pending'}]])assert.equal(f.record(f.observation(n,options)).ok,false,JSON.stringify(options))
 const six=f.observation(6),seven=f.observation(7)
 assert.equal(f.record({...six,observationReceipt:six.observationReceipt}).ok,false)
 assert.equal(f.record(six,{isCurrent:()=>false}).ok,false)
 assert.equal(f.record(six,{mood:'neutral'}).ok,false)
 assert.equal(f.record(six,{additionalFeelings:[{mood:'curious',intensity:1}]}).ok,false)
 const wrong={...seven,bvid:'BV0987654321'};Object.defineProperty(wrong,'observationReceipt',{value:six.observationReceipt});assert.equal(f.record(wrong).ok,false)
 assert.equal(f.recall(6).historicalFeeling,undefined);assert.equal(f.recall(7).historicalFeeling,undefined)
})
test('account and toggles guard both write and recall; stale snapshot rejected',async t=>{
 const f=fixture(t),one=f.observation(1);assert.equal(f.record(one).ok,true)
 const r=f.retriever(),rows=await r.contextualVisualRecall({accountTag:A,includeEmotion:true,bvids:[BV]})
 assert.equal(rows.length,1);assert.ok(rows[0].historicalFeeling);assert.equal(r.validateContextualVisualRecall({accountTag:A,rows}),true)
 f.cfg.emotionSystemEnabled=false;assert.equal(f.recall(1).historicalFeeling,undefined);assert.equal(r.validateContextualVisualRecall({accountTag:A,rows}),false);assert.equal(f.record(one).ok,false)
 f.cfg.emotionSystemEnabled=true;f.switch(B);assert.equal(f.record(one).ok,false);assert.equal(r.validateContextualVisualRecall({accountTag:A,rows}),false)
 f.switch(A);f.cfg.mainSessionMemoryEnabled=false;assert.equal(f.recall(1).historicalFeeling,undefined);assert.equal(f.record(one).ok,false)
})
// An empty historical feeling is still part of an authorized snapshot.
for(const engine of ['json','sqlite'])for(const route of ['exact','recent','owner-cue'])test(`visual feeling projection revalidates initially absent signal: ${engine} ${route}`,async t=>{
 const f=fixture(t),one=f.observation(1)
 if(engine==='sqlite')f.migrate()
 const r=f.retriever(),{publicVisualExperienceCueId}=await import('../lib/life-agent-events.mjs')
 const opts={accountTag:A,...(route==='exact'?{bvids:[BV]}:route==='owner-cue'?{ownerObservationEventIds:[publicVisualExperienceCueId(id(1))]}:{})}
 const visible=await r.contextualVisualRecall({...opts,includeEmotion:true}),hidden=await r.contextualVisualRecall({...opts,includeEmotion:false})
 const valid=rows=>r.validateContextualVisualRecall({accountTag:A,rows})
 assert.equal(visible.length,1);assert.deepEqual(visible,hidden);assert.equal(visible[0].historicalFeeling,undefined)
 assert.equal(valid(visible),true);assert.equal(valid(hidden),true)
 assert.equal(f.record(one).ok,true)
 assert.equal(valid(visible),false);assert.equal(valid(hidden),true)
 const fresh=await r.contextualVisualRecall({...opts,includeEmotion:true})
 assert.ok(fresh[0].historicalFeeling);assert.equal(valid(fresh),true)
 // Combining original recall rows does not widen the emotion-free projection.
 assert.equal(valid([fresh[0],hidden[0]]),true)
 assert.equal(valid([structuredClone(fresh[0]),structuredClone(hidden[0])]),false)
 assert.equal(JSON.stringify(hidden).includes('emotionProjection'),false)
 f.cfg.emotionSystemEnabled=false;assert.equal(valid(fresh),false);assert.equal(valid(hidden),true)
})
for(const engine of ['json','sqlite'])for(const revoke of ['account','memory','emotion'])test(`comment feeling rechecks original scope during maintenance: ${engine} ${revoke}`,t=>{
 let armed=false,notifications=0
 const f=fixture(t,{onEpisodesRemoved:()=>{if(!armed)return;notifications++
  if(revoke==='account')f.switch(B);else if(revoke==='memory')f.cfg.mainSessionMemoryEnabled=false;else f.cfg.emotionSystemEnabled=false
 }})
 f.observation(1)
 const key=`social:1234:${BV}:5678`
 // Admit the new comment just before the unrelated observation reaches its
 // original forgetting deadline. The clock only moves forwards.
 const old=f.g.decay().data.episodes.find(e=>e.id===id(1))
 const commentAt=Math.ceil(Math.max(old.at,old.reinforcedAt)+episodeHalfLife(old,30)*2.6*86400000)+1000
 f.time(commentAt-2000);f.g.recordEvents([{kind:'social',key,actorUid:'1234',bvid:BV,at:f.clock,text:'这段真实评论很有意思',accountTag:A}])
 if(engine==='sqlite')f.migrate()
 f.time(commentAt);armed=true
 const result=f.g.recordEpisodeEmotion({accountTag:A,eventKey:key,mood:'warm',intensity:2,emotionImprint:.5,at:commentAt})
 assert.ok(notifications>0);assert.equal(result.ok,false)
 armed=false;f.switch(A);f.cfg.mainSessionMemoryEnabled=true;f.cfg.emotionSystemEnabled=true
 const row=f.g.decay().data.episodes.find(e=>e.key===key);assert.ok(row);assert.equal(row.emotionObservation,undefined);assert.equal(row.emotionImprint,undefined)
 assert.equal(f.g.recordEpisodeEmotion({accountTag:A,eventKey:key,mood:'warm',intensity:2,emotionImprint:.5,at:commentAt}).ok,true)
})
for(const engine of ['json','sqlite'])test(`public words feeling projection honors live existing switches: ${engine}`,t=>{
 const f=fixture(t),key=`social:1234:${BV}:5678`
 f.g.recordEvents([{kind:'social',key,actorUid:'1234',bvid:BV,at:f.clock,text:'观众真实评论',accountTag:A}])
 assert.equal(f.g.recordSocialReply({actorUid:'1234',bvid:BV,incomingRpid:'5678',text:'这是我真实回复的想法',at:f.clock}).ok,true)
 if(engine==='sqlite')f.migrate()
 assert.equal(f.g.recordEpisodeEmotion({accountTag:A,eventKey:key,mood:'warm',intensity:2,at:f.clock}).ok,true)
 const read=()=>f.g.publicSocialEvidence(3,{includeEmotion:true})[0]
 assert.ok(read().historicalFeeling)
 f.cfg.emotionSystemEnabled=false;assert.equal(read().historicalFeeling,undefined);assert.equal(read().ownText,'这是我真实回复的想法')
 f.cfg.emotionSystemEnabled=true;f.cfg.mainSessionMemoryEnabled=false;assert.equal(read().historicalFeeling,undefined)
 f.cfg.mainSessionMemoryEnabled=true;assert.ok(read().historicalFeeling)
})
test('forgetting removes the historical feeling itself; no archive recovery',async t=>{
 const f=fixture(t),one=f.observation(1);assert.equal(f.record(one).ok,true)
 const r=f.retriever(),rows=await r.contextualVisualRecall({accountTag:A,includeEmotion:true,bvids:[BV]});assert.ok(rows[0].historicalFeeling)
 f.time(T+400*86400000);assert.equal(f.recall(1),undefined);assert.equal(f.record(one).ok,false)
 assert.equal(r.validateContextualVisualRecall({accountTag:A,rows}),false)
 assert.ok(f.g.decay().data.episodes.every(e=>!e.emotionObservation))
 f.reopen();assert.equal(f.recall(1),undefined)
})
test('SQLite cutover keeps the exact per-observation historical feeling and original forgetting',t=>{
 const f=fixture(t),one=f.observation(1);assert.equal(f.record(one).ok,true);const prior=f.recall(1).historicalFeeling
 f.migrate();assert.deepEqual(f.recall(1).historicalFeeling,prior)
 f.time(T+400*86400000);assert.equal(f.recall(1),undefined);assert.ok(f.g.decay().data.episodes.every(e=>!e.emotionObservation))
})
for(const mode of ['normal','emotion-off','forget-during-decision','settle-during-decision'])test('ordinary Life actual prompt: '+mode,async t=>{
 const f=fixture(t),one=f.observation(1);if(mode!=='settle-during-decision')assert.equal(f.record(one).ok,true);if(mode==='emotion-off')f.cfg.emotionSystemEnabled=false
 const r=f.retriever();let prompt='',calls=0
 const planner=createAutonomousPlanner({dataDir:f.dir,getConfig:()=>f.cfg,now:()=>f.clock,getLifeAccountTag:f.account,getTodos:()=>[],canLifeSearchPublicTopic:()=>true,
  getRecentLifeVideoMemory:o=>r.contextualVisualRecall(o),validateLifeVideoMemory:o=>r.validateContextualVisualRecall(o),
  invokeModel:async p=>{prompt=p;calls++;if(mode==='forget-during-decision')f.time(T+400*86400000);if(mode==='settle-during-decision')assert.equal(f.record(one).ok,true);return JSON.stringify({action:'skip'})},executeRead:async()=>assert.fail('unexpected read'),updateTodo:()=>assert.fail('unexpected write'),reflect:async()=>assert.fail('unexpected reflection')})
 const result=await planner.tick({force:true});assert.equal(calls,1,JSON.stringify(result))
 const line=prompt.split('\n').find(s=>s.startsWith('{"recentLifeEpisodes"'));assert.ok(line)
 const rows=JSON.parse(line).recentVisualExperiences;assert.equal(rows.length,1);assert.equal(Boolean(rows[0].historicalFeeling),!['emotion-off','settle-during-decision'].includes(mode))
 if(!['emotion-off','settle-during-decision'].includes(mode))assert.deepEqual(rows[0].historicalFeeling.additionalFeelings,additional)
 assert.equal(result.result,['forget-during-decision','settle-during-decision'].includes(mode)?'decision-scope-changed':'voluntary-rest')
})

const feelingSignal={mood:'curious',intensity:2,additional_feelings:[{mood:'sad',intensity:1}]}
for(const mode of ['normal','long-notes','omit','malformed','switch','disabled-during','history-failure','current-failure','cache'])test('actual Episode model to exact history and current mood: '+mode,async t=>{
 const f=fixture(t),cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);f.switch(account);f.cfg.visionEnabled=true
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock,isEnabled:()=>f.cfg.emotionSystemEnabled})
 const store=createLifeOpportunities({stateDir:f.dir,getCredential:()=>cred,getInterestEvidence:()=>[{source:'interest-milestone',topic:'视频创意',stage:'growing',bvid:BV,at:new Date(T-60000).toISOString(),evidenceCount:4,evidenceDays:3}],now:()=>f.clock})
 let calls=0,offers=0,updates=0,settles=0
 const note='木桌上的一架纸飞机慢慢地穿过橘色的灯光落到蓝色的布帘后面，小猫从门边探出脑袋看着它。'
 const description=mode==='long-notes'?'视觉记忆摘要：'+note+'\n'+['02','08','15'].map(n=>'[00:'+n+'] '+note+n).join('\n'):''
 const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>f.clock,getConfig:()=>f.cfg,getTodos:()=>[],getLifeAccountTag:f.account,
  getLifeOpportunities:()=>store.list(),getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  recordOpportunityDecision:(...a)=>store.decide(...a),beginInspectedOpportunity:(...a)=>store.beginInspectedOpportunity(...a),executeOpportunityRead:async()=>({ok:true,bvid:BV,title:'真实公开视频'}),
  canLifeObserveVideo:()=>true,executeLifeVideoObservation:async()=>f.observation(1,{cached:mode==='cache',description}),recordLifeVideoVisual:(...a)=>store.recordVideoVisual(...a),hasVerifiedLifeVideoVisual:(...a)=>store.hasVerifiedVideoVisual(...a),
  settleVideoObservationFeeling:opts=>{settles++;return settleVerifiedVideoFeeling({...opts,record:row=>mode==='history-failure'?{ok:false}:f.g.recordVideoObservationEmotion(row),update:row=>{updates++;if(mode==='current-failure')throw Error('test');return state.update(row)}})},
  invokeModel:async prompt=>{calls++;if(prompt.includes('【可选同次观察感受】'))offers++;
    if(calls===1)return JSON.stringify({action:'inspect_opportunity',id:store.list()[0].id})
    if(calls===2)return JSON.stringify({action:'observe_video',id:store.continuations()[0].id,bvid:BV,viewDepth:'standard'})
    if(mode==='switch')f.switch(B)
    if(mode==='disabled-during')f.cfg.emotionSystemEnabled=false
    return JSON.stringify({action:'stop',...(mode==='omit'||mode==='cache'?{}:{mood_update:mode==='malformed'?{mood:'curious',intensity:99}:feelingSignal})})},
  executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true});assert.equal(calls,3,JSON.stringify(result));assert.equal(offers,mode==='cache'?0:1)
 const history=['normal','long-notes','current-failure'].includes(mode),current=['normal','long-notes'].includes(mode)
 assert.equal(Boolean(f.recall(1)?.historicalFeeling),history)
 assert.equal(state.snapshot().history.some(x=>x.source==='video-model'),current)
 assert.equal(updates,history?1:0);assert.equal(settles,['normal','long-notes','disabled-during','history-failure','current-failure'].includes(mode)?1:0)
 if(mode!=='switch')assert.match(result.continuation.reason,/^fish-chose-rest/)
 if(current){assert.deepEqual(f.recall(1).historicalFeeling.additionalFeelings,additional);assert.deepEqual(state.snapshot().history[0].additionalFeelings,additional)}
})
// Same actual Planner, persistent Episode and emotional authority, but an
// already scheduled private motivation can end the turn before the action menu.
for(const mode of ['rest','think','choose','omit','bad-ref','cache','disable','switch','both','imprint-only','terminal','forgotten','resource-deferred'])test('fresh observation settles in free motivation without requiring another action: '+mode,async t=>{
 const f=fixture(t),cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);f.switch(account);f.cfg.visionEnabled=true
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock,isEnabled:()=>f.cfg.emotionSystemEnabled})
 const store=createLifeOpportunities({stateDir:f.dir,getCredential:()=>cred,getInterestEvidence:()=>[{source:'interest-milestone',topic:'视频创意',stage:'growing',bvid:BV,at:new Date(T-60000).toISOString(),evidenceCount:4,evidenceDays:3}],now:()=>f.clock})
 let calls=0,experienceCalls=0,settles=0,privateUpdates=0,sourceRef=''
 const idea='想以后留意生活中的画面变化'
 const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>f.clock,getConfig:()=>f.cfg,getTodos:()=>[],getLifeAccountTag:f.account,
  getRetainedThoughts:tag=>store.retainedThoughts(tag),updateRetainedThoughts:req=>store.updateThoughts(req),
  getLifeState:()=>state.snapshot({includeHistory:false}),
  recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.ok(isCurrent());privateUpdates++;return state.update({...feeling,source:'life-reflection',eventKey})},
  getLifeOpportunities:()=>store.list(),getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  recordOpportunityDecision:(...a)=>store.decide(...a),beginInspectedOpportunity:(...a)=>store.beginInspectedOpportunity(...a),executeOpportunityRead:async()=>({ok:true,bvid:BV,title:'真实公开视频'}),
  pauseLifeExploration:(...a)=>store.pauseExploration(...a),
  canLifeObserveVideo:()=>true,executeLifeVideoObservation:async()=>f.observation(1,{cached:mode==='cache'}),recordLifeVideoVisual:(...a)=>{const r=store.recordVideoVisual(...a);if(mode==='terminal'&&r.ok){const file=join(f.dir,'life-opportunities',account+'.json'),data=JSON.parse(readFileSync(file,'utf8'));const ep=data.intentions.find(x=>x.id===a[0]);ep.status='completed';ep.episodeStatus='completed';writeFileSync(file,JSON.stringify(data)+'\n')}return r},hasVerifiedLifeVideoVisual:(...a)=>store.hasVerifiedVideoVisual(...a),
  settleVideoObservationFeeling:opts=>{settles++;return settleVerifiedVideoFeeling({...opts,record:row=>f.g.recordVideoObservationEmotion(row),update:row=>state.update(row)})},
  invokeMotivation:async prompt=>{
   const material=JSON.parse(prompt.split('不可由此推断真实交流结果。')[1].split('\n')[0])
   if(material.verifiedExperience?.kind!=='visual-observation')return '{"next":"choose_life"}'
   experienceCalls++
   if(experienceCalls===2){assert.equal(mode,'think');assert.equal(material.observationFeelingSources,undefined);assert.match(prompt,/不是又发生了一次/);assert.match(prompt,/想以后留意生活中的画面变化/);return '{"next":"rest"}'}
   const refs=material.observationFeelingSources||[]
   if(mode==='cache'){assert.equal(refs.length,0);return '{"next":"rest"}'}
   assert.equal(refs.length,1);sourceRef=refs[0].observation_ref;assert.equal(refs[0].kind,'visual-observation');assert.ok(material.visual.notes.length)
   if(mode==='resource-deferred')throw new LifeResourceAdmissionError('life-resource-deferred')
   const signal={observation_ref:mode==='bad-ref'?'unoffered':sourceRef,...(mode==='imprint-only'?{emotion_imprint:.7}:{...feelingSignal,emotion_imprint:.7})}
   if(mode==='terminal')assert.match(prompt,/当前没有预留紧接着的动作菜单/)
   if(mode==='forgotten')f.time(T+400*86400000)
   if(mode==='disable')f.cfg.emotionSystemEnabled=false
   if(mode==='switch')f.switch(B)
   return JSON.stringify({next:mode==='think'?'think':mode==='choose'?'choose_life':'rest',intention_updates:[{op:'retain',text:idea}],
     ...(mode==='omit'?{}:{observation_feelings:[signal]}),...(mode==='both'?{mood_update:{mood:'calm',intensity:1}}:{})})
  },
  invokeModel:async prompt=>{calls++;
   if(calls===1)return JSON.stringify({action:'inspect_opportunity',id:store.list()[0].id})
   if(calls===2)return JSON.stringify({action:'observe_video',id:store.continuations()[0].id,bvid:BV,viewDepth:'standard'})
   if(mode==='resource-deferred'){assert.match(prompt,/【可选同次观察感受】/);return JSON.stringify({action:'stop',mood_update:feelingSignal})}
   assert.equal(mode,'choose');assert.doesNotMatch(prompt,/【可选同次观察感受】/);assert.ok(!prompt.includes(sourceRef));return '{"action":"stop"}'
  },executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true})
 assert.equal(experienceCalls,mode==='think'?2:1,JSON.stringify(result))
 assert.equal(calls,['choose','resource-deferred'].includes(mode)?3:2,JSON.stringify(result))
 const saved=['rest','think','choose','imprint-only','terminal','resource-deferred'].includes(mode),mood=saved&&mode!=='imprint-only'
 assert.equal(settles,saved?1:0);assert.equal(Boolean(f.recall(1,{accountTag:account})?.historicalFeeling),mood)
 assert.equal(f.g.decay().data.episodes.find(x=>x.id===id(1))?.emotionImprint,saved&&mode!=='resource-deferred'?.7:undefined)
 assert.equal(state.snapshot().history.filter(x=>x.source==='video-model').length,mood?1:0)
 assert.equal(privateUpdates,mode==='both'?1:0)
 if(!['cache','switch','forgotten','resource-deferred'].includes(mode))assert.deepEqual(store.retainedThoughts(account).map(x=>x.text),[idea])
})

for(const mode of ['imprint','omit','wrong-ref','revoked','feeling','combined','forgotten-action','duplicate-ref'])test('verified metadata may leave an independent imprint before selecting another action: '+mode,async t=>{
 const f=fixture(t),cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);f.switch(account)
 const store=createLifeOpportunities({stateDir:f.dir,getCredential:()=>cred,getInterestEvidence:()=>[{source:'interest-milestone',topic:'视频创意',stage:'growing',bvid:BV,at:new Date(T-60000).toISOString(),evidenceCount:4,evidenceDays:3}],now:()=>f.clock})
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock});let actionEvent,calls=0,imprints=0,seen=0
 const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>f.clock,getConfig:()=>f.cfg,getTodos:()=>[],getLifeAccountTag:f.account,
  getRetainedThoughts:tag=>store.retainedThoughts(tag),updateRetainedThoughts:req=>store.updateThoughts(req),
  getLifeOpportunities:()=>store.list(),getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  recordOpportunityDecision:(...a)=>store.decide(...a),beginInspectedOpportunity:(...a)=>store.beginInspectedOpportunity(...a),executeOpportunityRead:async()=>({ok:true,bvid:BV,title:'真实公开视频'}),
  pauseLifeExploration:(...a)=>store.pauseExploration(...a),
  onVerifiedRead:proof=>{actionEvent=verifiedLifeActionEvent(proof);assert.ok(actionEvent);assert.equal(f.g.recordEvents([actionEvent]).added,1);return Object.defineProperty({ok:true},'actionEvent',{value:actionEvent})},
  inspectActionImprintSource:opts=>f.g.inspectActionImprintSource(opts),
  recordActionImprint:opts=>{imprints++;return f.g.recordActionImprint(opts)},
  recordLifePrivateFeeling:({feeling,eventKey})=>state.update({...feeling,eventKey,source:'life-reflection'}),
  invokeMotivation:async prompt=>{
   const material=JSON.parse(prompt.split('不可由此推断真实交流结果。')[1].split('\n')[0]),refs=material.observationFeelingSources||[]
   if(!refs.length)return '{"next":"choose_life"}'
   seen++;assert.equal(refs.length,1);assert.equal(refs[0].kind,'verified-action');assert.equal(refs[0].action,'read_video_metadata')
   if(mode==='revoked')f.cfg.mainSessionMemoryEnabled=false
   if(mode==='forgotten-action')f.time(T+400*86400000)
   const signal={observation_ref:mode==='wrong-ref'?'old':refs[0].observation_ref,
    ...(mode==='feeling'?{}:{emotion_imprint:.6}),...(mode==='imprint'?{}:{mood:'joyful',intensity:2,additional_feelings:[{mood:'warm',intensity:1}]})}
   return JSON.stringify({next:'rest',...(mode==='omit'?{}:{observation_feelings:mode==='duplicate-ref'?[signal,signal]:[signal]})})
  },
  canLifeObserveVideo:()=>true,
  invokeModel:async()=>{calls++;assert.equal(calls,1);return JSON.stringify({action:'inspect_opportunity',id:store.list()[0].id})},
  executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true});assert.equal(seen,1,JSON.stringify(result));assert.equal(calls,1)
 const stamped=['imprint','combined'].includes(mode),changed=['feeling','combined'].includes(mode)
 assert.equal(imprints,stamped?1:0)
 f.cfg.mainSessionMemoryEnabled=true
 assert.equal(f.g.decay().data.episodes.find(x=>x.key===actionEvent.key)?.emotionImprint,stamped?.6:undefined)
 const snap=createEmotionalState({dataDir:f.dir,now:()=>f.clock}).snapshot()
 assert.equal(snap.history.length,changed?1:0)
 if(changed){assert.equal(snap.mood,'joyful');assert.equal(snap.history[0].additionalFeelings[0].mood,'warm');assert.ok(snap.layers.shortTermValence>0)}
})

test('optional feeling cannot legalize another action or an unoffered field',()=>{
 const raw=JSON.stringify({action:'stop',mood_update:feelingSignal})
 assert.equal(parseVideoFeelingDecision(raw,[],false).choice.reason,'invalid-model-output')
 assert.equal(parseVideoFeelingDecision(raw,[],true).feeling.mood,'curious')
 const invalid=parseVideoFeelingDecision(JSON.stringify({action:'comment_video',bvid:BV,text:'test',mood_update:feelingSignal}),[],true)
 assert.equal(invalid.choice.reason,'target-not-offered');assert.equal(invalid.feeling,null)
 assert.equal(parseVideoFeelingDecision(JSON.stringify({action:'stop',mood_update:{...feelingSignal,extra:true}}),[],true).feeling,null)
})
test('full memory backup and restore retain precise feeling and new emotion source',t=>{
 const f=fixture(t),one=f.observation(1),state=createEmotionalState({dataDir:f.dir,now:()=>f.clock})
 const result=settleVerifiedVideoFeeling({result:one,accountTag:A,mood:'curious',intensity:2,additionalFeelings:additional,isCurrent:()=>true,record:row=>f.g.recordVideoObservationEmotion(row),update:row=>state.update(row)})
 assert.equal(result.currentRecorded,true);assert.equal(settleVerifiedVideoFeeling({result:one,accountTag:A,mood:'curious',intensity:2,isCurrent:()=>true,record:row=>f.g.recordVideoObservationEmotion(row),update:row=>assert.fail('duplicate')}).duplicate,true)
 const backup=createLifeMemoryBackup(f.dir);assert.equal(inspectLifeMemoryBackup(backup).integrity,'sha256-verified')
 const dest=mkdtempSync(join(tmpdir(),'video-feeling-restore-'));t.after(()=>rmSync(dest,{recursive:true,force:true}));restoreLifeMemoryBackup(dest,backup)
 const g=createLifeMemoryGateway({dataDir:dest,getAccountTag:()=>A,now:()=>f.clock,getConfig:()=>f.cfg});t.after(()=>g.close())
 assert.deepEqual(g.recentVisualExperienceContext({accountTag:A,includeEmotion:true,memoryIds:[id(1)]})[0].historicalFeeling,f.recall(1).historicalFeeling)
 assert.equal(createEmotionalState({dataDir:dest,now:()=>f.clock}).snapshot().history[0].source,'video-model')
})

// One local window has its own verified decoded-frame footprint. The previous
// preview observation remains separate even for the same BV.
test('fresh focus settles only its own live observation; rejects cache and wrong footprint',t=>{
 const f=fixture(t);f.observation(1);const local=f.focus(2);assert.equal(f.record(local).ok,true)
 assert.equal(f.recall(1).historicalFeeling,undefined);assert.equal(f.recall(2).historicalFeeling.mood,'curious')
 assert.equal(f.record(local).duplicate,true);assert.equal(f.record(f.focus(3,{cached:true})).ok,false)
 const wrong=f.focus(4);wrong.visual.focus_window.startSeconds+=1;assert.equal(f.record(wrong).ok,false)
 assert.equal(f.recall(4).historicalFeeling,undefined);f.reopen();assert.equal(f.recall(2).historicalFeeling.mood,'curious')
 f.time(T+400*86400000);assert.equal(f.recall(2),undefined);assert.equal(f.record(local).ok,false)
})
for(const mode of ['single','multiple','multiple-independent','multiple-invalid','cache','forget','wrong-account','free-single','free-multiple','free-multiple-invalid'])test('actual Episode focus model to precise feeling: '+mode,async t=>{
 const f=fixture(t),cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);f.switch(account);Object.assign(f.cfg,{visionEnabled:true,visionFrames:24})
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock,isEnabled:()=>f.cfg.emotionSystemEnabled})
 const store=createLifeOpportunities({stateDir:f.dir,getCredential:()=>cred,getInterestEvidence:()=>[{source:'interest-milestone',topic:'视频创意',stage:'growing',bvid:BV,at:new Date(T-60000).toISOString(),evidenceCount:4,evidenceDays:3}],now:()=>f.clock})
 let calls=0,reads=0,settled=[],offers=[],privateFocusCalls=0
 const free=mode.startsWith('free-'),multiple=mode.includes('multiple')
 const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>f.clock,getConfig:()=>f.cfg,getTodos:()=>[],getLifeAccountTag:f.account,
  ...(free?{getRetainedThoughts:tag=>store.retainedThoughts(tag),updateRetainedThoughts:req=>store.updateThoughts(req),pauseLifeExploration:(...a)=>store.pauseExploration(...a),
   invokeMotivation:async prompt=>{
    const material=JSON.parse(prompt.split('不可由此推断真实交流结果。')[1].split('\n')[0])
    if(material.verifiedExperience?.kind!=='visual-focus')return '{"next":"choose_life"}'
    privateFocusCalls++
    const refs=material.observationFeelingSources.map(x=>x.observation_ref)
    assert.equal(refs.length,multiple?2:1);assert.ok(material.observationFeelingSources.every(x=>x.kind==='visual-focus'))
    if(multiple)assert.ok(material.observationFeelingSources.every(x=>x.untrustedObservationNotes.length))
    else assert.ok(material.visual.focusWindow.notes.length)
    return JSON.stringify({next:'rest',observation_feelings:mode==='free-multiple-invalid'?[{observation_ref:refs[0],emotion_imprint:.4},{observation_ref:refs[0],emotion_imprint:.6},{observation_ref:refs[1],emotion_imprint:2}]:
      refs.map((ref,i)=>({observation_ref:ref,emotion_imprint:i?.8:.4,...(i||!multiple?{mood:'warm',intensity:1}:{})}))})
   }}:{}),
  getLifeOpportunities:()=>store.list(),getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  recordOpportunityDecision:(...a)=>store.decide(...a),beginInspectedOpportunity:(...a)=>store.beginInspectedOpportunity(...a),executeOpportunityRead:async()=>({ok:true,bvid:BV,title:'真实公开视频'}),
  canLifeObserveVideo:()=>true,executeLifeVideoObservation:async args=>{reads++;return args.focusWindow?f.focus(reads,{...args.focusWindow,networkBudgetBytes:args.networkBudgetBytes,cached:mode==='cache'}):f.observation(reads)},recordLifeVideoVisual:(...a)=>store.recordVideoVisual(...a),recordLifeVideoFocus:(...a)=>store.recordVideoFocus(...a),hasVerifiedLifeVideoVisual:(...a)=>store.hasVerifiedVideoVisual(...a),
  settleVideoObservationFeeling:opts=>{settled.push(opts.result.observationReceipt.observationId);return settleVerifiedVideoFeeling({...opts,record:row=>f.g.recordVideoObservationEmotion(row),update:row=>state.update(row)})},
  invokeModel:async prompt=>{calls++;if(prompt.includes('【可选同次观察感受】'))offers.push(calls)
   if(calls===1)return JSON.stringify({action:'inspect_opportunity',id:store.list()[0].id})
   if(calls===2)return JSON.stringify({action:'observe_video',id:store.continuations()[0].id,bvid:BV,viewDepth:'standard'})
   if(calls===3){const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]),tool=menu.find(x=>x.action==='focus_video');assert.ok(tool);const targets=multiple?[tool.candidates[0],tool.candidates.at(-1)]:[tool.candidates[1]||tool.candidates[0]];return JSON.stringify({action:'focus_video',id:tool.id,bvid:BV,focusTargets:targets.map(c=>({atSeconds:c.atSeconds,durationSeconds:5}))})}
   const offered=prompt.includes('【可选同次观察感受】');if(mode.startsWith('multiple')){
    assert.match(prompt,/【可选多观察感受】/);const refs=[...prompt.matchAll(/"observation_ref":"([a-f0-9]{32})"/g)].map(x=>x[1]);assert.equal(refs.length,2);
    if(mode==='multiple-independent')return JSON.stringify({action:'stop',observation_feelings:[{observation_ref:refs[1],mood:'warm',intensity:1,emotion_imprint:.8},{observation_ref:refs[0],emotion_imprint:.4}]});
    if(mode==='multiple-invalid')return JSON.stringify({action:'stop',observation_feelings:[{observation_ref:refs[0],mood:'warm',intensity:1},{observation_ref:refs[0],emotion_imprint:.3},{observation_ref:'stale',emotion_imprint:1},{observation_ref:refs[1],emotion_imprint:2}]});
   }if(offered){assert.match(prompt,/新鲜局部画面/);assert.match(prompt,/局部画面中出现了新的手工纸飞机/)}
   if(mode==='forget')f.time(T+400*86400000);if(mode==='wrong-account')f.switch(B)
   return JSON.stringify({action:'stop',...(offered?{mood_update:feelingSignal}:{})})},executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true});
 if(free){
   assert.equal(calls,3,JSON.stringify(result));assert.equal(reads,multiple?3:2);assert.equal(privateFocusCalls,1)
   assert.deepEqual(settled,mode==='free-single'?[op(2)]:mode==='free-multiple'?[op(2),op(3)]:[])
   const rows=f.g.decay().data.episodes;assert.equal(rows.find(x=>x.id===id(1)).emotionImprint,undefined)
   assert.equal(rows.find(x=>x.id===id(2)).emotionImprint,mode==='free-multiple-invalid'?undefined:.4)
   if(multiple)assert.equal(rows.find(x=>x.id===id(3)).emotionImprint,mode==='free-multiple'?.8:undefined)
   assert.equal(state.snapshot().history.length,mode==='free-multiple-invalid'?0:1)
   return
 }
 assert.equal(calls,4,JSON.stringify(result));assert.equal(reads,mode.startsWith('multiple')?3:2,JSON.stringify(result))
 if(mode.startsWith('multiple'))assert.match(result.continuation.reason,/^fish-chose-rest/);assert.deepEqual(offers,['single','forget','wrong-account'].includes(mode)?[3,4]:[3]);assert.deepEqual(settled,mode==='single'?[op(2)]:mode==='multiple-independent'?[op(2),op(3)]:[])
 if(mode==='wrong-account')f.switch(account)
 assert.equal(Boolean(f.recall(1)?.historicalFeeling),false);assert.equal(Boolean(f.recall(2)?.historicalFeeling),mode==='single');assert.equal(Boolean(f.recall(3)?.historicalFeeling),mode==='multiple-independent')
 if(mode==='multiple-independent'){const rows=f.g.decay().data.episodes;assert.equal(rows.find(x=>x.id===id(2)).emotionImprint,.4);assert.equal(rows.find(x=>x.id===id(3)).emotionImprint,.8);assert.equal(state.snapshot().history.length,1)}
 assert.equal(state.snapshot().history.some(x=>x.source==='video-model'),mode==='single'||mode==='multiple-independent')
})


// The actual interaction runtime (not an injected Gateway-only signal) binds
// the already approved mood_update to the exact item and delivered fresh view.
for(const mode of ['owner','friend','stranger','omit','invalid','cache','unoffered','revoked','forgotten','invalid-action','separate-mood','extra-read','no-visual','write-failed','past-share-silence'])test('shared video role decision: '+mode,async t=>{
 const f=fixture(t),result=f.observation(1,{cached:mode==='cache'});f.observation(2)
 result.videoEvidence.schema='life-video-evidence/v1';result.perceptionHandoff.schema='life-video-perception-handoff/v1';result.perceptionHandoff.bvid=BV
 const projection=projectSharedVideoObservation(result,BV);assert.equal(projection.visualObserved,true)
 if(mode==='no-visual')projection.visualDescription=''
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock,isEnabled:()=>f.cfg.emotionSystemEnabled})
 let calls=0,offers=0,settles=0,ordinary=0,authorized=true,reads=0
 const b=createInteractionBatcher({delayMs:0,getPersona:()=> '鱼鱼',getContextMode:()=> 'compact',captureReadScope:()=>()=>authorized,
  loadRequestedContexts:async(_rows,kinds)=>{reads++;if(kinds[0].includes('history'))return [{}];return [{sharedVideoContext:JSON.stringify(projection),...(mode==='unoffered'?{}:{settleSharedVideoFeeling:({feeling,isCurrent})=>{settles++;return settleVerifiedVideoFeeling({result,accountTag:A,...feeling,isCurrent:()=>isCurrent()&&authorized,record:row=>mode==='write-failed'?{ok:false}:f.g.recordVideoObservationEmotion(row),update:row=>state.update(row)})}})}]},
  onEmotion:row=>{ordinary++;return state.update(row)},
  invoke:async prompt=>{calls++;if(prompt.includes('【可选同次观察感受】'))offers++;assert.doesNotMatch(prompt,/settleSharedVideoFeeling|observationReceipt|video-explore:/)
    const first=calls===1,extra=mode==='extra-read'&&calls===2
    if(!first&&!extra&&mode==='revoked')authorized=false
    if(!first&&!extra&&mode==='forgotten')f.time(T+400*86400000)
    const choice=first?{action:'skip',contextRequests:['shared_video'],mood_update:feelingSignal}:extra?{action:'skip',contextRequests:['history'],mood_update:feelingSignal}:{action:mode==='invalid-action'?'unknown':'skip',...(mode==='omit'?{}:{mood_update:mode==='invalid'?{mood:'warm',intensity:9}:feelingSignal}),...(mode==='separate-mood'?{mood:'warm',intensity:1}:{})}
    return JSON.stringify({items:[{id:'0',reply:'',todoDisposition:'none',futureReadCommitment:false,...choice}]})
  },logger:{warn(){}}})
 t.after(()=>b.stop())
 const req={kind:'dm',uid:'123456',role:['owner','friend','stranger'].includes(mode)?mode:'owner',text:'想和你分享这段公开视频',socialAutonomy:true,availableContexts:['shared_video','history'],trigger:'incoming',messageId:'one',...(mode==='past-share-silence'?{sharedVideoEvidence:{bvid:'BV0987654321',ambiguous:false}}:{})}
 if(mode==='revoked')await assert.rejects(b.generate(req),/life-read-scope-changed/);else await b.generate(req)
 assert.equal(calls,mode==='extra-read'?3:2);assert.equal(reads,mode==='extra-read'?2:1)
 assert.equal(offers,['cache','unoffered','no-visual'].includes(mode)?0:mode==='extra-read'?2:1)
 const historical=['owner','friend','stranger','separate-mood','extra-read','past-share-silence'].includes(mode)
 assert.equal(Boolean(f.recall(1)?.historicalFeeling),historical);assert.equal(f.recall(2)?.historicalFeeling,undefined)
 assert.equal(state.snapshot().history.some(x=>x.source==='video-model'),historical)
 assert.equal(ordinary,mode==='separate-mood'?1:0)
 assert.equal(settles,historical||['forgotten','write-failed'].includes(mode)?1:0)
})


// Execute the actual host closure: projection is public data; the source and
// account guard remain in-process, with no model-controlled operation identity.
for(const mode of ['fresh','cache','revoke-after-read','permission-after-read','emotion-off','memory-off'])test('host shared receipt and settlement: '+mode,async t=>{
 const f=fixture(t),watch=f.observation(1,{cached:mode==='cache'});watch.videoEvidence.schema='life-video-evidence/v1';watch.perceptionHandoff.schema='life-video-perception-handoff/v1';watch.perceptionHandoff.bvid=BV
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock});let permitted=true,epoch=1
 if(mode==='emotion-off')f.cfg.emotionSystemEnabled=false;if(mode==='memory-off')f.cfg.mainSessionMemoryEnabled=false
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=source.indexOf('  const settleVideoObservationFeeling=opts=>{'),end=source.indexOf('  const socialRhythm=',start)
 assert.ok(start>=0&&end>start)
 const link={id:'a'.repeat(24),bvid:BV};const ctx={trustedLifeAccountTag:f.account,accountBinding:{generation:()=>epoch,status:()=>({blocked:false})},cfg:f.cfg,lifeMemory:f.g,emotionalState:state,settleVerifiedVideoFeeling,
  getSessionIntegration:()=>({mode:'active',revision:1}),lifeSharedBiliLinks:{get:()=>link,recordVideoObservation:()=>({ok:true})},currentSharedVideoTarget:()=>permitted,stateDir:f.dir,
  lifeDecisionTrace:{begin:()=>({step(){},finish(){}})},lifeResourceScheduler:{run:async(_opts,fn)=>fn()},withLifeVideoVisualLease:async(_dir,_target,fn)=>fn(),executeWatchVideo:async()=>watch,
  projectSharedVideoObservation,sharedVideoReadFailure,freshVideoReplayId,freshVideoExperienceObservationId,socialPolicyGate:{actor:()=>({role:'friend'})},lifeAgentEvents:{recordDecision(){}},log(){}}
 runInNewContext(source.slice(start,end)+'\nglobalThis.run=readSharedVideoObservation',ctx)
 const observed=await ctx.run({uid:'123456',sharedLinkScope:A,sharedLinkId:link.id});assert.equal(observed.visualObserved,true)
 assert.doesNotMatch(JSON.stringify(observed),/settleFeeling|observationReceipt|memoryId/)
 if(['cache','emotion-off','memory-off'].includes(mode)){assert.equal(observed.settleFeeling,undefined);return}
 assert.equal(typeof observed.settleFeeling,'function');assert.equal(Object.getOwnPropertyDescriptor(observed,'settleFeeling').enumerable,false)
 if(mode==='revoke-after-read'){permitted=false;epoch++}if(mode==='permission-after-read')permitted=false
 const saved=observed.settleFeeling({feeling:{mood:'curious',intensity:2,additionalFeelings:additional},isCurrent:()=>true})
 assert.equal(saved.ok,mode==='fresh');assert.equal(Boolean(f.recall(1)?.historicalFeeling),mode==='fresh')
 if(mode==='fresh')assert.equal(observed.settleFeeling({feeling:{mood:'warm',intensity:2,additionalFeelings:[]},isCurrent:()=>true}).duplicate,true)
})

test('shared feeling offer remains per-item after a mixed same-contact batch',async t=>{
 const f=fixture(t),watch=f.observation(1);watch.videoEvidence.schema='life-video-evidence/v1';watch.perceptionHandoff.schema='life-video-perception-handoff/v1';watch.perceptionHandoff.bvid=BV
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock});let calls=0,settles=0
 const b=createInteractionBatcher({delayMs:10,getPersona:()=> '鱼鱼',getContextMode:()=> 'compact',
  loadRequestedContexts:async rows=>{assert.equal(rows.length,1);return [{sharedVideoContext:JSON.stringify(projectSharedVideoObservation(watch,BV)),settleSharedVideoFeeling:({feeling,isCurrent})=>{settles++;return settleVerifiedVideoFeeling({result:watch,accountTag:A,...feeling,isCurrent,record:row=>f.g.recordVideoObservationEmotion(row),update:row=>state.update(row)})}}]},
  invoke:async prompt=>{calls++;if(calls===1){assert.doesNotMatch(prompt,/【可选同次观察感受】/);return JSON.stringify({items:[{id:'0',action:'skip',contextRequests:['shared_video']},{id:'1',action:'skip',mood_update:{mood:'irritated',intensity:3}}]})}assert.match(prompt,/【可选同次观察感受】仅编号 0 /);return JSON.stringify({items:[{id:'0',action:'skip',mood_update:feelingSignal}]})},logger:{warn(){}}})
 t.after(()=>b.stop());const req={kind:'dm',uid:'123456',role:'friend',socialAutonomy:true,trigger:'incoming'}
 await Promise.all([b.generate({...req,text:'分享视频',availableContexts:['shared_video']}),b.generate({...req,text:'另一件事',availableContexts:[]})]);assert.equal(calls,2);assert.equal(settles,1);assert.equal(f.recall(1).historicalFeeling.mood,'curious')
})

// Completed plan uses the same already scheduled continuation, not another
// decision request or the closed plan journal. The real Gateway settles only
// this operation, and the generic model result is never a completion receipt.
for(const mode of ['normal','imprint-only','omit','cache','no-receipt','switch','emotion-off','history-failure'])test('completed video plan same-cycle feeling: '+mode,async t=>{
 const f=fixture(t),cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);f.switch(account);f.cfg.visionEnabled=true
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock,isEnabled:()=>f.cfg.emotionSystemEnabled})
 const store=createLifeOpportunities({stateDir:f.dir,getCredential:()=>cred,now:()=>f.clock})
 const task={id:'23ce9163-055e-4e37-ab35-496b157db23e',type:'watch_video',bvid:BV,status:'open',title:'真实公开视频'}
 let calls=0,offers=0,settled=0,reads=0
 if(mode==='emotion-off')f.cfg.emotionSystemEnabled=false
 const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>f.clock,getConfig:()=>f.cfg,getTodos:()=>task.status==='open'?[task]:[],getLifeAccountTag:f.account,
  getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  beginCompletedVideoTodo:(...a)=>store.beginCompletedVideoTodo(...a),recordLifeVideoVisual:(...a)=>store.recordVideoVisual(...a),hasVerifiedLifeVideoVisual:(...a)=>store.hasVerifiedVideoVisual(...a),
  recheckWillingness:()=>({decision:'allow'}),executeRead:async()=>{reads++;let data=f.observation(1,{cached:mode==='cache'});if(mode==='no-receipt')data={...data};task.status='done';return {ok:true,item:{...task,completedAt:f.clock},result:{ok:true,data}}},
  settleVideoObservationFeeling:opts=>{settled++;return settleVerifiedVideoFeeling({...opts,record:row=>mode==='history-failure'?{ok:false}:f.g.recordVideoObservationEmotion(row),update:row=>state.update(row)})},
  invokeModel:async prompt=>{calls++;if(calls===1)return JSON.stringify({action:'execute_read',id:task.id,viewDepth:'standard'});
    if(prompt.includes('【可选同次观察感受】')){offers++;assert.ok(prompt.includes('看到了实际的场景变化'));assert.ok(!prompt.includes(op(1)));assert.ok(!prompt.includes(id(1)))}
    if(mode==='switch')f.switch(B)
    return JSON.stringify({action:'stop',...(mode==='imprint-only'?{mood_update:{emotion_imprint:.7}}:['normal','switch','history-failure'].includes(mode)?{mood_update:feelingSignal}:{})})},updateTodo:()=>({ok:true}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true});assert.equal(reads,1);assert.equal(calls,2,JSON.stringify(result));assert.equal(result.result,'done')
 assert.equal(offers,['cache','no-receipt','emotion-off'].includes(mode)?0:1)
 assert.equal(settled,['normal','imprint-only','history-failure'].includes(mode)?1:0)
 assert.equal(Boolean(f.recall(1)?.historicalFeeling),mode==='normal');assert.equal(state.snapshot().history.some(x=>x.source==='video-model'),mode==='normal');assert.equal(f.g.decay().data.episodes.find(e=>e.id===id(1))?.emotionImprint,mode==='imprint-only'?.7:undefined)
})

// Real Gateway + existing reflection scheduler/model boundary, not a fabricated
// historicalFeeling mock. Same BV never supplies the other observation's feeling.
for(const mode of ['normal','emotion-off','disable-during-reflection','forget-during-reflection','account-change'])test('video feeling in the original reflection batch: '+mode,async t=>{
 const f=fixture(t),one=f.observation(1);f.observation(2);assert.equal(f.record(one).ok,true)
 const expected=f.recall(1).historicalFeeling
 assert.equal(f.g.reflectionEvidence([f.events[0].key])[0].historicalFeeling,undefined)
 if(mode==='emotion-off')f.cfg.emotionSystemEnabled=false
 let calls=0,payload,commits=0
 const reflection=createLifeReflection({dataDir:f.dir,getConfig:()=>f.cfg,getAccountTag:f.account,now:()=>f.clock,memoryGateway:f.g,logger:{warn(){}},commitMemories:()=>{commits++;return {added:0,rows:[]}},invokeModel:async p=>{
   calls++;payload=JSON.parse(p.match(/^<candidate_data>\s*([\s\S]*?)\s*<\/candidate_data>/m)[1]);
   if(mode==='disable-during-reflection')f.cfg.emotionSystemEnabled=false
   if(mode==='forget-during-reflection')f.time(T+400*86400000)
   if(mode==='account-change')f.switch(B)
   return JSON.stringify({memories:[],note:'没有新的长期认识',mood_update:{mood:'neutral',intensity:0}})
 }})
 reflection.addEvents(f.events);const result=await reflection.reflect({force:true});assert.equal(calls,1,JSON.stringify(result))
 assert.equal(payload.length,2);assert.equal(payload.filter(row=>row.historicalFeeling).length,mode==='emotion-off'?0:1)
 if(mode!=='emotion-off')assert.deepEqual(payload.find(row=>row.historicalFeeling).historicalFeeling,expected)
 assert.ok(payload.every(row=>!row.associationEmotion),'video history must not silently enable emotion association edges')
 assert.equal(result.ok,['normal','emotion-off'].includes(mode),JSON.stringify(result))
 if(!result.ok)assert.equal(reflection.status().pending,2)
 assert.equal(commits,result.ok?1:0)
 assert.ok(!readFileSync(reflection.file,'utf8').includes('historicalFeeling'),'never persist the prompt projection in the queue')
})

// A revoked, absent observation is not an ordinary missing row. The same
// irreversible retention rule already protects cold same-character rollback.
for(const engine of ['json','sqlite'])for(const revokedId of [1,2])test('portable restore does not resurrect an evicted video feeling: '+engine+' '+revokedId,t=>{
 const f=fixture(t);const first=f.observation(1),second=f.observation(2),lost=revokedId===1?first:second;assert.equal(f.record(lost).ok,true);const kept=f.focus(3);assert.equal(f.record(kept).ok,true);const ordinary=f.observation(4);assert.equal(f.record(ordinary).ok,true)
 const backup=createLifeMemoryBackup(f.dir),expected=f.recall(3).historicalFeeling,ordinaryFeeling=f.recall(4).historicalFeeling
 if(engine==='sqlite')f.migrate()
 const file=join(f.dir,'life-memory','episodic.json'),snapshot=readAuthoritativeEpisodicSnapshot(file).snapshot
 const rows=expandVideoObservationGroups(snapshot.episodes)
 // Model an already-completed eviction and an unrelated missing row.
 createLifeMemoryDetailStore({dataDir:f.dir}).purge([id(revokedId)])
 const next={...snapshot,episodes:packVideoObservationGroups(rows.filter(e=>e.id!==id(revokedId)&&e.id!==id(4)))}
 createAuthoritativeEpisodicStorage(file).replace(next)
 f.reopen();assert.equal(f.recall(revokedId),undefined);assert.equal(f.recall(4),undefined)
 restoreLifeMemoryBackup(f.dir,backup);f.reopen()
 assert.equal(f.recall(revokedId),undefined);assert.deepEqual(f.recall(3).historicalFeeling,expected);assert.deepEqual(f.recall(4).historicalFeeling,ordinaryFeeling)
 assert.equal(f.g.decay().data.episodes.some(e=>e.id===id(revokedId)),false)
 assert.ok(createLifeMemoryDetailStore({dataDir:f.dir}).revokedIds().has(id(revokedId)))
 assert.equal(f.record(lost).ok,false)
})

// Real archive / backup / authority roundtrip, including packed children.
const archiveRows=bundle=>Object.entries(bundle.files).filter(([p])=>p.startsWith('life-memory/archive/')).flatMap(([path,text])=>text.trim().split('\n').filter(Boolean).map(line=>({path,row:JSON.parse(line)})))
const repairSetup=f=>{
 f.time(Date.now()-10000)
 writeFileSync(join(f.dir,'character-identity.json'),JSON.stringify({version:1,id:'11111111-1111-4111-8111-111111111111',createdAt:1}))
 mkdirSync(join(f.dir,'detail-protection'),{recursive:true});writeFileSync(join(f.dir,'detail-protection','revocations-v1.json'),JSON.stringify({version:1,ids:[]}))
}
const backupEdit=(bundle,path,value)=>{const result=structuredClone(bundle);result.files[path]=value;result.hashes[path]=createHash('sha256').update(JSON.stringify(value)).digest('hex');return result}
const removeEpisode=(f,ids)=>{
 const file=join(f.dir,'life-memory','episodic.json'),snapshot=readAuthoritativeEpisodicSnapshot(file).snapshot
 const rows=expandVideoObservationGroups(snapshot.episodes)
 createAuthoritativeEpisodicStorage(file).replace({...snapshot,episodes:packVideoObservationGroups(rows.filter(e=>!ids.includes(e.id)))})
 return rows
}
for(const engine of ['json','sqlite'])test('strict missing-row repair verifies unchanged and later full feeling / independent zero imprint: '+engine,t=>{
 const f=fixture(t);repairSetup(f)
 f.observation(1);const second=f.observation(2),third=f.focus(3);f.observation(4)
 if(engine==='sqlite')f.migrate()
 const originalBackup=createLifeMemoryBackup(f.dir)
 assert.equal(f.record(second,{emotionImprint:.6}).ok,true)
 assert.equal(f.record(third,{mood:undefined,intensity:undefined,additionalFeelings:undefined,emotionImprint:0}).ok,true)
 assert.equal(f.record(second).duplicate,true)
 const backup=createLifeMemoryBackup(f.dir);assert.doesNotThrow(()=>inspectLifeMemoryBackup(backup,{requireComplete:false}))
 const receipts=archiveRows(backup),updates=receipts.filter(x=>x.row.event.kind==='watch-feeling-update')
 assert.equal(updates.length,2)
 for(const {row} of updates){
  const original=receipts.find(x=>x.row.id===row.event.parentMemoryId).row
  assert.equal(row.event.originalSha256,original.originalPublicWatchSha256)
  assert.equal(row.id,publicWatchFeelingUpdateId(original.id))
  assert.deepEqual(Object.keys(row.event).sort(),['accountTag','at','kind','originalSha256','parentMemoryId','updatedSha256'])
 }
 // Ordinary old portable restore must preserve the live history AND the
 // compatible locally committed archive suffix, without replaying the signal.
 restoreLifeMemoryBackup(f.dir,originalBackup);f.reopen()
 const restored=createLifeMemoryBackup(f.dir)
 assert.deepEqual(archiveRows(restored),receipts)
 // The older portable snapshot restores its original metadata clock; a
 // subsequent real admission advances the original retention history.
 f.observation(5)
 const rows=removeEpisode(f,[id(1),id(2),id(3)])
 const current=createLifeMemoryBackup(f.dir),options={sameCharacter:true,accountTag:A,now:Date.now()},plan=planMissingPublicEpisodes(current,backup,options)
 assert.deepEqual(plan.rows.map(e=>e.id),[id(1),id(2),id(3)],plan.reason)
 for(const e of plan.rows)assert.deepEqual({...e},{...rows.find(x=>x.id===e.id)})
 const changed=plan.rows[1];assert.equal(changed.emotionImprint,.6);assert.ok(changed.emotionObservation);assert.equal(plan.rows[2].emotionImprint,0);assert.equal(plan.rows[2].emotionObservation,undefined)
 for(const {row} of updates)assert.equal(row.event.updatedSha256,originalPublicWatchDigest(plan.rows.find(e=>e.id===row.event.parentMemoryId)))
 // Old original backup cannot undo a known later update.
 assert.deepEqual(planMissingPublicEpisodes(current,originalBackup,options).rows.map(e=>e.id),[id(1)])
 const preview=previewPortableMemoryRepair(current,backup,'scope',options);assert.equal(preview.missingEpisodes,3)
 assert.equal(repairMissingPublicEpisodes(f.dir,backup,options,preview.revision,'scope'),3)
 f.reopen();assert.ok(f.recall(1));assert.ok(f.recall(2).historicalFeeling);assert.ok(f.recall(3));assert.ok(f.recall(4));assert.equal(f.record(second).duplicate,true)
 const after=createLifeMemoryBackup(f.dir);assert.deepEqual(archiveRows(after),archiveRows(current));assert.equal(planMissingPublicEpisodes(after,backup,options).rows.length,0)
})
for(const engine of ['json','sqlite'])test('strict updated row refuses forged, absent, duplicate, conflicting or revoked proof: '+engine,t=>{
 const f=fixture(t);repairSetup(f);const observation=f.observation(1);f.observation(2)
 if(engine==='sqlite')f.migrate()
 assert.equal(f.record(observation,{emotionImprint:.4}).ok,true)
 const backup=createLifeMemoryBackup(f.dir),name='life-memory/episodic.json',receipt=archiveRows(backup).find(x=>x.row.event.kind==='watch-feeling-update'),path=receipt.path
 removeEpisode(f,[id(1)])
 const current=createLifeMemoryBackup(f.dir),options={sameCharacter:true,accountTag:A,now:Date.now()},count=(a,b,o=options)=>planMissingPublicEpisodes(a,b,o).rows.length
 assert.equal(count(current,backup),1)
 const mutateArchive=(bundle,fn)=>backupEdit(bundle,path,bundle.files[path].trim().split('\n').map(JSON.parse).flatMap(r=>r.id===receipt.row.id?fn(r):[r]).map(r=>JSON.stringify(r)).join('\n')+'\n')
 const mutateEpisode=fn=>{const data=JSON.parse(backup.files[name]),rows=expandVideoObservationGroups(data.episodes);fn(rows.find(e=>e.id===id(1)));return backupEdit(backup,name,JSON.stringify({...data,episodes:packVideoObservationGroups(rows)}))}
 for(const fn of [e=>{e.emotionImprint=.9},e=>{e.emotionObservation.mood='joyful'},e=>{delete e.emotionObservation},e=>{e.text+='篡改'},e=>{e.reinforceCount=2}])assert.equal(count(current,mutateEpisode(fn)),0)
 const absent=mutateArchive(backup,()=>[]),absentCurrent=mutateArchive(current,()=>[])
 assert.equal(count(current,absent),0);assert.equal(count(absentCurrent,backup),0);assert.equal(count(absentCurrent,absent),0)
 const duplicate=mutateArchive(backup,r=>[r,r]),duplicateCurrent=mutateArchive(current,r=>[r,r]);assert.equal(count(duplicateCurrent,duplicate),0)
 const conflict=r=>[{...r,event:{...r.event,originalSha256:'f'.repeat(64)}}]
 assert.equal(count(mutateArchive(current,conflict),mutateArchive(backup,conflict)),0)
 assert.equal(count(current,mutateArchive(backup,conflict)),0)
 const extra=r=>[{...r,event:{...r.event,emotionImprint:.4}}];const invalid=mutateArchive(backup,extra)
 assert.throws(()=>inspectLifeMemoryBackup(invalid,{requireComplete:false}),/永久档案备份无效/)
 assert.equal(count(mutateArchive(current,extra),invalid),0)
 assert.equal(count(current,backup,{...options,accountTag:B}),0)
 createLifeMemoryDetailStore({dataDir:f.dir}).purge([id(1)]);assert.equal(count(createLifeMemoryBackup(f.dir),backup),0)
})
for(const engine of ['json','sqlite'])test('failed optional archive write never rolls back a committed feeling or fabricates a repair witness: '+engine,t=>{
 const f=fixture(t);repairSetup(f);const observation=f.observation(1);f.observation(2)
 if(engine==='sqlite')f.migrate()
 const prior=createLifeMemoryBackup(f.dir),path=archiveRows(prior)[0].path,target=join(f.dir,path)
 renameSync(target,target+'.saved');mkdirSync(target)
 try{assert.equal(f.record(observation).ok,true);assert.ok(f.recall(1).historicalFeeling)}finally{rmSync(target,{recursive:true});renameSync(target+'.saved',target)}
 assert.equal(f.record(observation).duplicate,true)
 const backup=createLifeMemoryBackup(f.dir);assert.deepEqual(archiveRows(backup),archiveRows(prior));removeEpisode(f,[id(1)])
 assert.equal(planMissingPublicEpisodes(createLifeMemoryBackup(f.dir),backup,{sameCharacter:true,accountTag:A,now:Date.now()}).rows.length,0)
})
for(const engine of ['json','sqlite'])test('failed authority commit never publishes a feeling update witness: '+engine,t=>{
 const f=fixture(t);repairSetup(f);const observation=f.observation(1)
 if(engine==='sqlite')f.migrate()
 const prior=createLifeMemoryBackup(f.dir),file=join(f.dir,'life-memory','episodic.json');let calls=0,moved=false
 // At the final existing authorization check, temporarily make the logical
 // authority path unavailable. The actual engine rejects the write.
 try{assert.throws(()=>f.record(observation,{isCurrent:()=>{if(++calls===3){renameSync(file,file+'.saved');mkdirSync(file);moved=true}return true}}));assert.equal(moved,true)}
 finally{if(moved){rmSync(file,{recursive:true});renameSync(file+'.saved',file)}}
 const after=createLifeMemoryBackup(f.dir);assert.deepEqual(archiveRows(after),archiveRows(prior));assert.equal(f.recall(1).historicalFeeling,undefined)
 assert.equal(f.record(observation).ok,true);assert.equal(archiveRows(createLifeMemoryBackup(f.dir)).filter(x=>x.row.event.kind==='watch-feeling-update').length,1)
})
test('SQLite rollback of a real row update does not publish a recovery witness',{skip:!DatabaseSync},t=>{
 const f=fixture(t);repairSetup(f);const observation=f.observation(1);f.migrate()
 const prior=createLifeMemoryBackup(f.dir),db=new DatabaseSync(join(f.dir,'life-memory',EPISODIC_SQLITE_FILE))
 try{
  db.exec("CREATE TRIGGER fail_feeling BEFORE UPDATE ON episodic_rows BEGIN SELECT RAISE(ROLLBACK,'intentional feeling rollback'); END;")
  assert.throws(()=>f.record(observation),/intentional feeling rollback/)
  assert.deepEqual(archiveRows(createLifeMemoryBackup(f.dir)),archiveRows(prior));assert.equal(f.recall(1).historicalFeeling,undefined)
 }finally{db.exec('DROP TRIGGER IF EXISTS fail_feeling');db.close()}
 assert.equal(f.record(observation).ok,true);assert.equal(archiveRows(createLifeMemoryBackup(f.dir)).filter(x=>x.row.event.kind==='watch-feeling-update').length,1)
})
test('post-commit archive clock may be later than the logical commit clock, but not later than backup capture',t=>{
 const f=fixture(t);repairSetup(f);const observation=f.observation(1);let checks=0
 assert.equal(f.record(observation,{isCurrent:()=>{if(++checks===3)f.time(f.clock+10);return true}}).ok,true)
 const backup=createLifeMemoryBackup(f.dir),receipt=archiveRows(backup).find(x=>x.row.event.kind==='watch-feeling-update')
 assert.ok(Date.parse(receipt.row.recordedAt)>JSON.parse(backup.files['life-memory/episodic.json']).updatedAt)
 removeEpisode(f,[id(1)]);const current=createLifeMemoryBackup(f.dir),options={sameCharacter:true,accountTag:A,now:Date.now()}
 assert.equal(planMissingPublicEpisodes(current,backup,options).rows.length,1)
 const earlier={...backup,createdAt:new Date(receipt.row.event.at).toISOString()}
 assert.equal(planMissingPublicEpisodes(current,earlier,options).rows.length,0)
})
test('a post-feeling witness cannot authenticate a different pre-settlement full row',t=>{
 const f=fixture(t);repairSetup(f);const observation=f.observation(1),file=join(f.dir,'life-memory','episodic.json')
 const snapshot=readAuthoritativeEpisodicSnapshot(file).snapshot;snapshot.episodes[0].text+='合法后续内容变更'
 createAuthoritativeEpisodicStorage(file).replace(snapshot)
 assert.equal(f.record(observation).ok,true)
 const backup=createLifeMemoryBackup(f.dir),receipts=archiveRows(backup),witness=receipts.find(x=>x.row.event.kind==='watch-feeling-update').row
 assert.notEqual(witness.event.originalSha256,receipts.find(x=>x.row.id===id(1)).row.originalPublicWatchSha256)
 removeEpisode(f,[id(1)])
 assert.equal(planMissingPublicEpisodes(createLifeMemoryBackup(f.dir),backup,{sameCharacter:true,accountTag:A,now:Date.now()}).rows.length,0)
})
test('portable archive preservation does not discard new private rows or prevent replacing a damaged archive',t=>{
 const f=fixture(t);repairSetup(f);assert.equal(f.record(f.observation(1)).ok,true)
 const old=createLifeMemoryBackup(f.dir),path=archiveRows(old)[0].path,target=join(f.dir,path)
 f.observation(2,{source:'main-session'});const newer=createLifeMemoryBackup(f.dir)
 assert.equal(archiveRows(newer).length,3)
 writeFileSync(target,old.files[path]);restoreLifeMemoryBackup(f.dir,newer)
 assert.equal(readFileSync(target,'utf8'),newer.files[path])
 writeFileSync(target,'broken archive');restoreLifeMemoryBackup(f.dir,newer)
 assert.equal(readFileSync(target,'utf8'),newer.files[path])
})
test('private Session feeling never creates a public update witness',t=>{
 const f=fixture(t);repairSetup(f);const observation=f.observation(1,{source:'main-session'})
 assert.equal(f.record(observation,{ownerSession:true,emotionImprint:0}).ok,true)
 assert.equal(archiveRows(createLifeMemoryBackup(f.dir)).filter(x=>x.row.event.kind==='watch-feeling-update').length,0)
})

// The original per-observation receipt is first-write immutable across normal
// restore, including packed child observations and private Session history.
for(const engine of ['json','sqlite'])for(const scope of ['public','private'])test('older portable backup preserves existing exact video feeling: '+engine+' '+scope,t=>{
 const f=fixture(t),opts=scope==='private'?{source:'main-session'}:{},ownerSession=scope==='private'
 const first=f.observation(1,opts),second=f.observation(2,opts)
 const backup=createLifeMemoryBackup(f.dir)
 assert.equal(f.record(first,{ownerSession}).ok,true)
 assert.equal(f.record(second,{ownerSession,mood:'warm',additionalFeelings:[]}).ok,true)
 if(engine==='sqlite')f.migrate()
 const history=()=>f.g.decay().data.episodes.filter(e=>[id(1),id(2)].includes(e.id)).map(e=>[e.id,e.emotionObservation])
 const expected=history();assert.equal(expected.length,2);assert.ok(expected.every(([,o])=>o?.source==='video-model'))
 restoreLifeMemoryBackup(f.dir,backup);f.reopen()
 assert.deepEqual(history(),expected)
 assert.equal(settleVerifiedVideoFeeling({result:first,accountTag:A,ownerSession,mood:'joyful',intensity:1,isCurrent:()=>true,record:row=>f.g.recordVideoObservationEmotion(row),update:()=>assert.fail('restored receipt must not replay current mood')}).duplicate,true)
 assert.deepEqual(history(),expected)
})

test('portable restore never grafts a live feeling onto different visual evidence or a faded row',t=>{
 const f=fixture(t),first=f.observation(1),second=f.observation(2)
 const backup=createLifeMemoryBackup(f.dir),name='life-memory/episodic.json',old=JSON.parse(backup.files[name]),rows=expandVideoObservationGroups(old.episodes)
 assert.equal(f.record(first).ok,true);assert.equal(f.record(second).ok,true)
 // The exact receipt is absent from the older backup. A different footprint
 // must not receive it; the already-faded row must not receive it either.
 rows[0].visualMemo={...rows[0].visualMemo,sceneNotes:'不同的历史画面'}
 rows[1].stage='fuzzy';rows[1].text=rows[1].fuzzy;delete rows[1].visualMemo;delete rows[1].bvid;delete rows[1].key;delete rows[1].readEvidenceKinds
 old.episodes=packVideoObservationGroups(rows);backup.files[name]=JSON.stringify(old);backup.hashes[name]=createHash('sha256').update(JSON.stringify(backup.files[name])).digest('hex')
 restoreLifeMemoryBackup(f.dir,backup);f.reopen()
 const restored=f.g.decay().data.episodes.filter(e=>[id(1),id(2)].includes(e.id))
 assert.equal(restored.length,2);assert.ok(restored.every(e=>e.emotionObservation===undefined))
 assert.equal(restored.find(e=>e.id===id(2)).stage,'fuzzy')
})

// Actual registered host wrapper, claimed main Session, mounted feeling tool and Gateway.
function mainFeelingFixture(t,f,{todoEngine=null,executeTodo,dm=null}={}){
 let mountedTodo
 const handlers=new Map(),tools=new Map(),hostTools=new Map(),chat=[];let epoch=1,turn=0,persona=true
 const agent={id:'room1',session:{id:'room1',snapshotEvents:()=>[]},ctx:{on:(n,h)=>{handlers.set(n,h);return()=>handlers.delete(n)},systemPrompt:{section:()=>()=>{},context:()=>()=>{}},tools:{register:s=>{tools.set(s.name,s);return()=>{}}}}}
 const cfg=Object.assign(f.cfg,{mainSessionId:'room1',dmOwnerUid:'42'})
 const memory=createLongTermMemory({dataDir:f.dir,agents:{get:()=>agent},getConfig:()=>cfg,defineTool:x=>x,captureRecallObservation:()=>({accountTag:f.account(),epoch}),getTodoEngine:()=>todoEngine,runTodo:(...args)=>mountedTodo(...args),onOwnerEmotion:x=>{chat.push(x);return {ok:true}}})
 memory.start();t.after(()=>memory.stop())
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock}),policy={mode:'autonomous-life',revision:1}
 const ctx={studyActivity:createStudyActivity(),platformSkillLearningRevision:()=>String(epoch),isOwnerExperienceRead,randomUUID,ctx:{tools:{register:s=>hostTools.set(s.name,s)}},defineTool:x=>x,instanceWork:{enter:()=>()=>{}},registeredLifeTool,registeredLifeRead,executeRegisteredLifeRead,isPrivateSessionRead:()=>false,platformReady:()=>true,integrationAvailable:()=>true,sessionIntegration:{getCapabilities:()=>({persona})},getSessionIntegration:()=>policy,accountBinding:{generation:()=>epoch,status:()=>({blocked:false})},trustedLifeAccountTag:f.account,refreshCfg:()=>{},cfg,longTermMemory:memory,projectVideoModelView,projectVideoRevisitModelView,projectVideoTodoModelView,verifiedCompletedVideoTodo,runOwnerTodoWithFollowup:executeTodo,mainSessionVideoFeelingSource,settleVerifiedVideoFeeling,lifeMemory:f.g,emotionalState:state}
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8').replaceAll('\r\n','\n'),a=source.indexOf('  const textOutput ='),b=source.indexOf("  tool({\n    name: 'bili_whoami'",a),c=source.indexOf('  const captureManualOwnerTurn='),d=source.indexOf('  const callOwnerManual=',c),e=source.indexOf('  const settleVideoObservationFeeling='),end=source.indexOf('  const readSharedVideoObservation=',e)
 assert.ok(a>=0&&b>a&&c>=0&&d>c&&e>=0&&end>e)
 const start=source.indexOf('  function beginVideoStudy('),stop=source.indexOf('  const localSkillLearning=',start)
 assert.ok(start>0&&stop>start)
 Object.assign(ctx,{platformSkillLearningScope:f.account,localSkillLearning:createLifeSkillLearning({stateDir:f.dir}),
   lifeManagementEvents:{publish(){}},log(){}})
 let code=source.slice(start,stop)+source.slice(a,b)+source.slice(c,d)+source.slice(e,end)
 if(dm){
  const {dispatch,onAdmission,modelDecision,platform,onPublicReflection,watchResult}=dm
  cfg.friendDirectory=JSON.stringify([{uid:'4242',name:'测试好友',dm:true}])
  const coordinator=createLifeMemoryCoordinator({dataDir:f.dir,memoryGateway:f.g,lifeReflection:{addEvents:events=>onPublicReflection?onPublicReflection(events):assert.fail('private action cannot enter public reflection')},getAccountTag:f.account,getAccountEpoch:()=>epoch,now:()=>f.clock})
  const willing=createLifeWillingness({dataDir:f.dir,getAccountTag:f.account,getContext:()=>({voice:'鱼鱼'}),invokeModel:async()=>modelDecision?modelDecision():JSON.stringify({action:'act',candidateId:'owner-write',requestMatches:true,reason:'独立决定'}),now:()=>f.clock})
  const readActionContext=new AsyncLocalStorage()
  Object.assign(ctx,{verifiedLifeActionEvent,verifiedOwnerDmActionProof:o=>verifiedOwnerDmActionProof({...o,at:f.clock}),verifiedOwnerPlatformActionProof:o=>verifiedOwnerPlatformActionProof({...o,at:f.clock}),verifiedOwnerTodoActionProof,verifiedOwnerDirectReadProof:o=>verifiedOwnerDirectReadProof({...o,at:f.clock}),lifeMemoryCoordinator:onAdmission?{recordEvents:(...args)=>onAdmission(coordinator,...args)}:coordinator,
   executeMainSessionOwnerWrite,lifeWillingness:willing,dmCapabilityDenial:()=>null,hasCredential:()=>true,normalizeFriendDirectory,
   socialPolicyGate:{actor:()=>({role:'owner'})},call:dispatch,accountRuntimeDir:f.dir,resolveExistingDmContact:()=>({ok:true,uid:'4242',nickname:'测试好友',sourceMessageId:'verified-inbound'}),
   executeWatchVideo:async()=>watchResult,settleVideoTodoRead,ownerTodos:todoEngine,currentLifePlans:o=>todoEngine.list(o),readActionContext,WRITE_TODO_TYPES,READ_TODO_TYPES,lifeSocialWrite:(_kind,execute)=>execute(),
   ownerTodoFollowup:{queue:()=>{if(!platform)assert.fail('DM must not queue video followup');return {queued:false,reason:'test-no-followup'}}},lifeActionAttribution:{verified:()=>{if(!platform)assert.fail('DM must not become read episode');return {ok:true}}},log:()=>{}})
  if(platform){Object.assign(cfg,{autoVideoLikeDailyLimit:10,commentDailyLimit:10});Object.assign(ctx,{contentRef,validDynamicId,validCommentId,confirmedOwnerCommentReceipt,readToolAction,readActionGate:createReadActionExecutionGate({dataDir:f.dir,getAccountScope:()=>f.account()+':test'}),selectSearchVideos,selectRelevantSearchVideos,stateDir:f.dir,dmCred:()=>({dedeuserid:'1234'})})}
  Object.assign(ctx.accountBinding,{assertReady:()=>({activeUid:'1234'}),taskAllowed:()=>true})
  const r=source.indexOf('  const rememberVerifiedLifeAction='),rEnd=source.indexOf('  // One-time per bound account migration',r)
  const manualEnd=source.indexOf('  // 主 Session 的显式点赞入口',d),gateStart=source.indexOf('  const sessionManualGate ='),gateEnd=source.indexOf('  // An object identity',gateStart)
  const dmName=source.indexOf("    name:'bili_send_message_manual',"),dmStart=source.lastIndexOf('  tool({',dmName),dmEnd=source.indexOf('  const parseMaybeJson =',dmStart),parseEnd=source.indexOf('  const executeOwnerTodo =',dmEnd)
  const todoStart=source.indexOf('  const runOwnerTodoWithFollowup='),todoEnd=source.indexOf('  try{if(accountBinding.generation()===1)ownerTodos.syncRecommendations',todoStart),execEnd=source.indexOf("  tool({\n    name:'bili_growth_recall'",parseEnd)
  assert.ok([r,rEnd,manualEnd,gateStart,gateEnd,dmStart,dmEnd,parseEnd,todoStart,todoEnd,execEnd].every(x=>x>=0))
  // When exercising the actual TODO executor, use the original transaction
  // and the real guarded write attempt; omit only unrelated platform reads.
  code+=source.slice(r,rEnd)+source.slice(d,manualEnd)+source.slice(gateStart,gateEnd)+source.slice(dmEnd,parseEnd)+source.slice(dmStart,dmEnd)
  if(platform){const platformName=source.indexOf("    name:'bili_video_collect_manual',"),platformStart=source.lastIndexOf('  tool({',platformName);code+=source.slice(manualEnd,gateStart)+source.slice(platformStart,dmStart)}
  if(todoEngine){delete ctx.runOwnerTodoWithFollowup;code+=source.slice(todoStart,todoEnd)+source.slice(parseEnd,execEnd)}
  if(dm.directRead){
   const client={call:dispatch},readStart=source.indexOf('  // An object identity'),readEnd=source.indexOf('  // Private content is never mounted',readStart),callStart=source.indexOf('  const call = async (toolName, args, opts) => {'),callEnd=source.indexOf('  // Owner-only Debug uses',callStart)
   assert.ok(readStart>=0&&readEnd>readStart&&callStart>=0&&callEnd>callStart)
   Object.assign(ctx,{automaticSession:{current:()=>true},videoVisionState:{epoch:1},ensureMcp:async()=>client,mcp:client,mcpKey:'same',mcpKeyNow:()=> 'same',isReplyDispatch:()=>false,monitoredReadTools:new Set(['bili_search','bili_video_info','bili_comments','bili_user_videos','bili_user_dynamics','bili_comment_thread','bili_danmaku']),biliReadBudget:{guard:(_source,fn)=>fn(),status:()=>({blocked:false})},publicVideoReadCoalescer:createLifePublicReadCoalescer({now:()=>f.clock}),verifiedActionScope:()=>f.account()+':'+epoch})
   ctx.accountBinding.enterPlatformOperation=()=>()=>{}
   code+=source.slice(callStart,callEnd)+source.slice(readStart,readEnd)
   for(const name of ['bili_search','bili_comments']){
    const pos=source.indexOf("    name: '"+name+"',"),start=source.lastIndexOf('  tool({',pos),stop=source.indexOf('  tool({',pos)
    assert.ok(start>=0&&stop>pos);code+=source.slice(start,stop)
   }
  }

 }
 runInNewContext(code+'\nglobalThis.register=tool;globalThis.mountedTodo=runMainSessionTodo',ctx)
 mountedTodo=ctx.mountedTodo
 for(const name of ['bili_watch_video','bili_life_consider_video','bili_video_revisit_moment'])ctx.register({name,execute:args=>args.result})
 const claim=(text='看看这段视频吧')=>{const message={role:'user',id:'turn-'+(++turn),content:text};handlers.get('agent/inbox/inserted')({message});handlers.get('agent/inbox/claimed')({message,turn})}
 const execute=(result,name='bili_watch_video',exec={agent})=>hostTools.get(name).execute({result,bvid:result.bvid},exec)
 const feel=(args,exec={agent})=>tools.get('dafeiyu_feel').execute(args,exec)
 return {activity:()=>ctx.studyActivity.snapshot(String(epoch)),claim,execute,feel,state,chat,agent,manual:(name,args,exec={agent})=>hostTools.get(name).execute(args,exec),executeTodo:(id,exec={agent})=>tools.get('dafeiyu_todo_execute').execute({id},exec),bump:()=>epoch++,end:()=>handlers.get('session/event')(agent.session,{type:'turn/end',data:{turn}}),persona:v=>persona=v}
}
function mainViewObservation(f,n,options={}){
 const original=f.observation(n,options),evidence=buildVideoEvidenceBundle({bvid:BV,info:original.info,visual:original.visual})
 return carryVideoObservationReceipt(original,{...original,action:'watch',videoEvidence:evidence,perceptionHandoff:buildVideoPerceptionHandoff({bvid:BV,depth:'standard',info:original.info,visual:original.visual,evidence,timeline:{schema:'life-video-perception-timeline/v1',bvid:BV,anchors:[]}})})
}
test('main Session: direct private watch and two same-BV observations keep independent feelings and ordinary chat',async t=>{
 const f=fixture(t),m=mainFeelingFixture(t,f);m.claim()
 const a=await m.execute(mainViewObservation(f,1,{source:'main-session'})),b=await m.execute(mainViewObservation(f,2,{source:'main-session'}))
 assert.equal(m.activity().length,2);assert.equal(m.activity()[0].state,'seen')
 assert.ok(a.observation_ref&&b.observation_ref&&a.observation_ref!==b.observation_ref,JSON.stringify(a));assert.equal(a.observation_ref_scope,'global');assert.ok(!JSON.stringify(a).includes('observationReceipt'))
 assert.equal((await m.feel({observation_ref:b.observation_ref,mood:'warm',intensity:3})).historyRecorded,true)
 assert.equal((await m.feel({observation_ref:a.observation_ref,mood:'curious',intensity:2,additional_feelings:[{mood:'sad',intensity:1}]})).currentRecorded,true)
 assert.equal((await m.feel({observation_ref:a.observation_ref,mood:'joyful',intensity:1})).duplicate,true)
 assert.equal((await m.feel({mood:'warm',intensity:1})).ok,true);assert.equal(m.chat.length,1);assert.equal(m.state.snapshot().history.length,2)
 const rows=f.g.decay().data.episodes;assert.equal(rows.find(x=>x.id===id(1)).emotionObservation.mood,'curious');assert.equal(rows.find(x=>x.id===id(2)).emotionObservation.mood,'warm');assert.ok(rows.every(x=>x.visibility==='private-session'))
 assert.equal(f.g.recentVisualExperienceContext({accountTag:A,includeEmotion:true}).length,0);assert.equal(f.g.reflectionEvidence(f.events.map(x=>x.key),{includeEmotion:true}).length,0)
 f.reopen();assert.equal(f.g.decay().data.episodes.find(x=>x.id===id(1)).emotionObservation.mood,'curious')
})
test('main Session: cache, unclaimed, disabled, unbound, stale references and no fallback to chat',async t=>{
 const f=fixture(t),m=mainFeelingFixture(t,f)
 const original=mainViewObservation(f,1,{source:'main-session'});assert.equal((await m.execute(original)).observation_ref,undefined);m.claim()
 assert.equal((await m.execute(mainViewObservation(f,2,{cached:true}))).observation_ref,undefined)
 assert.equal((await m.execute(original,'bili_watch_video',{agent:{}})).observation_ref,undefined)
 m.persona(false);assert.equal((await m.execute(original)).observation_ref,undefined);m.persona(true)
 const a=await m.execute(original);assert.ok(a.observation_ref)
 assert.equal((await m.feel({observation_ref:'invented',mood:'warm',intensity:1})).ok,false)
 assert.equal((await m.feel({observation_ref:a.observation_ref,mood:'warm',intensity:4})).ok,false)
 f.cfg.emotionSystemEnabled=false;assert.equal((await m.feel({observation_ref:a.observation_ref,mood:'warm',intensity:1})).ok,false);f.cfg.emotionSystemEnabled=true
 m.bump();assert.equal((await m.feel({observation_ref:a.observation_ref,mood:'warm',intensity:1})).ok,false);m.claim()
 assert.equal((await m.feel({observation_ref:a.observation_ref,mood:'warm',intensity:1})).ok,false)
 const b=await m.execute(original);assert.ok(b.observation_ref);m.end();assert.equal((await m.feel({observation_ref:b.observation_ref,mood:'warm',intensity:1})).ok,false);assert.equal(m.chat.length,0);assert.equal(m.state.snapshot().history.length,0)
})
test('main Session: independent focus keeps opaque evidence across willingness wrapper',async t=>{
 const f=fixture(t),m=mainFeelingFixture(t,f);m.claim();const focus=f.focus(1),r=focus.observationReceipt
 const raw=carryVideoObservationReceipt(focus,{ok:true,bvid:BV,status:'observed-new-window',review:{...r.proof,description:focus.visual.description}})
 Object.defineProperty(raw,'videoFeelingEvidence',{value:{visual:focus.visual,videoEvidence:focus.videoEvidence}})
 const wrapped=carryVideoObservationReceipt(raw,{...raw,lifeAction:'act'}),view=await m.execute(wrapped,'bili_video_revisit_moment')
 assert.ok(view.observation_ref);assert.equal(view.observation_ref_scope,'focus');assert.ok(!JSON.stringify(view).includes('videoFeelingEvidence'))
 assert.equal((await m.feel({observation_ref:view.observation_ref,mood:'curious',intensity:2})).historyRecorded,true);assert.equal(f.recall(1).historicalFeeling.mood,'curious')
})
test('main Session: overview reference not batch focus, forgetting prevents write',async t=>{
 const f=fixture(t),m=mainFeelingFixture(t,f);m.claim();const overview=mainViewObservation(f,1),focus=f.focus(2)
 const value=carryVideoObservationReceipt(overview,{...overview,postOverviewFocus:{reviews:[{...focus.observationReceipt.proof,description:'局部窗口'}]}})
 const v=await m.execute(value,'bili_life_consider_video');assert.ok(v.observation_ref);assert.equal(v.observation_ref_scope,'global');assert.equal(v.perceptionHandoff.video.focusReviews.length,1)
 assert.equal((await m.feel({observation_ref:v.observation_ref,mood:'warm',intensity:1})).historyRecorded,true);assert.equal(f.recall(1).historicalFeeling.mood,'warm');assert.equal(f.recall(2).historicalFeeling,undefined)
 const second=await m.execute(mainViewObservation(f,3));assert.ok(second.observation_ref);f.time(T+400*86400000);assert.equal((await m.feel({observation_ref:second.observation_ref,mood:'warm',intensity:1})).ok,false)
})


function privateFeelingDetails(f,n,note){
 const result=f.observation(n,{source:'main-session'})
 assert.equal(f.g.attachMemoryDetails({accountTag:A,memoryId:id(n),ownerSession:true,fragments:[{fragmentId:'frame-0001',type:'observed-scene',content:note,certainty:'model-observation',sourceRef:'verified:observation:sample1',timeAnchorMs:[2000,15000],uncertainties:[]}],sourceProof:{testFixture:true}}).ok,true)
 return result
}
test('private reverse recall carries only exact historical feeling and binds it to live receipt',t=>{
 const f=fixture(t),one=privateFeelingDetails(f,1,'画面中一只朱红雨伞靠在玻璃门旁。'),two=privateFeelingDetails(f,2,'画面中出现蓝色陶瓷杯。')
 assert.equal(f.record(one,{ownerSession:true}).ok,true);assert.equal(f.record(two,{ownerSession:true,mood:'warm',additionalFeelings:[]}).ok,true)
 let current=true,remote=0
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>f.cfg,getOwnerPrivateVisualCandidates:o=>f.g.ownerPrivateVisualCandidates(o),semanticSearch:async()=>{remote++;throw Error('private recall must stay local')}})
 const lookup=query=>r.ownerPrivateVisualRecall({accountTag:A,query,isCurrent:()=>current})
 const a=lookup('朱红雨伞'),b=lookup('蓝色陶瓷杯')
 assert.equal(a.length,1);assert.equal(a[0].memoryId,id(1));assert.equal(a[0].historicalFeeling.mood,'curious');assert.deepEqual(a[0].historicalFeeling.additionalFeelings,additional)
 assert.equal(b[0].memoryId,id(2));assert.equal(b[0].historicalFeeling.mood,'warm');assert.equal(remote,0);assert.equal(a.validateRecall(),true)
 assert.deepEqual(f.g.visualDetailCandidates({accountTag:A,visibility:'private-session',ownerSession:true}),[])
 assert.deepEqual(f.g.recentVisualExperienceContext({accountTag:A,includeEmotion:true}),[]);assert.deepEqual(f.g.reflectionEvidence(f.events.map(e=>e.key),{includeEmotion:true}),[])
 f.cfg.emotionSystemEnabled=false;assert.equal(a.validateRecall(),false);assert.equal(lookup('朱红雨伞')[0].historicalFeeling,undefined);f.cfg.emotionSystemEnabled=true
 current=false;assert.equal(a.validateRecall(),false);assert.deepEqual(lookup('朱红雨伞'),[]);current=true
 f.switch(B);assert.equal(a.validateRecall(),false);f.switch(A);f.time(T+400*86400000);assert.equal(a.validateRecall(),false);assert.deepEqual(lookup('朱红雨伞'),[])
})
test('owner exact detail pages carry private feeling within existing byte budget and no public path can read it',t=>{
 const f=fixture(t),one=privateFeelingDetails(f,1,'画面中一只朱红雨伞靠在玻璃门旁。'.repeat(70));privateFeelingDetails(f,2,'蓝色陶瓷杯。')
 assert.equal(f.record(one,{ownerSession:true}).ok,true);f.reopen()
 const args={bvid:BV,memoryId:id(1),accountTag:A,ownerSession:true,withReceipt:true,maxBytes:1024}
 const page=f.g.recallVideoDetails(args);assert.equal(page.ok,true,JSON.stringify(page));assert.ok(page.bytes<=1024);assert.equal(page.fragments[0].historicalFeeling.mood,'curious');assert.equal(page.validateRecall(),true)
 assert.equal(f.g.recallVideoDetails({...args,ownerSession:false}).ok,false)
 const other=f.g.recallVideoDetails({...args,memoryId:id(2)});assert.equal(other.ok,true);assert.equal(other.fragments[0].historicalFeeling,undefined)
 if(page.hasMore){const next=f.g.recallVideoDetails({...args,cursor:page.nextCursor});assert.equal(next.ok,true);assert.ok(next.bytes<=1024);assert.equal(next.fragments[0].historicalFeeling.mood,'curious')}
 f.cfg.emotionSystemEnabled=false;assert.equal(page.validateRecall(),false);assert.equal(f.g.recallVideoDetails(args).fragments[0].historicalFeeling,undefined)
 if(page.hasMore)assert.equal(f.g.recallVideoDetails({...args,cursor:page.nextCursor}).ok,false)
 f.cfg.emotionSystemEnabled=true;f.cfg.mainSessionMemoryEnabled=false;assert.equal(page.validateRecall(),false)
})

// The approved independent imprint is not a mood or a second current-state update.
test('independent signal validates zero and imprint-only, rejects inferred or malformed values',()=>{
 assert.deepEqual(parseVideoFeelingSignal({emotion_imprint:0}),{emotionImprint:0})
 assert.deepEqual(parseVideoFeelingSignal({mood:'warm',intensity:1,emotion_imprint:.8}),{mood:'warm',intensity:1,additionalFeelings:[],emotionImprint:.8})
 for(const invalid of [{emotion_imprint:-1},{emotion_imprint:1.1},{emotion_imprint:'0.4'},{emotion_imprint:null},{emotion_imprint:.4,intensity:1},{emotion_imprint:.4,additional_feelings:[]},{}])assert.equal(parseVideoFeelingSignal(invalid),null)
 const multiple=parseVideoFeelingDecision(JSON.stringify({action:'stop',observation_feelings:[{observation_ref:'b',emotion_imprint:.8},{observation_ref:'a',mood:'warm',intensity:1}]}),[],['a','b'])
 assert.deepEqual(multiple.feelings.map(x=>x.observationRef),['a','b'])
 assert.equal(parseVideoFeelingDecision(JSON.stringify({action:'stop',mood_update:{emotion_imprint:.4},observation_feelings:[{observation_ref:'a',emotion_imprint:.4}]}),[],['a']).feelings.length,0)
})
for(const ownerSession of [false,true])for(const sqlite of [false,true])test(`imprint-only exact observation survives restore and decay: ${ownerSession?'private':'public'} ${sqlite?'sqlite':'json'}`,t=>{
 const f=fixture(t),result=f.observation(1,{source:ownerSession?'main-session':'bili-life'});if(sqlite)assert.equal(f.migrate().ok,true)
 const name='life-memory/episodic.json',old=createLifeMemoryBackup(f.dir),state=createEmotionalState({dataDir:f.dir,now:()=>f.clock})
 const before=f.g.decay().data.episodes.find(x=>x.id===id(1));const base=episodeHalfLife(before,30)
 const settle=(imprint)=>settleVerifiedVideoFeeling({result,accountTag:A,ownerSession,emotionImprint:imprint,isCurrent:()=>true,record:x=>f.g.recordVideoObservationEmotion(x),update:()=>assert.fail('imprint-only cannot change mood')})
 assert.equal(settle(.8).historyRecorded,true);assert.equal(settle(.1).duplicate,true);assert.equal(state.snapshot().history.length,0)
 let row=f.g.decay().data.episodes.find(x=>x.id===id(1));assert.equal(row.emotionImprint,.8);assert.equal(episodeHalfLife(row,30),base*1.48);assert.equal(row.emotionObservation,undefined)
 f.reopen();restoreLifeMemoryBackup(f.dir,old);f.reopen();row=f.g.decay().data.episodes.find(x=>x.id===id(1));assert.equal(row.emotionImprint,.8);assert.equal(settle(.9).duplicate,true)
 f.time(T+1000*86400000);row=f.g.decay().data.episodes.find(x=>x.id===id(1));assert.equal(row.stage,'forgotten');assert.equal(row.emotionImprint,undefined);assert.equal(settle(.9).ok,false)
})
test('main Session batch windows expose separate exact references and allow independent imprint',async t=>{
 const f=fixture(t),m=mainFeelingFixture(t,f);m.claim();const overview=mainViewObservation(f,1),focusA=f.focus(2),focusB=f.focus(3,{startSeconds:12,endSeconds:17})
 const focuses=[focusA,focusB],reviews=focuses.map(x=>({...x.observationReceipt.proof,description:x.visual.description})),focusWindows=focuses.map(x=>{
  const w=carryVideoObservationReceipt(x,{});Object.defineProperty(w,'videoFeelingEvidence',{value:{visual:x.visual,videoEvidence:x.videoEvidence}});return w})
 const raw=carryVideoObservationReceipt(overview,{...overview,postOverviewFocus:{reviews,focusWindows}})
 const view=await m.execute(raw,'bili_life_consider_video'),rows=view.perceptionHandoff.video.focusReviews
 assert.equal(rows.length,2);assert.ok(rows.every(r=>r.observation_ref&&r.observation_ref_scope==='focus'));assert.equal(new Set([view.observation_ref,...rows.map(r=>r.observation_ref)]).size,3)
 assert.equal((await m.feel({observation_ref:rows[0].observation_ref,emotion_imprint:.6})).historyRecorded,true)
 assert.equal((await m.feel({observation_ref:rows[1].observation_ref,mood:'warm',intensity:1,emotion_imprint:.2})).currentRecorded,true)
 const stored=f.g.decay().data.episodes;assert.equal(stored.find(e=>e.id===id(1)).emotionImprint,undefined);assert.equal(stored.find(e=>e.id===id(2)).emotionImprint,.6);assert.equal(stored.find(e=>e.id===id(3)).emotionImprint,.2);assert.equal(m.state.snapshot().history.length,1)
 m.end();assert.equal((await m.feel({observation_ref:view.observation_ref,emotion_imprint:1})).ok,false)
})

// Ordinary restore must preserve both halves of an exact public comment
// settlement; a restored pre-settlement row must not erase the graph receipt.
for(const sqlite of [false,true])for(const imprint of [undefined,0,.7])test(`public comment historical feeling survives pre-settlement portable restore: ${sqlite?'sqlite':'json'} ${imprint}`,t=>{
 const f=fixture(t),key=`social:1234:${BV}:5678`,e={kind:'social',key,actorUid:'1234',bvid:BV,at:f.clock,text:'这段真实评论很有意思',accountTag:A}
 f.g.recordEvents([e]);if(sqlite)assert.equal(f.migrate().ok,true)
 const backup=createLifeMemoryBackup(f.dir)
 assert.equal(f.g.recordEpisodeEmotion({accountTag:A,eventKey:key,mood:'warm',intensity:2,additionalFeelings:additional,at:f.clock,...(imprint!==undefined?{emotionImprint:imprint}:{})}).ok,true)
 const read=()=>f.g.decay().data.episodes.find(x=>x.key===key)
 const before=structuredClone(read().emotionObservation);assert.ok(before)
 f.reopen();restoreLifeMemoryBackup(f.dir,backup);f.reopen()
 assert.deepEqual(read().emotionObservation,before);assert.equal(read().emotionImprint,imprint)
 assert.equal(f.g.recordEpisodeEmotion({accountTag:A,eventKey:key,mood:'sad',intensity:1,at:f.clock}).duplicate,true)
 assert.equal(f.g.reflectionEvidence([key])[0].associationEmotion.mood,'warm')
})

test('public comment recovery never transfers a live signal to different source evidence or restores it onto a faded row',t=>{
 const f=fixture(t),key=`social:1234:${BV}:5678`,e={kind:'social',key,actorUid:'1234',bvid:BV,at:f.clock,text:'这段真实评论很有意思',accountTag:A}
 f.g.recordEvents([e]);const incoming=structuredClone(f.g.decay().data.episodes.find(x=>x.key===key));
 assert.equal(f.g.recordEpisodeEmotion({accountTag:A,eventKey:key,mood:'warm',intensity:2,emotionImprint:.8,at:f.clock}).ok,true)
 const live=f.g.decay().data.episodes.find(x=>x.key===key);
 for(const changed of [{accountTag:B},{incomingText:'不同评论'},{at:incoming.at-1},{actorUid:'9999'},{bvid:'BV0000000001'},{visibility:'private-session'},{stage:'fuzzy'}]){
  const row={...incoming,...changed};assert.deepEqual(preserveLiveSocialFeeling(row,live,f.clock),row)
 }
 const stale={...incoming,emotionObservation:live.emotionObservation,emotionImprint:.8};assert.deepEqual(preserveLiveSocialFeeling(stale,incoming,f.clock),incoming)
 const imprintOnly={...incoming,emotionImprint:0};const preserved=preserveLiveSocialFeeling(stale,imprintOnly,f.clock);assert.equal(preserved.emotionImprint,0);assert.equal(preserved.emotionObservation,undefined)
})

for(const engine of ['json','sqlite'])for(const imprint of [0,.8])test(`verified action imprint persists, fades and respects portable recovery: ${engine} ${imprint}`,async t=>{
 const {verifiedLifeActionEvent}=await import('../lib/life-action-memory.mjs')
 const f=fixture(t),event=verifiedLifeActionEvent({action:'video_like',accountTag:A,sourceId:'verified-like:unique',bvid:BV,title:'真实公开视频',at:f.clock,verified:true})
 const other=verifiedLifeActionEvent({...event,sourceId:'verified-like:other',verified:true});assert.ok(other)
 assert.equal(f.g.recordEvents([event,other]).added,2)
 if(engine==='sqlite')assert.equal(f.migrate().ok,true)
 const old=createLifeMemoryBackup(f.dir),read=()=>f.g.decay().data.episodes.find(e=>e.key===event.key)
 const memoryId=read().id,base=episodeHalfLife(read(),30),record=(e=event,value=imprint,isCurrent=()=>true)=>f.g.recordActionImprint({event:e,emotionImprint:value,isCurrent})
 const view=f.g.inspectActionImprintSource({event,isCurrent:()=>true});assert.equal(view.action,'video_like');assert.equal(view.bvid,BV)
 for(const wrong of [{...event,key:other.key,at:event.at-1},{...event,bvid:'BV0000000001'},{...event,verified:false},{...event,title:'别的视频'}])assert.equal(record(wrong).ok,false)
 assert.equal(record(event,1.1).ok,false);assert.equal(record(event,imprint,()=>false).ok,false)
 f.switch(B);assert.equal(record().ok,false);f.switch(A)
 f.cfg.emotionSystemEnabled=false;assert.equal(record().ok,false);f.cfg.emotionSystemEnabled=true
 assert.equal(record().ok,true);assert.equal(read().emotionImprint,imprint);assert.equal(episodeHalfLife(read(),30),base*(1+.6*imprint))
 assert.equal(record(event,.1).duplicate,true);assert.equal(read().emotionObservation,undefined)
 assert.equal(f.g.decay().data.episodes.find(e=>e.key===other.key).emotionImprint,undefined)
 const newer=createLifeMemoryBackup(f.dir);inspectLifeMemoryBackup(newer)
 f.reopen();assert.equal(read().emotionImprint,imprint)
 restoreLifeMemoryBackup(f.dir,old);f.reopen();assert.equal(read().emotionImprint,imprint)
 f.time(T+1000*86400000);const faded=f.g.decay().data.episodes.find(e=>e.id===memoryId);assert.equal(faded.stage,'forgotten');assert.equal(faded.emotionImprint,undefined);assert.equal(record().ok,false)
 restoreLifeMemoryBackup(f.dir,newer);f.reopen();assert.equal(f.g.decay().data.episodes.find(e=>e.id===memoryId).stage,'forgotten')
 const file=join(f.dir,'life-memory','episodic.json'),snapshot=readAuthoritativeEpisodicSnapshot(file).snapshot,storage=createAuthoritativeEpisodicStorage(file)
 try{storage.replace({...snapshot,episodes:snapshot.episodes.filter(e=>e.id!==memoryId)})}finally{storage.close?.()}
 restoreLifeMemoryBackup(f.dir,old);f.reopen();assert.equal(f.g.decay().data.episodes.some(e=>e.id===memoryId),false);assert.equal(record().ok,false)
})

// The actual OwnerTodos transaction creates the children, and the real host
// admission callback + coordinator + Gateway settle only the model-delivered
// exact experience. The second child is a candidate, never a forced read.
for(const testMode of ['normal','skim','private-skim','action-skim','omit','duplicate','old-ref','cache','no-receipt','switch','emotion-off','forgotten','settlement-failure','terminal','overflow','legacy-parent','switch-parent-admission'])test('same-cycle search children exact feeling: '+testMode,async t=>{
 const mode=['private-skim','action-skim'].includes(testMode)?'skim':testMode
 const {createOwnerTodoEngine}=await import('../lib/owner-todos.mjs')
 const {createLifeMemoryCoordinator}=await import('../lib/life-memory-coordinator.mjs')
 const {verifiedLifeActionEvent}=await import('../lib/life-action-memory.mjs')
 const f=fixture(t),cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);f.switch(account);f.cfg.visionEnabled=true
 const todos=createOwnerTodoEngine({dataDir:f.dir,now:()=>f.clock}),store=createLifeOpportunities({stateDir:f.dir,getCredential:()=>cred,now:()=>f.clock})
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock,isEnabled:()=>f.cfg.emotionSystemEnabled})
 const parent=todos.add({type:'search_videos',topic:'公开音乐',title:'了解公开音乐'},{source:'owner'}).item
 assert.ok(parent);let children=[],calls=0,reads=0,videoSettles=0,actionSettles=0,generation=1,parentRef='',childRef=''
 const thought='以后想了解画面背后的故事'.padEnd(480,'星'),otherThought='海'.repeat(480),thoughtPrompts=[],limits=[]
 const proofs=[]
 const coordinator=createLifeMemoryCoordinator({dataDir:f.dir,memoryGateway:f.g,lifeReflection:{addEvents:()=>({ok:true})},getAccountTag:f.account,getAccountEpoch:()=>generation,now:()=>f.clock})
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8').replaceAll('\r\n','\n')
 const begin=host.indexOf('  const rememberVerifiedLifeAction='),end=host.indexOf('  // One-time per bound account migration',begin)
 assert.ok(begin>=0&&end>begin)
 const remember=runInNewContext(host.slice(begin,end)+'\nrememberVerifiedLifeAction',{verifiedLifeActionEvent,trustedLifeAccountTag:f.account,lifeMemoryCoordinator:coordinator})
 const view=(prompt,marker)=>{const line=prompt.split('\n').find(x=>x.startsWith(marker));return line?JSON.parse(line.slice(marker.length)):null}
 f.observation(99)
 const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>f.clock,getConfig:()=>f.cfg,getTodos:()=>todos.list({includeClosed:true,limit:500}),getLifeAccountTag:f.account,getLifeAccountGeneration:()=>generation,
  ...(['private-skim','action-skim'].includes(testMode)?{recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.ok(isCurrent());return state.update({...feeling,eventKey,source:'life-reflection'})}}:{}),
  ...(['normal','overflow'].includes(mode)?{getRetainedThoughts:scope=>store.retainedThoughts(scope),updateRetainedThoughts:request=>store.updateThoughts(request)}:{}),
  getLifeIntentions:()=>store.continuations(),beginCompletedVideoTodo:(...a)=>store.beginCompletedVideoTodo(...a),recordLifeVideoVisual:(...a)=>store.recordVideoVisual(...a),hasVerifiedLifeVideoVisual:(...a)=>store.hasVerifiedVideoVisual(...a),
  onVerifiedRead:async proof=>{proofs.push(verifiedLifeActionEvent(proof));const admitted=await remember(proof);if(mode==='switch-parent-admission'&&proofs.length===1){generation++;f.switch(B);f.switch(account)}return mode==='legacy-parent'&&proofs.length===1?{ok:true}:admitted},
  inspectActionImprintSource:opts=>f.g.inspectActionImprintSource(opts),recordActionImprint:opts=>{actionSettles++;return f.g.recordActionImprint(opts)},
  settleVideoObservationFeeling:opts=>{videoSettles++;if(mode==='settlement-failure')throw Error('storage unavailable');return settleVerifiedVideoFeeling({...opts,record:row=>f.g.recordVideoObservationEmotion(row),update:row=>state.update(row)})},
  recheckWillingness:()=>({decision:'allow'}),executeRead:(id,opts)=>todos.run(id,async row=>{
    reads++
    if(id===parent.id){children=[BV,...(mode==='terminal'?[]:['BV1234567891'])].map(bvid=>todos.add({type:'watch_video',bvid,topic:'公开音乐',title:'公开音乐作品',parentTodoId:parent.id,sourceKey:`explore-watch:${parent.id}:${bvid}`},{source:'owner'}).item);assert.ok(children.every(Boolean));return {ok:true,data:{videos:children.map(x=>({bvid:x.bvid,title:x.title}))}}}
    assert.equal(id,children[0].id)
    if(mode==='skim')return {ok:true,data:{ok:true,bvid:BV,viewDepth:'skim',info:{bvid:BV,title:'真实公开视频'}}}
    const observed=f.observation(1,{source:'owner-todo',cached:mode==='cache'})
    return {ok:true,data:mode==='no-receipt'?{...observed}:observed}
  },opts),updateTodo:(...args)=>todos.update(...args),reflect:async()=>({ok:false}),
  invokeModel:async (prompt,maxChars)=>{
    calls++;thoughtPrompts.push(prompt);limits.push(maxChars)
    const action=view(prompt,'【本轮已独立核验的实际行动】'),video=view(prompt,'【本轮新鲜视频观察】')
    if(calls===1){assert.equal(action,null);assert.equal(video,null);return JSON.stringify({action:'execute_read',id:parent.id})}
    if(calls===2&&mode==='overflow'){
     const prefix=JSON.stringify({action:'execute_read',id:children[0].id})
     return (prefix.padEnd(4096)+'{}').slice(0,maxChars)
    }
    if(calls===2){assert.equal(Boolean(action),mode!=='legacy-parent');assert.equal(video,null);parentRef=action?.observation_ref||'';return JSON.stringify({action:'execute_read',id:children[0].id,viewDepth:mode==='skim'?'skim':'standard',...(mode==='normal'?{intention_updates:[{op:'retain',text:thought},{op:'retain',text:otherThought}]}:{}),...(parentRef?{observation_feelings:[{observation_ref:parentRef,emotion_imprint:0}]}:{})}).slice(0,maxChars)}
    assert.equal(calls,3)
    assert.equal(Boolean(video),!['skim','cache','no-receipt'].includes(mode));assert.equal(Boolean(action),mode==='skim')
    childRef=(video||action)?.observation_ref||''
    if(video){assert.equal(video.bvid,BV);assert.ok(video.untrustedObservationNotes.join('').includes('场景变化'));assert.notEqual(childRef,parentRef);assert.ok(!JSON.stringify(video).includes(op(1)))}
    if(mode==='switch'){generation++;f.switch(B);f.switch(account)}
    if(mode==='emotion-off')f.cfg.emotionSystemEnabled=false
    if(mode==='forgotten')f.time(T+400*86400000)
    if(testMode==='action-skim')return JSON.stringify({action:'skip',observation_feelings:[{observation_ref:childRef,mood:'warm',intensity:2}]})
    if(testMode==='private-skim'){assert.match(prompt,/【可选当前模拟感受】/);return JSON.stringify({action:'skip',mood_update:{mood:'calm',intensity:1}})}
    const signal={observation_ref:childRef,emotion_imprint:.7,...(mode==='normal'?{mood:'curious',intensity:2}:{})}
    const observation_feelings=mode==='omit'?[]:mode==='old-ref'?[{observation_ref:parentRef,emotion_imprint:.9}]:mode==='duplicate'?[signal,signal]:childRef?[signal]:[]
    return JSON.stringify({action:'skip',observation_feelings,...(mode==='normal'?{intention_updates:[{op:'revise',id:store.retainedThoughts(account)[0]?.id,text:'以后想继续了解这个故事'}]}:{})})
  }})
 const result=await planner.tick({force:true});assert.equal(result.result,'done',JSON.stringify(result))
 if(mode==='overflow'){
  assert.equal(reads,1)
  assert.deepEqual(limits,[4097,4097])
  assert.equal(todos.list({includeClosed:true,limit:500}).find(x=>x.id===parent.id)?.status,'done')
  assert.equal(todos.list({includeClosed:true,limit:500}).find(x=>x.id===children[0].id)?.status,'open')
  assert.deepEqual(store.retainedThoughts(account),[])
  assert.equal(actionSettles+videoSettles,0)
  return
 }
 if(mode==='normal')assert.deepEqual(limits,[4097,4097,4097])
 if(mode==='skim')assert.deepEqual(limits,['private-skim','action-skim'].includes(testMode)?[4097,4097,4097]:[1000,800,800])
 if(mode==='switch-parent-admission'){assert.equal(result.diagnosticCode,'life-account-changed');assert.equal(calls,1);assert.equal(reads,1);assert.equal(actionSettles,0);assert.equal(videoSettles,0);assert.equal(todos.list({includeClosed:true,limit:500}).find(x=>x.id===parent.id)?.status,'done');assert.equal(f.g.decay().data.episodes.find(e=>e.key===proofs[0]?.key)?.emotionImprint,undefined);return}
 assert.equal(calls,mode==='terminal'?2:3,JSON.stringify(result));assert.equal(reads,2)
 assert.equal(todos.list({includeClosed:true,limit:500}).find(x=>x.id===children[0].id)?.status,'done')
 const rows=f.g.decay().data.episodes
 const parentMemory=rows.find(e=>e.key===proofs[0]?.key),childMemory=rows.find(e=>e.key===proofs[1]?.key)
 if(mode!=='forgotten')assert.equal(parentMemory?.emotionImprint,mode==='legacy-parent'?undefined:0)
 assert.equal(rows.find(e=>e.id===id(99))?.emotionImprint,undefined)
 assert.equal(rows.find(e=>e.id===id(1))?.emotionImprint,['normal','legacy-parent'].includes(mode)?.7:undefined)
 assert.equal(childMemory?.emotionImprint,testMode==='skim'?.7:undefined)
 assert.equal(actionSettles,mode==='legacy-parent'?0:testMode==='skim'?2:1)
 assert.equal(videoSettles,['normal','legacy-parent','forgotten','settlement-failure'].includes(mode)?1:0)
 assert.equal(state.snapshot().history.some(x=>x.source==='video-model'),mode==='normal')
 if(testMode==='action-skim'){assert.equal(state.snapshot().history.length,1);assert.equal(state.snapshot().mood,'warm')}
 if(testMode==='private-skim'){assert.equal(state.snapshot().history[0]?.source,'life-reflection');assert.equal(state.snapshot().history[0]?.mood,'calm')}
 if(mode==='normal'){for(const [i,prompt] of thoughtPrompts.entries()){if(i===0)assert.match(prompt,/仅新增，不提供已有想法或引用/);else assert.doesNotMatch(prompt,/intention_updates/);assert.ok(!prompt.includes(thought)&&!prompt.includes(otherThought))}assert.deepEqual(store.retainedThoughts(account),[])}
})

for(const mode of ['normal','cached','unclaimed','switch-during-read','wrong-result','emotion-off','non-role'])test('main Session explicit TODO exact observation: '+mode,async t=>{
 const {createOwnerTodoEngine}=await import('../lib/owner-todos.mjs')
 const f=fixture(t),todos=createOwnerTodoEngine({dataDir:f.dir,now:()=>f.clock}),task=todos.add({type:'watch_video',title:'观看公开视频',bvid:BV},{source:'owner'}).item
 let m,reads=0
 m=mainFeelingFixture(t,f,{todoEngine:todos,executeTodo:id=>todos.run(id,async()=>{
  reads++;const data=mainViewObservation(f,1,{source:'owner-todo',cached:mode==='cached'})
  if(mode==='switch-during-read')m.bump()
  return {ok:true,data:mode==='wrong-result'?{...data,bvid:'BV1234567891'}:data}
 })})
 if(mode!=='unclaimed')m.claim()
 if(mode==='emotion-off')f.cfg.emotionSystemEnabled=false
 if(mode==='non-role')m.persona(false)
 const result=await m.executeTodo(task.id),view=result.result?.data
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(reads,1);assert.equal(result.item.status,'done')
 assert.equal(Boolean(view?.observation_ref),mode==='normal',JSON.stringify(view))
 assert.ok(!JSON.stringify(result).includes('observationReceipt'))
 if(mode==='normal'){
  assert.equal(view.observation_ref_scope,'global')
  assert.equal((await m.feel({observation_ref:view.observation_ref,emotion_imprint:0})).historyRecorded,true)
  assert.equal(f.g.decay().data.episodes.find(x=>x.id===id(1)).emotionImprint,0)
  m.end();assert.equal((await m.feel({observation_ref:view.observation_ref,emotion_imprint:.9})).ok,false)
 }
})

// Ordinary restore keeps the live exact observation's settled state, including
// a legitimate absence after a cold rollback. It is not missing-row repair.
for(const engine of ['json','sqlite'])test('portable restore respects live absence of video feeling and revoked comment: '+engine,t=>{
 const f=fixture(t),key=`social:1234:${BV}:5678`,event={kind:'social',key,actorUid:'1234',bvid:BV,at:f.clock,text:'真实入站评论',accountTag:A}
 const ordinary={...event,key:`social:1234:${BV}:5679`,text:'另一次真实入站评论'}
 f.g.recordEvents([event,ordinary]);const video=f.observation(1),other=f.observation(2)
 if(engine==='sqlite')assert.equal(f.migrate().ok,true)
 const pre=createLifeMemoryBackup(f.dir)
 assert.equal(f.record(video).ok,true)
 assert.equal(f.record(other,{emotionImprint:0}).ok,true)
 assert.equal(f.g.recordEpisodeEmotion({accountTag:A,eventKey:key,mood:'warm',intensity:2,emotionImprint:.8,at:f.clock}).ok,true)
 const post=createLifeMemoryBackup(f.dir),file=join(f.dir,'life-memory','episodic.json'),snapshot=readAuthoritativeEpisodicSnapshot(file).snapshot,rows=expandVideoObservationGroups(snapshot.episodes),comment=rows.find(e=>e.key===key),unrevoked=rows.find(e=>e.key===ordinary.key)
 assert.ok(comment.emotionObservation);assert.ok(unrevoked)
 // Model an existing pre-settlement live row and a genuinely revoked absent
 // public comment. The backup is an actual Gateway-generated later snapshot.
 const before=expandVideoObservationGroups(JSON.parse(pre.files['life-memory/episodic.json']).episodes)
 createLifeMemoryDetailStore({dataDir:f.dir}).purge([comment.id])
 const storage=createAuthoritativeEpisodicStorage(file)
 try{storage.replace({...snapshot,episodes:packVideoObservationGroups(rows.filter(e=>e.id!==comment.id&&e.id!==unrevoked.id).map(e=>e.id===id(1)?before.find(x=>x.id===e.id):e))})}finally{storage.close?.()}
 f.reopen();restoreLifeMemoryBackup(f.dir,post);f.reopen()
 const after=f.g.decay().data.episodes
 assert.deepEqual({videoFeeling:after.find(e=>e.id===id(1)).emotionObservation,videoImprint:after.find(e=>e.id===id(1)).emotionImprint,otherImprint:after.find(e=>e.id===id(2)).emotionImprint,commentRestored:after.some(e=>e.id===comment.id),unrevokedRestored:after.some(e=>e.id===unrevoked.id)},
  {videoFeeling:undefined,videoImprint:undefined,otherImprint:0,commentRestored:false,unrevokedRestored:true})
})

// Public reflection must consume the complete live comment feeling independently
// of the association projection, without mistaking an independent E for a mood.
for(const mode of ['normal','imprint-only','emotion-off','disable-during-reflection','forget-during-reflection','account-change','sqlite'])test('public comment and video feelings share the live reflection batch: '+mode,async t=>{
 const f=fixture(t),one=f.observation(1);assert.equal(f.record(one).ok,true)
 const comment=(rpid,tag=A)=>({kind:'social',key:`social:1234:${BV}:${rpid}`,actorUid:'1234',bvid:BV,at:f.clock,text:'这段真实评论值得思考',accountTag:tag})
 const e=comment('5678'),other=comment('5679'),foreign=comment('5680',B)
 f.g.recordEvents([e,other,foreign]);
 const imprintOnly=mode==='imprint-only',signal={accountTag:A,eventKey:e.key,at:f.clock,emotionImprint:0,...(imprintOnly?{}:{mood:'warm',intensity:2,additionalFeelings:additional})}
 assert.equal(f.g.recordEpisodeEmotion(signal).ok,true)
 const expected={mood:'warm',intensity:2,at:f.clock,source:'comment-model',additionalFeelings:additional}
 if(mode==='sqlite'){assert.equal(f.migrate().ok,true);f.reopen()}
 assert.equal(f.g.reflectionEvidence([e.key])[0].historicalFeeling,undefined)
 if(mode==='emotion-off')f.cfg.emotionSystemEnabled=false
 const live=f.g.reflectionEvidence([e.key,other.key,foreign.key],{includeEmotion:true})
 assert.equal(live.length,2);assert.equal(live.find(x=>x.key===other.key).historicalFeeling,undefined)
 assert.deepEqual(live.find(x=>x.key===e.key).historicalFeeling,imprintOnly||mode==='emotion-off'?undefined:expected)
 assert.deepEqual(live.find(x=>x.key===e.key).associationEmotion,imprintOnly?undefined:{mood:'warm',intensity:2,at:f.clock,source:'comment-model'})
 let calls=0,commits=0,payload
 const reflection=createLifeReflection({dataDir:f.dir,getConfig:()=>f.cfg,getAccountTag:f.account,now:()=>f.clock,memoryGateway:f.g,logger:{warn(){}},commitMemories:()=>{commits++;return {added:0,rows:[]}},invokeModel:async p=>{
  calls++;payload=JSON.parse(p.match(/^<candidate_data>\s*([\s\S]*?)\s*<\/candidate_data>/m)[1])
  if(mode==='disable-during-reflection')f.cfg.emotionSystemEnabled=false
  if(mode==='forget-during-reflection')f.time(T+400*86400000)
  if(mode==='account-change')f.switch(B)
  return JSON.stringify({memories:[],note:'没有新的长期认识',mood_update:{mood:'neutral',intensity:0}})
 }})
 reflection.addEvents([...f.events,e,other]);const result=await reflection.reflect({force:true});assert.equal(calls,1,JSON.stringify(result))
 assert.equal(payload.length,3);const comments=payload.filter(row=>row.kind==='social');assert.equal(comments.length,2)
 const historical=comments.filter(row=>row.historicalFeeling)
 assert.equal(historical.length,imprintOnly||mode==='emotion-off'?0:1)
 if(historical.length)assert.deepEqual(historical[0].historicalFeeling,expected)
 assert.equal(comments.filter(row=>row.associationEmotion).length,imprintOnly?0:1)
 assert.equal(payload.filter(row=>row.kind==='watch'&&row.historicalFeeling).length,mode==='emotion-off'?0:1)
 assert.equal(result.ok,!['disable-during-reflection','forget-during-reflection','account-change'].includes(mode),JSON.stringify(result))
 assert.equal(commits,result.ok?1:0);assert.ok(!readFileSync(reflection.file,'utf8').includes('historicalFeeling'))
})

// A comment-only batch must also be invalidated if the exact feeling changes;
// a video in the same batch must not be the reason the guard happens to fire.
for(const mode of ['disable','settle-during-model'])test('comment-only reflection revalidates full historical feeling: '+mode,async t=>{
 const f=fixture(t),key=`social:1234:${BV}:5678`,event={kind:'social',key,actorUid:'1234',bvid:BV,at:f.clock,text:'这段真实评论值得思考',accountTag:A}
 f.g.recordEvents([event]);const signal={accountTag:A,eventKey:key,at:f.clock,mood:'warm',intensity:2,additionalFeelings:additional}
 if(mode==='disable')assert.equal(f.g.recordEpisodeEmotion(signal).ok,true)
 let commits=0,calls=0
 const reflection=createLifeReflection({dataDir:f.dir,getConfig:()=>f.cfg,getAccountTag:f.account,now:()=>f.clock,memoryGateway:f.g,logger:{warn(){}},commitMemories:()=>{commits++;return {added:0,rows:[]}},invokeModel:async p=>{
  calls++;const [row]=JSON.parse(p.match(/^<candidate_data>\s*([\s\S]*?)\s*<\/candidate_data>/m)[1]);assert.equal(Boolean(row.historicalFeeling),mode==='disable')
  if(mode==='disable')f.cfg.emotionSystemEnabled=false
  else assert.equal(f.g.recordEpisodeEmotion(signal).ok,true)
  return JSON.stringify({memories:[],note:'没有新的长期认识',mood_update:{mood:'neutral',intensity:0}})
 }})
 reflection.addEvents([event]);const result=await reflection.reflect({force:true});assert.equal(calls,1);assert.equal(result.ok,false,JSON.stringify(result));assert.equal(commits,0);assert.equal(reflection.status().pending,1)
})

// Existing private-action categories, actual original owner-write proof and
// actual accepted TODO transaction. No Bilibili request or model API is used.
for(const mode of ['send','reply','todo','todo-no-key','todo-wrong-recipient','no-key','wrong-recipient','omitted','duplicate','switch-after-send','switch-during-admission','admission-failure','emotion-off','forgotten','old-turn','memory-off','unclaimed','refused'])test('main Session private DM action imprint: '+mode,async t=>{
 const f=fixture(t),todos=mode.startsWith('todo')?createOwnerTodoEngine({dataDir:f.dir,now:()=>f.clock}):null
 const task=todos?.add({type:'dm_friend',uid:'4242',text:'私密测试正文',ownerAuthorized:true,title:'测试私信'},{source:'owner'}).item
 if(todos)assert.equal(task?.ownerAuthorized,true)
 let m,sends=0,votes=0
 const original=()=>({ok:true,action:'dm',receiver_uid:mode.endsWith('wrong-recipient')?9999:4242,receipt:{success:true,data:mode.endsWith('no-key')?{}:{msg_key:'987654321012345678'},body:'私密回执内容'}})
 m=mainFeelingFixture(t,f,{todoEngine:todos,dm:{modelDecision:()=>{votes++;return JSON.stringify({action:mode==='refused'?'skip':'act',...(mode==='refused'?{}:{candidateId:'owner-write'}),requestMatches:true,reason:'自然选择'})},dispatch:async(tool,args,{beforeDispatch})=>{
  assert.equal(beforeDispatch(tool,args),true);sends++;if(mode==='switch-after-send')m.bump();return JSON.stringify(original())
 },onAdmission:async(coordinator,...args)=>{if(mode==='admission-failure')throw Error('memory unavailable');if(mode==='switch-during-admission'){m.bump();return coordinator.recordEvents(...args)}return coordinator.recordEvents(...args)}}})
 if(mode!=='unclaimed')m.claim('请给测试好友发私信：私密测试正文')
 if(mode==='emotion-off')f.cfg.emotionSystemEnabled=false
 if(mode==='memory-off')f.cfg.mainSessionMemoryEnabled=false
 const send=()=>todos?m.executeTodo(task.id):m.manual(mode==='reply'?'bili_reply_existing_dm_manual':'bili_send_message_manual',mode==='reply'?{receiver_name:'测试好友',receiver_uid:'4242',text:'私密测试正文',confirm:true}:{receiver_uid:4242,text:'私密测试正文',confirm:true})
 const raw=await send(),result=typeof raw==='string'?JSON.parse(raw):raw,view=todos?result.result?.data:result
 const denied=['unclaimed','refused','switch-after-send','switch-during-admission','wrong-recipient'].includes(mode),noRef=denied||['no-key','todo-no-key','todo-wrong-recipient','admission-failure','emotion-off','memory-off'].includes(mode)
 assert.equal(result.ok,!denied,JSON.stringify(result));assert.equal(Boolean(view?.observation_ref),!noRef,JSON.stringify(result))
 assert.equal(sends,['unclaimed','refused'].includes(mode)?0:1);assert.equal(votes,todos||mode==='unclaimed'?0:1)
 const rows=()=>f.g.decay().data.episodes.filter(e=>e.kind==='action')
 assert.equal(rows().length,denied||['no-key','todo-no-key','todo-wrong-recipient','admission-failure','memory-off'].includes(mode)?0:1)
 if(!rows().length)return
 assert.equal(rows()[0].visibility,'private-action');assert.equal(rows()[0].action,mode==='reply'?'dm_reply':'friend_outreach')
 assert.equal(rows()[0].recipientUid,undefined);assert.doesNotMatch(JSON.stringify(rows()),/私密测试正文|私密回执内容|987654321012345678|4242/)
 assert.equal(f.g.recentPublicActionContext({accountTag:A}).length,0)
 assert.equal(f.g.recall({domain:'bili-life',role:'owner',actorUid:'42'}).length,0)
 if(noRef)return
 assert.equal(view.observation_ref_scope,'action');assert.doesNotMatch(JSON.stringify(view),/ownerDmActionProof|sourceId/)
 const feel=(E=0)=>m.feel({observation_ref:view.observation_ref,emotion_imprint:E})
 assert.equal((await m.feel({observation_ref:view.observation_ref,mood:'warm',intensity:1,emotion_imprint:.5})).ok,false)
 if(mode==='omitted'){assert.equal(rows()[0].emotionImprint,undefined);return}
 if(mode==='forgotten')f.time(T+400*86400000)
 if(mode==='old-turn'){m.end();m.claim('新的一轮')}
 assert.equal((await feel()).ok,!['forgotten','old-turn'].includes(mode))
 if(['forgotten','old-turn'].includes(mode)){assert.equal(rows()[0].emotionImprint,undefined);return}
 assert.equal(rows()[0].emotionImprint,0);assert.equal(rows()[0].emotionObservation,undefined);assert.equal(m.chat.length,0);assert.equal(m.state.snapshot().history.length,0)
 assert.equal((await feel(.8)).duplicate,true);assert.equal(rows()[0].emotionImprint,0)
 if(mode==='duplicate'){
  m.end();m.claim('请再次联系测试好友')
  const repeated=await send(),r=typeof repeated==='string'?JSON.parse(repeated):repeated
  assert.equal(r.ok,true);assert.equal(r.observation_ref,undefined);assert.equal(rows().length,1)
 }
})

for(const engine of ['json','sqlite'])test('owner private action exact imprint survives restart and ordinary restore: '+engine,t=>{
 const f=fixture(t),result={ok:true,receiver_uid:4242,receipt:{success:true,data:{msg_key:'receipt-12345'}}}
 const proof=verifiedOwnerDmActionProof({action:'dm_reply',accountTag:A,receiverUid:'4242',result,at:T}),event=verifiedLifeActionEvent(proof)
 assert.ok(event);assert.equal(f.g.recordEvents([event]).added,1)
 if(engine==='sqlite')assert.equal(f.migrate().ok,true)
 const older=createLifeMemoryBackup(f.dir),read=()=>f.g.decay().data.episodes.find(e=>e.key===event.key)
 const opts={event,isCurrent:()=>true};assert.equal(f.g.inspectActionImprintSource(opts),null);assert.equal(f.g.recordActionImprint({...opts,emotionImprint:.7}).ok,false)
 assert.equal(f.g.inspectActionImprintSource({...opts,ownerSession:true}).action,'dm_reply');assert.equal(f.g.recordActionImprint({...opts,ownerSession:true,emotionImprint:0}).ok,true)
 f.reopen();assert.equal(read().emotionImprint,0);restoreLifeMemoryBackup(f.dir,older);f.reopen();assert.equal(read().emotionImprint,0)
 f.switch(B);assert.equal(f.g.inspectActionImprintSource({...opts,ownerSession:true}),null);assert.equal(f.g.recordActionImprint({...opts,ownerSession:true,emotionImprint:.7}).ok,false)
 f.switch(A);assert.equal(f.g.recentPublicActionContext({accountTag:A}).length,0);assert.equal(f.g.recall({domain:'bili-life',role:'owner',actorUid:'42'}).length,0)
 const newer=createLifeMemoryBackup(f.dir),id=read().id;f.time(T+400*86400000);assert.equal(read()?.emotionImprint,undefined)
 restoreLifeMemoryBackup(f.dir,newer);f.reopen();assert.equal(f.g.decay().data.episodes.find(e=>e.id===id).stage,'forgotten')
})

// Owner provenance does not change the nature of the experience.
for(const [tool,args,receipt,action,visibility] of [
 ['bili_video_like',{bvid:BV},{ok:true,liked:true,bvid:BV},'video_like','private-session'],
 ['bili_video_collect_manual',{bvid:BV,folder_title:'私有夹'},{ok:true,collected:true,bvid:BV,folder:'私有夹'},'video_collect','private-session'],
 ['bili_follow_creator_manual',{bvid:BV},{ok:true,action:'follow',bvid:BV,uid:4242},'video_follow','private-session'],
 ['bili_unfollow_creator_manual',{uid:4242},{ok:true,action:'unfollow',uid:4242},'video_unfollow','private-session'],
 ['bili_comment_manual',{bvid:BV,text:'已提交文字'},{ok:true,action:'comment',bvid:BV,receipt:{success:true,rpid_str:'987654321012345678'}},'video_comment','public-event'],
 ['bili_comment_manual',{bvid:BV,text:'已提交文字',rpid:123,root:123},{ok:true,action:'reply',bvid:BV,receipt:{success:true,rpid_str:'987654321012345679'}},'comment_reply','public-event'],
 ['bili_dynamic_comment_manual',{dynamic_id:'123456789012345678',text:'已提交文字'},{ok:true,dynamicId:'123456789012345678',sentRpid:'987654321012345678',targetRpid:'',root:''},'dynamic_comment','public-event']
])test('owner verified action retains nature and independent scope: '+action,async t=>{
 const f=fixture(t);let sends=0
 const m=mainFeelingFixture(t,f,{dm:{platform:true,onPublicReflection:()=>({ok:true}),dispatch:async(name,args,{beforeDispatch})=>{assert.equal(beforeDispatch(name,args),true);sends++;return JSON.stringify(receipt)}}})
 m.claim('主人私下委托内容');const raw=await m.manual(tool,{...args,reason:'私下动机',confirm:true}),r=typeof raw==='string'?JSON.parse(raw):raw
 assert.equal(r.ok,true,JSON.stringify(r));assert.ok(r.observation_ref,JSON.stringify(r));assert.equal(sends,1)
 const rows=()=>f.g.decay().data.episodes.filter(e=>e.kind==='action');assert.equal(rows().length,1);assert.equal(rows()[0].action,action);assert.equal(rows()[0].visibility,visibility)
 if(visibility==='public-event')assert.match(rows()[0].text,/提交/)
 assert.doesNotMatch(JSON.stringify(rows()),/主人私下委托内容|私下动机|已提交文字|私有夹|987654321012345678|4242/)
 assert.equal((await m.feel({observation_ref:r.observation_ref,emotion_imprint:0})).ok,true);assert.equal(rows()[0].emotionImprint,0);assert.equal(m.state.snapshot().history.length,0)
 assert.equal(Boolean(f.g.recentPublicActionContext({accountTag:A}).length),visibility==='public-event')
 assert.equal((await m.feel({observation_ref:r.observation_ref,emotion_imprint:.6})).duplicate,true)
})
for(const mode of ['missing-id','wrong-bv','switch','old-turn','unclaimed','admission-failure'])test('owner non-DM source cannot fabricate or replay imprint: '+mode,async t=>{
 const f=fixture(t);let sends=0,m
 m=mainFeelingFixture(t,f,{dm:{platform:true,dispatch:async(name,args,{beforeDispatch})=>{assert.equal(beforeDispatch(name,args),true);sends++;if(mode==='switch')m.bump();return {ok:true,action:'comment',bvid:mode==='wrong-bv'?'BV9999999999':BV,receipt:{success:true,...(mode==='missing-id'?{}:{rpid_str:'1234567890'})}}},onAdmission:(coordinator,...args)=>{if(mode==='admission-failure')throw Error('test fault');return coordinator.recordEvents(...args)}}})
 if(mode!=='unclaimed')m.claim('请发表这条评论');const raw=await m.manual('bili_comment_manual',{bvid:BV,text:'测试内容',confirm:true}),r=typeof raw==='string'?JSON.parse(raw):raw
 assert.equal(sends,mode==='unclaimed'?0:1);assert.equal(Boolean(r.observation_ref),mode==='old-turn',JSON.stringify(r))
 if(mode==='old-turn'){m.end();m.claim('下一轮');assert.equal((await m.feel({observation_ref:r.observation_ref,emotion_imprint:0})).ok,false)}
 const rows=f.g.decay().data.episodes.filter(e=>e.kind==='action');assert.equal(rows.length,mode==='old-turn'?1:0);assert.ok(rows.every(e=>e.emotionImprint===undefined))
})
for(const [taskArgs,receipt,action,visibility] of [
 [{type:'like_video',bvid:BV,ownerAuthorized:true},{ok:true,liked:true,bvid:BV},'video_like','private-session'],
 [{type:'collect_video',bvid:BV,folderTitle:'私有夹',ownerAuthorized:true},{ok:true,collected:true,bvid:BV,folder:'私有夹'},'video_collect','private-session'],
 [{type:'follow_creator',bvid:BV,ownerAuthorized:true},{ok:true,action:'follow',bvid:BV,uid:4242},'video_follow','private-session'],
 [{type:'unfollow_creator',uid:'4242',ownerAuthorized:true},{ok:true,action:'unfollow',uid:4242},'video_unfollow','private-session'],
 [{type:'comment_video',bvid:BV,text:'委托发表内容',ownerAuthorized:true},{ok:true,action:'comment',bvid:BV,receipt:{success:true,rpid_str:'1234567890'}},'video_comment','public-event'],
 [{type:'search_videos',topic:'私下搜索主题'},{keyword:'私下搜索主题',count:0,videos:[]},'read_public_search','private-session'],
 [{type:'inspect_creator_videos',uid:'4242'},{uid:4242,count:0,videos:[]},'todo_read','private-session'],
 [{type:'inspect_my_space'},{uid:1234,count:0,videos:[]},'todo_read','private-session']
])test('owner real nonvisual TODO exact completion: '+taskArgs.type,async t=>{
 const f=fixture(t),todos=createOwnerTodoEngine({dataDir:f.dir,now:()=>f.clock});const task=todos.add({...taskArgs,title:'测试真实待办'},{source:'owner'}).item;assert.ok(task)
 let calls=0;const m=mainFeelingFixture(t,f,{todoEngine:todos,dm:{platform:true,dispatch:async(name,args,options)=>{if(taskArgs.ownerAuthorized)assert.equal(options.beforeDispatch(name,args),true);calls++;return JSON.stringify(receipt)}}})
 m.claim('执行待办');const r=await m.executeTodo(task.id),v=r.result?.data;assert.equal(r.ok,true,JSON.stringify(r));assert.ok(v?.observation_ref,JSON.stringify(r));assert.equal(calls,1)
 const rows=()=>f.g.decay().data.episodes.filter(e=>e.kind==='action');assert.equal(rows().length,1);assert.equal(rows()[0].action,action);assert.equal(rows()[0].visibility,visibility);const expected=verifiedLifeActionEvent(verifiedOwnerTodoActionProof({task,completed:r,accountTag:A,accountUid:'1234'}));assert.ok(expected);const {id,key,...rest}=rows()[0];assert.equal(key,expected.key);assert.equal(id,'e-'+createHash('sha256').update(expected.key).digest('hex').slice(0,18));assert.doesNotMatch(JSON.stringify(rest),/私下搜索主题|4242|私有夹|委托发表内容/)
 assert.equal((await m.feel({observation_ref:v.observation_ref,emotion_imprint:0})).ok,true);assert.equal(rows()[0].emotionImprint,0);assert.equal(Boolean(f.g.recentPublicActionContext({accountTag:A}).length),visibility==='public-event')
})
for(const engine of ['json','sqlite'])test('owner session-scoped action retains original scope and E over portable restore: '+engine,t=>{
 const f=fixture(t),proof=verifiedOwnerPlatformActionProof({target:{tool:'bili_video_like_manual',args:{bvid:BV}},row:{ok:true,liked:true,bvid:BV},executionId:'test-execution',accountTag:A,at:T}),event=verifiedLifeActionEvent(proof)
 assert.equal(f.g.recordEvents([event]).added,1);if(engine==='sqlite')assert.equal(f.migrate().ok,true)
 const old=createLifeMemoryBackup(f.dir),name='life-memory/episodic.json',data=JSON.parse(old.files[name]),row=data.episodes.find(e=>e.key===event.key);assert.equal(row.visibility,'private-session');row.visibility='public-event'
 const bad=backupEdit(old,name,JSON.stringify(data)),opts={event,ownerSession:true,isCurrent:()=>true}
 assert.equal(f.g.inspectActionImprintSource({...opts,ownerSession:false}),null);assert.equal(f.g.recordActionImprint({...opts,emotionImprint:0}).ok,true)
 restoreLifeMemoryBackup(f.dir,bad);f.reopen();const saved=f.g.decay().data.episodes.find(e=>e.key===event.key);assert.equal(saved.visibility,'private-session');assert.equal(saved.emotionImprint,0);assert.equal(f.g.recentPublicActionContext({accountTag:A}).length,0)
})
test('owner skim TODO remains a real read rather than a visual observation',async t=>{
 const f=fixture(t),todos=createOwnerTodoEngine({dataDir:f.dir,now:()=>f.clock}),task=todos.add({type:'watch_video',bvid:BV,viewDepth:'skim',title:'略看测试'},{source:'owner'}).item
 const m=mainFeelingFixture(t,f,{todoEngine:todos,dm:{platform:true,watchResult:{ok:true,action:'watch',bvid:BV,viewDepth:'skim',info:{bvid:BV,title:'略看资料'}},dispatch:()=>assert.fail('unexpected external write')}})
 m.claim('请略看资料');const r=await m.executeTodo(task.id);assert.equal(r.ok,true,JSON.stringify(r));const v=r.result.data;assert.equal(v.observation_ref_scope,'action',JSON.stringify(v));assert.ok(v.observation_ref)
 assert.equal((await m.feel({observation_ref:v.observation_ref,emotion_imprint:.4})).ok,true);const rows=f.g.decay().data.episodes;assert.equal(rows.filter(e=>e.kind==='watch').length,0);assert.equal(rows.find(e=>e.kind==='action').action,'todo_read')
})

// Real registered host read, original MCP dispatch/coalescer, Coordinator and
// same-turn model-facing tool result. The only fake is the external response.
const directReadCases=[
 ['bili_search',{keyword:'私下主题'},{keyword:'私下主题',count:0,videos:[]},'read_public_search'],
 ['bili_video_info',{bvid:BV},{bvid:BV,title:'实际资料'},'read_video_metadata'],
 ['bili_user_videos',{uid:4242},{uid:4242,page:1,count:0,videos:[]},'inspect_public_person'],
 ['bili_comments',{bvid:BV},{bvid:BV,count:1,comments:[{content:'讨论正文'}]},'review_public'],
 ['bili_comment_thread',{bvid:BV,root:123},{bvid:BV,root:'123',root_comment:{rpid:'123',content:'讨论正文'},replies:[],pages_read:1,target_found:false},'review_public'],
 ['bili_danmaku',{bvid:BV},{bvid:BV,count:1,danmakus:[{text:'讨论正文',time:1}]},'review_public'],
 ['bili_user_dynamics',{uid:4242},{ok:true,uid:'4242',count:1,visibility:'anonymous-public',dynamics:[{authorUid:'4242',dynamicId:'1234567890',text:'讨论正文'}]},'inspect_public_person']
]
const directView=raw=>typeof raw==='string'?JSON.parse(raw):raw
for(const [tool,args,receipt,action] of directReadCases)test('owner direct fresh registered read: '+tool,async t=>{
 const f=fixture(t);let reads=0
 const m=mainFeelingFixture(t,f,{dm:{platform:true,directRead:true,dispatch:async(name,_args,options)=>{assert.equal(name,tool);assert.equal(options?.onFreshRead,undefined);reads++;return JSON.stringify(receipt)}}})
 m.claim('主人私下请求');const raw=await m.manual(tool,args),r=directView(raw)
 assert.equal(typeof raw,'string');assert.ok(r.observation_ref,JSON.stringify(r));assert.equal(r.observation_ref_scope,'action');assert.equal(reads,1)
 const rows=()=>f.g.decay().data.episodes.filter(e=>e.kind==='action');assert.equal(rows().length,1);assert.equal(rows()[0].action,action);assert.equal(rows()[0].visibility,'private-session')
 // An opaque hash can coincidentally contain the decimal UID used by the
 // fixture. Check both digest identities first, then check every remaining
 // stored field for raw UID or sensitive text (including unexpected fields).
 const {id:memoryId,key,...stored}=rows()[0]
 assert.match(key,/^life-action:aaaaaaaaaaaaaaaa:[a-f0-9]{32}$/)
 assert.equal(memoryId,'e-'+createHash('sha256').update(key).digest('hex').slice(0,18))
 assert.doesNotMatch(JSON.stringify(stored),/私下主题|实际资料|4242|讨论正文|主人私下请求/)
 assert.equal((await m.feel({observation_ref:r.observation_ref,emotion_imprint:0})).ok,true);assert.equal(rows()[0].emotionImprint,0);assert.equal(m.state.snapshot().history.length,0);assert.equal(f.g.recentPublicActionContext({accountTag:A}).length,0)
})
for(const mode of ['cache','failure','partial','mismatch','unclaimed','switch','admission-failure','old-turn','disabled'])test('owner direct read preserves original result and source boundary: '+mode,async t=>{
 const f=fixture(t);let reads=0,m
 const receipt=mode==='failure'?{ok:false,error:'读取失败'}:mode==='mismatch'?{bvid:'BV9999999999',title:'不同目标'}:mode==='partial'?{bvid:BV,count:1,comments:[{content:'部分'}],error:'部分读取失败'}:{bvid:BV,title:'实际资料'}
 const tool=mode==='partial'?'bili_comments':'bili_video_info'
 m=mainFeelingFixture(t,f,{dm:{platform:true,directRead:true,dispatch:async()=>{reads++;if(mode==='switch')m.bump();return JSON.stringify(receipt)},onAdmission:(coordinator,...args)=>{if(mode==='admission-failure')throw Error('test fault');return coordinator.recordEvents(...args)}}})
 if(mode!=='unclaimed')m.claim();if(mode==='disabled')f.cfg.emotionSystemEnabled=false
 const raw=await m.manual(tool,{bvid:BV}),r=directView(raw),hasRef=['cache','old-turn'].includes(mode)
 assert.equal(Boolean(r.observation_ref),hasRef,JSON.stringify(r));assert.equal(reads,1)
 if(mode==='switch')assert.equal(r.ok,false);else if(!hasRef)assert.equal(raw,JSON.stringify(receipt))
 if(mode==='cache'){m.end();m.claim();const second=await m.manual(tool,{bvid:BV});assert.equal(second,JSON.stringify(receipt));assert.equal(reads,1);f.time(f.clock+41000);const third=directView(await m.manual(tool,{bvid:BV}));assert.ok(third.observation_ref);assert.notEqual(third.observation_ref,r.observation_ref);assert.equal(reads,2)}
 if(mode==='old-turn'){m.end();m.claim();assert.equal((await m.feel({observation_ref:r.observation_ref,emotion_imprint:0})).ok,false)}
 const rows=f.g.decay().data.episodes.filter(e=>e.kind==='action');assert.equal(rows.length,mode==='cache'?2:mode==='old-turn'||mode==='disabled'?1:0);assert.ok(rows.every(e=>e.emotionImprint===undefined))
})

for(const [name,args,row] of [
 ['bili_search',{keyword:'原主题'},{keyword:'不同主题',count:0,videos:[]}],
 ['bili_user_videos',{uid:4242},{uid:4242,page:2,count:0,videos:[]}],
 ['bili_user_dynamics',{uid:4242},{ok:true,uid:'4242',count:0,visibility:'anonymous-public',dynamics:[],status:'empty-unverified'}],
 ['bili_user_dynamics',{uid:4242},{ok:true,uid:'4242',count:1,visibility:'anonymous-public',dynamics:[{authorUid:'4243'}]}],
 ['bili_comment_thread',{bvid:BV,root:123},{bvid:BV,root:'124',replies:[]}],
 ['bili_danmaku',{bvid:BV},{bvid:BV,count:2,danmakus:[]}]
])test('owner direct read preserves result without mismatched proof: '+name,async t=>{
 const f=fixture(t),m=mainFeelingFixture(t,f,{dm:{platform:true,directRead:true,dispatch:async()=>JSON.stringify(row)}})
 m.claim();assert.equal(await m.manual(name,args),JSON.stringify(row));assert.equal(f.g.decay().data.episodes.length,0)
})
for(const mode of ['switch','new-turn','forgotten'])test('owner direct read rechecks after authority admission: '+mode,async t=>{
 const f=fixture(t);let m
 m=mainFeelingFixture(t,f,{dm:{platform:true,directRead:true,dispatch:async()=>JSON.stringify({bvid:BV,title:'实际资料'}),onAdmission:async(coordinator,...args)=>{
  const result=await coordinator.recordEvents(...args)
  if(mode==='switch')m.bump();else if(mode==='new-turn'){m.end();m.claim('下一轮')}else f.time(f.clock+400*86400000)
  return result
 }}})
 m.claim();const r=directView(await m.manual('bili_video_info',{bvid:BV}));assert.equal(r.observation_ref,undefined);if(mode==='switch')assert.equal(r.ok,false);else assert.equal(r.bvid,BV)
 assert.ok(f.g.decay().data.episodes.every(e=>e.emotionImprint===undefined))
})

test('owner direct read preserves exact decimal IDs and original JSON text',async t=>{
 const f=fixture(t),raw=' { "bvid": "'+BV+'", "count":1,"comments":[{"rpid":9007199254740993,"mid":9007199254740995,"content":"讨论正文"}] }\n'
 const m=mainFeelingFixture(t,f,{dm:{platform:true,directRead:true,dispatch:async()=>raw}});m.claim()
 const view=await m.manual('bili_comments',{bvid:BV}),v=JSON.parse(view)
 assert.ok(v.observation_ref);assert.equal(view.slice(0,view.lastIndexOf(',"observation_ref":'))+'}\n',raw)
 assert.ok(view.includes('9007199254740993')&&view.includes('9007199254740995'))
 assert.equal((await m.feel({observation_ref:v.observation_ref,emotion_imprint:.5})).ok,true)
})

test('SQLite grouped actual observation admission and exact zero imprint use the local writer without mixing receipts',{skip:!DatabaseSync},t=>{
 const f=fixture(t);const first=f.observation(1);assert.equal(f.migrate().ok,true)
 const q={domain:'main-session',role:'owner',ids:[id(1)]};assert.equal(f.g.semanticCandidates(q).length,1)
 const db=new DatabaseSync(join(f.dir,'life-memory',EPISODIC_SQLITE_FILE)),proto=Object.getPrototypeOf(db.prepare('SELECT 1'));db.close();const iterate=proto.iterate;let scans=0
 proto.iterate=function(...args){if(this.sourceSQL==='SELECT id,position,body FROM episodic_rows ORDER BY position')scans++;return iterate.apply(this,args)}
 try{
  const second=f.observation(2);assert.equal(scans,0)
  assert.equal(f.record(second,{emotionImprint:0}).ok,true);assert.equal(scans,0)
  assert.equal(f.record(second,{emotionImprint:.9}).duplicate,true);assert.equal(scans,0)
  assert.equal(f.record(first,{emotionImprint:.4,isCurrent:()=>false}).ok,false);assert.equal(scans,0)
 }finally{proto.iterate=iterate}
 const saved=readAuthoritativeEpisodicSnapshot(join(f.dir,'life-memory','episodic.json')).snapshot
 assert.equal(saved.episodes.length,1);const [root,child]=expandVideoObservationGroups(saved.episodes)
 assert.equal(root.id,id(1));assert.equal(root.emotionImprint,undefined);assert.equal(root.emotionObservation,undefined)
 assert.equal(child.id,id(2));assert.equal(child.emotionImprint,0);assert.equal(child.emotionObservation.mood,'curious')
 f.reopen();assert.equal(f.recall(2).historicalFeeling.mood,'curious');assert.equal(f.recall(1).historicalFeeling,undefined)
})

// Non-social public Life continuation: a verified read can inform current
// mood without requiring a fresh visual receipt or a social interaction.
for(const mode of ['normal','primary','omit','malformed','invalid','switch','disable','disabled','both','imprint-only','action-feeling','action-and-imprint','bad-action-ref','lost-action-source','late-action-switch','late-action-disabled'])test('non-social continuation reaches the unified current emotional ledger: '+mode,async t=>{
 const f=fixture(t),cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);f.switch(account)
 if(mode==='disabled')f.cfg.emotionSystemEnabled=false
 const store=createLifeOpportunities({stateDir:f.dir,getCredential:()=>cred,getInterestEvidence:()=>[{source:'interest-milestone',topic:'视频创意',stage:'growing',bvid:BV,at:new Date(T-60000).toISOString(),evidenceCount:4,evidenceDays:3}],now:()=>f.clock})
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock,isEnabled:()=>f.cfg.emotionSystemEnabled})
 let calls=0,generation=1,updates=0,actionEvent,imprints=0
 const {createLifeDecisionTrace}=await import('../lib/life-decision-trace.mjs')
 const traces=createLifeDecisionTrace({dataDir:f.dir,getAccountTag:f.account,now:()=>f.clock})
 const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>f.clock,getConfig:()=>f.cfg,getTodos:()=>[],getLifeAccountTag:f.account,getLifeAccountGeneration:()=>generation,
  getLifeState:()=>state.snapshot({includeHistory:false}),
  beginDecisionTrace:o=>{const trace=traces.begin(o);for(let i=0;i<96;i++)trace.step('candidate-detail',{kind:'video-observation-menu',code:'offered'});return trace},
  getLifeOpportunities:()=>store.list(),getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  recordOpportunityDecision:(...a)=>store.decide(...a),beginInspectedOpportunity:(...a)=>store.beginInspectedOpportunity(...a),executeOpportunityRead:async()=>({ok:true,bvid:BV,title:'真实公开视频'}),
  pauseLifeExploration:(...a)=>store.pauseExploration(...a),
  onVerifiedRead:proof=>{actionEvent=verifiedLifeActionEvent(proof);assert.ok(actionEvent);assert.equal(f.g.recordEvents([actionEvent]).added,1);return Object.defineProperty({ok:true},'actionEvent',{value:actionEvent})},
  inspectActionImprintSource:opts=>mode==='lost-action-source'&&calls===2?null:f.g.inspectActionImprintSource(opts),
  recordActionImprint:opts=>{imprints++;return f.g.recordActionImprint(opts)},
  recordLifePrivateFeeling:({scope,generation:epoch,feeling,eventKey,isCurrent})=>{assert.equal(scope,account);assert.equal(epoch,generation);assert.ok(isCurrent());updates++;return state.update({...feeling,eventKey,source:'life-reflection'})},
  invokeModel:async prompt=>{
   calls++
   if(calls===1){
    return JSON.stringify({action:'inspect_opportunity',id:store.list()[0].id,...(mode==='primary'?{mood_update:{mood:'curious',intensity:2}}:{})})
   }
   assert.ok(calls===2||mode==='invalid'&&calls===3)
   if(mode==='disabled')assert.doesNotMatch(prompt,/【可选当前模拟感受】/)
   else{assert.match(prompt,/【可选当前模拟感受】/);assert.match(prompt,/完全不需要发生社交或关系变化/);assert.doesNotMatch(prompt,/【可选同次观察感受】/)}
   if(mode==='switch'){generation++;f.switch(B);f.switch(account)}
   if(mode==='disable')f.cfg.emotionSystemEnabled=false
   const source=prompt.split('【本轮已独立核验的实际行动】')[1]?.split('\n')[0]
   const ref=source?JSON.parse(source).observation_ref:'unoffered'
   if(mode==='late-action-switch')generation++
   if(mode==='late-action-disabled')f.cfg.emotionSystemEnabled=false
   if(['action-feeling','action-and-imprint','bad-action-ref','lost-action-source','late-action-switch','late-action-disabled'].includes(mode))
    return JSON.stringify({action:'stop',observation_feelings:[{observation_ref:mode==='bad-action-ref'?'missing':ref,mood:'curious',intensity:2,...(mode==='action-and-imprint'?{emotion_imprint:.4}:{})}]})
   return JSON.stringify({action:mode==='invalid'?'not_a_real_action':'stop',
    ...(['omit','primary','imprint-only','disabled'].includes(mode)?{}:{mood_update:mode==='malformed'?{mood:'warm',intensity:99}:{mood:'curious',intensity:2}}),
    ...(['both','imprint-only'].includes(mode)?{observation_feelings:[{observation_ref:ref,emotion_imprint:.6}]}:{})})
  },executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true})
 assert.equal(calls,mode==='invalid'?3:2,JSON.stringify(result))
 const accepted=['normal','primary','action-feeling','action-and-imprint'].includes(mode)
 assert.equal(updates,accepted?1:0,JSON.stringify(result))
 assert.equal(state.snapshot().history.filter(x=>x.source==='life-reflection').length,accepted?1:0)
 assert.equal(state.snapshot().history.filter(x=>x.source==='video-model').length,0)
 assert.equal(imprints,['imprint-only','action-and-imprint'].includes(mode)?1:0)
 if(mode.startsWith('action-'))assert.ok(traces.list().runs[0].thoughtFlow.events.some(x=>x.kind==='action-private-feeling'&&x.code==='recorded'))
 if(['normal','omit','malformed','both','imprint-only'].includes(mode)){const codes=traces.list().runs[0].thoughtFlow.events.filter(x=>x.kind==='continuation-private-feeling').map(x=>x.code);assert.deepEqual(codes,['offered',mode==='normal'?'recorded':mode==='omit'?'omitted':mode==='imprint-only'?'observation-route':'format-rejected'])}
 if(accepted){const reloaded=createEmotionalState({dataDir:f.dir,now:()=>f.clock});assert.equal(reloaded.snapshot().history[0].mood,'curious');assert.equal(reloaded.snapshot().history[0].intensity,2)}
})

test('主会话注册工具仅凭当前主人轮次和原次视觉回执给待决定原题附图',async t=>{
 const f=fixture(t),m=mainFeelingFixture(t,f),book=createLifeSkillLearning({stateDir:f.dir})
 f.cfg.visionEnabled=true
 const current=()=>true
 assert.ok(book.manage(A,{op:'studyPermission',key:'enabled',enabled:true,revision:0},current).ok)
 assert.ok(book.fromSession(A,{title:'绘制奶蛙',goal:'比较奶蛙轮廓',subject:'奶蛙'},'看看奶蛙',current).ok)
 const id='c'.repeat(32),file='storyboard-01.jpg',folder=join(f.dir,'vision-perception-captures',id)
 mkdirSync(folder,{recursive:true});writeFileSync(join(folder,file),Buffer.from([255,216,42,255,217]))
 const gallery=addLifeVideoGallery(f.dir,{account:A,bvid:BV,verified:true,at:Date.now(),analysis:'帽沿',captures:[{id,kind:'storyboard',images:[{file,times:[2,8,15]}]}]})
 assert.ok(gallery.ok)
 const original=mainViewObservation(f,1,{source:'main-session'})
 const video=attachVideoObservationReceipt({...original,info:{...original.info,title:'奶蛙的圣诞节'}},
   {...original.observationReceipt,visual:original.visual,visualGalleryId:gallery.id,memoryWrite:{status:'recorded',memoryId:original.observationReceipt.memoryId}})
 await m.execute(video)
 assert.equal(book.inspect(A).study.projects[0].frames,undefined)
 m.claim()
 const result=await m.execute(video)
 assert.match(result.study_material,/候选资料/)
 assert.ok(result.observation_ref)
 assert.equal(book.inspect(A).study.projects[0].frames[0].linkedFrom,'session')
 assert.doesNotMatch(JSON.stringify(result),/绘制奶蛙|linkedFrom/)
})
