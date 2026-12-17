/** Offline capacity checkpoint. Fresh process/temp data per tier; no real
 * users, model, platform, production configuration or production source edits. */
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,cpSync,readFileSync,writeFileSync,rmSync,statSync,readdirSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {EPISODIC_MAX_EPISODES,EPISODIC_MAX_FILE_BYTES} from '../lib/episodic-limits.mjs'
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..'),tiers=[3200,8000,16000,32000]
// Non-production tiers use disposable source copies. The dense 16000
// profile now exercises the approved production capacity and portable limit.
const denseProfile='dense-16000',denseByteLimitMiB=24
const substitutions=[
 ['episodic-limits.mjs',`EPISODIC_MAX_FILE_BYTES=${EPISODIC_MAX_FILE_BYTES/1048576}*1024*1024`,(n,profile)=>`EPISODIC_MAX_FILE_BYTES=${profile===denseProfile?denseByteLimitMiB:Math.ceil(n/3200)*8}*1024*1024`,1],
 ['episodic-limits.mjs',`EPISODIC_MAX_EPISODES=${EPISODIC_MAX_EPISODES}`,n=>`EPISODIC_MAX_EPISODES=${n}`,1]
]
function isolatedLib(root,count,profile){
 if(count===EPISODIC_MAX_EPISODES&&(!profile||EPISODIC_MAX_FILE_BYTES===denseByteLimitMiB*1048576))return join(repo,'lib')
 const lib=join(root,'lib');cpSync(join(repo,'lib'),lib,{recursive:true})
 for(const [name,old,replacement,expected] of substitutions){
  const path=join(lib,name),source=readFileSync(path,'utf8')
  assert.equal(source.split(old).length-1,expected,`stale capacity probe: ${name}: ${old}`)
  writeFileSync(path,source.replaceAll(old,replacement(count,profile)))
 }
 return lib
}
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const bytes=x=>Buffer.byteLength(JSON.stringify(x,null,2)+'\n')
const directoryBytes=path=>readdirSync(path,{withFileTypes:true}).reduce((n,e)=>n+(e.isDirectory()?directoryBytes(join(path,e.name)):statSync(join(path,e.name)).size),0)
const round=n=>+n.toFixed(2)
async function worker(count,profile){
 assert.ok(tiers.includes(count));assert.ok(!profile||profile===denseProfile&&count===16000);const root=mkdtempSync(join(tmpdir(),'dafeiyu-continuity-'))
 try{
  const lib=isolatedLib(root,count,profile),load=name=>import(pathToFileURL(join(lib,name)).href)
  const {DatabaseSync}=await import('node:sqlite')
  const {createLifeMemoryGateway,__test}=await load('life-memory-gateway.mjs')
  const {prepareGeneralExperience,mainSessionExperienceEventId,mainSessionSettlementFingerprint}=await load('life-general-experience.mjs')
  const {packVideoObservationGroups,expandVideoObservationGroups,groupNewVideoObservation}=await load('video-memory-observation-groups.mjs')
  const {createCandidateEpisodicStore}=await load('episodic-sqlite-migration.mjs')
  const {createAuthoritativeEpisodicStorage,readAuthoritativeEpisodicSnapshot,EPISODIC_SQLITE_FILE,EPISODIC_SQLITE_LOCATOR}=await load('episodic-authority.mjs')
  const {createLifeMemoryBackup,restoreLifeMemoryBackup,collectBackupFiles}=await load('data-backup.mjs')
  const {createEmbeddingMemoryIndex,__test:vectorLimits}=await load('embedding-memory-index.mjs')
  const denseText=profile===denseProfile?'我比较了不同望远镜的观测条件，整理了多次练习中的方法和实际感受。'.repeat(5):''
  const initial=Date.parse('2026-11-01T00:00:00Z'),day=86400000,tag='a'.repeat(16),other='b'.repeat(16),bvid='BV1234567890'
  let clock=initial,scope=tag,relation='friend'
  const experience=(i,at=initial,accountTag=tag)=>prepareGeneralExperience({memoryKind:'learning',eventId:'capacity-'+i,semanticSummary:`我在星图摄影学习中整理第${i}份观察笔记和实际心得。${denseText}`,importance:.55,at,accountTag})
  const watch=(id,at)=>({kind:'watch',key:'video-explore:'+id,bvid,title:'合成星图观察',at,accountTag:tag,experience:{source:'bili-life',metadata:true,preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},visualSceneNotes:['画面显示星空和人物，身份未知'],purpose:'自主探索'}})
  const ref={sessionId:'capacity-session',messageId:'capacity-message'},summary='我与主人整理了本次星图学习的具体心得。'
  const settlement=prepareGeneralExperience({memoryKind:'learning',eventId:mainSessionExperienceEventId(ref.sessionId,ref.messageId,'learning',summary),semanticSummary:summary,importance:.6,at:initial,accountTag:tag,mainSessionSource:ref})
  const settlementId=__test.asEpisode(settlement,initial).id,fingerprint=mainSessionSettlementFingerprint(settlement)
  const first=__test.asEpisode(watch('capacity-root',initial-2*day),initial),child=__test.asEpisode(watch('capacity-child',initial),initial)
  const rows=[first];assert.ok(groupNewVideoObservation(rows,child));rows.push(child,__test.asEpisode(settlement,initial))
  for(let i=3;i<count-1;i++){
   const at=initial-(i%100===0?18*day:i*100),accountTag=i%11===0?other:tag
   let event
   if(i%13===0)event={kind:'private-social',key:'private:friend-dm:'+i.toString(16).padStart(20,'0'),privacyReviewed:true,sensitivity:'low',visibility:'friend-private',subjectUid:i%2?'101':'102',text:`我与熟人私下讨论星图摄影的学习心得 ${i}`,at,accountTag}
   else if(i%17===0)event={kind:'action',key:`life-action:${accountTag}:capacity-${i}`,action:'video_like',verified:true,bvid,title:'合成摄影',at,accountTag}
   else if(i%19===0)event={kind:'social',key:`social:101:${bvid}:${i}`,actorUid:'101',bvid,text:`公开星图交流 ${i}`,at,accountTag}
   else if(i%23===0)event={kind:'comment',key:`capacity-comment:${i}`,bvid,text:`公开摄影讨论 ${i}`,at,accountTag}
   else event=experience(i,at,accountTag)
   const row=__test.asEpisode(event,initial);assert.ok(row,`fixture ${i}`);rows.push(row)
  }
  assert.equal(new Set(rows.map(e=>e.id)).size,rows.length)
  const seed={version:1,episodes:packVideoObservationGroups(rows),archiveKeys:rows.slice(-30000).map(e=>e.id),migrated:false,updatedAt:initial}
  const production=await import(pathToFileURL(join(repo,'lib','episodic-snapshot.mjs')).href),seedText=JSON.stringify(seed,null,2)+'\n'
  if(count>EPISODIC_MAX_EPISODES)assert.throws(()=>production.validateEpisodicWrite(seedText));else production.validateEpisodicWrite(seedText)
  const metrics={},outcomes={};let peak=process.memoryUsage().rss
  const measure=async(name,fn)=>{const start=performance.now();try{return await fn()}finally{(metrics[name]??=[]).push(performance.now()-start);peak=Math.max(peak,process.memoryUsage().rss)}}
  const logger={warn(){}};let expected
  for(const mode of ['full','indexed']){
   clock=initial;scope=tag;relation='friend'
   const dir=join(root,mode),mem=join(dir,'life-memory'),file=join(mem,'episodic.json'),dbPath=join(mem,EPISODIC_SQLITE_FILE)
   mkdirSync(mem,{recursive:true});const db=new DatabaseSync(dbPath)
   try{await measure(`${mode}.seed`,()=>createCandidateEpisodicStore(db).replace(seed))}finally{db.close()}
   writeFileSync(file,JSON.stringify(EPISODIC_SQLITE_LOCATOR))
   const notices=[],forgotten=[],open=()=>{
    const storage=createAuthoritativeEpisodicStorage(file)
    if(mode==='full')for(const name of ['readExact','readMaintained','appendIndexed','editIndexed','selectIndexed'])delete storage[name]
    return createLifeMemoryGateway({dataDir:dir,episodicStorage:storage,now:()=>clock,getAccountTag:()=>scope,getRelationship:()=>({stage:relation}),getConfig:()=>({mainSessionMemoryEnabled:true}),admitMemoryDetails:({episode,sourceProof})=>episode.id===child.id&&sourceProof===child,logger,onEpisodesRemoved:(ids,{reason})=>{if(reason==='live-window-evicted')notices.push(...ids);else if(reason==='forgotten')forgotten.push(...ids)}})
   }
   let gateway=open();const output=[]
   const snap=()=>readAuthoritativeEpisodicSnapshot(file).snapshot,live=()=>expandVideoObservationGroups(snap().episodes)
   const query={query:'星图摄影',limit:12,kinds:['watch','comment','social','private-social','action','experience'],expectedAccountTag:tag},settle={accountTag:tag,fingerprints:[fingerprint,'f'.repeat(64)]}
   const fragment={fragmentId:'capacity-frame',type:'observed-scene',content:'合成观察中显示星空，身份不确定。',certainty:'model-observation',sourceRef:'verified:observation:capacity-child',timeAnchorMs:[1000,9000]}
   const probe=async(name,fn)=>{const value=await measure(`${mode}.${name}`,fn);output.push(value);return value}
   try{
    assert.ok((await measure(`${mode}.coldSearch`,()=>gateway.semanticCandidates(query))).length>0)
    assert.equal((await measure(`${mode}.health`,()=>gateway.status())).total,count-1)
    assert.equal((await probe('attach',()=>gateway.attachMemoryDetails({memoryId:child.id,accountTag:tag,fragments:[fragment],sourceProof:child}))).ok,true)
    assert.equal(gateway.expandMemoryDetail({memoryId:child.id,accountTag:tag}).ok,true)
    await probe('firstSearchAfterAttach',()=>gateway.semanticCandidates(query))
    for(let i=0;i<5;i++)await probe('warmSearch',()=>gateway.semanticCandidates(query))
    assert.deepEqual(await probe('settlement',()=>gateway.confirmMainSessionSettlements(settle)),[fingerprint])
    assert.equal(gateway.inspectMainSessionSource({...ref,accountTag:tag}).counts.clear,1)
    scope=other;assert.deepEqual(gateway.confirmMainSessionSettlements(settle),[]);assert.equal(gateway.expandMemoryDetail({memoryId:child.id,accountTag:tag}).ok,false);scope=tag
    const receipt=gateway.semanticCandidates({ids:[settlementId],kinds:['experience'],withReceipt:true}),current=gateway.bindEpisodeRecall(receipt);assert.equal(receipt.length,1);assert.equal(current(),true)
    const additions=[experience('append-a'),experience('append-b')]
    assert.equal((await probe('capacityAdmission',()=>gateway.recordEvents(additions))).total,count)
    assert.equal(notices.length,1);assert.equal(live().some(e=>e.id===notices[0]),false)
    assert.equal(gateway.semanticCandidates({ids:[notices[0]],kinds:query.kinds}).length,0);assert.equal(gateway.recordEvents(additions).added,0)
    const active=snap(),archiveKeys=new Set(active.archiveKeys),missingArchiveKeys=expandVideoObservationGroups(active.episodes).filter(e=>!archiveKeys.has(e.id)).length
    const liveBytes=bytes(active)
    if(profile===denseProfile){assert.ok(liveBytes>16*1048576);assert.ok(liveBytes<=denseByteLimitMiB*1048576)}
    let backup=null,backupError=null,backupBytes=null
    try{backup=await measure(`${mode}.backup`,()=>createLifeMemoryBackup(dir));backupBytes=Object.values(backup.files).reduce((n,x)=>n+Buffer.byteLength(x),0)}catch(e){backupError=e.message;if(count!==32000||!backupError.includes('数据文件过大，未进行不完整备份：life-memory/episodic.json'))throw e}
    if(backup){const ordinary=collectBackupFiles(dir),pub=expandVideoObservationGroups(JSON.parse(ordinary['life-memory/episodic.json']).episodes);assert.ok(pub.every(e=>!['private-social','experience'].includes(e.kind)))}
    const corpus=()=>live().filter(e=>e.stage!=='forgotten'&&e.text).map(e=>({id:'episode:'+e.id,text:e.text}))
    let index,embedded=0
    if(mode==='indexed'){
     const vector=new Float32Array(1024);vector[0]=1
     const provider={embedDocuments:async texts=>{embedded+=texts.length;return texts.map(()=>vector)},embedQuery:async()=>vector}
     const opts={dataDir:dir,provider,now:()=>clock,logger};index=createEmbeddingMemoryIndex(opts)
     const all=corpus();assert.equal((await measure('vector.rebuild',()=>index.rebuild(all))).indexed,Math.min(vectorLimits.MAX_ENTRIES,all.length))
     const manifest=join(dir,'embedding-memory-index','manifest.json'),before=readFileSync(manifest,'utf8'),database=join(dirname(manifest),JSON.parse(before).database),beforeDB=createHash("sha256").update(readFileSync(database)).digest("hex")
     assert.equal((await measure('vector.noChange',()=>index.sync(all))).embedded,0);assert.equal(readFileSync(manifest,'utf8'),before);assert.equal(createHash("sha256").update(readFileSync(database)).digest("hex"),beforeDB)
     const changed=[{...all[0],text:all[0].text+' 新的合成文本'},...all.slice(1)]
     assert.equal((await measure('vector.changedOne',()=>index.sync(changed))).embedded,1)
     assert.equal(readFileSync(manifest,'utf8'),before);assert.notEqual(createHash("sha256").update(readFileSync(database)).digest("hex"),beforeDB)
     assert.equal((await index.search('星图',[all[0]],{readOnly:true})).items.length,0)
     index=createEmbeddingMemoryIndex(opts);assert.equal(await measure('vector.reopen',()=>index.initialize()),true)
     assert.equal((await index.search('星图',[changed[0]],{readOnly:true})).items[0].id,changed[0].id)
     outcomes.vector={requested:all.length,indexed:index.status().indexed,embedded,databaseBytes:statSync(database).size}
    }
    clock+=2000*day;relation='known'
    assert.deepEqual(await probe('forgetSettlement',()=>gateway.confirmMainSessionSettlements(settle)),[])
    assert.equal(current(),false);assert.equal(gateway.expandMemoryDetail({memoryId:child.id,accountTag:tag}).ok,false)
    assert.ok(live().every(e=>e.stage==='forgotten'));assert.equal(new Set(forgotten).size,count)
    if(index)assert.equal((await measure('vector.forgetSync',()=>index.sync(corpus()))).indexed,0)
    gateway.close();gateway=null
    if(backup){await measure(`${mode}.restore`,()=>restoreLifeMemoryBackup(dir,backup));assert.ok(live().every(e=>e.stage==='forgotten'));assert.equal(live().some(e=>e.id===notices[0]),false)}
    gateway=open();assert.deepEqual(gateway.confirmMainSessionSettlements(settle),[]);assert.equal(gateway.expandMemoryDetail({memoryId:child.id,accountTag:tag}).ok,false)
    const final=snap(),hash=digest({output,final});if(expected)assert.equal(hash,expected,'full/indexed outcome mismatch');else expected=hash
    outcomes[mode]={logicalCount:count,liveBytes,backupBytes,backupError,authorityBytes:bytes(final),diskBytes:directoryBytes(dir),evicted:notices.length,naturallyForgotten:new Set(forgotten).size,missingArchiveKeys,finalCounts:gateway.status().counts}
   }finally{gateway?.close()}
  }
  return {count,profile:profile||'mixed',productionLimits:lib===join(repo,'lib'),isolatedByteLimitMiB:profile===denseProfile?denseByteLimitMiB:count===EPISODIC_MAX_EPISODES?EPISODIC_MAX_FILE_BYTES/1048576:Math.ceil(count/3200)*8,seedBytes:Buffer.byteLength(seedText),outcomeSha256:expected,metrics:Object.fromEntries(Object.entries(metrics).map(([name,values])=>{const sorted=values.slice().sort((a,b)=>a-b);return [name,{n:values.length,medianMs:round(sorted[Math.floor(sorted.length/2)]),maxMs:round(sorted.at(-1))}]})),sampledPeakRssMiB:round(peak/1048576),processPeakRssMiB:round(process.resourceUsage().maxRSS/1024),outcomes}
 }finally{rmSync(root,{recursive:true,force:true})}
}
if(process.argv[2]==='--worker')console.log(JSON.stringify(await worker(Number(process.argv[3]),process.argv[4])))
else{
 const args=process.argv.slice(2),dense=args.length===1&&args[0]==='--dense-16000',requested=dense?[16000]:args.map(Number);assert.ok(requested.every(n=>tiers.includes(n)),'use only 3200, 8000, 16000, 32000 or --dense-16000')
 const results=[];let failed=false
 for(const count of requested.length?requested:tiers){
  const run=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--worker',String(count),...(dense?[denseProfile]:[])],{encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024})
  if(run.status!==0){failed=true;results.push({count,failed:true,status:run.status,signal:run.signal,error:run.error?.message,stderr:run.stderr});continue}
  results.push(JSON.parse(run.stdout))
 }
 console.log(JSON.stringify({node:process.version,platform:process.platform,fixture:'mixed synthetic rows, full versus indexed; fake local vectors; no real host',results},null,2));if(failed)process.exitCode=1
}
