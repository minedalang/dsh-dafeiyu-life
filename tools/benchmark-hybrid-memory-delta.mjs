/** Synthetic derived-index benchmark; no data directory, model or network. */
import {performance} from 'node:perf_hooks'
import {createHybridIndex} from '../lib/hybrid-memory-search.mjs'
const clock=Date.parse('2026-11-01T00:00:00Z'),count=3200
const topics=['天文观测','摄影构图','历史阅读','编程练习','音乐创作','绘画练习','生活记录','电影鉴赏']
const original=Array.from({length:count},(_,i)=>({id:'synthetic-'+i,text:`我在${topics[i%topics.length]}中整理第${i}份学习笔记，反思不同方法的区别，并记录下一步练习思路。`,searchText:topics[i%topics.length],at:clock-i*1000,importance:.55,exactDateEligible:true}))
const cases=[['metadata-only',original.map((e,i)=>i===100?{...e,importance:.75}:e)],['single-fade',original.map((e,i)=>i===100?{...e,text:'我似乎曾有过一些学习经历',searchText:'',exactDateEligible:false}:e)],['quarter-fade',original.map((e,i)=>i%4===0?{...e,text:'我似乎曾有过一些学习经历',searchText:'',exactDateEligible:false}:e)],['remove-first',original.slice(1)]]
const median=a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)]
const results=[]
for(const sqlite of [false,true]){
 const index=createHybridIndex({sqlite,logger:{warn(){}}});try{
  let signature=0
  index.rebuild(original,String(++signature))
  for(const [scenario,next] of cases){const timings=[]
   for(let i=0;i<8;i++){
    index.rebuild(original,String(++signature));const begin=performance.now();index.rebuild(next,String(++signature));const elapsed=performance.now()-begin
    if(i)timings.push(elapsed)
    if(index.status().count!==next.length)throw Error('unexpected index row count')
    if(scenario==='single-fade'&&index.search('100',{now:clock,filter:e=>e.id==='synthetic-100'}).some(r=>r.evidence>0))throw Error('unexpected match')
   }
   results.push({backend:index.status().backend,scenario,medianMs:+median(timings).toFixed(2)})
  }
 }finally{index.close()}
}
console.log(JSON.stringify({node:process.version,platform:process.platform,rows:count,fixture:'synthetic text, index update only, seven timed repetitions after warm-up',results},null,2))
