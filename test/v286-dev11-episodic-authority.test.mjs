import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {prepareGeneralExperience,mainSessionExperienceEventId,mainSessionSettlementFingerprint} from '../lib/life-general-experience.mjs'
import {memoryNeuralProjection} from '../lib/memory-neural-projection.mjs'
import {createBackup,createLifeMemoryBackup,restoreLifeMemoryBackup,collectBackupFiles} from '../lib/data-backup.mjs'
import {createCandidateEpisodicStore,probeEpisodicMigration,openCandidateEpisodicStorage,replaceCandidateEpisodicSnapshot,readVerifiedCandidateEpisodicSnapshot} from '../lib/episodic-sqlite-migration.mjs'
import {EPISODIC_SQLITE_LOCATOR,EPISODIC_SQLITE_FILE,readAuthoritativeEpisodicSnapshot,createAuthoritativeEpisodicStorage} from '../lib/episodic-authority.mjs'
import {migrateDomainOffline} from '../lib/storage-layout.mjs'
let DatabaseSync;try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{}
const nativeOnly={skip:DatabaseSync?false:'当前宿主未提供 SQLite；JSON 兼容及备用预检另有真实测试'}
const now=1700000000000,tag='a'.repeat(16)
const empty=()=>({version:1,episodes:[],archiveKeys:[],updatedAt:0,migrated:false})
function fixture(t){
 const parent=mkdtempSync(join(tmpdir(),'episodic-authority-'));t.after(()=>rmSync(parent,{recursive:true,force:true}))
 const root=join(parent,'core'),file=join(root,'life-memory','episodic.json'),db=join(dirname(file),EPISODIC_SQLITE_FILE)
 mkdirSync(dirname(file),{recursive:true});writeFileSync(file,JSON.stringify(empty()))
 return {parent,root,file,db}
}
// The fixture creates an explicit locator after an independently verified
// import. There is deliberately no production migration publisher yet.
function select(file,db){
 const source=JSON.parse(readFileSync(file,'utf8')),handle=new DatabaseSync(db)
 try{createCandidateEpisodicStore(handle).replace(source)}finally{handle.close()}
 writeFileSync(file,JSON.stringify(EPISODIC_SQLITE_LOCATOR)+'\n');return source
}
const record=(id,summary)=>({memoryKind:'learning',eventId:id,semanticSummary:summary,importance:.5,at:now,accountTag:tag})
const open=(root,clock=()=>now)=>createLifeMemoryGateway({dataDir:root,getAccountTag:()=>tag,now:clock,logger:{warn(){}}})
test('real Gateway and portable backups select SQLite through the same locator, preserve privacy and read new records after reopen',nativeOnly,async t=>{
 const {root,file,db}=fixture(t);let gateway=open(root),coordinator
 const old=record('before','我曾经认真整理月亮观测笔记'),fresh=record('after','我刚刚学习了木星观测方法')
 try{
  gateway.recordEvents([prepareGeneralExperience(old)]);const oldId=gateway.inspectGeneralExperience(prepareGeneralExperience(old)).id
  gateway.close();gateway=null;select(file,db);const locator=readFileSync(file)
  gateway=open(root);assert.equal(gateway.inspectGeneralExperience(prepareGeneralExperience(old)).id,oldId)
  coordinator=createLifeMemoryCoordinator({dataDir:root,now:()=>now,getAccountTag:()=>tag,memoryGateway:gateway,lifeReflection:{addEvents:()=>assert.fail('private experience leaked')},logger:{warn(){}}})
  const result=await coordinator.recordExperience(fresh);assert.equal(result.ok,true)
  const id=result.experienceReceipt.episode.id
  const full=createLifeMemoryBackup(root),ordinary=createBackup({root,config:{},sqlite:{}})
  assert.equal(JSON.parse(full.files['life-memory/episodic.json']).episodes.length,2)
  assert.equal(JSON.parse(ordinary.files['life-memory/episodic.json']).episodes.length,0)
  assert.equal(Object.keys(full.files).some(k=>k.includes('.sqlite3')),false)
  assert.deepEqual(readFileSync(file),locator)
  coordinator.stop();coordinator=null;gateway.close();gateway=open(root)
  assert.equal(gateway.inspectGeneralExperience(prepareGeneralExperience(fresh)).id,id)
 }finally{coordinator?.stop();gateway?.close()}
})
test('legacy portable backup restore targets selected SQLite and never revives forgotten records or overwrites locator',nativeOnly,t=>{
 const {root,file,db}=fixture(t);let clock=now,gateway=open(root,()=>clock)
 const input=record('older','我认真记下以前观测月亮的经历')
 try{
  gateway.recordEvents([prepareGeneralExperience(input)]);const old=createLifeMemoryBackup(root),id=gateway.inspectGeneralExperience(prepareGeneralExperience(input)).id
  gateway.close();gateway=null;select(file,db);const locator=readFileSync(file)
  gateway=open(root,()=>clock);clock=now+1000*86400000;gateway.decay();gateway.close();gateway=null
  assert.equal(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.find(e=>e.id===id).stage,'forgotten')
  restoreLifeMemoryBackup(root,old)
  const restored=readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.find(e=>e.id===id)
  assert.equal(restored.stage,'forgotten');assert.equal(restored.text,'');assert.deepEqual(readFileSync(file),locator)
  gateway=open(root,()=>clock);assert.equal(gateway.semanticCandidates({kinds:['experience']}).length,0)
 }finally{gateway?.close()}
})
test('selected database missing or corrupt never initializes an empty store, exports a fake backup or reuses an old JSON copy',nativeOnly,t=>{
 const {root,file,db}=fixture(t),legacy=readFileSync(file);select(file,db);const locator=readFileSync(file)
 rmSync(db);assert.throws(()=>open(root),/缺失或不安全/);assert.throws(()=>collectBackupFiles(root));assert.equal(existsSync(db),false);assert.deepEqual(readFileSync(file),locator)
 writeFileSync(db,'invalid database');assert.throws(()=>open(root));assert.throws(()=>collectBackupFiles(root));assert.deepEqual(readFileSync(file),locator)
 writeFileSync(file,legacy);assert.throws(()=>open(root),/权威状态冲突/);assert.throws(()=>probeEpisodicMigration({dataDir:root}),{code:'SQLITE_AUTHORITY_ALREADY_PRESENT'});assert.throws(()=>collectBackupFiles(root),/权威状态冲突/);assert.deepEqual(readFileSync(file),legacy)
 rmSync(file);assert.throws(()=>open(root),/缺少权威定位/);assert.throws(()=>collectBackupFiles(root),/缺少权威定位/);assert.equal(existsSync(file),false)
})
test('actual split relocation copies the locator and database together and rejects fallback after target loss',nativeOnly,t=>{
 const {parent,root,file,db}=fixture(t),target=join(parent,'memory');select(file,db)
 migrateDomainOffline({root,domain:'memory',target,confirmedStopped:true})
 const live=join(target,'life-memory','episodic.json'),g=open(root)
 try{g.recordEvents([prepareGeneralExperience(record('split','我在迁移后的磁盘学习星空知识'))]);assert.equal(readAuthoritativeEpisodicSnapshot(live).snapshot.episodes.length,1);assert.equal(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.length,0)}finally{g.close()}
 rmSync(target,{recursive:true,force:true});assert.throws(()=>open(root));assert.equal(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.length,0)
})
test('SQLite writer interruption is recovered by real Gateway initialization before any new memory is written',nativeOnly,t=>{
 const {root,file,db}=fixture(t);const g=open(root);g.recordEvents([prepareGeneralExperience(record('committed','我之前完成了星图整理学习'))]);g.close();const original=select(file,db)
 const script=`import {DatabaseSync} from 'node:sqlite';import {createCandidateEpisodicStore} from ${JSON.stringify(new URL('../lib/episodic-sqlite-migration.mjs',import.meta.url).href)};const db=new DatabaseSync(process.argv[1]);db.exec('PRAGMA cache_size=1');const store=createCandidateEpisodicStore(db);const snapshot=store.read();snapshot.episodes=[];snapshot.archiveKeys=[];store.replace(snapshot,{beforeCommit(){process.exit(17)}});`
 const child=spawnSync(process.execPath,['--input-type=module','-e',script,db],{encoding:'utf8'});assert.equal(child.status,17,child.stderr)
 const reopened=open(root);try{assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,original)}finally{reopened.close()}
})
test('explicit locator cannot select a different path or bypass snapshot validation',nativeOnly,t=>{
 const {root,file,db}=fixture(t);select(file,db);writeFileSync(file,JSON.stringify({...EPISODIC_SQLITE_LOCATOR,database:'../other.sqlite3'}));assert.throws(()=>open(root),/定位记录不兼容/)
 writeFileSync(file,JSON.stringify(EPISODIC_SQLITE_LOCATOR));const handle=new DatabaseSync(db);handle.exec("INSERT INTO episodic_rows VALUES ('incorrect-id',0,'{}')");handle.close();assert.throws(()=>readAuthoritativeEpisodicSnapshot(file));assert.throws(()=>open(root))
})
test('ordinary JSON authority needs no SQLite runtime and retains original logical bytes',t=>{
 const {root,file}=fixture(t),original=readFileSync(file)
 assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).bytes,original)
 const storage=createAuthoritativeEpisodicStorage(file);storage.initialize(empty());assert.deepEqual(readFileSync(file),original)
 const flag=process.allowedNodeEnvironmentFlags.has('--no-experimental-sqlite')?['--no-experimental-sqlite']:[]
 const script=`import {createLifeMemoryGateway} from ${JSON.stringify(new URL('../lib/life-memory-gateway.mjs',import.meta.url).href)};const g=createLifeMemoryGateway({dataDir:process.argv[1]});g.close();`
 const child=spawnSync(process.execPath,[...flag,'--input-type=module','-e',script,root],{encoding:'utf8'});assert.equal(child.status,0,child.stderr);assert.deepEqual(readFileSync(file),original)
})

