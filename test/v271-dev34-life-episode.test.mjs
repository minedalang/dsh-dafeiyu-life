import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createUniversalLifeEpisodes} from '../lib/life-universal-episodes.mjs'
import {createLifeEpisodeSessions} from '../lib/life-episode-session.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {continuationMenu} from '../lib/life-continuation.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
import {createLifeVideoActionBridge} from '../lib/life-video-action-bridge.mjs'
import {classifyVideoCommentRound} from '../lib/video-comment-readiness.mjs'

const T=Date.parse('2026-11-08T10:00:00Z')
const cred={dedeuserid:'1020304',sessdata:'dev34-life-episode'}
const scope=discussionAccountTag(cred)
const BV='BV1abcde1234',OTHER='BV1abcde1235',THIRD='BV1abcde1236',FOURTH='BV1abcde1237'
const ROUND='c'.repeat(24)
const home=async fn=>{const dir=mkdtempSync(join(tmpdir(),'dsh-life-episode-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
const active={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:30,
  autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
const picked=[{bvid:BV,title:'首页入选视频 A',picked:true},{bvid:OTHER,title:'首页入选视频 B',picked:true},
  {bvid:THIRD,title:'未入选视频不得进入',picked:false},{bvid:'invalid',title:'无效 BV',picked:true}]

function makeLife(dir,now=()=>T){
 return createLifeOpportunities({stateDir:dir,now,getCredential:()=>cred,getInterestEvidence:()=>[
  {source:'interest-milestone',topic:'电影配乐',stage:'growing',bvid:BV,at:new Date(T-60_000).toISOString(),evidenceCount:4,evidenceDays:3}
 ]})
}
function makePlanner(dir,life,answers,{now=()=>T,newCreatorVideo=false,config=active,afterRead=()=>{}}={}){
 let calls=0,reads=0,creators=0;const wakes=[]
 const planner=createAutonomousPlanner({dataDir:dir,now,getConfig:()=>config,getLifeAccountTag:()=>scope,
  getTodos:()=>[],getAcceptedActionReservations:()=>[],getLifeOpportunities:()=>life.list(),
  getLifeIntentionCues:()=>life.explorationCues(),getLifeIntentions:()=>life.continuations(),
  getActiveLifeIntentionReservations:()=>life.intentions({includeClosed:true,limit:20}),
  beginLifeExploration:(...a)=>life.beginExploration(...a),completeLifeExploration:(...a)=>life.completeExploration(...a),
  failLifeExploration:(...a)=>life.failExplorationRead(...a),inspectLifeCreatorSpace:(...a)=>life.inspectCreatorSpace(...a),
  failLifeCreatorRead:(...a)=>life.failCreatorRead(...a),pauseLifeExploration:(...a)=>life.pauseExploration(...a),
  abandonLifeExploration:(...a)=>life.abandonExploration(...a),
  executeLifeSearch:async topic=>({ok:true,topic,videos:[{bvid:BV,title:'真实搜索视频 A'},{bvid:OTHER,title:'真实搜索视频 B'}]}),
  executeOpportunityRead:async bvid=>{reads++;afterRead();return {ok:true,bvid,title:'已核验公开标题 '+bvid}},
  executeCreatorSpace:async bvid=>{creators++;return {ok:true,bvid,accountUid:cred.dedeuserid,creatorUid:String(4000+creators),videos:[{bvid:newCreatorVideo&&creators===2?FOURTH:THIRD,title:'作者公开投稿'}]}},
  invokeModel:async()=>{const answer=answers[calls++];return JSON.stringify(typeof answer==='function'?answer(life):answer||{action:'stop'})},
  executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false}),
  getLifeEvents:()=>[],offerLifeWake:event=>{wakes.push(event);return {ok:true}},settleLifeEvents:()=>({ok:true}),
  getLifeEventStatus:()=>({pending:0,videoStartsToday:0,lastVideoAt:0}),getLifeWriteEvidence:async()=>({ok:false}),
  executeLifeWrite:async()=>({ok:false,status:'blocked'}),startLifeSingleWrite:(...a)=>life.startSingleWrite(...a),getLifeWriteIntention:(...a)=>life.writeIntention(...a),recordLifeExplorationWrite:(...a)=>life.recordExplorationWrite(...a)})
 return {planner,life,get calls(){return calls},get reads(){return reads},get creators(){return creators},wakes}
}

test('home-browse creates one account-bound Episode from only newly picked BV candidates',()=>home(async dir=>{
 const life=makeLife(dir)
 const wrong=life.beginHomeExploration(ROUND,picked,discussionAccountTag({dedeuserid:'999',sessdata:'other'}))
 assert.equal(wrong.ok,false)
 const created=life.beginHomeExploration(ROUND,picked,scope)
 assert.equal(created.ok,true);assert.equal(created.created,true);assert.equal(created.episodeSteps,1);assert.equal(created.episodeMaxSteps,undefined)
 const [row]=life.continuations()
 assert.equal(row.source,'home-browse');assert.equal(row.receipt,'verified-home-picks')
 assert.deepEqual(row.videos.map(x=>x.bvid),[BV,OTHER])
 assert.deepEqual(row.visitedBvids,[])
 const duplicate=life.beginHomeExploration(ROUND,picked,scope)
 assert.equal(duplicate.created,false);assert.equal(duplicate.id,created.id)
 assert.deepEqual(continuationMenu(row,{at:T}).map(x=>x.action),['inspect_exploration','abandon_exploration'])
}))

test('one home Life Episode can naturally continue through five verified steps, with fresh choice each time',()=>home(async dir=>{
 const life=makeLife(dir),seed=life.beginHomeExploration(ROUND,picked,scope);assert.equal(seed.ok,true)
 const x=makePlanner(dir,life,[
  l=>({action:'inspect_exploration',id:l.continuations()[0].id,bvid:BV,reason:'想先核实这条视频'}),
  l=>({action:'inspect_creator_space',id:l.continuations()[0].id,reason:'想看看作者的其他公开作品'}),
  l=>({action:'inspect_exploration',id:l.continuations()[0].id,bvid:OTHER,reason:'另一条入选视频也值得了解'}),
  l=>({action:'inspect_creator_space',id:l.continuations()[0].id,reason:'想看看这条视频作者的其他作品'})
 ])
 const result=await x.planner.tick()
 assert.equal(result.action,'inspect_exploration')
 assert.deepEqual(result.continuation,{considered:3,executed:3,reason:'no-new-public-evidence',thoughtReceipt:{status:'not-applicable',code:'no-offered-thoughts',changed:0}})
 assert.equal(x.calls,4);assert.equal(x.reads,2);assert.equal(x.creators,2)
 const closed=life.status().intentions.find(x=>x.id===seed.id)
 assert.equal(closed.status,'ready');assert.equal(closed.episodeStatus,'active');assert.equal(closed.episodeSteps,5)
 assert.deepEqual(closed.visitedBvids,[BV,OTHER])
 assert.equal(life.continuations().some(x=>x.id===seed.id),true)
}))

test('same episode exceeds four continuation choices and keeps exact author receipts',()=>home(async dir=>{
 const life=makeLife(dir),seed=life.beginHomeExploration(ROUND,picked,scope)
 const x=makePlanner(dir,life,[
  {action:'inspect_exploration',id:seed.id,bvid:BV},
  {action:'inspect_creator_space',id:seed.id},
  {action:'inspect_exploration',id:seed.id,bvid:OTHER},
  {action:'inspect_creator_space',id:seed.id},
  {action:'inspect_exploration',id:seed.id,bvid:THIRD},
  {action:'inspect_exploration',id:seed.id,bvid:FOURTH},
  {action:'stop',stopReasonCode:'enough_evidence'}
 ],{newCreatorVideo:true})
 const result=await x.planner.tick();assert.equal(result.continuation.reason,'fish-chose-enough-evidence');assert.equal(result.continuation.executed,5);assert.equal(x.calls,7)
 const rows=life.intentions({includeClosed:true,limit:20}),row=rows.find(x=>x.id===seed.id)
 assert.equal(row.episodeSteps,7);assert.equal(row.receipt,'fish-chose-enough-evidence');assert.ok(!rows.some(x=>x.source==='episode-carryover'))
 assert.equal(life.continuations().some(x=>x.id===seed.id),false)
 const sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now:()=>T})
 const events=sessions.context({episodeId:seed.id}).events
 const authorReads=events.filter(e=>e.type==='result'&&e.action==='inspect_creator_space')
 assert.deepEqual(authorReads.map(e=>e.evidence.videos.map(v=>v.bvid)),[[THIRD],[FOURTH]])
 const timeline=life.timelineEvidence()
 assert.equal(timeline.find(e=>e.action==='inspect-video'&&e.bvid===BV).creatorUid,'4001')
 assert.equal(timeline.find(e=>e.action==='inspect-video'&&e.bvid===OTHER).creatorUid,'4002')
}))

