// User-authorized, isolated browser receive experiment. No DSH account binding,
// private socket client, cookie import, automated login, or social write tools.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {existsSync,mkdirSync,lstatSync,openSync,closeSync,unlinkSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,resolve,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createLiveNotificationProjection} from './dev13-browser-notification-live.mjs'
import {createBrowserReceiveLedger} from './dev13-browser-receive-ledger.mjs'
import {notificationEndpointLabel} from './dev13-notification-observer.mjs'

const MESSAGE_PAGE='https://message.bilibili.com/'
const UID=/^[1-9]\d*$/
const isOfficialDocument=raw=>{try{return ['https://message.bilibili.com','https://www.bilibili.com'].includes(new URL(raw).origin)}catch{return false}}
const isNav=raw=>{try{const u=new URL(raw);return u.origin==='https://api.bilibili.com'&&u.pathname==='/x/web-interface/nav'&&!u.username&&!u.password}catch{return false}}
const isCounter=raw=>{try{return new URL(raw).origin==='https://api.vc.bilibili.com'&&['single_unread','msgfeed/unread'].includes(notificationEndpointLabel(raw))}catch{return false}}
const isDeniedHttp=status=>[401,403,412,429].includes(status)
const isDeniedCode=code=>[-101,-412,-352,-509,429].includes(code)

export function browserArgs(profile,headless){
  return ['--remote-debugging-pipe',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check',...(headless?['--headless=new']:[]),'about:blank']
}
export function findBrowser(explicit,env=process.env,platform=process.platform){
  const candidates=explicit?[explicit]:platform==='win32'?[env['ProgramFiles(x86)'],env.ProgramFiles,env.LOCALAPPDATA].filter(Boolean).flatMap(root=>[join(root,'Microsoft','Edge','Application','msedge.exe'),join(root,'Google','Chrome','Application','chrome.exe')]):platform==='darwin'?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']:['/usr/bin/chromium','/usr/bin/google-chrome','/usr/bin/microsoft-edge']
  const found=candidates.find(p=>isAbsolute(p)&&existsSync(p))
  if(!found)throw Error('browser-not-found')
  return found
}
// Dedicated profile only. No import from the daily browser or DSH. Lock persists
// after abnormal termination: operator must confirm browser exit before recovery.
export function acquireProfile(dir,{allowCreate=false}={}){
  const marker=join(dir,'.dafeiyu-receive-profile'),lock=join(dir,'.dafeiyu-receive.lock')
  if(!existsSync(dir)){
    if(!allowCreate)throw Error('login-required')
    mkdirSync(dir,{mode:0o700,recursive:true});writeFileSync(marker,'isolated-browser-receive-v1\n',{flag:'wx',mode:0o600})
  }
  if(!lstatSync(dir).isDirectory()||!existsSync(marker)||!lstatSync(marker).isFile())throw Error('invalid-isolated-profile')
  const fd=openSync(lock,'wx',0o600);try{writeFileSync(fd,String(process.pid)+'\n')}finally{closeSync(fd)}
  let released=false
  return ()=>{if(!released){unlinkSync(lock);released=true}}
}

// Chromium's native NUL-delimited remote debugging pipe. No listening TCP port.
export function createPipeClient(input,output,{onEvent=()=>{},onLost=()=>{},timeout=10000}={}){
  let seq=0,buffer=Buffer.alloc(0),closed=false
  const pending=new Map()
  const stop=()=>{if(closed)return;closed=true;for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('browser-pipe-closed'))}pending.clear();onLost()}
  input.on('error',stop);output.on('error',stop);input.on('end',stop)
  input.on('data',chunk=>{
    if(closed)return
    buffer=Buffer.concat([buffer,chunk]);let i
    while((i=buffer.indexOf(0))>=0){
      const raw=buffer.subarray(0,i);buffer=buffer.subarray(i+1)
      let msg;try{msg=JSON.parse(raw.toString('utf8'))}catch{stop();return}
      if(pending.has(msg.id)){
        const p=pending.get(msg.id);pending.delete(msg.id);clearTimeout(p.timer)
        if(msg.error){const error=Error('browser-command-refused');if(Number.isInteger(msg.error.code))error.cdpCode=msg.error.code;p.reject(error)}else p.resolve(msg.result??{})
      }else if(typeof msg.method==='string'){try{onEvent(msg)}catch{stop();return}}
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
        try{output.write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0')}catch{clearTimeout(timer);pending.delete(id);reject(Error('browser-pipe-write-failed'))}
      })
    },
    stop,
  }
}