test('SQLite read fast path preserves exact portable text and rejects noncanonical row order, body and legacy envelope overflow',nativeOnly,t=>{
 const {file,db}=fixture(t),snapshot={...empty(),episodes:[{id:'one',text:'旧的内容\n含有引号 " 与 🌱',stage:'clear'},{id:'two',text:'另一条',stage:'clear'}],extension:{note:'根元数据'}}
 writeFileSync(file,JSON.stringify(snapshot));select(file,db)
 const storage=createAuthoritativeEpisodicStorage(file),logical=readAuthoritativeEpisodicSnapshot(file)
 const {episodes,...metadata}=snapshot;assert.deepEqual(storage.read(),snapshot);assert.equal(logical.text,JSON.stringify({...metadata,episodes},null,2)+'\n');assert.deepEqual(logical.bytes,Buffer.from(logical.text))
 const h=new DatabaseSync(db)
 try{
  h.prepare('UPDATE episodic_rows SET position=5 WHERE id=?').run('two');assert.throws(()=>storage.read(),{code:'SQLITE_ROUNDTRIP_MISMATCH'});assert.throws(()=>storage.readExpanded(),{code:'SQLITE_ROUNDTRIP_MISMATCH'});h.prepare('UPDATE episodic_rows SET position=1 WHERE id=?').run('two')
  h.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(' '+JSON.stringify(snapshot.episodes[1]),'two');assert.throws(()=>storage.read(),{code:'SQLITE_ROUNDTRIP_MISMATCH'});h.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(JSON.stringify(snapshot.episodes[1]),'two')
  const oversized={...snapshot,episodes:Array.from({length:3200},(_,i)=>({id:'size-'+i,stage:'clear',text:'x'.repeat(2555)}))}
  assert.ok(Buffer.byteLength(JSON.stringify(oversized))<8*1024*1024);assert.ok(Buffer.byteLength(JSON.stringify(oversized,null,2)+'\n')>8*1024*1024)
  createCandidateEpisodicStore(h).replace(oversized)
 }finally{h.close()}
 assert.throws(()=>storage.read(),/既有文件上限/);assert.throws(()=>storage.readExpanded(),/既有文件上限/);assert.throws(()=>readAuthoritativeEpisodicSnapshot(file),/既有文件上限/)
 const before=readFileSync(db)
 assert.throws(()=>readVerifiedCandidateEpisodicSnapshot(db,{writeWitness:true}),/既有文件上限/)
 assert.throws(()=>openCandidateEpisodicStorage(db),/既有文件上限/)
 assert.throws(()=>storage.replace(snapshot),/既有文件上限/)
 assert.throws(()=>replaceCandidateEpisodicSnapshot(db,snapshot),/既有文件上限/)
 assert.deepEqual(readFileSync(db),before,'an unreadable old authority cannot be silently replaced')
})


