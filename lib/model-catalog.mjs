/** Normalize only identifiers actually returned by DSH's model registry.
 * A selected or historically configured model is a UI hint, never a verified adapter. */
const id=x=>typeof x==='string'?x:typeof x?.id==='string'?x.id:
  typeof x?.modelId==='string'?x.modelId:typeof x?.name==='string'?x.name:''
const legal=x=>typeof x==='string'&&x.length>0&&x.length<=200&&!/[\r\n\0]/.test(x)
const providerRows=raw=>Array.isArray(raw)?raw:Array.isArray(raw?.providers)?raw.providers:null
export function providerIds(raw){
  return [...new Set((providerRows(raw)||[]).map(id).filter(legal))].slice(0,40)
}
// Runtime membership is not the bounded presentation list. Both use the
// exact same identifier normalization; missing directory remains unknown.
export function hostProviderRegistered(raw,provider){
  const rows=providerRows(raw)
  return rows?rows.some(row=>id(row)===provider&&legal(id(row))):null
}
export function modelIds(raw){
  const arr=Array.isArray(raw)?raw:Array.isArray(raw?.models)?raw.models:[]
  return [...new Set(arr.map(id).filter(legal))].slice(0,100)
}
// Registry adapters can expose the same declared effort IDs as a map or list.
// Preserve only the declared IDs; never turn array indices into model options.
export function declaredReasoningEfforts(raw){
  if(!raw||typeof raw!=='object')return null
  const ids=Array.isArray(raw)?raw:Object.keys(raw)
  return [...new Set(ids.filter(x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,40}$/.test(x)))].slice(0,24)
}
// The current DSH catalog deliberately omits exact-model reasoning metadata.
// Resolve the selected model without generating a completion; older hosts can
// still expose the original reasoningEfforts map/list in their catalog.
export function modelReasoningEfforts(info){
  if(Array.isArray(info?.reasoning?.efforts))return declaredReasoningEfforts(info.reasoning.efforts.map(id))
  return declaredReasoningEfforts(info?.reasoningEfforts)
}
export async function resolveHostModelInfo(llm,provider,model,fallback=null){
  if(typeof llm?.resolveModelInfo==='function'){
    try{
      const exact=await llm.resolveModelInfo(provider,model)
      if(exact?.id===model&&(!exact.provider||exact.provider===provider))return {...fallback,...exact}
    }catch{/* Older/unavailable adapters leave catalog metadata advisory. */}
  }
  return fallback
}
export function mergeObservedModel(rows,selected){
  const result=(Array.isArray(rows)?rows:[]).map(p=>({...p,models:[...(p.models||[])],observedModels:[...(p.observedModels||[])]}))
  if(!legal(selected?.provider)||!legal(selected?.model))return result
  const row=result.find(x=>x.id===selected.provider)
  if(row){
    if(!row.models.includes(selected.model))row.models.push(selected.model)
    if(!row.observedModels.includes(selected.model))row.observedModels.push(selected.model)
  }else result.push({id:selected.provider,models:[selected.model],observedModels:[selected.model],kind:'observed-only',synced:false})
  return result
}

/**
 * Read the live DSH provider/model directory without treating a saved current
 * selection as proof that the provider is registered. A provider or model
 * enumeration failure is represented as bounded status metadata; raw host
 * exceptions are deliberately never returned to the management UI.
 */
