import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {createOwnerDmPublicTools, isOwnerPublicRead} from '../lib/owner-dm-public-tools.mjs'

const BV='BV1abcdefghJ',OTHER='BV1abcdefghK',TOPIC='钢琴演奏'
const request={kind:'dm',uid:'111',role:'owner',trigger:'incoming',messageId:'verified-turn',text:'最近有什么好听的音乐？',socialAutonomy:true,threadKey:'dm:111'}
const answer=(extra={})=>JSON.stringify({items:[{id:'0',action:'skip',reply:'',todoDisposition:'none',futureReadCommitment:false,mood:'neutral',intensity:0,...extra}]})
const pick=(kind,choice)=>answer({contextRequests:[kind],ownerPublicChoice:choice})
function fixture(observed={ok:false,reason:'unverified'}){
 let live=true,observeCalls=0;const calls=[]
 const tools=createOwnerDmPublicTools({isCurrent:()=>live,call:async(name,args,current)=>{
   assert.equal(current(),true);calls.push([name,args]);
   if(name==='bili_search')return {keyword:TOPIC,videos:[{bvid:BV,title:'钢琴候选'}]}
   if(name==='bili_video_info')return {bvid:BV,title:'真实钢琴作品',author_uid:'123',author:'作者'}
   if(name==='bili_comments')return {bvid:BV,count:1,comments:[{content:'真实讨论内容'}]}
   if(name==='bili_user_info')return {uid:123,name:'真实作者',sign:'公开简介'}
   throw Error('unexpected tool')
 },observe:async(bvid,current)=>{assert.equal(current(),true);assert.equal(bvid,BV);observeCalls++;return observed},recentActions:()=>({available:true,videos:[],comments:[]})})
 return {tools,calls,revoke:()=>{live=false},current:()=>live,observeCalls:()=>observeCalls}
}
function batch(t,h,invoke){
 const b=createInteractionBatcher({requireVoluntaryReads:true,delayMs:0,getPersona:()=> '同一 Life Voice',logger:{warn(){},info(){}},captureReadScope:()=>h.current,prepareContexts:async rows=>rows.map(()=>({availableContexts:[]})),loadRequestedContexts:async(rows,kinds)=>Promise.all(rows.map(async(row,i)=>{const kind=kinds[i].find(isOwnerPublicRead);return kind?{ownerPublicReceipt:await row.ownerPublicTools.read(kind,row.ownerPublicChoice,row.queuedScope)}:{}})),invoke});t.after(()=>b.stop());return b
}
test('current owner DM chooses search, exact metadata, public discussion, creator, and observation within original read cycle',async t=>{
 const h=fixture();let n=0
 const b=batch(t,h,async prompt=>{
  switch(++n){
   case 1:assert.match(prompt,/"availableContexts":\["owner_public_search","owner_recent_actions"\]/);return pick('owner_public_search',{topic:TOPIC})
   case 2:assert.match(prompt,/钢琴候选/);return pick('owner_public_video',{bvid:BV})
   case 3:assert.match(prompt,/真实钢琴作品/);assert.match(prompt,/"watched":false/);return pick('owner_public_discussion',{bvid:BV})
   case 4:assert.match(prompt,/真实讨论内容/);return pick('owner_public_creator',{bvid:BV})
   case 5:assert.match(prompt,/真实作者/);return pick('owner_public_observe',{bvid:BV})
   case 6:assert.match(prompt,/"visualUnavailable":true/);return answer({action:'reply',reply:'找到这部钢琴作品，不过还没有取得画面。'})
   default:throw Error('too many turns')
  }
 });const result=await b.generate({...request,ownerPublicTools:h.tools});assert.equal(n,6);assert.deepEqual(result.messages,['找到这部钢琴作品，不过还没有取得画面。']);assert.deepEqual(h.calls.map(x=>x[0]),['bili_search','bili_video_info','bili_comments','bili_user_info']);assert.equal(h.observeCalls(),1)
})
test('unoffered BV, injected UID, private search text and stale account cannot reach adapter',async()=>{
 const h=fixture();assert.equal((await h.tools.read('owner_public_video',{bvid:BV})).ok,false);assert.equal((await h.tools.read('owner_public_search',{topic:'私信手机号123456789'})).ok,false);assert.equal(h.calls.length,0)
 await h.tools.read('owner_public_search',{topic:TOPIC});assert.equal((await h.tools.read('owner_public_video',{bvid:OTHER})).ok,false);assert.equal(h.calls.length,1)
 await h.tools.read('owner_public_video',{bvid:BV});assert.equal((await h.tools.read('owner_public_creator',{bvid:BV,uid:987})).ok,false);assert.equal(h.calls.length,2)
 h.revoke();assert.deepEqual(h.tools.available(),[]);assert.equal(h.tools.context(),null);assert.equal((await h.tools.read('owner_public_discussion',{bvid:BV})).ok,false);assert.equal(h.calls.length,2)
})
test('no autonomous choice means no public calls; stranger, friend and privacy guard have no tools',async t=>{
 const h=fixture();const b=batch(t,h,async()=>answer({action:'reply',reply:'自然交流'}));assert.deepEqual((await b.generate({...request,ownerPublicTools:h.tools})).messages,['自然交流']);assert.equal(h.calls.length,0)
 for(const row of [{role:'friend'},{role:'stranger'},{privacyGuard:true},{trigger:'scheduled'}]){
  const guarded=batch(t,h,async prompt=>{assert.doesNotMatch(prompt,/"ownerPublicContext"/);return answer()});await guarded.generate({...request,...row,ownerPublicTools:h.tools});assert.equal(h.calls.length,0)
 }
})
test('read result arriving after revocation is not visible or usable',async()=>{
 let current=true;const tools=createOwnerDmPublicTools({isCurrent:()=>current,call:async()=>{current=false;return {keyword:TOPIC,videos:[{bvid:BV,title:'不能交付旧来源'}]}}});assert.equal((await tools.read('owner_public_search',{topic:TOPIC})).reason,'authorization-changed');assert.equal(tools.context(),null)
})
test('live generateReply and context loader use actual guarded read adapters and existing visual lease',()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');const start=source.indexOf('const ownerPublicCurrent='),end=source.indexOf('...(ownerTodoCurrent()',start);assert.ok(start>=0&&end>start);const text=source.slice(start,end);assert.match(text,/ownerReadCurrent/);assert.match(text,/friendRevisitCurrent/);assert.match(text,/beforeDispatch:current/);assert.match(text,/withLifeVideoVisualLease/);assert.match(text,/executeWatchVideo/);assert.match(text,/socialAutonomy:true,ownerPublicTools/);assert.match(source,/ownerInput\.ownerPublicTools\.read\(publicKind,ownerInput\.ownerPublicChoice,turnCurrent\)/)
})