test('search and public-person entry points also initialize the same continuous episode contract',()=>home(async dir=>{
 const life=makeLife(dir)
 const cue=life.explorationCues()[0]
 const search=life.beginExploration(cue.id,'想进一步了解电影配乐',
  {ok:true,topic:'电影配乐',videos:[{bvid:BV,title:'真实视频 A'}]},scope)
 assert.equal(search.ok,true)
 let row=life.continuations().find(x=>x.id===search.id)
 assert.equal(row.episodeSteps,1);assert.equal(row.episodeMaxSteps,undefined)
 const read=life.completeExploration(search.id,BV,{ok:true,bvid:BV,title:'真实视频 A'},scope)
 assert.equal(read.ok,true)
 row=life.continuations().find(x=>x.id===search.id)
 assert.equal(row.episodeSteps,2);assert.deepEqual(row.visitedBvids,[BV])
 assert.equal(continuationMenu(row,{at:T}).some(x=>x.action==='inspect_exploration'),false)
}))

test('a voluntary stop pauses only this episode; unknown writes freeze it; verified writes keep the episode eligible for reads',()=>home(async dir=>{
 const life=makeLife(dir),seed=life.beginHomeExploration(ROUND,picked,scope)
 assert.equal(life.pauseExploration(seed.id,60*60_000,scope).ok,true)
 assert.equal(life.continuations().some(x=>x.id===seed.id),false)
 const paused=life.status().intentions.find(x=>x.id===seed.id);assert.equal(paused.status,'ready');assert.equal(paused.receipt,'fish-chose-rest')
 const ready=life.beginHomeExploration('d'.repeat(24),picked,scope)
 assert.equal(life.completeExploration(ready.id,BV,{ok:true,bvid:BV,title:'真实标题'},scope).ok,true)
 assert.equal(life.recordExplorationWrite(ready.id,'comment_video',BV,'uncertain',scope).ok,true)
 const frozen=life.status().intentions.find(x=>x.id===ready.id);assert.equal(frozen.status,'review');assert.equal(frozen.episodeStatus,'review')
 assert.equal(life.continuations().some(x=>x.id===ready.id),false)
 const third=life.beginHomeExploration('e'.repeat(24),picked,scope)
 assert.equal(life.completeExploration(third.id,BV,{ok:true,bvid:BV,title:'真实标题'},scope).ok,true)
 assert.equal(life.recordExplorationWrite(third.id,'like_video',BV,'verified',scope).ok,true)
 const done=life.status().intentions.find(x=>x.id===third.id);assert.equal(done.status,'inspected');assert.equal(done.receipt,'verified-platform-write');assert.equal(done.writeAftercare,'read-or-rest');assert.equal(done.episodeSteps,3)
}))

