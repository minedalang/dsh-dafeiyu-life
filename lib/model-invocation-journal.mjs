/** Local, account-scoped diagnostic journal for Host model calls only.
 * No prompts, replies, platform UIDs, raw errors, tokens or credentials are saved.
 * The retained rows are not a complete provider billing ledger.
 * All failures in telemetry are swallowed: diagnostics never break a model call.
 */
import {existsSync,lstatSync,mkdirSync,openSync,closeSync,writeSync,readFileSync,renameSync,constants as fsConstants} from 'node:fs'
import {join} from 'node:path'
import {modelFailureEvidence} from './model-failure-diagnostics.mjs'
import {dayKey} from './state.mjs'
import {withRuntimeLogLock} from './runtime-log-retention.mjs'

const ACCOUNT=/^[a-f0-9]{16}$/
const SAFE=/^[A-Za-z0-9._-]{1,72}$/
const MAX_FILE=512*1024
const MAX_READ=100
const failureCategory=error=>{
  const category=modelFailureEvidence(error).category
  return category==='upstream-gateway'?'gateway-or-upstream':
    ['invalid-request','rate-limited','authentication','timeout','network'].includes(category)?category:'model-error'
}
const safeFile=p=>{
  const s=lstatSync(p,{throwIfNoEntry:false})
  if(!s)return false
  if(!s.isFile()||s.isSymbolicLink()||s.size>2*1024*1024)throw Error('unsafe model journal file')
  return true
}

export function createModelInvocationJournal({dataDir,getAccountTag,now=Date.now}={}){
  if(!dataDir||typeof getAccountTag!=='function')throw TypeError('model journal requires local dataDir and account scope')
  const paths=()=>{
    const account=String(getAccountTag()||'')
    if(!ACCOUNT.test(account))return null
    const dir=join(dataDir,'model-invocations')
    if(existsSync(dir)){
      const s=lstatSync(dir)
      if(!s.isDirectory()||s.isSymbolicLink())return null
    }else mkdirSync(dir,{recursive:true,mode:0o700})
    const current=join(dir,account+'.jsonl'),previous=current+'.old'
    safeFile(current);safeFile(previous)
    return {current,previous}
  }
  function record({scene='unknown',provider='',model='',durationMs=0,error=null,at=now(),trigger='host',expectedScope,reasoningEffort,purpose,admitted}={}){
    try{return withRuntimeLogLock(dataDir,()=>{
      if(expectedScope!==undefined&&String(expectedScope)!==String(getAccountTag()||''))return false
      const files=paths()
      if(!files)return false
      const date=new Date(at)
      if(!Number.isFinite(date.getTime()))return false
      const ms=Number(durationMs)
      const row={at:date.toISOString(),scene:SAFE.test(scene)?scene:'other',
        trigger:SAFE.test(trigger)?trigger:'host',provider:SAFE.test(provider)?provider:'unavailable',
        model:SAFE.test(model)?model:'unavailable',durationMs:Number.isFinite(ms)?Math.max(0,Math.min(1_800_000,Math.floor(ms))):0,
        result:error?'failed':'completed',errorKind:error?failureCategory(error):'',
        tokenUsage:'not-reported',coverage:'host-model-call'}
      if(error){
        const evidence=modelFailureEvidence(error)
        row.failureEvidence={category:evidence.category,httpStatus:evidence.httpStatus,hostCode:evidence.hostCode,
          transportCode:evidence.transportCode,providerErrorType:evidence.providerErrorType,requestId:evidence.requestId}
      }
      if(['social-decision','expression-review'].includes(purpose))row.purpose=purpose
      if(typeof admitted==='boolean')row.admitted=admitted
      if(reasoningEffort===null)row.reasoningEffort=null
      else if(typeof reasoningEffort==='string'&&SAFE.test(reasoningEffort))row.reasoningEffort=reasoningEffort
      // Rotate at a bounded size; keep at most two files for each verified account.
      // Never follow symlinks at either path. In a cross-process rotation race,
      // losing diagnostic lines is preferable to changing model-call behavior.
      if(safeFile(files.current)&&lstatSync(files.current).size>=MAX_FILE){
        safeFile(files.previous)
        renameSync(files.current,files.previous)
      }
      const flags=fsConstants.O_WRONLY|fsConstants.O_CREAT|fsConstants.O_APPEND|(fsConstants.O_NOFOLLOW||0)
      const fd=openSync(files.current,flags,0o600)
      try{writeSync(fd,JSON.stringify(row)+'\n')}finally{closeSync(fd)}
      return true
    })}catch{return false}
  }
  function readRows(){
    const files=paths()
    if(!files)return null
      const lines=[]
      for(const filename of [files.previous,files.current]){
        if(!safeFile(filename))continue
        for(const line of readFileSync(filename,'utf8').split('\n')){
          if(!line)continue
          try{
            const row=JSON.parse(line)
            if(row?.coverage==='host-model-call'&&['completed','failed'].includes(row.result))lines.push(row)
          }catch{}
        }
      }
      return lines
  }
  function recent(limit=40){
    try{return (readRows()||[]).slice(-Math.max(1,Math.min(MAX_READ,Math.floor(Number(limit)||40))))}catch{return []}
  }
  function dailySummary(){
    try{
      const rows=readRows(),date=dayKey(new Date(now()))
      if(!rows)return {available:false,date}
      const out={available:true,date,coverage:'retained-journal',total:0,completed:0,failed:0,notAdmitted:0,admissionUnknown:0,
        behaviorDecision:0,dm:0,comment:0,otherInteraction:0,professional:0,socialDecision:0,expressionReview:0,untypedInteraction:0}
      for(const row of rows){
        const at=new Date(row.at);if(!Number.isFinite(at.getTime())||dayKey(at)!==date)continue
        out.total++;out[row.result]++
        if(row.admitted===false)out.notAdmitted++;else if(row.admitted!==true)out.admissionUnknown++
        if(row.scene==='behaviorDecision')out.behaviorDecision++
        else if(['interaction','ownerDmAgent'].includes(row.scene)){
          out[row.trigger==='incoming-dm'?'dm':row.trigger==='incoming-comment'?'comment':'otherInteraction']++
          if(row.purpose==='social-decision')out.socialDecision++
          else if(row.purpose==='expression-review')out.expressionReview++
          else out.untypedInteraction++
        }else out.professional++
      }
      return out
    }catch{return {available:false}}
  }
  return {record,recent,dailySummary}
}