test('actual verified visual and original activity receipts stay distinct from full playback',async()=>{
 const observed={ok:true,bvid:BV,viewDepth:'standard',info:{bvid:BV,title:'真实视频',duration:120},visual:{ok:true,bvid:BV,status:'analyzed',times:[5,10],description:'看到了实际画面',sampling:{review_candidates_seconds:[5,10],sprite_bytes:4000}},videoEvidence:{schema:'life-video-evidence/v1',bvid:BV,verifiedContent:true,sources:[{kind:'preview_frames',status:'sampled',timePointsMs:[5000,10000]},{kind:'preview_visual_analysis',status:'analyzed',timePointsMs:[5000,10000]}]},perceptionHandoff:{schema:'life-video-perception-handoff/v1',bvid:BV,video:{source:'low-resolution-preview',frameCount:2,frameTimesMs:[5000,10000],modelDescription:'有实际场景变化'}}}
 const h=fixture(observed);assert.equal((await h.tools.read('owner_recent_actions')).ok,true);assert.equal(h.calls.length,0)
 await h.tools.read('owner_public_search',{topic:TOPIC});await h.tools.read('owner_public_video',{bvid:BV});const read=await h.tools.read('owner_public_observe',{bvid:BV});assert.equal(read.ok,true);assert.equal(read.visualObserved,true);assert.equal(read.frameCount,2);assert.equal(read.fullPlayback,false)
})

