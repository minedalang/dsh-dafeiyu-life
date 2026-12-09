// User-authorized, isolated browser receive experiment. No DSH account binding,
// private socket client, cookie import, automated login, or social write tools.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {existsSync,mkdirSync,lstatSync,openSync,closeSync,unlinkSync,writeFileSync,fstatSync,readFileSync,renameSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,resolve,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {randomUUID} from 'node:crypto'
import {newProfileLock,bindProfileBrowser,recoverProvenProfileLock} from '../lib/browser-profile-lock-proof.mjs'
import {createLiveNotificationProjection} from './dev13-browser-notification-live.mjs'
import {createBrowserReceiveLedger} from './dev13-browser-receive-ledger.mjs'
import {notificationEndpointLabel,notificationEndpointPaths} from './dev13-notification-observer.mjs'
import {browserReadKind,createBrowserReadAdmission} from '../lib/browser-read-admission.mjs'
import {normalizeBrowserDmDelta} from '../lib/browser-dm-delta.mjs'
import {createOfficialNotifyObserver} from '../lib/browser-notify-observer.mjs'
import {goChromiumCompatibility,chromiumDownloadDiagnostic} from '../lib/browser-runtime-install.mjs'
import {browserQrLoginPage,isBrowserQrLoginDocument,createBrowserQrObserver} from '../lib/browser-login-qr.mjs'

const MESSAGE_PAGE='https://message.bilibili.com/'
const UID=/^[1-9]\d*$/
// The captured official socket exchanged frames about every 20s. Require
// a recent verified frame before stopping page-only read-state polling.
const isOfficialDocument=raw=>{try{return ['https://message.bilibili.com','https://www.bilibili.com'].includes(new URL(raw).origin)}catch{return false}}
const isNav=raw=>{try{const u=new URL(raw);return u.origin==='https://api.bilibili.com'&&u.pathname==='/x/web-interface/nav'&&!u.username&&!u.password}catch{return false}}
const isCounter=raw=>{try{return new URL(raw).origin==='https://api.vc.bilibili.com'&&['single_unread','msgfeed/unread'].includes(notificationEndpointLabel(raw))}catch{return false}}
const isDeniedHttp=status=>[401,403,412,429].includes(status)
const isDeniedCode=code=>[-101,-412,-352,-509,429].includes(code)

