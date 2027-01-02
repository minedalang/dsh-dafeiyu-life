import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync,utimesSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createUniversalLifeEpisodes} from '../lib/life-universal-episodes.mjs'
import {createLifeEpisodeSessions} from '../lib/life-episode-session.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createAutonomousPlanner,plannerActionMenu,validateOfferedLifeAction} from '../lib/autonomous-planner.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
const T=Date.parse('2026-11-08T12:00:00Z'),CRED={dedeuserid:'12345678',sessdata:'episode-demo'}
const A=discussionAccountTag(CRED),B='b'.repeat(16),ROUND='c'.repeat(24),BV='BV1abcde1234',BV2='BV1abcde1235',BV3='BV1abcde1236'
const config={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerDailyLimit:24,
 autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,homeRecommendationsEnabled:true}
const tmp=async fn=>{const folder=mkdtempSync(join(tmpdir(),'dev36-episode-'));try{await fn(folder)}finally{rmSync(folder,{recursive:true,force:true})}}

 test('universal episodes retain only opaque, account-isolated causal receipts; never store BV, UID, model text',()=>tmp(async dir=>{
  let account=A,time=T
  const x=createUniversalLifeEpisodes({stateDir:dir,getAccountTag:()=>account,now:()=>time})
  const root=x.record({accountTag:A,sourceRef:'intention:BV1abcde1234',receiptId:'real-round:'+ROUND,action:'browse_home',kind:'video',outcome:'verified'})
  assert.equal(root.ok,true);assert.equal(root.episode.steps,1);assert.equal(root.episode.status,'active')
  assert.equal(x.record({accountTag:A,sourceRef:'intention:BV1abcde1234',receiptId:'real-round:'+ROUND,action:'browse_home',kind:'video',outcome:'verified'}).duplicate,true)
  assert.equal(x.list().length,1)
  assert.deepEqual(x.health({eligibleSources:['intention:BV1abcde1234']}),
    {active:1,firstStepOnly:1,staleFirstStep:0,firstStepWithoutEligibleSource:0,
      eligibleToResume:0,paused:0,pausedCooling:0,pausedWithoutEligibleSource:0,pausedDueWithSource:0,needsReview:0})
  assert.equal(x.due({eligibleSources:['intention:BV1abcde1234']}),false)
  time+=121_000
  assert.equal(x.due({eligibleSources:['intention:BV1abcde1234']}),true)
  assert.equal(x.record({accountTag:A,sourceRef:'intention:BV1abcde1234',receiptId:'step-2',action:'inspect_exploration',kind:'video',outcome:'verified'}).episode.steps,2)
  time+=1000
  assert.equal(x.record({accountTag:A,sourceRef:'intention:BV1abcde1234',receiptId:'pending',action:'consider_social',kind:'social',outcome:'delegated'}).episode.steps,2,'no fake verified step')
  for(const [i,action] of ['inspect_creator_space','inspect_video_discussion','browse_home_more'].entries()){
    time+=121_000
    const got=x.record({accountTag:A,sourceRef:'intention:BV1abcde1234',receiptId:'step-'+(i+3),action,kind:'exploration',outcome:'verified'})
    assert.equal(got.ok,true)
  }
  const end=x.list({includeClosed:true})[0]
  assert.equal(end.steps,5);assert.equal(end.status,'active');assert.equal(x.due({eligibleSources:['intention:BV1abcde1234']}),false)
  time+=121_000
  assert.equal(x.due({eligibleSources:['intention:BV1abcde1234']}),true)
  const next=x.record({accountTag:A,sourceRef:'intention:BV1abcde1234',receiptId:'step-6',action:'inspect_exploration',kind:'video',outcome:'verified'})
  assert.equal(next.episode.segment,2);assert.equal(next.episode.seriesId,root.episode.seriesId)
  assert.equal(next.episode.steps,1)
  const resumed=x.sourceState('intention:BV1abcde1234')
  assert.equal(resumed.steps,6,'sourceState aggregates verified steps across bounded segments')
  assert.equal(resumed.history.length,5,'handoff remains bounded to the latest five causal steps')
  assert.equal(resumed.history.at(-1).action,'inspect_exploration')
  const raw=readFileSync(join(dir,'life-episodes',A+'.json'),'utf8')
  assert.doesNotMatch(raw,/BV1abcde1234|12345678|episode-demo|原评论|模型想说/)
  account=B;assert.deepEqual(x.list(),[])
  assert.equal(x.health().firstStepOnly,0,'no cross-account continuity health exposure')
  assert.equal(x.record({accountTag:A,sourceRef:'intention:BV1abcde1234',receiptId:'cross',action:'read',outcome:'verified'}).ok,false)
  account=A;assert.equal(x.list({includeClosed:true}).length,2)
 }))


