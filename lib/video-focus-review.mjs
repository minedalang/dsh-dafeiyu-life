/**
 * Suggest bounded, verified focus windows after a trusted overview.
 * This is never permission to read more frames. Only Life may choose a later
 * revisit through the existing willingness/receipt and account gates.
 * Machine-detected changes only supply time candidates; model text only
 * signals uncertainty, never supplies URLs, commands or invented timestamps.
 */
import {decodedFrameProvenanceReason,videoEvidenceCid,differentVideoSourceCid} from './video-evidence-bundle.mjs'
const numeric=x=>typeof x==='number'&&Number.isFinite(x)
const BV=/^BV[A-Za-z0-9]{10}$/
const uncertain=/不清楚|看不清|无法辨认|不确定|可能|似乎|难以|细节|模糊|缺少|尚不能|未覆盖|难以确认|无法判断/i
/** Only machine statuses emitted by trusted adaptive decode paths can reach local debug.
 * Never persist raw exception strings, URLs, external text, or media paths. */
export const KNOWN_FOCUS_TOOL_FAILURE_CODES=new Set([
  'adaptive_internal_error', 'dash_fragment_invalid', 'dash_fragment_too_short', 'dash_indexed_video_unavailable', 'dash_initialization_invalid',
  'dash_range_probe_failed', 'dash_range_probe_http_error', 'dash_segment_budget_insufficient', 'dash_segmentbase_invalid', 'dash_segmentbase_unavailable',
  'dash_sidx_invalid', 'dash_sidx_unavailable', 'dash_sidx_unusable', 'dash_stream_unavailable', 'dash_timeline_not_indexed',
  'decode_frame_limit_exceeded', 'ffmpeg_not_installed', 'ffprobe_not_installed', 'invalid_bvid', 'invalid_depth',
  'invalid_focus_window', 'invalid_frame_budget_limit', 'invalid_frame_plan', 'invalid_network_budget', 'invalid_source',
  'invalid_video_range', 'invalid_view_depth', 'no_decoded_frames', 'no_frames', 'platform_rate_limited',
  'public_playurl_unavailable', 'public_video_metadata_unavailable', 'python_runtime_unavailable', 'too_many_video_redirects', 'unsafe_video_source',
  'video_cdn_connection_failed', 'video_decode_failed', 'video_decode_unavailable', 'video_download_failed', 'video_download_timeout',
  'video_duration_outside_supported_range', 'video_duration_unavailable', 'video_http_error', 'video_identity_mismatch', 'video_mp4_index_invalid',
  'video_mp4_index_probe_failed', 'video_mp4_index_too_large', 'video_mp4_index_unavailable', 'video_mp4_keyframes_unavailable', 'video_network_budget_exhausted',
  'video_range_container_unsupported', 'video_range_download_failed', 'video_range_http_error', 'video_range_identity_mismatch', 'video_range_header_invalid', 'video_range_offset_mismatch', 'video_range_total_changed', 'video_range_etag_changed', 'video_complete_transfer_too_large', 'video_range_length_mismatch',
  'video_range_multipart_unexpected', 'video_range_not_supported', 'video_range_truncated', 'video_sampling_budget_exhausted', 'video_size_invalid',
  'video_size_mismatch', 'video_size_outside_supported_range', 'video_size_unavailable', 'video_source_authority_rejected', 'video_source_dns_unavailable',
  'video_source_domain_rejected', 'video_source_format_rejected', 'video_source_ip_rejected', 'video_source_path_rejected', 'video_source_scheme_rejected',
  'video_window_budget_insufficient', 'vision_error', 'vision_model_unavailable', 'vision_wrapper_failed', 'vision_wrapper_untrusted',
  'window_outside_video', 'preview_failed',
  'preview_http_error', 'preview_network_error', 'preview_address_rejected', 'preview_api_failed', 'preview_unavailable', 'preview_index_invalid', 'preview_decode_failed', 'preview_download_failed',
])
export function planVideoFocusReview({bvid,depth,visual,evidence}={}){
  if(!BV.test(String(bvid||''))||depth!=='deep'||visual?.bvid!==bvid||
    !['analyzed','cached'].includes(visual?.status)||!uncertain.test(String(visual.description||'')))return null
  const source=evidence?.sources?.find(x=>x.kind==='decoded_video_frames')
  const analysis=evidence?.sources?.find(x=>x.kind==='decoded_visual_analysis')
  if(!source||!analysis||!Array.isArray(source.timePointsMs)||source.timePointsMs.length<3)return null
  const sampling=visual?.sampling||{}
  const duration=sampling.video_duration_seconds
  const used=sampling.input_bytes,budget=sampling.network_budget_bytes
  if(!numeric(duration)||duration<8||!Number.isInteger(used)||!Number.isInteger(budget)||used>budget)return null
  const remaining=budget-used
  if(remaining<1048576)return {status:'skipped',reason:'network-budget-exhausted',remainingBytes:Math.max(0,remaining)}
  // Scene cuts are preferred; strong motion is a secondary candidate. Verify
  // that the candidate lies in a genuinely sampled time window before selecting.
  const points=[...(sampling.scene_change_seconds||[]),...(sampling.motion_hotspots_seconds||[])]
  const sampled=Array.isArray(sampling.sampled_windows)?sampling.sampled_windows:[]
  const allowed=t=>numeric(t)&&t>0&&t<duration&&sampled.some(w=>numeric(w.startSeconds)&&numeric(w.endSeconds)&&t>=w.startSeconds&&t<=w.endSeconds)
  const candidate=points.find(allowed)
  if(candidate===undefined)return {status:'skipped',reason:'no-verified-focus-candidate',remainingBytes:remaining}
  const width=Math.min(12,duration),start=Math.max(0,Math.min(duration-width,candidate-width/2)),end=Math.min(duration,start+width)
  return {status:'ready',reason:'uncertain-overview-near-verified-change',
    startSeconds:Math.round(start*100)/100,endSeconds:Math.round(end*100)/100,
    networkBudgetBytes:Math.min(25165824,remaining),remainingBytes:remaining}
}