export function browserArgs(profile,headless,{withoutStartupPage=false,runtime}={}){
  return ['--remote-debugging-pipe',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check',...(goChromiumCompatibility(runtime)?['--no-sandbox']:[]),...(headless?['--headless=new']:[]),...(headless&&withoutStartupPage?['--no-startup-window']:['about:blank'])]
}
export function findBrowser(explicit,env=process.env,platform=process.platform){
  const candidates=explicit?[explicit]:platform==='win32'?[env['ProgramFiles(x86)'],env.ProgramFiles,env.LOCALAPPDATA].filter(Boolean).flatMap(root=>[join(root,'Microsoft','Edge','Application','msedge.exe'),join(root,'Google','Chrome','Application','chrome.exe')]):platform==='darwin'?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']:['/usr/bin/chromium','/usr/bin/google-chrome','/usr/bin/microsoft-edge']
  const found=candidates.find(p=>isAbsolute(p)&&existsSync(p))
  if(!found)throw Error('browser-not-found')
  return found
}
// Dedicated profile only. No import from the daily browser or DSH. Lock persists
// after abnormal termination: only recover with matching kernel/process proof.
export function acquireProfile(dir,{allowCreate=false,recoverStale=false}={}){
  const marker=join(dir,'.dafeiyu-receive-profile'),lock=join(dir,'.dafeiyu-receive.lock')
  if(!existsSync(dir)){
    if(!allowCreate)throw Error('login-required')
    mkdirSync(dir,{mode:0o700,recursive:true});writeFileSync(marker,'isolated-browser-receive-v1\n',{flag:'wx',mode:0o600})
  }
  if(!lstatSync(dir).isDirectory()||!existsSync(marker)||!lstatSync(marker).isFile())throw Error('invalid-isolated-profile')
  let record=newProfileLock(),owner=record?JSON.stringify(record)+'\n':String(process.pid)+'\n',fd
  try{fd=openSync(lock,'wx',0o600)}catch(error){
    if(error.code!=='EEXIST'||!recoverStale||readFileSync(marker,'utf8')!=='isolated-browser-receive-v1\n'||!recoverProvenProfileLock(dir))throw error
    fd=openSync(lock,'wx',0o600)
  }
  let identity
  const ownsEntry=()=>{try{const st=lstatSync(lock);return Boolean(identity&&st.isFile()&&st.dev===identity.dev&&st.ino===identity.ino)}catch{return false}}
  try{identity=fstatSync(fd);writeFileSync(fd,owner)}catch(error){try{if(ownsEntry())unlinkSync(lock)}catch{};throw error}finally{closeSync(fd)}
  let released=false
  const release=()=>{if(!released){if(!ownsEntry()||readFileSync(lock,'utf8')!==owner)throw Error('profile-lock-ownership-changed');unlinkSync(lock);released=true}}
  // Write the child proof atomically. If the host dies in the launch gap, the
  // incomplete record deliberately cannot authorize recovery.
  release.bindBrowser=pid=>{
    const next=bindProfileBrowser(record,pid);if(!next||released)return false
    const tmp=lock+'.proof-'+randomUUID();let out,created=false
    try{
      if(!ownsEntry()||readFileSync(lock,'utf8')!==owner)return false
      out=openSync(tmp,'wx',0o600);created=true;const nextIdentity=fstatSync(out),raw=JSON.stringify(next)+'\n';writeFileSync(out,raw);closeSync(out);out=undefined
      if(!ownsEntry()||readFileSync(lock,'utf8')!==owner)return false
      renameSync(tmp,lock);created=false;identity=nextIdentity;owner=raw;record=next;return true
    }catch{return false}finally{if(out!==undefined)closeSync(out);if(created)try{unlinkSync(tmp)}catch{}}
  }
  return release
}

// Chromium's native NUL-delimited remote debugging pipe. No listening TCP port.
export function createPipeClient(input,output,{onEvent=()=>{},onLost=()=>{},timeout=10000}={}){
  let seq=0,buffer=Buffer.alloc(0),closed=false
  const pending=new Map()
  const stop=()=>{if(closed)return;closed=true;for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('browser-pipe-closed'))}pending.clear();onLost()}
  input.on('error',stop);output.on('error',stop);input.on('end',stop)
  // A pipe can be destroyed without an end/error event (e.g. process cleanup).
  // Settle all outstanding CDP calls through the same existing loss path.
  input.on('close',stop);output.on('close',stop);output.on('finish',stop)
  input.on('data',chunk=>{
    if(closed)return
    buffer=Buffer.concat([buffer,chunk]);let i
    while((i=buffer.indexOf(0))>=0){
      const raw=buffer.subarray(0,i);buffer=buffer.subarray(i+1)
      // Use the same pipe-loss path for decode and dispatch errors. A valid
      // JSON value is not necessarily a CDP message (e.g. null).
      try{
        const msg=JSON.parse(raw.toString('utf8'))
        if(pending.has(msg.id)){
          const p=pending.get(msg.id);pending.delete(msg.id);clearTimeout(p.timer)
          if(msg.error){const error=Error('browser-command-refused');if(Number.isInteger(msg.error.code))error.cdpCode=msg.error.code;p.reject(error)}else p.resolve(msg.result??{})
        }else if(typeof msg.method==='string')onEvent(msg)
      }catch{stop();return}
      if(closed)return
    }
  })
  return {
    call(method,params={},sessionId){
      if(closed)return Promise.reject(Error('browser-pipe-closed'))
      const id=++seq
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{pending.delete(id);reject(Error('browser-command-timeout'))},timeout)
        pending.set(id,{resolve,reject,timer})
        // A failed write means this transport is no longer usable. Settle all
        // outstanding calls through the existing pipe-loss path, including
        // writes that fail asynchronously through the stream callback.
        try{output.write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0',error=>{if(error)stop()})}catch{stop()}
      })
    },
    stop,
  }
}

