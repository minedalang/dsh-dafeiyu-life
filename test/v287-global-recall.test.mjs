import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'

const A='a'.repeat(16)
const facts=[
 {id:'identity',text:'大肥鱼的主人希望大肥鱼有独立虚拟生活',category:'stable_profile',importance:1},
 {id:'interest',text:'大肥鱼最近多次自主选看音乐和二次元内容',importance:.9}
]
const videos=[
 {id:'v1',kind:'watch',stage:'clear',bvid:'BV1234567890',summary:'大肥鱼插画的实际观察记录',importance:.8},
 {id:'v2',kind:'watch',stage:'fuzzy',summary:'以前见过大肥鱼自画像视频',importance:.8},
 {id:'v3',kind:'watch',stage:'clear',bvid:'BV0987654321',summary:'以前选择过角色立绘教程',importance:.8},
 {id:'private-dialogue',kind:'private-social',stage:'clear',summary:'只属于主人的私聊原文标记',importance:1}
]
const privateRows=[{id:'private-experience',kind:'experience',stage:'clear',summary:'私有的奶蛙探索经历标记'}]
const logger={warn(){},info(){}}
function make({config={},invoke=async()=>JSON.stringify({memory_ids:['episode:v1']}),vectorReady=true,withPrivate=true}={}){
 let scope=A,epoch=1,calls=0,embeddings=0,rows=[...facts],events=[...videos]
 const cfg={mainSessionId:'main',mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,mainSessionMemoryEmbeddingEnabled:true,mainSessionMemoryMaxItems:8,mainSessionMemoryMaxChars:1200,mainSessionMemorySearchDailyLimit:80,mainSessionMemoryFactsMax:2,...config}
 const r=createMemoryRetriever({getConfig:()=>cfg,getMemories:()=>rows,getSelfMemories:()=>[],getAssociationScope:()=>({accountTag:scope,epoch}),
  getEpisodeCandidates:o=>events.filter(e=>!o.ids||o.ids.includes(e.id)),getEpisodes:()=>events.filter(e=>e.kind==='watch'),
  getOwnerExperienceRecall:withPrivate?async()=>privateRows:undefined,
  getPrivateInsightCandidates:()=>[{id:'insight',text:'只能在本地检索的主人私域认识标记'}],
  semanticSearch:async(_q,candidates)=>{embeddings++;return {ready:vectorReady,items:candidates.filter(x=>/^episode:v[123]$/.test(x.id)).map((x,i)=>({id:x.id,score:.95-i*.03}))}},
  invokeModel:async(p,n,opts)=>{calls++;return invoke(p,n,opts)},bindEpisodeRecall:()=>()=>true,logger})
 return {r,cfg,get calls(){return calls},get embeddings(){return embeddings},get scope(){return {accountTag:scope,epoch}},revoke:()=>{scope='b'.repeat(16);epoch++}}
}

