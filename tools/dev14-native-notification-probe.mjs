// Explicit, bounded, read-only local verification. Do not run concurrently with DSH.
import {hostFetch,openNotificationSocket} from '../lib/host-network.mjs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFileSync} from 'node:fs'
import {originalStateDir,storageLocationStatus,storagePathEntry,validateLocalDataPath} from '../lib/storage-location.mjs'
import {assertColdRestoreClear} from '../lib/cold-restore-fence.mjs'
import {reserveDurableInstanceLease} from '../lib/durable-file-lock.mjs'
import {createAccountBinding,safeCredential,verifyBiliCredential,localRestoreCredentialDigest} from '../lib/account-binding.mjs'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'
import {readLocalConfig} from '../lib/state.mjs'
import {observeNativeNotification,nativeNotificationEndpoint as endpoint,nativeSocketOptions} from '../lib/native-notification-probe.mjs'
export {nativeSocketOptions} from '../lib/native-notification-probe.mjs'

const localFile=(root,name)=>{
  const file=join(root,name),st=storagePathEntry(file)
  if(!st?.isFile()||st.isSymbolicLink()||st.size>1024*1024)throw Error('local-binding-unavailable')
  return JSON.parse(readFileSync(file,'utf8'))
}
export async function runLocalNativeProbe({bootRoot,signal,onStage=()=>{}},{fetchImpl=hostFetch,openSocket=openNotificationSocket}={}){
  let lease,closed=true,budget,stage='local-check'
  const update=s=>{stage=s;onStage(s)}
  const reject=reason=>({transport:false,authentication:false,subscription:false,sameAccountNotification:false,stage,reason})
  try{
    bootRoot=validateLocalDataPath(bootRoot);assertColdRestoreClear(bootRoot)
    lease=reserveDurableInstanceLease(bootRoot+'.instance.lock')
    const root=storageLocationStatus(bootRoot).currentDir;validateLocalDataPath(root);assertColdRestoreClear(root)
    // Do not let the account loader initialize new roles or migrate runtime files.
    localFile(root,'account-binding.json');localFile(root,'character-identity.json')
    const binding=createAccountBinding({dataDir:root})
    const before=binding.assertReady(),credential=safeCredential(localFile(root,'bili_credential.json'))
    if(before.activeUid!==credential.dedeuserid)throw Error('account-binding-mismatch')
    const digest=localRestoreCredentialDigest(credential)
    const current=()=>{
      assertColdRestoreClear(root)
      const disk=localFile(root,'account-binding.json')
      return lease.isCurrent()&&binding.assertReady().activeUid===before.activeUid&&disk.activeUid===before.activeUid&&disk.generation===before.generation&&disk.reviewRequired===false&&disk.restartRequired===false&&localRestoreCredentialDigest(localFile(root,'bili_credential.json'))===digest
    }
    const runtime=validateLocalDataPath(join(root,'accounts',before.activeUid,'runtime'))
    const cfg=readLocalConfig(join(root,'config.json'))
    budget=createBiliReadBudget({dataDir:runtime,getObservationScope:()=>before.generation,getLimits:()=>({minuteLimit:cfg.biliReadMinuteLimit,hourLimit:cfg.biliReadHourLimit}),logger:{warn(){}}})
    if(signal?.aborted)return reject('cancelled')
    update('verifying-existing-account');budget.acquire('account-nav')
    const proof=await verifyBiliCredential(credential,{fetchImpl:async(url,options)=>{
      const response=await fetchImpl(url,{...options,redirect:'error'})
      return {ok:response.ok,status:response.status,json:async()=>{
        const body=await response.json()
        // Preserve actual business rejection evidence hidden by the existing
        // nav verifier's generic invalid-login error. No extra HTTP request.
        if(Number.isInteger(body?.code)&&body.code!==0)budget.noteError(Error('code='+body.code),'account-nav')
        return body
      }}
    }})
    if(proof.uid!==before.activeUid||!current())return reject('account-binding-changed')
    if(signal?.aborted)return reject('cancelled')
    update('connecting');budget.acquire('notification-ws')
    if(!current())return reject('account-binding-changed')
    const socket=openSocket(endpoint,nativeSocketOptions(credential));closed=false
    const result=await observeNativeNotification({socket,expectedUid:proof.uid,onStage:update,isCurrent:current,signal})
    closed=result.closed===true
    if(result.reason==='platform-rejected'&&Number.isInteger(result.platformCode))budget.noteError(Error('code='+result.platformCode),'notification-ws')
    if(!current())return reject('account-binding-changed')
    return result
  }catch(error){
    // Never emit raw network errors, file names, credentials or identifiers.
    if(stage==='verifying-existing-account')budget?.noteError(error,'account-nav')
    return reject(error?.name==='BiliReadDeferredError'?'shared-read-protection':error?.code==='LEDGER_BUSY'?'instance-busy':stage==='local-check'?'local-binding-unavailable':stage==='verifying-existing-account'?'account-verification-failed':'connection-unavailable')
  }finally{if(lease&&closed)lease()}
}
async function main(){
  const args=process.argv.slice(2)
  if(args.length!==1&&args.length!==3||args[0]!=='--verify-existing-login'||args.length===3&&args[1]!=='--boot-root'){
    console.log('用法：node tools/dev14-native-notification-probe.mjs --verify-existing-login [--boot-root <原 DSH 家目录下的 bili-duty>]');process.exitCode=1;return
  }
  const controller=new AbortController(),cancel=()=>controller.abort()
  process.once('SIGINT',cancel)
  try{
    const result=await runLocalNativeProbe({bootRoot:args[2]||originalStateDir(),signal:controller.signal,onStage:stage=>console.log(JSON.stringify({stage}))})
    console.log(JSON.stringify(result));process.exitCode=result.sameAccountNotification&&result.closed?0:2
  }finally{process.removeListener('SIGINT',cancel)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('原生连接验证未完成。');process.exitCode=1})
