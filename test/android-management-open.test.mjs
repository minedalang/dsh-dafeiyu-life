import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, mkdtempSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'
import {runInNewContext} from 'node:vm'
import {apply} from '../index.js'
import {registerGoNativeManagement,goManagementView,goSetupView} from '../lib/go-native-management.mjs'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
// Exercise the real button handler without loading the entire React/settings host.
const start = source.indexOf("      const openExternalManagementLink = href => {")
const end = source.indexOf('\n\n      const patch = async (p, what) => {', start)
assert.ok(start > 0 && end > start, 'management handler exists')
const handlerSource = source.slice(start, end)
function browser({userAgent = 'Android', protocol = 'https:', fetchImpl, postImpl, maxTouchPoints = 0, innerWidth = 1024, timerImpl=setTimeout} = {}) {
  const navigated = [], errors = [], posts = [], requests = [], results = [], expanded = []; let nonce=0
  const window = {navigator: {userAgent, maxTouchPoints}, innerWidth, location: {protocol, host: protocol==='dsh-app:'?'app':'localhost', assign(url) {navigated.push(url)}}}
  const fetch = async (...args) => {requests.push(args); return fetchImpl?.(...args)}
  const jpost = async (...args) => {posts.push(args); return postImpl?.(...args)}
  const [openManage,openLogin] = runInNewContext(handlerSource + '\n;[onOpenManage,onOpenBrowserLogin]', {
    window, fetch, jpost, URL, URLSearchParams, crypto:{randomUUID:()=>`rpc-${++nonce}`}, AbortController, AbortSignal, setTimeout:timerImpl, clearTimeout, manageOpenAbort:{current:null},setManageOpening(){},setManageNotice:v=>results.push(v),setBrowserAuthExpanded:v=>expanded.push(v),setManageBrowser() {}, setBrowserAuthMode(){}, setPairCode(){},setPairResult:v=>results.push(v),pairAbort:{current:null},manageBrowser:null, document:{body:{appendChild(){}},createElement(){return {click(){navigated.push(this.href)},remove(){}}}}, setManageError: text => errors.push(text), say() {},
  })
  return {openManage, openLogin, navigated, errors, posts, requests, results, expanded}
}

// A Windows launcher must return the fixed stdout receipt and finish draining
// pipes. Exit 0 alone is deliberately insufficient.
function windowsDispatch(child,code=0,receipt=true){
 if(receipt)child.stdout.emit('data','DSH_BROWSER_DISPATCHED\n')
 child.emit('exit',code);child.emit('close',code)
}
test('安卓 HTTPS 同源入口：由当前 WebView 打开，不触发后台系统浏览器', async () => {
  const app = browser({fetchImpl: () => ({ok: true, headers: {get: name => name === 'content-type' ? 'text/html; charset=utf-8' : name === 'x-dafeiyu-management' ? '1' : ''}})})
  await app.openManage('firststart')
  assert.deepEqual(app.navigated, ['/api/bili-duty/manage?tab=firststart&inside=1'])
  assert.equal(app.posts.length, 0)
  assert.equal(app.requests.length, 1)
  assert.equal(app.requests[0][1].credentials, 'same-origin')
  assert.equal(app.requests[0][1].redirect, 'manual')
  assert.equal(app.errors.at(-1), "")
})

test('安卓远程网关拒绝管理页时，留在设置页并显示安全原因', async () => {
  const app = browser({fetchImpl: () => ({ok: false, status: 403})})
  await app.openManage()
  assert.deepEqual(app.navigated, [])
  assert.match(app.errors.at(-1), /HTTP 403/)
  assert.match(app.errors.at(-1), /不要直接将电脑本机 DSH 端口暴露到公网/)
  assert.equal(app.posts.length, 0)
})

test('DSH Mobile 只使用当前已配对网关路径：私有 scheme 不能跳到手机的 127.0.0.1', async () => {
  const app = browser({protocol: 'dsh:'})
  await app.openManage()
  assert.deepEqual(app.navigated, [])
  assert.equal(app.posts.length, 0)
  assert.match(app.errors.at(-1), /不是受支持的 DSH Desktop 或 HTTP\(S\) 登录\/配对页面/)
})

test('DSH Mobile 响应 200 但跳转到了登录 HTML 时拒绝静默导航', async () => {
  const app = browser({fetchImpl: () => ({ok: true, headers: {get: () => 'text/html'}, text: async () => '<html><title>重新登录</title></html>'})})
  await app.openManage()
  assert.deepEqual(app.navigated, [])
  assert.match(app.errors.at(-1), /不是大肥鱼管理中心/)
})

test('网关剥离非必要自定义响应头时，通过管理页标记确认，不将 HTML 误当登录页', async () => {
  const app = browser({fetchImpl: () => ({ok: true, headers: {get: name => name === 'content-type' ? 'text/html' : ''}, text: async () => '<meta name="dafeiyu-management" content="1">很长的管理中心页面'})})
  await app.openManage('models')
  assert.deepEqual(app.navigated, ['/api/bili-duty/manage?tab=models&inside=1'])
})

test('平板触控设备采用网关同源导航，即使 UA 不包含 Android', async () => {
  const app = browser({userAgent: 'Mozilla/5.0 (Linux; Tablet)', innerWidth: 690, maxTouchPoints: 5,
    fetchImpl: () => ({ok: true, headers: {get: name => name === 'content-type' ? 'text/html' : '1'}})})
  await app.openManage()
  assert.deepEqual(app.navigated, ['/api/bili-duty/manage?inside=1'])
  assert.equal(app.posts.length, 0)
})

test('旧后端未提供浏览器状态关联时仍打开干净的外部入口，不占用主聊天窗口', async () => {
  const app = browser({protocol:'dsh-app:',userAgent:'Windows',fetchImpl:()=>({ok:true,headers:{get:name=>name==='content-type'?'text/html':'1'}}),postImpl:()=>({ok:true,openIn:'external-browser',path:'/api/bili-duty/manage?tab=firststart#fs-deps-card',url:'http://127.0.0.1:8603/api/bili-duty/browser?tab=firststart#fs-deps-card'})})
  await app.openManage('firststart','fs-deps-card')
  assert.equal(app.posts.length,1)
  assert.equal(app.posts[0][1].external,true)
  assert.deepEqual(app.navigated,['http://127.0.0.1:8603/api/bili-duty/browser?tab=firststart#fs-deps-card'])
  assert.equal(app.requests[0][1].referrerPolicy,'no-referrer');assert.equal(app.requests.length,1);assert.ok(app.expanded.at(-1))
  await app.openManage('firststart','fs-deps-card',true)
  assert.equal(app.posts.length,1)
  assert.equal(app.navigated.length,1);assert.match(app.errors.at(-1),/不支持安全的管理中心顶层导航/)
})

