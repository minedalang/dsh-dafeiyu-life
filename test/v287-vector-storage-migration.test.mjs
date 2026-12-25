import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {createEmbeddingMemoryIndex,__test} from '../lib/embedding-memory-index.mjs'
import {VECTOR_DB,readVectorDatabase,commitVectorDatabase,verifyVectorDatabaseRows} from '../lib/embedding-vector-store.mjs'
import {migrateDomainOffline,storageDataPath} from '../lib/storage-layout.mjs'
import {createCandidateEpisodicStore,EPISODIC_SQLITE_FILE,EPISODIC_SQLITE_LOCATOR} from '../lib/episodic-sqlite-migration.mjs'
import {verifyRelocatedLifeMemory} from '../lib/storage-life-runtime-check.mjs'
import {createSplitColdSnapshot,verifySplitColdSnapshot,restoreSplitColdSnapshot} from '../lib/cold-state-snapshot.mjs'
import {runColdMaintenance} from '../lib/cold-maintenance.mjs'
import {createLifeMemoryBackup} from '../lib/data-backup.mjs'
let DatabaseSync;try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{}
const nativeOnly={skip:DatabaseSync?false:'当前宿主未提供 node:sqlite'}
const provider={embedDocuments:async rows=>rows.map(()=>[1,0]),embedQuery:async()=>[1,0]}
const stop=()=>({ok:true})
const put=(file,value)=>writeFileSync(file,JSON.stringify(value))
const fixture=async fn=>{const tmp=mkdtempSync(join(tmpdir(),'dsh-vector-split-')),root=join(tmp,'core');mkdirSync(root);try{await fn({tmp,root})}finally{rmSync(tmp,{recursive:true,force:true})}}
const seedV1=(root,rows)=>{
 const dir=join(root,'embedding-memory-index'),vectorFile='vectors-12345678-1234-1234-1234-123456789abc.f32';mkdirSync(dir)
 const buffer=Buffer.alloc(rows.length*8);rows.forEach((r,i)=>buffer.writeFloatLE(1,i*8))
 writeFileSync(join(dir,vectorFile),buffer);put(join(dir,'manifest.json'),{schema:1,modelId:'fixture',dimension:2,vectorFile,entries:rows.map(r=>({id:r.id,hash:__test.hashText(r.text)})),updatedAt:'2026-01-01T00:00:00Z'})
 return dir
}
test('split old user migrates in active memory partition; cold backup and exact restore reopen without embedding',()=>fixture(async({tmp,root})=>{
 const rows=[{id:'memory:one',text:'合成记忆'}],old=seedV1(root,rows)
 mkdirSync(join(root,'life-memory'));put(join(root,'life-memory','episodic.json'),{version:1,episodes:[],archiveKeys:[],updatedAt:0})
 put(join(root,'character-identity.json'),{version:1,id:'11111111-1111-1111-1111-111111111111',createdAt:1})
 const oldMarker=readFileSync(join(old,'manifest.json')),target=join(tmp,'memory')
 migrateDomainOffline({root,domain:'memory',target,confirmedStopped:true})
 const index=createEmbeddingMemoryIndex({dataDir:root,dimension:2,modelId:'fixture',provider:{...provider,embedDocuments:async()=>assert.fail('no embedding for migration')}})
 assert.equal(await index.initialize(),true);assert.equal(index.status().storageSchema,2);assert.deepEqual(readFileSync(join(old,'manifest.json')),oldMarker)
 const path=storageDataPath(root,'embedding-memory-index',VECTOR_DB);assert.equal(path,join(target,'embedding-memory-index',VECTOR_DB));assert.equal(readVectorDatabase(path).rows.size,1)
 const verified=verifyRelocatedLifeMemory({root});assert.equal(verified.ready,true,JSON.stringify(verified));assert.equal(verified.checks.vectors.files,1)
 const snapshot=join(tmp,'cold');createSplitColdSnapshot({root,destination:snapshot,stoppedConfirmed:true,checkStopped:stop});const coldCheck=verifySplitColdSnapshot(snapshot);assert.equal(coldCheck.partitions,2);assert.deepEqual(coldCheck.vectorIndex,{state:'ready',schema:2,entries:1,dimension:2})
 assert.deepEqual(readFileSync(join(snapshot,'partitions','v1-memory','embedding-memory-index',VECTOR_DB)),readFileSync(path))
 const portable=createLifeMemoryBackup(root);assert.ok(Object.keys(portable.files).every(k=>!k.startsWith('embedding-memory-index/')))
 const restored=restoreSplitColdSnapshot({root,snapshot,stoppedConfirmed:true,confirm:'RESTORE_FULL_DSH_STATE',checkStopped:stop});assert.equal(restored.restored,true);assert.deepEqual(restored.vectorIndex,coldCheck.vectorIndex)
 const reopened=createEmbeddingMemoryIndex({dataDir:root,dimension:2,modelId:'fixture',provider});assert.equal(await reopened.initialize(),true);assert.deepEqual((await reopened.search('合成',rows,{readOnly:true})).items.map(x=>x.id),['memory:one'])
}))

