import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createFirstStart} from '../lib/first-start.mjs'
import {isDshmRuntime,dshmPython,verifyDshmModules,probeDshmModules,prepareDshmMainPython,verifyDshmVenv,dshmLlamaServer} from '../lib/dshm-runtime.mjs'

test('Harmony runtime recognition is independent of request metadata and normal ARM Linux',()=>{
 for(const platform of ['ohos','harmonyos'])assert.equal(isDshmRuntime({platform}),true)
 const guest={platform:'linux',arch:'arm64',env:{},execPath:'/usr/bin/node'}
 assert.equal(isDshmRuntime(guest),false)
 assert.equal(isDshmRuntime({...guest,env:{HOME:'/data/storage/el2/base/files'}}),true)
 assert.equal(isDshmRuntime({...guest,execPath:'/data/storage/el1/bundle/bin/node'}),true)
 assert.equal(isDshmRuntime({...guest,platform:'win32',env:{DSHM_RUNTIME_ROOT:'/data'}}),false)
})
test('DSHM can complete local guide without vectors, never by a body flag or without platform checks',t=>{
 const stateDir=mkdtempSync(join(tmpdir(),'lexical-'))
 t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
 const open=()=>createFirstStart({stateDir,newInstall:true,credentialPath:join(stateDir,'cookie')})
 const gate=open(),body={revision:gate.status().guideRevision,confirm:'FINISH_GUIDE',lexicalCompatibility:true}
 assert.throws(()=>gate.finishGuide(body,{platform:false}),/语义回忆/)
 assert.throws(()=>gate.finishGuide(body,{platform:true,lexicalCompatibility:true}),/核验/)
 assert.throws(()=>gate.finishGuide({...body,confirm:''},{platform:false,lexicalCompatibility:true}),/明确/)
 gate.finishGuide(body,{platform:false,lexicalCompatibility:true})
 assert.equal(open().status().guideRequired,false)
 assert.equal(open().status().runtimeReady,false)
})
test('Harmony Python honors explicit choice, excludes cwd and checks SQLite-capable versions',()=>{
 const seen=[],options={cwd:'/project',venv:'/h/.venv/bin/python',env:{PATH:'.:/project:/project/.:/h/.venv/bin:/runtime/bin'},
 probe:path=>{seen.push(path);return path==='/runtime/bin/python3'?{ok:true,version:[3,12]}:{ok:false,reason:'python-process-start-failed'}}}
 assert.equal(dshmPython(options).path,'/runtime/bin/python3')
 assert.deepEqual(seen,['/runtime/bin/python3'])
 assert.equal(dshmPython({...options,explicit:'/other'}).ok,false)
 assert.equal(dshmPython({...options,version:'3.11'}).ok,false)
 assert.equal(dshmPython({...options,env:{}}).ok,false)
})
test('real import command requires a complete successful receipt',()=>{
 const run=(cmd,args,opts)=>{
   assert.equal(opts.shell,false);assert.equal(args[0],'-I')
   assert.match(args.at(-1),/bilibili_api.*PIL.Image.*aiohttp/)
   assert.doesNotMatch(args.at(-1),/mcp.server/)
   return {status:0,stdout:'DSHM_IMPORT_OK\n'}
 }
 assert.ok(verifyDshmModules('/py',{run}))
 for(const result of [{status:1,stdout:'DSHM_IMPORT_OK'},{status:0,stdout:''},{error:Error()}])
   assert.equal(verifyDshmModules('/py',{run:()=>result}),false)
})
test('DSHM quick setup accepts lexical state without exposing a semantic success',()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const step=js.slice(js.indexOf('  const embeddingStepReady='),js.indexOf('\n',js.indexOf('  const embeddingStepReady=')))
 const ready=new Function('lexicalCompatibility','localEmbeddingEnabled','platformEnabled','embeddingPreparing','onboarding',step+'return embeddingStepReady()')
 assert.equal(ready(true,false,()=>false,false),true)
 assert.equal(ready(false,false,()=>false,false),false)
 assert.equal(ready(false,true,()=>false,false),true)
})

test('Harmony local page marker requires host runtime and loopback, including mapped IPv6',async()=>{
 const {mobileLocalManagementMode,renderMobileManagementPage}=await import('../lib/management-host-auth.mjs')
 const opts={platform:'ohos'},req=remoteAddress=>({socket:{remoteAddress},headers:{'user-agent':'Android'}})
 assert.equal(mobileLocalManagementMode(req('192.168.1.10'),opts),'unknown')
 assert.equal(mobileLocalManagementMode(req('::1'),{platform:'win32'}),'unknown')
 assert.match(renderMobileManagementPage('<html lang="zh-CN">',req('::ffff:127.0.0.1'),opts),/data-dshm-local-management="1"/)
})

