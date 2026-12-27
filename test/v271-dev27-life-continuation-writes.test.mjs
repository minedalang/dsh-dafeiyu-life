import test from 'node:test'
import {createHash} from 'node:crypto'
import {lifeEpisodeCommentReceiptRef} from '../lib/life-universal-episodes.mjs'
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
  startLifeSingleWrite:(...a)=>life.startSingleWrite(...a),getLifeWriteIntention:(...a)=>life.writeIntention(...a),recordLifeExplorationWrite:(...args)=>life.recordExplorationWrite(...args),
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

// Original Planner -> exact Life seal -> actual HTTP bridge -> original
// Coordinator/Gateway -> the already budgeted next model request. Only the
// external writer/verification and model provider are offline fixtures.
for(const mode of ['valid','zero','omitted','wrong-ref','duplicate-ref','memory-disabled','generation-changed','memory-failed','unverified','permission-revoked','forgotten','settlement-failed','invalid-imprint','emotion-disabled','reselection-forgotten','like','collect','follow','unfollow','delete','meme'])test('verified action same-turn imprint: '+mode,()=>home(async dir=>{
 const {createLifeVideoActionBridge}=await import('../lib/life-video-action-bridge.mjs')
 const {createLifeWillingness}=await import('../lib/life-willingness.mjs')
 const {verifiedLifeActionEvent,publicCommentReceiptProof,publicCommentWordsEvent}=await import('../lib/life-action-memory.mjs')
 const {createLifeMemoryGateway}=await import('../lib/life-memory-gateway.mjs')
 const {createLifeMemoryCoordinator}=await import('../lib/life-memory-coordinator.mjs')
 const {createEmotionalState}=await import('../lib/emotional-state.mjs')
 const {createLifeMemoryDetailStore}=await import('../lib/life-memory-details.mjs')
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const uid='1020304',account=discussionAccountTag({dedeuserid:uid,sessdata:'dev27-credential'})
 let generation=0,platformWrites=0,modelVotes=0,settlementCalls=0,source,view
 const settings={...cfg,mainSessionMemoryEnabled:true,emotionSystemEnabled:true,autoFavoriteDelete:true,commentMemesEnabled:true,commentMemesPerDay:2,commentMemesPerRound:2}
 const {extendedWriteCandidate}=await import('../lib/life-extended-write.mjs')
 const variants={like:['like_video','video_like','bili_video_like'],collect:['collect_video','video_collect','bili_video_collect'],follow:['follow_creator','video_follow','bili_follow_creator'],unfollow:['unfollow_creator','video_unfollow','bili_unfollow_creator','7654',{type:'unfollow',followedAt:'2026-10-01T12:00:00'}],delete:['delete_folder','video_folder_delete','bili_favorite_folder_delete','8888',{type:'folder',title:'自主收藏夹',createdDay:'2026-10-01'}],meme:['comment_meme','video_comment','bili_reply',BV,{type:'meme',name:'笑',sha256:'a'.repeat(64)}]}
 const [action,kind,tool,target=BV,detail]=variants[mode]||['comment_video','video_comment','bili_reply']
 const candidate=detail?extendedWriteCandidate({scope:account,bvid:BV,action,target,detail,label:'实际候选'}):null
 const writeEvidence={...evidence,extendedWrites:candidate?[candidate]:[]}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,getConfig:()=>settings,now:()=>T})
 const coordinator=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:gateway,lifeReflection:{addEvents:()=>({ok:true})},getAccountTag:()=>account,now:()=>T})
 const state=createEmotionalState({dataDir:dir,now:()=>T})
 const w=createLifeWillingness({dataDir:dir,getAccountTag:()=>account,getContext:()=>({voice:'鱼鱼'}),invokeModel:async()=>{modelVotes++;throw Error('unexpected willingness')},now:()=>T})
 // Exercise the actual host callback body rather than recreating admission logic.
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8').replaceAll('\r\n','\n')
 const begin=host.indexOf('  const rememberVerifiedLifeAction='),end=host.indexOf('  // One-time per bound account migration',begin)
 assert.ok(begin>=0&&end>begin)
 const remember=runInNewContext(host.slice(begin,end)+'\nrememberVerifiedLifeAction',{verifiedLifeActionEvent,trustedLifeAccountTag:()=>account,lifeMemoryCoordinator:mode==='memory-failed'?{recordEvents:async()=>({ok:false,admitted:false})}:coordinator})
 const receiptStart=host.indexOf('  const rememberPublicCommentReceipt='),receiptEnd=host.indexOf('  const shareMemoryBackfilled=',receiptStart)
 const publicReceipt=runInNewContext(host.slice(receiptStart,receiptEnd)+'\nrememberPublicCommentReceipt',{rememberVerifiedLifeAction:remember,publicCommentWordsEvent,verifiedLifeActionEvent,cfg:settings,lifeMemoryCoordinator:coordinator,createHash,lifeEpisodeCommentReceiptRef,queueAutomaticCommentVisibility:proof=>assert.equal(proof.accountTag,account),lifeAgentEvents:{recordVerifiedCompletion:({kind,commentReceiptRef})=>{assert.equal(kind,'video_comment');assert.match(commentReceiptRef,/^[a-f0-9]{24}$/);return {ok:true}}},log:()=>{}})
 const videoStart=host.indexOf('    onVerifiedAction:({kind,target,scope,sourceId,at,episodeId,receiptId,commentText})=>{'),videoEnd=host.indexOf('    onCommentReview:',videoStart)
 assert.ok(videoStart>=0&&videoEnd>videoStart)
 const hostVideoReceipt=runInNewContext('({'+host.slice(videoStart,videoEnd)+'}).onVerifiedAction',{trustedLifeAccountTag:()=>account,parseSeenTable:()=>[{picked:true,bvid:BV,title:evidence.title}],lifeOpportunities:{continuations:()=>[]},lifeActionAttribution:{verified:()=>{}},rememberVerifiedLifeAction:remember,publicCommentReceiptProof,rememberPublicCommentReceipt:publicReceipt,log:()=>{}})
 const bridge=createLifeVideoActionBridge({getAccountUid:()=>uid,getAccountTag:()=>account,getAccountGeneration:()=>generation,now:()=>T,
  choose:async()=>{modelVotes++;throw Error('unexpected choice')},verify:(...a)=>w.verify(...a),receipt:(...a)=>w.receipt(...a),
  verifyPlatformState:async()=>{if(mode==='permission-revoked')settings.autoComment=false;return mode!=='unverified'},onVerifiedAction:async row=>{
   // Execute the actual host video projection, including numeric targets
   // which must not be re-labelled as the current Episode's BV.
   const result=await hostVideoReceipt(row)
   source=result.actionEvent;return result
  }})
 try{
  await bridge.start()
  const post=async(path,body)=>{const env=bridge.env(),r=await fetch(env.BILI_LIFE_ACTION_URL+path,{method:'POST',headers:{authorization:'Bearer '+env.BILI_LIFE_ACTION_TOKEN,'content-type':'application/json'},body:JSON.stringify(body)});return r.json()}
  const other=verifiedLifeActionEvent({action:'video_comment',accountTag:account,sourceId:'old-action-same-bv',bvid:BV,title:evidence.title,at:T-1000,verified:true})
  assert.equal(gateway.recordEvents([other]).added,1)
  const x=makeLife(dir,[
   life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
   life=>({action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV,reason:'愿意核实作品'}),
   life=>({action,id:life.continuations()[0].id,bvid:BV,reason:'想对已核实作品做出自主选择',...(kind==='video_comment'?{text:'公开简介中的创作方向值得讨论'}:{}),...(action==='collect_video'?{folderTitle:'公开作品'}:{}),...(candidate?{choiceRef:candidate.ref}:{})}),
   (life,prompt)=>{
    const line=prompt.split('\n').find(s=>s.startsWith('【本轮已独立核验的实际行动】'))
    if(line)view=JSON.parse(line.slice('【本轮已独立核验的实际行动】'.length))
    if(mode==='memory-disabled')settings.mainSessionMemoryEnabled=false
    if(mode==='generation-changed')generation++
    if(mode==='emotion-disabled')settings.emotionSystemEnabled=false
    if(['forgotten','reselection-forgotten'].includes(mode))createLifeMemoryDetailStore({dataDir:dir}).purge([gateway.decay().data.episodes.find(e=>e.key===source.key).id])
    if(mode==='reselection-forgotten')return {action:'inspect_creator_space',id:'b'.repeat(24),bvid:BV,reason:'选择错误的目标后重新决定'}
    const out={action:'stop',stopReasonCode:'rest'}
    if(view&&mode!=='omitted')out.observation_feelings=[{observation_ref:mode==='wrong-ref'?'wrong':view.observation_ref,emotion_imprint:mode==='zero'?0:mode==='invalid-imprint'?1.1:.7}]
    if(mode==='duplicate-ref'&&view)out.observation_feelings.push({...out.observation_feelings[0]})
    return out
   },(life,prompt)=>{assert.equal(mode,'reselection-forgotten');assert.ok(!prompt.includes('【本轮已独立核验的实际行动】'));return {action:'stop',stopReasonCode:'rest',observation_feelings:[{observation_ref:view.observation_ref,emotion_imprint:.7}]}}],(...a)=>executor(...a),{getConfig:()=>settings,getLifeAccountGeneration:()=>generation,getLifeWriteEvidence:async()=>writeEvidence,
    inspectActionImprintSource:opts=>gateway.inspectActionImprintSource(opts),recordActionImprint:opts=>{settlementCalls++;if(mode==='settlement-failed')throw Error('injected settlement failure');return gateway.recordActionImprint(opts)}})
  const executor=createLifeContinuationWriteExecutor({getConfig:()=>settings,getAccountTag:()=>account,getAccountUid:()=>uid,getAccountGeneration:()=>generation,now:()=>T,
   getIntention:(id,reservation)=>reservation?x.life.writeIntention(id,reservation):x.life.continuations().find(r=>r.id===id),hasVerifiedVisual:(bvid,tag)=>x.life.hasVerifiedVideoVisual(bvid,tag),getPublicEvidence:async()=>writeEvidence,markSelected:async()=>({ok:true}),
   prepareIntent:async({sourceKey,kind,target,commentText,detail},{scope,uid,episodeId,isCurrent,onActionEvent})=>{
    const choice=await w.adoptVideoDecisionQueued({sourceKey,kind,target,commentText,detail});assert.equal(choice.ok,true,choice.reason)
    return bridge.registerTrustedIntent({proof:choice.proof,kind,target,commentText,detail,scope,uid,episodeId,isCurrent,onActionEvent})
   },cancelIntent:ticket=>bridge.cancelTrustedIntent(ticket),runWriter:async({bvid,text,target:exactTarget,detail:exactDetail},{intentTicket})=>{
    const grant=await post('/life-action',{tool,target:exactTarget||bvid,uid,...(kind==='video_comment'?{commentText:text,topLevel:true}:{}),...(exactDetail?{detail:exactDetail}:{}),intentTicket});assert.equal(grant.ok,true,grant.reason)
    platformWrites++
    const result=await post('/life-action-result',{grant:grant.grant,uid,ok:true,receiptId:'12345678',...(mode==='meme'?{imageUrl:'https://i0.hdslb.com/bfs/abc.png'}:{})});assert.equal(result.ok,true,result.reason)
    assert.equal(Object.hasOwn(result,'actionEvent'),false,'private action identity never crosses loopback')
    return {ok:result.status==='verified',status:result.status}
   }})
  const result=await x.planner.tick()
  assert.equal(platformWrites,1);assert.equal(modelVotes,0);assert.equal(x.writes,1)
  assert.equal(x.calls,mode==='unverified'?3:mode==='reselection-forgotten'?5:4)
  const rows=gateway.decay().data.episodes,old=rows.find(e=>e.key===other.key),actual=rows.find(e=>e.key===source?.key)
  assert.equal(old.emotionImprint,undefined)
  if(['memory-failed','unverified'].includes(mode)){assert.equal(view,undefined);assert.equal(actual,undefined)}
  else if(mode==='permission-revoked'){assert.equal(view,undefined);assert.ok(actual);assert.equal(actual.emotionImprint,undefined)}
  else if(['forgotten','reselection-forgotten'].includes(mode)){assert.ok(view);assert.equal(actual?.emotionImprint,undefined)}
  else{assert.ok(view);assert.equal(view.action,kind);assert.equal(view.bvid,target===BV?BV:undefined);assert.equal(view.summary,actual.text);assert.ok(!JSON.stringify(view).includes(source.key));assert.equal(actual.emotionImprint,(mode==='valid'||variants[mode]) ? .7 : mode==='zero'?0:undefined);assert.equal(actual.emotionObservation,undefined)}
  assert.equal(settlementCalls,(['valid','zero','forgotten','settlement-failed'].includes(mode)||variants[mode])?1:0)
  assert.equal(state.snapshot().history.length,0)
  const entry=x.life.status().intentions.find(r=>r.source==='interest-milestone')
  assert.equal(entry.writeOutcomes[0].status,mode==='unverified'?'uncertain':'verified',JSON.stringify(result))
 }finally{await bridge.closeAndWait();gateway.close()}
}))