test('a damaged known search index is clearly marked, blocks partial updates, and rebuilds only from the current authoritative corpus',nativeOnly,()=>fixture(async({root})=>{
 const memory=join(root,'life-memory');mkdirSync(memory,{recursive:true})
 const locator=join(memory,'episodic.json'),authority=join(memory,EPISODIC_SQLITE_FILE),episode={id:'e-'+'b'.repeat(18),kind:'experience',stage:'clear',text:'我真实记录的一段经历',at:1700000000000,accountTag:'a'.repeat(16),visibility:'private-session'}
 const db=new DatabaseSync(authority)
 try{createCandidateEpisodicStore(db).replace({version:1,episodes:[episode],archiveKeys:[],updatedAt:episode.at,migrated:false})}finally{db.close()}
 writeFileSync(locator,JSON.stringify(EPISODIC_SQLITE_LOCATOR)+'\n')
 const authorityBefore=readFileSync(authority),locatorBefore=readFileSync(locator),corpus=[{id:'episode:'+episode.id,text:episode.text}]
 const initial=createEmbeddingMemoryIndex({dataDir:root,dimension:2,modelId:'fixture',provider})
 assert.equal((await initial.sync(corpus)).ok,true)
 const vectorPath=join(root,'embedding-memory-index',VECTOR_DB);writeFileSync(vectorPath,Buffer.from('known schema, damaged derived index'))
 const reopened=createEmbeddingMemoryIndex({dataDir:root,dimension:2,modelId:'fixture',provider})
 assert.equal(await reopened.initialize(),false)
 assert.equal(reopened.status().ready,false);assert.equal(reopened.status().rebuildRequired,true)
 assert.equal((await reopened.upsert([{id:'memory:partial',text:'不能用局部更新冒充完整重建'}])).ok,false)
 assert.equal(reopened.status().ready,false);assert.equal(reopened.status().rebuildRequired,true)
 const rebuilt=await reopened.sync(corpus)
 assert.equal(rebuilt.ok,true);assert.equal(reopened.status().ready,true);assert.equal(reopened.status().rebuildRequired,false)
 assert.deepEqual([...readVectorDatabase(vectorPath,{modelId:'fixture',dimension:2,integrity:true}).rows.keys()],['episode:'+episode.id])
 assert.deepEqual(readFileSync(authority),authorityBefore)
 assert.deepEqual(readFileSync(locator),locatorBefore)
}))

