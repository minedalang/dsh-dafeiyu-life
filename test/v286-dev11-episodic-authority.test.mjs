import {EPISODIC_MAX_FILE_BYTES} from '../lib/episodic-limits.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryDetailStore} from '../lib/life-memory-details.mjs'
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
  const oversized={...snapshot,episodes:Array.from({length:EPISODIC_MAX_FILE_BYTES/1048576*400},(_,i)=>({id:'size-'+i,stage:'clear',text:'x'.repeat(2555)}))}
  assert.ok(Buffer.byteLength(JSON.stringify(oversized))<EPISODIC_MAX_FILE_BYTES);assert.ok(Buffer.byteLength(JSON.stringify(oversized,null,2)+'\n')>EPISODIC_MAX_FILE_BYTES)
  createCandidateEpisodicStore(h).replace(oversized)
 }finally{h.close()}
 assert.throws(()=>storage.read(),/既有文件上限/);assert.throws(()=>storage.readExpanded(),/既有文件上限/);assert.throws(()=>readAuthoritativeEpisodicSnapshot(file),/既有文件上限/)
 const before=readFileSync(db)
 assert.throws(()=>readVerifiedCandidateEpisodicSnapshot(db,{writeWitness:true}),/既有文件上限/)
 assert.throws(()=>readVerifiedCandidateEpisodicSnapshot(db,{writeWitness:true,includePortableText:false}),/既有文件上限/)
 assert.throws(()=>openCandidateEpisodicStorage(db),/既有文件上限/)
 assert.throws(()=>storage.replace(snapshot),/既有文件上限/)
 assert.throws(()=>replaceCandidateEpisodicSnapshot(db,snapshot),/既有文件上限/)
 assert.deepEqual(readFileSync(db),before,'an unreadable old authority cannot be silently replaced')
})


test('size-only SQLite verification matches exact portable JSON for empty, nested and grouped Unicode rows without serializing the full snapshot',nativeOnly,t=>{
 const {root,file,db}=fixture(t),g=open(root)
 try{g.recordEvents([exactWatch('bytes-root',now-1000),exactWatch('bytes-child',now)])}finally{g.close()}
 const original=JSON.parse(readFileSync(file,'utf8'))
 assert.ok(original.episodes.some(e=>e.visualObservations?.length))
 original.extension={nested:[{},[],{text:'星空🌌\n\r\t"\\',unicode:'\ud800'}],number:1e-8}
 writeFileSync(file,JSON.stringify(original));select(file,db)
 const storage=createAuthoritativeEpisodicStorage(file)
 try{
  for(const snapshot of [original,{...original,episodes:[]}]){
   storage.replace(snapshot)
   const portable=readVerifiedCandidateEpisodicSnapshot(db)
   const expected=Buffer.byteLength(portable.portableText,'utf8')
   const stringify=JSON.stringify
   JSON.stringify=function(value,...args){
    if(Array.isArray(value?.episodes)&&value.episodes.length)assert.fail('size-only route serialized the entire snapshot')
    return stringify.call(this,value,...args)
   }
   try{
    const measured=readVerifiedCandidateEpisodicSnapshot(db,{includePortableText:false,writeWitness:true})
    assert.deepEqual(measured.snapshot,portable.snapshot);assert.deepEqual(measured.expanded,portable.expanded)
    assert.equal(measured.rowSignature,portable.rowSignature);assert.equal(measured.logicalBytes,expected);assert.equal(Object.hasOwn(measured,'portableText'),false)
    storage.withReadScope(()=>{storage.requestHealthSnapshot();const source=storage.readExpanded();assert.equal(storage.healthSnapshot(source).logicalBytes,expected)})
   }finally{JSON.stringify=stringify}
  }
 }finally{storage.close()}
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
 const oversized={...snapshot,episodes:Array.from({length:EPISODIC_MAX_FILE_BYTES/1048576*400},(_,i)=>({id:'size-'+i,stage:'clear',text:'x'.repeat(2555)}))}
 const compact=JSON.stringify(oversized)
 assert.ok(Buffer.byteLength(compact)<EPISODIC_MAX_FILE_BYTES)
 assert.ok(Buffer.byteLength(JSON.stringify(oversized,null,2)+'\n')>EPISODIC_MAX_FILE_BYTES)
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
   assert.deepEqual(state.storageHealth,{authority,logicalBytes:actual.bytes.length,byteLimit:EPISODIC_MAX_FILE_BYTES})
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

// Measure the production statement paths, not just JSON.parse counts (which
// can also include unrelated configuration and authorization reads).
function countExactSql(t,db){
 const h=new DatabaseSync(db),prototype=Object.getPrototypeOf(h.prepare('SELECT 1'));h.close()
 const iterate=prototype.iterate,get=prototype.get,counts={full:0,point:0}
 prototype.iterate=function(...args){if(this.sourceSQL==='SELECT id,position,body FROM episodic_rows ORDER BY position')counts.full++;return iterate.apply(this,args)}
 prototype.get=function(...args){if(this.sourceSQL==='SELECT id,position,body FROM episodic_rows WHERE id=?')counts.point++;return get.apply(this,args)}
 t.after(()=>{prototype.iterate=iterate;prototype.get=get})
 return counts
}
const exactWatch=(key,at=now)=>({kind:'watch',key:'video-explore:'+key,bvid:'BV1234567890',title:'合成精确观察',at,accountTag:tag,experience:{source:'bili-life',metadata:true,preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},visualSceneNotes:['画面中两个角色交流'],purpose:'自主探索'}})
const exactQuery=(ids,extra={})=>({ids,kinds:['experience','watch'],expectedAccountTag:tag,withReceipt:true,...extra})

test('production exact revalidation reads only requested packed parents, preserving logical order, group identities and private scope',nativeOnly,t=>{
 const {root,file,db}=fixture(t);let g=open(root);try{
 const entry=prepareGeneralExperience(record('exact-private','我认真完成了星图整理，并记录了观察心得。'))
 g.recordEvents([exactWatch('exact-root'),exactWatch('exact-child',now-1),entry])
 const snapshot=readAuthoritativeEpisodicSnapshot(file).snapshot,rootRow=snapshot.episodes.find(e=>e.visualObservations),child=rootRow.visualObservations[0],privateId=g.inspectGeneralExperience(entry).id
 const ids=[privateId,child.id,rootRow.id],expected=g.semanticCandidates(exactQuery(ids))
 assert.equal(expected.length,3);g.close();select(file,db);g=open(root)
 const stats=countExactSql(t,db)
 assert.deepEqual(g.semanticCandidates(exactQuery(ids)),expected);assert.equal(stats.full,1)
 // Root and child share one actual packed row, irrespective of request order.
 const selected=g.semanticCandidates(exactQuery(ids));assert.deepEqual(selected,expected)
 assert.deepEqual(stats,{full:1,point:2})
 assert.equal(g.bindEpisodeRecall(selected)(),true);assert.deepEqual(stats,{full:1,point:4})
 assert.equal(g.inspectGeneralExperience(entry).id,privateId);assert.deepEqual(stats,{full:1,point:5})
 assert.deepEqual(g.semanticCandidates(exactQuery(['absent'])),[]);assert.deepEqual(stats,{full:1,point:5})
 assert.deepEqual(g.semanticCandidates(exactQuery([privateId],{domain:'bili-explore'})),[])
 // Unrestricted search/health still uses the complete authority, and close
 // releases the reader. The optimization must never make a subset a write.
 const beforeFull=stats.full;assert.equal(g.status().total,3);assert.ok(stats.full>beforeFull)
 assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,snapshot)
 }finally{g.close()}
})

