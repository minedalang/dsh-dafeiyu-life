import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createPrivateConversationExperiences,createPrivateDmReceiptHandoff} from '../lib/private-conversation-experiences.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createSocialSendTransaction} from '../lib/social-send-transaction.mjs'
import {createOwnerDmAgent} from '../lib/owner-dm-agent.mjs'
import {createDmAutoReply} from '../lib/dm-autoreply.mjs'

const A='a'.repeat(16),B='b'.repeat(16),U='123456',V='234567',T=Date.UTC(2026,11,19,10)
const direct=id=>({success:true,msg_key:id})
const manual=(id,uid=U)=>JSON.stringify({ok:true,action:'dm',receiver_uid:uid,receipt:direct(id)})
const tools=['bili_send_message','bili_send_message_manual','bili_reply_existing_dm_manual']
const quiet={warn(){},info(){}}
function fixture(t,{answer,observeOverride}={}){
 const dir=mkdtempSync(join(tmpdir(),'fish-receipt-handoff-'))
 let account=A,epoch=1,clock=T,blocked=false,role='friend',calls=0
 const common={dataDir:dir,getAccountTag:()=>account,getAccountEpoch:()=>epoch,now:()=>clock,logger:quiet}
 const gateway=createLifeMemoryGateway({...common,getConfig:()=>({mainSessionMemoryHalfLifeDays:30})})
 const coordinator=createLifeMemoryCoordinator({...common,memoryGateway:gateway,lifeReflection:{addEvents(){return {ok:true}}}})
 const getRole=()=>role
 const config=()=>({mainSessionMemoryEnabled:true})
 const worker=()=>createPrivateConversationExperiences({...common,getRole,getConfig:config,invokeModel:async prompt=>{
  calls++;const rows=JSON.parse(prompt.match(/<conversation_data>(\[.*?\])<\/conversation_data>/s)[1])
  return answer?answer(rows):JSON.stringify({experiences:[{kind:'reported',text:'鱼鱼在本次交流中表达了自己对绘画与创作方法的兴趣。',evidence:rows.map(x=>x.id)}]})
 },recordEvents:(...args)=>coordinator.recordEvents(...args),confirmPrivateBatch:x=>coordinator.confirmPrivateBatch(x)})
 let w=worker()
 const handoff=createPrivateDmReceiptHandoff({...common,getRole,accountReady:()=>!blocked,observe:args=>observeOverride?observeOverride(args,w):w.observe(args)})
 t.after(async()=>{await w.closeAndWait();coordinator.stop();gateway.close();rmSync(dir,{recursive:true,force:true})})
 return {dir,gateway,coordinator,handoff,get worker(){return w},restart:async()=>{await w.closeAndWait();w=worker()},
  scope:()=>account,setAccount:v=>{account=v;epoch++},changeEpoch:()=>epoch++,setRole:v=>role=v,block:()=>blocked=true,
  advance:ms=>clock+=ms,clock:()=>clock,calls:()=>calls,buffer:()=>JSON.parse(readFileSync(w.file,'utf8'))}
}

test('real text MCP envelopes from all production routes settle one physical DM, distinct keys retain same wording, restart preserves dedup',async t=>{
 const f=fixture(t),args={receiver_uid:U,text:'  我喜欢这幅画的颜色  '}
 const send=createSocialSendTransaction({dataDir:f.dir,getAccountTag:f.scope,now:f.clock})
 const result=await send.execute({channel:'dm',eventKey:'source:one',expectedScope:A},async()=>{
  const receipt=direct('physical-1')
  assert.equal((await f.handoff.forTool(tools[0],args)(receipt)).ok,true)
  // The receipt handoff completed before the caller receives the actual ACK.
  assert.equal(f.worker.status().pendingMessages,1)
  return {ok:true,receiptId:receipt.msg_key}
 })
 assert.equal(result.ok,true)
 for(const tool of tools.slice(1))assert.equal((await f.handoff.forTool(tool,args)(manual('physical-1'))).duplicate,true)
 await f.restart()
 assert.equal((await f.handoff.capture({uid:U}).record({receiptId:'physical-1',text:args.text,at:T})).duplicate,true)
 assert.equal((await f.handoff.forTool(tools[1],args)(manual('physical-2'))).ok,true)
 assert.equal(f.buffer().rows[0].turns.length,2);assert.ok(f.buffer().rows[0].turns.every(row=>row.text===args.text.trim()))
 await f.worker.markSettled({uid:U,role:'friend'})
 assert.equal((await f.worker.tick()).created,1)
 assert.equal(f.calls(),1)
 const rows=JSON.parse(readFileSync(f.gateway.file,'utf8')).episodes
 assert.equal(rows.length,1);assert.equal(rows[0].visibility,'friend-private');assert.equal(rows[0].subjectUid,U)
 assert.equal((await f.handoff.forTool(tools[0],args)(direct('physical-1'))).duplicate,true)
 assert.equal((await f.worker.tick()).processed,0)
 assert.equal(f.calls(),1)
})

