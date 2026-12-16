// Exact history and offline model-protocol integration regression.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createLifeMemoryGateway,episodeHalfLife,preserveLiveSocialFeeling} from '../lib/life-memory-gateway.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {projectSharedVideoObservation,sharedVideoReadFailure} from '../lib/shared-video-observation.mjs'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {buildVideoPerceptionHandoff,projectVideoModelView,projectVideoRevisitModelView,projectVideoTodoModelView} from '../lib/video-perception-handoff.mjs'
import {registeredLifeTool,registeredLifeRead,executeRegisteredLifeRead} from '../lib/life-agent-read-runtime.mjs'
import {buildVideoEvidenceBundle} from '../lib/video-evidence-bundle.mjs'
import {verifyVideoFocusReview} from '../lib/video-focus-review.mjs'
import {buildVideoExplorationEvent} from '../lib/video-experience.mjs'
import {settleVerifiedVideoFeeling,attachVideoObservationReceipt,verifyEpisodeVideoVisual,freshVideoReplayId,freshVideoExperienceObservationId,mainSessionVideoFeelingSource,carryVideoObservationReceipt} from '../lib/life-episode-video-visual.mjs'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
import {createEmotionalState,parseVideoFeelingSignal} from '../lib/emotional-state.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {verifiedCompletedVideoTodo} from '../lib/life-video-episode-evidence.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
import {parseVideoFeelingDecision} from '../lib/life-continuation.mjs'
import {createLifeMemoryBackup,inspectLifeMemoryBackup,restoreLifeMemoryBackup,planMissingPublicEpisodes,previewPortableMemoryRepair,repairMissingPublicEpisodes} from '../lib/data-backup.mjs'
import {createLifeMemoryDetailStore} from '../lib/life-memory-details.mjs'
import {readAuthoritativeEpisodicSnapshot,createAuthoritativeEpisodicStorage} from '../lib/episodic-authority.mjs'
import {expandVideoObservationGroups,packVideoObservationGroups} from '../lib/video-memory-observation-groups.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
const A='a'.repeat(16),B='b'.repeat(16),BV='BV1234567890',T=Date.parse('2026-12-15T12:00:00Z')
const op=n=>n.toString(16).padStart(32,'0')
const id=n=>'e-'+createHash('sha256').update('video-explore:'+op(n)).digest('hex').slice(0,18)
const additional=[{mood:'sad',intensity:1}]
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'video-feeling-review-'));let clock=T,account=A,g;const events=[]
 const cfg={mainSessionMemoryEnabled:true,emotionSystemEnabled:true,masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerDailyLimit:24,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const open=()=>createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,now:()=>clock,getConfig:()=>cfg,admitMemoryDetails:({sourceProof})=>sourceProof?.testFixture===true,logger:{warn(){}}})
 g=open();t.after(()=>{g.close();rmSync(dir,{recursive:true,force:true})})
 const observation=(n,{source='bili-life',cached=false,metadataOnly=false,phase='global',memoryStatus='recorded',tag=account}={})=>{
  const info={ok:true,bvid:BV,title:'真实公开视频',duration:30},visual={ok:true,bvid:BV,status:cached?'cached':'analyzed',times:[2,8,15],image_source:'B站低清预览',description:'看到了场景变化'}
  const event=buildVideoExplorationEvent({bvid:BV,info,visual:metadataOnly?undefined:visual,source,accountTag:tag,operationId:op(n),at:clock})
  assert.ok(event);g.recordEvents([event]);events.push(event);clock+=1000
  const result={ok:true,bvid:BV,viewDepth:'standard',info,visual,videoEvidence:{bvid:BV,verifiedContent:true,sources:[{kind:'preview_frames',status:'sampled',timePointsMs:[2000,8000,15000]},{kind:'preview_visual_analysis',status:visual.status,timePointsMs:[2000,8000,15000]}]},perceptionHandoff:{video:{source:'low-resolution-preview',frameCount:3,frameTimesMs:[2000,8000,15000],modelDescription:'看到了实际的场景变化'}}}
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
for(const mode of ['normal','emotion-off','forget-during-decision'])test('ordinary Life actual prompt: '+mode,async t=>{
 const f=fixture(t),one=f.observation(1);assert.equal(f.record(one).ok,true);if(mode==='emotion-off')f.cfg.emotionSystemEnabled=false
 const r=f.retriever();let prompt='',calls=0
 const planner=createAutonomousPlanner({dataDir:f.dir,getConfig:()=>f.cfg,now:()=>f.clock,getLifeAccountTag:f.account,getTodos:()=>[],canLifeSearchPublicTopic:()=>true,
  getRecentLifeVideoMemory:o=>r.contextualVisualRecall(o),validateLifeVideoMemory:o=>r.validateContextualVisualRecall(o),
  invokeModel:async p=>{prompt=p;calls++;if(mode==='forget-during-decision')f.time(T+400*86400000);return JSON.stringify({action:'skip'})},executeRead:async()=>assert.fail('unexpected read'),updateTodo:()=>assert.fail('unexpected write'),reflect:async()=>assert.fail('unexpected reflection')})
 const result=await planner.tick({force:true});assert.equal(calls,1,JSON.stringify(result))
 const line=prompt.split('\n').find(s=>s.startsWith('{"recentLifeEpisodes"'));assert.ok(line)
 const rows=JSON.parse(line).recentVisualExperiences;assert.equal(rows.length,1);assert.equal(Boolean(rows[0].historicalFeeling),mode!=='emotion-off')
 if(mode!=='emotion-off')assert.deepEqual(rows[0].historicalFeeling.additionalFeelings,additional)
 assert.equal(result.result,mode==='forget-during-decision'?'decision-scope-changed':'voluntary-rest')
})

const feelingSignal={mood:'curious',intensity:2,additional_feelings:[{mood:'sad',intensity:1}]}
for(const mode of ['normal','omit','malformed','switch','disabled-during','history-failure','current-failure','cache'])test('actual Episode model to exact history and current mood: '+mode,async t=>{
 const f=fixture(t),cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);f.switch(account);f.cfg.visionEnabled=true
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock,isEnabled:()=>f.cfg.emotionSystemEnabled})
 const store=createLifeOpportunities({stateDir:f.dir,getCredential:()=>cred,getInterestEvidence:()=>[{source:'interest-milestone',topic:'视频创意',stage:'growing',bvid:BV,at:new Date(T-60000).toISOString(),evidenceCount:4,evidenceDays:3}],now:()=>f.clock})
 let calls=0,offers=0,updates=0,settles=0
 const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>f.clock,getConfig:()=>f.cfg,getTodos:()=>[],getLifeAccountTag:f.account,
  getLifeOpportunities:()=>store.list(),getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  recordOpportunityDecision:(...a)=>store.decide(...a),beginInspectedOpportunity:(...a)=>store.beginInspectedOpportunity(...a),executeOpportunityRead:async()=>({ok:true,bvid:BV,title:'真实公开视频'}),
  canLifeObserveVideo:()=>true,executeLifeVideoObservation:async()=>f.observation(1,{cached:mode==='cache'}),recordLifeVideoVisual:(...a)=>store.recordVideoVisual(...a),hasVerifiedLifeVideoVisual:(...a)=>store.hasVerifiedVideoVisual(...a),
  settleVideoObservationFeeling:opts=>{settles++;return settleVerifiedVideoFeeling({...opts,record:row=>mode==='history-failure'?{ok:false}:f.g.recordVideoObservationEmotion(row),update:row=>{updates++;if(mode==='current-failure')throw Error('test');return state.update(row)}})},
  invokeModel:async prompt=>{calls++;if(prompt.includes('【可选同次观察感受】'))offers++;
    if(calls===1)return JSON.stringify({action:'inspect_opportunity',id:store.list()[0].id})
    if(calls===2)return JSON.stringify({action:'observe_video',id:store.continuations()[0].id,bvid:BV,viewDepth:'standard'})
    if(mode==='switch')f.switch(B)
    if(mode==='disabled-during')f.cfg.emotionSystemEnabled=false
    return JSON.stringify({action:'stop',...(mode==='omit'||mode==='cache'?{}:{mood_update:mode==='malformed'?{mood:'curious',intensity:99}:feelingSignal})})},
  executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true});assert.equal(calls,3,JSON.stringify(result));assert.equal(offers,mode==='cache'?0:1)
 const history=['normal','current-failure'].includes(mode),current=mode==='normal'
 assert.equal(Boolean(f.recall(1)?.historicalFeeling),history)
 assert.equal(state.snapshot().history.some(x=>x.source==='video-model'),current)
 assert.equal(updates,history?1:0);assert.equal(settles,['normal','disabled-during','history-failure','current-failure'].includes(mode)?1:0)
 if(mode!=='switch')assert.match(result.continuation.reason,/^fish-chose-rest/)
 if(current){assert.deepEqual(f.recall(1).historicalFeeling.additionalFeelings,additional);assert.deepEqual(state.snapshot().history[0].additionalFeelings,additional)}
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
for(const mode of ['single','multiple','multiple-independent','multiple-invalid','cache','forget','wrong-account'])test('actual Episode focus model to precise feeling: '+mode,async t=>{
 const f=fixture(t),cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);f.switch(account);Object.assign(f.cfg,{visionEnabled:true,visionFrames:24})
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock,isEnabled:()=>f.cfg.emotionSystemEnabled})
 const store=createLifeOpportunities({stateDir:f.dir,getCredential:()=>cred,getInterestEvidence:()=>[{source:'interest-milestone',topic:'视频创意',stage:'growing',bvid:BV,at:new Date(T-60000).toISOString(),evidenceCount:4,evidenceDays:3}],now:()=>f.clock})
 let calls=0,reads=0,settled=[],offers=[]
 const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>f.clock,getConfig:()=>f.cfg,getTodos:()=>[],getLifeAccountTag:f.account,
  getLifeOpportunities:()=>store.list(),getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  recordOpportunityDecision:(...a)=>store.decide(...a),beginInspectedOpportunity:(...a)=>store.beginInspectedOpportunity(...a),executeOpportunityRead:async()=>({ok:true,bvid:BV,title:'真实公开视频'}),
  canLifeObserveVideo:()=>true,executeLifeVideoObservation:async args=>{reads++;return args.focusWindow?f.focus(reads,{...args.focusWindow,networkBudgetBytes:args.networkBudgetBytes,cached:mode==='cache'}):f.observation(reads)},recordLifeVideoVisual:(...a)=>store.recordVideoVisual(...a),recordLifeVideoFocus:(...a)=>store.recordVideoFocus(...a),hasVerifiedLifeVideoVisual:(...a)=>store.hasVerifiedVideoVisual(...a),
  settleVideoObservationFeeling:opts=>{settled.push(opts.result.observationReceipt.observationId);return settleVerifiedVideoFeeling({...opts,record:row=>f.g.recordVideoObservationEmotion(row),update:row=>state.update(row)})},
  invokeModel:async prompt=>{calls++;if(prompt.includes('【可选同次观察感受】'))offers.push(calls)
   if(calls===1)return JSON.stringify({action:'inspect_opportunity',id:store.list()[0].id})
   if(calls===2)return JSON.stringify({action:'observe_video',id:store.continuations()[0].id,bvid:BV,viewDepth:'standard'})
   if(calls===3){const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]),tool=menu.find(x=>x.action==='focus_video');assert.ok(tool);const targets=mode.startsWith('multiple')?[tool.candidates[0],tool.candidates.at(-1)]:[tool.candidates[1]||tool.candidates[0]];return JSON.stringify({action:'focus_video',id:tool.id,bvid:BV,focusTargets:targets.map(c=>({atSeconds:c.atSeconds,durationSeconds:5}))})}
   const offered=prompt.includes('【可选同次观察感受】');if(mode.startsWith('multiple')){
    assert.match(prompt,/【可选多观察感受】/);const refs=[...prompt.matchAll(/"observation_ref":"([a-f0-9]{32})"/g)].map(x=>x[1]);assert.equal(refs.length,2);
    if(mode==='multiple-independent')return JSON.stringify({action:'stop',observation_feelings:[{observation_ref:refs[1],mood:'warm',intensity:1,emotion_imprint:.8},{observation_ref:refs[0],emotion_imprint:.4}]});
    if(mode==='multiple-invalid')return JSON.stringify({action:'stop',observation_feelings:[{observation_ref:refs[0],mood:'warm',intensity:1},{observation_ref:refs[0],emotion_imprint:.3},{observation_ref:'stale',emotion_imprint:1},{observation_ref:refs[1],emotion_imprint:2}]});
   }if(offered){assert.match(prompt,/新鲜局部画面/);assert.match(prompt,/局部画面中出现了新的手工纸飞机/)}
   if(mode==='forget')f.time(T+400*86400000);if(mode==='wrong-account')f.switch(B)
   return JSON.stringify({action:'stop',...(offered?{mood_update:feelingSignal}:{})})},executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true});assert.equal(calls,4,JSON.stringify(result));assert.equal(reads,mode.startsWith('multiple')?3:2,JSON.stringify(result))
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

