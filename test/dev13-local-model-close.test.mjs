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

const tick=()=>new Promise(resolve=>setImmediate(resolve))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
// Isolated copy of the real manager and its dependencies. Only the pinned
// catalogue sizes and SHA-256s are substituted for small, synthetic assets.
// All production path/hash checks and lifecycle code still execute; no real
// model, network request, user state or production asset catalogue is changed.
async function fixture(t,spawnImpl){
  const dir=await mkdtemp(join(tmpdir(),'dsh-local-model-close-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const lib=join(dir,'lib')
  await cp(fileURLToPath(new URL('../lib/',import.meta.url)),lib,{recursive:true})
  const edit=async(file,replacements)=>{
    let s=await readFile(file,'utf8')
    for(const [from,to] of replacements){assert.equal(s.split(from).length,2);s=s.replace(from,to)}
    await writeFile(file,s)
  }
  const embedding=Buffer.from('fixture embedding'),weights=Buffer.from('fixture weights'),mmproj=Buffer.from('fixture projection')
  const model=getLlamaVisionModel('qwen3.5-2b'),entry=join(lib,'embedding-runtime-manager.mjs')
  await edit(entry,[[`bytes:${original.MODEL.bytes}`,`bytes:${embedding.length}`],[original.MODEL.sha256,digest(embedding)]])
  await edit(join(lib,'llama-vision-catalog.mjs'),[[`${model.weights.bytes},'${model.weights.sha256}'`,`${weights.length},'${digest(weights)}'`],[`${model.mmproj.bytes},'${model.mmproj.sha256}'`,`${mmproj.length},'${digest(mmproj)}'`]])
  const {createEmbeddingRuntimeManager}=await import(pathToFileURL(entry).href)
  const packageRoot=join(dir,'package'),dataDir=join(dir,'state'),bundle=join(packageRoot,'vendor','embedding-runtime','linux-x64')
  await mkdir(bundle,{recursive:true});await writeFile(join(bundle,'llama-server'),'fixture runtime')
  await writeFile(join(bundle,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:original.RUNTIME.version,platform:'linux-x64',sha256:original.RUNTIME.assets['linux-x64'].sha256,binary:'llama-server'}))
  const manager=createEmbeddingRuntimeManager({dataDir,packageRoot,platform:'linux',arch:'x64',cpuOnly:true,spawnImpl,logger:{warn(){},info(){}},fetchImpl:async(url,options)=>{
    assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\//)
    if(url.endsWith('/health'))return Response.json({status:'ok'})
    if(url.endsWith('/v1/embeddings'))return Response.json({data:JSON.parse(options.body).input.map((_,index)=>({index,embedding:Array(original.MODEL.dimension).fill(0.1)}))})
    assert.fail('unexpected runtime request')
  }})
  await mkdir(manager.paths.modelRoot,{recursive:true});await writeFile(manager.paths.modelPath,embedding)
  const visualDir=join(manager.paths.visionRoot,model.id)
  await mkdir(visualDir,{recursive:true});await writeFile(join(visualDir,model.weights.file),weights);await writeFile(join(visualDir,model.mmproj.file),mmproj)
  return {manager,model}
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
