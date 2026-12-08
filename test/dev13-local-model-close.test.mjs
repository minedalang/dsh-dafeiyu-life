import test from 'node:test'
import assert from 'node:assert/strict'
import {cp,mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {EventEmitter,once} from 'node:events'
import {spawn} from 'node:child_process'
import {createInstanceShutdown,trackChildClose} from '../lib/instance-shutdown.mjs'
import {__test as original} from '../lib/embedding-runtime-manager.mjs'
import {getLlamaVisionModel} from '../lib/llama-vision-catalog.mjs'
import {createEmbeddingMemoryIndex} from '../lib/embedding-memory-index.mjs'

const tick=()=>new Promise(resolve=>setImmediate(resolve))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
// Isolated copy of the real manager and its dependencies. Only the pinned
// catalogue sizes and SHA-256s are substituted for small, synthetic assets.
// All production path/hash checks and lifecycle code still execute; no real
// model, network request, user state or production asset catalogue is changed.
async function fixture(t,spawnImpl,{visionFiles=true,downloadFetch,metadataFetch,runtimeFetch}={}){
  const dir=await mkdtemp(join(tmpdir(),'dsh-local-model-close-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const lib=join(dir,'lib')
  await cp(fileURLToPath(new URL('../lib/',import.meta.url)),lib,{recursive:true})
  const edit=async(file,replacements)=>{
    let s=await readFile(file,'utf8')
    for(const [from,to] of replacements){assert.equal(s.split(from).length,2);s=s.replace(from,to)}
    await writeFile(file,s)
  }
  const embedding=Buffer.from('fixture embedding'),weights=Buffer.from('fixture weights'),legacyWeights=Buffer.from('old weights'),mmproj=Buffer.from('fixture projection')
  const model=getLlamaVisionModel('qwen3.5-2b'),entry=join(lib,'embedding-runtime-manager.mjs')
  await edit(entry,[[`bytes:${original.MODEL.bytes}`,`bytes:${embedding.length}`],[original.MODEL.sha256,digest(embedding)]])
  await edit(join(lib,'llama-vision-catalog.mjs'),[[`${model.weights.bytes},'${model.weights.sha256}'`,`${weights.length},'${digest(weights)}'`],[`${model.mmproj.bytes},'${model.mmproj.sha256}'`,`${mmproj.length},'${digest(mmproj)}'`],[`${model.weights.legacy.bytes},'${model.weights.legacy.sha256}'`,`${legacyWeights.length},'${digest(legacyWeights)}'`]])
  const {createEmbeddingRuntimeManager}=await import(pathToFileURL(entry).href)
  const packageRoot=join(dir,'package'),dataDir=join(dir,'state'),bundle=join(packageRoot,'vendor','embedding-runtime','linux-x64')
  await mkdir(dataDir,{recursive:true});await mkdir(bundle,{recursive:true});await writeFile(join(bundle,'llama-server'),'fixture runtime')
  await writeFile(join(bundle,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:original.RUNTIME.version,platform:'linux-x64',sha256:original.RUNTIME.assets['linux-x64'].sha256,binary:'llama-server'}))
  const makeManager=()=>createEmbeddingRuntimeManager({dataDir,packageRoot,resumeScope:'fixed-source-test',platform:'linux',arch:'x64',cpuOnly:true,spawnImpl,logger:{warn(){},info(){}},fetchImpl:async(url,options)=>{
    if(url.startsWith('https:')&&downloadFetch){
      if(url.includes('/repo/files?')||url.includes('/commits?')){if(metadataFetch)return metadataFetch(url,options);return Response.json({Code:200,Data:{Files:[{Path:model.weights.file,Size:weights.length,Sha256:digest(weights),Revision:'a'.repeat(40)},{Path:model.mmproj.file,Size:mmproj.length,Sha256:digest(mmproj),Revision:'a'.repeat(40)}]}})}
      return downloadFetch(url,options)
    }
    assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\//)
    if(url.endsWith('/health'))return Response.json({status:'ok'})
    if(url.endsWith('/v1/embeddings'))return Response.json({data:JSON.parse(options.body).input.map((_,index)=>({index,embedding:Array(original.MODEL.dimension).fill(0.1)}))})
    if(url.endsWith('/v1/chat/completions')&&runtimeFetch)return runtimeFetch(url,options)
    assert.fail('unexpected runtime request')
  }})
  const manager=makeManager()
  await mkdir(manager.paths.modelRoot,{recursive:true});await writeFile(manager.paths.modelPath,embedding)
  const visualDir=join(manager.paths.visionRoot,model.id)
  await mkdir(visualDir,{recursive:true});if(visionFiles){await writeFile(join(visualDir,model.weights.file),weights);await writeFile(join(visualDir,model.mmproj.file),mmproj)}
  return {manager,makeManager,model,visualDir,weights,legacyWeights,mmproj,dataDir}
}
function childFixture(){
  const proc=new EventEmitter();proc.pid=12345;proc.exitCode=null;proc.signalCode=null;proc.kills=[]
  proc.exit=()=>{proc.exitCode=0;proc.emit('exit',0,null)}
  proc.close=()=>proc.emit('close',proc.exitCode,proc.signalCode)
  proc.kill=signal=>{proc.kills.push(signal);proc.exit();return true}
  return proc
}

test('semantic exit invalidates readiness but actual manager waits for close before shutdown releases host',async t=>{
  const proc=childFixture(),{manager}=await fixture(t,()=>proc)
  try{
    await manager.start();assert.equal(manager.status().server.ready,true)
    let released=0,settled=false
    const host=createInstanceShutdown(()=>{released++;return true})
    host.register('embedding-runtime',()=>manager.shutdown().then(()=>true));host.seal()
    const stopping=host.stop().then(result=>{settled=true;return result})
    await tick();await tick()
    assert.equal(manager.status().server.ready,false)
    assert.equal(manager.status().server.running,false)
    assert.equal(released,0);assert.equal(settled,false,'exit without close is not a host release receipt')
    proc.close();assert.deepEqual(await stopping,{released:true,reason:'released'});assert.equal(released,1)
  }finally{proc.close();await manager.shutdown().catch(()=>{})}
})

test('semantic kill error and exit cannot settle model removal before owned pipes close',async t=>{
  const proc=childFixture(),{manager}=await fixture(t,()=>proc)
  proc.kill=signal=>{proc.kills.push(signal);if(signal==='SIGTERM')proc.emit('error',Object.assign(Error('kill failed'),{code:'EPERM'}));else proc.exit();return false}
  try{
    await manager.start()
    let settled=false
    const stopping=manager.stopAndWait({timeoutMs:20}).then(()=>{settled=true})
    await new Promise(resolve=>setTimeout(resolve,80))
    assert.deepEqual(proc.kills,['SIGTERM','SIGKILL']);assert.equal(settled,false)
    assert.equal(manager.status().server.ready,false)
    proc.close();await stopping;assert.equal(settled,true)
  }finally{proc.close();await manager.shutdown().catch(()=>{})}
})

test('vision job rejected with unconfirmed child close cannot release the existing host shutdown lock',async t=>{
  // Failed spawn without the required close event; original two-second
  // cleanup window remains in force. No actual subprocess is created here.
  const proc=childFixture();delete proc.pid
  const {manager,model}=await fixture(t,()=>{queueMicrotask(()=>proc.emit('error',Error('fixture spawn failure')));return proc})
  try{
    await assert.rejects(manager.withVisionRuntime(model.id,()=>assert.fail('consumer must not execute')),e=>e.code==='vision-native-close-unconfirmed')
    const {busy,productionBusy,visionBusy}=await manager.visionStatus()
    const cancelled=manager.cancelVision({allowProduction:false})
    assert.throws(()=>manager.runVision('verify',model.id),/正在安装或测试/)
    let released=0
    const host=createInstanceShutdown(()=>{released++;return true})
    host.register('embedding-runtime',()=>manager.shutdown().then(()=>true));host.seal()
    const result=await host.stop()
    assert.deepEqual({busy,productionBusy,visionBusy,cancelled,result,released},{busy:true,productionBusy:true,visionBusy:false,cancelled:false,result:{released:false,reason:'stop-unconfirmed',failed:['embedding-runtime']},released:0})
  }finally{proc.close();await manager.shutdown().catch(()=>{})}
})

test('confirmed visual close preserves successful read and permits normal host shutdown',async t=>{
  const proc=childFixture(),{manager,model}=await fixture(t,()=>proc)
  proc.kill=signal=>{proc.kills.push(signal);proc.exit();queueMicrotask(()=>proc.close());return true}
  try{
    assert.equal(await manager.withVisionRuntime(model.id,()=>42),42)
    assert.equal((await manager.visionStatus()).busy,false)
    await manager.shutdown()
    assert.deepEqual(proc.kills,['SIGTERM'])
  }finally{proc.close();await manager.shutdown().catch(()=>{})}
})

test('shared llama close helper confirms actual OS child close',async t=>{
  const {stopLlamaChild}=await import('../lib/llama-vision-experiment.mjs')
  const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true})
  const receipt=trackChildClose(child)
  t.after(async()=>{if(!receipt.isClosed()){child.kill();await receipt.done}})
  await once(child,'spawn');assert.equal(receipt.isClosed(),false)
  assert.equal(await stopLlamaChild(receipt),true);assert.equal(receipt.isClosed(),true)
})


