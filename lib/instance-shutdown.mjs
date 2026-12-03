/** Plugin-scope stop coordination; NOT proof of process-wide quiescence.
 * A reviewed entrypoint must explicitly seal complete coverage before a
 * successful stop can release its own lease. No timeout or PID is a receipt.
 * Participants are started synchronously before waiting, and all must return
 * a positive receipt. Missing/failed coverage retains the original lock. */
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
      try{return Promise.resolve(fn()).then(value=>({name,ok:value===true}),()=>({name,ok:false}))}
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
