import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {coldRestoreFencePath,OFFLINE_RESCUE_MARKER} from '../lib/cold-restore-fence.mjs'
import {withDurableFileLock} from '../lib/durable-file-lock.mjs'
import {migrateDomainOffline} from '../lib/storage-layout.mjs'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createCandidateEpisodicStore,probeEpisodicMigration} from '../lib/episodic-sqlite-migration.mjs'
let DatabaseSync;try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{}
const nativeOnly={skip:DatabaseSync?false:'当前 Node 未提供 node:sqlite；备用引擎另有真实测试'}
const id=key=>'e-'+createHash('sha256').update(key).digest('hex').slice(0,18)
const row=(key,extra={})=>({id:id(key),kind:'experience',stage:'clear',text:'曾经的经历 🌱',at:1700000000000,accountTag:'a'.repeat(16),visibility:'private-session',...extra})
const childKey='video-explore:child',rootKey='video-explore:root',visualMemo={source:'decoded-public-video',frameCount:2},readEvidenceKinds=['visual-model-observation']
const fixture=()=>({version:1,episodes:[row('one'),row('two',{stage:'forgotten',text:''}),row(rootKey,{key:rootKey,kind:'watch',bvid:'BV1234567890',visualMemo,readEvidenceKinds,visualObservations:[{id:id(childKey),key:childKey,at:1700000000001,stage:'clear',text:'画面子证据',visualMemo,readEvidenceKinds}]})],archiveKeys:['old'],associations:[{ends:[id('one'),id(rootKey)]}],pendingVisualDetails:[{id:'pending'}],migrated:true,updatedAt:1700000000000,extension:{future:'保留'}})
function isolated(t){const root=mkdtempSync(join(tmpdir(),'episodic-sqlite-'));t.after(()=>rmSync(root,{recursive:true,force:true}));mkdirSync(join(root,'life-memory'));const file=join(root,'life-memory','episodic.json');writeFileSync(file,JSON.stringify(fixture(),null,2)+'\n');return {root,file}}
test('candidate file survives reopen, preserves every field and nested observation, updates only changed rows',nativeOnly,t=>{
 const {root}=isolated(t),path=join(root,'candidate.sqlite3'),original=fixture();let db=new DatabaseSync(path)
 try{const store=createCandidateEpisodicStore(db);assert.deepEqual(store.replace(original),{changed:3,removed:0,count:4});assert.deepEqual(store.read(),original)}finally{db.close()}
 db=new DatabaseSync(path);try{const store=createCandidateEpisodicStore(db);assert.deepEqual(store.read(),original);assert.deepEqual(store.replace(original),{changed:0,removed:0,count:4});const faded=structuredClone(original);faded.episodes[0].text='已模糊';faded.episodes[0].stage='fuzzy';assert.deepEqual(store.replace(faded),{changed:1,removed:0,count:4});assert.deepEqual(store.read(),faded);const trimmed=structuredClone(faded);trimmed.episodes.pop();assert.deepEqual(store.replace(trimmed),{changed:0,removed:1,count:2});assert.deepEqual(store.read(),trimmed)}finally{db.close()}
})
test('exception before commit rolls back both metadata and row mutations',nativeOnly,t=>{
 const {root}=isolated(t),path=join(root,'candidate.sqlite3'),original=fixture(),db=new DatabaseSync(path)
 try{const store=createCandidateEpisodicStore(db);store.replace(original);const next=structuredClone(original);next.episodes.shift();next.archiveKeys.push('new');assert.throws(()=>store.replace(next,{beforeCommit(){throw Error('injected interruption')}}),/injected/);assert.deepEqual(store.read(),original)}finally{db.close()}
 const reopened=new DatabaseSync(path);try{assert.deepEqual(createCandidateEpisodicStore(reopened).read(),original)}finally{reopened.close()}
})
test('native preflight preserves original bytes and creates no persistent database',nativeOnly,t=>{
 const {root,file}=isolated(t),original=readFileSync(file);const result=probeEpisodicMigration({dataDir:root});assert.deepEqual(result,{ok:true,backend:'node:sqlite',primaryFailed:false,packedRows:3,episodes:4,authority:'json',published:false});assert.deepEqual(readFileSync(file),original);assert.equal(existsSync(file+'.lock'),false)
})
test('real Python sqlite fallback after simulated native error, both failures retain JSON',t=>{
 const {root,file}=isolated(t),original=readFileSync(file),pythonExecutable=process.env.PYTHON||'python';const unavailable=()=>{throw Error('native unavailable')}
 const fallback=probeEpisodicMigration({dataDir:root,pythonExecutable},{probeNative:unavailable});assert.equal(fallback.backend,'python:sqlite3');assert.equal(fallback.primaryFailed,true);assert.equal(fallback.published,false)
 const failed=probeEpisodicMigration({dataDir:root,pythonExecutable:join(root,'missing-python')},{probeNative:unavailable});assert.equal(failed.ok,false);assert.equal(failed.authority,'json');assert.deepEqual(readFileSync(file),original)
})
test('corrupt source and duplicate identity rejected before either engine',t=>{
 const {root,file}=isolated(t),snapshot=fixture();snapshot.episodes.push(snapshot.episodes[0]);writeFileSync(file,JSON.stringify(snapshot));const nope=()=>assert.fail('invalid input reached engine');assert.throws(()=>probeEpisodicMigration({dataDir:root,pythonExecutable:'python'},{probeNative:nope,probePython:nope}),/重复/);assert.equal(existsSync(file+'.lock'),false)
})
test('manual CLI produces only preflight summary, never switches authority',nativeOnly,t=>{
 const {root,file}=isolated(t),original=readFileSync(file);const child=spawnSync(process.execPath,['tools/probe-memory-migration.mjs','--root',root],{encoding:'utf8'});assert.equal(child.status,0,child.stderr);const result=JSON.parse(child.stdout);assert.equal(result.published,false);assert.equal(result.episodes,4);assert.ok(!child.stdout.includes('曾经'));assert.deepEqual(readFileSync(file),original)
})

