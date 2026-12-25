/** Isolated full production derived-index capacity probe. No real model,
 * user data, platform, or authority changes. Run in a fresh Node process:
 * node --max-old-space-size=512 tools/benchmark-vector-capacity.mjs
 * The heap flag is a test condition, not a supported host memory minimum. */
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,statSync,createReadStream} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {createEmbeddingMemoryIndex,__test} from '../lib/embedding-memory-index.mjs'
import {VECTOR_DB,VECTOR_LIMIT,verifyColdVectorImage,vectorSqliteAvailable} from '../lib/embedding-vector-store.mjs'
assert.ok(vectorSqliteAvailable(),'the production SQLite index is required')
assert.equal(__test.MAX_ENTRIES,VECTOR_LIMIT)
const root=mkdtempSync(join(tmpdir(),'dafeiyu-vector-capacity-')),dimension=1024,modelId='synthetic-capacity'
const rows=Array.from({length:VECTOR_LIMIT},(_,i)=>({id:'memory:capacity-'+String(i).padStart(5,'0'),text:'合成记忆 '+i}))
const vector=text=>{
 const digest=createHash('sha256').update(text).digest()
 const out=new Float32Array(dimension)
 for(let i=0;i<digest.length;i++)out[i]=(digest[i]-128)/128
 out[dimension-1]=-0
 return out
}
let embedded=0
const provider={embedDocuments:async texts=>{embedded+=texts.length;return texts.map(vector)},embedQuery:async text=>vector(text)}
const opts={dataDir:root,dimension,modelId,provider,logger:{warn(){}}}
const folder=join(root,'embedding-memory-index'),path=join(folder,VECTOR_DB)
const metrics={},measure=async(name,action)=>{
 const start=performance.now()
 const result=await action()
 metrics[name]={ms:+(performance.now()-start).toFixed(2),rssMiB:+(process.memoryUsage().rss/1048576).toFixed(2)}
 return result
}
const digestFile=async()=>{const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);return hash.digest('hex')}
try{
 let index=createEmbeddingMemoryIndex(opts)
 assert.deepEqual(await measure('rebuild',()=>index.rebuild(rows)),{ok:true,indexed:VECTOR_LIMIT})
 const initialBytes=statSync(path).size,initialHash=await digestFile(),count=embedded
 assert.equal(embedded,VECTOR_LIMIT)
 assert.deepEqual(await measure('unchangedSync',()=>index.sync(rows)),{ok:true,indexed:VECTOR_LIMIT,embedded:0,removed:0})
 assert.equal(await digestFile(),initialHash);assert.equal(embedded,count)
 assert.equal((await measure('coldVerify',()=>verifyColdVectorImage(folder))).entries,VECTOR_LIMIT)
 const removed=rows[rows.length-1],changed={...rows[0],text:'合成记忆 已更新'}
 const next=[changed,...rows.slice(1,-1)]
 assert.equal((await measure('remove',()=>index.remove([removed.id]))).removed,1)
 assert.deepEqual(await measure('oneChange',()=>index.sync(next)),{ok:true,indexed:VECTOR_LIMIT-1,embedded:1,removed:0})
 assert.equal(embedded,count+1)
 index=createEmbeddingMemoryIndex(opts)
 assert.equal(await measure('reopen',()=>index.initialize()),true)
 assert.equal(index.status().indexed,VECTOR_LIMIT-1)
 assert.equal((await index.search(removed.text,[removed],{readOnly:true})).items.length,0)
 assert.equal((await index.search(rows[0].text,[rows[0]],{readOnly:true})).items.length,0)
 assert.equal((await index.search(changed.text,[changed],{readOnly:true})).items[0].id,changed.id)
 assert.deepEqual(await measure('forgetAll',()=>index.sync([])),{ok:true,indexed:0,embedded:0,removed:VECTOR_LIMIT-1})
 index=createEmbeddingMemoryIndex(opts);assert.equal(await measure('reopenEmpty',()=>index.initialize()),true)
 assert.equal(index.status().indexed,0);assert.equal(verifyColdVectorImage(folder).entries,0)
 console.log(JSON.stringify({node:process.version,platform:process.platform,capacity:VECTOR_LIMIT,dimension,fixture:'distinct synthetic vectors; no real authority or model',metrics,embedded,initialDatabaseBytes:initialBytes,finalEntries:index.status().indexed,processPeakRssMiB:+(process.resourceUsage().maxRSS/1024).toFixed(2)},null,2))
}finally{rmSync(root,{recursive:true,force:true})}
