import {withDurableFileLock} from './durable-file-lock.mjs'
/**
 * Life Planner local-disk coordination (all accounts share one daily model
 * budget). These directories are atomic on the same NTFS/POSIX filesystem.
 * They are NOT distributed locks for a network filesystem. A process crash
 * leaves a claim in place: never unlock by age or refund quota. Recovery of the
 * budget writer additionally requires the run lease and a verified snapshot.
 * A read-only visual lease is also recoverable when its owner PID is proven dead.
 * No UID, account tag, prompt, task ID or other private value is written here.
 */
import {assertColdRestoreClear} from './cold-restore-fence.mjs'
import {randomUUID,createHash} from 'node:crypto'
import {closeSync,existsSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,renameSync,rmdirSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

const NAME=/^(?:autonomous-planner-(?:ledger|run|run-recovery)|life-agent-events-ledger|life-opportunities-ledger|life-willingness-ledger|private-conversation-buffer)\.lock$/
const VIDEO_VISUAL_LOCK=/^life-video-visual-[a-f0-9]{32}\.lock$/
const readStat=p=>{try{return lstatSync(p)}catch(e){if(e?.code==='ENOENT')return null;throw e}}
const safeDirectory=p=>{const st=readStat(p);if(!st||!st.isDirectory()||st.isSymbolicLink())throw Error('planner-storage-unsafe')}
const alive=pid=>{
  if(!Number.isSafeInteger(pid)||pid<1)return true
  try{process.kill(pid,0);return true}catch(e){return e?.code!=='ESRCH'}
}
function inspectClaim(dir,name){
  const path=join(dir,name)
  const stat=readStat(path)
  if(!stat)return {held:false,needsReview:false}
  if(!stat.isDirectory()||stat.isSymbolicLink())return {held:true,needsReview:true,reason:'unsafe-lock-path'}
  try{
    const claim=join(path,'owner.json'),file=readStat(claim)
    if(!file?.isFile()||file.isSymbolicLink()||file.size>512)throw Error('bad-claim')
    const row=JSON.parse(readFileSync(claim,'utf8'))
    if(row?.version!==1||row.kind!==name||typeof row.token!=='string'||
      !/^[0-9a-f-]{36}$/.test(row.token)||!Number.isSafeInteger(row.pid)||row.pid<1||
      !Number.isSafeInteger(row.at)||row.at<=0)throw Error('bad-claim')
    const ownerAlive=alive(row.pid)
    return {held:true,needsReview:!ownerAlive,ownerAlive,since:row.at,
      ...(name==='autonomous-planner-ledger.lock'&&row.purpose==='local-journal'?{localJournal:true}:{})}
  }catch{return {held:true,needsReview:true,reason:'incomplete-claim'}}
}
// A concurrent process can observe the run-lock directory between mkdir()
// and publication of owner.json (especially on NTFS). During that short
// initialization window the safe outcome is "busy", not "manual review".
// This never releases a lock or admits another model call.
function runClaimStillInitializing(dir){
  try{
    const path=join(dir,'autonomous-planner-run.lock'),stat=readStat(path)
    if(!stat?.isDirectory()||stat.isSymbolicLink()||
      Math.abs(Date.now()-stat.mtimeMs)>2000)return false
    const entries=readdirSync(path)
    if(entries.length===0)return true
    if(entries.length!==1||entries[0]!=='owner.json')return false
    const owner=readStat(join(path,'owner.json'))
    if(!owner?.isFile()||owner.isSymbolicLink()||owner.size>512)return false
    if(owner.size===0)return true
    // A claim may become complete between the first failed inspection and
    // this read; valid LIVE ownership is an ordinary collision, not corruption.
    const data=readFileSync(join(path,'owner.json'),'utf8')
    try{
      const row=JSON.parse(data)
      return row.version===1&&row.kind==='autonomous-planner-run.lock'&&
        /^[0-9a-f-]{36}$/.test(row.token)&&Number.isSafeInteger(row.pid)&&
        row.pid>0&&Number.isSafeInteger(row.at)&&row.at>0&&alive(row.pid)
    }catch{
      // Only genuinely unfinished JSON can be temporary. Non-JSON junk is
      // immediately review-required even if its file was created just now.
      return data.startsWith('{')&&!data.trimEnd().endsWith('}')
    }
  }catch{return false}
}
// All new owners publish a nonempty directory in one rename. Recovery
// only serializes abandoned metadata, never the model or a ledger update.
function retire(path){
  const moved=path+'.retired-'+randomUUID()
  renameSync(path,moved)
  try{if(readStat(join(moved,'owner.json')))unlinkSync(join(moved,'owner.json'));rmdirSync(moved)}catch{}
}
function recoverWriter(dir,name){
  const path=join(dir,name),file=join(path,'owner.json')
  const dead=()=>{
    const seen=inspectClaim(dir,name)
    if(!seen.held||seen.reason==='unsafe-lock-path')return false
    const entries=readdirSync(path)
    if(!entries.length)return Date.now()-readStat(path).mtimeMs>30000
    if(entries.length!==1||entries[0]!=='owner.json')return false
    const st=readStat(file)
    if(!st?.isFile()||st.isSymbolicLink()||st.nlink!==1)return false
    if(!st.size)return Date.now()-st.mtimeMs>30000
    return seen.ownerAlive===false&&(name!=='autonomous-planner-ledger.lock'||seen.localJournal)&&name!=='autonomous-planner-run.lock'
  }
  try{
    if(!dead())return
    if(name==='autonomous-planner-ledger.lock'){
      const guard=claim(dir,'autonomous-planner-run-recovery.lock',Date.now)
      if(!guard.ok)return
      try{assertColdRestoreClear(dir);if(dead())retire(path)}finally{release(guard)}
      return
    }
    withDurableFileLock(join(dir,'.life-writer-recovery.lock'),()=>{
      assertColdRestoreClear(dir)
      if(dead())retire(path)
    })
  }catch{} // A competitor may have acquired the lease. Check again below.
}
function claim(dir,name,now,purpose){
  if(!NAME.test(name)&&!VIDEO_VISUAL_LOCK.test(name))throw TypeError('invalid planner lock type')
  mkdirSync(dir,{recursive:true,mode:0o700});safeDirectory(dir)
  const path=join(dir,name),busy=()=>{return {ok:false,reason:name==='autonomous-planner-run-recovery.lock'?'planner-recovery-in-progress':name.endsWith('run.lock')?'planner-already-running':name.startsWith('life-agent')?'life-event-ledger-busy':name.startsWith('life-opportunities')?'life-opportunities-ledger-busy':'planner-ledger-busy'}}
  if(readStat(path))recoverWriter(dir,name)
  if(readStat(path))return busy()
  const token=randomUUID(),tmp=path+'.stage-'+token,staged=join(tmp,'owner.json')
  mkdirSync(tmp,{mode:0o700})
  try{
    const fd=openSync(staged,'wx',0o600)
    try{writeFileSync(fd,JSON.stringify({version:1,kind:name,token,pid:process.pid,at:now(),purpose})+'\n');fsyncSync(fd)}finally{closeSync(fd)}
    if(readStat(path))return busy()
    try{renameSync(tmp,path)}catch(e){if(readStat(path))return busy();throw e}
    return {ok:true,token,path,owner:join(path,'owner.json')}
  }finally{try{unlinkSync(staged);rmdirSync(tmp)}catch{}}
}
function release(lock){
  if(!lock?.ok)return false
  const st=readStat(lock.owner)
  if(!st?.isFile()||st.isSymbolicLink()||st.size>512)return false
  try{
    const row=JSON.parse(readFileSync(lock.owner,'utf8'))
    if(row.token!==lock.token||row.pid!==process.pid)return false
    if(readdirSync(lock.path).join()!=='owner.json')return false
    retire(lock.path)
    return true
  }catch{return false}
}
// These two callers share the same mutex. A local journal can be used
// before the first Life budget exists, so mark it before publication.
export function withLocalJournalLock(dataDir,fn,{now=Date.now}={}){
  return ledgerTransaction(dataDir,fn,now,'local-journal')
}
export function withPlannerLedgerLock(dataDir,fn,{now=Date.now}={}){
  return ledgerTransaction(dataDir,fn,now)
}
function ledgerTransaction(dataDir,fn,now,purpose){
  const lock=claim(dataDir,'autonomous-planner-ledger.lock',now,purpose)
  if(!lock.ok)return {ok:false,reason:lock.reason}
  try{return fn()}finally{if(!release(lock))throw Error('planner-ledger-release-failed')}
}
export function withLifeEventLedgerLock(dataDir,fn,{now=Date.now}={}){
  const lock=claim(dataDir,'life-agent-events-ledger.lock',now)
  if(!lock.ok)return {ok:false,reason:lock.reason}
  try{return fn()}finally{if(!release(lock))throw Error('life-event-ledger-release-failed')}
}
// Existing account-scoped life-opportunities JSON is a single writer's state
// snapshot. This short lock serializes its read/check/write transactions across
// DSH processes without changing the v1 ledger or introducing another fact source.
/**
 * A per-account/per-BV *execution* mutex, not a memory fact or a read quota.
 * Hold it through the real frame sampling AND the verified ledger receipt.
 * A competing process must defer; it never silently treats contention as a
 * voluntary Life refusal. No raw account, title, BV or model output on disk.
 * Only a read-only visual lease from a demonstrably dead PID can recover.
 */
export async function withLifeVideoVisualLease(dataDir,{accountTag,bvid}={},fn){
  if(!/^[a-f0-9]{16}$/.test(String(accountTag||''))||
     !/^BV[0-9A-Za-z]{10}$/.test(String(bvid||''))||typeof fn!=='function')
    return {ok:false,reason:'video-visual-lease-invalid'}
  const name='life-video-visual-'+createHash('sha256').update(accountTag+'\0'+bvid).digest('hex').slice(0,32)+'.lock'
  let lock
  try{
    lock=claim(dataDir,name,Date.now)
    if(!lock.ok)return {ok:false,reason:seenReason(dataDir,name)}
  }catch{return {ok:false,reason:'video-visual-lease-review-required'}}
  try{return await fn()}
  catch{return {ok:false,reason:'video-visual-read-failed'}}
  finally{if(!release(lock))throw Error('video-visual-lease-release-failed')}
}
function seenReason(dir,name){
  const info=inspectClaim(dir,name)
  return info.held&&(info.ownerAlive===true||
    (info.reason==='incomplete-claim'&&(()=>{try{return Date.now()-lstatSync(join(dir,name)).mtimeMs<2000}catch{return false}})()))
    ?'video-visual-busy':'video-visual-lease-review-required'
}
export function withLifeOpportunityLedgerLock(dataDir,fn,{now=Date.now}={}){
  const lock=claim(dataDir,'life-opportunities-ledger.lock',now)
  if(!lock.ok)return {ok:false,reason:lock.reason}
  try{return fn()}finally{if(!release(lock))throw Error('life-opportunities-ledger-release-failed')}
}
/** Short, cross-process transaction lock around the private DM buffer JSON.
 * Never hold it while an AI request or asynchronous memory write is in flight.
 * Dead writers are recovered independently of pending business receipts. */
export function withPrivateConversationBufferLock(dataDir,fn,{now=Date.now}={}){
  const lock=claim(dataDir,'private-conversation-buffer.lock',now)
  if(!lock.ok)return {ok:false,reason:'private-conversation-buffer-busy'}
  try{return fn()}finally{if(!release(lock))throw Error('private-conversation-buffer-release-failed')}
}

/**
 * A dead former process cannot be executing the old planner run. Recover ONLY
 * that run's scheduling lease, never account admission, a send transaction, a
 * pending action, or any short ledger writer lock. Do not infer death from age.
 *
 * A separate atomic recovery claim serializes multiple DSH instances. The
 * original lock is rechecked while holding that claim, then atomically moved
 * aside before deletion. A second instance may obtain the fresh run lock but
 * can never obtain the abandoned lock's token or run the old action again.
 * Unknown/corrupt/live claims fail closed and remain available for inspection.
 */
function reclaimDeadPlannerRun(dataDir,now){
  const name='autonomous-planner-run.lock'
  try{
    if(!existsSync(dataDir))return {ok:true,recovered:false,reason:'no-lock'}
    safeDirectory(dataDir)
    recoverWriter(dataDir,name)
    const before=inspectClaim(dataDir,name)
    if(!before.held)return {ok:true,recovered:false,reason:'no-lock'}
    if(before.ownerAlive!==false)return {ok:false,recovered:false,reason:before.reason||
      (before.ownerAlive===true?'planner-owner-alive':'planner-lock-review-required')}
    const guard=claim(dataDir,'autonomous-planner-run-recovery.lock',now)
    if(!guard.ok){
      const guardStatus=inspectClaim(dataDir,'autonomous-planner-run-recovery.lock')
      return {ok:false,recovered:false,reason:guardStatus.ownerAlive===false?'planner-recovery-guard-orphaned':
        guardStatus.needsReview?'planner-recovery-guard-review-required':guard.reason}
    }
    try{
      // Another instance may have recovered the same run while we waited.
      const current=inspectClaim(dataDir,name)
      if(!current.held)return {ok:true,recovered:false,reason:'already-recovered'}
      if(current.ownerAlive!==false)return {ok:false,recovered:false,reason:current.reason||
        (current.ownerAlive===true?'planner-owner-alive':'planner-lock-review-required')}
      const path=join(dataDir,name),owner=join(path,'owner.json')
      if(readdirSync(path).join(',')!=='owner.json')return {ok:false,recovered:false,reason:'planner-lock-review-required'}
      const stat=readStat(owner)
      if(!stat?.isFile()||stat.isSymbolicLink()||stat.size>512)return {ok:false,recovered:false,reason:'planner-lock-review-required'}
      const row=JSON.parse(readFileSync(owner,'utf8'))
      if(row.version!==1||row.kind!==name||!/^[0-9a-f-]{36}$/.test(row.token)||
        !Number.isSafeInteger(row.pid)||row.pid<1||alive(row.pid))
        return {ok:false,recovered:false,reason:'planner-lock-review-required'}
      // Never unlink an owner.json at the well-known active lock path: another
      // process may have claimed that name. Move the stale directory first.
      const tombstone=join(dataDir,'.autonomous-planner-abandoned-'+randomUUID())
      renameSync(path,tombstone)
      const moved=JSON.parse(readFileSync(join(tombstone,'owner.json'),'utf8'))
      if(moved.kind!==name||moved.token!==row.token||moved.pid!==row.pid||alive(moved.pid)){
        // External maintenance raced our atomic move. Preserve the evidence;
        // never delete something we cannot independently prove was abandoned.
        if(!existsSync(path))try{renameSync(tombstone,path)}catch{}
        return {ok:false,recovered:false,reason:'planner-lock-review-required'}
      }
      unlinkSync(join(tombstone,'owner.json'))
      rmdirSync(tombstone)
      return {ok:true,recovered:true,reason:'dead-owner-reclaimed'}
    }finally{if(!release(guard))throw Error('planner-recovery-guard-release-failed')}
  }catch{return {ok:false,recovered:false,reason:'planner-lock-review-required'}}
}
// Only the planner's atomic budget snapshot has this recovery path. All
// admissions, effects, pending receipts and other writers remain untouched.
const ledgerName='autonomous-planner-ledger.lock'
function recoverBudgetWriter(dir,now,verify){
  const review={ok:false,reason:'planner-ledger-review-required'}
  try{
    safeDirectory(dir)
    recoverWriter(dir,ledgerName)
    const seen=inspectClaim(dir,ledgerName)
    if(!seen.held)return {ok:true,recovered:false}
    if(seen.ownerAlive!==false)return seen.ownerAlive?{ok:false,reason:'planner-ledger-busy'}:review
    assertColdRestoreClear(dir)
    const guard=claim(dir,'autonomous-planner-run-recovery.lock',now)
    if(!guard.ok)return review
    try{
      const path=join(dir,ledgerName)
      const inspect=base=>{
        safeDirectory(base)
        const file=join(base,'owner.json'),st=readStat(file)
        if(!st?.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>512||
          readdirSync(base).join(',')!=='owner.json')throw Error('unsafe-claim')
        const raw=readFileSync(file,'utf8'),row=JSON.parse(raw)
        if(row.version!==1||row.kind!==ledgerName||typeof row.token!=='string'||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(row.token)||
          !Number.isSafeInteger(row.at)||row.at<1||!Number.isSafeInteger(row.pid)||
          row.pid<1||row.pid>2147483647||alive(row.pid))throw Error('unproven-owner')
        return raw
      }
      const owner=inspect(path)
      if(verify()!==true||inspect(path)!==owner)return review
      assertColdRestoreClear(dir)
      const moved=join(dir,'.autonomous-planner-abandoned-'+randomUUID())
      renameSync(path,moved)
      try{
        if(inspect(moved)!==owner)throw Error('changed')
      }catch{
        if(!readStat(path))renameSync(moved,path)
        return review
      }
      unlinkSync(join(moved,'owner.json'));rmdirSync(moved)
      return {ok:true,recovered:true}
    }finally{if(!release(guard))throw Error('guard-release-failed')}
  }catch{return review}
}
export function createPlannerRunLease({dataDir,now=Date.now}={}){
  if(typeof dataDir!=='string'||!dataDir)throw TypeError('planner run lease needs dataDir')
  const active=new Set(),recovery={count:0,lastAt:0,lastResult:'',lastError:''}
  const recoverAbandoned=()=>{
    const result=reclaimDeadPlannerRun(dataDir,now)
    if(result.recovered){recovery.count++;recovery.lastAt=now();recovery.lastResult='dead-owner-reclaimed';recovery.lastError=''}
    else if(!result.ok&&result.reason!=='planner-owner-alive'&&result.reason!=='planner-recovery-in-progress'){
      recovery.lastError=result.reason
    }
    return result
  }
  return {
    recoverAbandoned,
    recoverBudget(lock,verify){
      if(!active.has(lock?.token))return {ok:false,reason:'not-owner'}
      return recoverBudgetWriter(dataDir,now,verify)
    },
    acquire({recoverDeadOwner=true}={}){
      let lock=claim(dataDir,'autonomous-planner-run.lock',now)
      if(!lock.ok&&lock.reason==='planner-already-running'){
        const inspected=inspectClaim(dataDir,'autonomous-planner-run.lock')
        if(inspected.ownerAlive===false){
          if(!recoverDeadOwner)return {ok:false,reason:'planner-lock-review-required'}
          const result=recoverAbandoned()
          lock=result.ok?claim(dataDir,'autonomous-planner-run.lock',now):{ok:false,reason:result.reason}
        }else if(inspected.needsReview){
          // Recheck the creator's publication before calling this a broken
          // lock. Only a fresh, incomplete run lease can be normal contention.
          const again=inspectClaim(dataDir,'autonomous-planner-run.lock')
          lock={ok:false,reason:again.ownerAlive===true||
            (again.reason==='incomplete-claim'&&runClaimStillInitializing(dataDir))
              ?'planner-already-running':'planner-lock-review-required'}
        }
      }
      if(lock.ok)active.add(lock.token)
      return lock
    },
    release(lock){
      if(!lock?.ok||!active.has(lock.token))return {ok:false,reason:'not-owner'}
      if(!release(lock))return {ok:false,reason:'manual-review-required'}
      active.delete(lock.token);return {ok:true}
    },
    inspect(){
      try{if(!existsSync(dataDir))return {ok:true,held:false,needsReview:false,autoRecovery:{...recovery}};
        safeDirectory(dataDir);return {ok:true,...inspectClaim(dataDir,'autonomous-planner-run.lock'),autoRecovery:{...recovery}}}
      catch{return {ok:false,held:true,needsReview:true,reason:'planner-storage-unsafe',autoRecovery:{...recovery}}}
    }
  }
}
/** Offline maintenance only. MUST be called after the administrator confirms
 * all plugin instances are stopped. No API/model-driven route invokes this.
 * Suspicious files, unknown owner, live PID and symlinks always fail closed. */
export function recoverPlannerLockOffline(dataDir,name,{confirmedAllStopped=false}={}){
  assertColdRestoreClear(dataDir)
  if(!NAME.test(name)||confirmedAllStopped!==true)return {ok:false,reason:'explicit-shutdown-confirmation-required'}
  try{
    safeDirectory(dataDir)
    const path=join(dataDir,name),info=inspectClaim(dataDir,name)
    if(!info.held)return {ok:true,removed:false}
    if(info.ownerAlive!==false)return {ok:false,reason:'owner-live-or-unverified'}
    const row=JSON.parse(readFileSync(join(path,'owner.json'),'utf8'))
    if(row.kind!==name||row.pid<1||alive(row.pid)||readdirSync(path).join(',')!=='owner.json')
      return {ok:false,reason:'owner-live-or-unverified'}
    unlinkSync(join(path,'owner.json'));rmdirSync(path)
    return {ok:true,removed:true}
  }catch{return {ok:false,reason:'planner-lock-unsafe'}}
}

// One short filesystem transaction coordinates admission across plugin processes.
// The durable claim outlives the lock until a verified receipt or offline review.
export function withLifeWillingnessLedgerLock(dataDir,fn,{now=Date.now}={}){
  const lock=claim(dataDir,'life-willingness-ledger.lock',now)
  if(!lock.ok)return {ok:false,reason:lock.reason}
  try{return fn()}finally{if(!release(lock))throw Error('life-willingness-ledger-release-failed')}
}