test('a real child process dies before commit; reopening preserves the last committed snapshot',nativeOnly,t=>{
 const {root,file}=isolated(t),path=join(root,'crash.sqlite3'),original=fixture(),db=new DatabaseSync(path)
 try{createCandidateEpisodicStore(db).replace(original)}finally{db.close()}
 const src=`import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import {createCandidateEpisodicStore} from ${JSON.stringify(new URL('../lib/episodic-sqlite-migration.mjs',import.meta.url).href)};const db=new DatabaseSync(process.argv[1]);const next=JSON.parse(readFileSync(process.argv[2],'utf8'));next.episodes=[];next.archiveKeys=[];createCandidateEpisodicStore(db).replace(next,{beforeCommit(){process.exit(17)}});`
 const child=spawnSync(process.execPath,['--input-type=module','-e',src,path,file],{encoding:'utf8'});assert.equal(child.status,17,child.stderr)
 const recovered=new DatabaseSync(path);try{assert.deepEqual(createCandidateEpisodicStore(recovered).read(),original);assert.equal(recovered.prepare('PRAGMA integrity_check').get().integrity_check,'ok')}finally{recovered.close()}
})
test('busy original store never falls back to an unlocked import',t=>{
 const {root,file}=isolated(t),original=readFileSync(file),nope=()=>assert.fail('busy source reached engine')
 withDurableFileLock(file+'.lock',()=>assert.throws(()=>probeEpisodicMigration({dataDir:root,pythonExecutable:'python'},{probeNative:nope,probePython:nope}),{code:'LEDGER_BUSY'}));assert.deepEqual(readFileSync(file),original)
})
test('3200-record legacy snapshot round trips in a persistent database, changing a single row does not rewrite the other rows',nativeOnly,t=>{
 const {root}=isolated(t),original={version:1,episodes:Array.from({length:3200},(_,i)=>row('capacity-'+i)),archiveKeys:[]},db=new DatabaseSync(join(root,'capacity.sqlite3'))
 try{const store=createCandidateEpisodicStore(db);assert.equal(store.replace(original).count,3200);assert.deepEqual(store.read(),original);original.episodes[100].stage='fuzzy';original.episodes[100].text='淡化';assert.deepEqual(store.replace(original),{changed:1,removed:0,count:3200});assert.deepEqual(store.read(),original)}finally{db.close()}
})