test('malformed nested causal step fails closed and cannot be silently erased by the next Episode write',()=>tmp(async dir=>{
 const episodes=createUniversalLifeEpisodes({stateDir:dir,getAccountTag:()=>A,now:()=>T})
 const first=episodes.record({accountTag:A,sourceRef:'intention:preserve-ledger',receiptId:'receipt-one',action:'browse_home',kind:'video',outcome:'verified'})
 assert.equal(first.ok,true)
 const file=join(dir,'life-episodes',A+'.json'),bad=JSON.parse(readFileSync(file,'utf8'))
 bad.episodes[0].steps[0]=null;writeFileSync(file,JSON.stringify(bad)+'\n')
 const preserved=readFileSync(file,'utf8')
 assert.throws(()=>episodes.list(),/entries invalid/)
 assert.throws(()=>episodes.record({sourceRef:'intention:preserve-ledger',receiptId:'receipt-two',action:'inspect_exploration',kind:'video',outcome:'verified'}),/entries invalid/)
 assert.equal(readFileSync(file,'utf8'),preserved,'the invalid source ledger must remain available for recovery')
}))

test('autonomous planner periodically prunes expired per-intention Episode context for the current account',async()=>tmp(async dir=>{
 const id='d'.repeat(24),sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>A,now:()=>T})
 assert.equal(sessions.append({accountTag:A,episodeId:id,type:'decision',action:'explore_video',reason:'继续观察公开内容'}).ok,true)
 const file=join(dir,'life-episode-sessions',A,id+'.json'),old=new Date(T-8*24*60*60_000)
 utimesSync(file,old,old);assert.equal(existsSync(file),true)
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>T,getConfig:()=>({...config,masterEnabled:false,autonomousPlannerEnabled:false}),getTodos:()=>[],
  invokeModel:async()=>{throw Error('model must not be called')},executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:true,receiptId:'reflection-run:fixture'}),
  getLifeAccountTag:()=>A,logger:{warn(){}}})
 try{const result=await planner.tick();assert.equal(result.skipped,'disabled');assert.equal(existsSync(file),false)}finally{planner.stop()}
}))

test('uncertain writes freeze only their causal Episode; skipping pauses rather than completing or forcing comment',()=>tmp(async dir=>{
  let now=T;const e=createUniversalLifeEpisodes({stateDir:dir,getAccountTag:()=>A,now:()=>now})
  const row=e.record({sourceRef:'intention:aaa',receiptId:'r1',action:'inspect_exploration',kind:'video',outcome:'verified'}).episode
  assert.equal(e.record({sourceRef:'intention:aaa',receiptId:'r2',action:'comment_video',kind:'video',outcome:'unknown'}).episode.status,'review')
  assert.equal(e.due(),false)
  assert.equal(e.record({sourceRef:'intention:bbb',receiptId:'r3',action:'execute_read',kind:'todo',outcome:'verified'}).episode.status,'active')
  assert.equal(e.pauseLatest({delayMs:60*60_000}).ok,true)
  assert.equal(e.list().some(x=>x.status==='paused'),true)
  assert.equal(e.list({includeClosed:true}).find(x=>x.id===row.id).status,'review')
  assert.equal(e.record({sourceRef:'intention:bbb',receiptId:'forged',action:'comment_video',kind:'todo',outcome:'made-up'}).ok,false)
 }))

test('resume_episode is offered only for actual current, open public intentions and cannot be guessed',()=>{
 const menu=plannerActionMenu({intents:[{id:'real-episode',status:'ready',episodeSteps:2,episodeMaxSteps:5,videos:[{bvid:BV}]}]})
 assert.equal(validateOfferedLifeAction({action:'resume_episode',id:'real-episode'},menu),true)
 assert.equal(validateOfferedLifeAction({action:'resume_episode',id:'invented'},menu),false)
 assert.equal(plannerActionMenu({intents:[]}).some(x=>x.action==='resume_episode'),false)
})

