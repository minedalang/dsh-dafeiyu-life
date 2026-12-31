/** Plugin-scope stop coordination; NOT proof of process-wide quiescence.
 * The normal entrypoint seals after registering its main shutdown work.
 * Partial startup, a failed stop or timeout retains the lease.
 * Participants are started synchronously before waiting, and all must return
 * a positive receipt. Unsealed activation or failed stops retain the original lock. */
// Participants may return a structured receipt so callers can distinguish a
// stop request from observed quiescence. Legacy boolean receipts remain valid.
export function isPositiveStopReceipt(value){
  if(value===true)return true
  if(!value||typeof value!=='object'||Array.isArray(value)||value.ok!==true)return false
  if(Object.hasOwn(value,'idle')&&value.idle!==true)return false
  if(Object.hasOwn(value,'running')&&value.running!==false)return false
  if(Object.hasOwn(value,'executing')&&value.executing!==false)return false
  if(Object.hasOwn(value,'released')&&value.released!==true)return false
  if(Object.hasOwn(value,'stopped')&&value.stopped!==true)return false
  if(Object.hasOwn(value,'active')&&value.active!==0)return false
  return ['idle','released','stopped'].some(key=>Object.hasOwn(value,key)&&value[key]===true)
}

export function createInstanceShutdown(release,{timeoutMs=15_000}={}){
  const participants=new Map()
  let complete=false,job=null,stopping=false
  const register=(name,stop)=>{
    if(stopping||complete||typeof stop!=='function'||participants.has(name))throw Error('instance shutdown registration closed or invalid')
    participants.set(name,stop)
  }
  const seal=()=>{
    if(stopping)throw Error('instance already stopping')
    complete=true
  }
  const stop=()=>{
    if(job)return job
    stopping=true
    // Store the promise before calling participants (reentrant disposal).
    let resolveJob
    job=new Promise(resolve=>{resolveJob=resolve})
    const work=[...participants].map(([name,fn])=>{
      try{return Promise.resolve(fn()).then(value=>({name,ok:isPositiveStopReceipt(value)})).catch(()=>({name,ok:false}))}
      catch{return Promise.resolve({name,ok:false})}
    })
    let timer
    const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeoutMs)})
    void Promise.race([Promise.all(work),deadline]).then(rows=>{
      clearTimeout(timer)
      if(!rows)return resolveJob({released:false,reason:'stop-timeout'})
      const failed=rows.filter(row=>!row.ok).map(row=>row.name)
      if(failed.length)return resolveJob({released:false,reason:'stop-unconfirmed',failed})
      if(!complete)return resolveJob({released:false,reason:'coverage-incomplete'})
      let released=false
      try{released=release()===true}catch{}
      resolveJob({released,reason:released?'released':'ownership-unconfirmed'})
    })
    return job
  }
  return {register,seal,stop,isStopping:()=>stopping}
}

/** Observe the real child close event, not a successful kill request. The
 * caller owns this child and decides when to request termination. */
export function trackChildClose(child){
  let closed=false
  const done=new Promise(resolve=>child.once('close',()=>{closed=true;resolve(true)}))
  return {child,done,isClosed:()=>closed}
}

/** Track admitted promises through their actual completion, including rejects.
 * This is a lifetime receipt, not a successful business/action receipt. */
export function createInstanceWork(){
  const active=new Map()
  let closed=false,drained=null
  const enter=(label='其他实例工作')=>{
    if(closed)return null
    let resolve
    const done=new Promise(r=>{resolve=r})
    active.set(done,label)
    return ()=>{if(active.delete(done))resolve(true)}
  }
  const run=async (fn,label)=>{
    const leave=enter(label)
    if(!leave)throw Error('大肥鱼正在安全停止')
    try{return await fn()}finally{leave()}
  }
  const closeAndWait=()=>{
    closed=true
    return drained??=(Promise.all([...active.keys()]).then(()=>true))
  }
  const pauseDetails=()=>{const groups=new Map();for(const label of active.values())if(label!=='状态查询')groups.set(label,(groups.get(label)||0)+1);return [...groups].map(([label,active])=>({label,active}))}
  return {enter,run,closeAndWait,isClosed:()=>closed,activeCount:()=>active.size,pauseDetails}
}

/** Track direct children without interrupting a previously authorized action's
 * verification step. Snapshot only: unreviewed callers can still spawn later.
 * This is intentionally NOT a complete quiescence receipt. */
export function createInstanceChildObserver(spawn){
  const active=new Set()
  const start=(...args)=>{
    const child=spawn(...args)
    const record=trackChildClose(child)
    active.add(record)
    void record.done.then(()=>active.delete(record))
    return child
  }
  const waitForCurrent=()=>Promise.all([...active].map(row=>row.done)).then(()=>true)
  return {start,waitForCurrent,activeCount:()=>active.size}
}

/** Own timer admissions and wait for their actual promises. Ordinary stop is
 * restartable; plugin disposal is terminal. No claim about explicit callers
 * or detached work inside the callback. */
export function createInstanceTimerWork(task,{intervalMs,initialMs,onError=()=>{}}){
  const work=createInstanceWork()
  let timer=null,initial=null,generation=0
  const start=()=>{
    if(timer!==null||work.isClosed())return
    const current=++generation
    const run=()=>{
      if(current!==generation||work.isClosed())return
      void work.run(async()=>{try{await task()}catch(error){try{onError(error)}catch{}}})
    }
    timer=setInterval(run,intervalMs);timer.unref?.()
    if(initialMs!==undefined){initial=setTimeout(()=>{if(current===generation)initial=null;run()},initialMs);initial.unref?.()}
  }
  const stop=()=>{generation++;if(timer!==null)clearInterval(timer);if(initial!==null)clearTimeout(initial);timer=initial=null}
  const closeAndWait=()=>{stop();return work.closeAndWait()}
  return {start,stop,closeAndWait,isRunning:()=>timer!==null}
}
