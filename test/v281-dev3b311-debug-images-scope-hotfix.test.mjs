import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {settleVerifiedVideoReplay,listLifeVideoGallery,readLifeVideoGalleryImage} from '../lib/life-video-gallery.mjs'
import {buildLifeTimeline} from '../lib/life-timeline.mjs'
import {runInNewContext} from 'node:vm'
import {randomUUID} from 'node:crypto'
import {verifyLifePublicMetadata} from '../lib/life-public-metadata.mjs'
import {verifyEpisodeVideoVisual,verifyEpisodeVideoSpeech,verifyEpisodeVideoPartial,freshVideoExperienceObservationId,attachVideoObservationReceipt,carryVideoObservationReceipt} from '../lib/life-episode-video-visual.mjs'
import {settleVideoTodoRead} from '../lib/life-video-episode-evidence.mjs'
import {explainVideoVisionFailure,videoObservationOutcome,videoReadDiagnostic} from '../lib/video-visual-failure.mjs'

// Execute the actual production function body against fully mocked, read-only
// tool receipts. A text-only / regex assertion cannot detect a block-scoped
// variable leaking out of the observation try/finally.
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
const begin=source.indexOf('  const executeWatchVideo = async(args={},internal={}) => {')
const end=source.indexOf("\n  tool({\n    name:'bili_watch_video'",begin)
assert.ok(begin>=0&&end>begin,'production video handler must be found')
const handler=source.slice(begin,end)

function mockWatch({vision=true,dryRun=true}={}){
  const bv='BV1234567890'
  const calls=[],visualCalls=[]
  const currentJob={id:'debug',account:'owner',status:'running',updatedAt:Date.now()}
  const capture={id:'abcdef0123456789abcdef0123456789',kind:'storyboard',bvid:bv,
    images:[{kind:'storyboard',file:'storyboard-01.jpg',times:[0],resolution:'384x216'}]}
  const ctx={
    cfg:{masterEnabled:true,visionEnabled:vision,transcribe:false},
    videoVisionState:{epoch:'fixture-epoch'},videoVisionCurrent:epoch=>epoch==='fixture-epoch'&&vision,
    videoDebugJob:currentJob,videoDebugExpiry:1800000,lastLifeVideoDebug:null,stateDir:'/tmp/stub',
    lastLifeVisionActivity:null,readProductionVisionStatus:()=>null,explainVideoVisionFailure,verifyEpisodeVideoVisual,verifyEpisodeVideoSpeech,verifyEpisodeVideoPartial,freshVideoExperienceObservationId,attachVideoObservationReceipt,carryVideoObservationReceipt,videoObservationOutcome,videoReadDiagnostic,
    videoDebugAccount:()=> 'owner',trustedLifeAccountTag:()=> 'account-tag',refreshCfg:()=>{},
    hasCredential:()=>true,validBv:x=>x===bv,
    call:async(name,args)=>{
      calls.push(name)
      if(name==='bili_video_info')return {title:'仅用于模拟的公开视频',author:'example'}
      if(name==='bili_subtitle')return {text:'模拟字幕'}
      if(name==='bili_preview_vision'){visualCalls.push(args);return {status:'analyzed',description:'模拟图像描述',debugCapture:capture}}
      if(name==='bili_danmaku')return {items:[]}
      return {ok:true}
    },
    callOwnerVideoDebugVision:async args=>ctx.call('bili_preview_vision',args),
    visionDecision:()=>({attempt:vision,kind:vision?'enabled':'unavailable',depth:vision?'standard':'skim',reason:'fixture'}),
    resolvedVisionMode:()=> 'independent_local',
    liveLifeActivity:{start:()=>()=>{}},parseMaybeJson:x=>x,
    beginVideoObservationRead:async(run,complete)=>{const start=Date.now();
      try{return await run()}finally{complete?.(Date.now()-start)}},
    safeVideoDebugCapture:(value,bvid)=>value?.bvid===bvid?value:null,
    buildVideoEvidenceBundle:()=>({sources:[]}),planVideoFocusReview:()=>null,
    buildVideoPerceptionTimeline:()=>({}),
    buildVideoPerceptionHandoff:()=>({speech:{},video:{},timeAlignment:{},review:{}}),
    saveVideoDebugSummary:()=>true,log:()=>{},
    buildVideoExplorationEvent:()=>null,
    setTimeout,clearTimeout,Date,randomUUID,
  }
  runInNewContext(`${handler}\n globalThis.executeWatchVideoTest=executeWatchVideo`,ctx)
  return {run:ctx.executeWatchVideoTest,ctx,calls,visualCalls,bv,dryRun}
}