const observedPreview=(bvid,bytes=4000)=>({ok:true,bvid,viewDepth:'standard',info:{bvid,title:'真实视频',duration:120},visual:{ok:true,bvid,status:'analyzed',times:[5,10],description:'实际画面',sampling:{review_candidates_seconds:[5,10],sprite_bytes:bytes}},videoEvidence:{schema:'life-video-evidence/v1',bvid,verifiedContent:true,sources:[{kind:'preview_frames',status:'sampled',cid:'123',timePointsMs:[5000,10000]},{kind:'preview_visual_analysis',status:'analyzed',cid:'123',timePointsMs:[5000,10000]}]},perceptionHandoff:{schema:'life-video-perception-handoff/v1',bvid,video:{source:'low-resolution-preview',frameCount:2,frameTimesMs:[5000,10000],modelDescription:'实际场景变化'}}})
function continuation({creatorUid=123,bytes=4000,cid='123',revokeFocus=false,failMetadata=false}={}){
 let live=true,focusLive=true;const calls=[],focusCalls=[]
 const focusTier={candidates:4,perBatch:2,windows:2,frames:12,seconds:30,bytes:24*1048576,batches:2}
 const tools=createOwnerDmPublicTools({isCurrent:()=>live,isFocusCurrent:()=>focusLive,focusTier,call:async(name,args,current)=>{
   assert.equal(current(),true);calls.push([name,args]);if(name==='bili_search')return {keyword:TOPIC,videos:[{bvid:BV,title:'初始作品'}]}
   if(name==='bili_video_info')return failMetadata&&args.bvid===OTHER?{error:'not available'}:{bvid:args.bvid,title:'真实作品'+args.bvid,author_uid:'123',author:'作者'}
   if(name==='bili_user_videos')return {uid:creatorUid,page:1,count:2,videos:[{bvid:BV,title:'原作品'},{bvid:OTHER,title:'新投稿'}]}
   throw Error('unexpected tool')},observe:async(bvid,current)=>{assert.equal(current(),true);return observedPreview(bvid,bytes)},focus:async({bvid,plan,frameBudgetLimit},current)=>{
    assert.equal(current(),true);focusCalls.push({bvid,plan,frameBudgetLimit});if(revokeFocus)focusLive=false
    return {ok:true,bvid,visual:{bvid,ok:true,status:'analyzed',image_source:'B站公开视频片段（离线解码）',description:'局部真实画面',focus_window:{startSeconds:plan.startSeconds,endSeconds:plan.endSeconds},sampling:{input_bytes:1024,network_budget_bytes:plan.networkBudgetBytes,frame_pixel_size:[100,100]}},videoEvidence:{bvid,sources:[{kind:'decoded_video_frames',cid,timePointsMs:[Math.round((plan.startSeconds+1)*1000)]},{kind:'decoded_visual_analysis',cid,status:'analyzed'}]}}
 }})
 return {tools,calls,focusCalls,current:()=>live,revoke:()=>{live=false},focusTier}
}
async function selectCreator(h){await h.tools.read('owner_public_search',{topic:TOPIC});await h.tools.read('owner_public_video',{bvid:BV});return h.tools.read('owner_public_creator_videos',{bvid:BV})}
test('current owner can choose creator submission, distinct metadata, global and exact local focus in the same six read rounds',async t=>{
 const h=continuation();let n=0;const b=batch(t,h,async prompt=>{
   switch(++n){
    case 1:return pick('owner_public_search',{topic:TOPIC})
    case 2:return pick('owner_public_video',{bvid:BV})
    case 3:assert.match(prompt,/owner_public_creator_videos/);return pick('owner_public_creator_videos',{bvid:BV})
    case 4:assert.match(prompt,/新投稿/);return pick('owner_public_video',{bvid:OTHER})
    case 5:assert.match(prompt,new RegExp('真实作品'+OTHER));return pick('owner_public_observe',{bvid:OTHER})
    case 6:assert.match(prompt,/"atSeconds":5/);return pick('owner_public_focus',{bvid:OTHER,atSeconds:5,durationSeconds:10})
    case 7:assert.match(prompt,/局部真实画面/);assert.match(prompt,/"sourceRelation":"same-part"/);return answer({action:'reply',reply:'看过代表性画面，也补看了其中一段。'})
    default:throw Error('too many turns')
   }
 });const result=await b.generate({...request,ownerPublicTools:h.tools});assert.equal(n,7);assert.deepEqual(result.messages,['看过代表性画面，也补看了其中一段。']);assert.deepEqual(h.calls.map(x=>x[0]),['bili_search','bili_video_info','bili_user_videos','bili_video_info']);assert.deepEqual(h.calls[2][1],{uid:123,pn:1,ps:8,order:'pubdate'});assert.equal(h.focusCalls.length,1);assert.equal(h.focusCalls[0].bvid,OTHER);assert.equal(h.focusCalls[0].plan.networkBudgetBytes,h.focusTier.bytes-4000);assert.equal(h.focusCalls[0].frameBudgetLimit,h.focusTier.frames)
})
test('creator submission and focus reject unverified targets, duplicate metadata, exhausted resources and revoked vision',async()=>{
 const wrong=continuation({creatorUid:999});assert.equal((await selectCreator(wrong)).ok,false);assert.equal((await wrong.tools.read('owner_public_video',{bvid:OTHER})).ok,false)
 const h=continuation({cid:'456'});assert.equal((await selectCreator(h)).ok,true);assert.equal((await h.tools.read('owner_public_video',{bvid:BV})).ok,false);await h.tools.read('owner_public_video',{bvid:OTHER});await h.tools.read('owner_public_observe',{bvid:OTHER});assert.equal((await h.tools.read('owner_public_focus',{bvid:BV,atSeconds:5,durationSeconds:10})).ok,false);assert.equal((await h.tools.read('owner_public_focus',{bvid:OTHER,atSeconds:8,durationSeconds:10})).ok,false);assert.equal(h.focusCalls.length,0);const proof=await h.tools.read('owner_public_focus',{bvid:OTHER,atSeconds:5,durationSeconds:10});assert.equal(proof.sourceRelation,'different-part');assert.equal(proof.fullPlayback,false);assert.equal((await h.tools.read('owner_public_focus',{bvid:OTHER,atSeconds:10,durationSeconds:10})).ok,false);assert.equal(h.focusCalls.length,1)
 for(const options of [{bytes:24*1048576},{revokeFocus:true}]){const f=continuation(options);await selectCreator(f);await f.tools.read('owner_public_observe',{bvid:BV});const receipt=await f.tools.read('owner_public_focus',{bvid:BV,atSeconds:5,durationSeconds:10});assert.equal(receipt.ok,false);if(options.bytes)assert.equal(f.focusCalls.length,0);else assert.equal(receipt.reason,'authorization-changed')}
 const failed=continuation({failMetadata:true});await selectCreator(failed);assert.equal((await failed.tools.read('owner_public_video',{bvid:OTHER})).ok,false);assert.equal(failed.tools.context().selected,null);assert.equal((await failed.tools.read('owner_public_observe',{bvid:BV})).ok,false)
})

