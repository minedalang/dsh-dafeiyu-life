import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createEmbeddingMemoryIndex,ownerExperienceIndexRows,refreshOwnerExperienceVectors,rankOwnerExperienceReview,rankOwnerExperienceRecall} from '../lib/embedding-memory-index.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {preparePrivateLifeEvent} from '../lib/life-private-policy.mjs'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {memoryNeuralProjection,neuralProjectionKey,revalidateOwnerExperienceCorpus} from '../lib/memory-neural-projection.mjs'

const A='a'.repeat(16),B='b'.repeat(16),DAY=86400000
const summary='主人亲手做了一艘橙色小木船，取名星河七号，做完后很有成就感。'
const scopeRows=(gateway,scope,ids=null)=>gateway.semanticCandidates({domain:'main-session',role:'owner',kinds:['experience'],expectedAccountTag:scope,ids,limit:3200})
const cfg=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true,mainSessionMemoryHalfLifeDays:30})
const add=(gateway,tag,text,id,clock)=>{
 const event=prepareGeneralExperience({memoryKind:'experience',eventId:id,sourceText:'主人分享了真实经历',semanticSummary:text,at:clock,accountTag:tag,importance:.65})
 assert.ok(event);assert.equal(gateway.recordEvents([event]).added,1)
}

test('通用经历复用真实索引：同义查询余弦、重启、私密候选隔离、阶段更新与遗忘',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-owner-vectors-'));let clock=Date.UTC(2026,11,4),scope=A,index,work=[]
 const vector=text=>text.includes('星河七号')?[.8,.6,0]:[0,0,1]
 let calls=0;const provider={embedDocuments:async texts=>{calls++;return texts.map(vector)},embedQuery:async()=>[1,0,0]}
 const gate=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:cfg,now:()=>clock,
  onGeneralExperiencesChanged:ids=>{if(index){const captured=scope;work.push(refreshOwnerExperienceVectors(index,ids,()=>scope===captured?scopeRows(gate,scope,ids):[]))}},
  onEpisodesRemoved:ids=>{if(index)work.push(index.removeVisualParents(ids,{includeEpisode:true}))}})
 const drain=async()=>{while(work.length)await Promise.all(work.splice(0))}
 const retriever=createMemoryRetriever({getConfig:cfg,getMemories:()=>[],getEpisodeCandidates:opts=>gate.semanticCandidates(opts),getOwnerExperienceCandidates:()=>scopeRows(gate,scope)})
 try{
  add(gate,A,summary,'boat',clock);scope=B;add(gate,B,'主人今天学习了陶艺并尝试制作陶杯。','other',clock);scope=A
  index=createEmbeddingMemoryIndex({dataDir:dir,provider,dimension:3,modelId:'fixture'});await index.initialize()
  const corpus=retriever.embeddingCorpus();assert.equal(corpus.length,1);assert.match(corpus[0].text,/星河七号/)
  assert.equal((await index.sync(corpus)).ok,true);const original=corpus[0];const row=scopeRows(gate,A)[0]
  assert.equal(gate.semanticCandidates({domain:'main-session',role:'owner',limit:3200}).some(x=>x.kind==='experience'),false)
  assert.deepEqual(gate.semanticCandidates({domain:'bili-life',role:'friend',actorUid:'123',kinds:['experience']}),[])
  assert.deepEqual(scopeRows(gate,B),[])
  const q='手作完成后的满足',ranking=await index.search(q,corpus,{readOnly:true,minScore:.30})
  assert.equal(ranking.items[0].id,original.id);assert.ok(Math.abs(ranking.items[0].score-.8)<1e-6)
  const nodeId=neuralProjectionKey(row),graphCorpus=[{nodeId,corpusId:original.id,text:original.text}],graph=memoryNeuralProjection({episodes:[row],query:q,showAll:true,semanticMatchIds:[nodeId],semanticScores:{[nodeId]:ranking.items[0].score},verifiedGraph:{links:[],emotions:[]}})
  assert.deepEqual(revalidateOwnerExperienceCorpus(graphCorpus,[row],[row]),graphCorpus)
  assert.equal(graph.nodes[0].experienceChannel,'owner-session');assert.equal(graph.nodes[0].memoryKind,'experience');assert.equal('sourceIdentity' in graph.nodes[0],false);assert.equal(graph.nodes[0].matchType,'embedding');assert.equal(graph.nodes[0].similarity,.8);assert.equal(graph.edges.length,0)
  index=createEmbeddingMemoryIndex({dataDir:dir,provider,dimension:3,modelId:'fixture'});assert.equal(await index.initialize(),true)
  assert.equal((await index.search(q,corpus,{readOnly:true,minScore:.30})).items[0].id,original.id)
  assert.equal(calls,1,'重启和只读查询不重建文档向量')
  add(gate,A,'主人读完了一本科普书，了解了新的知识。','new',clock);await drain();assert.equal(index.status().indexed,2)
  clock+=35*DAY;gate.decay();await drain()
  const faded=scopeRows(gate,A).find(x=>x.id===row.id);assert.equal(faded.stage,'fuzzy');assert.equal(faded.source,undefined);assert.equal(memoryNeuralProjection({episodes:[faded]}).nodes[0].experienceChannel,undefined);assert.doesNotMatch(faded.summary,/星河七号/)
  assert.deepEqual((await index.search(q,[original],{readOnly:true,minScore:.30})).items,[],'旧清晰摘要不得继续命中')
  assert.deepEqual(revalidateOwnerExperienceCorpus(graphCorpus,[row],[faded]),[],'异步查询完成后不能复用已衰减的节点分数')
  assert.deepEqual(revalidateOwnerExperienceCorpus(graphCorpus,[row],[]),[],'已撤销的节点不得保留旧坐标')
  const {readVectorDatabase,VECTOR_DB}=await import('../lib/embedding-vector-store.mjs');const {rows:stored}=readVectorDatabase(join(dir,'embedding-memory-index',VECTOR_DB)),manifest={entries:[...stored].map(([id,item])=>({id,hash:item.hash}))}
  assert.equal(manifest.entries.length,2);assert.doesNotMatch(JSON.stringify(manifest),/星河七号|另一账号/)
  clock+=200*DAY;gate.decay();await drain();assert.equal(index.status().indexed,0)
  assert.deepEqual(ownerExperienceIndexRows(scopeRows(gate,A)),[])
 }finally{await drain();gate.close();await rm(dir,{recursive:true,force:true})}
})