test('video child verified step + a fresh Life resume choice carries 3–5 linked steps, not just a first-action shell',()=>tmp(async dir=>{
 let time=T,choices=0,reads=0,creators=0,scope=A
 const life=createLifeOpportunities({stateDir:dir,getCredential:()=>CRED,now:()=>time})
 const context=createUniversalLifeEpisodes({stateDir:dir,getAccountTag:()=>scope,now:()=>time})
 const first=life.beginHomeExploration(ROUND,[{bvid:BV,title:'首页视频 1',picked:true},{bvid:BV2,title:'首页视频 2',picked:true}],scope)
 assert.equal(first.ok,true)
 assert.equal(context.record({accountTag:A,sourceRef:'intention:'+first.id,receiptId:'video-round:'+ROUND,
  action:'browse_home',kind:'video',outcome:'verified'}).episode.steps,1)
 // After a true video-process completion, two minutes later the original
 // scheduler is allowed to reconsider without violating 5-minute idle pace.
 time+=121_000
 const prompts=[]
 const replies=[{action:'resume_episode',id:first.id},
  {action:'inspect_exploration',id:first.id,bvid:BV},
  {action:'inspect_creator_space',id:first.id},
  {action:'inspect_exploration',id:first.id,bvid:BV2},
  {action:'stop',stopReasonCode:'rest',resumeAfterMinutes:35}]
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>time,getConfig:()=>config,getTodos:()=>[],
  getLifeAccountTag:()=>scope,getLifeEpisodeContext:()=>context.list(),isLifeEpisodeDue:()=>context.due({eligibleSources:life.continuations().map(x=>'intention:'+x.id)}),
  getLifeEpisodeSourceState:ref=>context.sourceState(ref),
  onEpisodeAction:x=>context.record(x),pauseLifeEpisode:x=>context.pauseLatest(x),
  getLifeOpportunities:()=>[],getLifeIntentionCues:()=>[],getLifeIntents:()=>[],
  getLifeIntentions:()=>life.continuations(),getActiveLifeIntentionReservations:()=>life.intentions({includeClosed:true,limit:20}),
  completeLifeExploration:(...args)=>life.completeExploration(...args),inspectLifeCreatorSpace:(...args)=>life.inspectCreatorSpace(...args),
  failLifeCreatorRead:(...args)=>life.failCreatorRead(...args),failLifeExploration:(...args)=>life.failExplorationRead(...args),
  pauseLifeExploration:(...args)=>life.pauseExploration(...args),abandonLifeExploration:(...args)=>life.abandonExploration(...args),
  getLifeEvents:()=>[],getLifeEventStatus:()=>({pending:0,lastVideoAt:0,videoStartsToday:0}),
  offerLifeWake:()=>({ok:true}),settleLifeEvents:()=>({ok:true}),
  executeOpportunityRead:async bv=>{reads++;return {ok:true,bvid:bv,title:'实测元数据'}},
  executeCreatorSpace:async bv=>{creators++;return {ok:true,bvid:bv,accountUid:CRED.dedeuserid,creatorUid:'987654',videos:[{bvid:BV3,title:'作者作品'}]}},
  executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false}),
  getLifeWriteEvidence:async()=>({ok:false}),
  invokeModel:async prompt=>{prompts.push(prompt);return JSON.stringify(replies[choices++]||{action:'stop'})}
 })
 const result=await planner.tick()
 assert.equal(result.action,'resume_episode')
 assert.equal(result.result,'episode-continued')
 assert.equal(result.continuation.executed,3,'3 verified follow-up steps after independently completed home browse')
 assert.equal(reads,2);assert.equal(creators,1)
 assert.equal(prompts.length,5,'model independently decides each next action, including when to stop')
 assert.match(prompts[0],/recentLifeEpisodes/)
 const e=context.list()[0]
 assert.equal(e.steps,4);assert.equal(e.status,'paused')
 assert.equal(e.nextAt,time+35*60_000)
 assert.equal(life.intentions({includeClosed:true}).find(x=>x.id===first.id).nextAt,e.nextAt)
 assert.deepEqual(e.history.filter(x=>x.outcome==='verified').map(x=>x.action),[
  'browse_home','inspect_exploration','inspect_creator_space','inspect_exploration'])
 assert.equal(result.continuation.reason,'fish-chose-rest')
 assert.equal(context.list().find(x=>x.id===e.id)?.status,'paused')
 assert.equal(context.due(),false,'no forced immediately repeated model call')
}))

test('universal ledger receives real non-video Life reflections and accepted TODO reads, not merely homepage picks',()=>tmp(async dir=>{
 let time=T,account=A,calls=0
 const episodes=createUniversalLifeEpisodes({stateDir:dir,getAccountTag:()=>account,now:()=>time})
 const base={dataDir:dir,now:()=>time,getConfig:()=>config,getLifeAccountTag:()=>account,
   onEpisodeAction:x=>episodes.record(x),getLifeEpisodeContext:()=>episodes.list(),
   getLifeEvents:()=>[],getLifeEventStatus:()=>({pending:0,lastVideoAt:0,videoStartsToday:0}),
   getLifeCapabilities:()=>[],executeRead:async()=>({ok:true}),updateTodo:async()=>({ok:true}),
   getLifeIntents:()=>[],getLifeIntentions:()=>[],reflect:async()=>({ok:true,receiptId:'reflection-run:fixture'})}
 const reflection=createAutonomousPlanner({...base,getTodos:()=>[],
   reflectionStatus:()=>({pending:7,canAutoReflect:true}),
   invokeModel:async()=>{calls++;return JSON.stringify({action:'reflect'})}})
 const first=await reflection.tick({force:true})
 assert.equal(first.result,'completed')
 assert.equal(episodes.list()[0].lastAction,'reflect')
 assert.equal(episodes.list()[0].steps,1)
 time+=60_000
 const todo={id:'accepted-todo-01',type:'search_videos',title:'看看公开视频',status:'open',createdAt:time-1000}
 const read=createAutonomousPlanner({...base,getTodos:()=>[todo],reflectionStatus:()=>({pending:0,canAutoReflect:false}),
   invokeModel:async()=>{calls++;return JSON.stringify({action:'execute_read',id:todo.id})}})
 const second=await read.tick({force:true})
 assert.equal(second.result,'done')
 assert.equal(episodes.list().find(x=>x.lastAction==='execute_read')?.steps,1)
 assert.equal(calls,2)
 account=B
 assert.deepEqual(episodes.list(),[],'B must not see A\'s reflection or TODO histories')
}))

