import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createEmbeddingMemoryIndex} from '../lib/embedding-memory-index.mjs'
import {memoryNeuralProjection,neuralProjectionKey} from '../lib/memory-neural-projection.mjs'
import {systemHealthSnapshot} from '../lib/system-health-projection.mjs'

test('本地已有 Embedding 向量：实际降维投影、归一化和过期文本拒绝；不额外调用模型',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-neural49-'))
 let calls=0
 const provider={embedDocuments:async texts=>{calls++;return texts.map((_,i)=>[i+.7,(i%3)*.8,Math.sin(i+1),Math.cos(i+2)])},embedQuery:async()=>{throw Error('禁止查询模型')}}
 try{
  const idx=createEmbeddingMemoryIndex({dataDir:dir,provider,modelId:'test-dev49',dimension:4,logger:{warn(){}}})
  assert.equal((await idx.sync([{id:'memory:1',text:'观察视频'},{id:'memory:2',text:'跨日兴趣'},
   {id:'episode:3',text:'评论互动'},{id:'memory:4',text:'记录认识'}])).ok,true)
  const requested=[
   {nodeId:'ab0123456789abcd',corpusId:'memory:1',text:'观察视频'},
   {nodeId:'bc0123456789abcd',corpusId:'memory:2',text:'跨日兴趣'},
   {nodeId:'cd0123456789abcd',corpusId:'episode:3',text:'评论互动'},
   {nodeId:'de0123456789abcd',corpusId:'memory:4',text:'记录认识'}]
  const r=idx.projectPoints(requested)
  assert.equal(r.mode,'embedding-pca-3d');assert.equal(r.matched,4)
  assert.equal(Object.keys(r.coordinates).length,4)
  assert.ok(Object.values(r.coordinates).every(x=>['x','y','z'].every(k=>Number.isFinite(x[k])&&Math.abs(x[k])<=1.61)))
  assert.equal(calls,1,'显示图谱不得触发新的 embedding API 请求')
  const stale=idx.projectPoints(requested.map(x=>({...x,text:'不是原文'})))
  assert.equal(stale.mode,'structured');assert.equal(stale.matched,0)
  assert.equal(JSON.stringify(r).includes('memory:1'),false,'投影不得回传索引内部键名')
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('神经图谱保持对当前真实记忆的稳定匿名锚点',()=>{
 const m={id:'x1',text:'今天读过公开视频',gardenKind:'experience',createdAt:'2026-11-10T02:00:00Z'}
 assert.equal(memoryNeuralProjection({gardenRows:[m]}).nodes[0].id,neuralProjectionKey(m))
 assert.equal(memoryNeuralProjection({gardenRows:[m],query:'不存在'}).nodes.length,0)
})

test('监控列出三个真实轮询渠道、错误类别、不同重试时间；不泄露错误原文',()=>{
 const now=Date.parse('2026-11-10T05:00:00Z')
 const r=systemHealthSnapshot({now,scheduler:{running:true,networkBackoff:{
  dm:{category:'rate-limit',streak:4,nextAt:now+300_000},
  replies:{category:'network',streak:2,nextAt:now+120_000},
  mentions:{category:'network',streak:3,nextAt:now+420_000}
 }}})
 const x=r.issues.find(i=>i.id==='network')
 assert.deepEqual(x.channels.map(y=>y.label),['私信监听与快通道','评论回复','被 @ 提及'])
 assert.match(x.channels[0].reason,/^B站限流/)
 assert.equal(x.channels[0].canClear,false)
 assert.equal(x.channels[1].reason,'网络请求失败')
 assert.equal(x.channels[1].canClear,true)
 assert.equal(x.channels[2].canClear,true)
 assert.equal(x.retryAt,now+120_000)
 assert.equal(JSON.stringify(x).includes('cookie'),false)
})

test('私信监听与快通道显示为同一退避；合并 DM 专属限流和共享读取冷却的最晚恢复时间',()=>{
 const now=Date.parse('2026-11-15T12:00:00Z')
 const r=systemHealthSnapshot({now,scheduler:{running:true,readBudget:{blocked:true,reason:'platform-cooldown',
   retryAt:now+60_000,lastErrorAt:now,lastRateLimitKind:'dm-list'},networkBackoff:{
   dm:{category:'rate-limit',streak:2,nextAt:now+30*60_000}},checks:{
     dm:{enabled:true,lastResult:'error',lastFinishedAt:now},dmFast:{enabled:true,lastResult:'completed',lastFinishedAt:now}}}})
 const network=r.issues.find(x=>x.id==='network')
 assert.equal(network.channels.filter(x=>x.id==='dm').length,1)
 assert.equal(network.channels[0].label,'私信监听与快通道')
 assert.equal(network.channels[0].retryAt,now+30*60_000)
 assert.match(network.channels[0].detail,/私信接口触发的共享限流/)
 assert.equal(r.channels.filter(x=>x.id==='dm'||x.id==='dmFast').length,1)
 assert.equal(r.channels.find(x=>x.id==='dm').retryAt,now+30*60_000)
 assert.equal(r.issues.some(x=>x.id==='read'),false,'同一次 DM -509 不再重复列成独立的全局限流故障')
 assert.equal(network.channels[0].canClear,false)
})

test('评论触发的共享读取预算也会推迟私信的实际恢复时间，但保留全局预算告警',()=>{
 const now=Date.parse('2026-11-15T12:00:00Z')
 const r=systemHealthSnapshot({now,scheduler:{running:true,readBudget:{blocked:true,reason:'minute-budget',
   retryAt:now+90_000,lastErrorAt:now,lastRateLimitKind:'comment-replies'},networkBackoff:{
   dm:{category:'network',streak:2,nextAt:now+60_000}}}})
 const dm=r.channels.find(x=>x.id==='dm')
 assert.equal(dm.label,'私信详情与 HTTP 备用')
 assert.equal(dm.retryAt,now+90_000)
 assert.equal(dm.state,'backoff')
 assert.equal(r.issues.some(x=>x.id==='read'),true,'全局读取预算仍单独说明其影响范围')
 assert.equal(r.issues.find(x=>x.id==='network').channels[0].canClear,false)
})

test('管理页具备可全屏的交互三维记忆空间、明确颜色图例、点击详情同步；删除顶部生活播报',()=>{
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 assert.match(html,/neural-memory-fullscreen/)
 assert.match(html,/neural-memory-reset/)
 assert.doesNotMatch(html,/id="neural-layout-mode"/)
 assert.match(html,/neural-swatch\.relationship/)
 assert.match(html,/data-memory-kind="emotion"/);assert.match(html,/data-memory-kind="experience"/)
 assert.match(js,/pointermove/)
 assert.match(js,/setPointerCapture/)
 assert.match(js,/addEventListener\('wheel'/)
 assert.match(js,/renderNeuralScene/)
 assert.match(js,/neural-memory-results/)
 assert.match(js,/getBoundingClientRect\(\)/)
 assert.match(js,/requestFullscreen/)
 assert.match(js,/embedding-pca-3d/)
 assert.doesNotMatch(html,/🐟 生活播报/)
 assert.doesNotMatch(js,/refreshActivityTicker/)
 assert.match(html,/life-health-channels/)
 assert.match(html,/life-health-clear-network-backoff/)
 assert.match(js,/interaction-backoff\/clear-network/)
})

test('搜索聚焦分页保留全部命中且只展开真实可见的直接关系',async()=>{
 const {runInNewContext}=await import('node:vm');const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const project=runInNewContext(js.slice(js.indexOf('  const neuralFocusSlice='),js.indexOf('  const renderNeuralFocus='))+'\nneuralFocusSlice')
 const nodes=Array.from({length:350},(_,i)=>({id:'n'+i,matched:i<345,relevanceScore:i}));const edges=Array.from({length:10},(_,i)=>({from:'n344',to:'n'+i,type:'source'}));edges.push({from:'n344',to:'n349',type:'association'},{from:'n344',to:'missing',type:'source'},{from:'n1',to:'n2',type:'source'})
 const first=project(nodes,edges,0,'n344',e=>e.type==='source');assert.equal(first.total,345);assert.equal(first.pages,44);assert.equal(first.hits.length,8);assert.equal(first.hits[0].id,'n344');assert.equal(first.related.length,6);assert.equal(first.relatedTotal,10)
 const last=project(nodes,edges,999,'n344',()=>true);assert.equal(last.page,43);assert.equal(last.hits.length,1);assert.equal(last.hits[0].id,'n0');assert.equal(last.relatedTotal,11)
 const filtered=project(nodes.filter(n=>n.id!=='n0'),edges,0,'n344',e=>e.type==='source');assert.equal(filtered.relatedTotal,9)
 assert.equal(project(nodes,edges,-1,'missing',()=>true).relatedTotal,0);assert.equal(project([],edges,1,'n344',()=>true).total,0);assert.equal(nodes[0].id,'n0','不改变原始节点顺序')
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8');assert.match(html,/option value="focus">聚焦阅读/);assert.match(html,/option value="search">搜索命中/);assert.match(js,/if\(q\)\$\('neural-view-mode'\)\.value='search'/);assert.match(js,/\['search','graph'\]\.includes\(\$\('neural-view-mode'\)\.value\)/);assert.match(js,/if\(neuralFocusMode\(\)\)\{neuralViewport\.classList\.remove\('is-canvas'\)/)
})