test('native homepage seeds an Episode only from verified current candidate receipt, never a completed watch',()=>home(async dir=>{
 const {openLifeHomeEpisode}=await import('../lib/life-home-feed-evidence.mjs')
 const life=makeLife(dir);let current=true,begins=0
 const proof={ok:true,verified:true,videos:picked.slice(0,2)}
 const opts={readId:ROUND,isCurrent:()=>current,begin:(id,p)=>{begins++;return life.beginHomeDiscovery(id,p,scope)}}
 assert.equal((await openLifeHomeEpisode({...opts,read:async()=>({...proof,verified:false})})).started,false)
 assert.equal((await openLifeHomeEpisode({...opts,read:async()=>{current=false;return proof}})).started,false)
 assert.equal(begins,0);current=true
 const result=await openLifeHomeEpisode({...opts,read:async()=>proof})
 assert.equal(result.canonicalReceiptId,'home-read:'+ROUND)
 const [row]=life.continuations();assert.equal(row.selectedBvid,'');assert.deepEqual(row.visitedBvids,[])
 assert.equal(life.hasVerifiedVideoVisual(BV,scope),false)
 assert.equal((await openLifeHomeEpisode({...opts,read:async()=>proof})).lifeIntentionId,result.lifeIntentionId)
 assert.equal(life.continuations().length,1)
 const idx=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 assert.match(idx,/begin:\(id,proof\)=>lifeOpportunities.beginHomeDiscovery\(id,proof,scopeBefore,\{actionRef\}\)/)
}))

