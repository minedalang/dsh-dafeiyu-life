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
    try{compaction=presets.serviceFor(agent,'compaction')}catch{return null}
  }else compaction=readService(agent?.ctx,'compaction')??readService(ctx,'compaction')
  const tokenMeter=readService(agent?.ctx,'tokenMeter')??readService(ctx,'tokenMeter')
  return typeof compaction?.compactNow==='function'&&typeof tokenMeter?.measure==='function'?{compaction,tokenMeter}:null
}
export function createMainSessionCompactor({getPolicy,getAgent,getServices,now=Date.now}={}){
  let closed=false,inFlight=null,last=null,view={phase:'waiting',tokens:null,lastAttemptAt:null}
  const cooldownMs=5*60_000
  const policy=()=>{const p=getPolicy()||{};return {id:idOf(p.id),allowed:p.allowed===true,enabled:p.enabled!==false,threshold:mainSessionCompactThreshold(p.threshold)}}
  const phase=(p)=>!p.enabled||p.threshold===0?'host-default':!p.allowed?'paused':!p.id?'unbound':null
  const status=()=>{const p=policy();const current=view.id===p.id?view:{phase:'waiting',tokens:null,lastAttemptAt:null};return {enabled:p.enabled,threshold:p.threshold,phase:phase(p)||current.phase,tokens:current.tokens,lastAttemptAt:current.lastAttemptAt}}
  const same=(p,agent)=>{const q=policy();return !closed&&!phase(q)&&q.id===p.id&&q.threshold===p.threshold&&getAgent()===agent&&agentId(agent)===p.id&&agent.status==='idle'}
  const set=(p,patch)=>{view={...(view.id===p.id?view:{tokens:null,lastAttemptAt:null}),id:p.id,...patch}}
  async function check(){
    if(closed||inFlight)return
    let p,agent,seq,controller
    try{
      p=policy();if(phase(p))return
      agent=getAgent();if(!agent||agentId(agent)!==p.id){set(p,{phase:'offline',tokens:null});return}
      if(agent.status!=='idle'){set(p,{phase:'busy'});return}
      const services=getServices(agent)
      seq=agent.session?.seq
      if(!services||!Number.isSafeInteger(seq)||seq<0){set(p,{phase:'unavailable',tokens:null});return}
      // Measure once per unchanged history and threshold. A compaction's own
      // bookkeeping may advance seq, so record the settled sequence too.
      if(last?.agent===agent&&last.seq===seq&&last.threshold===p.threshold){
        if(last.phase)set(p,{phase:last.phase,tokens:last.tokens,lastAttemptAt:last.at});return
      }
      if(last?.agent===agent&&last.at!=null&&now()-last.at<cooldownMs){set(p,{phase:'cooldown'});return}
      controller=new AbortController();inFlight=controller
      const measurement=await services.tokenMeter.measure(agent.session)
      if(!same(p,agent)||agent.session.seq!==seq)return
      const tokens=measurement?.totalTokens
      if(!Number.isFinite(tokens)||tokens<0){set(p,{phase:'unavailable',tokens:null});return}
      const previousAt=last?.agent===agent?last.at:null
      last={agent,seq,threshold:p.threshold,at:previousAt}
      if(tokens<p.threshold){Object.assign(last,{phase:'below-threshold',tokens});set(p,{phase:last.phase,tokens});return}
      last.at=now();set(p,{phase:'compacting',tokens,lastAttemptAt:last.at})
      // Native admission arbitrates races with a newly submitted user turn.
      const result=await services.compaction.compactNow(agent,controller.signal)
      if(closed)return
      // Never claim a successful compression solely from a resolved promise.
      const afterSeq=agent.session?.seq
      if(Number.isSafeInteger(afterSeq)&&afterSeq>=seq)last.seq=afterSeq
      let after=null
      try{const measured=await services.tokenMeter.measure(agent.session);if(Number.isFinite(measured?.totalTokens)&&measured.totalTokens>=0)after=measured.totalTokens}catch{}
      Object.assign(last,{phase:result==null?'no-range':'settled',tokens:after});
      if(!closed&&policy().id===p.id&&getAgent()===agent)set(p,{phase:last.phase,tokens:after})
    }catch{
      if(!closed&&p){if(agent&&Number.isSafeInteger(seq))last={agent,seq:agent.session?.seq??seq,threshold:p.threshold,at:now(),phase:'failed',tokens:null};set(p,{phase:'failed',lastAttemptAt:now()})}
    }finally{if(inFlight===controller)inFlight=null}
  }
  return {check,status,stop(){closed=true;inFlight?.abort()}}
}