test('revised 2B weight downloads from the existing domestic source, uses only its own partial bytes and publishes the pinned pair',async t=>{
  const pin=getLlamaVisionModel('qwen3.5-2b');assert.equal(pin.weights.bytes,1280835840);assert.equal(pin.weights.legacy.bytes,1280835808);assert.equal(pin.revision,'802854bfd388ed92748de119df31327962811548')
  const calls=[]
  const {manager,model,visualDir,weights,legacyWeights,mmproj}=await fixture(t,()=>assert.fail('install must not spawn'),{visionFiles:false,downloadFetch:(url,{headers})=>{
    calls.push({url,range:headers.Range})
    if(url.endsWith(model.weights.file))return new Response(weights.subarray(3),{status:206,headers:{'content-range':`bytes 3-${weights.length-1}/${weights.length}`,'content-length':String(weights.length-3)}})
    assert.ok(url.endsWith(model.mmproj.file));return new Response(mmproj,{headers:{'content-length':String(mmproj.length)}})
  }})
  const target=join(visualDir,model.weights.file),legacyPart=target+'.part',newPart=target+model.weights.partSuffix
  try{
    await writeFile(legacyPart,legacyWeights.subarray(0,4));await writeFile(newPart,weights.subarray(0,3))
    await manager.runVision('install',model.id)
    assert.deepEqual(calls.map(x=>[new URL(x.url).hostname,x.range]),[['www.modelscope.cn','bytes=3-'],['www.modelscope.cn',undefined]])
    assert.deepEqual(await readFile(target),weights);assert.deepEqual(await readFile(legacyPart),legacyWeights.subarray(0,4));await assert.rejects(readFile(newPart),{code:'ENOENT'})
    const state=await manager.visionStatus();assert.equal(state.models[0].filesPresent,true);assert.equal(state.progress.modelDownloadedBytes,weights.length+mmproj.length);assert.equal(state.progress.modelTotalBytes,weights.length+mmproj.length)
    await manager.removeVisionAssets(model.id);await assert.rejects(readFile(legacyPart),{code:'ENOENT'});await assert.rejects(readFile(target),{code:'ENOENT'})
  }finally{await manager.shutdown()}
})