test('mismatched, absent or unknown replies never write private text; unsupported image and read tools remain separate',async t=>{
 const f=fixture(t),args={receiver_uid:U,text:'不该记录的原文'}
 for(const row of [{success:false,msg_key:'wrong'}, {success:true},'invalid json',{success:true,msg_key:2**60}]){
  assert.equal((await f.handoff.forTool(tools[0],args)(row)).ok,false)
 }
 for(const row of [manual('other',V),JSON.stringify({ok:false,action:'dm',receiver_uid:U,receipt:direct('wrong')}),JSON.stringify({ok:true,action:'dm',receiver_uid:U,receipt:{success:false,msg_key:'wrong'}})]){
  assert.equal((await f.handoff.forTool(tools[1],args)(row)).ok,false)
 }
 assert.equal(f.handoff.forTool('bili_send_observation_image',args),null)
 assert.equal(f.handoff.forTool('bili_video_info',args),null)
 assert.equal(f.worker.status().pendingMessages,0)
})

for(const change of ['account','generation','role','blocked'])test('capture cannot move a returned receipt to a new privacy domain: '+change,async t=>{
 const f=fixture(t),deliver=f.handoff.forTool(tools[0],{receiver_uid:U,text:'原会话内容'})
 if(change==='account')f.setAccount(B)
 if(change==='generation')f.changeEpoch()
 if(change==='role')f.setRole('owner')
 if(change==='blocked')f.block()
 assert.equal((await deliver(direct('old-result'))).ok,false)
 assert.equal(f.worker.status().pendingMessages,0)
})

test('same receipt key in independent recipient/account scopes does not merge their experiences',async t=>{
 const f=fixture(t)
 for(const uid of [U,V])assert.equal((await f.handoff.forTool(tools[0],{receiver_uid:uid,text:'内容一样'})(direct('same-key'))).ok,true)
 f.setAccount(B);assert.equal((await f.handoff.forTool(tools[0],{receiver_uid:U,text:'内容一样'})(direct('same-key'))).ok,true)
 assert.equal(f.buffer().rows.length,3)
 assert.equal(new Set(f.buffer().rows.flatMap(r=>r.turns.map(t=>t.id))).size,3)
})

test('revoked role or old scope while append waits cannot reach private model; confirmed new receipt is not blocked by a slow extraction model',async t=>{
 let enter,release
 const entered=new Promise(r=>enter=r),hold=new Promise(r=>release=r)
 const f=fixture(t,{answer:async()=>{enter();await hold;return '{"experiences":[]}'}})
 const args={receiver_uid:U,text:'这次画作很有趣'}
 await f.handoff.forTool(tools[0],args)(direct('old'))
 await f.worker.markSettled({uid:U,role:'friend'})
 const extracting=f.worker.tick()
 try{
  await entered
  const fresh=await f.handoff.forTool(tools[0],args)(direct('new'))
  assert.equal(fresh.ok,true);assert.equal(f.buffer().rows.length,2,'claimed row must be immutable to new appends')
  f.setRole('stranger')
  assert.equal(f.handoff.forTool(tools[0],args),null)
 }finally{release();await extracting}
 assert.equal(f.calls(),1)
 await f.worker.tick()
 assert.equal(f.calls(),1,'the old friend scope is no longer readable by the model')
 assert.equal(f.buffer().rows.length,2)
})

test('role or account changes between receipt and buffer lock recheck prevent a stale append',async t=>{
 let go,entered
 const held=new Promise(r=>go=r),started=new Promise(r=>entered=r)
 const f=fixture(t,{observeOverride:async(args,w)=>{entered();await held;return w.observe(args)}})
 const received=f.handoff.forTool(tools[0],{receiver_uid:U,text:'旧正文'})(direct('late'))
 await started;f.setRole('owner');go()
 assert.equal((await received).ok,false)
 assert.equal(f.worker.status().pendingMessages,0)
})

