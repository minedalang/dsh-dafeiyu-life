// Packaging-only task. No model bytes, credentials, commits or publishing.
import {readFile,writeFile,rename,rm} from 'node:fs/promises'
import {LLAMA_VISION_MODELS} from '../lib/llama-vision-catalog.mjs'
import {fetchOfficialVisionRevision,parseVisionSnapshot,parseTrustedVisionReceipt} from '../lib/trusted-vision-revision.mjs'
const file=new URL('../lib/trusted-vision-snapshot.json',import.meta.url)
const temp=new URL('../lib/trusted-vision-snapshot.json.tmp',import.meta.url)
const snapshot={schema:1,models:{}}
let previous=null
try{previous=JSON.parse(await readFile(file,'utf8'))}catch(error){if(error.code!=='ENOENT')throw error}
for(const model of LLAMA_VISION_MODELS){
  try{
    const receipt=await fetchOfficialVisionRevision(model.id)
    snapshot.models[model.id]={capturedAt:new Date().toISOString(),receipt}
    console.log(`${model.id}: captured official ${receipt.revision}`)
  }catch(error){
    if(error.code==='vision-upstream-same-fixed'){
      console.log(`${model.id}: official files still equal fixed catalogue; no distinct candidate`)
      continue
    }
    const prior=parseVisionSnapshot(model.id,previous)
    if(prior)snapshot.models[model.id]={capturedAt:prior.metadataCapturedAt,receipt:parseTrustedVisionReceipt(model.id,prior)}
    console.warn(`${model.id}: official metadata unavailable; ${prior?'retaining previous verified snapshot':'no distinct offline candidate available'}`)
  }
}
try{await writeFile(temp,JSON.stringify(snapshot,null,2)+'\n',{flag:'wx'});await rename(temp,file)}finally{await rm(temp,{force:true})}
console.log(`Official metadata snapshot: ${Object.keys(snapshot.models).length} distinct candidates`)
