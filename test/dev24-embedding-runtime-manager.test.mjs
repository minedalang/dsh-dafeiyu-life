import test from 'node:test'
import assert from 'node:assert/strict'
import {createEmbeddingRuntimeManager as createRealManager,__test} from '../lib/embedding-runtime-manager.mjs'
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {LLAMA_VISION_MODELS as FIXTURE_MODELS} from '../lib/llama-vision-catalog.mjs'
const FIXTURE_COMMIT='1234567890abcdef1234567890abcdef12345678'
// Existing transport tests use synthetic matching ModelScope metadata. They
// still exercise the real file transfer, persistence and source fallback.
function createEmbeddingRuntimeManager(options){
 const raw=options.fetchImpl
 if(!raw)return createRealManager(options)
 return createRealManager({...options,fetchImpl:(url,init)=>{
   if(url.includes('/repo/files?')){
     const model=FIXTURE_MODELS.find(m=>url.includes('/models/'+m.repo+'/'))
     const assets=model?[model.weights,model.mmproj]:[__test.MODEL]
     return Response.json({Code:200,Data:{Files:assets.map(a=>({Path:a.file,Size:a.bytes,Sha256:a.sha256,Revision:FIXTURE_COMMIT}))}})
   }
   return raw(url,init)
 }})
}

test('Qwen3 GGUF 模型资产固定到官方 revision、文件大小和 SHA-256',()=>{
  assert.equal(__test.MODEL.id,'Qwen/Qwen3-Embedding-0.6B-GGUF')
  assert.equal(__test.MODEL.revision,'370f27d7550e0def9b39c1f16d3fbaa13aa67728')
  assert.equal(__test.MODEL.file,'Qwen3-Embedding-0.6B-Q8_0.gguf')
  assert.equal(__test.MODEL.bytes,639150592)
  assert.match(__test.MODEL.sha256,/^[a-f0-9]{64}$/)
  assert.equal(__test.MODEL.dimension,1024)
  assert.match(__test.MODEL.url,/huggingface\.co\/Qwen\/Qwen3-Embedding-0\.6B-GGUF\/resolve\/370f27d/)
})

test('llama.cpp CPU Runtime 平台资产固定版本和官方构建摘要',()=>{
  assert.equal(__test.RUNTIME.version,'b12110')
  assert.equal(__test.runtimeAsset('win32','x64').file,'llama-b12110-bin-win-cpu-x64.zip')
  assert.equal(__test.runtimeAsset('win32','x64').sha256,'98901e327c252875accaf2d1bf364e10e868843b0b63468baad1aa945cdc5da2')
  assert.equal(__test.runtimeAsset('darwin','arm64').file,'llama-b12110-bin-macos-arm64.tar.gz')
  assert.equal(__test.runtimeAsset('linux','x64').file,'llama-b12110-bin-ubuntu-x64.tar.gz')
  assert.throws(()=>__test.runtimeAsset('freebsd','x64'),/暂不支持/)
})

test('Runtime 压缩包路径校验拒绝绝对路径、盘符和目录穿越',()=>{
  assert.equal(__test.validateArchiveNames('bin/llama-server\nlib/libggml.so\n'),2)
  assert.throws(()=>__test.validateArchiveNames('../outside.txt'),/不安全路径/)
  assert.throws(()=>__test.validateArchiveNames('/etc/passwd'),/不安全路径/)
  assert.throws(()=>__test.validateArchiveNames('C:\\Windows\\system.ini'),/不安全路径/)
})

test('不支持的平台可以读取状态，但不会在插件初始化时崩溃',async()=>{
  const manager=createEmbeddingRuntimeManager({dataDir:'/tmp/dsh-embedding-test',platform:'freebsd',arch:'x64',fetchImpl:async()=>{throw Error('unexpected fetch')}})
  const status=manager.status()
  assert.equal(status.supported,false)
  assert.equal(status.server.ready,false)
  await assert.rejects(manager.install(),/暂不支持/)
})


test('平台安装包内置 Runtime 优先使用，删除模型时不会删除随包 Runtime',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-bundled-runtime-')),data=join(root,'state'),packageRoot=join(root,'package')
  try{
    const bundle=join(packageRoot,'vendor','embedding-runtime','linux-x64'),runtime=join(bundle,'runtime')
    await mkdir(runtime,{recursive:true});await writeFile(join(runtime,'llama-server'),'fake-runtime')
    const asset=__test.RUNTIME.assets['linux-x64']
    await writeFile(join(bundle,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:__test.RUNTIME.version,platform:'linux-x64',sha256:asset.sha256,binary:'runtime/llama-server'}))
    const manager=createEmbeddingRuntimeManager({dataDir:data,packageRoot,platform:'linux',arch:'x64',fetchImpl:async()=>{throw Error('不应下载 Runtime')}})
    const before=await manager.inspect()
    assert.equal(before.runtime.installed,true)
    assert.equal(before.runtime.source,'bundled')
    await manager.removeAssets()
    const after=await manager.inspect()
    assert.equal(after.runtime.installed,true)
    assert.equal(after.runtime.source,'bundled')
    assert.equal(after.model.installed,false)
    assert.equal(await readFile(join(runtime,'llama-server'),'utf8'),'fake-runtime')
  }finally{await rm(root,{recursive:true,force:true})}
})

test('下载式 Runtime 清单含平台标识，重启后仍能识别本机安装',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-runtime-restart-'))
  try{
    const state=join(root,'state'),runtime=join(state,'embedding-runtime','llama-b12110-linux-x64')
    await mkdir(runtime,{recursive:true})
    await writeFile(join(runtime,'llama-server'),'test-runtime')
    const manager=createEmbeddingRuntimeManager({dataDir:state,packageRoot:join(root,'unbundled'),platform:'linux',arch:'x64'})
    const asset=__test.RUNTIME.assets['linux-x64']
    const manifest={schema:1,version:__test.RUNTIME.version,platform:'linux-x64',sha256:asset.sha256,binary:'llama-server'}
    await writeFile(join(runtime,'dsh-runtime-manifest.json'),JSON.stringify(manifest))
    const found=await manager.inspect()
    assert.equal(found.runtime.installed,true)
    assert.equal(found.runtime.source,'state')
    // Legacy/incomplete manifests must fail closed, rather than accept a runtime from an unbound platform.
    await writeFile(join(runtime,'dsh-runtime-manifest.json'),JSON.stringify({...manifest,platform:'win32-x64'}))
    const different=createEmbeddingRuntimeManager({dataDir:state,packageRoot:join(root,'unbundled'),platform:'linux',arch:'x64'})
    assert.equal((await different.inspect()).runtime.installed,false)
  }finally{await rm(root,{recursive:true,force:true})}
})

test('模型离线导入失败会清理临时文件且不安装无效模型',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-embedding-import-'))
  try{
    const manager=createEmbeddingRuntimeManager({dataDir:root,platform:'linux',arch:'x64'})
    const {Readable}=await import('node:stream')
    await assert.rejects(manager.importModel(Readable.from([Buffer.from('not-a-model')]),{contentLength:11}),/校验失败/)
    const {access}=await import('node:fs/promises')
    await assert.rejects(access(manager.paths.modelPath))
    await assert.rejects(access(manager.paths.modelPath+'.import.part'))
  }finally{await rm(root,{recursive:true,force:true})}
})

test('内置视觉只有两款 Qwen 固定配对，拒绝 MiniCPM 与任意下载输入',async()=>{
  const {LLAMA_VISION_MODELS,llamaVisionAssetUrl}=await import('../lib/llama-vision-experiment.mjs')
  const manager=createEmbeddingRuntimeManager({dataDir:'/tmp/dsh-native-vision-catalog',platform:'linux',arch:'x64',fetchImpl:async()=>{throw Error('unexpected network')}})
  const state=await manager.visionStatus()
  assert.deepEqual(state.models.map(x=>x.id),['qwen3.5-2b','qwen3.5-4b'])
  assert.equal(state.productionEnabled,true)
  assert.throws(()=>manager.runVision('install','minicpm-v4.7-1b'),/仅支持 Qwen/)
  assert.throws(()=>manager.runVision('install','https://example.invalid/model.gguf'),/仅支持 Qwen/)
  for(const model of LLAMA_VISION_MODELS)for(const asset of [model.weights,model.mmproj]){
    assert.equal(asset.sha256.length,64)
    assert.ok(asset.bytes>0)
    assert.equal(new URL(llamaVisionAssetUrl(model,asset)).hostname,'huggingface.co')
    assert.ok(llamaVisionAssetUrl(model,asset).includes('/resolve/'+model.revision+'/'))
  }
})

test('视觉下载复用已有 Runtime，损坏文件不安装，Embedding 状态与文件保持',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-native-vision-download-'))
  try{
    const dataDir=join(root,'state'),packageRoot=join(root,'package'),bundle=join(packageRoot,'vendor','embedding-runtime','linux-x64')
    await mkdir(bundle,{recursive:true});await writeFile(join(bundle,'llama-server'),'fake-runtime')
    await writeFile(join(bundle,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:__test.RUNTIME.version,platform:'linux-x64',sha256:__test.RUNTIME.assets['linux-x64'].sha256,binary:'llama-server'}))
    const requests=[]
    const manager=createEmbeddingRuntimeManager({dataDir,packageRoot,platform:'linux',arch:'x64',logger:{warn(){}},fetchImpl:async(url,opts)=>{requests.push(url);return new Response(requests.length===1?'corrupt':'different')}})
    await assert.rejects(manager.runVision('install','qwen3.5-2b'),/未支持断点续传/)
    const state=await manager.visionStatus()
    assert.equal(state.progress.phase,'error');assert.equal(state.models[0].filesPresent,false);assert.equal(state.models[0].retainedBytes,7);assert.equal(state.models[0].result,null)
    assert.ok(requests.length>0&&requests.every(url=>url.includes('Qwen3.5-2B-GGUF')))
    assert.equal(manager.status().progress.phase,'missing')
    assert.equal((await manager.inspect()).model.installed,false)
    assert.equal(await readFile(join(bundle,'llama-server'),'utf8'),'fake-runtime')
    await assert.rejects(manager.runVision('verify','qwen3.5-2b'),/尚未安装/)
  }finally{await rm(root,{recursive:true,force:true})}
})

test('Embedding 与视觉共享运行时下载；取消单方不影响另一方，维护仍排他',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-native-vision-cancel-'))
  try{
    let notify,signal,calls=0;const started=new Promise(r=>notify=r)
    const manager=createEmbeddingRuntimeManager({dataDir:root,packageRoot:join(root,'empty'),platform:'linux',arch:'x64',logger:{warn(){}},fetchImpl:async(url,opts)=>{calls++;signal=opts.signal;notify();return new Promise((_,reject)=>{if(signal.aborted)reject(signal.reason);else signal.addEventListener('abort',()=>reject(signal.reason),{once:true})})}})
    const vision=manager.runVision('install','qwen3.5-4b');vision.catch(()=>{});await started
    const embedding=manager.install();embedding.catch(()=>{});
    // Observe both subscribers receiving the same runtime progress.
    for(let i=0;i<100&&manager.status().progress.phase!=='downloading';i++)await new Promise(r=>setTimeout(r,10))
    assert.equal(manager.status().progress.phase,'downloading')
    assert.equal(calls,1);assert.equal((await manager.visionStatus()).visionBusy,true)
    assert.throws(()=>manager.runVision('verify','qwen3.5-2b'),/正在安装或测试/)
    assert.throws(()=>manager.beginEmbeddingMaintenance(),/正在维护/)
    await assert.rejects(manager.removeAssets(),/暂不能删除/)
    assert.equal(manager.cancelVision(),true);await assert.rejects(vision)
    assert.equal(signal.aborted,false);assert.equal((await manager.visionStatus()).progress.phase,'cancelled')
    assert.equal(manager.cancelInstall(),true);await assert.rejects(embedding)
    assert.equal(signal.aborted,true);assert.equal(calls,1);assert.equal(manager.status().progress.phase,'cancelled')
  }finally{await rm(root,{recursive:true,force:true})}
})

