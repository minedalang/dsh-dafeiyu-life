// Current restart recovery and superseded text for local management only.
import {existsSync,lstatSync,mkdirSync,readFileSync,renameSync,rmSync,utimesSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {validateLocalDataPath,storagePathEntry} from './storage-location.mjs'
import {RUNTIME_LOG_RETENTION} from './runtime-log-retention.mjs'
import {thoughtTextSafe} from './life-opportunities.mjs'

const age=RUNTIME_LOG_RETENTION.traceDays*86400000
const refPattern=/^[a-f0-9]{16}$/
const identityPattern=/^[a-f0-9]{64}$/
export function createInstantThoughtRecovery({dataDir,getIdentity=()=>null,now=Date.now}){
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
          !Number.isSafeInteger(row.at)||row.at>now()||now()-row.at>=age||!['choice','motivation','solitude','episode-choice','experience'].includes(row.phase)){
        remove();return null
      }
      if(!key)return null
      if(row.identity!==key){remove();return null}
      return {text:row.text,ref:row.ref,at:row.at,phase:row.phase,recoveryIdentity:key}
    }catch{return null}
  }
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
      write(file,{version:1,identity:key,text:row.text,ref:row.ref,at:row.at,phase:row.phase,...(historyEligible?{historyEligible:true}:{})})
      if(previous)try{write(historyPath(previous.ref),previous,{historical:true})}catch{}

      clearPending=false;return true
    }catch{return false}
  }
  return {read,readHistory,save,remove,identity,clearPending:()=>clearPending}
}
