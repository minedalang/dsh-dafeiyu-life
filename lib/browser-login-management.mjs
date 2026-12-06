// Browser-owned session remains outside the Life data/backup tree.
// Setup and explicit host receive share one job; no automatic receive or social dispatch.
import {join} from 'node:path'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
import {findBrowser,runManagedBrowser} from '../tools/dev13-managed-browser-receive.mjs'
import {createBrowserNotificationHandoff} from './browser-notification-handoff.mjs'

export function createBrowserLoginManagement({profileRoot,getAccount,getAccountTag,canStart,canReceive=canStart,runBrowser=runManagedBrowser,resolveBrowser=findBrowser,renderQr,readBudget=null,now=Date.now}={}){
  let job=null,record=null,disposed=false,receiveRestriction=null
  const account=()=>{try{const a=getAccount();if(a?.blocked||!a?.activeUid||!a?.characterId)return null;return {uid:String(a.activeUid),generation:a.generation,key:`${a.characterId}:${a.activeUid}:${a.generation}`,profile:validateLocalDataPath(join(profileRoot,a.characterId,String(a.activeUid)),{allowMissing:true})}}catch{return null}}
  const profileSaved=a=>{try{return Boolean(a&&storagePathEntry(join(a.profile,'.dafeiyu-receive-profile'))?.isFile())}catch{return false}}
  const current=j=>{try{return !disposed&&account()?.key===j.scope.key&&(!j.handoff||getAccountTag()===j.accountTag)}catch{return false}}
  const receiveCurrent=j=>{try{return job===j&&current(j)&&!j.controller.signal.aborted&&canStart()===true&&(!j.handoff||canReceive()===true)}catch{return false}}
  // Only the owning host may pass this source to its existing scheduler.
  // An absent or obsolete job is unknown, not permission for HTTP fallback.
  const receiveSource=scope=>{
    reconcile();const j=job,source=j?.handoff&&receiveCurrent(j)?j.handoff.source(scope):null
    if(!source)return null
    // A scheduler may hold the receipt across asynchronous ledger writes.
    // Apply the same host binding and read protection at acknowledgement,
    // not only when the snapshot was obtained or the next timer reconciles.
    return {...source,acknowledge(){reconcile();return receiveCurrent(j)&&source.acknowledge()}}
  }
  // The scheduler selects the existing source only while the host owns a
  // receive job. A verified terminal restriction stays bound to the account
  // until the original binding changes; only expired credentials can recover
  // through explicit verification.
  const schedulerSource=()=>{
    reconcile();if(disposed)return null
    if(job?.handoff)return receiveSource
    const restriction=receiveRestriction
    if(restriction&&restriction.key===account()?.key)return scope=>{
      reconcile();const a=account();if(disposed||receiveRestriction!==restriction||a?.key!==restriction.key||scope?.tag!==restriction.tag||scope?.generation!==a.generation)return null
      return {accountTag:scope.tag,generation:scope.generation,dm:{mode:'blocked'},social:{mode:'blocked'}}
    }
    return null
  }
  const receiveStatus=()=>{reconcile();const j=job;return j?.handoff&&receiveCurrent(j)?j.handoff.status():null}
  const reconcile=()=>{if(job){let allowed=false;try{allowed=canStart()===true&&(!job.handoff||canReceive()===true)}catch{}if(!current(job)||!allowed)job.controller.abort()}if(record&&record.key!==account()?.key)record=null;if(receiveRestriction&&receiveRestriction.key!==account()?.key)receiveRestriction=null}
  const status=({includeQr=false}={})=>{
    reconcile();const a=account(),saved=profileSaved(a),same=record?.key===a?.key?record:null
    let available=false;try{available=Boolean(a&&!disposed&&canStart()===true)}catch{}
    const active=Boolean(job),owned=active&&current(job)
    const receive=receiveStatus();let receiveAvailable=false;try{receiveAvailable=available&&saved&&canReceive()===true&&!receiveRestriction&&same?.phase!=='refused'}catch{}
    return {ok:true,available,profileSaved:saved,phase:active?(owned?(job.controller.signal.aborted?'stopping':job.phase):'stopping'):(same?.phase??(saved?'saved-unverified':'not-configured')),verifiedAt:same?.verifiedAt??null,reason:same?.reason??null,qrDiagnostic:owned?job.qrDiagnostic:same?.qrDiagnostic??null,busy:active,receiveAvailable,receive,productionConnected:receive?.transport?.mode==='push',...(includeQr&&owned&&!job.controller.signal.aborted&&job.phase==='qr-waiting'&&job.qr?{qr:job.qr}:{})}
  }
  function launch(mode){
    reconcile();const scope=account();if(disposed||!scope||canStart()!==true)throw Error('当前账号或读取保护状态不允许启动网页登录设置')
    if(job)throw Error('浏览器操作尚未结束，请先停止或等待退出')
    if(record?.key===scope.key&&record?.phase==='refused')throw Error('平台已拒绝本次接入，停止实验，不自动重试')
    if(mode==='receive'&&canReceive()!==true)throw Error('当前总开关或接收能力不允许启动实时接收')
    if(mode==='receive'&&receiveRestriction?.key===scope.key)throw Error('浏览器接收仍受原连接限制，需先处理该限制')
    if(mode==='qr'&&typeof renderQr!=='function')throw Error('二维码绘制能力未就绪')
    if((mode==='verify'||mode==='receive')&&!profileSaved(scope))throw Error('尚未保存浏览器会话，请先扫码登录')
    // Use the original scheduler's account tag, not a second identity store.
    // The existing scheduler consumes this explicitly started host job.
    let accountTag,handoff
    if(mode==='receive'){
      accountTag=getAccountTag?.()
      if(!/^[a-f0-9]{16}$/.test(accountTag??'')||typeof readBudget?.acquire!=='function')throw Error('browser-receive-binding-unavailable')
      handoff=createBrowserNotificationHandoff({accountTag,generation:scope.generation})
    }
    let browser;try{browser=resolveBrowser()}catch{handoff?.close();record={key:scope.key,phase:'error',reason:'browser-not-found'};return status()}
    const j={scope,controller:new AbortController(),phase:mode==='login'?'opening':mode==='qr'?'opening-qr':mode==='receive'?'receive-starting':'verifying',accountTag,handoff,proof:false,reason:null,timer:null,done:null,qr:null,qrEpoch:0,autoVerify:false,qrDiagnostic:null};job=j;record=null
    if(handoff)j.controller.signal.addEventListener('abort',()=>handoff.close(),{once:true})
    const arm=(delay,reason)=>{clearTimeout(j.timer);j.timer=setTimeout(()=>{j.reason=reason;j.qr=null;j.controller.abort()},delay);j.timer.unref?.()}
    const onLoginState=state=>{
      if(job!==j||!current(j)||j.controller.signal.aborted)return
      if(state.phase==='opening-qr'){j.qr=null;j.qrEpoch++;j.phase=state.phase;return}
      if(state.phase==='qr-waiting'){
        j.phase=state.phase;j.qr=null;const epoch=++j.qrEpoch;arm(180000,'qr-expired')
        Promise.resolve().then(()=>renderQr(state.url)).then(qr=>{
          if(job!==j||!current(j)||j.controller.signal.aborted||j.qrEpoch!==epoch||j.phase!=='qr-waiting')return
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
        if(state.stopReason&&state.stopReason!=='closed')j.reason=state.stopReason
        if(!state.stopReason&&!receiveCurrent(j))return
        j.handoff.observe(state)
        const transport=j.handoff.status().transport
        if(transport.mode==='blocked'&&transport.reason!=='closed')receiveRestriction={key:j.scope.key,tag:j.accountTag,reason:transport.reason}
        j.phase=state.stopReason?'stopping':j.handoff.status().transport.mode==='push'?'receiving':'receive-starting'
        return
      }
      if(state.identity==='verified'&&mode==='verify'){j.proof=true;j.controller.abort()}else if(state.stopReason&&state.stopReason!=='closed')j.reason=state.stopReason
    }
    const emit=row=>{if(job!==j)return;if(row.kind==='managed-login-window'&&current(j))j.phase='login-window';if(row.kind==='managed-qr-started'&&mode==='qr'&&!j.timer&&!j.autoVerify)arm(30000,'qr-unavailable');if(row.kind==='managed-receive-started'&&mode==='verify'&&!j.proof)arm(10000,'verify-timeout');if(row.kind==='managed-browser-exited'&&!['operator-stop','qr-confirmed','qr-redirect-verify'].includes(row.reason)&&!(mode==='login'&&['login-window-closed','browser-exited'].includes(row.reason))&&!j.reason)j.reason=row.reason}
    j.done=Promise.resolve().then(()=>!receiveCurrent(j)?0:runBrowser({browser,profile:scope.profile,headless:mode!=='login',loginQr:mode==='qr',resetLogin:mode==='qr'&&profileSaved(scope),onLoginState:mode==='qr'?onLoginState:undefined,onQrDiagnostic:mode==='qr'?detail=>{if(job===j&&current(j)&&!j.controller.signal.aborted)j.qrDiagnostic=detail}:undefined,expectedUid:scope.uid,input:null,signal:j.controller.signal,emit,onReceiveState:observe,...((mode==='verify'||mode==='receive')&&readBudget?{readBudget,isReadCurrent:()=>receiveCurrent(j)}:{})})).then(code=>{
      if(code!==0)j.autoVerify=false
      if(current(j)){
        const refused=['platform-refused','platform-or-login-refused'].includes(j.reason)
        const phase=refused?'refused':j.reason==='login-required'?'login-required':j.reason==='account-mismatch'?'account-mismatch':j.proof&&code===0?'verified':j.reason||code!==0?'error':profileSaved(scope)?'saved-unverified':'not-configured'
        if(phase==='verified'&&receiveRestriction?.key===scope.key&&receiveRestriction.reason==='credential-expired')receiveRestriction=null
        record={key:scope.key,phase,reason:j.proof&&code===0?null:j.reason,verifiedAt:phase==='verified'?now():null,qrDiagnostic:j.qrDiagnostic}
      }
    },()=>{j.autoVerify=false;if(current(j))record={key:scope.key,phase:'error',reason:'browser-start-failed'}}).finally(()=>{clearTimeout(j.timer);j.qr=null;j.handoff?.close();if(job===j){job=null;if(j.autoVerify&&current(j)&&!j.controller.signal.aborted){try{launch('verify')}catch{record={key:scope.key,phase:'error',reason:'verify-start-failed'}}}}})
    return status()
  }
  const stop=async()=>{const j=job;if(j){j.autoVerify=false;j.qr=null;j.controller.abort();await j.done}return status()}
  return {status,reconcile,schedulerSource,startReceive:()=>launch('receive'),receiveSource,receiveStatus,login:()=>launch('login'),loginQr:()=>launch('qr'),async verify(){if(job?.phase==='login-window'){const scope=job.scope.key;await stop();if(account()?.key!==scope)throw Error('账号已变化，请重新发起身份核验')}return launch('verify')},stop,async shutdown(){disposed=true;await stop();return true}}
}
