// Derived index only. Authority and candidate privacy remain in the Gateway.
import {createRequire} from 'node:module'
import {existsSync,lstatSync,chmodSync,readFileSync,readdirSync,openSync,readSync,closeSync} from 'node:fs'
import {join} from 'node:path'
const require=createRequire(import.meta.url)
export const VECTOR_DB='vectors-v2.sqlite3'
export const VECTOR_LIMIT=32000
export const LEGACY_VECTOR_LIMIT=10000
let DatabaseSync
try{({DatabaseSync}=require('node:sqlite'))}catch{}
export const vectorSqliteAvailable=()=>!!DatabaseSync
const safeFile=(path,{optional=false}={})=>{let s;try{s=lstatSync(path)}catch(e){if(optional&&e.code==='ENOENT')return false;throw e}if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1)throw Error('向量数据库文件不安全');return true}
// The manifest is the committed format selector, not a recoverable cache miss.
// A known format with damaged derived content is handled by the original
// corpus rebuild. An unknown format must never enter that rebuild path.
export function assertVectorStorageProtocol(root){
 const file=join(root,'manifest.json')
 const fail=()=>Object.assign(Error('向量数据协议无法识别或不受当前程序支持；请安装支持该数据协议的版本，不要清空索引。'),{code:'VECTOR_PROTOCOL_UNSUPPORTED'})
 let dir;try{dir=lstatSync(root)}catch(e){if(e.code==='ENOENT')return;throw fail()}
 if(!dir.isDirectory()||dir.isSymbolicLink())throw fail()
 let s;try{s=lstatSync(file)}catch(e){if(e.code==='ENOENT'&&readdirSync(root).length===0)return;throw fail()}
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>4*1024*1024)throw fail()
 let m;try{m=JSON.parse(readFileSync(file,'utf8'))}catch{throw fail()}
 if(m?.schema===1)return
 if(m?.schema===2&&m.database===VECTOR_DB&&vectorSqliteAvailable())return
 throw fail()
}
function open(path,{create=false,readOnly=false}={}){
 if(!DatabaseSync)throw Error('当前宿主不支持向量 SQLite')
 safeFile(path,{optional:create})
 for(const suffix of ['-journal','-wal','-shm'])safeFile(path+suffix,{optional:true})
 const db=new DatabaseSync(path,{readOnly})
 try{
  if(!readOnly){db.exec('PRAGMA busy_timeout=1000');if(db.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode!=='delete')throw Error('向量数据库日志模式不兼容');db.exec('PRAGMA synchronous=FULL; PRAGMA secure_delete=ON');try{chmodSync(path,0o600)}catch{}}
  return db
 }catch(e){db.close();throw e}
}
const schema=`CREATE TABLE meta (slot INTEGER PRIMARY KEY CHECK(slot=1), model TEXT NOT NULL, dimension INTEGER NOT NULL, updated TEXT NOT NULL);
CREATE TABLE vectors (id TEXT PRIMARY KEY, hash TEXT NOT NULL, vector BLOB NOT NULL) WITHOUT ROWID;`
function encode(vector,dimension){
 if(vector?.length!==dimension)throw Error('索引向量维度变化，拒绝保存')
 const bytes=Buffer.allocUnsafe(dimension*4)
 for(let i=0;i<dimension;i++){if(!Number.isFinite(vector[i]))throw Error('索引包含无效向量');bytes.writeFloatLE(vector[i],i*4)}
 return bytes
}
// Only the live index startup may recover a hot SQLite rollback journal.
// Relocation verification remains read-only and reports an incomplete copy.
export function recoverVectorDatabase(path){
 if(!existsSync(path+'-journal'))return
 const db=open(path)
 try{db.prepare('SELECT count(*) AS n FROM sqlite_master').get()}finally{db.close()}
}
// Shared physical/schema/row checks for materialized startup and streaming
// verification of an unpublished replacement. Neither changes authority.
function scanVectorDatabase(path,{modelId,dimension,integrity=false}={},visit){
 const db=open(path,{readOnly:true})
 try{
  if(integrity&&db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw Error('向量数据库完整性检查失败')
  const meta=db.prepare('SELECT model,dimension,updated FROM meta WHERE slot=1').get()
  if(!meta||typeof meta.model!=='string'||!Number.isSafeInteger(meta.dimension)||meta.dimension<1||meta.dimension>8192||modelId!==undefined&&modelId!==meta.model||dimension!==undefined&&dimension!==meta.dimension)throw Error('向量数据库模型或维度不兼容')
  if(db.prepare('SELECT count(*) AS n FROM vectors').get().n>VECTOR_LIMIT)throw Error('向量数据库超出容量')
  for(const row of db.prepare('SELECT id,hash,vector FROM vectors ORDER BY id').iterate()){
   if(typeof row.id!=='string'||!row.id.length||row.id.length>240||/[\x00-\x1f\x7f]/.test(row.id)||!/^[a-f0-9]{64}$/.test(row.hash)||row.vector.length!==meta.dimension*4)throw Error('向量数据库条目无效')
   visit(row,Buffer.from(row.vector.buffer,row.vector.byteOffset,row.vector.byteLength),meta)
  }
  return meta
 }finally{db.close()}
}
export function readVectorDatabase(path,options={}){
 const rows=new Map()
 const meta=scanVectorDatabase(path,options,(row,bytes,meta)=>{
  const vector=new Float32Array(meta.dimension)
  for(let i=0;i<vector.length;i++){const value=bytes.readFloatLE(i*4);if(!Number.isFinite(value))throw Error('向量数据库包含无效向量');vector[i]=value}
  rows.set(row.id,{hash:row.hash,vector})
 })
 return {rows,meta}
}
// Verify exact identity, hash and every float32 value, including negative zero,
// before publishing the replacement. Keep only the visited IDs, not another
// full vector corpus. An exception closes the SQLite iterator/connection.
export function verifyVectorDatabaseRows(path,{expected,modelId,dimension}){
 const seen=new Set(),mismatch=()=>Error('向量迁移逐条核验失败')
 scanVectorDatabase(path,{modelId,dimension,integrity:true},(row,bytes,meta)=>{
  const item=expected.get(row.id)
  if(seen.has(row.id)||!item||row.hash!==item.hash||item.vector?.length!==meta.dimension)throw mismatch()
  for(let i=0;i<meta.dimension;i++){
   const value=bytes.readFloatLE(i*4)
   if(!Number.isFinite(value))throw Error('向量数据库包含无效向量')
   if(!Object.is(value,item.vector[i]))throw mismatch()
  }
  seen.add(row.id)
 })
 if(seen.size!==expected.size)throw mismatch()
}
export function commitVectorDatabase(path,{previous,next,modelId,dimension,updated,create=false}){
 if(next.size>VECTOR_LIMIT)throw Error('向量数据库超出容量')
 const db=open(path,{create})
 try{
  db.exec('BEGIN IMMEDIATE')
  if(create)db.exec(schema)
  else{
   const m=db.prepare('SELECT model,dimension FROM meta WHERE slot=1').get()
   if(m?.model!==modelId||m.dimension!==dimension)throw Error('向量数据库模型或维度变化')
  }
  const del=db.prepare('DELETE FROM vectors WHERE id=?'),put=db.prepare('INSERT INTO vectors(id,hash,vector) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET hash=excluded.hash,vector=excluded.vector')
  for(const id of previous.keys())if(!next.has(id))del.run(id)
  for(const [id,item] of next)if(previous.get(id)!==item)put.run(id,item.hash,encode(item.vector,dimension))
  db.prepare('INSERT INTO meta(slot,model,dimension,updated) VALUES(1,?,?,?) ON CONFLICT(slot) DO UPDATE SET model=excluded.model,dimension=excluded.dimension,updated=excluded.updated').run(modelId,dimension,updated)
  db.exec('COMMIT')
 }catch(e){try{db.exec('ROLLBACK')}catch{}throw e}finally{db.close()}
}
export function vectorDatabasePath(root,manifest){
 if(manifest?.schema!==2||manifest.database!==VECTOR_DB)throw Error('向量 SQLite 清单无效')
 return join(root,VECTOR_DB)
}


/** Verify the derived vector index for a stopped cold image without rebuilding it.
 * The episodic database remains authoritative: a known, damaged vector index is
 * reported as rebuild-required, while unknown protocols and unfinished SQLite
 * transactions still block the snapshot. */
export function verifyColdVectorImage(root){
 let dir
 try{dir=lstatSync(root)}catch(error){if(error.code==='ENOENT')return {state:'missing',schema:null,entries:0};throw error}
 if(!dir.isDirectory()||dir.isSymbolicLink())throw Error('向量索引目录不安全，不能制作冷备份')
 const names=readdirSync(root)
 if(!names.length)return {state:'missing',schema:null,entries:0}
 assertVectorStorageProtocol(root)
 const manifestPath=join(root,'manifest.json')
 let manifest
 try{
  const st=lstatSync(manifestPath)
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>4*1024*1024)throw Error('向量索引清单不安全')
  manifest=JSON.parse(readFileSync(manifestPath,'utf8'))
 }catch(error){if(error.code==='ENOENT')throw Error('向量索引目录非空但缺少清单');throw error}
 const rebuild=(schema,entries=null)=>({state:'rebuild-required',schema,entries,reason:'derived-index-invalid'})
 if(manifest.schema===2){
  const path=join(root,VECTOR_DB)
  for(const suffix of ['-journal','-wal','-shm'])if(existsSync(path+suffix))throw Error('向量数据库存在未完成的写入；请先正常关闭并恢复数据库，再备份')
  let st
  try{st=lstatSync(path)}catch(error){if(error.code==='ENOENT')return rebuild(2);throw error}
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw Error('向量数据库文件不安全')
  let db
  try{
   db=open(path,{readOnly:true})
   const integrity=db.prepare('PRAGMA integrity_check').all()
   if(integrity.length!==1||integrity[0]?.integrity_check!=='ok')return rebuild(2)
   const meta=db.prepare('SELECT model,dimension,updated FROM meta WHERE slot=1').get()
   if(!meta||typeof meta.model!=='string'||!meta.model||!Number.isSafeInteger(meta.dimension)||meta.dimension<1||meta.dimension>8192||typeof meta.updated!=='string')return rebuild(2)
   const count=db.prepare('SELECT count(*) AS n FROM vectors').get()?.n
   if(!Number.isSafeInteger(count)||count<0||count>VECTOR_LIMIT)return rebuild(2)
   const seen=new Set()
   for(const row of db.prepare('SELECT id,hash,vector FROM vectors ORDER BY id').iterate()){
    if(typeof row.id!=='string'||!row.id.length||row.id.length>240||/[\x00-\x1f\x7f]/.test(row.id)||seen.has(row.id)||typeof row.hash!=='string'||!/^[a-f0-9]{64}$/.test(row.hash)||!row.vector||row.vector.length!==meta.dimension*4)return rebuild(2,count)
    seen.add(row.id)
    const bytes=Buffer.from(row.vector.buffer,row.vector.byteOffset,row.vector.byteLength)
    for(let i=0;i<meta.dimension;i++)if(!Number.isFinite(bytes.readFloatLE(i*4)))return rebuild(2,count)
   }
   return {state:'ready',schema:2,entries:count,dimension:meta.dimension}
  }catch{return rebuild(2)}finally{try{db?.close()}catch{}}
 }
 if(manifest.schema!==1)return assertVectorStorageProtocol(root),rebuild(manifest.schema??null)
 const entries=manifest.entries,dimension=manifest.dimension,vectorFile=manifest.vectorFile
 if(typeof manifest.modelId!=='string'||!manifest.modelId||!Array.isArray(entries)||entries.length>LEGACY_VECTOR_LIMIT||!Number.isSafeInteger(dimension)||dimension<1||dimension>8192||!/^vectors-[a-f0-9-]{20,50}\.f32$/.test(String(vectorFile||'')))return rebuild(1)
 const seen=new Set()
 for(const item of entries){
  if(typeof item?.id!=='string'||!item.id.length||item.id.length>240||/[\x00-\x1f\x7f]/.test(item.id)||seen.has(item.id)||!/^[a-f0-9]{64}$/.test(String(item.hash||'')))return rebuild(1,entries.length)
  seen.add(item.id)
 }
 const vectorPath=join(root,vectorFile)
 let st
 try{st=lstatSync(vectorPath)}catch(error){if(error.code==='ENOENT')return rebuild(1,entries.length);throw error}
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw Error('旧向量索引文件不安全')
 if(st.size!==entries.length*dimension*4)return rebuild(1,entries.length)
 const fd=openSync(vectorPath,'r'),buffer=Buffer.allocUnsafe(64*1024)
 let position=0,carry=Buffer.alloc(0)
 try{
  while(position<st.size){
   const read=readSync(fd,buffer,0,Math.min(buffer.length,st.size-position),position)
   if(read<=0)return rebuild(1,entries.length)
   position+=read
   const chunk=carry.length?Buffer.concat([carry,buffer.subarray(0,read)]):buffer.subarray(0,read)
   const usable=chunk.length-chunk.length%4
   for(let offset=0;offset<usable;offset+=4)if(!Number.isFinite(chunk.readFloatLE(offset)))return rebuild(1,entries.length)
   carry=usable===chunk.length?Buffer.alloc(0):Buffer.from(chunk.subarray(usable))
  }
 }finally{closeSync(fd)}
 if(carry.length)return rebuild(1,entries.length)
 return {state:'ready',schema:1,entries:entries.length,dimension}
}
