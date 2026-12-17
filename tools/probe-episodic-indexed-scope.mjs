/** Offline SQLite locator and capacity feasibility probe. Synthetic data only.
 * Never opens user data or changes the production schema/capacity. The test
 * index is not a replacement for Gateway validation or maintenance. */
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {DatabaseSync} from 'node:sqlite'
import {createCandidateEpisodicStore,readVerifiedCandidateEpisodicSnapshot} from '../lib/episodic-sqlite-migration.mjs'
import {expandVideoObservationGroups,packVideoObservationGroups,groupNewVideoObservation} from '../lib/video-memory-observation-groups.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {__test} from '../lib/life-memory-gateway.mjs'
const root=mkdtempSync(join(tmpdir(),'dsh-indexed-scope-')),clock=Date.parse('2026-12-01T00:00:00Z'),accountTag='a'.repeat(16)
const video=key=>__test.asEpisode({kind:'watch',key:'video-explore:'+key,bvid:'BV1234567890',title:'合成视频观察',at:clock,accountTag,experience:{source:'bili-life',metadata:true,preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},visualSceneNotes:['画面里出现两个角色'],purpose:'自主探索'}},clock)
function fixture(count){
 const parent=video('index-root'),child=video('index-child'),rows=[parent];assert.equal(groupNewVideoObservation(rows,child),true);rows.push(child)
 for(let i=0;i<count-2;i++)rows.push(__test.asEpisode(prepareGeneralExperience({memoryKind:'learning',eventId:'indexed-synthetic-'+i,semanticSummary:`合成学习笔记 ${i}：在摄影中比较方法和练习心得。`,importance:.55,at:clock-i*1000,accountTag}),clock))
 return {rows,parent,child,snapshot:{version:1,episodes:packVideoObservationGroups(rows),archiveKeys:rows.slice(-30000).map(e=>e.id),updatedAt:clock}}
}
const measure=(fn,n=9)=>{fn();const times=[];for(let i=0;i<n;i++){const start=performance.now();fn();times.push(performance.now()-start)}times.sort((a,b)=>a-b);return {medianMs:+times[Math.floor(n/2)].toFixed(3),maxMs:+times.at(-1).toFixed(3)}}
const version=db=>db.prepare('PRAGMA data_version').get().data_version
const atomic=(db,fn)=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(error){db.exec('ROLLBACK');throw error}}
try{
 const results=[]
 for(const count of [3200,8000,16000,32000]){
  const {rows,parent,child,snapshot}=fixture(count),path=join(root,count+'.sqlite3'),db=new DatabaseSync(path)
  try{
   const t=performance.now()
   const candidate=createCandidateEpisodicStore(db)
   if(count===3200)candidate.replace(snapshot)
   else{
    // The production candidate rejects larger logical envelopes. This raw
    // staging fixture intentionally measures SQL only, never a valid authority.
    assert.throws(()=>candidate.replace(snapshot),/总量超出上限/)
    const {episodes,...metadata}=snapshot,insert=db.prepare('INSERT INTO episodic_rows(id,position,body) VALUES (?,?,?)')
    atomic(db,()=>{db.prepare('INSERT INTO episodic_meta VALUES (1,?)').run(JSON.stringify(metadata));episodes.forEach((row,i)=>insert.run(row.id,i,JSON.stringify(row)))})
   }
   const importMs=performance.now()-t
   // Only the probe uses this derived table. In a production implementation,
   // verified connections and every authority write/restore must own it.
   db.exec('CREATE TABLE probe_locator (id TEXT PRIMARY KEY,parent_id TEXT NOT NULL)')
   const put=db.prepare('INSERT INTO probe_locator VALUES (?,?)'),del=db.prepare('DELETE FROM probe_locator WHERE parent_id=?'),update=db.prepare('UPDATE episodic_rows SET body=? WHERE id=?')
   const packedRow=db.prepare('SELECT id,body FROM episodic_rows WHERE id=?'),readAll=db.prepare('SELECT id,position,body FROM episodic_rows ORDER BY position'),lookup=db.prepare('SELECT r.id,r.body FROM probe_locator l JOIN episodic_rows r ON r.id=l.parent_id WHERE l.id=?')
   const indexGroup=(packed)=>{for(const row of expandVideoObservationGroups([packed]))put.run(row.id,packed.id)}
   const checkedRows=()=>{const packed=readAll.all().map((r,i)=>{const value=JSON.parse(r.body);assert.equal(r.position,i);assert.equal(r.id,value.id);assert.equal(r.body,JSON.stringify(value));return value});const expanded=packed.flatMap(row=>expandVideoObservationGroups([row]));assert.equal(new Set(expanded.map(e=>e.id)).size,expanded.length);return expanded}
   const build=performance.now();atomic(db,()=>{checkedRows();for(const packed of snapshot.episodes)indexGroup(packed)});const buildMs=performance.now()-build
   assert.equal(db.prepare('SELECT count(*) AS n FROM probe_locator').get().n,count)
   if(count===3200)assert.deepEqual(readVerifiedCandidateEpisodicSnapshot(path).expanded,expandVideoObservationGroups(snapshot.episodes))
   else assert.throws(()=>readVerifiedCandidateEpisodicSnapshot(path),{code:'LEGACY_SNAPSHOT_CAPACITY'})
   const expected=new Map(rows.map(r=>[r.id,r])),readId=id=>{const raw=lookup.get(id);if(!raw)return null;const packed=JSON.parse(raw.body);assert.equal(raw.id,packed.id);assert.equal(raw.body,JSON.stringify(packed));const row=expandVideoObservationGroups([packed]).find(r=>r.id===id);assert.ok(row,'locator cannot grant a false child identity');return row}
   const childExpected=expandVideoObservationGroups([snapshot.episodes[0]]).find(r=>r.id===child.id)
   assert.deepEqual(readId(child.id),childExpected);assert.deepEqual(readId(rows.at(-1).id),expected.get(rows.at(-1).id));assert.equal(readId('absent'),null)
   const full=measure(()=>assert.equal(checkedRows().length,count),5),indexed=measure(()=>assert.equal(readId(child.id).id,child.id))
   const saved=packedRow.get(parent.id).body,modified=JSON.parse(saved);delete modified.visualObservations
   // Update the packed row and index together, including the removal of a
   // child. A rolled-back attempt cannot publish a stale locator.
   const replaceGroup=()=>{update.run(JSON.stringify(modified),parent.id);del.run(parent.id);indexGroup(modified)}
   assert.throws(()=>atomic(db,()=>{replaceGroup();throw Error('probe rollback')}),/probe rollback/);assert.deepEqual(readId(child.id),childExpected)
   atomic(db,replaceGroup);assert.equal(readId(child.id),null)
   atomic(db,()=>{update.run(saved,parent.id);del.run(parent.id);indexGroup(JSON.parse(saved))});assert.deepEqual(readId(child.id),childExpected)
   // Another connection changes an unrelated row. data_version detects the
   // commit but cannot prove integrity; full canonical decoding rejects it.
   const v=version(db),external=new DatabaseSync(path),victim=packedRow.get(rows.at(-1).id)
   try{external.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(' '+victim.body,victim.id);assert.notEqual(version(db),v);assert.throws(checkedRows);external.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(victim.body,victim.id)}finally{external.close()}
   assert.equal(checkedRows().length,count)
   // A forged locator is not proof of a live observation.
   db.prepare('UPDATE probe_locator SET parent_id=? WHERE id=?').run(rows.at(-1).id,child.id);assert.throws(()=>readId(child.id),/false child identity/);db.prepare('UPDATE probe_locator SET parent_id=? WHERE id=?').run(parent.id,child.id)
   results.push({count,productionAuthorityAccepted:count===3200,portableBytes:Buffer.byteLength(JSON.stringify(snapshot,null,2)+'\n'),databaseBytes:statSync(path).size,importMs:+importMs.toFixed(2),indexBuildMs:+buildMs.toFixed(2),rawFullDecode:full,indexedChildLookup:indexed,loadedPackedRows:1,rollbackAndGroupRemoval:true,externalCommitDetected:true,noncanonicalRowRejectedByFullCheck:true,forgedLocatorRejected:true})
  }finally{db.close()}
 }
 console.log(JSON.stringify({node:process.version,platform:process.platform,fixture:'synthetic general and grouped watch experiences; no live Gateway, vectors, deep attachments, or 24h workload above current capacity',productionCapacityChanged:false,results},null,2))
}finally{rmSync(root,{recursive:true,force:true})}