test('Desktop direct official login uses the actual local Host root without opening or probing management', async()=>{
  for(const origin of ['http://127.0.0.1:4498','http://localhost:8603','http://[::1]:8603']){
    const app=browser({protocol:'dsh-app:',postImpl:()=>({ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser'})})
    await app.openLogin();assert.deepEqual(app.navigated,[origin+'/']);assert.equal(app.requests.length,0);assert.equal(app.posts.length,1)
  }
  for(const url of ['https://evil.example/api/bili-duty/browser','http://127.0.0.1:4498/api/bili-duty/browser?token=bad','http://user:pw@localhost:4498/api/bili-duty/browser']){
    const app=browser({protocol:'dsh-app:',postImpl:()=>({ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url})})
    await app.openLogin();assert.deepEqual(app.navigated,[]);assert.match(app.errors.at(-1),/可信本机浏览器入口/)
  }
  const mobile=browser({protocol:'https:'});await mobile.openLogin();assert.equal(mobile.posts.length,0);assert.deepEqual(mobile.navigated,[])
})

test('Desktop refuses an unexpected or credential-bearing external URL', async()=>{
  const app=browser({protocol:'dsh-app:',fetchImpl:()=>({ok:true,headers:{get:name=>name==='content-type'?'text/html':'1'}}),postImpl:()=>({ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:'http://127.0.0.1:8603/api/bili-duty/browser?token=secret'})})
  await app.openManage()
  assert.equal(app.navigated.length,0)
  assert.match(app.errors.at(-1),/可信本机浏览器入口/)
})

test('后端仅返回 URL 时不打开系统浏览器，非本机来源仍拒绝', async () => {
  const home = mkdtempSync(join(tmpdir(), 'fish-android-manage-'))
  let handler
  try {
    const ctx = {get: k => k === 'dshHomePath' ? (...p) => join(home, ...p) : undefined,
      logger: {info() {}, warn() {}}, tools: {register() {}},
      connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer: {register(x) {handler = x.handler; return {dispose() {}}}},
      effect: f => f(), settings: {describe() {return []}}}
    apply(ctx, {})
    const call = async (headers, body) => {
      const req = Readable.from([Buffer.from(JSON.stringify(body))])
      req.method = 'POST'; req.url = '/api/bili-duty/open'; req.headers = headers
      let status, payload
      await handler(req, {writeHead(code) {status = code}, end(text) {payload = String(text)}})
      return {status, result: JSON.parse(payload)}
    }
    const okay = await call({host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080'},
      {what: 'manage', tab: 'firststart', resolveOnly: true})
    assert.equal(okay.status, 200)
    assert.equal(okay.result.path, '/api/bili-duty/manage?tab=firststart')
    assert.equal('opened' in okay.result, false)
    const bad = await call({host: 'dsh.example.com', origin: 'https://dsh.example.com'},
      {what: 'manage', resolveOnly: true})
    assert.equal(bad.status, 403)
  } finally {rmSync(home, {recursive: true, force: true})}
})

test('DSH Mobile 网关的已配对同源代理可访问 HTML/JS，跨站和伪造 Host 仍被拦截', async () => {
  const home = mkdtempSync(join(tmpdir(), 'fish-mobile-gateway-'))
  let handler
  try {
    const ctx = {get: k => k === 'dshHomePath' ? (...p) => join(home, ...p) : undefined,
      logger: {info() {}, warn() {}}, tools: {register() {}},
      connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer: {register(x) {handler = x.handler; return {dispose() {}}}},
      effect: f => f(), settings: {describe() {return []}}}
    apply(ctx, {})
    const call = async (path, headers) => {
      const req = Readable.from([])
      req.method = 'GET'; req.url = path; req.headers = headers
      let status, headersOut, body
      await handler(req, {writeHead(code, h) {status = code; headersOut = h}, end(text) {body = String(text ?? '')}})
      return {status, headers: headersOut, body}
    }
    // 网关已做设备配对/HTTPS/CSRF；向本机上游转发普通插件路由。
    const upstreamHeaders = {host: '127.0.0.1:3080', referer: 'http://127.0.0.1:3080/', 'sec-fetch-site': 'same-origin'}
    const page = await call('/api/bili-duty/manage?tab=firststart', upstreamHeaders)
    assert.equal(page.status, 200)
    assert.equal(page.headers['x-dafeiyu-management'], '1')
    assert.match(page.body, /meta name="dafeiyu-management" content="1"/)
    assert.match(page.body, /<div class="manage-return-bar" hidden>/)
    const inside=await call('/api/bili-duty/manage?tab=firststart&inside=1',upstreamHeaders)
    assert.equal(inside.status,200);assert.match(inside.body,/<div class="manage-return-bar"><a/)
    assert.match(inside.body, /href="\/" aria-label="返回 DSH 主界面"/)
    assert.match(page.body, /\.manage-return-bar\{position:sticky;top:0/)
    assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/)
    const js = await call('/api/bili-duty/manage.js', upstreamHeaders)
    assert.equal(js.status, 200)
    // 模拟配对网关代理后的 JSON 写入，确认管理页可以保存配置而非只能打开静态 HTML。
    const post = async (headers, body) => {
      const req = Readable.from([Buffer.from(JSON.stringify(body))])
      req.method = 'POST'; req.url = '/api/bili-duty/config'; req.headers = headers
      let status, responseBody
      await handler(req, {writeHead(code) {status = code}, end(text) {responseBody = String(text ?? '')}})
      return {status, json: JSON.parse(responseBody)}
    }
    const saved = await post({...upstreamHeaders, origin: 'http://127.0.0.1:3080', 'content-type': 'application/json'}, {perDay: 2})
    assert.equal(saved.status, 200)
    assert.equal(saved.json.ok, true)
    const blockedWrite = await post({...upstreamHeaders, origin: 'https://attacker.example', 'sec-fetch-site': 'cross-site'}, {perDay: 3})
    assert.equal(blockedWrite.status, 403)
    const xsite = await call('/api/bili-duty/manage', {...upstreamHeaders, 'sec-fetch-site': 'cross-site'})
    assert.equal(xsite.status, 403)
    const forged = await call('/api/bili-duty/manage', {host: 'public.example:443', origin: 'https://public.example:443', 'x-forwarded-host': '127.0.0.1:3080'})
    assert.equal(forged.status, 403)
    const crossOrigin = await call('/api/bili-duty/manage', {host: '127.0.0.1:3080', origin: 'https://attacker.example'})
    assert.equal(crossOrigin.status, 403)
  } finally {rmSync(home, {recursive: true, force: true})}
})

// Real host contracts: the caller's HTTP headers cannot manufacture an owner.
test('rc.5 and alpha host owner contracts fail closed, never call alpha admit', async()=>{
  const {managementOwnerStatus,explicitManagementIntent}=await import('../lib/management-host-auth.mjs')
  const req={headers:{host:'127.0.0.1:3080','x-dafeiyu-management-intent':'1'}}
  const owner={principal:{kind:'owner'}}, guest={principal:{kind:'device'}}
  const alpha={connection:{admit(){assert.fail('alpha must not call admit')}}}
  assert.equal(await managementOwnerStatus(alpha,req,owner),200)
  assert.equal(await managementOwnerStatus(alpha,req,guest),403)
  assert.equal(await managementOwnerStatus(alpha,req),503)
  assert.equal(await managementOwnerStatus({},req),503)
  const legacy=result=>({connection:{requestRejection(){},admit(){return result}}})
  assert.equal(await managementOwnerStatus(legacy({peer:owner}),req),200)
  assert.equal(await managementOwnerStatus(legacy({peer:guest}),req),403)
  assert.equal(await managementOwnerStatus(legacy({rejection:401}),req),401)
  assert.equal(await managementOwnerStatus(legacy({rejection:403}),req),403)
  assert.equal(await managementOwnerStatus(legacy({}),req),503)
  assert.equal(explicitManagementIntent(req),true)
  assert.equal(explicitManagementIntent({headers:{host:req.headers.host}}),false)
  assert.equal(explicitManagementIntent({headers:{...req.headers,origin:'https://evil.example'}}),false)
  assert.equal(explicitManagementIntent({headers:{...req.headers,'sec-fetch-site':'cross-site'}}),false)
  assert.equal(explicitManagementIntent({headers:{'x-dafeiyu-management-intent':'1'}}),false)
})
test('production prefix requires owner for HTML, JS, reads and writes on both contracts',async()=>{
  const home=mkdtempSync(join(tmpdir(),'fish-host-auth-'));let route,admission={rejection:401}
    const fiber={},panels=new Map();let forcedWeb=false
  try{
    const ctx={get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return admission}},webServer:{register(x){route=x;return{dispose(){}}}},effect:f=>f(),settings:{describe(){return[]}}}
    ctx.fiber=fiber
    ctx.inject=(names,callback)=>{
      if(names.length!==1)return
      if(names[0]==='settings')callback({settings:{configure(){forcedWeb=true}},effect(fn){fn()}})
      if(names[0]==='dshGo')callback({dshGo:{panel(id,def){panels.set(id,def)}}})
    }
    apply(ctx,{})
    assert.equal(forcedWeb,false,'Go native settings must not force the web redirect')
    assert.deepEqual([...panels.keys()],['dafeiyu-manage','dafeiyu-setup'])
    const native=panels.get('dafeiyu-manage')
    assert.equal(native.view().title,'大肥鱼管理')
    assert.deepEqual(native.actions.setup(),{open:'panel:dafeiyu-setup'})
    assert.equal(route.auth,'required')
    const call=async(path,peer,method='GET',headers={host:'127.0.0.1:3080','x-dafeiyu-management-intent':'1'},remoteAddress)=>{
      const req=Readable.from(method==='POST'?[Buffer.from('{"perDay":2}')]:[]);Object.assign(req,{method,url:'/api/bili-duty/'+path,headers,socket:{remoteAddress}})
      let status,body,responseHeaders;await route.handler(req,{writeHead(n,h){status=n;responseHeaders=h},end(s){body=String(s??'')}},peer);return{status,body,responseHeaders}
    }
    for(const path of ['manage','manage?inside=1','manage.js','config','runtime-management-access']){
      assert.equal((await call(path)).status,401)
      assert.equal((await call(path,{principal:{kind:'device'}})).status,403)
    }
    assert.equal((await call('config',undefined,'POST')).status,401)
    const owner={principal:{kind:'owner'}}
    assert.equal((await call('manage',owner)).status,200)
    const inside=await call('manage?inside=1',owner)
    assert.equal(inside.status,200)
    assert.match(inside.body,/<div class="manage-return-bar">/)
    assert.match((await call('manage',owner)).body,/<div class="manage-return-bar" hidden>/)
    assert.equal((await call('manage?inside=1',owner,'GET',{host:'127.0.0.1:3080','sec-fetch-site':'cross-site'})).status,403)
    assert.equal((await call('manage.js',owner)).status,200)
    const access=await call('runtime-management-access',owner)
    assert.equal(access.status,200)
    assert.equal(access.responseHeaders['cache-control'],'no-store')
    const loopback=await call('runtime-management-access',owner,'GET',undefined,'::ffff:127.0.0.1')
    assert.equal(JSON.parse(loopback.body).loopbackTransport,true)
    assert.equal(JSON.parse(loopback.body).engineMode,'unknown','a proxy can use loopback too')
    const receipt=JSON.parse(access.body)
    assert.deepEqual(receipt,{ok:true,ownerVerified:true,sameOriginVerified:true,explicitIntent:true,loopbackTransport:false,
      platform:process.platform,arch:process.arch,version:JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version,engineMode:'unknown'})
    const noIntent=await call('runtime-management-access',owner,'GET',{host:'127.0.0.1:3080','x-forwarded-for':'127.0.0.1'})
    assert.equal(JSON.parse(noIntent.body).explicitIntent,false)
    assert.equal(JSON.parse(noIntent.body).loopbackTransport,false)
    assert.equal((await call('runtime-management-access',owner,'GET',{host:'127.0.0.1:3080',origin:'https://evil.example'})).status,403)
    assert.equal((await call('runtime-management-access',owner,'POST')).status===200,false)
    assert.equal((await call('config',owner,'POST')).status,200)
    assert.equal((await call('config',owner,'POST',{host:'127.0.0.1:3080',origin:'https://evil.example','x-dafeiyu-management-intent':'1'})).status,403)
    const previousRoot=process.env.DSH_GO_RUNTIME_ROOT
    try{
      delete process.env.DSH_GO_RUNTIME_ROOT
      const forged=await call('manage?inside=1',owner,'GET',{host:'127.0.0.1:3080','x-dsh-go-runtime-root':'/fixture','x-forwarded-for':'127.0.0.1'},'127.0.0.1')
      assert.doesNotMatch(forged.body,/data-go-local-management/)
      process.env.DSH_GO_RUNTIME_ROOT='/fixture/go-rootfs'
      const local=await call('manage?inside=1',owner,'GET',undefined,'127.0.0.1')
      assert.equal(local.status,200)
      assert.equal(local.body.includes('data-go-local-management="1"'),process.platform==='linux')
      const localAccess=await call('runtime-management-access',owner,'GET',undefined,'127.0.0.1')
      assert.equal(JSON.parse(localAccess.body).engineMode,process.platform==='linux'?'go-local-engine':'unknown')
      assert.doesNotMatch((await call('manage?inside=1',owner,'GET',undefined,'192.0.2.5')).body,/data-go-local-management/)
      assert.equal((await call('manage?inside=1',undefined,'GET',undefined,'127.0.0.1')).status,401)
      assert.equal((await call('manage?inside=1',{principal:{kind:'device'}},'GET',undefined,'127.0.0.1')).status,403)
      assert.equal((await call('manage?inside=1',owner,'GET',{host:'127.0.0.1:3080',origin:'https://evil.example'},'127.0.0.1')).status,403)
    }finally{if(previousRoot===undefined)delete process.env.DSH_GO_RUNTIME_ROOT;else process.env.DSH_GO_RUNTIME_ROOT=previousRoot}
    // Same production handler, Android-native process.platform simulated.
    // Real authentication is still the existing rc / alpha contract fixture.
    const platformDescriptor=Object.getOwnPropertyDescriptor(process,'platform')
    const originalRoot=process.env.DSH_GO_RUNTIME_ROOT
    try{
      Object.defineProperty(process,'platform',{...platformDescriptor,value:'android'})
      delete process.env.DSH_GO_RUNTIME_ROOT
      for(const contract of ['legacy','peer']){
        admission={peer:owner}
        const admitted=contract==='legacy'?undefined:owner
        const mobile=await call('manage?inside=1',admitted,'GET',undefined,'127.0.0.1')
        assert.equal(mobile.status,200);assert.match(mobile.body,/data-android-local-management="1"/);assert.doesNotMatch(mobile.body,/data-go-local-management="1"/)
        const receipt=JSON.parse((await call('runtime-management-access',admitted,'GET',undefined,'::1')).body)
        assert.equal(receipt.engineMode,'android-local-engine');assert.equal(receipt.ownerVerified,true)
        assert.doesNotMatch((await call('manage',admitted,'GET',undefined,'192.0.2.5')).body,/data-android-local-management="1"/)
        assert.equal((await call('config',admitted,'POST',undefined,'127.0.0.1')).status,200)
        assert.equal((await call('manage',admitted,'GET',{host:'localhost',origin:'https://evil.example'},'127.0.0.1')).status,403)
        admission={rejection:401}
        assert.equal((await call('manage',undefined,'GET',undefined,'127.0.0.1')).status,401)
        assert.equal((await call('manage',{principal:{kind:'device'}},'GET',undefined,'127.0.0.1')).status,403)
      }
    }finally{Object.defineProperty(process,'platform',platformDescriptor);if(originalRoot===undefined)delete process.env.DSH_GO_RUNTIME_ROOT;else process.env.DSH_GO_RUNTIME_ROOT=originalRoot}
    const archDescriptor=Object.getOwnPropertyDescriptor(process,'arch')
    const oldProof=process.env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256
    try{
      Object.defineProperty(process,'platform',{...platformDescriptor,value:'linux'})
      Object.defineProperty(process,'arch',{...archDescriptor,value:'arm64'})
      delete process.env.DSH_GO_RUNTIME_ROOT
      delete process.env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256
      admission={peer:owner}
      assert.doesNotMatch((await call('manage',owner,'GET',{host:'localhost','x-dsha-managed-package-proofs-sha256':'a'.repeat(64)},'127.0.0.1')).body,/data-dsha-local-management/)
      process.env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256='a'.repeat(64)
      for(const contract of ['legacy','peer']){
        admission={peer:owner}
        const admitted=contract==='legacy'?undefined:owner
        const page=await call('manage?inside=1',admitted,'GET',undefined,'127.0.0.1')
        assert.equal(page.status,200);assert.match(page.body,/data-dsha-local-management="1"/);assert.doesNotMatch(page.body,/data-go-local-management="1"/)
        const receipt=JSON.parse((await call('runtime-management-access',admitted,'GET',undefined,'::1')).body)
        assert.equal(receipt.engineMode,'dsha-local-engine')
        assert.equal(JSON.parse((await call('status?view=settings',admitted,'GET',undefined,'::1')).body).managementEngineMode,'dsha-local-engine')
        assert.doesNotMatch((await call('manage',admitted,'GET',undefined,'192.0.2.5')).body,/data-dsha-local-management/)
        assert.equal((await call('config',admitted,'POST',undefined,'127.0.0.1')).status,200)
        assert.equal((await call('manage',admitted,'GET',{host:'localhost',origin:'https://evil.example'},'127.0.0.1')).status,403)
        admission={rejection:401}
        assert.equal((await call('manage',undefined,'GET',undefined,'127.0.0.1')).status,401)
        assert.equal((await call('manage',{principal:{kind:'device'}},'GET',undefined,'127.0.0.1')).status,403)
      }
    }finally{
      Object.defineProperty(process,'platform',platformDescriptor);Object.defineProperty(process,'arch',archDescriptor)
      if(originalRoot===undefined)delete process.env.DSH_GO_RUNTIME_ROOT;else process.env.DSH_GO_RUNTIME_ROOT=originalRoot
      if(oldProof===undefined)delete process.env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256;else process.env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256=oldProof
    }
    admission={peer:owner}
    assert.equal((await call('manage')).status,200)
    assert.equal(forcedWeb,false)
  }finally{rmSync(home,{recursive:true,force:true})}
})

test('Go local engine restores the official Web settings entry without changing desktop or owner authority',async()=>{
  const home=mkdtempSync(join(tmpdir(),'fish-go-settings-'));const previousRoot=process.env.DSH_GO_RUNTIME_ROOT
  const fiber={},presentations=[],panels=new Map();let cleanup
  try{
    process.env.DSH_GO_RUNTIME_ROOT='/fixture/go-rootfs'
    const ctx={get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {rejection:401}}},webServer:{register(){return{dispose(){}}}},effect:f=>f(),settings:{describe(){return[]}},fiber,
      inject(names,callback){
        if(names[0]==='settings')callback({settings:{configure(policy,owner){presentations.push([policy,owner]);return ()=>presentations.pop()}},effect(fn){cleanup=fn()}})
        if(names[0]==='dshGo')callback({dshGo:{panel(id,def){panels.set(id,def)}}})
      }}
    apply(ctx,{})
    assert.deepEqual(presentations,process.platform==='linux'?[[{auto:false},fiber]]:[])
    assert.deepEqual([...panels.keys()],['dafeiyu-manage','dafeiyu-setup'])
    if(cleanup)cleanup()
    assert.deepEqual(presentations,[])
  }finally{if(previousRoot===undefined)delete process.env.DSH_GO_RUNTIME_ROOT;else process.env.DSH_GO_RUNTIME_ROOT=previousRoot;rmSync(home,{recursive:true,force:true})}
})

test('V2 migration maintenance requires authenticated owner and explicit cancellation intent',async()=>{
  const {mkdirSync,writeFileSync}=await import('node:fs')
  const {fileURLToPath}=await import('node:url')
  const {registerMigrationMaintenance}=await import('../lib/storage-migration-maintenance.mjs')
  const {queueDomainMigration,readMigrationJob}=await import('../lib/storage-migration-queue.mjs')
  const home=mkdtempSync(join(tmpdir(),'fish-v2-host-auth-')),root=join(home,'bili-duty');mkdirSync(root)
  const put=(file,data)=>{mkdirSync(join(file,'..'),{recursive:true});writeFileSync(file,data)}
  put(join(root,'embedding-runtime','Qwen3-Embedding-0.6B-Q8_0.gguf'),'test-model')
  let route;const disposers=[];const owner={principal:{kind:'owner'}}
  try{
    queueDomainMigration({root,domain:'large',target:join(home,'target'),workerScript:'fake.mjs',parentPid:91231,spawnImpl:()=>({pid:43218,unref(){}})})
    const ctx={connection:{requestRejection(){},admit(){return {rejection:401}}},webServer:{register(x){route=x;return()=>{}}},effect(f){disposers.push(f())}}
    assert.equal(registerMigrationMaintenance(ctx,{root,pluginDir:fileURLToPath(new URL('..',import.meta.url))}),true)
    assert.equal(route.auth,'required')
    const call=async(path,peer,method='GET',intent=false)=>{
      const req=Readable.from(method==='POST'?[Buffer.from(JSON.stringify({jobId:readMigrationJob(root).id,confirm:true}))]:[])
      Object.assign(req,{method,url:'/api/bili-duty/'+path,headers:{host:'127.0.0.1:3080',...(intent?{'x-dafeiyu-management-intent':'1'}:{})},socket:{remoteAddress:'127.0.0.1'}})
      let status;await route.handler(req,{writeHead(n){status=n},end(){}},peer);return status
    }
    assert.equal(await call('migration/status'),401)
    assert.equal(await call('migration/status',{principal:{kind:'device'}}),403)
    assert.equal(await call('migration/status',owner),200)
    assert.equal(await call('migration/cancel',owner,'POST'),403)
    assert.equal(await call('migration/cancel',undefined,'POST',true),401)
    assert.equal(await call('migration/cancel',owner,'POST',true),202)
  }finally{for(const dispose of disposers)if(typeof dispose==='function')dispose();rmSync(home,{recursive:true,force:true})}
})


test('public browser launcher is static and isolated from all owner routes',async()=>{
  const home=mkdtempSync(join(tmpdir(),'fish-browser-guide-'));const routes=[]
  try{
    const ctx={get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {rejection:401}}},webServer:{getOrigin(){return 'http://127.0.0.1:8603'},register(x){routes.push(x);return{dispose(){}}}},effect:f=>f(),settings:{describe(){return[]}}}
    apply(ctx,{})
    const guide=routes.find(r=>r.path==='/api/bili-duty/browser'), prefix=routes.find(r=>r.path==='/api/bili-duty')
    assert.equal(guide.kind,'exact');assert.equal(guide.auth,'anonymous');assert.equal(prefix.auth,'required')
    const call=async(route,method,url,headers,peer,body)=>{
      const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);Object.assign(req,{method,url,headers})
      let status,out,text;await route.handler(req,{writeHead(n,h){status=n;out=h},end(v){text=String(v??'')}},peer);return {status,out,text}
    }
    const host={host:'127.0.0.1:8603'}, owner={principal:{kind:'owner'}}
    const page=await call(guide,'GET',guide.path,host)
    assert.equal(page.status,200);assert.match(page.text,/href="\/"/);assert.doesNotMatch(page.text,/dafeiyu-management" content="1"/)
    assert.match(page.out['content-security-policy'],/script-src 'sha256-/)
    assert.match(page.text,/无需另一台设备/)
    assert.match(page.text,/<button id="retry" type="button">重新检查<\/button>/)
    const script=page.text.match(/<script>([\s\S]+)<\/script>/)[1]
    const {createHash}=await import('node:crypto');assert.ok(page.out['content-security-policy'].includes(createHash('sha256').update(script).digest('base64')))
    const style=page.text.match(/<style>([\s\S]+)<\/style>/)[1]
    assert.ok(page.out['content-security-policy'].includes("style-src 'sha256-"+createHash('sha256').update(style).digest('base64')+"'"))
    assert.equal((await call(guide,'POST',guide.path,host)).status,405)
    assert.equal((await call(guide,'GET',guide.path,{...host,'sec-fetch-site':'cross-site'})).status,403)
    assert.equal((await call(prefix,'GET','/api/bili-duty/config',host)).status,401)
    const open=await call(prefix,'POST','/api/bili-duty/open',{...host,'x-dafeiyu-management-intent':'1'},owner,{what:'manage',external:true,tab:'models'})
    assert.equal(open.status,200);assert.equal(JSON.parse(open.text).url,'http://127.0.0.1:8603/api/bili-duty/browser?tab=models')
    assert.equal((await call(prefix,'POST','/api/bili-duty/open',host,owner,{what:'manage',external:true})).status,403)
    const probe=routes.find(r=>r.path==='/api/bili-duty/browser/probe')
    assert.equal(probe.kind,'exact');assert.equal(probe.auth,'anonymous')
    const intent={...host,'x-dafeiyu-management-intent':'1'},browserIntent={...intent,origin:'http://127.0.0.1:8603'}
    const issued=await call(prefix,'POST','/api/bili-duty/open',intent,owner,{what:'manage',external:true,browserProbe:true})
    const {probeId}=JSON.parse(issued.text);assert.match(probeId,/^[a-f0-9-]{36}$/)
    const poll={what:'manage',external:true,probeId}
    assert.equal(JSON.parse((await call(prefix,'POST','/api/bili-duty/open',intent,owner,poll)).text).state,'pending')
    assert.equal((await call(prefix,'POST','/api/bili-duty/open',intent,undefined,poll)).status,401)
    assert.equal((await call(prefix,'POST','/api/bili-duty/open',intent,{principal:{kind:'device'}},poll)).status,403)
    assert.equal((await call(probe,'GET',probe.path,browserIntent)).status,405)
    assert.equal((await call(probe,'POST',probe.path,host,undefined,{id:probeId,state:'needs-login'})).status,403)
    assert.equal((await call(probe,'POST',probe.path,{...browserIntent,origin:'https://evil.example'},undefined,{id:probeId,state:'needs-login'})).status,403)
    assert.equal((await call(probe,'POST',probe.path,{...browserIntent,'sec-fetch-site':'cross-site'},undefined,{id:probeId,state:'needs-login'})).status,403)
    assert.equal((await call(probe,'POST',probe.path,browserIntent,undefined,{id:'unknown',state:'needs-login'})).status,404)
    assert.equal((await call(probe,'POST',probe.path,browserIntent,undefined,{id:probeId,state:'needs-login'})).status,204)
    assert.equal(JSON.parse((await call(prefix,'POST','/api/bili-duty/open',intent,owner,poll)).text).state,'needs-login')
    assert.equal(JSON.parse((await call(prefix,'POST','/api/bili-duty/open',intent,owner,poll)).text).state,'pending')
    assert.equal((await call(probe,'POST',probe.path,browserIntent,undefined,{id:probeId,state:'ready'})).status,204)
    assert.equal(JSON.parse((await call(prefix,'POST','/api/bili-duty/open',intent,owner,poll)).text).state,'ready')
    assert.equal(JSON.parse((await call(prefix,'POST','/api/bili-duty/open',intent,owner,poll)).text).state,'unavailable')

    for(const status of [200,401,403]){
      const nodes={status:{},login:{addEventListener(){}},retry:{addEventListener(){}}}, navigated=[]
      runInNewContext(script,{URL,AbortSignal,location:{href:'http://127.0.0.1:8603/api/bili-duty/browser?tab=models',replace:p=>navigated.push(p)},window:{focus(){},close(){}},document:{getElementById:id=>nodes[id]},fetch:async()=>({ok:status===200,status,headers:{get:n=>n==='x-dafeiyu-management'?'1':'text/html'}}),clearInterval,setInterval})
      await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(navigated,status===200?['/api/bili-duty/manage?tab=models']:[])
      if(status!==200)assert.equal(nodes.login.hidden,status!==401)
    }
  }finally{rmSync(home,{recursive:true,force:true})}
})

