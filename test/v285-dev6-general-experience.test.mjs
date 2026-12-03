import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createLifeMemoryGateway,desiredStage} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {GENERAL_EXPERIENCE_KINDS,prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {createBackup,createLifeMemoryBackup,restoreBackupFiles,restoreLifeMemoryBackup,inspectLifeMemoryBackup} from '../lib/data-backup.mjs'
const A='a'.repeat(16),B='b'.repeat(16),DAY=86400000,start=Date.parse('2026-11-01T00:00:00Z')
const temp=()=>mkdtempSync(join(tmpdir(),'dafeiyu-dev6-'))
const input=(memoryKind='learning',extra={})=>({memoryKind,eventId:'host-source-1',sourceText:'原始记录只供此轮提炼，不应进入持久文件',semanticSummary:'我尝试整理星空观测笔记并思考新的学习方法',importance:.8,...extra})
const file=(root,name)=>join(root,'life-memory',name)
const json=(root,name)=>JSON.parse(readFileSync(file(root,name),'utf8'))
const fixture=(root,{tag=A,at=start,fail=false}={})=>{
 let scope=tag,clock=at,blocked=fail;const candidates=[]
 const gateway=createLifeMemoryGateway({dataDir:root,getAccountTag:()=>scope,now:()=>clock,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}),logger:{warn(){}}})
 const coordinator=createLifeMemoryCoordinator({dataDir:root,getAccountTag:()=>scope,now:()=>clock,memoryGateway:{...gateway,recordEvents:(...args)=>{if(blocked)throw Error('simulated IO failure');return gateway.recordEvents(...args)}},lifeReflection:{addEvents:e=>{candidates.push(...e);return {added:e.length}}},logger:{warn(){}}})
 return {gateway,coordinator,candidates,scope:v=>scope=v,clock:v=>clock=v,unblock:()=>blocked=false,close:()=>{coordinator.stop();gateway.close()}}
}
const generic=(f,opts={})=>f.gateway.semanticCandidates({kinds:['experience'],limit:100,...opts})
const publicScopes=[{domain:'bili-explore'},{domain:'bili-life',role:'owner',actorUid:'123'},{domain:'bili-dm',role:'owner',actorUid:'123'},{domain:'bili-public-understanding',role:'friend',actorUid:'456'},{domain:'main-session',role:'friend',actorUid:'456'}]
test('five existing activity types enter actual coordinator and fading gateway, isolated from verified platform evidence',async()=>{
 const root=temp();const f=fixture(root)
 try{
  for(const kind of Object.keys(GENERAL_EXPERIENCE_KINDS))assert.equal((await f.coordinator.recordExperience(input(kind))).ok,true)
  const rows=generic(f);assert.equal(rows.length,5);assert.deepEqual(new Set(rows.map(e=>e.memoryKind)),new Set(Object.keys(GENERAL_EXPERIENCE_KINDS)))
  assert.ok(rows.every(e=>e.stage==='clear'&&e.summary.includes('未经独立核验')&&!e.bvid))
  assert.equal((await f.coordinator.recordExperience(input())).duplicate,true)
  assert.equal(f.gateway.recall({query:'星空观测',kinds:['experience']}).length,5)
  for(const scope of publicScopes){assert.deepEqual(generic(f,scope),[]);assert.deepEqual(f.gateway.recall({query:'星空观测',kinds:['experience'],...scope}),[])}
  assert.deepEqual(f.candidates,[]);assert.deepEqual(f.gateway.reflectionEvidence(rows.map(x=>x.id)),[]);assert.deepEqual(f.gateway.publicVideoEvidence(),[])
  const stored=json(root,'episodic.json');assert.ok(stored.episodes.every(e=>e.visibility==='private-session'&&e.accountTag===A))
  const archive=readFileSync(file(root,'archive/2026-11.jsonl'),'utf8');assert.ok(!archive.includes(input().semanticSummary)&&!archive.includes(input().sourceText));assert.equal(archive.trim().split('\n').length,5)
  assert.equal(json(root,'event-outbox.json').pending.length,0)
  f.scope(B);assert.deepEqual(generic(f),[]);assert.equal((await f.coordinator.recordExperience(input())).ok,true);assert.equal(generic(f).length,1)
  f.scope('');assert.deepEqual(generic(f),[]);assert.equal((await f.coordinator.recordExperience(input())).ok,true);assert.equal(generic(f).length,1)
  f.scope(A);assert.equal(generic(f).length,5)
  // Older owner-DM and automatic recall use the default main-session pool.
  assert.deepEqual(f.gateway.semanticCandidates({domain:'main-session',role:'owner'}),[])
  assert.deepEqual(f.gateway.recall({query:'星空观测',domain:'main-session',role:'owner'}),[])
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})
test('admission uses existing reviewed-summary policy and persists only bounded allowed fields, retries under captured account',async()=>{
 const root=temp();let f=fixture(root,{fail:true})
 try{
  for(const bad of [input('unknown'),input('learning',{sourceText:'我的密码：不能保存'}),input('creation',{semanticSummary:'原始记录只供此轮提炼，不应进入持久文件'}),input('tool_use',{importance:NaN})])assert.equal((await f.coordinator.recordExperience(bad)).ok,false)
  assert.equal(f.coordinator.status().pending,0)
  const e=prepareGeneralExperience({...input(),accountTag:A,at:start});assert.ok(e)
  assert.equal((await f.coordinator.recordEvents([{...e,accountTag:B}])).ok,false)
  assert.equal((await f.coordinator.recordEvents([{...e,visibility:'public-event'}])).ok,false)
  const failed=await f.coordinator.recordEvents([{...e,rawHistory:'DO_NOT_PERSIST_RAW',verified:true}],{reflect:false});assert.equal(failed.ok,false)
  const queued=json(root,'event-outbox.json');assert.equal(queued.pending.length,1);assert.deepEqual(queued.pending[0].events,[e]);assert.ok(!JSON.stringify(queued).includes('DO_NOT_PERSIST_RAW'))
  const business=createBackup({root,config:{}});assert.equal(JSON.parse(business.files['life-memory/event-outbox.json']).pending.length,0)
  const owner=createLifeMemoryBackup(root);assert.equal(JSON.parse(owner.files['life-memory/event-outbox.json']).pending.length,1)
  f.close();f=fixture(root,{tag:B});assert.equal((await f.coordinator.flush()).ok,true);assert.equal(f.coordinator.status().pending,0);assert.deepEqual(generic(f),[])
  f.scope(A);assert.equal(generic(f).length,1)
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})
test('four existing stages remove original details, never restore clear text via replay or older owner backup',async()=>{
 const root=temp(),other=temp();let f=fixture(root)
 try{
  assert.equal((await f.coordinator.recordExperience(input())).ok,true)
  const old=createLifeMemoryBackup(root),row=json(root,'episodic.json').episodes[0],key=row.key,id=row.id
  const halfLife=30,thresholds=[.6,1.35,2.6].map(n=>Math.ceil(n*halfLife*(.6+.8*1.35))+1)
  for(const [i,stage] of ['fuzzy','trace','forgotten'].entries()){
   f.clock(start+thresholds[i]*DAY);assert.equal(desiredStage(row,start+thresholds[i]*DAY,halfLife),stage)
   f.gateway.decay();const live=json(root,'episodic.json').episodes[0];assert.equal(live.stage,stage);assert.ok(!JSON.stringify(live).includes(input().semanticSummary));assert.equal(live.key,undefined)
   if(stage==='forgotten')assert.deepEqual(generic(f),[]);else{assert.equal(generic(f)[0].stage,stage);assert.equal(generic(f)[0].at,'')}
   assert.equal(f.gateway.memoryDetailInfo({memoryId:id,accountTag:A,ownerSession:true}).available,false)
   assert.equal(f.gateway.recordEvents([prepareGeneralExperience({...input(),at:start,accountTag:A})]).added,0)
   restoreLifeMemoryBackup(root,old);assert.equal(json(root,'episodic.json').episodes[0].stage,stage)
  }
  // Even if the bounded archive index has lost this ID, an existing revocation
  // protects an evicted report and an old backup cannot restore its clear body.
  const snap=json(root,'episodic.json');snap.episodes=[];snap.archiveKeys=[];writeFileSync(file(root,'episodic.json'),JSON.stringify(snap))
  restoreLifeMemoryBackup(root,old);assert.deepEqual(generic(f),[]);assert.equal(f.gateway.recordEvents([prepareGeneralExperience({...input(),at:start,accountTag:A})]).added,0)
  // A new installation with an owner-confirmed backup can legitimately restore.
  restoreLifeMemoryBackup(other,old);const fresh=fixture(other);try{assert.equal(generic(fresh).length,1)}finally{fresh.close()}
  assert.ok(key)
 }finally{f.close();rmSync(root,{recursive:true,force:true});rmSync(other,{recursive:true,force:true})}
})
test('ordinary export and restore omit generic private rows; explicit owner restore validates generic payload',async()=>{
 const root=temp(),other=temp();const f=fixture(root)
 try{
  await f.coordinator.recordExperience(input('browsing'))
  const ordinary=createBackup({root,config:{}}),owner=createLifeMemoryBackup(root)
  assert.ok(!JSON.stringify(ordinary.files).includes(input().semanticSummary));assert.equal(JSON.parse(ordinary.files['life-memory/episodic.json']).episodes.length,0)
  restoreBackupFiles(root,ordinary);assert.equal(generic(f).length,1)
  restoreBackupFiles(other,ordinary);const fresh=fixture(other);try{assert.deepEqual(generic(fresh),[])}finally{fresh.close()}
  const invalid=structuredClone(owner),name='life-memory/episodic.json',snap=JSON.parse(invalid.files[name]);snap.episodes[0].visibility='public-event';invalid.files[name]=JSON.stringify(snap);invalid.hashes[name]=createHash('sha256').update(JSON.stringify(invalid.files[name])).digest('hex');assert.throws(()=>inspectLifeMemoryBackup(invalid),/可衰减记忆备份无效/)
 }finally{f.close();rmSync(root,{recursive:true,force:true});rmSync(other,{recursive:true,force:true})}
})

test('shutdown snapshot waits for an admitted generic experience to reach the existing private outbox',async()=>{
 const root=temp();const f=fixture(root)
 try{
  const pending=f.coordinator.recordExperience(input())
  const drained=f.coordinator.stopAndWaitCurrent()
  assert.equal(await drained,true)
  assert.equal(f.coordinator.status().pending,0)
  assert.equal(generic(f).length,1)
  assert.equal((await pending).ok,true)
  assert.deepEqual(f.candidates,[])
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})
