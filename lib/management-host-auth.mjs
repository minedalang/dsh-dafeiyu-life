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
export function managementAuthError(status) {
  return {ok:false,code:status===401?'host-auth-required':status===403?'host-owner-required':'host-auth-unavailable',
    error:status===401?'DSH 宿主尚未登录，请从已登录的 DSH 内打开管理中心；无需重扫 B站二维码。':status===403?'需要 DSH 主人权限。':'DSH 宿主认证暂不可用，请返回 DSH 检查登录或重启。'}
}
// The Desktop bridge may strip Origin. A non-simple explicit header is a
// CSRF intent marker, NOT identity. Only call AFTER authenticated owner and
// the existing local/same-origin fence; never accept a contradictory Origin.
export function explicitManagementIntent(req) {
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
export function goLocalManagementPresentation(req,options) {
  return isGoLocalEngineRuntime(options)&&
    ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(String(req.socket?.remoteAddress||''))
}
export function managementPath(tab, anchor) {
  const safeTab=['firststart','models','home','life','life-agent'].includes(tab)?tab:''
  return '/api/bili-duty/manage'+(safeTab?'?tab='+encodeURIComponent(safeTab):'')+(safeTab==='firststart'&&anchor==='fs-deps-card'?'#fs-deps-card':'')
}

// Browser receives only a clean loopback URL. No Host header, token, or cookie
// participates in address construction. The public landing UI grants no access.
export function managementBrowserUrl(webServer, tab, anchor) {
  const origin = new URL(webServer.getOrigin())
  if (!['http:', 'https:'].includes(origin.protocol) || !['127.0.0.1','localhost','[::1]'].includes(origin.hostname) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw Error('宿主未提供可信本机浏览器地址')
  return new URL(managementPath(tab, anchor).replace('/manage','/browser'), origin).href
}
// Capabilities, not a version/brand guess. NEXT documents desktopPermissions
// as its browser-access control. Older official Host exposes authenticatedUrl.
export function managementBrowserAuthMode(ctx) {
  try {if(ctx.get?.('desktopPermissions')||ctx.desktopPermissions)return 'desktop-settings'}catch{/* optional service */}
  if(typeof ctx.connection?.authenticatedUrl==='function')return 'host-launch'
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
export async function launchManagementHostLogin(ctx,{tab,anchor,probeId,singleTab,spawn,platform=process.platform,fetchImpl=fetch,onDiagnostic=()=>{}}={}) {
  const fail=reason=>{onDiagnostic(reason);return false}
  try {
    const mode=managementBrowserAuthMode(ctx)
    if(!['host-launch','desktop-settings'].includes(mode)||typeof ctx.connection?.authenticatedUrl!=='function')return fail('official-login-unavailable')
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
    let raw;try{raw=await ctx.connection.authenticatedUrl(origin+'/')}catch{return fail('official-login-request-failed')}
    if(typeof raw!=='string'||raw.length>8192)return fail('official-login-invalid-url')
    let login;try{login=new URL(raw)}catch{return fail('official-login-invalid-url')}
    if(login.origin!==origin||login.pathname!=='/'||login.username||login.password||login.hash||login.searchParams.getAll('token').length!==1||!login.searchParams.get('token')||Array.from(login.searchParams.keys()).length!==1)return fail('official-login-invalid-url')
    if(singleTab&&typeof probeId==='string'&&/^[a-f0-9-]{36}$/i.test(probeId)){
      const fragment=new URLSearchParams({'dafeiyu-manage':'1',probe:probeId})
      const target=new URL(managementPath(tab,anchor),origin)
      if(target.searchParams.has('tab'))fragment.set('tab',target.searchParams.get('tab'))
      if(target.hash)fragment.set('anchor',target.hash.slice(1))
      login.hash=fragment.toString()
    }
    return await new Promise(resolve=>{
      // No shell interpolation; on Windows send the URL over stdin, not the
      // command string or inherited environment. Never print subprocess output.
      const win=platform==='win32'
      const child=spawn(win?'powershell.exe':platform==='darwin'?'open':'xdg-open',win?['-NoProfile','-NonInteractive','-Command','$u=[Console]::In.ReadToEnd(); Start-Process -FilePath $u -ErrorAction Stop']:[login.href],{detached:true,stdio:win?['pipe','ignore','ignore']:'ignore',shell:false})
      const timer=setTimeout(()=>finish(false,'browser-launch-timeout'),4000)
      let settled=false;const finish=(ok,reason)=>{if(settled)return;settled=true;clearTimeout(timer);if(!ok)onDiagnostic(reason);resolve(ok)}
      child.once('error',()=>finish(false,'browser-launch-failed'))
      child.once('exit',code=>finish(code===0,'browser-launch-failed'))
      if(win){child.stdin.on('error',()=>finish(false,'browser-launch-failed'));child.stdin.end(login.href)}
      child.unref?.()
    })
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
      const id=randomUUID();pending.set(id,{origin,until:now()+90000,state:'pending',needsLoginDelivered:false});return id
    },
    report(id,origin,state){
      prune();const row=pending.get(id)
      if(!row||row.origin!==origin||!['ready','ready-in-place','needs-login','unavailable'].includes(state))return false
      if(row.state==='pending'&&['ready','ready-in-place','needs-login','unavailable'].includes(state)){row.state=state;return true}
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
  if (!/^[a-f0-9-]{36}$/i.test(id||'') || (tab && !['firststart','models','home','life','life-agent'].includes(tab)) || (anchor && !(tab==='firststart' && anchor==='fs-deps-card'))) return;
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
  const target = path + (tab === 'firststart' && p.hash === '#fs-deps-card' ? '#fs-deps-card' : '');
  const status = document.getElementById('status'), login = document.getElementById('login'), retry = document.getElementById('retry');
  let busy = false, timer = null, until = 0;
  let automatic = p.searchParams.get('auto') === '1'; // old launchers remain compatible
  const probeId=p.searchParams.get('probe'), singlePage=p.searchParams.get('hold')==='single'&&!!probeId, holdForDesktop=(p.searchParams.get('hold')==='1'||singlePage)&&!!probeId;
  let reportedState='';
  async function report(state) {
    if(!probeId||reportedState===state||reportedState==='ready'||reportedState==='ready-in-place'||reportedState==='unavailable')return false;
    try {
      // A single launch may report 401, then ready after the official Host login.
      // The correlation ID is never a credential and is accepted only on this origin.
      const r=await fetch('/api/bili-duty/browser/probe',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'origin',headers:{'content-type':'application/json','x-dafeiyu-management-intent':'1'},body:JSON.stringify({id:probeId,state}),signal:AbortSignal.timeout(2000)});
      if(r.status===204)reportedState=state;
      return r.status===204;
    } catch {return false;}
  }
  function stopWait() {clearInterval(timer);timer=null;automatic=false;}
  function wait(ms) {clearInterval(timer);until=Date.now()+ms;timer=setInterval(()=>{if(Date.now()>=until){stopWait();status.textContent='打开超时，请检查宿主访问设置；如支持配对，可手动授权。';login.hidden=false;login.className='';return;}void check();},ms===300000?5000:2000);}
  async function check() {
    if (busy) return; busy = true;
    try {
      const r = await fetch(path, {credentials:'same-origin', cache:'no-store', redirect:'manual', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(5000)});
      const valid = r.ok && r.headers.get('x-dafeiyu-management') === '1' && /text\\/html/i.test(r.headers.get('content-type') || '');
      if (r.body) await r.body.cancel().catch(()=>{});
      if (valid) {
        await report(holdForDesktop&&!singlePage?'ready-in-place':'ready');stopWait();
        try{window.focus()}catch{}
        location.replace(target);return;
      }
      const accepted=await report(r.status===401?'needs-login':'unavailable');
      if(r.status===401&&holdForDesktop&&!timer&&(!until||Date.now()<until)){automatic=true;wait(45000);}else if(r.status===401&&accepted&&!timer){automatic=true;wait(45000);}
      login.hidden = r.status !== 401;
      login.className = automatic ? 'auto' : '';
      status.textContent = r.status === 401 ? (automatic ? (probeId ? '正在尝试 DSH 官方自动授权（如宿主支持），完成后将自动打开管理中心。' : '正在打开管理中心，请稍候。') : '浏览器返回 HTTP 401。请回到 DSH 原生设置，使用宿主支持的官方登录入口；NEXT 请检查桌面设置中的浏览器访问。只有看到「配对此设备」才需要八位配对码。') : '暂时无法打开管理中心（HTTP ' + r.status + '）。请检查 DSH 登录状态及浏览器访问设置。';
      if (r.status !== 401) stopWait();
    } catch { await report('unavailable'); status.textContent = '无法确认宿主状态，请回到 DSH 设置检查登录及浏览器访问。'; stopWait(); login.hidden=true; }
    finally { busy = false; }
  }
  login.addEventListener('click', () => {automatic=false;login.className='';wait(300000);});
  retry.addEventListener('click', () => { void check(); });
  if(automatic)wait(45000);
  void check();
})()`
const browserStyle=':root{color-scheme:light dark;font-family:system-ui,sans-serif}body{margin:0;background:Canvas;color:CanvasText;line-height:1.65}main{max-width:560px;margin:8vh auto;padding:24px;border:1px solid GrayText;border-radius:16px}h1{font-size:24px}p{margin:16px 0}a,button{font:inherit;padding:10px 14px;border-radius:8px;border:1px solid #305fd1}a{display:inline-block;background:#305fd1;color:white;text-decoration:none}a.auto{background:Canvas;color:CanvasText}a[hidden]{display:none}button{cursor:pointer;background:Canvas;color:CanvasText}@media(max-width:620px){main{margin:16px;padding:18px}}'
export function managementBrowserLanding(req, res) {
  if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405, {'allow':'GET, HEAD','cache-control':'no-store'});return res.end()}
  const hash = createHash('sha256').update(browserScript).digest('base64')
  const styleHash = createHash('sha256').update(browserStyle).digest('base64')
  res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'sha256-"+styleHash+"'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"})
  return res.end(req.method==='HEAD'?undefined:'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>大肥鱼 · 管理中心登录</title><style>'+browserStyle+'</style><main><h1>🐟 大肥鱼管理中心</h1><p id="status" role="status" aria-live="polite">正在检查浏览器访问权限…</p><p><a id="login" href="/" target="_blank" rel="noopener noreferrer" hidden>打开 DSH 根页面（不含登录凭据）↗</a></p><p><button id="retry" type="button">重新检查</button></p><p><strong>无需另一台设备，也无需寻找「远程连接」设置。</strong> 若宿主支持配对，可在当前 DSH 客户端的设置中选择大肥鱼批准。授权后，浏览器也能访问完整的 DSH 功能，请只批准自己发起的申请。</p></main><script>'+browserScript+'</script></html>')
}