test('legacy 2B complete partial is recovered offline; verified legacy install stays usable and bad digest is rejected',async t=>{
  const proc=childFixture();proc.kill=()=>{proc.exit();queueMicrotask(()=>proc.close());return true}
  const {manager,model,visualDir,legacyWeights,mmproj}=await fixture(t,()=>proc,{visionFiles:false,downloadFetch:()=>assert.fail('known complete old files require no download')})
  const target=join(visualDir,model.weights.file)
  try{
    await writeFile(target+'.part',legacyWeights);await writeFile(join(visualDir,model.mmproj.file),mmproj)
    await manager.runVision('install',model.id)
    assert.deepEqual(await readFile(target),legacyWeights);await assert.rejects(readFile(target+'.part'),{code:'ENOENT'})
    const state=await manager.visionStatus();assert.equal(state.models[0].filesPresent,true);assert.equal(state.models[0].retainedBytes,legacyWeights.length+mmproj.length);assert.equal(state.progress.modelTotalBytes,legacyWeights.length+mmproj.length)
    assert.equal(await manager.withVisionRuntime(model.id,()=>42),42)
    await writeFile(target,Buffer.alloc(legacyWeights.length,0x61));await assert.rejects(manager.withVisionRuntime(model.id,()=>assert.fail('bad digest')),e=>e.code==='vision-native-assets-invalid')
  }finally{proc.close();await manager.shutdown().catch(()=>{})}
})

