/** Explicit local maintenance only. Not a Life tool or an HTTP endpoint. */
import {assertMaintenanceRole,assertMaintenanceSnapshot,createSplitColdSnapshot,verifySplitColdSnapshot,
  inspectSplitColdSnapshot,sealSplitColdSnapshot,inspectSealedRecovery,recoverSealedSnapshot,releaseSealedSnapshot,
  restoreSplitColdSnapshot,rollbackSplitColdRestore,planColdRecovery,inspectPortableDisaster,restorePortableDisaster,inspectDisasterRescue,createDisasterRescue,
  verifyDisasterRescue,planDisasterReconciliation,inspectModelRecovery,recoverSnapshotModels,reuseRetainedLocalInstallation} from './cold-state-snapshot.mjs'
import {assertColdRestoreClear} from './cold-restore-fence.mjs'
import {offlineReservationLock,readPortableDisasterJob,fenceBoundToJob,rollbackPortableDisasterJob,portableDisasterNeedsMaintenance} from './portable-disaster-queue.mjs'
import {withDurableFileLock,withDurableFileLockAsync} from './durable-file-lock.mjs'
import {validateLocalDataPath} from './storage-location.mjs'
import {runtimeProcessesStopped} from './storage-cleanup-queue.mjs'
import {storageDataPath} from './storage-layout.mjs'
import {lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createEmbeddingMemoryIndex} from './embedding-memory-index.mjs'
import {vectorSqliteAvailable,vectorDatabasePath,readVectorDatabase} from './embedding-vector-store.mjs'

// Test-only dependency injection is not reachable from the CLI arguments.
export function runColdMaintenance(command,args={}, {checkStopped}={}){
  const options={root:args.root,destination:args.destination,snapshot:args.snapshot,memory:args.memory,...(args.progress?{progress:args.progress}:{}),
    stoppedConfirmed:args.stoppedConfirmed===true,confirm:args.confirm,...(checkStopped?{checkStopped}:{})}
  const requireStop=confirm=>{
    if(!options.stoppedConfirmed||options.confirm!==confirm)throw Error('必须完全停机并输入对应的明确确认口令')
  }
  const live=()=>{assertColdRestoreClear(options.root);assertMaintenanceRole(options.root)}
  const image=()=>assertMaintenanceSnapshot(options.snapshot)
  switch(command){
    case 'migrate-vector-index': {
      requireStop('MIGRATE_DERIVED_VECTOR_INDEX');live()
      const root=validateLocalDataPath(options.root)
      return withDurableFileLockAsync(offlineReservationLock(root),async()=>{
        const stopped=checkStopped||runtimeProcessesStopped
        if(stopped()?.ok!==true)throw Error('请完全退出 DSH 与相关进程后重试')
        assertColdRestoreClear(root);inspectSplitColdSnapshot(root)
        if(portableDisasterNeedsMaintenance(root))throw Error('存在未结算的离线恢复任务')
        if(!vectorSqliteAvailable())throw Error('此 Node 运行时不支持 SQLite；保留原向量')
        const dir=storageDataPath(root,'embedding-memory-index'),path=join(dir,'manifest.json'),d=lstatSync(dir),f=lstatSync(path)
        if(!d.isDirectory()||d.isSymbolicLink()||!f.isFile()||f.isSymbolicLink()||f.nlink!==1||f.size>4*1024*1024)throw Error('原向量目录或清单不安全')
        const marker=JSON.parse(readFileSync(path,'utf8'))
        if(marker.schema===2){const {rows}=readVectorDatabase(vectorDatabasePath(dir,marker),{integrity:true});return {ok:true,storageSchema:2,indexed:rows.size,alreadyMigrated:true}}
        if(marker.schema!==1||typeof marker.modelId!=='string'||!Number.isSafeInteger(marker.dimension)||marker.dimension<1||marker.dimension>8192)throw Error('原向量清单不兼容')
        const index=createEmbeddingMemoryIndex({dataDir:root,modelId:marker.modelId,dimension:marker.dimension,provider:{embedDocuments:async()=>{throw Error('停机迁移不计算新向量')},embedQuery:async()=>{throw Error('停机迁移不查询模型')}},logger:{warn(){}}})
        if(!await index.initialize()||index.status().storageSchema!==2)throw Error('向量自动迁移未完成，未确认切换；原权威经历未更改')
        const {indexed,capacity,storageSchema}=index.status();return {ok:true,indexed,capacity,storageSchema,alreadyMigrated:false}
      })
    }
    case 'plan-local-install-reuse':
    case 'reuse-local-install': {
      live();const root=validateLocalDataPath(options.root)
      return withDurableFileLock(offlineReservationLock(root),()=>reuseRetainedLocalInstallation({...options,root,job:readPortableDisasterJob(root),apply:command==='reuse-local-install'}))
    }
    case 'plan-portable-overwrite': return inspectPortableDisaster(options)
    case 'restore-portable-overwrite': return restorePortableDisaster(options)
    case 'plan-full': live();return inspectSplitColdSnapshot(options.root)
    case 'backup-full':
    case 'backup-sealed': {
      requireStop(command==='backup-sealed'?'CREATE_AND_SEAL_DSH_STATE':'CREATE_LOCAL_DSH_SNAPSHOT')
      live()
      const captured=createSplitColdSnapshot(options)
      assertMaintenanceSnapshot(options.destination)
      if(command==='backup-full')return {...captured,activationAllowed:false,sealed:false}
      // The old seal engine independently proves that every captured file is
      // still identical; it refuses retroactive or partially completed seals.
      return sealSplitColdSnapshot({...options,snapshot:options.destination,confirm:'SEAL_DSH_COLD_CHECKPOINT'})
    }
    case 'verify-full': image();return {...verifySplitColdSnapshot(options.snapshot),activationAllowed:false}
    case 'seal-full': image();live();return sealSplitColdSnapshot(options)
    case 'plan-sealed-recovery': image();return inspectSealedRecovery(options)
    case 'recover-sealed': image();return recoverSealedSnapshot(options)
    case 'release-seal': image();return releaseSealedSnapshot(options)
    case 'restore-full': image();live();return restoreSplitColdSnapshot(options)
    case 'rollback-full': {
      // Preserve the legacy general maintenance CLI; portable transactions
      // with an explicit job binding use the same receipt-producing path.
      const root=validateLocalDataPath(options.root,{allowMissing:true}),job=readPortableDisasterJob(root)
      if(job.id&&fenceBoundToJob(root,job.id))return rollbackPortableDisasterJob({...options,root,jobId:job.id})
      return rollbackSplitColdRestore(options)
    }
    case 'plan-recovery': image();return planColdRecovery(options)
    case 'plan-model-recovery': image();live();return inspectModelRecovery(options)
    case 'recover-models': image();live();return recoverSnapshotModels(options)
    case 'plan-disaster-rescue': image();return inspectDisasterRescue(options)
    case 'rescue-disaster': image();return createDisasterRescue(options)
    case 'verify-rescue': return verifyDisasterRescue(options.destination)
    case 'plan-rescue-merge': return planDisasterReconciliation(options.destination)
    default: throw Error('未知维护命令；请查看 docs/architecture/cold-maintenance.md')
  }
}
