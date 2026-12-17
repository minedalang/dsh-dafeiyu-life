import {EPISODIC_MAX_EPISODES,EPISODIC_MAX_FILE_BYTES} from '../lib/episodic-limits.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway,__test} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
const now=Date.parse('2026-11-01T00:00:00Z'),tag='a'.repeat(16),limit=EPISODIC_MAX_FILE_BYTES
const event=i=>({kind:'watch',key:'video-explore:capacity-'+i,bvid:'BV'+String(i).padStart(10,'0'),title:'星空观测与学习记录'.repeat(14),time:new Date(now-i*1000).toISOString(),accountTag:tag,experience:{metadata:true,source:'bili-life',evidenceSchema:'life-video-evidence/v1',subtitle:true,asr:true,vision:true,decoded:true,visualReceipt:{source:'decoded-public-video',frameCount:12},visualSceneNotes:['夜空中星辰呈现不同明暗变化。'.repeat(7),'远处山峰轮廓映衬着天边的光。'.repeat(7),'画面中望远镜缓缓指向夜空。'.repeat(7)],purpose:'学习天文知识与观测方式'.repeat(8)}})
test('ordinary writes cannot publish a snapshot that the existing reader will reject; outbox retains the pending event',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-capacity-limit-'))
 const gateway=createLifeMemoryGateway({dataDir:root,now:()=>now,getAccountTag:()=>tag,logger:{warn(){}}})
 const coordinator=createLifeMemoryCoordinator({dataDir:root,memoryGateway:gateway,lifeReflection:{addEvents:()=>{assert.fail('must not reflect an uncommitted event')}},getAccountTag:()=>tag,now:()=>now,logger:{warn(){}}})
 try{
  const episodes=Array.from({length:EPISODIC_MAX_EPISODES},(_,i)=>__test.asEpisode(event(i),now))
  assert.ok(episodes.every(Boolean))
  const snapshot=n=>JSON.stringify({version:1,episodes:episodes.slice(0,n),archiveKeys:episodes.slice(0,n).map(e=>e.id),migrated:false,updatedAt:now},null,2)+'\n'
  let lo=0,hi=EPISODIC_MAX_EPISODES;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(Buffer.byteLength(snapshot(mid))<=limit)lo=mid;else hi=mid-1}
  assert.ok(lo>0&&lo<EPISODIC_MAX_EPISODES,'fixture must exercise byte ceiling before row count')
  const original=snapshot(lo);writeFileSync(gateway.file,original)
  const result=await coordinator.recordEvents([event(EPISODIC_MAX_EPISODES+1),event(EPISODIC_MAX_EPISODES+2)],{reflect:false})
  assert.equal(result.ok,false);assert.equal(result.pending,1);assert.equal(result.admitted,true)
  assert.equal(readFileSync(gateway.file,'utf8'),original)
  assert.equal(gateway.status().total,lo)
  assert.equal(coordinator.status().pending,1)
 }finally{coordinator.stop();gateway.close();rmSync(root,{recursive:true,force:true})}
})

// A portable backup and local private history can each fit the existing
// capacity yet their union may not. Reject before committing *any* file.
import {createLifeMemoryBackup,restoreLifeMemoryBackup} from '../lib/data-backup.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
test('merged old backup cannot exceed the readable live count, nor alter the original snapshot on failure',()=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-restore-capacity-')),other=mkdtempSync(join(tmpdir(),'dsh-backup-capacity-'))
 const g=createLifeMemoryGateway({dataDir:root,now:()=>now,getAccountTag:()=>tag}),source=createLifeMemoryGateway({dataDir:other,now:()=>now,getAccountTag:()=>tag})
 try{
  const rows=(prefix,count)=>Array.from({length:count},(_,i)=>__test.asEpisode(prepareGeneralExperience({memoryKind:'learning',eventId:prefix+i,semanticSummary:'我整理了星空观测学习笔记',importance:.5,at:now,accountTag:tag}),now))
  const snapshot=episodes=>JSON.stringify({version:1,episodes,archiveKeys:episodes.map(e=>e.id),migrated:false,updatedAt:now},null,2)+'\n'
  const localRows=rows('local',EPISODIC_MAX_EPISODES/2+1),incomingRows=rows('backup',EPISODIC_MAX_EPISODES/2)
  const live=snapshot(localRows),incoming=snapshot(incomingRows)
  writeFileSync(g.file,live);writeFileSync(source.file,incoming)
  const backup=createLifeMemoryBackup(other)
  assert.throws(()=>restoreLifeMemoryBackup(root,backup),/经历总量超出上限/)
  assert.equal(readFileSync(g.file,'utf8'),live)
  assert.equal(g.status().total,EPISODIC_MAX_EPISODES/2+1)
  // At the exact limit, an already-known private row occupies one slot,
  // while every distinct current private row must remain in original order.
  const overlap=[...incomingRows.slice(0,-1),localRows[0]]
  writeFileSync(source.file,snapshot(overlap))
  const fitting=createLifeMemoryBackup(other)
  restoreLifeMemoryBackup(root,fitting)
  const restored=JSON.parse(readFileSync(g.file,'utf8')).episodes
  assert.deepEqual(restored.map(e=>e.id),[...overlap,...localRows.slice(1)].map(e=>e.id))
  assert.equal(new Set(restored.map(e=>e.id)).size,EPISODIC_MAX_EPISODES)
  assert.equal(g.status().total,EPISODIC_MAX_EPISODES)
 }finally{g.close();source.close();rmSync(root,{recursive:true,force:true});rmSync(other,{recursive:true,force:true})}
})