test('external target is derived only from the trusted host origin',async()=>{
  const {managementBrowserUrl}=await import('../lib/management-host-auth.mjs')
  assert.equal(managementBrowserUrl({getOrigin:()=> 'http://127.0.0.1:8603'},'firststart','fs-deps-card'),'http://127.0.0.1:8603/api/bili-duty/browser?tab=firststart#fs-deps-card')
  for(const bad of ['https://example.org','http://127.0.0.1:8603/?token=x','http://user:pw@localhost:8603','file:///a']) assert.throws(()=>managementBrowserUrl({getOrigin:()=>bad}))
})

test('pairing approval uses the actual host HTTP RPC envelope without injected Remote, only after exact code and authority',async()=>{
  const approveSource=source.slice(source.indexOf('      const pairingRpc ='),source.indexOf('      const browserRecovery='))
  const live={id:'request',code:'ABCD2345',authority:'http://127.0.0.1:8603',expiresInMs:5000}
  const trusted={ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:live.authority+'/api/bili-duty/browser'}
  const cases=[{rows:[live],valid:true},{rows:[live],code:'abcd2345',valid:true},{rows:[{...live,expiresInMs:0}]},{rows:[{...live,authority:'http://localhost:8603'}]},{rows:[live,live]},{rows:[{...live,code:'ABCDEFGH'}]},{rows:[live],code:'ABCD2340'},{rows:[live],response:{...trusted,url:trusted.url+'?token=bad'}},{rows:[live],response:{...trusted,url:'https://evil.example/api/bili-duty/browser'}},{rows:[live],http:401},{rows:[live],http:403},{rows:[live],http:404},{rows:[live],http:503},{rows:[live],badId:true},{rows:[live],html:true},{rows:[live],denied:true},{rows:[live],decisionFail:true},{rows:[live],protocol:'https:'}]
  for(const entry of cases){
    const decisions=[],errors=[],messages=[],calls=[];let n=0
    const fetch=async(path,opts)=>{
      const b=JSON.parse(opts.body);calls.push(b.method)
      assert.equal(path,'/api/'+b.method);assert.equal(b.type,'client-request');assert.equal(opts.credentials,'same-origin');assert.equal(opts.redirect,'error');assert.equal(opts.method,'POST');assert.equal(opts.headers['content-type'],'application/json')
      assert.ok(opts.signal instanceof AbortSignal);assert.ok(!opts.signal.aborted);assert.match(b.rpcId,/^rpc-/)
      if(entry.http)return {ok:false,status:entry.http}
      if(b.method==='remoteConnection/pairingRequests')assert.deepEqual(b.payload,{args:{}})
      else{assert.equal(b.method,'remoteConnection/decidePairing');assert.deepEqual(b.payload,{args:{id:'request',decision:'allow'}});decisions.push([b.payload.args.id,b.payload.args.decision])}
      const result=entry.denied?{ok:false,error:{code:'remote-connection/owner-required',message:'do not expose',details:{}}}:{ok:true,value:b.method.endsWith('/pairingRequests')?{requests:entry.rows,pollIntervalMs:2000}:entry.decisionFail?'unavailable':'approved'}
      return {ok:true,headers:{get:()=>entry.html?'text/html':'application/json'},json:async()=>({type:'server-response',rpcId:entry.badId?'wrong':b.rpcId,result})}
    }
    const approve=runInNewContext(approveSource+'\napproveBrowser',{URL,window:{location:{protocol:entry.protocol||'dsh-app:',host:'app'}},crypto:{randomUUID:()=>`rpc-${++n}`},fetch,jpost:async()=>entry.response||trusted,pairPending:{current:false},pairAbort:{current:null},pairCode:entry.code||'ABCD 2345',manageBrowser:null,setPairBusy(){},setManageNotice(){},setManageError:e=>errors.push(e),setPairCode(){},setPairResult:m=>messages.push(m),AbortController,setTimeout,clearTimeout})
    await approve();assert.deepEqual(decisions,entry.valid||entry.decisionFail?[['request','allow']]:[])
    if(entry.valid){assert.deepEqual(calls,['remoteConnection/pairingRequests','remoteConnection/decidePairing']);assert.match(messages.at(-1),/DSH 已批准/)}else{assert.ok(errors.at(-1));assert.doesNotMatch(errors.at(-1),/do not expose/);assert.ok(calls.length<=2)}
    if(entry.http===404)assert.match(errors.at(-1),/未提供浏览器配对接口/)
    if(entry.http===401)assert.match(errors.at(-1),/原生会话未认证/)
  }
  assert.doesNotMatch(source,/pairingRemote|ctx\.inject\(\['remote\.remoteConnection'\]/)
})

test('fresh and established Desktop users render the same full native settings, with browser auth first',()=>{
  const h=(tag,props,...children)=>({tag,props,children})
  const react={createElement:h,useState:v=>[v,()=>{}],useRef:v=>({current:v}),useEffect(){}}
  const all=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(c=>Array.isArray(c)?c.flatMap(all):all(c))]:[]
  for(const mode of [undefined,'pairing-or-direct','host-launch','desktop-settings'])for(const st of [null,{config:{},venvReady:false,onboarding:{welcomeCompleted:false}},{config:{},venvReady:true,onboarding:{welcomeCompleted:false}},{config:{},venvReady:true,onboarding:{welcomeCompleted:true}}]){
    if(st)st.managementBrowserAuthMode=mode
    // Execute real Panel using synthetic status, not a mock of the first-start branch.
    const src=source.replace('const [st, setSt, fails, maintenance, setMaintenance, statusAuthFailure] = useStatus(5000)','const [st, setSt, fails, maintenance, setMaintenance, statusAuthFailure] = [testStatus,()=>{},0,null,()=>{},""]').replace("    return {\n      inject: ['slots'],","    return {Panel,\n      inject: ['slots'],")
    const host={location:{protocol:'dsh-app:',host:'app'}};let panel
    runInNewContext(src,{window:{...host,__ModuleLoader__:{load:spec=>{panel=spec.factory(()=>react).Panel}}},testStatus:st,URL,AbortController,setTimeout,clearTimeout})
    assert.equal(typeof panel,'function');const tree=panel(),nodes=all(tree),text=JSON.stringify(tree)
    if(!st){assert.equal(tree.props.role,'status');assert.match(text,/正在读取设置/);assert.doesNotMatch(text,/浏览器授权与故障恢复|在独立浏览器中打开管理中心/);continue}
    const auth=nodes.findIndex(n=>n.props?.['aria-label']==='管理中心浏览器授权')
    const authTree=nodes[auth];const guide=authTree?.children.find(n=>n?.props&&Object.hasOwn(n.props,'data-bd-next-browser-guide'));
    assert.doesNotMatch(text,/DSH NEXT 用户/)
    if(mode==='desktop-settings'){
      assert.ok(guide);assert.notEqual(guide.props.hidden,true);assert.equal(guide.tag,'details');assert.notEqual(guide.props.open,true);assert.match(JSON.stringify(guide),/设置 → 桌面设置 → 浏览器访问/);assert.match(JSON.stringify(guide),/开启本机浏览器访问/);assert.match(JSON.stringify(guide),/无需八位配对码/)
    }else assert.equal(guide,undefined)
    if(mode==='desktop-settings'||mode==='host-launch'){
      assert.doesNotMatch(text,/八位浏览器配对码/);assert.match(text,/已通过宿主登录，打开管理中心/)
    }else{assert.match(text,/八位浏览器配对码/);assert.match(text,/重新打开管理中心/);assert.match(text,/不用另一台设备/)}
    assert.ok(auth>=0);assert.doesNotMatch(text,/在自己的浏览器中打开管理中心|通常无需手动登录/);assert.doesNotMatch(text,/当前 DSH 主人身份/);assert.match(text,/浏览器也能访问完整的 DSH 功能/);assert.match(text,/浏览器授权与故障恢复/);assert.ok(nodes.some(n=>n.props?.['aria-expanded']===false));assert.match(text,/打开 DSH 官方登录页/);assert.doesNotMatch(text,/在 DSH 内打开管理中心/);assert.doesNotMatch(text,/欢迎来到大肥鱼 · 首次配置/)
    if(st){const master=nodes.findIndex(n=>n.props?.label==='🐳 大肥鱼总开关');assert.ok(master>auth);assert.match(text,/账号与运行环境/);if(!st.onboarding.welcomeCompleted)assert.match(text,/首次使用：点击打开管理中心/)}
  }
  assert.match(source,/onOpenManage\(setupTab,setupAnchor\)/)
  assert.match(source,/setupAnchor=needsSetup&&!st\.venvReady&&!st\.biliLoginReady\?'fs-deps-card'/)
})


const launchId='12345678-1234-4321-8123-123456789abc'
test('Desktop final manager URL is opened only after the external browser reports owner access',()=>{
  assert.match(handlerSource,/state==='ready'[\s\S]*openExternalManagementLink\(new URL\(target,external.origin\)\.href\)/)
  assert.match(handlerSource,/external.searchParams.set\('hold','1'\)/)
})