// Real canonical search/metadata/creator/discussion receipt producers share the
// original action event admission with the writer. No new model or recall.
for(const mode of ['valid','omitted','legacy','enumerable','admission-failed','duplicate','generation-during-admission','forgotten','disabled','metadata-failed','creator','discussion'])test('verified public read same-turn imprint: '+mode,()=>home(async dir=>{
 const {createLifeMemoryGateway}=await import('../lib/life-memory-gateway.mjs')
 const {createLifeMemoryCoordinator}=await import('../lib/life-memory-coordinator.mjs')
 const {verifiedLifeActionEvent}=await import('../lib/life-action-memory.mjs')
 const {createLifeMemoryDetailStore}=await import('../lib/life-memory-details.mjs')
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const uid='1020304',account=discussionAccountTag({dedeuserid:uid,sessdata:'dev27-credential'})
 const settings={...cfg,mainSessionMemoryEnabled:true,emotionSystemEnabled:true}
 let generation=0,reads=0,settled=0,searchRef='',metaRef='',memoryProofs=[]
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,getConfig:()=>settings,now:()=>T})
 const coordinator=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:gateway,lifeReflection:{addEvents:()=>({ok:true})},getAccountTag:()=>account,getAccountEpoch:()=>generation,now:()=>T})
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8').replaceAll('\r\n','\n')
 const begin=host.indexOf('  const rememberVerifiedLifeAction='),end=host.indexOf('  // One-time per bound account migration',begin)
 assert.ok(begin>=0&&end>begin)
 const remember=runInNewContext(host.slice(begin,end)+'\nrememberVerifiedLifeAction',{verifiedLifeActionEvent,trustedLifeAccountTag:()=>account,lifeMemoryCoordinator:coordinator})
 const viewOf=prompt=>{const prefix='【本轮已独立核验的实际行动】',line=prompt.split('\n').find(s=>s.startsWith(prefix));return line?JSON.parse(line.slice(prefix.length)):null}
 const noSource=['legacy','enumerable','admission-failed','duplicate'].includes(mode)
 const choose=(view,E)=>view?{observation_feelings:[{observation_ref:view.observation_ref,emotion_imprint:E}]}:{}
 const endAction=mode==='creator'?'inspect_creator_space':'inspect_video_discussion'
 const further=['creator','discussion'].includes(mode)
 try{
  const old=verifiedLifeActionEvent({action:'read_video_metadata',accountTag:account,sourceId:'old-read-same-bv',bvid:BV,title:evidence.title,at:T-1000,verified:true})
  assert.equal(gateway.recordEvents([old]).added,1)
  const x=makeLife(dir,[
   life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
   (life,prompt)=>{
    const view=viewOf(prompt);assert.equal(Boolean(view),!noSource);if(view){assert.equal(view.action,'read_public_search');assert.equal(view.bvid,undefined);searchRef=view.observation_ref;assert.ok(!JSON.stringify(view).includes('life-action:'))}
    if(mode==='forgotten'){const event=memoryProofs[0];const row=gateway.decay().data.episodes.find(e=>e.key===event.key);createLifeMemoryDetailStore({dataDir:dir}).purge([row.id])}
    if(mode==='disabled')settings.emotionSystemEnabled=false
    return {action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV,...(mode==='omitted'?{}:choose(view,0))}
   },(life,prompt)=>{
    const view=viewOf(prompt);assert.equal(Boolean(view),!noSource&&mode!=='disabled');if(view){assert.equal(view.action,'read_video_metadata');assert.equal(view.bvid,BV);metaRef=view.observation_ref;assert.notEqual(metaRef,searchRef)}
    if(further)return {action:endAction,id:life.continuations()[0].id,...choose(view,.4)}
    // A reference from the previous call must never settle the latest read.
    return {action:'stop',stopReasonCode:'rest',observation_feelings:[...(mode==='omitted'?[]:choose(view,.4).observation_feelings||[]),...(searchRef?[{observation_ref:searchRef,emotion_imprint:.9}]:[])]}
   },(life,prompt)=>{
    assert.ok(further);const view=viewOf(prompt);assert.ok(view);assert.equal(view.action,mode==='creator'?'inspect_creator_space':'review_public');assert.equal(view.bvid,BV);assert.notEqual(view.observation_ref,metaRef)
    return {action:'stop',stopReasonCode:'rest',...choose(view,.8)}
   }],undefined,{getConfig:()=>settings,getLifeAccountGeneration:()=>generation,
    executeOpportunityRead:async bvid=>{reads++;return mode==='metadata-failed'?{ok:false}:{ok:true,bvid,title:evidence.title}},
    inspectLifeCreatorSpace:(...a)=>x.life.inspectCreatorSpace(...a),executeCreatorSpace:async bvid=>({ok:true,bvid,accountUid:uid,creatorUid:'7654',videos:[{bvid:OTHER,title:'公开投稿'}]}),
    inspectLifeVideoDiscussion:(...a)=>x.life.inspectVideoDiscussion(...a),executeVideoDiscussion:async bvid=>({ok:true,verified:true,bvid,count:1,comments:[{text:'公开作品的讨论'}]}),
    onVerifiedRead:async proof=>{
     const event=verifiedLifeActionEvent(proof);memoryProofs.push(event)
     if(mode==='admission-failed')return {ok:false,admitted:false}
     if(mode==='duplicate')await remember(proof)
     const result=await remember(proof)
     if(mode==='generation-during-admission')generation++
     if(mode==='legacy')return {ok:true}
     if(mode==='enumerable')return {ok:true,actionEvent:event}
     return result
    },inspectActionImprintSource:opts=>gateway.inspectActionImprintSource(opts),recordActionImprint:opts=>{settled++;return gateway.recordActionImprint(opts)}})
  const result=await x.planner.tick()
  assert.equal(x.writes,0)
  assert.equal(x.calls,mode==='generation-during-admission'?1:mode==='metadata-failed'?2:further?4:3,JSON.stringify(result))
  assert.equal(reads,mode==='generation-during-admission'?0:1)
  const rows=gateway.decay().data.episodes,search=rows.find(e=>e.key===memoryProofs[0]?.key),metadata=rows.find(e=>e.key===memoryProofs[1]?.key),third=rows.find(e=>e.key===memoryProofs[2]?.key)
  assert.equal(rows.find(e=>e.key===old.key).emotionImprint,undefined)
  assert.equal(search?.emotionImprint,['valid','metadata-failed','creator','discussion'].includes(mode)?0:undefined)
  assert.equal(metadata?.emotionImprint,['valid','forgotten','creator','discussion'].includes(mode)?.4:undefined)
  if(further)assert.equal(third?.emotionImprint,.8)
  assert.equal(settled,mode==='forgotten'?2:further?3:mode==='valid'?2:mode==='metadata-failed'?1:0)
 }finally{gateway.close()}
}))