test('exact recall locally fades an unrelated expired episode and invalidates prior recall receipts',nativeOnly,t=>{
 const {root,file,db}=fixture(t),day=86400000;let clock=now,g=open(root,()=>clock);try{
 const earlier=prepareGeneralExperience({...record('exact-earlier','过去我认真整理了合成星图，并记下观察心得。'),at:now-20*day}),fresh=prepareGeneralExperience(record('exact-fresh','我重新整理了合成星图，并记录了新的观察心得。'))
 g.recordEvents([earlier,fresh]);const oldId=g.inspectGeneralExperience(earlier).id,id=g.inspectGeneralExperience(fresh).id
 g.close();select(file,db);g=open(root,()=>clock)
 const stats=countExactSql(t,db),old=g.semanticCandidates(exactQuery([oldId]));assert.equal(old[0].stage,'clear')
 const stillCurrent=g.bindEpisodeRecall(old);assert.equal(stillCurrent(),true);assert.equal(stats.full,1)
 assert.equal(g.semanticCandidates(exactQuery([id]))[0].stage,'clear');assert.equal(stats.full,1)
 clock+=5*day
 assert.equal(g.semanticCandidates(exactQuery([id]))[0].stage,'clear');assert.equal(stats.full,1)
 assert.equal(stillCurrent(),false);assert.equal(stats.full,1)
 const saved=readAuthoritativeEpisodicSnapshot(file).snapshot;assert.equal(saved.episodes.find(e=>e.id===oldId).stage,'fuzzy')
 assert.equal(saved.episodes.find(e=>e.id===id).stage,'clear')
 }finally{g.close()}
})

test('exact recall honors config changes and independent revocation without a SQLite commit',nativeOnly,t=>{
 const {root,file,db}=fixture(t),day=86400000;let h=30,clock=now,g
 const make=()=>createLifeMemoryGateway({dataDir:root,getAccountTag:()=>tag,now:()=>clock,getConfig:()=>({mainSessionMemoryHalfLifeDays:h}),logger:{warn(){}}})
 g=make();try{
 const old=prepareGeneralExperience({...record('exact-config','过去我认真整理了合成学习笔记和练习心得。'),at:now-14*day}),fresh=prepareGeneralExperience(record('exact-revoke','我刚刚整理了合成学习笔记并记录练习心得。'))
 g.recordEvents([old,fresh]);const oldId=g.inspectGeneralExperience(old).id,id=g.inspectGeneralExperience(fresh).id
 g.close();select(file,db);g=make()
 const stats=countExactSql(t,db);assert.equal(g.semanticCandidates(exactQuery([oldId]))[0].stage,'clear');assert.equal(g.semanticCandidates(exactQuery([id]))[0].stage,'clear');assert.equal(stats.full,1)
 h=15;assert.equal(g.semanticCandidates(exactQuery([id]))[0].stage,'clear');assert.equal(stats.full,1)
 assert.equal(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.find(e=>e.id===oldId).stage,'fuzzy')
 const current=g.bindEpisodeRecall(g.semanticCandidates(exactQuery([id])));assert.equal(current(),true)
 // The original detail authority is a separate file; SQLite data_version
 // alone must never certify that a general experience remains recallable.
 createLifeMemoryDetailStore({dataDir:root}).purge([id])
 assert.equal(current(),false)
 assert.equal(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.find(e=>e.id===id).stage,'fuzzy')
 }finally{g.close()}
})

