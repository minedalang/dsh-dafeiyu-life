/** Startup and stopped-user maintenance share the existing instance lease,
 * offline reservation and journaled cutover. No alternative data authority. */
import {dirname,join,isAbsolute} from 'node:path'
import {storageLocationStatus,storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
import {storageDataPath} from './storage-layout.mjs'
import {assertColdRestoreClear,assertCheckpointClear} from './cold-restore-fence.mjs'
import {assertMigrationStartupSafe} from './storage-migration-queue.mjs'
import {offlineReservationLock,portableDisasterNeedsMaintenance} from './portable-disaster-queue.mjs'
import {readCleanupJob,runtimeProcessesStopped} from './storage-cleanup-queue.mjs'
import {reserveDurableInstanceLease,withDurableFileLock} from './durable-file-lock.mjs'
import {createRequire} from 'node:module'
import {readLocalConfig} from './state.mjs'
import {resolveEpisodicAuthority,verifyColdEpisodicImage} from './episodic-authority.mjs'
import {migrateEpisodicAuthority,recoverEpisodicCutover,readValidatedLegacyEpisodicSource} from './episodic-cutover.mjs'
import {EPISODIC_CUTOVER_FILE,EPISODIC_SQLITE_FILE} from './episodic-sqlite-migration.mjs'
const fail=code=>Object.assign(Error(code),{code})
const require=createRequire(import.meta.url)
function nativeSqliteAvailable(){
 try{return typeof require('node:sqlite')?.DatabaseSync==='function'}catch{return false}
}
function checkRoute(boot,root){
 assertColdRestoreClear(boot);assertColdRestoreClear(root)
 if(storageLocationStatus(boot).currentDir!==root)throw fail('EPISODIC_CORE_ROUTE_CHANGED')
 for(const base of new Set([boot,root])){
  // The retired original core may have been removed after a verified move.
  if(!storagePathEntry(base))continue
  if(base===root)assertMigrationStartupSafe(base)
  if(portableDisasterNeedsMaintenance(base)||base===root&&readCleanupJob(base).status==='waiting')throw fail('EPISODIC_OFFLINE_MAINTENANCE_PENDING')
 }
}
function configuredPython(root){
 const path=readLocalConfig(join(root,'config.json')).pythonPath
 // Reuse a configured interpreter only; no PATH search, install or network.
 if(typeof path==='string'&&isAbsolute(path))return path
 // No PATH search. Use the existing managed Windows interpreter if present.
 const managed=process.platform==='win32'?join(root,'.venv','Scripts','python.exe'):join(root,'.venv','bin','python')
 return storagePathEntry(managed)?.isFile()?managed:undefined
}
function currentFile(root){return storageDataPath(root,'life-memory','episodic.json')}
function state(file){return resolveEpisodicAuthority(file).kind}
function operate({bootRoot,dataDir,isCurrent,activate=false,acceptPrepared=activate,prepareOnly=false,recoverOnly=false,inspectOnly=false,pythonExecutable,engine='auto'},deps){
 const boot=validateLocalDataPath(bootRoot,{allowMissing:true}),root=validateLocalDataPath(dataDir)
 const check=()=>{if(isCurrent?.()!==true)throw fail('EPISODIC_INSTANCE_LEASE_LOST');checkRoute(boot,root);return true}
 check()
 return withDurableFileLock(offlineReservationLock(root),()=>{
  check();const file=currentFile(root),folder=dirname(file),journal=join(folder,EPISODIC_CUTOVER_FILE),db=join(folder,EPISODIC_SQLITE_FILE)
  const pending=Boolean(storagePathEntry(journal))
  const opts={dataDir:root,checkExclusive:check,engine,prepareOnly,acceptPrepared:acceptPrepared&&!prepareOnly,pythonExecutable}
  if(inspectOnly){
   const selected=pending?null:resolveEpisodicAuthority(file)
   const authority=selected?.kind??'unsettled'
   // A locator alone does not verify a closed database. Use the same read-only
   // cold-image check as backup/restore; recover remains the explicit writer.
   if(authority==='sqlite')verifyColdEpisodicImage(file)
   // Legacy Gateway reads also expand and validate logical observations.
   // A syntactically valid JSON envelope alone is not a usable memory store.
   if(authority==='json')readValidatedLegacyEpisodicSource(file)
   return {ok:true,authority,pending,changed:false}
  }
  // HarmonyOS/DSHM phone profiles may intentionally ship a jitless Node
  // runtime without the optional node:sqlite module. A legacy JSON journal is
  // already a valid, bounded authority and must remain usable while SQLite is
  // unavailable. Do not start a cutover or block the whole plugin merely
  // because the upgrade path cannot run on this host. Pending transactions and
  // selected SQLite authorities still freeze safely below because they require
  // the selected adapter for recovery.
  if(activate&&!prepareOnly&&!recoverOnly&&!nativeSqliteAvailable()&&!pending){
   const selected=resolveEpisodicAuthority(file)
   if(selected.kind==='json'){
    readValidatedLegacyEpisodicSource(file)
    return {ok:true,authority:'json',published:false,compatibility:'legacy-json',reason:'SQLITE_RUNTIME_UNAVAILABLE'}
   }
  }
  let recovery=null
  if(pending)recovery=recoverEpisodicCutover(opts)
  check()
  // No source is a normal new installation. An orphan DB or sidecar is not.
  if(!storagePathEntry(file)&&!['','-journal','-wal','-shm'].some(s=>storagePathEntry(db+s)))return {ok:true,authority:'missing',published:false,reason:'LEGACY_SOURCE_MISSING'}
  const authority=state(file)
  if(authority==='sqlite'){
   const verified=migrateEpisodicAuthority(opts,deps)
   // Keep the completed cutover receipt, including counts, after recovery;
   // a subsequent health check must not turn it into an ordinary restart.
   return recovery?.published?{...verified,...recovery,already:false}:verified
  }
  if(recovery?.ok===false||recoverOnly||!activate){
   readValidatedLegacyEpisodicSource(file)
   return recovery??{ok:true,authority:'json',published:false,reason:'CUTOVER_NOT_ACTIVATED'}
  }
  const original=resolveEpisodicAuthority(file).payload.bytes
  try{return migrateEpisodicAuthority({...opts,pythonExecutable:pythonExecutable??configuredPython(root)},deps)}catch(error){
   check();const current=resolveEpisodicAuthority(file)
   if(current.kind!=='json'||!current.payload.bytes.equals(original))throw error
   // Unchanged bytes are not proof that the old authority is usable. In
   // particular a same-schema snapshot may exceed this build's capacity.
   // Only an actual compatible source may continue after migration failure.
   if(!readValidatedLegacyEpisodicSource(file).bytes.equals(original))throw error
   return {ok:false,authority:'json',published:false,reason:error.code||'CUTOVER_PREFLIGHT_FAILED'}
  }
 },{staleMs:0})
}
export function runEpisodicStartup(options,deps){return operate(options,deps)}
export function runOfflineEpisodicMaintenance(command,{root,stoppedConfirmed=false,confirm,pythonExecutable,engine='auto'}={}, {checkStopped=runtimeProcessesStopped,...deps}={}){
 if(!['status','migrate','recover'].includes(command)||!['auto','native','python'].includes(engine)||pythonExecutable!==undefined&&(typeof pythonExecutable!=='string'||!isAbsolute(pythonExecutable)))throw fail('INVALID_EPISODIC_COMMAND')
 if(!stoppedConfirmed||command==='migrate'&&confirm!=='MIGRATE_EPISODIC_SQLITE'||command==='recover'&&confirm!=='RECOVER_EPISODIC_SQLITE')throw fail('EXPLICIT_STOP_AND_CONFIRM_REQUIRED')
 const supplied=validateLocalDataPath(root),source=assertCheckpointClear(supplied),boot=source||supplied
 const dataDir=storageLocationStatus(boot).currentDir
 if(source&&dataDir!==supplied)throw fail('EPISODIC_CORE_ROUTE_CHANGED')
 checkRoute(boot,dataDir)
 const stopped=()=>checkStopped({root:dataDir})?.ok===true
 if(!stopped())throw fail('DSH_NOT_STOPPED')
 const release=reserveDurableInstanceLease(boot+'.instance.lock')
 try{
  const isCurrent=()=>release.isCurrent()&&stopped()
  return operate({bootRoot:boot,dataDir,isCurrent,activate:command==='migrate',prepareOnly:command==='migrate',acceptPrepared:false,recoverOnly:command==='recover',inspectOnly:command==='status',pythonExecutable,engine},deps)
 }finally{release()}
}

// Only a projection of the current boot's real receipt. Never expose memory
// bodies, source digests, rescue paths, or raw exception text.
const recoveryReasons={
 PENDING_VISUAL_DETAILS:'仍有视觉记忆附件事务待结算。正常使用或结束在途工作后再重启 DSH。',
 INSUFFICIENT_DISK:'记忆所在磁盘空间不足。释放空间后重启 DSH。',
 SQLITE_RUNTIME_UNAVAILABLE:'当前 DSH 宿主不支持 SQLite 读写。请先修复或升级宿主运行环境。',
 SQLITE_IMPORT_UNAVAILABLE:'自动导入和可用的备用导入均未成功。请检查运行环境与磁盘权限。',
 HOST_RUNTIME_VERIFICATION_FAILED:'实际 DSH 宿主未通过候选数据库读写验证。请先修复宿主环境。',
 CUTOVER_PREFLIGHT_FAILED:'迁移预检未通过。请检查原库、权限和运行环境。',
 CUTOVER_PREPARATION_FAILED:'迁移准备未完成。请检查磁盘空间和写入权限。',
 CUTOVER_INTERRUPTED:'迁移在提交前中断，原库已保留。请重启 DSH 重试。'
}
const psQuote=value=>"'"+String(value).replaceAll("'","''")+"'"
function statusCommand(bootRoot,pluginDir){return process.platform==='win32'&&typeof bootRoot==='string'&&typeof pluginDir==='string'?{command:`node ${psQuote(join(pluginDir,'tools','migrate-memory.mjs'))} status --root ${psQuote(bootRoot)} --stopped`}:{}}
export function episodicBlockedReceipt({bootRoot,pluginDir}={}){return {state:'blocked',title:'人生记忆暂时冻结 · 权威状态待核验',description:'无法安全确认当前记忆库或迁移事务。业务已暂停；不能确认旧库仍可用，也不会创建空库或退回陈旧副本。',reason:'EPISODIC_AUTHORITY_UNVERIFIED',...statusCommand(bootRoot,pluginDir)}}
export function episodicStartupReceipt(result,{bootRoot,pluginDir}={}){
 if(result?.ok===true&&result.authority==='json'&&result.compatibility==='legacy-json'&&result.reason==='SQLITE_RUNTIME_UNAVAILABLE'){
  return {state:'legacy-retained',title:'当前宿主使用兼容 JSON 人生记忆',description:'当前运行环境没有可用的 SQLite 能力。原有 JSON 记忆已经核验，插件继续运行；升级暂不执行。',reason:result.reason,...statusCommand(bootRoot,pluginDir)}
 }
 if(result?.ok===true&&result.authority==='sqlite'&&result.published===true){
  const counts=Number.isSafeInteger(result.verifiedEpisodes)&&result.verifiedEpisodes>=0&&Number.isSafeInteger(result.verifiedPackedRows)&&result.verifiedPackedRows>=0&&result.verifiedPackedRows<=result.verifiedEpisodes
  if(!counts)return {state:'ready',title:'人生记忆使用 SQLite',description:'当前宿主已核验权威数据库。'}
  return {state:'migrated',title:'人生记忆已迁移至 SQLite',description:'切换时全部记录与元数据逐项核验通过，原件已封存。',verifiedEpisodes:result.verifiedEpisodes,verifiedPackedRows:result.verifiedPackedRows,...(['node:sqlite','python:sqlite3'].includes(result.backend)?{backend:result.backend}:{}),primaryFailed:result.primaryFailed===true}
 }
 if(result?.ok===false&&result.authority==='json'&&result.published===false){
  const reason=Object.hasOwn(recoveryReasons,result.reason)?result.reason:'CUTOVER_PREFLIGHT_FAILED'
  return {state:'legacy-retained',title:'记忆迁移未完成 · 原库仍可用',description:recoveryReasons[reason]+' 当前没有切换数据库；请勿删除旧记忆。',reason,...statusCommand(bootRoot,pluginDir)}
 }
 return null
}