test('disk preflight and native failure followed by real Python disk validation clean up only their scratch files',t=>{
 const {root,file}=isolated(t),original=readFileSync(file),pythonExecutable=process.env.PYTHON||'python'
 const {ok,diskValidated}=probeEpisodicMigration({dataDir:root,engine:'python',pythonExecutable,disk:true});assert.equal(ok,true);assert.equal(diskValidated,true)
 if(DatabaseSync){const native=probeEpisodicMigration({dataDir:root,engine:'native',disk:true});assert.equal(native.ok,true);assert.equal(native.diskValidated,true)}
 const fallback=probeEpisodicMigration({dataDir:root,pythonExecutable,disk:true},{probeNative(_snapshot,path){writeFileSync(path,'bad incomplete native candidate');throw Error('IO failure')}});assert.equal(fallback.backend,'python:sqlite3');assert.equal(fallback.diskValidated,true)
 assert.deepEqual(readdirSync(join(root,'life-memory')),['episodic.json']);assert.deepEqual(readFileSync(file),original)
})

test('real split storage resolves the current memory file, not the retained legacy directory',t=>{
 const parent=mkdtempSync(join(tmpdir(),'episodic-split-'));t.after(()=>rmSync(parent,{recursive:true,force:true}));const root=join(parent,'core'),target=join(parent,'memory');mkdirSync(join(root,'life-memory'),{recursive:true});const legacy=join(root,'life-memory','episodic.json');writeFileSync(legacy,JSON.stringify(fixture()));
 migrateDomainOffline({root,domain:'memory',target,confirmedStopped:true});const active=join(target,'life-memory','episodic.json'),latest=fixture();latest.episodes.pop();writeFileSync(active,JSON.stringify(latest));const result=probeEpisodicMigration({dataDir:root,engine:'python',pythonExecutable:process.env.PYTHON||'python',disk:true});assert.equal(result.ok,true);assert.equal(result.episodes,2);assert.equal(JSON.parse(readFileSync(legacy)).episodes.length,3);assert.deepEqual(readdirSync(join(target,'life-memory')),['episodic.json']);
 rmSync(target,{recursive:true,force:true});assert.throws(()=>probeEpisodicMigration({dataDir:root,engine:'python',pythonExecutable:process.env.PYTHON||'python'}),/不存在|身份|缺失/);assert.equal(JSON.parse(readFileSync(legacy)).episodes.length,3)
})

import {openCandidateEpisodicStorage} from '../lib/episodic-sqlite-migration.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'

