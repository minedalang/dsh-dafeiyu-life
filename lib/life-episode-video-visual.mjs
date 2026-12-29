import {buildVideoPerceptionTimeline} from './video-perception-timeline.mjs'
import {buildVideoEvidenceBundle,videoEvidenceCid} from './video-evidence-bundle.mjs'
import {buildVideoPerceptionHandoff,partialObservation} from './video-perception-handoff.mjs'
/** A genuine visual read, unlike metadata, requires BOTH decoded/preview samples
 * and the corresponding model observation. No model action, title or HTTP
 * metadata alone is a frame receipt. Pure validator for the Life planner. */
const BV=/^BV[0-9A-Za-z]{10}$/
const SOURCE=Object.freeze({'decoded-public-video':'decoded_visual_analysis',
  'low-resolution-preview':'preview_visual_analysis'})
export function verifyEpisodeVideoVisual({result,bvid,depth}={}){
  if(!BV.test(String(bvid||''))||!['standard','deep'].includes(depth)||
     result?.ok!==true||result.bvid!==bvid||result.viewDepth!==depth||
     result?.visual?.ok!==true||!['analyzed','cached'].includes(result.visual.status)||
     result.videoEvidence?.verifiedContent!==true)return null
  // Explicit nested identities must agree with the requested video. Legacy
  // receipts without an optional nested identity keep their existing contract.
  if([result.info,result.visual,result.videoEvidence,result.perceptionHandoff,
      result.perceptionHandoff?.video].some(x=>x?.bvid!=null&&x.bvid!==bvid)||
     !Array.isArray(result.videoEvidence.sources))return null
  const video=result.perceptionHandoff?.video,source=video?.source
  const frameCount=Number(video?.frameCount),times=video?.frameTimesMs
  if(!SOURCE[source]||!Number.isSafeInteger(frameCount)||frameCount<1||frameCount>48||
     !Array.isArray(times)||times.length!==frameCount||
     !String(video.modelDescription||'').trim())return null
  const duration=Number(result.info?.duration)
  if(!Number.isFinite(duration)||duration<=0||duration>3*3600)return null
  let last=-1
  for(const at of times){if(!Number.isSafeInteger(at)||at<0||at>duration*1000||at<=last)return null;last=at}
  const proof=result.videoEvidence.sources.find(x=>x?.kind===SOURCE[source]&&
    ['cached','analyzed'].includes(x.status)&&Array.isArray(x.timePointsMs)&&
    x.timePointsMs.length===times.length&&x.timePointsMs.every((t,i)=>t===times[i]))
  if(!proof)return null
  const speech=verifyEpisodeVideoSpeech({result,bvid})
  return {ok:true,bvid,depth,frameCount,source,firstAtMs:times[0],lastAtMs:last,
    ...(videoEvidenceCid(proof.cid)?{cid:videoEvidenceCid(proof.cid)}:{}),
    ...(speech?{speechSource:speech.source}:{}),
    ...(result.visual.status==='analyzed'&&result.memoryWrite?.status==='recorded'&&result.memoryWrite?.detailStatus==='recorded'&&/^e-[a-f0-9]{18}$/.test(String(result.memoryWrite.memoryId||''))?{experienceMemoryId:result.memoryWrite.memoryId}:{})}
}


// A part is a visual-only study read. Never mix a first-page speech track,
// duration or comment context into this proof or into BV-level memory.
export function verifyStudyPreview({bvid,selection,visual,capture}){
  const sample=visual?.sampling,cid=videoEvidenceCid(sample?.cid),duration=sample?.part_duration
  const times=visual?.times,focus=selection?.focus,window=visual?.focus_window
  if(!selection||!cid||visual.bvid!==bvid||visual.status!=='analyzed'||sample.part!==selection.part||
    !Number.isSafeInteger(sample.part)||sample.part<1||sample.part>10000||
    !Number.isSafeInteger(duration)||duration<1||duration>10800||
    selection.cid&&selection.cid!==cid||!capture?.images?.length||!Array.isArray(times)||!times.length||
    !Array.isArray(capture.images)||!capture.images.every(image=>Array.isArray(image?.times)&&image.times.length)||
    !times.every((t,i)=>Number.isFinite(t)&&t>=0&&t<=duration&&(!i||t>times[i-1]))||
    sample.strategy!==(focus?'focus-videoshot-storyboard-stratified':'videoshot-storyboard-stratified')||
    JSON.stringify(capture.images.flatMap(image=>image.times))!==JSON.stringify(times))return null
  if(focus?(window?.startSeconds!==focus.startSeconds||window?.endSeconds!==focus.endSeconds||
    times.some(t=>t<focus.startSeconds||t>focus.endSeconds)):window!=null)return null
  const info={bvid,cid,duration,title:sample.part_title},depth='standard'
  const evidence=buildVideoEvidenceBundle({bvid,info,visual})
  if(!evidence?.verifiedContent)return null
  const timeline=buildVideoPerceptionTimeline({bvid,evidence,visual})
  const perceptionHandoff=buildVideoPerceptionHandoff({bvid,depth,info,visual,evidence,timeline})
  const proof=verifyEpisodeVideoVisual({bvid,depth,result:{ok:true,bvid,info,viewDepth:depth,
    visual,videoEvidence:evidence,perceptionHandoff}})
  return proof?.cid===cid&&proof.source==='low-resolution-preview'&&proof.frameCount===times.length?{...proof,part:sample.part}:null
}

