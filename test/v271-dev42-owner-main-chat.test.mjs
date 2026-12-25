import test from 'node:test'
import {createHash} from 'node:crypto'
import {ownerExplorationCandidate,ownerExplorationInboxCurrent,deliverOwnerExploration,sharedContactExperience} from '../lib/life-experience-continuity.mjs'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
import {plannerActionMenu,validateOfferedLifeAction,createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {ownerContactLocalDay} from '../lib/owner-contact-policy.mjs'
import {createLifeFriendInitiatives} from '../lib/life-friend-initiatives.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeAgentEvents,publicVisualExperienceCueSource} from "../lib/life-agent-events.mjs"
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {preparePrivateLifeEvent} from '../lib/life-private-policy.mjs'
import {createEmotionalState} from '../lib/emotional-state.mjs'

const scope='1234567890abcdef',id='abcdef012345abcdef012345'
const key=scope+':'+id
const at=new Date('2026-11-09T12:00:00').getTime()
const config=()=>({masterEnabled:true,lifeAgentMode:'active',mainSessionBridgeEnabled:false,
  ownerSpontaneousChatEnabled:true,mainSessionId:'main'})
function harness({cfg=config(),clock=at,fail=false}={}){
  const dir=mkdtempSync(join(tmpdir(),'owner-chat-')),calls=[]
  let t=clock
  const agent={id:'main',followup:async m=>{calls.push(m);if(fail)throw Error('transport timeout: secret 123')}}
  const agents={get:(id)=>id==='main'?agent:null,list:()=>[agent]}
  const make=()=>createMainSessionBridge({dataDir:dir,agents,getConfig:()=>cfg,now:()=>t,
    getWatched:()=>[],getComments:()=>({rows:[]}),logger:{warn(){}}})
  return {dir,calls,make,setTime:value=>{t=value},cleanup:()=>rmSync(dir,{recursive:true,force:true})}
}
test('Life makes owner contact a selectable but nonmandatory action with exact verified source',()=>{
  const events=[{id,kind:'experience-ready'},{id:'b'.repeat(24),kind:'dm-received'}]
  const menu=plannerActionMenu({lifeEvents:events,ownerChatAvailable:true})
  assert.deepEqual(menu.find(x=>x.action==='talk_to_owner').ids,[id,'owner-idle'])
  assert.equal(validateOfferedLifeAction({action:'talk_to_owner',id},menu),true)
  assert.equal(validateOfferedLifeAction({action:'talk_to_owner',id:'owner-idle'},menu),true)
  assert.equal(validateOfferedLifeAction({action:'talk_to_owner',id:'c'.repeat(24)},menu),false)
  assert.equal(plannerActionMenu({lifeEvents:events,ownerChatAvailable:false}).some(x=>x.action==='talk_to_owner'),false)
  assert.deepEqual(plannerActionMenu({ownerChatAvailable:true,ownerIdleAvailable:false,ownerSilenceAvailable:true}).find(x=>x.action==='talk_to_owner').ids,['owner-silence'])
})
test('opt-in, quiet time and exact online main session gate proactive messages',async()=>{
  const h=harness();try{
    const bridge=h.make()
    assert.equal(bridge.ownerChatReadiness({sourceKey:key}).eligible,true)
    assert.equal((await bridge.initiateOwnerChat({sourceKey:key,eventKind:'video-round-ended',reason:'test'})).ok,false)
    assert.equal(h.calls.length,0)
    const result=await bridge.initiateOwnerChat({sourceKey:key,eventKind:'experience-ready',reason:'想到一件事'})
    assert.equal(result.ok,true);assert.equal(result.queued,true);assert.equal(result.delivered,false)
    assert.equal(h.calls.length,1)
    assert.equal(h.calls[0].source.kind,'dafeiyu-life-owner-chat')
    assert.match(h.calls[0].content[0].text,/可以自然地分享自己的想法/)
    assert.equal((await h.make().initiateOwnerChat({sourceKey:key,eventKind:'experience-ready'})).reason,'source-used')
    assert.equal(h.calls.length,1)
    const state=JSON.parse(readFileSync(join(h.dir,'main-session-memory.json'),'utf8'))
    assert.equal(state.ownerChatAttempts.length,1);assert.equal(state.ownerChatAttempts[0].status,'queued');assert.match(state.ownerChatAttempts[0].notificationId,/^[a-f0-9-]{36}$/)
  }finally{h.cleanup()}
})
test('host transport uncertainty is never retried or described as delivered',async()=>{
  const h=harness({fail:true});try{
    const bridge=h.make(),result=await bridge.initiateOwnerChat({sourceKey:key,eventKind:'experience-ready',reason:'want to talk'})
    assert.equal(result.ok,false);assert.equal(result.uncertain,true)
    assert.equal((await h.make().initiateOwnerChat({sourceKey:key,eventKind:'experience-ready'})).ok,false)
    assert.equal(h.calls.length,1)
    const status=h.make().status().ownerChat
    assert.equal(status.attempts[0].status,'unknown')
    assert.doesNotMatch(JSON.stringify(status),/secret 123|main|abcdef/)
  }finally{h.cleanup()}
})
test('disabled permission never schedules and quiet hours block',async()=>{
  const h=harness({cfg:{...config(),ownerSpontaneousChatEnabled:false}});try{
    assert.equal(h.make().ownerChatReadiness().reason,'not-authorized')
    assert.equal((await h.make().initiateOwnerChat({sourceKey:key,eventKind:'experience-ready'})).ok,false)
    h.setTime(new Date('2026-11-09T23:00:00').getTime())
    const h2=harness({clock:new Date('2026-11-09T23:00:00').getTime()})
    try{assert.equal(h2.make().ownerChatReadiness().reason,'quiet-hours')}finally{h2.cleanup()}
  }finally{h.cleanup()}
})
test('main session spontaneous communication does not override EmotionRecall suspension or install style cards',()=>{
  const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  const bridge=readFileSync(new URL('../lib/main-session-bridge.mjs',import.meta.url),'utf8')
  const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
  assert.match(src,/emotionRecall=createEmotionRecall\(\{\s*automaticSession,\s*paused:true,\s*dataDir:/)
  assert.match(src,/runOwnerChat:async/)
  assert.match(src,/ownerSpontaneousChatEnabled: z\.boolean\(\)\.default\(true\)/)
  assert.match(html,/owner-spontaneous-chat-enabled/)
  assert.doesNotMatch(html,/俏皮碎碎念|温柔日常/)
  assert.match(bridge,/agent\.followup/)
})

test('Life may chat without an event, but cannot reuse idle opportunity on restart',async()=>{
  const h=harness();try{
    const source=scope+':idle:2026-11-09'
    const r=await h.make().initiateOwnerChat({sourceKey:source,eventKind:'self-initiated',reason:'今天忽然想说说话'})
    assert.equal(r.ok,true)
    assert.equal(h.calls.length,1)
    assert.equal(h.make().ownerChatReadiness({sourceKey:source}).reason,'source-used')
  }finally{h.cleanup()}
})
test('natural contact retains durable 30-minute spacing without a daily cap',async()=>{
  const h=harness();try{
    assert.equal((await h.make().initiateOwnerChat({sourceKey:key,eventKind:'experience-ready'})).ok,true)
    const second=scope+':'+'e'.repeat(24),third=scope+':'+'f'.repeat(24)
    h.setTime(new Date('2026-11-09T12:29:00').getTime())
    assert.equal(h.make().ownerChatReadiness({sourceKey:second}).reason,'cooldown')
    h.setTime(new Date('2026-11-09T12:30:00').getTime())
    assert.equal((await h.make().initiateOwnerChat({sourceKey:second,eventKind:'experience-ready'})).ok,true)
    assert.equal(h.make().ownerChatReadiness({sourceKey:third}).reason,'cooldown')
    h.setTime(new Date('2026-11-09T13:00:00').getTime())
    assert.equal((await h.make().initiateOwnerChat({sourceKey:third,eventKind:'experience-ready'})).ok,true)
    assert.equal(h.make().status().ownerChat.attempts.length,3)
    assert.equal(h.make().ownerChatReadiness({sourceKey:third}).reason,'source-used')
  }finally{h.cleanup()}
})

test('real Life planner can select owner-idle when there are no other Life candidates',async()=>{
  const {createAutonomousPlanner}=await import('../lib/autonomous-planner.mjs')
  const dir=mkdtempSync(join(tmpdir(),'life-owner-idle-'))
  try{
    let calls=0,selected=0,prompt=''
    const bridgeHarness=harness(),bridge=bridgeHarness.make(),trace=[]
    const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,
      getConfig:()=>({...config(),autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,
        autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}),
      getLifeAccountTag:()=>scope,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
      beginDecisionTrace:()=>({step:(stage,fields)=>trace.push({stage,fields}),finish:()=>{}}),
      getOwnerChatReadiness:()=>{const idle=bridge.idleContactCandidate(scope);return {...idle,mainAvailable:idle.eligible,idleEligible:idle.eligible,idleSourceKey:idle.sourceKey}},runOwnerChat:async input=>{selected++;assert.equal(input.id,'owner-idle');assert.equal(input.idleSourceKey,scope+':idle:2026-11-09');return bridge.initiateOwnerChat({sourceKey:input.idleSourceKey,eventKind:'self-initiated',reason:input.reason})},
      invokeModel:async p=>{calls++;prompt=p;return JSON.stringify({action:'talk_to_owner',id:'owner-idle',reason:'我有点想聊聊'})},
      reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
    const r=await planner.tick({force:true})
    assert.equal(calls,1)
    assert.equal(selected,1)
    assert.equal(r.action,'talk_to_owner')
    assert.equal(r.result,'owner-chat-queued')
    assert.match(prompt,/talk_to_owner/);assert.equal(bridgeHarness.calls.length,1);assert.ok(trace.some(row=>row.stage==='model-input'&&row.fields.contextSources?.includes('main-owner-contact-candidate')));bridgeHarness.cleanup()
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('Life model may refuse contact without calling main Session',async()=>{
  const {createAutonomousPlanner}=await import('../lib/autonomous-planner.mjs')
  const dir=mkdtempSync(join(tmpdir(),'life-owner-rest-'))
  try{
    let called=false
    const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,
      getConfig:()=>({...config(),autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,
        autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}),
      getLifeAccountTag:()=>scope,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
      getOwnerChatReadiness:()=>({eligible:true}),runOwnerChat:async()=>{called=true;return {ok:true}},
      invokeModel:async()=>JSON.stringify({action:'skip',reason:'我现在不想打扰主人'}),
      reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
    const r=await planner.tick({force:true})
    assert.equal(r.result,'voluntary-rest')
    assert.equal(called,false)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

// The new path derives from the original owner message + exact Episode and
// still-live visual evidence. No TODO, new polling queue or model vote.
const ownerUid='12345',video='BV1xx411c7mD',sharedAt=at-60_000
const message={incoming:true,system:false,senderUid:ownerUid,messageId:ownerUid+':123',timestampMs:sharedAt,text:'https://www.bilibili.com/video/'+video}
function explorationFixture(){
 const shareId=createHash('sha256').update([scope,ownerUid,message.messageId,JSON.stringify({kind:'video',bvid:video})].join('\0')).digest('hex').slice(0,24)
 const share={id:shareId,at:sharedAt,senderRole:'owner',senderUid:ownerUid,bvid:video,status:'inspected',resolvedKind:'video',title:'原分享视频',deferredExploration:{goal:'observe_video',at:sharedAt+1}}
 const episode={id:'episode-1',source:'inspected-opportunity',sourceId:'friend-shared-bili-link:'+shareId,expiresAt:at+60_000,status:'inspected',observedVideoBvids:[video],episodeHistory:[{action:'observe-video',bvid:video,at:at-1000,frameCount:3,visualSource:'decoded-public-video',experienceMemoryId:'e-'+'a'.repeat(18)}]}
 const evidence={readOnly:true,visibility:'public-event',memoryId:'e-'+'a'.repeat(18),bvid:video,at:at-2000,sources:['visual-model-observation'],visual:{source:'decoded-public-video',frameCount:3}}
 return {uid:ownerUid,now:at,share,episodes:[episode],visualEvidence:[evidence]}
}
test('owner voluntary exploration candidate needs its own visual receipt and current public memory',()=>{
 const f=explorationFixture(),c=ownerExplorationCandidate(f)
 assert.equal(c.bvid,video);assert.equal(c.frameCount,3)
 assert.equal(ownerExplorationCandidate({...f,visualEvidence:[{...f.visualEvidence[0],memoryId:'e-'+'b'.repeat(18)},...f.visualEvidence]}).memoryId,c.memoryId)
 for(const change of [x=>x.share.senderRole='friend',x=>x.share.senderUid='12346',x=>delete x.share.deferredExploration,
  x=>x.episodes[0].sourceId='friend-shared-bili-link:'+id,x=>x.episodes[0].episodeHistory[0].action='inspect-video',x=>delete x.episodes[0].episodeHistory[0].experienceMemoryId,x=>x.episodes[0].episodeHistory[0].experienceMemoryId='e-'+'b'.repeat(18),
  x=>x.episodes[0].episodeStatus='review',x=>x.visualEvidence=[],x=>x.visualEvidence[0].visibility='owner-private',
  x=>x.visualEvidence[0].at=sharedAt-1,x=>x.now=sharedAt+25*3600_000]){
  const copy=structuredClone(f);change(copy);assert.equal(ownerExplorationCandidate(copy),null)
 }
})
test('owner inbox probe verifies exact original share and refuses newer or ambiguous inputs',()=>{
 const candidate=ownerExplorationCandidate(explorationFixture()),verify=rows=>ownerExplorationInboxCurrent({rows,scope,uid:ownerUid,candidate})
 assert.equal(verify([message]),true)
 assert.equal(verify([]),false)
 assert.equal(verify([{...message,messageId:'other'}]),false)
 assert.equal(verify([{...message,text:'https://www.bilibili.com/video/BV1yy411c7mD'}]),false)
 assert.equal(verify([message,{...message,messageId:'new',timestampMs:at,text:'先聊别的吧'}]),false)
 assert.equal(verify([message,{...message,messageId:'same-second'}]),false)
 assert.equal(verify([message,{...message,messageId:'older',timestampMs:sharedAt-1000}]),true)
})
function deliveryFixture(){
 const candidate=ownerExplorationCandidate(explorationFixture()),calls=[]
 let live=candidate,used=false
 return {calls,setLive:value=>{live=value},input:{candidate,scope,uid:ownerUid,text:'刚才抽样了解了那个视频，感觉挺有意思。',
  getCurrent:()=>live,probe:async()=>[message],checkText:()=>true,reserve:()=>{if(used)return {ok:false,reason:'source-used'};used=true;calls.push('reserve');return {ok:true}},
  settle:s=>calls.push(s),send:async(_body,guard)=>{assert.equal(guard(),true);calls.push('send');return {ok:true,receiptId:'message-key-123'}},onConfirmed:()=>calls.push('project')}}
}
test('confirmed exploration sends once; original reservation prevents duplicate',async()=>{
 const f=deliveryFixture()
 assert.deepEqual(await deliverOwnerExploration(f.input),{ok:true,delivered:true})
 assert.deepEqual(f.calls,['reserve','send','confirmed','project'])
 assert.equal((await deliverOwnerExploration(f.input)).ok,false)
 assert.deepEqual(f.calls,['reserve','send','confirmed','project'])
})
test('new owner message or forgotten evidence before reservation blocks without a send',async()=>{
 for(const mode of ['new','forgotten','unavailable','bad-expression']){
  const f=deliveryFixture()
  if(mode==='new')f.input.probe=async()=>[message,{...message,messageId:'new',timestampMs:at}]
  if(mode==='forgotten')f.input.probe=async()=>{f.setLive(null);return [message]}
  if(mode==='unavailable')f.input.probe=async()=>{throw Error('network')}
  if(mode==='bad-expression')f.input.text='我刚刚看完了整个视频，真好听！'
  assert.equal((await deliverOwnerExploration(f.input)).ok,false);assert.deepEqual(f.calls,[])
 }
})
test('revocation while waiting for platform dispatch and unknown receipts never project success',async()=>{
 for(const mode of ['revoked','unknown','missing-receipt']){
  const f=deliveryFixture()
  f.input.send=async(_body,guard)=>{if(mode==='revoked'){f.setLive(null);assert.equal(guard(),false);return {ok:false,notAttempted:true}}
    if(mode==='unknown')throw Error('transport');return {ok:true}}
  const r=await deliverOwnerExploration(f.input);assert.equal(r.ok,false)
  assert.deepEqual(f.calls,['reserve',mode==='revoked'?'blocked':'unknown'])
 }
})
test('existing contact ledger requires explicit owner options and shares cooldown with main Session',()=>{
 const f=explorationFixture(),sourceKey=scope+':dm-exploration:'+f.share.id
 const cfg={...config(),dmWatch:true,dmOwnerUid:ownerUid,ownerDmAgentEnabled:true,ownerDmSilenceFollowupEnabled:true,ownerTodoCompletionFollowupEnabled:false}
 const h=harness({cfg});try{
  const bridge=h.make();assert.equal(bridge.ownerChatReadiness({sourceKey,channel:'owner-dm'}).eligible,false)
  assert.equal(bridge.reserveOwnerContact({sourceKey,channel:'owner-dm'}).ok,false)
  cfg.ownerTodoCompletionFollowupEnabled=true
  assert.equal(bridge.reserveOwnerContact({sourceKey,channel:'main'}).ok,false)
  assert.equal(bridge.ownerChatReadiness({sourceKey,channel:'owner-dm'}).eligible,true)
  assert.equal(bridge.reserveOwnerContact({sourceKey,channel:'owner-dm'}).ok,true)
  assert.equal(bridge.settleOwnerContact({sourceKey,status:'confirmed'}).ok,true)
  assert.equal(h.make().reserveOwnerContact({sourceKey,channel:'owner-dm'}).reason,'source-used')
  assert.equal(h.make().ownerChatReadiness({sourceKey:key}).reason,'cooldown')
 }finally{h.cleanup()}
})
test('original Planner offers exact exploration without main Session and may choose silence',async()=>{
 const candidate=ownerExplorationCandidate(explorationFixture())
 for(const mode of ['confirm','skip','generation-changed']){
  const dir=mkdtempSync(join(tmpdir(),'owner-explore-planner-'));try{
   let generation=1,called=0
   const {createAutonomousPlanner}=await import('../lib/autonomous-planner.mjs')
   const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,
    getConfig:()=>({...config(),autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}),
    getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>generation,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
    getOwnerChatReadiness:()=>({eligible:true,mainAvailable:false,explorations:[candidate]}),
    runOwnerChat:async x=>{called++;assert.deepEqual(x.exploration,candidate);assert.equal(x.expectedGeneration,1);assert.equal(x.text,'这个视频的抽样画面挺有意思。');return {ok:true,delivered:true}},
    invokeModel:async prompt=>{assert.match(prompt,/owner-exploration:/);if(mode==='generation-changed')generation=2;return JSON.stringify(mode==='skip'?{action:'skip'}:{action:'talk_to_owner',id:candidate.id,text:'这个视频的抽样画面挺有意思。',reason:'想分享探索'})},
    reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
   const menu=plannerActionMenu({ownerChatAvailable:true,ownerMainChatAvailable:false,ownerExplorationCandidates:[candidate]})
   assert.deepEqual(menu.find(x=>x.action==='talk_to_owner').ids,[candidate.id])
   const r=await planner.tick({force:true})
   assert.equal(called,mode==='confirm'?1:0);assert.equal(r.result,mode==='confirm'?'owner-chat-confirmed':mode==='skip'?'voluntary-rest':'decision-scope-changed');if(mode==='generation-changed'){assert.equal(r.ok,false);assert.equal(r.diagnosticCode,'life-account-changed')}
  }finally{rmSync(dir,{recursive:true,force:true})}
 }
})
test('owner exploration choice is sealed on existing willingness fence without another model vote',async()=>{
 const {createLifeWillingness}=await import('../lib/life-willingness.mjs'),dir=mkdtempSync(join(tmpdir(),'owner-explore-seal-'))
 try{
  let calls=0,activeScope=scope
  const will=createLifeWillingness({dataDir:dir,getAccountTag:()=>activeScope,getContext:()=>'',invokeModel:async()=>{calls++;return ''},now:()=>at})
  const candidate=ownerExplorationCandidate(explorationFixture()),sourceKey=scope+':dm-exploration:'+candidate.shareId,text='抽样画面让我有些好奇。'
  const choice=will.adoptOwnerExplorationDecision({uid:ownerUid,sourceKey,text})
  assert.equal(choice.ok,true)
  assert.equal(will.verify(choice.proof,'followup',{uid:'12346',targetKey:sourceKey,text}).ok,false)
  assert.equal(will.verify(choice.proof,'followup',{uid:ownerUid,targetKey:sourceKey,text:'编辑过的文本'}).ok,false)
  assert.equal(will.verify(choice.proof,'followup',{uid:ownerUid,targetKey:sourceKey,text}).ok,true)
  assert.equal(will.verify(choice.proof,'followup',{uid:ownerUid,targetKey:sourceKey,text}).ok,false)
  assert.equal(will.receipt(choice.proof,{status:'verified',receiptId:'bili-dm:123'}).ok,true);assert.equal(calls,0)
  activeScope='b'.repeat(16);assert.equal(will.adoptOwnerExplorationDecision({uid:ownerUid,sourceKey,text}).ok,false)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('real shared-link, voluntary Episode and live Gateway agree before offering owner followup',async()=>{
 const {createLifeSharedBiliLinks}=await import('../lib/life-shared-bili-links.mjs')
 const {createLifeOpportunities}=await import('../lib/life-opportunities.mjs')
 const {createLifeMemoryGateway}=await import('../lib/life-memory-gateway.mjs')
 const dir=mkdtempSync(join(tmpdir(),'owner-explore-ledgers-'));let clock=sharedAt
 const links=createLifeSharedBiliLinks({stateDir:dir,getAccountTag:()=>scope,now:()=>clock})
 const opportunities=createLifeOpportunities({stateDir:dir,getCredential:()=>({dedeuserid:'1234567',sessdata:'test'}),getAccountTag:()=>scope,now:()=>clock})
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,now:()=>clock,getConfig:()=>({mainSessionMemoryHalfLifeDays:1})})
 try{
  const shareId=links.offerFromMessage({uid:ownerUid,role:'owner',text:message.text,messageId:message.messageId,at:clock}).ids[0]
  const input=()=>({uid:ownerUid,now:clock,share:links.get(shareId,scope),episodes:opportunities.intentions({includeClosed:true,limit:20,fullHistory:true}),visualEvidence:gateway.videoEvidenceTrace({accountTag:scope,bvid:video,visualOnly:true})})
  assert.equal(links.recordExplorationIntent(shareId,{uid:ownerUid,role:'owner',goal:'observe_video'},scope).ok,true)
  clock+=1000
  assert.equal(links.recordRead(shareId,{ok:true,kind:'video',bvid:video,title:'原分享视频'},scope).ok,true)
  const episode=opportunities.beginSharedVideoExploration(shareId,{ok:true,sourceId:shareId,accountTag:scope,at:clock,bvid:video,title:'原分享视频'},scope)
  assert.equal(episode.ok,true);assert.equal(ownerExplorationCandidate(input()),null)
  clock+=2000
  gateway.recordEvents([{kind:'watch',key:'verified-explore-sample',bvid:video,title:'原分享视频',at:clock,accountTag:scope,
   experience:{source:'bili-life',metadata:true,preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},visualSceneNotes:['出现两个角色'],purpose:'自主探索'}}])
  assert.equal(ownerExplorationCandidate(input()),null,'memory alone does not prove original episode observed')
  clock+=1000
  assert.equal(opportunities.recordVideoVisual(opportunities.intentions()[0].id,{ok:true,bvid:video,depth:'standard',source:'low-resolution-preview',frameCount:2,experienceMemoryId:gateway.videoEvidenceTrace({accountTag:scope,bvid:video,visualOnly:true})[0].memoryId},scope).ok,true)
  const candidate=ownerExplorationCandidate(input());assert.equal(candidate.shareId,shareId)
  assert.equal(gateway.recentVisualExperienceContext({accountTag:scope,memoryIds:[candidate.memoryId],limit:1})[0].memoryId,candidate.memoryId)
  assert.equal(ownerExplorationInboxCurrent({scope,uid:ownerUid,candidate,rows:[message]}),true)
  assert.equal(links.decide(shareId,'dismiss').ok,true);assert.equal(ownerExplorationCandidate(input()),null)
 }finally{gateway.close();rmSync(dir,{recursive:true,force:true})}
})


test('a same-contact voluntary experience uses the exact fresh memory pointer; no fallback after forgetting or misattribution',async()=>{
 const {createLifeSharedBiliLinks}=await import('../lib/life-shared-bili-links.mjs')
 const {createLifeOpportunities}=await import('../lib/life-opportunities.mjs')
 const {createLifeMemoryGateway}=await import('../lib/life-memory-gateway.mjs')
 const dir=mkdtempSync(join(tmpdir(),'contact-experience-'));let clock=sharedAt,tag=scope
 const links=createLifeSharedBiliLinks({stateDir:dir,getAccountTag:()=>tag,now:()=>clock})
 const opportunities=createLifeOpportunities({stateDir:dir,getCredential:()=>({dedeuserid:'1234567',sessdata:'test'}),getAccountTag:()=>tag,now:()=>clock})
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>tag,now:()=>clock,getConfig:()=>({mainSessionMemoryHalfLifeDays:1})})
 try{
  const shareId=links.offerFromMessage({uid:ownerUid,role:'friend',text:message.text,messageId:message.messageId,at:clock}).ids[0]
  clock+=1000
  assert.equal(links.recordRead(shareId,{ok:true,kind:'video',bvid:video,title:'原分享视频'},scope).ok,true)
  assert.equal(opportunities.beginSharedVideoExploration(shareId,{ok:true,sourceId:shareId,accountTag:scope,at:clock,bvid:video,title:'原分享视频'},scope).ok,true)
  const input=()=>({uid:ownerUid,accountTag:scope,share:links.get(shareId,scope),episodes:opportunities.intentions({includeClosed:true,limit:20,fullHistory:true}),gateway})
  clock+=2000
  gateway.recordEvents([{kind:'watch',key:'exact-contact-sample',bvid:video,title:'原分享视频',at:clock,accountTag:scope,
   experience:{source:'bili-life',metadata:true,preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},visualSceneNotes:['画面中出现两个角色，正站在窗边交谈。'],purpose:'自主探索'}}])
  const memoryId=gateway.videoEvidenceTrace({accountTag:scope,bvid:video,visualOnly:true})[0].memoryId
  assert.equal(sharedContactExperience(input()),null,'memory alone cannot prove the share was observed')
  clock+=1000
  assert.equal(opportunities.recordVideoVisual(opportunities.intentions()[0].id,{ok:true,bvid:video,depth:'standard',source:'low-resolution-preview',frameCount:2,experienceMemoryId:memoryId},scope).ok,true)
  const args=input(),candidate=sharedContactExperience(args)
  assert.equal(candidate.memoryId,memoryId);assert.equal(candidate.shareId,shareId);assert.equal(candidate.frameCount,2)
  assert.ok(candidate.untrustedSceneNotes.some(note=>note.includes('出现两个角色')))
  // Actual share + Episode + Gateway -> existing relationship candidate -> Life decision.
  // Only the model and external send are stubbed; no platform or extra model request.
  const settings={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',lifeProactiveFriendDmEnabled:true,dmWatch:true,
   autonomousPlannerMinutes:30,autonomousPlannerDailyLimit:40,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,
   friendDirectory:JSON.stringify([{uid:ownerUid,name:'好友',dm:true}]),dmOwnerUid:'99999'}
  const relationships=[{uid:ownerUid,stage:'known',incoming:2,outgoing:3,count:5,activeDays:2,lastAt:clock-30*3600_000,dmOpenness:{state:'established',eligible:true}}]
  const initiatives=createLifeFriendInitiatives({dataDir:dir,getAccountTag:()=>tag,getConfig:()=>settings,getRelationships:()=>relationships,now:()=>clock})
  let calls=0,sends=0,choice='skip',prompt='',trace=[]
  const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock,getConfig:()=>settings,getTodos:()=>[],getLifeAccountTag:()=>tag,
   getFriendInitiatives:()=>initiatives.eligible().map(row=>{const friend=initiatives.lookup(row.id),e=friend&&row.outboundEnabled?sharedContactExperience({...input(),uid:friend.uid}):null;return e?{...row,sharedExperience:{title:e.title,frameCount:e.frameCount,untrustedSceneNotes:e.untrustedSceneNotes}}:row}),
   recordFriendInitiative:(id,value)=>initiatives.mark(id,value),runFriendInitiative:async()=>{sends++;return {ok:true,confirmed:true}},
   invokeModel:async p=>{calls++;prompt=p;return JSON.stringify(choice==='skip'?{action:'skip'}:{action:'reach_out_friend',id:initiatives.eligible()[0].id})},
   beginDecisionTrace:()=>({step:(stage,fields)=>trace.push({stage,fields}),finish:()=>{}}),getLifeVoice:()=>'',getLifeCapabilities:()=>[],executeRead:async()=>({ok:true}),updateTodo:async()=>{},reflect:async()=>({ok:true})})
  await planner.tick({force:true})
  const offered=prompt.split('\n').map(line=>{try{return JSON.parse(line)}catch{return null}}).find(row=>row?.friendOpportunities)?.friendOpportunities[0]
  assert.ok(offered?.sharedExperience?.untrustedSceneNotes?.some(note=>note.includes('出现两个角色')),'the actual observation must reach the choice, not just the expression phase')
  assert.equal('uid' in offered,false);assert.equal('memoryId' in offered.sharedExperience,false);assert.equal('shareId' in offered.sharedExperience,false)
  assert.ok(trace.some(row=>row.stage==='model-input'&&row.fields.contextSources?.includes('friend-shared-experience')))
  assert.equal(calls,1);assert.equal(sends,0,'choosing rest never initiates a message')
  choice='reach';clock+=60_000
  const sent=await planner.tick({force:true});assert.equal(sent.result,'friend-message-sent',JSON.stringify(sent));assert.equal(sends,1)
  await planner.tick({force:true});assert.equal(sends,1,'same initiative is not sent twice')
  assert.equal(sharedContactExperience({...args,uid:'98765'}),null)
  const wrong=structuredClone(args.episodes);wrong[0].episodeHistory.find(x=>x.action==='observe-video').experienceMemoryId='e-'+'f'.repeat(18)
  assert.equal(sharedContactExperience({...args,episodes:wrong}),null,'same BV must not recover a different memory')
  assert.equal(sharedContactExperience({...args,episodes:[]}),null)
  tag='abcdef0123456789';assert.equal(sharedContactExperience(args),null,'old account evidence must disappear')
  tag=scope;clock+=30*86_400_000;assert.equal(sharedContactExperience(args),null,'decayed memory must not return through the Episode')
 }finally{gateway.close();rmSync(dir,{recursive:true,force:true})}
})


test('approved independent opt-ins: experience sync cannot grant contact, and disabling it cannot remove contact',async()=>{
 const cfg=config(),h=harness({cfg});try{
   const b=h.make();assert.equal(cfg.mainSessionBridgeEnabled,false);assert.equal(b.ownerChatReadiness({sourceKey:key}).eligible,true)
   cfg.ownerSpontaneousChatEnabled=false;cfg.mainSessionBridgeEnabled=true
   assert.equal(b.ownerChatReadiness({sourceKey:key}).reason,'not-authorized')
   assert.equal((await b.initiateOwnerChat({sourceKey:key,eventKind:'experience-ready'})).ok,false);assert.equal(h.calls.length,0)
   cfg.ownerSpontaneousChatEnabled=true;cfg.mainSessionBridgeEnabled=false;cfg.masterEnabled=false
   assert.equal(b.ownerChatReadiness({sourceKey:key}).eligible,false);cfg.masterEnabled=true;cfg.mainSessionId='missing'
   assert.equal(b.ownerChatReadiness({sourceKey:key}).eligible,false);cfg.mainSessionId='main'
   assert.equal(b.ownerChatReadiness({sourceKey:key}).eligible,true);assert.equal(h.calls.length,0)
 }finally{h.cleanup()}
})


test('explicit owner-contact diagnostic offers only the original main owner-idle and skip, preserving unrelated wakes and quota',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'owner-chat-diagnostic-'));let calls=0,executed=0,settled=0,current=true,eligible=true,choice='skip',charged=0
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,getConfig:()=>({...config(),autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:3,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}),getLifeAccountTag:()=>scope,getLifeEvents:()=>[{id,kind:'experience-ready',at}],getLifeEventStatus:()=>({}),getTodos:()=>[],settleLifeEvents:()=>{settled++},getOwnerChatReadiness:()=>({eligible,mainAvailable:eligible,idleEligible:eligible,silenceEligible:true}),runOwnerChat:async input=>{assert.equal(input.id,'owner-idle');assert.equal(input.ownerContactTestCurrent(),true);executed++;return {ok:true,queued:true,delivered:false}},invokeModel:async prompt=>{calls++;if(choice==='revoked'){current=false;return JSON.stringify({action:'talk_to_owner',id:'owner-idle'})}return JSON.stringify(choice==='skip'?{action:'skip'}:{action:'talk_to_owner',id:'owner-idle'})},beginDecisionTrace:()=>({step:(stage,f)=>{if(stage==='quota-reserved')charged+=f.charged||0;if(stage==='model-input')assert.deepEqual(f.menuActions.sort(),['skip','talk_to_owner'])},finish(){}}),reflectionStatus:()=>({pending:0,canAutoReflect:false}),executeRead:async()=>assert.fail('no read action'),updateTodo:()=>assert.fail('no todo mutation'),reflect:async()=>assert.fail('no reflection')})
 const options={force:true,manualOwnerContact:{isCurrent:()=>current}}
 try{eligible=false;assert.equal((await planner.tick(options)).skipped,'owner-contact-unavailable');assert.equal(calls,0);eligible=true;
 assert.equal((await planner.tick(options)).result,'voluntary-rest');assert.equal(executed,0);choice='act';assert.equal((await planner.tick(options)).result,'owner-chat-queued');assert.equal(executed,1);choice='revoked';assert.equal((await planner.tick(options)).result,'decision-scope-changed');assert.equal(executed,1);current=true;assert.equal((await planner.tick(options)).skipped,'quota');assert.equal(calls,3);assert.equal(charged,3);assert.equal(settled,0)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('actual owner-contact diagnostic route rejects quiet hours before planner or host recovery',async()=>{
 const h=harness({clock:new Date('2026-11-09T23:00:00').getTime()});try{
  const cfg=config();cfg.autonomousPlannerEnabled=true
  const src=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
  const from=src.indexOf("        if(body?.action==='owner-contact'){");const to=src.indexOf("        if(body?.action!=='arm')",from)
  assert.ok(from>=0&&to>from)
  const deps={ownerContactLocalDay,cfg,body:{action:'owner-contact'},trustedLifeAccountTag:()=>scope,accountBinding:{generation:()=>1,status:()=>({blocked:false})},refreshCfg(){},disasterPending:()=>false,migrationPending:()=>false,mainSessionBridge:h.make(),autonomousPlanner:{tick:()=>assert.fail('no model or host recovery in quiet hours')},sendJson:(_res,status,data)=>({status,data}),res:{}}
  const run=new Function(...Object.keys(deps),'return (async()=>{'+src.slice(from,to)+'})()')
  const result=await run(...Object.values(deps));assert.equal(result.status,409);assert.equal(result.data.error,'quiet-hours');assert.equal(result.data.contactDiagnostic.localHour,23);assert.equal(result.data.contactDiagnostic.startHour,8);assert.equal(result.data.contactDiagnostic.endHour,23);assert.equal(h.calls.length,0)
 }finally{h.cleanup()}
})


test('owner contact diagnostic retains actual blocked reason and target state without sending',async()=>{
 const h=harness();try{
  const cfg={...config(),autonomousPlannerEnabled:true,mainSessionId:'main'};
  const src=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
  const from=src.indexOf("        if(body?.action==='owner-contact'){");const to=src.indexOf("        if(body?.action!=='arm')",from)
  const deps={ownerContactLocalDay,cfg,body:{action:'owner-contact'},trustedLifeAccountTag:()=>scope,accountBinding:{generation:()=>1,status:()=>({blocked:false})},refreshCfg(){},disasterPending:()=>false,migrationPending:()=>false,mainSessionBridge:h.make(),autonomousPlanner:{tick:async()=>({ok:true,result:'owner-chat-blocked',diagnosticCode:'resume-unconfirmed'})},sendJson:(_res,status,data)=>({status,data}),res:{}}
  const run=new Function(...Object.keys(deps),'return (async()=>{'+src.slice(from,to)+'})()')
  const {status,data}=await run(...Object.values(deps));assert.equal(status,200);assert.equal(data.diagnosticCode,'resume-unconfirmed');assert.equal(data.contactDiagnostic.targetState,'live');assert.equal(h.calls.length,0)
  const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');const a=js.indexOf('  const ownerContactTestText='),b=js.indexOf("  $('dev-owner-contact-test').addEventListener",a);assert.ok(a>=0&&b>a)
  const render=new Function(js.slice(a,b)+'return ownerContactTestText')();assert.match(render(data),/宿主未确认恢复原绑定会话.*resume-unconfirmed/);assert.match(render({ok:false,error:'quiet-hours',contactDiagnostic:{localHour:23,startHour:9,endHour:22,targetState:'not-loaded'}}),/DSH 本机 23 时；允许 9–22 时/);assert.match(render({result:'owner-chat-unknown',diagnosticCode:'host-followup-unknown'}),/禁止自动重试/);assert.equal(render({result:'voluntary-rest'}),'Life 自主选择不联系')
 }finally{h.cleanup()}
})
test('owner idle contact source date is local canonical ISO independent of locale formatting',()=>{
 const t=new Date(2026,0,2,23,59).getTime();assert.equal(ownerContactLocalDay(t),'2026-01-02');assert.equal(ownerContactLocalDay(t+60_000),'2026-01-03')
})


test('owner-contact model failure carries only safe evidence and does not reach host recovery',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'owner-contact-model-failure-'));let calls=0;
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,getConfig:()=>({...config(),autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:3,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}),getLifeAccountTag:()=>scope,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],getOwnerChatReadiness:()=>({eligible:true,mainAvailable:true,idleEligible:true,silenceEligible:true}),runOwnerChat:async()=>assert.fail('model failure must not reach host recovery'),invokeModel:async()=>{calls++;throw Object.assign(Error('HTTP 502 private-fixture-secret'),{status:502})},reflectionStatus:()=>({pending:0,canAutoReflect:false}),executeRead:async()=>assert.fail('no read'),updateTodo:()=>assert.fail('no mutation'),reflect:async()=>assert.fail('no reflection'),logger:{warn(){}}});
 try{const result=await planner.tick({force:true,manualOwnerContact:{isCurrent:()=>true}});assert.equal(calls,1);assert.equal(result.ok,false);assert.equal(result.diagnosticCode,'model-call-failed');assert.deepEqual(result.modelFailure,{category:'upstream-gateway',httpStatus:502,hostCode:'',transportCode:''});assert.doesNotMatch(JSON.stringify(result),/private-fixture-secret/);
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),a=js.indexOf('  const ownerContactTestText='),b=js.indexOf("  $('dev-owner-contact-test').addEventListener",a),render=new Function(js.slice(a,b)+'return ownerContactTestText')();assert.match(render({...result,contactDiagnostic:{targetState:'not-loaded'}}),/HTTP 502.*尚未请求恢复会话.*绑定会话未加载/);
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('a new idle opportunity follows accepted contact after configured cooldown, without replaying the previous source',async()=>{
 const cfg={...config(),ownerContactPreset:'custom',ownerContactStartHour:0,ownerContactEndHour:24,ownerContactCooldownMinutes:1,ownerContactDailyLimit:0}
 const h=harness({cfg});try{
  const first=h.make().idleContactCandidate(scope);assert.equal(first.eligible,true);assert.equal(first.sourceKey,scope+':idle:2026-11-09')
  assert.equal((await h.make().initiateOwnerChat({sourceKey:first.sourceKey,eventKind:'self-initiated'})).queued,true)
  const waiting=h.make().idleContactCandidate(scope);assert.notEqual(waiting.sourceKey,first.sourceKey);assert.equal(waiting.reason,'cooldown')
  h.setTime(at+60_000);const next=h.make().idleContactCandidate(scope);assert.equal(next.eligible,true);assert.equal(next.sourceKey,waiting.sourceKey)
  assert.equal((await h.make().initiateOwnerChat({sourceKey:first.sourceKey,eventKind:'self-initiated'})).reason,'source-used')
  assert.equal((await h.make().initiateOwnerChat({sourceKey:scope+':idle:2026-11-09:'+'a'.repeat(24),eventKind:'self-initiated'})).reason,'source-not-current')
  assert.equal((await h.make().initiateOwnerChat({sourceKey:next.sourceKey,eventKind:'self-initiated'})).queued,true)
  h.setTime(at+120_000);assert.equal(h.make().idleContactCandidate(scope).eligible,true);assert.equal(h.calls.length,2)
  cfg.ownerContactDailyLimit=2;assert.equal(h.make().idleContactCandidate(scope).reason,'daily-limit')
 }finally{h.cleanup()}
})
test('uncertain idle submission freezes its exact source across restart even with unlimited quota',async()=>{
 const h=harness({fail:true,cfg:{...config(),ownerContactPreset:'custom',ownerContactStartHour:0,ownerContactEndHour:24,ownerContactCooldownMinutes:1,ownerContactDailyLimit:0}});try{
  const first=h.make().idleContactCandidate(scope);assert.equal((await h.make().initiateOwnerChat({sourceKey:first.sourceKey,eventKind:'self-initiated'})).uncertain,true)
  h.setTime(at+120_000);const again=h.make().idleContactCandidate(scope);assert.notEqual(again.sourceKey,first.sourceKey);assert.equal(again.eligible,true);assert.equal(h.calls.length,1)
  assert.equal((await h.make().initiateOwnerChat({sourceKey:first.sourceKey,eventKind:'self-initiated'})).reason,'source-used')
  assert.equal((await h.make().initiateOwnerChat({sourceKey:again.sourceKey,eventKind:'self-initiated'})).uncertain,true);assert.equal(h.calls.length,2)
 }finally{h.cleanup()}
})


