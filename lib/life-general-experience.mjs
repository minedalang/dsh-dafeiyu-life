/** Internal adapter for reviewed owner-Session experiences. No raw history,
 * tool-result verification, model call or model-facing tool is introduced here.
 * The activity vocabulary is the existing self-record vocabulary, not a text classifier. */
import {createHash} from 'node:crypto'
import {validDecaySummary} from './life-semantic-decay.mjs'
import {preparePrivateLifeEvent,generalExperienceTextSafe} from './life-private-policy.mjs'
export const GENERAL_EXPERIENCE_KINDS=Object.freeze({browsing:'网页浏览',learning:'技能学习',creation:'创作',tool_use:'工具使用',experience:'其他经历'})
const validKind=k=>typeof k==='string'&&Object.hasOwn(GENERAL_EXPERIENCE_KINDS,k)
const validScope=tag=>typeof tag==='string'&&(tag===''||/^[a-f0-9]{16}$/.test(tag))
// Private processing provenance only: do not derive a memory ID, permission or
// history coverage from this digest. Account and host identifiers are already
// bound by the existing writer; process-local epochs are deliberately excluded.
export function mainSessionSourceIdentity(accountTag,sessionId,messageId){
 if(!validScope(accountTag)||typeof sessionId!=='string'||!sessionId||typeof messageId!=='string'||!messageId)return null
 return createHash('sha256').update(JSON.stringify(['main-session-source',accountTag,sessionId,messageId])).digest('hex')
}
const validSourceIdentity=value=>value===undefined||typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
// Shared historical key formula; never infer identity from summary similarity.
export function mainSessionExperienceEventId(sessionId,messageId,memoryKind,summary){
 const normalized=String(summary??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,2000).toLowerCase().replace(/[\s，。、！？；：,.!?;:'"“”‘’（）()【】\[\]{}<>《》·~`!@#$%^&*+=|\\/-]+/g,'')
 return 'main-session:'+createHash('sha256').update(JSON.stringify([sessionId,messageId,memoryKind,normalized])).digest('hex')
}
// Existing self-report tag limits; no fixed vocabulary. Older rows omit tags.
export const validExperienceTags=tags=>tags===undefined||Array.isArray(tags)&&tags.length<=6&&tags.every(t=>typeof t==='string'&&t.trim()===t&&t.length>0&&t.length<=30&&generalExperienceTextSafe(t,{label:true}))
// Optional independent model judgment from the admitted experience itself.
// Missing is zero; no conversion from mood, importance, or historic text.
export const validEmotionImprint=value=>value===undefined||typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1
// Allow only the existing reviewed-summary fields into the durable outbox.
// Explicit empty account is the local/no-platform scope, never a wildcard.
export function normalizeGeneralExperience(e){
 if(e?.kind!=='experience'||!validKind(e.memoryKind)||e.source!=='owner-session'||e.visibility!=='private-session'||e.subjectUid!=='owner'||e.privacyReviewed!==true||e.sensitivity!=='low'||!validScope(e.accountTag)||
    typeof e.key!=='string'||!/^private:owner-session:[a-f0-9]{20}$/.test(e.key)||typeof e.text!=='string'||!generalExperienceTextSafe(e.text)||e.text.length>260||!validExperienceTags(e.tags)||!validEmotionImprint(e.emotionImprint)||!validSourceIdentity(e.sourceIdentity)||!Number.isFinite(e.at)||e.at<=946684800000||!Number.isFinite(e.importance)||e.importance<0||e.importance>1)return null
 return {kind:e.kind,memoryKind:e.memoryKind,key:e.key,source:e.source,visibility:e.visibility,subjectUid:e.subjectUid,privacyReviewed:true,sensitivity:'low',accountTag:e.accountTag,text:e.text,at:e.at,importance:e.importance,...(e.emotionImprint!==undefined?{emotionImprint:e.emotionImprint}:{}),...(e.sourceIdentity?{sourceIdentity:e.sourceIdentity}:{}),...(e.tags?.length?{tags:[...new Set(e.tags)]}:{})}
}
export function generalExperiencePresentation(memoryKind,summary=''){
 const label=GENERAL_EXPERIENCE_KINDS[memoryKind]
 return {text:'自主记录（未经独立核验）·'+label+'：'+summary,
  fuzzy:'我记得自己记录过一次'+label+'，具体内容已经模糊了',trace:'我隐约记得自己记录过一次'+label}
}
export function validGeneralExperienceEpisode(e){
 if(e?.kind!=='experience'||!validKind(e.memoryKind)||e.source!=='owner-session'||e.visibility!=='private-session'||!validScope(e.accountTag)||typeof e.id!=='string'||!/^e-[a-f0-9]{18}$/.test(e.id)||!Number.isFinite(e.at)||!Number.isFinite(e.importance)||e.importance<0||e.importance>1)return false
 if(!validSourceIdentity(e.sourceIdentity)||!validEmotionImprint(e.emotionImprint)||e.stage==='forgotten'&&e.emotionImprint!==undefined)return false
 if(![e.reinforcedAt,e.reinforceCount,e.lastRecallAt].every(Number.isFinite)||e.forgottenAt!==undefined&&!Number.isFinite(e.forgottenAt))return false
 const view=generalExperiencePresentation(e.memoryKind)
 // Generic summaries never carry platform proof, visual details or raw history.
 if(Object.keys(e).some(k=>!['id','key','kind','memoryKind','source','at','stage','text','fuzzy','trace','importance','reinforcedAt','reinforceCount','lastRecallAt','accountTag','visibility','forgottenAt','tags','sourceIdentity','emotionImprint'].includes(k)))return false
 if(e.stage==='clear')return validExperienceTags(e.tags)&&typeof e.key==='string'&&/^private:owner-session:[a-f0-9]{20}$/.test(e.key)&&e.id==='e-'+createHash('sha256').update(e.key).digest('hex').slice(0,18)&&typeof e.text==='string'&&e.text.startsWith(view.text)&&e.text.length<=view.text.length+260&&generalExperienceTextSafe(e.text.slice(view.text.length))&&e.fuzzy===view.fuzzy&&e.trace===view.trace
 if(e.key!==undefined||e.fuzzy!==undefined||e.tags!==undefined)return false
 const impression=target=>validDecaySummary(e.text,{target,textLength:target==='fuzzy'?120:60,privateScope:true,kind:'experience'})
 return e.stage==='fuzzy'?(e.text===view.fuzzy||impression('fuzzy'))&&e.trace===view.trace:e.stage==='trace'?(e.text===view.trace||impression('trace'))&&e.trace===view.trace:e.stage==='forgotten'&&e.text===''&&e.trace===undefined
}
export function prepareGeneralExperience({memoryKind,eventId,sourceText='',semanticSummary,importance=.55,at,accountTag,tags,emotionImprint,mainSessionSource}={}){
 if(!validKind(memoryKind)||typeof eventId!=='string'||!eventId.trim()||!validScope(accountTag)||typeof semanticSummary!=='string'||semanticSummary.length>260||!validExperienceTags(tags))return null
 // Namespaced input avoids collisions with existing private conversation keys.
 const reviewed=preparePrivateLifeEvent({source:'owner-session',role:'owner',eventId:'experience:'+memoryKind+':'+createHash('sha256').update(eventId).digest('hex'),text:sourceText,semanticSummary,at,accountTag,generalExperience:true})
 if(!reviewed)return null
 // Only the internal caller supplies host references, never tool/model args.
 const sourceIdentity=mainSessionSource===undefined?undefined:mainSessionSourceIdentity(accountTag,mainSessionSource?.sessionId,mainSessionSource?.messageId)
 if(sourceIdentity===null||sourceIdentity!==undefined&&eventId!==mainSessionExperienceEventId(mainSessionSource.sessionId,mainSessionSource.messageId,memoryKind,semanticSummary))return null
 return normalizeGeneralExperience({...reviewed,sourceIdentity,kind:'experience',memoryKind,visibility:'private-session',accountTag,importance,text:reviewed.text,tags,emotionImprint})
}

// Internal queued-receipt identity, not a memory index or proof of host coverage.
// Only exact current clear episodes can confirm it; no text or tags enter the replay ledger.
export function mainSessionSettlementFingerprint(row){
 if(!row?.sourceIdentity||!validSourceIdentity(row.sourceIdentity))return null
 const digest=(id,account,kind,source,text,tags)=>createHash('sha256').update(JSON.stringify(['main-session-settlement',id,account,kind,source,text,tags||[]])).digest('hex')
 const event=normalizeGeneralExperience(row)
 if(event)return digest('e-'+createHash('sha256').update(event.key).digest('hex').slice(0,18),event.accountTag,event.memoryKind,event.sourceIdentity,generalExperiencePresentation(event.memoryKind,event.text).text,event.tags)
 if(row.stage!=='clear'||!validGeneralExperienceEpisode(row))return null
 return digest(row.id,row.accountTag,row.memoryKind,row.sourceIdentity,row.text,row.tags)
}
