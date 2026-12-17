// Approved fixed asset catalogue for the isolated native vision trial only.
// Each size and SHA-256 is from the exact upstream Git LFS pointer, not Xet hash.
import {VideoReadFailure} from './video-visual-failure.mjs'
import {trackChildClose} from './instance-shutdown.mjs'
import {randomBytes} from 'node:crypto'
import {dirname} from 'node:path'
import {getLocalVisionTestImage,LOCAL_VISION_TEST_PROMPT} from './local-vision-model-manager.mjs'
export {LLAMA_VISION_MODELS,getLlamaVisionModel,llamaVisionAssetUrl} from './llama-vision-catalog.mjs'
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const waitClose=async(closed,ms)=>{let timer;try{await Promise.race([closed,new Promise(resolve=>{timer=setTimeout(resolve,ms)})])}finally{clearTimeout(timer)}}
// Same existing TERM/KILL windows for both owned llama-server processes.
// An exit/error or a successful kill request alone cannot release the lease.
export async function stopLlamaChild(record,{timeoutMs=8000,spawnFailed=false}={}){
  if(record.isClosed())return true
  if(!spawnFailed){try{record.child.kill('SIGTERM')}catch{};await waitClose(record.done,timeoutMs)}
  if(!record.isClosed()){
    if(!spawnFailed)try{record.child.kill('SIGKILL')}catch{}
    await waitClose(record.done,2000)
  }
  return record.isClosed()
}
async function readBounded(response){
  if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error(`视觉服务 HTTP ${response.status}`)}
  const reader=response.body?.getReader();if(!reader)throw Error('视觉服务没有返回内容')
  const chunks=[];let size=0
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>300_000)throw Error('视觉响应超过原本地识图限制');chunks.push(Buffer.from(value))}}
  finally{await reader.cancel().catch(()=>{})}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