export function verifyVideoFocusReview({bvid,plan,result,evidence}={}){
  if(plan?.status!=='ready'||result?.bvid!==bvid||result?.ok!==true||
    !['analyzed','cached'].includes(result.status)||!String(result.description||'').trim()||
    result.image_source!=='B站公开视频片段（离线解码）'||
    !numeric(result.focus_window?.startSeconds)||!numeric(result.focus_window?.endSeconds)||
    Math.abs(result.focus_window.startSeconds-plan.startSeconds)>0.02||
    Math.abs(result.focus_window.endSeconds-plan.endSeconds)>0.02||
    !Number.isSafeInteger(plan.networkBudgetBytes)||plan.networkBudgetBytes<1048576||
    !Array.isArray(evidence?.sources)||
    !evidence.sources.some(x=>x?.kind==='decoded_video_frames')||
    !evidence.sources.some(x=>x?.kind==='decoded_visual_analysis'))return null
  const s=result.sampling||{}
  if(!Number.isSafeInteger(s.input_bytes)||s.input_bytes<0||
    !Number.isSafeInteger(s.network_budget_bytes)||s.network_budget_bytes<1048576||
    s.input_bytes>s.network_budget_bytes||s.input_bytes>plan.networkBudgetBytes||
    s.network_budget_bytes>plan.networkBudgetBytes)return null
  const frames=evidence.sources.find(x=>x.kind==='decoded_video_frames')
  const analysis=evidence.sources.find(x=>x.kind==='decoded_visual_analysis')
  const cid=videoEvidenceCid(frames.cid)
  if(differentVideoSourceCid(cid,analysis.cid))return null
  if(plan.part!==undefined||s.part!==undefined){
    if(!Number.isSafeInteger(plan.part)||plan.part<1||plan.part>10000||s.part!==plan.part||
      !cid||cid!==plan.cid||videoEvidenceCid(analysis.cid)!==cid||videoEvidenceCid(s.cid)!==cid||
      result.status!=='analyzed'||!Number.isSafeInteger(plan.durationSeconds)||
      s.part_duration!==plan.durationSeconds||s.video_duration_seconds!==plan.durationSeconds||
      plan.endSeconds>plan.durationSeconds||s.clip_window?.startSeconds!==plan.startSeconds||
      s.clip_window?.endSeconds!==plan.endSeconds)return null
  }
  const times=frames.timePointsMs
  if(!Array.isArray(times)||times.length<1||times.length>48||times.some((t,i)=>
    !Number.isSafeInteger(t)||(i>0&&t<=times[i-1])||
    t<plan.startSeconds*1000-300||t>plan.endSeconds*1000+300))return null
  return {startMs:Math.round(plan.startSeconds*1000),endMs:Math.round(plan.endSeconds*1000),
    frameTimesMs:times.slice(0,48),frameCount:times.length,...(plan.part?{part:plan.part}:{}),...(cid?{cid}:{}),description:String(result.description).slice(0,2800),
    source:'decoded-public-video-focus',...(frames.origin==='bili-public-playurl-pyav'?{decoder:'pyav'}:{}),pixelSize:Array.isArray(s.frame_pixel_size)?s.frame_pixel_size.slice(0,2):null,
    inputBytes:s.input_bytes,reviewStatus:'model-observation-not-independent-semantic-proof'}
}


