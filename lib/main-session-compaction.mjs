/** Optional host-native maintenance. No transcript writes, synthetic messages,
 * or replacement summarizer. The native engine owns admission and settlement. */
export const MAIN_SESSION_COMPACT_DEFAULT=100_000
export const MAIN_SESSION_COMPACT_PRESETS=Object.freeze([0,64_000,MAIN_SESSION_COMPACT_DEFAULT,160_000])
export const mainSessionCompactThreshold=value=>MAIN_SESSION_COMPACT_PRESETS.includes(value)?value:MAIN_SESSION_COMPACT_DEFAULT
const idOf=value=>typeof value==='string'?value.trim().replace(/^session-/,''):''
const agentId=agent=>idOf(agent?.id||agent?.sessionId||agent?.key||agent?.sessionKey||agent?.sid)
const readService=(ctx,name)=>{try{return ctx?.get?.(name)}catch{return undefined}}
export function resolveMainSessionCompactionServices(ctx,agent){
  const presets=readService(ctx,'agentPresets')
  // The preset realm is authoritative when this API exists. Do not borrow
  // another realm's compactor if the target has no native service.
  let compaction
  if(typeof presets?.serviceFor==='function'){
    try{compaction=presets.serviceFor(agent,'compaction')}catch{/* Missing preset compactor must not hide native metering. */}
  }else compaction=readService(agent?.ctx,'compaction')??readService(ctx,'compaction')
  const tokenMeter=readService(agent?.ctx,'tokenMeter')??readService(ctx,'tokenMeter')
  return {compaction:typeof compaction?.compactNow==='function'?compaction:null,tokenMeter:typeof tokenMeter?.measure==='function'?tokenMeter:null}
}
export function createMainSessionCompactor({getPolicy,getAgent,getServices,now=Date.now}={}){
  let closed=false,inFlight=null,last=null,blockedMeter=null,view={phase:'waiting',tokens:null,lastAttemptAt:null}
  const cooldownMs=5*60_000
  const policy=()=>{const p=getPolicy()||{};return {id:idOf(p.id),allowed:p.allowed===true,enabled:p.enabled!==false,memorySettlementRequired:p.memorySettlementRequired===true,threshold:mainSessionCompactThreshold(p.threshold)}}
  const phase=(p)=>!p.enabled||p.threshold===0?'host-default':!p.allowed?'paused':!p.id?'unbound':p.memorySettlementRequired?'memory-unsettled':null
  const status=()=>{const p=policy();const a=getAgent();const current=view.id===p.id&&(!view.agent||view.agent===a&&view.session===a?.session)?view:{phase:'waiting',tokens:null,lastAttemptAt:null};const blocked=phase(p);if(blocked==='memory-unsettled'){const a=getAgent();const m=blockedMeter?.agent===a&&blockedMeter?.session===a?.session&&blockedMeter?.id===p.id&&blockedMeter?.seq===a?.session?.seq&&blockedMeter?.threshold===p.threshold?blockedMeter:null;return {enabled:p.enabled,threshold:p.threshold,phase:blocked,tokens:m?.tokens??null,lastAttemptAt:current.lastAttemptAt,meterAvailable:m?.meterAvailable??null,compactionAvailable:m?.compactionAvailable??null}}return {enabled:p.enabled,threshold:p.threshold,phase:blocked||current.phase,tokens:current.tokens,lastAttemptAt:current.lastAttemptAt,meterAvailable:blocked?null:current.meterAvailable??null,compactionAvailable:blocked?null:current.compactionAvailable??null}}
  const same=(p,agent,session)=>{const q=policy();return !closed&&!phase(q)&&q.id===p.id&&q.threshold===p.threshold&&getAgent()===agent&&agent.session===session&&agentId(agent)===p.id&&agent.status==='idle'}
  const set=(p,patch)=>{const a=getAgent();view={...(view.id===p.id&&view.agent===a&&view.session===a?.session?view:{phase:'waiting',tokens:null,lastAttemptAt:null}),id:p.id,agent:a,session:a?.session,...patch}}
  // Memory protection blocks native writes, not a read-only host measurement.
  // Keep the sample separate from the native attempt/cooldown ledger.
  async function measureWhileUnsettled(p){
    const agent=getAgent(),session=agent?.session,seq=session?.seq
    if(!agent||agentId(agent)!==p.id||agent.status!=='idle'||!Number.isSafeInteger(seq)||seq<0)return
    const services=getServices(agent),meter=services?.tokenMeter
    const meterAvailable=typeof meter?.measure==='function',compactionAvailable=typeof services?.compaction?.compactNow==='function'
    if(blockedMeter?.agent===agent&&blockedMeter.session===session&&blockedMeter.id===p.id&&blockedMeter.seq===seq&&blockedMeter.threshold===p.threshold&&blockedMeter.meterAvailable===meterAvailable&&blockedMeter.compactionAvailable===compactionAvailable)return
    const sample={agent,session,id:p.id,seq,threshold:p.threshold,tokens:null,meterAvailable,compactionAvailable}
    const controller=new AbortController();inFlight=controller
    try{
      if(meterAvailable){const measurement=await meter.measure(session);if(Number.isFinite(measurement?.totalTokens)&&measurement.totalTokens>=0)sample.tokens=measurement.totalTokens}
    }catch{/* No native attempt; retain only the fact that metering returned no usable value. */}
    finally{
      try{
        const q=policy()
        if(!closed&&phase(q)==='memory-unsettled'&&q.id===p.id&&q.threshold===p.threshold&&getAgent()===agent&&agent.session===session&&agent.status==='idle'&&session.seq===seq)blockedMeter=sample
      }finally{if(inFlight===controller)inFlight=null}
    }
  }
  async function check(){
    if(closed||inFlight)return
    let p,agent,session,seq,controller,compactionAvailable
    try{
      p=policy();if(phase(p)==='memory-unsettled'){try{await measureWhileUnsettled(p)}catch{/* Diagnostic failure is not a native attempt. */}return}
      blockedMeter=null;if(phase(p))return
      agent=getAgent();if(!agent||agentId(agent)!==p.id){set(p,{phase:'offline',tokens:null,meterAvailable:null,compactionAvailable:null});return}
      if(agent.status!=='idle'){set(p,{phase:'busy'});return}
      const services=getServices(agent)
      session=agent.session;seq=session?.seq
      const meter=services?.tokenMeter,compactor=services?.compaction
      const meterAvailable=typeof meter?.measure==='function'
      compactionAvailable=typeof compactor?.compactNow==='function'
      set(p,{meterAvailable,compactionAvailable})
      if(!meterAvailable||!Number.isSafeInteger(seq)||seq<0){set(p,{phase:'unavailable',tokens:null});return}
      // Measure once per unchanged history and threshold. A compaction's own
      // bookkeeping may advance seq, so record the settled sequence too.
      const sameRevision=last?.agent===agent&&last.session===session&&last.seq===seq&&last.threshold===p.threshold
      if(sameRevision&&last.meterAvailable===meterAvailable&&last.compactionAvailable===compactionAvailable){
        if(last.phase)set(p,{phase:last.phase,tokens:last.tokens,lastAttemptAt:last.at});return
      }
      // A temporary loss of the compactor must not erase a settled attempt
      // for this revision or make its return trigger a duplicate compaction.
      const priorNative=sameRevision&&last.compactionAvailable?last:null
      if(!compactionAvailable&&priorNative&&Number.isFinite(priorNative.tokens)){
        set(p,{phase:'unavailable',tokens:priorNative.tokens,lastAttemptAt:priorNative.at});return
      }
      if(compactionAvailable&&last?.agent===agent&&last.at!=null&&now()-last.at<cooldownMs){set(p,{phase:'cooldown'});return}
      controller=new AbortController();inFlight=controller
      const measurement=await services.tokenMeter.measure(session)
      if(!same(p,agent,session)||session.seq!==seq)return
      const tokens=measurement?.totalTokens
      if(!Number.isFinite(tokens)||tokens<0){set(p,{phase:'unavailable',tokens:null});return}
      const previousAt=last?.agent===agent?last.at:null
      last={agent,session,seq,threshold:p.threshold,at:previousAt,meterAvailable,compactionAvailable}
      // Meter-only hosts can still report real tokens. Never synthesize a
      // compaction or consume a native attempt when that service is absent.
      if(!compactionAvailable){
        if(priorNative){last=priorNative;last.tokens=tokens}else Object.assign(last,{phase:'unavailable',tokens})
        set(p,{phase:'unavailable',tokens,lastAttemptAt:last.at});return
      }
      if(tokens<p.threshold){Object.assign(last,{phase:'below-threshold',tokens});set(p,{phase:last.phase,tokens});return}
      last.at=now();set(p,{phase:'compacting',tokens,lastAttemptAt:last.at})
      // Native admission arbitrates races with a newly submitted user turn.
      const result=await services.compaction.compactNow(agent,controller.signal)
      if(closed||getAgent()!==agent||agent.session!==session||policy().id!==p.id)return
      // Never claim a successful compression solely from a resolved promise.
      const afterSeq=session.seq
      if(Number.isSafeInteger(afterSeq)&&afterSeq>=seq)last.seq=afterSeq
      let after=null
      try{const measured=await services.tokenMeter.measure(session);if(Number.isFinite(measured?.totalTokens)&&measured.totalTokens>=0)after=measured.totalTokens}catch{}
      if(session.seq!==afterSeq||getAgent()!==agent||agent.session!==session)after=null
      Object.assign(last,{phase:result==null?'no-range':'settled',tokens:after});
      if(!closed&&policy().id===p.id&&getAgent()===agent&&agent.session===session)set(p,{phase:last.phase,tokens:after})
    }catch{
      if(!closed&&p&&compactionAvailable===false&&getAgent()===agent&&agent.session===session&&policy().id===p.id){set(p,{phase:'unavailable',tokens:null});return}
      if(!closed&&p&&policy().id===p.id&&(!agent||getAgent()===agent&&agent.session===session)){if(agent&&Number.isSafeInteger(seq))last={agent,session,seq:session?.seq??seq,threshold:p.threshold,at:now(),phase:'failed',tokens:null,meterAvailable:view.meterAvailable,compactionAvailable:view.compactionAvailable};set(p,{phase:'failed',lastAttemptAt:now()})}
    }finally{if(inFlight===controller)inFlight=null}
  }
  return {check,status,activeCount:()=>inFlight?1:0,stop(){closed=true;inFlight?.abort()}}
}
