/** Logical episodic snapshot API for both legacy and candidate SQLite stores.
 * The locator is an explicit commit record, never inferred from DB existence.
 * Startup publishes the locator only after a verified journaled cutover.
 * A selected database failure must never become an empty/stale JSON store. */
import {lstatSync,readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {expandVideoObservationGroups} from './video-memory-observation-groups.mjs'
import {createLegacyEpisodicStorage,EPISODIC_MAX_FILE_BYTES} from './episodic-snapshot.mjs'
import {openCandidateEpisodicStorage,readVerifiedCandidateEpisodicSnapshot,replaceCandidateEpisodicSnapshot,EPISODIC_SQLITE_FILE,EPISODIC_CUTOVER_FILE,EPISODIC_SQLITE_LOCATOR} from './episodic-sqlite-migration.mjs'
export {EPISODIC_SQLITE_FILE,EPISODIC_SQLITE_LOCATOR}
const stat=path=>{try{return lstatSync(path)}catch(e){if(e.code==='ENOENT')return null;throw e}}
const checkPlain=(s)=>{if(!s?.isFile()||s.isSymbolicLink()||s.nlink!==1)throw Error('活体记忆权威文件缺失或不安全')}
export function resolveEpisodicAuthority(file,{strictUtf8=false}={}){
 if(stat(join(dirname(file),EPISODIC_CUTOVER_FILE)))throw Error('SQLite 记忆迁移尚未结算；禁止读写，须先核验事务')
 const path=join(dirname(file),EPISODIC_SQLITE_FILE),node=stat(file)
 const physicalExists=()=>['','-journal','-wal','-shm'].some(suffix=>stat(path+suffix))
 if(!node){if(physicalExists())throw Error('存在 SQLite 数据但缺少权威定位记录；禁止初始化空库');return {kind:'missing'}}
 checkPlain(node)
 if(node.size>EPISODIC_MAX_FILE_BYTES)throw Error('活体记忆权威文件过大')
 // Ordinary JSON can contain arbitrary extension fields; only an exact
 // explicit format identifies a locator. Unknown locator variants fail closed.
 const bytes=readFileSync(file)
 if(bytes.length>EPISODIC_MAX_FILE_BYTES)throw Error('活体记忆权威文件过大')
 const text=strictUtf8?new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes):bytes.toString('utf8'),raw=JSON.parse(text)
 if(raw?.format!==EPISODIC_SQLITE_LOCATOR.format){
  if(physicalExists())throw Error('JSON 与 SQLite 权威状态冲突；请停机核验')
  if(raw?.version!==1||!Array.isArray(raw.episodes)||!Array.isArray(raw.archiveKeys))throw Error('可衰减记忆版本不兼容')
  return {kind:'json',payload:{snapshot:raw,text,bytes}}
 }
 if(raw.version!==1||raw.database!==EPISODIC_SQLITE_FILE||Object.keys(raw).length!==3)throw Error('SQLite 权威定位记录不兼容')
 checkPlain(stat(path))
 for(const suffix of ['-journal','-wal','-shm']){const s=stat(path+suffix);if(s)checkPlain(s)}
 return {kind:'sqlite',path}
}
function withSqlite(path,fn){const storage=openCandidateEpisodicStorage(path);try{return fn(storage)}finally{storage.close()}}
// readVerifiedCandidateEpisodicSnapshot already verifies the packed shape, row order,
// IDs and expanded visual groups. Enforce the original *pretty JSON* envelope
// on that same decoded value; do not parse our own serialization or expand the
// groups again. The logical backup path still returns identical text/bytes.
function readSqliteLogical(path,{integrityCheck=false,writeWitness=false}={}){
 const {snapshot,expanded,writeWitness:verified}=readVerifiedCandidateEpisodicSnapshot(path,{integrityCheck,writeWitness}),text=JSON.stringify(snapshot,null,2)+'\n'
 if(Buffer.byteLength(text,'utf8')>EPISODIC_MAX_FILE_BYTES)throw Error('活体记忆写入超出既有文件上限，保留原件')
 return {snapshot,text,expanded,...(writeWitness?{verified}:{})}
}
// The logical payload keeps the original portable format, not the locator or
// raw database pages. Physical sidecars are never included in portable files.
export function readAuthoritativeEpisodicSnapshot(file,options={}){
 const authority=resolveEpisodicAuthority(file,options)
 if(authority.kind==='missing'){if(options.allowMissing)return null;throw Object.assign(Error('活体记忆文件缺失'),{code:'ENOENT'})}
 if(authority.kind==='json')return authority.payload
 const {snapshot,text}=readSqliteLogical(authority.path)
 return {snapshot,text,bytes:Buffer.from(text,'utf8')}
}
export function createAuthoritativeEpisodicStorage(file){
 const legacy=createLegacyEpisodicStorage(file)
 let scope=null
 return {
  // The existing Gateway lock bounds this synchronous scope. No plaintext
  // witness is kept after the operation, including exceptions.
  withReadScope(fn){if(scope)return fn();scope={};try{return fn()}finally{scope=null}},
  read(){const a=resolveEpisodicAuthority(file);return a.kind==='missing'?null:a.kind==='json'?a.payload.snapshot:readSqliteLogical(a.path).snapshot},
  // Gateway consumes the already verified, expanded rows from the same
  // read. Portable backups and ordinary read() still use the packed format.
  readExpanded(){
   if(scope){scope.source=null;scope.verified=null}
   const a=resolveEpisodicAuthority(file);if(a.kind==='missing')return null
   if(a.kind==='json')return {...a.payload.snapshot,episodes:expandVideoObservationGroups(a.payload.snapshot.episodes)}
   const {snapshot,expanded,verified}=readSqliteLogical(a.path,{writeWitness:!!scope}),source={...snapshot,episodes:expanded}
   if(scope){scope.source=source;scope.verified=verified}
   return source
  },
  initialize(empty){const a=resolveEpisodicAuthority(file);if(a.kind==='sqlite')withSqlite(a.path,s=>s.initialize(empty));else legacy.initialize(empty)},
  replace(snapshot,text=JSON.stringify(snapshot,null,2)+'\n',source){
   const verifiedRead=scope&&scope.source===source?scope.verified:undefined
   if(scope){scope.source=null;scope.verified=null}
   const a=resolveEpisodicAuthority(file)
   if(a.kind!=='sqlite')return legacy.replace(snapshot,text)
   // Bind the actual selected SQLite payload to the portable representation.
   // A compact or unrelated caller-provided text must not admit an unreadable
   // database. Decode the canonical payload once; candidate encoding performs
   // the existing packed-group validation, including global child identity.
   const canonical=JSON.stringify(snapshot,null,2)+'\n'
   if(Buffer.byteLength(text,'utf8')>EPISODIC_MAX_FILE_BYTES||Buffer.byteLength(canonical,'utf8')>EPISODIC_MAX_FILE_BYTES)throw Error('活体记忆写入超出既有文件上限，保留原件')
   if(text!==canonical&&JSON.stringify(JSON.parse(text),null,2)+'\n'!==canonical)throw Error('SQLite 权威写入与可移植快照不一致，保留原件')
   return replaceCandidateEpisodicSnapshot(a.path,JSON.parse(canonical),{verifiedRead})
  }
 }
}