// Observe existing page traffic only. The nav response is used as proof of the
// account in the isolated browser, not to obtain or export credentials.
export function createManagedReceiver({expectedUid,call,emit,stop,now=Date.now}){
  if(!UID.test(String(expectedUid)))throw Error('expected-uid-required')
  let verified=false,closed=false,stopping=false,navGeneration=0,verifiedAt=null,lastReceivedAt=null,document=null
  const nav=new Map(),counterHttp=new Set(),healthy=new Set(),socketSerial=new Map()
  let seq=0
  const halt=reason=>{if(stopping||closed)return;stopping=true;verified=false;emit({kind:'managed-receive-stopped',reason});stop(reason)}
  const projection=createLiveNotificationProjection({emit:row=>{
    if(row.kind==='websocket-created')socketSerial.set(row.connection,true)
    if(row.kind==='websocket-handshake'){
      if(row.status===101)healthy.add(row.connection)
      else if(isDeniedHttp(row.status))halt('platform-refused')
    }
    if(row.kind==='websocket-frame'&&row.direction==='receive'&&healthy.has(row.connection))lastReceivedAt=now()
    if(row.kind==='websocket-closed'){healthy.delete(row.connection);socketSerial.delete(row.connection)}
    emit(row)
  }})
  const ledger=createBrowserReceiveLedger({
    send:message=>{const generation=navGeneration;call(message.method,message.params).then(result=>{if(verified&&!closed&&!stopping&&generation===navGeneration)ledger.response({id:message.id,result})},()=>{if(verified&&!closed&&!stopping&&generation===navGeneration)ledger.response({id:message.id,error:true})})},
    emit,
    onUnavailable:({status,code})=>{if(isDeniedHttp(status)||isDeniedCode(code))halt(code===-101||status===401?'login-required':'platform-refused')},
  })
  return {
    event(method,p={}){
      if(closed||stopping)return
      const id=p.requestId
      if(method==='Page.frameNavigated'&&!p.frame?.parentId){
        const frame=p.frame
        if(frame?.url!=='about:blank'&&!isOfficialDocument(frame?.url)){halt('page-left-official-origin');return}
        // A new main document invalidates every outstanding identity/counter
        // body read. Do not mistake an old renderer's CDP error for logout.
        verified=false;verifiedAt=null;navGeneration=++seq;nav.clear();counterHttp.clear();ledger.discardPending()
        healthy.clear();socketSerial.clear();lastReceivedAt=null;projection.resetDocument()
        document=isOfficialDocument(frame?.url)?{id:frame.id,loader:frame.loaderId}:null
        if(document)emit({kind:'managed-document-committed'})
        return
      }
      if(!document)return
      // Ignore late requests belonging to a replaced main-document loader.
      if(method==='Network.requestWillBeSent'&&p.frameId===document.id&&document.loader&&p.loaderId!==document.loader)return
      projection.event(method,p)
      if(stopping)return
      if(method==='Network.requestWillBeSent'){
        counterHttp.delete(id)
        if(isCounter(p.request?.url)&&isOfficialDocument(p.documentURL)&&p.request?.method==='GET')counterHttp.add(id)
      }else if(method==='Network.responseReceived'&&counterHttp.has(id)&&isDeniedHttp(p.response?.status)){halt(p.response.status===401?'login-required':'platform-refused');return}
      else if(method==='Network.loadingFinished'||method==='Network.loadingFailed')counterHttp.delete(id)
      if(method==='Network.requestWillBeSent'){
        nav.delete(id)
        if(isNav(p.request?.url)&&isOfficialDocument(p.documentURL)&&p.request?.method==='GET'){
          verified=false;navGeneration=++seq;ledger.discardPending();nav.set(id,{generation:navGeneration,ok:false})
        }
      }else if(method==='Network.responseReceived'&&nav.has(id)){
        if(nav.get(id).generation!==navGeneration){nav.delete(id);return}
        if(isDeniedHttp(p.response?.status)){halt('platform-or-login-refused');return}
        if(p.response?.status===200&&isNav(p.response?.url))nav.get(id).ok=true;else nav.delete(id)
      }else if(method==='Network.loadingFailed')nav.delete(id)
      else if(method==='Network.loadingFinished'&&nav.has(id)){
        const item=nav.get(id);nav.delete(id)
        if(item.ok)call('Network.getResponseBody',{requestId:id}).then(result=>{
          if(closed||stopping||item.generation!==navGeneration)return
          let body;try{body=JSON.parse(result.base64Encoded?Buffer.from(result.body,'base64').toString('utf8'):result.body)}catch{halt('identity-response-invalid');return}
          if(body?.code!==0||body.data?.isLogin!==true){halt('login-required');return}
          if((typeof body.data?.mid==='number'&&!Number.isSafeInteger(body.data.mid))||String(body.data?.mid)!==String(expectedUid)){halt('account-mismatch');return}
          verified=true;verifiedAt=now();emit({kind:'managed-identity-verified'})
        },error=>{if(!closed&&!stopping&&item.generation===navGeneration){
          emit({kind:'managed-identity-body-unavailable',reason:error?.message==='browser-command-timeout'?'timeout':error?.message==='browser-command-refused'?'command-refused':'unavailable',...(Number.isInteger(error?.cdpCode)?{cdpCode:error.cdpCode}:{})})
          halt('identity-response-unavailable')
        }})
      }
      if(verified&&!stopping)ledger.event(method,p)
    },
    mark(category){projection.mark(category)},
    status(){return {mode:'managed-browser-read-only',identity:verified?'verified':'unverified',connection:healthy.size?'handshake-confirmed':socketSerial.size?'connecting':'not-observed',verifiedAt,lastReceivedAt,...projection.status(),receiveLedger:ledger.status()}},
    close(){if(closed)return;closed=true;nav.clear();counterHttp.clear();healthy.clear();socketSerial.clear();projection.stop();ledger.close()},
  }
}

