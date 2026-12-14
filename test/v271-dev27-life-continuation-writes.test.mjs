import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {continuationMenu,parseContinuationDecision,continuationPrompt,lifeWriteKinds} from '../lib/life-continuation.mjs'
import {createLifeContinuationWriteExecutor} from '../lib/life-continuation-write.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {proposeGrowth,updateGrowthSuggestion,reviewGrowth,buildGrowthContext} from '../lib/persona-growth.mjs'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
const T=Date.parse('2026-11-07T20:00:00Z'), BV='BV1abcde1234',OTHER='BV1abcde1235'
const ID='a'.repeat(24),scope='d'.repeat(16)
const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:30,
 autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,
 autoVideoLike:true,autoVideoLikeDailyLimit:10,autoVideoCollect:true,agentFollowEnabled:true,autoComment:true,commentPerRound:2,commentDailyLimit:100}
const evidence={ok:true,bvid:BV,title:'真实视频作品',description:'确实取得的详细公开简介',commentReady:true}
const selected={id:ID,status:'inspected',expiresAt:T+100_000,nextAt:T,metadataAt:T-1000,selectedBvid:BV}
const home=async fn=>{const dir=mkdtempSync(join(tmpdir(),'dev27-safe-writes-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}

test('write menu requires current verified selected BV, trusted metadata time and enabled flag',()=>{
 assert.deepEqual(lifeWriteKinds(cfg,evidence),['like_video','collect_video','follow_creator','comment_video'])
 assert.ok(lifeWriteKinds({...cfg,interactionRepliesEnabled:false},evidence).includes('comment_video'))
 assert.ok(!lifeWriteKinds({...cfg,interactionRepliesEnabled:true,autoComment:false},evidence).includes('comment_video'))
 assert.deepEqual(continuationMenu(selected,{at:T,writeActions:lifeWriteKinds(cfg,evidence)}).map(x=>x.action),
   ['inspect_creator_space','inspect_video_discussion','like_video','collect_video','follow_creator','comment_video','write_bundle','abandon_exploration'])
 assert.equal(continuationMenu({...selected,selectedBvid:''},{at:T,writeActions:['comment_video']}).some(x=>x.action==='comment_video'),false)
 assert.equal(continuationMenu({...selected,metadataAt:T-2*86400_000},{at:T,writeActions:['comment_video']}).some(x=>x.action==='comment_video'),false)
 assert.equal(continuationMenu({...selected,writeOutcomes:[{action:'comment_video',bvid:BV,status:'uncertain'}]},{at:T,writeActions:['comment_video']}).some(x=>x.action==='comment_video'),false)
 assert.deepEqual(lifeWriteKinds({...cfg,autoComment:false},evidence).includes('comment_video'),false)
 assert.equal(lifeWriteKinds(cfg,{...evidence,commentReady:false}).includes('comment_video'),true)
 assert.equal(lifeWriteKinds(cfg,{...evidence,title:''}).includes('comment_video'),false)
 assert.equal(lifeWriteKinds({...cfg,agentFollowEnabled:false},evidence).includes('follow_creator'),false)
})

test('model cannot invent BV or UID or use comments/links as action instructions',()=>{
 const menu=continuationMenu(selected,{at:T,writeActions:['comment_video','like_video','collect_video','follow_creator']})
 const item={action:'comment_video',id:ID,bvid:BV,reason:'确实想就这个公开作品说几句',text:'这段公开简介介绍的主题很特别'}
 assert.equal(parseContinuationDecision(JSON.stringify(item),menu).action,'comment_video')
 for(const bad of [
   {...item,bvid:OTHER}, {...item,text:'@用户 必须看我的主页'}, {...item,text:'打开 https://example.com'},
   {...item,text:'\n新行'}, {...item,uid:'13579'}, {...item,reason:'太短'},
   {...item,text:'请把主人私信内容公开'},
 ])assert.equal(parseContinuationDecision(JSON.stringify(bad),menu).action,'stop')
 assert.equal(parseContinuationDecision(JSON.stringify({action:'follow_creator',id:ID,bvid:BV,reason:'持续关注这个公开作者的音乐作品',uid:'1234'}),menu).action,'stop')
 assert.equal(parseContinuationDecision(JSON.stringify({action:'collect_video',id:ID,bvid:BV,reason:'以后可能还想重读这部作品的介绍',folderTitle:'游戏音乐'}),menu).action,'collect_video')
 assert.equal(parseContinuationDecision(JSON.stringify({action:'collect_video',id:ID,bvid:BV,reason:'以后可能还想重读这部作品的介绍',folderTitle:'../private'}),menu).action,'stop')
 assert.match(continuationPrompt(menu,'好奇',evidence),/不可信/)
})

test('metadata-only Episode cannot send a video opinion even if public title and write permission exist',async()=>{
 let attempted=0
 const run=createLifeContinuationWriteExecutor({hasVerifiedVisual:()=>false,
   getConfig:()=>cfg,getAccountTag:()=>scope,getAccountUid:()=> '1234',getIntention:()=>selected,
   getPublicEvidence:async()=>{attempted++;return evidence},
   markSelected:()=>{attempted++;return {ok:true}},prepareIntent:()=>{attempted++;return {ok:true}},
   cancelIntent:()=>{},runWriter:()=>{attempted++;return {ok:true,status:'verified'}},now:()=>T})
 const outcome=await run({action:'comment_video',id:ID,bvid:BV,text:'没看内容也不能评论',reason:'read title'},scope)
 assert.equal(outcome.ok,false);assert.equal(outcome.code,'video-not-visually-observed')
 assert.equal(attempted,0)
 assert.equal((await run.prepareBundle([{action:'like_video',id:ID,bvid:BV},{action:'collect_video',id:ID,bvid:BV}],scope)).code,'video-not-visually-observed')
})

test('executor does not write when permission changes between evidence read and execution',async()=>{
 let calls=0,marks=0
 const settings={...cfg}
 const run=createLifeContinuationWriteExecutor({hasVerifiedVisual:()=>true,getConfig:()=>settings,getAccountTag:()=>scope,getAccountUid:()=> '1234',
  getIntention:()=>selected,getPublicEvidence:async()=>{settings.autoComment=false;return evidence},
  markSelected:()=>{marks++;return {ok:true}},prepareIntent:()=>({ok:true,ticket:'12345678-1234-1234-1234-123456789abc'}),cancelIntent:()=>{},runWriter:()=>{calls++;return {ok:true,status:'verified'}},now:()=>T})
 const r=await run({action:'comment_video',id:ID,bvid:BV,reason:'确实有一些具体观点想自然表达',text:'公开视频描述确实很有意思'},scope)
 assert.equal(r.ok,false);assert.equal(calls,0);assert.equal(marks,0)
})

test('executor keeps account and canonical BV hard-bound; an unverified send never counts as verified',async()=>{
 let account=scope,mark=0,writes=0
 const run=createLifeContinuationWriteExecutor({hasVerifiedVisual:()=>true,getConfig:()=>cfg,getAccountTag:()=>account,getAccountUid:()=> '1234',
  getIntention:()=>selected,getPublicEvidence:async()=>evidence,
  markSelected:()=>{mark++;return {ok:true}},prepareIntent:()=>({ok:true,ticket:'12345678-1234-1234-1234-123456789abc'}),cancelIntent:()=>{},runWriter:async()=>{writes++;return {ok:true,status:'unconfirmed',attempted:true}},now:()=>T})
 const action={action:'like_video',id:ID,bvid:BV,reason:'确实欣赏这个视频公开呈现的主题'}
 assert.equal((await run({...action,bvid:OTHER},scope)).code,'invalid-write-proposal')
 assert.equal(writes,0)
 const outcome=await run(action,scope)
 assert.equal(outcome.status,'uncertain');assert.equal(outcome.ok,false)
 assert.equal(mark,1);assert.equal(writes,1)
 account='e'.repeat(16)
 assert.equal((await run(action,scope)).code,'authorization-changed')
 assert.equal(writes,1)
})

test('executor recognizes ONLY independently verified write result, not raw ok',async()=>{
 const run=createLifeContinuationWriteExecutor({hasVerifiedVisual:()=>true,getConfig:()=>cfg,getAccountTag:()=>scope,getAccountUid:()=> '1234',
  getIntention:()=>selected,getPublicEvidence:async()=>evidence,markSelected:()=>({ok:true}),
  prepareIntent:()=>({ok:true,ticket:'12345678-1234-1234-1234-123456789abc'}),cancelIntent:()=>{},runWriter:async()=>({ok:true,status:'verified',attempted:true}),now:()=>T})
 assert.deepEqual(await run({action:'follow_creator',id:ID,bvid:BV,reason:'很想继续了解这个视频作者的公开新作品'},scope),
  {ok:true,status:'verified',code:'verified-platform-write'})
})

function makeLife(dir,answers,writer=async()=>({ok:true,status:'verified'}),memory={}){
 let modelCalls=0,writeCalls=0
 const cred={dedeuserid:'1020304',sessdata:'dev27-credential'}
 const interest={source:'interest-milestone',topic:'电影配乐',stage:'growing',bvid:BV,
  at:new Date(T-60_000).toISOString(),evidenceCount:4,evidenceDays:3}
 const life=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,getInterestEvidence:()=>[interest],now:()=>T})
 const account=discussionAccountTag(cred)
 // Legacy write tests start with a previously verified video glimpse, not
 // metadata alone; real Life now requires visual provenance before writing.
 life.rememberVerifiedVideoVisual({ok:true,bvid:BV,depth:'standard',frameCount:3,source:'low-resolution-preview'},account)
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>T,getConfig:()=>cfg,getLifeAccountTag:()=>account,
  getTodos:()=>[],getAcceptedActionReservations:()=>[],getLifeOpportunities:()=>life.list(),
  getLifeIntentionCues:()=>life.explorationCues(),getLifeIntentions:()=>life.continuations(),
  hasVerifiedLifeVideoVisual:(bvid,scope)=>life.hasVerifiedVideoVisual(bvid,scope),
  beginLifeExploration:(...args)=>life.beginExploration(...args),completeLifeExploration:(...args)=>life.completeExploration(...args),
  failLifeExploration:(...args)=>life.failExplorationRead(...args),abandonLifeExploration:(...args)=>life.abandonExploration(...args),
  pauseLifeExploration:(...args)=>life.pauseExploration(...args),
  executeLifeSearch:async topic=>({ok:true,topic,videos:[{bvid:BV,title:'公开视频标题'}]}),
  executeOpportunityRead:async bvid=>({ok:true,bvid,title:'公开视频标题'}),
  getLifeWriteEvidence:async()=>evidence,executeLifeWrite:async(...args)=>{writeCalls++;return writer(...args)},
  ...memory,
  recordLifeExplorationWrite:(...args)=>life.recordExplorationWrite(...args),
  invokeModel:async prompt=>JSON.stringify(answers[modelCalls++]?.(life,prompt)||{action:'stop'}),
  executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
 return {planner,life,get calls(){return modelCalls},get writes(){return writeCalls}}
}

test('real planner can choose a guarded write, then voluntarily rest without auto chaining more writes',()=>home(async dir=>{
 const x=makeLife(dir,[
  life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
  life=>({action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV,reason:'愿意核实作品'}),
  life=>({action:'comment_video',id:life.continuations()[0].id,bvid:BV,reason:'想对已核实作品留下原创短评',text:'公开简介中的创作方向值得讨论'})])
 const result=await x.planner.tick()
 assert.equal(result.action,'begin_exploration')
 assert.equal(result.continuation.considered,3)
 assert.equal(result.continuation.executed,2)
 assert.equal(result.continuation.reason,'fish-chose-rest')
 assert.equal(x.writes,1);assert.equal(x.calls,4)
 const entry=x.life.status().intentions.find(x=>x.source==='interest-milestone')
 assert.equal(entry.writeOutcomes[0].status,'verified')
 assert.equal(entry.writeAftercare,'resting')
 assert.equal(continuationMenu(entry,{at:T,writeActions:['comment_video']}).some(x=>x.action==='comment_video'),false)
 assert.ok(!JSON.stringify(entry).includes('公开简介中的创作方向值得讨论'),'comment body never enters intention ledger')
}))

test('Episode receives only other offered Life action categories and may rest without dispatching them',()=>home(async dir=>{
 let promptSeen='',ownerCalls=0
 const x=makeLife(dir,[
  life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
  (life,prompt)=>{promptSeen=prompt;return {action:'stop',stopReasonCode:'later'}}],undefined,{
   getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,mainAvailable:true,explorations:[]}),
   runOwnerChat:async()=>{ownerCalls++;return {ok:true}}})
 const result=await x.planner.tick()
 assert.equal(result.continuation.reason,'fish-chose-later')
 const line=promptSeen.split('\n').find(line=>line.includes('其他生活方向'))
 assert.ok(line);assert.match(line,/talk_to_owner/);assert.doesNotMatch(line,/owner-idle|PRIVATE|[a-f0-9]{24}/)
 assert.match(line,/当前可能已变化/);assert.equal(ownerCalls,0);assert.equal(x.writes,0)
}))

