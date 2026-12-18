/**
 * 2.7.1-dev.9: cross-process Life decision admission, NOT a sender or a
 * replayable task queue. Keeps only a hashed account scope, opaque claim token,
 * state and timing. A crash / unknown execution outcome must NOT silently free
 * another process to decide or send: expired approved claims require offline review; pre-approval consideration may
 * be recovered only after the original process is confirmed dead and TTL elapsed.
 */
import {assertCheckpointAncestorsClear} from './cold-restore-fence.mjs'
import {createHash,randomUUID} from 'node:crypto'
import {lstatSync,readFileSync,writeFileSync,renameSync,openSync,fsyncSync,closeSync} from 'node:fs'
import {join} from 'node:path'
import {withLifeWillingnessLedgerLock} from './life-planner-atomic.mjs'

const FILE='life-willingness-admission.json',MAX=32_768,TTL=10*60_000
const SCOPE=/^[a-f0-9]{16}$/
const CHANNELS=new Set(['dm','comment','video','other'])
const RELEASES=new Set(['verified','delegated','not-sent','uncertain','unused-expired','model-deferred','seal-error','accepted-unverified','failed','recovered-consideration','recovered-unused'])
const keyFor=scope=>createHash('sha256').update('dsh-life-admission-v1\0'+scope).digest('hex').slice(0,32)
const uuid=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/.test(x)
const storageError=()=>({ok:false,reason:'life-admission-storage-unavailable'})
const statOrNull=path=>{try{return lstatSync(path)}catch(error){if(error?.code==='ENOENT')return null;throw error}}
function read(dataDir){
  const path=join(dataDir,FILE)
  const stat=statOrNull(path)
  if(!stat)return {version:1,claims:{},settled:{}}
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX)throw Error('life-admission-unsafe')
  const value=JSON.parse(readFileSync(path,'utf8'))
  if(value?.version!==1||!value.claims||!value.settled||Array.isArray(value.claims)||Array.isArray(value.settled)||
    typeof value.claims!=='object'||typeof value.settled!=='object'||Object.keys(value.claims).length>64||Object.keys(value.settled).length>64)throw Error('life-admission-invalid')
  for(const [key,c] of Object.entries(value.claims)){
    if(!/^[a-f0-9]{32}$/.test(key)||!uuid(c?.token)||!['considering','approved'].includes(c?.stage)||
      !Number.isSafeInteger(c.at)||!Number.isSafeInteger(c.until)||c.until<=c.at||
      !Number.isSafeInteger(c.pid)||c.pid<1||
      (c.used!==undefined&&typeof c.used!=='boolean'))throw Error('life-admission-invalid-claim')
  }
  for(const [key,at] of Object.entries(value.settled))if(!/^[a-f0-9]{32}$/.test(key)||!Number.isSafeInteger(at)||at<0)throw Error('life-admission-invalid-settled')
  if(value.releases!==undefined){
    if(!value.releases||Array.isArray(value.releases)||typeof value.releases!=='object'||Object.keys(value.releases).length>64)throw Error('life-admission-invalid-releases')
    for(const [key,r] of Object.entries(value.releases))if(!/^[a-f0-9]{32}$/.test(key)||!RELEASES.has(r?.reason)||
      !Number.isSafeInteger(r?.at)||r.at<0)throw Error('life-admission-invalid-release')
  }
  for(const c of Object.values(value.claims))if(c.channel!==undefined&&!CHANNELS.has(c.channel))throw Error('life-admission-invalid-channel')
  return value
}
function write(dataDir,row,{syncDirectory=process.platform==='win32'?null:fsyncSync}={}){
  const path=join(dataDir,FILE),tmp=path+'.'+process.pid+'.'+randomUUID()+'.tmp'
  const st=statOrNull(path)
  if(st&&(!st.isFile()||st.isSymbolicLink()))throw Error('life-admission-unsafe')
  const text=JSON.stringify(row,null,2)+'\n'
  if(Buffer.byteLength(text)>MAX)throw Error('life-admission-capacity')
  let fd
  try{
    fd=openSync(tmp,'wx',0o600)
    writeFileSync(fd,text)
    fsyncSync(fd)
  }finally{if(fd!==undefined)closeSync(fd)}
  renameSync(tmp,path)
  if(syncDirectory){
    let dirFd
    try{
      if(process.platform==='win32')syncDirectory(undefined)
      else{dirFd=openSync(dataDir,'r');syncDirectory(dirFd);closeSync(dirFd);dirFd=undefined}
    }catch{
      const unknown=new Error('life-admission-durability-unknown')
      unknown.code='LIFE_ADMISSION_DURABILITY_UNKNOWN'
      throw unknown
    }finally{if(dirFd!==undefined)try{closeSync(dirFd)}catch{}}
  }
}
const pidAlive=pid=>{try{process.kill(pid,0);return true}catch(error){return error?.code!=='ESRCH'}}
export function createLifeWillingnessAdmission({dataDir,now=Date.now,cooldownMs=0,syncDirectory=process.platform==='win32'?null:fsyncSync}={}){
  if(!dataDir)throw TypeError('life admission dataDir required')
  const operation=fn=>{
    try{
      const res=withLifeWillingnessLedgerLock(dataDir,fn,{now})
      return res?.ok===false?res:res
    }catch(error){return error?.code==='LIFE_ADMISSION_DURABILITY_UNKNOWN'?{ok:false,reason:'life-admission-durability-unknown'}:storageError()}
  }
  const recordRelease=(row,key,reason)=>{
    if(!RELEASES.has(reason))reason='uncertain'
    row.releases??={}
    row.releases[key]={at:now(),reason}
    row.releases=Object.fromEntries(Object.entries(row.releases).sort((a,b)=>b[1].at-a[1].at).slice(0,64))
  }
  function acquire(scope,{channel='other'}={}){
    if(!SCOPE.test(String(scope||''))||!CHANNELS.has(channel))return {ok:false,reason:'life-account-unavailable'}
    return operation(()=>{
      const row=read(dataDir),key=keyFor(scope),previous=row.claims[key]
      // A crashed *consideration* cannot have a platform proof: only an approved
      // record can authorize an action. After the full TTL and confirmed dead
      // PID, it is safe to recover this pre-approval phase atomically.
      // Used or legacy-unknown approved claims never expire into a new permission.
      const abandoned=Boolean(previous&&previous.stage==='considering'&&previous.until<=now()&&!pidAlive(previous.pid))
      // A new-version approved claim explicitly records whether its one-time
      // proof ever crossed the final verification boundary. An expired unused
      // proof can no longer authorize a send and is safe to release; used or
      // legacy-unknown claims remain fail-closed for offline review.
      const expiredUnusedApproval=Boolean(previous&&previous.stage==='approved'&&
        previous.until<=now()&&previous.used===false)
      const recovered=abandoned||expiredUnusedApproval
      if(previous&&!recovered)return {ok:false,reason:previous.until<=now()?'life-choice-review-required':'life-choice-in-progress',needsReview:previous.until<=now()}
      if(recovered){delete row.claims[key];recordRelease(row,key,abandoned?'recovered-consideration':'recovered-unused')}
      const last=Number(row.settled[key]||0)
      if(cooldownMs>0&&last>0&&now()>=last&&now()-last<cooldownMs)
        return {ok:false,reason:'life-cross-channel-rest',notBefore:last+cooldownMs}
      const token=randomUUID()
      row.claims[key]={token,stage:'considering',at:now(),until:now()+TTL,pid:process.pid,channel}
      write(dataDir,row,{syncDirectory})
      return {ok:true,token,until:now()+TTL,recoveredConsideration:abandoned,
        recoveredExpiredUnusedApproval:expiredUnusedApproval}
    })
  }
  function approve(scope,token){
    return operation(()=>{
      const row=read(dataDir),claim=row.claims[keyFor(scope)]
      if(!claim||claim.token!==token)return {ok:false,reason:'life-choice-claim-lost'}
      if(claim.until<=now())return {ok:false,reason:'life-choice-review-required'}
      // Repeated approval cannot erase the durable consumption proof (including legacy unknown).
      if(claim.stage==='considering'){claim.stage='approved';claim.used=false;write(dataDir,row,{syncDirectory})}
      return {ok:true,until:claim.until}
    })
  }
  function markUsed(scope,token){
    return operation(()=>{
      const row=read(dataDir),claim=row.claims[keyFor(scope)]
      if(!claim||claim.token!==token||claim.stage!=='approved'||claim.until<=now())
        return {ok:false,reason:'life-choice-review-required'}
      if(claim.used!==true){claim.used=true;write(dataDir,row,{syncDirectory})}
      return {ok:true}
    })
  }
  function check(scope,token){
    try{
      const claim=read(dataDir).claims[keyFor(scope)]
      return claim?.token===token&&claim.stage==='approved'&&claim.until>now()
    }catch{return false}
  }
  function settle(scope,token,{verified=false,reason='not-sent'}={}){
    return operation(()=>{
      const row=read(dataDir),key=keyFor(scope),claim=row.claims[key]
      if(!claim||claim.token!==token)return {ok:false,reason:'life-choice-claim-lost'}
      delete row.claims[key]
      recordRelease(row,key,reason)
      if(verified)row.settled[key]=now()
      // bounded per-account numeric cooldown; no UIDs or source texts
      const sorted=Object.entries(row.settled).sort((a,b)=>b[1]-a[1]).slice(0,64)
      row.settled=Object.fromEntries(sorted)
      write(dataDir,row,{syncDirectory})
      return {ok:true}
    })
  }
  function status(scope){
    if(!SCOPE.test(String(scope||'')))return {ok:false,reason:'life-account-unavailable'}
    try{
      const row=read(dataDir),claim=row.claims[keyFor(scope)]
      const release=row.releases?.[keyFor(scope)]
      const recoverable=Boolean(claim&&claim.until<=now()&&
        ((claim.stage==='approved'&&claim.used===false)||
         (claim.stage==='considering'&&!pidAlive(claim.pid))))
      return {ok:true,held:Boolean(claim),needsReview:Boolean(claim&&claim.until<=now()&&!recoverable),recoverable,
        stage:claim?.stage||'idle',ownerChannel:claim?.channel||'unknown',ownerProcessAlive:claim?pidAlive(claim.pid):null,
        lastReleaseReason:release?.reason||'none',lastReleaseAt:release?.at||0,
        used:claim?.used===true?true:claim?.used===false?false:null,
        at:claim?.at||0,expiresAt:claim?.until||0,ageMs:claim?Math.max(0,now()-claim.at):0,
        lastVerifiedAt:row.settled[keyFor(scope)]||0}
    }catch{return storageError()}
  }
  return {acquire,approve,markUsed,check,settle,status}
}
/** Read-only offline summary. Never exposes account scope or claim tokens. */
export function inspectLifeWillingnessAdmissionOffline({dataDir}={}){
  if(!dataDir)return {ok:false,reason:'life-admission-data-dir-required'}
  try{
    const row=read(dataDir)
    return {ok:true,claims:Object.values(row.claims).map(c=>({
      stage:c.stage,at:c.at,expiresAt:c.until,expired:c.until<=Date.now(),
      ownerProcessAlive:pidAlive(c.pid),used:c.used===true?true:c.used===false?false:null
    })),settledCount:Object.keys(row.settled).length}
  }catch{return storageError()}
}
/** Offline-only recovery, after all DSH instances have been stopped and the
 * administrator has checked the last unknown platform transaction. */
export function recoverLifeWillingnessOffline({dataDir,scope,allScopes=false,confirmedAllStopped=false,platformTransactionReviewed=false}={}){
  assertCheckpointAncestorsClear(dataDir)
  if(!dataDir||(!SCOPE.test(String(scope||''))&&allScopes!==true)||!confirmedAllStopped||!platformTransactionReviewed)
    return {ok:false,reason:'explicit-offline-review-required'}
  try{
    return withLifeWillingnessLedgerLock(dataDir,()=>{
      const row=read(dataDir)
      if(allScopes===true){
        const claims=Object.values(row.claims)
        if(claims.some(claim=>pidAlive(claim.pid)))return {ok:false,reason:'life-choice-owner-may-be-running'}
        const removed=claims.length
        row.claims={};write(dataDir,row)
        return {ok:true,removed:removed>0,removedCount:removed}
      }
      const key=keyFor(scope),claim=row.claims[key]
      if(!claim)return {ok:true,removed:false}
      if(pidAlive(claim.pid))return {ok:false,reason:'life-choice-owner-may-be-running'}
      delete row.claims[key];write(dataDir,row)
      return {ok:true,removed:true,removedCount:1}
    })
  }catch{return storageError()}
}
