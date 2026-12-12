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
  let closed=false,inFlight=null,nativeActive=false,last=null,blockedMeter=null,view={phase:'waiting',tokens:null,lastAttemptAt:null}
  const cooldownMs=5*60_000
  const policy=()=>{const p=getPolicy()||{};return {id:idOf(p.id),allowed:p.allowed===true,enabled:p.enabled!==false,memorySettlementRequired:p.memorySettlementRequired===true,memoryBusy:p.memoryBusy===true,historyRequired:p.historyRequired===true,scope:p.scope,threshold:mainSessionCompactThreshold(p.threshold)}}
  const phase=(p)=>!p.enabled||p.threshold===0?'host-default':!p.allowed?'paused':!p.id?'unbound':p.memorySettlementRequired?'memory-unsettled':p.memoryBusy?'memory-busy':null
  const status=()=>{const p=policy();const a=getAgent();const current=view.id===p.id&&view.scope===p.scope&&(!view.agent||view.agent===a&&view.session===a?.session)?view:{phase:'waiting',tokens:null,lastAttemptAt:null};const blocked=phase(p);if(blocked==='memory-unsettled'){const a=getAgent();const m=blockedMeter?.agent===a&&blockedMeter?.session===a?.session&&blockedMeter?.id===p.id&&blockedMeter?.scope===p.scope&&blockedMeter?.seq===a?.session?.seq&&blockedMeter?.threshold===p.threshold?blockedMeter:null;return {enabled:p.enabled,threshold:p.threshold,phase:blocked,tokens:m?.tokens??null,lastAttemptAt:current.lastAttemptAt,meterAvailable:m?.meterAvailable??null,compactionAvailable:m?.compactionAvailable??null}}return {enabled:p.enabled,threshold:p.threshold,phase:blocked||current.phase,tokens:current.tokens,lastAttemptAt:current.lastAttemptAt,meterAvailable:blocked?null:current.meterAvailable??null,compactionAvailable:blocked?null:current.compactionAvailable??null}}
  const sameScope=(p,agent,session)=>{const q=policy();return !closed&&q.id===p.id&&q.scope===p.scope&&getAgent()===agent&&agent.session===session}
  const same=(p,agent,session)=>{const q=policy();return !closed&&!phase(q)&&q.id===p.id&&q.scope===p.scope&&q.historyRequired===p.historyRequired&&q.threshold===p.threshold&&getAgent()===agent&&agent.session===session&&agentId(agent)===p.id&&agent.status==='idle'}
  const set=(p,patch)=>{const a=getAgent();view={...(view.id===p.id&&view.scope===p.scope&&view.agent===a&&view.session===a?.session?view:{phase:'waiting',tokens:null,lastAttemptAt:null}),id:p.id,scope:p.scope,agent:a,session:a?.session,...patch}}
  // Memory protection blocks native writes, not a read-only host measurement.
  // Keep the sample separate from the native attempt/cooldown ledger.
  async function measureWhileUnsettled(p){
    const agent=getAgent(),session=agent?.session,seq=session?.seq
    if(!agent||agentId(agent)!==p.id||agent.status!=='idle'||!Number.isSafeInteger(seq)||seq<0)return
    const services=getServices(agent),meter=services?.tokenMeter
    const meterAvailable=typeof meter?.measure==='function',compactionAvailable=typeof services?.compaction?.compactNow==='function'
    if(blockedMeter?.agent===agent&&blockedMeter.session===session&&blockedMeter.id===p.id&&blockedMeter.scope===p.scope&&blockedMeter.seq===seq&&blockedMeter.threshold===p.threshold&&blockedMeter.meterAvailable===meterAvailable&&blockedMeter.compactionAvailable===compactionAvailable)return
    const sample={agent,session,id:p.id,scope:p.scope,seq,threshold:p.threshold,tokens:null,meterAvailable,compactionAvailable}
    const controller=new AbortController();inFlight=controller
    try{
      if(meterAvailable){const measurement=await meter.measure(session);if(Number.isFinite(measurement?.totalTokens)&&measurement.totalTokens>=0)sample.tokens=measurement.totalTokens}
    }catch{/* No native attempt; retain only the fact that metering returned no usable value. */}
    finally{
      try{
        const q=policy()
        if(!closed&&phase(q)==='memory-unsettled'&&q.id===p.id&&q.scope===p.scope&&q.historyRequired===p.historyRequired&&q.threshold===p.threshold&&getAgent()===agent&&agent.session===session&&agent.status==='idle'&&session.seq===seq)blockedMeter=sample
      }finally{if(inFlight===controller)inFlight=null}
    }
  }
  async function check(){
    if(closed||inFlight)return
    let p,agent,session,seq,controller,compactionAvailable,attemptTokens=null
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
      const sameRevision=last?.agent===agent&&last.session===session&&last.scope===p.scope&&last.seq===seq&&last.threshold===p.threshold
      if(sameRevision&&last.phase!=='memory-unsettled'&&last.meterAvailable===meterAvailable&&last.compactionAvailable===compactionAvailable){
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
      const stalled=last?.agent===agent&&last.session===session&&last.scope===p.scope&&last.threshold===p.threshold?last.stalled:null
      last={agent,session,seq,scope:p.scope,threshold:p.threshold,at:previousAt,meterAvailable,compactionAvailable,stalled}
      // Meter-only hosts can still report real tokens. Never synthesize a
      // compaction or consume a native attempt when that service is absent.
      if(!compactionAvailable){
        if(priorNative){last=priorNative;last.tokens=tokens}else Object.assign(last,{phase:'unavailable',tokens})
        set(p,{phase:'unavailable',tokens,lastAttemptAt:last.at});return
      }
      if(tokens<p.threshold){Object.assign(last,{phase:'below-threshold',tokens,stalled:null});set(p,{phase:last.phase,tokens});return}
      // Log-only seq growth is not evidence of new context pressure.
      if(stalled!=null&&tokens<=stalled){Object.assign(last,{phase:'no-progress',tokens});set(p,{phase:last.phase,tokens});return}
      if(p.historyRequired){
        let retained=false
        try{retained=await services.verifyHistory?.(session,controller.signal)===true}catch{}
        if(!same(p,agent,session)||session.seq!==seq)return
        if(!retained){Object.assign(last,{phase:'memory-unsettled',tokens,at:now()});set(p,{phase:last.phase,tokens});return}
      }
      attemptTokens=tokens;last.at=now();last.stalled=null;nativeActive=true;set(p,{phase:'compacting',tokens,lastAttemptAt:last.at})
      // Native admission arbitrates races with a newly submitted user turn.
      const result=await services.compaction.compactNow(agent,controller.signal)
      if(!sameScope(p,agent,session))return
      // Never claim a successful compression solely from a resolved promise.
      const afterSeq=session.seq
      if(Number.isSafeInteger(afterSeq)&&afterSeq>=seq)last.seq=afterSeq
      let after=null
      try{const measured=await services.tokenMeter.measure(session);if(Number.isFinite(measured?.totalTokens)&&measured.totalTokens>=0)after=measured.totalTokens}catch{}
      if(!sameScope(p,agent,session))return
      if(session.seq!==afterSeq)after=null
      Object.assign(last,{phase:result==null?'no-range':after!=null&&after<tokens?'settled':'no-progress',tokens:after,stalled:result==null||after==null||after>=tokens?Math.max(tokens,after??tokens):null});
      if(sameScope(p,agent,session))set(p,{phase:last.phase,tokens:after})
    }catch{
      if(p&&agent&&compactionAvailable===false&&sameScope(p,agent,session)){set(p,{phase:'unavailable',tokens:null});return}
      if(!closed&&p&&(!agent?policy().id===p.id&&policy().scope===p.scope:sameScope(p,agent,session))){if(agent&&Number.isSafeInteger(seq))last={agent,session,seq:session?.seq??seq,scope:p.scope,threshold:p.threshold,at:now(),phase:'failed',tokens:null,stalled:attemptTokens,meterAvailable:view.meterAvailable,compactionAvailable:view.compactionAvailable};set(p,{phase:'failed',lastAttemptAt:now()})}
    }finally{nativeActive=false;if(inFlight===controller)inFlight=null}
  }
  return {check,status,nativeActive:()=>nativeActive,activeCount:()=>inFlight?1:0,stop(){closed=true;inFlight?.abort()}}
}