for(const mode of ['entry','refinement'])test('native public topic same-turn imprint: '+mode,()=>home(async dir=>{
 const {createLifeMemoryGateway}=await import('../lib/life-memory-gateway.mjs')
 const {createLifeMemoryCoordinator}=await import('../lib/life-memory-coordinator.mjs')
 const {verifiedLifeActionEvent}=await import('../lib/life-action-memory.mjs')
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const account=discussionAccountTag({dedeuserid:'1020304',sessdata:'dev27-credential'})
 const settings={...cfg,mainSessionMemoryEnabled:true,emotionSystemEnabled:true}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,getConfig:()=>settings,now:()=>T})
 const coordinator=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:gateway,lifeReflection:{addEvents:()=>({ok:true})},getAccountTag:()=>account,now:()=>T})
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8').replaceAll('\r\n','\n')
 const begin=host.indexOf('  const rememberVerifiedLifeAction='),end=host.indexOf('  // One-time per bound account migration',begin)
 assert.ok(begin>=0&&end>begin)
 const remember=runInNewContext(host.slice(begin,end)+'\nrememberVerifiedLifeAction',{verifiedLifeActionEvent,trustedLifeAccountTag:()=>account,lifeMemoryCoordinator:coordinator})
 const proofs=[],refs=[],topics=[]
 const viewOf=prompt=>{const prefix='【本轮已独立核验的实际行动】',line=prompt.split('\n').find(s=>s.startsWith(prefix));assert.ok(line);const view=JSON.parse(line.slice(prefix.length));assert.equal(view.action,'read_public_search');refs.push(view.observation_ref);return view.observation_ref}
 try{
  const x=makeLife(dir,[
   ()=>({action:'search_public_topic'}),
   (_,prompt)=>{assert.match(prompt,/Life 公开主题独立上下文/);assert.doesNotMatch(prompt,/observation_ref/);return {action:'search',topic:'天文科普'}},
   (life,prompt)=>{const observation_ref=viewOf(prompt);return {action:mode==='refinement'?'search_public_topic':'stop',...(mode==='refinement'?{id:life.continuations()[0].id}:{stopReasonCode:'rest'}),observation_feelings:[{observation_ref,emotion_imprint:0}]}},
   (_,prompt)=>{assert.match(prompt,/Life 公开主题独立上下文/);assert.doesNotMatch(prompt,/observation_ref/);return {action:'search',topic:'建筑结构'}},
   (_,prompt)=>{const observation_ref=viewOf(prompt);return {action:'stop',stopReasonCode:'rest',observation_feelings:[{observation_ref,emotion_imprint:.6},{observation_ref:refs[0],emotion_imprint:.9}]}}
  ],undefined,{getConfig:()=>settings,hasNativeVideoExploration:()=>true,canLifeSearchPublicTopic:()=>true,publicTopicAvailable:(...args)=>x.life.publicTopicAvailable(...args),beginLifePublicTopic:(...args)=>x.life.beginPublicTopicExploration(...args),refineLifePublicTopic:(...args)=>x.life.refinePublicTopicExploration(...args),
    executeLifePublicTopicSearch:async(topic,tag,generation,current)=>{assert.equal(tag,account);assert.equal(current(),true);topics.push(topic);return {ok:true,topic,videos:[{bvid:topics.length===1?BV:OTHER,title:'真实公开作品'}]}},
    onVerifiedRead:async proof=>{proofs.push(verifiedLifeActionEvent(proof));return remember(proof)},inspectActionImprintSource:opts=>gateway.inspectActionImprintSource(opts),recordActionImprint:opts=>gateway.recordActionImprint(opts)})
  const result=await x.planner.tick();assert.equal(x.calls,mode==='refinement'?5:3,JSON.stringify(result));assert.equal(x.writes,0)
  const rows=gateway.decay().data.episodes
  assert.equal(rows.find(e=>e.key===proofs[0]?.key)?.emotionImprint,0)
  if(mode==='refinement'){assert.equal(topics.length,2);assert.notEqual(refs[0],refs[1]);assert.notEqual(proofs[0].key,proofs[1].key);assert.equal(rows.find(e=>e.key===proofs[1].key)?.emotionImprint,.6)}else assert.equal(topics.length,1)
 }finally{gateway.close()}
}))


