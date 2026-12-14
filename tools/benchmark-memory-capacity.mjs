/** Offline synthetic capacity probe. Never reads real memory, changes production
 * limits, calls a model, or claims end-to-end support above current limits. */
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {createLifeMemoryGateway,__test} from '../lib/life-memory-gateway.mjs'
import {createHybridIndex} from '../lib/hybrid-memory-search.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
const clock=Date.parse('2026-11-01T00:00:00Z'),tag='a'.repeat(16)
const root=mkdtempSync(join(tmpdir(),'dafeiyu-capacity-'))
const gateway=createLifeMemoryGateway({dataDir:root,now:()=>clock,getAccountTag:()=>tag,logger:{warn(){}}})
const topics=['天文观测','摄影构图','历史阅读','编程练习','音乐创作','绘画练习','生活记录','电影鉴赏']
const rows=Array.from({length:32000},(_,i)=>{
 const topic=topics[i%topics.length]
 const e=prepareGeneralExperience({memoryKind:'learning',eventId:'synthetic-'+i,semanticSummary:`我在${topic}中尝试整理第${i}份学习笔记，反思不同方法的区别，并记录下一步练习思路。`,importance:.55,at:clock-i*1000,accountTag:tag,tags:[topic,'学习笔记']})
 if(!e)throw Error('fixture rejected')
 return __test.asEpisode(e,clock)
})
const measure=fn=>{const start=performance.now(),value=fn();return {value,ms:+(performance.now()-start).toFixed(2)}}
const results=[]
try{
 for(const count of [3200,8000,16000,32000]){
  const episodes=rows.slice(0,count),data={version:1,episodes,archiveKeys:episodes.slice(-30000).map(e=>e.id),migrated:false,updatedAt:clock}
  const serialization=measure(()=>JSON.stringify(data,null,2)+'\n')
  const bytes=Buffer.byteLength(serialization.value)
  const write=measure(()=>writeFileSync(gateway.file,serialization.value))
  const parse=measure(()=>JSON.parse(readFileSync(gateway.file,'utf8')))
  let gatewayResult
  try{const result=measure(()=>gateway.status());gatewayResult={ok:true,ms:result.ms,actual:result.value.total}}catch(error){gatewayResult={ok:false,error:String(error.message)}}
  const idx=createHybridIndex({logger:{warn(){}}})
  try{
   const rebuild=measure(()=>idx.rebuild(episodes.map(e=>({id:e.id,text:e.text,searchText:e.tags.join(' '),at:e.at,importance:e.importance})),String(count)))
   const queries=Array.from({length:5},()=>measure(()=>idx.search('天文观测 学习笔记',{limit:6,now:clock})).ms).sort((a,b)=>a-b)
   results.push({count,bytes,serializeMs:serialization.ms,writeMs:write.ms,readParseMs:parse.ms,gateway:gatewayResult,hybrid:idx.status(),rebuildMs:rebuild.ms,searchMedianMs:queries[2],rssMiB:Math.round(process.memoryUsage().rss/1048576)})
  }finally{idx.close()}
 }
 console.log(JSON.stringify({node:process.version,platform:process.platform,fixture:'synthetic general experiences only; no embeddings, deep details, or backup',results},null,2))
}finally{gateway.close();rmSync(root,{recursive:true,force:true})}