test('external SQLite commit invalidates the exact locator and cannot hide corruption in an unrequested row',nativeOnly,t=>{
 const {root,file,db}=fixture(t);let g=open(root);try{
 const a=prepareGeneralExperience(record('exact-external-a','我曾经认真整理合成星图观察与学习笔记。')),b=prepareGeneralExperience(record('exact-external-b','我曾经认真整理合成月亮观察与学习笔记。'))
 g.recordEvents([a,b]);const id=g.inspectGeneralExperience(a).id,other=g.inspectGeneralExperience(b).id
 g.close();select(file,db);g=open(root)
 const stats=countExactSql(t,db),before=g.semanticCandidates(exactQuery([id]));const current=g.bindEpisodeRecall(before);assert.equal(current(),true);assert.equal(stats.full,1)
 const sql=fn=>{const h=new DatabaseSync(db);try{return fn(h)}finally{h.close()}}
 const old=sql(h=>h.prepare('SELECT body FROM episodic_rows WHERE id=?').get(id).body)
 const changed={...JSON.parse(old),text:'自主记录（未经独立核验）·技能学习：我重新整理合成星图并记下新的学习笔记。'}
 sql(h=>h.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(JSON.stringify(changed),id))
 assert.equal(current(),false);assert.equal(g.semanticCandidates(exactQuery([id]))[0].summary,changed.text)
 assert.equal(g.semanticCandidates(exactQuery([id]))[0].summary,changed.text)
 const corrupt=' '+sql(h=>h.prepare('SELECT body FROM episodic_rows WHERE id=?').get(other).body)
 sql(h=>h.prepare('UPDATE episodic_rows SET body=? WHERE id=?').run(corrupt,other))
 assert.throws(()=>g.semanticCandidates(exactQuery([id])),{code:'SQLITE_ROUNDTRIP_MISMATCH'})
 assert.equal(sql(h=>h.prepare('SELECT body FROM episodic_rows WHERE id=?').get(other).body),corrupt)
 }finally{g.close()}
})

test('stable exact reads preserve live associations and prune expired edges even when neither endpoint is requested',nativeOnly,t=>{
 const {root,file,db}=fixture(t),day=86400000;let clock=now,g
 const make=()=>createLifeMemoryGateway({dataDir:root,getAccountTag:()=>tag,now:()=>clock,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:120}),logger:{warn(){}}})
 g=make();try{
  const first={...exactWatch('exact-assoc-a'),title:'星空摄影与长时间观察'},second={...exactWatch('exact-assoc-b'),bvid:'BV1234567891',title:'星图绘制与细心观察'},third=prepareGeneralExperience(record('exact-assoc-c','我认真整理了第三份合成学习笔记。'))
  g.recordEvents([first,second,third]);const id=g.inspectGeneralExperience(third).id
  const sources=g.reflectionEvidence([first.key,second.key]).map((e,i)=>({...e,quote:[first.title,second.title][i]}))
  assert.equal(g.recordAssociations({accountTag:tag,batchId:'1'.repeat(64),proposals:[{type:'concept',sources}]}).added,1)
  g.close();select(file,db);g=make()
  const stats=countExactSql(t,db);assert.equal(g.semanticCandidates(exactQuery([id])).length,1);assert.equal(g.semanticCandidates(exactQuery([id])).length,1);assert.equal(stats.full,1)
  clock+=61*day
  assert.equal(g.semanticCandidates(exactQuery([id])).length,1);assert.equal(stats.full,1)
  const saved=readAuthoritativeEpisodicSnapshot(file).snapshot
  assert.deepEqual(saved.associations,[]);assert.equal(saved.episodes.every(e=>e.stage==='clear'),true)
 }finally{g.close()}
})

test('relationship-adaptive clear episodes use live relationship changes without scanning unrelated bodies',nativeOnly,t=>{
 const {root,file,db}=fixture(t);let stage='friend',g
 const make=()=>createLifeMemoryGateway({dataDir:root,getAccountTag:()=>tag,now:()=>now,getConfig:()=>({mainSessionMemoryHalfLifeDays:30}),getRelationship:()=>({stage,permissionRole:'stranger',whitelisted:false}),logger:{warn(){}}})
 g=make();try{
  const event={kind:'social',key:'social:101:BV1234567890:1234',actorUid:'101',bvid:'BV1234567890',text:'关于星空观察的公开讨论',at:now,accountTag:tag}
  const entry=prepareGeneralExperience(record('exact-relation','我认真整理了合成天文观察与学习笔记。'));g.recordEvents([event,entry]);const id=g.inspectGeneralExperience(entry).id
  g.close();select(file,db);g=make()
  const stats=countExactSql(t,db);assert.equal(g.semanticCandidates(exactQuery([id])).length,1);assert.equal(stats.full,1)
  assert.equal(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.find(e=>e.kind==='social').relationHalfLifeDays,24)
  stage='known';const before=stats.full;assert.equal(g.semanticCandidates(exactQuery([id])).length,1);assert.equal(stats.full,before)
  assert.equal(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.find(e=>e.kind==='social').relationHalfLifeDays,3)
 }finally{g.close()}
})