test('production Harmony routes persist navigation, normalize the old switch and keep semantic state unavailable',async t=>{
 const {apply}=await import('../index.js')
 const {Readable}=await import('node:stream')
 const home=mkdtempSync(join(tmpdir(),'dshm-host-')),original=Object.getOwnPropertyDescriptor(process,'platform')
 let route
 t.after(()=>{Object.defineProperty(process,'platform',original);rmSync(home,{recursive:true,force:true})})
 Object.defineProperty(process,'platform',{value:'ohos',configurable:true})
 const ctx={get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},
   webServer:{register(x){if(x.path==='/api/bili-duty')route=x;return{dispose(){}}}},effect:f=>f(),settings:{describe(){return[]}}}
 apply(ctx,{})
 const request=async(path,payload,role='owner')=>{
   const req=Readable.from(payload?[Buffer.from(JSON.stringify(payload))]:[])
   Object.assign(req,{method:payload?'POST':'GET',url:'/api/bili-duty/'+path,headers:{host:'127.0.0.1:3080','x-dafeiyu-management-intent':'1'},socket:{remoteAddress:'127.0.0.1'}})
   let status,body
   await route.handler(req,{writeHead(n){status=n},end(s){body=String(s??'')}},{principal:{kind:role}})
   return {status,body}
 }
 const status=JSON.parse((await request('embedding/status')).body)
 assert.equal(status.compatibility,'dshm-lexical')
 assert.equal(status.index.ready,false)
 assert.equal((await request('embedding/install',{})).status,409)
 const look={theme:'sakura',placement:'top',navigation:'all',colorMode:'dark'}
 assert.equal((await request('management-appearance',look,'device')).status,403)
 assert.equal((await request('management-appearance',look)).status,200)
 const page=(await request('manage')).body
 assert.match(page,/data-navigation="all"/);assert.match(page,/data-color-mode="dark"/);assert.match(page,/data-dshm-local-management="1"/)
 const result=await request('config',{memeMemoryEnabled:false})
 assert.equal(result.status,200)
 assert.equal(JSON.parse((await request('config')).body).config.memeMemoryEnabled,true)
})

