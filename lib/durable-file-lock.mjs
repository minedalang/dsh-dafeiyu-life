/** Cross-process short JSON transaction lock. Never delete a live writer's lock. */
import {closeSync,openSync,readFileSync,lstatSync,unlinkSync,writeFileSync,renameSync,fsyncSync} from 'node:fs'
import {randomBytes,randomUUID} from 'node:crypto'
import {dirname} from 'node:path'

const ownerAlive=pid=>{
  if(!Number.isSafeInteger(pid)||pid<=0)return true // Unknown owner: fail closed.
  try{process.kill(pid,0);return true}
  catch(e){return e?.code!=='ESRCH'} // EACCES/EPERM/Windows ambiguity: fail closed.
}
const busyError=()=>{const busy=Error('durable_ledger_busy');busy.code='LEDGER_BUSY';return busy}
function claimLock(file,token,now,staleMs){
  const claim=()=>{
    const fd=openSync(file,'wx',0o600)
    try{writeFileSync(fd,JSON.stringify({pid:process.pid,token,at:now()}))}
    catch(e){closeSync(fd);try{unlinkSync(file)}catch{};throw e}
    return fd
  }
  try{return claim()}
  catch(e){
    if(e?.code!=='EEXIST')throw e
    let stale=false,owner=null
    try{
      const st=lstatSync(file)
      if(st.isFile()&&!st.isSymbolicLink()&&now()-st.mtimeMs>staleMs){
        const raw=readFileSync(file,'utf8')
        owner=JSON.parse(raw)
        stale=typeof owner?.token==='string'&&/^[a-f0-9]{32}$/.test(owner.token)&&!ownerAlive(owner.pid)
      }
    }catch{} // Corruption does not authorize removal.
    if(stale){
      // Serialize stale-lock removal across Node and Python. A normal claimant
      // may win the newly vacant lock; no second reclaimer can delete it.
      // A crashed reclaim guard is deliberately not auto-removed.
      const guard=file+'.reclaim'
      let reclaimFd
      try{reclaimFd=openSync(guard,'wx',0o600)}catch{throw busyError()}
      try{
        const st=lstatSync(file)
        if(st.isFile()&&!st.isSymbolicLink()&&now()-st.mtimeMs>staleMs){
          const recheck=JSON.parse(readFileSync(file,'utf8'))
          if(recheck.token===owner.token&&!ownerAlive(recheck.pid))unlinkSync(file)
        }
      }catch{}finally{closeSync(reclaimFd);try{unlinkSync(guard)}catch{}}
    }
    try{return claim()}
    catch(e2){if(e2?.code==='EEXIST')throw busyError();throw e2}
  }
}
function releaseLock(file,token,fd){
  closeSync(fd)
  try{const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink())return;const current=JSON.parse(readFileSync(file,'utf8'));if(current.token===token)unlinkSync(file)}catch{}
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
  const deadline=Date.now()+wait
  let fd
  for(;;){
    try{fd=claimLock(file,token,now,staleMs);break}
    catch(error){
      if(error?.code!=='LEDGER_BUSY'||Date.now()>=deadline)throw error
      await new Promise(resolve=>setTimeout(resolve,pause))
    }
  }
  try{return await fn()}
  finally{releaseLock(file,token,fd)}
}

/** Process-lifetime reservation. Do not release on plugin disposal: asynchronous
 * work may still be settling. A later process may reclaim only a verified dead
 * PID using the same serialized reclaim protocol as the short ledger locks.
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
  const token=randomBytes(16).toString('hex'),fd=claimLock(file,token,Date.now,0)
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
