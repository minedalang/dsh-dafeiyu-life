import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createFirstStart} from '../lib/first-start.mjs'
import {recommendFirstLifeSetup} from '../lib/quick-setup-options.mjs'
import {createHostSessionIntegration,createAutomaticSessionScope,SESSION_INTEGRATION_FILE} from '../lib/session-integration-policy.mjs'
import {apply} from '../index.js'
import {createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'

test('新用户和老用户第一次都必须看到欢迎引导；只验证凭据不能自动跳过',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-firststart-'))
 try{
  let verified=false
  const credential=join(home,'bili_credential.json'),hostVerification=()=>({available:true,verified})
  const gate=createFirstStart({stateDir:home,credentialPath:credential,hostVerification})
  assert.equal(gate.status().welcomeSeen,false)
  assert.equal(gate.status().completed,false)
  assert.equal(gate.status().requiredReady,false)
  assert.throws(()=>gate.complete([]),/不能跳过/)
  // Old user with an existing credential remains unverified until a live MCP check.
  writeFileSync(credential,'{"existing-user":"preserve"}')
  assert.equal(gate.status().hasCredential,true)
  assert.equal(gate.status().biliVerified,false)
  assert.equal(readFileSync(credential,'utf8'),'\u007b"existing-user":"preserve"}')
  gate.markWelcome();assert.equal(gate.status().welcomeSeen,true)
  gate.verifyBili();assert.equal(gate.status().biliVerified,true)
  verified=true
  assert.equal(gate.status().requiredReady,true)
  assert.equal(gate.status().completed,false)
  assert.match(gate.message(),/确认完成/)
  gate.complete(['main-session','life-memory'])
  assert.equal(gate.status().completed,true)
  assert.deepEqual(gate.status().skipped,['main-session','life-memory'])
  assert.throws(()=>gate.complete(['headless']),/未知/)
  // Changing credentials invalidates the local check without deleting existing data.
  writeFileSync(credential,'new-credential')
  assert.equal(gate.status().completed,false)
  gate.verifyBili()
  assert.equal(gate.status().completed,true)
  verified=false;assert.equal(gate.status().completed,false)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('服务端初始状态禁止业务 API，保留管理页面、状态、扫码及安全检查',async(t)=>{
 const loginRequests=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const parsed=new URL(url)
  assert.equal(parsed.origin,'https://passport.bilibili.com')
  assert.equal(parsed.pathname,'/x/passport-login/web/qrcode/poll')
  assert.equal(parsed.searchParams.get('qrcode_key'),'fake')
  assert.equal(options.redirect,'manual')
  loginRequests.push(parsed.pathname)
  return new Response(JSON.stringify({data:{code:86101}}),{headers:{'content-type':'application/json'}})
 })
 const home=mkdtempSync(join(tmpdir(),'fish-firststart-http-'))
 let handler,stopBridge
 try{
  const messages=[],archived=[],agents=[{id:'session-native-test',status:'idle',session:{id:'session-native-test',seq:1,header:{id:'session-native-test',createdAt:1780000000000,isSeeded:false},inheritedEventCount:0},followup:async m=>messages.push(m),inject:async m=>messages.push(m)}];const ws={id:'default-workspace',title:'默认工作区',sessionIds:['session-native-test']};const registry={list:()=>[ws],archivedSessionIds:archived}
  let maintenanceTick,measured=0,compacted=0,tokens=99000,measureOverride
  const meter={measure(s){assert.equal(s,agents[0].session);measured++;return measureOverride?measureOverride():{totalTokens:tokens}}}
  const native={async compactNow(a){assert.equal(a,agents[0]);compacted++;a.session.seq++;tokens=29000;return {summary:'fixture-native'}}}
  // The current history proof requires a real bound identity, event subscription,
  // and a contiguous, typed raw interval, not just an arbitrary sequence number.
  const listeners=new Set(),rawEvents=[]
  const appendContext=()=>{const session=agents[0].session,seq=session.seq++;const event={seq,time:1780000000000+seq,type:'user/message',surfaceOp:'append',data:{id:'context-'+seq,role:'user',source:{kind:'time-context'},content:[{type:'text',text:'fixture clock'}]}};rawEvents.push(event);for(const fn of listeners)fn(session,event)}
  let historyProbes=0;const history={events:async(req,signal)=>{historyProbes++;assert.equal(req.address.sessionId,'session-native-test');assert.equal(signal.aborted,false);return {cursor:req.throughSeq,hasMore:false,records:rawEvents.filter(e=>e.seq<req.beforeSeq&&e.seq<=req.throughSeq).map(event=>({type:'event',event}))}}};
  const ctx={on:(name,fn)=>{if(name==='session/event'){listeners.add(fn);return ()=>listeners.delete(fn)}return ()=>{}},get:k=>k==='sessionController'?history:k==='dshHomePath'?(...p)=>join(home,...p):k==='workspaceRegistry'?registry:k==='tokenMeter'?meter:k==='compaction'?native:undefined,agents:{list:()=>agents},
    logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:(f,label)=>{const stop=f();if(label==='bili-duty: 主 Session 记忆桥')stopBridge=stop;return stop},settings:{describe(){return []}}}
  const originalInterval=globalThis.setInterval
  globalThis.setInterval=(fn,ms,...args)=>{if(ms===15000){assert.equal(maintenanceTick,undefined);maintenanceTick=fn}return originalInterval(fn,ms,...args)}
  try{apply(ctx,{})}finally{globalThis.setInterval=originalInterval}
  assert.equal(typeof maintenanceTick,'function')
  const tick=async()=>{maintenanceTick();await new Promise(resolve=>setImmediate(resolve))}
  const call=async(method,path,body,origin='http://127.0.0.1:8011',remoteAddress)=>{
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
    req.method=method;req.url='/api/bili-duty/'+path;req.headers={host:'127.0.0.1:8011',origin};if(remoteAddress)req.socket={remoteAddress}
    let status=200,payload='',headers={}
    await handler(req,{writeHead(x,h){status=x;headers=h||{}},end(x){payload=String(x||'')}})
    return {status,payload,headers,json:()=>JSON.parse(payload)}
  }
  const state=await call('GET','onboarding/status')
  assert.equal(state.status,200);assert.equal(state.json().requiredReady,false)
  const firstLife=(await call('GET','onboarding/quick/options')).json();assert.equal(firstLife.recommendLife,true);assert.equal(firstLife.life.mode,'off')
  assert.equal(state.json().lifeSetupPending,true)
  // Re-creating the actual gate after the mandatory restart must retain the recommendation.
  assert.equal(createFirstStart({stateDir:join(home,'bili-duty'),credentialPath:join(home,'bili-duty','bili_credential.json'),hostVerification:()=>({available:true,verified:false})}).status().lifeSetupPending,true)
  assert.equal(state.json().localMemoryReady,true);assert.equal(state.json().capabilities.active.platform,true);assert.equal(state.json().capabilities.active.autonomous,true)
  assert.equal((await call('POST','main-session/memory/add',{text:'主人正在验证独立记忆',importance:.8})).status,200)
  const unbound=await call('POST','onboarding/bili/verify',{})
  assert.equal(unbound.status,400);assert.match(unbound.json().error,/冻结/)
  assert.equal((await call('GET','onboarding/status')).json().biliVerified,false)
  const stateDir=join(home,'bili-duty')
  writeFileSync(join(stateDir,'bili_credential.json'),JSON.stringify({dedeuserid:'10001',sessdata:'fixture',bili_jct:'fixture'}))
  const mismatch=await call('POST','onboarding/bili/verify',{})
  assert.equal(mismatch.status,400);assert.match(mismatch.json().error,/uid-mismatch/)
  assert.equal((await call('GET','onboarding/status')).json().biliVerified,false)
  rmSync(join(stateDir,'bili_credential.json'))
  assert.equal((await call('GET','manage')).status,200)
  assert.equal((await call('GET','manage.js')).status,200)
  const guide=await call('GET','go-management-guide.jpg');assert.equal(guide.status,200);assert.equal(guide.headers['content-type'],'image/jpeg');assert.ok(guide.payload.length>1000)
  assert.equal((await call('GET','status')).status,200)
  const receive=await call('GET','account/notification-receive/status');assert.equal(receive.status,200);assert.equal(receive.json().receiveSource,'native');assert.equal(receive.json().nativeReceive.connected,false)
  const login=await call('POST','login/poll',{key:'fake'})
  assert.equal(login.status,200)
  assert.deepEqual(login.json(),{ok:true,state:'waiting',code:86101,message:''})
  assert.deepEqual(loginRequests,['/x/passport-login/web/qrcode/poll'])
  // Config-only setup route is allowed before unlock. Executing anything
  // from the target Session is still disallowed (no early business actions).
  const mainSetup=await call('GET','main-session')
  assert.equal(mainSetup.status,200)
  assert.equal(typeof mainSetup.json().config,'object')
  const sessionDirectory=await call('GET','main-session?directory=1');assert.equal(sessionDirectory.status,200);assert.equal(sessionDirectory.json().nativeBindingAvailable,true)
  assert.equal(sessionDirectory.json().directoryProtocol,4);assert.equal(sessionDirectory.json().history,undefined);assert.equal(sessionDirectory.json().config,undefined)
  const alias=await call('GET','main-session/sessions');assert.deepEqual(alias.json(),sessionDirectory.json())
  assert.deepEqual(sessionDirectory.json().compaction,{enabled:true,threshold:100000,phase:'unbound',tokens:null,lastAttemptAt:null,meterAvailable:null,compactionAvailable:null})
  const runtime=sessionDirectory.json().compactionRuntime;assert.equal(runtime.protocol,2);assert.equal(runtime.version,JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version);assert.ok(runtime.instance)
  assert.deepEqual(mainSetup.json().compactionRuntime,runtime);assert.deepEqual(mainSetup.json().compaction,sessionDirectory.json().compaction)
  for(const response of [mainSetup,sessionDirectory,alias])assert.equal(response.headers['cache-control'],'no-store')
  assert.equal((await call('GET','main-session?directory=1',undefined,'https://outside.invalid')).status,403)
  assert.equal((await call('POST','main-session/bind',{})).status,400)
  const bindBody={confirm:'BIND_EXISTING_MAIN_SESSION',sessionId:'session-native-test',expectedId:''}
  assert.equal((await call('POST','main-session/bind',bindBody,'https://outside.invalid')).status,403)
  assert.equal((await call('POST','main-session/bind',{...bindBody,sessionId:'unknown'})).status,409)
  const bound=await call('POST','main-session/bind',bindBody);assert.equal(bound.status,200);assert.equal(bound.json().selectedId,'native-test')
  assert.deepEqual(messages,[]);assert.equal((await call('GET','main-session')).json().config.id,'native-test')
  const configFile=join(stateDir,'config.json'),savedConfig=readFileSync(configFile)
  const setMaster=value=>writeFileSync(configFile,JSON.stringify({...JSON.parse(savedConfig),masterEnabled:value,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true}))
  const memoryFile=join(stateDir,'long-term-memory','dafeiyu.json'),memoryBefore=readFileSync(memoryFile)
  try{
    setMaster(true);await tick();assert.deepEqual([measured,compacted],[1,0])
    tokens=150000;appendContext()
    // The timer must respect the saved switch even without any HTTP poll.
    setMaster(false);await tick();assert.deepEqual([measured,compacted],[1,0])
    assert.equal((await call('GET','main-session')).json().compaction.phase,'paused')
    let resolveMeasure;measureOverride=()=>new Promise(resolve=>{resolveMeasure=resolve})
    setMaster(true);await tick();assert.equal(typeof resolveMeasure,'function')
    setMaster(false);resolveMeasure({totalTokens:150000});await new Promise(resolve=>setImmediate(resolve))
    assert.deepEqual([measured,compacted],[2,0]);measureOverride=undefined
    setMaster(true);agents[0].status='running';await tick();assert.deepEqual([measured,compacted],[2,0]);agents[0].status='idle'
    const migrationFile=join(stateDir,'.dafeiyu-domain-migration-job-v1.json')
    writeFileSync(migrationFile,JSON.stringify({schema:1,id:'fixture',domain:'model',status:'waiting'}))
    try{await tick();assert.deepEqual([measured,compacted],[2,0])}finally{rmSync(migrationFile)}
    const restoreFile=stateDir+'.portable-disaster-request.json'
    writeFileSync(restoreFile,JSON.stringify({version:1,id:'11111111-1111-1111-1111-111111111111',currentCharacterId:'22222222-2222-2222-2222-222222222222',parentPid:process.pid,status:'waiting'}))
    try{await tick();assert.deepEqual([measured,compacted],[2,0])}finally{rmSync(restoreFile)}
    writeFileSync(configFile,'invalid JSON');await tick();assert.deepEqual([measured,compacted],[2,0])
    setMaster(true);await tick();assert.deepEqual([measured,compacted],[4,1]);assert.equal(historyProbes,1);assert.equal((await call('GET','onboarding/status')).json().capabilities.active.automaticMemory,true)
    assert.equal((await call('GET','main-session')).json().compaction.phase,'settled')
    await tick();assert.deepEqual([measured,compacted],[4,1]);assert.deepEqual(messages,[])
    assert.deepEqual(readFileSync(memoryFile),memoryBefore,'宿主压缩不应改写独立长期记忆')
  }finally{writeFileSync(configFile,savedConfig)}
  assert.equal((await call('POST','main-session/bind',bindBody)).status,409)
  assert.equal((await call('POST','main-session/create',{confirm:'CREATE_AND_BIND_MAIN_SESSION',expectedId:'native-test'})).status,423)
  assert.equal((await call('GET','main-session/navigation')).status,423)
  archived.push('session-native-test');const afterArchive=(await call('GET','main-session?directory=1')).json();assert.equal(afterArchive.targetArchived,true);assert.equal(afterArchive.targetLive,false);assert.deepEqual(afterArchive.sessions,[])
  assert.equal((await call('POST','main-session/bind',{...bindBody,expectedId:'native-test'})).status,409)
  const sessionTest=await call('POST','main-session/test',{})
  assert.equal(sessionTest.status,423)
  const sessionSave=await call('POST','config',{mainSessionBridgeEnabled:false,mainSessionAutoSync:false})
  assert.equal(sessionSave.status,200)
  const contactSave=await call('POST','config',{ownerContactPreset:'custom',ownerContactCooldownMinutes:1,ownerContactDailyLimit:0})
  assert.equal(contactSave.status,200);assert.equal(contactSave.json().localVerified,true)
  assert.equal(contactSave.json().config.ownerContactCooldownMinutes,1);assert.equal(contactSave.json().config.ownerContactDailyLimit,0)
  const contactDisk=JSON.parse(readFileSync(configFile,'utf8'));assert.equal(contactDisk.ownerContactCooldownMinutes,1);assert.equal(contactDisk.ownerContactDailyLimit,0)
  for(const body of [{ownerContactCooldownMinutes:0},{ownerContactDailyLimit:-1},{ownerContactDailyLimit:false}])assert.notEqual((await call('POST','config',body)).status,200)
  for(const value of [null,'']){await call('POST','config',{ownerContactDailyLimit:value});assert.equal(JSON.parse(readFileSync(configFile,'utf8')).ownerContactDailyLimit,0)}
  assert.equal(JSON.parse(readFileSync(configFile,'utf8')).ownerContactDailyLimit,0)
  for(const [preset,cooldown,daily,silence] of [['quiet',90,0,60],['natural',30,0,20],['lively',15,0,10]]){
    const saved=await call('POST','config',{ownerContactPreset:preset,ownerSpontaneousChatEnabled:false})
    assert.equal(saved.status,200,saved.payload);assert.equal(saved.json().localVerified,true)
    for(const target of [saved.json().config,JSON.parse(readFileSync(configFile,'utf8'))]){
      assert.deepEqual([target.ownerContactPreset,target.ownerContactStartHour,target.ownerContactEndHour,target.ownerContactCooldownMinutes,target.ownerContactDailyLimit,target.ownerContactSilenceMinutes,target.ownerSpontaneousChatEnabled],[preset,8,23,cooldown,daily,silence,false])
    }
  }
  const compactSave=await call('POST','config',{mainSessionAutoCompactEnabled:false,mainSessionAutoCompactTokens:64000})
  assert.equal(compactSave.status,200);assert.equal(compactSave.json().localVerified,true)
  assert.equal(compactSave.json().config.mainSessionAutoCompactTokens,64000)
  const compactState=(await call('GET','main-session?directory=1')).json().compaction
  assert.equal(compactState.enabled,false);assert.equal(compactState.threshold,64000);assert.equal(compactState.phase,'host-default')
  const forbidden=await call('GET','life-memory/status')
  assert.equal(forbidden.status,423)
  assert.match(forbidden.json().error,/快速设置/)
  const complete=await call('POST','onboarding/complete',{skipped:['life-memory']})
  assert.equal(complete.status,400)
  const welcome=await call('POST','onboarding/welcome',{})
  assert.equal(welcome.status,200);assert.equal(welcome.json().welcomeSeen,true)
 }finally{stopBridge?.();rmSync(home,{recursive:true,force:true})}
})

test('管理中心与 DSH 插件页都提供醒目 First Start 入口及强制状态',()=>{
 const page=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const client=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 assert.match(page,/data-tab="firststart"/)
 assert.match(page,/id="panel-firststart"/)
 assert.match(page,/id="fs-warning"/)
 assert.match(page,/检测已有登录/)
 assert.match(page,/<h3>文字模型验证/);assert.match(page,/验证文字连接/)
 assert.match(page,/id="quick-memory-section"/)
 assert.match(page,/id="quick-life-save"/)
 assert.match(page,/id="quick-dm-save"/)
 assert.match(page,/id="quick-share-save"/)
 assert.doesNotMatch(page,/id="quick-memory-enabled"/)
 assert.doesNotMatch(page,/id="quick-reflection-enabled"/)
 assert.match(js,/onboarding\/welcome/)
 assert.match(js,/onboarding\/bili\/verify/)
 assert.match(client,/onOpenManage\(setupTab,setupAnchor\)/)
})


test('基础设置后仍阻止 HTTP 业务，最终引导回执后才解锁（显式模拟已验证测试夹具）',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-firststart-unlocked-'))
 let handler,hostAvailable=true
 const requests=[];const llm={listProviders:()=>[{id:'fixture'}],listModels:()=>[{id:'fixture-model',input:['text']}],resolveModelInfo:async(provider,id)=>({provider,id}),async *stream(req){requests.push(req);yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}}}}
 try{
  const ctx={get:k=>k==='llm'?(hostAvailable?llm:null):k==='dshHomePath'?(...xs)=>join(home,...xs):undefined,
    logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}}
  apply(ctx,{pluginDefaultModelProvider:'fixture',pluginDefaultModelId:'fixture-model',pluginDefaultModelReasoningEffort:''})
  const stateDir=join(home,'bili-duty')
  const verifyReq=Readable.from([Buffer.from(JSON.stringify({provider:'fixture',model:'fixture-model',reasoningEffort:''}))]);verifyReq.method='POST';verifyReq.url='/api/bili-duty/headless-model/verify';verifyReq.headers={host:'127.0.0.1:8011',origin:'http://127.0.0.1:8011'}
  let verificationStatus,verificationBody;await handler(verifyReq,{writeHead(x){verificationStatus=x},end(x){verificationBody=String(x||'')}})
  assert.equal(verificationStatus,200,verificationBody);assert.equal(JSON.parse(verificationBody).ok,true);assert.equal(requests.length,1);assert.deepEqual(requests[0].tools,[])
  const saveReq=Readable.from([Buffer.from(JSON.stringify({pluginDefaultModelProvider:'fixture',pluginDefaultModelId:'fixture-model',pluginDefaultModelReasoningEffort:''}))]);saveReq.method='POST';saveReq.url='/api/bili-duty/config';saveReq.headers=verifyReq.headers
  let saveStatus,saveBody;await handler(saveReq,{writeHead(x){saveStatus=x},end(x){saveBody=String(x||'')}});assert.equal(saveStatus,200,saveBody)
  const credential=join(stateDir,'bili_credential.json');writeFileSync(credential,JSON.stringify({dedeuserid:'10001',sessdata:'local-fixture-session',bili_jct:'local-fixture-csrf'}))
  const gate=createFirstStart({stateDir,credentialPath:credential,hostVerification:()=>({available:true,verified:true})})
  gate.verifyBili();gate.markWelcome();gate.complete([])
  const readBusiness=async()=>{const req=Readable.from([]);req.method='GET';req.url='/api/bili-duty/life-memory/status';req.headers={host:'127.0.0.1:8011'}
    let status=0,payload='';await handler(req,{writeHead(x){status=x},end(x){payload=String(x||'')}});return {status,payload}}
  assert.equal(gate.isReady(),false);assert.equal((await readBusiness()).status,423)
  assert.throws(()=>gate.finishGuide({revision:6,confirm:'FINISH_GUIDE'},{semanticReady:false}),/语义回忆/)
  assert.equal((await readBusiness()).status,423)
  gate.finishGuide({revision:6,confirm:'FINISH_GUIDE'},{semanticReady:true})
  const {status,payload}=await readBusiness();assert.equal(status,200,payload);assert.notEqual(JSON.parse(payload).blocked,true)
  hostAvailable=false;assert.equal((await readBusiness()).status,423);hostAvailable=true;assert.equal((await readBusiness()).status,200)
  assert.equal(existsSync(join(stateDir,'headless-model-verified.json')),false);assert.equal(existsSync(join(home,'profiles','headless')),false)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('退役 Overlay 不再由生产创建；历史夹具保留原文件名与 YAML 修复安全断言',()=>{
 const server=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const sync=readFileSync(new URL('./fixtures/retired-headless/headless-model-sync.mjs',import.meta.url),'utf8')
 const security=readFileSync(new URL('./fixtures/retired-headless/headless-security.mjs',import.meta.url),'utf8')
 assert.doesNotMatch(server,/writeSecureHeadlessOverlay\(join\(stateDir,'headless-model-test-overlay\.yml'\)/)
 assert.doesNotMatch(server,/headless-provider-verify-overlay\.yml/)
 assert.match(security,/'model-test': 'headless-model-test-overlay\.yml'/)
 assert.match(sync,/if\(t\.rows\[index\]\.config == null\)/)
 assert.match(sync,/t\.rows\[index\]\.config\.providers == null/)
})


test('首次设置主 Session 入口不跳回欢迎页：允许配置但隐藏实际执行业务按钮',()=>{
  const page=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
  const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
  const server=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  assert.match(page, /id="fs-session-stage"[\s\S]*?id="fs-wizard-session"/)
  assert.match(js,/moveWizardControl\(\$\('main-session-id'\)\.closest/)
  assert.match(page, /id="fs-main-session-return"/)
  assert.match(page, /id="main-session-save"/)
  assert.match(js,/if\(!tabAvailable\(tab\)\)tab='firststart'/)
  assert.match(js,/if\(tab==='firststart'\)return true/)
  assert.match(js,/if\(\['home','models','life','reports','logs'\]\.includes\(tab\)\)return true/)
  assert.match(js,/const loadHome=async\(pageScope=null\)=>\{pageScope\?\.check\(\);\s*if\(platformSettingsUnavailable\(\)\)\{await loadMainSession\(\{setupOnly:true\},pageScope\);return;/)
  assert.match(js,/if\(setupOnly\)return;/)
  assert.match(page,/#panel-home\[data-setup-only="true"\] #main-session-test/)
  assert.match(server,/req\.method==='GET' && path==='\/api\/bili-duty\/main-session'/)
  assert.match(page,/id="quick-memory-section"/)
  assert.match(page,/id="quick-dm-save"/)
})


test('native settings account recovery reuses explicit same-origin endpoints without external browser',()=>{
 const client=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const block=client.slice(client.indexOf('const recoverAccount ='),client.indexOf('const onFavToday ='))
 assert.match(block,/jget\('\/account\/status'\)/)
 assert.match(block,/window\.confirm\([\s\S]*?jpost\('\/account\/confirm',\{uid:a\.pendingUid\}\)/)
 assert.match(block,/window\.confirm\([\s\S]*?jpost\('\/account\/resume',\{uid:a\.activeUid\}\)/)
 assert.match(block,/jpost\('\/onboarding\/bili\/verify',\{\}\)/)
 assert.doesNotMatch(block,/cookie|window\.open|\/open'|localStorage/i)
 assert.equal((client.match(/nativeAccountRecovery\(\)/g)||[]).length,1)
})


test('fresh install HTTP: staged scan, exact UID confirmation, restart, explicit review and online verification',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-fresh-account-http-'))
 const worker=fileURLToPath(new URL('./fixtures/first-start-restart-worker.mjs',import.meta.url))
 const lock=join(home,'bili-duty.instance.lock')
 const run=phase=>{
   const child=spawnSync(process.execPath,[worker,home,phase],{encoding:'utf8',windowsHide:true,timeout:30000})
   assert.ifError(child.error)
   assert.equal(child.status,0,phase+' child failed: '+child.stdout+'\n'+child.stderr)
   assert.equal(existsSync(lock),false,'normal disposal releases its own instance lock')
   const pid=Number(child.stdout.match(/fixture-host-pid:(\d+)/)?.[1]);assert.ok(Number.isSafeInteger(pid)&&pid>0);return pid
 }
 try{
   const firstPid=run('confirm')
   // Distinct real host processes still exercise the account restart boundary.
   // Normal disposal now releases the instance lock; crash recovery is tested separately.
   const nextPid=run('review')
   assert.notEqual(nextPid,firstPid)
 }finally{rmSync(home,{recursive:true,force:true})}
})


test('持久模式请求即时失效旧代际，只有退出旧宿主后的新进程才激活',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-integration-'))
 try{
  let alive=true
  const old=createHostSessionIntegration({dataDir:home,pid:1001,isPidAlive:()=>alive})
  const scope=createAutomaticSessionScope(old.getPolicy),prior=scope.capture()
  let release;const wait=new Promise(r=>release=r)
  const inFlight=scope.run(prior,async()=>{await wait;return scope.current()})
  assert.equal(scope.inFlight(),1)
  assert.throws(()=>old.requestMode({mode:'memory-foundation',expectedRevision:1,confirm:'REQUEST_SESSION_INTEGRATION_RESTART'}))
  assert.throws(()=>old.requestMode({mode:'memory-foundation',expectedRevision:0}))
  const request={mode:'memory-foundation',expectedRevision:0,confirm:'REQUEST_SESSION_INTEGRATION_RESTART'}
  assert.equal(old.requestMode(request).restartRequired,true)
  assert.equal(old.getPolicy().mode,'unavailable')
  release();assert.equal(await inFlight,false);assert.equal(scope.inFlight(),0)
  assert.equal(createHostSessionIntegration({dataDir:home,pid:1001,isPidAlive:()=>false}).getPolicy().mode,'unavailable')
  assert.equal(createHostSessionIntegration({dataDir:home,pid:1002,isPidAlive:()=>alive}).getPolicy().mode,'unavailable')
  alive=false
  const next=createHostSessionIntegration({dataDir:home,pid:1002,isPidAlive:()=>alive})
  assert.deepEqual(next.getPolicy(),{mode:'memory-foundation',revision:1})
  assert.equal(old.getPolicy().mode,'unavailable')
  assert.equal(next.requestMode({...request,mode:'autonomous-life',expectedRevision:1}).restartRequired,true)
  const restored=createHostSessionIntegration({dataDir:home,pid:1003,isPidAlive:()=>false})
  assert.deepEqual(restored.getPolicy(),{mode:'autonomous-life',revision:2})
  assert.equal(scope.isCurrent(prior),false)
  writeFileSync(join(home,SESSION_INTEGRATION_FILE),'broken')
  assert.equal(restored.getPolicy().mode,'unavailable')
  assert.equal(createHostSessionIntegration({dataDir:home}).getPolicy().mode,'unavailable')
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('真实宿主路由：无 B站凭证的记忆基座可写入及回忆，平台业务仍锁定',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-foundation-http-'))
 let handler;const requests=[]
 const llm={listProviders:()=>[{id:'claude'}],async *stream(req){requests.push(req);if(req.messages[0].content[0].text.includes('DAFEIYU_MODEL_TEST_OK')){yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}};return}const rows=JSON.parse(req.messages[0].content[0].text.split('<memory_index>')[1].split('</memory_index>')[0]);yield {type:'text-delta',text:JSON.stringify({memory_ids:[rows[0].id],confidence:.9})};yield {type:'finish',reason:{kind:'stop'}}}}
 try{
  const stateDir=join(home,'bili-duty');mkdirSync(stateDir,{recursive:true})
  writeFileSync(join(stateDir,SESSION_INTEGRATION_FILE),JSON.stringify({version:2,capabilities:{platform:false,autonomous:false,persona:false,automaticMemory:true,bridge:false},revision:1,pending:null}))
  const ctx={get:k=>k==='llm'?new Proxy(llm,{}):k==='dshHomePath'?(...xs)=>join(home,...xs):undefined,
    logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}}
  apply(ctx,{mainSessionMemorySemanticEnabled:true,mainSessionMemoryModelProvider:'claude',mainSessionMemoryModelId:'claude-haiku-5-5'})
  const call=async(method,path,body,origin='http://127.0.0.1:8011')=>{
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=method;req.url='/api/bili-duty/'+path;req.headers={host:'127.0.0.1:8011',origin}
    let status=200,payload='';await handler(req,{writeHead(x){status=x},end(x){payload=String(x||'')}})
    return {status,json:()=>JSON.parse(payload)}
  }
  assert.equal((await call('POST','config',{mainSessionMemorySemanticEnabled:true,mainSessionMemoryModelProvider:'claude',mainSessionMemoryModelId:'claude-haiku-5-5'})).status,200)
  const state=(await call('GET','onboarding/status')).json()
  assert.equal(state.memoryFoundationReady,true);assert.equal(state.requiredReady,false);assert.equal(state.localMemoryReady,true);assert.equal(state.platformReady,false)
  assert.equal((await call('POST','login/start',{})).status,423)
  assert.equal((await call('POST','onboarding/complete',{})).status,423,'platform completion cannot be used for local guide')
  assert.equal((await call('GET','life-memory/status')).status,423)
  const localSave=await call('POST','config',{mainSessionBridgeEnabled:false,mainSessionAutoSync:false});assert.equal(localSave.status,200);assert.equal(localSave.json().config.mainSessionMemorySemanticEnabled,true);assert.equal(localSave.json().config.mainSessionBridgeEnabled,false);assert.equal(localSave.json().config.mainSessionAutoSync,false)

  assert.equal((await call('POST','main-session/memory/add',{text:'主人正在研究珍珠贝母工艺',importance:.8})).status,200)
  const recalled=await call('POST','main-session/memory/recall',{query:'珍珠贝母'})
  assert.equal(recalled.status,200);assert.match(recalled.json().context,/珍珠贝母/)
  const garden=await call('GET','main-session/memory/garden');assert.equal(garden.status,200);assert.match(JSON.stringify(garden.json().rows),/珍珠贝母/)
  const neural=await call('GET','main-session/memory/neural');assert.equal(neural.status,200);assert.equal(neural.json().sourceCounts.recallableEpisodes,0);assert.match(JSON.stringify(neural.json().nodes),/珍珠贝母/)
  assert.equal((await call('GET','main-session/memory/neural/deep')).status,423)
  assert.equal(state.standaloneMemoryModelReady,false)
  assert.equal(requests.length,0)
  const desktop=join(home,'profiles','desktop','cordis.patch.yml'),target=join(home,'profiles','headless','cordis.patch.yml')
  mkdirSync(join(home,'profiles','desktop'),{recursive:true});mkdirSync(join(home,'profiles','headless'),{recursive:true})
  writeFileSync(desktop,'- id: llm-pi-ai\n  config:\n    providers:\n      claude:\n        api: anthropic-messages\n        models: [{id: claude-haiku-5-5}]\n');writeFileSync(target,'[]\n')
  const fingerprint=createHash('sha256').update(JSON.stringify(['desktop',readFileSync(desktop,'utf8'),'',readFileSync(target,'utf8')])).digest('hex')
  writeFileSync(join(stateDir,'headless-model-verified.json'),JSON.stringify({version:1,verified:[{profile:'desktop',provider:'claude',model:'claude-haiku-5-5',fingerprint}]}))
  assert.equal((await call('GET','onboarding/status')).json().standaloneMemoryModelReady,false,'新宿主路径不能借用旧 CLI 凭证')
  const remote=await call('POST','main-session/memory/recall',{query:'远洋油轮'})
  assert.equal(remote.status,200);assert.equal(remote.json().usedModel,false);assert.equal(requests.length,0)
  assert.equal((await call('GET','life-memory/status')).status,423)
  const credential=JSON.stringify({dedeuserid:'10001',sessdata:'fixture-only',bili_jct:'fixture-only'});writeFileSync(join(stateDir,'bili_credential.json'),credential)
  writeFileSync(join(stateDir,'first-start-v1.json'),JSON.stringify({version:1,completed:true,biliCredentialHash:createHash('sha256').update(credential).digest('hex')}))
  const verified=(await call('GET','onboarding/status')).json();assert.equal(verified.requiredReady,false,'退役后旧 CLI 证明不能开启平台');assert.equal(verified.platformReady,false);assert.equal(verified.localMemoryReady,true)
  assert.equal(verified.standaloneMemoryModelReady,false,'旧平台引导回执不能授权原生独立记忆模型')
  const scoped=await call('GET','main-session/memory/neural');assert.equal(scoped.status,200);assert.equal(scoped.json().sourceCounts.recallableEpisodes,0);assert.equal(scoped.json().sourceCounts.learnedInterest,0);assert.equal(scoped.json().sourceCounts.verifiedPeople,0)
  assert.equal((await call('GET','main-session/memory/garden',undefined,'https://outside.invalid')).status,403)
  assert.equal((await call('POST','login/start',{})).status,423);assert.equal((await call('GET','life-memory/status')).status,423)
  rmSync(join(stateDir,'bili_credential.json'))
  writeFileSync(target,'# changed\n[]\n')
  assert.equal((await call('GET','onboarding/status')).json().standaloneMemoryModelReady,false)
  assert.equal((await call('POST','main-session/memory/recall',{query:'另一主题'})).json().usedModel,false);assert.equal(requests.length,0)
  rmSync(join(home,'profiles','headless'),{recursive:true,force:true})
  rmSync(join(stateDir,'headless-model-verified.json'))
  assert.equal((await call('POST','model-test',{task:'interaction'})).status,423)
  assert.equal((await call('POST','model-test',{task:'memory'},'https://outside.invalid')).status,403)
  assert.equal(requests.length,0)
  const probe=await call('POST','model-test',{task:'memory'})
  assert.equal(probe.status,200);assert.equal(probe.json().ok,true,JSON.stringify(probe.json()));assert.equal(probe.json().routeKind,'host')
  assert.equal(requests.length,1);assert.deepEqual(requests.at(-1).tools,[])
  assert.equal(JSON.parse(readFileSync(join(stateDir,'first-start-v1.json'),'utf8')).hostMemoryMigration,true)
  assert.equal((await call('GET','onboarding/status')).json().standaloneMemoryModelReady,true)
  const nextRecall=await call('POST','main-session/memory/recall',{query:'高山气象站'})
  assert.equal(nextRecall.json().reason,'semantic');assert.equal(requests.length,2)
  assert.equal((await call('POST','config',{mainSessionMemoryReasoningEffort:'high'})).status,200)
  assert.equal((await call('GET','onboarding/status')).json().standaloneMemoryModelReady,false)
  assert.equal((await call('POST','model-test',{task:'memory'})).json().ok,true)
  assert.equal(requests.at(-1).reasoningEffort,'high')
  const request={capabilities:{platform:true,autonomous:false,persona:false,automaticMemory:true,bridge:false},expectedRevision:1,confirm:'REQUEST_CAPABILITIES_RESTART'}
  assert.equal((await call('POST','onboarding/capabilities',request,'https://outside.invalid')).status,403)
  const next=await call('POST','onboarding/capabilities',request);assert.equal(next.status,200);assert.equal(next.json().restartRequired,true)
  assert.equal((await call('POST','main-session/memory/recall',{query:'珍珠贝母'})).status,423)
  assert.equal((await call('POST','login/start',{})).status,423)
  assert.equal((await call('GET','onboarding/status')).json().localMemoryReady,false)
  assert.equal((await call('GET','main-session/memory/garden')).status,423)
 }finally{rmSync(home,{recursive:true,force:true})}
})


test('独立能力代际：旧模式保守映射、待重启、关闭平台和过时代际',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-capability-'))
 try{
  writeFileSync(join(home,SESSION_INTEGRATION_FILE),JSON.stringify({version:1,mode:'memory-foundation',revision:4,pending:null}))
  let alive=true
  const old=createHostSessionIntegration({dataDir:home,pid:1001,isPidAlive:()=>alive})
  assert.deepEqual(old.getCapabilities(),{platform:true,autonomous:false,persona:false,automaticMemory:false,bridge:false})
  const capabilities={...old.getCapabilities(),platform:false,automaticMemory:true}
  const req={capabilities,expectedRevision:4,confirm:'REQUEST_CAPABILITIES_RESTART'}
  assert.throws(()=>old.requestCapabilities({...req,capabilities:{...capabilities,persona:'true'}}))
  assert.throws(()=>old.requestCapabilities({...req,expectedRevision:3}))
  assert.equal(old.requestCapabilities(req).restartRequired,true)
  assert.equal(old.getCapabilities(),null)
  assert.equal(createHostSessionIntegration({dataDir:home,pid:1002,isPidAlive:()=>alive}).getCapabilities(),null)
  alive=false
  const next=createHostSessionIntegration({dataDir:home,pid:1002,isPidAlive:()=>alive})
  assert.deepEqual(next.getCapabilities(),capabilities)
  assert.equal(next.getPolicy().revision,5)
  assert.equal(old.getCapabilities(),null)
  assert.throws(()=>next.requestMode({mode:'autonomous-life',expectedRevision:5,confirm:'REQUEST_SESSION_INTEGRATION_RESTART'}))
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('legacy initial social offer is inert; onboarding completion does not expose or activate it',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-initial-social-'));try{
 const args={stateDir:dir,credentialPath:join(dir,'bili_credential.json'),hostVerification:()=>({available:true,verified:true})};
 const fresh=createFirstStart(args);assert.equal(Object.hasOwn(fresh.status(),'initialSocialOffer'),false);
 writeFileSync(join(dir,'first-start-v1.json'),JSON.stringify({version:1,initialSocialOffer:true}));
 const restarted=createFirstStart(args);assert.equal(Object.hasOwn(restarted.status(),'initialSocialOffer'),false);writeFileSync(args.credentialPath,'test');restarted.verifyBili();assert.throws(()=>restarted.validateComplete(['bad']));assert.equal(restarted.complete([]).completed,true);assert.equal(Object.hasOwn(restarted.status(),'initialSocialOffer'),false);
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');const completion=source.slice(source.indexOf("if(path.endsWith('/complete'))"),source.indexOf("return sendJson(res,404,{ok:false,error:'未知的首次设置操作'}"));
 assert.ok(completion.includes('firstStart.complete(skipped)'));assert.doesNotMatch(completion,/initialSocial|scopedSocialGrants|saveExplicit/);
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('fresh Life recommendation persists across restart, without changing saved modes or treating a legacy installation as fresh',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-life-first-restart-'));try{
 const args={stateDir:home,credentialPath:join(home,'bili_credential.json'),hostVerification:()=>({available:true,verified:true})}
 const config={lifeAgentMode:'off',autonomousPlannerMinutes:180,autonomousPlannerDailyLimit:4};const old=JSON.stringify(config)
 const fresh=createFirstStart({...args,newInstall:true});assert.equal(fresh.status().lifeSetupPending,true);fresh.markWelcome();writeFileSync(args.credentialPath,'credential');fresh.verifyBili();fresh.complete([])
 const restarted=createFirstStart(args);assert.equal(restarted.status().lifeSetupPending,true);assert.equal(recommendFirstLifeSetup({pending:restarted.status().lifeSetupPending,config}),true)
 assert.equal(JSON.stringify(config),old);assert.equal(recommendFirstLifeSetup({pending:true,config,touchedKeys:new Set(['lifeAgentMode'])}),false)
 assert.equal(recommendFirstLifeSetup({pending:true,config,touchedKeys:new Set(['autonomousPlannerMinutes'])}),false)
 assert.equal(recommendFirstLifeSetup({pending:true,config,nativeUser:{lifeAgentMode:'off'}}),false)
 assert.equal(recommendFirstLifeSetup({pending:true,config:{...config,lifeAgentMode:'active'}}),false)
 restarted.finishLifeSetup();assert.equal(createFirstStart(args).status().lifeSetupPending,false)
 writeFileSync(join(home,'first-start-v1.json'),JSON.stringify({version:1,completed:true}));assert.equal(createFirstStart(args).status().lifeSetupPending,false)
 assert.equal(recommendFirstLifeSetup({pending:false,config}),false)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('首次引导暂停跨重启保留，旧安装已完成生活推荐但未完成首导也会暂停，旧版已完成用户不重置',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-guide-closure-'));try{
  const credentialPath=join(home,'cred'),stateFile=join(home,'first-start-v1.json');writeFileSync(credentialPath,'fixture');const args={stateDir:home,credentialPath,hostVerification:()=>({available:true,verified:true})};
  const first=createFirstStart({...args,newInstall:true});first.verifyBili();first.complete([]);first.finishLifeSetup();assert.equal(first.isReady(),false);
  const reopened=createFirstStart(args);assert.equal(reopened.status().firstGuidePending,true);assert.equal(reopened.status().completed,true);assert.equal(reopened.isReady(),false);
  const saved=JSON.parse(readFileSync(stateFile));delete saved.firstGuidePending;writeFileSync(stateFile,JSON.stringify(saved));assert.equal(createFirstStart(args).isReady(),false);
  saved.completedGuideRevision=5;writeFileSync(stateFile,JSON.stringify(saved));assert.equal(createFirstStart(args).isReady(),true);
  delete saved.completedGuideRevision;delete saved.lifeSetupPending;writeFileSync(stateFile,JSON.stringify(saved));assert.equal(createFirstStart(args).isReady(),true);
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('dev124 real host wiring: absent mandatory embedding blocks local role recall before any model or private disclosure',async t=>{
 const home=mkdtempSync(join(tmpdir(),'fish-dev124-local-host-')),stateDir=join(home,'bili-duty'),listeners=new Map(),tools=new Map(),requests=[],cleanups=[]
 let handler,decision='act'
 const agent={id:'local-role',sessionId:'local-role',session:{id:'local-role',snapshotEvents:()=>[]},ctx:{on(n,f){listeners.set(n,f);return()=>listeners.delete(n)},tools:{register(s){tools.set(s.name,s);return()=>tools.delete(s.name)}},systemPrompt:{section(){return()=>{}},context(){return()=>{}}}}}
 const llm={listProviders:()=>[{id:'claude'}],async *stream(req){requests.push(req);const prompt=req.messages[0].content[0].text
  if(prompt.includes('DAFEIYU_MODEL_TEST_OK')){yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}};return}
  let answer
  if(prompt.includes('准确披露目标'))answer={action:decision,candidateId:'private-read',reason:'自主决定'}
  else {const rows=JSON.parse(prompt.split('<memory_index>')[1].split('</memory_index>')[0]);answer={memory_ids:[rows[0].id],confidence:.9}}
  yield {type:'text-delta',text:JSON.stringify(answer)};yield {type:'finish',reason:{kind:'stop'}}}}
 t.after(()=>{for(const f of cleanups.reverse())try{f()}catch{};rmSync(home,{recursive:true,force:true})})
 mkdirSync(stateDir,{recursive:true});writeFileSync(join(stateDir,SESSION_INTEGRATION_FILE),JSON.stringify({version:2,capabilities:{platform:false,autonomous:false,persona:true,automaticMemory:true,bridge:false},revision:1,pending:null}))
 const desktop=join(home,'profiles','desktop','cordis.patch.yml'),target=join(home,'profiles','headless','cordis.patch.yml')
 mkdirSync(join(home,'profiles','desktop'),{recursive:true});mkdirSync(join(home,'profiles','headless'),{recursive:true})
 writeFileSync(desktop,'- id: llm-pi-ai\n  config:\n    providers:\n      claude:\n        api: anthropic-messages\n        models: [{id: claude-haiku-5-5}]\n');writeFileSync(target,'[]\n')
 const fingerprint=createHash('sha256').update(JSON.stringify(['desktop',readFileSync(desktop,'utf8'),'',readFileSync(target,'utf8')])).digest('hex')
 const verifiedFile=join(stateDir,'headless-model-verified.json'),verified=JSON.stringify({version:1,verified:[{profile:'desktop',provider:'claude',model:'claude-haiku-5-5',fingerprint}]})
 writeFileSync(verifiedFile,verified)
 writeFileSync(join(stateDir,'config.json'),JSON.stringify({masterEnabled:true,mainSessionId:'local-role',mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,mainSessionMemoryModelProvider:'claude',mainSessionMemoryModelId:'claude-haiku-5-5'}))
 const ctx={get:k=>k==='llm'?llm:k==='dshHomePath'?(...xs)=>join(home,...xs):undefined,agents:{get:id=>id==='local-role'||id==='session-local-role'?agent:null,list:()=>[agent]},logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>{const off=f();if(typeof off==='function')cleanups.push(off)},settings:{describe(){return []}}}
 apply(ctx,{masterEnabled:true,mainSessionId:'local-role',mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,mainSessionMemoryModelProvider:'claude',mainSessionMemoryModelId:'claude-haiku-5-5'})
 const call=async(method,path,body)=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=method;req.url='/api/bili-duty/'+path;req.headers={host:'127.0.0.1:8011',origin:'http://127.0.0.1:8011'};let status=200,payload='';await handler(req,{writeHead(x){status=x},end(x){payload=String(x||'')}});return {status,json:()=>JSON.parse(payload)}}
 const probe=await call('POST','model-test',{task:'memory'});assert.equal(probe.json().ok,true);assert.equal(requests.length,1);requests.length=0
 const status=(await call('GET','onboarding/status')).json();assert.equal(status.platformReady,false);assert.equal(status.standaloneMemoryModelReady,true)
 assert.equal((await call('POST','main-session/memory/add',{text:'独立记忆里的珊瑚标本',importance:.8})).status,200)
 const tool=tools.get('dafeiyu_memory_recall');assert.ok(tool,'actual mounted memory tool')
 const turn=n=>{const message={role:'user',content:'愿意回忆珊瑚标本吗？'};listeners.get('agent/inbox/inserted')?.({message});listeners.get('agent/inbox/claimed')?.({message,turn:n})}
 // This real host has verified remote text model metadata but no local embedding runtime.
 // The positive/skip/defer choice contracts remain exercised in v271-rc9-unified-willingness.
 for(const [n,choice] of [[1,'skip'],[2,'act']]){
  decision=choice;turn(n);const blocked=await tool.execute({query:'珊瑚标本'},{agent});assert.equal(blocked.ok,false);assert.equal(blocked.choice,'unavailable',JSON.stringify(blocked));assert.equal(requests.length,0);assert.doesNotMatch(JSON.stringify(blocked),/独立记忆里的珊瑚标本/)
 }
 writeFileSync(desktop,'# verification invalidated\n'+readFileSync(desktop,'utf8'));turn(3);const blocked=await tool.execute({query:'珊瑚标本'},{agent});assert.equal(blocked.ok,false);assert.equal(blocked.choice,'unavailable');assert.equal(requests.length,0);assert.doesNotMatch(JSON.stringify(blocked),/独立记忆里的珊瑚标本/)
})

test('首次引导复用账号原生接收，无需独立浏览器',()=>{
 const page=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8'),js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');
 assert.match(js,/wizardStages=\[[^\]]*'session','embedding'/);
 assert.doesNotMatch(js,/B站实时消息接收|fs-wizard-receive-skip/);
 assert.match(js,/saved==='memory'\|\|saved==='receive'/);
 assert.match(js,/wizardMounted==='embedding'&&!embeddingStepReady\(\)/);
 assert.match(page,/id="fs-native-receive-state"/);assert.doesNotMatch(page,/browser-compatibility|browser-login-qr-image|启用长期实时接收/);
})

// Host-only setup must actually stream the exact draft route before saving it.
test('无 Headless profile 的宿主首次引导：真实文字验证绑定思考深度，保存与跨站保护',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-host-firststart-'));const requests=[];let handler,hostAvailable=true,providerCatalogAvailable=true,currentSelection={}
 const llm={listProviders:()=>{if(!providerCatalogAvailable)throw Error('fixture-private-provider-error');return [{id:'deepseek-official'}]},listModels:()=>[{id:'deepseek-flash',input:['text']}],resolveModelInfo:async(provider,id)=>({provider,id,reasoning:{efforts:[{id:'low'},{id:'high'},{id:'off'}]}}),async *stream(req){requests.push(req);yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}}}}
 const ctx={get:k=>k==='llm'?(hostAvailable?new Proxy(llm,{}):null):k==='agentDefaultModel'?{currentSelection:()=>currentSelection}:k==='dshHomePath'?(...p)=>join(home,...p):undefined,
   logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}}
 const stateDir=join(home,'bili-duty')
 try{
  apply(ctx,{pluginDefaultModelProvider:'deepseek-official',pluginDefaultModelId:'deepseek-flash',pluginDefaultModelReasoningEffort:'high'})
  const call=async(method,path,body,origin='http://127.0.0.1:8011')=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=method;req.url='/api/bili-duty/'+path;req.headers={host:'127.0.0.1:8011',origin};let status=200,payload='';await handler(req,{writeHead(x){status=x},end(x){payload=String(x||'')}});return {status,json:()=>JSON.parse(payload)}}
  const route={provider:'deepseek-official',model:'deepseek-flash'}
  const initial=await call('GET','headless-model/status');assert.equal(initial.status,200);assert.equal(initial.json().execution,'host');assert.deepEqual(initial.json().providers[0].verifiedModels,[]);assert.deepEqual(initial.json().providers[0].modelDetails[0].source.reasoningEfforts,['low','high','off'])
 providerCatalogAvailable=false;currentSelection={...route}
 const directoryFailure=await call('GET','headless-model/status');assert.equal(directoryFailure.status,200)
 assert.equal(directoryFailure.json().catalogStatus.state,'failed')
 assert.equal(directoryFailure.json().providers[0].kind,'observed-only')
 assert.equal(directoryFailure.json().providers[0].targetExists,false)
 assert.equal(directoryFailure.json().providers[0].modelDetails[0].discoverySource,'host-current-selection')
 assert.doesNotMatch(JSON.stringify(directoryFailure.json()),/fixture-private-provider-error/)
 providerCatalogAvailable=true;currentSelection={}
  const readConfig=await call('GET','config');assert.equal(readConfig.status,200);assert.equal(requests.length,0,'自动配置总览不应发起模型请求')
  assert.equal((await call('GET','onboarding/status')).json().hostModelVerified,false)
  assert.equal((await call('POST','headless-model/verify',{...route,reasoningEffort:'high'},'https://outside.invalid')).status,403)
  const invalid=await call('POST','headless-model/verify',{...route,reasoningEffort:'medium'});assert.equal(invalid.status,400);assert.equal(requests.length,0)
  const blank=await call('POST','headless-model/verify',{...route,reasoningEffort:''});assert.equal(blank.status,200,JSON.stringify(blank.json()));assert.equal(requests[0].reasoningEffort,undefined);assert.deepEqual(requests[0].tools,[])
  assert.equal((await call('GET','onboarding/status')).json().hostModelVerified,false)
  const verified=await call('POST','headless-model/verify',{...route,reasoningEffort:'high'});assert.equal(verified.status,200,JSON.stringify(verified.json()));assert.equal(requests[1].reasoningEffort,'high');assert.deepEqual(requests[1].tools,[])
  const initialSave=await call('POST','config',{pluginDefaultModelProvider:route.provider,pluginDefaultModelId:route.model,pluginDefaultModelReasoningEffort:'high'});assert.equal(initialSave.status,200,JSON.stringify(initialSave.json()));
  const configured=(await call('GET','config')).json();assert.deepEqual(configured.hostTaskRoutes.interaction,{...route,reasoningEffort:'high'});assert.deepEqual(configured.hostTaskRoutes.default,{...route,reasoningEffort:'high'});
  const beforeWrongDefault=requests.length;const wrongDefault=await call('POST','headless-model/verify',{...route,reasoningEffort:'low',expectedSavedDefault:true});assert.equal(wrongDefault.status,400);assert.equal(requests.length,beforeWrongDefault,'默认路线已变化时不得发出请求')
  const setup=(await call('GET','onboarding/status')).json();assert.equal(setup.hostModelVerified,true);assert.equal(setup.modelVerificationKind,'host');assert.equal(setup.requiredReady,false,'真实 B站验证仍必需')
  assert.equal((await call('POST','config',{pluginDefaultModelReasoningEffort:'low'})).status,400)
  assert.equal((await call('POST','headless-model/verify',{...route,reasoningEffort:'low'})).status,200)
  const save=await call('POST','config',{pluginDefaultModelReasoningEffort:'low'});assert.equal(save.status,200,JSON.stringify(save.json()));assert.equal((await call('GET','onboarding/status')).json().hostModelVerified,true)
  const cleared=await call('POST','config',{pluginDefaultModelReasoningEffort:'',clear:['pluginDefaultModelReasoningEffort']});assert.equal(cleared.status,200,JSON.stringify(cleared.json()));assert.equal((await call('GET','config')).json().config.pluginDefaultModelReasoningEffort,'');assert.equal((await call('GET','onboarding/status')).json().hostModelVerified,true);
  assert.equal((await call('POST','headless-model/sync',{profile:'desktop',selected:[route.provider]})).status,410)
  for(const action of ['source-capabilities-preview','source-capabilities']){const r=await call('POST','headless-model/'+action,{...route,profile:'desktop',addInput:['image']});assert.equal(r.status,410);assert.match(r.json().error,/退役/)}
  assert.equal(existsSync(join(home,'profiles','headless')),false);assert.equal(existsSync(join(stateDir,'headless-model-verified.json')),false)
  const receipts=JSON.parse(readFileSync(join(stateDir,'host-model-verified-v1.json'),'utf8')).verified;assert.deepEqual(receipts.map(x=>x.reasoningEffort),['','high','low']);assert.ok(receipts.every(x=>x.fingerprint&&!x.prompt&&!x.answer))
  // Complete only the isolated fixture's onboarding; no platform request or
  // automatic Life activity is needed to exercise the actual daily test API.
  const credential=JSON.stringify({dedeuserid:'10001',sessdata:'fixture-only',bili_jct:'fixture-only'});writeFileSync(join(stateDir,'bili_credential.json'),credential);
  writeFileSync(join(stateDir,'first-start-v1.json'),JSON.stringify({version:1,completed:true,modelVerificationKind:'host',completedGuideRevision:6,biliCredentialHash:createHash('sha256').update(credential).digest('hex')}));
  assert.equal((await call('POST','config',{interactionReasoningEffort:'low',behaviorDecisionReasoningEffort:'high'})).status,200);
  const daily=(await call('GET','config')).json().hostTaskRoutes;assert.deepEqual(daily.interaction,{...route,reasoningEffort:'low'});assert.deepEqual(daily.behaviorDecision,{...route,reasoningEffort:'high'});
  for(const task of ['interaction','behaviorDecision','video','vision','dailyDynamic','reflection','memory','memeRules']){
   const effort=daily[task].reasoningEffort||'';assert.equal(daily[task].provider,route.provider);assert.equal(daily[task].model,route.model)
   const before=requests.length;const result=(await call('POST','model-test',{task})).json();assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.reasoningEffort,effort);assert.equal(requests.length,before+1);assert.equal(requests.at(-1).reasoningEffort,effort||undefined);assert.deepEqual(requests.at(-1).tools,[]);
  }
  const status=(await call('GET','headless-model/status')).json();assert.deepEqual(new Set(status.verifiedRoutes.map(x=>x.reasoningEffort)),new Set(['','low','high']));
  assert.equal((await call('POST','config',{behaviorDecisionReasoningEffort:'off'})).status,200)
  const offRoute=(await call('GET','config')).json().hostTaskRoutes.behaviorDecision;assert.deepEqual(offRoute,{...route,reasoningEffort:'off'})
  const beforeOff=requests.length;const wrong=(await call('POST','model-test',{task:'behaviorDecision',expectedRoute:{...offRoute,reasoningEffort:'high'}})).json();assert.equal(wrong.ok,false);assert.equal(requests.length,beforeOff)
  const off=(await call('POST','model-test',{task:'behaviorDecision',expectedRoute:offRoute})).json();assert.equal(off.ok,true,JSON.stringify(off));assert.equal(off.reasoningEffort,'off');assert.equal(requests.length,beforeOff+1);assert.equal(requests.at(-1).reasoningEffort,'off');assert.deepEqual(requests.at(-1).tools,[])
  assert.equal(existsSync(join(stateDir,'headless-overlay.yml')),false,'宿主启动不再生成遗留执行 overlay');
  const beforeOutage=requests.length;hostAvailable=false;
  const lost=await call('GET','onboarding/status');assert.equal(lost.json().requiredReady,false);assert.equal(lost.json().modelVerificationKind,'host');assert.ok(lost.json().missing.includes('宿主模型服务暂不可用'));
  assert.equal((await call('GET','headless-model/status')).status,503);
  assert.equal((await call('POST','headless-model/verify',{...route,reasoningEffort:'high'})).status,400);
  assert.equal((await call('POST','headless-model/sync',{profile:'desktop',selected:[route.provider]})).status,400)
  for(const action of ['source-capabilities-preview','source-capabilities']){const r=await call('POST','headless-model/'+action,{...route,profile:'desktop',addInput:['image']});assert.equal(r.status,400);assert.match(r.json().error,/宿主模型/)};
  assert.equal(requests.length,beforeOutage);assert.equal(existsSync(join(home,'profiles','headless')),false);
  hostAvailable=true;assert.equal((await call('GET','onboarding/status')).json().hostModelVerified,true);assert.equal((await call('GET','headless-model/status')).status,200);
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('宿主图片声明 API：主人确认、原生设置回读、过期确认及服务失效保护',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-host-image-settings-'));let handler,available=true,revision=1,writes=0,modelCalls=0
 const value={providers:{demo:{apiKey:'fixture-secret',models:[{id:'vision',input:['text']},{id:'other',input:['text']}]}}}
 const llm={listProviders:()=>[{id:'demo'}],listModels:()=>value.providers.demo.models.map(x=>({id:x.id,inputModalities:x.input})),async *stream(){modelCalls++;yield {type:'finish',reason:{kind:'stop'}}}}
 const settings={describe:()=>[{ns:'llm-pi-ai',revision,value}],mutate:async(ns,ops,expected)=>{assert.equal(ns,'llm-pi-ai');assert.equal(expected,revision);assert.deepEqual(ops[0].path,['providers','demo','models']);value.providers.demo.models=ops[0].value;revision++;writes++}}
 const ctx={get:k=>k==='llm'?(available?llm:null):k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings}
 try{
  apply(ctx,{})
  const call=async(method,path,body,origin='http://127.0.0.1:8011')=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=method;req.url='/api/bili-duty/headless-model/'+path;req.headers={host:'127.0.0.1:8011',origin};let status=200,payload='';await handler(req,{writeHead(x){status=x},end(x){payload=String(x||'')}});return {status,json:()=>JSON.parse(payload)}}
  const route={provider:'demo',model:'vision'}
  const before=await call('GET','status');assert.equal(before.status,200);assert.equal(before.json().providers[0].modelDetails[0].hostImageEditable,true);assert.equal(before.json().providers[0].modelDetails[0].source.imageInputDeclared,false)
  assert.equal((await call('POST','host-image-preview',route,'https://outside.invalid')).status,403)
  const initial=await call('POST','host-image-preview',route);assert.equal(initial.status,200,JSON.stringify(initial.json()));assert.equal(writes,0)
  revision++;assert.equal((await call('POST','host-image-apply',{...route,previewToken:initial.json().previewToken})).status,400);assert.equal(writes,0)
  const plan=await call('POST','host-image-preview',route);const body={...route,previewToken:plan.json().previewToken};assert.equal((await call('POST','host-image-apply',body,'')).status,403)
  available=false;assert.equal((await call('POST','host-image-apply',body)).status,503);available=true;assert.equal(writes,0)
  const result=await call('POST','host-image-apply',body);assert.equal(result.status,200,JSON.stringify(result.json()));assert.equal(result.json().liveImageInputDeclared,true);assert.equal(writes,1)
  const after=await call('GET','status');assert.equal(after.json().providers[0].modelDetails[0].source.imageInputDeclared,true);assert.deepEqual(value.providers.demo.models[1],{id:'other',input:['text']});assert.equal(value.providers.demo.apiKey,'fixture-secret');assert.doesNotMatch(JSON.stringify(after.json()),/fixture-secret/);assert.equal(modelCalls,0);assert.equal(existsSync(join(home,'profiles','headless')),false)
  assert.equal(after.json().providers[0].modelDetails[0].hostEffortEditable,true)
  assert.equal((await call('POST','host-effort-read',route,'https://outside.invalid')).status,403)
  assert.equal((await call('POST','host-effort-read',route)).json().reasoningEfforts,null)
  const effortDraft={...route,reasoningEfforts:{low:'low',max:'ultra'}};const effortPlan=(await call('POST','host-effort-preview',effortDraft)).json();assert.equal(writes,1)
  const effortBody={...effortDraft,previewToken:effortPlan.previewToken};assert.equal((await call('POST','host-effort-apply',effortBody,'')).status,403)
  available=false;assert.equal((await call('POST','host-effort-apply',effortBody)).status,503);available=true
  const effortApplied=await call('POST','host-effort-apply',effortBody);assert.equal(effortApplied.status,200,JSON.stringify(effortApplied.json()));assert.equal(writes,2);assert.deepEqual(value.providers.demo.models[0].reasoningEfforts,effortDraft.reasoningEfforts);assert.deepEqual(value.providers.demo.models[0].input,['text','image']);assert.equal(modelCalls,0)

 }finally{rmSync(home,{recursive:true,force:true})}
})

test('首次引导不能复用旧 CLI 回执冒充宿主验证；宿主验收后不再回退旧证明',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-native-gate-'));const credentialPath=join(home,'bili_credential.json');let verified=false
 try{writeFileSync(credentialPath,'fixture');const gate=createFirstStart({stateDir:home,credentialPath,hostVerification:()=>({available:true,verified:true}),hostVerification:()=>({available:true,verified})});gate.verifyBili();assert.equal(gate.status().requiredReady,false);assert.throws(()=>gate.complete([]),/不能跳过/);verified=true;assert.equal(gate.status().requiredReady,true);gate.complete([]);verified=false;assert.equal(gate.status().requiredReady,false)}finally{rmSync(home,{recursive:true,force:true})}
})

