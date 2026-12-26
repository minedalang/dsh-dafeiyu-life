/** Read-only video vision runtime outcome. Do not infer observation from sampled JPEGs. */
import {McpTransportError} from './mcp.mjs'
const allowed=new Set(['no_frames','ollama_service_offline','ollama_model_missing','ollama_http_error',
  'ollama_request_timeout','ollama_connection_failed',
  'vision_board_deadline','vision_board_time_mismatch','vision_board_grid_mismatch',
  'vision_board_truncated','vision_board_empty_answer','vision_board_unsegmented',
  'vision_board_unclassified'])
const hostMessages=Object.freeze({
  'vision-dsh-attachment':'DSH 图片附件准备或读取失败',
  'vision-dsh-image-input':'当前模型不支持这类图片输入',
  'vision-dsh-effort':'请检查模型的思考深度设置',
  'vision-dsh-route-unavailable':'请检查 DSH 提供方和模型配置',
  'vision-dsh-admission':'未取得模型运行资源',
  'vision-dsh-empty':'模型未返回文字',
  'vision-dsh-truncated':'模型回答达到长度上限',
  'vision-dsh-authentication':'请检查模型服务认证与权限',
  'vision-dsh-invalid-request':'模型服务拒绝了请求参数',
  'vision-dsh-rate-limited':'模型服务限流',
  'vision-dsh-network':'模型服务连接失败',
  'vision-dsh-upstream-gateway':'模型上游服务异常',
  'vision-dsh-timeout':'模型请求超时',
  'vision-dsh-unclassified':'宿主调用失败，具体原因未知',
  'vision-dsh-host-unavailable':'旧版宿主调用失败，原因未记录',
})
const messages=Object.freeze({
  no_frames:'本次视频采样没有取得完整的非空图片，未调用视觉模型，不能视为已观察画面。',
  ollama_service_offline:'本地 Ollama 未启动：请先启动服务，再重新进行分镜识图。',
  ollama_model_missing:'Ollama 已连接，但所选视觉模型未安装：请先在模型管理页安装并验收。',
  ollama_http_error:'本地 Ollama 服务返回错误：图片识别未完成，请检查模型运行状态。',
  ollama_request_timeout:'本地 Ollama 识图请求超时：请检查模型是否正在加载或设备资源是否不足。',
  ollama_connection_failed:'无法连接本地 Ollama：请检查本机服务与端口，然后重新识图。',
  vision_incomplete:'分镜识图未完成，未形成可信画面证据。',
  vision_board_deadline:'本次分镜总时限已用尽，仍有画面未完成识别。',
  vision_board_time_mismatch:'分镜文字的时间码与实际采样画面不一致，已拒绝作为视觉证据。',
  vision_board_grid_mismatch:'模型漏掉部分画面格号或使用了错误格号，已拒绝完整视觉证据。',
  vision_board_truncated:'模型输出不完整或达到生成额度，分镜不能视为已看完。',
  vision_board_empty_answer:'模型没有提供可用的画面描述，未形成视觉证据。',
  vision_board_unsegmented:'模型混合了多张拼图，无法分别核验；未得到可用的完整回执。',
  vision_board_unclassified:'视觉模型调用或分镜核验未完成，原因尚未分类。',
  vision_unavailable:'视觉模型未返回有效回答；本轮不能当作已经看过画面。'
})
export function trustedVideoVisionErrorCode(code){
  return allowed.has(code)||Object.hasOwn(hostMessages,code)?code:null
}
export function explainVideoVisionFailure(visual){
  if(!visual||typeof visual!=='object')return null
  if(visual.status==='analyzed'||visual.status==='cached')return null
  const host=projectVideoReadDiagnostic(visual.readDiagnostic)
  if(visual.ok===false&&host&&Object.hasOwn(hostMessages,host.code)){
    const boards=Array.isArray(visual.visionBoardReceipts)?visual.visionBoardReceipts:[]
    return {...host,message:hostMessages[host.code],boardsTotal:boards.length,boardsFailed:boards.filter(x=>x?.status!=='analyzed').length}
  }
  if(visual.status==='no_frames')return {code:'no_frames',message:messages.no_frames,stage:'sampling',boardsFailed:0,boardsTotal:0}
  if(!['vision_incomplete','vision_unavailable'].includes(visual.status))return null
  const receipts=Array.isArray(visual.visionBoardReceipts)?visual.visionBoardReceipts:[]
  const codes=receipts.filter(x=>x?.status!=='analyzed').map(x=>x?.errorCode).filter(x=>allowed.has(x))
  const code=codes[0]||(allowed.has(visual.errorCode)?visual.errorCode:visual.status)
  return {code,message:messages[code],stage:'vision-model',boardsFailed:receipts.filter(x=>x?.status!=='analyzed').length,
    boardsTotal:receipts.length}
}

