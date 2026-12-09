import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')

test('Headless 同步与真实验证清楚分开，首次设置有可见的下一步提示',()=>{
  for(const id of ['headless-journey','headless-stage-source','headless-stage-sync','headless-stage-verify','headless-next-title','headless-next-description','headless-next-action','fs-headless-next']){
    assert.match(html,new RegExp(`id="${id}"`))
  }
  assert.match(html,/③ 验证能力/)
  assert.match(js,/快速设置只需任选一个模型完成真实连接验证/)
  assert.match(js,/headlessNextSyncButton\.click\(\)/)
  assert.match(js,/headlessNextButton\.click\(\)/)
  assert.match(html,/\.fs-qr\[hidden\]\{display:none!important\}/)
  assert.match(js,/仅同步不算完成/)
})

function journey(mobileViewOnly=false,foundation=false,hostModelAvailable=false,go=false){
  const elements=new Map()
  const $=id=>{
    if(!elements.has(id))elements.set(id,{dataset:{},textContent:'',hidden:false,setAttribute(){},querySelector:()=>({textContent:''})})
    return elements.get(id)
  }
  const start=js.indexOf('  const renderHeadlessJourney=providers=>{')
  const end=js.indexOf("  $('headless-next-action').addEventListener",start)
  assert.ok(start>=0&&end>start)
  const helper=js.slice(js.indexOf('  const preferHostCatalog='),js.indexOf('\n',js.indexOf('  const preferHostCatalog=')))
  const mobileHelper=js.match(/const mobileLocal=[^\n]+;/)[0]
  const fn=runInNewContext(mobileHelper+'\n'+helper+'\n'+js.slice(start,end)+'\nrenderHeadlessJourney',{ $,mobileViewOnly,hostModelAvailable,document:{documentElement:{dataset:go?{goLocalManagement:'1'}:{}}},wizardMounted:null,platformSettingsUnavailable:()=>foundation })
  return {fn,$}
}
test('Headless 状态机：检测 → 同步 → 验证，未验证不能显示完成',()=>{
  const app=journey()
  app.fn([])
  assert.equal(app.$('headless-journey').dataset.stage,'source')
  app.fn([{id:'p',models:['m'],synced:false,verifiedModels:[]}])
  assert.equal(app.$('headless-journey').dataset.stage,'sync')
  assert.match(app.$('headless-next-title').textContent,/选择需要同步的 Provider/)
  app.fn([{id:'p',models:['m'],synced:true,verifiedModels:[]}])
  assert.equal(app.$('headless-journey').dataset.stage,'verify')
  assert.equal(app.$('headless-stage-verify').dataset.state,'current')
  assert.match(app.$('headless-next-action').textContent,/验证模型连接/)
  assert.equal(app.$('headless-next-action').hidden,false)
  app.fn([{id:'p',models:['m'],synced:true,verifiedModels:['m']}])
  assert.equal(app.$('headless-journey').dataset.stage,'verified')
  assert.equal(app.$('headless-stage-verify').dataset.state,'done')
  assert.equal(app.$('headless-next-action').hidden,true)
  app.fn([{id:'p',models:['m'],synced:true,verifiedModels:['m']},{id:'legacy',kind:'custom',models:['old'],synced:false,verifiedModels:[]}]);assert.equal(app.$('headless-journey').dataset.stage,'verified','其他 Provider 差异不得覆盖已验证状态');
  const base=journey(false,true);base.fn([{id:'p',models:['m'],synced:true,verifiedModels:['m']}]);assert.match(base.$('headless-next-description').textContent,/记忆模型/);assert.doesNotMatch(base.$('headless-next-description').textContent,/图片/)
})
test('Go 本机与宿主目录不因暂时失联而展示旧同步步骤',()=>{
  for(const app of [journey(false,false,null,true),journey(false,false,true),journey(false,false,false,true)]){
    app.fn([]);assert.equal(app.$('headless-journey').dataset.stage,'source');assert.doesNotMatch(app.$('headless-next-description').textContent,/Headless/)
    app.fn([{id:'p',models:['m'],synced:true,verifiedModels:[]}]);assert.equal(app.$('headless-journey').dataset.stage,'verify');assert.match(app.$('headless-next-title').textContent,/宿主/)
  }
})
test('Android 查看模式不提供验证主按钮，仍展示所需电脑端操作',()=>{
  const app=journey(true)
  app.fn([{id:'p',models:['m'],synced:true,verifiedModels:[]}])
  assert.equal(app.$('headless-next-action').hidden,true)
  assert.match(app.$('headless-next-description').textContent,/电脑端操作/)
  assert.match(html,/id="mobile-view-banner"/)
  assert.match(js,/if\(!button\.disabled\)button\.disabled=true;button\.classList\.add\('mobile-locked'\)/)
  assert.match(js,/if\(mobileViewOnly&&body!==undefined&&![^\n]+\.includes\(path\)\)throw Error\(mobileDesktopHint\)/)
})