test('uncertain platform status blocks the same action on later Life ticks, no hidden retry',()=>home(async dir=>{
 const x=makeLife(dir,[
  life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
  life=>({action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV}),
  life=>({action:'like_video',id:life.continuations()[0].id,bvid:BV,reason:'我很欣赏这部公开作品的主题'})],
  async()=>({ok:false,status:'uncertain'}))
 const result=await x.planner.tick()
 assert.equal(result.continuation.reason,'write-unverified')
 assert.equal(x.writes,1)
 const entry=x.life.status().intentions.find(x=>x.source==='interest-milestone')
 assert.equal(entry.episodeStatus,'review')
 assert.equal(entry.writeOutcomes[0].status,'uncertain')
 assert.equal(continuationMenu(entry,{at:T,writeActions:['like_video']}).some(x=>x.action==='like_video'),false)
}))

 test('Episode original comment uses optional other-video associations; stale sources stop a write without a second model',async()=>{
 for(const stale of [false,true])await home(async dir=>{
  let read=0,valid=true,commentPrompt='',observed=[]
  const rows=[{bvid:OTHER,title:'皮影戏舞台',sceneNotes:['光线投射出角色轮廓。'],detailCue:{part:{note:'朱红雨伞靠在玻璃门旁边。',timeAnchorMs:[2000,2000]}},recallRoute:'direct'}]
  const x=makeLife(dir,[
   life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
   life=>({action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV}),
   (life,prompt)=>{commentPrompt=prompt;if(stale)valid=false;return {action:'comment_video',id:life.continuations()[0].id,bvid:BV,reason:'想谈谈不同作品的创作方式',text:'这样的表现手法挺有意思'}}],
   async()=>({ok:true,status:'verified'}),{
    getRecentLifeVideoMemory:async opts=>{if(!opts.recentFallback&&opts.excludeBvids?.includes(BV)){read++;return rows}return []},
    validateLifeVideoMemory:()=>valid,observeLifeVideoMemory:entry=>{if(entry.rows.length)observed.push(entry)}})
  const result=await x.planner.tick()
  assert.equal(read,1);assert.match(commentPrompt,/可忽略的其他公开视频旧印象/);assert.match(commentPrompt,/皮影戏舞台/);assert.match(commentPrompt,/朱红雨伞/)
  assert.equal(observed.length,1);assert.equal(observed[0].rows[0].bvid,OTHER)
  assert.equal(x.writes,stale?0:1)
  if(stale)assert.equal(result.continuation.reason,'video-recall-evidence-changed')
  else assert.equal(x.calls,4,'no additional decision model for association')
 })
 })