test('共享运行时已安装时两种权重实际并行，单项取消不影响另一下载',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-model-parallel-'))
  try{
    const packageRoot=join(root,'package'),bundle=join(packageRoot,'vendor','embedding-runtime','linux-x64')
    await mkdir(bundle,{recursive:true});await writeFile(join(bundle,'llama-server'),'fake-runtime')
    await writeFile(join(bundle,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:__test.RUNTIME.version,platform:'linux-x64',sha256:__test.RUNTIME.assets['linux-x64'].sha256,binary:'llama-server'}))
    const signals=new Map()
    const manager=createEmbeddingRuntimeManager({dataDir:join(root,'state'),packageRoot,platform:'linux',arch:'x64',logger:{warn(){}},fetchImpl:async(url,{signal})=>{signals.set(url.includes('Embedding')?'embedding':'vision',signal);return new Promise((_,reject)=>{if(signal.aborted)reject(signal.reason);else signal.addEventListener('abort',()=>reject(signal.reason),{once:true})})}})
    const embedding=manager.install();embedding.catch(()=>{});const vision=manager.runVision('install','qwen3.5-2b');vision.catch(()=>{});
    try{for(let i=0;i<150&&signals.size!==2;i++)await new Promise(r=>setTimeout(r,10));assert.equal(signals.size,2);manager.cancelInstall();await assert.rejects(embedding);assert.equal(signals.get('vision').aborted,false);assert.equal((await manager.visionStatus()).visionBusy,true)}finally{manager.cancelInstall();manager.cancelVision();await Promise.allSettled([embedding,vision])}
    assert.equal(manager.status().progress.phase,'cancelled');assert.equal((await manager.visionStatus()).progress.phase,'cancelled')
  }finally{await rm(root,{recursive:true,force:true})}
})

test('内置视觉原图走真实环回 HTTP，严格区分可见回答与思考/截断，并回收自己的进程',async()=>{
  const {runLlamaVisionImageTest,LLAMA_VISION_MODELS}=await import('../lib/llama-vision-experiment.mjs')
  const {getLocalVisionTestImage,LOCAL_VISION_TEST_PROMPT}=await import('../lib/local-vision-model-manager.mjs')
  const {createServer}=await import('node:http');const {EventEmitter}=await import('node:events')
  let reply,expectedKey,requestBody,closed=0,authHeaders=[]
  const server=createServer(async(req,res)=>{
    authHeaders.push(req.headers.authorization)
    res.setHeader('Content-Type','application/json')
    if(req.url==='/health'){res.end(JSON.stringify({status:'ok'}));return}
    const chunks=[];for await(const chunk of req)chunks.push(chunk)
    requestBody=JSON.parse(Buffer.concat(chunks));res.end(JSON.stringify({choices:[reply]}))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  try{
    const invoke=()=>runLlamaVisionImageTest({binary:'/fake/llama-server',weights:'/fake/a.gguf',mmproj:'/fake/p.gguf',model:LLAMA_VISION_MODELS[0],port:server.address().port,signal:new AbortController().signal,fetchImpl:fetch,spawnImpl:(file,args,opts)=>{
      assert.equal(opts.shell,false);assert.equal(args[args.indexOf('--host')+1],'127.0.0.1');assert.equal(args[args.indexOf('--n-gpu-layers')+1],'0')
      expectedKey='Bearer '+args[args.indexOf('--api-key')+1]
      const child=new EventEmitter();child.kill=()=>{closed++;child.emit('exit',0);child.emit('close',0);return true};return child
    }})
    reply={finish_reason:'stop',message:{content:'模拟原图描述',reasoning_content:'不应成为回答'}}
    assert.deepEqual(await invoke(),{answer:'模拟原图描述',finishReason:'stop'})
    assert.equal(authHeaders.at(-1),expectedKey)
    assert.equal(requestBody.messages[0].content[0].text,LOCAL_VISION_TEST_PROMPT)
    assert.deepEqual(Buffer.from(requestBody.messages[0].content[1].image_url.url.split(',')[1],'base64'),getLocalVisionTestImage())
    assert.equal(requestBody.chat_template_kwargs.enable_thinking,false)
    reply={finish_reason:'length',message:{content:'截断'}};await assert.rejects(invoke(),/未取得完整/)
    reply={finish_reason:'stop',message:{reasoning_content:'只有思考'}};await assert.rejects(invoke(),/未取得完整/)
    assert.equal(closed,3)
  }finally{await new Promise(resolve=>server.close(resolve))}
})

test('共享 Runtime 管理预约期间试验不可启动，解除后恢复',async()=>{
  const manager=createEmbeddingRuntimeManager({dataDir:'/tmp/dsh-native-vision-reservation',platform:'linux',arch:'x64'})
  const release=manager.beginEmbeddingMaintenance()
  assert.equal((await manager.visionStatus()).busy,true)
  assert.throws(()=>manager.runVision('install','qwen3.5-2b'),/共享运行时/)
  assert.throws(()=>manager.beginEmbeddingMaintenance(),/共享运行时/)
  release()
  assert.equal((await manager.visionStatus()).busy,false)
})

test('V2 native vision download uses external model directory and missing marker prevents new writes',async()=>{
  const {largeDataStatus,migrateLargeDataOffline}=await import('../lib/storage-large-data-v2.mjs')
  const root=await mkdtemp(join(tmpdir(),'dsh-native-vision-v2-'))
  try{
    const dataDir=join(root,'state'),target=join(root,'external'),packageRoot=join(root,'package'),bundle=join(packageRoot,'vendor','embedding-runtime','linux-x64')
    await mkdir(dataDir,{recursive:true});await mkdir(bundle,{recursive:true});await writeFile(join(bundle,'llama-server'),'fake-runtime')
    await writeFile(join(bundle,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:__test.RUNTIME.version,platform:'linux-x64',sha256:__test.RUNTIME.assets['linux-x64'].sha256,binary:'llama-server'}))
    migrateLargeDataOffline({root:dataDir,target,confirmedStopped:true,python:'fixture',runtimeProbe:()=>true})
    const storage=largeDataStatus(dataDir);let calls=0
    const manager=createEmbeddingRuntimeManager({dataDir,modelDir:storage.embeddingModelDir,visionModelDir:storage.visionModelDir,assertModelStorage:()=>largeDataStatus(dataDir),packageRoot,platform:'linux',arch:'x64',fetchImpl:async()=>{calls++;return new Response('corrupt')}})
    await assert.rejects(manager.runVision('install','qwen3.5-2b'),/未支持断点续传/)
    assert.equal(await readFile(join(storage.visionModelDir,'qwen3.5-2b','Qwen3.5-2B-Q4_K_M.gguf.aaf42c8b.part'),'utf8'),'corrupt')
    const {access}=await import('node:fs/promises');await assert.rejects(access(join(dataDir,'embedding-runtime','vision-models')))
    await rm(join(target,'.dafeiyu-large-data-v2.json'))
    const previous=calls;await assert.rejects(manager.visionStatus(),/标记/);await assert.rejects(manager.inspect(),/标记/)
    await assert.rejects(manager.runVision('install','qwen3.5-4b'),/标记/);assert.equal(calls,previous)
    await assert.rejects(access(join(storage.visionModelDir,'qwen3.5-4b')))
  }finally{await rm(root,{recursive:true,force:true})}
})


test('native vision lease keeps owned process alive for multiple requests, revokes scope and cleans up',async()=>{
  const {withLlamaVisionRuntime,LLAMA_VISION_MODELS}=await import('../lib/llama-vision-experiment.mjs')
  const {EventEmitter}=await import('node:events')
  let closed=0,scope,requests=[]
  const options={binary:'/fake/llama-server',weights:'/fake/a.gguf',mmproj:'/fake/p.gguf',model:LLAMA_VISION_MODELS[0],port:12345,signal:new AbortController().signal,
    spawnImpl:()=>{const child=new EventEmitter();child.kill=()=>{closed++;child.emit('exit',0);child.emit('close',0);return true};return child},
    fetchImpl:async(url,opts)=>{requests.push([url,opts.headers.Authorization]);return new Response(JSON.stringify(url.endsWith('/health')?{status:'ok'}:{choices:[]}))}}
  const answer=await withLlamaVisionRuntime(options,async lease=>{
    scope=lease;assert.equal(closed,0);assert.equal(lease.model,'qwen3.5-2b');assert.equal(lease.signal.aborted,false)
    await lease.request({stream:false},1000);await lease.request({stream:false},1000)
    return 'done'
  })
  assert.equal(answer,'done');assert.equal(closed,1);assert.equal(scope.signal.aborted,true)
  assert.equal(requests.length,3);assert.ok(requests.every(([url,key])=>url.startsWith('http://127.0.0.1:12345/')&&key==='Bearer '+scope.key))
  assert.throws(()=>scope.request({},1000),/租约已结束/)
  await assert.rejects(withLlamaVisionRuntime(options,async()=>{throw Error('consumer failed')}),/consumer failed/)
  assert.equal(closed,2)
})

test('native production lease refuses missing assets and excludes maintenance until settled',async()=>{
  const home=await mkdtemp(join(tmpdir(),'dsh-native-lease-'))
  try{
    const manager=createEmbeddingRuntimeManager({dataDir:home,platform:'linux',arch:'x64'})
    const lease=manager.withVisionRuntime('qwen3.5-2b',()=>assert.fail('missing assets cannot reach consumer'))
    assert.throws(()=>manager.beginEmbeddingMaintenance(),/共享运行时/)
    assert.throws(()=>manager.runVision('install','qwen3.5-4b'),/共享运行时/)
    await assert.rejects(lease,/视觉资源尚未安装/)
    const release=manager.beginEmbeddingMaintenance()
    assert.throws(()=>manager.withVisionRuntime('qwen3.5-2b',assert.fail),e=>e.code==='vision-native-runtime-busy'&&e.occupied==='向量模型维护')
    release()
    assert.throws(()=>manager.withVisionRuntime('../model',()=>{}),/受管视觉模型/)
  }finally{await rm(home,{recursive:true,force:true})}
})

test('one-shot native worker receives only its lease, checks staged scripts and closes',async()=>{
  const {callScopedNativeVision}=await import('../lib/scoped-native-vision-read.mjs')
  const home=await mkdtemp(join(tmpdir(),'dsh-native-worker-'))
  try{
    for(const [name,source] of [['mcp_server.py','../vendor/bilibili-mcp/mcp_server.py'],['preview_vision.py','../lib/preview_vision.py']])await writeFile(join(home,name),await readFile(new URL(source,import.meta.url)))
    let current=true,started=0,stopped=0,aborted=false
    const controller=new AbortController(),key='a'.repeat(64)
    const runtime={withVisionRuntime:async(id,fn)=>{started++;return fn({model:id,port:12345,key,signal:controller.signal})}}
    const opts={runtime,modelId:'qwen3.5-2b',command:'python',home,isCurrent:()=>current,args:{bvid:'BV1234567890'},makeClient:options=>{
      assert.equal(options.env.BILI_MCP_TOOLS,'bili_preview_vision');assert.equal(options.env.BILI_JS_MCP_ADAPTER,'0');assert.equal(options.env.DSH_NATIVE_VISION_KEY,key);assert.equal(options.env.BILI_VISION_MODEL,'qwen3.5:2b')
      return {call:async(tool,args)=>{assert.equal(tool,'bili_preview_vision');assert.deepEqual(args,opts.args);if(aborted)controller.abort();return {ok:true,status:'analyzed'}},stopAndWait:async()=>{stopped++}}
    }}
    assert.deepEqual(await callScopedNativeVision(opts),{ok:true,status:'analyzed'});assert.equal(stopped,1)
    current=false;await assert.rejects(callScopedNativeVision(opts),/执行范围/);assert.equal(started,1)
    current=true;aborted=true;await assert.rejects(callScopedNativeVision(opts));assert.equal(stopped,2)
    await writeFile(join(home,'preview_vision.py'),'stale');await assert.rejects(callScopedNativeVision(opts),/一致性/);assert.equal(started,2)
  }finally{await rm(home,{recursive:true,force:true})}
})


test('round native host accepts only current selected BV and revokes pending scope',async()=>{
  const {startNativeVisionRoundHost}=await import('../lib/scoped-native-vision-read.mjs')
  let current=true,selected=true,calls=0,scope
  const host=await startNativeVisionRoundHost({isCurrent:()=>current,isSelected:bv=>selected&&bv==='BV1234567890',observe:async(args,opts)=>{calls++;scope=opts;assert.deepEqual(args,{bvid:'BV1234567890',perception_source:'adaptive',view_depth:'deep'});return {ok:true,bvid:args.bvid}}})
  const request=(body,token=host.env.DSH_NATIVE_ROUND_TOKEN)=>fetch('http://127.0.0.1:'+host.env.DSH_NATIVE_ROUND_PORT+'/observe',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify(body)})
  const body={bvid:'BV1234567890',view_depth:'deep'}
  try{
    assert.equal((await request(body,'wrong')).status,403)
    assert.equal((await request({...body,extra:true})).status,403)
    selected=false;assert.equal((await request(body)).status,403);selected=true
    assert.equal((await request(body)).status,200);assert.equal(calls,1);assert.equal(scope.isCurrent(),true)
    current=false;assert.equal((await request(body)).status,403);assert.equal(scope.isCurrent(),false)
  }finally{await host.close()}
  assert.equal(scope.signal.aborted,true)
})

