import {readEpisodicSnapshot,EPISODIC_MAX_FILE_BYTES} from './episodic-snapshot.mjs'
/** Candidate storage engine and offline migration preflight. Not the live
 * authority until Gateway, restore and storage relocation share a cutover.
 * No archive reads, no AI calls, no second live memory store. */
import {createRequire} from 'node:module'
import {mkdtempSync,rmSync,closeSync,openSync,lstatSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {dirname,join} from 'node:path'
import {validateLocalDataPath} from './storage-location.mjs'
import {storageDataPath} from './storage-layout.mjs'
import {assertColdRestoreClear,assertOfflineImageClear} from './cold-restore-fence.mjs'
import {withDurableFileLock} from './durable-file-lock.mjs'
import {expandVideoObservationGroups} from './video-memory-observation-groups.mjs'
export const EPISODIC_SQLITE_FILE='episodic-v1.sqlite3'
export const EPISODIC_CUTOVER_FILE='episodic-cutover-v1.json'
export const EPISODIC_SQLITE_LOCATOR=Object.freeze({format:'dafeiyu-episodic-sqlite',version:1,database:EPISODIC_SQLITE_FILE})
const require=createRequire(import.meta.url)
// These connections run synchronously on the host thread. Never sleep on a
// SQLite lock: the holder may need this same event loop to finish. The existing
// Gateway/outbox handles retry on a later operation, outside the transaction.
function openEpisodicDb(path,options={}){
 const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(path,options)
 try{db.exec('PRAGMA busy_timeout=0');return db}catch(error){db.close();throw error}
}
// Some SQLite errors (e.g. a ROLLBACK trigger or I/O failure) already abort the
// transaction. Cleanup must not replace the original actionable error.
function rollbackAfterFailure(db){try{db.exec('ROLLBACK')}catch{/* connection owner closes in finally */}}
export function isEpisodicStorageBusy(error){
 return error?.code==='LEDGER_BUSY'||error?.code==='ERR_SQLITE_ERROR'&&Number.isInteger(error.errcode)&&[5,6].includes(error.errcode&255)
}
const digest=s=>createHash('sha256').update(s).digest('hex')
// Compare the exact stored UTF-8 JSON strings, IDs and positions without
// allocating two escaped copies of the entire row array. Metadata and order
// remain part of the same lossless verification; no hash-only comparison.
const sameProjection=(a,b)=>Boolean(a&&b&&a.metadata===b.metadata&&a.rows.length===b.rows.length&&a.rows.every((row,i)=>{
 const other=b.rows[i];return row.id===other.id&&row.position===other.position&&row.body===other.body
}))
// Compare a stable SQL projection against already verified raw rows without
// retaining a second raw array. Early mismatch closes the iterator; callers
// must either reject or perform full bounded decoding, never trust a prefix.
function matchesStoredProjection(readMeta,readRows,expected){
 if(!expected||readMeta.get()?.body!==expected.metadata)return false
 let index=0
 for(const actual of readRows.iterate()){
  const wanted=expected.rows[index++]
  if(!wanted||actual.id!==wanted.id||actual.position!==wanted.position||actual.body!==wanted.body)return false
 }
 return index===expected.rows.length
}
// Opaque, operation-local read witnesses. The raw projection is never a recall
// source and is only useful after exact equality inside BEGIN IMMEDIATE.
const verifiedReads=new WeakMap()
const fail=(code)=>{const error=Error(code);error.code=code;return error}
// The same canonical portable envelope applies to every verified SQLite
// snapshot and both runtime write adapters. The raw import store below is
// intentionally only an untrusted staging/fixture engine.
function portableText(snapshot){
 const text=JSON.stringify(snapshot,null,2)+'\n'
 if(Buffer.byteLength(text,'utf8')>EPISODIC_MAX_FILE_BYTES)throw Error('活体记忆写入超出既有文件上限，保留原件')
 return text
}
function portableWrite(snapshot,text){
 const canonical=portableText(snapshot)
 if(text!==undefined){
  if(Buffer.byteLength(text,'utf8')>EPISODIC_MAX_FILE_BYTES)throw Error('活体记忆写入超出既有文件上限，保留原件')
  if(text!==canonical&&JSON.stringify(JSON.parse(text),null,2)+'\n'!==canonical)throw Error('SQLite 权威写入与可移植快照不一致，保留原件')
 }
 return JSON.parse(canonical)
}
function validatePackedSnapshot(snapshot){
 if(!snapshot||snapshot.version!==1||!Array.isArray(snapshot.episodes)||!Array.isArray(snapshot.archiveKeys))throw fail('INVALID_LEGACY_SNAPSHOT')
 const expanded=expandVideoObservationGroups(snapshot.episodes)
 if(expanded.some(e=>typeof e.id!=='string'||!e.id))throw fail('INVALID_EPISODE_ID')
 return expanded
}
export function encodeEpisodicSnapshot(snapshot){
 const expanded=validatePackedSnapshot(snapshot)
 // Preserve nested visual receipts in their original packed row. Preserve all
 // other root fields, including pending transactions, unknown optional fields,
 // associations and archive keys. No reinterpretation of memory content.
 const {episodes,...metadata}=snapshot
 return {metadata:JSON.stringify(metadata),rows:episodes.map((e,position)=>({id:e.id,position,body:JSON.stringify(e)})),expandedCount:expanded.length}
}
export function createCandidateEpisodicStore(db){return candidateStore(db)}
function candidateStore(db,{existing=false,verifiedProjection=null}={}){
 db.exec('PRAGMA secure_delete=ON')
 if(!existing)db.exec('CREATE TABLE IF NOT EXISTS episodic_meta (singleton INTEGER PRIMARY KEY CHECK(singleton=1), body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS episodic_rows (id TEXT PRIMARY KEY, position INTEGER NOT NULL, body TEXT NOT NULL);')
 const readRows=db.prepare('SELECT id,position,body FROM episodic_rows ORDER BY position')
 const readMeta=db.prepare('SELECT body FROM episodic_meta WHERE singleton=1')
 const put=db.prepare('INSERT INTO episodic_rows(id,position,body) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET position=excluded.position,body=excluded.body')
 const remove=db.prepare('DELETE FROM episodic_rows WHERE id=?')
 const putMeta=db.prepare('INSERT INTO episodic_meta(singleton,body) VALUES (1,?) ON CONFLICT(singleton) DO UPDATE SET body=excluded.body')
 const projection=()=>{const m=readMeta.get();if(!m)return null;return {metadata:m.body,rows:readRows.all().map(({id,position,body})=>({id,position,body}))}}
 function replace(snapshot,{beforeCommit}={}){
  const encoded=encodeEpisodicSnapshot(snapshot)
  db.exec('BEGIN IMMEDIATE')
  try{
   // For the selected authority, validate the very same old rows used for
   // the differential write under BEGIN IMMEDIATE. No second preflight read
   // and no gap between old-state verification and the write transaction.
   const old=existing?readVerifiedExistingProjection(db,verifiedProjection):projection()
   const oldRows=new Map((old?.rows||[]).map(r=>[r.id,r]));let changed=0,removed=0
   for(const row of encoded.rows){const prev=oldRows.get(row.id);if(!prev||prev.position!==row.position||prev.body!==row.body){put.run(row.id,row.position,row.body);changed++}oldRows.delete(row.id)}
   for(const id of oldRows.keys()){remove.run(id);removed++}
   if(old?.metadata!==encoded.metadata)putMeta.run(encoded.metadata)
   // Exact readback inside the same transaction, without allocating another
   // full body array. The ordered iterator is closed even on mismatch.
   if(!matchesStoredProjection(readMeta,readRows,encoded))throw fail('SQLITE_ROUNDTRIP_MISMATCH')
   beforeCommit?.()
   db.exec('COMMIT');return {changed,removed,count:encoded.expandedCount}
  }catch(error){rollbackAfterFailure(db);throw error}
 }
 function read(){const p=projection();return p?{...JSON.parse(p.metadata),episodes:p.rows.map(r=>JSON.parse(r.body))}:null}
 return {replace,read,projection}
}
function readLegacy(file){
 const {snapshot,bytes}=readEpisodicSnapshot(file,{strictUtf8:true})
 return {snapshot,encoded:encodeEpisodicSnapshot(snapshot),sourceDigest:digest(bytes)}
}
// Verification never creates a schema, repairs a missing table, or writes.
function readProjection(db){
 const m=db.prepare('SELECT body FROM episodic_meta WHERE singleton=1').get()
 if(!m)return null
 return {metadata:m.body,rows:db.prepare('SELECT id,position,body FROM episodic_rows ORDER BY position').all().map(({id,position,body})=>({id,position,body}))}
}
// The same bounded projection gate serves read-only snapshots and the
// read/write adapter's initial consistency check. No capacity change.
function assertBoundedProjection(db){
 const size=db.prepare('SELECT count(*) AS count,coalesce(sum(length(CAST(body AS BLOB))),0) AS bytes FROM episodic_rows').get()
 const meta=db.prepare('SELECT length(CAST(body AS BLOB)) AS bytes FROM episodic_meta WHERE singleton=1').get()
 if(!meta||size.count>3200||size.bytes+meta.bytes>EPISODIC_MAX_FILE_BYTES)throw fail('LEGACY_SNAPSHOT_CAPACITY')
}
// Read a stable logical snapshot without creating schema or writing journal
// pages. Bound SQLite payloads before materializing rows, including malformed
// external candidates. The existing packed expansion and portable envelope
// are still the migration gate (no capacity increase).
export function readCandidateEpisodicSnapshot(path,options){return readVerifiedCandidateEpisodicSnapshot(path,options).snapshot}
// The expanded rows belong only to this read; no long-lived plaintext cache.
export function readVerifiedCandidateEpisodicSnapshot(path,{integrityCheck=false,writeWitness=false}={}){
 const st=lstatSync(path)
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw fail('UNSAFE_SQLITE_CANDIDATE')
 const db=openEpisodicDb(path,{readOnly:true})
 try{
  db.exec('BEGIN')
  assertBoundedProjection(db)
  const {projection,...result}=decodeStoredProjection(db,{retainRows:writeWitness})
  if(integrityCheck&&db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw fail('SQLITE_INTEGRITY_CHECK_FAILED')
  db.exec('COMMIT')
  if(writeWitness){const token={};verifiedReads.set(token,{path,projection});result.writeWitness=token}
  return result
 }finally{db.close()}
}
// Decode and compare each raw row as it is read. Ordinary verified reads
// need only the decoded snapshot; a write witness or differential write
// retains the exact raw rows as well. Whole-snapshot expansion/portable
// validation is still mandatory, including unrelated nested observations.
function decodeStoredProjection(db,{retainRows=false}={}){
 const meta=db.prepare('SELECT body FROM episodic_meta WHERE singleton=1').get()
 if(!meta)throw fail('EMPTY_SQLITE_CANDIDATE')
 const snapshot={...JSON.parse(meta.body),episodes:[]},rawRows=retainRows?[]:null
 let canonical=true
 for(const row of db.prepare('SELECT id,position,body FROM episodic_rows ORDER BY position').iterate()){
  const episode=JSON.parse(row.body),index=snapshot.episodes.length
  if(row.id!==episode?.id||row.position!==index||row.body!==JSON.stringify(episode))canonical=false
  snapshot.episodes.push(episode)
  if(rawRows)rawRows.push(row)
 }
 const expanded=validatePackedSnapshot(snapshot),{episodes,...metadata}=snapshot
 if(!canonical||JSON.stringify(metadata)!==meta.body)throw fail('SQLITE_ROUNDTRIP_MISMATCH')
 return {snapshot,expanded,portableText:portableText(snapshot),...(rawRows?{projection:{metadata:meta.body,rows:rawRows}}:{})}
}
function verifyProjection(db,encoded,actual=readProjection(db)){
 if(!sameProjection(actual,encoded)||db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw fail('SQLITE_ROUNDTRIP_MISMATCH')
}
function readVerifiedExistingProjection(db,verifiedProjection){
 assertBoundedProjection(db)
 // Compare the same stable transaction to the operation-local witness.
 // A changed or missing row, order or metadata forces full decoding.
 const readMeta=db.prepare('SELECT body FROM episodic_meta WHERE singleton=1')
 const readRows=db.prepare('SELECT id,position,body FROM episodic_rows ORDER BY position')
 const p=matchesStoredProjection(readMeta,readRows,verifiedProjection)?verifiedProjection:decodeStoredProjection(db,{retainRows:true}).projection
 // Full physical integrity checks belong to opening/migration/cold backup.
 // The normal transaction still checks the actual logical rows and lets
 // SQLite handle page access, atomicity and recovery.
 return p
}
// Production authority replacement: one verified old projection, exact
// post-write readback and one atomic transaction. Never create schema on
// this path. The authority caller holds the existing durable file lock.
export function replaceCandidateEpisodicSnapshot(path,snapshot,{verifiedRead,text}={}){
 const payload=portableWrite(snapshot,text)
 const st=lstatSync(path)
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw fail('UNSAFE_SQLITE_CANDIDATE')
 const db=openEpisodicDb(path)
 const witness=verifiedReads.get(verifiedRead)
 if(witness)verifiedReads.delete(verifiedRead)
 try{return candidateStore(db,{existing:true,verifiedProjection:witness?.path===path?witness.projection:null}).replace(payload)}finally{db.close()}
}
function nativeProbe(snapshot,path=':memory:'){
 const encoded=encodeEpisodicSnapshot(snapshot)
 const db=openEpisodicDb(path)
 let result
 try{result=createCandidateEpisodicStore(db).replace(snapshot);verifyProjection(db,encoded)}finally{db.close()}
 if(path!==':memory:'){
  const reopened=openEpisodicDb(path,{readOnly:true})
  try{verifyProjection(reopened,encoded)}finally{reopened.close()}
 }
 return result
}
function pythonProbe(encoded,pythonExecutable,path=':memory:'){
 // No shell, no raw data on command line or stdout. Existing UTF-8 input
 // is bounded by legacy snapshot size; child must return exact verification.
 const child=spawnSync(pythonExecutable,[fileURLToPath(new URL('./episodic-sqlite-probe.py',import.meta.url)),path],{input:JSON.stringify(encoded),encoding:'utf8',timeout:30000,maxBuffer:64*1024,windowsHide:true})
 if(child.error||child.status!==0)throw fail('PYTHON_SQLITE_PROBE_FAILED')
 let result;try{result=JSON.parse(child.stdout)}catch{throw fail('PYTHON_SQLITE_PROBE_FAILED')}
 if(result?.ok!==true||result.count!==encoded.expandedCount||result.rows!==encoded.rows.length)throw fail('PYTHON_SQLITE_PROBE_FAILED')
 return result
}
// Optional same-volume disk validation, in a uniquely owned scratch directory.
// Each engine gets a fresh empty candidate. Never use a failed partial DB as
// the fallback input, and never publish a live SQLite authority from a probe.
function inProbeTarget(file,disk,run){
 if(!disk)return run(':memory:')
 const scratch=mkdtempSync(join(dirname(file),'.episodic-probe-'))
 try{
  const path=join(scratch,'candidate.sqlite3');closeSync(openSync(path,'wx',0o600))
  return run(path)
 }finally{rmSync(scratch,{recursive:true,force:true})}
}
/** Non-publishing preflight. The old JSON remains sole authority even if
 * either engine succeeds. Corrupt input never enters the fallback path. */
export function probeEpisodicMigration({dataDir,pythonExecutable,engine='auto',disk=false}={}, {probeNative=nativeProbe,probePython=pythonProbe,probeRuntime=verifyCandidateRuntime}={}){
 if(!dataDir||!['auto','native','python'].includes(engine))throw fail('INVALID_MIGRATION_OPTIONS')
 const root=validateLocalDataPath(dataDir)
 assertColdRestoreClear(root)
 const file=storageDataPath(root,'life-memory','episodic.json')
 validateLocalDataPath(dirname(file));assertOfflineImageClear(dirname(file))
 const recheckRoute=()=>{
  assertColdRestoreClear(root);assertOfflineImageClear(dirname(file))
  if(storageDataPath(root,'life-memory','episodic.json')!==file)throw fail('LEGACY_STORAGE_ROUTE_CHANGED')
 }
 return withDurableFileLock(file+'.lock',()=>{
  recheckRoute()
  // An unresolved physical authority must be examined by the recovery
  // protocol, not preflighted as if the old JSON were current.
  try{lstatSync(join(dirname(file),EPISODIC_CUTOVER_FILE));throw fail('SQLITE_CUTOVER_UNSETTLED')}catch(e){if(e.code!=='ENOENT')throw e}
  for(const suffix of ['','-journal','-wal','-shm']){
   try{lstatSync(join(dirname(file),EPISODIC_SQLITE_FILE)+suffix);throw fail('SQLITE_AUTHORITY_ALREADY_PRESENT')}catch(e){if(e.code!=='ENOENT')throw e}
  }
  const {snapshot,encoded,sourceDigest}=readLegacy(file)
  let backend,primaryFailed=false,runtimeValidated=false
  // Import capability and future production read/write capability are distinct.
  const runtime=(path)=>{if(disk)try{runtimeValidated=probeRuntime(path,snapshot)===true}catch{runtimeValidated=false}}
  if(engine!=='python'){
   try{inProbeTarget(file,disk,path=>{probeNative(snapshot,path);runtime(path)});backend='node:sqlite'}catch{primaryFailed=true}
  }
  if(!backend&&engine!=='native'&&pythonExecutable){try{inProbeTarget(file,disk,path=>{probePython(encoded,pythonExecutable,path);runtime(path)});backend='python:sqlite3'}catch{/* report bounded fallback failure, no writes */}}
  recheckRoute()
  if(readLegacy(file).sourceDigest!==sourceDigest)throw fail('LEGACY_SOURCE_CHANGED')
  return {ok:Boolean(backend),backend:backend||null,primaryFailed,packedRows:encoded.rows.length,episodes:encoded.expandedCount,authority:'json',published:false,...(disk?{diskValidated:Boolean(backend),runtimeValidated}:{}),...(!backend?{reason:'SQLITE_PROBE_UNAVAILABLE'}:{})}
 })
}

/** Open a populated candidate through the actual Gateway storage interface.
 * Internal/offline staging only: never select a live authority or create an
 * empty replacement from an unavailable database. The existing Gateway lock
 * serializes all calls; no user-facing runtime config selects this backend. */
export function openCandidateEpisodicStorage(path){
 const st=lstatSync(path)
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw fail('UNSAFE_SQLITE_CANDIDATE')
 // The caller owns the existing durable lock. Open read/write to allow
 // SQLite to recover its own interrupted transaction (a read-only open may
 // refuse a hot rollback journal). Missing or invalid schema is never created.
 const db=openEpisodicDb(path)
 try{
  // Verify the exact same stable projection once, including integrity_check.
  // Do not load a second full row array just to compare it again.
  db.exec('BEGIN')
  assertBoundedProjection(db);decodeStoredProjection(db)
  if(db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw fail('SQLITE_ROUNDTRIP_MISMATCH')
  db.exec('COMMIT')
  const store=candidateStore(db,{existing:true})
  const read=()=>{
   db.exec('BEGIN')
   try{assertBoundedProjection(db);const {snapshot}=decodeStoredProjection(db);db.exec('COMMIT');return snapshot}
   catch(error){rollbackAfterFailure(db);throw error}
  }
  return {
   initialize(){read()},
   read,
   replace(snapshot,text){return store.replace(portableWrite(snapshot,text))},
   close:()=>db.close()
  }
 }catch(error){db.close();throw error}
}

// A Python import may succeed on a machine whose host has no Node SQLite.
// Never misreport that as a runnable migrated memory store. This checks the
// same adapter used by the Gateway, under the candidate-only scratch path.
function verifyCandidateRuntime(path,snapshot){
 const storage=openCandidateEpisodicStorage(path)
 try{
  if(!sameProjection(encodeEpisodicSnapshot(storage.read()),encodeEpisodicSnapshot(snapshot)))return false
  const result=storage.replace(snapshot)
  return result.changed===0&&result.removed===0&&sameProjection(encodeEpisodicSnapshot(storage.read()),encodeEpisodicSnapshot(snapshot))
 }finally{storage.close()}
}

/** Build a populated, closed candidate in a caller-owned scratch directory.
 * A Python import is accepted only after the actual Node adapter validates
 * the result. No live paths or authority records are written here. */
export function buildEpisodicMigrationCandidate(snapshot,scratch,{pythonExecutable,engine='auto'}={}, {probeNative=nativeProbe,probePython=pythonProbe,probeRuntime=verifyCandidateRuntime}={}){
 if(!['auto','native','python'].includes(engine))throw fail('INVALID_MIGRATION_OPTIONS')
 const encoded=encodeEpisodicSnapshot(snapshot)
 const attempt=(name,build)=>{
  const path=join(scratch,name+'.sqlite3');closeSync(openSync(path,'wx',0o600))
  build(path)
  if(probeRuntime(path,snapshot)!==true)throw fail('SQLITE_RUNTIME_UNAVAILABLE')
  // The closed, actual adapter's payload must agree with the original even
  // if an importer reported success. Never publish a half-built candidate.
  if(!sameProjection(encodeEpisodicSnapshot(readCandidateEpisodicSnapshot(path)),encoded))throw fail('SQLITE_ROUNDTRIP_MISMATCH')
  return path
 }
 let primaryFailed=false,lastError=null
 if(engine!=='python')try{return {ok:true,path:attempt('native',path=>probeNative(snapshot,path)),backend:'node:sqlite',primaryFailed}}catch(e){primaryFailed=true;lastError=e}
 if(engine!=='native'&&pythonExecutable)try{return {ok:true,path:attempt('python',path=>probePython(encoded,pythonExecutable,path)),backend:'python:sqlite3',primaryFailed}}catch(e){lastError=e}
 return {ok:false,primaryFailed,reason:lastError?.code==='SQLITE_RUNTIME_UNAVAILABLE'?'SQLITE_RUNTIME_UNAVAILABLE':'SQLITE_IMPORT_UNAVAILABLE'}
}
