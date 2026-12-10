// Browser-owned session remains outside the Life data/backup tree.
// Setup and automatic host receive share one job; no new social dispatch.
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
import {findBrowser,runManagedBrowser} from '../tools/dev13-managed-browser-receive.mjs'
import {createBrowserNotificationHandoff,hasCurrentReceiveProof} from './browser-notification-handoff.mjs'
import {readLocalConfig,writeLocalConfig} from './state.mjs'

// One hour between unsuccessful automatic attempts while HTTP is the fallback.
// The existing maintenance tick owns launch; no independent polling timer.
const RECEIVE_RETRY_MS=60*60_000
const manualFailure=new Set(['login-required','account-mismatch','platform-refused','platform-or-login-refused','unexpected-browser-page','invalid-isolated-profile','profile-lock-or-already-exists'])
// A CDP timeout is ambiguous, not proof of an internet outage. A new verified
// HTTP response can justify ONE earlier recheck of a potentially transient failure.
const transientFailure=new Set(['browser-command-timeout','identity-response-unavailable','official-page-navigation-failed','browser-pipe-lost','browser-target-detached','browser-exited','browser-pipe-closed','browser-start-or-navigation-failed','receive-disconnected'])
export function createBrowserLoginManagement({profileRoot,getAccount,getAccountTag,canStart,canReceive=canStart,runBrowser=runManagedBrowser,resolveBrowser=findBrowser,renderQr,readBudget=null,receiveIntentFile=null,receiveRequested=canReceive,automaticLoginReceive=false,now=Date.now,onReceiveDiagnostic=()=>{},onDmDelta=()=>false,hostOwnsDmDelta=false,allowAutomaticStart=()=>true}={}){
  let job=null,record=null,disposed=false,receiveRestriction=null,attemptedKey=null,evidence=null,replacing=false,operationEpoch=0
  // Production uses the saved browser profile plus real identity verification.
  // The old preference file remains a durable terminal restriction record;
  // legacy explicitly started callers retain their old resume semantics.
  let wanted=null,pending=false,recoveryUsed=false,intentError=null,revocationPending=false,priorityKey=null,retry=null
  const readKinds=new Set(['dm-list','dm-delta','dm-unread','social-unread','dm-messages','browser-ack-sessions','mcp:bili_received_replies','mcp:bili_received_at_and_likes'])
  const safeRefusal=d=>d&&(readKinds.has(d.kind)||['websocket-handshake','identity-nav','notification-counter'].includes(d.kind))?{kind:d.kind,status:[403,412,429,200].includes(d.status)?d.status:null,code:[-412,-352,-509,429].includes(d.code)?d.code:null}:null
  // A refusal belongs to the character + verified platform account, not to a
  // particular credential generation. Jobs/receipts/confirmation IDs still
  // bind the exact generation. Keep other accounts in the SAME durable record.
  const bindingKey=key=>typeof key==='string'&&key.lastIndexOf(':')>0?key.slice(0,key.lastIndexOf(':')):null
  const platformRestrictions=new Map()
  const restrictionRecord=r=>({key:r.originalKey??r.key,tag:r.tag,reason:r.reason,stopReason:r.stopReason,at:r.at,detail:r.detail})
  const decodeRestriction=r=>{
    if(typeof r?.key!=='string'||!bindingKey(r.key)||typeof r.reason!=='string')throw Error('invalid-receive-restriction')
    return {key:r.key,tag:typeof r.tag==='string'?r.tag:null,reason:r.reason,stopReason:r.stopReason??null,at:Number.isSafeInteger(r.at)&&r.at>0?r.at:null,detail:safeRefusal(r.detail)}
  }
  const restored=(r,key=r.key)=>({...r,key,originalKey:r.key,restored:true,recoveryId:randomUUID()})
  if(receiveIntentFile){try{
    const saved=readLocalConfig(receiveIntentFile)
    if(automaticLoginReceive){
      if(saved.otherPlatformRestrictions!==undefined){
        if(!Array.isArray(saved.otherPlatformRestrictions))throw Error('invalid-receive-restrictions')
        for(const raw of saved.otherPlatformRestrictions){const r=decodeRestriction(raw);if(r.reason!=='platform-denied'||platformRestrictions.has(bindingKey(r.key)))throw Error('invalid-receive-restrictions');platformRestrictions.set(bindingKey(r.key),r)}
      }
      if(saved.state==='restricted'){
        const r=decodeRestriction(saved);receiveRestriction=restored(r)
        if(r.reason==='platform-denied')platformRestrictions.set(bindingKey(r.key),r)
      }
    }else if(saved.state==='resume'&&typeof saved.key==='string') {wanted=saved.key;pending=true}
  }catch{intentError='receive-preference-unavailable'}}
  const persist=(state,key=null,extra={},clearedScope=null)=>{
    if(!receiveIntentFile)return true
    try{
      const others=automaticLoginReceive?[...platformRestrictions.entries()].filter(([scope])=>scope!==clearedScope&&!(state==='restricted'&&extra.reason==='platform-denied'&&scope===bindingKey(key))).map(([,r])=>restrictionRecord(r)):[]
      writeLocalConfig(receiveIntentFile,{state,key,...extra,...(others.length?{otherPlatformRestrictions:others}:{})});intentError=null;return true
    }catch{intentError='receive-preference-unavailable';return false}
  }
  const revoke=()=>{const had=Boolean(wanted)||revocationPending;wanted=null;pending=false;priorityKey=null;if(automaticLoginReceive)return true;revocationPending=had&&!persist('disabled');return !revocationPending}
  const restrict=(j,reason,stopReason)=>{
    const previous=receiveRestriction?.key===j.scope.key?restrictionRecord(receiveRestriction):null
    receiveRestriction={key:j.scope.key,tag:j.accountTag??null,reason,stopReason,at:now(),detail:j.refusalDetail??null,restored:false,recoveryId:randomUUID()}
    if(automaticLoginReceive&&reason==='platform-denied')platformRestrictions.set(bindingKey(j.scope.key),restrictionRecord(receiveRestriction))
    if(automaticLoginReceive)persist('restricted',j.scope.key,{tag:receiveRestriction.tag,reason,stopReason,at:receiveRestriction.at,detail:receiveRestriction.detail,...(previous?{previousRestriction:previous}:{})})
    if(reason==='platform-denied'){try{onReceiveDiagnostic('实时接收保护已保存：'+stopReason+(receiveRestriction.detail?' / '+receiveRestriction.detail.kind+' / HTTP '+(receiveRestriction.detail.status??'未知')+' / code '+(receiveRestriction.detail.code??'未知'):' / 来源细节未知')+'；不自动重试或 HTTP 降级')}catch{}}
  }
  const requested=()=>{try{return receiveRequested()===true}catch{return false}}
  const permitted=()=>{try{return canStart()===true&&canReceive()===true}catch{return false}}
  const account=()=>{try{const a=getAccount();if(a?.blocked||!a?.activeUid||!a?.characterId)return null;return {uid:String(a.activeUid),generation:a.generation,key:`${a.characterId}:${a.activeUid}:${a.generation}`,profile:validateLocalDataPath(join(profileRoot,a.characterId,String(a.activeUid)),{allowMissing:true})}}catch{return null}}
  const profileSaved=a=>{try{return Boolean(a&&storagePathEntry(join(a.profile,'.dafeiyu-receive-profile'))?.isFile())}catch{return false}}
  const current=j=>{try{return !disposed&&account()?.key===j.scope.key&&(!j.handoff||getAccountTag()===j.accountTag)}catch{return false}}
  const receiveCurrent=j=>{try{return job===j&&current(j)&&!j.controller.signal.aborted&&canStart()===true&&((!j.handoff&&!j.recovery)||canReceive()===true)&&(!j.recovery||requested())}catch{return false}}
  // Only the owning host may pass this source to its existing scheduler.
  // An absent or obsolete job is unknown, not permission for HTTP fallback.
  const receiveSource=scope=>{
    reconcile();const j=job;if(priorityPending()||j?.recovery&&!j.recovered)return null;const source=j?.handoff&&receiveCurrent(j)?j.handoff.source(scope):null
    if(!source)return null
    // A scheduler may hold the receipt across asynchronous ledger writes.
    // Apply the same host binding and read protection at acknowledgement,
    // not only when the snapshot was obtained or the next timer reconciles.
    return {...source,acknowledge(){reconcile();return receiveCurrent(j)&&source.acknowledge()},...(source.completeRefresh?{completeRefresh(lane){reconcile();return receiveCurrent(j)&&source.completeRefresh(lane)}}:{}),...Object.fromEntries(['confirmDmHttpBaseline','confirmSocialHttpBaseline'].filter(k=>typeof source[k]==='function').map(k=>[k,()=>{reconcile();if(!receiveCurrent(j)||!source[k]())return false;if(j.handoff.status().transport.mode==='push'){j.phase='receiving';j.wasLive=true}return true}]))}
  }
  // The scheduler selects the existing source only while the host owns a
  // receive job. A restriction stays authoritative throughout a single explicit
  // recovery attempt, until fresh same-account WebSocket evidence is saved.
  const protection=()=>{const a=account();return a&&(receiveRestriction?.key===a.key?receiveRestriction:automaticLoginReceive&&intentError?{key:a.key,reason:'receive-preference-unavailable'}:null)}
  const budgetPaused=()=>{try{return readBudget?.status?.()?.blocked===true}catch{return false}}
  const priorityPending=()=>Boolean(allowAutomaticStart()&&automaticLoginReceive&&priorityKey&&account()?.key===priorityKey&&requested()&&!protection())
  const scopeMatches=(scope,a)=>Boolean(a&&scope?.generation===a.generation&&scope?.tag===getAccountTag?.())
  const scheduleRetry=(scope,reason,{awaitHttp=false,attempting=false}={})=>{
    if(!automaticLoginReceive||disposed||!scope||account()?.key!==scope.key||!requested()||protection()||manualFailure.has(reason))return
    const at=now();retry={key:scope.key,since:at,nextAt:at+RECEIVE_RETRY_MS,hourAt:at+RECEIVE_RETRY_MS,awaitHttp,attempting,reason,trigger:'hourly'}
    if(!attempting)try{onReceiveDiagnostic('实时接收未就绪：'+reason+'；'+(awaitHttp?'等待原通知 HTTP 成功回执后优先恢复；':'保留受保护的 HTTP 备用；')+'下次定时恢复最早 '+new Date(retry.nextAt).toLocaleString())}catch{}
  }
  // A fresh, successful existing notification read is evidence of HTTP
  // connectivity, never evidence of WebSocket readiness or account recovery.
  // It does not launch a browser and cannot consume/release a receipt.
  const noteHttpSuccess=(scope,startedAt)=>{
    reconcile();const a=account()
    if(!retry?.awaitHttp||retry.key!==a?.key||!scopeMatches(scope,a)||!requested()||protection()||!Number.isSafeInteger(startedAt)||startedAt<retry.since)return false
    retry={...retry,nextAt:now(),awaitHttp:false,trigger:'verified-http'};try{onReceiveDiagnostic('当前账号通知 HTTP 已成功核验；预约优先恢复 WebSocket，不新增连通性探测')}catch{}return true
  }
  // A new actual notification-network failure re-arms the early wake even
  // after a previous non-network attempt failed. Repeated offline failures do
  // not postpone the hourly deadline or create a restart loop.
  const noteHttpNetworkFailure=(scope,startedAt)=>{
    reconcile();const a=account()
    if(!retry||retry.key!==a?.key||!scopeMatches(scope,a)||!requested()||protection()||!Number.isSafeInteger(startedAt)||startedAt<retry.since)return false
    const changed=!retry.awaitHttp;retry={...retry,since:now(),nextAt:retry.hourAt,awaitHttp:true,trigger:'hourly'};if(changed)try{onReceiveDiagnostic('当前通知接口出现网络故障，等待新的成功回执后优先恢复 WebSocket')}catch{}return true
  }
  const retryDue=()=>Boolean(retry&&retry.key===account()?.key&&retry.nextAt<=now())
  const retryView=()=>retry&&retry.key===account()?.key&&!protection()?{retryAt:retry.nextAt,retryState:retryDue()?'ready':retry.awaitHttp?'waiting-http-evidence':retry.attempting?'connecting':'hourly-wait',retryReason:retry.reason,retryTrigger:retry.trigger}:{}

  // Pure projection: no receipt acknowledgement, no launch, no network request.
  const transportStatus=scope=>{
    reconcile();const a=account();if(disposed||!scopeMatches(scope,a))return {dm:'unknown',social:'unknown',adapterConfigured:false}
    if(protection())return {dm:'blocked',social:'blocked',adapterConfigured:true}
    if(priorityPending())return {dm:'blocked',social:'blocked',adapterConfigured:true,recoveryPending:true}
    if(job?.handoff&&receiveCurrent(job))return {...job.handoff.laneModes(),adapterConfigured:true}
    return {dm:'http',social:'http',adapterConfigured:false}
  }
  const schedulerSource=()=>{
    reconcile();if(disposed)return null
    if(protection()||priorityPending()){const key=account()?.key;return scope=>{
      reconcile();const a=account(),restricted=protection()||priorityPending();if(disposed||!restricted||a?.key!==key||!scopeMatches(scope,a))return null
      return {accountTag:scope.tag,generation:scope.generation,dm:{mode:'blocked'},social:{mode:'blocked'}}
    }}
    if(job?.handoff)return receiveSource
    return null
  }
  const receiveStatus=()=>{reconcile();const j=job;return j?.handoff&&receiveCurrent(j)?j.handoff.status():null}
  const reconcile=()=>{
    if(automaticLoginReceive&&(!requested()||attemptedKey!==account()?.key))attemptedKey=null
    if(evidence&&evidence.key!==account()?.key)evidence=null
    if(retry&&(retry.key!==account()?.key||!requested()||disposed))retry=null
    if(priorityKey&&(priorityKey!==account()?.key||!requested()))priorityKey=null
    if(!disposed&&wanted&&(account()?.key!==wanted||!requested())){revoke();if(job?.handoff)job.controller.abort()}
    if(job&&!job.controller.signal.aborted){let allowed=false;try{allowed=canStart()===true&&((!job.handoff&&!job.recovery)||canReceive()===true)&&(!job.recovery||requested())}catch{}
      if(!current(job)||!allowed){
        if(!disposed&&!allowed&&current(job)&&!job.handoff)job.reason??='login-setup-no-longer-allowed'
        if(!disposed&&job.handoff){
          const resume=automaticLoginReceive&&current(job)&&requested()&&!receiveRestriction&&!job.recovery&&budgetPaused()
          if(automaticLoginReceive&&current(job)&&requested()&&!receiveRestriction)attemptedKey=null
          revoke();if(resume)priorityKey=job.scope.key
        }
        job.controller.abort()
      }
    }
    const a=account();if(record&&record.key!==a?.key)record=null
    if(receiveRestriction&&receiveRestriction.key!==a?.key&&(!automaticLoginReceive||a))receiveRestriction=null
    if(automaticLoginReceive&&a&&!receiveRestriction){const saved=platformRestrictions.get(bindingKey(a.key));if(saved)receiveRestriction=restored(saved,a.key)}
    if(protection())retry=null
    if(allowAutomaticStart()&&automaticLoginReceive&&a&&!job&&!receiveRestriction&&!intentError&&requested()&&profileSaved(a)&&attemptedKey!==a.key&&budgetPaused())priorityKey=a.key
  }
  // Called only by the existing host maintenance tick, never by a status read.
  const maintain=()=>{
    reconcile();if(disposed||replacing||!permitted()||!requested()||automaticLoginReceive&&intentError)return
    const a=account();if(!a)return
    if(job){
      if(job.priorityDeadline&&job.priorityDeadline<=now()&&current(job)&&!job.controller.signal.aborted&&priorityPending()){
        job.proofTimedOut=true;job.reason='receive-retry-unverified';job.controller.abort();return
      }
      // Give the official page the first opportunity to reconnect. A stalled
      // job can be replaced only after its own exit; no parallel profile use.
      if(automaticLoginReceive&&retryDue()&&job.handoff&&current(job)&&!job.controller.signal.aborted&&(!job.recovery||job.recovered)&&!protection()){
        job.restartForRetry=true;job.controller.abort()
      }
      return
    }
    const due=allowAutomaticStart()&&automaticLoginReceive&&retryDue()&&!protection()&&profileSaved(a)
    if(due){wanted=a.key;pending=true;if(retry.trigger==='verified-http')priorityKey=a.key;try{onReceiveDiagnostic('开始自动实时接收核验：'+(retry.trigger==='verified-http'?'通知接口已恢复':'每小时恢复检查'))}catch{}}
    if(allowAutomaticStart()&&automaticLoginReceive&&profileSaved(a)&&!receiveRestriction&&attemptedKey!==a.key&&record?.phase!=='refused'){wanted=a.key;pending=true;recoveryUsed=false}
    if(!allowAutomaticStart()||!pending||!wanted)return
    if(receiveRestriction||!profileSaved(a)){revoke();retry=null;return}
    pending=false
    if(automaticLoginReceive)attemptedKey=a.key
    try{launch('receive',{automatic:true,retryAttempt:due||recoveryUsed})}catch{revoke();record={key:a.key,operation:'receive',phase:'error',reason:'receive-resume-failed'};scheduleRetry(a,'receive-resume-failed')}

  }
  const diagnostics=()=>{
    reconcile();const a=account(),j=job,active=j?.handoff&&receiveCurrent(j)?j.handoff.status():null
    const saved=a&&evidence?.key===a.key?evidence.data:null
    const restriction=a&&receiveRestriction?.key===a.key&&receiveRestriction.reason==='platform-denied'?receiveRestriction:null
    let readProtection=null;try{const b=readBudget?.status?.();if(b)readProtection={blocked:b.blocked===true,retryAt:Number.isSafeInteger(b.retryAt)?b.retryAt:0,dmIntervalMinutes:b.dmListIntervalMinutes}}catch{}
    return {phase:protection()?'blocked':active?.transport?.mode??(!a?'unknown':'http'),identity:active?.identity??'unverified',connection:active?.connection??'not-observed',verifiedAt:active?.verifiedAt??null,observerAttached:active?.officialObserverAttached===true,dmBaseline:active?.dmBaseline===true,dmBaselineSource:active?.dmBaselineSource??null,dmBaselineWait:active?.dmBaselineWait??null,socialBaseline:active?.socialBaseline===true,socialBaselineSource:active?.socialBaselineSource??null,socialBaselineWait:active?.socialBaselineWait??null,operation:replacing?'qr':j&&current(j)?j.mode:record?.key===a?.key?record?.operation??null:null,browserDiagnostic:j&&current(j)?j.browserDiagnostic:record?.key===a?.key?record?.browserDiagnostic??null:null,reason:active?.stopReason??(j&&current(j)?j.reason:null)??(record?.key===a?.key?record?.reason:null)??(a&&receiveRestriction?.key===a.key?receiveRestriction.stopReason:null)??null,productionConnected:!protection()&&active?.transport?.mode==='push',...(saved??{}),browserReads:active&&j?.browserReads?j.browserReads:null,readProtection,...retryView(),...(restriction?{receiveRestriction:{restored:restriction.restored===true,at:restriction.at??null,detail:restriction.detail??null},restrictionKind:restriction.detail?.code===-509||restriction.detail?.code===429||restriction.detail?.status===429?'rate-limit':restriction.detail?'platform-or-verification':'unknown'}:{})}
  }
  const status=({includeQr=false}={})=>{
    reconcile();const a=account(),saved=profileSaved(a),same=record?.key===a?.key?record:null
    let available=false;try{available=Boolean(a&&!disposed&&canStart()===true&&(!automaticLoginReceive||!intentError))}catch{}
    const restricted=a&&receiveRestriction?.key===a.key?receiveRestriction:null
    const recoveryAvailable=Boolean(automaticLoginReceive&&restricted?.reason==='platform-denied'&&!intentError&&!job&&!replacing&&available&&permitted()&&requested())
    const active=Boolean(job),owned=active&&current(job)
    const receive=receiveStatus();let receiveAvailable=false;try{receiveAvailable=available&&saved&&canReceive()===true&&!receiveRestriction&&same?.phase!=='refused'}catch{}
    return {ok:true,available,profileSaved:saved,automaticLoginReceive,recoveryAvailable,recoveryId:recoveryAvailable?restricted.recoveryId:null,recoveryFailed:same?.recoveryFailed===true,recovering:owned&&job.recovery===true&&!job.recovered,diagnostics:diagnostics(),autoReceiveEnabled:Boolean(wanted&&a?.key===wanted),autoReceivePending:Boolean(pending&&a?.key===wanted||priorityPending()),recoveryPending:priorityPending(),autoReceiveError:intentError,phase:replacing?'stopping':active?(owned?(job.controller.signal.aborted?'stopping':job.phase):'stopping'):(same?.phase??(restricted?.reason==='platform-denied'?'refused':restricted?.reason==='account-mismatch'?'account-mismatch':saved?'saved-unverified':'not-configured')),verifiedAt:receive?.verifiedAt??same?.verifiedAt??null,operation:replacing?'qr':owned?job.mode:same?.operation??null,reason:(owned?job.reason:null)??same?.reason??restricted?.stopReason??null,qrDiagnostic:owned?job.qrDiagnostic:same?.qrDiagnostic??null,browserDiagnostic:owned?job.browserDiagnostic:same?.browserDiagnostic??null,busy:active||replacing,receiveAvailable,receive,productionConnected:!protection()&&receive?.transport?.mode==='push',...(includeQr&&owned&&!job.controller.signal.aborted&&job.phase==='qr-waiting'&&job.qr?{qr:job.qr}:{})}
  }
  function launch(mode,{automatic=false,recovery=false,retryAttempt=false}={}){
    reconcile();const scope=account();if(disposed||!scope||canStart()!==true)throw Error('当前账号或读取保护状态不允许启动网页登录设置')
    if(job||replacing)throw Error('浏览器操作尚未结束，请先停止或等待退出')
    if(recovery){if(!automaticLoginReceive||!['receive','qr'].includes(mode)||receiveRestriction?.key!==scope.key||receiveRestriction.reason!=='platform-denied'||intentError||!permitted()||!requested())throw Error('当前账号、总开关或读取保护不允许恢复核验')}
    else if(record?.key===scope.key&&record?.phase==='refused'||automaticLoginReceive&&receiveRestriction?.key===scope.key&&receiveRestriction.reason==='platform-denied')throw Error('平台已拒绝本次接入，停止实验，不自动重试')
    if(mode==='receive'&&(canReceive()!==true||!requested()))throw Error('当前总开关或接收能力不允许启动实时接收')
    if(automaticLoginReceive&&intentError)throw Error('接收保护记录不可读取，请检查本地配置权限')
    if(mode==='receive'&&receiveRestriction?.key===scope.key&&!recovery)throw Error('浏览器接收仍受原连接限制，需先处理该限制')
    if(mode==='qr'&&typeof renderQr!=='function')throw Error('二维码绘制能力未就绪')
    if((mode==='verify'||mode==='receive')&&!profileSaved(scope))throw Error('尚未保存浏览器会话，请先扫码登录')
    // Use the original scheduler's account tag, not a second identity store.
    // The existing scheduler consumes this host-owned job.
    let accountTag,handoff
    if(mode==='receive'){
      accountTag=getAccountTag?.()
      if(!/^[a-f0-9]{16}$/.test(accountTag??'')||typeof readBudget?.acquire!=='function')throw Error('browser-receive-binding-unavailable')
      handoff=createBrowserNotificationHandoff({accountTag,generation:scope.generation,fallbackOnTechnicalError:automaticLoginReceive,independentLanes:automaticLoginReceive})
    }
    if(automaticLoginReceive)attemptedKey=scope.key
    if(mode!=='receive'){retry=null;if(!revoke())throw Error('无法撤销长期接收设置，请检查本地配置权限')}
    let browser;try{browser=resolveBrowser()}catch(error){handoff?.close();if(mode==='receive')revoke();record={key:scope.key,operation:mode,phase:recovery?'refused':'error',recoveryFailed:recovery,reason:error?.message==='root-sandbox-required'?'root-sandbox-required':'browser-not-found'};if(mode==='receive'&&!recovery)scheduleRetry(scope,record.reason);return status()}
    if(receiveIntentFile&&mode==='receive'&&!automaticLoginReceive){
      if(!persist('active',scope.key)){handoff.close();revoke();throw Error('无法保存长期接收设置，请检查本地配置权限')}
      wanted=scope.key;pending=false;revocationPending=false;if(!automatic)recoveryUsed=false
    }
    if(automaticLoginReceive&&mode==='receive'){wanted=scope.key;pending=false;if(!automatic)recoveryUsed=false}
    const j={scope,mode,recovery,retryAttempt,restartForRetry:false,priorityDeadline:0,proofTimedOut:false,recovered:false,frameCount:0,controller:new AbortController(),phase:mode==='login'?'opening':mode==='qr'?'opening-qr':mode==='receive'?'receive-starting':'verifying',accountTag,handoff,proof:false,reason:null,timer:null,done:null,qr:null,qrEpoch:0,autoVerify:false,qrDiagnostic:null,browserDiagnostic:null,wasLive:false};job=j;record=null
    if(handoff&&!recovery)scheduleRetry(scope,'receive-proof-pending',{attempting:true})
    if(handoff)j.controller.signal.addEventListener('abort',()=>handoff.close(),{once:true})
    const arm=(delay,reason)=>{clearTimeout(j.timer);j.timer=setTimeout(()=>{j.reason=reason;j.qr=null;j.controller.abort()},delay);j.timer.unref?.()}
    // One explicitly confirmed recovery; leave the old durable restriction in
    // force until actual identity + WebSocket receive + official observer proof.
    // No HTTP fallback or scheduler receipts during this attempt.
    const finishRecovery=state=>{
      if(!j.recovery||j.recovered||!receiveCurrent(j)||!hasCurrentReceiveProof(state))return
      const old=receiveRestriction;if(!old||old.key!==scope.key)return
      if(!persist('verified',scope.key,{lastRestriction:restrictionRecord(old),recoveredAt:now()},bindingKey(scope.key))){j.reason='receive-preference-unavailable';j.controller.abort();return}
      platformRestrictions.delete(bindingKey(scope.key));receiveRestriction=null;j.recovered=true;clearTimeout(j.timer);j.timer=null
      try{onReceiveDiagnostic('实时接收恢复核验成功：当前账号身份、WebSocket 收帧及官方监听已核验；历史拒绝证据保留，继续原预算与接收基线核对')}catch{}
    }
    const onLoginState=state=>{
      if(job!==j||!current(j)||j.controller.signal.aborted)return
      if(j.recovery&&!receiveCurrent(j)){j.controller.abort();return}
      if(state.phase==='opening-qr'){j.qr=null;j.qrEpoch++;j.phase=state.phase;return}
      if(state.phase==='qr-waiting'){
        j.phase=state.phase;j.qr=null;const epoch=++j.qrEpoch;arm(180000,'qr-expired')
        Promise.resolve().then(()=>renderQr(state.url)).then(qr=>{
          if(job!==j||!current(j)||j.controller.signal.aborted||j.qrEpoch!==epoch||j.phase!=='qr-waiting'||j.recovery&&!receiveCurrent(j))return
          if(typeof qr==='string'&&qr.startsWith('data:image/png;base64,'))j.qr=qr
          else {j.reason='qr-render-failed';j.controller.abort()}
        },()=>{if(job===j&&current(j)&&j.qrEpoch===epoch&&!j.controller.signal.aborted){j.reason='qr-render-failed';j.controller.abort()}});return
      }
      j.qr=null;j.qrEpoch++
      if(state.phase==='qr-scanned'){j.phase=state.phase;return}
      if(state.phase==='qr-confirmed'||state.phase==='qr-redirect-verify'){j.autoVerify=true;j.phase='stopping';return}
      j.reason=state.phase
    }
    const observe=state=>{
      if(job!==j||!current(j)||j.proof||j.controller.signal.aborted)return
      if(j.handoff){
        // Preserve the real stop reason even if the shared budget was blocked
        // by this very response. Never accept a new snapshot after cancellation.
        if(j.handoff.status().stopReason)return
        if(!state.stopReason&&!receiveCurrent(j))return
        j.handoff.observe(state)
        const counts=state.traffic?.sharedReadAdmission?.byKind
        if(state.identity==='verified'&&!state.stopReason&&counts&&typeof counts==='object'){
          const safe={};for(const kind of ['dm-unread','social-unread','dm-list','dm-delta','dm-messages','browser-ack-sessions','mcp:bili_received_replies','mcp:bili_received_at_and_likes']){
            const row=counts[kind];if(!row)continue
            safe[kind]=Object.fromEntries(['admitted','deferred','reusedDeferral','completed','failed'].map(key=>[key,Number.isSafeInteger(row[key])&&row[key]>=0?row[key]:0]))
            if(kind==='browser-ack-sessions'&&Number.isSafeInteger(row.suppressedAck)&&row.suppressedAck>0)safe[kind].suppressedAck=row.suppressedAck
            if(kind==='dm-list'&&Number.isSafeInteger(row.suppressedDmList)&&row.suppressedDmList>0)safe[kind].suppressedDmList=row.suppressedDmList
            if(Number.isSafeInteger(row.suppressedBackground)&&row.suppressedBackground>0)safe[kind].suppressedBackground=row.suppressedBackground
          }j.browserReads=safe
        }
        if(state.identity==='verified'&&!state.stopReason){const data=receiptData(j);if(Number.isSafeInteger(state.verifiedAt))data.lastIdentityVerifiedAt=state.verifiedAt}
        if(state.identity==='verified'&&!state.stopReason&&Number.isSafeInteger(state.receivedFrames)&&state.receivedFrames>=j.frameCount){
          const delta=state.receivedFrames-j.frameCount;j.frameCount=state.receivedFrames
          if(delta&&Number.isSafeInteger(state.lastReceivedAt)){const d=receiptData(j);d.receivedFrames=(d.receivedFrames??0)+delta;d.lastFrameAt=state.lastReceivedAt}
        }
        const accepted=j.handoff.status(),transport=accepted.transport
        // Once the replacement has current verified connection + observer,
        // permit the original one-time budgeted counter handoff. No business hint required.
        if(priorityKey===j.scope.key&&hasCurrentReceiveProof(state)){priorityKey=null;j.priorityDeadline=0}
        if(accepted.stopReason&&accepted.stopReason!=='closed')j.reason=accepted.stopReason
        if(transport.mode==='push'||hasCurrentReceiveProof(state)){
          if(retry&&hasCurrentReceiveProof(state))try{onReceiveDiagnostic('实时接收已取得当前账号连接及官方监听证明，继续分通道基线交接')}catch{}
          j.wasLive=true;retry=null;j.retryAttempt=false
        }else if(j.wasLive&&!accepted.stopReason&&!retry&&(!j.recovery||j.recovered)){
          scheduleRetry(scope,'receive-disconnected',{awaitHttp:true})
        }
        if(transport.mode==='blocked'&&transport.reason!=='closed'){if(!j.recovery||j.recovered||['platform-refused','platform-or-login-refused'].includes(accepted.stopReason))restrict(j,automaticLoginReceive&&accepted.stopReason==='account-mismatch'?'account-mismatch':transport.reason,accepted.stopReason);revoke()}
        finishRecovery(state)
        j.phase=accepted.stopReason?'stopping':transport.mode==='push'?'receiving':'receive-starting'
        return
      }
      if(state.identity==='verified'&&mode==='verify'&&!state.stopReason){j.proof=true;receiptData(j).lastIdentityVerifiedAt=now();j.controller.abort()}else if(state.stopReason&&state.stopReason!=='closed')j.reason=state.stopReason
    }
    const receiptData=j=>{if(evidence?.key!==j.scope.key)evidence={key:j.scope.key,data:{observedSince:now()}};return evidence.data}
    const emit=row=>{if(job!==j)return;
      if(row.kind==='managed-browser-read-refused'&&current(j))j.refusalDetail=safeRefusal(row.detail);
      if(row.kind==='managed-browser-diagnostic'&&['system-libraries-missing','root-sandbox-required','disk-space','permission','process-exit-127','browser-executable-missing','unknown'].includes(row.diagnostic))j.browserDiagnostic=row.diagnostic;
      if(j.handoff&&receiveCurrent(j)&&j.handoff.status().identity==='verified'){
        if(row.kind==='managed-dm-delta-accepted'){try{onReceiveDiagnostic('官方私信增量会话响应已接管：'+Number(row.count)+' 个变化会话；独立全量核对义务不变')}catch{}}
        if(row.kind==='managed-browser-dm-list-suppressed'){try{onReceiveDiagnostic('浏览器私信列表已由宿主接管：本地取消后台 get_sessions，不占读取预算')}catch{}}
        if(row.kind==='managed-official-notify-hint'){const d=receiptData(j);d.officialHints=(d.officialHints??0)+1;d.lastOfficialHintAt=now();if(row.dm)d.lastOfficialDmHintAt=now();if(row.unread)d.lastUnreadHintAt=now()}
        if(row.kind==='browser-counter-applied'&&!row.first){if(row.lane==='dm'&&row.increased)receiptData(j).lastDmCounterIncreaseAt=now();if(row.lane==='social'){if(row.changed?.includes('replies'))receiptData(j).lastReplyCounterIncreaseAt=now();if(row.changed?.includes('mentions'))receiptData(j).lastMentionCounterIncreaseAt=now()}}
      }
      if(row.kind==='managed-receive-started'&&mode==='receive'&&!j.recovery&&priorityKey===scope.key&&!j.priorityDeadline)j.priorityDeadline=now()+30000;
      if(row.kind==='managed-login-window'&&current(j))j.phase='login-window';if(row.kind==='managed-qr-started'&&mode==='qr'&&!j.timer&&!j.autoVerify)arm(30000,'qr-unavailable');if(row.kind==='managed-receive-started'&&mode==='verify'&&!j.proof)arm(10000,'verify-timeout');if(row.kind==='managed-receive-started'&&j.recovery&&mode==='receive'&&!j.recovered)arm(30000,'receive-recovery-unverified');if(row.kind==='managed-browser-exited'&&!['operator-stop','qr-confirmed','qr-redirect-verify'].includes(row.reason)&&!(mode==='login'&&['login-window-closed','browser-exited'].includes(row.reason))&&!j.reason)j.reason=row.reason}
    const settle=code=>{
      if(code!==0){j.reason??=j.autoVerify?'browser-close-failed-after-qr':j.proof?'browser-close-failed-after-verification':'browser-start-failed';j.autoVerify=false}
      if(j.handoff&&!disposed&&wanted===scope.key){
        // Preserve the original single immediate recovery for a live process
        // exit. Production technical failures otherwise use the hourly policy;
        // legacy explicit callers retain their former stop/resume behavior.
        const recoverable=(!j.recovery||j.recovered)&&j.wasLive&&!j.controller.signal.aborted&&!receiveRestriction&&current(j)&&permitted()&&requested()&&['browser-exited','browser-pipe-lost','browser-target-detached'].includes(j.reason)
        if(j.restartForRetry){revoke()}
        else if(recoverable&&!recoveryUsed){recoveryUsed=true;pending=true;retry=null}
        else{
          revoke()
          if((!j.controller.signal.aborted||j.proofTimedOut)&&(!j.recovery||j.recovered)&&!receiveRestriction&&current(j)&&requested()&&!manualFailure.has(j.reason))scheduleRetry(scope,j.reason||'receive-ended',{awaitHttp:!j.retryAttempt&&!recoveryUsed&&transientFailure.has(j.reason)})
          else retry=null
        }
      }
      if(current(j)){
        const refused=['platform-refused','platform-or-login-refused'].includes(j.reason)
        const phase=refused?'refused':j.reason==='login-required'?'login-required':j.reason==='account-mismatch'?'account-mismatch':j.proof&&code===0?'verified':j.reason||code!==0?'error':profileSaved(scope)?'saved-unverified':'not-configured'
        if(automaticLoginReceive&&refused&&(receiveRestriction?.key!==scope.key||j.recovery&&mode==='qr'))restrict(j,'platform-denied',j.reason)
        if(phase==='verified'&&receiveRestriction?.key===scope.key&&(receiveRestriction.reason==='credential-expired'||automaticLoginReceive&&receiveRestriction.reason==='account-mismatch')){if(!automaticLoginReceive||persist('verified',scope.key))receiveRestriction=null}
        record={key:scope.key,operation:mode,phase:j.recovery&&!j.recovered?'refused':phase,recoveryFailed:j.recovery&&!j.recovered&&!j.autoVerify,reason:j.proof&&code===0?null:j.reason,verifiedAt:phase==='verified'?now():null,qrDiagnostic:j.qrDiagnostic,browserDiagnostic:j.browserDiagnostic}
        if(j.recovery&&!j.recovered&&!j.autoVerify){try{onReceiveDiagnostic('实时接收恢复核验未通过：'+(j.reason||'未取得完整接收证据')+'；保留原保护，不自动重试')}catch{}}
        if(automaticLoginReceive&&phase==='verified')attemptedKey=null
      }
    }
    j.done=Promise.resolve().then(()=>!receiveCurrent(j)?0:runBrowser({browser,profile:scope.profile,headless:mode!=='login',loginQr:mode==='qr',resetLogin:mode==='qr'&&profileSaved(scope),onLoginState:mode==='qr'?onLoginState:undefined,onQrDiagnostic:mode==='qr'?detail=>{if(job===j&&current(j)&&!j.controller.signal.aborted)j.qrDiagnostic=detail}:undefined,expectedUid:scope.uid,input:null,signal:j.controller.signal,emit,onReceiveState:observe,onDmDelta:hostOwnsDmDelta?undefined:rows=>mode==='receive'&&receiveCurrent(j)&&!protection()&&!priorityPending()&&onDmDelta({tag:j.accountTag,generation:j.scope.generation},rows)===true,observeOfficialNotifications:mode==='receive',...((mode==='verify'||mode==='receive')&&readBudget?{readBudget,isReadCurrent:()=>receiveCurrent(j),suppressDmList:()=>{
      if(mode!=='receive'||!receiveCurrent(j)||!j.handoff)return false
      const state=j.handoff.status()
      return state.identity==='verified'&&state.connection==='receiving'&&state.officialObserverAttached===true&&j.handoff.source({tag:j.accountTag,generation:j.scope.generation})?.dm?.mode==='push'
    },suppressBackgroundRead:kind=>{
      if(hostOwnsDmDelta&&kind==='dm-delta'&&mode==='receive')return true
      if(mode!=='receive'||!receiveCurrent(j)||!j.handoff)return false
      const state=j.handoff.status()
      if(state.identity!=='verified'||state.connection!=='receiving'||!state.officialObserverAttached)return false
      const source=j.handoff.source({tag:j.accountTag,generation:j.scope.generation})
      const lane=['dm-unread','dm-messages'].includes(kind)?'dm':['social-unread','mcp:bili_received_replies','mcp:bili_received_at_and_likes'].includes(kind)?'social':null
      if(!lane||source?.[lane]?.mode!=='push')return false
      // A real generic unread hint may still need a counter. The existing
      // handoff/scheduler owns this obligation; either can complete it.
      if(kind==='dm-unread'||kind==='social-unread')return source.refresh?.[lane]==null&&!(source.catchUp===true&&(source.catchUpLanes?source.catchUpLanes[lane]===true:true))
      // Detail bodies are not consumed by the receiver. The host reads
      // actual notifications under its existing scope, cursor and budget.
      return true
    }}:{})})).then(settle,error=>{j.reason??=error?.code==='EEXIST'?'profile-lock-or-already-exists':error?.message==='profile-lock-ownership-changed'?'profile-lock-or-already-exists':error?.message==='invalid-isolated-profile'?'invalid-isolated-profile':error?.code==='ENOENT'?'browser-not-found':j.autoVerify?'browser-close-failed-after-qr':j.proof?'browser-close-failed-after-verification':'browser-start-failed';if(error?.code==='EACCES'||error?.code==='EPERM')j.browserDiagnostic='permission';settle(1)}).finally(()=>{clearTimeout(j.timer);j.qr=null;j.handoff?.close();if(job===j){job=null;if(j.autoVerify&&current(j)&&!j.controller.signal.aborted){try{launch(j.recovery?'receive':'verify',{recovery:j.recovery})}catch{record={key:scope.key,operation:'verify',phase:j.recovery?'refused':'error',recoveryFailed:j.recovery,reason:'verify-start-failed'}}}}})
    return status()
  }
  const stopJob=async()=>{const j=job;if(j){j.autoVerify=false;j.qr=null;j.controller.abort();await j.done}}
  const stop=async()=>{operationEpoch++;retry=null;if(automaticLoginReceive)attemptedKey=account()?.key??null;const saved=revoke();await stopJob();if(!saved)throw Error('无法撤销长期接收设置，请检查本地配置权限');return status()}
  // Explicit replacement only: close the existing receive job before opening
  // a fresh QR, preserving the profile lock and the account/permission fence.
  const restartQr=async({waitForExit=true}={})=>{
    reconcile();if(replacing)throw Error('正在关闭旧会话，请勿重复操作')
    if(!job?.handoff)return launch('qr')
    const key=job.scope.key;if(!current(job)||!canStart())throw Error('当前账号或读取保护不允许重新扫码')
    retry=null;replacing=true;const token=++operationEpoch
    const replacement=(async()=>{
      try{if(automaticLoginReceive)attemptedKey=key;const saved=revoke();await stopJob();if(!saved)throw Error('无法撤销长期接收设置，请检查本地配置权限')
        if(disposed||token!==operationEpoch||account()?.key!==key||canStart()!==true)throw Error('重新扫码已取消或账号、权限已变化')
      }finally{replacing=false}
      return launch('qr')
    })()
    if(waitForExit)return replacement
    // The management POST acknowledges the owned replacement immediately.
    // Status polling observes the same job; it never starts another browser.
    // Keep the profile lock until actual exit, even if the HTTP client leaves.
    void replacement.catch(()=>{
      if(!disposed&&token===operationEpoch&&account()?.key===key&&!job&&record?.phase!=='refused')record={key,operation:'qr',phase:'error',reason:'qr-restart-failed'}
    })
    return status()
  }
  const recover=({confirmed=false,mode='saved',recoveryId=null}={})=>{
    reconcile();if(confirmed!==true)throw Error('请先通过官方客户端确认账号限制已解除')
    if(!['saved','qr'].includes(mode))throw Error('未知恢复核验方式')
    const view=status();if(!view.recoveryAvailable)throw Error('当前不允许恢复核验，请检查总开关、账号及原读取保护')
    if(recoveryId!==view.recoveryId)throw Error('当前账号或拒绝记录已变化，请刷新后重新确认')
    receiveRestriction.recoveryId=randomUUID()
    const result=launch(mode==='qr'?'qr':'receive',{recovery:true})
    try{onReceiveDiagnostic('主人已确认单次实时接收恢复核验；保留旧保护直到取得新接收证据')}catch{}
    return result
  }
  let shutdownJob
  const shutdown=()=>shutdownJob??=(async()=>{
    reconcile();const resume=wanted&&account()?.key===wanted&&requested()&&!receiveRestriction?wanted:null
    disposed=true;await stopJob()
    if(!automaticLoginReceive&&resume&&wanted===resume&&account()?.key===resume&&requested()&&!receiveRestriction)return persist('resume',resume)
    return revoke()
  })()
  return {receiveProtected(){reconcile();return Boolean(protection())},recordNativeRestriction(reason,code){const a=account();if(!a)return false;restrict({scope:a,accountTag:getAccountTag?.(),refusalDetail:safeRefusal({kind:'websocket-handshake',code})},reason==='credential-expired'?'login-required':reason==='account-notification-mismatch'?'account-mismatch':'platform-denied',reason);return true},noteHttpSuccess,noteHttpNetworkFailure,browserRuntimeReady(){if(['browser-not-found','root-sandbox-required','receive-resume-failed','browser-start-failed','browser-launch-failed','browser-start-or-navigation-failed','browser-exited','browser-pipe-lost'].includes(record?.reason)){attemptedKey=null;record=null}},status,diagnostics,reconcile,maintain,schedulerSource,transportStatus,recover,startReceive:()=>launch('receive'),receiveSource,receiveStatus,login:()=>launch('login'),loginQr:()=>launch('qr'),restartQr,async verify(){if(job?.phase==='login-window'){const scope=job.scope.key;await stop();if(account()?.key!==scope)throw Error('账号已变化，请重新发起身份核验')}return launch('verify')},stop,shutdown}
}