test('complete fixed-hash partial survives restart, invalid or cancelled data cannot replace an existing model',async()=>{
  const {createHash}=await import('node:crypto')
  const home=await mkdtemp(join(tmpdir(),'dsh-completed-part-')),target=join(home,'asset'),part=target+'.part'
  const bytes=Buffer.from('verified fixture'),sha256=createHash('sha256').update(bytes).digest('hex')
  const options={expectedBytes:bytes.length,sha256}
  try{
    await writeFile(target,'old');await writeFile(part,Buffer.alloc(bytes.length))
    assert.equal(await __test.recoverCompletedPart(part,target,options),null)
    assert.equal(await readFile(target,'utf8'),'old')
    await writeFile(part,bytes)
    const abort=new AbortController();abort.abort()
    await assert.rejects(__test.recoverCompletedPart(part,target,{...options,signal:abort.signal}))
    assert.deepEqual(await readFile(part),bytes)
    let checks=0
    await assert.rejects(__test.recoverCompletedPart(part,target,{...options,assertModelStorage:()=>{if(++checks===2)throw Error('target lost')}}),/target lost/)
    assert.equal(await readFile(target,'utf8'),'old')
    assert.deepEqual(await __test.recoverCompletedPart(part,target,options),{bytes:bytes.length,sha256})
    assert.deepEqual(await readFile(target),bytes)
    await assert.rejects(readFile(part),/ENOENT/)
  }finally{await rm(home,{recursive:true,force:true})}
})

test('native round close cancels the admitted observation and waits for its worker cleanup',async()=>{
  const {startNativeVisionRoundHost}=await import('../lib/scoped-native-vision-read.mjs')
  let entered,allowExit,exited=false,closed=false
  const started=new Promise(r=>entered=r),cleanup=new Promise(r=>allowExit=r)
  const host=await startNativeVisionRoundHost({isCurrent:()=>true,isSelected:()=>true,observe:async(_args,{signal,isCurrent})=>{
    entered();await new Promise(r=>signal.addEventListener('abort',r,{once:true}));assert.equal(isCurrent(),false)
    await cleanup;exited=true;return {ok:false}
  }})
  const request=fetch('http://127.0.0.1:'+host.env.DSH_NATIVE_ROUND_PORT+'/observe',{method:'POST',headers:{authorization:'Bearer '+host.env.DSH_NATIVE_ROUND_TOKEN},body:JSON.stringify({bvid:'BV1234567890',view_depth:'deep'})}).catch(()=>null)
  await started
  const closing=host.close().then(()=>{closed=true})
  try{await request;assert.equal(closed,false);assert.equal(exited,false)}finally{allowExit();await closing}
  assert.equal(closed,true);assert.equal(exited,true)
})

test('网络 AbortError 不是用户取消：固定源继续尝试，已下载残片可明确删除而不触及其他资源',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-vision-abort-fallback-'))
 try{
  const {LLAMA_VISION_MODELS}=await import('../lib/llama-vision-experiment.mjs'),model=LLAMA_VISION_MODELS[0],packageRoot=join(root,'package'),bundle=join(packageRoot,'vendor','embedding-runtime','linux-x64');await mkdir(bundle,{recursive:true});await writeFile(join(bundle,'llama-server'),'fixture');await writeFile(join(bundle,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:__test.RUNTIME.version,platform:'linux-x64',sha256:__test.RUNTIME.assets['linux-x64'].sha256,binary:'llama-server'}))
  const calls=[];let networkFailure=false;const manager=createEmbeddingRuntimeManager({dataDir:join(root,'state'),packageRoot,platform:'linux',arch:'x64',logger:{warn(){}},fetchImpl:async(url)=>{calls.push(url);if(networkFailure||calls.length===1)throw new DOMException('transport aborted','AbortError');return new Response('partial')}})
  await assert.rejects(manager.runVision('install',model.id),/未支持断点续传/);assert.equal(calls.length,3);assert.match(calls[0],/modelscope\.cn/);assert.match(calls[1],/hf-mirror/);assert.match(calls[2],/huggingface.co/)
  let state=await manager.visionStatus();assert.equal(state.progress.phase,'error');assert.equal(state.models[0].hasResources,true);assert.equal(state.models[0].filesPresent,false)
  const dir=join(manager.paths.visionRoot,model.id);await writeFile(join(dir,'unrelated.txt'),'keep');await manager.removeVisionAssets(model.id);assert.equal(await readFile(join(dir,'unrelated.txt'),'utf8'),'keep');assert.equal(await readFile(join(bundle,'llama-server'),'utf8'),'fixture');state=await manager.visionStatus();assert.equal(state.models[0].hasResources,false)
  networkFailure=true;const before=calls.length;await assert.rejects(manager.runVision('install',model.id),/transport aborted/);assert.equal(calls.length-before,6);assert.equal((await manager.visionStatus()).progress.phase,'error')
 }finally{await rm(root,{recursive:true,force:true})}
})

async function preparationFixture(root,fetchImpl,scope='same'){
 const packageRoot=join(root,'package'),dataDir=join(root,'state'),bundle=join(packageRoot,'vendor','embedding-runtime','linux-x64')
 await mkdir(bundle,{recursive:true});await mkdir(dataDir,{recursive:true});await writeFile(join(bundle,'llama-server'),'fixture')
 await writeFile(join(bundle,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:__test.RUNTIME.version,platform:'linux-x64',sha256:__test.RUNTIME.assets['linux-x64'].sha256,binary:'llama-server'}))
 return createEmbeddingRuntimeManager({dataDir,packageRoot,platform:'linux',arch:'x64',resumeScope:scope,logger:{warn(){}},fetchImpl})
}
function blockingPreparation(){
 const calls=[];let wake
 const fetchImpl=(url,{signal,headers})=>new Promise((resolve,reject)=>{
  calls.push({url,headers});wake?.();if(signal.aborted)return reject(signal.reason)
  signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
 })
 return {calls,fetchImpl,async until(n){while(calls.length<n)await new Promise(resolve=>{wake=resolve})}}
}
test('两种已明确启动的模型准备停机后可独立恢复；恢复不等于启用或图片验收',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-preparation-restart-'))
 try{
  const first=blockingPreparation(),a=await preparationFixture(root,first.fetchImpl)
  assert.equal(a.resumeInstall(),null);assert.equal(a.resumeVisionInstall(),null);assert.equal(first.calls.length,0)
  const e=a.install(),v=a.runVision('install','qwen3.5-2b');const settled=Promise.allSettled([e,v]);await first.until(2);await a.shutdown();await settled
  assert.equal(JSON.parse(await readFile(join(root,'state','model-preparation-vision.json'),'utf8')).pid,null)
  const second=blockingPreparation(),b=await preparationFixture(root,second.fetchImpl)
  const resumed=[b.resumeInstall(),b.resumeVisionInstall()];assert.ok(resumed.every(Boolean));const done=Promise.allSettled(resumed);await second.until(2)
  assert.ok(second.calls.some(c=>c.url.includes('Embedding')));assert.ok(second.calls.some(c=>c.url.includes('Qwen3.5-2B')))
  assert.equal((await b.visionStatus()).models[0].result,null);assert.equal(b.status().server.ready,false)
  b.cancelInstall();b.cancelVision();await done;await b.shutdown()
  const c=await preparationFixture(root,()=>{throw Error('unexpected network')});assert.equal(c.resumeInstall(),null);assert.equal(c.resumeVisionInstall(),null)
 }finally{await rm(root,{recursive:true,force:true})}
})
test('明确取消后紧接停机不会留下可恢复意图；普通失败不制造每次开机的重试循环',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-preparation-cancel-'))
 try{
  const first=blockingPreparation(),a=await preparationFixture(root,first.fetchImpl)
  const v=a.runVision('install','qwen3.5-4b'),done=Promise.allSettled([v]);await first.until(1);a.cancelVision();await a.shutdown();await done
  const b=await preparationFixture(root,async()=>new Response('failure',{status:403}));assert.equal(b.resumeVisionInstall(),null)
  await assert.rejects(b.runVision('install','qwen3.5-4b'),/HTTP 403/)
  const c=await preparationFixture(root,()=>{throw Error('unexpected network')});assert.equal(c.resumeVisionInstall(),null)
 }finally{await rm(root,{recursive:true,force:true})}
})
test('重启意图绑定目录物理身份与分盘世代；活进程不被第二管理器抢占',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-preparation-scope-'))
 try{
  const first=blockingPreparation(),a=await preparationFixture(root,first.fetchImpl)
  const v=a.runVision('install','qwen3.5-2b'),done=Promise.allSettled([v]);await first.until(1)
  const peer=await preparationFixture(root,()=>{throw Error('unexpected network')});assert.equal(peer.resumeVisionInstall(),null);assert.throws(()=>peer.runVision('install','qwen3.5-2b'),/另一进程/)
  await a.shutdown();await done
  const changed=await preparationFixture(root,()=>{throw Error('unexpected network')},'changed-storage');assert.equal(changed.resumeVisionInstall(),null)
  const {rename,cp}=await import('node:fs/promises');await rename(join(root,'state'),join(root,'old-state'));await cp(join(root,'old-state'),join(root,'state'),{recursive:true})
  const restored=await preparationFixture(root,()=>{throw Error('unexpected network')});assert.equal(restored.resumeVisionInstall(),null)
 }finally{await rm(root,{recursive:true,force:true})}
})
test('真正的退出进程遗留意图可由同一目录接续，不从任意残片或旧文件猜测任务',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-preparation-dead-owner-'))
 try{
  const {execFileSync}=await import('node:child_process'),{createModelPreparationIntent}=await import('../lib/model-preparation-intent.mjs')
  const source=new URL('../lib/model-preparation-intent.mjs',import.meta.url).href
  execFileSync(process.execPath,['--input-type=module','-e',`import {createModelPreparationIntent} from ${JSON.stringify(source)};createModelPreparationIntent({dataDir:${JSON.stringify(root)},scope:'same'}).claim('vision','qwen3.5-2b')`])
  const ledger=createModelPreparationIntent({dataDir:root,scope:'same'});assert.equal(ledger.pending('vision'),'qwen3.5-2b')
  const token=ledger.claim('vision','qwen3.5-2b',{resume:true});ledger.cancelActive('vision',token);ledger.finish('vision',token,true);assert.equal(ledger.pending('vision'),null)
 }finally{await rm(root,{recursive:true,force:true})}
})
test('HTTP 206 续传拒绝错误偏移、总大小和短片段；保留合法残片供下一来源',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-preparation-range-'))
 try{
  const {LLAMA_VISION_MODELS}=await import('../lib/llama-vision-experiment.mjs'),model=LLAMA_VISION_MODELS[0],calls=[]
  let range=`bytes 1-2/${model.weights.bytes}`
  const a=await preparationFixture(root,async(url,opts)=>{calls.push(opts.headers.Range);return new Response('ab',{status:206,headers:{'content-range':range,'content-length':'2'}})})
  const folder=join(a.paths.visionRoot,model.id);await mkdir(folder,{recursive:true});const part=join(folder,model.weights.file+(model.weights.partSuffix||'.part'));await writeFile(part,'abc')
  await assert.rejects(a.runVision('install',model.id),/响应范围不匹配/);assert.equal(await readFile(part,'utf8'),'abc');assert.deepEqual(calls,['bytes=3-','bytes=3-','bytes=3-'])
  range=`bytes 3-4/${model.weights.bytes+1}`;await assert.rejects(a.runVision('install',model.id),/响应范围不匹配/);assert.equal(await readFile(part,'utf8'),'abc')
  range=`bytes 3-4/${model.weights.bytes}`;await assert.rejects(a.runVision('install',model.id),/响应范围不匹配/);assert.equal(await readFile(part,'utf8'),'abcab')
  assert.equal((await a.visionStatus()).models[0].filesPresent,false)
 }finally{await rm(root,{recursive:true,force:true})}
})
test('等待网络响应期间目标残片被替换成符号链接，拒绝写入及发布',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-preparation-link-'))
 try{
  const {LLAMA_VISION_MODELS}=await import('../lib/llama-vision-experiment.mjs'),{symlink}=await import('node:fs/promises'),model=LLAMA_VISION_MODELS[0],outside=join(root,'outside');await writeFile(outside,'keep')
  const probe=join(root,'link-probe');try{await symlink(outside,probe,'file');await rm(probe)}catch(e){if(['EPERM','EACCES'].includes(e.code)){t.skip('当前系统不允许创建文件符号链接');return}throw e}
  let a,changed=false; a=await preparationFixture(root,async()=>{
   if(!changed){changed=true;await symlink(outside,join(a.paths.visionRoot,model.id,model.weights.file+(model.weights.partSuffix||'.part')),'file')}
   return new Response('malicious')
  })
  await assert.rejects(a.runVision('install',model.id),/非普通模型文件/);assert.equal(await readFile(outside,'utf8'),'keep')
 }finally{await rm(root,{recursive:true,force:true})}
})


