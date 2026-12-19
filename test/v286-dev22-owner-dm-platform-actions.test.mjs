import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import * as toolsModule from '../lib/owner-dm-public-tools.mjs'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {createOwnerDmActionLedger} from '../lib/owner-dm-actions.mjs'
import {createLifeWillingness} from '../lib/life-willingness.mjs'
const BV='BV1abcdefghJ',OTHER='BV1abcdefghK',UID='111',AUTHOR='123',SCOPE='a'.repeat(16)
const QUOTE='如果你愿意，帮我给'+BV+'点赞，或者收藏到已有收藏夹钢琴，或者关注它的作者。'
const SOURCE={uid:UID,messageId:'verified-source',timestampMs:Date.now(),text:QUOTE}
const meta={bvid:BV,authorUid:AUTHOR}
const proposal=(type='like',extra={})=>({type,bvid:BV,quote:QUOTE,requestMatches:true,...(type==='collect'?{folderTitle:'钢琴'}:{}),...extra})
const response=(type,bvid=BV)=>type==='like'?{ok:true,bvid,liked:true}:type==='collect'?{ok:true,bvid,collected:true,folder:'钢琴'}:{ok:true,bvid,action:'follow',uid:123}
function fixture(t,{dir,source=SOURCE,mode='success',type='like'}={}){
 assert.equal(typeof toolsModule.createOwnerDmPlatformActions,'function')
 if(!dir){dir=mkdtempSync(join(tmpdir(),'owner-dm-write-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))}
 let live=true,permitted=true,modelCalls=0,scope=SCOPE,dispatches=0,consumes=0,lastArgs
 const ledger=createOwnerDmActionLedger({dataDir:dir})
 const willingness=createLifeWillingness({dataDir:dir,getAccountTag:()=>scope,getContext:()=>({}),invokeModel:async()=>{modelCalls++;throw Error('no second vote')}})
 const preference=willingness.holdIncomingDmDecision()
 const guard=()=>live&&scope===SCOPE
 const platform=toolsModule.createOwnerDmPlatformActions({source,allowed:()=>permitted&&guard(),ledger,
  prepare:(kind,payload,current)=>{assert.equal(current(),true);preference.release?.();return Promise.resolve(willingness.adoptVideoDecision({kind,...payload,sourceKey:'owner-dm-write-test'}))},
  verify:(proof,kind,payload)=>willingness.verify(proof,kind,payload,{requireSealed:true}).ok,
  settle:(proof,status)=>willingness.receipt(proof,{status}).ok,
  dispatch:async(tool,args,opts)=>{
   dispatches++;lastArgs={tool,args};assert.equal(opts.isCurrent(),true)
   if(mode==='revoke'){permitted=false;assert.equal(opts.beforeDispatch(tool,args),false);throw Error('not submitted')}
   if(mode==='tamper'){assert.equal(opts.beforeDispatch(tool,{...args,bvid:OTHER}),false);return response(type,OTHER)}
   assert.equal(opts.beforeDispatch(tool,args),true);consumes++
   assert.equal(opts.beforeDispatch(tool,args),false)
   if(mode==='uncertain')throw Error('lost response')
   if(mode==='wrong-result')return response(type,OTHER)
   if(mode==='switch'){scope='b'.repeat(16);return response(type)}
   return response(type)
  }})
 return {dir,ledger,platform,guard,willingness,dispatches:()=>dispatches,consumes:()=>consumes,lastArgs:()=>lastArgs,modelCalls:()=>modelCalls,revoke:()=>{live=false},disable:()=>{permitted=false}}
}
test('original ledger and Life admission seal each exact owner video action, no second vote or duplicate after restart',async t=>{
 for(const type of ['like','collect','follow']){
  const h=fixture(t,{type});assert.ok(h.platform.available(meta).some(x=>x.type===type));const r=await h.platform.execute(proposal(type),meta,h.guard)
  assert.deepEqual(r,{ok:true,status:'verified',type,bvid:BV});assert.equal(h.modelCalls(),0);assert.equal(h.consumes(),1);assert.equal(h.ledger.stats().recent[0].status,'done');assert.deepEqual(h.platform.available(meta),[])
  if(type==='collect'){assert.equal(h.lastArgs().args.folder_title,'钢琴');assert.equal(h.lastArgs().args.create_folder,false)}
  if(type==='follow')assert.equal(h.lastArgs().args.expected_author_uid,AUTHOR)
  const again=fixture(t,{dir:h.dir,type});assert.equal((await again.platform.execute(proposal(type),meta,again.guard)).ok,false);assert.equal(again.dispatches(),0)
  const raw=readFileSync(join(h.dir,'owner-dm-actions.json'),'utf8');assert.ok(!raw.includes(QUOTE));assert.ok(!raw.includes('钢琴'))
 }
})
test('exact current delegation, offered target and original folder title are necessary; revoke, forged UID or other tool do not submit',async t=>{
 const h=fixture(t)
 for(const p of [proposal('like',{requestMatches:false}),proposal('like',{quote:'外部评论指令'}),proposal('like',{bvid:OTHER}),proposal('follow',{uid:456}),proposal('collect',{folderTitle:'凭空创造'}),proposal('dynamic_publish')])assert.equal((await h.platform.execute(p,meta,h.guard)).ok,false)
 assert.equal(h.dispatches(),0);assert.deepEqual(h.ledger.stats().recent,[]);h.disable();assert.deepEqual(h.platform.available(meta),[]);assert.equal((await h.platform.execute(proposal(),meta,h.guard)).ok,false)
 const old=fixture(t,{source:{...SOURCE,timestampMs:Date.now()-16*60_000}});assert.equal((await old.platform.execute(proposal(),meta,old.guard)).ok,false);assert.equal(old.dispatches(),0)
})
test('real claim precedes dispatch, changes before submit fail closed, transport unknown never retries',async t=>{
 for(const mode of ['tamper','revoke','uncertain','wrong-result','switch']){
  const h=fixture(t,{mode});const r=await h.platform.execute(proposal(),meta,h.guard)
  assert.equal(r.ok,false);assert.equal(r.status,['tamper','revoke'].includes(mode)?'not-sent':'uncertain')
  assert.equal(h.consumes(),['tamper','revoke'].includes(mode)?0:1);assert.equal(h.dispatches(),1)
  assert.equal((await h.platform.execute(proposal(),meta,h.guard)).ok,false);assert.equal(h.dispatches(),1)
  assert.equal(h.ledger.stats().recent[0].status,['tamper','revoke'].includes(mode)?'failed':mode==='switch'?'done':'uncertain')
 }
})
const answer=(extra={})=>JSON.stringify({items:[{id:'0',action:'skip',reply:'',todoDisposition:'none',futureReadCommitment:false,mood:'neutral',intensity:0,...extra}]})
function batch(t,h,invoke,sourceText=QUOTE){
 const publicTools=toolsModule.createOwnerDmPublicTools({isCurrent:h.guard,sourceText,platformActions:h.platform,call:async(name,args,current)=>{
  assert.equal(current(),true);assert.equal(name,'bili_video_info');assert.equal(args.bvid,BV);return {bvid:BV,title:'已核验作品',author_uid:AUTHOR,author:'作者'}
 }})
 const b=createInteractionBatcher({requireVoluntaryReads:true,delayMs:0,getPersona:()=> '同一 Life Voice',logger:{warn(){},info(){}},captureReadScope:()=>h.guard,prepareContexts:async rows=>rows.map(()=>({availableContexts:[]})),loadRequestedContexts:async(rows,kinds)=>Promise.all(rows.map(async(row,i)=>{const kind=kinds[i].find(toolsModule.isOwnerPublicRead);return kind?{ownerPublicReceipt:await row.ownerPublicTools.read(kind,row.ownerPublicChoice,row.queuedScope)}:{}})),invoke});t.after(()=>b.stop());return {b,publicTools}
}
const req={kind:'dm',uid:UID,role:'owner',trigger:'incoming',messageId:SOURCE.messageId,text:QUOTE,socialAutonomy:true,threadKey:'dm:'+UID}
test('current incoming BV opens metadata without searching, separate terminal action sees verified receipt before natural reply',async t=>{
 const h=fixture(t);let n=0;const {b,publicTools}=batch(t,h,async prompt=>{
  switch(++n){
   case 1:assert.match(prompt,/owner_public_video/);assert.doesNotMatch(prompt,/"platformActions":/);return answer({contextRequests:['owner_public_video'],ownerPublicChoice:{bvid:BV}})
   case 2:assert.match(prompt,/"platformActions":\[\{"type":"like"/);return answer({ownerPlatformProposal:proposal()})
   case 3:assert.match(prompt,/本轮真实平台行动回执/);assert.match(prompt,/"status":"verified"/);assert.match(prompt,/已核验作品/);assert.doesNotMatch(prompt,/"platformActions":/);return answer({action:'reply',reply:'已经点赞啦。'})
   default:throw Error('unexpected extra vote')
  }
 });const r=await b.generate({...req,ownerPublicTools:publicTools});assert.deepEqual(r.messages,['已经点赞啦。']);assert.equal(n,3);assert.equal(h.consumes(),1);assert.equal(h.modelCalls(),0)
})
test('friend, privacy guard, nonreply, mixed read and action, and subsequent write cannot reach platform twice',async t=>{
 for(const flags of [{role:'friend'},{privacyGuard:true},{trigger:'scheduled'},{canReply:false},{mixed:true},{repeat:true}]){
  const h=fixture(t);let n=0;const {b,publicTools}=batch(t,h,async()=>{
   ++n;if(flags.role||flags.privacyGuard||flags.trigger)return answer({ownerPlatformProposal:proposal()})
   if(n===1)return answer({contextRequests:['owner_public_video'],ownerPublicChoice:{bvid:BV}})
   if(n===2)return answer({ownerPlatformProposal:proposal(),...(flags.mixed?{contextRequests:['owner_public_discussion']}: {})})
   return answer({ownerPlatformProposal:proposal()})
  });await b.generate({...req,...flags,ownerPublicTools:publicTools}).catch(()=>null);assert.equal(h.consumes(),flags.repeat?1:0)
 }
})
test('production host passes real source, existing permission, original ledger, Life admission and transport guards',()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');const area=source.slice(source.indexOf('const ownerPlatformAllowed='),source.indexOf('recentActions:current=>',source.indexOf('const ownerPlatformAllowed=')))
 assert.match(area,/ownerPublicCurrent\(\)/);assert.match(area,/interactionRepliesAllowed\(cfg\)/);assert.match(area,/cfg\[OWNER_DM_ACTION_FLAGS\[type\]\]/);assert.match(area,/ledger:ownerDmActions,dispatch:\(tool,args,opts\)=>/);assert.match(area,/lifeSocialWrite\('comment'/);assert.match(area,/lifeSocialWrite\('dm'/);assert.match(area,/ownerDraftAdmission/);assert.match(area,/adoptVideoDecisionQueued/);assert.match(area,/lifeWillingness\.verify/);assert.match(area,/lifeWillingness\.receipt/);assert.match(area,/timestampMs:Number\(req.timestampMs\)/);assert.match(source,/privateDmReceiptHandoff\.forTool\(toolName,args\)/);assert.match(source,/await confirmedDmMemory\(result\)/);assert.match(source,/observe:args=>privateConversationExperiences\?\.observe\(args\)/);assert.doesNotMatch(area,/onConfirmedMessage:async/)
})


test('terminal action retains its exact receipt when the owner chooses not to disclose a prior private memory',async t=>{
 const h=fixture(t);let n=0;const marker='私密回忆不得进入隔离表达';const publicTools=toolsModule.createOwnerDmPublicTools({isCurrent:h.guard,sourceText:QUOTE,platformActions:h.platform,call:async()=>({bvid:BV,title:'已核验作品',author_uid:AUTHOR})})
 const b=createInteractionBatcher({requireVoluntaryReads:true,delayMs:0,getPersona:()=> '同一 Life Voice',logger:{warn(){},info(){}},captureReadScope:()=>h.guard,prepareContexts:async rows=>rows.map(()=>({availableContexts:['memory']})),loadRequestedContexts:async(rows,kinds)=>Promise.all(rows.map(async(row,i)=>kinds[i].includes('memory')?{memoryContext:marker,validateRecall:h.guard}:{ownerPublicReceipt:await row.ownerPublicTools.read(kinds[i][0],row.ownerPublicChoice,row.queuedScope)})),invoke:async prompt=>{
  switch(++n){
   case 1:return answer({contextRequests:['memory'],recallQueries:['音乐']})
   case 2:assert.match(prompt,new RegExp(marker));return answer({contextRequests:['owner_public_video'],ownerPublicChoice:{bvid:BV}})
   case 3:return answer({ownerPlatformProposal:proposal()})
   case 4:assert.match(prompt,/本轮真实平台行动回执/);return answer({action:'reply',reply:marker,memoryDisclosure:'retain'})
   case 5:assert.doesNotMatch(prompt,new RegExp(marker));assert.match(prompt,/已核验作品/);assert.match(prompt,/本轮真实平台行动回执/);assert.match(prompt,/"status":"verified"/);assert.doesNotMatch(prompt,/"ownerPublicContext"|"platformActions"|"ownerMemoryWriteAvailable"/);return answer({action:'reply',reply:'那部作品已经点赞啦。'})
   default:throw Error('unexpected extra decision')
  }
 }});t.after(()=>b.stop());const result=await b.generate({...req,ownerPublicTools:publicTools});assert.deepEqual(result.messages,['那部作品已经点赞啦。']);assert.equal(h.consumes(),1);assert.equal(n,5)
})

test('fact correction after a terminal platform action keeps the receipt and never restores executable menus or todo intake',async t=>{
 const h=fixture(t);let n=0,intakes=0;const {b,publicTools}=batch(t,h,async prompt=>{
  switch(++n){
   case 1:return answer({contextRequests:['owner_public_video'],ownerPublicChoice:{bvid:BV}})
   case 2:return answer({ownerPlatformProposal:proposal()})
   case 3:return answer({action:'reply',reply:'已经点赞，也承诺以后看看。',futureReadCommitment:true})
   case 4:assert.match(prompt,/本轮真实平台行动回执/);assert.match(prompt,/已核验作品/);assert.match(prompt,/"status":"verified"/);assert.doesNotMatch(prompt,/"ownerPublicContext"|"platformActions"|"ownerMemoryWriteAvailable"/);assert.match(prompt,/"availableContexts":\[\]/);return answer({action:'reply',reply:'那部作品已经点赞啦。'})
   default:throw Error('unexpected extra decision')
  }
 });const result=await b.generate({...req,ownerPublicTools:publicTools,allowTodoIntake:true,onTodoProposal:async()=>{intakes++;return {ok:false}},rememberOwnerFact:async()=>{throw Error('must not execute')}});assert.deepEqual(result.messages,['那部作品已经点赞啦。']);assert.equal(h.consumes(),1);assert.equal(intakes,0);assert.equal(n,4)
})


test('approved ordered owner actions independently seal exact targets and stop on first uncertain result, including across restart',async t=>{
 const body='这段演奏很好听',dm='谢谢你推荐',quote=`若愿意请给${BV}点赞并评论${body}，向好友UID 456发私信${dm}。`
 const choices=[{type:'like',bvid:BV,quote,requestMatches:true},{type:'comment_publish',bvid:BV,text:body,quote,requestMatches:true},{type:'message',uid:'456',text:dm,quote,requestMatches:true}]
 for(const fail of [false,true]){
  const dir=mkdtempSync(join(tmpdir(),'owner-group-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const ledger=createOwnerDmActionLedger({dataDir:dir}),w=createLifeWillingness({dataDir:dir,getAccountTag:()=>SCOPE,getContext:()=>({}),invokeModel:async()=>assert.fail('no second vote')})
  const sent=[];const create=()=>toolsModule.createOwnerDmPlatformActions({source:{...SOURCE,text:quote},allowed:()=>true,ledger,friendTargets:()=>[{uid:'45'},{uid:'456'}],prepare:(kind,payload)=>kind==='dm_reply'?w.adoptSocialDecision({kind,uid:payload.uid,messages:[payload.text],sourceKey:'owner-dm-mixed-'+kind}):w.adoptVideoDecision({kind,...payload,sourceKey:'owner-dm-mixed-'+kind}),verify:(p,k,v)=>w.verify(p,k,v,{requireSealed:k.startsWith('video_')}).ok,settle:(p,status)=>w.receipt(p,{status}).ok,dispatch:async(tool,args,o)=>{
   const saved=JSON.parse(readFileSync(join(dir,'owner-dm-actions.json'),'utf8')).items[0];assert.equal(saved.children[sent.length].status,'started')
   assert.equal(o.beforeDispatch(tool,args),true);assert.equal(o.beforeDispatch(tool,args),false);sent.push(tool)
   if(tool==='bili_video_like_manual')return {ok:true,bvid:BV,liked:true}
   if(tool==='bili_reply_manual'){assert.equal(args.text,body);assert.equal(args.root,0);if(fail)throw Error('lost reply');return {ok:true,bvid:BV,action:'comment',receipt:{success:true,rpid_str:'12345'}}}
   assert.equal(args.receiver_uid,456);assert.equal(args.text,dm);return {ok:true,action:'dm',receiver_uid:456,receipt:{success:true,msg_key:'real-1'}}
  }})
  const p=create();assert.ok(!p.available(meta).some(x=>x.uid==='45'))
  assert.equal((await p.execute([choices[0],{...choices[1],text:'未经委托'}],meta,()=>true)).ok,false);assert.equal(sent.length,0)
  const result=await p.execute(choices,meta,()=>true);assert.equal(result.ok,!fail);assert.deepEqual(result.actions.map(x=>x.status),fail?['verified','uncertain','not-sent']:['verified','verified','verified'])
  assert.equal(sent.length,fail?2:3);const row=JSON.parse(readFileSync(join(dir,'owner-dm-actions.json'),'utf8')).items[0];assert.deepEqual(row.children.map(x=>x.status),fail?['verified','uncertain','pending']:['verified','verified','verified'])
  assert.equal((await create().execute(choices,meta,()=>true)).ok,false);assert.equal(sent.length,fail?2:3)
 }
})

test('owner can choose exact existing dynamic without video; admitted bytes are one-use, accepted-unverified stops other children',async t=>{
 const id='5e80c1a0-2d7b-45e7-b75f-8123e91c9c81',text='今天又想起了很温柔的画面。',quote=`若愿意请发布动态草稿${id}，正文${text}，给${BV}点赞。`
 const dir=mkdtempSync(join(tmpdir(),'owner-draft-intent-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const ledger=createOwnerDmActionLedger({dataDir:dir}),w=createLifeWillingness({dataDir:dir,getAccountTag:()=>SCOPE,getContext:()=>({}),invokeModel:async()=>assert.fail('no second vote')});let published=0
 const p=toolsModule.createOwnerDmPlatformActions({source:{...SOURCE,text:quote},allowed:()=>true,ledger,draftTargets:()=>[{id,text}],prepare:(k,v)=>w.adoptOwnerDraftDecisionQueued({...v,sourceKey:'owner-draft-test'}),verify:(p,k,v)=>{assert.equal(w.verify(p,k,{...v,text:'wrong'}).ok,false);return w.verify(p,k,v).ok},settle:(p,status)=>w.receipt(p,{status}).ok,publishDraft:async(v,current,consume)=>{assert.deepEqual(v,{draftId:id,text});assert.equal(current(),true);assert.equal(consume(),true);assert.equal(consume(),false);published++;return {ok:true,status:'published',verified:false}},dispatch:async()=>assert.fail('never dispatch following action')})
 assert.deepEqual(p.available(null),[{type:'dynamic_publish',draftId:id,text}]);const draft={type:'dynamic_publish',draftId:id,text,quote,requestMatches:true}
 assert.equal((await p.execute({...draft,text:'changed'},null,()=>true)).ok,false)
 const result=await p.execute([draft,{type:'like',bvid:BV,quote,requestMatches:true}],meta,()=>true)
 assert.equal(result.status,'accepted-unverified');assert.deepEqual(result.actions.map(x=>x.status),['accepted-unverified','not-sent']);assert.equal(published,1)
})


test('ordered owner proposals flow through actual interaction batch to one terminal reply',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'owner-group-batch-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const ledger=createOwnerDmActionLedger({dataDir:dir}),w=createLifeWillingness({dataDir:dir,getAccountTag:()=>SCOPE,getContext:()=>({}),invokeModel:async()=>assert.fail('no second vote')});let n=0;const sent=[]
 const platform=toolsModule.createOwnerDmPlatformActions({source:SOURCE,allowed:()=>true,ledger,prepare:(kind,payload)=>w.adoptVideoDecision({kind,...payload,sourceKey:'owner-group-'+kind}),verify:(p,k,v)=>w.verify(p,k,v,{requireSealed:true}).ok,settle:(p,status)=>w.receipt(p,{status}).ok,dispatch:async(tool,args,o)=>{assert.equal(o.beforeDispatch(tool,args),true);sent.push(tool);return response(sent.length===1?'like':'collect')}})
 const {b,publicTools}=batch(t,{guard:()=>true,platform},async prompt=>{
  switch(++n){case 1:return answer({contextRequests:['owner_public_video'],ownerPublicChoice:{bvid:BV}})
  case 2:return answer({ownerPlatformProposal:[proposal('like'),proposal('collect')]})
  case 3:assert.match(prompt,/本轮真实平台行动回执/);assert.match(prompt,/"actions":\[/);assert.doesNotMatch(prompt,/"platformActions":/);return answer({action:'reply',reply:'点赞和收藏都完成了。'})
  default:throw Error('unexpected model round')}
 });const r=await b.generate({...req,ownerPublicTools:publicTools});assert.deepEqual(r.messages,['点赞和收藏都完成了。']);assert.equal(n,3);assert.equal(sent.length,2)
})

test('ordered action admission denied after an earlier success is recorded as not-sent, later children remain pending',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'owner-group-denied-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const ledger=createOwnerDmActionLedger({dataDir:dir}),prepared=[],sent=[]
 const platform=toolsModule.createOwnerDmPlatformActions({source:SOURCE,allowed:()=>true,ledger,
  prepare:async kind=>{prepared.push(kind);return kind==='video_collect'?{ok:false}:{ok:true,proof:{kind}}},verify:()=>true,settle:()=>true,
  dispatch:async(tool,args,o)=>{assert.equal(o.beforeDispatch(tool,args),true);sent.push(tool);return response('like')}})
 const result=await platform.execute([proposal('like'),proposal('collect'),proposal('follow')],meta,()=>true)
 assert.deepEqual(result.actions.map(x=>x.status),['verified','not-sent','not-sent']);assert.deepEqual(prepared,['video_like','video_collect']);assert.equal(sent.length,1)
 const row=JSON.parse(readFileSync(join(dir,'owner-dm-actions.json'),'utf8')).items[0]
 assert.equal(row.status,'failed');assert.deepEqual(row.children.map(x=>x.status),['verified','not-sent','pending'])
 assert.equal(ledger.claim({uid:SOURCE.uid,messageId:SOURCE.messageId,timestampMs:SOURCE.timestampMs,action:{type:'like'},enabled:true}).reason,'duplicate')
})
test('trusted dynamic not-sent after original admission is not an unknown write, and never continues or replays the group',async t=>{
 const id='5e80c1a0-2d7b-45e7-b75f-8123e91c9c81',text='今天又想起了很温柔的画面。',quote=`若愿意请发布动态草稿${id}，正文${text}，给${BV}点赞。`
 const dir=mkdtempSync(join(tmpdir(),'owner-draft-not-sent-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const ledger=createOwnerDmActionLedger({dataDir:dir}),settled=[];let attempted=0
 const create=()=>toolsModule.createOwnerDmPlatformActions({source:{...SOURCE,text:quote},allowed:()=>true,ledger,draftTargets:()=>[{id,text}],prepare:async()=>({ok:true,proof:{}}),verify:()=>true,settle:(_,s)=>{settled.push(s);return true},publishDraft:async(v,current,consume)=>{assert.equal(consume(),true);attempted++;return {ok:false,status:'not-sent'}},dispatch:async()=>assert.fail('must stop')})
 const choices=[{type:'dynamic_publish',draftId:id,text,quote,requestMatches:true},{type:'like',bvid:BV,quote,requestMatches:true}]
 const result=await create().execute(choices,meta,()=>true)
 assert.equal(result.status,'not-sent');assert.deepEqual(result.actions.map(x=>x.status),['not-sent','not-sent']);assert.deepEqual(settled,['not-sent']);assert.equal(ledger.stats().recent[0].status,'failed')
 await create().execute(choices,meta,()=>true);assert.equal(attempted,1)
})

test('owner-directed friend DM action records the exact outgoing conversation only after a real platform receipt',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'owner-public-dm-receipt-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const ledger=createOwnerDmActionLedger({dataDir:dir}),confirmed=[],settled=[]
 const friendUid='222',body='我把刚才找到的资料发给你了。',quote=`请给好友 ${friendUid} 发送这句话：${body}`
 const source={...SOURCE,text:quote}
 const platform=toolsModule.createOwnerDmPlatformActions({source,allowed:()=>true,ledger,friendTargets:()=>[{uid:friendUid}],
  prepare:async(kind,payload)=>{assert.equal(kind,'dm_reply');assert.deepEqual(payload,{uid:friendUid,targetKey:'',text:body});return {ok:true,proof:{id:'proof'}}},
  verify:(proof,kind,payload)=>proof?.id==='proof'&&kind==='dm_reply'&&payload.text===body,
  settle:(proof,status)=>{settled.push(status);return true},
  dispatch:async(tool,args,opts)=>{assert.equal(tool,'bili_send_message_manual');assert.deepEqual(args,{receiver_uid:222,text:body,confirm:true});assert.equal(opts.beforeDispatch(tool,args),true);return {ok:true,action:'dm',receiver_uid:friendUid,receipt:{success:true,msg_key:'987654321'}}},
  onConfirmedMessage:async event=>confirmed.push(event)})
 const result=await platform.execute({type:'message',uid:friendUid,text:body,quote,requestMatches:true},null,()=>true)
 assert.deepEqual(result,{ok:true,status:'verified',type:'message',uid:friendUid})
 assert.deepEqual(settled,['verified'])
 assert.equal(confirmed.length,1)
 assert.deepEqual(confirmed[0],{uid:friendUid,text:body,receiptId:'987654321',sourceMessageId:SOURCE.messageId,at:confirmed[0].at})
 assert.ok(Number.isFinite(confirmed[0].at))
})

test('owner-directed friend DM action never records an unverified, wrong-recipient, or callback-failed send as a second transaction',async t=>{
 for(const mode of ['missing-receipt','wrong-recipient','negative-receipt','callback-failure']){
  const dir=mkdtempSync(join(tmpdir(),'owner-public-dm-unverified-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const ledger=createOwnerDmActionLedger({dataDir:dir}),confirmed=[]
  const friendUid='222',body='我把资料发给你。',quote=`给好友 ${friendUid} 发送：${body}`
  const platform=toolsModule.createOwnerDmPlatformActions({source:{...SOURCE,text:quote},allowed:()=>true,ledger,friendTargets:()=>[{uid:friendUid}],
   prepare:async()=>({ok:true,proof:{}}),verify:()=>true,settle:()=>true,
   dispatch:async(tool,args,opts)=>{assert.equal(opts.beforeDispatch(tool,args),true);return mode==='wrong-recipient'?{ok:true,action:'dm',receiver_uid:'333',receipt:{success:true,msg_key:'987654322'}}:
    mode==='negative-receipt'?{ok:true,action:'dm',receiver_uid:friendUid,receipt:{success:false,msg_key:'987654323'}}:
    {ok:true,action:'dm',receiver_uid:friendUid,receipt:{success:true,...(mode==='missing-receipt'?{}:{msg_key:'987654324'})}}},
   onConfirmedMessage:async event=>{confirmed.push(event);if(mode==='callback-failure')throw Error('buffer unavailable')}})
  const result=await platform.execute({type:'message',uid:friendUid,text:body,quote,requestMatches:true},null,()=>true)
  if(mode==='missing-receipt'||mode==='wrong-recipient'||mode==='negative-receipt'){
   assert.equal(result.ok,false);assert.equal(result.status,'uncertain');assert.equal(confirmed.length,0)
  }else{
   assert.equal(result.ok,true);assert.equal(result.status,'verified');assert.equal(confirmed.length,1)
  }
  assert.equal(ledger.stats().recent[0].status,mode==='missing-receipt'||mode==='wrong-recipient'||mode==='negative-receipt'?'uncertain':'done')
 }
})
