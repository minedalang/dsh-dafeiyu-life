/** Normalize only identifiers actually returned by DSH's model registry.
 * A selected or historically configured model is a UI hint, never a verified adapter. */
const id=x=>typeof x==='string'?x:typeof x?.id==='string'?x.id:
  typeof x?.modelId==='string'?x.modelId:typeof x?.name==='string'?x.name:''
const legal=x=>typeof x==='string'&&x.length>0&&x.length<=200&&!/[\r\n\0]/.test(x)
export function providerIds(raw){
  const arr=Array.isArray(raw)?raw:Array.isArray(raw?.providers)?raw.providers:[]
  return [...new Set(arr.map(id).filter(legal))].slice(0,40)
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
  const result=(Array.isArray(rows)?rows:[]).map(p=>({...p,models:[...(p.models||[])]}))
  if(!legal(selected?.provider)||!legal(selected?.model))return result
  const row=result.find(x=>x.id===selected.provider)
  if(row){if(!row.models.includes(selected.model))row.models.push(selected.model)}
  else result.push({id:selected.provider,models:[selected.model],kind:'observed-only',synced:false})
  return result
}
