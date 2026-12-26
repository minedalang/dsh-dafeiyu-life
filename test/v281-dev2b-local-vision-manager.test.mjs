import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLocalVisionModelManager,getLocalVisionModel,LOCAL_VISION_MODELS,getLocalVisionTestImage} from '../lib/local-vision-model-manager.mjs'
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}})
const ndjson=(rows)=>new Response(rows.map(x=>JSON.stringify(x)+'\n').join(''),{status:200})
const mockDigest='sha256:'+'e'.repeat(64)

test('只接受三个固定模型 ID，所有请求只访问 127.0.0.1 Ollama',async()=>{
  const urls=[]
  const stateDir=mkdtempSync(join(tmpdir(),'vision-catalog-'))
  try{
  const manager=createLocalVisionModelManager({stateDir,fetchImpl:async(url,opts)=>{
    urls.push([url,opts?.method||'GET'])
    if(url.endsWith('/api/tags'))return json({models:[{name:'qwen3.5:4b',digest:mockDigest}]})
    if(url.endsWith('/api/pull'))return ndjson([{status:'downloading',total:100,completed:50},{status:'success'}])
    if(url.endsWith('/api/chat'))return json({message:{content:'红色'}})
    throw Error('unexpected URL')
  }})
  assert.equal(getLocalVisionModel('../malicious'),null)
  assert.equal(LOCAL_VISION_MODELS.length,3)
  assert.throws(()=>manager.start('user/evil'),'不支持')
  assert.equal((await manager.list()).models.find(m=>m.id==='qwen3.5-4b').installed,true)
  const result=await manager.start('qwen3.5-4b')
  assert.equal(result.verified,false)
  assert.equal(result.awaitingReview,true)
  assert.equal(manager.progress().phase,'idle')
  const approved=await manager.review('qwen3.5-4b',{reviewId:result.reviewId,accepted:true})
  assert.equal(approved.verified,true)
  assert.ok(urls.every(([url])=>url.startsWith('http://127.0.0.1:11434/api/')))
  assert.ok(urls.some(([url,method])=>url.endsWith('/api/chat')&&method==='POST'))
  }finally{rmSync(stateDir,{recursive:true,force:true})}
})

test('失败的模型自检不准标记为可用，保留错误供管理台排障',async()=>{
  const manager=createLocalVisionModelManager({logger:{warn:()=>{}},fetchImpl:async(url)=>{
    if(url.endsWith('/api/pull'))return ndjson([{status:'success'}])
    if(url.endsWith('/api/chat'))return json({error:'runtime unsupported'},500)
    return json({models:[{name:'qwen3.5:4b'}]})
  }})
  await assert.rejects(manager.start('qwen3.5-4b'),/HTTP 500/)
  const data=await manager.list()
  assert.equal(data.models.find(x=>x.id==='qwen3.5-4b').verified,false)
  assert.equal(data.progress.phase,'error')
})

test('删除只允许预定义模型，不删除正在下载的资源',async()=>{
  let release
  const pending=new Promise(resolve=>release=resolve)
  let calledDelete=false
  const manager=createLocalVisionModelManager({logger:{warn:()=>{}},fetchImpl:async(url)=>{
    if(url.endsWith('/api/pull')){await pending;return ndjson([{status:'success'}])}
    if(url.endsWith('/api/delete')){calledDelete=true;return json({})}
    return json({message:{content:'红色'}})
  }})
  const job=manager.start('qwen3.5-4b')
  await assert.rejects(manager.remove('qwen3.5-4b'),/进行中/)
  assert.equal(calledDelete,false)
  release()
  await job
  const result=await manager.remove('qwen3.5-4b')
  assert.equal(result.deleted,true)
  assert.equal(calledDelete,true)
})

test('没有 Ollama 服务时明确标记不可用，不回退成云端视觉',async()=>{
  const manager=createLocalVisionModelManager({fetchImpl:async()=>{throw Error('ECONNREFUSED')}})
  const s=await manager.list()
  assert.equal(s.running,false)
  assert.equal(s.models.every(x=>!x.installed),true)
  assert.match(s.error,/Ollama/)
})

