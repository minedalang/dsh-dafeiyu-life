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
const require=createRequire(import.meta.url)
const digest=s=>createHash('sha256').update(s).digest('hex')
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const fail=(code)=>{const error=Error(code);error.code=code;return error}
export function encodeEpisodicSnapshot(snapshot){
 if(!snapshot||snapshot.version!==1||!Array.isArray(snapshot.episodes)||!Array.isArray(snapshot.archiveKeys))throw fail('INVALID_LEGACY_SNAPSHOT')
 const expanded=expandVideoObservationGroups(snapshot.episodes)
 if(expanded.some(e=>typeof e.id!=='string'||!e.id))throw fail('INVALID_EPISODE_ID')
 // Preserve nested visual receipts in their original packed row. Preserve all
 // other root fields, including pending transactions, unknown optional fields,
 // associations and archive keys. No reinterpretation of memory content.
 const {episodes,...metadata}=snapshot
 return {metadata:JSON.stringify(metadata),rows:episodes.map((e,position)=>({id:e.id,position,body:JSON.stringify(e)})),expandedCount:expanded.length}
}
export function createCandidateEpisodicStore(db){
 db.exec('PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS episodic_meta (singleton INTEGER PRIMARY KEY CHECK(singleton=1), body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS episodic_rows (id TEXT PRIMARY KEY, position INTEGER NOT NULL, body TEXT NOT NULL);')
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
   const old=projection(),oldRows=new Map((old?.rows||[]).map(r=>[r.id,r]));let changed=0,removed=0
   for(const row of encoded.rows){const prev=oldRows.get(row.id);if(!prev||prev.position!==row.position||prev.body!==row.body){put.run(row.id,row.position,row.body);changed++}oldRows.delete(row.id)}
   for(const id of oldRows.keys()){remove.run(id);removed++}
   if(old?.metadata!==encoded.metadata)putMeta.run(encoded.metadata)
   const actual=projection()
   if(actual.metadata!==encoded.metadata||!same(actual.rows,encoded.rows))throw fail('SQLITE_ROUNDTRIP_MISMATCH')
   beforeCommit?.()
   db.exec('COMMIT');return {changed,removed,count:encoded.expandedCount}
  }catch(error){db.exec('ROLLBACK');throw error}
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
function verifyProjection(db,encoded){
 const actual=readProjection(db)
 if(!actual||actual.metadata!==encoded.metadata||!same(actual.rows,encoded.rows)||db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw fail('SQLITE_ROUNDTRIP_MISMATCH')
}
function nativeProbe(snapshot,path=':memory:'){
 const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(path)
 const encoded=encodeEpisodicSnapshot(snapshot)
 let result
 try{result=createCandidateEpisodicStore(db).replace(snapshot);verifyProjection(db,encoded)}finally{db.close()}
 if(path!==':memory:'){
  const reopened=new DatabaseSync(path,{readOnly:true})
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
 const {DatabaseSync}=require('node:sqlite'),reader=new DatabaseSync(path,{readOnly:true})
 let expected
 try{
  const p=readProjection(reader)
  if(!p)throw fail('EMPTY_SQLITE_CANDIDATE')
  expected=encodeEpisodicSnapshot({...JSON.parse(p.metadata),episodes:p.rows.map(r=>JSON.parse(r.body))})
  verifyProjection(reader,expected)
 }finally{reader.close()}
 const db=new DatabaseSync(path)
 try{
  verifyProjection(db,expected)
  const store=createCandidateEpisodicStore(db)
  return {
   initialize(){if(!store.read())throw fail('EMPTY_SQLITE_CANDIDATE')},
   read(){const x=store.read();if(!x)throw fail('EMPTY_SQLITE_CANDIDATE');return x},
   replace(snapshot,text=JSON.stringify(snapshot,null,2)+'\n'){
    // Legacy envelope stays in force until capacity/backup gates are approved.
    if(Buffer.byteLength(text,'utf8')>EPISODIC_MAX_FILE_BYTES)throw fail('LEGACY_SNAPSHOT_CAPACITY')
    return store.replace(snapshot)
   },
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
  if(!same(encodeEpisodicSnapshot(storage.read()),encodeEpisodicSnapshot(snapshot)))return false
  const result=storage.replace(snapshot)
  return result.changed===0&&result.removed===0&&same(encodeEpisodicSnapshot(storage.read()),encodeEpisodicSnapshot(snapshot))
 }finally{storage.close()}
}