/** Reuse the existing same-video evidence/handoff proof independently of visual
 * success. The bounded excerpt is transient public input, not an audio/visual
 * viewing receipt, a new ledger step, or permission to interact. */
export function verifyEpisodeVideoSpeech({result,bvid}={}){
  if(!BV.test(String(bvid||''))||result?.ok!==true||result.bvid!==bvid||
     [result.info,result.subtitle].some(x=>x?.bvid!=null&&x.bvid!==bvid)||
     result.videoEvidence?.schema!=='life-video-evidence/v1'||result.videoEvidence.bvid!==bvid||
     result.perceptionHandoff?.schema!=='life-video-perception-handoff/v1'||result.perceptionHandoff.bvid!==bvid||
     !Array.isArray(result.videoEvidence.sources))return null
  const speech=result.perceptionHandoff.speech
  const kind=speech?.source==='official-subtitles'?'subtitle':speech?.source==='machine-asr'?'asr_transcript':''
  if(!kind||typeof speech.textExcerpt!=='string'||!speech.textExcerpt.trim()||
     !result.videoEvidence.sources.some(x=>x?.kind===kind&&x.status==='verified'))return null
  return {bvid,source:speech.source,textExcerpt:speech.textExcerpt.slice(0,500)}
}

/** A partial read reuses the existing board provenance parser. It is not a
 * completed visual read and must not enter the full-observation dedup index. */
export function verifyEpisodeVideoPartial({result,bvid}={}){
  if(!BV.test(String(bvid||''))||result?.ok!==true||result.bvid!==bvid||result.visual?.status!=='vision_incomplete'||
     [result.info,result.visual,result.videoEvidence,result.perceptionHandoff].some(x=>x?.bvid!=null&&x.bvid!==bvid))return null
  const {cells,frames}=partialObservation(bvid,result.info,result.visual)
  const sampledTimesMs=frames?.timePointsMs||[],describedTimesMs=[...new Set(cells.map(x=>x.atMs))].sort((a,b)=>a-b)
  if(!describedTimesMs.length||describedTimesMs.length>=sampledTimesMs.length)return null
  return {bvid,source:frames.kind==='decoded_video_frames'?'decoded-public-video':'low-resolution-preview',sampledCount:sampledTimesMs.length,describedCount:describedTimesMs.length,frameTimesMs:sampledTimesMs}
}

/** Minimal diary-only footprint, shared by the original social receipt writer
 * and owner timeline. Partial observation is not full visual proof. */
export function partialVideoFootprint(proof){
  if(!['decoded-public-video','low-resolution-preview'].includes(proof?.source)||
     !Number.isSafeInteger(proof.sampledCount)||proof.sampledCount>48||
     !Number.isSafeInteger(proof.describedCount)||proof.describedCount<1||proof.describedCount>=proof.sampledCount)return null
  return {source:proof.source,sampledCount:proof.sampledCount,describedCount:proof.describedCount}
}

/** One replay reference projection, shared by interaction, Life and plans.
 * A matching BV alone is insufficient; cached or another account never lends
 * its gallery to this operation. No disk lookup or model-visible fields. */
export function freshVideoReplayId(result,bvid,accountTag){
  const receipt=result?.observationReceipt
  return Boolean(accountTag)&&receipt?.accountTag===accountTag&&receipt.bvid===bvid&&receipt.kind==='fresh'&&
    /^[a-f0-9]{32}$/.test(String(receipt.visualGalleryId||''))?receipt.visualGalleryId:''
}

/** Owner timeline may join only the same fresh operation whose original
 * producer admitted memory. An explicitly admitted outbox operation may retain
 * its exact ID while pending; the Gateway alone proves a currently clear event.
 * Cache, missing IDs and unadmitted operations never borrow memory. */
export function freshVideoExperienceObservationId(result,bvid,accountTag){
  const receipt=result?.observationReceipt
  return Boolean(accountTag)&&receipt?.accountTag===accountTag&&receipt.bvid===bvid&&receipt.kind==='fresh'&&
    (receipt.memoryStatus==='recorded'||receipt.memoryStatus==='coordination-pending'&&receipt.memoryAdmitted===true)&&
    /^[a-f0-9]{32}$/.test(String(receipt.observationId||''))?receipt.observationId:''
}

/** Project the already verified operation, not a second verification or a
 * persisted ledger. All fields come from this invocation. The caller owns
 * its original scope check and must not attach a receipt on stale results. */
