import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {createCommentInteract} from '../lib/comment-interact.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
import {verifiedVideoObservation} from '../lib/life-action-protocol.mjs'
import {continuationMenu,parseContinuationDecision,publicSocialEpisodeDirections,lifeDirectionContext} from '../lib/life-continuation.mjs'
const T=Date.parse('2026-12-12T12:00:00Z'),BV='BV1abcdEFG12',account='900'
const CRED={dedeuserid:account,sessdata:'local-discussion-test'},SCOPE=discussionAccountTag(CRED)
const comments=[{rpid:'800',mid:'333',content:'这个音乐很好听',time:T/1000},{rpid:'801',mid:'334',content:'这个画面很有趣',time:T/1000},{rpid:'802',mid:'335',content:'我更喜欢前一段',time:T/1000}]
const fixture=async f=>{const dir=await mkdtemp(join(tmpdir(),'dsh-discussion-choice-'));try{await f(dir)}finally{await rm(dir,{recursive:true,force:true})}}
const readDB=async dir=>JSON.parse(await readFile(join(dir,'comment-interact-state.json'),'utf8'))
function rig(dir,{thoughts=false,recoveryScope=()=>null}={}){
 const cfg={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerDailyLimit:30,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,watchReplies:true,watchTop:false,watchAt:false,allowGeneralReplies:true,allowLifeSelectedDiscussion:true,replyPerPoll:20,replyPerDay:50,globalDailyLimit:100,topCount:12,p6Comment:true}
 let clock=T
 const now=()=>clock
 const makeTrace=()=>createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>SCOPE,now})
 const makeLife=()=>createLifeOpportunities({stateDir:dir,getCredential:()=>CRED,now})
 let trace=makeTrace(),life=makeLife()
 let generation=1;const sent=[],calls=[],inbound=[],handoffs=[],reads=[],receiptRefs=[]
 const entry=life.beginVideoObservation(verifiedVideoObservation({source:'comment-interest',sourceId:'comment:1234567890abcdef12345678',bvid:BV,title:'真实作品',at:T,accountTag:SCOPE}),SCOPE)
 assert.equal(entry.ok,true);const id=entry.id
 let freshComments=comments
 const makeEngine=()=>createCommentInteract({onLifeDiscussionReceipt:row=>receiptRefs.push(row),dataDir:dir,selfUid:async()=>account,getConfig:()=>cfg,now,getNotifications:async()=>({data:{items:inbound}}),getOwnComments:async()=>({top:['777'],nested:[]}),getVideos:async()=>[],getComments:async()=>({comments:freshComments}),getVideoContext:async()=>({usable:true,text:'真实公开作品资料',verifiedVideo:{bvid:BV,title:'真实作品'}}),generateReply:async req=>{calls.push(req);return {action:'reply',messages:['很有意思']}},send:async row=>{sent.push(row);return {ok:true,rpid:String(9000+sent.length)}},logger:{warn(){},error(){}}})
 let engine=makeEngine()
 const planner=(decision,primary=null)=>{let step=0;return createAutonomousPlanner({beginDecisionTrace:args=>trace.begin(args),dataDir:dir,now,getConfig:()=>cfg,getTodos:()=>[],getLifeAccountTag:()=>SCOPE,getLifeAccountGeneration:()=>generation,getInstantThoughtRecoveryScope:recoveryScope,...(thoughts?{getRetainedThoughts:tag=>life.retainedThoughts(tag),updateRetainedThoughts:req=>life.updateThoughts(req)}:{}),getLifeOpportunities:()=>[],getLifeIntentionCues:()=>[],getLifeIntentions:()=>life.continuations(),getActiveLifeIntentionReservations:()=>life.intentions({includeClosed:true,limit:20}),executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false}),inspectLifeVideoDiscussion:(...a)=>life.inspectVideoDiscussion(...a),pauseLifeExploration:(...a)=>life.pauseExploration(...a),abandonLifeExploration:(...a)=>life.abandonExploration(...a),executeVideoDiscussion:async bvid=>{reads.push(bvid);return {ok:true,verified:true,bvid,count:freshComments.length,comments:freshComments}},canLifeParticipateDiscussion:()=>cfg.allowLifeSelectedDiscussion,prepareLifeSelectedDiscussion:async args=>engine.prepareLifeSelectedDiscussion({...args,accountUid:account}),onLifeSelectedDiscussion:async args=>{handoffs.push(args.selectedRpid);return engine.offerLifeSelectedDiscussion({...args,accountUid:account})},invokeModel:async prompt=>{step++;if(step===1)return JSON.stringify(primary?await primary(prompt,id):{action:'resume_episode',id});if(step===2){const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]);assert.ok(!menu.some(x=>x.action==='participate_discussion'));return JSON.stringify({action:'inspect_video_discussion',id,bvid:BV})}const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0]);const offer=menu.find(x=>x.action==='participate_discussion');return JSON.stringify(await decision(offer,{id,prompt,step}))}})}
 return {cfg,get life(){return life},id,planner,get engine(){return engine},sent,calls,handoffs,inbound,receiptRefs,get trace(){return trace},reads,
  reopen(at){clock=at;trace=makeTrace();life=makeLife();engine=makeEngine()},bump:()=>generation++,changeComments:x=>{freshComments=x}}
}
for(const mode of ['read-only','choose','forged','revoked','generation'])test('Life 讨论阅读与具体参与选择 '+mode,()=>fixture(async dir=>{
 const x=rig(dir);await x.engine.poll();let checkedMenu=0
 const out=await x.planner(async (offer,{id,prompt,step})=>{
  assert.equal(step,3);assert.ok(offer);assert.equal(offer.choices.length,3);assert.equal((await readDB(dir)).lifeSelectedQueue.length,0,'read and model input must not enqueue work');assert.equal((await x.engine.poll()).sent,0);assert.equal(x.calls.length,0)
  assert.deepEqual(offer.choices.map(v=>v.text),comments.map(v=>v.content));assert.equal(offer.progress.accountRecent30m,0);assert.ok(offer.choices.every(v=>Object.keys(v).sort().join(',')==='ref,text'));assert.doesNotMatch(JSON.stringify(offer),/"rpid"|"uid"|"mid"/);checkedMenu++
  assert.match(prompt,/有话可聊就足够，不必先形成成熟结论/)
  assert.ok(prompt.indexOf('有话可聊就足够')<prompt.indexOf('本 Episode 的临时会话'))
  assert.equal(JSON.parse(prompt.split('当前合法行动菜单：').at(-1)).find(row=>row.action==='participate_discussion').choices.length,3)
  if(mode==='read-only')return {action:'stop',stopReasonCode:'rest'}
  if(mode==='revoked')x.cfg.allowLifeSelectedDiscussion=false
  if(mode==='generation')x.bump()
  return {action:'participate_discussion',id,bvid:BV,discussionRef:mode==='forged'?'invented':offer.choices[1].ref}
 }).tick()
 assert.equal(checkedMenu,1,'model received and inspected the complete temporary menu');assert.equal(out.action,'resume_episode',JSON.stringify(out));assert.equal(x.sent.length,0,'delegation is not a send')
 const db=await readDB(dir)
 if(mode==='choose'){
  assert.equal(out.continuation.reason,'discussion-choice-delegated');assert.deepEqual(x.handoffs,['801']);assert.equal(db.lifeSelectedQueue.length,1);assert.equal(db.lifeSelectedQueue[0].rpid,'801');assert.equal(db.lifeSelectedQueue[0].lifeDiscussionChosen,true)
  assert.equal(x.receiptRefs.length,0);assert.match(db.lifeSelectedQueue[0].actionRef,/^[a-f0-9]{16}$/);assert.equal((await x.engine.poll()).sent,1);assert.deepEqual(x.receiptRefs,[{actionRef:db.lifeSelectedQueue[0].actionRef,accountUid:account}]);assert.equal(x.sent[0].rpid,'801');assert.equal(x.sent[0].incomingAt,undefined);assert.equal(x.calls[0].trigger,'scheduled');assert.equal((await x.engine.poll()).sent,0)
 }else{assert.deepEqual(x.handoffs,[]);assert.equal(db.lifeSelectedQueue.length,0);assert.equal((await x.engine.poll()).sent,0);assert.equal(x.calls.length,0)}
}))
test('旧阅读积压没有明确选择凭据，不重放；真实入站及既有未知事务保留',()=>fixture(async dir=>{
 const x=rig(dir);await x.engine.poll();const db=await readDB(dir)
 db.lifeSelectedQueue=comments.map(c=>({id:'comment:'+c.rpid,lifeSelectedHot:true,bvid:BV,accountUid:account,uid:c.mid,rpid:c.rpid,text:c.content,at:T,sourceId:'intention:'+x.id+':discussion'}));db.seen['comment:802']='uncertain'
 await writeFile(join(dir,'comment-interact-state.json'),JSON.stringify(db))
 x.inbound.push({user:{mid:123,uname:'观众'},item:{business_id:1,subject_id:987,source_id:'700',root_id:'777',uri:`https://www.bilibili.com/video/${BV}`,source_content:'你觉得如何？',source_time:T/1000}})
 assert.equal((await x.engine.poll()).sent,1);assert.equal(x.sent[0].rpid,'700');assert.equal(x.calls[0].trigger,'incoming')
 const after=await readDB(dir);assert.equal(after.lifeSelectedQueue.length,0);assert.equal(after.seen['comment:802'],'uncertain');assert.equal(after.seen['comment:800'],undefined);assert.equal(after.replyRecords.length,1)
}))
test('已明确选择的具体评论仍需原发送前真实目标复核，不会换目标发送',()=>fixture(async dir=>{
 const x=rig(dir);await x.engine.poll();const args={bvid:BV,comments,accountUid:account,sourceId:'intention:'+x.id+':discussion',isCurrent:()=>true}
 assert.equal((await x.engine.offerLifeSelectedDiscussion(args)).ok,false)
 assert.equal((await x.engine.offerLifeSelectedDiscussion({...args,selectedRpid:'999'})).ok,false)
 assert.equal((await x.engine.offerLifeSelectedDiscussion({...args,selectedRpid:'801'})).queued,1)
 assert.equal((await x.engine.offerLifeSelectedDiscussion({...args,selectedRpid:'801'})).queued,0)
 x.changeComments(comments.filter(c=>c.rpid!=='801'))
 assert.equal((await x.engine.poll()).sent,0);assert.equal(x.calls.length,0);assert.equal(x.sent.length,0)
}))
test('讨论选择只能绑定当前菜单具体引用，不能代替其他写入或附加正文',()=>{
 const id='a'.repeat(24),row={id,status:'inspected',selectedBvid:BV,selectedTitle:'作品',metadataAt:T,expiresAt:T+10000,nextAt:T,episodeSteps:2},discussionOffer={bvid:BV,choices:[{ref:'opaque-1',text:'公开话题'}],progress:{}}
 const menu=continuationMenu(row,{at:T,discussionOffer});const action={action:'participate_discussion',id,bvid:BV,discussionRef:'opaque-1'}
 assert.equal(parseContinuationDecision(JSON.stringify(action),menu).action,action.action)
 for(const extra of [{discussionRef:'wrong'},{bvid:'BV1abcdEFG13'},{text:'擅自指定正文'},{discussionRef:['opaque-1']},{action:'comment_video'}])assert.equal(parseContinuationDecision(JSON.stringify({...action,...extra}),menu).action,'stop')
 assert.equal(parseContinuationDecision(JSON.stringify(action),continuationMenu(row,{at:T})).action,'stop')
})