test('warm local mixed admission and maintenance equal the original full Gateway snapshot, archive and health',nativeOnly,t=>{
 const left=fixture(t),right=fixture(t),day=86400000;let clock=now,rel='friend'
 const create=(f,indexed)=>{const storage=createAuthoritativeEpisodicStorage(f.file);if(!indexed){delete storage.readExact;delete storage.appendIndexed}
  return createLifeMemoryGateway({dataDir:f.root,episodicStorage:storage,getAccountTag:()=>tag,now:()=>clock,getRelationship:()=>({stage:rel}),logger:{warn(){}}})}
 const old=prepareGeneralExperience({...record('mixed-due','以前我整理过星空的学习记录。'),at:now-20*day}),fresh=prepareGeneralExperience(record('mixed-fresh','我刚学习了天文的新方法。'))
 const social={kind:'social',key:'social:101:BV1234567890:1234',actorUid:'101',bvid:'BV1234567890',text:'公开讨论里的真实观测心得',at:now,accountTag:tag}
 const seed=[old,fresh,social]
 for(const f of [left,right]){const g=open(f.root);try{g.recordEvents(seed)}finally{g.close()}select(f.file,f.db)}
 const fast=create(left,true),oracle=create(right,false)
 try{
  const id=prepareGeneralExperience(record('mixed-fresh','我刚学习了天文的新方法。'))
  const row=fast.inspectGeneralExperience(id);assert.ok(row?.id)
  const stats=countExactSql(t,left.db),query=exactQuery([row.id])
  const expected=oracle.semanticCandidates(query);assert.deepEqual(fast.semanticCandidates(query),expected)
  const newEvents=[prepareGeneralExperience(record('mixed-new','新学习笔记记录摄影方法与实际经验。')),
   {...social,key:'social:101:BV1234567890:5678',text:'第二次公开讨论的内容'}]
  const fullBefore=stats.full
  const fastResult=fast.recordEvents(newEvents);assert.equal(stats.full,fullBefore)
  assert.deepEqual(fastResult,oracle.recordEvents(newEvents))
  assert.deepEqual(fast.semanticCandidates(query),oracle.semanticCandidates(query))
  clock+=5*day;rel='known'
  assert.deepEqual(fast.semanticCandidates(query),oracle.semanticCandidates(query))
  const a=readAuthoritativeEpisodicSnapshot(left.file),b=readAuthoritativeEpisodicSnapshot(right.file);assert.deepEqual(a.snapshot,b.snapshot);assert.equal(a.text,b.text)
  const physical=new DatabaseSync(left.db);try{
   const derived=physical.prepare('SELECT id,body FROM episodic_lifecycle_projection_v1').all()
   assert.equal(derived.length,a.snapshot.episodes.length)
   assert.ok(derived.every(r=>!r.body.includes('公开讨论')&&!r.body.includes('学习笔记')))
  }finally{physical.close()}
  assert.equal(fast.status().storageHealth.logicalBytes,Buffer.byteLength(a.text))
 }finally{fast.close();oracle.close()}
})

test('local append rollback keeps authoritative rows and projection consistent; next attempt recovers',nativeOnly,t=>{
 const f=fixture(t);select(f.file,f.db);const g=open(f.root)
 try{
  const one=prepareGeneralExperience(record('local-first','我收集了合成学习笔记并记下练习心得。')),two=prepareGeneralExperience(record('local-second','我又记录了一批新学习心得。'))
  assert.equal(g.recordEvents([one]).added,1);const previous=readAuthoritativeEpisodicSnapshot(f.file).snapshot
  const h=new DatabaseSync(f.db),proto=Object.getPrototypeOf(h.prepare('SELECT 1'));h.close()
  const run=proto.run;let injected=false
  proto.run=function(...args){if(this.sourceSQL.startsWith('INSERT INTO episodic_lifecycle_projection_v1(')&&!injected){injected=true;throw Error('local index write injected failure')}return run.apply(this,args)}
  try{assert.throws(()=>g.recordEvents([two]),/local index write injected failure/)}finally{proto.run=run}
  assert.ok(injected);assert.deepEqual(readAuthoritativeEpisodicSnapshot(f.file).snapshot,previous)
  assert.equal(g.recordEvents([two]).added,1)
  const saved=readAuthoritativeEpisodicSnapshot(f.file).snapshot;assert.equal(saved.episodes.length,2);assert.equal(saved.archiveKeys.length,2)
  assert.equal(g.inspectGeneralExperience(two).stage,'clear')
 }finally{g.close()}
})