export function attachVideoObservationReceipt(payload,{observationId,bvid,accountTag,visual,proof,frameTimesMs,visualGalleryId='',memoryWrite={},memoryAdmitted=false,phase='global'}={}){
  if(!proof||(!['analyzed','cached'].includes(visual?.status)&&!(phase==='partial'&&visual?.status==='vision_incomplete')&&phase!=='speech'))return payload
  if(phase==='speech'&&(proof.bvid!==bvid||!['official-subtitles','machine-asr'].includes(proof.source)))return payload
  const kind=visual?.status==='cached'?'cached':'fresh'
  const times=Object.freeze([...(frameTimesMs||proof.frameTimesMs||[])])
  // Local reviews can include model prose; the internal proof projects only
  // the already verified sampling footprint, not an extra copy of that prose.
  const {description,frameTimesMs:localTimes,pixelSize,textExcerpt,...footprint}=proof
  const receipt=Object.freeze({observationId,bvid,accountTag,kind,phase,
    proof:Object.freeze({...footprint,...(localTimes?{frameTimesMs:times}:{}),...(Array.isArray(pixelSize)?{pixelSize:Object.freeze([...pixelSize])}:{})}),frameTimesMs:times,
    visualGalleryId:kind==='fresh'&&phase!=='speech'?visualGalleryId:'',memoryStatus:memoryWrite.status,
    ...(kind==='fresh'&&memoryWrite.status==='coordination-pending'&&memoryAdmitted===true?{memoryAdmitted:true}:{}),
    ...(memoryWrite.detailStatus?{detailStatus:memoryWrite.detailStatus}:{}),
    ...(kind==='fresh'&&memoryWrite.memoryId?{memoryId:memoryWrite.memoryId}:{})})
  Object.defineProperty(payload,'observationReceipt',{value:receipt,enumerable:false})
  return payload
}

/** Object spread is intentionally not allowed to serialize the receipt. Keep
 * the same opaque identity when a host wrapper decorates a successful result. */
export function carryVideoObservationReceipt(source,target){
  const receipt=Object.getOwnPropertyDescriptor(source||{},'observationReceipt')?.value
  if(receipt)Object.defineProperty(target,'observationReceipt',{value:receipt,enumerable:false})
  const evidence=Object.getOwnPropertyDescriptor(source||{},'videoFeelingEvidence')
  if(evidence&&!evidence.enumerable)Object.defineProperty(target,'videoFeelingEvidence',{value:evidence.value})
  return target
}

/** Settle an explicitly expressed same-observation feeling without changing
 * the read outcome. The live memory is authoritative for historical feeling;
 * a failed current mood update is reported, never replayed from old memory. */
export function settleVerifiedVideoFeeling({result,accountTag,mood,intensity,additionalFeelings,emotionImprint,ownerSession=false,isCurrent=()=>false,record,update}={}){
  if(!isCurrent()||typeof record!=='function'||typeof update!=='function')return {ok:false,reason:'emotion-source-unavailable'}
  const saved=record({result,accountTag,mood,intensity,additionalFeelings,emotionImprint,isCurrent,...(ownerSession===true?{ownerSession:true}:{})})
  if(saved?.ok!==true||saved.duplicate===true)return saved
  if(!mood||!isCurrent())return {ok:true,historyRecorded:true,currentRecorded:false}
  try{
    const state=update({mood,intensity,additionalFeelings,source:'video-model',eventKey:result.observationReceipt.observationId})
    return {ok:true,historyRecorded:true,currentRecorded:state?.ok===true&&!state.skipped}
  }catch{return {ok:true,historyRecorded:true,currentRecorded:false}}
}

/** Only offer feelings for the exact fresh observation actually projected to
 * the main Session role. A batch's overview ref never identifies its windows. */
export function mainSessionVideoFeelingSource(result,view,accountTag){
  const d=Object.getOwnPropertyDescriptor(result||{},'observationReceipt'),r=d?.value
  if(!d||d.enumerable||result?.ok!==true||view?.ok!==true||r?.kind!=='fresh'||r.memoryStatus!=='recorded'||!r.memoryId||!accountTag||r.accountTag!==accountTag||r.bvid!==result.bvid||view.bvid!==r.bvid)return null
  if(r.phase==='global'){
    const video=view.perceptionHandoff?.video,original=result.perceptionHandoff?.video
    if(video?.observationOrigin!=='fresh'||!video.modelDescription?.trim()||video.modelDescription!==original?.modelDescription||result.visual?.status!=='analyzed')return null
    return result
  }
  if(r.phase==='focus'){
    const evidence=Object.getOwnPropertyDescriptor(result,'videoFeelingEvidence')
    if(!evidence||evidence.enumerable||evidence.value?.visual?.status!=='analyzed'||!view.review?.description?.trim()||view.review.description!==result.review?.description)return null
    return carryVideoObservationReceipt(result,{...result,...evidence.value})
  }
  return null
}