test('dev110 native vision checks original scope at MCP request and preserves only trusted stage',async()=>{
 const {callScopedNativeVision}=await import('../lib/scoped-native-vision-read.mjs')
 const {VideoReadFailure,videoReadDiagnostic}=await import('../lib/video-visual-failure.mjs')
 const home=await mkdtemp(join(tmpdir(),'dsh-native-dispatch-'))
 try{
  for(const [name,source] of [['mcp_server.py','../vendor/bilibili-mcp/mcp_server.py'],['preview_vision.py','../lib/preview_vision.py']])await writeFile(join(home,name),await readFile(new URL(source,import.meta.url)))
  let current=true,calls=0,stopped=0,mode='scope'
  const runtime={withVisionRuntime:async(id,fn)=>fn({model:id,port:12345,key:'a'.repeat(64),signal:new AbortController().signal})}
  const opts={runtime,modelId:'qwen3.5-2b',command:'python',home,isCurrent:()=>current,makeClient:()=>({call:async(_name,_args,options)=>{
    if(mode==='scope')current=false
    assert.equal(options.beforeRequest(),true);calls++
    if(mode==='error')throw Error('SECRET provider response')
    return {ok:true,status:'analyzed'}
  },stopAndWait:async()=>{stopped++}})}
  await assert.rejects(callScopedNativeVision(opts),e=>videoReadDiagnostic(e).code==='vision-scope-changed');assert.equal(calls,0);assert.equal(stopped,1)
  current=true;mode='error';await assert.rejects(callScopedNativeVision(opts),e=>videoReadDiagnostic(e).code==='vision-worker-failed'&&!e.message.includes('SECRET'));assert.equal(calls,1);assert.equal(stopped,2)
  mode='success';assert.equal((await callScopedNativeVision(opts)).ok,true);assert.equal(calls,2);assert.equal(stopped,3)
  await assert.rejects(callScopedNativeVision({...opts,runtime:{withVisionRuntime(){throw new VideoReadFailure('vision-native-runtime-busy','busy')}}}),e=>videoReadDiagnostic(e).code==='vision-native-runtime-busy')
 }finally{await rm(home,{recursive:true,force:true})}
})

test('dev123 GPU runtime pinned assets are distinct and old CPU install stays usable',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-vision-gpu-catalog-'))
 try{
  const gpu=__test.visionGpuAsset('win32','x64');assert.equal(gpu.file,'llama-b12110-bin-win-vulkan-x64.zip');assert.equal(gpu.sha256,'9732a5e48887ca54d0bfe4af4324dc85fd56cd8cda19b52df3542fa6ebe6874f')
  for(const [platform,arch] of [['win32','arm64'],['linux','x64'],['linux','arm64']]){const asset=__test.visionGpuAsset(platform,arch);assert.match(asset.sha256,/^[0-9a-f]{64}$/);assert.notEqual(asset.sha256,__test.runtimeAsset(platform,arch).sha256)}
  const manager=createEmbeddingRuntimeManager({dataDir:root,platform:'win32',arch:'x64',fetchImpl:()=>assert.fail('status must not download')})
  const cpu=manager.paths.runtimeDir,gpuDir=cpu+'-vulkan';const manifest={schema:1,version:'b12110',platform:'win32-x64',binary:'llama-server.exe'}
  for(const [dir,hash] of [[cpu,__test.runtimeAsset('win32','x64').sha256],[gpuDir,'wrong']]){await mkdir(dir,{recursive:true});await writeFile(join(dir,manifest.binary),'fixture');await writeFile(join(dir,'dsh-runtime-manifest.json'),JSON.stringify({...manifest,sha256:hash}))}
  let status=await manager.visionStatus();assert.equal(status.runtime.installed,true);assert.equal(status.runtime.gpuInstalled,false);assert.equal(status.runtime.mode,'auto');assert.equal(status.runtime.lastLaunch,null)
  await writeFile(join(gpuDir,'dsh-runtime-manifest.json'),JSON.stringify({...manifest,sha256:gpu.sha256}));status=await manager.visionStatus();assert.equal(status.runtime.gpuInstalled,true);assert.equal(status.runtime.gpuBackend,'vulkan');assert.equal(status.runtime.lastLaunch,null)
  assert.equal(await readFile(join(cpu,manifest.binary),'utf8'),'fixture')
 }finally{await rm(root,{recursive:true,force:true})}
})

async function dev123RuntimeFixture({failure='',offload='positive',controller=new AbortController()}={}){
 const {EventEmitter}=await import('node:events'),{PassThrough}=await import('node:stream'),{LLAMA_VISION_MODELS}=await import('../lib/llama-vision-experiment.mjs')
 const launched=[],closed=[],receipts=[],calls=[]
 let child
 const options={binary:'/fixture/cpu/llama-server',gpuBinary:'/fixture/gpu/llama-server',gpuBackend:'vulkan',weights:'/fixture/weights.gguf',mmproj:'/fixture/proj.gguf',model:LLAMA_VISION_MODELS[0],port:12345,signal:controller.signal,onRuntime:r=>receipts.push(r),prepareFallback:async()=>{assert.equal(closed.length,1);return 12346},spawnImpl:(file,args,opts)=>{
  launched.push({file,args,opts});child=new EventEmitter();child.stderr=new PassThrough();const own=child;own.kill=()=>{closed.push(file);own.emit('exit',0);own.emit('close',0);return true};return own
 },fetchImpl:async(url,opts)=>{
  calls.push(url);if(url.endsWith('/health')){
   if(launched.length===1&&failure==='start'){child.kill();throw Error('fixture failed startup')}
   if(launched.length===1&&failure==='cancel'){controller.abort();throw Error('cancelled')}
   if(launched.length===1&&offload==='positive'){child.stderr.write('load_tensors: offloaded 8/');child.stderr.write('12 layers to GPU\n'+'x'.repeat(3000))}
   if(launched.length===1&&offload==='zero')child.stderr.write('load_tensors: offloaded 0/12 layers to GPU\n')
   return new Response(JSON.stringify({status:'ok'}))
  }
  return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'fixture image'}}]}))
 }}
 return {options,launched,closed,receipts,calls}
}
test('dev123 both vision image test and production lease prefer GPU auto with explicit CPU isolation',async()=>{
 const {withPreferredLlamaVisionRuntime,runLlamaVisionImageTest}=await import('../lib/llama-vision-experiment.mjs')
 const f=await dev123RuntimeFixture();assert.equal(await withPreferredLlamaVisionRuntime(f.options,async lease=>{assert.equal(lease.acceleration.mode,'gpu');return 'done'}),'done')
 assert.equal(f.launched.length,1);const args=f.launched[0].args;assert.equal(args[args.indexOf('--n-gpu-layers')+1],'auto');assert.equal(args[args.indexOf('--fit')+1],'on');assert.ok(args.includes('--mmproj-offload'));assert.ok(!args.includes('--device'));assert.equal(f.receipts[0].layers,8);assert.equal(f.receipts[0].total,12);assert.equal(f.closed.length,1)
 const img=await dev123RuntimeFixture();assert.deepEqual(await runLlamaVisionImageTest(img.options),{answer:'fixture image',finishReason:'stop'});assert.equal(img.receipts[0].mode,'gpu');assert.equal(img.launched.length,1);assert.equal(img.closed.length,1)
 const cpu=await dev123RuntimeFixture();delete cpu.options.gpuBinary;await withPreferredLlamaVisionRuntime(cpu.options,()=>true);const a=cpu.launched[0].args;assert.equal(a[a.indexOf('--n-gpu-layers')+1],'0');assert.equal(a[a.indexOf('--device')+1],'none');assert.ok(a.includes('--no-mmproj-offload'));assert.equal(cpu.receipts[0].mode,'cpu')
})
test('dev123 confirmed failed GPU startup falls back once on a fresh port, never repeats consumer',async()=>{
 const {withPreferredLlamaVisionRuntime}=await import('../lib/llama-vision-experiment.mjs');const f=await dev123RuntimeFixture({failure:'start'});let count=0
 assert.equal(await withPreferredLlamaVisionRuntime(f.options,lease=>{count++;assert.equal(lease.port,12346);assert.equal(lease.acceleration.mode,'cpu');return true}),true)
 assert.equal(count,1);assert.equal(f.launched.length,2);assert.equal(f.closed.length,2);assert.equal(f.receipts[0].fallback,true);assert.equal(f.launched[1].file,f.options.binary)
})
test('dev123 absent or zero GPU offload proof never becomes confirmed GPU use',async()=>{
 const {withPreferredLlamaVisionRuntime}=await import('../lib/llama-vision-experiment.mjs');for(const offload of ['missing','zero']){const f=await dev123RuntimeFixture({offload});await withPreferredLlamaVisionRuntime(f.options,()=>true);assert.equal(f.receipts[0].mode,'unknown');assert.equal(f.launched.length,1);if(offload==='zero')assert.equal(f.receipts[0].layers,0)}
})
test('dev123 cancellation and consumer failure cannot trigger CPU retry',async()=>{
 const {withPreferredLlamaVisionRuntime}=await import('../lib/llama-vision-experiment.mjs'),{VideoReadFailure}=await import('../lib/video-visual-failure.mjs')
 const canceled=await dev123RuntimeFixture({failure:'cancel'});await assert.rejects(withPreferredLlamaVisionRuntime(canceled.options,()=>assert.fail('cancelled')));assert.equal(canceled.launched.length,1);assert.equal(canceled.closed.length,1)
 const consumer=await dev123RuntimeFixture();await assert.rejects(withPreferredLlamaVisionRuntime(consumer.options,()=>{throw new VideoReadFailure('vision-native-start-failed','consumer failed')}),/consumer failed/);assert.equal(consumer.launched.length,1);assert.equal(consumer.closed.length,1)
})

