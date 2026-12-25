import {EPISODIC_MAX_EPISODES} from './episodic-limits.mjs'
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
import {expandVideoObservationGroups,packVideoObservationGroups} from './video-memory-observation-groups.mjs'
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
   clearLifecycleProjection(db)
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
 if(!meta||size.count>EPISODIC_MAX_EPISODES||size.bytes+meta.bytes>EPISODIC_MAX_FILE_BYTES)throw fail('LEGACY_SNAPSHOT_CAPACITY')
}
// Read a stable logical snapshot without creating schema or writing journal
// pages. Bound SQLite payloads before materializing rows, including malformed
// external candidates. The existing packed expansion and portable envelope
// are still the migration gate (shared capacity contract).
export function readCandidateEpisodicSnapshot(path,options){return readVerifiedCandidateEpisodicSnapshot(path,{...options,includePortableText:false}).snapshot}
// The expanded rows belong only to this read; no long-lived plaintext cache.
export function readVerifiedCandidateEpisodicSnapshot(path,{integrityCheck=false,writeWitness=false,includePortableText=true}={}){
 const st=lstatSync(path)
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw fail('UNSAFE_SQLITE_CANDIDATE')
 const db=openEpisodicDb(path,{readOnly:true})
 try{
  db.exec('BEGIN')
  assertBoundedProjection(db)
  const {projection,rowSizes,...result}=decodeStoredProjection(db,{retainRows:writeWitness,includePortableText})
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
function decodeStoredProjection(db,{retainRows=false,includePortableText=false}={}){
 const meta=db.prepare('SELECT body FROM episodic_meta WHERE singleton=1').get()
 if(!meta)throw fail('EMPTY_SQLITE_CANDIDATE')
 const snapshot={...JSON.parse(meta.body),episodes:[]},rawRows=retainRows?[]:null,signature=createHash('sha256')
 let canonical=true,rowsBytes=0
 const rowSizes=retainRows&&!includePortableText?[]:null
 for(const row of db.prepare('SELECT id,position,body FROM episodic_rows ORDER BY position').iterate()){
  const episode=JSON.parse(row.body),index=snapshot.episodes.length
  if(row.id!==episode?.id||row.position!==index||row.body!==JSON.stringify(episode))canonical=false
  snapshot.episodes.push(episode)
  // Runtime consumers need the exact pretty-envelope size, not the
  // whole serialized document. Reuse the indexed writer's per-row
  // indentation accounting; portable export still emits its original text.
  if(!includePortableText){const size=packedBytes(episode);rowsBytes+=size;if(rowSizes)rowSizes.push(size)}
  // Canonical JSON never contains a literal NUL; delimit row boundaries.
  signature.update(row.body).update('\0')
  if(rawRows)rawRows.push(row)
 }
 const expanded=validatePackedSnapshot(snapshot),{episodes,...metadata}=snapshot
 if(!canonical||JSON.stringify(metadata)!==meta.body)throw fail('SQLITE_ROUNDTRIP_MISMATCH')
 const text=includePortableText?portableText(snapshot):undefined
 const logicalBytes=includePortableText?Buffer.byteLength(text,'utf8'):envelopeBytes(metadata,episodes.length,rowsBytes)
 if(logicalBytes>EPISODIC_MAX_FILE_BYTES)throw Error('活体记忆写入超出既有文件上限，保留原件')
 return {snapshot,expanded,logicalBytes,...(includePortableText?{portableText:text}:{}),...(rowSizes?{rowSizes}:{}),rowSignature:'sqlite:'+signature.digest('hex'),...(rawRows?{projection:{metadata:meta.body,rows:rawRows}}:{})}
}
// A read-only connection may retain ONLY derived identities, checksums and
// the Gateway's scalar no-maintenance proof. It owns no transaction between
// calls. data_version is meaningful only on this very connection, after a
// complete verified decode; it is an invalidation signal, not an integrity proof.
const exactFileStamp=path=>{
 const st=lstatSync(path,{bigint:true})
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1n||st.ino===0n)return null
 // Hot journals/WAL belong to the original full verification/recovery route.
 for(const suffix of ['-journal','-wal','-shm'])try{lstatSync(path+suffix);return null}catch(e){if(e.code!=='ENOENT')throw e}
 return [st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join(':')
}
// The derived index is never authoritative and contains no memory text or
// private subject/actor metadata. Old full writers clear it; a newly opened
// connection certifies it from the canonical packed snapshot before use.
const localIndexTable='episodic_lifecycle_projection_v1'
const packedBytes=row=>{const text=JSON.stringify(row,null,2);let lines=1;for(let i=text.indexOf('\n');i!==-1;i=text.indexOf('\n',i+1))lines++;return Buffer.byteLength(text,'utf8')+4*lines}
const envelopeBytes=(metadata,count,rowsBytes)=>Buffer.byteLength(JSON.stringify({...metadata,episodes:[]},null,2)+'\n','utf8')+(count?rowsBytes+2*(count-1)+4:0)
function indexRow(group){return JSON.stringify([group.position,group.digest,group.bytes,group.ids])}
function clearLifecycleProjection(db){
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(localIndexTable))db.exec('DROP TABLE '+localIndexTable)
}
export function createVerifiedExactEpisodicReader(path){
 let stamp=exactFileStamp(path);if(!stamp)return null
 let db,writable=true
 try{db=openEpisodicDb(path);db.exec('PRAGMA secure_delete=ON')}catch(error){try{db?.close()}catch{};db=openEpisodicDb(path,{readOnly:true});writable=false}
 let witness=null,closed=false
 const version=()=>db.prepare('PRAGMA data_version').get().data_version
 const close=()=>{witness=null;if(!closed){closed=true;db.close()}}
 const makeWitness=(full,projection,before,proof,local)=>{
  const locators=new Map(),groups=new Map(),scalars=new Map();let order=0,rowsBytes=0
  for(const [position,packed] of full.snapshot.episodes.entries()){
   const ids=[packed.id,...(packed.visualObservations||[]).map(x=>x.id)]
   const group={id:packed.id,position,order,ids,digest:digest(projection.rows[position].body),bytes:full.rowSizes?.[position]??packedBytes(packed)}
   groups.set(group.id,group);rowsBytes+=group.bytes
   for(const id of ids)locators.set(id,group)
   order+=ids.length
  }
  if(local)for(const e of full.expanded)scalars.set(e.id,local.project(e))
  const metadata=JSON.parse(projection.metadata)
  if(envelopeBytes(metadata,groups.size,rowsBytes)!==full.logicalBytes)throw fail('SQLITE_ROUNDTRIP_MISMATCH')
  let canonicalPack=false
  try{const repacked=packVideoObservationGroups(full.expanded);canonicalPack=repacked.length===projection.rows.length&&repacked.every((row,i)=>JSON.stringify(row)===projection.rows[i].body)}catch{}
  return {version:before,metaDigest:digest(projection.metadata),locators,groups,scalars,rowsBytes,proof,from:local?.clock(),indexReady:false,localWritable:!db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' LIMIT 1").get()&&canonicalPack}
 }
 const loadGroups=(w,ids)=>{
  const groups=new Map(),out=new Map(),packed=new Map()
  for(const id of ids){const group=w.locators.get(id);if(group)groups.set(group.id,group)}
  const get=db.prepare('SELECT id,position,body FROM episodic_rows WHERE id=?')
  for(const group of groups.values()){
   const raw=get.get(group.id)
   if(!raw||raw.id!==group.id||raw.position!==group.position||digest(raw.body)!==group.digest)return null
   let expanded,row
   try{row=JSON.parse(raw.body);if(row.id!==raw.id||JSON.stringify(row)!==raw.body)throw Error('noncanonical-row');expanded=expandVideoObservationGroups([row])}catch{return null}
   if(expanded.length!==group.ids.length||expanded.some((e,i)=>e.id!==group.ids[i]))return null
   packed.set(group.id,row)
   expanded.forEach((e,i)=>out.set(e.id,{episode:e,order:group.order+i}))
  }
  return {out,packed}
 }
 const selected=(loaded,ids)=>[...loaded.out.values()].filter(x=>ids.has(x.episode.id)).sort((a,b)=>a.order-b.order).map(x=>x.episode)
 function seedProjection(w){
  clearLifecycleProjection(db)
  db.exec('CREATE TABLE '+localIndexTable+' (id TEXT PRIMARY KEY, body TEXT NOT NULL)')
  const put=db.prepare('INSERT INTO '+localIndexTable+' (id,body) VALUES (?,?)')
  for(const group of w.groups.values())put.run(group.id,indexRow(group))
 }
 // The closure must include every current clear visual member in any
 // affected packing scope, not merely the selected child's packed parent.
 // The original pack algorithm may promote/rehome a surviving observation.
 function dependencyClosure(w,ids,scopes=[]){
  const wanted=new Set(),domains=new Set(scopes.filter(Boolean))
  for(const id of ids){const group=w.locators.get(id);if(!group)continue
   for(const member of group.ids){wanted.add(member);const scope=w.scalars.get(member)?.packingScope;if(scope)domains.add(scope)}
  }
  if(domains.size)for(const [id,scalar] of w.scalars)if(domains.has(scalar.packingScope))for(const member of w.locators.get(id).ids)wanted.add(member)
  return wanted
 }
 function projectChanges(w,ids,rows,local){
  const affected=new Set([...ids].map(id=>w.locators.get(id)?.id).filter(Boolean)),seen=new Set(),order=new Map()
  for(const group of w.groups.values())group.ids.forEach((id,i)=>order.set(id,group.order+i))
  let ordinal=order.size
  for(const row of rows){
   if(typeof row?.id!=='string'||!row.id||seen.has(row.id)||order.has(row.id)&&!ids.has(row.id))throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
   if(!order.has(row.id))order.set(row.id,ordinal++)
   seen.add(row.id)
  }
  if([...ids].some(id=>!seen.has(id))||order.size>EPISODIC_MAX_EPISODES)throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
  const groups=[],raw=new Map(),scalars=new Map(w.scalars);let rowsBytes=0
  for(const group of w.groups.values())if(!affected.has(group.id))groups.push(group)
  for(const row of packVideoObservationGroups(rows)){
   const body=JSON.stringify(row),expanded=expandVideoObservationGroups([row]),members=expanded.map(e=>e.id)
   const group={id:row.id,ids:members,digest:digest(body),bytes:packedBytes(row)}
   if(raw.has(row.id)||members.some(id=>!seen.delete(id)))throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
   groups.push(group);raw.set(group.id,body);for(const e of expanded)scalars.set(e.id,local.project(e))
  }
  if(seen.size)throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
  // Full pack filters the original expanded array in place. Sort the
  // surviving roots by exactly that original logical ordinal (new rows
  // append), even when a child is promoted or joins a different old root.
  groups.sort((a,b)=>order.get(a.id)-order.get(b.id))
  const nextGroups=new Map(),nextLocators=new Map(),nextScalars=new Map();let logicalOrder=0
  for(const [position,g] of groups.entries()){
   const group=g.position===position&&g.order===logicalOrder?g:{...g,position,order:logicalOrder};rowsBytes+=group.bytes
   if(nextGroups.has(group.id))throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
   nextGroups.set(group.id,group)
   for(const id of group.ids){if(nextLocators.has(id)||!scalars.has(id))throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH');nextLocators.set(id,group);nextScalars.set(id,scalars.get(id));logicalOrder++}
  }
  if(nextLocators.size!==order.size)throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
  return {groups:nextGroups,locators:nextLocators,scalars:nextScalars,rowsBytes,raw,order}
 }
 function verifyCommitIdentity(checkAuthority){
  checkAuthority?.()
  const st=lstatSync(path,{bigint:true})
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1n||[st.dev,st.ino].join(':')!==stamp.split(':').slice(0,2).join(':'))throw fail('SQLITE_AUTHORITY_CHANGED')
 }
 function commitLocalChanges(w,meta,ids,applied,local,at,checkAuthority){
  if(applied.write===false)return {next:{...w,proof:local.certify?.(w.scalars,meta,applied.rows)??null,from:at},afterCommit:applied.afterCommit,changed:0,value:applied.value,wrote:false}
  let projected=projectChanges(w,ids,applied.rows,local),nextMeta=applied.metadata
  const tooLarge=()=>envelopeBytes(nextMeta,projected.groups.size,projected.rowsBytes)>EPISODIC_MAX_FILE_BYTES
  // Exact feeling writes already check the pre-pruning envelope and current
  // authorization in the original Gateway. Preserve that rejection order.
  if(tooLarge()&&Object.hasOwn(applied,'capacityValue'))return {next:w,value:applied.capacityValue,wrote:false,changed:0}
  if(applied.beforeCommit&&!applied.beforeCommit())return {next:w,value:applied.rejectedValue,wrote:false,changed:0}
  // Same ordering as the original full semantic/health capacity checks.
  if(tooLarge()&&applied.capacityFallback){applied.capacityFallback();projected=projectChanges(w,ids,applied.rows,local)}
  nextMeta=local.finalizeMetadata?.(applied.rows,nextMeta)??nextMeta
  if(tooLarge()&&nextMeta.healthEvents?.some(r=>r.retentionWitness))nextMeta={...nextMeta,healthEvents:nextMeta.healthEvents.map(({retentionWitness,...row})=>row)}
  if(tooLarge()){
   if(applied.beforeWrite)return null // admission has not appended its archive
   throw Error('活体记忆写入超出既有文件上限，保留原件')
  }
  applied.beforeWrite?.()
  checkAuthority?.()
  // BEGIN IMMEDIATE protects SQL writers, not a raw filesystem replacement.
  // The authority must still be the selected original physical file.
  if(exactFileStamp(path)!==stamp)throw fail('SQLITE_AUTHORITY_CHANGED')
  if(!w.indexReady)seedProjection(w)
  const getIndex=db.prepare('SELECT body FROM '+localIndexTable+' WHERE id=?'),putIndex=db.prepare('UPDATE '+localIndexTable+' SET body=? WHERE id=?'),insertIndex=db.prepare('INSERT INTO '+localIndexTable+'(id,body) VALUES (?,?)')
  const put=db.prepare('UPDATE episodic_rows SET body=? WHERE id=? AND position=?'),move=db.prepare('UPDATE episodic_rows SET position=? WHERE id=? AND position=?'),putMove=db.prepare('UPDATE episodic_rows SET body=?,position=? WHERE id=? AND position=?'),insert=db.prepare('INSERT INTO episodic_rows(id,position,body) VALUES (?,?,?)')
  const get=db.prepare('SELECT id,position,body FROM episodic_rows WHERE id=?'),getPosition=db.prepare('SELECT position FROM episodic_rows WHERE id=?')
  for(const old of w.groups.values())if(!projected.groups.has(old.id)){
   if(getIndex.get(old.id)?.body!==indexRow(old)||db.prepare('DELETE FROM episodic_rows WHERE id=? AND position=?').run(old.id,old.position).changes!==1||db.prepare('DELETE FROM '+localIndexTable+' WHERE id=?').run(old.id).changes!==1||getPosition.get(old.id)||getIndex.get(old.id))throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
  }
  for(const group of projected.groups.values()){
   const old=w.groups.get(group.id),body=projected.raw.get(group.id),bodyChanged=!old||old.digest!==group.digest,moved=old&&old.position!==group.position,indexChanged=bodyChanged||moved
   if(!bodyChanged&&!moved&&!indexChanged)continue
   if(old&&getIndex.get(group.id)?.body!==indexRow(old))throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
   if(bodyChanged){
    if(body===undefined)throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
    const result=!old?insert.run(group.id,group.position,body):moved?putMove.run(body,group.position,group.id,old.position):put.run(body,group.id,old.position)
    if(result.changes!==1)throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
    const actual=get.get(group.id);if(actual?.position!==group.position||actual.body!==body)throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
   }else if(moved){if(move.run(group.position,group.id,old.position).changes!==1||getPosition.get(group.id)?.position!==group.position)throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')}
   if((old?putIndex.run(indexRow(group),group.id):insertIndex.run(group.id,indexRow(group))).changes!==1||getIndex.get(group.id)?.body!==indexRow(group))throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
  }
  const metaBody=JSON.stringify(nextMeta)
  if(metaBody!==JSON.stringify(meta)){
   db.prepare('UPDATE episodic_meta SET body=? WHERE singleton=1').run(metaBody)
   if(db.prepare('SELECT body FROM episodic_meta WHERE singleton=1').get()?.body!==metaBody)throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
  }
  const next={...w,groups:projected.groups,locators:projected.locators,scalars:projected.scalars,rowsBytes:projected.rowsBytes,metaDigest:digest(metaBody),proof:null,from:at,indexReady:true}
  next.proof=local.certify?.(next.scalars,nextMeta,applied.rows)??null
  return {next,afterCommit:applied.afterCommit,changed:applied.changed??0,value:applied.value,wrote:true,order:projected.order}
 }
 function writeLocal(w,meta,loaded,ids,plan,local,checkAuthority){
  const rows=selected(loaded,ids)
  if(rows.length!==ids.size)return null
  const applied=local.apply(rows,meta,plan)
  if(!applied||applied.rows.length!==rows.length)throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
  const result=commitLocalChanges(w,meta,ids,applied,local,plan.at,checkAuthority)
  for(const row of applied.rows){const entry=loaded.out.get(row.id);if(entry)entry.episode=row}
  return result
 }
 function read(ids,{certify,current,local,all=false,checkAuthority,selection=null}){
  if(closed||exactFileStamp(path)!==stamp)return null
  const before=version(),requested=new Set(ids)
  let result,nextWitness=null,afterCommit=null,wrote=false,changed=0,decoded=null,maintenanceView=null
  const useLocal=!!(writable&&witness?.localWritable&&local&&(!witness.proof||!current(witness.proof)))
  db.exec(useLocal?'BEGIN IMMEDIATE':'BEGIN')
  try{
   const rawMeta=db.prepare('SELECT body FROM episodic_meta WHERE singleton=1').get()
   const matches=witness&&before===witness.version&&version()===before&&rawMeta&&digest(rawMeta.body)===witness.metaDigest
   if(matches&&witness.proof&&current(witness.proof)){
    const loaded=loadGroups(witness,requested)
    if(loaded&&current(witness.proof)){result={episodes:selected(loaded,requested)};nextWitness=witness}
   }
   if(!result&&matches&&useLocal){
    const meta=JSON.parse(rawMeta.body),plan=local.plan(witness.scalars,meta,witness.from)
    if(plan){
     const dependencies=dependencyClosure(witness,[...plan.ids,...(plan.support||[])])
     const loaded=loadGroups(witness,new Set([...requested,...dependencies]))
     if(loaded){
      if(plan.run||plan.ids.length){
       const update=writeLocal(witness,meta,loaded,dependencies,plan,local,checkAuthority)
       if(update){result={episodes:selected(loaded,requested)};nextWitness=update.next;afterCommit=update.afterCommit;changed=update.changed;wrote=update.wrote
        if(wrote&&all)maintenanceView={order:update.order,rows:new Map(selected(loaded,dependencies).map(e=>[e.id,e]))}
       }
      }else{result={episodes:selected(loaded,requested)};nextWitness={...witness,proof:local.certify?.(witness.scalars,meta)??null,from:plan.at}}
     }
    }
   }
   if(!result){
    // An invalid proof or structural change must not turn into absence.
    assertBoundedProjection(db)
    const {projection,...full}=decodeStoredProjection(db,{retainRows:true})
    decoded={projection,full}
    const proof=certify(full.expanded,full.snapshot)
    const fresh=makeWitness(full,projection,before,proof,local)
    const stable=proof&&current(proof),plan=stable?null:local?.plan(fresh.scalars,JSON.parse(projection.metadata),fresh.from)
    if(stable||writable&&plan&&!plan.run&&plan.ids.length===0){
     nextWitness=fresh;result={episodes:full.expanded.filter(e=>requested.has(e.id))}
    }else{
     const token={};verifiedReads.set(token,{path,projection});full.writeWitness=token;result={full,plan};nextWitness=fresh
    }
   }
   if(all&&!result.full&&selection&&nextWitness){
    // Only the verified canonical logical order may seed/reconcile a search
    // projection. A maintenance repack can expose the old order for this
    // call; preserve that original full-oracle behavior in this case.
    const order=[...nextWitness.locators.keys()]
    if(!maintenanceView||order.every((id,i)=>maintenanceView.order.get(id)===i)){
     const groups=selection.scalarsOnly?[]:[...nextWitness.groups.values()].map(g=>({id:g.id,digest:g.digest,ids:[...g.ids]}))
     const changedIds=new Set(groups.filter(g=>selection.prior?.get(g.id)!==g.digest).flatMap(g=>g.ids))
     // A cold projection (or a complete replacement) is cheaper to seed
     // through one sequential verified decode than N individual point reads.
     if(!decoded&&changedIds.size&&changedIds.size===order.length){
      const {projection,...full}=decodeStoredProjection(db,{retainRows:true})
      if(projection.rows.length!==groups.length||projection.rows.some((row,i)=>row.id!==groups[i].id||digest(row.body)!==groups[i].digest))throw fail('SQLITE_LOCAL_PROJECTION_MISMATCH')
      decoded={projection,full}
     }
     const changed=decoded?decoded.full.expanded.filter(e=>changedIds.has(e.id)):null
     const loaded=changed===null?loadGroups(nextWitness,changedIds):null
     const rows=changed??(loaded?selected(loaded,changedIds):null)
     if(rows&&rows.length===changedIds.size){
      const picked=selection.choose({groups,order,rows,...(selection.scalarsOnly?{scalars:order.map(id=>nextWitness.scalars.get(id))}:{})})
      if(Array.isArray(picked)&&new Set(picked).size===picked.length&&picked.every(id=>nextWitness.locators.has(id))){
       const wanted=new Set(picked),fresh=decoded?decoded.full.expanded.filter(e=>wanted.has(e.id)):null
       const points=fresh===null?loadGroups(nextWitness,wanted):null
       const hits=fresh??(points?selected(points,wanted):null)
       if(hits&&hits.length===wanted.size){
        const byId=new Map(hits.map(e=>[e.id,e]))
        result={episodes:picked.map(id=>byId.get(id)),selected:true}
       }
      }
     }
    }
   }
   if(all&&!result.full&&!result.selected){
    // Non-exact consumers still need the complete authorized candidate
    // corpus. Materialize once, after indexed maintenance, rather than
    // handing a subset to downstream writers or rerunning global decay.
    const {projection,full}=decoded??(()=>{const {projection,...full}=decodeStoredProjection(db,{retainRows:true});return {projection,full}})()
    const token={};verifiedReads.set(token,{path,projection});full.writeWitness=token
    if(maintenanceView){
     // The full oracle returns its pre-pack expanded ordering for this
     // operation, then the new packed order on the next read.
     const {order,rows}=maintenanceView
     if(full.expanded.some((e,i)=>order.get(e.id)!==i))full.rowSignature=null
     full.expanded=full.expanded.map(e=>rows.get(e.id)||e).sort((a,b)=>order.get(a.id)-order.get(b.id))
    }
    result={full,maintained:true,changed}
   }
   if(wrote)verifyCommitIdentity(checkAuthority)
   db.exec('COMMIT')
  }catch(error){rollbackAfterFailure(db);close();throw error}
  let afterStamp,consistent
  try{afterStamp=exactFileStamp(path);const sameIdentity=afterStamp&&afterStamp.split(':').slice(0,2).join(':')===stamp.split(':').slice(0,2).join(':')
   consistent=version()===before&&sameIdentity&&(wrote||afterStamp===stamp)
  }catch{consistent=false}
  if(!consistent){try{close()}catch{};afterCommit?.();return null}
  stamp=afterStamp;witness=nextWitness;afterCommit?.()
  return result
 }
 // Admission and exact post-experience mutations run after the original
 // maintenance pass, under the same verified writer used for fading. No
 // model/IO work that can await is permitted inside this transaction.
 function edit({local,current,prepare,ids=[],append=false,checkAuthority}){
  if(closed||!writable||!witness?.localWritable||exactFileStamp(path)!==stamp)return null
  const before=version();if(before!==witness.version)return null
  let update=null
  db.exec('BEGIN IMMEDIATE')
  try{
   const raw=db.prepare('SELECT body FROM episodic_meta WHERE singleton=1').get()
   if(!raw||version()!==before||digest(raw.body)!==witness.metaDigest){db.exec('ROLLBACK');return null}
   const meta=JSON.parse(raw.body),stable=witness.proof&&current(witness.proof)
   const plan=stable?null:local.plan(witness.scalars,meta,witness.from)
   // Maintenance and admission/feeling are distinct original commits. If
   // another stage became due after the first pass, use the complete route.
   if(!stable&&(!plan||plan.ids.length)){db.exec('ROLLBACK');return null}
   const addition=append?prepare(meta,{count:witness.locators.size,has:id=>witness.locators.has(id)}):null
   if(append&&(!addition||!Array.isArray(addition.rows)||!addition.rows.length||witness.locators.size+addition.rows.length>EPISODIC_MAX_EPISODES||addition.rows.some(e=>witness.locators.has(e.id))||new Set(addition.rows.map(e=>e.id)).size!==addition.rows.length)){db.exec('ROLLBACK');return null}
   const dependencies=dependencyClosure(witness,[...ids,...(local.graphDependencies?.(meta)||[])],addition?.rows.map(e=>local.project(e).packingScope)||[])
   const loaded=loadGroups(witness,dependencies)
   if(!loaded){db.exec('ROLLBACK');return null}
   const rows=selected(loaded,dependencies)
   const applied=append?addition.join(rows):prepare({...meta,episodes:rows})
   if(!applied){db.exec('ROLLBACK');return null}
   update=commitLocalChanges(witness,meta,dependencies,applied,local,local.clock(),checkAuthority)
   if(!update){db.exec('ROLLBACK');return null}
   if(update.wrote)verifyCommitIdentity(checkAuthority)
   db.exec('COMMIT')
  }catch(error){rollbackAfterFailure(db);close();throw error}
  // Never replay a committed mutation solely because the connection cannot
  // certify its next operation. The original source receipt is unchanged.
  try{const after=exactFileStamp(path)
   if(version()!==before||!after||after.split(':').slice(0,2).join(':')!==stamp.split(':').slice(0,2).join(':')||!update.wrote&&after!==stamp)close()
   else{stamp=after;witness=update.next}
  }catch{try{close()}catch{}}
  update.afterCommit?.()
  return {value:update.value}
 }
 function append(options){return edit({...options,append:true})?.value??null}

 return {read,append,edit,close}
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
