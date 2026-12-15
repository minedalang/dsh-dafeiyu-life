/** Shared owner contact window + quota policy. This is permission to consider
 * talking, not a command to express a particular personality or to send. */
export const OWNER_CONTACT_PRESETS=Object.freeze({
  quiet: Object.freeze({startHour:8,endHour:23,cooldownMinutes:90,dailyLimit:0,silenceMinutes:60}),
  natural: Object.freeze({startHour:8,endHour:23,cooldownMinutes:30,dailyLimit:0,silenceMinutes:20}),
  lively: Object.freeze({startHour:8,endHour:23,cooldownMinutes:15,dailyLimit:0,silenceMinutes:10}),
})
export const OWNER_CONTACT_CHOICES=Object.freeze([...Object.keys(OWNER_CONTACT_PRESETS),'custom'])
// Named presets own their five persisted parameters; custom is never rewritten.
export function ownerContactPresetFields(config={}){
  const p=OWNER_CONTACT_PRESETS[config.ownerContactPreset]
  if(!Object.hasOwn(OWNER_CONTACT_PRESETS,config.ownerContactPreset)||!p)return {}
  return {ownerContactStartHour:p.startHour,ownerContactEndHour:p.endHour,ownerContactCooldownMinutes:p.cooldownMinutes,ownerContactDailyLimit:p.dailyLimit,ownerContactSilenceMinutes:p.silenceMinutes}
}
export function ownerContactPresetUpgrade(raw,effective,touched=[]){
  const fields=ownerContactPresetFields(effective)
  if(!Object.entries(fields).some(([key,value])=>raw[key]!==value))return null
  // Preserve explicit-setting provenance, including legacy files without _set.
  return {...raw,...fields,_set:Array.isArray(raw._set)?raw._set:[...touched]}
}
export function resolveOwnerContactPresetPatch(current,patch){
  const fields=ownerContactPresetFields({...current,...patch})
  return Object.hasOwn(patch,'ownerContactPreset')||Object.keys(fields).some(key=>Object.hasOwn(patch,key))?{...patch,...fields}:patch
}
const int=(value,min,max,fallback)=>(typeof value==='number'||(typeof value==='string'&&value.trim()!==''))&&Number.isSafeInteger(Number(value))&&Number(value)>=min&&Number(value)<=max?Number(value):fallback
export function ownerContactPolicy(config={}){
  const preset=OWNER_CONTACT_CHOICES.includes(config.ownerContactPreset)?config.ownerContactPreset:'natural'
  const base=OWNER_CONTACT_PRESETS[preset]||OWNER_CONTACT_PRESETS.natural
  const values=preset!=='custom'?base:{
    startHour:int(config.ownerContactStartHour,0,23,9),
    endHour:int(config.ownerContactEndHour,0,24,22),
    cooldownMinutes:int(config.ownerContactCooldownMinutes,1,10080,240),
    dailyLimit:int(config.ownerContactDailyLimit,0,24,2),
    silenceMinutes:int(config.ownerContactSilenceMinutes,5,1440,45),
  }
  return {preset,...values}
}
export const ownerContactLocalDay=t=>{const d=new Date(t),two=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${two(d.getMonth()+1)}-${two(d.getDate())}`}
export function checkOwnerContact({config={},now=Date.now(),attempts=[],sourceKey='',permission=true}={}){
  const policy=ownerContactPolicy(config)
  if(!permission)return {eligible:false,reason:'not-authorized',policy}
  const h=new Date(now).getHours()
  const inside=policy.startHour===policy.endHour?false:policy.startHour<policy.endHour
    ?h>=policy.startHour&&h<policy.endHour:h>=policy.startHour||h<policy.endHour
  if(!inside)return {eligible:false,reason:'quiet-hours',policy,localHour:h}
  if(sourceKey&&attempts.some(row=>row.sourceKey===sourceKey))return {eligible:false,reason:'source-used',policy}
  if(attempts.some(row=>now>=row.at&&now-row.at<policy.cooldownMinutes*60_000))return {eligible:false,reason:'cooldown',policy}
  if(policy.dailyLimit!==0&&attempts.filter(row=>ownerContactLocalDay(row.at)===ownerContactLocalDay(now)).length>=policy.dailyLimit)return {eligible:false,reason:'daily-limit',policy}
  return {eligible:true,reason:'life-may-decide',policy}
}
