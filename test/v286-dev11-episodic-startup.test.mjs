import {EPISODIC_MAX_EPISODES,EPISODIC_MAX_FILE_BYTES} from '../lib/episodic-limits.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {claimSharedInstance} from '../lib/shared-instance.mjs'
import {runEpisodicStartup,runOfflineEpisodicMaintenance} from '../lib/episodic-startup.mjs'
import {readAuthoritativeEpisodicSnapshot} from '../lib/episodic-authority.mjs'
import {EPISODIC_SQLITE_FILE,EPISODIC_CUTOVER_FILE} from '../lib/episodic-sqlite-migration.mjs'
import {migrateStorageOffline} from '../lib/storage-location.mjs'
import {offlineReservationLock} from '../lib/portable-disaster-queue.mjs'
import {withDurableFileLock,reserveDurableInstanceLease} from '../lib/durable-file-lock.mjs'
let sqlite;try{sqlite=createRequire(import.meta.url)('node:sqlite')}catch{}
const native={skip:!sqlite},stopped={checkStopped:()=>({ok:true})}
function fixture(t,{empty=false}={}){
 const parent=mkdtempSync(join(tmpdir(),'episodic-startup-'));t.after(()=>rmSync(parent,{recursive:true,force:true}))
 const root=join(parent,'core'),file=join(root,'life-memory','episodic.json'),snapshot={version:1,episodes:[],archiveKeys:[],updatedAt:0}
 mkdirSync(root);if(!empty){mkdirSync(dirname(file));writeFileSync(file,JSON.stringify(snapshot))}
 return {parent,root,file,snapshot,db:join(dirname(file),EPISODIC_SQLITE_FILE),journal:join(dirname(file),EPISODIC_CUTOVER_FILE)}
}
const offline=(command,root,extra={},deps=stopped)=>runOfflineEpisodicMaintenance(command,{root,stoppedConfirmed:true,confirm:command==='migrate'?'MIGRATE_EPISODIC_SQLITE':'RECOVER_EPISODIC_SQLITE',...extra},deps)
function activatePrepared(bootRoot,dataDir=bootRoot){const lease=reserveDurableInstanceLease(bootRoot+'.instance.lock');try{return runEpisodicStartup({bootRoot,dataDir,isCurrent:lease.isCurrent,acceptPrepared:true})}finally{lease()}}
function boot(t,root){const instance=claimSharedInstance(root,{managed:true});assert.equal(instance.ok,true);instance.shutdown.seal();t.after(()=>instance.shutdown.stop());return instance}
test('fresh install remains missing, no migration directory or authority is created',t=>{
 const {root,file,db}=fixture(t,{empty:true}),instance=boot(t,root)
 const result=runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:instance.isCurrent,activate:true})
 assert.equal(result.authority,'missing');assert.equal(existsSync(file),false);assert.equal(existsSync(db),false)
})
test('startup activation is independently gated and real exclusive owner can migrate once',native,t=>{
 const {root,file,db,snapshot}=fixture(t),instance=boot(t,root),args={bootRoot:root,dataDir:root,isCurrent:instance.isCurrent}
 const before=readFileSync(file);assert.equal(runEpisodicStartup(args).authority,'json');assert.deepEqual(readFileSync(file),before)
 assert.equal(runEpisodicStartup({...args,activate:true}).published,true);assert.ok(existsSync(db));assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,snapshot)
 assert.equal(runEpisodicStartup(args).already,true)
})
test('manual script uses the same original instance lock and refuses an active host',t=>{
 const {root,file}=fixture(t),instance=boot(t,root),before=readFileSync(file)
 assert.throws(()=>offline('migrate',root),{code:'LEDGER_BUSY'});assert.deepEqual(readFileSync(file),before);assert.equal(instance.isCurrent(),true)
 const child=spawnSync(process.execPath,['tools/migrate-memory.mjs','status','--root',root,'--stopped'],{encoding:'utf8'})
 assert.notEqual(child.status,0);assert.deepEqual(readFileSync(file),before)
})
test('manual operation requires explicit confirmation and verified process stop; no changes on refusal',t=>{
 const {root,file}=fixture(t),before=readFileSync(file)
 assert.throws(()=>offline('migrate',root,{confirm:'wrong'}),{code:'EXPLICIT_STOP_AND_CONFIRM_REQUIRED'})
 assert.throws(()=>offline('migrate',root,{}, {checkStopped:()=>({ok:false})}),{code:'DSH_NOT_STOPPED'})
 assert.deepEqual(readFileSync(file),before);assert.equal(existsSync(root+'.instance.lock'),false)
})
test('offline migration and startup share exact reservation; explicit status does not migrate',native,t=>{
 const {root,file,snapshot}=fixture(t),before=readFileSync(file)
 assert.equal(offline('status',root).authority,'json');assert.deepEqual(readFileSync(file),before)
 const result=offline('migrate',root);assert.equal(result.prepared,true);assert.equal(result.published,false);assert.deepEqual(readFileSync(file),before);assert.equal(existsSync(root+'.instance.lock'),false)
 assert.equal(offline('status',root).pending,true);assert.equal(activatePrepared(root).published,true)
 assert.equal(offline('recover',root).authority,'sqlite');assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,snapshot)
})
test('offline request is not allowed to compete with existing storage/restore reservation',t=>{
 const {root,file}=fixture(t),before=readFileSync(file)
 withDurableFileLock(offlineReservationLock(root),()=>assert.throws(()=>offline('migrate',root),{code:'LEDGER_BUSY'}))
 assert.deepEqual(readFileSync(file),before);assert.equal(existsSync(root+'.instance.lock'),false)
})
for(const stage of ['database','locator'])test('startup settles real process interruption at '+stage+' before Gateway, even with auto disabled',native,t=>{
 const {root,file,journal,snapshot}=fixture(t),url=new URL('../lib/episodic-startup.mjs',import.meta.url).href
 const lockUrl=new URL('../lib/durable-file-lock.mjs',import.meta.url).href
 const source=`import {runEpisodicStartup} from ${JSON.stringify(url)};import {reserveDurableInstanceLease} from ${JSON.stringify(lockUrl)};const root=process.argv[1],lease=reserveDurableInstanceLease(root+'.instance.lock');runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:lease.isCurrent,activate:true},{checkpoint(stage){if(stage===process.argv[2])process.exit(29)}})`
 const child=spawnSync(process.execPath,['--input-type=module','-e',source,root,stage],{encoding:'utf8'});assert.equal(child.status,29,child.stderr);assert.ok(existsSync(journal))
 const instance=boot(t,root),result=runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:instance.isCurrent})
 assert.equal(result.recovered,true);assert.equal(result.authority,stage==='locator'?'sqlite':'json');assert.equal(existsSync(journal),false);assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,snapshot)
})
test('relocated core CLI resolves original lease and migrates only active destination',native,t=>{
 const {parent,root,file,snapshot}=fixture(t),target=join(parent,'new-core'),before=readFileSync(file)
 migrateStorageOffline({source:root,target,confirmedStopped:true})
 assert.equal(offline('status',target).authority,'json');assert.equal(offline('migrate',target).prepared,true);assert.equal(activatePrepared(root,target).published,true)
 assert.deepEqual(readAuthoritativeEpisodicSnapshot(join(target,'life-memory','episodic.json')).snapshot,snapshot);assert.deepEqual(readFileSync(file),before)
 const instance=boot(t,root);assert.throws(()=>offline('recover',target),{code:'LEDGER_BUSY'});assert.equal(instance.isCurrent(),true)
})
test('lost exact lease is rejected even if same PID remains in file',t=>{
 const {root,file}=fixture(t),instance=boot(t,root),before=readFileSync(file),lock=root+'.instance.lock',record=JSON.parse(readFileSync(lock,'utf8'))
 writeFileSync(lock,JSON.stringify({...record,token:'a'.repeat(32)}));assert.equal(instance.isCurrent(),false)
 assert.throws(()=>runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:instance.isCurrent,activate:true}),{code:'EPISODIC_INSTANCE_LEASE_LOST'});assert.deepEqual(readFileSync(file),before)
})