test('已经完成宿主引导的安装重启时服务不可用，不读取旧 Headless 证明；真实宿主恢复后继续',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-host-outage-'));const credentialPath=join(home,'bili_credential.json');let available=true,legacyChecks=0
 const make=()=>createFirstStart({stateDir:home,credentialPath,headlessSync:{hasAnyVerified:()=>{legacyChecks++;return true}},hostVerification:()=>({available,verified:available})})
 try{writeFileSync(credentialPath,'fixture');const gate=make();gate.verifyBili();gate.complete([]);gate.finishGuide({revision:6,confirm:'FINISH_GUIDE'},{semanticReady:true});assert.equal(gate.status().runtimeReady,true)
  available=false;const restarted=make();assert.equal(restarted.requiresHost(),true);assert.equal(restarted.status().runtimeReady,false);assert.equal(restarted.status().modelVerificationKind,'host');assert.equal(legacyChecks,0)
  assert.throws(()=>restarted.complete([]),/不能跳过/);available=true;assert.equal(restarted.status().runtimeReady,true);assert.equal(legacyChecks,0)
 }finally{rmSync(home,{recursive:true,force:true})}
})

 test('旧完成引导的安装真实验证宿主默认路线后持久切换，重启不得借旧 CLI 回执',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-host-migration-'));const credentialPath=join(home,'bili_credential.json');let available=false,verified=false,legacyChecks=0
 const make=()=>createFirstStart({stateDir:home,credentialPath,headlessSync:{hasAnyVerified:()=>{legacyChecks++;return true}},hostVerification:()=>({available,verified})})
 try{writeFileSync(credentialPath,'fixture');writeFileSync(join(home,'first-start-v1.json'),JSON.stringify({version:1,completed:true,modelVerificationKind:'legacy-headless',completedGuideRevision:6,biliCredentialHash:createHash('sha256').update('fixture').digest('hex')}));const old=make();assert.equal(old.status().runtimeReady,false);assert.equal(legacyChecks,0)
  available=true;const migration=make();assert.equal(migration.status().modelVerificationKind,'host');assert.equal(migration.recordHostMigration(),false)
  verified=true;assert.equal(migration.recordHostMigration(),true);assert.equal(migration.status().runtimeReady,true);assert.equal(migration.recordHostMigration(),false)
  available=false;verified=false;const before=legacyChecks,restarted=make();assert.equal(restarted.requiresHost(),true);assert.equal(restarted.status().runtimeReady,false);assert.equal(legacyChecks,before)
  available=true;verified=true;assert.equal(restarted.status().runtimeReady,true);assert.equal(legacyChecks,before)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('boot completes already verified host migration after interrupted persistence; no second verification or CLI fallback',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-host-boot-migration-'));const credentialPath=join(home,'bili_credential.json');let available=false,verified=false,legacyChecks=0
 const make=()=>createFirstStart({stateDir:home,credentialPath,headlessSync:{hasAnyVerified:()=>{legacyChecks++;return true}},hostVerification:()=>({available,verified})})
 try{writeFileSync(credentialPath,'fixture');writeFileSync(join(home,'first-start-v1.json'),JSON.stringify({version:1,completed:true,modelVerificationKind:'legacy-headless',completedGuideRevision:6,biliCredentialHash:createHash('sha256').update('fixture').digest('hex')}));assert.equal(make().status().runtimeReady,false);available=true;verified=true
  const firstStart=make(),before=legacyChecks;const src=readFileSync(new URL('../index.js',import.meta.url),'utf8');const block=src.split('\n').find(line=>line.includes('firstStart.recordHostMigration()')&&line.includes('if(hostLlmService(ctx))'))
  assert.match(block,/firstStart.recordHostMigration/);Function('hostLlmService','ctx','firstStart','log','ensureOverlay',block)(()=>({}),{},firstStart,()=>{},()=>assert.fail('legacy overlay must not be created'))
  assert.equal(JSON.parse(readFileSync(join(home,'first-start-v1.json'),'utf8')).modelVerificationKind,'host');available=false;verified=false;const restarted=make();assert.equal(restarted.requiresHost(),true);assert.equal(restarted.status().runtimeReady,false);assert.equal(legacyChecks,before)
 }finally{rmSync(home,{recursive:true,force:true})}
})


test('copy diagnostics reports the actual model path and never probes legacy CLI in host mode',()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 const start=source.indexOf('    function diagnoseText()'),end=source.indexOf('    async function selfCheck()',start);
 assert.ok(start>=0&&end>start);let native=true,migrated=false,probes=0;
 const diagnose=runInNewContext(source.slice(start,end)+'\ndiagnoseText',{
  stateDir:'/fixture',outDir:'/fixture/out',join,storageDataPath:join,existsSync:()=>false,readFileSync:()=>'',
  cfg:{pythonPath:'python'},myVersion:()=> 'fixture',process,statSync:()=>{},venvReadyNow:()=>true,
  missingVenvDeps:()=>[],hasCredential:()=>false,dayKey:()=> '2026-12-07',
  hostModel:()=>native?{}:null,firstStart:{requiresHost:()=>migrated},
  resolveDsh:()=>{probes++;return {missing:true,hint:'fixture missing CLI'}}
 });
 assert.match(diagnose(),/DSH 宿主模型服务可用/);assert.equal(probes,0);
 native=false;migrated=true;assert.match(diagnose(),/宿主模型服务暂不可用；不回退旧 Headless/);assert.equal(probes,0);
 migrated=false;assert.match(diagnose(),/宿主模型服务暂不可用；不回退旧 Headless/);assert.equal(probes,0);
})


