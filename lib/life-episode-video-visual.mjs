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
    ...(speech?{speechSource:speech.source}:{}),
    ...(result.visual.status==='analyzed'&&result.memoryWrite?.status==='recorded'&&result.memoryWrite?.detailStatus==='recorded'&&/^e-[a-f0-9]{18}$/.test(String(result.memoryWrite.memoryId||''))?{experienceMemoryId:result.memoryWrite.memoryId}:{})}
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

/** One replay reference projection, shared by interaction, Life and plans.
 * A matching BV alone is insufficient; cached or another account never lends
 * its gallery to this operation. No disk lookup or model-visible fields. */
export function freshVideoReplayId(result,bvid,accountTag){
  const receipt=result?.observationReceipt
  return Boolean(accountTag)&&receipt?.accountTag===accountTag&&receipt.bvid===bvid&&receipt.kind==='fresh'&&
    /^[a-f0-9]{32}$/.test(String(receipt.visualGalleryId||''))?receipt.visualGalleryId:''
}

/** Owner timeline may join only the same fresh operation whose original
 * producer admitted memory. The Gateway independently reads the live episode.
 * Cache, missing IDs and pending/unrecorded operations never borrow memory. */
export function freshVideoExperienceObservationId(result,bvid,accountTag){
  const receipt=result?.observationReceipt
  return Boolean(accountTag)&&receipt?.accountTag===accountTag&&receipt.bvid===bvid&&receipt.kind==='fresh'&&
    receipt.memoryStatus==='recorded'&&/^[a-f0-9]{32}$/.test(String(receipt.observationId||''))?receipt.observationId:''
}

/** Project the already verified operation, not a second verification or a
 * persisted ledger. All fields come from this invocation. The caller owns
 * its original scope check and must not attach a receipt on stale results. */
export function attachVideoObservationReceipt(payload,{observationId,bvid,accountTag,visual,proof,frameTimesMs,visualGalleryId='',memoryWrite={},phase='global'}={}){
  if(!proof||!['analyzed','cached'].includes(visual?.status))return payload
  const kind=visual.status==='cached'?'cached':'fresh'
  const times=Object.freeze([...(frameTimesMs||proof.frameTimesMs||[])])
  // Local reviews can include model prose; the internal proof projects only
  // the already verified sampling footprint, not an extra copy of that prose.
  const {description,frameTimesMs:localTimes,pixelSize,...footprint}=proof
  const receipt=Object.freeze({observationId,bvid,accountTag,kind,phase,
    proof:Object.freeze({...footprint,...(localTimes?{frameTimesMs:times}:{}),...(Array.isArray(pixelSize)?{pixelSize:Object.freeze([...pixelSize])}:{})}),frameTimesMs:times,
    visualGalleryId:kind==='fresh'?visualGalleryId:'',memoryStatus:memoryWrite.status,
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
  return target
}