test('cold physical backup and verified same-state restoration keep the selected SQLite authority',native,async t=>{
 const {parent,root,file,snapshot,db}=fixture(t),destination=join(parent,'snapshot')
 const {createSplitColdSnapshot,verifySplitColdSnapshot,restoreSplitColdSnapshot}=await import('../lib/cold-state-snapshot.mjs')
 const {createAccountBinding}=await import('../lib/account-binding.mjs')
 createAccountBinding({dataDir:root})
 assert.equal(offline('migrate',root).prepared,true);assert.equal(activatePrepared(root).published,true)
 const original=readFileSync(db),args={root,stoppedConfirmed:true,checkStopped:()=>({ok:true})}
 assert.equal(createSplitColdSnapshot({...args,destination}).ok,true);assert.equal(verifySplitColdSnapshot(destination).ok,true)
 assert.equal(restoreSplitColdSnapshot({...args,snapshot:destination,confirm:'RESTORE_FULL_DSH_STATE'}).restored,true)
 assert.deepEqual(readFileSync(db),original);assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,snapshot)
})
test('cold image cannot publish a missing or corrupted selected DB or an unsettled transaction',native,async t=>{
 const {parent,root,db,journal}=fixture(t),destination=join(parent,'snapshot')
 const {createSplitColdSnapshot}=await import('../lib/cold-state-snapshot.mjs')
 assert.equal(offline('migrate',root).prepared,true);assert.equal(activatePrepared(root).published,true)
 const original=readFileSync(db),args={root,destination,stoppedConfirmed:true,checkStopped:()=>({ok:true})}
 rmSync(db);assert.throws(()=>createSplitColdSnapshot(args),/权威文件缺失/);assert.equal(existsSync(destination),false)
 writeFileSync(db,'invalid database');assert.throws(()=>createSplitColdSnapshot(args));assert.equal(existsSync(destination),false)
 writeFileSync(db,original);writeFileSync(journal,'{}');assert.throws(()=>createSplitColdSnapshot(args),/未结算/);assert.equal(existsSync(destination),false)
 rmSync(journal);writeFileSync(db+'-journal','hot');assert.throws(()=>createSplitColdSnapshot(args),/未结算/);assert.equal(existsSync(destination),false);assert.deepEqual(readFileSync(db),original)
})

