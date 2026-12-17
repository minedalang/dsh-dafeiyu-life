/** Current-capacity synthetic mixed lifecycle regression against the original
 * complete Gateway path. Uses temporary data only, no users/models/platform. */
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {createCandidateEpisodicStore,EPISODIC_SQLITE_LOCATOR,EPISODIC_SQLITE_FILE} from '../lib/episodic-sqlite-migration.mjs'
import {createAuthoritativeEpisodicStorage,readAuthoritativeEpisodicSnapshot} from '../lib/episodic-authority.mjs'
import {createLifeMemoryGateway,__test} from '../lib/life-memory-gateway.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
const root=mkdtempSync(join(tmpdir(),'episodic-lifecycle-')),initial=Date.parse('2026-12-01T00:00:00Z'),day=86400000,tag='a'.repeat(16),count=3180
const experience=(id,at)=>prepareGeneralExperience({memoryKind:'learning',eventId:'lifecycle-'+id,semanticSummary:'我在天文观察中整理摄影笔记和实践心得。'+id,importance:.5,at,accountTag:tag})
const watch=(key,at)=>({kind:'watch',key:'video-explore:'+key,bvid:'BV1234567890',title:'合成摄影学习',at,accountTag:tag,experience:{source:'bili-life',metadata:true,preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},visualSceneNotes:['画面中两个角色交流'],purpose:'自主探索'}})
const source=Array.from({length:count-4},(_,i)=>__test.asEpisode(experience(i,i===0?initial-20*day:initial-i*1000),initial))
const social=__test.asEpisode({kind:'social',key:'social:101:BV1234567890:1234',actorUid:'101',bvid:'BV1234567890',text:'公开观测交流的记录',at:initial,accountTag:tag},initial)
social.relationHalfLifeDays=24;source.push(social)
const rootWatch=__test.asEpisode(watch('closure-root',initial-20*day),initial),childWatch=__test.asEpisode(watch('closure-child',initial-day),initial),legacyWatch=__test.asEpisode(watch('closure-legacy',initial),initial)
import {groupNewVideoObservation,packVideoObservationGroups} from '../lib/video-memory-observation-groups.mjs'
source.push(rootWatch);assert.ok(groupNewVideoObservation(source,childWatch));source.push(childWatch,legacyWatch)