test('stalled first-step Episode is observable without forcing a model call or granting a send',()=>tmp(async dir=>{
 let time=T
 const life=createUniversalLifeEpisodes({stateDir:dir,getAccountTag:()=>A,now:()=>time})
 life.record({sourceRef:'intention:real',receiptId:'real-home-result',action:'browse_home',kind:'video',outcome:'verified'})
 time+=61*60_000
 const missing=life.health({eligibleSources:[]})
 assert.equal(missing.firstStepOnly,1)
 assert.equal(missing.staleFirstStep,1)
 assert.equal(missing.firstStepWithoutEligibleSource,1)
 assert.equal(life.due({eligibleSources:[]}),false,'cannot force a Life model with no original executable intention')
 assert.equal(life.health({eligibleSources:['intention:real']}).eligibleToResume,1)
 life.pauseLatest({delayMs:60*60_000})
 assert.equal(life.health().staleFirstStep,0,'voluntary rest must not look like a blocked first step')
 assert.equal(life.health().paused,1)
}))

test('explicit abandon closes canonical intention and its causal ledger through both planner entry paths',()=>tmp(async dir=>{
 for(const nested of [false,true]){
  const folder=join(dir,String(nested)),time=T
  const life=createLifeOpportunities({stateDir:folder,getCredential:()=>CRED,now:()=>time})
  const context=createUniversalLifeEpisodes({stateDir:folder,getAccountTag:()=>A,now:()=>time})
  const first=life.beginHomeExploration(ROUND,[{bvid:BV,title:'首页视频 1',picked:true},{bvid:BV2,title:'首页视频 2',picked:true}],A)
  assert.equal(first.ok,true)
  const ref='intention:'+first.id
  context.record({accountTag:A,sourceRef:ref,receiptId:'initial',action:'browse_home',kind:'exploration',outcome:'verified'})
  const replies=[...(nested?[{action:'resume_episode',id:first.id}]:[]),{action:'abandon_exploration',...(nested?{}:{id:first.id})}]
  let reads=0,calls=0;const journals=[]
  const planner=createAutonomousPlanner({dataDir:folder,now:()=>time,getConfig:()=>config,getTodos:()=>[],
   getLifeAccountTag:()=>A,getLifeEpisodeContext:()=>context.list(),getLifeEpisodeSourceState:ref=>context.sourceState(ref),onEpisodeAction:x=>context.record(x),
   getLifeIntentions:()=>life.continuations(),getActiveLifeIntentionReservations:()=>life.intentions({includeClosed:true,limit:20}),
   abandonLifeExploration:(...args)=>life.abandonExploration(...args),getLifeOpportunities:()=>[],getLifeIntentionCues:()=>[],recordLifeDecision:r=>journals.push(r),
   executeOpportunityRead:async()=>{reads++;return {ok:false}},executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false}),invokeModel:async()=>JSON.stringify(replies[calls++]||{action:'stop'})})
  const result=await planner.tick({force:true})
  assert.equal(result.action,nested?'resume_episode':'abandon_exploration')
  assert.equal(result.result,'fish-chose-to-stop')
  if(nested){assert.equal(result.continuation.executed,0);assert.equal(result.continuation.abandoned,true);assert.equal(result.continuation.reason,'fish-chose-to-stop');assert.equal(journals[0].continuationState,'completed');assert.equal(journals[0].continuationResultCode,'fish-chose-to-stop');assert.equal(journals[0].verifiedReadKind,'')}
  assert.equal(reads,0);assert.equal(calls,nested?2:1)
  assert.equal(life.intentions({includeClosed:true})[0].status,'abandoned')
  assert.equal(context.sourceState(ref).status,'completed');assert.equal(context.sourceState(ref).lastAction,'abandon_exploration')
  assert.equal(context.list().length,0)
 }
}))
