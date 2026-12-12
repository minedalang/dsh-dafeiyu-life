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
 assert.match(area,/ownerPublicCurrent\(\)/);assert.match(area,/interactionRepliesAllowed\(cfg\)/);assert.match(area,/cfg\[OWNER_DM_ACTION_FLAGS\[type\]\]/);assert.match(area,/ledger:ownerDmActions,dispatch:call/);assert.match(area,/adoptVideoDecisionQueued/);assert.match(area,/lifeWillingness\.verify/);assert.match(area,/lifeWillingness\.receipt/);assert.match(area,/timestampMs:Number\(req.timestampMs\)/)
})
