import {createDshmEmbeddingSession,checkedVector} from './dshm-embedding.mjs'
import {hostFetch} from './host-network.mjs'
import {createHash, randomBytes} from 'node:crypto'
import {createReadStream,lstatSync} from 'node:fs'
import {mkdir, open, readFile, readdir, lstat, realpath, rename, rm, chmod, writeFile} from 'node:fs/promises'
import {join, dirname, relative, sep, basename, isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn as nodeSpawn, execFile as nodeExecFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createServer} from 'node:net'
import {availableParallelism} from 'node:os'
import {setTimeout as waitRetry} from 'node:timers/promises'
import {LLAMA_VISION_MODELS,getLlamaVisionModel,llamaVisionAssetUrl,runLlamaVisionImageTest,withPreferredLlamaVisionRuntime,createLlamaOffloadTracker,createLlamaLoaderDiagnostic,llamaWindowsPolicyExitReason,localLlamaEnvironment,stopLlamaChild} from './llama-vision-experiment.mjs'
import {visionAssetVersions,visionAssetSizeMatches,visionAssetMatches,visionAssetPartSuffix} from './llama-vision-catalog.mjs'
import {discoverTrustedVisionRevision,parseTrustedVisionReceipt,trustedVisionModel,trustedVisionIdentity} from './trusted-vision-revision.mjs'
import {trackChildClose} from './instance-shutdown.mjs'
import {validateLocalDataPath} from './storage-location.mjs'
import {VideoReadFailure} from './video-visual-failure.mjs'
import {createModelPreparationIntent} from './model-preparation-intent.mjs'
import {withDurableFileLockAsync} from './durable-file-lock.mjs'
import {isGoLocalEngineRuntime} from './management-host-auth.mjs'

const execFile=promisify(nodeExecFile)
const PACKAGE_ROOT=join(dirname(fileURLToPath(import.meta.url)),'..')
export const EMBEDDING_MODEL_ASSET=Object.freeze({
  id:'Qwen/Qwen3-Embedding-0.6B-GGUF',
  revision:'370f27d7550e0def9b39c1f16d3fbaa13aa67728',
  file:'Qwen3-Embedding-0.6B-Q8_0.gguf',
  bytes:639150592,
  sha256:'06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439',
  dimension:1024,
  license:'Apache-2.0',
  url:'https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/370f27d7550e0def9b39c1f16d3fbaa13aa67728/Qwen3-Embedding-0.6B-Q8_0.gguf',
})
const MODEL=EMBEDDING_MODEL_ASSET
const RUNTIME=Object.freeze({
  version:'b12110',
  release:'0.9.0',
  assets:Object.freeze({
    'win32-x64':{file:'llama-b12110-bin-win-cpu-x64.zip',sha256:'98901e327c252875accaf2d1bf364e10e868843b0b63468baad1aa945cdc5da2',maxBytes:100_000_000},
    'win32-arm64':{file:'llama-b12110-bin-win-cpu-arm64.zip',sha256:'f8d20fb07d0b499988ced8963afcd5ded2d2cdd9983b757fbc7e51c4abd722e8',maxBytes:100_000_000},
    'darwin-arm64':{file:'llama-b12110-bin-macos-arm64.tar.gz',sha256:'4f5b8de12e0b9516658ca6a5764c6ffb3d7c659c3dd538556b1413c7b4050662',maxBytes:100_000_000},
    'darwin-x64':{file:'llama-b12110-bin-macos-x64.tar.gz',sha256:'c8094268b6bf62f4998f0e45656fd9f5e2d4afb6b1cd0044d761db64be1dd47d',maxBytes:100_000_000},
    'linux-x64':{file:'llama-b12110-bin-ubuntu-x64.tar.gz',sha256:'368227edcc229be5f9bed16a2223d79b5e41d0ac2e19bcf5825e82291c060e55',maxBytes:100_000_000},
    'linux-arm64':{file:'llama-b12110-bin-ubuntu-arm64.tar.gz',sha256:'4758b51335e37b4346251f2687d64841ff1c07ecb27fc46323945bb2ec9c44d2',maxBytes:100_000_000},
  }),
})
// Same upstream b12110 release and attestation as the CPU assets.
// https://github.com/ggml-org/llama.cpp/attestations/63573996
const VISION_GPU_ASSETS=Object.freeze({
  'win32-x64':{file:'llama-b12110-bin-win-vulkan-x64.zip',sha256:'9732a5e48887ca54d0bfe4af4324dc85fd56cd8cda19b52df3542fa6ebe6874f'},
  'win32-arm64':{file:'llama-b12110-bin-win-vulkan-arm64.zip',sha256:'2be672cf538aabfc9fcb22c21648422b01d623673f15c2742bd43a9bd1a11ce2'},
  'linux-x64':{file:'llama-b12110-bin-ubuntu-vulkan-x64.tar.gz',sha256:'a5d741940956ec62e8783aee7e5a4c7c761af867d6f027c3277a51e1a3ac59b0'},
  'linux-arm64':{file:'llama-b12110-bin-ubuntu-vulkan-arm64.tar.gz',sha256:'1c68bf23d35230cc607e3d30f8d447d21fef500d9fa8d65e15520dfa3619ad73'},
})
// HF's fixed weight URL can redirect to its CDN. The no-WASM HTTP adapter
// deliberately refuses cross-origin redirects for ordinary Life requests.
// This separate GET-only path carries only Range and identity encoding; the
// caller still verifies the fixed bytes and SHA-256 before publishing.
export async function fetchPinnedHfWeight(url,{headers,signal,fetchImpl=hostFetch}={}){
  const initial=new URL(url)
  if(initial.protocol!=='https:'||initial.hostname!=='huggingface.co'||initial.username||initial.password||initial.port)
    throw Error('Invalid fixed model URL')
  const safeHeaders={'Accept-Encoding':'identity'}
  if(headers?.Range)safeHeaders.Range=headers.Range
  let next=initial
  for(let hop=0;hop<=5;hop++){
    signal?.throwIfAborted()
    const response=await fetchImpl(next.href,{method:'GET',headers:safeHeaders,redirect:'manual',signal})
    if(![301,302,303,307,308].includes(response.status))return response
    await response.body?.cancel().catch(()=>{})
    const location=response.headers.get('location')
    if(!location||hop===5)throw Error('Fixed model redirect refused')
    next=new URL(location,next)
    const host=next.hostname
    if(next.protocol!=='https:'||next.username||next.password||next.port||
       !(host==='huggingface.co'||host.endsWith('.hf.co')))
      throw Error('Fixed model redirect refused')
  }
}
const QUERY_INSTRUCTION='Given a user query, retrieve relevant personal memories, past experiences, and stable facts that answer the query.'
const clean=(value,max=2000)=>String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max)
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const isSha=value=>/^[a-f0-9]{64}$/.test(String(value||''))
// A mirror's Git history is a locator, never the authority for model bytes.
// Only the bundled catalogue decides which file is eligible for installation.
// ModelScope's SDK exposes repo/files (Path, Size, Sha256, Revision),
// commits (Data.Commit[].Id) and repo?Revision=...&FilePath=... .
const MODEL_SCOPE='https://www.modelscope.cn/api/v1/models/'
const commitId=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value)
function modelScopeFileUrl(repo,file,revision){
  return `${MODEL_SCOPE}${repo}/repo?${new URLSearchParams({Revision:revision,FilePath:file})}`
}
async function resolveModelScopeSource({repo,asset,fetchImpl,signal}){
  signal?.throwIfAborted()
  // Bound metadata lookup independently of the multi-GiB transfer. No model
  // body is fetched from master, including when the API is unavailable.
  const lookupSignal=AbortSignal.any([AbortSignal.timeout(12_000),...(signal?[signal]:[])])
  const read=async(suffix)=>{
    lookupSignal.throwIfAborted()
    const response=await fetchImpl(MODEL_SCOPE+repo+suffix,{method:'GET',redirect:'error',signal:lookupSignal,headers:{Accept:'application/json'}})
    let reader
    try{
      if(!response.ok||!response.body)return null
      reader=response.body.getReader();const chunks=[];let size=0
      while(true){lookupSignal.throwIfAborted();const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024)return null;chunks.push(Buffer.from(value))}
      const payload=JSON.parse(Buffer.concat(chunks).toString('utf8'))
      return payload?.Code===200?payload.Data:null
    }finally{if(reader){await reader.cancel().catch(()=>{});reader.releaseLock()}else await response.body?.cancel().catch(()=>{})}
  }
  const files=async revision=>{
    const data=await read(`/repo/files?${new URLSearchParams({Revision:revision,Recursive:'False'})}`)
    return Array.isArray(data?.Files)?data.Files:null
  }
  const match=rows=>rows?.find(row=>row?.Path===asset.file&&row.Size===asset.bytes&&String(row.Sha256||'').toLowerCase()===asset.sha256)
  try{
    const current=await files('master')
    if(!current)return null
    const hit=match(current)
    if(hit&&commitId(hit.Revision))return modelScopeFileUrl(repo,asset.file,hit.Revision)
    // A changed branch is not a new model release for this plugin. Find the
    // same known digest in recent history, then download by immutable commit.
    // The official HF revision remains a fallback even outside this window.
    const history=await read('/commits?Ref=master&PageNumber=1&PageSize=20')
    const revisions=[...new Set((Array.isArray(history?.Commit)?history.Commit:[]).map(row=>row?.Id).filter(commitId))].slice(0,20)
    for(const revision of revisions){
      if(match(await files(revision)))return modelScopeFileUrl(repo,asset.file,revision)
    }
    return null
  }catch(error){signal?.throwIfAborted();return null}
}
// Optional owner-operated immutable mirror, identical path scheme for all
// built-in models. The final digest check is unchanged; no network-provided
// catalogue or external URL is allowed to select a different model.
function contentAddressedModelUrl(asset,base=process.env.DSH_MODEL_ASSET_MIRROR_BASE){
  if(!String(base||'').trim())return null
  try{const url=new URL(String(base).trim());if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)return null;url.pathname=url.pathname.replace(/\/$/,'')+'/'+asset.sha256+'/'+encodeURIComponent(asset.file);return url.href}catch{return null}
}
// Public mirror contains only the two maintainer-verified Windows x64 archives.
// All sources still go through the pinned upstream SHA-256 check before extraction.
const WINDOWS_X64_RUNTIME_MIRROR='https://www.modelscope.cn/models/minedalang/dsh-dafeiyu-runtime/resolve/master'
export function runtimeDownloadUrls(asset,env=process.env){
  const base=String(env.DSH_EMBEDDING_RUNTIME_MIRROR_BASE||'').trim().replace(/\/$/,'')
  const mirrored=[RUNTIME.assets['win32-x64'],VISION_GPU_ASSETS['win32-x64']].some(row=>row.file===asset.file&&row.sha256===asset.sha256)
  return [...new Set([base?`${base}/${asset.file}`:'',contentAddressedModelUrl(asset,env.DSH_MODEL_ASSET_MIRROR_BASE||''),mirrored?`${WINDOWS_X64_RUNTIME_MIRROR}/${asset.file}`:'',asset.url].filter(Boolean))]
}
// Only classify process facts. Never return command lines, local paths, model
// contents or the private llama-server API key from subprocess diagnostics.
function embeddingExitReason(code,signal,spawnError,platform=process.platform){
  const policy=llamaWindowsPolicyExitReason(code,platform)||llamaWindowsPolicyExitReason(spawnError,platform)
  if(policy)return policy
  if(spawnError==='ENOENT')return '运行时可执行文件或其动态加载器不存在（ENOENT）'
  if(spawnError==='EACCES'||spawnError==='EPERM')return '运行时没有执行权限（'+spawnError+'）'
  if(spawnError==='ENOEXEC')return '运行时可执行文件格式或架构不兼容（ENOEXEC）'
  if(signal==='SIGILL'||code===132)return '运行时非法指令：检查 CPU 指令集与 ARM64 构建兼容性'
  if(signal==='SIGKILL'||code===137)return '运行时被强制终止：可能为系统内存压力或外部终止，尚未确认'
  if(code===127)return '运行时退出 127：检查动态库、加载器与执行环境'
  if(code!==null&&code!==undefined)return '运行时退出码 '+code
  if(signal)return '运行时退出信号 '+signal
  return '运行时启动或连接失败'
}

