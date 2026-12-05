import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync,readdirSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {createLifeMemoryBackup} from '../lib/data-backup.mjs'
import {assertOfflineImageClear,coldRestoreFencePath} from '../lib/cold-restore-fence.mjs'
import {buildEpisodicMigrationCandidate,EPISODIC_SQLITE_FILE,EPISODIC_CUTOVER_FILE} from '../lib/episodic-sqlite-migration.mjs'
import {migrateEpisodicAuthority,recoverEpisodicCutover} from '../lib/episodic-cutover.mjs'
import {readAuthoritativeEpisodicSnapshot} from '../lib/episodic-authority.mjs'
import {migrateDomainOffline} from '../lib/storage-layout.mjs'
let DatabaseSync;try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{}
const nativeOnly={skip:DatabaseSync?false:'当前宿主未提供 SQLite；旧库和备用预检另有覆盖'}
const now=1700000000000,tag='a'.repeat(16),options=root=>({dataDir:root,checkExclusive:()=>true})
function fixture(t){
 const parent=mkdtempSync(join(tmpdir(),'episodic-cutover-'));t.after(()=>rmSync(parent,{recursive:true,force:true}))
 const root=join(parent,'core'),file=join(root,'life-memory','episodic.json')
 mkdirSync(root)
 const gateway=createLifeMemoryGateway({dataDir:root,now:()=>now,getAccountTag:()=>tag})
 try{gateway.recordEvents([prepareGeneralExperience({memoryKind:'learning',eventId:'before',semanticSummary:'我以前认真整理过月亮观测笔记',importance:.5,at:now,accountTag:tag})])}finally{gateway.close()}
 return {parent,root,file,db:join(dirname(file),EPISODIC_SQLITE_FILE),journal:join(dirname(file),EPISODIC_CUTOVER_FILE),original:readFileSync(file)}
}
function open(root){return createLifeMemoryGateway({dataDir:root,now:()=>now,getAccountTag:()=>tag})}
test('journaled migration publishes actual SQLite authority only after preserving exact original and complete verification',nativeOnly,t=>{
 const {root,file,db,journal,original}=fixture(t)
 const result=migrateEpisodicAuthority(options(root))
 assert.equal(result.ok,true);assert.equal(result.published,true);assert.equal(result.backend,'node:sqlite');assert.equal(existsSync(journal),false)
 assert.deepEqual(readFileSync(join(result.rescue,'episodic.json')),original);assert.throws(()=>assertOfflineImageClear(result.rescue),/禁止激活/)
 assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,JSON.parse(original));assert.ok(existsSync(db))
 const gateway=open(root);try{const event=prepareGeneralExperience({memoryKind:'learning',eventId:'after',semanticSummary:'我刚刚认真学习了木星观测方法并整理新的笔记',importance:.6,at:now,accountTag:tag});assert.ok(event);assert.equal(gateway.recordEvents([event]).added,1);assert.equal(gateway.inspectGeneralExperience(event)?.sameSummary,true)}finally{gateway.close()}
 assert.equal(migrateEpisodicAuthority(options(root)).already,true);assert.equal(JSON.parse(createLifeMemoryBackup(root).files['life-memory/episodic.json']).episodes.length,2)
 assert.deepEqual(readFileSync(join(result.rescue,'episodic.json')),original)
})
test('actual Python importer is tried in a fresh candidate after native failure, not a second writable authority',nativeOnly,t=>{
 const {root,file,original}=fixture(t),pythonExecutable=process.env.PYTHON||'python'
 const result=migrateEpisodicAuthority({...options(root),pythonExecutable},{buildCandidate:(snapshot,scratch,opts)=>buildEpisodicMigrationCandidate(snapshot,scratch,opts,{probeNative(_source,path){writeFileSync(path,'incomplete native candidate');throw Error('native import failure')}})})
 assert.equal(result.published,true);assert.equal(result.backend,'python:sqlite3');assert.equal(result.primaryFailed,true);assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,JSON.parse(original))
})
test('both importers failing or candidate runtime unavailable leaves the original usable, without a publication journal',t=>{
 const {root,file,db,journal,original}=fixture(t)
 const failed=migrateEpisodicAuthority({...options(root),pythonExecutable:join(root,'missing-python')},{buildCandidate:(snapshot,scratch,opts)=>buildEpisodicMigrationCandidate(snapshot,scratch,opts,{probeNative(){throw Error('native import unavailable')}})})
 assert.equal(failed.ok,false);assert.equal(failed.published,false);assert.deepEqual(readFileSync(file),original);assert.equal(existsSync(db),false);assert.equal(existsSync(journal),false)
 const runtime=migrateEpisodicAuthority({...options(root),engine:'python',pythonExecutable:process.env.PYTHON||'python'},{buildCandidate:(snapshot,scratch,opts)=>buildEpisodicMigrationCandidate(snapshot,scratch,opts,{probeRuntime(){return false}})})
 assert.equal(runtime.ok,false);assert.equal(runtime.reason,'SQLITE_RUNTIME_UNAVAILABLE');assert.deepEqual(readFileSync(file),original)
 const g=open(root);g.close()
})
for(const stage of ['journal','database','locator'])test('real process exits at '+stage+'; recovery follows committed authority, not the presence of a candidate DB',nativeOnly,t=>{
 const {root,file,db,journal,original}=fixture(t)
 const source=`import {migrateEpisodicAuthority} from ${JSON.stringify(new URL('../lib/episodic-cutover.mjs',import.meta.url).href)};migrateEpisodicAuthority({dataDir:process.argv[1],checkExclusive:()=>true},{checkpoint(stage){if(stage===process.argv[2])process.exit(27)}})`
 const child=spawnSync(process.execPath,['--input-type=module','-e',source,root,stage],{encoding:'utf8'});assert.equal(child.status,27,child.stderr)
 assert.equal(existsSync(journal),true);assert.throws(()=>readAuthoritativeEpisodicSnapshot(file),/尚未结算/)
 const recovered=recoverEpisodicCutover(options(root));assert.equal(recovered.published,stage==='locator');assert.equal(existsSync(journal),false)
 if(stage==='locator'){assert.equal(existsSync(db),true);assert.deepEqual(readAuthoritativeEpisodicSnapshot(file).snapshot,JSON.parse(original))}
 else{assert.equal(existsSync(db),false);assert.deepEqual(readFileSync(file),original)}
 const g=open(root);g.close()
})
test('an unexpectedly modified published candidate is frozen rather than deleted or replaced with stale JSON',nativeOnly,t=>{
 const {root,file,db,journal,original}=fixture(t)
 assert.throws(()=>migrateEpisodicAuthority(options(root),{checkpoint(stage){if(stage==='database'){writeFileSync(db,'unexpected contents');throw Error('cutover interrupted')}}}),{code:'CUTOVER_DATABASE_CHANGED'})
 assert.equal(existsSync(journal),true);assert.equal(readFileSync(db,'utf8'),'unexpected contents');assert.deepEqual(readFileSync(file),original)
 assert.throws(()=>readAuthoritativeEpisodicSnapshot(file),/尚未结算/)
})
test('existing split layout migrates only the actual current memory partition',nativeOnly,t=>{
 const {parent,root,file,original}=fixture(t),target=join(parent,'memory')
 migrateDomainOffline({root,domain:'memory',target,confirmedStopped:true})
 const result=migrateEpisodicAuthority(options(root));assert.equal(result.published,true);assert.ok(result.rescue.startsWith(target+'.rescue-'))
 const live=join(target,'life-memory','episodic.json');assert.deepEqual(readAuthoritativeEpisodicSnapshot(live).snapshot,JSON.parse(original));assert.deepEqual(readFileSync(file),original)
})
test('unsettled detail transaction, lost exclusive reservation and cold recovery fences refuse publication',t=>{
 const {root,file,db,journal,original}=fixture(t),s=JSON.parse(original);s.pendingVisualDetails=[{id:'pending'}];writeFileSync(file,JSON.stringify(s))
 assert.equal(migrateEpisodicAuthority(options(root)).reason,'PENDING_VISUAL_DETAILS');assert.equal(existsSync(db),false);assert.equal(existsSync(journal),false)
 writeFileSync(file,original);assert.throws(()=>migrateEpisodicAuthority({dataDir:root,checkExclusive:()=>false}),{code:'CUTOVER_EXCLUSIVE_LOST'})
 const fence=coldRestoreFencePath(root);writeFileSync(fence,'{}');assert.throws(()=>migrateEpisodicAuthority(options(root)),/冷恢复事务/);rmSync(fence)
 assert.deepEqual(readFileSync(file),original)
})