// Optional display-resource reduction in the dedicated headless experiment.
// Never intercept API, document, script, authentication or WebSocket traffic.
const displayResources=['Image','Media','Font']
const resourceTypes=new Set(['Document','Stylesheet','Image','Media','Font','Script','TextTrack','XHR','Fetch','Prefetch','EventSource','WebSocket','Manifest','SignedExchange','Ping','CSPViolationReport','Preflight','FedCM','Other'])
export function createBrowserTrafficSummary({lightweight=false,call,onFailure=()=>{},readAdmission=null}={}){
  const requests={},endpoints={},blocked={};let transferredBytes=0,completed=0,failed=0,closed=false,enabled=false
  const inc=(obj,key)=>{obj[key]=(obj[key]??0)+1}
  return {
    async enable(){
      if((!lightweight&&!readAdmission)||closed)return false
      const patterns=lightweight?displayResources.map(resourceType=>({resourceType,requestStage:'Request'})):[]
      if(readAdmission)for(const path of [...notificationEndpointPaths(),'api.vc.bilibili.com/svr_sync/v1/svr_sync/fetch_session_msgs'])if(browserReadKind('https://'+path))patterns.push({urlPattern:'https://'+path+'*',requestStage:'Request'})
      await call('Fetch.enable',{patterns})
      enabled=true;return true
    },
    event(method,p={}){
      if(closed)return
      readAdmission?.event(method,p)
      if(method==='Fetch.requestPaused'&&readAdmission?.handle(p))return
      if(method==='Network.requestWillBeSent'){
        inc(requests,resourceTypes.has(p.type)?p.type:'Other')
        const endpoint=notificationEndpointLabel(p.request?.url)
        if(endpoint)inc(endpoints,endpoint)
        else if(isNav(p.request?.url))inc(endpoints,'nav')
      }else if(method==='Network.loadingFinished'){
        completed++;if(Number.isFinite(p.encodedDataLength)&&p.encodedDataLength>=0)transferredBytes+=p.encodedDataLength
      }else if(method==='Network.loadingFailed')failed++
      else if(method==='Fetch.requestPaused'&&(lightweight||readAdmission)){
        // Only passive GET/HEAD display resources may be skipped. Do not
        // manufacture success, suppress an API response, or rewrite headers.
        let passive=false
        try{const u=new URL(p.request?.url);passive=['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&!u.hostname.startsWith('api.')&& !notificationEndpointLabel(u.href)&&!isNav(u.href)}catch{}
        const skip=lightweight&&displayResources.includes(p.resourceType)&&['GET','HEAD'].includes(p.request?.method)&&passive
        const command=skip?'Fetch.failRequest':'Fetch.continueRequest'
        Promise.resolve().then(()=>call(command,{requestId:p.requestId,...(skip?{errorReason:'BlockedByClient'}:{})})).then(()=>{if(skip&&!closed)inc(blocked,p.resourceType)},()=>{if(!closed)onFailure('browser-resource-control-failed')})
      }
    },
    status:()=>({lightweight:lightweight&&enabled,requests:{...requests},endpoints:{...endpoints},blocked:{...blocked},completed,failed,transferredBytes,...(readAdmission?{sharedReadAdmission:readAdmission.status()}:{})}),
    close(){closed=true;readAdmission?.close()},
  }
}

// Observe existing page traffic only. The nav response is used as proof of the
// account in the isolated browser, not to obtain or export credentials.
export function createManagedReceiver({expectedUid,call,emit,stop,now=Date.now,onReceiveState,onDmDelta,observeOfficialNotifications=false}){
  if(!UID.test(String(expectedUid)))throw Error('expected-uid-required')
  let verified=false,closed=false,stopping=false,navGeneration=0,verifiedAt=null,lastReceivedAt=null,document=null
  const nav=new Map(),counterHttp=new Set(),healthy=new Set(),socketSerial=new Map(),deltaHttp=new Map()
  let deltaEpoch=0
  let receivedFrames=0
  let seq=0, counterRevision=0, stopReason=null, counters={dm:null,social:null}
  let counterRevisions={dm:0,social:0},changeRevisions={dm:0,replies:0,mentions:0}
  const receiving=new Set()
  let refreshRevision=0,officialDmRevision=0,counterRefreshRevisions={dm:0,social:0}
  // Only normalized data and verified receiver state leave the trusted receiver.
  // Never turn a raw frame, a successful handshake, or an old document's
  // counter into a source-ready event on its own.
  const connection=()=>stopping||closed?'not-observed':receiving.size?'receiving':healthy.size?'handshake-confirmed':socketSerial.size?'connecting':'not-observed'
  const receiveEvidence=()=>({connection:connection(),verifiedAt:verified?verifiedAt:null,lastReceivedAt,
    receivedFrames,counterRevision,officialObserverAttached:officialObserver?.status()===true,officialUnreadRevision:refreshRevision,officialDmRevision,dmBaseline:counters.dm!==null,socialBaseline:counters.social!==null})
  const notifyState=()=>onReceiveState?.({identity:verified?'verified':'unverified',
    ...receiveEvidence(),generation:navGeneration,snapshot:structuredClone(counters),counterRevisions:{...counterRevisions},changeRevisions:{...changeRevisions},refreshRevision,counterRefreshRevisions:{...counterRefreshRevisions},stopReason,
    reloginRequired:stopReason==='login-required'})
  const resetCounters=()=>{deltaEpoch++;deltaHttp.clear();counters={dm:null,social:null};counterRevision=0;counterRevisions={dm:0,social:0};changeRevisions={dm:0,replies:0,mentions:0};refreshRevision=0;officialDmRevision=0;counterRefreshRevisions={dm:0,social:0}}
  const halt=(reason,detail)=>{if(stopping||closed)return;if(detail)emit({kind:'managed-browser-read-refused',detail});stopping=true;verified=false;officialObserver?.invalidate();stopReason=reason;resetCounters();lastReceivedAt=null;notifyState();emit({kind:'managed-receive-stopped',reason});stop(reason)}
  const officialObserver=observeOfficialNotifications?createOfficialNotifyObserver({call,emit,onState:notifyState,onHint:hint=>{
    if(!verified||closed||stopping||!receiving.size)return
    if(hint.unread)refreshRevision++
    if(hint.dm){officialDmRevision++;changeRevisions.dm=++counterRevision}
    notifyState();emit({kind:'managed-official-notify-hint',unread:hint.unread,dm:hint.dm})
  }}):null
  const projection=createLiveNotificationProjection({emit:row=>{
    if(row.kind==='websocket-created')socketSerial.set(row.connection,true)
    if(row.kind==='websocket-handshake'){
      if(row.status===101)healthy.add(row.connection)
      else if(isDeniedHttp(row.status))halt('platform-refused',{kind:'websocket-handshake',status:row.status,code:null})
    }
    if(row.kind==='websocket-frame'&&row.direction==='receive'&&healthy.has(row.connection)){const first=!receiving.size;lastReceivedAt=now();if(verified)receivedFrames++;receiving.add(row.connection);if(first&&verified)officialObserver?.resume()}
    if(row.kind==='websocket-closed'){
      healthy.delete(row.connection);socketSerial.delete(row.connection)
      const hadReceived=receiving.delete(row.connection)
      // The existing disconnect baseline reset also applies if the last
      // observed socket closes before its first received frame. Do not let
      // that connection's counts qualify a replacement as push-ready.
      if(!receiving.size&&(hadReceived||!socketSerial.size)){officialObserver?.invalidate();resetCounters();ledger.resetBaseline();lastReceivedAt=null}
    }
    if(row.kind.startsWith('websocket-')&&!stopping)notifyState()
    emit(row)
  }})
  const ledger=createBrowserReceiveLedger({
    getRefreshRevision:()=>refreshRevision,
    send:message=>{const generation=navGeneration;call(message.method,message.params).then(result=>{if(verified&&!closed&&!stopping&&generation===navGeneration)ledger.response({id:message.id,result})},()=>{if(verified&&!closed&&!stopping&&generation===navGeneration)ledger.response({id:message.id,error:true})})},
    emit:row=>{
      if(row.kind==='browser-counter-applied'&&verified&&!stopping&&!closed){
        counters[row.lane]=row.snapshot;counterRevisions[row.lane]=++counterRevision
        counterRefreshRevisions[row.lane]=row.refreshRevision??0
        // Reuse only the original sentinel's verified counter-increase result.
        // A first baseline, frame, heartbeat or locally deferred read is not
        // evidence of a new event. Keep increases until the handoff sees them.
        if(!row.first){
          if(row.lane==='dm'&&row.increased)changeRevisions.dm=counterRevision
          if(row.lane==='social')for(const category of row.changed)changeRevisions[category]=counterRevision
        }
        notifyState()
      }
      emit(row)
    },
    onUnavailable:({status,code})=>{if(isDeniedHttp(status)||isDeniedCode(code))halt(code===-101||status===401?'login-required':'platform-refused',{kind:'notification-counter',status,code})},
  })
  return {
    enableOfficialObserver:()=>officialObserver?.enable(),
    event(method,p={}){
      if(closed||stopping)return
      const id=p.requestId
      if(method==='Page.frameNavigated'&&!p.frame?.parentId){
        const frame=p.frame
        if(frame?.url!=='about:blank'&&!isOfficialDocument(frame?.url)){halt('page-left-official-origin');return}
        // A new main document invalidates every outstanding identity/counter
        // body read. Do not mistake an old renderer's CDP error for logout.
        verified=false;verifiedAt=null;navGeneration=++seq;nav.clear();counterHttp.clear();ledger.resetBaseline()
        healthy.clear();socketSerial.clear();receiving.clear();resetCounters();lastReceivedAt=null;projection.resetDocument();notifyState()
        document=isOfficialDocument(frame?.url)?{id:frame.id,loader:frame.loaderId}:null
        officialObserver?.document(document?.id)
        if(document)emit({kind:'managed-document-committed'})
        return
      }
      if(!document)return
      officialObserver?.event(method,p)
      // Ignore late requests belonging to a replaced main-document loader.
      if(method==='Network.requestWillBeSent'&&p.frameId===document.id&&document.loader&&p.loaderId!==document.loader)return
      projection.event(method,p)
      if(stopping)return
      // Reuse the official page's response only after verified identity and
      // current socket frames. Never initiate a new request or decode a push
      // frame. The shared admission owns the actual network dispatch.
      if(method==='Network.requestWillBeSent'){
        deltaHttp.delete(id)
        if(typeof onDmDelta==='function'&&observeOfficialNotifications&&verified&&receiving.size&&receivedFrames>0&&lastReceivedAt>=verifiedAt&&
          officialObserver?.status()===true&&p.frameId===document.id&&isOfficialDocument(p.documentURL)&&
          p.request?.method==='GET'&&browserReadKind(p.request.url)==='dm-delta'&&!p.redirectResponse)
          deltaHttp.set(id,{epoch:deltaEpoch,url:p.request.url,ok:false})
      }else if(method==='Network.responseReceived'&&deltaHttp.has(id)){
        const item=deltaHttp.get(id)
        if(p.response?.url!==item.url||p.response?.status!==200){deltaHttp.delete(id);if(p.response?.url===item.url&&p.response?.status===401)halt('login-required');}
        else item.ok=true
      }else if(method==='Network.loadingFailed')deltaHttp.delete(id)
      else if(method==='Network.loadingFinished'&&deltaHttp.has(id)){
        const item=deltaHttp.get(id);deltaHttp.delete(id)
        if(item.ok)call('Network.getResponseBody',{requestId:id}).then(result=>{
          if(closed||stopping||!verified||item.epoch!==deltaEpoch||!receiving.size||officialObserver?.status()!==true)return
          let body;try{body=JSON.parse(result.base64Encoded?Buffer.from(result.body,'base64').toString('utf8'):result.body)}catch{return}
          if(body?.code===-101){halt('login-required');return}
          const rows=normalizeBrowserDmDelta(body,expectedUid)
          if(!rows?.length)return
          // Callback is internal only. Status and log rows never contain UID,
          // query parameters or message content. A failed handoff retains the
          // original notification's independent full-discovery obligation.
          // The queued, identified sessions are independent of anonymous
          // notification hints. Do not manufacture a second unknown discovery.
          if(onDmDelta(rows)===true)emit({kind:'managed-dm-delta-accepted',count:rows.length})
        }).catch(()=>{})
      }
      if(method==='Network.requestWillBeSent'){
        counterHttp.delete(id)
        if(isCounter(p.request?.url)&&isOfficialDocument(p.documentURL)&&p.request?.method==='GET')counterHttp.add(id)
      }else if(method==='Network.responseReceived'&&counterHttp.has(id)&&isDeniedHttp(p.response?.status)){halt(p.response.status===401?'login-required':'platform-refused',{kind:'notification-counter',status:p.response.status,code:null});return}
      else if(method==='Network.loadingFinished'||method==='Network.loadingFailed')counterHttp.delete(id)
      if(method==='Network.requestWillBeSent'){
        nav.delete(id)
        if(isNav(p.request?.url)&&isOfficialDocument(p.documentURL)&&p.request?.method==='GET'){
          verified=false;officialObserver?.invalidate();navGeneration=++seq;resetCounters();ledger.resetBaseline();nav.set(id,{generation:navGeneration,ok:false});notifyState()
        }
      }else if(method==='Network.responseReceived'&&nav.has(id)){
        if(nav.get(id).generation!==navGeneration){nav.delete(id);return}
        if(isDeniedHttp(p.response?.status)){halt('platform-or-login-refused',{kind:'identity-nav',status:p.response.status,code:null});return}
        if(p.response?.status===200&&isNav(p.response?.url))nav.get(id).ok=true;else nav.delete(id)
      }else if(method==='Network.loadingFailed')nav.delete(id)
      else if(method==='Network.loadingFinished'&&nav.has(id)){
        const item=nav.get(id);nav.delete(id)
        if(item.ok)call('Network.getResponseBody',{requestId:id}).then(result=>{
          if(closed||stopping||item.generation!==navGeneration)return
          let body;try{body=JSON.parse(result.base64Encoded?Buffer.from(result.body,'base64').toString('utf8'):result.body)}catch{halt('identity-response-invalid');return}
          if(isDeniedCode(body?.code)&&body.code!==-101){halt('platform-refused',{kind:'identity-nav',status:200,code:body.code});return}
          if(body?.code!==0||body.data?.isLogin!==true){halt('login-required');return}
          if((typeof body.data?.mid==='number'&&!Number.isSafeInteger(body.data.mid))||String(body.data?.mid)!==String(expectedUid)){halt('account-mismatch');return}
          verified=true;verifiedAt=now();officialObserver?.verify();notifyState();emit({kind:'managed-identity-verified'})
        },error=>{if(!closed&&!stopping&&item.generation===navGeneration){
          emit({kind:'managed-identity-body-unavailable',reason:error?.message==='browser-command-timeout'?'timeout':error?.message==='browser-command-refused'?'command-refused':'unavailable',...(Number.isInteger(error?.cdpCode)?{cdpCode:error.cdpCode}:{})})
          halt('identity-response-unavailable')
        }})
      }
      if(verified&&!stopping)ledger.event(method,p)
    },
    fail:halt,
    mark(category){projection.mark(category)},
    status(){return {mode:'managed-browser-read-only',reloginRequired:stopReason==='login-required',stopReason,identity:verified?'verified':'unverified',...receiveEvidence(),...projection.status(),receiveLedger:ledger.status()}},
    close(){if(closed)return;closed=true;verified=false;officialObserver?.close();stopReason=stopReason||'closed';resetCounters();lastReceivedAt=null;receiving.clear();nav.clear();counterHttp.clear();healthy.clear();socketSerial.clear();notifyState();projection.stop();ledger.close()},
  }
}

export async function runManagedBrowser({browser,profile,headless,expectedUid,emit=console.log,input=process.stdin,output=process.stdout,spawnImpl=spawn,onReceiveState,onDmDelta,signal,lightweight=false,loginQr=false,resetLogin=false,onLoginState,onQrDiagnostic,readBudget=null,isReadCurrent,observeOfficialNotifications=false,suppressDmList=()=>false,suppressBackgroundRead=()=>false}){
  if(headless&&!UID.test(String(expectedUid)))throw Error('expected-uid-required')
  if(lightweight&&(!headless||loginQr))throw Error('usage')
  if(loginQr&&(!headless||typeof onLoginState!=='function'))throw Error('usage')
  if(resetLogin&&!loginQr)throw Error('usage')
  if(readBudget&&(!headless||loginQr||typeof isReadCurrent!=='function'))throw Error('usage')
  if(input===null&&!signal)throw Error('managed-stop-signal-required')
  if(signal?.aborted)return 0
  const release=acquireProfile(profile,{allowCreate:!headless||loginQr,recoverStale:input===null})
  let child
  try{child=spawnImpl(browser,browserArgs(profile,headless,{withoutStartupPage:Boolean(readBudget||loginQr)}),{stdio:['ignore','ignore','pipe','pipe','pipe'],windowsHide:headless})}catch(error){release();throw error}
  release.bindBrowser(child.pid)
  let receiver,qrObserver,traffic,sessionId,rl,closing=false,reason='browser-exited',client,exitCode=0,blankCommitted
  let resolveExit,stderrTail='',processExitCode=null;let startupCompleted=false
  child.stdio[2]?.on('data',chunk=>{stderrTail=(stderrTail+String(chunk)).slice(-8192)})
  child.stdio[2]?.on('error',()=>{})
  const exited=new Promise(r=>{resolveExit=r})
  const stopObservation=()=>{receiver?.close();qrObserver?.close();traffic?.close();rl?.close()}
  child.once('close',code=>{
    processExitCode=Number.isInteger(code)?code:null;
    // An OS/process exit can arrive before a pending CDP command settles.
    // Invalidate the observer and reject those commands immediately rather
    // than waiting for their timeouts or trying Browser.close on a dead child.
    if(!closing&&headless)exitCode=1
    closing=true;blankCommitted?.(false);stopObservation();client?.stop();resolveExit()
  });child.once('error',error=>{exitCode=1;reason='browser-launch-failed';stderrTail=String(error?.code||'')})
  const close=async why=>{
    if(closing)return;closing=true;if(reason!=='browser-launch-failed')reason=why;blankCommitted?.(false);stopObservation()
    try{await client?.call('Browser.close')}catch{/* browser may have closed itself */}
    // Wait for actual child exit before releasing the profile lock. Never kill
    // another browser or clear a stale profile lock based on elapsed time.
    let timer
    const finished=await Promise.race([exited.then(()=>true),new Promise(r=>{timer=setTimeout(()=>r(false),5000)})]);clearTimeout(timer)
    if(!finished){child.kill();exitCode=1}
  }
  const handleSignal=()=>{void close('operator-stop')}
  // A host owns cancellation; an interactive CLI keeps its existing signals.
  if(input!==null){process.on('SIGINT',handleSignal);process.on('SIGTERM',handleSignal)}
  signal?.addEventListener('abort',handleSignal,{once:true})
  const ensureRunning=()=>{if(closing||signal?.aborted)throw Error('operator-stop')}
  try{
    client=createPipeClient(child.stdio[4],child.stdio[3],{onEvent:msg=>{if(msg.method==='Target.detachedFromTarget'&&msg.params?.sessionId===sessionId&&headless&&!closing){exitCode=1;void close('browser-target-detached')}else if(msg.sessionId===sessionId){if(msg.method==='Page.frameNavigated'&&!msg.params?.frame?.parentId&&msg.params?.frame?.url==='about:blank')blankCommitted?.(true);traffic?.event(msg.method,msg.params);receiver?.event(msg.method,msg.params);qrObserver?.event(msg.method,msg.params)}},onLost:()=>{if(!closing){if(headless)exitCode=1;void close(headless?'browser-pipe-lost':'login-window-closed')}}})
    if(signal?.aborted)void close('operator-stop')
    ensureRunning()
    const {targetInfos=[]}=await client.call('Target.getTargets')
    ensureRunning()
    let pages=targetInfos.filter(t=>t.type==='page')
    // Chromium may restore the official document alongside our explicit blank
    // launch page. Normalize that harmless combination to the existing single
    // document boundary, without attaching to or closing any other document.
    const pageKind=t=>t.url==='about:blank'||t.url===''?'blank':(isOfficialDocument(t.url)||isBrowserQrLoginDocument(t.url))?'official':'other'
    const pageKinds=pages.map(pageKind)
    emit({kind:'managed-startup-pages',count:pages.length,pageKinds})
    if(pageKinds.includes('other'))throw Error('unexpected-browser-page')
    if(pages.length>1){
      const official=pages.filter(t=>pageKind(t)==='official')
      // Empty/unknown target URLs are not proof that a page is safe to close.
      const blanks=pages.filter(t=>t.url==='about:blank')
      if(official.length!==1||blanks.length!==pages.length-1)throw Error('unexpected-browser-page')
      for(const page of blanks){
        ensureRunning()
        const {success}=await client.call('Target.closeTarget',{targetId:page.targetId})
        if(success!==true)throw Error('unexpected-browser-page')
      }
      const current=await client.call('Target.getTargets')
      pages=(current.targetInfos??[]).filter(t=>t.type==='page')
      if(pages.length!==1||pages[0].targetId!==official[0].targetId||pageKind(pages[0])!=='official')throw Error('unexpected-browser-page')
      emit({kind:'managed-startup-normalized',closedBlankPages:blanks.length,count:pages.length})
    }
    ensureRunning()
    const targetId=pages[0]?.targetId??(await client.call('Target.createTarget',{url:'about:blank'})).targetId
    ensureRunning()
    sessionId=(await client.call('Target.attachToTarget',{targetId,flatten:true})).sessionId
    ensureRunning()
    if(headless){
      await client.call('Page.enable',{},sessionId)
      ensureRunning()
      // Restored documents may have live requests already in progress. Move
      // the isolated target to a local blank document before enabling Network.
      // This does not clear the profile or issue another platform request.
      if(pages[0]&&pageKind(pages[0])==='official'){
        let timer
        const committed=new Promise(resolve=>{blankCommitted=resolve;timer=setTimeout(()=>resolve(false),10000)})
        try{
          const blank=await client.call('Page.navigate',{url:'about:blank'},sessionId)
          if(blank.errorText||!await committed)throw Error('browser-document-reset-failed')
          emit({kind:'managed-startup-document-reset'})
        }finally{clearTimeout(timer);blankCommitted=undefined}
      }
      ensureRunning()
      if(loginQr){
        qrObserver=createBrowserQrObserver({call:(method,params)=>client.call(method,params,sessionId),onState:onLoginState,onDiagnostic:onQrDiagnostic,stop:why=>{if(!['qr-confirmed','qr-redirect-verify'].includes(why))exitCode=1;void close(why)}})
      }else{
      const call=(method,params)=>client.call(method,params,sessionId),onFailure=(why,detail)=>{if(why==='platform-refused'&&detail)emit({kind:'managed-browser-read-refused',detail});exitCode=1;if(receiver)receiver.fail(why);else void close(why)}
      const readAdmission=readBudget?createBrowserReadAdmission({readBudget,isCurrent:()=>!closing&&isReadCurrent(),call,onFailure,suppressAckPolling:observeOfficialNotifications===true,suppressDmList:()=>observeOfficialNotifications===true&&suppressDmList()===true,onDmListSuppressed:()=>emit({kind:'managed-browser-dm-list-suppressed'}),suppressBackgroundRead:kind=>observeOfficialNotifications===true&&suppressBackgroundRead(kind)===true}):null
      traffic=createBrowserTrafficSummary({lightweight,call,onFailure,readAdmission})
      receiver=createManagedReceiver({expectedUid,observeOfficialNotifications,onDmDelta:readAdmission?onDmDelta:undefined,onReceiveState:state=>onReceiveState?.({...state,traffic:traffic.status()}),call:(method,params)=>readAdmission&&method==='Network.getResponseBody'?readAdmission.readBody(params.requestId):call(method,params),emit,stop:why=>{exitCode=1;void close(why)}})
      }
      if(observeOfficialNotifications&&!loginQr){await receiver.enableOfficialObserver();ensureRunning()}
      await client.call('Network.enable',{},sessionId)
      if(resetLogin){
        ensureRunning();try{await client.call('Network.clearBrowserCookies',{},sessionId);ensureRunning();
        for(const origin of ['https://passport.bilibili.com','https://message.bilibili.com','https://www.bilibili.com']){
          await client.call('Storage.clearDataForOrigin',{origin,storageTypes:'all'},sessionId)
          ensureRunning()
        }
        await client.call('Network.clearBrowserCache',{},sessionId)
        ensureRunning();emit({kind:'managed-login-session-cleared'})}catch(error){if(closing||signal?.aborted)throw error;throw Error('browser-login-reset-failed')}
      }
      if(lightweight||readBudget){ensureRunning();await traffic.enable();ensureRunning();if(lightweight)emit({kind:'managed-lightweight-enabled'});if(readBudget)emit({kind:'managed-shared-read-admission-enabled'})}
    }
    ensureRunning()
    const nav=await client.call('Page.navigate',{url:loginQr?browserQrLoginPage:MESSAGE_PAGE},sessionId)
    if(nav.errorText)throw Error('official-page-navigation-failed')
    if(!closing){
      startupCompleted=true;emit({kind:loginQr?'managed-qr-started':headless?'managed-receive-started':'managed-login-window',mode:headless?'headless':'visible'})
      if(input!==null){rl=createInterface({input,output});rl.on('line',line=>{
        const cmd=line.trim();if(cmd==='quit')void close('operator-stop')
        else if(cmd==='status'&&receiver)emit({kind:'managed-status',...receiver.status(),traffic:traffic?.status()})
        else if(cmd.startsWith('mark ')&&receiver){try{receiver.mark(cmd.slice(5))}catch{emit({kind:'invalid-marker'})}}
      });rl.on('close',()=>{if(!closing)void close('input-closed')})}
    }
  }catch(error){if(!closing)exitCode=1;const safe=['official-page-navigation-failed','unexpected-browser-page','browser-command-refused','browser-command-timeout','browser-pipe-closed','browser-document-reset-failed','browser-login-reset-failed'];await close(safe.includes(error.message)?error.message:'browser-start-or-navigation-failed')}
  finally{
    await exited;closing=true;stopObservation();client?.stop();try{release()}finally{signal?.removeEventListener('abort',handleSignal);process.removeListener('SIGINT',handleSignal);process.removeListener('SIGTERM',handleSignal)}
  }
  if(!startupCompleted&&exitCode!==0){const diagnostic=chromiumDownloadDiagnostic(stderrTail,processExitCode);if(diagnostic!=='unknown')emit({kind:'managed-browser-diagnostic',diagnostic})}
  emit({kind:'managed-browser-exited',reason});return exitCode
}

async function main(){
  const args=process.argv.slice(2),mode=args.shift();let explicit,uid,lightweight=false
  if(!['--login','--receive'].includes(mode))throw Error('usage')
  while(args.length){const flag=args.shift();if(flag==='--lightweight'&&!lightweight){lightweight=true;continue}const value=args.shift();if(!value)throw Error('usage');if(flag==='--browser'&&!explicit)explicit=value;else if(flag==='--expected-uid'&&!uid)uid=value;else throw Error('usage')}
  const headless=mode==='--receive';if(headless&&!UID.test(uid??''))throw Error('expected-uid-required')
  const profile=join(homedir(),'.dafeiyu-browser-receive-profile')
  process.exitCode=await runManagedBrowser({browser:findBrowser(explicit),profile,headless,expectedUid:uid,lightweight,emit:row=>console.log(JSON.stringify(row))})
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(error=>{
  const reason=error.message==='expected-uid-required'||error.message==='usage'?'invalid-arguments':error.message==='browser-not-found'?'browser-not-found':error.message==='login-required'?'login-required':error.message==='invalid-isolated-profile'?'invalid-isolated-profile':error.code==='EEXIST'?'profile-lock-or-already-exists':'browser-start-failed'
  console.error(JSON.stringify({kind:'managed-start-failed',reason}))
  console.error('Use --login first, then --receive --expected-uid <your UID>. Optional --browser <absolute browser executable> and --lightweight (receive only). Check profile lock and browser installation.')
  process.exitCode=1
})