test('owner-session contextual summaries preserve portable backup, exact receipt, scope, projection and forgetting across JSON and SQLite',nativeOnly,t=>{
 const {root,file,db}=fixture(t);let clock=now,scope=tag,gateway
 const openScoped=()=>createLifeMemoryGateway({dataDir:root,getAccountTag:()=>scope,now:()=>clock,logger:{warn(){}}})
 const old=record('legacy-owner-summary','对方这次分享了自己的阅读经历。')
 const summary='主人分享了完成木船的经历，鱼鱼听到了他对作品的期待。'
 const mainSessionSource={sessionId:'session-fixture',messageId:'fixture-message'}
 const fresh={...record(mainSessionExperienceEventId(mainSessionSource.sessionId,mainSessionSource.messageId,'learning',summary),summary),mainSessionSource,tags:['手作','共同话题'],emotionImprint:.5}
 const rows=()=>gateway.semanticCandidates({domain:'main-session',role:'owner',kinds:['experience'],expectedAccountTag:scope,limit:3200})
 const name='life-memory/episodic.json'
 try{
  gateway=openScoped();gateway.recordEvents([prepareGeneralExperience(old)]);const oldId=gateway.inspectGeneralExperience(prepareGeneralExperience(old)).id
  const legacyBackup=createLifeMemoryBackup(root);assert.equal(JSON.parse(legacyBackup.files[name]).episodes[0].sourceIdentity,undefined)
  gateway.close();gateway=null;select(file,db);const locator=readFileSync(file)
  gateway=openScoped();const event=prepareGeneralExperience(fresh);assert.ok(event);gateway.recordEvents([event]);const id=gateway.inspectGeneralExperience(event).id
  const full=createLifeMemoryBackup(root),raw=JSON.parse(full.files[name]),saved=raw.episodes.find(e=>e.id===id)
  assert.equal(saved.sourceIdentity,event.sourceIdentity);assert.equal(mainSessionSettlementFingerprint(saved),mainSessionSettlementFingerprint(event));assert.deepEqual(saved.tags,fresh.tags);assert.equal(saved.emotionImprint,.5)
  assert.ok(raw.episodes.some(e=>e.id===oldId));assert.equal('experienceChannel' in saved,false)
  assert.equal(JSON.parse(createBackup({root,config:{}}).files[name]).episodes.length,0)
  const graph=memoryNeuralProjection({episodes:rows()});assert.equal(graph.nodes.length,2);assert.ok(graph.nodes.every(n=>n.experienceChannel==='owner-session'&&!('sourceIdentity' in n)))
  scope='b'.repeat(16);assert.deepEqual(rows(),[]);scope=tag
  gateway.close();gateway=null;restoreLifeMemoryBackup(root,full);assert.deepEqual(readFileSync(file),locator)
  gateway=openScoped();assert.equal(gateway.inspectGeneralExperience(event).id,id);assert.equal(mainSessionSettlementFingerprint(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.find(e=>e.id===id)),mainSessionSettlementFingerprint(event))
  clock=now+1000*86400000;gateway.decay();gateway.close();gateway=null
  restoreLifeMemoryBackup(root,full);const restored=readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.find(e=>e.id===id);assert.equal(restored.stage,'forgotten');assert.equal(restored.text,'');assert.equal(restored.emotionImprint,undefined);assert.deepEqual(readFileSync(file),locator)
  gateway=openScoped();assert.deepEqual(rows(),[])
 }finally{gateway?.close()}
})

test('selected SQLite replacement validates old rows inside the write transaction and rolls back altered post-write projection',nativeOnly,t=>{
 const {file,db}=fixture(t),snapshot={...empty(),episodes:[{id:'one',text:'原始内容'},{id:'two',text:'不相关内容'}],extension:{note:'根元数据'}}
 writeFileSync(file,JSON.stringify(snapshot));select(file,db)
 const storage=createAuthoritativeEpisodicStorage(file),next=structuredClone(snapshot)
 next.episodes[0].text='新内容';next.extension.note='新元数据'
 let handle=new DatabaseSync(db)
 try{handle.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(' '+JSON.stringify(snapshot.episodes[1]),'two')}finally{handle.close()}
 const corrupted=readFileSync(db);assert.throws(()=>storage.replace(next),{code:'SQLITE_ROUNDTRIP_MISMATCH'});assert.deepEqual(readFileSync(db),corrupted)
 handle=new DatabaseSync(db)
 try{
  handle.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(JSON.stringify(snapshot.episodes[1]),'two')
  handle.exec(`CREATE TRIGGER wrong_readback AFTER UPDATE ON episodic_rows WHEN NEW.id='one' BEGIN UPDATE episodic_rows SET body='{}' WHERE id='two'; END;`)
 }finally{handle.close()}
 assert.throws(()=>storage.replace(next),{code:'SQLITE_ROUNDTRIP_MISMATCH'});assert.deepEqual(storage.read(),snapshot)
 handle=new DatabaseSync(db);try{handle.exec('DROP TRIGGER wrong_readback')}finally{handle.close()}
 assert.deepEqual(storage.replace(next),{changed:1,removed:0,count:2});assert.deepEqual(storage.read(),next)
 assert.deepEqual(storage.replace(next),{changed:0,removed:0,count:2});assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,next)
})

