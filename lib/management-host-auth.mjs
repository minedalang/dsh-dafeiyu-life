import {isDshmRuntime} from './dshm-runtime.mjs'
import {isIPv6} from 'node:net'
import {createHash, randomUUID} from 'node:crypto'
/** HTTP management identity is supplied by the DSH Host, never by headers or B站 login. */
export async function managementOwnerStatus(ctx, req, peer) {
  try {
    if (peer !== undefined) return peer?.principal?.kind === 'owner' ? 200 : 403
    // rc.5 has requestRejection + admit. alpha removed requestRejection and
    // passes a verified Peer to required routes. Never invoke alpha admit here:
    // it needs an additional injected service and missing Peer must fail closed.
    const connection = ctx.connection
    if (typeof connection?.requestRejection !== 'function' || typeof connection?.admit !== 'function') return 503
    const admission = await connection.admit(req)
    if (admission?.rejection === 401 || admission?.rejection === 403) return admission.rejection
    if (admission?.peer) return admission.peer.principal?.kind === 'owner' ? 200 : 403
    return 503
  } catch { return 503 }
}
export function managementAuthError(status,{req,peer}={}) {
  // Presence only, not cookie values, tokens, URLs, identity or session IDs.
  // This is diagnostic evidence for the caller's own rejected request, never authorization.
  const authDiagnostic=status===401&&req?{path:peer===undefined?'legacy-admit':'host-peer',cookieHeader:typeof req.headers?.cookie==='string'&&req.headers.cookie.length>0?'present':'absent',authorizationHeader:typeof req.headers?.authorization==='string'&&req.headers.authorization.length>0?'present':'absent'}:null
  const suffix=authDiagnostic?'（'+authDiagnostic.path+'；Cookie 请求头'+(authDiagnostic.cookieHeader==='present'?'存在':'缺失')+'）':''
  return {ok:false,code:status===401?'host-auth-required':status===403?'host-owner-required':'host-auth-unavailable',
    error:status===401?'DSH 宿主拒绝管理认证，请从已登录的 DSH 内重新打开管理中心；若内嵌页仍失败，请完整重启宿主并反馈认证诊断，无需重扫 B站二维码。'+suffix:status===403?'需要 DSH 主人权限。':'DSH 宿主认证暂不可用，请返回 DSH 检查登录或重启。',...(authDiagnostic?{authDiagnostic}:{})}
}
// The Desktop bridge may strip Origin. A non-simple explicit header is a
// CSRF intent marker, NOT identity. Only call AFTER authenticated owner and
// the existing local/same-origin fence; never accept a contradictory Origin.
export function explicitManagementIntent(req,{loopback=false}={}) {
  if(loopback&&!localPeer(req))return false
  const headers=req.headers||{}, host=String(headers.host||''), origin=String(headers.origin||'')
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(host) || String(headers['sec-fetch-site']||'').toLowerCase()==='cross-site') return false
  if (origin) return ['http://'+host,'https://'+host].includes(origin)
  return headers['x-dafeiyu-management-intent']==='1'
}
// DSH Go 1.7.0 injects this process environment variable when launching
// its Android local engine (DshProcess.kt). It is not a request header or
// a new authentication credential. Only call after owner/same-origin admission.
export function isGoLocalEngineRuntime({platform=process.platform,env=process.env}={}) {
  const root=env.DSH_GO_RUNTIME_ROOT
  return platform==='linux'&&typeof root==='string'&&root.startsWith('/')&&root.length>1
}
// DSHA v0.2.2 RuntimeLauncher injects the managed package proof digest
// into the actual guest process. This is a runtime hint, not authentication.
export function isDshaLocalEngineRuntime({platform=process.platform,arch=process.arch,env=process.env}={}) {
  return platform==='linux'&&arch==='arm64'&&/^[a-f0-9]{64}$/i.test(env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256||'')
}
// Android-native Node is a separate runtime from Go's Linux rootfs. Neither
// the UA nor a loopback address by itself identifies a mobile engine.
export function isMobileLocalEngineRuntime(options={}) {
  return isDshmRuntime(options)||(options.platform??process.platform)==='android'||isGoLocalEngineRuntime(options)||isDshaLocalEngineRuntime(options)
}
function localPeer(req) {
  const peer=String(req.socket?.remoteAddress||'')
  // Android guest engines can report the same local peer in expanded or
  // mapped hex form. Normalize presentation only, never caller headers.
  let address=peer
  if(isIPv6(peer)&&!peer.includes('%'))address=new URL('http://['+peer+']/').hostname
  return ['127.0.0.1','[::1]','[::ffff:7f00:1]'].includes(address)
}
export function mobileLocalManagementMode(req,options={}) {
  if(!localPeer(req))return 'unknown'
  if(isGoLocalEngineRuntime(options))return 'go-local-engine'
  if(isDshaLocalEngineRuntime(options))return 'dsha-local-engine'
  if(isDshmRuntime(options))return 'dshm-local-engine'
  return (options.platform??process.platform)==='android'?'android-local-engine':'unknown'
}
export function goLocalManagementPresentation(req,options) {
  return mobileLocalManagementMode(req,options)==='go-local-engine'
}
// Only use on the existing authenticated owner/same-origin route.
export function renderMobileManagementPage(page,req,options) {
  const mode=mobileLocalManagementMode(req,options)
  const marker=mode==='dshm-local-engine'?'data-dshm-local-management="1"':mode==='go-local-engine'?'data-go-local-management="1"':mode==='android-local-engine'?'data-android-local-management="1"':mode==='dsha-local-engine'?'data-dsha-local-management="1"':''
  return marker?page.replace('<html lang="zh-CN">','<html lang="zh-CN" '+marker+'>'):page
}
export function managementPath(tab, anchor) {
  const safeTab=['firststart','models','home','life','life-agent'].includes(tab)?tab:''
  return '/api/bili-duty/manage'+(safeTab?'?tab='+encodeURIComponent(safeTab):'')+(safeTab==='firststart'&&anchor==='fs-deps-card'?'#fs-deps-card':safeTab==='life-agent'&&anchor==='life-now-settings'?'#life-now-settings':'')
}