function makeRequest({status,body=null,mobileViewOnly=true}={}){
  const start=js.indexOf('  const request=async(path,body,{background=false,pageScope=null,transport=false}={})=>{')
  const end=js.indexOf('  // A save assistant for the EXISTING',start)
  assert.ok(start>=0&&end>start)
  const fetches=[]
  const request=runInNewContext(js.slice(start,end)+'\nrequest',{
    API:'/api/bili-duty',mobileViewOnly,mobileDesktopHint:'此项需要在电脑端完成',
    $:()=>({hidden:true}),pendingRequests:0,AbortController,setTimeout,clearTimeout,
    fetch:async(...args)=>{fetches.push(args);return {status,ok:status===200,json:async()=>body??({error:'forbidden'})}},
  })
  return {request,fetches}
}
test('Android 状态写入请求本地拦截，不会将禁止的操作发送给网关',async()=>{
  const app=makeRequest({status:403})
  await assert.rejects(app.request('/headless-model/sync',{selected:['p']}),/电脑端完成/)
  await assert.rejects(app.request('/onboarding/bili/verify',{}),/电脑端完成/)
  assert.equal(app.fetches.length,0)
})
test('Android 只读接口 403 显示可执行的电脑端提示，不直接暴露 forbidden',async()=>{
  const app=makeRequest({status:403})
  await assert.rejects(app.request('/headless-model/status'),e=>{
    assert.match(e.message,/手机端不可用.*电脑端/)
    assert.doesNotMatch(e.message,/forbidden/i)
    return true
  })
  assert.equal(app.fetches.length,1)
})

test('mobile only attempts browser QR operations and still respects a rejecting gateway',async()=>{
 const app=makeRequest({status:403});await assert.rejects(app.request('/account/browser-login/start-qr',{}),/手机端不可用.*电脑端/);assert.equal(app.fetches.length,1)
 await assert.rejects(app.request('/account/browser-login/start',{}),/电脑端完成/);assert.equal(app.fetches.length,1)
})

// Run the production receipt block, not a separate mock formatter. Neither a
// successful host receipt nor a failed probe changes the existing UI guard.
test('mobile management diagnostics display actual receipt without granting permission',async()=>{
  const start=js.indexOf("    const accessReceipt=$('mobile-management-access');")
  const end=js.indexOf('    // Some lists create buttons dynamically.',start)
  assert.ok(start>=0&&end>start)
  const probe=async(result,fail=false)=>{
    const element={textContent:''};const calls=[];const scope={mobileViewOnly:true,$:id=>{assert.equal(id,'mobile-management-access');return element},request:async(...args)=>{calls.push(args);if(fail)throw Error('private');return result}}
    runInNewContext(js.slice(start,end),scope);await new Promise(resolve=>setImmediate(resolve))
    assert.equal(scope.mobileViewOnly,true);assert.equal(calls.length,1);assert.equal(calls[0][0],'/runtime-management-access');assert.equal(calls[0][1],undefined);assert.equal(calls[0][2].background,true)
    return element.textContent
  }
  const text=await probe({ownerVerified:true,sameOriginVerified:true,explicitIntent:true,loopbackTransport:true,platform:'linux',arch:'arm64',version:'2.8.6-dev.13'})
  assert.match(text,/主人与同源检查：通过/);assert.match(text,/linux \/ arm64/);assert.match(text,/本机／远程模式：尚不能确定/)
  assert.match(await probe({ownerVerified:false}),/尚未取得/)
  assert.match(await probe({},true),/暂时无法读取权限回执/)
  assert.match(html,/id="mobile-management-access"/)
})