test('Gateway status date histogram preserves local-day counts for the same live snapshot in JSON and SQLite',nativeOnly,t=>{
 const {root,file,db}=fixture(t),clock=new Date(2026,10,8,12).getTime(),day=new Date(2026,10,8).getTime(),prior=new Date(2026,10,7,23,59).getTime(),older=new Date(2026,10,2,12).getTime()
 let gateway=open(root,()=>clock)
 try{
  for(const [index,at] of [day,day+1000,prior,older].entries()){const event=prepareGeneralExperience({...record('day-'+index,'我认真整理了星空观测笔记并记录新的学习方法'+index),at});assert.ok(event);assert.equal(gateway.recordEvents([event]).added,1)}
  const before=gateway.status();assert.equal(before.todayAdded,2);assert.equal(before.todayForgotten,0);assert.deepEqual(before.health.retainedByDay.map(r=>r.count),[1,0,0,0,0,1,2])
  gateway.close();gateway=null;select(file,db);gateway=open(root,()=>clock)
  const after=gateway.status();assert.equal(after.todayAdded,before.todayAdded);assert.equal(after.todayForgotten,before.todayForgotten);assert.deepEqual(after.health,before.health)
 }finally{gateway?.close()}
})

test('Gateway recall settles an unrelated forgotten row and reuses the exact verified old projection for SQLite maintenance',nativeOnly,t=>{
 const {root,file,db}=fixture(t),clock=now+1000*86400000
 let gateway=open(root)
 const stale=prepareGeneralExperience(record('stale','我曾整理木船制作笔记，记录不同木材的特点。'))
 const fresh=prepareGeneralExperience({...record('fresh','我刚刚记录了木星观测方法与学习心得。'),at:clock})
 try{
  assert.equal(gateway.recordEvents([stale]).added,1);gateway.close();gateway=null
  // Keep an unrelated live row alongside the old row without triggering
  // earlier decay in the fixture. Both are admitted real Gateway episodes.
  const snapshot=JSON.parse(readFileSync(file,'utf8'))
  const otherRoot=join(root,'fixture-fresh');mkdirSync(otherRoot);const other=open(otherRoot,()=>clock)
  try{assert.equal(other.recordEvents([fresh]).added,1);const added=JSON.parse(readFileSync(other.file,'utf8'));snapshot.episodes.push(...added.episodes);snapshot.archiveKeys.push(...added.archiveKeys)}finally{other.close()}
  writeFileSync(file,JSON.stringify(snapshot));select(file,db)
  const rawBodies=new Map(snapshot.episodes.map(e=>[JSON.stringify(e),0])),parse=JSON.parse,removed=[]
  gateway=createLifeMemoryGateway({dataDir:root,getAccountTag:()=>tag,now:()=>clock,onEpisodesRemoved:(ids,info)=>removed.push([ids,info]),logger:{warn(){}}})
  let rows
  JSON.parse=function(value,...args){if(rawBodies.has(value))rawBodies.set(value,rawBodies.get(value)+1);return parse.call(this,value,...args)}
  try{rows=gateway.semanticCandidates({ids:[snapshot.episodes[1].id],expectedAccountTag:tag,kinds:['experience']})}finally{JSON.parse=parse}
  assert.equal(rows.length,1);assert.equal(rows[0].id,snapshot.episodes[1].id)
  assert.deepEqual([...rawBodies.values()],[1,1],'each raw old row is decoded only once, before maintenance')
  const saved=readAuthoritativeEpisodicSnapshot(file).snapshot
  assert.equal(saved.episodes[0].stage,'forgotten');assert.equal(saved.episodes[0].text,'')
  assert.deepEqual(saved.episodes[1],snapshot.episodes[1]);assert.deepEqual(removed,[[[snapshot.episodes[0].id],{reason:'forgotten'}]])
 }finally{gateway?.close()}
})

