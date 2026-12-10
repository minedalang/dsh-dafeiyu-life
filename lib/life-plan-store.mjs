/** Canonical accepted Life plan persistence. Existing disk format, limits and transaction lock remain unchanged. */
import {randomUUID} from 'node:crypto'
import {lstatSync,mkdirSync,readFileSync,renameSync,writeFileSync,rmSync,openSync,closeSync} from 'node:fs'
import {join} from 'node:path'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
const FILE='owner-todos.json'
const VERSION=1
const MAX_FILE=1_000_000
const MAX_ITEMS=500
export {FILE,VERSION,MAX_ITEMS}
const safeInt=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>{const n=Number(v);return Number.isSafeInteger(n)?Math.max(min,Math.min(max,n)):min}
export const fileOf=dir=>join(dir,FILE)
const LOCKFILE='.owner-todos-write.lock'
const sleepMs=milliseconds=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,milliseconds)
/** Shared across Node processes. Only the JSON read/modify/atomic-rename
 * transaction is guarded; never hold this lock across Bilibili network calls.
 * On crash, leave the lock for explicit review rather than silently guessing
 * whether a previous write was committed.
 */
export function createTodoTransaction({dataDir,now=Date.now}={}){
  if(!dataDir)throw TypeError('待办事务目录不能为空')
  const path=join(dataDir,LOCKFILE)
  let depth=0
  const info=()=>{
    try{
      const st=lstatSync(path)
      if(!st.isFile()||st.isSymbolicLink()||st.size>4096)throw Error('待办事务锁不安全')
      let pid=0
      try{pid=Number(JSON.parse(readFileSync(path,'utf8')).pid)||0}catch{}
      return {held:true,pid,ageMs:Math.max(0,Date.now()-st.mtimeMs)}
    }catch(e){if(e?.code==='ENOENT')return {held:false};throw e}
  }
  const withLock=fn=>{
    if(depth>0)return fn()
    mkdirSync(dataDir,{recursive:true,mode:0o700})
    // Windows antivirus and slow storage can delay a short critical section;
    // keep fail-closed behavior for an abandoned lock, but allow a bounded wait.
    const deadline=Date.now()+6000
    let fd
    while(fd===undefined){
      try{fd=openSync(path,'wx',0o600);writeFileSync(fd,JSON.stringify({pid:process.pid,at:Date.now()})+'\n')}
      catch(e){
        if(fd!==undefined){try{closeSync(fd)}catch{}fd=undefined}
        if(e?.code!=='EEXIST')throw e
        if(Date.now()>deadline)throw Error('待办账本正由另一进程修改或上次中断，未覆盖现有状态；请在运行诊断核对')
        sleepMs(15)
      }
    }
    depth++
    try{return fn()}
    finally{depth--;try{closeSync(fd)}finally{rmSync(path,{force:true})}}
  }
  const recover=({confirm=false}={})=>{
    if(confirm!==true)return {ok:false,error:'需要明确确认'}
    const lock=info()
    if(!lock.held)return {ok:true,recovered:false}
    if(lock.ageMs<30000)return {ok:false,error:'事务锁刚建立，禁止解除'}
    if(lock.pid>0){try{process.kill(lock.pid,0);return {ok:false,error:'锁所属进程仍在运行'}}catch(e){if(e?.code!=='ESRCH')return {ok:false,error:'无法确认锁所属进程已结束'}}}
    // File rename is atomic; only one reviewer can claim the stale lock.
    const tombstone=path+'.review-'+randomUUID()
    try{renameSync(path,tombstone)}catch(e){return {ok:false,error:'锁已被其它恢复流程处理：'+String(e?.code||'unknown')}}
    rmSync(tombstone,{force:true})
    return {ok:true,recovered:true,note:'仅解除待办读改写事务锁，不修改任何已接受待办或平台回执'}
  }
  return {withLock,info,recover}
}
function blank(){return {version:VERSION,items:[],lastUpdatedAt:0,lastAutoReviewAt:0}}
export function readLifePlanLedger(dir){
  const file=fileOf(dir)
  try{
    validateLocalDataPath(dir,{allowMissing:true})
    const st=storagePathEntry(file)
    if(!st)return blank()
    if(!st.isFile()||st.isSymbolicLink()||st.size>MAX_FILE)throw Error('待办文件不安全或过大')
    const x=JSON.parse(readFileSync(file,'utf8'))
    if(x?.version!==VERSION||!Array.isArray(x.items))throw Error('待办文件版本不兼容')
    return {...blank(),...x,items:x.items.filter(x=>x&&typeof x.id==='string').slice(-MAX_ITEMS)}
  }catch(e){throw e}
}
export function writeLifePlanLedger(dir,data,now=Date.now()){
  mkdirSync(dir,{recursive:true});const file=fileOf(dir)
  if(storagePathEntry(file)?.isSymbolicLink())throw Error('待办文件是符号链接，拒绝写入')
  const out={version:VERSION,lastUpdatedAt:now,lastAutoReviewAt:safeInt(data.lastAutoReviewAt,0,8.64e15),items:(data.items||[]).slice(-MAX_ITEMS)}
  const tmp=file+`.${process.pid}.${randomUUID()}.tmp`
  const content=JSON.stringify(out)+'\n';if(Buffer.byteLength(content,'utf8')>MAX_FILE)throw Error('待办写入超过安全容量，保留原件');writeFileSync(tmp,content,{encoding:'utf8',mode:0o600});renameSync(tmp,file);return out
}

// Separate compatibility namespace; one persistence module, original ledger and lock.
export const FOLLOWUP_FILE='owner-todo-followups.json'
const FOLLOWUP_MAX_BYTES=512_000
const blankFollowup=()=>({version:1,items:[],lastSentAt:0,sentHistory:[]})
export function readLifeFollowupLedger(dir){const file=join(dir,FOLLOWUP_FILE);validateLocalDataPath(dir,{allowMissing:true});const st=storagePathEntry(file);if(!st)return blankFollowup()
  if(!st.isFile()||st.isSymbolicLink()||st.size>FOLLOWUP_MAX_BYTES)throw Error('待办回访账本不安全')
  const d=JSON.parse(readFileSync(file,'utf8'))
  if(d?.version!==1||!Array.isArray(d.items))throw Error('回访账本结构错误')
  return {...blankFollowup(),...d,sentHistory:Array.isArray(d.sentHistory)?d.sentHistory.slice(-2000):[]}
}
export function writeLifeFollowupLedger(dir,d){mkdirSync(dir,{recursive:true});const file=join(dir,FOLLOWUP_FILE)
  if(storagePathEntry(file)?.isSymbolicLink())throw Error('回访账本不能是符号链接')
  // Old unfinished rows are never silently evicted to make room for new sends.
  if(d.items.length>300){const closed=d.items.filter(x=>!['pending','sending','uncertain'].includes(x.status));
    for(const row of closed.slice(0,d.items.length-300))d.items.splice(d.items.indexOf(row),1)
    if(d.items.length>300)throw Error('回访队列已满，禁止挤掉未处理记录')}
  d.sentHistory=(d.sentHistory||[]).slice(-2000)
  const tmp=file+'.'+process.pid+'.'+randomUUID()+'.tmp'
  const content=JSON.stringify(d)+'\n';if(Buffer.byteLength(content,'utf8')>FOLLOWUP_MAX_BYTES)throw Error('待办回访写入超过安全容量，保留原件');writeFileSync(tmp,content,{mode:0o600});renameSync(tmp,file)
}