test('only server-rendered recognized mobile local presentation markers lift Android legacy view-only UI',()=>{
 const guard=js.match(/const mobileViewOnly=[^\n]+;/)[0]
 const view=(ua,dataset)=>runInNewContext(guard+'\nmobileViewOnly',{navigator:{userAgent:ua},document:{documentElement:{dataset}}})
 assert.equal(view('Android',{}),true);assert.equal(view('Android',{goLocalManagement:'1'}),false)
 assert.equal(view('Android',{androidLocalManagement:'1'}),false);assert.equal(view('Android',{dshaLocalManagement:'1'}),false);assert.equal(view('Android',{dshaLocalManagement:'0'}),true);assert.equal(view('Android',{androidLocalManagement:'0'}),true);assert.equal(view('Android',{goLocalManagement:'0'}),true);assert.equal(view('Windows',{}),false)
})


test('browser installer UI retains separate failed sources and launch exit code for Go',()=>{
  const elements=new Map(),$=id=>{
    if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,replaceChildren(){},append(){},removeAttribute(){}})
    return elements.get(id)
  }
  const start=js.indexOf('  const renderBrowserLogin=(state)=>{'),end=js.indexOf('  const loadBrowserLogin=',start)
  assert.ok(start>=0&&end>start)
  const render=runInNewContext(js.slice(start,end)+'\nrenderBrowserLogin',{$,mobileViewOnly:true,browserLoginActionPending:false,formatLocalTime:v=>v,node:()=>({})})
  const state={phase:'not-configured',operationAllowed:true,available:true}
  const runtime={available:false,supported:true,mainReady:true,phase:'failed',platform:'linux',arch:'arm64',source:'official',proxyConfigured:false}
  const mirror={source:'mirror',exitCode:1,diagnostic:'dns'}
  render({...state,browserRuntime:{...runtime,reason:'browser-download-failed',diagnostic:'timeout',attempts:[mirror,{source:'official',exitCode:124,diagnostic:'timeout'}]}})
  for(const prefix of ['fs','polling']){
    const detail=$(prefix+'-browser-login-detail').textContent
    assert.match(detail,/linux \/ arm64/);assert.match(detail,/国内镜像（DNS 解析失败，退出码 1）/);assert.match(detail,/官方 CDN（下载超时，退出码 124）/)
    assert.equal($(prefix+'-browser-login-start').disabled,true)
  }
  render({...state,browserRuntime:{...runtime,reason:'browser-launch-check-failed',diagnostic:'permission',exitCode:126,attempts:[mirror]}})
  for(const prefix of ['fs','polling']){
    const detail=$(prefix+'-browser-login-detail').textContent
    assert.match(detail,/最终检查退出码：126/);assert.doesNotMatch(detail,/官方 CDN（下载超时/)
    assert.equal($(prefix+'-browser-login-start').disabled,true)
  }
})

test('mobile sticky return and tabs share the reported safe area; scroll offset includes actual sticky top',()=>{
  const block=html.slice(html.lastIndexOf('/* Keep both sticky navigation rows'))
  assert.match(block,/--management-safe-top:env\(safe-area-inset-top,0px\)/)
  assert.match(block,/\.manage-return-bar\{top:var\(--management-safe-top\)\}/)
  assert.match(block,/\.manage-return-bar:not\(\[hidden\]\)~\.tabs\{top:calc\(56px \+ var\(--management-safe-top\)\)\}/)
  assert.match(js,/nav\.getBoundingClientRect\(\)\.height\+Math\.max\(0,parseFloat\(getComputedStyle\(nav\)\.top\)\|\|0\)/)
})