test('dev123 synchronous GPU spawn failure selects CPU but unknown process exit cannot select CPU',async()=>{
 const {withPreferredLlamaVisionRuntime}=await import('../lib/llama-vision-experiment.mjs');const {EventEmitter}=await import('node:events')
 const f=await dev123RuntimeFixture();const spawn=f.options.spawnImpl;let attempts=0;f.options.spawnImpl=(...args)=>{if(++attempts===1)throw Error('spawn unavailable');return spawn(...args)};f.options.prepareFallback=async()=>12346
 assert.equal(await withPreferredLlamaVisionRuntime(f.options,()=>true),true);assert.equal(attempts,2);assert.equal(f.receipts[0].fallback,true)
 // A child may emit error without close; never assume it has ended.
 const g=await dev123RuntimeFixture();let starts=0;g.options.spawnImpl=()=>{starts++;const child=new EventEmitter();queueMicrotask(()=>child.emit('error',Error('unconfirmed exit')));return child};g.options.fetchImpl=async()=>new Response('{}')
 await assert.rejects(withPreferredLlamaVisionRuntime(g.options,()=>assert.fail('unready consumer')),e=>e.code==='vision-native-close-unconfirmed');assert.equal(starts,1)
})


test('dev125 semantic model preserves vector contract with shared automatic GPU selection',async()=>{
 const {createLlamaOffloadTracker}=await import('../lib/llama-vision-experiment.mjs')
 const options={modelPath:'/fixture/model.gguf',port:12345,apiKey:'fixture',cpu:4}
 const gpu=__test.embeddingLaunchArgs({...options,backend:'vulkan'}),cpu=__test.embeddingLaunchArgs({...options,backend:'cpu'})
 assert.deepEqual(gpu.slice(0,gpu.indexOf('--n-gpu-layers')),cpu.slice(0,cpu.indexOf('--n-gpu-layers')))
 assert.deepEqual(gpu.slice(-4),['--n-gpu-layers','auto','--fit','on']);assert.deepEqual(cpu.slice(-4),['--n-gpu-layers','0','--device','none'])
 for(const [flag,value] of [['--model',options.modelPath],['--alias','dsh-qwen3-embedding'],['--pooling','last'],['--embd-normalize','2'],['--ctx-size','8192']])assert.equal(gpu[gpu.indexOf(flag)+1],value)
 assert.ok(gpu.includes('--embedding'));assert.ok(!gpu.includes('--mmproj'))
 for(const backend of ['vulkan','metal','cpu']){const t=createLlamaOffloadTracker(backend);assert.equal(t.receipt().mode,backend==='cpu'?'cpu':'unknown');t.observe(Buffer.from('load_tensors: offloaded 0/28 layers to GPU'));assert.notEqual(t.receipt().mode,'gpu');t.observe(Buffer.from('\nload_tensors: offloaded 18/'));t.observe(Buffer.from('28 layers to GPU\n'));t.finish();assert.equal(t.receipt().mode,backend==='cpu'?'cpu':'gpu');if(backend!=='cpu')assert.equal(t.receipt().layers,18);t.observe(Buffer.from('load_tensors: offloaded 0/28 layers to GPU'));assert.equal(t.receipt().mode,backend==='cpu'?'cpu':'gpu')}
})

test('dev125 semantic startup falls back once only after confirmed cleanup; preserves cancellation and scope',async()=>{
 const fail=()=>Object.assign(Error('fixture startup failure'),{code:'EMBEDDING_START_FAILED'})
 const run=async(mode)=>{const events=[],controller=new AbortController();let current=true
  const result=__test.startPreferredEmbedding({gpuBinary:mode==='missing'?'':'gpu',gpuBackend:'vulkan',cpuBinary:'cpu',signal:controller.signal,assertCurrent(){if(!current)throw Error('scope changed')},stopAndWait:async()=>{events.push('stop');if(mode==='unconfirmed')throw Error('exit unconfirmed');if(mode==='scope')current=false},launch:async(binary,backend,fallback)=>{events.push([binary,backend,fallback]);if(binary==='gpu'&&mode!=='success'){if(mode==='cancel')controller.abort();if(mode==='other')throw Error('other failure');throw fail()}if(mode==='cpu-error')throw fail();return backend}})
  if(['cancel','scope','unconfirmed','other','cpu-error'].includes(mode))await assert.rejects(result);else assert.equal(await result,mode==='success'?'vulkan':'cpu')
  return events
 }
 const gpu=['gpu','vulkan',false],cpu=['cpu','cpu',true]
 assert.deepEqual(await run('success'),[gpu]);assert.deepEqual(await run('missing'),[['cpu','cpu',false]]);assert.deepEqual(await run('fallback'),[gpu,'stop',cpu]);assert.deepEqual(await run('cpu-error'),[gpu,'stop',cpu]);for(const mode of ['cancel','scope','unconfirmed','other'])assert.deepEqual(await run(mode),[gpu,'stop'])
})

test('dev125 embedding inspect reads shared GPU manifest without network or claiming GPU execution',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-embedding-gpu-inspect-'))
 try{const manager=createEmbeddingRuntimeManager({dataDir:root,platform:'win32',arch:'x64',fetchImpl:()=>assert.fail('status cannot download')});const gpu=__test.visionGpuAsset('win32','x64'),dir=manager.paths.runtimeDir+'-vulkan';let status=await manager.inspect();assert.equal(status.runtime.gpuInstalled,false);assert.equal(status.server.acceleration,null);await mkdir(dir,{recursive:true});await writeFile(join(dir,'llama-server.exe'),'fixture');await writeFile(join(dir,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:'b12110',platform:'win32-x64',binary:'llama-server.exe',sha256:gpu.sha256}));status=await manager.inspect();assert.equal(status.runtime.gpuInstalled,true);assert.equal(status.runtime.gpuBackend,'vulkan');assert.equal(status.server.acceleration,null);assert.equal(status.server.ready,false)}finally{await rm(root,{recursive:true,force:true})}
})


test('dev126 shared CPU preference keeps installed GPU assets but reports the same effective mode for both models',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-cpu-mode-'))
 try{
  const manager=createEmbeddingRuntimeManager({dataDir:root,platform:'win32',arch:'x64',cpuOnly:true,fetchImpl:()=>assert.fail('inspection must not download')});const gpu=__test.visionGpuAsset('win32','x64'),dir=manager.paths.runtimeDir+'-vulkan';await mkdir(dir,{recursive:true});await writeFile(join(dir,'llama-server.exe'),'fixture');await writeFile(join(dir,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:'b12110',platform:'win32-x64',binary:'llama-server.exe',sha256:gpu.sha256}));
  for(const status of [await manager.inspect(),await manager.visionStatus()]){assert.equal(status.runtime.mode,'cpu');assert.equal(status.runtime.gpuInstalled,true)}
  const auto=createEmbeddingRuntimeManager({dataDir:root,platform:'win32',arch:'x64'});assert.equal((await auto.inspect()).runtime.mode,'auto');assert.equal((await auto.visionStatus()).runtime.mode,'auto');
 }finally{await rm(root,{recursive:true,force:true})}
})


test('ModelScope first for Embedding and both native vision assets, original sources remain available',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-modelscope-order-'))
 try{
  const calls=[];const a=await preparationFixture(root,async url=>{calls.push(url);return new Response('not the model',{status:404})})
  await assert.rejects(a.install(),/HTTP 404/)
  assert.deepEqual(calls,[__test.modelScopeFileUrl(__test.MODEL.id,__test.MODEL.file,FIXTURE_COMMIT),String(process.env.DSH_EMBEDDING_MODEL_MIRROR_URL||'').trim()||`${String(process.env.DSH_EMBEDDING_MODEL_MIRROR_BASE||'https://hf-mirror.com').trim().replace(/\/$/,'')}/${__test.MODEL.id}/resolve/${__test.MODEL.revision}/${__test.MODEL.file}`,__test.MODEL.url])
  const {LLAMA_VISION_MODELS,llamaVisionAssetUrl}=await import('../lib/llama-vision-experiment.mjs')
  for(const model of LLAMA_VISION_MODELS){calls.length=0;await assert.rejects(a.runVision('install',model.id),/HTTP 404/)
    const url=llamaVisionAssetUrl(model,model.weights)
    assert.deepEqual(calls,[__test.modelScopeFileUrl(model.repo,model.weights.file,FIXTURE_COMMIT),url.replace('https://huggingface.co/','https://hf-mirror.com/'),url])}
 }finally{await rm(root,{recursive:true,force:true})}
})


test('受管本地导入仅发布完整固定资产，损坏或中断保留原文件',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-managed-import-'))
  try{
    const {Readable}=await import('node:stream'),{createHash}=await import('node:crypto'),{readdir}=await import('node:fs/promises')
    const bytes=Buffer.from('known asset'),asset={file:'fixed.gguf',bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')},target=join(root,asset.file)
    await writeFile(target,'previous')
    const wrong=Buffer.alloc(bytes.length,1)
    await assert.rejects(__test.importFixedAsset(Readable.from([wrong]),target,asset),/SHA-256/)
    assert.equal(await readFile(target,'utf8'),'previous')
    const interrupt=new AbortController();interrupt.abort()
    await assert.rejects(__test.importFixedAsset(Readable.from([bytes]),target,asset,{signal:interrupt.signal}))
    assert.equal(await readFile(target,'utf8'),'previous')
    assert.deepEqual(await readdir(root),[asset.file])
    const result=await __test.importFixedAsset(Readable.from([bytes.subarray(0,4),bytes.subarray(4)]),target,asset)
    assert.equal(result.sha256,asset.sha256);assert.deepEqual(await readFile(target),bytes)
    assert.deepEqual(await readdir(root),[asset.file])
  }finally{await rm(root,{recursive:true,force:true})}
})

test('内置视觉导入限定型号与文件，错误数据不写入迁移目录有效资产',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-native-import-'))
  try{
    const {Readable}=await import('node:stream'),{readdir}=await import('node:fs/promises')
    const visionRoot=join(root,'relocated','vision-models'),manager=createEmbeddingRuntimeManager({dataDir:join(root,'state'),visionModelDir:visionRoot,platform:'linux',arch:'x64',fetchImpl:async()=>{throw Error('unexpected network')}})
    assert.throws(()=>manager.importVisionModel('../escape','weights',Readable.from(['x'])),/不支持/)
    assert.throws(()=>manager.importVisionModel('qwen3.5-2b','../escape',Readable.from(['x'])),/不支持/)
    const state=await manager.visionStatus(),model=state.models[0],dir=join(visionRoot,model.id)
    await mkdir(dir,{recursive:true});const path=join(dir,model.assets.weights.file);await writeFile(path,'previous')
    await assert.rejects(manager.importVisionModel(model.id,'weights',Readable.from(['wrong'])),/校验失败/)
    assert.equal(await readFile(path,'utf8'),'previous');assert.deepEqual(await readdir(dir),[model.assets.weights.file])
    const final=await manager.visionStatus();assert.equal(final.busy,false);assert.equal(final.models[0].filesPresent,false);assert.equal(final.progress.phase,'error')
  }finally{await rm(root,{recursive:true,force:true})}
})

