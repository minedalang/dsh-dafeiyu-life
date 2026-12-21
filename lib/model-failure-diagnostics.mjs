/** Stable, owner-safe model failure fingerprint. Never surface upstream raw bodies,
 * headers, prompt text, API keys or remote endpoint URLs. */
export function modelFailureEvidence(error){
  const source=String(error?.message||error||'').slice(0,2400)
  const lower=source.toLowerCase()
  const status=/\b(?:http|status|code)[\s:=#-]*(400|401|403|408|429|500|502|503|504)\b/i.exec(source)
    ||/\b(?:bad_response_status_code|bad response status code)\s*(400|401|403|408|429|500|502|503|504)\b/i.exec(source)
    ||/(?:^|DSH 宿主模型调用失败：)\s*(?:INVALID_REQUEST:\s*)?(400)\b/.exec(source)
    ||/\b(401|403|408|429|500|502|503|504)\b/.exec(source)
  const typedStatus=error?.status??error?.failure?.status
  const httpStatus=Number.isInteger(typedStatus)&&typedStatus>=400&&typedStatus<=599?typedStatus:status?Number(status[1]):0
  const typedCode=error?.code??error?.failure?.code
  const hostCode=['INVALID_REQUEST','UNSUPPORTED_CONTENT','UNSUPPORTED_REASONING_EFFORT','NO_ADAPTER','TRANSPORT','TIMEOUT','ATTACHMENT_NOT_FOUND','ATTACHMENT_CORRUPT'].includes(typedCode)?typedCode:''
  const transportCodes=new Set(['ECONNRESET','ECONNREFUSED','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','ENETUNREACH','ECONNABORTED'])
  const typedTransport=typeof typedCode==='string'&&transportCodes.has(typedCode.toUpperCase())?typedCode.toUpperCase():''
  const transport=/\b(ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNABORTED)\b/i.exec(source)
  const providerType=/["']type["']\s*:\s*["']([a-z_]{2,60})["']/i.exec(source)
  const typedProviderType=[error?.failure?.type,error?.type].find(x=>typeof x==='string'&&/^[a-z_]{2,60}$/.test(x))
  const request=/\brequest[ _-]?id\s*[:=#]?\s*([a-z0-9_-]{8,64})/i.exec(source)
  const typedRequestId=[error?.requestId,error?.failure?.requestId].find(x=>typeof x==='string'&&/^[a-z0-9_-]{8,64}$/i.test(x))
  const category=httpStatus===429||/rate.?limit|too many requests|限流/.test(lower)?'rate-limited':
    [401,403].includes(httpStatus)||/unauthorized|invalid.*key|认证/.test(lower)?'authentication':
    httpStatus===400||['INVALID_REQUEST','UNSUPPORTED_CONTENT','UNSUPPORTED_REASONING_EFFORT','NO_ADAPTER'].includes(hostCode)||/does not support reasoning effort|unsupported reasoning effort|does not support image input|\bNO_ADAPTER\b/i.test(source)?'invalid-request':
    [502,503,504,500].includes(httpStatus)||/bad gateway|service unavailable|gateway timeout|bad_response_status_code/.test(lower)?'upstream-gateway':
    httpStatus===408||hostCode==='TIMEOUT'||typedTransport==='ETIMEDOUT'||/timed? ?out|etimedout|超时/.test(lower)?'timeout':
    (typedTransport||transport)||hostCode==='TRANSPORT'||/\bdns\b|\bnetwork\b|\bsocket\b|\bconnection reset\b|连接失败|网络错误/.test(lower)?'network':
    'provider-unavailable'
  return {category,httpStatus,hostCode,transportCode:typedTransport||(transport?transport[1].toUpperCase():''),
    providerErrorType:typedProviderType||providerType?.[1]||'',requestId:typedRequestId||request?.[1]||''}
}
export const modelFailureExplanation=({category,httpStatus=0}={})=>({
  'upstream-gateway':`模型服务中转／上游返回 ${httpStatus||'5xx'}。属于服务端网关或上游异常响应；无法仅凭此错误确定具体故障节点，也不代表本机断网。`,
  'rate-limited':'模型服务或中转站限流；可能需等待供应商允许再次请求。',
  'authentication':'模型服务身份认证或权限未通过，请核对 DSH 中的 Provider 配置。',
  'timeout':'模型请求超时；无法仅凭超时区分本地网络、中转站与上游超时。',
  'network':'模型请求传输／DNS／连接发生错误；不代表已确认整个网络断线。',
  'invalid-request':'模型请求参数或本地模型配置未通过校验；请核对 Provider、模型 ID 及模型支持的思考深度。',
  'provider-unavailable':'模型请求失败，但没有足够的可公开证据区分参数、配置、中转站、供应商、模型或协议故障。',
})[category]||'模型请求失败，具体原因无法确定。'
export function modelTestFailure(error){
  // Local connection-test lifecycle failures must not be reported as provider outages.
  // Use fixed explanations only; raw error payloads can contain secrets and URLs.
  const message=String(error?.message||'')
  const proofFailure={
    'host-proof-service-unavailable':'模型已经响应，但记录验证结果时宿主模型服务不可用；请重新打开模型设置后验证。',
    'host-proof-source-changed':'模型已经响应，但验证期间所选路线的宿主来源配置发生变化；请等待 DSH 完成配置保存后重新验证。',
    'host-proof-service-unconfirmed':'模型已经响应，但当前来源配置不可核验，无法确认前后宿主服务身份；请检查宿主模型配置后重试。',
    'host-proof-save-failed':'模型已经响应，但验证记录未能保存；请检查插件数据目录是否可写。',
  }[error?.modelTestCode]
  const probeFailure={
    'host-probe-catalog-timeout':'宿主模型目录或能力核验等待超时，尚未发送文字请求；请检查 DSH 的 Provider 和模型目录。',
    'host-probe-stream-timeout':'文字验证已超时，已请求取消，但供应商可能尚未结束；未新增验证凭据。请核对宿主日志，不要立即重复测试同一模型。',
    'host-probe-pending':'该 Provider / 模型的上一次验证尚未结束，本次未发送请求；可测试其他模型，或待宿主结束后重试。若一直不结束，请检查宿主并正常重启。',
  }[error?.modelTestCode]
  const local=probeFailure?{category:error.modelTestCode,explanation:probeFailure}:error?.modelTestCode==='host-image-attachment-failed'?{category:'host-image-attachment-failed',explanation:'尚未发送模型请求：DSH 固定测试图附件准备失败。请检查宿主附件服务及存储权限。'}:error?.modelTestCode==='host-model-unavailable'?{category:'host-model-unavailable',explanation:'尚未发送模型请求。DSH 宿主模型服务暂不可用或路线已变化；不会回退到旧 Headless，请检查宿主模型服务后重试。'}:proofFailure?{category:error.modelTestCode,explanation:proofFailure}:error?.modelTestCode==='headless-not-ready'
    ? {category:'headless-not-ready',explanation:'尚未发送模型请求。请先在独立后台模型配置中核对同步，并完成所选模型的文字连接验证（原验证可能已失效）。'}
    : message.startsWith('已有模型测试在运行')
    ? {category:'test-busy',explanation:'已有连接测试正在运行，请等待完成后再次点击。'}
    : message.startsWith('同一模型任务测试至少间隔')
      ? {category:'test-cooldown',explanation:'连接测试被旧版间隔规则拦截，没有向模型发送请求；请更新到已移除该限制的版本。'}
      : message.startsWith('模型已响应，但')
        ? {category:'test-response-mismatch',explanation:'模型已回应，但未返回预期的连接测试标记，请检查模型的最终回复格式。'}
        : null
  if(local)return {...local,httpStatus:0,transportCode:'',providerErrorType:'',requestId:'',error:'模型连接测试：'+local.explanation}
  const evidence=modelFailureEvidence(error)
  return { ...evidence, explanation:modelFailureExplanation(evidence),
    // Safe diagnostics only: no upstream response body or secret URLs.
    error: ['模型连接测试失败：'+modelFailureExplanation(evidence),
      evidence.hostCode?'宿主错误码 '+evidence.hostCode:'',
      evidence.httpStatus?'HTTP '+evidence.httpStatus:'',
      evidence.providerErrorType?'返回类型 '+evidence.providerErrorType:'',
      evidence.transportCode?'传输码 '+evidence.transportCode:'',
      evidence.requestId?'请求 ID '+evidence.requestId:''].filter(Boolean).join(' · ')}
}