test('host without Node SQLite rejects prepared candidate and keeps exact original',native,t=>{
 const {root,file,db,journal}=fixture(t),before=readFileSync(file)
 assert.equal(offline('migrate',root).prepared,true)
 const url=new URL('../lib/episodic-startup.mjs',import.meta.url).href,lockUrl=new URL('../lib/durable-file-lock.mjs',import.meta.url).href
 const source=`import {runEpisodicStartup} from ${JSON.stringify(url)};import {reserveDurableInstanceLease} from ${JSON.stringify(lockUrl)};const root=process.argv[1],lease=reserveDurableInstanceLease(root+'.instance.lock');try{console.log(JSON.stringify(runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:lease.isCurrent,activate:true})))}finally{lease()}`
 const child=spawnSync(process.execPath,['--no-experimental-sqlite','--input-type=module','-e',source,root],{encoding:'utf8'});assert.equal(child.status,0,child.stderr)
 const result=JSON.parse(child.stdout);assert.equal(result.reason,'HOST_RUNTIME_VERIFICATION_FAILED');assert.equal(result.authority,'json');assert.deepEqual(readFileSync(file),before);assert.equal(existsSync(db),false);assert.equal(existsSync(journal),false)
})
test('explicit offline recover cancels prepared candidate without committing it',native,t=>{
 const {root,file,db,journal}=fixture(t),before=readFileSync(file)
 assert.equal(offline('migrate',root).prepared,true);assert.equal(offline('recover',root).authority,'json')
 assert.deepEqual(readFileSync(file),before);assert.equal(existsSync(db),false);assert.equal(existsSync(journal),false)
})

for(const capacity of [3200,EPISODIC_MAX_EPISODES])test('first automatic startup migrates full logical capacity '+capacity+' with packed observations and truthful receipt',native,async t=>{
 const children=capacity===3200?57:3200,packed=capacity-children
 const {root,file,db}=fixture(t),instance=boot(t,root),clock=Date.parse('2026-11-18T12:00:00Z'),tag='a'.repeat(16)
 const {__test}=await import('../lib/life-memory-gateway.mjs')
 const {prepareGeneralExperience}=await import('../lib/life-general-experience.mjs')
 const {episodicStartupReceipt}=await import('../lib/episodic-startup.mjs')
 const makeWatch=i=>__test.asEpisode({kind:'watch',key:'video-explore:synthetic-'+i,bvid:'BV1234567890',title:'测试观察',at:clock-i*1000,accountTag:tag,experience:{source:'bili-life',metadata:true,preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},visualSceneNotes:['合成画面'],purpose:'自主探索'}},clock)
 const rootWatch=makeWatch(0);rootWatch.visualObservations=Array.from({length:children},(_,i)=>{const {bvid,kind,accountTag,visibility,...child}=makeWatch(i+1);return child})
 const rows=Array.from({length:packed-1},(_,i)=>__test.asEpisode(prepareGeneralExperience({memoryKind:'learning',eventId:'auto-test-'+i,semanticSummary:'我整理了第'+i+'份学习笔记，记录了学习方法和后续练习。',importance:.55,at:clock-i*1000,accountTag:tag,tags:['学习']}),clock))
 const snapshot={version:1,episodes:[rootWatch,...rows],archiveKeys:[],updatedAt:clock},raw=JSON.stringify(snapshot,null,2)+'\n';writeFileSync(file,raw)
 const args={bootRoot:root,dataDir:root,isCurrent:instance.isCurrent,activate:true},stages=[]
 const result=runEpisodicStartup(args,{progress:stage=>stages.push(stage)})
 assert.equal(result.published,true,JSON.stringify(result));assert.equal(result.verifiedEpisodes,capacity);assert.equal(result.verifiedPackedRows,packed)
 assert.deepEqual(stages,['validate','seal','import','verify','publish','done']);assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,snapshot)
 assert.equal(readFileSync(join(result.rescue,'episodic.json'),'utf8'),raw);assert.ok(existsSync(db))
 const receipt=episodicStartupReceipt(result);assert.equal(receipt.state,'migrated');assert.equal(receipt.verifiedEpisodes,capacity);assert.equal(receipt.verifiedPackedRows,packed);assert.ok(!JSON.stringify(receipt).includes(result.rescue))
 const next=runEpisodicStartup(args);assert.equal(next.already,true);assert.equal(episodicStartupReceipt(next).state,'ready')
})
test('failure receipt is bounded and does not leak raw errors or claim migration',async()=>{
 const {episodicStartupReceipt}=await import('../lib/episodic-startup.mjs')
 const receipt=episodicStartupReceipt({ok:false,authority:'json',published:false,reason:'sensitive raw error',rescue:'secret path'})
 assert.equal(receipt.state,'legacy-retained');assert.equal(receipt.reason,'CUTOVER_PREFLIGHT_FAILED');assert.ok(!JSON.stringify(receipt).includes('secret'));assert.equal(episodicStartupReceipt({ok:true,authority:'json',published:false}),null)
})