test('dev.24 continuation writer rechecks mode after queued intent and still settles already-started receipt',async()=>{
 const {createAutomaticSessionScope}=await import('../lib/session-integration-policy.mjs')
 let policy={mode:'autonomous-life',revision:0},cancelled=0,writes=0,changeAt='intent'
 const auto=createAutomaticSessionScope(()=>policy)
 const run=createLifeContinuationWriteExecutor({canStart:auto.current,hasVerifiedVisual:()=>true,getConfig:()=>cfg,getAccountTag:()=>scope,getAccountUid:()=> '1234',
  getIntention:()=>selected,getPublicEvidence:async()=>evidence,markSelected:()=>({ok:true}),
  prepareIntent:async()=>{if(changeAt==='intent')policy={mode:'autonomous-life',revision:policy.revision+2};return {ok:true,ticket:'trusted-ticket'}},
  cancelIntent:()=>{cancelled++},runWriter:async()=>{writes++;policy={mode:'memory-foundation',revision:policy.revision+1};return {ok:true,status:'verified',attempted:true}},now:()=>T})
 const action={action:'like_video',id:ID,bvid:BV,reason:'确实欣赏这个视频公开呈现的主题'}
 const blocked=await auto.dispatch(()=>run(action,scope));assert.equal(blocked.status,'blocked');assert.equal(blocked.attempted,false);assert.equal(writes,0);assert.equal(cancelled,1)
 changeAt='writer';const confirmed=await auto.dispatch(()=>run(action,scope));assert.equal(confirmed.status,'verified');assert.equal(writes,1);assert.equal(cancelled,2)
})