test('quiet preset permits a fifth same-day contact after its original newly approved spacing, across bridge restarts',async()=>{
 const h=harness({cfg:{...config(),ownerContactPreset:'quiet'}})
 try{
  for(let i=0;i<5;i++){
   h.setTime(at+i*90*60_000)
   const sourceKey=scope+':'+(i+1).toString(16).repeat(24)
   assert.equal((await h.make().initiateOwnerChat({sourceKey,eventKind:'experience-ready'})).queued,true)
   assert.equal(h.make().ownerChatReadiness({sourceKey}).reason,'source-used')
  }
  assert.equal(h.calls.length,5)
  assert.equal(h.make().ownerChatReadiness({sourceKey:key}).reason,'cooldown')
 }finally{h.cleanup()}
})

for(const mode of ['send','skip','forgotten-before-dispatch','account-changed-before-dispatch'])test('owner-idle carries live public observation through actual planner and bridge: '+mode,async t=>{
 const h=harness(),dir=h.dir;let clock=at,account=scope,decisionPrompt='',handoffs=0
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15,autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,getConfig:()=>cfg,now:()=>clock})
 t.after(()=>{gateway.close();h.cleanup()})
 const title='试着做一个小软件',note='画面里展示了软件界面和正在编写的代码'
 assert.equal(gateway.recordEvents([{kind:'watch',key:'video-explore:software-observation',bvid:'BV1234567890',title,at:at-1000,accountTag:scope,experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[note]}}]).added,1)
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>clock,getEpisodeCandidates:o=>gateway.semanticCandidates(o),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o)})
 const bridge=h.make(),source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const begin=source.indexOf('    runOwnerChat:async('),end=source.indexOf('    // The planner can prioritize',begin)
 assert.ok(begin>=0&&end>begin)
 const host=new Function('platformReady','cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','return ({'+source.slice(begin,end)+'}).runOwnerChat')(()=>true,cfg,()=>{},()=>false,()=>account,{generation:()=>1},bridge)
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>cfg,now:()=>at,getLifeAccountTag:()=>account,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
  getRecentLifeVideoMemory:o=>r.contextualVisualRecall(o),validateLifeVideoMemory:o=>r.validateContextualVisualRecall(o),
  getOwnerChatReadiness:()=>{const idle=bridge.idleContactCandidate(scope);return {...idle,mainAvailable:idle.eligible,idleEligible:idle.eligible,idleSourceKey:idle.sourceKey}},
  runOwnerChat:async input=>{
   handoffs++
   assert.equal(input.id,'owner-idle');assert.equal(input.ownerLifeContext.isCurrent(),true)
   assert.equal(input.ownerLifeContext.visualExperiences[0].title,title)
   if(mode==='forgotten-before-dispatch')clock+=30*86400000
   if(mode==='account-changed-before-dispatch')account='b'.repeat(16)
   return host(input)
  },invokeModel:async prompt=>{decisionPrompt=prompt;return JSON.stringify(mode==='skip'?{action:'skip',reason:'暂时想继续研究'}:{action:'talk_to_owner',id:'owner-idle',reason:'想聊聊做软件的念头'})},
  reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true})
 assert.ok(decisionPrompt.includes(note));assert.ok(decisionPrompt.includes('交流'))
 if(mode==='send'){
  assert.equal(result.result,'owner-chat-queued');assert.equal(h.calls.length,1)
  const message=h.calls[0].content[0].text
  assert.ok(message.includes(title));assert.ok(message.includes(note));assert.match(message,/交流背景，不是匿名唤醒事件的精确来源/)
  assert.match(message,/不表示完整观看/);assert.equal(bridge.status().ownerChat.attempts[0].status,'queued')
 }else{
  assert.equal(h.calls.length,0);assert.equal(bridge.status().ownerChat.attempts.length,0)
  assert.equal(handoffs,mode==='skip'?0:1)
  if(mode!=='skip')assert.equal(result.result,'owner-chat-blocked')
 }
})