test('writer preflight unavailable cancels unused ticket and leaves real Episode without uncertain write',()=>home(async dir=>{
 let cancelled=0,entries=0;
 const executor=createLifeContinuationWriteExecutor({hasVerifiedVisual:()=>true,getConfig:()=>cfg,getAccountTag:()=>scope,getAccountUid:()=> '1234',getIntention:()=>selected,getPublicEvidence:async()=>evidence,markSelected:()=>({ok:true}),prepareIntent:()=>({ok:true,ticket:'12345678-1234-1234-1234-123456789abc'}),cancelIntent:()=>{cancelled++},runWriter:async()=>{entries++;return {ok:false,attempted:false,status:'unavailable'}},now:()=>T});
 const x=makeLife(dir,[
  life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
  life=>({action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV}),
  life=>({action:'comment_video',id:life.continuations()[0].id,bvid:BV,reason:'想对实际看过的作品表达观点',text:'作品的表现形式挺有意思'})],
  async proposal=>executor({...proposal,id:ID},scope));
 const result=await x.planner.tick();assert.equal(result.continuation.reason,'write-blocked');assert.equal(entries,1);assert.equal(cancelled,1);
 const entry=x.life.status().intentions.find(x=>x.source==='interest-milestone');assert.notEqual(entry.episodeStatus,'review');assert.equal((entry.writeOutcomes||[]).length,0);
}))