test('actual Gateway and Outbox operate on isolated populated SQLite candidate, with no legacy fallback',nativeOnly,async t=>{
 const {root,file}=isolated(t),dbPath=join(root,'candidate.sqlite3'),start=1700000000000,tag='a'.repeat(16)
 writeFileSync(file,JSON.stringify({version:1,episodes:[],archiveKeys:[],updatedAt:0,migrated:false}))
 let legacyBytes
 let clock=start,scope=tag,gateway,coordinator
 const open=(candidate=true)=>{
  gateway=createLifeMemoryGateway({dataDir:root,now:()=>clock,getAccountTag:()=>scope,...(candidate?{episodicStorage:openCandidateEpisodicStorage(dbPath)}:{}),logger:{warn(){}}})
  coordinator=createLifeMemoryCoordinator({dataDir:root,now:()=>clock,getAccountTag:()=>scope,memoryGateway:gateway,lifeReflection:{addEvents:()=>assert.fail('private experiences are not public reflection')},logger:{warn(){}}})
 }
 const close=()=>{coordinator?.stop();gateway?.close();coordinator=null;gateway=null}
 try{
  open(false);const oldInput={memoryKind:'learning',eventId:'legacy-source',semanticSummary:'从前我认真整理过关于月亮的观测记录',importance:.5,at:start}
  const old=await coordinator.recordExperience(oldInput);assert.equal(old.ok,true);const oldId=old.experienceReceipt.episode.id;close();legacyBytes=readFileSync(file)
  const seed=new DatabaseSync(dbPath);try{createCandidateEpisodicStore(seed).replace(JSON.parse(legacyBytes))}finally{seed.close()}
  open();assert.equal(gateway.inspectGeneralExperience(prepareGeneralExperience({...oldInput,accountTag:tag})).id,oldId);assert.equal((await coordinator.recordExperience(oldInput)).duplicate,true)
  const input={memoryKind:'learning',eventId:'candidate-source',semanticSummary:'我认真学习了星空观测并整理新的方法',importance:.6,emotionImprint:.5,at:start}
  const result=await coordinator.recordExperience(input);assert.equal(result.ok,true);assert.equal(result.experienceReceipt.episode.stage,'clear');const id=result.experienceReceipt.episode.id
  assert.equal(gateway.semanticCandidates({kinds:['experience']}).length,2);assert.deepEqual(readFileSync(file),legacyBytes)
  scope='b'.repeat(16);assert.deepEqual(gateway.semanticCandidates({kinds:['experience']}),[]);scope=tag
  close();open();assert.equal(gateway.inspectGeneralExperience(prepareGeneralExperience({...input,accountTag:tag})).id,id)
  clock=start+1000*86400000;gateway.decay();assert.deepEqual(gateway.semanticCandidates({kinds:['experience']}),[])
  assert.equal((await coordinator.recordExperience(input)).duplicate,true);assert.deepEqual(gateway.semanticCandidates({kinds:['experience']}),[])
  close();const check=new DatabaseSync(dbPath,{readOnly:true});try{const stored=JSON.parse(check.prepare('SELECT body FROM episodic_rows WHERE id=?').get(id).body);assert.equal(stored.stage,'forgotten');assert.equal(stored.text,'');assert.equal(stored.emotionImprint,undefined)}finally{check.close()}
  assert.deepEqual(readFileSync(file),legacyBytes)
  rmSync(dbPath);assert.throws(()=>openCandidateEpisodicStorage(dbPath),{code:'ENOENT'});assert.equal(existsSync(dbPath),false)
 }finally{close()}
})
test('opening an incomplete candidate must not create a missing schema or manufacture an empty memory store',nativeOnly,t=>{
 const {root}=isolated(t),path=join(root,'invalid.sqlite3');const db=new DatabaseSync(path);db.exec('CREATE TABLE unrelated (value TEXT)');db.close();const original=readFileSync(path)
 assert.throws(()=>openCandidateEpisodicStorage(path));assert.deepEqual(readFileSync(path),original)
})

test('Python disk import and actual Gateway backend readiness are reported separately',t=>{
 const {root,file}=isolated(t),original=readFileSync(file),pythonExecutable=process.env.PYTHON||'python'
 const result=probeEpisodicMigration({dataDir:root,engine:'python',pythonExecutable,disk:true})
 assert.equal(result.ok,true);assert.equal(result.runtimeValidated,Boolean(DatabaseSync));assert.equal(result.authority,'json');assert.equal(result.published,false)
 const blocked=probeEpisodicMigration({dataDir:root,engine:'python',pythonExecutable,disk:true},{probeRuntime(){throw Error('host cannot open candidate')}})
 assert.equal(blocked.diskValidated,true);assert.equal(blocked.runtimeValidated,false);assert.equal(blocked.published,false)
 assert.deepEqual(readFileSync(file),original);assert.deepEqual(readdirSync(join(root,'life-memory')),['episodic.json'])
})