test('buffer outage cannot change a real confirmed send receipt or trigger a retry',async t=>{
 const f=fixture(t,{observeOverride:()=>{throw Error('private body must not leak')}})
 const tx=createSocialSendTransaction({dataDir:f.dir,getAccountTag:f.scope,now:f.clock});let sends=0
 const execute=()=>tx.execute({channel:'dm',eventKey:'source:outage',expectedScope:A},async()=>{
  sends++;const receipt=direct('confirmed-key')
  assert.equal((await f.handoff.forTool(tools[0],{receiver_uid:U,text:'任何已发送的正文'})(receipt)).ok,false)
  return {ok:true,receiptId:receipt.msg_key}
 })
 assert.equal((await execute()).ok,true)
 assert.equal((await execute()).no_retry,true);assert.equal(sends,1)
 assert.equal(tx.inspect().channels.dm.confirmed,1)
})

test('owner inbound source and generation reach the private callback before an unrelated host context read',async t=>{
 const f=fixture(t);f.setRole('owner');let observed=0,models=0
 const agent=createOwnerDmAgent({dataDir:f.dir,now:f.clock,getAccountTag:f.scope,getAccountEpoch:()=>1,
  getConfig:()=>({masterEnabled:true,dmWatch:true,dmOwnerUid:U,ownerDmAgentEnabled:true,ownerDmAgentReadMainContext:true}),
  onPrivateExperience:async e=>{assert.equal(e.accountTag,A);assert.equal(e.accountEpoch,1);observed++
   for(const row of e.messages)await f.worker.observe({uid:U,role:'owner',eventId:row.eventId,text:row.text,at:row.at,expectedAccountTag:e.accountTag})},
  readMainContext:async()=>{assert.equal(observed,1);assert.equal(f.worker.status().pendingMessages,1);throw Error('host offline')},
  invokeModel:async()=>{models++;return '{"action":"skip"}'},executeRead:async()=>assert.fail(),executeWrite:async()=>assert.fail(),
  send:async()=>assert.fail('failed host read should not send in fixture'),logger:quiet})
 agent.primeInbox([])
 await agent.processMessage({incoming:true,senderUid:U,messageId:'actual-inbound',timestampMs:T,text:'我很喜欢这幅画'})
 assert.equal(observed,1);assert.equal(models,0)
 assert.equal(f.worker.status().pendingMessages,1)
})

test('historical confirmed delivery uses the actual bubble time and cannot revive expired private plaintext',async t=>{
 const f=fixture(t)
 const received=f.handoff.capture({uid:U})
 f.advance(48*60*60_000)
 assert.equal((await received.record({receiptId:'expired-delivery',text:'过期的原文',at:T})).ok,false)
 assert.equal(f.worker.status().pendingMessages,0)
 assert.equal((await received.record({receiptId:'current-delivery',text:'近期的确认原文',at:f.clock()})).ok,true)
 assert.equal(f.worker.status().pendingMessages,1)
})

test('one verified inbound message stays one private experience across owner/friend routing, restart and original visibility',async t=>{
 const f=fixture(t),m={uid:U,eventId:U+':9007199254740993123',direction:'incoming',text:'今天聊到了画作和创作方法',at:T}
 assert.equal((await f.worker.observe({...m,role:'friend'})).ok,true)
 await f.worker.markSettled({uid:U,role:'friend'})
 assert.equal((await f.worker.tick()).created,1)
 assert.equal(f.calls(),1)
 await f.restart()
 f.setRole('owner')
 // Both production incoming projections use the same authenticated Bilibili
 // uid:message-key. A role change is not a new physical incoming receipt.
 assert.equal((await f.worker.observe({...m,role:'friend'})).ok,false)
 assert.equal((await f.worker.observe({...m,role:'owner'})).duplicate,true)
 assert.equal(f.worker.status().pendingMessages,0)
 assert.equal((await f.worker.tick()).processed,0)
 assert.equal(f.calls(),1)
 let episodes=JSON.parse(readFileSync(f.gateway.file,'utf8')).episodes
 assert.equal(episodes.length,1)
 assert.equal(episodes[0].visibility,'friend-private')
 assert.equal(episodes[0].subjectUid,U)
 // The same text in a genuinely distinct receipt must still be admitted.
 assert.equal((await f.worker.observe({...m,eventId:U+':9007199254740993124',role:'owner'})).ok,true)
 await f.worker.markSettled({uid:U,role:'owner'})
 assert.equal((await f.worker.tick()).created,1)
 episodes=JSON.parse(readFileSync(f.gateway.file,'utf8')).episodes
 assert.equal(episodes.length,2)
 assert.equal(episodes.filter(x=>x.visibility==='owner-private').length,1)
 assert.equal(episodes.filter(x=>x.visibility==='friend-private').length,1)
})

