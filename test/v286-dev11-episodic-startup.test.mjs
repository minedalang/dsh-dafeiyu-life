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
