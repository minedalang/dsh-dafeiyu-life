// Derived index only. Authority and candidate privacy remain in the Gateway.
import {createRequire} from 'node:module'
import {existsSync,lstatSync,chmodSync,readFileSync,readdirSync} from 'node:fs'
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
export function readVectorDatabase(path,{modelId,dimension,integrity=false}={}){
 const db=open(path,{readOnly:true})
 try{
  if(integrity&&db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw Error('向量数据库完整性检查失败')
  const meta=db.prepare('SELECT model,dimension,updated FROM meta WHERE slot=1').get()
  if(!meta||typeof meta.model!=='string'||!Number.isSafeInteger(meta.dimension)||meta.dimension<1||meta.dimension>8192||modelId!==undefined&&modelId!==meta.model||dimension!==undefined&&dimension!==meta.dimension)throw Error('向量数据库模型或维度不兼容')
  if(db.prepare('SELECT count(*) AS n FROM vectors').get().n>VECTOR_LIMIT)throw Error('向量数据库超出容量')
  const rows=new Map()
  for(const row of db.prepare('SELECT id,hash,vector FROM vectors ORDER BY id').iterate()){
   if(typeof row.id!=='string'||!row.id.length||row.id.length>240||/[\x00-\x1f\x7f]/.test(row.id)||!/^[a-f0-9]{64}$/.test(row.hash)||row.vector.length!==meta.dimension*4)throw Error('向量数据库条目无效')
   const bytes=Buffer.from(row.vector.buffer,row.vector.byteOffset,row.vector.byteLength),vector=new Float32Array(meta.dimension)
   for(let i=0;i<vector.length;i++){const value=bytes.readFloatLE(i*4);if(!Number.isFinite(value))throw Error('向量数据库包含无效向量');vector[i]=value}
   rows.set(row.id,{hash:row.hash,vector})
  }
  return {rows,meta}
 }finally{db.close()}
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