test('relocation validates derived IDs against actual forgetting; fuzzy episode is not revoked with visual detail',()=>fixture(async({tmp,root})=>{
 const id='e-'+'a'.repeat(18),tag='a'.repeat(16)
 mkdirSync(join(root,'life-memory'));put(join(root,'life-memory','episodic.json'),{version:1,episodes:[{id,stage:'fuzzy',accountTag:tag,kind:'watch',text:'模糊印象',at:1,importance:.5}],archiveKeys:[],updatedAt:1})
 mkdirSync(join(root,'detail-protection'));put(join(root,'detail-protection','revocations-v1.json'),{version:1,ids:[id]})
 migrateDomainOffline({root,domain:'memory',target:join(tmp,'memory'),confirmedStopped:true})
 const index=createEmbeddingMemoryIndex({dataDir:root,dimension:2,modelId:'fixture',provider})
 assert.equal((await index.sync([{id:'episode:'+id,text:'模糊印象'}])).ok,true)
 assert.equal(verifyRelocatedLifeMemory({root}).checks.vectors.ok,true)
 await index.upsert([{id:'visual-detail:'+id,text:'被撤销的详情'}]);assert.equal(verifyRelocatedLifeMemory({root}).checks.vectors.ok,false)
 await index.removeVisualParents([id]);assert.equal(verifyRelocatedLifeMemory({root}).checks.vectors.ok,true)
 const file=storageDataPath(root,'life-memory','episodic.json');put(file,{version:1,episodes:[{id,stage:'forgotten',accountTag:tag,kind:'watch',at:1}],archiveKeys:[],updatedAt:1})
 assert.equal(verifyRelocatedLifeMemory({root}).checks.vectors.ok,false)
}))
test('hot rollback journal from interrupted child process does not revive a deleted row or commit a partial deletion',()=>fixture(async({root})=>{
 const index=createEmbeddingMemoryIndex({dataDir:root,dimension:2,modelId:'fixture',provider}),rows=[{id:'memory:keep',text:'保留'},{id:'memory:forgotten',text:'遗忘'}]
 await index.sync(rows);await index.remove(['memory:forgotten']);const path=join(root,'embedding-memory-index',VECTOR_DB)
 const child=spawnSync(process.execPath,['--input-type=module','-e',"import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync(process.argv[1]);db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN IMMEDIATE; DELETE FROM vectors');process.kill(process.pid,'SIGKILL')",path],{encoding:'utf8'})
 assert.equal(child.signal,'SIGKILL');assert.equal(existsSync(path+'-journal'),true)
 const reopened=createEmbeddingMemoryIndex({dataDir:root,dimension:2,modelId:'fixture',provider});assert.equal(await reopened.initialize(),true);assert.deepEqual([...readVectorDatabase(path).rows.keys()],['memory:keep'])
}))
test('host without native SQLite keeps the old valid index and 10000 cap without user migration',()=>fixture(async({root})=>{
 const rows=[{id:'memory:one',text:'合成记忆'}],old=seedV1(root,rows),before=readFileSync(join(old,'manifest.json'))
 const script=`import {createEmbeddingMemoryIndex} from ${JSON.stringify(new URL('../lib/embedding-memory-index.mjs',import.meta.url).href)};const index=createEmbeddingMemoryIndex({dataDir:process.argv[1],dimension:2,modelId:'fixture',provider:{embedDocuments:async()=>{throw Error('no embedding')},embedQuery:async()=>[1,0]}});const loaded=await index.initialize();console.log(JSON.stringify({loaded,status:index.status()}))`
 const child=spawnSync(process.execPath,['--no-experimental-sqlite','--input-type=module','-e',script,root],{encoding:'utf8'})
 assert.equal(child.status,0,child.stderr);const result=JSON.parse(child.stdout);assert.equal(result.loaded,true);assert.equal(result.status.storageSchema,1);assert.equal(result.status.capacity,10000);assert.deepEqual(readFileSync(join(old,'manifest.json')),before);assert.equal(existsSync(join(old,VECTOR_DB)),false)
}))

test('optional stopped retry uses the same migration, never embeds, requires stopped confirmation',()=>fixture(async({root})=>{
 const old=seedV1(root,[{id:'memory:one',text:'合成记忆'}]);put(join(root,'character-identity.json'),{version:1,id:'11111111-1111-1111-1111-111111111111',createdAt:1})
 const args={root,stoppedConfirmed:true,confirm:'MIGRATE_DERIVED_VECTOR_INDEX'}
 assert.throws(()=>runColdMaintenance('migrate-vector-index',{root},{checkStopped:stop}),/停机/)
 await assert.rejects(runColdMaintenance('migrate-vector-index',args,{checkStopped:()=>({ok:false})}),/退出/)
 assert.equal(JSON.parse(readFileSync(join(old,'manifest.json'),'utf8')).schema,1)
 assert.deepEqual(await runColdMaintenance('migrate-vector-index',args,{checkStopped:stop}),{ok:true,indexed:1,capacity:32000,storageSchema:2,alreadyMigrated:false})
 assert.deepEqual(await runColdMaintenance('migrate-vector-index',args,{checkStopped:stop}),{ok:true,indexed:1,storageSchema:2,alreadyMigrated:true})
}))

