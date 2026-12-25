/** Logical episodic snapshot API for both legacy and candidate SQLite stores.
 * The locator is an explicit commit record, never inferred from DB existence.
 * Startup publishes the locator only after a verified journaled cutover.
 * A selected database failure must never become an empty/stale JSON store. */
import {lstatSync,readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {expandVideoObservationGroups} from './video-memory-observation-groups.mjs'
import {createLegacyEpisodicStorage,EPISODIC_MAX_FILE_BYTES} from './episodic-snapshot.mjs'
import {createVerifiedExactEpisodicReader,openCandidateEpisodicStorage,readVerifiedCandidateEpisodicSnapshot,replaceCandidateEpisodicSnapshot,EPISODIC_SQLITE_FILE,EPISODIC_CUTOVER_FILE,EPISODIC_SQLITE_LOCATOR} from './episodic-sqlite-migration.mjs'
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
function readSqliteLogical(path,{integrityCheck=false,writeWitness=false,includePortableText=false}={}){
 const {snapshot,expanded,portableText:text,rowSignature,logicalBytes,writeWitness:verified}=readVerifiedCandidateEpisodicSnapshot(path,{integrityCheck,writeWitness,includePortableText})
 return {snapshot,text,expanded,rowSignature,logicalBytes,...(writeWitness?{verified}:{})}
}
// The logical payload keeps the original portable format, not the locator or
// raw database pages. Physical sidecars are never included in portable files.
export function readAuthoritativeEpisodicSnapshot(file,options={}){
 const authority=resolveEpisodicAuthority(file,options)
 if(authority.kind==='missing'){if(options.allowMissing)return null;throw Object.assign(Error('活体记忆文件缺失'),{code:'ENOENT'})}
 if(authority.kind==='json')return authority.payload
 const {snapshot,text}=readSqliteLogical(authority.path,{includePortableText:true})
 return {snapshot,text,bytes:Buffer.from(text,'utf8')}
}
export function createAuthoritativeEpisodicStorage(file){
 const legacy=createLegacyEpisodicStorage(file)
 let scope=null,exactReader=null,exactPath=null
 const clearExact=()=>{exactReader?.close();exactReader=null;exactPath=null}
 // The logical locator is still the authority selector even inside an
 // indexed operation. Recheck at the original write boundary, including
 // after synchronous provenance/semantic callbacks.
 const checkIndexedAuthority=path=>{
  const current=resolveEpisodicAuthority(file)
  if(current.kind!=='sqlite'||current.path!==path)throw Error('SQLite 权威定位在提交前变化，保留原件')
 }
 // Health is an operation-local observation, tied to the actual expanded
 // snapshot (or successful replacement) used by the Gateway. Never inspect
 // an independent file/locator after a recall or retain plaintext across calls.
 const observe=(source,authority,logicalBytes)=>{
  if(scope?.healthRequested)scope.health={source,value:{authority,logicalBytes,byteLimit:EPISODIC_MAX_FILE_BYTES}}
 }
 return {
  // The existing Gateway lock bounds this synchronous scope. No plaintext
  // witness is kept after the operation, including exceptions.
  withReadScope(fn){if(scope)return fn();scope={};try{return fn()}catch(error){clearExact();throw error}finally{scope=null}},
  close:clearExact,
  requestHealthSnapshot(){if(scope){scope.healthRequested=true;scope.health=null}},
  healthSnapshot(source){return scope?.health?.source===source&&scope?.health?.value?{...scope.health.value}:null},
  snapshotSignature(source){return scope?.source===source?scope.signature??null:null},
  read(){clearExact();const a=resolveEpisodicAuthority(file);return a.kind==='missing'?null:a.kind==='json'?a.payload.snapshot:readSqliteLogical(a.path).snapshot},
  // Gateway consumes the already verified, expanded rows from the same
  // read. Portable backups and ordinary read() still use the packed format.
  readExpanded(){
   if(scope){scope.source=null;scope.verified=null;scope.health=null;scope.signature=null}
   const a=resolveEpisodicAuthority(file);if(a.kind==='missing')return null
   if(a.kind==='json'){
    const source={...a.payload.snapshot,episodes:expandVideoObservationGroups(a.payload.snapshot.episodes)}
    observe(source,'json',a.payload.bytes.length);return source
   }
   const {snapshot,expanded,verified,logicalBytes,rowSignature}=readSqliteLogical(a.path,{writeWitness:!!scope}),source={...snapshot,episodes:expanded}
   if(scope){scope.source=source;scope.verified=verified;scope.signature=rowSignature}
   if(scope?.healthRequested)observe(source,'sqlite',logicalBytes)
   return source
  },
  // Only a caller holding the original synchronous Gateway scope may use
  // this subset API. Never hand a subset to an authority writer as a snapshot.
  readExact(ids,proof){
   if(!scope)return null
   scope.source=null;scope.verified=null;scope.health=null;scope.signature=null
   const a=resolveEpisodicAuthority(file)
   if(a.kind!=='sqlite'){
    clearExact()
    if(!proof.all)return null
    const source=a.kind==='json'?{...a.payload.snapshot,episodes:expandVideoObservationGroups(a.payload.snapshot.episodes)}:null
    if(source)observe(source,'json',a.payload.bytes.length)
    return source?{full:source}:null
   }
   if(exactPath!==a.path){clearExact();exactPath=a.path}
   exactReader??=createVerifiedExactEpisodicReader(a.path)
   if(!exactReader)return null
   let result
   try{result=exactReader.read(ids,{...proof,checkAuthority:()=>checkIndexedAuthority(a.path)})}catch(error){clearExact();throw error}
   if(!result){clearExact();return null}
   if(result.full){
    const {snapshot,expanded,writeWitness,logicalBytes,rowSignature}=result.full,source={...snapshot,episodes:expanded}
    // The verified scalar witness remains valid if full maintenance needs
    // no replacement; a replacement explicitly clears it before writing.
    scope.source=source;scope.verified=writeWitness;scope.signature=rowSignature
    if(scope.healthRequested)observe(source,'sqlite',logicalBytes)
    return {full:source,plan:result.plan??null,maintained:result.maintained===true,changed:result.changed??0}
   }
   return result
  },
  readMaintained(proof){return this.readExact?.([],{...proof,all:true})??null},
  selectIndexed(proof,selection){return this.readExact?.([],{...proof,all:true,selection})??null},
  appendIndexed(proof,prepare){
   if(!scope)return null
   const a=resolveEpisodicAuthority(file)
   if(a.kind!=='sqlite'){clearExact();return null}
   // Reuse the exact reader's verified operation. A complete snapshot result
   // must go through original Gateway maintenance; do not pass it to append.
   const ready=this.readExact?.([],proof)
   if(!ready||ready.full||!exactReader)return null
   try{
    const result=exactReader.append({...proof,prepare,checkAuthority:()=>checkIndexedAuthority(a.path)})
    if(result){scope.source=null;scope.verified=null;scope.health=null;scope.signature=null}
    return result
   }catch(error){clearExact();throw error}
  },
  editIndexed(ids,proof,prepare){
   if(!scope)return null
   const a=resolveEpisodicAuthority(file)
   if(a.kind!=='sqlite'){clearExact();return null}
   // Settle the same global maintenance obligation first; the edit never
   // receives a partial or unmaintained snapshot as a complete write.
   const ready=this.readExact?.([],proof)
   if(!ready||ready.full||!exactReader)return null
   try{
    const result=exactReader.edit({...proof,ids,prepare,checkAuthority:()=>checkIndexedAuthority(a.path)})
    if(result){scope.source=null;scope.verified=null;scope.health=null;scope.signature=null}
    return result
   }catch(error){clearExact();throw error}
  },
  initialize(empty){const a=resolveEpisodicAuthority(file);if(a.kind==='sqlite')withSqlite(a.path,()=>{});else legacy.initialize(empty)},
  replace(snapshot,text=JSON.stringify(snapshot,null,2)+'\n',source){
   clearExact()
   const verifiedRead=scope&&scope.source===source?scope.verified:undefined
   if(scope){scope.source=null;scope.verified=null;scope.health=null;scope.signature=null}
   const a=resolveEpisodicAuthority(file)
   // Compute the measurement only for the health route. SQLite always writes
   // the canonical portable representation; JSON writes the supplied bytes.
   // Do not introduce a new post-commit operation that could report failure.
   const measure=scope?.healthRequested===true
   const bytes=measure?Buffer.byteLength(a.kind==='sqlite'?JSON.stringify(snapshot,null,2)+'\n':text,'utf8'):0
   const result=a.kind==='sqlite'?replaceCandidateEpisodicSnapshot(a.path,snapshot,{verifiedRead,text}):legacy.replace(snapshot,text)
   if(measure&&source)observe(source,a.kind==='sqlite'?'sqlite':'json',bytes)
   return result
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