test('operation-local SQLite read witness cannot bypass changed-row validation or exact post-write rollback',nativeOnly,t=>{
 const {file,db}=fixture(t),snapshot={...empty(),episodes:[{id:'one',text:'原始正文'},{id:'two',text:'独立正文'}]}
 writeFileSync(file,JSON.stringify(snapshot));select(file,db)
 const storage=createAuthoritativeEpisodicStorage(file),next=structuredClone(snapshot);next.episodes[0].text='新正文'
 const sql=fn=>{const h=new DatabaseSync(db);try{return fn(h)}finally{h.close()}}
 const writeBody=body=>sql(h=>h.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(body,'two'))
 storage.withReadScope(()=>{
  const source=storage.readExpanded()
  writeBody(' '+JSON.stringify(snapshot.episodes[1]))
  const corrupt=readFileSync(db)
  assert.throws(()=>storage.replace(next,undefined,source),{code:'SQLITE_ROUNDTRIP_MISMATCH'})
  assert.deepEqual(readFileSync(db),corrupt)
 })
 writeBody(JSON.stringify(snapshot.episodes[1]))
 storage.withReadScope(()=>{
  const source=storage.readExpanded()
  sql(h=>h.exec(`CREATE TRIGGER wrong_scope_readback AFTER UPDATE ON episodic_rows WHEN NEW.id='one' BEGIN UPDATE episodic_rows SET body='{}' WHERE id='two'; END;`))
  assert.throws(()=>storage.replace(next,undefined,source),{code:'SQLITE_ROUNDTRIP_MISMATCH'})
  assert.deepEqual(storage.read(),snapshot)
 })
 sql(h=>h.exec('DROP TRIGGER wrong_scope_readback'))
 const changed={id:'two',text:'其他实例提交的新正文'}
 storage.withReadScope(()=>{
  const source=storage.readExpanded();writeBody(JSON.stringify(changed));next.episodes[1]=changed
  const parse=JSON.parse;let calls=0
  JSON.parse=function(value,...args){if(value===JSON.stringify(changed))calls++;return parse.call(this,value,...args)}
  try{assert.deepEqual(storage.replace(next,undefined,source),{changed:1,removed:0,count:2})}finally{JSON.parse=parse}
  assert.equal(calls,1,'changed valid row must be decoded again')
 })
 assert.deepEqual(storage.read(),next)
 let escaped
 assert.throws(()=>storage.withReadScope(()=>{escaped=storage.readExpanded();throw Error('abort scope')}),/abort scope/)
 const parse=JSON.parse;let calls=0
 JSON.parse=function(value,...args){if(value===JSON.stringify(changed))calls++;return parse.call(this,value,...args)}
 try{storage.withReadScope(()=>storage.replace(next,undefined,escaped))}finally{JSON.parse=parse}
 assert.equal(calls,1,'aborted operation cannot reuse its old witness')
})

test('SQLite maintenance keeps independent grouped video observations and revokes only the faded root detail',nativeOnly,t=>{
 const {root,file,db}=fixture(t),day=86400000,bvid='BV1234567890';let clock=now+5000,gateway
 const openVideo=()=>createLifeMemoryGateway({dataDir:root,getAccountTag:()=>tag,now:()=>clock,getConfig:()=>({mainSessionMemoryHalfLifeDays:15}),admitMemoryDetails:()=>true,logger:{warn(){}}})
 const event={kind:'watch',key:'video-explore:sqlite-root',bvid,title:'已观察片段',at:now,accountTag:tag,experience:{source:'bili-life',metadata:true,preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},visualSceneNotes:['画面里出现两个角色'],purpose:'自主探索'}}
 const fragment={fragmentId:'frame-root',type:'observed-scene',content:'实际采样出现两个角色，身份不确定。',certainty:'model-observation',sourceRef:'verified:observation:sqlite-root',timeAnchorMs:[1000,9000]}
 try{
  gateway=openVideo();assert.equal(gateway.recordEvents([event]).added,1)
  const rootId=gateway.videoEvidenceTrace({accountTag:tag,bvid})[0].memoryId
  assert.equal(gateway.attachMemoryDetails({memoryId:rootId,accountTag:tag,fragments:[fragment]}).ok,true)
  clock=now+10*day;assert.equal(gateway.recordEvents([{...event,key:'video-explore:sqlite-child',at:clock}]).visualAppended,1)
  const before=JSON.parse(readFileSync(file,'utf8'));assert.equal(before.episodes.length,1)
  const child=before.episodes[0].visualObservations[0]
  assert.equal(gateway.attachMemoryDetails({memoryId:child.id,accountTag:tag,fragments:[{...fragment,fragmentId:'frame-child',sourceRef:'verified:observation:sqlite-child'}]}).ok,true)
  gateway.close();gateway=null;select(file,db)
  gateway=openVideo();clock=now+14*day
  const recalled=gateway.recallVideoDetails({bvid,accountTag:tag})
  assert.equal(recalled.ok,true);assert.deepEqual(recalled.fragments.map(f=>f.memoryId),[child.id])
  const saved=readAuthoritativeEpisodicSnapshot(file).snapshot
  assert.equal(saved.episodes.length,2);assert.equal(saved.episodes.find(e=>e.id===rootId).stage,'fuzzy')
  const live=saved.episodes.find(e=>e.id===child.id);assert.equal(live.bvid,bvid);assert.equal(live.accountTag,tag);assert.equal(live.at,child.at)
  assert.equal(gateway.expandMemoryDetail({memoryId:rootId,accountTag:tag}).ok,false)
  assert.equal(gateway.expandMemoryDetail({memoryId:child.id,accountTag:tag}).ok,true)
 }finally{gateway?.close()}
})

test('selected SQLite replacement binds portable text to the actual snapshot and rejects compact-only capacity before mutation',nativeOnly,t=>{
 const {file,db}=fixture(t),snapshot={...empty(),episodes:[{id:'one',text:'原始内容'}]}
 writeFileSync(file,JSON.stringify(snapshot));select(file,db)
 const storage=createAuthoritativeEpisodicStorage(file),old=readFileSync(db),next={...snapshot,episodes:[{id:'one',text:'新内容🌙'}]}
 assert.throws(()=>storage.replace(next,JSON.stringify(snapshot)),/可移植快照不一致/)
 assert.deepEqual(readFileSync(db),old)
 const oversized={...snapshot,episodes:Array.from({length:3200},(_,i)=>({id:'size-'+i,stage:'clear',text:'x'.repeat(2555)}))}
 const compact=JSON.stringify(oversized)
 assert.ok(Buffer.byteLength(compact)<8*1024*1024)
 assert.ok(Buffer.byteLength(JSON.stringify(oversized,null,2)+'\n')>8*1024*1024)
 assert.throws(()=>storage.replace(oversized,compact),/既有文件上限/)
 assert.deepEqual(readFileSync(db),old)
 assert.throws(()=>replaceCandidateEpisodicSnapshot(db,oversized,{text:compact}),/既有文件上限/)
 assert.throws(()=>replaceCandidateEpisodicSnapshot(db,next,{text:JSON.stringify(snapshot)}),/可移植快照不一致/)
 assert.deepEqual(readFileSync(db),old)
 const candidate=openCandidateEpisodicStorage(db)
 try{
  assert.throws(()=>candidate.replace(oversized,compact),/既有文件上限/)
  assert.throws(()=>candidate.replace(next,JSON.stringify(snapshot)),/可移植快照不一致/)
  assert.deepEqual(candidate.read(),snapshot)
 }finally{candidate.close()}
 assert.deepEqual(readFileSync(db),old)
 assert.deepEqual(storage.read(),snapshot)
 assert.deepEqual(storage.replace(next,JSON.stringify(next)),{changed:1,removed:0,count:1})
 assert.deepEqual(storage.read(),next)
 assert.deepEqual(storage.replace(next),{changed:0,removed:0,count:1})
 const invalid={...next,episodes:[next.episodes[0],{...next.episodes[0]}]}
 const saved=readFileSync(db)
 assert.throws(()=>storage.replace(invalid),/身份重复/)
 assert.deepEqual(readFileSync(db),saved)
})

