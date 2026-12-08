import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,symlinkSync,readdirSync,utimesSync,renameSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {largeDataStatus,inspectLargeDataMigration,migrateLargeDataOffline} from '../lib/storage-large-data-v2.mjs'
import {storageDataPath,storageDomainRoot,migrateDomainOffline,storageLayoutStatus} from '../lib/storage-layout.mjs'
import {inspectStorageTarget} from '../lib/storage-location.mjs'
import {readWhisperReadiness} from '../lib/video-dependencies.mjs'
import {createEmbeddingRuntimeManager} from '../lib/embedding-runtime-manager.mjs'
import {createColdSnapshot,createSplitColdSnapshot,verifySplitColdSnapshot,restoreSplitColdSnapshot,inspectModelRecovery,recoverSnapshotModels,rollbackSplitColdRestore,selectModelInventory} from '../lib/cold-state-snapshot.mjs'
import {spawnSync} from 'node:child_process'
import {probeCoreMediaPython} from '../lib/storage-large-data-v2.mjs'
const fixture=fn=>{const t=mkdtempSync(join(tmpdir(),'dsh-v2-')),root=join(t,'bili-duty');mkdirSync(root);try{fn({t,root,at:(...x)=>join(root,...x)})}finally{rmSync(t,{recursive:true,force:true})}}
const put=(p,value)=>{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,value)}
const baseModels=at=>{
 const w=at('.hf-cache','hub','models--Systran--faster-whisper-small','snapshots','r1')
 put(join(w,'model.bin'),'whisper-weight');put(join(w,'config.json'),'{}')
 put(at('embedding-runtime','Qwen3-Embedding-0.6B-Q8_0.gguf'),'gguf-weight')
 put(at('embedding-runtime','llama-b12110-win32-x64','llama-server.exe'),'keep-runtime-here')
 put(at('life-memory','episodic.json'),'irreplaceable-memory')
 put(at('vision-cache','old.json'),'regenerable-vision')
}
const migrate=(root,target)=>migrateLargeDataOffline({root,target,confirmedStopped:true,python:'fixture-python',runtimeProbe:()=>true})
test('V2 migrates all registered large model assets, but NEVER moves executable, cache, Python or Life',()=>fixture(({t,root,at})=>{
 baseModels(at)
 const target=join(t,'external','data'),plan=inspectLargeDataMigration({root,target,legacy:storageLayoutStatus(root)})
 assert.equal(plan.domain,'large');assert.equal(plan.changesNow,false);assert.equal(plan.files,3)
 assert.ok(plan.excluded.some(x=>x.key==='memory'))
 assert.equal(migrate(root,target).ok,true)
 assert.equal(readFileSync(join(target,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
 assert.equal(readFileSync(join(target,'whisper','.hf-cache','hub','models--Systran--faster-whisper-small','snapshots','r1','model.bin'),'utf8'),'whisper-weight')
 assert.equal(largeDataStatus(root).target,target)
 assert.equal(storageDataPath(root,'embedding-runtime','llama-b12110-win32-x64','llama-server.exe'),at('embedding-runtime','llama-b12110-win32-x64','llama-server.exe'))
 assert.equal(storageDataPath(root,'.hf-cache','hub'),at('.hf-cache','hub'))
 assert.equal(storageDataPath(root,'vision-cache','new.json'),join(root,'runtime-media-v2','vision-cache','new.json'))
 assert.equal(storageDomainRoot(root,'media'),join(root,'runtime-media-v2'))
 assert.equal(storageDataPath(root,'life-memory','episodic.json'),at('life-memory','episodic.json'))
 assert.equal(readWhisperReadiness({stateDir:root,model:'small'}).modelCached,true)
 assert.equal(readFileSync(at('life-memory','episodic.json'),'utf8'),'irreplaceable-memory')
 assert.equal(readFileSync(at('vision-cache','old.json'),'utf8'),'regenerable-vision')
 assert.throws(()=>createColdSnapshot({root,destination:join(t,'backup'),stoppedConfirmed:true}),/分层存储/)
}))
test('V2 repeated migration moves the complete current library and preserves both old targets',()=>fixture(({t,root,at})=>{
 baseModels(at)
 const first=join(t,'D','data'),second=join(t,'E','data')
 migrate(root,first);migrate(root,second)
 assert.equal(largeDataStatus(root).target,second)
 assert.equal(readFileSync(join(first,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
 assert.equal(readFileSync(join(second,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
 assert.equal(existsSync(at('embedding-runtime','Qwen3-Embedding-0.6B-Q8_0.gguf')),true)
}))
test('previously used nonempty model directory is rejected at preflight and execution without renaming or overwriting',()=>fixture(({t,root,at})=>{
 baseModels(at)
 const first=join(t,'D','data'),second=join(t,'E','data'),third=join(t,'F','data')
 migrate(root,first);migrate(root,second)
 const before=readFileSync(join(first,'.dafeiyu-large-data-v2.json'),'utf8')
 assert.throws(()=>inspectLargeDataMigration({root,target:first}),/目标目录非空/)
 assert.throws(()=>migrate(root,first),/目标目录非空/)
 assert.equal(largeDataStatus(root).target,second)
 assert.equal(readFileSync(join(first,'.dafeiyu-large-data-v2.json'),'utf8'),before)
 assert.equal(readFileSync(join(first,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
 assert.deepEqual(readdirSync(dirname(first)),['data'])
 assert.equal(migrate(root,third).ok,true)
 assert.equal(largeDataStatus(root).target,third)
 assert.ok(existsSync(join(second,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf')))
}))
test('V2 adopts v1 modelData without migrating its media or embedding executable',()=>fixture(({t,root,at})=>{
 baseModels(at)
 const old=join(t,'D','modelData')
 migrateDomainOffline({root,domain:'model',target:old,confirmedStopped:true})
 const next=join(t,'E','data')
 assert.equal(migrateLargeDataOffline({root,target:next,legacy:storageLayoutStatus(root),confirmedStopped:true,python:'fixture-python',runtimeProbe:()=>true}).ok,true)
 assert.equal(readFileSync(join(next,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
 assert.equal(storageDomainRoot(root,'media'),join(root,'runtime-media-v2'))
 assert.equal(storageDataPath(root,'uv-cache','pkg'),at('uv-cache','pkg'))
 // V1 modelData is now retained history, not a startup dependency.
 rmSync(old,{recursive:true,force:true})
 assert.equal(storageDataPath(root,'.hf-cache','hub'),at('.hf-cache','hub'))
 assert.equal(readWhisperReadiness({stateDir:root,model:'small'}).modelCached,true)
}))
test('V2 identity and destination guards fail closed, no implicit fallback to stale model weights',()=>fixture(({t,root,at})=>{
 baseModels(at)
 assert.throws(()=>inspectLargeDataMigration({root,target:join(root,'inside'),legacy:storageLayoutStatus(root)}),/嵌套/)
 const target=join(t,'D','data');put(join(target,'unexpected.txt'),'do not touch')
 assert.throws(()=>migrate(root,target),/目标目录非空/)
 rmSync(target,{recursive:true,force:true});migrate(root,target)
 rmSync(join(target,'.dafeiyu-large-data-v2.json'))
 assert.throws(()=>largeDataStatus(root),/标记/)
 assert.throws(()=>storageDataPath(root,'vision-cache','x.json'),/标记/)
}))
test('V2 never publishes before real Python writer is healthy',()=>fixture(({t,root,at})=>{
 baseModels(at);const target=join(t,'D','data')
 assert.throws(()=>migrateLargeDataOffline({root,target,confirmedStopped:true,python:'fixture-python',runtimeProbe:()=>{throw Error('Low Python write denied')}}),/Low Python/)
 assert.equal(largeDataStatus(root).configured,false)
 assert.equal(readFileSync(at('life-memory','episodic.json'),'utf8'),'irreplaceable-memory')
}))
test('V2 stops untrusted HF symlinks before committing any target',t=>fixture(({t:tmp,root,at})=>{
 baseModels(at)
 const foreign=join(tmp,'private-key');put(foreign,'secret')
 try{symlinkSync(foreign,at('.hf-cache','unsafe-link'),'file')}catch(e){if(['EPERM','EACCES'].includes(e?.code)){t.skip('symlinks disabled');return}throw e}
 const target=join(tmp,'D','data')
 assert.throws(()=>inspectLargeDataMigration({root,target,legacy:storageLayoutStatus(root)}),/链接指向源目录外/)
 assert.equal(existsSync(join(root,'storage-large-data-v2.json')),false)
}))

test('real local Python writes to every V2 core cache directory, never the external data volume',t=>fixture(({root,at})=>{
 const candidates=process.platform==='win32'?['py','python']:['python3','python']
 const found=candidates.find(py=>spawnSync(py,['-c','print(1)'],{timeout:3000,encoding:'utf8'}).status===0)
 if(!found){t.skip('Python unavailable in the test environment');return}
 const actual=spawnSync(found,['-c','import sys; print(sys.executable)'],{timeout:3000,encoding:'utf8'}).stdout.trim()
 assert.equal(probeCoreMediaPython({root,python:actual}),true)
 for(const rel of ['runtime-media-v2','.hf-cache','uv-cache','pip-cache'])assert.ok(existsSync(at(rel)))
}))

test('V2 disables whole bili-duty root move without altering its existing contents',()=>fixture(({t,root,at})=>{
 baseModels(at)
 const target=join(t,'data');migrate(root,target)
 assert.throws(()=>inspectStorageTarget({source:root,target:join(t,'whole-root')}),/V2/)
 assert.equal(readFileSync(at('life-memory','episodic.json'),'utf8'),'irreplaceable-memory')
}))
test('V2 leaves an existing external Life V1 partition at its verified original location',()=>fixture(({t,root,at})=>{
 baseModels(at)
 const oldLife=join(t,'old-life')
 migrateDomainOffline({root,domain:'memory',target:oldLife,confirmedStopped:true})
 const target=join(t,'large')
 const before=storageDataPath(root,'life-memory','episodic.json')
 assert.equal(before,join(oldLife,'life-memory','episodic.json'))
 assert.equal(migrateLargeDataOffline({root,target,legacy:storageLayoutStatus(root),confirmedStopped:true,python:'fixture-python',runtimeProbe:()=>true}).ok,true)
 assert.equal(storageDataPath(root,'life-memory','episodic.json'),before)
 assert.equal(readFileSync(before,'utf8'),'irreplaceable-memory')
 assert.equal(storageLayoutStatus(root).domains.memory.configured,true)
}))

import {pruneVideoCaches} from '../lib/video-cache-retention.mjs'
test('V2 cache expiry follows actual runtime-media-v2, never deletes retained migration sources or library',()=>fixture(({t,root,at})=>{
 baseModels(at)
 const target=join(t,'external','data');assert.equal(migrate(root,target).ok,true)
 const bv='BV1234567890.json',old=at('vision-cache',bv),active=storageDataPath(root,'vision-cache',bv)
 for(const file of [old,active]){put(file,'{}');utimesSync(file,0,0)}
 assert.equal(pruneVideoCaches(root).removed,1)
 assert.equal(existsSync(active),false);assert.equal(existsSync(old),true)
 assert.equal(existsSync(join(target,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf')),true)
 assert.equal(existsSync(at('life-memory','episodic.json')),true)
}))


test('dev.26 V2 full snapshot ignores retired V1 model path, includes active V1 Life and V2 model store',()=>fixture(({t,root,at})=>{
 baseModels(at)
 const retired=join(t,'retired'),life=join(t,'life'),large=join(t,'large'),snapshot=join(t,'snapshot')
 migrateDomainOffline({root,domain:'model',target:retired,confirmedStopped:true})
 migrateDomainOffline({root,domain:'memory',target:life,confirmedStopped:true})
 migrate(root,large)
 rmSync(retired,{recursive:true,force:true})
 const checkStopped=()=>({ok:true})
 assert.equal(createSplitColdSnapshot({root,destination:snapshot,stoppedConfirmed:true,checkStopped}).partitions,3)
 assert.equal(verifySplitColdSnapshot(snapshot).partitions,3)
 assert.equal(readFileSync(join(snapshot,'partitions','v1-memory','life-memory','episodic.json'),'utf8'),'irreplaceable-memory')
 assert.equal(readFileSync(join(snapshot,'partitions','v2-large','embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
 put(join(large,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'broken')
 assert.equal(restoreSplitColdSnapshot({root,snapshot,stoppedConfirmed:true,confirm:'RESTORE_FULL_DSH_STATE',checkStopped}).restored,true)
 assert.equal(readFileSync(join(large,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
 assert.equal(existsSync(retired),false)
}))


import {stateDirOf} from '../lib/state.mjs'
import {coldRestoreFencePath} from '../lib/cold-restore-fence.mjs'
const stopped=()=>({ok:true})
const recoveryFixture=fn=>fixture(({t,root,at})=>{
 baseModels(at);put(at('character-identity.json'),JSON.stringify({id:'fish-fixture-123'}))
 const life=join(t,'life'),old=join(t,'old-model'),snapshot=join(t,'snapshot'),destination=join(t,'new-model')
 migrateDomainOffline({root,domain:'memory',target:life,confirmedStopped:true});migrate(root,old)
 put(join(old,'whisper','.hf-cache','token'),'must-not-copy-token')
 put(join(old,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf.part'),'unfinished')
 createSplitColdSnapshot({root,destination:snapshot,stoppedConfirmed:true,checkStopped:stopped})
 const args={root,snapshot,destination,stoppedConfirmed:true,confirm:'RECOVER_DSH_MODELS_ONLY',checkStopped:stopped}
 fn({t,root,at,life,old,snapshot,destination,args})
})
test('dev.26 recover models on a new disk from a historical snapshot without rolling back live Life, permission, or outbound data',()=>recoveryFixture(({root,at,life,old,destination,args})=>{
 const memory=join(life,'life-memory','episodic.json'),revoked=join(life,'detail-protection','revocations-v1.json')
 put(memory,'new memory after snapshot');put(revoked,'latest forgotten evidence');put(at('account-binding.json'),'current permission');put(at('outbound-action-executions','receipt.json'),'unknown external send');put(at('unknown-business.json'),'latest unknown state')
 rmSync(old,{recursive:true})
 const plan=inspectModelRecovery(args);assert.equal(plan.oldTargetPresent,false);assert.equal(plan.changesNow,false);assert.equal(plan.files,3);assert.equal(existsSync(destination),false)
 const result=recoverSnapshotModels(args);assert.equal(result.restored,true);assert.equal(result.scope,'v2-models-only');assert.equal(result.modelHealthCheckRequired,true)
 assert.equal(largeDataStatus(root).target,destination);assert.equal(storageLayoutStatus(root).domains.memory.root,life)
 assert.equal(readFileSync(join(destination,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
 assert.equal(readWhisperReadiness({stateDir:root,model:'small'}).modelCached,true)
 for(const [p,value] of [[memory,'new memory after snapshot'],[revoked,'latest forgotten evidence'],[at('account-binding.json'),'current permission'],[at('outbound-action-executions','receipt.json'),'unknown external send'],[at('unknown-business.json'),'latest unknown state']])assert.equal(readFileSync(p,'utf8'),value)
 assert.equal(existsSync(join(destination,'whisper','.hf-cache','token')),false);assert.equal(existsSync(join(destination,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf.part')),false)
 assert.equal(existsSync(old),false);assert.equal(existsSync(coldRestoreFencePath(root)),false)
}))
test('dev.26 model recovery retains a readable old disk and rejects existing targets, different character and changed model route',()=>recoveryFixture(({t,root,at,old,destination,args})=>{
 assert.throws(()=>recoverSnapshotModels({...args,confirm:'RESTORE_FULL_DSH_STATE'}),/确认/)
 assert.throws(()=>inspectModelRecovery({...args,destination:old}),/重叠/)
 put(join(destination,'keep'),'untouched');assert.throws(()=>inspectModelRecovery(args),/不存在/);assert.equal(readFileSync(join(destination,'keep'),'utf8'),'untouched');rmSync(destination,{recursive:true})
 put(at('character-identity.json'),JSON.stringify({id:'different-fish-123'}));assert.throws(()=>inspectModelRecovery(args),/角色身份/)
 put(at('character-identity.json'),JSON.stringify({id:'fish-fixture-123'}));migrate(root,join(t,'other-current'));assert.throws(()=>inspectModelRecovery(args),/存储世代/)
 assert.equal(existsSync(old),true);assert.equal(existsSync(destination),false)
}))
test('dev.26 missing Life disk cannot be hidden by model recovery, and tampered snapshot cannot be used',()=>recoveryFixture(({root,life,old,snapshot,destination,args})=>{
 const moved=life+'-offline';renameSync(life,moved);assert.throws(()=>recoverSnapshotModels(args),/目录不存在/);renameSync(moved,life)
 put(join(snapshot,'partitions','v2-large','embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'tampered');assert.throws(()=>recoverSnapshotModels(args),/校验失败/)
 assert.equal(largeDataStatus(root).target,old);assert.equal(existsSync(destination),false);assert.equal(existsSync(coldRestoreFencePath(root)),false)
}))
test('dev.26 model recovery on a healthy old disk stages and switches only new target, and preserves the old disk',()=>recoveryFixture(({root,old,destination,args})=>{
 const before=readFileSync(join(old,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'))
 assert.equal(recoverSnapshotModels(args).restored,true);assert.equal(largeDataStatus(root).target,destination)
 assert.deepEqual(readFileSync(join(old,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf')),before)
}))
test('dev.26 second stop check fails before publishing model route; preserves old pointer, stage and existing models',()=>recoveryFixture(({root,at,old,destination,args})=>{
 let checks=0;const route=readFileSync(at('storage-large-data-v2.json'))
 assert.throws(()=>recoverSnapshotModels({...args,checkStopped:()=>({ok:++checks===1})}),/保持冻结/)
 assert.deepEqual(readFileSync(at('storage-large-data-v2.json')),route);assert.equal(largeDataStatus(root).target,old);assert.equal(existsSync(destination),false);assert.equal(existsSync(coldRestoreFencePath(root)),true)
 assert.throws(()=>stateDirOf({get:()=>()=>root}),/禁止启动/)
 assert.equal(rollbackSplitColdRestore({root,stoppedConfirmed:true,confirm:'ROLLBACK_FULL_DSH_STATE',checkStopped:stopped}).rolledBack,true)
 assert.equal(existsSync(coldRestoreFencePath(root)),false)
 assert.ok(readdirSync(dirname(destination)).some(n=>n.startsWith('new-model.cold-stage-')))
}))
test('dev.26 process exit during new model staging blocks host startup; rollback handles a published pointer without deleting either model copy',()=>recoveryFixture(({t,root,at,old,destination,args})=>{
 const original=readFileSync(at('storage-large-data-v2.json'))
 const script=`import {recoverSnapshotModels} from './lib/cold-state-snapshot.mjs';let n=0;recoverSnapshotModels({...JSON.parse(process.argv[1]),checkStopped:()=>{if(++n===2)process.exit(73);return {ok:true}}})`
 const child=spawnSync(process.execPath,['--input-type=module','-e',script,JSON.stringify(args)],{cwd:process.cwd(),encoding:'utf8',timeout:15000})
 assert.equal(child.status,73,child.stderr);const fence=coldRestoreFencePath(root),j=JSON.parse(readFileSync(fence,'utf8'))
 assert.throws(()=>stateDirOf({get:()=>()=>root}),/禁止启动/)
 // Simulate the precise on-disk state after the later atomic pointer switch.
 renameSync(destination+'.cold-stage-'+j.id,destination)
 put(at('storage-large-data-v2.json'),JSON.stringify({version:2,base:root,target:destination,nonce:j.id})+'\n')
 assert.equal(largeDataStatus(root).target,destination);assert.throws(()=>stateDirOf({get:()=>()=>root}),/禁止启动/)
 const result=rollbackSplitColdRestore({root,stoppedConfirmed:true,confirm:'ROLLBACK_FULL_DSH_STATE',checkStopped:stopped})
 assert.equal(result.rolledBack,true);assert.deepEqual(readFileSync(at('storage-large-data-v2.json')),original);assert.equal(largeDataStatus(root).target,old);assert.ok(existsSync(destination));assert.ok(existsSync(old));assert.equal(existsSync(fence),false)
}))

test('dev.26 unknown V2 route fields or concurrent pointer drift cannot be silently overwritten',()=>recoveryFixture(({root,at,old,destination,args})=>{
 const config=at('storage-large-data-v2.json'),prior=JSON.parse(readFileSync(config,'utf8'))
 put(config,JSON.stringify({...prior,futureState:'preserve'}));assert.throws(()=>inspectModelRecovery(args),/路由|位置身份/);assert.equal(JSON.parse(readFileSync(config,'utf8')).futureState,'preserve');put(config,JSON.stringify(prior)+'\n')
 let checks=0
 assert.throws(()=>recoverSnapshotModels({...args,checkStopped:()=>{if(++checks===2)put(config,JSON.stringify({...prior,nonce:'concurrent-generation'})+'\n');return {ok:true}}}),/保持冻结/)
 const fence=coldRestoreFencePath(root);assert.ok(existsSync(fence));assert.equal(existsSync(destination),false)
 assert.throws(()=>rollbackSplitColdRestore({root,stoppedConfirmed:true,confirm:'ROLLBACK_FULL_DSH_STATE',checkStopped:stopped}),/其他操作修改/)
 assert.equal(JSON.parse(readFileSync(config,'utf8')).nonce,'concurrent-generation');assert.ok(existsSync(old));assert.ok(existsSync(fence))
}))
test('dev.26 model-only recovery excludes incomplete HF payload and retains missing-disk route on interrupted rollback',()=>recoveryFixture(({root,at,old,snapshot,destination,args})=>{
 // Use a newly verified snapshot containing an unfinished download.
 put(join(old,'whisper','.hf-cache','hub','models--test','blobs','unfinished.incomplete'),'partial')
 const second=snapshot+'-second';createSplitColdSnapshot({root,destination:second,stoppedConfirmed:true,checkStopped:stopped})
 rmSync(old,{recursive:true});const plan=inspectModelRecovery({...args,snapshot:second});assert.equal(plan.files,3)
 let checks=0;assert.throws(()=>recoverSnapshotModels({...args,snapshot:second,checkStopped:()=>({ok:++checks===1})}),/保持冻结/)
 assert.equal(JSON.parse(readFileSync(at('storage-large-data-v2.json'),'utf8')).target,old);assert.equal(existsSync(old),false);assert.throws(()=>largeDataStatus(root),/目录不存在/)
 assert.equal(existsSync(coldRestoreFencePath(root)),true)
 assert.equal(rollbackSplitColdRestore({root,stoppedConfirmed:true,confirm:'ROLLBACK_FULL_DSH_STATE',checkStopped:stopped}).rolledBack,true)
 assert.equal(recoverSnapshotModels({...args,snapshot:second}).restored,true);assert.equal(existsSync(join(destination,'whisper','.hf-cache','hub','models--test','blobs','unfinished.incomplete')),false)
}))

test('dev.26 recovery CLI exposes read-only model preflight and refuses implicit writes',()=>recoveryFixture(({root,snapshot,destination})=>{
 const cli=['tools/dev4-cold-state-backup.mjs','plan-model-recovery','--root',root,'--snapshot',snapshot,'--to',destination]
 const plan=spawnSync(process.execPath,cli,{encoding:'utf8',timeout:15000});assert.equal(plan.status,0,plan.stderr);assert.equal(JSON.parse(plan.stdout).changesNow,false);assert.equal(existsSync(destination),false)
 cli[1]='recover-models';const refused=spawnSync(process.execPath,cli,{encoding:'utf8',timeout:15000});assert.equal(refused.status,1);assert.match(refused.stderr,/确认仅恢复模型/);assert.equal(existsSync(destination),false)
}))


test('dev.30 cancelled V2 copy cleans its own staging directory without deleting retained models, runtime or historical staging',()=>fixture(({t,root,at})=>{
 baseModels(at);const target=join(t,'D','data'),parent=dirname(target),foreign=join(parent,'.dafeiyu-large-v2-staging-historical');put(join(foreign,'keep'),'historical')
 assert.throws(()=>migrateLargeDataOffline({root,target,confirmedStopped:true,python:'fixture-python',runtimeProbe:()=>true,checkpoint:()=>{if(readdirSync(parent).some(n=>n.startsWith('.dafeiyu-large-v2-staging-')&&n!=='.dafeiyu-large-v2-staging-historical'))throw Error('cancel owned copy')}}),/cancel owned copy/)
 assert.deepEqual(readdirSync(parent),['.dafeiyu-large-v2-staging-historical']);assert.equal(readFileSync(join(foreign,'keep'),'utf8'),'historical');assert.equal(largeDataStatus(root).configured,false);assert.equal(readFileSync(at('life-memory','episodic.json'),'utf8'),'irreplaceable-memory');assert.equal(readFileSync(at('embedding-runtime','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
}))


test('dev.63 model rebind loses stop proof after route publication; preserve both directories and freeze until explicit rollback',()=>recoveryFixture(({root,at,old,destination,args})=>{
 const route=readFileSync(at('storage-large-data-v2.json'));let scans=0
 assert.throws(()=>recoverSnapshotModels({...args,checkStopped:()=>({ok:++scans<4})}),/保持冻结/)
 assert.equal(largeDataStatus(root).target,destination);assert.ok(existsSync(old));assert.ok(existsSync(destination));assert.ok(existsSync(coldRestoreFencePath(root)))
 assert.throws(()=>stateDirOf({get:()=>()=>root}),/禁止启动/)
 assert.throws(()=>migrate(root,join(dirname(destination),'another-target')),/冷恢复事务/)
 let checks=0
 assert.throws(()=>rollbackSplitColdRestore({root,stoppedConfirmed:true,confirm:'ROLLBACK_FULL_DSH_STATE',checkStopped:()=>({ok:++checks<3})}),/仍有/)
 assert.equal(largeDataStatus(root).target,destination);assert.ok(existsSync(coldRestoreFencePath(root)))
 assert.equal(rollbackSplitColdRestore({root,stoppedConfirmed:true,confirm:'ROLLBACK_FULL_DSH_STATE',checkStopped:stopped}).rolledBack,true)
 assert.deepEqual(readFileSync(at('storage-large-data-v2.json')),route);assert.ok(existsSync(destination));assert.ok(existsSync(old));assert.equal(existsSync(coldRestoreFencePath(root)),false)
}))

test('V2 copies known native vision weights and projection from core and current external library, preserving partials and runtime',()=>fixture(({t,root,at})=>{
 const local=at('embedding-runtime','vision-models','qwen3.5-2b'),first=join(t,'first'),second=join(t,'second')
 put(join(local,'Qwen3.5-2B-Q4_K_M.gguf'),'weights');put(join(local,'mmproj-F16.gguf'),'projection')
 put(join(local,'mmproj-F16.gguf.part'),'unfinished');put(join(local,'unregistered.gguf'),'unknown')
 put(at('embedding-runtime','llama-server.exe'),'runtime')
 const plan=inspectLargeDataMigration({root,target:first});assert.equal(plan.files,2);assert.ok(plan.includes.some(x=>x.includes('Qwen')))
 migrate(root,first);const route=largeDataStatus(root);assert.equal(route.visionModelDir,join(first,'vision-models'))
 const modelDir=join(route.visionModelDir,'qwen3.5-2b')
 assert.equal(readFileSync(join(modelDir,'mmproj-F16.gguf'),'utf8'),'projection')
 assert.equal(existsSync(join(modelDir,'mmproj-F16.gguf.part')),false);assert.equal(existsSync(join(modelDir,'unregistered.gguf')),false)
 assert.equal(existsSync(join(local,'mmproj-F16.gguf.part')),true);assert.equal(existsSync(at('embedding-runtime','llama-server.exe')),true)
 const m=createEmbeddingRuntimeManager({dataDir:root,modelDir:route.embeddingModelDir,visionModelDir:route.visionModelDir})
 assert.equal(m.paths.visionRoot,route.visionModelDir);assert.equal(m.paths.root,at('embedding-runtime'))
 put(join(first,'vision-models','qwen3.5-4b','Qwen3.5-4B-Q4_K_M.gguf'),'second-model')
 migrate(root,second);assert.equal(readFileSync(join(second,'vision-models','qwen3.5-4b','Qwen3.5-4B-Q4_K_M.gguf'),'utf8'),'second-model')
 assert.equal(readFileSync(join(local,'Qwen3.5-2B-Q4_K_M.gguf'),'utf8'),'weights')
 assert.throws(()=>migrate(root,first),/目标目录非空/)
 assert.equal(largeDataStatus(root).target,second)
 assert.equal(readFileSync(join(first,'vision-models','qwen3.5-4b','Qwen3.5-4B-Q4_K_M.gguf'),'utf8'),'second-model')
}))
test('V2 native vision same-name conflict fails before route publication',()=>fixture(({t,root,at})=>{
 const path=at('embedding-runtime','vision-models','qwen3.5-2b','mmproj-F16.gguf'),first=join(t,'first'),second=join(t,'second')
 put(path,'original');migrate(root,first);put(path,'different')
 assert.throws(()=>migrate(root,second),/同名但不同内容/)
 assert.equal(largeDataStatus(root).target,first);assert.equal(existsSync(second),false)
}))
test('V2 refuses a native vision source file link, without reading foreign data',t=>fixture(({t:tmp,root,at})=>{
 const file=at('embedding-runtime','vision-models','qwen3.5-2b','mmproj-F16.gguf'),foreign=join(tmp,'private');put(foreign,'private')
 mkdirSync(dirname(file),{recursive:true});try{symlinkSync(foreign,file,'file')}catch(e){if(['EPERM','EACCES'].includes(e?.code)){t.skip('symlinks disabled');return}throw e}
 assert.throws(()=>inspectLargeDataMigration({root,target:join(tmp,'target')}),/符号链接/)
 assert.equal(largeDataStatus(root).configured,false)
}))

test('dev.92 cold model-only inventory admits only complete pinned GGUF/mmproj pairs',async()=>{
 const {LLAMA_VISION_MODELS}=await import('../lib/llama-vision-catalog.mjs');const model=LLAMA_VISION_MODELS[0];
 const prefix='vision-models/'+model.id+'/',files=[model.weights,model.mmproj].map(a=>({path:prefix+a.file,bytes:a.bytes,sha256:a.sha256}));
 const dirs=[{path:'vision-models'},{path:prefix.slice(0,-1)},{path:'unrelated'}];
 const part={files:[...files,{...files[0],path:files[0].path+'.part'},{path:prefix+'unknown.gguf',bytes:1,sha256:'x'}],dirs};
 assert.deepEqual(selectModelInventory(part),{files,dirs:dirs.slice(0,2)});
 assert.throws(()=>selectModelInventory({files:[files[0]],dirs}),/没有可恢复/);
 assert.throws(()=>selectModelInventory({files:[files[0],{...files[1],sha256:'0'.repeat(64)}],dirs}),/没有可恢复/);
 assert.throws(()=>selectModelInventory({files:[files[0],{...files[1],bytes:1}],dirs}),/没有可恢复/);
})

test('V2 publishes to a user-created empty directory and retains original models and Life',()=>fixture(({t,root,at})=>{
 baseModels(at);const target=join(t,'empty');mkdirSync(target)
 assert.equal(inspectLargeDataMigration({root,target}).changesNow,false)
 assert.equal(migrate(root,target).ok,true)
 assert.equal(largeDataStatus(root).target,target)
 assert.equal(readFileSync(join(target,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
 assert.equal(readFileSync(at('embedding-runtime','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
 assert.equal(readFileSync(at('life-memory','episodic.json'),'utf8'),'irreplaceable-memory')
}))
test('V2 never treats a dangling active manifest as an unconfigured install',t=>fixture(({t:tmp,root,at})=>{
 baseModels(at);const manifest=at('storage-large-data-v2.json'),target=join(tmp,'target')
 try{symlinkSync(join(tmp,'missing-manifest'),manifest,'file')}catch(e){if(['EPERM','EACCES'].includes(e?.code)){t.skip('symlinks disabled');return}throw e}
 assert.throws(()=>largeDataStatus(root),/身份文件不安全/)
 assert.throws(()=>storageDataPath(root,'vision-cache','new.json'),/身份文件不安全/)
 assert.throws(()=>inspectStorageTarget({source:root,target}),/V2/)
 assert.throws(()=>createColdSnapshot({root,destination:target,stoppedConfirmed:true}),/分层存储/)
 assert.equal(existsSync(target),false)
}))
test('V2 rejects a target replaced by a directory link before publication',t=>fixture(({t:tmp,root,at})=>{
 baseModels(at);const target=join(tmp,'target'),foreign=join(tmp,'foreign');mkdirSync(foreign)
 try{symlinkSync(foreign,join(tmp,'probe'),'junction');rmSync(join(tmp,'probe'))}catch(e){if(['EPERM','EACCES'].includes(e?.code)){t.skip('symlinks disabled');return}throw e}
 assert.throws(()=>migrateLargeDataOffline({root,target,confirmedStopped:true,python:'fixture',runtimeProbe:()=>true,ensureStopped:()=>symlinkSync(foreign,target,'junction')}),/符号链接/)
 assert.equal(largeDataStatus(root).configured,false)
 assert.deepEqual(readdirSync(foreign),[])
 assert.equal(readFileSync(at('life-memory','episodic.json'),'utf8'),'irreplaceable-memory')
}))
test('V2 leaves an unexpectedly populated target and the original route untouched',()=>fixture(({t,root,at})=>{
 baseModels(at);const first=join(t,'first'),target=join(t,'next');migrate(root,first);mkdirSync(target)
 assert.throws(()=>migrateLargeDataOffline({root,target,confirmedStopped:true,python:'fixture',runtimeProbe:()=>true,ensureStopped:()=>put(join(target,'user.txt'),'keep')}),/被占用/)
 assert.equal(largeDataStatus(root).target,first)
 assert.equal(readFileSync(join(target,'user.txt'),'utf8'),'keep')
}))

// Source checks must distinguish missing optional assets from broken paths.
function sourceLink(t,from,to,type){
 try{symlinkSync(from,to,type);return true}catch(e){if(['EPERM','EACCES'].includes(e?.code)){t.skip('symlinks disabled');return false}throw e}
}
test('V2 refuses dangling Whisper root rather than migrating an empty library',t=>fixture(({t:tmp,root,at})=>{
 const target=join(tmp,'next')
 if(!sourceLink(t,join(tmp,'missing'),at('.hf-cache'),'junction'))return
 assert.throws(()=>inspectLargeDataMigration({root,target}),/符号链接/)
 assert.throws(()=>migrate(root,target),/符号链接/)
 assert.equal(largeDataStatus(root).configured,false);assert.equal(existsSync(target),false)
}))
test('V2 refuses a dangling active embedding weight even when a retained local copy exists',t=>fixture(({t:tmp,root,at})=>{
 baseModels(at);const first=join(tmp,'first'),next=join(tmp,'next');migrate(root,first)
 const file=join(first,'embedding-model','Qwen3-Embedding-0.6B-Q8_0.gguf');rmSync(file)
 if(!sourceLink(t,join(tmp,'missing-weight'),file,'file'))return
 assert.throws(()=>inspectLargeDataMigration({root,target:next}),/符号链接/)
 assert.throws(()=>migrate(root,next),/符号链接/)
 assert.equal(largeDataStatus(root).target,first);assert.equal(existsSync(next),false)
 assert.equal(readFileSync(at('embedding-runtime','Qwen3-Embedding-0.6B-Q8_0.gguf'),'utf8'),'gguf-weight')
}))
test('V2 refuses embedding sources behind a linked parent instead of copying foreign files',t=>fixture(({t:tmp,root,at})=>{
 const foreign=join(tmp,'foreign'),target=join(tmp,'next');put(join(foreign,'Qwen3-Embedding-0.6B-Q8_0.gguf'),'foreign')
 if(!sourceLink(t,foreign,at('embedding-runtime'),'junction'))return
 assert.throws(()=>inspectLargeDataMigration({root,target}),/符号链接/)
 assert.throws(()=>migrate(root,target),/符号链接/)
 assert.equal(largeDataStatus(root).configured,false);assert.equal(existsSync(target),false)
}))
test('V2 refuses vision sources hidden behind a dangling model directory',t=>fixture(({t:tmp,root,at})=>{
 baseModels(at);const target=join(tmp,'next'),dir=at('embedding-runtime','vision-models','qwen3.5-2b');mkdirSync(dirname(dir),{recursive:true})
 if(!sourceLink(t,join(tmp,'missing-dir'),dir,'junction'))return
 assert.throws(()=>inspectLargeDataMigration({root,target}),/符号链接/)
 assert.throws(()=>migrate(root,target),/符号链接/)
 assert.equal(largeDataStatus(root).configured,false);assert.equal(existsSync(target),false)
}))
test('V2 still permits absent optional assets and internal Whisper snapshot file links',t=>fixture(({t:tmp,root,at})=>{
 const blob=at('.hf-cache','hub','blobs','weight'),snapshot=at('.hf-cache','hub','snapshots','model.bin'),target=join(tmp,'next');put(blob,'model');mkdirSync(dirname(snapshot),{recursive:true})
 if(!sourceLink(t,blob,snapshot,'file'))return
 assert.equal(inspectLargeDataMigration({root,target}).files,2)
 assert.equal(migrate(root,target).ok,true)
 assert.equal(readFileSync(join(target,'whisper','.hf-cache','hub','snapshots','model.bin'),'utf8'),'model')
}))
test('V2 rechecks optional model paths during copying before publishing the pointer',t=>fixture(({t:tmp,root,at})=>{
 const target=join(tmp,'next'),foreign=join(tmp,'missing')
 if(!sourceLink(t,foreign,join(tmp,'probe'),'junction'))return
 rmSync(join(tmp,'probe'))
 assert.throws(()=>migrateLargeDataOffline({root,target,confirmedStopped:true,python:'fixture',runtimeProbe:()=>{
  symlinkSync(foreign,at('.hf-cache'),'junction');return true
 }}),/符号链接/)
 assert.equal(largeDataStatus(root).configured,false);assert.equal(existsSync(target),false)
}))

test('preflight rejects all nonempty destinations and reports real source paths for empty targets',()=>fixture(({t,root,at})=>{
 baseModels(at);const occupied=join(t,'occupied'),empty=join(t,'empty'),old=join(t,'old'),next=join(t,'next');
 mkdirSync(occupied);put(join(occupied,'unrelated.txt'),'keep');mkdirSync(empty);
 assert.throws(()=>inspectLargeDataMigration({root,target:occupied}),/目标目录非空/);
 const plan=inspectLargeDataMigration({root,target:empty});assert.equal(plan.targetKind,'empty-or-new');assert.equal(plan.reuseHistorical,false);assert.ok(plan.retainedSourcePaths.includes(at('.hf-cache')));
 assert.equal(migrate(root,old).ok,true);const result=migrate(root,next);assert.equal(result.ok,true);assert.ok(result.retainedSourcePaths.includes(join(old,'whisper','.hf-cache')));
 assert.throws(()=>inspectLargeDataMigration({root,target:old}),/目标目录非空/);assert.equal(largeDataStatus(root).target,next);
 assert.equal(readFileSync(join(occupied,'unrelated.txt'),'utf8'),'keep');
}))


test('model route rollback retries a temporary Windows sharing denial and rechecks the current fence',()=>recoveryFixture(({root,at,old,destination,args})=>{
 const route=readFileSync(at('storage-large-data-v2.json'));let scans=0
 assert.throws(()=>recoverSnapshotModels({...args,checkStopped:()=>({ok:++scans<4})}),/保持冻结/)
 assert.equal(largeDataStatus(root).target,destination);let attempts=0
 const result=rollbackSplitColdRestore({root,stoppedConfirmed:true,confirm:'ROLLBACK_FULL_DSH_STATE',checkStopped:stopped,retryOptions:{platform:'win32',pause:()=>{},rename:(a,b)=>{if(++attempts===1)throw Object.assign(Error('fixture sharing denial'),{code:'EPERM'});renameSync(a,b)}}})
 assert.equal(attempts,2);assert.equal(result.rolledBack,true);assert.deepEqual(readFileSync(at('storage-large-data-v2.json')),route);assert.equal(largeDataStatus(root).target,old);assert.ok(existsSync(destination));assert.equal(existsSync(coldRestoreFencePath(root)),false)
}))


test('partial retained model inventory only fills missing pinned assets, never overwrites or mixes a mismatched pair',async()=>{
 const {planRetainedModelAssets}=await import('../lib/cold-state-snapshot.mjs'),{LLAMA_VISION_MODELS}=await import('../lib/llama-vision-catalog.mjs'),{EMBEDDING_MODEL_ASSET}=await import('../lib/embedding-runtime-manager.mjs');const model=LLAMA_VISION_MODELS[0]
 const file=(path,asset)=>({path,bytes:asset.bytes,sha256:asset.sha256,mode:0o600}),weight=file('embedding-runtime/vision-models/'+model.id+'/'+model.weights.file,model.weights),projector=file('embedding-runtime/vision-models/'+model.id+'/'+model.mmproj.file,model.mmproj),embedding=file('embedding-runtime/'+EMBEDDING_MODEL_ASSET.file,EMBEDDING_MODEL_ASSET),unknown={path:'embedding-runtime/unknown.gguf',bytes:1,sha256:'0'.repeat(64)}
 const inventory={files:[weight,projector,embedding,unknown]};assert.deepEqual(planRetainedModelAssets(inventory,path=>path===weight.path?weight:null),[embedding,projector]);assert.deepEqual(planRetainedModelAssets(inventory,path=>path===weight.path?{...weight,sha256:'0'.repeat(64)}:null),[embedding]);assert.deepEqual(planRetainedModelAssets({files:[weight,unknown]},()=>null),[]);assert.deepEqual(planRetainedModelAssets(inventory,path=>inventory.files.find(f=>f.path===path)),[])
})


test('model-only and retained-install recovery accept either pinned 2B weight with the unchanged F16 projector, never crossed hash/size',async()=>{
 const {getLlamaVisionModel}=await import('../lib/llama-vision-catalog.mjs'),{planRetainedModelAssets}=await import('../lib/cold-state-snapshot.mjs'),model=getLlamaVisionModel('qwen3.5-2b'),prefix='vision-models/'+model.id+'/'
 const row=a=>({path:prefix+a.file,bytes:a.bytes,sha256:a.sha256,mode:0o600}),legacy=row(model.weights.legacy),current=row(model.weights),projector=row(model.mmproj),dirs=[{path:'vision-models'},{path:prefix.slice(0,-1)}]
 for(const weight of [legacy,current]){
  const part={files:[weight,projector,{...current,path:current.path+model.weights.partSuffix}],dirs}
  assert.deepEqual(selectModelInventory(part),{files:[weight,projector],dirs})
  const retained={files:[weight,projector].map(f=>({...f,path:'embedding-runtime/'+f.path}))}
  assert.deepEqual(planRetainedModelAssets(retained,path=>path.endsWith(weight.path)?{bytes:legacy.bytes,sha256:legacy.sha256}:null),[retained.files[1]])
 }
 assert.throws(()=>selectModelInventory({files:[{...legacy,sha256:current.sha256},projector],dirs}),/没有可恢复/)
})


test('V2 preserves exact trusted upstream receipt and verified pair, rejects invalid approved assets',()=>fixture(({t,root,at})=>{
 const id='qwen3.5-2b',revision='a'.repeat(40),local=at('embedding-runtime','vision-models',id),dir=join(local,'upstream-'+revision)
 const weights={file:'Qwen3.5-2B-Q4_K_M.gguf',bytes:3,sha256:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'},mmproj={file:'mmproj-F16.gguf',bytes:3,sha256:weights.sha256}
 const receipt={schema:1,id,revision,repo:'unsloth/Qwen3.5-2B-GGUF',approved:true,weights,mmproj}
 put(join(local,'trusted-upstream.json'),JSON.stringify(receipt));put(join(dir,weights.file),'abc');put(join(dir,mmproj.file),'abc');put(join(dir,'unknown.gguf'),'ignore')
 const first=join(t,'first'),second=join(t,'second');assert.equal(inspectLargeDataMigration({root,target:first}).files,3);migrate(root,first)
 const dst=join(first,'vision-models',id);assert.deepEqual(JSON.parse(readFileSync(join(dst,'trusted-upstream.json'),'utf8')),receipt);assert.equal(readFileSync(join(dst,'upstream-'+revision,weights.file),'utf8'),'abc');assert.equal(existsSync(join(dst,'upstream-'+revision,'unknown.gguf')),false)
 put(join(dst,'upstream-'+revision,mmproj.file),'bad');assert.throws(()=>migrate(root,second),/摘要不符/);assert.equal(largeDataStatus(root).target,first)
}))