export async function runManagedBrowser({browser,profile,headless,expectedUid,emit=console.log,input=process.stdin,output=process.stdout,spawnImpl=spawn}){
  if(headless&&!UID.test(String(expectedUid)))throw Error('expected-uid-required')
  const release=acquireProfile(profile,{allowCreate:!headless})
  let child
  try{child=spawnImpl(browser,browserArgs(profile,headless),{stdio:['ignore','ignore','ignore','pipe','pipe'],windowsHide:headless})}catch(error){release();throw error}
  let receiver,sessionId,rl,closing=false,reason='browser-exited',client,exitCode=0,blankCommitted
  let resolveExit
  const exited=new Promise(r=>{resolveExit=r})
  child.once('close',()=>{if(!closing&&headless)exitCode=1;resolveExit()});child.once('error',()=>{exitCode=1;reason='browser-launch-failed'})
  const close=async why=>{
    if(closing)return;closing=true;reason=why;receiver?.close();rl?.close()
    try{await client?.call('Browser.close')}catch{/* browser may have closed itself */}
    // Wait for actual child exit before releasing the profile lock. Never kill
    // another browser or clear a stale profile lock based on elapsed time.
    let timer
    const finished=await Promise.race([exited.then(()=>true),new Promise(r=>{timer=setTimeout(()=>r(false),5000)})]);clearTimeout(timer)
    if(!finished){child.kill();exitCode=1}
  }
  const handleSignal=()=>{void close('operator-stop')}
  process.on('SIGINT',handleSignal);process.on('SIGTERM',handleSignal)
  try{
    client=createPipeClient(child.stdio[4],child.stdio[3],{onEvent:msg=>{if(msg.method==='Target.detachedFromTarget'&&msg.params?.sessionId===sessionId&&headless&&!closing){exitCode=1;void close('browser-target-detached')}else if(msg.sessionId===sessionId){if(msg.method==='Page.frameNavigated'&&!msg.params?.frame?.parentId&&msg.params?.frame?.url==='about:blank')blankCommitted?.();receiver?.event(msg.method,msg.params)}},onLost:()=>{if(!closing){if(headless)exitCode=1;void close(headless?'browser-pipe-lost':'login-window-closed')}}})
    const {targetInfos=[]}=await client.call('Target.getTargets')
    let pages=targetInfos.filter(t=>t.type==='page')
    // Chromium may restore the official document alongside our explicit blank
    // launch page. Normalize that harmless combination to the existing single
    // document boundary, without attaching to or closing any other document.
    const pageKind=t=>t.url==='about:blank'||t.url===''?'blank':isOfficialDocument(t.url)?'official':'other'
    const pageKinds=pages.map(pageKind)
    emit({kind:'managed-startup-pages',count:pages.length,pageKinds})
    if(pageKinds.includes('other'))throw Error('unexpected-browser-page')
    if(pages.length>1){
      const official=pages.filter(t=>pageKind(t)==='official')
      // Empty/unknown target URLs are not proof that a page is safe to close.
      const blanks=pages.filter(t=>t.url==='about:blank')
      if(official.length!==1||blanks.length!==pages.length-1)throw Error('unexpected-browser-page')
      for(const page of blanks){
        const {success}=await client.call('Target.closeTarget',{targetId:page.targetId})
        if(success!==true)throw Error('unexpected-browser-page')
      }
      const current=await client.call('Target.getTargets')
      pages=(current.targetInfos??[]).filter(t=>t.type==='page')
      if(pages.length!==1||pages[0].targetId!==official[0].targetId||pageKind(pages[0])!=='official')throw Error('unexpected-browser-page')
      emit({kind:'managed-startup-normalized',closedBlankPages:blanks.length,count:pages.length})
    }
    const targetId=pages[0]?.targetId??(await client.call('Target.createTarget',{url:'about:blank'})).targetId
    sessionId=(await client.call('Target.attachToTarget',{targetId,flatten:true})).sessionId
    if(headless){
      await client.call('Page.enable',{},sessionId)
      // Restored documents may have live requests already in progress. Move
      // the isolated target to a local blank document before enabling Network.
      // This does not clear the profile or issue another platform request.
      if(pages[0]&&pageKind(pages[0])==='official'){
        let timer
        const committed=new Promise(resolve=>{blankCommitted=()=>resolve(true);timer=setTimeout(()=>resolve(false),10000)})
        try{
          const blank=await client.call('Page.navigate',{url:'about:blank'},sessionId)
          if(blank.errorText||!await committed)throw Error('browser-document-reset-failed')
          emit({kind:'managed-startup-document-reset'})
        }finally{clearTimeout(timer);blankCommitted=undefined}
      }
      receiver=createManagedReceiver({expectedUid,call:(method,params)=>client.call(method,params,sessionId),emit,stop:why=>{exitCode=1;void close(why)}})
      await client.call('Network.enable',{},sessionId)
    }
    const nav=await client.call('Page.navigate',{url:MESSAGE_PAGE},sessionId)
    if(nav.errorText)throw Error('official-page-navigation-failed')
    if(!closing){
      emit({kind:headless?'managed-receive-started':'managed-login-window',mode:headless?'headless':'visible'})
      rl=createInterface({input,output});rl.on('line',line=>{
        const cmd=line.trim();if(cmd==='quit')void close('operator-stop')
        else if(cmd==='status'&&receiver)emit({kind:'managed-status',...receiver.status()})
        else if(cmd.startsWith('mark ')&&receiver){try{receiver.mark(cmd.slice(5))}catch{emit({kind:'invalid-marker'})}}
      });rl.on('close',()=>{if(!closing)void close('input-closed')})
    }
  }catch(error){exitCode=1;const safe=['official-page-navigation-failed','unexpected-browser-page','browser-command-refused','browser-command-timeout','browser-pipe-closed','browser-document-reset-failed'];await close(safe.includes(error.message)?error.message:'browser-start-or-navigation-failed')}
  finally{
    await exited;closing=true;receiver?.close();rl?.close();client?.stop();release();process.removeListener('SIGINT',handleSignal);process.removeListener('SIGTERM',handleSignal)
  }
  emit({kind:'managed-browser-exited',reason});return exitCode
}