test('native import checks each complete known 2B version and never accepts matching size alone',async t=>{
  const {Readable}=await import('node:stream')
  const {manager,model,visualDir,weights,legacyWeights}=await fixture(t,()=>assert.fail('import must not spawn'),{visionFiles:false})
  const target=join(visualDir,model.weights.file)
  try{
    for(const data of [legacyWeights,weights,legacyWeights]){
      const result=await manager.importVisionModel(model.id,'weights',Readable.from([data]),{contentLength:data.length});assert.equal(result.sha256,digest(data));assert.deepEqual(await readFile(target),data)
    }
    await assert.rejects(manager.importVisionModel(model.id,'weights',Readable.from([Buffer.alloc(weights.length)]),{contentLength:weights.length}),/SHA-256/)
    assert.deepEqual(await readFile(target),legacyWeights)
  }finally{await manager.shutdown()}
})


test('upstream same-size replacement selects historical digest and a persisted fixed commit resumes after metadata outage',async t=>{
  const old='b'.repeat(40),latest='c'.repeat(40),metadata=[],transfers=[];let offline=false
  const {manager,makeManager,model,visualDir,weights,mmproj}=await fixture(t,()=>assert.fail('no spawn'),{
    visionFiles:false,
    metadataFetch:(url,options)=>{
      assert.equal(options.redirect,'error');metadata.push(url)
      if(offline)throw new TypeError('fetch failed')
      const u=new URL(url);if(u.pathname.endsWith('/commits'))return Response.json({Code:200,Data:{Commit:[{Id:latest},{Id:old}]}})
      const rev=u.searchParams.get('Revision'),sha=rev===old?digest(weights):digest(Buffer.alloc(weights.length,0x7a))
      return Response.json({Code:200,Data:{Files:[{Path:model.weights.file,Size:weights.length,Sha256:sha,Revision:rev==='master'?latest:rev}]}})
    },
    downloadFetch:(url,{signal,headers})=>{
      const u=new URL(url);assert.equal(u.searchParams.get('Revision'),old);assert.equal(u.searchParams.get('FilePath'),model.weights.file)
      transfers.push({url,range:headers.Range})
      if(!offline)return new Response(new ReadableStream({start(c){c.enqueue(weights.subarray(0,5));signal.addEventListener('abort',()=>c.error(signal.reason),{once:true})}}),{headers:{'content-length':String(weights.length)}})
      assert.equal(headers.Range,'bytes=5-');return new Response(weights.subarray(5),{status:206,headers:{'content-range':`bytes 5-${weights.length-1}/${weights.length}`,'content-length':String(weights.length-5)}})
    }
  })
  let second
  const target=join(visualDir,model.weights.file),part=target+model.weights.partSuffix
  try{
    await writeFile(join(visualDir,model.mmproj.file),mmproj)
    const job=manager.runVision('install',model.id);job.catch(()=>{})
    const deadline=Date.now()+5000
    while((await readFile(part).catch(()=>Buffer.alloc(0))).length!==5){assert.ok(Date.now()<deadline,'must write initial prefix');await new Promise(r=>setTimeout(r,10))}
    assert.equal(metadata.length,4);assert.equal(transfers.length,1)
    assert.equal(await readFile(join(manager.paths.root,`modelscope-${digest(weights)}.revision`),'utf8'),old)
    await manager.shutdown();await assert.rejects(job);offline=true
    const before=metadata.length;second=makeManager();const resumed=second.resumeVisionInstall();assert.ok(resumed);await resumed
    assert.equal(metadata.length,before,'cached commit works without requesting metadata');assert.equal(transfers.length,2)
    assert.deepEqual(await readFile(target),weights);assert.equal((await second.visionStatus()).models[0].filesPresent,true)
  }finally{await manager.shutdown();await second?.shutdown()}
})

