import {storageDataPath} from './storage-layout.mjs'
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,readFile,writeFile,rename,rm,lstat,chmod} from 'node:fs/promises'
import {join,basename} from 'node:path'
import {VECTOR_DB,VECTOR_LIMIT,LEGACY_VECTOR_LIMIT,vectorSqliteAvailable,readVectorDatabase,verifyVectorDatabaseRows,recoverVectorDatabase,commitVectorDatabase,vectorDatabasePath,assertVectorStorageProtocol} from './embedding-vector-store.mjs'

const clean=(v,n=1200)=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n).toWellFormed()
const hashText=text=>createHash('sha256').update(clean(text,5000)).digest('hex')
const safeId=id=>typeof id==='string'&&id.length>0&&id.length<=240&&!/[\u0000-\u001f\u007f]/.test(id)
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const DIMENSION=1024,MAX_ENTRIES=VECTOR_LIMIT,BATCH_SIZE=24
const visualDerived=id=>typeof id==='string'&&(id.startsWith('visual-detail:')||id.startsWith('visual-fragment:'))
const visualParent=id=>typeof id==='string'?/^(?:visual-detail:|visual-fragment:)(e-[a-f0-9]{18})(?::|$)/.exec(id)?.[1]:undefined
export function visualParentIndexRows(entry){
 if(!/^e-[a-f0-9]{18}$/.test(String(entry?.id||'')))return []
 return [...(entry.text?[{id:'visual-detail:'+entry.id,text:entry.text}]:[]),...(entry.parts||[]).filter(p=>/^[a-z0-9-]{4,64}$/.test(String(p.fragmentId||''))&&p.note).map(p=>({id:'visual-fragment:'+entry.id+':'+p.fragmentId,text:p.note}))]
}
// Preserve existing memories and a parent overview before spending remaining
// capacity on independent fragments, round-robin across observations.
export function visualCorpusRows(entries=[]){
 const lists=entries.map(visualParentIndexRows),out=lists.flatMap(rows=>rows.filter(r=>r.id.startsWith('visual-detail:')))
 const fragments=lists.map(rows=>rows.filter(r=>r.id.startsWith('visual-fragment:')))
 for(let i=0;i<64;i++)for(const rows of fragments){if(rows[i])out.push(rows[i])}
 return out
}
// Same live episode IDs and canonical Gateway summaries as other episodes.
// Only owner-scoped callers may supply this corpus; traces are not searchable.
export function ownerExperienceIndexRows(rows=[]){
 return rows.filter(row=>row.kind==='experience'&&['clear','fuzzy'].includes(row.stage)&&row.summary).map(row=>({id:'episode:'+row.id,text:row.summary}))
}
// Remove obsolete vectors even if the model is offline. The caller obtains
// the current authorized rows only AFTER removal, never from an archive.
export async function refreshOwnerExperienceVectors(index,ids,getCurrentRows){
 await index.remove(ids.map(id=>'episode:'+id))
 const rows=ownerExperienceIndexRows(getCurrentRows())
 return rows.length?index.upsert(rows):{ok:true,updated:0}
}
// Ranking is a candidate hint, never evidence of event identity. The existing
// synchronous exact-ID review is the sole authority for candidate text.
export async function rankOwnerExperienceReview({index,query,getCorpus,review,isCurrent,isEmbeddingEnabled=()=>true}){
 if(!isCurrent())return []
 const fallback=()=>isCurrent()?review(null):[]
 if(!isEmbeddingEnabled()||!query||!index?.status()?.ready)return fallback()
 const initial=ownerExperienceIndexRows(getCorpus().filter(row=>row.stage==='clear'))
 if(!isCurrent())return []
 if(!isEmbeddingEnabled()||!initial.length)return fallback()
 let result
 try{result=await index.search(query,initial,{limit:4,readOnly:true})}catch{return fallback()}
 if(!isCurrent())return []
 if(!isEmbeddingEnabled()||!result?.ready)return fallback()
 const prior=new Map(initial.map(row=>[row.id,row.text]))
 const picked=(result.items||[]).filter(row=>prior.has(row.id))
 const live=new Map(ownerExperienceIndexRows(getCorpus(picked.map(row=>row.id.slice('episode:'.length))).filter(row=>row.stage==='clear')).map(row=>[row.id,row.text]))
 if(!isCurrent())return []
 if(!isEmbeddingEnabled())return fallback()
 const ids=picked.filter(row=>prior.get(row.id)===live.get(row.id)).map(row=>row.id.slice('episode:'.length))
 const checked=new Map(review(ids).map(row=>[row.id,row]))
 const merged=[...ids.map(id=>checked.get(id)).filter(Boolean),...fallback()]
 return isCurrent()?(isEmbeddingEnabled()?[...new Map(merged.map(row=>[row.id,row])).values()].slice(0,4):fallback()):[]
}
// Explicit classified owner recall uses the existing local index and ordinary
// recall's relevance score. No lazy upsert: a stale/forgotten derivative must
// never be recreated by a recall. The original lexical read remains available.
export async function rankOwnerExperienceRecall({index,query,limit,getCorpus,recall,isCurrent,isEmbeddingEnabled,onSemanticMatch=()=>{}}){
 const fallback=()=>{if(!isCurrent())return [];const found=recall();return isCurrent()?found:[]}
 if(!isCurrent())return []
 if(!query||!isEmbeddingEnabled()||!index?.status()?.ready)return fallback()
 const initial=getCorpus(),rows=ownerExperienceIndexRows(initial)
 if(!rows.length)return fallback()
 let result
 try{result=await index.search(query,rows,{limit,minScore:.28,readOnly:true})}catch{return fallback()}
 if(!isCurrent())return []
 if(!isEmbeddingEnabled()||!result?.ready)return fallback()
 const indexed=new Set(rows.map(row=>row.id))
 const prior=new Map(initial.filter(row=>indexed.has('episode:'+row.id)).map(row=>['episode:'+row.id,row]))
 const picked=(result.items||[]).filter(item=>prior.has(item.id))
 const lexical=fallback()
 if(!isCurrent())return []
 const live=new Map(getCorpus(picked.map(item=>item.id.slice('episode:'.length))).map(row=>['episode:'+row.id,row]))
 const semantic=picked.flatMap(item=>{
  const old=prior.get(item.id),fresh=live.get(item.id)
  if(!fresh||fresh.stage!==old.stage||fresh.summary!==old.summary||fresh.memoryKind!==old.memoryKind)return []
  try{onSemanticMatch(fresh.id,Number(item.score)||0)}catch{}
  return [fresh]
 })
 // Preserve the existing textual candidates (including surviving traces) as
 // budget-fitting fallback. The original formatter enforces final slots/chars.
 const merged=[...semantic,...lexical]
 if(!isCurrent())return []
 const selected=isEmbeddingEnabled()?merged:lexical
 return selected.filter((row,i)=>selected.findIndex(x=>x.id===row.id)===i)
}
function normalizeRows(rows=[],capacity=MAX_ENTRIES){
 const map=new Map()
 for(const row of Array.isArray(rows)?rows:[]){
  const id=String(row?.id||''),text=clean(row?.text,5000)
  if(!safeId(id)||!text)continue
  map.set(id,{id,text,hash:hashText(text)})
  if(map.size>=capacity)break
 }
 return [...map.values()]
}
function cosine(a,b){
 if(!a||!b||a.length!==b.length)return -1
 let dot=0,aa=0,bb=0
 for(let i=0;i<a.length;i++){const x=Number(a[i]),y=Number(b[i]);dot+=x*y;aa+=x*x;bb+=y*y}
 if(!aa||!bb)return -1
 return dot/Math.sqrt(aa*bb)
}