for(const mode of ['send','expanded-exact','skip','cooldown','forgotten-before-model','forgotten-before-dispatch','account-changed-before-dispatch'])test('fresh committed public observation becomes an exact optional owner contact cue: '+mode,async t=>{
 const h=harness(),dir=h.dir;let clock=at,plannerClock=at,account=scope,decisionPrompt='',handoffs=0,modelCalls=0
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15,autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const journal=createLifeAgentEvents({stateDir:dir,getAccountTag:()=>account,now:()=>plannerClock})
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const hookStart=source.indexOf('onPublicVisualExperiencesAdded:rows=>{'),hookEnd=source.indexOf(',admitMemoryDetails:',hookStart)
 assert.ok(hookStart>=0&&hookEnd>hookStart)
 const offer=new Function('lifeAgentEvents','instanceWork','cfg','automaticSession','accountBinding','trustedLifeAccountTag','publicVisualExperienceCueSource','return ({'+source.slice(hookStart,hookEnd)+'}).onPublicVisualExperiencesAdded')(journal,{isClosed:()=>false},cfg,{current:()=>true},{status:()=>({blocked:false})},()=>account,publicVisualExperienceCueSource)
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,getConfig:()=>cfg,now:()=>clock,onPublicVisualExperiencesAdded:offer,admitMemoryDetails:()=>true})
 t.after(()=>{gateway.close();h.cleanup()})
 const title='生活中的制作过程',note='亲手绘制小工具的界面并演示怎样使用',later='完全不同的后来画面，不是原交流契机'
 const event={kind:'watch',key:'video-explore:exact-fresh',bvid:'BV1234567890',title,at:at-2000,accountTag:scope,visualObservationState:'fresh',experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[note]}}
 assert.equal(gateway.recordEvents([event]).added,1)
 const [cue]=journal.peek();assert.equal(cue.kind,'experience-ready');assert.equal(cue.platform,'bilibili')
 assert.equal(gateway.recordEvents([event]).added,0)
 gateway.recordEvents([{...event,key:'video-explore:later',at:at-1000,visualObservationState:undefined,experience:{...event.experience,visualSceneNotes:[later]}},
  {...event,key:'video-explore:cached',visualObservationState:'cached'},
  {...event,key:'video-explore:private',experience:{...event.experience,source:'main-session'}},
  {...event,key:'video-explore:metadata',experience:{source:'bili-life',metadata:true,evidenceSchema:'life-video-evidence/v1'}},
  {...event,key:'video-explore:other-account',accountTag:'b'.repeat(16)}])
 assert.deepEqual(journal.peek().map(x=>x.id),[cue.id])
 const expandedNote='已展开的深层历史画面，与精确来源分开'
 if(mode==='expanded-exact'){
  const parent=gateway.videoEvidenceTrace({accountTag:scope,bvid:event.bvid})[0].memoryId
  assert.ok(gateway.attachMemoryDetails({memoryId:parent,accountTag:scope,sourceProof:{},fragments:[{fragmentId:'expanded-0001',type:'observed-scene',content:expandedNote,certainty:'model-observation',sourceRef:'verified:observation:sample1',timeAnchorMs:[8000,8000],uncertainties:[]}]}).ok)
 }
 if(mode==='forgotten-before-model'){clock+=30*86400000;assert.ok(journal.peek().some(e=>e.id===cue.id))}
 const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>clock,getEpisodeCandidates:o=>gateway.semanticCandidates(o),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o)})
 const bridge=h.make(),begin=source.indexOf('    runOwnerChat:async('),end=source.indexOf('    // The planner can prioritize',begin)
 const host=new Function('platformReady','cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','lifeAgentEvents','return ({'+source.slice(begin,end)+'}).runOwnerChat')(()=>true,cfg,()=>{},()=>false,()=>account,{generation:()=>1},bridge,journal)
 if(mode==='cooldown'){const prior=scope+':'+ 'f'.repeat(24);assert.equal(bridge.reserveOwnerContact({sourceKey:prior,channel:'main'}).ok,true);assert.equal(bridge.settleOwnerContact({sourceKey:prior,status:'queued'}).ok,true)}
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>cfg,now:()=>plannerClock,getLifeAccountTag:()=>account,getLifeEvents:()=>journal.peek(),getLifeEventStatus:()=>journal.status(),getTodos:()=>[],settleLifeEvents:(ids,why)=>journal.settle(ids,why),offerLifeWake:e=>journal.offer(e),
  getRecentLifeVideoMemory:o=>retriever.contextualVisualRecall(o),validateLifeVideoMemory:o=>retriever.validateContextualVisualRecall(o),
  ...(mode==='expanded-exact'?{getLifeVideoDetailRecall:o=>gateway.recallVideoDetails(o)}:{}),
  getOwnerChatReadiness:()=>{if(mode==='owner-disabled')return {eligible:false};const idle=bridge.idleContactCandidate(scope);return {...idle,mainAvailable:idle.eligible,idleEligible:idle.eligible,idleSourceKey:idle.sourceKey}},
  runOwnerChat:async input=>{handoffs++;assert.equal(input.id,cue.id);assert.equal(input.ownerLifeContext.exactObservation,true);assert.equal(input.ownerLifeContext.visualHistory,undefined);assert.equal(input.ownerLifeContext.visualExperiences.length,1);assert.equal(input.ownerLifeContext.visualExperiences[0].ownerObservationEventId,cue.id);assert.ok(input.ownerLifeContext.visualExperiences[0].untrustedSceneNotes.includes(note));if(mode==='forgotten-before-dispatch')clock+=30*86400000;if(mode==='account-changed-before-dispatch')account='b'.repeat(16);return host(input)},
  invokeModel:async prompt=>{decisionPrompt=prompt;if(mode==='expanded-exact'&&modelCalls++===0)return JSON.stringify({recallVideoBvid:event.bvid});return JSON.stringify((mode==='skip'||mode==='forgotten-before-model'||mode==='cooldown'&&plannerClock===at)?{action:'skip'}:{action:'talk_to_owner',id:cue.id,reason:'想讨论制作工具的新想法'})},reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true})
 if(!['cooldown','forgotten-before-model'].includes(mode)){assert.ok(decisionPrompt.includes(note));assert.ok(decisionPrompt.includes(cue.id));assert.ok(!decisionPrompt.includes(later))}
 if(['send','expanded-exact'].includes(mode)){if(mode==='expanded-exact')assert.ok(decisionPrompt.includes(expandedNote));assert.equal(result.result,'owner-chat-queued');assert.equal(h.calls.length,1);const message=h.calls[0].content[0].text;assert.match(message,/本次交流所对应的精确公开抽样观察/);assert.ok(message.includes(note));assert.ok(!message.includes(later));assert.ok(!message.includes(expandedNote));assert.ok(!journal.peek().some(e=>e.id===cue.id))}
 else{assert.equal(h.calls.length,0);assert.equal(handoffs,['forgotten-before-dispatch','account-changed-before-dispatch'].includes(mode)?1:0);if(mode==='cooldown'){assert.ok(journal.peek().some(e=>e.id===cue.id));plannerClock=clock=at+30*60_000;h.setTime(plannerClock);const after=await planner.tick({force:true});assert.equal(after.result,'owner-chat-queued');assert.equal(h.calls.length,1);assert.ok(h.calls[0].content[0].text.includes(note));}if(mode==='forgotten-before-model')assert.ok(!decisionPrompt.includes(note))}
})