test('Debug without visual receipt still returns Life input instead of throwing at try/finally boundary',async()=>{
  const m=mockWatch({vision:false})
  const row=await m.run({bvid:m.bv,__debugDryRun:true,view_depth:'skim',record_session:false,include_comments:false,include_danmaku:false})
  assert.equal(row.ok,true)
  assert.equal(row.action,'watch')
  assert.equal(m.ctx.videoDebugJob.images.length,0)
})

test('Debug with visual JPEG receipt keeps scoped capture through Life output stage',async()=>{
  const m=mockWatch({vision:true})
  const row=await m.run({bvid:m.bv,__debugDryRun:true,view_depth:'standard',record_session:false,include_comments:false,include_danmaku:false})
  assert.equal(row.ok,true)
  assert.ok(m.calls.includes('bili_preview_vision'))
  assert.equal(m.ctx.videoDebugJob.images.length,1)
  assert.equal(m.ctx.videoDebugJob.images[0].kind,'storyboard')
  assert.equal(row.visual?.debugCapture,undefined,'debug image metadata must not enter model-visible Life input')
})

test('non-Debug Life read also retains transient image receipt after observation cleanup',async()=>{
  const m=mockWatch({vision:true,dryRun:false})
  const row=await m.run({bvid:m.bv,record_session:false,include_comments:false,include_danmaku:false}, {lifeChoiceVerified:false})
  assert.equal(row.ok,true)
  assert.equal(m.ctx.lastLifeVideoDebug?.images?.length,1)
  assert.equal(m.ctx.lastLifeVideoDebug?.payload?.visual?.debugCapture,undefined)
})


test('owner read-only Debug defaults to official videoshot; reason cannot impersonate Life choice',async()=>{
  const m=mockWatch({vision:true})
  const result=await m.run({bvid:m.bv,__debugDryRun:true,view_depth:'standard',
    record_session:false,include_comments:false,include_danmaku:false})
  assert.equal(m.visualCalls.length,1)
  assert.equal(m.visualCalls[0].perception_source,'preview')
  assert.equal(m.visualCalls[0].capture_for_debug,true)
  assert.equal(result.visionDecision,'owner-debug-standard')
  assert.equal(result.observationInitiator,'owner-manual-debug')
  assert.equal(result.debugPerceptionSourceRequested,'preview')
  assert.equal(m.ctx.lastLifeVideoDebug,null,'owner Debug must not appear as actual Life watching')
})

test('owner can explicitly test original decoding without changing the Life production source',async()=>{
  const original=mockWatch({vision:true})
  const observed=await original.run({bvid:original.bv,__debugDryRun:true,view_depth:'standard',
    record_session:false,include_comments:false,include_danmaku:false},
    {debugPerceptionSource:'adaptive'})
  assert.equal(original.visualCalls[0].perception_source,'adaptive')
  assert.equal(observed.debugPerceptionSourceRequested,'adaptive')
  assert.equal(observed.visionDecision,'owner-debug-standard')
  const life=mockWatch({vision:true})
  await life.run({bvid:life.bv,view_depth:'standard',record_session:false,
    include_comments:false,include_danmaku:false},{lifeChoiceVerified:true})
  assert.equal(life.visualCalls[0].perception_source,'preview')
  const direct=mockWatch({vision:true})
  await direct.run({bvid:direct.bv,view_depth:'standard',record_session:false,
    include_comments:false,include_danmaku:false})
  assert.equal(direct.visualCalls[0].perception_source,'adaptive')
})