test('SQLite authority and portable restore preserve exact historical multi-feelings without reviving forgotten source',nativeOnly,t=>{
 const {root,file,db}=fixture(t);let clock=now,gateway
 const bvid='BV1234567890',actorUid='202',incomingRpid='901',eventKey=`social:${actorUid}:${bvid}:${incomingRpid}`
 const reply='我觉得“这些不同的想法”都值得了解',additionalFeelings=[{mood:'warm',intensity:1},{mood:'sad',intensity:2}]
 const reopen=()=>{gateway?.close();gateway=createLifeMemoryGateway({dataDir:root,getAccountTag:()=>tag,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}),now:()=>clock,logger:{warn(){}}});return gateway}
 try{
  select(file,db);reopen();const locator=readFileSync(file)
  assert.equal(gateway.recordEvents([{kind:'social',key:eventKey,bvid,actorUid,text:'我曾经认真考虑这个讨论',accountTag:tag,at:now-1000}]).added,1)
  assert.equal(gateway.recordSocialReply({actorUid,bvid,incomingRpid,text:reply,at:now-1000}).ok,true)
  assert.equal(gateway.recordEpisodeEmotion({accountTag:tag,eventKey,mood:'curious',intensity:2,at:now,additionalFeelings}).ok,true)
  const expected={mood:'curious',intensity:2,at:now,source:'comment-model',additionalFeelings}
  const current=()=>gateway.publicSocialEvidence(3,{includeEmotion:true})[0]?.historicalFeeling
  assert.deepEqual(current(),expected);reopen();assert.deepEqual(current(),expected);assert.equal(gateway.publicSocialEvidence()[0].ownText,reply)
  const backup=createLifeMemoryBackup(root),snapshot=JSON.parse(backup.files['life-memory/episodic.json'])
  assert.deepEqual(snapshot.episodes.find(e=>e.key===eventKey).emotionObservation.additionalFeelings,additionalFeelings)
  assert.equal(snapshot.episodes.find(e=>e.key===eventKey).ownPublicText,reply)
  gateway.close();gateway=null;restoreLifeMemoryBackup(root,backup);reopen();assert.deepEqual(current(),expected);assert.equal(gateway.publicSocialEvidence()[0].ownText,reply)
  clock=now+500*86400000;gateway.decay();gateway.close();gateway=null;restoreLifeMemoryBackup(root,backup);reopen()
  assert.equal(current(),undefined);assert.ok(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.every(e=>!e.emotionObservation&&!Object.hasOwn(e,'ownPublicText')));assert.deepEqual(readFileSync(file),locator)
 }finally{gateway?.close()}
})


test('verified SQLite staging adapter rejects unrelated corrupt rows after open, without replacing the source',nativeOnly,t=>{
 const {file,db}=fixture(t),snapshot={...empty(),episodes:[{id:'one',text:'原始内容'},{id:'two',text:'独立内容'}]}
 writeFileSync(file,JSON.stringify(snapshot));select(file,db)
 const candidate=openCandidateEpisodicStorage(db),h=new DatabaseSync(db)
 try{
  h.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(' '+JSON.stringify(snapshot.episodes[1]),'two')
  const before=readFileSync(db),next=structuredClone(snapshot);next.episodes[0].text='新内容'
  assert.throws(()=>candidate.read(),{code:'SQLITE_ROUNDTRIP_MISMATCH'})
  assert.throws(()=>candidate.initialize(),{code:'SQLITE_ROUNDTRIP_MISMATCH'})
  assert.throws(()=>candidate.replace(next),{code:'SQLITE_ROUNDTRIP_MISMATCH'})
  assert.deepEqual(readFileSync(db),before)
  h.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(JSON.stringify(snapshot.episodes[1]),'two')
  assert.deepEqual(candidate.replace(next),{changed:1,removed:0,count:2})
  assert.deepEqual(candidate.read(),next)
 }finally{h.close();candidate.close()}
})

test('streamed exact post-write verification detects extra, missing, reordered rows and changed metadata, then rolls back',nativeOnly,t=>{
 const {file,db}=fixture(t),snapshot={...empty(),episodes:[{id:'one',text:'原始内容'},{id:'two',text:'独立内容'}]}
 writeFileSync(file,JSON.stringify(snapshot));select(file,db)
 const storage=createAuthoritativeEpisodicStorage(file),next=structuredClone(snapshot);next.episodes[0].text='新内容'
 const sql=fn=>{const h=new DatabaseSync(db);try{return fn(h)}finally{h.close()}}
 const mutations=["INSERT INTO episodic_rows VALUES ('extra',2,'{}');","DELETE FROM episodic_rows WHERE id='two';","UPDATE episodic_rows SET position=9 WHERE id='two';","UPDATE episodic_meta SET body='{}' WHERE singleton=1;"]
 for(const mutation of mutations){
  sql(h=>h.exec(`CREATE TRIGGER corrupt_readback AFTER UPDATE ON episodic_rows WHEN NEW.id='one' BEGIN ${mutation} END;`))
  const before=readFileSync(db)
  assert.throws(()=>storage.replace(next),{code:'SQLITE_ROUNDTRIP_MISMATCH'})
  assert.deepEqual(readFileSync(db),before);assert.deepEqual(storage.read(),snapshot)
  sql(h=>h.exec('DROP TRIGGER corrupt_readback'))
 }
 assert.deepEqual(storage.replace(next),{changed:1,removed:0,count:2});assert.deepEqual(storage.read(),next)
})

