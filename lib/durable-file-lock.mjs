/** Cross-process short JSON transaction lock. Never delete a live writer's lock. */
import {linkSync,closeSync,openSync,readFileSync,lstatSync,unlinkSync,writeFileSync,renameSync,fsyncSync} from 'node:fs'
import {randomBytes,randomUUID} from 'node:crypto'
import {dirname} from 'node:path'
import {instanceEnvironment,instanceIdentity,inspectInstanceLease} from './instance-lease-evidence.mjs'

const ownerAlive=pid=>{
  if(!Number.isSafeInteger(pid)||pid<=0)return true // Unknown owner: fail closed.
  try{process.kill(pid,0);return true}
  catch(e){return e?.code!=='ESRCH'} // EACCES/EPERM/Windows ambiguity: fail closed.
}
const busyError=()=>{const busy=Error('durable_ledger_busy');busy.code='LEDGER_BUSY';return busy}
// Publish only a complete record. A crash can strand the random staging
// name, never a half-written lease at the shared path. Node and Python
// use the same exclusive hard link on local NTFS/POSIX storage.
function publishOwner(file,row){
  const tmp=file+'.'+randomUUID()+'.tmp'
  const fd=openSync(tmp,'wx',0o600)
  try{
    writeFileSync(fd,JSON.stringify(row))
    linkSync(tmp,file)
    return fd
  }catch(error){closeSync(fd);throw error}
  finally{try{unlinkSync(tmp)}catch{}}
}
function abandoned(file,legacyPid,now,staleMs){
  try{
    const st=lstatSync(file)
    if(!st.isFile()||st.isSymbolicLink()||st.size>4096)return
    const raw=readFileSync(file,'utf8')
    // Legacy writers created empty placeholders. Never infer expiry
    // of a populated/live owner from a wall clock alone.
    if(!raw&&now()-st.mtimeMs>Math.max(30000,staleMs))
      return 'empty:'+[st.dev,st.ino,st.ctimeMs,st.mtimeMs].join(':')
    if(legacyPid===true&&/^[1-9]\d*\s*$/.test(raw)&&!ownerAlive(Number(raw)))return raw
    const row=JSON.parse(raw)
    if(legacyPid==='todo'&&Object.keys(row).sort().join(',')==='at,pid'&&
       Number.isSafeInteger(row.at)&&row.at>0&&!ownerAlive(row.pid))return raw
    if(!/^[a-f0-9]{32}$/.test(row?.token)||typeof row.token!=='string'||!Number.isFinite(row.at))return
    if(row.identity?inspectInstanceLease(file).dead:!ownerAlive(row.pid))return raw
  }catch{}
}
function claimLock(file,token,now,staleMs,depth=0,legacyPid=false){
  const claim=()=>publishOwner(file,{pid:process.pid,token,at:now(),identity:instanceIdentity(instanceEnvironment())||undefined})
  try{return claim()}catch(e){if(e?.code!=='EEXIST')throw e}
  const seen=abandoned(file,legacyPid,now,staleMs)
  if(!seen||depth>=12)throw busyError()
  const guard=file+'.reclaim',key=randomBytes(16).toString('hex')
  const fd=claimLock(guard,key,now,staleMs,depth+1)
  try{
    if(abandoned(file,legacyPid,now,staleMs)===seen)unlinkSync(file)
    try{return claim()}catch(e){if(e?.code==='EEXIST')throw busyError();throw e}
  }finally{releaseLock(guard,key,fd)}
}
function releaseLock(file,token,fd){
  closeSync(fd)
  try{const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink())return;const current=JSON.parse(readFileSync(file,'utf8'));if(current.token===token)unlinkSync(file)}catch{}
}
// For existing asynchronous owners with several exit paths. The release
// capability is single-use and cannot remove a replacement writer.
export function reserveWriter(file,{legacyPid=false}={}){
  const token=randomBytes(16).toString('hex')
  const fd=claimLock(file,token,Date.now,30000,0,legacyPid)
  let held=true
  return ()=>{if(held){held=false;releaseLock(file,token,fd)}}
}
export function writerBusy(file){
  try{lstatSync(file);return !abandoned(file,false,Date.now,30000)}
  catch(e){return e.code!=='ENOENT'}
}
export function withDurableFileLock(file,fn,{now=Date.now,staleMs=30_000}={}){
  const token=randomBytes(16).toString('hex'),fd=claimLock(file,token,now,staleMs)
  try{return fn()}
  finally{releaseLock(file,token,fd)}
}
/** Async counterpart for a single durable ledger. The lock remains held until
 * the awaited transaction settles; bounded waiting is opt-in. */
export async function withDurableFileLockAsync(file,fn,{now=Date.now,staleMs=30_000,waitMs=0,retryMs=25}={}){
  if(typeof fn!=='function')throw TypeError('durable lock callback required')
  const token=randomBytes(16).toString('hex'),wait=Math.max(0,Math.min(60_000,Number(waitMs)||0)),pause=Math.max(10,Math.min(250,Number(retryMs)||25))
  const deadline=performance.now()+wait
  let fd
  for(;;){
    try{fd=claimLock(file,token,now,staleMs);break}
    catch(error){
      if(error?.code!=='LEDGER_BUSY'||performance.now()>=deadline)throw error
      await new Promise(resolve=>setTimeout(resolve,pause))
    }
  }
  try{return await fn()}
  finally{releaseLock(file,token,fd)}
}