export function createEmbeddingMemoryIndex({dataDir,provider,modelId='Qwen/Qwen3-Embedding-0.6B-GGUF@370f27d7550e0def9b39c1f16d3fbaa13aa67728',dimension=DIMENSION,logger=console,now=Date.now}={}){
 if(!dataDir||!provider||typeof provider.embedDocuments!=='function'||typeof provider.embedQuery!=='function')throw TypeError('Embedding memory index dependencies are incomplete')
 const root=storageDataPath(dataDir,'embedding-memory-index'),manifestPath=join(root,'manifest.json')
 assertVectorStorageProtocol(root)
 let vectors=new Map(),ready=false,phase='missing',rebuildRequired=false,total=0,processed=0,lastIndexedAt='',lastError='',buildPromise=null,updatePromise=null,mutationQueue=Promise.resolve()
 // No-op sync requires the observed committed files. V2 updates rows in place;
 // a missing or damaged derived file is rebuilt from the current corpus.
 let committedFiles=null,storageSchema=1,legacyFallback=false,cleanupPending=false
 const capacity=()=>vectorSqliteAvailable()&&!legacyFallback?MAX_ENTRIES:LEGACY_VECTOR_LIMIT
 const normalize=rows=>normalizeRows(rows,capacity())
 const fileStamp=async path=>{const stat=await lstat(path,{bigint:true});if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n)return null;return [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':')}
 const observeCommit=async vectorFile=>{try{const vectorPath=join(root,vectorFile),manifest=await fileStamp(manifestPath),vector=await fileStamp(vectorPath);committedFiles=manifest&&vector?{vectorPath,manifest,vector}:null}catch{committedFiles=null}}
 const unchangedCommit=async()=>{try{return !!committedFiles&&committedFiles.manifest===await fileStamp(manifestPath)&&committedFiles.vector===await fileStamp(committedFiles.vectorPath)}catch{return false}}
 const queryCache=new Map()
 let lastVisualRequested=null
 const progress=()=>({ready,phase,rebuildRequired,indexed:vectors.size,capacity:capacity(),storageSchema,visualFragmentsIndexed:[...vectors.keys()].filter(id=>id.startsWith('visual-fragment:')).length,visualFragmentsRequestedAtSync:lastVisualRequested,total,processed,percent:total?Math.min(100,Math.floor(processed/total*100)):ready?100:0,lastIndexedAt,lastError,modelId,dimension})
 // Adjacent invalidations from a single synchronous Gateway maintenance may
 // arrive through different callbacks. Share the existing queued commit, but
 // never merge across another mutation or an already executing removal.
 let pendingRemovals=null
 const enqueueMutation=fn=>{pendingRemovals=null;const task=mutationQueue.then(fn,fn);mutationQueue=task.catch(()=>{});return task}
 function enqueueRemoval(apply){
  if(!pendingRemovals){
   const group={operations:[]}
   group.task=enqueueMutation(async()=>{
    if(pendingRemovals===group)pendingRemovals=null
    const next=new Map(vectors),counts=group.operations.map(operation=>operation(next))
    if(counts.some(Boolean)){await save(next);vectors=next;lastIndexedAt=new Date(now()).toISOString();queryCache.clear()}
    return counts
   })
   pendingRemovals=group
  }
  const group=pendingRemovals,slot=group.operations.push(apply)-1
  return group.task.then(counts=>({ok:true,removed:counts[slot]}))
 }
 async function ensureDir(){await mkdir(root,{recursive:true,mode:0o700});const info=await lstat(root);if(info.isSymbolicLink()||!info.isDirectory())throw Error('语义索引目录不是安全的普通目录');try{await chmod(root,0o700)}catch{}}
 async function load(){
  assertVectorStorageProtocol(root)
  let knownIndex=false
  try{
   await ensureDir();const manifestBefore=await fileStamp(manifestPath),manifestInfo=await lstat(manifestPath);if(!manifestInfo.isFile()||manifestInfo.isSymbolicLink())throw Error('语义索引清单不是安全的普通文件');const manifest=JSON.parse(await readFile(manifestPath,'utf8'));knownIndex=manifest?.schema===1||manifest?.schema===2
   if(manifest?.schema===2){
    storageSchema=2;legacyFallback=false
    const path=vectorDatabasePath(root,manifest);recoverVectorDatabase(path)
    const before=await fileStamp(path),loaded=readVectorDatabase(path,{modelId,dimension,integrity:true})
    await observeCommit(VECTOR_DB)
    if(!before||committedFiles?.vector!==before||committedFiles?.manifest!==manifestBefore)throw Error('向量数据库读取期间变化')
    vectors=new Map([...loaded.rows].sort((a,b)=>a[0].localeCompare(b[0])));ready=true;rebuildRequired=false;phase='ready';lastIndexedAt=loaded.meta.updated;lastError='';processed=total=vectors.size
    await cleanLegacyVectors()
    return true
   }
   if(manifest?.schema!==1||manifest.modelId!==modelId||manifest.dimension!==dimension||!Array.isArray(manifest.entries)||manifest.entries.length>LEGACY_VECTOR_LIMIT||!/^vectors-[a-f0-9-]{20,50}\.f32$/.test(String(manifest.vectorFile||'')))throw Error('语义索引清单不兼容')
   legacyFallback=true
   const vectorPath=join(root,manifest.vectorFile),vectorBefore=await fileStamp(vectorPath),info=await lstat(vectorPath)
   if(!info.isFile()||info.isSymbolicLink()||info.size!==manifest.entries.length*dimension*4)throw Error('语义索引向量文件大小不匹配')
   const buffer=await readFile(vectorPath),next=new Map(),seen=new Set()
   for(let i=0;i<manifest.entries.length;i++){
    const item=manifest.entries[i]
    if(!safeId(item?.id)||!/^[a-f0-9]{64}$/.test(String(item?.hash||''))||seen.has(item.id))throw Error('语义索引元数据无效')
    seen.add(item.id);const vector=new Float32Array(dimension),offset=i*dimension*4
    for(let j=0;j<dimension;j++){const value=buffer.readFloatLE(offset+j*4);if(!Number.isFinite(value))throw Error('语义索引包含无效向量');vector[j]=value}
    next.set(item.id,{hash:item.hash,vector})
   }
   await observeCommit(manifest.vectorFile)
   if(!manifestBefore||!vectorBefore||committedFiles?.manifest!==manifestBefore||committedFiles?.vector!==vectorBefore)throw Error('语义索引读取期间变化')
   vectors=next;ready=true;rebuildRequired=false;phase='ready';lastIndexedAt=String(manifest.updatedAt||'');lastError='';processed=total=vectors.size
   if(vectorSqliteAvailable()&&committedFiles){try{await installDatabase(next,lastIndexedAt);logger.info?.(`本地向量索引已自动迁移：${next.size} 条，保留原向量`)}catch{logger.warn?.('向量索引自动迁移未完成，保留原有效索引')}}
   return true
  }catch(error){
   committedFiles=null;vectors=new Map();ready=false;rebuildRequired=knownIndex;phase='missing';lastError=String(error?.message||error).slice(0,180)
   return false
  }
 }
 async function cleanLegacyVectors(){
  cleanupPending=false
  try{for(const name of await import('node:fs/promises').then(x=>x.readdir(root)))if(name==='manifest.json.part'||/^vectors-[a-f0-9-]{20,50}\.f32(?:\.part)?$/.test(name)||/^vectors-v2-[a-f0-9-]{36}\.(?:sqlite3|manifest)\.part(?:-journal)?$/.test(name))await rm(join(root,name),{force:true}).catch(()=>{cleanupPending=true})}catch{cleanupPending=true}
  if(cleanupPending)logger.warn?.('旧派生向量文件暂未清理，将在后续提交或启动重试；不会回读旧格式')
 }
 async function installDatabase(next,updated){
  const temp=join(root,`vectors-v2-${randomUUID()}.sqlite3.part`),final=join(root,VECTOR_DB),manifestTemp=join(root,`vectors-v2-${randomUUID()}.manifest.part`)
  let switched=false,installed=false,prepared=false
  try{
   commitVectorDatabase(temp,{previous:new Map(),next,modelId,dimension,updated,create:true})
   verifyVectorDatabaseRows(temp,{expected:next,modelId,dimension})
   // Existing schema 2 is rebuilt only from the caller's current corpus.
   // No sidecar may be silently abandoned during a replacement.
   for(const suffix of ['-journal','-wal','-shm']){const found=await lstat(final+suffix).catch(e=>{if(e.code==='ENOENT')return null;throw e});if(found)throw Error('向量数据库存在待恢复事务')}
   const existing=await lstat(final).catch(e=>{if(e.code==='ENOENT')return null;throw e})
   if(existing&&(!existing.isFile()||existing.isSymbolicLink()||existing.nlink!==1))throw Error('向量数据库目标不安全')
   if(committedFiles&&storageSchema!==2&&!await unchangedCommit())throw Error('原向量索引已变化，取消迁移')
   if(storageSchema!==2){
    await writeFile(manifestTemp,JSON.stringify({schema:2,database:VECTOR_DB}),{mode:0o600,flag:'wx'});prepared=true
   }
   await rename(temp,final);installed=true
   if(storageSchema!==2)await rename(manifestTemp,manifestPath)
   switched=true;storageSchema=2;legacyFallback=false;await observeCommit(VECTOR_DB);await cleanLegacyVectors()
  }finally{
   await rm(temp,{force:true}).catch(()=>{});await rm(temp+'-journal',{force:true}).catch(()=>{})
   // Before the marker switch a failed database is only an orphan. Never
   // remove a database referenced by an existing schema-2 marker.
   if(!switched&&storageSchema!==2&&installed)await rm(final,{force:true}).catch(()=>{})
   if(prepared&&!switched)await rm(manifestTemp,{force:true}).catch(()=>{})
  }
 }
 async function save(next){
  assertVectorStorageProtocol(root)
  await ensureDir()
  if(storageSchema===2||vectorSqliteAvailable()){
   if(storageSchema===2&&await unchangedCommit()){
    commitVectorDatabase(join(root,VECTOR_DB),{previous:vectors,next,modelId,dimension,updated:new Date(now()).toISOString()})
    await observeCommit(VECTOR_DB);if(cleanupPending)await cleanLegacyVectors();return
   }
   try{await installDatabase(next,new Date(now()).toISOString());return}catch(error){if(storageSchema===2||!await unchangedCommit())throw error;return saveLegacy(next)}
  }
  return saveLegacy(next)
 }
 async function saveLegacy(next){
  if(next.size>LEGACY_VECTOR_LIMIT)throw Error('旧向量索引超出容量')
  legacyFallback=true
  await ensureDir()
  const generation=randomUUID(),vectorFile=`vectors-${generation}.f32`,vectorTemp=join(root,vectorFile+'.part'),vectorFinal=join(root,vectorFile)
  const entries=[...next.entries()].sort((a,b)=>a[0].localeCompare(b[0]))
  const buffer=Buffer.allocUnsafe(entries.length*dimension*4)
  const meta=[]
  for(let i=0;i<entries.length;i++){
   const [id,item]=entries[i]
   if(item.vector.length!==dimension)throw Error('索引向量维度变化，拒绝保存')
   meta.push({id,hash:item.hash})
   for(let j=0;j<dimension;j++)buffer.writeFloatLE(Number(item.vector[j]),(i*dimension+j)*4)
  }
  const previous=await readFile(manifestPath,'utf8').then(x=>JSON.parse(x).vectorFile).catch(()=> '')
  const manifestTemp=manifestPath+'.part'
  try{
   await writeFile(vectorTemp,buffer,{mode:0o600});await rename(vectorTemp,vectorFinal)
   await writeFile(manifestTemp,JSON.stringify({schema:1,modelId,dimension,vectorFile,entries:meta,updatedAt:new Date(now()).toISOString()}),{mode:0o600})
   await rename(manifestTemp,manifestPath)
  }catch(error){
   // Manifest rename is the original commit point. On a handled failure,
   // remove only this attempt's unreferenced random vector generation.
   await rm(vectorTemp,{force:true}).catch(()=>{});await rm(vectorFinal,{force:true}).catch(()=>{})
   throw error
  }
  await observeCommit(vectorFile)
  if(typeof previous==='string'&&/^vectors-[a-f0-9-]{20,50}\.f32$/.test(previous)&&previous!==vectorFile)await rm(join(root,basename(previous)),{force:true}).catch(()=>{})
 }
 async function embedRows(rows,target){
  // Let interactive queries use the single mobile worker between documents.
  // The destination map remains private until the whole operation commits.
  const size=provider.documentBatchSize===1?1:BATCH_SIZE
  for(let offset=0;offset<rows.length;offset+=size){
   const batch=rows.slice(offset,offset+size),result=await provider.embedDocuments(batch.map(x=>x.text))
   if(!Array.isArray(result)||result.length!==batch.length)throw Error('Embedding 文档向量数量不匹配')
   for(let i=0;i<batch.length;i++){
    const vector=result[i]
    if(!vector||vector.length!==dimension||Array.from(vector).some(x=>!Number.isFinite(Number(x))))throw Error('Embedding 文档向量维度无效')
    target.set(batch[i].id,{hash:batch[i].hash,vector:Float32Array.from(vector,Number)})
   }
   processed=Math.min(total,processed+batch.length)
  }
 }
 async function sync(corpus=[]){
  return enqueueMutation(async()=>{
   lastVisualRequested=(Array.isArray(corpus)?corpus:[]).filter(r=>String(r?.id||'').startsWith('visual-fragment:')).length
   const rows=normalize(corpus),known=new Set(rows.map(x=>x.id)),retained=[...vectors.entries()].filter(([id])=>known.has(id)),removed=Math.max(0,vectors.size-retained.length),next=new Map(retained)
   const pending=rows.filter(row=>next.get(row.id)?.hash!==row.hash)
   total=rows.length;processed=rows.length-pending.length;phase='syncing';lastError=''
   try{
    if(ready&&!pending.length&&!removed&&await unchangedCommit()){phase='ready';return {ok:true,indexed:vectors.size,embedded:0,removed:0}}
    await embedRows(pending,next);await save(next);vectors=next;ready=true;rebuildRequired=false;phase='ready';lastIndexedAt=new Date(now()).toISOString();lastError='';queryCache.clear()
    return {ok:true,indexed:vectors.size,embedded:pending.length,removed}
   }catch(error){phase='error';lastError=String(error?.message||error).slice(0,180);logger.warn?.('本地语义索引同步失败：'+lastError);return {ok:false,error:lastError,indexed:vectors.size}}
  })
 }
 async function rebuild(corpus=[]){
  if(buildPromise)return buildPromise
  buildPromise=enqueueMutation(async()=>{
   lastVisualRequested=(Array.isArray(corpus)?corpus:[]).filter(r=>String(r?.id||'').startsWith('visual-fragment:')).length
   const previousReady=ready
   let writing=false
   const rows=normalize(corpus),next=new Map();ready=false;phase='indexing';total=rows.length;processed=0;lastError=''
   try{
    await embedRows(rows,next);writing=true;await save(next);vectors=next;ready=true;rebuildRequired=false;phase='ready';lastIndexedAt=new Date(now()).toISOString();lastError='';queryCache.clear();return {ok:true,indexed:vectors.size}
   }catch(error){
    // An interrupted inference has not published any rows. Permit only
    // the unchanged previous generation with its normal live hash checks.
    ready=previousReady&&!writing&&await unchangedCommit()
    phase='error';lastError=String(error?.message||error).slice(0,180);logger.warn?.('本地语义索引建立失败：'+lastError);return {ok:false,error:lastError,indexed:vectors.size}}
   finally{buildPromise=null}
  })
  return buildPromise
 }
 async function upsert(rows=[]){
  return enqueueMutation(async()=>{
   if(rebuildRequired)return {ok:false,error:'本地语义搜索索引需要先从完整的现有记忆重建'}
   const normalized=normalize(rows),next=new Map(vectors),accepted=[]
   for(const row of normalized){
    if(!next.has(row.id)&&next.size>=capacity()){
     // An ordinary memory must not be crowded out by fragment derivatives.
     const spare=!visualDerived(row.id)?[...next.keys()].reverse().find(id=>id.startsWith('visual-fragment:')):null
     if(!spare)continue
     next.delete(spare)
    }
    if(next.get(row.id)?.hash!==row.hash){accepted.push(row);next.set(row.id,{hash:row.hash,vector:null})}
   }
   const pending=accepted.filter(row=>next.has(row.id))
   if(!pending.length)return {ok:true,updated:0,capacityLimited:normalized.some(row=>!next.has(row.id))}
   total=pending.length;processed=0;phase='updating'
   try{await embedRows(pending,next);await save(next);vectors=next;ready=true;phase='ready';lastIndexedAt=new Date(now()).toISOString();lastError='';queryCache.clear();return {ok:true,updated:pending.length,capacityLimited:normalized.some(row=>!next.has(row.id))}}
   catch(error){phase='error';lastError=String(error?.message||error).slice(0,180);logger.warn?.('本地语义索引增量更新失败：'+lastError);return {ok:false,error:lastError}}
  })
 }
 function scheduleUpsert(rows){
  if(updatePromise)return
  updatePromise=upsert(rows).finally(()=>{updatePromise=null})
 }
 // Private workbench candidates are short-lived. Do not add them to the
 // identity index, its query cache, durable vector storage or its sync queue.
 async function rankTransient(queries,documents,current,{signal}={}){
  const live=()=>!signal?.aborted&&current()
  const checkVector=v=>{
   if(v?.length!==dimension)return false
   for(let i=0;i<dimension;i++)if(!Number.isFinite(v[i]))return false
   return true
  }
  if(!documents.length||!queries.length||!live())return []
  // Some local providers cannot interrupt an in-flight call. Stop waiting
  // at the caller's deadline and never dispatch a subsequent batch.
  async function request(run){
   if(!live())return
   if(!signal)return run()
   let abort
   const cancelled=new Promise(resolve=>{abort=()=>resolve(undefined)})
   signal.addEventListener('abort',abort,{once:true})
   try{return await Promise.race([cancelled,run()])}
   finally{signal.removeEventListener('abort',abort)}
  }
  const targets=[],size=provider.documentBatchSize===1?1:BATCH_SIZE
  for(const query of queries){
   const vector=await request(()=>provider.embedQuery(clean(query,640),{signal}))
   if(!live()||!checkVector(vector))return []
   targets.push({vector,hits:[]})
  }
  // Hold only the query vectors and one batch. A bad later batch invalidates
  // all partial rankings. Keep the original relevance bound and tie order.
  for(let offset=0;offset<documents.length;offset+=size){
   const batch=documents.slice(offset,offset+size)
   const values=await request(()=>provider.embedDocuments(batch.map(v=>clean(v.text)),{signal}))
   if(!live()||values?.length!==batch.length)return []
   for(let i=0;i<batch.length;i++){
    if(!checkVector(values[i]))return []
    for(const {vector,hits} of targets){
     const score=cosine(vector,values[i])
     if(score>=.30)hits.push({id:batch[i].id,score})
    }
   }
  }
  return targets.map(({hits})=>hits.sort((a,b)=>b.score-a.score).map(h=>h.id))
 }
 async function search(query,candidates=[],{limit=12,minScore=.30,readOnly=false,groupVisualFragments=false}={}){
  // Do not let unindexed derived rows consume the search candidate limit or
  // lazily regenerate forgotten derivatives. Live caller supplies authority.
  const q=clean(query,1800),rows=normalize((Array.isArray(candidates)?candidates:[]).filter(r=>vectors.has(r?.id)||!readOnly&&!visualDerived(r?.id)))
  if(!ready||!q||!rows.length)return {ready:false,reason:!ready?'index-not-ready':'empty-query',items:[]}
  const missing=rows.filter(row=>!visualDerived(row.id)&&vectors.get(row.id)?.hash!==row.hash)
  if(missing.length&&!readOnly){
   if(missing.length<=8){const result=await upsert(missing);if(!result.ok)return {ready:false,reason:'index-update-failed',items:[]}}
   else{scheduleUpsert(missing);return {ready:false,reason:'index-incomplete',items:[]}}
  }
  let queryVector=queryCache.get(q)
  if(!queryVector){queryVector=await provider.embedQuery(q);if(!queryVector||queryVector.length!==dimension)throw Error('Embedding 查询向量维度无效');queryVector=Float32Array.from(queryVector,Number);queryCache.set(q,queryVector);if(queryCache.size>80)queryCache.delete(queryCache.keys().next().value)}
  const scores=[]
  for(const row of rows){const item=vectors.get(row.id);if(!item||item.hash!==row.hash)continue;const score=cosine(queryVector,item.vector);if(score>=minScore)scores.push({id:row.id,score})}
  scores.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id))
  const groups=new Set(),ranked=groupVisualFragments?scores.filter(item=>{
   if(!item.id.startsWith('visual-fragment:'))return true
   const parent=visualParent(item.id);if(!parent||groups.has(parent))return false;groups.add(parent);return true
  }):scores
  return {ready:true,items:ranked.slice(0,Math.max(1,Math.min(10000,Number(limit)||12))),indexed:vectors.size}
 }
 // Rank only supplied live public episode rows using existing hash-matched
 // vectors. No query embedding, lazy upsert, new storage or model call.
 function rankRelatedEpisodes(seeds=[],candidates=[],{limit=12,minScore=.30}={}){
  if(!ready)return {ready:false,items:[],indexed:0}
  const live=rows=>normalize(rows).filter(r=>/^episode:e-[a-f0-9]{18}$/.test(r.id)&&vectors.get(r.id)?.hash===r.hash)
  const source=live(seeds).slice(0,8),pool=live(candidates),seedIds=new Set(source.map(r=>r.id))
  if(!source.length)return {ready:false,items:[],indexed:pool.length}
  const items=[]
  for(const r of pool){if(seedIds.has(r.id))continue;const score=Math.max(...source.map(seed=>cosine(vectors.get(seed.id).vector,vectors.get(r.id).vector)));if(score>=minScore)items.push({id:r.id,score})}
  items.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id))
  return {ready:true,items:items.slice(0,Math.max(1,Math.min(32,Number(limit)||12))),indexed:pool.length}
 }
 // Fresh experiences may not yet be indexed. A single local query against
 // the already indexed public pool is enough; do not upsert or persist it.
 async function rankRelatedEpisodesWithQuery(seeds=[],candidates=[],options={}){
  const direct=rankRelatedEpisodes(seeds,candidates,options)
  if(direct.ready||!direct.indexed)return direct
  const seedRows=normalize(seeds).filter(r=>/^episode:e-[a-f0-9]{18}$/.test(r.id)).slice(0,2)
  if(!seedRows.length)return direct
  const query=seedRows.map(r=>r.text.slice(0,330)).join(' / '),seedIds=new Set(seedRows.map(r=>r.id))
  const pool=normalize(candidates).filter(r=>/^episode:e-[a-f0-9]{18}$/.test(r.id)&&!seedIds.has(r.id)&&vectors.get(r.id)?.hash===r.hash)
  if(!pool.length)return direct
  const result=await search(query,pool,{...options,readOnly:true})
  return {ready:result.ready===true,items:result.items||[],indexed:pool.length}
 }
 /**
  * Owner-only graph layout. Reuse ONLY current indexed vectors, verified with
  * the same text hash. No embedding or raw corpus ID is sent to the browser.
  * Centered PCA in 3D approximately preserves local semantic neighborhoods.
  * Never generates embeddings, syncs index or performs network requests.
  */
 function projectPoints(rows=[],{query=''}={}){
  if(!ready||!Array.isArray(rows))return {mode:'structured',coordinates:{},matched:0}
  const matched=[],seen=new Set()
  for(const row of rows.slice(0,10000)){
   const opaque=String(row?.nodeId||''),key=String(row?.corpusId||'')
   if(!/^[a-f0-9]{16}$/.test(opaque)||seen.has(opaque))continue
   const entry=vectors.get(key)
   if(!entry||entry.hash!==hashText(row?.text||''))continue
   seen.add(opaque)
   const norm=Math.sqrt(entry.vector.reduce((sum,v)=>sum+v*v,0))
   if(norm<1e-8)continue
   matched.push({id:opaque,v:entry.vector,norm})
  }
  if(matched.length<3)return {mode:'structured',coordinates:{},matched:matched.length}
  // Fit the three PCA axes on an evenly sampled, bounded subset; project ALL
  // verified indexed nodes through the same axes. Complexity O(N*D) for
  // projection, not O(N^2) and not 10k full covariance matrices.
  const take=Math.min(120,matched.length),sample=Array.from({length:take},(_,i)=>matched[Math.min(matched.length-1,Math.floor((i+.5)*matched.length/take))])
  const d=dimension,mean=new Float64Array(d)
  for(const p of sample)for(let k=0;k<d;k++)mean[k]+=p.v[k]/p.norm/take
  const dot=(a,b)=>{let result=0;for(let k=0;k<d;k++)result+=a[k]*b[k];return result}
  const centered=sample.map(p=>Float64Array.from(p.v,(v,k)=>v/p.norm-mean[k]))
  const axes=[]
  for(let axis=0;axis<3;axis++){
   let direction=Float64Array.from({length:d},(_,k)=>Math.sin((k+1)*(axis+1)*.618)+Math.cos((k+3)*(axis+2)*.414))
   let valid=false
   for(let iter=0;iter<12;iter++){
    const next=new Float64Array(d)
    for(const p of centered){const score=dot(p,direction);for(let k=0;k<d;k++)next[k]+=score*p[k]}
    for(const previous of axes){const corr=dot(next,previous);for(let k=0;k<d;k++)next[k]-=corr*previous[k]}
    const norm=Math.sqrt(dot(next,next));if(norm<1e-9)break
    for(let k=0;k<d;k++)next[k]/=norm
    direction=next;valid=true
   }
   if(!valid)break
   axes.push(direction)
  }
  if(axes.length<2)return {mode:'structured',coordinates:{},matched:matched.length}
  const raw=matched.map(p=>axes.map(axis=>{let value=0;for(let k=0;k<d;k++)value+=(p.v[k]/p.norm-mean[k])*axis[k];return value}))
  // Robust scaling: a handful of semantic outliers should not collapse the
  // entire cloud into a tiny bright dot.
  const radii=raw.map(row=>Math.hypot(...row)).sort((a,b)=>a-b)
  const scale=Math.max(1e-8,radii[Math.min(radii.length-1,Math.floor(radii.length*.95))]/1.7)
  const coordinates={}
  matched.forEach((p,i)=>{coordinates[p.id]={x:Number(Math.max(-2.4,Math.min(2.4,raw[i][0]/scale)).toFixed(5)),y:Number(Math.max(-2.4,Math.min(2.4,(raw[i][1]||0)/scale)).toFixed(5)),z:Number(Math.max(-2.4,Math.min(2.4,(raw[i][2]||0)/scale)).toFixed(5))}})
  // Place the query into the SAME PCA basis as the documents. A projected
  // distance is only visualization; connection weights use full cosine scores.
  let queryPosition=null
  const q=clean(query,1800),vector=q?queryCache.get(q):null
  if(vector&&vector.length===dimension){
   const length=Math.sqrt(vector.reduce((sum,v)=>sum+v*v,0))
   if(length>1e-8){
    const pos=axes.map(axis=>{let value=0;for(let k=0;k<d;k++)value+=(vector[k]/length-mean[k])*axis[k];return value})
    queryPosition={x:Number(Math.max(-2.4,Math.min(2.4,pos[0]/scale)).toFixed(5)),y:Number(Math.max(-2.4,Math.min(2.4,(pos[1]||0)/scale)).toFixed(5)),z:Number(Math.max(-2.4,Math.min(2.4,(pos[2]||0)/scale)).toFixed(5))}
   }
  }
  return {mode:'embedding-pca-3d',coordinates,matched:matched.length,queryPosition}
 }
 async function remove(ids=[]){
  const targets=new Set((Array.isArray(ids)?ids:[]).filter(safeId))
  if(!targets.size)return {ok:true,removed:0}
  return enqueueRemoval(next=>{
   let removed=0
   for(const id of targets)if(next.delete(id))removed++
   return removed
  })
 }
 // All derived entries belong to one exact observation ID. Remove them
 // inside the mutation queue, including entries admitted by an earlier job.
 async function removeVisualParents(ids=[],{includeEpisode=false}={}){
  const parents=new Set((Array.isArray(ids)?ids:[]).filter(id=>/^e-[a-f0-9]{18}$/.test(String(id))))
  if(!parents.size)return {ok:true,removed:0}
  return enqueueRemoval(next=>{
   let removed=0
   for(const id of next.keys())if(parents.has(visualParent(id))||includeEpisode&&id.startsWith('episode:')&&parents.has(id.slice(8))){next.delete(id);removed++}
   return removed
  })
 }
 async function replaceVisualParent(parent,rows=[]){
  if(!/^e-[a-f0-9]{18}$/.test(String(parent)))return {ok:false,error:'invalid visual parent'}
  return enqueueMutation(async()=>{
   if(rebuildRequired)return {ok:false,error:'本地语义搜索索引需要先从完整的现有记忆重建'}
   const next=new Map(vectors),normalized=normalize(rows).filter(row=>visualParent(row.id)===parent),old=new Map()
   for(const id of next.keys())if(visualParent(id)===parent){old.set(id,next.get(id));next.delete(id)}
   const accepted=normalized.slice(0,Math.max(0,capacity()-next.size)),pending=[]
   for(const row of accepted){const existing=old.get(row.id);if(existing?.hash===row.hash)next.set(row.id,existing);else pending.push(row)}
   if(!pending.length&&old.size===accepted.length&&accepted.every(r=>old.has(r.id)))return {ok:true,updated:0,capacityLimited:accepted.length<normalized.length}
   total=accepted.length;processed=accepted.length-pending.length;phase='updating'
   try{await embedRows(pending,next);await save(next);vectors=next;ready=true;phase='ready';lastIndexedAt=new Date(now()).toISOString();queryCache.clear();return {ok:true,updated:pending.length,capacityLimited:accepted.length<normalized.length}}
   catch(error){phase='error';lastError=String(error?.message||error).slice(0,180);return {ok:false,error:lastError}}
  })
 }
 async function clear(){
  return enqueueMutation(async()=>{
   assertVectorStorageProtocol(root)
   await ensureDir();committedFiles=null;vectors=new Map();ready=false;rebuildRequired=false;lastVisualRequested=null;phase='missing';total=processed=0;lastIndexedAt='';lastError='';queryCache.clear()
   for(const name of (await import('node:fs/promises').then(x=>x.readdir(root))).sort((a,b)=>Number(a==='manifest.json')-Number(b==='manifest.json')))if(name===VECTOR_DB||['-journal','-wal','-shm'].some(suffix=>name===VECTOR_DB+suffix)||/^vectors-v2-[a-f0-9-]{36}\.(?:sqlite3|manifest)\.part(?:-journal)?$/.test(name)||name==='manifest.json'||/^vectors-[a-f0-9-]{20,50}\.f32(?:\.part)?$/.test(name)||name==='manifest.json.part')await rm(join(root,name),{force:true})
   storageSchema=1;legacyFallback=false;return true
  })
 }
 async function initialize(){return enqueueMutation(load)}
 return {initialize,sync,rebuild,upsert,search,rankTransient,rankRelatedEpisodes,rankRelatedEpisodesWithQuery,projectPoints,remove,removeVisualParents,replaceVisualParent,clear,status:progress}
}
export const __test={clean,hashText,normalizeRows,cosine,DIMENSION,MAX_ENTRIES,BATCH_SIZE}
