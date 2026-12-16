// Exact history and offline model-protocol integration regression.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {buildVideoExplorationEvent} from '../lib/video-experience.mjs'
import {settleVerifiedVideoFeeling,attachVideoObservationReceipt,verifyEpisodeVideoVisual} from '../lib/life-episode-video-visual.mjs'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
import {createEmotionalState} from '../lib/emotional-state.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
import {parseVideoFeelingDecision} from '../lib/life-continuation.mjs'
import {createLifeMemoryBackup,inspectLifeMemoryBackup,restoreLifeMemoryBackup} from '../lib/data-backup.mjs'
const A='a'.repeat(16),B='b'.repeat(16),BV='BV1234567890',T=Date.parse('2026-12-15T12:00:00Z')
const op=n=>n.toString(16).padStart(32,'0')
const id=n=>'e-'+createHash('sha256').update('video-explore:'+op(n)).digest('hex').slice(0,18)
const additional=[{mood:'sad',intensity:1}]
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'video-feeling-review-'));let clock=T,account=A,g
 const cfg={mainSessionMemoryEnabled:true,emotionSystemEnabled:true,masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerDailyLimit:24,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const open=()=>createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,now:()=>clock,getConfig:()=>cfg,logger:{warn(){}}})
 g=open();t.after(()=>{g.close();rmSync(dir,{recursive:true,force:true})})
 const observation=(n,{source='bili-life',cached=false,metadataOnly=false,phase='global',memoryStatus='recorded',tag=account}={})=>{
  const info={ok:true,bvid:BV,title:'真实公开视频',duration:30},visual={ok:true,bvid:BV,status:cached?'cached':'analyzed',times:[2,8,15],image_source:'B站低清预览',description:'看到了场景变化'}
  const event=buildVideoExplorationEvent({bvid:BV,info,visual:metadataOnly?undefined:visual,source,accountTag:tag,operationId:op(n),at:clock})
  assert.ok(event);g.recordEvents([event]);clock+=1000
  const result={ok:true,bvid:BV,viewDepth:'standard',info,visual,videoEvidence:{bvid:BV,verifiedContent:true,sources:[{kind:'preview_visual_analysis',status:visual.status,timePointsMs:[2000,8000,15000]}]},perceptionHandoff:{video:{source:'low-resolution-preview',frameCount:3,frameTimesMs:[2000,8000,15000],modelDescription:'看到了实际的场景变化'}}}
  const proof=verifyEpisodeVideoVisual({result,bvid:BV,depth:'standard'});assert.ok(proof)
  return attachVideoObservationReceipt(result,{observationId:op(n),bvid:BV,accountTag:tag,visual,proof,frameTimesMs:[2000,8000,15000],phase,memoryWrite:{status:memoryStatus,memoryId:id(n)}})
 }
 const record=(result,extra={})=>g.recordVideoObservationEmotion({result,accountTag:account,mood:'curious',intensity:2,additionalFeelings:additional,isCurrent:()=>true,...extra})
 const recall=(n,extra={})=>g.recentVisualExperienceContext({accountTag:account,memoryIds:[id(n)],includeEmotion:true,...extra})[0]
 const retriever=()=>createMemoryRetriever({getConfig:()=>cfg,getMemories:()=>[],getEpisodeCandidates:o=>g.semanticCandidates(o),getVisualExperiences:o=>g.recentVisualExperienceContext(o),now:()=>clock,logger:{warn(){}}})
 return {dir,cfg,observation,record,recall,retriever,get g(){return g},get clock(){return clock},account:()=>account,switch(v){account=v},time(v){clock=v},reopen(){g.close();g=open()},migrate(){g.close();try{return migrateEpisodicAuthority({dataDir:dir,checkExclusive:()=>true})}finally{g=open()}}}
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