test('不做颜色关键词判定；图片有最终回答时必须等待用户人工认可',async()=>{
  const manager=createLocalVisionModelManager({logger:{warn:()=>{}},fetchImpl:async url=>{
    if(url.endsWith('/api/pull'))return ndjson([{status:'success'}])
    if(url.endsWith('/api/chat'))return json({message:{content:'我无法判断这是什么图片'}})
    return json({models:[{name:'qwen3.5:4b'}]})
  }})
  const result=await manager.start('qwen3.5-4b')
  assert.equal(result.awaitingReview,true)
  const state=(await manager.list()).models.find(m=>m.id==='qwen3.5-4b')
  assert.equal(state.verified,false)
  assert.equal(state.verification.answer,'我无法判断这是什么图片')
  assert.equal(state.verification.status,'awaiting_review')
  const rejected=await manager.review('qwen3.5-4b',{reviewId:result.reviewId,accepted:false})
  assert.equal(rejected.verified,false)
  assert.equal((await manager.list()).models.find(m=>m.id==='qwen3.5-4b').verification.status,'rejected')
})

test('下载进行中时禁止另开自检，以免覆盖安装状态',async()=>{
  let release;const pending=new Promise(resolve=>release=resolve)
  const manager=createLocalVisionModelManager({fetchImpl:async url=>{
    if(url.endsWith('/api/pull')){await pending;return ndjson([{status:'success'}])}
    return json({message:{content:'红色'}})
  }})
  const job=manager.start('qwen3.5-4b')
  await assert.rejects(manager.verifyId('qwen3.5-4b'),/正在执行/)
  release();await job
})