test('portable explicit memory rollback preserves the current SQLite original and can migrate restored logical backup on next boot',native,async t=>{
 const {parent,root,file,db}=fixture(t),backupFile=join(parent,'memory.json')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableMemoryRollback}=await import('../lib/cold-state-snapshot.mjs')
 const {createAuthoritativeEpisodicStorage}=await import('../lib/episodic-authority.mjs')
 writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id:'11111111-1111-4111-8111-111111111111',createdAt:1000}))
 const old={version:1,episodes:[{id:'ep-old',kind:'watch',stage:'clear',text:'旧备份经历',at:1772450000000}],archiveKeys:[],updatedAt:1772450001000}
 writeFileSync(file,JSON.stringify(old));writeFileSync(backupFile,JSON.stringify(createLifeMemoryBackup(root)))
 assert.equal(offline('migrate',root).prepared,true);assert.equal(activatePrepared(root).published,true)
 const current={...old,episodes:[...old.episodes,{id:'ep-new',kind:'watch',stage:'clear',text:'迁移之后的新经历',at:1772450001000}]}
 const store=createAuthoritativeEpisodicStorage(file);try{store.replace(current)}finally{store.close?.()}
 const currentBytes=readFileSync(db),args={root,memory:backupFile,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}
 assert.throws(()=>restorePortableMemoryRollback({...args,progress:s=>{if(s==='verify-live')throw Error('injected')}}),/已恢复原资料/)
 assert.deepEqual(readFileSync(db),currentBytes);assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,current)
 const result=restorePortableMemoryRollback(args);assert.equal(result.restored,true);assert.equal(JSON.parse(readFileSync(file,'utf8')).version,1);assert.equal(existsSync(db),false)
 assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes,old.episodes)
 const saved=join(result.safeguardPaths[0],'life-memory','episodic-v1.sqlite3');assert.deepEqual(readFileSync(saved),currentBytes)
 const instance=boot(t,root),again=runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:instance.isCurrent,activate:true})
 assert.equal(again.published,true);assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes,old.episodes)
})

test('portable disaster restore of logical backup preserves prior SQLite authority in cold safeguard and remigrates explicitly restored data',native,async t=>{
 const {parent,root,file,db}=fixture(t),source=join(parent,'backup-source'),backupFile=join(parent,'backup.json')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableDisaster}=await import('../lib/cold-state-snapshot.mjs')
 const old={version:1,episodes:[{id:'old-episode',kind:'watch',stage:'clear',text:'备份来源',at:1772450000000}],archiveKeys:[],updatedAt:1772450001000}
 const current={...old,episodes:[{...old.episodes[0],id:'current-episode',text:'当前角色'}]}
 const identity=(dir,id)=>writeFileSync(join(dir,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))
 mkdirSync(join(source,'life-memory'),{recursive:true});identity(source,'11111111-1111-4111-8111-111111111111');identity(root,'22222222-2222-4222-8222-222222222222')
 writeFileSync(join(source,'life-memory','episodic.json'),JSON.stringify(old));writeFileSync(backupFile,JSON.stringify(createLifeMemoryBackup(source)))
 writeFileSync(file,JSON.stringify(current));assert.equal(offline('migrate',root).prepared,true);assert.equal(activatePrepared(root).published,true)
 const original=readFileSync(db),args={root,memory:backupFile,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}
 assert.throws(()=>restorePortableDisaster({...args,progress:phase=>{if(phase==='verify-live')throw Error('injected')}}),/已回退原资料/)
 assert.deepEqual(readFileSync(db),original);assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,current)
 const result=restorePortableDisaster(args);assert.equal(result.ok,true);assert.deepEqual(readFileSync(join(result.safeguardPaths[0],'life-memory','episodic-v1.sqlite3')),original)
 assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes,old.episodes);assert.equal(existsSync(db),false)
 const instance=boot(t,root);assert.equal(runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:instance.isCurrent,activate:true}).published,true)
 assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes,old.episodes)
})

