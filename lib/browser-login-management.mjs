// User-initiated setup only. Browser-owned session remains outside the Life
// data/backup tree; no cookie extraction, automatic receive or social dispatch.
import {join} from 'node:path'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
import {findBrowser,runManagedBrowser} from '../tools/dev13-managed-browser-receive.mjs'

export function createBrowserLoginManagement({profileRoot,getAccount,canStart,runBrowser=runManagedBrowser,resolveBrowser=findBrowser,renderQr,readBudget=null,now=Date.now}={}){
  let job=null,record=null,disposed=false
  const account=()=>{try{const a=getAccount();if(a?.blocked||!a?.activeUid||!a?.characterId)return null;return {uid:String(a.activeUid),key:`${a.characterId}:${a.activeUid}:${a.generation}`,profile:validateLocalDataPath(join(profileRoot,a.characterId,String(a.activeUid)),{allowMissing:true})}}catch{return null}}
  const profileSaved=a=>{try{return Boolean(a&&storagePathEntry(join(a.profile,'.dafeiyu-receive-profile'))?.isFile())}catch{return false}}
  const current=j=>!disposed&&account()?.key===j.scope.key
  const reconcile=()=>{if(job){let allowed=false;try{allowed=canStart()===true}catch{}if(!current(job)||!allowed)job.controller.abort()}if(record&&record.key!==account()?.key)record=null}
  const status=({includeQr=false}={})=>{
    reconcile();const a=account(),saved=profileSaved(a),same=record?.key===a?.key?record:null
    let available=false;try{available=Boolean(a&&!disposed&&canStart()===true)}catch{}
    const active=Boolean(job),owned=active&&current(job)
    return {ok:true,available,profileSaved:saved,phase:active?(owned?(job.controller.signal.aborted?'stopping':job.phase):'stopping'):(same?.phase??(saved?'saved-unverified':'not-configured')),verifiedAt:same?.verifiedAt??null,reason:same?.reason??null,qrDiagnostic:owned?job.qrDiagnostic:same?.qrDiagnostic??null,busy:active,productionConnected:false,...(includeQr&&owned&&!job.controller.signal.aborted&&job.phase==='qr-waiting'&&job.qr?{qr:job.qr}:{})}
  }
  function launch(mode){
    reconcile();const scope=account();if(disposed||!scope||canStart()!==true)throw Error('当前账号或读取保护状态不允许启动网页登录设置')
    if(job)throw Error('浏览器操作尚未结束，请先停止或等待退出')
    if(record?.key===scope.key&&record?.phase==='refused')throw Error('平台已拒绝本次接入，停止实验，不自动重试')
    if(mode==='qr'&&typeof renderQr!=='function')throw Error('二维码绘制能力未就绪')
    if(mode==='verify'&&!profileSaved(scope))throw Error('尚未保存浏览器会话，请先扫码登录')
    let browser;try{browser=resolveBrowser()}catch{record={key:scope.key,phase:'error',reason:'browser-not-found'};return status()}
    const j={scope,controller:new AbortController(),phase:mode==='login'?'opening':mode==='qr'?'opening-qr':'verifying',proof:false,reason:null,timer:null,done:null,qr:null,qrEpoch:0,autoVerify:false,qrDiagnostic:null};job=j;record=null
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
    const observe=state=>{if(job!==j||!current(j)||j.proof)return;if(state.identity==='verified'&&mode==='verify'){j.proof=true;j.controller.abort()}else if(state.stopReason&&state.stopReason!=='closed')j.reason=state.stopReason}
    const emit=row=>{if(job!==j)return;if(row.kind==='managed-login-window'&&current(j))j.phase='login-window';if(row.kind==='managed-qr-started'&&mode==='qr'&&!j.timer&&!j.autoVerify)arm(30000,'qr-unavailable');if(row.kind==='managed-receive-started'&&mode==='verify'&&!j.proof)arm(10000,'verify-timeout');if(row.kind==='managed-browser-exited'&&!['operator-stop','qr-confirmed','qr-redirect-verify'].includes(row.reason)&&!(mode==='login'&&['login-window-closed','browser-exited'].includes(row.reason))&&!j.reason)j.reason=row.reason}
    j.done=Promise.resolve().then(()=>runBrowser({browser,profile:scope.profile,headless:mode!=='login',loginQr:mode==='qr',resetLogin:mode==='qr'&&profileSaved(scope),onLoginState:mode==='qr'?onLoginState:undefined,onQrDiagnostic:mode==='qr'?detail=>{if(job===j&&current(j)&&!j.controller.signal.aborted)j.qrDiagnostic=detail}:undefined,expectedUid:scope.uid,input:null,signal:j.controller.signal,emit,onReceiveState:observe,...(mode==='verify'&&readBudget?{readBudget,isReadCurrent:()=>job===j&&current(j)&&!j.controller.signal.aborted&&canStart()===true}:{})})).then(code=>{
      if(code!==0)j.autoVerify=false
      if(current(j)){
        const refused=['platform-refused','platform-or-login-refused'].includes(j.reason)
        const phase=refused?'refused':j.reason==='login-required'?'login-required':j.reason==='account-mismatch'?'account-mismatch':j.proof&&code===0?'verified':j.reason||code!==0?'error':profileSaved(scope)?'saved-unverified':'not-configured'
        record={key:scope.key,phase,reason:j.proof&&code===0?null:j.reason,verifiedAt:phase==='verified'?now():null,qrDiagnostic:j.qrDiagnostic}
      }
    },()=>{j.autoVerify=false;if(current(j))record={key:scope.key,phase:'error',reason:'browser-start-failed'}}).finally(()=>{clearTimeout(j.timer);j.qr=null;if(job===j){job=null;if(j.autoVerify&&current(j)&&!j.controller.signal.aborted){try{launch('verify')}catch{record={key:scope.key,phase:'error',reason:'verify-start-failed'}}}}})
    return status()
  }
  const stop=async()=>{const j=job;if(j){j.autoVerify=false;j.qr=null;j.controller.abort();await j.done}return status()}
  return {status,reconcile,login:()=>launch('login'),loginQr:()=>launch('qr'),async verify(){if(job?.phase==='login-window')await stop();return launch('verify')},stop,async shutdown(){disposed=true;await stop();return true}}
}
