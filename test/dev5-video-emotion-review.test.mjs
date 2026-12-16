// Exact history and offline model-protocol integration regression.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {projectSharedVideoObservation,sharedVideoReadFailure} from '../lib/shared-video-observation.mjs'
import {buildVideoEvidenceBundle} from '../lib/video-evidence-bundle.mjs'
import {verifyVideoFocusReview} from '../lib/video-focus-review.mjs'
import {buildVideoExplorationEvent} from '../lib/video-experience.mjs'
import {settleVerifiedVideoFeeling,attachVideoObservationReceipt,verifyEpisodeVideoVisual,freshVideoReplayId,freshVideoExperienceObservationId} from '../lib/life-episode-video-visual.mjs'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
import {createEmotionalState} from '../lib/emotional-state.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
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
 const open=()=>createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,now:()=>clock,getConfig:()=>cfg,logger:{warn(){}}})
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
for(const mode of ['single','multiple','cache','forget','wrong-account'])test('actual Episode focus model to precise feeling: '+mode,async t=>{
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
   if(calls===3){const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]),tool=menu.find(x=>x.action==='focus_video');assert.ok(tool);const targets=mode==='multiple'?[tool.candidates[0],tool.candidates.at(-1)]:[tool.candidates[1]||tool.candidates[0]];return JSON.stringify({action:'focus_video',id:tool.id,bvid:BV,focusTargets:targets.map(c=>({atSeconds:c.atSeconds,durationSeconds:5}))})}
   const offered=prompt.includes('【可选同次观察感受】');if(offered){assert.match(prompt,/新鲜局部画面/);assert.match(prompt,/局部画面中出现了新的手工纸飞机/)}
   if(mode==='forget')f.time(T+400*86400000);if(mode==='wrong-account')f.switch(B)
   return JSON.stringify({action:'stop',...(offered?{mood_update:feelingSignal}:{})})},executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true});assert.equal(calls,4,JSON.stringify(result));assert.equal(reads,mode==='multiple'?3:2,JSON.stringify(result))
 assert.deepEqual(offers,['single','forget','wrong-account'].includes(mode)?[3,4]:[3]);assert.deepEqual(settled,mode==='single'?[op(2)]:[])
 if(mode==='wrong-account')f.switch(account)
 assert.equal(Boolean(f.recall(1)?.historicalFeeling),false);assert.equal(Boolean(f.recall(2)?.historicalFeeling),mode==='single');assert.equal(Boolean(f.recall(3)?.historicalFeeling),false)
 assert.equal(state.snapshot().history.some(x=>x.source==='video-model'),mode==='single')
})


// The actual interaction runtime (not an injected Gateway-only signal) binds
// the already approved mood_update to the exact item and delivered fresh view.
for(const mode of ['owner','friend','stranger','omit','invalid','cache','unoffered','revoked','forgotten','invalid-action','separate-mood','extra-read','no-visual','write-failed'])test('shared video role decision: '+mode,async t=>{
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
 const req={kind:'dm',uid:'123456',role:['owner','friend','stranger'].includes(mode)?mode:'owner',text:'想和你分享这段公开视频',socialAutonomy:true,availableContexts:['shared_video','history'],trigger:'incoming',messageId:'one'}
 if(mode==='revoked')await assert.rejects(b.generate(req),/life-read-scope-changed/);else await b.generate(req)
 assert.equal(calls,mode==='extra-read'?3:2);assert.equal(reads,mode==='extra-read'?2:1)
 assert.equal(offers,['cache','unoffered','no-visual'].includes(mode)?0:mode==='extra-read'?2:1)
 const historical=['owner','friend','stranger','separate-mood','extra-read'].includes(mode)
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
for(const mode of ['normal','omit','cache','no-receipt','switch','emotion-off','history-failure'])test('completed video plan same-cycle feeling: '+mode,async t=>{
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
    return JSON.stringify({action:'stop',...(['normal','switch','history-failure'].includes(mode)?{mood_update:feelingSignal}:{})})},updateTodo:()=>({ok:true}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true});assert.equal(reads,1);assert.equal(calls,2,JSON.stringify(result));assert.equal(result.result,'done')
 assert.equal(offers,['cache','no-receipt','emotion-off'].includes(mode)?0:1)
 assert.equal(settled,['normal','history-failure'].includes(mode)?1:0)
 assert.equal(Boolean(f.recall(1)?.historicalFeeling),mode==='normal');assert.equal(state.snapshot().history.some(x=>x.source==='video-model'),mode==='normal')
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