export async function readHostModelCatalog(llm,currentSelection={},{timeoutMs=20_000,lookupTimeoutMs=5_000}={}){
  // Directory metadata is advisory. A stalled third-party lookup must not
  // hold the entire management page after a completed text probe.
  const deadline=Date.now()+timeoutMs
  const timedOut=()=>Object.assign(Error('模型目录读取超时'),{code:'catalog-timeout'})
  const read=async(fn)=>{
    const remaining=Math.min(lookupTimeoutMs,deadline-Date.now())
    if(remaining<=0)throw timedOut()
    let timer
    try{return await Promise.race([(async()=>fn())(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(timedOut()),remaining)})])}
    finally{clearTimeout(timer)}
  }
  const empty=(state,code,extra={})=>({rows:[],status:{state,code,providerCount:0,failedProviderIds:[],emptyProviderIds:[],...extra}})
  if(typeof llm?.listProviders!=='function')return empty('unsupported','provider-list-unavailable')
  let rawProviders
  try{rawProviders=await read(()=>llm.listProviders())}catch(e){return empty('failed',e?.code==='catalog-timeout'?'provider-list-timeout':'provider-list-failed')}
  const registeredRows=providerRows(rawProviders)
  if(!registeredRows)return empty('invalid','provider-list-invalid')
  const ids=providerIds(rawProviders)
  if(!ids.length)return empty(registeredRows.length?'invalid':'empty',registeredRows.length?'provider-list-invalid':'provider-list-empty')
  const selectedProvider=String(currentSelection?.provider||currentSelection?.providerId||'')
  const selectedModel=String(currentSelection?.model||currentSelection?.modelId||'')
  const failedProviderIds=[],emptyProviderIds=[],rows=[]
  let directoryTimedOut=false
  for(const id of ids){
    let rawModels=[],models=[],modelState='ok'
    if(typeof llm.listModels!=='function')modelState='unsupported'
    else try{
      rawModels=await read(()=>llm.listModels(id))
      if(Array.isArray(rawModels)||Array.isArray(rawModels?.models))models=modelIds(rawModels)
      else modelState='invalid'
    }catch(e){modelState='failed';if(e?.code==='catalog-timeout')directoryTimedOut=true}
    if(modelState!=='ok')failedProviderIds.push(id)
    if(modelState==='ok'&&!models.length)emptyProviderIds.push(id)
    const modelRows=Array.isArray(rawModels)?rawModels:Array.isArray(rawModels?.models)?rawModels.models:[]
    const observedModels=[]
    if(selectedProvider===id&&legal(selectedModel)&&!models.includes(selectedModel)){
      models.push(selectedModel);observedModels.push(selectedModel)
    }
    const modelDetails=[]
    let metadataTimedOut=false
    for(const modelId of models){
      const fallback=modelRows.find(x=>x&&typeof x==='object'&&modelIds([x])[0]===modelId)
      let info=fallback
      if(!metadataTimedOut&&typeof llm.resolveModelInfo==='function'){
        try{info=await read(()=>resolveHostModelInfo(llm,id,modelId,fallback))}
        catch(e){if(e?.code==='catalog-timeout'){metadataTimedOut=true;directoryTimedOut=true;if(!failedProviderIds.includes(id))failedProviderIds.push(id)}}
      }
      const modalities=info?.inputModalities??info?.input
      const input=Array.isArray(modalities)?modalities.filter(v=>['text','image','audio','video','file'].includes(v)).slice(0,8):undefined
      const declared=modelReasoningEfforts(info)
      const efforts=declared?Object.fromEntries(declared.map(k=>[k,true])):undefined
      modelDetails.push({id:modelId,...(input?{input}:{}),...(efforts?{reasoningEfforts:efforts}:{}),
        ...(observedModels.includes(modelId)?{discoverySource:'host-current-selection'}:{discoverySource:'host-provider-catalog'})})
    }
    rows.push({id,models,modelDetails,kind:'registered',modelCatalogState:modelState,observedModels})
  }
  return {rows,status:{state:failedProviderIds.length?'partial':'ok',code:directoryTimedOut?'model-list-timeout':failedProviderIds.length?'model-list-partial':'provider-list-ok',
    providerCount:ids.length,failedProviderCount:failedProviderIds.length,emptyProviderCount:emptyProviderIds.length,
    failedProviderIds:failedProviderIds.slice(0,40),emptyProviderIds:emptyProviderIds.slice(0,40)}}
}