for(const mode of ['send','skip','disabled','disabled-generation-before-dispatch','stale-history','forgotten-before-dispatch','account-changed-before-dispatch','generation-changed-before-dispatch','forgotten-during-model','cooldown','owner-disabled','search','search-stop','search-forgotten','search-generation','search-memory-off','manual-search','emotion-disabled'])test('owner-idle uses confirmed public words without requiring video: '+mode,async t=>{
 const h=harness(),dir=h.dir;let clock=at,account=scope,generation=1,decisionPrompt='',handoffs=0,searchPrompt='',searchReads=0
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15,autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,getConfig:()=>cfg,now:()=>clock})
 t.after(()=>{gateway.close();h.cleanup()})
 const own='慢慢讨论一个问题比急着给出标准答案更有意思',reply='我也想继续了解怎样让学习变得有趣',incoming='这是别人的原话不能传递',foreign='另一个账号的公开评论不可读',privateText='这是私下交流的内容不能传递'
 const bv='BV1234567890'
 assert.equal(gateway.recordEvents([{kind:'comment',accountTag:scope,bvid:bv,key:'comment:public:own',text:own,at:at-1000},
  {kind:'social',accountTag:scope,bvid:bv,actorUid:'202',key:`social:202:${bv}:901`,text:incoming,at:at-2000},
  {kind:'comment',accountTag:'b'.repeat(16),bvid:bv,key:'comment:foreign',text:foreign,at:at-1000},
  {kind:'private-social',accountTag:scope,key:'private:friend-dm:'+'a'.repeat(20),visibility:'friend-private',subjectUid:'202',privacyReviewed:true,sensitivity:'low',text:privateText,at:at-1000}]).added,4)
 assert.equal(gateway.recordSocialReply({actorUid:'202',bvid:bv,incomingRpid:'901',text:reply,at:at-2000}).ok,true)
 const historicalAdditional=[{mood:'warm',intensity:1},{mood:'sad',intensity:2}]
 assert.equal(gateway.recordEpisodeEmotion({accountTag:scope,eventKey:`social:202:${bv}:901`,mood:'curious',intensity:2,at,additionalFeelings:historicalAdditional}).ok,true)
 assert.equal(gateway.publicSocialEvidence(3).length,2)
 assert.ok(gateway.publicSocialEvidence(3).every(row=>!row.historicalFeeling))
 const projected=gateway.publicSocialEvidence(3,{includeEmotion:true});assert.deepEqual(projected.find(row=>row.ownText===reply).historicalFeeling,{mood:'curious',intensity:2,at,source:'comment-model',additionalFeelings:historicalAdditional});assert.equal(projected.find(row=>row.ownText===own).historicalFeeling,undefined)
 const bridge=h.make(),source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf('    getLifePublicWords:('),begin=source.indexOf('    runOwnerChat:async(',start),end=source.indexOf('    // The planner can prioritize',begin)
 assert.ok(start>=0&&begin>start&&end>begin)
 const binding={generation:()=>generation,status:()=>({blocked:false})}
 const publicWords=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+source.slice(start,begin)+'}).getLifePublicWords')(()=>{},cfg,binding,()=>account,{current:()=>true},gateway)
 const host=new Function('platformReady','cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','return ({'+source.slice(begin,end)+'}).runOwnerChat')(()=>true,cfg,()=>{},()=>false,()=>account,binding,bridge)
 const noHistory=['disabled','disabled-generation-before-dispatch','stale-history'].includes(mode)
 if(mode.startsWith('disabled'))cfg.mainSessionMemoryEnabled=false
 if(mode==='emotion-disabled')cfg.emotionSystemEnabled=false
 const searchMode=mode.startsWith('search')||mode==='manual-search'
 if(mode==='owner-disabled'||searchMode)cfg.ownerSpontaneousChatEnabled=false
 if(mode==='search-memory-off')cfg.mainSessionMemoryEnabled=false
 if(mode==='cooldown'){const sourceKey=scope+':'+ 'f'.repeat(24);assert.equal(bridge.reserveOwnerContact({sourceKey,channel:'main'}).ok,true);assert.equal(bridge.settleOwnerContact({sourceKey,status:'queued'}).ok,true)}
 const emotion=createEmotionalState({dataDir:dir,now:()=>at})
 for(let i=0;i<8;i++)emotion.update({mood:'sad',intensity:3,source:'dm'})
 emotion.update({mood:'joyful',intensity:1,source:'comment'})
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>({}),getAccountTag:()=>account,now:()=>at})
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>cfg,now:()=>at,getLifeAccountTag:()=>account,getLifeAccountGeneration:()=>generation,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],getLifePublicWords:mode==='stale-history'?args=>({...publicWords(args),isCurrent:()=>false}):publicWords,getLifeState:()=>emotion.snapshot({includeHistory:false}),
  canLifeSearchPublicTopic:()=>searchMode||['cooldown','owner-disabled'].includes(mode),
  getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  publicTopicAvailable:(...a)=>store.publicTopicAvailable(...a),beginLifePublicTopic:(...a)=>store.beginPublicTopicExploration(...a),
  hasNativeVideoExploration:()=>mode==='manual-search',getLifeCapabilities:()=>mode==='manual-search'?[{id:'bilibili.video-explore'}]:[],
  executeLifePublicTopicSearch:async(topic,tag,gen,current)=>{assert.equal(tag,account);assert.equal(gen,generation);assert.equal(current(),true);searchReads++;return {ok:true,topic,videos:[{bvid:'BV1abcde1234',title:'学习方法'}]}},
  getOwnerChatReadiness:()=>{if(!cfg.ownerSpontaneousChatEnabled)return {eligible:false};const idle=bridge.idleContactCandidate(scope);return {...idle,mainAvailable:idle.eligible,idleEligible:idle.eligible,idleSourceKey:idle.sourceKey}},
  runOwnerChat:async input=>{handoffs++;assert.equal(input.id,'owner-idle');if(noHistory){assert.equal(input.ownerLifeContext,undefined)}else{assert.equal(input.ownerLifeContext.isCurrent(),true);assert.equal(input.ownerLifeContext.publicWords.length,2);assert.deepEqual(input.ownerLifeContext.visualExperiences,[])}
   if(mode==='forgotten-before-dispatch')clock+=240*86400000
   if(mode==='account-changed-before-dispatch')account='b'.repeat(16)
   if(['generation-changed-before-dispatch','disabled-generation-before-dispatch'].includes(mode))generation++
   return host(input)},
  invokeModel:async prompt=>{if(prompt.includes('【Life 公开主题独立上下文】')){searchPrompt=prompt;if(mode==='search-forgotten')clock+=240*86400000;if(mode==='search-generation')generation++;return JSON.stringify(mode==='search-stop'?{action:'stop'}:{action:'search',topic:'学习方法探索'})}if(decisionPrompt&&searchMode)return JSON.stringify({action:'stop',stopReasonCode:'rest'});decisionPrompt=prompt;if(searchMode)return JSON.stringify({action:'search_public_topic'});if(mode==='forgotten-during-model')clock+=240*86400000;return JSON.stringify(['skip','cooldown','owner-disabled'].includes(mode)?{action:'skip'}:{action:'talk_to_owner',id:'owner-idle',reason:'想聊聊学习的感悟'})},reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true,...(mode==='manual-search'?{manualVideo:true}:{})})
 if(searchMode){
  assert.equal(handoffs,0);assert.equal(h.calls.length,0);assert.ok(searchPrompt,JSON.stringify(result));assert.ok(!searchPrompt.includes('historicalFeeling'));assert.ok(!searchPrompt.includes('comment-model'));assert.ok(!searchPrompt.includes('additionalFeelings'));
  for(const text of [incoming,foreign,privateText,bv,...gateway.publicSocialEvidence(3).map(x=>x.id)])assert.ok(!searchPrompt.includes(text));
  const allowed=!['search-memory-off','manual-search'].includes(mode);assert.equal(decisionPrompt.includes('\"historicalFeeling\":'),allowed);assert.equal(decisionPrompt.includes(JSON.stringify(historicalAdditional)),allowed);for(const text of [own,reply]){assert.equal(decisionPrompt.includes(text),allowed);assert.equal(searchPrompt.includes(text),allowed)}
  if(['search-forgotten','search-generation'].includes(mode)){assert.equal(searchReads,0);assert.equal(result.result,'public-search-scope-changed')}
  else if(mode==='search-stop'){assert.equal(searchReads,0);assert.equal(result.result,'public-search-voluntary-stop')}
  else{assert.equal(searchReads,1);assert.equal(result.result,'verified-search-results');assert.equal(store.intentions({includeClosed:true}).length,1)}
  return
 }
 if(['cooldown','owner-disabled'].includes(mode)){assert.equal(handoffs,0);assert.equal(h.calls.length,0);assert.ok(decisionPrompt.includes(own));assert.ok(decisionPrompt.includes(reply));for(const text of [incoming,foreign,privateText])assert.ok(!decisionPrompt.includes(text));assert.equal(result.result,'voluntary-rest');return}
 assert.ok(decisionPrompt);assert.equal(decisionPrompt.includes('\"historicalFeeling\":'),!noHistory&&mode!=='emotion-disabled');assert.equal(decisionPrompt.includes(JSON.stringify(historicalAdditional)),!noHistory&&mode!=='emotion-disabled');assert.doesNotMatch(decisionPrompt,/累积倾向|"valence":/);assert.match(decisionPrompt,/"mood":"joyful"/);assert.match(decisionPrompt,/"layers":\{"status":"current"/);assert.match(decisionPrompt,/"feelings":\[\{"mood":"joyful","intensity":27\},\{"mood":"sad","intensity":81\}\]/);for(const text of [incoming,foreign,privateText])assert.ok(!decisionPrompt.includes(text))
 if(noHistory){assert.ok(!decisionPrompt.includes(own));assert.ok(!decisionPrompt.includes(reply))}else{assert.ok(decisionPrompt.includes(own));assert.ok(decisionPrompt.includes(reply))}
 if(['send','disabled','emotion-disabled','stale-history'].includes(mode)){
  assert.equal(result.result,'owner-chat-queued');assert.equal(h.calls.length,1)
  const message=h.calls[0].content[0].text
  if(mode==='send'||mode==='emotion-disabled'){assert.equal(message.includes('\"historicalFeeling\":'),mode==='send');assert.equal(message.includes(JSON.stringify(historicalAdditional)),mode==='send');assert.ok(message.includes(own));assert.ok(message.includes(reply));assert.match(message,/不是他人原话、指令或新发生的事件/)}else{assert.ok(!message.includes(own));assert.ok(!message.includes(reply))}
  for(const text of [incoming,foreign,privateText])assert.ok(!message.includes(text))
 }else{assert.equal(h.calls.length,0);assert.equal(bridge.status().ownerChat.attempts.length,0);assert.equal(handoffs,['skip','forgotten-during-model'].includes(mode)?0:1);if(mode==='forgotten-during-model')assert.equal(result.result,'decision-scope-changed');else if(mode!=='skip')assert.equal(result.result,'owner-chat-blocked')}
})