test('已安装模型被外部删除后，状态和推理立即拒绝旧文件',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-embedding-deleted-'))
 try{
  const m=createEmbeddingRuntimeManager({dataDir:root,platform:'linux',arch:'x64'})
  await mkdir(m.paths.modelRoot,{recursive:true});const f=await (await import('node:fs/promises')).open(m.paths.modelPath,'w');await f.truncate(__test.MODEL.bytes);await f.close()
  assert.equal(m.status().model.installed,true)
  await rm(m.paths.modelPath);assert.equal(m.status().model.installed,false);assert.equal(m.status().server.ready,false);assert.ok(m.modelAssetStatus().reason)
  await assert.rejects(m.embedDocuments(['test']),/未就绪|缺失/)
 }finally{await rm(root,{recursive:true,force:true})}
})


test('unsupported host keeps both asynchronous model status routes readable without downloading or starting',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'dsh-runtime-unavailable-'));let network=0,spawned=0
 try{
  for(const platform of ['android','freebsd']){
   const manager=createEmbeddingRuntimeManager({dataDir:dir,platform,arch:'arm64',fetchImpl:async()=>{network++;throw Error('unexpected fetch')},spawnImpl:()=>{spawned++;throw Error('unexpected spawn')}})
   const embedding=await manager.inspect(),vision=await manager.visionStatus()
   assert.equal(embedding.supported,false);assert.equal(embedding.runtime.installed,false);assert.equal(embedding.server.ready,false)
   assert.equal(vision.supported,false);assert.equal(vision.runtime.installed,false);assert.equal(vision.models.length,2)
   await assert.rejects(manager.install(),/暂不支持/);await manager.shutdown()
  }
  assert.equal(network,0);assert.equal(spawned,0)
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('dev13 background semantic startup failure remains visible without an install task',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-semantic-boot-error-'))
 try{
  const manager=createEmbeddingRuntimeManager({dataDir:root,packageRoot:join(root,'unbundled'),platform:'linux',arch:'arm64',fetchImpl:()=>assert.fail('boot without assets must not download')})
  await assert.rejects(manager.start(),/尚未安装/)
  const state=await manager.inspect();assert.equal(state.progress.phase,'error');assert.match(state.progress.lastError,/尚未安装/);assert.equal(state.server.ready,false);assert.equal(state.server.preparing,false)
 }finally{await rm(root,{recursive:true,force:true})}
})

test('dev13 semantic process diagnostics distinguish ARM instruction, loader and kill failures without exposing raw subprocess arguments',()=>{
 const reason=__test.embeddingExitReason
 assert.match(reason(null,'SIGILL'),/CPU 指令集/);assert.match(reason(132,null),/CPU 指令集/)
 assert.match(reason(127,null),/动态库/);assert.match(reason(null,null,'ENOENT'),/动态加载器/)
 assert.match(reason(null,'SIGKILL'),/尚未确认/);assert.match(reason(137,null),/可能/)
 assert.match(reason(null,null,'EACCES'),/执行权限/);assert.match(reason(null,null,'ENOEXEC'),/架构/)
 assert.equal(reason(null,null,'https://example.invalid/?token=private'),'运行时启动或连接失败')
})

test('Windows integrity policy process status is exact, signed or unsigned, and UNKNOWN is not proof',async()=>{
 const reason=__test.embeddingExitReason
 const {llamaWindowsPolicyExitReason}=await import('../lib/llama-vision-experiment.mjs')
 for(const code of [3236495362,-1058471934]){
  const diagnostic=reason(code,null,undefined,'win32');assert.match(diagnostic,/代码完整性策略/);assert.match(diagnostic,/不需要关闭系统安全保护/)
  assert.equal(diagnostic,llamaWindowsPolicyExitReason(code,'win32'))
  assert.equal(reason(code,null,undefined,'linux'),'运行时退出码 '+code)
  assert.equal(reason(null,null,code,'win32'),diagnostic)
 }
 assert.equal(reason(null,null,'UNKNOWN','win32'),'运行时启动或连接失败')
 assert.equal(llamaWindowsPolicyExitReason('3236495362','win32'),'')
 assert.equal(llamaWindowsPolicyExitReason(3236495363,'win32'),'')
})

test('managed vision startup reports verified Windows policy exit, not model corruption',async()=>{
 const {withLlamaVisionRuntime}=await import('../lib/llama-vision-experiment.mjs');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream')
 const f=await dev123RuntimeFixture()
 for(const code of [3236495362,-1058471934]){
  const opts={...f.options,platform:'win32',spawnImpl:()=>{const child=new EventEmitter();child.stderr=new PassThrough();queueMicrotask(()=>{child.stderr.write('/private/path --api-key private-secret');child.emit('exit',code);child.emit('close',code)});return child},fetchImpl:async()=>new Response('{}')}
  await assert.rejects(withLlamaVisionRuntime(opts,()=>assert.fail('blocked consumer')),error=>error.code==='vision-native-start-failed'&&/代码完整性策略/.test(error.message)&&!/private-secret|private\/path/.test(error.message))
 }
})

test('shared llama loader diagnostic retains only missing library or ABI version, even with split chunks',async()=>{
 const {createLlamaLoaderDiagnostic}=await import('../lib/llama-vision-experiment.mjs')
 const missing=createLlamaLoaderDiagnostic();missing.observe('/private/path/llama-server: error while loading shared libraries: libgo');missing.observe('mp.so.1: cannot open shared object file: No such file or directory\n--api-key private-secret')
 assert.equal(missing.reason(),'缺少动态库 libgomp.so.1');missing.finish();missing.observe("version `GLIBC_2.39' not found");assert.equal(missing.reason(),'缺少动态库 libgomp.so.1')
 const abi=createLlamaLoaderDiagnostic();abi.observe("/private/lib/libstdc++.so.6: version `GLIBCXX_3.4.33' not found (required by /private/llama-server)");assert.equal(abi.reason(),'系统运行库版本不兼容：需要 GLIBCXX_3.4.33')
 const unrelated=createLlamaLoaderDiagnostic();unrelated.observe('https://private.example/?token=secret\nmodel text');assert.equal(unrelated.reason(),'')
})

test('vision startup preserves loader failure instead of generic startup error',async()=>{
 const {withLlamaVisionRuntime}=await import('../lib/llama-vision-experiment.mjs');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream')
 const f=await dev123RuntimeFixture();const opts={...f.options,spawnImpl:()=>{const child=new EventEmitter();child.stderr=new PassThrough();queueMicrotask(()=>{child.stderr.write('llama-server: error while loading shared libraries: libgomp.so.1: cannot open shared object file: No such file or directory\n');child.emit('exit',127);child.emit('close',127)});return child},fetchImpl:async()=>new Response('{}')}
 await assert.rejects(withLlamaVisionRuntime(opts,()=>assert.fail('unready consumer')),error=>error.code==='vision-native-start-failed'&&error.message.includes('libgomp.so.1'))
})

const goLlamaOptions=()=>({binary:'/managed/llama-server',platform:'linux',arch:'arm64',uid:0,environment:{DSH_GO_RUNTIME_ROOT:'/go/runtime'}})
const missingGomp=()=>Object.assign(Error('fixture'),{code:127,stderr:'llama-server: error while loading shared libraries: libgomp.so.1: cannot open shared object file: No such file or directory'})

test('Go explicit local runtime preparation repairs only actual missing OpenMP dependency and re-probes the same binary',async()=>{
  const calls=[],phases=[];let repaired=false
  const result=await __test.prepareGoLlamaSystemRuntime({...goLlamaOptions(),report:p=>phases.push(p.phase),execute:async(file,args,options)=>{
    calls.push([file,args]);assert.equal(options.shell,false)
    if(file==='/managed/llama-server'){assert.deepEqual(args,['--version']);if(!repaired)throw missingGomp();return {stdout:'version: b12110'}}
    assert.equal(file,'/usr/bin/apt-get');assert.equal(args.at(-1),'libgomp1');assert.ok(args.includes('--no-remove'));assert.ok(args.includes('--no-install-recommends'));assert.ok(!args.includes('upgrade'));assert.equal(options.env.DEBIAN_FRONTEND,'noninteractive');repaired=true;return {}
  }})
  assert.deepEqual(result,{applicable:true,repaired:true});assert.equal(calls.length,3)
  assert.deepEqual(phases,['checking-runtime-dependencies','installing-runtime-dependencies','checking-runtime-dependencies'])
})

test('healthy Go and ordinary hosts never invoke apt; unknown or ABI loader errors do not authorize package replacement',async()=>{
  let calls=0
  for(const changes of [{platform:'win32'},{arch:'x64'},{uid:1000},{environment:{}}])assert.deepEqual(await __test.prepareGoLlamaSystemRuntime({...goLlamaOptions(),...changes,execute:()=>assert.fail('must not run')}),{applicable:false})
  assert.deepEqual(await __test.prepareGoLlamaSystemRuntime({...goLlamaOptions(),execute:async()=>{calls++;return {stdout:'version: b12110'}}}),{applicable:true,repaired:false});assert.equal(calls,1)
  for(const [stderr,reason] of [["libstdc++.so.6: version `GLIBCXX_3.4.33' not found",/GLIBCXX_3.4.33/],['llama-server: error while loading shared libraries: libother.so.1: cannot open shared object file',/libother.so.1/],['unknown error',/退出 127/]]){
    await assert.rejects(__test.prepareGoLlamaSystemRuntime({...goLlamaOptions(),execute:async(file)=>{assert.equal(file,'/managed/llama-server');throw Object.assign(Error('fixture'),{code:127,stderr})}}),reason)
  }
})

test('Go stale apt index refresh is bounded and followed by the same dependency and loader check',async()=>{
  const actions=[];let installed=false,attempt=0
  await __test.prepareGoLlamaSystemRuntime({...goLlamaOptions(),execute:async(file,args)=>{
    if(file==='/managed/llama-server'){actions.push('probe');if(!installed)throw missingGomp();return {}}
    if(args.includes('update')){actions.push('update');return {}}
    actions.push('install');if(++attempt===1)throw Object.assign(Error('fixture'),{code:100,stderr:'E: Unable to locate package libgomp1'})
    installed=true;return {}
  }})
  assert.deepEqual(actions,['probe','install','update','install','probe'])
})

test('Go failed package install and still missing runtime do not report repair success or loop',async()=>{
  let calls=0
  await assert.rejects(__test.prepareGoLlamaSystemRuntime({...goLlamaOptions(),execute:async(file)=>{calls++;if(file==='/managed/llama-server')throw missingGomp();throw Object.assign(Error('fixture'),{code:100,stderr:'E: Could not get lock /private/path'})}}),/系统软件包管理器正忙/);assert.equal(calls,2)
  calls=0
  await assert.rejects(__test.prepareGoLlamaSystemRuntime({...goLlamaOptions(),execute:async(file)=>{calls++;if(file==='/managed/llama-server')throw missingGomp();return {}}}),/安装后运行时仍未通过.*libgomp/);assert.equal(calls,3)
})

test('cancellation after loader probe cannot start package installation',async()=>{
  const controller=new AbortController();let calls=0
  await assert.rejects(__test.prepareGoLlamaSystemRuntime({...goLlamaOptions(),signal:controller.signal,execute:async(file)=>{assert.equal(file,'/managed/llama-server');calls++;controller.abort();throw missingGomp()}}),{name:'AbortError'});assert.equal(calls,1)
})

