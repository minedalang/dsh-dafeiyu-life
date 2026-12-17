import {EPISODIC_MAX_EPISODES} from '../lib/episodic-limits.mjs'
// Synthetic baseline for the approved existing fading rules, not AI semantic decay.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway,episodeHalfLife,__test} from '../lib/life-memory-gateway.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {createLifeMemoryBackup,restoreLifeMemoryBackup,protectMemoryRollbackFiles} from '../lib/data-backup.mjs'
import {createAuthoritativeEpisodicStorage,readAuthoritativeEpisodicSnapshot} from '../lib/episodic-authority.mjs'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
import {createLifeMemoryDetailStore} from '../lib/life-memory-details.mjs'
import {expandVideoObservationGroups,packVideoObservationGroups} from '../lib/video-memory-observation-groups.mjs'
const DAY=86400000,T=Date.parse('2026-12-01T00:00:00Z'),A='a'.repeat(16),BV='BV1234567890',name='life-memory/episodic.json'
function fixture(t,engine){
 const root=mkdtempSync(join(tmpdir(),'dsh-decay-baseline-'));let clock=T,g
 const open=()=>createLifeMemoryGateway({dataDir:root,now:()=>clock,getAccountTag:()=>A,getConfig:()=>({mainSessionMemoryHalfLifeDays:30,mainSessionMemoryEnabled:true}),logger:{warn(){}}})
 g=open();t.after(()=>{g.close();rmSync(root,{recursive:true,force:true})})
 const reopen=()=>{g.close();g=open()}
 if(engine==='sqlite'){g.close();assert.equal(migrateEpisodicAuthority({dataDir:root,checkExclusive:()=>true}).ok,true);g=open()}
 const file=join(root,name),read=()=>readAuthoritativeEpisodicSnapshot(file).snapshot
 return {root,file,get g(){return g},read,rows:()=>expandVideoObservationGroups(read().episodes),advance:at=>clock=at,reopen,replace(episodes){const snapshot=read(),s=createAuthoritativeEpisodicStorage(file);try{s.replace({...snapshot,episodes:packVideoObservationGroups(episodes)})}finally{s.close?.()}reopen()}}
}
const mixed=()=>[
 {kind:'watch',key:'baseline-watch',bvid:BV,title:'木制飞鸟雕刻练习',at:T,accountTag:A,experience:{metadata:true,source:'bili-life',evidenceSchema:'life-video-evidence/v1',vision:true,visualReceipt:{source:'decoded-public-video',frameCount:3},visualSceneNotes:['用木材雕刻飞鸟的翅膀并打磨边缘。']}},
 {kind:'comment',key:'baseline-comment',bvid:BV,text:'木材雕刻的形状真有趣',at:T,accountTag:A},
 {kind:'social',key:'social:1234:'+BV+':5678',bvid:BV,actorUid:'1234',text:'木材雕刻的技巧值得交流',at:T,accountTag:A},
 {kind:'action',key:'life-action:'+A+':baseline-public',action:'video_like',bvid:BV,title:'木制飞鸟雕刻练习',verified:true,at:T,accountTag:A},
 {kind:'action',key:'life-action:'+A+':baseline-owner',action:'read_public_search',visibility:'private-session',verified:true,at:T,accountTag:A},
 {kind:'action',key:'life-action:'+A+':baseline-private',action:'dm_reply',verified:true,at:T,accountTag:A},
 {kind:'private-social',key:'private:owner-session:'+'1'.repeat(20),visibility:'owner-private',subjectUid:'owner',privacyReviewed:true,sensitivity:'low',text:'我和对方讨论了木制飞鸟雕刻的学习过程',emotionImprint:0.4,at:T,accountTag:A},
 prepareGeneralExperience({memoryKind:'learning',eventId:'baseline-experience',semanticSummary:'我学习了木制飞鸟雕刻的过程并整理了练习心得',tags:['手工创作'],emotionImprint:0,at:T,accountTag:A})
]
for(const engine of ['json','sqlite'])test('existing all-source decay and restore do not resurrect evicted experiences: '+engine,t=>{
 const f=fixture(t,engine),events=mixed();assert.ok(events.every(Boolean));assert.equal(f.g.recordEvents(events).added,events.length)
 const initial=f.rows(),backup=createLifeMemoryBackup(f.root),stats={clear:initial.reduce((n,e)=>n+e.text.length,0),fuzzy:0,trace:0,forgotten:0},samples={fuzzy:0,trace:0,forgotten:0}
 // Walk exact production boundaries independently of each source's lifetime.
 const schedule=initial.flatMap(e=>['fuzzy','trace','forgotten'].map((stage,i)=>({id:e.id,stage,at:T+Math.ceil(episodeHalfLife(e,e.relationHalfLifeDays||30)*[.6,1.35,2.6][i]*DAY)+1}))).sort((a,b)=>a.at-b.at)
 for(const step of schedule){f.advance(step.at);f.g.decay();const row=f.rows().find(e=>e.id===step.id);assert.equal(row.stage,step.stage);stats[step.stage]+=row.text.length;samples[step.stage]++
  for(const field of ['key','bvid','actorUid','incomingText','ownPublicText','visualMemo','readEvidenceKinds','emotionObservation','tags'])assert.equal(row[field],undefined,`${row.kind} ${step.stage} ${field}`)
  if(step.stage==='forgotten'){assert.equal(row.text,'');assert.equal(row.emotionImprint,undefined)}
  else assert.equal(row.emotionImprint,initial.find(e=>e.id===row.id).emotionImprint)
 }
 assert.deepEqual(samples,{fuzzy:8,trace:8,forgotten:8});assert.equal(stats.forgotten,0);assert.ok(stats.clear>stats.fuzzy&&stats.fuzzy>stats.trace)
 assert.equal(f.g.semanticCandidates({domain:'main-session',role:'owner',ids:initial.map(e=>e.id)}).length,0)
 restoreLifeMemoryBackup(f.root,backup);f.reopen();assert.ok(f.rows().every(e=>e.stage==='forgotten'))
 // Fixture only: populate the original capacity window with unrelated recent
 // records. The actual Gateway recordEvents/trimEpisodes evicts the old rows.
 const at=T+1000*DAY;f.advance(at)
 const filler=i=>({kind:'watch',key:'baseline-filler-'+i,bvid:'BV'+String(i).padStart(10,'0'),title:'合成测试记录',at,accountTag:A})
 const current=f.rows(),seed=Array.from({length:EPISODIC_MAX_EPISODES-current.length},(_,i)=>__test.asEpisode(filler(i),at))
 f.replace([...current,...seed]);assert.equal(f.g.recordEvents(Array.from({length:current.length},(_,i)=>filler(EPISODIC_MAX_EPISODES+i))).added,current.length)
 const lost=new Set(initial.map(e=>e.id)),revoked=createLifeMemoryDetailStore({dataDir:f.root}).revokedIds()
 assert.ok(initial.every(e=>revoked.has(e.id)));assert.ok(f.rows().every(e=>!lost.has(e.id)))
 // Cold rollback already consumes all revocations. Ordinary restore must
 // agree for absent rows without broadening the strict repair allowlist.
 const cold=protectMemoryRollbackFiles(f.root,backup.files);assert.equal(expandVideoObservationGroups(JSON.parse(cold[name]).episodes).length,0)
 restoreLifeMemoryBackup(f.root,backup);f.reopen();assert.deepEqual(f.rows().filter(e=>lost.has(e.id)).map(e=>e.kind),[])
 t.diagnostic('synthetic shallow text characters '+JSON.stringify(stats)+'; stage transitions '+JSON.stringify(samples))
})
for(const engine of ['json','sqlite'])test('ordinary restore still imports missing unrevoked comments and private experiences: '+engine,t=>{
 const f=fixture(t,engine),events=mixed();f.g.recordEvents(events);const initial=f.rows(),backup=createLifeMemoryBackup(f.root),missing=initial.filter(e=>['comment','private-social'].includes(e.kind));assert.equal(missing.length,2)
 assert.ok(missing.every(e=>!createLifeMemoryDetailStore({dataDir:f.root}).revokedIds().has(e.id)))
 f.replace(initial.filter(e=>!missing.some(x=>x.id===e.id)))
 restoreLifeMemoryBackup(f.root,backup);f.reopen();for(const row of missing)assert.deepEqual(f.rows().find(e=>e.id===row.id),row)
})
