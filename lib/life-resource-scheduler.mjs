/**
 * Life resource coordination. This is an in-process, account-fenced resource
 * admission layer, NOT an outbound authorization mechanism or a durable job
 * queue. DM and social transaction journals retain all retry/write ownership.
 * No messages, model prompts, identifiers or provider credentials are stored.
 */
const LANES=Object.freeze(['social','continuation','exploration','background'])
const DEFAULT_LIMITS=Object.freeze({model:1,biliRead:1,video:1,vision:1})
const WEIGHTS=Object.freeze({social:4,continuation:3,exploration:2,background:1})
const clamp=(n,lo,hi,fallback)=>Number.isFinite(n)?Math.max(lo,Math.min(hi,Math.trunc(n))):fallback
const validScope=s=>typeof s==='string'&&/^[a-f0-9]{16}$/.test(s)

// A rejected admission guarantees the work callback was never invoked.
// Consumers may safely roll back an unstarted model-call reservation, but
// must never do so for errors thrown by the actual model/provider.
export class LifeResourceAdmissionError extends Error {
  constructor(code){super(code);this.name='LifeResourceAdmissionError';this.code=code;this.workNotStarted=true}
}
export const isLifeResourceAdmissionError=error=>error instanceof LifeResourceAdmissionError&&error.workNotStarted===true


