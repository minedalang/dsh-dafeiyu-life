import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
import {runInNewContext} from 'node:vm'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {buildVideoExplorationEvent} from '../lib/video-experience.mjs'
import {buildLifeTimeline} from '../lib/life-timeline.mjs'
const A='a'.repeat(16),B='b'.repeat(16),BV='BV1234567890',OTHER='BV0987654321',T=Date.parse('2026-11-18T12:00:00Z')
const id=n=>n.toString(16).padStart(32,'0')
const day=at=>{const d=new Date(at);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
const watch=(n,bvid=BV,extra={})=>({observationId:id(n),bvid,day:day(T),title:'同一公开视频',observedAt:T,...extra})
const event=(n,{tag=A,bvid=BV,visual,subtitle,source='main-session'}={})=>buildVideoExplorationEvent({bvid,info:{ok:true,bvid,title:'同一公开视频',duration:30},visual,subtitle,source,accountTag:tag,operationId:id(n),at:T})
const full={ok:true,bvid:BV,status:'analyzed',times:[2,8,15],image_source:'B站低清预览',description:'私下模型说明，不应出现在手账'}
function fixture(){const dir=mkdtempSync(join(tmpdir(),'dsh-owner-watch-proof-'));let account=A,now=T+1000
 const open=()=>createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,now:()=>now,getConfig:()=>({mainSessionMemoryHalfLifeDays:15}),logger:{warn(){}}})
 let g=open();return {get g(){return g},reopen(){g.close();g=open()},migrate(){g.close();try{return migrateEpisodicAuthority({dataDir:dir,checkExclusive:()=>true})}finally{g=open()}},switch(v){account=v},time(v){now=v},close(){g.close();rmSync(dir,{recursive:true,force:true})}}
}
test('same-operation evidence survives restart without gallery, never borrowing other same-BV observations',()=>{
 const f=fixture();try{
  const focus={...event(4,{visual:full,source:'bili-life'})}
  const cached=event(5,{visual:{...full,status:'cached'}})
  assert.equal(f.g.recordEvents([event(1,{visual:full}),event(2),event(3,{tag:B,visual:full}),focus,cached]).added,4)
  f.reopen()
  const ownerWatches=[watch(1),watch(2),watch(3),watch(4,BV,{observationKind:'focus'}),watch(5),watch(6)]
  const evidence=f.g.ownerWatchEvidence({accountTag:A,ownerWatches})
  assert.deepEqual(evidence.map(x=>[x.observationId,x.visual?.frameCount||0,x.metadata===true]),[[id(1),3,false],[id(2),0,true],[id(4),3,false]])
  const rows=buildLifeTimeline({ownerWatches,ownerWatchEvidence:evidence,now:T+1000})
  const row=n=>rows.find(x=>x.id==='owner-watch:'+id(n)&&x.bvid===BV)
  assert.match(row(1).detail,/3 个 B站低清预览采样画面/);assert.equal(row(1).visualGalleryId,undefined)
  assert.match(row(2).detail,/未保留本次完整视觉证明/)
  assert.match(row(4).detail,/主 Session 局部补看.*3 个/)
  for(const n of [3,5,6])assert.doesNotMatch(row(n).detail,/采样画面|完整视觉证明/)
  assert.deepEqual(f.g.ownerWatchEvidence({accountTag:A,ownerWatches:[watch(1,OTHER)]}),[])
  assert.doesNotMatch(buildLifeTimeline({ownerWatches:[watch(1,OTHER)],ownerWatchEvidence:evidence,now:T+1000})[0].detail,/采样画面/)
  assert.doesNotMatch(JSON.stringify(evidence),/私下模型说明|private-session/)
  f.switch(B);assert.deepEqual(f.g.ownerWatchEvidence({accountTag:A,ownerWatches}),[])
  assert.equal(f.g.ownerWatchEvidence({accountTag:B,ownerWatches}).length,1)
 }finally{f.close()}
})
test('thought story uses only live public notes from the exact verified observation',()=>{
 const f=fixture();try{
  const note='演示者用螺丝刀拆开录音机外壳。';
  const different='画面切换到一辆停着的自行车。';
  const privateNote='私有观察里提到一盒彩色磁带。';
  const scene=description=>({...full,description:'视觉记忆摘要：'+description});
  assert.equal(f.g.recordEvents([event(1,{visual:scene(note),source:'bili-life'}),
   event(2,{visual:scene(different),source:'bili-life'}),event(3,{visual:scene(privateNote)})]).added,3);
  f.reopen();
  const ownerWatches=[watch(1),watch(3)];
  assert.equal(f.g.ownerWatchEvidence({accountTag:A,ownerWatches})[0].visual.sceneNotes,undefined);
  let evidence=f.g.ownerWatchEvidence({accountTag:A,ownerWatches,includePublicSceneNotes:true});
  assert.deepEqual(evidence[0].visual.sceneNotes,[note]);
  assert.equal(evidence[1].visual.sceneNotes,undefined);
  const actionRef='f'.repeat(16),observation={at:T,action:'observe-video',title:'录音机拆解',bvid:BV,observationId:id(1),visualSource:'low-resolution-preview',frameCount:3,actionRef};
  const build=(patch={})=>buildLifeTimeline({now:T+1000,explorationEvidence:[{...observation,...patch}],ownerWatchEvidence:evidence})[0];
  assert.deepEqual(build().sceneNotes,[note]);assert.equal(build().actionRef,actionRef);
  for(const patch of [{observationId:id(2)},{observationId:id(3)},{frameCount:2},{bvid:OTHER}])assert.equal(build(patch).sceneNotes,undefined);
  f.time(T+14*86400000);
  evidence=f.g.ownerWatchEvidence({accountTag:A,ownerWatches,includePublicSceneNotes:true});
  assert.equal(build().sceneNotes,undefined);assert.equal(build().title,'录音机拆解');
 }finally{f.close()}
})