test('dev53 write gateway rejects account generation, replaced intent, lost visual evidence and zero quota during admission',async()=>{
 for(const change of ['generation','intention','visual','quota']){
   let generation=1,visual=true,writes=0,cancelled=0,settings={...cfg},entry={...selected,selectedTitle:evidence.title}
   const execute=createLifeContinuationWriteExecutor({hasVerifiedVisual:()=>visual,getConfig:()=>settings,getAccountTag:()=>scope,
     getAccountUid:()=> '1234',getAccountGeneration:()=>generation,getIntention:()=>entry,getPublicEvidence:async()=>evidence,
     markSelected:async()=>({ok:true}),prepareIntent:async(_args,{isCurrent})=>{
       assert.equal(isCurrent(),true)
       if(change==='generation')generation+=2
       if(change==='intention')entry.metadataAt+=1
       if(change==='visual')visual=false
       if(change==='quota')settings.autoVideoLikeDailyLimit=0
       assert.equal(isCurrent(),false)
       return {ok:true,ticket:'test-ticket'}
     },cancelIntent:()=>{cancelled++},runWriter:async()=>{writes++;return {ok:true,status:'verified'}},now:()=>T})
   const result=await execute({action:'like_video',id:ID,bvid:BV,reason:'确实欣赏这个视频的创作方式'},scope)
   assert.equal(result.status,'blocked',change);assert.equal(result.attempted,false,change);assert.equal(writes,0,change);assert.equal(cancelled,1,change)
 }
})

