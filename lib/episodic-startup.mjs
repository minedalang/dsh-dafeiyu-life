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
import {readLocalConfig} from './state.mjs'
import {resolveEpisodicAuthority} from './episodic-authority.mjs'
import {migrateEpisodicAuthority,recoverEpisodicCutover} from './episodic-cutover.mjs'
import {EPISODIC_CUTOVER_FILE,EPISODIC_SQLITE_FILE} from './episodic-sqlite-migration.mjs'
const fail=code=>Object.assign(Error(code),{code})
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
 return typeof path==='string'&&isAbsolute(path)?path:undefined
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
  if(inspectOnly)return {ok:true,authority:pending?'unsettled':state(file),pending,changed:false}
  let recovery=null
  if(pending)recovery=recoverEpisodicCutover(opts)
  check()
  // No source is a normal new installation. An orphan DB or sidecar is not.
  if(!storagePathEntry(file)&&!['','-journal','-wal','-shm'].some(s=>storagePathEntry(db+s)))return {ok:true,authority:'missing',published:false,reason:'LEGACY_SOURCE_MISSING'}
  const authority=state(file)
  if(authority==='sqlite')return {...migrateEpisodicAuthority(opts,deps),...(recovery?.recovered?{recovered:true}:{})}
  if(recovery?.ok===false||recoverOnly||!activate)return recovery??{ok:true,authority:'json',published:false,reason:'CUTOVER_NOT_ACTIVATED'}
  const original=resolveEpisodicAuthority(file).payload.bytes
  try{return migrateEpisodicAuthority({...opts,pythonExecutable:pythonExecutable??configuredPython(root)},deps)}catch(error){
   check();const current=resolveEpisodicAuthority(file)
   if(current.kind!=='json'||!current.payload.bytes.equals(original))throw error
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