test('actual Host apply on conflicting authority exposes authenticated maintenance only and leaves files untouched',async t=>{
 const {root,file,db}=fixture(t),{apply}=await import('../index.js'),disposers=[];let handler
 writeFileSync(db,'orphan database must not be overwritten');const old=readFileSync(file),orphan=readFileSync(db)
 const ctx={get(name){if(name==='dshHomePath')return ()=>root},webServer:{register(s){handler=s.handler;return ()=>{}}},effect(fn){disposers.push(fn())}}
 try{
  apply(ctx,{});assert.equal(typeof handler,'function')
  const base={socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost:3322'}},peer={principal:{kind:'owner'}},res=()=>({status:0,body:'',writeHead(status){this.status=status},end(body){this.body=String(body)}})
  const call=async(method,path,who=peer,extra={})=>{const out=res();await handler({...base,...extra,method,url:'/api/bili-duty/'+path},out,who);return out}
  let out=await call('GET','status');assert.equal(out.status,200);assert.equal(JSON.parse(out.body).episodicBlocked,true);assert.equal(JSON.parse(out.body).episodicMigration.state,'blocked');assert.doesNotMatch(out.body,/原库仍可用|orphan database/)
  out=await call('GET','manage');assert.equal(out.status,200);assert.match(out.body,/权威状态待核验/);assert.doesNotMatch(out.body,/orphan database/)
  out=await call('GET','status',{principal:{kind:'guest'}});assert.equal(out.status,403)
  out=await call('GET','status',peer,{socket:{remoteAddress:'192.0.2.1'}});assert.equal(out.status,403)
  out=await call('POST','runtime-controls');assert.equal(out.status,423)
  assert.deepEqual(readFileSync(file),old);assert.deepEqual(readFileSync(db),orphan)
 }finally{for(const dispose of disposers.reverse())dispose?.()}
})

test('actual production Host apply automatically migrates legacy without CLI, reports real counts in authenticated routes',native,async t=>{
 const {root,file,db}=fixture(t),{apply}=await import('../index.js'),disposers=[],logs=[];let handler
 const {__test}=await import('../lib/life-memory-gateway.mjs'),{prepareGeneralExperience}=await import('../lib/life-general-experience.mjs')
 const now=Date.now(),row=__test.asEpisode(prepareGeneralExperience({memoryKind:'learning',eventId:'host-auto',semanticSummary:'我整理了一份学习笔记，计划明天继续练习。',importance:.55,at:now,accountTag:'a'.repeat(16)}),now)
 const original={version:1,episodes:[row],archiveKeys:[],updatedAt:now};writeFileSync(file,JSON.stringify(original))
 const ctx={get(name){if(name==='dshHomePath')return ()=>root},agents:{list:()=>[]},logger:{info:s=>logs.push(s),warn:s=>logs.push(s)},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(s){handler=s.handler;return {dispose(){}}}},effect(fn){const result=fn();if(typeof result==='function')disposers.push(result);else if(result?.dispose)disposers.push(()=>result.dispose());return result},settings:{describe(){return []}}}
 try{
  apply(ctx,{masterEnabled:false});assert.ok(existsSync(db));assert.equal(JSON.parse(readFileSync(file,'utf8')).format,'dafeiyu-episodic-sqlite');assert.ok(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.some(x=>x.id===row.id));assert.ok(logs.some(x=>x.includes('人生记忆迁移：切换完成')))
  for(const path of ['status?view=settings','runtime-controls']){
   const out={status:0,body:'',writeHead(status){this.status=status},end(body){this.body=String(body)}}
   await handler({method:'GET',url:'/api/bili-duty/'+path,socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost:3322',origin:'http://localhost:3322'}},out,{principal:{kind:'owner'}})
   assert.equal(out.status,200,out.body);const r=JSON.parse(out.body).episodicMigration;assert.equal(r.state,'migrated');assert.equal(r.verifiedEpisodes,1);assert.equal(r.verifiedPackedRows,1);assert.doesNotMatch(JSON.stringify(r),/学习笔记|rescue/)
  }
 }finally{for(const dispose of disposers.reverse())try{await dispose?.()}catch{}}
})

test('latest logical backup after migration preserves new records and current metadata when restored to legacy format; not a direct downgrade',native,async t=>{
 const {parent,root,file,db}=fixture(t),backupFile=join(parent,'latest-memory.json')
 const {createLifeMemoryBackup,inspectLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableMemoryRollback}=await import('../lib/cold-state-snapshot.mjs')
 const {createAuthoritativeEpisodicStorage}=await import('../lib/episodic-authority.mjs')
 const {readEpisodicSnapshot}=await import('../lib/episodic-snapshot.mjs')
 writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id:'11111111-1111-4111-8111-111111111111',createdAt:1000}))
 const old={version:1,episodes:[{id:'ep-old',kind:'watch',stage:'clear',text:'迁移前经历',at:1772450000000}],archiveKeys:[],updatedAt:1772450001000}
 writeFileSync(file,JSON.stringify(old));assert.equal(offline('migrate',root).prepared,true);assert.equal(activatePrepared(root).published,true)
 // Old JSON readers must not mistake the locator for a valid empty library.
 assert.throws(()=>readEpisodicSnapshot(file),/版本不兼容/)
 const current={...old,episodes:[{...old.episodes[0],id:'ep-new',text:'迁移后新增经历',at:1772450002000}],archiveKeys:['forgotten-old'],updatedAt:1772450003000}
 const store=createAuthoritativeEpisodicStorage(file);store.replace(current)
 const backup=createLifeMemoryBackup(root);assert.equal(inspectLifeMemoryBackup(backup).integrity,'sha256-verified');assert.deepEqual(JSON.parse(backup.files['life-memory/episodic.json']),current)
 writeFileSync(backupFile,JSON.stringify(backup));const original=readFileSync(db)
 const result=restorePortableMemoryRollback({root,memory:backupFile,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})})
 assert.equal(result.restored,true);assert.deepEqual(readEpisodicSnapshot(file).snapshot,current);assert.equal(existsSync(db),false)
 assert.deepEqual(readFileSync(join(result.safeguardPaths[0],'life-memory',EPISODIC_SQLITE_FILE)),original)
})