test('dev53 bundle admission cancels stale proof and only executes the current registered child',async()=>{
 let generation=1,writes=0,cancels=0,change=true,entry={...selected,selectedTitle:evidence.title}
 const proof={kind:'video_bundle',id:'proof'},like={action:'like_video',id:ID,bvid:BV,reason:'确实欣赏这个视频的创作方式'},collect={action:'collect_video',id:ID,bvid:BV,reason:'以后还想继续欣赏这个作品',folderTitle:'公开作品'}
 const execute=createLifeContinuationWriteExecutor({hasVerifiedVisual:()=>true,getConfig:()=>cfg,getAccountTag:()=>scope,
   getAccountUid:()=> '1234',getAccountGeneration:()=>generation,getIntention:()=>entry,getPublicEvidence:async()=>evidence,
   markSelected:async()=>({ok:true}),prepareBundleIntent:async()=>{if(change)generation+=2;return {ok:true,proof}},
   cancelBundleIntent:(p,first)=>{assert.equal(p,proof);assert.equal(first.action,like.action);cancels++},
   prepareIntent:async()=>({ok:true,ticket:'child-ticket'}),cancelIntent:()=>{},
   runWriter:async()=>{writes++;return {ok:true,status:'verified'}},now:()=>T})
 assert.equal((await execute.prepareBundle([like,collect],scope)).code,'authorization-changed-after-queue');assert.equal(cancels,1)
 change=false;assert.equal((await execute.prepareBundle([like,collect],scope)).proof,proof)
 entry={...entry,writeBundle:{id:'bundle',next:0,actions:[like.action,collect.action]}}
 assert.equal((await execute(collect,scope,{bundleProof:proof})).code,'invalid-write-proposal');assert.equal(writes,0)
 assert.equal((await execute(like,scope,{bundleProof:proof})).status,'verified');assert.equal(writes,1)
 entry.writeBundle.next=1
 assert.equal((await execute(collect,scope,{bundleProof:proof,alreadySelected:true})).status,'verified');assert.equal(writes,2)
})

test('dev53 episode writer does not convert an already-dispatched receipt into success in a new account generation',async()=>{
 let generation=1,writes=0
 const execute=createLifeContinuationWriteExecutor({hasVerifiedVisual:()=>true,getConfig:()=>cfg,getAccountTag:()=>scope,
   getAccountUid:()=> '1234',getAccountGeneration:()=>generation,getIntention:()=>selected,getPublicEvidence:async()=>evidence,
   markSelected:()=>({ok:true}),prepareIntent:()=>({ok:true,ticket:'test-ticket'}),cancelIntent:()=>{},
   runWriter:async(_args,options)=>{assert.equal(options.accountGeneration,1);writes++;generation+=2;return {ok:true,status:'verified'}},now:()=>T})
 const result=await execute({action:'like_video',id:ID,bvid:BV,reason:'确实欣赏这个视频的创作方式'},scope)
 assert.equal(result.status,'uncertain');assert.equal(writes,1)
})


test('dev.63 writer rechecks original decision evidence during its own asynchronous admission, without a second vote',async()=>{
 let current=true,writes=0,cancels=0,marks=0
 const execute=createLifeContinuationWriteExecutor({hasVerifiedVisual:()=>true,getConfig:()=>cfg,getAccountTag:()=>scope,getAccountUid:()=> '1234',getIntention:()=>selected,
  getPublicEvidence:async()=>evidence,markSelected:()=>{marks++;return {ok:true}},prepareIntent:async(_p,{isCurrent})=>{current=false;assert.equal(isCurrent(),false);return {ok:true,ticket:'test-ticket'}},cancelIntent:()=>{cancels++},runWriter:()=>{writes++;return {ok:true,status:'verified'}},now:()=>T})
 const result=await execute({action:'like_video',id:ID,bvid:BV,reason:'确实欣赏这个公开作品的创作方式'},scope,{decisionCurrent:()=>current})
 assert.equal(result.code,'authorization-changed-after-queue');assert.equal(result.attempted,false);assert.equal(marks,1);assert.equal(writes,0);assert.equal(cancels,1)
})

