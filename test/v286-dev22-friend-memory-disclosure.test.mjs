import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {createSocialContextAssembler} from '../lib/social-context-assembler.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {preparePrivateLifeEvent} from '../lib/life-private-policy.mjs'

const A='a'.repeat(16),B='b'.repeat(16),T=Date.parse('2026-12-01T12:00:00Z')
const marker='共同讨论音乐视频与B站作品'
const answer=(extra={})=>JSON.stringify({items:[{id:'0',action:'reply',reply:'自然交流',todoDisposition:'none',futureReadCommitment:false,mood:'neutral',intensity:0,...extra}]})
const config=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryAutoBili:true,mainSessionMemoryHalfLifeDays:30,mainSessionMemorySemanticEnabled:false})
const logger={warn(){},info(){}}
const policy={actor:uid=>({role:uid==='111'?'owner':['456','789'].includes(uid)?'friend':'stranger'}),memoryScope:({uid,kind})=>uid==='111'&&kind==='dm'?'owner-private':'public-social',canViewIdentity:()=>false,canViewRelationship:()=>false}
function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'dsh-disclosure-'));let scope=A,epoch=1,at=T
 const mem=createLifeMemoryGateway({dataDir:dir,getConfig:config,getAccountTag:()=>scope,now:()=>at})
 t.after(()=>{mem.close();rmSync(dir,{recursive:true,force:true})})
 const evt=(uid,tag,id,summary)=>preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid,eventId:id,text:'我们聊过一个视频',semanticSummary:summary,at:T,accountTag:tag})
 const events=[evt('456',A,'one',marker),evt('789',A,'two','对方曾共同讨论画画创作和绘本'),evt('456',B,'three','对方曾共同讨论其他账号游戏偏好')]
 assert.ok(events.every(Boolean));assert.equal(mem.recordEvents(events).added,3)
 const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:config,getEpisodes:(query,opts)=>mem.recall({...opts,query}),getEpisodeCandidates:opts=>mem.semanticCandidates(opts),getPrivateInsights:opts=>mem.privateInsights(opts),getPrivateInsightCandidates:opts=>mem.privateInsightCandidates(opts),logger})
 const assembler=createSocialContextAssembler({requireVoluntaryReads:true,policy,getAccountTag:()=>scope,getAccountEpoch:()=>epoch,memoryRetriever:retriever,getPrivateLifeContext:opts=>retriever.privateContextAsync(opts),logger})
 const batch=invoke=>createInteractionBatcher({requireVoluntaryReads:true,delayMs:0,logger,getPersona:()=> '同一 Life Voice',captureReadScope:()=>{const a=scope,e=epoch;return ()=>a===scope&&e===epoch},prepareContexts:(rows,opts)=>assembler.batch(rows,opts),loadRequestedContexts:(rows,requestedByIndex)=>assembler.batch(rows,{mode:'compact',requestedByIndex}),invoke})
 return {mem,retriever,assembler,batch,forget:()=>{at=T+300*86400000;mem.decay()},switchAccount:()=>{scope=B;epoch++}}
}
const request={kind:'dm',uid:'456',role:'friend',trigger:'incoming',messageId:'test-inbound',text:'你还记得之前的视频吗',socialAutonomy:true,threadKey:'dm:456'}
const read=answer({action:'skip',reply:'',contextRequests:['memory'],recallQueries:['视频']})
for(const consent of ['share','retain',undefined])test('real friend scoped memory requires disclosure: '+consent,async t=>{
 const h=setup(t);let calls=0
 const b=h.batch(async prompt=>{
   calls++;if(calls===1){assert.doesNotMatch(prompt,new RegExp(marker));return read}
   if(calls===2){assert.match(prompt,new RegExp(marker));assert.match(prompt,/"memoryDisclosureRequired":true/);assert.doesNotMatch(prompt,/共同讨论画画创作|共同讨论其他账号游戏/);return answer({reply:marker,memoryDisclosure:consent})}
   assert.doesNotMatch(prompt,new RegExp(marker));assert.doesNotMatch(prompt,/availableContexts|memoryReadHistory/)
   return answer({reply:'我想保留这次回忆'})
 });t.after(()=>b.stop())
 const result=await b.generate(request)
 assert.deepEqual(result.messages,[consent==='share'?marker:'我想保留这次回忆']);assert.equal(calls,consent==='share'?2:3)
 if(consent==='share'){assert.equal(result.validateRevisit(),true);h.forget();assert.equal(result.validateRevisit(),false)}
})
test('private read receipt rejects change before expression and cross-account proof cannot follow the new scope',async t=>{
 const h=setup(t);const receipt=await h.retriever.privateContextAsync({uid:'456',role:'friend',query:'视频',withReceipt:true})
 assert.match(receipt.text,new RegExp(marker));assert.equal(receipt.validateRecall(),true)
 assert.equal(await h.retriever.privateContextAsync({uid:'789',role:'friend',query:'视频',withReceipt:true}),'')
 h.switchAccount();assert.equal(receipt.validateRecall(),false)
})
test('public-only friend recall needs no private disclosure and comments cannot acquire it',async t=>{
 const h=setup(t);const row=await h.assembler.message({kind:'comment',uid:'456',role:'friend',text:'视频',recallQueries:['视频']},{mode:'compact',requested:['memory']})
 assert.equal(row.privateMemoryRead,undefined);assert.doesNotMatch(row.memoryContext,new RegExp(marker));assert.equal(row.privateFamiliarity,true)
 const assembler=createSocialContextAssembler({requireVoluntaryReads:true,policy,memoryRetriever:{socialContext:()=> '真实公开视频'},logger})
 let calls=0;const b=createInteractionBatcher({requireVoluntaryReads:true,delayMs:0,logger,getPersona:()=> '同一 Life Voice',prepareContexts:(rows,opts)=>assembler.batch(rows,opts),loadRequestedContexts:(rows,requestedByIndex)=>assembler.batch(rows,{mode:'compact',requestedByIndex}),invoke:async prompt=>{if(++calls===1)return read;assert.match(prompt,/真实公开视频/);assert.doesNotMatch(prompt,/"memoryDisclosureRequired":true/);return answer({reply:'这个公开视频很有意思'})}});t.after(()=>b.stop())
 assert.deepEqual((await b.generate(request)).messages,['这个公开视频很有意思']);assert.equal(calls,2)
})
test('friend private memory forgotten while model is considering cannot produce stale outbound',async t=>{
 const h=setup(t);let calls=0;const b=h.batch(async prompt=>{if(++calls===1)return read;assert.match(prompt,new RegExp(marker));h.forget();return answer({reply:marker,memoryDisclosure:'share'})});t.after(()=>b.stop())
 await assert.rejects(b.generate(request));assert.equal(calls,2)
})