test('pending inbound receipt cannot be reclassified through a role change; distinct directions, UIDs and accounts stay independent',async t=>{
 const f=fixture(t),m={uid:U,eventId:U+':exact-old-incoming',direction:'incoming',text:'相同文字不代表相同收件事实',at:T}
 f.setRole('owner')
 assert.equal((await f.worker.observe({...m,role:'owner'})).ok,true)
 f.setRole('friend');await f.restart()
 assert.equal((await f.worker.observe({...m,role:'friend'})).duplicate,true)
 const original=f.buffer().rows
 assert.equal(original.length,1);assert.equal(original[0].role,'owner')
 await f.worker.markSettled({uid:U,role:'friend'})
 assert.equal((await f.worker.tick()).processed,0)
 assert.equal(f.calls(),0)
 // Exact source identity includes direction, recipient and account. The old
 // pending record never changes visibility or leaks into a different model.
 assert.equal((await f.worker.observe({...m,role:'friend',direction:'outgoing'})).ok,true)
 assert.equal((await f.worker.observe({...m,role:'friend',uid:V})).ok,true)
 f.setAccount(B)
 assert.equal((await f.worker.observe({...m,role:'friend'})).ok,true)
 assert.equal(f.buffer().rows.length,4)
 assert.equal(new Set(f.buffer().rows.flatMap(r=>r.turns.map(turn=>turn.id))).size,4)
})

test('actual ordinary inbox and owner-agent callbacks converge on the same existing physical incoming identity',async t=>{
 const f=fixture(t),inbox=[],result=[]
 const incoming={senderUid:U,messageId:U+':9007199254740993125',incoming:true,timestampMs:T,text:'今天尝试了不同的绘画方法'}
 const engine=createDmAutoReply({dataDir:f.dir,now:f.clock,selfUid:'999',logger:quiet,
  getConfig:()=>({enabled:true,whitelist:[U],strangerEnabled:false}),
  fetchIncoming:async()=>inbox,
  canSendDm:()=>({allowed:false,reason:'fixture-read-only'}),
  onIncoming:async row=>{result.push(await f.worker.observe({uid:row.uid,role:'friend',direction:'incoming',eventId:row.messageId,text:row.text,at:row.time}))},
  generateReply:async()=>assert.fail('no reply permitted'),send:async()=>assert.fail('no platform send')})
 assert.equal((await engine.poll()).initialized,true)
 inbox.push(incoming)
 assert.equal((await engine.poll()).sent,0)
 assert.equal(result.length,1);assert.equal(result[0].ok,true)
 await f.worker.markSettled({uid:U,role:'friend'})
 assert.equal((await f.worker.tick()).created,1)
 await f.restart();f.setRole('owner')
 const agent=createOwnerDmAgent({dataDir:f.dir,now:f.clock,getAccountTag:f.scope,getAccountEpoch:()=>1,
  getConfig:()=>({masterEnabled:true,dmWatch:true,dmOwnerUid:U,ownerDmAgentEnabled:true,ownerDmAgentReadMainContext:true}),
  onPrivateExperience:async e=>{for(const m of e.messages)result.push(await f.worker.observe({uid:e.uid,role:'owner',direction:'incoming',eventId:m.eventId,text:m.text,at:m.at,expectedAccountTag:e.accountTag}))},
  readMainContext:async()=>{throw Error('fixture host not available')},
  invokeModel:async()=>assert.fail('no host model'),executeRead:async()=>assert.fail('no platform read'),executeWrite:async()=>assert.fail('no platform write'),send:async()=>assert.fail('no platform send'),logger:quiet})
 agent.primeInbox([])
 await agent.processMessage(incoming)
 assert.equal(result.length,2)
 assert.equal(result[1].duplicate,true)
 assert.equal(f.worker.status().pendingMessages,0)
 assert.equal(f.calls(),1)
 assert.equal(JSON.parse(readFileSync(f.gateway.file,'utf8')).episodes.length,1)
})