test('local maintenance uses the original grouped visual promotion without a full scan',nativeOnly,t=>{
 const f=fixture(t),day=86400000;let clock=now;let g=open(f.root,()=>clock)
 try{
  const oldest=exactWatch('local-group-root',now-20*day),child=exactWatch('local-group-child',now)
  g.recordEvents([oldest,child]);const input=readAuthoritativeEpisodicSnapshot(f.file).snapshot
  assert.ok(input.episodes.some(e=>e.visualObservations?.length===1))
  const first=input.episodes.find(e=>e.visualObservations),id=first.visualObservations[0].id
  g.close();select(f.file,f.db);g=open(f.root,()=>clock)
  const stats=countExactSql(t,f.db);assert.equal(g.semanticCandidates(exactQuery([id])).length,1);assert.equal(stats.full,1)
  clock+=20*day;g.semanticCandidates(exactQuery([id]));assert.equal(stats.full,1)
  const saved=readAuthoritativeEpisodicSnapshot(f.file).snapshot
  assert.equal(saved.episodes.find(e=>e.id===first.id).stage==='clear',false)
  assert.equal(saved.episodes.some(e=>e.id===id||e.visualObservations?.some(c=>c.id===id)),true)
 }finally{g.close()}
})

test('ordinary retrieval settles due rows without full materialization and preserves keyword result and health',nativeOnly,t=>{
 const f=fixture(t),day=86400000;let clock=now,g=open(f.root,()=>clock)
 try{
  const old=prepareGeneralExperience({...record('ordinary-old','以前我整理过星空摄影观察心得。'),at:now-20*day}),fresh=prepareGeneralExperience(record('ordinary-new','我刚整理了星空摄影学习心得。'))
  g.recordEvents([old,fresh]);g.close();select(f.file,f.db);g=open(f.root,()=>clock)
  const stats=countExactSql(t,f.db),query={query:'星空摄影',kinds:['experience'],expectedAccountTag:tag}
  assert.equal(g.semanticCandidates(query).length,2);assert.equal(stats.full,1)
  clock+=5*day
  const before=stats.full,rows=g.semanticCandidates(query);assert.equal(stats.full,before)
  assert.ok(rows.some(r=>r.stage==='fuzzy'));assert.ok(rows.some(r=>r.stage==='clear'))
  const saved=readAuthoritativeEpisodicSnapshot(f.file);assert.equal(g.status().storageHealth.logicalBytes,saved.bytes.length)
 }finally{g.close()}
})

test('full replacement invalidates derived rows and a subsequent exact recall rebuilds from authority',nativeOnly,t=>{
 const f=fixture(t);select(f.file,f.db);const g=open(f.root)
 try{
  const first=prepareGeneralExperience(record('local-rebuild-a','我整理了星图学习记录与观察方法。')),second=prepareGeneralExperience(record('local-rebuild-b','我认真完成了新的观察笔记整理。'))
  assert.equal(g.recordEvents([first,second]).added,2)
  const id=g.inspectGeneralExperience(first).id,original=readAuthoritativeEpisodicSnapshot(f.file).snapshot
  const query=exactQuery([id]),prior=g.semanticCandidates(query),valid=g.bindEpisodeRecall(prior)
  assert.equal(valid(),true)
  const changed={...original,episodes:original.episodes.map(e=>e.id===id?{...e,text:e.text+' 新证据'}:e)}
  replaceCandidateEpisodicSnapshot(f.db,changed)
  const sql=new DatabaseSync(f.db);try{assert.equal(sql.prepare("SELECT 1 FROM sqlite_master WHERE name='episodic_lifecycle_projection_v1'").get(),undefined)}finally{sql.close()}
  assert.equal(valid(),false);assert.ok(g.semanticCandidates(query)[0].summary.includes('新证据'))
  const third=prepareGeneralExperience(record('local-rebuild-c','我重新学习了摄影记录方法并记录体验。'))
  assert.equal(g.recordEvents([third]).added,1)
  assert.equal(readAuthoritativeEpisodicSnapshot(f.file).snapshot.episodes.length,3)
 }finally{g.close()}
})