test('Go runtime progress is the primary status, recovered driver exit is not presented as a current error',()=>{
  const elements=new Map(),$=id=>{
    if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,replaceChildren(){},append(){},removeAttribute(){}})
    return elements.get(id)
  }
  const start=js.indexOf('  const renderBrowserLogin=(state)=>{'),end=js.indexOf('  const loadBrowserLogin=',start)
  const render=runInNewContext(js.slice(start,end)+'\nrenderBrowserLogin',{$,mobileViewOnly:false,browserLoginActionPending:false,formatLocalTime:v=>v,node:()=>({})})
  const state={phase:'not-configured',operationAllowed:true,available:true},runtime={available:false,supported:true,mainReady:true,driverSource:'host-node',driverAttempts:[{source:'bundled',exitCode:127,diagnostic:'process-exit-127'},{source:'host-node',exitCode:0,diagnostic:null}],source:'mirror'}
  render({...state,browserRuntime:{...runtime,phase:'download',downloadProgress:{percent:70,size:198,unit:'MiB'}}})
  for(const prefix of ['fs','polling']){
    assert.match($(prefix+'-browser-login-state').textContent,/下载 Chromium/)
    assert.match($(prefix+'-browser-login-detail').textContent,/已通过宿主 Node/);assert.match($(prefix+'-browser-login-detail').textContent,/70%（198 MiB）/)
    assert.doesNotMatch($(prefix+'-browser-login-detail').textContent,/127|未通过|尚未设置/)
    assert.equal($(prefix+'-browser-login-install').disabled,true)
  }
  render({...state,browserRuntime:{...runtime,phase:'failed',reason:'browser-launch-check-failed',diagnostic:'system-libraries-missing',repairSystemDependenciesAllowed:true,exitCode:1}})
  for(const prefix of ['fs','polling']){
    assert.match($(prefix+'-browser-login-state').textContent,/已下载，缺少 Linux 运行库/)
    assert.match($(prefix+'-browser-login-detail').textContent,/不受影响/)
    assert.equal($(prefix+'-browser-login-install').dataset.repairSystemDependencies,'true')
    assert.equal($(prefix+'-browser-login-install').disabled,false)
  }
  render({...state,browserRuntime:{...runtime,phase:'failed',reason:'browser-launch-check-failed',diagnostic:'root-sandbox-required',rootSandboxBlocked:true,exitCode:1}})
  for(const prefix of ['fs','polling']){
    assert.match($(prefix+'-browser-login-state').textContent,/root 环境不支持沙箱启动/)
    assert.match($(prefix+'-browser-login-detail').textContent,/重新安装 Linux 运行库不能解决/)
    assert.equal($(prefix+'-browser-login-install').dataset.repairSystemDependencies,'false')
    assert.equal($(prefix+'-browser-login-start').disabled,true)
  }
  render({...state,browserRuntime:{...runtime,phase:'system-dependencies'}})
  assert.match($('fs-browser-login-state').textContent,/正在安装 Linux 系统运行库/)
  assert.equal($('fs-browser-login-install').disabled,true)
})


test('both realtime receiver entry points show the QR before actions and folded diagnostics',()=>{
  for(const prefix of ['fs','polling']){
    const start=html.indexOf('aria-labelledby="'+prefix+'-browser-login-heading"');
    const end=html.indexOf('</details></div>',start);
    assert.ok(start>=0&&end>start);
    const card=html.slice(start,end);
    const position=id=>card.indexOf('id="'+prefix+'-browser-login-'+id+'"');
    assert.ok(position('state')>=0&&position('state')<position('qr'));
    assert.ok(position('qr')<position('start')&&position('start')<position('detail'));
    assert.ok(position('detail')<position('diagnostics')&&position('diagnostics')<position('evidence'));
    assert.match(card,new RegExp('<details id="'+prefix+'-browser-login-diagnostics">'));
    assert.match(card,new RegExp('id="'+prefix+'-browser-login-qr"[^>]* hidden'));
  }
})

test('realtime QR appears only for a currently authorized waiting session and is removed on expiry or permission change',()=>{
  const elements=new Map(),$=id=>{
    if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,replaceChildren(){},append(){},getAttribute(k){return this[k]??null},removeAttribute(k){delete this[k]}});
    return elements.get(id)
  };
  const start=js.indexOf('  const renderBrowserLogin=(state)=>{'),end=js.indexOf('  const loadBrowserLogin=',start);
  const render=runInNewContext(js.slice(start,end)+'\nrenderBrowserLogin',{$,mobileViewOnly:false,browserLoginActionPending:false,formatLocalTime:v=>v,node:()=>({})});
  const qr='data:image/png;base64,fixture',state={phase:'qr-waiting',operationAllowed:true,available:true,busy:true,qr,browserRuntime:{available:true}};
  render(state);
  for(const prefix of ['fs','polling']){
    assert.equal($(prefix+'-browser-login-qr').hidden,false);
    assert.equal($(prefix+'-browser-login-qr-image').src,qr);
    assert.equal($(prefix+'-browser-login-stop').disabled,false);
  }
  for(const stale of [{...state,phase:'qr-scanned'},{...state,phase:'error',reason:'qr-expired'},{...state,operationAllowed:false},null]){
    render(stale);
    for(const prefix of ['fs','polling']){
      assert.equal($(prefix+'-browser-login-qr').hidden,true);
      assert.equal($(prefix+'-browser-login-qr-image').src,undefined);
    }
    render(state);
  }
})