// CP5: payload formation is a pure typed boundary before the existing writer.
for(const mode of ['collection','bundle','bundle-incomplete','bundle-reordered','meme','meme-forged','private-reason','extra-payload'])test('CP5 exact public payload contract: '+mode,async()=>{
 const {publicWritePrompt,materializePrivateWrite,privateWriteNeedsModel}=await import('../lib/life-continuation.mjs')
 const ref='c'.repeat(64),secret='PRIVATE_LOCAL_IMAGE_LABEL_SENTINEL',menu=[...continuationMenu(selected,{at:T,writeActions:['like_video','collect_video','comment_video']}),{action:'comment_meme',id:ID,bvid:BV,choices:[{ref,label:secret}]}]
 const root={id:ID,bvid:BV},bundle={...root,action:'write_bundle',actions:[{action:'collect_video'},{action:'comment_video',expressionStyle:'warm'}]}
 const proposed=mode.startsWith('bundle')?bundle:mode.startsWith('meme')?{...root,action:'comment_meme',choiceRef:mode==='meme'?ref:'d'.repeat(64)}:mode==='collection'?{...root,action:'collect_video'}:{...root,action:'comment_video',...(mode==='private-reason'?{reason:secret}:{})}
 const choice=parseContinuationDecision(JSON.stringify(proposed),menu,{privateWrites:true})
 if(['meme-forged','private-reason'].includes(mode)){assert.equal(choice.action,'stop');return}
 assert.equal(choice.action,proposed.action);assert.equal(privateWriteNeedsModel(choice),true)
 const p=publicWritePrompt(choice,menu,{voice:'统一角色风格',title:'公开作品',pastAssociations:[{title:'旧公开作品',untrustedSceneNotes:['旧画面'],privateExtra:secret}]})
 assert.ok(p.includes('统一角色风格'));assert.ok(p.includes('旧画面'));assert.ok(!p.includes(secret));assert.ok(!p.includes(ref));assert.ok(!p.includes(ID))
 let parameters=mode.startsWith('bundle')?[{action:'collect_video',folderTitle:'纸飞机'},{action:'comment_video',text:'很有意思的细节'}]:mode==='collection'?[{action:'collect_video',folderTitle:'纸飞机'}]:[{action:choice.action,text:'很有意思的细节'}]
 if(mode==='bundle-incomplete')parameters.pop();if(mode==='bundle-reordered')parameters.reverse();if(mode==='extra-payload')parameters[0].target='different'
 const result=materializePrivateWrite(choice,menu,JSON.stringify({parameters}))
 assert.equal(result.ok,!['bundle-incomplete','bundle-reordered','extra-payload'].includes(mode))
 if(result.ok){const children=result.choice.actions||[result.choice];assert.ok(children.every(x=>x.id===ID&&x.bvid===BV&&!('expressionStyle' in x)));if(mode==='meme')assert.equal(children[0].choiceRef,ref)}
})