test('production reply dispatch rechecks after MCP startup and retains caller request guard',async()=>{
 const {readFileSync}=await import('node:fs');const src=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 const start=src.indexOf('  const call = async (toolName, args, opts) => {'),end=src.indexOf('  // Owner-only Debug uses',start);assert.ok(start>=0&&end>start);
 const cfg={masterEnabled:true,reply:true,mainSessionMemoryEnabled:true};let writes=0,mode='normal',during=()=>{};const observations=[];
 const {createPrivateDmReceiptHandoff}=await import('../lib/private-conversation-experiences.mjs');
 const privateDmReceiptHandoff=createPrivateDmReceiptHandoff({getAccountTag:()=> 'a'.repeat(16),getAccountEpoch:()=>1,getRole:()=> 'friend',accountReady:()=>true,observe:async row=>{observations.push(row);return {ok:true}}});
 const client={call:async(name,args,opts)=>{await Promise.resolve();during();if(opts?.beforeRequest&&opts.beforeRequest(name,args)!==true)throw Error('guard rejected');writes++;return {success:true,msg_key:'actual-dm-key'}}};
 const scope={mode:'normal',revision:1};const deps={privateDmReceiptHandoff,accountBinding:{enterPlatformOperation:()=>()=>{},assertReady(){}},platformReady:()=>true,integrationAvailable:()=>true,getSessionIntegration:()=>scope,automaticSession:{current:()=>true},refreshCfg(){},cfg,videoVisionState:{epoch:1},ensureMcp:async()=>client,mcp:client,mcpKey:'same',mcpKeyNow:()=> 'same',isReplyDispatch:()=>true,interactionRepliesAllowed:c=>c.reply,monitoredReadTools:new Set(),readToolAction:()=>null,readActionContext:{getStore:()=>null},dmSendWireDiagnostic:()=>'',log(){}};
 const call=new Function(...Object.keys(deps),src.slice(start,end)+'\nreturn call;')(...Object.values(deps));
 await call('bili_send_message',{receiver_uid:456,text:'测试'});assert.equal(writes,1);assert.equal(observations.length,1);assert.equal(observations[0].receiptId,'actual-dm-key');assert.equal(observations[0].expectedAccountTag,'a'.repeat(16));
 during=()=>{cfg.reply=false};await assert.rejects(call('bili_send_message',{receiver_uid:456,text:'测试'}));assert.equal(writes,1);
 cfg.reply=true;during=()=>{};await assert.rejects(call('bili_send_message',{receiver_uid:456,text:'测试'},{beforeRequest:()=>false}));assert.equal(writes,1);assert.equal(observations.length,1);
});

