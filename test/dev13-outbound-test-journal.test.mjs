import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,writeFile,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createOutboundTestJournal,OUTBOUND_TEST_MARKER,outboundTestBlocked} from '../lib/outbound-test-journal.mjs'
import {createDmAutoReply} from '../lib/dm-autoreply.mjs'
import {createCommentInteract} from '../lib/comment-interact.mjs'
import {createSocialSendTransaction} from '../lib/social-send-transaction.mjs'
const logger={warn(){},error(){}}
const NOW=1_800_000_000_000
async function home(t){const dir=await mkdtemp(join(tmpdir(),'dev13-outbound-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir}

test('test marker refuses real JS social reservation before creating any production transaction',async t=>{
  const dir=await home(t),tx=createSocialSendTransaction({dataDir:dir,getAccountTag:()=> 'a'.repeat(16)})
  let calls=0;const send=async()=>{calls++;return {ok:true,receiptId:'verified-platform-id'}}
  assert.equal(outboundTestBlocked(dir),false)
  await writeFile(join(dir,OUTBOUND_TEST_MARKER),'development fixture')
  for(const channel of ['dm','comment']){
    const receipt=await tx.execute({channel,eventKey:'source:1'},send)
    assert.equal(receipt.reason,'outbound-test-blocked');assert.equal(receipt.ok,false);assert.equal(receipt.notAttempted,true);assert.equal(receipt.platformAttempted,false)
  }
  assert.equal(calls,0);assert.deepEqual(await readdir(dir),[OUTBOUND_TEST_MARKER])
  await rm(join(dir,OUTBOUND_TEST_MARKER));assert.equal((await tx.execute({channel:'dm',eventKey:'source:1'},send)).ok,true);assert.equal(calls,1)
})

test('DM processor generates test replies and silence without consuming production messages or sending',async t=>{
  const dir=await home(t),inbox=[];let calls=0,sendCalls=0,confirmed=0,scanSettled=0,account='999',action='reply'
  const params={dataDir:dir,selfUid:()=>account,now:()=>NOW,logger,getConfig:()=>({enabled:true,strangerEnabled:false,whitelist:['200'],whitelistCooldownSeconds:0,p6Enabled:true,p6MaxBubbles:2}),fetchIncoming:async()=>inbox,
    generateReply:async()=>{calls++;return action==='reply'?{action:'reply',messages:['测试回复一','测试回复二']}:{action:'skip',messages:[]}},send:async()=>{sendCalls++;return {ok:true,receiptId:'real-fixture'}},onConfirmedMessage:async()=>{confirmed++},onScanSettled:async()=>{scanSettled++}}
  const prod=createDmAutoReply(params);await prod.poll()
  const file=join(dir,'dm-autoreply-state.json'),before=await readFile(file,'utf8')
  const outboundTest=createOutboundTestJournal({dataDir:dir,accountUid:'999',now:()=>NOW}),agent=createDmAutoReply({...params,outboundTest});await agent.poll();const scanBefore=scanSettled
  inbox.push({senderUid:'200',messageId:'real-message-1',timestampMs:NOW,text:'你好',incoming:true})
  assert.equal((await agent.poll()).sent,0);assert.equal(calls,1);assert.equal(sendCalls,0);assert.equal(confirmed,0);assert.equal(scanSettled,scanBefore)
  assert.equal(await readFile(file,'utf8'),before)
  assert.deepEqual(outboundTest.snapshot().map(x=>({action:x.action,messages:x.messages,productionHandled:x.productionHandled})),[{action:'reply',messages:['测试回复一','测试回复二'],productionHandled:false}])
  await createDmAutoReply({...params,outboundTest}).poll();assert.equal(calls,1,'test-only seen state survives processor recreation')
  action='skip';inbox.push({senderUid:'200',messageId:'real-message-2',timestampMs:NOW,text:'再聊聊',incoming:true})
  await agent.poll();assert.equal(calls,2);assert.equal(outboundTest.snapshot().at(-1).action,'skip');assert.equal(await readFile(file,'utf8'),before)
  account='888';assert.equal((await agent.poll()).skipped,'outbound-test-account-changed');assert.equal(calls,2)
  account='999';action='reply';assert.equal((await prod.poll()).sent,2,'normal processor may make a fresh decision, not replay a simulated draft');assert.equal(sendCalls,2)
})

test('comment and @ processing keeps production dedupe and send attempts untouched',async t=>{
  const dir=await home(t),replies=[],mentions=[];let generated=0,sendCalls=0,observations=0,account='999',action='reply'
  const bv='BV1ignA6REjB',payload=(id,content)=>({id,at_time:Math.floor(NOW/1000),reply_time:Math.floor(NOW/1000),user:{mid:'200',nickname:'测试用户'},item:{business_id:1,subject_id:'777',source_id:String(id+500),root_id:'888',target_id:'888',source_content:content,uri:`https://www.bilibili.com/video/${bv}`,at_details:[{mid:'999'}]}})
  const params={dataDir:dir,selfUid:()=>account,now:()=>NOW,logger,getConfig:()=>({watchReplies:true,watchAt:true,replyAt:true,replyPerPoll:5,replyPerDay:20,globalDailyLimit:100,ownTopPerUser:10,p6Comment:true,p6At:true}),getOwnComments:()=>({top:['888'],nested:[]}),getNotifications:async()=>({data:{items:replies}}),getAtNotifications:async()=>({at:{code:0,data:{items:mentions}}}),getVideoContext:async()=>({usable:true,text:'真实视频夹具'}),onIncoming:async()=>{observations++},generateReply:async()=>{generated++;return action==='reply'?{action:'reply',messages:['你好呀']}:{action:'skip',messages:[]}},send:async()=>{sendCalls++;return {ok:true,rpid:'777777'}}}
  const prod=createCommentInteract(params);await prod.poll()
  const file=join(dir,'comment-interact-state.json'),before=await readFile(file,'utf8'),outboundTest=createOutboundTestJournal({dataDir:dir,accountUid:'999',now:()=>NOW}),agent=createCommentInteract({...params,outboundTest});await agent.poll()
  replies.push(payload(1,'普通评论'));mentions.push(payload(2,'@大肥鱼 蓝色的'))
  const res=await agent.poll();assert.equal(res.sent,0);assert.equal(generated,2);assert.equal(sendCalls,0);assert.equal(observations,0);assert.equal(await readFile(file,'utf8'),before)
  assert.deepEqual(outboundTest.snapshot().map(x=>x.channel).sort(),['at','comment']);assert.ok(outboundTest.snapshot().every(x=>x.platformAttempted===false&&x.productionHandled===false))
  const shadow=JSON.parse(await readFile(join(outboundTest.stateDir,'comment-interact-state.json'),'utf8'));assert.equal(shadow.sent.length,0);assert.equal(shadow.sendAttempts.length,0)
  await createCommentInteract({...params,outboundTest}).poll();assert.equal(generated,2)
  action='skip';mentions.push(payload(3,'@大肥鱼 再见'));await agent.poll();assert.equal(outboundTest.snapshot().at(-1).action,'skip');assert.equal(await readFile(file,'utf8'),before)
  account='888';assert.equal((await agent.poll()).skipped,'outbound-test-account-changed')
})

// Exercise the actual shared social model pipeline, not a fake success from
// the production send adapter. The model provider itself is an offline fixture.
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {createSocialContextAssembler} from '../lib/social-context-assembler.mjs'
import {outboundTestScope} from '../lib/outbound-test-journal.mjs'

const modelRows=prompt=>JSON.parse(prompt.slice(prompt.lastIndexOf('消息：')+'消息：'.length))
const sourceRequest=(kind='dm',uid='200',threadKey=`${kind}:${uid}`)=>({kind,uid,role:'friend',threadKey,trigger:'incoming',messageId:'actual-2',text:'继续聊天',socialAutonomy:true,canSkip:true,canReply:true,allowTodoIntake:true})

test('temporary conversation is scoped to journal, account, actor and channel/thread and is not confirmed history',async t=>{
  const dir=await home(t),journal=createOutboundTestJournal({dataDir:dir,accountUid:'999',now:()=>NOW})
  journal.record({account:'999',channel:'dm',sourceIds:['200:1'],action:'reply',messages:['只有测试的草稿'],actorUid:'200',threadKey:'dm:200',incoming:['第一条真实来信']})
  const request=journal.modelRequest('999','dm',sourceRequest())
  assert.deepEqual(outboundTestScope(request).context,[{incoming:['第一条真实来信'],action:'reply',messages:['只有测试的草稿'],at:NOW,delivered:false}])
  assert.equal(outboundTestScope(JSON.parse(JSON.stringify(request))),null,'JSON cannot create a trusted test capability')
  assert.equal(outboundTestScope({...request,uid:'201'}),null)
  assert.equal(outboundTestScope(journal.modelRequest('999','dm',sourceRequest('dm','201'))).context.length,0)
  assert.equal(outboundTestScope(journal.modelRequest('999','comment',sourceRequest('comment'))).context.length,0)
  assert.equal(outboundTestScope(journal.modelRequest('999','dm',sourceRequest('dm','200','different-thread'))).context.length,0)
  assert.throws(()=>journal.modelRequest('888','dm',sourceRequest()),/scope/)
  const newSession=createOutboundTestJournal({dataDir:dir,accountUid:'999',now:()=>NOW})
  assert.equal(outboundTestScope(newSession.modelRequest('999','dm',sourceRequest())).context.length,0)
})

test('real shared batcher reads formal memory but never writes test mood, social todo or recall telemetry; production stays normal',async t=>{
  const dir=await home(t),journal=createOutboundTestJournal({dataDir:dir,accountUid:'999',now:()=>NOW})
  const calls={reads:0,recalls:0,emotions:0,emotionContexts:0,todos:0},prompts=[],personaModes=[]
  const policy={actor:()=>({role:'friend'}),memoryScope:()=> 'public',canViewIdentity:()=>true,canViewRelationship:()=>true}
  const assembler=createSocialContextAssembler({requireVoluntaryReads:true,policy,getAccountTag:()=> 'a'.repeat(16),
    memoryRetriever:{contextualVisualRecall:async()=>[],socialContextAsync:async()=>{calls.reads++;return '生产正式记忆证据'}},
    onVisualRecall:()=>calls.recalls++,logger})
  const batcher=createInteractionBatcher({delayMs:0,requireVoluntaryReads:true,logger,
    getPersona:(_rows,options)=>{personaModes.push(options?.simulation===true);return '同一肥鱼人格'},
    prepareContexts:(rows,options)=>assembler.batch(rows,options),
    loadRequestedContexts:async(rows,requestedByIndex)=>assembler.batch(rows.map(row=>({...row,deferRecallObservation:true})),{mode:'compact',requestedByIndex}),
    onEmotion:()=>{calls.emotions++;return {ok:true,at:NOW}},onEmotionContext:()=>calls.emotionContexts++,
    invoke:async prompt=>{const rows=modelRows(prompt);prompts.push(rows);return JSON.stringify({items:rows.map(row=>row.memoryContext?{id:row.id,action:'reply',messages:['自然回复'],mood:'curious',intensity:2,todoDisposition:'none',futureReadCommitment:false}:{id:row.id,action:'skip',reply:'',contextRequests:['memory'],recallQueries:['以前的事']})})}})
  t.after(()=>batcher.closeAndWait())
  journal.record({account:'999',channel:'dm',sourceIds:['200:1'],action:'reply',messages:['未送达的测试草稿'],actorUid:'200',threadKey:'dm:200',incoming:['模拟阶段的真实来信']})
  const req={...sourceRequest(),onTodoProposal:async()=>{calls.todos++;return {ok:true}}}
  const result=await batcher.generate(journal.modelRequest('999','dm',req))
  assert.equal(result.action,'reply');assert.deepEqual(result.messages,['自然回复']);assert.equal(result.mood,'curious')
  assert.deepEqual(calls,{reads:1,recalls:0,emotions:0,emotionContexts:0,todos:0})
  assert.equal(prompts[0][0].outboundTestContext.priorUnsentDecisions[0].messages[0],'未送达的测试草稿')
  assert.equal(prompts[1][0].memoryContext,'生产正式记忆证据');assert.equal(prompts[1][0].outboundTestContext.platformDelivery,false)
  assert.equal(prompts[1][0].history.length,0)
  const production=await batcher.generate(req)
  assert.equal(production.action,'reply');assert.deepEqual(production.messages,['自然回复'])
  assert.deepEqual(calls,{reads:2,recalls:1,emotions:1,emotionContexts:1,todos:1})
  assert.ok(prompts.slice(2).every(rows=>rows.every(row=>!Object.hasOwn(row,'outboundTestContext'))))
  assert.ok(personaModes.includes(true)&&personaModes.includes(false))
})

test('mixed queued production and simulation of same UID are different model batches, and public tests cannot see DM test history',async t=>{
  const dir=await home(t),journal=createOutboundTestJournal({dataDir:dir,accountUid:'999',now:()=>NOW}),prompts=[]
  journal.record({account:'999',channel:'dm',sourceIds:['200:1'],action:'reply',messages:['私密测试正文'],actorUid:'200',threadKey:'dm:200',incoming:['私密测试输入']})
  let emotions=0
  const batcher=createInteractionBatcher({delayMs:5,batchSize:4,getPersona:()=>'同一肥鱼人格',logger,onEmotion:()=>{emotions++;return {ok:true,at:NOW}},
    invoke:async prompt=>{const rows=modelRows(prompt);prompts.push(rows);return JSON.stringify({items:rows.map(row=>({id:row.id,action:'skip',mood:'calm',intensity:1,todoDisposition:'none',futureReadCommitment:false}))})}})
  t.after(()=>batcher.closeAndWait())
  const req=sourceRequest(),comment=sourceRequest('comment')
  await Promise.all([batcher.generate(journal.modelRequest('999','dm',req)),batcher.generate(req),batcher.generate(journal.modelRequest('999','at',comment))])
  assert.equal(prompts.length,3);assert.ok(prompts.every(rows=>rows.length===1));assert.equal(emotions,1)
  assert.equal(prompts[0][0].outboundTestContext.priorUnsentDecisions[0].messages[0],'私密测试正文')
  assert.equal(prompts[1][0].outboundTestContext,undefined)
  assert.deepEqual(prompts[2][0].outboundTestContext.priorUnsentDecisions,[])
})

// Real cursor, FIFO, inbox collector and processors: the only stubs are the
// platform read/write adapters and the model provider. No test read settles a
// production cursor; a later production poll can still see the same message.
import {createDmPollCursor} from '../lib/dm-poll-cursor.mjs'
import {createDmDetailQueue} from '../lib/dm-detail-queue.mjs'
import {collectDmInbox} from '../lib/dm-inbox.mjs'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'
import {createNotificationSentinelState} from '../lib/notification-sentinel-state.mjs'

test('simulated DM scan commits only its own cursor and FIFO; production can independently process the real message',async t=>{
  const dir=await home(t);let clock=NOW,generated=0,sent=0,reads=0
  const cursor=createDmPollCursor({dataDir:dir,now:()=>clock}),detailQueue=createDmDetailQueue({dataDir:dir,now:()=>clock}),session={uid:'200',lastTs:clock,unread:0},messages=[]
  const testJournal=createOutboundTestJournal({dataDir:dir,accountUid:'999',now:()=>clock})
  const params={dataDir:dir,selfUid:'999',now:()=>clock,logger,getConfig:()=>({enabled:true,whitelist:['200'],p6Enabled:true,whitelistCooldownSeconds:0}),
    fetchIncoming:async(options,readState)=>{
      assert.equal(Boolean(options.fastUid),false)
      const active=readState||{cursor,detailQueue};active.cursor.discard()
      return collectDmInbox({sessions:[session],ownUid:'999',whitelist:['200'],now:()=>clock,shouldRead:active.cursor.shouldRead,onRead:active.cursor.observed,detailQueue:active.detailQueue,readConversation:async()=>{reads++;return messages},logger})
    },onScanSettled:()=>cursor.commit(),generateReply:async()=>{generated++;return {action:'reply',messages:['测试或正式决策']}},send:async()=>{sent++;return {ok:true,receiptId:'fixture'}}}
  const prod=createDmAutoReply(params),sim=createDmAutoReply({...params,outboundTest:testJournal})
  await prod.poll();await sim.poll()
  const cursorBefore=await readFile(join(dir,'dm-poll-cursor.json'),'utf8'),queueBefore=await readFile(join(dir,'dm-detail-queue.json'),'utf8'),dmBefore=await readFile(join(dir,'dm-autoreply-state.json'),'utf8')
  clock+=1000;session.lastTs=clock;session.unread=1;messages.push({fromMe:false,key:'new-1',ts:clock,kind:1,text:'真实新私信'})
  await sim.poll();assert.equal(generated,1);assert.equal(sent,0)
  assert.equal(await readFile(join(dir,'dm-poll-cursor.json'),'utf8'),cursorBefore)
  assert.equal(await readFile(join(dir,'dm-detail-queue.json'),'utf8'),queueBefore)
  assert.equal(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'),dmBefore)
  assert.equal(testJournal.dmReadState.cursor.shouldRead(session),false);assert.equal(cursor.shouldRead(session),true)
  const before=reads;await sim.poll();assert.equal(reads,before,'unchanged simulated cursor prevents a repeated detail read')
  await prod.poll();assert.equal(generated,2);assert.equal(sent,1);assert.equal(cursor.shouldRead(session),false)
})

test('test scheduler retains production discovery obligations before acknowledging push; only test details settle',async t=>{
  const dir=await home(t);let clock=NOW,tag='a'.repeat(16),generation=1,acks=0,dmCalls=0,commentCalls=0,reads=0
  const getAccountTag=()=>tag,now=()=>clock,getAccountGeneration=()=>generation
  const production=createNotificationSentinelState({dataDir:dir,getAccountTag,now})
  const dm={followUnread:0,unfollowUnread:0,dustbinUnread:0},social={mode:'split',replyCount:0,atCount:0,likeCount:0}
  production.recordReceiveBatch({dm,social});production.markDmDetailSuccess();production.markSocialDetailSuccess(['replies','mentions'])
  const before=production.status(),journal=createOutboundTestJournal({dataDir:dir,accountUid:'999',now})
  const testState=createNotificationSentinelState({dataDir:journal.stateDir,getAccountTag,now})
  clock+=1000
  let receipt=true
  const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag,getAccountGeneration,now,logger,outboundTest:journal,
    getConfig:()=>({masterEnabled:true,dmWatch:true,commentWatchReplies:true,commentAtEnabled:true}),
    dm:{poll:async()=>{dmCalls++;return {ok:true,sent:0}}},comments:{poll:async()=>{commentCalls++;return {ok:true,sent:0}}},
    readPrivateUnread:async()=>{reads++;return dm},readSocialUnread:async()=>{reads++;return social},
    getNotificationSource:()=>scope=>({accountTag:scope.tag,generation:scope.generation,dm:{mode:'push',snapshot:receipt?dm:null},social:{mode:'push',snapshot:receipt?social:null},hints:{dm:receipt,replies:receipt,mentions:receipt},acknowledge:()=>{
      assert.equal(production.status().dm.pending,true);assert.deepEqual(production.status().social.pendingCategories,['replies','mentions']);acks++;receipt=false
    }})})
  t.after(()=>scheduler.closeAndWait());scheduler.start()
  for(let i=0;i<100&&scheduler.status().working;i++)await new Promise(r=>setTimeout(r,5))
  assert.equal(dmCalls,1);assert.equal(commentCalls,1);assert.equal(reads,0);assert.equal(acks,1)
  assert.equal(testState.status().dm.pending,false);assert.deepEqual(testState.status().social.pendingCategories,[])
  const pending=production.status();assert.equal(pending.dm.lastDetailAt,before.dm.lastDetailAt);assert.deepEqual(pending.social.lastDetailAt,before.social.lastDetailAt)
  assert.equal(pending.dm.deferredSince,clock);assert.deepEqual(pending.social.deferredSince,{replies:clock,mentions:clock})
  const boundary=clock;clock+=1000;await scheduler.tick();assert.equal(production.status().dm.deferredSince,boundary)
  generation++;receipt=true;await scheduler.tick();assert.equal(dmCalls,1);assert.equal(commentCalls,1);assert.equal(acks,2,'old generation cannot acknowledge new receipt')
  await scheduler.closeAndWait()
  // A new production scheduler, not a second simultaneous scheduler, now
  // owns the original pending obligations and receives the earliest boundary.
  const resumed=[]
  const live=createInteractionScheduler({dataDir:dir,getAccountTag,getAccountGeneration,now,logger,getConfig:()=>({masterEnabled:true,dmWatch:true,commentWatchReplies:true,commentAtEnabled:true}),
    dm:{poll:async opts=>{resumed.push(['dm',opts]);return {ok:true}}},comments:{poll:async opts=>{resumed.push(['social',opts]);return {ok:true}}}})
  t.after(()=>live.closeAndWait());live.start();for(let i=0;i<100&&live.status().working;i++)await new Promise(r=>setTimeout(r,5))
  assert.deepEqual(resumed,[['dm',{deferredSince:boundary}],['social',{notifications:true,mentions:true,top:false,deferredSince:{replies:boundary,mentions:boundary}}]])
  assert.equal(production.status().dm.pending,false);assert.deepEqual(production.status().social.pendingCategories,[])
})

test('corrupt production notification ledger prevents simulated reads and push acknowledgements',async t=>{
  const dir=await home(t),tag='a'.repeat(16),journal=createOutboundTestJournal({dataDir:dir,accountUid:'999',now:()=>NOW})
  const production=createNotificationSentinelState({dataDir:dir,getAccountTag:()=>tag,now:()=>NOW})
  await writeFile(production.fileForCurrentAccount(),'corrupt ledger')
  let calls=0,errors=0
  const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=>tag,now:()=>NOW,outboundTest:journal,
    getConfig:()=>({masterEnabled:true,dmWatch:true,commentWatchReplies:true,commentAtEnabled:true}),
    dm:{poll:async()=>{calls++}},comments:{poll:async()=>{calls++}},getNotificationSource:()=>{calls++;return null},
    readPrivateUnread:async()=>{calls++},readSocialUnread:async()=>{calls++},logger:{error:()=>errors++}})
  t.after(()=>scheduler.closeAndWait());scheduler.start();await scheduler.closeAndWait()
  assert.equal(calls,0);assert.equal(errors,1);assert.equal(await readFile(production.fileForCurrentAccount(),'utf8'),'corrupt ledger')
})
