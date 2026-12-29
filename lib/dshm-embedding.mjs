// Host-owned llama.cpp binding only. No plugin venv, PATH, user preference,
// URL or request argument can supply the interpreter or native libraries.
import {spawnSync,spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {dirname,join,isAbsolute,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {trackChildClose} from './instance-shutdown.mjs'
import {stopLlamaChild} from './llama-vision-experiment.mjs'

const worker=fileURLToPath(new URL('./dshm_embedding.py',import.meta.url))
const args=(site,path)=>['-I','-B','-S',worker,site,path]
function options(python,env){
  // Do not forward credentials, plugin paths or llama.cpp library overrides.
  const keys=['HOME','PATH','LD_LIBRARY_PATH','TMPDIR','LANG','DSHM_SANDBOX_HOME','DSHM_RUNTIME_ROOT']
  return {cwd:dirname(python),shell:false,windowsHide:true,env:{
    ...Object.fromEntries(keys.filter(k=>env[k]).map(k=>[k,env[k]])),OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'2'}}
}
export function probeDshmEmbedding({env=process.env,cwd=process.cwd(),run=spawnSync,exists=existsSync}={}){
  const root=env.DSHM_SANDBOX_HOME
  if(!root||!isAbsolute(root)||resolve(root)==='/')return null
  const site=join(root,'py-site')
  if(!exists(join(site,'llama_cpp','__init__.py')))return null
  const deadline=Date.now()+10000
  for(const rel of ['bin/python3','bin/python3.12','python/bin/python3.12','toolchain/python/bin/python3.12','toolchains/python/bin/python3.12']){
    const python=join(root,rel),timeout=deadline-Date.now()
    if(timeout<=0)break
    if(dirname(python)===resolve(cwd)||!exists(python))continue
    try{
      const r=run(python,args(site,'--probe'),{...options(python,env),encoding:'utf8',timeout,maxBuffer:65536,killSignal:'SIGKILL'})
      if(!r.error&&r.status===0&&r.stdout?.trim()==='DSHM_EMBEDDING_V1')return {python,site}
    }catch{}
  }
  return null
}

export function checkedVector(vector,dimension){
  if(!Array.isArray(vector)||vector.length!==dimension||vector.some(x=>!Number.isFinite(x)))
    throw Error('Embedding 向量维度或数值无效')
  const out=Float32Array.from(vector)
  if(!out.every(Number.isFinite)||!out.some(x=>x!==0))throw Error('Embedding 向量无效')
  return out
}

// One in-flight text, one bounded reply. On any framing or child failure,
// discard the whole pending batch. Never replay potentially sensitive input.
function openWorker({host,modelPath,dimension,spawnImpl,onFailure,onIdleExit}){
  const child=spawnImpl(host.python,args(host.site,modelPath),{...options(host.python,process.env),stdio:['pipe','pipe','ignore']})
  const receipt=trackChildClose(child)
  let current=null,id=0,closing=false,stopping=null
  const fail=(message='鸿蒙语义推理进程中断')=>{
    if(closing)return
    closing=true
    current?.finish(Error(message))
    onFailure(message)
    try{child.kill('SIGKILL')}catch{}
  }
  child.on('error',()=>fail())
  // A host may reclaim an idle model under memory pressure. Only a
  // confirmed close with no outstanding text is eligible for a fresh start.
  child.once('exit',()=>{if(current)fail()})
  child.once('close',()=>{
    if(closing)return
    if(current)return fail()
    closing=true
    onIdleExit()
  })
  child.stdin.on('error',()=>fail())
  child.stdout.on('error',()=>fail())
  child.stdout.on('data',chunk=>{
    if(closing)return
    const request=current
    if(!request||request.bytes+chunk.length>65536)return fail('鸿蒙语义回执长度或顺序无效')
    request.bytes+=chunk.length
    request.chunks.push(chunk)
    if(!chunk.includes(10))return
    try{
      const line=Buffer.concat(request.chunks)
      if(line.indexOf(10)!==line.length-1)throw Error()
      const reply=JSON.parse(line.toString('utf8'))
      if(reply.id!==request.id)throw Error()
      request.finish(null,checkedVector(reply.embedding,dimension))
    }catch{fail('鸿蒙语义向量回执无效')}
  })
  function request(text,signal){
    signal.throwIfAborted()
    if(closing||current)throw Error('鸿蒙语义进程不可用')
    return new Promise((resolve,reject)=>{
      const abort=()=>fail('鸿蒙语义推理已取消')
      const timer=setTimeout(()=>fail('鸿蒙语义推理超时'),120000)
      current={id:++id,bytes:0,chunks:[],finish(error,value){
        clearTimeout(timer);signal.removeEventListener('abort',abort);current=null
        if(error)reject(error);else resolve(value)
      }}
      signal.addEventListener('abort',abort,{once:true})
      try{child.stdin.write(JSON.stringify({id,text})+'\n',e=>{if(e)fail()})}catch{fail()}
    })
  }
  function close(timeoutMs){
    if(stopping)return stopping
    closing=true
    current?.finish(Error('鸿蒙语义推理已停止'))
    stopping=stopLlamaChild(receipt,{timeoutMs,spawnFailed:!child.pid}).then(ok=>{
      if(!ok)throw Error('鸿蒙语义进程未确认退出，停止维护')
    }).finally(()=>{stopping=null})
    return stopping
  }
  return {request,close,running:()=>!receipt.isClosed()&&child.exitCode===null&&child.signalCode===null}
}

// The session stays eligible while parked, but the model is not resident.
// A new process must pass the asset guard and self-test before user input.
export function createDshmEmbeddingSession({host,modelPath,dimension,verify,assertCurrent,onFailure,spawnImpl=spawn,idleMs=60000}){
  const lifetime=new AbortController()
  let active=null,drain=Promise.resolve(),idle,parking=null,pending=0,verified=false
  function invalidate(message){
    if(lifetime.signal.aborted)return
    verified=false;clearTimeout(idle);lifetime.abort();onFailure(message)
  }
  async function release(timeoutMs){
    const old=active
    if(!old)return
    await old.close(timeoutMs)
    if(active===old)active=null
  }
  function park(){
    parking=release().catch(()=>invalidate('鸿蒙语义进程空闲释放未确认')).finally(()=>{parking=null})
  }
  function submit(input,external){
    const signal=external?AbortSignal.any([external,lifetime.signal]):lifetime.signal
    clearTimeout(idle);pending++
    let entered=false
    const run=async()=>{
      if(parking)await parking
      // Cancellation in the queue has sent no bytes and must not retire
      // the worker shared with later requests.
      signal.throwIfAborted()
      entered=true
      const check=()=>{signal.throwIfAborted();assertCurrent()}
      check()
      if(!active){
        await verify(signal);check()
        const worker=active=openWorker({host,modelPath,dimension,spawnImpl,onFailure:invalidate,
          onIdleExit(){
            if(active!==worker)return
            if(pending||!verified)return invalidate('鸿蒙语义推理进程中断')
            clearTimeout(idle);active=null
          }})
        const a=await active.request('DSH 本地语义记忆运行时自检',signal)
        check()
        const b=await active.request('晴天的海面与帆船',signal)
        check()
        if(a.every((v,i)=>v===b[i]))throw Error('鸿蒙语义模型返回恒定向量')
        verified=true
      }
      const rows=[]
      for(const text of input){
        check();rows.push(await active.request(text,signal));check()
      }
      return rows
    }
    const task=drain.then(run).catch(async error=>{
      if(entered&&!lifetime.signal.aborted){
        invalidate('鸿蒙语义模型或自检未通过')
        await release()
      }
      throw error
    }).finally(()=>{
      if(--pending===0&&verified&&!lifetime.signal.aborted){idle=setTimeout(park,idleMs);idle.unref?.()}
    })
    drain=task.catch(()=>{})
    return task
  }
  function stop(){
    verified=false;clearTimeout(idle);lifetime.abort()
  }
  async function stopAndWait(timeoutMs){
    stop();await drain;await parking;await release(timeoutMs)
  }
  return {submit,stop,stopAndWait,ready:()=>verified,running:()=>active?.running()===true,
    standby:()=>verified&&!active&&!pending}
}
