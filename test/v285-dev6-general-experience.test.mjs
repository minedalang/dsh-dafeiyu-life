import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createEmbeddingMemoryIndex,ownerExperienceIndexRows,rankOwnerExperienceRecall} from '../lib/embedding-memory-index.mjs'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {createLifeMemoryGateway,desiredStage,episodeHalfLife} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {GENERAL_EXPERIENCE_KINDS,prepareGeneralExperience,mainSessionSourceIdentity,mainSessionExperienceEventId} from '../lib/life-general-experience.mjs'
import {createBackup,createLifeMemoryBackup,restoreBackupFiles,restoreLifeMemoryBackup,inspectLifeMemoryBackup} from '../lib/data-backup.mjs'
const A='a'.repeat(16),B='b'.repeat(16),DAY=86400000,start=Date.parse('2026-11-01T00:00:00Z')
const temp=()=>mkdtempSync(join(tmpdir(),'dafeiyu-dev6-'))
const input=(memoryKind='learning',extra={})=>({memoryKind,eventId:'host-source-1',sourceText:'原始记录只供此轮提炼，不应进入持久文件',semanticSummary:'我尝试整理星空观测笔记并思考新的学习方法',importance:.8,...extra})
const file=(root,name)=>join(root,'life-memory',name)
const json=(root,name)=>JSON.parse(readFileSync(file(root,name),'utf8'))
const fixture=(root,{tag=A,at=start,fail=false}={})=>{
 let scope=tag,epoch=0,clock=at,blocked=fail;const candidates=[]
 const gateway=createLifeMemoryGateway({dataDir:root,getAccountTag:()=>scope,now:()=>clock,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}),logger:{warn(){}}})
 const coordinator=createLifeMemoryCoordinator({dataDir:root,getAccountTag:()=>scope,getAccountEpoch:()=>epoch,now:()=>clock,memoryGateway:{...gateway,recordEvents:(...args)=>{if(typeof blocked==='function'?blocked(args[0]):blocked)throw Error('simulated IO failure');return gateway.recordEvents(...args)}},lifeReflection:{addEvents:e=>{candidates.push(...e);return {added:e.length}}},logger:{warn(){}}})
 return {gateway,coordinator,candidates,scope:v=>{if(scope!==v)epoch++;scope=v},epoch:v=>epoch=v,clock:v=>clock=v,unblock:()=>blocked=false,close:()=>{coordinator.stop();gateway.close()}}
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
test('owner experience projection can select source categories without changing the default review pool',async()=>{
 const root=temp();const f=fixture(root)
 try{
  assert.equal((await f.coordinator.recordExperience(input())).ok,true)
  const all=f.gateway.ownerExperienceReviewCandidates({accountTag:A,limit:4})
  assert.equal(all.length,1)
  assert.equal(all[0].source,'owner-session')
  assert.equal(f.gateway.ownerExperienceReviewCandidates({accountTag:A,limit:4,sources:['owner-session']}).length,1)
  assert.deepEqual(f.gateway.ownerExperienceReviewCandidates({accountTag:A,limit:4,sources:['owner-dm']}),[])
  assert.deepEqual(f.gateway.ownerExperienceReviewCandidates({accountTag:A,limit:4,sources:['unknown']}),[])
  // Existing callers that omit `sources` retain their original behavior.
  assert.deepEqual(f.gateway.ownerExperienceReviewCandidates({accountTag:A,limit:4}),all)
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

// dev.8 preparation: exact per-experience persistence evidence, not the
// aggregate outbox result. No public or model-facing lookup is introduced.
test('generic write receipt distinguishes its own pending row from unrelated failure',async()=>{
 const root=temp(),failed=input('learning'),fresh=input('creation',{eventId:'host-source-2'})
 const rejected=prepareGeneralExperience({...failed,accountTag:A,at:start})
 const f=fixture(root,{fail:events=>events.some(e=>e.key===rejected.key)})
 try{
  const a=await f.coordinator.recordExperience(failed)
  assert.equal(a.ok,false);assert.deepEqual(a.experienceReceipt,{episode:null,queued:true})
  const b=await f.coordinator.recordExperience(fresh)
  assert.equal(b.ok,false,'aggregate queue still contains the earlier failure')
  const row=generic(f).find(e=>e.memoryKind==='creation')
  assert.ok(row);assert.deepEqual(b.experienceReceipt,{episode:{id:row.id,stage:'clear',sameSummary:true},queued:false})
  assert.equal(f.coordinator.status().pending,1)
  assert.ok(!JSON.stringify(b.experienceReceipt).includes(fresh.semanticSummary))
  f.unblock();assert.equal((await f.coordinator.flush()).ok,true)
  const c=await f.coordinator.recordExperience(failed)
  assert.equal(c.duplicate,true);assert.equal(c.experienceReceipt.episode.sameSummary,true);assert.equal(c.experienceReceipt.queued,false)
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('pending main-session settlement receipt discovery preserves the explicit local/no-platform scope',async()=>{
 const root=temp(),f=fixture(root,{tag:'',fail:true}),sessionId='local-main',messageId='local-user-1',summary=input().semanticSummary
 try{
  const sourceIdentity=mainSessionSourceIdentity('',sessionId,messageId);assert.match(sourceIdentity,/^[a-f0-9]{64}$/)
  const eventId=mainSessionExperienceEventId(sessionId,messageId,'learning',summary)
  const result=await f.coordinator.recordExperience({...input(),eventId,mainSessionSource:{sessionId,messageId}})
  assert.equal(result.experienceReceipt.queued,true)
  const discovered=await f.coordinator.discoverPendingMainSessionSettlementReceipts({accountTag:'',sourceIdentities:[sourceIdentity]})
  assert.equal(discovered.length,1);assert.equal(discovered[0].sourceIdentity,sourceIdentity);assert.match(discovered[0].fingerprint,/^[a-f0-9]{64}$/)
  f.unblock();assert.equal((await f.coordinator.flush()).ok,true)
  const committed=f.gateway.discoverMainSessionSettlementReceipts({accountTag:'',sourceIdentities:[sourceIdentity]})
  assert.deepEqual(committed,discovered)
  f.scope(A);assert.deepEqual(await f.coordinator.discoverPendingMainSessionSettlementReceipts({accountTag:'',sourceIdentities:[sourceIdentity]}),[])
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('duplicate receipt cannot claim different summary, restore faded text, or expose another account',async()=>{
 const root=temp(),f=fixture(root),proposal=input()
 try{
  const first=await f.coordinator.recordExperience(proposal),id=first.experienceReceipt.episode.id
  assert.deepEqual(first.experienceReceipt,{episode:{id,stage:'clear',sameSummary:true},queued:false})
  const different=await f.coordinator.recordExperience({...proposal,semanticSummary:'我自主阅读了另一份关于海洋生态的学习材料'})
  assert.equal(different.duplicate,true)
  assert.deepEqual(different.experienceReceipt,{episode:{id,stage:'clear',sameSummary:false},queued:false})
  assert.equal(generic(f).length,1)
  const original=prepareGeneralExperience({...proposal,at:start,accountTag:A})
  f.scope(B);assert.equal(f.gateway.inspectGeneralExperience(original),null)
  f.scope('');assert.equal(f.gateway.inspectGeneralExperience(original),null)
  f.scope(A)
  f.clock(start+1000*DAY)
  const expired=await f.coordinator.recordExperience(proposal)
  assert.equal(expired.duplicate,true)
  assert.deepEqual(expired.experienceReceipt,{episode:{id,stage:'forgotten',sameSummary:null},queued:false})
  assert.deepEqual(generic(f),[])
  // An evicted episode is not reconstructed from the archive or outbox.
  const snapshot=json(root,'episodic.json');snapshot.episodes=[];writeFileSync(file(root,'episodic.json'),JSON.stringify(snapshot))
  const evicted=await f.coordinator.recordExperience(proposal)
  assert.equal(evicted.duplicate,true);assert.deepEqual(evicted.experienceReceipt,{episode:null,queued:false})
  assert.deepEqual(generic(f),[])
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('a scope change after admission keeps captured account but does not return a stale receipt',async()=>{
 const root=temp(),f=fixture(root)
 try{
  const pending=f.coordinator.recordExperience(input());f.scope(B)
  const result=await pending;assert.equal(result.ok,true);assert.equal(result.experienceReceipt,null)
  assert.deepEqual(generic(f),[])
  f.scope(A);assert.equal(generic(f).length,1)
  assert.equal((await f.coordinator.recordExperience(input())).experienceReceipt.episode.sameSummary,true)
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})


test('account generation ABA does not deliver an earlier experience receipt after switching back',async()=>{
 const root=temp(),f=fixture(root)
 try{
  const pending=f.coordinator.recordExperience(input());f.scope(B);f.scope(A)
  const result=await pending
  assert.equal(result.ok,true);assert.equal(result.experienceReceipt,null)
  assert.equal(f.coordinator.status().pending,0);assert.equal(generic(f).length,1)
  const current=await f.coordinator.recordExperience(input())
  assert.equal(current.duplicate,true);assert.equal(current.experienceReceipt.episode.sameSummary,true)
  assert.equal(generic(f).length,1)
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('generation is rechecked after the persistence read; unavailable generation does not claim a receipt',async()=>{
 const root=temp(),f=fixture(root,{tag:''})
 try{
  const first=await f.coordinator.recordExperience(input());assert.equal(first.experienceReceipt.episode.sameSummary,true,'unbound generation zero remains supported')
  f.epoch(null)
  const unknown=await f.coordinator.recordExperience(input('creation'))
  assert.equal(unknown.ok,true);assert.equal(unknown.experienceReceipt,null)
  f.epoch(1);assert.equal(generic(f).length,2)
  // The real Gateway read can complete while a generation is being invalidated.
  const c=createLifeMemoryCoordinator({dataDir:root,getAccountTag:()=>'',getAccountEpoch:()=>epoch,memoryGateway:{...f.gateway,inspectGeneralExperience:e=>{const row=f.gateway.inspectGeneralExperience(e);epoch++;return row}},lifeReflection:{addEvents:()=>({ok:true})},now:()=>start,logger:{warn(){}}})
  let epoch=1
  try{
   const read=await c.recordExperience(input())
   assert.equal(read.duplicate,true);assert.equal(read.experienceReceipt,null)
  }finally{c.stop()}
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})


test('explicit main-session classified recall shares legacy budget and reads the real fading store without widening ordinary recall',async()=>{
 const root=temp(),f=fixture(root,{at:Date.now()});let memory,scope=A,epoch=0,selected='main',fail=false,change=false,reads=0
 const tools=new Map(),agent={id:'main',sessionId:'main',session:{snapshotEvents:()=>[{type:'user/message',data:{message:{content:'今天自由探索一下'}}}]},ctx:{on(){return ()=>{}},systemPrompt:{section(){return ()=>{}},context(){return ()=>{}}},tools:{register(spec){tools.set(spec.name,spec);return ()=>tools.delete(spec.name)}}}}
 try{
  assert.equal((await f.coordinator.recordExperience(input('learning',{semanticSummary:'我学习星空观测并整理笔记甲'}))).ok,true)
  assert.equal((await f.coordinator.recordExperience(input('creation',{semanticSummary:'我创作了一张星空观测图画乙并完成构图练习'}))).ok,true)
  const config=()=>({mainSessionId:selected,mainSessionMemoryEnabled:true,mainSessionMemoryDailyQuota:30,mainSessionMemoryMaxChars:800,mainSessionMemoryMaxItems:6})
  // The same adapter expression as the Host, over the actual gateway. All
  // selected tool execution and account/turn checks remain production code.
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  const expression=host.slice(host.indexOf('const recallOwnerGeneralExperiences=')+'const recallOwnerGeneralExperiences='.length,host.indexOf('  longTermMemory = createLongTermMemory',host.indexOf('const recallOwnerGeneralExperiences='))).trim()
  assert.match(host,/getSelfExperienceRecall:recallOwnerGeneralExperiences/)
  assert.match(host,/getOwnerExperienceRecall:recallOwnerGeneralExperiences/)
  const hostCfg={mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:false};let vectorQueries=0,queryHook=()=>{}
  const corpus=({scope:tag,ids})=>f.gateway.semanticCandidates({domain:'main-session',role:'owner',kinds:['experience'],expectedAccountTag:tag,ids,limit:3200})
  const index=createEmbeddingMemoryIndex({dataDir:root,modelId:'fixture',dimension:2,provider:{embedDocuments:async texts=>texts.map(t=>t.includes('笔记甲')?[1,0]:[0,1]),embedQuery:async()=>{vectorQueries++;queryHook();return [1,0]}}})
  await index.sync(ownerExperienceIndexRows(corpus({scope:A})))
  const adapter=new Function('lifeMemory','accountBinding','trustedLifeAccountTag','cfg','semanticRuntimeClosing','embeddingIndex','ownerExperienceCandidates','rankOwnerExperienceRecall','refreshCfg','return ('+expression+')')(f.gateway,{generation:()=>epoch,status:()=>({blocked:fail||!scope,reason:fail?'mismatch':scope?'ready':'unbound'})},()=>scope,hostCfg,false,index,corpus,rankOwnerExperienceRecall,()=>{})
  memory=createLongTermMemory({dataDir:root,dshHome:root,agents:{get:id=>id==='main'?agent:null,list:()=>[agent]},getConfig:config,defineTool:x=>x,captureRecallObservation:()=>({accountTag:scope,epoch}),getRetriever:()=>({retrieve:async()=>({context:'原有长期记忆',reason:'local',ids:[],episodeIds:[],episodes:[]}),localContext:()=>''}),getSelfExperienceRecall:args=>{reads++;const result=adapter(args);if(change)epoch++;return result},logger:{warn(){}}})
  memory.start();const recall=tools.get('dafeiyu_memory_recall'),remember=tools.get('dafeiyu_remember')
  const query='星空观测',call=kind=>recall.execute({query,...(kind?{memory_kind:kind}:{})})
  const typed=await call('learning');assert.equal(typed.ok,true);assert.match(typed.context,/笔记甲/);assert.doesNotMatch(typed.context,/图画乙/)
  assert.match((await call('creation')).context,/图画乙/)
  assert.doesNotMatch((await call()).context,/笔记甲|图画乙/);assert.equal(reads,2)
  assert.equal((await remember.execute({text:'我阅读了星空观测的旧书丙',memory_kind:'browsing'})).ok,true)
  const mixed=await call('all_self');assert.equal(mixed.ok,true);assert.match(mixed.context,/旧书丙/);assert.equal(mixed.context.split('\n').filter(x=>x.startsWith('- ')).length,2);assert.ok(mixed.context.length<=800)
  fail=true;assert.match((await call('all_self')).context,/旧书丙/);assert.equal((await call('learning')).reason,'memory-not-ready');fail=false
  const semanticCall=(kind,term='天体研究方法')=>recall.execute({query:term,memory_kind:kind})
  assert.equal((await semanticCall('learning')).context,'');assert.equal(vectorQueries,0)
  hostCfg.mainSessionMemoryEmbeddingEnabled=true
  const semantic=await semanticCall('learning');assert.equal(semantic.ok,true);assert.match(semantic.context,/笔记甲/);assert.doesNotMatch(semantic.context,/图画乙/);assert.equal(vectorQueries,1)
  assert.equal((await semanticCall('creation')).context,'')
  queryHook=()=>{epoch++};const late=await semanticCall('learning','夜空知识获取');assert.equal(late.ok,false);assert.equal(late.context,'');queryHook=()=>{}
  hostCfg.mainSessionMemoryEmbeddingEnabled=false
  change=true;assert.equal((await call('learning')).ok,false);change=false
  scope=B;epoch++;f.scope(B);assert.equal((await call('learning')).context,'')
  scope='';epoch++;f.scope('');assert.equal((await f.coordinator.recordExperience(input('learning',{semanticSummary:'我学习星空观测并整理无账号的笔记丁'}))).ok,true);assert.match((await call('learning')).context,/笔记丁/)
  selected='other';assert.equal((await call('learning')).ok,false)
 }finally{memory?.stop();f.close();rmSync(root,{recursive:true,force:true})}
})

test('production remember routes new experiences to the real fading store without daily quota or silent truncation',async()=>{
 const root=temp(),f=fixture(root,{at:Date.now()});let memory,turn=0
 const tools=new Map(),listeners=new Map(),agent={id:'main',sessionId:'main',session:{snapshotEvents:()=>[]},ctx:{on(name,fn){listeners.set(name,fn);return ()=>listeners.delete(name)},systemPrompt:{section(){return ()=>{}},context(){return ()=>{}}},tools:{register(spec){tools.set(spec.name,spec);return ()=>tools.delete(spec.name)}}}}
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),expression=host.slice(host.indexOf('writeSelfExperience:')+'writeSelfExperience:'.length,host.indexOf('    getSelfExperienceRecall:',host.indexOf('writeSelfExperience:'))).trim().replace(/,$/,'')
 const fences=[]
 const adapter=new Function('refreshCfg','accountBinding','trustedLifeAccountTag','lifeMemoryCoordinator','integrationAvailable','mainSessionRecoveryObserver','return ('+expression+')')(()=>{}, {status:()=>({blocked:false,reason:'ready'})},()=>A,f.coordinator,()=>true,{guardExplicitExperience:source=>{fences.push(source);return true}})
 const claim=(id,content='今天可以聊聊你的学习经历并自行记录')=>{const message={id,role:'user',source:{kind:'user'},content};listeners.get('agent/inbox/inserted')?.({message});listeners.get('agent/inbox/claimed')?.({message,turn:++turn})}
 try{
  memory=createLongTermMemory({dataDir:root,dshHome:root,agents:{get:id=>id==='main'?agent:null,list:()=>[agent]},getConfig:()=>({mainSessionId:'main',mainSessionMemoryEnabled:true,mainSessionMemoryDailyQuota:1}),defineTool:x=>x,captureRecallObservation:()=>({accountTag:A,epoch:0}),writeSelfExperience:adapter,logger:{warn(){}}});memory.start()
  const remember=tools.get('dafeiyu_remember'),proposal={memory_kind:'learning',text:'我尝试整理星空观测笔记并思考新的学习方法',tags:['独特木星术语'],importance:.8,emotion_imprint:.5},exec={agent}
  assert.equal((await remember.execute(proposal,exec)).ok,false)
  claim('message-one');const first=await remember.execute(proposal,exec);assert.equal(first.ok,true,JSON.stringify(first));assert.ok(first.id)
  const duplicate=await remember.execute(proposal,exec);assert.equal(duplicate.ok,true);assert.equal(duplicate.id,first.id)
  assert.equal(json(root,'episodic.json').episodes[0].sourceIdentity,mainSessionSourceIdentity(A,'main','message-one'));assert.equal(json(root,'episodic.json').episodes[0].emotionImprint,.5)
  const automaticSource={kind:'user',sessionId:'main',messageId:'message-one',time:Date.now(),revision:0,accountTag:A,epoch:0}
  const autoInput={source:automaticSource,sourceText:'今天可以聊聊你的学习经历并自行记录',proposal:{memory_kind:proposal.memory_kind,text:proposal.text,tags:proposal.tags,importance:proposal.importance},isCurrent:()=>true}
  const automatic=await memory.rememberCompletedExperience(autoInput);assert.deepEqual(fences,[{sessionId:'main',messageId:'message-one'},{sessionId:'main',messageId:'message-one'}]);assert.equal(automatic.admitted,true,JSON.stringify(automatic));assert.equal(automatic.id,first.id);assert.equal(automatic.duplicate,true);assert.equal(generic(f).length,1)
  assert.equal((await memory.rememberCompletedExperience({...autoInput,source:{...automaticSource,epoch:1}})).ok,false)
  assert.equal((await memory.rememberCompletedExperience({...autoInput,isCurrent:()=>false})).ok,false)
  assert.equal((await remember.execute({...proposal,text:'学习笔记'.repeat(70)},exec)).ok,false)
  assert.equal((await remember.execute({...proposal,tags:['密码:secret']},exec)).ok,false)
  for(let i=0;i<35;i++){const result=await remember.execute({memory_category:'event',text:'今天我认真整理了一份独立学习笔记，编号'+i+'，获得一些新认识'},exec);assert.equal(result.ok,true,JSON.stringify(result))}
  assert.equal(generic(f).length,36)
  assert.equal(f.gateway.inspectMainSessionSource({accountTag:A,sessionId:'main',messageId:'message-one'}).counts.clear,36)
  assert.deepEqual(json(root,'episodic.json').episodes.find(e=>e.id===first.id).tags,proposal.tags)
  claim('message-two');const second=await remember.execute(proposal,exec);assert.equal(second.ok,true);assert.notEqual(second.id,first.id)
  const before=generic(f).length
  assert.equal((await remember.execute({memory_category:'stable_profile',text:'主人明确表示自己喜欢安静的阅读环境',fact_key:'主人.偏好.阅读环境'},exec)).ok,true)
  assert.equal(generic(f).length,before,'stable fact does not enter fading store')
  // The exact live owner claim can use the same semantic correction evidence.
  // This does not permit a stable-fact update or a synthetic legacy source.
  claim('correction','你怎么又忘了，我现在更喜欢纯音乐了呀？')
  const correction={memory_kind:'experience',text:'主人这次纠正了我对音乐偏好的理解，表达了更喜欢纯音乐的想法。'}
  const proof='我现在更喜欢纯音乐了'
  assert.equal((await remember.execute(correction,exec)).ok,false)
  assert.equal((await remember.execute({...correction,new_fact_basis:'我现在更喜欢摇滚乐'},exec)).ok,false)
  assert.equal((await remember.execute({memory_category:'stable_profile',text:'主人更喜欢纯音乐',fact_key:'主人.偏好.音乐',new_fact_basis:proof},exec)).ok,false)
  const corrected=await remember.execute({...correction,new_fact_basis:proof},exec);assert.equal(corrected.ok,true,JSON.stringify(corrected))
  assert.equal((await remember.execute({memory_category:'event',text:'我和主人交流了纠正音乐偏好时的感受。',new_fact_basis:proof},exec)).ok,true)
  const source={kind:'user',sessionId:'main',messageId:'correction',time:Date.now(),revision:0,accountTag:A,epoch:0}
  const same=await memory.rememberCompletedExperience({source,sourceText:'你怎么又忘了，我现在更喜欢纯音乐了呀？',newFactBasis:proof,proposal:correction,isCurrent:()=>true});assert.equal(same.id,corrected.id);assert.equal(same.duplicate,true)
  claim('pure-query','你还记得我最喜欢什么音乐吗？')
  assert.equal((await remember.execute({...correction,new_fact_basis:proof},exec)).ok,false)
  assert.equal((await remember.execute({...correction,new_fact_basis:'我最喜欢什么音乐'},exec)).ok,false)
  f.clock(Date.now()+1000*DAY);f.gateway.decay();assert.deepEqual(generic(f),[])
  assert.equal((await remember.execute(proposal,exec)).ok,false,'old source must not resurrect faded episode')
  const oldAutomatic=await memory.rememberCompletedExperience(autoInput);assert.equal(oldAutomatic.ok,false);assert.deepEqual(generic(f),[],'automatic retry must not resurrect faded episode')
  assert.ok(json(root,'episodic.json').episodes.every(e=>e.tags===undefined))
 }finally{memory?.stop();f.close();rmSync(root,{recursive:true,force:true})}
})

test('optional tags are private, disappear at first fade, and cannot return through old backup',async()=>{
 const root=temp(),f=fixture(root),proposal=input('learning',{tags:['独特木星术语']})
 try{
  assert.equal((await f.coordinator.recordExperience({...proposal,semanticSummary:'学习笔记'.repeat(70)})).ok,false)
  assert.equal((await f.coordinator.recordExperience(proposal)).ok,true)
  const backup=createLifeMemoryBackup(root),row=json(root,'episodic.json').episodes[0]
  assert.deepEqual(row.tags,proposal.tags)
  assert.ok(!readFileSync(file(root,'archive/2026-11.jsonl'),'utf8').includes(proposal.tags[0]))
  for(const scope of publicScopes)assert.deepEqual(f.gateway.recall({query:proposal.tags[0],kinds:['experience'],...scope}),[])
  f.clock(start+Math.ceil(.6*30*(.6+.8*1.35)+1)*DAY);f.gateway.decay()
  assert.equal(json(root,'episodic.json').episodes[0].stage,'fuzzy');assert.equal(json(root,'episodic.json').episodes[0].tags,undefined)
  restoreLifeMemoryBackup(root,backup);assert.equal(json(root,'episodic.json').episodes[0].tags,undefined)
  assert.equal((await f.coordinator.recordExperience(proposal)).experienceReceipt.episode.stage,'fuzzy')
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('dev.9 guarded experience admission rechecks original scope at durable queue lock',async()=>{
 const root=temp(),f=fixture(root)
 try{
  let live=true
  const pending=f.coordinator.recordExperience(input(),()=>live);live=false
  const result=await pending;assert.equal(result.admitted,false);assert.equal(result.reason,'source-changed');assert.equal(result.experienceReceipt,null)
  assert.deepEqual(generic(f),[]);assert.equal(f.coordinator.status().pending,0)
  const accepted=await f.coordinator.recordExperience(input(),()=>true);assert.equal(accepted.admitted,true);assert.equal(generic(f).length,1)
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('exact source candidate projection is private, clear-only and compatible with the original key formula',async()=>{
 const root=temp(),f=fixture(root),ref={kind:'user',sessionId:'main',messageId:'m1',accountTag:A,seq:27,time:start}
 const text=input().semanticSummary,old='main-session:'+createHash('sha256').update(JSON.stringify(['main','m1','learning',text])).digest('hex')
 try{
  assert.equal(mainSessionExperienceEventId('main','m1','learning',text+'。'),old)
  await f.coordinator.recordExperience(input('learning',{eventId:old}))
  await f.coordinator.recordExperience(input('learning',{eventId:mainSessionExperienceEventId('main','m2','learning',text)}))
  const read=(sources=[ref],accountTag=A)=>f.gateway.sameSourceExperienceCandidates({sources,accountTag})
  assert.equal(read().length,1);assert.deepEqual(read()[0].sourceSeqs,['27']);assert.equal(read()[0].summary,text)
  assert.deepEqual(read([{...ref,messageId:'unrelated'}]),[]);assert.deepEqual(read([{...ref,kind:'assistant'}]),[])
  assert.deepEqual(read([{...ref,accountTag:B}]),[]);assert.deepEqual(read([ref],B),[])
  f.scope(B);assert.deepEqual(read(),[]);f.scope(A)
  f.clock(start+90*DAY);assert.deepEqual(read(),[])
  assert.doesNotMatch(JSON.stringify(read()),/m1|星空/)
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('owner continuity retrieval ranks topic-relevant summaries before recent fallback and keeps the same bounded source pool',async()=>{
 const root=temp(),f=fixture(root)
 try{
  assert.equal((await f.coordinator.recordExperience(input('experience',{eventId:'owner-star-topic',semanticSummary:'我和主人讨论过星空观测、星图辨识与天文摄影。'}))).ok,true)
  f.clock(start+60_000)
  assert.equal((await f.coordinator.recordExperience(input('experience',{eventId:'owner-kitchen-topic',semanticSummary:'我和主人讨论过厨房收纳、餐具整理与空间规划。'}))).ok,true)
  const relevant=f.gateway.ownerExperienceReviewCandidates({accountTag:A,query:'星空观测',limit:2,sources:['owner-session']})
  assert.equal(relevant.length,2)
  assert.match(relevant[0].summary,/星空观测/)
  assert.match(relevant[1].summary,/厨房收纳/)
  const fallback=f.gateway.ownerExperienceReviewCandidates({accountTag:A,query:'完全不相关的量子火星烹饪',limit:2,sources:['owner-session']})
  assert.equal(fallback.length,2)
  assert.match(fallback[0].summary,/厨房收纳/)
  assert.match(fallback[1].summary,/星空观测/)
  assert.ok(fallback.every(row=>row.source==='owner-session'))
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('owner history review exposes only current clear owner experiences, exact-ID revalidation never reads faded or other-account rows',async()=>{
 const root=temp(),f=fixture(root)
 try{
  await f.coordinator.recordExperience(input('experience'))
  const dm={kind:'private-social',key:'private:owner-dm:'+'1'.repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:A,sensitivity:'low',privacyReviewed:true,text:'我和主人交流过星空观测笔记与学习方法。',at:start}
  f.gateway.recordEvents([dm,{...dm,key:'private:friend-dm:'+'2'.repeat(20),source:'friend-dm',visibility:'friend-private',subjectUid:'123',text:'朋友的独立星空观测经历。'}])
  const prior=f.gateway.ownerExperienceReviewCandidates({accountTag:A,query:'星空观测'});assert.equal(prior.length,2);assert.deepEqual(new Set(prior.map(x=>x.source)),new Set(['owner-session','owner-dm']));assert.ok(prior.every(x=>!x.summary.includes('朋友')))
  assert.deepEqual(f.gateway.ownerExperienceReviewCandidates({accountTag:A,ids:[prior[0].id]}),[prior[0]])
  f.scope(B);assert.deepEqual(f.gateway.ownerExperienceReviewCandidates({accountTag:A,ids:[prior[0].id]}),[]);assert.deepEqual(f.gateway.ownerExperienceReviewCandidates({accountTag:B}),[])
  f.scope(A);f.clock(start+200*DAY);assert.deepEqual(f.gateway.ownerExperienceReviewCandidates({accountTag:A,ids:prior.map(x=>x.id)}),[])
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('dev.10 source identity is independent of summary and kind, not a new admission gate',async()=>{
 const root=temp(),f=fixture(root),source={sessionId:'host-session-private',messageId:'host-message-private'}
 const identity=mainSessionSourceIdentity(A,source.sessionId,source.messageId)
 const make=(kind,summary)=>input(kind,{eventId:mainSessionExperienceEventId(source.sessionId,source.messageId,kind,summary),mainSessionSource:source,semanticSummary:summary})
 const inspect=(ref=source,accountTag=A)=>f.gateway.inspectMainSessionSource({...ref,accountTag})
 try{
  assert.notEqual(identity,mainSessionSourceIdentity(B,source.sessionId,source.messageId))
  assert.notEqual(identity,mainSessionSourceIdentity(A,'other',source.messageId))
  assert.notEqual(identity,mainSessionSourceIdentity(A,source.sessionId,'other'))
  const first=make('learning','我整理了星空观测笔记并获得新的学习认识。'),second=make('creation','我同时创作了一份独立的星空观测插画草稿。')
  assert.equal((await f.coordinator.recordExperience({...first,mainSessionSource:{...source,messageId:'forged'}})).ok,false)
  assert.equal((await f.coordinator.recordExperience(first)).ok,true)
  assert.equal((await f.coordinator.recordExperience(second)).ok,true)
  assert.equal((await f.coordinator.recordExperience(first)).duplicate,true)
  const rows=json(root,'episodic.json').episodes
  assert.equal(rows.length,2);assert.ok(rows.every(e=>e.sourceIdentity===identity));assert.notEqual(rows[0].id,rows[1].id)
  assert.deepEqual(inspect(),{coverage:'matching-episodes',counts:{clear:2,fuzzy:0,trace:0,forgotten:0}})
  assert.equal(inspect({...source,messageId:'other'}).coverage,'unknown');assert.equal(inspect(source,B),null)
  assert.ok(!JSON.stringify(rows).includes(source.sessionId)&&!JSON.stringify(rows).includes(source.messageId))
  assert.ok(!JSON.stringify(generic(f)).includes(identity))
  assert.ok(!readFileSync(file(root,'archive/2026-11.jsonl'),'utf8').includes(identity))
  assert.ok(!JSON.stringify(createBackup({root,config:{}}).files).includes(identity))
  f.scope(B);assert.equal(inspect(),null);assert.equal(inspect(source,B).coverage,'unknown')
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('dev.10 source identity survives outbox compensation, restart and fading without a replay grant',async()=>{
 const root=temp(),source={sessionId:'main',messageId:'source-private'};let f=fixture(root,{fail:true})
 const proposal=input('learning',{mainSessionSource:source,eventId:mainSessionExperienceEventId(source.sessionId,source.messageId,'learning',input().semanticSummary)})
 const digest=mainSessionSourceIdentity(A,source.sessionId,source.messageId)
 try{
  assert.equal((await f.coordinator.recordExperience(proposal)).admitted,true)
  const pending=json(root,'event-outbox.json').pending[0].events[0];assert.equal(pending.sourceIdentity,digest);assert.ok(!JSON.stringify(pending).includes(source.messageId))
  f.close();f=fixture(root,{tag:B})
  assert.equal((await f.coordinator.flush()).ok,true);assert.equal(f.gateway.inspectMainSessionSource({...source,accountTag:A}),null)
  f.scope(A);assert.equal(f.gateway.inspectMainSessionSource({...source,accountTag:A}).counts.clear,1)
  const before=createLifeMemoryBackup(root),legacy=structuredClone(before),name='life-memory/episodic.json',snapshot=JSON.parse(legacy.files[name]);delete snapshot.episodes[0].sourceIdentity;legacy.files[name]=JSON.stringify(snapshot);legacy.hashes[name]=createHash('sha256').update(JSON.stringify(legacy.files[name])).digest('hex')
  restoreLifeMemoryBackup(root,legacy);assert.equal(json(root,'episodic.json').episodes[0].sourceIdentity,digest)
  f.clock(start+200*DAY);f.gateway.decay()
  const faded=json(root,'episodic.json').episodes[0];assert.equal(faded.stage,'forgotten');assert.equal(faded.sourceIdentity,digest);assert.equal(faded.text,'');assert.equal(faded.key,undefined)
  restoreLifeMemoryBackup(root,before);assert.equal(json(root,'episodic.json').episodes[0].stage,'forgotten')
  f.close();f=fixture(root,{at:start+200*DAY});assert.deepEqual(f.gateway.inspectMainSessionSource({...source,accountTag:A}),{coverage:'matching-episodes',counts:{clear:0,fuzzy:0,trace:0,forgotten:1}})
  assert.deepEqual(generic(f),[])
  const empty=json(root,'episodic.json');empty.episodes=[];writeFileSync(file(root,'episodic.json'),JSON.stringify(empty))
  assert.equal(f.gateway.inspectMainSessionSource({...source,accountTag:A}).coverage,'unknown')
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})


test('persisted source provenance is used for live exact owner candidates alongside legacy rows',async()=>{
 const root=temp(),f=fixture(root),source={sessionId:'owner-main',messageId:'owner-message'},ref={...source,kind:'user',accountTag:A,seq:27,time:start}
 const first='我整理了星空观测笔记并获得新的学习认识。',second='我同时创作了一份独立的星空观测插画草稿。'
 const add=(kind,summary,where,modern=true)=>f.coordinator.recordExperience(input(kind,{eventId:mainSessionExperienceEventId(where.sessionId,where.messageId,kind,summary),semanticSummary:summary,...(modern?{mainSessionSource:where}:{})}))
 try{
  assert.equal((await add('learning',first,source)).ok,true)
  assert.equal((await add('creation',second,source)).ok,true)
  assert.equal((await add('learning',first,{...source,messageId:'different'})).ok,true)
  assert.equal((await add('learning',first,{...source,sessionId:'legacy'},false)).ok,true)
  const read=(refs=[ref])=>f.gateway.sameSourceExperienceCandidates({accountTag:A,sources:refs})
  assert.deepEqual(new Set(read().map(x=>x.summary)),new Set([first,second]))
  assert.ok(read().every(x=>x.sourceSeqs.length===1&&x.sourceSeqs[0]==='27'))
  assert.doesNotMatch(JSON.stringify(read()),/owner-main|owner-message|sourceIdentity/)
  assert.equal(read([{...ref,sessionId:'legacy'}]).length,1)
  assert.deepEqual(read([{...ref,time:0}]),[])
  assert.deepEqual(read([{...ref,accountTag:B}]),[])
  f.scope(B);assert.deepEqual(read(),[]);f.scope(A)
  // A current row with provenance is not re-attributed to a different
  // source simply because a legacy summary-based key matches.
  const doc=json(root,'episodic.json'),row=doc.episodes.find(e=>e.memoryKind==='learning'&&e.sourceIdentity===mainSessionSourceIdentity(A,source.sessionId,source.messageId))
  row.sourceIdentity=mainSessionSourceIdentity(A,source.sessionId,'different')
  writeFileSync(file(root,'episodic.json'),JSON.stringify(doc))
  assert.deepEqual(read().map(x=>x.summary),[second])
  assert.equal(read([{...ref,messageId:'different'}]).length,1)
  f.clock(start+90*DAY);assert.deepEqual(read(),[])
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('approved independent imprint: new real admission, persistent half-life, old backup and full forgetting',async()=>{
 const root=temp(),other=temp();let f=fixture(root)
 try{
  const baseline=await f.coordinator.recordExperience(input('learning',{eventId:'baseline'}));assert.equal(baseline.ok,true)
  const strong=await f.coordinator.recordExperience(input('learning',{eventId:'imprint',emotionImprint:1}));assert.equal(strong.ok,true)
  const original=json(root,'episodic.json').episodes,plain=original.find(e=>e.id===baseline.experienceReceipt.episode.id),imprinted=original.find(e=>e.id===strong.experienceReceipt.episode.id)
  assert.equal(plain.emotionImprint,undefined);assert.equal(imprinted.emotionImprint,1);assert.equal(plain.importance,imprinted.importance)
  const h=episodeHalfLife(plain,30);assert.equal(episodeHalfLife(imprinted,30),h*1.6)
  for(const invalid of [-.1,1.01,NaN,'1',null])assert.equal((await f.coordinator.recordExperience(input('learning',{eventId:'invalid',emotionImprint:invalid}))).ok,false)
  // Repeating the exact event cannot alter the initial imprint or reinforce it.
  assert.equal((await f.coordinator.recordExperience(input('learning',{eventId:'imprint',emotionImprint:0}))).duplicate,true)
  assert.equal(json(root,'episodic.json').episodes.find(e=>e.id===imprinted.id).emotionImprint,1)
  const owner=createLifeMemoryBackup(root),ordinary=createBackup({root,config:{}})
  assert.equal(JSON.parse(ordinary.files['life-memory/episodic.json']).episodes.length,0)
  const legacy=structuredClone(owner),name='life-memory/episodic.json',snapshot=JSON.parse(legacy.files[name]);delete snapshot.episodes.find(e=>e.id===imprinted.id).emotionImprint;legacy.files[name]=JSON.stringify(snapshot);legacy.hashes[name]=createHash('sha256').update(JSON.stringify(legacy.files[name])).digest('hex')
  restoreLifeMemoryBackup(root,legacy);assert.equal(json(root,'episodic.json').episodes.find(e=>e.id===imprinted.id).emotionImprint,1)
  restoreLifeMemoryBackup(other,legacy);assert.equal(json(other,'episodic.json').episodes.find(e=>e.id===imprinted.id).emotionImprint,undefined)
  const clock=start+.6*h*1.2*DAY;f.close();f=fixture(root,{at:clock});f.gateway.decay();let rows=json(root,'episodic.json').episodes
  assert.equal(rows.find(e=>e.id===plain.id).stage,'fuzzy');assert.equal(rows.find(e=>e.id===imprinted.id).stage,'clear')
  f.clock(start+.6*h*1.7*DAY);f.gateway.decay();rows=json(root,'episodic.json').episodes;assert.equal(rows.find(e=>e.id===imprinted.id).stage,'fuzzy');assert.equal(rows.find(e=>e.id===imprinted.id).emotionImprint,1)
  f.clock(start+2.6*h*1.7*DAY);f.gateway.decay();rows=json(root,'episodic.json').episodes;assert.equal(rows.find(e=>e.id===imprinted.id).stage,'forgotten');assert.equal(rows.find(e=>e.id===imprinted.id).emotionImprint,undefined)
  restoreLifeMemoryBackup(root,owner);assert.equal(json(root,'episodic.json').episodes.find(e=>e.id===imprinted.id).emotionImprint,undefined)
 }finally{f.close();rmSync(root,{recursive:true,force:true});rmSync(other,{recursive:true,force:true})}
})


test('exact reviewed experience receipt remains observable after compensation without replay, and mismatched queued summaries are not confirmed',async()=>{
 const root=temp(),proposal=input(),event=prepareGeneralExperience({...proposal,accountTag:A,at:start});let f=fixture(root,{fail:true})
 try{
  const first=await f.coordinator.recordExperience(proposal);assert.equal(first.experienceReceipt.queued,true)
  const other={...proposal,semanticSummary:'我自主阅读另一份海洋学习材料'}
  const conflicting=await f.coordinator.recordExperience(other);assert.deepEqual(conflicting.experienceReceipt,{episode:null,queued:false})
  assert.deepEqual(await f.coordinator.inspectExperienceReceipt(event),{episode:null,queued:true})
  const before=readFileSync(f.coordinator.file,'utf8');assert.deepEqual(await f.coordinator.inspectExperienceReceipt({...event,text:other.semanticSummary}),{episode:null,queued:false});assert.equal(readFileSync(f.coordinator.file,'utf8'),before)
  f.close();f=fixture(root);assert.equal((await f.coordinator.flush()).ok,true)
  const receipt=await f.coordinator.inspectExperienceReceipt(event);assert.equal(receipt.episode.sameSummary,true);assert.equal(receipt.queued,false)
  assert.equal(generic(f).length,1);assert.equal(f.coordinator.status().completed,1)
  const pending=f.coordinator.inspectExperienceReceipt(event);f.scope(B);f.scope(A);assert.equal(await pending,null)
  f.scope(B);assert.equal(await f.coordinator.inspectExperienceReceipt(event),null);f.scope(A)
  f.clock(start+200*DAY);f.gateway.decay();const forgotten=await f.coordinator.inspectExperienceReceipt(event);assert.equal(forgotten.episode.stage,'forgotten');assert.equal(forgotten.episode.sameSummary,null);assert.equal(forgotten.queued,false);assert.equal(generic(f).length,0)
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})

test('shared continuity receipt remains exact across new rankings, denies stale scope and cleared memory',async()=>{
 const root=temp(),f=fixture(root)
 try{
  assert.equal((await f.coordinator.recordExperience(input('learning'))).ok,true)
  assert.equal(f.gateway.recordEvents([{kind:'private-social',key:'private:owner-dm:'+'1'.repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:A,sensitivity:'low',privacyReviewed:true,text:'我和主人讨论过星空观测、星图辨识与天文摄影。',at:start}]).added,1)
  let permission=true
  const sources=['owner-dm']
  const offer=f.gateway.offerOwnerExperienceContinuity({accountTag:A,query:'星空观测',sources,isCurrent:()=>permission})
  assert.equal(offer.rows.length,1);assert.equal(offer.rows[0].source,'owner-dm')
  assert.ok(!Object.hasOwn(offer.rows[0],'id'));assert.equal(offer.isCurrent(),true)
  sources.push('owner-session') // the original source filter remains captured
  f.clock(start+1000)
  assert.equal(f.gateway.recordEvents([{kind:'private-social',key:'private:owner-dm:'+'2'.repeat(20),source:'owner-dm',visibility:'owner-private',subjectUid:'owner',accountTag:A,sensitivity:'low',privacyReviewed:true,text:'我和主人讨论过厨房收纳、餐具整理与空间规划。',at:start+1000}]).added,1)
  assert.equal(offer.isCurrent(),true)
  permission=false;assert.equal(offer.isCurrent(),false)
  assert.equal(f.gateway.offerOwnerExperienceContinuity({accountTag:A,query:'星空',isCurrent:()=>false}),null)
  permission=true;f.scope(B);assert.equal(offer.isCurrent(),false)
  f.scope(A);f.clock(start+200*DAY);assert.equal(offer.isCurrent(),false)
 }finally{f.close();rmSync(root,{recursive:true,force:true})}
})
