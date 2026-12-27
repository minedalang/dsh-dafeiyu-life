// Update the profile which actually supplied this running package, not a
// guessed desktop/web profile. All installation remains owned by the DSH CLI.
import {readFileSync,realpathSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {readJson,writeJson} from './state.mjs'
import {runDshUpgradeProcess,describeDshUpgradeLaunch} from './dsh-upgrade-process.mjs'
import {runDshmPluginInstall,readDshmPluginReceipt,dshmInstallQueueReady} from './dshm-plugin-upgrade.mjs'
const NAME='dsh-dafeiyu-life'
// Only released project version forms are comparable. A SemVer precedence
// change is not permission to cross arbitrary storage channels. A dev build
// may explicitly promote to the matching stable version, never downgrade.
const parts=v=>typeof v==='string'&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(dev|rc)\.([1-9]\d*))?$/.exec(v)
const version=v=>Boolean(parts(v))
const channel=p=>p[4]||'stable'
const promotesDev=(x,y)=>x[4]==='dev'&&!y[4]&&x.slice(1,4).every((v,i)=>v===y[i+1])
export function comparePluginVersions(a,b){
 const x=parts(a),y=parts(b)
 if(!x||!y)return null
 for(let i=1;i<=3;i++){const p=BigInt(x[i]),q=BigInt(y[i]);if(p!==q)return p<q?-1:1}
 if(!x[4]||!y[4])return x[4]?-1:y[4]?1:0
 if(x[4]!==y[4])return x[4]<y[4]?-1:1
 const p=BigInt(x[5]),q=BigInt(y[5]);return p===q?0:p<q?-1:1
}
export function evaluatePluginUpdate(current,target){
 const x=parts(current),y=parts(target)
 if(!x||!y)return {hasNew:false,blockedReason:'invalid-version'}
 if(promotesDev(x,y))return {hasNew:true,blockedReason:'',requiresConfirmation:true}
 if(channel(x)!==channel(y))return {hasNew:false,blockedReason:'channel-mismatch'}
 return {hasNew:comparePluginVersions(target,current)>0,blockedReason:''}
}
// Prefer actually eligible candidates, then the newest observation. Preserve
// npm on a tie, and show a different-channel version only as information.
export function selectPluginUpdate(current,npm,github){
 const rows=[{latest:npm,source:'npm'},{latest:github,source:'github'}].filter(r=>version(r.latest)).map(r=>({...r,...evaluatePluginUpdate(current,r.latest)}))
 const eligible=rows.filter(r=>r.hasNew)
 return (eligible.length?eligible:rows).sort((a,b)=>comparePluginVersions(b.latest,a.latest)||0)[0]??{latest:'',source:'npm',hasNew:false,blockedReason:''}
}
const manifest=dir=>{try{const p=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));return p.name===NAME&&version(p.version)?p.version:''}catch{return ''}}
const real=p=>{try{return realpathSync(p)}catch{return ''}}
export function findUpgradeProfile(home,pluginDir){
 const profiles=join(home,'profiles'),loaded=real(pluginDir)
 if(!loaded)return null
 let entries;try{entries=readdirSync(profiles,{withFileTypes:true})}catch{return null}
 const matches=entries.filter(e=>e.isDirectory()||e.isSymbolicLink()).map(e=>({name:e.name,root:join(profiles,e.name),dir:join(profiles,e.name,'node_modules',NAME)})).filter(p=>real(p.dir)===loaded&&manifest(p.dir))
 // A preserved lexical profile symlink identifies the entry. A canonical
 // physical store path (even one inside another profile) is ambiguous if
 // multiple profiles link to it. Never guess from physical containment.
 const inside=matches.filter(p=>resolve(pluginDir)===resolve(p.dir)&&resolve(pluginDir)!==loaded)
 return inside.length===1?inside[0]:matches.length===1?matches[0]:null
}
export function createPluginUpgrade({home,pluginDir,stateDir,current,launch,spawnTo=runDshUpgradeProcess,dshm=false,hostInstall=runDshmPluginInstall,logDiagnostic=()=>{}}){
 const profile=findUpgradeProfile(home,pluginDir)
 const file=profile&&join(stateDir,'plugin-upgrade-'+encodeURIComponent(profile.name)+'.json')
 let receipt=file?readJson(file,null):null,running=false,closed=false,pending=null
 const instance=randomUUID()
 const installed=()=>profile?manifest(profile.dir):''
 const save=(patch,base=receipt)=>{
  const next={...base,...patch,updatedAt:new Date().toISOString()}
  if(file)writeJson(file,next)
  receipt=next
 }
 const status=()=>{
  const disk=installed()
  const idle={ok:true,phase:'idle',current,profile:profile?.name||'',installed:disk}
  // A verified receipt is historical, not an ongoing upgrade. Preserve it
  // for diagnostics, but return normal status even on the first new launch.
  if(!receipt||(receipt.phase==='applied'&&receipt.appliedInstance)||receipt.phase==='dismissed')return idle
  let phase=receipt.phase,reason=receipt.reason||''
  // Host queue has no cancellation after submission. A late receipt may
  // settle an unknown result; never create another request while unresolved.
  if(!running&&reason==='dshm-result-unknown'&&receipt.requestId){
   const late=readDshmPluginReceipt(home,receipt.requestId,receipt.target)
   if(late){
    phase=late.ok&&disk===receipt.target?'restart-required':'failed'
    reason=late.ok?(disk===receipt.target?'':'version-mismatch'):(late.reason||'dshm-install-failed')
    try{save({phase,reason,completed:phase==='restart-required'?3:1,exitCode:late.ok?0:1})}catch{}
   }
  }
  if(!running&&receipt.target){
   if(current===receipt.target&&disk===receipt.target){
    try{save({phase:'applied',reason:'',completed:3,appliedInstance:instance})}catch{}
    return idle
   }
   else if(phase==='restart-required'&&disk===receipt.target&&receipt.instance===instance){reason=''}
   else if(reason==='dshm-result-unknown'){phase='failed'}
   else if(phase!=='failed'){reason=disk===receipt.target?'restart-not-applied':phase==='restart-required'||phase==='applied'?'version-mismatch':'interrupted';phase='failed'}
  }
  return {ok:true,phase,reason,target:receipt.target,from:receipt.from,current,installed:disk,profile:profile?.name||'',completed:phase==='restart-required'?3:receipt.completed||0,exitCode:receipt.exitCode??null,updatedAt:receipt.updatedAt}
 }
 // A previous test/rollback can leave an unverified receipt for a version
 // that is no longer offered. Only a successful fresh registry observation
 // with no newer version, and matching live/disk versions, can retire it.
 // Keep the actual failure evidence, never mark it as applied.
 const reconcileUnavailable=({latest,hasNew,source})=>{
  if(running||!receipt||receipt.instance===instance||!version(latest)||hasNew!==false||source!=='npm'||receipt.source==='github'||!version(current)||installed()!==current)return false
  const previous=status()
  if(previous.reason==='dshm-result-unknown'||previous.phase!=='failed'||!version(previous.target)||previous.target===current)return false
  const observation=evaluatePluginUpdate(current,latest)
  if(observation.hasNew||observation.blockedReason==='invalid-version')return false
  // An official observation of another channel cannot prove that a compatible
  // candidate disappeared. Retire only the exact cross-channel attempt after
  // the loaded and installed versions have both been verified as restored.
  if(observation.blockedReason&&!(previous.target===latest&&evaluatePluginUpdate(current,previous.target).blockedReason==='channel-mismatch'))return false
  try{save({phase:'dismissed',previousPhase:receipt.phase,reason:previous.reason,dismissedReason:observation.blockedReason?'manual-channel-restored':'no-newer-registry-version',checkedLatest:latest});return true}catch{return false}
 }
 const start=({target,source,confirmedTarget})=>{
  if(closed)return {ok:false,error:'大肥鱼正在安全停止，请完全退出并重启 DSH。'}
  if(running)return {...status(),busy:true}
  if(!profile)return {ok:false,error:'无法唯一识别当前插件所属的 DSH Profile；请在宿主插件管理中手动更新。'}
  if(!['npm','github'].includes(source))return {ok:false,error:'未知升级来源。'}
  const policy=evaluatePluginUpdate(current,target)
  if(policy.blockedReason==='channel-mismatch')return {ok:false,reason:'channel-mismatch',error:'目标版本属于不同发行通道，无法确认数据兼容。请保留停机备份，按对应版本指南手动安装。'}
  if(policy.requiresConfirmation&&confirmedTarget!==target)return {ok:false,reason:'confirmation-required',error:'从开发版升级至同一版本的正式版前，请先备份并确认。'}
  if(!policy.hasNew)return {ok:false,reason:policy.blockedReason||'not-newer',error:'目标版本无效或不是当前通道的更高版本，请重新检查更新。'}
  if(dshm&&(source!=='npm'||parts(target)[4]||!dshmInstallQueueReady(home)))return {ok:false,reason:'dshm-installer-unavailable',error:'鸿蒙一键安装仅支持已发行的 npm 正式版且需宿主安装通道就绪；其他情况请核对版本后使用 DSHM 插件页。'}
  const previous=status()
  if(previous.phase==='restart-required')return previous
  if(previous.reason==='dshm-result-unknown')return {ok:false,reason:previous.reason,error:'上次鸿蒙安装结果尚未确认，请核对宿主安装状态，不要重复安装。'}
  if(installed()!==current)return {ok:false,reason:'installed-version-mismatch',error:'已安装版本与当前加载版本不同，请完全退出 DSH 后核对版本，不要继续安装。'}
  try{save({phase:'preparing',target,source,instance,from:current,completed:0,reason:'',exitCode:null},null)}catch{return {ok:false,error:'无法保存升级状态，未启动安装。'}}
  running=true
  let settle
  pending=new Promise(resolve=>{settle=resolve})
  void (async()=>{
   try{
    if(dshm){
     const requestId='dafeiyu-'+randomUUID()
     save({phase:'installing',completed:1,requestId,reason:'dshm-result-unknown'})
     const result=await hostInstall({home,profileDir:profile.root,target,requestId})
     if(!result.ok){save({phase:'failed',reason:result.reason||'dshm-install-failed',exitCode:result.reason==='dshm-result-unknown'?null:1});return}
     save({phase:'verifying',completed:2,reason:'',exitCode:0})
     if(installed()!==target){save({phase:'failed',reason:'version-mismatch'});return}
     save({phase:'restart-required',completed:3})
     return
    }
    const dsh=launch()
    if(dsh.missing||!dsh.command||dsh.shell){save({phase:'failed',reason:'cli-unavailable'});try{logDiagnostic({profile:profile.name,target,source,reason:'cli-unavailable'})}catch{};return}
    const spec=source==='github'?`https://github.com/minedalang/dsh-dafeiyu-life/releases/download/v${target}/dsh-dafeiyu-life-${process.platform}-${process.arch}.tgz`:`${NAME}@${target}`
    save({phase:'installing',completed:1})
    // Raw CLI output may contain registry credentials. Do not put it in a
    // browser response or the Python dependency log; retain the exit receipt.
    const outcome=await spawnTo(dsh.command,[...(dsh.args||[]),'plugin','--profile',profile.name,'add',spec],{cwd:stateDir,env:{...dsh.env,DSH_HOME:home}})
    const result=typeof outcome==='number'?{exitCode:outcome}:outcome
    const diagnostic={...describeDshUpgradeLaunch(dsh),...result}
    // Raw process output and env are not retained; safe diagnostics survive
    // restart in the existing per-Profile receipt and bounded duty.log.
    const code=result.exitCode
    save({diagnostic,exitCode:code})
    try{logDiagnostic({profile:profile.name,target,source,...diagnostic})}catch{}
    if(result.launchError){save({phase:'failed',reason:'cli-launch-failed'});return}
    if(code!==0||result.signal){save({phase:'failed',reason:result.codes?.includes('ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION')?'release-age-policy':'cli-exit'});return}
    save({phase:'verifying',completed:2,exitCode:code})
    if(installed()!==target){save({phase:'failed',reason:'version-mismatch'});return}
    save({phase:'restart-required',completed:3})
   }catch{try{save({phase:'failed',reason:dshm&&receipt?.requestId?'dshm-result-unknown':'upgrade-error'})}catch{receipt={...receipt,phase:'failed',reason:'receipt-write-failed'}}}
   finally{running=false;settle(true)}
  })()
  return status()
 }
 const closeAndWait=()=>{closed=true;return pending??Promise.resolve(true)}
 return {start,status,reconcileUnavailable,closeAndWait}
}
