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
import {restorePortableDisaster,restorePortableMemoryRollback,validatePortableMemoryRollback,businessMemoryRollbackSource} from './cold-state-snapshot.mjs'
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
export function canStopPortableDisaster(row){return row.status==='waiting'||row.status==='running'&&row.safeStop===true&&['validate','inventory','stage','verify','switch-wait'].includes(row.phase)}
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
export function inspectPortableDisasterProcesses(root,id,{isAlive=processAlive,scan=runtimeProcessesStopped}={}){
 const rows=scan({root,includePids:true}),pid=readDisasterMaintenancePid(root,id)
 if(pid&&isAlive(pid))return {...rows,ok:false,conflicts:[...(rows.conflicts||[]),'DSH maintenance PID '+pid],conflictProcesses:[...(rows.conflictProcesses||[]),{name:'DSH maintenance',pid}]}
 return rows
}
export const portableDisasterStatusPath=root=>root+'.portable-disaster-status.html'
// Only the generated fixed sibling HTML is launchable; never accept a user path.
export async function openPortableDisasterStatus(root,{spawnImpl=spawn,platform=process.platform}={}){
 const job=readPortableDisasterJob(root),file=portableDisasterStatusPath(root)
 if(job.status==='idle'||job.offlineStatusPath!==file)throw Error('尚无离线恢复进度页')
 const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink())throw Error('离线恢复进度页不是普通文件')
 const exe=platform==='win32'?join(process.env.SystemRoot||'C:\\Windows','explorer.exe'):platform==='darwin'?'open':'xdg-open'
 await new Promise((resolve,reject)=>{const child=spawnImpl(exe,[file],{cwd:dirname(root),detached:true,stdio:'ignore',windowsHide:true,shell:false});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve()})})
 return {ok:true,opened:true}
}
const eventPath=root=>root+'.portable-disaster-events.json'
const phaseNames={'wait-exit':'等待 DSH 完全退出',validate:'核验备份',inventory:'核验原资料',stage:'构建恢复临时目录',verify:'复核文件','switch-wait':'等待目录释放（有限重试）',switch:'原子切换资料目录','verify-live':'复核切换结果',done:'已完成'}
const localTime=at=>new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'shortOffset'}).format(new Date(at))
const statusNames={waiting:'已预约',running:'恢复中',completed:'恢复完成',failed:'恢复未完成',cancelled:'已取消'}
const escapeHtml=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function saveDisasterJob(root,job){
 atomic(jobPath(root),job)
 // The diagnostic projection contains no backup contents, paths, account or token.
 // Failure to publish the convenience view cannot change transaction semantics.
 try{
  const detail=job.switchDetail||{},event={at:new Date().toISOString(),status:job.status,phase:job.phase,workerPid:job.workerPid||null,operation:detail.operation||null,attempt:detail.attempt||null,errorCode:detail.errorCode||null,retry:detail.retry===true,reusedStage:detail.reusedStage===true||job.result?.reusedStage===true,conflictProcesses:(job.conflictProcesses||[]).slice(0,20).map(p=>({name:String(p.name||'').replace(/[^a-z0-9 ._-]/gi,'').slice(0,80),pid:Number(p.pid)||0}))}
  let events=[];try{const previous=JSON.parse(read(eventPath(root),131072));if(previous.id===job.id&&Array.isArray(previous.events))events=previous.events.slice(-39)}catch{}
  events.push(event);atomic(eventPath(root),{version:1,id:job.id,events})
  const file=portableDisasterStatusPath(root),tmp=file+'.'+randomUUID()+'.tmp'
  let uncertain=false;if(job.status==='failed')try{assertColdRestoreClear(root)}catch{uncertain=true}
  const candidates=event.conflictProcesses.map(p=>escapeHtml(p.name)+' (PID '+p.pid+')').join('、')
  const memoryScope=job.scope==='memory'
  const labels=memoryScope?{'wait-exit':'等待 DSH 完全退出',validate:'核验记忆备份与角色身份',inventory:'核验当前记忆原件',stage:'构建记忆回退临时目录',verify:'复核记忆文件','switch-wait':'等待记忆目录释放（有限重试）',switch:'原子切换记忆目录','verify-live':'复核记忆回退结果'}:phaseNames
  const keys=memoryScope?['wait-exit','validate','inventory','stage','verify','switch','verify-live']:Object.keys(phaseNames).filter(k=>k!=='switch-wait'&&k!=='done')
  const steps=keys.map(key=>{const phase=job.phase==='switch-wait'?'switch':job.phase,i=keys.indexOf(key),current=keys.indexOf(phase);return `<li>${escapeHtml(labels[key]||key)} <strong>${uncertain?'待核查':job.status==='completed'||i<current?'完成':i===current?escapeHtml(statusNames[job.status]||'未知'):active(job)?'等待':'未执行'}</strong></li>`}).join('')
  const title=memoryScope?'人生记忆回退':'灾难恢复'
  const completed=memoryScope?'人生记忆已回退至备份状态。现在可以启动 DSH，核验记忆索引及运行状态；当前业务配置、存储路由和账号绑定保持不变。':'恢复已完成。现在可以启动 DSH，核验运行环境、B站登录及授权后手动开启总开关。'
  const cancelled=memoryScope?'人生记忆回退已取消，当前资料未切换。可启动 DSH 并核验当前状态。':'恢复已取消。可启动 DSH，核验后手动开启总开关。'
  const failed=memoryScope?'人生记忆回退未完成，请保留原记忆、临时目录及冻结记录，核验回退结果。':'恢复失败，请保留原件、临时目录及冻结记录，核验恢复结果。'
  const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${active(job)?'<meta http-equiv="refresh" content="2">':''}<title>大肥鱼 · ${title}</title><style>:root{color-scheme:light dark}body{font:16px system-ui,sans-serif;background:Canvas;color:CanvasText;margin:0;padding:24px}main{max-width:680px;margin:30px auto;background:Canvas;padding:24px;border:1px solid GrayText;border-radius:16px}.warning{padding:14px;border:2px solid #bd8128;border-radius:10px;font-weight:650}time{font-variant-numeric:tabular-nums}li{padding:12px 0;border-bottom:1px solid #e2e8f0;display:flex;justify-content:space-between;gap:12px}p{line-height:1.6;overflow-wrap:anywhere}small{opacity:.85}@media(max-width:480px){body{padding:10px}main{padding:16px;margin:8px auto}}</style></head><body><main><h1>${title} · ${escapeHtml(statusNames[job.status]||'未知')}</h1>${active(job)?'<p class="warning">恢复中请勿启动 DSH（含托盘）。如果误启动，请立即完整退出；恢复助手不会绕过停机核验。</p>':''}<p>${escapeHtml(labels[job.phase]||phaseNames[job.phase]||'状态未知')}${detail.attempt?' · 尝试 '+escapeHtml(detail.attempt):''}${detail.errorCode?' · '+escapeHtml(detail.errorCode):''}</p><ol>${steps}</ol>${candidates?'<p class="warning">仍有相关进程，请完全退出 DSH 后等待重新检测。</p><p>相关进程候选（不等于实际句柄占用）：'+candidates+'</p>':''}<p>${uncertain?'恢复事务尚未完整结算，保持冻结。请勿强行启动或删除原件。':active(job)?'请保持 DSH 完全退出。本页仅显示已落盘的阶段，不证明助手仍在运行；长时间无更新请核查助手进程及事务记录。':job.status==='completed'?completed:job.status==='cancelled'?cancelled:failed}</p><p>预约编号：${escapeHtml(job.id)}<br><small>最后记录（本机时间）：<time datetime="${escapeHtml(event.at)}" title="UTC ${escapeHtml(event.at)}">${escapeHtml(localTime(event.at))}</time> · 此页不需要 DSH 或网络</small></p></main></body></html>`
  try{writeFileSync(tmp,html,{flag:'wx',mode:0o600});renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}
 }catch{}
}
export function portableDisasterPreview(root,business,memory,scope='disaster'){
 if(!['disaster','memory'].includes(scope)||scope==='memory'&&business&&memory)throw Error('恢复范围不合法')
 const scoped=scope==='memory'&&business?businessMemoryRollbackSource(root,business):memory
 const plan=scope==='memory'?portableDisasterPlan(null,scoped):portableDisasterPlan(business,memory),currentCharacterId=character(root)
 // Bind the actual original business source; never trust a browser-synthesized memory package.
 const revision=hash(JSON.stringify(scope==='disaster'?[currentCharacterId,business||null,memory||null]:business?[scope,currentCharacterId,business,'business-memory']:[scope,currentCharacterId,memory]))
 if(scope==='memory')validatePortableMemoryRollback(root,scoped)
 return {...plan.summary,currentCharacterId,revision,scope,requiresStop:true,...(scope==='memory'?{memorySource:business?'business':'standalone'}:{})}
}
export function readPortableDisasterJob(root){
 let job;try{job=JSON.parse(read(jobPath(root),32768))}catch(e){if(e.code==='ENOENT')return {status:'idle'};throw e}
 if(job?.version!==1||!idOk(job.id)||!['waiting','running','completed','failed','cancelled'].includes(job.status)||!idOk(job.currentCharacterId)||job.scope!==undefined&&!['disaster','memory'].includes(job.scope)||!Number.isSafeInteger(job.parentPid)||job.parentPid<=0)throw Error('灾难恢复请求状态异常')
 return job
}
function reconcileDisasterUnlocked(root,{isAlive=processAlive,now=Date.now()}={}){
 const j=readPortableDisasterJob(root)
 if(j.status==='waiting'&&((j.workerPid&&!isAlive(j.workerPid))||(!j.workerPid&&Date.parse(j.expiresAt)<=now&&!isAlive(j.parentPid)))){
  const failed={...j,status:'failed',reason:'离线恢复助手未运行或已退出，未执行覆盖；请重新预约'};saveDisasterJob(root,failed);return failed
 }
 if(j.status==='running'&&j.workerPid&&!isAlive(j.workerPid)){
  // If a transaction was interrupted, the independent cold fence blocks startup.
  let reason='恢复助手已退出且没有完成回执；请核验恢复历史与保留原件'
  try{assertColdRestoreClear(root)}catch{reason='恢复助手已退出且事务未结算；保持启动冻结，请停机核查原件及回退记录'}
  const failed={...j,status:'failed',reason};saveDisasterJob(root,failed);return failed
 }
 return j
}
export function reconcilePortableDisasterJob(root,options={}){
 const row=readPortableDisasterJob(root),alive=options.isAlive||processAlive,now=options.now??Date.now();
 if(!active(row)||!(row.workerPid&&!alive(row.workerPid))&&!(row.status==='waiting'&&!row.workerPid&&Date.parse(row.expiresAt)<=now&&!alive(row.parentPid)))return row;
 try{return withDurableFileLock(jobPath(root)+'.lock',()=>reconcileDisasterUnlocked(root,options))}catch(e){if(e.code==='LEDGER_BUSY')return readPortableDisasterJob(root);throw e}
}
// Terminal presentation receipt only. Never change the restore result, clear a
// fence, enable business or remove the original. The same job ID is required.
export function acknowledgePortableDisaster(root,id,{verified=false}={}){
 root=validateLocalDataPath(root)
 return withDurableFileLock(jobPath(root)+'.lock',()=>{
  const job=readPortableDisasterJob(root)
  if(job.id!==id||!['completed','cancelled','failed'].includes(job.status))throw Error('恢复仍在执行或预约已变化')
  assertColdRestoreClear(root)
  if(job.status==='completed'&&!verified)throw Error('恢复后的核验尚未完成')
  if(!job.acknowledgedAt)atomic(jobPath(root),{...job,acknowledgedAt:new Date().toISOString()})
  return {ok:true,id,acknowledged:true}
 })
}
export function queuePortableDisaster({root,business,memory,revision,confirmed,scope='disaster',localAccountChoice=null,workerScript,parentPid=process.pid,spawnImpl=spawn}){
 root=validateLocalDataPath(root);assertColdRestoreClear(root)
 return withDurableFileLock(offlineReservationLock(root),()=>withDurableFileLock(jobPath(root)+'.lock',()=>{
  if(active(reconcileDisasterUnlocked(root)))throw Error('已有待执行灾难恢复')
  if(['waiting','running'].includes(readMigrationJob(root).status)||readCleanupJob(root).status==='waiting')throw Error('请先结束数据迁移或旧模型清理')
  if(localAccountChoice&&(scope!=='disaster'||!/^\d{1,19}$/.test(localAccountChoice.uid)||! /^[a-f0-9]{64}$/.test(localAccountChoice.digest)))throw Error('本机账号预确认资料不合法')
  const preview=portableDisasterPreview(root,business,memory,scope)
  if(confirmed!==true||revision!==preview.revision)throw Error('备份或当前角色已变化，请重新核验并确认覆盖')
  const id=randomUUID(),dir=folder(root,id);mkdirSync(dir,{mode:0o700})
  const sources={}
  for(const [name,value] of Object.entries({business,memory}))if(value){const content=JSON.stringify(value);writeFileSync(join(dir,name+'.json'),content,{flag:'wx',mode:0o600});sources[name]=hash(content)}
  let job={version:1,id,status:'waiting',safeStop:true,scope,parentPid,currentCharacterId:preview.currentCharacterId,revision,sources,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+MAX).toISOString(),phase:'wait-exit',offlineStatusPath:portableDisasterStatusPath(root),...(localAccountChoice?{localAccountChoice}: {})}
  saveDisasterJob(root,job)
  try{
   // Windows refuses to rename a directory that is still a process CWD.
   // Never let the detached worker inherit a DSH working directory inside bili-duty.
   const child=spawnImpl(process.execPath,[workerScript,'run-portable-overwrite-request','--root',root,'--job-id',id],{cwd:dirname(root),detached:true,stdio:'ignore',windowsHide:true,shell:false,env:process.versions.electron?{...process.env,ELECTRON_RUN_AS_NODE:'1'}:process.env})
   child?.on?.('error',()=>{})
   if(!child?.pid)throw Error('离线恢复助手启动失败')
   job={...job,workerPid:child.pid};saveDisasterJob(root,job);child.unref?.()
  }catch(e){saveDisasterJob(root,{...job,status:'failed',reason:'离线恢复助手启动失败'});throw e}
  return {ok:true,scheduled:true,id,status:'waiting',offlineStatusPath:job.offlineStatusPath,message:'已确认覆盖。请彻底退出 DSH，等待离线恢复完成后重新打开。'}
 }))
}
export async function runPortableDisasterJob({root,jobId,isAlive=processAlive,inspectProcesses=()=>inspectPortableDisasterProcesses(root,jobId,{isAlive}),now=Date.now,pause=ms=>new Promise(r=>setTimeout(r,ms)),pauseSync=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms)}){
 root=validateLocalDataPath(root);let job=readPortableDisasterJob(root)
 if(job.status!=='waiting'||job.id!==jobId||job.parentPid===process.pid)throw Error('灾难恢复预约不匹配')
 const save=patch=>{job={...job,...patch};saveDisasterJob(root,job)}
 const fail=reason=>{const current=readPortableDisasterJob(root);if(current.id!==jobId||!active(current))return {ok:false,reason:'预约已取消或变化'};job=current;save({status:'failed',reason:String(reason).slice(0,240)});return {ok:false,reason:job.reason}}
 const failWaiting=reason=>{try{return withDurableFileLock(jobPath(root)+'.lock',()=>fail(reason))}catch(e){if(e.code==='LEDGER_BUSY')return {ok:false,reason:'预约正在由其他操作结算'};throw e}}
 const expiry=Date.parse(job.expiresAt)
 if(!Number.isFinite(expiry)||expiry<=now()||expiry-now()>MAX)return failWaiting('恢复预约已过期')
 try{while(true){
  const current=readPortableDisasterJob(root);if(current.id!==jobId||current.status!=='waiting')return {ok:false,reason:'预约已取消或变化'}
  const parentAlive=isAlive(job.parentPid),processes=parentAlive?null:inspectProcesses();if(!parentAlive&&processes.ok)break
  if(now()>=expiry)return failWaiting('等待 DSH 与相关进程退出超时，未执行覆盖')
  const reason=parentAlive?'等待原 DSH 进程完全退出':'仍有相关进程：'+(processes.conflicts||[]).join('、');
  if(current.reason!==reason)try{withDurableFileLock(jobPath(root)+'.lock',()=>{const latest=readPortableDisasterJob(root);if(latest.id===jobId&&latest.status==='waiting'){job=latest;save({reason,conflictProcesses:parentAlive?[{name:'DSH parent',pid:job.parentPid}]:processes.conflictProcesses||[]})}})}catch(e){if(e.code!=='LEDGER_BUSY')throw e}
  await pause(2000)
 }}catch(e){return failWaiting(e?.message||e)}
 return withDurableFileLock(jobPath(root)+'.lock',()=>{
  job=readPortableDisasterJob(root);if(job.id!==jobId||job.status!=='waiting')return {ok:false,reason:'预约已变化'}
  try{
   if(['waiting','running'].includes(readMigrationJob(root).status))throw Error('存在迁移预约，不能同时执行恢复；请先结算迁移')
   save({status:'running',workerPid:process.pid,phase:'validate',reason:'',conflictProcesses:[]})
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
   const progress=(phase,detail)=>{if(phase==='done')return;withStopLock(root,()=>{
    if(canStopPortableDisaster(job)&&portableDisasterStopRequested(root,job.id)){stopObserved=true;throw Error('RESTORE_STOP_REQUESTED')}
    save({phase,switchDetail:detail||null,reason:detail?.errorCode?'目录切换 '+detail.operation+'：'+detail.errorCode+'（第 '+detail.attempt+' 次）':'',conflictProcesses:[]})
   })}
   const checkStopped=()=>{
    let rows=inspectProcesses();if(rows.ok)return rows
    // Accidentally reopened Host remains maintenance-only. Give the user a
    // bounded chance to fully exit before declaring the restore failed.
    const safeWait=['validate','inventory','stage','verify','switch-wait'].includes(job.phase)
    if(safeWait){
      for(let attempt=0;attempt<15&&!rows.ok;attempt++){
        save({reason:'检测到 DSH 或相关进程仍在运行；请立即完全退出（最多等待 30 秒）',conflictProcesses:rows.conflictProcesses||[]})
        pauseSync(2000)
        if(portableDisasterStopRequested(root,job.id)&&canStopPortableDisaster(job)){stopObserved=true;throw Error('RESTORE_STOP_REQUESTED')}
        rows=inspectProcesses()
      }
    }
    if(!rows.ok)save({conflictProcesses:rows.conflictProcesses||[]});else if(safeWait)save({reason:'',conflictProcesses:[]})
    return rows
   }
   let result
   try{result=restore({root,snapshot:sources.business,memory:sources.memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',localAccountChoice:job.localAccountChoice||null,checkStopped,progress})}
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
  saveDisasterJob(root,{...job,status:'cancelled',reason:'主人已取消，未覆盖资料'});return {ok:true,status:'cancelled'}
 })
}