test('embedding wizard projects actual background readiness next to model progress, not on failure or read-only',()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8');
 const begin=js.indexOf('  const embeddingStepReady='),end=js.indexOf('  const wizardAdvance=',begin);
 const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{hidden:true,disabled:true,dataset:{}});return elements.get(id)};
 const ctx={$,wizardMounted:'embedding',wizardIsActive:()=>true,mobileViewOnly:false,onboarding:{},platformEnabled:()=>true,localEmbeddingEnabled:false,lexicalCompatibility:false,embeddingPreparing:false};
 const render=runInNewContext(js.slice(begin,end)+'\nrenderEmbeddingWizardNext',ctx);
 render();assert.equal($('quick-embedding-next').hidden,true);ctx.embeddingPreparing=true;render();assert.equal($('quick-embedding-next').hidden,false);assert.equal($('quick-embedding-next-button').disabled,false);assert.match($('quick-embedding-next-text').textContent,/无需停留/);
 ctx.embeddingPreparing=false;render();assert.equal($('quick-embedding-next').hidden,true);ctx.localEmbeddingEnabled=true;render();assert.equal($('quick-embedding-next-button').textContent,'继续下一步');ctx.mobileViewOnly=true;render();assert.equal($('quick-embedding-next').hidden,true);
 assert.ok(html.indexOf('id="quick-embedding-next"')>html.indexOf('id="quick-embedding-progress"'));assert.ok(html.indexOf('id="quick-embedding-next"')<html.indexOf('id="quick-embedding-import-file"'));assert.match(js,/quick-embedding-next-button'\)\.addEventListener\('click',[^\n]*fs-wizard-continue'\)\.click/);assert.match(js,/if\(!localEmbeddingEnabled&&!lexicalCompatibility\)\{rememberWizard\('embedding'\)/);
})

