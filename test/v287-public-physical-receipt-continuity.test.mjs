import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {publicCommentReceiptProof,confirmedPublicCommentProof,publicCommentWordsEvent,confirmedCommentWords,confirmedDmLinkProofs,verifiedLifeActionEvent,verifiedDynamicPostProof} from '../lib/life-action-memory.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createPrivateDmReceiptHandoff} from '../lib/private-conversation-experiences.mjs'
import {liveConfirmedVideoShares,selectedHistoricalShare,verifiedShareMemoryEvents} from '../lib/confirmed-video-share.mjs'
import {createDailyDynamic} from '../lib/daily-dynamic.mjs'
import {collectLocalLifeEvents} from '../lib/local-life-source.mjs'
const A='a'.repeat(16),B='b'.repeat(16),U='12345',V='23456',BV='BV1abc234567',D='1234567890123456789',R='12345678901234567890'
const T=Date.now(),words='我喜欢这段视频里面真实的音乐表达',url='https://www.bilibili.com/video/'+BV
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'physical-life-'));let account=A,epoch=0,clock=T,enabled=true
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,getConfig:()=>({mainSessionMemoryEnabled:enabled,mainSessionMemoryHalfLifeDays:7}),now:()=>clock})
 const coordinator=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:gateway,getAccountTag:()=>account,lifeReflection:{addEvents:()=>({ok:true})},now:()=>clock})
 t.after(()=>{coordinator.stop();gateway.close();rmSync(dir,{recursive:true,force:true})})
 return {dir,gateway,coordinator,scope:()=>account,epoch:()=>epoch,swap:()=>{account=B;epoch++},advance:ms=>clock+=ms,disable:()=>enabled=false,record:proof=>coordinator.recordEvents([verifiedLifeActionEvent(proof)],{reflect:false}),rows:()=>JSON.parse(readFileSync(gateway.file,'utf8')).episodes}
}
test('direct, manual and independent video read-back share a physical comment key, not the body or intention',async t=>{
 const f=fixture(t),args={bvid:BV,aid:0,rpid:0},row={success:true,rpid_str:R,receipt_bvid:BV,receipt_text:words}
 const manual={ok:true,action:'comment',bvid:BV,receipt:row}
 const p=confirmedPublicCommentProof({tool:'bili_reply',args,row,accountTag:A,at:T})
 const q=confirmedPublicCommentProof({tool:'bili_reply_manual',args,row:manual,accountTag:A,at:T+1})
 const b=publicCommentReceiptProof({accountTag:A,bvid:BV,receiptId:R,at:T})
 assert.equal(verifiedLifeActionEvent(p).key,verifiedLifeActionEvent(q).key)
 assert.equal(verifiedLifeActionEvent(p).key,verifiedLifeActionEvent(b).key)
 assert.equal(confirmedCommentWords('bili_reply_manual',manual),words)
 for(const proof of [p,q,b]){
  assert.equal((await f.record(proof)).admitted,true)
  assert.equal((await f.coordinator.recordEvents([publicCommentWordsEvent(proof,words)],{reflect:true})).admitted,true)
 }
 assert.equal(f.rows().filter(e=>e.kind==='action').length,1)
 assert.equal(f.rows().filter(e=>e.kind==='comment').length,1)
 const different=publicCommentReceiptProof({accountTag:A,bvid:BV,receiptId:'98765',at:T})
 await f.record(different);assert.equal(f.rows().filter(e=>e.kind==='action').length,2)
 assert.equal(f.gateway.currentPublicReceiptActionEvent(verifiedLifeActionEvent(q),{isCurrent:()=>true}).at,T)
 for(const [a,r] of [[{...args,aid:1},{...row,receipt_bvid:undefined}],[args,{...row,success:false}],[args,{success:true,rpid:2**60}],[args,{...row,receipt_bvid:'BV1abc234568'}]])
  assert.equal(confirmedPublicCommentProof({tool:'bili_reply',args:a,row:r,accountTag:A,at:T}),null)
 assert.equal(confirmedPublicCommentProof({tool:'bili_reply_manual',args,row:{...manual,bvid:'BV1abc234568'},accountTag:A}),null)
 f.swap();assert.equal(f.gateway.currentPublicReceiptActionEvent(verifiedLifeActionEvent(q),{isCurrent:()=>true}),null)
})
test('dynamic inbox and manual reply use exact outgoing identity; invalid target cannot become public words',async t=>{
 const f=fixture(t),args={dynamic_id:D,target_rpid:'123',root:'123'}
 const p=confirmedPublicCommentProof({tool:'bili_dynamic_reply_inbox',args,row:{ok:true,dynamicId:D,rpid:R,receipt_text:words},accountTag:A,at:T})
 const q=confirmedPublicCommentProof({tool:'bili_dynamic_comment_manual',args,row:{ok:true,action:'dynamic-reply',dynamicId:D,sentRpid:R,targetRpid:'123',root:'123',receipt_text:words},accountTag:A,at:T})
 assert.ok(p&&q);assert.equal(verifiedLifeActionEvent(p).key,verifiedLifeActionEvent(q).key)
 assert.equal(publicCommentWordsEvent(p,words).reply,true)
 assert.equal(confirmedPublicCommentProof({tool:'bili_dynamic_reply_inbox',args,row:{ok:true,dynamicId:'123456',rpid:R},accountTag:A}),null)
 for(const proof of [p,q])await f.coordinator.recordEvents([publicCommentWordsEvent(proof,words)],{reflect:true})
 assert.equal(f.gateway.publicSocialEvidence().length,1)
 assert.equal(f.gateway.publicSocialEvidence()[0].dynamicId,D)
})
test('actual DM handoff records only literal links, recovers same receipt without ledger or private text, scope/role gates remain',async t=>{
 const f=fixture(t);let role='friend',observed=0
 const handoff=createPrivateDmReceiptHandoff({getAccountTag:f.scope,getAccountEpoch:f.epoch,getRole:()=>role,accountReady:()=>true,now:()=>T,
  observe:async()=>{observed++;return {ok:true}},onConfirmedText:async({isCurrent,...args})=>{
   for(const proof of confirmedDmLinkProofs(args))await f.coordinator.recordEvents([verifiedLifeActionEvent(proof)],{isCurrent,reflect:false})
  }})
 const args={receiver_uid:U,text:'我的私密理由不应进入行动经历 '+url},ack={success:true,msg_key:'real-one'}
 await handoff.forTool('bili_send_message',args)(ack)
 await handoff.capture({uid:U}).record({receiptId:'real-one',text:args.text,at:T})
 assert.equal(observed,2);assert.equal(f.rows().length,1);assert.ok(!JSON.stringify(f.rows()).includes('我的私密理由'))
 assert.deepEqual(confirmedDmLinkProofs({accountTag:A,uid:U,receiptId:'x',text:'https://other.example/video/'+BV+' '+url+'suffix'}),[])
 const get=(uid=U)=>liveConfirmedVideoShares(f.dir,{uid,accountTag:A,now:T,readDelivered:()=>f.gateway.currentDeliveredVideoLinks({accountTag:A,recipientUid:uid,isCurrent:()=>role==='friend'})})
 const share=get();assert.equal(share.items[0].url,url);assert.equal(selectedHistoricalShare(share,share.items[0].id).bvid,BV)
 assert.equal(get(V),null)
 role='stranger';assert.equal(selectedHistoricalShare(share,share.items[0].id),null)
 role='friend';f.disable();assert.equal(get(),null)
 f.swap();assert.equal(get(),null)
})
test('published dynamic becomes a public memory only after independent readback, retries local projection without platform write/read',async t=>{
 const f=fixture(t),file=join(f.dir,'daily-dynamic','drafts.json');mkdirSync(join(f.dir,'daily-dynamic'))
 writeFileSync(file,JSON.stringify({drafts:[{id:'draft-one',day:new Date(T).toISOString().slice(0,10),text:words,status:'published',dynamicId:D,accountTag:A}]}))
 let reads=0,memory=0,cues=0
 const inst=createDailyDynamic({dataDir:f.dir,getConfig:()=>({masterEnabled:true,dailyDynamicEnabled:true,accountTag:A}),getPublicVideos:()=>[],invokeModel:async()=>'',publish:()=>{throw Error('must not publish')},now:()=>T,getAccountEpoch:f.epoch,
  verifyPublished:async()=>{reads++;return {verified:true,source:'platform-read-after-write'}},
  onVerifiedPublished:()=>{cues++;return true},onVerifiedMemory:async row=>{if(++memory===1)throw Error('local failure');return (await f.record(verifiedDynamicPostProof(row))).admitted}})
 assert.equal(f.rows().length,0)
 await inst.verifyPending();assert.equal(f.rows().length,0)
 await inst.verifyPending();await inst.verifyPending()
 assert.equal(reads,1);assert.equal(cues,1);assert.equal(memory,2)
 assert.equal(JSON.parse(readFileSync(file,'utf8')).drafts[0].lifeMemoryRecorded,true)
 assert.equal(f.gateway.publicSocialEvidence()[0].type,'public_dynamic')
 assert.equal(f.gateway.publicSocialEvidence()[0].ownText,words)
 assert.equal(verifiedDynamicPostProof({accountTag:A,dynamicId:D,text:words}),null)
})
test('new production share ledger with no physical receipt cannot create a backfilled share',t=>{
 const f=fixture(t),item={id:'life-share:'+U+':'+BV,uid:U,bvid:BV,accountTag:A,type:'interest-share',status:'sent',sentAt:T,text:url,physicalLinkFact:true}
 writeFileSync(join(f.dir,'social-intentions.json'),JSON.stringify({version:1,items:[item],sent:[{id:item.id,uid:U,accountTag:A,at:T}]}))
 assert.deepEqual(verifiedShareMemoryEvents(f.dir,{accountTag:A,now:T}),[])
})

