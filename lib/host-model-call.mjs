import {createHash} from 'node:crypto'
import {modelFailureEvidence} from './model-failure-diagnostics.mjs'
import {modelIds,modelReasoningEfforts,resolveHostModelInfo,hostProviderRegistered} from './model-catalog.mjs'

/**
 * Tool-free one-shot calls through the HOST's already-configured DSH LLM runtime.
 * No headless profile, model configuration copy, API key copy or model-facing tools.
 * Explicit routes never silently fall back to another paid provider.
 */
export function hostLlmService(ctx) {
  let llm
  try { llm = ctx?.get?.('llm') } catch { /* optional service */ }
  if(!llm)try { llm=ctx?.llm } catch { /* missing or undeclared injection */ }
  return llm && typeof llm.stream === 'function' ? llm : null
}

// Only explicitly selected image routes use this service. The host owns
// attachment retention. Private chat images do not inherit this setting.
export function hostAttachmentStore(ctx) {
  let store
  try { store=ctx?.get?.('attachments') } catch { /* optional service */ }
  if(!store)try { store=ctx?.attachments } catch { /* missing or undeclared injection */ }
  return typeof store?.saveImage==='function'?store:null
}

export function resolveHostModelRoute(selection = {}, custom = {}) {
  const provider = String(custom.provider || selection?.provider || selection?.providerId || '').trim()
  const model = String(custom.model || selection?.model || selection?.modelId || '').trim()
  const sameSelectedPair = provider===String(selection?.provider||selection?.providerId||'').trim() && model===String(selection?.model||selection?.modelId||'').trim()
  // An explicitly configured route with blank effort leaves the setting to
  // the host/provider. The current session's effort belongs only to its own pair.
  const configuredPair = Boolean(custom.provider || custom.model)
  const explicitEffort=custom.reasoningEffort!==undefined
  let reasoningEffort = String(explicitEffort ? (custom.reasoningEffort ?? '') : (!configuredPair && sameSelectedPair ? (selection?.reasoningEffort ?? '') : '')).trim()
  if (reasoningEffort.startsWith('"')) {
    try { const parsed = JSON.parse(reasoningEffort); if (typeof parsed === 'string') reasoningEffort = parsed }
    catch { /* validation below */ }
  }
  if (!provider || !model) throw Error('当前 DSH 没有可用的默认 Provider/模型 ID，请先在 DSH 模型设置中选择模型')
  if ([provider, model, reasoningEffort].some(s => /[\r\n\0]/.test(s))) throw Error('模型字段格式错误')
  if (reasoningEffort.startsWith('{') || reasoningEffort.startsWith('[')) {
    throw Error('宿主直接模型调用只支持字符串思考深度，请在模型设置中选择普通档位')
  }
  return { provider, model, ...(reasoningEffort ? { reasoningEffort } : {}) }
}

/** Only use capability fields actually declared by the live host. A catalog
 * hint is not a connection proof. Never map an invalid user setting to a
 * different effort, or infer an off/default setting from missing metadata. */
export async function assertHostModelCapabilities(llm,route,{images=false,signal}={}) {
  if(typeof llm?.listProviders==='function'){
    const raw=await llm.listProviders()
    signal?.throwIfAborted()
    if(hostProviderRegistered(raw,route.provider)===false)
      throw Object.assign(Error(`DSH 当前未注册模型提供方「${route.provider}」（NO_ADAPTER）。请先在 DSH 的 Models 页面修复该提供方；插件不会偷偷切换模型。`),{code:'NO_ADAPTER'})
  }
  if(!route.reasoningEffort&&!images)return
  let raw
  try{raw=await llm?.listModels?.(route.provider)}catch{/* exact lookup can still succeed */}
  signal?.throwIfAborted()
  const rows=Array.isArray(raw)?raw:Array.isArray(raw?.models)?raw.models:[]
  const model=await resolveHostModelInfo(llm,route.provider,route.model,rows.find(x=>x&&typeof x==='object'&&modelIds([x])[0]===route.model))
  signal?.throwIfAborted()
  if(!model)return
  const efforts=modelReasoningEfforts(model)||[]
  if(route.reasoningEffort&&efforts.length&&!efforts.includes(route.reasoningEffort))
    throw Object.assign(Error('DSH model does not support reasoning effort '+JSON.stringify(route.reasoningEffort)+'（当前模型已声明其他档位，请检查配置）'),{code:'UNSUPPORTED_REASONING_EFFORT'})
  const modalities=model.inputModalities??model.input
  if(images&&Array.isArray(modalities)&&modalities.length&&!modalities.includes('image'))
    throw Object.assign(Error('DSH model does not support image input（当前模型未声明图片输入能力）'),{code:'UNSUPPORTED_CONTENT'})
}