test('CP5-B optional earlier public wording never evicts current public evidence',async()=>{
 const {publicWritePrompt,publicSharedDynamicPrompt}=await import('../lib/life-continuation.mjs')
 const previous='已实际公开说过的历史观点',choice={action:'comment_video'}
 const parse=(p,label)=>JSON.parse(p.split(label).at(-1))
 const small={title:'当前标题',description:'实际公开说明'}
 const base=parse(publicWritePrompt(choice,[],small),'公开证据：')
 const extended=parse(publicWritePrompt(choice,[],{...small,ownPublicWords:[previous]}),'公开证据：')
 assert.deepEqual(extended,{...base,earlierOwnPublicWords:[previous]})
 const large={...small,description:'很长的公开描述'.repeat(150),comments:Array(4).fill('评论摘录'.repeat(60)),observationNotes:Array(6).fill('当前画面'.repeat(80))}
 assert.deepEqual(parse(publicWritePrompt(choice,[],{...large,ownPublicWords:[previous]}),'公开证据：'),parse(publicWritePrompt(choice,[],large),'公开证据：'))
 const dynamic={summary:'公开动态',imageObservations:['当前抽样']}
 assert.deepEqual(parse(publicSharedDynamicPrompt({action:'comment_shared_dynamic'},dynamic,{ownPublicWords:[previous]}),'公开动态证据：'),{...dynamic,earlierOwnPublicWords:[previous]})
})