// Existing sampler status codes; diagnostics only, never used to authorize a read.
const samplingCodes=new Set([
  'dash_fragment_invalid','dash_fragment_too_short','dash_indexed_video_unavailable','dash_initialization_invalid','dash_range_probe_failed',
  'dash_range_probe_http_error','dash_segment_budget_insufficient','dash_segmentbase_invalid','dash_segmentbase_unavailable','dash_sidx_invalid',
  'dash_sidx_unavailable','dash_sidx_unusable','dash_stream_unavailable','dash_timeline_not_indexed','decode_frame_limit_exceeded',
  'ffmpeg_not_installed','ffprobe_not_installed','invalid_bvid','invalid_focus_window','invalid_frame_budget_limit',
  'invalid_frame_plan','invalid_network_budget','invalid_video_range','invalid_view_depth','no_decoded_frames',
  'platform_rate_limited','public_playurl_unavailable','public_video_metadata_unavailable','too_many_video_redirects','unsafe_video_source',
  'video_cdn_connection_failed','video_decode_failed','video_decode_unavailable','video_download_failed','video_download_timeout',
  'video_duration_outside_supported_range','video_duration_unavailable','video_http_error','video_identity_mismatch','video_mp4_index_invalid',
  'video_mp4_index_probe_failed','video_mp4_index_too_large','video_mp4_index_unavailable','video_mp4_keyframes_unavailable','video_network_budget_exhausted',
  'video_range_container_unsupported','video_range_download_failed','video_range_http_error','video_range_identity_mismatch','video_range_header_invalid','video_range_offset_mismatch','video_range_total_changed','video_range_etag_changed','video_complete_transfer_too_large','video_range_length_mismatch',
  'video_range_multipart_unexpected','video_range_not_supported','video_range_truncated','video_sampling_budget_exhausted','video_size_invalid',
  'video_size_mismatch','video_size_outside_supported_range','video_size_unavailable','video_source_authority_rejected','video_source_dns_unavailable',
  'video_source_domain_rejected','video_source_format_rejected','video_source_ip_rejected','video_source_path_rejected','video_source_scheme_rejected',
  'video_window_budget_insufficient','window_outside_video','preview_failed','preview_http_error','preview_network_error','preview_address_rejected','preview_api_failed','preview_unavailable','preview_index_invalid','preview_decode_failed','preview_download_failed','sampling_unavailable','no_frames'])
const otherVisualStages=Object.freeze({
  'vision-disabled':'dispatch','vision-budget-unavailable':'preflight',
  vision_model_unavailable:'preflight',python_runtime_unavailable:'preflight',
  vision_wrapper_untrusted:'preflight',vision_wrapper_failed:'mcp',
  headless_config_failed:'preflight',vision_config_error:'preflight',
  no_images_confirmed:'image-handoff',no_vision_result:'vision-model',
  empty_result:'vision-model',timeout:'vision-model',subagent_error:'vision-model',
  adaptive_internal_error:'sampling',vision_execution_failed:'execution'
})
/** A bounded operational projection. No provider text, paths, model output or
 * success inference. Only the original host evidence gate can certify vision. */