for(const mode of ['reply','stop','primary-revoked','forged','private-text','skip'])test('独立公开交流入口保持自愿、真实目标和发送前复核 '+mode,()=>fixture(async dir=>{
 const x=rig(dir);await x.engine.poll();let selected=0
 const primary=async(prompt,id)=>{
  const menu=JSON.parse(prompt.split('【本轮真正允许的动作和精确目标（这些只是候选，执行仍要后端重新核验）】\n').at(-1).split('\n')[0])
  const option=menu.find(row=>row.action==='socialize_public')
  assert.deepEqual(option.choices,[{id,title:'真实作品',bvid:BV,directions:['read-for-possible-reply'],discussionPreviouslyRead:false}])
  assert.ok(prompt.includes('公开交流：'));assert.equal(x.sent.length,0);assert.equal((await readDB(dir)).lifeSelectedQueue.length,0)
  if(mode==='primary-revoked')x.cfg.allowLifeSelectedDiscussion=false
  if(mode==='skip')return {action:'skip'}
  return {action:'socialize_public',id:mode==='forged'?'a'.repeat(24):id,...(mode==='private-text'?{text:'禁止直接发送'}:{})}
 }
 const out=await x.planner((offer,{id,prompt})=>{
  selected++;assert.ok(prompt.includes('【此刻想去公开交流】'));assert.equal(offer.choices.length,3)
  return mode==='stop'?{action:'stop'}:{action:'participate_discussion',id,bvid:BV,discussionRef:offer.choices[0].ref}
 },primary).tick()
 assert.equal(x.sent.length,0)
 if(mode==='reply'){
  assert.equal(out.action,'socialize_public',JSON.stringify(out));assert.equal(out.continuation.reason,'discussion-choice-delegated')
  assert.equal(selected,1);assert.deepEqual(x.handoffs,['800']);assert.equal((await x.engine.poll()).sent,1)
  assert.equal(x.sent[0].rpid,'800')
  const steps=x.trace.list().runs.flatMap(x=>x.steps),prepared=steps.find(s=>s.type==='candidate-detail'&&s.kind==='life-hot-discussion')
  assert.equal(prepared.code,'candidates-ready');assert.equal(prepared.candidateCount,3)
  assert.ok(steps.some(s=>s.type==='model-call'&&s.menuActions?.includes('participate_discussion')))
  assert.ok(steps.some(s=>s.type==='model-choice'&&s.action==='participate_discussion'))
  assert.ok(steps.some(s=>s.type==='action-result'&&s.result==='discussion-choice-delegated'))
  assert.doesNotMatch(JSON.stringify(steps),/这个音乐很好听|这个画面很有趣|真实作品/)
 }else{
  assert.equal(x.handoffs.length,0);assert.equal((await readDB(dir)).lifeSelectedQueue.length,0)
  assert.equal(selected,mode==='stop'?1:0);assert.equal((await x.engine.poll()).sent,0)
 }
}))
test('公开交流预览允许已读讨论复访但保留普通去重、可写、暂停及证据门禁',()=>{
 const row={id:'a'.repeat(24),status:'inspected',selectedBvid:BV,selectedTitle:'作品',metadataAt:T,expiresAt:T+10000,nextAt:T}
 const config={autoComment:true,commentDailyLimit:4,commentPerRound:1}
 const options={at:T,config,verifiedVisual:true,discussionAllowed:true}
 assert.deepEqual(publicSocialEpisodeDirections(row,options),['original-comment','read-for-possible-reply'])
 assert.deepEqual(publicSocialEpisodeDirections(row,{...options,verifiedVisual:false}),['read-for-possible-reply'])
 assert.deepEqual(publicSocialEpisodeDirections({...row,discussionReadBvids:[BV]},options),['original-comment','read-for-possible-reply'])
 assert.equal(continuationMenu({...row,discussionReadBvids:[BV]},{at:T}).some(x=>x.action==='inspect_video_discussion'),false)
 assert.deepEqual(publicSocialEpisodeDirections({...row,writeAftercare:'read-or-rest'},options),['read-for-possible-reply'])
 assert.deepEqual(publicSocialEpisodeDirections({...row,writeOutcomes:[{action:'comment_video',bvid:BV,status:'uncertain'}]},options),['read-for-possible-reply'])
 assert.deepEqual(publicSocialEpisodeDirections({...row,nextAt:T+10},options),[])
 assert.deepEqual(publicSocialEpisodeDirections({...row,episodeStatus:'review'},options),[])
 assert.deepEqual(publicSocialEpisodeDirections(row,{...options,config:{...config,autoComment:false},discussionAllowed:false}),[])
 assert.doesNotMatch(lifeDirectionContext([{action:'skip'}]),/公开交流/)
})