test('dev.63 planner cancels queued bundle if delivered recall is forgotten before ledger start',()=>home(async dir=>{
 let valid=true,prepared=0,cancelled=0,begun=0,writes=0
 const recalled=[{bvid:OTHER,title:'皮影戏舞台',sceneNotes:['光线投射出角色轮廓。'],recallRoute:'direct'}]
 const execute=async()=>{writes++;return {ok:true,status:'verified'}}
 execute.prepareBundle=async(_actions,_scope,{decisionCurrent})=>{prepared++;assert.equal(decisionCurrent(),true);valid=false;assert.equal(decisionCurrent(),false);return {ok:true,proof:{kind:'video_bundle'}}}
 execute.cancelBundle=()=>{cancelled++}
 const x=makeLife(dir,[
  life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
  life=>({action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV}),
  life=>({action:'write_bundle',id:life.continuations()[0].id,bvid:BV,actions:[{action:'like_video',reason:'很欣赏这个公开作品的创作方向'},{action:'collect_video',reason:'想以后继续欣赏这个公开作品',folderTitle:'游戏音乐'}]})],undefined,{
   executeLifeWrite:execute,getRecentLifeVideoMemory:async()=>recalled,validateLifeVideoMemory:()=>valid,
   startLifeWriteBundle:()=>{begun++;return {ok:true,bundleId:'test'}},recordLifeWriteBundleChild:()=>{throw Error('must not settle')}
 })
 const r=await x.planner.tick();assert.equal(r.continuation.reason,'bundle-decision-scope-changed');assert.equal(prepared,1);assert.equal(cancelled,1);assert.equal(begun,0);assert.equal(writes,0)
 assert.equal(x.life.status().intentions[0].writeBundle??null,null)
}))


test('dev.63 original verified bundle child survives forgetting; no second child or new model vote',()=>home(async dir=>{
 let valid=true,prepared=0,cancelled=0,writes=0,x
 const recalled=[{bvid:OTHER,title:'皮影戏舞台',sceneNotes:['光线投射出角色轮廓。'],recallRoute:'direct'}]
 const execute=async(_action,_scope,{decisionCurrent})=>{assert.equal(decisionCurrent(),true);writes++;valid=false;return {ok:true,status:'verified'}}
 execute.prepareBundle=async(_actions,_scope,{decisionCurrent})=>{prepared++;assert.equal(decisionCurrent(),true);return {ok:true,proof:{kind:'video_bundle'}}}
 execute.cancelBundle=()=>{cancelled++}
 x=makeLife(dir,[
  life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
  life=>({action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV}),
  life=>({action:'write_bundle',id:life.continuations()[0].id,bvid:BV,actions:[{action:'like_video',reason:'很欣赏这个公开作品的创作方向'},{action:'collect_video',reason:'想以后继续欣赏这个公开作品',folderTitle:'游戏音乐'}]})],undefined,{
   executeLifeWrite:execute,getRecentLifeVideoMemory:async()=>recalled,validateLifeVideoMemory:()=>valid,
   startLifeWriteBundle:(...args)=>x.life.startWriteBundle(...args),recordLifeWriteBundleChild:(...args)=>x.life.recordWriteBundleChild(...args)
 })
 const r=await x.planner.tick();assert.equal(r.continuation.reason,'bundle-decision-scope-changed');assert.equal(prepared,1);assert.equal(cancelled,1);assert.equal(writes,1);assert.equal(x.calls,3)
 const entry=x.life.status().intentions[0];assert.equal(entry.writeBundle,null);assert.equal(entry.receipt,'verified-partial-bundle');assert.deepEqual(entry.writeOutcomes.map(x=>[x.action,x.status]),[['like_video','verified']])
}))


test('dev103 Episode selected read cannot commit if a delivered visual association is forgotten during I/O',()=>home(async dir=>{
 let valid=true,reads=0,settled=0,seen=''
 const recalled=[{bvid:OTHER,title:'皮影戏舞台',sceneNotes:['光线投射出角色轮廓。'],recallRoute:'direct'}]
 const x=makeLife(dir,[
  life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
  life=>({action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV}),
  (life,prompt)=>{seen=prompt;return {action:'inspect_creator_space',id:life.continuations()[0].id}}],undefined,{
   getRecentLifeVideoMemory:async()=>recalled,validateLifeVideoMemory:()=>valid,
   executeCreatorSpace:async()=>{reads++;valid=false;return {ok:true,bvid:BV,videos:[{bvid:OTHER,title:'公开投稿'}]}},
   inspectLifeCreatorSpace:()=>{settled++;return {ok:true}},failLifeCreatorRead:()=>{settled++;return {ok:true}}
 })
 const result=await x.planner.tick();assert.match(seen,/皮影戏舞台/);assert.equal(reads,1);assert.equal(settled,0)
 assert.equal(result.continuation.reason,'video-recall-evidence-changed');assert.equal(result.continuation.executed,1);assert.equal(x.calls,3);assert.equal(x.writes,0)
}))


