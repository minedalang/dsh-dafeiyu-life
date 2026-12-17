/** Real production v1->v2 migration and row-write probe. Synthetic only. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createEmbeddingMemoryIndex,__test} from '../lib/embedding-memory-index.mjs'
import {readVectorDatabase,VECTOR_DB,LEGACY_VECTOR_LIMIT} from '../lib/embedding-vector-store.mjs'
const {DIMENSION,MAX_ENTRIES,hashText}=__test
const bytesPerVector=DIMENSION*4
const procWritten=()=>{try{return Number(readFileSync('/proc/self/io','utf8').match(/^write_bytes: (\d+)$/m)?.[1])}catch{return NaN}}
let peak=0
async function measure(fn){const before=procWritten(),at=performance.now(),result=await fn(),after=procWritten();peak=Math.max(peak,process.memoryUsage().rss);return {result,ms:+(performance.now()-at).toFixed(2),linuxProcessWriteBytes:Number.isFinite(before)&&Number.isFinite(after)?after-before:null}}
const rowsOf=count=>Array.from({length:count},(_,i)=>({id:i<Math.min(count,16000)?'episode:e-'+String(i).padStart(18,'0'):'visual-fragment:e-'+String(i-16000).padStart(18,'0')+':scene',text:'合成向量 '+i}))
const fakeVector=text=>{const out=new Float32Array(DIMENSION);out[0]=1;out[1]=createHash('sha256').update(text).digest()[0]/256;return out}
function digest(rows){const sha=createHash('sha256');for(const [id,item] of [...rows].sort((a,b)=>a[0].localeCompare(b[0]))){sha.update(JSON.stringify([id,item.hash]));sha.update(Buffer.from(item.vector.buffer,item.vector.byteOffset,item.vector.byteLength))}return sha.digest('hex')}
async function run(count){
 const dir=mkdtempSync(join(tmpdir(),'dsh-vector-cp3b-')),root=join(dir,'embedding-memory-index'),rows=rowsOf(count),path=join(root,VECTOR_DB),modelId='cp3-synthetic';let embedded=0
 const provider={embedDocuments:async texts=>{embedded+=texts.length;return texts.map(fakeVector)},embedQuery:async()=>fakeVector('query')},options={dataDir:dir,provider,modelId,logger:{warn(){}}}
 try{
  const oldRows=rows.slice(0,Math.min(count,LEGACY_VECTOR_LIMIT)),vectorFile='vectors-12345678-1234-1234-1234-123456789abc.f32',manifest={schema:1,modelId,dimension:DIMENSION,vectorFile,updatedAt:'2026-01-01T00:00:00Z',entries:oldRows.map(r=>({id:r.id,hash:hashText(r.text)}))}
  mkdirSync(root);const buffer=Buffer.alloc(oldRows.length*bytesPerVector);oldRows.forEach((r,i)=>Buffer.from(fakeVector(r.text).buffer).copy(buffer,i*bytesPerVector));writeFileSync(join(root,vectorFile),buffer);writeFileSync(join(root,'manifest.json'),JSON.stringify(manifest))
  let index=createEmbeddingMemoryIndex(options);const migration=await measure(()=>index.initialize());assert.equal(migration.result,true);assert.equal(embedded,0)
  const migrated=readVectorDatabase(path,{integrity:true});assert.equal(migrated.rows.size,oldRows.length)
  assert.equal(digest(migrated.rows),digest(new Map(oldRows.map(r=>[r.id,{hash:hashText(r.text),vector:fakeVector(r.text)}]))))
  const fill=await measure(()=>index.sync(rows));assert.equal(fill.result.ok,true);assert.equal(index.status().indexed,Math.min(count,MAX_ENTRIES));assert.equal(embedded,Math.min(count,MAX_ENTRIES)-oldRows.length)
  const selected=rows.slice(0,MAX_ENTRIES),original=selected[0],changed={...original,text:'实际变化的合成向量'},update=await measure(()=>index.upsert([changed]));assert.equal(update.result.updated,1)
  const removal=await measure(()=>Promise.all(selected.slice(1,5).map(r=>index.remove([r.id]))));assert.deepEqual(removal.result.map(x=>x.removed),[1,1,1,1]);const dbBytes=statSync(path).size
  const expected=new Map([changed,...selected.slice(5)].map(r=>[r.id,{hash:hashText(r.text),vector:fakeVector(r.text)}])),actual=readVectorDatabase(path,{integrity:true});assert.equal(digest(actual.rows),digest(expected))
  index=createEmbeddingMemoryIndex(options);const reopen=await measure(()=>index.initialize());assert.equal(reopen.result,true);assert.equal(index.status().indexed,expected.size)
  assert.equal((await index.search('query',[original],{readOnly:true,minScore:0})).items.length,0)
  assert.equal((await index.search('query',[changed],{readOnly:true,minScore:0})).items[0].id,changed.id)
  return {requested:count,migrated:oldRows.length,indexed:expected.size,dbBytes,peakSampledRSS:peak,legacyPayloadBytes:buffer.length,migration,fill,update,removal,reopen,digestVerified:true}
 }finally{rmSync(dir,{recursive:true,force:true})}
}
const counts=process.argv.slice(2).map(Number);assert.ok(counts.every(n=>Number.isSafeInteger(n)&&n>=8&&n<=64000))
const results=[];for(const count of counts.length?counts:[3200,9440,10000,32000,64000])results.push(await run(count))
console.log(JSON.stringify({node:process.version,platform:process.platform,bytesPerVector,fixture:'synthetic, real automatic migration and production row commits; sampled RSS is not peak process measurement; not Windows throughput',results},null,2))