test('verified standalone host memory marks migration without platform onboarding and does not revive legacy CLI on restart',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-host-memory-migration-'));const credentialPath=join(home,'bili_credential.json');let available=true,legacyChecks=0
 const make=()=>createFirstStart({stateDir:home,credentialPath,headlessSync:{hasAnyVerified:()=>{legacyChecks++;return true}},hostVerification:()=>({available,verified:false})})
 try{
  const gate=make();assert.equal(gate.recordHostMemoryMigration(),true);assert.equal(gate.recordHostMemoryMigration(),false)
  assert.equal(gate.status().completed,false);assert.equal(gate.status().requiredReady,false);assert.equal(gate.status().hostModelVerified,false)
  available=false;const restarted=make();assert.equal(restarted.requiresHost(),true);assert.equal(restarted.status().requiredReady,false);assert.equal(restarted.status().modelVerificationKind,'host');assert.equal(legacyChecks,0)
  available=true;assert.equal(restarted.status().hostModelVerified,false);assert.equal(restarted.status().completed,false)
 }finally{rmSync(home,{recursive:true,force:true})}
})


test('first guide owns a direct platform choice; normal capability card remains outside progressive guide',()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8');
 assert.ok(html.indexOf('id="fs-session-integration"')<html.indexOf('id="fs-guided-setup"'));assert.match(html,/data-progressive="true"\] > :not\(#fs-guided-setup\)/);assert.match(js,/guidePlatformChoice:enabled/);
 const start=js.indexOf('  const wizardStages='),end=js.indexOf('  const wizardCopy=',start),flowStart=js.indexOf('  const wizardFlow='),flowEnd=js.indexOf('  const renderPlatformChoices=',flowStart);
 const flow=runInNewContext(js.slice(start,end)+js.slice(flowStart,flowEnd)+'\nwizardFlow',{platformEnabled:s=>s.capabilities.active.platform===true,overallWizard:s=>s.platformChoiceAvailable===true,overallDraftCurrent:()=>false,overallEdit:false});
 const phone={guideRequired:true,platformChoiceAvailable:true,capabilities:{active:{platform:true}}}
 assert.ok(flow(phone).includes('runtime'))
 assert.deepEqual([...flow(phone,true)].slice(0,4),['platform','profile','account','model'])
 assert.deepEqual([...flow({guideRequired:true,capabilities:{active:{platform:false}}})],['session','embedding','finish']);assert.ok(flow({guideRequired:true,capabilities:{active:{platform:true}}}).includes('account'));assert.deepEqual([...flow({guideRequired:true,platformChoiceAvailable:true,capabilities:{active:{platform:false}}})],['platform','profile','session','embedding','review','finish']);assert.equal(flow({guideRequired:true,platformChoiceAvailable:true,capabilities:{active:{platform:true}}})[0],'platform');
})