for(const elapsed of [13*3600_000,25*3600_000])test('普通公开社交跨日冷恢复保留真实来源和原元数据有效期 '+elapsed,()=>fixture(async dir=>{
 const x=rig(dir);await x.engine.poll()
 const menuFrom=prompt=>JSON.parse(prompt.split('【本轮真正允许的动作和精确目标（这些只是候选，执行仍要后端重新核验）】\n').at(-1).split('\n')[0])
 const initial=await x.planner(()=>assert.fail('skip must not read'),prompt=>{
  assert.ok(menuFrom(prompt).some(row=>row.action==='socialize_public'))
  return {action:'skip'}
 }).tick()
 assert.equal(initial.result,'voluntary-rest')
 assert.deepEqual(x.reads,[]);assert.deepEqual(x.handoffs,[])
 const next=T+elapsed
 x.reopen(next)
 const newComment={rpid:'803',mid:'336',content:'新的一天看到这段',time:next/1000}
 x.changeComments([newComment])
 const stillFresh=elapsed<24*3600_000
 const result=await x.planner((offer,{id})=>{
  assert.equal(stillFresh,true)
  assert.deepEqual(offer.choices.map(row=>row.text),[newComment.content])
  return {action:'participate_discussion',id,bvid:BV,discussionRef:offer.choices[0].ref}
 },(prompt,id)=>{
  const offered=menuFrom(prompt).find(row=>row.action==='socialize_public')
  if(!stillFresh){assert.equal(offered,undefined);return {action:'skip'}}
  assert.deepEqual(offered.choices,[{id,title:'真实作品',bvid:BV,directions:['read-for-possible-reply'],discussionPreviouslyRead:false}])
  return {action:'socialize_public',id}
 }).tick()
 if(stillFresh){
  assert.equal(result.continuation.reason,'discussion-choice-delegated')
  assert.deepEqual(x.reads,[BV]);assert.deepEqual(x.handoffs,['803'])
  assert.equal(x.sent.length,0)
  assert.equal((await x.engine.poll()).sent,1);assert.equal(x.sent[0].rpid,'803')
 }else{
  assert.equal(result.result,'voluntary-rest')
  assert.deepEqual(x.reads,[]);assert.deepEqual(x.handoffs,[]);assert.deepEqual(x.sent,[])
 }
}))