/** Deterministic, redacted stage diagnosis for a local focus attempt.
 * No video identifiers, model-generated prose, raw errors or image bytes.
 * A nonzero frame count is a decode receipt, not a visual-model success.
 */
export function diagnoseVideoFocusReceipt({bvid,plan,result,evidence}={}){
  const sampling=result?.sampling||{}
  const frames=Array.isArray(result?.times)?result.times.length:0
  const profile={decodedFrames:Math.min(48,Math.max(0,frames)),
    samplerVersion:Number.isSafeInteger(sampling.sampler_version)?sampling.sampler_version:0,
    frameBudget:Number.isSafeInteger(sampling.frame_budget)?sampling.frame_budget:0,
    decodedCandidates:Number.isSafeInteger(sampling.candidates_examined)?Math.min(240,sampling.candidates_examined):0}
  const output=(stage,code,detail)=>({stage,code,...profile,...(detail?{provenanceReason:detail}:{})})
  if(!result||result.ok!==true)return output('decode-or-tool',
    KNOWN_FOCUS_TOOL_FAILURE_CODES.has(result?.status)?result.status:'tool-result-unavailable')
  if(!['analyzed','cached'].includes(result.status)||!String(result.description||'').trim()){
    const knownModelFailure=new Set(['ollama_service_offline','ollama_model_missing',
      'ollama_request_timeout','ollama_connection_failed','ollama_http_error'])
    return output('visual-model',knownModelFailure.has(result?.errorCode)?result.errorCode:'visual-model-incomplete')
  }
  if(!Array.isArray(evidence?.sources)||!evidence.sources.some(x=>x.kind==='decoded_video_frames'))
    return output('evidence','decoded-frame-provenance-rejected',decodedFrameProvenanceReason(result))
  if(!evidence.sources.some(x=>x.kind==='decoded_visual_analysis'))
    return output('evidence','decoded-visual-receipt-rejected')
  if(!verifyVideoFocusReview({bvid,plan,result,evidence}))
    return output('focus-verification','focus-window-budget-time-rejected')
  return output('verified','focus-evidence-verified')
}

/**
 * Only timestamps belonging to an independently verified, account-scoped
 * videoshot OVERVIEW may be offered as candidate real-video focus windows.
 * Image-model prose is untrusted and never an executable timestamp/URL.
 */