test('active receiving session can be explicitly replaced by QR in both entry points, but stopping/refused cannot',()=>{
  const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,replaceChildren(){},append(){},removeAttribute(){}});return elements.get(id)};
  const start=js.indexOf('  const renderBrowserLogin=(state)=>{'),end=js.indexOf('  const loadBrowserLogin=',start);
  const render=runInNewContext(js.slice(start,end)+'\nrenderBrowserLogin',{$,mobileViewOnly:false,browserLoginActionPending:false,formatLocalTime:v=>v,node:()=>({})});
  const state={phase:'receiving',busy:true,profileSaved:true,available:true,operationAllowed:true,browserRuntime:{available:true}};
  render(state);for(const prefix of ['fs','polling']){assert.equal($(prefix+'-browser-login-start').disabled,false);assert.equal($(prefix+'-browser-login-stop').hidden,false);assert.match($(prefix+'-browser-login-stop').textContent,/停止实时接收/)}
  for(const phase of ['stopping','refused']){render({...state,phase});for(const prefix of ['fs','polling'])assert.equal($(prefix+'-browser-login-start').disabled,true)}
  render({...state,busy:false,phase:'error',reason:'browser-launch-failed',browserDiagnostic:'system-libraries-missing',browserRuntime:{available:true,recheckAvailable:true,supported:true,mainReady:true}});for(const prefix of ['fs','polling']){assert.equal($(prefix+'-browser-login-install').hidden,false);assert.match($(prefix+'-browser-login-install').textContent,/复验/);assert.match($(prefix+'-browser-login-detail').textContent,/缺少系统运行库/)}
})

test('QR status polling coalesces slow reads; explicit restart invalidates old receipt and renders new phase immediately',async()=>{
 const start=js.indexOf('  const loadBrowserLogin=async()=>{'),end=js.indexOf("  for(const prefix of ['fs','polling']){",start);
 assert.ok(start>=0&&end>start);
 const calls=[],rendered=[],messages=[];
 const {loadBrowserLogin,browserLoginAction}=runInNewContext('let browserLoginRead=0,browserLoginLoad=null,browserLoginActionPending=false;\n'+js.slice(start,end)+'\n({loadBrowserLogin,browserLoginAction})',{
   request:(path,body)=>new Promise(resolve=>calls.push({path,body,resolve})),renderBrowserLogin:s=>rendered.push(s),message:s=>messages.push(s),wizardMounted:null,mobileViewOnly:false,$:()=>({addEventListener(){}}),
 });
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const a=loadBrowserLogin(),b=loadBrowserLogin(),c=loadBrowserLogin();
 assert.equal(calls.length,1,'slow status must not be replaced by each polling tick');
 const restart=browserLoginAction('start-qr');assert.equal(calls.length,2);assert.match(messages[0],/准备二维码/);
 calls[1].resolve({phase:'stopping',operationAllowed:true});await tick();
 assert.equal(rendered.at(-1).phase,'stopping');assert.equal(calls.length,3);
 calls[0].resolve({phase:'error',operationAllowed:true});await Promise.all([a,b,c]);
 assert.equal(rendered.length,1,'old receipt must not hide new phase');
 const d=loadBrowserLogin();assert.equal(calls.length,3);
 calls[2].resolve({phase:'qr-waiting',operationAllowed:true,qr:'data:image/png;base64,fixture'});await Promise.all([restart,d]);
 assert.equal(rendered.at(-1).phase,'qr-waiting');
});