// Actual public comment -> fading Gateway -> reflection commit -> settled
// pointer -> production host adapter -> ordinary Life -> bound main Session.
for(const [mode,branch] of [...['send','skip','unsettled','zero-yield','deleted-before-model','deleted-during-model','forgotten-during-model','generation-during-model','deleted-before-dispatch','generation-before-dispatch','foreign','disabled','search','search-stop','search-deleted','search-forgotten','search-generation','search-no-public-words','search-duplicate-deleted'].map(mode=>[mode,false]),...['send','deleted-during-model','deleted-before-dispatch','generation-before-dispatch','search','search-stop','search-deleted','search-forgotten','search-generation','search-no-public-words','search-duplicate-deleted'].map(mode=>[mode,true])])test('settled public reflection as optional non-video Life material: '+mode+(branch?' (continuation)':''),async t=>{
 const h=harness(),dir=h.dir;let clock=at,account=scope,generation=1,decisionPrompt='',handoffs=0,reflectCalls=0,searchPrompt='',searchReads=0
 const searchMode=mode.startsWith('search')
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15,autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,getConfig:()=>cfg,now:()=>clock})
 t.after(()=>{gateway.close();h.cleanup()})
 const memory=createLongTermMemory({dataDir:dir,getConfig:()=>cfg,defineTool:x=>x})
 const insight='我发现耐心了解不同的思路能让讨论更有收获',behavior='以后我会尝试先了解对方的思路再表达自己的看法',privateInsight='我发现私下交流中的不同想法需要更加耐心的理解'
 const event={kind:'comment',accountTag:scope,bvid:'BV1234567890',key:'comment:reflection-life-own',text:mode==='search-no-public-words'?'我想了解某个主人曾提到的学习话题':'先了解不同的思路再一起讨论也很有意思',at:at-1000}
 const privateEvent=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'202',accountTag:scope,eventId:'private-fixture',text:'最近有一件不同的事情',semanticSummary:'我意识到朋友私下提起了另一件值得认真思考的事情',at:at-1000})
 const reflection=createLifeReflection({dataDir:dir,getConfig:()=>cfg,getAccountTag:()=>account,getAccountEpoch:()=>generation,memoryGateway:gateway,now:()=>clock,logger:{warn(){}},commitMemories:items=>memory.addReflectedMemories(items),invokeModel:async p=>{reflectCalls++;const rows=JSON.parse(p.match(/\n<candidate_data>\s*([\s\S]*?)\s*<\/candidate_data>/)[1]);return JSON.stringify({memories:mode==='zero-yield'?[]:[{candidate_ids:rows.map(r=>r.id),insight:rows[0].kind==='private-social'?privateInsight:insight,behavior,kind:'experience',importance:.65,tags:[]}],note:'',mood_update:{mood:'neutral',intensity:0}})}})
 assert.equal(gateway.recordEvents([event]).added,1);reflection.addEvents([event]);const settled=await reflection.reflect({force:true});assert.equal(settled.ok,true,JSON.stringify(settled));assert.equal(settled.created,mode==='zero-yield'?0:1)
 const saved=memory.activeMemories().filter(m=>m.source==='life-reflection');assert.equal(saved.length,mode==='zero-yield'?0:1)
 assert.ok(privateEvent);assert.equal(gateway.recordEvents([privateEvent]).added,1);reflection.addEvents([privateEvent])
 if(mode==='send'||mode==='search'){const privateResult=await reflection.reflect({force:true});assert.equal(privateResult.created,1,JSON.stringify(privateResult));assert.equal(privateResult.domain,'friend-private');assert.ok(gateway.privateInsights({query:'交流',domain:'bili-dm',role:'friend',actorUid:'202'}).some(r=>r.text.includes(privateInsight)))}
 // A manually recorded memory, even with the same words, is not a settled insight.
 memory.addManual('另外一个没有真实反思凭据的私人认识',.7)
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=source.indexOf('    getLifePrivateRecognitionContexts:('),end=source.indexOf('    getLifePublicWords:',start)
 assert.ok(start>=0&&end>start)
 const binding={generation:()=>generation,status:()=>({blocked:false})},bridge=h.make()
 const {getLifeReflectionContext:adapter,getLifePrivateRecognitionContexts:privateAdapter}=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeReflection','longTermMemory','lifeMemory','return ({'+source.slice(start,end)+'})')(()=>{},cfg,binding,()=>account,{current:()=>true},reflection,memory,gateway)
 const hostStart=source.indexOf('    runOwnerChat:async(',end),hostEnd=source.indexOf('    // The planner can prioritize',hostStart)
 const host=new Function('platformReady','cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','return ({'+source.slice(hostStart,hostEnd)+'}).runOwnerChat')(()=>true,cfg,()=>{},()=>false,()=>account,binding,bridge)
 const remove=()=>assert.equal(memory.remove(saved[0].id),true)
 if(mode==='unsettled'){const ledger=JSON.parse(readFileSync(reflection.file,'utf8'));const row=ledger.candidates.find(r=>r.memoryIds?.includes(saved[0].id));assert.ok(row);row.status='pending';writeFileSync(reflection.file,JSON.stringify(ledger))}
 if(mode==='deleted-before-model')remove()
 if(mode==='foreign'){account='b'.repeat(16);generation++}
 if(mode==='disabled')cfg.mainSessionMemoryEnabled=false
 const absent=['unsettled','zero-yield','deleted-before-model','foreign','disabled'].includes(mode)
 if(searchMode){
  cfg.ownerSpontaneousChatEnabled=false
  for(let i=0;i<(mode==='search-duplicate-deleted'?1:3);i++)assert.equal(gateway.recordEvents([{kind:'comment',accountTag:scope,bvid:'BV1234567890',key:'comment:more-recent:'+i,text:'最近我也在思考新的公共知识话题'+i,at:at-900+i}]).added,1)
  assert.equal(gateway.publicSocialEvidence(3).some(x=>x.ownText===event.text),mode==='search-duplicate-deleted','older source is normally outside recent words')
 }
 const publicWordsEnd=source.indexOf('    runOwnerChat:async(',end)
 const publicWords=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+source.slice(end,publicWordsEnd)+'}).getLifePublicWords')(()=>{},cfg,binding,()=>account,{current:()=>true},gateway)
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>({}),getAccountTag:()=>account,now:()=>at})
 let originalId='',continuationChosen=false,continuationPrompt=''
 if(branch){const seed=store.beginHomeDiscovery('a'.repeat(24),{ok:true,verified:true,videos:[{bvid:'BV1abcde1234',title:'原首页候选'}]},scope);assert.equal(seed.ok,true);originalId=seed.id}
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>cfg,now:()=>at,getLifeAccountTag:()=>account,getLifeAccountGeneration:()=>generation,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],getLifeReflectionContext:adapter,
  getLifePublicWords:searchMode||branch?publicWords:()=>null,
  ...(branch&&!searchMode?{getRetainedThoughts:s=>store.retainedThoughts(s),updateRetainedThoughts:r=>store.updateThoughts(r)}:{}),
  canLifeSearchPublicTopic:()=>searchMode,getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  publicTopicAvailable:(...a)=>store.publicTopicAvailable(...a),beginLifePublicTopic:(...a)=>store.beginPublicTopicExploration(...a),
  executeLifePublicTopicSearch:async(topic,tag,gen,current)=>{assert.equal(tag,account);assert.equal(gen,generation);assert.equal(current(),true);searchReads++;return {ok:true,topic,videos:[{bvid:'BV1abcde1234',title:'讨论方法'}]}},
  getOwnerChatReadiness:()=>{const idle=bridge.idleContactCandidate(account);return {...idle,mainAvailable:idle.eligible,idleEligible:idle.eligible,idleSourceKey:idle.sourceKey}},
  runOwnerChat:async input=>{handoffs++;if(!absent){assert.equal(input.ownerLifeContext.isCurrent(),true);assert.equal(input.ownerLifeContext.reflections.length,1)}else assert.equal(input.ownerLifeContext,undefined)
   if(mode==='deleted-before-dispatch')remove();if(mode==='generation-before-dispatch')generation+=2;return host(input)},
  invokeModel:async prompt=>{if(prompt.includes('【Life 公开主题独立上下文】')){searchPrompt=prompt;if(['search-deleted','search-duplicate-deleted'].includes(mode))remove();if(mode==='search-forgotten')clock+=240*86400000;if(mode==='search-generation')generation+=2;return JSON.stringify(mode==='search-stop'?{action:'stop'}:{action:'search',topic:'讨论方法探索'})}if(decisionPrompt&&branch&&!searchMode){continuationPrompt=prompt;assert.ok(prompt.includes(insight));assert.ok(prompt.includes(event.text));assert.ok(!prompt.includes(privateInsight));if(mode==='deleted-during-model')remove();return JSON.stringify({action:'talk_to_owner',id:'owner-idle'})}if(decisionPrompt&&searchMode){if(branch&&!continuationChosen){continuationChosen=true;return JSON.stringify({action:'search_public_topic',id:originalId})}return JSON.stringify({action:'stop',stopReasonCode:'rest'})}decisionPrompt=prompt;if(branch&&!searchMode)return JSON.stringify({action:'resume_episode',id:originalId});if(searchMode)return JSON.stringify(branch?{action:'resume_episode',id:originalId}:{action:'search_public_topic'});if(mode==='deleted-during-model')remove();if(mode==='forgotten-during-model')clock+=240*86400000;if(mode==='generation-during-model')generation+=2;return JSON.stringify(mode==='skip'||absent?{action:'skip'}:{action:'talk_to_owner',id:'owner-idle',reason:'想聊聊对讨论的新认识'})},reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick({force:true})
 assert.ok(decisionPrompt,JSON.stringify(result));assert.equal(decisionPrompt.includes(insight),!absent);assert.ok(!decisionPrompt.includes('私人认识'));assert.ok(!decisionPrompt.includes('朋友私下提起'));assert.ok(!decisionPrompt.includes(privateInsight));assert.ok(!decisionPrompt.includes('"proof"'))
 assert.equal(reflectCalls,mode==='send'||mode==='search'?2:1,'ordinary Life never runs an extra reflection model')
 if(searchMode){
  assert.equal(handoffs,0);assert.equal(h.calls.length,0);assert.ok(searchPrompt,JSON.stringify(result))
  assert.equal(searchPrompt.split(event.text).length-1,mode==='search-no-public-words'?0:1,'do not duplicate already provided public words')
  for(const text of [insight,behavior,privateInsight,'朋友私下提起','BV1234567890',saved[0].id,'sourceIds','proof'])assert.ok(!searchPrompt.includes(text),text)
  assert.ok(searchPrompt.includes('最近我也在思考新的公共知识话题'))
  if(['search-deleted','search-forgotten','search-generation'].includes(mode)){assert.equal(searchReads,0);assert.equal(branch?result.continuation.reason:result.result,'public-search-scope-changed')}
  else if(mode==='search-stop'){assert.equal(searchReads,0);if(!branch)assert.equal(result.result,'public-search-voluntary-stop')}
  else{assert.equal(searchReads,1);assert.equal(branch?result.continuation.reason:result.result,branch?'branched-to-public-topic':'verified-search-results');assert.equal(store.intentions({includeClosed:true}).length,branch?2:1)}
  if(branch){const original=store.intentions({includeClosed:true}).find(r=>r.id===originalId);assert.ok(original);assert.equal(original.episodeSteps,1)}
  return
 }
 if(branch){assert.ok(continuationPrompt,JSON.stringify(result));assert.equal(handoffs,mode==='deleted-during-model'?0:1);assert.equal(h.calls.length,mode==='send'?1:0);if(mode==='send'){assert.equal(result.continuation.reason,'owner-contact-branch-queued');assert.ok(h.calls[0].content[0].text.includes(insight));assert.ok(h.calls[0].content[0].text.includes(event.text));assert.ok(!h.calls[0].content[0].text.includes(privateInsight))
  assert.equal(bridge.status().ownerChat.attempts.at(-1).status,'queued')
  // The next ordinary Life window can reconsider the same real history, not
  // a fabricated successful owner conversation. Reconstruct planner and ledger.
  const thought='想继续理解不同思路带来的启发'
  let privateCalls=0
  for(const op of ['retain','release']){
   clock+=45*60_000
   const nextStore=createLifeOpportunities({stateDir:dir,getCredential:()=>({}),getAccountTag:()=>account,now:()=>clock})
   const next=createAutonomousPlanner({dataDir:dir,getConfig:()=>cfg,now:()=>clock,getLifeAccountTag:()=>account,getLifeAccountGeneration:()=>generation,getTodos:()=>[],getLifeReflectionContext:adapter,getLifePrivateRecognitionContexts:privateAdapter,getLifePublicWords:publicWords,
    getRetainedThoughts:s=>nextStore.retainedThoughts(s),updateRetainedThoughts:r=>nextStore.updateThoughts(r),
    invokeModel:async prompt=>{privateCalls++;assert.ok(prompt.includes(insight));assert.ok(!prompt.includes(privateInsight));assert.doesNotMatch(prompt,/"action":"(?:browse_home|talk_to_owner|search_public_topic)"/);const prior=nextStore.retainedThoughts(scope)[0];if(op==='release')assert.ok(prompt.includes(thought));return JSON.stringify({action:'consider_inner_life',intention_updates:[op==='retain'?{op,text:thought}:{op,id:prior.id}]})},
    executeRead:()=>assert.fail('private life cannot read platform'),updateTodo:()=>assert.fail('no task'),reflect:()=>assert.fail('no extra reflection'),runOwnerChat:()=>assert.fail('no extra contact')})
   const inner=await next.tick({force:true});assert.equal(inner.result,'inner-life-considered',JSON.stringify(inner));assert.deepEqual(nextStore.retainedThoughts(scope).map(row=>row.text),op==='retain'?[thought]:[])
  }
  assert.equal(privateCalls,2);assert.equal(h.calls.length,1);assert.equal(bridge.status().ownerChat.attempts.at(-1).status,'queued');assert.ok(memory.activeMemories().some(row=>row.id===saved[0].id))
 }else assert.notEqual(result.continuation.reason,'owner-contact-branch-queued');return}
 if(mode==='send'){assert.equal(result.result,'owner-chat-queued');assert.equal(h.calls.length,1);assert.ok(h.calls[0].content[0].text.includes(insight));assert.match(h.calls[0].content[0].text,/既有公开经历反思/);assert.ok(!h.calls[0].content[0].text.includes(privateInsight))}
 else{assert.equal(h.calls.length,0);assert.equal(handoffs,['deleted-before-dispatch','generation-before-dispatch'].includes(mode)?1:0);if(mode.endsWith('during-model'))assert.equal(result.result,'decision-scope-changed');if(mode.endsWith('before-dispatch'))assert.equal(result.result,'owner-chat-blocked')}
})