test('dev22 Life may elect ordinary global vision; owner 48-frame budget applies to preview sampling without a pre-watch deep choice',async()=>{
  const life=mockWatch({vision:true})
  const row=await life.run({bvid:life.bv,view_depth:'standard',record_session:false,
    include_comments:false,include_danmaku:false},{lifeChoiceVerified:true})
  assert.equal(life.visualCalls.length,1)
  assert.equal(life.visualCalls[0].perception_source,'preview')
  assert.equal(life.visualCalls[0].view_depth,'deep','sampling depth is budget not pre-watch choice')
  assert.equal(row.viewDepth,'standard','Life did not decide to deep-focus before watching')
  const debug=mockWatch({vision:true})
  await debug.run({bvid:debug.bv,__debugDryRun:true,view_depth:'standard',
    record_session:false,include_comments:false,include_danmaku:false},
    {debugPerceptionSource:'preview',debugTwoStageGlobalOverview:true})
  assert.equal(debug.visualCalls[0].view_depth,'deep')
  const simple=mockWatch({vision:true})
  await simple.run({bvid:simple.bv,__debugDryRun:true,view_depth:'standard',
    record_session:false,include_comments:false,include_danmaku:false},
    {debugPerceptionSource:'preview'})
  assert.equal(simple.visualCalls[0].view_depth,'standard',
    'ordinary single-stage owner debug does not silently expand budget')
  const adaptive=mockWatch({vision:true})
  await adaptive.run({bvid:adaptive.bv,__debugDryRun:true,view_depth:'standard',
    record_session:false,include_comments:false,include_danmaku:false},
    {debugPerceptionSource:'adaptive',debugTwoStageGlobalOverview:true})
  assert.equal(adaptive.visualCalls[0].view_depth,'deep')
  assert.equal(adaptive.visualCalls[0].perception_source,'adaptive',
    'source selection remains independent from sampling budget')
})

test('shared Life observation respects explicit gallery permission and revocation after metadata',async()=>{
 const friend=mockWatch({vision:true,dryRun:false});friend.ctx.platformReady=()=>true
 const result=await friend.run({bvid:friend.bv,view_depth:'standard',record_session:false,include_comments:false,include_danmaku:false,explorationPurpose:'shared-video-observation'},{lifeChoiceVerified:true,readCurrent:()=>true,galleryReadCurrent:()=>false});assert.equal(result.ok,true);assert.equal(friend.visualCalls[0].capture_for_gallery,undefined)
 const revoked=mockWatch({vision:true,dryRun:false});const denied=await revoked.run({bvid:revoked.bv,view_depth:'standard',record_session:false},{lifeChoiceVerified:true,readCurrent:()=>false});assert.equal(denied.reason,'authorization-changed');assert.equal(revoked.visualCalls.length,0)
})

test('fresh shared-video receipt is bound to the exact existing Life episode before global dedup',async()=>{
 const m=mockWatch({vision:true,dryRun:false}),share='a'.repeat(24),writes=[]
 const proof={ok:true,bvid:m.bv,depth:'standard',source:'low-resolution-preview',frameCount:1}
 m.ctx.verifyEpisodeVideoVisual=()=>proof
 m.ctx.lifeOpportunities={intentions:()=>[{id:'other',sourceId:'friend-shared-bili-link:'+'b'.repeat(24),selectedBvid:m.bv},{id:'correct',sourceId:'friend-shared-bili-link:'+share,selectedBvid:m.bv}],recordVideoVisual:(id,p,scope)=>{writes.push([id,p,scope]);return {ok:true}},rememberVerifiedVideoVisual:()=>{throw Error('should not duplicate exact episode receipt')}}
 const result=await m.run({bvid:m.bv,view_depth:'standard',record_session:false,include_comments:false,include_danmaku:false,explorationPurpose:'shared-video-observation'},{lifeChoiceVerified:true,sharedLinkId:share,readCurrent:()=>true,galleryReadCurrent:()=>false});assert.equal(result.ok,true);assert.deepEqual(structuredClone(writes),[['correct',proof,'account-tag']])
})