test('QR POST acknowledgement is replaced by actual lock failure from status, not successful completion',async()=>{
 const start=js.indexOf('  const loadBrowserLogin=async()=>{'),end=js.indexOf("  for(const prefix of ['fs','polling']){",start);const messages=[];const calls=[];
 const {browserLoginAction}=runInNewContext('let browserLoginRead=0,browserLoginLoad=null,browserLoginActionPending=false;\n'+js.slice(start,end)+'\n({browserLoginAction})',{request:async(path)=>{calls.push(path);return path.endsWith('start-qr')?{phase:'opening-qr',operationAllowed:true}:{phase:'error',reason:'profile-lock-or-already-exists'}},renderBrowserLogin:()=>{},message:(text,bad)=>messages.push({text,bad}),wizardMounted:null,mobileViewOnly:false,$:()=>({addEventListener(){}})});
 await browserLoginAction('start-qr');assert.equal(calls.length,2);assert.equal(messages.at(-1).bad,true);assert.match(messages.at(-1).text,/资料锁阻止/)
});


test('browser login failure renders the actual operation and historical verification without claiming current push',()=>{
  const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,replaceChildren(){},append(){},removeAttribute(){}});return elements.get(id)};
  const start=js.indexOf('  const renderBrowserLogin=(state)=>{'),end=js.indexOf('  const loadBrowserLogin=',start);
  const render=runInNewContext(js.slice(start,end)+'\nrenderBrowserLogin',{$,mobileViewOnly:false,browserLoginActionPending:false,formatLocalTime:v=>v,node:()=>({})});
  const state={phase:'error',operation:'receive',reason:'browser-start-failed',busy:false,profileSaved:true,available:true,operationAllowed:true,browserRuntime:{available:true},diagnostics:{identity:'unverified',phase:'http',lastIdentityVerifiedAt:123456}};
  render(state);for(const prefix of ['fs','polling']){assert.match($(prefix+'-browser-login-state').textContent,/实时接收启动或运行失败/);assert.match($(prefix+'-browser-login-detail').textContent,/本次运行曾通过身份核验/);assert.match($(prefix+'-browser-login-detail').textContent,/不代表当前会话或连接仍有效/);assert.match($(prefix+'-browser-login-detail').textContent,/尚未确认 WebSocket 连接/);assert.equal($(prefix+'-browser-login-verify').disabled,false)}
  render({...state,operation:'verify'});for(const prefix of ['fs','polling'])assert.match($(prefix+'-browser-login-state').textContent,/已保存会话核验未完成/);
  render({...state,operation:'qr',reason:'browser-close-failed-after-qr',diagnostics:{identity:'unverified',phase:'http'}});for(const prefix of ['fs','polling']){assert.match($(prefix+'-browser-login-state').textContent,/扫码流程结束 · 浏览器退出未完成/);assert.match($(prefix+'-browser-login-detail').textContent,/尚未核验身份/);assert.doesNotMatch($(prefix+'-browser-login-detail').textContent,/本次运行曾通过身份核验/)}
});