export function planGlobalPreviewFocusCandidates({bvid,overview,maxCandidates=8}={}){
  const video=overview?.perceptionHandoff?.video
  const visual=overview?.visual
  const evidence=overview?.videoEvidence
  const info=overview?.info
  if(!BV.test(String(bvid||''))||overview?.ok!==true||overview.bvid!==bvid||
     video?.source!=='low-resolution-preview'||visual?.ok!==true||visual.bvid!==bvid||
     evidence?.bvid!==bvid||(info?.bvid&&info.bvid!==bvid)||
     !['analyzed','cached'].includes(visual.status)||!String(video.modelDescription||'').trim()||
     !evidence?.sources?.some(x=>x.kind==='preview_frames'&&x.status==='sampled')||
     !evidence?.sources?.some(x=>x.kind==='preview_visual_analysis'&&['analyzed','cached'].includes(x.status)))return []
  const duration=Number(info?.duration)
  if(!numeric(duration)||duration<8||duration>14400)return []
  const provenance=evidence.sources.find(x=>x.kind==='preview_frames')
  if(!Array.isArray(provenance?.timePointsMs)||
     !Array.isArray(video.frameTimesMs)||
     provenance.timePointsMs.length!==video.frameTimesMs.length||
     provenance.timePointsMs.some((ms,i)=>ms!==video.frameTimesMs[i])||
     provenance.timePointsMs.some(ms=>!Number.isSafeInteger(ms)||ms>duration*1000))return []
  const verified=Array.isArray(video.frameTimesMs)?video.frameTimesMs.filter(t=>
    Number.isSafeInteger(t)&&t>=0&&t<=duration*1000).map(t=>t/1000):[]
  if(!verified.length||verified.length!==video.frameTimesMs.length)return []
  // Python hints / optional PBP heat and model suggestions are all *ranking*
  // signals; only the verified, already observed frame timestamps may create
  // executable focus candidates. An image-model recommendation is never proof
  // of an event and cannot introduce any new time, URL or retrieval target.
  const hints=Array.isArray(visual?.sampling?.review_candidate_hints)
    ?visual.sampling.review_candidate_hints.filter(h=>h&&h.source==='python-videoshot-neighbor-diff'&&
      numeric(h.second)&&numeric(h.pixel_change)&&h.pixel_change>=0&&h.pixel_change<=1&&
      verified.some(t=>Math.abs(t-h.second)<.11)).slice(0,4):[]
  const changes=Array.isArray(visual?.sampling?.frame_change_hints)
    ?visual.sampling.frame_change_hints.filter(h=>h&&h.source==='python-videoshot-neighbor-diff'&&
      numeric(h.second)&&numeric(h.pixel_change)&&h.pixel_change>=0&&h.pixel_change<=1&&
      verified.some(t=>Math.abs(t-h.second)<.11)).slice(0,48):[]
  const heatSource=visual?.sampling?.heat_source==='bili-pbp-heat-curve'?'bili-pbp-heat-curve':null
  const heat=heatSource&&Array.isArray(visual?.sampling?.heat_hints)
    ?visual.sampling.heat_hints.filter(h=>h&&numeric(h.second)&&numeric(h.heat)&&
      h.heat>=0&&h.heat<=1&&verified.some(t=>Math.abs(t-h.second)<.11)).slice(0,48):[]
  const clean=x=>String(x||'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,110)
  const modelLines=String(video.modelDescription||'').split(/\r?\n/).slice(0,110)
  const annotated=[],recommended=[]
  for(const line of modelLines){
    const rec=/^\s*(?:[-*•]\s*)?复查候选\s*[:：]\s*\[(\d{1,3}):([0-5]\d)\]\s*(.{4,})$/.exec(line)
    // Model prompts now produce R1C1 [00:10]：... for each tile.
    // Grid coordinates only help parse the *text*. Executable timestamps
    // still MUST equal a real sampled, evidence-verified preview time.
    const timed=rec||/^\s*(?:[-*•]\s*)?(?:R[1-3]C[1-4]\s*)?\[?(\d{1,3}):([0-5]\d)\]\s*[-:：、.]?\s*(.{4,})$/.exec(line)
    if(!timed)continue
    const seconds=Number(timed[1])*60+Number(timed[2])
    const actual=verified.find(t=>Math.abs(t-seconds)<=1.1)
    if(actual===undefined)continue
    const description=clean(timed[3])
    if(description.length<4)continue
    annotated.push({seconds:actual,description})
    if(rec&&!recommended.some(x=>Math.abs(x.seconds-actual)<.11))
      recommended.push({seconds:actual,description})
  }
  const match=(rows,t)=>rows.find(x=>Math.abs(x.second-t)<.11)
  const recAt=t=>recommended.find(x=>Math.abs(x.seconds-t)<.11)
  const metrics=t=>({change:match(changes,t)?.pixel_change??match(hints,t)?.pixel_change??0,
    crowd:match(heat||[],t)?.heat??0})
  const legacy=Array.isArray(visual?.sampling?.review_candidates_seconds)
    ?visual.sampling.review_candidates_seconds.filter(numeric).filter(t=>
        verified.some(v=>Math.abs(v-t)<.11)).slice(0,4):[]
  // Life should see the model's distinct, verified-time semantic proposals,
  // not a preselected top four chosen by a technical ranker. Do not pad
  // a small semantic set with arbitrary timestamps. If the model gives no
  // usable proposals, offer at most four explicitly *technical* fallback
  // windows so Life can still decline, choose, or wait without fake semantics.
  const proposals=recommended.map(x=>x.seconds)
  const heatOrder=(heat||[]).filter(x=>x.heat>0).sort((a,b)=>b.heat-a.heat).map(x=>x.second)
  const technical=(hints.length?hints.map(x=>x.second):legacy.length?legacy:verified)
  const changeOrder=verified.slice().sort((a,b)=>metrics(b).change-metrics(a).change)
  const prioritized=proposals.length?proposals:[...heatOrder,...technical,...changeOrder,...verified]
  const max=proposals.length
    ?Math.min(8,Math.max(1,Math.floor(maxCandidates)||8))
    :Math.min(4,Math.max(1,Math.floor(maxCandidates)||4))
  const anchors=[],minGap=Math.min(15,Math.max(3,duration/80))
  for(const raw of prioritized){
    if(anchors.length>=max)break
    const t=verified.find(x=>Math.abs(x-raw)<.11)
    if(t===undefined||anchors.some(x=>Math.abs(x.atSeconds-t)<minGap))continue
    const width=Math.min(15,duration),start=Math.max(0,Math.min(duration-width,t-width/2))
    const m=metrics(t),rec=recAt(t)
    const selectionBasis=rec?'model-suggested-verified-preview-time':
      m.crowd>0?'optional-pbp-heat-and-preview-difference':
      match(hints,t)?'python-pixel-change-and-timeline':'verified-preview-timeline'
    anchors.push({atSeconds:t,startSeconds:Math.round(start*100)/100,
      endSeconds:Math.round((start+width)*100)/100,source:'verified-preview-sample',
      pixelChange:m.change,selectionBasis,
      ...(rec?{semanticSuggested:true}:{}),
      ...(m.crowd>0?{heat:m.crowd,heatSource}: {})})
  }
  anchors.sort((a,b)=>a.atSeconds-b.atSeconds)
  // Nearby captions are only trusted where the existing evidence bundle has
  // verified this same BV's subtitle / ASR origin and explicit time spans.
  const speech=overview.perceptionHandoff?.speech
  const kind=speech?.source==='official-subtitles'?'subtitle':speech?.source==='machine-asr'?'asr_transcript':null
  const speechProof=kind&&evidence.sources.find(x=>x.kind===kind&&x.status==='verified')
  const visualCid=evidence.sources.find(x=>['preview_frames','decoded_video_frames'].includes(x.kind))?.cid
  const samePart=!(speechProof?.cid&&visualCid&&speechProof.cid!==visualCid)
  const segments=speechProof&&samePart&&Array.isArray(speech.segments)?speech.segments:[]
  return anchors.map(anchor=>{
    const nearby=segments.filter(s=>Number.isSafeInteger(s?.startMs)&&Number.isSafeInteger(s?.endMs)&&
      s.endMs>=anchor.startSeconds*1000&&s.startMs<=anchor.endSeconds*1000&&
      typeof s.text==='string'&&s.text.trim())
      .sort((a,b)=>Math.abs((a.startMs+a.endMs)/2-anchor.atSeconds*1000)-
        Math.abs((b.startMs+b.endMs)/2-anchor.atSeconds*1000))[0]
    const visualCue=recAt(anchor.atSeconds)||annotated.find(x=>Math.abs(x.seconds-anchor.atSeconds)<=1.1)
    return {...anchor,
      ...(nearby?{nearbySpeech:clean(nearby.text),speechSource:speech.source}:{}),
      ...(visualCue?{visualCue:visualCue.description,visualCueSource:'unverified-visual-model-at-verified-time'}:{}),
      scanCoverage:visual.sampling?.timeline_scan_complete===true?'scanned-under-limits':'partial-or-unknown',
      visualCertainty:'low-res-sampled-frame-not-verified-local-event'}
  })
}
