/** Sanitized, tool-grounded homepage result summary. No user-supplied text or
 * video identifiers enter the Life scheduler journal. An empty list, missing
 * data, and unavailable provider are distinct. */
const BV=/^BV[0-9A-Za-z]{10}$/
const READ_DIAGNOSTICS=new Set(['reservation-held','platform-rate-limit','account-auth','platform-timeout',
  'invalid-response','home-round-limit','platform-permission','not-found','invalid-argument',
  'platform-rejected-other','read-budget-cooldown','account-unavailable','network-timeout',
  'transport-or-adapter-error'])
export function summarizeHomeFeedResult(raw,{includeCandidateBvids=false}={}){
  let value=raw
  if(typeof value==='string'){try{value=JSON.parse(value)}catch{return {status:'unavailable',count:0}}}
  if(!value||typeof value!=='object'||Array.isArray(value)||value.ok!==true||!Array.isArray(value.videos))
    return {status:'unavailable',count:0}
  // Count only valid platform BV candidates, not a model's claimed `count`.
  const candidateBvids=[...new Set(value.videos.slice(0,12).map(v=>String(v?.bvid||'')).filter(id=>BV.test(id)))]
  const summary={status:candidateBvids.length?'candidates':'empty',count:candidateBvids.length}
  // Raw IDs stay in process memory only long enough for the account-scoped
  // Life event ledger to hash them. They are never returned to the planner.
  if(includeCandidateBvids===true)summary.candidateBvids=candidateBvids
  return summary
}

/** Host homepage entry: reuse the trusted read adapter and canonical Episode
 * journal. No process launch, fake picked row, or autonomous write here. */
export async function openLifeHomeEpisode({isCurrent,read,begin,readId}={}){
  if(!isCurrent())return {started:false,reason:'disabled'}
  const proof=await read()
  if(!isCurrent())return {started:false,reason:'disabled'}
  if(proof?.ok!==true||proof?.verified!==true||!Array.isArray(proof.videos)){
    const diagnosticCode=READ_DIAGNOSTICS.has(proof?.diagnosticCode)?proof.diagnosticCode:''
    return {started:false,reason:diagnosticCode==='home-round-limit'?'home-round-limit':'adapter-error',...(diagnosticCode?{diagnosticCode}:{})}
  }
  if(!proof.videos.length)return {started:true,homeStatus:'empty'}
  const receipt=begin(readId,proof)
  if(receipt?.ok!==true)return {started:false,reason:'adapter-error',diagnosticCode:'episode-admission-failed'}
  return {started:true,homeStatus:'candidates',lifeIntentionId:receipt.id,canonicalReceiptId:'home-read:'+readId}
}
