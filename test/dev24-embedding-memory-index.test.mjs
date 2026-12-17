import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm,mkdir,writeFile,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {readVectorDatabase,VECTOR_DB} from '../lib/embedding-vector-store.mjs'
import {createEmbeddingMemoryIndex,visualParentIndexRows,visualCorpusRows,__test} from '../lib/embedding-memory-index.mjs'
import {createLifeMemoryGateway,__test as gatewayTest} from '../lib/life-memory-gateway.mjs'

const persisted=async root=>{
 const marker=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'))
 assert.equal(marker.schema,2);assert.equal(marker.database,VECTOR_DB)
 const {rows,meta}=readVectorDatabase(join(root,VECTOR_DB))
 return {entries:[...rows].map(([id,item])=>({id,hash:item.hash})),updatedAt:meta.updated}
}
const dbPath=root=>join(root,VECTOR_DB)
const makeVector=text=>{
  const v=new Float32Array(1024),s=String(text)
  if(/猫|cat|小猫/.test(s))v[0]=1
  if(/歌|音乐|music|song/.test(s))v[1]=1
  if(/计划|project|plan/.test(s))v[2]=1
  if(/query|instruct/i.test(s)&&!/猫|cat|小猫|歌|音乐|music|song|计划|project|plan/.test(s))v[3]=1
  return v
}
const fakeProvider={
  async embedDocuments(texts){return texts.map(makeVector)},
  async embedQuery(text){return makeVector(text)},
}

test('本地向量索引支持持久化、语义排序和当前候选权限边界',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'dsh-embedding-index-'))
  try{
    const index=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider})
    assert.equal((await index.initialize()),false)
    const corpus=[
      {id:'memory:cat',text:'鱼鱼以前聊过小猫和猫咪的事情'},
      {id:'memory:music',text:'鱼鱼曾经听过一首歌'},
      {id:'episode:plan',text:'鱼鱼参与过一个长期计划'},
    ]
    const built=await index.rebuild(corpus)
    assert.equal(built.ok,true)
    assert.equal(index.status().indexed,3)
    const result=await index.search('这只猫咪最近怎么样',corpus,{limit:3,minScore:.1})
    assert.equal(result.ready,true)
    assert.equal(result.items[0].id,'memory:cat')
    const narrowed=await index.search('这只猫咪最近怎么样',[corpus[1]],{limit:3,minScore:.1})
    assert.deepEqual(narrowed.items.map(x=>x.id),[])
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('向量索引清单不保存记忆原文；sync 会增量更新并移除已删除 ID',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'dsh-embedding-index-'))
  try{
    const index=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider})
    await index.rebuild([{id:'memory:secret',text:'主人不想公开的私人细节'},{id:'memory:old',text:'以前的一段旧经历'}])
    const root=join(dir,'embedding-memory-index'),manifest=await persisted(root)
    const raw=JSON.stringify(manifest)
    assert.equal(raw.includes('主人不想公开的私人细节'),false)
    assert.equal(raw.includes('以前的一段旧经历'),false)
    assert.equal(manifest.entries.length,2)
    const result=await index.sync([{id:'memory:secret',text:'主人不想公开的私人细节已经更新'},{id:'memory:new',text:'新的一首音乐'}])
    assert.equal(result.ok,true)
    assert.equal(result.indexed,2)
    assert.equal(result.embedded,2)
    const after=await persisted(root)
    assert.deepEqual(after.entries.map(x=>x.id).sort(),['memory:new','memory:secret'])
    assert.equal(JSON.stringify(after).includes('主人不想公开的私人细节已经更新'),false)
    const files=await readdir(root)
    assert.equal(files.some(x=>x==='manifest.json'),true)
    const removed=await index.remove(['memory:secret'])
    assert.equal(removed.removed,1)
    const finalManifest=await persisted(root)
    assert.deepEqual(finalManifest.entries.map(x=>x.id),['memory:new'])
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('向量维度错误会使索引构建失败而不标记为 ready',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'dsh-embedding-index-'))
  try{
    const index=createEmbeddingMemoryIndex({dataDir:dir,provider:{embedDocuments:async()=>[new Float32Array(3)],embedQuery:async()=>new Float32Array(3)}})
    const result=await index.rebuild([{id:'memory:bad',text:'不合法向量'}])
    assert.equal(result.ok,false)
    assert.equal(index.status().ready,false)
  }finally{await rm(dir,{recursive:true,force:true})}
})