test('local visual admission, same-scope root replacement and exact reinforcement match full Gateway byte for byte',nativeOnly,t=>{
 const left=fixture(t),right=fixture(t),day=86400000;let clock=now
 const root=exactWatch('closure-root',now-20*day),child=exactWatch('closure-child',now-2*day),legacy=exactWatch('closure-legacy',now-day),other={...exactWatch('closure-other'),bvid:'BV1234567891'},unrelated=prepareGeneralExperience(record('closure-unrelated','我整理了独立天文学习记录。'))
 for(const f of [left,right]){const g=open(f.root);try{g.recordEvents([root,child,other,unrelated]);g.recordEvents([legacy],{migration:true})}finally{g.close()}select(f.file,f.db)}
 const create=(f,indexed)=>{const storage=createAuthoritativeEpisodicStorage(f.file);if(!indexed){delete storage.readExact;delete storage.readMaintained;delete storage.appendIndexed;delete storage.editIndexed}
  return createLifeMemoryGateway({dataDir:f.root,episodicStorage:storage,now:()=>clock,getAccountTag:()=>tag,getConfig:()=>({mainSessionMemoryEnabled:true}),logger:{warn(){}}})}
 const fast=create(left,true),full=create(right,false),id=key=>readAuthoritativeEpisodicSnapshot(right.file).snapshot.episodes.find(e=>e.key===key)?.id
 try{
  const rootId=id(root.key),legacyId=id(legacy.key),otherId=id(other.key),childId=readAuthoritativeEpisodicSnapshot(right.file).snapshot.episodes.find(e=>e.id===rootId).visualObservations[0].id
  const query=exactQuery([rootId,childId,legacyId,otherId]),stats=countExactSql(t,left.db)
  assert.deepEqual(fast.semanticCandidates(query),full.semanticCandidates(query));const scans=stats.full
  const added=exactWatch('closure-new',now)
  const admission=fast.recordEvents([added]);assert.equal(stats.full,scans);assert.deepEqual(admission,full.recordEvents([added]))
  const beforeReinforce=stats.full,reinforced=fast.reinforceConfirmedPublicEpisodes({accountTag:tag,ids:[legacyId,otherId]});assert.equal(stats.full,beforeReinforce);assert.deepEqual(reinforced,full.reinforceConfirmedPublicEpisodes({accountTag:tag,ids:[legacyId,otherId]}))
  clock+=5*day
  const beforeFade=stats.full,faded=fast.semanticCandidates(query);assert.equal(stats.full,beforeFade);assert.deepEqual(faded,full.semanticCandidates(query))
  const a=readAuthoritativeEpisodicSnapshot(left.file),b=readAuthoritativeEpisodicSnapshot(right.file)
  assert.equal(a.text,b.text);assert.equal(a.snapshot.episodes.find(e=>e.id===rootId).stage,'fuzzy')
  assert.ok(a.snapshot.episodes.find(e=>e.id===legacyId).visualObservations?.some(e=>e.id===childId))
  assert.deepEqual(fast.semanticCandidates({query:'合成精确观察',expectedAccountTag:tag}),full.semanticCandidates({query:'合成精确观察',expectedAccountTag:tag}))
 }finally{fast.close();full.close()}
})

test('indexed ordinary and exact BV recall preserve all channel rankings, current ACL, candidate order and receipts through mutation and external replacement',nativeOnly,t=>{
 const left=fixture(t),right=fixture(t),day=86400000;let clock=now,scope=tag,relation='friend'
 const otherScope='b'.repeat(16),privateRow=(source,key,subjectUid,text,accountTag=tag)=>({kind:'private-social',key:`private:${source}:${key.repeat(20)}`,source,privacyReviewed:true,sensitivity:'low',visibility:source==='friend-dm'?'friend-private':'owner-private',subjectUid,text,at:now,accountTag})
 const seed=[...Array.from({length:80},(_,i)=>prepareGeneralExperience({...record('rank-'+i,`我在天文摄影中学习并整理了观察心得，第${i}次。`),at:now-i*1000})),
  exactWatch('rank-root',now-20*day),exactWatch('rank-child',now),{...exactWatch('rank-other'),bvid:'BV1234567891'},
  {kind:'social',key:'social:101:BV1234567890:1234',actorUid:'101',bvid:'BV1234567890',text:'公开交流里讨论了摄影观察和星图',at:now,accountTag:tag},
  privateRow('owner-dm','a','owner','主人和我讨论过一段摄影创作中的个人心得'),privateRow('friend-dm','b','101','这位朋友和我交流过自己学习摄影的个人体会'),privateRow('friend-dm','c','102','另一位朋友和我交流过独立的摄影练习心得')]
 const openBoth=(f,indexed)=>{const storage=createAuthoritativeEpisodicStorage(f.file);if(!indexed){delete storage.selectIndexed;delete storage.readExact;delete storage.readMaintained;delete storage.appendIndexed;delete storage.editIndexed}
  return createLifeMemoryGateway({dataDir:f.root,episodicStorage:storage,now:()=>clock,getAccountTag:()=>scope,getRelationship:()=>({stage:relation}),logger:{warn(){}}})}
 for(const f of [left,right]){const g=openBoth(f,false);try{assert.equal(g.recordEvents(seed).added,seed.length);scope=otherScope;assert.equal(g.recordEvents([privateRow('owner-dm','d','owner','另一个账号的独立摄影心得不可串用',otherScope)]).added,1)}finally{g.close();scope=tag}select(f.file,f.db)}
 const fast=openBoth(left,true),full=openBoth(right,false),stats=countExactSql(t,left.db)
 const query={query:'摄影观察',kinds:['experience','watch','social','private-social'],limit:7,withReceipt:true},own={...query,maxItems:5,maxChars:900}
 const compare=(method,options,{noScan=true,maxPoints=null}={})=>{const b={...stats};const got=fast[method](options);if(noScan)assert.equal(stats.full,b.full,method+JSON.stringify(options));if(maxPoints!==null)assert.ok(stats.point-b.point<=maxPoints,`point reads: ${stats.point-b.point}`);assert.deepEqual(got,full[method](options));return got}
 try{
  compare('semanticCandidates',query,{noScan:false});const warm=compare('semanticCandidates',query,{maxPoints:7});assert.ok(warm.length);const still=fast.bindEpisodeRecall(warm);assert.equal(still(),true)
  for(const scene of [{domain:'main-session',role:'owner'},{domain:'bili-explore',role:'owner'},{domain:'bili-life',role:'friend',actorUid:'101'},{domain:'bili-dm',role:'friend',actorUid:'101'},{domain:'bili-dm',role:'friend',actorUid:'102'},{domain:'bili-dm',role:'stranger',actorUid:'101'},{domain:'bili-public-understanding',role:'owner',actorUid:'101'}]){
   for(const term of ['摄影观察','','昨天','合成精确观查']){compare('semanticCandidates',{...query,...scene,query:term});compare('recall',{...own,...scene,query:term})}
  }
  compare('semanticCandidates',{...query,visualOnly:true})
  const exact=compare('recall',{...own,query:'BV1234567890'},{maxPoints:2});assert.ok(exact.length)
  const append=prepareGeneralExperience(record('rank-fresh','我这次系统学习了摄影观察中的全新星图内容。'))
  assert.deepEqual(fast.recordEvents([append]),full.recordEvents([append]));compare('semanticCandidates',query,{maxPoints:8})
  scope=otherScope;const other=compare('semanticCandidates',query);assert.ok(other.every(r=>r.kind!=='experience'));assert.ok(other.some(r=>r.summary.includes('另一个账号')));assert.equal(still(),false);scope=tag
  clock+=5*day;relation='known';compare('semanticCandidates',query,{noScan:false});compare('recall',own,{noScan:false});compare('recall',own);assert.deepEqual(readAuthoritativeEpisodicSnapshot(left.file).text,readAuthoritativeEpisodicSnapshot(right.file).text)
  // Old connection replacement/deletion must never preserve cached tokens or
  // resurrect an unauthorized row. Also check restart-independent ordering.
  for(const f of [left,right]){const snapshot=readAuthoritativeEpisodicSnapshot(f.file).snapshot;const changed={...snapshot,episodes:snapshot.episodes.filter(e=>e.kind!=='experience')};replaceCandidateEpisodicSnapshot(f.db,changed)}
  const fresh=compare('semanticCandidates',query,{noScan:false});assert.ok(fresh.every(r=>r.kind!=='experience'));compare('recall',own,{noScan:false});compare('recall',own)
 }finally{fast.close();full.close()}
})

