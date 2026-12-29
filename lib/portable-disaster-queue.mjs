/** Owner-confirmed portable overwrite, executed only after the host exits. */
import {createHash,randomUUID,randomBytes,timingSafeEqual} from 'node:crypto'
import {lstatSync,readFileSync,writeFileSync,mkdirSync,renameSync,rmSync,existsSync} from 'node:fs'
import {join,dirname,basename,win32} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn,spawnSync} from 'node:child_process'
import {createServer} from './host-network.mjs'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {validateLocalDataPath} from './storage-location.mjs'
import {assertColdRestoreClear,coldRestoreFencePath} from './cold-restore-fence.mjs'
import {runtimeProcessesStopped,readCleanupJob} from './storage-cleanup-queue.mjs'
import {readMigrationJob} from './storage-migration-queue.mjs'
import {portableDisasterPlan} from './data-backup.mjs'
import {restorePortableDisaster,restorePortableMemoryRollback,rollbackSplitColdRestore,validatePortableMemoryRollback,businessMemoryRollbackSource} from './cold-state-snapshot.mjs'
import {withDurableFileLock,withDurableFileLockAsync} from './durable-file-lock.mjs'
const MAX=30*60*1000,hash=x=>createHash('sha256').update(x).digest('hex'),idOk=x=>/^[0-9a-f-]{36}$/.test(String(x||'')),active=x=>['waiting','running'].includes(x?.status)
export const offlineReservationLock=root=>root+'.offline-reservation.lock'
const stopPath=root=>root+'.portable-disaster-stop.json'
const controlPath=root=>root+'.portable-disaster-control.json'
const jobPath=root=>root+'.portable-disaster-request.json',folder=(root,id)=>root+'.portable-disaster-'+id
const read=(file,max)=>{const s=lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw Error('恢复请求文件不安全');return readFileSync(file,'utf8')}
const atomic=(file,value)=>{const tmp=file+'.'+randomUUID()+'.tmp';try{writeFileSync(tmp,JSON.stringify(value)+'\n',{flag:'wx',mode:0o600});renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}}
// Separate short lock coordinates the cancellation request with the final switch.
// It is outside the live root so directory replacement cannot lose the intent.
const withStopLock=(root,fn)=>{
 const deadline=Date.now()+1000
 for(;;){try{return withDurableFileLock(stopPath(root)+'.lock',fn)}catch(error){
  if(error?.code!=='LEDGER_BUSY'||Date.now()>=deadline)throw error
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10)
 }}
}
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
export const portableDisasterRollbackPath=root=>root+'.portable-disaster-rollback.cmd'
// The offline helper must not start another DSH GUI/supervisor merely to run JS.
// Prefer a verified, separately installed Node on Windows when the host executable
// is branded/embedded. Do not exempt any additional PID from the stop scanner.
export function resolvePortableDisasterRuntime({root,script,platform=process.platform,runtime=process.execPath,electron=Boolean(process.versions.electron),env=process.env,exists=existsSync,exec=spawnSync}={}){
 const inherited={runtime,electron,env:electron?{...env,ELECTRON_RUN_AS_NODE:'1'}:env,source:'host-runtime'}
 if(platform!=='win32')return inherited
 if(!electron&&/^node\.exe$/i.test(win32.basename(runtime)))inherited.source='native-node'
 const standaloneEnv={...env};for(const key of Object.keys(standaloneEnv))if(['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH'].includes(key.toUpperCase()))delete standaloneEnv[key]
 const probe="const fs=require('node:fs');const {DatabaseSync}=require('node:sqlite');const {Worker}=require('node:worker_threads');if(process.release.name!=='node'||process.versions.electron||!fs.statSync(process.argv[1]).isFile()||typeof Worker!=='function')process.exit(2);new DatabaseSync(':memory:').close();process.stdout.write('portable-node-ready')"
 // The standard system installation is intentional: do not execute arbitrary
 // node.exe hits from the live data directory or the inherited PATH.
 const dirs=[env.ProgramW6432,env.ProgramFiles,env['ProgramFiles(x86)']].filter(v=>typeof v==='string'&&win32.isAbsolute(v))
 for(const candidate of new Set(dirs.map(v=>win32.join(v,'nodejs','node.exe')))){
  if(!exists(candidate))continue
  try{const result=exec(candidate,['-e',probe,script],{cwd:win32.dirname(root),env:standaloneEnv,encoding:'utf8',timeout:10000,windowsHide:true,shell:false,maxBuffer:65536})
   if(!result.error&&result.status===0&&String(result.stdout).trim()==='portable-node-ready')return {runtime:candidate,electron:false,env:standaloneEnv,source:'standalone-node'}
  }catch{/* leave the original host route available when independent Node is unusable */}
 }
 return inherited
}
// Browsers cannot execute local programs from file://. A fixed sibling launcher
// uses the installed plugin and its actual runtime, not a source checkout or PATH.
// The encoded PowerShell command preserves Unicode paths without cmd expansion.
export function buildPortableRollbackLauncher(root,jobId,{runtime=process.execPath,electron=Boolean(process.versions.electron),source='host-runtime',script=fileURLToPath(new URL('../tools/cold-maintenance.mjs',import.meta.url))}={}){
 if(!idOk(jobId))throw Error('恢复预约编号无效')
 const quote=value=>"'"+String(value).replace(/'/g,"''")+"'"
 const ps=["$ErrorActionPreference='Stop'",`Set-Location -LiteralPath ${quote(dirname(root))}`,"Write-Host '大肥鱼 · 停机安全回滚'", "Write-Host '请完全退出 DSH（含托盘）、测试及相关运行程序。只回退未结算事务，保留原件和临时目录。'", "if ((Read-Host '确认已退出并回滚，请输入 Y') -cne 'Y') { exit 2 }", ...(source==='standalone-node'?["Remove-Item Env:ELECTRON_RUN_AS_NODE,Env:NODE_OPTIONS,Env:NODE_PATH -ErrorAction SilentlyContinue"]:electron?["$env:ELECTRON_RUN_AS_NODE='1'"]:[]),`& ${quote(runtime)} ${quote(script)} rollback-portable-request --root ${quote(root)} --job-id ${quote(jobId)} --stopped --confirm ROLLBACK_FULL_DSH_STATE`,"$code=$LASTEXITCODE", "if ($code -eq 0) { Write-Host '回滚已完成，请刷新状态页并重启 DSH。' } else { Write-Host '回滚未完成，请保留现场，退出冲突进程后重试。' }",'exit $code'].join('\r\n')
 return '@echo off\r\nsetlocal DisableDelayedExpansion\r\n"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -EncodedCommand '+Buffer.from(ps,'utf16le').toString('base64')+'\r\nset "result=%errorlevel%"\r\npause\r\nexit /b %result%\r\n'
}
function writeRollbackLauncher(root,job,runtime){
 if(process.platform!=='win32')return
 const file=portableDisasterRollbackPath(root),tmp=file+'.'+randomUUID()+'.tmp'
 try{writeFileSync(tmp,buildPortableRollbackLauncher(root,job.id,runtime||resolvePortableDisasterRuntime({root,script:fileURLToPath(new URL('../tools/cold-maintenance.mjs',import.meta.url))})),{flag:'wx',mode:0o600});renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}
}
export function fenceBoundToJob(root,id){
 try{return JSON.parse(read(coldRestoreFencePath(root),32768)).portableJobId===id}catch{return false}
}
// Only a known failed reservation with its own journal can use the launcher.
// Neither the HTML nor a stale launcher is authority to clear a fence.
export function rollbackPortableDisasterJob({root,jobId,stoppedConfirmed,confirm,checkStopped}={}){
 if(!stoppedConfirmed||confirm!=='ROLLBACK_FULL_DSH_STATE'||!idOk(jobId))throw Error('必须停机并明确确认回滚')
 root=validateLocalDataPath(root,{allowMissing:true})
 return withDurableFileLock(offlineReservationLock(root),()=>withDurableFileLock(jobPath(root)+'.lock',()=>{
  const job=reconcileDisasterUnlocked(root)
  if(job.id!==jobId||job.status!=='failed')throw Error('仅能回滚当前未结算的失败预约；请勿在恢复期间执行')
  if(job.rollbackVerified===true){assertColdRestoreClear(root);return {ok:true,rolledBack:true,restartRequired:true,alreadySettled:true}}
  if(!fenceBoundToJob(root,jobId))throw Error('没有与本预约绑定的未结算事务；请保留现场并核查状态，不会强制解锁')
  const result=rollbackSplitColdRestore({root,stoppedConfirmed,confirm,expectedPortableJobId:jobId,...(checkStopped?{checkStopped}:{})})
  assertColdRestoreClear(root)
  saveDisasterJob(root,{...job,rollbackVerified:true,rollbackAt:new Date().toISOString(),reason:'已安全回滚，原资料通过核验，启动冻结已解除；请重启 DSH 并核验运行条件',originalFailureReason:job.reason||'',conflictProcesses:[],switchDetail:null})
  return result
 },{staleMs:0}),{staleMs:0})
}
function readControlMeta(root,id){
 try{
  const file=controlPath(root),st=lstatSync(file)
  if(!st.isFile()||st.isSymbolicLink()||st.size>4096)return null
  const row=JSON.parse(readFileSync(file,'utf8'))
  if(row?.version!==1||row.id!==id||!Number.isInteger(row.port)||row.port<1||row.port>65535||! /^[a-f0-9]{36}$/.test(String(row.nonce||'')))return null
  return row
 }catch{return null}
}
async function probeControlEndpoint(meta,{fetchImpl=globalThis.fetch,timeoutMs=900}={}){
 try{
  if(typeof fetchImpl!=='function')return false
  const response=await fetchImpl(`http://127.0.0.1:${meta.port}/${meta.nonce}/health`,{method:'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(timeoutMs)})
  const row=await response.json()
  return response.status===200&&row?.ok===true&&row.id===meta.id
 }catch{return false}
}
// Only the generated fixed sibling HTML is launchable; never accept a user path.
// Prefer the detached worker's loopback page so the stop action remains usable
// after DSH has fully exited. The file page is a read-only fallback.
export async function openPortableDisasterStatus(root,{spawnImpl=spawn,platform=process.platform,probeImpl=probeControlEndpoint,pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const job=readPortableDisasterJob(root),file=portableDisasterStatusPath(root)
 if(job.status==='idle'||job.offlineStatusPath!==file)throw Error('尚无离线恢复进度页')
 const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink())throw Error('离线恢复进度页不是普通文件')
 let target=file
 for(let attempt=0;attempt<5;attempt++){
  const meta=readControlMeta(root,job.id)
  if(meta&&await probeImpl(meta)){target=`http://127.0.0.1:${meta.port}/${meta.nonce}/`;break}
  if(attempt<4&&active(readPortableDisasterJob(root)))await pause(120)
 }
 const exe=platform==='win32'?join(process.env.SystemRoot||'C:\\Windows','explorer.exe'):platform==='darwin'?'open':'xdg-open'
 await new Promise((resolve,reject)=>{const child=spawnImpl(exe,[target],{cwd:dirname(root),detached:true,stdio:'ignore',windowsHide:true,shell:false});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve()})})
 return {ok:true,opened:true,interactive:target!==file}
}

const eventPath=root=>root+'.portable-disaster-events.json'
const phaseNames={'wait-exit':'等待 DSH 完全退出',validate:'核验备份',inventory:'核验原资料',stage:'构建恢复临时目录',verify:'复核文件','switch-wait':'等待目录释放（有限重试）',switch:'原子切换资料目录','verify-live':'复核切换结果',done:'已完成'}
const localTime=at=>new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'shortOffset'}).format(new Date(at))
const statusNames={waiting:'已预约',running:'恢复中',completed:'恢复完成',failed:'恢复未完成',cancelled:'已取消'}
const escapeHtml=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function readDisasterEvents(root,id){
 try{const row=JSON.parse(read(eventPath(root),131072));return row.id===id&&Array.isArray(row.events)?row.events:[]}catch{return []}
}
function offlineStatusView(root,job,event={}){
 const memoryScope=job.scope==='memory',labels=memoryScope?{'wait-exit':'等待 DSH 完全退出',validate:'核验记忆备份与角色身份',inventory:'核验当前记忆原件',stage:'构建记忆回退临时目录',verify:'复核记忆文件','switch-wait':'等待记忆目录释放（有限重试）',switch:'原子切换记忆目录','verify-live':'复核记忆回退结果'}:phaseNames
 const keys=['wait-exit','validate','inventory','stage','verify','switch','verify-live']
 const phase=job.phase==='switch-wait'?'switch':job.phase
 const current=keys.indexOf(phase),uncertain=job.status==='failed'&&(()=>{try{assertColdRestoreClear(root);return false}catch{return true}})()
 const stopRequested=active(job)&&(()=>{try{return portableDisasterStopRequested(root,job.id)}catch{return true}})()
 const control=active(job)?readControlMeta(root,job.id):null
 const steps=keys.map((key,index)=>{
  let state='pending',stateLabel='等待'
  if(uncertain){state='uncertain';stateLabel='待核查'}
  else if(job.status==='completed'){state='done';stateLabel='完成'}
  else if(index<current){state='done';stateLabel='完成'}
  else if(index===current){
   if(job.status==='failed'){state='error';stateLabel='失败'}
   else if(job.status==='cancelled'){state='cancelled';stateLabel='已取消'}
   else {state='active';stateLabel=job.status==='waiting'?'等待退出':'执行中'}
  }
  return {key,label:labels[key]||key,state,stateLabel}
 })
 const done=steps.filter(x=>x.state==='done').length,total=steps.length,detail=job.switchDetail||{}
 const conflicts=(job.conflictProcesses||[]).slice(0,20).map(p=>({name:String(p.name||'').replace(/[^a-z0-9 ._-]/gi,'').slice(0,80),pid:Number(p.pid)||0}))
 const statusLabel=job.rollbackVerified===true&&!uncertain?'已安全回滚':statusNames[job.status]||'未知状态'
 const phaseLabel=labels[job.phase]||phaseNames[job.phase]||'状态未知'
 const completed=memoryScope?'人生记忆已回退至备份状态。现在可以启动 DSH，核验记忆索引及运行状态；当前业务配置、存储路由和账号绑定保持不变。':'恢复已完成。现在可以启动 DSH，核验运行环境、B站登录及授权后手动开启总开关。'
 const cancelled=memoryScope?'人生记忆回退已安全停止，原记忆目录已保留或完成事务回退。现在可以重新启动 DSH。':'恢复已安全停止，原资料未切换或已完成事务回退。现在可以重新启动 DSH。'
 const failed=job.status==='failed'&&!uncertain?'恢复未完成；当前未检测到启动冻结。若无核验回执，请检查原资料，不要把未完成的恢复视为成功。':memoryScope?'人生记忆回退未完成，请保留原记忆、临时目录及冻结记录，核验回退结果。':'恢复失败，请保留原件、临时目录及冻结记录，核验恢复结果。'
 const message=job.rollbackVerified===true&&!uncertain?'覆盖恢复未成功，但原资料已核验并安全回滚。请重启 DSH，核验运行条件后手动开启总开关。':uncertain?'恢复事务尚未完整结算，保持冻结。请完全退出 DSH 和测试程序，再使用下方本机安全回滚入口；请勿强行启动或删除原件。':active(job)?'请保持 DSH 完全退出。本页显示离线助手已落盘的真实阶段；动态状态每 2 秒刷新。':job.status==='completed'?completed:job.status==='cancelled'?cancelled:failed
 let rollbackLauncherReady=false;try{const st=lstatSync(portableDisasterRollbackPath(root));rollbackLauncherReady=st.isFile()&&!st.isSymbolicLink()}catch{}
 return {rollbackLauncherReady,rollbackFile:basename(portableDisasterRollbackPath(root)),rollbackVerified:job.rollbackVerified===true&&!uncertain,rollbackAvailable:uncertain&&fenceBoundToJob(root,job.id),id:job.id,scope:memoryScope?'memory':'disaster',title:memoryScope?'人生记忆回退':'灾难恢复',status:job.status,statusLabel,phase:job.phase||'',phaseLabel,
  reason:String(job.reason||''),message,steps,done,total,percent:Math.round(done/total*100),active:active(job),canStop:canStopPortableDisaster(job)&&!stopRequested,
  cancelRequested:stopRequested,uncertain,detail:{operation:String(detail.operation||''),attempt:detail.attempt||0,errorCode:String(detail.errorCode||''),retry:detail.retry===true},
  conflicts,controlUrl:control?`http://127.0.0.1:${control.port}/${control.nonce}/`:'',
  updatedAt:event.at||job.createdAt||new Date().toISOString(),createdAt:job.createdAt||'',localTime:localTime(event.at||job.createdAt||new Date().toISOString())}
}
function offlineStatusHtml(view){
 const steps=view.steps.map(step=>`<li data-state="${escapeHtml(step.state)}"><span class="step-main"><i class="step-dot" aria-hidden="true"></i><span>${escapeHtml(step.label)}</span></span><strong>${escapeHtml(step.stateLabel)}</strong></li>`).join('')
 const candidates=view.conflicts.map(p=>escapeHtml(p.name)+' (PID '+p.pid+')').join('、')
 const detail=[view.detail.operation?('操作：'+view.detail.operation):'',view.detail.attempt?('尝试：'+view.detail.attempt):'',view.detail.errorCode?('错误代码：'+view.detail.errorCode):'',view.detail.retry?'正在进行有限重试':''].filter(Boolean).join(' · ')
 const stopText=view.status==='waiting'?'取消预约':view.canStop?'请求安全停止':'当前阶段不可中断'
 const stopHelp=view.status==='waiting'?'取消后不会执行覆盖；原资料保持不变。':view.canStop?'只提交停止请求；离线助手会在安全检查点完成事务回退并核验原件。':'已进入原子切换或最终复核阶段，不能强行中断。'
 const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">${view.active?'<meta http-equiv="refresh" content="2">':''}<title>大肥鱼 · ${escapeHtml(view.title)}</title><style>
:root{color-scheme:light dark;--accent:#16866f;--warn:#b7791f;--danger:#c0443b;--line:color-mix(in srgb,CanvasText 18%,transparent);--muted:color-mix(in srgb,CanvasText 68%,transparent)}
*{box-sizing:border-box}body{font:15px/1.55 system-ui,"Segoe UI",sans-serif;background:Canvas;color:CanvasText;margin:0;padding:clamp(12px,3vw,28px)}main{max-width:760px;margin:clamp(8px,4vh,38px) auto;padding:clamp(18px,3vw,30px);border:1px solid var(--line);border-radius:20px;background:Canvas;box-shadow:0 18px 48px #00000012}.top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.eyebrow{font-size:12px;color:var(--muted);font-weight:700;letter-spacing:.06em}.pill{display:inline-flex;align-items:center;border-radius:99px;padding:4px 11px;background:color-mix(in srgb,var(--accent) 13%,Canvas);color:var(--accent);font-size:12px;font-weight:750}.pill[data-status="failed"]{color:var(--danger);background:color-mix(in srgb,var(--danger) 12%,Canvas)}.pill[data-status="waiting"],.pill[data-status="running"]{color:var(--warn);background:color-mix(in srgb,var(--warn) 13%,Canvas)}h1{font-size:clamp(23px,4vw,30px);line-height:1.2;margin:9px 0 5px}.sub{color:var(--muted);margin:0 0 18px}.warning{padding:13px 15px;border:1px solid color-mix(in srgb,var(--warn) 48%,var(--line));border-radius:13px;background:color-mix(in srgb,var(--warn) 9%,Canvas);margin:14px 0}.progress-card{padding:15px;border:1px solid var(--line);border-radius:14px;margin:16px 0}.progress-head{display:flex;justify-content:space-between;gap:10px;align-items:center;font-weight:700}.progress-track{height:9px;background:color-mix(in srgb,CanvasText 12%,Canvas);border-radius:99px;overflow:hidden;margin:11px 0 5px}.progress-fill{height:100%;width:${view.percent}%;border-radius:99px;background:linear-gradient(90deg,#1a9b7b,#56b99c);transition:width .35s ease}.progress-caption{font-size:12px;color:var(--muted)}ol{list-style:none;padding:0;margin:12px 0}.steps li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 3px;border-bottom:1px solid var(--line)}.step-main{display:flex;align-items:center;gap:11px;min-width:0}.step-main>span{overflow-wrap:anywhere}.step-dot{width:19px;height:19px;border:1.5px solid var(--line);border-radius:50%;display:inline-grid;place-items:center;flex:none}.steps li[data-state="done"] .step-dot{background:var(--accent);border-color:var(--accent)}.steps li[data-state="done"] .step-dot:after{content:"✓";font-size:12px;color:white;font-style:normal}.steps li[data-state="active"] .step-dot{border:2px solid color-mix(in srgb,var(--accent) 25%,transparent);border-top-color:var(--accent);animation:spin .85s linear infinite}.steps li[data-state="error"]{color:var(--danger)}.steps li[data-state="error"] .step-dot{border-color:var(--danger)}.steps li[data-state="cancelled"] .step-dot{border-color:var(--warn)}.steps li strong{font-size:12px;white-space:nowrap;color:var(--muted)}.steps li[data-state="active"] strong{color:var(--accent)}.detail{color:var(--muted);font-size:12px;margin:7px 0}.stop-panel{border:1px solid var(--line);border-radius:14px;padding:15px;margin:18px 0 12px}.stop-panel h2{font-size:15px;margin:0 0 5px}.stop-panel p{font-size:13px;color:var(--muted);margin:4px 0 12px}.stop-button{border:0;border-radius:10px;background:#a93632;color:white;font-weight:750;padding:11px 16px;min-height:42px;cursor:pointer}.stop-button:disabled{opacity:.48;cursor:not-allowed}.stop-button:focus-visible{outline:3px solid #4c9ed9;outline-offset:3px}.stop-feedback{font-size:13px;min-height:20px;margin-top:8px;color:var(--muted)}.conflict{border:1px solid color-mix(in srgb,var(--warn) 45%,var(--line));border-radius:12px;padding:12px;margin:12px 0}.footer{font-size:12px;color:var(--muted);margin-top:17px}.readonly-note{font-size:12px;color:var(--muted);margin-top:8px}@keyframes spin{to{transform:rotate(360deg)}}@media(max-width:520px){main{border-radius:15px}.steps li{align-items:flex-start}.steps li strong{white-space:normal;text-align:right}}@media(prefers-reduced-motion:reduce){.progress-fill{transition:none}.steps li[data-state="active"] .step-dot{animation:none;border-color:var(--accent)}}
</style></head><body><main>
<div class="top"><span class="eyebrow">大肥鱼 · 本机离线维护</span><span class="pill" id="status-pill" data-status="${escapeHtml(view.status)}">${escapeHtml(view.statusLabel)}</span></div>
<h1 id="page-title">${escapeHtml(view.title)} · ${escapeHtml(view.statusLabel)}</h1><p class="sub" id="phase-label">${escapeHtml(view.phaseLabel)}</p>
${view.active?'<div class="warning" id="restore-warning">恢复中请勿启动 DSH（包括托盘进程）。若误启动，请立即完全退出；助手仍会复核停机状态。</div>':''}
<section class="progress-card" aria-label="恢复阶段进度"><div class="progress-head"><span>恢复进度</span><span id="progress-count">${view.done} / ${view.total} 个阶段</span></div><div class="progress-track" role="progressbar" aria-label="已完成阶段" aria-valuemin="0" aria-valuemax="${view.total}" aria-valuenow="${view.done}"><div class="progress-fill" id="progress-fill"></div></div><div class="progress-caption">按真实完成阶段统计，不用估算文件百分比。</div></section>
<ol class="steps" id="stage-list">${steps}</ol>
${detail?`<p class="detail" id="stage-detail">${escapeHtml(detail)}</p>`:'<p class="detail" id="stage-detail"></p>'}
<div class="conflict" id="conflict-box"${!view.active||!candidates?' hidden':''}><strong>仍有相关进程</strong><p id="conflict-processes">${candidates}</p><small>进程候选不等于实际句柄占用；请完全退出 DSH 后等待重新检测。</small></div>
<p id="status-message">${escapeHtml(view.message)}</p>${view.reason?`<p id="failure-reason" class="detail">原因：${escapeHtml(view.reason)}</p>`:'<p id="failure-reason" class="detail"></p>'}
${view.active?`<section class="stop-panel" id="stop-panel"><h2>安全停止</h2><p id="stop-help">${escapeHtml(stopHelp)}</p><button class="stop-button" id="stop-button" type="button" disabled>${escapeHtml(stopText)}</button><div class="stop-feedback" id="stop-feedback" role="status" aria-live="polite">${view.canStop?'交互页面可请求停止；若链接不可用，可使用停机维护命令取消预约或请求安全停止。':'当前阶段不允许停止。'}</div><div class="readonly-note" id="readonly-note">如果当前是只读文件页，请打开下方的本机交互助手链接以使用停止控制。</div>${view.controlUrl?`<p class="detail" id="control-link"><a href="${escapeHtml(view.controlUrl)}" rel="noopener noreferrer">打开可交互恢复助手 ↗</a></p>`:''}</section>`:''}
<section class="stop-panel" id="rollback-panel"><h2>停机安全回滚</h2><p id="rollback-help">${view.rollbackVerified?'已核验回滚，无需再次操作。':view.active?'恢复正在执行，先等待或请求安全停止；不要运行回滚启动器。':view.rollbackAvailable?'恢复事务未结算。完全退出 DSH 和相关程序后，使用下方启动器回滚。':'没有已确认可由本预约回滚的事务；请勿强行解除冻结。'}</p><p>在 Windows 文件资源管理器中打开本页所在文件夹，双击 <strong>${escapeHtml(view.rollbackFile)}</strong>，按窗口提示确认。${view.rollbackLauncherReady?`<a id="rollback-file-link" href="${escapeHtml(encodeURIComponent(view.rollbackFile))}" download>获取回滚启动器</a>（浏览器可能只保存文件，仍须手动双击）。`:"若启动器不存在，请保留现场，不要自行删除冻结文件。"}无需源码或管理中心。浏览器不能直接执行本机程序。</p><p>回滚仅针对当前未结算的预约，核验失败会保持保护；不会删除保留原件或临时目录。</p></section>
<p class="footer">预约编号：<span id="job-id">${escapeHtml(view.id)}</span><br>最后记录（本机时间）：<time datetime="${escapeHtml(view.updatedAt)}" title="UTC ${escapeHtml(view.updatedAt)}" id="updated-at">${escapeHtml(view.localTime)}</time> · 不需要 DSH 或互联网。</p>
</main><!-- DSH_OFFLINE_CONTROL_BOOTSTRAP --><script>
(()=>{const control=window.__dshOfflineControl;if(!control)return;const $=id=>document.getElementById(id);let poller=0,canStop=control.canStop;const stop=$('stop-button'),feedback=$('stop-feedback'),readonly=$('readonly-note');if(readonly)readonly.hidden=true;const rollbackLink=$('rollback-file-link');if(rollbackLink)rollbackLink.hidden=true;const controlLink=$('control-link');if(controlLink)controlLink.hidden=true;if(feedback)feedback.textContent=control.canStop?'本机控制通道已连接；停止请求会在安全检查点回退并核验原件。':'当前阶段不允许停止。';
 const render=data=>{if(!data)return;const pill=$('status-pill'),title=$('page-title'),phase=$('phase-label'),count=$('progress-count'),fill=$('progress-fill'),list=$('stage-list'),message=$('status-message'),failure=$('failure-reason'),detail=$('stage-detail'),updated=$('updated-at'),panel=$('stop-panel');document.title='大肥鱼 · '+data.title;title.textContent=data.title+' · '+data.statusLabel;phase.textContent=data.phaseLabel;pill.textContent=data.statusLabel;pill.dataset.status=data.status;count.textContent=data.done+' / '+data.total+' 个阶段';fill.style.width=data.percent+'%';fill.parentElement?.setAttribute('aria-valuenow',String(data.done));list.replaceChildren(...data.steps.map(step=>{const li=document.createElement('li');li.dataset.state=step.state;const main=document.createElement('span');main.className='step-main';const dot=document.createElement('i');dot.className='step-dot';dot.setAttribute('aria-hidden','true');const label=document.createElement('span');label.textContent=step.label;main.append(dot,label);const state=document.createElement('strong');state.textContent=step.stateLabel;li.append(main,state);return li}));message.textContent=data.message;const warning=$('restore-warning');if(warning)warning.hidden=!data.active;const conflict=$('conflict-box'),conflictProcesses=$('conflict-processes');if(conflict&&conflictProcesses){const rows=Array.isArray(data.conflicts)?data.conflicts:[];conflict.hidden=!data.active||!rows.length;conflictProcesses.textContent=rows.map(p=>p.name+' (PID '+p.pid+')').join('、')}const rollback=$('rollback-help');if(rollback)rollback.textContent=data.rollbackVerified?'已核验回滚，无需再次操作。':data.active?'恢复正在执行，先等待或请求安全停止；不要运行回滚启动器。':data.rollbackAvailable?'恢复事务未结算。完全退出 DSH 和相关程序后，使用下方启动器回滚。':'没有已确认可由本预约回滚的事务；请勿强行解除冻结。';if(failure)failure.textContent=data.reason?'原因：'+data.reason:'';if(!data.active&&poller)window.clearInterval(poller);detail.textContent=[data.detail.operation?'操作：'+data.detail.operation:'',data.detail.attempt?'尝试：'+data.detail.attempt:'',data.detail.errorCode?'错误代码：'+data.detail.errorCode:'',data.detail.retry?'正在进行有限重试':''].filter(Boolean).join(' · ');updated.dateTime=data.updatedAt;updated.title='UTC '+data.updatedAt;updated.textContent=data.localTime;if(panel){panel.hidden=!data.active;if(stop){canStop=data.canStop;stop.disabled=!canStop;stop.textContent=data.cancelRequested?'等待安全停止…':data.status==='waiting'?'取消预约':data.canStop?'请求安全停止':'当前阶段不可中断';$('stop-help').textContent=data.status==='waiting'?'取消后不会执行覆盖；原资料保持不变。':data.canStop?'只提交停止请求；离线助手会在安全检查点完成事务回退并核验原件。':'已进入原子切换或最终复核阶段，不能强行中断。';if(data.cancelRequested)feedback.textContent='停止请求已提交，等待事务安全结算。'}}};
 const refresh=async()=>{try{const response=await fetch(control.basePath+'status',{cache:'no-store',credentials:'omit'});if(!response.ok)throw Error('状态读取失败');render(await response.json())}catch(error){if(feedback)feedback.textContent='控制通道暂不可用；状态文件仍保留，请勿强行中断。'}};
 if(stop){stop.disabled=!control.canStop;if(!control.canStop)stop.textContent='当前阶段不可中断';stop.addEventListener('click',async()=>{if(stop.disabled||!canStop)return;stop.disabled=true;stop.textContent='正在提交…';feedback.textContent='正在向离线助手提交安全停止请求…';try{const response=await fetch(control.basePath+'stop',{method:'POST',cache:'no-store',credentials:'omit',headers:{'content-type':'application/json','x-dsh-offline-control':control.token},body:JSON.stringify({id:control.id})});const result=await response.json();if(!response.ok||result.ok!==true)throw Error(result.error||'停止请求未被接受');feedback.textContent=result.requested?'已请求安全停止；等待事务回退与原件核验。':'预约已取消；没有执行覆盖。';await refresh()}catch(error){feedback.textContent=String(error.message||error);stop.disabled=true;await refresh()}})}
 refresh();poller=window.setInterval(refresh,2000);
})();
</script></body></html>`
 return html
}
function saveDisasterJob(root,job){
 atomic(jobPath(root),job)
 // The launcher survives the detached worker and the host shutdown.
 if(job.status==='failed')try{writeRollbackLauncher(root,job)}catch{/* no change to transaction authority */}
 // The diagnostic projection contains no backup contents, paths, account or token.
 // The loopback control token is injected only into an authenticated HTTP response,
 // never persisted in the status HTML, event ledger or job record.
 try{
  const detail=job.switchDetail||{},event={at:new Date().toISOString(),status:job.status,phase:job.phase,workerPid:job.workerPid||null,workerRuntime:['standalone-node','native-node','host-runtime'].includes(job.workerRuntime)?job.workerRuntime:null,operation:detail.operation||null,attempt:detail.attempt||null,errorCode:detail.errorCode||null,retry:detail.retry===true,reusedStage:detail.reusedStage===true||job.result?.reusedStage===true,conflictProcesses:(job.conflictProcesses||[]).slice(0,20).map(p=>({name:String(p.name||'').replace(/[^a-z0-9 ._-]/gi,'').slice(0,80),pid:Number(p.pid)||0}))}
  const events=readDisasterEvents(root,job.id).slice(-39);events.push(event);atomic(eventPath(root),{version:1,id:job.id,events})
  let uncertain=false;if(job.status==='failed')try{assertColdRestoreClear(root)}catch{uncertain=true}
  const view=offlineStatusView(root,job,event),file=portableDisasterStatusPath(root),tmp=file+'.'+randomUUID()+'.tmp',html=offlineStatusHtml({...view,uncertain})
  try{writeFileSync(tmp,html,{flag:'wx',mode:0o600});renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}
 }catch{}
}

export function portableDisasterPreview(root,business,memory,scope='disaster'){
 if(!['disaster','memory'].includes(scope)||scope==='memory'&&business&&memory)throw Error('恢复范围不合法')
 const clearMissingLongTerm=scope==='memory'&&Boolean(business)&&!Object.keys(business.files||{}).some(name=>name.startsWith('long-term-memory/'))
 const scoped=scope==='memory'&&business?businessMemoryRollbackSource(root,business,{clearMissingLongTerm}):memory
 const plan=scope==='memory'?portableDisasterPlan(null,scoped):portableDisasterPlan(business,memory),currentCharacterId=character(root)
 // Bind the actual original business source; never trust a browser-synthesized memory package.
 const revision=hash(JSON.stringify(scope==='disaster'?[currentCharacterId,business||null,memory||null]:business?[scope,currentCharacterId,business,'business-memory',...(clearMissingLongTerm?['clear-missing-long-term']:[])]:[scope,currentCharacterId,memory]))
 if(scope==='memory')validatePortableMemoryRollback(root,scoped)
 return {...plan.summary,currentCharacterId,revision,scope,requiresStop:true,...(scope==='memory'?{memorySource:business?'business':'standalone',clearMissingLongTerm}:{})}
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
 if(row.status==='failed')try{return withDurableFileLock(jobPath(root)+'.lock',()=>{
  const latest=readPortableDisasterJob(root);if(latest.status!=='failed')return latest
  let clear=false;try{assertColdRestoreClear(root);clear=true}catch{}
  // Old releases did not persist a rollback receipt. Absence of the fence
  // proves only absence of the fence, never restoration of the originals.
  const next=clear&&!latest.rollbackVerified&&/保持启动冻结|启动保持冻结|保持冻结|rollback-full/.test(latest.reason||'')?{...latest,reason:'上次恢复未完成；当前未检测到恢复冻结。旧版未记录回滚核验回执，请检查原资料后再启用。',originalFailureReason:latest.reason||'',conflictProcesses:[]}:latest
  if(next!==latest||options.refreshPresentation)saveDisasterJob(root,next);return next
 },{staleMs:0})}catch(e){if(e.code==='LEDGER_BUSY')return row;throw e}
 if(options.refreshPresentation&&['cancelled','completed'].includes(row.status))try{return withDurableFileLock(jobPath(root)+'.lock',()=>{const latest=readPortableDisasterJob(root);if(['cancelled','completed'].includes(latest.status)){try{writeRollbackLauncher(root,latest)}catch{};saveDisasterJob(root,latest)}return latest},{staleMs:0})}catch(e){if(e.code==='LEDGER_BUSY')return row;throw e}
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
export function queuePortableDisaster({root,business,memory,revision,confirmed,scope='disaster',clearMissingLongTerm=false,localAccountChoice=null,workerScript,parentPid=process.pid,spawnImpl=spawn,resolveRuntime=resolvePortableDisasterRuntime}){
 root=validateLocalDataPath(root);assertColdRestoreClear(root)
 return withDurableFileLock(offlineReservationLock(root),()=>withDurableFileLock(jobPath(root)+'.lock',()=>{
  if(active(reconcileDisasterUnlocked(root)))throw Error('已有待执行灾难恢复')
  if(['waiting','running'].includes(readMigrationJob(root).status)||readCleanupJob(root).status==='waiting')throw Error('请先结束数据迁移或旧模型清理')
  if(localAccountChoice&&(scope!=='disaster'||!/^\d{1,19}$/.test(localAccountChoice.uid)||! /^[a-f0-9]{64}$/.test(localAccountChoice.digest)))throw Error('本机账号预确认资料不合法')
  const preview=portableDisasterPreview(root,business,memory,scope)
  if(confirmed!==true||revision!==preview.revision)throw Error('备份或当前角色已变化，请重新核验并确认覆盖')
  if(preview.clearMissingLongTerm&&clearMissingLongTerm!==true)throw Error('请明确确认清空旧备份未包含的长期记忆')
  const id=randomUUID(),dir=folder(root,id);rmSync(controlPath(root),{force:true});mkdirSync(dir,{mode:0o700})
  const sources={}
  for(const [name,value] of Object.entries({business,memory}))if(value){const content=JSON.stringify(value);writeFileSync(join(dir,name+'.json'),content,{flag:'wx',mode:0o600});sources[name]=hash(content)}
  const runtime=resolveRuntime({root,script:workerScript})
  let job={version:1,id,status:'waiting',safeStop:true,scope,parentPid,workerRuntime:runtime.source,currentCharacterId:preview.currentCharacterId,revision,sources,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+MAX).toISOString(),phase:'wait-exit',offlineStatusPath:portableDisasterStatusPath(root),...(preview.clearMissingLongTerm?{clearMissingLongTerm:true}:{}),...(localAccountChoice?{localAccountChoice}: {})}
  try{writeRollbackLauncher(root,job,runtime)}catch{/* presentation only; preserve the existing recovery path */}
  saveDisasterJob(root,job)
  try{
   // Windows refuses to rename a directory that is still a process CWD.
   // Never let the detached worker inherit a DSH working directory inside bili-duty.
   const child=spawnImpl(runtime.runtime,[workerScript,'run-portable-overwrite-request','--root',root,'--job-id',id],{cwd:dirname(root),detached:true,stdio:'ignore',windowsHide:true,shell:false,env:runtime.env})
   child?.on?.('error',()=>{})
   if(!child?.pid)throw Error('离线恢复助手启动失败')
   job={...job,workerPid:child.pid};saveDisasterJob(root,job);child.unref?.()
  }catch(e){saveDisasterJob(root,{...job,status:'failed',reason:'离线恢复助手启动失败'});throw e}
  return {ok:true,scheduled:true,id,status:'waiting',offlineStatusPath:job.offlineStatusPath,message:'已确认覆盖。请彻底退出 DSH，等待离线恢复完成后重新打开。'}
 }))
}
async function runPortableDisasterJobCore({root,jobId,isAlive=processAlive,inspectProcesses=()=>inspectPortableDisasterProcesses(root,jobId,{isAlive}),now=Date.now,pause=ms=>new Promise(r=>setTimeout(r,ms)),pauseSync=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms)}){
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
  const conflictProcesses=parentAlive?[{name:'DSH parent',pid:job.parentPid}]:processes.conflictProcesses||[]
  if(current.reason!==reason||JSON.stringify(current.conflictProcesses||[])!==JSON.stringify(conflictProcesses))try{withDurableFileLock(jobPath(root)+'.lock',()=>{const latest=readPortableDisasterJob(root);if(latest.id===jobId&&latest.status==='waiting'){job=latest;save({reason,conflictProcesses})}})}catch(e){if(e.code!=='LEDGER_BUSY')throw e}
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
   if(preview.revision!==job.revision||Boolean(preview.clearMissingLongTerm)!==(job.clearMissingLongTerm===true))throw Error('备份预览或清空长期记忆确认已变化')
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
   try{result=restore({root,portableJobId:jobId,snapshot:sources.business,memory:sources.memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',localAccountChoice:job.localAccountChoice||null,clearMissingLongTerm:job.clearMissingLongTerm===true,checkStopped,progress})}
   catch(e){if(stopObserved){
    // Only acknowledge cancellation after the existing rollback removes the fence.
    assertColdRestoreClear(root);save({status:'cancelled',reason:'已在安全检查点停止恢复，原资料未切换或已核验回退'});return {ok:false,cancelled:true,reason:job.reason}
   }throw e}
   save({status:'completed',phase:'done',result});return result
  }catch(e){return fail(e?.message||e)}
 })
}
async function startPortableDisasterControl(root,jobId){
 const token=randomBytes(32).toString('base64url'),nonce=randomBytes(18).toString('hex')
 let pageOpened=false,port=0,server,tokenConsumed=false
 const respond=(res,status,payload,type='application/json; charset=utf-8')=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});res.end(type.startsWith('application/json')?JSON.stringify(payload):payload)}
 server=createServer(async(req,res)=>{
  const address=String(req.socket?.remoteAddress||''),loopback=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address),host=String(req.headers.host||'')
  if(!loopback||host!==`127.0.0.1:${port}`){respond(res,403,{ok:false,error:'仅允许本机恢复助手控制'});return}
  const base=`/${nonce}/`,path=String(req.url||'')
  if(req.method==='GET'&&path===base+'health'){respond(res,200,{ok:true,id:jobId});return}
  if(req.method==='GET'&&path===base+'status'){
   try{const job=readPortableDisasterJob(root);if(job.id!==jobId){respond(res,404,{ok:false,error:'恢复预约已变化'});return}
    const events=readDisasterEvents(root,jobId),view=offlineStatusView(root,job,events.at(-1)||{});respond(res,200,view)
   }catch{respond(res,409,{ok:false,error:'恢复状态暂不可读'})}return
  }
  if(req.method==='GET'&&path===base){
   try{
    const job=readPortableDisasterJob(root);if(job.id!==jobId||job.status==='idle'){respond(res,404,{ok:false,error:'恢复预约已变化'});return}
    const file=portableDisasterStatusPath(root),st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.size>512000)throw Error('恢复状态页不安全')
    const view=offlineStatusView(root,job,readDisasterEvents(root,jobId).at(-1)||{})
    const boot=`<script>window.__dshOfflineControl=${JSON.stringify({basePath:base,token,id:jobId,canStop:view.canStop})};</script>`
    const html=offlineStatusHtml(view).replace(/<meta http-equiv="refresh" content="2">/i,'').replace('<!-- DSH_OFFLINE_CONTROL_BOOTSTRAP -->',boot)
    pageOpened=true;respond(res,200,html,'text/html; charset=utf-8');return
   }catch{respond(res,409,{ok:false,error:'恢复状态页暂不可用'})}return
  }
  if(req.method==='POST'&&path===base+'stop'){
   if(tokenConsumed){respond(res,409,{ok:false,error:'本次恢复控制凭据已使用'});return}
   const expectedOrigin=`http://127.0.0.1:${port}`
   if(String(req.headers.origin||'')!==expectedOrigin||!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json')){respond(res,403,{ok:false,error:'停止请求来源不合法'});return}
   const supplied=Buffer.from(String(req.headers['x-dsh-offline-control']||'')),expected=Buffer.from(token)
   if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected)){respond(res,403,{ok:false,error:'恢复控制凭据无效'});return}
   let raw='';try{for await(const chunk of req){raw+=chunk;if(raw.length>2048)throw Error('停止请求过大')}}catch{respond(res,413,{ok:false,error:'停止请求无效'});return}
   let body;try{body=JSON.parse(raw)}catch{respond(res,400,{ok:false,error:'停止请求格式无效'});return}
   if(body?.id!==jobId){respond(res,409,{ok:false,error:'恢复预约已变化'});return}
   try{const result=cancelPortableDisaster(root,jobId);if(result.requested===true||result.status==='cancelled')tokenConsumed=true;respond(res,200,{ok:true,...result})}
   catch(error){respond(res,409,{ok:false,error:String(error?.message||error).slice(0,180)})}return
  }
  respond(res,404,{ok:false,error:'未知恢复助手请求'})
 })
 server.requestTimeout=5000;server.headersTimeout=7000;server.keepAliveTimeout=2000
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  port=server.address()?.port||0
  if(!port)throw Error('离线恢复控制通道启动失败')
  rmSync(controlPath(root),{force:true})
  atomic(controlPath(root),{version:1,id:jobId,port,nonce,createdAt:new Date().toISOString()})
  await withDurableFileLockAsync(jobPath(root)+'.lock',()=>{const latest=readPortableDisasterJob(root);if(latest.id!==jobId||latest.status!=='waiting')throw Error('恢复预约已变化');saveDisasterJob(root,latest)},{waitMs:2000})
 }catch(error){try{server.close();server.closeAllConnections?.()}catch{};try{const row=JSON.parse(readFileSync(controlPath(root),'utf8'));if(row.id===jobId&&row.nonce===nonce)rmSync(controlPath(root),{force:true})}catch{};throw error}
 return {pageOpened:()=>pageOpened,close:async()=>{
  if(pageOpened)await new Promise(resolve=>setTimeout(resolve,2200))
  await new Promise(resolve=>{try{server.close(()=>resolve());server.closeAllConnections?.()}catch{resolve()}})
  try{const row=JSON.parse(readFileSync(controlPath(root),'utf8'));if(row.id===jobId)rmSync(controlPath(root),{force:true})}catch{}
 }}
}
// Keep the loopback server responsive while the restore thread hashes files,
// renames directories or waits synchronously. Same PID, same durable stop lock;
// the control thread never performs restore writes.
async function startIsolatedDisasterControl(root,jobId){
 const worker=new Worker(new URL(import.meta.url),{workerData:{portableDisasterControl:true,root,jobId}})
 let exited=false
 const exit=new Promise(resolve=>worker.once('exit',()=>{exited=true;resolve()}))
 try{await new Promise((resolve,reject)=>{
  worker.on('error',reject)
  worker.once('exit',code=>reject(Error('恢复控制线程退出：'+code)))
  worker.once('message',msg=>msg?.ready===true?resolve():reject(Error('恢复控制线程未就绪')))
 })}catch(error){await worker.terminate();throw error}
 return {close:async()=>{if(!exited)worker.postMessage('close');await exit}}
}
if(!isMainThread&&workerData?.portableDisasterControl===true){
 try{
  const control=await startPortableDisasterControl(workerData.root,workerData.jobId)
  parentPort.once('message',async message=>{if(message==='close'){try{await control.close()}finally{parentPort.close()}}})
  parentPort.postMessage({ready:true})
 }catch{parentPort.postMessage({ready:false});parentPort.close()}
}
export async function runPortableDisasterJob(options){
 const root=validateLocalDataPath(options.root),job=readPortableDisasterJob(root)
 if(job.status!=='waiting'||job.id!==options.jobId||job.parentPid===process.pid)throw Error('灾难恢复预约不匹配')
 let control=null
 try{control=await startIsolatedDisasterControl(root,job.id)}catch{/* The original file-based progress page remains available if loopback hosting fails. */}
 try{return await runPortableDisasterJobCore({...options,root})}
 finally{if(control)await control.close()}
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