async function main(){
  const args=process.argv.slice(2),mode=args.shift();let explicit,uid
  if(!['--login','--receive'].includes(mode))throw Error('usage')
  while(args.length){const flag=args.shift(),value=args.shift();if(!value)throw Error('usage');if(flag==='--browser'&&!explicit)explicit=value;else if(flag==='--expected-uid'&&!uid)uid=value;else throw Error('usage')}
  const headless=mode==='--receive';if(headless&&!UID.test(uid??''))throw Error('expected-uid-required')
  const profile=join(homedir(),'.dafeiyu-browser-receive-profile')
  process.exitCode=await runManagedBrowser({browser:findBrowser(explicit),profile,headless,expectedUid:uid,emit:row=>console.log(JSON.stringify(row))})
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(error=>{
  const reason=error.message==='expected-uid-required'||error.message==='usage'?'invalid-arguments':error.message==='browser-not-found'?'browser-not-found':error.message==='login-required'?'login-required':error.message==='invalid-isolated-profile'?'invalid-isolated-profile':error.code==='EEXIST'?'profile-lock-or-already-exists':'browser-start-failed'
  console.error(JSON.stringify({kind:'managed-start-failed',reason}))
  console.error('Use --login first, then --receive --expected-uid <your UID>. Optional --browser <absolute browser executable>. Check profile lock and browser installation.')
  process.exitCode=1
})