test('Life 记忆进入 forgotten 后通知清理对应本地向量',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'dsh-life-forget-'))
  try{
    let clock=Date.parse('2026-01-01T00:00:00.000Z'),removed=[]
    const life=createLifeMemoryGateway({dataDir:dir,now:()=>clock,onEpisodesRemoved:ids=>removed.push(...ids)})
    const key='private:owner-session:aaaaaaaaaaaaaaaaaaaa'
    const saved=life.recordEvents([{kind:'private-social',key,privacyReviewed:true,sensitivity:'low',visibility:'owner-private',subjectUid:'owner',text:'鱼鱼曾有一次需要尊重边界的私密交流'}])
    assert.equal(saved.added,1)
    clock+=200*24*60*60*1000
    const decayed=life.decay()
    assert.ok(decayed.changed>0)
    assert.equal(removed.length,1)
    assert.match(removed[0],/^e-/)
    life.close()
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('删除索引与后台重建串行化，删除后不得恢复旧向量',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'dsh-embedding-clear-race-'))
  try{
    let release,markStarted
    const started=new Promise(resolve=>{markStarted=resolve})
    const wait=new Promise(resolve=>{release=resolve})
    const provider={
      async embedDocuments(texts){markStarted();await wait;return texts.map(makeVector)},
      async embedQuery(text){return makeVector(text)},
    }
    const index=createEmbeddingMemoryIndex({dataDir:dir,provider})
    const build=index.rebuild([{id:'memory:old',text:'应该被彻底删除的旧向量'}])
    await started
    const clearing=index.clear()
    release()
    assert.equal((await build).ok,true)
    assert.equal(await clearing,true)
    assert.equal(index.status().ready,false)
    assert.equal(index.status().indexed,0)
    assert.deepEqual(await readdir(join(dir,'embedding-memory-index')),[])
    const restored=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider})
    assert.equal(await restored.initialize(),false)
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('deep derived vectors are explicitly indexed, never lazily recreated by stale query candidates',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-visual-vector-'))
 try{
  const index=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider}),deep={id:'visual-detail:e-123456789012345678',text:'画面中的小猫'}
  assert.equal((await index.rebuild([{id:'episode:old',text:'计划'}])).ok,true)
  const ordinary={id:'episode:new',text:'猫咪'}
  assert.ok((await index.search('猫咪',[ordinary,deep],{minScore:.1})).items.some(x=>x.id===ordinary.id))
  assert.equal(index.status().indexed,2)
  await index.upsert([deep]);assert.ok((await index.search('猫咪',[deep],{minScore:.1})).items.some(x=>x.id===deep.id))
  await index.remove([deep.id]);assert.equal((await index.search('猫咪',[deep],{minScore:.1})).items.length,0);assert.equal(index.status().indexed,2)
 }finally{await rm(dir,{recursive:true,force:true})}
})