test('technical comment blocks are not misclassified as voluntary refusal',()=>{
 assert.equal(classifyVideoCommentRound({gate:'configured',pickedCount:1,exitCode:0,review:{proposed:1,blocked:1}}).code,'comment-technically-blocked')
})

test('direct video comment send without a matching Life decision never calls a second model or verifies platform',async t=>{
 let calls=0,platformVerifications=0
 const bridge=createLifeVideoActionBridge({getAccountUid:()=>cred.dedeuserid,getAccountTag:()=>scope,
  choose:async()=>{calls++;return {ok:false,reason:'life-cross-channel-rest'}},
  verify:()=>({ok:true}),receipt:()=>{},verifyPlatformState:async()=>{platformVerifications++;return true}})
 t.after(()=>bridge.stop());await bridge.start()
 const env=bridge.env()
 const resp=await fetch(env.BILI_LIFE_ACTION_URL+'/life-action',{method:'POST',headers:{authorization:'Bearer '+env.BILI_LIFE_ACTION_TOKEN,'content-type':'application/json'},
  body:JSON.stringify({tool:'bili_reply',target:BV,uid:cred.dedeuserid,topLevel:true,commentText:'有真实证据支持的原创评论'})})
 const result=await resp.json()
 assert.equal(resp.status,409)
 assert.equal(result.reason,'comment-review-not-current')
 assert.equal(calls,0)
 assert.equal(platformVerifications,0)
})


test('account changed before video comment send cannot invoke a substitute Life decision',async t=>{
 let calls=0,tag=scope
 const bridge=createLifeVideoActionBridge({getAccountUid:()=>cred.dedeuserid,getAccountTag:()=>tag,
  choose:async()=>{calls++;return {ok:false,reason:'life-cross-channel-rest'}},
  verify:()=>({ok:true}),receipt:()=>{}})
 t.after(()=>bridge.stop());await bridge.start()
 const env=bridge.env()
 tag='b'.repeat(16)
 const resp=await fetch(env.BILI_LIFE_ACTION_URL+'/life-action',{method:'POST',headers:{authorization:'Bearer '+env.BILI_LIFE_ACTION_TOKEN,'content-type':'application/json'},
  body:JSON.stringify({tool:'bili_reply',target:BV,uid:cred.dedeuserid,topLevel:true,commentText:'有真实证据支持的原创评论'})})
 assert.equal(resp.status,409)
 assert.equal(calls,0)
})