test('current clear settlement fingerprint and host source use exact authority points, not search cache or archive history',nativeOnly,t=>{
 const f=fixture(t),day=86400000;let clock=now,scope=tag,g=createLifeMemoryGateway({dataDir:f.root,getAccountTag:()=>scope,now:()=>clock,logger:{warn(){}}})
 const ref={sessionId:'source-fixture',messageId:'message-fixture'},summary='主人和我一起整理了本次星图学习的具体心得。'
 const event=prepareGeneralExperience({...record(mainSessionExperienceEventId(ref.sessionId,ref.messageId,'learning',summary),summary),mainSessionSource:ref})
 try{
  assert.ok(event);assert.equal(g.recordEvents([event,...Array.from({length:40},(_,i)=>prepareGeneralExperience(record('settlement-other-'+i,'我曾独立整理了一次摄影学习和实际观察。')))]).added,41)
  g.close();select(f.file,f.db);g=createLifeMemoryGateway({dataDir:f.root,getAccountTag:()=>scope,now:()=>clock,logger:{warn(){}}})
  const stats=countExactSql(t,f.db),fingerprint=mainSessionSettlementFingerprint(event),input={accountTag:tag,fingerprints:[fingerprint,'f'.repeat(64)]},source={...ref,accountTag:tag}
  assert.deepEqual(g.confirmMainSessionSettlements(input),[fingerprint]);assert.equal(stats.full,1)
  const before={...stats};assert.deepEqual(g.confirmMainSessionSettlements(input),[fingerprint]);assert.deepEqual(g.inspectMainSessionSource(source),{coverage:'matching-episodes',counts:{clear:1,fuzzy:0,trace:0,forgotten:0}});assert.equal(stats.full,before.full);assert.equal(stats.point-before.point,2)
  scope='b'.repeat(16);assert.deepEqual(g.confirmMainSessionSettlements(input),[]);assert.equal(g.inspectMainSessionSource(source),null);scope=tag
  clock+=2000*day;assert.deepEqual(g.confirmMainSessionSettlements(input),[]);assert.deepEqual(g.inspectMainSessionSource(source),{coverage:'matching-episodes',counts:{clear:0,fuzzy:0,trace:0,forgotten:1}})
  assert.deepEqual(g.confirmMainSessionSettlements(input),[])
 }finally{g.close()}
})

test('failed indexed candidate read after local decay never publishes an uncommitted projection or stale recall proof',nativeOnly,t=>{
 const f=fixture(t),day=86400000;let clock=now,g=open(f.root,()=>clock),notice=[]
 const old=prepareGeneralExperience({...record('rank-fail-old','我之前认真记录了天文摄影观察的学习心得。'),at:now-20*day}),fresh=prepareGeneralExperience(record('rank-fail-fresh','我又重新整理了星空摄影中的实践心得。'))
 try{
  g.recordEvents([old,fresh]);const oldId=g.inspectGeneralExperience(old).id;g.close();select(f.file,f.db)
  g=createLifeMemoryGateway({dataDir:f.root,getAccountTag:()=>tag,now:()=>clock,onGeneralExperiencesChanged:ids=>notice.push(...ids),logger:{warn(){}}})
  const q={query:'摄影观察',kinds:['experience'],withReceipt:true,limit:2},before=g.semanticCandidates(q),valid=g.bindEpisodeRecall(before),snapshot=readAuthoritativeEpisodicSnapshot(f.file).text
  assert.equal(valid(),true);clock+=5*day
  const h=new DatabaseSync(f.db),proto=Object.getPrototypeOf(h.prepare('SELECT 1'));h.close()
  const get=proto.get;let reads=0,injected=false
  proto.get=function(...args){if(this.sourceSQL==='SELECT id,position,body FROM episodic_rows WHERE id=?'&&args[0]===oldId&&++reads===4){injected=true;throw Error('candidate verification injected failure')}return get.apply(this,args)}
  try{assert.throws(()=>g.semanticCandidates(q),/candidate verification injected failure/)}finally{proto.get=get}
  assert.equal(injected,true);assert.deepEqual(notice,[]);assert.equal(readAuthoritativeEpisodicSnapshot(f.file).text,snapshot)
  const after=g.semanticCandidates(q);assert.ok(after.some(r=>r.id===oldId&&r.stage==='fuzzy'));assert.equal(valid(),false);assert.ok(notice.includes(oldId))
 }finally{g.close()}
})