// Own only plugin model requests that already require the master switch.
// Aborting requests cancellation; actual settlement still belongs to the
// provider stream and the existing instanceWork lifetime tracker.
export function createPauseableHostModelWork() {
  const active = new Map()
  const idleWaiters = new Set()
  const notifyIdle = () => {
    if (active.size) return
    for (const resolve of idleWaiters) {
      try { resolve({idle:true,active:0,cancelRequested:0}) } catch {}
    }
    idleWaiters.clear()
  }
  const run = async task => {
    const controller = new AbortController()
    const row = {controller,startedAt:Date.now(),cancelRequestedAt:0}
    active.set(controller,row)
    try { return await task(controller.signal) }
    finally {
      active.delete(controller)
      notifyIdle()
    }
  }
  const abort = (reason=Error('大肥鱼已暂停，后台模型调用已请求取消')) => {
    let count = 0
    const at=Date.now()
    for (const row of active.values()) {
      if (row.controller.signal.aborted) continue
      row.cancelRequestedAt=at
      row.controller.abort(reason)
      count++
    }
    return count
  }
  const status = (at=Date.now()) => {
    const rows=[...active.values()]
    const cancelled=rows.filter(row=>row.controller.signal.aborted)
    const oldest=rows.reduce((value,row)=>Math.max(value,Math.max(0,at-row.startedAt)),0)
    const oldestCancel=cancelled.reduce((value,row)=>Math.max(value,Math.max(0,at-(row.cancelRequestedAt||row.startedAt))),0)
    return {active:rows.length,cancelRequested:cancelled.length,oldestAgeMs:oldest,oldestCancelAgeMs:oldestCancel}
  }
  const waitForIdle = (timeoutMs=15_000) => {
    const snapshot=status()
    if (!snapshot.active)return Promise.resolve({idle:true,active:0,cancelRequested:0})
    const limit=Math.max(0,Math.min(300_000,Number(timeoutMs)||0))
    return new Promise(resolve=>{
      let timer
      const finish=result=>{if(timer)clearTimeout(timer);idleWaiters.delete(finish);resolve(result)}
      idleWaiters.add(finish)
      if(limit===0)finish({...status(),idle:false})
      else timer=setTimeout(()=>finish({...status(),idle:false}),limit)
      timer?.unref?.()
    })
  }
  return { run, abort, activeCount:()=>active.size, status, waitForIdle }
}