test('future vector protocol is never treated as missing or overwritten by standalone index operations',()=>fixture(async({root})=>{
 const index=createEmbeddingMemoryIndex({dataDir:root,dimension:2,modelId:'fixture',provider}),dir=join(root,'embedding-memory-index');mkdirSync(dir)
 const path=join(dir,'manifest.json'),marker=Buffer.from('{"schema":3,"database":"future.sqlite3"}');writeFileSync(path,marker)
 await assert.rejects(index.initialize(),{code:'VECTOR_PROTOCOL_UNSUPPORTED'});await assert.rejects(index.clear(),{code:'VECTOR_PROTOCOL_UNSUPPORTED'})
 assert.equal((await index.sync([{id:'memory:one',text:'合成记忆'}])).ok,false)
 assert.throws(()=>createEmbeddingMemoryIndex({dataDir:root,dimension:2,modelId:'fixture',provider}),{code:'VECTOR_PROTOCOL_UNSUPPORTED'})
 assert.deepEqual(readFileSync(path),marker);assert.equal(existsSync(join(dir,VECTOR_DB)),false)
}))

test('host without SQLite rejects an already migrated vector protocol without modifying it',()=>fixture(async({root})=>{
 const dir=seedV1(root,[{id:'memory:one',text:'合成记忆'}]),index=createEmbeddingMemoryIndex({dataDir:root,dimension:2,modelId:'fixture',provider});assert.equal(await index.initialize(),true)
 const before=readFileSync(join(dir,'manifest.json')),db=readFileSync(join(dir,VECTOR_DB))
 const script=`import {createEmbeddingMemoryIndex} from ${JSON.stringify(new URL('../lib/embedding-memory-index.mjs',import.meta.url).href)};try{createEmbeddingMemoryIndex({dataDir:process.argv[1],dimension:2,modelId:'fixture',provider:{embedDocuments:async()=>[],embedQuery:async()=>[]}});process.exitCode=1}catch(e){console.log(e.code)}`
 const child=spawnSync(process.execPath,['--no-experimental-sqlite','--input-type=module','-e',script,root],{encoding:'utf8'});assert.equal(child.status,0,child.stderr);assert.equal(child.stdout.trim(),'VECTOR_PROTOCOL_UNSUPPORTED')
 assert.deepEqual(readFileSync(join(dir,'manifest.json')),before);assert.deepEqual(readFileSync(join(dir,VECTOR_DB)),db)
}))


test('streamed replacement verification checks every exact vector, hash and ID (including negative zero), rejecting missing, changed and nonfinite rows',nativeOnly,()=>fixture(async({root})=>{
 const path=join(root,VECTOR_DB),row=(hash,values)=>({hash,vector:Float32Array.from(values)})
 const expected=new Map([['memory:a',row('a'.repeat(64),[-0,1.25])],['memory:b',row('b'.repeat(64),[2,-3])]])
 const options={expected,modelId:'fixture',dimension:2}
 commitVectorDatabase(path,{previous:new Map(),next:expected,modelId:options.modelId,dimension:2,updated:'2026-12-25',create:true})
 const original=readFileSync(path)
 assert.doesNotThrow(()=>verifyVectorDatabaseRows(path,options));assert.deepEqual(readFileSync(path),original)
 const replaced=new Map(expected);replaced.set('memory:a',row('a'.repeat(64),[0,1.25]))
 assert.throws(()=>verifyVectorDatabaseRows(path,{...options,expected:replaced}),/逐条核验失败/)
 replaced.set('memory:a',row('c'.repeat(64),[-0,1.25]))
 assert.throws(()=>verifyVectorDatabaseRows(path,{...options,expected:replaced}),/逐条核验失败/)
 assert.throws(()=>verifyVectorDatabaseRows(path,{...options,expected:new Map([['memory:a',expected.get('memory:a')]])}),/逐条核验失败/)
 assert.throws(()=>verifyVectorDatabaseRows(path,{...options,expected:new Map([...expected,['memory:c',row('c'.repeat(64),[1,1])]])}),/逐条核验失败/)
 assert.deepEqual(readFileSync(path),original)
 const db=new DatabaseSync(path)
 try{const bytes=Buffer.alloc(8);bytes.writeFloatLE(NaN,0);db.prepare('UPDATE vectors SET vector=? WHERE id=?').run(bytes,'memory:a')}finally{db.close()}
 const damaged=readFileSync(path);assert.throws(()=>verifyVectorDatabaseRows(path,options),/无效向量/);assert.deepEqual(readFileSync(path),damaged)
}))
