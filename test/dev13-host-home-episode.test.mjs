import test from 'node:test'
import {createStudyThoughtSettlement} from '../lib/study-thought-settlement.mjs'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {retainedThoughtReference,createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {attachVideoObservationReceipt,verifyEpisodeVideoVisual} from '../lib/life-episode-video-visual.mjs'
import {createLifeAgentEvents,publicVisualExperienceCueSource,publicVisualExperienceCueId} from '../lib/life-agent-events.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
import {createUniversalLifeEpisodes} from '../lib/life-universal-episodes.mjs'
import {verifiedVideoObservation} from '../lib/life-action-protocol.mjs'
import {createLifeCapabilities} from '../lib/life-capabilities.mjs'
import {openLifeHomeEpisode} from '../lib/life-home-feed-evidence.mjs'
import {createAutonomousPlanner,plannerActionMenu,plannerPromptMenu} from '../lib/autonomous-planner.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
import {buildLifeTimeline} from '../lib/life-timeline.mjs'
import {projectEpisodeVideoReport} from '../lib/video-round-funnel.mjs'
import {dayKey} from '../lib/state.mjs'
import {lifeSubagentHandoff} from '../lib/life-subagent-continuity.mjs'
import {continuationMenu,compactLifeChoiceMenu,lifeDirectionContext} from '../lib/life-continuation.mjs'
import {createLifeEpisodeSessions} from '../lib/life-episode-session.mjs'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {createAutomaticSessionScope} from '../lib/session-integration-policy.mjs'
import {LifeResourceAdmissionError} from '../lib/life-resource-scheduler.mjs'
import {systemHealthSnapshot} from '../lib/system-health-projection.mjs'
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
function rig(dir,{choices=['inspect_exploration','observe_video','stop'],proof=candidates,changeDuringRead=false,visual=validVisual,selectionMode='ok',selectionRef='',native=false,homeEnabled=true,primary='browse_home',searchChoice='search',capabilityUnavailable=false,now=()=>T,primaryChoice=null,seedThoughts=[],hostReply=null,encounter=null,searchMemory={},onSearchPrompt=null,onPrivateSearchChoice=null,onContinuationPrompt=null,thoughtSupport=false,onVisualCommitted=null,personEvidence=()=>[]}={}){
 const cfg={...config(),homeRecommendationsEnabled:homeEnabled,agentFollowEnabled:Boolean(encounter)},calls=[],prompts=[];let current=true,modelCalls=0,accountGeneration=0
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now,getPublicPersonEvidence:personEvidence})
 if(seedThoughts.length)assert.ok(store.updateThoughts({accountTag:scope,offered:[],updates:seedThoughts.map(text=>({op:'retain',text})),isCurrent:()=>true}).ok)
 const events=createLifeAgentEvents({stateDir:dir,getAccountTag:()=>scope,now})
 const episodes=createUniversalLifeEpisodes({stateDir:dir,getAccountTag:()=>scope,now})
 const capabilities=createLifeCapabilities([{id:'bilibili.video-explore',risk:'delegated-existing-permissions',description:'探索公开首页',available:()=>({ok:true}),execute:opts=>{
   assert.equal(opts.entryMode,'home')
   if(capabilityUnavailable)return {started:false,reason:'adapter-unavailable'}
   return openLifeHomeEpisode({readId:READ,isCurrent:()=>current,read:async()=>{calls.push('home');if(changeDuringRead)current=false;return proof},begin:(id,p)=>store.beginHomeDiscovery(id,p,scope,{actionRef:opts.actionRef})})
 }}])
 const planner=createAutonomousPlanner({dataDir:dir,now,getConfig:()=>cfg,getTodos:()=>[],getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>accountGeneration,
  getLifeEvents:()=>events.peek(),offerLifeWake:x=>events.offer(x),settleLifeEvents:(...a)=>events.settle(...a),getLifeEventStatus:()=>events.status(),recordVideoStart:()=>events.recordVideoStart(),recordLifeDecision:x=>events.recordDecision(x),
  hasNativeVideoExploration:()=>native,getLifeCapabilities:()=>capabilities.list(),getLifeCapabilityReadiness:()=>capabilities.inspect(),runLifeCapability:(...a)=>capabilities.run(...a),
  startLifeSingleWrite:(...a)=>store.startSingleWrite(...a),getLifeWriteIntention:(...a)=>store.writeIntention(...a),recordLifeExplorationWrite:(...a)=>store.recordExplorationWrite(...a),...searchMemory,...(thoughtSupport?{getRetainedThoughts:tag=>store.retainedThoughts(tag),updateRetainedThoughts:req=>store.updateThoughts(req)}:{}),getLifeIntentions:()=>store.continuations({limit:20}),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),getLifeEpisodeSourceState:ref=>episodes.sourceState(ref),onEpisodeAction:p=>episodes.record(p),
  completeLifeExploration:(...a)=>store.completeExploration(...a),failLifeExploration:(...a)=>store.failExplorationRead(...a),pauseLifeExploration:(...a)=>store.pauseExploration(...a),abandonLifeExploration:(...a)=>store.abandonExploration(...a),
  inspectLifeCreatorSpace:(...a)=>store.inspectCreatorSpace(...a),executeCreatorSpace:async bvid=>{calls.push('creator');return {ok:true,bvid,creatorUid:'333',accountUid:cred.dedeuserid,videos:[{bvid:'BV1abcde1259',title:'新的公开作品'}]}},
  executeOpportunityRead:async bvid=>{calls.push('metadata');return {ok:true,bvid,title:'实际核验标题'}},canLifeObserveVideo:()=>true,
  recordLifeVideoSelection:async args=>{calls.push('selection');assert.equal(args.bvid,BV);assert.equal(args.title,'实际核验标题');assert.equal(args.scope,scope);assert.equal(args.isCurrent(),true);if(selectionMode==='revoked')accountGeneration++;if(selectionMode==='error')throw Error('ledger unavailable');if(selectionRef)assert.equal(args.includeSelectionRef,true);return {ok:selectionMode==='ok',...(selectionRef?{recorded:true,selectionRef}:{}),...(encounter?{creatorEncounter:encounter}:{})}},
  getLifeWriteEvidence:async bvid=>({ok:true,bvid,title:'实际核验标题'}),
  executeLifeVideoObservation:async args=>{calls.push('visual');assert.equal(args.bvid,BV);assert.equal(args.isCurrent(),true);return typeof visual==='function'?visual():visual},
  recordLifeVideoVisual:(...a)=>{const result=store.recordVideoVisual(...a);if(result?.ok===true)onVisualCommitted?.(a[0]);return result},hasVerifiedLifeVideoVisual:(...a)=>store.hasVerifiedVideoVisual(...a),
  canLifeSearchPublicTopic:()=>native,publicTopicAvailable:(...a)=>store.publicTopicAvailable(...a),beginLifePublicTopic:(...a)=>store.beginPublicTopicExploration(...a),
  executeLifePublicTopicSearch:async(topic,tag,generation,isCurrent)=>{assert.equal(tag,scope);assert.equal(isCurrent(),true);calls.push('search');return {ok:true,topic,videos:candidates.videos}},
  invokeModel:async (prompt,maxChars)=>{prompts.push(prompt);const n=modelCalls++;if(hostReply)return hostReply(prompt,maxChars,n);if(n===0&&primaryChoice)return JSON.stringify(primaryChoice(store,prompt));if(n===0)return JSON.stringify(primary==='search_public_topic'?{action:primary}:{action:primary,reason:'想随便看看',...(primary==='use_capability'?{capability:'bilibili.video-explore'}:{})});
    if(prompt.includes('【Life 公开主题独立上下文】'))return JSON.stringify(onSearchPrompt?onSearchPrompt(prompt):searchChoice==='stop'?{action:'stop'}:{action:'search',topic:'天文科普'});
    if(prompt.includes('【Life 私域公开主题选择】')){const data=JSON.parse(prompt.split('\n').at(-1));return JSON.stringify(onPrivateSearchChoice?onPrivateSearchChoice(prompt,data):{action:'search',topic:data.publicTopicCandidates?.[0]})}
    const action=choices[n-(primary==='search_public_topic'?2:1)]||'stop',id=(primary==='browse_home'?store.continuations({limit:20}).find(x=>x.sourceId===READ):store.continuations()[0])?.id
    const override=onContinuationPrompt?.(prompt,action,id,()=>{accountGeneration++});if(override)return JSON.stringify(override)
    return JSON.stringify(action==='stop'?{action,stopReasonCode:'rest'}:action==='search_public_topic'?{action,id}:action==='talk_to_owner'?{action,id,reason:'想讨论刚才的想法'}:{action,id,bvid:BV,...(action==='observe_video'?{viewDepth:'standard'}:{})})},
  executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:searchMemory.reflect|| (async()=>({ok:false}))})
 return {store,episodes,events,planner,calls,prompts,cfg,get modelCalls(){return modelCalls}}
}
const idea19='换成旁观视角时还能认出这位角色吗',prior19='我想写一个雨天的故事'
const studyScope19=createHash('sha256').update('platform-workbench:'+scope).digest('hex').slice(0,16)
function testSettlement(dir,identity=1,at=T){
 const book=createLifeSkillLearning({stateDir:dir,now:()=>at})
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>at})
 const settlement=createStudyThoughtSettlement({opportunities:store,workbench:book,
   resolve:key=>key===scope&&identity?{scope:studyScope19,identity}:null})
 return {book,store,settlement}
}
// The child exits with the planner lease held, outside both short writer locks.
if(process.argv[2]==='--interrupt-private-study'){
 const [, , ,dir,phase]=process.argv
 const {book,store,settlement}=testSettlement(dir)
 const live=()=>true
 assert.ok(book.manage(studyScope19,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
 const {id}=book.offerStudyStart(studyScope19).interest({learningTrack:'skill',title:'叙述视角',goal:'保留人物特点'},live)
 assert.ok((await book.offer(studyScope19).study({kind:'study',id,note:'我撑起伞',next:'换个角度'},live)).ok)
 const r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:['release','revise'].includes(phase)?[prior19]:[],
   searchMemory:{
    studyThoughtSettlement:settlement,getStudyStart:()=>book.offerStudyStart(studyScope19),
    invokeMotivation:async()=>JSON.stringify({current_thought:'换个角度写雨天',next:'study'}),
    getPlatformPractice:(tag,options)=>{
     const offer=book.offer(studyScope19,{...options,platform:true,account:tag})
     return {...offer,study:async(...args)=>{
       if(phase==='before')process.exit(86)
       const result=await offer.study(...args)
       assert.ok(result.ok)
       if(phase!=='after')process.exit(86)
       return result
     }}
    }
   },hostReply:()=>{
    const old=store.retainedThoughts(scope)[0]
    const update=old?{op:phase,id:old.id,...(phase==='revise'?{text:idea19}:{})}:{op:'retain',text:idea19}
    return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',id,note:'他打开了伞',next:'看看对话'},intention_updates:[update],next:'rest'})
   }})
 const update=r.store.updateThoughts
 r.store.updateThoughts=req=>{
   const result=update(req)
   if(phase==='after'&&result.changed)process.exit(86)
   return result
 }
 await r.planner.tick()
 throw Error('interruption point not reached')
}
function interruptedStudy(dir,phase='between'){
 const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--interrupt-private-study',dir,phase],
   {encoding:'utf8',timeout:30000})
 assert.equal(child.status,86,child.stderr)
}
for(const phase of ['before','between','after','revise','release','revoked','new-edit','different-generation','damaged','prior-change','lock','changed-delta']){
 test('private study restart validates both ledgers '+phase,()=>temp(async dir=>{
  interruptedStudy(dir,phase)
  const {book,store,settlement}=testSettlement(dir,phase==='different-generation'?2:1,T+86400000)
  const inspect=()=>book.inspect(studyScope19),thoughts=()=>store.retainedThoughts(scope)
  const attempts=()=>inspect().study.projects[0].progress.attempts
  assert.equal(attempts(),phase==='before'?1:2)
  assert.equal(!!store.pendingStudyLink(scope),!['before','after'].includes(phase))
  assert.deepEqual(thoughts().map(x=>x.text),phase==='after'?[idea19]:['release','revise'].includes(phase)?[prior19]:[])
  assert.equal(testSettlement(dir,0).settlement.recover(scope),store.pendingStudyLink(scope)?'unavailable':'absent')
  assert.equal(settlement.recover('b'.repeat(16)),'absent')
  const {exportRetainedThoughtBackup}=await import('../lib/life-opportunities.mjs')
  if(phase!=='after')assert.ok(!JSON.stringify(exportRetainedThoughtBackup(dir)).includes(idea19))
  if(phase==='revoked')assert.ok(book.manage(studyScope19,{op:'studyPermission',key:'enabled',enabled:false,revision:inspect().revision},()=>true).ok)
  if(phase==='new-edit')assert.ok((await book.offer(studyScope19).study({kind:'study',id:inspect().study.projects[0].id,note:'新的叙述',next:'再想想'},()=>true)).ok)
  if(phase==='prior-change')assert.ok(store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:prior19}],isCurrent:()=>true}).ok)
  if(phase==='damaged'){
   const path=join(dir,'local-workbench',studyScope19)
   const head=JSON.parse(readFileSync(join(path,'index.json'))).study.projects[0].head
   writeFileSync(join(path,head+'.json'),'{}')
  }
  if(phase==='changed-delta'){
   const file=join(dir,'life-opportunities',scope+'.json'),record=JSON.parse(readFileSync(file))
   record.pendingStudyThought.updates[0].text='篡改的想法'
   writeFileSync(file,JSON.stringify(record))
  }
  if(phase==='lock'){
   const {withPlannerLedgerLock}=await import('../lib/life-planner-atomic.mjs')
   withPlannerLedgerLock(dir,()=>assert.equal(settlement.recover(scope),'unavailable'))
   assert.ok(store.pendingStudyLink(scope))
  }
  const status=settlement.recover(scope)
  assert.equal(status,['before','after','prior-change'].includes(phase)?'absent':
    ['revoked','different-generation','new-edit','damaged','changed-delta'].includes(phase)?'invalidated':'recovered')
  assert.equal(settlement.recover(scope),'absent')
  const kept=['between','after','revise','lock'].includes(phase)
  assert.deepEqual(thoughts().map(x=>x.text),kept?[idea19]:phase==='prior-change'?[prior19]:[])
  if(kept)assert.equal(thoughts()[0].updatedAt,T)
  if(phase!=='damaged')assert.equal(attempts(),phase==='before'?1:phase==='new-edit'?3:2)
 }))
}
test('primary Life prompt presents one coherent optional thought and action contract',()=>temp(async dir=>{
 let captured=''
 const r=rig(dir,{thoughtSupport:true,searchMemory:{getLifeWorldEvidence:()=>({interests:[{topic:'星空摄影是我的兴趣',stage:'emerging'}]})},hostReply:(prompt)=>{captured=prompt;return {action:'skip'}}})
 await r.planner.tick()
 assert.doesNotMatch(captured,/只填所选动作需要的动作字段|可选私域侧车例外/)
 assert.match(captured,/所选动作的准确字段和本轮可选私人想法字段可以放在同一个对象/)
 assert.match(captured,/【本轮完整回答：生活选择与自己的想法】/)
 assert.doesNotMatch(captured,/完整格式例|"action":"[^"]+","(?:current_thought|intention_updates)"/)
 assert.ok(captured.indexOf('"lifeState":')<captured.indexOf('【此刻的生活方向】'))
 assert.match(captured,/【即时想法（可选）】[\s\S]*【此刻的生活方向】/)
 assert.ok(captured.includes('星空摄影是我的兴趣'))
 assert.ok(captured.indexOf('星空摄影是我的兴趣')<captured.indexOf('【此刻的生活方向】'))
 assert.equal((captured.match(/"lifeState":/g)||[]).length,1,'当前模拟状态不重复')
 assert.match(captured,/current_thought/)
 assert.match(captured,/intention_updates/)
 assert.match(captured,/没有想法时只返回动作字段就是完整合法结果/)
 assert.equal(r.store.retainedThoughts(scope).length,0)
 const isolated=mkdtempSync(join(dir,'without-thought-support'))
 try{
  let plainPrompt=''
  const plain=rig(isolated,{hostReply:(prompt)=>{plainPrompt=prompt;return {action:'skip'}}})
  await plain.planner.tick()
  assert.doesNotMatch(plainPrompt,/【本轮完整回答：生活选择与自己的想法】|current_thought/)
  assert.match(plainPrompt,/只填所选动作需要的动作字段/)
 }finally{rmSync(isolated,{recursive:true,force:true})}
}))
test('ordinary Life can recall a small low-sensitivity owner conversation summary without treating it as public evidence',()=>temp(async dir=>{
 const summary='主人以前说过，遇到新鲜事时喜欢先听听不同人的看法。'
 let captured=''
 const r=rig(dir,{primary:'skip',searchMemory:{getLifeOwnerContinuityContext:()=>({
   rows:[{memoryKind:'experience',summary,source:'owner-dm',at:T-60_000}],
   isCurrent:()=>true
 })},hostReply:(prompt)=>{captured=prompt;return {action:'skip'}}})
 await r.planner.tick()
 assert.ok(captured.includes(summary))
 assert.match(captured,/ownerConversationContinuity/)
 assert.match(captured,/仅供肥鱼内部理解/)
 assert.ok(captured.indexOf('ownerConversationContinuity 是')<captured.indexOf(summary),'context meaning should be adjacent to the delivered owner memory')
 assert.match(captured,/绝不能把其中私人内容复制、引用或转述到公开搜索词/)
 assert.equal(r.store.retainedThoughts(scope).length,0)
 const blockedDir=mkdtempSync(join(dir,'stale-owner-context'))
 try{
  const blocked=rig(blockedDir,{primary:'skip',searchMemory:{getLifeOwnerContinuityContext:()=>({
    rows:[{memoryKind:'experience',summary,source:'owner-dm',at:T-60_000}],
    isCurrent:()=>false
  })},hostReply:(prompt)=>{assert.ok(!prompt.includes(summary));return {action:'skip'}}})
  await blocked.planner.tick()
 }finally{rmSync(blockedDir,{recursive:true,force:true})}
}))

test('ordinary Life Episode continuation refreshes the same low-sensitivity owner context under its live source guard',()=>temp(async dir=>{
 const summary='主人以前提到，遇到不同意见时愿意先听完整再判断。'
 let reads=0,continuationPrompt=''
 const r=rig(dir,{thoughtSupport:true,searchMemory:{
   getLifeOwnerContinuityContext:()=>{reads++;return {
     rows:[{memoryKind:'experience',summary,source:'owner-dm',at:T-60_000}],
     isCurrent:()=>true
   }}
 },onContinuationPrompt:(prompt)=>{
   continuationPrompt=prompt
   return {action:'stop',stopReasonCode:'rest'}
 }})
 await r.planner.tick()
 assert.ok(reads>=2,'primary choice and a later ordinary continuation should each refresh the source projection')
 assert.ok(continuationPrompt.includes(summary))
 assert.match(continuationPrompt,/已保存的主人交流经历摘要/)
 assert.ok(continuationPrompt.indexOf(summary)<continuationPrompt.indexOf('【此刻的生活方向】'))
 assert.match(continuationPrompt,/不得复制到公开搜索词、评论正文、动态/)
 assert.equal(r.calls.filter(x=>x==='home').length,1)
}))
test('ordinary Episode reports omitted portions of the already authorized owner summary without changing its capacity',()=>temp(async dir=>{
 const rows=Array.from({length:4},(_,i)=>({memoryKind:'experience',source:'owner-dm',summary:'主人之前交流'+i+'：'+'真实的交流经历。'.repeat(80),at:T-60_000}))
 let continuation=''
 const r=rig(dir,{thoughtSupport:true,searchMemory:{getLifeOwnerContinuityContext:()=>({rows,isCurrent:()=>true})},onContinuationPrompt:p=>{continuation=p;return {action:'stop',stopReasonCode:'rest'}}})
 await r.planner.tick()
 const line=continuation.split('\n').find(x=>x.startsWith('【已保存的主人交流经历摘要（仅供本轮 Life 内部理解）】'))
 assert.ok(line);const raw=line.slice(line.indexOf('】')+1)
 assert.ok(raw.length<=900);assert.doesNotThrow(()=>JSON.parse(raw))
 assert.match(continuation,/private-life-material:partial/)
 assert.match(continuation,/不得复制到公开搜索词、评论正文、动态/)
 assert.equal(r.calls.filter(x=>x==='home').length,1)
}))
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
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{searchMemory:{beginDecisionTrace:o=>trace.begin(o)}}),result=await r.planner.tick()
 assert.equal(result.action,'browse_home');assert.equal(result.result,'verified-home-candidates')
 const diary=buildLifeTimeline({lifeDecisions:r.events.status({includeDiaryRefs:true}).timeline,explorationEvidence:r.store.timelineEvidence({includeObservationRefs:true}),now:T})
 assert.equal(diary.filter(x=>x.label==='浏览首页').length,1);assert.equal(diary.find(x=>x.label==='浏览首页').relatedVideos.length,2)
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
  const host=()=>new Function('platformReady','cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','lifeAgentEvents','return ({'+src.slice(begin,end)+'}).runOwnerChat')(()=>true,cfg,()=>{},()=>false,()=>scope,{generation:()=>1},bridge,r.events)
  r=rig(dir,{native:true,choices:['inspect_exploration','observe_video','talk_to_owner'],searchMemory:{getRecentLifeVideoMemory:o=>retriever.contextualVisualRecall(o),validateLifeVideoMemory:o=>retriever.validateContextualVisualRecall(o),getOwnerChatReadiness:()=>{const idle=bridge.idleContactCandidate(scope);return {...idle,mainAvailable:idle.eligible,idleEligible:idle.eligible,idleSourceKey:idle.sourceKey}},runOwnerChat:async input=>{handoffs++;assert.equal(input.id,sourceId);assert.equal(input.ownerLifeContext.exactObservation,true);assert.equal(input.ownerLifeContext.visualExperiences.length,1);assert.ok(input.ownerLifeContext.visualExperiences[0].untrustedSceneNotes.includes(note));assert.ok(input.ownerLifeContext.episodeObservation.visual.untrustedObservationNotes.includes(note));if(scenario==='forgotten-before-host')clock+=30*86400000;return host()(input)}},
   visual:()=>{const result=structuredClone(validVisual);result.perceptionHandoff.video.modelDescription=note;const id=scenario==='same-bv-wrong-id'?'e-'+'f'.repeat(18):record('video-explore:fresh',note);sourceId=publicVisualExperienceCueId(id);return attachVideoObservationReceipt(result,{observationId:'a'.repeat(32),bvid:BV,accountTag:scope,visual:result.visual,proof:verifyEpisodeVideoVisual({result,bvid:BV,depth:'standard'}),memoryWrite:{status:'recorded',memoryId:id}})},
   onContinuationPrompt:(prompt,action,id,revokeGeneration)=>{if(action!=='talk_to_owner')return;choicePrompt=prompt;preBranchExploration=r.events.peek().filter(e=>e.kind==='exploration-ready').map(e=>e.id);const offered=!['disabled','cooldown','same-bv-wrong-id'].includes(scenario);assert.equal(prompt.includes('【本次精确公开观察交流背景】'),offered);const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]);assert.equal(menu.some(x=>x.action==='talk_to_owner'&&x.id==='owner-idle'),!['disabled','cooldown'].includes(scenario));if(offered){assert.ok(prompt.includes(note));assert.ok(prompt.includes(sourceId))}assert.ok(!prompt.includes(oldNote));if(!offered||scenario==='stop')return {action:'stop',stopReasonCode:'rest'};if(scenario==='forgotten-during-choice')clock+=30*86400000;if(scenario==='generation-changed')revokeGeneration();if(scenario==='revoked-during-choice')cfg.ownerSpontaneousChatEnabled=false;if(scenario==='invalid-extra-field')return {action,id,text:'不允许模型直接发送正文'};return {action,id,reason:'想讨论刚才的想法'}}})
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

// CP3: a self-retained idea can change attention without a new visual event.
// The original host callback + real main Session transaction own delivery.
for(const scenario of ['queued','unknown','source-changed','permission-revoked','generation-changed','disabled','invalid-target','invalid-body','silence-queued','silence-changed'])test('CP3 ordinary owner contact from unfinished exploration: '+scenario,()=>temp(async dir=>{
 let clock=T,r,attempted=0,sourceChanged=false,chosenKey='',messages=[]
 const silence=scenario.startsWith('silence-'),contactId=silence?'owner-silence':'owner-idle',handlers=new Map()
 const cfg={...config(),ownerSpontaneousChatEnabled:scenario!=='disabled',mainSessionId:'main',mainSessionSilenceFollowupEnabled:silence,ownerContactPreset:'lively'}
 const agent={id:'main',ctx:{on:(event,fn)=>{handlers.set(event,fn);return ()=>handlers.delete(event)}},followup:async msg=>{messages.push(msg);if(scenario==='unknown')throw Error('fixture transport unknown')}}
 const bridge=createMainSessionBridge({dataDir:dir,agents:{get:id=>id==='main'?agent:null,list:()=>[agent]},getConfig:()=>cfg,getAccountTag:()=>scope,now:()=>clock,getWatched:()=>[],getComments:()=>({rows:[]}),logger:{warn(){}}})
 if(silence){bridge.mainSilenceCandidate();handlers.get('agent/inbox/inserted')({role:'user',id:'real-u1',source:{kind:'dsh-chat'}});handlers.get('session/event')(null,{type:'assistant/message'});clock+=21*60_000;assert.equal(bridge.mainSilenceCandidate().eligible,true)}
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8'),begin=src.indexOf('    runOwnerChat:async('),end=src.indexOf('    // The planner can prioritize',begin)
 const host=()=>new Function('platformReady','cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','lifeAgentEvents','return ({'+src.slice(begin,end)+'}).runOwnerChat')(()=>true,cfg,()=>{},()=>false,()=>scope,{generation:()=>1},bridge,r.events)
 const readiness=()=>{const idle=bridge.idleContactCandidate(scope),quiet=bridge.mainSilenceCandidate();return {...idle,eligible:idle.eligible||quiet.eligible,mainAvailable:idle.eligible||quiet.eligible,idleEligible:idle.eligible,idleSourceKey:sourceChanged?scope+':idle:2026-11-07':idle.sourceKey,silenceEligible:quiet.eligible,silenceSourceKey:quiet.sourceKey}}
 const thought='以后想和主人聊聊自己对生活的感受'
 r=rig(dir,{native:true,now:()=>clock,choices:['talk_to_owner','stop'],seedThoughts:[thought],primaryChoice:()=>({action:'browse_home'}),searchMemory:{
  getOwnerChatReadiness:readiness,runOwnerChat:async input=>{attempted++;assert.equal(input.id,contactId);assert.equal(input[silence?'silenceSourceKey':'idleSourceKey'],chosenKey);assert.equal(input.ownerLifeContext,undefined);assert.equal(input.reason,'');return host()(input)},
  getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:request=>r.store.updateThoughts(request)},
  onContinuationPrompt:(prompt,action,id,revokeGeneration)=>{
   if(action!=='talk_to_owner')return {action:'stop',stopReasonCode:'later'}
   const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]);const option=menu.find(x=>x.action==='talk_to_owner'&&x.id===contactId)
   assert.equal(Boolean(option),scenario!=='disabled');assert.ok(prompt.includes(thought));assert.match(prompt,/仅内部生活理解/);assert.doesNotMatch(prompt,/【本次精确公开观察交流背景】/)
   if(scenario==='disabled')return {action:'stop',stopReasonCode:'later'}
   chosenKey=readiness()[silence?'silenceSourceKey':'idleSourceKey'];assert.ok(chosenKey);assert.ok(!prompt.includes(chosenKey))
   if(scenario==='source-changed')sourceChanged=true
   if(scenario==='silence-changed')handlers.get('agent/inbox/inserted')({role:'user',id:'new-u2',source:{kind:'dsh-chat'}})
   if(scenario==='permission-revoked')cfg.ownerSpontaneousChatEnabled=false
   if(scenario==='generation-changed')revokeGeneration()
   return {action:'talk_to_owner',id:scenario==='invalid-target'?'owner-silence':contactId,reason:'现在想聊聊天',...(scenario==='invalid-body'?{text:'不允许直接发送'}:{})}
  }})
 const first=await r.planner.tick(),row=r.store.intentions({includeClosed:true})[0]
 assert.ok(row);assert.equal(row.episodeSteps,1);assert.equal(row.selectedBvid,'');assert.deepEqual(r.calls,['home']);assert.notEqual(row.status,'abandoned');assert.notEqual(row.status,'completed')
 assert.equal(r.store.retainedThoughts(scope)[0].text,thought)
 if(['queued','unknown','silence-queued'].includes(scenario)){
  assert.equal(attempted,1);assert.equal(messages.length,1);assert.equal(first.continuation.reason,'owner-contact-branch-'+(scenario==='unknown'?'unknown':'queued'));assert.equal(r.modelCalls,2)
  assert.ok(!messages[0].content[0].text.includes(thought));assert.match(messages[0].content[0].text,silence?/主人这一轮聊天自然停顿/:/没有特定新事件作为事实来源/);assert.doesNotMatch(messages[0].content[0].text,/本次交流所对应的精确公开抽样观察/)
  assert.equal(bridge.status().ownerChat.attempts[0].status,scenario==='unknown'?'unknown':'queued')
  assert.equal(r.episodes.sourceState('intention:'+row.id).history.some(x=>x.action==='talk_to_owner'),false)
  // Restart the same account, then voluntarily resume that exact old activity.
  // No new homepage read, no repeated contact, no manufactured completion.
  clock+=31*60_000
  const resumed=rig(dir,{native:true,now:()=>clock,primaryChoice:()=>({action:'resume_episode',id:row.id}),choices:['stop'],onContinuationPrompt:()=>({action:'stop',stopReasonCode:'later'})})
  const second=await resumed.planner.tick();assert.equal(second.action,'resume_episode');assert.equal(second.continuation.reason,'fish-chose-later');assert.deepEqual(resumed.calls,[]);assert.equal(resumed.modelCalls,2);assert.equal(resumed.store.intentions({includeClosed:true})[0].id,row.id);assert.equal(messages.length,1)
 }else{
  assert.equal(attempted,0);assert.equal(messages.length,0);assert.deepEqual(bridge.status().ownerChat.attempts,[])
  if(['source-changed','permission-revoked','silence-changed'].includes(scenario))assert.equal(first.continuation.reason,'owner-contact-branch-blocked')
 }
}))

// CP3-B: same original resume action, now from an existing Episode. A change
// of attention is not a verified action, a new wake or a completion receipt.
for(const scenario of ['switch-read-rest','switch-abandon','switch-back','target-paused','target-abandoned','target-mutated','generation-changed','wrong-id','unexpected-body','already-paused','target-review','already-review','quota','time-limit'])test('CP3 existing Episode attention transition: '+scenario,()=>temp(async dir=>{
 let r,targetId,sourceId,turn=0,originalBefore,targetBefore,clock=T
 const thought='有空想继续了解音乐里的节奏'
 r=rig(dir,{native:true,now:()=>clock,seedThoughts:[thought],primaryChoice:()=>({action:'browse_home'}),choices:['switch','next','next','stop'],searchMemory:{getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:request=>r.store.updateThoughts(request)},onContinuationPrompt:(prompt,action,id,revokeGeneration)=>{
  const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]);turn++
  if(turn===1){
   sourceId=id;originalBefore=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.id===id);targetBefore=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.id===targetId)
   assert.ok(prompt.includes(thought));assert.match(prompt,/仅内部生活理解/);const options=menu.filter(x=>x.action==='resume_episode');assert.equal(options.some(x=>x.id===sourceId),false)
   if(['already-paused','already-review'].includes(scenario)){assert.deepEqual(options,[]);return {action:'stop',stopReasonCode:'rest'}}
   assert.deepEqual(options.map(x=>x.id),[targetId]);assert.equal(options[0].topic,'音乐节奏');assert.equal(options[0].snapshot,undefined)
   if(scenario==='target-paused')assert.equal(r.store.pauseExploration(targetId,3600000,scope).ok,true)
   if(scenario==='target-abandoned')assert.equal(r.store.abandonExploration(targetId,'',scope).ok,true)
   if(scenario==='target-mutated')assert.equal(r.store.refinePublicTopicExploration(targetId,'音乐理论',{ok:true,topic:'音乐理论',videos:candidates.videos},scope).ok,true)
   if(scenario==='target-review')assert.equal(r.episodes.record({sourceRef:'intention:'+targetId,receiptId:'unknown-target',action:'comment_video',kind:'video',outcome:'unknown'}).ok,true)
   if(scenario==='time-limit')clock+=195001
   if(scenario==='generation-changed')revokeGeneration()
   return {action:'resume_episode',id:scenario==='wrong-id'?'f'.repeat(24):targetId,...(scenario==='unexpected-body'?{text:'不允许直接发送'}:{})}
  }
  if(scenario==='wrong-id'){assert.match(prompt,/重新|修正|目标/);return {action:'stop',stopReasonCode:'rest'}}
  assert.equal(menu.some(x=>x.action==='inspect_exploration'&&x.id===targetId),turn===2||scenario!=='switch-back')
  if(turn===2){
   assert.match(prompt,/原自主公开搜索主题/);assert.ok(menu.some(x=>x.action==='resume_episode'&&x.id===sourceId));assert.equal(menu.some(x=>x.action==='resume_episode'&&x.id===targetId),false)
   if(scenario==='switch-back')return {action:'resume_episode',id:sourceId}
   if(scenario==='switch-abandon')return {action:'abandon_exploration',id:targetId}
   return {action:'inspect_exploration',id:targetId,bvid:BV}
  }
  return {action:'stop',stopReasonCode:'later'}
 }})
 const seeded=r.store.beginPublicTopicExploration('音乐节奏',{ok:true,topic:'音乐节奏',videos:candidates.videos},scope,true);assert.equal(seeded.ok,true);targetId=seeded.id
 if(scenario==='already-paused')assert.equal(r.store.pauseExploration(targetId,3600000,scope).ok,true)
 if(scenario==='already-review')assert.equal(r.episodes.record({sourceRef:'intention:'+targetId,receiptId:'unknown-target',action:'comment_video',kind:'video',outcome:'unknown'}).ok,true)
 if(scenario==='quota')r.cfg.autonomousPlannerDailyLimit=2
 const result=await r.planner.tick();const rows=r.store.intentions({includeClosed:true,limit:20}),original=rows.find(x=>x.id===sourceId),target=rows.find(x=>x.id===targetId)
 assert.ok(original);assert.ok(target);assert.equal(r.store.retainedThoughts(scope)[0].text,thought)
 if(['switch-read-rest','switch-abandon','switch-back'].includes(scenario)){
  assert.equal(result.continuation.attentionSwitches,scenario==='switch-back'?2:1,JSON.stringify(result));assert.equal(result.continuation.abandoned,undefined);assert.equal(result.continuation.episodeCompleted,undefined)
  assert.equal(result.continuation.reason,scenario==='switch-back'?'fish-chose-later':'branched-to-existing-episode',JSON.stringify(result))
  assert.equal(original.episodeSteps,originalBefore.episodeSteps);assert.equal(original.status,originalBefore.status)
  assert.equal(target.episodeSteps,targetBefore.episodeSteps+(scenario==='switch-read-rest'?1:0))
  assert.deepEqual(r.calls,scenario==='switch-read-rest'?['home','metadata']:['home']);assert.equal(r.modelCalls,scenario==='switch-abandon'?3:4)
  if(scenario==='switch-abandon')assert.equal(target.status,'abandoned')
  if(scenario!=='switch-back'){assert.equal(original.nextAt,originalBefore.nextAt);assert.equal(r.events.status().timeline[0].continuationResultCode,'branched-to-existing-episode');assert.equal(r.events.status().timeline[0].continuationState,'continued');assert.ok(buildLifeTimeline({now:clock,lifeDecisions:r.events.status().timeline}).some(x=>x.detail.includes('转向另一段已有探索')))}
 }else{assert.equal(result.continuation?.attentionSwitches,undefined);assert.deepEqual(r.calls,['home']);assert.equal(r.modelCalls,scenario==='wrong-id'?3:2)}
 if(['quota','time-limit'].includes(scenario)){assert.equal(result.continuation.reason,scenario==='quota'?'model-quota':'episode-time-limit');const sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now:()=>clock});assert.deepEqual(sessions.context({episodeId:targetId}).events,[])}
 assert.equal(r.episodes.sourceState('intention:'+sourceId).history.some(x=>x.action==='resume_episode'),false)
}))

test('CP3 attention transition keeps the same turn write budget across verified Episodes',()=>temp(async dir=>{
 let r,source,target,turn=0,writeCalls=0
 r=rig(dir,{native:true,primaryChoice:()=>({action:'resume_episode',id:source}),searchMemory:{executeLifeWrite:async(choice,tag,{decisionCurrent})=>{assert.equal(tag,scope);assert.equal(choice.id,source);assert.equal(choice.bvid,BV);assert.equal(decisionCurrent(),true);writeCalls++;return {ok:true,status:'verified'}},recordLifeExplorationWrite:(...a)=>r.store.recordExplorationWrite(...a)},onContinuationPrompt:prompt=>{
  const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]);turn++
  if(turn===1){assert.ok(menu.some(x=>x.action==='like_video'&&x.id===source));return {action:'like_video',id:source,bvid:BV,reason:'确实欣赏这个视频的公开主题'}}
  if(turn===2){assert.ok(menu.some(x=>x.action==='resume_episode'&&x.id===target));return {action:'resume_episode',id:target}}
  assert.ok(menu.some(x=>x.action==='resume_episode'&&x.id===source));assert.equal(menu.some(x=>x.action==='like_video'||x.action==='write_bundle'),false);return {action:'stop',stopReasonCode:'rest'}
 }})
 r.cfg.autoVideoLike=true;r.cfg.autoVideoLikeDailyLimit=10
 source=r.store.beginHomeDiscovery(READ,candidates,scope).id;target=r.store.beginPublicTopicExploration('音乐节奏',{ok:true,topic:'音乐节奏',videos:candidates.videos},scope,true).id
 for(const [id,bvid] of [[source,BV],[target,OTHER]]){assert.equal(r.store.completeExploration(id,bvid,{ok:true,bvid,title:'实际核验标题'},scope).ok,true);assert.equal(r.store.recordVideoVisual(id,{ok:true,bvid,depth:'standard',source:'decoded-public-video',frameCount:2},scope).ok,true)}
 const result=await r.planner.tick();assert.equal(writeCalls,1);assert.equal(result.continuation.writes,1);assert.equal(result.continuation.attentionSwitches,1);assert.equal(r.modelCalls,4)
 const rows=r.store.intentions({includeClosed:true,limit:20});assert.equal(rows.find(x=>x.id===source).writeOutcomes[0].status,'verified');assert.equal((rows.find(x=>x.id===target).writeOutcomes||[]).length,0)
}))

test('CP3 attention transition does not transfer fresh visual context to a different Episode',()=>temp(async dir=>{
 let r,source,target,turn=0
 r=rig(dir,{native:true,visual:()=>{const result=structuredClone(validVisual);result.perceptionHandoff.video.modelDescription='画面里展示了软件界面和正在编写的代码';return result},primaryChoice:()=>({action:'resume_episode',id:source}),onContinuationPrompt:prompt=>{
  const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]);turn++
  if(turn===1){assert.ok(menu.some(x=>x.action==='observe_video'&&x.id===source));return {action:'observe_video',id:source,bvid:BV,viewDepth:'standard'}}
  if(turn===2){assert.match(prompt,/画面里展示了软件界面和正在编写的代码/);return {action:'resume_episode',id:target}}
  assert.ok(menu.some(x=>x.action==='observe_video'&&x.id===target));assert.equal(menu.some(x=>x.action==='focus_video'||x.action==='write_dynamic'),false);assert.doesNotMatch(prompt,/画面里展示了软件界面和正在编写的代码/);return {action:'stop',stopReasonCode:'rest'}
 }})
 source=r.store.beginHomeDiscovery(READ,candidates,scope).id;target=r.store.beginPublicTopicExploration('音乐节奏',{ok:true,topic:'音乐节奏',videos:candidates.videos},scope,true).id
 for(const [id,bvid] of [[source,BV],[target,OTHER]])assert.equal(r.store.completeExploration(id,bvid,{ok:true,bvid,title:'实际核验标题'},scope).ok,true)
 const result=await r.planner.tick();assert.equal(result.continuation.attentionSwitches,1,JSON.stringify({result,calls:r.calls,prompts:r.prompts.map(x=>x.slice(-400))}));assert.deepEqual(r.calls,['selection','visual']);assert.equal(r.modelCalls,4)
 assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),true);assert.equal(r.store.hasVerifiedVideoVisual(OTHER,scope),false)
}))

test('CP3 attention transition retains the original public recall quota without transferring recall results',()=>temp(async dir=>{
 let r,source,target,turn=0,recalls=0
 r=rig(dir,{native:true,primaryChoice:()=>({action:'resume_episode',id:source}),searchMemory:{canLifeRecallPublicVideo:()=>true,validateLifeVideoMemory:()=>true,getRecentLifeVideoMemory:async opts=>{if(opts.recentFallback===false&&opts.queries?.length)recalls++;return []}},onContinuationPrompt:prompt=>{
  const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]);turn++
  if(turn<=2){assert.ok(menu.some(x=>x.action==='recall_public_experience'&&x.id===source));return {action:'recall_public_experience',id:source,recallQueries:[turn===1?'旧场景':'另一个线索']}}
  assert.equal(menu.some(x=>x.action==='recall_public_experience'),false)
  if(turn===3){assert.match(prompt,/not-found/);return {action:'resume_episode',id:target}}
  assert.ok(menu.some(x=>x.action==='inspect_exploration'&&x.id===target));assert.doesNotMatch(prompt,/not-found/);return {action:'stop',stopReasonCode:'rest'}
 }})
 source=r.store.beginHomeDiscovery(READ,candidates,scope).id;target=r.store.beginPublicTopicExploration('音乐节奏',{ok:true,topic:'音乐节奏',videos:candidates.videos},scope,true).id
 const result=await r.planner.tick();assert.equal(recalls,2);assert.equal(result.continuation.attentionSwitches,1,JSON.stringify(result));assert.equal(result.continuation.executed,0);assert.equal(r.modelCalls,5);assert.deepEqual(r.calls,[])
}))

// CP3-C: non-visual branches use the original reflection/expressive services.
// Gateway and durable ledgers are real; model answers and platform are offline.
for(const mode of ['completed','after-metadata','not-ready','revoked','roundtrip','invalid','model-failure','manual','choose','think-choose','choose-quota','choose-revoked'])test('CP3 nonvisual attention: original reflection '+mode,()=>temp(async dir=>{
 const {createLifeReflection}=await import('../lib/life-reflection.mjs')
 const {preparePrivateLifeEvent}=await import('../lib/life-private-policy.mjs')
 const thought='有空想整理以前生活里的一些感受',secret='主人私下提起的独特学习经历'
 let auto=mode!=='not-ready',reflectionCalls=0,started=0,epoch=0,modelPrompt='',r,beforeWake=[],postReflection=0,reselectionCalls=0
 const choosing=['choose','think-choose','choose-quota','choose-revoked'].includes(mode)
 const getConfig=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryAutoBili:true,mainSessionReflectionAuto:auto,mainSessionReflectionMinCandidates:2,mainSessionMemoryHalfLifeDays:30})
 const gateway=createLifeMemoryGateway({dataDir:dir,getConfig,getAccountTag:()=>scope,now:()=>T})
 try{
  const publicRows=[{kind:'watch',key:'watch:nonvisual-a',accountTag:scope,bvid:BV,title:'真实公开经历甲',note:'从作品了解一点制作过程',at:T},{kind:'watch',key:'watch:nonvisual-b',accountTag:scope,bvid:OTHER,title:'真实公开经历乙',note:'从作品想起之前的学习过程',at:T}]
  const privateRow=preparePrivateLifeEvent({source:'owner-dm',role:'owner',uid:'123',accountTag:scope,eventId:'private-reflection-fixture',text:"我最近发现慢慢学习比较有效",semanticSummary:secret,at:T})
  assert.ok(privateRow)
  const reflection=createLifeReflection({dataDir:dir,getConfig,getAccountTag:()=>scope,getAccountEpoch:()=>epoch,memoryGateway:gateway,now:()=>T,logger:{warn(){}},commitMemories:()=>({added:0,rows:[]}),invokeModel:async p=>{reflectionCalls++;modelPrompt=p;if(mode==='model-failure')throw Error('offline model unavailable');return JSON.stringify({reviewed_ids:JSON.parse(p.split('<candidate_data>\n')[1].split('\n')[0]).map(x=>x.id),memories:[],note:'本批经历没有形成新认识'})}})
  gateway.recordEvents([...publicRows,privateRow]);reflection.addEvents([...(mode==='not-ready'?publicRows.slice(0,1):publicRows),privateRow])
  r=rig(dir,{native:true,choices:mode==='after-metadata'?['inspect_exploration','reflect']:['reflect'],seedThoughts:[thought],primaryChoice:()=>({action:'browse_home'}),searchMemory:{getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),...(mode==='choose-revoked'?{getLifeAccountGeneration:()=>epoch}:{}),invokeMotivation:async p=>{if(p.includes('reflection-branch-completed')){postReflection++;assert.ok(!p.includes(secret));
    if(mode==='choose-quota')r.cfg.autonomousPlannerDailyLimit=r.planner.status().lifeRuns
    if(mode==='choose-revoked')epoch++
    return JSON.stringify({current_thought:"反思后想慢慢理解以前的生活",...(choosing?{next:mode==='think-choose'&&postReflection===1?'think':'choose_life'}:{})})
   }return "{}"},reflectionOpportunities:()=>reflection.opportunities().map(o=>({...o,run:live=>{started++;return o.run(live)}}))},onContinuationPrompt:(prompt,action,id,revokeGeneration)=>{
   if(prompt.includes('刚才真实经历后的自主思考中')){
    reselectionCalls++;assert.ok(choosing);assert.ok(prompt.includes('反思后想慢慢理解以前的生活'));assert.ok(!prompt.includes(secret));assert.doesNotMatch(prompt,/刚才独处之后/);return {action:'skip'}
   }
   const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n【自己选择保留的想法')[0]);const option=menu.find(x=>x.action==='reflect')
   assert.equal(Boolean(option),!['not-ready','manual'].includes(mode));if(mode!=='manual')assert.ok(prompt.includes(thought));if(mode==='manual')assert.doesNotMatch(prompt,/intention_updates/);else assert.match(prompt,/仅内部生活理解/)
   if(mode==='not-ready'||mode==='manual')return {action:'stop',stopReasonCode:'rest'}
   if(action==='inspect_exploration')return {action,id,bvid:BV}
   beforeWake=r.events.peek().filter(e=>e.kind==='exploration-ready').map(e=>e.id)
   if(mode==='revoked')auto=false
   if(mode==='roundtrip'){revokeGeneration();revokeGeneration();epoch+=2}
   if(mode==='invalid')return {action:'reflect',id,text:'伪造反思结论'}
   return {action:'reflect',id,focus:option.focuses[0].focus,reason:'不应传入反思模型的私密动机'}
  }})
  const result=mode==='manual'?await r.planner.startManualVideo():await r.planner.tick()
  const original=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.sourceId===READ)
  assert.ok(original);assert.equal(original.episodeSteps,mode==='after-metadata'?2:1);assert.notEqual(original.status,'completed');assert.notEqual(original.status,'abandoned');assert.deepEqual(r.calls,mode==='after-metadata'?['home','metadata']:['home'])
  assert.equal(started,(['completed','after-metadata','model-failure','revoked'].includes(mode)||choosing)?1:0);assert.equal(reflectionCalls,mode==='revoked'?0:started);assert.equal(postReflection,mode==='think-choose'?2:(['completed','after-metadata'].includes(mode)||choosing)?1:0)
  if(['completed','after-metadata'].includes(mode)||choosing){
   assert.equal(result.continuation.reason,'reflection-branch-completed',JSON.stringify(result));assert.equal(result.continuation.executed,mode==='after-metadata'?1:0);const remainingWake=r.events.peek().filter(e=>e.kind==='exploration-ready').map(e=>e.id);if(['choose','think-choose'].includes(mode))assert.ok(remainingWake.every(id=>beforeWake.includes(id)),'the fresh choice may settle but must not produce a new wake');else assert.deepEqual(remainingWake,beforeWake);assert.equal(reflection.status().reviewedNoMemory,2);assert.equal(reflection.status().pending,1)
   assert.match(modelPrompt,/真实公开经历甲/);assert.ok(!modelPrompt.includes(secret));assert.ok(!modelPrompt.includes(thought));assert.ok(!modelPrompt.includes('不应传入反思模型的私密动机'))
   if(mode!=='choose-revoked')assert.ok(buildLifeTimeline({now:T,lifeDecisions:r.events.status().timeline}).some(x=>x.detail.includes('取得反思完成回执')))
  }else if(mode==='model-failure'||mode==='revoked')assert.equal(result.continuation.reason,'reflection-branch-not-completed',JSON.stringify(result))
  if(choosing){
   assert.equal(reselectionCalls,['choose','think-choose'].includes(mode)?1:0,JSON.stringify(result))
   if(['choose','think-choose'].includes(mode))assert.equal(result.reselection?.result,'voluntary-rest',JSON.stringify(result))
   if(mode==='choose-quota')assert.equal(result.reselection?.skipped,'quota',JSON.stringify(result))
   if(mode==='choose-revoked')assert.equal(result.reselection,undefined)
   assert.equal(reflectionCalls,1,'a new menu must not replay the completed branch')
  }
  if(mode==='model-failure')assert.equal(reflection.status().pending,3)
  if(mode!=='manual')assert.equal(r.store.retainedThoughts(scope)[0].text,thought)
 }finally{gateway.close()}
}))

for(const mode of ['draft','confirmed','unknown','silence','expired','during-draft','wrong-id','disabled','manual','after-metadata','invalid-reason'])test('CP3 nonvisual attention: historical public words '+mode,()=>temp(async dir=>{
 const {createDailyDynamic}=await import('../lib/daily-dynamic.mjs')
 const {createLifeWillingness}=await import('../lib/life-willingness.mjs')
 let clock=T,draftCalls=0,draftPrompt='',publishes=0,verified=0,r,postDynamic=0
 const afterRead=['after-metadata','invalid-reason'].includes(mode),nextThought='下次想再听听别的看法'
 const thought='以后想整理自己在公开讨论里的认识',publicWords='我觉得慢慢讨论比急着给标准答案更有意思，这个话题我还想继续想想。',incoming='未回复的外界私人联系方式不应进入公开表达',foreign='其他账号自己的公开评论'
 const gateway=createLifeMemoryGateway({dataDir:dir,getConfig:()=>({mainSessionMemoryHalfLifeDays:15}),getAccountTag:()=>scope,now:()=>clock})
 try{
  gateway.recordEvents([{kind:'comment',accountTag:scope,bvid:BV,key:'comment:public:cp3',text:publicWords,at:T},{kind:'social',accountTag:scope,bvid:BV,actorUid:'202',key:`social:202:${BV}:901`,text:incoming,at:T},{kind:'comment',accountTag:'f'.repeat(16),bvid:BV,key:'comment:public:cp3-foreign',text:foreign,at:T}])
  const sources=gateway.publicSocialEvidence();assert.equal(sources.length,1);const exact=sources[0];assert.equal(exact.ownText,publicWords)
  const life=createLifeWillingness({dataDir:dir,getConfig:()=>({masterEnabled:true,lifeAgentMode:'active'}),getAccountTag:()=>scope,getContext:()=>({}),now:()=>T,invokeModel:async()=>assert.fail('no separate willingness vote')})
  const engine=createDailyDynamic({dataDir:dir,now:()=>T,getConfig:()=>({accountTag:scope,masterEnabled:true,dailyDynamicEnabled:mode!=='disabled',dailyDynamicDraftOnly:!['confirmed','unknown'].includes(mode),dailyDynamicDailyLimit:2}),plannerIntegrated:true,adoptPlannerDraft:p=>life.adoptOwnerDraftDecision(p),verifyLife:(...a)=>life.verify(...a),recordLife:(...a)=>life.receipt(...a),getPublicVideos:(ids,options)=>gateway.publicVideoEvidence(40,{ids,...options}),getPublicSocial:ids=>gateway.publicSocialEvidence(24,{ids}),chooseLife:async()=>assert.fail('no additional Life decision'),invokeModel:async p=>{draftCalls++;draftPrompt=p;if(mode==='during-draft')clock+=240*86400000;return JSON.stringify(mode==='silence'?{should_post:false}:{should_post:true,text:'认真倾听不同的意见，或许比急着找到唯一答案更有意思。我想以后还能慢慢和大家讨论。',source_bvids:[],source_memory_ids:[exact.id],evidence_claims:[{type:'public_conversation',id:exact.id}]})},publish:async()=>{publishes++;if(mode==='unknown')throw Error('simulated uncertain publication');return {status:'api_accepted_unverified',dynamic_id:'123456789012345'}},verifyPublished:async()=>{verified++;return {verified:true,source:'platform-read-after-write'}},onVerifiedPublished:()=>true})
  r=rig(dir,{native:true,choices:afterRead?['inspect_exploration','write_dynamic']:['write_dynamic'],seedThoughts:[thought],primaryChoice:()=>({action:'browse_home'}),searchMemory:{getDynamicExpression:o=>engine.preparePlannerExpression(o),getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),invokeMotivation:async p=>{if(p.includes('dynamic-publish-confirmed')){postDynamic++;assert.ok(!p.includes(incoming));return JSON.stringify({current_thought:"想继续听听大家的意见"})}return "{}"}},onContinuationPrompt:(prompt,action,id)=>{
   if(action==='inspect_exploration')return {action,id,bvid:BV}
   const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n【自己选择保留的想法')[0]),offer=menu.find(x=>x.action==='write_dynamic')
   assert.equal(Boolean(offer),!['manual','disabled'].includes(mode));if(!offer)return {action:'stop',stopReasonCode:'rest'}
   assert.ok(prompt.includes(thought));assert.match(prompt,/仅内部生活理解/);assert.match(offer.note,/不是本次新观察/);assert.equal(offer.sources.length,1);assert.equal(offer.sources[0].id,exact.id);assert.equal(offer.sources[0].kind,'public-speech');assert.equal(offer.sources[0].fishText,publicWords);assert.ok(!prompt.includes(incoming));assert.ok(!prompt.includes(foreign))
   if(afterRead){
    assert.ok(menu.some(x=>x.action==='observe_video'))
    assert.doesNotMatch(prompt,/必须额外返回 nonVisualReasonCode/)
    return {action:'write_dynamic',id,sourceIds:[exact.id],...(mode==='invalid-reason'?{nonVisualReasonCode:'other_action'}:{})}
   }
   if(mode==='expired')clock+=240*86400000
   return {action:'write_dynamic',id,sourceIds:[mode==='wrong-id'?'e-000000000000000000':exact.id]}
  }})
  const result=mode==='manual'?await r.planner.startManualVideo():await r.planner.tick()
  if(mode==='invalid-reason')assert.equal(result.continuation.reason,'invalid-model-output')
  if(afterRead)assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[thought])
  assert.deepEqual(r.calls,afterRead?['home','metadata']:['home']);const original=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.sourceId===READ);assert.ok(original);assert.equal(original.episodeSteps,afterRead?2:1);assert.notEqual(original.status,'completed')
  assert.equal(draftCalls,['after-metadata','draft','confirmed','unknown','silence','during-draft'].includes(mode)?1:0)
  if(draftCalls){assert.ok(!draftPrompt.includes(nextThought));assert.ok(draftPrompt.includes(publicWords));assert.ok(!draftPrompt.includes(thought));assert.ok(!draftPrompt.includes(incoming));assert.ok(!draftPrompt.includes(foreign))}
  if(['after-metadata','draft','confirmed','unknown'].includes(mode)){assert.equal(result.continuation.reason,{'after-metadata':'dynamic-draft-created',draft:'dynamic-draft-created',confirmed:'dynamic-publish-confirmed',unknown:'dynamic-publish-unknown'}[mode],JSON.stringify(result));assert.equal(result.continuation.executed,afterRead?1:0);assert.equal(engine.list()[0].status,mode==='unknown'?'uncertain':afterRead?'draft':mode);assert.equal(engine.list()[0].sourceProof.social[0].id,exact.id);assert.deepEqual(engine.list()[0].source_bvids,[]);assert.equal(engine.status().autoAttemptsToday,1)}
  else {assert.deepEqual(engine.list(),[]);if(!draftCalls)assert.equal(engine.status().autoAttemptsToday,0)}
  assert.equal(publishes,['confirmed','unknown'].includes(mode)?1:0);assert.equal(verified,mode==='confirmed'?1:0);assert.equal(postDynamic,mode==='confirmed'?1:0)
 }finally{gateway.close()}
}))

// The existing public-only search projection must work in a continuation too.
// Real Gateway and host public-words adapter; no private thought declassification.
for(const mode of ['words','forgotten','stop','manual','recall','recall-forgotten','recall-switch','time-window'])test('CP3 new public activity from lawful history: '+mode,()=>temp(async dir=>{
 let r,clock=T,memoryClock=T,searchPrompt='',recallDelivered=false,searchCalls=0,targetId='',switched=false
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>memoryClock})
 const words='我以前公开讨论过潮汐与月球引力的问题',thought='以后想和主人私下讨论未公开的计划',note='画面里展示了潮水涨落与沿岸岩石',otherNote='画面里展示了不同海岸地形'
 const recall=mode.startsWith('recall')
 try{
  assert.equal(gateway.recordEvents([{kind:'comment',accountTag:scope,bvid:BV,key:'comment:public:cp368',text:words,at:T-1000},{kind:'social',accountTag:scope,bvid:BV,actorUid:'202',key:`social:202:${BV}:903`,text:'PRIVATE_INCOMING',at:T-1000},{kind:'comment',accountTag:'f'.repeat(16),bvid:BV,key:'comment:foreign:cp368',text:'PRIVATE_FOREIGN',at:T-1000}]).added,3)
  if(recall)assert.equal(gateway.recordEvents([{kind:'watch',key:'video-explore:cp368',bvid:OTHER,title:'潮水涨落 PRIVATE_RAW_TITLE',at:T-1000,accountTag:scope,experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[note,otherNote]}}]).added,1)
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>memoryClock,getEpisodes:(query,options)=>gateway.recall({query,...options}),getEpisodeCandidates:o=>gateway.semanticCandidates(o),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o)})
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=source.indexOf('    getLifePublicWords:('),end=source.indexOf('    runOwnerChat:async(',start)
  assert.ok(start>=0&&end>start)
  const publicWords=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+source.slice(start,end)+'}).getLifePublicWords')(()=>{},cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  r=rig(dir,{native:true,now:()=>clock,seedThoughts:mode==='manual'?[]:[thought],primaryChoice:()=>({action:'browse_home'}),searchMemory:{getLifePublicWords:recall?()=>null:publicWords,getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),canLifeRecallPublicVideo:()=>recall,getRecentLifeVideoMemory:o=>retriever.contextualVisualRecall(o),validateLifeVideoMemory:o=>retriever.validateContextualVisualRecall(o)},onContinuationPrompt:(p,action,id)=>{
    if(p.startsWith('【Life 公开回忆独立准备】')){assert.ok(!p.includes(thought));return {recallQueries:['潮水涨落']}}
    if(recall&&!recallDelivered){recallDelivered=true;return {action:'recall_public_experience',id,recallQueries:['潮水涨落']}}
    if(recall&&!searchCalls){
      if(mode==='recall-switch'&&switched){assert.ok(!p.includes(note));return {action:'search_public_topic',id:targetId}}
      assert.ok(p.includes(note),p);assert.ok(!p.includes(otherNote))
      if(mode==='recall-switch'){switched=true;return {action:'resume_episode',id:targetId}}
    }
    if(searchCalls)return {action:'stop',stopReasonCode:'rest'}
    return {action:'search_public_topic',id}
  },onPrivateSearchChoice:(p,data)=>{assert.ok(p.includes(thought));assert.ok(data.publicTopicCandidates.includes('潮汐规律研究'));return {action:'search',topic:'潮汐规律研究'}},onSearchPrompt:p=>{searchPrompt=p;searchCalls++
    assert.equal(p.includes(words),mode!=='manual'&&!recall);assert.ok(!p.includes(thought));assert.doesNotMatch(p,/PRIVATE_|BV1abcde|e-[a-f0-9]{18}/)
    if(recall){assert.equal(p.includes(note),mode!=='recall-switch');assert.ok(!p.includes(otherNote))}
    if(mode==='forgotten'||mode==='recall-forgotten')memoryClock+=240*86400000
    if(mode==='time-window')clock+=195001
    return mode==='stop'?{action:'stop'}:{action:'search',topic:'潮汐规律研究'}
  }})
  if(mode==='recall-switch'){const seed=r.store.beginHomeDiscovery('b'.repeat(24),candidates,scope);assert.equal(seed.ok,true);targetId=seed.id}
  const out=mode==='manual'?await r.planner.startManualVideo():await r.planner.tick()
  assert.ok(searchPrompt,JSON.stringify({out,lastPrompt:r.prompts.at(-1)}));assert.equal(searchCalls,1)
  const rows=r.store.intentions({includeClosed:true,limit:20}),original=rows.find(x=>x.sourceId===READ),branch=rows.find(x=>x.source==='self-public-search')
  assert.ok(original);assert.equal(original.episodeSteps,1)
  if(['words','manual','recall','recall-switch'].includes(mode)){
   assert.equal(out.continuation.reason,'branched-to-public-topic');assert.equal(branch.topic,'潮汐规律研究');assert.equal(branch.episodeSteps,1);assert.deepEqual(r.calls,['home','search']);assert.equal(r.modelCalls,mode==='manual'?3:mode==='recall-switch'?7:recall?6:4);assert.equal(r.prompts.filter(p=>p.startsWith('【Life 私域公开主题选择】')).length,mode==='manual'?0:1)
   assert.equal(r.episodes.sourceState('intention:'+original.id).history.some(x=>x.action==='search_public_topic'),false);if(mode==='recall-switch'){assert.equal(out.continuation.attentionSwitches,1);assert.equal(rows.find(x=>x.id===targetId).episodeSteps,1)}
  }else{assert.equal(branch,undefined);assert.deepEqual(r.calls,['home']);if(mode.includes('forgotten')||mode==='time-window')assert.equal(out.continuation.reason,'public-search-scope-changed')}
 }finally{gateway.close()}
}))

// The explicitly proposed knowledge direction can start a NEW exploration
// from an existing Episode. Private thought text and IDs never cross as fields.
for(const mode of ['new-activity','rewrite','cancel','invalid','manual','generation','time-window'])test('CP3-D proposed public knowledge from existing Episode: '+mode,()=>temp(async dir=>{
 let r,clock=T,searchCalls=0,selected=false,revoke=()=>{}
 const thought='以后想了解深海发光现象，想起主人私下说过的事情',proposal='深海生物发光原理',final=mode==='rewrite'?'海洋生物冷光现象':proposal
 r=rig(dir,{native:true,now:()=>clock,primaryChoice:()=>({action:'browse_home'}),searchMemory:{getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req)},onContinuationPrompt:(p,action,id,changeGeneration)=>{
   revoke=changeGeneration
   if(selected)return {action:'stop',stopReasonCode:'rest'}
   selected=true;assert.equal(p.includes('public_topic_proposal'),mode!=='manual');assert.equal(p.includes(thought),mode!=='manual');if(mode==='manual')assert.doesNotMatch(p,/intention_updates/);else assert.match(p,/仅内部生活理解/)
   return {action:'search_public_topic',id,public_topic_proposal:mode==='invalid'?'https://example.test':proposal,reason:'PRIVATE_INTERNAL_REASON'}
 },onPrivateSearchChoice:(p,data)=>{assert.ok(p.includes(thought));assert.ok(!p.includes(r.store.retainedThoughts(scope)[0].id));assert.ok(data.publicTopicCandidates.includes(final));return {action:'search',topic:final}},onSearchPrompt:p=>{searchCalls++;assert.equal(JSON.parse(p.split('\n').at(-1)).publicTopicProposal,undefined);assert.ok(!p.includes(thought)&&!p.includes(r.store.retainedThoughts(scope)[0].id));assert.doesNotMatch(p,/PRIVATE_INTERNAL_REASON|intention_updates/);if(mode==='generation')revoke();if(mode==='time-window')clock+=195001;return ['cancel','invalid','manual'].includes(mode)?{action:'stop'}:{action:'search',topic:final}}})
 assert.equal(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok,true)
 const out=mode==='manual'?await r.planner.startManualVideo():await r.planner.tick()
 const rows=r.store.intentions({includeClosed:true,limit:20}),original=rows.find(x=>x.sourceId===READ),branch=rows.find(x=>x.source==='self-public-search'),success=['new-activity','rewrite'].includes(mode)
 assert.ok(original,JSON.stringify(out));assert.equal(original.episodeSteps,1);assert.equal(r.episodes.sourceState('intention:'+original.id).history.some(x=>x.action==='search_public_topic'),false)
 const isolated=r.prompts.filter(p=>p.includes('【Life 公开主题独立上下文】'));assert.equal(isolated.length,1);for(const p of isolated){assert.equal(JSON.parse(p.split('\n').at(-1)).publicTopicProposal,undefined);assert.ok(!p.includes(thought)&&!p.includes(r.store.retainedThoughts(scope)[0].id));assert.doesNotMatch(p,/PRIVATE_INTERNAL_REASON|intention_updates/)}
 assert.equal(searchCalls,1);assert.deepEqual(r.calls,success?['home','search']:['home']);assert.equal(Boolean(branch),success);assert.equal(r.store.retainedThoughts(scope)[0].text,thought)
 if(success){assert.equal(branch.topic,final);assert.equal(branch.episodeSteps,1);assert.equal(r.modelCalls,4);assert.equal(out.continuation.reason,'branched-to-public-topic')}
 else if(['invalid','manual'].includes(mode))assert.ok(!branch)
 else if(['generation','time-window'].includes(mode))assert.equal(out.continuation.reason,'public-search-scope-changed')
}))

test('CP4 same seven current feelings reach primary and continuation without history',()=>temp(async dir=>{
 const {createEmotionalState}=await import('../lib/emotional-state.mjs')
 const {projectLifeDecisionState}=await import('../lib/life-system-integration.mjs')
 const emotions=createEmotionalState({dataDir:dir,now:()=>T})
 const additionalFeelings=['curious','warm','calm','tired','sad','irritated'].map(mood=>({mood,intensity:1}))
 assert.ok(emotions.update({mood:'joyful',intensity:3,additionalFeelings,summary:'PRIVATE_EMOTION_HISTORY'}).ok)
 const getLifeState=()=>emotions.snapshot({includeHistory:false})
 const state=projectLifeDecisionState(getLifeState())
 assert.equal(state.layers.feelings.length,7)
 const offered=[]
 const r=rig(dir,{choices:['stop'],searchMemory:{getLifeState,getLifeVoice:({decisionState,maxChars})=>{
  offered.push({decisionState,maxChars});return '同一角色语境 '+emotions.ownerContext({decisionState})
 }}})
 await r.planner.tick()
 assert.equal(r.prompts.length,2)
 assert.deepEqual(offered,[{decisionState:state,maxChars:1900},{decisionState:state,maxChars:1900}])
 for(const p of r.prompts){
  assert.ok(p.includes('"lifeState":'+JSON.stringify(state)))
  assert.ok(p.indexOf('"lifeState":')<p.indexOf('【此刻的生活方向】'))
  assert.equal(p.split('"lifeState":').length,2)
  assert.ok(!p.includes('PRIVATE_EMOTION_HISTORY'))
  assert.match(p,/同一角色语境.*longTermMood.*shortTermValence/)
  assert.doesNotMatch(p,/独立长期心境正负度=|活力 \d+\/100/)
 }
 const {continuationPrompt}=await import('../lib/life-continuation.mjs')
 const max={...state,energy:100,curiosity:100,sociality:100,layers:{...state.layers,longTermMood:-100,shortTermValence:-100,feelings:state.layers.feelings.map(f=>({...f,intensity:100}))}}
 for(const lifeState of [max,{status:'disabled'},{status:'unavailable'},{status:'current',layers:{status:'uninitialized'}}]){
  const world={publicInterests:['海'.repeat(1000)]}
  const p=continuationPrompt([],'',{lifeSituation:{lifeState,...world}})
  assert.ok(p.includes(JSON.stringify({lifeState})))
  assert.ok(p.includes(JSON.stringify(world)))
 }
}))

test('Episode thought contract is early-context and one optional complete answer, only inside the existing private scope',async()=>{
 const {continuationPrompt}=await import('../lib/life-continuation.mjs')
 const menu=[{action:'stop'}],world={publicInterests:['海'.repeat(500)]}
 const evidence={lifeSituation:{lifeState:{status:'unavailable'},...world}}
 const plain=continuationPrompt(menu,'',evidence)
 const scoped=continuationPrompt(menu,'',{...evidence,retainThoughtPrompt:'当前可接续的私域念头：FIXTURE_THOUGHT'})
 assert.ok(scoped.indexOf('FIXTURE_THOUGHT')<scoped.indexOf('publicInterests'))
 assert.doesNotMatch(plain,/FIXTURE_THOUGHT|本轮完整回答：生活选择与自己的想法/)
 assert.match(scoped,/想法与去留字段可以独立使用或全部省略/)
 assert.match(scoped,/thought_ref/)
 assert.match(scoped,/FIXTURE_THOUGHT[\s\S]*【此刻的生活方向】/)
 const contract=scoped.split('【本轮完整回答：生活选择与自己的想法】')[1].split('当前合法行动菜单：')[0]
 assert.match(contract,/current_thought（可选顶层字段）.*字符串.*省略沿用.*null.*不会自动存档/)
 assert.match(contract,/intention_updates（可选顶层字段）.*数组.*retain.*text/)
 assert.doesNotMatch(contract,/完整格式例|"action"|consider_inner_life|stop|skip/)
 assert.deepEqual(JSON.parse(scoped.split('当前合法行动菜单：').at(-1)),menu)
 assert.doesNotMatch(scoped,/独立动作只写该动作实际需要的字段/)
})

// Stream through the real host adapter, including its trim-then-slice boundary.
for(const stage of ['primary','continuation'])for(const mode of ['long','exact','over','two-objects','legacy'])
test('CP4 decision boundary '+stage+' '+mode,()=>temp(async dir=>{
 const {runHostModelText}=await import('../lib/host-model-call.mjs')
 const limit=stage==='primary'?4096:3600
 const thoughts=['星'.repeat(480),'海'.repeat(480)]
 const updates=thoughts.map(text=>({op:'retain',text}))
 const limits=[]
 const r=rig(dir,{searchMemory:mode==='legacy'?{}:{getRetainedThoughts:s=>r.store.retainedThoughts(s),updateRetainedThoughts:req=>r.store.updateThoughts(req)},
  hostReply:(prompt,maxChars,n)=>{
   if(stage==='continuation'&&n===0)return '{"action":"browse_home"}'
   limits.push(maxChars)
   const invalid=mode==='two-objects'
   const action=invalid?(stage==='primary'?{action:'browse_home'}:{action:'inspect_exploration',bvid:BV}):
    stage==='primary'?{action:'skip'}:{action:'stop',stopReasonCode:'rest'}
   let text=JSON.stringify(action)
   if(mode==='long')text=text.slice(0,-1).padEnd(1500)+'}'
   if(invalid)text=text.padEnd(limit)+'{}'
   if(mode==='over'||mode==='exact')text=text.slice(0,-1).padEnd(limit-(mode==='exact'?1:0))+'}'
   const llm={listProviders:()=>[{id:'local'}],async *stream(){
    yield {type:'text-delta',text}
    yield {type:'finish',reason:{kind:'stop'}}
   }}
   return runHostModelText({llm,selection:{provider:'local',model:'test'},prompt,maxChars})
  }})
 const result=await r.planner.tick()
 assert.deepEqual(r.calls,stage==='primary'?[]:['home'])
 assert.deepEqual(limits,[mode==='legacy'?(stage==='primary'?1000:1100):limit+1])
 const accepted=['long','exact'].includes(mode)
 assert.deepEqual(r.store.retainedThoughts(scope),[])
 if(stage==='continuation'){
  assert.equal(result.result,'verified-home-candidates')
  assert.equal(result.continuation.reason,accepted||mode==='legacy'?'fish-chose-rest':'invalid-model-output')
 }else if(accepted)assert.equal(result.action,'skip')
 else if(mode!=='legacy')assert.equal(result.diagnosticCode,'model-json-invalid')
}))

test('CP4 direct public comment menu still withholds private thoughts and keeps the original cap',()=>temp(async dir=>{
 const marker='想私下和主人聊聊这本书',limits=[]
 const r=rig(dir,{native:true,searchMemory:{
  getLifeOpportunities:()=>[{id:'a'.repeat(24),source:'friend-shared-bili-link',kind:'dynamic',status:'inspected',eligible:true,authorVerified:true,commentable:true,summary:'家常菜'}],
  getRetainedThoughts:t=>r.store.retainedThoughts(t),updateRetainedThoughts:req=>r.store.updateThoughts(req)
 },hostReply:(p,max)=>{limits.push(max);return '{"action":"skip"}'}})
 Object.assign(r.cfg,{lifePublicInteractionEnabled:true,commentDailyLimit:1})
 assert.ok(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:marker}],isCurrent:()=>true}).ok)
 const result=await r.planner.tick()
 assert.equal(result.action,'skip')
 assert.deepEqual(limits,[1000])
 assert.match(r.prompts[0],/"action":"comment_shared_dynamic"/)
 assert.doesNotMatch(r.prompts[0],/intention_updates|public_topic_proposal/)
 assert.ok(!r.prompts[0].includes(marker))
 assert.deepEqual(r.calls,[])
}))

test('CP4 continuation reselection uses the same complete response boundary and discards the first proposal',()=>temp(async dir=>{
 const limits=[],thoughts=['星'.repeat(480),'海'.repeat(480),'月'.repeat(480)]
 const r=rig(dir,{searchMemory:{getRetainedThoughts:t=>r.store.retainedThoughts(t),updateRetainedThoughts:req=>r.store.updateThoughts(req)},
  hostReply:(p,max,n)=>{
   limits.push(max)
   if(!n)return '{"action":"browse_home"}'
   if(n===1)return JSON.stringify({action:'inspect_exploration',bvid:'BV1234567890'})
   return JSON.stringify({action:'stop',stopReasonCode:'rest'}).slice(0,max)
  }})
 const result=await r.planner.tick()
 assert.deepEqual(limits,[4097,3601,3601])
 assert.equal(result.continuation.reason,'fish-chose-rest')
 assert.deepEqual(r.calls,['home'])
 assert.deepEqual(r.store.retainedThoughts(scope),[])
}))


test('CP4 technical pause after verified visual persists without extra choice or replay',()=>temp(async dir=>{
 let clock=T
 const r=rig(dir,{now:()=>clock,visual:()=>{clock+=195001;return validVisual}})
 const first=await r.planner.tick()
 assert.equal(first.continuation.reason,'episode-time-limit')
 assert.equal(r.modelCalls,3);assert.deepEqual(r.calls,['home','metadata','selection','visual'])
 const row=r.store.continuations({limit:20})[0];assert.ok(row)
 const sessions=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=>scope,now:()=>clock})
 assert.equal(sessions.context({episodeId:row.id}).events.at(-1).technicalReason,'episode-time-limit')
 const other=createLifeEpisodeSessions({stateDir:dir,getAccountTag:()=> 'b'.repeat(16),now:()=>clock})
 assert.deepEqual(other.context({episodeId:row.id}).events,[])
 clock+=20*60000
 const resumed=rig(dir,{now:()=>clock,primaryChoice:()=>({action:'resume_episode',id:row.id}),choices:['stop'],onContinuationPrompt:()=>({action:'stop'})})
 const next=await resumed.planner.tick({force:true})
 assert.match(resumed.prompts[0],/仍可选择的历史技术暂停/)
 assert.match(resumed.prompts[1],/technicalReason.*episode-time-limit/)
 assert.doesNotMatch(resumed.prompts[1],/【可选同次观察感受】/)
 assert.deepEqual(resumed.calls,[]);assert.equal(resumed.modelCalls,2)
 assert.match(next.continuation.reason,/^fish-chose-rest/)
}))

// §7.82: ordinary private life does not require any platform action candidate.
function innerLifeRig(dir,{seed=true,mode='active',limit=24,reply,extra={},start=T}={}){
 let clock=start,generation=0,account=scope,calls=0,external=0,prompts=[]
 const cfg={...config(),homeRecommendationsEnabled:false,lifeAgentMode:mode,autonomousPlannerDailyLimit:limit}
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>clock})
 const events=createLifeAgentEvents({stateDir:dir,getAccountTag:()=>account,now:()=>clock})
 const marker='有空想想纸飞机为什么绕过木桌'
 if(seed)assert.equal(store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:marker}],isCurrent:()=>true}).ok,true)
 const forbidden=()=>{external++;throw Error('inner life cannot execute tools')}
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock,getConfig:()=>cfg,getTodos:()=>[],getLifeAccountTag:()=>account,getLifeAccountGeneration:()=>generation,
  getLifeEvents:()=>events.peek(),getLifeEventStatus:()=>events.status(),offerLifeWake:x=>events.offer(x),settleLifeEvents:(...a)=>events.settle(...a),recordLifeDecision:x=>events.recordDecision(x),
  getRetainedThoughts:s=>store.retainedThoughts(s),updateRetainedThoughts:r=>store.updateThoughts(r),
  executeRead:forbidden,updateTodo:forbidden,reflect:forbidden,runLifeCapability:forbidden,executeLifePublicTopicSearch:forbidden,runOwnerChat:forbidden,onEpisodeAction:forbidden,
  ...extra,invokeModel:async(p,max)=>{prompts.push(p);calls++;return JSON.stringify(reply?reply({p,max,store,advance:()=>{clock+=360000},switchAccount:()=>{account='f'.repeat(16);generation++},revokeGeneration:()=>generation++}):{action:'consider_inner_life'})}})
 return {planner,store,events,marker,cfg,prompts,advance:(minutes=6)=>{clock+=minutes*60_000},get calls(){return calls},get external(){return external},get clock(){return clock}}
}
test('ordinary inner-life-only decision revises, sees revised thought next window, releases, then can freely rest in an empty ordinary window',()=>temp(async dir=>{
 let n=0;const revised='下次想起纸飞机时可以先想想气流',r=innerLifeRig(dir,{reply:({p,store})=>{
  const row=store.retainedThoughts(scope)[0];if(!row){assert.ok(!p.includes(revised));return {action:'skip'}}assert.ok(p.includes(row.text));assert.match(p,/consider_inner_life/)
  assert.doesNotMatch(p,/"action":"(?:browse_home|search_public_topic|reflect|talk_to_owner)"/)
  return {action:'consider_inner_life',intention_updates:[n++===0?{op:'revise',id:row.id,text:revised}:{op:'release',id:row.id}]}
 }})
 const first=await r.planner.tick();assert.equal(first.result,'inner-life-considered');assert.equal(first.thoughtReceipt.status,'saved');assert.equal(first.thoughtReceipt.changed,1);assert.equal(r.calls,1);assert.equal(r.external,0)
 assert.equal(r.store.retainedThoughts(scope)[0].text,revised)
 assert.equal(r.events.status().timeline[0].action,'consider_inner_life')
 assert.equal(r.events.status().timeline[0].result,'inner-life-considered')
 assert.ok(!r.events.peek().some(e=>e.kind==='experience-ready'),'private choice cannot fabricate a verified-read wake')
 assert.ok(buildLifeTimeline({lifeDecisions:r.events.status().timeline,now:r.clock}).some(x=>x.label==='独处与思考'))
 assert.equal((await r.planner.tick()).skipped,'cooldown');assert.equal(r.calls,1)
 r.advance();assert.equal((await r.planner.tick()).result,'inner-life-considered');assert.deepEqual(r.store.retainedThoughts(scope),[])
 r.advance();assert.equal((await r.planner.tick()).result,'voluntary-rest');assert.equal(r.calls,3);assert.equal(r.external,0)
}))

test('inner-life completion and thought persistence are reported independently when the write is rejected',()=>temp(async dir=>{
 const original='想慢慢理解纸飞机为什么绕过木桌',revised='下次想起纸飞机时再想想气流'
 const r=innerLifeRig(dir,{reply:({p,store})=>{
  const row=store.retainedThoughts(scope)[0]
  assert.ok(p.includes(row.text))
  return {action:'consider_inner_life',intention_updates:[{op:'revise',id:row.id,text:revised}]}
 },extra:{updateRetainedThoughts:()=>({ok:false,error:'life-opportunities-ledger-busy'})}})
 const result=await r.planner.tick()
 assert.equal(result.ok,true,'the voluntary inner-life choice completed even though its optional write did not')
 assert.equal(result.result,'inner-life-considered')
 assert.deepEqual(result.thoughtReceipt,{status:'rejected',code:'storage-busy',changed:0})
 assert.equal(r.store.retainedThoughts(scope)[0].text,r.marker,'a failed persistence receipt must not pretend the revision was saved')
 const recent=JSON.parse(readFileSync(join(dir,'autonomous-planner.json'),'utf8')).recent.at(-1)
 assert.equal(recent.thoughtPersistence,'rejected')
 assert.doesNotMatch(JSON.stringify(recent),/纸飞机|气流/)
}))


test('inner-life persistence exception is reported as unknown and is never retried automatically',()=>temp(async dir=>{
 let writes=0
 const r=innerLifeRig(dir,{reply:({store})=>({action:'consider_inner_life',intention_updates:[{op:'revise',id:store.retainedThoughts(scope)[0].id,text:'另一个角度继续思考'}]}),
  extra:{updateRetainedThoughts:()=>{writes++;throw Error('post-rename durability result unknown')}}})
 const result=await r.planner.tick()
 assert.equal(result.result,'inner-life-considered')
 assert.deepEqual(result.thoughtReceipt,{status:'unknown',code:'write-outcome-unknown',changed:0})
 assert.equal(writes,1)
 assert.equal(r.calls,1)
}))

test('inner-life without a requested thought update reports no write attempt rather than persistence success',()=>temp(async dir=>{
 const r=innerLifeRig(dir,{reply:()=>({action:'consider_inner_life'})})
 const result=await r.planner.tick()
 assert.equal(result.result,'inner-life-considered')
 assert.deepEqual(result.thoughtReceipt,{status:'not-requested',code:'not-proposed',changed:0})
 assert.equal(r.store.retainedThoughts(scope).length,1)
}))

test('inner life is optional: skip remains rest, omission preserves thought, empty ordinary window uses original budget',()=>temp(async dir=>{
 for(const [name,seed,action,result] of [['rest',true,'skip','voluntary-rest'],['quiet',true,'consider_inner_life','inner-life-considered'],['empty',false,'skip','voluntary-rest'],['first-thought',false,'consider_inner_life','inner-life-considered']]){
  const r=innerLifeRig(mkdtempSync(join(dir,name+'-')),{seed,reply:()=>({action})})
  const got=await r.planner.tick();assert.equal(got.result||got.skipped,result);assert.equal(r.calls,1);assert.equal(r.store.retainedThoughts(scope).length,seed?1:0);assert.equal(r.external,0)
 }
}))
test('inner life competes naturally with existing opportunities even before the first retained thought',()=>temp(async dir=>{
 const r=innerLifeRig(dir,{seed:false,extra:{getOwnerChatReadiness:()=>({eligible:true,idleEligible:true})},reply:({p})=>{
  if(p.startsWith('【Life 自主选择后的私域独处】'))return {action:'consider_inner_life',intention_updates:[{op:'retain',text:'想起了一个还未想明白的普通问题'}]}
  assert.match(p,/"action":"talk_to_owner"/);assert.match(p,/"action":"consider_inner_life"/);assert.match(p,/仅新增，不提供已有想法或引用/);return {action:'consider_inner_life',deepen_inner_life:true}
 }})
 assert.equal((await r.planner.tick()).result,'inner-life-considered');assert.equal(r.calls,2);assert.equal(r.external,0);assert.equal(r.store.retainedThoughts(scope).length,1)
}))
test('inner-life-only window rejects fabricated payloads, account changes, and concurrent deletion',()=>temp(async dir=>{
 for(const kind of ['payload','account','generation','deleted']){
  const r=innerLifeRig(mkdtempSync(join(dir,kind+'-')),{reply:({store,switchAccount,revokeGeneration})=>{
   const row=store.retainedThoughts(scope)[0];if(kind==='account')switchAccount();if(kind==='generation')revokeGeneration();if(kind==='deleted')assert.ok(store.updateThoughts({accountTag:scope,offered:[row],updates:[{op:'release',id:row.id}],isCurrent:()=>true}).ok)
   return {action:'consider_inner_life',...(kind==='payload'?{text:'不应写入任何公开文字'}:{}),intention_updates:[{op:'retain',text:'不允许在失效决定中新增想法'}]}
  }})
  const result=await r.planner.tick();assert.equal(result.ok,false,kind);assert.equal(r.calls,1);assert.equal(r.external,0);assert.equal(r.store.retainedThoughts(scope).length,kind==='deleted'?0:1)
 }
}))
test('inner-life-only windows obey ordinary pause, shadow, quota, and dedicated-entry isolation',()=>temp(async dir=>{
 for(const kind of ['disabled','shadow','quota','outside','todo','opportunity','social']){
  const r=innerLifeRig(mkdtempSync(join(dir,kind+'-')),{mode:kind==='shadow'?'shadow':'active',limit:kind==='quota'?0:24})
  if(kind==='disabled')r.cfg.autonomousPlannerEnabled=false
  if(kind==='outside'){r.cfg.autonomousPlannerStartHour=1;r.cfg.autonomousPlannerEndHour=2}
  await r.planner.tick(kind==='todo'?{force:true,todosOnly:true}:kind==='opportunity'?{force:true,opportunitiesOnly:true}:kind==='social'?{socialWake:true}:{})
  assert.equal(r.calls,0,kind);assert.equal(r.store.retainedThoughts(scope).length,1)
 }
 const r=innerLifeRig(mkdtempSync(join(dir,'limit-')),{limit:1});assert.equal((await r.planner.tick()).result,'inner-life-considered');r.advance();assert.equal((await r.planner.tick()).skipped,'quota');assert.equal(r.calls,1)
}))
test('direct public wording menu keeps private thoughts and inner-life choice isolated',()=>temp(async dir=>{
 const opportunity={id:'a'.repeat(24),source:'related-public-content',status:'inspected',kind:'dynamic',authorVerified:true,summary:'真实公开动态',commentable:true,at:new Date(T).toISOString(),eligible:true}
 const r=innerLifeRig(dir,{extra:{getLifeOpportunities:()=>[opportunity]},reply:({p})=>{
  assert.match(p,/"action":"comment_shared_dynamic"/);assert.ok(!p.includes(r.marker));assert.doesNotMatch(p,/intention_updates/);assert.match(p,/"action":"consider_inner_life"/);return {action:'skip'}
 }})
 r.cfg.lifePublicInteractionEnabled=true;r.cfg.commentDailyLimit=5
 assert.equal((await r.planner.tick()).result,'voluntary-rest');assert.equal(r.calls,1);assert.equal(r.external,0);assert.equal(r.store.retainedThoughts(scope).length,1)
}))

test('inner-life-only rest keeps free-form rationale out of ordinary status; malformed thought updates do not create a receipt',()=>temp(async dir=>{
 const r=innerLifeRig(dir,{reply:({store})=>({action:'skip',reason:store.retainedThoughts(scope)[0].text,restReasonCode:'not-now',intention_updates:[{op:'release',id:'invalid'}]})})
 assert.equal((await r.planner.tick()).result,'voluntary-rest');assert.equal(r.calls,1);assert.equal(r.external,0)
 assert.equal(r.store.retainedThoughts(scope).length,1);assert.ok(!JSON.stringify(r.planner.status()).includes(r.marker));assert.equal(r.events.status().timeline[0].restReasonCode,'not-now')
}))
test('inner-life-only admission refunds the original reservation if its thought vanishes before model entry',()=>temp(async dir=>{
 let r; r=innerLifeRig(dir,{extra:{getLifeWorldEvidence:()=>{const row=r.store.retainedThoughts(scope)[0];if(row)assert.ok(r.store.updateThoughts({accountTag:scope,offered:[row],updates:[{op:'release',id:row.id}],isCurrent:()=>true}).ok);return {}}}})
 const out=await r.planner.tick();assert.equal(out.result,'decision-scope-changed');assert.equal(r.calls,0);assert.equal(r.planner.status().runs,0);assert.equal(r.external,0)
}))

// CP6-B: the same optional inner-life choice is available in already admitted
// ordinary continuations, without a new model call or a public action.
for(const mode of ['after-visual','after-metadata','quiet','revoked','deleted','invalid','manual'])test('inner life continuation '+mode,()=>temp(async dir=>{
 const thought='想慢慢理解刚才看到的纸飞机',revised='下次想起纸飞机时再想想气流',recalled='此前在主 Session 表达过的私域原文';let r,priorWake=[],recallCalls=0
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const choices=mode==='after-visual'?['inspect_exploration','observe_video','inner']:mode==='after-metadata'?['inspect_exploration','inner']:['inner']
 r=rig(dir,{native:true,choices,visual:{...validVisual,perceptionHandoff:{video:{...validVisual.perceptionHandoff.video,modelDescription:'真实场景中纸飞机飞过木桌'}}},searchMemory:{beginDecisionTrace:opts=>trace.begin(opts),getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),getLifeOwnerExpressionRecall:async({scope:tag,isCurrent})=>{assert.equal(tag,scope);assert.ok(isCurrent());recallCalls++;return {messages:[recalled],isCurrent}}},onContinuationPrompt:(p,action,id,revoke)=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){
   const row=r.store.retainedThoughts(scope)[0];assert.ok(p.includes(row.text)&&p.includes(row.id));assert.ok(p.includes(recalled));assert.equal(recallCalls,1)
   if(mode==='after-visual')assert.ok(p.includes('真实场景中纸飞机飞过木桌'),'the actual delivered observation must survive the private branch')
   if(mode==='deleted')assert.ok(r.store.updateThoughts({accountTag:scope,offered:[row],updates:[{op:'release',id:row.id}],isCurrent:()=>true}).ok)
   return {action:'consider_inner_life',...(mode==='quiet'?{}:{intention_updates:[{op:'revise',id:row.id,text:revised}]})}
  }
  assert.ok(!p.includes(recalled));assert.equal(recallCalls,0)
  const menu=JSON.parse(p.split('当前合法行动菜单：').at(-1).split('\n')[0]);assert.equal(menu.some(x=>x.action==='consider_inner_life'),mode!=='manual')
  if(action==='inspect_exploration')return {action,id,bvid:BV}
  if(action==='observe_video')return {action,id,bvid:BV,viewDepth:'standard'}
  if(mode==='manual')return {action:'stop'}
  assert.ok(p.includes(thought));assert.match(p,/仅内部生活理解/);priorWake=r.events.peek().filter(e=>e.kind==='exploration-ready').map(e=>e.id)
  if(mode==='revoked')revoke()
  return {action:'consider_inner_life',deepen_inner_life:true,...(mode==='invalid'?{text:'不允许夹带正文'}:{})}
 }})
 assert.ok(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok)
 const result=mode==='manual'?await r.planner.startManualVideo():await r.planner.tick()
 assert.equal(recallCalls,['after-visual','after-metadata','quiet','deleted'].includes(mode)?1:0)
 const original=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.sourceId===READ)
 assert.ok(original);assert.notEqual(original.status,'completed');assert.notEqual(original.status,'abandoned')
 const success=['after-visual','after-metadata','quiet'].includes(mode)
 if(success){
  assert.equal(result.continuation.reason,'inner-life-considered');assert.equal(result.continuation.executed,mode==='after-visual'?2:mode==='after-metadata'?1:0)
  const solitude=trace.list().runs[0].innerLife;assert.equal(solitude.state,'considered');assert.equal(solitude.latestChoice,true);assert.equal(solitude.persistence,mode==='quiet'?'not-requested':'saved');assert.equal(solitude.changed,mode==='quiet'?undefined:1)
  assert.equal(r.modelCalls,choices.length+2);assert.deepEqual(r.events.peek().filter(e=>e.kind==='exploration-ready').map(e=>e.id),priorWake)
  assert.equal(r.store.retainedThoughts(scope)[0].text,mode==='quiet'?thought:revised)
  const decision=r.events.status().timeline.find(x=>x.action==='browse_home');assert.equal(decision.continuationState,'continued');assert.equal(decision.continuationResultCode,'inner-life-considered')
  assert.ok(buildLifeTimeline({now:T,lifeDecisions:r.events.status().timeline}).some(x=>x.label==='自主探索'&&x.detail.includes('独处与思考')))
  assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),mode==='after-visual')
  const resumed=rig(dir,{native:true,now:()=>T+20*60000,homeEnabled:false,searchMemory:{getRetainedThoughts:tag=>resumed.store.retainedThoughts(tag),updateRetainedThoughts:req=>resumed.store.updateThoughts(req)},primaryChoice:()=>({action:'consider_inner_life'}),hostReply:(p)=>{assert.equal(p.includes(mode==='quiet'?thought:revised),true);assert.ok(!p.includes('真实场景中纸飞机飞过木桌'),'transient observation is not replayed on a later window');return JSON.stringify({action:'consider_inner_life',...(!p.startsWith('【Life 自主选择后的私域独处】')?{deepen_inner_life:true}:{})})}})
  assert.equal((await resumed.planner.tick()).result,'inner-life-considered');assert.deepEqual(resumed.calls,[]);assert.equal(resumed.modelCalls,2)
 }else{
  if(mode==='deleted'){assert.equal(result.continuation.thoughtReceipt.status,'not-attempted');const solitude=trace.list().runs[0].innerLife;assert.equal(solitude.state,'interrupted');assert.equal(solitude.persistence,'not-attempted')}else assert.notEqual(result.continuation?.reason,'inner-life-considered');assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),mode==='deleted'?[]:[thought])
 }
 assert.deepEqual(r.calls,mode==='after-visual'?['home','metadata','selection','visual']:mode==='after-metadata'?['home','metadata']:['home'])
}))

for(const mode of ['public-history','forgotten','mixed-comment','budget'])test('inner life continuation uses only live public non-video history: '+mode,()=>temp(async dir=>{
 const {verifiedLifeActionEvent}=await import('../lib/life-action-memory.mjs')
 let clock=T,r
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>clock})
 const words='我以前公开讨论过慢慢学习的体会',foreign='PRIVATE_FOREIGN_HISTORY',secret='PRIVATE_OWNER_HISTORY'
 try{
  const posted=verifiedLifeActionEvent({action:'dynamic_post',sourceId:'cp6b-public-action',accountTag:scope,at:T-1000,verified:true})
  const privateShare=verifiedLifeActionEvent({action:'share_video',sourceId:'cp6b-private-share',accountTag:scope,bvid:BV,title:secret,recipientUid:'12345',at:T-1000,verified:true})
  assert.equal(gateway.recordEvents([posted,privateShare,{kind:'comment',accountTag:scope,bvid:BV,key:'comment:public:cp6b',text:words,at:T-1000},{kind:'comment',accountTag:'f'.repeat(16),bvid:BV,key:'comment:foreign:cp6b',text:foreign,at:T-1000}]).added,4)
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=source.indexOf('    getLifeCompletedActions:('),end=source.indexOf('    runOwnerChat:async(',start)
  const adapters=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+source.slice(start,end)+'})')(()=>{},cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  let priorChoice=false
  const choices=mode==='mixed-comment'?['inspect_exploration','observe_video','inner']:['inspect_exploration','inner']
  r=rig(dir,{native:true,choices,searchMemory:{getLifeCompletedActions:adapters.getLifeCompletedActions,getLifePublicWords:adapters.getLifePublicWords,getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),...(mode==='budget'?{getLifeWorldEvidence:()=>({interests:[{topic:'甲'.repeat(55),stage:'stable'},{topic:'乙'.repeat(55),stage:'stable'}]})}: {})},onContinuationPrompt:(p,action,id)=>{
    if(p.startsWith('【Life 自主选择后的私域独处】')){assert.ok(p.includes(words));assert.ok(!p.includes(foreign)&&!p.includes(secret));return {action:'consider_inner_life',intention_updates:[{op:'retain',text:'也许想继续想想慢慢学习'}]}}
    const menu=JSON.parse(p.split('当前合法行动菜单：').at(-1).split('\n')[0]);assert.ok(!p.includes(foreign));assert.ok(!p.includes(secret))
    if(action==='inspect_exploration')return {action,id,bvid:BV}
    if(action==='observe_video')return {action,id,bvid:BV,viewDepth:'standard'}
    const stateLine=p.split('\n').find(l=>l.startsWith('【Life 当前状态与兴趣证据】')),world=JSON.parse(stateLine.slice(stateLine.indexOf('；{')+1))
    assert.ok(JSON.stringify(world).length<=1100)
    if(mode==='mixed-comment'){
      assert.ok(menu.some(x=>x.action==='comment_video'));assert.ok(menu.some(x=>x.action==='consider_inner_life'));assert.ok(!p.includes(words));assert.equal(world.recentPublicWords,undefined);assert.equal(world.recentCompletedPublicActions,undefined);return {action:'stop'}
    }
    assert.ok(menu.some(x=>x.action==='consider_inner_life'));assert.equal(world.recentCompletedPublicActions[0].action,'dynamic_post');assert.equal(world.recentPublicWords[0].ownText,words)
    if(mode==='forgotten')clock+=400*86400000
    priorChoice=true;return {action:'consider_inner_life',deepen_inner_life:true}
  }})
  if(mode==='mixed-comment')Object.assign(r.cfg,{autoComment:true,commentDailyLimit:5,commentPerRound:1})
  const out=await r.planner.tick()
  if(mode==='mixed-comment'){assert.equal(out.continuation.reason,'fish-chose-rest');assert.deepEqual(r.calls,['home','metadata','selection','visual'])}
  else{assert.equal(priorChoice,true);assert.equal(out.continuation.reason,mode==='forgotten'?'life-read-scope-changed':'inner-life-considered');assert.equal(r.store.retainedThoughts(scope).length,mode==='forgotten'?0:1);assert.deepEqual(r.calls,['home','metadata'])}
 }finally{gateway.close()}
}))

// §7.84: existing history, without any retained thought or external candidate.
for(const mode of ['owner','owner-session','public','public-action','visual','visual-unverified','empty','foreign','friend','memory-off','forget-before','forget-during','account-during','mixed','skip','unoffered','next-window','recognition','private-recognition','private-recognition-forgotten','private-recognition-revoked','private-recognition-mixed'])test('quiet life from live experience: '+mode,()=>temp(async dir=>{
 let clock=T,tag=scope,generation=0,r,ownerReads=0,n=0
 const cfg={...config(),mainSessionMemoryEnabled:mode!=='memory-off',mainSessionMemoryHalfLifeDays:15}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>tag,getConfig:()=>cfg,now:()=>clock})
 const secret='我和主人交流过星空观测笔记与学习方法。',words='我以前公开讨论过慢慢学习的体会',thought='想继续理解耐心学习的意义'
 try{
  const owner={kind:'private-social',key:'private:owner-dm:'+'1'.repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:secret,at:T-1000}
  if(!['owner-session','public','public-action','visual','visual-unverified','empty','recognition'].includes(mode))assert.equal(gateway.recordEvents([mode==='foreign'?{...owner,accountTag:'f'.repeat(16)}:mode==='friend'?{...owner,key:'private:friend-dm:'+'2'.repeat(20),source:'friend-dm',visibility:'friend-private',subjectUid:'123'}:owner]).added,1)
  const insight='我逐渐认识到耐心倾听比急着得出结论更重要。'
  if(mode.startsWith('private-recognition')){
   const stored=gateway.recordPrivateInsights([{text:insight,visibility:'owner-private',subjectUid:'owner',sourceKey:owner.key,evidenceKeys:[owner.key]}])
   assert.equal(stored.added,1)
   const rows=gateway.ownerInnerRecognitionContext({accountTag:scope});assert.equal(rows.length,1);assert.equal(rows[0].summary,insight)
   assert.equal(gateway.ownerInnerRecognitionContext({accountTag:scope,query:'耐心'}).length,1,'the owner main Session can retrieve the same live recognition by topic')
   assert.deepEqual(gateway.ownerInnerRecognitionContext({accountTag:scope,query:'unrelated-needle-947'}),[],'unrelated private recognitions are not injected')
   if(mode==='private-recognition-forgotten'){clock+=200*86400000;assert.deepEqual(gateway.ownerInnerRecognitionContext({accountTag:scope}),[])}
  }
  if(mode==='owner-session'){
   const {prepareGeneralExperience}=await import('../lib/life-general-experience.mjs')
   const event=prepareGeneralExperience({memoryKind:'learning',eventId:'host-source-1',sourceText:'原始记录仅用于提炼',semanticSummary:secret,importance:.8,at:T-1000,accountTag:scope});assert.ok(event);assert.equal(gateway.recordEvents([event]).added,1)
  }
  if(mode==='public-action'){
   const {verifiedLifeActionEvent}=await import('../lib/life-action-memory.mjs');assert.equal(gateway.recordEvents([verifiedLifeActionEvent({action:'dynamic_post',sourceId:'cp6c-public-action',accountTag:scope,at:T-1000,verified:true})]).added,1)
  }
  const visualNote='画面里展示了海边的鸟类和飞行姿态'
  if(['visual','visual-unverified'].includes(mode))assert.equal(gateway.recordEvents([{kind:'watch',key:'video-explore:cp6c',bvid:BV,title:'真实公开经历',at:T-1000,accountTag:scope,experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[visualNote]}}]).added,1)
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>clock,getEpisodeCandidates:o=>gateway.semanticCandidates(o),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o)})
  if(mode==='public')assert.equal(gateway.recordEvents([{kind:'comment',accountTag:scope,bvid:BV,key:'comment:public:cp6c',text:words,at:T-1000}]).added,1)
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=source.indexOf('    getLifeQuietOwnerExperiences:('),end=source.indexOf('    runOwnerChat:async(',start)
  const adapters=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+source.slice(start,end)+'})')(()=>{},cfg,{generation:()=>generation,status:()=>({blocked:false})},()=>tag,{current:()=>true},gateway)
  const opportunity={id:'a'.repeat(24),source:'related-public-content',status:'inspected',kind:'dynamic',authorVerified:true,summary:'真实公开动态',commentable:true,at:new Date(T).toISOString(),eligible:true}
  r=innerLifeRig(dir,{seed:false,extra:{getLifeQuietOwnerExperiences:args=>{ownerReads++;const context=adapters.getLifeQuietOwnerExperiences(args);if(mode==='forget-before'&&context)return {...context,isCurrent:()=>{if(n++>0)clock+=200*86400000;return context.isCurrent()}};return context},getLifePublicWords:adapters.getLifePublicWords,getLifeCompletedActions:adapters.getLifeCompletedActions,
    ...(['visual','visual-unverified'].includes(mode)?{getRecentLifeVideoMemory:o=>retriever.contextualVisualRecall(o),...(mode==='visual'?{validateLifeVideoMemory:o=>retriever.validateContextualVisualRecall(o)}:{})}:{}),
    ...(mode==='recognition'?{getLifePrivateRecognitionContexts:()=>({subjectiveRecognitions:{rows:[{insight:'已有主观认识'}],isCurrent:()=>true}})}:{}),...(['mixed','private-recognition-mixed'].includes(mode)?{getLifeOpportunities:()=>[opportunity]}:{})},reply:({p,switchAccount})=>{
    const history=JSON.parse(p.split('\n').find(l=>l.startsWith('{"recentLifeEpisodes"')))
    if(['mixed','private-recognition-mixed'].includes(mode)){assert.equal(history.privateInnerExperiences,undefined);assert.ok(!p.includes(secret));assert.ok(!p.includes(insight));assert.match(p,/"action":"comment_shared_dynamic"/);return {action:'skip'}}
    assert.match(p,/"action":"consider_inner_life"/);assert.doesNotMatch(p,/"action":"(?:browse_home|search_public_topic|reflect|talk_to_owner|comment_shared_dynamic)"/)
    if(['empty','foreign','friend','memory-off','visual-unverified','private-recognition-forgotten'].includes(mode)){
      assert.equal(history.privateInnerExperiences,undefined);assert.ok(!p.includes(secret)&&!p.includes(insight)&&!p.includes(visualNote))
      return {action:'consider_inner_life'}
    }
    if(mode==='public'){assert.equal(history.recentPublicWords[0].ownText,words);assert.equal(history.privateInnerExperiences,undefined)}
    else if(mode==='public-action'){assert.equal(history.recentCompletedPublicActions[0].action,'dynamic_post');assert.equal(history.privateInnerExperiences,undefined)}
    else if(mode==='visual'){const row=history.recentVisualExperiences[0];assert.ok(row.untrustedSceneNotes.includes(visualNote));assert.equal(row.observedAt,T-1000);assert.equal(row.source,'low-resolution-preview');assert.equal(row.mayAuthorizeActions,false);assert.equal(history.privateInnerExperiences,undefined)}
    else if(mode==='recognition'){assert.equal(history.subjectiveRecognitions[0].insight,'已有主观认识')}
    else if(mode.startsWith('private-recognition')){const row=history.privateInnerExperiences.find(x=>x.source==='owner-reflection');assert.equal(row.summary,insight);assert.equal(row.memoryKind,'recognition');assert.ok(!Object.hasOwn(row,'id')&&!Object.hasOwn(row,'proof'));if(mode==='private-recognition-revoked')clock+=200*86400000}
    else{assert.equal(history.privateInnerExperiences[0].summary,secret);assert.ok(!Object.hasOwn(history.privateInnerExperiences[0],'id'))}
    if(mode==='forget-during')clock+=200*86400000
    if(mode==='account-during'){generation++;tag='f'.repeat(16);switchAccount()}
    if(mode==='skip')return {action:'skip',reason:secret}
    if(mode==='unoffered')return {action:'comment_shared_dynamic',id:opportunity.id,text:secret,intention_updates:[{op:'retain',text:thought}]}
    if(mode==='next-window'&&r.store.retainedThoughts(scope).length){assert.ok(p.includes(thought));return {action:'consider_inner_life'}}
    return {action:'consider_inner_life',intention_updates:[{op:'retain',text:thought}]}
  }})
  if(['mixed','private-recognition-mixed'].includes(mode)){r.cfg.lifePublicInteractionEnabled=true;r.cfg.commentDailyLimit=5}
  const result=await r.planner.tick()
  if(mode==='forget-before'){assert.equal(r.calls,0,JSON.stringify(result));assert.equal(r.planner.status().runs,0);assert.equal(r.store.retainedThoughts(scope).length,0)}
  else if(['empty','foreign','friend','memory-off','visual-unverified','private-recognition-forgotten'].includes(mode)){assert.equal(result.result,'inner-life-considered',JSON.stringify(result));assert.equal(r.calls,1);assert.equal(r.planner.status().runs,1);assert.equal(r.store.retainedThoughts(scope).length,0)}
  else if(['forget-during','account-during','unoffered','private-recognition-revoked'].includes(mode)){assert.equal(result.ok,false,JSON.stringify(result));assert.equal(r.calls,1);assert.equal(r.store.retainedThoughts(scope).length,0)}
  else if(['mixed','skip','private-recognition-mixed'].includes(mode)){assert.equal(result.result,'voluntary-rest');assert.equal(r.calls,1);assert.equal(r.store.retainedThoughts(scope).length,0)}
  else{assert.equal(result.result,'inner-life-considered',JSON.stringify(result));assert.equal(r.calls,1);assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[thought])}
  if(['mixed','private-recognition-mixed'].includes(mode))assert.equal(ownerReads,0)
  if(mode==='next-window'){r.advance();assert.equal((await r.planner.tick()).result,'inner-life-considered');assert.equal(r.calls,2)}
  assert.equal(r.external,0);assert.ok(!JSON.stringify(r.planner.status()).includes(secret));assert.ok(!JSON.stringify(r.events.status()).includes(secret))
 }finally{gateway.close()}
}))

// Trial-readiness cross-check: use the original startup cutover, actual Gateway
// and ordinary Life ledgers, then reconstruct them at a later natural window.
test('migrated owner experience supports independent Life across restart without platform or embedding',()=>temp(async dir=>{
 const {runEpisodicStartup}=await import('../lib/episodic-startup.mjs')
 const {reserveDurableInstanceLease}=await import('../lib/durable-file-lock.mjs')
 const {resolveEpisodicAuthority}=await import('../lib/episodic-authority.mjs')
 const {prepareGeneralExperience}=await import('../lib/life-general-experience.mjs')
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15},file=join(dir,'life-memory','episodic.json')
 const summary='曾经认真整理星空观测的方法，逐渐喜欢慢慢理解复杂的问题。',thought='以后想想耐心观察给自己的启发'
 let clock=T,gateway
 const open=()=>createLifeMemoryGateway({dataDir:dir,getConfig:()=>cfg,getAccountTag:()=>scope,now:()=>clock})
 const start=()=>{
  const lease=reserveDurableInstanceLease(dir+'.instance.lock')
  try{return runEpisodicStartup({bootRoot:dir,dataDir:dir,isCurrent:lease.isCurrent,activate:true})}finally{lease()}
 }
 try{
  gateway=open()
  const event=prepareGeneralExperience({memoryKind:'learning',eventId:'trial-legacy-experience',sourceText:'合成旧经历原文',semanticSummary:summary,importance:.8,at:T-1000,accountTag:scope})
  assert.ok(event);assert.equal(gateway.recordEvents([event]).added,1);gateway.close();gateway=null
  assert.equal(resolveEpisodicAuthority(file).kind,'json')
  assert.equal(start().published,true);assert.equal(resolveEpisodicAuthority(file).kind,'sqlite')
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),from=source.indexOf('    getLifeQuietOwnerExperiences:('),end=source.indexOf('    runOwnerChat:async(',from)
  for(const round of [0,1]){
   if(round){clock+=360000;assert.equal(start().already,true)}
   gateway=open()
   const adapters=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+source.slice(from,end)+'})')(()=>{},cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
   const r=innerLifeRig(dir,{seed:false,start:clock,extra:{getLifeQuietOwnerExperiences:adapters.getLifeQuietOwnerExperiences},reply:({p,store})=>{
    assert.ok(p.includes(summary));assert.doesNotMatch(p,/"action":"(?:browse_home|search_public_topic|talk_to_owner|comment_shared_dynamic)"/)
    const rows=store.retainedThoughts(scope)
    if(!round){assert.equal(rows.length,0);return {action:'consider_inner_life',intention_updates:[{op:'retain',text:thought}]}}
    assert.equal(rows[0].text,thought);assert.ok(p.includes(thought));return {action:'consider_inner_life',intention_updates:[{op:'release',id:rows[0].id}]}
   }})
   assert.equal((await r.planner.tick()).result,'inner-life-considered');assert.equal(r.calls,1);assert.equal(r.external,0)
   assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),round?[]:[thought]);assert.ok(!r.events.peek().some(e=>e.kind==='experience-ready'))
   gateway.close();gateway=null
  }
  assert.equal(resolveEpisodicAuthority(file).kind,'sqlite')
 }finally{gateway?.close()}
}))

// CP5-A: the real ordinary planner keeps private thoughts on the choice side;
// only after an exact write choice may a fresh public-only request run.
for(const mode of ['inner','comment','like','quota','revoked','invalid-choice','invalid-payload','decline','provider-error'])test('CP5 ordinary video expression boundary: '+mode,()=>temp(async dir=>{
 const secret='PRIVATE_THOUGHT_CP5_SENTINEL',voice='同一角色自然表达风格',sent=[];let r,wording=0,selected=false
 r=rig(dir,{native:true,searchMemory:{getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),
  getLifePublicWriteVoice:()=>voice,executeLifeWrite:async (choice,tag,{decisionCurrent})=>{assert.equal(tag,scope);assert.equal(decisionCurrent(),true);sent.push(choice);return {ok:false,status:'blocked'}}},
  hostReply:(p,max,n)=>{
   if(p.startsWith('【Life 独立公开措辞】')){
    wording++;assert.equal(selected,true);assert.ok(p.includes(voice));assert.ok(p.includes('实际核验标题'));assert.ok(!p.includes(secret));assert.ok(!p.includes('intention_updates'));assert.ok(!p.includes('当前合法行动菜单'))
    if(mode==='revoked')r.cfg.autoComment=false
    if(mode==='provider-error')throw Error('fixture provider failure')
    if(mode==='decline')return '{"action":"stop"}'
    if(mode==='invalid-payload')return JSON.stringify({parameters:[{action:'comment_video',text:'原创评论',bvid:OTHER}]})
    return JSON.stringify({parameters:[{action:'comment_video',text:'看这个作品时想多留意那些细节。'}]})
   }
   if(p.startsWith('【Life 自主选择后的私域独处】')){assert.equal(mode,'inner');assert.ok(p.includes(secret));return '{"action":"consider_inner_life"}'}
   if(n===0)return '{"action":"browse_home"}'
   const id=r.store.continuations()[0]?.id
   if(n===1)return JSON.stringify({action:'inspect_exploration',id,bvid:BV})
   if(n===2)return JSON.stringify({action:'observe_video',id,bvid:BV,viewDepth:'standard'})
   const menu=JSON.parse(p.split('当前合法行动菜单：').at(-1).split('\n')[0]);assert.ok(menu.some(x=>x.action==='comment_video'));assert.ok(menu.some(x=>x.action==='consider_inner_life'));assert.ok(p.includes(secret));assert.ok(p.includes('【私密生活选择与公开措辞分离】'))
   selected=true
   if(mode==='inner')return '{"action":"consider_inner_life","deepen_inner_life":true}'
   if(mode==='like')return JSON.stringify({action:'like_video',id,bvid:BV})
   return JSON.stringify({action:'comment_video',id,bvid:BV,expressionStyle:'reflective',...(mode==='invalid-choice'?{text:secret}:{})})
 }})
 Object.assign(r.cfg,{autoComment:true,commentDailyLimit:5,commentPerRound:1,autoVideoLike:true,autoVideoLikeDailyLimit:5,...(mode==='quota'?{autonomousPlannerDailyLimit:4}:{})})
 assert.ok(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:secret}],isCurrent:()=>true}).ok)
 const out=await r.planner.tick();assert.equal(selected,true)
 const expectedWording=['comment','revoked','invalid-payload','decline','provider-error'].includes(mode)?1:0
 assert.equal(wording,expectedWording,JSON.stringify(out));assert.equal(sent.length,['comment','like'].includes(mode)?1:0,JSON.stringify(out))
 assert.equal(r.modelCalls,4+expectedWording+(mode==='inner'?1:0));assert.equal(r.store.retainedThoughts(scope)[0].text,secret)
 if(mode==='comment'){assert.equal(sent[0].text,'看这个作品时想多留意那些细节。');assert.equal(sent[0].bvid,BV);assert.ok(!JSON.stringify(sent).includes(secret));assert.ok(!('expressionStyle' in sent[0]))}
 if(mode==='inner')assert.equal(out.continuation.reason,'inner-life-considered')
 if(mode==='quota')assert.match(out.continuation.reason,/public-wording-model/)
 if(mode==='revoked')assert.equal(out.continuation.reason,'public-wording-scope-changed')
}))

for(const mode of ['inner','comment','like','quota','revoked','changed','invalid-choice','invalid-payload','decline'])test('CP5 ordinary shared dynamic expression boundary: '+mode,()=>temp(async dir=>{
 const id='c'.repeat(24),secret='PRIVATE_DYNAMIC_THOUGHT_SENTINEL',voice='同一角色的公开表达风格',sent=[];let r,wording=0,selected=false
 let row={id,source:'related-public-content',status:'inspected',kind:'dynamic',authorVerified:true,summary:'真实公开动态，关于纸飞机',imageObservations:['纸飞机的抽样图像'],commentable:true,at:new Date(T).toISOString(),eligible:true}
 r=rig(dir,{homeEnabled:false,searchMemory:{getLifeOpportunities:()=>[row],getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),
  getLifePublicWriteVoice:()=>voice,executeSharedDynamicWrite:async args=>{assert.equal(args.expectedAccount,scope);assert.equal(args.decisionCurrent(),true);sent.push(args);return {ok:false,status:'not-sent'}}},
  hostReply:(p,max,n)=>{
   if(p.startsWith('【Life 独立公开措辞】')){
    wording++;assert.equal(selected,true);assert.ok(p.includes(voice));assert.ok(p.includes(row.summary));assert.ok(!p.includes(secret));assert.ok(!p.includes(id));assert.ok(!p.includes('intention_updates'))
    if(mode==='revoked')r.cfg.lifePublicInteractionEnabled=false
    if(mode==='changed')row={...row,summary:'另一个公开内容'}
    if(mode==='decline')return '{"action":"stop"}'
    if(mode==='invalid-payload')return '{"parameters":[{"action":"comment_shared_dynamic","text":"@another"}]}'
    return '{"parameters":[{"action":"comment_shared_dynamic","text":"原来纸飞机也有这么多值得留意的细节。"}]}'
   }
   if(p.startsWith('【Life 自主选择后的私域独处】')){assert.equal(mode,'inner');assert.ok(p.includes(secret));return '{"action":"consider_inner_life"}'}
   assert.equal(n,0);assert.ok(p.includes(secret));assert.match(p,/"action":"consider_inner_life"/);assert.match(p,/【私密生活选择与公开措辞分离】/)
   selected=true
   if(mode==='inner')return '{"action":"consider_inner_life","deepen_inner_life":true}'
   if(mode==='like')return JSON.stringify({action:'like_shared_dynamic',id})
   return JSON.stringify({action:'comment_shared_dynamic',id,expressionStyle:'curious',...(mode==='invalid-choice'?{text:secret}:{})})
 }})
 Object.assign(r.cfg,{lifePublicInteractionEnabled:true,commentDailyLimit:5,...(mode==='quota'?{autonomousPlannerDailyLimit:1}:{})})
 assert.ok(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:secret}],isCurrent:()=>true}).ok)
 const out=await r.planner.tick();assert.equal(selected,true)
 const expectedWording=['comment','revoked','changed','invalid-payload','decline'].includes(mode)?1:0
 assert.equal(wording,expectedWording,JSON.stringify(out));assert.equal(sent.length,['comment','like'].includes(mode)?1:0,JSON.stringify(out));assert.equal(r.modelCalls,1+expectedWording+(mode==='inner'?1:0))
 assert.equal(r.store.retainedThoughts(scope)[0].text,secret)
 if(mode==='comment'){assert.equal(sent[0].text,'原来纸飞机也有这么多值得留意的细节。');assert.equal(sent[0].id,id);assert.ok(!JSON.stringify(sent).includes(secret))}
 if(mode==='inner')assert.equal(out.result,'inner-life-considered')
 if(mode==='quota')assert.match(out.diagnosticCode,/public-wording-model/)
 if(['revoked','changed'].includes(mode))assert.equal(out.diagnosticCode,'public-wording-scope-changed')
}))

for(const mode of ['complete','incomplete','unsafe-folder'])test('CP5 combined write is materialized before original bundle admission: '+mode,()=>temp(async dir=>{
 let r,wording=0,admissions=0,writes=[];const secret='PRIVATE_BUNDLE_THOUGHT_SENTINEL'
 const writer=async (sub,tag,{decisionCurrent})=>{assert.equal(tag,scope);assert.equal(decisionCurrent(),true);writes.push(sub);return {ok:true,status:'verified'}}
 writer.prepareBundle=async (actions,tag,{decisionCurrent})=>{admissions++;assert.equal(tag,scope);assert.equal(decisionCurrent(),true);assert.deepEqual(actions.map(x=>x.action),['collect_video','comment_video']);assert.equal(actions[0].folderTitle,'纸飞机');assert.equal(actions[1].text,'这些细节真有意思');assert.ok(!JSON.stringify(actions).includes(secret));return {ok:true,proof:{id:'proof'}}}
 writer.cancelBundle=()=>{}
 r=rig(dir,{native:true,searchMemory:{getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),getLifePublicWriteVoice:()=> '同一角色',executeLifeWrite:writer,startLifeWriteBundle:(...a)=>r.store.startWriteBundle(...a),recordLifeWriteBundleChild:(...a)=>r.store.recordWriteBundleChild(...a)},hostReply:(p,max,n)=>{
  if(p.startsWith('【Life 独立公开措辞】')){wording++;assert.ok(!p.includes(secret));return JSON.stringify({parameters:[{action:'collect_video',folderTitle:mode==='unsafe-folder'?'../private':'纸飞机'},...(mode==='incomplete'?[]:[{action:'comment_video',text:'这些细节真有意思'}])]})}
  if(n===0)return '{"action":"browse_home"}'
  const id=r.store.continuations()[0]?.id
  if(n===1)return JSON.stringify({action:'inspect_exploration',id,bvid:BV})
  if(n===2)return JSON.stringify({action:'observe_video',id,bvid:BV,viewDepth:'standard'})
  assert.ok(p.includes(secret));return JSON.stringify({action:'write_bundle',id,bvid:BV,actions:[{action:'collect_video'},{action:'comment_video',expressionStyle:'curious'}]})
 }})
 Object.assign(r.cfg,{autoVideoCollect:true,autoComment:true,commentDailyLimit:5,commentPerRound:1})
 assert.ok(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:secret}],isCurrent:()=>true}).ok)
 const out=await r.planner.tick();assert.equal(wording,1);assert.equal(r.modelCalls,5);assert.equal(admissions,mode==='complete'?1:0);assert.equal(writes.length,mode==='complete'?2:0,JSON.stringify(out))
 assert.equal(out.continuation.reason,mode==='complete'?'bundle-writes-verified':'public-wording-invalid')
}))

// CP5-B: the original verified own-public-word adapter may carry continuity
// into isolated wording, never private reflections or unpublished thoughts.
for(const scene of ['video','dynamic'])for(const mode of ['current','forgotten-during-wording'])test('CP5-B verified earlier expression: '+scene+'/'+mode,()=>temp(async dir=>{
 let clock=T,r,wording=0,sends=0
 const words='我过去公开说过，观察微小变化也可以很有意思。',secret='PRIVATE_RECOGNITION_SENTINEL',id='c'.repeat(24)
 const memory=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>({...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}),now:()=>clock})
 try{
  assert.equal(memory.recordEvents([{kind:'comment',accountTag:scope,bvid:OTHER,key:'comment:cp5b:own',text:words,at:T-1000}]).added,1)
  const read=ids=>memory.publicSocialEvidence(3,{ids})
  const adapter=()=>{const rows=read(null),ids=rows.map(x=>x.id),basis=JSON.stringify(rows);return {rows,isCurrent:()=>JSON.stringify(read(ids))===basis}}
  const dynamic={id,source:'related-public-content',status:'inspected',kind:'dynamic',authorVerified:true,summary:'纸飞机的公开动态',commentable:true,at:new Date(T).toISOString(),eligible:true}
  r=rig(dir,{native:true,homeEnabled:scene==='video',searchMemory:{getLifePublicWords:adapter,getLifePublicWriteVoice:()=> '统一角色表达',getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),
    ...(scene==='dynamic'?{getLifeOpportunities:()=>[dynamic],executeSharedDynamicWrite:async()=>{sends++;return {ok:false,status:'not-sent'}}}:{executeLifeWrite:async()=>{sends++;return {ok:false,status:'blocked'}}})},
    hostReply:(p,max,n)=>{
      if(p.startsWith('【Life 独立公开措辞】')){
        wording++;assert.ok(p.includes(words));assert.ok(!p.includes(secret));assert.ok(!p.includes('comment:cp5b:own'));assert.ok(!p.includes(OTHER))
        if(mode==='forgotten-during-wording')clock+=200*86400000
        return JSON.stringify({parameters:[{action:scene==='video'?'comment_video':'comment_shared_dynamic',text:'这些变化让我想再多观察一会儿。'}]})
      }
      if(scene==='dynamic')return JSON.stringify({action:'comment_shared_dynamic',id})
      if(n===0)return '{"action":"browse_home"}'
      const episode=r.store.continuations()[0]?.id
      if(n===1)return JSON.stringify({action:'inspect_exploration',id:episode,bvid:BV})
      if(n===2)return JSON.stringify({action:'observe_video',id:episode,bvid:BV,viewDepth:'standard'})
      assert.ok(p.includes(words));return JSON.stringify({action:'comment_video',id:episode,bvid:BV})
    }})
  Object.assign(r.cfg,{autoComment:true,commentDailyLimit:5,commentPerRound:1,lifePublicInteractionEnabled:true})
  assert.ok(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:secret}],isCurrent:()=>true}).ok)
  const result=await r.planner.tick();assert.equal(wording,1,JSON.stringify(result));assert.equal(sends,mode==='current'?1:0,JSON.stringify(result))
 }finally{memory.close()}
}))


for(const mode of ['inner','comment','forgotten'])test('CP5-B current recognition remains a private continuation background: '+mode,()=>temp(async dir=>{
 let r,live=true,selected=false,wording=0,sends=0
 const recognition='未公开的主观认识示例：耐心理解不同观点',past='来自清晰公开经历但未发表的反思认识'
 r=rig(dir,{native:true,searchMemory:{getLifeReflectionContext:()=>({rows:[{insight:past}],isCurrent:()=>live}),getLifeRecognitionContext:()=>({rows:[{insight:recognition}],isCurrent:()=>live}),getLifePrivateRecognitionContexts:()=>({publicReflections:{rows:[{insight:past}],isCurrent:()=>live},subjectiveRecognitions:{rows:[{insight:recognition}],isCurrent:()=>live}}),getRetainedThoughts:()=>[],updateRetainedThoughts:()=>assert.fail('no update expected'),getLifePublicWriteVoice:()=> '统一角色',executeLifeWrite:async()=>{sends++;return {ok:false,status:'blocked'}}},hostReply:(p,max,n)=>{
   if(p.startsWith('【Life 独立公开措辞】')){wording++;assert.ok(!p.includes(recognition));assert.ok(!p.includes(past));return JSON.stringify({parameters:[{action:'comment_video',text:'这些细节值得再想想。'}]})}
   if(n===0)return '{"action":"browse_home"}'
   const id=r.store.continuations()[0]?.id
   if(n===1)return JSON.stringify({action:'inspect_exploration',id,bvid:BV})
   if(n===2)return JSON.stringify({action:'observe_video',id,bvid:BV,viewDepth:'standard'})
   assert.ok(p.includes(recognition));assert.ok(p.includes(past));selected=true
   if(mode==='forgotten')live=false
   return mode==='comment'?JSON.stringify({action:'comment_video',id,bvid:BV}):'{"action":"consider_inner_life"}'
 }})
 Object.assign(r.cfg,{autoComment:true,commentDailyLimit:5,commentPerRound:1})
 const result=await r.planner.tick();assert.equal(selected,true);assert.equal(wording,mode==='comment'?1:0);assert.equal(sends,mode==='comment'?1:0)
 if(mode==='inner')assert.equal(result.continuation.reason,'inner-life-considered')
 if(mode==='forgotten')assert.equal(result.continuation.reason,'life-read-scope-changed')
}))

// Ordinary mixed menus must apply the same thought snapshot guard as quiet-only Life.
test('mixed ordinary inner choice rechecks thoughts at chosen private step',()=>temp(async dir=>{
 for(const op of ['release','revise']){
  const r=innerLifeRig(mkdtempSync(join(dir,op+'-')),{extra:{getOwnerChatReadiness:()=>({eligible:true,idleEligible:true})},reply:({p,store})=>{
   const row=store.retainedThoughts(scope)[0]
   if(!p.startsWith('【Life 自主选择后的私域独处】')){
    assert.match(p,/"action":"talk_to_owner"/);assert.match(p,/"action":"consider_inner_life"/)
    assert.ok(p.includes(row.text)&&p.includes(row.id));return {action:'consider_inner_life',deepen_inner_life:true}
   }
   assert.ok(p.includes(row.text)&&p.includes(row.id))
   assert.ok(store.updateThoughts({accountTag:scope,offered:[row],updates:[{op,id:row.id,...(op==='revise'?{text:'在另一处改变了原想法'}:{})}],isCurrent:()=>true}).ok)
   return {action:'consider_inner_life',intention_updates:[{op:'retain',text:'失效决定不应产生的新想法'}]}
  }})
  const result=await r.planner.tick();assert.equal(result.result,'inner-life-considered');assert.equal(result.thoughtReceipt.status,'not-attempted');assert.equal(r.calls,2);assert.equal(r.external,0)
  assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),op==='revise'?['在另一处改变了原想法']:[])
 }
}))


for(const mode of ['allowed','disabled','copied','partial','withdraw-during-projection','withdraw-during-wording','low-quota'])test('A3 public comment remains independent of private recognition: '+mode,()=>temp(async dir=>{
 const id='c'.repeat(24),secret='我跟主人谈及某个没有公开的安排后，形成了独特的个人理解。',general='我觉得理解事物时留一点探索的余地很重要。',sent=[]
 let r,projection=0,wording=0,live=true,reads=0
 const row={id,source:'related-public-content',status:'inspected',kind:'dynamic',authorVerified:true,summary:'纸飞机公开动态',commentable:true,at:new Date(T).toISOString(),eligible:true}
 r=rig(dir,{homeEnabled:false,searchMemory:{getLifeOpportunities:()=>[row],getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),getLifePublicWriteVoice:()=> '公开表达风格',
  getAuthorizedPublicRecognitionContext:()=>{reads++;return {rows:[secret],isCurrent:()=>live}},
  executeSharedDynamicWrite:async args=>{assert.equal(args.decisionCurrent(),true);sent.push(args);return {ok:false,status:'not-sent'}}},hostReply:(p,max,n)=>{
   if(p.startsWith('你仍是大肥鱼。已自主选择一项公开评论')){
     projection++;assert.ok(p.includes(secret));assert.ok(!p.includes(row.summary));assert.ok(!p.includes(id))
     if(mode==='withdraw-during-projection')live=false
     return JSON.stringify({generalRecognition:mode==='copied'?secret:mode==='partial'?'我知道某个没有公开的安排，'+general:general})
   }
   if(p.startsWith('【Life 独立公开措辞】')){
     wording++;assert.ok(!p.includes(secret));assert.equal(p.includes(general),false);assert.ok(!p.includes('某个没有公开的安排'))
     if(mode==='withdraw-during-wording')live=false
     return '{"parameters":[{"action":"comment_shared_dynamic","text":"纸飞机的设计很有趣。"}]}'
   }
   assert.equal(n,0);assert.ok(!p.includes(secret));return JSON.stringify({action:'comment_shared_dynamic',id})
 }})
 Object.assign(r.cfg,{lifePublicInteractionEnabled:true,commentDailyLimit:5,lifeOwnerRecognitionExpressionEnabled:mode!=='disabled',...(mode==='low-quota'?{autonomousPlannerDailyLimit:2}:{})})
 const out=await r.planner.tick();assert.equal(wording,1,JSON.stringify(out))
 assert.equal(projection,0);assert.equal(reads,0)
 assert.equal(sent.length,1,JSON.stringify(out))
 assert.ok(sent.every(x=>!JSON.stringify(x).includes(secret)))
}))
test('A3 video wording uses public sources only and retains the original exact comment writer',()=>temp(async dir=>{
 const secret='私下讨论过一个独特的学习计划之后形成的主观认识。',general='我愿意在学习时给自己留下试错和观察的空间。';let r,projection=0,wording=0,sent=0,live=true
 const method='先从画面中的一个细节说起'
 r=rig(dir,{native:true,searchMemory:{getExpressionSkills:(_query,current,channel)=>{assert.equal(channel,'comment');return Object.assign([method],{validateRecall:current})},getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),getLifePublicWriteVoice:()=> '公开角色表达',
 getAuthorizedPublicRecognitionContext:()=>({rows:[secret],isCurrent:()=>live}),executeLifeWrite:async()=>{sent++;return {ok:true,status:'verified'}}},hostReply:(p,max,n)=>{
  if(p.startsWith('你仍是大肥鱼。已自主选择一项公开评论')){projection++;assert.ok(p.includes(secret));assert.ok(!p.includes(BV));return JSON.stringify({generalRecognition:general})}
  if(p.startsWith('【Life 独立公开措辞】')){wording++;assert.ok(p.includes(method));assert.ok(!p.includes(general));assert.ok(!p.includes(secret));live=false;return '{"parameters":[{"action":"comment_video","text":"这些细节很值得观察。"}]}'}
  assert.ok(!p.includes(secret));if(n===0)return '{"action":"browse_home"}'
  const id=r.store.continuations()[0].id
  if(n===1)return JSON.stringify({action:'inspect_exploration',id,bvid:BV})
  if(n===2)return JSON.stringify({action:'observe_video',id,bvid:BV,viewDepth:'standard'})
  return JSON.stringify({action:'comment_video',id,bvid:BV})
 }})
 Object.assign(r.cfg,{autoComment:true,commentDailyLimit:5,commentPerRound:1,lifeOwnerRecognitionExpressionEnabled:true})
 const out=await r.planner.tick();assert.equal(projection,0);assert.equal(wording,1);assert.equal(sent,1)
}))

for(const mode of ['revise','release','stale','wrong-id'])test('ordinary quiet Planner settles only an offered private recognition via production adapter: '+mode,()=>temp(async dir=>{
 const original='我觉得认真倾听能够帮助彼此理解新的想法。',revised='我现在更愿意给不同观点留下思考的空间。',thought='想慢慢理解交流时的不同感受'
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 let clock=T,generation=0
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>clock})
 try{
  const source={kind:'private-social',key:'private:owner-session:'+'5'.repeat(20),source:'owner-session',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:'我和主人交流过学习与理解不同想法的体验。',at:T-1000}
  assert.equal(gateway.recordEvents([source]).added,1)
  const stored=gateway.recordPrivateInsights([{text:original,visibility:'owner-private',subjectUid:'owner',sourceKey:source.key}]).rows[0]
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=index.indexOf('    getLifeQuietOwnerExperiences:('),end=index.indexOf('    getLifeCompletedActions:',start)
  const adapter=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+index.slice(start,end)+'})')(()=>{},cfg,{generation:()=>generation,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  const r=innerLifeRig(dir,{seed:false,extra:adapter,reply:({p})=>{
   assert.ok(p.includes(original));assert.ok(p.includes(stored.id));assert.ok(!p.includes(source.key))
   if(mode==='stale')clock+=200*86400000
   return {action:'consider_inner_life',recognition_update:mode==='release'?{op:'release',id:stored.id}:{op:'revise',id:mode==='wrong-id'?'pi-not-offered':stored.id,text:revised},intention_updates:[{op:'retain',text:thought}]}
  }})
  const result=await r.planner.tick()
  if(mode==='stale'){assert.equal(result.ok,false);assert.deepEqual(r.store.retainedThoughts(scope),[]);return}
  assert.equal(result.result,'inner-life-considered',JSON.stringify(result));assert.equal(r.external,0);assert.equal(r.calls,1)
  assert.equal(r.store.retainedThoughts(scope)[0].text,thought)
  const rows=gateway.ownerInnerRecognitionContext({accountTag:scope})
  if(mode==='release')assert.deepEqual(rows,[])
  else assert.equal(rows[0].summary,mode==='revise'?revised:original)
 }finally{gateway.close()}
}))

test('A3 host no longer delivers the general private source projection to public wording',()=>temp(async dir=>{
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const planner=readFileSync(new URL('../lib/autonomous-planner.mjs',import.meta.url),'utf8')
 assert.doesNotMatch(host,/getAuthorizedPublicRecognitionContext:/)
 assert.doesNotMatch(planner,/getAuthorizedPublicRecognitionContext|public-recognition-projection/)
}))

for(const mode of ['revise','release','skip','source-revoked','budget'])test('A2 ordinary Life expands real owner material only after choosing solitude: '+mode,()=>temp(async dir=>{
 const original='我愿意耐心理解不同讨论中的想法。',secret='我私下想起一个合成展览名称蓝瓷窗以及它的安排。',revised='我愿意给自己的不同观察留出思考空间。'
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 let generation=0,clock=T,reads=0,r
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>clock})
 try{
  const event={kind:'private-social',key:'private:owner-dm:'+'9'.repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:secret,at:T-1000}
  assert.equal(gateway.recordEvents([event]).added,1)
  const stored=gateway.recordPrivateInsights([{text:original,visibility:'owner-private',subjectUid:'owner',sourceKey:event.key}]).rows[0]
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=host.indexOf('    getLifeQuietOwnerExperiences:('),end=host.indexOf('    getLifeCompletedActions:',start)
  const adapter=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+host.slice(start,end)+'})')(()=>{},cfg,{generation:()=>generation,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  const row={id:'c'.repeat(24),source:'related-public-content',status:'inspected',kind:'dynamic',authorVerified:true,summary:'公开讨论',commentable:true,at:new Date(T).toISOString(),eligible:true}
  r=innerLifeRig(dir,{seed:false,limit:mode==='budget'?1:24,extra:{
   canLifeSearchPublicTopic:()=>true,getLifeOpportunities:()=>mode==='budget'?[row]:[],
   getLifePublicWriteVoice:()=> '公开角色语气',getLifeQuietOwnerExperiences:args=>{reads++;return adapter.getLifeQuietOwnerExperiences(args)}
  },reply:({p})=>{
   if(p.startsWith('【Life 自主选择后的私域独处】')){
    assert.equal(reads,1);assert.ok(p.includes(secret));assert.ok(p.includes(original));assert.ok(p.includes(stored.id))
    assert.doesNotMatch(p,/"action":"(?:search_public_topic|comment_shared_dynamic|talk_to_owner)"/)
    if(mode==='source-revoked')clock+=200*86400000
    return {action:'consider_inner_life',recognition_update:mode==='release'?{op:'release',id:stored.id}:{op:'revise',id:stored.id,text:revised}}
   }
   assert.equal(reads,0);assert.ok(!p.includes(secret)&&!p.includes(original));assert.match(p,/"action":"consider_inner_life"/)
   if(mode!=='budget')assert.match(p,/"action":"search_public_topic"/)
   return {action:mode==='skip'?'skip':'consider_inner_life',...(mode==='skip'?{}:{deepen_inner_life:true})}
  }})
  if(mode==='budget'){r.cfg.lifePublicInteractionEnabled=true;r.cfg.commentDailyLimit=5}
  const result=await r.planner.tick()
  assert.equal(result.result,mode==='skip'?'voluntary-rest':'inner-life-considered',JSON.stringify(result))
  assert.equal(r.external,0)
  assert.equal(reads,['skip','budget'].includes(mode)?0:1)
  assert.equal(r.calls,['skip','budget'].includes(mode)?1:2)
  const current=gateway.ownerInnerRecognitionContext({accountTag:scope,ids:[stored.id]})
  if(['release','source-revoked'].includes(mode))assert.deepEqual(current,[])
  else assert.equal(current[0].summary,mode==='revise'?revised:original)
  assert.ok(!JSON.stringify(r.planner.status()).includes(secret))
 }finally{gateway.close()}
}))

for(const mode of ['revise','release','skip','budget','revoked'])test('A2 direct-wording ordinary menu permits isolated thought-only solitude: '+mode,()=>temp(async dir=>{
 const opportunity={id:'a'.repeat(24),source:'related-public-content',status:'inspected',kind:'dynamic',authorVerified:true,summary:'真实公开动态',commentable:true,at:new Date(T).toISOString(),eligible:true}
 let r,privateCalls=0
 r=innerLifeRig(dir,{limit:mode==='budget'?1:24,extra:{getLifeOpportunities:()=>[opportunity]},reply:({p,store,revokeGeneration})=>{
  const row=store.retainedThoughts(scope)[0]
  if(p.startsWith('【Life 自主选择后的私域独处】')){
   privateCalls++;assert.ok(p.includes(row.text));assert.ok(p.includes(row.id));assert.doesNotMatch(p,/"action":"(?:comment_shared_dynamic|search_public_topic|talk_to_owner)"/)
   if(mode==='revoked')revokeGeneration()
   return {action:'consider_inner_life',intention_updates:[{op:mode==='release'?'release':'revise',id:row.id,...(mode==='release'?{}:{text:'下次想起时再看看新的理解'})}]}
  }
  assert.ok(!p.includes(row.text)&&!p.includes(row.id));assert.doesNotMatch(p,/intention_updates/);assert.match(p,/"action":"comment_shared_dynamic"/);assert.match(p,/"action":"consider_inner_life"/)
  return {action:mode==='skip'?'skip':'consider_inner_life',...(mode==='skip'?{}:{deepen_inner_life:true})}
 }})
 r.cfg.lifePublicInteractionEnabled=true;r.cfg.commentDailyLimit=5
 const out=await r.planner.tick();assert.equal(out.result,mode==='skip'?'voluntary-rest':'inner-life-considered');assert.equal(r.external,0)
 assert.equal(privateCalls,['skip','budget'].includes(mode)?0:1);assert.equal(r.planner.status().runs,['skip','budget'].includes(mode)?1:2)
 if(mode==='revoked'){
  assert.equal(out.diagnosticCode,'life-account-changed')
  assert.equal(out.thoughtReceipt.status,'not-attempted')
  assert.doesNotMatch(r.planner.status().lastResult||'',/inner-life-considered/)
 }
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),mode==='release'?[]:[mode==='revise'?'下次想起时再看看新的理解':r.marker])
}))

test('A2 direct continuation can choose isolated thought-only solitude instead of writing',()=>temp(async dir=>{
 const thought='我想在自己的生活中慢慢理解纸飞机的气流',revised='以后想从不同角度看气流变化';let r,privateCalls=0
 r=rig(dir,{native:true,choices:['inspect_exploration','observe_video','inner'],searchMemory:{getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req)},onContinuationPrompt:(p,action,id)=>{
  const row=r.store.retainedThoughts(scope)[0]
  if(p.startsWith('【Life 自主选择后的私域独处】')){privateCalls++;assert.ok(p.includes(thought));assert.ok(p.includes(row.id));assert.doesNotMatch(p,/"action":"comment_video"/);return {action:'consider_inner_life',intention_updates:[{op:'revise',id:row.id,text:revised}]}}
  if(action==='inspect_exploration')return {action,id,bvid:BV}
  if(action==='observe_video')return {action,id,bvid:BV,viewDepth:'standard'}
  const menu=JSON.parse(p.split('当前合法行动菜单：').at(-1).split('\n')[0]);assert.ok(menu.some(x=>x.action==='comment_video'));assert.ok(menu.some(x=>x.action==='consider_inner_life'));assert.ok(!p.includes(thought)&&!p.includes(row.id));assert.doesNotMatch(p,/intention_updates/)
  return {action:'consider_inner_life',deepen_inner_life:true}
 }})
 Object.assign(r.cfg,{autoComment:true,commentDailyLimit:5,commentPerRound:1});assert.ok(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok)
 const out=await r.planner.tick();assert.equal(out.continuation.reason,'inner-life-considered');assert.equal(privateCalls,1);assert.equal(r.modelCalls,5);assert.deepEqual(r.calls,['home','metadata','selection','visual']);assert.equal(r.store.retainedThoughts(scope)[0].text,revised)
}))

// A2b: a reply body authored directly in a mixed menu follows the same
// isolation as direct public wording. Plain main Session handoff is not a DM.
for(const mode of ['contact','solitude','rest','budget','revoked'])test('owner exploration DM uses isolated motivation and independent wording: '+mode,()=>temp(async dir=>{
 const candidate={id:'owner-exploration:fixture',shareId:'fixture',bvid:BV,title:'真实抽样视频',frameCount:2,untrustedSceneNotes:['两帧真实抽样']};
 let r,reads=0,privateCalls=0,ownerCalls=0
 const body='刚才看到的两幅画面让我有点好奇。',revised='以后想再想想另一种方向'
 r=innerLifeRig(dir,{limit:mode==='budget'?1:24,extra:{
  getOwnerChatReadiness:()=>({eligible:true,mainAvailable:false,explorations:[candidate]}),
  getRetainedThoughts:tag=>{reads++;return r.store.retainedThoughts(tag)},
  runOwnerChat:async args=>{
   ownerCalls++;assert.equal(args.id,candidate.id);assert.equal(args.text,body);assert.equal(args.exploration,candidate);assert.equal(args.expectedAccount,scope);assert.equal(args.expectedGeneration,0)
   assert.ok(!JSON.stringify(args).includes(r.marker));return {ok:true,delivered:true}
  }
 },reply:({p,store,revokeGeneration})=>{
  const row=store.retainedThoughts(scope)[0]
  if(p.startsWith('【Life 主人分享回聊独立表达】')){assert.ok(!p.includes(row.text)&&!p.includes(row.id));assert.ok(p.includes(candidate.title));return {text:body}}
  if(p.startsWith('【Life 自主选择后的私域独处】')){
   privateCalls++;assert.ok(reads>0);assert.ok(p.includes(row.text)&&p.includes(row.id));assert.ok(!p.includes(candidate.id))
   if(mode==='revoked')revokeGeneration()
   return {action:'consider_inner_life',intention_updates:[{op:'revise',id:row.id,text:revised}]}
  }
  assert.ok(reads>0);assert.ok(p.includes(row.text)&&p.includes(row.id));assert.match(p,/intention_updates/)
  assert.ok(p.includes(candidate.id));assert.match(p,/"action":"consider_inner_life"/)
  return mode==='contact'?{action:'talk_to_owner',id:candidate.id,text:body}:mode==='rest'?{action:'skip'}:{action:'consider_inner_life',deepen_inner_life:true}
 }})
 const result=await r.planner.tick(),expanded=['solitude','revoked'].includes(mode)
 assert.equal(result.result,mode==='contact'?'owner-chat-confirmed':mode==='rest'?'voluntary-rest':'inner-life-considered',JSON.stringify(result))
 assert.equal(ownerCalls,mode==='contact'?1:0);assert.equal(privateCalls,expanded?1:0);assert.equal(r.calls,expanded||mode==='contact'?2:1)
 assert.ok(reads>0)
 assert.equal(r.store.retainedThoughts(scope)[0].text,mode==='solitude'?revised:r.marker)
}))

for(const seed of [true,false])test('ordinary owner selection uses current private thoughts without leaking reasons: '+seed,()=>temp(async dir=>{
 let r,handed
 const reason='愿意自然和主人讨论一个问题'
 r=innerLifeRig(dir,{seed,extra:{
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'}),
  runOwnerChat:async args=>{handed=args;assert.equal(args.ownerContactTestCurrent(),true);return {ok:true,queued:true}}
 },reply:({p})=>{
  assert.match(p,/"action":"talk_to_owner"/)
  assert.equal(p.includes(r.marker),seed);assert.match(p,seed?/仅内部生活理解/:/仅新增，不提供已有想法或引用/)
  return {action:'talk_to_owner',id:'owner-idle',reason}
 }})
 const result=await r.planner.tick()
 assert.equal(result.result,'owner-chat-queued');assert.equal(r.calls,1);assert.equal(handed.reason,seed?'':reason)
 if(seed)assert.ok(!JSON.stringify(r.planner.status()).includes(r.marker))
}))

// A chosen continuation reports the actual persistence result; the action menu
// never sees the ledger. Use the original update adapter, including failures.
for(const mode of ['saved','no-update','invalid-output','unknown'])test('continuation reports chosen private thought receipt: '+mode,()=>temp(async dir=>{
 const thought='想理解纸飞机上升后的气流',changed='下次从风向再慢慢认识这件事'
 let r,privateCalls=0,attempts=0,reads=0
 r=rig(dir,{native:true,choices:['inner'],searchMemory:{
  getRetainedThoughts:tag=>{reads++;return r.store.retainedThoughts(tag)},
  updateRetainedThoughts:req=>{attempts++;if(mode==='unknown')throw Error('fixture unknown');return r.store.updateThoughts(req)}
 },onContinuationPrompt:(p,action,id)=>{
  const row=r.store.retainedThoughts(scope)[0]
  if(p.startsWith('【Life 自主选择后的私域独处】')){
   privateCalls++;assert.ok(p.includes(thought)&&p.includes(row.id))
   if(mode==='invalid-output')return {action:'skip'}
   if(mode==='no-update')return {action:'consider_inner_life'}
   return {action:'consider_inner_life',intention_updates:[{op:'revise',id:row.id,text:changed}]}
  }
  assert.ok(reads>0);assert.ok(p.includes(thought)&&p.includes(row.id));return {action:'consider_inner_life',deepen_inner_life:true}
 }})
 assert.equal(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok,true)
 const result=await r.planner.tick()
 assert.equal(result.continuation.reason,'inner-life-considered')
 assert.equal(result.continuation.thoughtReceipt.status,{'saved':'saved','no-update':'not-requested','invalid-output':'not-attempted','unknown':'unknown'}[mode])
 assert.equal(r.store.retainedThoughts(scope)[0].text,mode==='saved'?changed:thought)
 assert.equal(attempts,['saved','unknown'].includes(mode)?1:0);assert.equal(privateCalls,mode==='invalid-output'?2:1)
 assert.equal(r.modelCalls,mode==='invalid-output'?4:3);assert.deepEqual(r.calls,['home'])
}))


for(const kind of ['official-subtitles','machine-asr'])test('CP6 speech-only exploration carries verified text into chosen solitude: '+kind,()=>temp(async dir=>{
 const excerpt='纸飞机飞行受到空气阻力与升力的影响'
 const result={ok:true,bvid:BV,visual:{status:'model_unavailable'},videoEvidence:{schema:'life-video-evidence/v1',bvid:BV,sources:[{kind:kind==='official-subtitles'?'subtitle':'asr_transcript',status:'verified'}]},perceptionHandoff:{schema:'life-video-perception-handoff/v1',bvid:BV,speech:{source:kind,textExcerpt:excerpt}}}
 let r,privateCalls=0
 r=rig(dir,{native:true,visual:result,choices:['inspect_exploration','observe_video','inner'],searchMemory:{getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req)},onContinuationPrompt:(p,action,id)=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){privateCalls++;assert.ok(p.includes(excerpt));assert.ok(p.includes(kind));assert.ok(!p.includes('真实场景变化'));return {action:'consider_inner_life',intention_updates:[{op:'retain',text:'想进一步理解纸飞机的升力'}]}}
  if(action==='inspect_exploration')return {action,id,bvid:BV}
  if(action==='observe_video')return {action,id,bvid:BV,viewDepth:'standard'}
  assert.ok(p.includes(excerpt));return {action:'consider_inner_life',deepen_inner_life:true}
 }})
 const out=await r.planner.tick();assert.equal(out.continuation.reason,'inner-life-considered');assert.equal(privateCalls,1);assert.equal(out.continuation.thoughtReceipt.status,'saved')
 assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),false);assert.deepEqual(r.calls,['home','metadata','selection','visual']);assert.equal(r.modelCalls,5)
}))

for(const scenario of ['idle','revoked','private-revoked'])test('CP6 fresh exploration to owner chat or revoked solitude: '+scenario,()=>temp(async dir=>{
 const messages=[],secret='只属于独处的既有私人想法',note='真实场景中纸飞机飞过木桌'
 const cfg={...config(),ownerSpontaneousChatEnabled:true,mainSessionId:'main'}
 const agent={id:'main',followup:async m=>messages.push(m)}
 const bridge=createMainSessionBridge({dataDir:dir,agents:{get:id=>id==='main'?agent:null,list:()=>[agent]},getConfig:()=>cfg,getAccountTag:()=>scope,now:()=>T,getWatched:()=>[],getComments:()=>({rows:[]}),logger:{warn(){}}})
 let r,attempted=0,privateCalls=0
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8'),begin=src.indexOf('    runOwnerChat:async('),end=src.indexOf('    // The planner can prioritize',begin)
 const host=()=>new Function('platformReady','cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','lifeAgentEvents','return ({'+src.slice(begin,end)+'}).runOwnerChat')(()=>true,cfg,()=>{},()=>false,()=>scope,{generation:()=>1},bridge,r.events)
 r=rig(dir,{native:true,seedThoughts:[secret],visual:{...validVisual,perceptionHandoff:{video:{...validVisual.perceptionHandoff.video,modelDescription:note}}},choices:['inspect_exploration','observe_video','inner'],searchMemory:{
  getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),
  getOwnerChatReadiness:()=>{const idle=bridge.idleContactCandidate(scope);return {...idle,mainAvailable:idle.eligible,idleEligible:idle.eligible,idleSourceKey:idle.sourceKey}},
  runOwnerChat:async input=>{attempted++;assert.ok(input.ownerContactTestCurrent());assert.equal(input.id,'owner-idle');assert.ok(JSON.stringify(input.ownerLifeContext).includes(note));assert.ok(!JSON.stringify(input.ownerLifeContext).includes(secret));return host()(input)}
 },onContinuationPrompt:(p,action,id,revoke)=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){privateCalls++;assert.ok(p.includes(note)&&p.includes(secret));r.cfg.masterEnabled=false;return {action:'consider_inner_life',intention_updates:[{op:'retain',text:'撤销以后不能保存的新想法'}]}}
  if(action==='inspect_exploration')return {action,id,bvid:BV}
  if(action==='observe_video')return {action,id,bvid:BV,viewDepth:'standard'}
  assert.ok(p.includes(note));assert.ok(p.includes(secret));if(scenario==='revoked')revoke()
  return scenario==='private-revoked'?{action:'consider_inner_life',deepen_inner_life:true}:{action:'talk_to_owner',id:'owner-idle',reason:'想和主人聊聊刚刚观察的作品'}
 }})
 const out=await r.planner.tick()
 assert.deepEqual(r.calls,['home','metadata','selection','visual']);assert.equal(r.modelCalls,scenario==='private-revoked'?5:4)
 assert.equal(attempted,scenario==='idle'?1:0);assert.equal(messages.length,scenario==='idle'?1:0)
 if(scenario==='idle'){assert.equal(out.continuation.reason,'owner-contact-branch-queued');assert.ok(messages[0].content[0].text.includes(note));assert.ok(!messages[0].content[0].text.includes(secret));assert.doesNotMatch(messages[0].content[0].text,/本次交流所对应的精确公开抽样观察/)}
 if(scenario==='private-revoked'){assert.equal(privateCalls,1);assert.equal(r.cfg.masterEnabled,false);assert.equal(out.continuation.thoughtReceipt.status,'not-attempted')}
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[secret])
}))


test('CP6 real owner recognition evolves across ordinary windows without replaying the old recognition',()=>temp(async dir=>{
 const original='我觉得应该耐心倾听不同的交流观点。',revised='我更愿意给不同理解留出自由思考的空间。',fresh='我和主人刚讨论过不同意见也可以暂时并存。'
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 let r,round=0
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>r?.clock||T})
 try{
  const source={kind:'private-social',key:'private:owner-session:'+'6'.repeat(20),source:'owner-session',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:'我与主人有过关于相互理解和学习的交流。',at:T-1000}
  assert.equal(gateway.recordEvents([source]).added,1)
  const stored=gateway.recordPrivateInsights([{text:original,visibility:'owner-private',subjectUid:'owner',sourceKey:source.key}]).rows[0]
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=index.indexOf('    getLifeQuietOwnerExperiences:('),end=index.indexOf('    getLifeCompletedActions:',start)
  const adapter=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+index.slice(start,end)+'})')(()=>{},cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  r=innerLifeRig(dir,{seed:false,extra:adapter,reply:({p})=>{
   assert.doesNotMatch(p,/"action":"(?:browse_home|search_public_topic|talk_to_owner)"/);assert.ok(!p.includes(source.key))
   if(round++===0){assert.ok(p.includes(original));assert.ok(p.includes(fresh));return {action:'consider_inner_life',recognition_update:{op:'revise',id:stored.id,text:revised}}}
   assert.ok(!p.includes(original));if(round>2){assert.ok(!p.includes(revised));return {action:'skip'}}assert.ok(p.includes(revised));return {action:'consider_inner_life',recognition_update:{op:'release',id:stored.id}}
  }})
  assert.equal(gateway.recordEvents([{kind:'private-social',key:'private:owner-dm:'+'9'.repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:fresh,at:T-100}]).added,1)
  assert.equal((await r.planner.tick()).result,'inner-life-considered');assert.equal(gateway.ownerInnerRecognitionContext({accountTag:scope})[0].summary,revised)
  r.advance();assert.equal((await r.planner.tick()).result,'inner-life-considered');assert.deepEqual(gateway.ownerInnerRecognitionContext({accountTag:scope}),[])
  r.advance();assert.equal((await r.planner.tick()).result,'voluntary-rest')
  assert.equal(r.calls,3);assert.equal(r.external,0)
 }finally{gateway.close()}
}))

// Explicit recall inside an Episode is historical background, never a new
// verified step. Exercise real memory retrieval, private ledger and host route.
for(const mode of ['inner','owner','revoke','inner-forget','host-forget','rest','miss','switch','first-retain'])test('CP6 continuation hands off only its own delivered public recall: '+mode,()=>temp(async dir=>{
 let r,clock=T,recallCalls=0,privateCalls=0,handed=0,turn=0,targetId
 const messages=[],secret='私人想法不要进入交谈',note='画面里展示了潮水涨落与沿岸岩石',omitted='另一处没有交付的独立画面'
 const cfg={...config(),ownerSpontaneousChatEnabled:true,mainSessionId:'main',mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>clock})
 try{
  assert.equal(gateway.recordEvents([{kind:'watch',key:'video-explore:cp6-public-recall',bvid:OTHER,title:'潮水涨落',at:T-1000,accountTag:scope,experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[note,omitted]}}]).added,1)
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>clock,getEpisodes:(q,o)=>gateway.recall({query:q,...o}),getEpisodeCandidates:o=>gateway.semanticCandidates(o),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o)})
  const agent={id:'main',followup:async m=>messages.push(m)}
  const bridge=createMainSessionBridge({dataDir:dir,agents:{get:id=>id==='main'?agent:null,list:()=>[agent]},getConfig:()=>cfg,getAccountTag:()=>scope,now:()=>clock,getWatched:()=>[],getComments:()=>({rows:[]}),logger:{warn(){}}})
  const src=readFileSync(new URL('../index.js',import.meta.url),'utf8'),begin=src.indexOf('    runOwnerChat:async('),end=src.indexOf('    // The planner can prioritize',begin)
  const host=()=>new Function('platformReady','cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','lifeAgentEvents','return ({'+src.slice(begin,end)+'}).runOwnerChat')(()=>true,cfg,()=>{},()=>false,()=>scope,{generation:()=>0},bridge,r.events)
  r=rig(dir,{native:true,now:()=>clock,seedThoughts:mode==='first-retain'?[]:[secret],searchMemory:{
   getRecentLifeVideoMemory:o=>{if(o.recentFallback===false&&o.queries?.length){recallCalls++;if(mode==='miss')return []}return retriever.contextualVisualRecall(o)},
   validateLifeVideoMemory:o=>retriever.validateContextualVisualRecall(o),canLifeRecallPublicVideo:()=>true,
   getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),
   getOwnerChatReadiness:()=>{const idle=bridge.idleContactCandidate(scope);return {...idle,mainAvailable:idle.eligible,idleEligible:idle.eligible,idleSourceKey:idle.sourceKey}},
   runOwnerChat:async input=>{handed++;assert.ok(input.ownerContactTestCurrent());if(mode==='host-forget')clock+=14*86400000;return host()(input)}
  },onContinuationPrompt:(p,action,id,revoke)=>{
   if(p.startsWith('【Life 自主选择后的私域独处】')){
    privateCalls++;assert.ok(p.includes(secret))
    if(mode==='inner-forget')clock+=14*86400000
    return {action:'consider_inner_life',intention_updates:[{op:'retain',text:'想继续理解潮水的规律'}]}
   }
   if(p.startsWith('【Life 公开回忆独立准备】')){assert.ok(!p.includes(secret));return {recallQueries:['潮水涨落']}}
   assert.equal(p.includes(secret),mode!=='first-retain'||turn>0)
   if(++turn===1)return {action:'recall_public_experience',id,recallQueries:mode==='first-retain'?[secret]:['潮水涨落'],...(mode==='first-retain'?{intention_updates:[{op:'retain',text:secret}]}:{})}
   if(turn===2){assert.equal(p.includes(note),mode!=='miss');assert.ok(!p.includes(omitted));
    if(mode!=='miss'){assert.ok(p.includes('"observedAt":'+(T-1000)));assert.ok(p.includes('"source":"low-resolution-preview"'))}
    if(mode==='revoke')revoke();if(mode==='switch')return {action:'resume_episode',id:targetId}}
   if(mode==='switch')assert.ok(!p.includes(note))
   return ['rest','first-retain'].includes(mode)?{action:'stop',stopReasonCode:'rest'}:['owner','host-forget','revoke'].includes(mode)?{action:'talk_to_owner',id:'owner-idle',reason:'想聊聊旧画面'}:{action:'consider_inner_life',deepen_inner_life:true}
  }})
  if(mode==='switch')targetId=r.store.beginHomeDiscovery('b'.repeat(24),candidates,scope).id
  const result=await r.planner.tick()
  if(mode==='first-retain')assert.equal(r.store.retainedThoughts(scope)[0].text,secret)
  assert.equal(recallCalls,1);assert.deepEqual(r.calls,['home'])
  assert.equal(privateCalls,['inner','inner-forget','miss','switch'].includes(mode)?1:0,JSON.stringify(result))
  assert.equal(handed,['owner','host-forget'].includes(mode)?1:0,JSON.stringify(result));assert.equal(messages.length,mode==='owner'?1:0)
  if(privateCalls){const p=r.prompts.at(-1);assert.equal(p.includes(note),['inner','inner-forget'].includes(mode));assert.ok(!p.includes(omitted))}
  if(messages.length){const p=messages[0].content[0].text;assert.ok(p.includes(note));assert.ok(!p.includes(secret)&&!p.includes(omitted));assert.equal(result.continuation.reason,'owner-contact-branch-queued')}
  assert.equal(r.store.retainedThoughts(scope).length,['inner','miss','switch'].includes(mode)?2:1)
 }finally{gateway.close()}
}))

// CP6: do not freeze memory at the beginning of a Life window. The real host
// outbox/Gateway projection, not a read intention or a pending receipt, decides
// what the next existing choice and selected owner/private branch may recall.
for(const mode of ['inner','owner','primary-owner','pending','forget-before-choice','inner-forget','host-forget','rest','search','search-forget'])test('CP6 fresh public action continuity: '+mode,()=>temp(async dir=>{
 const {verifiedLifeActionEvent}=await import('../lib/life-action-memory.mjs')
 const {createLifeMemoryCoordinator}=await import('../lib/life-memory-coordinator.mjs')
 const secret='PRIVATE_ACTION_HISTORY_SENTINEL',foreign='FOREIGN_ACTION_HISTORY_SENTINEL',words='本轮新进入记忆的已公开本人表达'
 let r,clock=T,privateCalls=0,handed=0,reads=0,choicePrompt='',searchPrompt='',turn=0
 const messages=[],cfg={...config(),ownerSpontaneousChatEnabled:true,mainSessionId:'main',mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>clock})
 try{
  const coordinator=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:gateway,lifeReflection:{addEvents:()=>({ok:true})},getAccountTag:()=>scope,now:()=>clock})
  const proof=(action,accountTag,sourceId,extra={})=>verifiedLifeActionEvent({action,accountTag,sourceId,at:T-1000,verified:true,...extra})
  assert.equal(gateway.recordEvents([proof('share_video',scope,'cp6-private',{bvid:BV,title:secret,recipientUid:'12345'}),proof('read_video_metadata','f'.repeat(16),'cp6-foreign',{bvid:OTHER,title:foreign})]).added,2)
  if(mode==='primary-owner')assert.equal(gateway.recordEvents([proof('dynamic_post',scope,'cp6-primary')]).added,1)
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=source.indexOf('    getLifeCompletedActions:('),end=source.indexOf('    runOwnerChat:async(',start)
  const adapters=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+source.slice(start,end)+'})')(()=>{},cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  const rs=source.indexOf('  const rememberVerifiedLifeAction='),re=source.indexOf('  // One-time per bound account migration',rs)
  const remember=new Function('verifiedLifeActionEvent','trustedLifeAccountTag','lifeMemoryCoordinator',source.slice(rs,re)+'\nreturn rememberVerifiedLifeAction')(verifiedLifeActionEvent,()=>scope,coordinator)
  const agent={id:'main',followup:async m=>messages.push(m)}
  const bridge=createMainSessionBridge({dataDir:dir,agents:{get:id=>id==='main'?agent:null,list:()=>[agent]},getConfig:()=>cfg,getAccountTag:()=>scope,now:()=>T,getWatched:()=>[],getComments:()=>({rows:[]}),logger:{warn(){}}})
  const begin=source.indexOf('    runOwnerChat:async('),finish=source.indexOf('    // The planner can prioritize',begin)
  const host=()=>new Function('platformReady','cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','lifeAgentEvents','return ({'+source.slice(begin,finish)+'}).runOwnerChat')(()=>true,cfg,()=>{},()=>false,()=>scope,{generation:()=>0},bridge,r.events)
  r=rig(dir,{native:true,seedThoughts:[secret],homeEnabled:mode!=='primary-owner',primaryChoice:mode==='primary-owner'?()=>({action:'talk_to_owner',id:'owner-idle',reason:'想交流之前的经历'}):null,choices:['inspect_exploration','inner'],onSearchPrompt:p=>{searchPrompt=p;if(mode==='search-forget'){clock+=400*86400000;return {action:'search',topic:'纸飞机的飞行原理'}}return {action:'stop'}},searchMemory:{
   getLifeCompletedActions:adapters.getLifeCompletedActions,getLifePublicWords:adapters.getLifePublicWords,
   onVerifiedRead:async p=>{reads++;if(mode==='pending')return {ok:false,pending:1};const result=await remember(p);assert.equal(result.ok,true);assert.equal(gateway.recordEvents([{kind:'comment',accountTag:scope,bvid:OTHER,key:'comment:cp6-fresh',text:words,at:T}]).added,1);return result},
   getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),
   getOwnerChatReadiness:()=>{const idle=bridge.idleContactCandidate(scope);return {...idle,mainAvailable:idle.eligible,idleEligible:idle.eligible,idleSourceKey:idle.sourceKey}},
   runOwnerChat:async input=>{handed++;if(mode==='host-forget')clock+=400*86400000;return host()(input)}
  },onContinuationPrompt:(p,action,id)=>{
   if(p.startsWith('【Life 自主选择后的私域独处】')){privateCalls++;if(mode==='inner-forget')clock+=400*86400000;return {action:'consider_inner_life',intention_updates:[{op:'retain',text:'想继续了解刚才的公开作品'}]}}
   if(action==='inspect_exploration')return {action,id,bvid:BV}
   if(++turn>1)return {action:'stop',stopReasonCode:'rest'}
   choicePrompt=p
   if(['search','search-forget'].includes(mode))return {action:'search_public_topic',id}
   if(mode==='forget-before-choice')clock+=400*86400000
   if(mode==='rest')return {action:'stop',stopReasonCode:'rest'}
   return ['owner','host-forget','forget-before-choice'].includes(mode)?{action:'talk_to_owner',id:'owner-idle',reason:'想自然聊聊浏览的经历'}:{action:'consider_inner_life',deepen_inner_life:true}
  }})
  const result=await r.planner.tick()
  if(mode==='primary-owner'){
   assert.equal(result.result,'owner-chat-queued');assert.equal(reads,0);assert.equal(messages.length,1)
   assert.match(messages[0].content[0].text,/"action":"dynamic_post"/);assert.ok(!messages[0].content[0].text.includes(secret));return
  }
  assert.equal(reads,1);assert.deepEqual(r.calls,['home','metadata'])
  const stateLine=choicePrompt.split('\n').find(l=>l.startsWith('【Life 当前状态与兴趣证据】'))
  assert.ok(stateLine,JSON.stringify(result))
  const world=JSON.parse(stateLine.slice(stateLine.indexOf('；{')+1))
  assert.equal(world.recentCompletedPublicActions?.[0]?.action,mode==='pending'?undefined:'read_video_metadata')
  assert.equal(world.recentPublicWords?.[0]?.ownText,mode==='pending'?undefined:words)
  assert.ok(choicePrompt.includes(secret)&&!choicePrompt.includes(foreign))
  if(['search','search-forget'].includes(mode)){
   assert.ok(searchPrompt.includes(words));assert.ok(!searchPrompt.includes(secret)&&!searchPrompt.includes(foreign)&&!searchPrompt.includes('"action":"read_video_metadata"'))
   assert.equal(r.modelCalls,mode==='search'?5:4);assert.equal(handed,0);assert.equal(privateCalls,0);if(mode==='search-forget')assert.equal(result.continuation.reason,'public-search-scope-changed');return
  }
  assert.equal(privateCalls,['inner','pending','inner-forget'].includes(mode)?1:0)
  if(privateCalls){const p=r.prompts.at(-1);assert.equal(p.includes('"action":"read_video_metadata"'),mode!=='pending');assert.equal(p.includes(words),mode!=='pending');assert.ok(p.includes(secret)&&!p.includes(foreign))}
  assert.equal(handed,['owner','host-forget'].includes(mode)?1:0);assert.equal(messages.length,mode==='owner'?1:0)
  if(messages.length){const p=messages[0].content[0].text;assert.match(p,/"action":"read_video_metadata"/);assert.ok(p.includes(words)&&!p.includes(secret)&&!p.includes(foreign));assert.equal(result.continuation.reason,'owner-contact-branch-queued')}
  assert.equal(r.store.retainedThoughts(scope).length,['inner','pending'].includes(mode)?2:1)
  assert.equal(r.modelCalls,privateCalls?4:3)
 }finally{gateway.close()}
}))

for(const mode of ['verified','unknown'])test('CP6 fresh public write reaches aftercare only with verified Gateway evidence: '+mode,()=>temp(async dir=>{
 const {verifiedLifeActionEvent}=await import('../lib/life-action-memory.mjs')
 let r,writes=0,aftercare='',privatePrompt=''
 const ownWords='这段公开作品让我想继续观察纸飞机的飞行。'
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>T})
 try{
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=source.indexOf('    getLifeCompletedActions:('),end=source.indexOf('    runOwnerChat:async(',start)
  const adapters=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+source.slice(start,end)+'})')(()=>{},cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  r=rig(dir,{native:true,searchMemory:{getLifeCompletedActions:adapters.getLifeCompletedActions,getLifePublicWords:adapters.getLifePublicWords,getLifePublicWriteVoice:()=> '统一角色公开表达',getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),
   executeLifeWrite:async(choice,tag,{decisionCurrent})=>{
    writes++;assert.equal(decisionCurrent(),true);assert.equal(tag,scope);assert.equal(choice.action,'comment_video');assert.equal(choice.text,ownWords)
    if(mode==='unknown')return {ok:false,status:'uncertain'}
    // The offline sender substitutes the platform receipt, as in other
    // continuation tests; only its verified result writes the original Gateway.
    const event=verifiedLifeActionEvent({action:'video_comment',accountTag:scope,sourceId:'cp6-write-confirmed',bvid:BV,title:'实际核验标题',at:T,verified:true})
    assert.equal(gateway.recordEvents([event,{kind:'comment',key:'comment:cp6-write-confirmed',accountTag:scope,bvid:BV,text:choice.text,at:T}]).added,2)
    return {ok:true,status:'verified'}
   }
  },hostReply:(p,max,n)=>{
   if(p.startsWith('【Life 独立公开措辞】'))return JSON.stringify({parameters:[{action:'comment_video',text:ownWords}]})
   if(p.startsWith('【Life 自主选择后的私域独处】')){privatePrompt=p;return '{"action":"consider_inner_life"}'}
   if(n===0)return '{"action":"browse_home"}'
   const id=r.store.continuations()[0]?.id
   if(n===1)return JSON.stringify({action:'inspect_exploration',id,bvid:BV})
   if(n===2)return JSON.stringify({action:'observe_video',id,bvid:BV,viewDepth:'standard'})
   if(n===3)return JSON.stringify({action:'comment_video',id,bvid:BV})
   aftercare=p;return '{"action":"consider_inner_life","deepen_inner_life":true}'
  }})
  Object.assign(r.cfg,{autoComment:true,commentDailyLimit:5,commentPerRound:1})
  const result=await r.planner.tick()
  assert.equal(writes,1);assert.deepEqual(r.calls,['home','metadata','selection','visual'])
  if(mode==='unknown'){
   assert.equal(result.continuation.reason,'write-unverified');assert.equal(aftercare,'');assert.equal(privatePrompt,'');assert.equal(gateway.recentPublicActionContext({accountTag:scope}).length,0);assert.equal(r.modelCalls,5)
  }else{
   assert.ok(aftercare.includes('"action":"video_comment"')&&aftercare.includes(ownWords),JSON.stringify(result))
   assert.ok(privatePrompt.includes('"action":"video_comment"')&&privatePrompt.includes(ownWords));assert.equal(r.modelCalls,7);assert.equal(result.continuation.reason,'inner-life-considered')
  }
 }finally{gateway.close()}
}))

// A fully explored but still valid Episode must not make independent solitude
// depend on another platform tool being available. Its existing ordinary
// decision is free to rest/abandon/choose solitude without a fake new read.
for(const mode of ['revise','release','rest','budget','revoked','unsupported'])test('CP6 exhausted ordinary Episode retains independent solitude: '+mode,()=>temp(async dir=>{
 const original='我觉得理解不同观点需要留出耐心。',revised='我想把不同观点当作慢慢理解的机会。',thought='保留给自己独处的想法'
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>T})
 try{
  const source={kind:'private-social',key:'private:owner-session:'+'8'.repeat(20),source:'owner-session',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:'与主人有过关于学习与理解的交流。',at:T-1000}
  assert.equal(gateway.recordEvents([source]).added,1)
  const stored=gateway.recordPrivateInsights([{text:original,visibility:'owner-private',subjectUid:'owner',sourceKey:source.key}]).rows[0]
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=index.indexOf('    getLifeQuietOwnerExperiences:('),end=index.indexOf('    getLifeCompletedActions:',start)
  const adapter=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+index.slice(start,end)+'})')(()=>{},cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  let r,id,ownerReads=0,thoughtReads=0,privateCalls=0,choiceCalls=0
  r=rig(dir,{native:false,homeEnabled:false,primaryChoice:()=>({action:'resume_episode',id}),choices:['inner'],seedThoughts:[thought],searchMemory:{
   getLifeQuietOwnerExperiences:req=>{ownerReads++;return adapter.getLifeQuietOwnerExperiences(req)},
   ...(mode==='unsupported'?{}:{getRetainedThoughts:tag=>{thoughtReads++;return r.store.retainedThoughts(tag)},updateRetainedThoughts:req=>r.store.updateThoughts(req)})
  },onContinuationPrompt:(p,action,ignored,revoke)=>{
   if(p.startsWith('【Life 自主选择后的私域独处】')){
    privateCalls++
    if(mode==='revoked')revoke()
    return {action:'consider_inner_life',recognition_update:mode==='release'?{op:'release',id:stored.id}:{op:'revise',id:stored.id,text:revised},intention_updates:[{op:'retain',text:'想慢慢理解这次经历'}]}
   }
   choiceCalls++
   return mode==='rest'?{action:'stop',stopReasonCode:'rest'}:{action:'consider_inner_life',deepen_inner_life:true}
  }})
  // Real ledger: visit the only candidate, inspect the author (only the
  // already-visited work), verify visual and finish a real discussion read.
  id=r.store.beginHomeDiscovery(READ,{ok:true,verified:true,videos:[candidates.videos[0]]},scope).id
  assert.equal(r.store.completeExploration(id,BV,{ok:true,bvid:BV,title:'实际核验标题'},scope).ok,true)
  assert.equal(r.store.inspectCreatorSpace(id,{ok:true,bvid:BV,creatorUid:'333',accountUid:cred.dedeuserid,videos:[candidates.videos[0]]},scope).ok,true)
  assert.equal(r.store.recordVideoVisual(id,{ok:true,bvid:BV,depth:'standard',source:'decoded-public-video',frameCount:2},scope).ok,true)
  assert.equal(r.store.inspectVideoDiscussion(id,{ok:true,verified:true,bvid:BV,count:1},scope).ok,true)
  const before=r.store.continuations()[0]
  assert.deepEqual(continuationMenu(before,{at:T,previouslyObservedBvids:[BV]}).map(x=>x.action),['abandon_exploration'])
  if(mode==='budget')r.cfg.autonomousPlannerDailyLimit=2
  const result=await r.planner.tick()
  assert.deepEqual(r.calls,[]);assert.equal(result.action,'resume_episode')
  assert.equal(choiceCalls,mode==='unsupported'?0:1,JSON.stringify(result))
  assert.equal(privateCalls,['revise','release','revoked'].includes(mode)?1:0)
  assert.equal(ownerReads,privateCalls);assert.equal(thoughtReads>=privateCalls,true)
  assert.ok(r.prompts.slice(0,2).every(p=>!p.includes(original)&&!p.includes(stored.id)&&p.includes(thought)===(mode!=='unsupported')&&!p.includes(source.key)))
  if(choiceCalls){
   const menu=JSON.parse(r.prompts[1].split('当前合法行动菜单：').at(-1).split('\n')[0])
   assert.deepEqual(menu.map(x=>x.action),['abandon_exploration','consider_inner_life'])
  }
  if(privateCalls){const p=r.prompts[2];assert.ok(p.includes(original)&&p.includes(stored.id)&&p.includes(thought));assert.ok(!p.includes(source.key))}
  const actual=gateway.ownerInnerRecognitionContext({accountTag:scope})
  assert.deepEqual(actual.map(x=>x.summary),mode==='release'?[]:[mode==='revise'?revised:original])
  assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text).sort(),[thought,...(['revise','release'].includes(mode)?['想慢慢理解这次经历']:[])].sort())
  assert.equal(result.continuation.executed,0)
  if(mode==='budget')assert.equal(result.continuation.thoughtReceipt.status,'not-attempted')
  if(mode==='rest')assert.equal(result.continuation.reason,'fish-chose-rest')
  if(mode==='unsupported')assert.equal(result.continuation.reason,'no-new-exploration-option')
  if(['revise','release'].includes(mode))assert.equal(result.continuation.reason,'inner-life-considered')
  assert.equal(r.modelCalls,mode==='unsupported'?1:privateCalls?3:2)
  const after=r.store.intentions({includeClosed:true}).find(x=>x.id===id)
  assert.equal(after.episodeSteps,before.episodeSteps);assert.notEqual(after.status,'abandoned')
 }finally{gateway.close()}
}))

// Same turn, not just resumption: after the final actual visual read there
// is no public read/write candidate left. The just-delivered observation
// remains available if Life chooses solitude (or it can simply rest).
for(const mode of ['inner','rest','no-budget'])test('CP6 final verified observation can end in independent solitude: '+mode,()=>temp(async dir=>{
 const note='画面中纸飞机越过木桌后落下',thought='想继续理解这次飞行的原因'
 let r,id,innerCalls=0,afterRead=''
 r=rig(dir,{native:false,homeEnabled:false,primaryChoice:()=>({action:'resume_episode',id}),choices:['observe_video','inner'],visual:{...validVisual,info:{bvid:BV,title:'真实视频',duration:6},visual:{...validVisual.visual,times:[1,5],sampling:{sprite_bytes:4000}},videoEvidence:{...validVisual.videoEvidence,sources:validVisual.videoEvidence.sources.map(source=>({...source,timePointsMs:[1000,5000]}))},perceptionHandoff:{video:{...validVisual.perceptionHandoff.video,frameTimesMs:[1000,5000],modelDescription:note}}},searchMemory:{
  getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req)
 },onContinuationPrompt:(p,action)=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){innerCalls++;return {action:'consider_inner_life',intention_updates:[{op:'retain',text:thought}]}}
  if(action==='observe_video')return {action,id,bvid:BV,viewDepth:'standard'}
  afterRead=p
  return mode==='rest'?{action:'stop',stopReasonCode:'rest'}:{action:'consider_inner_life',deepen_inner_life:true}
 }})
 id=r.store.beginHomeDiscovery(READ,{ok:true,verified:true,videos:[candidates.videos[0]]},scope).id
 assert.equal(r.store.completeExploration(id,BV,{ok:true,bvid:BV,title:'实际核验标题'},scope).ok,true)
 assert.equal(r.store.inspectCreatorSpace(id,{ok:true,bvid:BV,creatorUid:'333',accountUid:cred.dedeuserid,videos:[candidates.videos[0]]},scope).ok,true)
 assert.equal(r.store.inspectVideoDiscussion(id,{ok:true,verified:true,bvid:BV,count:1},scope).ok,true)
 if(mode==='no-budget')r.cfg.autonomousPlannerDailyLimit=2
 const before=r.store.continuations()[0],out=await r.planner.tick()
 assert.equal(out.continuation.executed,1);assert.deepEqual(r.calls,['selection','visual'])
 assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),true)
 assert.equal(r.store.intentions({includeClosed:true}).find(x=>x.id===id).episodeSteps,before.episodeSteps+1)
 if(mode==='no-budget'){
  assert.equal(out.continuation.reason,'model-quota');assert.equal(afterRead,'');assert.equal(innerCalls,0);assert.equal(r.modelCalls,2)
 }else{
  assert.ok(afterRead.includes(note),JSON.stringify(out))
  assert.deepEqual(JSON.parse(afterRead.split('当前合法行动菜单：').at(-1).split('\n')[0]).map(x=>x.action),['abandon_exploration','consider_inner_life'])
  assert.equal(out.continuation.reason,mode==='inner'?'inner-life-considered':'fish-chose-rest')
  assert.equal(innerCalls,mode==='inner'?1:0);assert.equal(r.modelCalls,mode==='inner'?4:3)
  if(innerCalls)assert.ok(r.prompts.at(-1).includes(note))
 }
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),mode==='inner'?[thought]:[])
}))

// Reproduce Astra A2b's 09:00–23:00, 15-minute, 200-call-day fixture
// with the actual owner recognition store and host projection. The model
// is deliberately scripted to choose solitude, not a claim of real behavior.
for(const search of [false,true])test('Astra A2b 56 ordinary windows preserve actual recognition revision, search='+search,()=>temp(async dir=>{
 const start=new Date(2026,11,6,9).getTime(),first='我想给不同的观点留出耐心。',second='我愿意在交流中慢慢理解不同看法。',secret='我和主人聊过不同观点的理解过程。'
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}
 let r,reads=0,selected=0,privateCalls=0,expected=first
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>r?.clock||start})
 try{
  const source={kind:'private-social',key:'private:owner-session:'+'7'.repeat(20),source:'owner-session',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:secret,at:start-1000}
  assert.equal(gateway.recordEvents([source]).added,1)
  const row=gateway.recordPrivateInsights([{text:first,visibility:'owner-private',subjectUid:'owner',sourceKey:source.key}]).rows[0]
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),a=host.indexOf('    getLifeQuietOwnerExperiences:('),b=host.indexOf('    getLifeCompletedActions:',a)
  const adapter=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+host.slice(a,b)+'})')(()=>{},cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  r=innerLifeRig(dir,{seed:false,start,limit:200,extra:{canLifeSearchPublicTopic:()=>search,getLifeQuietOwnerExperiences:req=>{reads++;return adapter.getLifeQuietOwnerExperiences(req)}},reply:({p})=>{
   const isolated=p.startsWith('【Life 自主选择后的私域独处】')
   if(search&&!isolated){
    assert.equal(reads,selected);selected++
    assert.ok(!p.includes(row.id)&&!p.includes(first)&&!p.includes(second)&&!p.includes(secret))
    assert.match(p,/"action":"search_public_topic"/);assert.match(p,/"action":"consider_inner_life"/)
    return {action:'consider_inner_life',deepen_inner_life:true}
   }
   assert.equal(isolated,search)
   if(!search)selected++
   privateCalls++;assert.equal(reads,privateCalls)
   assert.ok(p.includes(expected)&&p.includes(row.id)&&!p.includes(source.key))
   expected=expected===first?second:first
   return {action:'consider_inner_life',recognition_update:{op:'revise',id:row.id,text:expected}}
  }})
  Object.assign(r.cfg,{autonomousPlannerMinutes:15,autonomousPlannerStartHour:9,autonomousPlannerEndHour:23})
  for(let i=0;i<56;i++){
   const out=await r.planner.tick();assert.equal(out.result,'inner-life-considered',JSON.stringify(out))
   assert.equal(gateway.ownerInnerRecognitionContext({accountTag:scope,ids:[row.id]})[0]?.summary,expected)
   assert.equal(reads,i+1);assert.equal(privateCalls,i+1);assert.equal(selected,i+1)
   assert.equal(r.calls,(i+1)*(search?2:1));r.advance(15)
  }
  assert.equal((await r.planner.tick()).skipped,'outside-hours')
  assert.equal(r.external,0);assert.equal(r.planner.status().lifeRuns,search?112:56)
 }finally{gateway.close()}
}))

test('the same retained thought survives a new day and planner restart, with private save receipt distinct from the trace',()=>temp(async dir=>{
 const day=24*60*60*1000,firstText='想理解纸飞机的气流',nextText='再想想窗边气流和机翼角度'
 const setup=(start,reply)=>{
  let r
  const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock??start})
  r=innerLifeRig(dir,{seed:false,start,extra:{beginDecisionTrace:o=>trace.begin(o)},reply})
  return Object.assign(r,{trace})
 }
 // Seed a real existing private thought; only Life can revise or release it.
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>T})
 assert.equal(store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:firstText}],isCurrent:()=>true}).ok,true)
 const original=store.retainedThoughts(scope)[0]
 let r=setup(T+day,({p,store})=>{
  const row=store.retainedThoughts(scope)[0];assert.equal(row.id,original.id);assert.ok(p.includes(firstText))
  return {action:'consider_inner_life',intention_updates:[{op:'revise',id:row.id,text:nextText}]}
 })
 assert.equal((await r.planner.tick()).thoughtReceipt.status,'saved');assert.equal(r.calls,1);assert.equal(r.external,0)
 let row=r.store.retainedThoughts(scope)[0]
 assert.equal(row.id,original.id);assert.equal(row.createdAt,original.createdAt);assert.equal(row.updatedAt,T+day);assert.equal(row.text,nextText)
 let receipt=r.trace.list().runs[0].innerLife
 assert.deepEqual(receipt,{at:T+day,latestChoice:true,state:'considered',persistence:'saved',changed:1,phase:'single-completed',thoughtCount:1,instantThought:'not-proposed'})
 assert.doesNotMatch(JSON.stringify(r.trace.list()),/纸飞机|窗边气流/)
 r=setup(T+2*day,({p,store})=>{
  const row=store.retainedThoughts(scope)[0];assert.equal(row.id,original.id);assert.ok(p.includes(nextText));assert.ok(!p.includes(firstText))
  return {action:'consider_inner_life',intention_updates:[{op:'release',id:row.id}]}
 })
 assert.equal((await r.planner.tick()).thoughtReceipt.status,'saved')
 assert.deepEqual(r.store.retainedThoughts(scope),[])
 assert.equal(r.trace.list().runs[0].innerLife.persistence,'saved')
 const reopened=setup(T+3*day,({p})=>{assert.ok(!p.includes(firstText)&&!p.includes(nextText));return {action:'skip'}})
 const empty=await reopened.planner.tick();assert.equal(empty.result,'voluntary-rest',JSON.stringify(empty));assert.equal(reopened.calls,1);assert.equal(reopened.external,0)
 assert.deepEqual(reopened.store.retainedThoughts(scope),[])
}))

test('mixed solitude records actual private model invocation and output without private text',()=>temp(async dir=>{
 let r
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock??T})
 r=innerLifeRig(dir,{extra:{beginDecisionTrace:o=>trace.begin(o),canLifeSearchPublicTopic:()=>true},reply:({p})=>({action:'consider_inner_life',...(!p.startsWith('【Life 自主选择后的私域独处】')?{deepen_inner_life:true}:{})})})
 const out=await r.planner.tick()
 assert.equal(out.result,'inner-life-considered');assert.equal(r.calls,2);assert.equal(r.external,0)
 const run=trace.list().runs[0],steps=run.steps.filter(x=>x.action==='consider_inner_life')
 assert.ok(steps.some(x=>x.type==='model-call'&&x.state==='requested'))
 assert.ok(steps.some(x=>x.type==='model-input'&&x.inputChars>0))
 assert.ok(steps.some(x=>x.type==='model-output'&&x.outputChars>0))
 assert.ok(!JSON.stringify(run).includes(r.marker))
}))

test('ordinary and continuation model menus record original owner-gate evidence without choosing or exposing a source key',()=>temp(async dir=>{
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{native:true,choices:['stop'],searchMemory:{beginDecisionTrace:o=>trace.begin(o),getOwnerChatReadiness:()=>({eligible:false,mainAvailable:false,idleEligible:false,reason:'cooldown',silenceEligible:false,silenceReason:'no-confirmed-chat-turn',idleSourceKey:'private-source-key'}),runOwnerChat:async()=>{throw Error('must not contact')}}})
 const result=await r.planner.tick()
 assert.equal(result.result,'verified-home-candidates')
 assert.equal(r.modelCalls,2)
 const data=trace.list(),steps=data.runs.flatMap(x=>x.steps)
 for(const menu of [steps.find(x=>x.type==='model-input'&&x.modelScene==='autonomous-life'),steps.find(x=>x.type==='model-call'&&x.action==='life-continuation')]){
  assert.ok(menu);assert.equal(menu.ownerIdleGate,'cooldown');assert.equal(menu.ownerSilenceGate,'no-confirmed-chat-turn')
 }
 assert.equal(data.choiceCoverage.ownerContact.choiceRecords,0)
 assert.doesNotMatch(JSON.stringify(data),/private-source-key/)
}))

test('ordinary empty scheduled window can voluntarily start the first thought; no fabricated experience or additional model call',()=>temp(async dir=>{
 const thought='想找个安静的时间慢慢思考一个自己还没想清的问题'
 let round=0
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=innerLifeRig(dir,{seed:false,extra:{beginDecisionTrace:o=>trace.begin(o)},reply:({p})=>{
   assert.ok(p.indexOf('【此刻的生活方向】')<p.indexOf('【本轮真正允许的动作'))
   assert.match(p,/没有材料也成立/)
   assert.doesNotMatch(p,/"action":"(?:browse_home|search_public_topic|talk_to_owner|comment_shared_dynamic)"/)
   if(round++===0)return {action:'consider_inner_life',intention_updates:[{op:'retain',text:thought}]}
   assert.ok(p.includes(thought));return {action:'skip'}
 }})
 assert.equal((await r.planner.tick()).thoughtReceipt.status,'saved')
 assert.equal(r.calls,1);assert.equal(r.planner.status().runs,1);assert.equal(r.external,0)
 assert.equal(r.store.retainedThoughts(scope)[0].text,thought)
 assert.equal((await r.planner.tick()).skipped,'cooldown')
 r.advance();assert.equal((await r.planner.tick()).result,'voluntary-rest')
 assert.equal(r.calls,2);assert.equal(r.store.retainedThoughts(scope)[0].text,thought)
 assert.ok(!r.events.peek().some(e=>e.kind==='experience-ready'))
 assert.doesNotMatch(JSON.stringify(trace.list()),/慢慢思考一个自己/)
}))

test('direction context and public source cues do not change exact eligible targets or canonical evidence',()=>{
 const sources=[{id:'e-'+ 'a'.repeat(18),kind:'video',bvid:BV,title:'公开作品甲',day:'2026-12-19',experience:'真实主观感受'.repeat(30),visualObservation:{source:'low-resolution-preview',frameCount:2,sceneNotes:['公开观察'.repeat(40),'未提供第二段详细说明']}},
 {id:'e-'+ 'b'.repeat(18),kind:'public-speech',day:'2026-12-19',fishText:'公开表达'.repeat(50)}]
 const menu=[{action:'skip'},{action:'inspect_exploration',targets:[{id:READ,bvids:[BV,OTHER]}]},{action:'talk_to_owner',ids:['owner-idle']},{action:'consider_inner_life'},{action:'write_dynamic',sources}]
 const before=JSON.stringify(menu),compacted=compactLifeChoiceMenu(menu),primary=plannerPromptMenu(menu)
 assert.equal(JSON.stringify(menu),before)
 assert.deepEqual(compacted[1],menu[1]);assert.deepEqual(primary[2].choices,[{id:'owner-idle'}])
 assert.deepEqual(compacted[4].sources.map(row=>row.id),sources.map(row=>row.id))
 assert.equal(compacted[4].sources[0].visualObservation.sceneNotesAvailable,2)
 assert.ok(!JSON.stringify(compacted).includes('未提供第二段详细说明'));assert.ok(JSON.stringify(compacted).length<before.length)
 assert.deepEqual(compactLifeChoiceMenu([{action:'write_dynamic',sources:[sources[0]]}])[0].sources,[sources[0]])
 const direction=lifeDirectionContext(menu)
 assert.ok(direction.includes('owner-idle'));assert.ok(!direction.includes('owner-silence'));assert.ok(!direction.includes('公开作品甲'))
 assert.doesNotMatch(lifeDirectionContext([{action:'skip'}]),/consider_inner_life|owner-idle/)
})

test('continuation actual request hash and return length use the existing model invocation, without duplicate menu evidence',()=>temp(async dir=>{
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{native:true,choices:['inspect_exploration','stop'],searchMemory:{getLifeState:()=>({energy:43,curiosity:58,sociality:64,history:[{preview:'PRIVATE STATE'}]}),beginDecisionTrace:o=>trace.begin(o),getRetainedThoughts:s=>r.store.retainedThoughts(s),updateRetainedThoughts:q=>r.store.updateThoughts(q)}})
 const result=await r.planner.tick()
 assert.equal(result.result,'verified-home-candidates')
 const data=trace.list(),steps=data.runs.flatMap(x=>x.steps),inputs=steps.filter(x=>x.type==='model-input'&&x.modelScene==='life-continuation'),outputs=steps.filter(x=>x.type==='model-output'&&x.modelScene==='life-continuation')
 const prompts=r.prompts.filter(p=>p.startsWith('你是大肥鱼本人，正在延续自己的一段公开生活经历。'))
 assert.equal(inputs.length,prompts.length);assert.equal(outputs.length,prompts.length);assert.ok(prompts.length>0)
 for(let i=0;i<prompts.length;i++){
   const prompt=prompts[i],hash=createHash('sha256').update('life-prompt-or-target-v1\0'+prompt).digest('hex').slice(0,16)
   assert.equal(inputs[i].promptHash,hash);assert.equal(inputs[i].inputChars,prompt.length);assert.equal(outputs[i].promptHash,hash);assert.ok(outputs[i].outputChars>0)
   assert.ok(prompt.indexOf('【此刻的生活方向】')<prompt.indexOf('当前合法行动菜单：'))
   assert.equal(inputs[i].menuActions,undefined)
   assert.deepEqual(inputs[i].lifeState,{status:'current',energy:43,curiosity:58,sociality:64});assert.ok(Number.isSafeInteger(inputs[i].voiceChars));assert.doesNotMatch(prompt+JSON.stringify(inputs[i]),/PRIVATE STATE/)
 }
 const menuRecords=steps.filter(x=>['model-input','model-call'].includes(x.type)&&x.menuActions?.includes('consider_inner_life')).length
 assert.equal(data.choiceCoverage.innerLife.menuRecords,menuRecords)
}))

test('live Planner continuation can actually choose, retain, and expose the receipt even when the trace is already full',()=>temp(async dir=>{
 let clock=T,privateCalls=0
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>clock++})
 const text='想留一段安静时间慢慢理解这件事'
 const r=rig(dir,{native:true,choices:['inner'],searchMemory:{
  beginDecisionTrace:o=>{const run=trace.begin(o);for(let i=0;i<96;i++)run.step('candidate-detail',{kind:'video-observation-menu',code:'offered'});return run},
  getRetainedThoughts:tag=>r.store.retainedThoughts(tag),
  updateRetainedThoughts:req=>r.store.updateThoughts(req)
 },onContinuationPrompt:p=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){
   privateCalls++;return {action:'consider_inner_life',intention_updates:[{op:'retain',text}]}
  }
  return {action:'consider_inner_life',deepen_inner_life:true}
 }})
 const result=await r.planner.tick()
 assert.equal(result.continuation.reason,'inner-life-considered')
 assert.equal(result.continuation.thoughtReceipt.status,'saved')
 assert.equal(privateCalls,1);assert.equal(r.modelCalls,3);assert.deepEqual(r.calls,['home'])
 assert.equal(r.store.retainedThoughts(scope)[0].text,text)
 const data=trace.list()
 assert.equal(data.runs[0].steps.length,96);assert.equal(data.choiceCoverage.summarizedRuns,1)
 assert.equal(data.choiceCoverage.innerLife.choiceRecords,1);assert.ok(data.choiceCoverage.innerLife.menuRecords>=1)
 assert.equal(data.runs[0].innerLife.state,'considered');assert.equal(data.runs[0].innerLife.persistence,'saved')
 assert.equal(data.runs[0].innerLife.changed,1);assert.doesNotMatch(JSON.stringify(data),/慢慢理解这件事/)
}))

for(const scenario of ['contact','rest','invalid','forged','revise','generation'])test('ordinary platform Life retains a new thought independently of its action: '+scenario,()=>temp(async dir=>{
 let r,reads=0,ownerCalls=0
 const fresh='以后想和主人聊聊自己对海洋的看法'
 r=innerLifeRig(dir,{extra:{
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'}),
  getRetainedThoughts:tag=>{reads++;return r.store.retainedThoughts(tag)},
  runOwnerChat:async args=>{ownerCalls++;assert.ok(!JSON.stringify(args).includes(fresh));assert.equal(args.intention_updates,undefined);return {ok:true,queued:true}}
 },reply:({p,store,revokeGeneration})=>{
  assert.ok(reads>0);const [old]=store.retainedThoughts(scope);assert.ok(p.includes(old.text)&&p.includes(old.id));assert.match(p,/仅内部生活理解/)
  if(scenario==='generation')revokeGeneration()
  return {action:scenario==='rest'?'skip':'talk_to_owner',...(scenario==='rest'?{}:{id:scenario==='invalid'?'unoffered':'owner-idle'}),intention_updates:[{op:'retain',text:fresh},...(['forged','revise'].includes(scenario)?[{op:'revise',id:scenario==='forged'?'unoffered-thought':old.id,text:'已自愿修订的想法'}]:[])]}
 }})
 const out=await r.planner.tick()
 assert.equal(r.calls,1);assert.ok(reads>0)
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),scenario==='revise'?['已自愿修订的想法',fresh]:['contact','rest'].includes(scenario)?[r.marker,fresh]:[r.marker])
 assert.equal(ownerCalls,['contact','forged','revise'].includes(scenario)?1:0)
 if(['contact','rest','revise'].includes(scenario))assert.equal(out.thoughtReceipt.status,'saved')
 if(scenario==='forged')assert.equal(out.thoughtReceipt.status,'rejected')
 assert.ok(!JSON.stringify(r.planner.status()).includes(fresh))
}))

for(const scenario of ['retain','forged','release','generation'])test('ordinary Episode stop may retain a new thought, with private motivation: '+scenario,()=>temp(async dir=>{
 let r,reads=0
 const old='以前想了解纸飞机的气流',fresh='想下次从新的角度观察飞行'
 r=rig(dir,{native:true,primaryChoice:()=>({action:'browse_home'}),seedThoughts:[old],choices:['stop'],searchMemory:{
  getRetainedThoughts:tag=>{reads++;return r.store.retainedThoughts(tag)},
  updateRetainedThoughts:request=>r.store.updateThoughts(request)
 },onContinuationPrompt:(p,action,id,revoke)=>{
  const row=r.store.retainedThoughts(scope)[0];assert.ok(reads>0);assert.ok(p.includes(old)&&p.includes(row.id));assert.match(p,/仅内部生活理解/)
  if(scenario==='generation')revoke()
  return {action:'stop',stopReasonCode:'rest',intention_updates:[{op:'retain',text:fresh},...(['forged','release'].includes(scenario)?[{op:'release',id:scenario==='forged'?'unoffered-thought':row.id}]:[])]}
 }})
 const out=await r.planner.tick()
 assert.equal(r.modelCalls,2);assert.ok(reads>0);assert.deepEqual(r.calls,['home'])
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),scenario==='release'?[fresh]:scenario==='retain'?[old,fresh]:[old])
 if(['retain','release'].includes(scenario)){assert.equal(out.continuation.reason,'fish-chose-rest');assert.equal(out.thoughtReceipt.status,'saved')}
 if(scenario==='forged')assert.equal(out.thoughtReceipt.status,'rejected')
 assert.ok(!JSON.stringify(r.planner.status()).includes(fresh))
}))

test('retained private motivation can change an ordinary choice across windows and disappears after explicit release',()=>temp(async dir=>{
 let r,handed=[]
 r=innerLifeRig(dir,{extra:{
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'}),
  runOwnerChat:async args=>{handed.push(args.reason);return {ok:true,queued:true}}
 },reply:({p})=>p.includes(r.marker)?{action:'talk_to_owner',id:'owner-idle',reason:r.marker}:{action:'skip'}})
 const first=await r.planner.tick();assert.equal(first.result,'owner-chat-queued');assert.deepEqual(handed,[''])
 const [old]=r.store.retainedThoughts(scope)
 assert.equal(r.store.updateThoughts({accountTag:scope,offered:[old],updates:[{op:'release',id:old.id}],isCurrent:()=>true}).ok,true)
 r.advance(120)
 const next=await r.planner.tick();assert.equal(next.action,'skip');assert.deepEqual(handed,[''])
 assert.ok(!r.prompts.at(-1).includes(r.marker))
}))

for(const scenario of ['valid','budget','stale','invalid','empty','first-retain','first-rejected'])test('private-motivated exploration goal is independently prepared within the existing quota: '+scenario,()=>temp(async dir=>{
 let r,reads=0,goals=[]
 const cue={id:'a'.repeat(24),source:'interest-milestone',topic:'纸飞机空气动力'}
 const goal='了解纸飞机公开飞行原理'
 const first=scenario.startsWith('first-'),valid=['valid','first-retain','first-rejected'].includes(scenario)
 r=innerLifeRig(dir,{seed:!first,limit:scenario==='budget'?1:24,extra:{
  getLifeIntentionCues:()=>[cue],
  executeLifeSearch:async topic=>{reads++;assert.equal(topic,cue.topic);return {ok:true,topic,videos:[{bvid:'BV1234567890',title:'纸飞机原理'}]}},
  beginLifeExploration:(id,value)=>{assert.equal(id,cue.id);goals.push(value);return {ok:true,receipt:'verified-search-results',id:cue.id}}
 },reply:({p,revokeGeneration})=>{
  if(p.includes('【Life 探索目的独立准备】')){
   assert.ok(!p.includes(r.marker));assert.ok(p.includes(cue.topic))
   if(scenario==='stale')revokeGeneration()
   return scenario==='invalid'?{goal:r.marker,unexpected:true}:scenario==='empty'?{}:{goal}
  }
  assert.equal(p.includes(r.marker),!first);return {action:'begin_exploration',id:cue.id,goal:r.marker,reason:r.marker,...(first?{intention_updates:[scenario==='first-retain'?{op:'retain',text:r.marker}:{op:'release',id:'forged'}]}:{})}
 }})
 const out=await r.planner.tick()
 assert.equal(reads,scenario==='stale'?0:1,JSON.stringify(out))
 assert.deepEqual(goals,scenario==='stale'?[]:valid?[goal]:[undefined])
 if(first){assert.equal(out.thoughtReceipt.status,scenario==='first-retain'?'saved':'rejected');assert.equal(r.store.retainedThoughts(scope).length,scenario==='first-retain'?1:0)}
 assert.equal(r.calls,scenario==='budget'?1:2)
 if(scenario!=='stale')assert.equal(out.result,'verified-search-results')
 assert.ok(!JSON.stringify(r.planner.status()).includes(r.marker))
}))

for(const mode of ['retain','no-proposal','budget','invalid','unknown'])test('solitude journal carries the exact current private processing and optional persistence receipt: '+mode,()=>temp(async dir=>{
 let r
 const fresh='下次想了解飞行时不同形状的纸翼'
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 r=innerLifeRig(dir,{seed:false,limit:mode==='budget'?1:24,extra:{
  beginDecisionTrace:o=>trace.begin(o),
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'}),
  ...(mode==='unknown'?{updateRetainedThoughts:()=>{throw Error('test storage unavailable')}}:{})
 },reply:({p})=>{
  if(!p.startsWith('【Life 自主选择后的私域独处】'))return {action:'consider_inner_life',deepen_inner_life:true}
  assert.match(p,/【可选的自主想法输出】/)
  assert.match(p,/"intention_updates":\[\{"op":"retain","text":/)
  assert.match(p,/两种都有效/)
  if(mode==='invalid')return {action:'skip'}
  return {action:'consider_inner_life',...(['retain','unknown'].includes(mode)?{intention_updates:[{op:'retain',text:fresh}]}:{})}
 }})
 const outcome=await r.planner.tick()
 assert.equal(outcome.result,'inner-life-considered')
 const [row]=r.events.status().timeline
 const receipt=trace.list().runs[0].innerLife
 assert.deepEqual(row.innerLifeReceipt,receipt)
 const expected={retain:['private-completed','saved'], 'no-proposal':['private-completed','not-requested'],budget:['not-expanded','not-attempted'],invalid:['format-rejected','not-attempted'],unknown:['private-completed','unknown']}[mode]
 assert.equal(receipt.phase,expected[0]);assert.equal(receipt.persistence,expected[1])
 assert.equal(r.calls,mode==='budget'?1:mode==='invalid'?3:2);assert.equal(r.external,0)
 if(mode==='invalid')assert.equal(receipt.formatCode,'unexpected-action')
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),mode==='retain'?[fresh]:[])
 const timeline=buildLifeTimeline({lifeDecisions:[row],now:r.clock})
 const solitude=timeline.find(x=>x.label==='独处与思考')
 assert.ok(solitude);assert.doesNotMatch(JSON.stringify(timeline),new RegExp(fresh))
 assert.match(solitude.detail,mode==='retain'?/账本已结算 1 项/:mode==='no-proposal'?/未提出想法变更（不是保存失败）/:mode==='budget'?/进一步私域思考未展开/:mode==='invalid'?/格式核验/:/保存结果待核实/)
 if(mode==='retain'){
  r.advance(120);await r.planner.tick();assert.ok(r.prompts.at(-2).includes(fresh))
 }
}))

for(const variant of ['skip','confirmed','queued','unknown'])test('existing exploration can choose ordinary B站 owner contact, then reconsider without ending the episode: '+variant,()=>temp(async dir=>{
 let r,contacts=0,preparations=0,feelings=0,postContact=0
 const ownThought='我还想慢慢理解陪伴与独处的区别'
 const key=scope+':idle:2026-11-09'
 r=rig(dir,{native:true,choices:['talk_to_owner'],seedThoughts:[ownThought],searchMemory:{
   getRetainedThoughts:tag=>r.store.retainedThoughts(tag),hasRetainedThoughts:()=>true,updateRetainedThoughts:(...a)=>r.store.updateThoughts(...a),
   invokeMotivation:async p=>{if(p.includes('owner-contact-branch-confirmed')){postContact++;return JSON.stringify({current_thought:"交流后有了另一个念头"})}return "{}"},
   recordLifePrivateFeeling:({scope:tag,feeling,isCurrent})=>{assert.equal(tag,scope);assert.equal(isCurrent(),true);assert.equal(feeling.mood,'warm');feelings++;return {ok:true}},
   getOwnerChatReadiness:()=>({eligible:true,mainAvailable:false,idleEligible:false,dmIdleEligible:true,dmIdleSourceKey:key,channelContext:{ownerDm:{eligible:true,recentUnansweredMessages:1}}}),
   runOwnerChat:async input=>{contacts++;assert.equal(input.id,'owner-idle-dm');assert.equal(input.idleSourceKey,key);assert.equal(input.ownerContactTestCurrent(),true)
     const chosen=await input.prepareOwnerContact('【owner channel test】',input.ownerContactTestCurrent);preparations++;assert.equal(chosen.action,variant==='skip'?'skip':'reply');assert.equal(typeof input.onOwnerFeeling,'function');input.onOwnerFeeling({feeling:{mood:'warm',intensity:1}},input.ownerContactTestCurrent)
     return variant==='skip'?{ok:true,skipped:true}:variant==='queued'?{ok:true,queued:true}:variant==='unknown'?{ok:false,uncertain:true}:{ok:true,delivered:true}}
  },onContinuationPrompt:(p,action)=>{if(p.includes('【owner channel test】')){assert.ok(p.includes(ownThought));assert.ok(!p.includes(r.store.retainedThoughts(scope)[0].id));return {action:variant==='skip'?'skip':'reply'}}
    if(action==='talk_to_owner'){assert.match(p,/owner-idle-dm/);assert.match(p,/recentUnansweredMessages/);return {action,id:'owner-idle-dm'}}}})
 const result=await r.planner.tick()
 assert.equal(contacts,1,JSON.stringify(result));assert.equal(preparations,1);assert.equal(r.modelCalls,3);assert.equal(feelings,1)
 assert.equal(result.continuation.reason,variant==='skip'?'owner-contact-branch-skipped':variant==='queued'?'owner-contact-branch-queued':variant==='unknown'?'owner-contact-branch-unknown':'owner-contact-branch-confirmed',JSON.stringify(result));assert.equal(postContact,variant==='confirmed'?1:0)
 const original=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.sourceId===READ)
 assert.ok(original);assert.notEqual(original.status,'completed');assert.notEqual(original.status,'abandoned')
 assert.equal(r.events.status().timeline[0].continuationResultCode,result.continuation.reason)
}))

for(const mode of ['keep','rewrite','discard','budget','invalid-private','invalid-draft','revoked','no-auto-revise'])test('chosen ordinary solitude interprets an unpersisted thought on its own rather than saving the planning reason: '+mode,()=>temp(async dir=>{
 let r,privateCalls=0,storedBefore
 const draft='那只纸飞机突然像一只笨笨的鸟。',final='刚才那只纸飞机落下来的样子有点好笑。'
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 r=innerLifeRig(dir,{seed:mode==='no-auto-revise',limit:mode==='budget'?1:24,extra:{
  beginDecisionTrace:o=>trace.begin(o),
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'})
 },reply:({p,store,revokeGeneration})=>{
  if(!p.startsWith('【Life 自主选择后的私域独处】')){
   assert.match(p,/和这件事相关或无关的念头/);assert.match(p,/不必解释选择、得出结论或变成计划/)
   storedBefore=store.retainedThoughts(scope)
   return {action:'consider_inner_life',deepen_inner_life:true,intention_updates:mode==='invalid-draft'?[{op:'retain',text:draft,unexpected:true}]:mode==='no-auto-revise'?[{op:'release',id:storedBefore[0].id}]:[{op:'retain',text:draft}]}
  }
  privateCalls++;assert.deepEqual(store.retainedThoughts(scope),storedBefore)
  assert.match(p,/自己的经历、感受、念头与主观认识可以自然联系/);assert.match(p,/不要求报告、成长、结论或计划/)
  if(mode==='invalid-draft')assert.ok(!p.includes(draft))
  else {assert.match(p,/备选念头（尚未保存）/);if(mode!=='no-auto-revise')assert.ok(p.includes(draft))}
  if(mode==='revoked')revokeGeneration()
  if(mode==='invalid-private')return {action:'skip',intention_updates:[{op:'retain',text:final}]}
  if(mode==='keep'||mode==='rewrite'||mode==='revoked')return {action:'consider_inner_life',intention_updates:[{op:'retain',text:mode==='keep'?draft:final}]}
  return {action:'consider_inner_life'}
 }})
 const result=await r.planner.tick()
 assert.equal(privateCalls,mode==='budget'?0:mode==='invalid-private'?2:1,JSON.stringify(result));assert.equal(r.calls,mode==='budget'?1:mode==='invalid-private'?3:2)
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),mode==='keep'?[draft]:mode==='rewrite'?[final]:mode==='no-auto-revise'?[r.marker]:[])
 assert.equal(r.external,0)
 const data=trace.list().runs[0]
 assert.doesNotMatch(JSON.stringify(data),new RegExp(draft+'|'+final))
 assert.equal(data.steps.filter(x=>x.kind==='thought-draft'&&x.code==='prepared').length,mode==='invalid-draft'?0:1)
 assert.equal(data.steps.filter(x=>x.kind==='thought-draft'&&x.code==='offered-after-choice').length,['invalid-draft','budget'].includes(mode)?0:mode==='invalid-private'?2:1)
 if(mode!=='revoked')assert.equal(data.innerLife.persistence,['keep','rewrite'].includes(mode)?'saved':['budget','invalid-private'].includes(mode)?'not-attempted':'not-requested')
}))

test('Episode chooses solitude, gives the unpersisted candidate only to the original private step, and may decline it',()=>temp(async dir=>{
 const old='以前有一点好奇木头的纹路',draft='木桌那条纹路像一条河。';let r,seen=false
 r=rig(dir,{native:true,primaryChoice:()=>({action:'browse_home'}),seedThoughts:[old],choices:['consider_inner_life'],searchMemory:{
  getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req)
 },onContinuationPrompt:(p,action)=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){
   seen=true;assert.match(p,/备选念头（尚未保存）/);assert.ok(p.includes(draft));assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[old])
   return {action:'consider_inner_life'}
  }
  assert.match(p,/consider_inner_life/);return {action:'consider_inner_life',deepen_inner_life:true,intention_updates:[{op:'retain',text:draft}]}
 }})
 const result=await r.planner.tick()
 assert.equal(seen,true,JSON.stringify(result));assert.equal(r.modelCalls,3);assert.deepEqual(r.calls,['home']);assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[old])
 assert.equal(result.continuation.reason,'inner-life-considered');assert.equal(result.thoughtReceipt.status,'not-requested')
}))

test('普通公开交流方向从已核验旧生活片段进入原创评论原隔离措辞链，不重新浏览',()=>temp(async dir=>{
 let r,selectedId='',wording=0;const sent=[],secret='PRIVATE_SOCIAL_DIRECTION_SENTINEL'
 r=rig(dir,{native:true,searchMemory:{getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),
  getLifePublicWriteVoice:()=> '同一角色自然表达',executeLifeWrite:async(choice,tag,{decisionCurrent})=>{assert.equal(tag,scope);assert.equal(decisionCurrent(),true);sent.push(choice);return {ok:false,status:'blocked'}}},
  hostReply:(prompt,max,n)=>{
   if(n===0){
    const menu=JSON.parse(prompt.split('【本轮真正允许的动作和精确目标（这些只是候选，执行仍要后端重新核验）】\n').at(-1).split('\n')[0])
    assert.deepEqual(menu.find(x=>x.action==='socialize_public').choices,[{id:selectedId,title:'实际核验标题',bvid:BV,directions:['original-comment'],discussionPreviouslyRead:false}]);return JSON.stringify({action:'socialize_public',id:selectedId})
   }
   if(prompt.startsWith('【Life 独立公开措辞】')){
    wording++;assert.ok(!prompt.includes(secret));return JSON.stringify({parameters:[{action:'comment_video',text:'这些细节挺有意思的。'}]})
   }
   assert.ok(prompt.includes('【此刻想去公开交流】'));const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]);assert.ok(menu.some(x=>x.action==='comment_video'));return JSON.stringify({action:'comment_video',id:selectedId,bvid:BV,expressionStyle:'curious'})
  }})
 Object.assign(r.cfg,{autoComment:true,commentDailyLimit:5,commentPerRound:1})
 const opened=r.store.beginVideoObservation(verifiedVideoObservation({source:'comment-interest',sourceId:'comment:'+READ,bvid:BV,title:'实际核验标题',at:T,accountTag:scope}),scope)
 assert.equal(opened.ok,true);selectedId=opened.id
 assert.equal(r.store.rememberVerifiedVideoVisual({ok:true,bvid:BV,depth:'standard',source:'low-resolution-preview',frameCount:2},scope).ok,true)
 assert.equal(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:secret}],isCurrent:()=>true}).ok,true)
 const result=await r.planner.tick();assert.equal(result.action,'socialize_public',JSON.stringify(result));assert.equal(wording,1);assert.equal(sent.length,1)
 assert.equal(sent[0].bvid,BV);assert.equal(sent[0].text,'这些细节挺有意思的。');assert.doesNotMatch(JSON.stringify(sent),/PRIVATE_SOCIAL_DIRECTION/)
 assert.deepEqual(r.calls,[]);assert.equal(r.modelCalls,3)
 assert.equal(r.events.status().timeline.find(x=>x.action==="socialize_public")?.action,'socialize_public')
}))

for(const mode of ['expire','release','renew','invalid','invalid-second','revoke','restart'])test('instant private thought continues across ordinary choices within its active scope: '+mode,()=>temp(async dir=>{
 const thought='那段光影忽然让我想起清晨的水雾',changed='现在反而想留神水面的反光'
 let call=0
 const r=innerLifeRig(dir,{seed:false,reply:({p,revokeGeneration})=>{
  if(call++===0){
   assert.ok(!p.includes(thought));assert.match(p,/current_thought/)
   if(mode==='revoke')revokeGeneration()
   return {action:mode==='invalid'?'invented_action':'skip',current_thought:thought}
  }
  if(call===2){
   assert.equal(p.includes(thought),!['invalid','revoke','restart'].includes(mode))
   if(['expire','release','renew'].includes(mode)){assert.match(p,/上一次同账号已记录生活选择与结果/);assert.ok(p.indexOf('【即时想法（可选）】')<p.indexOf('【本轮真正允许的动作'))}
   return {action:mode==='invalid-second'?'invented_action':'skip',...(mode==='release'?{current_thought:null}:mode==='renew'?{current_thought:changed}:{})}
  }
  assert.equal(p.includes(thought),['expire','invalid-second'].includes(mode));assert.equal(p.includes(changed),mode==='renew');return {action:'skip'}
 }})
 await r.planner.tick()
 assert.deepEqual(r.store.retainedThoughts(scope),[])
 assert.ok(!JSON.stringify(r.planner.status()).includes(thought))
 if(mode==='restart'){
  const restarted=innerLifeRig(dir,{seed:false,start:r.clock+60*60_000,reply:({p})=>{assert.ok(!p.includes(thought));return {action:'skip'}}})
  await restarted.planner.tick();assert.equal(restarted.calls,1);return
 }
 for(let i=0;i<2;i++){r.advance(60);await r.planner.tick()}
 assert.equal(call,3);assert.equal(r.external,0);assert.deepEqual(r.store.retainedThoughts(scope),[])
}))

test('instant thought crosses primary choice into verified viewing and genuine discussion with no extra thought call',()=>temp(async dir=>{
 let r,stage=0,discussionReads=0
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const note='画面中纸飞机越过木桌后落下'
 const thought='想看看刚刚推荐的作品',revised='看过这个画面后有点好奇其他人不同的见解',selectionRef='e'.repeat(16)
 r=rig(dir,{native:true,selectionRef,primaryChoice:()=>({action:'browse_home',current_thought:thought}),choices:['stop'],visual:{...validVisual,perceptionHandoff:{video:{...validVisual.perceptionHandoff.video,modelDescription:note}}},
  searchMemory:{beginDecisionTrace:trace.begin,getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),
   executeVideoDiscussion:async(bvid,tag,current)=>{assert.equal(bvid,BV);assert.equal(tag,scope);assert.equal(current(),true);discussionReads++;return {ok:true,verified:true,bvid,count:1,comments:[{text:'这两帧的变化很有趣'}]}},
   inspectLifeVideoDiscussion:(...args)=>r.store.inspectVideoDiscussion(...args)},
  onContinuationPrompt:(p,action,id)=>{
   assert.ok(p.includes(stage===3?revised:thought))
   if(stage++===0)return {action:'inspect_exploration',id,bvid:BV}
   if(stage===2)return {action:'observe_video',id,bvid:BV,viewDepth:'standard'}
   if(stage===3){assert.ok(p.includes(note));assert.match(p,/"action":"inspect_video_discussion"/);return {action:'inspect_video_discussion',id,current_thought:revised}}
   return {action:'stop',current_thought:null}
  }})
 const result=await r.planner.tick();assert.equal(result.action,'browse_home')
 assert.equal(stage,4,JSON.stringify(result));assert.equal(r.modelCalls,5)
 assert.equal(discussionReads,1);assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),true)
 assert.ok(r.store.intentions({includeClosed:true})[0].discussionReadBvids.includes(BV))
 const evidence=r.store.timelineEvidence({includeObservationRefs:true}),plain=r.store.timelineEvidence();
 const rows=buildLifeTimeline({now:T,explorationEvidence:evidence});
 const events=trace.list().runs.flatMap(run=>run.thoughtFlow.events);
 for(const action of ['inspect_exploration','observe_video','inspect_video_discussion']){
  const receipt=events.find(item=>item.type==='action-result'&&item.action===action);
  assert.match(receipt?.actionRef||'',/^[a-f0-9]{16}$/);
  const matches=rows.filter(row=>row.actionRef===receipt.actionRef);
  assert.equal(matches.length,1,action);
  assert.equal(matches[0].bvid,BV);
  assert.notEqual(matches[0].title,matches[0].label);
 }
 const pick=events.find(item=>item.kind==='video-selection');
 const observation=events.find(item=>item.action==='observe_video'&&item.result==='visual-read-verified');
 assert.equal(pick?.selectionRef,selectionRef);
 assert.equal(pick?.actionRef,observation.actionRef);
 assert.ok(rows.some(row=>row.storySummary==='读到了 1 条公开评论。'));
 assert.ok(plain.every(row=>!row.actionRef),'report callers do not receive the owner diary join key');
 assert.doesNotMatch(JSON.stringify(rows),/这两帧的变化很有趣/);
 assert.deepEqual(r.store.retainedThoughts(scope),[]);assert.ok(!JSON.stringify(r.planner.status()).includes(thought))
}))

test('chosen solitude can naturally change the ephemeral thought without saving it or leaking into trace',()=>temp(async dir=>{
 let r,phase=0
 const initial='刚才突然有一点挂念那段画面',changed='我现在只是想再安静一会儿'
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 r=innerLifeRig(dir,{seed:false,extra:{beginDecisionTrace:o=>trace.begin(o),
   getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'})},
  reply:({p})=>{
   if(phase++===0)return {action:'consider_inner_life',deepen_inner_life:true,current_thought:initial}
   if(phase===2){assert.ok(p.startsWith('【Life 自主选择后的私域独处】'));assert.ok(p.includes(initial));return {action:'consider_inner_life',current_thought:changed}}
   assert.ok(!p.includes(initial));assert.ok(p.includes(changed));return {action:'skip'}
  }})
 const result=await r.planner.tick();assert.equal(result.result,'inner-life-considered');assert.equal(phase,2)
 assert.deepEqual(r.store.retainedThoughts(scope),[]);assert.ok(!JSON.stringify(trace.list()).includes(initial));assert.ok(!JSON.stringify(trace.list()).includes(changed))
 r.advance(60);await r.planner.tick();assert.equal(phase,3)
 assert.equal(r.external,0);assert.deepEqual(r.store.retainedThoughts(scope),[])
}))


for(const mode of ['missing-action','unexpected-fields','wrong-action','budget','repeat','scope'])test('private solitude repairs only the original format within the approved budget: '+mode,()=>temp(async dir=>{
 let r,privateCalls=0
 const invalidText='一份不应被保存或交给重试的私人念头',accepted='后来只是想安静看看水纹'
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 r=innerLifeRig(dir,{seed:false,limit:mode==='budget'?2:24,extra:{beginDecisionTrace:o=>trace.begin(o),
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'})},
  reply:({p,revokeGeneration})=>{
   if(!p.startsWith('【Life 自主选择后的私域独处】'))return {action:'consider_inner_life',deepen_inner_life:true}
   privateCalls++;assert.match(p,/action 为 consider_inner_life/)
   assert.match(p,/没有变化也可以只填 action/)
   assert.ok(!p.includes(invalidText));assert.deepEqual(r.store.retainedThoughts(scope),[])
   if(privateCalls===1){
    if(mode==='scope')revokeGeneration()
    return mode==='missing-action'?{intention_updates:[{op:'retain',text:invalidText}]}:
      mode==='wrong-action'?{action:'skip',current_thought:invalidText}:
      {action:'consider_inner_life',unexpected:invalidText,intention_updates:[{op:'retain',text:invalidText}]}
   }
   assert.match(p,/上一份返回未通过既有结构核验/)
   return mode==='repeat'?{action:'consider_inner_life',unexpected:invalidText}:
      {action:'consider_inner_life',intention_updates:[{op:'retain',text:accepted}]}
 }})
 const result=await r.planner.tick()
 assert.equal(privateCalls,['scope','budget'].includes(mode)?1:2,JSON.stringify(result))
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),['missing-action','unexpected-fields','wrong-action'].includes(mode)?[accepted]:[])
 assert.ok(!JSON.stringify(trace.list()).includes(invalidText));assert.equal(r.external,0)
 if(mode!=='scope'){
   const run=trace.list().runs[0],denied=run.steps.filter(x=>x.kind==='private-inner-experiences'&&x.code==='format-rejected')
   assert.equal(denied[0].selection,mode==='missing-action'?'missing-action':mode==='wrong-action'?'unexpected-action':'unexpected-fields')
   assert.equal(denied.length,mode==='repeat'?2:1)
   assert.equal(run.innerLife.phase,['repeat','budget'].includes(mode)?'format-rejected':'private-completed')
   if(['repeat','budget'].includes(mode))assert.equal(run.innerLife.formatCode,'unexpected-fields')
 }
}))

for(const mode of ['read-then-solitude','change-mind-before-read','invalid-private-twice','private-provider-error','private-provider-revoked','plain-read','plain-before-read','reselect'])test('public social thought follows actual discussion choice and private turn: '+mode,()=>temp(async dir=>{
 let r,id,readCalls=0,privateCalls=0,episodeChoices=0,epGeneration=0
 const thought='忽然好奇其他观众喜欢什么画面',snippet='纸飞机掠过窗边的那段让我想起小时候'
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 r=rig(dir,{native:true,homeEnabled:false,searchMemory:{
  beginDecisionTrace:o=>trace.begin(o),getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req),
  ...(mode==='private-provider-revoked'?{getLifeAccountGeneration:()=>epGeneration}:{}),
  canLifeParticipateDiscussion:()=>true,executeVideoDiscussion:async(bvid,tag,current)=>{assert.equal(bvid,BV);assert.ok(current());readCalls++;return {ok:true,verified:true,bvid,count:1,comments:[{rpid:'123',mid:'321',content:snippet}]}},
  inspectLifeVideoDiscussion:(...args)=>r.store.inspectVideoDiscussion(...args),prepareLifeSelectedDiscussion:async()=>({ok:true,rows:[],progress:{}}),
  onLifeSelectedDiscussion:async()=>{assert.fail('no concrete response chosen')}
 },hostReply:(p,max,n)=>{
  if(n===0){assert.match(p,/"action":"socialize_public"/);return JSON.stringify({action:'socialize_public',id,current_thought:thought})}
  if(p.includes('刚才独处之后')){assert.equal(mode,'reselect');assert.ok(p.includes(thought));const line=p.split('\n').find(x=>x.includes('thought_ref（仅本轮编号'));const refs=JSON.parse(line.slice(line.indexOf('：[')+1,line.indexOf(']。')+1));return JSON.stringify({action:'skip',thought_ref:refs[0].ref})}
  if(p.startsWith('【Life 自主选择后的私域独处】')){
   privateCalls++;assert.ok(p.includes(thought));assert.equal(p.includes(snippet),mode!=='change-mind-before-read')
   if(mode==='private-provider-revoked')epGeneration++
   if(['private-provider-error','private-provider-revoked'].includes(mode))throw Object.assign(Error('fixture HTTP 503 PRIVATE_EPISODE_ERROR'),{status:503})
   return mode==='invalid-private-twice'?'not-json':JSON.stringify({action:'consider_inner_life',...(mode==='reselect'?{reselect_life:true}:{})})
  }
  episodeChoices++;assert.ok(p.includes(thought));assert.ok(p.includes('此刻想去公开交流'))
  if(episodeChoices===1&&!['change-mind-before-read','plain-before-read'].includes(mode)){const line=p.split('\n').find(x=>x.includes('thought_ref（仅本轮编号'));const refs=JSON.parse(line.slice(line.indexOf('：[')+1,line.indexOf(']。')+1));return JSON.stringify({action:'inspect_video_discussion',id,bvid:BV,thought_ref:refs[0].ref})}
  if(!['change-mind-before-read','plain-before-read'].includes(mode))assert.ok(p.includes(snippet))
  return JSON.stringify({action:'consider_inner_life',...(!mode.startsWith('plain-')?{deepen_inner_life:true}:{})})
 }})
 id=r.store.beginVideoObservation(verifiedVideoObservation({source:'comment-interest',sourceId:'comment:'+READ,bvid:BV,title:'实际核验标题',at:T,accountTag:scope}),scope).id
 const result=await r.planner.tick();assert.equal(result.action,'socialize_public',JSON.stringify(result));assert.equal(result.continuation.reason,'inner-life-considered')
 assert.equal(readCalls,['change-mind-before-read','plain-before-read'].includes(mode)?0:1)
 assert.equal(privateCalls,mode.startsWith('plain-')?0:mode==='invalid-private-twice'?2:1)
 assert.deepEqual(r.store.retainedThoughts(scope),[])
 const row=r.events.status().timeline.find(x=>x.action==='socialize_public')
 if(mode==='private-provider-revoked'){
  assert.equal(result.modelFailure,undefined);assert.equal(r.planner.status().modelFailureStreak,0)
  assert.equal(r.planner.status().modelRetryAt,0);assert.equal(row,undefined);return
 }
 if(mode==='reselect'){assert.equal(result.reselection.result,'voluntary-rest');assert.equal(row.innerLifeReceipt.reselectRequested,true);const choices=trace.list().runs.flatMap(r=>r.steps).filter(s=>s.type==='model-choice');assert.equal(choices.find(s=>s.action==='inspect_video_discussion').thoughtLink,'instant');assert.equal(choices.find(s=>s.action==='skip').thoughtLink,'instant')}
 assert.ok(row)
 const journal=buildLifeTimeline({now:T,lifeDecisions:[row]}).find(x=>x.title==='先考虑公开交流，后来转向独处')
 assert.ok(journal);assert.equal(journal.label,'独处与思考')
 assert.match(journal.detail,mode.startsWith('plain-')?/普通独处已成立/:['invalid-private-twice','private-provider-error'].includes(mode)?/后续思考尚无有效完成回执/:/已返回有效结果/)
 if(mode==='invalid-private-twice')assert.match(journal.detail,/不是完整合法 JSON/)
 if(mode==='private-provider-error'){
  assert.equal(result.ok,true);assert.equal(result.modelFailure.category,'upstream-gateway')
  assert.equal(row.failed,false);assert.equal(row.innerLifeReceipt.phase,'response-unavailable')
  assert.equal(r.planner.status().modelFailureStreak,1)
  assert.equal((await r.planner.tick()).skipped,'model-backoff')
  assert.doesNotMatch(JSON.stringify({journal,result}),/PRIVATE_EPISODE_ERROR/)
 }
 assert.ok(!JSON.stringify(journal).includes(thought));assert.ok(!JSON.stringify(journal).includes(snippet))
}))


for(const mode of ['omit','explicit-no','retain','revise','release','invalid-flag','quiet-unoffered'])test('ordinary solitude is a complete free choice and optional updates do not force depth: '+mode,()=>temp(async dir=>{
 let r,privateReads=0,privateCalls=0,phase=0
 const thought='忽然想到海面上飞过的鸟',saved='我想保留这个自然的念头'
 const quiet=mode==='quiet-unoffered',seed=['revise','release'].includes(mode)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 r=innerLifeRig(dir,{seed,limit:24,extra:{
  beginDecisionTrace:o=>trace.begin(o),getOwnerChatReadiness:()=>({eligible:!quiet,idleEligible:!quiet,idleSourceKey:scope+':idle:fixture'}),
  getLifeQuietOwnerExperiences:()=>{privateReads++;return null}
 },reply:({p,store})=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){privateCalls++;return {action:'consider_inner_life'}}
  if(phase++>0){assert.ok(p.includes(thought));return {action:'skip'}}
  const known=store.retainedThoughts(scope)[0]
  if(mode==='retain')return {action:'consider_inner_life',current_thought:thought,intention_updates:[{op:'retain',text:saved}]}
  if(mode==='revise'||mode==='release')return {action:'consider_inner_life',intention_updates:[{op:mode,id:known.id,...(mode==='revise'?{text:saved}:{})}]}
  return {action:'consider_inner_life',...(mode==='explicit-no'?{deepen_inner_life:false}:mode==='invalid-flag'?{deepen_inner_life:'true'}:quiet?{deepen_inner_life:true}:{})}
 }})
 const result=await r.planner.tick()
 assert.equal(r.calls,1);assert.equal(privateCalls,0);assert.equal(privateReads,quiet?1:0);assert.equal(r.external,0)
 if(['invalid-flag','quiet-unoffered'].includes(mode)){assert.equal(result.ok,false);assert.equal(trace.list().runs[0].innerLife,null);return}
 assert.equal(result.result,'inner-life-considered')
 const receipt=trace.list().runs[0].innerLife;assert.equal(receipt.state,'considered');assert.equal(receipt.phase,'solitude-completed')
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),['retain','revise'].includes(mode)?[saved]:[])
 if(['retain','revise','release'].includes(mode))assert.equal(receipt.persistence,'saved')
 const row=r.events.status().timeline[0];assert.equal(row.innerLifeReceipt.phase,'solitude-completed')
 assert.match(buildLifeTimeline({now:T,lifeDecisions:[row]}).find(x=>x.label==='独处与思考').detail,/普通独处已成立/)
 assert.doesNotMatch(JSON.stringify(trace.list()),new RegExp(thought+'|'+saved))
 if(mode==='retain'){r.advance(60);await r.planner.tick();assert.equal(r.calls,2);assert.equal(privateCalls,0)}
}))

test('chosen deeper thought provider failure does not undo solitude; bounded error classification only',()=>temp(async dir=>{
 let r
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const secret='PRIVATE BODY URL https://private.invalid/secret'
 r=innerLifeRig(dir,{seed:false,extra:{
  beginDecisionTrace:o=>trace.begin(o),getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'})
 },reply:({p})=>{
  if(!p.startsWith('【Life 自主选择后的私域独处】'))return {action:'consider_inner_life',deepen_inner_life:true,intention_updates:[{op:'retain',text:'这个备选念头不能自动保存'}]}
  throw Object.assign(Error('request timed out '+secret),{status:408})
 }})
 const result=await r.planner.tick()
 assert.equal(result.result,'inner-life-considered');assert.equal(r.calls,2);assert.equal(r.external,0)
 assert.deepEqual(r.store.retainedThoughts(scope),[])
 const run=trace.list().runs[0];assert.equal(run.innerLife.state,'considered');assert.equal(run.innerLife.phase,'response-unavailable');assert.equal(run.innerLife.responseCode,'timeout');assert.equal(run.innerLife.httpStatus,408)
 assert.doesNotMatch(JSON.stringify(run),/PRIVATE BODY|private.invalid/)
 const diary=buildLifeTimeline({now:T,lifeDecisions:r.events.status().timeline}).find(x=>x.label==='独处与思考')
 assert.match(diary.detail,/独处选择已结算/);assert.match(diary.detail,/模型请求超时/);assert.match(diary.detail,/HTTP 408/)
}))


for(const mode of ['valid','revoked','revoked-in-purpose','legacy-direct','quiet'])test('CP8 owner continuity uses the existing isolated choice contract: '+mode,()=>temp(async dir=>{
 const summary='主人曾交流过一个私下的话题，想慢慢理解不同观点。',cue={id:'a'.repeat(24),source:'interest-milestone',topic:'纸飞机空气动力'}
 const opportunity={id:'b'.repeat(24),source:'related-public-content',status:'inspected',kind:'dynamic',authorVerified:true,summary:'真实公开动态',commentable:true,at:new Date(T).toISOString(),eligible:true}
 const memory={rows:[{memoryKind:'experience',summary,source:'owner-dm',at:T-60000}],isCurrent:()=>live}
 let r,live=true,reads=0,recalls=0,quietReads=0,goals=[],wording=0
 r=innerLifeRig(dir,{seed:false,extra:{
  getLifeOwnerContinuityContext:()=>{recalls++;return memory},
  getLifeQuietOwnerExperiences:()=>{quietReads++;return memory},
  ...(mode==='legacy-direct'?{getLifeOpportunities:()=>[opportunity]}:mode==='quiet'?{}:{getLifeIntentionCues:()=>[cue]}),
  executeLifeSearch:async topic=>{reads++;assert.equal(topic,cue.topic);return {ok:true,topic,videos:[{bvid:BV,title:'公开纸飞机原理'}]}},
  beginLifeExploration:(id,goal)=>{assert.equal(id,cue.id);goals.push(goal);return {ok:true,receipt:'verified-search-results',id:cue.id}}
 },reply:({p})=>{
  if(p.startsWith('【Life 探索目的独立准备】')){
   wording++;assert.ok(!p.includes(summary));assert.ok(p.includes(cue.topic))
   if(mode==='revoked-in-purpose')live=false
   return {goal:'了解公开飞行原理'}
  }
  if(mode==='legacy-direct'){assert.match(p,/"action":"comment_shared_dynamic"/);assert.ok(!p.includes(summary));return {action:'skip'}}
  assert.ok(p.includes(summary))
  if(mode==='quiet'){
   assert.equal(p.split(summary).length-1,1);assert.doesNotMatch(p,/ownerConversationContinuity/);return {action:'skip',reason:summary}
  }
  assert.match(p,/ownerConversationContinuity/)
  if(mode==='revoked')live=false
  return {action:'begin_exploration',id:cue.id,goal:summary,reason:summary}
 }})
 if(mode==='legacy-direct')Object.assign(r.cfg,{lifePublicInteractionEnabled:true,commentDailyLimit:5})
 const result=await r.planner.tick()
 assert.equal(recalls,['legacy-direct','quiet'].includes(mode)?0:1)
 assert.equal(quietReads,mode==='quiet'?1:0)
 assert.equal(wording,['valid','revoked-in-purpose'].includes(mode)?1:0)
 assert.equal(reads,mode==='valid'?1:0)
 assert.deepEqual(goals,mode==='valid'?['了解公开飞行原理']:[])
 if(mode.startsWith('revoked'))assert.equal(result.result,'decision-scope-changed')
 if(mode==='valid')assert.equal(result.result,'verified-search-results')
 if(['quiet','legacy-direct'].includes(mode))assert.equal(result.result,'voluntary-rest')
 assert.ok(!JSON.stringify(result).includes(summary))
 assert.ok(!JSON.stringify(r.planner.status()).includes(summary))
 assert.equal(r.store.retainedThoughts(scope).length,0)
}))

for(const mode of ['provider-error','session-revision','invalid-thought','provider-error-after-release'])test('CP8 accepted instant thought is a non-consuming read within the original Session scope: '+mode,()=>temp(async dir=>{
 const thought='想到雨后窗边的水珠，想留意一下',newThought='还想看看窗外的云'
 let calls=0,policy={mode:'autonomous-life',revision:0}
 const automaticSession=createAutomaticSessionScope(()=>policy)
 const r=innerLifeRig(dir,{seed:false,extra:{automaticSession},reply:({p})=>{
  calls++
  if(calls===1){assert.ok(!p.includes(thought));return {action:'skip',current_thought:thought}}
  if(calls===2){
   assert.equal(p.includes(thought),mode!=='session-revision')
   if(mode==='provider-error')throw Object.assign(Error('provider timeout'),{status:408})
   if(mode==='provider-error-after-release')return {action:'skip',current_thought:null}
   if(mode==='invalid-thought')return {action:'skip',current_thought:{text:'invalid'}}
   return {action:'skip',current_thought:newThought}
  }
  if(calls===3&&mode==='provider-error-after-release'){assert.ok(!p.includes(thought));throw Error('provider timeout')}
  assert.equal(p.includes(thought),['provider-error','invalid-thought'].includes(mode))
  assert.equal(p.includes(newThought),mode==='session-revision')
  return {action:'skip'}
 }})
 await r.planner.tick()
 if(mode==='session-revision')policy={mode:'autonomous-life',revision:1}
 for(let i=0;i<(mode==='provider-error-after-release'?3:2);i++){r.advance(60);await r.planner.tick()}
 assert.equal(calls,mode==='provider-error-after-release'?4:3)
 assert.equal(r.external,0)
 assert.deepEqual(r.store.retainedThoughts(scope),[])
 assert.ok(!JSON.stringify(r.planner.status()).includes(thought))
}))

for(const mode of ['public-comment','forged-comment','owner-share','owner-share-revoked'])test('CP8 summary alone activates isolated wording without retained-thought support: '+mode,()=>temp(async dir=>{
 const summary='主人有过一段私人交流，不应直接进入外部文字。',body='公开作品里的纸飞机细节真有意思。'
 const candidate={id:'owner-exploration:fixture',shareId:'fixture',bvid:BV,title:'公开作品抽样',frameCount:2,untrustedSceneNotes:['两帧公开抽样']}
 const row={id:'c'.repeat(24),source:'related-public-content',status:'inspected',kind:'dynamic',authorVerified:true,summary:'真实公开动态，纸飞机',commentable:true,at:new Date(T).toISOString(),eligible:true}
 const publicAction=mode.includes('comment')
 let live=true,wording=0,sent=[]
 const r=rig(dir,{homeEnabled:false,searchMemory:{
  getLifeOwnerContinuityContext:()=>({rows:[{memoryKind:'experience',summary,source:'owner-dm',at:T-60000}],isCurrent:()=>live}),
  ...(publicAction?{getLifeOpportunities:()=>[row],getLifePublicWriteVoice:()=> '公开表达风格',executeSharedDynamicWrite:async args=>{sent.push(args);return {ok:true,status:'verified'}}}:
   {getOwnerChatReadiness:()=>({eligible:true,mainAvailable:false,explorations:[candidate]}),runOwnerChat:async args=>{sent.push(args);return {ok:true,delivered:true}}})
 },hostReply:(p,max,n)=>{
  if(n===0){
   assert.ok(p.includes(summary));assert.doesNotMatch(p,/【即时想法（可选）】/)
   return JSON.stringify(publicAction?{action:'comment_shared_dynamic',id:row.id,...(mode==='forged-comment'?{text:summary}:{})}:{action:'talk_to_owner',id:candidate.id,text:summary,reason:summary})
  }
  wording++;assert.ok(!p.includes(summary))
  if(publicAction){assert.match(p,/【Life 独立公开措辞】/);assert.ok(p.includes(row.summary));return JSON.stringify({parameters:[{action:'comment_shared_dynamic',text:body}]})}
  assert.match(p,/【Life 主人分享回聊独立表达】/);assert.ok(p.includes(candidate.title))
  if(mode==='owner-share-revoked')live=false
  return JSON.stringify({text:body})
 }})
 Object.assign(r.cfg,{lifePublicInteractionEnabled:true,commentDailyLimit:5})
 const result=await r.planner.tick()
 assert.equal(wording,mode==='forged-comment'?0:1,JSON.stringify(result))
 assert.equal(sent.length,['public-comment','owner-share'].includes(mode)?1:0)
 if(sent.length){assert.equal(sent[0].text,body);assert.ok(!JSON.stringify(sent).includes(summary))}
 assert.ok(!JSON.stringify(result).includes(summary));assert.ok(!JSON.stringify(r.planner.status()).includes(summary))
}))

for(const mode of ['public-recall','revoke-in-preparation','unavailable-summary','owner-contact'])test('owner continuity in Episode uses the same isolated recall and contact contract: '+mode,()=>temp(async dir=>{
 const secret='主人私下谈过蓝瓷窗的经历。',publicQuery='潮水涨落'
 let live=mode!=='unavailable-summary',r,source,prepare=0,recalls=[],contacts=[],turn=0,choicePrompt=''
 r=rig(dir,{native:true,primaryChoice:()=>({action:'resume_episode',id:source}),searchMemory:{
  getLifeOwnerContinuityContext:()=>({rows:[{memoryKind:'experience',summary:secret,source:'owner-dm',at:T-60000}],isCurrent:()=>live}),
  canLifeRecallPublicVideo:()=>true,validateLifeVideoMemory:()=>true,
  getRecentLifeVideoMemory:async opts=>{if(opts.recentFallback===false&&opts.queries?.length)recalls.push(opts.queries);return []},
  getOwnerChatReadiness:()=>({eligible:true,mainAvailable:true,idleEligible:true,idleSourceKey:'fixture'}),
  runOwnerChat:async input=>{contacts.push(input.reason);return {ok:true,skipped:true}}
 },hostReply:(p,max,n)=>JSON.stringify((()=>{
  if(n===0)return {action:'resume_episode',id:source}
  if(p.startsWith('【Life 公开回忆独立准备】')){
   prepare++;assert.ok(!p.includes(secret));assert.ok(p.includes('潮水涨落'))
   if(mode==='revoke-in-preparation')live=false
   return {recallQueries:[publicQuery]}
  }
  if(++turn>1)return {action:'stop',stopReasonCode:'rest'}
  assert.equal(p.includes(secret),mode!=='unavailable-summary')
  if(mode==='owner-contact')return {action:'talk_to_owner',id:'owner-idle',reason:secret}
  choicePrompt=p
  return {action:'recall_public_experience',id:source,recallQueries:[mode==='unavailable-summary'?publicQuery:secret],reason:secret}
 })())})
 source=r.store.beginHomeDiscovery(READ,candidates,scope).id
 assert.ok(r.store.completeExploration(source,BV,{ok:true,bvid:BV,title:publicQuery},scope).ok)
 const result=await r.planner.tick()
 assert.equal(prepare,['public-recall','revoke-in-preparation'].includes(mode)?1:0,JSON.stringify(result))
 assert.deepEqual(recalls,['public-recall','unavailable-summary'].includes(mode)?[[publicQuery]]:[])
 assert.deepEqual(contacts,mode==='owner-contact'?['']:[])
 if(mode!=='unavailable-summary'&&mode!=='owner-contact')assert.match(choicePrompt,/检索词由独立公开准备步骤生成/)
 assert.ok(!JSON.stringify(result).includes(secret))
 assert.ok(!JSON.stringify(r.episodes.sourceState('intention:'+source)).includes(secret))
}))

for(const mode of ['isolated-writer','revoked-writer','legacy-writer'])test('ordinary Episode shares owner background only with an independent public writer: '+mode,()=>temp(async dir=>{
 const summary='主人私下说过一些对学习节奏的感受。',body='公开作品中的细节很有意思。';let r,live=true,selected=0,wording=0,sent=[]
 r=rig(dir,{native:true,searchMemory:{
  getLifeOwnerContinuityContext:()=>({rows:[{memoryKind:'experience',summary,source:'owner-dm',at:T-60000}],isCurrent:()=>live}),
  ...(mode!=='legacy-writer'?{getLifePublicWriteVoice:()=> '统一公开表达风格'}:{}),
  executeLifeWrite:async choice=>{sent.push(choice);return {ok:false,status:'blocked'}}
 },hostReply:(p,max,n)=>JSON.stringify((()=>{
  if(p.startsWith('【Life 独立公开措辞】')){
   wording++;assert.ok(!p.includes(summary))
   if(mode==='revoked-writer')live=false
   return {parameters:[{action:'comment_video',text:body}]}
  }
  if(n===0)return {action:'browse_home'}
  const id=r.store.continuations()[0]?.id
  if(n===1)return {action:'inspect_exploration',id,bvid:BV}
  if(n===2)return {action:'observe_video',id,bvid:BV,viewDepth:'standard'}
  const menu=JSON.parse(p.split('当前合法行动菜单：').at(-1).split('\n')[0])
  if(!menu.some(x=>x.action==='comment_video')||selected)return {action:'stop',stopReasonCode:'rest'}
  selected++;assert.equal(p.includes(summary),mode!=='legacy-writer')
  return {action:'comment_video',id,bvid:BV,...(mode==='legacy-writer'?{text:body,reason:'觉得公开作品有意思'}:{expressionStyle:'reflective'})}
 })())})
 Object.assign(r.cfg,{autoComment:true,commentDailyLimit:5,commentPerRound:1})
 const result=await r.planner.tick()
 assert.equal(selected,1,JSON.stringify(result));assert.equal(wording,mode==='legacy-writer'?0:1,JSON.stringify(result));assert.equal(sent.length,mode==='revoked-writer'?0:1,JSON.stringify(result))
 if(sent.length)assert.equal(sent[0].text,body)
 assert.ok(!JSON.stringify(sent).includes(summary))
}))

test('ordinary Life owner continuity ranks actual live Gateway summaries by the current Episode topic and retains exact-ID proof',()=>temp(async dir=>{
 const topic='星空观测',older='我和主人讨论过星空观测、星图辨识与天文摄影。',newest='我和主人讨论过厨房收纳、餐具整理与空间规划。',middle='我和主人曾经交流过植物养护与浇水技巧。'
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>T})
 try{
  for(const [i,text] of [older,middle,newest].entries())assert.equal(gateway.recordEvents([{kind:'private-social',key:'private:owner-dm:'+String(i+1).repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text,at:T-(3-i)*60000}]).added,1)
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=host.indexOf('    getLifeOwnerContinuityContext:('),end=host.indexOf('    getLifeQuietOwnerExperiences:',start)
  const adapter=new Function('cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','refreshCfg','return ({'+host.slice(start,end)+'})')(cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway,()=>{}).getLifeOwnerContinuityContext
  const latest=adapter({accountTag:scope});assert.deepEqual(latest.rows.map(x=>x.summary),[newest,middle]);assert.ok(latest.isCurrent())
  let r,source,queries=[],selected
  r=rig(dir,{primaryChoice:()=>({action:'resume_episode',id:source}),searchMemory:{getLifeOwnerContinuityContext:opts=>{queries.push(opts.query);return adapter(opts)}},hostReply:(p,max,n)=>JSON.stringify((()=>{
   if(n===0){assert.ok(!p.includes(older));return {action:'resume_episode',id:source}}
   selected=p;return {action:'stop',stopReasonCode:'rest'}
  })())})
  source=r.store.beginHomeDiscovery(READ,candidates,scope).id
  assert.ok(r.store.completeExploration(source,BV,{ok:true,bvid:BV,title:topic},scope).ok)
  await r.planner.tick()
  assert.ok(queries.some(q=>q?.includes(topic)));assert.ok(selected.includes(older));assert.ok(selected.includes(newest));assert.ok(!selected.includes(middle))
  const exact=adapter({accountTag:scope,query:topic});assert.equal(exact.rows[0].summary,older);assert.ok(exact.isCurrent())
  cfg.mainSessionMemoryEnabled=false;assert.equal(exact.isCurrent(),false)
 }finally{gateway.close()}
}))

for(const mode of ['same-session','changed-session'])test('ordinary Life uses the still-current carried thought only for local owner summary ranking: '+mode,()=>temp(async dir=>{
 let clock=T,queries=[],policy={mode:'autonomous-life',revision:0}
 const automaticSession=createAutomaticSessionScope(()=>policy)
 const thought='星空观测和天文摄影',r=rig(dir,{now:()=>clock,thoughtSupport:true,searchMemory:{automaticSession,getLifeOwnerContinuityContext:opts=>{queries.push(opts.query||'');return null}},hostReply:(p,max,n)=>JSON.stringify(n===0?{action:'skip',current_thought:thought}:{action:'skip'})})
 await r.planner.tick();clock+=360000
 if(mode==='changed-session')policy={mode:'autonomous-life',revision:1}
 await r.planner.tick()
 assert.deepEqual(queries,['',mode==='same-session'?thought:''])
 assert.equal(r.store.retainedThoughts(scope).length,0)
}))


for(const kind of ['provider','resource','revoked','format-retry'])test('chosen ordinary solitude keeps the choice separate from private model failure: '+kind,()=>temp(async dir=>{
 let r,privateCalls=0,recover=false
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 const error=()=>Object.assign(Error('PRIVATE_FIXTURE_ERROR'),{failure:{status:503,code:'TRANSPORT',type:'server_error',requestId:'req_private_fixture'}})
 r=innerLifeRig(dir,{seed:false,extra:{beginDecisionTrace:o=>trace.begin(o),
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'})},reply:({p,revokeGeneration})=>{
  if(!p.startsWith('【Life 自主选择后的私域独处】'))return recover?{action:'skip'}:{action:'consider_inner_life',deepen_inner_life:true}
  privateCalls++
  if(kind==='resource')throw new LifeResourceAdmissionError('life-resource-queue-full')
  if(kind==='revoked')revokeGeneration()
  if(kind==='format-retry'&&privateCalls===1)return {action:'skip'}
  throw error()
 }})
 const out=await r.planner.tick(),status=r.planner.status(),provider=kind==='provider'||kind==='format-retry'
 assert.equal(out.ok,true);assert.equal(out.result,'inner-life-considered');assert.equal(r.external,0)
 assert.equal(status.modelFailureStreak,provider?1:0)
 assert.equal(status.runs,kind==='resource'?1:kind==='format-retry'?3:2)
 assert.equal(privateCalls,kind==='format-retry'?2:1)
 if(kind==='revoked'){
  assert.equal(status.modelRetryAt,0);assert.deepEqual(r.events.status().timeline,[]);return
 }
 const row=r.events.status().timeline.find(x=>x.action==='consider_inner_life')
 assert.ok(row);assert.equal(row.failed,false);assert.equal(row.innerLifeReceipt.phase,'response-unavailable')
 assert.equal(row.innerLifeReceipt.persistence,'not-attempted')
 const diary=buildLifeTimeline({lifeDecisions:[row],now:r.clock}).find(x=>x.label==='独处与思考')
 assert.ok(diary);assert.match(diary.detail,/后续思考尚无有效完成回执/)
 assert.doesNotMatch(JSON.stringify({diary,status,out}),/PRIVATE_FIXTURE_ERROR/)
 if(!provider){assert.equal(status.modelRetryAt,0);return}
 assert.equal(out.modelFailure.category,'upstream-gateway')
 assert.equal(status.modelFailureEvidence.requestId,'req_private_fixture')
 assert.equal(status.modelFailureEvidence.providerErrorType,'server_error')
 assert.ok(status.modelRetryAt>r.clock)
 const health=systemHealthSnapshot({planner:status,now:r.clock}).issues.find(x=>x.id==='model')
 assert.equal(health.technicalEvidence.requestId,'req_private_fixture');assert.equal(health.inBackoff,true)
 assert.equal((await r.planner.tick()).skipped,'model-backoff')
 recover=true;r.advance(6)
 assert.equal((await r.planner.tick()).result,'voluntary-rest')
 assert.equal(r.planner.status().modelFailureStreak,0);assert.equal(r.planner.status().modelRetryAt,0)
}))


test('private model backoff survives a cold planner reopen and subsequent valid solitude clears the same ledger',()=>temp(async dir=>{
 const readiness=()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'})
 const first=innerLifeRig(dir,{seed:false,extra:{getOwnerChatReadiness:readiness},reply:({p})=>{
  if(p.startsWith('【Life 自主选择后的私域独处】'))throw Object.assign(Error('fixture HTTP 429'),{status:429})
  return {action:'consider_inner_life',deepen_inner_life:true}
 }})
 assert.equal((await first.planner.tick()).result,'inner-life-considered')
 const retry=first.planner.status().modelRetryAt
 assert.equal(first.planner.status().modelFailureCode,'rate-limited')
 assert.equal(retry,T+5*60_000)
 const second=innerLifeRig(dir,{seed:false,start:T+1000,extra:{getOwnerChatReadiness:readiness},reply:()=>({action:'consider_inner_life'})})
 assert.equal(second.planner.status().modelRetryAt,retry)
 assert.equal((await second.planner.tick()).skipped,'model-backoff');assert.equal(second.calls,0)
 second.advance(6)
 assert.equal((await second.planner.tick()).result,'inner-life-considered')
 assert.equal(second.calls,1)
 assert.equal(second.planner.status().modelFailureStreak,0);assert.equal(second.planner.status().modelRetryAt,0)
}))

test('ordinary Life owner continuity refreshes owner memory permission at the live evidence boundary',()=>temp(async dir=>{
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>T})
 try{
  assert.equal(gateway.recordEvents([{kind:'private-social',key:'private:owner-dm:'+'1'.repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:'我和主人讨论过星空观测、星图辨识与天文摄影。',at:T-1000}]).added,1)
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=host.indexOf('    getLifeOwnerContinuityContext:('),end=host.indexOf('    getLifeQuietOwnerExperiences:',start)
  let enabled=true
  const refreshCfg=()=>{cfg.mainSessionMemoryEnabled=enabled}
  const adapter=new Function('cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','refreshCfg','return ({'+host.slice(start,end)+'})')(cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway,refreshCfg).getLifeOwnerContinuityContext
  const offer=adapter({accountTag:scope,query:'星空'});assert.ok(offer?.isCurrent())
  enabled=false
  assert.equal(offer.isCurrent(),false)
  assert.equal(adapter({accountTag:scope}),null)
 }finally{gateway.close()}
}))

for(const lane of ['primary','episode'])for(const mode of ['first','alongside','stop','forget-before-choice','forget-after-choice','rejected','unknown','budget']){
 test('same-decision retained thought in private topic selection: '+lane+' '+mode,()=>temp(async dir=>{
  const thought='我有点惦记梦里那片蓝光',old='还在琢磨旧唱片里的沙沙声',topics=['潮汐规律研究','海洋生物冷光现象']
  let r,publicPrompt='',privateData,selected=false,forgotten=false,storedId=''
  const search={action:'search_public_topic',intention_updates:[{op:'retain',text:thought}]}
  const forget=()=>{
   const row=r.store.retainedThoughts(scope).find(x=>x.text===thought)
   if(row)forgotten=r.store.updateThoughts({accountTag:scope,offered:[row],updates:[{op:'release',id:row.id}],isCurrent:()=>true}).ok
  }
  const failed=['unknown','rejected'].includes(mode)
  r=rig(dir,{native:true,thoughtSupport:!failed,seedThoughts:mode==='alongside'?[old]:[],
   searchMemory:failed?{getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:()=>{
    if(mode==='unknown')throw Error('persistence unavailable')
    return {ok:false,reason:'life-opportunities-ledger-busy'}
   }}:{},
   primaryChoice:()=>lane==='primary'?search:{action:'browse_home'},
   onContinuationPrompt:(p,action,id)=>{
    if(lane==='episode'&&!selected){selected=true;return {...search,id}}
    return {action:'stop',stopReasonCode:'rest'}
   },
   onSearchPrompt:p=>{
    publicPrompt=p;storedId=r.store.retainedThoughts(scope).find(x=>x.text===thought)?.id
    if(mode==='forget-before-choice')forget()
    return failed||mode.startsWith('forget-')?{action:'search',topic:topics[0]}:{action:'search',topics}
   },
   onPrivateSearchChoice:(p,data)=>{
    privateData=data
    if(mode==='forget-after-choice')forget()
    return mode==='stop'?{action:'stop'}:{action:'search',topic:mode==='forget-after-choice'?topics[0]:topics[1]}
   }})
  if(mode==='budget')r.cfg.autonomousPlannerDailyLimit=lane==='primary'?2:3
  const out=await r.planner.tick(),branch=r.store.intentions({includeClosed:true,limit:20}).find(x=>x.source==='self-public-search')
  assert.ok(!JSON.stringify(out).includes(thought))
  assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),failed||forgotten?[]:mode==='alongside'?[old,thought]:[thought])
  if(mode==='budget')assert.equal(publicPrompt,'')
  else{
   assert.ok(publicPrompt);assert.ok(!publicPrompt.includes(thought)&&!publicPrompt.includes(old))
   if(!failed){assert.ok(storedId);assert.ok(!publicPrompt.includes(storedId))}
  }
  if(mode.startsWith('forget-'))assert.equal(forgotten,true)
  if(failed||mode==='budget'||mode==='forget-before-choice')assert.equal(privateData,undefined)
  else{
   assert.deepEqual(privateData?.retainedThoughts,mode==='alongside'?[{text:thought},{text:old}]:[{text:thought}])
   assert.deepEqual(privateData.publicTopicCandidates,mode==='forget-after-choice'?[topics[0]]:topics)
  }
  const expected=failed?topics[0]:['first','alongside'].includes(mode)?topics[1]:undefined
  assert.equal(branch?.topic,expected)
  assert.deepEqual(r.calls,[...(lane==='episode'?['home']:[]),...(expected?['search']:[])])
 }))
}

test('omission during chosen deepening records the actual carried thought without writing its text',()=>temp(async dir=>{
 let r
 const thought='还想听一会儿窗外的雨声'
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 r=innerLifeRig(dir,{seed:false,extra:{beginDecisionTrace:o=>trace.begin(o),
   getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'})},
  reply:({p})=>p.startsWith('【Life 自主选择后的私域独处】')?{action:'consider_inner_life'}:
   {action:'consider_inner_life',deepen_inner_life:true,current_thought:thought}})
 assert.equal((await r.planner.tick()).result,'inner-life-considered')
 const run=trace.list().runs[0]
 assert.deepEqual(run.steps.filter(x=>x.kind==='instant-thought').map(x=>x.code).filter(x=>x.startsWith('not-proposed')),['not-proposed-carried'])
 assert.equal(run.steps.filter(x=>x.kind==='instant-thought'&&x.code==='offered-after-choice').length,1)
 assert.ok(!JSON.stringify(run).includes(thought));assert.deepEqual(r.store.retainedThoughts(scope),[])
}))

test('private topic selection merges only this committed batch with offered thoughts and keeps the immediate thought independent',()=>temp(async dir=>{
 const previous='有点惦记老唱片',current='这阵雨听起来很像鼓点',unrelated='另外一轮才想起的木盒',batch=['想知道远处的声音怎么传来','有点怀念在岸边听船鸣笛']
 let r,selection,writeReceipt,additionalReceipt,publicPrompt
 r=rig(dir,{native:true,seedThoughts:[previous],
  primaryChoice:()=>({action:'search_public_topic',current_thought:current,intention_updates:batch.map(text=>({op:'retain',text}))}),
  searchMemory:{getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>{
   writeReceipt=r.store.updateThoughts(req)
   additionalReceipt=r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:unrelated}],isCurrent:()=>true})
   return writeReceipt
  }},
  onSearchPrompt:p=>{publicPrompt=p;return {action:'search',topics:['声波传播','海洋地貌']}},
  onPrivateSearchChoice:(p,data)=>{selection=data;return {action:'stop'}}})
 const out=await r.planner.tick()
 assert.deepEqual(writeReceipt,{ok:true,changed:2});assert.deepEqual(additionalReceipt,{ok:true,changed:1})
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[previous,...batch,unrelated])
 assert.equal(selection.currentThought,current)
 assert.deepEqual(selection.retainedThoughts,[batch[1],batch[0],previous].map(text=>({text})))
 for(const text of [previous,current,...batch,unrelated])assert.ok(![publicPrompt,JSON.stringify(out),JSON.stringify(r.planner.status())].some(s=>s.includes(text)))
 assert.deepEqual(r.calls,[])
}))

test('rejected thought batch does not hand off an earlier valid row or commit a partial update',()=>temp(async dir=>{
 const {store}=rig(dir)
 let delivered=false
 const result=store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:'想起了小时候的花园'},{op:'retain',text:''}],isCurrent:()=>true,onRetained:()=>{delivered=true}})
 assert.equal(result.ok,false);assert.equal(delivered,false);assert.deepEqual(store.retainedThoughts(scope),[])
}))

for(const mode of ['new-ranking','faded','unavailable','released','search','search-revoked','owner','owner-revoked','manual']){
 test('ordinary continuation refreshes live reflections and recognitions after a verified observation: '+mode,()=>temp(async dir=>{
  const old='从之前的纸飞机想到缓慢尝试的乐趣',recent='观察细节后觉得不同角度各有意义',faded='隐约记得换个角度往往能有所发现'
  const oldWords='以前公开说过折纸的乐趣',recentWords='最近公开说过观察光影的变化'
  let r,ownerHandoff,ownerCurrentBefore,ownerCurrentAfter,revoked=false,primaryPrompt='',afterVisual='',publicPrompt='',recognitionReads=[],reflectionReads=[]
  const observed=()=>r?.store.hasVerifiedVideoVisual(BV,scope)===true
  const context=(text,live,words)=>({rows:[{id:'i-'+text.slice(0,5),insight:text}],isCurrent:live,
    ...(words?{publicSearchWords:()=>live()?{rows:[{id:'w-'+words.slice(0,4),ownText:words}],isCurrent:live}:null}:{})})
  const getReflection=({accountTag})=>{
   assert.equal(accountTag,scope);const fresh=observed();reflectionReads.push(fresh)
   if(!fresh)return context(old,()=>!revoked&&(!observed()||['new-ranking','search','unavailable','owner','owner-revoked'].includes(mode)),oldWords)
   if(mode==='unavailable')throw Error('reflection authority unavailable')
   if(mode==='faded')return null
   return context(recent,()=>!revoked,recentWords)
  }
  r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   getLifeReflectionContext:getReflection,
   ...(mode.startsWith('owner')?{
    getOwnerChatReadiness:()=>({eligible:true,mainAvailable:true,idleEligible:true,idleSourceKey:scope+':idle:fixture'}),
    runOwnerChat:async input=>{
     ownerHandoff=input.ownerLifeContext
     ownerCurrentBefore=ownerHandoff?.isCurrent()
     if(mode==='owner-revoked')revoked=true
     ownerCurrentAfter=ownerHandoff?.isCurrent()
     return {ok:ownerCurrentAfter,skipped:ownerCurrentAfter}
    }
   }:{}),
   getLifeRecognitionContext:({accountTag,limit,includeRestricted})=>{
    assert.equal(accountTag,scope);assert.equal(includeRestricted,false);recognitionReads.push({fresh:observed(),limit})
    return observed()&&mode==='faded'?context(faded,()=>!revoked):null
   }
  },primaryChoice:()=>({action:'browse_home'}),
  onContinuationPrompt:(p,action,id)=>{
   if(!observed())return {action,id,bvid:BV,...(action==='observe_video'?{viewDepth:'standard'}:{})}
   afterVisual=p
   if(mode==='released'){revoked=true;return {action:'consider_inner_life'}}
   if(mode.startsWith('owner'))return {action:'talk_to_owner',id:'owner-idle'}
   if(mode==='search'||mode==='search-revoked')return {action:'search_public_topic',id}
   return {action:'stop',stopReasonCode:'rest'}
  },
  onSearchPrompt:p=>{publicPrompt=p;if(mode==='search-revoked')revoked=true;return {action:'search',topic:'光影变化原理'}}
  })
  const result=mode==='manual'?await r.planner.startManualVideo():await r.planner.tick()
  primaryPrompt=r.prompts[0]
  assert.ok(r.store.hasVerifiedVideoVisual(BV,scope),JSON.stringify(result))
  assert.ok(afterVisual,JSON.stringify(result))
  if(mode==='manual'){
   assert.equal(reflectionReads.length,0);assert.equal(recognitionReads.length,0)
   for(const text of [old,recent,faded])assert.ok(!r.prompts.some(p=>p.includes(text)))
   return
  }
  assert.ok(primaryPrompt.includes(old))
  assert.ok(!afterVisual.includes(old))
  assert.equal(afterVisual.includes(recent),!['faded','unavailable'].includes(mode))
  assert.equal(afterVisual.includes(faded),mode==='faded')
  assert.ok(reflectionReads.includes(true))
  assert.ok(recognitionReads.some(x=>x.fresh&&x.limit===(['faded','unavailable'].includes(mode)?2:1)))
  if(mode.startsWith('owner')){
   assert.deepEqual(ownerHandoff?.reflections.map(row=>row.insight),[recent])
   assert.equal(ownerCurrentBefore,true);assert.equal(ownerCurrentAfter,mode==='owner')
   assert.equal(result.continuation.reason,mode==='owner'?'owner-contact-branch-skipped':'owner-contact-branch-blocked')
  }
  if(mode==='released')assert.equal(result.continuation.reason,'life-read-scope-changed')
  if(mode==='search'||mode==='search-revoked'){
   assert.ok(publicPrompt.includes(recentWords));assert.ok(!publicPrompt.includes(oldWords))
   for(const text of [old,recent,faded])assert.ok(!publicPrompt.includes(text))
   assert.equal(r.calls.includes('search'),mode==='search')
   if(mode==='search-revoked')assert.equal(result.continuation.reason,'public-search-scope-changed')
  }
 }))
}

for(const mode of ['memory-off','emotion-off','refresh-error'])test('live ordinary history refreshes configuration: '+mode,()=>temp(async dir=>{
 const cfg={...config(),mainSessionMemoryEnabled:true,emotionSystemEnabled:true,mainSessionMemoryHalfLifeDays:30}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>T})
 try{
  const {verifiedLifeActionEvent}=await import('../lib/life-action-memory.mjs')
  assert.equal(gateway.recordEvents([verifiedLifeActionEvent({action:'dynamic_post',sourceId:'refresh-action',accountTag:scope,at:T-1000,verified:true}),{kind:'comment',accountTag:scope,bvid:BV,key:'comment:public:refresh',text:'公开交流的真实文字',at:T-1000},{kind:'private-social',key:'private:owner-dm:'+'1'.repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:'我和主人讨论过星空观测。',at:T-1000}]).added,3)
  let changed=false,refreshes=0
  const refreshCfg=()=>{refreshes++;if(!changed)return;if(mode==='refresh-error')throw Error('config unavailable');if(mode==='memory-off')cfg.mainSessionMemoryEnabled=false;else cfg.emotionSystemEnabled=false}
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),a=host.indexOf('    getLifeQuietOwnerExperiences:('),b=host.indexOf('    runOwnerChat:async(',a)
  const adapters=new Function('cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','refreshCfg','return ({'+host.slice(a,b)+'})')(cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway,refreshCfg)
  const loaders=[adapters.getLifeQuietOwnerExperiences,adapters.getLifeCompletedActions,adapters.getLifePublicWords]
  const offers=loaders.map(load=>load({accountTag:scope}));assert.ok(offers.every(x=>x?.isCurrent()))
  changed=true
  for(let i=0;i<offers.length;i++){
   const before=refreshes
   assert.equal(offers[i].isCurrent(),mode==='emotion-off');assert.ok(refreshes>before)
   if(mode!=='emotion-off')assert.equal(loaders[i]({accountTag:scope}),null)
  }
 }finally{gateway.close()}
}))

test('quiet owner projection uses thought relevance without enlarging its four-row budget and revalidates selected IDs',()=>temp(async dir=>{
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30};let clock=T
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>clock})
 try{
  const topics=['星空观测与天文摄影','厨房收纳与餐具整理','海边散步与潮汐','园艺种植与花草','音乐欣赏与乐器']
  for(let i=0;i<topics.length;i++)assert.equal(gateway.recordEvents([{kind:'private-social',key:'private:owner-dm:'+String(i+1).repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:'我和主人讨论过'+topics[i]+'。',at:T-10000+i*1000}]).added,1)
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),a=host.indexOf('    getLifeQuietOwnerExperiences:('),b=host.indexOf('    getLifeCompletedActions:',a)
  const adapter=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+host.slice(a,b)+'})')(()=>{},cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  const baseline=adapter.getLifeQuietOwnerExperiences({accountTag:scope});assert.equal(baseline.rows.length,4);assert.ok(!baseline.rows.some(r=>r.summary.includes('星空观测')))
  const ranked=adapter.getLifeQuietOwnerExperiences({accountTag:scope,query:'星空观测'});assert.equal(ranked.rows.length,4);assert.match(ranked.rows[0].summary,/星空观测/);assert.equal(ranked.isCurrent(),true)
  const fallback=adapter.getLifeQuietOwnerExperiences({accountTag:scope,query:'量子火星'});assert.deepEqual(fallback.rows,baseline.rows)
  cfg.mainSessionMemoryEnabled=false;assert.equal(ranked.isCurrent(),false)
 }finally{gateway.close()}
}))

test('ordinary quiet recall carries instant and voluntarily retained thought into the next private read',()=>temp(async dir=>{
 const instant='星空观测',retained='天文摄影';let round=0;const queries=[]
 const r=innerLifeRig(dir,{seed:false,extra:{getLifeQuietOwnerExperiences:({query})=>{queries.push(query);return {rows:[{summary:'真实主人经历'}],isCurrent:()=>true}}},reply:()=>++round===1?{action:'consider_inner_life',current_thought:instant,intention_updates:[{op:'retain',text:retained}]}:{action:'skip'}})
 assert.equal((await r.planner.tick()).result,'inner-life-considered');r.advance(60);await r.planner.tick()
 assert.equal(queries[0],'');assert.ok(queries[1].includes(instant));assert.ok(queries[1].includes(retained));assert.equal(r.calls,2);assert.equal(r.external,0)
}))

for(const mode of ['recognition-full','relevance-full'])test('quiet owner budget keeps a recent real experience alongside prior material: '+mode,()=>temp(async dir=>{
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>T})
 const latest='我和主人最近交流了雨后散步的新感受。'
 const subjects=['天文摄影的取景','天文摄影的设备','天文摄影的星图','天文摄影的时间']
 const recognitions=['我原先愿意先理解不同观点。','我原先认为多观察能帮助理解。','我原先觉得耐心比较重要。','我原先喜欢独立整理印象。']
 try{
  for(let i=0;i<5;i++){
   const key='private:owner-dm:'+String(i+1).repeat(20)
   const summary=i===4?latest:'我和主人讨论过'+subjects[i]+'。'
   assert.equal(gateway.recordEvents([{kind:'private-social',key,source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text:summary,at:T-10000+i*1000}]).added,1)
   if(i<4&&mode==='recognition-full')assert.equal(gateway.recordPrivateInsights([{text:recognitions[i],visibility:'owner-private',subjectUid:'owner',sourceKey:key}]).added,1)
  }
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),a=host.indexOf('    getLifeQuietOwnerExperiences:('),b=host.indexOf('    getLifeCompletedActions:',a)
  const adapter=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+host.slice(a,b)+'})')(()=>{},cfg,{generation:()=>0,status:()=>({blocked:false})},()=>scope,{current:()=>true},gateway)
  const offer=adapter.getLifeQuietOwnerExperiences({accountTag:scope,query:'天文摄影'})
  assert.equal(offer.rows.length,4)
  assert.ok(offer.rows.some(row=>row.summary===latest))
  assert.equal(offer.rows.filter(row=>row.source==='owner-reflection').length,mode==='recognition-full'?3:0)
  if(mode==='relevance-full')assert.equal(offer.rows.filter(row=>row.summary.includes('天文摄影')).length,3)
  assert.equal(offer.isCurrent(),true)
  cfg.mainSessionMemoryEnabled=false;assert.equal(offer.isCurrent(),false)
 }finally{gateway.close()}
}))

test('ordinary Episode records delivery of carried instant thought without exporting private text',()=>temp(async dir=>{
 const thought='还想想风吹过树叶的声音'
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{beginDecisionTrace:o=>trace.begin(o)},
  primaryChoice:()=>({action:'browse_home',current_thought:thought}),
  onContinuationPrompt:p=>{assert.ok(p.includes(thought));return {action:'stop',stopReasonCode:'rest'}}})
 await r.planner.tick()
 assert.equal(r.modelCalls,2);assert.deepEqual(r.calls,['home'])
 const run=trace.list().runs[0]
 assert.equal(run.steps.filter(x=>x.kind==='instant-thought'&&x.code==='offered-next-decision').length,1)
 assert.ok(!JSON.stringify(run).includes(thought));assert.deepEqual(r.store.retainedThoughts(scope),[])
}))

test('saturated Episode world traces exact complete rows at dispatch and discloses omitted eligible sources',()=>temp(async dir=>{
 let r,observed=0
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const interests=Array.from({length:4},(_,i)=>({topic:String(i)+'兴趣'.repeat(27),stage:'stable'}))
 const actions=Array.from({length:4},(_,i)=>({action:'dynamic_post',summary:String(i)+'真实公开动态经历'.repeat(22)}))
 const words=[{ownText:'本轮未必能完整提供的公开表达'.repeat(24)},{ownText:'另一条公开表达'}]
 const reflections=[{insight:'可变更的反思'}],recognitions=[{insight:'仍可考虑的认识'}]
 const live=rows=>()=>({rows,isCurrent:()=>true})
 r=rig(dir,{native:true,choices:['stop'],searchMemory:{beginDecisionTrace:o=>trace.begin(o),getLifeWorldEvidence:()=>({interests}),
  getLifeCompletedActions:live(actions),getLifePublicWords:live(words),getLifeReflectionContext:live(reflections),getLifeRecognitionContext:live(recognitions),
  getRetainedThoughts:tag=>r.store.retainedThoughts(tag),updateRetainedThoughts:req=>r.store.updateThoughts(req)},
  onContinuationPrompt:p=>{
   observed++
   const line=p.split('\n').find(l=>l.startsWith('【Life 当前状态与兴趣证据】'))
   const world=JSON.parse(line.slice(line.indexOf('；{')+1))
   assert.ok(JSON.stringify(world).length<=1100)
   assert.match(p,/read-only-world:partial/)
   assert.doesNotMatch(p,/本轮未必能完整提供的公开表达/)
   // Retain the original live guard and only count rows actually in this call.
   for(const [kind,rows] of Object.entries({publicInterests:interests,recentCompletedPublicActions:actions,recentPublicWords:words,recentPublicReflections:reflections,subjectiveRecognitions:recognitions})){
    const delivered=world[kind]||[]
    assert.ok(delivered.every(row=>rows.some(source=>JSON.stringify(row)===JSON.stringify(source))))
   }
   return {action:'stop'}
  }})
 const result=await r.planner.tick()
 assert.equal(observed,1);assert.equal(r.modelCalls,2);assert.deepEqual(r.calls,['home']);assert.equal(result.continuation.reason,'fish-chose-rest')
 const steps=trace.list().runs.flatMap(x=>x.steps)
 const summary=kind=>steps.find(s=>s.type==='context-evidence'&&s.kind===kind)
 assert.equal(summary('publicInterests').candidateCount,4)
 assert.equal(summary('publicInterests').provided,4)
 assert.equal(summary('recentCompletedPublicActions').candidateCount,4)
 assert.ok(summary('recentCompletedPublicActions').provided<4)
 assert.equal(summary('recentPublicWords').candidateCount,2)
 assert.equal(summary('recentPublicWords').provided,0)
 assert.doesNotMatch(JSON.stringify(steps),/本轮未必能完整提供的公开表达|真实公开动态经历/)
}))


for(const variant of ['proceed','omit','false','quota','revoked','provider','invalid'])test('voluntary deeper solitude reselects the fresh ordinary menu only on a valid explicit request: '+variant,()=>temp(async dir=>{
 let r,call=0
 const thought='想起刚才窗边的风'
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 r=innerLifeRig(dir,{seed:false,limit:variant==='quota'?2:24,extra:{beginDecisionTrace:o=>trace.begin(o),canLifeSearchPublicTopic:()=>true},reply:({p,revokeGeneration})=>{
  call++
  if(call===1)return {action:'consider_inner_life',deepen_inner_life:true}
  if(call===2||variant==='invalid'){
   assert.match(p,/reselect_life/)
   if(variant==='revoked')revokeGeneration()
   if(variant==='provider')throw Object.assign(Error('fixture network'),{status:503})
   return {action:'consider_inner_life',current_thought:thought,...(variant==='omit'?{}:{reselect_life:variant==='invalid'?'true':variant!=='false'})}
  }
  assert.match(p,/刚才独处之后/)
  assert.ok(p.includes(thought))
  return {action:'skip'}
 }})
 const result=await r.planner.tick()
 assert.equal(result.result,'inner-life-considered')
 assert.equal(r.external,0)
 if(variant==='proceed'){
  assert.equal(call,3);assert.equal(result.reselection.result,'voluntary-rest')
  const runs=trace.list().runs
  assert.equal(runs.find(x=>x.innerLife)?.innerLife.reselectRequested,true)
  assert.equal(runs.find(x=>x.innerLife)?.innerLife.privateInstantThought,'accepted')
  assert.equal(runs.find(x=>x.trigger==='inner-life-reselection')?.steps[0]?.sourceRef?.length,16)
  assert.equal(r.events.status().timeline.filter(x=>x.result==='inner-life-considered').length,1)
 }else if(variant==='quota'){assert.equal(call,2);assert.equal(result.reselection.skipped,'quota')}
 else if(variant==='invalid'){assert.equal(call,3);assert.equal(result.reselection,undefined)}
 else{assert.equal(call,2);assert.equal(result.reselection,undefined)}
 assert.ok(!JSON.stringify(trace.list()).includes(thought))
 assert.deepEqual(r.store.retainedThoughts(scope),[])
}))

test('a provider failure cannot replace the latest same-account valid life choice',()=>temp(async dir=>{
 let calls=0
 const r=innerLifeRig(dir,{seed:false,reply:({p})=>{
  calls++
  if(calls===1)return {action:'consider_inner_life',current_thought:'我想再看看窗边的风'}
  if(calls===2)throw Object.assign(Error('fixture network'),{status:503})
  assert.match(p,/上一次同账号已记录生活选择与结果[^\n]*"action":"consider_inner_life","result":"inner-life-considered"/)
  assert.match(p,/最近一次未形成有效生活选择的记录[^\n]*"action":"unavailable","result":"model-or-execution-error"/)
  return {action:'skip'}
 }})
 await r.planner.tick();r.advance(60);assert.equal((await r.planner.tick()).ok,false)
 r.advance(60);assert.equal((await r.planner.tick()).result,'voluntary-rest');assert.equal(calls,3)
}))

test('ordinary diary distinguishes accepted, carried, released and absent instantaneous thought without prose',()=>temp(async dir=>{
 let r,n=0
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 r=innerLifeRig(dir,{seed:false,extra:{beginDecisionTrace:o=>trace.begin(o)},reply:()=>({action:'consider_inner_life',...([0,2].includes(n)?{current_thought:n++===0?'窗边的风令人好奇':null}:(n++,{}))})})
 for(const [code,label] of [['accepted','接纳了即时念头'],['not-proposed-carried','沿用已有即时念头'],['released','主动放下即时念头'],['not-proposed','本步未提出即时念头']]){
  assert.equal((await r.planner.tick()).result,'inner-life-considered')
  const last=trace.list().runs[0]
  assert.equal(last.innerLife.instantThought,code)
  const diary=buildLifeTimeline({lifeDecisions:r.events.status().timeline,now:r.clock})
  assert.ok(diary.some(x=>x.detail?.includes(label)))
  assert.ok(!JSON.stringify(diary).includes('窗边的风令人好奇'))
  r.advance(60)
 }
}))

test('verified thought reference is voluntary, one-input-only and does not persist the alias or private text',()=>temp(async dir=>{
 let r,n=0,priorRef
 const privateText='窗边的风让我想看看叶子'
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 r=innerLifeRig(dir,{seed:true,extra:{beginDecisionTrace:o=>trace.begin(o)},reply:({p})=>{
  const line=p.split('\n').find(l=>l.includes('thought_ref（仅本轮编号'))
  const refs=JSON.parse(line.slice(line.indexOf('：[')+1,line.indexOf(']。')+1))
  n++
  if(n===1){priorRef=refs[0].ref;return {action:'consider_inner_life',thought_ref:priorRef,current_thought:privateText}}
  assert.ok(refs.every(x=>x.ref!==priorRef))
  if(n===2)return {action:'skip',thought_ref:refs.find(x=>x.label.includes('即时')).ref,current_thought:privateText}
  if(n===3)return {action:'skip',thought_ref:priorRef}
  return {action:'skip'}
 }})
 for(const code of ['retained','instant','reference-rejected','not-proposed']){
  assert.equal((await r.planner.tick()).ok,true)
  const run=trace.list().runs[0]
  const choice=run.steps.find(s=>s.type==='model-choice')
  assert.equal(choice.thoughtLink,code)
  if(['instant','retained'].includes(code))assert.ok(run.steps.find(s=>s.type==='model-input').thoughtRefs.includes(choice.thoughtLinkRef))
  else assert.equal(choice.thoughtLinkRef,undefined)
  assert.equal(choice.retainedRef,code==='retained'?retainedThoughtReference(scope,r.store.retainedThoughts(scope)[0].id):undefined)
  assert.equal(run.steps.some(s=>s.kind==='instant-thought-repeat'&&s.code==='same-as-current'),code==='instant')
  assert.doesNotMatch(JSON.stringify(run),new RegExp(priorRef+'|'+privateText))
  r.advance(60)
 }
 assert.equal(r.calls,4);assert.equal(r.external,0);assert.equal(r.store.retainedThoughts(scope).length,1)
}))

test('intention-first actual ordinary planner takes private free thought before any menu and delivers it to the chosen capability, then revises after verified visual experience',()=>temp(async dir=>{
 let r,phase=0
 const first='想了解纸飞机在气流中为什么旋转',after='画面让自己想起了空气阻力',notes='画面中纸飞机越过木桌后落下'
 const prompts=[],trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 r=rig(dir,{native:true,thoughtSupport:true,visual:{...validVisual,perceptionHandoff:{video:{...validVisual.perceptionHandoff.video,modelDescription:notes}}},searchMemory:{
  beginDecisionTrace:o=>trace.begin(o),
  getLifeOwnerContinuityContext:()=>({rows:[{memoryKind:'experience',source:'owner-dm',summary:'上一段合法低敏交流经历。'.repeat(80),at:T-1000}],isCurrent:()=>true}),
  invokeMotivation:async p=>{
   prompts.push(p);assert.match(p,/^【Life 自主意愿 · 尚未提供行为候选】/);assert.doesNotMatch(p,/【本轮真正允许的动作|当前待办等专业能力行为菜单/);if(!p.includes('verifiedExperience'))assert.doesNotMatch(p,/"action":"browse_home"/)
   if(prompts.length===1){assert.ok(!r.calls.length);return JSON.stringify({current_thought:first})}
   if(p.includes('"kind":"video-metadata"'))assert.ok(p.includes('实际核验标题'),'new metadata must survive the original context budget')
   if(p.includes(notes)){assert.ok(r.store.hasVerifiedVideoVisual(BV,scope));return JSON.stringify({current_thought:after})}
   return '{}'
  }},
  primaryChoice:()=>{assert.equal(r.planner.inspectInstantThought().text,first);return {action:'browse_home'}},
  onContinuationPrompt:(p,_action,id)=>{
   if(phase===0){assert.ok(p.includes(first));phase++;return {action:'inspect_exploration',id,bvid:BV}}
   if(phase===1){assert.ok(p.includes(first));phase++;return {action:'observe_video',id,bvid:BV,viewDepth:'standard'}}
   assert.ok(p.includes(after));assert.equal(r.planner.inspectInstantThought().text,after);phase++;return {action:'stop'}
  }})
 const result=await r.planner.tick({force:true})
 assert.equal(result.action,'browse_home',JSON.stringify(result));assert.equal(phase,3,JSON.stringify(result));assert.ok(prompts.length>=2)
 assert.deepEqual(r.planner.inspectInstantThought(),{state:'current',text:after,at:T,phase:'experience',receipt:'not-proposed-carried',restartSaved:false})
 assert.equal(r.store.retainedThoughts(scope).length,0);assert.equal(r.planner.status().lifeRuns,r.modelCalls+prompts.length)
 assert.doesNotMatch(JSON.stringify(r.planner.status()),/想了解纸飞机|空气阻力/)
 assert.doesNotMatch(JSON.stringify(trace.list()),/想了解纸飞机|空气阻力/)
 assert.ok(trace.list().runs[0].steps.some(x=>x.kind==='free-motivation'&&x.code==='accepted'))
}))
for(const mode of ['no-thought','release','invalid','quota','provider-failure','scope-change'])test('intention-first actual ordinary planner preserves optional thought, scope and shared model budget: '+mode,()=>temp(async dir=>{
 let generation=0,revision=0,thoughtCalls=0,choices=0
 const thought='想知道鲸鱼的声音怎样传播',cfg={...config(),homeRecommendationsEnabled:false,autonomousPlannerDailyLimit:mode==='quota'?1:8}
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>T})
 const events=createLifeAgentEvents({stateDir:dir,getAccountTag:()=>scope,now:()=>T})
 const automaticSession=createAutomaticSessionScope(()=>({mode:'autonomous-life',revision}))
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>T,automaticSession,getConfig:()=>cfg,getTodos:()=>[],getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>generation,
  getLifeEvents:()=>events.peek(),offerLifeWake:x=>events.offer(x),settleLifeEvents:(...a)=>events.settle(...a),getLifeEventStatus:()=>events.status(),
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,mainAvailable:true}),
  getRetainedThoughts:tag=>store.retainedThoughts(tag),updateRetainedThoughts:req=>store.updateThoughts(req),
  invokeMotivation:async p=>{
   thoughtCalls++;assert.doesNotMatch(p,/"action":"talk_to_owner"/)
   if(mode==='provider-failure')throw Error('provider unavailable')
   if(mode==='scope-change')generation++
   if(mode==='invalid')return JSON.stringify({action:'talk_to_owner',current_thought:thought})
   return JSON.stringify(mode==='no-thought'?{}:{current_thought:thought})
  },invokeModel:async p=>{
   choices++;assert.equal(p.includes(thought),mode==='release')
   if(mode==='invalid')assert.equal(planner.inspectInstantThought().receipt,'format-rejected','malformed free phase is visible before a later legal choice')
   assert.match(p,/"action":"talk_to_owner"/)
   return JSON.stringify(mode==='release'?{action:'skip',current_thought:null}:{action:'skip'})
  },executeRead:()=>assert.fail('not allowed'),updateTodo:()=>assert.fail('not allowed'),reflect:()=>assert.fail('not allowed'),runOwnerChat:()=>assert.fail('not allowed')})
 const result=await planner.tick({force:true})
 assert.equal(thoughtCalls,mode==='quota'?0:1)
 assert.equal(choices,['provider-failure','scope-change'].includes(mode)?0:1,JSON.stringify(result))
 assert.equal(planner.status().lifeRuns,thoughtCalls+choices)
 assert.equal(planner.inspectInstantThought().state,mode==='release'?'released':'none')
 if(mode==='invalid')assert.equal(planner.inspectInstantThought().receipt,'not-proposed','the later legal choice independently settles omission')
 assert.equal(store.retainedThoughts(scope).length,0)
 revision++;assert.equal(planner.inspectInstantThought().state,'none')
}))

test('free motivation is not indirectly seeded by candidate-ranked public memories; the subsequent choice retains the exact original evidence',()=>temp(async dir=>{
 const cue={id:'a'.repeat(24),source:'interest-milestone',topic:'候选甲的飞行原理'}
 const independent='独立长期兴趣是海洋生物',recentTitle='最近真正观察过水母',directTitle='候选关联纸飞机的旧观察',related='按候选检索出的旧公开视频摘要'
 const visual=(bvid,title,recallRoute,memoryId)=>({bvid,title,recallRoute,memoryId,source:'decoded-public-video',frameCount:3,at:T-60000,sceneNotes:['透明物体在水中缓慢上升']})
 const visualRows=[visual(BV,directTitle,'direct','e-'+'a'.repeat(18)),visual(OTHER,recentTitle,'recent','e-'+'b'.repeat(18))]
 let freePrompt='',worldReads=0,visualReads=0
 const r=rig(dir,{native:true,thoughtSupport:true,primary:'skip',searchMemory:{
  getLifeIntentionCues:()=>[cue],
  getRecentLifeVideoMemory:async opts=>{visualReads++;assert.ok(opts.queries.includes(cue.topic));return visualRows},
  validateLifeVideoMemory:()=>true,
  getLifeWorldEvidence:opts=>{worldReads++;assert.equal(opts.query,cue.topic);return {interests:[{topic:independent,stage:'core'}],episodes:[{kind:'watch',stage:'clear',bvid:BV,summary:related,visibility:'public-event'}]}},
  invokeMotivation:async p=>{freePrompt=p;return JSON.stringify({current_thought:'今天想弄明白水母怎么游动'})}
 }})
 const result=await r.planner.tick({force:true})
 assert.equal(result.result,'voluntary-rest',JSON.stringify(result));assert.equal(worldReads,1);assert.equal(visualReads,1)
 assert.ok(freePrompt.includes(independent));assert.ok(freePrompt.includes(recentTitle));assert.ok(!freePrompt.includes(directTitle));assert.ok(!freePrompt.includes(related));assert.ok(!freePrompt.includes(cue.topic))
 assert.equal(r.prompts.length,1);assert.ok(r.prompts[0].includes(directTitle));assert.ok(r.prompts[0].includes(related));assert.ok(r.prompts[0].includes(cue.topic));assert.ok(r.prompts[0].includes('今天想弄明白水母怎么游动'))
 assert.equal(r.planner.status().lifeRuns,2);assert.equal(r.calls.length,0)
}))

test('intention-first private thought may choose an entirely new public direction without exposing its private text to query generation',()=>temp(async dir=>{
 let r,publicProposal=false,privateChoice=false
 const thought='想了解鲸鱼的声音与海水的关系'
 r=rig(dir,{native:true,thoughtSupport:true,primary:'search_public_topic',searchMemory:{
  invokeMotivation:async p=>JSON.stringify(p.includes('verifiedExperience')?{}:{current_thought:thought})
 },primaryChoice:()=>{assert.equal(r.planner.inspectInstantThought().text,thought);return {action:'search_public_topic'}},
 onSearchPrompt:p=>{publicProposal=true;assert.ok(!p.includes(thought));return {action:'search',topics:['鲸鱼声学','云层变化']}},
 onPrivateSearchChoice:(p,data)=>{privateChoice=true;assert.ok(p.includes(thought));assert.ok(data.publicTopicCandidates.includes('鲸鱼声学'));return {action:'search',topic:'鲸鱼声学'}},
 choices:['stop']})
 const result=await r.planner.tick({force:true})
 assert.equal(result.action,'search_public_topic',JSON.stringify(result));assert.equal(result.result,'verified-search-results',JSON.stringify(result))
 assert.ok(publicProposal&&privateChoice);assert.ok(r.calls.includes('search'));assert.equal(r.store.retainedThoughts(scope).length,0)
}))
test('manual ordinary consideration with no candidate and empty retained thoughts can consider inner life with no extra call',()=>temp(async dir=>{
 const r=innerLifeRig(dir,{seed:false,extra:{invokeMotivation:()=>assert.fail('quiet single decision must not create extra call')},reply:()=>({action:'consider_inner_life',current_thought:'只是想安静地待一会儿'})})
 const result=await r.planner.tick({force:true})
 assert.equal(result.result,'inner-life-considered',JSON.stringify(result));assert.equal(r.calls,1)
 assert.equal(r.planner.inspectInstantThought().text,'只是想安静地待一会儿');assert.equal(r.external,0)
}))

for(const scenario of ['verified','failed-receipt','skipped-without-proof','model-failure-after-receipt','choose'])test('intention-first non-Episode verified action has a final independent inner opportunity: '+scenario,()=>temp(async dir=>{
 const first='想整理最近的经历',after='整理后对自己的习惯有了新的认识'
 let calls=0,reflected=0,newChoices=0
 const r=innerLifeRig(dir,{seed:false,extra:{
  reflectionStatus:()=>({canAutoReflect:true}),
  reflect:async()=>{reflected++;return scenario==='failed-receipt'?{ok:false}:scenario==='skipped-without-proof'?{ok:true,skipped:'account-scope-unavailable'}:{ok:true,receiptId:'reflection-run:fixture'}},
  invokeMotivation:async p=>{
   calls++; if(calls===1){assert.equal(reflected,0);return JSON.stringify({current_thought:first})}
   assert.equal(reflected,1);assert.ok(p.includes('"verifiedExperience":{"action":"reflect","result":"completed"}'))
   assert.doesNotMatch(p,/"action":"skip"|【本轮真正允许的动作/)
   if(scenario==='model-failure-after-receipt')throw Error('provider failed after receipt')
   return JSON.stringify({current_thought:after,...(scenario==='choose'?{next:'choose_life'}:{})})
  }},reply:({p})=>{if(p.includes('刚才真实经历后的自主思考中')){newChoices++;assert.ok(p.includes(after));assert.doesNotMatch(p,/刚才独处之后/);return {action:'skip'}}assert.ok(p.includes(first));return {action:'reflect'}}})
 const result=await r.planner.tick({force:true})
 assert.equal(result.action,'reflect',JSON.stringify(result));assert.equal(result.result,['failed-receipt','skipped-without-proof'].includes(scenario)?'skipped':'completed',JSON.stringify(result))
 assert.equal(calls,['failed-receipt','skipped-without-proof'].includes(scenario)?1:2);assert.equal(reflected,1);assert.equal(r.planner.inspectInstantThought().text,['verified','choose'].includes(scenario)?after:first)
 assert.equal(r.store.retainedThoughts(scope).length,0);assert.equal(r.planner.status().lifeRuns,calls+1+newChoices);assert.equal(newChoices,scenario==='choose'?1:0);if(scenario==='choose')assert.equal(result.reselection?.result,'voluntary-rest')
}))

for(const mode of ['omit','choose'])test('intention-first terminal verified video can have a final private thought: '+mode,()=>temp(async dir=>{
 let r,motivationCalls=0,actions=0,newChoices=0
 const {createEmotionalState}=await import('../lib/emotional-state.mjs')
 const emotions=createEmotionalState({dataDir:dir,now:()=>T})
 const note='纸飞机越过一张木桌后落下',terminal='那一刻让我想起自己以前的好奇心',long='愿意慢慢了解纸飞机与生活中的空气流动'
 r=rig(dir,{native:true,thoughtSupport:true,visual:{...validVisual,perceptionHandoff:{video:{...validVisual.perceptionHandoff.video,modelDescription:note}}},
  // The fixture commits the genuine visual receipt before simulating an
  // already completed canonical Episode. No invented visual or write receipt.
  onVisualCommitted:id=>{
   assert.ok(r.store.hasVerifiedVideoVisual(BV,scope))
   const file=join(dir,'life-opportunities',scope+'.json'),data=JSON.parse(readFileSync(file,'utf8'))
   const ep=data.intentions.find(x=>x.id===id);ep.status='completed';ep.episodeStatus='completed'
   writeFileSync(file,JSON.stringify(data)+'\n')
  },
  searchMemory:{getLifeState:()=>emotions.snapshot({includeHistory:false}),
   recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.ok(isCurrent());return emotions.update({...feeling,source:'life-reflection',eventKey})},
   invokeMotivation:async p=>{
    motivationCalls++;if(p.includes(note)){
     assert.ok(r.store.hasVerifiedVideoVisual(BV,scope))
     const fresh=JSON.parse(p.split('不可由此推断真实交流结果。')[1].split('\n')[0])
     assert.equal(fresh.verifiedExperience.kind,'visual-observation');assert.ok(fresh.visual.notes.includes(note))
     assert.match(p,/当前没有预留紧接着的动作菜单/)
     return JSON.stringify({current_thought:terminal,intention_updates:[{op:'retain',text:long}],mood_update:{mood:'curious',intensity:2},...(mode==='choose'?{next:'choose_life'}:{})})
    }
    return '{}'
   }},
  primaryChoice:()=>({action:'browse_home'}),
  onContinuationPrompt:(p,_a,id)=>{if(p.includes('刚才真实经历后的自主思考中')){newChoices++;assert.ok(p.includes(terminal));assert.ok(!p.includes('刚才独处之后'));return {action:'skip'}}actions++;assert.ok(actions<=2,'a closed Episode cannot offer another action');return actions===1?{action:'inspect_exploration',id,bvid:BV}:{action:'observe_video',id,bvid:BV,viewDepth:'standard'}}
 })
 const result=await r.planner.tick({force:true})
 assert.equal(result.action,'browse_home',JSON.stringify(result));assert.equal(result.continuation.reason,'no-current-intention')
 assert.ok(result.continuation.episodeCompleted);assert.equal(actions,2);assert.equal(motivationCalls,4);assert.equal(result.thoughtReceipt.status,'saved');assert.deepEqual(r.store.retainedThoughts(scope).map(r=>r.text),[long]) // initial intention, verified home, metadata, terminal visual
 assert.equal(r.planner.inspectInstantThought().text,terminal);assert.equal(r.planner.inspectInstantThought().phase,'experience')
 assert.equal(r.events.status().videoStartsToday,1);assert.equal(newChoices,mode==='choose'?1:0);if(mode==='choose')assert.equal(result.reselection?.result,'voluntary-rest')
 assert.equal(emotions.snapshot().history.length,1);assert.equal(emotions.snapshot().history[0].mood,'curious')
}))

for(const mode of ['verified','unknown'])test('intention-first can think after a fully verified write bundle but never treats an uncertain child as success: '+mode,()=>temp(async dir=>{
 let r,writes=0,terminalCalls=0,freeCalls=0
 const note='纸飞机在木桌上停住后被轻轻抬起',terminal='刚完成了公开互动，想先安静一会儿'
 const writer=async (sub,tag,{decisionCurrent})=>{assert.equal(tag,scope);assert.equal(decisionCurrent(),true);writes++;return mode==='unknown'&&writes===2?{ok:false,status:'uncertain'}:{ok:true,status:'verified'}}
 writer.prepareBundle=async(actions,tag,{decisionCurrent})=>{assert.equal(decisionCurrent(),true);assert.equal(tag,scope);assert.equal(actions.length,2);return {ok:true,proof:{id:'proof'}}}
 writer.cancelBundle=()=>{}
 r=rig(dir,{native:true,thoughtSupport:true,visual:{...validVisual,perceptionHandoff:{video:{...validVisual.perceptionHandoff.video,modelDescription:note}}},searchMemory:{
  getLifePublicWriteVoice:()=> '同一角色',executeLifeWrite:writer,startLifeWriteBundle:(...a)=>r.store.startWriteBundle(...a),recordLifeWriteBundleChild:(...a)=>r.store.recordWriteBundleChild(...a),
  invokeMotivation:async p=>{
   freeCalls++;if(!p.includes('"actions":["collect_video","comment_video"]'))return '{}'
   terminalCalls++;assert.equal(writes,2);assert.match(p,/当前没有预留紧接着的动作菜单/)
   const fresh=JSON.parse(p.split('不可由此推断真实交流结果。')[1].split('\n')[0])
   assert.equal(fresh.verifiedExperience.kind,'verified-public-action')
   assert.equal(fresh.visual,undefined,'cached visual is not a fresh write experience')
   assert.equal(fresh.discussion,undefined)
   const background=JSON.parse(p.split('不是刚才的新观察）：')[1].split('\n')[0])
   assert.ok(background.priorVisualObservation.notes.includes(note))
   return JSON.stringify({current_thought:terminal})
  }
 },hostReply:(p,max,n)=>{
  if(p.startsWith('【Life 独立公开措辞】'))return JSON.stringify({parameters:[{action:'collect_video',folderTitle:'纸飞机'},{action:'comment_video',text:'这些细节真有意思'}]})
  if(n===0)return '{"action":"browse_home"}'
  const id=r.store.continuations()[0]?.id
  if(n===1)return JSON.stringify({action:'inspect_exploration',id,bvid:BV})
  if(n===2)return JSON.stringify({action:'observe_video',id,bvid:BV,viewDepth:'standard'})
  assert.equal(n,3,'final cognition must not start another menu choice')
  return JSON.stringify({action:'write_bundle',id,bvid:BV,actions:[{action:'collect_video'},{action:'comment_video',expressionStyle:'curious'}]})
 }})
 Object.assign(r.cfg,{autoVideoCollect:true,autoComment:true,commentDailyLimit:5,commentPerRound:1})
 const out=await r.planner.tick()
 assert.equal(writes,2);assert.equal(out.continuation.reason,mode==='verified'?'bundle-writes-verified':'bundle-write-unknown')
 assert.equal(terminalCalls,mode==='verified'?1:0);assert.equal(r.modelCalls,5)
 assert.equal(r.planner.status().lifeRuns,r.modelCalls+freeCalls)
 assert.equal(r.planner.inspectInstantThought().text,mode==='verified'?terminal:undefined)
 assert.equal(r.store.retainedThoughts(scope).length,0)
}))

test('intention-first preserves the original isolated public-search budget and does not take the reserved action slots',()=>temp(async dir=>{
 let r,calls=0
 r=rig(dir,{native:true,thoughtSupport:true,homeEnabled:false,primary:'search_public_topic',searchMemory:{invokeMotivation:async()=>{calls++;return '{}'}},
  onSearchPrompt:()=>({action:'search',topic:'天文学'}),choices:['stop']})
 r.cfg.autonomousPlannerDailyLimit=3
 const result=await r.planner.tick({force:true})
 assert.equal(result.action,'search_public_topic',JSON.stringify(result));assert.equal(result.result,'verified-search-results');assert.equal(calls,0)
 assert.ok(r.calls.includes('search'));assert.equal(r.planner.status().lifeRuns,3)
}))

test('intention-first new private phase cannot be called by the dedicated manual video diagnostic',()=>temp(async dir=>{
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{invokeMotivation:()=>assert.fail('diagnostic cannot run inner life')}})
 const result=await r.planner.startManualVideo()
 assert.equal(result.started,true,JSON.stringify(result));assert.equal(r.planner.inspectInstantThought().state,'none')
 assert.ok(r.store.hasVerifiedVideoVisual(BV,scope))
}))

test('intention-first unstarted resource admission refunds only the optional call, preserves the original ordinary decision and exact scope',()=>temp(async dir=>{
 let revision=0,attempt=0
 const thought='原本想眺望远处的天空'
 const automaticSession=createAutomaticSessionScope(()=>({mode:'autonomous-life',revision}))
 const r=innerLifeRig(dir,{seed:false,extra:{
  automaticSession,getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,mainAvailable:true}),
  invokeMotivation:()=>{attempt++;throw new LifeResourceAdmissionError('test-resource-busy')}
 },reply:()=>({action:'skip',current_thought:thought})})
 const result=await r.planner.tick({force:true})
 assert.equal(result.action,'skip',JSON.stringify(result));assert.equal(attempt,1);assert.equal(r.calls,1)
 assert.equal(r.planner.status().lifeRuns,1);assert.equal(r.planner.inspectInstantThought().text,thought)
 revision++;assert.equal(r.planner.inspectInstantThought().state,'none')
 assert.ok(!JSON.stringify(r.planner.status()).includes(thought))
}))


for(const variant of ['initial-admission','after-experience','retry-admission','stale-admission','provider'])test('Episode choice refunds only unstarted reservations and retains verified activity: '+variant,()=>temp(async dir=>{
 let steps=0,motivations=0
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{invokeMotivation:async()=>{motivations++;return '{}'}},onContinuationPrompt:(p,action,id,changeGeneration)=>{
   steps++
   if(steps===1&&variant==='after-experience')return {action:'inspect_exploration',id,bvid:BV}
   if(steps===1&&variant==='retry-admission')return {action:'inspect_exploration',id,bvid:'BV1abcde9999'}
   if(variant==='stale-admission')changeGeneration()
   if(variant==='provider')throw Error('provider failed after admission')
   throw new LifeResourceAdmissionError('life-resource-wait-timeout')
 }})
 const result=await r.planner.tick({force:true})
 assert.equal(result.action,'browse_home');assert.equal(result.result,'verified-home-candidates')
 assert.equal(r.planner.status().lifeRuns,r.modelCalls+motivations-(variant==='provider'?0:1))
 assert.equal(r.planner.status().modelFailureStreak,variant==='provider'?1:0)
 assert.equal(r.calls.filter(x=>x==='home').length,1)
 assert.equal(r.calls.filter(x=>x==='metadata').length,variant==='after-experience'?1:0)
 assert.equal(r.calls.includes('visual'),false)
 assert.equal(result.continuation.reason,variant==='provider'?'model-unavailable':variant==='stale-admission'?'account-changed':'model-resource-deferred')
 assert.equal(r.store.hasVerifiedVideoVisual(BV,scope),false)
}))


test('Episode preflight revocation before invoking the continuation model releases only that reservation',()=>temp(async dir=>{
 let r,worldReads=0
 r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{getLifeWorldEvidence:()=>{if(++worldReads===2)r.cfg.autonomousPlannerEnabled=false;return {}}},
  onContinuationPrompt:()=>assert.fail('must not invoke after revocation')})
 const out=await r.planner.tick({force:true})
 assert.equal(worldReads,2);assert.equal(r.modelCalls,1);assert.equal(r.planner.status().lifeRuns,1)
 assert.equal(out.result,'verified-home-candidates');assert.equal(out.continuation.reason,'life-read-scope-changed')
 assert.deepEqual(r.calls,['home']);assert.equal(r.planner.status().modelFailureStreak,0)
}))


for(const lane of ['ordinary','episode'])for(const variant of ['abstract','copy','private-fragment','owner-fragment','same-turn-retain','changed-thought','invalid-shape','public-reject','private-invent','scope-revoked','private-stop','no-hint'])test('approved instantaneous curiosity uses a bounded abstract hint, independent public preparation and exact selection: '+lane+' '+variant,()=>temp(async dir=>{
 const ownerSecret='锦绣温室未公开排期',secret='蓝瓷窗展览安排',thought='看见蓝瓷窗展览安排后突然想知道潮汐怎样改变海岸',hint='海岸侵蚀与潮汐机制',query='潮汐对海岸地貌的影响'
 const proposal=variant==='copy'?thought:variant==='private-fragment'?secret:variant==='owner-fragment'?ownerSecret:variant==='invalid-shape'?'https://example.test':hint
 const admitted=['abstract','public-reject','private-invent','scope-revoked','private-stop'].includes(variant)
 let prepared=0,selected=0,continuations=0,r
 const choice=id=>({action:'search_public_topic',...(id?{id}:{}),...(variant==='no-hint'?{}:{public_topic_proposal:proposal}),...(variant==='changed-thought'?{current_thought:'另一件私人念头'}:{}),...(variant==='same-turn-retain'?{intention_updates:[{op:'retain',text:hint}]}:{})})
 r=rig(dir,{native:true,thoughtSupport:true,primary:lane==='ordinary'?'search_public_topic':'browse_home',searchMemory:{invokeMotivation:async p=>p.includes('verifiedExperience')?'{}':JSON.stringify({current_thought:thought}),getLifeOwnerContinuityContext:()=>({rows:[{memoryKind:'experience',source:'owner-dm',summary:'主人之前提起'+ownerSecret,at:T-1000}],isCurrent:()=>true})},
 primaryChoice:()=>lane==='ordinary'?choice():{action:'browse_home'},
 onContinuationPrompt:(p,_action,id)=>{
   if(lane==='episode'&&++continuations===1){assert.ok(p.includes('public_topic_proposal'));return choice(id)}
   return {action:'stop',stopReasonCode:'rest'}
 },onSearchPrompt:p=>{
   prepared++;const data=JSON.parse(p.split('\n').at(-1));assert.equal(data.publicTopicProposal,admitted?hint:undefined)
   assert.ok(!p.includes(thought));assert.ok(!p.includes(secret));assert.ok(!p.includes(ownerSecret));assert.ok(!p.includes('另一件私人念头'))
   if(variant==='scope-revoked')r.cfg.autonomousPlannerEnabled=false
   return variant==='public-reject'?{action:'stop'}:{action:'search',topics:[query,...(admitted?[secret]:[])]}
 },onPrivateSearchChoice:(p,data)=>{
   selected++;assert.ok(data.publicTopicCandidates.includes(query));assert.ok(!data.publicTopicCandidates.includes(secret))
   return variant==='private-stop'?{action:'stop'}:{action:'search',topic:variant==='private-invent'?hint:query}
 }})
 const result=await r.planner.tick({force:true})
 assert.equal(prepared,1,JSON.stringify(result));assert.equal(selected,['public-reject','scope-revoked'].includes(variant)?0:1)
 const successful=!['public-reject','scope-revoked','private-invent','private-stop'].includes(variant)
 assert.equal(r.calls.includes('search'),successful,JSON.stringify(result))
 const rows=r.store.intentions({includeClosed:true}).filter(x=>x.source==='self-public-search')
 assert.equal(rows.length,successful?1:0);if(successful)assert.deepEqual(rows[0].publicSearchTopics,[query])
 assert.ok(!JSON.stringify(r.planner.status()).includes(thought));assert.ok(!JSON.stringify(rows).includes(secret))
}))

for(const mode of ['home','search','home-failure','empty-home','home-revoked','post-revoked','post-deferred','quota','manual'])test('verified initial episode experience reaches private motivation without depending on a memory admission: '+mode,()=>temp(async dir=>{
 const after='看到新的公开标题后想继续理解它',phases=[],continuations=[]
 const isSearch=mode==='search';let generation=0
 const r=rig(dir,{native:true,thoughtSupport:true,primary:isSearch?'search_public_topic':'browse_home',
  ...(mode==='home-failure'?{proof:{ok:false,videos:candidates.videos}}:mode==='empty-home'?{proof:{ok:true,verified:true,videos:[]}}:mode==='home-revoked'?{changeDuringRead:true}:{}),
  searchMemory:{getLifeAccountGeneration:()=>generation,invokeMotivation:async p=>{
   phases.push(p)
   if(!p.includes('verifiedExperience'))return '{}'
   if(mode!=='empty-home'){
    assert.match(p,/verifiedMetadataCandidates/)
    assert.ok(p.includes('真实首页候选甲'))
    assert.ok(p.includes('真实首页候选乙'))
    assert.doesNotMatch(p,/"kind":"visual-observation"|"frameCount":/)
   }
   if(mode==='post-revoked')generation++
   if(mode==='post-deferred')throw new LifeResourceAdmissionError('deferred','fixture')
   return JSON.stringify({current_thought:after})
  }},onSearchPrompt:()=>({action:'search',topic:'公开天文知识'}),onContinuationPrompt:p=>{continuations.push(p);return {action:'stop',stopReasonCode:'rest'}}})
 if(mode==='quota')r.cfg.autonomousPlannerDailyLimit=2
 const result=await r.planner.tick(mode==='manual'?{force:true,manualVideo:true}:{force:true})
 const post=phases.filter(p=>p.includes('verifiedExperience'))
 if(['home','search'].includes(mode)){
  assert.equal(result.result,isSearch?'verified-search-results':'verified-home-candidates',JSON.stringify(result))
  assert.equal(post.length,1,'the verified initial result must be considered once, not silently omitted or replayed')
  assert.equal(continuations.length,1);assert.ok(continuations[0].includes(after))
  assert.equal(r.planner.inspectInstantThought().text,after)
  assert.deepEqual(r.calls,[isSearch?'search':'home'])
 }else if(mode==='empty-home'){
  assert.equal(result.result,'verified-home-empty');assert.equal(post.length,1);assert.equal(continuations.length,0)
 }else if(['post-revoked','post-deferred'].includes(mode)){
  assert.equal(result.result,'verified-home-candidates');assert.equal(post.length,1)
  assert.equal(continuations.length,mode==='post-revoked'?0:1);assert.ok(continuations.every(p=>!p.includes(after)))
  assert.notEqual(r.planner.inspectInstantThought().text,after);assert.deepEqual(r.calls,['home'])
 }else{
  assert.equal(post.length,0);assert.ok(continuations.every(p=>!p.includes(after)))
 }
 assert.equal(r.planner.status().lifeRuns,r.modelCalls+phases.length-(mode==='post-deferred'?1:0))
 assert.equal(r.store.retainedThoughts(scope).length,0)
 assert.doesNotMatch(JSON.stringify(r.planner.status()),new RegExp(after))
}))

test('resuming a historical episode does not recreate the initial verified-experience motivation',()=>temp(async dir=>{
 let id;const phases=[]
 const r=rig(dir,{native:true,homeEnabled:false,thoughtSupport:true,primaryChoice:()=>({action:'resume_episode',id}),
  searchMemory:{invokeMotivation:async p=>{phases.push(p);return '{}'}},
  onContinuationPrompt:()=>({action:'stop',stopReasonCode:'rest'})})
 const opened=r.store.beginHomeDiscovery(READ,candidates,scope);assert.equal(opened.ok,true);id=opened.id
 const result=await r.planner.tick({force:true})
 assert.equal(result.action,'resume_episode',JSON.stringify(result));assert.match(result.continuation.reason,/fish-chose-rest/)
 assert.equal(phases.length,1);assert.ok(!phases[0].includes('verifiedExperience'));assert.deepEqual(r.calls,[])
 assert.equal(r.planner.status().lifeRuns,r.modelCalls+phases.length)
}))

for(const mode of ['verified','cancelled','revoked-after-receipt','resource-deferred'])test('new public-topic branch offers the real new episode to private thought exactly once: '+mode,()=>temp(async dir=>{
 let r,post=0,generation=0
 const thought='搜索新方向之后想理解这些标题',phases=[]
 r=rig(dir,{native:true,thoughtSupport:true,choices:['search_public_topic'],searchMemory:{getLifeAccountGeneration:()=>generation,
  invokeMotivation:async p=>{phases.push(p);if(!p.includes('"result":"verified-search-results"'))return '{}';post++;assert.ok(p.includes('真实首页候选甲'));assert.doesNotMatch(p,/"kind":"visual-observation"/)
   if(mode==='revoked-after-receipt')generation++
   if(mode==='resource-deferred')throw new LifeResourceAdmissionError('life-resource-wait-timeout')
   return JSON.stringify({current_thought:thought})}},onSearchPrompt:()=>mode==='cancelled'?{action:'stop'}:{action:'search',topic:'独立公开潮汐知识'}})
 const out=await r.planner.tick({force:true})
 if(mode==='cancelled'){assert.equal(post,0);assert.deepEqual(r.calls,['home']);return}
 assert.equal(out.continuation.reason,'branched-to-public-topic',JSON.stringify(out));assert.equal(post,1)
 assert.deepEqual(r.calls,['home','search']);assert.equal(r.store.intentions({includeClosed:true}).length,2)
 const original=r.store.intentions({includeClosed:true}).find(x=>x.sourceId===READ);assert.equal(original.episodeSteps,1)
 assert.equal(r.planner.inspectInstantThought().text===thought,mode==='verified')
 assert.equal(r.planner.status().lifeRuns,r.modelCalls+phases.length-(mode==='resource-deferred'?1:0))
}))

for(const mode of ['verified','failed','revoked-after-receipt'])test('commenter portfolio verified branch uses its own live canonical episode for optional thought: '+mode,()=>temp(async dir=>{
 let r,id,personId,eligible=true,post=0,read=0,choices=0
 const personKey='b'.repeat(24),title='评论者核验的公开作品标题',thought='看见这个公开作品标题后有了新好奇'
 r=rig(dir,{native:true,homeEnabled:false,thoughtSupport:true,personEvidence:()=>eligible?[{source:'public-person-observation',personKey,evidenceCount:2,evidenceDays:2,at:T}]:[],primaryChoice:()=>({action:'resume_episode',id}),
  searchMemory:{getLifeOpportunities:()=>r.store.list(),beginPublicPersonExploration:(...args)=>r.store.beginPublicPersonExploration(...args),
   executePublicPersonPortfolio:async(key,tag,isCurrent)=>{read++;assert.equal(tag,scope);assert.equal(key,personKey);assert.ok(isCurrent());return mode==='failed'?{ok:false}:{ok:true,personKey,videos:[{bvid:OTHER,title}]}},
   onVerifiedRead:async event=>{if(event.action==='inspect_public_person'&&mode==='revoked-after-receipt')eligible=false;return {ok:false}},
   invokeMotivation:async p=>{if(!p.includes('"result":"verified-public-portfolio"'))return '{}';post++;assert.ok(p.includes(title));assert.ok(!p.includes(personKey));return JSON.stringify({current_thought:thought})}},
  onContinuationPrompt:()=>++choices===1?{action:'inspect_commenter_works',id,personId}:{action:'stop',stopReasonCode:'rest'}})
 personId=r.store.list()[0].id
 const opened=r.store.beginHomeDiscovery(READ,candidates,scope);assert.ok(opened.ok);id=opened.id
 assert.ok(r.store.completeExploration(id,BV,{ok:true,bvid:BV,title:'原视频标题'},scope).ok)
 assert.ok(r.store.inspectVideoDiscussion(id,{ok:true,verified:true,bvid:BV,count:1,publicPersonIds:[personId]},scope).ok)
 const out=await r.planner.tick({force:true});assert.equal(read,1,JSON.stringify(out));assert.equal(post,mode==='verified'?1:0)
 if(mode!=='failed')assert.equal(out.continuation.reason,'branched-to-public-person',JSON.stringify(out))
 assert.equal(r.store.intentions({includeClosed:true}).find(x=>x.id===id).episodeSteps,3)
 assert.equal(r.planner.inspectInstantThought().text===thought,mode==='verified')
}))


test('exact current predecessor is optional: continue, move on, resume offered earlier thought, release, and start anew without a forced gap',()=>temp(async dir=>{
 let r,n=0,firstRef,secondRef
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 const refFrom=p=>p.match(/current_thought_from:"([a-f0-9]{16})"/)?.[1]
 r=innerLifeRig(dir,{extra:{beginDecisionTrace:o=>trace.begin(o)},reply:({p})=>{
   const stage=n++;const reference=refFrom(p)
   if(stage===0){assert.equal(reference,undefined);return {action:'consider_inner_life',current_thought:'想研究声音怎样形成'}}
   if(stage===1){firstRef=reference;assert.match(firstRef,/^[a-f0-9]{16}$/);return {action:'consider_inner_life',current_thought:'振膜怎样推动空气呢',current_thought_from:reference}}
   if(stage===2){secondRef=reference;assert.notEqual(secondRef,firstRef);return {action:'consider_inner_life',current_thought:'去逛首页看看新鲜的东西'}}
   if(stage===3){assert.notEqual(reference,secondRef);return {action:'consider_inner_life',current_thought:'话筒如何把空气的振动变成电信号',current_thought_from:firstRef}}
   if(stage===4)return {action:'consider_inner_life',current_thought:null,current_thought_from:reference}
   assert.equal(reference,undefined);return {action:'consider_inner_life',current_thought:'想安静看看窗外'}
 }})
 for(let i=0;i<6;i++){assert.equal((await r.planner.tick({force:true})).result,'inner-life-considered');r.advance()}
 const accepted=trace.list().runs.flatMap(x=>x.thoughtFlow.events).filter(x=>x.kind==='instant-thought'&&x.code==='accepted').sort((a,b)=>a.at-b.at)
 assert.equal(accepted.length,5);assert.equal(accepted[1].previousInstantRef,firstRef);assert.equal(accepted[1].semanticInstantRef,firstRef)
 assert.equal(accepted[2].previousInstantRef,secondRef);assert.equal(accepted[2].semanticInstantRef,undefined)
 assert.equal(accepted[3].semanticInstantRef,undefined);assert.equal(accepted[3].semanticEarlierRef,firstRef);assert.equal(accepted[4].previousInstantRef,undefined)
 assert.equal(r.calls,6);assert.equal(r.external,0);assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[r.marker])
 assert.doesNotMatch(JSON.stringify(trace.list()),/声音怎样形成|逛首页看看|话筒如何把空气的振动变成电信号/)
}))

test('successful home and metadata receipts remain independently linkable after a later model failure',()=>temp(async dir=>{
 let r
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 r=rig(dir,{native:true,thoughtSupport:true,primaryChoice:()=>({action:'browse_home',current_thought:'想看看有什么新鲜的'}),searchMemory:{beginDecisionTrace:traces.begin},
  onContinuationPrompt:(p,_action,id)=>{if(!r.store.continuations()[0]?.metadataAt)return {action:'inspect_exploration',id,bvid:BV};throw Error('provider timeout')}})
 const out=await r.planner.tick({force:true})
 assert.equal(out.result,'verified-home-candidates')
 const run=traces.list().runs[0],ledger=r.events.status({includeDiaryRefs:true}).timeline
 const rows=buildLifeTimeline({now:T,lifeDecisions:ledger,explorationEvidence:r.store.timelineEvidence({includeObservationRefs:true}),lifeTraceRuns:[run]})
 const home=rows.filter(x=>x.label==='浏览首页'),metadata=rows.filter(x=>x.label==='核验视频资料')
 assert.equal(home.length,1);assert.equal(metadata.length,1);assert.equal(home[0].relatedVideos.length,2)
 assert.equal(home[0].actionRef,run.thoughtFlow.events.find(x=>x.type==='model-choice'&&x.action==='browse_home').actionRef)
 assert.equal(metadata[0].actionRef,run.thoughtFlow.events.find(x=>x.type==='model-choice'&&x.action==='inspect_exploration').actionRef)
 assert.equal(metadata[0].title,'实际核验标题');assert.equal(rows.some(x=>x.label==='观察视频画面'),false)
}))


test('each exact original candidate read survives reload, failure and absent model settlement without inventing a watch',()=>temp(async dir=>{
 const r=rig(dir),s=r.store,refs=['1','2','3','4','5'].map(x=>x.repeat(16))
 const initial=s.beginHomeDiscovery(READ,candidates,scope,{actionRef:refs[0]});assert.ok(initial.ok)
 assert.ok(s.browseHomeMore(initial.id,{ok:true,verified:true,videos:[{bvid:'BV1abcde1259',title:'首页新增'}]},scope,{actionRef:refs[1]}).ok)
 assert.ok(s.completeExploration(initial.id,BV,{ok:true,bvid:BV,title:'原视频'},scope).ok)
 assert.ok(s.inspectCreatorSpace(initial.id,{ok:true,bvid:BV,creatorUid:'333',accountUid:cred.dedeuserid,videos:[{bvid:'BV1abcde1258',title:'作者作品'}]},scope,{actionRef:refs[2]}).ok)
 const search=s.beginPublicTopicExploration('声音科学',{ok:true,topic:'声音科学',videos:candidates.videos},scope,true,{actionRef:refs[3]});assert.ok(search.ok)
 assert.ok(s.refinePublicTopicExploration(search.id,'声波传播',{ok:true,topic:'声波传播',videos:[{bvid:'BV1abcde1257',title:'声波作品'}]},scope,true,{actionRef:refs[4]}).ok)
 const reloaded=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>T})
 const evidence=reloaded.timelineEvidence({includeObservationRefs:true}),rows=buildLifeTimeline({now:T,explorationEvidence:evidence,lifeDecisions:refs.map(actionRef=>({at:T,actionRef,mode:'active',failed:true}))})
 for(const [i,label] of ['浏览首页','继续浏览首页','查看作者作品','自主探索','自主探索'].entries()){
  const exact=rows.filter(x=>x.actionRef===refs[i]);assert.equal(exact.length,1);assert.equal(exact[0].label,label);assert.equal(exact[0].relatedVideos.length,i===0||i===3?2:1)
 }
 assert.equal(rows.some(x=>x.type==='video'||x.label==='观察视频画面'),false)
 assert.ok(reloaded.timelineEvidence().every(x=>!x.actionRef&&!x.traceEpisodeRef))
}))

test('actual planner links a retained motivation to a new instant, branches, links same-choice action, and releases both independently',()=>temp(async dir=>{
 let r,n=0,rootRef,childRef,retainedRef,retainedId
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 const root='好奇声音能否在水中传播',child='水中振膜如何振动',sibling='耳朵在水下怎样听见',newText='想安静看看窗外'
 r=innerLifeRig(dir,{extra:{beginDecisionTrace:o=>trace.begin(o),getInstantThoughtRecoveryScope:()=> 'a'.repeat(64)},reply:({p,store})=>{
  const current=p.match(/current_thought_from:"([a-f0-9]{16})"/)?.[1]
  const line=p.split('\n').find(l=>l.includes('thought_ref（仅本轮编号'))
  const aliases=JSON.parse(line.slice(line.indexOf('：[')+1,line.indexOf(']。')+1));const newAlias=aliases.find(row=>row.label.includes('本回答中新形成')).ref
  const row=store.retainedThoughts(scope)[0]
  switch(n++){
   case 0: retainedId=row.id;retainedRef=retainedThoughtReference(scope,row.id);assert.ok(p.includes(retainedRef));return {action:'consider_inner_life',current_thought:root,current_thought_from:retainedRef,thought_ref:newAlias}
   case 1: rootRef=current;assert.ok(p.includes(root));assert.ok(p.includes('明确由此生发的念头'));return {action:'consider_inner_life',current_thought:child,current_thought_from:rootRef}
   case 2: childRef=current;assert.ok(p.includes('明确由此生发的念头'));assert.ok(p.includes(rootRef));assert.ok(p.includes(root));return {action:'consider_inner_life',current_thought:sibling,current_thought_from:rootRef}
   case 3: assert.notEqual(current,rootRef);return {action:'consider_inner_life',current_thought:null,intention_updates:[{op:'release',id:retainedId}]}
   default: assert.equal(current,undefined);assert.ok(!p.includes(root)&&!p.includes(child)&&!p.includes(sibling)&&!p.includes(r.marker));return {action:'consider_inner_life',current_thought:newText,current_thought_from:retainedRef,thought_ref:newAlias}
  }
 }})
 for(let i=0;i<5;i++){
  const result=await r.planner.tick({force:true});assert.equal(result.result,'inner-life-considered',JSON.stringify({i,result,n}))
  if(i===3){assert.equal(r.planner.inspectInstantThought().state,'released');assert.deepEqual(r.store.retainedThoughts(scope),[]);assert.equal(existsSync(join(dir,'instant-thought-recovery','current.json')),false)
   r.advance();assert.equal((await r.planner.tick({force:true})).skipped,'nothing-to-do');assert.equal(n,4)
   // Simulate a later independently admitted private context, never create a wake from the released thought.
   assert.ok(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:'后来形成的其他兴趣'}],isCurrent:()=>true}).ok)
  }
  r.advance()
 }
 const all=trace.list().runs.flatMap(row=>row.thoughtFlow.events).sort((a,b)=>a.at-b.at)
 const accepted=all.filter(e=>e.kind==='instant-thought'&&e.code==='accepted')
 assert.equal(all.filter(e=>e.kind==='instant-thought-relation'&&e.code==='origin-offered').length,3)
 assert.doesNotMatch(JSON.stringify(all),/originProof/)
 assert.equal(accepted.length,4);assert.equal(accepted[0].semanticRetainedRef,retainedRef);assert.equal(accepted[1].semanticInstantRef,rootRef);assert.equal(accepted[2].semanticEarlierRef,rootRef);assert.equal(accepted[2].previousInstantRef,childRef)
 assert.equal(accepted[3].semanticRetainedRef,undefined);assert.equal(accepted[3].semanticEarlierRef,undefined)
 assert.ok(all.some(e=>e.kind==='instant-thought-relation'&&e.code==='reference-rejected'))
 assert.ok(all.some(e=>e.kind==='retained-thought-lifecycle'&&e.code==='released'&&e.retainedRef===retainedRef))
 const choices=all.filter(e=>e.type==='model-choice');assert.equal(choices[0].thoughtLink,'instant');assert.equal(choices[0].instantRef,accepted[0].instantRef)
 assert.equal(choices[4].thoughtLink,'instant');assert.equal(choices[4].instantRef,accepted[3].instantRef)
 assert.equal(r.planner.inspectInstantThought().text,newText);assert.equal(r.external,0);assert.equal(r.calls,5)
 assert.doesNotMatch(JSON.stringify(all),new RegExp([root,child,sibling,newText,retainedId].join('|')))
}))


test('real free motivation derives an immediate thought from retained interest, then drives a separately verified home read',()=>temp(async dir=>{
 let r,retainedRef,motivationCalls=0
 const long='想慢慢了解纸飞机与气流',instant='想看看最近有没有纸飞机气流视频'
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:[long],searchMemory:{beginDecisionTrace:o=>traces.begin(o),invokeMotivation:async p=>{
  if(motivationCalls++>0)return '{}'
  assert.ok(p.includes(long));assert.ok(p.includes(retainedRef));assert.doesNotMatch(p,/当前唯一候选菜单/)
  return JSON.stringify({current_thought:instant,current_thought_from:retainedRef})
 }},hostReply:(p,_max,n)=>{
  if(n>0)return JSON.stringify({action:'stop',stopReasonCode:'rest'})
  assert.ok(p.includes(instant));const line=p.split('\n').find(x=>x.includes('thought_ref（仅本轮编号'))
  const aliases=JSON.parse(line.slice(line.indexOf('：[')+1,line.indexOf(']。')+1));return JSON.stringify({action:'browse_home',thought_ref:aliases.find(x=>x.label.includes('仍在延续')).ref})
 }})
 retainedRef=retainedThoughtReference(scope,r.store.retainedThoughts(scope)[0].id)
 const result=await r.planner.tick({force:true});assert.equal(result.action,'browse_home',JSON.stringify(result));assert.ok(r.calls.includes('home'))
 const events=traces.list().runs[0].thoughtFlow.events,formed=events.find(e=>e.kind==='instant-thought'&&e.semanticRetainedRef===retainedRef)
 assert.ok(formed);const choice=events.find(e=>e.type==='model-choice'&&e.action==='browse_home');assert.equal(choice.instantRef,formed.instantRef);assert.equal(choice.thoughtLink,'instant')
 assert.ok(events.some(e=>['execution-result','action-result'].includes(e.type)&&e.action==='browse_home'&&e.actionRef===choice.actionRef));assert.doesNotMatch(JSON.stringify(events),new RegExp(long+'|'+instant))
}))


test('rest choice allows direct long thought, independent release and persistence without turning thoughts into work',()=>temp(async dir=>{
 let r,step=0,retainedId
 const initial='以后想到旧玩具时还想了解它们的来历',revised='更愿意关注旧玩具留下的生活痕迹',instant='想知道窗外的风从哪里来'
 r=innerLifeRig(dir,{seed:false,extra:{
   getLifeQuietOwnerExperiences:()=>({rows:[{summary:'一次合法的低敏交流经历'}],isCurrent:()=>true}),
   getInstantThoughtRecoveryScope:()=> 'a'.repeat(64)
 },reply:({p,store})=>{
   assert.match(p,/可以直接形成，也可以在即时念头、过去的经历或自然联想中逐渐形成/)
   assert.match(p,/即使尚无答案或从未付诸行动/)
   assert.match(p,/即时想法与长期想法的去留彼此独立/)
   const rows=store.retainedThoughts(scope)
   if(step===0){assert.equal(rows.length,0);assert.doesNotMatch(p,/【当前即时想法/)}
   if(step===1){retainedId=rows[0].id;assert.ok(p.includes(initial))}
   if(step===2){assert.ok(p.includes(instant));assert.equal(rows[0].text,initial)}
   if(step===3){assert.doesNotMatch(p,new RegExp(instant));assert.ok(p.includes(initial))}
   if(step===4){assert.equal(rows[0].text,revised);assert.ok(p.includes(instant))}
   if(step===5){assert.equal(rows.length,0);assert.ok(p.includes(instant));assert.ok(!p.includes(revised))}
   const sidecar=[
     {intention_updates:[{op:'retain',text:initial}]},
     {current_thought:instant},
     {current_thought:null},
     {current_thought:instant,intention_updates:[{op:'revise',id:retainedId,text:revised}]},
     {intention_updates:[{op:'release',id:retainedId}]},
     {current_thought:null}
   ][step++]
   return {action:'skip',...sidecar}
 }})
 for(let i=0;i<6;i++){
   const result=await r.planner.tick({force:true})
   assert.equal(result.result,'voluntary-rest',JSON.stringify({i,result,step}))
   const stored=r.store.retainedThoughts(scope),current=r.planner.inspectInstantThought()
   assert.deepEqual(stored.map(x=>x.text),i<3?[initial]:i===3?[revised]:[])
   if([1,3,4].includes(i))assert.equal(current.text,instant)
   else assert.ok(current.state==='released'||current.state==='none',JSON.stringify(current))
   r.advance()
 }
 assert.equal(r.external,0)
 assert.equal(r.calls,6)
 assert.equal(existsSync(join(dir,'instant-thought-recovery','current.json')),false)
 const reopened=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>r.clock})
 assert.deepEqual(reopened.retainedThoughts(scope),[])
}))


test('menu-free Life settles direct and derived long thoughts, refreshes the menu, revises and releases independently',()=>temp(async dir=>{
 let clock=T,round=0,choices=0,rootRef,derivedId,directId,derivedRef
 const initial='为什么旧收音机会发出噪声',derived='想慢慢了解旧收音机声音与电路的关系',direct='想以后还留意城市夜色',revised='喜欢旧收音机保留的声音记忆',newInstant='想知道天线怎样接收信号'
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>clock})
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>clock})
 const cfg={...config(),homeRecommendationsEnabled:false}
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock,getConfig:()=>cfg,getTodos:()=>[],getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>1,
  getInstantThoughtRecoveryScope:()=> 'a'.repeat(64),getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,mainAvailable:true}),
  beginDecisionTrace:o=>traces.begin(o),getRetainedThoughts:store.retainedThoughts,updateRetainedThoughts:store.updateThoughts,
  invokeMotivation:async p=>{
   assert.match(p,/尚未提供行为候选/);assert.doesNotMatch(p,/"action":"talk_to_owner"/)
   assert.match(p,/intention_updates/)
   const ref=p.match(/current_thought_from:"([a-f0-9]{16})"/)?.[1]
   switch(round++){
    case 0:return JSON.stringify({current_thought:initial,intention_updates:[{op:'retain',text:direct}]})
    case 1:rootRef=ref;assert.ok(p.includes(initial)&&ref);assert.match(p,/instant_from/);return JSON.stringify({current_thought:null,intention_updates:[{op:'retain',text:derived,instant_from:ref}]})
    case 2:assert.equal(ref,undefined);assert.ok(p.includes(derivedRef));return JSON.stringify({current_thought:newInstant,current_thought_from:derivedRef})
    case 3:assert.ok(ref&&p.includes(newInstant));return JSON.stringify({intention_updates:[{op:'revise',id:derivedId,text:revised,instant_from:ref},{op:'release',id:directId}]})
    case 4:return JSON.stringify({intention_updates:[{op:'release',id:derivedId}]})
    default:return JSON.stringify({current_thought:null})
   }
  },
  invokeModel:async p=>{
   const rows=store.retainedThoughts(scope)
   if(choices===0){directId=rows[0].id;assert.ok(p.includes(direct)&&p.includes(initial))}
   if(choices===1){derivedId=rows.find(r=>r.text===derived).id;derivedRef=retainedThoughtReference(scope,derivedId);assert.ok(p.includes(derived)&&p.includes(derivedRef));assert.ok(!p.includes(initial))}
   if(choices===2)assert.ok(p.includes(newInstant)&&p.includes(derived))
   if(choices===3){assert.ok(p.includes(revised));assert.ok(!p.includes(derived)&&!p.includes(direct))}
   if(choices>=4){assert.ok(!p.includes(revised)&&!p.includes(direct));assert.equal(rows.length,0)}
   if(choices===4)assert.ok(p.includes(newInstant))
   if(choices===5)assert.ok(!p.includes(newInstant))
   choices++;return '{"action":"skip"}'
  },executeRead:()=>assert.fail('no read'),updateTodo:()=>assert.fail('no todo'),reflect:()=>assert.fail('no reflect'),runOwnerChat:()=>assert.fail('no chat')})
 for(let i=0;i<6;i++){
  const r=await planner.tick({force:true});assert.equal(r.result,'voluntary-rest',JSON.stringify({r,i,round,choices}))
  if([0,1,3,4].includes(i))assert.equal(r.thoughtReceipt.status,'saved',JSON.stringify(r))
  clock+=6*60_000
 }
 assert.equal(choices,6);assert.equal(round,6);assert.equal(planner.status().lifeRuns,12)
 assert.equal(planner.inspectInstantThought().state,'released')
 assert.deepEqual(store.retainedThoughts(scope),[])
 const events=traces.list().runs.flatMap(r=>r.thoughtFlow.events)
 const formed=events.find(e=>e.kind==='retained-thought-lifecycle'&&e.code==='retained'&&e.retainedRef===derivedRef)
 assert.equal(formed.instantRef,rootRef)
 assert.ok(events.some(e=>e.kind==='instant-thought'&&e.semanticRetainedRef===derivedRef))
 assert.ok(events.some(e=>e.kind==='retained-thought-lifecycle'&&e.code==='revised'&&e.retainedRef===derivedRef&&e.instantRef&&e.instantRef!==rootRef))
 assert.doesNotMatch(JSON.stringify(events),new RegExp([initial,derived,direct,revised,newInstant,derivedId,directId].join('|')))
 assert.deepEqual(createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>clock}).retainedThoughts(scope),[])
}))

for(const mode of ['forged-source','forged-id','generation-change','illegal-action','failed-store'])test('menu-free retained proposals preserve exact scope, atomic update and trace: '+mode,()=>temp(async dir=>{
 let generation=1,choiceCalls=0
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>T})
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const seed='想慢慢了解声音来源',wanted='另一个愿意保留的想法'
 assert.ok(store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:seed}],isCurrent:()=>true}).ok)
 const prior=store.retainedThoughts(scope)[0]
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>T,getConfig:()=>({...config(),homeRecommendationsEnabled:false}),getTodos:()=>[],getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>generation,
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,mainAvailable:true}),beginDecisionTrace:o=>traces.begin(o),
  getRetainedThoughts:store.retainedThoughts,updateRetainedThoughts:mode==='failed-store'?()=>({ok:false,error:'life-opportunities-ledger-busy'}):store.updateThoughts,
  invokeMotivation:async()=>{
   if(mode==='generation-change')generation++
   return JSON.stringify({...(mode==='illegal-action'?{action:'talk_to_owner'}:{}),intention_updates:[
     {op:'retain',text:wanted,...(mode==='forged-source'?{instant_from:'f'.repeat(16)}:{})},
     ...(mode==='forged-id'?[{op:'release',id:'unoffered'}]:[])
   ]})
  },invokeModel:async p=>{choiceCalls++;assert.equal(p.includes(wanted),mode==='forged-source');assert.ok(p.includes(seed));return '{"action":"skip"}'},
  executeRead:()=>assert.fail('no read'),updateTodo:()=>assert.fail('no todo'),reflect:()=>assert.fail('no reflect'),runOwnerChat:()=>assert.fail('no chat')})
 await planner.tick({force:true})
 assert.equal(choiceCalls,mode==='generation-change'?0:1)
 assert.deepEqual(store.retainedThoughts(scope).map(r=>r.text),mode==='forged-source'?[seed,wanted]:[seed])
 const events=traces.list().runs.flatMap(r=>r.thoughtFlow?.events||[])
 assert.equal(events.some(e=>e.kind==='retained-thought-lifecycle'&&e.code==='retained'),mode==='forged-source')
 assert.equal(events.some(e=>e.kind==='retained-thought-lifecycle'&&e.instantRef),false)
 if(mode==='forged-source')assert.ok(events.some(e=>e.kind==='retained-thought-relation'&&e.code==='reference-rejected'))
 assert.doesNotMatch(JSON.stringify(events),new RegExp(wanted+'|'+prior.id))
}))


test('retained provenance can cite an offered earlier focus but never resurrect a released source',()=>temp(async dir=>{
 let r,n=0,firstRef,retainedId
 const first='想知道树叶为什么能响',second='想了解雨滴怎样落下',long='愿意在以后继续留意植物的声音'
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock||T})
 r=innerLifeRig(dir,{seed:false,extra:{beginDecisionTrace:o=>traces.begin(o),getLifeQuietOwnerExperiences:()=>({rows:[{summary:'合法低敏经历'}],isCurrent:()=>true})},reply:({p,store})=>{
  const current=p.match(/current_thought_from:"([a-f0-9]{16})"/)?.[1]
  switch(n++){
   case 0:return {action:'skip',current_thought:first}
   case 1:firstRef=current;return {action:'skip',current_thought:second}
   case 2:assert.ok(firstRef&&p.includes(firstRef)&&p.includes(first)&&current!==firstRef);return {action:'skip',current_thought:null,intention_updates:[{op:'retain',text:long,instant_from:firstRef}]}
   default:retainedId=store.retainedThoughts(scope)[0].id;assert.ok(!p.includes(firstRef)&&!p.includes(first));return {action:'skip',intention_updates:[{op:'revise',id:retainedId,text:'愿意随生活改变自己的想法',instant_from:firstRef}]}
  }
 }})
 for(let i=0;i<4;i++){const result=await r.planner.tick({force:true});assert.equal(result.result,'voluntary-rest');r.advance()}
 const all=traces.list().runs.flatMap(r=>r.thoughtFlow.events)
 assert.ok(all.some(e=>e.kind==='retained-thought-lifecycle'&&e.code==='retained'&&e.instantRef===firstRef))
 assert.ok(all.some(e=>e.kind==='retained-thought-lifecycle'&&e.code==='revised'&&!e.instantRef))
 assert.ok(all.some(e=>e.kind==='retained-thought-relation'&&e.code==='reference-rejected'))
 assert.equal(r.planner.inspectInstantThought().state,'released')
 assert.equal(r.store.retainedThoughts(scope)[0].text,'愿意随生活改变自己的想法')
}))

test('continuous menu-free thinking commits actual thought and emotion, follows explicit stay, then rests without a menu or tool',()=>temp(async dir=>{
 const {createEmotionalState}=await import('../lib/emotional-state.mjs')
 const emotions=createEmotionalState({dataDir:dir,now:()=>T})
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const first='自在地想起傍晚的森林',second='想想风声为何让我平静'
 let calls=0,ref
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
  beginDecisionTrace:o=>traces.begin(o),getLifeState:()=>emotions.snapshot({includeHistory:false}),
  recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.ok(isCurrent());return emotions.update({...feeling,eventKey})},
  invokeMotivation:async prompt=>{
   calls++;assert.doesNotMatch(prompt,/"action":"browse_home"/)
   if(calls===1)return JSON.stringify({next:'think',current_thought:first,mood_update:{mood:'calm',intensity:2}})
   if(calls===2){
    assert.ok(prompt.includes(first));assert.match(prompt,/"mood":"calm"/)
    ref=r.planner.inspectInstantThought({includeReference:true}).ref
    return JSON.stringify({next:'think',current_thought:second,current_thought_from:ref})
   }
   if(calls===3){assert.ok(prompt.includes(second));return JSON.stringify({next:'think',keep_current_thought:true})}
   assert.equal(calls,4);assert.ok(prompt.includes(second));assert.match(prompt,/上次明确想留着它距今 0 分钟/);return JSON.stringify({next:'rest'})
  }
 },hostReply:()=>assert.fail('free rest cannot dispatch an action menu')})
 const result=await r.planner.tick()
 assert.equal(result.result,'voluntary-rest',JSON.stringify(result));assert.equal(calls,4)
 assert.equal(r.modelCalls,0);assert.deepEqual(r.calls,[]);assert.equal(r.planner.status().lifeRuns,4)
 assert.equal(r.planner.inspectInstantThought().state,'released')
 const flow=traces.list().runs[0].thoughtFlow.events
 assert.ok(flow.some(x=>x.semanticInstantRef===ref))
 assert.ok(flow.some(x=>x.kind==='free-motivation'&&x.selection==='rest'))
 assert.ok(flow.some(x=>x.kind==='instant-thought'&&x.reason==='focus-kept'))
 assert.ok(flow.some(x=>x.kind==='instant-thought'&&x.reason==='focus-not-renewed'))
 assert.ok(flow.some(x=>x.kind==='free-private-feeling'&&x.code==='recorded'))
 assert.doesNotMatch(JSON.stringify(traces.list()),/自在地想起|风声为何/)
}))

for(const mode of ['record','omitted','disabled'])test('free rest final JSON contract independently permits current feelings without fabricating an event: '+mode,()=>temp(async dir=>{
 const {createEmotionalState}=await import('../lib/emotional-state.mjs')
 const emotions=createEmotionalState({dataDir:dir,now:()=>T,isEnabled:()=>mode!=='disabled'})
 let prompt='',calls=0,writes=0
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   getLifeState:()=>emotions.snapshot({includeHistory:false}),
   recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.ok(isCurrent());writes++;return emotions.update({...feeling,source:'life-reflection',eventKey})},
   invokeMotivation:async p=>{prompt=p;calls++;return JSON.stringify({next:'rest',...(mode==='record'?{mood_update:{mood:'calm',intensity:2}}:{})})}
 },hostReply:()=>assert.fail('rest does not require another model or action menu')})
 if(mode==='disabled')r.cfg.emotionSystemEnabled=false
 const result=await r.planner.tick()
 assert.equal(result.result,'voluntary-rest');assert.equal(calls,1);assert.equal(r.modelCalls,0);assert.deepEqual(r.calls,[])
 const contract=prompt.split('\n').find(line=>line.startsWith('只返回一个 JSON 对象：'))
 assert.ok(contract)
 if(mode==='disabled')assert.doesNotMatch(contract,/mood_update/)
 else assert.match(contract,/请先答 mood_update.*无变化填 null/)
 assert.equal(writes,mode==='record'?1:0)
 const state=emotions.snapshot()
 assert.equal(state.history.length,writes)
 if(writes){assert.equal(state.history[0].source,'life-reflection');assert.equal(state.history[0].layerState.status,'current');assert.ok(state.history[0].layerState.feelings.some(row=>row.mood==='calm'))}
}))

for(const [label,reply,expected] of [
 ['explicit public category',{next:'rest',restReasonCode:'need-rest'},'need-rest'],
 ['old model omission',{next:'rest'},''],
 ['untrusted reason text',{next:'rest',restReasonCode:'私密内容 secret 1234567'},'']
])test('first free rest preserves the existing safe reason without requiring a reason or invoking another model: '+label,()=>temp(async dir=>{
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 let calls=0
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
  beginDecisionTrace:o=>traces.begin(o),
  invokeMotivation:async prompt=>{
   calls++;assert.match(prompt,/restReasonCode/);assert.match(prompt,/不必先有具体想法/)
   assert.doesNotMatch(prompt,/"action":"browse_home"/)
   return JSON.stringify(reply)
  }
 },hostReply:()=>assert.fail('rest must not require the life menu or a second model')})
 const result=await r.planner.tick()
 assert.equal(result.result,'voluntary-rest');assert.equal(result.restReasonCode,expected)
 assert.equal(calls,1);assert.equal(r.modelCalls,0);assert.deepEqual(r.calls,[])
 assert.equal(r.planner.status().lifeRuns,1)
 const ledger=r.events.status().timeline[0]
 assert.equal(ledger.restReasonCode,expected);assert.equal(ledger.modelReasonProvided,Boolean(expected))
 const trace=traces.list().runs[0]
 assert.equal(trace.explanation.restReason,expected||'none')
 const step=trace.thoughtFlow.events.find(e=>e.code==='thinking-choice'&&e.selection==='rest')
 assert.equal(step.reasonProvided,Boolean(expected));assert.equal(step.restReasonCode,expected||undefined)
 const diary=buildLifeTimeline({lifeDecisions:[ledger],now:T+1000})
 if(expected)assert.match(diary.find(x=>x.label==='自主休息').detail,/想先休息/)
 assert.doesNotMatch(JSON.stringify({ledger,trace,diary}),/私密内容|secret 1234567/)
}))

test('ordinary free motivation sees the actual scoped previous settlement before deciding, without a candidate menu',()=>temp(async dir=>{
 let clock=T,round=0,choiceCalls=0
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>clock})
 const r=rig(dir,{native:true,thoughtSupport:true,now:()=>clock,searchMemory:{
  beginDecisionTrace:o=>traces.begin(o),
  invokeMotivation:async prompt=>{
   round++
   assert.match(prompt,/本轮已有生活候选初次筛选的实际情况：有后续可了解的生活机会/)
   assert.doesNotMatch(prompt,/【本轮真正允许的动作|"action":"browse_home"|foreign-result|wrong-lane-result|private-journal-reason/)
   if(round===1)assert.doesNotMatch(prompt,/上一次同作用域已结算的生活选择/)
   else{
    assert.ok(prompt.includes(JSON.stringify({previousAction:'skip',previousResult:'voluntary-rest',previousAt:new Date(clock-360000).toISOString(),elapsedMinutes:6})),prompt)
    if(round===2)assert.match(prompt,/最近一次未形成有效生活选择的记录[^\n]*"previousResult":"model-call-failed"/)
    else assert.doesNotMatch(prompt,/最近一次未形成有效生活选择的记录/)
   }
   return JSON.stringify({next:round===3?'choose_life':'rest'})
  }
 },hostReply:prompt=>{choiceCalls++;assert.match(prompt,/【本轮真正允许的动作/);return JSON.stringify({action:'skip'})}})
 assert.equal((await r.planner.tick()).result,'voluntary-rest')
 const file=join(dir,'autonomous-planner.json'),journal=JSON.parse(readFileSync(file,'utf8'))
 // Synthetic diagnostics are scoped exactly like persisted records; neither a
 // different account nor a local lane can become platform Life history.
 journal.recent.push(
   {at:T+1000,accountTag:scope,localLife:false,action:'unavailable',result:'model-call-failed',lifeChoice:false,reason:'private-journal-reason'},
   {at:T+2000,accountTag:scope,localLife:true,action:'skip',result:'wrong-lane-result',lifeChoice:true},
   {at:T+3000,accountTag:'b'.repeat(16),localLife:false,action:'skip',result:'foreign-result',lifeChoice:true})
 writeFileSync(file,JSON.stringify(journal))
 clock+=360000
 assert.equal((await r.planner.tick()).result,'voluntary-rest')
 assert.equal(choiceCalls,0)
 clock+=360000
 assert.equal((await r.planner.tick()).result,'voluntary-rest')
 assert.equal(round,3);assert.equal(choiceCalls,1)
 assert.deepEqual(r.calls,[]);assert.equal(r.planner.status().lifeRuns,4)
 const runs=traces.list().runs
 const delivery=runs.map(x=>x.thoughtFlow.events.find(e=>e.code==='history-delivered'))
 assert.deepEqual(delivery.map(e=>e.contextSources),[['previous-life-choice'],['previous-life-choice','latest-non-choice'],[]])
 assert.ok(delivery.every(e=>e.phase==='motivation'&&/^[a-f0-9]{16}$/.test(e.promptHash)))
 assert.equal(new Set(delivery.map(e=>e.promptHash)).size,3)
 assert.doesNotMatch(JSON.stringify(runs),/private-journal-reason|foreign-result|wrong-lane-result/)
}))

for(const scenario of ['quota','yield','generation','provider','choose-life','deadline','invalid','omitted-next'])test('free-thinking continuation respects original budget and execution boundary: '+scenario,()=>temp(async dir=>{
 let calls=0,choices=0,clock=T,generation=1,allowedYield=false
 const first='思考树叶的形状'
 const r=innerLifeRig(dir,{seed:false,limit:scenario==='quota'?2:12,extra:{
  getLifeAccountGeneration:()=>generation,now:()=>clock,
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,mainAvailable:true}),
  shouldYieldContinuation:()=>allowedYield,
  invokeMotivation:async p=>{
   calls++
   if(calls===1){
    return JSON.stringify({next:'think',current_thought:first})
   }
   assert.ok(p.includes(first))
   if(scenario==='generation')generation++
   if(scenario==='provider')throw Error('provider unavailable')
   if(scenario==='deadline')clock+=120001
   if(scenario==='invalid')return JSON.stringify({next:'think',current_thought:first,action:'talk_to_owner'})
   if(scenario==='omitted-next')return '{}'
   return JSON.stringify({next:'choose_life',keep_current_thought:true})
  }
 },reply:({p})=>{choices++;assert.ok(p.includes(first));return {action:'skip'}}})
 // Yield only after the first genuine dispatch, without changing the initial admission.
 if(scenario==='yield'){
  // Hook the next dispatch boundary via the existing resource scheduler adapter.
  // The first call may complete before the competing social request arrives.
  // Set the hint ahead of time; initial motivation is still permitted.
  allowedYield=true
 }
 const result=await r.planner.tick()
 assert.equal(choices,scenario==='choose-life'?1:0,JSON.stringify(result))
 assert.equal(calls,['quota','yield'].includes(scenario)?1:2,JSON.stringify(result))
 assert.equal(r.planner.status().lifeRuns,calls+choices)
 assert.equal(r.external,0)
 if(scenario==='provider')assert.ok(r.planner.status().modelFailureStreak>0)
 if(scenario!=='generation')assert.equal(r.planner.inspectInstantThought().text,first)
 if(['quota','yield','invalid','deadline','omitted-next'].includes(scenario))assert.notEqual(result.result,'voluntary-rest')
 if(scenario==='omitted-next')assert.equal(result.diagnosticCode,'next-omitted')
}))

test('quiet-only Life can select deeper thinking and continue autonomously in the original private model',()=>temp(async dir=>{
 let calls=0
 const first='想起家乡的山坡',later='也许更想念清风'
 const r=innerLifeRig(dir,{seed:false,extra:{invokeMotivation:()=>assert.fail('quiet entry uses the original single choice')},reply:({p,store})=>{
  calls++
  if(calls===1)return {action:'consider_inner_life',deepen_inner_life:true,current_thought:first}
  if(calls===2){assert.ok(p.includes(first));return {action:'consider_inner_life',next:'think',current_thought:later,intention_updates:[{op:'retain',text:'以后也可以回想山坡'}]}}
  assert.equal(calls,3);assert.ok(p.includes(later));assert.ok(p.includes('以后也可以回想山坡'))
  return {action:'consider_inner_life',next:'rest',keep_current_thought:true}
 }})
 const result=await r.planner.tick()
 assert.equal(result.result,'inner-life-considered',JSON.stringify(result));assert.equal(calls,3)
 assert.equal(r.planner.status().lifeRuns,3);assert.equal(r.external,0)
 assert.equal(r.planner.inspectInstantThought().text,later)
 assert.equal(r.store.retainedThoughts(scope).length,1)
}))

test('verified episode experience can initiate pure continued thinking and stop without next public action',()=>temp(async dir=>{
 let post=0
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{native:true,thoughtSupport:true,choices:['inspect_exploration','observe_video','stop'],searchMemory:{
  beginDecisionTrace:o=>traces.begin(o),invokeMotivation:async p=>{
   if(!p.includes('verifiedExperience'))return '{}'
   post++
   if(post===1)return JSON.stringify({next:'think',current_thought:'这个经历让我想起童年'})
   assert.ok(p.includes('这个经历让我想起童年'))
   return JSON.stringify({next:'rest',restReasonCode:'not-now'})
  }
 }})
 const result=await r.planner.tick()
 assert.equal(result.action,'browse_home',JSON.stringify(result))
 assert.equal(post,2);assert.ok(r.calls.includes('home'));assert.ok(!r.calls.includes('metadata')&&!r.calls.includes('visual'))
 assert.equal(result.continuation.reason,'fish-chose-rest')
 assert.ok(traces.list().runs[0].thoughtFlow.events.some(e=>e.phase==='experience'&&e.selection==='rest'&&e.restReasonCode==='not-now'))
 assert.equal(r.planner.status().lifeRuns,r.modelCalls+post+1)
}))

test('explicit free-motivation deepen uses the original private model without a public menu',()=>temp(async dir=>{
 let free=0,privateCalls=0
 const r=innerLifeRig(dir,{seed:false,extra:{
  getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,mainAvailable:true}),
  invokeMotivation:async()=>{free++;return JSON.stringify({next:'deepen',current_thought:'想仔细感受早晨的凉风'})}
 },reply:({p})=>{
  assert.match(p,/^【Life 自主选择后的私域独处】/)
  privateCalls++;assert.ok(p.includes('想仔细感受早晨的凉风'))
  return {action:'consider_inner_life',next:privateCalls===1?'think':'rest',keep_current_thought:true}
 }})
 const result=await r.planner.tick()
 assert.equal(result.result,'inner-life-considered',JSON.stringify(result));assert.equal(free,1);assert.equal(privateCalls,2)
 assert.equal(r.external,0);assert.equal(r.planner.status().lifeRuns,3)
}))

test('verified behavior feedback pauses explicitly requested thought and resumes on another normal wake without replaying the tool',()=>temp(async dir=>{
 let post=0,clock=T,yielding=false
 const identity='f'.repeat(64),now=()=>clock
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now})
 const first=rig(dir,{native:true,thoughtSupport:true,now,searchMemory:{
  getInstantThoughtRecoveryScope:()=>identity,beginDecisionTrace:o=>traces.begin(o),shouldYieldContinuation:()=>yielding,
  invokeMotivation:async p=>{
   if(!p.includes('verifiedExperience'))return '{}'
   post++;assert.match(p,/真实首页候选/)
   yielding=true
   return JSON.stringify({next:'think'})
  }
 }})
 const result=await first.planner.tick()
 assert.equal(result.action,'browse_home',JSON.stringify(result));assert.equal(post,1)
 assert.deepEqual(first.calls,['home']);assert.equal(result.continuation.reason,'social-attention-yield')
 assert.ok(existsSync(join(dir,'instant-thought-recovery','continuation.json')))
 const before=first.store.continuations()[0]
 clock+=5*60_000
 let resumed=0
 const second=rig(dir,{native:true,thoughtSupport:true,now,searchMemory:{
  getInstantThoughtRecoveryScope:()=>identity,beginDecisionTrace:o=>traces.begin(o),
  invokeMotivation:async p=>{resumed++;assert.match(p,/上次自主思考的接续/);return JSON.stringify({next:'rest',restReasonCode:'not-now'})}
 },hostReply:()=>assert.fail('resuming a thought cannot automatically replay the action')})
 const rest=await second.planner.tick()
 assert.equal(rest.result,'voluntary-rest',JSON.stringify(rest));assert.equal(resumed,1)
 assert.deepEqual(second.calls,[]);assert.equal(second.store.continuations()[0]?.id,before?.id)
 assert.ok(!existsSync(join(dir,'instant-thought-recovery','continuation.json')))
 assert.ok(traces.list().runs.some(r=>r.thoughtFlow.events.some(e=>e.code==='thinking-resumed')))
}))

test('menu dispatch after a free choice anchors the ordinary interval at the real model start',()=>temp(async dir=>{
 let clock=T,calls=0
 const r=rig(dir,{native:true,thoughtSupport:true,now:()=>clock,searchMemory:{
  invokeMotivation:async()=>{clock+=30000;return JSON.stringify({next:'choose_life'})}
 },hostReply:()=>{calls++;return JSON.stringify({action:'skip'})}})
 assert.equal((await r.planner.tick()).result,'voluntary-rest')
 assert.equal(calls,1);assert.equal(r.planner.status().lastAt,T+30000)
 clock=T+5*60_000
 assert.equal((await r.planner.tick()).skipped,'cooldown');assert.equal(calls,1)
}))


test('verified home experience can independently develop an earlier thought and later keep it without renewing its formation time',()=>temp(async dir=>{
 let clock=T,post=0,firstRef,firstAt
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>clock})
 const first='想起一片安静的森林',newThought='刚才的候选让我想到自然的多样性'
 const r=rig(dir,{native:true,thoughtSupport:true,now:()=>clock,searchMemory:{
  beginDecisionTrace:o=>traces.begin(o),invokeMotivation:async prompt=>{
   if(!prompt.includes('verifiedExperience'))return JSON.stringify({next:'choose_life',current_thought:first})
   post++
   if(post===1){
    assert.ok(prompt.includes(first));assert.match(prompt,/刚才的真实经历可以自然改变/)
    assert.match(prompt,/已有 1 步沿用而未重新表态/);assert.doesNotMatch(prompt,/上次明确想留着它/)
    const relation=prompt.match(/current_thought_from:"([a-f0-9]{16})"/)
    assert.ok(relation);firstRef=relation[1]
    assert.ok(prompt.includes(JSON.stringify({formedAt:new Date(T).toISOString(),elapsedMinutes:0})))
    clock+=1000;firstAt=clock
    return JSON.stringify({next:'think',current_thought:newThought,current_thought_from:firstRef})
   }
   assert.ok(prompt.includes(newThought))
   assert.ok(prompt.includes(JSON.stringify({formedAt:new Date(firstAt).toISOString(),elapsedMinutes:0})))
   return JSON.stringify({next:'rest',keep_current_thought:true})
  }
 },hostReply:()=>JSON.stringify({action:'browse_home',keep_current_thought:true})})
 const result=await r.planner.tick();assert.equal(result.action,'browse_home')
 assert.equal(post,2);assert.deepEqual(r.calls,['home'])
 assert.equal(r.planner.inspectInstantThought().text,newThought)
 assert.equal(r.planner.inspectInstantThought().at,firstAt)
 assert.equal(r.planner.inspectInstantThought().explicitKeep,true)
 const events=traces.list().runs[0].thoughtFlow.events
 assert.ok(events.some(e=>e.code==='experience-delivered'&&e.phase==='experience'&&e.state==='complete'))
 assert.ok(events.some(e=>e.kind==='instant-thought'&&e.semanticInstantRef===firstRef))
 assert.ok(events.some(e=>e.code==='not-proposed-carried'&&e.kind==='free-motivation'))
 assert.doesNotMatch(JSON.stringify(events),new RegExp(first+'|'+newThought))
}))

test('a late motivation response is recorded as discarded instead of voluntary thought or action',()=>temp(async dir=>{
 let clock=T
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>clock})
 const r=rig(dir,{native:true,thoughtSupport:true,now:()=>clock,searchMemory:{
  beginDecisionTrace:o=>traces.begin(o),invokeMotivation:async()=>{clock+=120001;return JSON.stringify({next:'rest',current_thought:'不应保存的过期想法'})}
 },hostReply:()=>assert.fail('late result cannot enter the action menu')})
 await r.planner.tick()
 const events=traces.list().runs[0].thoughtFlow.events
 const discarded=events.find(e=>e.code==='response-discarded')
 assert.equal(discarded?.reason,'scope-changed')
 assert.ok(events.some(e=>e.type==='model-input'&&e.promptHash===discarded.promptHash))
 assert.ok(!events.some(e=>e.code==='thinking-choice'||e.type==='model-output'))
 assert.doesNotMatch(JSON.stringify(events),/不应保存的过期想法/)
 assert.deepEqual(r.calls,[])
}))

for(const choice of ['explore','rest','release'])test('retained long-lived curiosity survives independent wakes without becoming a task: '+choice,()=>temp(async dir=>{
 const curiosity='想慢慢了解暮色中昆虫的导航方式',topic='夜行昆虫导航机制'
 let clock=T-4*86400000,first=rig(dir,{native:true,thoughtSupport:true,now:()=>clock,
   searchMemory:{invokeMotivation:async()=>JSON.stringify({next:'rest',intention_updates:[{op:'retain',text:curiosity}]})}})
 await first.planner.tick({force:true});assert.deepEqual(first.calls,[])
 const old=first.store.retainedThoughts(scope)[0];assert.equal(old.text,curiosity)
 clock=T;let privateSeen=false,publicSeen=false
 const second=rig(dir,{native:true,thoughtSupport:true,now:()=>clock,searchMemory:{invokeMotivation:async p=>{
   assert.ok(p.includes(curiosity));assert.match(p,/公开选片倾向和主人设定的兴趣只是生活背景/)
   if(choice==='rest')return JSON.stringify({next:'rest'})
   if(choice==='release')return JSON.stringify({next:'rest',intention_updates:[{op:'release',id:old.id}]})
   return JSON.stringify({next:'choose_life'})
 }},primaryChoice:()=>({action:'search_public_topic'}),onSearchPrompt:p=>{
   publicSeen=true;assert.ok(!p.includes(curiosity)&&!p.includes(old.id))
   assert.match(p,/选片倾向只是过去选择的证据/);return {action:'search',topics:[topic]}
 },onPrivateSearchChoice:(p,data)=>{
   privateSeen=true;assert.deepEqual(data.retainedThoughts,[{text:curiosity}])
   assert.doesNotMatch(p,new RegExp(old.id));return {action:'search',topic}
 },onContinuationPrompt:()=>({action:'stop',stopReasonCode:'rest'})})
 await second.planner.tick({force:true})
 assert.equal(publicSeen,choice==='explore');assert.equal(privateSeen,choice==='explore')
 assert.deepEqual(second.calls,choice==='explore'?['search']:[])
 const saved=second.store.retainedThoughts(scope);assert.deepEqual(saved,choice==='release'?[]:[old],'continuing or resting does not renew or consume the original thought')
 const entries=second.store.intentions({includeClosed:true,limit:20}).filter(x=>x.source==='self-public-search')
 assert.equal(entries.length,choice==='explore'?1:0)
 if(entries.length){assert.equal(entries[0].topic,topic);assert.ok(!JSON.stringify(entries).includes(curiosity));assert.ok(!JSON.stringify(entries).includes(old.id))}
}))

test('a new instant cue resurfaces an older retained curiosity within the original context budget',()=>temp(async dir=>{
 const older='想长期了解候鸟如何辨认地磁方向',cue='候鸟的地磁导航是怎么工作的'
 let clock=T-5*86400000
 const first=rig(dir,{native:true,thoughtSupport:true,now:()=>clock,seedThoughts:[older]})
 const original=first.store.retainedThoughts(scope)[0]
 clock=T
 const newer=Array.from({length:10},(_,i)=>'近期保留其他问题 '+i+' '+('丰富音乐节奏和和弦旋律的想法').repeat(21))
 let firstPrompt='',menuPrompt=''
 const second=rig(dir,{native:true,thoughtSupport:true,now:()=>clock,seedThoughts:newer,
  searchMemory:{invokeMotivation:async p=>{firstPrompt=p;return JSON.stringify({next:'choose_life',current_thought:cue})}},
  hostReply:p=>{menuPrompt=p;return JSON.stringify({action:'skip'})}})
 await second.planner.tick({force:true})
 assert.ok(!firstPrompt.includes(older),'without cue the existing recent bounded order applies')
 assert.ok(menuPrompt.includes(older),'related old curiosity re-enters the real private model input')
 const retainedJSON=menuPrompt.split('\n').find(line=>line.includes('【自己选择保留的想法，仅内部生活理解】'))
 const encoded=retainedJSON.slice(retainedJSON.indexOf('】')+1,retainedJSON.indexOf('。'))
 assert.ok(encoded.length<=2400);assert.equal(JSON.parse(encoded)[0].id,original.id)
 assert.deepEqual(second.store.retainedThoughts(scope).find(row=>row.id===original.id),original)
 assert.deepEqual(second.calls,[])
}))

for(const lane of ['primary','episode'])for(const mode of ['valid','no-ref','invalid-ref','copy','release','revise','revoked','private-stop'])test('explicit retained curiosity abstract topic stays bounded and independently verified: '+lane+' '+mode,()=>temp(async dir=>{
 const thought='想了解萤火虫发光机制，也记得私下聊到的青瓷标记',hint='生物发光中的化学反应',topic='昆虫生物发光机制'
 let r,used=false,publicPrompt='',privateCalls=0,old
 const pick=(p,id)=>{
  assert.ok(p.includes(thought));assert.match(p,/public_topic_proposal/)
  const line=p.split('\n').find(x=>x.includes('thought_ref（仅本轮编号'))
  const refs=JSON.parse(line.slice(line.indexOf('：[')+1,line.indexOf(']。')+1))
  const ref=refs.find(x=>x.label.includes('保留想法列表')).ref
  return {action:'search_public_topic',...(id?{id}:{}),public_topic_proposal:mode==='copy'?'青瓷标记':hint,...(mode==='no-ref'?{}:{thought_ref:mode==='invalid-ref'?'forged-ref':ref}),...(mode==='release'?{intention_updates:[{op:'release',id:old.id}]}:mode==='revise'?{intention_updates:[{op:'revise',id:old.id,text:'改变了关注方向'}]}:{})}
 }
 r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:[thought],primary:lane==='primary'?'search_public_topic':'browse_home',
  primaryChoice:lane==='primary'?(_store,p)=>(used=true,pick(p)):null,
  onContinuationPrompt:(p,_action,id)=>{if(lane==='episode'&&!used){used=true;return pick(p,id)}return {action:'stop',stopReasonCode:'rest'}},
  onSearchPrompt:p=>{
   publicPrompt=p;const data=JSON.parse(p.split('\n').at(-1))
   assert.equal(data.publicTopicProposal,['valid','revoked','private-stop'].includes(mode)?hint:undefined)
   assert.ok(!p.includes(thought)&&!p.includes(old.id)&&!p.includes('青瓷标记'))
   if(mode==='revoked')assert.ok(r.store.updateThoughts({accountTag:scope,offered:[old],updates:[{op:'release',id:old.id}],isCurrent:()=>true}).ok)
   return mode==='release'?{action:'stop'}:{action:'search',topics:[topic]}
  },
  onPrivateSearchChoice:(p,data)=>{privateCalls++;assert.ok(!p.includes(old.id));return mode==='private-stop'?{action:'stop'}:{action:'search',topic}}})
 old=r.store.retainedThoughts(scope)[0]
 await r.planner.tick({force:true})
 assert.ok(publicPrompt);assert.equal(privateCalls,['release','revoked'].includes(mode)?0:1)
 const actual=r.store.intentions({includeClosed:true,limit:20}).filter(x=>x.source==='self-public-search')
 const succeeded=!['revoked','private-stop','release'].includes(mode)
 assert.equal(actual.length,succeeded?1:0)
 if(actual.length){assert.equal(actual[0].topic,topic);assert.ok(!JSON.stringify(actual).includes(thought))}
}))

test('voluntary attention: a retained thought ranks real low-sensitivity summaries in both private choices, never in public recall',()=>temp(async dir=>{
 const thought='想继续了解星空观测和天文摄影',older='曾经和主人讨论过星空观测和天文摄影。'
 const newest='最近与主人交流过厨房收纳和餐具整理。',middle='和主人讨论过植物养护和浇水技巧。'
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>({...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}),now:()=>T})
 try{
  for(const [i,text] of [older,middle,newest].entries()){
   assert.equal(gateway.recordEvents([{kind:'private-social',key:'private:owner-dm:'+String(i+1).repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text,at:T-(3-i)*60000}]).added,1)
  }
  const local=[],external=[]
  const r=rig(dir,{native:true,seedThoughts:[thought],thoughtSupport:true,primaryChoice:()=>({action:'browse_home'}),choices:['stop'],
    searchMemory:{getLifeOwnerContinuityContext:opts=>{
      const offer=gateway.offerOwnerExperienceContinuity({...opts,isCurrent:()=>true})
      local.push({query:opts.query,rows:offer.rows});return offer
    },getLifeWorldEvidence:o=>{external.push(o);return {}},getRecentLifeVideoMemory:o=>{external.push(o);return []}}})
  await r.planner.tick({force:true})
  assert.deepEqual(r.calls,['home']);assert.equal(local.length,2)
  for(const x of local){
   assert.ok(x.query.includes(thought))
   assert.deepEqual(x.rows.map(row=>row.summary),[older,newest])
  }
  assert.ok(external.length>0)
  for(const text of [thought,older,newest])assert.ok(!JSON.stringify(external).includes(text))
  for(const prompt of r.prompts){assert.ok(prompt.includes(older));assert.ok(!prompt.includes(middle))}
  assert.equal(r.store.retainedThoughts(scope)[0].text,thought)
 }finally{gateway.close()}
}))

for(const route of ['recent','direct','invalidated','unverified'])test('voluntary attention: menu-free resurfacing uses only validated independent recall / '+route,()=>temp(async dir=>{
 const old='想了解候鸟辨认地磁方向的原理'
 const first=rig(dir,{thoughtSupport:true,now:()=>T-4*86400000,seedThoughts:[old]})
 const original=first.store.retainedThoughts(scope)[0]
 const fill=Array.from({length:10},(_,i)=>'保留条目 '+i+' '+('研究音乐节奏和和弦旋律').repeat(23))
 let free='',query=''
 const r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:fill,primary:'skip',searchMemory:{
  getRecentLifeVideoMemory:()=>[{bvid:BV,title:'候鸟怎样利用地磁方向',recallRoute:route==='direct'?'direct':'recent',memoryId:'e-'+'a'.repeat(18),source:'decoded-public-video',frameCount:3,at:T-1000,sceneNotes:['长途迁徙的候鸟']}],
  ...(route==='unverified'?{}:{validateLifeVideoMemory:()=>route!=='invalidated'}),
  getLifeOwnerContinuityContext:opts=>{query=opts.query;return null},
  invokeMotivation:async p=>{free=p;return JSON.stringify({next:'choose_life'})}
 }})
 await r.planner.tick({force:true})
 assert.ok(free);assert.ok(r.prompts.length)
 assert.equal(query.includes(old),route==='recent')
 assert.equal(free.includes(old),route==='recent')
 assert.equal(r.prompts[0].includes(old),route==='recent')
 assert.deepEqual(r.calls,[])
 assert.deepEqual(r.store.retainedThoughts(scope).find(row=>row.id===original.id),original)
}))

for(const pick of [true,false])test('voluntary attention: returned titles resurface an older question without forcing or reordering a video choice / '+pick,()=>temp(async dir=>{
 const old='想研究远古地层中化石的保存方式'
 const first=rig(dir,{thoughtSupport:true,now:()=>T-5*86400000,seedThoughts:[old]})
 const original=first.store.retainedThoughts(scope)[0]
 const fill=Array.from({length:10},(_,i)=>'最近条目 '+i+' '+('音乐节奏和吉他和弦').repeat(27))
 const proof={ok:true,verified:true,videos:[{bvid:OTHER,title:'春季赏花路线'},{bvid:BV,title:'远古地层与化石保存'}]}
 const choices=[]
 const r=rig(dir,{native:true,thoughtSupport:true,proof,seedThoughts:fill,primaryChoice:()=>({action:'browse_home'}),
  onContinuationPrompt:(p,action,id)=>{
   choices.push(p)
   return pick&&choices.length===1?{action:'inspect_exploration',id,bvid:BV}:{action:'stop',stopReasonCode:'rest'}
  }})
 await r.planner.tick({force:true})
 assert.ok(!r.prompts[0].includes(old))
 assert.ok(choices[0].includes(old))
 assert.ok(choices[0].includes(OTHER)&&choices[0].indexOf(OTHER)<choices[0].indexOf(BV))
 assert.deepEqual(r.calls,pick?['home','metadata']:['home'])
 assert.deepEqual(r.store.retainedThoughts(scope).find(row=>row.id===original.id),original)
 assert.ok(!JSON.stringify(r.store.intentions({includeClosed:true})).includes(old))
}))

for(const mode of ['released','read-error','still-live'])test('voluntary attention: private ranking never substitutes for live evidence / '+mode,()=>temp(async dir=>{
 const thought='好奇夏天夜空的星座如何变化',secret='和主人聊起过院子里的新植物。'
 let r,lookups=0
 r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:[thought],primary:'skip',searchMemory:{
  getLifeOwnerContinuityContext:({query})=>{
   if(query===thought)lookups++
   if(mode==='read-error')throw Error('PRIVATE_DB_MARKER')
   if(mode==='released'){
    const row=r.store.retainedThoughts(scope)[0]
    r.store.updateThoughts({accountTag:scope,offered:[row],updates:[{op:'release',id:row.id}],isCurrent:()=>true})
   }
   return {rows:[{summary:secret,memoryKind:'experience',source:'owner-dm'}],isCurrent:()=>true}
  }
 }})
 const result=await r.planner.tick({force:true})
 assert.equal(lookups,1);assert.deepEqual(r.calls,[])
 if(mode==='released'){
  assert.equal(r.store.retainedThoughts(scope).length,0)
  assert.equal(r.modelCalls,0);assert.equal(result.result,'decision-scope-changed')
 }else{
  assert.equal(result.result,'voluntary-rest')
  assert.ok(r.prompts[0].includes(thought));assert.equal(r.prompts[0].includes(secret),mode==='still-live')
  assert.equal(r.store.retainedThoughts(scope)[0].text,thought)
 }
 assert.doesNotMatch(JSON.stringify([result,r.prompts]),/PRIVATE_DB_MARKER/)
}))

test('voluntary attention: competing closer matches can fill the original budget without destroying an older question',()=>temp(async dir=>{
 const old='想研究远古地层中化石的保存方式'
 const f=rig(dir,{thoughtSupport:true,now:()=>T-5*86400000,seedThoughts:[old]})
 const original=f.store.retainedThoughts(scope)[0]
 const fill=Array.from({length:10},(_,i)=>'最近条目 '+i+' '+('音乐节奏和吉他和弦').repeat(27))
 const proof={ok:true,verified:true,videos:[{bvid:OTHER,title:'音乐节奏和吉他和弦'},{bvid:BV,title:'远古地层与化石保存'}]}
 const r=rig(dir,{native:true,thoughtSupport:true,proof,seedThoughts:fill,primaryChoice:()=>({action:'browse_home'}),choices:['stop']})
 await r.planner.tick({force:true})
 assert.ok(r.prompts[1].includes('还有未提供的想法'))
 assert.ok(!r.prompts[1].includes(old))
 assert.deepEqual(r.calls,['home'])
 assert.deepEqual(r.store.retainedThoughts(scope).find(row=>row.id===original.id),original)
}))


test('real scheduled planner carries voluntarily retained attention across days and records anonymous late choice/receipt boundaries',()=>temp(async dir=>{
 const first='想理解纸飞机为何在风中旋转',revised='想比较机翼角度和气流的关系',day=86400000
 let priorAlias,retainedRef,id
 for(const [n,phase] of ['retain','revise','keep','release','empty'].entries()){
  const start=T+n*day
  let r
  const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>r?.clock??start})
  r=innerLifeRig(dir,{seed:false,start,extra:{beginDecisionTrace:args=>{
   const run=traces.begin(args)
   // Exercise the existing diagnostic detail ceiling independently of scheduler behavior.
   for(let i=0;i<96;i++)run.step('candidate-scan',{provided:i})
   return run
  }},reply:({p,store})=>{
   const row=store.retainedThoughts(scope)[0]
   if(phase==='retain'){assert.equal(row,undefined);return {action:'consider_inner_life',intention_updates:[{op:'retain',text:first}]}}
   if(phase==='empty'){assert.equal(row,undefined);assert.ok(!p.includes(first)&&!p.includes(revised));return {action:'skip'}}
   assert.equal(row.id,id);assert.ok(p.includes(phase==='revise'?first:revised))
   const line=p.split('\n').find(l=>l.includes('thought_ref（仅本轮编号'))
   const refs=JSON.parse(line.slice(line.indexOf('：[')+1,line.indexOf(']。')+1))
   const alias=refs.find(x=>x.label.includes('保留想法列表')).ref
   assert.notEqual(alias,priorAlias);priorAlias=alias
   return {action:'skip',thought_ref:alias,...(phase==='revise'?{intention_updates:[{op:'revise',id,text:revised}]}:phase==='release'?{intention_updates:[{op:'release',id}]}:{})}
  }})
  const out=await r.planner.tick()
  assert.equal(out.result,phase==='retain'?'inner-life-considered':'voluntary-rest',JSON.stringify(out))
  assert.equal(r.calls,1);assert.equal(r.external,0)
  const row=traces.list().runs[0],events=row.thoughtFlow.events
  assert.equal(row.steps.length,96);assert.equal(row.thoughtFlow.incomplete,false)
  const choice=events.find(e=>e.type==='model-choice')
  const input=events.find(e=>e.type==='model-input'&&e.modelScene==='autonomous-life')
  assert.ok(choice&&input)
  assert.ok(events.some(e=>e.type==='execution-result'&&e.action===choice.action&&e.actionRef===choice.actionRef))
  if(['revise','keep','release'].includes(phase)){
   assert.equal(choice.thoughtLink,'retained');assert.equal(choice.retainedRef,retainedRef)
   assert.ok(input.thoughtRefs.includes(choice.thoughtLinkRef))
  }
  const lifecycle=events.filter(e=>e.kind==='retained-thought-lifecycle')
  if(phase==='retain'){
   id=r.store.retainedThoughts(scope)[0].id;retainedRef=retainedThoughtReference(scope,id)
   assert.deepEqual(lifecycle.map(e=>[e.code,e.retainedRef]),[['retained',retainedRef]])
  }else if(phase==='revise'||phase==='release'){
   assert.deepEqual(lifecycle.map(e=>[e.code,e.retainedRef]),[[phase==='revise'?'revised':'released',retainedRef]])
   assert.equal(out.thoughtReceipt.status,'saved')
  }else assert.equal(lifecycle.length,0)
  if(phase==='release'||phase==='empty')assert.deepEqual(r.store.retainedThoughts(scope),[])
  assert.ok(!JSON.stringify(row).includes(first)&&!JSON.stringify(row).includes(revised)&&!JSON.stringify(row).includes(id))
  if(priorAlias)assert.ok(!JSON.stringify(row).includes(priorAlias))
 }
}))


for(const lane of ['ordinary','episode'])for(const mode of ['revise','release','unchanged','refresh-error','revoke-previous','revoke-fresh','private-fragment'])test('live attention refreshes owner recall for the next actual private choice: '+lane+' '+mode,()=>temp(async dir=>{
 const old='想继续了解天文观测和星图',next='想了解水生植物与池塘生态',fragment='青瓷窗的光影'
 const oldSummary='和主人讨论过天文观测和星图，也聊到'+fragment+'。'
 const newSummary='曾经和主人详细讨论过水生植物与池塘生态系统的养护方法。',latest='最近与主人交流过厨房收纳和餐具整理。'
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:()=>({...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}),now:()=>T})
 try{
  for(const [i,text] of [newSummary,oldSummary,latest].entries())assert.equal(gateway.recordEvents([{kind:'private-social',key:'private:owner-dm:'+String(i+1).repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:scope,sensitivity:'low',privacyReviewed:true,text,at:T-(3-i)*60000}]).added,1)
  let r,oldId,freeChanged=0,previousLive=true,freshLive=true
  const lookups=[],lookupRows=[],publicQueries=[],menuInputs=[],publicInputs=[]
  r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:[old],primary:lane==='ordinary'?'skip':'browse_home',
   searchMemory:{
    getLifeOwnerContinuityContext:opts=>{
     const fresh=opts.query.includes(next)
     lookups.push(opts.query)
     if(fresh&&mode==='refresh-error'){lookupRows.push(null);throw Error('PRIVATE_RECALL_ERROR')}
     if(fresh&&mode==='revoke-previous')previousLive=false
     const offered=gateway.offerOwnerExperienceContinuity({...opts,isCurrent:()=>fresh?freshLive:previousLive})
     lookupRows.push(offered?.rows.map(row=>row.summary)||[])
     return offered
    },
    getLifeWorldEvidence:opts=>{publicQueries.push(opts);return {}},
    getRecentLifeVideoMemory:opts=>{publicQueries.push(opts);return []},
    invokeMotivation:async p=>{
     if(lane==='episode'&&!p.includes('verifiedExperience'))return JSON.stringify({next:'choose_life'})
     freeChanged++
     assert.equal(freeChanged,1)
     if(mode==='unchanged')return JSON.stringify({next:'choose_life'})
     return JSON.stringify({next:'choose_life',current_thought:next,intention_updates:[mode==='release'?{op:'release',id:oldId}:{op:'revise',id:oldId,text:next}]})
    }
   },
   hostReply:(p,_max,n)=>{
    if(p.startsWith('【Life 公开主题独立上下文】')){
     publicInputs.push(p)
     return JSON.stringify({action:'stop'})
    }
    if(lane==='episode'&&n===0)return JSON.stringify({action:'browse_home'})
    menuInputs.push(p)
    if(mode==='revoke-fresh'){
     freshLive=false
     return JSON.stringify(lane==='ordinary'?{action:'browse_home'}:{action:'inspect_exploration',id:r.store.continuations()[0].id,bvid:BV})
    }
    if(mode==='private-fragment'&&menuInputs.length===1)return JSON.stringify({action:'search_public_topic',...(lane==='episode'?{id:r.store.continuations()[0].id}:{}),public_topic_proposal:fragment})
    return JSON.stringify(lane==='ordinary'?{action:'skip'}:{action:'stop',stopReasonCode:'rest'})
   }})
  oldId=r.store.retainedThoughts(scope)[0].id
  const result=await r.planner.tick({force:true})
  assert.equal(freeChanged,1)
  const extraMenu=lane==='episode'&&mode==='private-fragment'?1:0
  assert.equal(lookups.length,(lane==='ordinary'?1:2)+(mode==='unchanged'?0:1)+extraMenu)
  assert.equal(lookups.at(-1).includes(next),mode!=='unchanged')
  for(const [i,query] of lookups.entries()){
   if(query.includes(next)&&mode==='refresh-error')assert.equal(lookupRows[i],null)
   else assert.deepEqual(lookupRows[i],query.includes(next)?[newSummary,latest]:[oldSummary,latest])
  }
  assert.equal(menuInputs.length,mode==='revoke-previous'?0:1+extraMenu)
  if(lane==='episode')assert.ok(r.prompts[0].includes(oldSummary))
  for(const p of menuInputs){
   assert.equal(p.includes(oldSummary),mode==='unchanged')
   assert.equal(p.includes(newSummary),!['unchanged','refresh-error'].includes(mode))
   if(mode!=='unchanged'){assert.ok(p.includes(next));assert.ok(!p.includes(old))}
   assert.doesNotMatch(p,/PRIVATE_RECALL_ERROR/)
  }
  assert.equal(publicInputs.length,mode==='private-fragment'?1:0)
  for(const p of publicInputs){
   assert.equal(JSON.parse(p.split('\n').at(-1)).publicTopicProposal,undefined,'previously delivered private summary must still protect the abstract hint')
   for(const text of [old,next,fragment,oldSummary,newSummary])assert.ok(!p.includes(text))
  }
  if(['revoke-previous','revoke-fresh'].includes(mode))assert.ok(lane==='ordinary'?result.result==='decision-scope-changed':result.continuation.reason==='life-read-scope-changed',JSON.stringify(result))
  else if(mode!=='private-fragment')assert.ok(lane==='ordinary'?result.result==='voluntary-rest':result.continuation.reason==='fish-chose-rest',JSON.stringify(result))
  assert.deepEqual(r.calls,lane==='episode'?['home']:[])
  const rows=r.store.retainedThoughts(scope)
  if(mode==='release')assert.deepEqual(rows,[])
  else {assert.equal(rows[0].id,oldId);assert.equal(rows[0].text,mode==='unchanged'?old:next)}
  for(const text of [old,next,fragment,oldSummary,newSummary])assert.ok(!JSON.stringify([publicQueries,result,r.planner.status()]).includes(text))
 }finally{gateway.close()}
}))


test('menu-free cognition sees actual last feeling time before directions and independently settles both private sidecars before choosing ordinary life',()=>temp(async dir=>{
 const {createEmotionalState}=await import('../lib/emotional-state.mjs')
 let clock=T-3*86400000,calls=0
 const emotions=createEmotionalState({dataDir:dir,now:()=>clock})
 assert.ok(emotions.update({mood:'warm',intensity:2,source:'life-reflection',eventKey:'a'.repeat(32)}).ok)
 const previousAt=new Date(clock).toISOString();clock=T
 const long='以后想留意不同的自然声音'
 const r=rig(dir,{native:true,thoughtSupport:true,now:()=>clock,primary:'skip',searchMemory:{
  getLifeState:()=>emotions.snapshot({includeHistory:false}),
  recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.ok(isCurrent());return emotions.update({...feeling,eventKey,source:'life-reflection'})},
  invokeMotivation:async p=>{
   calls++;assert.ok(p.includes('上次实际情绪账本更新时间：'+(calls===1?previousAt:new Date(T).toISOString())))
   assert.ok(p.includes('距本轮 '+(calls===1?4320:6)+' 分钟'))
   assert.ok(p.indexOf('【先理解自己】')<p.indexOf('本轮已有生活候选初次筛选'))
   assert.ok(p.indexOf('mood_update')<p.indexOf('【自主思考接续】'))
   if(calls===1)return JSON.stringify({next:'choose_life',mood_update:{mood:'curious',intensity:2},intention_updates:[{op:'retain',text:long}]})
   assert.ok(p.includes(long));return JSON.stringify({next:'rest'})
  }
 },hostReply:p=>{
  assert.ok(p.includes(long));assert.match(p,/"mood":"curious"/)
  return '{"action":"skip"}'
 }})
 const first=await r.planner.tick({force:true})
 assert.equal(first.result,'voluntary-rest');assert.equal(first.thoughtReceipt.status,'saved')
 assert.equal(r.modelCalls,1);assert.equal(r.planner.status().lifeRuns,2)
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[long]);assert.equal(emotions.snapshot().history.length,2)
 clock+=6*60_000
 const second=await r.planner.tick({force:true})
 assert.equal(second.result,'voluntary-rest');assert.equal(calls,2);assert.equal(r.modelCalls,1)
 assert.equal(emotions.snapshot().history.length,2,'omission is not another emotion event')
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[long]);assert.equal(r.planner.status().lifeRuns,3)
}))


test('continuing private thought reuses the same actual experience, not a second observation or automatically repeated feeling',()=>temp(async dir=>{
 const {createEmotionalState}=await import('../lib/emotional-state.mjs')
 const emotions=createEmotionalState({dataDir:dir,now:()=>T})
 const note='叶片在一阵风中轻轻晃动',idea='愿意以后仔细留意自然里的小变化'
 let experienceCalls=0
 const r=rig(dir,{native:true,thoughtSupport:true,visual:{...validVisual,perceptionHandoff:{video:{...validVisual.perceptionHandoff.video,modelDescription:note}}},
  primaryChoice:()=>({action:'browse_home'}),searchMemory:{
   getLifeState:()=>emotions.snapshot({includeHistory:false}),
   recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.ok(isCurrent());return emotions.update({...feeling,source:'life-reflection',eventKey})},
   invokeMotivation:async p=>{
    if(!p.includes(note))return '{"next":"choose_life"}'
    experienceCalls++
    if(experienceCalls===1){
     assert.doesNotMatch(p,/不是又发生了一次/)
     return JSON.stringify({next:'think',mood_update:{mood:'calm',intensity:2},intention_updates:[{op:'retain',text:idea}]})
    }
    assert.equal(experienceCalls,2);assert.match(p,/不是又发生了一次/);assert.ok(p.includes(idea))
    assert.match(p,/"mood":"calm"/)
    return '{"next":"rest"}'
   }
  }})
 const result=await r.planner.tick({force:true})
 assert.equal(experienceCalls,2);assert.equal(result.continuation.reason,'fish-chose-rest')
 assert.equal(r.calls.filter(x=>x==='visual').length,1);assert.equal(r.modelCalls,3)
 assert.equal(emotions.snapshot().history.length,1)
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[idea])
 assert.equal(r.planner.status().lifeRuns,8)
}))


// Real historical recall, original model budget, no fabricated new viewing or action receipt.
for(const mode of ['rest','choose','think','deepen','revoked','forgotten','quota','miss'])test('voluntary episode recall reaches original private cognition: '+mode,()=>temp(async dir=>{
 let memoryClock=T
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}
 const gateway=createLifeMemoryGateway({dataDir:dir,getConfig:()=>cfg,getAccountTag:()=>scope,now:()=>memoryClock})
 const note='海岸岩石上真实记录的潮水涨落',idea='还想留意潮水的节奏'
 let r,id,recalls=0,post=0,choices=0,recalled=0,valid=true,deep=0
 try{
  assert.equal(gateway.recordEvents([{kind:'watch',key:'video-explore:historical-cognition',bvid:OTHER,title:'潮水涨落',at:T-1000,accountTag:scope,experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[note]}}]).added,1)
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>memoryClock,getEpisodes:(q,o)=>gateway.recall({query:q,...o}),getEpisodeCandidates:o=>gateway.semanticCandidates(o),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o)})
  const live=({accountTag,rows})=>valid&&retriever.validateContextualVisualRecall({accountTag,rows})
  r=rig(dir,{native:true,thoughtSupport:true,primaryChoice:()=>({action:'resume_episode',id}),searchMemory:{
   canLifeRecallPublicVideo:()=>valid,validateLifeVideoMemory:live,
   getRecentLifeVideoMemory:async o=>{if(o.recentFallback===false&&o.queries?.length){recalls++;return mode==='miss'?[]:retriever.contextualVisualRecall(o)}return []},
   observeLifeVideoMemory:o=>{assert.ok(live(o));assert.equal(o.rows[0].bvid,OTHER);recalled++},
   invokeMotivation:async p=>{
    if(!p.includes('"historicalRecall"'))return '{"next":"choose_life"}'
    post++;assert.ok(p.includes(note),p);assert.match(p,/不是新观看/);assert.doesNotMatch(p,/"verifiedExperience"|observationFeelingSources/)
    if(mode==='revoked')valid=false
    if(mode==='forgotten')memoryClock+=400*86400000
    return JSON.stringify({next:mode==='choose'?'choose_life':mode==='deepen'?'deepen':mode==='think'&&post===1?'think':'rest',...(post===1?{intention_updates:[{op:'retain',text:idea}]}:{})})
   }
  },onContinuationPrompt:p=>{
   if(p.startsWith('【Life 公开回忆独立准备】'))return {recallQueries:['潮水涨落']}
   if(p.startsWith('【Life 自主选择后的私域独处】')){deep++;assert.ok(p.includes(note),p);return {action:'consider_inner_life',next:'rest'}}
   choices++
   if(choices===1)return {action:'recall_public_experience',id,recallQueries:['潮水涨落']}
   if(mode==='choose'||mode==='quota')assert.ok(p.includes(note),p)
   if(mode==='miss')assert.match(p,/not-found/)
   return {action:'stop',stopReasonCode:'rest'}
  }})
  id=r.store.beginHomeDiscovery(READ,candidates,scope).id
  if(mode==='quota')r.cfg.autonomousPlannerDailyLimit=4
  const out=await r.planner.tick({force:true})
  assert.equal(recalls,1,JSON.stringify(out));assert.equal(post,mode==='think'?2:['miss','quota'].includes(mode)?0:1,JSON.stringify(out));assert.equal(recalled,['miss','revoked','forgotten'].includes(mode)?0:1)
  assert.equal(choices,['choose','miss','quota'].includes(mode)?2:1);assert.equal(deep,mode==='deepen'?1:0)
  assert.equal(out.continuation.executed,0);assert.deepEqual(r.calls,[])
  assert.equal(r.store.intentions({includeClosed:true,limit:20}).find(x=>x.id===id).episodeSteps,1)
  assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),['miss','revoked','forgotten','quota'].includes(mode)?[]:[idea])
  assert.equal(r.planner.status().lifeRuns,r.modelCalls+post+1)
 }finally{gateway.close()}
}))

for(const mode of ['deepen','thought-then-deepen','revoked'])test('fresh verified visual reaches voluntarily chosen solitude without a second observation: '+mode,()=>temp(async dir=>{
 const note='窗外嫩绿色树叶在真实画面中晃动'
 let experienceCalls=0,deepCalls=0,generation=0
 const r=rig(dir,{native:true,thoughtSupport:true,visual:{...validVisual,perceptionHandoff:{video:{...validVisual.perceptionHandoff.video,modelDescription:note}}},
  primaryChoice:()=>({action:'browse_home'}),searchMemory:{
   getLifeAccountGeneration:()=>generation,
   invokeMotivation:async p=>{
    if(!p.includes(note))return '{"next":"choose_life"}'
    experienceCalls++
    if(mode==='revoked')generation++
    return JSON.stringify({next:mode==='thought-then-deepen'&&experienceCalls===1?'think':'deepen'})
   }
  },onContinuationPrompt:p=>{
   if(!p.startsWith('【Life 自主选择后的私域独处】'))return undefined
   deepCalls++
   const line=p.split('\n').find(x=>x.startsWith('【同轮自主思考已实际交付的经历】'))
   assert.ok(line?.includes(note),p)
   assert.match(line,/不是新发生的体验/);assert.doesNotMatch(line,/observation_ref|observationFeelingSources/)
   return {action:'consider_inner_life',next:'rest'}
  }})
 const result=await r.planner.tick({force:true})
 assert.equal(experienceCalls,mode==='thought-then-deepen'?2:1,JSON.stringify(result))
 assert.equal(deepCalls,mode==='revoked'?0:1)
 assert.equal(r.calls.filter(x=>x==='visual').length,1)
 if(mode!=='revoked')assert.equal(result.continuation.reason,'inner-life-considered')
 assert.equal(r.store.retainedThoughts(scope).length,0)
}))

test('fresh verified public discussion reaches voluntarily chosen solitude without a second read',()=>temp(async dir=>{
 let r,id,readCalls=0,deepCalls=0,post=0
 const snippet='我也喜欢纸飞机掠过窗边的那一幕'
 r=rig(dir,{native:true,homeEnabled:false,thoughtSupport:true,primaryChoice:()=>({action:'resume_episode',id}),searchMemory:{
  canLifeParticipateDiscussion:()=>true,
  executeVideoDiscussion:async(bvid,tag,current)=>{assert.ok(current());readCalls++;return {ok:true,verified:true,bvid,count:1,comments:[{rpid:'123',mid:'321',content:snippet}]}},
  inspectLifeVideoDiscussion:(...args)=>r.store.inspectVideoDiscussion(...args),
  prepareLifeSelectedDiscussion:async()=>({ok:true,rows:[],progress:{}}),
  invokeMotivation:async p=>{if(!p.includes(snippet))return '{"next":"choose_life"}';post++;return '{"next":"deepen"}'}
 },onContinuationPrompt:p=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){
    deepCalls++;const line=p.split('\n').find(x=>x.startsWith('【同轮自主思考已实际交付的经历】'))
    assert.ok(line?.includes(snippet),p);return {action:'consider_inner_life',next:'rest'}
  }
  return {action:'inspect_video_discussion',id,bvid:BV}
 }})
 id=r.store.beginVideoObservation(verifiedVideoObservation({source:'comment-interest',sourceId:'comment:'+READ,bvid:BV,title:'实际核验标题',at:T,accountTag:scope}),scope).id
 const result=await r.planner.tick({force:true})
 assert.equal(readCalls,1,JSON.stringify(result));assert.equal(post,1,JSON.stringify(result));assert.equal(deepCalls,1,JSON.stringify(result))
 assert.equal(result.continuation.reason,'inner-life-considered')
}))

const priorConcern=p=>JSON.parse(p.split('本轮已经提供的长期想法引用：')[1].split('\n')[0])[0].ref
for(const variant of ['saved','conflict','invalid','unchanged'])test('private motivation can start a project and settle its own mood with one call: '+variant,()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const {createEmotionalState}=await import('../lib/emotional-state.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T})
 const emotions=createEmotionalState({dataDir:dir,now:()=>T})
 const grant=(enabled,revision)=>book.manage(scope,{op:'studyPermission',key:'enabled',enabled,revision},()=>true)
 assert.ok(grant(true,0).ok)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const note={learningTrack:'skill',title:'观察水波',goal:'怎样画反光',note:'改用短折线表达亮面',next:'换个光源试试'}
 let calls=0
 const r=rig(dir,{seedThoughts:['水里的亮光该怎样画'],native:true,thoughtSupport:true,searchMemory:{
   getStudyStart:s=>book.offerStudyStart(s),beginDecisionTrace:o=>trace.begin(o),
   recordLifePrivateFeeling:({feeling,eventKey,isCurrent})=>{assert.ok(isCurrent());return emotions.update({...feeling,source:'life-reflection',eventKey})},
   invokeMotivation:async prompt=>{
     calls++;assert.match(prompt,/study_start/);assert.match(prompt,/无变化填 null/)
     assert.match(prompt,/组合这些能力：作品与复盘、文字与表格处理、公开资料/);assert.doesNotMatch(prompt,/workbench.copy|expression.draft|表达素材库/)
     if(variant==='conflict')assert.ok(grant(false,1).ok)
     return JSON.stringify({next:'rest',study_start:{...note,from:priorConcern(prompt),...(variant==='invalid'?{id:99}:{})},
       mood_update:variant==='unchanged'?null:{mood:'curious',intensity:2,additional_feelings:[{mood:'calm',intensity:1}]}})
   }
 },hostReply:()=>assert.fail('no extra menu')})
 const result=await r.planner.tick()
 assert.equal(result.result,'voluntary-rest',JSON.stringify(result))
 assert.equal(calls,1);assert.equal(r.modelCalls,0);assert.deepEqual(r.calls,[])
 const saved=['saved','unchanged'].includes(variant)
 assert.equal(book.inspect(scope).study.projects.length,saved?1:0)
 assert.equal(emotions.snapshot().history.length,variant==='unchanged'?0:1)
 const flow=trace.list().runs[0].thoughtFlow.events
 assert.ok(flow.some(e=>e.kind==='free-private-feeling'&&e.code===(variant==='unchanged'?'unchanged':'recorded')))
 assert.ok(flow.some(e=>e.kind==='local-practice'&&e.code===(saved?'saved':variant)))
 assert.doesNotMatch(JSON.stringify(trace.list()),/观察水波|短折线/)
 if(saved)assert.match(book.offer(scope).prompt,/怎样画反光/)
}))

test('a private first note survives choose_life but never enters the following action menu',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T})
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},()=>true).ok)
 const start={learningTrack:'skill',title:'山水速写',goal:'练习阴影',note:'沿着山脊先画暗面',next:'观察光线的走向'}
 const r=rig(dir,{seedThoughts:['怎么画山脊的暗面'],native:true,primary:'skip',thoughtSupport:true,searchMemory:{
   getStudyStart:s=>book.offerStudyStart(s),
   invokeMotivation:async p=>JSON.stringify({next:'choose_life',study_start:{...start,from:priorConcern(p)}})
 },hostReply:p=>{assert.doesNotMatch(p,/山水速写|山脊先画|study_start/);return JSON.stringify({action:'skip'})}})
 const result=await r.planner.tick()
 assert.equal(r.modelCalls,1);assert.equal(result.result,'voluntary-rest')
 assert.equal(book.inspect(scope).study.projects[0].step.note,start.note)
}))

test('cognition recall enters only the already chosen private thought with no extra model round',()=>temp(async dir=>{
 let reads=0,deep=0
 const r=innerLifeRig(dir,{extra:{getOwnerChatReadiness:()=>({eligible:true,idleEligible:true}),getLifeCognitionContext:async({query,isCurrent})=>{
  reads++;assert.match(query,/纸飞机/);assert.ok(isCurrent());return {rows:[{source:'认知参考',summary:'合成公开作品角色蓝帽形象'}],isCurrent}
 }},reply:({p})=>{
  if(p.startsWith('【Life 自主选择后的私域独处】')){deep++;assert.match(p,/合成公开作品角色蓝帽形象/);return {action:'consider_inner_life'}}
  assert.doesNotMatch(p,/合成公开作品角色蓝帽形象/);return {action:'consider_inner_life',deepen_inner_life:true}
 }})
 await r.planner.tick()
 assert.equal(reads,1);assert.equal(deep,1);assert.equal(r.calls,2);assert.equal(r.external,0)
}))

for(const from of ['new','unseen'])test('curiosity can survive rest without a fabricated practice: '+from,()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T})
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},()=>true).ok)
 const thought='同样是捂着嘴，怎么只动一下眼角就像在偷笑了'
 const q={learningTrack:'skill',title:'表情包制作',goal:'只改眼睛能不能画出忍笑'}
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   getStudyStart:s=>book.offerStudyStart(s),
   invokeMotivation:async p=>{
    assert.match(p,/study_interest/)
    return JSON.stringify({current_thought:thought,retain_current:true,study_interest:{...q,from},next:'rest'})
   }
 },hostReply:()=>assert.fail('extra call')})
 const result=await r.planner.tick()
 assert.equal(result.result,'voluntary-rest')
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[thought])
 const start=book.offerStudyStart(scope)
 assert.equal(start.overview.attempts,0)
 assert.equal(start.overview.untried,0)
 assert.equal(book.inspect(scope).study.projects.length,0)
 const practice=book.offer(scope,{existingOnly:true})
 assert.equal((await practice.study({kind:'study',...q,note:'偷笑',next:'改稿'},()=>true)).ok,false)
 assert.equal((await practice.study({kind:'study',...q,interestOnly:true},()=>true)).ok,false)
}))

test('fresh verified metadata supports a literal culture hint without creating a project on first contact',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),hints=[]
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},()=>true).ok)
 const r=rig(dir,{native:true,thoughtSupport:true,choices:['inspect_exploration','stop'],searchMemory:{
  getConfig:()=>({...config(),homeRecommendationsEnabled:true,memeMemoryEnabled:true}),
  getStudyStart:s=>book.offerStudyStart(s),
  recordCultureHint:(data,live)=>{if(live())hints.push(data)},
  invokeMotivation:async prompt=>prompt.includes('culture_hint')?JSON.stringify({next:'rest',
    culture_hint:{source:0,name:'核验'},study_interest:{title:'取标题',goal:'如何让短句读起来更自然'}}):'{}'
 }})
 const result=await r.planner.tick({force:true})
 assert.deepEqual(hints,[{videos:[{bvid:BV,title:'实际核验标题',hint:'核验'}]}],JSON.stringify(result))
 assert.equal(book.offerStudyStart(scope).overview.untried,0)
}))

test('fresh visual can recall other scenes without a named profile or another model request',()=>temp(async dir=>{
 const history=(bvid,note)=>({bvid,source:'low-resolution-preview',frameCount:2,at:T-4000,sceneNotes:[note]})
 const feeling={mood:'curious',intensity:2,source:'video-model',at:T-3000}
 const memorized=[history(BV,'同片重复的历史笔记'),{...history('BV1abcde9876','上次的圆尾巴像一把扇子'),historicalFeeling:feeling}]
 let seen=[]
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
  getRecentLifeVideoMemory:async()=>memorized,validateLifeVideoMemory:({rows})=>rows.every(r=>memorized.includes(r)),
  invokeMotivation:async prompt=>{
   if(!prompt.includes('earlierScenes'))return '{}'
   seen.push(prompt)
   return JSON.stringify({next:'rest',current_thought:'还有别的角色会有这么圆的尾巴吗',retain_current:true})
  }
 }})
 const result=await r.planner.tick({force:true})
 assert.equal(seen.length,1,JSON.stringify(result))
 const row=JSON.parse(seen[0].split('）：').find(x=>x.startsWith('{"earlierScenes"')).split('\n')[0]).earlierScenes
 assert.deepEqual(row,[{observedAt:T-4000,source:'low-resolution-preview',notes:['上次的圆尾巴像一把扇子'],historicalFeeling:feeling}])
 assert.equal(r.store.retainedThoughts(scope).length,1)
}))

test('a repeated private thought cannot bump time or swallow an independent thought in the same reply',()=>temp(async dir=>{
 const r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:['我记得那把扇子']})
 const offered=r.store.retainedThoughts(scope),indices=[]
 const result=r.store.updateThoughts({accountTag:scope,offered,isCurrent:()=>true,
  updates:[{op:'retain',text:offered[0].text},{op:'retain',text:'圆尾巴是不是也能扇风'}],
  onRetained:(_,positions)=>indices.push(...positions)})
 assert.equal(result.changed,1)
 assert.deepEqual(indices,[1])
 assert.equal(r.store.retainedThoughts(scope).length,2)
}))

test('a retained concern can lead to an untried shelf, voluntary return and practice',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
 const q={learningTrack:'skill',title:'练习配字',goal:'一句话要留多宽的边'}
 const r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:['横排的字会不会挡住笑脸'],searchMemory:{
   getStudyStart:s=>book.offerStudyStart(s),
   invokeMotivation:async p=>{
    const refs=JSON.parse(p.split('本轮已经提供的长期想法引用：')[1].split('\n')[0])
    return JSON.stringify({study_interest:{...q,from:refs[0].ref},next:'rest'})
   }
 }})
 await r.planner.tick()
 const [row]=book.inspect(scope).study.projects
 assert.equal(row.title,q.title)
 const act=p=>book.offer(scope).study({kind:'study',id:row.id,...p},live)
 assert.ok((await act({shelve:true,revisit:true})).ok)
 assert.equal(book.offerStudyStart(scope).overview.revisitable,1)
 assert.equal(book.offerStudyStart(scope).interest(q,live).reason,'unchanged')
 assert.ok((await act({resume:true})).ok)
 assert.equal(book.offerStudyStart(scope).overview.attempts,0)
 assert.ok((await act({note:'多留了半个字宽',next:'换一行试试'})).ok)
 assert.equal(book.offerStudyStart(scope).overview.attempts,1)
}))

for(const mode of ['accept','combined','defer','adjust','decline','ignore','revoked','ordinary'])test('voluntary study focus, isolated invitation and live receipt: '+mode,()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 const grant=enabled=>book.manage(scope,{op:'studyPermission',key:'enabled',enabled,revision:book.inspect(scope).revision},live)
 assert.ok(grant(true).ok)
 const title='听雨辨材质',goal='分辨四种落点的音色'
 const proposed=book.fromSession(scope,{title,goal},'有空想不想学听雨辨材质？',live)
 assert.ok(proposed.ok,JSON.stringify(proposed))
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const prompts=[],motives=[]
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:s=>book.offerStudyStart(s),
   getLifeQuietOwnerExperiences:()=>({rows:[{summary:'原有私域认识'}],recognitionOffers:[{id:'prior-ref',text:'原有私域认识'}],isCurrent:live,updateRecognition:()=>assert.fail()}),
   getLifeCognitionContext:async()=>({rows:[{summary:'待复核的听觉线索'}],isCurrent:live}),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async p=>{motives.push(p);return JSON.stringify({current_thought:'想听一听不同的声音',next:'deepen',study_focus:mode!=='ordinary'})}
 },hostReply:p=>{
   prompts.push(p)
   if(mode==='revoked')grant(false)
   const choice=['revoked','combined'].includes(mode)?'accept':mode
   const practice=prompts.length===1?{kind:'study',id:proposed.id,...(mode==='combined'?{firstAttempt:{note:'落在叶子上的声音更散',next:'对比瓦面'}}:{}),decision:{choice,why:'想从听觉入手',...(mode==='adjust'?{plan:'只先听两种'}:{})}}:
    {kind:'study',id:proposed.id,note:'落在叶子上的声音更散',next:'对比瓦面',method:'相同雨量下比较音色',review:'风也会影响判断'}
   return JSON.stringify({action:'consider_inner_life',...(['ignore','ordinary'].includes(mode)?{}:{practice}),
    ...(mode==='accept'&&prompts.length===1?{next:'think'}:{next:'rest',restReasonCode:'not-now'})})
 }})
 await r.planner.tick()
 assert.match(motives[0],/study_focus/);assert.doesNotMatch(motives[0],/听雨辨材质/)
 assert.equal(prompts.length,mode==='accept'?2:1)
 if(mode==='ordinary'){assert.doesNotMatch(prompts[0],/听雨辨材质/);assert.match(prompts[0],/原有私域认识/)}
 else{
   assert.match(prompts[0],/待考虑的课题编号/);assert.match(prompts[0],/听雨辨材质/)
   assert.match(prompts[0],/待复核的听觉线索/);assert.doesNotMatch(prompts[0],/原有私域认识|recognition_update/)
 }
 const row=createLifeSkillLearning({stateDir:dir}).inspect(scope).study.projects[0]
 const pending=['ignore','revoked','ordinary'].includes(mode)
 assert.equal(row.decision.choice,pending?'pending':mode==='combined'?'accept':mode)
 assert.equal(row.progress?.attempts||0,['accept','combined'].includes(mode)?1:0)
 assert.deepEqual(r.calls,[])
 const steps=trace.list().runs[0].steps
 assert.ok(steps.some(x=>x.kind==='study-window'&&x.code===(mode==='ordinary'?'recognition-only':'invitation-expanded')))
 assert.equal(steps.some(x=>x.kind==='study-decision'&&x.code===(mode==='combined'?'accept':mode)),!pending)
 assert.equal(steps.some(x=>x.kind==='study-entry'&&x.code==='learn'),['accept','combined'].includes(mode))
 assert.doesNotMatch(JSON.stringify(steps),/听雨辨材质|听觉入手|叶子上|听觉线索/)
}))

test('自选课题从疑问到实测、检出遗漏、换法复练，独处结束不再派发',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const events=[],book=createLifeSkillLearning({stateDir:dir,now:()=>T,onStudyActivity:e=>{events.push(e);throw Error('私人存储故障')}})
 const live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',revision:0,enabled:true},live).ok)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const q={learningTrack:'skill',title:'短句留白',goal:'怎样保留两个意象又写得短？'}
 const prompts=[]
 const r=rig(dir,{seedThoughts:['怎样用短句保留风和月亮'],native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:s=>book.offerStudyStart(s),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   getLifeQuietOwnerExperiences:()=>({rows:[{summary:'不得带入的私域经历'}],isCurrent:live}),
   invokeMotivation:async p=>{
     assert.match(p,/next:"study"/)
     return JSON.stringify({current_thought:'我想试试压缩一句话',study_interest:{...q,from:priorConcern(p)},next:'study'})
   }
 },hostReply:p=>{
   prompts.push(p)
   const id=book.inspect(scope).study.projects[0].id
   const drafts=[
    {method:'先铺开写出画面',note:'一阵风吹过高高的树梢',next:'看看缺了什么',check:{required:['风','月'],maxChars:6}},
    {method:'删修饰词，保留两个主体',note:'风过月明',review:'第一句太长，还漏了月亮',revise:true,next:'试试换成声音'}
   ]
   return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',id,...drafts[prompts.length-1]},next:prompts.length===1?'think':'rest'})
 }})
 await r.planner.tick()
 assert.equal(prompts.length,2)
 assert.match(prompts[0],/短句留白/);assert.match(prompts[1],/"missing":\["月"\]/)
 assert.doesNotMatch(prompts.join(''),/不得带入的私域经历/)
 const [row]=createLifeSkillLearning({stateDir:dir}).inspect(scope).study.projects
 assert.equal(row.origin,'self');assert.equal(row.progress.attempts,2);assert.equal(row.progress.revisions,1)
 assert.equal(row.step.textCheck.passed,true);assert.equal(row.step.revisionOf,2)
 assert.deepEqual(events.map(e=>e.entry.step.textCheck.passed),[false,true])
 assert.deepEqual(r.calls,[])
 const steps=trace.list().runs[0].steps
 assert.deepEqual(steps.filter(e=>e.kind==='study-memory').map(e=>e.code),['not-saved','not-saved'])
 assert.doesNotMatch(JSON.stringify(steps),/私人存储故障/)
 assert.deepEqual(steps.filter(e=>e.kind==='study-entry').map(e=>e.code),['suggest','learn','learn'])
 const ref=book.inspect(scope).study.projects[0].studyRef
 assert.deepEqual(steps.filter(e=>e.kind==='study-entry').map(e=>[e.studyRef,e.studyEntry]),[[ref,1],[ref,2],[ref,3]])
 assert.doesNotMatch(JSON.stringify(steps),/短句留白|风过月明|树梢/)
}))

test('自选课题使用独立选词，首次查空后选择另一来源，只有实际尝试计次',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const calls=[],learning=[],plans=[]
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T,request:async url=>{
   calls.push([url.hostname,url.searchParams.get('gsrsearch')])
   return Response.json(calls.length===1?{batchcomplete:true}:{query:{pages:[{ns:0,pageid:42,title:'投影练习',extract:'分别描出两个时刻的影子。'}]}})
 }})
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',revision:0,enabled:true},()=>true).ok)
 const r=rig(dir,{seedThoughts:['树影为什么会变化'],native:true,thoughtSupport:true,searchMemory:{
   getStudyStart:s=>book.offerStudyStart(s),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async p=>JSON.stringify({next:'study',study_focus:true,study_interest:{from:priorConcern(p),learningTrack:'research',inquiry:{gap:'两个时刻观察角度是否一致',test:'查投影资料对照影子轮廓'},title:'影子笔记',goal:'想弄清树影移动的规律'}})
 },hostReply:p=>{
   if(p.includes('独立公开选词')){plans.push(p);return JSON.stringify({terms:['日晷原理']})}
   const id=book.inspect(scope).study.projects[0].id
   const drafts=[
    {use:{tool:'sources.plan',input:'光线方向与物体投影'}},
    {use:{tool:'sources.search',input:{provider:'web',index:1}}},
    {use:{tool:'sources.search',input:{provider:'handbook',index:1}}},
    {note:'在纸上固定树的位置，分两次描出阴影边缘',next:'再换个角度',method:'换资料源后比较轮廓',review:'第一次没查到，第二次找到对照方法',cite:1,keepSteps:[1,3]}
   ]
   const draft=drafts[learning.length]
   learning.push(p)
   return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',id,...draft},next:learning.length<4?'think':'rest'})
 }})
 await r.planner.tick()
 assert.equal(plans.length,1);assert.doesNotMatch(plans[0],/影子笔记|树影移动/)
 assert.deepEqual(calls,[['zh.wikipedia.org','日晷原理'],['zh.wikibooks.org','日晷原理']])
 assert.match(learning[2],/"status":"empty"/);assert.match(learning[3],/分别描出两个时刻/)
 const [row]=book.inspect(scope).study.projects
 assert.deepEqual(row.trials.map(t=>t.received),[true,false,true])
 assert.equal(row.progress.attempts,1);assert.equal(row.step.citation.page,42)
 assert.deepEqual(row.routine.route,['sources.plan','sources.search'])
}))

test('私域动机在新画面与旧视觉印象上提供匿名描述对应的角色候选，不改写视觉输入',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T})
 const manage=body=>book.manage(scope,{...body,revision:book.inspect(scope).revision},()=>true)
 assert.ok(manage({op:'studyPermission',key:'enabled',enabled:true}).ok)
 for(const edition of ['春','秋'])assert.ok(manage({op:'suggest',title:'潮汐'+edition,goal:'核对轮廓',reference:{label:'潮汐',edition,features:'蓝发少女，鱼形发卡'}}).ok)
 const memorized=[{bvid:OTHER,source:'low-resolution-preview',frameCount:2,at:T-4000,sceneNotes:['蓝发少女站在河边']}]
 const visual=structuredClone(validVisual)
 visual.perceptionHandoff.video.modelDescription=visual.visual.description='蓝发少女举起雨伞'
 const seen=[]
 const r=rig(dir,{native:true,thoughtSupport:true,visual,searchMemory:{
  getRecentLifeVideoMemory:async()=>memorized,validateLifeVideoMemory:({rows})=>rows.every(r=>memorized.includes(r)),
  getSceneCognition:({scope:s,scenes,isCurrent})=>book.sceneRecall(s,scenes,isCurrent),
  invokeMotivation:async p=>{
   if(p.includes('【私下的外形联想】'))seen.push(p)
   return p.includes('earlierScenes')?JSON.stringify({next:'rest'}):'{}'
  }
 }})
 await r.planner.tick({force:true})
 const prompt=seen.find(p=>p.includes('earlierScenes'))||''
 assert.match(prompt,/私下的外形联想.*本轮画面.*潮汐.*同名多版.*过往画面.*潮汐/)
 assert.doesNotMatch(JSON.stringify(memorized)+JSON.stringify(visual),/潮汐/)
 assert.ok(r.prompts.every(p=>!p.includes('私下的外形联想')))
}))

test('study invalid decision is explained only on voluntary continuation, then accepted atomically',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
 const {id}=book.fromSession(scope,{title:'听雨辨材质',goal:'分辨四种落点的音色'},'有空想不想学听雨辨材质？',live)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 let calls=0
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:s=>book.offerStudyStart(s),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async()=>JSON.stringify({current_thought:'想听一听不同的声音',next:'study'})
 },hostReply:p=>{
   const practice={id:String(id),kind:'study'}
   if(++calls===1)return JSON.stringify({action:'consider_inner_life',practice:{...practice,decision:{choice:'accept',unexpected:'不应回显'}},next:'think'})
   assert.equal(book.inspect(scope).study.projects[0].decision.choice,'pending')
   assert.match(p,/上次学习决定未保存/);assert.doesNotMatch(p,/不应回显/)
   return JSON.stringify({action:'consider_inner_life',practice:{...practice,decision:'accept',why:'想分辨音色',note:'尝试比较两种落点',next:'再听另一种'},next:'rest'})
 }})
 await r.planner.tick()
 const row=createLifeSkillLearning({stateDir:dir}).inspect(scope).study.projects[0]
 assert.equal(calls,2);assert.equal(row.decision.choice,'accept');assert.equal(row.progress.attempts,1)
 const steps=trace.list().runs[0].steps
 assert.deepEqual(steps.filter(s=>s.kind==='study-decision').map(s=>s.code),['decision-format','accept'])
 assert.doesNotMatch(JSON.stringify(steps),/不应回显/)
}))


for(const mode of ['no-recall','own-commit','generation-changed','integration-changed','revoked'])test('study receipt survives its own recall invalidation without reviving stale scope: '+mode,()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 let generation=1,revision=1,reads=0,calls=0
 const automaticSession=createAutomaticSessionScope(()=>({mode:'autonomous-life',revision}))
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T})
 const live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
 const {id}=book.offerStudyStart(scope).interest({learningTrack:'skill',title:'短句练习',goal:'删掉修饰语'},live)
 const first=await book.offer(scope,{platform:true,existingOnly:true}).study({kind:'study',id,note:'明亮的月色',method:'先写出形容词',review:'太长了',next:'缩短'},live)
 assert.ok(first.ok)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 let recalled
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   automaticSession,getLifeAccountGeneration:()=>generation,beginDecisionTrace:o=>trace.begin(o),
   getStudyStart:s=>book.offerStudyStart(s),
   getPlatformPractice:(s,o)=>{
    const offer=book.offer(s,{...o,platform:true})
    if(!offer?.study)return offer
    return {...offer,study:async(...args)=>{
     if(mode==='revoked')assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:false,revision:book.inspect(scope).revision},live).ok)
     const result=await offer.study(...args)
     if(mode==='generation-changed')generation++
     if(mode==='integration-changed')revision++
     return result
    }}
   },
   getLifeCognitionContext:async({query,isCurrent})=>{
    if(mode==='no-recall')return null
    recalled=book.skillRecall(scope,query,isCurrent)
    assert.ok(recalled.length);assert.ok(recalled.validateRecall())
    reads++
    return {rows:recalled,isCurrent:recalled.validateRecall}
   },
   invokeMotivation:async()=>JSON.stringify({current_thought:'想试试写短句',next:'study'})
 },hostReply:()=>{
   calls++
   return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',id,note:'明月照水',method:'改用动词',review:'太长了',next:'换个意象'},next:'rest'})
 }})
 await r.planner.tick()
 assert.equal(calls,1);assert.equal(reads,mode==='no-recall'?0:1)
 const saved=mode!=='revoked'
 assert.equal(book.inspect(scope).study.projects[0].progress.attempts,saved?2:1)
 if(recalled)assert.equal(recalled.validateRecall(),false)
 const steps=trace.list().runs[0].steps
 assert.equal(steps.filter(e=>e.kind==='local-practice'&&e.code==='saved').length,saved?1:0)
 assert.equal(steps.filter(e=>e.kind==='study-entry'&&e.code==='learn').length,saved?1:0)
 if(['no-recall','own-commit'].includes(mode)){
   assert.equal(r.planner.inspectLocalPractice(scope)?.state,'saved')
 }else assert.equal(r.planner.inspectLocalPractice(scope),null)
 assert.equal(r.planner.inspectLocalPractice('e'.repeat(16)),null)
 assert.doesNotMatch(JSON.stringify(trace.list()),/明月照水|改用动词/)
}))

for(const mode of ['no-recall','method','unchanged','clock','unrelated','added-during-study','revise','release','concurrent','revoked','generation','integration','culture','prior-edited','failed','copy','scope','foreign-step'])test('practice and retained thought settle independently '+mode,()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 let generation=1,revision=1,clock=T,valid=true,active=true,calls=0,matched
 const automaticSession=createAutomaticSessionScope(()=>({mode:'autonomous-life',revision}))
 const book=createLifeSkillLearning({stateDir:dir,now:()=>clock}),live=()=>true
 const permission=(key,enabled)=>book.manage(scope,{op:'studyPermission',key,enabled,revision:book.inspect(scope).revision},live)
 assert.ok(permission('enabled',true).ok)
 const {id}=book.offerStudyStart(scope).interest({learningTrack:'skill',title:'短句练习',goal:'删掉修饰语'},live)
 const method='短句里少用修饰语',idea='想留意月光的变化',old='我想写一行短句'
 assert.ok((await book.offer(scope).study({kind:'study',id,note:'明亮的月色',method,review:'太长了',next:'缩短'},live)).ok)
 const seeded=['revise','release','prior-edited'].includes(mode)
 const {privateCognitionContext}=await import('../lib/life-cognition-bridge.mjs')
 const {createModelInvocationJournal}=await import('../lib/model-invocation-journal.mjs')
 const modelInvocationJournal=createModelInvocationJournal({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 modelInvocationJournal.record({admitted:true,tokens:257})
 const {default:vm}=await import('node:vm')
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const block=src.slice(src.indexOf('    getLifeCognitionContext:async'),src.indexOf('    getLocalPractice:async(scope,options)'))
 const adapter=vm.runInNewContext('({'+block+'})',{
   privateCognitionContext,automaticSession,modelInvocationJournal,
   studyRecallIdeas:new Function('lifeOpportunities','retainedThoughtReference',src.slice(src.indexOf('  const studyRecallIdeas='),src.indexOf('  longTermMemory = createLongTermMemory({'))+'\nreturn studyRecallIdeas')(
     createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>clock}),retainedThoughtReference),
   isLocalLifeScope:()=>false,platformSkillLearningScope:()=>scope,trustedLifeAccountTag:()=>scope,
   platformPracticeActive:()=>active,accountBinding:{generation:()=>generation},
   platformSkillLearningRevision:()=>generation+'-'+revision,
   localSkillLearning:{...book,skillRecall:(...args)=>{
     const result=book.skillRecall(...args)
     matched=result.length
     return result
   }},
   interactionMemeLookup:{recallCognition:async()=>Object.assign([],{validateRecall:()=>valid})}
 })
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:seeded?[old]:[],searchMemory:{
   automaticSession,getLifeAccountGeneration:()=>generation,beginDecisionTrace:o=>trace.begin(o),
   studyThoughtSettlement:createStudyThoughtSettlement({workbench:book,opportunities:createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>clock}),
     resolve:()=>active?{scope,identity:[generation,revision]}:null}),
   getStudyStart:s=>book.offerStudyStart(s),
   getPlatformPractice:async(s,o)=>{
    const offer=await adapter.getPlatformPractice(s,o)
    return {...offer,study:async(...args)=>{
     const result=await offer.study(...args)
     if(mode==='scope')active=false
     if(mode==='foreign-step')assert.ok((await book.offer(scope).study({kind:'study',id,note:'另一个会话写的短句',next:'另试'},live)).ok)
     if(mode==='concurrent')assert.ok(permission('inbox',false).ok)
     if(mode==='revoked')assert.ok(permission('enabled',false).ok)
     if(mode==='generation')generation++
     if(mode==='integration')revision++
     if(mode==='culture')valid=false
     if(mode==='prior-edited')assert.ok(r.store.updateThoughts({accountTag:scope,offered:r.store.retainedThoughts(scope),updates:[{op:'release',id:r.store.retainedThoughts(scope)[0].id}],isCurrent:live}).ok)
     return mode==='copy'?{...result}:result
    }}
   },
   getLifeCognitionContext:mode==='no-recall'?async()=>null:adapter.getLifeCognitionContext,
   invokeMotivation:async()=>JSON.stringify({current_thought:mode==='unrelated'?'冰川地质':'想试试写短句',next:'study'})
 },hostReply:prompt=>{
   assert.match(prompt,/257 Token/)
   calls++
   if(mode==='clock')clock+=1000
   if(mode==='added-during-study')assert.ok(book.fromSession(scope,{title:'统计矩阵',goal:'逐列累加',learningTrack:'skill'},'另一件事',live).ok)
   const update=seeded?{id:r.store.retainedThoughts(scope)[0].id,...(mode==='release'?{op:'release'}:{op:'revise',text:idea})}:{op:'retain',text:idea}
   return JSON.stringify({action:'consider_inner_life',intention_updates:[update],practice:{kind:'study',id,note:mode==='failed'?'':'明月照水',method:['unchanged','clock'].includes(mode)?method:'短句改用动词',review:'太长了',next:'换个意象'},next:'rest'})
 }})
 await r.planner.tick()
 assert.equal(calls,1)
 const reopened=createLifeSkillLearning({stateDir:dir})
 assert.equal(reopened.inspect(scope).study.projects[0].progress.attempts,mode==='failed'?1:mode==='foreign-step'?3:2)
 const blocked=['concurrent','revoked','generation','integration','culture','prior-edited','copy','scope','foreign-step'].includes(mode)
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),blocked||mode==='release'?[]:[idea])
 if(mode!=='no-recall')assert.equal(matched,mode==='unrelated'?0:1)
 const steps=trace.list().runs[0].steps
 assert.equal(steps.filter(e=>e.kind==='local-practice'&&e.code==='saved').length,mode==='failed'?0:1)
 if(!blocked&&mode!=='failed'){
   assert.ok(steps.some(x=>x.kind==='study-thought'&&x.code==='settled'))
   assert.ok(steps.some(x=>x.kind==='study-progress'&&x.origin==='self'&&x.code==='practice'))
 }
 assert.equal(r.store.pendingStudyLink(scope),null)
}))

for(const mode of ['fresh','no-focus','bad-ref','rest'])test('first curiosity is optional and needs explicit study: '+mode,()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T})
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},()=>true).ok)
 const q={learningTrack:'skill',title:'月下留白',goal:'怎样只用四个字留下画面'}
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   getStudyStart:s=>book.offerStudyStart(s),getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async()=>JSON.stringify({next:mode==='rest'?'rest':'study',
     ...(mode==='no-focus'?{}:{current_thought:'我想试着写月光'}),
     study_interest:{...q,...(mode==='bad-ref'?{from:'forged'}:{})}})
 },hostReply:()=>{
   const [row]=book.inspect(scope).study.projects
   return JSON.stringify({action:'consider_inner_life',next:'rest',...(row?{practice:{kind:'study',id:row.id,note:'月落无声',next:'再试另一句'}}:{})})
 }})
 await r.planner.tick()
 const rows=createLifeSkillLearning({stateDir:dir}).inspect(scope).study.projects
 assert.equal(rows.length,mode==='fresh'?1:0)
 if(rows.length){
   assert.equal(rows[0].progress.attempts,1)
   assert.equal(rows[0].origin,'self')
   assert.equal(book.offerStudyStart(scope).interest(q,()=>true).reason,'unchanged')
 }
 assert.deepEqual(r.calls,[])
}))

for(const scene of ['quiet','unrelated','counterexample','interrupted','focus']){
 test('daily planner resumes only the validated idea and allows a different choice: '+scene,()=>temp(async dir=>{
  interruptedStudy(dir)
  const at=T+86400000
  const {settlement,book,store}=testSettlement(dir,1,at)
  const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>at})
  const pictures=['unrelated','counterexample','focus'].includes(scene)
  const ownerNote='主人刚才聊起了明天的天气'
  const note=scene==='unrelated'?'遥远冰川中的岩层':scene==='focus'?'连续用旁白叙述下雨的场景':'同样的雨景换个角度，角色语气完全变了'
  const rows=Array.from({length:3},(_,i)=>({bvid:'BV123456789'+i,frameCount:2,at:at-2000-i,
    source:'low-resolution-preview',recallRoute:'recent',title:note,sceneNotes:[note]}))
  let prompt=''
  const r=rig(dir,{native:true,thoughtSupport:true,now:()=>at,searchMemory:{
    studyThoughtSettlement:settlement,beginDecisionTrace:o=>trace.begin(o),getStudyStart:()=>book.offerStudyStart(studyScope19),
    getLifeOwnerContinuityContext:()=>scene==='interrupted'?{rows:[{source:'owner-dm',memoryKind:'experience',summary:ownerNote,at:at-1000}],isCurrent:()=>true}:null,
    getRecentLifeVideoMemory:()=>pictures?rows:[],validateLifeVideoMemory:({rows:given})=>given.every(row=>rows.includes(row)),
    invokeMotivation:async p=>{
      prompt=p
      const id=store.retainedThoughts(scope)[0]?.id
      const revise=scene==='counterexample'?[{op:'revise',id,text:'叙述角度也会改变读者听到的语气'}]:
        scene==='interrupted'?[{op:'release',id}]:[]
      return JSON.stringify({next:'rest',intention_updates:revise})
    }
  }})
  const result=await r.planner.tick()
  assert.ok(result.ok,JSON.stringify(result))
  assert.ok(prompt.includes(idea19),'original retained thought reaches actual motivation input')
  assert.equal(prompt.includes(note),pictures)
  assert.equal(prompt.includes(ownerNote),scene==='interrupted')
  assert.equal(store.pendingStudyLink(scope),null)
  assert.equal(book.inspect(studyScope19).study.projects[0].progress.attempts,2)
  assert.equal(r.calls.length,0)
  assert.equal(r.modelCalls,0)
  assert.deepEqual(store.retainedThoughts(scope).map(x=>x.text),scene==='counterexample'?['叙述角度也会改变读者听到的语气']:scene==='interrupted'?[]:[idea19])
  assert.ok(trace.list().runs.some(run=>run.steps.some(e=>e.kind==='study-thought'&&e.code==='recovered')))
 }))
}

test('planner receives scoped routes and emits only experiment and composition outcomes',()=>temp(async dir=>{
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.equal(book.offerStudyStart(scope),null)
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
 const {id}=await book.offer(scope).study({kind:'study',title:'实验冰洞',goal:'按长度归类',note:'测量',next:'归并',work:{name:'样本',body:'雪线\n雪线'}},live)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 let token
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:s=>book.offerStudyStart(s),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async p=>{
     assert.doesNotMatch(p,/实验冰洞|雪线|workRef|capabilities.ref/)
     return JSON.stringify({current_thought:'想检查记录',next:'study'})
   }
 },hostReply:p=>{
   const [item]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
   token=item.capabilities.ref
   const tool='workbench.process'
   return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',id,
     compose:{ref:token,intent:{choice:'act',purpose:'核对冰洞样本'},route:[tool]},
     use:{tool,input:{workRef:item.workRef,alternatives:[['sort'],['unique']],check:{lineLengths:[2]}}}}})
 }})
 await r.planner.tick()
 const row=book.inspect(scope).study.projects[0]
 assert.equal(row.composition?.status,'preview')
 assert.equal(row.processingPreview.body,'雪线')
 assert.equal(row.artifact.version,1)
 const steps=trace.list().runs[0].steps
 assert.deepEqual(steps.filter(s=>s.kind==='study-composition').map(s=>s.code),['preview','selected'])
 assert.doesNotMatch(JSON.stringify(steps),/雪线|实验冰洞|核对冰洞样本|workRef/)
 assert.ok(token&&!JSON.stringify(steps).includes(token))
 assert.deepEqual(r.calls,[])
}))

for(const mode of ['save','mismatch','revoked','pin','preview'])test('voluntary private processing through the planner and redacted trace: '+mode,()=>temp(async dir=>{
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 const configure=(key,enabled)=>book.manage(scope,{op:'studyPermission',key,enabled,revision:book.inspect(scope).revision},live)
 assert.ok(configure('enabled',true).ok)
 assert.ok(configure('processSelf',true).ok)
 const original='青雀\t3\n青雀\t4'
 const {id}=await book.offer(scope).study({kind:'study',title:'山间观察簿',goal:'同类汇总',note:'分两次观察',next:'按种类求和',work:{name:'鸟类记录',body:original}},live)
 assert.ok(id)
 if(mode==='pin'){
   assert.ok(book.manage(scope,{op:'processingSource',entry:1,id,revision:book.inspect(scope).revision},live).ok)
   assert.ok((await book.offer(scope).study({kind:'study',id,note:'记录新数目',next:'复核',review:'换稿',
     work:{name:'鸟类记录',body:'青雀\t8',base:1}},live)).ok)
 }
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 let ref,calls=0
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:s=>book.offerStudyStart(s),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async p=>{
     assert.doesNotMatch(p,/青雀|山间观察簿|workRef|sourceRef|inputBytes/)
     return JSON.stringify({current_thought:'想算算看',next:'study'})
   }
 },hostReply:p=>{
   calls++
   assert.match(p,/workbench\.process/)
   ref=p.match(/"workRef":"([^"]+)"/)[1]
   if(mode==='revoked')assert.ok(configure('processSelf',false).ok)
   const input={workRef:ref,steps:[{op:'sum',columns:[1,2]}],check:{required:[mode==='mismatch'?'青雀\t9':'青雀\t7']}}
   if(mode==='preview')input.preview=true
   if(mode==='pin')input.sourceRef=p.match(/"sourceRef":"([^"]+)"/)[1]
   return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',id,use:{tool:'workbench.process',input}},next:'rest'})
 }})
 await r.planner.tick()
 assert.equal(calls,1)
 assert.deepEqual(r.calls,[])
 const row=createLifeSkillLearning({stateDir:dir}).inspect(scope).study.projects[0]
 assert.equal(row.artifact.body,['save','pin'].includes(mode)?'青雀\t7':original)
 if(mode==='pin')assert.deepEqual(row.processingRun.source,{entry:1,version:1})
 if(mode==='preview')assert.equal(row.processingPreview.body,'青雀\t7')
 assert.equal(row.processingRun?.outcome,mode==='preview'?'preview':['save','pin'].includes(mode)?'saved':mode==='mismatch'?'mismatch':undefined)
 const steps=trace.list().runs[0].steps
 assert.equal(steps.find(x=>x.kind==='study-processing')?.code,row.processingRun?.outcome)
 assert.equal(steps.find(x=>x.kind==='study-lookup')?.code,mode==='preview'?'deferred':['save','pin'].includes(mode)?'received':mode==='mismatch'?'empty':undefined)
 assert.doesNotMatch(JSON.stringify(steps),/青雀|山间观察簿|workRef|sourceRef|inputBytes/)
 assert.ok(!JSON.stringify(steps).includes(ref))
}))

for(const correct of [false,true])test('planner reuses a private column method and checks the new target total without trace disclosure '+correct,()=>temp(async dir=>{
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 for(const key of ['enabled','processSelf'])
   assert.ok(book.manage(scope,{op:'studyPermission',key,enabled:true,revision:book.inspect(scope).revision},live).ok)
 const start=async(title,body)=>(await book.offer(scope).study({kind:'study',title,goal:'同类求和',
   note:'记录',next:'换题核算',work:{name:title,body}},live)).id
 const source=await start('来源表','飞鸟\t2\n飞鸟\t3')
 const offer=book.offer(scope)
 const workRef=offer.prompt.match(/"workRef":"([^"]+)"/)[1]
 assert.equal((await offer.study({kind:'study',id:source,use:{tool:'workbench.process',input:{
   workRef,steps:[{op:'sum',columns:[1,2]}],check:{maxChars:30}}}},live)).processingOutcome,'saved')
 const body='8\t浮萍\n-2\t浮萍',id=await start('样方表',body)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 let calls=0
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:s=>book.offerStudyStart(s),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async p=>{
     assert.doesNotMatch(p,/浮萍|飞鸟|workRef|recipeRef|processingProof/)
     return JSON.stringify({current_thought:'想换一种材料验算',next:'study'})
   }
 },hostReply:p=>{
   calls++
   assert.match(p,/bindings/)
   const input={workRef:p.match(/"workRef":"([^"]+)"/)[1],recipeRef:p.match(/"recipeRef":"([^"]+)"/)[1],
     bindings:[{step:1,columns:[2,1]}],check:{maxChars:30},table:{uniqueBy:[1],totals:[{column:2,value:correct?6:7}]}}
   return JSON.stringify({action:'consider_inner_life',practice:{kind:'study',id,use:{tool:'workbench.process',input}},next:'rest'})
 }})
 await r.planner.tick()
 assert.equal(calls,1)
 assert.deepEqual(r.calls,[])
 const row=book.inspect(scope).study.projects.find(x=>x.id===id)
 assert.equal(row.artifact.body,correct?'浮萍\t6':body)
 assert.deepEqual(row.processingProof.failed,correct?undefined:['totals'])
 const steps=trace.list().runs[0].steps
 assert.equal(steps.find(x=>x.kind==='study-processing')?.code,correct?'saved':'unverified')
 assert.doesNotMatch(JSON.stringify(steps),/浮萍|飞鸟|workRef|recipeRef|bindings|uniqueBy|totals|processingProof/)
}))

for(const mode of ['continue','new','rest','missing-reason','revoke'])test('nonempty study motivation reviews the original goal before opening another project: '+mode,()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T})
 const live=()=>true,inspect=()=>book.inspect(scope),manage=x=>book.manage(scope,{revision:inspect().revision,...x},live)
 assert.ok(manage({op:'studyPermission',key:'enabled',enabled:true}).ok)
 const original={title:'理解红石运算的信息传递',goal:'输入数值怎样通过红石电路形成输出数值'}
 const first=book.offerStudyStart(scope).interest(original,live)
 assert.ok(first.ok)
 const id=first.id
 assert.ok((await book.offer(scope,{studyOnly:true}).study({kind:'study',id,note:'一位半加器有和位及进位',next:'再试多位相加'},live)).ok)
 const question={learningTrack:'research',inquiry:{gap:'实际装置是否有延时',test:'用实测时序与电路图比较'},title:'理解逻辑门如何组成计算',goal:'输入数字怎样经过逻辑门变成输出数字'}
 const distinct={learningTrack:'skill',title:'辨别鸟鸣',goal:'分辨不同鸟类鸣声节奏'}
 const q=mode==='new'?distinct:question
 const initial=inspect().revision
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 let expanded=0
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:s=>book.offerStudyStart(s),getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async p=>{
     assert.doesNotMatch(p,/理解红石运算的信息传递|一位半加器/)
     return JSON.stringify({next:mode==='rest'?'rest':'study',current_thought:'我还想弄清自己的疑问',study_interest:q})
   }
 },hostReply:p=>{
   expanded++
   assert.equal(inspect().revision,initial,'the proposal must not be saved before comparison')
   assert.ok(p.includes(original.title)&&p.includes(original.goal)&&p.includes('再试多位相加'))
   assert.ok(p.includes(q.title)&&p.includes(q.goal)&&p.includes('newReason'))
   if(mode==='revoke')assert.ok(manage({op:'studyPermission',key:'enabled',enabled:false}).ok)
   const practice=mode==='continue'?{kind:'study',id,method:'核对列数与进位',check:{required:['=10']},work:{name:'对照表',body:'01+01=10'},review:'演算不能核实实际时序',note:'两位相加把低位进位送到高位',next:'核对溢出'}:
     {kind:'study',interestOnly:true,...q,...(mode==='missing-reason'?{}:{newReason:'鸟鸣的声学辨认不同于红石算术'})}
   return JSON.stringify({action:'consider_inner_life',next:'rest',practice})
 }})
 await r.planner.tick()
 const rows=inspect().study.projects
 assert.equal(rows.length,mode==='new'?2:1)
 assert.equal(rows.find(x=>x.id===id).progress.attempts,mode==='continue'?2:1)
 assert.equal(expanded,mode==='rest'?0:1)
 if(mode==='new')assert.equal(rows.find(x=>x.title===distinct.title).step,undefined)
 assert.deepEqual(r.calls,[])
 const steps=trace.list().runs.flatMap(x=>x.steps)
 assert.equal(steps.some(x=>x.kind==='local-practice'&&x.code==='review-existing'),mode!=='rest')
 assert.deepEqual(steps.filter(x=>x.kind==='study-entry').map(x=>x.code),mode==='continue'?['learn']:mode==='new'?['suggest']:[])
 assert.doesNotMatch(JSON.stringify(steps),/理解逻辑门如何组成计算|分辨不同鸟类鸣声节奏|两位相加把低位进位送到高位/)
}))

test('focused private question follows a successful page turn into recall, then expires on practice',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 const inspect=()=>book.inspect(scope)
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:inspect().revision},live).ok)
 const first=book.offerStudyStart(scope).interest({title:'加法电路',goal:'推导全加器'},live)
 for(const title of ['窗边听雨','比较海浪','辨认鸟鸣']){
   assert.ok((await book.offer(scope,{studyOnly:true}).study({kind:'study',interestOnly:true,title,goal:'区分不同声音'},live)).ok)
 }
 const privateQuestion={learningTrack:'research',inquiry:{gap:'装置中进位接线是否相符',test:'检查接线图再对照'},title:'多位加法衔接',goal:'进位怎样串起来'}
 const prompts=[],queries=[]
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   getStudyStart:s=>book.offerStudyStart(s),getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   getLifeCognitionContext:async({query})=>{queries.push(query);return null},
   invokeMotivation:async()=>JSON.stringify({next:'study',current_thought:'想想怎样往下试',study_interest:privateQuestion})
 },hostReply:p=>{
   prompts.push(p)
   const practice=prompts.length===1?{kind:'study',id:first.id,focus:true}:
     prompts.length===2?{kind:'study',id:first.id,method:'逐项检查接线记录',check:{sequence:['低位','高位']},work:{name:'接线记录',body:'低位进位接到高位输入'},review:'图纸尚待核验',note:'前一位输出接到下一位输入',next:'换一组数'}:undefined
   return JSON.stringify({action:'consider_inner_life',next:practice?'think':'rest',practice})
 }})
 await r.planner.tick()
 assert.equal(prompts.length,3)
 assert.deepEqual(prompts.map(p=>p.includes(privateQuestion.goal)),[true,true,false])
 assert.equal(queries.filter(p=>p.includes(privateQuestion.goal)).length,2)
 assert.equal(inspect().study.projects.length,4)
 assert.equal(inspect().study.projects[0].progress.attempts,1)
 assert.deepEqual(r.calls,[])
}))

test('study opportunity trace separates exposure, successful classification and private result',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:book.inspect(scope).revision},live).ok)
 const row=book.offerStudyStart(scope).interest({title:'练习辨别节奏',goal:'比较不同声音的停顿时长'},live)
 assert.ok(row.ok)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:s=>book.offerStudyStart(s),getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async()=>JSON.stringify({current_thought:'想想旧题',next:'deepen',study_focus:true})
 },hostReply:()=>JSON.stringify({action:'consider_inner_life',next:'rest',practice:{
   kind:'study',organize:[{id:row.id,track:'skill',why:'按时间反复试验'}]}})})
 await r.planner.tick()
 const steps=trace.list().runs[0].steps
 assert.equal(book.inspect(scope).study.projects[0].learningTrack,'skill')
 assert.ok(steps.some(x=>x.kind==='study-motivation'&&x.code==='unsorted'&&x.provided===1))
 assert.ok(steps.some(x=>x.kind==='study-coverage'&&x.code==='classification'&&x.provided===1))
 assert.ok(steps.some(x=>x.kind==='study-selection'&&x.code==='classification-saved'))
 const ref=book.inspect(scope).study.projects[0].studyRef
 const saved=steps.find(x=>x.kind==='study-entry'&&x.code==='setTrack')
 assert.equal(saved.studyRef,ref);assert.equal(saved.studyEntry,2)
 assert.equal(book.studyFlowEntry(scope,{ref,entry:2,revision:book.inspect(scope).revision},live).organized.why,'按时间反复试验')
 assert.doesNotMatch(JSON.stringify(steps),/练习辨别节奏|按时间反复试验/)
}))

test('ordinary choose_life can still open focused study without leaking project data to the menu',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:book.inspect(scope).revision},live).ok)
 const row=book.offerStudyStart(scope).interest({title:'练习辨别节奏',goal:'比较不同声音的停顿时长'},live)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T}),prompts=[]
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:s=>book.offerStudyStart(s),studyAvailable:()=>true,
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async()=>JSON.stringify({next:'choose_life'})
 },hostReply:p=>{
   prompts.push(p)
   return JSON.stringify(prompts.length===1?{action:'consider_inner_life',deepen_inner_life:true,study_focus:true}:
     {action:'consider_inner_life',next:'rest',practice:{kind:'study',organize:[{id:row.id,track:'skill',why:'按时间反复试验'}]}})
 }})
 await r.planner.tick()
 const steps=trace.list().runs[0].steps
 assert.equal(prompts.length,2,JSON.stringify(steps.map(x=>x.code||x.type)))
 assert.doesNotMatch(prompts[0],/练习辨别节奏/)
 assert.match(prompts[0],/"study_focus":true/)
 assert.match(prompts[1],/你现在选择了专心学习/)
 assert.equal(book.inspect(scope).study.projects[0].learningTrack,'skill')
 for(const code of ['life-menu','life-focused','classification-saved'])assert.ok(steps.some(x=>x.code===code),code)
}))

test('continuation study requires this menu and explicit deepening',async()=>{
 const {parseContinuationDecision}=await import('../lib/life-continuation.mjs')
 const action='consider_inner_life',menu=[{action,deepeningAvailable:true,studyAvailable:true}]
 const proposal={action,deepen_inner_life:true,study_focus:true}
 assert.match(lifeDirectionContext(menu,{continuation:true}),/"study_focus":true/)
 assert.equal(parseContinuationDecision(JSON.stringify(proposal),menu).study_focus,true)
 for(const draft of [{...proposal,deepen_inner_life:false},{...proposal,study_focus:'yes'},{...proposal,id:1}])
  assert.equal(parseContinuationDecision(JSON.stringify(draft),menu).action,'stop')
 assert.equal(parseContinuationDecision(JSON.stringify(proposal),[{action,deepeningAvailable:true}]).action,'stop')
})

test('episode menu reaches private focused study and a no-draft result without another public action',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T})
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:book.inspect(scope).revision},()=>true).ok)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
    beginDecisionTrace:o=>trace.begin(o),studyAvailable:()=>true,getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true})
  },onContinuationPrompt:p=>p.includes('【Life 自主选择后的私域独处')?
    {action:'consider_inner_life',next:'rest'}:{action:'consider_inner_life',deepen_inner_life:true,study_focus:true}})
 await r.planner.tick()
 const codes=trace.list().runs[0].steps.filter(s=>s.kind?.startsWith('study-')).map(s=>s.code)
 assert.ok(r.prompts.some(p=>p.includes('你现在选择了专心学习')),JSON.stringify(codes))
 for(const code of ['continuation-menu','continuation-focused','no-study-draft'])assert.ok(codes.includes(code),code)
 assert.deepEqual(r.calls,['home'])
 assert.equal(book.inspect(scope).study.projects.length,0)
}))

for(const scenario of ['fresh','prior','unknown','conflict','generation','omit'])test('private solitude saves only an explicit live focus, '+scenario,()=>temp(async dir=>{
 const old='为什么风小的时候纸飞机反而飞得久',fresh='也许折痕会改变落点'
 const r=innerLifeRig(dir,{extra:{getOwnerChatReadiness:()=>({eligible:true,idleEligible:true})},reply:({p,revokeGeneration})=>{
   if(!p.startsWith('【Life 自主选择后的私域独处】'))return {action:'consider_inner_life',current_thought:old,deepen_inner_life:true}
   assert.match(p,/retain_from/)
   const ref=JSON.parse(p.match(/current_thought_from:("[a-f0-9]{16}")/)[1])
   if(scenario==='generation')revokeGeneration()
   return {action:'consider_inner_life',current_thought:fresh,
    ...(['fresh','generation','conflict'].includes(scenario)?{retain_current:true}:{}),
    ...(['prior','conflict','unknown'].includes(scenario)?{retain_from:scenario==='unknown'?'wrong':ref}:{})}
 }})
 await r.planner.tick()
 assert.equal(r.calls,2);assert.equal(r.external,0)
 assert.deepEqual(r.store.retainedThoughts(scope).map(r=>r.text),[r.marker,...(scenario==='fresh'?[fresh]:scenario==='prior'?[old]:[])])
}))
test('voluntary save in a legacy single private reply does not require next or another turn',()=>temp(async dir=>{
 const text='潮汐改变时水声也会改变吗'
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   invokeMotivation:async()=>JSON.stringify({current_thought:text,retain_current:true})
 },hostReply:()=>JSON.stringify({action:'skip'})})
 await r.planner.tick()
 assert.deepEqual(r.store.retainedThoughts(scope).map(x=>x.text),[text])
}))

test('a private focus shortcut in the life menu and continuation keeps two exact thoughts without extra calls',()=>temp(async dir=>{
 const first='潮声好像也会有重音',second='回声里能分辨出沙滩和石头吗'
 const r=rig(dir,{native:true,thoughtSupport:true,
   primaryChoice:()=>({action:'browse_home',current_thought:first,retain_current:true}),
   onContinuationPrompt:p=>{assert.match(p,/retain_current/);return {action:'stop',current_thought:second,retain_current:true}}})
 const result=await r.planner.tick()
 assert.equal(result.action,'browse_home')
 assert.equal(r.modelCalls,2)
 assert.deepEqual(r.store.retainedThoughts(scope).map(row=>row.text),[first,second])
}))

for(const mode of ['practice','accept','adjust','defer','decline','ignore','unrelated','write-other','stale','revoke','thought-revise','thought-release','thought-unrelated','forged','conflict','menu','experience','continue']){
 test('private study during ordinary life without solitude: '+mode,()=>temp(async dir=>{
  const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
  const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
  const set=(key,enabled)=>book.manage(scope,{op:'studyPermission',key,enabled,revision:book.inspect(scope).revision},live)
  assert.ok(set('enabled',true).ok)
  const title='练习排布线条',goal='试试平行线的疏密变化'
  const id=book.fromSession(scope,{title,goal,learningTrack:'skill'},'想试试排布线条吗',live).id
  assert.ok(id)
  const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
  const menus=[],seen=[]
  const r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:['平行线的疏密会改变观感吗'],...(mode==='experience'?{visual:structuredClone(validVisual)}:{}),searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
   invokeMotivation:async p=>{
    if(mode==='experience'&&!p.includes('刚才的真实经历'))return JSON.stringify({next:'choose_life'})
    const card=JSON.parse(p.split('\n').find(line=>line.startsWith('[{"ref"')&&line.includes(title)))[0]
    if(mode==='continue'&&seen.length){
      seen.push({feedback:p.includes('已记录练习并保存作品'),fresh:seen[0].ref!==card.ref})
      return JSON.stringify({next:'rest'})
    }
    seen.push(card)
    if(['unrelated','write-other'].includes(mode)){
      assert.ok(book.fromSession(scope,{title:'白云配色',goal:'比较湖蓝和天蓝',learningTrack:'skill'},'试试配色',live).ok)
      if(mode==='unrelated')return JSON.stringify({next:'rest'})
    }
    if(mode==='ignore')return JSON.stringify({next:'rest'})
    if(mode==='revoke')set('enabled',false)
    if(mode==='stale')set('inbox',false)
    if(['thought-revise','thought-release','thought-unrelated'].includes(mode)){
      const offered=r.store.retainedThoughts(scope),id=offered[0].id
      const updates=mode==='thought-revise'?[{op:'revise',id,text:'想改用另一种构图'}]:
        mode==='thought-release'?[{op:'release',id}]:[{op:'retain',text:'下次看看云层'}]
      assert.ok(r.store.updateThoughts({accountTag:scope,offered,updates,isCurrent:live}).ok)
    }
    const choice=['accept','adjust','defer','decline'].includes(mode)?mode:'accept'
    const firstAttempt=['accept','adjust','defer','decline'].includes(mode)?undefined:
     {note:'从密到疏画两条线',next:'换方向',sketch:[[[1,1],[4,4]],[[3,1],[6,4]]]}
    return JSON.stringify({next:mode==='continue'?'think':['revoke','stale','menu'].includes(mode)?'choose_life':'rest',
     ...(mode==='conflict'?{study_interest:{title,goal}}:{}),study_now:{ref:mode==='forged'?'guess':card.ref,
       decision:{choice,why:'比较两种排列',...(choice==='adjust'?{plan:'先画两条'}:{})},firstAttempt}})
   }
  },...(mode==='experience'?{}:{hostReply:p=>{menus.push(p);return JSON.stringify({action:'skip'})}})})
  const outcome=await r.planner.tick({force:true})
  if(mode==='unrelated')assert.equal(outcome.result,'voluntary-rest')
  const steps=trace.list().runs[0].steps
  const usage=steps.find(x=>x.type==='model-input'&&x.budget?.skills>0)
  assert.ok(usage&&usage.budget.skills<=1000)
  const {target,over,...parts}=usage.budget
  assert.equal(Object.values(parts).reduce((a,b)=>a+b),usage.inputChars)
  assert.equal(over,Math.max(0,usage.inputChars-target))
  const codes=steps.filter(x=>x.kind==='study-in-life').map(x=>x.code)
  const row=book.inspect(scope).study.projects.find(r=>r.id===id)
  assert.equal(seen.length,mode==='continue'?2:1,JSON.stringify(codes))
  if(mode==='continue'){
   assert.deepEqual(seen[1],{feedback:true,fresh:true})
   assert.equal(row.progress.attempts,1)
  }
  assert.equal(menus.length,mode==='menu'?1:0)
  assert.ok([...menus,...r.prompts].every(p=>!p.includes(title)&&!p.includes(goal)&&!p.includes(seen[0].ref)))
  assert.ok(!JSON.stringify(steps).includes(title))
  const practiced=['practice','write-other','thought-unrelated','menu','experience','continue'].includes(mode)
  assert.equal(Boolean(row.step),practiced,JSON.stringify(codes))
  assert.equal(Boolean(row.artifact),practiced)
  assert.equal(row.decision.choice,practiced?'accept':['accept','adjust','defer','decline'].includes(mode)?mode:'pending')
  assert.equal(steps.some(x=>x.code==='work-saved'),practiced)
  assert.ok(codes.includes('offered'))
  if(mode==='experience')assert.ok(steps.some(x=>x.kind==='study-in-life'&&x.phase==='experience'&&x.code==='practiced'))
  if(mode==='ignore')assert.deepEqual(codes,['offered'])
  if(['revoke','stale','thought-revise','thought-release'].includes(mode))assert.ok(codes.includes('interrupted'))
  if(mode==='forged')assert.ok(codes.includes('invalid'))
  if(mode==='conflict')assert.ok(codes.includes('conflict'))
 }))
}

test('选片只在本次已核实标题的私下思考对照，未给菜单或诊断正文',()=>temp(async dir=>{
 const {recordInterestEvents,selectionClues}=await import('../lib/life-interests.mjs')
 const clock=()=>T,tag=scope,prior='此前的山谷回响'
 const events=[{title:prior,bvid:OTHER},{title:'实际核验标题',bvid:BV}].map((x,i)=>({...x,
   time:new Date(T-100+i).toISOString(),kind:'watch',tier:'selected'}))
 assert.equal(recordInterestEvents(dir,events,T,{accountTag:tag}).added,2)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>tag,now:clock})
 const inputs=[]
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),
   getSelectionClues:(s,bv)=>selectionClues(dir,s,bv,()=>s===tag,clock),
   invokeMotivation:async p=>{inputs.push(p);return JSON.stringify({next:p.includes(prior)?'rest':'choose_life'})}
 }})
 await r.planner.tick({force:true})
 assert.ok(!inputs[0].includes(prior))
 assert.ok(inputs.some(p=>p.includes(prior)&&p.includes('实际核验标题')))
 assert.ok(!r.prompts.some(p=>p.includes(prior)))
 assert.ok(trace.list().runs[0].steps.some(s=>s.budget?.selection>0))
 assert.ok(!JSON.stringify(trace.list()).includes(prior))
 assert.deepEqual(r.store.retainedThoughts(tag),[])
}))

for(const code of ['no-card','budget-omitted'])test('未交付的技能不产生引用或练习：'+code,()=>temp(async dir=>{
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},()=>true).ok)
 const title='扇面留白'
 const invite=book.fromSession(scope,{title,goal:'比较两边的弧度',learningTrack:'skill'},'想画折扇',live)
 assert.ok(invite.ok)
 if(code==='no-card')assert.ok((await book.offer(scope).study({kind:'study',id:invite.id,decision:{choice:'defer',why:'以后再想'}},live)).ok)
 const r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:[code==='no-card'?'河畔的回声':'扇面留白'],
   searchMemory:{beginDecisionTrace:o=>trace.begin(o),
     getStudyStart:(s,o)=>{
       const offer=book.offerStudyStart(s,o)
       for(const w of [offer.window,offer.window?.indexOnly,offer.window?.single].filter(Boolean))w.prompt+='超长提示'.repeat(1500)
       return offer
     },
     invokeMotivation:async p=>{
       assert.doesNotMatch(p,/study_now|超长提示/)
       return JSON.stringify({next:'rest'})
     }}})
 assert.equal((await r.planner.tick({force:true})).result,'voluntary-rest')
 const steps=trace.list().runs[0].steps
 assert.deepEqual(steps.filter(s=>s.kind==='study-in-life').map(s=>s.code),[code])
 assert.equal(steps.find(s=>s.type==='model-input').budget.skills,0)
 assert.equal(book.inspect(scope).study.projects[0].decision.choice,code==='no-card'?'defer':'pending')
}))

for(const change of ['revise','release','tangent'])test('retained origin requires its exact live version and explicit branch '+change,()=>temp(async dir=>{
 let n=0
 const r=innerLifeRig(dir,{reply:({store})=>{
   const row=store.retainedThoughts(scope)[0]
   if(!n++)return {action:'consider_inner_life',current_thought:'想到微风拐了弯',current_thought_from:retainedThoughtReference(scope,row.id)}
   if(n===2)return {action:'consider_inner_life',...(change==='tangent'?{current_thought:'现在只想听听雨声'}:
     {intention_updates:[{op:change,id:row.id,...(change==='revise'?{text:'只在意傍晚的云'}:{})}]})}
   return {action:'consider_inner_life'}
 }})
 for(let i=0;i<3;i++){
   if(i===2&&change==='release'){
     assert.deepEqual(r.store.retainedThoughts(scope),[])
     assert.equal((await r.planner.tick({force:true})).skipped,'nothing-to-do')
     r.advance()
     assert.ok(r.store.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:'另一个念头'}],isCurrent:()=>true}).ok)
   }
   assert.equal((await r.planner.tick({force:true})).result,'inner-life-considered')
   r.advance()
 }
 assert.equal(r.calls,3)
 assert.match(r.prompts[1],/明确由此生发的念头/)
 assert.doesNotMatch(r.prompts[2],/明确由此生发的念头|originProof/)
 if(change!=='tangent')assert.ok(!r.prompts[2].includes(r.marker))
 if(change==='revise')assert.match(r.prompts[2],/只在意傍晚的云/)
 assert.equal(r.external,0)
}))

test('retained topic reaches its existing private skill after rewording without a public action',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T})
 const title='折扇疏密',goal='调整扇骨',seen=[]
 const r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:['午后有些安静'],searchMemory:{
   getStudyStart:(s,o)=>book.offerStudyStart(s,o),
   invokeMotivation:async p=>{seen.push(p);return JSON.stringify({next:'rest'})}
 }})
 const ideaRef=retainedThoughtReference(scope,r.store.retainedThoughts(scope)[0].id)
 assert.equal(book.offerStudyStart(scope),null)
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},()=>true).ok)
 assert.ok(book.manage(scope,{op:'ideaToSkill',revision:1,title,goal,ideaRef},()=>true,null,x=>x===ideaRef).ok)
 assert.equal((await r.planner.tick({force:true})).result,'voluntary-rest')
 assert.equal(seen.length,1)
 assert.ok(seen[0].includes(title)&&seen[0].includes('"ideaRef":"'+ideaRef+'"'))
 assert.equal(book.inspect(scope).study.projects[0].step,undefined)
 assert.deepEqual(r.calls,[])
}))

test('手动 Life tick 的真实结算和重启可从管理状态与关闭回执核对',()=>temp(async dir=>{
 const gate=Promise.withResolvers(),started=Promise.withResolvers()
 const {planner}=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   invokeMotivation:async()=>{started.resolve();await gate.promise;return JSON.stringify({next:'rest'})}
 }})
 const work=planner.tick({force:true})
 try{
   await started.promise
   assert.equal(planner.status().executing,true)
   assert.equal((await planner.stopAndWait(0)).idle,false)
   const drain=planner.stopAndWait(2000)
   planner.start()
   gate.resolve()
   const receipt=await drain
   assert.equal(receipt.running,true)
   assert.equal(receipt.idle,false)
 }finally{gate.resolve();await work;planner.stop()}
 assert.equal(planner.status().executing,false)
 assert.equal((await planner.stopAndWait(0)).idle,true)
}))

test('私域跨日复测回执返回下一次自愿思考，放下不新增练习或公开内容',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const title='雾林写生',trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const old=createLifeSkillLearning({stateDir:dir,now:()=>T-86400000})
 assert.ok(old.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},()=>true).ok)
 const first=await old.offer(scope).study({kind:'study',title,goal:'用动词表现天气',learningTrack:'skill',
   note:'先写景色',next:'试试动态',method:'描写颜色',check:{required:['拂过']},work:{name:'山路',body:'雨后山路'}} ,()=>true)
 assert.ok(first.ok)
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),seen=[]
 const r=rig(dir,{native:true,thoughtSupport:true,seedThoughts:[title],searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
   invokeMotivation:async p=>{
     const [card]=JSON.parse(p.split('\n').find(line=>line.startsWith('[{"ref"')&&line.includes(title)))
     seen.push({card,received:p.includes('作品符合自定文字条件')})
     return JSON.stringify(seen.length===1?{next:'think',study_now:{ref:card.ref,note:'换成风的动作',
       next:'再试写声音',method:'由近到远',review:'动词使画面有了方向',revise:true,
       work:{name:'山路',base:card.workVersion,body:'清风拂过山路'}}}:
       {next:'rest',study_now:{ref:card.ref,shelve:true,revisit:true}})
   }
 }})
 await r.planner.tick({force:true})
 assert.equal(seen.length,2)
 assert.equal(seen[0].card.checked.passed,false)
 assert.ok(seen[1].received)
 assert.equal(seen[1].card.checked.passed,true)
 const steps=trace.list().runs[0].steps
 for(const code of ['work-passed','cross-day-revision','shelf-later'])assert.ok(steps.some(s=>s.kind==='study-outcome'&&s.code===code),code)
 const row=book.inspect(scope).study.projects[0]
 assert.equal(row.status,'shelved')
 assert.equal(row.progress.attempts,2)
 assert.equal(row.artifact.version,2)
 assert.doesNotMatch(JSON.stringify(steps),/雾林写生|拂过|山路/)
 assert.deepEqual(r.calls,[])
}))

for(const mode of ['work','ignore','forged','withdraw'])test('无联想自选练习：'+mode,()=>temp(async dir=>{
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},()=>true).ok)
 const read=()=>book.inspect(scope),title='远山小记'
 const {id}=book.offerStudyStart(scope).save({title,learningTrack:'skill',goal:'改写一段风景',note:'先看远处',next:'试写开头',method:'从远处落笔'},live)
 for(const other of ['白露','滴水'])assert.ok((await book.offer(scope).study({kind:'study',title:other,goal:'安静一刻',note:'暂放',next:'有空再看'},live)).ok)
 const views=[],cards=[]
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
   getPlatformPractice:(s,o)=>{
     if(mode==='withdraw')book.manage(s,{revision:read().revision,op:'pause',id},live)
     return book.offer(s,{...o,platform:true})
   },
   invokeMotivation:async p=>{
     const card=JSON.parse(p.split('【私下可自由翻看的旧题】')[1].split('\n')[1])[0]
     cards.push(card)
     return JSON.stringify(mode==='ignore'?{next:'rest'}:{next:'study',study_pick:[mode==='forged'?'foreign':card.ref]})
   }
 },hostReply:p=>{
   views.push(p)
   return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',id,note:'试了从远到近',next:'再看色彩',
     method:'先轮廓再细节',review:'层次更分明',work:{name:'山野',body:'远山如黛，近水如镜。'}}})
 }})
 await r.planner.tick({force:true})
 assert.equal(cards.length,1)
 assert.equal(cards[0].title,title)
 const steps=trace.list().runs[0].steps,events=steps.filter(x=>x.kind==='study-direction').map(x=>x.code)
 assert.ok(events.includes('browse'))
 const row=read().study.projects.find(p=>p.id===id)
 assert.equal(views.length,mode==='work'?1:0,JSON.stringify(events))
 if(mode==='work'){
   assert.equal(JSON.parse(views[0].split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])[0].id,id)
   assert.equal(row.artifact?.body,'远山如黛，近水如镜。')
   assert.ok(events.includes('picked')&&events.includes('opened'))
   assert.ok(steps.some(s=>s.kind==='study-outcome'&&s.code==='work-saved'))
 }else assert.equal(row.artifact,undefined)
 if(mode==='withdraw')assert.ok(events.includes('pick-stale'))
 if(mode==='forged')assert.ok(events.includes('pick-invalid'))
 assert.ok(!JSON.stringify(steps).includes(cards[0].ref))
 assert.doesNotMatch(JSON.stringify(steps),/远山小记|近水如镜/)
}))

test('自主图像工作流经真实规划入口跨日重开，从旧兴趣到成图和保留方法',()=>temp(async dir=>{
 const {mkdirSync}=await import('node:fs')
 const {addLifeVideoGallery}=await import('../lib/life-video-gallery.mjs')
 const {cropStudyImage}=await import('../lib/study-image-crop.mjs')
 const python=process.env.PYTHON||'python',live=()=>true
 const source=spawnSync(python,['-I','-B','-c','from PIL import Image; import sys; Image.new("RGB",(160,96),"teal").save(sys.stdout.buffer,"JPEG")'],{timeout:6000})
 assert.equal(source.status,0)
 const capture='c'.repeat(32),folder=join(dir,'vision-perception-captures',capture),file='storyboard-01.jpg'
 mkdirSync(folder,{recursive:true});writeFileSync(join(folder,file),source.stdout)
 const account='d'.repeat(16)
 assert.equal(addLifeVideoGallery(dir,{account,bvid:BV,verified:true,at:T,analysis:'测试色块',captures:[{id:capture,kind:'storyboard',images:[{file,times:[2,5],gridCols:2,gridRows:1}]}]}).ok,true)
 const route=['gallery.collect','expression.draft','expression.review','expression.save']
 const receipts=[],seen=[],prompts=[],historyOnly=[]
 let day=0,reviewed
 const now=()=>T+day*86400000
 const open=()=>createLifeSkillLearning({stateDir:dir,now,canStyle:live,
   vision:async ({task,images})=>{
     seen.push(task)
     if(task==='expressionDraft')return {usable:true,box:[0,0,1000,1000],label:'安静片刻',cell:1,caption:'Calm'}
     reviewed=images[0]
     return {usable:true,review:'轮廓清楚'}
   },cropExpression:(bytes,loc)=>cropStudyImage(bytes,loc,{python})})
 assert.ok(open().manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
 const {id}=open().offerStudyStart(scope).interest({title:'色块与心情',goal:'尝试不同的配色',learningTrack:'skill'},live)
 assert.ok(id)
 for(;day<5;day++){
   const book=open(),trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now})
   const r=rig(dir,{now,native:true,thoughtSupport:true,searchMemory:{
     beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
     getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true,account}),
     invokeMotivation:async p=>{
       const [card]=JSON.parse(p.split('【私下可自由翻看的旧题】')[1].split('\n')[1])
       return JSON.stringify({next:'study',study_pick:[card.ref]})
     }
   },hostReply:p=>{
     const [item]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
     prompts.push(item.capabilities.previous?.cursor)
     if(day>0)historyOnly.push(item.trials[0]?.historyOnly&&!item.capabilities.ready.includes('gallery.collect'))
     const input=day===0?1:day===1?{frame:1,lettering:true,effects:['gray',{op:'pixels',code:[['gt','x',100],['if','v1','b',230]],rgb:['v2','g','b']},{op:'border',width:5,rgb:[60,110,120]}]}:{base:item.expression?.version}
     const practice=day===4?{kind:'study',id,note:'外框与底色做了对照',next:'换个角度',method:'用边框引出颜色',review:'外框偏暗',keepImage:true,keepSteps:[1,2,3,4]}:
       {kind:'study',id,use:{tool:route[day],input},compose:{ref:item.capabilities.ref,...(day?{intent:{choice:'continue'}}:{route,intent:{choice:'act',purpose:'表达宁静'}})}}
     return JSON.stringify({action:'consider_inner_life',next:'rest',practice})
   }})
   await r.planner.tick({force:true})
   assert.deepEqual(r.calls,[])
   const steps=trace.list().runs[0].steps
   receipts.push(...steps.filter(s=>s.kind==='study-composition').map(s=>s.code))
   assert.doesNotMatch(JSON.stringify(steps),/色块与心情|表达宁静|安静片刻|Calm|study_pick/)
   assert.equal(book.inspect(scope).study.projects[0].number,day+2,JSON.stringify(receipts))
 }
 assert.deepEqual(prompts,[undefined,1,2,3,4])
 assert.deepEqual(historyOnly,[true,true,true,true])
 assert.deepEqual(receipts,['advance','advance','image-draft','pixels-draft','advance','image-ready','pixels-ready','complete','image-saved','pixels-saved','image-retained','pixels-retained'])
 assert.deepEqual(seen,['expressionDraft','expressionReview'])
 const [asset]=open().publishedStickers(scope,live)
 assert.equal(asset.digest,createHash('sha256').update(reviewed).digest('hex'))
 assert.deepEqual(open().inspect(scope).study.projects[0].routine.route,route)
}))

test('无材料研究题由 Life 自主换题、编程、纠正理解，重启只读当前版本',()=>temp(async dir=>{
 let day=0
 const live=()=>true,now=()=>T+day*86400000
 const open=()=>createLifeSkillLearning({stateDir:dir,now})
 assert.equal(open().offerStudyStart(scope),null)
 assert.ok(open().manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
 const {id}=open().offerStudyStart(scope).interest({title:'探究曲线',goal:'先想做法',learningTrack:'research'},live)
 const events=[],inputs=[]
 const instructions=[
   item=>({reframe:{base:item.number,title:'花期观察',goal:'核对两地花期差',learningTrack:'skill',why:'想从材料比较开始'}}),
   item=>({note:'写下观测',next:'逐行验证',work:{name:'记录',body:'甲\t7\t2\n乙\t4\t9'}}),
   item=>({rethink:{base:item.number,basis:'attempt',text:'暂猜差距不同',why:'还未核对'}}),
   item=>({use:{tool:'workbench.process',input:{workRef:item.workRef,steps:[{op:'compute',columns:[2,3],code:[['diff','c1','c2']]}],
     check:{required:['甲\t7\t2\t5']},table:{columns:4,totals:[{column:4,value:10}]}}}}),
   item=>({rethink:{base:item.number,basis:'work',text:'两个差值相同',why:'逐行都算出五'}})
 ]
 for(;day<instructions.length;day++){
   const book=open(),trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now})
   const r=rig(dir,{now,native:true,thoughtSupport:true,searchMemory:{
     beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
     getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
     invokeMotivation:async p=>{
       const [card]=JSON.parse(p.split('【私下可自由翻看的旧题】')[1].split('\n')[1])
       return JSON.stringify({next:'study',study_pick:[card.ref]})
     }
   },hostReply:p=>{
     const [item]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
     inputs.push(item)
     return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',id,...instructions[day](item)}})
   }})
   await r.planner.tick({force:true})
   assert.deepEqual(r.calls,[])
   const steps=trace.list().runs[0].steps
   assert.doesNotMatch(JSON.stringify(steps),/花期观察|暂猜差距|逐行都算出|"c1"|workRef/)
   events.push(...steps.filter(s=>s.kind==='study-entry'||s.kind==='study-processing').map(s=>s.code))
   assert.equal(book.inspect(scope).study.projects[0].number,day+2,JSON.stringify(events))
 }
 assert.ok(inputs[0].canReframe)
 assert.equal(inputs[1].title,'花期观察')
 assert.equal(inputs[3].insight.text,'暂猜差距不同')
 assert.equal(inputs[4].artifact.body,'甲\t7\t2\t5\n乙\t4\t9\t5')
 assert.deepEqual(events,['reframe','learn','rethink','compute-saved','research','saved','rethink'])
 const [item]=open().skillRecall(scope,'花期观察',live,{owner:true})
 assert.match(item.summary,/两个差值相同/)
 assert.doesNotMatch(item.summary,/暂猜差距不同/)
 assert.equal(open().inspect(scope).study.projects[0].progress.attempts,1)
}))

for(const retry of [true,false])test('写错计算程序只在自愿继续时收到说明并重新选参 '+retry,()=>temp(async dir=>{
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T})
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},()=>true).ok)
 const {id}=await book.offer(scope).study({kind:'study',title:'比大小',goal:'逐行找更大的数',learningTrack:'skill',
   note:'列出样本',next:'算一次',work:{name:'样本',body:'4\t7'}},()=>true)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const prompts=[],refs=[]
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:s=>book.offerStudyStart(s),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async()=>JSON.stringify({next:'study'})
 },hostReply:p=>{
   prompts.push(p)
   const [{workRef}]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
   refs.push(workRef)
   const input={workRef,steps:[{op:'compute',columns:[1,2],code:[['max','c1',prompts.length===1?'不可回显的寄存器':'c2']]}],check:{required:['4\t7\t7']}}
   return JSON.stringify({action:'consider_inner_life',next:retry&&prompts.length===1?'think':'rest',
     practice:{kind:'study',id,use:{tool:'workbench.process',input}}})
 }})
 await r.planner.tick({force:true})
 const row=book.inspect(scope).study.projects[0],steps=trace.list().runs[0].steps
 assert.equal(prompts.length,retry?2:1)
 assert.deepEqual(r.calls,[])
 assert.equal(row.number,retry?2:1)
 assert.equal(row.artifact.body,retry?'4\t7\t7':'4\t7')
 assert.ok(steps.some(s=>s.kind==='study-processing'&&s.code==='invalid-compute'))
 assert.doesNotMatch(JSON.stringify(steps)+prompts.join(''),/不可回显的寄存器/)
 if(retry){
   assert.match(prompts[1],/上次程序没有执行/)
   assert.notEqual(refs[0],refs[1])
   assert.ok(steps.some(s=>s.code==='compute-saved'))
 }
}))

test('匿名画面经生活意愿自选双题并用原程序创作，重启后可回忆',()=>temp(async dir=>{
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},()=>true).ok)
 const {id}=book.offerStudyStart(scope).interest({title:'青禾线条',goal:'试画青禾的发带',learningTrack:'skill'},live)
 const plot={lines:2,points:8,a:96,b:30,code:[['mul','t','a'],['mul','i','b'],['add','v1','v2']],xy:['t','v3']}
 assert.ok((await book.offer(scope).study({kind:'study',id,plot,note:'先画两条线',method:'用参数控制弧度和间隔',next:'换种间距'},live)).ok)
 const {id:role}=book.manage(scope,{revision:book.inspect(scope).revision,op:'suggest',title:'发饰笔记',
   goal:'试画轮廓',reference:{label:'青禾',features:'蓝发少女，鱼形发卡'}},live)
 const visual=structuredClone(validVisual)
 visual.perceptionHandoff.video.modelDescription=visual.visual.description='蓝发少女举起雨伞'
 const seen=[],trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{native:true,thoughtSupport:true,visual,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),
   getSceneCognition:({scope:s,scenes,isCurrent})=>book.sceneRecall(s,scenes,isCurrent),
   getStudyStart:(s,o)=>book.offerStudyStart(s,{...o,platform:true}),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async p=>{
     if(!p.includes('【由认知想起的课题】'))return '{}'
     const cards=JSON.parse(p.split('【由认知想起的课题】')[1].split('\n')[1])
     seen.push(cards.map(c=>c.title))
     return JSON.stringify({next:'study',study_pick:cards.map(c=>c.ref).reverse()})
   }
 },onContinuationPrompt:p=>{
   if(!p.includes('plotMethod'))return
   const [target,source]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
   return {action:'consider_inner_life',next:'rest',practice:{kind:'study',id:target.id,note:'改了两线间距',next:'再比较',method:'沿用线条方法',
    plot:{from:source.id,entry:source.plotMethod.entry,a:120,b:25}}}
 }})
 await r.planner.tick({force:true})
 assert.deepEqual(seen[0],['青禾线条','发饰笔记'])
 const steps=trace.list().runs[0].thoughtFlow.events.filter(x=>['related-offered','related-picked','plot-adapted'].includes(x.code))
 assert.deepEqual(steps.map(x=>x.code),['related-offered','related-picked','plot-adapted'])
 assert.doesNotMatch(JSON.stringify(steps),/青禾|发饰笔记|xy|plotMethod/)
 const reopened=createLifeSkillLearning({stateDir:dir,now:()=>T})
 const result=reopened.inspect(scope).study.projects.find(p=>p.id===role)
 assert.deepEqual(result.artifact?.lines[1].at(-1),[255,145])
 assert.match(reopened.skillRecall(scope,'青禾',live,{owner:true}).map(c=>c.summary).join(' '),/发饰笔记/)
 assert.doesNotMatch(JSON.stringify(visual),/青禾/)
}))

test('长语境只交付题名索引，展开后跨题实作并独立确认外置成图',t=>temp(async dir=>{
 const {createArtSpace,auditArtSpace}=await import('../lib/study-art-space.mjs')
 const parent=mkdtempSync(join(tmpdir(),'life-output-')),old=process.env.DAFEIYU_ART_SPACE
 t.after(()=>{
   if(old===undefined)delete process.env.DAFEIYU_ART_SPACE
   else process.env.DAFEIYU_ART_SPACE=old
   rmSync(parent,{recursive:true,force:true})
 })
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},()=>true).ok)
 const {id}=book.offerStudyStart(scope).interest({title:'青禾线条',goal:'试画青禾的发带',learningTrack:'skill'},live)
 const plot={lines:2,points:8,a:96,b:30,code:[['mul','t','a'],['mul','i','b'],['add','v1','v2']],xy:['t','v3']}
 assert.ok((await book.offer(scope).study({kind:'study',id,plot,note:'先画两条线',method:'用参数控制弧度和间隔',next:'换种间距'},live)).ok)
 const {id:role}=book.manage(scope,{revision:book.inspect(scope).revision,op:'suggest',title:'发饰笔记',
   goal:'试画轮廓',reference:{label:'青禾',features:'蓝发少女，鱼形发卡'}},live)
 const path=process.env.DAFEIYU_ART_SPACE=createArtSpace(dir,scope,parent)
 const visual=structuredClone(validVisual)
 visual.perceptionHandoff.video.modelDescription=visual.visual.description='蓝发少女举起雨伞'+'雨水在伞面滑落。'.repeat(24)
 const seen=[],trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{native:true,thoughtSupport:true,visual,seedThoughts:["想看看光线变化下水面的颜色，试着记住早晨、傍晚和阴天的水面差别，下次从不同方向对照风吹过的地方","想记住起风时树叶的样子，尤其是叶子翻过来的时候，树梢也会顺着风摇摆，像一种舞蹈，等风停下来以后再看看颜色和形状是怎样变化的。"],searchMemory:{
   getLifeState:()=>({energy:85,curiosity:80,sociality:60,updatedAt:new Date(T-10000).toISOString(),layers:{status:"current",longTermMood:1,shortTermValence:3,feelings:["curious","warm","calm","tired","sad","irritated"].map(mood=>({mood,intensity:1}))}}),
   getLifeVoice:()=> '声'.repeat(1900),
   beginDecisionTrace:o=>trace.begin(o),
   getSceneCognition:({scope:s,scenes,isCurrent})=>book.sceneRecall(s,scenes,isCurrent),
   getStudyStart:(s,o)=>book.offerStudyStart(s,{...o,platform:true}),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async p=>{
     if(!p.includes('可能相关，身份待核。旧题'))return '{}'
     assert.ok(p.length>6000)
     const cards=JSON.parse(p.split('可能相关，身份待核。旧题')[1].split('\n')[1])
     seen.push(cards.map(c=>c[1]))
     return JSON.stringify({next:'study',study_pick:cards.map(c=>c[0]).reverse()})
   }
 },onContinuationPrompt:p=>{
   if(!p.includes('plotMethod'))return
   const [target,source]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
   return {action:'consider_inner_life',next:'rest',practice:{kind:'study',id:target.id,note:'改了两线间距',next:'再比较',method:'沿用线条方法',
    plot:{from:source.id,entry:source.plotMethod.entry,a:120,b:25}}}
 }})
 await r.planner.tick({force:true})
 assert.deepEqual(seen[0],['青禾线条','发饰笔记'])
 const steps=trace.list().runs[0].thoughtFlow.events.filter(x=>['compact','related-offered','related-picked','plot-adapted','art-saved'].includes(x.code))
 assert.ok(steps.slice(0,-5).every(x=>x.code==="compact"))
 assert.deepEqual(steps.slice(-5).map(x=>x.code),['compact','related-offered','related-picked','plot-adapted','art-saved'])
 assert.doesNotMatch(JSON.stringify(steps),/青禾|发饰笔记|xy|plotMethod/)
 const reopened=createLifeSkillLearning({stateDir:dir,now:()=>T})
 const result=reopened.inspect(scope).study.projects.find(p=>p.id===role)
 assert.deepEqual(result.artifact?.lines[1].at(-1),[255,145])
 assert.match(reopened.skillRecall(scope,'青禾',live,{owner:true}).map(c=>c.summary).join(' '),/发饰笔记/)
 assert.equal(auditArtSpace(dir,scope,path).count,1)
}))

test('自主 Python 项目跨日修复并保留方法，真实独处只记录回执类别',
 {skip:process.platform!=='linux'||process.getuid()===0?'requires unprivileged Linux with libseccomp':false},t=>temp(async dir=>{
 const {createWorkspace,auditWorkspace}=await import('../lib/study-workspace.mjs')
 const base=mkdtempSync(join(tmpdir(),'life-program-'))
 t.after(()=>rmSync(base,{recursive:true,force:true}))
 const path=createWorkspace(dir,scope,base)
 for(const [key,value] of Object.entries({DAFEIYU_PROGRAM_SCOPE:scope,DAFEIYU_PROGRAM_RUNNER:'linux',DAFEIYU_WORKSPACE:path})){
   const old=process.env[key]
   t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old})
   process.env[key]=value
 }
 let day=0
 const now=()=>T+day*86400000,open=()=>createLifeSkillLearning({stateDir:dir,now})
 assert.ok(open().manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},()=>true).ok)
 const {id}=open().offerStudyStart(scope).interest({title:'三角数',goal:'算前四项的和',learningTrack:'skill'},()=>true)
 const events=[],inputs=[]
 for(;day<3;day++){
   const book=open(),trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now})
   const r=rig(dir,{now,native:true,thoughtSupport:true,searchMemory:{
     beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
     getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
     invokeMotivation:async p=>{
       const [card]=JSON.parse(p.split('【私下可自由翻看的旧题】')[1].split('\n')[1])
       return JSON.stringify({next:'study',study_pick:[card.ref]})
     }
   },hostReply:p=>{
     const [item]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
     inputs.push(item)
     const step=day===2?{rethink:{base:item.number,basis:'program',run:item.project.program.entry,skill:'keep',text:'从一累加到末项',why:'结果与算例一致'}}:
       {use:{tool:'python.run',input:{base:item.number,code:day?'print(sum(range(1,5)))':'print(1/0)',expected:'10'}}}
     return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',id,...step}})
   }})
   await r.planner.tick({force:true})
   assert.deepEqual(r.calls,[])
   const steps=trace.list().runs[0].steps
   assert.doesNotMatch(JSON.stringify(steps),/三角数|print\(|main\.py|ZeroDivisionError|末项/)
   events.push(...steps.filter(s=>s.kind==='study-composition').map(s=>s.code))
 }
 assert.equal(inputs[1].project.program.hint,'ZeroDivisionError:1')
 assert.equal(inputs[2].project.program.output,'10')
 assert.equal(open().inspect(scope).study.projects[0].pythonSkill.run,3)
 assert.equal(auditWorkspace(dir,scope,path).count,3)
 assert.deepEqual(events,['python-error','workspace-saved','python-matched','workspace-saved','python-kept','workspace-saved'])
}))


test('DSH 原生工作 Session 自主跨日读写与认知复盘，Planner 仅记录类别',t=>temp(async dir=>{
 const {createNativeWorkspace}=await import('../lib/study-native-workspace.mjs')
 const {createNativeStudyHost}=await import('../lib/study-native-host.mjs')
 const {hostDouble}=await import('./helpers/native-study-host-fixture.mjs')
 const base=mkdtempSync(join(tmpdir(),'life-native-planner-'))
 const {root,sessionId}=createNativeWorkspace(dir,scope,base)
 const {ctx,state}=hostDouble(root)
 let host=createNativeStudyHost({stateDir:dir,ctx,mainAgent:()=>state.main})
 t.after(async()=>{await host.close();rmSync(base,{recursive:true,force:true})})
 for(const [key,value] of Object.entries({DAFEIYU_PROGRAM_SCOPE:scope,DAFEIYU_DSH_WORKSPACE:root,DAFEIYU_DSH_SHELL:''})){
   const old=process.env[key];t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old});process.env[key]=value
 }
 let day=0
 const now=()=>T+day*86400000,open=()=>createLifeSkillLearning({stateDir:dir,nativeHost:host,now,nativeRuns:()=>createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now}).list({limit:60}).runs})
 assert.ok(open().manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},()=>true).ok)
 const {id}=open().offerStudyStart(scope).interest({title:'序列程序',goal:'检查样例累加',learningTrack:'skill'},()=>true)
 const events=[],inputs=[],outcomes=[]
 for(;day<7;day++){
   if(day===2){await host.close();host=createNativeStudyHost({stateDir:dir,ctx,mainAgent:()=>state.main})}
   const book=open(),trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now})
   const r=rig(dir,{now,native:true,thoughtSupport:true,searchMemory:{
     beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
     getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
     invokeMotivation:async p=>{
       const [card]=JSON.parse(p.split('【私下可自由翻看的旧题】')[1].split('\n')[1])
       return JSON.stringify({next:'study',study_pick:[card.ref]})
     }
   },hostReply:p=>{
     const [item]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
     inputs.push(item)
     const step=day===5?{use:{tool:'dsh.edit',input:{base:item.number,args:{file_path:'sum.py',old_string:'1,5',new_string:'1,6'}}}}:
       day===6?{use:{tool:'dsh.read',input:{base:item.number,args:{file_path:'sum.py'},retry:item.nativeWorkspace.practice.entry}}}:
       day===4?{rethink:{base:item.number,basis:'native',run:item.nativeWorkspace.last.entry,text:'读回只证明文件存储',why:'还没有执行样例',method:'核对上下界',next:'换一个上界'}}:
       {use:{tool:day===0||day===2?'dsh.open':day===1?'dsh.write':'dsh.read',input:{base:item.number,...(day===1?{args:{file_path:'sum.py',content:'print(sum(range(1,5)))'}}:day===3?{args:{file_path:'sum.py'},check:{required:['1,6']}}:{})}}}
     return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',id,...step}})
   }})
   await r.planner.tick({force:true})
   assert.deepEqual(r.calls,[])
   const steps=trace.list().runs[0].steps
   const tools=steps.filter(s=>s.kind==='study-tool'||s.kind==='study-request').map(s=>s.kind+':'+s.code)
   const tool=['open','write','open','read',null,'edit','read'][day]
   assert.deepEqual(tools,tool?['study-request:'+tool,'study-tool:'+tool]:[])
   if(tool){
     const [req,ack]=steps.filter(s=>s.kind==='study-tool'||s.kind==='study-request')
     assert.match(req.operationRef,/^[0-9a-f]{32}$/)
     assert.equal(ack.operationRef,req.operationRef)
     assert.equal(ack.studyRef,open().inspect(scope).study.projects.find(p=>p.id===id).studyRef)
     assert.equal(req.studyRef,ack.studyRef)
     assert.equal(ack.studyBase,inputs[day].number)
   }
   assert.doesNotMatch(JSON.stringify(steps),/序列程序|print\(|sum\.py|读回只证明/)
   const coverage=steps.filter(s=>s.kind==='study-coverage').map(s=>s.code)
   assert.ok(coverage.includes('native-offered'),JSON.stringify(coverage))
   assert.ok(coverage.includes(day===0||day===2?'native-pending':'native-files'))
   outcomes.push(...steps.filter(s=>s.kind==='study-outcome'&&s.code.startsWith('file-')).map(s=>s.code))
   events.push(...steps.filter(s=>s.kind==='study-composition').map(s=>s.code))
 }
 assert.equal(inputs[4].nativeWorkspace.last.output,'print(sum(range(1,5)))')
 assert.equal(inputs[5].insight.basis,'native')
 assert.equal(inputs[5].nativeWorkspace.practice.review.next,'换一个上界')
 assert.equal(inputs[6].insight,undefined)
 assert.equal(open().inspect(scope).study.projects[0].nativePractice.result.passed,true)
 const revision=open().inspect(scope).revision
 assert.ok(open().offerStudyStart(scope).domains.includes('专属工作区文件练习'))
 const snapshot=await open().workspace(scope,{action:'status',revision},()=>true)
 const check=await open().workspace(scope,{action:'diagnostic',token:snapshot.workspace.token,revision,learning:true},()=>true)
 assert.equal(check.diagnostic.recent.offered,7,JSON.stringify(check.diagnostic.recent))
 assert.equal(check.diagnostic.recent.ready,5)
 assert.equal(check.diagnostic.recent.selected,6)
 assert.equal(check.diagnostic.recent.received,4)
 assert.equal(check.diagnostic.recent.checks,2)
 assert.doesNotMatch(JSON.stringify(check.diagnostic),/序列程序|print\(|sum\.py|换一个上界/)
 assert.equal(check.diagnostic.activity.checked,1)
 assert.equal(check.diagnostic.activity.rechecked,1)
 assert.equal(check.diagnostic.activity.withFile,1)
 assert.equal(check.diagnostic.activity.withReceipt,1)
 assert.equal(open().inspect(scope).revision,revision)
 assert.deepEqual(outcomes,['file-retry','file-passed','file-rechecked'])
 assert.equal(state.stats.resumed,1)
 assert.ok(state.live.has(sessionId))
 assert.equal(readFileSync(join(root,'sum.py'),'utf8'),'print(sum(range(1,6)))')
 assert.deepEqual(events,['native-ready','native-received','native-ready','native-received','native-received','native-received'])
}))

test('DSH 原生工作 选目录重启后首次自选练习直接写入，次日自动接续读回',t=>temp(async dir=>{
 const {createNativeStudyHost}=await import('../lib/study-native-host.mjs')
 const {hostDouble}=await import('./helpers/native-study-host-fixture.mjs')
 const {runInNewContext}=await import('node:vm')
 const base=mkdtempSync(join(tmpdir(),'managed-planner-')),live=()=>true
 const {ctx,state}=hostDouble(base)
 const connect=()=>createNativeStudyHost({stateDir:dir,ctx,mainAgent:()=>state.main})
 let host=connect(),day=0
 const now=()=>T+day*86400000
 const open=()=>createLifeSkillLearning({stateDir:dir,nativeHost:host,now})
 t.after(async()=>{await host.close();rmSync(base,{recursive:true,force:true})})
 for(const key of ['DAFEIYU_PROGRAM_SCOPE','DAFEIYU_DSH_WORKSPACE','DAFEIYU_DSH_WORKSPACE_PARENT','DAFEIYU_DSH_SHELL']){
   const old=process.env[key];t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old});delete process.env[key]
 }
 const setup=open(),call=(action,args={})=>setup.workspace(scope,{revision:0,action,...args},live)
 const pick={parent:base,path:'',token:(await call('status')).workspace.token}
 const {folder}=await call('browse',pick),approve={setup:true,previewOnly:false}
 const {workspace}=await call('initialize',{...pick,...approve,proof:folder.proof})
 state.cwd=workspace.root
 assert.equal((await call('start',{...approve,mode:'isolated',token:workspace.token})).status,'activated')
 const {id}=setup.offerStudyStart(scope).interest({title:'试写短文',goal:'核对自己的短文',learningTrack:'skill'},live)
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8'),begin=src.indexOf('    getPlatformPractice:async')
 const block=src.slice(begin,src.indexOf('    automaticSession,',begin))
 for(;day<3;day++){
   await host.close();host=connect()
   const book=open(),trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now})
   const api=runInNewContext('({'+block+'})',{platformSkillLearningScope:()=>scope,trustedLifeAccountTag:()=>scope,
     platformPracticeActive:live,platformSkillLearningRevision:()=>1,automaticSession:{current:live},localSkillLearning:book,
     modelInvocationJournal:{privateUsageHint:()=>''},getSessionIntegration:()=>({revision:1}),isLocalLifeScope:live})
   const r=rig(dir,{now,native:true,thoughtSupport:true,searchMemory:{
     beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
     getPlatformPractice:api.getPlatformPractice,invokeMotivation:async()=>JSON.stringify({next:'study'})
   },hostReply:p=>{
     const [item]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
     assert.ok(item.capabilities.ready.includes('dsh.shell'))
     const use=day===2?{tool:'dsh.shell',input:{base:item.number,args:{command:'cat draft.txt | wc -l',files:['draft.txt']}}}:{tool:day?'dsh.read':'dsh.write',input:{base:item.number,args:{file_path:'draft.txt',...(!day?{content:'湖面映着晚霞'}:{})}}}
     return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',id,use}})
   }})
   await r.planner.tick({force:true})
   const steps=trace.list().runs[0].steps,codes=steps.map(s=>s.code)
   for(const code of ['native-connect','native-files','native-isolated','native-received'])assert.ok(codes.includes(code),code+JSON.stringify(codes))
   if(day===2)assert.equal(book.inspect(scope).study.projects[0].nativeWork.tool,'shell')
   assert.doesNotMatch(JSON.stringify(steps),/湖面映着晚霞|draft\.txt|试写短文|wc -l/)
   assert.deepEqual(r.calls,[])
 }
}))

test('Life 自主续研从分镜核对到隔离程序产物与复验，跨日重开不泄露特征',t=>temp(async dir=>{
 const {createNativeStudyHost}=await import('../lib/study-native-host.mjs')
 const {hostDouble}=await import('./helpers/native-study-host-fixture.mjs')
 const {runInNewContext}=await import('node:vm')
 const base=mkdtempSync(join(tmpdir(),'managed-planner-')),live=()=>true
 const {ctx,state}=hostDouble(base)
 const connect=()=>createNativeStudyHost({stateDir:dir,ctx,mainAgent:()=>state.main})
 let host=connect(),day=0
 const now=()=>T+day*86400000
 const open=()=>createLifeSkillLearning({stateDir:dir,nativeHost:host,now,vision:async()=>({features:'蓝边和圆顶',doubt:'侧面未知',verdict:'similar',cell:1})})
 t.after(async()=>{await host.close();rmSync(base,{recursive:true,force:true})})
 for(const key of ['DAFEIYU_PROGRAM_SCOPE','DAFEIYU_DSH_WORKSPACE','DAFEIYU_DSH_WORKSPACE_PARENT','DAFEIYU_DSH_SHELL']){
   const old=process.env[key];t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old});delete process.env[key]
 }
 const setup=open(),call=(action,args={})=>setup.workspace(scope,{revision:0,action,...args},live)
 const pick={parent:base,path:'',token:(await call('status')).workspace.token}
 const {folder}=await call('browse',pick),approve={setup:true,previewOnly:false}
 const {workspace}=await call('initialize',{...pick,...approve,proof:folder.proof})
 state.cwd=workspace.root
 assert.equal((await call('start',{...approve,mode:'isolated',token:workspace.token})).status,'activated')

 const {mkdirSync}=await import('node:fs')
 const {addLifeVideoGallery}=await import('../lib/life-video-gallery.mjs')
 const capture='9'.repeat(32),file='storyboard-01.jpg',folderPath=join(dir,'vision-perception-captures',capture)
 mkdirSync(folderPath,{recursive:true})
 writeFileSync(join(folderPath,file),Buffer.from([255,216,5,255,217]))
 assert.ok(addLifeVideoGallery(dir,{account:scope,bvid:BV,verified:true,at:T,analysis:'公开观察样本',
   captures:[{id:capture,kind:'storyboard',images:[{file,times:[1],gridCols:1,gridRows:1}]}]}).ok)
 const manage=x=>setup.manage(scope,{revision:setup.inspect(scope).revision,...x},live)
 for(const key of ['bili','archive','visualRecognition'])assert.ok(manage({op:'studyPermission',key,enabled:true}).ok)
 const {id}=setup.offerStudyStart(scope).interest({title:'观察画面',goal:'辨别形态',learningTrack:'research'},live)
 const inspect=()=>setup.inspect(scope).study.projects[0]
 const events=[]
 for(;day<4;day++){
   if(day===2){
     assert.ok(manage({op:'confirmCard',id}).ok)
     await host.close();host=connect()
   }
   const book=open(),trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now})
   const r=rig(dir,{now,native:true,thoughtSupport:true,searchMemory:{
     beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
     getPlatformPractice:async(s,o)=>{
       await book.prepareStudyWorkspace(s,o.isCurrent)
       return book.offer(s,{...o,platform:true,account:scope})
     },
     invokeMotivation:async p=>{
       assert.doesNotMatch(p,/蓝边和圆顶|cognition.json|result.txt/)
       return JSON.stringify({next:'study'})
     }
   },hostReply:p=>{
     const [item]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
     assert.equal(item.id,id)
     const base=item.number
     const input=day===0?{collect:1}:day===1?{observe:{frame:1,label:'小瓷瓶'}}:day===2?
       {use:{tool:'dsh.shell',input:{base,cognition:item.nativeWorkspace.cognition[0].ref,
         args:{command:"jq -r '.features' cognition.json > result.txt",save:'result.txt'}}}}:
       {use:{tool:'dsh.read',input:{base,args:{file_path:'result.txt'},check:{required:['圆顶']}}}}
     return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',id,...input}})
   }})
   const before=inspect().number
   await r.planner.tick({force:true})
   const steps=trace.list().runs[0].steps
   assert.equal(inspect().number,before+1,JSON.stringify({day,codes:steps.map(s=>s.code)}))
   assert.deepEqual(r.calls,[])
   assert.doesNotMatch(JSON.stringify(steps),/小瓷瓶|蓝边和圆顶|result.txt|cognition.json/)
   events.push(...steps.map(s=>s.code))
 }
 assert.ok(inspect().nativePractice.result.passed)
 assert.equal(readFileSync(join(workspace.root,'result.txt'),'utf8').trim(),'蓝边和圆顶')
 assert.ok(!existsSync(join(workspace.root,'cognition.json')))
 for(const code of ['researchShown','collect-received','observe-received','cognition-input','input-used','file-passed'])
   assert.ok(events.includes(code),code)
}))

test('自主整理选择仅展开自选题，提交后有分类回执，不展示命令和私人理由',()=>temp(async dir=>{
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
 const {id}=book.offerStudyStart(scope).interest({title:'练习渐变曲线',goal:'试用不同的采样距离'},live)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 let shown=false
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async p=>{shown=p.includes('next:"organize"');return JSON.stringify({current_thought:'整理一下旧题',next:'organize'})}
 },hostReply:p=>{
   assert.match(p,/只整理你自选的旧题/)
   assert.doesNotMatch(p,/dsh\.open|nativeWorkspace/)
   return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',organize:[{id,track:'skill',why:'反复观察渐变误差'}]}})
 }})
 await r.planner.tick()
 assert.ok(shown)
 const steps=trace.list().runs[0].thoughtFlow.events
 assert.ok(steps.some(x=>x.kind==='study-coverage'&&x.code==='organized'&&x.provided===1))
 assert.equal(book.inspect(scope).study.projects[0].learningTrack,'skill')
 assert.doesNotMatch(JSON.stringify(steps),/渐变|采样距离/)
}))


test('普通生活已选旧研究可同次分类与练习，入账引用在私密轨迹准确读取',()=>temp(async dir=>{
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
 const first=await book.offer(scope).study({kind:'study',title:'水汽凝结的条件',goal:'理解影响液滴形成的因素',note:'先列出理论因素',next:'对照不同条件'},live)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async()=>JSON.stringify({current_thought:'想继续刚才的问题',next:'study'})
 },hostReply:p=>{
   assert.match(p,/classificationWhy/)
   return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',id:first.id,
     learningTrack:'research',classificationWhy:'目标是解释条件',method:'核对对照条件是否成对',check:{required:['相同湿度','有无凝结核']},work:{name:'观测对照表',body:'相同湿度下比较有无凝结核的差异'},note:'对照理论适用范围',review:'仍需实际观测',next:'查证独立资料'}})
 }})
 await r.planner.tick()
 const data=book.inspect(scope),row=data.study.projects[0]
 assert.equal(row.learningTrack,'research');assert.equal(row.progress.attempts,2)
 const steps=trace.list().runs[0].thoughtFlow.events
 const receipt=steps.find(x=>x.kind==='study-entry'&&x.code==='learn')
 assert.equal(receipt.studyRef,row.studyRef);assert.equal(receipt.studyEntry,2)
 assert.ok(steps.some(x=>x.kind==='study-selection'&&x.code==='classification-saved'))
 const detail=book.studyFlowEntry(scope,{ref:receipt.studyRef,entry:receipt.studyEntry,revision:data.revision},live)
 assert.equal(detail.step.note,'对照理论适用范围');assert.equal(detail.organized.why,'目标是解释条件')
 assert.doesNotMatch(JSON.stringify(steps),/水汽凝结|对照理论适用范围|目标是解释条件/)
}))

for(const mode of ['answer','missing','unclassified','research','direct-note'])test('研究先判断已知答案和验证缺口，生活想法独立结算 '+mode,()=>temp(async dir=>{
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const inquiry={gap:'哪条路线实测更快',test:'对照同一时段两次记录'}
 const thought='我知道平均速度的算法，但两条路线的通行时间还不清楚'
 const question={title:'比较两条路线',goal:'比较步行时间',learningTrack:'research'}
 let turns=0
 const r=rig(dir,{native:true,seedThoughts:['想想路线的差别'],thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
   getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
   invokeMotivation:async p=>{
     turns++;assert.match(p,/inquiry/);assert.match(p,/无需立题/)
     const current_thought=thought
     if(mode==='answer')return JSON.stringify({next:'rest',current_thought})
     if(mode==='direct-note')return JSON.stringify({next:'rest',current_thought,study_start:{...question,inquiry,from:priorConcern(p),note:'重复计算',next:'再算一次'}})
     return JSON.stringify({next:mode==='research'?'rest':'study',current_thought,study_interest:{...question,from:priorConcern(p),
       ...(mode==='research'?{inquiry}:{}),...(mode==='unclassified'?{learningTrack:undefined}:{})}})
   }
 },hostReply:()=>assert.fail('不为缺少研究依据的提案追加独处')})
 await r.planner.tick()
 assert.equal(turns,1);assert.equal(r.modelCalls,0)
 const projects=book.inspect(scope).study.projects
 assert.equal(projects.length,mode==='research'?1:0)
 if(projects.length)assert.deepEqual(projects[0].inquiry,inquiry)
 const steps=trace.list().runs[0].steps
 assert.ok(steps.some(e=>e.kind==='instant-thought'&&e.code==='accepted'))
 if(['missing','direct-note','unclassified'].includes(mode))assert.ok(steps.some(e=>e.kind==='study-direction'&&e.code===({'direct-note':'evidence-needed',missing:'inquiry-needed',unclassified:'track-needed'})[mode]))
 assert.doesNotMatch(JSON.stringify(steps),/比较两条路线|实测更快|重复计算/)
}))

for(const mode of ['accept','decline','ignore','stale'])test('无相关念头也可在真实规划器选择待定技能 '+mode,()=>temp(async dir=>{
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now:()=>T})
 const book=createLifeSkillLearning({stateDir:dir,now:()=>T}),live=()=>true
 const read=()=>book.inspect(scope)
 const grant=enabled=>book.manage(scope,{op:'studyPermission',key:'inbox',enabled,revision:read().revision},live)
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
 const {id}=book.fromSession(scope,{title:'画山的轮廓',goal:'把握远近层次',learningTrack:'skill'},'试试山景',live)
 assert.ok(id)
 let views=0
 const r=rig(dir,{native:true,thoughtSupport:true,searchMemory:{
   beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
   getPlatformPractice:(s,o)=>{
     if(mode==='stale')assert.ok(grant(false).ok)
     return book.offer(s,{...o,platform:true})
   },
   invokeMotivation:async p=>{
     const [card]=JSON.parse(p.split('【私下可自由翻看的旧题】')[1].split('\n')[1])
     assert.equal(card.decision,'pending')
     assert.equal(card.goal,undefined)
     return JSON.stringify(mode==='ignore'?{next:'rest'}:{next:'study',study_pick:[card.ref]})
   }
 },hostReply:p=>{
   views++
   assert.match(p,/把握远近层次/)
   return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',id,
     decision:{choice:mode,why:'自己的选择'},...(mode==='accept'?{firstAttempt:{note:'画一条山线',next:'改变角度',sketch:[[[0,0],[8,9]]]}}:{})}})
 }})
 await r.planner.tick()
 const row=read().study.projects[0],events=trace.list().runs[0].thoughtFlow.events
 assert.equal(views,['accept','decline'].includes(mode)?1:0)
 assert.equal(row.decision.choice,views?mode:'pending')
 assert.equal(Boolean(row.step),mode==='accept')
 assert.ok(events.some(e=>e.kind==='study-coverage'&&e.code==='menuPending'))
 assert.equal(events.some(e=>e.code==='picked-skill'),mode!=='ignore')
 assert.equal(events.some(e=>e.code==='skillShown'),views>0)
 assert.doesNotMatch(JSON.stringify(events),/画山的轮廓|把握远近层次|自己的选择/)
}))

test('在线 Life 自主改验证计划、测量、识别重复、带着真实理解放下，跨重启不补作',()=>temp(async dir=>{
 let day=0
 const live=()=>true,now=()=>T+day*86400000
 const open=()=>createLifeSkillLearning({stateDir:dir,now})
 assert.ok(open().manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
 const inquiry={gap:'示例片段的节奏差异尚不明确',test:'把两个片段按实际时序分别测量'}
 const {id}=open().offerStudyStart(scope).interest({title:'片段节奏差异',goal:'核对观察差异',learningTrack:'research',inquiry},live)
 const schedule=[
   item=>({inquiry:{base:item.number,gap:inquiry.gap,test:'先比较两段的实际总时长'}}),
   item=>({note:'测量甲乙两段',method:'分段计时',review:'第二段较短，仍需原样本支持',next:'对照另一组',cues:[{text:'甲',ms:800},{text:'乙',ms:500}]}),
   item=>({note:'重写曾经测量的两段',method:'分段计时',review:'只换了阈值',next:'继续',cues:[{text:'甲',ms:800},{text:'乙',ms:500}],limits:{maxMs:1800}}),
   item=>({rethink:{base:item.number,basis:'attempt',text:'已核对示例时序，不外推其他片段',why:'没有新的独立样本'},shelve:true})
 ]
 const expected=[2,3,3,4],events=[]
 for(;day<schedule.length;day++){
   const book=open(),trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope,now})
   const r=rig(dir,{now,native:true,thoughtSupport:true,searchMemory:{
     beginDecisionTrace:o=>trace.begin(o),getStudyStart:(s,o)=>book.offerStudyStart(s,o),
     getPlatformPractice:(s,o)=>book.offer(s,{...o,platform:true}),
     invokeMotivation:async p=>{
       const [card]=JSON.parse(p.split('【私下可自由翻看的旧题】')[1].split('\n')[1])
       return JSON.stringify({next:'study',study_pick:[card.ref]})
     }
   },hostReply:p=>{
     const [item]=JSON.parse(p.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
     return JSON.stringify({action:'consider_inner_life',next:'rest',practice:{kind:'study',id,...schedule[day](item)}})
   }})
   await r.planner.tick({force:true})
   assert.deepEqual(r.calls,[])
   const steps=trace.list().runs[0].steps
   assert.doesNotMatch(JSON.stringify(steps),/片段节奏差异|独立样本|测量甲乙/)
   events.push(...steps.filter(s=>s.kind==='study-entry'||s.kind==='study-direction'&&s.code==='evidence-needed').map(s=>s.code))
   assert.equal(book.inspect(scope).study.projects[0].number,expected[day])
 }
 assert.deepEqual(events,['prepare','learn','evidence-needed','shelve'])
 const row=open().inspect(scope).study.projects[0]
 assert.equal(row.status,'shelved')
 assert.equal(row.progress.attempts,1)
 assert.equal(row.insight.basis,'attempt')
 assert.equal(open().offerStudyStart(scope,{context:{explore:true}}).window,undefined)
}))