export async function runHostModelText({ onUsage, llm, selection, custom, prompt, maxChars = 4500, timeoutMs = 120_000, images = [], signal, attachmentStore = null, checkCurrent = null, debugObserver = null, probePhase = null }) {
  signal?.throwIfAborted()
  if (!llm || typeof llm.stream !== 'function') throw Error('DSH 宿主模型服务尚未就绪')
  const route = resolveHostModelRoute(selection, custom)
  const text = String(prompt ?? '')
  if (!text.trim() || text.length > 180_000) throw Error('模型输入为空或过长')
  const controller = new AbortController()
  const abort = () => controller.abort(signal.reason)
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  const timeout = setTimeout(() => controller.abort(), Math.max(1000, Math.min(300_000, timeoutMs)))
  timeout.unref?.()
  let answer = ''
  let blockText = ''
  let finish = null, returned = null, failure = false, submitted = false
  const promptHash=createHash('sha256').update('life-prompt-or-target-v1\0'+text).digest('hex').slice(0,16)
  const debug=(phase,data)=>{try{debugObserver?.(phase,data)}catch{}}
  try {
    // The existing operation deadline includes catalog lookup and attachment
    // preparation. Do not race or release ownership of a still-running call.
    await assertHostModelCapabilities(llm,route,{images:images.length>0,signal:controller.signal})
    controller.signal.throwIfAborted()
    checkCurrent?.()
    // Critical: NO tools or tool history. This is not an agent turn and cannot
    // access filesystem, Bilibili MCP, browser or the main session's tools.
    let imageBlocks=images.map(x=>({type:'image',mimeType:x.mimeType,data:x.data}))
    if(attachmentStore&&images.length){
      imageBlocks=[]
      try{
        for(const x of images){
          controller.signal.throwIfAborted()
          checkCurrent?.()
          const saved=await attachmentStore.saveImage({data:Buffer.from(x.data,'base64'),mediaType:x.mimeType})
          controller.signal.throwIfAborted()
          const ref=saved?.ref||saved
          if(typeof ref?.attachmentId!=='string'||!ref.attachmentId||typeof ref.mediaType!=='string')throw Error('invalid attachment reference')
          imageBlocks.push({type:'image',attachment:ref})
        }
      }catch{
        controller.signal.throwIfAborted()
        checkCurrent?.()
        throw Object.assign(Error('DSH 图片附件准备失败'),{modelTestCode:'host-image-attachment-failed'})
      }
    }
    const request = {
      ...route,
      messages: [{ role: 'user', content: [{ type: 'text', text },...imageBlocks] }],
      tools: [],
      signal: controller.signal,
    }
    controller.signal.throwIfAborted()
    checkCurrent?.()
    probePhase?.('stream')
    submitted=true
    debug('request',{route,promptHash,reasoningEffort:route.reasoningEffort??null,effortOmitted:!Object.hasOwn(route,'reasoningEffort'),messages:[{role:'user',content:[{type:'text',text},...imageBlocks.map(x=>({type:'image',mimeType:x.mimeType||x.attachment?.mediaType||'',binaryOmitted:true}))]}],tools:[]})
    for await (const chunk of llm.stream(request)) {
      controller.signal.throwIfAborted()
      if (chunk?.type === 'text-delta') answer += String(chunk.text || '')
      else if (chunk?.type === 'block-end' && chunk.block?.type === 'text') blockText += String(chunk.block.text || '')
      else if (chunk?.type === 'tool-call-delta' || (chunk?.type === 'block-end' && chunk.block?.type === 'tool-call')) {
        throw Error('无工具模型请求返回了工具调用，已拒绝执行')
      }
      else if (chunk?.type === 'finish') {
        finish = chunk.reason
        // A rejected/truncated result may still have incurred real usage.
        try { onUsage?.(chunk.usage ?? finish?.usage) } catch { /* telemetry is optional */ }
        break
      }
      if (answer.length > Math.max(12_000, maxChars * 4)) throw Error('模型输出超出安全长度限制')
    }
    signal?.throwIfAborted()
    if (controller.signal.aborted) throw Error('DSH 宿主模型请求超时')
    checkCurrent?.()
    if (!finish || !['stop', 'max-tokens'].includes(finish.kind)) {
      const detail = finish?.failure?.message || finish?.failure?.code || finish?.kind || '没有收到完成标记'
      // Preserve the existing safe diagnostic fields before the legacy
      // message truncation. Never attach the upstream failure object/body.
      const evidence=modelFailureEvidence(finish?.failure)
      throw Object.assign(Error('DSH 宿主模型调用失败：' + String(detail).slice(0, 280)),{
        code:finish?.failure?.code,status:finish?.failure?.status,
        type:evidence.providerErrorType,requestId:evidence.requestId
      })
    }
    if (finish.kind === 'max-tokens') throw Object.assign(Error('模型输出达到 token 上限，结果可能不完整，已拒绝使用'),{modelTestCode:'output-truncated'})
    const result = (answer || blockText).trim().slice(0, maxChars)
    if (!result) throw Object.assign(Error('DSH 宿主模型返回空内容'),{modelTestCode:'empty-answer'})
    returned=result
    return result
  } catch (e) {
    failure=true
    signal?.throwIfAborted()
    if (controller.signal.aborted) throw Error('DSH 宿主模型请求超时')
    throw e
  } finally {
    if(submitted)debug('response',{route,promptHash,rawText:answer,rawBlockText:blockText,returnedText:returned,finishKind:finish?.kind||null,failed:failure,aborted:controller.signal.aborted})
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
  }
}
