// Offline admission-only replay of known browser GET request timestamps.
// No network, browser launch, actual account directory or HAR response bodies.
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {browserReadKind} from '../lib/browser-read-admission.mjs'
import {createBiliReadBudget,BiliReadDeferredError} from '../lib/bili-read-budget.mjs'

export async function replayBrowserReadAdmission(har){
  const entries=har?.log?.entries
  if(!Array.isArray(entries))throw Error('invalid-har')
  const rows=[];let ignored=0,missingTime=0
  for(const entry of entries){
    const kind=entry?.request?.method==='GET'?browserReadKind(entry.request.url):null
    if(!kind){ignored++;continue}
    const at=typeof entry.startedDateTime==='string'?Date.parse(entry.startedDateTime):NaN
    if(!Number.isFinite(at)){missingTime++;continue}
    rows.push({kind,at})
  }
  rows.sort((a,b)=>a.at-b.at)
  const dir=await mkdtemp(join(tmpdir(),'dafeiyu-browser-budget-replay-'))
  const origin=rows[0]?.at??0,epoch=1_800_000_000_000
  let clock=epoch,admitted=0,deferred=0
  const byKind={},reasons={}
  try{
    const budget=createBiliReadBudget({dataDir:dir,now:()=>clock,logger:{warn(){}}})
    for(const row of rows){
      clock=epoch+(row.at-origin)
      const counts=byKind[row.kind]??={admitted:0,deferred:0}
      try{budget.acquire(row.kind);admitted++;counts.admitted++}
      catch(error){
        if(!(error instanceof BiliReadDeferredError))throw error
        deferred++;counts.deferred++;reasons[error.reason]=(reasons[error.reason]??0)+1
      }
    }
    return {offline:true,admissionOnly:true,requestCount:entries.length,knownTimedGetCount:rows.length,ignored,missingTime,admitted,deferred,byKind,reasons,
      limitations:['fresh default local budget only','observed GET arrival order, no queue or HTTP results','not a simulation of browser behavior after a blocked request','no platform quota or permission inference']}
  }finally{await rm(dir,{recursive:true,force:true})}
}
async function main(){
  if(process.argv.length!==3)throw Error('usage')
  const har=JSON.parse(await readFile(process.argv[2],'utf8'))
  console.log(JSON.stringify(await replayBrowserReadAdmission(har),null,2))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('Offline browser admission replay failed; check HAR format.');process.exitCode=1})
