/** Journaled cutover transaction, shared by startup and offline preparation.
 * Caller must hold the existing instance/offline maintenance reservation and
 * supply its real exclusive-operation recheck. Never use a retained JSON as
 * a fallback after the locator has been committed. */
import {lstatSync,readFileSync,mkdirSync,openSync,writeFileSync,fsyncSync,closeSync,renameSync,rmSync,statfsSync,mkdtempSync,copyFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {storageDataPath} from './storage-layout.mjs'
import {validateLocalDataPath} from './storage-location.mjs'
import {assertColdRestoreClear,assertOfflineImageClear,OFFLINE_RESCUE_MARKER} from './cold-restore-fence.mjs'
import {withDurableFileLock} from './durable-file-lock.mjs'
import {readEpisodicSnapshot,validateEpisodicWrite,EPISODIC_MAX_FILE_BYTES} from './episodic-snapshot.mjs'
import {resolveEpisodicAuthority} from './episodic-authority.mjs'
import {buildEpisodicMigrationCandidate,readCandidateEpisodicSnapshot,openCandidateEpisodicStorage,encodeEpisodicSnapshot,EPISODIC_SQLITE_FILE,EPISODIC_SQLITE_LOCATOR,EPISODIC_CUTOVER_FILE} from './episodic-sqlite-migration.mjs'
const hash=b=>createHash('sha256').update(b).digest('hex')
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const fail=code=>Object.assign(Error(code),{code})
const stat=p=>{try{return lstatSync(p)}catch(e){if(e.code==='ENOENT')return null;throw e}}
function plain(p,limit){const s=stat(p);if(!s?.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>limit)throw fail('CUTOVER_UNSAFE_FILE');return s}
function bytes(p,limit){plain(p,limit);const b=readFileSync(p);if(b.length>limit)throw fail('CUTOVER_UNSAFE_FILE');return b}
function syncDirectory(dir){
 // Windows does not expose POSIX directory descriptors. Files themselves
 // are flushed on both platforms; Windows power-loss behavior remains a gate.
 if(process.platform==='win32')return
 const fd=openSync(dir,'r');try{fsyncSync(fd)}finally{closeSync(fd)}
}
function writeNew(path,value){const fd=openSync(path,'wx',0o600);try{writeFileSync(fd,value);fsyncSync(fd)}finally{closeSync(fd)}}
function atomic(path,value){const tmp=path+'.'+randomUUID()+'.tmp';try{writeNew(tmp,value);renameSync(tmp,path);syncDirectory(dirname(path))}finally{rmSync(tmp,{force:true})}}
function syncFile(path){const fd=openSync(path,'r+');try{fsyncSync(fd)}finally{closeSync(fd)}}
function remove(path){rmSync(path);syncDirectory(dirname(path))}
const MAX_DB_BYTES=64*1024*1024
const journalOf=file=>join(dirname(file),EPISODIC_CUTOVER_FILE)
const databaseOf=file=>join(dirname(file),EPISODIC_SQLITE_FILE)
const rescueOf=(file,id)=>dirname(dirname(file))+'.rescue-'+id
const locatorBytes=()=>JSON.stringify(EPISODIC_SQLITE_LOCATOR)+'\n'
function noSqliteSidecars(db){if(['-journal','-wal','-shm'].some(s=>stat(db+s)))throw fail('CUTOVER_DATABASE_NOT_CLOSED')}
function readJournal(file){
 const p=journalOf(file);if(!stat(p))return null
 const j=JSON.parse(bytes(p,4096).toString('utf8'))
 if(j?.version!==1||!(Object.keys(j).length===4&&!Object.hasOwn(j,'preparedForHost')||Object.keys(j).length===5&&j.preparedForHost===true)||!/^[a-f0-9-]{36}$/.test(j.id)||!/^([a-f0-9]{64})$/.test(j.sourceSha)||!/^([a-f0-9]{64})$/.test(j.databaseSha))throw fail('CUTOVER_JOURNAL_INVALID')
 return j
}
function withSource({dataDir,checkExclusive},fn){
 if(typeof checkExclusive!=='function')throw fail('CUTOVER_EXCLUSIVE_CHECK_REQUIRED')
 const root=validateLocalDataPath(dataDir);assertColdRestoreClear(root)
 const file=storageDataPath(root,'life-memory','episodic.json'),folder=dirname(file)
 const check=()=>{
  if(checkExclusive()!==true)throw fail('CUTOVER_EXCLUSIVE_LOST')
  assertColdRestoreClear(root);validateLocalDataPath(folder);assertOfflineImageClear(folder)
  if(storageDataPath(root,'life-memory','episodic.json')!==file)throw fail('LEGACY_STORAGE_ROUTE_CHANGED')
 }
 check();return withDurableFileLock(file+'.lock',()=>{check();return fn(file,check)},{staleMs:0})
}
function recover(file,check,{acceptPrepared=false}={}){
 const j=readJournal(file);if(!j)return null
 check()
 const rescue=rescueOf(file,j.id),db=databaseOf(file)
 validateLocalDataPath(rescue)
 const marker=JSON.parse(bytes(join(rescue,OFFLINE_RESCUE_MARKER),4096).toString('utf8'))
 if(marker?.version!==1||marker.kind!=='episodic-cutover-original'||marker.id!==j.id||marker.sourceSha!==j.sourceSha)throw fail('CUTOVER_RESCUE_INVALID')
 const original=bytes(join(rescue,'episodic.json'),EPISODIC_MAX_FILE_BYTES)
 if(hash(original)!==j.sourceSha)throw fail('CUTOVER_RESCUE_INVALID')
 const current=bytes(file,EPISODIC_MAX_FILE_BYTES)
 noSqliteSidecars(db)
 if(hash(current)===j.sourceSha){
  // Only the exact verified candidate may be removed before commit. A DB
  // that differs from the candidate might contain newer data: freeze.
  if(stat(db)&&hash(bytes(db,MAX_DB_BYTES))!==j.databaseSha)throw fail('CUTOVER_DATABASE_CHANGED')
  let rejected=false
  if(j.preparedForHost&&acceptPrepared&&stat(db)){
   // The command-line interpreter is not proof of host capability. Test
   // the actual host adapter on a private copy before committing the locator.
   let scratch
   try{
    const source=JSON.parse(original.toString('utf8'))
    scratch=mkdtempSync(join(rescue,'host-check-'));const copy=join(scratch,'candidate.sqlite3')
    copyFileSync(db,copy)
    const storage=openCandidateEpisodicStorage(copy)
    try{
     if(!same(encodeEpisodicSnapshot(storage.read()),encodeEpisodicSnapshot(source)))throw fail('SQLITE_ROUNDTRIP_MISMATCH')
     const result=storage.replace(source)
     if(result.changed!==0||result.removed!==0||!same(encodeEpisodicSnapshot(storage.read()),encodeEpisodicSnapshot(source)))throw fail('SQLITE_ROUNDTRIP_MISMATCH')
    }finally{storage.close()}
    if(!same(encodeEpisodicSnapshot(readCandidateEpisodicSnapshot(db,{integrityCheck:true})),encodeEpisodicSnapshot(source)))throw fail('SQLITE_ROUNDTRIP_MISMATCH')
   }catch{rejected=true}finally{if(scratch)rmSync(scratch,{recursive:true,force:true})}
   check();noSqliteSidecars(db)
   if(hash(bytes(file,EPISODIC_MAX_FILE_BYTES))!==j.sourceSha||hash(bytes(db,MAX_DB_BYTES))!==j.databaseSha)throw fail('CUTOVER_SOURCE_CHANGED')
   // Publication is outside the validation catch: a committed locator
   // must never be treated as a rejected candidate.
   if(!rejected){atomic(file,locatorBytes());return recover(file,check)}
  }
  check();if(hash(bytes(file,EPISODIC_MAX_FILE_BYTES))!==j.sourceSha)throw fail('CUTOVER_SOURCE_CHANGED')
  if(stat(db)){if(hash(bytes(db,MAX_DB_BYTES))!==j.databaseSha)throw fail('CUTOVER_DATABASE_CHANGED');remove(db)}
  check();remove(journalOf(file));return {ok:!rejected,authority:'json',published:false,recovered:true,...(rejected?{reason:'HOST_RUNTIME_VERIFICATION_FAILED'}:{})}
 }
 if(current.toString('utf8')!==locatorBytes())throw fail('CUTOVER_SOURCE_CHANGED')
 if(hash(bytes(db,MAX_DB_BYTES))!==j.databaseSha)throw fail('CUTOVER_DATABASE_CHANGED')
 const source=JSON.parse(original.toString('utf8')),actual=readCandidateEpisodicSnapshot(db)
 if(!same(encodeEpisodicSnapshot(source),encodeEpisodicSnapshot(actual)))throw fail('SQLITE_ROUNDTRIP_MISMATCH')
 check();remove(journalOf(file));const encoded=encodeEpisodicSnapshot(actual)
 return {ok:true,authority:'sqlite',published:true,recovered:true,verifiedEpisodes:encoded.expandedCount,verifiedPackedRows:encoded.rows.length}
}
export function recoverEpisodicCutover(options){return withSource(options,(file,check)=>recover(file,check,options))}
// A retained legacy source must meet the same logical limits as migration.
// Reuse this read-only check when a failed cutover falls back to JSON.
export function readValidatedLegacyEpisodicSource(file){
 const source=readEpisodicSnapshot(file,{strictUtf8:true})
 validateEpisodicWrite(JSON.stringify(source.snapshot,null,2)+'\n');encodeEpisodicSnapshot(source.snapshot)
 return source
}
export function migrateEpisodicAuthority(options={}, {buildCandidate=buildEpisodicMigrationCandidate,checkpoint=()=>{},progress=()=>{}}={}){
 const report=stage=>{try{progress(stage)}catch{/* presentation cannot alter the transaction */}}
 return withSource(options,(file,check)=>{
  report('validate');const settled=recover(file,check,options);if(settled?.published||settled?.ok===false)return settled
  const a=resolveEpisodicAuthority(file)
  if(a.kind==='missing')return {ok:false,authority:'json',published:false,reason:'LEGACY_SOURCE_MISSING'}
  if(a.kind==='sqlite'){
   // Let the actual writable adapter settle a hot rollback journal before
   // checking the committed snapshot. Never replace it from the rescue JSON.
   const storage=openCandidateEpisodicStorage(a.path)
   // Opening already performs complete logical and physical validation.
   storage.close()
   check();return {ok:true,authority:'sqlite',published:true,already:true}
  }
  const {snapshot,bytes:original}=readValidatedLegacyEpisodicSource(file)
  if(Object.hasOwn(snapshot,'pendingVisualDetails')&&(!Array.isArray(snapshot.pendingVisualDetails)||snapshot.pendingVisualDetails.length))return {ok:false,authority:'json',published:false,reason:'PENDING_VISUAL_DETAILS'}
  const disk=statfsSync(dirname(file));if(disk.bavail*disk.bsize<original.length*4+16*1024*1024)return {ok:false,authority:'json',published:false,reason:'INSUFFICIENT_DISK'}
  const sourceSha=hash(original),id=randomUUID(),rescue=rescueOf(file,id),scratch=join(rescue,'candidate-stage')
  let prepared=false,backend=null,primaryFailed=false,createdRescue=false
  try{
   // Candidate stays outside active memory, even after an abrupt exit.
   report('seal');mkdirSync(rescue,{mode:0o700});createdRescue=true
   writeNew(join(rescue,OFFLINE_RESCUE_MARKER),JSON.stringify({version:1,kind:'episodic-cutover-original',id,sourceSha})+'\n')
   writeNew(join(rescue,'episodic.json'),original);syncDirectory(rescue);syncDirectory(dirname(rescue))
   mkdirSync(scratch,{mode:0o700})
   report('import');const candidate=buildCandidate(snapshot,scratch,options);if(!candidate.ok)return {ok:false,authority:'json',published:false,reason:candidate.reason,primaryFailed:candidate.primaryFailed}
   backend=candidate.backend;primaryFailed=candidate.primaryFailed===true;const db=databaseOf(file)
   // The exact imported database must be closed, on the same volume, and
   // the source rechecked before any live publication.
   if(dirname(candidate.path)!==scratch)throw fail('CUTOVER_CANDIDATE_PATH_INVALID')
   report('verify');noSqliteSidecars(candidate.path);plain(candidate.path,MAX_DB_BYTES)
   if(!same(encodeEpisodicSnapshot(readCandidateEpisodicSnapshot(candidate.path)),encodeEpisodicSnapshot(snapshot)))throw fail('SQLITE_ROUNDTRIP_MISMATCH')
   syncFile(candidate.path)
   const databaseSha=hash(bytes(candidate.path,MAX_DB_BYTES))
   check();if(hash(bytes(file,EPISODIC_MAX_FILE_BYTES))!==sourceSha||stat(db))throw fail('CUTOVER_SOURCE_CHANGED')
   if(hash(bytes(join(rescue,'episodic.json'),EPISODIC_MAX_FILE_BYTES))!==sourceSha)throw fail('CUTOVER_RESCUE_INVALID')
   // The journal is the only authority for cleaning up a published but
   // uncommitted candidate. It is durable before the DB is renamed.
   report('publish');check();atomic(journalOf(file),JSON.stringify({version:1,id,sourceSha,databaseSha,...(options.prepareOnly?{preparedForHost:true}:{})})+'\n');prepared=true
   checkpoint('journal');check();if(stat(db))throw fail('CUTOVER_DATABASE_CHANGED')
   renameSync(candidate.path,db);syncDirectory(dirname(file));checkpoint('database')
   check();if(hash(bytes(file,EPISODIC_MAX_FILE_BYTES))!==sourceSha||hash(bytes(db,MAX_DB_BYTES))!==databaseSha)throw fail('CUTOVER_SOURCE_CHANGED')
   if(options.prepareOnly)return {ok:true,authority:'json',published:false,prepared:true,reason:'HOST_RUNTIME_VERIFICATION_REQUIRED',backend,rescue}
   atomic(file,locatorBytes());checkpoint('locator')
   const result=recover(file,check)
   report('done');return {...result,backend,primaryFailed,rescue}
  }catch(error){
   // If the locator was committed, recovery must preserve the new authority.
   // If nothing was published, the original remains usable; a genuinely
   // ambiguous state throws and leaves its journal for offline recovery.
   if(prepared||stat(journalOf(file))){const result=recover(file,check);if(result?.published)return {...result,backend,primaryFailed};if(result)return {...result,ok:false,reason:error.code||'CUTOVER_INTERRUPTED'}}
   check();if(resolveEpisodicAuthority(file).kind!=='json')throw error
   return {ok:false,authority:'json',published:false,reason:error.code||'CUTOVER_PREPARATION_FAILED'}
  }finally{
   if(createdRescue){
    rmSync(scratch,{recursive:true,force:true})
    // Remove only this uncommitted attempt's own redundant copy.
    if(!prepared&&!stat(journalOf(file))&&!stat(databaseOf(file))&&hash(bytes(file,EPISODIC_MAX_FILE_BYTES))===sourceSha)rmSync(rescue,{recursive:true,force:true})
   }
  }
 })
}