// Exercise the actual host sender, not a replacement implementation. The
// transport below is local and delays before the same beforeDispatch contract.
test('production DM sender carries the live bubble guard into the actual request options',async t=>{
 const {readFileSync}=await import('node:fs');const {createSocialSendTransaction}=await import('../lib/social-send-transaction.mjs');
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8');const start=src.indexOf('    send: async ({ uid, text, eventId, ownerIncoming, socialOwnerProof, lifeWillingnessProof, observationShare, validateRevisit'),end=src.indexOf('    onPendingAction:',start);assert.ok(start>=0&&end>start);
 const dir=mkdtempSync(join(tmpdir(),'dsh-bubble-host-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const socialSendTransaction=createSocialSendTransaction({dataDir:dir,getAccountTag:()=>A});let live=true,writes=0,lateRevoke=false;const settled=[];
 const deps={refreshCfg(){},cfg:{masterEnabled:true},trustedLifeAccountTag:()=>A,accountBinding:{generation:()=>1,status:()=>({blocked:false})},socialSendOwner:()=>({ok:true,scope:A,owner:'life',generation:1}),lifeProofSettler:()=>status=>settled.push(status),lifeWillingness:{verify:()=>({ok:true})},runLifeSocialOperation:async(_opts,fn)=>fn(),dmCapabilityDenial:()=>null,cadenceSend:async(_opts,fn)=>fn(),socialDecisionOwnership:{route:()=>({ok:true})},socialSendTransaction,
 call:async(_tool,_args,options)=>{await Promise.resolve();if(lateRevoke)live=false;if(options?.beforeDispatch&&options.beforeDispatch()!==true)throw Error('guard refused before request');writes++;return {success:true}},extractBiliDmReceiptId:()=> 'receipt-1',lifeActionAttribution:{verified(){}},activityFeed:{publish(){}},socialInteractionCoordinator:null,log(){}};
 const send=new Function(...Object.keys(deps),'return ({'+src.slice(start,end)+'}).send')(...Object.values(deps));
 const first=await send({uid:'456',text:'原首条',eventId:'message:bubble:1',validateSend:()=>live});assert.equal(first.ok,true);assert.equal(writes,1);
 lateRevoke=true;const second=await send({uid:'456',text:'后续',eventId:'message:bubble:2',validateSend:()=>live});assert.equal(second.ok,false);assert.equal(second.no_retry,true);assert.equal(writes,1);assert.ok(settled.includes('uncertain'));
 live=true;lateRevoke=false;const replay=await send({uid:'456',text:'后续',eventId:'message:bubble:2',validateSend:()=>live});assert.equal(replay.ok,false);assert.equal(writes,1);
});