test('partial sampling stays partial and fading cannot be repaired from archive or same-BV gallery',()=>{
 const f=fixture();try{
  const partial=event(7);partial.visualObservationState='fresh';partial.experience.partialVisualReceipt={source:'low-resolution-preview',sampledTimesMs:[2000,8000,15000],describedTimesMs:[2000,15000],notes:['不公开的模型观察'],interpretation:'partial-model-observation-not-semantic-proof'}
  assert.equal(f.g.recordEvents([partial,event(8,{visual:full})]).added,2)
  const ownerWatches=[watch(7),watch(8)]
  let evidence=f.g.ownerWatchEvidence({accountTag:A,ownerWatches})
  assert.deepEqual(evidence[0].partial,{source:'low-resolution-preview',sampledCount:3,describedCount:2,sampledTimesMs:[2000,8000,15000],describedTimesMs:[2000,15000]})
  assert.equal(evidence[0].visual,undefined)
  assert.match(buildLifeTimeline({ownerWatches,ownerWatchEvidence:evidence,now:T+1000}).find(x=>x.id==='owner-watch:'+id(7)).detail,/2\/3.*局部模型描述/)
  assert.doesNotMatch(JSON.stringify(evidence),/不公开的模型观察/)
  f.time(T+14*86400000);assert.deepEqual(f.g.ownerWatchEvidence({accountTag:A,ownerWatches}),[])
  f.reopen();assert.deepEqual(f.g.ownerWatchEvidence({accountTag:A,ownerWatches}),[])
 }finally{f.close()}
})
test('timeline only enriches exact same ID/BV, preserves independent gallery reference and old record',()=>{
 const ownerWatches=[watch(1,BV,{visualGalleryId:id(88)}),watch(2),watch(3)]
 const proof={observationId:id(1),bvid:BV,visual:{source:'decoded-public-video',frameCount:3}}
 const ownerWatchEvidence=[proof,{...proof,observationId:id(2),bvid:OTHER},{...proof,observationId:id(3)},{...proof,observationId:id(3)}]
 const rows=buildLifeTimeline({ownerWatches,ownerWatchEvidence,now:T+1000})
 assert.match(rows.find(x=>x.id==='owner-watch:'+id(1)).detail,/3 个公开视频离线解码/)
 assert.equal(rows.find(x=>x.id==='owner-watch:'+id(1)).visualGalleryId,id(88))
 for(const n of [2,3])assert.equal(rows.find(x=>x.id==='owner-watch:'+id(n)).detail,'主 Session 指定观看')
})
test('actual owner timeline route reads exact evidence once, fails soft and suppresses stale account generation',async()=>{
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
 const a=host.indexOf("    if (req.method === 'GET' && path === '/api/bili-duty/life-timeline') {"),b=host.indexOf("    if(req.method==='GET' && path==='/api/bili-duty/onboarding/status')",a);assert.ok(a>=0&&b>a)
 for(const mode of ['normal','failure','changed','trace-failure','trace-other-scope','expression-failure','local','scope-during-await']){
  let calls=0,traceCalls=0,expressionCalls=0,generation=1,lateScope=false;const ownerWatches=[watch(1)];const ctx={req:{method:'GET'},res:{},path:'/api/bili-duty/life-timeline',url:new URL('http://local/api/bili-duty/life-timeline'),dayKey:day,Date,
   recentComments:()=>({rows:[]}),commentVisibilityForManagement:()=>()=>null,stateDir:'/unused',accountRuntimeDir:'/unused',cfg:{},videoCommentReadiness:()=>({}),lifeAgentEvents:{status:()=>({})},lifeWillingness:{status:()=>({})},listFriendRelationships:()=>[],emotionalState:{snapshot:()=>({history:[]})},
   trustedLifeAccountTag:()=>mode==='local'?'':A,lifeWillingnessScope:()=>mode==='trace-other-scope'||mode==='local'||lateScope?B:A,mainSessionBridge:{ownerExpressionEvidence:({scope})=>{expressionCalls++;assert.equal(scope,mode==='local'?B:A);if(mode==='expression-failure')throw Error('busy');return [{receiptRef:'a'.repeat(16)}]}},lifeDecisionTrace:{list:opts=>{traceCalls++;assert.equal(opts.limit,60);if(mode==='trace-failure')throw Error('busy');return {runs:[{mode:'active'}]}}},accountBinding:{generation:()=>generation,status:()=>({blocked:false,activeUid:'1234567'})},commentInteract:{diaryDiscussionRefs:async()=>{if(mode==='scope-during-await')lateScope=true;return new Map()}},ownedSelectionSnapshot:()=>({ok:true,rows:[],ownerWatches}),lifeDiagnosticFailures:new Map(),
   lifeSharedBiliLinks:{diaryVideoEvidence:()=>[]},universalLifeEpisodes:{list:()=>[]},lifeOpportunities:{timelineEvidence:()=>[]},
   readLifeDiagnostic:(_key,read,fallback)=>{try{return read()}catch{return fallback}},lifeMemory:{ownerWatchEvidence:args=>{calls++;assert.equal(args.accountTag,A);assert.equal(args.ownerWatches,ownerWatches);assert.equal(args.includePublicSceneNotes,true);if(mode==='failure')throw Error('busy');if(mode==='changed')generation++;return [{observationId:id(1),bvid:BV,visual:{source:'decoded-public-video',frameCount:2}}]}},
   buildLifeTimeline:args=>{assert.equal(args.ownerWatchEvidence?.length,['failure','changed','local'].includes(mode)?0:1);assert.equal(args.lifeTraceRuns.length,['trace-failure','trace-other-scope','local'].includes(mode)?0:1);assert.equal(args.ownerExpressionEvidence.length,['expression-failure','trace-other-scope','scope-during-await'].includes(mode)?0:1);return []},groupLifeTimeline:()=>[],sendJson:(_res,status,body)=>({status,body})}
  const result=await runInNewContext('(async function(){'+host.slice(a,b)+'})()',ctx);assert.equal(result.status,mode==='changed'?409:200,result.body?.error);assert.equal(calls,mode==='local'?0:1);assert.equal(traceCalls,['trace-other-scope','local'].includes(mode)?0:1);assert.equal(expressionCalls,['trace-other-scope','scope-during-await','changed'].includes(mode)?0:1)
 }
})

