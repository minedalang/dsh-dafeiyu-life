// A single local restart checkpoint, never a memory/diagnostic/export record.
import {existsSync,lstatSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs'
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
  const check=()=>{
    validateLocalDataPath(folder,{allowMissing:true})
    if(existsSync(folder)&&!lstatSync(folder).isDirectory())throw Error('invalid recovery directory')
    const s=storagePathEntry(file);if(s&&(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>16000))throw Error('invalid recovery file')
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
  const save=row=>{
    if(!row)return remove()
    try{
      const key=identity();if(!key)return false
      if(!thoughtTextSafe(row.text)||!refPattern.test(row.ref)||!Number.isSafeInteger(row.at))return false
      check();mkdirSync(folder,{recursive:true,mode:0o700});check()
      const tmp=join(folder,randomUUID()+'.tmp')
      try{writeFileSync(tmp,JSON.stringify({version:1,identity:key,text:row.text,ref:row.ref,at:row.at,phase:row.phase})+'\n',{flag:'wx',mode:0o600,flush:true});renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}
      clearPending=false;return true
    }catch{return false}
  }
  return {read,save,remove,identity,clearPending:()=>clearPending}
}