test('signed host Python wins, versioned command is discovered, and pip never touches host prefix',async t=>{
 const root=mkdtempSync(join(tmpdir(),'dshm-native-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const py=join(root,'host','bin','python3.12'),old=join(root,'.venv'),commands=[],stages=[]
 const options={cwd:root,venvRoot:old,env:{DSHM_RUNTIME_ROOT:join(root,'host')},requirements:'/requirements.txt',
  mirrors:['https://example.invalid/simple'],probe:path=>({ok:path===py,version:[3,12],reason:'python-executable-missing'}),
  inspect:path=>({ok:path===py}),spawn:async(...args)=>{commands.push(args);return 1},stage:(...args)=>stages.push(args),log(){}}
 const ready=await prepareDshmMainPython(options)
 assert.equal(ready.ok,true);assert.equal(ready.path,py);assert.equal(ready.source,'host')
 assert.deepEqual(commands,[]);assert.deepEqual(stages,[['environment',1],['packages',2],['verifying',3]])
 assert.equal((await prepareDshmMainPython({...options,explicit:'/missing/python'})).ok,false)
 assert.deepEqual(commands,[])
})
test('native smoke checks report only known import failure data, and reject unsigned or missing runtimes',()=>{
 const opts={cwd:'/project',env:{DSHM_LLAMA_SERVER:'/signed/bin/llama-server'},exists:()=>true}
 assert.equal(dshmLlamaServer({...opts,run:()=>({status:0,stdout:'version: b12110'})}),opts.env.DSHM_LLAMA_SERVER)
 assert.equal(dshmLlamaServer({...opts,run:()=>({status:126,stderr:'permission denied'})}),'')
 const failed=probeDshmModules('/python',{run:()=>({status:42,stdout:'DSHM_IMPORT_FAILED:{"module":"PIL.Image","type":"ImportError"}\n',stderr:'/private/path'})})
 assert.deepEqual(failed,{ok:false,reason:'dshm-import-failed',module:'PIL.Image',type:'ImportError'})
 assert.deepEqual(probeDshmModules('/python',{run:()=>({error:{code:'EACCES'}})}),{ok:false,reason:'dshm-exec-denied'})
 assert.equal(verifyDshmVenv('/python','/venv',{run:()=>({status:0,stdout:'DSHM_VENV_BAD'})}),false)
})
test('DSHM linked venv rejects unisolated prefix before pip and restores existing files',async t=>{
 const root=mkdtempSync(join(tmpdir(),'dshm-rollback-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const old=join(root,'.venv'),py=join(old,'bin','python'),host=join(root,'host','bin','python3')
 mkdirSync(join(old,'bin'),{recursive:true});writeFileSync(py,'OLD')
 const args=[]
 const result=await prepareDshmMainPython({explicit:host,venvRoot:old,cwd:root,env:{},requirements:'/requirements',mirrors:[],
  probe:()=>({ok:true,version:[3,12]}),inspect:()=>({ok:false,reason:'dshm-import-failed'}),isolated:()=>false,stage(){},log(){},
  spawn:async(cmd,argv)=>{args.push([cmd,...argv]);mkdirSync(join(old,'bin'),{recursive:true});writeFileSync(py,'NEW');return 0}})
 assert.equal(result.ok,false);assert.equal(args.length,1);assert.ok(args[0].includes('--symlinks'))
 assert.equal(readFileSync(py,'utf8'),'OLD')
})

test('DSHM wrapper restores only its py-site during isolated import checks',()=>{
 const env={DSHM_SANDBOX_HOME:'/sandbox',PYTHONPATH:'/unrelated',PATH:'/system/bin'}
 const run=(cmd,args)=>{
   assert.equal(args[0],'-I')
   assert.equal(args.at(-1),'/sandbox/py-site')
   assert.doesNotMatch(args.join(' '),/unrelated/)
   return {status:0,stdout:'DSHM_IMPORT_OK'}
 }
 assert.ok(probeDshmModules('/sandbox/bin/python3',{cwd:'/base',env,run}).ok)
 assert.ok(probeDshmModules('/other/bin/python3',{cwd:'/base',env,run:(cmd,args)=>{
   assert.notEqual(args.at(-1),'/sandbox/py-site');return {status:0,stdout:'DSHM_IMPORT_OK'}
 }}).ok)
})

test('old Python still starts but an upgraded DSHM wrapper has the complete dependencies',async()=>{
 const old='/old/bin/python3',wrapper='/sandbox/bin/python3',env={DSHM_SANDBOX_HOME:'/sandbox'}
 const prepared=await prepareDshmMainPython({configured:old,cwd:'/base',env,venvRoot:'/base/.venv',
   probe:p=>({ok:true,version:[3,12]}),inspect:p=>({ok:p===wrapper,reason:'dshm-import-failed'}),
   exists:p=>p===wrapper,spawn:()=>assert.fail('must reuse host'),stage(){},log(){}})
 assert.equal(prepared.path,wrapper);assert.equal(prepared.source,'host')
})

test('DSHM importable command bridge must complete MCP directory exchange and close',async()=>{
 const {verifyDshmTransport,mainMcpCatalog}=await import('../lib/dshm-runtime.mjs')
 for(const mode of ['verified','tools-missing','stdio-failed']){
   let closed=0
   const result=await verifyDshmTransport({python:'/sandbox/bin/python3',cwd:'/base',env:{},script:'/base/mcp_server.py',
     makeClient:opts=>{
       assert.equal(opts.env.BILI_MCP_TOOLS,'')
       assert.equal(mainMcpCatalog.length,67)
       for(const name of ['bili_check_credential','bili_search','bili_video_info'])assert.ok(mainMcpCatalog.includes(name))
       return {listToolNames:async()=>{
         if(mode==='stdio-failed')throw Error('no pipes')
         return mode==='tools-missing'?mainMcpCatalog.slice(1):mainMcpCatalog
       },stopAndWait:async()=>closed++}
     }})
   assert.equal(result,mode);assert.equal(closed,1)
 }
})

test('a one-shot host process closing stdin cannot crash the plugin or leave an installed receipt',async()=>{
 const {McpClient}=await import('../lib/mcp.mjs')
 const client=new McpClient({command:process.execPath,args:['-e','process.exit(90)']})
 try{await assert.rejects(()=>client.listToolNames(),error=>['worker-closed','send-failed'].includes(error.transportCode))}
 finally{await client.stopAndWait()}
 assert.equal(client.running,false)
})

test('DSHM per-start transport verification is deduplicated and stale results do not publish',async()=>{
 const {runInNewContext}=await import('node:vm')
 const {createInstanceWork}=await import('../lib/instance-shutdown.mjs')
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const code=src.slice(src.indexOf('  const refreshDshmTransport=async()=>{'),src.indexOf('  const asrRuntimeHealth='))
 let resolve,calls=0,python='/host/python3',stamp='one'
 const sandbox={dshmRuntimeStamp:()=>stamp,dshmTransportStamp:'',dshm:true,installing:false,instanceWork:createInstanceWork(),sessionIntegration:{getCapabilities:()=>({platform:true})},venvRuntimeHealth:()=>({ok:true}),dshmTransport:'unchecked',lastDshmTransport:'unchecked',dshmTransportPath:'',dshmTransportProbe:null,
  venvPython:()=>python,assertSecureMcp:()=>true,verifyDshmTransport:()=>{calls++;return new Promise(r=>{resolve=r})},stateDir:'/fixture',uvEnv:()=>({}),join}
 const refresh=runInNewContext(code+'\nrefreshDshmTransport',sandbox)
 const a=refresh(),b=refresh();assert.equal(calls,1);resolve('verified');await Promise.all([a,b])
 assert.equal(sandbox.dshmTransport,'verified');assert.equal(sandbox.dshmTransportPath,python)
 await refresh();assert.equal(calls,1)
 sandbox.dshmTransport='unchecked'
 const c=refresh();assert.equal(calls,2);sandbox.installing=true;resolve('stdio-failed');await c
 assert.equal(sandbox.dshmTransport,'unchecked')
 sandbox.installing=false
 const d=refresh();python='/new/python3';resolve('verified');await d
 assert.equal(sandbox.dshmTransport,'unchecked')
 const e=refresh();resolve('stdio-failed');await e
 assert.equal(sandbox.dshmTransport,'stdio-failed');assert.equal(sandbox.dshmTransportPath,python)
 await refresh();assert.equal(calls,4)
 sandbox.dshmTransport='unchecked'
 const changed=refresh();stamp='two';resolve('verified');await changed
 assert.equal(sandbox.dshmTransport,'unchecked')
 const disabled=refresh();sandbox.sessionIntegration.getCapabilities=()=>({platform:false});resolve('verified');await disabled
 assert.equal(sandbox.dshmTransport,'unchecked')
})

test('仅安装时探测替代包装器，不越过显式路径、版本、完整性或变化中的运行环境',async()=>{
 const {confirmDshmPython}=await import('../lib/dshm-runtime.mjs')
 const original='/old/python',wrapper='/host/bin/python3',calls=[]
 const options={prepared:{path:original,source:'host'},env:{DSHM_SANDBOX_HOME:'/host'},cwd:'/base',
   stamp:path=>path,integrity:()=>true,probe:()=>({ok:true,version:[3,12]}),inspect:()=>({ok:true}),
   verify:async({python})=>{calls.push(python);return python===original?'stdio-failed':'verified'}}
 assert.equal((await confirmDshmPython(options)).path,wrapper)
 assert.deepEqual(calls,[original,wrapper])
 for(const change of [{explicit:original},{version:'3.11'},{inspect:()=>({ok:false})},{prepared:{path:original,source:'venv'}}]){
   calls.length=0
   const result=await confirmDshmPython({...options,...change})
   assert.equal(result.transport,'stdio-failed');assert.equal(result.path,original);assert.deepEqual(calls,[original])
 }
 calls.length=0
 assert.equal((await confirmDshmPython({...options,integrity:()=>false})).transport,'integrity-failed')
 assert.deepEqual(calls,[])
 let revision=1
 await assert.rejects(confirmDshmPython({...options,stamp:()=>revision++,verify:async()=> 'verified'}),/核验期间变化/)
})

test('鸿蒙就绪绑定已核验解释器，原地替换后正负回执均须重新核验',async()=>{
 const {runInNewContext}=await import('node:vm')
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const code=src.slice(src.indexOf('  let dshmTransport='),src.indexOf('  // The upgrade recommendation is informational'))
 let epoch=1
 const s={dshm:true,venvPython:()=>'/host/python',existsSync:()=>true,missingVenvDeps:()=>[],storagePyEnv:()=>({}),
  mainPythonRuntimeProbe:()=>({ok:true}),probeDshmModules:()=>({ok:true}),stateDir:'/fixture',join,
  statSync:()=>({dev:1,ino:epoch,size:10,mtimeMs:1,ctimeMs:1})}
 const api=runInNewContext(code+"\n;({ready:venvReadyNow,check:venvRuntimeHealth,bind:value=>{dshmTransport=value;dshmTransportPath=venvPython();dshmTransportStamp=dshmRuntimeStamp(venvPython())}})",s)
 assert.equal(api.ready(),false)
 api.bind('verified');assert.equal(api.ready(),true)
 epoch++;assert.equal(api.ready(),false)
 api.bind('stdio-failed');assert.equal(api.check().ok,false)
 epoch++;assert.equal(api.check().ok,true);assert.equal(api.ready(),false)
 api.bind('verified');assert.equal(api.ready(),true)
})

test('宿主包装器缺少解释器时定位版本化 Python，失败只输出启动类别',async t=>{
 const root=mkdtempSync(join(tmpdir(),'phone-')),bin=join(root,'bin'),dir=join(root,'toolchain','python','bin')
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 for(const p of [bin,dir])mkdirSync(p,{recursive:true})
 const native=join(dir,'python3.12'),wrapper=join(bin,'python3'),env={DSHM_SANDBOX_HOME:root,PYTHONPATH:'unrelated'}
 const options={env,cwd:root,venvRoot:join(root,'.venv'),log(){},stage(){},spawn:()=>assert.fail('no pip')}
 const {dshmPythonEnv,confirmDshmPython}=await import('../lib/dshm-runtime.mjs')
 assert.equal(dshmPythonEnv(native,env).PYTHONPATH,join(root,'py-site'))
 assert.equal(dshmPythonEnv(join(dir,'python3'),env).PYTHONPATH,join(root,'py-site'))
 assert.equal(dshmLlamaServer({env,cwd:root,exists:p=>p===join(dir,'llama-server'),run:()=>assert.fail()}),'')
 assert.equal(dshmPythonEnv(join(root,'other','python3.12'),env),env)
 const probe=path=>path===native?{ok:true,version:[3,12]}:{ok:false,reason:'python-process-start-failed',startCode:'ENOENT'}
 assert.equal(dshmPython({...options,probe}).path,native)
 const denied=await prepareDshmMainPython({...options,probe:path=>path===native?{ok:false,reason:'python-process-start-failed',startCode:'EACCES'}:probe(path)})
 assert.match(denied.reason,/loader-missing.*exec-denied/);assert.ok(!denied.reason.includes(root))
 if(process.platform!=='win32'){
   writeFileSync(wrapper,'#!/missing/phone/sh\n',{mode:0o700})
   writeFileSync(native,'denied',{mode:0o600})
   const blocked=await prepareDshmMainPython(options)
   assert.match(blocked.reason,/loader-missing.*exec-denied/)
 }
 writeFileSync(native,'fixture')
 const calls=[]
 const result=await confirmDshmPython({...options,prepared:{path:wrapper,source:'host'},probe,
   inspect:()=>({ok:true}),stamp:p=>p,integrity:()=>true,verify:async({python})=>{
     calls.push(python);return python===native?'verified':'stdio-failed'
   }})
 assert.deepEqual(calls,[wrapper,native]);assert.equal(result.path,native)
})

test('无 WebAssembly 的鸿蒙扫码只访问固定 HTTPS 接口，保留多条 Cookie 并拒绝重定向',async t=>{
 const https=(await import('node:https')).default
 const {syncBuiltinESMExports}=await import('node:module')
 const {Readable}=await import('node:stream')
 const {EventEmitter}=await import('node:events')
 const platform=Object.getOwnPropertyDescriptor(process,'platform'),wasm=Object.getOwnPropertyDescriptor(globalThis,'WebAssembly')
 const get=https.get
 t.after(()=>{https.get=get;syncBuiltinESMExports();Object.defineProperty(process,'platform',platform);if(wasm)Object.defineProperty(globalThis,'WebAssembly',wasm)})
 const {loginStart,loginPoll}=await import('../lib/login.mjs')
 Object.defineProperty(process,'platform',{value:'ohos',configurable:true})
 delete globalThis.WebAssembly
 const calls=[]
 https.get=(url,opts,cb)=>{
   assert.ok(opts.signal);calls.push(new URL(url))
   const data=[{qrcode_key:'one',url:'opaque'},{code:86101},{code:0},{b_3:'fake'}][calls.length-1]
   const response=Readable.from([Buffer.from(JSON.stringify({data}))])
   response.complete=true;response.statusCode=data?200:302
   response.headers={'set-cookie':['SESSDATA=a; Secure','bili_jct=b; Secure','DedeUserID=7']}
   queueMicrotask(()=>cb(response))
   return new EventEmitter()
 }
 syncBuiltinESMExports()
 assert.equal((await loginStart()).key,'one')
 assert.equal((await loginPoll('one&other=1')).state,'waiting')
 assert.equal(calls[1].searchParams.get('qrcode_key'),'one&other=1')
 assert.deepEqual((await loginPoll('one')).credential,{sessdata:'a',bili_jct:'b',dedeuserid:'7',buvid3:'fake'})
 await assert.rejects(loginStart(),/响应异常/)
 assert.deepEqual(calls.map(u=>u.origin),[0,1,2,3,4].map(i=>i===3?'https://api.bilibili.com':'https://passport.bilibili.com'))
})

test('decoder capability requires full production receipt, explicit binary never masked',async()=>{
 const {probeDshmDecoder,selectDshmAsr}=await import('../lib/video-dependencies.mjs')
 const options={python:'/signed/python',cwd:'/fixture',env:{BILI_DSHM_INTERNAL_STDIO:'1'}}
 let calls=0
 const execute=async(cmd,args,opts)=>{
   calls++;assert.equal(cmd,options.python);assert.equal(args.at(-1),'--decoder-selftest')
   assert.equal(opts.shell,false);assert.equal(opts.timeout,30000)
   assert.equal(opts.env.BILI_DSHM_INTERNAL_STDIO,'1')
   return {stdout:JSON.stringify({ok:true,backend:'pyav',indexed:true,decoded:true,focused:true})}
 }
 const result=await probeDshmDecoder({...options,execute})
 assert.deepEqual(result.decodeTest,{ok:true,backend:'pyav',indexed:true,decoded:true,focused:true})
 assert.equal((await probeDshmDecoder({...options,execute,binary:'/invalid/ffmpeg'})).available,false)
 assert.equal(calls,1)
 for(const stdout of ['{"ok":true,"backend":"pyav","decoded":true}','not-json']){
   assert.equal((await probeDshmDecoder({...options,execute:async()=>({stdout})})).decodeTest.ok,false)
 }
 const paths=[]
 const args={managed:'/stale',main:'/host',exists:()=>true,probe:python=>{paths.push(python);return {ok:python==='/host'}}}
 assert.equal(selectDshmAsr(args).python,'/host')
 assert.deepEqual(paths,['/stale','/host'])
 paths.length=0
 assert.equal(selectDshmAsr({...args,probe:()=>({ok:false})}).result.ok,false)
 assert.equal(selectDshmAsr({...args,exists:()=>false}).result.ok,false)
})

test('pinned embedding weight follows only HF HTTPS CDN redirects with range, never business headers',async()=>{
 const {fetchPinnedHfWeight,EMBEDDING_MODEL_ASSET}=await import('../lib/embedding-runtime-manager.mjs')
 const calls=[]
 const headers={Range:'bytes=8-',Cookie:'secret',Authorization:'secret'}
 const reply=(status,location)=>({status,headers:{get:()=>location},body:{cancel:async()=>{}}})
 const fetchImpl=async(url,opts)=>{calls.push([url,opts]);return calls.length===1?reply(302,'https://cas-bridge.xethub.hf.co/file'):reply(206,null)}
 const result=await fetchPinnedHfWeight(EMBEDDING_MODEL_ASSET.url,{headers,fetchImpl})
 assert.equal(result.status,206);assert.equal(calls.length,2)
 for(const [,opts] of calls){assert.equal(opts.redirect,'manual');assert.deepEqual(opts.headers,{'Accept-Encoding':'identity',Range:'bytes=8-'})}
 for(const url of ['http://cdn.hf.co/file','https://hf.co.invalid/file','https://secret@cas-bridge.xethub.hf.co/file','https://127.0.0.1/a']){
   let n=0
   await assert.rejects(fetchPinnedHfWeight(EMBEDDING_MODEL_ASSET.url,{fetchImpl:async()=>{n++;return reply(302,url)}}),/redirect refused/)
   assert.equal(n,1)
 }
 const controller=new AbortController();controller.abort()
 await assert.rejects(fetchPinnedHfWeight(EMBEDDING_MODEL_ASSET.url,{signal:controller.signal,fetchImpl:()=>assert.fail()}))
})