test('selection-only records never reach the coordinator; an owner observation keeps its original watch key',async t=>{
 const f=fixture(t),d=new Date(T),day=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
 const picked={bvid:BV,day,picked:true,title:'音乐作品',observedAt:T}
 assert.deepEqual(collectLocalLifeEvents({watched:[picked],now:T}),[])
 const skip=await f.coordinator.recordEvents([{kind:'watch',key:'watch:'+day+':'+BV,bvid:BV,day,accountTag:A,title:'仅入选'}]);assert.equal(skip.skipped,'selection-only');assert.equal(skip.admitted,false)
 const events=collectLocalLifeEvents({watched:[{...picked,picked:false,status:'主人指定观看'}],now:T})
 assert.equal(events[0].key,'watch:'+day+':'+BV)
 const rows=events.map(e=>({...e,accountTag:A}))
 assert.equal((await f.coordinator.recordEvents(rows,{reflect:true})).admitted,true)
 assert.equal(f.rows()[0].accountTag,A)
 assert.equal(f.rows()[0].kind,'watch')
})
test('a reply encounter and the physical outbound comment expose one actual own-word example',async t=>{
 const f=fixture(t),incoming='34567',uid=U
 await f.coordinator.recordEvents([{kind:'social',key:'social:'+uid+':'+BV+':'+incoming,accountTag:A,bvid:BV,actorUid:uid,text:'请问这段音乐是什么风格？',at:T}],{reflect:true})
 const proof=publicCommentReceiptProof({accountTag:A,bvid:BV,receiptId:R,reply:true,at:T})
 await f.coordinator.recordEvents([publicCommentWordsEvent(proof,words)],{reflect:true})
 assert.equal(f.gateway.recordSocialReply({actorUid:uid,bvid:BV,incomingRpid:incoming,sentRpid:R,text:words,at:T}).ok,true)
 assert.equal(f.gateway.publicSocialEvidence().filter(x=>x.ownText===words).length,1)
 assert.equal(f.rows().filter(x=>x.kind==='social').length,1)
})