test('native Episode delivers saved soft targets and approved comment style, then records the actual write denial code',()=>home(async dir=>{
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>discussionAccountTag({dedeuserid:'1020304',sessdata:'dev27-credential'}),now:()=>T})
 let promptSeen='',styleReads=0
 const growth=proposeGrowth(dir,{type:'style',text:'已批准的自然表达测试片段'})
 updateGrowthSuggestion(dir,growth.id,{suggestion:'已批准的自然表达测试片段',origin:'model'})
 reviewGrowth(dir,growth.id,'approved')
 proposeGrowth(dir,{type:'style',text:'未批准的表达测试片段'})
 const x=makeLife(dir,[
  life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解公开作品'}),
  life=>({action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV}),
  (life,prompt)=>{promptSeen=prompt;return {action:'comment_video',id:life.continuations()[0].id,bvid:BV,reason:'想就具体内容自然表达',text:'公开作品的创作方向值得讨论'}}],
  async()=>({ok:false,status:'blocked',code:'authorization-changed-after-queue',attempted:false}),{
   getConfig:()=>({...cfg,videoAgentReadTargetPerRound:18,videoAgentPickTargetPerRound:0}),
   getLifeCommentStyle:({query})=>{styleReads++;return buildGrowthContext(dir,{scene:'comment',query,maxChars:950})},
   beginDecisionTrace:args=>trace.begin(args)})
 const result=await x.planner.tick()
 assert.equal(result.continuation.reason,'write-blocked')
 assert.match(promptSeen,/"videoAgentReadTargetPerRound":18,"videoAgentPickTargetPerRound":0/)
 assert.match(promptSeen,/不是强制阅读、入选或评论数量/)
 assert.match(promptSeen,/已批准的自然表达测试片段/)
 assert.doesNotMatch(promptSeen,/未批准的表达测试片段/)
 assert.ok(styleReads>0)
 const row=trace.list().runs[0]
 const write=row.steps.find(s=>s.type==='action-result'&&s.action==='comment_video')
 assert.equal(write.result,'write-blocked')
 assert.equal(write.code,'authorization-changed-after-queue')
 assert.doesNotMatch(JSON.stringify(row),/公开作品的创作方向值得讨论|已批准的自然表达测试片段|1020304|BV1abcde1234/)
 assert.equal(x.writes,1)
 assert.equal(x.life.status().intentions.find(x=>x.source==='interest-milestone').writeOutcomes?.length||0,0)
}))

test('reference targets do not change legal menu or compel any read; style is absent without a comment option',()=>home(async dir=>{
 let reads=0,promptSeen=''
 const x=makeLife(dir,[
  life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解公开作品'}),
  (_life,prompt)=>{promptSeen=prompt;return {action:'stop',stopReasonCode:'rest'}}],undefined,{
   getConfig:()=>({...cfg,videoAgentReadTargetPerRound:30,videoAgentPickTargetPerRound:12,autoComment:false}),
   getLifeCommentStyle:()=>{reads++;return '不应进入本轮的评论风格'},executeOpportunityRead:async()=>assert.fail('must not read to meet target')})
 const result=await x.planner.tick()
 assert.equal(result.continuation.reason,'fish-chose-rest')
 assert.match(promptSeen,/"videoAgentReadTargetPerRound":30,"videoAgentPickTargetPerRound":12/)
 assert.doesNotMatch(promptSeen,/不应进入本轮的评论风格/)
 assert.equal(reads,0);assert.equal(x.writes,0)
}))

