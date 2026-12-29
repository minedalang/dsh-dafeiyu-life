/**
 * Real, bounded runtime probes for the currently active core or external model routes.
 * No download, installation, video browsing, account access or deletion.
 * A returned image answer always requires owner review before cleanup approval.
 */
import {existsSync,lstatSync,readdirSync,realpathSync} from 'node:fs'
import {join,resolve,relative,sep,isAbsolute} from 'node:path'
import {spawn} from 'node:child_process'
import {isolatedProbeArgs} from './dshm-runtime.mjs'
import {storageDataPath,storageLayoutStatus} from './storage-layout.mjs'
import {largeDataStatus} from './storage-large-data-v2.mjs'
import {probeVisionCacheAccess} from './storage-vision-cache-access.mjs'
import {verifyVisionPythonCacheRoute} from './storage-vision-runtime-check.mjs'
import {getLlamaVisionModel} from './llama-vision-catalog.mjs'
import {inspectWhisperModelDirectory} from './video-dependencies.mjs'

const within=(parent,child)=>{const r=relative(parent,child);return r===''||r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r)}
const safeError=e=>String(e?.message||e||'未知错误').replace(/[\x00-\x1f]/g,' ').slice(0,210)
const PYTHON_CHECK=`import json,os,sys\nfrom faster_whisper import WhisperModel\nimport numpy as np\nm=WhisperModel(sys.argv[1],device='cpu',compute_type='int8',local_files_only=True)\ns,i=m.transcribe(np.zeros(16000,dtype=np.float32),language='zh',beam_size=1,vad_filter=False)\nlist(s)\nprint(json.dumps({'loaded':True,'inferred':True}))\n`
export function findLocalWhisperModel({root,model,customPath=''}){
 const v2=largeDataStatus(root),layout=storageLayoutStatus(root),whisper=layout.domains.whisper
 // No external V1/V2 route means the existing core .hf-cache is authoritative.
 // Do not force users to migrate large models merely to verify their current runtime.
 const chosen=String(customPath||'').trim()
 if(chosen){
  const p=resolve(chosen)
  const allowedRoot=v2.configured?v2.whisperHome:whisper.configured?whisper.root:root
  if(!within(allowedRoot,p))throw Error('当前 Whisper 自定义路径不属于已配置的生效存储位置')
  if(!existsSync(join(p,'model.bin'))||!existsSync(join(p,'config.json')))throw Error('自定义 Whisper 模型文件缺失')
  return p
 }
 if(!/^(tiny|base|small|medium|large-v3)$/.test(String(model)))throw Error('Whisper 模型配置不在允许范围')
 const activeWhisperHome=v2.configured?v2.whisperHome:storageDataPath(root,'.hf-cache')
 const allowedRoot=v2.configured?activeWhisperHome:whisper.configured?whisper.root:root
 const snapshots=join(activeWhisperHome,'hub',`models--Systran--faster-whisper-${model}`,'snapshots')
 if(!existsSync(snapshots)||lstatSync(snapshots).isSymbolicLink())throw Error('当前生效目录缺少选定 Whisper 模型快照')
 for(const name of readdirSync(snapshots).slice(0,32)){
  const dir=join(snapshots,name)
  if(!lstatSync(dir).isDirectory()||lstatSync(dir).isSymbolicLink()||!within(allowedRoot,realpathSync(dir)))continue
  if(existsSync(join(dir,'model.bin'))&&existsSync(join(dir,'config.json')))return dir
 }
 throw Error('当前生效目录未找到完整的本地 Whisper 模型；不会联网重新下载')
}
export function spawnPythonProbe({python,modelDir,env=process.env,timeoutMs=150000,spawnImpl=spawn}={}){
 return new Promise(resolve=>{
  if(!python||!existsSync(python))return resolve({ok:false,reason:'Whisper Python 环境不存在；本次不重建依赖'})
  let child,done=false,output='',errors=''
  const finish=r=>{if(!done){done=true;clearTimeout(timer);resolve(r)}}
  let timer
  try{child=spawnImpl(python,isolatedProbeArgs(python,env,PYTHON_CHECK,modelDir),{
    shell:false,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...env,HF_HUB_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',TRANSFORMERS_OFFLINE:'1'},
  })}catch(e){return finish({ok:false,reason:safeError(e)})}
  timer=setTimeout(()=>{try{child.kill()}catch{}finish({ok:false,reason:'Whisper 本地加载与推理超时'})},timeoutMs)
  child.stdout?.on('data',b=>{output=(output+String(b)).slice(-1000)})
  child.stderr?.on('data',b=>{errors=(errors+String(b)).slice(-1000)})
  child.on('error',e=>finish({ok:false,reason:safeError(e)}))
  child.on('close',code=>finish(code===0&&output.includes('"inferred": true')
    ?{ok:true,reason:'本地模型已实际加载，并完成 1 秒无语音样本推理（不联网）'}
    :{ok:false,reason:'Whisper 本地推理失败（退出码 '+String(code)+'）：'+safeError(errors)}))
 })
}
// The same fixed-asset manager used for production must point at the currently
// authenticated V2 library. A previous image test is not a migration test.
function assertNativeMigrationRoute(root,runtime,id){
 const storage=largeDataStatus(root)
 const expectedVisionRoot=storage.configured?storage.visionModelDir:storageDataPath(root,'embedding-runtime','vision-models')
 if(!getLlamaVisionModel(id)||!runtime?.paths?.visionRoot||
    resolve(runtime.paths.visionRoot)!==resolve(expectedVisionRoot))
  throw Error('内置视觉仍未指向当前生效模型目录，请重启 DSH 后重新验证')
 return {...storage,activeVisionRoot:expectedVisionRoot}
}
export async function nativeMigrationReviewEvidence({root,runtime,model,reviewId}={}){
 assertNativeMigrationRoute(root,runtime,model)
 const state=await runtime.visionStatus()
 const row=state.models?.find(x=>x.id===model)
 if(state.busy||!state.runtime?.installed||!row?.filesPresent||!row.result?.answer||
    row.result.finishReason!=='stop'||row.result.testedAt!==reviewId)
  throw Error('本次内置视觉图片验收已失效，请重新检测')
 assertNativeMigrationRoute(root,runtime,model)
 return row.result
}
export async function verifyRelocatedModelRuntime({root,asrPython,asrModel='small',asrModelPath='',embeddingRuntime,
 visionEnabled=false,visionMode='independent_dsh',visionDshReview,visionLocalModels,visionLocalModel='',visionThinking='off',
 pythonProbe=spawnPythonProbe,visionCacheProbe=probeVisionCacheAccess,verifyCurrentCustomWhisper=false,
 visionPython='',visionPythonEnv=process.env,visionPipelineProbe=verifyVisionPythonCacheRoute,onProgress=async()=>{}}={}){
 const status=storageLayoutStatus(root)
 const v2=largeDataStatus(root),paths=['whisper','embedding','media'].map(x=>status.domains[x])
 const legacyConfigured=paths.filter(x=>x.configured)
 // Keep the old V1 compatibility guard when a partial/ambiguous split exists.
 // A completely unmigrated installation is a valid core-only runtime layout.
 if(!v2.configured&&legacyConfigured.length>0&&
    (legacyConfigured.length!==paths.length||new Set(paths.map(x=>resolve(x.root))).size!==1))
  throw Error('旧版模型分区不完整或位置不一致；请先核对存储路由，不能猜测当前模型位置')
 const storageMode=v2.configured?'external-large-data':legacyConfigured.length?'legacy-model-partition':'core'
 const checks={whisper:{ok:false},embedding:{ok:false},vision:{ok:false},visionCache:{ok:false},visionPipeline:{ok:false}}
 const start=stage=>onProgress(stage,'active')
 const settle=stage=>{const item=checks[stage];return onProgress(stage,item.pendingReview?'review':item.notApplicable?'skipped':item.ok===true?'done':'error')}
 await start('visionCache')
 try{visionCacheProbe(storageDataPath(root,'vision-cache'));checks.visionCache={ok:true,reason:'生效视觉缓存已通过创建、原子替换和清理检查'}}
 catch(e){checks.visionCache={ok:false,reason:'视觉缓存写入检查失败，禁止清理旧副本（'+(e.reason||'WRITE_FAILED')+'）'}}
 await settle('visionCache')
 await start('visionPipeline')
 // The JS file probe alone is insufficient: the production video reader is a
 // different Python process with its own environment and cache writer.
 if(!visionEnabled){
  checks.visionPipeline={ok:true,notApplicable:true,reason:'视觉识别未开启；视频 Python 运行链路无需验收'}
 }else{
  try{checks.visionPipeline=await visionPipelineProbe({root,python:visionPython,env:visionPythonEnv})}
  catch{checks.visionPipeline={ok:false,code:'python_process_failed',reason:'视频 Python 路径实测无法完成'}}
 }
 await settle('visionPipeline')
 await start('whisper')
 try{
  const currentCustom=verifyCurrentCustomWhisper&&String(asrModelPath||'').trim()
  let modelDir
  if(currentCustom){
   const selected=inspectWhisperModelDirectory(asrModelPath)
   if(!selected.ok)throw Error('当前自定义 Whisper 模型目录无效或文件缺失')
   modelDir=selected.path
  }else modelDir=findLocalWhisperModel({root,model:asrModel,customPath:asrModelPath})
  checks.whisper=await pythonProbe({python:asrPython,modelDir,
    env:{...process.env,HF_HOME:storageDataPath(root,'.hf-cache')}})
  if(currentCustom)checks.whisper={...checks.whisper,source:'custom-path',migrationVerified:false,
   reason:checks.whisper.ok?'当前自定义 Whisper 目录实际推理通过；不代表已迁移，须保留原目录':checks.whisper.reason}
 }catch(e){checks.whisper={ok:false,reason:safeError(e)}}
 await settle('whisper')
 await start('embedding')
 let embeddingStarted=false
 try{
  if(!embeddingRuntime)throw Error('Embedding 运行时未接入')
  // A healthy vector from an old cached process is not proof of the new disk.
  const expectedEmbeddingRoot=storageDataPath(root,'embedding-runtime')
  const expectedModelRoot=v2.configured?v2.embeddingModelDir:expectedEmbeddingRoot
  if(!embeddingRuntime.paths?.root||resolve(embeddingRuntime.paths.root)!==resolve(expectedEmbeddingRoot)||
   resolve(embeddingRuntime.paths.modelRoot||embeddingRuntime.paths.root)!==resolve(expectedModelRoot))
   throw Error('Embedding 运行时仍指向旧位置；请重启 DSH 后再验证')
  const previouslyReady=embeddingRuntime.status().server.ready===true
  if(!previouslyReady){await embeddingRuntime.start();embeddingStarted=true}
  const vector=await embeddingRuntime.embedQuery('DSH 数据迁移后的语义检索自检')
  if(vector?.length!==1024||Array.from(vector).some(n=>!Number.isFinite(n)))throw Error('Embedding 推理向量无效')
  checks.embedding={ok:true,reason:'已从当前生效目录实际启动或复用 Embedding，并得到 1024 维有效向量'}
 }catch(e){checks.embedding={ok:false,reason:safeError(e)}}
 finally{if(embeddingStarted)await embeddingRuntime.stopAndWait().catch(()=>{})}
 await settle('embedding')
 await start('vision')
 if(!checks.visionPipeline.ok){
  checks.vision={ok:false,reason:'视频 Python 迁移路径未通过实测，不将单独的模型识图视为整条视频观察链路正常'}
 }else if(!visionEnabled){
  checks.vision={ok:true,notApplicable:true,reason:'视觉识别未开启；仅校验迁移后的视觉缓存文件，不冒充图片识别成功'}
 }else if(visionMode==='independent_dsh'){
  try{const r=await visionDshReview.verify();checks.vision={ok:false,pendingReview:r.awaitingReview===true,reviewId:r.reviewId,
    mode:'independent_dsh',reason:'已完成真实图片识别；需本人检查识别内容后确认'} }
  catch(e){checks.vision={ok:false,reason:safeError(e)}}
 }else if(visionMode==='independent_local'){
  try{const r=await visionLocalModels.verifyId(visionLocalModel,{thinkingMode:visionThinking});checks.vision={ok:false,
    pendingReview:r.awaitingReview===true,reviewId:r.reviewId,mode:'independent_local',model:visionLocalModel,
    reason:'已完成 Ollama 图片识别；需本人检查识别内容后确认'} }
  catch(e){checks.vision={ok:false,reason:safeError(e)}}
  }else if(visionMode==='independent_native'){
  try{
   assertNativeMigrationRoute(root,embeddingRuntime,visionLocalModel)
   const result=await embeddingRuntime.runVision('verify',visionLocalModel,{production:true})
   const reviewId=result?.testedAt
   if(!reviewId)throw Error('未取得本轮内置视觉实际图片识别结果')
   await nativeMigrationReviewEvidence({root,runtime:embeddingRuntime,model:visionLocalModel,reviewId})
   checks.vision={ok:false,pendingReview:true,reviewId,mode:'independent_native',model:visionLocalModel,
    reason:'已从当前生效模型目录加载内置视觉并完成图片识别；需本人检查识别内容后确认'}
  }catch(e){checks.vision={ok:false,mode:'independent_native',reason:safeError(e)}}
 }else checks.vision={ok:false,reason:'未知视觉运行模式；拒绝以未验证状态清理旧副本'}
 await settle('vision')
 return {ok:true,checks,ready:Object.values(checks).every(x=>x.ok===true),
  target:v2.configured?v2.target:legacyConfigured.length?paths[0].root:status.root,storageMode,
  storageLabel:v2.configured?'外置大型数据区':storageMode==='legacy-model-partition'?'现有模型分区':'核心运行区'}
}