let DatabaseSync;try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{}
test('exact owner evidence follows actual SQLite authority after migration and restart',{skip:!DatabaseSync},()=>{
 const f=fixture();try{
  assert.equal(f.g.recordEvents([event(1,{visual:full}),event(2)]).added,2)
  assert.equal(f.migrate().published,true)
  f.reopen()
  const ownerWatches=[watch(1),watch(2),watch(3)]
  assert.deepEqual(f.g.ownerWatchEvidence({accountTag:A,ownerWatches}).map(x=>[x.observationId,x.visual?.frameCount||0,x.metadata===true]),[[id(1),3,false],[id(2),0,true]])
  f.time(T+14*86400000);assert.deepEqual(f.g.ownerWatchEvidence({accountTag:A,ownerWatches}),[])
  f.reopen();assert.deepEqual(f.g.ownerWatchEvidence({accountTag:A,ownerWatches}),[])
 }finally{f.close()}
})


import {createLifeAgentEvents} from '../lib/life-agent-events.mjs'
import {createLifeSharedBiliLinks} from '../lib/life-shared-bili-links.mjs'
import {freshVideoExperienceObservationId,attachVideoObservationReceipt,carryVideoObservationReceipt} from '../lib/life-episode-video-visual.mjs'
test('observation reference is only a fresh same-account recorded producer operation',()=>{
 const observationId=id(12),base={observationId,bvid:BV,accountTag:A,visual:{status:'analyzed'},proof:{source:'low-resolution-preview',frameCount:3},memoryWrite:{status:'recorded'}}
 const payload=attachVideoObservationReceipt({},base)
 assert.equal(freshVideoExperienceObservationId(carryVideoObservationReceipt(payload,{}),BV,A),observationId)
 assert.equal(JSON.stringify(payload),'{}')
 for(const overrides of [{memoryWrite:{status:'not-recorded'}},{memoryWrite:{status:'coordination-pending'}},{visual:{status:'cached'}},{observationId:'bad'}])
  assert.equal(freshVideoExperienceObservationId(attachVideoObservationReceipt({}, {...base,...overrides}),BV,A),'')
 assert.equal(freshVideoExperienceObservationId(payload,BV,B),'');assert.equal(freshVideoExperienceObservationId(payload,OTHER,A),'')
})
test('shared video diary keeps the exact fresh memory across restart, duplicate source requests and forgetting',()=>{
 const f=fixture(),dir=mkdtempSync(join(tmpdir(),'dsh-scene-shared-'));let scope=A,t=T
 try{
  const open=()=>createLifeAgentEvents({stateDir:dir,getAccountTag:()=>scope,now:()=>t})
  const shares=createLifeSharedBiliLinks({stateDir:dir,getAccountTag:()=>scope,now:()=>t})
  const uid='1234567',targetId=shares.offerFromMessage({uid,role:'friend',text:'private note https://www.bilibili.com/video/'+BV,messageId:'original'}).ids[0]
  assert.equal(shares.recordRead(targetId,{ok:true,kind:'video',bvid:BV,title:'公开视频',authorUid:uid},A).ok,true)
  const ledger=open()
  for(const [n,result] of [[10,'shared-video-visual-observed'],[11,'shared-video-cached-observation'],[12,'shared-video-speech-read'],[13,'shared-video-visual-observed']]){
   t++;ledger.recordDecision({action:'observe_video',result,targetId,mode:'active',observationId:id(n)})
  }
  f.g.recordEvents([event(10,{visual:full}),event(11,{visual:full}),event(12,{visual:full}),event(13,{tag:B,visual:full}),event(14,{visual:full})]);f.reopen()
  const decisions=open().status({includeSharedVideoRefs:true}).timeline
  assert.ok(open().status().timeline.every(x=>!x.observationId))
  assert.deepEqual(decisions.filter(x=>x.observationId).map(x=>x.observationId),[id(13),id(10)])
  const sharedVideoEvidence=shares.diaryVideoEvidence(decisions.map(x=>x.sharedVideoRef),A)
  const req=decisions.filter(x=>x.observationId).map(x=>({observationId:x.observationId,bvid:BV}))
  const memory=f.g.ownerWatchEvidence({accountTag:A,ownerWatches:[...req,...req]})
  assert.equal(memory.length,1)
  const build=ownerWatchEvidence=>buildLifeTimeline({lifeDecisions:decisions,sharedVideoEvidence,ownerWatchEvidence,now:t})
  const rows=build(memory);assert.equal(rows.filter(x=>x.detail.includes('同次清晰观察经历仍保留')).length,1)
  assert.match(rows.find(x=>Date.parse(x.at)===T+1).detail,/3 个 B站低清预览采样画面/)
  assert.doesNotMatch(JSON.stringify(rows),/private note|observationId|sharedVideoRef|私下模型说明/)
  assert.ok(build([...memory,...memory]).every(x=>!x.detail.includes('同次清晰')))
  scope=B;assert.deepEqual(open().status({includeSharedVideoRefs:true}).timeline,[]);scope=A
  f.time(T+14*86400000);assert.ok(build(f.g.ownerWatchEvidence({accountTag:A,ownerWatches:req})).every(x=>!x.detail.includes('同次清晰')))
 }finally{f.close();rmSync(dir,{recursive:true,force:true})}
})
test('episode observation uses same memory only when exact source and frame count agree',()=>{
 const f=fixture();try{
  f.g.recordEvents([event(21,{visual:full}),event(22,{visual:full})]);f.reopen()
  const rows=[{action:'observe-video',at:T,episodeRef:'a'.repeat(16),bvid:BV,title:'视频',observationId:id(21),visualSource:'low-resolution-preview',frameCount:3},
   {action:'observe-video',at:T+1,episodeRef:'b'.repeat(16),bvid:BV,title:'视频',observationId:id(22),visualSource:'low-resolution-preview',frameCount:2},
   {action:'observe-video',at:T+2,episodeRef:'c'.repeat(16),bvid:BV,title:'视频',observationId:id(23),visualSource:'low-resolution-preview',frameCount:3}]
  const evidence=f.g.ownerWatchEvidence({accountTag:A,ownerWatches:rows})
  const diary=buildLifeTimeline({explorationEvidence:rows,ownerWatchEvidence:evidence,now:T+1000})
  assert.match(diary.find(x=>Date.parse(x.at)===T).detail,/同次清晰/);assert.ok(diary.filter(x=>Date.parse(x.at)>T).every(x=>!x.detail.includes('同次清晰')))
  assert.doesNotMatch(JSON.stringify(diary),/observationId|私下模型说明/)
 }finally{f.close()}
})
test('actual owner timeline route batches shared and Episode references, suppresses stale projection',async()=>{
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
 const a=host.indexOf("    if (req.method === 'GET' && path === '/api/bili-duty/life-timeline') {"),b=host.indexOf("    if(req.method==='GET' && path==='/api/bili-duty/onboarding/status')",a)
 for(const changed of [false,true]){
  let generation=1,calls=0;const shareRef='a'.repeat(16),decision={at:T,mode:'active',action:'observe_video',result:'shared-video-visual-observed',sharedVideoRef:shareRef,observationId:id(31)},episode={action:'observe-video',observationId:id(32),bvid:OTHER}
  const ctx={req:{method:'GET'},res:{},path:'/api/bili-duty/life-timeline',url:new URL('http://local/api/bili-duty/life-timeline'),dayKey:day,Date,recentComments:()=>({rows:[]}),commentVisibilityForManagement:()=>()=>null,stateDir:'/unused',accountRuntimeDir:'/unused',cfg:{},videoCommentReadiness:()=>({}),lifeAgentEvents:{status:()=>({timeline:[decision]})},lifeWillingness:{status:()=>({})},listFriendRelationships:()=>[],emotionalState:{snapshot:()=>({history:[]})},trustedLifeAccountTag:()=>A,lifeWillingnessScope:()=>A,lifeDecisionTrace:{list:()=>({runs:[]})},mainSessionBridge:{ownerExpressionEvidence:()=>[]},accountBinding:{generation:()=>generation,status:()=>({blocked:false,activeUid:'1234567'})},commentInteract:{diaryDiscussionRefs:async()=>new Map()},ownedSelectionSnapshot:()=>({ok:true,rows:[],ownerWatches:[watch(33)]}),lifeDiagnosticFailures:new Map(),lifeSharedBiliLinks:{diaryVideoEvidence:()=>[{ref:shareRef,bvid:BV,title:'分享视频'}]},universalLifeEpisodes:{list:()=>[]},lifeOpportunities:{timelineEvidence:opts=>{assert.equal(opts.includeObservationRefs,true);return [episode]}},readLifeDiagnostic:(_key,fn)=>fn(),lifeMemory:{ownerWatchEvidence:args=>{calls++;assert.deepEqual(Array.from(args.ownerWatches,x=>x.observationId),[id(33),id(32),id(31)]);if(changed)generation++;return [{observationId:id(31),bvid:BV,visual:{source:'low-resolution-preview',frameCount:2}}]}},buildLifeTimeline:args=>{assert.equal(args.ownerWatchEvidence.length,changed?0:1);return []},groupLifeTimeline:()=>[],sendJson:(_res,status,body)=>({status,body})}
  const result=await runInNewContext('(async function(){'+host.slice(a,b)+'})()',ctx);assert.equal(result.status,changed?409:200,result.body?.error);assert.equal(calls,1)
 }
})