test('continuity receipt uses the live SQLite authority after cutover, never an expired or portable copy',nativeOnly,t=>{
 const {root,file,db}=fixture(t)
 let clock=now,gateway
 const make=()=>createLifeMemoryGateway({dataDir:root,getAccountTag:()=>tag,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}),now:()=>clock,logger:{warn(){}}})
 try{
  gateway=make()
  const prior=record('prior','我曾经认真整理月亮观测笔记并思考观测方法')
  assert.equal(gateway.recordEvents([prepareGeneralExperience(prior)]).added,1)
  const jsonOffer=gateway.offerOwnerExperienceContinuity({accountTag:tag,query:'月亮观测',isCurrent:()=>true})
  assert.ok(jsonOffer?.isCurrent())
  gateway.close();gateway=null
  select(file,db);const locator=readFileSync(file)
  gateway=make()
  const sqliteOffer=gateway.offerOwnerExperienceContinuity({accountTag:tag,query:'月亮观测',isCurrent:()=>true})
  assert.deepEqual(sqliteOffer.rows,jsonOffer.rows);assert.equal(sqliteOffer.isCurrent(),true)
  clock+=1000
  assert.equal(gateway.recordEvents([prepareGeneralExperience({...record('new','我刚刚学习了木星观测方法'),at:clock})]).added,1)
  assert.equal(sqliteOffer.isCurrent(),true)
  clock+=200*86400000
  assert.equal(sqliteOffer.isCurrent(),false)
  assert.equal(gateway.offerOwnerExperienceContinuity({accountTag:tag,query:'月亮观测',isCurrent:()=>true}),null)
  assert.deepEqual(readFileSync(file),locator)
 }finally{gateway?.close()}
})

test('owner continuity revalidation uses only delivered SQLite rows after the initial ranking',nativeOnly,t=>{
 const {root,file,db}=fixture(t);let clock=now,scope=tag,g
 const make=()=>createLifeMemoryGateway({dataDir:root,getAccountTag:()=>scope,now:()=>clock,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30}),logger:{warn(){}}})
 try{
  g=make();assert.equal(g.recordEvents(Array.from({length:42},(_,i)=>prepareGeneralExperience({...record('owner-exact-'+i,i===0?'我和主人讨论过月亮观测与星图辨识。':'我曾经独立整理厨房收纳和生活心得。'),at:now-i*1000}))).added,42)
  g.close();select(file,db);g=make();const stats=countExactSql(t,db)
  const offer=g.offerOwnerExperienceContinuity({accountTag:tag,query:'月亮观测',isCurrent:()=>true});assert.equal(offer.rows.length,2)
  const before={...stats};assert.equal(offer.isCurrent(),true);assert.equal(stats.full,before.full);assert.equal(stats.point-before.point,2)
  scope='b'.repeat(16);assert.equal(offer.isCurrent(),false);scope=tag
  clock+=200*86400000;assert.equal(offer.isCurrent(),false)
 }finally{g?.close()}
})

test('local exact Session experience reads only matching modern and possible legacy rows on warm SQLite',nativeOnly,t=>{
 const {root,file,db}=fixture(t);let g=open(root)
 const ref={sessionId:'local-source',messageId:'local-message',kind:'user',accountTag:tag,seq:1,time:now},summary='我和主人讨论过月亮观测与星图辨识。'
 const event=(r,modern)=>prepareGeneralExperience({...record(mainSessionExperienceEventId(r.sessionId,r.messageId,'learning',summary),summary),...(modern?{mainSessionSource:r}:{})})
 try{
  const legacy={...ref,messageId:'legacy',seq:2}
  assert.equal(g.recordEvents([event(ref,true),event(legacy,false),...Array.from({length:40},(_,i)=>event({...ref,messageId:'other-'+i},true))]).added,42)
  const request={accountTag:tag,sources:[ref,legacy]},expected=g.sameSourceExperienceCandidates(request);assert.equal(expected.length,2)
  g.close();select(file,db);g=open(root);const stats=countExactSql(t,db)
  assert.deepEqual(g.sameSourceExperienceCandidates(request),expected)
  const before={...stats};assert.deepEqual(g.sameSourceExperienceCandidates(request),expected);assert.equal(stats.full,before.full);assert.equal(stats.point-before.point,2)
  assert.deepEqual(g.sameSourceExperienceCandidates({...request,sources:[{...ref,messageId:'absent'}]}),[])
 }finally{g.close()}
})
