/** Offline dev.4 feasibility probe only. NOT a production recall or validation API.
 * Measures a scalar maintenance projection and exact parent lookup. Existing
 * authoritative validation stays mandatory. Temporary synthetic data only. */
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {DatabaseSync} from 'node:sqlite'
import {createCandidateEpisodicStore,readVerifiedCandidateEpisodicSnapshot} from '../lib/episodic-sqlite-migration.mjs'
import {expandVideoObservationGroups,packVideoObservationGroups,groupNewVideoObservation} from '../lib/video-memory-observation-groups.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {__test,desiredStage} from '../lib/life-memory-gateway.mjs'

const root=mkdtempSync(join(tmpdir(),'episodic-projection-probe-'))
const file=join(root,'probe.sqlite3'),clock=Date.parse('2026-12-01T00:00:00Z'),accountTag='a'.repeat(16),day=86400000
const db=new DatabaseSync(file)
// Fixed structural fields only; no new semantic rules. Inherited child scope
// is projected from its parent; invalid children MUST still fail full validation.
const cte=`WITH expanded(parentId,position,childPosition,kind,accountTag,visibility,bvid,body) AS (
 SELECT id,position,-1,json_extract(body,'$.kind'),json_extract(body,'$.accountTag'),json_extract(body,'$.visibility'),json_extract(body,'$.bvid'),body FROM episodic_rows
 UNION ALL
 SELECT r.id,r.position,CAST(j.key AS INTEGER),json_extract(r.body,'$.kind'),json_extract(r.body,'$.accountTag'),json_extract(r.body,'$.visibility'),json_extract(r.body,'$.bvid'),j.value
 FROM episodic_rows r JOIN json_each(r.body,'$.visualObservations') j
)`
const fields=['id','stage','at','reinforcedAt','importance','reinforceCount','emotionImprint','relationDecay','relationHalfLifeDays','actorUid']
const scalarSQL=cte+` SELECT parentId,position,childPosition,kind,accountTag,visibility,bvid,${fields.map(k=>`json_extract(body,'$.${k}') AS ${k}`).join(',')},CASE WHEN json_type(body,'$.partialVisualMemo') IS NULL OR json_type(body,'$.partialVisualMemo')='null' THEN 0 ELSE 1 END AS partial FROM expanded ORDER BY position,childPosition`
const projection=()=>db.prepare(scalarSQL).all().map(row=>({...row}))
const bytes=x=>Buffer.byteLength(JSON.stringify(x))
const asEpisode=e=>__test.asEpisode(e,clock)
const video=(key,at)=>asEpisode({kind:'watch',key:'video-explore:'+key,bvid:'BV1234567890',title:'合成视频观察',at,accountTag,experience:{source:'bili-life',metadata:true,preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},visualSceneNotes:['画面里出现两个角色'],purpose:'自主探索'}})
try{
 const videoRoot=video('projection-root',clock-10*day),child=video('projection-child',clock),rows=[videoRoot];assert.equal(groupNewVideoObservation(rows,child),true);rows.push(child)
 for(let i=0;i<3198;i++)rows.push(asEpisode(prepareGeneralExperience({memoryKind:'learning',eventId:'projection-'+i,semanticSummary:`我在天文观测中整理第${i}份学习笔记，比较摄影方法并记录练习心得。`,importance:.55,at:clock-(i<800?1000*day:i*1000),accountTag})))
 const packed=packVideoObservationGroups(rows),snapshot={version:1,episodes:packed,archiveKeys:rows.map(e=>e.id),updatedAt:clock}
 createCandidateEpisodicStore(db).replace(snapshot)
 const full=readVerifiedCandidateEpisodicSnapshot(file),expected=expandVideoObservationGroups(packed)
 assert.equal(expected.length,3200);assert.equal(packed.length,3199)
 const minimal=projection()
 assert.equal(minimal.length,expected.length)
 let offset=0
 for(let i=0;i<packed.length;i++){
  const group=expandVideoObservationGroups([packed[i]])
  for(let j=0;j<group.length;j++){
   const e=group[j],m=minimal[offset++];assert.equal(m.parentId,packed[i].id);assert.equal(m.position,i);assert.equal(m.childPosition,j-1)
   for(const k of ['kind','accountTag','visibility','bvid',...fields])assert.equal(m[k],typeof e[k]==='boolean'?Number(e[k]):e[k]??null,`${k} mismatch`)
   assert.equal(m.partial,Number(Boolean(e.partialVisualMemo)))
   // Only compare the existing scalar formula for non-relation fixture rows;
   // real maintenance must still resolve live relationships/revocation/etc.
   assert.equal(desiredStage(m,clock,30),desiredStage(e,clock,30))
  }
 }
 // The exact child lives inside a packed parent, not under its own SQL PK.
 assert.equal(db.prepare('SELECT body FROM episodic_rows WHERE id=?').get(child.id),undefined)
 const parent=db.prepare(cte+" SELECT parentId FROM expanded WHERE json_extract(body,'$.id')=?").get(child.id)
 assert.equal(parent.parentId,videoRoot.id)
 const readParent=db.prepare('SELECT body FROM episodic_rows WHERE id=?').get(parent.parentId)
 assert.deepEqual(expandVideoObservationGroups([JSON.parse(readParent.body)]).find(e=>e.id===child.id),expected.find(e=>e.id===child.id))
 // Separate returned-data volume from database cost. This SQL still walks
 // all packed rows; it is not a true indexed child search or latency promise.
 const raw=db.prepare('SELECT id,position,body FROM episodic_rows ORDER BY position').all()
 const times=[];for(let i=0;i<7;i++){const start=performance.now();projection();if(i)times.push(performance.now()-start)}times.sort((a,b)=>a-b)
 // Counterexample 1: a syntactically valid but noncanonical unrelated row
 // passes the scalar projection; the production read rejects it.
 const victim=packed.at(-1),update=db.prepare('UPDATE episodic_rows SET body=? WHERE id=?')
 update.run(' '+JSON.stringify(victim),victim.id)
 assert.deepEqual(projection(),minimal);assert.throws(()=>readVerifiedCandidateEpisodicSnapshot(file),{code:'SQLITE_ROUNDTRIP_MISMATCH'})
 update.run(JSON.stringify(victim),victim.id)
 // Counterexample 2: malicious child scope field is masked by inherited
 // columns in a naive projection. Full group validation must reject it.
 const bad=structuredClone(packed[0]);bad.visualObservations[0].accountTag='b'.repeat(16)
 update.run(JSON.stringify(bad),bad.id);assert.deepEqual(projection(),minimal);assert.throws(()=>readVerifiedCandidateEpisodicSnapshot(file),/子证据无效/)
 update.run(JSON.stringify(packed[0]),packed[0].id)
 assert.deepEqual(readVerifiedCandidateEpisodicSnapshot(file).snapshot,full.snapshot)
 console.log(JSON.stringify({node:process.version,expandedRows:minimal.length,packedRows:packed.length,scalarEquivalence:true,exactChildParentLookup:true,rawReturnedJsonBytes:bytes(raw),scalarReturnedJsonBytes:bytes(minimal),scalarProjectionMedianMs:+((times[2]+times[3])/2).toFixed(2),noncanonicalUnrelatedRowRejectedByAuthority:true,forgedChildScopeRejectedByAuthority:true,productionSafeAsReplacement:false},null,2))
}finally{db.close();rmSync(root,{recursive:true,force:true})}
