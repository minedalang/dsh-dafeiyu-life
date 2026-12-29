import {hostFetch} from './host-network.mjs'
/**
 * 2.8.1-dev.2b: fixed-catalog, loopback-only Ollama model manager.
 * No third-party code is copied. Model weights are downloaded by a separately
 * installed Ollama daemon only after an explicit owner action.
 */
import {readFileSync,writeFileSync,renameSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
const ENDPOINT='http://127.0.0.1:11434'
export const LOCAL_VISION_MODELS=Object.freeze([
  Object.freeze({id:'qwen3.5-2b',name:'Qwen3.5 2B',ollama:'qwen3.5:2b',source:'https://ollama.com/library/qwen3.5:2b',license:'Apache-2.0'}),
  Object.freeze({id:'qwen3.5-4b',name:'Qwen3.5 4B',ollama:'qwen3.5:4b',source:'https://ollama.com/library/qwen3.5:4b',license:'Apache-2.0'}),
  Object.freeze({id:'minicpm-v4.7-1b',name:'MiniCPM-V 4.7 1B（历史用户兼容 · 不提供下载）',downloadable:false,ollama:'openbmb/minicpm-v4.7:1b',source:'https://github.com/OpenBMB/MiniCPM-V',license:'upstream model license; review before use',compatibility:'部分 Ollama 版本尚不能加载该模型；下载后必须通过图片推理自检。'}),
])
const BY_ID=new Map(LOCAL_VISION_MODELS.map(model=>[model.id,model]))
const PHASES=new Set(['pulling','checking','deleting'])
// Single immutable test asset: the exact owner-supplied PNG used in Ollama
// requests is served by the management API. No generated approximation.
const TEST_IMAGE_BYTES=readFileSync(new URL('./assets/local-vision-selftest-dafeiyu.png',import.meta.url))
const TEST_IMAGE_BASE64=TEST_IMAGE_BYTES.toString('base64')
export function getLocalVisionTestImage(){return TEST_IMAGE_BYTES}
export const LOCAL_VISION_TEST_PROMPT='请观察这张大肥鱼的角色图片，用中文自然、具体地描述你真正看见的内容，包括人物外观、头发、服饰、配饰、姿态和背景。若有看不清的地方请直说，不要猜测。'
const TEST_IMAGE=Object.freeze({
  mime:'image/png',url:'/api/bili-duty/local-vision/selftest-image',
  description:'大肥鱼角色立绘，蓝色头发与鱼尾，深蓝色女仆服饰。',
  expected:'由用户查看实际回复后自行判断；程序不进行语义打分',
})
const brief=(x,max=460)=>{
  // Keep the terminal cause (DNS/proxy/TLS/timeout) rather than clipping it after the URL.
  const message=String(x?.message||x||'').replace(/[\x00-\x1f]+/g,' ').replace(/([?&](?:token|key|signature|secret|password)=)[^&\s]+/gi,'$1[redacted]')
  return message.length<=max?message:message.slice(0,120)+' … '+message.slice(-(max-125))
}
const downloadError=(error)=>{
  const message=String(error?.message||error||'')
  if(/max retries exceeded|r2\.cloudflarestorage\.com|no such host|proxyconnect|connection reset|i\/o timeout|tls handshake timeout|x509/i.test(message)){
    return 'Ollama 下载网络失败：请确认 Ollama 后台服务已使用 HTTPS_PROXY，核对本机代理端口、DNS 和 Cloudflare R2 可达性；必要时完全退出并重启 Ollama。详情：'+brief(error,380)
  }
  return brief(error)
}
export function getLocalVisionModel(id){return BY_ID.get(id)||null}
export function createLocalVisionModelManager({fetchImpl=hostFetch,logger=console,stateDir=''}={}){
  if(typeof fetchImpl!=='function')throw TypeError('fetch is required')
  let task=null,controller=null
  const progress={phase:'idle',model:'',percent:0,completed:0,total:0,error:'',updatedAt:Date.now()}
  const checked=new Set()
  // A completed human review belongs to the exact installed Ollama digest,
  // never just the display name. The file stores no picture, answer or credentials.
  const approvalFile=stateDir?join(stateDir,'local-vision-approvals.json'):''
  const approvals=new Map()
  // Ollama /api/tags reports bare 64-digit hex digests on many releases;
  // normalize to a single canonical identity without weakening SHA-256 matching.
  const digestOf=v=>{const raw=String(v||'').trim().toLowerCase();return /^(?:sha256:)?[0-9a-f]{64}$/.test(raw)?'sha256:'+raw.replace(/^sha256:/,''):''}
  if(approvalFile){
    try{
      if(statSync(approvalFile).size<=4096){
        const saved=JSON.parse(readFileSync(approvalFile,'utf8'))
        if(saved?.version===1&&Array.isArray(saved.items))for(const row of saved.items.slice(0,LOCAL_VISION_MODELS.length)){
          if(getLocalVisionModel(row?.id)&&digestOf(row?.digest)&&/^\d{4}-\d{2}-\d{2}T/.test(String(row?.reviewedAt||'')))
            approvals.set(row.id,{digest:digestOf(row.digest),reviewedAt:String(row.reviewedAt)})
        }
      }
    }catch{}
  }
  const saveApprovals=()=>{
    if(!approvalFile)return false
    try{
      const body=JSON.stringify({version:1,items:[...approvals].map(([id,v])=>({id,...v}))})
      const temp=approvalFile+'.tmp-'+process.pid
      writeFileSync(temp,body,{mode:0o600});renameSync(temp,approvalFile)
      if(readFileSync(approvalFile,'utf8')!==body)throw Error('保存后文件回读不一致')
      return true
    }catch(error){logger.warn?.('视觉验收凭据未能保存：'+brief(error,100));return false}
  }
  const currentDigests=new Map()
  const verificationByModel=new Map()
  const update=values=>Object.assign(progress,values,{updatedAt:Date.now()})
  async function request(path,{method='GET',body,signal,timeoutMs=2400}={}){
    const response=await fetchImpl(ENDPOINT+path,{
      method,headers:body?{'content-type':'application/json'}:undefined,
      body:body?JSON.stringify(body):undefined,
      signal:signal||AbortSignal.timeout(timeoutMs),redirect:'error',
    })
    if(!response.ok){
      let reason=''
      // A model-loading failure (e.g. Failed to load CLIP model) is more
      // informative than HTTP 500 and must be shown beside the self-test.
      if(path==='/api/chat'){
        try{
          const body=await response.text()
          if(body){
            try{reason=String(JSON.parse(body)?.error||body)}catch{reason=body}
          }
        }catch{}
      }
      throw Error('本地 Ollama 请求失败 HTTP '+response.status+(reason?'：'+brief(reason,360):''))
    }
    return response
  }
  async function inspectThinking(id){
    const model=getLocalVisionModel(id)
    if(!model)return {ok:false,known:false,values:[],error:'不支持的本地模型'}
    try{
      const response=await request('/api/show',{method:'POST',body:{model:model.ollama},timeoutMs:4000})
      const info=await response.json()
      const meta=info?.thinking
      if(!meta||!Array.isArray(meta.values))return {ok:true,known:false,values:[],message:'Ollama 未返回可用的思考等级元数据；可使用模型默认/开/关'}
      const values=meta.values.filter(x=>typeof x==='boolean'||['low','medium','high'].includes(x))
      return {ok:true,known:true,values,default:meta.default??null}
    }catch(error){return {ok:false,known:false,values:[],error:brief(error,160)}}
  }
  function modelState(x,installed,digest){
    const saved=approvals.get(x.id)
    const matching=Boolean(installed&&saved&&digest&&saved.digest===digest)
    if(installed&&saved&&digest&&saved.digest!==digest){approvals.delete(x.id);checked.delete(x.id);verificationByModel.delete(x.id);saveApprovals()}
    const verified=Boolean(installed&&digest&&(matching||checked.has(x.id)))
    const original=verificationByModel.get(x.id)
    const verification=original||(matching?{status:'approved',reviewedAt:saved.reviewedAt,
      answer:'此模型的原图识别已由用户人工认可（已恢复认可记录，回答原文未持久保存）。'}:null)
    return {...x,installed,verified,verification,
      approvalStatus:!installed?'model-unavailable':matching?'restored':
        !digest?'digest-unavailable':saved?'model-changed':'needs-review',
      reviewedAt:matching?saved.reviewedAt:null}
  }
  async function list(){
    try{
      const response=await request('/api/tags')
      const result=await response.json()
      if(!Array.isArray(result.models))throw Error('Ollama 返回的模型清单格式无效，保留已有人工认可记录待重试')
      // Ollama may return a short tag or its fully-qualified official registry name.
      // Match only the fixed catalog; never accept user aliases or a different quantization.
      const canonicalTag=value=>String(value||'').replace(/^registry\.ollama\.ai\//,'').replace(/^library\//,'')
      const installed=new Map(),sizes=new Map(),conflicts=new Set()
      for(const row of result.models){
        if(!row||typeof row!=='object')continue
        const names=[row.name,row.model].filter(v=>typeof v==='string'&&v).map(canonicalTag)
        if(!names.length||names.some(name=>name!==names[0]))continue
        const tag=names[0],digest=digestOf(row.digest)
        if(!LOCAL_VISION_MODELS.some(model=>model.ollama===tag))continue
        if(installed.has(tag)&&installed.get(tag)!==digest){conflicts.add(tag);continue}
        installed.set(tag,digest)
        if(Number.isSafeInteger(row.size)&&row.size>0)sizes.set(tag,row.size)
      }
      for(const tag of conflicts)installed.delete(tag)
      for(const model of LOCAL_VISION_MODELS){
        if(installed.has(model.ollama))currentDigests.set(model.id,installed.get(model.ollama))
        else {
          checked.delete(model.id);currentDigests.delete(model.id)
          // Ollama may temporarily omit a model (service rebuilding, alias
          // changes, transient list). Preserve the digest-bound approval but
          // never allow use until the exact model and digest reappear.
        }
      }
      return {running:true,serviceStatus:'ready',models:LOCAL_VISION_MODELS.map(x=>({...modelState(x,installed.has(x.ollama),installed.get(x.ollama)),installedSizeBytes:installed.has(x.ollama)?sizes.get(x.ollama)||null:null})),testImage:TEST_IMAGE,progress:{...progress},runtime:'Ollama',runtimeRequired:true}
    }catch(error){const refused=error?.cause?.code==='ECONNREFUSED'||error?.code==='ECONNREFUSED';return {running:false,serviceStatus:refused?'connection-refused':'unconfirmed',models:LOCAL_VISION_MODELS.map(x=>({...modelState(x,false,''),installed:false,availability:'unknown-offline'})),testImage:TEST_IMAGE,progress:{...progress},runtime:'Ollama',runtimeRequired:true,error:'Ollama：'+brief(error)+'；本次模型清单不可用，请检查服务或稍后重试。'}}
  }
  async function verify(model,{signal,thinkingMode='off'}={}){
    // A voluntary re-test must not erase an already accepted digest. Only
    // explicit rejection, deletion or a proven digest change revokes it.
    const result={model:model.id,reviewId:randomUUID(),status:'running',
      startedAt:new Date().toISOString(),answer:'',error:'',doneReason:'',hadThinking:false}
    verificationByModel.set(model.id,result)
    update({phase:'checking',model:model.id,error:''})
    try{
      const mode=['default','off','on','low','medium','high'].includes(thinkingMode)?thinkingMode:'off'
      if(['on','low','medium','high'].includes(mode)){
        const capability=await inspectThinking(model.id)
        if(['low','medium','high'].includes(mode)&&(!capability.known||!capability.values.includes(mode)))
          throw Error('本地模型不支持此思考等级：'+mode)
        if(mode==='on'&&capability.known&&capability.values.length===1&&capability.values[0]===false)
          throw Error('本地模型不支持开启思考')
      }
      const think=mode==='off'?false:mode==='on'?true:mode
      const response=await request('/api/chat',{method:'POST',body:{
        model:model.ollama,stream:false,keep_alive:'5m',
        ...(mode==='default'?{}:{think}),
        options:{temperature:0,num_predict:mode==='off'?4096:8192},
        messages:[{role:'user',content:LOCAL_VISION_TEST_PROMPT,images:[TEST_IMAGE_BASE64]}],
      },signal:signal?AbortSignal.any([signal,AbortSignal.timeout(180_000)]):undefined,timeoutMs:180_000})
      const data=await response.json()
      // Do not impose a synthetic output-token limit or truncate the final
      // response. Only an actual, successful image response enters user review.
      result.answer=String(data?.message?.content||'')
      result.hadThinking=Boolean(data?.message?.thinking)
      result.doneReason=String(data?.done_reason||'').slice(0,80)
      if(!result.answer.trim())throw Error('图片请求已返回，但没有可供用户查看的最终文字；无法人工验收')
      result.status='awaiting_review'
      result.finishedAt=new Date().toISOString()
      update({phase:'idle',model:model.id,percent:100,error:''})
      return {ok:true,verified:false,awaitingReview:true,model:model.id,reviewId:result.reviewId}
    }catch(error){
      result.status='failed'
      result.error=brief(error,400)
      result.finishedAt=new Date().toISOString()
      update({phase:signal?.aborted?'cancelled':'error',model:model.id,error:result.error})
      throw error
    }
  }
  async function review(id,{reviewId,accepted}={}){
    const model=getLocalVisionModel(id)
    if(!model)throw Error('不支持的本地视觉模型')
    if(task||PHASES.has(progress.phase))throw Error('模型任务正在执行，暂不能确认')
    if(typeof accepted!=='boolean')throw Error('必须明确认可或否决验证结果')
    const record=verificationByModel.get(id)
    if(!record||record.status!=='awaiting_review'||record.reviewId!==reviewId)
      throw Error('验证记录已失效，请重新执行图片识别后再确认')
    const state=await list()
    if(!state.running||!state.models.find(x=>x.id===id)?.installed)
      throw Error('模型已不可用，不能确认图片识别结果')
    const digest=accepted?currentDigests.get(id):''
    if(accepted&&!digest)throw Error('当前 Ollama 未返回可靠模型 SHA-256 摘要，不能持久认可；请恢复服务后重试')
    const reviewedAt=new Date().toISOString()
    if(accepted){
      const previous=approvals.get(id)
      approvals.set(id,{digest,reviewedAt})
      if(approvalFile&&!saveApprovals()){
        if(previous)approvals.set(id,previous)
        else approvals.delete(id)
        throw Error('图片人工认可未能写入本机持久验收文件；请检查插件数据目录权限，不能视为重启后已验收')
      }
      checked.add(id)
    }else{
      const previous=approvals.get(id)
      approvals.delete(id)
      if(approvalFile&&!saveApprovals()){
        if(previous)approvals.set(id,previous)
        throw Error('无法持久撤销本地视觉模型认可；请检查插件数据目录权限后重试')
      }
      checked.delete(id)
    }
    record.status=accepted?'approved':'rejected'
    record.reviewedAt=reviewedAt
    record.reviewedBy='owner'
    update({phase:'idle',model:id,error:''})
    return {ok:true,model:id,verified:accepted,reviewed:true}
  }
  function start(id){
    const model=getLocalVisionModel(id)
    if(!model)throw Error('不支持的本地视觉模型')
    if(model.downloadable===false)throw Error('此历史模型仅允许继续使用或删除，不再提供下载安装')
    if(task||PHASES.has(progress.phase))throw Error('已有本地视觉模型任务正在执行')
    controller=new AbortController()
    const signal=controller.signal
    update({phase:'pulling',model:id,percent:0,completed:0,total:0,error:''})
    task=(async()=>{
      try{
        const response=await request('/api/pull',{method:'POST',body:{model:model.ollama,stream:true},signal,timeoutMs:120_000})
        if(!response.body)throw Error('Ollama 未返回下载进度')
        let pending='',length=0,success=false
        const decoder=new TextDecoder()
        for await(const chunk of response.body){
          if(signal.aborted)throw Object.assign(Error('已取消下载'),{name:'AbortError'})
          length+=chunk.length
          if(length>15_000_000)throw Error('Ollama 进度输出超过安全上限')
          pending+=decoder.decode(chunk,{stream:true})
          if(pending.length>200_000)throw Error('Ollama 进度消息异常')
          while(pending.includes('\n')){
            const newline=pending.indexOf('\n');const row=pending.slice(0,newline);pending=pending.slice(newline+1)
            if(!row.trim())continue
            const data=JSON.parse(row)
            if(data.error)throw Error('模型下载失败：'+brief(data.error))
            if(data.status==='success')success=true
            const completed=Math.max(0,Number(data.completed)||0),total=Math.max(0,Number(data.total)||0)
            update({phase:'pulling',completed,total,percent:total?Math.min(99,Math.floor(completed/total*100)):0})
          }
        }
        pending+=decoder.decode()
        if(pending.trim()){
          const data=JSON.parse(pending);if(data.error)throw Error('模型下载失败：'+brief(data.error))
          if(data.status==='success')success=true
        }
        if(signal.aborted)throw Object.assign(Error('已取消下载'),{name:'AbortError'})
        if(!success)throw Error('Ollama 下载流已结束，但未返回成功回执；请刷新模型清单后重试。')
        return await verify(model,{signal})
      }catch(error){
        update({phase:signal.aborted?'cancelled':'error',error:signal.aborted?'已取消下载或验证':downloadError(error),model:id})
        logger.warn?.('本地视觉模型未就绪：'+brief(error))
        throw error
      }finally{task=null;controller=null}
    })()
    return task
  }
  function cancel(){if(!controller)return false;controller.abort();return true}
  async function remove(id){
    const model=getLocalVisionModel(id)
    if(!model)throw Error('不支持的本地视觉模型')
    if(task||PHASES.has(progress.phase))throw Error('本地模型任务进行中，暂不能删除')
    update({phase:'deleting',model:id,error:''})
    try{
      await request('/api/delete',{method:'DELETE',body:{model:model.ollama}})
      checked.delete(id);verificationByModel.delete(id);approvals.delete(id);saveApprovals();update({phase:'idle',percent:0,model:'',error:''})
      return {ok:true,deleted:true}
    }catch(error){update({phase:'error',error:brief(error)});throw error}
  }
  async function reviewStudyImages(id,content,images,{signal,current,onDispatch,plainText=false}){
    const model=getLocalVisionModel(id)
    if(!model||!current()||!(await list()).models.some(x=>x.id===id&&x.verified)||!current())return null
    const digest=currentDigests.get(id)
    if(!digest)return null
    onDispatch()
    const response=await request('/api/chat',{method:'POST',body:{
      model:model.ollama,stream:false,think:false,...(plainText?{}:{format:'json'}),options:{temperature:0,num_predict:4096},
      messages:[{role:'user',content,images}]
    },signal:signal?AbortSignal.any([signal,AbortSignal.timeout(180000)]):AbortSignal.timeout(180000)})
    const data=await response.json()
    if(!current()||data.done!==true||data.done_reason==='length'||data.error||
      !(await list()).models.some(x=>x.id===id&&x.verified)||currentDigests.get(id)!==digest||!current())return null
    return data.message?.content
  }
  return {list,start,cancel,remove,review,inspectThinking,reviewStudyImages,
    reviewEvidence:id=>{const r=verificationByModel.get(id);return r?.status==='awaiting_review'?{
      reviewId:r.reviewId,answer:String(r.answer||''),model:id}:null},
    verifyId:async (id,{thinkingMode='off'}={})=>{
    const model=getLocalVisionModel(id)
    if(!model)throw Error('不支持的本地视觉模型')
    if(task||PHASES.has(progress.phase))throw Error('已有本地视觉模型任务正在执行')
    const state=await list()
    if(!state.running||!state.models.find(x=>x.id===id)?.installed)
      throw Error('当前模型尚未下载或 Ollama 未运行，不能执行图片自检')
    try{return await verify(model,{thinkingMode})}
    catch(error){update({phase:'error',model:id,error:brief(error)});throw error}
  },progress:()=>({...progress})}
}
