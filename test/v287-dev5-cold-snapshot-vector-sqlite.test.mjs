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

test('dual SQLite stopped restore preserves current authority and stale derived rows cannot revive forgotten or other-account experiences',native,async t=>{
 const {createSplitColdSnapshot,verifySplitColdSnapshot,restoreSplitColdSnapshot}=await import('../lib/cold-state-snapshot.mjs')
 const {createLifeMemoryGateway}=await import('../lib/life-memory-gateway.mjs')
 const {createMemoryRetriever}=await import('../lib/memory-retriever.mjs')
 const {createEmbeddingMemoryIndex}=await import('../lib/embedding-memory-index.mjs')
 const {readVectorDatabase}=await import('../lib/embedding-vector-store.mjs')
 const f=fixture(t),A='a'.repeat(16),B='b'.repeat(16)
 let scope=A,clock=Date.parse('2026-12-18T12:00:00Z')
 const config=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30})
 const logger={warn(){},info(){}}
 const provider={embedDocuments:async rows=>rows.map(()=>[1,0]),embedQuery:async()=>[1,0]}
 const open=()=>createLifeMemoryGateway({dataDir:f.root,getConfig:config,getAccountTag:()=>scope,now:()=>clock,logger})
 const retriever=life=>createMemoryRetriever({getMemories:()=>[],getConfig:config,getEpisodeCandidates:options=>life.semanticCandidates(options),now:()=>clock,logger})
 const makeIndex=()=>createEmbeddingMemoryIndex({dataDir:f.root,provider,modelId:'fixture-model',dimension:2,logger,now:()=>clock})
 const watch=(key,bvid,title)=>({kind:'watch',key,bvid,title,at:clock,accountTag:scope,experience:{metadata:true,source:'bili-life',evidenceSchema:'life-video-evidence/v1'}})
 let life=open();t.after(()=>life?.close())
 const first=makeIndex();assert.equal(await first.initialize(),true)
 assert.equal(life.recordEvents([watch('watch-old','BV1234567890','已经遗忘的夜空观察')]).added,1)
 const oldRows=retriever(life).embeddingCorpus()
 assert.equal(oldRows.length,1);assert.equal((await first.sync(oldRows)).ok,true)
 clock+=2000*86400000;life.decay()
 assert.equal(retriever(life).embeddingCorpus().length,0)
 assert.equal(life.recordEvents([watch('watch-A','BV1234567891','当前账号的木雕观察')]).added,1)
 const aRows=retriever(life).embeddingCorpus();assert.equal(aRows.length,1)
 scope=B
 assert.equal(life.recordEvents([watch('watch-B','BV1234567892','另一账号的园艺观察')]).added,1)
 const bRows=retriever(life).embeddingCorpus();assert.equal(bRows.length,1)
 // Simulate a still-valid derived file left ahead of deferred cleanup. The
 // cold snapshot proves physical structure, not current recall eligibility.
 assert.equal((await first.upsert([...aRows,...bRows])).ok,true)
 life.close();life=null
 const authorityBefore=readFileSync(f.episodicDb),vectorBefore=readFileSync(f.vectorDb)
 const args={root:f.root,stoppedConfirmed:true,checkStopped:stop}
 const captured=createSplitColdSnapshot({...args,destination:f.destination})
 assert.equal(captured.ok,true);assert.equal(captured.vectorIndex.entries,3)
 assert.deepEqual(verifySplitColdSnapshot(f.destination).vectorIndex,captured.vectorIndex)
 const restored=restoreSplitColdSnapshot({...args,snapshot:f.destination,confirm:'RESTORE_FULL_DSH_STATE'})
 assert.equal(restored.restored,true);assert.equal(restored.vectorIndex.entries,3)
 assert.deepEqual(readFileSync(f.episodicDb),authorityBefore)
 assert.deepEqual(readFileSync(f.vectorDb),vectorBefore)
 const index=makeIndex();assert.equal(await index.initialize(),true)
 scope=A;life=open()
 const actualA=retriever(life).embeddingCorpus()
 assert.deepEqual(actualA,aRows)
 assert.deepEqual((await index.search('观察',actualA,{readOnly:true})).items.map(x=>x.id),[aRows[0].id])
 scope=B
 const actualB=retriever(life).embeddingCorpus()
 assert.deepEqual(actualB,bRows)
 assert.deepEqual((await index.search('观察',actualB,{readOnly:true})).items.map(x=>x.id),[bRows[0].id])
 assert.equal(actualA.concat(actualB).some(r=>r.id===oldRows[0].id),false)
 scope=A
 assert.equal((await index.sync(retriever(life).embeddingCorpus())).ok,true)
 assert.deepEqual([...readVectorDatabase(f.vectorDb,{integrity:true}).rows.keys()],[aRows[0].id])
 life.close();life=null
 // The original restore gate still rejects a rollback to an older physical
 // image after the active derived state has changed; no automatic overwrite.
 assert.throws(()=>restoreSplitColdSnapshot({...args,snapshot:f.destination,confirm:'RESTORE_FULL_DSH_STATE'}),/不能安全回退历史状态/)
 assert.deepEqual([...readVectorDatabase(f.vectorDb,{integrity:true}).rows.keys()],[aRows[0].id])
})

for(const state of ['ready','rebuild-required','missing'])test('V2 maintenance creation returns the verified index state: '+state,native,async t=>{
 const {runColdMaintenance}=await import('../lib/cold-maintenance.mjs')
 const {migrateDomainOffline}=await import('../lib/storage-layout.mjs')
 const f=fixture(t)
 writeFileSync(join(f.root,'character-identity.json'),JSON.stringify({version:1,id:'11111111-1111-1111-1111-111111111111',createdAt:1}))
 if(state==='rebuild-required')writeFileSync(f.vectorDb,'known damaged derived database')
 if(state==='missing')rmSync(f.vectors,{recursive:true,force:true})
 if(state==='ready')migrateDomainOffline({root:f.root,domain:'memory',target:join(f.parent,'split-memory'),confirmedStopped:true})
 const created=runColdMaintenance('backup-full',{root:f.root,destination:f.destination,stoppedConfirmed:true,confirm:'CREATE_LOCAL_DSH_SNAPSHOT'},{checkStopped:stop})
 const verified=runColdMaintenance('verify-full',{snapshot:f.destination},{checkStopped:stop})
 assert.equal(created.vectorIndex.state,state)
 assert.deepEqual(created.vectorIndex,verified.vectorIndex)
 assert.equal(created.activationAllowed,false)
 if(state==='ready'){assert.equal(created.partitions,2);assert.equal(created.vectorIndex.entries,1)}
})