test('migration preflight refuses a pending cold restore or offline rescue image before touching a candidate',t=>{
 const {root,file}=isolated(t),original=readFileSync(file),fence=coldRestoreFencePath(root),nope=()=>assert.fail('fenced source reached candidate');t.after(()=>rmSync(fence,{force:true}))
 writeFileSync(fence,'{}');assert.throws(()=>probeEpisodicMigration({dataDir:root,disk:true},{probeNative:nope}),/冷恢复事务/);rmSync(fence)
 writeFileSync(join(root,OFFLINE_RESCUE_MARKER),'{}');assert.throws(()=>probeEpisodicMigration({dataDir:root,disk:true},{probeNative:nope}),/救援资料/);assert.deepEqual(readFileSync(file),original);assert.deepEqual(readdirSync(join(root,'life-memory')),['episodic.json'])
})
test('new cold restore fence appearing during candidate verification invalidates the probe result',t=>{
 const {root,file}=isolated(t),original=readFileSync(file),fence=coldRestoreFencePath(root);t.after(()=>rmSync(fence,{force:true}))
 assert.throws(()=>probeEpisodicMigration({dataDir:root,disk:true},{probeNative(){writeFileSync(fence,'{}')},probeRuntime(){return true}}),/冷恢复事务/);assert.deepEqual(readFileSync(file),original);assert.deepEqual(readdirSync(join(root,'life-memory')),['episodic.json'])
})
test('CLI distinguishes real Python import success from unavailable Node SQLite runtime',t=>{
 const {root,file}=isolated(t),original=readFileSync(file)
 const disableFlag=process.allowedNodeEnvironmentFlags.has('--no-experimental-sqlite')?['--no-experimental-sqlite']:[]
 const child=spawnSync(process.execPath,[...disableFlag,'tools/probe-memory-migration.mjs','--root',root,'--disk','--engine','python','--python',process.env.PYTHON||'python'],{encoding:'utf8'})
 // Node versions with stable SQLite may not support this switch; the tested
 // 22.x host does. Verify actual runtime result rather than fabricating a skip.
 assert.ok([0,2].includes(child.status),child.stderr);const result=JSON.parse(child.stdout);assert.equal(result.diskValidated,true);assert.equal(child.status,result.runtimeValidated?0:2);assert.equal(result.published,false);assert.deepEqual(readFileSync(file),original)
})

import {createAuthoritativeEpisodicStorage,EPISODIC_SQLITE_FILE,EPISODIC_SQLITE_LOCATOR} from '../lib/episodic-authority.mjs'
import {packVideoObservationGroups,expandVideoObservationGroups} from '../lib/video-memory-observation-groups.mjs'
test('verified expanded authority read preserves nested identity without caching private rows across transactions',nativeOnly,t=>{
 const {root,file}=isolated(t),snapshot=fixture(),path=join(root,'life-memory',EPISODIC_SQLITE_FILE),db=new DatabaseSync(path)
 try{createCandidateEpisodicStore(db).replace(snapshot)}finally{db.close()}
 writeFileSync(file,JSON.stringify(EPISODIC_SQLITE_LOCATOR))
 const first=createAuthoritativeEpisodicStorage(file),second=createAuthoritativeEpisodicStorage(file)
 const expected=expandVideoObservationGroups(snapshot.episodes),expanded=first.readExpanded()
 assert.deepEqual(expanded.episodes,expected);assert.deepEqual(packVideoObservationGroups(expanded.episodes),snapshot.episodes)
 assert.deepEqual(first.read(),snapshot);expanded.episodes[0].text='未提交变更';assert.deepEqual(first.readExpanded().episodes,expected)
 const next=structuredClone(snapshot);next.episodes[0].stage='forgotten';next.episodes[0].text='';next.episodes[2].visualObservations=[];delete next.episodes[2].visualObservations
 assert.deepEqual(second.replace(next),{changed:2,removed:0,count:3})
 assert.deepEqual(first.readExpanded().episodes,expandVideoObservationGroups(next.episodes));assert.deepEqual(first.read(),next)
})
