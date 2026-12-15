// Update the profile which actually supplied this running package, not a
// guessed desktop/web profile. All installation remains owned by the DSH CLI.
import {readFileSync,realpathSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {readJson,writeJson} from './state.mjs'
import {runDshUpgradeProcess,describeDshUpgradeLaunch} from './dsh-upgrade-process.mjs'
const NAME='dsh-dafeiyu-life'
const version=v=>typeof v==='string'&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(v)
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
export function createPluginUpgrade({home,pluginDir,stateDir,current,launch,spawnTo=runDshUpgradeProcess,logDiagnostic=()=>{}}){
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
  if(!running&&receipt.target){
   if(current===receipt.target&&disk===receipt.target){
    try{save({phase:'applied',reason:'',completed:3,appliedInstance:instance})}catch{}
    return idle
   }
   else if(phase==='restart-required'&&disk===receipt.target&&receipt.instance===instance){reason=''}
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
  if(previous.phase!=='failed'||!version(previous.target)||previous.target===current)return false
  try{save({phase:'dismissed',previousPhase:receipt.phase,reason:previous.reason,dismissedReason:'no-newer-registry-version',checkedLatest:latest});return true}catch{return false}
 }
 const start=({target,source})=>{
  if(closed)return {ok:false,error:'大肥鱼正在安全停止，请完全退出并重启 DSH。'}
  if(running)return {...status(),busy:true}
  if(!profile)return {ok:false,error:'无法唯一识别当前插件所属的 DSH Profile；请在宿主插件管理中手动更新。'}
  if(!version(target)||target===current)return {ok:false,error:'目标版本无效或已经加载，请重新检查更新。'}
  if(status().phase==='restart-required')return status()
  try{save({phase:'preparing',target,source,instance,from:current,completed:0,reason:'',exitCode:null},null)}catch{return {ok:false,error:'无法保存升级状态，未启动安装。'}}
  running=true
  let settle
  pending=new Promise(resolve=>{settle=resolve})
  void (async()=>{
   try{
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
    if(code!==0||result.signal){save({phase:'failed',reason:'cli-exit'});return}
    save({phase:'verifying',completed:2,exitCode:code})
    if(installed()!==target){save({phase:'failed',reason:'version-mismatch'});return}
    save({phase:'restart-required',completed:3})
   }catch{try{save({phase:'failed',reason:'upgrade-error'})}catch{receipt={...receipt,phase:'failed',reason:'receipt-write-failed'}}}
   finally{running=false;settle(true)}
  })()
  return status()
 }
 const closeAndWait=()=>{closed=true;return pending??Promise.resolve(true)}
 return {start,status,reconcileUnavailable,closeAndWait}
}
