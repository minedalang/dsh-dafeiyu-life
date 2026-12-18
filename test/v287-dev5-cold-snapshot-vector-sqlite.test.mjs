import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {createColdSnapshot,verifyColdSnapshot} from '../lib/cold-state-snapshot.mjs'
import {createCandidateEpisodicStore,EPISODIC_SQLITE_FILE,EPISODIC_SQLITE_LOCATOR} from '../lib/episodic-sqlite-migration.mjs'
import {commitVectorDatabase,verifyColdVectorImage,VECTOR_DB} from '../lib/embedding-vector-store.mjs'

let DatabaseSync
try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{}
const native={skip:!DatabaseSync}
const stop=()=>({ok:true})
const hash='a'.repeat(64)
function fixture(t){
 const parent=mkdtempSync(join(tmpdir(),'dsh-cold-dual-sqlite-')),root=join(parent,'core'),memory=join(root,'life-memory'),vectors=join(root,'embedding-memory-index')
 mkdirSync(memory,{recursive:true});mkdirSync(vectors,{recursive:true})
 t.after(()=>rmSync(parent,{recursive:true,force:true}))
 const episodic=join(memory,'episodic.json'),episodicDb=join(memory,EPISODIC_SQLITE_FILE)
 const db=new DatabaseSync(episodicDb)
 try{createCandidateEpisodicStore(db).replace({version:1,episodes:[],archiveKeys:[],updatedAt:0})}finally{db.close()}
 writeFileSync(episodic,JSON.stringify(EPISODIC_SQLITE_LOCATOR)+'\n')
 const vectorDb=join(vectors,VECTOR_DB)
 commitVectorDatabase(vectorDb,{previous:new Map(),next:new Map([['memory:one',{hash,vector:Float32Array.from([1,0])}]]),modelId:'fixture-model',dimension:2,updated:'2026-12-18T00:00:00.000Z',create:true})
 writeFileSync(join(vectors,'manifest.json'),JSON.stringify({schema:2,database:VECTOR_DB})+'\n')
 return {parent,root,memory,vectors,episodic,episodicDb,vectorDb,destination:join(parent,'snapshot')}
}

test('stopped cold backup checks both SQLite databases and reports a healthy searchable index',native,t=>{
 const f=fixture(t)
 const result=createColdSnapshot({root:f.root,destination:f.destination,stoppedConfirmed:true,checkStopped:stop})
 assert.equal(result.ok,true)
 assert.deepEqual(result.vectorIndex,{state:'ready',schema:2,entries:1,dimension:2})
 const verified=verifyColdSnapshot(f.destination)
 assert.deepEqual(verified.vectorIndex,result.vectorIndex)
 assert.equal(existsSync(join(f.destination,'payload','life-memory',EPISODIC_SQLITE_FILE)),true)
 assert.equal(existsSync(join(f.destination,'payload','embedding-memory-index',VECTOR_DB)),true)
})

test('a damaged derived search index is clearly marked for rebuilding without discarding authoritative experiences',native,t=>{
 const f=fixture(t),episodesBefore=readFileSync(f.episodicDb)
 writeFileSync(f.vectorDb,Buffer.from('not a sqlite database'))
 const result=createColdSnapshot({root:f.root,destination:f.destination,stoppedConfirmed:true,checkStopped:stop})
 assert.deepEqual(result.vectorIndex,{state:'rebuild-required',schema:2,entries:null,reason:'derived-index-invalid'})
 assert.deepEqual(readFileSync(f.episodicDb),episodesBefore)
 assert.deepEqual(verifyColdSnapshot(f.destination).vectorIndex,result.vectorIndex)
})

test('an unreadable but known vector database is marked rebuild-required in the cold backup',native,t=>{
 const f=fixture(t)
 writeFileSync(f.vectorDb,Buffer.from('not a sqlite database'))
 const result=createColdSnapshot({root:f.root,destination:f.destination,stoppedConfirmed:true,checkStopped:stop})
 assert.equal(result.vectorIndex.state,'rebuild-required')
 assert.equal(result.vectorIndex.schema,2)
 assert.deepEqual(verifyColdSnapshot(f.destination).vectorIndex,result.vectorIndex)
})

test('cold backup refuses an unfinished vector SQLite transaction instead of copying an ambiguous database',native,t=>{
 const f=fixture(t)
 writeFileSync(f.vectorDb+'-wal','unfinished')
 assert.throws(()=>createColdSnapshot({root:f.root,destination:f.destination,stoppedConfirmed:true,checkStopped:stop}),/未完成的写入/)
 assert.equal(existsSync(f.destination),false)
 assert.equal(existsSync(f.episodicDb),true)
})

test('unknown vector storage protocol remains a hard stop and is never labelled rebuildable',t=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-vector-future-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const dir=join(root,'embedding-memory-index');mkdirSync(dir)
 const marker=Buffer.from('{"schema":99,"database":"future.sqlite3"}')
 writeFileSync(join(dir,'manifest.json'),marker)
 assert.throws(()=>verifyColdVectorImage(dir),{code:'VECTOR_PROTOCOL_UNSUPPORTED'})
 assert.deepEqual(readFileSync(join(dir,'manifest.json')),marker)
})

test('legacy vector snapshot validation streams values and marks malformed known data rebuildable',t=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-vector-v1-cold-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const vectorFile='vectors-12345678-1234-1234-1234-123456789abc.f32'
 writeFileSync(join(root,vectorFile),Buffer.from([0,0,128,63,0,0,0,64]))
 writeFileSync(join(root,'manifest.json'),JSON.stringify({schema:1,modelId:'fixture',dimension:2,vectorFile,entries:[{id:'memory:one',hash}],updatedAt:'2026-12-18T00:00:00Z'}))
 assert.deepEqual(verifyColdVectorImage(root),{state:'ready',schema:1,entries:1,dimension:2})
 const bytes=Buffer.alloc(8);bytes.writeFloatLE(Number.NaN,0);bytes.writeFloatLE(1,4);writeFileSync(join(root,vectorFile),bytes)
 assert.deepEqual(verifyColdVectorImage(root),{state:'rebuild-required',schema:1,entries:1,reason:'derived-index-invalid'})
})
