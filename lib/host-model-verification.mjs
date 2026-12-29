import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,rmSync,mkdirSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const stable=value=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b,'en'))):v)
const hash=value=>createHash('sha256').update(stable(value)).digest('hex')
const normalize=route=>({provider:String(route?.provider||''),model:String(route?.model||''),reasoningEffort:String(route?.reasoningEffort||'')})
// Only the host's known source configuration is fingerprinted, never the old
// headless target. A receipt proves a past successful request, not current
// credential/network health. Opaque adapter settings are checked on real calls.
export function createHostSourceFingerprint(home){
  const files=[join(home,'cordis.patch.yml'),...['desktop','web'].map(p=>join(home,'profiles',p,'cordis.patch.yml'))]
  // The cache belongs to this plugin instance, not the process or a proof file.
  // Keep only the current parsed revision of each of the three known sources;
  // never trust timestamps, retain an older revision, or persist raw settings.
  let cached=[],last=null,YAML
  return route=>{
    try{
      YAML??=require('yaml')
      const next=files.map((file,i)=>{
        let stat
        try{stat=lstatSync(file)}catch(error){
          if(error?.code==='ENOENT')return null
          throw error
        }
        if(!stat.isFile()||stat.size>1024*1024)throw Error('DSH 模型来源配置不可核验')
        const bytes=readFileSync(file)
        if(bytes.length>1024*1024)throw Error('DSH 模型来源配置不可核验')
        const digest=createHash('sha256').update(bytes).digest('hex')
        if(cached[i]?.digest===digest)return cached[i]
        // DSH !!js scalars are opaque strings, never executed. Keep all other
        // YAML warnings, strict duplicate-key checks and opaque scalar semantics.
        const rows=YAML.parse(bytes.toString('utf8')||'[]',{uniqueKeys:true,strict:true,
          customTags:[{tag:'tag:yaml.org,2002:js',resolve:str=>str}]})
        if(!Array.isArray(rows))throw Error('DSH 模型来源配置格式异常')
        return {digest,rows}
      })
      const normalized=normalize(route),key=stable(normalized),provider=route?.provider
      if(last&&last.key===key&&last.provider===provider&&next.every((entry,i)=>entry===cached[i]))return last.value
      // Project only explicit model lists. Keep all adapter fields, source
      // positions and every matching declaration across the three profiles.
      // Catalog-free built-in adapters keep their exact legacy identity.
      let catalog=false,matched=false
      const invalid=()=>{throw Object.assign(Error('宿主模型清单缺少当前模型或声明无法唯一核对，请检查后重新验证。'),{code:'HOST_ROUTE_CATALOG'})}
      const project=adapter=>{
        if(!adapter||typeof adapter!=='object'||Array.isArray(adapter))return adapter
        const out={...adapter}
        for(const field of ['models','openaiCompatModels']){
          if(!Object.hasOwn(adapter,field))continue
          catalog=true
          const list=adapter[field]
          if(!Array.isArray(list))invalid()
          const selected=list.filter(item=>{
            if(!item||typeof item.id!=='string'||!item.id.trim())invalid()
            return item.id===normalized.model
          })
          if(selected.length>1)invalid()
          if(selected.length)matched=true
          out[field]=selected
        }
        return out
      }
      const sources=next.map(entry=>entry===null?null:entry.rows
        // Saving the plugin's own settings must not invalidate model receipts.
        .filter(row=>row?.id==='llm-pi-ai'||row?.id===provider).map(row=>{
          if(row.id!=='llm-pi-ai')return {...row,config:project(row.config)}
          const {providers,...rest}=row.config||{}
          return {...row,config:{...rest,provider:project(providers?.[provider]??null)}}
        }))
      if(catalog&&!matched)invalid()
      const value=hash([catalog?'host-source-v2':'host-source-v1',normalized,sources])
      cached=next
      last={key,provider,value}
      return value
    }catch(error){
      // No previous digest or parsed source can stand in for unreadable or
      // invalid current bytes. Repair must be checked from the current files.
      cached=[];last=null
      throw error
    }
  }
}
// One-shot compatibility for callers without a plugin-instance lifetime.
export function hostSourceFingerprint(home,route){
  return createHostSourceFingerprint(home)(route)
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
    try{source=fingerprint(normalize(route))||''}catch(error){if(error?.code==='HOST_ROUTE_CATALOG')throw error}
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
  const currentFingerprint=(route,host=getHost())=>{try{return host?fingerprint(route):''}catch(error){return error?.code==='HOST_ROUTE_CATALOG'?null:''}}
  const valid=receipt=>{
    const route=normalize(receipt)
    return !!route.provider&&!!route.model&&!blockedPairs.has(pairKey(route))&&!!receipt?.fingerprint&&currentFingerprint(route)===receipt.fingerprint
  }
  const key=route=>stable(normalize(route))
  const validProcess=r=>!!getHost()&&r.host===getHost()&&currentFingerprint(r)===''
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
  // Explanations only. A stale receipt never authorizes a request or updates the file.
  const explainMissing=route=>{
    route=normalize(route)
    if(!route.provider||!route.model||!getHost())return ''
    const current=currentFingerprint(route)
    if(current===null)return 'catalog-invalid'
    if(!current)return 'source-unavailable'
    return state().some(r=>r&&key(r)===key(route)&&typeof r.fingerprint==='string'&&r.fingerprint&&r.fingerprint!==current)?'source-mismatch':''
  }
  const assertReady=route=>{if(!has(route))throw Error('宿主模型「'+route.provider+' / '+route.model+'」当前思考深度尚未通过真实文字连接验证，请先测试对应路线。');return true}
  async function verify(route,probe){
    route=normalize(route)
    const host=getHost(),before=currentFingerprint(route,host),pair=pairKey(route),revision=pairRevisions.get(pair)||0
    if(!host||!route.provider||!route.model)throw Error('宿主模型服务或路线不可核验')
    if(before===null)throw Error('宿主模型清单中无法核对当前模型，请检查模型声明。')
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
  return {list,has,describe,explainMissing,assertReady,verify,invalidatePair}
}