test('旧向量先清除，账号变化或模型不可用时不重新写入；保留其他记忆',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-owner-vectors-guard-'))
 const index=createEmbeddingMemoryIndex({dataDir:dir,provider:{embedDocuments:async rows=>rows.map(()=>[1,0]),embedQuery:async()=>[1,0]},dimension:2,modelId:'fixture'})
 try{
  const id='e-'+'a'.repeat(18);await index.sync([{id:'episode:'+id,text:'旧摘要'},{id:'memory:other',text:'其他记忆'}])
  await refreshOwnerExperienceVectors(index,[id],()=>[])
  assert.equal(index.status().indexed,1);assert.deepEqual((await index.search('旧摘要',[{id:'episode:'+id,text:'旧摘要'}],{readOnly:true})).items,[])
  assert.equal(ownerExperienceIndexRows([{id,kind:'experience',stage:'trace',summary:'残留'}]).length,0)
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('owner review ranks live indexed candidates, retains text fallback and rejects changed scope or summary',async()=>{
 const id='e-'+'a'.repeat(18),other='e-'+'b'.repeat(18);let active=true,stage='clear',text='主人亲手制作木船',mode='normal';const row=()=>({id,kind:'experience',stage,summary:text});const a=()=>({id,memoryKind:'experience',summary:text,source:'owner-session',at:1});const b={id:other,memoryKind:'experience',summary:'主人学习陶艺',source:'owner-session',at:2};
 const result=()=>rankOwnerExperienceReview({query:'手作满足',isCurrent:()=>active,getCorpus:()=>[row()],review:ids=>ids===null?[b]:stage==='clear'?[a()]:[],index:{status:()=>({ready:true}),search:async(q,rows,options)=>{assert.equal(options.readOnly,true);assert.equal(rows[0].id,'episode:'+id);if(mode==='scope')active=false;if(mode==='fade')stage='fuzzy';if(mode==='changed')text='已变化的摘要';if(mode==='error')throw Error('offline');return {ready:true,items:[{id:'episode:'+id,score:.8}]}}}})
 assert.deepEqual((await result()).map(x=>x.id),[id,other]);mode='error';assert.deepEqual(await result(),[b]);mode='fade';assert.deepEqual(await result(),[b]);stage='clear';mode='changed';assert.deepEqual(await result(),[b]);mode='scope';assert.deepEqual(await result(),[])
})

test('explicit experience recall revalidates live stage, summary, kind and scope after semantic search',async()=>{
 const id='e-'+'a'.repeat(18),traceId='e-'+'b'.repeat(18),fallbackId='e-'+'c'.repeat(18)
 const row={id,kind:'experience',memoryKind:'learning',stage:'clear',summary:'学习笔记'}
 const trace={...row,id:traceId,stage:'trace',summary:'残留'}
 const lexical={...row,id:fallbackId,summary:'文本结果'}
 let active=true,enabled=true,mode='normal',live={...row},calls=0
 const corpus=ids=>[live,trace].filter(Boolean).filter(r=>!ids||ids.includes(r.id))
 const index={status:()=>({ready:true}),search:async(q,rows,opts)=>{calls++;assert.deepEqual(rows,[{id:'episode:'+id,text:row.summary}]);assert.equal(opts.readOnly,true);assert.equal(opts.minScore,.28);if(mode==='scope')active=false;if(mode==='disabled')enabled=false;if(mode==='fade')live={...row,stage:'fuzzy'};if(mode==='delete')live=null;if(mode==='summary')live={...row,summary:'新的摘要'};if(mode==='kind')live={...row,memoryKind:'creation'};if(mode==='offline')throw Error('offline');return {ready:true,items:[{id:'episode:'+id},{id:'episode:'+traceId}]}}}
 const recall=()=>rankOwnerExperienceRecall({index,query:'自然语义查询',limit:2,getCorpus:corpus,recall:()=>[lexical],isCurrent:()=>active,isEmbeddingEnabled:()=>enabled})
 assert.deepEqual(await recall(),[row,lexical])
 for(const next of ['fade','delete','summary','kind','offline','disabled','scope']){mode=next;live={...row};active=true;enabled=true;assert.deepEqual(await recall(),next==='scope'?[]:[lexical])}
 active=true;enabled=false;const before=calls;assert.deepEqual(await recall(),[lexical]);assert.equal(calls,before)
})


test('explicit recall keeps lexical results when embedding is disabled during final corpus revalidation',async()=>{
 const semantic={id:'e-'+'a'.repeat(18),kind:'experience',memoryKind:'learning',stage:'clear',summary:'语义结果'}
 const lexical={...semantic,id:'e-'+'b'.repeat(18),summary:'文本回退'}
 let enabled=true
 const result=await rankOwnerExperienceRecall({index:{status:()=>({ready:true}),search:async()=>({ready:true,items:[{id:'episode:'+semantic.id}]})},query:'学习',limit:2,recall:()=>[lexical],isCurrent:()=>true,isEmbeddingEnabled:()=>enabled,getCorpus:ids=>{if(ids)enabled=false;return [semantic]}})
 assert.deepEqual(result,[lexical])
})


test('主人后台经历语义候选在原向量开关关闭时回退当前词法候选，而非旧语义排名',async()=>{
 const id='e-'+'a'.repeat(18),other='e-'+'b'.repeat(18),candidate={id,kind:'experience',stage:'clear',summary:'仅语义命中'}
 const lexical={id:other,kind:'experience',stage:'clear',summary:'当前词法命中'}
 let enabled=true,calls=0,phase='search'
 const getCorpus=ids=>{if(ids&&phase==='final')enabled=false;return [candidate]}
 const index={status:()=>({ready:true}),search:async()=>{calls++;if(phase==='search')enabled=false;return {ready:true,items:[{id:'episode:'+id,score:.9}]}}}
 const run=()=>rankOwnerExperienceReview({index,query:'回顾',isCurrent:()=>true,isEmbeddingEnabled:()=>enabled,getCorpus,review:ids=>ids===null?[lexical]:[candidate]})
 assert.deepEqual(await run(),[lexical]);assert.equal(calls,1)
 enabled=true;phase='final';assert.deepEqual(await run(),[lexical]);assert.equal(calls,2)
 enabled=true;phase='normal';assert.deepEqual(await run(),[candidate,lexical]);assert.equal(calls,3)
 enabled=false;assert.deepEqual(await run(),[lexical]);assert.equal(calls,3)
})


for(const engine of ['json','sqlite'])test('真实好友私密经历、局部向量库与原衰减/撤权联合验证 '+engine,async t=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-private-vector-live-'))
 let owner=A,epoch=1,clock=Date.UTC(2026,11,4),enabled=true,mode='normal',g,index
 let documents=[],calls=0,work=[]
 const document='共同交流了折叠纸船的过程，觉得一步一步完成很有趣'
 const settings=()=>({...cfg(),mainSessionMemoryEmbeddingEnabled:enabled,mainSessionMemoryAutoBili:true})
 const open=()=>createLifeMemoryGateway({dataDir:dir,getConfig:settings,getAccountTag:()=>owner,now:()=>clock,onEpisodeStageChanged:ids=>{if(index)work.push(index.removeVisualParents(ids,{includeEpisode:true}))},onEpisodesRemoved:ids=>{if(index)work.push(index.removeVisualParents(ids,{includeEpisode:true}))}})
 const add=(uid,accountTag,id,semanticSummary)=>preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid,accountTag,eventId:id,semanticSummary,text:'今天进行了真实交流',at:clock})
 try{
  g=open()
  const events=[add('456',A,'own',document),add('789',A,'friend','对方分享了陶艺绘画的创作过程'),add('456',B,'account','一起讨论星空观察与天文知识的发现过程')]
  assert.ok(events.every(Boolean));assert.equal(g.recordEvents(events).added,3)
  if(engine==='sqlite'){g.close();assert.equal(migrateEpisodicAuthority({dataDir:dir,checkExclusive:()=>true}).ok,true);g=open()}
  const provider={embedDocuments:async rows=>{documents.push(...rows);return rows.map(()=>[1,0])},embedQuery:async()=>[1,0]}
  index=createEmbeddingMemoryIndex({dataDir:dir,provider,dimension:2,modelId:'private-fixture'})
  assert.equal((await index.sync([])).ok,true)
  const retriever=createMemoryRetriever({getConfig:settings,getMemories:()=>[],getAssociationScope:()=>({accountTag:owner,epoch}),
   getEpisodes:(query,opts)=>g.recall({...opts,query}),getEpisodeCandidates:opts=>g.semanticCandidates(opts),
   getPrivateInsights:opts=>g.privateInsights(opts),getPrivateInsightCandidates:opts=>g.privateInsightCandidates(opts),
   semanticSearch:async(query,rows,opts)=>{calls++;const ranked=await index.search(query,rows,opts)
     if(mode==='disable')enabled=false
     if(mode==='switch'){owner=B;epoch++;owner=A;epoch++}
     if(mode==='fade'){clock+=30*DAY;g.decay()}
     return ranked
   }})
  const get=(query,extra={})=>retriever.privateContextAsync({uid:'456',role:'friend',query,withReceipt:true,...extra})
  // The actual local provider only receives the already authorized candidate.
  const first=await get('手工制作');assert.match(first.text,/折叠纸船/);assert.equal(first.validateRecall(),true)
  assert.deepEqual(documents,[document]);assert.equal(index.status().indexed,1);assert.equal(calls,1)
  assert.equal((await get('手工制作',{uid:'000'})),'')
  mode='disable';assert.equal(await get('手工制作'),'');assert.equal(calls,2)
  enabled=true;mode='switch';assert.equal(await get('手工制作'),'');assert.equal(first.validateRecall(),false)
  mode='normal';const live=await get('纸船');assert.match(live.text,/折叠纸船/);assert.equal(live.validateRecall(),true)
  mode='fade';const faded=await get('手工制作');assert.equal(faded,'');assert.equal(live.validateRecall(),false)
  await Promise.all(work.splice(0));assert.equal(index.status().indexed,0)
  const remaining=g.semanticCandidates({domain:'bili-dm',role:'friend',actorUid:'456',kinds:['private-social']})
  assert.equal(remaining.length,1);assert.equal(remaining[0].stage,'fuzzy');assert.doesNotMatch(remaining[0].summary,/折叠纸船/)
 }finally{await Promise.allSettled(work);g?.close();await rm(dir,{recursive:true,force:true})}
})
