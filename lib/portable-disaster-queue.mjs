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
import {restorePortableDisaster} from './cold-state-snapshot.mjs'
import {withDurableFileLock} from './durable-file-lock.mjs'
const MAX=30*60*1000,hash=x=>createHash('sha256').update(x).digest('hex'),idOk=x=>/^[0-9a-f-]{36}$/.test(String(x||'')),active=x=>['waiting','running'].includes(x?.status)
const jobPath=root=>root+'.portable-disaster-request.json',folder=(root,id)=>root+'.portable-disaster-'+id
const read=(file,max)=>{const s=lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw Error('恢复请求文件不安全');return readFileSync(file,'utf8')}
const atomic=(file,value)=>{const tmp=file+'.'+randomUUID()+'.tmp';try{writeFileSync(tmp,JSON.stringify(value)+'\n',{flag:'wx',mode:0o600});renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}}
const character=root=>JSON.parse(read(join(root,'character-identity.json'),16384)).id
const processAlive=pid=>{try{process.kill(pid,0);return true}catch(e){return e?.code!=='ESRCH'}}
export function portableDisasterPreview(root,business,memory){
 const plan=portableDisasterPlan(business,memory),currentCharacterId=character(root)
 const revision=hash(JSON.stringify([currentCharacterId,business||null,memory||null]))
 return {...plan.summary,currentCharacterId,revision,requiresStop:true}
}
export function readPortableDisasterJob(root){
 let job;try{job=JSON.parse(read(jobPath(root),32768))}catch(e){if(e.code==='ENOENT')return {status:'idle'};throw e}
 if(job?.version!==1||!idOk(job.id)||!['waiting','running','completed','failed','cancelled'].includes(job.status)||!idOk(job.currentCharacterId)||!Number.isSafeInteger(job.parentPid)||job.parentPid<=0)throw Error('灾难恢复请求状态异常')
 return job
}
export function reconcilePortableDisasterJob(root,{isAlive=processAlive,now=Date.now()}={}){
 const j=readPortableDisasterJob(root)
 if(j.status==='waiting'&&Date.parse(j.expiresAt)<=now&&!isAlive(j.workerPid||j.parentPid)){
  const failed={...j,status:'failed',reason:'恢复预约已过期，未执行覆盖'};atomic(jobPath(root),failed);return failed
 }
 if(j.status==='running'&&j.workerPid&&!isAlive(j.workerPid)){
  // If a transaction was interrupted, the independent cold fence blocks startup.
  assertColdRestoreClear(root)
  const failed={...j,status:'failed',reason:'恢复助手已退出且没有完成回执；请核验恢复历史与保留原件'};atomic(jobPath(root),failed);return failed
 }
 return j
}
export function queuePortableDisaster({root,business,memory,revision,confirmed,workerScript,parentPid=process.pid,spawnImpl=spawn}){
 root=validateLocalDataPath(root);assertColdRestoreClear(root)
 return withDurableFileLock(jobPath(root)+'.lock',()=>{
  if(active(reconcilePortableDisasterJob(root)))throw Error('已有待执行灾难恢复')
  if(['waiting','running'].includes(readMigrationJob(root).status)||readCleanupJob(root).status==='waiting')throw Error('请先结束数据迁移或旧模型清理')
  const preview=portableDisasterPreview(root,business,memory)
  if(confirmed!==true||revision!==preview.revision)throw Error('备份或当前角色已变化，请重新核验并确认覆盖')
  const id=randomUUID(),dir=folder(root,id);mkdirSync(dir,{mode:0o700})
  const sources={}
  for(const [name,value] of Object.entries({business,memory}))if(value){const content=JSON.stringify(value);writeFileSync(join(dir,name+'.json'),content,{flag:'wx',mode:0o600});sources[name]=hash(content)}
  let job={version:1,id,status:'waiting',parentPid,currentCharacterId:preview.currentCharacterId,revision,sources,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+MAX).toISOString(),phase:'wait-exit'}
  atomic(jobPath(root),job)
  try{
   const child=spawnImpl(process.execPath,[workerScript,'run-portable-overwrite-request','--root',root,'--job-id',id],{detached:true,stdio:'ignore',windowsHide:true,shell:false,env:process.versions.electron?{...process.env,ELECTRON_RUN_AS_NODE:'1'}:process.env})
   child?.on?.('error',()=>{})
   if(!child?.pid)throw Error('离线恢复助手启动失败')
   job={...job,workerPid:child.pid};atomic(jobPath(root),job);child.unref?.()
  }catch(e){atomic(jobPath(root),{...job,status:'failed',reason:'离线恢复助手启动失败'});throw e}
  return {ok:true,scheduled:true,id,status:'waiting',message:'已确认覆盖。请彻底退出 DSH，等待离线恢复完成后重新打开。'}
 })
}
export async function runPortableDisasterJob({root,jobId,isAlive=processAlive,inspectProcesses=()=>runtimeProcessesStopped({root}),now=Date.now,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
 root=validateLocalDataPath(root);let job=readPortableDisasterJob(root)
 if(job.status!=='waiting'||job.id!==jobId||job.parentPid===process.pid)throw Error('灾难恢复预约不匹配')
 const save=patch=>{job={...job,...patch};atomic(jobPath(root),job)}
 const fail=reason=>{save({status:'failed',reason:String(reason).slice(0,240)});return {ok:false,reason:job.reason}}
 const expiry=Date.parse(job.expiresAt)
 if(!Number.isFinite(expiry)||expiry<=now()||expiry-now()>MAX)return fail('恢复预约已过期')
 try{while(isAlive(job.parentPid)||!inspectProcesses().ok){
  if(now()>=expiry)return fail('等待 DSH 与相关进程退出超时，未执行覆盖')
  if(readPortableDisasterJob(root).status!=='waiting')return {ok:false,reason:'预约已取消'}
  await pause(2000)
 }}catch(e){return fail(e?.message||e)}
 return withDurableFileLock(jobPath(root)+'.lock',()=>{
  job=readPortableDisasterJob(root);if(job.id!==jobId||job.status!=='waiting')return {ok:false,reason:'预约已变化'}
  try{
   if(character(root)!==job.currentCharacterId)throw Error('当前角色已变化，未执行覆盖')
   const dir=validateLocalDataPath(folder(root,job.id)),sources={}
   for(const [name,digest] of Object.entries(job.sources)){
    if(!['business','memory'].includes(name)||!/^[a-f0-9]{64}$/.test(digest))throw Error('恢复请求来源非法')
    const file=join(dir,name+'.json'),data=read(file,320000000);if(hash(data)!==digest)throw Error('备份已变化');sources[name]=file
   }
   const preview=portableDisasterPreview(root,sources.business?JSON.parse(read(sources.business,320000000)):null,sources.memory?JSON.parse(read(sources.memory,320000000)):null)
   if(preview.revision!==job.revision)throw Error('备份预览已变化')
   save({status:'running',workerPid:process.pid,phase:'validate'})
   const result=restorePortableDisaster({root,snapshot:sources.business,memory:sources.memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:inspectProcesses,progress:phase=>save({phase})})
   save({status:'completed',phase:'done',result});return result
  }catch(e){return fail(e?.message||e)}
 })
}
export function cancelPortableDisaster(root,id){
 return withDurableFileLock(jobPath(root)+'.lock',()=>{
  const job=readPortableDisasterJob(root);if(job.id!==id||job.status!=='waiting')throw Error('只能取消尚未执行的灾难恢复')
  atomic(jobPath(root),{...job,status:'cancelled',reason:'主人已取消，未覆盖资料'});return {ok:true,status:'cancelled'}
 })
}