test('native migration notification mounts effects, resets state and retains copy, dismiss and rescue behavior',async()=>{
 const source=readFileSync(new URL('../client.js',import.meta.url),'utf8'),start=source.indexOf('    function EpisodicMigrationStatus('),end=source.indexOf('    function ToggleRow(',start)
 assert.ok(start>=0&&end>start)
 const make=new Function('React','h','navigator',source.slice(start,end)+'\nreturn EpisodicMigrationStatus')
 const h=(tag,props,...children)=>({tag,props,children})
 const state=[],deps=[];let hook=0,effect=0,effects=[],dirty=false,clipboard='',rejectCopy=false
 const React={useState(initial){const i=hook++;if(!(i in state))state[i]=initial;return [state[i],v=>{if(!Object.is(v,state[i])){state[i]=v;dirty=true}}]},useEffect(fn,next){const i=effect++,prev=deps[i];if(!prev||next.some((v,j)=>!Object.is(v,prev[j]))){deps[i]=next;effects.push(fn)}}}
 const component=make(React,h,{clipboard:{async writeText(value){if(rejectCopy)throw Error('clipboard unavailable');clipboard=value}}})
 // Run committed effects even when the component returns null, then re-render
 // state changes. The old fixture skipped effects and missed the page crash.
 const render=(receipt,unavailable=false)=>{let result;for(let n=0;n<5;n++){hook=effect=0;effects=[];dirty=false;result=component({receipt,unavailable});for(const fn of effects)fn();if(!dirty)return result}throw Error('unsettled migration component')}
 const ready={state:'ready',title:'人生记忆使用 SQLite'},success={state:'migrated',title:'迁移成功',verifiedEpisodes:3200,verifiedPackedRows:3143}
 assert.equal(render(undefined),null);assert.equal(render(ready),null);assert.equal(render(ready,true),null)
 const panel=render(success);assert.ok(panel);assert.ok(JSON.stringify(panel).includes('3200 条经历'));const close=panel.children[0].children[1];assert.equal(close.props['aria-label'],'关闭迁移成功提示');close.props.onClick();assert.equal(render(success),null)
 const find=(node,predicate)=>{if(!node||typeof node!=='object')return undefined;if(predicate(node))return node;for(const child of node.children||[]){const result=find(child,predicate);if(result)return result}}
 const rescue={state:'legacy-retained',title:'失败',command:'test command',reason:'TEST'}
 const button=tree=>find(tree,n=>n.tag==='button'&&n.children.includes('复制状态检查命令'))
 let result=render(rescue);assert.ok(result);assert.equal(result.children[0].children[1],null);assert.ok(JSON.stringify(result).includes('查看失败原因与停机救援'))
 await button(result).props.onClick();assert.equal(clipboard,rescue.command);assert.ok(JSON.stringify(render(rescue)).includes('已复制'))
 rejectCopy=true;await button(render(rescue)).props.onClick();assert.ok(JSON.stringify(render(rescue)).includes('复制失败，请手动选择命令'))
 const blocked={...rescue,state:'blocked',command:'other command'};result=render(blocked);assert.ok(result);assert.ok(!JSON.stringify(result).includes('复制失败'));assert.ok(button(result))
 assert.equal(button(render(blocked,true)),undefined);assert.ok(render(success),'a new success receipt resets dismissal')
})

test('offline status verifies actual closed SQLite content without modifying authority or repairing a damaged database',native,t=>{
 const {root,file,db}=fixture(t)
 assert.equal(offline('migrate',root).prepared,true);assert.equal(activatePrepared(root).published,true)
 const locator=readFileSync(file),original=readFileSync(db)
 assert.equal(offline('status',root).authority,'sqlite');assert.deepEqual(readFileSync(db),original)
 // A regular file at the right path is not proof of a valid database.
 writeFileSync(db,'broken database bytes');const damaged=readFileSync(db)
 assert.throws(()=>offline('status',root));assert.deepEqual(readFileSync(file),locator);assert.deepEqual(readFileSync(db),damaged)
 assert.equal(existsSync(root+'.instance.lock'),false)
})


test('offline status checks the existing legacy Gateway observation constraints without repairing or rewriting JSON',t=>{
 const {root,file,snapshot}=fixture(t)
 const original=readFileSync(file);assert.equal(offline('status',root).authority,'json');assert.deepEqual(readFileSync(file),original)
 for(const episodes of [[{id:'duplicate'},{id:'duplicate'}],Array.from({length:EPISODIC_MAX_EPISODES+1},(_,i)=>({id:'over-'+i}))]){
  const invalid=Buffer.from(JSON.stringify({...snapshot,episodes}));writeFileSync(file,invalid)
  assert.throws(()=>offline('status',root),/视频记忆身份重复|视频观察经历总量超出上限/)
  assert.deepEqual(readFileSync(file),invalid);assert.equal(existsSync(root+'.instance.lock'),false)
 }
})

test('new installation first writes a real experience then migrates on the next boot and retains subsequent SQLite writes',native,async t=>{
 const {root,file,db}=fixture(t,{empty:true}),{createLifeMemoryGateway}=await import('../lib/life-memory-gateway.mjs'),{prepareGeneralExperience}=await import('../lib/life-general-experience.mjs')
 const now=Date.now(),accountTag='a'.repeat(16),record=(eventId,semanticSummary)=>prepareGeneralExperience({memoryKind:'learning',eventId,semanticSummary,importance:.55,at:now,accountTag})
 const first=record('first-install-learning','我曾经认真整理月亮观测笔记'),second=record('after-first-restart','我刚刚学习了木星观测方法')
 assert.ok(first&&second,'use valid reviewed summaries, not short raw messages')
 let lease,gateway
 const startup=()=>{lease=reserveDurableInstanceLease(root+'.instance.lock');return runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:lease.isCurrent,activate:true})}
 const open=()=>createLifeMemoryGateway({dataDir:root,getAccountTag:()=>accountTag,now:()=>now,logger:{warn(){}}})
 const close=()=>{gateway?.close();gateway=null;lease?.();lease=null}
 try{
  assert.equal(startup().authority,'missing');gateway=open();gateway.recordEvents([first]);const id=gateway.inspectGeneralExperience(first).id;assert.ok(id);assert.equal(existsSync(db),false);close()
  const before=readAuthoritativeEpisodicSnapshot(file).snapshot;assert.equal(before.episodes.length,1)
  const result=startup();assert.equal(result.authority,'sqlite');assert.equal(result.verifiedEpisodes,1);assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,before)
  gateway=open();assert.equal(gateway.inspectGeneralExperience(first).id,id);gateway.recordEvents([second]);const nextId=gateway.inspectGeneralExperience(second).id;assert.ok(nextId);close()
  assert.equal(startup().already,true);gateway=open();assert.equal(gateway.inspectGeneralExperience(first).id,id);assert.equal(gateway.inspectGeneralExperience(second).id,nextId)
  assert.equal(readAuthoritativeEpisodicSnapshot(file).snapshot.episodes.length,2)
 }finally{close()}
})