export function videoObservationOutcome(visual){
  const v=visual&&typeof visual==='object'?visual:{}
  if(v.ok===true&&['analyzed','cached'].includes(v.status))return {status:v.status,stage:'evidence',code:'awaiting-evidence'}
  const dispatch=projectVideoReadDiagnostic(v.readDiagnostic)
  if(dispatch)return {status:'failed',...dispatch}
  if(samplingCodes.has(v.status))return {status:'failed',stage:'sampling',code:v.status}
  const failure=explainVideoVisionFailure(v)
  if(failure)return {status:'failed',stage:failure.stage,code:failure.code}
  if(Object.hasOwn(otherVisualStages,v.status))return {status:'failed',stage:otherVisualStages[v.status],code:v.status}
  return {status:'unknown',stage:'execution',code:'vision-result-unclassified'}
}

// Trusted host stage codes, not new admission rules. No raw provider text.
const readStages=Object.freeze({
 'vision-dispatch-unavailable':'dispatch', 'vision-scope-changed':'dispatch',
 'vision-python-unavailable':'preflight', 'vision-script-untrusted':'preflight',
 'vision-native-model-unavailable':'preflight', 'vision-native-runtime-busy':'runtime',
 'vision-native-assets-unavailable':'runtime', 'vision-native-assets-invalid':'runtime',
 'vision-native-runtime-unavailable':'runtime', 'vision-native-start-failed':'runtime',
 'vision-native-start-timeout':'runtime', 'vision-native-close-unconfirmed':'cleanup',
 'vision-dsh-route-unavailable':'preflight', 'vision-dsh-host-unavailable':'runtime',
 'vision-dsh-admission':'dispatch','vision-dsh-attachment':'image-handoff',
 'vision-dsh-image-input':'preflight','vision-dsh-effort':'preflight',
 'vision-dsh-empty':'vision-model','vision-dsh-truncated':'vision-model',
 'vision-dsh-rate-limited':'vision-model','vision-dsh-authentication':'vision-model',
 'vision-dsh-invalid-request':'vision-model','vision-dsh-upstream-gateway':'vision-model',
 'vision-dsh-timeout':'vision-model','vision-dsh-network':'vision-model',
 'vision-dsh-unclassified':'runtime',
 'vision-worker-failed':'mcp', 'vision-worker-invalid-receipt':'mcp',
 'vision-worker-cancelled':'mcp', 'vision-local-python-unavailable':'preflight',
 'vision-worker-spawn-failed':'mcp', 'vision-worker-initialize-timeout':'mcp',
 'vision-worker-request-timeout':'mcp', 'vision-worker-closed':'mcp',
 'vision-worker-rpc-error':'mcp', 'vision-worker-tool-error':'mcp', 'vision-worker-send-failed':'mcp'
})
export class VideoReadFailure extends Error{
 constructor(code,message){super(message);this.code=code}
}
export function videoReadDiagnostic(error){
 const code=error instanceof VideoReadFailure&&Object.hasOwn(readStages,error.code)?error.code:'vision-dispatch-unavailable'
 return {code,stage:readStages[code]}
}
export function projectVideoReadDiagnostic(value){
 if(!value||typeof value.code!=='string'||!Object.hasOwn(readStages,value.code))return null
 return {code:value.code,stage:readStages[value.code]}
}

const workerCodes=Object.freeze({
 'spawn-failed':'vision-worker-spawn-failed','initialize-timeout':'vision-worker-initialize-timeout',
 'request-timeout':'vision-worker-request-timeout','worker-closed':'vision-worker-closed',
 'rpc-error':'vision-worker-rpc-error','tool-error':'vision-worker-tool-error','send-failed':'vision-worker-send-failed'
})
export function videoWorkerFailure(error,message){
 if(error instanceof VideoReadFailure)return error
 const code=error instanceof McpTransportError&&Object.hasOwn(workerCodes,error.transportCode)?workerCodes[error.transportCode]:'vision-worker-failed'
 return new VideoReadFailure(code,message)
}