import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'

test('admitted observation keeps exact pending reference, resolves after original outbox restart, never guesses memory',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-observation-pending-'));let blocked=true,clock=T,scope=A,g,c
 const open=()=>{g=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,now:()=>clock,logger:{warn(){}}});c=createLifeMemoryCoordinator({dataDir:dir,getAccountTag:()=>scope,now:()=>clock,memoryGateway:{...g,recordEvents:(...a)=>{if(blocked)throw Error('isolated IO failure');return g.recordEvents(...a)}},lifeReflection:{addEvents:()=>({ok:true})},logger:{warn(){}}})}
 open();try{
  const e=event(71,{visual:full,source:'bili-life'}),receipt=await c.recordEvents([e]);assert.equal(receipt.admitted,true);assert.equal(receipt.ok,false)
  const payload=attachVideoObservationReceipt({}, {observationId:id(71),bvid:BV,accountTag:A,visual:{status:'analyzed'},proof:{source:'low-resolution-preview',frameCount:3},memoryWrite:{status:'coordination-pending'},memoryAdmitted:receipt.admitted})
  const ref=freshVideoExperienceObservationId(payload,BV,A);assert.equal(ref,id(71));assert.equal(JSON.stringify(payload),'{}')
  const rows=[{action:'observe-video',episodeRef:'a'.repeat(16),at:T,bvid:BV,title:'已核验视频',visualSource:'low-resolution-preview',frameCount:3,observationId:ref}]
  const diary=()=>buildLifeTimeline({explorationEvidence:rows,ownerWatchEvidence:g.ownerWatchEvidence({accountTag:A,ownerWatches:rows}),now:clock})
  assert.doesNotMatch(diary()[0].detail,/同次清晰/)
  c.stop();g.close();blocked=false;open();assert.equal((await c.flush()).ok,true)
  assert.match(diary()[0].detail,/同次清晰/)
  scope=B;assert.doesNotMatch(diary()[0].detail,/同次清晰/);scope=A
  clock=T+80*86400000;assert.deepEqual(g.ownerWatchEvidence({accountTag:A,ownerWatches:rows}),[])
 }finally{c.stop();g.close();rmSync(dir,{recursive:true,force:true})}
})

