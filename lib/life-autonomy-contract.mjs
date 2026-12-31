/**
 * Stage 1 foundation for open-ended autonomy.
 *
 * Life remains the only component allowed to choose an activity. Learning
 * topics, methods, pace and continuation are intentionally open values. The
 * host still owns permissions, accounts, tools and external receipts. Emotion
 * is a state projection controlled by the Life state controller, not a field
 * that a learning proposal, user setting or specialist module may overwrite.
 *
 * This module is a pure contract. It does not create a second memory store.
 * Memory rows keep their existing authoritative storage and only carry this
 * bounded provenance vocabulary when they cross a subsystem boundary.
 */
export const LIFE_AUTONOMY_CONTRACT_VERSION=1

export const AUTONOMY_AUTHORITIES=Object.freeze({
  life:'life-decision',
  host:'host-permission-and-receipt',
  state:'life-state-controller',
  memory:'canonical-memory-store'
})

export const OPEN_LIFE_DOMAINS=Object.freeze([
  'topic','purpose','method','pace','continuation','artifact','reflection','transfer'
])

export const IMMUTABLE_LIFE_DOMAINS=Object.freeze([
  'emotion','permission','account','identity','privacy','external-receipt'
])

const INTENT_KEYS=new Set(['choice','topic','purpose','method','pace','continuation','artifact','reflection','transfer'])
const CHOICES=new Set(['act','continue','defer','rest','abandon','branch','change-method'])
const CONTINUATIONS=new Set(['new','resume','revise','transfer','none'])
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max)
const text=(value,max)=>{const v=clean(value,max);return v? v:null}

/**
 * Normalize a model-produced autonomous choice. Unknown control fields are
 * rejected so a learning proposal cannot smuggle permission or emotion edits.
 */
export function normalizeLifeAutonomyIntent(input){
  if(!input||typeof input!=='object'||Array.isArray(input))return {ok:false,reason:'invalid-intent'}
  const keys=Object.keys(input)
  if(keys.some(key=>!INTENT_KEYS.has(key)))return {ok:false,reason:'intent-crosses-authority-boundary'}
  if(!CHOICES.has(input.choice))return {ok:false,reason:'invalid-choice'}
  if(input.continuation!==undefined&&!CONTINUATIONS.has(input.continuation))return {ok:false,reason:'invalid-continuation'}
  const out={ok:true,authority:AUTONOMY_AUTHORITIES.life,choice:input.choice}
  for(const key of ['topic','purpose','method','pace','artifact','reflection','transfer']){
    if(input[key]!==undefined){const value=text(input[key],key==='artifact'?180:320);if(!value)return {ok:false,reason:'invalid-'+key};out[key]=value}
  }
  if(input.continuation!==undefined)out.continuation=input.continuation
  return out
}

/** Fields which are always controlled by the surrounding system. */
export function immutableLifeField(field){return IMMUTABLE_LIFE_DOMAINS.includes(String(field||''))}

/** Only the Life state controller may append an emotion state transition. */
export function canApplyEmotionUpdate({source,authority=AUTONOMY_AUTHORITIES.state}={}){
  const allowed=['dm','comment','life-reflection','social-reflection','main-session','video-model','owner-reset']
  return authority===AUTONOMY_AUTHORITIES.state&&allowed.includes(String(source||''))
}

/**
 * Validate the small provenance envelope used when a canonical row is handed
 * from one subsystem to another. Body text stays in the original store.
 */
export function normalizeMemoryProvenance(input){
  if(!input||typeof input!=='object'||Array.isArray(input))return null
  if(Object.keys(input).some(k=>!['version','domain','source','authority','visibility','eventRef','at'].includes(k))||
    input.version!==undefined&&input.version!==LIFE_AUTONOMY_CONTRACT_VERSION)return null
  for(const [key,limit] of [['domain',40],['source',80],['authority',64],['visibility',40],['eventRef',96]]){
    if(key==='eventRef'&&input[key]===undefined)continue
    if(typeof input[key]!=='string'||input[key]!==clean(input[key],limit))return null
  }
  const domain=clean(input.domain,40),source=clean(input.source,80),authority=clean(input.authority,64)
  const visibility=clean(input.visibility,40)
  if(!domain||!source||!authority||!visibility)return null
  if(!/^[a-z][a-z0-9._-]{1,39}$/.test(domain)||!/^[a-z][a-z0-9._-]{1,79}$/.test(source))return null
  if(!['life-decision','host-permission-and-receipt','life-state-controller','canonical-memory-store'].includes(authority))return null
  if(!['private','account','public','derived'].includes(visibility))return null
  const out={version:LIFE_AUTONOMY_CONTRACT_VERSION,domain,source,authority,visibility}
  if(input.eventRef!==undefined){const eventRef=clean(input.eventRef,96);if(!/^[a-z0-9._:-]{1,96}$/i.test(eventRef))return null;out.eventRef=eventRef}
  if(input.at!==undefined){if(!Number.isSafeInteger(input.at)||input.at<0)return null;out.at=input.at}
  return out
}

/** Existing rows can be inspected without copying their payload into a new ledger. */
export function memoryDomainFor(row){
  if(!row||typeof row!=='object')return 'unknown'
  if(row.kind==='action')return 'action'
  if(row.kind==='private-social'||row.visibility==='owner-private'||row.visibility==='friend-private')return 'relationship'
  if(row.kind==='experience')return ['skill','cognition','thought','relationship','emotion'].includes(row.memoryKind)?row.memoryKind:'experience'
  if(row.kind==='watch'||row.kind==='social'||row.kind==='comment')return 'experience'
  return 'unknown'
}

export const __test={clean,text,INTENT_KEYS,CHOICES,CONTINUATIONS}