// Browser receives only a clean loopback URL. No Host header, token, or cookie
// participates in address construction. The public landing UI grants no access.
export function managementBrowserUrl(webServer, tab, anchor) {
  const origin = new URL(webServer.getOrigin())
  if (!['http:', 'https:'].includes(origin.protocol) || !['127.0.0.1','localhost','[::1]'].includes(origin.hostname) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw Error('宿主未提供可信本机浏览器地址')
  return new URL(managementPath(tab, anchor).replace('/manage','/browser'), origin).href
}
// The newer Token Provider contributes public root entry URLs through the
// WebServer event, rather than a Connection method. A Desktop service alone
// is not proof that any provider is registered; the actual emit decides.
function optionalService(read){
  try{return read()}catch{return undefined}
}
function desktopControl(ctx){
  return optionalService(()=>ctx.desktopPermissions)||optionalService(()=>ctx.get?.('desktopPermissions'))
}
function hasEntryUrlEvent(ctx) {
  if(typeof ctx.emit!=='function')return false
  // Some hosts throw when an unrelated optional service is absent.
  return Boolean(desktopControl(ctx)||optionalService(()=>ctx.connection?.authentication)||
    optionalService(()=>ctx.get?.('connection.authentication'))||
    optionalService(()=>ctx.webServer?.collectIndexInjections&&typeof ctx.connection?.requestRejection!=='function'))
}
export function managementHostLoginAvailable(ctx) {
  return typeof ctx.connection?.authenticatedUrl==='function'||hasEntryUrlEvent(ctx)
}
function trustedRootLogin(raw,origin) {
  if(typeof raw!=='string'||raw.length>8192)return null
  try{
    const u=new URL(raw)
    return u.origin===origin&&u.pathname==='/'&&!u.username&&!u.password&&!u.hash&&u.searchParams.getAll('token').length===1&&u.searchParams.get('token')&&Array.from(u.searchParams.keys()).length===1?u:null
  }catch{return null}
}
// Capabilities, not a version/brand guess. NEXT documents desktopPermissions
// as its browser-access control. Older official Host exposes authenticatedUrl.
export function managementBrowserAuthMode(ctx) {
  if(desktopControl(ctx))return 'desktop-settings'
  if(managementHostLoginAvailable(ctx))return 'host-launch'
  return 'pairing-or-direct'
}
// Check only whether the public guide itself is reachable. This does NOT test
// the user's browser cookie or grant access. An outer Host gate can reject even
// our anonymous guide before the plugin runs. No redirects or credentials.
export async function managementPublicGuideAccess(url, fetchImpl=fetch) {
  try {
    const r=await fetchImpl(url,{method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(2000)})
    if(r.body)await r.body.cancel().catch(()=>{})
    return r.status===403?'blocked':r.status===401?'needs-login':r.ok?'reachable':'unknown'
  }catch{return 'unknown'}
}
// Owner route only, explicit desktop action; use the Host's public launch API.
// The credential goes exclusively to the system browser, not the plugin's
// HTTP response, logs, clipboard or React state. Never reuse the shell /open URL.
export async function launchManagementHostLogin(ctx,{tab,anchor,probeId,singleTab,plainRoot=false,openGuide=false,spawn,platform=process.platform,fetchImpl=fetch,onDiagnostic=()=>{},onGuideSubmitted=()=>{}}={}) {
  const fail=reason=>{onDiagnostic(reason);return false}
  try {
    const mode=managementBrowserAuthMode(ctx)
    if(!['host-launch','desktop-settings'].includes(mode)||!managementHostLoginAvailable(ctx))return fail('official-login-unavailable')
    const guide=managementBrowserUrl(ctx.webServer)
    // NEXT (and newer hosts without the legacy admission API) must respect
    // the public browser-access switch. Recheck at
    // launch, not just at the earlier UI probe; never bypass its outer gate.
    if(mode==='desktop-settings'||typeof ctx.connection?.requestRejection!=='function'){
      const access=await managementPublicGuideAccess(guide,fetchImpl)
      // 401 means the anonymous guide requires a session, not that browser
      // access has been denied. Only the official root exchange may establish it.
      if(!['reachable','needs-login'].includes(access))return fail(access==='blocked'?'browser-access-blocked':'browser-access-unconfirmed')
    }
    const origin=new URL(guide).origin
    let login
    if(typeof ctx.connection?.authenticatedUrl==='function'){
      let raw;try{raw=await ctx.connection.authenticatedUrl(origin+'/')}catch{return fail('official-login-request-failed')}
      login=trustedRootLogin(raw,origin)
      if(!login)return fail('official-login-invalid-url')
    }else{
      // Official public event: the WebServer must be the dispatch subject.
      // No IPC, token file, cookie minting, or credential-bearing HTTP reply.
      const entries=[]
      try{
        const pending=ctx.emit(ctx.webServer,'webserver/entry-url',origin+'/',entries)
        if(typeof pending?.then==='function'){
          let timer
          try{
            await Promise.race([pending,new Promise((_,reject)=>{timer=setTimeout(reject,2000)})])
          }finally{clearTimeout(timer)}
        }
      }catch{return fail('official-entry-request-failed')}
      if(!entries.length)return fail('official-entry-unavailable')
      const valid=new Map()
      for(const entry of entries){
        if(entry?.open!==true)continue
        const candidate=trustedRootLogin(entry.url,origin)
        if(candidate)valid.set(candidate.href,candidate)
      }
      if(valid.size!==1)return fail('official-entry-invalid-url')
      login=valid.values().next().value
    }
    // The host may have restarted or rebound while resolving a provider.
    if(managementBrowserUrl(ctx.webServer)!==guide||managementBrowserAuthMode(ctx)!==mode)return fail('browser-access-unconfirmed')
    if(!plainRoot&&singleTab&&typeof probeId==='string'&&/^[a-f0-9-]{36}$/i.test(probeId)){
      const fragment=new URLSearchParams({'dafeiyu-manage':'1',probe:probeId})
      const target=new URL(managementPath(tab,anchor),origin)
      if(target.searchParams.has('tab'))fragment.set('tab',target.searchParams.get('tab'))
      if(target.hash)fragment.set('anchor',target.hash.slice(1))
      login.hash=fragment.toString()
    }
    const submit=href=>new Promise(resolve=>{
      // Windows PowerShell -Command is subject to native argv quoting and a
      // detached process can report exit 0 without opening a URL. Use a fixed
      // encoded script (never the credential), a real stdin stream and an
      // explicit ShellExecute acknowledgement. This is still NOT navigation.
      const win=platform==='win32'
      const script="$ErrorActionPreference='Stop'; try { $reader=[System.IO.StreamReader]::new([Console]::OpenStandardInput(),[System.Text.Encoding]::UTF8); $u=$reader.ReadToEnd(); if ([string]::IsNullOrWhiteSpace($u)) { exit 2 }; $uri=[Uri]::new($u,[UriKind]::Absolute); if ($uri.Scheme -notin @('http','https') -or -not $uri.IsLoopback) { exit 2 }; $info=[System.Diagnostics.ProcessStartInfo]::new(); $info.FileName=$u; $info.UseShellExecute=$true; [void][System.Diagnostics.Process]::Start($info); [Console]::Out.WriteLine('DSH_BROWSER_DISPATCHED'); exit 0 } catch { exit 3 }"
      const args=win?['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')]:[href]
      let child;try{child=spawn(win?'powershell.exe':platform==='darwin'?'open':'xdg-open',args,{detached:!win,stdio:win?['pipe','pipe','ignore']:'ignore',shell:false})}catch{return resolve('browser-launch-failed')}
      let settled=false,receipt=''
      const finish=reason=>{if(settled)return;settled=true;clearTimeout(timer);resolve(reason)}
      const timer=setTimeout(()=>{finish('browser-launch-timeout');if(win)try{child.kill()}catch{/* no repeat dispatch */}},4000)
      child.once('error',()=>finish('browser-launch-failed'))
      if(win){
        child.stdout?.on('data',chunk=>{if(receipt.length<128)receipt=(receipt+String(chunk)).slice(0,128)})
        child.stdout?.on('error',()=>finish('browser-launch-unconfirmed'))
        child.stdin.on('error',()=>finish('browser-launch-failed'))
        // close follows stdout drain; never print or retain unexpected output.
        child.once('close',code=>finish(code!==0?'browser-launch-failed':receipt.trim()==='DSH_BROWSER_DISPATCHED'?'submitted':'browser-launch-unconfirmed'))
        child.stdin.end(href)
      }else{child.once('exit',code=>finish(code===0?'submitted':'browser-launch-failed'));child.unref?.()}
    })
    const result=await submit(login.href)
    if(result!=='submitted')return fail(result)
    // NEXT's root and the clean guide must use the same OS browser opener.
    // Do not append credentials to the guide or claim either page was visited.
    // If the guide launch fails, the existing native-client fallback can still
    // open it. Never issue another root token merely to recover the guide.
    if(mode==='desktop-settings'&&plainRoot&&openGuide&&typeof probeId==='string'&&/^[a-f0-9-]{36}$/i.test(probeId)){
      const cleanGuide=new URL(managementBrowserUrl(ctx.webServer,tab,anchor))
      if(cleanGuide.origin===origin){
        cleanGuide.searchParams.set('probe',probeId);cleanGuide.searchParams.set('hold','1')
        let submitted=false;try{submitted=await submit(cleanGuide.href)==='submitted'}catch{/* native fallback */}
        onGuideSubmitted(submitted)
      }
    }
    return true
  }catch{return fail('browser-launch-failed')}
}
// A short-lived correlation ID is NOT a credential. The anonymous browser
// may report only its initial probe result; the authenticated Desktop alone
// may consume it and decide whether to call the official Host login RPC.
// No login URL, token, cookie, business state or user identity is stored here.
export function createManagementBrowserProbes({now=Date.now}={}) {
  const pending=new Map()
  function prune(){for(const [id,row] of pending)if(row.until<=now())pending.delete(id)}
  return {
    begin(origin){
      prune();if(pending.size>=32)return null
      const id=randomUUID();pending.set(id,{origin,until:now()+90000,state:'pending',needsLoginDelivered:false,launchPhase:''});return id
    },
    markLaunch(id,origin,phase){
      prune();const row=pending.get(id)
      if(!row||row.origin!==origin||!['submitted','official-login-unavailable','official-login-request-failed','official-login-invalid-url','official-entry-unavailable','official-entry-request-failed','official-entry-invalid-url','browser-access-blocked','browser-access-unconfirmed','browser-launch-failed','browser-launch-unconfirmed','browser-launch-timeout'].includes(phase))return false
      row.launchPhase=phase;return true
    },
    launchPhase(id,origin){
      prune();const row=pending.get(id)
      return row?.origin===origin?row.launchPhase:''
    },
    report(id,origin,state){
      prune();const row=pending.get(id)
      if(!row||row.origin!==origin||!['ready','ready-in-place','needs-login','unavailable'].includes(state))return false
      if(row.state==='pending'&&['ready','ready-in-place','needs-login','unavailable'].includes(state)){row.state=state;return true}
      if(row.state==='needs-login'&&state==='needs-login')return true
      if(row.state==='needs-login'&&['ready','ready-in-place','unavailable'].includes(state)){row.state=state;return true}
      return false
    },
    take(id,origin){
      prune();const row=pending.get(id)
      if(!row||row.origin!==origin)return 'unavailable'
      if(row.state==='needs-login'){
        if(!row.needsLoginDelivered){row.needsLoginDelivered=true;return 'needs-login'}
        return 'pending'
      }
      if(row.state!=='pending')pending.delete(id)
      return row.state
    },
  }
}
// Official Host root exchange redirects to ./ without a fragment. The browser
// carries the presentation-only fragment to the authenticated index. No token
// is read, issued, stored or delivered by this transform. All business routes
// still require the real owner and the browser guide verifies the HTML.
export const managementIndexHandoffScript = `(() => {
  const u = new URL(location.href);
  if (!['http:', 'https:'].includes(u.protocol) || !['127.0.0.1','localhost','[::1]'].includes(u.hostname) || u.pathname !== '/' || u.search) return;
  const p = new URLSearchParams(u.hash.slice(1));
  if (p.get('dafeiyu-manage') !== '1' || p.getAll('dafeiyu-manage').length !== 1 || [...p.keys()].some(k=>!['dafeiyu-manage','probe','tab','anchor'].includes(k)) || [...p.keys()].some(k=>p.getAll(k).length!==1)) return;
  const id=p.get('probe'),tab=p.get('tab'),anchor=p.get('anchor');
  if (!/^[a-f0-9-]{36}$/i.test(id||'') || (tab && !['firststart','models','home','life','life-agent'].includes(tab)) || (anchor && !(tab==='firststart' && anchor==='fs-deps-card') && !(tab==='life-agent' && anchor==='life-now-settings'))) return;
  const target = new URL('/api/bili-duty/browser',u.origin);
  if(tab)target.searchParams.set('tab',tab);
  target.searchParams.set('probe',id);target.searchParams.set('hold','single');
  if(anchor)target.hash=anchor;
  location.replace(target.href);
})()`
export function managementIndexHandoff(html) {
  return html.replace(/<head(?:\s[^>]*)?>/i, tag=>tag+'<script>'+managementIndexHandoffScript+'</script>')
}
const browserScript = `(() => {
  const p = new URL(location.href), tab = p.searchParams.get('tab');
  const allowed = ['firststart','models','home','life','life-agent'];
  const path = '/api/bili-duty/manage' + (allowed.includes(tab) ? '?tab=' + encodeURIComponent(tab) : '');
  const target = path + (tab === 'firststart' && p.hash === '#fs-deps-card' ? '#fs-deps-card' : tab === 'life-agent' && p.hash === '#life-now-settings' ? '#life-now-settings' : '');
  const status = document.getElementById('status'), login = document.getElementById('login'), retry = document.getElementById('retry');
  let busy = false, timer = null, until = 0;
  let automatic = p.searchParams.get('auto') === '1'; // old launchers remain compatible
  const probeId=p.searchParams.get('probe'), singlePage=p.searchParams.get('hold')==='single'&&!!probeId, holdForDesktop=(p.searchParams.get('hold')==='1'||singlePage)&&!!probeId;
  let reportedState='', launchPhase='', expired=false;
  async function report(state) {
    if(!probeId||(reportedState===state&&state!=='needs-login')||reportedState==='ready'||reportedState==='ready-in-place'||reportedState==='unavailable')return false;
    try {
      // A single launch may report 401, then ready after the official Host login.
      // The correlation ID is never a credential and is accepted only on this origin.
      const r=await fetch('/api/bili-duty/browser/probe',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'origin',headers:{'content-type':'application/json','x-dafeiyu-management-intent':'1'},body:JSON.stringify({id:probeId,state}),signal:AbortSignal.timeout(2000)});
      launchPhase=r.headers?.get?.('x-dafeiyu-login-phase')||launchPhase;
      if(r.status===204)reportedState=state;
      return r.status===204;
    } catch {return false;}
  }
  function stopWait() {clearInterval(timer);timer=null;automatic=false;}
  function timeoutMessage() {
    expired=true;stopWait();status.textContent='自动授权超时（最后一次管理页返回 HTTP 401 或尚未确认）。请在 DSH → 桌面设置 → 浏览器访问中打开当前 Browser addresses 完整登录地址，再点击重新检查。';login.hidden=false;login.className='';
  }
  function wait(ms) {clearInterval(timer);expired=false;until=Date.now()+ms;timer=setInterval(()=>{if(Date.now()>=until){timeoutMessage();return;}void check();},ms===300000?5000:2000);}
  const failureMessages={
    'official-login-unavailable':'宿主未提供旧版官方根登录接口',
    'official-login-request-failed':'宿主生成根登录地址失败',
    'official-login-invalid-url':'旧版官方登录地址不符合当前 Profile',
    'official-entry-unavailable':'新 Token Provider 未提供官方登录地址',
    'official-entry-request-failed':'新 Token Provider 入口收集失败',
    'official-entry-invalid-url':'新 Token Provider 没有唯一可信的本机根登录地址',
    'browser-access-blocked':'Profile 浏览器访问已被拒绝',
    'browser-access-unconfirmed':'无法确认 Profile 浏览器访问权限',
    'browser-launch-failed':'系统浏览器启动失败',
    'browser-launch-unconfirmed':'Windows 启动器未返回实际 ShellExecute 提交回执',
    'browser-launch-timeout':'系统浏览器启动超时'
  };
  async function check() {
    if (busy) return; busy = true;
    try {
      const r = await fetch(path, {credentials:'same-origin', cache:'no-store', redirect:'manual', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(5000)});
      const html = r.ok && /text\\/html/i.test(r.headers.get('content-type') || '');
      let valid = html && r.headers.get('x-dafeiyu-management') === '1';
      if(html&&!valid&&typeof r.text==='function'){const text=await r.text();valid=text.includes('<meta name="dafeiyu-'+'management" content="1">');}
      else if (r.body) await r.body.cancel().catch(()=>{});
      if (valid) {
        await report(holdForDesktop&&!singlePage?'ready-in-place':'ready');stopWait();
        try{window.focus()}catch{}
        location.replace(target);return;
      }
      const accepted=await report(r.status===401?'needs-login':'unavailable');
      // A late response must not overwrite the deadline or restart it.
      if(r.status===401&&(expired||(until&&Date.now()>=until))){timeoutMessage();return;}
      if(r.status===401&&failureMessages[launchPhase]){
        stopWait();status.textContent='自动授权失败（HTTP 401）：'+failureMessages[launchPhase]+'。请在 DSH 桌面设置的浏览器访问中打开当前 Browser addresses 完整登录地址，再重新检查。';login.hidden=false;login.className='';return;
      }
      if(r.status===401&&!timer&&!until&&(holdForDesktop||accepted)){automatic=true;wait(45000);}
      login.hidden = r.status !== 401;
      login.className = automatic ? 'auto' : '';
      status.textContent = r.status === 401 ? (automatic ? (probeId ? '正在尝试 DSH 官方自动授权（HTTP 401，'+(launchPhase==='submitted'?(singlePage?'已提交官方根登录，当前跳转页仍未获管理权限':'已提交官方根登录，等待浏览器 Cookie'):'尚未确认根登录已提交')+'；剩余 '+Math.max(0,Math.ceil((until-Date.now())/1000))+' 秒）。' : '正在打开管理中心，请稍候。') : '浏览器返回 HTTP 401。请在 DSH 桌面设置 → 浏览器访问打开当前 Browser addresses 完整登录地址；裸根页面不包含登录凭据。只有看到「配对此设备」才需要八位配对码。') : r.ok?'宿主返回 HTTP '+r.status+'，但不是已授权的大肥鱼管理中心 HTML。':'暂时无法打开管理中心（HTTP ' + r.status + '）。请检查 DSH 登录状态及浏览器访问设置。';
      if (r.status !== 401) stopWait();
    } catch { await report('unavailable'); status.textContent = '无法确认宿主状态，请回到 DSH 设置检查登录及浏览器访问。'; stopWait(); login.hidden=true; }
    finally { busy = false; }
  }
  login.addEventListener('click', () => {automatic=false;login.className='';wait(300000);});
  retry.addEventListener('click', () => { if(expired||!timer){expired=false;until=0;} void check(); });
  if(automatic)wait(45000);
  void check();
})()`
const browserStyle=':root{color-scheme:light dark;font-family:system-ui,sans-serif}body{margin:0;background:Canvas;color:CanvasText;line-height:1.65}main{max-width:560px;margin:8vh auto;padding:24px;border:1px solid GrayText;border-radius:16px}h1{font-size:24px}p{margin:16px 0}a,button{font:inherit;padding:10px 14px;border-radius:8px;border:1px solid #305fd1}a{display:inline-block;background:#305fd1;color:white;text-decoration:none}a.auto{background:Canvas;color:CanvasText}a[hidden]{display:none}button{cursor:pointer;background:Canvas;color:CanvasText}@media(max-width:620px){main{margin:16px;padding:18px}}'
export function managementBrowserLanding(req, res) {
  if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405, {'allow':'GET, HEAD','cache-control':'no-store'});return res.end()}
  const hash = createHash('sha256').update(browserScript).digest('base64')
  const styleHash = createHash('sha256').update(browserStyle).digest('base64')
  res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'sha256-"+styleHash+"'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"})
  return res.end(req.method==='HEAD'?undefined:'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>大肥鱼 · 管理中心登录</title><style>'+browserStyle+'</style><main><h1>🐟 大肥鱼管理中心</h1><p id="status" role="status" aria-live="polite">尚未取得管理中心授权状态。若此文字一直不变，浏览器可能没有执行检查脚本；请刷新此页，或从 DSH 桌面设置 → 浏览器访问打开当前 Browser addresses 完整登录地址。</p><noscript><p>浏览器未启用 JavaScript，无法自动检查授权。</p></noscript><p><a id="login" href="/" target="_blank" rel="noopener noreferrer" hidden>打开 DSH 根页面（不含登录凭据）↗</a></p><p><button id="retry" type="button">重新检查</button></p><p><strong>无需另一台设备，也无需寻找「远程连接」设置。</strong> 若宿主支持配对，可在当前 DSH 客户端的设置中选择大肥鱼批准。授权后，浏览器也能访问完整的 DSH 功能，请只批准自己发起的申请。</p></main><script>'+browserScript+'</script></html>')
}