test('missing or changed domestic files never fetch master; fixed HF fallback installs the verified pair',async t=>{
  const transfers=[];let metadata=0
  const {manager,model,visualDir,weights,mmproj}=await fixture(t,()=>assert.fail('no spawn'),{
    visionFiles:false,metadataFetch:(url)=>{metadata++;return Response.json({Code:200,Data:new URL(url).pathname.endsWith('/commits')?{Commit:[{Id:'d'.repeat(40)}]}:{Files:[{Path:model.weights.file,Size:weights.length,Sha256:'0'.repeat(64),Revision:'d'.repeat(40)}]}})},
    downloadFetch:(url)=>{transfers.push(url);assert.match(url,/^https:\/\/hf-mirror\.com\//);assert.ok(url.includes('/resolve/'+model.revision+'/'));const data=url.endsWith(model.weights.file)?weights:mmproj;return new Response(data,{headers:{'content-length':String(data.length)}})}
  })
  try{await manager.runVision('install',model.id);assert.equal(metadata,6);assert.equal(transfers.length,2);assert.deepEqual(await readFile(join(visualDir,model.weights.file)),weights);assert.deepEqual(await readFile(join(visualDir,model.mmproj.file)),mmproj)}finally{await manager.shutdown()}
})

test('old unverified partial digest failure retries the same pinned source once, then publishes the exact asset',async t=>{
  const calls=[]
  const {manager,model,visualDir,weights,mmproj}=await fixture(t,()=>assert.fail('no spawn'),{visionFiles:false,downloadFetch:(url,{headers})=>{
    assert.match(url,/^https:\/\/www\.modelscope\.cn\//);assert.equal(new URL(url).searchParams.get('Revision'),'a'.repeat(40));calls.push(headers.Range)
    if(headers.Range)return new Response(weights.subarray(3),{status:206,headers:{'content-range':`bytes 3-${weights.length-1}/${weights.length}`,'content-length':String(weights.length-3)}})
    return new Response(weights,{headers:{'content-length':String(weights.length)}})
  }})
  try{await writeFile(join(visualDir,model.mmproj.file),mmproj);await writeFile(join(visualDir,model.weights.file+model.weights.partSuffix),'xxx');await manager.runVision('install',model.id);assert.deepEqual(calls,['bytes=3-',undefined]);assert.deepEqual(await readFile(join(visualDir,model.weights.file)),weights)}finally{await manager.shutdown()}
})

test('cached commit unavailable rediscovery does not replace the locked digest; stable content-addressed mirror path is explicit',async t=>{
  const calls=[],old='a'.repeat(40),replacement='e'.repeat(40)
  const {manager,model,visualDir,weights,mmproj}=await fixture(t,()=>assert.fail('no spawn'),{visionFiles:false,
    metadataFetch:()=>Response.json({Code:200,Data:{Files:[{Path:model.weights.file,Size:weights.length,Sha256:digest(weights),Revision:replacement}]}}),
    downloadFetch:(url)=>{const u=new URL(url);const rev=u.searchParams.get('Revision');calls.push(rev);if(rev===old)return new Response(null,{status:404});assert.equal(rev,replacement);return new Response(weights,{headers:{'content-length':String(weights.length)}})}
  })
  try{await writeFile(join(visualDir,model.mmproj.file),mmproj);const cache=join(manager.paths.root,`modelscope-${digest(weights)}.revision`);await mkdir(manager.paths.root,{recursive:true});await writeFile(cache,old);await manager.runVision('install',model.id);assert.deepEqual(calls,[old,replacement]);assert.equal(await readFile(cache,'utf8'),replacement);assert.deepEqual(await readFile(join(visualDir,model.weights.file)),weights)
  assert.equal(original.contentAddressedModelUrl({file:model.weights.file,sha256:digest(weights)},'https://mirror.example/models/'),`https://mirror.example/models/${digest(weights)}/${model.weights.file}`)
  assert.equal(original.contentAddressedModelUrl(model.weights,'http://mirror.example'),null);assert.equal(original.contentAddressedModelUrl(model.weights,'https://user:secret@mirror.example'),null)
  }finally{await manager.shutdown()}
})


test('trusted upstream fallback requires failed pin and explicit revision, preserves fixed files and only activates after manual review',async t=>{
  const rev='b'.repeat(40),candidateWeights=Buffer.from('new upstream weight'),candidateProj=Buffer.from('new upstream projection'),calls=[],spawnArgs=[]
  const {manager,makeManager,model,visualDir,weights,mmproj,dataDir}=await fixture(t,(_bin,args)=>{spawnArgs.push(args);const proc=childFixture();proc.kill=()=>{proc.exit();queueMicrotask(()=>proc.close());return true};return proc},{visionFiles:false,
    runtimeFetch:()=>Response.json({choices:[{message:{content:'fixture picture answer'},finish_reason:'stop'}]}),
    metadataFetch:()=>Response.json({Code:200,Data:{Files:[]}}),
    downloadFetch:(url)=>{calls.push(url);if(url.includes('/api/models/'))return Response.json({id:model.repo,sha:rev,siblings:[{rfilename:model.weights.file,lfs:{size:candidateWeights.length,sha256:digest(candidateWeights)}},{rfilename:model.mmproj.file,lfs:{size:candidateProj.length,sha256:digest(candidateProj)}}]});if(url.includes('/resolve/'+rev+'/')){const b=url.endsWith(model.weights.file)?candidateWeights:candidateProj;return new Response(b,{headers:{'content-length':String(b.length)}})}return new Response('',{status:404})}})
  try{
    const embeddingBefore=await readFile(manager.paths.modelPath)
    await manager.start()
    const index=createEmbeddingMemoryIndex({dataDir,provider:manager})
    const corpus=[{id:'memory:keep',text:'保留已有记忆向量'}]
    assert.equal((await index.rebuild(corpus)).ok,true)
    const indexDir=join(dataDir,'embedding-memory-index'),manifestPath=join(indexDir,'manifest.json'),manifestBefore=await readFile(manifestPath),vectorPath=join(indexDir,JSON.parse(manifestBefore).vectorFile),vectorsBefore=await readFile(vectorPath)
    await manager.stopAndWait()
    await assert.rejects(manager.discoverVisionFallback(model.id),/固定版本/);assert.equal(calls.length,0)
    await assert.rejects(manager.runVision('install',model.id));assert.equal((await manager.visionStatus()).models[0].upstreamFallbackAvailable,true)
    const offer=await manager.discoverVisionFallback(model.id);assert.equal(offer.revision,rev)
    await assert.rejects(manager.runVision('install',model.id,{upstreamRevision:'c'.repeat(40)}),/候选版本已变化/)
    await manager.runVision('install',model.id,{upstreamRevision:rev})
    const cand=join(visualDir,'upstream-'+rev,model.weights.file)
    assert.deepEqual(await readFile(cand),candidateWeights)
    assert.equal((await manager.visionStatus()).models[0].productionReady,false)
    await assert.rejects(manager.withVisionRuntime(model.id,()=>assert.fail('unapproved candidate executed')),e=>e.code==='vision-native-assets-unavailable')
    await writeFile(join(visualDir,model.weights.file),weights);await writeFile(join(visualDir,model.mmproj.file),mmproj)
    assert.equal(await manager.withVisionRuntime(model.id,()=>42),42)
    await manager.removeVisionUpstream(model.id);assert.deepEqual(await readFile(join(visualDir,model.weights.file)),weights);await assert.rejects(readFile(cand),{code:'ENOENT'})
    const offer2=await manager.discoverVisionFallback(model.id);await manager.runVision('install',model.id,{upstreamRevision:offer2.revision})
    const result=await manager.runVision('verify',model.id);assert.equal(result.finishReason,'stop');assert.equal(result.upstreamRevision,rev)
    await assert.rejects(manager.markVisionApproved(model.id,'wrong'));await manager.markVisionApproved(model.id,result.testedAt)
    assert.equal((await manager.visionStatus()).models[0].trustedUpstream.approved,true)
    await assert.rejects(manager.removeVisionUpstream(model.id),/未认可/)
    await manager.shutdown();const restarted=makeManager()
    try{assert.equal(await restarted.withVisionRuntime(model.id,()=>42),42);assert.ok(spawnArgs.at(-1).includes(cand));assert.deepEqual(await readFile(restarted.paths.modelPath),embeddingBefore);assert.deepEqual(await readFile(manifestPath),manifestBefore);assert.deepEqual(await readFile(vectorPath),vectorsBefore);await restarted.start();const reopened=createEmbeddingMemoryIndex({dataDir,provider:restarted});assert.equal(await reopened.initialize(),true);assert.equal((await reopened.search('已有记忆',corpus,{readOnly:true,minScore:0})).items[0].id,'memory:keep');await restarted.stopAndWait();await writeFile(cand,Buffer.alloc(candidateWeights.length,1));await assert.rejects(restarted.withVisionRuntime(model.id,()=>assert.fail('corrupt model executed')),e=>e.code==='vision-native-assets-invalid')}finally{await restarted.shutdown()}
  }finally{await manager.shutdown()}
})