test('new platform choice is a navigation receipt only, survives restart, and cannot rewrite a completed guide',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-guide-choice-'));const make=()=>createFirstStart({stateDir:home,credentialPath:join(home,'bili_credential.json'),newInstall:true,hostVerification:()=>({available:true,verified:false})});
 try{const g=make();assert.equal(g.status().platformChoiceAvailable,true);assert.equal(g.status().guidePlatformChoice,null);g.choosePlatform(false);assert.equal(make().status().guidePlatformChoice,false);assert.equal(g.status().requiredReady,false);g.choosePlatform(true);assert.equal(g.status().guidePlatformChoice,true);g.choosePlatform(false);g.finishGuide({revision:g.status().guideRevision,confirm:'FINISH_GUIDE'},{platform:false,semanticReady:true});assert.equal(g.status().platformChoiceAvailable,false);assert.throws(()=>g.choosePlatform(true));assert.equal(g.status().biliVerified,false)}finally{rmSync(home,{recursive:true,force:true})}
})
test('real owner guide route selects only platform preference, leaves existing other capabilities and credentials unchanged',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-guide-route-'));let handler;
 try{const ctx={get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}};apply(ctx,{});
  const call=async(path,body)=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=body?'POST':'GET';req.url='/api/bili-duty/onboarding/'+path;req.headers={host:'localhost','x-dafeiyu-management-intent':'1'};let status,result;await handler(req,{writeHead(n){status=n},end(x){result=JSON.parse(x)}});return {status,result}};
  const before=(await call('status')).result;assert.equal(before.platformChoiceAvailable,true);assert.equal(before.guidePlatformChoice,null);const caps=before.capabilities.active;const payload={capabilities:{...caps},expectedRevision:before.capabilities.revision,confirm:'REQUEST_CAPABILITIES_RESTART',guidePlatformChoice:true};
  assert.equal((await call('capabilities',{...payload,capabilities:{...caps,automaticMemory:false}})).status,409);assert.equal((await call('capabilities',payload)).status,200);assert.equal((await call('status')).result.guidePlatformChoice,true);
  const r=await call('capabilities',{...payload,capabilities:{...caps,platform:false},guidePlatformChoice:false});assert.equal(r.status,200);assert.equal(r.result.restartRequired,true);assert.equal(r.result.active.platform,true);assert.equal(r.result.requested.platform,false);const after=(await call('status')).result;assert.equal(after.guidePlatformChoice,false);assert.equal(after.biliVerified,false);assert.equal(after.requiredReady,false);assert.equal(after.localMemoryReady,false);
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('developer opens the actual management UI preview; actual route isolates requests',async()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');const line=js.split(/\r?\n/).find(l=>l.includes("$('dev-onboarding-preview').addEventListener"));let clicked,opened;
 runInNewContext(line,{$:()=>({addEventListener:(_,fn)=>clicked=fn}),mobileViewOnly:false,API:'/api/bili-duty',window:{open:(...args)=>opened=args}});clicked();assert.deepEqual(opened,['/api/bili-duty/manage?guidePreview=1','_blank','noopener,noreferrer']);
 const home=mkdtempSync(join(tmpdir(),'fish-guide-preview-route-'));let handler;
 try{apply({get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}},{});
 const call=async(url)=>{const req=Readable.from([]);req.method='GET';req.url=url;req.headers={host:'localhost'};let status,headers,body;await handler(req,{writeHead(n,h){status=n;headers=h},end(x){body=String(x)}});return {status,headers,body}};
 const normal=await call('/api/bili-duty/manage'),preview=await call('/api/bili-duty/manage?guidePreview=1');assert.equal(normal.status,200);assert.equal(preview.status,200);assert.match(preview.headers['content-security-policy'],/connect-src 'none'/);assert.match(normal.headers['content-security-policy'],/connect-src 'self'/);assert.ok(!normal.body.includes('data-guide-preview="1"'));assert.equal(preview.body.replace(' data-guide-preview="1"',''),normal.body);
 const req=Readable.from([Buffer.from(JSON.stringify({theme:'sakura',placement:'left'}))])
 req.method='POST';req.url='/api/bili-duty/management-appearance'
 req.socket={remoteAddress:'127.0.0.1'};req.headers={host:'localhost','content-type':'application/json','x-dafeiyu-management-intent':'1'}
 let result
 await handler(req,{writeHead(n){result=n},end(){}})
 assert.equal(result,200)
 assert.match((await call('/api/bili-duty/manage')).body,/data-theme="sakura" data-placement="left"/)
 assert.equal((await call('/api/bili-duty/manage?guidePreview=1')).body,preview.body)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('unrelated dialog cannot register a model save handler',()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8');
 const all=[...html.matchAll(/<dialog\b([^>]*\bclass="model-config-dialog"[^>]*)>([\s\S]*?)<\/dialog>/g)].map(m=>{
  const id=m[1].match(/\bid="([^"]+)"/)[1],listeners={},save=m[2].includes('data-model-dialog-save')?{addEventListener:(name,fn)=>{listeners[name]=fn}}:null;
  return {id,listeners,addEventListener(){},querySelectorAll(){return []},querySelector(){return save}};
 });
 const rehearsal={id:'unrelated-dialog',listeners:{},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}};const models=all.filter(d=>d.id.startsWith('model-dialog-'));all.push(rehearsal);
 assert.ok(rehearsal);assert.equal(rehearsal.querySelector(),null);assert.equal(models.length,8);
 const start=js.indexOf('  for(const dialog of document.querySelectorAll('),end=js.indexOf('  // On-page section links',start);assert.ok(start>=0&&end>start);
 let saves=0;runInNewContext(js.slice(start,end),{document:{querySelectorAll:selector=>selector==='#panel-models .model-config-dialog'?models:selector==='.model-config-dialog'?all:assert.fail(selector)},mobileViewOnly:false,$:id=>{assert.equal(id,'models-save');return {click:()=>saves++}}});
 for(const model of models){assert.equal(typeof model.listeners.click,'function');model.listeners.click()}
 assert.equal(saves,models.length);assert.deepEqual(rehearsal.listeners,{});
})