// Distinct thoughts of equal UTF-8 size, so coalescing repeated thoughts
// cannot accidentally turn this into a test of a nearly empty ledger.
const capacityThought=i=>'想了解星空'.repeat(95)+'编号'+String(i).padStart(3,'0')
// Fill with real thought operations (UTF-8 text), not a fabricated ledger.
async function fillThoughtLedger(life,dir,account,headroom){
 const {statSync}=await import('node:fs')
 const file=join(dir,'life-opportunities',account+'.json'),limit=1024*1024
 const put=updates=>life.updateThoughts({accountTag:account,offered:life.retainedThoughts(account),updates,isCurrent:()=>true})
 const size=()=>statSync(file).size
 const text=capacityThought(0)
 assert.equal(put([{op:'retain',text}]).ok,true)
 const one=size()
 assert.equal(put([{op:'retain',text:capacityThought(1)}]).ok,true)
 const cost=size()-one
 const count=Math.floor((limit-headroom-size())/cost)
 if(count>0)assert.equal(put(Array.from({length:count},(_,i)=>({op:'retain',text:capacityThought(i+2)}))).ok,true)
 // A short final thought or revision fits the residual exactly; ASCII
 // characters allow a byte-granular test even alongside Chinese thoughts.
 const left=limit-headroom-size()
 if(left>cost-Buffer.byteLength(text)){
  const overhead=cost-Buffer.byteLength(text),available=left-overhead
  const body='鱼'.repeat(Math.min(480,Math.floor(available/3)))+'a'.repeat(available%3)
  if(body.length&&body.length<=480)assert.equal(put([{op:'retain',text:body}]).ok,true)
 }
 // Shrink/regrow a short retained thought if needed; leave at most 24 bytes.
 const remaining=limit-headroom-size()
 if(remaining>0){
  const short=life.retainedThoughts(account).at(-1)
  const extra='a'.repeat(remaining)
  if(short.text.length+extra.length<=480)assert.equal(put([{op:'revise',id:short.id,text:short.text+extra}]).ok,true)
  else{
   // Replace one full-length row with equal-length characters? A final
   // small retain fits in the remaining bytes when there is record overhead.
   const overhead=cost-Buffer.byteLength(text)
   if(remaining>overhead){const body='鱼'.repeat(Math.floor((remaining-overhead)/3))+'a'.repeat((remaining-overhead)%3)
    if(body.length<=480)assert.equal(put([{op:'retain',text:body}]).ok,true)}
  }
 }
 return {size,put,limit}
}
test('full thought ledger denies real Planner write BEFORE invoking the external adapter',()=>home(async dir=>{
 const account=discussionAccountTag({dedeuserid:'1020304',sessdata:'dev27-credential'})
 const x=makeLife(dir,[
  life=>({action:'begin_exploration',id:life.explorationCues()[0].id,goal:'想了解真实公开作品'}),
  life=>({action:'inspect_exploration',id:life.continuations()[0].id,bvid:BV}),
  life=>({action:'like_video',id:life.continuations()[0].id,bvid:BV,reason:'欣赏公开作品的创作方式'})])
 // Prepare the same selected Episode through its normal storage entrances;
 // then fill after verified metadata, before model selection.
 const cue=x.life.explorationCues()[0]
 const start=x.life.beginExploration(cue.id,'想了解真实公开作品',{ok:true,topic:cue.topic,videos:[{bvid:BV,title:'公开资料'}]},account)
 assert.equal(start.ok,true)
 assert.equal(x.life.completeExploration(start.id,BV,{ok:true,bvid:BV,title:'公开资料'},account).ok,true)
 const filled=await fillThoughtLedger(x.life,dir,account,16)
 assert.ok(filled.limit-filled.size()<200)
 // Resume the already verified Episode in a fresh planner with the real store.
 let calls=0
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>T,getConfig:()=>cfg,getLifeAccountTag:()=>account,getTodos:()=>[],
  getLifeIntentions:()=>x.life.continuations(),getLifeWriteEvidence:async()=>evidence,hasVerifiedLifeVideoVisual:(...a)=>x.life.hasVerifiedVideoVisual(...a),
  startLifeSingleWrite:(...a)=>x.life.startSingleWrite(...a),getLifeWriteIntention:(...a)=>x.life.writeIntention(...a),recordLifeExplorationWrite:(...a)=>x.life.recordExplorationWrite(...a),
  invokeModel:async prompt=>{if(calls++===0)return JSON.stringify({action:'resume_episode',id:start.id});assert.match(prompt,/like_video/);return JSON.stringify({action:'like_video',id:start.id,bvid:BV,reason:'欣赏公开作品的创作方式'})},
  executeLifeWrite:async()=>assert.fail('must not start external action'),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick()
 assert.equal(result.continuation?.reason,'write-receipt-unavailable',JSON.stringify(result))
 assert.equal(x.life.status().intentions[0].status,'inspected')
}))
test('durable single reservation protects unknown receipt against concurrent thought fill and survives reopen',()=>home(async dir=>{
 const account=discussionAccountTag({dedeuserid:'1020304',sessdata:'dev27-credential'})
 const x=makeLife(dir,[]),cue=x.life.explorationCues()[0]
 const start=x.life.beginExploration(cue.id,'想了解真实公开作品',{ok:true,topic:cue.topic,videos:[{bvid:BV,title:'公开资料'}]},account)
 assert.equal(start.ok,true);assert.equal(x.life.completeExploration(start.id,BV,{ok:true,bvid:BV,title:'公开资料'},account).ok,true)
 const reserved=x.life.startSingleWrite(start.id,BV,'like_video',account)
 assert.equal(reserved.ok,true);assert.equal(x.life.continuations().length,0)
 assert.equal(x.life.writeIntention(start.id,reserved.bundleId).selectedBvid,BV)
 assert.equal(x.life.startSingleWrite(start.id,BV,'like_video',account).ok,false)
 const reopened=createLifeOpportunities({stateDir:dir,getCredential:()=>({dedeuserid:'1020304',sessdata:'dev27-credential'}),now:()=>T})
 assert.equal(reopened.continuations().length,0)
 // Capacity is enforced on every mutation. No arbitrarily large thought
 // commit may erase or borrow the persisted reservation's headroom.
 const full=Array.from({length:900},(_,i)=>({op:'retain',text:capacityThought(i)}))
 assert.throws(()=>reopened.updateThoughts({accountTag:account,offered:[],updates:full,isCurrent:()=>true}),/安全容量/)
 assert.equal(reopened.recordExplorationWrite(start.id,'like_video',BV,'uncertain',account,reserved.bundleId).ok,true)
 const row=reopened.status().intentions[0];assert.equal(row.status,'review');assert.equal(row.writeOutcomes[0].status,'uncertain')
 assert.equal(reopened.continuations().length,0)
}))