test('actual Host applies approved one-time owner polling upgrade, and preserves stored legacy 60 seconds without failing activation',async t=>{
 const {root}=fixture(t),{apply}=await import('../index.js'),configFile=join(root,'config.json')
 writeFileSync(configFile,JSON.stringify({dmOwnerPollSeconds:59,dmOwnerActivePollSeconds:30,_ownerPollDefault80:1,_set:['dmOwnerPollSeconds'],masterEnabled:false}))
 const launch=async()=>{const disposers=[];const ctx={get(name){if(name==='dshHomePath')return ()=>root},agents:{list:()=>[]},logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(){return {dispose(){}}}},effect(fn){const result=fn();if(typeof result==='function')disposers.push(result);else if(result?.dispose)disposers.push(()=>result.dispose());return result},settings:{describe(){return []}}};try{apply(ctx,{masterEnabled:false});return JSON.parse(readFileSync(configFile,'utf8'))}finally{for(const dispose of disposers.reverse())try{await dispose?.()}catch{}}}
 const first=await launch();assert.equal(first.dmOwnerPollSeconds,120);assert.equal(first.dmOwnerActivePollSeconds,30);assert.equal(first._ownerPollDefault120,1);assert.ok(first._set.includes('dmOwnerPollSeconds'));assert.ok(!first._set.includes('dmOwnerActivePollSeconds'))
 writeFileSync(configFile,JSON.stringify({...first,dmOwnerPollSeconds:60,dmOwnerActivePollSeconds:60}));const later=await launch();assert.equal(later.dmOwnerPollSeconds,60);assert.equal(later.dmOwnerActivePollSeconds,60);assert.equal(later._ownerPollDefault120,1)
})


test('cold rollback reads forgetting from SQLite authority and preserves it through the next cutover',native,async t=>{
 const {parent,root,file}=fixture(t),backupFile=join(parent,'older.json')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs'),{restorePortableMemoryRollback}=await import('../lib/cold-state-snapshot.mjs'),{createAuthoritativeEpisodicStorage}=await import('../lib/episodic-authority.mjs')
 writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id:'11111111-1111-4111-8111-111111111111',createdAt:1000}))
 const id='e-111111111111111111',old={version:1,episodes:[{id,kind:'watch',stage:'clear',text:'old detail',at:1772450000000}],archiveKeys:[id],updatedAt:1772450001000}
 writeFileSync(file,JSON.stringify(old));writeFileSync(backupFile,JSON.stringify(createLifeMemoryBackup(root)))
 assert.equal(offline('migrate',root).prepared,true);assert.equal(activatePrepared(root).published,true)
 const current={...old,episodes:[{...old.episodes[0],stage:'forgotten',text:''}]};createAuthoritativeEpisodicStorage(file).replace(current)
 const result=restorePortableMemoryRollback({root,memory:backupFile,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})});assert.equal(result.ok,true)
 assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,current)
 assert.equal(offline('migrate',root).prepared,true);assert.equal(activatePrepared(root).published,true);assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,current)
})