// Explicit local model preparation may repair the one confirmed Ubuntu
// OpenMP dependency. The same managed CPU binary is re-probed afterwards.
// No background apt, arbitrary package names, shell, elevation or ABI upgrades.
async function prepareGoLlamaSystemRuntime({binary,platform=process.platform,arch=process.arch,environment=process.env,uid=process.getuid?.(),signal,report=()=>{},assertCurrent=()=>{},execute=execFile,listEntries=readdir}={}){
  if(arch!=='arm64'||uid!==0||!isGoLocalEngineRuntime({platform,env:environment}))return {applicable:false}
  const check=()=>{signal?.throwIfAborted();assertCurrent()}
  const env={...localLlamaEnvironment(),LC_ALL:'C'}
  const run=async(file,args,timeout,extra={})=>{
    check()
    try{const result=await execute(file,args,{env:{...env,...extra},cwd:file===binary?dirname(binary):undefined,timeout,signal,maxBuffer:1024*1024,windowsHide:true,shell:false});check();return {ok:true,...result}}
    catch(error){check();return {ok:false,code:error?.code,signal:error?.signal,stderr:error?.stderr,stdout:error?.stdout,killed:error?.killed}}
  }
  const probe=async()=>{
    const result=await run(binary,['--version'],30_000)
    const loader=createLlamaLoaderDiagnostic();loader.observe(String(result.stderr||''));loader.observe(String(result.stdout||''));loader.finish()
    const reason=loader.reason()||(!result.ok?embeddingExitReason(typeof result.code==='number'?result.code:null,result.signal,result.code,platform):'')
    if(reason)return {ok:false,reason}
    // Some upstream CPU backends are loaded lazily; --version can exit zero
    // without reporting a dlopen failure. Inspect only the managed CPU libraries
    // next to the verified server, not arbitrary paths supplied by a request.
    const entries=await listEntries(dirname(binary),{withFileTypes:true}).catch(()=>[])
    const cpuLibraries=entries.filter(e=>e.isFile()&&/^libggml-cpu(?:-[A-Za-z0-9_.-]+)?\.so(?:\.[0-9]+)*$/.test(e.name)).map(e=>join(dirname(binary),e.name))
    if(cpuLibraries.length){
      const deps=await run('/usr/bin/ldd',cpuLibraries,30_000)
      if(/^\s*libgomp\.so\.1\s*=>\s*not found\s*$/m.test(String(deps.stdout||'')+'\n'+String(deps.stderr||'')))return {ok:false,reason:'缺少动态库 libgomp.so.1'}
    }
    return {ok:true,reason:''}
  }
  report({phase:'checking-runtime-dependencies',asset:'',downloadedBytes:0,totalBytes:0,percent:0,lastError:''})
  const before=await probe()
  if(before.ok)return {applicable:true,repaired:false}
  if(before.reason!=='缺少动态库 libgomp.so.1')throw Error('本地模型运行时预检失败：'+before.reason)
  report({phase:'installing-runtime-dependencies',asset:'libgomp1',downloadedBytes:0,totalBytes:0,percent:0,lastError:''})
  const aptOptions=['-o','DPkg::Lock::Timeout=30','-o','Acquire::Retries=1','-o','Acquire::http::Timeout=20','-o','Acquire::https::Timeout=20']
  const aptEnv={DEBIAN_FRONTEND:'noninteractive'}
  const install=()=>run('/usr/bin/apt-get',[...aptOptions,'install','-y','--no-install-recommends','--no-remove','--no-upgrade','libgomp1'],180_000,aptEnv)
  const aptReason=result=>{
    const text=String(result.stderr||'')+'\n'+String(result.stdout||'')
    if(result.killed)return '超时或输出超限'
    if(/Could not get lock|Unable to acquire.*lock/i.test(text))return '系统软件包管理器正忙'
    if(/Temporary failure resolving|Could not resolve/i.test(text))return '软件源 DNS 解析失败'
    if(/Certificate verification failed|certificate.*not trusted/i.test(text))return '软件源证书验证失败'
    if(/No space left|not enough free space/i.test(text))return '磁盘空间不足'
    if(/unmet dependencies|held broken packages/i.test(text))return '系统软件包依赖冲突'
    if(/Failed to fetch|Could not connect|Connection timed out/i.test(text))return '软件源下载或网络连接失败'
    return typeof result.code==='number'?'退出 '+result.code:result.code==='ENOENT'?'apt-get 不存在':result.code==='EACCES'||result.code==='EPERM'?'没有执行权限':'未正常完成'
  }
  let result=await install()
  // A fresh/minimal Ubuntu image may not have current package lists. Refresh
  // only for an observed unavailable/stale package, not for arbitrary failures.
  if(!result.ok&&/Unable to locate package|has no installation candidate|404\s+Not Found/i.test(String(result.stderr||'')+'\n'+String(result.stdout||''))){
    const update=await run('/usr/bin/apt-get',[...aptOptions,'-o','APT::Update::Error-Mode=any','update'],180_000,aptEnv)
    if(!update.ok)throw Error('更新 Ubuntu 软件包索引失败：'+aptReason(update)+'；已保留本地模型')
    result=await install()
  }
  if(!result.ok)throw Error('安装 Ubuntu libgomp1 失败：'+aptReason(result)+'；已保留本地模型，可重新启动重试')
  report({phase:'checking-runtime-dependencies',asset:'',downloadedBytes:0,totalBytes:0,percent:0,lastError:''})
  const after=await probe();check()
  if(!after.ok)throw Error('libgomp1 安装后运行时仍未通过：'+after.reason)
  return {applicable:true,repaired:true}
}

