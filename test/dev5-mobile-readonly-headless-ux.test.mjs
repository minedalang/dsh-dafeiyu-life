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
test('宿主状态机：检测 → 验证，未验证不能显示完成',()=>{
  const app=journey()
  app.fn([])
  assert.equal(app.$('headless-journey').dataset.stage,'source')
  app.fn([{id:'p',models:['m'],synced:false,verifiedModels:[]}])
  assert.equal(app.$('headless-journey').dataset.stage,'verify')
  assert.match(app.$('headless-next-title').textContent,/验证宿主模型/)
  assert.notEqual(app.$('headless-stage-verify').dataset.state,'done')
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
  const base=journey(false,true);base.fn([{id:'p',models:['m'],synced:true,verifiedModels:['m']}]);assert.match(base.$('headless-next-description').textContent,/宿主真实文字验证记录/);assert.doesNotMatch(base.$('headless-next-description').textContent,/图片/)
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
  assert.match(js,/if\(mobileViewOnly&&body!==undefined\)throw Error\(mobileDesktopHint\)/)
})

function makeRequest({status,body=null,mobileViewOnly=true}={}){
  const start=js.indexOf('  const request=async(path,body,{background=false,pageScope=null,transport=false}={})=>{')
  const end=js.indexOf('  // A save assistant for the EXISTING',start)
  assert.ok(start>=0&&end>start)
  const fetches=[]
  const request=runInNewContext(js.slice(start,end)+'\nrequest',{
    API:'/api/bili-duty',guidePreview:false,mobileViewOnly,mobileDesktopHint:'此项需要在电脑端完成',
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


test('mobile sticky return and tabs share the reported safe area; scroll offset includes actual sticky top',()=>{
  const block=html.slice(html.lastIndexOf('/* Keep both sticky navigation rows'))
  assert.match(block,/--management-safe-top:env\(safe-area-inset-top,0px\)/)
  assert.match(block,/\.manage-return-bar\{top:var\(--management-safe-top\)\}/)
  assert.match(block,/html\[data-pocket\] #management-shell\{padding-top:var\(--management-safe-top,env\(safe-area-inset-top,0px\)\)\}/)
  assert.match(block,/\.manage-return-bar:not\(\[hidden\]\)~\.tabs\{top:calc\(56px \+ var\(--management-safe-top\)\)\}/)
  assert.match(js,/nav\.getBoundingClientRect\(\)\.height\+Math\.max\(0,parseFloat\(getComputedStyle\(nav\)\.top\)\|\|0\)/)
})

test('plugin status displays startup source fingerprint, optional metadata and sample time without claiming a commit when absent',()=>{
 const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},style:{},hidden:false,replaceChildren(){},append(){},removeAttribute(){}});return elements.get(id)};
 const start=js.indexOf('  const pluginText='),end=js.indexOf('  const refreshPluginStatus=',start);
 const render=runInNewContext(js.slice(start,end)+'\nrenderPluginStatus',{$,formatLocalTime:v=>String(v),node:()=>({})});
 render({pluginBuild:{version:'2.8.6-dev.14',fingerprint:'a'.repeat(64),gitHead:null,observedAt:1800000000000}});
 assert.match($('plugin-build').textContent,/启动时接收核心源码 SHA-256：a{64}/);assert.match($('plugin-build').textContent,/Git Commit：未提供/);
 render(null);assert.doesNotMatch($('plugin-build').textContent,/a{64}/)
});