test('verified SQLite reads and scoped writes stream raw rows, including complete fallback after witness mismatch',nativeOnly,t=>{
 const {file,db}=fixture(t),snapshot={...empty(),episodes:[{id:'one',text:'原始正文🌙'},{id:'two',text:'独立正文'},{id:'three',text:'另一个经历'}],extension:{note:'元数据'}}
 writeFileSync(file,JSON.stringify(snapshot));select(file,db)
 const storage=createAuthoritativeEpisodicStorage(file),sql=fn=>{const h=new DatabaseSync(db);try{return fn(h)}finally{h.close()}}
 const prototype=sql(h=>Object.getPrototypeOf(h.prepare('SELECT 1'))),all=prototype.all,iterate=prototype.iterate
 const raw=s=>/SELECT id,position,body FROM episodic_rows ORDER BY position/i.test(s.sourceSQL)
 let streams=0
 prototype.all=function(...args){if(raw(this))assert.fail('verified path must not materialize a raw SQL row array');return all.apply(this,args)}
 prototype.iterate=function(...args){if(raw(this))streams++;return iterate.apply(this,args)}
 try{
  assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,snapshot)
  const verified=readVerifiedCandidateEpisodicSnapshot(db)
  assert.deepEqual(verified.snapshot,snapshot);assert.equal(verified.portableText,JSON.stringify(verified.snapshot,null,2)+'\n');assert.equal(Object.hasOwn(verified,'projection'),false)
  const candidate=openCandidateEpisodicStorage(db)
  try{candidate.initialize();assert.deepEqual(candidate.read(),snapshot)}finally{candidate.close()}
  const next=structuredClone(snapshot);next.episodes[0].text='新正文'
  storage.withReadScope(()=>{const source=storage.readExpanded();assert.deepEqual(storage.replace(next,undefined,source),{changed:1,removed:0,count:3})})
  assert.deepEqual(storage.read(),next)
  // A shortened witness match cannot skip decoding or miss a missing row.
  storage.withReadScope(()=>{
   const source=storage.readExpanded();sql(h=>h.prepare('DELETE FROM episodic_rows WHERE id=?').run('three'))
   assert.deepEqual(storage.replace(next,undefined,source),{changed:1,removed:0,count:3})
  })
  // A valid metadata-only change is not mistaken for the witnessed metadata.
  storage.withReadScope(()=>{
   const source=storage.readExpanded();const {episodes,...meta}=next;meta.extension={note:'另一提交'}
   sql(h=>h.prepare('UPDATE episodic_meta SET body=? WHERE singleton=1').run(JSON.stringify(meta)))
   assert.deepEqual(storage.replace(next,undefined,source),{changed:0,removed:0,count:3})
  })
  // The mismatch is in the first row; a different, later corrupt row must
  // still be detected by the complete fallback and must not be overwritten.
  storage.withReadScope(()=>{
   const source=storage.readExpanded()
   sql(h=>{h.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(JSON.stringify({...next.episodes[0],text:'另一变化'}),'one');h.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(' '+JSON.stringify(next.episodes[2]),'three')})
   const before=readFileSync(db)
   assert.throws(()=>storage.replace(next,undefined,source),{code:'SQLITE_ROUNDTRIP_MISMATCH'});assert.deepEqual(readFileSync(db),before)
  })
  sql(h=>{for(const e of next.episodes)h.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(JSON.stringify(e),e.id)})
  assert.deepEqual(storage.read(),next);assert.ok(streams>=15)
 }finally{prototype.all=all;prototype.iterate=iterate}
})

test('busy SQLite writer fails promptly, existing outbox retains all pending work and resumes without restart',nativeOnly,async t=>{
 const {root,file,db}=fixture(t);select(file,db)
 const gateway=open(root),blocker=new DatabaseSync(db)
 let writes=0,detailRecoveries=0
 const coordinator=createLifeMemoryCoordinator({dataDir:root,getAccountTag:()=>tag,now:()=>now,logger:{warn(){}},lifeReflection:{addEvents:()=>assert.fail('private experience leaked')},memoryGateway:{
  recordEvents(...args){writes++;return gateway.recordEvents(...args)},
  inspectGeneralExperience:gateway.inspectGeneralExperience,
  recoverPendingVisualDetails(){detailRecoveries++;return gateway.recoverPendingVisualDetails()}
 }})
 const a=record('busy-a','我曾经认真整理月亮观测笔记'),b=record('busy-b','我刚刚学习了木星观测方法')
 try{
  blocker.exec('BEGIN EXCLUSIVE')
  const start=performance.now()
  assert.throws(()=>readAuthoritativeEpisodicSnapshot(file),e=>e.code==='ERR_SQLITE_ERROR'&&(e.errcode&255)===5)
  const first=await coordinator.recordExperience(a),second=await coordinator.recordExperience(b)
  assert.equal(first.admitted,true);assert.equal(first.ok,false);assert.equal(second.admitted,true);assert.equal(second.ok,false)
  assert.equal(coordinator.status().pending,2);assert.equal(writes,2,'one attempt per flush, not per pending item');assert.equal(detailRecoveries,0)
  assert.ok(performance.now()-start<2500,'busy authority must not synchronously wait for the lock holder')
  assert.equal(existsSync(file+'.lock'),false);assert.equal(existsSync(coordinator.file+'.lock'),false)
  blocker.exec('ROLLBACK')
  const settled=await coordinator.flush();assert.equal(settled.ok,true);assert.equal(settled.completed,2);assert.equal(writes,4)
  assert.equal(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.length,2)
  assert.equal((await coordinator.recordExperience(a)).duplicate,true)
  assert.equal(existsSync(file+'.lock'),false)
 }finally{try{blocker.exec('ROLLBACK')}catch{};blocker.close();coordinator.stop();gateway.close()}
})