for(const mode of ['reply','stale-ref','revoked','ordinary','expired'])test('已读讨论跨日自主复访 '+mode,()=>fixture(async dir=>{
 const x=rig(dir);await x.engine.poll()
 const main=(_prompt,id)=>({action:'socialize_public',id})
 let previousRef
 const first=await x.planner((offer,{id})=>{
  previousRef=offer.choices[0].ref
  return {action:'participate_discussion',id,bvid:BV,discussionRef:previousRef}
 },main).tick()
 assert.equal(first.continuation.reason,'discussion-choice-delegated')
 assert.equal((await x.engine.poll()).sent,1)
 const next=T+(mode==='expired'?25:13)*3600_000
 x.reopen(next)
 const newComment={rpid:'803',mid:'336',content:'今天读到的新评论',time:next/1000}
 x.changeComments([comments[0],newComment])
 const result=await x.planner((offer,{id,prompt})=>{
  assert.equal(mode==='reply'||mode==='stale-ref',true)
  assert.ok(offer)
  assert.deepEqual(offer.choices.map(c=>c.text),[newComment.content])
  const menu=JSON.parse(prompt.split('当前合法行动菜单：').at(-1).split('\n')[0])
  assert.equal(menu.some(c=>c.action==='inspect_video_discussion'),false,'must not reread the same discussion in this decision')
  return {action:'participate_discussion',id,bvid:BV,discussionRef:mode==='stale-ref'?previousRef:offer.choices[0].ref}
 },(prompt,id)=>{
  const menu=JSON.parse(prompt.split('【本轮真正允许的动作和精确目标（这些只是候选，执行仍要后端重新核验）】\n').at(-1).split('\n')[0])
  const offered=menu.find(c=>c.action==='socialize_public')
  if(mode==='expired'){assert.equal(offered,undefined);return {action:'skip'}}
  assert.ok(offered)
  assert.deepEqual(offered.choices,[{id,title:'真实作品',bvid:BV,directions:['read-for-possible-reply'],discussionPreviouslyRead:true}])
  if(mode==='revoked')x.cfg.allowLifeSelectedDiscussion=false
  return {action:mode==='ordinary'?'resume_episode':'socialize_public',id}
 }).tick()
 if(mode==='reply'){
  assert.equal(result.continuation.reason,'discussion-choice-delegated');assert.deepEqual(x.handoffs,['800','803'])
  assert.equal((await x.engine.poll()).sent,1)
  assert.deepEqual(x.sent.map(s=>s.rpid),['800','803'])
 }else{
  assert.deepEqual(x.handoffs,['800']);assert.equal(x.sent.length,1)
  assert.equal((await x.engine.poll()).sent,0)
 }
 assert.equal(x.reads.length,['reply','stale-ref'].includes(mode)?2:1)
}))