// Actual host watch handler: the gallery returned by this invocation, not the last BV match.
test('main Session diary uses the exact gallery receipt after saving; no gallery on failure or account change',async()=>{
 const m=mockWatch({vision:true,dryRun:false}),saved=[],order=[]
 m.ctx.randomUUID=randomUUID;m.ctx.verifyLifePublicMetadata=verifyLifePublicMetadata
 m.ctx.platformReady=()=>true;m.ctx.verifyEpisodeVideoVisual=()=>({frameCount:1})
 let gallery='a'.repeat(32),account='owner'
 m.ctx.videoDebugAccount=()=>account
 m.ctx.settleVerifiedVideoReplay=()=>{order.push('gallery');return gallery?{ok:true,id:gallery}:{ok:false,reason:'save-failed'}}
 const original=m.ctx.call
 m.ctx.call=async(name,args,opts)=>{
  if(name==='bili_video_info')return {bvid:m.bv,title:'测试视频',author:'example',duration:30}
  if(name==='bili_session_watch_mark'){assert.equal(opts.isCurrent(),true);order.push('ledger');saved.push(args);return {ok:true}}
  return original(name,args,opts)
 }
 const run=()=>m.run({bvid:m.bv,view_depth:'standard',include_comments:false,include_danmaku:false},{galleryReadCurrent:()=>true})
 assert.equal((await run()).ok,true);gallery='b'.repeat(32);assert.equal((await run()).ok,true);gallery='';assert.equal((await run()).ok,true)
 assert.deepEqual(saved.map(x=>x.visual_gallery_id),['a'.repeat(32),'b'.repeat(32),''])
 assert.equal(new Set(saved.map(x=>x.observation_id)).size,3);assert.deepEqual(order,['gallery','ledger','gallery','ledger','gallery','ledger'])
 assert.ok(saved.every(x=>x.expected_account==='owner'&&x.bvid===m.bv))
 m.ctx.settleVerifiedVideoReplay=()=>{account='other';return {ok:true,id:'c'.repeat(32)}}
 await run();assert.equal(saved.length,3,'account change cannot bind previous observation to new account')
})


test('native observation propagates current-read scope to each media dispatch and discards revoked receipts',async()=>{
 const m=mockWatch({vision:true,dryRun:false});m.ctx.cfg.transcribe=true
 let current=true,release,started;const waiting=new Promise(r=>{started=r}),gate=new Promise(r=>{release=r}),seen=new Map(),original=m.ctx.call
 m.ctx.call=async(name,args,opts)=>{
  seen.set(name,opts);assert.equal(opts.isCurrent(),true)
  if(name==='bili_preview_vision'){assert.equal(opts.beforeDispatch,undefined);await gate;return original(name,args,opts)}
  assert.equal(opts.beforeDispatch(),true)
  if(name==='bili_subtitle')return {text:''}
  if(name==='bili_transcribe_safe'){started();await gate;return {text:'late ASR receipt'}}
  return original(name,args,opts)
 }
 const job=m.run({bvid:m.bv,view_depth:'standard',record_session:false},{lifeChoiceVerified:true,readCurrent:()=>current})
 await Promise.race([waiting,job.then(()=>{throw Error('ASR did not dispatch')})])
 current=false;for(const opts of seen.values())assert.equal(opts.isCurrent(),false)
 release();const result=await job;assert.equal(result.ok,false);assert.equal(result.reason,'authorization-changed')
 for(const name of ['bili_video_info','bili_preview_vision','bili_subtitle','bili_transcribe_safe','bili_comments','bili_danmaku'])assert.ok(seen.has(name),name)
 assert.equal(m.ctx.lastLifeVideoDebug,null)
})


test('native metadata dispatch checks the same Episode scope after waiting in the worker queue',async()=>{
 const m=mockWatch({vision:false,dryRun:false});let current=true,dispatched=0,entered=false
 m.ctx.call=async(name,args,opts)=>{
  assert.equal(name,'bili_video_info')
  assert.equal(opts?.isCurrent?.(),true)
  entered=true;current=false
  if(opts?.beforeDispatch?.()!==false)dispatched++
  throw Error('cancelled while queued')
 }
 const result=await m.run({bvid:m.bv,record_session:false},{readCurrent:()=>current})
 assert.equal(entered,true);assert.equal(dispatched,0);assert.equal(result.reason,'authorization-changed');assert.equal(m.ctx.lastLifeVideoDebug,null)
})

test('main Session watch passes cancellation and account scope to the actual shared media handler',async()=>{
 const start=source.indexOf("  tool({\n    name:'bili_watch_video'")
 const end=source.indexOf('  // An unfamiliar BV',start)
 let spec,generation=1,policy={mode:'life',revision:1},bound=true,guard
 const ac=new AbortController(),m=mockWatch({vision:false,dryRun:false})
 const ctx={tool:s=>{spec=s},accountBinding:{generation:()=>generation},getSessionIntegration:()=>policy,
  longTermMemory:{isBoundAgent:()=>bound},executeWatchVideo:(args,internal)=>{
   guard=internal.readCurrent;return m.run({...args,record_session:false},internal)
  }}
 runInNewContext(source.slice(start,end),ctx)
 const original=m.ctx.call
 m.ctx.call=async(name,args,opts)=>{
  assert.equal(opts?.isCurrent?.(),true)
  if(name==='bili_subtitle')ac.abort()
  return original(name,args,opts)
 }
 const result=await spec.execute({bvid:m.bv,include_comments:false,include_danmaku:false},{agent:{},signal:ac.signal})
 assert.equal(typeof guard,'function');assert.equal(guard(),false);assert.equal(result.reason,'authorization-changed')
 assert.equal(m.ctx.lastLifeVideoDebug,null)
})