test('native focus diary persists exact independent verified window without changing Life counters or exposing internal references',()=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-native-focus-diary-'));const cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred);let clock=T,scope=cred
 const open=()=>createLifeOpportunities({stateDir:dir,getCredential:()=>scope,now:()=>clock})
 try{
  const store=open(),seed=store.beginVideoObservation({accountTag:account,source:'social-read-now',sourceId:'same-source',ok:true,at:T,bvid:BV,title:'测试公开视频'},account)
  assert.equal(seed.ok,true,JSON.stringify(seed));assert.equal(store.recordVideoVisual(seed.id,{ok:true,bvid:BV,depth:'standard',frameCount:3,source:'low-resolution-preview'},account).ok,true)
  const before=store.intentions({includeClosed:true})[0],operationId=id(81),proof={bvid:BV,source:'decoded-public-video-focus',frameCount:2,startMs:4000,endMs:9000,operationId,observationId:operationId,visualGalleryId:id(82),description:'RAW MODEL TEXT'}
  assert.equal(store.recordVideoFocus(seed.id,proof,account).ok,true)
  assert.equal(store.recordVideoFocus(seed.id,proof,account).duplicate,true)
  assert.equal(store.recordVideoFocus(seed.id,{...proof,bvid:OTHER},account).ok,false)
  assert.equal(store.recordVideoFocus(seed.id,{...proof,operationId:id(83)},B).ok,false)
  const after=open().intentions({includeClosed:true})[0];assert.deepEqual(after,before)
  const evidence=open().timelineEvidence({includeObservationRefs:true}),focus=evidence.filter(x=>x.action==='focus-video')
  assert.equal(focus.length,1);assert.equal(focus[0].observationId,operationId);assert.equal(focus[0].visualGalleryId,id(82))
  assert.doesNotMatch(JSON.stringify(evidence),/RAW MODEL TEXT/)
  assert.equal(open().timelineEvidence().find(x=>x.action==='focus-video').observationId,undefined)
  assert.equal(open().timelineEvidence({includeReportReceipts:true}).some(x=>x.action==='focus-video'),false)
  const proofRows=[{observationId:operationId,bvid:BV,visual:{source:'decoded-public-video',frameCount:2}}]
  const diary=buildLifeTimeline({explorationEvidence:evidence,ownerWatchEvidence:proofRows,now:T+1})
  const row=diary.find(x=>x.label==='自主补看视频画面');assert.match(row.detail,/4–9 秒.*2 个.*同次清晰/);assert.equal(row.visualGalleryId,id(82));assert.equal(diary.filter(x=>x.type==='life-visual').length,2)
  assert.doesNotMatch(JSON.stringify(diary),/RAW MODEL TEXT|observationId/)
  assert.doesNotMatch(buildLifeTimeline({explorationEvidence:evidence,now:T+1}).find(x=>x.label==='自主补看视频画面').detail,/同次清晰/)
  scope={dedeuserid:'7654321',sessdata:'test'};assert.deepEqual(open().timelineEvidence({includeObservationRefs:true}),[])
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('partial shared-video receipt persists exact counts, not a complete read or new followup',()=>{
 const f=fixture(),dir=mkdtempSync(join(tmpdir(),'dsh-shared-partial-proof-'));let scope=A,t=T
 try{
  const open=()=>createLifeAgentEvents({stateDir:dir,getAccountTag:()=>scope,now:()=>t})
  const shares=createLifeSharedBiliLinks({stateDir:dir,getAccountTag:()=>scope,now:()=>t})
  const uid='1234567',targetId=shares.offerFromMessage({uid,role:'friend',text:'PRIVATE https://www.bilibili.com/video/'+BV,messageId:'partial'}).ids[0]
  assert.equal(shares.recordRead(targetId,{ok:true,kind:'video',bvid:BV,title:'公开视频',authorUid:uid},A).ok,true)
  const ledger=open(),partial={source:'low-resolution-preview',sampledCount:3,describedCount:2,description:'PRIVATE MODEL'}
  const e=event(41);e.visualObservationState='fresh';e.experience.partialVisualReceipt={source:partial.source,sampledTimesMs:[2000,8000,15000],describedTimesMs:[2000,15000],notes:['PRIVATE MEMORY'],interpretation:'partial-model-observation-not-semantic-proof'}
  assert.equal(f.g.recordEvents([e,event(42,{visual:full})]).added,2);f.reopen()
  for(const [n,result,p,mode,failed] of [[41,'shared-video-no-evidence',partial,'active',false],[42,'shared-video-speech-read',partial,'active',false],[43,'shared-video-no-evidence',{...partial,describedCount:3},'active',false],[44,'shared-video-no-evidence',partial,'shadow',false],[45,'shared-video-no-evidence',partial,'active',true]]){
   t++;ledger.recordDecision({action:'observe_video',result,targetId,mode,failed,partialObservation:p,observationId:id(n),visualGalleryId:id(88)})
  }
  assert.ok(open().status().timeline.every(row=>!row.partialObservation&&!row.observationId&&!row.sharedVideoRef))
  const decisions=open().status({includeSharedVideoRefs:true}).timeline
  assert.deepEqual(decisions.filter(row=>row.partialObservation).map(row=>row.observationId),[id(42),id(41)])
  assert.ok(decisions.every(row=>!row.followupQueued&&!row.visualGalleryId))
  const sharedVideoEvidence=shares.diaryVideoEvidence(decisions.map(x=>x.sharedVideoRef),A)
  const requests=decisions.filter(x=>x.observationId).map(x=>({observationId:x.observationId,bvid:BV}))
  const build=ownerWatchEvidence=>buildLifeTimeline({lifeDecisions:decisions,sharedVideoEvidence,ownerWatchEvidence,now:t})
  const rows=build(f.g.ownerWatchEvidence({accountTag:A,ownerWatches:requests}));assert.equal(rows.length,2)
  assert.ok(rows.every(row=>row.label==='部分观察视频画面'&&row.bvid===BV&&row.detail.includes('2/3')&&!row.visualGalleryId))
  assert.equal(rows.filter(row=>row.detail.includes('同次清晰局部')).length,1)
  assert.match(rows.find(row=>Date.parse(row.at)===T+2).detail,/另有字幕或转写证据/)
  assert.doesNotMatch(JSON.stringify(rows),/PRIVATE|observationId|sharedVideoRef/)
  f.time(T+14*86400000);assert.ok(build(f.g.ownerWatchEvidence({accountTag:A,ownerWatches:requests})).every(row=>!row.detail.includes('同次清晰')))
  scope=B;assert.deepEqual(open().status({includeSharedVideoRefs:true}).timeline,[])
 }finally{f.close();rmSync(dir,{recursive:true,force:true})}
})

test('exact source CID and samples and independent speech survive original memory restart, then forget',()=>{
 const f=fixture();try{
  const subtitle={bvid:BV,cid:'456',text:'真实字幕文字',timed_segments:[{startSeconds:1.25,endSeconds:2.5,text:'真实字幕文字'}]}
  const visual={...full,sampling:{cid:'123'}}
  const legacy=event(83,{visual:full});delete legacy.experience.visualReceipt.frameTimesMs
  assert.equal(f.g.recordEvents([event(81,{visual,subtitle}),event(82,{subtitle}),legacy]).added,3)
  f.reopen()
  const req=[watch(81),watch(82),watch(83)]
  const proof=f.g.ownerWatchEvidence({accountTag:A,ownerWatches:req})
  assert.deepEqual(proof[0].visual,{source:'low-resolution-preview',frameCount:3,frameTimesMs:[2000,8000,15000],cid:'123'})
  assert.deepEqual(proof[0].speech,{source:'official-subtitles',cid:'456',spans:[{startMs:1250,endMs:2500}]})
  assert.deepEqual(proof[1].speech,proof[0].speech);assert.equal(proof[1].visual,undefined)
  assert.equal(proof[2].visual.frameTimesMs,undefined);assert.equal(proof[2].visual.cid,undefined)
  const rows=buildLifeTimeline({ownerWatches:req,ownerWatchEvidence:proof,now:T+1000})
  assert.match(rows.find(x=>x.id==='owner-watch:'+id(81)).detail,/实际采样时刻：2、8、15 秒/)
  assert.doesNotMatch(JSON.stringify(proof),/真实字幕文字/)
  f.switch(B);assert.deepEqual(f.g.ownerWatchEvidence({accountTag:B,ownerWatches:req}),[]);f.switch(A)
  f.time(T+80*86400000);assert.deepEqual(f.g.ownerWatchEvidence({accountTag:A,ownerWatches:req}),[])
 }finally{f.close()}
})
