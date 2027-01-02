// Search is local and read-only. It ranks existing evidence, never dispatches
// an action, invents a skill level, or treats private examples as shareable.
import {createHash} from 'node:crypto'
import {privateLabelSafe,generalExperienceSourceSafe} from './life-private-policy.mjs'
const fold=v=>String(v||'').normalize('NFKC').toLowerCase().trim()
export const availableSkill=r=>r.status==='active'&&!r.quiz&&!['pending','defer','decline'].includes(r.decision?.choice)
// A change of goal keeps the original journal and work, not its authority
// to present an old approach as a demonstrated method of the new goal.
export const currentStep=r=>r?.direction?.entry>(r?.stepEntry||0)?undefined:r?.step
export const currentRecord=(r,record)=>r?.direction?.entry>(record?.entry||0)?undefined:record
export const currentRoutine=r=>currentRecord(r,r?.routine)
export const technique=r=>availableSkill(r)&&(currentStep(r)?.method||currentRoutine(r)?.method)||''
const channels=['comment','dm']
export const methodChannel=value=>channels.includes(value)
export const validChannels=list=>Array.isArray(list)&&list.length>0&&list.length<=channels.length&&
  new Set(list).size===list.length&&list.every(methodChannel)
// Omitted channels identify the original explicit two-channel grant only.
// Include the scope in new stamps so older readers cannot widen a narrow grant.
export const methodStamp=(r,list=r.sharedMethod?.channels)=>createHash('sha256')
  .update(JSON.stringify([r.id,r.step?.at,r.number,technique(r),...(list===undefined?[]:[list])])).digest('hex')
export function canPublish(r){
  const text=technique(r)
  return Boolean(text&&currentStep(r)?.review&&currentStep(r).method===text&&privateLabelSafe(text)&&generalExperienceSourceSafe(text))
}
export function approvedChannels(r){
  const grant=r.sharedMethod,list=grant?.channels
  if(!canPublish(r)||grant?.entry!==r.number||list!==undefined&&!validChannels(list)||grant.stamp!==methodStamp(r))return []
  return [...(list??channels)]
}
export function approvedMethod(r,channel){
  const allowed=approvedChannels(r)
  return (channel===undefined?allowed.length===channels.length:allowed.includes(channel))?technique(r):''
}
export function relatedSkills(rows,query,describe=r=>[r.title,r.goal,technique(r),r.expression?.label,r.expression?.caption],requireMatch=false,{unique=false,association=false}={}){
  const q=fold(query).slice(0,640)
  if(!q)return requireMatch?[]:[...rows]
  const score=r=>{
    // A deferred invitation needs an explicit title in the current material.
    // A single overlapping pair in a longer field is too weak by itself.
    if(association&&r.decision?.choice==='defer')return fold(r.title)&&q.includes(fold(r.title))?1000:0
    const parts=describe(r).filter(Boolean).map(fold)
    const pairs=new Set()
    for(const part of parts){
      if(part.length>1&&(q.includes(part)||q.length>(association?2:1)&&part.includes(q)))return 1000
      for(let i=1;i<part.length;i++){
        const pair=part.slice(i-1,i+1)
        if(q.includes(pair)&&pair.trim()===pair)pairs.add(pair)
      }
    }
    return association&&pairs.size<2?0:pairs.size
  }
  const ranked=rows.map(row=>({row,value:score(row)})).filter(x=>!requireMatch||x.value>0).sort((a,b)=>b.value-a.value)
  if(unique&&ranked.length>1&&ranked[0].value===ranked[1].value){
    const titles=ranked.filter(x=>x.value===ranked[0].value&&fold(x.row.title)===q)
    return titles.length===1?[titles[0].row]:[]
  }
  return ranked.map(x=>x.row)
}
export function publicSkills(rows,query,channel){
  const visible=rows.filter(r=>approvedMethod(r,channel))
  const selected=new Map()
  for(const row of relatedSkills(visible,query,r=>[technique(r)],true)){
    if(!selected.has(technique(row)))selected.set(technique(row),row.sharedMethod.stamp)
    if(selected.size===3)break
  }
  // Keep revision receipts out of model input. Equal wording is not an equal grant.
  return {texts:[...selected.keys()],grants:[...selected.values()]}
}