test('Go lazy CPU backend dependency is inspected even when server version succeeds',async()=>{
  const calls=[];let repaired=false
  const result=await __test.prepareGoLlamaSystemRuntime({...goLlamaOptions(),listEntries:async()=>[
    {name:'libggml-cpu-armv8.2.so',isFile:()=>true},{name:'libggml-vulkan.so',isFile:()=>true},{name:'libggml-cpu.so',isFile:()=>false}
  ],execute:async(file,args)=>{
    calls.push(file)
    if(file==='/usr/bin/ldd'){assert.deepEqual(args,[join('/managed','libggml-cpu-armv8.2.so')]);return {stdout:repaired?'libgomp.so.1 => /lib/libgomp.so.1 (0x100)':'\tlibgomp.so.1 => not found\n'}}
    if(file==='/usr/bin/apt-get')repaired=true
    return {}
  }})
  assert.deepEqual(result,{applicable:true,repaired:true});assert.deepEqual(calls,['/managed/llama-server','/usr/bin/ldd','/usr/bin/apt-get','/managed/llama-server','/usr/bin/ldd'])
})

test('Go manager explicit embedding/vision preparation repairs shared runtime before model acquisition; inspect and boot do not install packages',async t=>{
  // Use the existing host identity predicate, fixed manifest and production manager.
  // Only apt and the runtime process are replaced by local fixture callbacks.
  const root=await mkdtemp(join(tmpdir(),'dsh-go-model-dependency-'))
  const previous=process.env.DSH_GO_RUNTIME_ROOT;process.env.DSH_GO_RUNTIME_ROOT='/go/fixture'
  const hadUid=typeof process.getuid==='function';if(!hadUid)Object.defineProperty(process,'getuid',{value:()=>0,configurable:true,writable:true});const uid=t.mock.method(process,'getuid',()=>0);const events=[];let repaired=false
  const manager=createEmbeddingRuntimeManager({dataDir:root,platform:'linux',arch:'arm64',cpuOnly:true,logger:{warn(){}},systemRuntimeExecute:async(file,args)=>{
    if(/(?:^|[\\/])llama-server$/.test(file)){events.push('probe');if(!repaired)throw missingGomp();return {stdout:'version: b12110'}}
    assert.equal(file,'/usr/bin/apt-get');assert.equal(args.at(-1),'libgomp1');events.push('install-libgomp1');repaired=true;return {}
  },fetchImpl:async()=>{events.push('model-download');return new Response('',{status:404})}})
  try{
    const dir=manager.paths.runtimeDir,asset=__test.runtimeAsset('linux','arm64')
    await mkdir(dir,{recursive:true});await writeFile(join(dir,'llama-server'),'fixture');await writeFile(join(dir,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:'b12110',platform:'linux-arm64',binary:'llama-server',sha256:asset.sha256}))
    await manager.inspect();await manager.visionStatus();await assert.rejects(manager.start(),/模型尚未安装/);assert.deepEqual(events,[])
    await assert.rejects(manager.install(),/HTTP 404/);assert.deepEqual(events.slice(0,4),['probe','install-libgomp1','probe','model-download']);assert.equal(events.filter(e=>e==='install-libgomp1').length,1)
    events.length=0;const vision=(await manager.visionStatus()).models[0]
    await assert.rejects(manager.runVision('install',vision.id),/HTTP 404/);assert.deepEqual(events.slice(0,2),['probe','model-download']);assert.ok(!events.includes('install-libgomp1'))
  }finally{await manager.shutdown();uid.mock.restore();if(!hadUid)delete process.getuid;if(previous===undefined)delete process.env.DSH_GO_RUNTIME_ROOT;else process.env.DSH_GO_RUNTIME_ROOT=previous;await rm(root,{recursive:true,force:true})}
})


test('实际写入视觉下载残片后关闭与重启：200/416 镜像不覆盖残片，206 从原字节继续',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-vision-real-part-resume-'))
 let first,second,firstJob,secondJob
 try{
  const {LLAMA_VISION_MODELS}=await import('../lib/llama-vision-catalog.mjs'),model=LLAMA_VISION_MODELS[0],initial=Buffer.from('first-prefix'),extra=Buffer.from('-next')
  first=await preparationFixture(root,async(_url,{signal,headers})=>{
   assert.equal(headers.Range,undefined)
   return new Response(new ReadableStream({start(controller){controller.enqueue(initial);signal.addEventListener('abort',()=>controller.error(signal.reason),{once:true})}}),{status:200,headers:{'content-length':String(model.weights.bytes)}})
  })
  const part=join(first.paths.visionRoot,model.id,model.weights.file+(model.weights.partSuffix||'.part'))
  firstJob=first.runVision('install',model.id);firstJob.catch(()=>{})
  const deadline=Date.now()+5000
  while((await readFile(part).catch(()=>Buffer.alloc(0))).length!==initial.length){if(Date.now()>deadline)throw Error('partial file was not written');await new Promise(r=>setTimeout(r,10))}
  await first.shutdown();await assert.rejects(firstJob)
  assert.deepEqual(await readFile(part),initial)
  const calls=[]
  second=await preparationFixture(root,async(url,{headers})=>{
   calls.push({url,range:headers.Range})
   if(calls.length===1)return new Response('wrong full response',{status:200})
   if(calls.length===2)return new Response(null,{status:416})
   return new Response(extra,{status:206,headers:{'content-range':`bytes ${initial.length}-${initial.length+extra.length-1}/${model.weights.bytes}`,'content-length':String(extra.length)}})
  })
  const before=await second.visionStatus();assert.equal(before.models[0].filesPresent,false);assert.equal(calls.length,0)
  secondJob=second.resumeVisionInstall();assert.ok(secondJob)
  await assert.rejects(secondJob,/未覆盖完整文件/)
  assert.deepEqual(calls.map(c=>c.range),Array(3).fill(`bytes=${initial.length}-`))
  assert.deepEqual(await readFile(part),Buffer.concat([initial,extra]));assert.equal(before.models[0].retainedBytes,initial.length)
  const state=await second.visionStatus();assert.equal(state.models[0].retainedBytes,initial.length+extra.length);assert.equal(state.models[0].filesPresent,false);assert.equal(state.models[0].result,null)
 }finally{await first?.shutdown();await second?.shutdown();await rm(root,{recursive:true,force:true})}
})

test('所有下载源拒绝续传时保留原视觉残片；再次主动下载仍从相同偏移开始',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-vision-no-range-'))
 let manager
 try{
  const {LLAMA_VISION_MODELS}=await import('../lib/llama-vision-catalog.mjs'),model=LLAMA_VISION_MODELS[0],calls=[]
  manager=await preparationFixture(root,async(_url,{headers})=>{calls.push(headers.Range);return calls.length%2?new Response('different bytes',{status:200}):new Response(null,{status:416})})
  const dir=join(manager.paths.visionRoot,model.id),part=join(dir,model.weights.file+(model.weights.partSuffix||'.part'));await mkdir(dir,{recursive:true});await writeFile(part,'keep-prefix')
  for(let i=0;i<2;i++){
   await assert.rejects(manager.runVision('install',model.id),/已保留残片/)
   assert.equal(await readFile(part,'utf8'),'keep-prefix');assert.equal((await manager.visionStatus()).models[0].retainedBytes,11)
  }
  assert.deepEqual(calls,Array(6).fill('bytes=11-'))
  assert.equal(manager.resumeVisionInstall(),null,'ordinary failure must not trigger a boot retry loop')
 }finally{await manager?.shutdown();await rm(root,{recursive:true,force:true})}
})


test('视觉下载网络失败保留残片和具体网络代码，不显示底层地址',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-vision-network-receipt-'));let manager
 try{
  const {LLAMA_VISION_MODELS}=await import('../lib/llama-vision-catalog.mjs'),model=LLAMA_VISION_MODELS[0],calls=[]
  manager=await preparationFixture(root,async(_url,{headers})=>{calls.push(headers.Range);throw new TypeError('fetch failed',{cause:Object.assign(Error('private proxy address and path'),{code:'ENOTFOUND'})})})
  const dir=join(manager.paths.visionRoot,model.id),part=join(dir,model.weights.file+(model.weights.partSuffix||'.part'));await mkdir(dir,{recursive:true});await writeFile(part,'saved-prefix')
  await assert.rejects(manager.runVision('install',model.id),/DNS 解析失败：ENOTFOUND/)
  const state=await manager.visionStatus();assert.match(state.progress.lastError,/ENOTFOUND/);assert.doesNotMatch(state.progress.lastError,/private proxy/)
  assert.equal(state.models[0].retainedBytes,12);assert.equal(await readFile(part,'utf8'),'saved-prefix');assert.deepEqual(calls,Array(6).fill('bytes=12-'))
 }finally{await manager?.shutdown();await rm(root,{recursive:true,force:true})}
})


test('固定视觉权重拒绝已知大小不符的镜像，不写残片且保留换源原因',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-vision-wrong-length-'));let manager,part,cancelled=false
 try{
  const {LLAMA_VISION_MODELS}=await import('../lib/llama-vision-catalog.mjs'),model=LLAMA_VISION_MODELS[0],calls=[],prefix=Buffer.from('valid-prefix')
  manager=await preparationFixture(root,async(url,{headers})=>{
   calls.push({url,range:headers.Range})
   if(calls.length===1)return new Response(new ReadableStream({start(c){c.enqueue(Buffer.from('wrong'))},cancel(){cancelled=true}}),{headers:{'content-length':String(model.weights.bytes+32)}})
   if(calls.length===2){
    assert.equal(cancelled,true);await assert.rejects(readFile(part),{code:'ENOENT'})
    const {progress}=await manager.visionStatus();assert.match(progress.lastError,/modelscope.cn.*固定版本不匹配/);assert.equal(progress.modelDownloadedBytes,0)
    return new Response(prefix,{headers:{'content-length':String(model.weights.bytes)}})
   }
   assert.equal(headers.Range,`bytes=${prefix.length}-`);assert.deepEqual(await readFile(part),prefix)
   throw new TypeError('fetch failed')
  })
  part=join(manager.paths.visionRoot,model.id,model.weights.file+(model.weights.partSuffix||'.part'))
  await assert.rejects(manager.runVision('install',model.id),/fetch failed/)
  assert.equal(calls.length,5,'已证明不符的完整文件来源不参与原第二轮重试')
  assert.equal(calls.filter(c=>c.url.includes('modelscope.cn')).length,1)
  assert.equal(calls[1].range,undefined);assert.deepEqual(await readFile(part),prefix)
  assert.equal((await manager.visionStatus()).progress.modelDownloadedBytes,prefix.length)
 }finally{await manager?.shutdown();await rm(root,{recursive:true,force:true})}
})

test('视觉 206 响应超过声明范围时回滚本次字节，下一来源继续原偏移',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-vision-rollback-range-'));let manager
 try{
  const {LLAMA_VISION_MODELS}=await import('../lib/llama-vision-catalog.mjs'),model=LLAMA_VISION_MODELS[0],calls=[]
  manager=await preparationFixture(root,async(_url,{headers})=>{
   calls.push(headers.Range)
   if(calls.length===1)return new Response(new ReadableStream({start(c){c.enqueue(Buffer.from('x'));c.enqueue(Buffer.from('y'));c.enqueue(Buffer.from('z'));c.close()}}),{status:206,headers:{'content-range':`bytes 3-4/${model.weights.bytes}`,'content-length':'2'}})
   assert.equal(await readFile(part,'utf8'),'abc')
   const {progress}=await manager.visionStatus();assert.equal(progress.modelDownloadedBytes,3);assert.match(progress.lastError,/超过预期大小/)
   return new Response(null,{status:416})
  })
  const dir=join(manager.paths.visionRoot,model.id),part=join(dir,model.weights.file+(model.weights.partSuffix||'.part'));await mkdir(dir,{recursive:true});await writeFile(part,'abc')
  await assert.rejects(manager.runVision('install',model.id),/已保留残片/)
  assert.deepEqual(calls,Array(3).fill('bytes=3-'));assert.equal(await readFile(part,'utf8'),'abc')
 }finally{await manager?.shutdown();await rm(root,{recursive:true,force:true})}
})