test('owner comparison retains actual earlier video and search receipts after a new creator selection',async t=>{
 const h=continuation();let n=0;const b=batch(t,h,async prompt=>{
  switch(++n){
   case 1:return pick('owner_public_search',{topic:TOPIC})
   case 2:return pick('owner_public_video',{bvid:BV})
   case 3:return pick('owner_public_creator_videos',{bvid:BV})
   case 4:return pick('owner_public_video',{bvid:OTHER})
   case 5:assert.match(prompt,new RegExp('真实作品'+BV));assert.match(prompt,new RegExp('真实作品'+OTHER));assert.match(prompt,/初始作品/);assert.match(prompt,/新投稿/);return answer({action:'reply',reply:'两部作品的资料都查到了，还没有观看。'})
   default:throw Error('unexpected continuation')
  }
 });const result=await b.generate({...request,ownerPublicTools:h.tools});assert.deepEqual(result.messages,['两部作品的资料都查到了，还没有观看。']);assert.equal(n,5);assert.equal(h.calls.length,4)
 const ctx=h.tools.context();assert.equal(ctx.selected.bvid,OTHER);assert.equal(ctx.receipts.find(r=>r.kind==='owner_public_video'&&r.bvid===BV).video.watched,false)
 assert.equal((await h.tools.read('owner_public_discussion',{bvid:BV})).ok,false);assert.equal(h.calls.length,4)
})
test('earlier verified metadata survives later failed metadata without restoring its action target',async()=>{
 const h=continuation({failMetadata:true});await selectCreator(h);await h.tools.read('owner_public_video',{bvid:OTHER});const ctx=h.tools.context();assert.equal(ctx.selected,null);assert.equal(ctx.receipts.find(r=>r.kind==='owner_public_video'&&r.ok).video.title,'真实作品'+BV);assert.equal(ctx.receipts.findLast(r=>r.kind==='owner_public_video').ok,false);assert.equal((await h.tools.act({type:'like',bvid:BV},h.current)).ok,false);h.revoke();assert.equal(h.tools.context(),null)
})