const seed={version:1,episodes:packVideoObservationGroups(source),archiveKeys:source.map(e=>e.id),migrated:false,updatedAt:initial}
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const h=new DatabaseSync(':memory:'),proto=Object.getPrototypeOf(h.prepare('SELECT 1'));h.close()
const scan='SELECT id,position,body FROM episodic_rows ORDER BY position',point='SELECT id,position,body FROM episodic_rows WHERE id=?'
function measured(fn){
 const iterate=proto.iterate,get=proto.get,run=proto.run,all=proto.all
 let fullScans=0,scannedRows=0,pointReads=0,rowWrites=0
 proto.iterate=function(...args){const rows=iterate.apply(this,args);if(this.sourceSQL!==scan)return rows;fullScans++;return(function*(){for(const row of rows){scannedRows++;yield row}})()}
 proto.all=function(...args){const rows=all.apply(this,args);if(this.sourceSQL===scan){fullScans++;scannedRows+=rows.length}return rows}
 proto.get=function(...args){if(this.sourceSQL===point)pointReads++;return get.apply(this,args)}
 proto.run=function(...args){if(/^(?:INSERT INTO|UPDATE|DELETE FROM) episodic_rows\b/.test(this.sourceSQL))rowWrites++;return run.apply(this,args)}
 const at=performance.now()
 try{const value=fn();return {ms:performance.now()-at,fullScans,scannedRows,pointReads,rowWrites,value}}
 finally{proto.iterate=iterate;proto.get=get;proto.run=run;proto.all=all}
}
const stats=values=>Object.fromEntries(['ms','fullScans','scannedRows','pointReads','rowWrites'].map(key=>{const sorted=values.map(x=>x[key]).sort((a,b)=>a-b);return [key,+sorted[Math.floor(sorted.length/2)].toFixed(2)]}))
try{
 const results={full:{},previous:{},indexed:{}};let expected
 for(const mode of ['full','previous','indexed'])for(let sample=0;sample<5;sample++){
  const dir=join(root,mode+'-'+sample),mem=join(dir,'life-memory');mkdirSync(mem,{recursive:true})
  const path=join(mem,EPISODIC_SQLITE_FILE),db=new DatabaseSync(path),file=join(mem,'episodic.json')
  try{createCandidateEpisodicStore(db).replace(seed)}finally{db.close()}
  writeFileSync(file,JSON.stringify(EPISODIC_SQLITE_LOCATOR))
  const storage=createAuthoritativeEpisodicStorage(file)
  if(mode!=='indexed')delete storage.selectIndexed
  if(mode==='full'){delete storage.readExact;delete storage.readMaintained;delete storage.appendIndexed;delete storage.editIndexed}
  let clock=initial,stage='friend'
  const gateway=createLifeMemoryGateway({dataDir:dir,episodicStorage:storage,now:()=>clock,getAccountTag:()=>tag,getRelationship:()=>({stage}),getConfig:()=>({mainSessionMemoryEnabled:true}),logger:{warn(){}}})
  const exact=()=>gateway.semanticCandidates({ids:[source[1].id],kinds:['experience'],expectedAccountTag:tag})
  const search=()=>gateway.semanticCandidates({query:'摄影笔记',limit:12,kinds:['experience'],expectedAccountTag:tag})
  const metrics={},output=[]
  const run=(name,fn)=>{const m=measured(fn);metrics[name]=m;output.push(m.value);delete m.value;(results[mode][name]??=[]).push(m)}
  try{
   assert.equal(exact().length,1)
   run('stableRelationExact',exact)
   run('groupAdmission',()=>gateway.recordEvents([watch('closure-added',clock)]))
   run('socialFeeling',()=>gateway.recordEpisodeEmotion({accountTag:tag,eventKey:social.key,mood:'curious',intensity:2,at:clock,emotionImprint:.3}))
   run('exactReinforcement',()=>gateway.reinforceConfirmedPublicEpisodes({accountTag:tag,ids:[legacyWatch.id,childWatch.id]}))
   run('firstAppend',()=>gateway.recordEvents([experience('append-one',clock)]))
   run('warmAppend',()=>gateway.recordEvents([experience('append-two',clock)]))
   run('afterAppendExact',exact)
   run('firstSearch',search)
   run('warmSearch',search)
   run('appendAfterSearch',()=>gateway.recordEvents([experience('append-after-search',clock)]))
   run('searchAfterAppend',search)
   run('ordinaryRecall',()=>gateway.recall({query:'摄影笔记',maxItems:8,kinds:['experience']}))
   run('exactBvRecall',()=>gateway.recall({query:'BV1234567890',maxItems:8,kinds:['watch']}))
   clock+=5*day;run('groupPromotionAndDue',exact)
   stage='known';run('relationshipChangedExact',exact)
   if(mode==='indexed')for(const name of ['stableRelationExact','firstAppend','warmAppend','afterAppendExact','groupPromotionAndDue','relationshipChangedExact','groupAdmission','socialFeeling','exactReinforcement','warmSearch','searchAfterAppend','ordinaryRecall','exactBvRecall'])assert.equal(metrics[name].fullScans,0,name)
   const snapshot=readAuthoritativeEpisodicSnapshot(file).snapshot
   assert.equal(snapshot.episodes.find(e=>e.id===source[0].id).stage,'fuzzy')
   assert.equal(snapshot.episodes.reduce((n,e)=>n+1+(e.visualObservations?.length||0),0),count+4)
   assert.ok(snapshot.episodes.find(e=>e.id===legacyWatch.id)?.visualObservations?.some(e=>e.id===childWatch.id))
   const hash=sha({snapshot,output});if(expected)assert.equal(hash,expected);else expected=hash
  }finally{gateway.close();rmSync(dir,{recursive:true,force:true})}
 }
 console.log(JSON.stringify({node:process.version,platform:process.platform,count,samples:5,outcomeSha256:expected,full:Object.fromEntries(Object.entries(results.full).map(([k,v])=>[k,stats(v)])),previous:Object.fromEntries(Object.entries(results.previous).map(([k,v])=>[k,stats(v)])),indexed:Object.fromEntries(Object.entries(results.indexed).map(([k,v])=>[k,stats(v)]))},null,2))
}finally{rmSync(root,{recursive:true,force:true})}