test('生产调用与通用设置不能绕过本地模式的检查',async()=>{
  const {readFileSync}=await import('node:fs')
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  assert.match(source,/earlyVisionPlan\.attempt&&\s*\['independent_dsh','independent_local'\]\.includes/)
  assert.match(source,/earlyVisionPlan\.attempt&&resolvedVisionMode\(\)==='independent_native'/)
  assert.match(source,/body\.visionLocalModel!==cfg\.visionLocalModel/)
  assert.match(source,/await localVisionModels\.review\(id,/ )
  assert.match(source,/models\.find\(x=>x\.id===id\)\?\.verified/)
})


test('MiniCPM 1B 必须锁定 :1b 标签，旧不带标签的 latest 不视为已经安装',async()=>{
  assert.equal(getLocalVisionModel('minicpm-v4.7-1b').ollama,'openbmb/minicpm-v4.7:1b')
  const requested=[]
  const manager=createLocalVisionModelManager({fetchImpl:async(url,opts)=>{
    if(url.endsWith('/api/tags'))return json({models:[{name:'openbmb/minicpm-v4.7'}]})
    if(url.endsWith('/api/pull')){requested.push(JSON.parse(opts.body).model);return ndjson([{status:'success'}])}
    if(url.endsWith('/api/chat')){requested.push(JSON.parse(opts.body).model);return json({message:{content:'中央红色方块'}})}
    throw Error('unexpected')
  }})
  assert.equal((await manager.list()).models.find(x=>x.id==='minicpm-v4.7-1b').installed,false)
  // Model is still recognized for legacy users, but new downloads were retired.
  assert.throws(()=>manager.start('minicpm-v4.7-1b'),/历史模型仅允许继续使用或删除/)
  assert.deepEqual(requested,[])
})

test('R2 下载失败提示保留末尾原因并提示 Ollama 代理而不是要求 DSH Provider',async()=>{
  const manager=createLocalVisionModelManager({logger:{warn:()=>{}},fetchImpl:async url=>{
    if(url.endsWith('/api/pull'))return ndjson([{error:'max retries exceeded: Get "https://dd20bb.r2.cloudflarestorage.com/'+('long/'.repeat(90))+'": dial tcp: lookup host: no such host'}])
    return json({models:[]})
  }})
  await assert.rejects(manager.start('qwen3.5-4b'),/模型下载失败/)
  const p=manager.progress()
  assert.match(p.error,/HTTPS_PROXY/)
  assert.match(p.error,/no such host/)
  assert.doesNotMatch(p.error,/DSH Provider/)
})

test('管理中心展示三种模型的GPU显存建议和CPU内存备选',async()=>{
  const {readFileSync}=await import('node:fs')
  const page=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
  const python=readFileSync(new URL('../lib/preview_vision.py',import.meta.url),'utf8')
  assert.match(page,/MiniCPM-V 4\.7 1B · 不建议常规使用/)
  assert.match(page,/Qwen3\.5 4B · 画面质量优先/)
  assert.match(page,/Qwen3\.5 2B · 中档/)
  assert.match(page,/无独立显卡、显存不足/)
  assert.match(page,/CPU.*系统内存运行/)
  assert.doesNotMatch(page,/Windows 使用本地网络代理启动 Ollama 示例/)
  assert.match(page,/查看模型大小与硬件建议/)
  assert.match(python,/openbmb\/minicpm-v4\.7:1b/)
})


test('Ollama 去除 Windows 代理教程，保留下载操作与当前文件层百分比',async()=>{
  const {readFileSync}=await import('node:fs')
  const page=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
  const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
  const readme=readFileSync(new URL('../README.md',import.meta.url),'utf8')
  assert.doesNotMatch(page,/当前仅列举 Windows 环境下的方法|HTTPS_PROXY|Windows 使用本地网络代理启动 Ollama 示例/)
  assert.match(page,/id="local-vision-install"/)
  assert.match(page,/id="local-vision-delete"/)
  assert.match(page,/检查 Ollama 服务/)
  assert.match(js,/非模型总进度/)
  assert.doesNotMatch(page,/梯子/)
  assert.doesNotMatch(readme,/梯子/)
})


test('管理台测试图片和 Ollama 输入是用户上传的同一份原始 PNG，模型完整答复不截断',async()=>{
  const {readFileSync}=await import('node:fs')
  const original=readFileSync(new URL('../lib/assets/local-vision-selftest-dafeiyu.png',import.meta.url))
  assert.equal(original.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  assert.deepEqual(getLocalVisionTestImage(),original)
  let sentImage=null,body=null
  const answer='蓝色长发、鱼尾、女仆服、蓝色蝴蝶结和张开的手。'.repeat(200)
  const manager=createLocalVisionModelManager({fetchImpl:async(url,opts)=>{
    if(url.endsWith('/api/chat')){
      body=JSON.parse(opts.body)
      sentImage=body.messages[0].images[0]
      return json({message:{content:answer},done_reason:'stop'})
    }
    return json({models:[{name:'qwen3.5:4b'}]})
  }})
  const stateBefore=await manager.list()
  assert.equal(stateBefore.testImage.url,'/api/bili-duty/local-vision/selftest-image')
  assert.equal(stateBefore.testImage.dataUri,undefined)
  const result=await manager.verifyId('qwen3.5-4b')
  assert.equal(result.verified,false)
  assert.equal(result.awaitingReview,true)
  assert.deepEqual(Buffer.from(sentImage,'base64'),original)
  const state=await manager.list()
  assert.equal(state.models.find(m=>m.id==='qwen3.5-4b').verification.answer,answer)
  assert.equal(state.models.find(m=>m.id==='qwen3.5-4b').verification.status,'awaiting_review')
  assert.equal(state.models.find(m=>m.id==='qwen3.5-4b').verified,false)
  assert.equal(body.think,false)
  assert.equal(body.options.num_predict,4096,'图片自检采用独立有界输出预算，不截断最终文字')
  assert.match(body.messages[0].content,/大肥鱼/)
  assert.equal(state.models.find(m=>m.id==='qwen3.5-4b').verification.doneReason,'stop')
})

test('人工确认结果后才能通过；拒绝与过期确认不可复用',async()=>{
  const stateDir=mkdtempSync(join(tmpdir(),'vision-review-'))
  try{
  const manager=createLocalVisionModelManager({stateDir,fetchImpl:async url=>
    url.endsWith('/api/chat')?json({message:{content:'蓝色头发和白色围裙'}}):json({models:[{name:'qwen3.5:4b',digest:mockDigest}]})})
  const v1=await manager.verifyId('qwen3.5-4b')
  await assert.rejects(manager.review('minicpm-v4.7-1b',{reviewId:v1.reviewId,accepted:true}),/失效/)
  await assert.rejects(manager.review('qwen3.5-4b',{reviewId:'stale',accepted:true}),/失效/)
  await assert.rejects(manager.review('qwen3.5-4b',{reviewId:v1.reviewId,accepted:'true'}),/必须明确/)
  assert.equal((await manager.list()).models.find(m=>m.id==='qwen3.5-4b').verified,false)
  const accepted=await manager.review('qwen3.5-4b',{reviewId:v1.reviewId,accepted:true})
  assert.equal(accepted.verified,true)
  assert.equal((await manager.list()).models.find(m=>m.id==='qwen3.5-4b').verification.status,'approved')
  await assert.rejects(manager.review('qwen3.5-4b',{reviewId:v1.reviewId,accepted:true}),/失效/)
  const v2=await manager.verifyId('qwen3.5-4b')
  // 重新识图是自愿复测；摘要未改变时原有人工认可继续有效。
  assert.equal((await manager.list()).models.find(m=>m.id==='qwen3.5-4b').verified,true)
  await assert.rejects(manager.review('qwen3.5-4b',{reviewId:v1.reviewId,accepted:true}),/失效/)
  await manager.review('qwen3.5-4b',{reviewId:v2.reviewId,accepted:false})
  // 只有主人明确拒绝（而非重新测试）才撤销。
  assert.equal((await manager.list()).models.find(m=>m.id==='qwen3.5-4b').verified,false)
  }finally{rmSync(stateDir,{recursive:true,force:true})}
})

test('Ollama 报错或只有内部 thinking 时不能供用户人工验收',async()=>{
  const manager=createLocalVisionModelManager({logger:{warn:()=>{}},fetchImpl:async url=>
    url.endsWith('/api/chat')?json({message:{content:'',thinking:'internal'}}):json({models:[{name:'qwen3.5:4b'}]})})
  await assert.rejects(manager.verifyId('qwen3.5-4b'),/没有可供用户查看的最终文字/)
  const record=(await manager.list()).models.find(m=>m.id==='qwen3.5-4b').verification
  assert.equal(record.status,'failed')
  assert.equal(record.hadThinking,true)
  assert.doesNotMatch(JSON.stringify(record),/internal/)
  await assert.rejects(manager.review('qwen3.5-4b',{reviewId:record.reviewId,accepted:true}),/失效/)
})

test('Ollama 视觉投影器加载失败时保留具体原因',async()=>{
  const manager=createLocalVisionModelManager({logger:{warn:()=>{}},fetchImpl:async url=>
    url.endsWith('/api/chat')?json({error:'Failed to load CLIP model'},500):json({models:[{name:'openbmb/minicpm-v4.7:1b'}]})})
  await assert.rejects(manager.verifyId('minicpm-v4.7-1b'),/Failed to load CLIP model/)
  const record=(await manager.list()).models.find(m=>m.id==='minicpm-v4.7-1b').verification
  assert.match(record.error,/HTTP 500/)
  assert.match(record.error,/Failed to load CLIP model/)
  assert.equal(record.status,'failed')
})

test('页面展示大肥鱼原图、模型完整回复与明确的用户认可按钮',async()=>{
  const {readFileSync}=await import('node:fs')
  const page=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
  const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
  const server=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  assert.match(page,/id="vision-probe-image"/)
  assert.match(page,/id="vision-probe-answer"/)
  assert.match(page,/id="vision-probe-approve"/)
  assert.match(page,/id="vision-probe-reject"/)
  assert.match(page,/id="vision-probe-verify"/)
  assert.match(page,/id="vision-probe-image" src="\/api\/bili-duty\/local-vision\/selftest-image"/)
  assert.match(js,/visionIsLocal\(\)/)
  assert.match(js,/local-vision\/review/)
  assert.match(js,/vision-probe-answer'\)\.textContent/)
  assert.match(server,/getLocalVisionTestImage\(\)/)
  assert.match(server,/state\.models\.find\(x=>x\.id===id\)\?\.verified/)
  assert.doesNotMatch(js,/testImage\?\.dataUri/)
})


test('dev.33 Ollama 短标签与官方命名空间同时识别 2B/4B，不接受别名或冲突摘要',async()=>{
 let rows=[{name:'qwen3.5:2b',model:'registry.ollama.ai/library/qwen3.5:2b',digest:mockDigest},{model:'library/qwen3.5:4b',digest:mockDigest},{name:'custom/qwen3.5:2b',digest:mockDigest}]
 const manager=createLocalVisionModelManager({fetchImpl:async url=>{assert.ok(url.endsWith('/api/tags'));return json({models:rows})}})
 let state=await manager.list();assert.equal(state.models.find(m=>m.id==='qwen3.5-2b').installed,true);assert.equal(state.models.find(m=>m.id==='qwen3.5-4b').installed,true)
 rows.push({name:'library/qwen3.5:2b',digest:'sha256:'+'a'.repeat(64)});state=await manager.list();assert.equal(state.models.find(m=>m.id==='qwen3.5-2b').installed,false)
 rows=[{name:'qwen3.5:2b',model:'other/qwen3.5:2b',digest:mockDigest},{name:'qwen3.5:4b-q4_K_M',digest:mockDigest}];state=await manager.list();assert.equal(state.models.filter(m=>m.installed).length,0)
})

test('dev.33 下载流中断或取消无成功回执时不得进入图片验收',async()=>{
 let calls=0,release;const gate=new Promise(resolve=>release=resolve)
 const manager=createLocalVisionModelManager({logger:{warn:()=>{}},fetchImpl:async url=>{if(url.endsWith('/api/pull'))return ndjson([{status:'downloading',completed:10,total:100}]);calls++;throw Error('不应进行图片验收')}})
 await assert.rejects(manager.start('qwen3.5-2b'),/未返回成功回执/);assert.equal(manager.progress().phase,'error');assert.equal(calls,0)
 const cancelled=createLocalVisionModelManager({logger:{warn:()=>{}},fetchImpl:async url=>{if(url.endsWith('/api/pull')){await gate;return ndjson([{status:'success'}])}calls++;throw Error('不应进行图片验收')}})
 const job=cancelled.start('qwen3.5-4b');assert.equal(cancelled.cancel(),true);release();await assert.rejects(job,/已取消下载/);assert.equal(cancelled.progress().phase,'cancelled');assert.equal(calls,0)
})

import {createOllamaHealthProbe} from '../lib/ollama-service.mjs'
test('management probe coalesces, expires and invalidates without inference or automatic startup',async()=>{
 let clock=1000,calls=0,release;const probe=createOllamaHealthProbe({inspectListeners:async()=>null,now:()=>clock,list:()=>{calls++;return new Promise(r=>release=r)}})
 const a=probe.inspect('one'),b=probe.inspect('one');await Promise.resolve();assert.equal(calls,1);release({running:false});assert.equal((await a).state,'unavailable');assert.equal((await b).state,'unavailable');assert.equal((await probe.inspect('one')).state,'unavailable');assert.equal(calls,1)
 clock+=20001;const c=probe.inspect('one');await Promise.resolve();release({running:true,models:[{id:'one',installed:true,verified:true}]});assert.equal((await c).state,'ready');assert.equal(calls,2)
 probe.invalidate();const d=probe.inspect('one');await Promise.resolve();probe.invalidate();release({running:true,models:[]});assert.equal(await d,null)
 const e=probe.inspect('one');await Promise.resolve();release({running:true,models:[]});assert.equal((await e).state,'model-missing')
 const bad=createOllamaHealthProbe({inspectListeners:async()=>null,list:()=>{throw Error('secret')}});assert.equal((await bad.inspect('one')).state,'unavailable')
})

test('dual listeners override a ready Ollama model without starting or switching service',async()=>{
 const probe=createOllamaHealthProbe({list:async()=>({running:true,models:[{id:'one',installed:true,verified:true}]}),inspectListeners:async()=>({available:true,pids:[1,2]})})
 assert.equal((await probe.inspect('one')).state,'port-conflict')
})


test('model list probe distinguishes refusal from unknown failure without revoking approval',async()=>{
 let outcome='refused'
 const manager=createLocalVisionModelManager({fetchImpl:async()=>{if(outcome==='ready')return json({models:[]});if(outcome==='refused')throw new TypeError('fetch failed',{cause:{code:'ECONNREFUSED'}});throw new DOMException('timeout','TimeoutError')}})
 assert.equal((await manager.list()).serviceStatus,'connection-refused');outcome='timeout';assert.equal((await manager.list()).serviceStatus,'unconfirmed');outcome='ready';assert.equal((await manager.list()).serviceStatus,'ready')
})


test('dev122 fresh Ollama list supersedes prior cached failure and distinguishes unconfirmed',async()=>{
 let calls=0;const probe=createOllamaHealthProbe({list:async()=>{calls++;return {running:false,serviceStatus:'connection-refused'}},inspectListeners:async()=>null});
 assert.equal((await probe.inspect('one')).state,'unavailable');assert.equal(calls,1);
 assert.equal((await probe.inspect('one',{running:true,models:[{id:'one',installed:true,verified:true}]})).state,'ready');
 assert.equal((await probe.inspect('one')).state,'ready');assert.equal(calls,1);
 assert.equal((await probe.inspect('one',{running:false,serviceStatus:'unconfirmed'})).state,'unconfirmed');
 assert.equal((await probe.inspect('one')).state,'unconfirmed');
})