test('Desktop existing browser owner session reuses the cookie and navigates the original tab',async()=>{
  let origin='http://127.0.0.1:4498';const calls=[]
  const app=browser({protocol:'dsh-app:',fetchImpl:(path)=>{
    assert.notEqual(path,'/api/remoteConnection/loginUrl')
    return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}
  },postImpl:(_,b)=>{calls.push(b);return b.probeId?{ok:true,state:'ready-in-place'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage?tab='+b.tab,url:origin+'/api/bili-duty/browser?tab='+b.tab,probeId:launchId}}})
  await app.openManage('models');assert.deepEqual(app.navigated,[origin+'/api/bili-duty/browser?tab=models&probe='+launchId+'&hold=1']);assert.equal(app.results.at(-1),'已打开大肥鱼管理中心。')
  origin='http://127.0.0.1:7823';await app.openManage('models');assert.equal(app.navigated.at(-1),origin+'/api/bili-duty/browser?tab=models&probe='+launchId+'&hold=1');assert.equal(app.navigated.length,2)
  assert.equal(calls.length,4);assert.equal(calls[0].browserProbe,true);assert.equal(calls[1].probeId,launchId);assert.equal(app.requests.length,2)
  await app.openManage('models','',true);assert.equal(calls.length,4);assert.equal(app.navigated.length,2);assert.match(app.errors.at(-1),/不支持安全的管理中心顶层导航/)
})

test('Desktop waits for a delayed browser result without minting a credential before it arrives',async()=>{
  let polls=0;const origin='http://127.0.0.1:4498'
  const app=browser({protocol:'dsh-app:',fetchImpl:path=>{assert.notEqual(path,'/api/remoteConnection/loginUrl');return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}},postImpl:(_,b)=>b.probeId?{ok:true,state:++polls===1?'pending':'ready-in-place'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',probeId:launchId}})
  await app.openManage();assert.equal(polls,2);assert.deepEqual(app.navigated,[origin+'/api/bili-duty/browser?probe='+launchId+'&hold=1']);assert.equal(app.requests.length,1)
})

test('Desktop opens official Host login only after 401, waits for cookie acceptance, then foregrounds management',async()=>{
  for(const state of ['needs-login','unavailable','ready','ready-in-place']){
    const origin='http://127.0.0.1:4498', secret='synthetic-first';const calls=[];let polls=0
    const app=browser({protocol:'dsh-app:',fetchImpl:(path,opts)=>{
      if(path!=='/api/remoteConnection/loginUrl')return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}
      assert.equal(app.navigated.length,1);const b=JSON.parse(opts.body);calls.push(b);assert.equal(opts.credentials,'same-origin');assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.equal(opts.referrerPolicy,'no-referrer');assert.deepEqual(b.payload,{args:{}})
      return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({type:'server-response',rpcId:b.rpcId,result:{ok:true,value:origin+'/?token='+secret}})}
    },postImpl:(_,b)=>b.probeId?{ok:true,state:state==='needs-login'?(++polls===1?'needs-login':'ready'):state}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage?tab='+b.tab,url:origin+'/api/bili-duty/browser?tab='+b.tab,probeId:launchId}})
    await app.openManage('models')
    const expected=[origin+'/api/bili-duty/browser?tab=models&probe='+launchId+'&hold=1',...(state==='needs-login'?[origin+'/?token='+secret]:[]),...(['unavailable','ready-in-place'].includes(state)?[]:[origin+'/api/bili-duty/manage?tab=models'])]
    assert.deepEqual(app.navigated,expected);assert.equal(calls.length,state==='needs-login'?1:0);assert.doesNotMatch(JSON.stringify([app.errors,app.results,app.posts]),/synthetic-/)
    if(state==='unavailable')assert.equal(app.expanded.at(-1),true)
    else assert.equal(app.results.at(-1),'已打开大肥鱼管理中心。')
  }
})

test('owner login failure, wrong origin/path or extra URL fields fall back without exposing returned data',async()=>{
  const origin='http://127.0.0.1:4498', clean=origin+'/api/bili-duty/browser'
  const bad=[{value:'https://example.com/?token=synthetic-secret'},{value:'http://127.0.0.1:9999/?token=synthetic-secret'},{value:origin+'/api/bili-duty/manage?token=synthetic-secret'},{value:origin+'/?token=synthetic-secret&next=/'},{value:origin+'/?token=synthetic-secret&token=other'},{value:origin+'/?token=synthetic-secret#x'},{value:'http://u:p@127.0.0.1:4498/?token=synthetic-secret'},{value:origin+'/?token='},{value:42},{badId:true},{http:401},{http:403},{http:404},{http:503},{denied:true},{network:true}]
  for(const c of bad){
    const app=browser({protocol:'dsh-app:',fetchImpl:(path,opts)=>{
      if(path!=='/api/remoteConnection/loginUrl')return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}
      if(c.network)throw Error('synthetic-secret')
      if(c.http)return {ok:false,status:c.http}
      const b=JSON.parse(opts.body);return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({type:'server-response',rpcId:c.badId?'bad':b.rpcId,result:c.denied?{ok:false,error:{code:'remote-connection/token-unavailable',message:'synthetic-secret'}}:{ok:true,value:c.value}})}
    },postImpl:(_,b)=>b.probeId?{ok:true,state:'needs-login'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:clean,probeId:launchId}})
    await app.openManage();assert.deepEqual(app.navigated,[clean+'?probe='+launchId+'&hold=1']);assert.equal(app.expanded.at(-1),true);assert.equal(app.results.at(-1),c.http===404?'浏览器返回 HTTP 401，但当前 DSH 未提供官方配对接口。请检查宿主的浏览器访问设置；无需重新扫码 B站。':'浏览器访问尚未确认；如宿主提供配对，请按下方指引操作。');assert.doesNotMatch(JSON.stringify([app.errors,app.results,app.posts]),/synthetic-secret/)
  }
})

test('browser probe carries a one-time 401 notice followed by final ready state',async()=>{
  const {createManagementBrowserProbes}=await import('../lib/management-host-auth.mjs');let now=0;const probes=createManagementBrowserProbes({now:()=>now}),origin='http://127.0.0.1:4498'
  const id=probes.begin(origin);assert.equal(probes.take(id,origin),'pending');assert.equal(probes.take(id,'http://localhost:4498'),'unavailable');assert.equal(probes.report(id,origin,'token=secret'),false);assert.equal(probes.report(id,'http://localhost:4498','needs-login'),false)
  assert.equal(probes.report(id,origin,'needs-login'),true);assert.equal(probes.take(id,origin),'needs-login');assert.equal(probes.take(id,origin),'pending')
  assert.equal(probes.report(id,origin,'ready'),true);assert.equal(probes.report(id,origin,'needs-login'),false);assert.equal(probes.take(id,origin),'ready');assert.equal(probes.take(id,origin),'unavailable')
  const direct=probes.begin(origin);assert.equal(probes.report(direct,origin,'ready-in-place'),true);assert.equal(probes.take(direct,origin),'ready-in-place');assert.equal(probes.take(direct,origin),'unavailable');
  const race=probes.begin(origin);assert.equal(probes.report(race,origin,'needs-login'),true);assert.equal(probes.report(race,origin,'ready-in-place'),true);assert.equal(probes.report(race,origin,'ready'),false);assert.equal(probes.take(race,origin),'ready-in-place');
  const old=probes.begin(origin);now=90001;assert.equal(probes.report(old,origin,'needs-login'),false);assert.equal(probes.take(old,origin),'unavailable')
  for(let i=0;i<32;i++)assert.ok(probes.begin(origin));assert.equal(probes.begin(origin),null);now=180002;assert.ok(probes.begin(origin))
})

test('new launcher reports only actual initial browser status; never opens an extra login by itself',async()=>{
  const {managementBrowserLanding}=await import('../lib/management-host-auth.mjs');let html
  managementBrowserLanding({method:'GET'},{writeHead(){},end(x){html=x}});const script=html.match(/<script>([\s\S]+)<\/script>/)[1]
  for(const initial of [200,401,403,503,302,'network','wrong-html']){
    let tick=null,response=initial;const reports=[],navigated=[],nodes={status:{},login:{addEventListener(){}},retry:{addEventListener(){}}}
    runInNewContext(script,{URL,AbortSignal,Date,location:{href:'http://127.0.0.1:4498/api/bili-duty/browser?tab=firststart&probe='+launchId+'&hold=1#fs-deps-card',replace:p=>navigated.push(p)},window:{close(){nodes.closed=true},focus(){nodes.focused=true}},document:{getElementById:id=>nodes[id]},fetch:async(path,opts)=>{
      if(path.endsWith('/probe')){assert.equal(opts.headers['x-dafeiyu-management-intent'],'1');assert.equal(opts.referrerPolicy,'origin');reports.push(JSON.parse(opts.body));return {status:204}}
      assert.equal(path,'/api/bili-duty/manage?tab=firststart');assert.equal(opts.credentials,'same-origin');if(response==='network')throw Error('network');return {ok:response===200||response==='wrong-html',status:response==='wrong-html'?200:response,headers:{get:n=>n==='x-dafeiyu-management'?(response==='wrong-html'?'':'1'):'text/html'}}
    },setInterval(fn){tick=fn;return 1},clearInterval(){tick=null}})
    await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(reports,[{id:launchId,state:initial===200?'ready-in-place':initial===401?'needs-login':'unavailable'}]);assert.deepEqual(navigated,initial===200?['/api/bili-duty/manage?tab=firststart#fs-deps-card']:[]);if(initial===200)assert.equal(nodes.closed,undefined)
    if(initial===401){assert.equal(typeof tick,'function');assert.match(nodes.status.textContent,/正在尝试 DSH 官方自动授权/);response=200;tick();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(reports,[{id:launchId,state:'needs-login'},{id:launchId,state:'ready-in-place'}]);assert.equal(nodes.closed,undefined);assert.deepEqual(navigated,['/api/bili-duty/manage?tab=firststart#fs-deps-card'])}
    assert.equal(tick,null)
  }
})

test('automatic launcher waits for real owner HTML, never treats a login response as success, stops on denial or timeout',async()=>{
  const {managementBrowserLanding}=await import('../lib/management-host-auth.mjs');let html
  managementBrowserLanding({method:'GET'},{writeHead(){},end(x){html=x}})
  const script=html.match(/<script>([\s\S]+)<\/script>/)[1]
  for(const outcome of ['success','denial','timeout','wrong-html']){
    let tick=null,now=0,response=401;const navigated=[],nodes={status:{},login:{addEventListener(){}},retry:{addEventListener(){}}}
    runInNewContext(script,{URL,AbortSignal,Date:{now:()=>now},location:{href:'http://127.0.0.1:4498/api/bili-duty/browser?tab=firststart&auto=1#fs-deps-card',replace:p=>navigated.push(p)},window:{close(){},focus(){}},document:{getElementById:id=>nodes[id]},fetch:async(path,opts)=>{assert.equal(path,'/api/bili-duty/manage?tab=firststart');assert.equal(opts.credentials,'same-origin');return {ok:response===200,status:response,headers:{get:n=>n==='x-dafeiyu-management'?(outcome==='wrong-html'?'':'1'):'text/html'}}},setInterval(fn){tick=fn;return 1},clearInterval(){tick=null}})
    await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(navigated,[]);assert.equal(typeof tick,'function');assert.equal(nodes.status.textContent,'正在打开管理中心，请稍候。')
    if(outcome==='timeout')now=45001;else response=outcome==='denial'?403:200
    tick();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(navigated,outcome==='success'?['/api/bili-duty/manage?tab=firststart#fs-deps-card']:[]);assert.equal(tick,null)
  }
})

test('dev122 native settings poll is lightweight, single-flight and aborts on unmount', async()=>{
  const hook=source.slice(source.indexOf('    function useStatus('),source.indexOf('    /* ────────────── 设置页正文'))
  let tick,cleanup; const requests=[],updates=[]
  const React={useState:init=>[init,v=>updates.push(v)],useEffect:fn=>{cleanup=fn()}}
  const use=runInNewContext(hook+'\nuseStatus',{React,jget:(path,signal)=>new Promise(resolve=>requests.push({path,signal,resolve})),AbortController,setTimeout:()=>1,clearTimeout(){},setInterval:fn=>{tick=fn;return 2},clearInterval(){}})
  use(5000); const overlap=tick(); assert.equal(requests.length,1); await overlap
  assert.equal(requests[0].path,'/status?view=settings');requests[0].resolve({ok:true,config:{}})
  await new Promise(r=>setImmediate(r));const next=tick();assert.equal(requests.length,2)
  cleanup();assert.equal(requests[1].signal.aborted,true);const count=updates.length
  requests[1].resolve({ok:true});await next;assert.equal(updates.length,count)
})

test('dev122 native initial loading hides recovery and navigation until genuine failures',()=>{
  const start=source.indexOf('      if (!cfg) {'),end=source.indexOf('      // Native settings remain reachable',start)
  const render=(fails,statusAuthFailure='')=>runInNewContext('(function(){'+source.slice(start,end)+'})()',{cfg:null,fails,statusAuthFailure,h:(type,props,...children)=>({type,props,children}),browserRecovery:()=>({recovery:true}),DeveloperAnnouncements:()=>null,announcementPageRef:{current:null}})
  assert.equal(render(0).props.role,'status');assert.match(JSON.stringify(render(0)),/data-bd-migration-spin/);assert.doesNotMatch(JSON.stringify(render(0)),/recovery|button/)
  assert.match(JSON.stringify(render(3)),/recovery/)
  const rejected=JSON.stringify(render(1,'HTTP 401 · host-auth-required · legacy-admit · Cookie 请求头缺失'))
  assert.match(rejected,/HTTP 401.*Cookie 请求头缺失/);assert.doesNotMatch(rejected,/插件启动失败|正在读取设置/)
})


test('new authority with singleTab support still probes browser before requesting any login credential',async()=>{
  const origin='http://127.0.0.1:4498', secret='synthetic-single';let calls=0;
  const app=browser({protocol:'dsh-app:',fetchImpl:(path,opts)=>{
    if(path!=='/api/remoteConnection/loginUrl')return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}
    calls++;const b=JSON.parse(opts.body);return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({type:'server-response',rpcId:b.rpcId,result:{ok:true,value:origin+'/?token='+secret}})}
  },postImpl:(_,b)=>b.probeId?{ok:true,state:'ready-in-place'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage?tab=models',url:origin+'/api/bili-duty/browser?tab=models',probeId:launchId,singleTab:true}})
  await app.openManage('models');assert.equal(app.navigated.length,1);const url=new URL(app.navigated[0]);assert.equal(url.pathname,'/api/bili-duty/browser');assert.equal(url.searchParams.get('probe'),launchId);assert.equal(url.searchParams.has('token'),false);
  await app.openManage('models');assert.equal(calls,0);assert.equal(app.navigated.length,2);assert.equal(new URL(app.navigated[1]).pathname,'/api/bili-duty/browser')
})
test('dev175 root injection routes only an exact presentation fragment, not normal sessions or token URLs',async()=>{
  const {managementIndexHandoff,managementIndexHandoffScript}=await import('../lib/management-host-auth.mjs');
  assert.match(managementIndexHandoff('<html><head><script src="app.js"></script></head></html>'),/<head><script>\(\(\) =>/);
  const origin='http://127.0.0.1:4498',hash='#dafeiyu-manage=1&probe='+launchId+'&tab=firststart&anchor=fs-deps-card';
  for(const [href,expect] of [[origin+'/'+hash,true],[origin+'/',false],[origin+'/?token=synthetic'+hash,false],[origin+'/other'+hash,false],['https://example.com/'+hash,false],[origin+'/'+hash+'&tab=models',false],[origin+'/'+hash+'&token=bad',false]]){
    const seen=[];runInNewContext(managementIndexHandoffScript,{URL,URLSearchParams,location:{href,replace:x=>seen.push(x)}});assert.equal(seen.length,expect?1:0);if(expect)assert.equal(seen[0],origin+'/api/bili-duty/browser?tab=firststart&probe='+launchId+'&hold=single#fs-deps-card')
  }
})

 test('dev176 known authority expired cookie uses official handoff instead of a third manager tab',async()=>{
 const origin='http://127.0.0.1:4498';let calls=0,probe=0;const app=browser({protocol:'dsh-app:',fetchImpl:(path,opts)=>{if(path!=='/api/remoteConnection/loginUrl')return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}};calls++;const b=JSON.parse(opts.body);return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({type:'server-response',rpcId:b.rpcId,result:{ok:true,value:origin+'/?token=synthetic'}})}},postImpl:(_,b)=>b.probeId?{ok:true,state:['ready-in-place','needs-login','ready'][probe++]}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',probeId:launchId,singleTab:true}});await app.openManage();await app.openManage();assert.equal(calls,1);assert.equal(app.navigated.length,3);assert.equal(new URL(app.navigated.at(-1)).pathname,'/');assert.equal(new URLSearchParams(new URL(app.navigated.at(-1)).hash.slice(1)).get('probe'),launchId)
 })


test('Go manifest uses optional native surfaces, with working navigation and refresh',()=>{
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
  assert.equal(pkg.dshGo.v,1)
  const panels=new Map()
  let snapshot={version:pkg.version,config:{masterEnabled:true,lifeAgentMode:'off',visionEnabled:false},capabilities:{ok:true,active:{platform:true}},setup:{biliVerified:false,headlessVerified:true,requiredReady:false,guideRequired:true}}
  registerGoNativeManagement({inject(names,callback){assert.deepEqual(names,['dshGo']);callback({dshGo:{panel(id,def){panels.set(id,def)}}})}},()=>snapshot)
  assert.deepEqual(pkg.dshGo.contributes.panels.map(p=>p.id),[...panels.keys()])
  assert.deepEqual(pkg.dshGo.contributes.panels[0].placement,['features','plugin'])
  const home=panels.get('dafeiyu-manage'),setup=panels.get('dafeiyu-setup')
  assert.deepEqual(home.actions.setup(),{open:'panel:dafeiyu-setup'})
  assert.deepEqual(setup.actions.home(),{open:'panel:dafeiyu-manage'})
  assert.deepEqual(home.actions.refresh(),{refresh:'dafeiyu-manage'})
  assert.deepEqual(setup.actions.refresh(),{refresh:'dafeiyu-setup'})
  assert.equal(home.view().children.find(x=>x.type==='keyValue').items.find(x=>x[0].startsWith('总开关'))[1],'已开启')
  assert.equal(home.view().children.find(x=>x.type==='keyValue').items.find(x=>x[0]==='B站登录')[1],'待验证')
  snapshot={...snapshot,config:{...snapshot.config,masterEnabled:false},setup:{...snapshot.setup,biliVerified:true},capabilities:{ok:true,restartRequired:true,active:{platform:true}}}
  assert.equal(home.view().children.find(x=>x.type==='keyValue').items.find(x=>x[0].startsWith('总开关'))[1],'已关闭')
  assert.equal(home.view().children.find(x=>x.type==='keyValue').items.find(x=>x[0]==='平台能力')[1],'待重启')
  assert.equal(home.view().children.find(x=>x.type==='keyValue').items.find(x=>x[0]==='B站登录')[1],'已验证')
  assert.doesNotThrow(()=>registerGoNativeManagement({},()=>assert.fail('no Go bridge')))
  assert.doesNotThrow(()=>registerGoNativeManagement({inject(_names,callback){callback({dshGo:{}})}},()=>assert.fail('old Go bridge')))
})

test('Go native overview projects the existing dependency upgrade recommendation without adding a write action',()=>{
  let update={recommended:true,installing:false};const read=()=>({mainDependencyUpdate:update})
  assert.match(JSON.stringify(goManagementView(read)),/升级后建议更新主依赖/)
  update={recommended:true,installing:true};assert.match(JSON.stringify(goManagementView(read)),/正在更新主依赖/)
  update={recommended:false};assert.doesNotMatch(JSON.stringify(goManagementView(read)),/升级后建议更新主依赖|正在更新主依赖/)
})

test('Go native views distinguish unknown, disabled and verified; never expose private fields',()=>{
  const broken=()=>{throw Error('secret')}
  assert.match(JSON.stringify(goManagementView(broken)),/未知/)
  assert.match(JSON.stringify(goSetupView(broken)),/未知/)
  const read=()=>({config:{masterEnabled:false,lifeAgentMode:'__proto__',cookie:'private-cookie'},setup:{biliVerified:false,headlessVerified:false,credential:'private-credential'},capabilities:{ok:true,active:{platform:false}},account:'private-account'})
  const home=JSON.stringify(goManagementView(read)),setup=JSON.stringify(goSetupView(read))
  assert.doesNotMatch(home+setup,/private-|secret|__proto__/)
  assert.match(home,/未启用平台/)
  assert.match(setup,/不适用/)
  assert.doesNotMatch(home+setup,/https?:\/\//)
})


test('Go project entries use existing public HTTPS destinations, not event supplied URLs',()=>{
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
  const repo=pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
  const desktop=readFileSync(new URL('../client.js',import.meta.url),'utf8')
  const panels=new Map()
  registerGoNativeManagement({inject(_names,callback){callback({dshGo:{panel(id,def){panels.set(id,def)}}})}},()=>({version:pkg.version}))
  const home=panels.get('dafeiyu-manage')
  const rows=home.view().children.filter(x=>x.type==='list').flatMap(x=>x.items)
  for(const [action,url] of [['repository',repo],['notices',repo+'/blob/main/THIRD_PARTY_NOTICES.md'],['issues',pkg.bugs.url]]){
    assert.ok(rows.some(x=>x.action===action), action)
    assert.deepEqual(home.actions[action]({}, {value:{url:'https://evil.example/',token:'private'}}),{link:url})
    assert.equal(new URL(url).protocol,'https:')
  }
  assert.ok(desktop.includes(repo+'/blob/main/THIRD_PARTY_NOTICES.md'))
  // Native v1 cannot request a local web navigation. Do not emit a fake action.
  assert.ok(rows.every(x=>typeof x.action==='string'&&typeof home.actions[x.action]==='function'), 'no inactive navigation-like rows')
})

test('Go management guide uses a bundled image and real three-step path',()=>{const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));const view=goSetupView(()=>({}));const image=view.children.find(x=>x.type==='image');assert.equal(image.src,'asset:manage-guide.jpg');assert.equal(pkg.dshGo.assets,'./assets/go-guide');assert.ok(pkg.files.includes('assets/go-guide/manage-guide.jpg'));const bytes=readFileSync(new URL('../assets/go-guide/manage-guide.jpg',import.meta.url));assert.ok(bytes.length<1024*1024);assert.equal(bytes[0],255);assert.equal(bytes[1],216);assert.match(JSON.stringify(view),/新对话.*双向切换图标.*DSH 网页版/);assert.match(JSON.stringify(view),/打开管理中心/);})


test('Go plugin detail offers honest and compact navigation, with readiness on home and guide on demand',()=>{
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
  const panels=new Map()
  let snapshot={version:pkg.version,config:{masterEnabled:true,lifeAgentMode:'off'},capabilities:{ok:true,active:{platform:true}},setup:{biliVerified:false,headlessVerified:true}}
  registerGoNativeManagement({inject(_names,cb){cb({dshGo:{panel(id,def){panels.set(id,def)}}})}},()=>snapshot)
  const home=panels.get('dafeiyu-manage'),guide=panels.get('dafeiyu-setup')
  const view=home.view(),guideView=guide.view()
  assert.doesNotMatch(JSON.stringify(view),/快速配置|编辑常用设置|完整管理中心/)
  assert.equal(guideView.title,'管理中心使用指南')
  assert.match(pkg.dshGo.contributes.panels.find(x=>x.id==='dafeiyu-setup').title.zh,/使用指南/)
  assert.equal(view.children.some(x=>x.type==='image'),false,'long guide only on request')
  assert.equal(guideView.children.filter(x=>x.type==='image').length,1)
  assert.match(JSON.stringify(view.children.slice(0,3)),/新对话.*双向切换图标.*DSH 网页版/)
  assert.match(JSON.stringify(view.children.slice(0,3)),/打开管理中心/)
  const fields=()=>Object.fromEntries(home.view().children.find(x=>x.type==='keyValue').items)
  assert.equal(fields()['B站登录'],'待验证')
  assert.equal(fields()['文字模型'],'已验证')
  snapshot={...snapshot,setup:{biliVerified:true,headlessVerified:false}}
  assert.equal(fields()['B站登录'],'已验证')
  assert.equal(fields()['文字模型'],'待验证')
  for(const panel of [home,guide]){
    for(const block of panel.view().children.filter(x=>['list','actions'].includes(x.type))){
      for(const row of block.items)assert.equal(typeof panel.actions[row.action],'function',row.title||row.label)
    }
  }
  const actions=view.children.filter(x=>x.type==='actions').flatMap(x=>x.items)
  assert.equal(actions.filter(x=>x.action==='setup').length,1)
  assert.deepEqual(home.actions.setup(),{open:'panel:dafeiyu-setup'})
  assert.deepEqual(guide.actions.home(),{open:'panel:dafeiyu-manage'})
})

 test('first 401 on singleTab host uses official handoff only after the clean browser probe',async()=>{
 const origin='http://127.0.0.1:4498';let calls=0,polls=0;const app=browser({protocol:'dsh-app:',fetchImpl:(path,opts)=>{
  if(path!=='/api/remoteConnection/loginUrl')return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}};calls++;assert.equal(app.navigated.length,1);const b=JSON.parse(opts.body);return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({type:'server-response',rpcId:b.rpcId,result:{ok:true,value:origin+'/?token=synthetic'}})}
 },postImpl:(_,b)=>b.probeId?{ok:true,state:++polls===1?'needs-login':'ready'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',probeId:launchId,singleTab:true}})
 await app.openManage();assert.equal(calls,1);assert.equal(app.navigated.length,2);assert.equal(new URL(app.navigated[0]).pathname,'/api/bili-duty/browser');assert.equal(new URL(app.navigated[1]).pathname,'/');assert.equal(new URLSearchParams(new URL(app.navigated[1]).hash.slice(1)).get('probe'),launchId)
})
 test('official single-tab guide settles the existing 401 probe and navigates after real owner HTML',async()=>{
 const {managementBrowserLanding,createManagementBrowserProbes}=await import('../lib/management-host-auth.mjs');let html;managementBrowserLanding({method:'GET'},{writeHead(){},end(x){html=x}});const script=html.match(/<script>([\s\S]+)<\/script>/)[1],origin='http://127.0.0.1:4498',probes=createManagementBrowserProbes(),id=probes.begin(origin),reports=[],nav=[],nodes={status:{},login:{addEventListener(){}},retry:{addEventListener(){}}};
 assert.equal(probes.report(id,origin,'needs-login'),true);assert.equal(probes.take(id,origin),'needs-login');
 runInNewContext(script,{URL,AbortSignal,Date,location:{href:origin+'/api/bili-duty/browser?probe='+id+'&hold=single',replace:x=>nav.push(x)},window:{close(){assert.fail('official tab must not close')},focus(){}},document:{getElementById:x=>nodes[x]},fetch:async(path,opts)=>{if(path.endsWith('/probe')){const row=JSON.parse(opts.body);reports.push(row.state);return {status:probes.report(row.id,origin,row.state)?204:404}}return {ok:true,status:200,headers:{get:n=>n==='x-dafeiyu-management'?'1':'text/html'}}},setInterval(){assert.fail('already authenticated')},clearInterval(){}});
 await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(reports,['ready']);assert.deepEqual(nav,['/api/bili-duty/manage']);assert.equal(probes.take(id,origin),'ready')
})


test('NEXT outer browser gate blocks guide: native settings guidance, no obsolete RPC or main-frame navigation; logged-in retry opens clean manager',async()=>{
 const origin='http://127.0.0.1:4498'
 const app=browser({protocol:'dsh-app:',fetchImpl:path=>{if(path==='/api/remoteConnection/loginUrl')return {ok:false,status:404};assert.equal(path,'/api/bili-duty/manage?tab=models');return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}},postImpl:(_,b)=>({ok:true,openIn:'external-browser',path:'/api/bili-duty/manage?tab=models',url:origin+'/api/bili-duty/browser?tab=models',authMode:'desktop-settings',browserAccess:'blocked',probeId:launchId})})
 await app.openManage('models');assert.equal(app.navigated.length,0);assert.match(app.results.at(-1),/桌面设置 → 浏览器访问/);assert.equal(app.posts.length,1)
 await app.openManage('models','',false,true);assert.deepEqual(app.navigated,[origin+'/api/bili-duty/manage?tab=models']);assert.equal(app.posts.at(-1)[1].browserProbe,false)
})
test('official rc.5 outer gate or inner 401: uses Host launch, never remoteConnection, retry remains possible',async()=>{
 for(const blocked of [true,false]){
  const origin='http://127.0.0.1:4498';let polls=0
  const app=browser({protocol:'dsh-app:',fetchImpl:path=>{assert.equal(path,'/api/bili-duty/manage');return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}},postImpl:(_,b)=>b.hostLogin?{ok:true,submitted:true}:b.probeId?{ok:true,state:++polls===1?'needs-login':'ready'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',authMode:'host-launch',browserAccess:blocked?'blocked':'reachable',probeId:launchId}})
  await app.openManage();assert.equal(app.posts.filter(p=>p[1].hostLogin).length,1);assert.equal(app.requests.length,1)
  assert.deepEqual(app.navigated,blocked?[]:[origin+'/api/bili-duty/browser?probe='+launchId+'&hold=1',origin+'/api/bili-duty/manage'])
  if(blocked)assert.match(app.results.at(-1),/已请求宿主打开官方登录链接/)
  await app.openManage('','',false,true);assert.equal(app.navigated.at(-1),origin+'/api/bili-duty/manage');assert.equal(app.posts.filter(p=>p[1].hostLogin).length,1)
 }
})
test('host capability and official launch only accept trusted root token; NEXT wins over shared connection API',async()=>{
 const {managementBrowserAuthMode,managementPublicGuideAccess,launchManagementHostLogin}=await import('../lib/management-host-auth.mjs')
 const {EventEmitter}=await import('node:events');const origin='http://127.0.0.1:4498';const secret='synthetic-launch-secret';let raw=origin+'/?token='+secret;const calls=[]
 const ctx={webServer:{getOrigin:()=>origin},connection:{requestRejection(){},authenticatedUrl(base){assert.equal(base,origin+'/');return raw}}}
 const spawn=(name,args,options)=>{calls.push({name,args,options});const child=new EventEmitter();child.stdin=new EventEmitter();child.stdout=new EventEmitter();child.stdin.end=value=>{calls.at(-1).stdin=value};child.unref=()=>{};queueMicrotask(()=>{child.emit('spawn');windowsDispatch(child)});return child}
 assert.equal(managementBrowserAuthMode(ctx),'host-launch');assert.equal(managementBrowserAuthMode({...ctx,get:k=>k==='desktopPermissions'?{}:null}),'desktop-settings');assert.equal(managementBrowserAuthMode({}),'pairing-or-direct')
 for(const status of [200,401,403,500])assert.equal(await managementPublicGuideAccess(origin+'/api/bili-duty/browser',async(url,options)=>{assert.equal(options.credentials,'omit');assert.equal(options.redirect,'manual');return {status,ok:status===200}}),status===200?'reachable':status===401?'needs-login':status===403?'blocked':'unknown')
 assert.equal(await launchManagementHostLogin(ctx,{spawn,platform:'win32'}),true);assert.equal(calls[0].name,'powershell.exe');assert.equal(calls[0].stdin,raw);assert.doesNotMatch(JSON.stringify(calls[0].args),/synthetic-launch-secret/);assert.equal(calls[0].options.shell,false)
 assert.equal(await launchManagementHostLogin(ctx,{spawn,platform:'darwin',singleTab:true,probeId:launchId,tab:'firststart',anchor:'fs-deps-card'}),true);assert.match(calls[1].args[0],/#dafeiyu-manage=1&probe=.*&tab=firststart&anchor=fs-deps-card/)
 for(const bad of ['https://evil.example/?token='+secret,origin+'/api/bili-duty/manage?token='+secret,origin+'/?token='+secret+'&next=/',origin+'/?token=',origin+'/?token='+secret+'#bad']){raw=bad;assert.equal(await launchManagementHostLogin(ctx,{spawn,platform:'linux'}),false)}
 const next={...ctx,get:()=>({})};raw=origin+'/?token='+secret
 for(const status of [403,500])assert.equal(await launchManagementHostLogin(next,{spawn,fetchImpl:async()=>({status,ok:false})}),false)
 assert.equal(calls.length,2)
 assert.equal(await launchManagementHostLogin(next,{spawn,platform:'win32',fetchImpl:async()=>({status:200,ok:true})}),true)
 assert.equal(calls[2].stdin,raw);assert.doesNotMatch(JSON.stringify(calls[2].args),/synthetic-launch-secret/)
 assert.equal(await launchManagementHostLogin(next,{spawn,fetchImpl:async()=>({status:403,ok:false})}),false);assert.equal(calls.length,3)
 assert.equal(await launchManagementHostLogin(next,{spawn,platform:'win32',fetchImpl:async()=>({status:401,ok:false})}),true)
 assert.equal(calls[3].stdin,raw)
})


test('actual plugin owner route distinguishes NEXT outer gate without issuing a token; login request keeps original permission checks',async()=>{
 const {createServer}=await import('node:http');const home=mkdtempSync(join(tmpdir(),'fish-auth-host-split-'));let calls=0,authCalls=0,gate=403;const server=createServer((req,res)=>{calls++;res.writeHead(gate);res.end('fixture host outer gate')});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const authority='127.0.0.1:'+server.address().port,origin='http://'+authority;const routes=[],disposers=[]
 try{
  const ctx={get:k=>k==='dshHomePath'?(...p)=>join(home,...p):k==='desktopPermissions'?{}:undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return{rejection:401}},authenticatedUrl(){authCalls++;return origin+'/?token=synthetic-secret'}},webServer:{getOrigin:()=>origin,register(x){routes.push(x);return{dispose(){}}}},effect:f=>{const d=f();if(typeof d==='function')disposers.push(d);return d},settings:{describe(){return[]}}}
  apply(ctx,{});const route=routes.find(r=>r.path==='/api/bili-duty'),owner={principal:{kind:'owner'}},body={what:'manage',external:true,browserProbe:true},intent={host:authority,'x-dafeiyu-management-intent':'1'}
  const call=async(peer,headers,request)=>{const req=Readable.from([Buffer.from(JSON.stringify(request))]);Object.assign(req,{method:'POST',url:'/api/bili-duty/open',headers});let status,text;await route.handler(req,{writeHead(n){status=n},end(v){text=String(v)}},peer);return{status,result:JSON.parse(text)}}
  for(const [peer,headers,expected] of [[undefined,intent,401],[{principal:{kind:'device'}},intent,403],[owner,{host:authority},403],[owner,{...intent,origin:'https://evil.example'},403]]){assert.equal((await call(peer,headers,body)).status,expected);assert.equal((await call(peer,headers,{...body,hostLogin:true})).status,expected)}
  assert.equal(calls,0);assert.equal(authCalls,0)
  const blocked=await call(owner,intent,body);assert.equal(blocked.status,200);assert.equal(blocked.result.authMode,'desktop-settings');assert.equal(blocked.result.browserAccess,'blocked');assert.equal(calls,1)
  const refused=await call(owner,intent,{...body,hostLogin:true});assert.deepEqual(refused.result,{ok:false,authMode:'desktop-settings',submitted:false,reason:'browser-access-blocked'});assert.equal(authCalls,0)
  const retry=await call(owner,intent,{...body,browserProbe:false});assert.equal(retry.result.browserAccess,'unknown');assert.equal(calls,2);assert.doesNotMatch(JSON.stringify([blocked,refused,retry]),/synthetic-secret/)
  gate=200;ctx.connection.authenticatedUrl=()=>{authCalls++;return 'https://evil.example/?token=synthetic-secret'}
  const enabled=await call(owner,intent,{...body,hostLogin:true});assert.deepEqual(enabled.result,{ok:false,authMode:'desktop-settings',submitted:false,reason:'official-login-invalid-url'});assert.equal(authCalls,1);assert.equal(calls,3);assert.doesNotMatch(JSON.stringify(enabled),/synthetic-secret/)
  gate=401
  const requiresLogin=await call(owner,intent,body);assert.equal(requiresLogin.result.browserAccess,'needs-login');assert.equal(authCalls,1)
  // A 401 permits the official exchange attempt, but a malformed URL is
  // still rejected before any OS browser launch or credential disclosure.
  const outer401=await call(owner,intent,{...body,hostLogin:true});assert.deepEqual(outer401.result,{ok:false,authMode:'desktop-settings',submitted:false,reason:'official-login-invalid-url'});assert.equal(authCalls,2);assert.doesNotMatch(JSON.stringify(outer401),/synthetic-secret/)
  gate=403
  const deniedAgain=await call(owner,intent,{...body,hostLogin:true});assert.equal(deniedAgain.result.submitted,false);assert.equal(authCalls,2)
  // Same legacy service but no NEXT capability: reject malformed launch URL
  // before spawning a browser, and do not include the returned credential.
  ctx.get=k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined
  ctx.connection.authenticatedUrl=()=>{authCalls++;return 'https://evil.example/?token=synthetic-secret'}
  const legacy=await call(owner,intent,{...body,hostLogin:true});assert.deepEqual(legacy.result,{ok:false,authMode:'host-launch',submitted:false,reason:'official-login-invalid-url'});assert.equal(authCalls,3);assert.doesNotMatch(JSON.stringify(legacy),/synthetic-secret/)
 }finally{for(const d of disposers)d();await new Promise(resolve=>server.close(resolve));rmSync(home,{recursive:true,force:true})}
})

 test('NEXT with index hook starts only the official root and lets that same tab reach management',async()=>{
 const origin='http://127.0.0.1:4498'
 for(const first of ['needs-login','ready-in-place']){
  let polls=0
  const app=browser({protocol:'dsh-app:',fetchImpl:path=>{if(path==='/api/remoteConnection/loginUrl')return {ok:false,status:404};assert.equal(path,'/api/bili-duty/manage?tab=models');return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}},postImpl:(_,b)=>b.hostLogin?(assert.equal(b.probeId,launchId),assert.equal(b.plainRoot,undefined),assert.equal(app.navigated.length,0),{ok:true,submitted:true}):b.probeId?{ok:true,state:++polls===1?first:'ready'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage?tab=models',url:origin+'/api/bili-duty/browser?tab=models',authMode:'desktop-settings',browserAccess:'reachable',probeId:launchId,singleTab:true}})
  await app.openManage('models');assert.equal(app.posts.filter(p=>p[1].hostLogin).length,1);assert.equal(app.requests.length,2);assert.deepEqual(app.navigated,[]);assert.match(app.results.at(-1),/已打开大肥鱼管理中心/)
 }
})


test('NEXT and rc.5 outer 401 start official root exchange once before opening any anonymous guide',async()=>{
 const origin='http://127.0.0.1:4498'
 for(const authMode of ['desktop-settings','host-launch'])for(const singleTab of [true,false]){
  let polls=0;const events=[]
  const app=browser({protocol:'dsh-app:',fetchImpl:path=>{if(path==='/api/remoteConnection/loginUrl')return {ok:false,status:404};assert.equal(path,'/api/bili-duty/manage?tab=models');return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}},postImpl:(_,b)=>{
   if(b.hostLogin){events.push('root');assert.equal(app.navigated.length,0);assert.equal(b.probeId,launchId);assert.equal(b.plainRoot,authMode==='desktop-settings'&&!singleTab?true:undefined);return {ok:true,submitted:true}}
   if(b.probeId){events.push('poll');return {ok:true,state:++polls===1?'needs-login':'ready'}}
   return {ok:true,openIn:'external-browser',path:'/api/bili-duty/manage?tab=models',url:origin+'/api/bili-duty/browser?tab=models',authMode,browserAccess:'needs-login',probeId:launchId,singleTab}
  }})
  await app.openManage('models');assert.deepEqual(events,['root','poll','poll']);assert.equal(app.requests.length,authMode==='desktop-settings'?2:1)
  assert.deepEqual(app.navigated,singleTab?[]:[origin+'/api/bili-duty/browser?tab=models&probe='+launchId+'&hold='+(authMode==='desktop-settings'?'1':'single')]);assert.equal(app.results.at(-1),'已打开大肥鱼管理中心。')
 }
})
test('NEXT root exchange failure or missing confirmation does not claim an open manager or request another token',async()=>{
 const origin='http://127.0.0.1:4498'
 for(const submitted of [false,true]){
  const app=browser({protocol:'dsh-app:',fetchImpl:()=>({ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}),postImpl:(_,b)=>b.hostLogin?{ok:submitted,submitted}:b.probeId?{ok:true,state:'unavailable'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',authMode:'desktop-settings',browserAccess:'needs-login',probeId:launchId,singleTab:true}})
  await app.openManage();assert.equal(app.posts.filter(p=>p[1].hostLogin).length,1);assert.deepEqual(app.navigated,[]);if(submitted)assert.match(app.errors.at(-1),/未收到根登录后管理页的回执/);assert.match(app.results.at(-1),/桌面设置 → 浏览器访问/);assert.equal(app.expanded.at(-1),true)
 }
})
test('NEXT explicit recovery uses the same verified root flow; no submission-only success',async()=>{
 const origin='http://127.0.0.1:4498'
 for(const state of ['ready-in-place','unavailable']){
  const app=browser({protocol:'dsh-app:',fetchImpl:(path)=>path.includes('loginUrl')?{status:404,ok:false}:{ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}},postImpl:(_,b)=>b.hostLogin?{ok:true,submitted:true}:b.probeId?{ok:true,state}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',authMode:'desktop-settings',browserAccess:'reachable',hostLoginAvailable:true,rootLoginFirst:true,probeId:launchId,singleTab:true}})
  await app.openLogin();assert.equal(app.posts.filter(p=>p[1].hostLogin).length,1);assert.deepEqual(app.navigated,[])
  if(state==='ready-in-place')assert.match(app.results.at(-1),/已打开大肥鱼管理中心/);else assert.match(app.errors.at(-1),/未收到根登录后管理页的回执/)
 }
})

test('NEXT recovery offers the same official login button instead of a settings-only dead end',()=>{
 const start=source.indexOf('      const browserRecovery='),end=source.indexOf('      const patch =',start)
 const recover=runInNewContext(source.slice(start,end)+'\nbrowserRecovery',{
   window:{location:{protocol:'dsh-app:',host:'app'}},h:(tag,props,...children)=>({tag,props,children}),
   manageOpening:false,manageNotice:'',pairResult:'',manageError:'',browserAuthExpanded:true,
   browserAuthMode:'desktop-settings',onOpenBrowserLogin:()=>{},setBrowserAuthExpanded(){},onOpenManage(){},manageBrowser:null,st:null
 })
 const walk=n=>n&&typeof n==='object'?[n,...(n.children||[]).flatMap(walk)]:[]
 const btn=walk(recover()).find(n=>n.tag==='button'&&n.children.includes('打开 DSH 官方登录页 ↗'))
 assert.equal(typeof btn?.props.onClick,'function');assert.equal(btn.props.disabled,false)
})

// Compare the actual official root launcher, not just the client route name.
test('rc.5 and enabled NEXT produce identical official root handoff and clean destination',async()=>{
 const {launchManagementHostLogin,managementBrowserAuthMode,managementIndexHandoffScript}=await import('../lib/management-host-auth.mjs')
 const {EventEmitter}=await import('node:events'),origin='http://127.0.0.1:4498',token='fixture-shared-root-token'
 const launch=async(next,status)=>{
  const events=[],calls=[]
  const ctx={webServer:{getOrigin:()=>origin},connection:{requestRejection(){},authenticatedUrl(base){events.push('official-root');assert.equal(base,origin+'/');return base+'?token='+token}},...(next?{get:k=>k==='desktopPermissions'?{}:undefined}:{})}
  const spawn=(name,args,options)=>{const child=new EventEmitter();child.stdin=new EventEmitter();child.stdout=new EventEmitter();child.stdin.end=url=>calls.push({name,args,options,url});child.unref=()=>{};queueMicrotask(()=>windowsDispatch(child));return child}
  assert.equal(managementBrowserAuthMode(ctx),next?'desktop-settings':'host-launch')
  assert.equal(await launchManagementHostLogin(ctx,{spawn,platform:'win32',tab:'firststart',anchor:'fs-deps-card',probeId:launchId,singleTab:true,fetchImpl:async()=>{events.push('outer-gate');return {status,ok:status===200}}}),true)
  assert.deepEqual(events,next?['outer-gate','official-root']:['official-root']);assert.equal(calls.length,1)
  return calls[0]
 }
 const rc=await launch(false,401)
 for(const status of [200,401])assert.deepEqual(await launch(true,status),rc)
 const url=new URL(rc.url);assert.equal(url.origin,origin);assert.equal(url.pathname,'/');assert.equal(url.searchParams.get('token'),token)
 assert.doesNotMatch(JSON.stringify(rc.args),/fixture-shared-root-token/)
 assert.equal(new URLSearchParams(url.hash.slice(1)).get('probe'),launchId)
 // Exercise the actual index transform before and after the synthetic Host exchange.
 const seen=[];const run=href=>runInNewContext(managementIndexHandoffScript,{URL,URLSearchParams,location:{href,replace:x=>seen.push(x)}})
 run(url.href);assert.deepEqual(seen,[])
 url.search='';run(url.href)
 assert.deepEqual(seen,[origin+'/api/bili-duty/browser?tab=firststart&probe='+launchId+'&hold=single#fs-deps-card'])
 assert.doesNotMatch(seen[0],/fixture-shared-root-token/)
})

test('NEXT without server-side official login uses authenticated client RPC',async()=>{
 const origin='http://127.0.0.1:4498';let polls=0
 const app=browser({protocol:'dsh-app:',fetchImpl:(path,opts)=>{
   if(path==='/api/remoteConnection/loginUrl')return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({type:'server-response',rpcId:JSON.parse(opts.body).rpcId,result:{ok:true,value:origin+'/?token=synthetic-next'}})}
   return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}
 },postImpl:(_,b)=>b.probeId?{ok:true,state:++polls===1?'needs-login':'ready'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',authMode:'desktop-settings',browserAccess:'reachable',hostLoginAvailable:false,probeId:launchId}})
 await app.openManage();assert.equal(app.posts.filter(p=>p[1].hostLogin).length,0);assert.ok(app.requests.some(r=>r[0]==='/api/remoteConnection/loginUrl'));assert.ok(app.navigated.includes(origin+'/?token=synthetic-next'))
})

test('Linux opener process spawning is not successful official browser launch when it exits nonzero',async()=>{
 const {launchManagementHostLogin}=await import('../lib/management-host-auth.mjs');const {EventEmitter}=await import('node:events');const origin='http://127.0.0.1:4498'
 const ctx={webServer:{getOrigin:()=>origin},connection:{requestRejection(){},authenticatedUrl:()=>origin+'/?token=synthetic'}}
 const spawn=()=>{const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>{child.emit('spawn');child.emit('exit',3)});return child}
 assert.equal(await launchManagementHostLogin(ctx,{spawn,platform:'linux'}),false)
})

test('NEXT blocked Profile does not request an official credential and reports visible failure',async()=>{
 const origin='http://127.0.0.1:4498';const app=browser({protocol:'dsh-app:',fetchImpl:()=>({ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}),postImpl:()=>({ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',authMode:'desktop-settings',browserAccess:'blocked',hostLoginAvailable:false,probeId:launchId})})
 await app.openManage();assert.equal(app.posts.length,1);assert.equal(app.requests.length,1);assert.equal(app.navigated.length,0);assert.match(app.errors.at(-1),/桌面设置 → 浏览器访问/)
})

test('browser probe abort is reported in settings instead of silently clearing the busy flag',async()=>{
 const origin='http://127.0.0.1:4498';const app=browser({protocol:'dsh-app:',timerImpl:(fn,ms)=>setTimeout(fn,ms===60000?1:ms),fetchImpl:()=>({ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}),postImpl:(_,b)=>b.probeId?{ok:true,state:'pending'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',authMode:'host-launch',browserAccess:'reachable',probeId:launchId}})
 await app.openManage();assert.match(app.errors.at(-1),/超时/);assert.equal(app.expanded.at(-1),true);assert.ok(!app.results.includes('已打开大肥鱼管理中心。'))
})

test('official server login capability does not depend on legacy requestRejection',async()=>{
 const {managementBrowserAuthMode}=await import('../lib/management-host-auth.mjs');assert.equal(managementBrowserAuthMode({connection:{authenticatedUrl(){}}}),'host-launch')
})

 test('new official launch without legacy admission API still respects blocked Profile',async()=>{
 const {launchManagementHostLogin}=await import('../lib/management-host-auth.mjs');const ctx={webServer:{getOrigin:()=> 'http://127.0.0.1:4498'},connection:{authenticatedUrl(){assert.fail('blocked Profile must not issue token')}}};
 assert.equal(await launchManagementHostLogin(ctx,{fetchImpl:async()=>({status:403,ok:false}),spawn(){assert.fail('must not launch')}}),false)
})

test('NEXT explicit official login recovery uses client RPC only when browser access is confirmed',async()=>{
 const origin='http://127.0.0.1:4498';
 for(const access of ['reachable','blocked']){
   const app=browser({protocol:'dsh-app:',fetchImpl:(path,opts)=>path==='/api/remoteConnection/loginUrl'?{ok:true,headers:{get:()=> 'application/json'},json:async()=>({type:'server-response',rpcId:JSON.parse(opts.body).rpcId,result:{ok:true,value:origin+'/?token=synthetic-next'}})}:{ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}},postImpl:(_,b)=>b.probeId?{ok:true,state:'ready-in-place'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',authMode:'desktop-settings',hostLoginAvailable:false,browserAccess:access,probeId:launchId,singleTab:true}});
   await app.openLogin();assert.equal(app.navigated.length,access==='reachable'?1:0);assert.equal(app.requests.filter(r=>r[0]==='/api/remoteConnection/loginUrl').length,access==='reachable'?1:0);if(access==='blocked')assert.match(app.errors.at(-1),/浏览器访问/)
 }
})

test('official exact root changes with the current Host authority; no cached login or handoff fragment',async()=>{
 const {launchManagementHostLogin}=await import('../lib/management-host-auth.mjs');const {EventEmitter}=await import('node:events');let origin='http://127.0.0.1:4498';const opened=[],asked=[]
 const ctx={desktopPermissions:{},webServer:{getOrigin:()=>origin},connection:{authenticatedUrl(base){asked.push(base);return base+'?token=synthetic-'+asked.length}}}
 const spawn=(_cmd,_args,_opts)=>{const c=new EventEmitter();c.stdin=new EventEmitter();c.stdout=new EventEmitter();c.stdin.end=value=>opened.push(value);c.unref=()=>{};queueMicrotask(()=>windowsDispatch(c));return c}
 for(const status of [200,401]){assert.equal(await launchManagementHostLogin(ctx,{spawn,platform:'win32',singleTab:true,fetchImpl:async()=>({ok:status===200,status})}),true);origin='http://127.0.0.1:9918'}
 assert.deepEqual(asked,['http://127.0.0.1:4498/','http://127.0.0.1:9918/']);assert.deepEqual(opened,asked.map((base,i)=>base+'?token=synthetic-'+(i+1)))
})

test('new Token Provider emits the documented WebServer-scoped root entry on each explicit launch; no credential on failure',async()=>{
 const {managementHostLoginAvailable,managementBrowserAuthMode,launchManagementHostLogin}=await import('../lib/management-host-auth.mjs')
 const {EventEmitter}=await import('node:events');let origin='http://127.0.0.1:1706',entriesMode='ok',events=0,reason='';const opened=[]
 const ctx={connection:{authentication:{}},desktopPermissions:{},webServer:{getOrigin:()=>origin},emit(subject,event,base,rows){
   assert.equal(subject,ctx.webServer);assert.equal(event,'webserver/entry-url');assert.equal(base,origin+'/');events++
   if(entriesMode==='throw')throw Error('fixture-private-token')
   if(entriesMode==='empty')return
   rows.push({label:'dsh web',open:true,url:entriesMode==='bad'?'https://example.invalid/?token=fixture-private-token':base+'?token=fixture-'+events})
   if(entriesMode==='ambiguous')rows.push({label:'other',open:true,url:base+'?token=fixture-other'})
 }}
 const spawn=(_cmd,_args,_opts)=>{const c=new EventEmitter();c.stdin=new EventEmitter();c.stdout=new EventEmitter();c.stdin.end=url=>opened.push(url);c.unref=()=>{};queueMicrotask(()=>windowsDispatch(c));return c}
 const run=status=>launchManagementHostLogin(ctx,{spawn,platform:'win32',probeId:launchId,plainRoot:true,singleTab:true,fetchImpl:async()=>({status,ok:status===200}),onDiagnostic:r=>{reason=r}})
 assert.equal(managementHostLoginAvailable(ctx),true);assert.equal(managementBrowserAuthMode(ctx),'desktop-settings')
 assert.equal(await run(403),false);assert.equal(events,0);assert.equal(reason,'browser-access-blocked')
 assert.equal(await run(401),true);origin='http://127.0.0.1:9918';assert.equal(await run(200),true)
 assert.deepEqual(opened,['http://127.0.0.1:1706/?token=fixture-1','http://127.0.0.1:9918/?token=fixture-2'])
 for(const [mode,expected] of [['empty','official-entry-unavailable'],['bad','official-entry-invalid-url'],['ambiguous','official-entry-invalid-url'],['throw','official-entry-request-failed']]){entriesMode=mode;assert.equal(await run(200),false);assert.equal(reason,expected)}
 assert.equal(opened.length,2)
})

test('browser receives sanitized launch phase and timeout cannot be overwritten by a late 401; manual recovery still succeeds',async()=>{
 const {managementBrowserLanding,createManagementBrowserProbes}=await import('../lib/management-host-auth.mjs');let html
 managementBrowserLanding({method:'GET'},{writeHead(){},end(x){html=x}});const script=html.match(/<script>([\s\S]+)<\/script>/)[1]
 const origin='http://127.0.0.1:1706';let now=10,tick=null,pending=null,retry=null,mode='401',statusPhase='submitted';const probes=createManagementBrowserProbes({now:()=>now}),id=probes.begin(origin),nav=[],nodes={status:{},login:{addEventListener(){}},retry:{addEventListener(_,fn){retry=fn}}}
 assert.equal(probes.markLaunch(id,origin,'submitted'),true);assert.equal(probes.markLaunch(id,origin,'secret-token'),false);assert.equal(probes.launchPhase(id,'http://localhost:1706'),'')
 runInNewContext(script,{URL,AbortSignal,Date:{now:()=>now},location:{href:origin+'/api/bili-duty/browser?probe='+id+'&hold=1',replace:x=>nav.push(x)},window:{focus(){}},document:{getElementById:x=>nodes[x]},fetch:async(path,opts)=>{
   if(path.endsWith('/probe')){const r=JSON.parse(opts.body);return {status:probes.report(r.id,origin,r.state)?204:404,headers:{get:()=>statusPhase}}}
   if(mode==='late')return new Promise(resolve=>pending=resolve)
   if(mode==='success')return {ok:true,status:200,headers:{get:n=>n==='content-type'?'text/html':''},text:async()=>'<meta name="dafeiyu-management" content="1">'}
   return {ok:false,status:401,headers:{get:()=>''}}
 },setInterval(fn){tick=fn;return 1},clearInterval(){tick=null}})
 const flush=()=>new Promise(resolve=>setImmediate(resolve));await flush();assert.match(nodes.status.textContent,/已提交官方根登录/);assert.match(nodes.status.textContent,/HTTP 401/)
 mode='late';now=45000;tick();await flush();now=45011;tick();assert.match(nodes.status.textContent,/自动授权超时/);pending({ok:false,status:401,headers:{get:()=>''}});await flush();assert.match(nodes.status.textContent,/自动授权超时/);assert.equal(tick,null)
 mode='success';retry();await flush();assert.deepEqual(nav,['/api/bili-duty/manage'])
})

test('browser displays actual official provider failure rather than continuing to spin',async()=>{
 const {managementBrowserLanding}=await import('../lib/management-host-auth.mjs');let html;managementBrowserLanding({method:'GET'},{writeHead(){},end(x){html=x}})
 const nodes={status:{},login:{addEventListener(){}},retry:{addEventListener(){}}};let tick=null
 runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1],{URL,AbortSignal,Date,location:{href:'http://127.0.0.1:1706/api/bili-duty/browser?probe='+launchId+'&hold=1',replace(){assert.fail('no owner HTML')}},window:{},document:{getElementById:x=>nodes[x]},fetch:async(path)=>path.endsWith('/probe')?{status:204,headers:{get:()=> 'official-entry-unavailable'}}:{ok:false,status:401,headers:{get:()=>''}},setInterval(fn){tick=fn;return 1},clearInterval(){tick=null}})
 await new Promise(resolve=>setImmediate(resolve));assert.match(nodes.status.textContent,/自动授权失败（HTTP 401）：新 Token Provider 未提供官方登录地址/);assert.equal(tick,null)
})

test('actual owner route collects modern entry provider and exposes only sanitized phase on same-origin probe',async()=>{
 const {createServer}=await import('node:http');const home=mkdtempSync(join(tmpdir(),'fish-auth-provider-'));const server=createServer((req,res)=>{res.writeHead(401);res.end()});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const authority='127.0.0.1:'+server.address().port,origin='http://'+authority;const routes=[],disposers=[];let events=0
 try{
  const ctx={get:k=>k==='dshHomePath'?(...p)=>join(home,...p):k==='desktopPermissions'?{}:undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{authentication:{}},webServer:{getOrigin:()=>origin,register(x){routes.push(x);return{dispose(){}}}},emit(subject,event,root,entries){if(event==='webserver/entry-url'){assert.equal(subject,ctx.webServer);assert.equal(root,origin+'/');events++;entries.push({open:true,url:'https://invalid.example/?token=fixture-private'})}},effect:f=>{const d=f();if(typeof d==='function')disposers.push(d);return d},settings:{describe(){return[]}}}
  apply(ctx,{});const route=routes.find(r=>r.path==='/api/bili-duty'),probe=routes.find(r=>r.path==='/api/bili-duty/browser/probe'),owner={principal:{kind:'owner'}},body={what:'manage',external:true,browserProbe:true},intent={host:authority,origin,'x-dafeiyu-management-intent':'1'}
  const call=async(handler,url,peer,headers,request)=>{const req=Readable.from([Buffer.from(JSON.stringify(request))]);Object.assign(req,{method:'POST',url,headers});let status,text='',responseHeaders;await handler(req,{writeHead(n,h){status=n;responseHeaders=h},end(v){text=v===undefined?'':String(v)}},peer);return{status,text,headers:responseHeaders||{}}}
  assert.ok(probe);const request=(peer,b)=>call(route.handler,'/api/bili-duty/open',peer,intent,b)
  assert.equal((await request({principal:{kind:'device'}},{...body,hostLogin:true})).status,403);assert.equal(events,0)
  const initial=JSON.parse((await request(owner,body)).text);assert.equal(initial.hostLoginAvailable,true);assert.equal(initial.rootLoginFirst,true);assert.equal(initial.browserAccess,'needs-login')
  const refused=await request(owner,{...body,hostLogin:true,probeId:initial.probeId,plainRoot:true});assert.equal(JSON.parse(refused.text).reason,'official-entry-invalid-url');assert.equal(events,1)
  const report=(headers,state)=>call(probe.handler,'/api/bili-duty/browser/probe',undefined,headers,{id:initial.probeId,state,launchPhase:'submitted'})
  assert.equal((await report({...intent,origin:'https://invalid.example'},'needs-login')).status,403)
  const result=await report(intent,'needs-login');assert.equal(result.status,204);assert.equal(result.headers['x-dafeiyu-login-phase'],'official-entry-invalid-url');assert.equal(result.text,'');assert.doesNotMatch(JSON.stringify([initial,refused,result]),/fixture-private/)
 }finally{for(const d of disposers)d();await new Promise(resolve=>server.close(resolve));rmSync(home,{recursive:true,force:true})}
})

test('NEXT root and clean guide use the same system opener; guide failure never replays the login token',async()=>{
 const {launchManagementHostLogin}=await import('../lib/management-host-auth.mjs'),{EventEmitter}=await import('node:events')
 const origin='http://127.0.0.1:6466',ctx={desktopPermissions:{},webServer:{getOrigin:()=>origin},connection:{authenticatedUrl:base=>base+'?token=fixture-root'}}
 for(const [rootExit,guideExit] of [[0,0],[0,1],[1,0]]){
  const calls=[];let guide=null,reason='';const spawn=(cmd,args,opts)=>{const c=new EventEmitter();c.stdin=new EventEmitter();c.stdout=new EventEmitter();c.stdin.end=url=>{calls.push({cmd,args,opts,url});queueMicrotask(()=>windowsDispatch(c,calls.length===1?rootExit:guideExit))};c.unref=()=>{};return c}
  const result=await launchManagementHostLogin(ctx,{spawn,platform:'win32',plainRoot:true,openGuide:true,tab:'firststart',anchor:'fs-deps-card',probeId:launchId,fetchImpl:async()=>({status:200,ok:true}),onDiagnostic:r=>{reason=r},onGuideSubmitted:r=>{guide=r}})
  assert.equal(result,rootExit===0);assert.equal(calls.length,rootExit===0?2:1);assert.equal(calls[0].url,origin+'/?token=fixture-root')
  if(rootExit===0){assert.equal(guide,guideExit===0);assert.equal(calls[0].cmd,calls[1].cmd);assert.deepEqual(calls[0].args,calls[1].args);assert.equal(calls[1].url,origin+'/api/bili-duty/browser?tab=firststart&probe='+launchId+'&hold=1#fs-deps-card');assert.doesNotMatch(calls[1].url,/token=/)}else{assert.equal(guide,null);assert.equal(reason,'browser-launch-failed')}
 }
})

test('NEXT client does not open a second guide through another browser launcher after same-opener dispatch',async()=>{
 const origin='http://127.0.0.1:6466';for(const guideSubmitted of [true,false]){
  let polls=0
  const app=browser({protocol:'dsh-app:',fetchImpl:()=>({ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}),postImpl:(_,b)=>b.hostLogin?{ok:true,submitted:true,guideSubmitted}:b.probeId?{ok:true,state:++polls===1?'needs-login':'ready-in-place'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',authMode:'desktop-settings',browserAccess:'reachable',hostLoginAvailable:true,rootLoginFirst:true,probeId:launchId}})
  await app.openManage();const launches=app.posts.filter(p=>p[1].hostLogin);assert.equal(launches.length,1);assert.equal(launches[0][1].openGuide,true)
  assert.equal(app.navigated.length,guideSubmitted?0:1);assert.match(app.results.at(-1),/已打开大肥鱼管理中心/)
 }
})

 test('HAR 303 root contract: NEXT provider uses exactly one root launch, then the index hook targets the same origin without token',async()=>{
 const {launchManagementHostLogin,managementIndexHandoffScript}=await import('../lib/management-host-auth.mjs'),{EventEmitter}=await import('node:events');
 const origin='http://127.0.0.1:6466',calls=[],nav=[];const ctx={desktopPermissions:{},connection:{authentication:{}},webServer:{getOrigin:()=>origin},emit(subject,event,base,entries){assert.equal(subject,ctx.webServer);assert.equal(event,'webserver/entry-url');entries.push({open:true,url:base+'?token=fixture-only'})}};
 const spawn=()=>{const c=new EventEmitter();c.stdin=new EventEmitter();c.stdout=new EventEmitter();c.stdin.end=url=>{calls.push(url);queueMicrotask(()=>windowsDispatch(c))};c.unref=()=>{};return c};
 assert.equal(await launchManagementHostLogin(ctx,{platform:'win32',spawn,singleTab:true,probeId:launchId,tab:'models',fetchImpl:async()=>({status:200,ok:true})}),true);
 assert.equal(calls.length,1);const login=new URL(calls[0]);assert.equal(login.pathname,'/');assert.equal(login.searchParams.get('token'),'fixture-only');
 // The captured Host redirects to ./ without a fragment, so the browser inherits it.
 const redirected=new URL('./',login);redirected.hash=login.hash;
 runInNewContext(managementIndexHandoffScript,{URL,URLSearchParams,location:{href:redirected.href,replace:x=>nav.push(x)}});
 assert.deepEqual(nav,[origin+'/api/bili-duty/browser?tab=models&probe='+launchId+'&hold=single']);assert.doesNotMatch(nav[0],/token=/);
 });

// NEXT with BOTH public interfaces must prefer its authenticated native client.
test('NEXT native client root dispatch wins over Host child launcher; explicit denial and wrong authority fail closed',async()=>{
 const origin='http://127.0.0.1:4498';
 for(const kind of ['ok','denied','wrong-origin','unsupported']){
   const app=browser({protocol:'dsh-app:',fetchImpl:(path,opts)=>{
    if(path!=='/api/remoteConnection/loginUrl')return {ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}}
    if(kind==='denied')return {status:403,ok:false}
    if(kind==='unsupported')return {status:404,ok:false}
    return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({type:'server-response',rpcId:JSON.parse(opts.body).rpcId,result:{ok:true,value:(kind==='wrong-origin'?'http://127.0.0.1:9999':origin)+'/?token=synthetic-next'}})}
   },postImpl:(_,b)=>b.hostLogin?{ok:true,submitted:true}:b.probeId?{ok:true,state:'ready-in-place'}:{ok:true,openIn:'external-browser',path:'/api/bili-duty/manage',url:origin+'/api/bili-duty/browser',authMode:'desktop-settings',hostLoginAvailable:true,browserAccess:'reachable',probeId:launchId,singleTab:true}})
   await app.openManage();assert.equal(app.posts.filter(p=>p[1].hostLogin).length,kind==='unsupported'?1:0)
   assert.equal(app.navigated.length,kind==='ok'?1:0)
   if(kind==='ok'){assert.match(app.navigated[0],/#dafeiyu-manage=1&probe=/);assert.match(app.results.at(-1),/已打开大肥鱼管理中心/)}
   if(kind==='denied'||kind==='wrong-origin')assert.match(app.errors.at(-1),/被拒绝|不匹配/)
 }
})

test('Windows launcher requires fixed dispatch receipt, even on zero exit; stdin URL never enters command or environment',async()=>{
 const {launchManagementHostLogin}=await import('../lib/management-host-auth.mjs'),{EventEmitter}=await import('node:events');const origin='http://127.0.0.1:4498',raw=origin+'/?token=synthetic-secret';let diagnostic='';
 const ctx={webServer:{getOrigin:()=>origin},connection:{requestRejection(){},authenticatedUrl:()=>raw}}
 for(const [code,receipt,expected] of [[0,false,'browser-launch-unconfirmed'],[1,true,'browser-launch-failed'],[0,true,'']]){
  diagnostic='';let sent='';const spawn=(cmd,args,opts)=>{assert.equal(cmd,'powershell.exe');assert.equal(opts.detached,false);assert.equal(opts.shell,false);assert.equal(opts.env,undefined);assert.doesNotMatch(JSON.stringify(args),/synthetic-secret/);assert.ok(args.includes('-EncodedCommand'));const script=Buffer.from(args.at(-1),'base64').toString('utf16le');assert.match(script,/OpenStandardInput/);assert.match(script,/UseShellExecute=\$true/);assert.doesNotMatch(script,/synthetic-secret/);const c=new EventEmitter();c.stdout=new EventEmitter();c.stdin=new EventEmitter();c.stdin.end=x=>{sent=x;queueMicrotask(()=>windowsDispatch(c,code,receipt))};return c}
  assert.equal(await launchManagementHostLogin(ctx,{platform:'win32',spawn,onDiagnostic:r=>diagnostic=r}),expected==='');assert.equal(sent,raw);assert.equal(diagnostic,expected)
 }
})

test('rc.5 denied owner authentication gives credential-presence evidence only, never a secret or grant',async()=>{
 const {managementAuthError,managementOwnerStatus}=await import('../lib/management-host-auth.mjs');const req={headers:{cookie:'dsh-auth-secret=supersecret',authorization:'Bearer private'}};const ctx={connection:{requestRejection(){return 401},admit(){return {rejection:401}}}};
 assert.equal(await managementOwnerStatus(ctx,req),401);const result=managementAuthError(401,{req});assert.deepEqual(result.authDiagnostic,{path:'legacy-admit',cookieHeader:'present',authorizationHeader:'present'});assert.doesNotMatch(JSON.stringify(result),/supersecret|Bearer private|dsh-auth-secret/);assert.equal(managementAuthError(401,{req:{headers:{}}}).authDiagnostic.cookieHeader,'absent');assert.equal(managementAuthError(403,{req}).authDiagnostic,undefined)
})

// Execute the actual client JSON decoder and poll hook; no credential values in the display.
test('native settings preserves primary auth rejection through maintenance fallback and clears it after recovery',async()=>{
 const decoder=source.slice(source.indexOf('    const asJson ='),source.indexOf('    const jget ='))
 const asJson=runInNewContext(decoder+'\nasJson',{})
 const rejected=()=>asJson({ok:false,status:401,json:async()=>({code:'host-auth-required',error:'private-value',authDiagnostic:{path:'legacy-admit',cookieHeader:'present',authorizationHeader:'absent',rawCookie:'private-value'}})})
 await assert.rejects(rejected(),e=>e.settingsAuthFailure==='HTTP 401 · host-auth-required · legacy-admit · Cookie 请求头存在 · Authorization 请求头缺失'&&!e.settingsAuthFailure.includes('private-value'))
 await assert.rejects(asJson({ok:false,status:401,json:async()=>{throw Error('not JSON')}}),e=>e.settingsAuthFailure==='HTTP 401 · 未取得插件认证诊断')
 await assert.rejects(asJson({ok:false,status:403,json:async()=>({code:'host-owner-required'})}),e=>e.settingsAuthFailure==='HTTP 403 · host-owner-required')
 await assert.rejects(asJson({ok:false,status:503,json:async()=>({code:'host-auth-unavailable'})}),e=>e.settingsAuthFailure==='HTTP 503 · host-auth-unavailable')
 const hook=source.slice(source.indexOf('    function useStatus('),source.indexOf('    /* ────────────── 设置页正文'))
 const state=[],paths=[];let tick,cleanup,recovered=false
 const React={useState:init=>{const i=state.length;state.push(init);return[init,v=>{state[i]=typeof v==='function'?v(state[i]):v}]} ,useEffect:fn=>{cleanup=fn()}}
 const use=runInNewContext(hook+'\nuseStatus',{React,jget:async path=>{paths.push(path);if(path.startsWith('/status'))return recovered?{ok:true,config:{}}:rejected();throw Error('maintenance unavailable')},AbortController,setTimeout:()=>1,clearTimeout(){},setInterval:fn=>{tick=fn;return 2},clearInterval(){}})
 use(5000);await new Promise(r=>setImmediate(r));assert.deepEqual(paths,['/status?view=settings','/migration/status']);assert.match(state[3],/HTTP 401.*Cookie 请求头存在/);assert.equal(state[2],null)
 recovered=true;await tick();assert.equal(state[3],'');assert.equal(state[1],0);assert.equal(state[0].ok,true);cleanup()
})

test('生活节奏使用普通授权入口，仅在核验成功后附加固定页签和锚点',async()=>{
 const html=()=>({ok:true,headers:{get:n=>n==='content-type'?'text/html':'1'}})
 const root='http://127.0.0.1:8603',path='/api/bili-duty/manage',guide=root+'/api/bili-duty/browser'
 const tab='life-agent',anchor='life-now-settings'
 for(const authMode of ['host-launch','desktop-settings','pairing-or-direct']){
  const direct=authMode==='pairing-or-direct'
  const app=browser({protocol:'dsh-app:',fetchImpl:(url)=>url.includes('loginUrl')?{ok:false,status:404}:html(),postImpl:(_,body)=>{
   if(body.hostLogin)return {ok:true,submitted:true}
   if(body.probeId)return {ok:true,state:'ready-in-place'}
   return {ok:true,openIn:'external-browser',path,url:guide,authMode,browserAccess:direct?'unknown':'needs-login',probeId:launchId,singleTab:true}
  }})
  await app.openManage(tab,anchor)
  assert.equal(app.posts[0][1].tab,'');assert.equal(app.posts[0][1].anchor,'')
  assert.equal(app.results.at(-1),'已打开大肥鱼管理中心。')
  if(direct){
   const dest=new URL(app.navigated[0]);assert.equal(dest.searchParams.get('tab'),tab);assert.equal(dest.hash,'#'+anchor)
   assert.equal(dest.searchParams.get('probe'),launchId)
  }else{
   const sent=app.posts.filter(([,body])=>body.hostLogin)
   assert.equal(sent.length,1);assert.equal(sent[0][1].tab,tab);assert.equal(sent[0][1].anchor,anchor)
  }
 }
 for(const url of [guide+'?other=1',guide+'#life-now-settings','https://example.org/api/bili-duty/browser']){
  const app=browser({protocol:'dsh-app:',fetchImpl:html,postImpl:()=>({ok:true,openIn:'external-browser',url,path})})
  await app.openManage(tab,anchor);assert.deepEqual(app.navigated,[]);assert.match(app.errors.at(-1),/未取得可信本机浏览器入口.*快速设置/)
 }
 const web=browser({fetchImpl:html});await web.openManage(tab,anchor)
 assert.deepEqual(web.navigated,[path+'?tab=life-agent&inside=1#life-now-settings']);assert.equal(web.posts.length,0)
})

test('异步宿主入口等待唯一结果，能力缺项互不掩盖，换端口或拒绝时不派发',async()=>{
 const {managementBrowserAuthMode,managementHostLoginAvailable,launchManagementHostLogin,mobileLocalManagementMode}=await import('../lib/management-host-auth.mjs')
 const {EventEmitter}=await import('node:events')
 let origin='http://127.0.0.1:8999',mode='ok',dispatch=0
 const ctx={desktopPermissions:{},get(){throw Error('missing optional service')},webServer:{getOrigin:()=>origin},
   async emit(subject,event,base,rows){
     await Promise.resolve()
     if(mode==='deny')throw Error('unavailable')
     rows.push({open:true,url:base+'?token=fixture'})
     if(mode==='move')origin='http://127.0.0.1:9899'
   }}
 assert.equal(managementBrowserAuthMode(ctx),'desktop-settings')
 assert.equal(managementHostLoginAvailable(ctx),true)
 const run=()=>launchManagementHostLogin(ctx,{platform:'linux',fetchImpl:async()=>({status:401}),spawn(){
   dispatch++;const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit('exit',0));return child
 }})
 assert.equal(await run(),true)
 mode='deny';assert.equal(await run(),false)
 mode='move';assert.equal(await run(),false);assert.equal(dispatch,1)
 const mobile=remoteAddress=>mobileLocalManagementMode({socket:{remoteAddress}},{platform:'android'})
 for(const peer of ['0:0:0:0:0:0:0:1','::ffff:7f00:1'])assert.equal(mobile(peer),'android-local-engine')
 for(const peer of ['::ffff:7f00:2','::2','::1%lo'])assert.equal(mobile(peer),'unknown')
})

test('settings links only the detected eligible npm release, not the installed version notes',()=>{
  const h=(tag,props,...children)=>({tag,props,children})
  const react={createElement:h,useState:v=>[v,()=>{}],useRef:v=>({current:v}),useEffect(){}}
  const all=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(c=>Array.isArray(c)?c.flatMap(all):all(c))]:[]
  for(const status of ['available','current','error']){
    const version='99.1.2'
    const src=source.replace('const [st, setSt, fails, maintenance, setMaintenance, statusAuthFailure] = useStatus(5000)','const [st, setSt, fails, maintenance, setMaintenance, statusAuthFailure] = [testStatus,()=>{},0,null,()=>{},""]')
      .replace("const [newVer, setNewVer] = React.useState('')","const [newVer, setNewVer] = React.useState("+JSON.stringify(status==='available'?version:'')+")")
      .replace("const [npmUpdateState, setNpmUpdateState] = React.useState({status:'checking',latest:'',current:'',error:''})","const [npmUpdateState, setNpmUpdateState] = React.useState("+JSON.stringify({status,latest:version,current:'2.8.8',error:'fixture'})+")")
      .replace("    return {\n      inject: ['slots'],","    return {Panel,\n      inject: ['slots'],")
    let panel
    runInNewContext(src,{window:{location:{protocol:'dsh-app:',host:'app'},__ModuleLoader__:{load:spec=>{panel=spec.factory(()=>react).Panel}}},testStatus:{config:{},version:'2.8.8',venvReady:true,onboarding:{welcomeCompleted:true}},URL,AbortController,setTimeout,clearTimeout})
    const links=all(panel()).filter(n=>n.tag==='a'&&n.props?.href?.includes('/releases/tag/'))
    assert.equal(links.length,status==='available'?1:0)
    if(links.length){assert.equal(links[0].props.href,'https://github.com/minedalang/dsh-dafeiyu-life/releases/tag/v99.1.2');assert.match(links[0].props.rel,/noopener/)}
  }
})