export function createLifeResourceScheduler({getAccountTag=()=>'',getAccountGeneration=()=>0,getOwnerMemoryScope=()=>'',now=Date.now,limits={},maxPending=64,maxSocialBurst=2}={}){
  const capacities=Object.fromEntries(Object.entries(DEFAULT_LIMITS).map(([key,value])=>[key,clamp(limits[key],1,4,value)]))
  const used=Object.fromEntries(Object.keys(capacities).map(key=>[key,0]))
  const pending=[],activeSocialModels=new Map()
  const history={completed:0,failed:0,deferred:0,accountRejected:0}
  let serial=0,socialBurst=0,closed=false,draining=false,activeLeases=0
  let idlePromise=null,resolveIdle=null
  const startLease=()=>{activeLeases++}
  const finishLease=()=>{activeLeases--;if(activeLeases===0&&resolveIdle){const resolve=resolveIdle;resolveIdle=null;resolve(true)}}
  const normalize=resources=>{
    if(!resources||typeof resources!=='object'||Array.isArray(resources))throw TypeError('Invalid Life resource request')
    const requested={}
    for(const [key,count] of Object.entries(resources)){
      if(!Object.hasOwn(capacities,key)||!Number.isSafeInteger(count)||count<0||count>capacities[key])
        throw TypeError('Invalid Life resource requirement')
      if(count>0)requested[key]=count
    }
    return requested
  }
  const fits=resources=>Object.entries(resources).every(([key,count])=>used[key]+count<=capacities[key])
  const choose=()=>{
    const available=pending.filter(row=>fits(row.resources))
    if(!available.length)return null
    const others=available.filter(row=>row.lane!=='social')
    // Two urgent social admissions must eventually let a queued non-social
    // request proceed. Never pre-empt an already-running model/DSH process.
    const pool=socialBurst>=maxSocialBurst&&others.length?others:available
    const t=now()
    return pool.sort((a,b)=>{
      const score=row=>WEIGHTS[row.lane]+Math.min(12,Math.floor(Math.max(0,t-row.createdAt)/15_000))
      return score(b)-score(a)||a.createdAt-b.createdAt||a.seq-b.seq
    })[0]
  }
  const ownerMemoryScope=()=>{const scope=getOwnerMemoryScope();return typeof scope==='string'&&/^owner-memory:[0-9]+:[0-9]+$/.test(scope)?scope:''}
  // The persistent Life tag survives a return to the same account. A queued
  // request must additionally belong to the current runtime account generation.
  const scopeFor=ownerMemory=>{try{
    if(ownerMemory)return ownerMemoryScope()
    const scope=getAccountTag(),generation=getAccountGeneration()
    return validScope(scope)&&Number.isSafeInteger(generation)&&generation>=0?scope+':'+generation:''
  }catch{return ''}}
  const assertAdmitted=(scope,ownerMemory=false)=>{
    if(closed)throw new LifeResourceAdmissionError('life-resource-closed')
    if(!scope||scopeFor(ownerMemory)!==scope){history.accountRejected++;throw new LifeResourceAdmissionError('life-resource-account-changed')}
  }
  const drain=()=>{
    if(draining)return
    draining=true
    try{
      while(!closed){
        const row=choose();if(!row)break
        pending.splice(pending.indexOf(row),1);clearTimeout(row.timer)
        if(scopeFor(row.ownerMemory)!==row.scope){
          history.accountRejected++;row.reject(new LifeResourceAdmissionError('life-resource-account-changed'));continue
        }
        for(const [key,count] of Object.entries(row.resources))used[key]+=count
        socialBurst=row.lane==='social'?socialBurst+1:0
        const socialModel=row.lane==='social'&&Boolean(row.resources.model)
        if(socialModel)activeSocialModels.set(row.scope,(activeSocialModels.get(row.scope)||0)+1)
        startLease()
        let released=false,capacityReleased=false
        const releaseCapacity=()=>{
          if(capacityReleased)return
          capacityReleased=true
          if(socialModel){const count=(activeSocialModels.get(row.scope)||1)-1;if(count)activeSocialModels.set(row.scope,count);else activeSocialModels.delete(row.scope)}
          for(const [key,count] of Object.entries(row.resources))used[key]-=count
          drain()
        }
        const release=()=>{
          if(released)return
          released=true
          releaseCapacity();finishLease()
        }
        // Only the actual visual stage may give back its slot before the
        // observation's remaining speech/memory work. Shutdown still waits
        // for the whole admitted task, including its settlement.
        if(Object.keys(row.resources).length===1&&row.resources.vision)release.releaseVisionCapacity=releaseCapacity
        row.resolve(release)
      }
    }finally{draining=false}
  }
  const enqueue=({lane='exploration',resources={model:1},waitMs=25_000}={},ownerMemory=false)=>{
    if(!LANES.includes(lane))throw TypeError('Invalid Life queue lane')
    const request=normalize(resources),scope=scopeFor(ownerMemory)
    if(!scope)return Promise.reject(new LifeResourceAdmissionError('life-resource-account-not-ready'))
    if(closed)return Promise.reject(new LifeResourceAdmissionError('life-resource-closed'))
    if(pending.length>=maxPending)return Promise.reject(new LifeResourceAdmissionError('life-resource-queue-full'))
    return new Promise((resolve,reject)=>{
      const row={seq:serial++,lane,scope,ownerMemory,resources:request,createdAt:now(),resolve,reject,timer:null}
      pending.push(row)
      row.timer=setTimeout(()=>{
        const idx=pending.indexOf(row)
        if(idx<0)return
        pending.splice(idx,1);history.deferred++
        reject(new LifeResourceAdmissionError('life-resource-wait-timeout'))
        drain()
      },clamp(waitMs,100,120_000,25_000))
      drain()
    })
  }
  const acquire=options=>enqueue(options)
  // Non-waiting reservation for a long-running video child: never queue a
  // second video process behind another child's unbounded lifecycle. A Life
  // choice may be safely deferred by its existing canonical event ledger.
  const tryAcquire=({lane='exploration',resources={video:1}}={})=>{
    if(!LANES.includes(lane))throw TypeError('Invalid Life queue lane')
    const request=normalize(resources),scope=scopeFor(false)
    if(closed||!scope||!fits(request)||pending.some(row=>row.lane==='social'&&lane!=='social'))return null
    for(const [key,count] of Object.entries(request))used[key]+=count
    startLease()
    let released=false
    return ()=>{
      if(released)return
      released=true
      for(const [key,count] of Object.entries(request))used[key]-=count
      finishLease();drain()
    }
  }
  const run=async({lane='exploration',resources={model:1},waitMs=25_000}={},task)=>{
    if(typeof task!=='function')throw TypeError('Life resource work missing')
    const scope=scopeFor(false),release=await acquire({lane,resources,waitMs})
    try{assertAdmitted(scope);const result=await (release.releaseVisionCapacity?task(release.releaseVisionCapacity):task());history.completed++;return result}
    catch(error){history.failed++;throw error}
    finally{release()}
  }
  // Separate host-only admission for tool-less owner memory. It shares the
  // same weighted queue and model slot; it cannot request platform resources.
  const runOwnerMemory=async(task,{waitMs=25_000}={})=>{
    if(typeof task!=='function')throw TypeError('Owner memory work missing')
    const scope=scopeFor(true),release=await enqueue({lane:'background',resources:{model:1},waitMs},true)
    try{assertAdmitted(scope,true);const result=await task();history.completed++;return result}
    catch(error){history.failed++;throw error}
    finally{release()}
  }
  // Cooperative boundary hint only: never revoke an admitted action, reserve
  // a new slot, or create a second queue. Ignore stale-account social work.
  // At the existing burst bound let continuation queue normally for fairness.
  const shouldYieldContinuation=()=>{
    const scope=scopeFor(false)
    return Boolean(!closed&&scope&&socialBurst<maxSocialBurst&&
      (activeSocialModels.get(scope)>0||pending.some(row=>row.scope===scope&&row.lane==='social'&&row.resources.model)))
  }
  const status=()=>({ok:!closed,capacity:{...capacities},active:{...used},
    pending:Object.fromEntries(LANES.map(lane=>[lane,pending.filter(row=>row.lane===lane).length])),
    oldestWaitMs:pending.length?Math.max(0,now()-Math.min(...pending.map(row=>row.createdAt))):0,
    completed:history.completed,failed:history.failed,deferred:history.deferred,
    accountRejected:history.accountRejected,scopeReady:Boolean(scopeFor(false))})
  const close=()=>{
    closed=true
    for(const row of pending.splice(0)){clearTimeout(row.timer);row.reject(new LifeResourceAdmissionError('life-resource-closed'))}
  }
  const closeAndWait=()=>{
    close()
    if(activeLeases===0)return Promise.resolve(true)
    if(!idlePromise)idlePromise=new Promise(resolve=>{resolveIdle=resolve})
    return idlePromise
  }
  return {acquire,tryAcquire,run,runOwnerMemory,shouldYieldContinuation,status,close,closeAndWait}
}
