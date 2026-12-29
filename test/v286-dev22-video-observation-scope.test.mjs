import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {randomUUID} from 'node:crypto'
import {attachVideoObservationReceipt,freshVideoExperienceObservationId} from '../lib/life-episode-video-visual.mjs'
const host=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
const start=host.indexOf("    if(path==='/api/bili-duty/life-video-gallery/focus'||")
const end=host.indexOf('    // dev.4: current-account',start)
assert.ok(start>=0&&end>start)
const BV='BV1234567890',ACCOUNT='a'.repeat(16),GALLERY='b'.repeat(32)
function ownerFixture(){
 let generation=1,vision='epoch-1',metadata=[],reads=0,settled=0
 const ctx={randomUUID,Date,Promise,accountBinding:{generation:()=>generation,status:()=>({blocked:false})},trustedLifeAccountTag:()=>ACCOUNT,hasCredential:()=>true,
 cfg:{masterEnabled:true,visionEnabled:true,visionFrames:12},refreshCfg(){},resolvedVisionMode:()=> 'independent_local',videoVisionState:{get epoch(){return vision}},videoVisionCurrent:e=>e===vision,
 ownerGalleryFocusBusy:false,ownerGalleryFocusJob:null,stateDir:'/unused',validBv:b=>b===BV,readBody:async()=>({confirm:'OWNER_READ_ONLY_REVISIT',galleryId:GALLERY,bvid:BV}),
 listLifeVideoGallery:()=>[{id:GALLERY,bvid:BV}],planOwnerGalleryRevisit:()=>({ok:true,startSeconds:0,endSeconds:12,anchorSeconds:6}),
 parseMaybeJson:v=>v,call:async(name,_args,opts)=>{if(name==='bili_video_info')return new Promise(resolve=>metadata.push({resolve,opts}));reads++;assert.equal(opts.isCurrent(),true);return {status:'analyzed'}},
 withLifeVideoVisualLease:async(_root,_opts,run)=>run(),liveLifeActivity:{start:()=>()=>{}},safeVideoDebugCapture:()=>null,buildVideoEvidenceBundle:()=>({}),
 verifyVideoFocusReview:()=>({startMs:0,endMs:12000,frameTimesMs:[6000]}),lifeMemory:{},buildVideoExplorationEvent:()=>({experience:{}}),
 persistFreshVideoDetail:async({readCurrent})=>{assert.equal(readCurrent(),true);settled++;return {eventStatus:'recorded',ok:true}},attachVideoObservationReceipt:o=>o,log(){},
 sendJson:(_res,status,body)=>({status,body})}
 const request=runInNewContext('(async(req,res,path)=>{'+host.slice(start,end)+'})',ctx)
 const post=()=>request({method:'POST',socket:{remoteAddress:'127.0.0.1'},headers:{}},{},'/api/bili-duty/life-video-gallery/focus')
 const status=()=>request({method:'GET',socket:{remoteAddress:'127.0.0.1'},headers:{}},{},'/api/bili-duty/life-video-gallery/focus/status')
 return {ctx,post,status,metadata,changeGeneration:()=>generation++,changeVision:()=>vision+='x',reads:()=>reads,settled:()=>settled}
}
const turn=()=>new Promise(resolve=>setImmediate(resolve))
test('owner focus rejects a same-account generation change in metadata preflight',async()=>{
 const f=ownerFixture(),request=f.post();await turn();assert.equal(f.metadata.length,1);f.changeGeneration();f.metadata[0].resolve({duration:30});
 assert.equal((await request).status,409);await turn();assert.equal(f.reads(),0);assert.equal(f.ctx.ownerGalleryFocusJob,null)
})
test('owner focus rejects a visual generation change in metadata preflight',async()=>{
 const f=ownerFixture(),request=f.post();await turn();f.changeVision();f.metadata[0].resolve({duration:30});assert.equal((await request).status,409);await turn();assert.equal(f.reads(),0)
})
test('owner focus concurrent preflights cannot replace the in-flight job',async()=>{
 const f=ownerFixture();let release;f.ctx.withLifeVideoVisualLease=async(_root,_opts,run)=>{await new Promise(r=>release=r);return run()}
 const first=f.post(),second=f.post();await turn();assert.equal(f.metadata.length,2);f.metadata[0].resolve({duration:30});assert.equal((await first).status,202);const id=f.ctx.ownerGalleryFocusJob.id
 f.metadata[1].resolve({duration:30});assert.equal((await second).status,409);assert.equal(f.ctx.ownerGalleryFocusJob.id,id);release();await turn();assert.equal(f.reads(),1);assert.equal(f.settled(),1);assert.equal((await f.status()).body.job.status,'verified');f.changeGeneration();assert.equal((await f.status()).body.job,null)
})
// The registered batch reader must retain the same visual generation through
// the asynchronous detail write and use the independently verified focus proof.
test('batch focus uses the same visual generation and focus review through memory settlement',async()=>{
 for(const scenario of ['normal','changed','unbound','cached','stale-diary']){
 const change=scenario==='changed'
 const a=host.indexOf("  tool({\n    name:'bili_life_consider_video'"),b=host.indexOf('  // Owner-only end-to-end',a);assert.ok(a>=0&&b>a)
 let spec,epoch='first',reviewSeen,settled=0,marks=[];const review={startMs:0,endMs:12000,frameTimesMs:[6000],source:'decoded-public-video-focus'}
 const ctx={tool:s=>spec=s,cfg:{masterEnabled:true,visionEnabled:true,visionFrames:12},refreshCfg(){},hasCredential:()=>true,validBv:()=>true,randomUUID,
 accountBinding:{generation:()=>1,status:()=>({blocked:false})},getSessionIntegration:()=>({mode:'active',revision:1}),trustedLifeAccountTag:()=>ACCOUNT,videoVisionState:{get epoch(){return epoch}},videoVisionCurrent:e=>e===epoch,
 lifeWillingness:{},runLifeChosenVideoRead:async()=>({ok:true,lifeViewDepth:'standard',info:{duration:30}}),planGlobalPreviewFocusCandidates:()=>[{}],videoExplorationTier:()=>({}),
 videoDebugAccount:()=>ACCOUNT,longTermMemory:{isBoundAgent:()=>scenario!=='unbound'},verifyLifePublicMetadata:()=>({ok:true}),freshVideoReplayId:()=>'',
 runLifePostOverviewBatchReview:async({readFocus,getAccountTag,onVerifiedWindow})=>{assert.equal(getAccountTag(),ACCOUNT);const result=await readFocus({account:ACCOUNT,plan:{},networkBudgetBytes:1048576,frameBudgetLimit:1});assert.equal(result.ok,!change);assert.equal(getAccountTag(),change?'':ACCOUNT);if(!change){if(scenario!=='cached'){assert.equal(result.observationReceipt?.memoryAdmitted,true);assert.equal(freshVideoExperienceObservationId(result,BV,ACCOUNT),result.observationReceipt.observationId)}if(scenario==='stale-diary')epoch='second';if(onVerifiedWindow)await onVerifiedWindow(result);if(scenario==='normal'){assert.equal(marks.length,1);assert.equal(marks[0].observation_id,result.observationReceipt.observationId);assert.equal(marks[0].observation_kind,'focus')}}return {status:change?'stale-choice':'focused'}},
 liveLifeActivity:{start:()=>()=>{}},parseMaybeJson:x=>x,call:async(name,args,opts)=>{if(name==='bili_session_watch_mark'){assert.equal(opts.isCurrent(),true);marks.push(args);return {ok:true}}return {status:scenario==='cached'?'cached':'analyzed'}},safeVideoDebugCapture:()=>null,buildVideoEvidenceBundle:()=>({}),verifyVideoFocusReview:()=>review,
 buildVideoExplorationEvent:()=>({experience:{}}),persistFreshVideoDetail:async({review,readCurrent})=>{settled++;reviewSeen=review;assert.equal(readCurrent(),true);if(change)epoch='second';assert.equal(readCurrent(),!change);return change?{eventStatus:'not-recorded',reason:'source-changed'}:{ok:false,eventStatus:'coordination-pending',pending:true,reason:'isolated-write-failure'}},
 carryVideoObservationReceipt:(_source,target)=>target,log(){},attachVideoObservationReceipt}
 runInNewContext(host.slice(a,b),ctx);const result=await spec.execute({bvid:BV});assert.equal(settled,scenario==='cached'?0:1);if(scenario!=='cached')assert.equal(reviewSeen,review);assert.equal(marks.length,scenario==='normal'?1:0);assert.equal(result.postOverviewFocus.status,change?'stale-choice':'focused')
 }
})