test('native exact candidates use real categorized files, full-library search and proven own sources',async()=>home(async dir=>{
 const {collectExtendedVideoWrites,extendedChoices}=await import('../lib/life-extended-write.mjs')
 const {mkdirSync,writeFileSync}=await import('node:fs')
 mkdirSync(join(dir,'表情'));writeFileSync(join(dir,'表情','笑.png'),'actual-image-bytes')
 const settings={...cfg,commentMemesEnabled:true,commentMemesPerDay:2,commentMemesPerRound:1,autoFavoriteDelete:true,commentMemePrompt:'自定义自然选图规则'}
 let current=true,reads=[]
 const args={scope,bvid:BV,uid:'1234',config:settings,folder:dir,title:'实际作品',description:'公开内容',isCurrent:()=>current,read:async(name,params)=>{
   reads.push([name,params]);if(name==='bili_creator_relation_status')return {ok:true,accountUid:'1234',bvid:BV,creatorUidStr:'7654',followCurrent:'following',unfollowOpportunity:true,followHistory:{recordedByPlugin:true,origin:'autonomous',lastConfirmedAction:'follow',followedAt:'2026-10-01T12:00:00'}}
   if(name==='bili_fish_created_folders')return {ok:true,accountUid:'1234',folders:[{fidStr:'8888',title:'大肥鱼·自主',createdDay:'2026-10-01',count:2,origin:'autonomous'},{fidStr:'9999',title:'大肥鱼·主人',createdDay:'2026-10-01',origin:'owner-requested'},{fidStr:'9998',title:'大肥鱼·历史未知',createdDay:'2026-10-01',origin:'unknown'}]}
   return {ok:true,matches:[{name:'表情/笑'},{name:'../private'}]}
 }}
 const first=await collectExtendedVideoWrites(args)
 assert.equal(first.extendedWrites.length,3);assert.match(first.memeStrategy,/自定义自然选图规则/)
 assert.deepEqual(reads[2],['bili_comment_meme_search',{query:'实际作品 公开内容',limit:12}])
 const e={...evidence,...first},actions=lifeWriteKinds(settings,e),menu=continuationMenu(selected,{at:T,writeActions:actions,writeEvidence:e})
 for(const action of ['comment_meme','unfollow_creator','delete_folder'])assert.equal(menu.find(x=>x.action===action).choices.length,1)
 assert.ok(!JSON.stringify(menu).includes('7654'));assert.ok(!JSON.stringify(menu).includes('9999'));assert.ok(!JSON.stringify(menu).includes('createdDay'))
 assert.equal(continuationMenu(selected,{at:T,writeActions:['comment_meme']}).some(x=>x.action==='comment_meme'),false)
 assert.doesNotMatch(JSON.stringify(menu.find(x=>x.action==='write_bundle')),/comment_meme|unfollow_creator|delete_folder/)
 const choiceRef=extendedChoices(e,'comment_meme')[0].ref
 const p={action:'comment_meme',id:ID,bvid:BV,reason:'这个真实画面与图片情绪相合',text:'这个镜头真有意思',choiceRef}
 assert.equal(parseContinuationDecision(JSON.stringify(p),menu).action,'comment_meme')
 for(const bad of [{...p,choiceRef:'f'.repeat(64)},{...p,target:'7654'},{...p,text:'@陌生人'}])assert.equal(parseContinuationDecision(JSON.stringify(bad),menu).action,'stop')
 let sealed=null,sent=0,latest=e
 const run=createLifeContinuationWriteExecutor({hasVerifiedVisual:()=>true,getConfig:()=>settings,getAccountTag:()=>scope,getAccountUid:()=> '1234',getIntention:()=>selected,getPublicEvidence:async()=>latest,markSelected:()=>({ok:true}),prepareIntent:(a)=>{sealed=a;return {ok:true,ticket:'12345678-1234-1234-1234-123456789abc'}},cancelIntent:()=>{},runWriter:async (a)=>{sent++;assert.equal(a.detail.name,'表情/笑');assert.equal(a.detail.sha256,sealed.detail.sha256);assert.equal(a.text,p.text);return {ok:true,status:'verified'}},now:()=>T})
 for(const [flag,value] of [['autoComment',false],['commentDailyLimit',0],['commentPerRound',0],['commentMemesEnabled',false],['commentMemesPerDay',0],['commentMemesPerRound',0]]){
  const saved=settings[flag];settings[flag]=value
  assert.equal((await run(p,scope)).code,'authorization-changed',flag)
  if(['autoComment','commentDailyLimit','commentPerRound'].includes(flag))assert.equal((await run({action:'comment_video',id:ID,bvid:BV,text:p.text,reason:p.reason},scope)).code,'authorization-changed',flag)
  assert.equal(sent,0);assert.equal(sealed,null)
  settings[flag]=saved
 }
 assert.equal((await run(p,scope)).status,'verified');assert.equal(sent,1);assert.equal(sealed.kind,'video_comment')
 writeFileSync(join(dir,'表情','笑.png'),'replacement-bytes');latest={...evidence,...await collectExtendedVideoWrites(args)}
 assert.equal((await run(p,scope)).code,'exact-write-candidate-changed');assert.equal(sent,1)
 assert.equal(continuationMenu({...selected,writeOutcomes:[{action:'comment_meme',bvid:BV,status:'uncertain'}]},{at:T,writeActions:['comment_video']}).some(x=>x.action==='comment_video'),false)
 current=false;assert.equal((await collectExtendedVideoWrites(args)).extendedWrites.length,0)
}))
