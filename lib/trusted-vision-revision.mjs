import {hostFetch} from './host-network.mjs'
// The canonical HF repository, not a download mirror, authorizes candidate
// bytes. A candidate never changes the bundled fixed catalogue.
import {readFile} from 'node:fs/promises'
import {getLlamaVisionModel,visionAssetMatches} from './llama-vision-catalog.mjs'
const commit=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value)
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
const ASSETS=['weights','mmproj']
export function parseTrustedVisionReceipt(id,row){
  const fixed=getLlamaVisionModel(id)
  if(!fixed||row?.schema!==1||row.id!==fixed.id||row.repo!==fixed.repo||!commit(row.revision)||typeof row.approved!=='boolean')throw Error('可信上游视觉版本记录无效')
  const pair={schema:1,id:fixed.id,repo:fixed.repo,revision:row.revision,approved:row.approved}
  for(const key of ASSETS){
    const asset=row[key]
    if(asset?.file!==fixed[key].file||!Number.isSafeInteger(asset.bytes)||asset.bytes<=0||!digest(asset.sha256))throw Error('上游视觉资源缺少有效大小或 LFS SHA-256')
    pair[key]={file:asset.file,bytes:asset.bytes,sha256:asset.sha256}
  }
  if(!Number.isSafeInteger(pair.weights.bytes+pair.mmproj.bytes))throw Error('上游视觉资源大小无效')
  return pair
}
export function trustedVisionModel(receipt){
  const row=parseTrustedVisionReceipt(receipt?.id,receipt),fixed=getLlamaVisionModel(row.id)
  return {...fixed,revision:row.revision,upstream:true,weights:{...row.weights,partSuffix:'.'+row.weights.sha256+'.part'},mmproj:{...row.mmproj,partSuffix:'.'+row.mmproj.sha256+'.part'}}
}
export function trustedVisionIdentity(receipt){return JSON.stringify([receipt.id,receipt.repo,receipt.revision,receipt.weights.sha256,receipt.mmproj.sha256,receipt.weights.bytes,receipt.mmproj.bytes])}
export function parseTrustedVisionMetadata(id,metadata){
  const fixed=getLlamaVisionModel(id)
  if(!fixed||metadata?.id!==fixed.repo||!commit(metadata.sha)||!Array.isArray(metadata.siblings))throw Error('官方上游模型版本元数据无效')
  const receipt={schema:1,id,repo:fixed.repo,revision:metadata.sha,approved:false}
  for(const key of ASSETS){
    const matches=metadata.siblings.filter(x=>x?.rfilename===fixed[key].file)
    if(matches.length!==1)throw Error('官方上游缺少唯一的配套 GGUF 文件')
    const row=matches[0],lfs=row.lfs
    if(!lfs||row.size!==undefined&&row.size!==lfs.size)throw Error('官方上游文件大小不一致')
    receipt[key]={file:row.rfilename,bytes:lfs.size,sha256:lfs.sha256}
  }
  const verified=parseTrustedVisionReceipt(id,receipt)
  if(ASSETS.every(key=>visionAssetMatches(fixed[key],verified[key].bytes,verified[key].sha256)))throw Object.assign(Error('官方上游当前版本仍是已有固定资源；没有不同的兼容候选'),{code:'vision-upstream-same-fixed'})
  return verified
}

// Only the canonical host supplies new trust. The unversioned API route is
// an independent API shape, not an independent network route.
export async function fetchOfficialVisionRevision(id,{fetchImpl=hostFetch,signal}={}){
  const fixed=getLlamaVisionModel(id)
  if(!fixed)throw Error('不支持的内置视觉型号')
  const base=`https://huggingface.co/api/models/${fixed.repo}`
  const errors=[]
  for(const url of [`${base}/revision/main?blobs=true`,`${base}?blobs=true`]){
    signal?.throwIfAborted()
    const bounded=AbortSignal.any([AbortSignal.timeout(12000),...(signal?[signal]:[])])
    let reader
    try{
      const response=await fetchImpl(url,{signal:bounded,redirect:'error',headers:{Accept:'application/json'}})
      if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('HTTP '+response.status)}
      reader=response.body?.getReader();if(!reader)throw Error('元数据为空')
      let size=0;const chunks=[]
      while(true){bounded.throwIfAborted();const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024)throw Error('元数据过大');chunks.push(Buffer.from(value))}
      bounded.throwIfAborted()
      return parseTrustedVisionMetadata(id,JSON.parse(Buffer.concat(chunks).toString('utf8')))
    }catch(error){
      signal?.throwIfAborted()
      if(error?.code==='vision-upstream-same-fixed')throw error
      errors.push(String(error?.message||error).slice(0,80))
    }finally{if(reader){await reader.cancel().catch(()=>{});reader.releaseLock()}}
  }
  throw Object.assign(Error('官方上游元数据查询失败：'+errors.join(' / ')),{code:'vision-upstream-unavailable'})
}

// Release-time snapshot is part of the trusted plugin package, never obtained
// from an arbitrary model download mirror. The timestamp is informational.
export function parseVisionSnapshot(id,snapshot){
  if(snapshot?.schema!==1)return null
  const entry=snapshot.models?.[id]
  if(!entry)return null
  if(typeof entry.capturedAt!=='string'||!Number.isFinite(Date.parse(entry.capturedAt)))throw Error('上游快照时间无效')
  const receipt=parseTrustedVisionReceipt(id,entry.receipt),fixed=getLlamaVisionModel(id)
  if(receipt.approved||ASSETS.every(key=>visionAssetMatches(fixed[key],receipt[key].bytes,receipt[key].sha256)))return null
  return {...receipt,metadataSource:'bundled-official-snapshot',metadataCapturedAt:entry.capturedAt}
}
export async function discoverTrustedVisionRevision(id,{fetchImpl=hostFetch,signal,cached=null,snapshot}={}){
  try{return {...await fetchOfficialVisionRevision(id,{fetchImpl,signal}),metadataSource:'official-api'}}
  catch(error){
    signal?.throwIfAborted()
    if(error?.code!=='vision-upstream-unavailable')throw error
    if(cached){
      const receipt=parseTrustedVisionReceipt(id,cached)
      if(!receipt.approved)return {...receipt,metadataSource:'previously-verified'}
    }
    try{
      const data=snapshot===undefined?JSON.parse(await readFile(new URL('./trusted-vision-snapshot.json',import.meta.url),'utf8')):snapshot
      signal?.throwIfAborted()
      const candidate=parseVisionSnapshot(id,data)
      if(candidate)return candidate
    }catch(snapshotError){signal?.throwIfAborted()}
    throw Error('官方上游元数据不可用，暂无已核验备用版本。可重试固定版本或按固定摘要离线导入；不会采用镜像自报摘要。')
  }
}
