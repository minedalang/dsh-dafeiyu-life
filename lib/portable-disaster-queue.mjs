/** Owner-confirmed portable overwrite, executed only after the host exits. */
import {createHash,randomUUID} from 'node:crypto'
import {lstatSync,readFileSync,writeFileSync,mkdirSync,renameSync,rmSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {spawn} from 'node:child_process'
import {validateLocalDataPath} from './storage-location.mjs'
import {assertColdRestoreClear} from './cold-restore-fence.mjs'
import {runtimeProcessesStopped,readCleanupJob} from './storage-cleanup-queue.mjs'
import {readMigrationJob} from './storage-migration-queue.mjs'
import {portableDisasterPlan} from './data-backup.mjs'
import {restorePortableDisaster,restorePortableMemoryRollback,validatePortableMemoryRollback} from './cold-state-snapshot.mjs'
import {withDurableFileLock} from './durable-file-lock.mjs'
const MAX=30*60*1000,hash=x=>createHash('sha256').update(x).digest('hex'),idOk=x=>/^[0-9a-f-]{36}$/.test(String(x||'')),active=x=>['waiting','running'].includes(x?.status)
export const offlineReservationLock=root=>root+'.offline-reservation.lock'
const stopPath=root=>root+'.portable-disaster-stop.json'
const jobPath=root=>root+'.portable-disaster-request.json',folder=(root,id)=>root+'.portable-disaster-'+id
const read=(file,max)=>{const s=lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw Error('恢复请求文件不安全');return readFileSync(file,'utf8')}
const atomic=(file,value)=>{const tmp=file+'.'+randomUUID()+'.tmp';try{writeFileSync(tmp,JSON.stringify(value)+'\n',{flag:'wx',mode:0o600});renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}}
// Separate short lock coordinates the cancellation request with the final switch.
// It is outside the live root so directory replacement cannot lose the intent.
const withStopLock=(root,fn)=>withDurableFileLock(stopPath(root)+'.lock',fn)
export function portableDisasterStopRequested(root,id){
 let row;try{row=JSON.parse(read(stopPath(root),2048))}catch(e){if(e.code==='ENOENT')return false;throw e}
 if(row?.version!==1||!idOk(row.id))throw Error('恢复取消凭据异常')
 return row.id===id
}
export function canStopPortableDisaster(row){return row.status==='waiting'||row.status==='running'&&row.safeStop===true&&['validate','inventory','stage','verify'].includes(row.phase)}
export function portableDisasterNeedsMaintenance(root){
 const row=readPortableDisasterJob(root);if(active(row))return true
 if(row.status==='failed'){try{assertColdRestoreClear(root)}catch{return true}}
 return false
}
const character=root=>JSON.parse(read(join(root,'character-identity.json'),16384)).id
const leasePath=root=>root+'.portable-disaster-maintenance.json'
export function writeDisasterMaintenanceLease(root,lease){atomic(leasePath(root),{...lease,heartbeatAt:Date.now()})}
export function removeDisasterMaintenanceLease(root,token){try{if(JSON.parse(read(leasePath(root),2048)).token===token)rmSync(leasePath(root),{force:true})}catch{}}
export function readDisasterMaintenancePid(root,id,{now=Date.now()}={}){
 let row;try{row=JSON.parse(read(leasePath(root),2048))}catch(e){if(e.code==='ENOENT')return null;throw e}
 return row.jobId===id&&typeof row.token==='string'&&row.token.length>=16&&Number.isSafeInteger(row.pid)&&row.pid>0&&Number.isFinite(row.heartbeatAt)&&row.heartbeatAt<=now+2000&&now-row.heartbeatAt<=10000?row.pid:null
}
const processAlive=pid=>{try{process.kill(pid,0);return true}catch(e){return e?.code!=='ESRCH'}}
export function portableDisasterPreview(root,business,memory,scope='disaster'){
 if(!['disaster','memory'].includes(scope)||scope==='memory'&&business)throw Error('恢复范围不合法')
 const plan=portableDisasterPlan(business,memory),currentCharacterId=character(root)
 const revision=hash(JSON.stringify(scope==='disaster'?[currentCharacterId,business||null,memory||null]:[scope,currentCharacterId,memory]))
 if(scope==='memory')validatePortableMemoryRollback(root,memory)
 return {...plan.summary,currentCharacterId,revision,scope,requiresStop:true}
}
export function readPortableDisasterJob(root){
 let job;try{job=JSON.parse(read(jobPath(root),32768))}catch(e){if(e.code==='ENOENT')return {status:'idle'};throw e}
 if(job?.version!==1||!idOk(job.id)||!['waiting','running','completed','failed','cancelled'].includes(job.status)||!idOk(job.currentCharacterId)||job.scope!==undefined&&!['disaster','memory'].includes(job.scope)||!Number.isSafeInteger(job.parentPid)||job.parentPid<=0)throw Error('灾难恢复请求状态异常')
 return job
}
function reconcileDisasterUnlocked(root,{isAlive=processAlive,now=Date.now()}={}){
 const j=readPortableDisasterJob(root)
 if(j.status==='waiting'&&((j.workerPid&&!isAlive(j.workerPid))||(!j.workerPid&&Date.parse(j.expiresAt)<=now&&!isAlive(j.parentPid)))){
  const failed={...j,status:'failed',reason:'离线恢复助手未运行或已退出，未执行覆盖；请重新预约'};atomic(jobPath(root),failed);return failed
 }
 if(j.status==='running'&&j.workerPid&&!isAlive(j.workerPid)){
  // If a transaction was interrupted, the independent cold fence blocks startup.
  let reason='恢复助手已退出且没有完成回执；请核验恢复历史与保留原件'
  try{assertColdRestoreClear(root)}catch{reason='恢复助手已退出且事务未结算；保持启动冻结，请停机核查原件及回退记录'}
  const failed={...j,status:'failed',reason};atomic(jobPath(root),failed);return failed
 }
 return j
}
export function reconcilePortableDisasterJob(root,options={}){
 const row=readPortableDisasterJob(root),alive=options.isAlive||processAlive,now=options.now??Date.now();
 if(!active(row)||!(row.workerPid&&!alive(row.workerPid))&&!(row.status==='waiting'&&!row.workerPid&&Date.parse(row.expiresAt)<=now&&!alive(row.parentPid)))return row;
 try{return withDurableFileLock(jobPath(root)+'.lock',()=>reconcileDisasterUnlocked(root,options))}catch(e){if(e.code==='LEDGER_BUSY')return readPortableDisasterJob(root);throw e}
}
export function queuePortableDisaster({root,business,memory,revision,confirmed,scope='disaster',workerScript,parentPid=process.pid,spawnImpl=spawn}){
 root=validateLocalDataPath(root);assertColdRestoreClear(root)
 return withDurableFileLock(offlineReservationLock(root),()=>withDurableFileLock(jobPath(root)+'.lock',()=>{
  if(active(reconcileDisasterUnlocked(root)))throw Error('已有待执行灾难恢复')
  if(['waiting','running'].includes(readMigrationJob(root).status)||readCleanupJob(root).status==='waiting')throw Error('请先结束数据迁移或旧模型清理')
  const preview=portableDisasterPreview(root,business,memory,scope)
  if(confirmed!==true||revision!==preview.revision)throw Error('备份或当前角色已变化，请重新核验并确认覆盖')
  const id=randomUUID(),dir=folder(root,id);mkdirSync(dir,{mode:0o700})
  const sources={}
  for(const [name,value] of Object.entries({business,memory}))if(value){const content=JSON.stringify(value);writeFileSync(join(dir,name+'.json'),content,{flag:'wx',mode:0o600});sources[name]=hash(content)}
  let job={version:1,id,status:'waiting',safeStop:true,scope,parentPid,currentCharacterId:preview.currentCharacterId,revision,sources,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+MAX).toISOString(),phase:'wait-exit'}
  atomic(jobPath(root),job)
  try{
   // Windows refuses to rename a directory that is still a process CWD.
   // Never let the detached worker inherit a DSH working directory inside bili-duty.
   const child=spawnImpl(process.execPath,[workerScript,'run-portable-overwrite-request','--root',root,'--job-id',id],{cwd:dirname(root),detached:true,stdio:'ignore',windowsHide:true,shell:false,env:process.versions.electron?{...process.env,ELECTRON_RUN_AS_NODE:'1'}:process.env})
   child?.on?.('error',()=>{})
   if(!child?.pid)throw Error('离线恢复助手启动失败')
   job={...job,workerPid:child.pid};atomic(jobPath(root),job);child.unref?.()
  }catch(e){atomic(jobPath(root),{...job,status:'failed',reason:'离线恢复助手启动失败'});throw e}
  return {ok:true,scheduled:true,id,status:'waiting',message:'已确认覆盖。请彻底退出 DSH，等待离线恢复完成后重新打开。'}
 }))
}
export async function runPortableDisasterJob({root,jobId,isAlive=processAlive,inspectProcesses=()=>runtimeProcessesStopped({root,ignorePid:readDisasterMaintenancePid(root,jobId)}),now=Date.now,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
 root=validateLocalDataPath(root);let job=readPortableDisasterJob(root)
 if(job.status!=='waiting'||job.id!==jobId||job.parentPid===process.pid)throw Error('灾难恢复预约不匹配')
 const save=patch=>{job={...job,...patch};atomic(jobPath(root),job)}
 const fail=reason=>{const current=readPortableDisasterJob(root);if(current.id!==jobId||!active(current))return {ok:false,reason:'预约已取消或变化'};job=current;save({status:'failed',reason:String(reason).slice(0,240)});return {ok:false,reason:job.reason}}
 const failWaiting=reason=>{try{return withDurableFileLock(jobPath(root)+'.lock',()=>fail(reason))}catch(e){if(e.code==='LEDGER_BUSY')return {ok:false,reason:'预约正在由其他操作结算'};throw e}}
 const expiry=Date.parse(job.expiresAt)
 if(!Number.isFinite(expiry)||expiry<=now()||expiry-now()>MAX)return failWaiting('恢复预约已过期')
 try{while(true){
  const current=readPortableDisasterJob(root);if(current.id!==jobId||current.status!=='waiting')return {ok:false,reason:'预约已取消或变化'}
  const parentAlive=isAlive(job.parentPid),processes=parentAlive?null:inspectProcesses();if(!parentAlive&&processes.ok)break
  if(now()>=expiry)return failWaiting('等待 DSH 与相关进程退出超时，未执行覆盖')
  const reason=parentAlive?'等待原 DSH 进程完全退出':'仍有相关进程：'+(processes.conflicts||[]).join('、');
  if(current.reason!==reason)try{withDurableFileLock(jobPath(root)+'.lock',()=>{const latest=readPortableDisasterJob(root);if(latest.id===jobId&&latest.status==='waiting'){job=latest;save({reason})}})}catch(e){if(e.code!=='LEDGER_BUSY')throw e}
  await pause(2000)
 }}catch(e){return failWaiting(e?.message||e)}
 return withDurableFileLock(jobPath(root)+'.lock',()=>{
  job=readPortableDisasterJob(root);if(job.id!==jobId||job.status!=='waiting')return {ok:false,reason:'预约已变化'}
  try{
   if(['waiting','running'].includes(readMigrationJob(root).status))throw Error('存在迁移预约，不能同时执行恢复；请先结算迁移')
   save({status:'running',workerPid:process.pid,phase:'validate',reason:''})
   if(character(root)!==job.currentCharacterId)throw Error('当前角色已变化，未执行覆盖')
   const dir=validateLocalDataPath(folder(root,job.id)),sources={}
   for(const [name,digest] of Object.entries(job.sources)){
    if(!['business','memory'].includes(name)||!/^[a-f0-9]{64}$/.test(digest))throw Error('恢复请求来源非法')
    const file=join(dir,name+'.json'),data=read(file,320000000);if(hash(data)!==digest)throw Error('备份已变化');sources[name]=file
   }
   const preview=portableDisasterPreview(root,sources.business?JSON.parse(read(sources.business,320000000)):null,sources.memory?JSON.parse(read(sources.memory,320000000)):null,job.scope||'disaster')
   if(preview.revision!==job.revision)throw Error('备份预览已变化')
   const restore=job.scope==='memory'?restorePortableMemoryRollback:restorePortableDisaster
   let stopObserved=false
   const progress=phase=>{if(phase==='done')return;withStopLock(root,()=>{
    if(canStopPortableDisaster(job)&&portableDisasterStopRequested(root,job.id)){stopObserved=true;throw Error('RESTORE_STOP_REQUESTED')}
    save({phase})
   })}
   let result
   try{result=restore({root,snapshot:sources.business,memory:sources.memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:inspectProcesses,progress})}
   catch(e){if(stopObserved){
    // Only acknowledge cancellation after the existing rollback removes the fence.
    assertColdRestoreClear(root);save({status:'cancelled',reason:'已在安全检查点停止恢复，原资料未切换或已核验回退'});return {ok:false,cancelled:true,reason:job.reason}
   }throw e}
   save({status:'completed',phase:'done',result});return result
  }catch(e){return fail(e?.message||e)}
 })
}
export function cancelPortableDisaster(root,id){
 const current=readPortableDisasterJob(root)
 if(current.id===id&&current.status==='running')return withStopLock(root,()=>{
  const job=readPortableDisasterJob(root)
  if(job.id!==id||!canStopPortableDisaster(job)||job.status!=='running')throw Error('已进入最终切换或恢复已结算，不能中断')
  if(!portableDisasterStopRequested(root,id))atomic(stopPath(root),{version:1,id})
  return {ok:true,requested:true,status:'running'}
 })
 return withDurableFileLock(jobPath(root)+'.lock',()=>{
  const job=readPortableDisasterJob(root);if(job.id!==id||job.status!=='waiting')throw Error('只能取消尚未执行的灾难恢复')
  atomic(jobPath(root),{...job,status:'cancelled',reason:'主人已取消，未覆盖资料'});return {ok:true,status:'cancelled'}
 })
}