test('accepted video TODO forwards its existing account and session guard to the shared media reader',async()=>{
 const start=source.indexOf('  const executeOwnerTodo = async task => {')
 const end=source.indexOf("    if(task?.type==='like_video'){",start)
 let current=true,guard
 const task={id:'todo-fixture',type:'watch_video',bvid:'BV1234567890'}
 const m=mockWatch({vision:false,dryRun:false})
 const ctx={refreshCfg:()=>{},cfg:{masterEnabled:true},hasCredential:()=>true,WRITE_TODO_TYPES:new Set(),settleVideoTodoRead,
  readActionContext:{getStore:()=>({sourceId:task.id,galleryReadCurrent:()=>current})},
  executeWatchVideo:(args,internal)=>{guard=internal.readCurrent;return m.run(args,internal)}}
 const run=runInNewContext(source.slice(start,end)+'\n}; executeOwnerTodo',ctx)
 const original=m.ctx.call
 m.ctx.call=async(name,args,opts)=>{
  assert.equal(opts?.isCurrent?.(),true)
  if(name==='bili_subtitle')current=false
  return original(name,args,opts)
 }
 const result=await run(task)
 assert.equal(typeof guard,'function');assert.equal(guard(),false);assert.equal(result.ok,false)
 assert.equal(m.ctx.lastLifeVideoDebug,null)
})