test('instant thought can drive public social direction through real selected reply handoff with privacy',()=>fixture(async dir=>{
 const x=rig(dir,{thoughts:true});await x.engine.poll()
 const thought='刚才看过作品之后忽然好奇别人为什么更喜欢前一段'
 const result=await x.planner((offer,{id,prompt})=>{
  assert.ok(prompt.includes(thought));assert.ok(offer)
  const chosen=offer.choices.find(row=>row.text===comments[2].content)
  assert.ok(chosen);return {action:'participate_discussion',id,bvid:BV,discussionRef:chosen.ref}
 },(prompt,id)=>{assert.match(prompt,/"action":"socialize_public"/);return {action:'socialize_public',id,current_thought:thought}}).tick()
 assert.equal(result.action,'socialize_public',JSON.stringify(result));assert.equal(result.continuation.reason,'discussion-choice-delegated')
 assert.deepEqual(x.reads,[BV]);assert.deepEqual(x.handoffs,[comments[2].rpid]);assert.equal(x.sent.length,0)
 assert.deepEqual(x.life.retainedThoughts(SCOPE),[]);assert.doesNotMatch(JSON.stringify(await readDB(dir)),new RegExp(thought))
 assert.equal((await x.engine.poll()).sent,1);assert.equal(x.sent[0].rpid,comments[2].rpid)
 assert.doesNotMatch(JSON.stringify(x.calls),new RegExp(thought));assert.doesNotMatch(JSON.stringify(x.sent),new RegExp(thought))
}))