test('both browser entrypoints distinguish current assisted DM proof from waiting HTTP compensation',()=>{
  const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,replaceChildren(){},append(){},removeAttribute(){}});return elements.get(id)};
  const start=js.indexOf('  const renderBrowserLogin=(state)=>{'),end=js.indexOf('  const loadBrowserLogin=',start);
  const render=runInNewContext(js.slice(start,end)+'\nrenderBrowserLogin',{$,mobileViewOnly:false,browserLoginActionPending:false,formatLocalTime:v=>v,node:()=>({})});
  const state={phase:'receive-starting',busy:true,available:true,operationAllowed:true,browserRuntime:{available:true},diagnostics:{identity:'verified',connection:'receiving',phase:'http',dmBaseline:false,socialBaseline:true,dmBaselineWait:'waiting-http-baseline'}};
  render(state);for(const prefix of ['fs','polling']){assert.match($(prefix+'-browser-login-state').textContent,/WebSocket 已连接 · 分通道待交接/);assert.match($(prefix+'-browser-login-detail').textContent,/私信待现有 HTTP 计数核验，互动就绪/)}
  render({...state,phase:'receiving',productionConnected:true,diagnostics:{...state.diagnostics,phase:'push',dmBaseline:true,dmBaselineSource:'http-assisted',dmBaselineWait:null}});
  for(const prefix of ['fs','polling']){assert.equal($(prefix+'-browser-login-state').textContent,'实时接收已连接');assert.match($(prefix+'-browser-login-detail').textContent,/私信就绪（本次连接内 HTTP 核验 \+ 官方通知提示），互动就绪/);assert.doesNotMatch($(prefix+'-browser-login-detail').textContent,/等待计数核验/)}
  render({...state,phase:'receiving',productionConnected:true,diagnostics:{...state.diagnostics,phase:'push',dmBaseline:true,socialBaseline:false,socialBaselineSource:'http-assisted'}});for(const prefix of ['fs','polling'])assert.match($(prefix+'-browser-login-detail').textContent,/互动就绪（本次连接内 HTTP 核验 \+ 官方通知提示）/);
  render({...state,diagnostics:{...state.diagnostics,dmBaseline:true,socialBaseline:false,socialBaselineWait:'waiting-http-baseline'}});for(const prefix of ['fs','polling'])assert.match($(prefix+'-browser-login-detail').textContent,/互动待现有 HTTP 计数核验/);
  render(state);for(const prefix of ['fs','polling'])assert.match($(prefix+'-browser-login-state').textContent,/分通道待交接/);
});

test('both receive evidence panels distinguish local reused deferrals from completed browser loads',()=>{
 const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,children:[],replaceChildren(){this.children=[]},append(x){this.children.push(x)},removeAttribute(){}});return elements.get(id)};
 const start=js.indexOf('  const renderBrowserLogin=(state)=>{'),end=js.indexOf('  const loadBrowserLogin=',start);
 const render=runInNewContext(js.slice(start,end)+'\nrenderBrowserLogin',{$,mobileViewOnly:false,browserLoginActionPending:false,formatLocalTime:v=>v,node:(_tag,text)=>text});
 render({phase:'receiving',productionConnected:true,diagnostics:{identity:'verified',connection:'receiving',phase:'push',browserReads:{'dm-list':{admitted:1,deferred:270,reusedDeferral:269,completed:1,failed:0},'browser-ack-sessions':{admitted:1,deferred:0,reusedDeferral:0,completed:1,failed:0,suppressedAck:13}}}});
 for(const prefix of ['fs','polling'])assert.match($(prefix+'-browser-login-evidence').children.join('\n'),/浏览器私信列表：派发 1 · 本地延期 270（复用间隔保护 269） · 网络加载完成 1 · 网络加载失败 0/);
 for(const prefix of ['fs','polling'])assert.match($(prefix+'-browser-login-evidence').children.join('\n'),/浏览器已读状态同步（ack_sessions）：派发 1 · 本地延期 0（复用间隔保护 0） · 网络加载完成 1 · 网络加载失败 0 · 后台接收取消已读同步 13/);
 render({phase:'error'});for(const prefix of ['fs','polling'])assert.equal($(prefix+'-browser-login-evidence').children.length,0)
});

test('plugin status displays startup source fingerprint, optional metadata and sample time without claiming a commit when absent',()=>{
 const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},style:{},hidden:false,replaceChildren(){},append(){},removeAttribute(){}});return elements.get(id)};
 const start=js.indexOf('  const pluginText='),end=js.indexOf('  const refreshPluginStatus=',start);
 const render=runInNewContext(js.slice(start,end)+'\nrenderPluginStatus',{$,formatLocalTime:v=>String(v),node:()=>({})});
 render({pluginBuild:{version:'2.8.6-dev.14',fingerprint:'a'.repeat(64),gitHead:null,observedAt:1800000000000}});
 assert.match($('plugin-build').textContent,/启动时接收核心源码 SHA-256：a{64}/);assert.match($('plugin-build').textContent,/Git Commit：未提供/);
 render(null);assert.doesNotMatch($('plugin-build').textContent,/a{64}/)
});


