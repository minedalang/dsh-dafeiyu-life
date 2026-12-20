import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,rmSync,mkdirSync,lstatSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const stable=value=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b,'en'))):v)
const hash=value=>createHash('sha256').update(stable(value)).digest('hex')
const normalize=route=>({provider:String(route?.provider||''),model:String(route?.model||''),reasoningEffort:String(route?.reasoningEffort||'')})
// Only the host's known source configuration is fingerprinted, never the old
// headless target. A receipt proves a past successful request, not current
// credential/network health. Opaque adapter settings are checked on real calls.
export function hostSourceFingerprint(home,route){
  const YAML=require('yaml')
  const files=[join(home,'cordis.patch.yml'),...['desktop','web'].map(p=>join(home,'profiles',p,'cordis.patch.yml'))]
  const sources=files.map(file=>{
    if(!existsSync(file))return null
    const stat=lstatSync(file)
    if(!stat.isFile()||stat.size>1024*1024)throw Error('DSH 模型来源配置不可核验')
    // DSH uses !!js scalars in Cordis patches. For fingerprinting they are
    // opaque strings, exactly as the old unknown-tag fallback read them.
    // Recognize only this scalar tag; never evaluate JavaScript or silence other warnings.
    const rows=YAML.parse(readFileSync(file,'utf8')||'[]',{uniqueKeys:true,strict:true,
      customTags:[{tag:'tag:yaml.org,2002:js',resolve:str=>str}]})
    if(!Array.isArray(rows))throw Error('DSH 模型来源配置格式异常')
    // Exclude plugin settings: saving the just-verified route must not invalidate
    // the receipt. Include the actual source adapter and selected provider only.
    return rows.filter(row=>row?.id==='llm-pi-ai'||row?.id===route.provider).map(row=>{
      if(row.id!=='llm-pi-ai')return row
      const {providers,...rest}=row.config||{}
      return {...row,config:{...rest,provider:providers?.[route.provider]??null}}
    })
  })
  return hash(['host-source-v1',normalize(route),sources])
}
// The same source-identity semantics used by successful connection proofs also
// apply to a live vision request and its manual image review. A Context may
// return a fresh wrapper each time; opaque sources retain the existing strict
// current-object boundary. This identity is local to the plugin instance.
export function createHostSourceIdentity({getHost,fingerprint}){
  let opaqueHost=null,opaqueGeneration=0
  return (route,host=getHost())=>{
    if(!host)return null
    let source=''
    try{source=fingerprint(normalize(route))||''}catch{}
    if(source)return 'source:'+source
    if(opaqueHost!==host){opaqueHost=host;opaqueGeneration++}
    return 'service:'+opaqueGeneration
  }
}
export function createHostModelVerification({stateDir,getHost,fingerprint,probeTimeoutMs=45_000}){
  const file=join(stateDir,'host-model-verified-v1.json')
  const state=()=>{
    try{const s=lstatSync(file);if(!s.isFile())return [];const x=JSON.parse(readFileSync(file,'utf8'));return x.version===1&&Array.isArray(x.verified)?x.verified:[]}catch{return []}
  }
  // If a host has opaque/unreadable source configuration, a successful real
  // call can still establish a current-service proof; do not claim it survives
  // a restart or a subsequently readable configuration.
  const processProofs=new Map()
  // Explicit edits invalidate the selected model's prior proofs, including an
  // in-flight probe for the previous wire mapping. Reuse the original proof file.
  const pairKey=route=>stable([route.provider,route.model])
  const pairRevisions=new Map(),blockedPairs=new Set()
  // A timed-out probe may still be running in a third-party host adapter.
  // Keep only that pair busy until actual settlement, not the entire UI.
  const pendingPairs=new Set()
  const persist=verified=>{
    const tmp=file+'.'+randomUUID()+'.tmp'
    try{mkdirSync(stateDir,{recursive:true});writeFileSync(tmp,JSON.stringify({version:1,verified},null,2),{flag:'wx',mode:0o600});renameSync(tmp,file)}catch(e){try{rmSync(tmp,{force:true})}catch{};throw e}
  }
  const invalidatePair=route=>{
    const pair=pairKey(normalize(route))
    pairRevisions.set(pair,(pairRevisions.get(pair)||0)+1)
    for(const [k,r] of processProofs)if(pairKey(r)===pair)processProofs.delete(k)
    const rows=state(),next=rows.filter(r=>pairKey(r)!==pair)
    if(rows.length===next.length)return
    blockedPairs.add(pair)
    try{persist(next);blockedPairs.delete(pair)}catch{throw Error('宿主声明已修改，但旧连接验证记录清除失败，请检查数据目录后重新验证。')}
  }
  const currentFingerprint=(route,host=getHost())=>{try{return host?fingerprint(route):''}catch{return ''}}
  const valid=receipt=>{
    const route=normalize(receipt)
    return !!route.provider&&!!route.model&&!blockedPairs.has(pairKey(route))&&!!receipt?.fingerprint&&currentFingerprint(route)===receipt.fingerprint
  }
  const key=route=>stable(normalize(route))
  const validProcess=r=>!!getHost()&&r.host===getHost()&&!currentFingerprint(r)
  const list=()=>[...state().filter(valid).map(r=>({...r,proofScope:'source-config'})),...[...processProofs.values()].filter(validProcess).map(r=>({...r,proofScope:'current-service'}))].map(({provider,model,reasoningEffort,checkedAt,proofScope})=>({provider,model,reasoningEffort,checkedAt,proofScope}))
  const has=route=>state().some(r=>key(r)===key(route)&&valid(r))||([...processProofs.values()].some(r=>key(r)===key(route)&&validProcess(r)))
  // Read-only status: other-depth proof is informative, never authorization.
  const describe=route=>{
    route=normalize(route)
    if(!getHost())return 'unavailable'
    if(!route.provider||!route.model)return 'unconfigured'
    const rows=list()
    if(rows.some(r=>key(r)===key(route)))return 'verified'
    return rows.some(r=>pairKey(r)===pairKey(route))?'other-effort':'unverified'
  }
  const assertReady=route=>{if(!has(route))throw Error('宿主模型「'+route.provider+' / '+route.model+'」当前思考深度尚未通过真实文字连接验证，请先测试对应路线。');return true}
  async function verify(route,probe){
    route=normalize(route)
    const host=getHost(),before=currentFingerprint(route,host),pair=pairKey(route),revision=pairRevisions.get(pair)||0
    if(!host||!route.provider||!route.model)throw Error('宿主模型服务或路线不可核验')
    if(pendingPairs.has(pair))throw Object.assign(Error('上一连接测试仍在结束'),{modelTestCode:'host-probe-pending'})
    const controller=new AbortController()
    let phase='catalog',timer
    const reportPhase=value=>{if(value==='stream')phase=value}
    pendingPairs.add(pair)
    const work=(async()=>probe(host,route,controller.signal,reportPhase))()
    // Neither the deadline nor a late completion can create a proof. The
    // underlying work remains admitted to the existing lifetime tracker.
    const settled=work.then(value=>{pendingPairs.delete(pair);return value},error=>{pendingPairs.delete(pair);throw error})
    try{
      await Promise.race([settled,new Promise((_,reject)=>{
        timer=setTimeout(()=>{
          const error=Object.assign(Error('宿主文字验证超时'),{modelTestCode:phase==='catalog'?'host-probe-catalog-timeout':'host-probe-stream-timeout'})
          reject(error)
          controller.abort(error)
        },probeTimeoutMs)
      })])
    }finally{clearTimeout(timer)}
    const afterHost=getHost(),after=currentFingerprint(route,afterHost)
    // A source-config receipt is bound to the route and known source digest,
    // not the JavaScript reference of a context service wrapper. Context hosts
    // may return a new proxy for the same service on each lookup. This proof
    // already survives process restart; a wrapper reference is not its identity.
    if(!afterHost)throw Object.assign(Error('模型已响应，但宿主模型服务在验证期间不可用，请重新验证'),{modelTestCode:'host-proof-service-unavailable'})
    if(before!==after||revision!==(pairRevisions.get(pair)||0))throw Object.assign(Error('模型已响应，但验证期间宿主模型来源配置发生变化，请重新验证'),{modelTestCode:'host-proof-source-changed'})
    // Opaque sources have no persistent identity evidence. Preserve the
    // existing current-service-only boundary, not a fabricated disk proof.
    if(!before&&host!==afterHost)throw Object.assign(Error('模型已响应，但无法确认验证期间的宿主服务身份，请重新验证'),{modelTestCode:'host-proof-service-unconfirmed'})
    const receipt={...route,checkedAt:new Date().toISOString(),fingerprint:before}
    if(!before){processProofs.set(key(route),{...receipt,host});return {...route,checkedAt:receipt.checkedAt,ok:true,verified:true,routeKind:'host',proofScope:'current-service'}}
    processProofs.delete(key(route))
    const verified=[...state().filter(r=>!blockedPairs.has(pairKey(r))&&key(r)!==key(route)),receipt]
    try{persist(verified);blockedPairs.clear()}catch(e){throw Object.assign(Error('模型已响应，但宿主验证记录保存失败，请检查数据目录写入权限'),{modelTestCode:'host-proof-save-failed',cause:e})}
    return {...route,checkedAt:receipt.checkedAt,ok:true,verified:true,routeKind:'host',proofScope:'source-config'}
  }
  return {list,has,describe,assertReady,verify,invalidatePair}
}