/** A cold image is physical, not a portable logical backup. Prove that a
 * captured SQLite authority has its closed database and a complete logical
 * projection. Read-only verification must not recover/modify image files.
 * Legacy images keep their historical format compatibility. */
export function verifyColdEpisodicImage(file){
 const folder=dirname(file),db=join(folder,EPISODIC_SQLITE_FILE)
 if(stat(join(folder,EPISODIC_CUTOVER_FILE)))throw Error('冷快照含未结算的 SQLite 迁移事务；请先恢复迁移')
 const sidecars=['-journal','-wal','-shm']
 if(sidecars.some(s=>stat(db+s)))throw Error('冷快照含未结算的 SQLite 日志；请先恢复数据库并重新备份')
 const node=stat(file)
 if(!stat(db)){
  // Old cold images deliberately preserve opaque legacy state. Only the
  // explicit SQLite locator creates the new physical dependency.
  if(!node?.isFile()||node.isSymbolicLink()||node.size>EPISODIC_MAX_FILE_BYTES)return {authority:'legacy'}
  let locator;try{locator=JSON.parse(readFileSync(file,'utf8'))}catch{return {authority:'legacy'}}
  if(locator?.format!==EPISODIC_SQLITE_LOCATOR.format)return {authority:'legacy'}
 }
 const a=resolveEpisodicAuthority(file)
 if(a.kind!=='sqlite')throw Error('冷快照中的 SQLite 权威数据不一致')
 readSqliteLogical(a.path,{integrityCheck:true})
 return {authority:'sqlite'}
}