test('video-round completion returns exact homepage BV matches transiently but persists only counts and hashes',()=>home(async dir=>{
 const {createLifeAgentEvents}=await import('../lib/life-agent-events.mjs')
 const events=createLifeAgentEvents({stateDir:dir,getAccountTag:()=>scope,now:()=>T})
 const round=events.recordVideoRoundStart({source:'life-agent',entryMode:'home'})
 events.recordHomeFeedRead(round.id,{status:'candidates',candidateBvids:[BV,OTHER]})
 const finish=events.recordVideoRoundFinish(round.id,{exitCode:0,pickedCount:2,pickedBvids:[BV,THIRD]})
 assert.deepEqual(finish.homePickedBvids,[BV])
 const status=JSON.stringify(events.status().recentVideoRounds)
 assert.match(status,/"homePickedCount":1/)
 assert.doesNotMatch(status,/BV1abcde1234|BV1abcde1235|BV1abcde1236/)
 const life=makeLife(dir)
 const episode=life.beginHomeExploration(round.id,picked.filter(x=>finish.homePickedBvids.includes(x.bvid)),scope)
 assert.equal(episode.ok,true)
 assert.deepEqual(life.continuations().find(x=>x.id===episode.id).videos.map(x=>x.bvid),[BV])
}))


test('dev104 public interest first receipt precedes voluntary pause, original goal survives a later tick',()=>home(async dir=>{
 let now=T,calls=0;const prompts=[],life=makeLife(dir,()=>now),episodes=createUniversalLifeEpisodes({stateDir:dir,getAccountTag:()=>scope,now:()=>now})
 const goal='想了解电影配乐如何表达不同情绪'
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>now,getConfig:()=>active,getLifeAccountTag:()=>scope,
  getTodos:()=>[],getAcceptedActionReservations:()=>[],getLifeOpportunities:()=>[],getLifeIntentionCues:()=>life.explorationCues(),getLifeIntentions:()=>life.continuations(),
  getActiveLifeIntentionReservations:()=>life.intentions({includeClosed:true,limit:20}),getLifeEpisodeSourceState:ref=>episodes.sourceState(ref),onEpisodeAction:x=>episodes.record(x),
  beginLifeExploration:(...a)=>life.beginExploration(...a),pauseLifeExploration:(...a)=>life.pauseExploration(...a),
  executeLifeSearch:async topic=>({ok:true,topic,videos:[{bvid:BV,title:'公开配乐候选'}]}),
  invokeModel:async prompt=>{prompts.push(prompt);const i=calls++;return JSON.stringify(i===0?{action:'begin_exploration',id:life.explorationCues()[0].id,goal}:i===2?{action:'resume_episode',id:life.continuations()[0].id}:{action:'stop',stopReasonCode:'later',resumeAfterMinutes:15})},
  executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false}),getLifeEvents:()=>[],getLifeEventStatus:()=>({pending:0,videoStartsToday:0,lastVideoAt:0})})
 const first=await planner.tick();assert.equal(first.result,'verified-search-results');assert.equal(first.continuation.reason,'fish-chose-later')
 const row=life.intentions({includeClosed:true})[0],state=episodes.sourceState('intention:'+row.id)
 assert.equal(state.status,'paused');assert.deepEqual(state.history.map(x=>x.action),['begin_exploration','episode_rest'])
 assert.match(prompts[1],/想了解电影配乐如何表达不同情绪/);assert.match(prompts[1],/公开配乐候选/)
 now=row.nextAt+1;const resumed=await planner.tick();assert.equal(resumed.action,'resume_episode');assert.match(prompts[3],/想了解电影配乐如何表达不同情绪/)
 assert.equal(life.intentions({includeClosed:true}).length,1);assert.equal(episodes.sourceState('intention:'+row.id).status,'paused')
}))