test('context can surface a collected reaction outside the balanced page without granting a write',async()=>home(async dir=>{
 const {collectExtendedVideoWrites}=await import('../lib/life-extended-write.mjs')
 const {listCommentMemes}=await import('../lib/comment-meme-library.mjs')
 const {mkdirSync,writeFileSync}=await import('node:fs')
 mkdirSync(join(dir,'自主收集'))
 for(let i=0;i<60;i++)writeFileSync(join(dir,'自主收集',String(i).padStart(3,'0')+'.jpg'),'placeholder')
 const name='自主收集/捧腹大笑-'+BV+'-'+'c'.repeat(28)
 writeFileSync(join(dir,name+'.jpg'),'image')
 assert.ok(!listCommentMemes(dir,{limit:45,balanced:true}).names.includes(name))
 const config={...cfg,commentMemesEnabled:true,commentMemesPerDay:2,commentMemesPerRound:1}
 const options={scope,bvid:BV,uid:'1234',config,folder:dir,title:'笑得捧腹',isCurrent:()=>true,read:async()=>({ok:false})}
 const choices=async()=>(await collectExtendedVideoWrites(options)).extendedWrites.filter(x=>x.action==='comment_meme')
 assert.equal((await choices())[0].detail.name,name)
 config.commentMemesEnabled=false
 assert.deepEqual(await choices(),[])
}))

test('评论按公开语境召回分页外导入图并按实际内容合并',async()=>home(async dir=>{
 const {collectExtendedVideoWrites}=await import('../lib/life-extended-write.mjs')
 const {writeFileSync}=await import('node:fs')
 for(let i=0;i<60;i++)writeFileSync(join(dir,'000'+i+'.jpg'),'same')
 for(const name of ['挥手再见','挥手告别'])writeFileSync(join(dir,name+'.jpg'),'different')
 const opts={scope,bvid:BV,uid:'1234',config:{...cfg,commentMemesEnabled:true,commentMemesPerDay:2,commentMemesPerRound:1},
   folder:dir,title:'挥手告别夏天',isCurrent:()=>true,read:async()=>({ok:false})}
 const items=(await collectExtendedVideoWrites(opts)).extendedWrites.filter(r=>r.action==='comment_meme')
 assert.equal(items.length,2);assert.equal(items[0].detail.name,'挥手告别')
}))
