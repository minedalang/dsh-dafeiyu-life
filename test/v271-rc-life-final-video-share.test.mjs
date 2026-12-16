import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createSocialIntentEngine} from '../lib/social-intentions.mjs'
const now=Date.parse('2026-11-06T13:00:00Z'),uid='22334455',bv='BV1abc234567'
function setup(t,{approved=true,throws=false,changed=false}={}){
  const dir=mkdtempSync(join(tmpdir(),'life-video-final-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  const cfg={masterEnabled:true,socialOutreachEnabled:true,socialLifeIntentEnabled:true,
    socialAutoSend:true,socialVideoRecommendationsAuthorizedV2:true,socialOutreachDailyLimit:4,dmOwnerUid:uid,
    friendDirectory:JSON.stringify([{uid,dm:true,recommend:'both'}])}
  let sends=0,decisions=0
  writeFileSync(join(dir,'social-intentions.json'),JSON.stringify({version:1,sent:[],items:[{
    id:'life-share:'+uid+':'+bv,uid,bvid:bv,title:'他人的公开视频',type:'interest-share',
    text:'我选中了一条公开的视频，想分享一下：https://www.bilibili.com/video/'+bv,
    status:'draft',sourceAt:now,createdAt:now}]}))
  const engine=createSocialIntentEngine({dataDir:dir,videoRecommendationsOnly:true,getConfig:()=>cfg,
    now:()=>now,getSelectedVideos:()=>[{picked:true,bvid:bv,day:'2026-11-06'}],
    invokeModel:async()=>'',authorizeDraft:async()=>{
      decisions++
      if(throws)throw Error('Life model offline')
      if(changed)cfg.socialAutoSend=false
      return {ok:approved,reason:'life-chose-rest',proof:approved?{id:'fixture-life-proof'}:null}
    },sendMessage:async()=>{sends++;return {ok:true}}})
  return {dir,engine,cfg,counts:()=>({sends,decisions}),id:'life-share:'+uid+':'+bv}
}
test('an old autonomous candidate cannot send without a Life final decision',async t=>{
 const x=setup(t,{approved:false}),r=await x.engine.send(x.id,{automatic:true})
 assert.equal(r.ok,false);assert.equal(r.skipped,true)
 assert.deepEqual(x.counts(),{decisions:1,sends:0})
 assert.equal(x.engine.status().items[0].status,'draft')
})
test('model failure and changed authorization cannot reserve a network send',async t=>{
 for(const option of [{throws:true},{changed:true}]){
   const x=setup(t,option)
   const r=await x.engine.send(x.id,{automatic:true})
   assert.equal(r.ok,false)
   assert.equal(x.counts().sends,0)
 }
})
test('a verified Life choice still passes original source, friend, quota and receipt guards',async t=>{
 const x=setup(t),r=await x.engine.send(x.id,{automatic:true})
 assert.equal(r.ok,true)
 assert.deepEqual(x.counts(),{decisions:1,sends:1})
 assert.equal((await x.engine.send(x.id,{automatic:true})).ok,false)
 assert.equal(x.counts().sends,1)
})
test('manual approval cannot send an autonomous video message',async t=>{
 const x=setup(t,{approved:false})
 const result=await x.engine.send(x.id,{confirm:true,automatic:false})
 assert.equal(result.ok,false);assert.match(result.error,/不允许人工代发/)
 assert.deepEqual(x.counts(),{decisions:0,sends:0})
})


test('Life considers the exact linked outbound body before the send; late revocation blocks dispatch',async t=>{
 const x=setup(t),path=join(x.dir,'social-intentions.json')
 const d=JSON.parse(readFileSync(path,'utf8'))
 d.items[0].text='这段公开视频的构思很有趣，想与你分享。'.repeat(15)
 writeFileSync(path,JSON.stringify(d))
 let approvedText='',checks=0,submitted=0
 const engine=createSocialIntentEngine({dataDir:x.dir,videoRecommendationsOnly:true,getConfig:()=>x.cfg,
   now:()=>now,getAccountScope:()=> 'a'.repeat(16),getSelectedVideos:()=>[{picked:true,bvid:bv,day:'2026-11-06'}],
   invokeModel:async()=>'',authorizeDraft:async({text})=>{approvedText=text;return {ok:true,proof:{id:'test'}}},
   sendMessage:async({text,validateSend})=>{
     assert.equal(text,approvedText);assert.ok(text.endsWith('https://www.bilibili.com/video/'+bv));assert.ok(text.length<=230)
     assert.equal(validateSend(),true);checks++
     x.cfg.socialVideoRecommendationsAuthorizedV2=false
     if(validateSend())submitted++
     return {ok:false}
   }})
 assert.equal((await engine.send(x.id,{automatic:true})).ok,false)
 assert.equal(checks,1);assert.equal(submitted,0)
 assert.equal(engine.status().items[0].status,'uncertain')
})

test('account changes while Life considers an unscoped draft release unused approval without sending',async t=>{
 const x=setup(t);let scope='a'.repeat(16),settled=0,sends=0
 const engine=createSocialIntentEngine({dataDir:x.dir,videoRecommendationsOnly:true,getConfig:()=>x.cfg,
   now:()=>now,getAccountScope:()=>scope,getSelectedVideos:()=>[{picked:true,bvid:bv,day:'2026-11-06'}],
   invokeModel:async()=>'',authorizeDraft:async()=>{scope='b'.repeat(16);return {ok:true,proof:{id:'test'}}},
   onUnsentApproval:p=>{assert.equal(p.id,'test');settled++},sendMessage:async()=>{sends++;return {ok:true}}})
 assert.equal((await engine.send(x.id,{automatic:true})).ok,false)
 assert.equal(settled,1);assert.equal(sends,0);assert.equal(engine.status().items[0].status,'draft')
})


test('actual share host callback sends only the approved bytes and rechecks authorization at MCP submission',async t=>{
 const {createLifeWillingness}=await import('../lib/life-willingness.mjs')
 const {createSocialSendTransaction}=await import('../lib/social-send-transaction.mjs')
 const x=setup(t),scope='a'.repeat(16),host=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=host.indexOf('    sendMessage:async({uid,text,bvid,accountTag,eventId,automatic,lifeWillingnessProof'),end=host.indexOf("logger:{warn:m=>log('社交意图：'+m)}",start)
 assert.ok(start>=0&&end>start)
 const actor=createLifeWillingness({dataDir:x.dir,getAccountTag:()=>scope,enabled:()=>true,now:()=>now,opportunityWindowMs:0,
  getContext:()=>({voice:'自然分享'}),invokeModel:async()=>JSON.stringify({action:'act',candidateId:'share_video',reason:'想分享'})})
 const tx=createSocialSendTransaction({dataDir:x.dir,getAccountTag:()=>scope})
 let current=true,writes=0,revoke=false;const text='这条想分享给你\nhttps://www.bilibili.com/video/'+bv
 const deps={lifeProofSettler:proof=>(status,receiptId)=>actor.receipt(proof,{status,receiptId}),trustedLifeAccountTag:()=>scope,accountBinding:{status:()=>({blocked:false}),generation:()=>1},
  parseSeenTable:()=>[{picked:true,bvid:bv}],lifeFactFromReceipt:()=>({}),outboundFactCheck:()=>({ok:true}),refreshCfg(){},cfg:{masterEnabled:true},lifeWillingness:actor,
  lifeSocialWrite:async(_channel,fn)=>fn(),socialSendTransaction:tx,call:async(_tool,args,opts)=>{await Promise.resolve();if(revoke)current=false;if(opts?.beforeDispatch&&opts.beforeDispatch()!==true)throw Error('guard denied before request');assert.equal(args.text,text);writes++;return {success:true}},
  extractBiliDmReceiptId:()=> 'verified-share-receipt',socialInteractionCoordinator:null,log(){}}
 const send=new Function(...Object.keys(deps),'return ({'+host.slice(start,end)+'}).sendMessage')(...Object.values(deps))
 async function approval(itemId){return (await actor.decide({scene:'social-share',trigger:'video-selected',uid,sourceKey:'share:'+uid+':'+bv+':'+itemId,
  candidates:[{id:'share_video',kind:'share_video',label:'已核验分享'}],evidence:{candidateEvidence:{bvid:bv,draft:text}},isCurrent:()=>true})).proof}
 const one='share-one',proof=await approval(one)
 assert.ok(proof);assert.equal((await send({uid,text,bvid:bv,accountTag:scope,eventId:'social-intent:'+one,automatic:true,lifeWillingnessProof:proof,validateSend:()=>current,validateSource:()=>true})).ok,true)
 assert.equal(writes,1)
 const two='share-two',second=await approval(two);assert.ok(second);revoke=true
 assert.equal((await send({uid,text,bvid:bv,accountTag:scope,eventId:'social-intent:'+two,automatic:true,lifeWillingnessProof:second,validateSend:()=>current,validateSource:()=>true})).ok,false)
 assert.equal(writes,1)
 current=true;revoke=false
 assert.equal((await send({uid,text,bvid:bv,accountTag:scope,eventId:'social-intent:'+two,automatic:true,lifeWillingnessProof:second,validateSend:()=>current,validateSource:()=>true})).ok,false)
 assert.equal(writes,1)
})
