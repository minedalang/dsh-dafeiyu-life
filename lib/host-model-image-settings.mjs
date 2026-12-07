/** Explicit owner edits of the active host's pi-ai model declaration.
 * Host Settings is the sole configuration authority. No profile file edits,
 * local overrides, model requests, credentials in responses or Headless sync.
 */
import {createHash} from 'node:crypto'
import {declaredReasoningEfforts,modelReasoningEfforts,resolveHostModelInfo} from './model-catalog.mjs'
const NS='llm-pi-ai'
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const own=(obj,k)=>record(obj)&&Object.hasOwn(obj,k)
const id=x=>typeof x==='string'&&x.length>0&&x.length<=200&&!/[\x00-\x1f]/.test(x)&&!['__proto__','constructor','prototype'].includes(x)
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
export function createHostModelImageSettings({getSettings,getHost,onEffortsChanged}={}){
  const read=()=>{
    const settings=getSettings?.()
    if(!getHost?.()||typeof settings?.mutate!=='function'||typeof settings?.describe!=='function')return null
    let rows;try{rows=settings.describe()}catch{return null}
    const matches=Array.isArray(rows)?rows.filter(r=>r?.ns===NS):[]
    const row=matches.length===1?matches[0]:null
    return row&&Number.isSafeInteger(row.revision)&&record(row.value?.providers)?{settings,row}:null
  }
  const modelInfo=(snapshot,provider,model)=>{
    const providers=snapshot?.row?.value?.providers
    if(!id(provider)||!id(model)||!own(providers,provider))return null
    const p=providers[provider]
    if(!Array.isArray(p?.models))return null
    const found=p.models.filter(m=>record(m)&&m.id===model)
    if(found.length!==1)return null
    const item=found[0],input=Array.isArray(item.input)?item.input:Array.isArray(p.defaultInput)?p.defaultInput:null
    return {item,input,models:p.models}
  }
  const editable=()=>{
    try{const snap=read();if(!snap)return new Set();const pairs=new Set()
      for(const [provider,p] of Object.entries(snap.row.value.providers))for(const item of Array.isArray(p?.models)?p.models:[])
        if(modelInfo(snap,provider,item?.id))pairs.add(JSON.stringify([provider,item.id]))
      return pairs
    }catch{return new Set()}
  }
  const plan=(provider,model)=>{
    const snap=read(),info=modelInfo(snap,provider,model)
    if(!info)throw Error('该模型没有可编辑的宿主 pi-ai 配置；请在 DSH 模型设置中管理，或先保存此自定义模型。')
    const before=info.input||[],after=[...new Set([...before,'text','image'])]
    // Bind confirmation to the full current host revision and selected effective model list.
    const token=digest([NS,snap.row.revision,provider,model,info.models,before])
    return {snap,info,token,after,changed:!before.includes('image')}
  }
  const preview=({provider,model}={})=>{
    const p=plan(provider,model)
    return {ok:true,provider,model,previewToken:p.token,changed:p.changed,imageInputDeclared:p.info.input?.includes('image')===true}
  }
  const apply=async({provider,model,previewToken}={})=>{
    const p=plan(provider,model)
    if(p.token!==previewToken)throw Error('宿主模型配置已变化，请重新检测并确认。')
    if(!p.changed)return {ok:true,changed:false,imageInputDeclared:true,note:'当前模型已经声明图片输入。'}
    // Replace only this provider's model array through host revisioned Settings.
    // Preserve every other model, capability and provider field; no browser data enters the array.
    const models=p.info.models.map(m=>m===p.info.item?{...m,input:p.after}:m)
    try{await p.snap.settings.mutate(NS,[{op:'set',path:['providers',provider,'models'],value:models}],p.snap.row.revision)}
    catch{throw Error('宿主未接受图片输入声明；请重新检测模型目录或在 DSH 模型设置中修改。')}
    const saved=modelInfo(read(),provider,model)
    if(!saved?.input?.includes('image'))throw Error('宿主设置未能回读图片声明，请检查 DSH 模型设置。')
    // Read the real live model catalog separately from persisted settings.
    let live=false
    try{const host=getHost();const raw=await host?.listModels?.(provider);const rows=Array.isArray(raw)?raw:raw?.models||[]
      const found=rows.find(x=>x&&(x.id??x.modelId??x.name)===model)
      const exact=await resolveHostModelInfo(host,provider,model,found)
      live=(exact?.inputModalities??exact?.input)?.includes?.('image')===true
    }catch{}
    return {ok:true,changed:true,imageInputDeclared:true,liveImageInputDeclared:live,note:live?'已保存宿主图片输入声明，实时目录已回读；仍需实际图片验收。':'已保存宿主图片输入声明；实时目录尚未确认，请重新检测或重启 DSH 后执行图片验收。'}
  }
  // The host schema owns the allowable selector IDs and wire spellings.
  // null here means remove the override (inherit), false means explicitly disable.
  const cleanEfforts=value=>{
    if(value===null||value===false)return value
    if(!record(value)||Object.keys(value).some(k=>!id(k)||!(value[k]===null||typeof value[k]==='string')))
      throw Error('思考深度声明须为档位与服务商值的 JSON 对象、false 或留空继承。')
    if(!Object.keys(value).length)throw Error('请填写档位映射，或留空恢复继承，或填写 false 禁用声明。')
    return Object.fromEntries(Object.entries(value))
  }
  const effortPlan=({provider,model,reasoningEfforts}={})=>{
    const snap=read(),info=modelInfo(snap,provider,model)
    if(!info)throw Error('该模型没有可编辑的宿主 pi-ai 配置，请在 DSH 模型设置中管理。')
    const before=info.item.reasoningEfforts??null,after=cleanEfforts(reasoningEfforts)
    const token=digest([NS,'reasoningEfforts',snap.row.revision,provider,model,info.models,after])
    return {snap,info,before,after,token,changed:JSON.stringify(before)!==JSON.stringify(after)}
  }
  const readEfforts=({provider,model}={})=>{
    const info=modelInfo(read(),provider,model)
    if(!info)throw Error('该模型没有可编辑的宿主 pi-ai 配置，请在 DSH 模型设置中管理。')
    return {ok:true,reasoningEfforts:info.item.reasoningEfforts??null}
  }
  const previewEfforts=args=>{
    const p=effortPlan(args)
    return {ok:true,changed:p.changed,previewToken:p.token,before:p.before,after:p.after}
  }
  const applyEfforts=async args=>{
    const {provider,model,previewToken}=args||{},p=effortPlan(args)
    if(p.token!==previewToken)throw Error('宿主模型配置已变化，请重新检测并确认。')
    if(!p.changed)return {ok:true,changed:false,note:'思考深度声明未变化。'}
    const models=p.info.models.map(m=>{
      if(m!==p.info.item)return m
      const copy={...m};if(p.after===null)delete copy.reasoningEfforts;else copy.reasoningEfforts=p.after
      return copy
    })
    try{await p.snap.settings.mutate(NS,[{op:'set',path:['providers',provider,'models'],value:models}],p.snap.row.revision)}
    catch{throw Error('宿主未接受思考深度声明，请检查宿主支持的档位名称及服务商映射。')}
    // Existing connection proofs belong to the old mapping, even when an
    // opaque host persists configuration outside the known profile files.
    onEffortsChanged?.({provider,model})
    const saved=modelInfo(read(),provider,model)
    if(!saved||JSON.stringify(saved.item.reasoningEfforts??null)!==JSON.stringify(p.after))throw Error('宿主设置未能回读思考深度声明，请检查 DSH 模型设置。')
    let live=null
    try{
      const host=getHost(),raw=await host?.listModels?.(provider),rows=Array.isArray(raw)?raw:raw?.models||[]
      const exact=await resolveHostModelInfo(host,provider,model,rows.find(x=>x&&(x.id??x.modelId??x.name)===model))
      live=modelReasoningEfforts(exact)
    }catch{}
    const expected=declaredReasoningEfforts(p.after)
    const confirmed=expected!==null&&live!==null&&expected.length===live.length&&expected.every(k=>live.includes(k))
    return {ok:true,changed:true,reasoningEfforts:p.after,liveReasoningEfforts:live,liveDeclarationConfirmed:confirmed,note:confirmed?'已保存宿主思考深度声明，实时档位已回读；仍需逐档真实验证。':'已保存宿主思考深度声明；实时档位见目录，请刷新或重启 DSH 后按需验证。'}
  }
  return {editable,preview,apply,readEfforts,previewEfforts,applyEfforts}
}
