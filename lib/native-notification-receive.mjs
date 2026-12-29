import {hostFetch,openNotificationSocket} from './host-network.mjs'
// Host-owned transport only. The existing scheduler, account binding, budget,
// and durable DM queue own all reads, permissions, decisions and settlement.
import {createNotificationLifecycle} from './notification-receive-lifecycle.mjs'
import {nativeNotificationEndpoint,nativeSocketOptions,observeNativeNotification} from './native-notification-probe.mjs'
import {localRestoreCredentialDigest,verifyBiliCredential} from './account-binding.mjs'

const RETRY_MS=60*60_000 // existing receive recovery interval
const terminalReasons=new Set(['platform-rejected','platform-kick-out','account-notification-mismatch'])
const networkReasons=new Set(['transport-error','transport-closed','heartbeat-timeout','heartbeat-failed','connection-verification-timeout','connection-unavailable'])
export function createNativeNotificationReceive({getScope,getCredential,canRun,canRecover=()=>false,readBudget,onContact,onUnknown=()=>false,onRestriction=()=>{},onDiagnostic=()=>{},now=Date.now,fetchImpl=hostFetch,openSocket=openNotificationSocket,observe=observeNativeNotification}={}){
  let job=null,retry=null,terminal=null,disposed=false,last=null,uncertainClose=false
  const scope=()=>{try{const s=getScope();return s?.tag&&s?.uid&&Number.isSafeInteger(s.generation)?s:null}catch{return null}}
  const same=(a,b)=>Boolean(a&&b&&a.tag===b.tag&&a.uid===b.uid&&a.generation===b.generation&&(b.integrationRevision===undefined||a.integrationRevision===b.integrationRevision))
  const allowed=(recovery=false)=>{try{return !disposed&&(recovery?canRecover():canRun())===true}catch{return false}}
  const current=j=>{try{return job===j&&!j.controller.signal.aborted&&allowed(j.recovery!==null)&&same(j.scope,scope())&&localRestoreCredentialDigest(getCredential())===j.digest}catch{return false}}
  const report=(reason)=>{try{onDiagnostic('原生实时接收：'+reason)}catch{}}
  const reconcile=()=>{const s=scope();if(job&&!current(job))job.controller.abort();if(retry&&!same(retry.scope,s))retry=null;if(terminal&&!same(terminal.scope,s))terminal=null;if(last&&!same(last.scope,s))last=null}
  const waitRetry=(s,reason,awaitHttp=false)=>{const t=now();retry={scope:s,since:t,nextAt:t+RETRY_MS,awaitHttp,reason}}
  const noteHttpSuccess=(s,startedAt)=>{if(retry?.awaitHttp&&same(retry.scope,scope())&&same(retry.scope,{...s,uid:scope()?.uid})&&startedAt>=retry.since){retry={...retry,nextAt:now(),awaitHttp:false,early:true};return true}return false}
  const noteHttpNetworkFailure=(s,startedAt)=>{if(retry&&!retry.awaitHttp&&same(retry.scope,{...s,uid:scope()?.uid})&&startedAt>=retry.since){retry={...retry,since:now(),awaitHttp:true};return true}return false}
  function launch(recovery=null){
    reconcile();const s=scope();if(!s||job||(!recovery&&terminal)||uncertainClose||!allowed(recovery!==null)||readBudget.status().blocked||(!recovery&&retry&&retry.nextAt>now()))return false
    let credential,digest;try{credential=getCredential();digest=localRestoreCredentialDigest(credential);if(String(credential.dedeuserid)!==s.uid)return}catch{return}
    const controller=new AbortController(),life=createNotificationLifecycle({accountTag:s.tag,generation:s.generation}),token=life.begin()
    const j={scope:s,digest,controller,life,token,recovery,early:retry?.early===true,stage:'verifying-existing-account',sameAccount:false,heartbeat:false,lastHeartbeatAt:null,lastNotificationAt:null,lastCommandCandidateAt:null,commandCandidateCount:0,socialReady:false,socialCounterChangeObserved:false,verifiedAt:null,done:null};job=j;retry=null
    const ready=()=>{if(current(j))life.ready(token,{requestCatchUp:true})}
    j.done=(async()=>{
      let result={reason:'connection-unavailable',closed:true},socketStarted=false,restrictionNoted=false
      try{
        readBudget.acquire('account-nav')
        const proof=await verifyBiliCredential(credential,{fetchImpl:async(url,options)=>{
          const response=await fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.any([options.signal,controller.signal])})
          if([403,412,429].includes(response.status)){result={reason:'platform-rejected',platformCode:response.status,closed:true};readBudget.noteError(Error('HTTP '+response.status),'account-nav');restrictionNoted=true}
          if(response.status===401)result={reason:'credential-expired',closed:true}
          return {ok:response.ok,status:response.status,json:async()=>{const body=await response.json();if(body?.code===0&&body?.data?.isLogin===false)result={reason:'credential-expired',closed:true};if(body?.code===0&&body?.data?.isLogin===true&&String(body?.data?.mid)!==s.uid)result={reason:'account-notification-mismatch',closed:true};if(Number.isInteger(body?.code)&&body.code!==0){readBudget.noteError(Error('code='+body.code),'account-nav');restrictionNoted=true;if(body.code===-101)result={reason:'credential-expired',closed:true};else if([-509,-412,-352,429].includes(body.code))result={reason:'platform-rejected',platformCode:body.code,closed:true}}return body}}
        }})
        if(proof.uid!==s.uid){result={reason:'account-notification-mismatch',closed:true};return}
        if(!current(j))return
        j.verifiedAt=now();readBudget.acquire('notification-ws');j.stage='connecting'
        if(!current(j))return
        const socket=openSocket(nativeNotificationEndpoint,nativeSocketOptions(credential));socketStarted=true
        result=await observe({socket,expectedUid:s.uid,isCurrent:()=>current(j),signal:controller.signal,continuous:!recovery,
          onStage:stage=>{j.stage=stage},onHeartbeat:()=>{if(current(j)){j.heartbeat=true;j.lastHeartbeatAt=now()}},
          onNotification:({contactUid,commandShapeCandidate=false,commandOnly=false})=>{
            if(!current(j))return
            j.sameAccount=true;j.lastNotificationAt=now();ready()
            if(commandShapeCandidate===true){
              // The old official data observer used a single generic unread refresh,
              // not category-specific messages. Keep the existing ledger/revision contract.
              j.lastCommandCandidateAt=now();j.commandCandidateCount++
              life.requestRefresh(token,j.commandCandidateCount)
              report('same-account-command-candidate')
            }
            // Persist the identity-only hint before returning. If unavailable,
            // retain the original unknown discovery obligation instead.
            let identified=false
            if(contactUid&&contactUid!==s.uid)try{identified=onContact(s,contactUid)===true}catch{}
            // The pure refresh command requests counts, not a DM list or invented sender.
            // Mixed/unknown payloads keep the original discovery obligation.
            if(!identified&&!(commandShapeCandidate&&commandOnly)){let recorded=false;try{recorded=onUnknown(s)===true}catch{}if(!recorded)life.acceptHint(token,'dm')}
          }})
      }catch(e){if(result.reason==='connection-unavailable'&&e?.name==='BiliReadDeferredError')result={reason:'shared-read-protection',closed:true};else if(socketStarted)result={reason:'connection-unavailable',closed:false}}
      finally{
        life.close();if(job===j){
          if(result.closed!==true)uncertainClose=true
          if(recovery){
            const proved=result.closed===true&&result.reason==='verified-notification'&&result.sameAccountNotification===true&&current(j)
            let committed=false;try{committed=recovery.finish(s,proved)===true}catch{}
            if(committed){terminal=null;retry=null;last=null;try{onUnknown(s)}catch{}report('explicit-recovery-verified')}
            else{report('explicit-recovery-not-verified');if(result.platformCode!==undefined&&!restrictionNoted)try{readBudget.noteError(Error('code='+result.platformCode),'notification-ws')}catch{}}
          }else if(same(s,scope())&&!controller.signal.aborted&&!disposed){
            last={scope:s,reason:result.reason,verifiedAt:j.verifiedAt}
            if(terminalReasons.has(result.reason)||result.reason==='credential-expired'){
              terminal={scope:s,reason:result.reason};if(result.platformCode!==undefined&&!restrictionNoted)try{readBudget.noteError(Error('code='+result.platformCode),'notification-ws')}catch{}
              try{onRestriction(s,result.reason,result.platformCode)}catch{}report(result.reason)
            }else{waitRetry(s,result.reason,networkReasons.has(result.reason)&&!j.early);report(result.reason)}
          }
          job=null
        }
      }
    })()
    return true
  }
  const maintain=()=>launch()
  const recover=finish=>typeof finish==='function'&&launch({finish})===true
  // No browser launch and no independent request timer. Scheduler uses the
  // same source contract; social handoff uses the authenticated heartbeat and committed baseline, not incoming traffic.
  function source(s){
    reconcile();const a=scope();if(!a||a.tag!==s?.tag||a.generation!==s?.generation)return null
    if(terminal||job?.recovery)return {accountTag:a.tag,generation:a.generation,dm:{mode:'blocked'},social:{mode:'blocked'}}
    if(!job||!current(job))return {accountTag:a.tag,generation:a.generation,dm:{mode:'http'},social:{mode:'http'}}
    const j=job,r=j.life.source(s);if(!r)return null
    // A quiet connection may become ready after independently verified login,
    // a correlated heartbeat and the existing committed HTTP baseline. No new
    // inbound message or additional probe is required for normal initialization.
    const confirm=j.heartbeat&&j.verifiedAt!==null&&r.dm.mode==='http'
    const revision=r.refresh?.social
    const confirmSocial=!j.socialReady&&j.heartbeat&&j.verifiedAt!==null
    return {...r,dm:{...r.dm,catchUpKey:j.token},acknowledge:()=>current(j)&&r.acknowledge(),...(r.catchUp?{catchUpLanes:{dm:true}}:{}),
      social:{mode:j.socialReady?'push':'http',snapshot:r.social.snapshot,catchUpKey:j.token},
      ...(r.completeRefresh?{completeRefresh:(lane,{observedChange}={})=>{
        if(!current(j)||!r.completeRefresh(lane))return false
        if(lane==='social'&&observedChange===true)j.socialCounterChangeObserved=true
        return true
      }}:{}),
      ...(confirmSocial?{confirmSocialHttpBaseline:()=>{
        if(!current(j)||!j.heartbeat||j.life.source(s)?.refresh?.social!==revision)return false
        j.socialReady=true;report('social-heartbeat-baseline-handoff');return true
      }}:{}),
      ...(confirm?{confirmDmHttpBaseline:()=>{if(!current(j)||!j.heartbeat)return false;return j.life.ready(j.token)}}:{})}
  }
  const status=()=>{reconcile();const j=job&&current(job)?job:null;return {source:'native',observedAt:now(),lastHeartbeatAt:j?.lastHeartbeatAt??null,lastNotificationAt:j?.lastNotificationAt??null,lastCommandCandidateAt:j?.lastCommandCandidateAt??null,commandCandidateCount:j?.commandCandidateCount??0,socialNativeReady:j?.socialReady===true,socialNativeVerified:j?.socialCounterChangeObserved===true,phase:terminal?'blocked':j?.socialReady?'push':j?.life.status().mode??'http',stage:j?.stage??null,reason:terminal?.reason??last?.reason??null,verifiedAt:j?.verifiedAt??null,heartbeatConfirmed:j?.heartbeat===true,sameAccountNotification:j?.sameAccount===true,connected:j?.socialReady===true||j?.life.status().mode==='push',retryAt:retry?.nextAt??null,awaitHttp:retry?.awaitHttp===true,closingUnconfirmed:uncertainClose,busy:job!==null,recovering:job?.recovery!==null&&job?.recovery!==undefined}}
  const stop=async()=>{const j=job;if(j){j.controller.abort();await j.done}return !uncertainClose}
  return {maintain,recover,source,status,noteHttpSuccess,noteHttpNetworkFailure,stop,async shutdown(){disposed=true;return await stop()}}
}
