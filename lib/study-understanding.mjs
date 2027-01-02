// The journal is the sole writer and store. Consumers read the current head,
// never an old conclusion from the trail or a second long-term-memory entry.
import {availableSkill} from './skill-directory.mjs'

const positive=n=>Number.isSafeInteger(n)&&n>0
const only=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k))
const check=(ok,reason='invalid')=>{if(!ok)throw Error(reason)}
const active=r=>r&&availableSkill(r)&&!r.mergedInto&&!r.unreadable
export const selfTopic=r=>active(r)&&r.origin==='self'&&!r.fromSession&&!r.sessionSupplement&&!r.decision
export const canReframe=r=>selfTopic(r)&&!r.mergedProjects?.length
export function validUnderstanding(row,safe){
  const a=row.insight,d=row.direction
  if(d!==undefined&&(!only(d,['entry','why'])||!safe(d.why,180)||!positive(d.entry)||d.entry>row.number))return false
  if(row.event==='reframe'&&d?.entry!==row.number)return false
  if(row.event==='rethink'&&a?.entry!==row.number)return false
  if(a===undefined)return true
  if(!only(a,['entry','at','basis','sourceEntry','text','why'])||!positive(a.at)||!positive(a.entry)||a.entry>row.number||
     !safe(a.why,180))return false
  if(a.basis==='withdraw')return a.text===undefined&&a.sourceEntry===undefined
  if(!safe(a.text,240))return false
  if(a.basis==='reflection')return a.sourceEntry===undefined
  return ['attempt','work','program','native'].includes(a.basis)&&positive(a.sourceEntry)&&a.sourceEntry<a.entry
}

export function currentInsight(row,state,native=false){
  if((row?.fromSession||row?.sessionSupplement)&&!state?.inbox)return
  const a=row?.insight
  if(!a||!active(row)||a.basis==='withdraw'||row.direction?.entry>a.entry)return
  if(a.basis==='attempt'&&(a.sourceEntry!==row.stepEntry||row.direction?.entry>a.sourceEntry))return
  if(a.basis==='program'&&a.sourceEntry!==row.program?.entry)return
  if(a.basis==='native'&&(!native||a.sourceEntry!==row.nativeWork?.entry))return
  if(a.basis==='work'&&a.sourceEntry!==row.artifact?.entry)return
  return a
}

export function understandingEdit(p,shown,row,safe,sameQuestion){
  check(shown?.goal&&active(row)&&shown.id===row.id&&shown.number===row.number)
  const entry=row.number+1
  if(Object.hasOwn(p,'reframe')){
    const a=p.reframe
    check(canReframe(row)&&only(p,['kind','id','reframe'])&&only(a,['base','title','goal','learningTrack','why'])&&
      a.base===row.number&&safe(a.title,64)&&safe(a.goal,360)&&safe(a.why,180)&&['skill','research'].includes(a.learningTrack))
    check(!sameQuestion(a,row.id),'unchanged')
    check(a.title!==row.title||a.goal!==row.goal||a.learningTrack!==row.learningTrack,'unchanged')
    return {event:'reframe',title:a.title,goal:a.goal,learningTrack:a.learningTrack,
      direction:{entry,why:a.why},program:undefined,pythonSkill:undefined,nativeWork:undefined,nativeMaterial:undefined,nativeMaterials:undefined,nativeObservation:undefined,plotMethod:undefined,routine:undefined,craft:undefined,organized:undefined,insight:undefined}
  }
  const a=p.rethink
  check(only(p,['kind','id','rethink'])&&only(a,a?.basis==='program'?['base','basis','text','why','run','skill']:a?.basis==='native'?['base','basis','text','why','run','method','next']:['base','basis','text','why','retirePlot'])&&a.base===row.number&&safe(a.why,180))
  const retire=Object.hasOwn(a,'retirePlot')
  if(retire)check(positive(a.retirePlot)&&a.retirePlot===shown.plotMethod?.entry&&
    a.retirePlot===row.plotMethod?.entry&&a.basis==='work'&&a.retirePlot===row.artifact?.entry)
  const insight={entry,basis:a.basis,why:a.why}
  if(a.basis==='program'){
    const p=shown.project?.program
    check(p&&!p.retired&&p.status!=='draft'&&p.status!=='offline'&&a.run===p.entry&&safe(a.text,240))
    Object.assign(insight,{text:a.text,sourceEntry:p.entry})
    const update={event:'rethink',insight}
    if(a.skill==='keep'){
      check(p.status==='matched'&&shown.project.skill?.run!==p.entry)
      update.pythonSkill={entry,run:p.entry,code:p.code,review:a.text}
    }else if(a.skill==='retire'){
      check(shown.project.skill&&shown.project.skill.code===p.code)
      update.pythonSkill=undefined
      update.program={...p,retired:true}
    }else check(a.skill===undefined)
    check(a.skill||shown.insight?.text!==a.text||shown.insight?.why!==a.why,'unchanged')
    return update
  }
  if(a.basis==='native'){
    const r=shown.nativeWorkspace?.last
    check(r&&r.tool!=='open'&&['received','program-error','tool-error','unverified','timeout','withheld'].includes(r.status)&&a.run===r.entry&&safe(a.text,240))
    const update={event:'rethink',insight:{...insight,text:a.text,sourceEntry:r.entry}}
    const p=shown.nativeWorkspace.practice
    if(Object.hasOwn(a,'method')||Object.hasOwn(a,'next')){
      check(p?.entry===r.entry&&p.sameVersion&&safe(a.method,240)&&safe(a.next,240))
      update.nativePractice={...row.nativePractice,review:{method:a.method,next:a.next}}
    }
    check(shown.insight?.text!==a.text||shown.insight?.why!==a.why||shown.insight?.sourceEntry!==r.entry||
      update.nativePractice&&(p.review?.method!==a.method||p.review?.next!==a.next),'unchanged')
    return update
  }
  if(a.basis==='withdraw')check(!Object.hasOwn(a,'text')&&(shown.insight||shown.nativeWorkspace?.practice?.review))
  else{
    check(safe(a.text,240))
    insight.text=a.text
    if(a.basis==='work'){
      check(shown.artifact&&(row.artifact.lines?shown.artifact.lines:shown.artifact.body))
      insight.sourceEntry=row.artifact.entry
    }else if(a.basis==='attempt'){
      check(shown.step)
      insight.sourceEntry=row.stepEntry
    }else check(a.basis==='reflection')
    const old=shown.insight
    check(retire||!old||old.text!==a.text||old.why!==a.why||old.basis!==a.basis,'unchanged')
  }
  if(['attempt','work'].includes(a.basis))check(positive(insight.sourceEntry))
  return {event:'rethink',insight,...(retire?{plotMethod:undefined}:{})}
}

export const understandingGuide='展开题可单交 practice:{kind:"study",id,rethink:{base:number,basis,text,why}} 更新自己的理解，text 240字内，why 写依据和疑点（180字内）。basis 用 reflection（推测）、attempt（本题最近尝试）或 work（当前作品），撤回当前 insight 用 withdraw 并省略 text。只记个人看法，不证明身份或掌握。canReframe 的自选题也可单交 {kind:"study",id,reframe:{base:number,title,goal,learningTrack,why}} 重新命名、换目标或改为 skill 或 research。标题64字、目标360字、理由180字内。改题保留作品和练习历史，旧计划、绘图程序与理解退到历史。两种编辑都会结束未完成路线和预览，不会改情绪、权限或事实回执。'