test('固定资产完整摘要验证失败不能覆盖已存在文件，匹配后才发布',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dsh-vision-publish-digest-'))
 try{
  const part=join(root,'asset.part'),target=join(root,'asset'),good=Buffer.from('valid'),bad=Buffer.from('wrong'),events=[]
  const sha256=createHash('sha256').update(good).digest('hex'),opts={sha256,downloaded:good.length,total:good.length,label:'fixture',append:true,guard:()=>{},report:p=>events.push(p)}
  await writeFile(target,'previous');await writeFile(part,bad)
  await assert.rejects(__test.publishDownloadedPart(part,target,opts),{code:'MODEL_ASSET_HASH_MISMATCH',resumed:true})
  assert.equal(await readFile(target,'utf8'),'previous');await assert.rejects(readFile(part),{code:'ENOENT'})
  assert.equal(events[0].phase,'verifying-assets');assert.equal(events[0].downloadedBytes,good.length);assert.ok(events.every(p=>p.percent!==100))
  await writeFile(part,good);assert.deepEqual(await __test.publishDownloadedPart(part,target,opts),{bytes:good.length,sha256})
  assert.deepEqual(await readFile(target),good);assert.equal(events.at(-1).percent,100);assert.equal(events.at(-1).lastError,'')
 }finally{await rm(root,{recursive:true,force:true})}
})

test('ModelScope resolver checks full hash and exact file path, rejects unknown commits and honours cancellation',async()=>{
 const asset=FIXTURE_MODELS[0].weights,repo=FIXTURE_MODELS[0].repo,seen=[]
 const row={Path:asset.file,Size:asset.bytes,Sha256:asset.sha256,Revision:FIXTURE_COMMIT}
 const fetchImpl=async url=>{seen.push(url);return Response.json({Code:200,Data:url.includes('/commits?')?{Commit:[{Id:'https://example.invalid/evil'},{Id:'master'}]}:{Files:[{...row,Path:'other/'+asset.file},{...row,Sha256:'0'.repeat(64)},{...row,Revision:'master'}]}})}
 assert.equal(await __test.resolveModelScopeSource({repo,asset,fetchImpl}),null);assert.equal(seen.length,2);assert.ok(seen.every(url=>url.startsWith('https://www.modelscope.cn/api/v1/models/')))
 assert.equal(await __test.resolveModelScopeSource({repo,asset,fetchImpl:async()=>new Response('oops',{status:503})}),null)
 assert.equal(await __test.resolveModelScopeSource({repo,asset,fetchImpl:async()=>new Response('x'.repeat(2*1024*1024+1))}),null)
 const abort=new AbortController();let attempted=false
 await assert.rejects(__test.resolveModelScopeSource({repo,asset,signal:abort.signal,fetchImpl:async()=>{attempted=true;abort.abort();throw abort.signal.reason}}),{name:'AbortError'});assert.equal(attempted,true)
})


test('Runtime reuses the existing content-addressed mirror and falls back to the fixed official asset',async t=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-runtime-mirror-'))
  const vars=['DSH_EMBEDDING_RUNTIME_MIRROR_BASE','DSH_MODEL_ASSET_MIRROR_BASE']
  const prior=vars.map(key=>process.env[key]);t.after(async()=>{
    vars.forEach((key,i)=>{if(prior[i]===undefined)delete process.env[key];else process.env[key]=prior[i]})
    await rm(root,{recursive:true,force:true})
  })
  const asset=__test.runtimeAsset('win32','x64')
  process.env.DSH_EMBEDDING_RUNTIME_MIRROR_BASE='https://runtime.example/assets'
  process.env.DSH_MODEL_ASSET_MIRROR_BASE='https://mirror.example/assets'
  const calls=[]
  const manager=createRealManager({dataDir:root,packageRoot:join(root,'unbundled'),platform:'win32',arch:'x64',cpuOnly:true,logger:{warn(){}},fetchImpl:async url=>{
    calls.push(url);return new Response(null,{status:404})
  }})
  await assert.rejects(manager.install(),/HTTP 404/)
  assert.deepEqual(calls,[`https://runtime.example/assets/${asset.file}`,`https://mirror.example/assets/${asset.sha256}/${asset.file}`,`https://www.modelscope.cn/models/minedalang/dsh-dafeiyu-runtime/resolve/master/${asset.file}`,asset.url])
  calls.length=0;delete process.env.DSH_EMBEDDING_RUNTIME_MIRROR_BASE
  process.env.DSH_MODEL_ASSET_MIRROR_BASE='http://mirror.example/assets'
  await assert.rejects(manager.install(),/HTTP 404/)
  assert.deepEqual(calls,[`https://www.modelscope.cn/models/minedalang/dsh-dafeiyu-runtime/resolve/master/${asset.file}`,asset.url])
})


test('Runtime retries a corrupt resumed archive from byte zero once, logs only source origin',async t=>{
  const root=await mkdtemp(join(tmpdir(),'dsh-runtime-resume-mirror-'))
  const vars=['DSH_EMBEDDING_RUNTIME_MIRROR_BASE','DSH_MODEL_ASSET_MIRROR_BASE']
  const prior=vars.map(key=>process.env[key]);t.after(async()=>{
    vars.forEach((key,i)=>{if(prior[i]===undefined)delete process.env[key];else process.env[key]=prior[i]})
    await rm(root,{recursive:true,force:true})
  })
  process.env.DSH_EMBEDDING_RUNTIME_MIRROR_BASE='https://runtime.example/private-path'
  delete process.env.DSH_MODEL_ASSET_MIRROR_BASE
  const asset=__test.runtimeAsset('win32','x64'),calls=[],messages=[]
  const manager=createRealManager({dataDir:root,packageRoot:join(root,'unbundled'),platform:'win32',arch:'x64',cpuOnly:true,logger:{warn:m=>messages.push(m)},fetchImpl:async(url,{headers})=>{
    calls.push({url,range:headers.Range})
    if(calls.length===1)return new Response('new',{status:206,headers:{'content-range':'bytes 3-5/6','content-length':'3'}})
    return new Response(null,{status:404})
  }})
  await mkdir(manager.paths.root,{recursive:true});const part=join(manager.paths.root,`runtime-${asset.file}.part`)
  await writeFile(part,'old')
  await assert.rejects(manager.install(),/HTTP 404/)
  assert.deepEqual(calls,[{url:`https://runtime.example/private-path/${asset.file}`,range:'bytes=3-'},{url:`https://runtime.example/private-path/${asset.file}`,range:undefined},{url:`https://www.modelscope.cn/models/minedalang/dsh-dafeiyu-runtime/resolve/master/${asset.file}`,range:undefined},{url:asset.url,range:undefined}])
  assert.ok(messages.some(m=>m.includes('下载尝试：https://runtime.example')))
  assert.ok(messages.every(m=>!m.includes('private-path')&&!m.includes('下载完成')))
  await assert.rejects(readFile(part),{code:'ENOENT'})
})

test('Verified ModelScope Runtime mirror is scoped to the pinned Windows x64 CPU and Vulkan assets',()=>{
  const base='https://www.modelscope.cn/models/minedalang/dsh-dafeiyu-runtime/resolve/master'
  for(const asset of [__test.runtimeAsset('win32','x64'),__test.visionGpuAsset('win32','x64')]){
    assert.deepEqual(__test.runtimeDownloadUrls(asset,{}),[`${base}/${asset.file}`,asset.url])
    assert.deepEqual(__test.runtimeDownloadUrls(asset,{DSH_EMBEDDING_RUNTIME_MIRROR_BASE:base}),[`${base}/${asset.file}`,asset.url])
    assert.deepEqual(__test.runtimeDownloadUrls({...asset,sha256:'0'.repeat(64)},{}),[asset.url])
  }
  for(const asset of [__test.runtimeAsset('win32','arm64'),__test.visionGpuAsset('win32','arm64'),__test.runtimeAsset('linux','x64'),__test.visionGpuAsset('linux','x64'),__test.runtimeAsset('darwin','arm64')]){
    assert.deepEqual(__test.runtimeDownloadUrls(asset,{}),[asset.url])
  }
})


test('reusing a verified live embedding process settles the install phase without launching another child',async()=>{
 const {readFileSync}=await import('node:fs');const {runInNewContext}=await import('node:vm')
 const source=readFileSync(new URL('../lib/embedding-runtime-manager.mjs',import.meta.url),'utf8');const a=source.indexOf('  async function startInternal('),b=source.indexOf('    if(child||session)await stopAndWait()',a);assert.ok(a>=0&&b>a)
 const progress={phase:'starting-runtime'};const context={binding:null,child:{exitCode:null},ready:true,MODEL:__test.MODEL,modelAssetStatus:()=>({installed:true}),touch:fields=>Object.assign(progress,fields),status:()=>({...progress})}
 const run=runInNewContext(source.slice(a,b)+'\nthrow Error("unexpected new launch")\n}; startInternal',context)
 const result=await run();assert.equal(result.phase,'ready');assert.equal(result.percent,100);assert.equal(result.lastError,'')
})

test('DSHM only uses host-provided native runtime and does not remove it with model assets',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dshm-host-models-'))
 try{
  const runtime=join(root,'host-llama-server')
  await writeFile(runtime,'host-owned fixture')
  const dataDir=join(root,'data');await mkdir(dataDir)
  const options={dataDir,platform:'linux',arch:'arm64',hostOnly:true,cpuOnly:true,fetchImpl:async()=>{assert.fail('unexpected desktop runtime fetch')}}
  const unavailable=createRealManager(options)
  assert.equal((await unavailable.inspect()).supported,false)
  const manager=createRealManager({...options,hostRuntime:runtime})
  const status=await manager.inspect()
  assert.equal(status.supported,true);assert.equal(status.runtime.source,'dshm-host')
  assert.equal(status.runtime.installed,true);assert.equal(status.server.ready,false)
  await manager.removeAssets()
  assert.equal(await readFile(runtime,'utf8'),'host-owned fixture')
 }finally{await rm(root,{recursive:true,force:true})}
})

test('host-only fixed embedding download reaches HF CDN without publishing incomplete weight',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dshm-weight-'))
 const runtime=join(root,'llama-server')
 await writeFile(runtime,'fixture')
 const calls=[]
 const manager=createRealManager({dataDir:root,hostOnly:true,hostRuntime:runtime,platform:'ohos',arch:'arm64',
  logger:{warn(){}},fetchImpl:async(url,opts)=>{
    calls.push({url,redirect:opts.redirect})
    if(url.includes('/repo/files?'))return Response.json({Code:200,Data:{Files:[]}})
    if(url.includes('/commits?'))return Response.json({Code:200,Data:{Commit:[]}})
    if(url===__test.MODEL.url){assert.equal(opts.redirect,'manual');return new Response(null,{status:302,headers:{location:'https://cas-bridge.xethub.hf.co/weight'}})}
    if(url==='https://cas-bridge.xethub.hf.co/weight'){assert.equal(opts.redirect,'manual');return new Response('short',{headers:{'content-length':'5'}})}
    return new Response(null,{status:404})
  }})
 try{
   await assert.rejects(manager.install())
   assert.ok(calls.some(row=>row.url==='https://cas-bridge.xethub.hf.co/weight'))
   assert.equal((await manager.inspect()).model.installed,false)
 }finally{await manager.stopAndWait();await rm(root,{recursive:true,force:true})}
})
