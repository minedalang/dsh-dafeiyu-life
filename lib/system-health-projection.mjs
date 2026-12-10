import {modelFailureExplanation} from './model-failure-diagnostics.mjs'
import {dmSendFailureDiagnostic} from './dm-send-receipt.mjs'
/** Derive owner-visible technical health from existing LOCAL status only.
 * No network checks, secret strings or speculative assertion of offline state.
 */
const asTime=n=>Number.isFinite(Number(n))&&Number(n)>0?Math.floor(Number(n)):0
const ISSUE_SEVERITY={model:'warning',read:'warning',network:'warning',scheduler:'critical','life-scheduler':'critical',send:'critical','platform-dm-send':'critical',vision:'warning'}
export function systemHealthSnapshot({planner={},scheduler={},browserReceive=null,send={},vision={},dmRestriction=null,schedulerExpected=true,lifeExpected=null,masterEnabled=true,now=Date.now()}={}){
  const issues=[]
  const t=asTime(now),pulse=planner.schedulerPulse||planner.pulse||{}
  const modelRetryAt=asTime(planner.modelRetryAt||planner.modelBackoffUntil)
  const failCode=String(planner.modelFailureCode||'')
  // A failure in the past is not a current outage or active timer.
  if(masterEnabled&&lifeExpected!==false&&modelRetryAt>t){
    const evidence=planner.modelFailureEvidence||{}
    const reason={category:failCode||'provider-unavailable',httpStatus:Number(evidence.httpStatus)||0}
    const count=Math.max(0,Math.min(99,Number(planner.modelFailureStreak)||0))
    const occurredAt=asTime(planner.modelFailureAt||pulse.lastErrorAt)
    const details=[modelFailureExplanation(reason),`连续失败 ${count} 次`,
      `正在自动退避；下次允许尝试：${new Date(modelRetryAt).toLocaleString('zh-CN')}`,
      reason.httpStatus?`HTTP ${reason.httpStatus}`:'',
      evidence.providerErrorType?`错误类型 ${String(evidence.providerErrorType).slice(0,60)}`:'',
      evidence.transportCode?`传输错误 ${String(evidence.transportCode).slice(0,25)}`:'',
      evidence.requestId?`请求 ID ${String(evidence.requestId).slice(0,64)}`:''].filter(Boolean)
    issues.push({id:'model',severity:'warning',title:'Life 模型失败 · 正在自动退避',
      detail:details.join('；')+'。解除 Life 模型失败等待只修改本地计时，不会验证中转站恢复，也不会立即调用模型。',
      retryAt:modelRetryAt,at:occurredAt,streak:count,category:failCode,code:/timeout/i.test(failCode)?'model-timeout':
        failCode==='upstream-gateway'?'model-upstream-gateway':'model-unavailable',
      technicalEvidence:{httpStatus:reason.httpStatus,providerErrorType:String(evidence.providerErrorType||'').slice(0,60),
        transportCode:String(evidence.transportCode||'').slice(0,25),requestId:String(evidence.requestId||'').slice(0,64)},
      inBackoff:true,canClear:true})
  }
  if(dmRestriction?.blocked===true){
    const observed=dmRestriction.observed===true
    const expected=asTime(dmRestriction.estimatedRecoveryAt)
    const date=expected?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(expected):''
    issues.push({id:'platform-dm-send',severity:'critical',title:observed?'B站私信发送功能受限':'私信能力限制状态暂不可核验',
      detail:observed?`平台明确拒绝私信发送（错误码 ${dmRestriction.platformCode}）。${date?'平台预计恢复：'+date+'（北京时间）。':''}本地已暂停私信外发；到达预计时间也不会自动补发或解除保护，请先核实官方账号状态。此限制并不证明评论或只读功能被封禁。`:'无法确认当前账号的本地能力限制记录；暂停私信外发，未向平台发起自检。',
      code:observed?'platform-dm-send-restricted':'platform-capability-state-unavailable',at:asTime(dmRestriction.observedAt),retryAt:0,estimatedRecoveryAt:expected})
  }
  const read=scheduler.readBudget||{}
  const readRetryAt=asTime(read.retryAt)
  const dmReadThrottle=read.blocked===true&&read.reason==='platform-cooldown'&&
    /^dm-(?:list|messages|unread)$/.test(String(read.lastRateLimitKind||''))
  const backoff=scheduler.networkBackoff||{}
  const dmBackoff=backoff.dm||{}
  const dmBackoffAt=asTime(dmBackoff.nextAt||dmBackoff.blockedUntil)
  const dmReadRetryAt=read.blocked===true?readRetryAt:0
  const dmAdaptiveRetryAt=Number(read.dmListRateLevel)>0?asTime(read.dmUnreadNextAt):0
  // Both guards and any persisted adaptive sentinel floor must expire before another DM read.
  const dmRetryAt=Math.max(dmBackoffAt,dmReadRetryAt,dmAdaptiveRetryAt)
  if(read.blocked===true&&readRetryAt>t&&!dmReadThrottle){
    issues.push({id:'read',severity:'warning',title:read.reason==='platform-cooldown'?'B站限流保护中':'B站读取已暂停',detail:read.reason==='platform-cooldown'
      ?'B站返回限流或风控信号，已共用读取冷却；不代表用户收到了私信。':'后台只读请求预算暂时用尽，已停止继续读取。',
      retryAt:readRetryAt,at:asTime(read.lastErrorAt),code:read.reason||'read-budget'})
  }
  // A DM -509 lowers comment/@ notification frequency independently of the
  // shorter global read cooldown. This is deliberate protection, not a fresh
  // comment API failure or proof of an unsent response.
  const socialProtectionAt=asTime(read.socialProtectionUntil)
  if(socialProtectionAt>t&&!dmReadThrottle&&!issues.some(x=>x.id==='read'))issues.push({id:'read',severity:'warning',
    title:'B站限流保护中',detail:'评论回复和 @ 通知暂缓读取；私信按独立退避恢复。本地 Life 思考不受影响。',
    retryAt:socialProtectionAt,at:asTime(read.lastErrorAt),code:'social-rate-protection'})
  const safeNames={dm:'私信监听与快通道',replies:'评论通知读取',mentions:'@ 通知读取'}
  const named=Array.isArray(backoff.channels)
    ?backoff.channels.map((entry,i)=>[String(entry?.name||entry?.key||'').slice(0,30),entry])
    :Object.entries(backoff.channels||backoff.tasks||backoff)
  const channels=named.filter(([name,entry])=>name!=='dm'&&Object.hasOwn(safeNames,name)
    &&asTime(entry?.nextAt||entry?.blockedUntil)>t
    &&(Number(entry?.streak||entry?.failures||entry?.consecutiveFailures||0)>0||['network','rate-limit'].includes(entry?.category)))
    .map(([name,entry])=>({
      id:name,label:safeNames[name],reason:entry.category==='rate-limit'?'B站限流':entry.category==='network'?'网络请求失败':'轮询暂缓',
      streak:Math.min(99,Math.max(0,Number(entry.streak||entry.failures||entry.consecutiveFailures)||0)),
      retryAt:asTime(entry.nextAt||entry.blockedUntil),
      category:String(entry.category||''),
      canClear:entry.category==='network',networkRetryAt:entry.category==='network'?asTime(entry.nextAt||entry.blockedUntil):0}))
  if(dmRetryAt>t){
    const detail=[]
    if(dmBackoffAt>t)detail.push(dmBackoff.recoverySuccesses>0?`私信限流恢复观察（${dmBackoff.recoverySuccesses}/3 次成功），慢速探测至 ${new Date(dmBackoffAt).toLocaleString('zh-CN')}`:`私信专属${dmBackoff.category==='rate-limit'?'限流':'网络'}保护至 ${new Date(dmBackoffAt).toLocaleString('zh-CN')}`)
    if(dmReadRetryAt>t)detail.push(`${dmReadThrottle?'私信接口触发的共享限流':'共享 B 站读取预算'}至 ${new Date(dmReadRetryAt).toLocaleString('zh-CN')}`)
    if(dmAdaptiveRetryAt>t&&dmAdaptiveRetryAt>dmReadRetryAt)detail.push(`私信未读哨兵自适应间隔至 ${new Date(dmAdaptiveRetryAt).toLocaleString('zh-CN')}`)
    channels.unshift({id:'dm',label:safeNames.dm,
      reason:dmReadThrottle||dmBackoff.category==='rate-limit'||dmAdaptiveRetryAt>t?'B站限流保护':dmReadRetryAt>t?'读取预算暂停':'网络请求失败',
      streak:Math.min(99,Math.max(0,Number(dmBackoff.streak)||0)),retryAt:dmRetryAt,
      category:String(dmBackoff.category||'rate-limit'),canClear:dmBackoff.category==='network'&&!read.blocked&&dmBackoffAt>t,
      networkRetryAt:dmBackoff.category==='network'?dmBackoffAt:0,
      detail:(detail.length?detail.join('；')+'；所有有效保护都结束后才会恢复私信读取。':'私信读取保护中')})
  }
  if(channels.length){
    issues.push({id:'network',severity:'warning',title:'后台监听正在退避',
      detail:`${channels.length} 个已识别渠道进入冷却；私信监听与快通道共用同一条保护状态，不是两次独立失败；不表示网络已确认断开，也不是消息发送失败。`,
      channels,retryAt:Math.min(...channels.map(x=>x.retryAt)),code:'network-backoff'})
  }
  // An idle Life round is not a fault. Only a stopped *expected* timer,
  // or a known stale local heartbeat, can justify a scheduler alert.
  if(masterEnabled&&lifeExpected){
    if(planner.running===false)issues.push({id:'life-scheduler',severity:'critical',title:'Life 自动调度未运行',
      detail:'自主生活已授权开启，但本地模型决策调度器没有运行。并非鱼鱼选择了休息。',retryAt:0,code:'life-scheduler-stopped'})
    else if(planner.running===true&&pulse.stale===true)issues.push({id:'life-scheduler',severity:'critical',title:'Life 调度心跳可能停滞',
      detail:'最近一次本地调度检查已超过 150 秒；请检查插件进程和重连状态。没有新模型决策本身不构成此告警。',
      at:asTime(pulse.lastCheckAt),retryAt:0,code:'life-scheduler-stale'})
  }
  if(masterEnabled&&(scheduler.expected??schedulerExpected)&&schedulerExpected&&scheduler.running===false){issues.push({id:'scheduler',severity:'critical',title:'社交后台调度未运行',
    detail:'请核对插件开关和首次启动条件。',retryAt:0,code:'scheduler-stopped'})}
  const dmUncertain=asTime(send.channels?.dm?.uncertain),commentUncertain=asTime(send.channels?.comment?.uncertain)
  if(dmUncertain+commentUncertain>0||Number(send.uncertain||send.unknown||0)>0){
    const failure=send.channels?.dm?.latestFailure
    const details=[dmUncertain||commentUncertain?`私信 ${dmUncertain} 笔、评论 ${commentUncertain} 笔待核实。`:'',
      failure?.diagnostic?'最近有诊断的未核验私信：'+dmSendFailureDiagnostic(failure.diagnostic)+'。':'',
      Number.isSafeInteger(failure?.postCode)?`已观察到实际私信 POST 返回错误码 ${failure.postCode}。`:'',
      '错误码或 SDK 异常本身不证明账号级封禁。请先到原平台核实；未知结果不自动重试。']
    issues.push({id:'send',severity:'critical',title:'存在回执不确定的发送',detail:details.filter(Boolean).join(''),
      at:asTime(failure?.at),retryAt:0,code:'send-unknown'})
  }
  issues.sort((a,b)=>(ISSUE_SEVERITY[b.id]==='critical'?1:0)-(ISSUE_SEVERITY[a.id]==='critical'?1:0))
  // Passive labels: last observed work, not a new connection test. An idle or
  // skipped scheduler tick is NOT proof of network health.
  const laneNames={dm:'私信接收',replies:'评论通知接收',mentions:'@ 通知接收'}
  const checks=scheduler.checks||{},transport=scheduler.notificationTransport||{}
  const activeBackoff=scheduler.networkBackoff||{}
  const lanes=Object.entries(laneNames).map(([id,label])=>{
    const row=checks[id]||{},back=activeBackoff[id]||{}
    const socialKind=id==='replies'?'mcp:bili_received_replies':id==='mentions'?'mcp:bili_received_at_and_likes':''
    const socialRetryAt=Math.max(socialKind?asTime(read.socialEndpoints?.[socialKind]):0,asTime(read.socialSafeUntil)>t?asTime(read.socialUnreadNextAt):0)
    const retryAt=id==='dm'?dmRetryAt:Math.max(asTime(back.nextAt||back.blockedUntil),socialRetryAt)
    const blocked=retryAt>t
    const mode=transport[id==='dm'?'dm':'social']
    let state='unknown',statusLabel='待观察',detail='尚无当前账号的真实接收结果；未执行联网自检'
    if(!masterEnabled||row.enabled===false){state='disabled';statusLabel='未启用';detail='对应后台接收功能当前未开启。'}
    else if(scheduler.running===false){state=(scheduler.expected??schedulerExpected)&&schedulerExpected?'failed':'disabled';statusLabel=state==='failed'?'调度未运行':'后台已暂停';detail='后台监听调度未运行；不是消息回复失败。'}
    else if(transport.recoveryPending){state='running';statusLabel='等待实时恢复';detail='优先恢复原实时接收，不派发常规 HTTP 轮询。'}
    else if(mode==='blocked'){state='backoff';statusLabel='接收受限';detail='当前接收保护仍有效，不通过 HTTP 降级。'}
    else if(blocked){state='backoff';statusLabel='读取保护';detail=id==='dm'
      ?(channels.find(x=>x.id==='dm')?.detail||'私信监听和快通道共用保护，等待所有冷却结束')
      :socialRetryAt>t?'B站限流保护中，互动通知哨兵与详情读取正在低频观察（非评论接口新报错）':back.category==='rate-limit'?'B站限流，等待保护期结束':'网络失败，等待只读恢复尝试'}
    else if(row.polling===true){state='running';statusLabel='计数核对中';detail='通知计数核对进行中，不代表正在生成或发送回复。'}
    else if(mode==='push'){state='ok';statusLabel='实时接收';detail='当前通道已交接实时接收；历史 HTTP 计数结果不代表当前传输故障，也不代表回复送达。'}
    else if(row.lastResult==='error'){state='failed';statusLabel='上次计数失败';detail='上次真实通知计数轮询失败；不代表回复失败。'}
    else if(row.lastResult==='completed'){state='ok';statusLabel='上次计数成功';detail='上次通知计数核对完成（不等于此刻网络已探测通）。'}
    else if(row.lastResult==='skipped'){detail='上次计数跳过或延期，未证明网络连通或失败。'}
    const lastAt=asTime(row.lastFinishedAt||row.lastStartedAt)
    if(mode!=='push'&&(state==='ok'||state==='failed'&&row.lastResult==='error')&&(!lastAt||t-lastAt>6*60*60*1000)){state='unknown';statusLabel='待观察';detail='上次计数记录不可用或已过六小时，无法确认当前状态'}
    if(masterEnabled&&scheduler.repliesPaused===true&&row.enabled!==false)detail+=' 互动回复已暂停；仅接收、保留待核对义务，不自动生成回复。'
    return {id,label,state,statusLabel,lastAt:state==='disabled'?0:lastAt,retryAt:blocked&&state==='backoff'?retryAt:0,
      detail,streak:state==='backoff'?Math.min(99,Math.max(0,Number(back.streak)||0)):0,
      category:state==='backoff'?String(back.category||''):''}
  })
  const replyChannel=typeof scheduler.repliesPaused==='boolean'?{id:'interaction-replies',label:'互动回复',state:!masterEnabled||scheduler.repliesPaused?'disabled':'unknown',statusLabel:!masterEnabled||scheduler.repliesPaused?'已暂停':'已启用',lastAt:0,detail:!masterEnabled||scheduler.repliesPaused?'自动回复处理暂停；已提交的在途事务仍按原回执结算。':'允许原授权下的自动回复处理，不代表已生成或发送回复。'}:null
  const visionConfigured=masterEnabled&&vision.configured===true
  const lastVisionAt=asTime(vision.at)
  // Never assign an old DSH visual attempt to the NEW local Ollama selection.
  // Ordinary Life/interaction model invocations do not prove visual observation.
  const attemptMode=vision.lastAttempt?.provider==='llama.cpp'?'independent_native':vision.lastAttempt?.mode
  const routeChanged=Boolean(attemptMode&&vision.mode&&attemptMode!==vision.mode)
  const modelChanged=Boolean(!routeChanged&&['independent_local','independent_native'].includes(vision.mode)&&vision.backendModel&&
    attemptMode===vision.mode&&vision.lastAttempt?.model&&
    vision.lastAttempt.model!==vision.backendModel)
  const visionRecent=!(routeChanged||modelChanged)&&lastVisionAt>0&&t-lastVisionAt<=6*60*60*1000
  const visionState=!visionConfigured?'disabled':!visionRecent?'unknown':vision.ok===true?'ok':'failed'
  const visionFailures={ollama_service_offline:'本地 Ollama 服务未启动',ollama_model_missing:'所选 Ollama 模型未安装',
    ollama_http_error:'Ollama 返回错误',ollama_request_timeout:'Ollama 识图超时',
    ollama_connection_failed:'Ollama 连接失败',vision_board_deadline:'分镜识图超时',
    vision_board_time_mismatch:'分镜时间码校验未通过',vision_board_grid_mismatch:'分镜格号校验未通过',
    vision_board_truncated:'模型回答被截断',vision_board_empty_answer:'模型没有有效画面回答',
    vision_board_unsegmented:'分镜回答未按图分段',vision_board_unclassified:'视觉分镜识别失败'}
  const nativeFailures={ollama_service_offline:'内置视觉运行时不可用',ollama_model_missing:'内置视觉服务未找到所选模型',
    ollama_http_error:'内置视觉服务返回错误',ollama_request_timeout:'内置视觉识图超时',ollama_connection_failed:'内置视觉服务连接失败'}
  const visionReason=(attemptMode==='independent_native'?nativeFailures[vision.lastAttempt?.errorCode]:null)||visionFailures[vision.lastAttempt?.errorCode]
  const probe=visionConfigured&&vision.mode==='independent_local'?vision.localProbe:null
  const probeAt=asTime(probe?.at),probeRecent=probeAt>0&&probeAt<=t&&t-probeAt<=60_000
  const probeState=probeRecent&&['ready','unavailable','unconfirmed','model-missing','unverified','port-conflict'].includes(probe?.state)?probe.state:''
  const probeIssues={'port-conflict':['Ollama 端口存在多个监听进程','检测到多个进程监听 11434（可能是 IPv4 / IPv6 两个实例）。请等待推理结束，退出重复服务，仅保留一个 Ollama 后刷新；不会自动结束进程或切换地址。','ollama-port-conflict'],unavailable:['Ollama 本地 API 无法连接','无法连接本机 Ollama 模型清单。请先检查现有进程与 11434 端口，再使用「检查 Ollama 服务」，不要重复启动服务。不会自动改用其他模型。','ollama-service-unavailable'],
    unconfirmed:['Ollama 模型清单暂未确认','本次探测未取得可信清单，不代表服务停止、模型丢失或已完成新的视觉观察。请稍后刷新或检查已有服务。','ollama-service-unconfirmed'],
    'model-missing':['Ollama 视觉模型未安装','Ollama 已响应，但当前所选视觉模型不在模型清单中；请到 AI 模型页检查并验收。','ollama-model-missing'],
    unverified:['Ollama 视觉模型待核验','本机服务已响应，当前模型缺少有效的人工视觉验收；请到 AI 模型页核验。','ollama-model-unverified']}
  if(probeIssues[probeState]){
    const [title,detail,code]=probeIssues[probeState]
    issues.push({id:'vision',severity:'warning',title,detail,code,at:probeAt,retryAt:0,canRestoreOllama:false,canCheckOllama:probeState==='unavailable'||probeState==='unconfirmed'})
  }else if(visionConfigured&&vision.mode==='independent_native'&&vision.nativeProbe&&vision.nativeProbe.ready!==true){
    issues.push({id:'vision',severity:'warning',title:'内置视觉资源未就绪',detail:'所选模型文件或运行时未就绪；请到 AI 模型页检查。不会自动切换后端。',code:'native-assets-not-ready',at:0,retryAt:0,canRestoreOllama:false})
  }else if(visionConfigured&&vision.mode==='independent_dsh'&&vision.remoteProbe&&vision.remoteProbe.verified!==true){
    issues.push({id:'vision',severity:'warning',title:'DSH 视觉待验收',detail:'当前远程路由尚未取得有效图片验收；请到 AI 模型页检查。',code:'dsh-vision-unverified',at:0,retryAt:0,canRestoreOllama:false})
  }else if(visionState==='failed'){
    const failureCode=vision.lastAttempt?.errorCode
    // A current ready service supersedes a historical offline/missing-model warning,
    // but is never a new successful image inference receipt.
    if(!(probeState==='ready'&&['ollama_service_offline','ollama_connection_failed','ollama_model_missing'].includes(failureCode)))
      issues.push({id:'vision',severity:'warning',title:'最近一次视频视觉未完成',detail:'最近一次视觉调用未通过核验'+(visionReason?'：'+visionReason:'')+'。未计为已观看；请检查 AI 模型或运行诊断。',code:visionReason?failureCode:'vision-attempt-failed',at:lastVisionAt,retryAt:0,canRestoreOllama:false})
  }
  const visionChannel={id:'video-vision',label:'视频视觉理解',state:visionState,
    lastAt:!visionConfigured||routeChanged||modelChanged?0:lastVisionAt,detail:!visionConfigured?'视觉能力未启用或未配置':routeChanged?
      '当前视觉路由已切换；上次识图属于旧模式，不能作为现有模型结果':modelChanged?
      '当前本地视觉模型已更换；上一次模型的结果不能作为这次选定模型的验收':!visionRecent?
      '尚无近六小时的当前视觉路由生产回执（不额外识图）':
      vision.ok===true?'最近一次视频视觉模型返回可信采样观察':
        '最近一次视频视觉模型调用失败'+(visionReason?'：'+visionReason:'（可导出视觉故障码进一步检查）'),
    model:String(vision.model||'').slice(0,90)}
  const serviceChannel=vision.mode==='independent_native'?{id:'native-vision-service',label:'内置视觉模型',state:!visionConfigured?'disabled':vision.nativeProbe?.ready?'ok':vision.nativeProbe?'failed':'unknown',lastAt:0,detail:!visionConfigured?'未启用内置视觉':vision.nativeProbe?.ready?'模型文件与运行时存在；实际识图以生产回执为准。':vision.nativeProbe?'所选模型或运行时未就绪，请到 AI 模型页检查。':'尚未读取资源状态'}:vision.mode==='independent_dsh'?{id:'dsh-vision-service',label:'DSH 视觉模型',state:!visionConfigured?'disabled':vision.remoteProbe?.verified?'ok':'unknown',lastAt:0,detail:!visionConfigured?'未启用 DSH 视觉':vision.remoteProbe?.verified?'当前路由图片验收已认可；不代表新请求成功。':'当前远程路由尚未取得有效图片验收，请到 AI 模型页检查。'}:probeState?{id:'ollama-service',label:'Ollama 本地服务',state:probeState==='ready'?'ok':probeState==='unconfirmed'?'unknown':'failed',lastAt:probeAt,
    detail:probeState==='ready'?'本机模型清单已响应、所选模型已验收；不代表已完成新的视觉观察。':probeIssues[probeState][1]}:null
  issues.sort((a,b)=>(ISSUE_SEVERITY[b.id]==='critical'?1:0)-(ISSUE_SEVERITY[a.id]==='critical'?1:0))
  const receiveChannel=notificationReceiveHealth(browserReceive,scheduler,masterEnabled)
  if(masterEnabled&&(browserReceive?.phase==='refused'||browserReceive?.diagnostics?.receiveRestriction)&&!browserReceive?.recovering)issues.push({id:'receive',severity:'warning',title:'实时接收受限 · 需要恢复核验',detail:'请先通过官方客户端确认账号限制已解除，再到消息接收页使用恢复核验已有会话。原保护继续有效，不自动通过 HTTP 绕过。',code:'receive-recovery-required',retryAt:0})
  else if(masterEnabled&&browserReceive?.receiveSource!=='native'&&browserReceive?.profileSaved===true&&!receiveChannel.productionReady&&(browserReceive.busy||browserReceive.autoReceivePending||browserReceive.autoReceiveEnabled||['error','login-required','account-mismatch'].includes(browserReceive.phase))){issues.push({id:'receive',severity:'warning',title:transport.recoveryPending?'正在优先恢复实时接收':receiveChannel.connected?'实时接收部分就绪':'实时接收尚未就绪',detail:receiveChannel.detail,code:'receive-not-ready',retryAt:0})}
  return {ok:true,state:issues.length?'degraded':'no-current-alert',issues:issues.slice(0,8),
    channels:[visionChannel,...(serviceChannel?[serviceChannel]:[]),receiveChannel,...lanes,...(replyChannel?[replyChannel]:[])],
    checkedAt:t,note:'本地记录、内置资源状态、DSH 验收记录及低频本机 Ollama 模型清单检查；不调用识图模型、不探测 B站，未发现告警也不等于已确认网络连通。'}
}

