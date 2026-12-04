/** Isolated synthetic storage benchmark, not a production capacity setting.
 * No user data, model, network, or live database. */
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {DatabaseSync} from 'node:sqlite'
import {createCandidateEpisodicStore} from '../lib/episodic-sqlite-migration.mjs'
import {createAuthoritativeEpisodicStorage,EPISODIC_SQLITE_LOCATOR,EPISODIC_SQLITE_FILE} from '../lib/episodic-authority.mjs'
import {createLifeMemoryGateway,__test} from '../lib/life-memory-gateway.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
const root=mkdtempSync(join(tmpdir(),'episodic-benchmark-')),clock=Date.parse('2026-11-01T00:00:00Z'),tag='a'.repeat(16)
const measure=fn=>{const t=performance.now(),value=fn();return {value,ms:+(performance.now()-t).toFixed(2)}}
const median=(fn,n=7)=>{fn();return Array.from({length:n},()=>measure(fn).ms).sort((a,b)=>a-b)[Math.floor(n/2)]}
const topics=['天文观测','摄影构图','历史阅读','编程练习','音乐创作','绘画练习','生活记录','电影鉴赏']
function rows(count){return Array.from({length:count},(_,i)=>{const topic=topics[i%topics.length],e=prepareGeneralExperience({memoryKind:'learning',eventId:'synthetic-'+i,semanticSummary:`我在${topic}中尝试整理第${i}份学习笔记，反思不同方法的区别，并记录下一步练习思路。`,importance:.55,at:clock-i*1000,accountTag:tag,tags:[topic,'学习笔记']});return __test.asEpisode(e,clock)})}
try{
 const results=[]
 for(const count of [3200,8000,16000,32000]){
  const dir=join(root,String(count)),memory=join(dir,'life-memory');mkdirSync(memory,{recursive:true});const file=join(memory,'episodic.json'),path=join(memory,EPISODIC_SQLITE_FILE),episodes=rows(count),snapshot={version:1,episodes,archiveKeys:episodes.slice(-30000).map(e=>e.id),migrated:false,updatedAt:clock},bytes=Buffer.byteLength(JSON.stringify(snapshot,null,2)+'\n')
  const db=new DatabaseSync(path);let result
  try{result=measure(()=>createCandidateEpisodicStore(db).replace(snapshot))}catch(e){results.push({count,bytes,accepted:false,reason:e.message});continue}finally{db.close()}
  writeFileSync(file,JSON.stringify(EPISODIC_SQLITE_LOCATOR)+'\n')
  const storage=createAuthoritativeEpisodicStorage(file),readMs=median(()=>{if(storage.read().episodes.length!==count)throw Error('snapshot count mismatch')}),next=structuredClone(snapshot)
  let toggle=false
  const replaceMs=median(()=>{toggle=!toggle;next.episodes[0].reinforceCount=toggle?1:2;const r=storage.replace(next);if(r.changed!==1||r.removed!==0)throw Error('nonincremental write')})
  const g=createLifeMemoryGateway({dataDir:dir,now:()=>clock,getAccountTag:()=>tag,logger:{warn(){}}});let statusMs
  try{statusMs=median(()=>g.status())}finally{g.close()}
  results.push({count,bytes,accepted:true,sqliteBytes:statSync(path).size,importMs:result.ms,readMedianMs:readMs,singleRowUpdateMedianMs:replaceMs,gatewayStatusMedianMs:statusMs})
 }
 console.log(JSON.stringify({node:process.version,platform:process.platform,fixture:'synthetic general experiences; no vector, deep details or 24h workload',results},null,2))
}finally{rmSync(root,{recursive:true,force:true})}
