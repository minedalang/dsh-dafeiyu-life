/** Offline synthetic workload for the existing authority/decay contract.
 * No user directory, model, network, or proposed candidate protocol is used.
 * Workload numbers are experimental inputs, not production limits. */
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
const DAY=86400000,start=Date.parse('2026-12-01T00:00:00Z'),tag='a'.repeat(16)
const admissionDays=30,perDay=40,days=180
const engine=process.argv[2]||'json';if(!['json','sqlite'].includes(engine))throw Error('usage: node tools/benchmark-semantic-decay-baseline.mjs [json|sqlite]')
const root=mkdtempSync(join(tmpdir(),'semantic-decay-baseline-'));let clock=start,g
const open=()=>createLifeMemoryGateway({dataDir:root,now:()=>clock,getAccountTag:()=>tag,getConfig:()=>({mainSessionMemoryHalfLifeDays:30,mainSessionMemoryEnabled:true}),logger:{warn(){}}})
function event(n){const at=clock,bvid='BV'+String(n).padStart(10,'0'),title='木制飞鸟雕刻练习',key='synthetic-decay-'+n,accountTag=tag
 switch(n%8){
 case 0:return {kind:'watch',key,bvid,title,at,accountTag,experience:{metadata:true,source:'bili-life',evidenceSchema:'life-video-evidence/v1',vision:true,visualReceipt:{source:'decoded-public-video',frameCount:3},visualSceneNotes:['用木材雕刻飞鸟的翅膀并打磨边缘。']}}
 case 1:return {kind:'comment',key,bvid,text:'木材雕刻的形状真有趣',at,accountTag}
 case 2:return {kind:'social',key:'social:1234:'+bvid+':5678',bvid,actorUid:'1234',text:'木材雕刻的技巧值得交流',at,accountTag}
 case 3:return {kind:'action',key:'life-action:'+tag+':'+key,action:'video_like',bvid,title,verified:true,at,accountTag}
 case 4:return {kind:'action',key:'life-action:'+tag+':'+key,action:'read_public_search',visibility:'private-session',verified:true,at,accountTag}
 case 5:return {kind:'action',key:'life-action:'+tag+':'+key,action:'dm_reply',verified:true,at,accountTag}
 case 6:return {kind:'private-social',key:'private:owner-session:'+n.toString(16).padStart(20,'0'),visibility:'owner-private',subjectUid:'owner',privacyReviewed:true,sensitivity:'low',text:'我和对方讨论了木制飞鸟雕刻的学习过程',emotionImprint:.4,at,accountTag}
 default:return prepareGeneralExperience({memoryKind:'learning',eventId:key,semanticSummary:'我学习了木制飞鸟雕刻的过程并整理了练习心得',tags:['手工创作'],emotionImprint:0,at,accountTag})
 }
}
try{
 g=open();if(engine==='sqlite'){g.close();assert.equal(migrateEpisodicAuthority({dataDir:root,checkExclusive:()=>true}).ok,true);g=open()}
 const previous=new Map(),transitions={},byKind={},publicReflection={adjacent:0,sourceChars:0,destinationChars:0,maxPerDay:0,daysWithAdjacent:0},counts=[]
 for(let day=0;day<days;day++){
  clock=start+day*DAY
  if(day<admissionDays)assert.equal(g.recordEvents(Array.from({length:perDay},(_,i)=>event(day*perDay+i+1))).added,perDay)
  const {data}=g.decay();let adjacentToday=0
  const stageCounts={clear:0,fuzzy:0,trace:0,forgotten:0}
  for(const row of data.episodes){stageCounts[row.stage]++;const old=previous.get(row.id)
   if(old&&old.stage!==row.stage){const k=old.stage+'->'+row.stage;transitions[k]=(transitions[k]||0)+1
    const source=row.kind+':'+row.visibility,kind=byKind[source]??={adjacent:0,sourceChars:0,destinationChars:0};const adjacent=k==='clear->fuzzy'||k==='fuzzy->trace'
    if(adjacent){kind.adjacent++;kind.sourceChars+=old.chars;kind.destinationChars+=row.text.length
     // Only the original public reflection source types, not a claim that
     // any such row is actually in an eligible reflection batch or sent.
     if(row.visibility==='public-event'&&['watch','comment','social'].includes(row.kind)){adjacentToday++;publicReflection.adjacent++;publicReflection.sourceChars+=old.chars;publicReflection.destinationChars+=row.text.length}
    }
   }
   previous.set(row.id,{stage:row.stage,chars:row.text.length})
  }
  if(adjacentToday)publicReflection.daysWithAdjacent++
  publicReflection.maxPerDay=Math.max(publicReflection.maxPerDay,adjacentToday)
  if([29,59,89,119,179].includes(day))counts.push({day:day+1,...stageCounts})
 }
 assert.equal(previous.size,admissionDays*perDay);assert.equal(counts.at(-1).forgotten,previous.size)
 console.log(JSON.stringify({engine,node:process.version,synthetic:{admissionDays,perDay,days,baseHalfLifeDays:30,sources:8},transitions,publicReflection,byKind,counts},null,2))
}finally{g?.close();rmSync(root,{recursive:true,force:true})}