// Shared by the two managed local llama.cpp processes. Keep the existing
// dev.123 protocol parser and environment guard in one place.
export function localLlamaEnvironment(){
  return Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.toUpperCase().startsWith('LLAMA_ARG_')&&k.toUpperCase()!=='MTMD_BACKEND_DEVICE'))
}
// Loader errors are machine diagnostics, not model content. Preserve only
// library sonames or ABI identifiers, never raw stderr, paths or arguments.
export function createLlamaLoaderDiagnostic(){
  let tail='',reason='',active=true
  return {observe(chunk){
    if(!active)return
    tail=(tail+chunk.toString()).slice(-4096)
    const missing=tail.match(/error while loading shared libraries:\s*([A-Za-z0-9_+.-]+\.so(?:\.[A-Za-z0-9_+-]+)*):\s*cannot open shared object file/)
    const abi=tail.match(/version [`']((?:GLIBCXX|GLIBC|CXXABI|GOMP|OMP)_[0-9]+(?:\.[0-9]+)+)' not found/)
    if(missing)reason='缺少动态库 '+missing[1].slice(0,96)
    else if(abi)reason='系统运行库版本不兼容：需要 '+abi[1].slice(0,64)
  },reason(){return reason},finish(){active=false;tail=''}}
}
// STATUS_SYSTEM_INTEGRITY_POLICY_VIOLATION is a Windows process status,
// not evidence of a particular policy or a corrupt model. Node can report
// the same 32-bit value as a signed or unsigned integer.
export function llamaWindowsPolicyExitReason(code,platform=process.platform){
  return platform==='win32'&&(code===0xC0E90002||code===-1058471934)
    ?'Windows 应用控制或代码完整性策略阻止了本地运行时（0xC0E90002）；请保留模型及数据，不需要关闭系统安全保护。'
    :''
}
export function createLlamaOffloadTracker(backend){
  let startupTail='',offload=null,checkingStartup=true
  return {observe(chunk){
    if(!checkingStartup||backend==='cpu')return
    const text=startupTail+chunk.toString()
    startupTail=text.slice(-2400)
    for(const match of text.matchAll(/load_tensors:\s+offloaded (\d+)\/(\d+) layers to GPU/g)){
      const layers=Number(match[1]),total=Number(match[2])
      if(Number.isSafeInteger(layers)&&Number.isSafeInteger(total)&&total>0&&layers<=total)offload={layers,total}
    }
  },finish(){checkingStartup=false;startupTail=''},receipt(){return {backend,mode:backend==='cpu'?'cpu':offload?.layers>0?'gpu':'unknown',...(offload||{})}}}
}
export async function withLlamaVisionRuntime({binary,weights,mmproj,model,port,signal,spawnImpl,fetchImpl,backend='cpu',platform=process.platform,onPhase=()=>{},onChild=()=>{}},consume){
  signal.throwIfAborted()
  const key=randomBytes(32).toString('hex'),base=`http://127.0.0.1:${port}`
  const env=localLlamaEnvironment()
  const args=['--model',weights,'--mmproj',mmproj,'--alias',model.id,'--host','127.0.0.1','--port',String(port),'--api-key',key,'--ctx-size','32768','--parallel','1','--n-gpu-layers',backend==='cpu'?'0':'auto',...(backend==='cpu'?['--device','none','--no-mmproj-offload']:['--fit','on','--mmproj-offload']),'--jinja','--no-webui','--cors-origins','localhost']
  let child
  try{child=spawnImpl(binary,args,{cwd:dirname(binary),env,windowsHide:true,shell:false,stdio:['ignore','ignore','pipe']})}
  catch(error){throw new VideoReadFailure('vision-native-start-failed','视觉 llama-server '+(llamaWindowsPolicyExitReason(error?.code,platform)||'无法启动'))}
  const offloadTracker=createLlamaOffloadTracker(backend),loader=createLlamaLoaderDiagnostic()
  child.stderr?.on('data',chunk=>{offloadTracker.observe(chunk);loader.observe(chunk)})
  let processReason=''
  const startupFailure=()=>new VideoReadFailure('vision-native-start-failed','视觉 llama-server '+(processReason||loader.reason()||'启动失败或提前退出'))
  const childReceipt=trackChildClose(child)
  let spawnFailed=false
  child.once('error',error=>{spawnFailed=!child.pid;processReason=llamaWindowsPolicyExitReason(error?.code,platform)})
  child.once('exit',code=>{processReason=llamaWindowsPolicyExitReason(code,platform)||processReason})
  const exitAbort=new AbortController()
  child.once('exit',()=>exitAbort.abort());child.once('error',()=>exitAbort.abort())
  const request=async(path,body,timeout)=>readBounded(await fetchImpl(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.any([signal,exitAbort.signal,AbortSignal.timeout(timeout)])}))
  let active=false
  try{
    onChild(child)
    onPhase('starting-runtime')
    const until=Date.now()+180_000
    let healthy=false
    while(Date.now()<until){
      signal.throwIfAborted();if(exitAbort.signal.aborted||childReceipt.isClosed())throw startupFailure()
      try{if((await request('/health',null,2500))?.status==='ok'){healthy=true;break}}catch{}
      await sleep(500)
    }
    if(!healthy)throw new VideoReadFailure('vision-native-start-timeout','视觉 llama-server 初始化超时')
    signal.throwIfAborted();if(exitAbort.signal.aborted||childReceipt.isClosed())throw startupFailure();offloadTracker.finish();loader.finish();onPhase('checking')
    const acceleration=offloadTracker.receipt()
    active=true
    const result=await consume({port,key,model:model.id,acceleration,signal:AbortSignal.any([signal,exitAbort.signal]),
      request:(body,timeout)=>{if(!active)throw Error('视觉运行时租约已结束');return request('/v1/chat/completions',body,timeout)}})
    signal.throwIfAborted();exitAbort.signal.throwIfAborted()
    return result
  }finally{
    active=false;offloadTracker.finish();loader.finish()
    if(!await stopLlamaChild(childReceipt,{spawnFailed}))throw new VideoReadFailure('vision-native-close-unconfirmed','视觉子进程未确认退出，请检查本机进程；不要重复启动')
  }
}

// The old CPU path remains available. Only a confirmed startup failure may
// select it after a GPU attempt; never replay a consumer or an unknown exit.
export async function withPreferredLlamaVisionRuntime(options,consume){
  const {gpuBinary,gpuBackend,prepareFallback,onRuntime=()=>{},signal}=options
  let consumed=false
  const run=(binary,backend,port,fallback=false)=>withLlamaVisionRuntime({...options,binary,backend,port},lease=>{
    consumed=true
    onRuntime({...lease.acceleration,fallback})
    return consume(lease)
  })
  if(gpuBinary){
    try{return await run(gpuBinary,gpuBackend,options.port)}
    catch(error){
      signal.throwIfAborted()
      if(consumed||!(error instanceof VideoReadFailure)||!['vision-native-start-failed','vision-native-start-timeout'].includes(error.code))throw error
      const port=prepareFallback?await prepareFallback():options.port
      signal.throwIfAborted()
      return run(options.binary,'cpu',port,true)
    }
  }
  return run(options.binary,'cpu',options.port)
}

export async function runLlamaVisionImageTest(options){
  const {model,signal}=options
  return withPreferredLlamaVisionRuntime(options,async({request})=>{
    const result=await request({model:model.id,stream:false,temperature:0,max_tokens:4096,chat_template_kwargs:{enable_thinking:false},messages:[{role:'user',content:[{type:'text',text:LOCAL_VISION_TEST_PROMPT},{type:'image_url',image_url:{url:'data:image/png;base64,'+getLocalVisionTestImage().toString('base64')}}]}]},180_000)
    signal.throwIfAborted()
    const choice=Array.isArray(result?.choices)&&result.choices.length===1?result.choices[0]:null
    if(choice?.finish_reason!=='stop'||typeof choice?.message?.content!=='string'||!choice.message.content.trim())throw Error('未取得完整可见的图片描述；不视为自检成功')
    return {answer:choice.message.content,finishReason:choice.finish_reason}
  })
}