// The real host must pause before even a valid legacy episodic source is
// migrated when another committed core data protocol is unsupported.
for(const [label,path,content] of [
 ['向量索引','embedding-memory-index/manifest.json','{"schema":3}'],
 ['向量索引','embedding-memory-index/manifest.json','{"schema":2,"database":"vectors-v3.sqlite3"}'],
 ['向量索引','embedding-memory-index/vectors-v3.sqlite3','unrecognized derived store'],
 ['情绪状态','life-memory/emotional-state.json','{"version":3,"current":{},"history":[]}'],
 ['自主活动与想法','life-opportunities/aaaaaaaaaaaaaaaa.json','{"version":4,"decisions":[]}'],
 ['人生经历待结算记录','life-memory/event-outbox.json','{"schema":2,"pending":[],"complete":[]}'],
 ['主 Session 记忆桥','main-session-memory.json','\u0000\u0000\u0000'],
 ['主 Session 记忆桥','main-session-memory.json','{"version":2,"queue":[],"history":[]}'],
])test('actual Host blocks incompatible '+label+' before migrating existing memory: '+path+' '+content.length,async t=>{
 const {root,file,db}=fixture(t),{apply}=await import('../index.js'),disposers=[];let handler
 const blockedFile=join(root,path);mkdirSync(dirname(blockedFile),{recursive:true});writeFileSync(blockedFile,content)
 const before=readFileSync(file),blockedBefore=readFileSync(blockedFile)
 const ctx={get(name){if(name==='dshHomePath')return ()=>root},webServer:{register(s){handler=s.handler;return ()=>{}}},effect(fn){disposers.push(fn())}}
 try{
  apply(ctx,{});assert.equal(typeof handler,'function')
  const call=async(method,path)=>{const out={status:0,body:'',writeHead(status){this.status=status},end(body){this.body=String(body)}};await handler({method,url:'/api/bili-duty/'+path,socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost:3322'}},out,{principal:{kind:'owner'}});return out}
  const status=await call('GET','status');assert.equal(status.status,200);assert.equal(JSON.parse(status.body).instanceBlocked,true);assert.ok(JSON.parse(status.body).error.includes(label));assert.equal((await call('POST','runtime-controls')).status,423)
  assert.deepEqual(readFileSync(file),before);assert.deepEqual(readFileSync(blockedFile),blockedBefore);assert.equal(existsSync(db),false);assert.equal(existsSync(join(root,'config.json')),false)
 }finally{for(const dispose of disposers.reverse())await dispose?.()}
})

// A compatible format number does not prove the authority fits this build.
// Exercise both the legacy-retained path and the actual Host's stop gate.
test('startup refuses same-schema legacy count overflow and duplicate identities instead of treating them as usable JSON',t=>{
 const {root,file,db,journal,snapshot}=fixture(t),instance=boot(t,root)
 for(const episodes of [Array.from({length:EPISODIC_MAX_EPISODES+1},(_,i)=>({id:'overflow-'+i})),[{id:'same'},{id:'same'}]]){
  const raw=Buffer.from(JSON.stringify({...snapshot,episodes}));assert.ok(raw.length<EPISODIC_MAX_FILE_BYTES);writeFileSync(file,raw)
  for(const activate of [true,false])assert.throws(()=>runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:instance.isCurrent,activate}),/视频观察经历总量超出上限|视频记忆身份重复/)
  assert.deepEqual(readFileSync(file),raw);assert.equal(existsSync(db),false);assert.equal(existsSync(journal),false)
 }
})
test('compact legacy bytes within the limit but canonical envelope over it cannot start or report a usable offline source',t=>{
 const {root,file,db,journal,snapshot}=fixture(t),payload={...snapshot,episodes:[{id:'valid'}],probe:''}
 payload.probe='x'.repeat(EPISODIC_MAX_FILE_BYTES-Buffer.byteLength(JSON.stringify(payload)))
 const raw=Buffer.from(JSON.stringify(payload));assert.equal(raw.length,EPISODIC_MAX_FILE_BYTES);assert.ok(Buffer.byteLength(JSON.stringify(payload,null,2)+'\n')>EPISODIC_MAX_FILE_BYTES);writeFileSync(file,raw)
 assert.throws(()=>offline('status',root),/活体记忆写入超出既有文件上限/)
 const instance=boot(t,root)
 assert.throws(()=>runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:instance.isCurrent,activate:true}),/活体记忆写入超出既有文件上限/)
 assert.deepEqual(readFileSync(file),raw);assert.equal(existsSync(db),false);assert.equal(existsSync(journal),false)
})
test('compatible legacy source still continues on a known candidate construction failure',t=>{
 const {root,file,db,journal,snapshot}=fixture(t),instance=boot(t,root),raw=Buffer.from(JSON.stringify({...snapshot,episodes:[{id:'valid'}]}))
 writeFileSync(file,raw);const result=runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:instance.isCurrent,activate:true},{buildCandidate(){throw Error('test candidate failure')}})
 assert.equal(result.ok,false);assert.equal(result.authority,'json');assert.equal(result.published,false);assert.deepEqual(readFileSync(file),raw);assert.equal(existsSync(db),false);assert.equal(existsSync(journal),false)
})
test('actual Host refuses a same-schema legacy snapshot over current count before business initialization',async t=>{
 const {root,file,db,snapshot}=fixture(t),{apply}=await import('../index.js'),disposers=[];let handler
 const raw=Buffer.from(JSON.stringify({...snapshot,episodes:Array.from({length:EPISODIC_MAX_EPISODES+1},(_,i)=>({id:'overflow-'+i}))}));writeFileSync(file,raw)
 const ctx={get(name){if(name==='dshHomePath')return ()=>root},webServer:{register(s){handler=s.handler;return ()=>{}}},effect(fn){disposers.push(fn())}}
 try{
  apply(ctx,{});assert.equal(typeof handler,'function')
  const call=async(method,path)=>{const out={status:0,body:'',writeHead(status){this.status=status},end(body){this.body=String(body)}};await handler({method,url:'/api/bili-duty/'+path,socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost:3322'}},out,{principal:{kind:'owner'}});return out}
  const status=await call('GET','status');assert.equal(status.status,200);assert.equal(JSON.parse(status.body).episodicBlocked,true);assert.equal(JSON.parse(status.body).episodicMigration.state,'blocked');assert.equal((await call('POST','runtime-controls')).status,423)
  assert.deepEqual(readFileSync(file),raw);assert.equal(existsSync(db),false);assert.equal(existsSync(join(root,'config.json')),false)
 }finally{for(const dispose of disposers.reverse())await dispose?.()}
})