// Same exclusive file and reclaim guard as earlier releases. Instance
// reservations also keep reboot observations for legacy owners. A second guarded layer
// permits recovery of an abandoned reclaim guard without racing another
// reclaimer. Bound the exceptional recursion; ordinary ledger locks unchanged.
function claimInstance(file,token,report,depth=0){
  const claim=()=>publishOwner(file,{pid:process.pid,token,at:Date.now(),identity:instanceIdentity(instanceEnvironment())||undefined})
  try{return claim()}catch(error){if(error?.code!=='EEXIST')throw error}
  const inspect=()=>{
    const result=inspectInstanceLease(file,{guard:depth>0,record:writeDurableCheckpoint})
    if(!result.dead&&['invalid-lock','guard-unconfirmed'].includes(result.diagnostic.reason)){
      const fingerprint=abandoned(file,false,Date.now,30000)
      if(fingerprint?.startsWith('empty:'))
        return {dead:true,fingerprint,diagnostic:{...result.diagnostic,reason:'legacy-empty-placeholder'}}
    }
    return result
  }
  const seen=inspect()
  report[depth===0?'lock':depth===1?'reclaim':'reclaimRecovery']=seen.diagnostic
  if(seen.dead&&depth>=12)report.reclaimRecovery.reason='reclaim-depth-limit'
  if(seen.dead&&depth<12){
    const guard=file+'.reclaim',guardToken=randomBytes(16).toString('hex')
    const guardFd=claimInstance(guard,guardToken,report,depth+1)
    try{
      const current=inspect()
      if(current.dead&&current.fingerprint===seen.fingerprint){
        unlinkSync(file)
        report.recovered??=[]
        report.recovered.push({kind:depth===0?'lock':'reclaim',reason:current.diagnostic.reason})
      }
    }finally{releaseLock(guard,guardToken,guardFd)}
  }
  try{return claim()}catch(e){
    if(e?.code==='EEXIST'){const error=busyError();error.instanceDiagnostic=report;throw error}
    throw e
  }
}

/** Process-lifetime reservation. Do not release on plugin disposal: asynchronous
 * work may still be settling. A later process may reclaim only a verified dead
 * owner using serialized reclaim; kernel instance facts supplement PID checks.
 * Close the descriptor immediately (Windows must not pin the parent directory).
 */
export function retainDurableFileLockForProcess(file){
  reserveDurableInstanceLease(file)
}

/** A private, exact-owner release capability for a shared instance. The
 * descriptor is closed immediately; only the holder of this closure may
 * release, and only after its runtime has actually stopped. Same PID alone
 * is never a receipt. The ordinary ledger APIs remain unchanged. */
export function reserveDurableInstanceLease(file){
  const token=randomBytes(16).toString('hex'),report={}
  let fd
  try{fd=claimInstance(file,token,report)}catch(error){
    // Observe a legacy guard alongside a blocked primary lease so a single
    // proven reboot can recover both. This does not acquire or remove it.
    if(error.code==='LEDGER_BUSY'&&!report.reclaim){
      const guard=inspectInstanceLease(file+'.reclaim',{guard:true,record:writeDurableCheckpoint})
      if(guard.diagnostic.reason!=='missing-lock')report.pendingGuard=guard.diagnostic
    }
    if(!error.instanceDiagnostic)error.instanceDiagnostic=report
    throw error
  }
  closeSync(fd)
  let released=false
  const isCurrent=()=>{
    if(released)return false
    try{
      const st=lstatSync(file)
      if(!st.isFile()||st.isSymbolicLink()||st.size>4096)return false
      const row=JSON.parse(readFileSync(file,'utf8'))
      return row.pid===process.pid&&row.token===token
    }catch{return false}
  }
  const release=()=>{
    if(released)return true
    try{if(!isCurrent())return false;unlinkSync(file);released=true;return true}catch{return false}
  }
  // Exact same token as the existing instance lease; never infer ownership
  // from PID alone or a caller-provided boolean.
  release.isCurrent=isCurrent
  release.recovery=report.recovered||[]
  return release
}

/** Atomic checkpoint for existing JSON ledgers; the caller owns serialization.
 * A directory flush failure after replacement is NOT a pre-write rejection.
 * Let a caching caller retain the visible next snapshot and retry its flush. */
export function writeDurableCheckpoint(file,content){
  const tmp=file+'.'+randomUUID()+'.tmp'
  let fd=null,owned=false,replaced=false
  try{
    fd=openSync(tmp,'wx',0o600);owned=true
    writeFileSync(fd,content);fsyncSync(fd);closeSync(fd);fd=null
    renameSync(tmp,file);replaced=true
    if(process.platform!=='win32'){
      const directory=openSync(dirname(file),'r')
      try{fsyncSync(directory)}finally{closeSync(directory)}
    }
  }catch(error){
    if(replaced)error.checkpointReplaced=true
    throw error
  }finally{
    if(fd!==null)try{closeSync(fd)}catch{}
    if(owned&&!replaced)try{unlinkSync(tmp)}catch{}
  }
}

/** Reconfirm an existing snapshot under its caller-owned ledger lock. No
 * additional rename or serialization: a visible replacement may still need
 * its file and containing directory flushed. */
export function confirmDurableCheckpoint(file){
  const st=lstatSync(file)
  if(!st.isFile()||st.isSymbolicLink())throw Error('durable_checkpoint_unsafe')
  const fd=openSync(file,'r+');try{fsyncSync(fd)}finally{closeSync(fd)}
  if(process.platform!=='win32'){
    const directory=openSync(dirname(file),'r');try{fsyncSync(directory)}finally{closeSync(directory)}
  }
}