test('both receive panels show persisted platform restriction separately from current budget and disable login operations',()=>{
 const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,replaceChildren(){},append(){},removeAttribute(){}});return elements.get(id)};
 const start=js.indexOf('  const renderBrowserLogin=(state)=>{'),end=js.indexOf('  const loadBrowserLogin=',start);
 const render=runInNewContext(js.slice(start,end)+'\nrenderBrowserLogin',{$,mobileViewOnly:false,browserLoginActionPending:false,formatLocalTime:v=>v,node:()=>({})});
 render({phase:'refused',available:true,operationAllowed:true,profileSaved:true,browserRuntime:{available:true},diagnostics:{phase:'blocked',receiveRestriction:{restored:true,at:null,detail:null},readProtection:{blocked:false}}});
 for(const prefix of ['fs','polling']){assert.match($(prefix+'-browser-login-state').textContent,/历史平台拒绝/);assert.match($(prefix+'-browser-login-detail').textContent,/并非本次重新检测失败/);assert.match($(prefix+'-browser-login-detail').textContent,/原拒绝时间未知/);assert.match($(prefix+'-browser-login-detail').textContent,/独立保护/);assert.doesNotMatch($(prefix+'-browser-login-detail').textContent,/核验成功后自动接收/);assert.equal($(prefix+'-browser-login-start').disabled,true);assert.equal($(prefix+'-browser-login-verify').disabled,true)}
});


test('both receive panels offer only explicit confirmed recovery controls when backend authorizes them',()=>{
 const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,replaceChildren(){},append(){},removeAttribute(){}});return elements.get(id)};
 const start=js.indexOf('  const renderBrowserLogin=(state)=>{'),end=js.indexOf('  const loadBrowserLogin=',start);
 const render=runInNewContext(js.slice(start,end)+'\nrenderBrowserLogin',{$,mobileViewOnly:false,browserLoginActionPending:false,formatLocalTime:v=>v,node:()=>({})});
 const base={phase:'refused',available:true,operationAllowed:true,profileSaved:true,recoveryAvailable:true,recoveryId:'fixture',browserRuntime:{available:true},diagnostics:{phase:'blocked',receiveRestriction:{restored:true,at:null,detail:null},readProtection:{blocked:false}}};
 for(const state of [base,{...base,profileSaved:false},{...base,operationAllowed:false},{...base,recoveryAvailable:false}]){render(state);for(const prefix of ['fs','polling']){const qr=$(prefix+'-browser-login-start'),verify=$(prefix+'-browser-login-verify');assert.match(qr.textContent,/恢复核验/);assert.match(verify.textContent,/恢复核验/);assert.equal(qr.dataset.recoveryId,'fixture');assert.equal(qr.disabled,!state.operationAllowed||!state.recoveryAvailable);assert.equal(verify.disabled,!state.profileSaved||!state.operationAllowed||!state.recoveryAvailable);assert.equal($(prefix+'-browser-login-window').disabled,true)}}
 render({...base,phase:'receive-starting',busy:true,recovering:true,recoveryAvailable:false});for(const prefix of ['fs','polling']){assert.match($(prefix+'-browser-login-state').textContent,/原读取保护仍生效/);assert.equal($(prefix+'-browser-login-verify').disabled,true)}
});

test('both browser entrypoints show the actual fallback retry time without claiming current push',()=>{
  const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,replaceChildren(){},append(){},removeAttribute(){}});return elements.get(id)};
  const start=js.indexOf('  const renderBrowserLogin=(state)=>{'),end=js.indexOf('  const loadBrowserLogin=',start);
  const render=runInNewContext(js.slice(start,end)+'\nrenderBrowserLogin',{$,mobileViewOnly:false,browserLoginActionPending:false,formatLocalTime:v=>v,node:()=>({})});
  const state={phase:'error',operation:'receive',reason:'browser-command-timeout',profileSaved:true,available:true,diagnostics:{identity:'unverified',phase:'http',retryState:'hourly-wait',retryAt:1800003600000}};
  render(state);for(const prefix of ['fs','polling']){assert.match($(prefix+'-browser-login-detail').textContent,/每小时尝试一次 WebSocket/);assert.match($(prefix+'-browser-login-detail').textContent,/下次检查/);assert.doesNotMatch($(prefix+'-browser-login-state').textContent,/已连接/)}
  render({...state,phase:'refused',diagnostics:{...state.diagnostics,phase:'blocked'}});for(const prefix of ['fs','polling'])assert.doesNotMatch($(prefix+'-browser-login-detail').textContent,/下次检查/)
});