// Distinguish a browser socket from a ready production handoff and from the
// last scheduler observation. No extra request, timeout or scheduling rule.
export function notificationReceiveHealth(browser,scheduler={},masterEnabled=true){
  const d=browser?.diagnostics
  const base={id:'websocket-receive',label:'WebSocket 实时接收',state:'unknown',statusLabel:'状态不可读',lastAt:0,detail:'尚未取得本地接收状态；不代表已断线。'}
  if(!masterEnabled)return {...base,state:'disabled',statusLabel:'后台已暂停',detail:'总开关已关闭；不自动接收。'}
  if(browser?.receiveSource==='native'&&browser.nativeReceive){
    const n=browser.nativeReceive,blocked=n.phase==='blocked'||d?.phase==='blocked',ready=!blocked&&n.connected===true;
    return {...base,state:blocked?'backoff':ready?'ok':n.busy?'running':'unknown',statusLabel:blocked?'受保护，未接收':ready?'原生私信接收就绪':n.busy?'原生连接核验中':'HTTP 备用 / 待接入',connected:ready,productionReady:ready,detail:[n.sameAccountNotification?'本次连接已收到同账号通知':n.heartbeatConfirmed?'已确认心跳，尚未观察同账号通知':'尚无本次同账号通知证明','互动使用 HTTP',blocked?'保留账号保护，不绕过':n.retryAt?'下次恢复检查：'+new Date(n.retryAt).toLocaleString('zh-CN'):'复用现有账号授权'].join(' · ')}
  }
  if(!d)return base
  const connectionLabels={receiving:'已观察收帧','handshake-confirmed':'握手成功，等待收帧',connecting:'连接中','not-observed':'尚无连接证据'}
  const phaseLabels={'not-configured':'未设置','saved-unverified':'待核验','opening-qr':'准备扫码','qr-waiting':'等待扫码','qr-scanned':'等待手机确认',opening:'打开登录窗口','login-window':'等待登录',verifying:'核验中',stopping:'正在关闭',verified:'已核验，待接收','receive-starting':'接收准备中',receiving:'接收中','login-required':'登录失效','account-mismatch':'账号不符',refused:'平台拒绝',error:'启动或接收失败'}
  const blocked=d.phase==='blocked'||browser.phase==='refused'||browser.phase==='account-mismatch'
  const connected=d.identity==='verified'&&d.connection==='receiving'&&!blocked&&browser.phase!=='stopping'
  const ready=d.productionConnected===true&&connected
  const retryAt=asTime(d.retryAt),retryLabel=({'waiting-http-evidence':'等待网络可用证据，优先恢复实时接收','hourly-wait':'HTTP 备用，等待每小时实时恢复','ready':'实时恢复待准入','connecting':'实时接收核验中'})[d.retryState]||''
  const retryDetail=!blocked&&!ready&&retryLabel?(retryLabel+(retryAt&&d.retryState!=='ready'?'；若仍未恢复，下次检查：'+new Date(retryAt).toLocaleString('zh-CN'):'')) : ''
  const statusLabel=browser.recoveryPending?'等待实时恢复':browser.recovering?'恢复核验中，原保护生效':blocked?'受保护，未接收':connected?(ready?'已连接':'已连接 · 待交接'):connectionLabels[d.connection]&&d.connection!=='not-observed'?connectionLabels[d.connection]:(!browser.busy&&retryLabel?'HTTP 备用，待恢复':phaseLabels[browser.phase]||'未确认连接')
  const state=browser.recoveryPending?'running':blocked?'backoff':connected?(ready?'ok':'running'):browser.busy===true||d.connection==='receiving'?'running':browser.phase==='error'||browser.phase==='login-required'?'failed':browser.phase==='not-configured'?'disabled':'unknown'
  const modeLabel={push:'WebSocket',http:'HTTP',blocked:'受保护',unknown:'待观察'}
  const t=scheduler.notificationTransport||{},c=scheduler.checks||{}
  const lane=(enabled,mode)=>scheduler.running===false?'调度暂停':enabled===false?'监听暂停':t.recoveryPending?'等待实时恢复':mode==='blocked'?'受保护':mode==='push'?'WebSocket':asTime(t.observedAt)?modeLabel[mode]||'待观察':'待观察'
  const detail=[connectionLabels[d.connection]||'连接状态未知',d.identity==='verified'?'账号已核验':'账号未核验',d.observerAttached===true?'官方事件监听已接入':'官方事件监听未确认',
    browser.recoveryPending?'优先恢复实时接收，暂缓常规 HTTP 轮询':connected?`生产推送${ready?'已就绪':'待就绪，保留 HTTP 补偿'}`:'',
    connected?`接收计数基线：私信${d.dmBaselineSource==='http-verified-connection'?'就绪（当前连接收帧、官方监听及 HTTP 计数核验）':d.dmBaselineSource==='http-assisted'?'就绪（本次连接 HTTP 核验 + 官方通知提示）':d.dmBaseline===true?'就绪':({'waiting-observer':'待监听器接入','waiting-official-hint':'待官方通知提示','waiting-http-baseline':'待现有 HTTP 计数核验'}[d.dmBaselineWait]||(d.dmBaseline===false?'待核验':'未知'))}，互动${d.socialBaselineSource==='http-verified-connection'?'就绪（当前连接收帧、官方监听及 HTTP 计数核验）':d.socialBaselineSource==='http-assisted'?'就绪（本次连接 HTTP 核验 + 官方通知提示）':d.socialBaseline===true?'就绪':({'waiting-observer':'待监听器接入','waiting-official-hint':'待官方通知提示','waiting-http-baseline':'待现有 HTTP 计数核验'}[d.socialBaselineWait]||(d.socialBaseline===false?'待核验':'未知'))}`:'',
    retryDetail,
    t.adapterConfigured===false&&!asTime(t.observedAt)?'调度器尚未观察到生产适配器；不能据此确认当前使用 HTTP':'',
    scheduler.integrationMode&&scheduler.integrationMode!=='autonomous-life'?'当前宿主模式未启用自动互动调度':'',
    scheduler.repliesPaused===true?'回复已暂停，接收继续，待核对义务保留':'',
    `最近私信调度：${lane(c.dm?.enabled,t.dm)}；互动调度：${lane(c.replies?.enabled===false&&c.mentions?.enabled===false?false:undefined,t.social)}`,
    d.reason?({ 'browser-not-found':'未找到受支持的浏览器','browser-pipe-lost':'浏览器连接中断','browser-start-failed':'浏览器启动失败','browser-close-failed-after-qr':'扫码后专用浏览器退出未完成','browser-close-failed-after-verification':'身份核验后专用浏览器退出未完成','browser-launch-failed':'Chromium 进程启动失败','browser-exited':'Chromium 进程已退出','profile-lock-or-already-exists':'专用浏览器资料仍被锁定','invalid-isolated-profile':'专用浏览器资料标记无效','unexpected-browser-page':'专用浏览器存在无法确认的启动页面','browser-document-reset-failed':'旧浏览器页面重置失败','browser-login-reset-failed':'旧浏览器登录状态清理失败','browser-command-timeout':'浏览器控制命令超时','browser-command-refused':'浏览器控制命令被拒绝','browser-pipe-closed':'浏览器控制管道关闭','official-page-navigation-failed':'官方登录或消息页面导航失败','qr-unavailable':'未取得官方登录二维码','qr-render-failed':'二维码绘制失败','qr-restart-failed':'重新扫码任务未能启动','login-setup-no-longer-allowed':'登录期间账号或读取保护条件发生变化','browser-start-or-navigation-failed':'浏览器启动或导航失败','verify-timeout':'身份核验超时','identity-response-unavailable':'未取得身份核验响应','login-required':'网页登录已失效','account-mismatch':'绑定账号不符','platform-refused':'平台拒绝连接','platform-or-login-refused':'平台或登录拒绝','receive-resume-failed':'自动恢复失败','receive-retry-unverified':'自动恢复未取得连接证明','browser-resource-control-failed':'浏览器本地资源控制失败','browser-read-admission-failed':'浏览器本地读取准入失败'}[d.reason]||'已有接收异常回执'):'',
    ({'system-libraries-missing':'Chromium 缺少系统运行库','root-sandbox-required':'Chromium 当前沙箱启动方式不可用','disk-space':'磁盘空间不足',permission:'Chromium 文件权限不足','process-exit-127':'Chromium 退出码 127','browser-executable-missing':'Chromium 可执行文件缺失'})[browser.browserDiagnostic]||'',
    blocked?'不通过 HTTP 绕过平台或账号保护。':ready?'生产推送源已就绪；不代表某条私信已读取。':'HTTP 仅在原调度、权限及预算允许时备用。'].filter(Boolean).join(' · ')
  return {...base,state,statusLabel,detail,connected,productionReady:ready,lastAt:asTime(d.lastFrameAt),lastHintAt:asTime(d.lastOfficialHintAt),
    receivedFrames:Number.isSafeInteger(d.receivedFrames)&&d.receivedFrames>=0?d.receivedFrames:null,
    officialHints:Number.isSafeInteger(d.officialHints)&&d.officialHints>=0?d.officialHints:null}
}

// Read-only host telemetry. No driver installation, model invocation, or process
// enumeration. GPU values are only reported when the vendor supplies real totals.
export function parseNvidiaMemory(output){
  const rows=String(output||'').trim().split(/\r?\n/).map(line=>line.split(',').map(v=>v.trim()))
  if(!rows.length||rows.some(r=>r.length!==2||r.some(v=>!/^\d+(?:\.\d+)?$/.test(v))))return null
  const values=rows.map(r=>r.map(Number))
  if(values.some(([used,total])=>!Number.isFinite(used)||!Number.isFinite(total)||total<=0||used>total))return null
  return {used:values.reduce((n,r)=>n+r[0],0)*1048576,total:values.reduce((n,r)=>n+r[1],0)*1048576,count:values.length,source:'nvidia-smi'}
}
export function cpuSample(previous,current){
  if(!previous||!current||previous.count!==current.count)return null
  const total=current.total-previous.total,idle=current.idle-previous.idle
  return total>0&&idle>=0&&idle<=total?Math.round(100*(total-idle)/total):null
}
