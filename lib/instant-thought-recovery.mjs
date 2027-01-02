// Current restart recovery; management history stays separate from a bounded, live private context.
import {existsSync,lstatSync,mkdirSync,readFileSync,renameSync,rmSync,utimesSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {validateLocalDataPath,storagePathEntry} from './storage-location.mjs'
import {RUNTIME_LOG_RETENTION} from './runtime-log-retention.mjs'
import {thoughtTextSafe} from './life-opportunities.mjs'

const age=RUNTIME_LOG_RETENTION.traceDays*86400000
const refPattern=/^[a-f0-9]{16}$/
const identityPattern=/^[a-f0-9]{64}$/
// Optional timing belongs only to the current focus. A malformed or stale
// hint must never invalidate a valid thought or enter its ancestry/history.
function timing(row,now){
  const r=row.revisit
  if(!Number.isSafeInteger(r?.at)||r.at<row.at||r.at>now||!Number.isSafeInteger(r.until)||
     r.until<=now||r.until<=r.at||r.until-r.at>86400000)return {}
  return {revisit:{at:r.at,until:r.until,onExperience:r.onExperience===true}}
}
const phases=['choice','motivation','solitude','episode-choice','experience']
// Reuse the existing private thought context budget and trace lifetime. This
// is not a second history store: only the current checkpoint owns this list.
export const THOUGHT_CONTEXT_CHARS=2400
export function boundedInstantContext(rows,at,exclude){
  const out=[],seen=new Set([exclude])
  for(const row of Array.isArray(rows)?rows:[]){
    if(!row||seen.has(row.ref)||!refPattern.test(row.ref||'')||!thoughtTextSafe(row.text)||!Number.isSafeInteger(row.at)||row.at>at||at-row.at>=age||!phases.includes(row.phase))continue
    const safe={ref:row.ref,text:row.text,at:row.at,phase:row.phase}
    if(JSON.stringify([...out,safe]).length>THOUGHT_CONTEXT_CHARS)break
    seen.add(row.ref);out.push(safe)
  }
  return out
}
// Nearest parent first. Only an unbroken subsequence of this checkpoint's
// own newest-first context survives expiry, truncation or damaged references.
export function focusLineage(refs,context,formedAt){
  const result=[]
  let index=0
  for(const ref of Array.isArray(refs)?refs:[]){
    while(index<context.length&&context[index].ref!==ref)index++
    if(index===context.length||context[index].at>formedAt)break
    formedAt=context[index++].at
    result.push(ref)
  }
  return result.length?{lineage:result}:{}
}
// Optional proof on the live checkpoint only. No retained text or ledger ID.
const originProof=row=>typeof row.originProof==='string'&&identityPattern.test(row.originProof)
  ?{originProof:row.originProof}:{}
export function createInstantThoughtRecovery({dataDir,getIdentity=()=>null,getContinuationIdentity=getIdentity,now=Date.now}){
  const folder=join(dataDir,'instant-thought-recovery'),file=join(folder,'current.json')
  const check=(path=file)=>{
    validateLocalDataPath(folder,{allowMissing:true})
    if(existsSync(folder)&&!lstatSync(folder).isDirectory())throw Error('invalid recovery directory')
    const s=storagePathEntry(path);if(s&&(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>16000))throw Error('invalid recovery file')
  }
  // Failed removal must never resurrect a thought during this process.
  // Retry only the already-authorized single checkpoint removal, not a model call.
  let clearPending=false
  const remove=()=>{try{check();rmSync(file,{force:true});clearPending=false;return true}catch{clearPending=true;return false}}
  const identity=()=>{try{const value=getIdentity();if(value===false){remove();return null}return identityPattern.test(String(value||''))?value:null}catch{return null}}
  const read=()=>{
    try{
      const key=identity();if(clearPending&&!remove())return null
      check();if(!existsSync(file))return null
      let row;try{row=JSON.parse(readFileSync(file,'utf8'))}catch{remove();return null}
      if(row?.version!==1||!identityPattern.test(row.identity)||!refPattern.test(row.ref)||!thoughtTextSafe(row.text)||
          !Number.isSafeInteger(row.at)||row.at>now()||now()-row.at>=age||!phases.includes(row.phase)){
        remove();return null
      }
      if(!key)return null
      if(row.identity!==key){remove();return null}
      const context=boundedInstantContext(row.context,now(),row.ref)
      return {text:row.text,ref:row.ref,at:row.at,phase:row.phase,recoveryIdentity:key,...timing(row,now()),...focusLineage(row.lineage,context,row.at),...originProof(row),...(context.length?{context}:{})}
    }catch{return null}
  }
  // Only an explicit wish to keep thinking, not a second thought ledger.
  // It is independently clearable because think need not contain any text.
  const continuationFile=join(folder,'continuation.json')
  let continuationClearPending=false
  const clearContinuation=()=>{
    try{check(continuationFile);rmSync(continuationFile,{force:true});continuationClearPending=false;return true}
    catch{continuationClearPending=true;return false}
  }
  const continuationIdentity=()=>{
    try{const value=getContinuationIdentity();if(value===false){clearContinuation();return null}return identityPattern.test(String(value||''))?value:null}catch{return null}
  }
  const readContinuation=()=>{
    try{
      const key=continuationIdentity()
      if(continuationClearPending&&!clearContinuation())return null
      check(continuationFile);if(!existsSync(continuationFile))return null
      let row;try{row=JSON.parse(readFileSync(continuationFile,'utf8'))}catch{clearContinuation();return null}
      if(row?.version!==1||!identityPattern.test(row.identity)||!Number.isSafeInteger(row.at)||
        row.at>now()||now()-row.at>=age||!['motivation','solitude','experience'].includes(row.phase)){
        clearContinuation();return null
      }
      if(!key)return null
      if(row.identity!==key){clearContinuation();return null}
      return {at:row.at,phase:row.phase}
    }catch{return null}
  }
  const saveContinuation=(expected,phase)=>{
    try{
      if(!expected||continuationIdentity()!==expected||!['motivation','solitude','experience'].includes(phase))return false
      check(continuationFile);mkdirSync(folder,{recursive:true,mode:0o700});check(continuationFile)
      write(continuationFile,{version:1,identity:expected,at:now(),phase})
      continuationClearPending=false;return true
    }catch{return false}
  }
  const settleContinuation=expected=>Boolean(expected&&continuationIdentity()===expected&&clearContinuation())
  const historyPath=ref=>join(folder,'history-'+ref+'.json')
  const readHistory=ref=>{
    if(!refPattern.test(ref||''))return null
    const key=identity()
    if(!key||clearPending)return null
    try{
      const path=historyPath(ref);check(path)
      const row=JSON.parse(readFileSync(path,'utf8')),t=now()
      if(row?.identity!==key||row.ref!==ref||!thoughtTextSafe(row.text)||
        !Number.isSafeInteger(row.at)||row.at>t)return null
      if(t-row.at>=age){rmSync(path,{force:true});return null}
      return {text:row.text,at:row.at,expiresAt:row.at+age}
    }catch{return null}
  }
  const write=(path,row,{historical=false}={})=>{
    check(path)
    const tmp=join(folder,randomUUID()+'.tmp')
    try{
      writeFileSync(tmp,JSON.stringify(row)+'\n',{flag:'wx',mode:0o600,flush:true})
      if(historical)utimesSync(tmp,new Date(row.at),new Date(row.at))
      renameSync(tmp,path)
    }finally{rmSync(tmp,{force:true})}
  }
  // A valid new free-thinking response can end current attention without
  // explicitly requesting forgetting. Keep only the existing eligible record
  // at its original timestamp; never enable a pre-upgrade or expired record.
  const archiveCurrent=()=>{
    try{
      const current=read();if(!current||clearPending)return false
      const row=JSON.parse(readFileSync(file,'utf8'))
      if(row.historyEligible!==true||row.identity!==current.recoveryIdentity||row.ref!==current.ref||row.at!==current.at||row.text!==current.text)return false
      const {context:_,lineage:ignored,originProof:discarded,revisit:unused,...historical}=row
      write(historyPath(row.ref),historical,{historical:true})
      return true
    }catch{return false}
  }
  const save=(row,{archivePrevious=false,historyEligible=archivePrevious}={})=>{
    if(!row)return remove()
    try{
      const key=identity();if(!key)return false
      if(!thoughtTextSafe(row.text)||!refPattern.test(row.ref)||!Number.isSafeInteger(row.at))return false
      check();mkdirSync(folder,{recursive:true,mode:0o700});check()
      let previous=null
      if(archivePrevious&&!clearPending&&existsSync(file)){
        const prior=read()
        if(prior&&prior.recoveryIdentity===key&&prior.ref!==row.ref){
          const candidate=JSON.parse(readFileSync(file,'utf8'))
          if(candidate.historyEligible===true&&candidate.identity===key&&candidate.ref===prior.ref&&
            candidate.at===prior.at&&candidate.text===prior.text)previous=candidate
        }
      }
      const context=boundedInstantContext(row.context,now(),row.ref)
      write(file,{version:1,identity:key,text:row.text,ref:row.ref,at:row.at,phase:row.phase,...timing(row,now()),...focusLineage(row.lineage,context,row.at),...originProof(row),...(context.length?{context}:{}),...(historyEligible?{historyEligible:true}:{})})
      // The old management record retains only its own text, never a copy of
      // the active contextual chain (which would multiply private history).
      if(previous)try{const {context:_,lineage:ignored,originProof:discarded,revisit:unused,...historical}=previous;write(historyPath(previous.ref),historical,{historical:true})}catch{}

      clearPending=false;return true
    }catch{return false}
  }
  return {read,readHistory,save,remove,archiveCurrent,identity,clearPending:()=>clearPending,continuationIdentity,readContinuation,saveContinuation,settleContinuation}
}

// Management-only. Trace events identify candidates, never supply any text.
// Read at most the requested three historical originals through the same
// identity/expiry checks as the panorama. Missing evidence stays missing.
export function recentInstantThoughts(view,runs,readHistory,now=Date.now()){
  if(!['current','none','released'].includes(view?.state)||view.restartClearPending)return null
  const rows=[],excluded=new Set([view.ref]),refs=new Map()
  if(view.state==='current'){
    if(!Number.isSafeInteger(view.at)||view.at>now||typeof view.text!=='string'||!view.text.trim())return null
    rows.push({at:view.at,text:view.text,current:true})
  }
  for(const {thoughtFlow} of runs||[]){
    if(thoughtFlow?.incomplete||!Array.isArray(thoughtFlow?.events))continue
    for(const e of thoughtFlow.events){
      if(e?.type!=='context-evidence'||e.kind!=='instant-thought'||!refPattern.test(e.instantRef||''))continue
      if(e.code==='released')excluded.add(e.instantRef)
      if(e.code==='accepted'&&Number.isSafeInteger(e.at)&&e.at<=now)
        refs.set(e.instantRef,Math.min(refs.get(e.instantRef)??Infinity,e.at))
    }
  }
  const candidates=[...refs].filter(([ref])=>!excluded.has(ref)).sort((a,b)=>b[1]-a[1])
  for(const [ref] of candidates.slice(0,3)){
    if(rows.length===3)break
    const item=readHistory(ref)
    if(!item||!Number.isSafeInteger(item.expiresAt)||item.expiresAt<=now||
      !Number.isSafeInteger(item.at)||item.at>now||typeof item.text!=='string'||!item.text.trim()||
      rows.some(row=>row.text===item.text))continue
    rows.push({at:item.at,text:item.text,expiresAt:item.expiresAt})
  }
  return rows.sort((a,b)=>b.at-a.at)
}