test('SQLite commit contention and an automatic rollback preserve original failure and next write succeeds',nativeOnly,t=>{
 const {file,db}=fixture(t),snapshot={...empty(),episodes:[{id:'one',text:'original'}]}
 writeFileSync(file,JSON.stringify(snapshot));select(file,db)
 const storage=createAuthoritativeEpisodicStorage(file),next=structuredClone(snapshot);next.episodes[0].text='next'
 const reader=new DatabaseSync(db)
 try{
  reader.exec('BEGIN');reader.prepare('SELECT * FROM episodic_rows').all()
  assert.throws(()=>storage.replace(next),e=>e.code==='ERR_SQLITE_ERROR'&&(e.errcode&255)===5)
  reader.exec('ROLLBACK');assert.deepEqual(storage.read(),snapshot)
  reader.exec("CREATE TRIGGER abort_write BEFORE UPDATE ON episodic_rows BEGIN SELECT RAISE(ROLLBACK,'intentional rollback'); END;")
  assert.throws(()=>storage.replace(next),/intentional rollback/)
  assert.deepEqual(storage.read(),snapshot)
  reader.exec('DROP TRIGGER abort_write')
  assert.deepEqual(storage.replace(next),{changed:1,removed:0,count:1});assert.deepEqual(storage.read(),next)
 }finally{try{reader.exec('ROLLBACK')}catch{};reader.close()}
})

test('routine selected SQLite writes skip physical integrity scan; opening and explicit verification retain it',nativeOnly,t=>{
 const {file,db}=fixture(t),snapshot={...empty(),episodes:[{id:'one',text:'original'}]}
 writeFileSync(file,JSON.stringify(snapshot));select(file,db)
 const storage=createAuthoritativeEpisodicStorage(file),next=structuredClone(snapshot);next.episodes[0].text='next'
 const prepare=DatabaseSync.prototype.prepare;let checks=0
 DatabaseSync.prototype.prepare=function(sql,...args){if(/PRAGMA integrity_check/i.test(sql))checks++;return prepare.call(this,sql,...args)}
 try{
  storage.initialize(empty());assert.equal(checks,1)
  storage.replace(next);assert.deepEqual(storage.read(),next);assert.equal(checks,1)
  readVerifiedCandidateEpisodicSnapshot(db,{integrityCheck:true});assert.equal(checks,2)
 }finally{DatabaseSync.prototype.prepare=prepare}
})

// The health page reports the actual selected snapshot, not the small SQLite
// locator, and observes a fading replacement only after its successful commit.
for(const authority of ['json','sqlite'])test(`health uses exact logical byte occupancy before and after natural fading (${authority})`,authority==='sqlite'?nativeOnly:{},t=>{
 const {root,file,db}=fixture(t);let clock=now;let gateway=open(root,()=>clock)
 try{
  if(authority==='sqlite'){gateway.close();select(file,db);gateway=open(root,()=>clock)}
  const check=()=>{const state=gateway.status(),actual=readAuthoritativeEpisodicSnapshot(file)
   assert.deepEqual(state.storageHealth,{authority,logicalBytes:actual.bytes.length,byteLimit:8*1024*1024})
   assert.ok(Number.isFinite(state.maintenance.elapsedMs)&&state.maintenance.elapsedMs>=0)
   return state
  }
  assert.equal(check().total,0)
  gateway.recordEvents([prepareGeneralExperience(record('health','我曾认真整理了星空观测记录'))])
  const before=check();assert.equal(before.counts.clear,1)
  clock+=2000*86400000
  const after=check();assert.equal(after.counts.forgotten,1);assert.ok(after.maintenance.changed>0)
  assert.equal(check().maintenance.changed,0)
 }finally{gateway.close()}
})
test('SQLite health observations are bound to the actual scoped source and never survive a failed replacement or scope exit',nativeOnly,t=>{
 const {file,db}=fixture(t);const original=select(file,db),storage=createAuthoritativeEpisodicStorage(file)
 let escaped;storage.withReadScope(()=>{
  storage.requestHealthSnapshot();escaped=storage.readExpanded()
  assert.equal(storage.healthSnapshot(escaped).authority,'sqlite')
  assert.equal(storage.healthSnapshot({...escaped}),null)
  assert.throws(()=>storage.replace({...original,episodes:[{id:'duplicate'},{id:'duplicate'}]},undefined,escaped))
  assert.equal(storage.healthSnapshot(escaped),null)
 })
 assert.equal(storage.healthSnapshot(escaped),null)
 assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,original)
 const h=new DatabaseSync(db)
 try{h.exec("CREATE TRIGGER health_rollback BEFORE UPDATE ON episodic_meta BEGIN SELECT RAISE(ROLLBACK,'health write failed'); END") }finally{h.close()}
 storage.withReadScope(()=>{
  storage.requestHealthSnapshot();const source=storage.readExpanded()
  assert.ok(storage.healthSnapshot(source))
  assert.throws(()=>storage.replace({...original,updatedAt:1},undefined,source),/health write failed/)
  assert.equal(storage.healthSnapshot(source),null)
 })
 assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,original)
})