for(const engine of ['json','sqlite'])test('strict missing-row repair restores only the unchanged original observation, not a later feeling: '+engine,t=>{
 const f=fixture(t);f.time(Date.now()-10000)
 writeFileSync(join(f.dir,'character-identity.json'),JSON.stringify({version:1,id:'11111111-1111-4111-8111-111111111111',createdAt:1}))
 mkdirSync(join(f.dir,'detail-protection'),{recursive:true});writeFileSync(join(f.dir,'detail-protection','revocations-v1.json'),JSON.stringify({version:1,ids:[]}))
 f.observation(1);assert.equal(f.record(f.observation(2)).ok,true);f.focus(3)
 if(engine==='sqlite')f.migrate()
 const backup=createLifeMemoryBackup(f.dir),file=join(f.dir,'life-memory','episodic.json'),snapshot=readAuthoritativeEpisodicSnapshot(file).snapshot
 const rows=expandVideoObservationGroups(snapshot.episodes),original=rows.find(e=>e.id===id(1)),changed=rows.find(e=>e.id===id(2));assert.ok(changed.emotionObservation)
 const next={...snapshot,episodes:packVideoObservationGroups(rows.filter(e=>e.id!==id(1)&&e.id!==id(2)))}
 createAuthoritativeEpisodicStorage(file).replace(next)
 const current=createLifeMemoryBackup(f.dir),options={sameCharacter:true,accountTag:A,now:Date.now()},plan=planMissingPublicEpisodes(current,backup,options)
 assert.deepEqual(plan.rows.map(e=>e.id),[id(1)],plan.reason);assert.deepEqual({...plan.rows[0]},{...original})
 const preview=previewPortableMemoryRepair(current,backup,'scope',options);assert.equal(preview.missingEpisodes,1)
 assert.equal(repairMissingPublicEpisodes(f.dir,backup,options,preview.revision,'scope'),1)
 f.reopen();assert.ok(f.recall(1));assert.equal(f.recall(2),undefined);assert.ok(f.recall(3));
 const after=createLifeMemoryBackup(f.dir);for(const path of Object.keys(current.files).filter(p=>p.startsWith('life-memory/archive/')))assert.equal(after.files[path],current.files[path])
 assert.equal(planMissingPublicEpisodes(after,backup,options).rows.length,0)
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
function mainFeelingFixture(t,f,{todoEngine=null,executeTodo}={}){
 let mountedTodo
 const handlers=new Map(),tools=new Map(),hostTools=new Map(),chat=[];let epoch=1,turn=0,persona=true
 const agent={id:'room1',session:{id:'room1',snapshotEvents:()=>[]},ctx:{on:(n,h)=>{handlers.set(n,h);return()=>handlers.delete(n)},systemPrompt:{section:()=>()=>{},context:()=>()=>{}},tools:{register:s=>{tools.set(s.name,s);return()=>{}}}}}
 const cfg=Object.assign(f.cfg,{mainSessionId:'room1',dmOwnerUid:'42'})
 const memory=createLongTermMemory({dataDir:f.dir,agents:{get:()=>agent},getConfig:()=>cfg,defineTool:x=>x,captureRecallObservation:()=>({accountTag:f.account(),epoch}),getTodoEngine:()=>todoEngine,runTodo:(...args)=>mountedTodo(...args),onOwnerEmotion:x=>{chat.push(x);return {ok:true}}})
 memory.start();t.after(()=>memory.stop())
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock}),policy={mode:'autonomous-life',revision:1}
 const ctx={ctx:{tools:{register:s=>hostTools.set(s.name,s)}},defineTool:x=>x,instanceWork:{enter:()=>()=>{}},registeredLifeTool,registeredLifeRead,executeRegisteredLifeRead,isPrivateSessionRead:()=>false,platformReady:()=>true,integrationAvailable:()=>true,sessionIntegration:{getCapabilities:()=>({persona})},getSessionIntegration:()=>policy,accountBinding:{generation:()=>epoch,status:()=>({blocked:false})},trustedLifeAccountTag:f.account,refreshCfg:()=>{},cfg,longTermMemory:memory,projectVideoModelView,projectVideoRevisitModelView,projectVideoTodoModelView,verifiedCompletedVideoTodo,runOwnerTodoWithFollowup:executeTodo,mainSessionVideoFeelingSource,settleVerifiedVideoFeeling,lifeMemory:f.g,emotionalState:state}
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8').replaceAll('\r\n','\n'),a=source.indexOf('  const textOutput ='),b=source.indexOf("  tool({\n    name: 'bili_whoami'",a),c=source.indexOf('  const captureManualOwnerTurn='),d=source.indexOf('  const callOwnerManual=',c),e=source.indexOf('  const settleVideoObservationFeeling='),end=source.indexOf('  const readSharedVideoObservation=',e)
 assert.ok(a>=0&&b>a&&c>=0&&d>c&&e>=0&&end>e)
 runInNewContext(source.slice(a,b)+source.slice(c,d)+source.slice(e,end)+'\nglobalThis.register=tool;globalThis.mountedTodo=runMainSessionTodo',ctx)
 mountedTodo=ctx.mountedTodo
 for(const name of ['bili_watch_video','bili_life_consider_video','bili_video_revisit_moment'])ctx.register({name,execute:args=>args.result})
 const claim=()=>{const message={role:'user',id:'turn-'+(++turn),content:'看看这段视频吧'};handlers.get('agent/inbox/inserted')({message});handlers.get('agent/inbox/claimed')({message,turn})}
 const execute=(result,name='bili_watch_video',exec={agent})=>hostTools.get(name).execute({result},exec)
 const feel=(args,exec={agent})=>tools.get('dafeiyu_feel').execute(args,exec)
 return {claim,execute,feel,state,chat,agent,executeTodo:(id,exec={agent})=>tools.get('dafeiyu_todo_execute').execute({id},exec),bump:()=>epoch++,end:()=>handlers.get('session/event')(agent.session,{type:'turn/end',data:{turn}}),persona:v=>persona=v}
}
function mainViewObservation(f,n,options={}){
 const original=f.observation(n,options),evidence=buildVideoEvidenceBundle({bvid:BV,info:original.info,visual:original.visual})
 return carryVideoObservationReceipt(original,{...original,action:'watch',videoEvidence:evidence,perceptionHandoff:buildVideoPerceptionHandoff({bvid:BV,depth:'standard',info:original.info,visual:original.visual,evidence,timeline:{schema:'life-video-perception-timeline/v1',bvid:BV,anchors:[]}})})
}
test('main Session: direct private watch and two same-BV observations keep independent feelings and ordinary chat',async t=>{
 const f=fixture(t),m=mainFeelingFixture(t,f);m.claim()
 const a=await m.execute(mainViewObservation(f,1,{source:'main-session'})),b=await m.execute(mainViewObservation(f,2,{source:'main-session'}))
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
for(const mode of ['normal','skim','omit','duplicate','old-ref','cache','no-receipt','switch','emotion-off','forgotten','settlement-failure','terminal','legacy-parent','switch-parent-admission'])test('same-cycle search children exact feeling: '+mode,async t=>{
 const {createOwnerTodoEngine}=await import('../lib/owner-todos.mjs')
 const {createLifeMemoryCoordinator}=await import('../lib/life-memory-coordinator.mjs')
 const {verifiedLifeActionEvent}=await import('../lib/life-action-memory.mjs')
 const f=fixture(t),cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);f.switch(account);f.cfg.visionEnabled=true
 const todos=createOwnerTodoEngine({dataDir:f.dir,now:()=>f.clock}),store=createLifeOpportunities({stateDir:f.dir,getCredential:()=>cred,now:()=>f.clock})
 const state=createEmotionalState({dataDir:f.dir,now:()=>f.clock,isEnabled:()=>f.cfg.emotionSystemEnabled})
 const parent=todos.add({type:'search_videos',topic:'公开音乐',title:'了解公开音乐'},{source:'owner'}).item
 assert.ok(parent);let children=[],calls=0,reads=0,videoSettles=0,actionSettles=0,generation=1,parentRef='',childRef=''
 const proofs=[]
 const coordinator=createLifeMemoryCoordinator({dataDir:f.dir,memoryGateway:f.g,lifeReflection:{addEvents:()=>({ok:true})},getAccountTag:f.account,getAccountEpoch:()=>generation,now:()=>f.clock})
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8').replaceAll('\r\n','\n')
 const begin=host.indexOf('  const rememberVerifiedLifeAction=async proof=>{'),end=host.indexOf('  // One-time per bound account migration',begin)
 assert.ok(begin>=0&&end>begin)
 const remember=runInNewContext(host.slice(begin,end)+'\nrememberVerifiedLifeAction',{verifiedLifeActionEvent,trustedLifeAccountTag:f.account,lifeMemoryCoordinator:coordinator})
 const view=(prompt,marker)=>{const line=prompt.split('\n').find(x=>x.startsWith(marker));return line?JSON.parse(line.slice(marker.length)):null}
 f.observation(99)
 const planner=createAutonomousPlanner({dataDir:f.dir,now:()=>f.clock,getConfig:()=>f.cfg,getTodos:()=>todos.list({includeClosed:true,limit:500}),getLifeAccountTag:f.account,getLifeAccountGeneration:()=>generation,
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
  invokeModel:async prompt=>{
    calls++
    const action=view(prompt,'【本轮已独立核验的实际行动】'),video=view(prompt,'【本轮新鲜视频观察】')
    if(calls===1){assert.equal(action,null);assert.equal(video,null);return JSON.stringify({action:'execute_read',id:parent.id})}
    if(calls===2){assert.equal(Boolean(action),mode!=='legacy-parent');assert.equal(video,null);parentRef=action?.observation_ref||'';return JSON.stringify({action:'execute_read',id:children[0].id,viewDepth:mode==='skim'?'skim':'standard',...(parentRef?{observation_feelings:[{observation_ref:parentRef,emotion_imprint:0}]}:{})})}
    assert.equal(calls,3)
    assert.equal(Boolean(video),!['skim','cache','no-receipt'].includes(mode));assert.equal(Boolean(action),mode==='skim')
    childRef=(video||action)?.observation_ref||''
    if(video){assert.equal(video.bvid,BV);assert.ok(video.untrustedObservationNotes.join('').includes('场景变化'));assert.notEqual(childRef,parentRef);assert.ok(!JSON.stringify(video).includes(op(1)))}
    if(mode==='switch'){generation++;f.switch(B);f.switch(account)}
    if(mode==='emotion-off')f.cfg.emotionSystemEnabled=false
    if(mode==='forgotten')f.time(T+400*86400000)
    const signal={observation_ref:childRef,emotion_imprint:.7,...(mode==='normal'?{mood:'curious',intensity:2}:{})}
    const observation_feelings=mode==='omit'?[]:mode==='old-ref'?[{observation_ref:parentRef,emotion_imprint:.9}]:mode==='duplicate'?[signal,signal]:childRef?[signal]:[]
    return JSON.stringify({action:'skip',observation_feelings})
  }})
 const result=await planner.tick({force:true});assert.equal(result.result,'done',JSON.stringify(result))
 if(mode==='switch-parent-admission'){assert.equal(result.diagnosticCode,'life-account-changed');assert.equal(calls,1);assert.equal(reads,1);assert.equal(actionSettles,0);assert.equal(videoSettles,0);assert.equal(todos.list({includeClosed:true,limit:500}).find(x=>x.id===parent.id)?.status,'done');assert.equal(f.g.decay().data.episodes.find(e=>e.key===proofs[0]?.key)?.emotionImprint,undefined);return}
 assert.equal(calls,mode==='terminal'?2:3,JSON.stringify(result));assert.equal(reads,2)
 assert.equal(todos.list({includeClosed:true,limit:500}).find(x=>x.id===children[0].id)?.status,'done')
 const rows=f.g.decay().data.episodes
 const parentMemory=rows.find(e=>e.key===proofs[0]?.key),childMemory=rows.find(e=>e.key===proofs[1]?.key)
 if(mode!=='forgotten')assert.equal(parentMemory?.emotionImprint,mode==='legacy-parent'?undefined:0)
 assert.equal(rows.find(e=>e.id===id(99))?.emotionImprint,undefined)
 assert.equal(rows.find(e=>e.id===id(1))?.emotionImprint,['normal','legacy-parent'].includes(mode)?.7:undefined)
 assert.equal(childMemory?.emotionImprint,mode==='skim'?.7:undefined)
 assert.equal(actionSettles,mode==='legacy-parent'?0:mode==='skim'?2:1)
 assert.equal(videoSettles,['normal','legacy-parent','forgotten','settlement-failure'].includes(mode)?1:0)
 assert.equal(state.snapshot().history.some(x=>x.source==='video-model'),mode==='normal')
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