test('fragment derivatives have independent stable keys, grouped search and atomic parent replacement/removal',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-fragment-vectors-'))
 try{
  const index=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider}),a='e-'+'a'.repeat(18),b='e-'+'b'.repeat(18)
  const part=(fragmentId,note)=>({fragmentId,note})
  const A={id:a,text:'室内猫咪',parts:[part('frame-01','小猫靠着门'),part('frame-02','猫咪睡觉')]},B={id:b,text:'另一只猫咪',parts:[part('frame-01','猫咪喝水')]}
  const corpus=visualCorpusRows([A,B]);assert.deepEqual(corpus.map(x=>x.id),['visual-detail:'+a,'visual-detail:'+b,'visual-fragment:'+a+':frame-01','visual-fragment:'+b+':frame-01','visual-fragment:'+a+':frame-02'])
  assert.equal((await index.sync([{id:'episode:'+a,text:'猫咪'},...corpus])).ok,true)
  assert.equal(index.status().visualFragmentsIndexed,3);assert.equal(index.status().visualFragmentsRequestedAtSync,3)
  const result=await index.search('猫咪',corpus,{groupVisualFragments:true,limit:10,minScore:.1,readOnly:true})
  assert.equal(result.items.filter(x=>x.id.startsWith('visual-fragment:'+a+':')).length,1);assert.equal(result.items.filter(x=>x.id.startsWith('visual-fragment:'+b+':')).length,1)
  const changed={...A,parts:[part('frame-03','猫咪坐在木桌上')]}
  assert.equal((await index.replaceVisualParent(a,visualParentIndexRows(changed))).ok,true)
  assert.equal(index.status().visualFragmentsIndexed,2)
  assert.deepEqual((await index.search('猫咪',visualParentIndexRows(A).filter(x=>x.id.startsWith('visual-fragment:')),{minScore:.1})).items,[],'query cannot recreate removed fragment vectors')
  assert.equal((await index.removeVisualParents([a],{includeEpisode:true})).removed,3)
  assert.equal(index.status().visualFragmentsIndexed,1)
  const loaded=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider});assert.equal(await loaded.initialize(),true);assert.equal(loaded.status().visualFragmentsIndexed,1)
  assert.equal((await loaded.search('猫咪',visualParentIndexRows(B),{minScore:.1})).items.length,2)
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('existing index capacity protects ordinary memory; unindexed visual fragments cannot crowd out stored search rows',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-fragment-capacity-'))
 try{
  const provider={embedDocuments:async texts=>texts.map(()=>[1,0]),embedQuery:async()=>[1,0]}
  const index=createEmbeddingMemoryIndex({dataDir:dir,dimension:2,provider}),a='e-'+'a'.repeat(18)
  const base=Array.from({length:__test.MAX_ENTRIES-1},(_,i)=>({id:'episode:'+i,text:'普通经历'+i})),frag={id:'visual-fragment:'+a+':frame-01',text:'猫咪'}
  assert.equal((await index.sync([...base,frag])).ok,true);assert.equal(index.status().indexed,__test.MAX_ENTRIES)
  const next={id:'episode:next',text:'新普通经历'};assert.equal((await index.upsert([next])).ok,true);assert.equal(index.status().indexed,__test.MAX_ENTRIES);assert.equal(index.status().visualFragmentsIndexed,0)
  const unindexed=Array.from({length:__test.MAX_ENTRIES+2},(_,i)=>({id:'visual-fragment:'+a+':missing-'+i,text:'不存在的向量'}))
  const result=await index.search('经历',[...unindexed,next],{minScore:.1,readOnly:true})
  assert.deepEqual(result.items.map(x=>x.id),[next.id]);assert.equal(index.status().indexed,__test.MAX_ENTRIES)
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('historical association ranks only supplied current hash-matched episode vectors without embedding again',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-related-'));try{
  let calls=0;const index=createEmbeddingMemoryIndex({dataDir:dir,provider:{embedDocuments:async texts=>{calls++;return texts.map(makeVector)},embedQuery:async()=>{throw Error('no query embedding allowed')}}});
  const row=(n,text)=>({id:'episode:e-'+String(n).padStart(18,'0'),text});const seed=row(1,'猫'),related=row(2,'小猫'),stale=row(3,'猫咪'),foreign=row(4,'猫'),music=row(5,'音乐');
  assert.equal((await index.rebuild([seed,related,stale,foreign,music])).ok,true);const before=calls;
  const result=index.rankRelatedEpisodes([seed],[seed,related,{...stale,text:'已经修改的猫咪'},music]);assert.equal(result.ready,true);assert.equal(result.indexed,3);assert.deepEqual(result.items.map(x=>x.id),[related.id]);assert.equal(calls,before);
  assert.equal(index.rankRelatedEpisodes([{...seed,text:'已变更'}],[related]).ready,false);assert.equal(calls,before);
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('fresh unindexed seed uses exactly one local read-only query without persisting new vectors',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-related-fresh-'));try{
  let docs=0,queries=0;const index=createEmbeddingMemoryIndex({dataDir:dir,provider:{embedDocuments:async texts=>{docs++;return texts.map(makeVector)},embedQuery:async text=>{queries++;return makeVector(text)}}});
  const row=(n,text)=>({id:'episode:e-'+String(n).padStart(18,'0'),text});const seed=row(1,'新遇见的猫'),related=row(2,'小猫'),music=row(3,'音乐'),stale=row(4,'猫');await index.rebuild([related,music,stale]);const before=docs;
  const result=await index.rankRelatedEpisodesWithQuery([seed],[related,music,{...stale,text:'改变后的猫'}]);assert.equal(result.ready,true);assert.equal(result.indexed,2);assert.deepEqual(result.items.map(x=>x.id),[related.id]);assert.equal(queries,1);assert.equal(docs,before);assert.equal(index.status().indexed,3);
  await index.rankRelatedEpisodesWithQuery([seed],[{...stale,text:'改变后的猫'}]);assert.equal(queries,1);
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('interrupted synchronization keeps the committed manifest and explicit retry settles the current corpus',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-embedding-interrupted-'))
 try{
  let fail=false,calls=0;const provider={...fakeProvider,async embedDocuments(texts){if(fail&&++calls===2)throw Error('fetch failed');return texts.map(makeVector)}}
  const index=createEmbeddingMemoryIndex({dataDir:dir,provider,logger:{warn(){}}}),old=[{id:'memory:old',text:'旧猫咪经历'}]
  assert.equal((await index.sync(old)).ok,true)
  const manifest=join(dir,'embedding-memory-index','manifest.json'),before=await readFile(manifest)
  const corpus=Array.from({length:30},(_,i)=>({id:'memory:new-'+i,text:'猫咪新经历 '+i}));fail=true
  const failed=await index.sync(corpus);assert.equal(failed.ok,false);assert.equal(index.status().phase,'error');assert.equal(index.status().indexed,1);assert.deepEqual(await readFile(manifest),before)
  fail=false;assert.equal((await index.sync(corpus)).ok,true);assert.equal(index.status().phase,'ready');assert.equal(index.status().indexed,30)
  const fresh=createEmbeddingMemoryIndex({dataDir:dir,provider});assert.equal(await fresh.initialize(),true);assert.equal(fresh.status().indexed,30)
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('unchanged corpus sync preserves database bytes; missing database still repairs from current corpus',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-embedding-noop-'));let clock=1700000000000,calls=0
 const provider={embedDocuments:async texts=>{calls+=texts.length;return texts.map(()=>[1,0])},embedQuery:async()=>[1,0]}
 const options={dataDir:dir,provider,dimension:2,now:()=>clock,logger:{warn(){}}},corpus=[{id:'memory:one',text:'一段合成记忆'},{id:'memory:two',text:'另外一段合成记忆'}]
 try{
  let index=createEmbeddingMemoryIndex(options);assert.equal((await index.sync(corpus)).ok,true);assert.equal(calls,2)
  const root=join(dir,'embedding-memory-index'),path=dbPath(root),before=await readFile(path),time=index.status().lastIndexedAt
  clock+=1000;assert.deepEqual(await index.sync(corpus),{ok:true,indexed:2,embedded:0,removed:0});assert.deepEqual(await readFile(path),before);assert.equal(index.status().lastIndexedAt,time);assert.equal(calls,2)
  index=createEmbeddingMemoryIndex(options);assert.equal(await index.initialize(),true);assert.equal((await index.sync(corpus)).ok,true);assert.deepEqual(await readFile(path),before)
  await rm(path);clock+=1000;assert.equal((await index.sync(corpus)).ok,true);assert.equal(calls,2);assert.equal((await persisted(root)).entries.length,2)
  clock+=1000;const updated=await index.sync(corpus.slice(0,1));assert.equal(updated.removed,1);assert.equal((await persisted(root)).entries.length,1)
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('consecutive lifecycle removals share one durable generation and preserve each removal count',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-vector-removal-batch-'))
 try{
  const p1='e-'+'1'.repeat(18),p2='e-'+'2'.repeat(18),p3='e-'+'3'.repeat(18)
  const rows=[{id:'episode:'+p1,text:'猫'},{id:'visual-detail:'+p1,text:'猫'},{id:'visual-fragment:'+p1+':scene',text:'猫'},
   {id:'episode:'+p2,text:'音乐'},{id:'visual-detail:'+p2,text:'音乐'},{id:'episode:'+p3,text:'计划'},{id:'memory:keep',text:'音乐'}]
  const index=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider}),path=join(dir,'embedding-memory-index','manifest.json')
  assert.equal((await index.sync(rows)).ok,true);const root=join(dir,'embedding-memory-index'),before=await readFile(dbPath(root)),inode=(await stat(dbPath(root))).ino
  const stage=index.removeVisualParents([p1],{includeEpisode:true}),detail=index.removeVisualParents([p1,p2]),forgotten=index.removeVisualParents([p2],{includeEpisode:true}),exact=index.remove(['episode:'+p3,'visual-detail:'+p2])
  assert.deepEqual(await stage,{ok:true,removed:3})
  const first=await persisted(join(dir,'embedding-memory-index'))
  assert.deepEqual(first.entries.map(x=>x.id),['memory:keep'],'all consecutive removals are already durable at the first receipt')
  assert.deepEqual(await detail,{ok:true,removed:1});assert.deepEqual(await forgotten,{ok:true,removed:1});assert.deepEqual(await exact,{ok:true,removed:1})
  assert.notDeepEqual(await readFile(dbPath(root)),before);assert.equal((await stat(dbPath(root))).ino,inode);assert.deepEqual(await persisted(root),first)
  const fresh=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider});assert.equal(await fresh.initialize(),true);assert.equal(fresh.status().indexed,1)
  assert.deepEqual((await fresh.search('音乐',rows,{readOnly:true})).items.map(x=>x.id),['memory:keep'])
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('removal batching never crosses a queued upsert or clear',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-vector-removal-order-'))
 try{
  const index=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider}),row={id:'memory:one',text:'猫'}
  await index.sync([row]);const a=index.remove([row.id]),b=index.upsert([row]),c=index.remove([row.id]),d=index.clear(),e=index.remove([row.id])
  assert.deepEqual(await a,{ok:true,removed:1});assert.equal((await b).updated,1);assert.deepEqual(await c,{ok:true,removed:1});assert.equal(await d,true);assert.deepEqual(await e,{ok:true,removed:0})
  assert.deepEqual(await readdir(join(dir,'embedding-memory-index')),[])
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('failed shared deletion transaction preserves previous commit and rejects every receipt until explicit retry',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-vector-removal-failure-'))
 try{
  const index=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider}),rows=[{id:'memory:one',text:'猫'},{id:'memory:two',text:'音乐'},{id:'memory:keep',text:'计划'}]
  await index.sync(rows);const root=join(dir,'embedding-memory-index'),path=dbPath(root),before=await readFile(path),files=await readdir(root)
  const blocker=new DatabaseSync(path);blocker.exec('BEGIN IMMEDIATE')
  try{
   const failed=await Promise.allSettled([index.remove(['memory:one']),index.remove(['memory:two'])]);assert.deepEqual(failed.map(r=>r.status),['rejected','rejected'])
   assert.deepEqual(await readFile(path),before);assert.equal(index.status().indexed,3)
  }finally{blocker.exec('ROLLBACK');blocker.close()}
  assert.deepEqual((await readdir(root)).sort(),files.sort())
  const fresh=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider});assert.equal(await fresh.initialize(),true);assert.equal(fresh.status().indexed,3)
  assert.deepEqual(await Promise.all([index.remove(['memory:one']),index.remove(['memory:two'])]),[{ok:true,removed:1},{ok:true,removed:1}]);assert.equal(index.status().indexed,1)
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('real Gateway maintenance batches stage and forgotten invalidations without reviving old candidates',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-vector-gateway-batch-')),DAY=86400000,T=Date.UTC(2026,0,1),accountTag='a'.repeat(16)
 let clock=T,index,gate;const jobs=[]
 try{
  const notify=(ids,includeEpisode)=>{if(index)jobs.push(index.removeVisualParents(ids,{includeEpisode}))}
  gate=createLifeMemoryGateway({dataDir:dir,now:()=>clock,getAccountTag:()=>accountTag,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}),onEpisodeStageChanged:ids=>notify(ids,true),onDetailsInvalidated:ids=>notify(ids,false),onEpisodesRemoved:ids=>notify(ids,true),logger:{warn(){}}})
  const make=(key,at)=>({kind:'comment',key,bvid:'BV1234567890',accountTag,at,text:'猫咪摄影讨论 '+key})
  const old=make('vector-older',clock);assert.equal(gate.recordEvents([old]).added,1)
  clock+=10*DAY;const recent=make('vector-recent',clock);assert.equal(gate.recordEvents([recent]).added,1)
  const olderId=gatewayTest.asEpisode(old,T).id,recentId=gatewayTest.asEpisode(recent,clock).id
  const rows=[{id:'episode:'+olderId,text:'猫咪摄影讨论'},{id:'episode:'+recentId,text:'猫咪摄影讨论'},{id:'memory:keep',text:'音乐'}]
  index=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider});assert.equal((await index.sync(rows)).ok,true)
  clock=T+110*DAY;gate.decay();assert.ok(jobs.length>=2,'actual maintenance must notify more than one removal group')
  await jobs[0];const root=join(dir,'embedding-memory-index'),first=await persisted(root)
  assert.deepEqual(first.entries.map(e=>e.id),['memory:keep']);await Promise.all(jobs)
  assert.deepEqual(await persisted(root),first)
  const fresh=createEmbeddingMemoryIndex({dataDir:dir,provider:fakeProvider});assert.equal(await fresh.initialize(),true)
  assert.deepEqual((await fresh.search('猫',rows,{readOnly:true})).items,[])
 }finally{await Promise.allSettled(jobs);gate?.close();await rm(dir,{recursive:true,force:true})}
})

