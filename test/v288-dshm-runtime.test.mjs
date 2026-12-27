import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createFirstStart} from '../lib/first-start.mjs'
import {isDshmRuntime,dshmPython,verifyDshmModules} from '../lib/dshm-runtime.mjs'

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
   assert.match(args.at(-1),/mcp.server.*PIL.Image.*aiohttp/)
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
 const look={theme:'sakura',placement:'top',navigation:'all'}
 assert.equal((await request('management-appearance',look,'device')).status,403)
 assert.equal((await request('management-appearance',look)).status,200)
 const page=(await request('manage')).body
 assert.match(page,/data-navigation="all"/);assert.match(page,/data-dshm-local-management="1"/)
 const result=await request('config',{memeMemoryEnabled:false})
 assert.equal(result.status,200)
 assert.equal(JSON.parse((await request('config')).body).config.memeMemoryEnabled,true)
})