async function hashFile(path,signal){
  const hash=createHash('sha256')
  for await(const chunk of createReadStream(path,{signal}))hash.update(chunk)
  return hash.digest('hex')
}
// No network or runtime activation: only publish an already complete fixed
// asset after the same SHA-256 check and current storage guard as download.
async function recoverCompletedPart(part,target,{expectedBytes,sha256,signal,assertModelStorage=()=>{}}={}){
  signal?.throwIfAborted();assertModelStorage()
  const info=await lstat(part)
  if(!expectedBytes||!sha256||!info.isFile()||info.isSymbolicLink()||info.size!==expectedBytes)return null
  const actual=await hashFile(part)
  signal?.throwIfAborted();assertModelStorage()
  if(actual!==sha256)return null
  await rename(part,target)
  return {bytes:expectedBytes,sha256:actual}
}
// Only publish after the original size checks, current storage guard and
// full digest. The caller owns the .part path and transfer limits.
async function publishDownloadedPart(part,target,{sha256,downloaded,total,label,append,guard,report}){
  report({phase:'verifying-assets',asset:label,downloadedBytes:downloaded,totalBytes:total||downloaded,percent:99})
  const actual=await hashFile(part)
  guard()
  if(sha256&&actual!==sha256){
    await rm(part,{force:true})
    // A resumed file can contain an older mirror's prefix. A failed digest
    // proves the combined file invalid, not necessarily the current source.
    throw Object.assign(Error(`${label} SHA-256 校验失败，无效文件已删除`),{code:'MODEL_ASSET_HASH_MISMATCH',resumed:append})
  }
  guard()
  await rename(part,target)
  report({downloadedBytes:downloaded,totalBytes:downloaded,percent:100,lastError:''})
  return {bytes:downloaded,sha256:actual}
}
async function writeChunk(handle,buffer,position=null){
  let offset=0
  while(offset<buffer.length){const result=await handle.write(buffer,offset,buffer.length-offset,position===null?null:position+offset);if(!result.bytesWritten)throw Error('下载文件写入中断');offset+=result.bytesWritten}
}
// Import is a staged local copy of the selected catalogue asset. The browser
// never supplies a source filesystem path; preserve its original file.
async function importFixedAsset(stream,target,asset,{contentLength=0,guard=()=>{},report=()=>{},signal}={}){
  const check=()=>{signal?.throwIfAborted();guard()}
  check()
  if(contentLength&&!visionAssetSizeMatches(asset,Number(contentLength)))throw Error('模型文件校验失败：大小不匹配')
  const limit=contentLength?Number(contentLength):asset.bytes
  const temp=target+'.import-'+randomBytes(8).toString('hex')+'.part'
  let handle,size=0;const hash=createHash('sha256')
  try{
    handle=await open(temp,'wx',0o600)
    report({phase:'importing-model',asset:asset.file,downloadedBytes:0,totalBytes:limit,percent:0,lastError:''})
    for await(const chunk of stream){signal?.throwIfAborted();const buffer=Buffer.from(chunk);size+=buffer.length;if(size>limit)throw Error('导入模型超过预期大小');hash.update(buffer);await writeChunk(handle,buffer);report({downloadedBytes:size,totalBytes:limit,percent:Math.min(99,Math.floor(size/limit*100))})}
    await handle.sync();await handle.close();handle=null
    const digest=hash.digest('hex')
    if(!visionAssetMatches(asset,size,digest)||contentLength&&size!==limit)throw Error('模型文件校验失败：大小或 SHA-256 不匹配')
    check();const st=await lstat(temp);if(!st.isFile()||st.isSymbolicLink()||st.size!==size)throw Error('导入临时文件状态已改变')
    // Atomic replacement: never remove an existing valid target first.
    await rename(temp,target)
    return {ok:true,bytes:size,sha256:digest}
  }finally{if(handle)await handle.close().catch(()=>{});await rm(temp,{force:true}).catch(()=>{})}
}
function platformKey(platform=process.platform,arch=process.arch){return `${platform}-${arch}`}
function runtimeAsset(platform=process.platform,arch=process.arch){
  const key=platformKey(platform,arch),asset=RUNTIME.assets[key]
  if(!asset)throw Error(`当前平台暂不支持自动安装本地 Embedding Runtime：${key}`)
  return {...asset,url:`https://github.com/ggml-org/llama.cpp/releases/download/${RUNTIME.version}/${asset.file}`}
}
export function getEmbeddingRuntimeAsset(platform=process.platform,arch=process.arch){return runtimeAsset(platform,arch)}
function visionGpuAsset(platform,arch){
  const key=platformKey(platform,arch),asset=VISION_GPU_ASSETS[key]
  return asset?{...asset,maxBytes:RUNTIME.assets[key].maxBytes,url:`https://github.com/ggml-org/llama.cpp/releases/download/${RUNTIME.version}/${asset.file}`}:null
}
function validateArchiveNames(output){
  const names=String(output||'').split(/\r?\n/).filter(Boolean)
  if(!names.length||names.length>20000)throw Error('Runtime 压缩包目录数量异常')
  for(const raw of names){
    const name=raw.replace(/\\/g,'/').replace(/^\.\//,'')
    if(!name||name.startsWith('/')||/^[a-z]:/i.test(name)||name.split('/').some(part=>part==='..'))
      throw Error('Runtime 压缩包包含不安全路径，已拒绝解压')
  }
  return names.length
}

// Same automatic device selection and explicit CPU isolation as dev.123.
// Model identity, pooling, normalization, dimensions and context stay unchanged.
function embeddingLaunchArgs({modelPath,port,apiKey,cpu,backend}){
  return ['--model',modelPath,'--alias','dsh-qwen3-embedding','--embedding','--pooling','last','--host','127.0.0.1','--port',String(port),'--ctx-size','8192','--threads',String(cpu),'--embd-normalize','2','--parallel','1','--no-webui','--cors-origins','localhost','--api-key',apiKey,'--n-gpu-layers',backend==='cpu'?'0':'auto',...(backend==='cpu'?['--device','none']:['--fit','on'])]
}
// No replay of user embeddings: this is invoked only before the server is
// published ready. Cleanup must confirm exit before any CPU attempt.
async function startPreferredEmbedding({gpuBinary,gpuBackend,cpuBinary,signal,launch,stopAndWait,assertCurrent}){
  signal?.throwIfAborted();assertCurrent()
  if(gpuBinary){
    try{return await launch(gpuBinary,gpuBackend,false)}
    catch(error){
      await stopAndWait()
      signal?.throwIfAborted();assertCurrent()
      if(error?.code!=='EMBEDDING_START_FAILED')throw error
      return launch(cpuBinary,'cpu',true)
    }
  }
  return launch(cpuBinary,'cpu',false)
}
export function createEmbeddingRuntimeManager({dataDir,rootDir,modelDir,visionModelDir,resumeScope,cpuOnly=false,hostOnly=false,hostRuntime='',hostEmbedding=null,assertModelStorage=()=>{},logger=console,fetchImpl=hostFetch,spawnImpl=nodeSpawn,platform=process.platform,arch=process.arch,packageRoot=PACKAGE_ROOT,systemRuntimeExecute=execFile}={}){
  if(!dataDir)throw TypeError('Embedding runtime dataDir is required')
  if(typeof fetchImpl!=='function')throw TypeError('fetch is unavailable; Node.js 22 or newer is required')
  const binding=hostOnly&&!hostRuntime&&hostEmbedding?.python&&isAbsolute(hostEmbedding.python)&&isAbsolute(hostEmbedding.site)?hostEmbedding:null
  if(binding)cpuOnly=true
  let session=null
  const root=rootDir||join(dataDir,'embedding-runtime')
  const modelRoot=modelDir||root
  const modelPath=join(modelRoot,MODEL.file)
  const visionRoot=visionModelDir||join(root,'vision-models')
  const intents=createModelPreparationIntent({dataDir,scope:resumeScope===undefined?undefined:[resumeScope,root,modelRoot,visionRoot,RUNTIME.version,platformKey(platform,arch),...(hostOnly?['dshm-host',hostRuntime,...(binding?[binding.python,binding.site]:[])]:[])],assertStorage:assertModelStorage})
  const lifetime=new AbortController()
  let closing=false,shutdownJob=null,resumeEmbeddingOnClose=false,resumeVisionOnClose=false,embeddingToken=null,visionToken=null
  const finishIntent=(kind,token,preserve)=>{if(token)try{intents.finish(kind,token,preserve)}catch(e){logger.warn?.('模型准备记录收尾失败：'+clean(e?.message,120))}}
  const pendingIntent=(kind)=>{try{return intents?.pending(kind)||null}catch(e){logger.warn?.('模型准备记录不可恢复：'+clean(e?.message,120));return null}}
  const cancelPending=(kind,model)=>intents?.cancelPending(kind,model)||false
  const runtimeDir=join(root,`llama-${RUNTIME.version}-${platformKey(platform,arch)}`)
  const bundledRuntimeDir=join(packageRoot,'vendor','embedding-runtime',platformKey(platform,arch))
  const gpuAsset=hostOnly?null:visionGpuAsset(platform,arch),gpuBackend=gpuAsset?'vulkan':!hostOnly&&platform==='darwin'&&arch==='arm64'?'metal':null
  const gpuRuntimeDir=join(root,`llama-${RUNTIME.version}-${platformKey(platform,arch)}-vulkan`)
  const gpuArchive=gpuAsset?join(root,`runtime-${gpuAsset.file}`):null
  let gpuPreparation='',lastVisionLaunch=null,embeddingAcceleration=null
  const initialAsset=hostOnly?null:RUNTIME.assets[platformKey(platform,arch)]
  const supported=()=>hostOnly?isAbsolute(hostRuntime):Boolean(initialAsset)
  const runtimeArchive=join(root,`runtime-${initialAsset?.file||'unsupported-runtime.archive'}`)
  const progress={phase:'missing',asset:'',downloadedBytes:0,totalBytes:0,percent:0,updatedAt:Date.now(),lastError:'',startupStage:'',startupBackend:'',startupAt:0}
  let child=null,childReceipt=null,port=0,apiKey='',baseUrl='',installPromise=null,installAbort=null,expectedStop=false,runtimeBinary='',runtimeSource='',ready=false
  const touch=(patch={})=>Object.assign(progress,patch,{updatedAt:Date.now()})
  const visionProgress={phase:'idle',model:'',asset:'',downloadedBytes:0,totalBytes:0,percent:0,lastError:'',updatedAt:Date.now()}
  let visionJob=null,visionAbort=null,visionChild=null,removingAssets=false,embeddingMaintenance=false
  const visionResults=new Map(),fixedVisionFailures=new Set(),upstreamOffers=new Map()
  let runtimeJob=null,gpuRuntimeJob=null,visionAction='',startingPromise=null,installReservations=0
  // A shared installation has its own lifetime. Cancelling one consumer must
  // not abort the runtime download while the other consumer is still waiting.
  async function acquireRuntime({signal,report=touch,gpu=false}={}){
    const getJob=()=>gpu?gpuRuntimeJob:runtimeJob
    const setJob=job=>{if(gpu)gpuRuntimeJob=job;else runtimeJob=job}
    signal?.throwIfAborted()
    if(getJob()?.controller.signal.aborted)await getJob().promise.catch(()=>{})
    signal?.throwIfAborted()
    if(!getJob()){
      const job={controller:new AbortController(),listeners:new Set(),promise:null,last:null}
      setJob(job)
      job.promise=Promise.resolve().then(()=>(gpu?prepareVisionGpu:ensureRuntime)({signal:job.controller.signal,report:patch=>{
        job.last=patch;for(const listener of job.listeners)listener(patch)
      }})).finally(()=>{if(getJob()===job)setJob(null)})
    }
    const job=getJob()
    job.listeners.add(report)
    if(job.last)report(job.last)
    let abort
    try{
      const cancelled=new Promise((_,reject)=>{abort=()=>reject(signal.reason);signal?.addEventListener('abort',abort,{once:true})})
      signal?.throwIfAborted()
      await Promise.race([job.promise,cancelled])
      signal?.throwIfAborted()
    }finally{
      signal?.removeEventListener('abort',abort)
      job.listeners.delete(report)
      if(!job.listeners.size&&getJob()===job){job.controller.abort();await job.promise.catch(()=>{})}
    }
  }
  const touchVision=(patch={})=>Object.assign(visionProgress,patch,{updatedAt:Date.now()})
  const safeRoot=async()=>{
    assertModelStorage()
    validateLocalDataPath(root,{allowMissing:true});validateLocalDataPath(modelRoot,{allowMissing:true})
    await mkdir(root,{recursive:true,mode:0o700})
    if(modelRoot!==root)await mkdir(modelRoot,{recursive:true,mode:0o700})
    const modelInfo=await lstat(modelRoot)
    if(modelInfo.isSymbolicLink()||!modelInfo.isDirectory())throw Error('Embedding 模型目录不是安全的普通目录')
    const info=await lstat(root)
    if(info.isSymbolicLink()||!info.isDirectory())throw Error('Embedding 数据目录不是安全的普通目录')
    try{await chmod(root,0o700)}catch{}
  }
  const safeFile=path=>{try{const info=lstatSync(path);if(!info.isFile()||info.isSymbolicLink())throw Error('非普通模型文件，拒绝操作')}catch(e){if(e.code!=='ENOENT')throw e}}
  const existingFile=async(path,size=0)=>{
    try{const info=await lstat(path);return info.isFile()&&!info.isSymbolicLink()&&(size<=0||info.size===size)}catch{return false}
  }
  async function download(url,target,{sha256,expectedBytes=0,maxBytes=100_000_000,label,signal,report=touch,retryNotice='',partSuffix='.part',fixedHfUrl=''}={}){
    await safeRoot()
    const part=target+partSuffix
    const guard=()=>{signal?.throwIfAborted();assertModelStorage();validateLocalDataPath(dirname(target));safeFile(part);safeFile(target)}
    guard()
    let start=0
    signal?.throwIfAborted()
    try{const info=await lstat(part);if(info.isFile()&&!info.isSymbolicLink()&&info.size>0&&info.size<=Math.min(maxBytes,expectedBytes||maxBytes))start=info.size;else await rm(part,{force:true})}catch(error){if(error?.code!=='ENOENT')throw error}
    // A process can stop after the last byte but before hashing/publishing.
    // Only fixed-size, fixed-hash assets qualify for this offline recovery.
    if(expectedBytes&&sha256&&start===expectedBytes){
      report({phase:'verifying-assets',asset:label,downloadedBytes:start,totalBytes:expectedBytes,percent:99,lastError:''})
      const recovered=await recoverCompletedPart(part,target,{expectedBytes,sha256,signal,assertModelStorage:guard})
      if(recovered){report({downloadedBytes:start,totalBytes:start,percent:100});return {...recovered,recoveredLocally:true}}
      guard();await rm(part,{force:true});start=0
      retryNotice=`${label} 已保存的完整残片 SHA-256 校验失败，已清除无效文件，重新获取固定版本`
      logger.warn?.(retryNotice)
    }else if(start>=maxBytes){await rm(part,{force:true});start=0}
    const headers={'Accept-Encoding':'identity'};if(start)headers.Range=`bytes=${start}-`
    report({phase:'downloading',asset:label,downloadedBytes:start,totalBytes:expectedBytes||0,percent:expectedBytes?Math.floor(start/expectedBytes*100):0,lastError:retryNotice})
    const response=hostOnly&&url===fixedHfUrl&&isSha(sha256)&&expectedBytes>0
      ?await fetchPinnedHfWeight(url,{headers,signal,fetchImpl})
      :await fetchImpl(url,{method:'GET',headers,redirect:'follow',signal})
    if(start&&response.status===416){
      await response.body?.cancel().catch(()=>{})
      guard()
      // A mirror's range rejection does not establish that our fixed model
      // prefix is invalid. Other sources may still serve the same asset.
      if(expectedBytes&&sha256)throw Error(`${label} 下载源拒绝续传（HTTP 416），已保留残片`)
      await rm(part,{force:true});throw Error(`${label} 下载续传位置无效，请重新尝试`)
    }
    if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error(`${label} 下载失败：HTTP ${response.status}`)}
    let append=false,rangeEnd=0,rangeTotal=0
    const lengthHeader=response.headers.get('content-length')
    const responseLength=Number(lengthHeader)||0
    if(response.status===206){
      const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(response.headers.get('content-range')||''))
      const [first,last,total]=m?m.slice(1).map(Number):[]
      if(![first,last,total].every(Number.isSafeInteger)||!([null,'identity'].includes(response.headers.get('content-encoding')))||first!==start||last<first||last>=total||total>maxBytes||expectedBytes&&total!==expectedBytes||responseLength&&responseLength!==last-first+1){await response.body?.cancel().catch(()=>{});throw Error(`${label} 断点续传响应范围不匹配`)}
      append=start>0;rangeEnd=last+1;rangeTotal=total
    }else{
      if(start&&expectedBytes&&sha256){
        await response.body?.cancel().catch(()=>{})
        throw Error(`${label} 下载源未支持断点续传（HTTP ${response.status}），已保留残片`)
      }
      // The catalogue pins both size and digest, while a mirror's branch may
      // have moved. Reject an already known wrong full-file size before opening
      // .part or spending gigabytes on a file that cannot pass verification.
      // Unknown length remains supported; the stream and final digest still gate it.
      if(expectedBytes&&sha256&&lengthHeader!==null&&Number(lengthHeader)!==expectedBytes&&
         [null,'identity'].includes(response.headers.get('content-encoding'))){
        await response.body?.cancel().catch(()=>{})
        throw Object.assign(Error(`${label} 下载源文件大小与固定版本不匹配（${Number.isSafeInteger(Number(lengthHeader))&&Number(lengthHeader)>=0?Number(lengthHeader):'未知'}/${expectedBytes}），未写入残片`),{code:'MODEL_ASSET_SIZE_MISMATCH'})
      }
      start=0
    }
    const total=expectedBytes||rangeTotal||responseLength
    if(total>maxBytes){await response.body?.cancel().catch(()=>{});throw Error(`${label} 文件超过安全大小上限`)}
    let handle,reader,downloaded=start
    try{
      guard()
      const info=await lstat(part).catch(e=>{if(e.code==='ENOENT')return null;throw e})
      if(info&&(!info.isFile()||info.isSymbolicLink())||append&&info?.size!==start)throw Error('下载残片已变化，拒绝写入')
      // Windows append-only handles can write but cannot truncate a rejected
      // response. Use an ordinary read/write handle and explicit offsets so
      // the same handle can restore the exact original prefix on every OS.
      handle=await open(part,append?'r+':'w',0o600)
      if(append&&(await handle.stat()).size!==start)throw Error('下载残片已变化，拒绝写入')
      if(!response.body)throw Error(`${label} 下载响应没有内容`)
      reader=response.body.getReader()
      while(true){
        if(signal?.aborted)throw Object.assign(new Error('下载已取消'),{name:'AbortError'})
        const {done,value}=await reader.read();if(done)break
        const chunk=Buffer.from(value);downloaded+=chunk.length
        if(downloaded>maxBytes||expectedBytes&&downloaded>expectedBytes||rangeEnd&&downloaded>rangeEnd){
          // Restore the pre-response prefix if a fixed-asset response proved
          // incompatible. Do not carry bytes from that invalid response to
          // the next mirror. Ordinary interruptions retain their written bytes.
          if(expectedBytes&&sha256){
            guard();await handle.truncate(start);await handle.sync()
            report({downloadedBytes:start,totalBytes:expectedBytes,percent:Math.floor(start/expectedBytes*100)})
          }
          throw Object.assign(Error(`${label} 下载内容超过预期大小`),{code:'MODEL_ASSET_SIZE_MISMATCH'})
        }
        await writeChunk(handle,chunk,downloaded-chunk.length)
        report({downloadedBytes:downloaded,totalBytes:total||expectedBytes||0,percent:(total||expectedBytes)?Math.min(99,Math.floor(downloaded/(total||expectedBytes)*100)):0})
      }
      await handle.sync()
    }finally{
      try{if(reader){await reader.cancel().catch(()=>{});reader.releaseLock()}else await response.body?.cancel().catch(()=>{})}
      finally{if(handle)await handle.close()}
    }
    guard()
    if(rangeEnd&&(downloaded!==rangeEnd||rangeEnd!==rangeTotal))throw Error(`${label} 续传响应未覆盖完整文件，保留残片`)
    if(expectedBytes&&downloaded!==expectedBytes)throw Error(`${label} 文件大小不匹配：${downloaded}/${expectedBytes}`)
    return publishDownloadedPart(part,target,{sha256,downloaded,total,label,append,guard,report})
  }
  async function downloadFromSources(urls,target,options={}){
    let lastError=null,retryNotice=options.initialNotice||''
    const incompatible=new Set(),restarted=new Set()
    const sources=[...new Set((Array.isArray(urls)?urls:[urls]).filter(Boolean))]
    const transient=error=>error?.name==='AbortError'||(error instanceof TypeError&&/fetch failed|terminated|network/i.test(error.message))||['ECONNRESET','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','EAI_AGAIN'].includes(error?.cause?.code||error?.code)
    const sourceOrigin=url=>{try{return new URL(url).origin}catch{return '无效地址'}}
    // The DSH Host currently supplies a warn-only diagnostic logger.
    const logSource=message=>(logger.info||logger.warn)?.call(logger,message)
    const transfer=async(url,notice)=>{
      logSource(`${options.label||'Embedding 资源'}下载尝试：${sourceOrigin(url)}`)
      const result=await download(url,target,{...options,retryNotice:notice})
      if(result.recoveredLocally)logSource(`${options.label||'Embedding 资源'}已从本地完整残片恢复并通过 SHA-256 校验`)
      else logSource(`${options.label||'Embedding 资源'}下载完成${options.sha256?'并通过 SHA-256 校验':''}：${sourceOrigin(url)}`)
      return result
    }
    for(let pass=0;pass<2;pass++){
      for(const url of sources){
        options.signal?.throwIfAborted()
        if(incompatible.has(url))continue
        try{
          if(new URL(url).protocol!=='https:')throw Error('下载地址必须使用 HTTPS')
          try{return await transfer(url,retryNotice)}
          catch(error){
            // A pre-upgrade partial may have come from a moving branch. If
            // the combined digest fails, try this now-pinned source once from
            // zero even when all other mirrors are inaccessible.
            if(!options.sha256||error?.code!=='MODEL_ASSET_HASH_MISMATCH'||!error.resumed||restarted.has(url))throw error
            restarted.add(url);options.signal?.throwIfAborted()
            retryNotice=clean(`${options.label} 旧残片与固定文件摘要不符；同一来源从头重新获取一次`,220)
            return await transfer(url,retryNotice)
          }
        }catch(error){
          if(options.signal?.aborted)throw error
          lastError=error
          if(options.expectedBytes&&options.sha256&&['MODEL_ASSET_SIZE_MISMATCH','MODEL_ASSET_HASH_MISMATCH'].includes(error?.code)){
            // Reuse the existing source fallback and retry bound; a source that
            // already served a proven bad full response need not be retried.
            if(!error.resumed)incompatible.add(url)
            retryNotice=clean(`${new URL(url).hostname}：${error.message}；尝试其他可用来源`,220)
            const notify=options.report||touch
            notify({lastError:retryNotice,...(error.code==='MODEL_ASSET_HASH_MISMATCH'?{downloadedBytes:0,percent:0}:{})})
          }
          logger.warn?.(`${options.label||'Embedding 资源'}下载源失败，尝试下一个来源：${sourceOrigin(url)} · ${clean(error?.message||error,120)}${error?.cause?.code?' · '+clean(error.cause.code,40):''}`)
        }
      }
      if(pass!==0||!(transient(lastError)||options.expectedBytes&&options.sha256&&lastError?.code==='MODEL_ASSET_HASH_MISMATCH'&&lastError.resumed))break
      logger.warn?.(`${options.label||'Embedding 资源'}所有下载源暂时失败，短暂等待后再尝试一次；保留可续传文件`)
      await waitRetry(800,undefined,{signal:options.signal})
    }
    // Fetch often exposes only `fetch failed`; retain the public transport
    // code, not the raw cause (which may contain URLs, paths or addresses).
    const networkCode=lastError?.cause?.code||lastError?.code
    const networkReasons={ENOTFOUND:'DNS 解析失败',EAI_AGAIN:'DNS 暂时不可用',ECONNRESET:'连接被重置',ECONNREFUSED:'连接被拒绝',ETIMEDOUT:'连接超时',UND_ERR_CONNECT_TIMEOUT:'连接超时',UND_ERR_HEADERS_TIMEOUT:'等待响应头超时',UND_ERR_BODY_TIMEOUT:'下载响应超时',UND_ERR_SOCKET:'网络连接中断',CERT_HAS_EXPIRED:'证书已过期',UNABLE_TO_VERIFY_LEAF_SIGNATURE:'无法验证服务器证书',SELF_SIGNED_CERT_IN_CHAIN:'证书链验证失败',DEPTH_ZERO_SELF_SIGNED_CERT:'证书验证失败'}
    if(Object.hasOwn(networkReasons,networkCode))throw Error(`${lastError.message}（${networkReasons[networkCode]}：${networkCode}）`,{cause:lastError})
    throw lastError||Error(`${options.label||'Embedding 资源'}没有可用下载源`)
  }
  // A discovered commit survives restarts as a non-authoritative locator.
  // It is keyed by the *full* catalogue digest, never a moving branch name.
  // Failure to read/write the optional cache must not block preparation.
  async function downloadModelAsset(repo,asset,target,fallbacks,options={}){
    const {signal,report=touch,label=asset.file,partSuffix='.part'}=options
    const part=target+partSuffix
    const guard=()=>{signal?.throwIfAborted();assertModelStorage();validateLocalDataPath(dirname(target));safeFile(part);safeFile(target)}
    guard()
    let recoveryNotice=''
    if(await existingFile(part,asset.bytes)){
      report({phase:'verifying-assets',asset:label,downloadedBytes:asset.bytes,totalBytes:asset.bytes,percent:99,lastError:''})
      const recovered=await recoverCompletedPart(part,target,{expectedBytes:asset.bytes,sha256:asset.sha256,signal,assertModelStorage:guard})
      if(recovered){report({downloadedBytes:asset.bytes,totalBytes:asset.bytes,percent:100,lastError:''});return recovered}
      guard();await rm(part,{force:true})
      recoveryNotice=`${label} 原完整残片 SHA-256 不符，重新获取固定文件`
      logger.warn?.(recoveryNotice)
    }
    validateLocalDataPath(root)
    const cache=join(root,`modelscope-${asset.sha256}.revision`)
    let pinned=null,discovered=null
    try{safeFile(cache);if((await lstat(cache)).size===40){const revision=await readFile(cache,'utf8');if(commitId(revision))pinned=modelScopeFileUrl(repo,asset.file,revision)}}catch{}
    // A remembered immutable commit is usable even during metadata outages.
    // If it is gone, rediscover by digest after that source has failed.
    const stable=contentAddressedModelUrl(asset)
    const transfer=(urls,initialNotice='')=>downloadFromSources(urls,target,{...options,fixedHfUrl:fallbacks.at(-1),sha256:asset.sha256,expectedBytes:asset.bytes,maxBytes:asset.bytes,label,initialNotice:initialNotice||recoveryNotice})
    if(pinned){
      try{return await transfer([stable,pinned])}catch(error){signal?.throwIfAborted();logger.warn?.(`${label} 已保存的固定源不可用，重新查找同一摘要`)}
    }
    discovered=await resolveModelScopeSource({repo,asset,fetchImpl,signal})
    signal?.throwIfAborted()
    if(discovered){
      const revision=new URL(discovered).searchParams.get('Revision')
      const temp=cache+'.'+randomBytes(8).toString('hex')+'.tmp'
      try{guard();validateLocalDataPath(root);safeFile(cache);await writeFile(temp,revision,{flag:'wx',mode:0o600});guard();validateLocalDataPath(root);safeFile(cache);safeFile(temp);await rename(temp,cache)}catch{await rm(temp,{force:true}).catch(()=>{});signal?.throwIfAborted()}
    }else logger.warn?.(`${label} 魔搭未找到匹配固定摘要的提交，跳过可变分支，尝试其他固定版本来源`)
    // Do not retry the same cached URL a second time within this invocation.
    const notice=discovered?'':`${label} 魔搭未找到匹配固定摘要的提交，正在尝试其他固定版本来源`
    try{return await transfer([...(pinned?[]:[stable]),discovered!==pinned?discovered:null,...fallbacks],notice)}
    catch(error){if(signal?.aborted||discovered)throw error;throw Error(`魔搭未找到匹配固定摘要的提交或元数据不可用；其他固定源：${error.message}`,{cause:error})}
  }
  function modelDownloadUrls(){
    const custom=String(process.env.DSH_EMBEDDING_MODEL_MIRROR_URL||'').trim()
    const base=String(process.env.DSH_EMBEDDING_MODEL_MIRROR_BASE||'https://hf-mirror.com').trim().replace(/\/$/,'')
    const mirror=custom||`${base}/${MODEL.id}/resolve/${MODEL.revision}/${MODEL.file}`
    return [mirror,MODEL.url]
  }
  async function findServerBinary(folder){
    const matches=[]
    async function walk(dir,depth=0){
      if(depth>6)return
      const rows=await readdir(dir,{withFileTypes:true})
      for(const row of rows){
        const path=join(dir,row.name)
        if(row.isSymbolicLink()){
          const target=await realpath(path).catch(()=> '')
          const base=await realpath(folder)
          if(!target||!(target===base||target.startsWith(base+sep)))throw Error('Runtime 包含指向目录外的符号链接')
          continue
        }
        if(row.isDirectory())await walk(path,depth+1)
        else if(row.isFile()&&(row.name==='llama-server'||row.name==='llama-server.exe'))matches.push(path)
      }
    }
    await walk(folder)
    if(!matches.length)throw Error('Runtime 压缩包中没有找到 llama-server 可执行文件')
    matches.sort((a,b)=>a.length-b.length)
    return matches[0]
  }
  async function extractRuntime(archive,{signal,asset=runtimeAsset(platform,arch),target=runtimeDir}={}){
    signal?.throwIfAborted();assertModelStorage()
    const staging=join(root,`.runtime-staging-${Date.now()}-${randomBytes(4).toString('hex')}`)
    await rm(staging,{recursive:true,force:true});await mkdir(staging,{recursive:true,mode:0o700})
    try{
      const listed=await execFile('tar',['-tf',archive],{maxBuffer:6*1024*1024,windowsHide:true})
      validateArchiveNames(listed.stdout)
      await execFile('tar',['-xf',archive,'-C',staging],{maxBuffer:2*1024*1024,windowsHide:true})
      const binary=await findServerBinary(staging)
      const relativeBinary=relative(staging,binary)
      if(relativeBinary.startsWith('..')||relativeBinary.split(/[\\/]/).includes('..'))throw Error('Runtime 可执行文件路径越界')
      if(platform!=='win32')await chmod(binary,0o700)
      await writeFile(join(staging,'dsh-runtime-manifest.json'),JSON.stringify({schema:1,version:RUNTIME.version,platform:platformKey(platform,arch),file:basename(asset.file),binary:relativeBinary.split(/[\\/]/).join('/'),sha256:asset.sha256,installedAt:new Date().toISOString()}),{mode:0o600})
      signal?.throwIfAborted();assertModelStorage();validateLocalDataPath(root)
      validateLocalDataPath(target,{allowMissing:true})
      await rm(target,{recursive:true,force:true});await rename(staging,target)
      return join(target,relativeBinary)
    }catch(error){await rm(staging,{recursive:true,force:true});throw error}
  }
  async function findInstalledRuntime(folder,asset){
    const manifestPath=join(folder,'dsh-runtime-manifest.json')
    try{
      const dirInfo=await lstat(folder),manifestInfo=await lstat(manifestPath)
      if(!dirInfo.isDirectory()||dirInfo.isSymbolicLink()||!manifestInfo.isFile()||manifestInfo.isSymbolicLink())return false
      const manifest=JSON.parse(await readFile(manifestPath,'utf8'))
      const relativeBinary=String(manifest?.binary||'').replace(/\\/g,'/'),parts=relativeBinary.split('/')
      if(manifest?.schema===1&&manifest.version===RUNTIME.version&&manifest.sha256===asset.sha256&&manifest.platform===platformKey(platform,arch)&&/^llama-server(?:\.exe)?$/.test(basename(relativeBinary))&&relativeBinary&&!relativeBinary.startsWith('/')&&!/^[a-z]:/i.test(relativeBinary)&&parts.every(part=>part&&part!=='.'&&part!=='..'&&!part.includes(':'))){
        const candidate=join(folder,...parts)
        validateLocalDataPath(dirname(candidate))
        if(await existingFile(candidate))return candidate
      }
    }catch{}
    return false
  }
  async function loadRuntimeFrom(folder,source){
    const candidate=await findInstalledRuntime(folder,runtimeAsset(platform,arch))
    if(candidate){runtimeBinary=candidate;runtimeSource=source;return true}
    return false
  }
  async function loadInstalledRuntime(){
    runtimeBinary='';runtimeSource=''
    // Read-only status must remain available even where no runtime asset exists.
    // The install path still rejects unsupported platforms in runtimeAsset().
    if(hostOnly){
      // This path comes from the host capability probe, never an API body.
      // Keep the executable in the host's signed installation.
      if(!supported())return false
      try{if(!(await lstat(await realpath(hostRuntime))).isFile())return false}catch{return false}
      runtimeBinary=hostRuntime;runtimeSource='dshm-host';return true
    }
    if(!initialAsset)return false
    if(await loadRuntimeFrom(runtimeDir,'state'))return true
    if(await loadRuntimeFrom(bundledRuntimeDir,'bundled'))return true
    return false
  }
  async function ensureRuntime({signal,report=touch}={}){
    if(await loadInstalledRuntime())return
    if(hostOnly)throw Error('DSHM 原生 llama-server 未就绪；请修复宿主工具链。')
    const asset=runtimeAsset(platform,arch)
    if(!(await existingFile(runtimeArchive))){
      await downloadFromSources(runtimeDownloadUrls(asset),runtimeArchive,{sha256:asset.sha256,maxBytes:asset.maxBytes,label:'llama.cpp Runtime',signal,report})
    }else if(await hashFile(runtimeArchive)!==asset.sha256){signal?.throwIfAborted();assertModelStorage();safeFile(runtimeArchive);await rm(runtimeArchive,{force:true});await downloadFromSources(runtimeDownloadUrls(asset),runtimeArchive,{sha256:asset.sha256,maxBytes:asset.maxBytes,label:'llama.cpp Runtime',signal,report})}
    signal?.throwIfAborted();assertModelStorage();validateLocalDataPath(root);safeFile(runtimeArchive)
    report({phase:'extracting-runtime',asset:asset.file,percent:100})
    runtimeBinary=await extractRuntime(runtimeArchive,{signal});runtimeSource='state'
    assertModelStorage();validateLocalDataPath(root);safeFile(runtimeArchive);await rm(runtimeArchive,{force:true})
  }
  async function installedVisionGpu(){
    if(gpuAsset)return await findInstalledRuntime(gpuRuntimeDir,gpuAsset)||null
    return gpuBackend==='metal'?runtimeBinary||null:null
  }
  // GPU assets share the original manager/maintenance reservation and the
  // fixed hash download path, but never replace a running Embedding binary.
  async function prepareVisionGpu({signal,report}){
    if(!gpuAsset||await installedVisionGpu()){gpuPreparation='';return}
    try{
      await safeRoot();validateLocalDataPath(gpuRuntimeDir,{allowMissing:true});safeFile(gpuArchive)
      const lock=join(root,'vision-gpu-runtime.lock');safeFile(lock)
      await withDurableFileLockAsync(lock,async()=>{
        signal.throwIfAborted();assertModelStorage();if(await installedVisionGpu())return
        report({phase:'preparing',asset:gpuAsset.file,downloadedBytes:0,totalBytes:0,modelDownloadedBytes:0,modelTotalBytes:0,percent:0})
        if(!(await existingFile(gpuArchive))||await hashFile(gpuArchive)!==gpuAsset.sha256){
          signal.throwIfAborted();assertModelStorage();safeFile(gpuArchive);await rm(gpuArchive,{force:true})
          await downloadFromSources(runtimeDownloadUrls(gpuAsset),gpuArchive,{sha256:gpuAsset.sha256,maxBytes:gpuAsset.maxBytes,label:'llama.cpp GPU Runtime',signal,report})
        }
        signal.throwIfAborted();assertModelStorage();safeFile(gpuArchive)
        report({phase:'extracting-runtime',asset:gpuAsset.file,percent:100})
        await extractRuntime(gpuArchive,{signal,asset:gpuAsset,target:gpuRuntimeDir})
        signal.throwIfAborted();assertModelStorage();safeFile(gpuArchive);await rm(gpuArchive,{force:true})
      })
      gpuPreparation=''
    }catch(error){
      signal.throwIfAborted();assertModelStorage();validateLocalDataPath(root);validateLocalDataPath(gpuRuntimeDir,{allowMissing:true})
      gpuPreparation='unavailable';logger.warn?.('本地模型 GPU 运行时未准备完成；保留原 CPU 运行时，可重新准备模型。')
    }
  }
  async function visionRuntimeOptions(model,signal,onPhase=()=>{}){
    signal.throwIfAborted();await safeVisionDir(model)
    const gpuBinary=cpuOnly?null:await installedVisionGpu(),visionPort=await reservePort()
    signal.throwIfAborted();await safeVisionDir(model)
    lastVisionLaunch=null
    return {binary:runtimeBinary,gpuBinary,gpuBackend,weights:visionPath(model,model.weights),mmproj:visionPath(model,model.mmproj),model,port:visionPort,signal,spawnImpl,fetchImpl,platform,onPhase,
      prepareFallback:async()=>{signal.throwIfAborted();await safeVisionDir(model);return reservePort()},
      onRuntime:receipt=>{lastVisionLaunch={model:model.id,...receipt};logger.info?.(`内置视觉运行时：${receipt.backend} / ${receipt.mode}${receipt.layers!==undefined?' · '+receipt.layers+'/'+receipt.total+' 层':''}${receipt.fallback?' · GPU 启动失败后 CPU 回退':''}`)},
      onChild:proc=>{visionChild=proc;proc.once('close',()=>{if(visionChild===proc){visionChild=null;if(!visionJob)visionAction=''}})}}
  }
  async function prepareSystemRuntime({signal,report=touch}={}){
    if(hostOnly||arch!=='arm64'||process.getuid?.()!==0||!isGoLocalEngineRuntime({platform}))return
    signal?.throwIfAborted();await safeRoot();const lock=join(root,'llama-system-runtime.lock');safeFile(lock)
    await withDurableFileLockAsync(lock,()=>prepareGoLlamaSystemRuntime({binary:runtimeBinary,platform,arch,signal,report,execute:systemRuntimeExecute,assertCurrent:()=>{assertModelStorage();validateLocalDataPath(dirname(runtimeBinary));safeFile(runtimeBinary)}}),{waitMs:60_000})
  }
  async function ensureModel({signal}={}){
    if(await existingFile(modelPath,MODEL.bytes)){
      touch({phase:'verifying-assets',asset:MODEL.file,downloadedBytes:MODEL.bytes,totalBytes:MODEL.bytes,percent:99,lastError:''})
      const actual=await hashFile(modelPath)
      signal?.throwIfAborted();assertModelStorage()
      if(actual===MODEL.sha256)return
      await rm(modelPath,{force:true})
    }
    await downloadModelAsset(MODEL.id,MODEL,modelPath,modelDownloadUrls(),{label:'Qwen3 Embedding 模型',signal})
  }
  async function reservePort(){
    return new Promise((resolve,reject)=>{
      const server=createServer()
      server.once('error',reject)
      server.listen(0,'127.0.0.1',()=>{const address=server.address();const chosen=address?.port;server.close(error=>error?reject(error):resolve(chosen))})
    })
  }
  async function requestJson(path,body=null,{timeoutMs=30_000,signal}={}){
    if(!baseUrl||!apiKey)throw Error('本地 Embedding Runtime 尚未启动')
    const response=await fetchImpl(baseUrl+path,{redirect:'error',method:body===null?'GET':'POST',headers:{...(body===null?{}:{'content-type':'application/json'}),'authorization':'Bearer '+apiKey},...(body===null?{}:{body:JSON.stringify(body)}),signal:AbortSignal.any([lifetime.signal,AbortSignal.timeout(timeoutMs),...(signal?[signal]:[])])})
    const text=await response.text()
    let data;try{data=JSON.parse(text)}catch{throw Error(`本地 Embedding Runtime 返回无效 JSON（HTTP ${response.status}）`)}
    if(!response.ok)throw Error(`本地 Embedding Runtime HTTP ${response.status}`)
    return data
  }
  async function embedBatch(texts,{signal}={}){
    const input=(Array.isArray(texts)?texts:[texts]).map(x=>clean(x,5000).toWellFormed())
    if(!input.length)return []
    if(input.length>32)throw Error('单次 Embedding 最多处理 32 条文本')
    if(input.some(x=>!x))throw Error('Embedding 文本不能为空')
    if(binding){
      if(!session?.ready())throw Error('鸿蒙本地语义推理未就绪')
      return session.submit(input,signal)
    }
    const result=await requestJson('/v1/embeddings',{model:'dsh-qwen3-embedding',input},{timeoutMs:120_000,signal})
    if(!Array.isArray(result?.data)||result.data.length!==input.length)throw Error('Embedding 返回数量与输入不一致')
    const rows=result.data.slice().sort((a,b)=>Number(a.index)-Number(b.index))
    return rows.map((row,index)=>{
      if(row?.index!==index)throw Error('Embedding 向量序号无效')
      return checkedVector(row.embedding,MODEL.dimension)
    })
  }
  async function waitForServer(signal,spawned,failed){
    const until=Date.now()+120_000
    let last=''
    while(Date.now()<until){
      if(signal?.aborted)throw Object.assign(new Error('安装已取消'),{name:'AbortError'})
      if(child!==spawned||failed()||spawned.exitCode!==null||spawned.signalCode!==null)throw Error('llama-server 在初始化期间退出')
      try{
        const response=await fetchImpl(baseUrl+'/health',{headers:{authorization:'Bearer '+apiKey},redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(2500),...(signal?[signal]:[])])})
        if(response.ok){const data=await response.json();if(data?.status==='ok')return}
        else last=`health HTTP ${response.status}`
      }catch(e){last=String(e?.message||e)}
      await delay(500)
    }
    throw Error('本地 Embedding 模型初始化超时：'+last.slice(0,140))
  }
  function start(options={}){
    if(closing)return Promise.reject(Error('运行时正在关闭'))
    if(startingPromise)return startingPromise
    const signal=options.signal?AbortSignal.any([options.signal,lifetime.signal]):lifetime.signal
    startingPromise=startInternal({...options,signal}).catch(error=>{
      // A failed boot/resume is visible even without an explicit install job.
      // stopAndWait() may have changed the transient phase to stopped.
      if(!signal.aborted)touch({phase:'error',lastError:clean(error?.message||error,220)})
      throw error
    }).finally(()=>{startingPromise=null})
    return startingPromise
  }
  // The ready process can outlive a deleted/moved GGUF (e.g. a mapped file on Unix).
  // Check the authoritative managed path, not a stale server flag or an old copy.
  function modelAssetStatus(){
    try{
      assertModelStorage();validateLocalDataPath(modelRoot,{allowMissing:true})
      const info=lstatSync(modelPath)
      return info.isFile()&&!info.isSymbolicLink()&&info.size===MODEL.bytes?{installed:true,reason:''}:{installed:false,reason:'embedding-model-invalid'}
    }catch(error){return {installed:false,reason:error?.code==='ENOENT'?'embedding-model-missing':'embedding-model-storage-unavailable'}}
  }
  async function startInternal({signal}={}){
    if(signal?.aborted)throw Object.assign(new Error('安装已取消'),{name:'AbortError'})
    if((binding?session?.ready():child&&child.exitCode===null)&&ready&&modelAssetStatus().installed){
      // install() may have set starting-runtime before reusing this process.
      // Reuse the verified live runtime without leaving a phantom install phase.
      touch({phase:'ready',asset:'',downloadedBytes:MODEL.bytes,totalBytes:MODEL.bytes,percent:100,lastError:'',startupStage:'',startupBackend:'',startupAt:0})
      return status()
    }
    if(child||session)await stopAndWait()
    if(['verify','production'].includes(visionAction)||visionChild||removingAssets||runtimeJob)throw Error('共享运行时正在维护，请等待当前操作结束')
    await safeRoot()
    if(!binding&&!runtimeBinary&&!await loadInstalledRuntime())throw Error('llama.cpp Runtime 尚未安装，请先点击“启用并下载模型”')
    if(!(await existingFile(modelPath,MODEL.bytes)))throw Error('Embedding 模型尚未安装，请先点击“启用并下载模型”或导入模型文件')
    touch({phase:'verifying-assets',asset:MODEL.file,percent:99,lastError:'',startupStage:'',startupBackend:'',startupAt:0})
    if(binding)return startBinding(signal)
    if(await hashFile(modelPath)!==MODEL.sha256)throw Error('Embedding 模型校验失败，拒绝启动')
    const gpuBinary=cpuOnly?null:await installedVisionGpu()
    const assertCurrent=()=>{signal?.throwIfAborted();if(closing)throw Error('运行时正在关闭');assertModelStorage();validateLocalDataPath(modelRoot);safeFile(modelPath)}
    try{return await startPreferredEmbedding({gpuBinary,gpuBackend,cpuBinary:runtimeBinary,signal,launch:(binary,backend,fallback)=>launchEmbedding(binary,backend,fallback,signal,assertCurrent),stopAndWait,assertCurrent})}
    catch(error){await stopAndWait();throw error}
  }
  async function startBinding(signal){
    let stamp=''
    const modelStamp=()=>{
      assertModelStorage();validateLocalDataPath(modelRoot)
      const f=lstatSync(modelPath,{bigint:true})
      if(!f.isFile()||f.size!==BigInt(MODEL.bytes))throw Error('鸿蒙语义模型文件不可用')
      return [f.dev,f.ino,f.size,f.mtimeNs,f.ctimeNs].join(':')
    }
    const current=session=createDshmEmbeddingSession({host:binding,modelPath,dimension:MODEL.dimension,spawnImpl,
      assertCurrent(){
        if(closing||session!==current||stamp&&modelStamp()!==stamp)throw Error('鸿蒙语义模型或存储位置已变化')
      },
      async verify(active){
        const before=modelStamp()
        if(await hashFile(modelPath,active)!==MODEL.sha256||before!==modelStamp())throw Error('Embedding 模型校验失败，拒绝启动')
        stamp=before
        if(!ready)touch({phase:'starting-runtime',startupBackend:'cpu',startupStage:'self-test',startupAt:Date.now()})
      },
      onFailure(message){
        if(session!==current)return
        ready=false;embeddingAcceleration=null
        touch({phase:'error',lastError:message});logger.warn?.(message)
      }})
    try{
      await current.submit([],signal);signal.throwIfAborted()
      if(closing||session!==current||!current.ready())throw Error('鸿蒙语义进程已停止')
      ready=true;embeddingAcceleration={backend:'cpu',mode:'cpu',fallback:false}
      touch({phase:'ready',asset:'',downloadedBytes:MODEL.bytes,totalBytes:MODEL.bytes,percent:100,lastError:'',startupStage:'',startupBackend:'',startupAt:0})
      return status()
    }catch(error){
      await current.stopAndWait()
      if(current===session)session=null
      if(signal.aborted)signal.throwIfAborted()
      throw Error(error.message?.includes('模型校验失败')?'Embedding 模型校验失败，拒绝启动':'鸿蒙语义组件加载或向量自检失败，请检查宿主依赖和模型')
    }
  }
  async function launchEmbedding(binary,backend,fallback,signal,assertCurrent){
    if(fallback&&(!(await existingFile(modelPath,MODEL.bytes))||await hashFile(modelPath)!==MODEL.sha256))throw Error('Embedding 模型校验失败，拒绝启动')
    port=await reservePort();assertCurrent();apiKey=randomBytes(32).toString('hex');baseUrl=`http://127.0.0.1:${port}`;expectedStop=false;ready=false;embeddingAcceleration=null
    const cpu=Math.max(1,Math.min(8,Number(availableParallelism?.())||4))
    const args=embeddingLaunchArgs({modelPath,port,apiKey,cpu,backend})
    touch({phase:'starting-runtime',asset:'',percent:100,lastError:'',startupStage:'health',startupBackend:backend,startupAt:Date.now()})
    let processReason='',policyReason=''
    const startupFailure=reason=>Object.assign(Error('本地语义模型 '+backend.toUpperCase()+'：'+(reason||processReason||'启动或自检失败')),{code:'EMBEDDING_START_FAILED'})
    let spawned
    try{spawned=spawnImpl(binary,args,{cwd:dirname(binary),env:localLlamaEnvironment(),windowsHide:true,shell:false,stdio:['ignore','ignore','pipe']})}
    catch(error){throw startupFailure(embeddingExitReason(null,null,error?.code,platform))}
    child=spawned;const receipt=childReceipt=trackChildClose(spawned)
    const tracker=createLlamaOffloadTracker(backend),loader=createLlamaLoaderDiagnostic()
    spawned.stderr?.on('data',chunk=>{tracker.observe(chunk);loader.observe(chunk)})
    const invalidate=()=>{ready=false;embeddingAcceleration=null;port=0;apiKey='';baseUrl=''}
    spawned.on('error',error=>{if(child!==spawned)return;policyReason=llamaWindowsPolicyExitReason(error?.code,platform);processReason=embeddingExitReason(null,null,error?.code,platform);invalidate();if(!expectedStop){touch({phase:'error',lastError:processReason});logger.warn?.('本地 Embedding Runtime 启动失败：'+processReason)}})
    spawned.on('exit',(code,signal)=>{
      if(child!==spawned)return
      invalidate()
      if(!expectedStop){policyReason=llamaWindowsPolicyExitReason(code,platform);processReason=policyReason||loader.reason()||embeddingExitReason(code,signal,undefined,platform);touch({phase:'error',lastError:processReason});logger.warn?.('本地 Embedding Runtime 意外退出：'+processReason)}
    })
    // Keep ownership until close, including a failed spawn or late stderr.
    spawned.once('close',()=>{if(childReceipt===receipt){invalidate();child=null;childReceipt=null}})
    try{
      try{
        await waitForServer(signal,spawned,()=>Boolean(processReason))
        signal?.throwIfAborted()
        touch({startupStage:'self-test',startupAt:Date.now()})
        const check=await embedBatch(['DSH 本地语义记忆运行时自检'],{signal})
        if(check[0]?.length!==MODEL.dimension||child!==spawned||processReason||spawned.exitCode!==null||spawned.signalCode!==null)throw startupFailure()
      }catch(error){signal?.throwIfAborted();throw startupFailure(policyReason||loader.reason()||processReason||(progress.startupStage==='self-test'?'已加载模型，但向量自检未完成或失败':error?.message?.startsWith('本地 Embedding 模型初始化超时')?'等待模型初始化超时（120 秒）':'未取得运行时健康回执'))}
      assertCurrent();tracker.finish();loader.finish();embeddingAcceleration={...tracker.receipt(),fallback};ready=true
      logger.info?.(`本地语义运行时：${embeddingAcceleration.backend} / ${embeddingAcceleration.mode}${embeddingAcceleration.layers!==undefined?' · '+embeddingAcceleration.layers+'/'+embeddingAcceleration.total+' 层':''}${fallback?' · GPU 启动失败后 CPU 回退':''}`)
      touch({phase:'ready',asset:'',downloadedBytes:MODEL.bytes,totalBytes:MODEL.bytes,percent:100,lastError:'',startupStage:'',startupBackend:'',startupAt:0})
      return status()
    }finally{tracker.finish();loader.finish()}
  }
  function assertInstallAllowed(){
    if(closing)throw Error('运行时正在关闭')
    if(['verify','production'].includes(visionAction)||visionChild||removingAssets)throw Error('共享运行时正在维护，请等待当前操作结束')
  }
  function reserveEmbeddingInstall(){
    if(embeddingMaintenance)throw Error('共享运行时正在维护，请等待当前操作结束')
    assertInstallAllowed();installReservations++
    let released=false;return ()=>{if(!released){released=true;installReservations--}}
  }
  async function cancelInstallAndWait(){cancelInstall();if(installPromise)await installPromise.catch(()=>{});if(startingPromise)await startingPromise.catch(()=>{})}
  async function install({resume=false}={}){
    if(installPromise)return installPromise
    assertInstallAllowed()
    const token=embeddingToken=intents?.claim('embedding',MODEL.id,{resume})
    let interrupted=false
    installAbort=new AbortController()
    installPromise=(async()=>{
      try{
        touch({phase:'preparing',asset:'',downloadedBytes:0,totalBytes:0,percent:0,lastError:'',startupStage:'',startupBackend:'',startupAt:0})
        await safeRoot();if(!binding)await acquireRuntime({signal:installAbort.signal});if(installAbort.signal.aborted)throw Object.assign(new Error('安装已取消'),{name:'AbortError'});if(!resume)await prepareSystemRuntime({signal:installAbort.signal});await ensureModel({signal:installAbort.signal})
        if(!cpuOnly)await acquireRuntime({signal:installAbort.signal,gpu:true})
        if(installAbort.signal.aborted)throw Object.assign(new Error('安装已取消'),{name:'AbortError'})
        touch({phase:'starting-runtime',asset:'',percent:100})
        await start({signal:installAbort.signal});return status()
      }catch(error){
        const cancelled=installAbort?.signal.aborted===true
        interrupted=resumeEmbeddingOnClose&&cancelled
        touch({phase:cancelled?'cancelled':'error',lastError:cancelled?'安装已取消；已下载部分文件会保留以便下次续传':clean(error?.message||error,220)})
        throw error
      }finally{finishIntent('embedding',token,interrupted);embeddingToken=null;installPromise=null;installAbort=null}
    })()
    return installPromise
  }
  function cancelInstall(){if(!installAbort)return cancelPending('embedding');resumeEmbeddingOnClose=false;try{if(embeddingToken)intents.cancelActive('embedding',embeddingToken)}finally{installAbort.abort()}return true}
  function resumeInstall(){return !closing&&pendingIntent('embedding')===MODEL.id?install({resume:true}):null}
  function resumeVisionInstall(){const id=!closing&&pendingIntent('vision');return getLlamaVisionModel(id)?runVision('install',id,{resume:true}):null}
  function shutdown(){
    if(shutdownJob)return shutdownJob
    closing=true;resumeEmbeddingOnClose=Boolean(installAbort&&!installAbort.signal.aborted);resumeVisionOnClose=Boolean(visionAction==='install'&&visionAbort&&!visionAbort.signal.aborted);installAbort?.abort();visionAbort?.abort();lifetime.abort()
    shutdownJob=(async()=>{
      await Promise.allSettled([installPromise,visionJob,startingPromise]);await stopAndWait()
      // A rejected vision job is not a process-close receipt. Its own bounded
      // cleanup has already run; never release the host instance for a child
      // still owned by this manager.
      if(visionChild)throw new VideoReadFailure('vision-native-close-unconfirmed','视觉子进程未确认退出，请检查本机进程；不要重复启动')
    })()
    return shutdownJob
  }
  function markStopped(){
    session?.stop();expectedStop=true;ready=false;embeddingAcceleration=null;port=0;apiKey='';baseUrl=''
    touch({phase:'stopped'})
  }
  function stop(){
    markStopped();if(session)void session.stopAndWait().catch(()=>logger.warn?.('鸿蒙语义进程退出未确认'));try{child?.kill('SIGTERM')}catch{};return true
  }
  async function stopAndWait({timeoutMs=8000}={}){
    const receipt=childReceipt
    markStopped()
    if(session){const current=session;await current.stopAndWait(timeoutMs);if(current===session)session=null}
    if(receipt&&!await stopLlamaChild(receipt,{timeoutMs,spawnFailed:!receipt.child.pid}))
      throw Error('llama-server 未能停止；为避免删除正在使用的模型文件，本次删除已中止')
    return true
  }
  async function importModel(stream,{contentLength=0}={}){
    if(installPromise)throw Error('模型安装或下载正在进行，请等待完成')
    await safeRoot();await stopAndWait();assertModelStorage();cancelPending('embedding')
    try{
      const result=await importFixedAsset(stream,modelPath,MODEL,{contentLength,signal:lifetime.signal,guard:()=>{assertModelStorage();validateLocalDataPath(modelRoot);safeFile(modelPath)},report:touch})
      touch({phase:'model-imported',asset:MODEL.file,downloadedBytes:result.bytes,totalBytes:result.bytes,percent:100,lastError:''})
      return result
    }catch(error){touch({phase:'error',lastError:clean(error?.message||error,220)});throw error}
  }
  async function removeAssets(){
    if(visionJob||visionChild||removingAssets||runtimeJob||startingPromise||installReservations)throw Error('共享运行时正在执行视觉测试或维护，暂不能删除')
    removingAssets=true
    try{await safeRoot();await cancelInstallAndWait();await stopAndWait();await rm(modelPath,{force:true});await rm(modelPath+'.part',{force:true});await rm(modelPath+'.import.part',{force:true});if(!(await lstat(visionRoot).catch(()=>null))){await rm(runtimeDir,{recursive:true,force:true});await rm(runtimeArchive,{force:true});runtimeBinary='';runtimeSource=''}touch({phase:'missing',asset:'',downloadedBytes:0,totalBytes:0,percent:0,lastError:''});return true}finally{removingAssets=false}
  }
  async function embedDocuments(texts,options){if(!ready||!modelAssetStatus().installed)throw Error('本地 Embedding 模型未就绪或受管文件已缺失');return embedBatch(texts,options)}
  async function embedQuery(text,options){
    const query=`Instruct: ${QUERY_INSTRUCTION}\nQuery:${clean(text,1800)}`
    const rows=await embedDocuments([query],options);return rows[0]
  }
  function status(){
    const asset=modelAssetStatus(),running=binding?Boolean(session?.running()):Boolean(child&&child.exitCode===null&&child.signalCode===null)
    const available=ready&&asset.installed&&(binding?Boolean(session?.ready()):running)
    return {ok:true,model:{id:MODEL.id,file:MODEL.file,bytes:MODEL.bytes,dimension:MODEL.dimension,license:MODEL.license,installed:asset.installed,reason:asset.reason},runtime:{name:'llama.cpp',mode:cpuOnly?'cpu':'auto',version:hostOnly?'host':RUNTIME.version,release:hostOnly?'host':RUNTIME.release,platform:platformKey(platform,arch),installed:Boolean(binding||runtimeBinary),source:binding?'dshm-llama-cpp':runtimeSource||'missing'},server:{running,...(binding?{standby:Boolean(available&&session?.standby()),transport:'stdio'}:{}),preparing:Boolean(startingPromise||installPromise||installReservations),ready:available,host:available&&!binding?'127.0.0.1':'',port:available?port:0,acceleration:available&&embeddingAcceleration?{...embeddingAcceleration}:null},progress:{...progress},supported:Boolean(binding||supported())}
  }
  async function inspect(){
    assertModelStorage();validateLocalDataPath(modelRoot,{allowMissing:true})
    if(!runtimeBinary&&!runtimeJob)await loadInstalledRuntime()
    const value=status()
    // status() has already read the actual current managed file.
    value.runtime.installed=Boolean(binding||runtimeBinary)
    value.runtime.gpuBackend=gpuBackend;value.runtime.gpuInstalled=Boolean(await installedVisionGpu());value.runtime.gpuPreparation=gpuPreparation
    assertModelStorage();return value
  }
  // Keep the executable in the existing managed runtime root. The V2 model
  // route is independent of the Embedding file and uses the same lease.
  const visionDirectory=model=>model.upstream?join(visionRoot,model.id,'upstream-'+model.revision):join(visionRoot,model.id)
  const visionPath=(model,asset)=>join(visionDirectory(model),asset.file)
  const upstreamReceiptPath=model=>join(visionRoot,model.id,'trusted-upstream.json')
  async function safeVisionDir(model,{create=false}={}){
    assertModelStorage()
    for(const dir of [...new Set([visionRoot,join(visionRoot,model.id),visionDirectory(model)])]){
      validateLocalDataPath(dir,{allowMissing:create})
      if(create)await mkdir(dir,{recursive:true,mode:0o700})
      const info=await lstat(dir)
      if(!info.isDirectory()||info.isSymbolicLink())throw Error('视觉模型目录不是安全的普通目录')
    }
  }
  async function readUpstreamReceipt(model){
    assertModelStorage();validateLocalDataPath(visionDirectory(model),{allowMissing:true})
    const path=upstreamReceiptPath(model);safeFile(path)
    const info=await lstat(path).catch(error=>{if(error.code==='ENOENT')return null;throw error})
    if(!info)return null
    if(info.size>65536)throw Error('可信上游视觉版本记录过大')
    return parseTrustedVisionReceipt(model.id,JSON.parse(await readFile(path,'utf8')))
  }
  async function writeUpstreamReceipt(model,receipt){
    const valid=parseTrustedVisionReceipt(model.id,receipt)
    await safeVisionDir(model,{create:true})
    const path=upstreamReceiptPath(model),temp=path+'.'+randomBytes(8).toString('hex')+'.tmp'
    try{safeFile(path);await writeFile(temp,JSON.stringify(valid),{flag:'wx',mode:0o600});await safeVisionDir(model);safeFile(path);safeFile(temp);await rename(temp,path)}
    finally{await rm(temp,{force:true}).catch(()=>{})}
  }
  // Discovery is explicit and read-only. A second owner confirmation pins
  // the exact returned revision before any candidate model bytes are fetched.
  async function discoverVisionFallback(id){
    const model=getLlamaVisionModel(id);if(!model)throw Error('不支持的视觉模型')
    const release=beginEmbeddingMaintenance()
    try{
      const saved=await readUpstreamReceipt(model)
      if(saved)return saved
      if(!fixedVisionFailures.has(id))throw Error('请先尝试固定版本下载')
      const receipt=await discoverTrustedVisionRevision(id,{fetchImpl,signal:lifetime.signal,cached:upstreamOffers.get(id)})
      lifetime.signal.throwIfAborted();assertModelStorage();upstreamOffers.set(id,receipt);return receipt
    }finally{release()}
  }
  async function visionAssetOnDisk(path,asset){
    for(const version of visionAssetVersions(asset))if(await existingFile(path,version.bytes))return version
    return null
  }
  async function verifiedVisionAsset(path,asset){
    const version=await visionAssetOnDisk(path,asset)
    return version&&await hashFile(path)===version.sha256?version:null
  }
  async function visionFilesPresent(model){
    try{await safeVisionDir(model);return (await Promise.all([model.weights,model.mmproj].map(a=>visionAssetOnDisk(visionPath(model,a),a)))).every(Boolean)}catch{return false}
  }
  async function visionResourceStatus(model){
    let hasResources=false,filesPresent=true,retainedBytes=0,totalBytes=0,legacyRetainedBytes=0
    try{
      await safeVisionDir(model)
      for(const asset of [model.weights,model.mmproj]){
        const target=visionPath(model,asset)
        const [final,...parts]=await Promise.all([target,...visionAssetVersions(asset).map(v=>target+visionAssetPartSuffix(v))].map(path=>lstat(path).catch(e=>{if(e.code==='ENOENT')return null;throw e})))
        const regular=info=>Boolean(info?.isFile()&&!info.isSymbolicLink())
        const complete=regular(final)&&visionAssetSizeMatches(asset,final.size)
        hasResources=hasResources||Boolean(regular(final)||parts.some(regular))
        filesPresent=filesPresent&&complete
        // Never add prefixes belonging to different versions together.
        retainedBytes+=complete?final.size:regular(parts[0])&&parts[0].size<=asset.bytes?parts[0].size:0
        totalBytes+=complete?final.size:asset.bytes
        if(asset.legacy&&regular(parts[1])&&parts[1].size<=asset.legacy.bytes)legacyRetainedBytes+=parts[1].size
      }
      return {hasResources,filesPresent,retainedBytes,legacyRetainedBytes,bytes:totalBytes}
    }catch{return {hasResources:false,filesPresent:false,retainedBytes:0}}
  }
  async function markVisionApproved(id,testedAt){
    const result=visionResults.get(id)
    if(!result?.answer||result.finishReason!=='stop'||result.testedAt!==testedAt)throw Error('图片验收记录已变化')
    if(result.upstreamIdentity){
      const release=beginEmbeddingMaintenance()
      try{
        const fixed=getLlamaVisionModel(id),receipt=await readUpstreamReceipt(fixed)
        if(!receipt||trustedVisionIdentity(receipt)!==result.upstreamIdentity)throw Error('上游配套资源已变化，请重新验收')
        const model=trustedVisionModel(receipt);await safeVisionDir(model)
        for(const asset of [model.weights,model.mmproj])if(!await verifiedVisionAsset(visionPath(model,asset),asset))throw Error('上游视觉资源完整性校验失败')
        await writeUpstreamReceipt(fixed,{...receipt,approved:true})
      }finally{release()}
    }
    visionResults.set(id,{...result,status:'approved'})
  }
  function rejectVision(id,testedAt){
    assertModelStorage()
    const result=visionResults.get(id)
    if(visionJob||!result||result.status==='approved'||result.testedAt!==testedAt)throw Error('图片验收记录已变化，请重新检查')
    visionResults.delete(id)
    if(visionProgress.model===id)touchVision({phase:'assets-verified',lastError:''})
  }
  async function removeVisionUpstream(id){
    const fixed=getLlamaVisionModel(id);if(!fixed)throw Error('不支持的视觉模型')
    const release=beginEmbeddingMaintenance()
    try{
      const receipt=await readUpstreamReceipt(fixed)
      if(!receipt||receipt.approved)throw Error('只允许放弃未认可的上游候选')
      const model=trustedVisionModel(receipt)
      validateLocalDataPath(visionDirectory(model),{allowMissing:true})
      const paths=[model.weights,model.mmproj].flatMap(asset=>{const path=visionPath(model,asset);return [path,path+visionAssetPartSuffix(asset)]})
      for(const path of [...paths,upstreamReceiptPath(fixed)]){safeFile(path);const info=await lstat(path).catch(e=>{if(e.code==='ENOENT')return null;throw e});if(info&&(!info.isFile()||info.isSymbolicLink()))throw Error('非普通模型文件，拒绝删除')}
      for(const path of [...paths,upstreamReceiptPath(fixed)]){assertModelStorage();validateLocalDataPath(dirname(path),{allowMissing:true});safeFile(path);await rm(path,{force:true})}
      visionResults.delete(id);upstreamOffers.delete(id)
      if(visionProgress.model===id)touchVision({phase:'idle',asset:'',downloadedBytes:0,totalBytes:0,modelDownloadedBytes:0,modelTotalBytes:0,percent:0,lastError:''})
    }finally{release()}
  }
  async function removeVisionAssets(id){
    const model=getLlamaVisionModel(id)
    if(!model)throw Error('不支持的视觉模型')
    const release=beginEmbeddingMaintenance()
    try{
      await safeVisionDir(model)
      const receipt=await readUpstreamReceipt(model),candidate=receipt?trustedVisionModel(receipt):null
      if(candidate)validateLocalDataPath(visionDirectory(candidate),{allowMissing:true})
      const paths=[model,...(candidate?[candidate]:[])].flatMap(row=>[row.weights,row.mmproj].flatMap(asset=>{const path=visionPath(row,asset);return [path,...visionAssetVersions(asset).map(v=>path+visionAssetPartSuffix(v))]}))
      if(receipt)paths.push(upstreamReceiptPath(model))
      for(const path of paths){const info=await lstat(path).catch(e=>{if(e.code==='ENOENT')return null;throw e});if(info&&(!info.isFile()||info.isSymbolicLink()))throw Error('非普通模型文件，拒绝删除')}
      cancelPending('vision',id);visionResults.delete(id);fixedVisionFailures.delete(id);upstreamOffers.delete(id)
      for(const path of paths){assertModelStorage();validateLocalDataPath(dirname(path),{allowMissing:true});safeFile(path);await rm(path,{force:true})}
      if(visionProgress.model===id)touchVision({phase:'idle',asset:'',downloadedBytes:0,totalBytes:0,modelDownloadedBytes:0,modelTotalBytes:0,percent:0,lastError:''})
    }finally{release()}
  }
  function beginEmbeddingMaintenance(){
    if(closing||visionJob||visionChild||embeddingMaintenance||runtimeJob||startingPromise||installReservations||installPromise||removingAssets)throw Error('共享运行时正在维护，请等待当前操作结束')
    embeddingMaintenance=true
    return ()=>{embeddingMaintenance=false}
  }
  function importVisionModel(id,assetKey,stream,{contentLength=0}={}){
    const model=getLlamaVisionModel(id),asset=['weights','mmproj'].includes(assetKey)?model?.[assetKey]:null
    if(!asset)throw Error('不支持的内置视觉模型文件')
    const release=beginEmbeddingMaintenance(),abort=new AbortController()
    visionAbort=abort;visionAction='import'
    const interrupt=()=>stream.destroy?.(abort.signal.reason||Error('导入已取消'))
    abort.signal.addEventListener('abort',interrupt,{once:true})
    touchVision({phase:'importing-model',model:id,asset:asset.file,downloadedBytes:0,totalBytes:asset.bytes,modelDownloadedBytes:0,modelTotalBytes:0,percent:0,lastError:''})
    visionJob=Promise.resolve().then(async()=>{
      try{
        await safeRoot();await safeVisionDir(model,{create:true})
        if(await readUpstreamReceipt(model))throw Error('已有上游候选版本；请先完成其验收或删除所选型号，不混用固定导入文件')
        const target=visionPath(model,asset)
        const result=await importFixedAsset(stream,target,asset,{contentLength,signal:abort.signal,guard:()=>{assertModelStorage();validateLocalDataPath(dirname(target));safeFile(target)},report:touchVision})
        cancelPending('vision',id);visionResults.delete(id)
        const complete=await visionFilesPresent(model)
        touchVision({phase:complete?'assets-present':'asset-imported',downloadedBytes:result.bytes,totalBytes:result.bytes,percent:100,lastError:''})
        return result
      }catch(error){touchVision({phase:abort.signal.aborted?'cancelled':'error',lastError:clean(error?.message||error,220)});throw error}
      finally{abort.signal.removeEventListener('abort',interrupt);visionJob=null;visionAbort=null;visionAction='';release()}
    })
    return visionJob
  }
  async function visionModelStatus(fixed){
    const original=await visionResourceStatus(fixed),receipt=await readUpstreamReceipt(fixed)
    const candidate=receipt?trustedVisionModel(receipt):null
    const resources=candidate?await visionResourceStatus(candidate):null
    // Only an explicitly approved candidate is the production choice. A
    // staged candidate can be tested, but cannot silently replace fixed bytes.
    const selected=resources?.filesPresent||receipt?.approved?resources:original.filesPresent?original:resources||original
    return {id:fixed.id,name:fixed.name,bytes:fixed.weights.bytes+fixed.mmproj.bytes,
      assets:{weights:{file:fixed.weights.file,bytes:fixed.weights.bytes,acceptedBytes:visionAssetVersions(fixed.weights).map(v=>v.bytes)},mmproj:{file:fixed.mmproj.file,bytes:fixed.mmproj.bytes,acceptedBytes:visionAssetVersions(fixed.mmproj).map(v=>v.bytes)}},
      ...selected,hasResources:Boolean(original.hasResources||resources?.hasResources||receipt),
      productionReady:receipt?.approved?resources?.filesPresent===true:original.filesPresent,
      trustedUpstream:receipt?{revision:receipt.revision,approved:receipt.approved,filesPresent:resources?.filesPresent===true,bytes:receipt.weights.bytes+receipt.mmproj.bytes}:null,
      upstreamFallbackAvailable:receipt?(!resources?.filesPresent||visionProgress.model===fixed.id&&visionProgress.phase==='error'):fixedVisionFailures.has(fixed.id),result:visionResults.get(fixed.id)||null}
  }
  async function visionStatus(){
    assertModelStorage()
    if(!runtimeBinary&&!visionJob&&!installPromise&&!removingAssets&&!embeddingMaintenance&&!runtimeJob)await loadInstalledRuntime()
    return {ok:true,supported:supported(),experimental:false,productionEnabled:true,busy:Boolean(visionJob||visionChild||removingAssets||embeddingMaintenance),verifyBusy:Boolean(visionJob||visionChild||installPromise||removingAssets||embeddingMaintenance||runtimeJob||startingPromise||installReservations),visionBusy:Boolean((visionJob||visionChild)&&visionAction!=='production'),productionBusy:visionAction==='production',
      runtime:{version:hostOnly?'host':RUNTIME.version,source:runtimeSource||'missing',mode:cpuOnly?'cpu':'auto',installed:Boolean(runtimeBinary),gpuBackend,gpuInstalled:Boolean(await installedVisionGpu()),gpuPreparation,lastLaunch:lastVisionLaunch?{...lastVisionLaunch}:null},progress:{...visionProgress},models:await Promise.all(LLAMA_VISION_MODELS.map(visionModelStatus))}
  }
  function runVision(action,id,{resume=false,upstreamRevision='',production=false}={}){
    if(closing)throw Error('运行时正在关闭')
    if(binding)throw Error('鸿蒙语义组件不支持视觉，请使用已配置的视觉服务')
    const fixed=getLlamaVisionModel(id);let model=fixed,receipt=null
    if(!model||!['install','verify'].includes(action))throw Error('仅支持 Qwen3.5 2B / 4B 内置视觉')
    if(visionJob||visionChild||removingAssets||embeddingMaintenance||(action==='verify'&&(installPromise||runtimeJob||startingPromise||installReservations)))throw Error('共享运行时正在安装或测试，请等待当前任务结束')
    const token=visionToken=action==='install'&&!upstreamRevision?intents?.claim('vision',id,{resume}):null
    let interrupted=false
    const abort=new AbortController();visionAbort=abort;visionAction=action
    touchVision({phase:'preparing',model:id,asset:'',downloadedBytes:0,totalBytes:0,modelDownloadedBytes:0,modelTotalBytes:0,percent:0,lastError:''})
    visionResults.delete(id);lastVisionLaunch=null
    let completedBytes=0,currentAsset=null,totalModelBytes=model.weights.bytes+model.mmproj.bytes
    const report=patch=>{
      if(action==='install'&&currentAsset){
        const n=Math.min(currentAsset.bytes,Math.max(0,Number(patch.downloadedBytes??visionProgress.downloadedBytes)||0))
        touchVision({...patch,modelDownloadedBytes:completedBytes+n,modelTotalBytes:totalModelBytes})
      }else if(action==='install'&&completedBytes){
        // Later runtime/GPU preparation must not reset the completed model
        // bytes. Its own asset/phase still describes the remaining work.
        touchVision({...patch,modelDownloadedBytes:completedBytes,modelTotalBytes:totalModelBytes})
      }else touchVision(patch)
    }
    visionJob=(async()=>{
      try{
        if(action==='install'){
          await safeRoot();await safeVisionDir(fixed,{create:true})
          const saved=await readUpstreamReceipt(fixed)
          if(upstreamRevision){
            receipt=saved||upstreamOffers.get(id)
            if(!receipt||receipt.revision!==upstreamRevision)throw Error('上游候选版本已变化，请重新查询确认')
            if(!saved&&!fixedVisionFailures.has(id))throw Error('请先尝试固定版本下载')
            model=trustedVisionModel(receipt);totalModelBytes=model.weights.bytes+model.mmproj.bytes
            if(!saved)await writeUpstreamReceipt(fixed,receipt)
            await safeVisionDir(model,{create:true});cancelPending('vision',id)
          }else if(saved?.approved)throw Error('已使用认可的上游版本，不会自动替换')
          await acquireRuntime({signal:abort.signal,report})
        }else{
          const saved=await readUpstreamReceipt(fixed)
          if(saved&&(saved.approved||!production&&await visionFilesPresent(trustedVisionModel(saved)))){receipt=saved;model=trustedVisionModel(saved)}
          if(!await visionFilesPresent(model)||!await loadInstalledRuntime())throw Error('视觉资源尚未安装，请先点击下载并校验')
        }
        if(!resume)await prepareSystemRuntime({signal:abort.signal,report})
        for(const asset of [model.weights,model.mmproj]){
          abort.signal.throwIfAborted()
          await safeVisionDir(model)
          const path=visionPath(model,asset)
          currentAsset=asset
          const present=await visionAssetOnDisk(path,asset)
          const partInfo=present?null:await lstat(path+visionAssetPartSuffix(asset)).catch(e=>{if(e.code==='ENOENT')return null;throw e})
          const retained=present?present.bytes:partInfo?.isFile()&&!partInfo.isSymbolicLink()&&partInfo.size<=asset.bytes?partInfo.size:0
          report({phase:'verifying-assets',asset:asset.file,downloadedBytes:retained,totalBytes:present?.bytes||asset.bytes,percent:Math.min(99,Math.floor(retained/(present?.bytes||asset.bytes)*100))})
          if(present&&await hashFile(path)===present.sha256){totalModelBytes+=present.bytes-asset.bytes;completedBytes+=present.bytes;currentAsset=null;continue}
          if(action==='verify')throw Error('视觉资源完整性校验失败，请重新下载')
          // The old unnamed .part belongs to the previous pin. Recover a
          // fully verified old download offline, or preserve it untouched.
          // New downloads never append to that prefix.
          if(asset.legacy){
            const legacy=asset.legacy,part=path+visionAssetPartSuffix(legacy)
            safeFile(part);safeFile(path)
            if(await existingFile(part,legacy.bytes)&&await recoverCompletedPart(part,path,{expectedBytes:legacy.bytes,sha256:legacy.sha256,signal:abort.signal,assertModelStorage:()=>{assertModelStorage();validateLocalDataPath(dirname(path));safeFile(part);safeFile(path)}})){
              totalModelBytes+=legacy.bytes-asset.bytes;completedBytes+=legacy.bytes;currentAsset=null;continue
            }
          }
          const url=llamaVisionAssetUrl(model,asset)
          try{await downloadModelAsset(model.repo,asset,path,[url.replace('https://huggingface.co/','https://hf-mirror.com/'),url],{partSuffix:visionAssetPartSuffix(asset),label:asset.file,signal:abort.signal,report})}
          catch(error){if(!model.upstream&&!abort.signal.aborted){assertModelStorage();await safeVisionDir(fixed);fixedVisionFailures.add(id)}throw error}
          completedBytes+=asset.bytes;currentAsset=null
        }
        abort.signal.throwIfAborted()
        // Only explicit model preparation/verification downloads a new runtime.
        // Ordinary background reads never start a surprise download.
        if(!cpuOnly)await acquireRuntime({signal:abort.signal,report,gpu:true})
        abort.signal.throwIfAborted()
        if(action==='verify'){
          const options=await visionRuntimeOptions(model,abort.signal,phase=>report({phase,asset:'',downloadedBytes:0,totalBytes:0,percent:0}))
          const result=await runLlamaVisionImageTest(options)
          visionResults.set(id,{...result,acceleration:lastVisionLaunch,status:'manual-review-required',testedAt:new Date().toISOString(),...(receipt?{upstreamRevision:receipt.revision,upstreamIdentity:trustedVisionIdentity(receipt)}:{})})
        }
        if(action==='install'&&!model.upstream)fixedVisionFailures.delete(id)
        report({phase:action==='install'?'assets-verified':'awaiting-review',asset:'',downloadedBytes:0,totalBytes:0,modelDownloadedBytes:action==='install'?completedBytes:0,modelTotalBytes:action==='install'?completedBytes:0,percent:100,lastError:''})
        return action==='verify'?visionResults.get(id):undefined
      }catch(error){interrupted=resumeVisionOnClose&&abort.signal.aborted;report({phase:abort.signal.aborted?'cancelled':'error',lastError:abort.signal.aborted?'操作已取消，可重新尝试':clean((currentAsset?currentAsset.file+'：':'')+String(error?.message||error),220)});throw error}
      finally{finishIntent('vision',token,interrupted);visionToken=null;visionJob=null;visionAbort=null;if(!visionChild)visionAction=''}
    })()
    return visionJob
  }
  // Only a trusted in-process caller may lease the native server. No URL,
  // executable, weights or credentials come from MCP arguments or settings.
  // Keep the existing exclusive maintenance/verification reservation until
  // the consumer settles AND the owned process confirms closure.
  function withVisionRuntime(id,consume,{signal}={}){
    signal?.throwIfAborted();if(closing)throw new VideoReadFailure('vision-native-runtime-unavailable','运行时正在关闭')
    const fixed=getLlamaVisionModel(id)
    if(!fixed||typeof consume!=='function')throw new VideoReadFailure('vision-native-model-unavailable','未选择受管视觉模型或调用方不可用')
    const occupied=visionJob?(visionAction==='production'?'视觉推理':'视觉资源准备或验收'):
      visionChild?'视觉子进程退出':removingAssets?'资源移除':embeddingMaintenance?'向量模型维护':
      installPromise||installReservations?'向量模型安装':runtimeJob?'运行时准备':startingPromise?'向量模型启动':''
    if(occupied){
      const failure=new VideoReadFailure('vision-native-runtime-busy','共享运行时正在等待'+occupied+'结束，请稍后重试')
      failure.occupied=occupied
      throw failure
    }
    const abort=new AbortController();visionAbort=abort;visionAction='production'
    const cancel=()=>abort.abort();signal?.addEventListener('abort',cancel,{once:true})
    visionJob=Promise.resolve().then(async()=>{
      try{
        const receipt=await readUpstreamReceipt(fixed),model=receipt?.approved?trustedVisionModel(receipt):fixed
        if(!await visionFilesPresent(model)||!await loadInstalledRuntime())throw new VideoReadFailure('vision-native-assets-unavailable','视觉资源尚未安装，请先点击下载并校验')
        for(const asset of [model.weights,model.mmproj]){
          abort.signal.throwIfAborted();await safeVisionDir(model)
          const path=visionPath(model,asset)
          if(!await verifiedVisionAsset(path,asset))throw new VideoReadFailure('vision-native-assets-invalid','视觉资源完整性校验失败，请重新下载')
        }
        const options=await visionRuntimeOptions(model,abort.signal)
        return await withPreferredLlamaVisionRuntime(options,consume)
      }finally{signal?.removeEventListener('abort',cancel);visionJob=null;visionAbort=null;if(!visionChild)visionAction=''}
    })
    return visionJob
  }
  function cancelVision({allowProduction=true}={}){if(!allowProduction&&visionAction==='production')return false;if(visionAbort){resumeVisionOnClose=false;try{if(visionToken)intents.cancelActive('vision',visionToken)}finally{visionAbort.abort()}return true}if(visionChild){try{visionChild.kill('SIGKILL')}catch{};return true}return cancelPending('vision')}
  return {...(binding?{documentBatchSize:1}:{}),modelAssetStatus,install,resumeInstall,resumeVisionInstall,shutdown,reserveEmbeddingInstall,cancelInstallAndWait,start,stop,stopAndWait,cancelInstall,importModel,importVisionModel,removeAssets,embedDocuments,embedQuery,status,inspect,visionStatus,discoverVisionFallback,runVision,withVisionRuntime,cancelVision,rejectVision,markVisionApproved,removeVisionAssets,removeVisionUpstream,beginEmbeddingMaintenance,paths:{root,modelRoot,modelPath,runtimeDir,bundledRuntimeDir,visionRoot},model:MODEL,runtime:RUNTIME}
}

export const __test={runtimeDownloadUrls,resolveModelScopeSource,modelScopeFileUrl,contentAddressedModelUrl,MODEL,RUNTIME,QUERY_INSTRUCTION,platformKey,runtimeAsset,visionGpuAsset,validateArchiveNames,clean,recoverCompletedPart,importFixedAsset,embeddingLaunchArgs,startPreferredEmbedding,embeddingExitReason,prepareGoLlamaSystemRuntime,publishDownloadedPart}