// Real host watch function + real account-scoped gallery files. Each caller gets
// its own actual receipt, rather than searching by BV or time after the fact.
test('fresh public shared observations save exact replay before the Episode and keep raw diagnostics separate',async()=>{
 const root=mkdtempSync(join(tmpdir(),'shared-observation-replay-'))
 try{
  for(const role of ['owner','friend','stranger']){
   const m=mockWatch({vision:true,dryRun:false}),scope='a'.repeat(16),share='a'.repeat(24),order=[],capture='abcdef0123456789abcdef0123456789',folder=join(root,role)
   mkdirSync(join(folder,'vision-perception-captures',capture),{recursive:true})
   const jpeg=Buffer.from([0xff,0xd8,0xff,0xd9]);writeFileSync(join(folder,'vision-perception-captures',capture,'storyboard-01.jpg'),jpeg)
   m.ctx.stateDir=folder;m.ctx.platformReady=()=>true;m.ctx.trustedLifeAccountTag=()=>scope
   const proof={ok:true,bvid:m.bv,depth:'standard',source:'low-resolution-preview',frameCount:1}
   m.ctx.verifyEpisodeVideoVisual=()=>proof
   m.ctx.settleVerifiedVideoReplay=(...args)=>{order.push('save');return settleVerifiedVideoReplay(...args)}
   let written
   m.ctx.lifeOpportunities={intentions:()=>[{id:'correct',sourceId:'friend-shared-bili-link:'+share,selectedBvid:m.bv}],recordVideoVisual:(id,p,tag)=>{assert.equal(id,'correct');assert.equal(tag,scope);order.push('episode');written=p;return {ok:true}}}
   const row=await m.run({bvid:m.bv,view_depth:'standard',record_session:false,include_comments:false,include_danmaku:false,explorationPurpose:'shared-video-observation'},{lifeChoiceVerified:true,sharedLinkId:share,readCurrent:()=>true,rawDiagnosticCurrent:()=>role==='owner'})
   const observedId=row.observationReceipt.visualGalleryId
   assert.equal(row.observationReceipt.accountTag,scope);assert.equal(row.observationReceipt.kind,'fresh');assert.equal(row.observationReceipt.bvid,m.bv);assert.ok(!JSON.stringify(row).includes(observedId))
   assert.equal(row.ok,true);assert.equal(m.visualCalls[0].capture_for_gallery,true)
   assert.equal(m.visualCalls[0].retain_gallery_diagnostic_raw,role==='owner'?undefined:false)
   assert.deepEqual(order,['save','episode']);assert.equal(written.visualGalleryId,observedId)
   const gallery=listLifeVideoGallery(folder,scope)[0];assert.equal(gallery.id,observedId)
   assert.deepEqual(readLifeVideoGalleryImage(folder,scope,observedId,gallery.images[0].file),jpeg)
   assert.equal(listLifeVideoGallery(folder,'b'.repeat(16)).length,0)
   assert.equal(row.visualGalleryId,undefined);assert.equal(row.visual.debugCapture,undefined)
   const diary=buildLifeTimeline({explorationEvidence:[{action:'observe-video',at:Date.now()-100,bvid:m.bv,title:'fixture',frameCount:1,viewDepth:'standard',visualSource:'low-resolution-preview',visualGalleryId:written.visualGalleryId}]})
   assert.equal(diary.find(x=>x.type==='life-visual').visualGalleryId,observedId)
  }
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('replay persistence failure does not fabricate a gallery or invalidate verified public observation',async()=>{
 const m=mockWatch({vision:true,dryRun:false}),share='a'.repeat(24);m.ctx.platformReady=()=>true
 m.ctx.verifyEpisodeVideoVisual=()=>({ok:true,bvid:m.bv,frameCount:1})
 m.ctx.settleVerifiedVideoReplay=()=>({ok:false,reason:'save-failed'})
 let written;m.ctx.lifeOpportunities={intentions:()=>[{id:'correct',sourceId:'friend-shared-bili-link:'+share,selectedBvid:m.bv}],recordVideoVisual:(_id,p)=>{written=p;return {ok:true}}}
 const result=await m.run({bvid:m.bv,view_depth:'standard',record_session:false,include_comments:false,include_danmaku:false,explorationPurpose:'shared-video-observation'},{lifeChoiceVerified:true,sharedLinkId:share,readCurrent:()=>true})
 assert.equal(result.ok,true);assert.ok(written);assert.equal(written.visualGalleryId,undefined);assert.equal(result.observationReceipt.visualGalleryId,'')
})

test('accepted visual plan uses the same admission and per-video lease, does not complete on metadata-only or busy result',async()=>{
 const start=source.indexOf('  const executeOwnerTodo = async task => {'),end=source.indexOf("    if(task?.type==='like_video'){",start)
 const task={id:'todo-fixture',type:'watch_video',bvid:'BV1234567890'},scope='a'.repeat(16)
 let events=[],busy=false,admissionBlocked=false,current=true,result={ok:true,bvid:task.bvid,viewDepth:'standard',info:{title:'fixture'}}
 const ctx={refreshCfg:()=>{},cfg:{masterEnabled:true},hasCredential:()=>true,WRITE_TODO_TYPES:new Set(),settleVideoTodoRead,
   stateDir:'/fixture',trustedLifeAccountTag:()=>scope,isLifeResourceAdmissionError:e=>e.workNotStarted===true,
   readActionContext:{getStore:()=>({sourceId:task.id,galleryReadCurrent:()=>current,viewDepth:'standard'})},
   lifeResourceScheduler:{run:async(options,fn)=>{events.push('capacity');assert.equal(options.resources.vision,1);if(admissionBlocked)throw Object.assign(Error('fixture'),{workNotStarted:true,code:'life-resource-wait-timeout'});return fn(()=>events.push('release'))}},
   withLifeVideoVisualLease:async(_dir,target,fn)=>{events.push('lease');assert.equal(target.accountTag,scope);assert.equal(target.bvid,task.bvid);return busy?{ok:false,reason:'video-visual-busy'}:fn()},
   executeWatchVideo:async(args,internal)=>{events.push('read');assert.equal(args.view_depth,'standard');assert.equal(internal.readCurrent(),true);internal.releaseVisionCapacity();return result}}
 const run=runInNewContext(source.slice(start,end)+'\n}; executeOwnerTodo',ctx)
 assert.equal((await run(task)).ok,false);assert.deepEqual(events,['capacity','lease','read','release'])
 events=[];busy=true;assert.equal((await run(task)).error,'video-visual-busy');assert.deepEqual(events,['capacity','lease'])
 events=[];busy=false;current=false;assert.equal((await run(task)).error,'authorization-changed');assert.deepEqual(events,['capacity','lease'])
 events=[];current=true;admissionBlocked=true;assert.equal((await run(task)).error,'life-resource-wait-timeout');assert.deepEqual(events,['capacity'])
})

test('authorized accepted plan shares the actual operation identity with deep memory and the internal receipt',async()=>{
 const m=mockWatch({vision:true,dryRun:false}),scope='a'.repeat(16)
 m.ctx.platformReady=()=>true;m.ctx.trustedLifeAccountTag=()=>scope
 let operation,stored
 m.ctx.buildVideoExplorationEvent=args=>{operation=args.operationId;return {key:'video-explore:'+operation,accountTag:scope,experience:{}}}
 m.ctx.persistFreshVideoDetail=async({event,account,readCurrent})=>{assert.equal(account,scope);assert.equal(readCurrent(),true);stored=event.key;return {ok:true,eventStatus:'recorded',memoryId:'e-'+'a'.repeat(18)}}
 m.ctx.verifyEpisodeVideoVisual=()=>({ok:true,bvid:m.bv,frameCount:1})
 m.ctx.settleVerifiedVideoReplay=()=>({ok:false,reason:'no-fixture-images'})
 const row=await m.run({bvid:m.bv,view_depth:'standard',record_session:false,include_comments:false,include_danmaku:false,explorationPurpose:'accepted-todo'},{readCurrent:()=>true,galleryReadCurrent:()=>true,planReadCurrent:()=>true})
 assert.equal(row.ok,true);assert.equal(row.memoryWrite.detailStatus,'recorded');assert.equal(row.observationReceipt.observationId,operation);assert.equal(stored,'video-explore:'+operation);assert.match(operation,/^[a-f0-9]{32}$/)
 assert.ok(!JSON.stringify(row).includes(operation))
})

test('shallow public read forwards current source into the real coordinator and reports rejected admission',async()=>{
 const {createLifeMemoryCoordinator}=await import('../lib/life-memory-coordinator.mjs')
 for(const revoke of ['source','account','none']){
  const dir=mkdtempSync(join(tmpdir(),'shallow-video-scope-'));let account='a'.repeat(16),current=true,writes=0
  try{
   const m=mockWatch({vision:false,dryRun:false});m.ctx.trustedLifeAccountTag=()=>account
   m.ctx.buildVideoExplorationEvent=args=>({kind:'watch',key:'video-explore:'+args.operationId,accountTag:account,bvid:m.bv,title:'fixture'})
   const coordinator=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:{recordEvents(){writes++;return {ok:true}}},lifeReflection:{addEvents:()=>({ok:true})},getAccountTag:()=>account})
   m.ctx.lifeMemoryCoordinator={recordEvents(events,opts){const queued=coordinator.recordEvents(events,opts);if(revoke==='source')current=false;if(revoke==='account')account='b'.repeat(16);return queued}}
   const row=await m.run({bvid:m.bv,view_depth:'skim',record_session:false,include_comments:false,include_danmaku:false},{readCurrent:()=>current})
   assert.equal(writes,revoke==='none'?1:0,revoke)
   if(revoke==='source')assert.equal(row.ok,false)
   else assert.equal(row.memoryWrite.status,revoke==='none'?'recorded':'not-recorded')
  }finally{rmSync(dir,{recursive:true,force:true})}
 }
})

// A real observation can finish before the memory coordinator finishes. Old
// visual evidence must not be projected after a disable/re-enable generation.
test('watch drops stale visual evidence after asynchronous memory settlement but keeps public metadata',async()=>{
 const m=mockWatch({vision:true,dryRun:false});let epoch='fixture-epoch';let stored=0
 m.ctx.videoVisionCurrent=e=>e===epoch
 m.ctx.buildVideoExplorationEvent=()=>({experience:{}})
 m.ctx.persistFreshVideoDetail=async({readCurrent})=>{assert.equal(readCurrent(),true);stored++;epoch='next-epoch';assert.equal(readCurrent(),false);return {eventStatus:'not-recorded',reason:'source-changed'}}
 m.ctx.buildVideoPerceptionHandoff=({visual})=>({video:visual?.status==='analyzed'?{modelDescription:'observed'}:null})
 const row=await m.run({bvid:m.bv,view_depth:'standard',record_session:false,include_comments:false,include_danmaku:false},{lifeChoiceVerified:true,readCurrent:()=>true})
 assert.equal(stored,1);assert.equal(row.ok,true);assert.equal(row.visual.status,'vision-disabled');assert.equal(row.perceptionHandoff.video,null);assert.equal(row.observationReceipt,undefined)
})
