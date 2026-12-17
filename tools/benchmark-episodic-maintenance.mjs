/** End-to-end synthetic exact-ID recall with unrelated fading rows.
 * Uses only temporary databases, no live files, models or external services. */
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,copyFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createCandidateEpisodicStore} from '../lib/episodic-sqlite-migration.mjs'
import {readAuthoritativeEpisodicSnapshot,createAuthoritativeEpisodicStorage,EPISODIC_SQLITE_LOCATOR,EPISODIC_SQLITE_FILE} from '../lib/episodic-authority.mjs'
import {createLifeMemoryGateway,__test} from '../lib/life-memory-gateway.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
const root=mkdtempSync(join(tmpdir(),'episodic-maintenance-benchmark-')),clock=Date.parse('2026-12-01T00:00:00Z'),tag='a'.repeat(16),count=3200
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
try{
 const results=[]
 for(const fading of [0,1,800]){
  const episodes=Array.from({length:count},(_,i)=>__test.asEpisode(prepareGeneralExperience({memoryKind:'learning',eventId:'synthetic-maintenance-'+i,semanticSummary:`我在天文观测中整理第${i}份学习笔记，比较摄影方法并记录练习心得。`,importance:.55,at:clock-(i<fading?1000*86400000:i*1000),accountTag:tag}),clock))
  const snapshot={version:1,episodes,archiveKeys:episodes.map(e=>e.id),migrated:false,updatedAt:clock},template=join(root,`seed-${fading}.sqlite3`),db=new DatabaseSync(template)
  try{createCandidateEpisodicStore(db).replace(snapshot)}finally{db.close()}
  const fullTimes=[],firstTimes=[],warmTimes=[];let outcome
  // Same real Gateway and SQLite authority, with the optional exact-read
  // adapter omitted for the original full-maintenance oracle. Each sample
  // starts from identical independent data; no user database is touched.
  for(const mode of ['full','indexed'])for(let round=0;round<8;round++){
   const dir=join(root,`${fading}-${mode}-${round}`),memory=join(dir,'life-memory'),file=join(memory,'episodic.json');mkdirSync(memory,{recursive:true});copyFileSync(template,join(memory,EPISODIC_SQLITE_FILE));writeFileSync(file,JSON.stringify(EPISODIC_SQLITE_LOCATOR))
   const storage=createAuthoritativeEpisodicStorage(file);if(mode==='full')delete storage.readExact
   const g=createLifeMemoryGateway({dataDir:dir,episodicStorage:storage,now:()=>clock,getAccountTag:()=>tag,logger:{warn(){}}})
   try{
    const query={ids:[episodes.at(-1).id],kinds:['experience'],expectedAccountTag:tag},start=performance.now(),rows=g.semanticCandidates(query),ms=performance.now()-start
    assert.equal(rows.length,1);assert.equal(rows[0].id,episodes.at(-1).id)
    const saved=readAuthoritativeEpisodicSnapshot(file).snapshot
    assert.equal(saved.episodes.filter(e=>e.stage==='forgotten'&&e.text==='').length,fading)
    assert.deepEqual(saved.episodes.slice(fading),episodes.slice(fading))
    const result=sha({rows,saved});if(outcome)assert.equal(result,outcome);else outcome=result
    if(round)(mode==='full'?fullTimes:firstTimes).push(ms)
    if(mode==='indexed'){
     // A fading first read commits through the original full path. Establish
     // the stable proof on the next call, then measure one exact point read.
     assert.deepEqual(g.semanticCandidates(query),rows)
     const h=new DatabaseSync(join(memory,EPISODIC_SQLITE_FILE)),proto=Object.getPrototypeOf(h.prepare('SELECT 1'));h.close()
     const iterate=proto.iterate,get=proto.get;let scans=0,points=0
     proto.iterate=function(...args){if(this.sourceSQL==='SELECT id,position,body FROM episodic_rows ORDER BY position')scans++;return iterate.apply(this,args)}
     proto.get=function(...args){if(this.sourceSQL==='SELECT id,position,body FROM episodic_rows WHERE id=?')points++;return get.apply(this,args)}
     let elapsed
     try{const t=performance.now();assert.deepEqual(g.semanticCandidates(query),rows);elapsed=performance.now()-t}finally{proto.iterate=iterate;proto.get=get}
     assert.equal(scans,0);assert.equal(points,1)
     assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,saved)
     if(round)warmTimes.push(elapsed)
    }
   }finally{g.close();rmSync(dir,{recursive:true,force:true})}
  }
  const stats=times=>{times.sort((a,b)=>a-b);return {medianMs:+times[3].toFixed(2),maxMs:+times.at(-1).toFixed(2)}}
  results.push({fading,fullOracle:stats(fullTimes),indexedFirst:stats(firstTimes),indexedStable:stats(warmTimes),stablePackedRows:1,stableFullScans:0,outcomeSha256:outcome})
 }
 console.log(JSON.stringify({node:process.version,platform:process.platform,count,results},null,2))
}finally{rmSync(root,{recursive:true,force:true})}