// Construct the exact historical production file, without calling the new writer.
async function legacyFixture(dir,rows,modelId='migration-fixture'){
 const root=join(dir,'embedding-memory-index');await mkdir(root,{recursive:true})
 const vectorFile='vectors-12345678-1234-1234-1234-123456789abc.f32',bytes=Buffer.alloc(rows.length*8)
 rows.forEach((r,i)=>{bytes.writeFloatLE(i+.125,i*8);bytes.writeFloatLE(-i-.25,i*8+4)})
 const marker=JSON.stringify({schema:1,modelId,dimension:2,vectorFile,entries:rows.map(r=>({id:r.id,hash:__test.hashText(r.text)})),updatedAt:'2026-01-01T00:00:00.000Z'})
 await writeFile(join(root,vectorFile),bytes);await writeFile(join(root,'manifest.json'),marker)
 return {root,vectorFile,bytes,marker}
}
test('old v1 automatically migrates byte-exactly without embedding, restart and forgetting remain durable',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-vector-migrate-'))
 try{
  const rows=[{id:'memory:one',text:'私密合成经历'},{id:'memory:two',text:'另一段经历'}],old=await legacyFixture(dir,rows)
  const options={dataDir:dir,modelId:'migration-fixture',dimension:2,provider:{embedDocuments:async()=>assert.fail('migration must not embed'),embedQuery:async()=>[1,0]}}
  const index=createEmbeddingMemoryIndex(options);assert.equal(await index.initialize(),true)
  const stored=readVectorDatabase(dbPath(old.root),{integrity:true});assert.equal(stored.meta.updated,'2026-01-01T00:00:00.000Z')
  assert.deepEqual(Buffer.concat([...stored.rows.values()].map(r=>Buffer.from(r.vector.buffer))),old.bytes)
  assert.equal((await readdir(old.root)).includes(old.vectorFile),false)
  assert.equal((await index.remove(['memory:one'])).removed,1)
  // Deliberately reintroduce an obsolete legacy binary. It must not be read.
  await writeFile(join(old.root,old.vectorFile),old.bytes)
  const fresh=createEmbeddingMemoryIndex(options);assert.equal(await fresh.initialize(),true);assert.equal(fresh.status().indexed,1)
  assert.deepEqual((await persisted(old.root)).entries.map(r=>r.id),['memory:two']);assert.equal((await readdir(old.root)).includes(old.vectorFile),false)
 }finally{await rm(dir,{recursive:true,force:true})}
})
test('migration failure leaves old marker and bytes readable; next restart migrates automatically',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-vector-migrate-fail-'))
 try{
  const rows=[{id:'memory:one',text:'旧经历'}],old=await legacyFixture(dir,rows),blocked=dbPath(old.root)
  await mkdir(blocked)
  const options={dataDir:dir,modelId:'migration-fixture',dimension:2,provider:{embedDocuments:async()=>assert.fail('migration must not embed'),embedQuery:async()=>[1,0]},logger:{warn(){}}}
  let index=createEmbeddingMemoryIndex(options);assert.equal(await index.initialize(),true);assert.equal(index.status().indexed,1)
  assert.equal(await readFile(join(old.root,'manifest.json'),'utf8'),old.marker);assert.deepEqual(await readFile(join(old.root,old.vectorFile)),old.bytes)
  await rm(blocked,{recursive:true});index=createEmbeddingMemoryIndex(options);assert.equal(await index.initialize(),true);assert.equal((await persisted(old.root)).entries.length,1)
 }finally{await rm(dir,{recursive:true,force:true})}
})
test('corrupt v2 never falls back to obsolete v1 binary; live sync rebuilds only current corpus',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-vector-migrate-corrupt-'))
 try{
  const rows=[{id:'memory:old',text:'旧经历'}],old=await legacyFixture(dir,rows),options={dataDir:dir,modelId:'migration-fixture',dimension:2,provider:{embedDocuments:async texts=>texts.map(()=>[1,0]),embedQuery:async()=>[1,0]}}
  let index=createEmbeddingMemoryIndex(options);assert.equal(await index.initialize(),true)
  await writeFile(join(old.root,old.vectorFile),old.bytes);await writeFile(dbPath(old.root),'broken')
  index=createEmbeddingMemoryIndex(options);assert.equal(await index.initialize(),false);assert.equal(index.status().indexed,0)
  assert.equal((await index.sync([{id:'memory:new',text:'当前真实经历'}])).ok,true)
  assert.deepEqual((await persisted(old.root)).entries.map(r=>r.id),['memory:new'])
 }finally{await rm(dir,{recursive:true,force:true})}
})