test('ordinary explicit selection does not allocate standing facts or interests unearned slots',async()=>{
 const h=make({withPrivate:false})
 const r=await h.r.retrieve('大肥鱼怎么画','chat',{includeSelf:true})
 assert.equal(h.calls,0);assert.equal(h.embeddings,1);assert.equal(r.usedEmbedding,true)
 assert.deepEqual(r.episodeIds,['v1','v2','v3'])
 assert.doesNotMatch(r.context,/独立虚拟生活|音乐和二次元|私聊原文/)
 assert.equal(r.context.split('\n').filter(l=>l.startsWith('- ')).length,3);assert.ok(r.context.length<=1200)
 assert.match(h.r.localContext('天气','chat'),/独立虚拟生活/,'automatic resident context retains its old purpose')
})
test('explicit optional plan chooses only allowed IDs, without sending private experiences or recognitions, and is not mandatory',async()=>{
 const h=make({invoke:async(p,_n,opts)=>{assert.equal(opts.isCurrent(),true);assert.doesNotMatch(p,/私有的奶蛙探索经历标记|主人私域认识标记|只属于主人的私聊原文标记/);return '{"memory_ids":["episode:v2"]}'}})
 const query='大肥鱼怎么画'
 const baseline=await h.r.retrieve(query,'chat',{includeSelf:true});assert.equal(h.calls,0)
 let reserved=false
 const opts={includeSelf:true,reservePlanning:()=>{if(reserved)return false;reserved=true;return true},planningCurrent:()=>true}
 const planned=await h.r.retrieve(query,'chat',opts)
 assert.equal(planned.extraPlanning,true);assert.equal(planned.usedModel,true);assert.equal(h.calls,1)
 assert.equal(planned.episodeIds[0],'v2');assert.ok(!planned.episodeIds.includes('v1'));assert.ok(!planned.episodeIds.includes('v3'))
 assert.ok(planned.context.length<=1200)
 await h.r.retrieve(query,'chat',opts);assert.equal(h.calls,1);assert.equal(h.embeddings,3,'no additional embedding search')
 assert.equal(h.r.status().usedToday,1)
 assert.ok(baseline.episodeIds.includes('v1'))
})
test('optional failure consumes the sole attempt, uses original local results, and does not retry',async()=>{
 const h=make({invoke:async()=>{throw Error('timeout')}})
 let reserved=false;const opts={includeSelf:true,planningCurrent:()=>true,reservePlanning:()=>{if(reserved)return false;reserved=true;return true}}
 const result=await h.r.retrieve('大肥鱼怎么画','chat',opts)
 assert.ok(result.episodeIds.includes('v1'));assert.equal(h.calls,1);assert.equal(result.extraPlanning,true)
 await h.r.retrieve('大肥鱼怎么画','chat',opts);assert.equal(h.calls,1);assert.equal(h.r.status().failed,1)
})
test('disabled daily limit, existing fallback and revoked scope cannot add a planning dispatch',async()=>{
 let reserve=0;const opts={includeSelf:true,planningCurrent:()=>true,reservePlanning:()=>{reserve++;return true}}
 const h=make({config:{mainSessionMemorySearchDailyLimit:0}})
 await h.r.retrieve('大肥鱼怎么画','chat',opts);assert.equal(h.calls,0);assert.equal(reserve,0)
 const fallback=make({vectorReady:false})
 const result=await fallback.r.retrieve('未知主题','chat',opts)
 assert.equal(result.usedModel,true);assert.equal(fallback.calls,1);assert.equal(result.extraPlanning,false);assert.equal(reserve,0)
 let revoked
 revoked=make({invoke:async()=>{revoked.revoke();return '{"memory_ids":["episode:v1"]}'}})
 const expired=await revoked.r.retrieve('大肥鱼怎么画','chat',opts);assert.equal(expired.context,'');assert.equal(revoked.calls,1)
})
test('mounted owner recall shares first-shallow authorization across both tools, including failed attempts',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'global-recall-host-')),listeners=new Map(),tools=[]
 const h=make({withPrivate:false,invoke:async()=>{throw Error('offline')}})
 const agent={id:'main',sessionId:'main',session:{snapshotEvents:()=>[]},ctx:{on(n,f){listeners.set(n,f);return ()=>listeners.delete(n)},systemPrompt:{section(){return ()=>{}},context(){return ()=>{}}},tools:{register(s){tools.push(s);return ()=>{}}}}}
 const session=createLongTermMemory({dataDir:dir,dshHome:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:()=>h.cfg,defineTool:s=>s,getRetriever:()=>h.r,captureRecallObservation:()=>h.scope,logger})
 t.after(()=>{session.stop();rmSync(dir,{recursive:true,force:true})});session.start()
 const memory=tools.find(t=>t.name==='dafeiyu_memory_recall'),life=tools.find(t=>t.name==='dafeiyu_life_recall')
 assert.ok(memory.parameters.semantic_plan);assert.ok(life.parameters.semantic_plan)
 const args={query:'大肥鱼怎么画',semantic_plan:true}
 const user=()=>listeners.get('agent/inbox/inserted')({message:{role:'user',content:'你还记得吗'}})
 await memory.execute(args);assert.equal(h.calls,0,'no genuine owner turn')
 user();await Promise.all([memory.execute(args),life.execute(args)]);assert.equal(h.calls,1)
 await memory.execute(args);assert.equal(h.calls,1)
 user();await memory.execute({query:args.query});await life.execute(args);assert.equal(h.calls,1,'no late extra plan after initial recall')
 user();const result=await life.execute(args);assert.equal(h.calls,2)
 const rendered=JSON.parse(life.output.render({},result)[0].text)
 assert.ok(rendered.memories.includes(videos[0].summary));assert.equal(rendered.experiences[0].summary,undefined)
})

test('broader local candidate aperture cannot change original compatibility-model admission',async()=>{
 let calls=0
 const direct={id:'exact',stage:'clear',kind:'watch',summary:'我记得画师的蓝色鲸鱼角色'}
 const weak={id:'weak',stage:'clear',kind:'watch',summary:'别的画面'}
 const config={mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,mainSessionMemoryMaxItems:1,mainSessionMemoryMaxChars:200}
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>config,getEpisodes:(_q,o)=>o.maxItems===1?[direct]:[weak],
   getEpisodeCandidates:()=>[direct,weak],invokeModel:async()=>{calls++;return '{"memory_ids":[]}'},logger})
 const result=await r.retrieve('画师的蓝色鲸鱼角色','chat',{includeSelf:true})
 assert.equal(result.usedModel,false);assert.equal(calls,0)
})