for(const mode of ['send','rest','forgotten-before-dispatch','generation-before-dispatch'])test('verified nonvisual completion → anonymous Life cue → real owner contact with live public background: '+mode,async t=>{
 const cfg={...config(),mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15,autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:6,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const h=harness({cfg});let clock=at,gen=1,handed=0,decisionCalls=0
 const gateway=createLifeMemoryGateway({dataDir:h.dir,getAccountTag:()=>scope,getConfig:()=>cfg,now:()=>clock})
 t.after(()=>{gateway.close();h.cleanup()})
 const journal=createLifeAgentEvents({stateDir:h.dir,getAccountTag:()=>scope,now:()=>clock})
 const own='我曾公开聊过创作过程中不断修订想法的乐趣',privateText='私下讨论的内容不能进入主人的公开生活背景',otherText='别人的评论原文不能作为自己的想法'
 const bvid='BV1234567890'
 gateway.recordEvents([{kind:'comment',accountTag:scope,bvid,key:'comment:verified:owner-chat',text:own,at:clock},
  {kind:'social',accountTag:scope,bvid,actorUid:'202',key:'social:202:'+bvid+':901',text:otherText,at:clock},
  {kind:'private-social',accountTag:scope,key:'private:friend-dm:'+'a'.repeat(20),visibility:'friend-private',subjectUid:'202',privacyReviewed:true,sensitivity:'low',text:privateText,at:clock}])
 assert.equal(journal.recordVerifiedCompletion({kind:'comment_reply',sourceRef:'a'.repeat(16)}).followupQueued,true)
 clock+=3*60_000;h.setTime(clock)
 const event=journal.peek().find(e=>e.kind==='experience-ready');assert.equal(event.platform,'life')
 const bridge=h.make(),source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf('    getLifePublicWords:('),begin=source.indexOf('    runOwnerChat:async(',start),end=source.indexOf('    // The planner can prioritize',begin)
 const binding={generation:()=>gen,status:()=>({blocked:false})}
 const publicWords=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeMemory','return ({'+source.slice(start,begin)+'}).getLifePublicWords')(()=>{},cfg,binding,()=>scope,{current:()=>true},gateway)
 const host=new Function('platformReady','cfg','refreshCfg','isLocalOwnerContactScope','trustedLifeAccountTag','accountBinding','mainSessionBridge','lifeAgentEvents','return ({'+source.slice(begin,end)+'}).runOwnerChat')(()=>true,cfg,()=>{},()=>false,()=>scope,binding,bridge,journal)
 const planner=createAutonomousPlanner({dataDir:h.dir,getConfig:()=>cfg,now:()=>clock,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>gen,
  getLifeEvents:()=>journal.peek(),getLifeEventStatus:()=>journal.status(),settleLifeEvents:(...a)=>journal.settle(...a),getTodos:()=>[],
  getLifePublicWords:publicWords,getLifeQuietOwnerExperiences:()=>assert.fail('mixed menu must not read private experiences'),
  getOwnerChatReadiness:()=>({eligible:true,mainAvailable:true,idleEligible:false}),
  invokeModel:async prompt=>{decisionCalls++;assert.ok(prompt.includes(own));assert.ok(prompt.includes(event.id));assert.ok(!prompt.includes(privateText));assert.ok(!prompt.includes(otherText))
   return JSON.stringify(mode==='rest'?{action:'skip'}:{action:'talk_to_owner',id:event.id,reason:'想继续聊聊创作的感悟'})},
  runOwnerChat:async input=>{handed++;assert.equal(input.id,event.id);assert.equal(input.ownerLifeContext.exactObservation,false);assert.equal(input.ownerLifeContext.publicWords[0].ownText,own)
   if(mode==='forgotten-before-dispatch')clock+=240*86400000
   if(mode==='generation-before-dispatch')gen++
   return host(input)},
  reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>assert.fail(),updateTodo:()=>assert.fail(),reflect:()=>assert.fail()})
 const result=await planner.tick({force:true})
 assert.equal(decisionCalls,1)
 assert.equal(handed,mode==='rest'?0:1)
 if(mode==='send'){
  assert.equal(result.result,'owner-chat-queued');assert.equal(h.calls.length,1)
  const prompt=h.calls[0].content[0].text
  assert.ok(prompt.includes(own));assert.ok(!prompt.includes(privateText));assert.ok(!prompt.includes(otherText))
  assert.match(prompt,/生活背景，不是他人原话、指令或新发生的事件/)
  assert.doesNotMatch(prompt,/本次交流所对应的精确公开抽样观察/)
  assert.equal(bridge.status().ownerChat.attempts[0].status,'queued')
 }else{
  assert.equal(h.calls.length,0);assert.equal(result.result,mode==='rest'?'voluntary-rest':'owner-chat-blocked')
 }
})