test('同步 Session 内容到记忆：同一能力设置入口仅在已开启且验证当前 AI 记忆路线时允许新启用',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-memory-cap-opt-in-'))
 let handler;let probes=0
 const llm={listProviders:()=>[{id:'fixture'}],async *stream(req){probes++;assert.deepEqual(req.tools,[]);yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}}}}
 try{
  const stateDir=join(home,'bili-duty');mkdirSync(stateDir,{recursive:true})
  const caps={platform:false,autonomous:false,persona:true,automaticMemory:false,bridge:false}
  writeFileSync(join(stateDir,SESSION_INTEGRATION_FILE),JSON.stringify({version:2,capabilities:caps,revision:1,pending:null}))
  const ctx={get:k=>k==='llm'?llm:k==='dshHomePath'?(...xs)=>join(home,...xs):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}}
  apply(ctx,{mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:false,mainSessionMemoryModelProvider:'fixture',mainSessionMemoryModelId:'memory-model'})
  const call=async(method,path,body)=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=method;req.url='/api/bili-duty/'+path;req.headers={host:'127.0.0.1:8011',origin:'http://127.0.0.1:8011','x-dafeiyu-management-intent':'1'};let status=200,payload='';await handler(req,{writeHead(x){status=x},end(x){payload=String(x||'')}});return {status,body:JSON.parse(payload)}}
  const opt={capabilities:{...caps,automaticMemory:true},expectedRevision:1,confirm:'REQUEST_CAPABILITIES_RESTART'}
  const before=readFileSync(join(stateDir,SESSION_INTEGRATION_FILE),'utf8')
  assert.equal((await call('GET','onboarding/status')).body.memoryModelReady,false)
  const disabled=await call('POST','onboarding/capabilities',opt);assert.equal(disabled.status,409);assert.match(disabled.body.error,/AI 辅助记忆检索/);assert.equal(readFileSync(join(stateDir,SESSION_INTEGRATION_FILE),'utf8'),before)
  assert.equal((await call('POST','config',{mainSessionMemorySemanticEnabled:true,mainSessionMemoryModelProvider:'fixture',mainSessionMemoryModelId:'memory-model'})).status,200)
  assert.equal((await call('GET','onboarding/capabilities')).body.memoryModelReady,false)
  assert.equal((await call('POST','onboarding/capabilities',opt)).status,409)
  assert.equal(probes,0)
  const verified=await call('POST','model-test',{task:'memory'});assert.equal(verified.status,200,JSON.stringify(verified.body));assert.equal(verified.body.ok,true,JSON.stringify(verified.body))
  assert.equal((await call('GET','onboarding/status')).body.memoryModelReady,true)
  const saved=await call('POST','onboarding/capabilities',opt);assert.equal(saved.status,200,JSON.stringify(saved.body));assert.equal(saved.body.restartRequired,true);assert.deepEqual(saved.body.active,caps);assert.deepEqual(saved.body.requested,opt.capabilities);assert.equal(probes,1)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('completed older guides survive UI revision changes without repeating setup or modifying receipts; actual missing proofs still block platform',()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-upgrade-guide-'));const stateFile=join(home,'first-start-v1.json'),credentialPath=join(home,'cred');let verified=true;
 try{
  writeFileSync(credentialPath,'fixture');const biliCredentialHash=createHash('sha256').update('fixture').digest('hex');const make=()=>createFirstStart({stateDir:home,credentialPath,hostVerification:()=>({available:true,verified})});
  for(const receipt of [{completed:true},{completed:true,completedGuideRevision:5},{completed:true,completedGuideRevision:6,firstGuidePending:true,lifeSetupPending:true}]){
   const old={version:1,biliCredentialHash,welcomeSeen:true,quickSetupSeenRevision:4,skipped:['main-session'],...receipt};const bytes=JSON.stringify(old);writeFileSync(stateFile,bytes);
   const gate=make();assert.equal(gate.status().guideRequired,false);assert.equal(gate.status().platformChoiceAvailable,false);assert.equal(gate.isReady(),true);assert.equal(readFileSync(stateFile,'utf8'),bytes);
   verified=false;assert.equal(make().status().guideRequired,false);assert.equal(make().isReady(),false);assert.ok(make().status().missing.includes('宿主模型文字验证'));verified=true;
   writeFileSync(credentialPath,'changed');assert.equal(make().status().guideRequired,false);assert.equal(make().isReady(),false);writeFileSync(credentialPath,'fixture');assert.equal(readFileSync(stateFile,'utf8'),bytes);
  }
  const independent={version:1,completedGuideRevision:5,guidePlatformChoice:false,firstGuidePending:false};writeFileSync(stateFile,JSON.stringify(independent));const local=make();assert.equal(local.status().guideRequired,false);assert.equal(local.status().platformChoiceAvailable,false);assert.equal(local.status().welcomeCompleted,false);assert.equal(local.isReady(),false,'独立完成凭据不能伪造平台完成');
  writeFileSync(stateFile,JSON.stringify({version:1,completed:true,biliCredentialHash,firstGuidePending:true,lifeSetupPending:false}));assert.equal(make().status().guideRequired,true);assert.equal(make().isReady(),false,'真实首导未完成不能跳过');
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('upgrade actual management status: completed independent guide never reopens, preserves permissions and config, cannot rewrite platform choice',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-upgrade-local-'));let handler;
 try{
  const dir=join(home,'bili-duty');mkdirSync(dir,{recursive:true});const caps={platform:false,autonomous:false,persona:true,automaticMemory:false,bridge:false};const state=JSON.stringify({version:1,completedGuideRevision:5,guidePlatformChoice:false,firstGuidePending:false,welcomeSeen:true});writeFileSync(join(dir,'first-start-v1.json'),state);writeFileSync(join(dir,SESSION_INTEGRATION_FILE),JSON.stringify({version:2,capabilities:caps,revision:1,pending:null}));
  apply({get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}},{});
  const call=async(path,body)=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=body?'POST':'GET';req.url='/api/bili-duty/onboarding/'+path;req.headers={host:'localhost','x-dafeiyu-management-intent':'1'};let status,result;await handler(req,{writeHead(n){status=n},end(x){result=JSON.parse(x)}});return {status,result}};
  const config=readFileSync(join(dir,'config.json'));const integration=readFileSync(join(dir,SESSION_INTEGRATION_FILE));const old=(await call('status')).result;assert.equal(old.guideRequired,false);assert.equal(old.platformChoiceAvailable,false);assert.equal(old.platformReady,false);assert.deepEqual(old.capabilities.active,caps);assert.equal(old.localMemoryReady,true);assert.equal(old.requiredReady,false);
  const refused=await call('capabilities',{capabilities:{...caps,platform:true},expectedRevision:1,confirm:'REQUEST_CAPABILITIES_RESTART',guidePlatformChoice:true});assert.equal(refused.status,409);assert.deepEqual(readFileSync(join(dir,'config.json')),config);assert.deepEqual(readFileSync(join(dir,SESSION_INTEGRATION_FILE)),integration);assert.equal(readFileSync(join(dir,'first-start-v1.json'),'utf8'),state);
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('真实宿主启动迁移旧命名联系预设落盘，自定义和关闭授权保留',()=>{
 for(const [preset,expected] of [['quiet',[8,23,90,0,60]],['natural',[8,23,30,0,20]],['lively',[8,23,15,0,10]],['custom',[9,22,123,2,45]]]){
  const home=mkdtempSync(join(tmpdir(),'fish-contact-upgrade-')),dir=join(home,'bili-duty'),file=join(dir,'config.json')
  try{
   mkdirSync(dir,{recursive:true});writeFileSync(file,JSON.stringify({ownerContactPreset:preset,ownerContactStartHour:9,ownerContactEndHour:22,ownerContactCooldownMinutes:123,ownerContactDailyLimit:preset==='quiet'?4:2,ownerContactSilenceMinutes:45,ownerSpontaneousChatEnabled:false,masterEnabled:false,_set:['ownerContactPreset','ownerSpontaneousChatEnabled','masterEnabled','ownerContactCooldownMinutes']}))
   apply({get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(){return {dispose(){}}}},effect:()=>{},settings:{describe(){return []}}},{})
   const saved=JSON.parse(readFileSync(file,'utf8'))
   assert.equal(saved.ownerContactPreset,preset);assert.equal(saved.ownerSpontaneousChatEnabled,false);assert.equal(saved.masterEnabled,false)
   assert.deepEqual([saved.ownerContactStartHour,saved.ownerContactEndHour,saved.ownerContactCooldownMinutes,saved.ownerContactDailyLimit,saved.ownerContactSilenceMinutes],expected)
  }finally{rmSync(home,{recursive:true,force:true})}
 }
})