test('owner replay rejects changed page identity before decode and a mismatched CID before storage',async()=>{
 const f=ownerFixture()
 f.ctx.listLifeVideoGallery=()=>[{id:GALLERY,bvid:BV,part:2,cid:'223'}]
 const moved=f.post();await turn()
 f.metadata.shift().resolve({bvid:BV,part:1,cid:'223',duration:50})
 assert.equal((await moved).body.reason,'gallery-part-changed')
 assert.equal(f.reads(),0)
 f.ctx.verifyVideoFocusReview=()=>({cid:'224',startMs:0,endMs:12000,frameTimesMs:[6000]})
 const request=f.post();await turn()
 f.metadata[0].resolve({bvid:BV,part:2,cid:'223',duration:50})
 await request;await turn()
 assert.equal(f.reads(),1);assert.equal(f.settled(),0)
 assert.equal(f.ctx.ownerGalleryFocusJob.reason,'visual-evidence-unverified')
})

test('owner replay plans the selected part tail and ignores client-supplied page identity',async()=>{
 const {planOwnerGalleryRevisit}=await import('../lib/owner-video-revisit.mjs')
 const f=ownerFixture(),calls=[]
 Object.assign(f.ctx,{planOwnerGalleryRevisit,
   listLifeVideoGallery:()=>[{id:GALLERY,bvid:BV,part:2,cid:'223',at:Date.now(),verified:true}],
   readBody:async()=>({confirm:'OWNER_READ_ONLY_REVISIT',galleryId:GALLERY,bvid:BV,mode:'time',atSeconds:49,part:1,cid:'123'}),
   call:async(name,args,opts)=>{
     assert.ok(opts.beforeDispatch());calls.push(args)
     return name==='bili_video_info'?{bvid:BV,part:2,cid:'223',duration:50}:{status:'analyzed'}
   },
   verifyVideoFocusReview:({plan})=>({part:plan.part,cid:plan.cid,startMs:38000,endMs:50000,frameTimesMs:[49000]})})
 await f.post();await turn()
 assert.equal(calls.length,2)
 for(const args of calls)assert.deepEqual([args.bvid,args.part,args.expected_cid],[BV,2,'223'])
 assert.deepEqual([calls[1].focus_start_seconds,calls[1].focus_end_seconds],[38,50])
 assert.equal(f.settled(),1)
})