test('dev104 top-level metadata read cannot commit after original Episode paused or account generation changed',()=>home(async dir=>{
 for(const scenario of ['pause','generation']){
  const sub=join(dir,scenario),life=makeLife(sub);let generation=0,commits=0
  const seed=life.beginHomeExploration(ROUND,picked,scope);assert.equal(seed.ok,true)
  const planner=createAutonomousPlanner({dataDir:sub,now:()=>T,getConfig:()=>active,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>generation,
   getTodos:()=>[],getAcceptedActionReservations:()=>[],getLifeOpportunities:()=>[],getLifeIntentionCues:()=>[],getLifeIntentions:()=>life.continuations(),getActiveLifeIntentionReservations:()=>life.intentions({includeClosed:true}),
   invokeModel:async()=>JSON.stringify({action:'inspect_exploration',id:seed.id,bvid:BV,reason:'核实公开作品'}),
   executeOpportunityRead:async bvid=>{if(scenario==='pause')assert.equal(life.pauseExploration(seed.id,3600000,scope).ok,true);else generation++;return {ok:true,bvid,title:'迟到的元数据'}},
   completeLifeExploration:(...a)=>{commits++;return life.completeExploration(...a)},onEpisodeAction:()=>{throw Error('不得提交旧回执')},
   executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
  const r=await planner.tick();assert.equal(r.result,'decision-scope-changed');assert.equal(commits,0);assert.equal(life.intentions({includeClosed:true})[0].episodeSteps,1)
 }
}))

 test('creator identity is derived from exact author receipts, not a mutable selected BV or merged portfolio',()=>home(async dir=>{
 const life=makeLife(dir),{id}=life.beginHomeExploration(ROUND,picked,scope)
 assert.equal(life.completeExploration(id,BV,{ok:true,bvid:BV,title:'A'},scope).ok,true)
 assert.equal(life.inspectCreatorSpace(id,{ok:true,bvid:BV,accountUid:cred.dedeuserid,creatorUid:'4001',videos:[{bvid:THIRD,title:'A portfolio'}]},scope).ok,true)
 assert.equal(life.completeExploration(id,OTHER,{ok:true,bvid:OTHER,title:'B'},scope).ok,true)
 let rows=life.timelineEvidence()
 assert.equal(rows.find(e=>e.action==='inspect-video'&&e.bvid===BV).creatorUid,'4001')
 assert.equal(rows.find(e=>e.action==='inspect-video'&&e.bvid===OTHER).creatorUid,undefined,'new metadata alone must not inherit the previous author')
 assert.equal(life.inspectCreatorSpace(id,{ok:true,bvid:OTHER,accountUid:cred.dedeuserid,creatorUid:'4002',videos:[{bvid:FOURTH,title:'B portfolio'}]},scope).ok,true)
 rows=life.timelineEvidence()
 assert.equal(rows.find(e=>e.action==='inspect-video'&&e.bvid===BV).creatorUid,'4001')
 assert.equal(rows.find(e=>e.action==='inspect-video'&&e.bvid===OTHER).creatorUid,'4002')
 assert.deepEqual(rows.filter(e=>e.action==='inspect-creator-space').map(e=>[e.creatorUid,e.relatedVideos.map(v=>v.bvid)]),[['4001',[THIRD]],['4002',[FOURTH]]])
 assert.equal(life.timelineEvidence({day:'1900-01-01'}).length,0)
 }))

 test('home and public search continuation receipts expose only their own candidate snapshots',()=>home(async dir=>{
 const life=makeLife(dir),{id}=life.beginHomeExploration(ROUND,picked,scope)
 const refresh=life.browseHomeMore(id,{ok:true,verified:true,videos:[{bvid:BV,title:'old'},{bvid:THIRD,title:'new'}]},scope)
 assert.deepEqual(refresh.verifiedVideos.map(x=>x.bvid),[THIRD])
 const start=life.beginPublicTopicExploration('公开绘画',{ok:true,topic:'公开绘画',videos:[{bvid:BV,title:'first'}]},scope)
 const refine=life.refinePublicTopicExploration(start.id,'公开电影',{ok:true,topic:'公开电影',videos:[{bvid:FOURTH,title:'second'}]},scope)
 assert.deepEqual(refine.verifiedVideos.map(x=>x.bvid),[FOURTH])
 assert.ok(life.continuations().find(x=>x.id===start.id).videos.some(v=>v.bvid===BV))
 }))

for(const boundary of ['time','quota'])test('technical '+boundary+' boundary retains same live intention and resumes after restart',()=>home(async dir=>{
 let clock=T;const now=()=>clock,life=makeLife(dir,now),seed=life.beginHomeExploration(ROUND,picked,scope)
 const cfg={...active,autonomousPlannerDailyLimit:boundary==='quota'?1:30}
 const first=makePlanner(dir,life,[...(boundary==='time'?[{action:'resume_episode',id:seed.id}]:[]),{action:'inspect_exploration',id:seed.id,bvid:BV}],{now,config:cfg,afterRead:()=>{if(boundary==='time')clock+=195_000}})
 const result=await first.planner.tick();assert.equal(result.continuation.reason,boundary==='time'?'episode-time-limit':'model-quota');assert.equal(first.calls,boundary==='time'?2:1);assert.equal(first.reads,1)
 const live=life.continuations().find(x=>x.id===seed.id);assert.ok(live);assert.equal(live.episodeSteps,2);assert.equal(live.receipt,'verified-metadata');assert.equal(live.carryForwardId,undefined)
 clock+=5*60_000+1
 const restarted=makeLife(dir,now),next=makePlanner(dir,restarted,[{action:'resume_episode',id:seed.id},{action:'inspect_exploration',id:seed.id,bvid:OTHER},{action:'stop',stopReasonCode:'enough_evidence'}],{now})
 const resumed=await next.planner.tick({force:true});assert.equal(resumed.continuation.reason,'fish-chose-enough-evidence');assert.equal(next.reads,1)
 const stored=restarted.intentions({includeClosed:true,limit:20,fullHistory:true}).find(x=>x.id===seed.id)
 assert.equal(stored.episodeSteps,3);assert.deepEqual(stored.visitedBvids,[BV,OTHER]);assert.equal(stored.receipt,'fish-chose-enough-evidence')
}))

 test('continuation model timeout retains canonical Episode and schedules existing provider backoff',()=>home(async dir=>{
 let clock=T;const now=()=>clock,life=makeLife(dir,now),seed=life.beginHomeExploration(ROUND,picked,scope)
 const first=makePlanner(dir,life,[{action:'resume_episode',id:seed.id},()=>{throw Error('DSH 宿主模型调用超时')}],{now})
 const result=await first.planner.tick();assert.equal(result.continuation.reason,'model-unavailable');assert.equal(first.reads,0);assert.equal(first.calls,2)
 assert.ok(life.continuations().some(x=>x.id===seed.id));assert.ok(first.wakes.some(x=>x.sourceKey===seed.id+':retry:1'))
 const skipped=await first.planner.tick();assert.equal(skipped.skipped,'model-backoff');assert.ok(skipped.nextAt>clock)
 clock=skipped.nextAt+5*60_000+1;const restarted=makeLife(dir,now),next=makePlanner(dir,restarted,[{action:'resume_episode',id:seed.id},{action:'inspect_exploration',id:seed.id,bvid:BV},{action:'stop',stopReasonCode:'enough_evidence'}],{now})
 const resumed=await next.planner.tick({force:true});assert.equal(next.reads,1);assert.equal(resumed.continuation.reason,'fish-chose-enough-evidence')
 }))
