/** Synthetic real-coordinator / reflection readiness workload. No paid model,
 * real user data, platform request, added scheduler or production policy. */
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
const engine=process.argv[2]||'json',scenario=process.argv[3]||'high'
if(!['json','sqlite'].includes(engine)||!['high','low','offline'].includes(scenario))throw Error('usage: benchmark-semantic-decay-reflection.mjs [json|sqlite] [high|low|offline]')
const DAY=86400000,T=Date.parse('2026-09-01T00:00:00Z'),tag='a'.repeat(16),days=100,admissionDays=60
const root=mkdtempSync(join(tmpdir(),'semantic-reflection-benchmark-'));let clock=T,g,r,c,sequence=0,calls=0,withOffer=0
const cfg={masterEnabled:true,mainSessionMemoryEnabled:true,mainSessionReflectionAuto:true,mainSessionMemoryAutoBili:true,mainSessionMemoryHalfLifeDays:30}
const open=()=>createLifeMemoryGateway({dataDir:root,now:()=>clock,getAccountTag:()=>tag,getConfig:()=>cfg,getRelationship:()=>({stage:'friend'}),logger:{warn(){}}})
function event(n){const bvid='BV'+String(n).padStart(10,'0'),base={bvid,at:clock,accountTag:tag,key:'bench-'+n,title:'木制飞鸟雕刻练习',text:'木材雕刻的技法和练习过程值得交流'}
 switch(n%3){case 0:return {...base,kind:'watch',experience:{metadata:true,source:'bili-life',evidenceSchema:'life-video-evidence/v1',vision:true,visualReceipt:{source:'decoded-public-video',frameCount:3},visualSceneNotes:['用木材雕刻飞鸟的翅膀并打磨边缘。']}};case 1:return {...base,kind:'comment'};default:return {...base,kind:'social',actorUid:'1234',key:'social:1234:'+bvid+':5678'}}
}
try{
 g=open();if(engine==='sqlite'){g.close();assert.equal(migrateEpisodicAuthority({dataDir:root,checkExclusive:()=>true}).ok,true);g=open()}
 r=createLifeReflection({dataDir:root,now:()=>clock,getAccountTag:()=>tag,getAccountEpoch:()=>1,getConfig:()=>cfg,memoryGateway:g,commitMemories:()=>({ok:true,added:0,rows:[]}),invokeModel:async prompt=>{
  calls++;const match=prompt.match(/<decay_data>(.*?)<\/decay_data>/s),offered=match?JSON.parse(match[1]):[];if(offered.length)withOffer++
  if(scenario==='offline')throw Error('synthetic unavailable model')
  return JSON.stringify({memories:[],decay_candidates:offered.map(e=>({ref:e.ref,summary:e.target==='fuzzy'?'似乎记得有过一些手工创作的经历。':'隐约记得手工创作。'}))})
 },logger:{warn(){}}})
 c=createLifeMemoryCoordinator({dataDir:root,memoryGateway:g,lifeReflection:r,getAccountTag:()=>tag,getAccountEpoch:()=>1,now:()=>clock,logger:{warn(){}}})
 for(let day=0;day<days;day++){
  clock=T+day*DAY
  if(day<admissionDays){const n=scenario==='low'?(day%3===0?1:0):6;if(n){const result=await c.recordEvents(Array.from({length:n},()=>event(++sequence)),{reflect:true});assert.equal(result.ok,true)}}
  // Observe original readiness twice a simulated day. This is an experiment's
  // observation cadence, not a new scheduler or a model call mandate.
  for(let half=0;half<2;half++){clock=T+(day+half/2)*DAY;g.decay();if(r.status().canAutoReflect)await r.reflect({force:false})}
 }
 const metrics=g.status().semanticDecay
 console.log(JSON.stringify({engine,scenario,days,admissionDays,admitted:sequence,observationHours:12,originalCalls:calls,callsWithOffer:withOffer,adjacentTransitions:metrics.applied+metrics.fallback,...metrics},null,2))
}finally{c?.stop();r?.stop();g?.close();rmSync(root,{recursive:true,force:true})}
