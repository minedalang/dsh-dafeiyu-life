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
import {readAuthoritativeEpisodicSnapshot,EPISODIC_SQLITE_LOCATOR,EPISODIC_SQLITE_FILE} from '../lib/episodic-authority.mjs'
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
  const times=[];let digest
  for(let round=0;round<8;round++){
   const dir=join(root,`${fading}-${round}`),memory=join(dir,'life-memory'),file=join(memory,'episodic.json');mkdirSync(memory,{recursive:true});copyFileSync(template,join(memory,EPISODIC_SQLITE_FILE));writeFileSync(file,JSON.stringify(EPISODIC_SQLITE_LOCATOR))
   const g=createLifeMemoryGateway({dataDir:dir,now:()=>clock,getAccountTag:()=>tag,logger:{warn(){}}})
   try{
    const start=performance.now(),rows=g.semanticCandidates({ids:[episodes.at(-1).id],kinds:['experience'],expectedAccountTag:tag}),ms=performance.now()-start
    assert.equal(rows.length,1);assert.equal(rows[0].id,episodes.at(-1).id)
    const saved=readAuthoritativeEpisodicSnapshot(file).snapshot
    assert.equal(saved.episodes.filter(e=>e.stage==='forgotten'&&e.text==='').length,fading)
    assert.deepEqual(saved.episodes.slice(fading),episodes.slice(fading))
    const result=sha({rows,saved});if(digest)assert.equal(result,digest);else digest=result
    if(round)times.push(ms)
   }finally{g.close();rmSync(dir,{recursive:true,force:true})}
  }
  times.sort((a,b)=>a-b);results.push({fading,medianMs:+times[3].toFixed(2),outcomeSha256:digest})
 }
 console.log(JSON.stringify({node:process.version,platform:process.platform,count,results},null,2))
}finally{rmSync(root,{recursive:true,force:true})}