test('未核验 Session 时跨重启仅接续自愿保留和真实历史，旧即时想法与旧回复目标不恢复',()=>fixture(async dir=>{
 const x=rig(dir,{thoughts:true})
 await x.engine.poll()
 const fleeting='刚才一下想到窗外的风',retained='想以后听听别人怎样理解这段音乐'
 const menuFrom=prompt=>JSON.parse(prompt.split('【本轮真正允许的动作和精确目标（这些只是候选，执行仍要后端重新核验）】\n').at(-1).split('\n')[0])
 let oldRef
 const first=await x.planner((offer,{prompt})=>{
  assert.ok(prompt.includes(fleeting)&&prompt.includes(retained))
  oldRef=offer.choices[0].ref
  return {action:'stop',stopReasonCode:'rest'}
 },(prompt,id)=>{
  assert.deepEqual(menuFrom(prompt).find(row=>row.action==='socialize_public').choices,[{id,title:'真实作品',bvid:BV,directions:['read-for-possible-reply'],discussionPreviouslyRead:false}])
  return {action:'socialize_public',id,current_thought:fleeting,intention_updates:[{op:'retain',text:retained}]}
 }).tick()
 assert.equal(first.action,'socialize_public')
 assert.deepEqual(x.life.retainedThoughts(SCOPE).map(row=>row.text),[retained])
 assert.equal(x.sent.length,0);assert.deepEqual(x.handoffs,[])
 assert.doesNotMatch(JSON.stringify(x.trace.list()),new RegExp(fleeting+'|'+retained))
 // A freshly constructed Planner and comment engine reload the same ledger.
 // Prior reads are descriptive; only the newly verified read offers a ref.
 const next=T+13*3600_000,newComment={rpid:'803',mid:'336',content:'今天发现另一种理解',time:next/1000}
 x.reopen(next);x.changeComments([newComment])
 const resumed=await x.planner((offer,{id,prompt})=>{
  assert.match(prompt,new RegExp(retained));assert.doesNotMatch(prompt,new RegExp(fleeting))
  assert.deepEqual(offer.choices.map(row=>row.text),[newComment.content])
  assert.notEqual(offer.choices[0].ref,oldRef)
  return {action:'participate_discussion',id,bvid:BV,discussionRef:offer.choices[0].ref}
 },(prompt,id)=>{
  assert.match(prompt,new RegExp(retained));assert.doesNotMatch(prompt,new RegExp(fleeting))
  assert.match(prompt,/仅当选择 consider_inner_life 时，才可用已提供的准确 ID 修订/);assert.match(prompt,/其他选择仍只能自愿新增/)
  assert.deepEqual(menuFrom(prompt).find(row=>row.action==='socialize_public').choices,[{id,title:'真实作品',bvid:BV,directions:['read-for-possible-reply'],discussionPreviouslyRead:true}])
  assert.equal(x.reads.length,1);assert.equal(x.sent.length,0)
  return {action:'socialize_public',id}
 }).tick()
 assert.equal(resumed.continuation.reason,'discussion-choice-delegated')
 assert.deepEqual(x.handoffs,['803'])
 assert.equal((await x.engine.poll()).sent,1)
 assert.equal(x.sent[0].rpid,'803');assert.doesNotMatch(JSON.stringify(x.calls),new RegExp(fleeting+'|'+retained))
 assert.deepEqual(x.life.retainedThoughts(SCOPE).map(row=>row.text),[retained])
}))

test('同一核验账号与 Session 重启恢复当前想法，但其他 Session 不恢复',()=>fixture(async dir=>{
 let key='a'.repeat(64)
 const x=rig(dir,{thoughts:true,recoveryScope:()=>key})
 const thought='刚才想再听一次音乐'
 const initial=x.planner(()=>({action:'stop',stopReasonCode:'rest'}),(_prompt,id)=>({action:'socialize_public',id,current_thought:thought}))
 await initial.tick()
 assert.equal(initial.inspectInstantThought().text,thought)
 const restarted=x.planner(()=>({action:'stop',stopReasonCode:'rest'}))
 assert.equal(restarted.inspectInstantThought().text,thought)
 assert.equal(restarted.inspectInstantThought().receipt,'restored')
 key='b'.repeat(64)
 assert.notEqual(restarted.inspectInstantThought().text,thought)
 assert.notEqual(x.planner(()=>({action:'stop',stopReasonCode:'rest'})).inspectInstantThought().text,thought)
 assert.doesNotMatch(JSON.stringify(x.trace.list()),new RegExp(thought))
}))
