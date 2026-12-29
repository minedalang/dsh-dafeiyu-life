/** Scoped remote vision uses the existing host LLM and the original Python
 * sampler/evidence verifier. The loopback capability is limited to this one
 * worker and is never attached to the ordinary MCP or a model-facing tool. */
import {createServer} from './host-network.mjs'
import {randomBytes,timingSafeEqual,createHash} from 'node:crypto'
import {McpClient} from './mcp.mjs'
import {VideoReadFailure,videoWorkerFailure,videoReadDiagnostic} from './video-visual-failure.mjs'
import {resolveHostModelRoute,runHostModelText} from './host-model-call.mjs'

import {modelFailureEvidence} from './model-failure-diagnostics.mjs'
import {isLifeResourceAdmissionError} from './life-resource-scheduler.mjs'

// Return only fixed categories. Only the code and image transport reach Python.
function hostFailure(error){
  if(error instanceof VideoReadFailure)return videoReadDiagnostic(error)
  const {category,hostCode}=modelFailureEvidence(error)
  const code=isLifeResourceAdmissionError(error)?'admission':
    error?.modelTestCode==='host-image-attachment-failed'||['ATTACHMENT_NOT_FOUND','ATTACHMENT_CORRUPT'].includes(hostCode)?'attachment':
    error?.modelTestCode==='empty-answer'?'empty':
    error?.modelTestCode==='output-truncated'?'truncated':
    hostCode==='UNSUPPORTED_CONTENT'?'image-input':
    hostCode==='UNSUPPORTED_REASONING_EFFORT'?'effort':
    hostCode==='NO_ADAPTER'?'route-unavailable':
    category==='provider-unavailable'?'unclassified':category
  return videoReadDiagnostic(new VideoReadFailure('vision-dsh-'+code,'宿主视觉调用未完成'))
}

export async function callScopedHostVision({llm,selection,custom,command,script,home,env={},args={},isCurrent,signal,
  invoke,attachmentStore=null,makeClient=options=>new McpClient(options),timeoutMs=250000}={}){
  const current=()=>!signal?.aborted&&isCurrent?.()===true
  const check=()=>{if(!current())throw new VideoReadFailure('vision-scope-changed','宿主视觉调用范围已失效');return true}
  check()
  if(!llm||typeof llm.stream!=='function')throw new VideoReadFailure('vision-dsh-route-unavailable','DSH 宿主模型服务尚未就绪')
  const route=resolveHostModelRoute(selection,custom)
  const routeKey=createHash('sha256').update(JSON.stringify(route)).digest('hex')
  const token=randomBytes(32).toString('hex'),abort=new AbortController()
  let client,active=null,used=false,diagnostic=null
  const stop=()=>{abort.abort();client?.stop?.()}
  const server=createServer(async(req,res)=>{
    const reply=(status,data)=>{if(!res.destroyed&&!res.writableEnded){res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data))}}
    const got=Buffer.from(String(req.headers.authorization||'')),want=Buffer.from('Bearer '+token)
    if(req.method!=='POST'||req.url!=='/vision'||got.length!==want.length||!timingSafeEqual(got,want)||!current()||abort.signal.aborted||used)return reply(403,{ok:false})
    // One already-admitted sampling operation, one model invocation. No
    // provider override, tools, credentials, shell or arbitrary URLs.
    used=true
    try{
      let size=0;const parts=[]
      for await(const part of req){size+=part.length;if(size>32*1024*1024)return reply(413,{ok:false});parts.push(part)}
      const packet=JSON.parse(Buffer.concat(parts).toString('utf8'))
      if(!packet||typeof packet.prompt!=='string'||!packet.prompt.trim()||!Array.isArray(packet.images)||!packet.images.length||
        packet.images.some(x=>x?.mimeType!=='image/jpeg'||typeof x.data!=='string'||!x.data||Buffer.from(x.data,'base64').subarray(0,2).toString('hex')!=='ffd8'))return reply(400,{ok:false})
      check();abort.signal.throwIfAborted()
      active=Promise.resolve().then(async()=>{
        check();abort.signal.throwIfAborted()
        try{return await (invoke||runHostModelText)({llm,selection,custom:route,prompt:packet.prompt,images:packet.images,attachmentStore,checkCurrent:check,maxChars:32000,timeoutMs:220000,signal:abort.signal})}
        catch(error){if(current()&&!abort.signal.aborted)diagnostic=hostFailure(error);throw error}
      })
      const answer=await active
      check();abort.signal.throwIfAborted()
      return reply(200,{ok:true,answer})
    }catch{return reply(503,{ok:false,...(diagnostic?{code:diagnostic.code,protocol:attachmentStore?'attachment-ref':'inline'}:{})})}finally{active=null}
  })
  try{
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
    check()
    client=makeClient({command,args:[script],cwd:home,env:{...env,BILI_MCP_TOOLS:'bili_preview_vision',BILI_JS_MCP_ADAPTER:'0',BILI_JS_READ_GATE_TOKEN:'',
      BILI_DUTY_VIDEO_PICK_FLOW:'0',BILI_DUTY_LIFE_ROUND_ID:'',BILI_VISION_ENABLED:'1',BILI_VISION_MODE:'independent_dsh',BILI_VISION_DSH_ARGV:'',
      BILI_VISION_DSH_PROVIDER:route.provider,BILI_VISION_DSH_MODEL:route.model,BILI_HOST_VISION_ROUTE_KEY:routeKey,
      BILI_HOST_VISION_PORT:String(server.address().port),BILI_HOST_VISION_TOKEN:token},log:()=>{}})
    signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop()
    let result
    try{result=await client.call('bili_preview_vision',args,{timeoutMs,beforeRequest:check})}
    catch(error){throw videoWorkerFailure(error,'宿主视觉专用 Python 未取得有效回执')}
    check()
    if(!result||typeof result!=='object'||typeof result.ok!=='boolean')throw new VideoReadFailure('vision-worker-invalid-receipt','宿主视频视觉未返回有效结构化回执')
    // Preserve the original worker evidence and its failure status; the host
    // knows when its own invocation failed, without exposing provider payloads.
    if(diagnostic&&result.ok===false&&!result.readDiagnostic)return {...result,readDiagnostic:diagnostic}
    return result
  }finally{
    signal?.removeEventListener('abort',stop);abort.abort()
    try{if(typeof client?.stopAndWait==='function')await client.stopAndWait();else client?.stop?.()}
    finally{
      if(server.listening){const closed=new Promise(resolve=>server.close(resolve));server.closeAllConnections?.();await closed}
      if(active)await active.catch(()=>{})
    }
  }
}
