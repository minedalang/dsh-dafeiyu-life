import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync,existsSync,utimesSync,symlinkSync,statSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {inflateRawSync} from 'node:zlib'
import {createServer} from 'node:http'
import {once,EventEmitter} from 'node:events'
import {collectManagementDiagnostics} from '../lib/management-diagnostics.mjs'
import {createRuntimeLogArchive,saveGoRuntimeReport} from '../lib/runtime-log-archive.mjs'
import {readRuntimeLogs} from '../lib/runtime-log-view.mjs'
import {Readable} from 'node:stream'
import {apply} from '../index.js'

const root=join(import.meta.dirname,'..')
const pythonExecutable=process.env.PYTHON||'python3'
const exporter=readFileSync(join(root,'tools','导出B站日志.bat'),'utf8').replace(/\r\n/g,'\n')
const start=exporter.indexOf("  $pythonBody = @'\n")
const end=exporter.indexOf("\n'@\n  [System.IO.File]::WriteAllText($helper",start)
assert.ok(start>0&&end>start,'Find embedded offline diagnostic helper')
const python=exporter.slice(start+"  $pythonBody = @'\n".length,end)

async function helper(t,url,{prepare=()=>{},full=false,binary=false,excludePrivate=false,expected=0,snapshotFile=''}={}){
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-live-export-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const duty=join(dir,'duty'),out=join(dir,'out')
 mkdirSync(duty);mkdirSync(out)
 await prepare({dir,duty,out})
 const file=join(dir,'helper.py');writeFileSync(file,python)
 const child=spawn(pythonExecutable,[file,duty,out,url||''],{env:{...process.env,BILI_EXPORT_LIVE_SNAPSHOT_FILE:snapshotFile,BILI_EXPORT_FULL_MEMORY:full?'1':'0',BILI_EXPORT_EXCLUDE_PRIVATE:excludePrivate?'1':'0',BILI_EXPORT_BINARY_EVIDENCE:binary?'1':'0',HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1'},stdio:['ignore','ignore','pipe']})
 let stderr='';child.stderr.on('data',v=>{stderr+=v.toString()})
 const [code]=await once(child,'close')
 assert.equal(code,expected,stderr.slice(-1500))
 const read=name=>JSON.parse(readFileSync(join(out,'_diagnostics',name),'utf8'))
 return {out,read}
}

test('direct developer BAT retains full business evidence but excludes private thought recovery and transcripts',async t=>{
 const header=exporter.split(':parse_args')[0];
 assert.match(header,/set "BILI_EXPORT_FULL_MEMORY=1"/);assert.match(header,/set "BILI_EXPORT_EXCLUDE_PRIVATE=0"/);
 assert.doesNotMatch(exporter,/Include full memory diagnostics\? \[Y\/N\]/);
 const raw=JSON.stringify({people:{123:{seen:['123:message'],history:[{text:'PRIVATE ORIGINAL'}]}}});
 const queue=JSON.stringify({rows:[{uid:'123',id:'123:message',text:'PRIVATE ORIGINAL'}]});
 const prepare=({duty})=>{const runtime=join(duty,'accounts','123','runtime');mkdirSync(runtime,{recursive:true});const recovery=join(duty,'instant-thought-recovery');mkdirSync(recovery);writeFileSync(join(recovery,'history-aaaaaaaaaaaaaaaa.json'),'LOCAL THOUGHT');writeFileSync(join(runtime,'dm-autoreply-state.json'),raw);writeFileSync(join(runtime,'dm-life-inbox.json'),queue);writeFileSync(join(duty,'bili_credential.json'),'DO NOT EXPORT');writeFileSync(join(duty,'model-raw-debug.jsonl'),'{"phase":"request","text":"PRIVATE ORIGINAL"}\n');writeFileSync(join(duty,'model-raw-debug.previous.jsonl'),'{"phase":"response","text":"RAW RESPONSE"}\n');};
 const result=await helper(t,'',{prepare,full:true});
 const account=join(result.out,'_expanded-state','accounts','123','runtime');
 assert.equal(readFileSync(join(account,'dm-autoreply-state.json'),'utf8'),raw);assert.equal(readFileSync(join(account,'dm-life-inbox.json'),'utf8'),queue);
 assert.equal(existsSync(join(result.out,'_expanded-state','bili_credential.json')),false);
 for(const name of ['instant-thought-recovery','model-raw-debug.jsonl','model-raw-debug.previous.jsonl'])
   assert.equal(existsSync(join(result.out,'_expanded-state',name)),false);
 assert.ok(exporter.includes("if ($file.Name -in @('model-raw-debug.jsonl','model-raw-debug.previous.jsonl')) { continue }"));
 const business=await helper(t,'',{prepare,full:true,excludePrivate:true});assert.equal(existsSync(join(business.out,'_expanded-state')),false);
});

test('live exporter requests only the fixed read-only loopback endpoint and limits output',async t=>{
 let urls=[]
 const server=createServer((req,res)=>{
   urls.push(req.url)
   res.writeHead(200,{'content-type':'application/json'})
   res.end(JSON.stringify({ok:true,schemaVersion:1,observedAt:1800000000000,processUptimeSeconds:123,pluginVersion:"2.8.3-dev.35",
     secret:'SHOULD_NOT_EXPORT',config:{cookie:'SHOULD_NOT_EXPORT'},
     dshmRuntime:{arch:'arm64',wasm:false,nativeServer:false,semanticBackend:'llama-cpp-stdio',semanticStandby:true,semanticReady:true,semanticIndexReady:true,basic:true,verifiedTools:0,asrImports:false,nodeWatchSqlite:true,transport:'unchecked',lastAttempt:'stdio-failed',probe:'healthy',python:'3.12',module:'SHOULD_NOT_EXPORT',path:'SHOULD_NOT_EXPORT'},
     planner:{running:false,executing:true,busy:true,masterEnabled:true,enabled:true,expected:true,mode:'active',nextDecisionAt:1800000060000,
       schedulerPulse:{checks:42,lastCheckAt:1800000000000,lastModelTurnAt:1799999900000,stale:true,lastSkipReason:'outside-hours',secret:'SHOULD_NOT_EXPORT'}},
     interaction:{repliesEnabled:false,notificationReceive:{phase:'push',identity:'verified',connection:'receiving',productionConnected:true,observerAttached:true,receivedFrames:12,lastFrameAt:1800000000000,officialHints:1,lastOfficialHintAt:1799999999000,lastDmCounterIncreaseAt:1799999999000,dmBaseline:false,dmBaselineSource:'http-verified-connection',dmBaselineWait:null,socialBaseline:false,socialBaselineSource:null,socialBaselineWait:'waiting-http-baseline',readProtection:{blocked:false,retryAt:0,dmIntervalMinutes:5,private:'SHOULD_NOT_EXPORT'},restrictionKind:'SHOULD_NOT_EXPORT',retryAt:1800003600000,retryState:'hourly-wait',retryTrigger:'hourly',retryReason:'SHOULD_NOT_EXPORT',secret:'SHOULD_NOT_EXPORT'},notificationTransport:{dm:'push',social:'http',observedAt:1800000000000,adapterConfigured:true,recoveryPending:true,secret:'SHOULD_NOT_EXPORT'},checks:{dm:{polling:false,lastStartedAt:1800000000000,lastResult:'ok',uid:'SHOULD_NOT_EXPORT'},dmOwner:{enabled:true,polling:false,intervalSeconds:30,nextAt:1800000030000,uid:'SHOULD_NOT_EXPORT'}}}}))
 })
 server.listen(0,'127.0.0.1');await once(server,'listening')
 t.after(()=>server.close())
 const url=`http://127.0.0.1:${server.address().port}/api/bili-duty/manage?tab=activity`
 const {read,out}=await helper(t,url)
 const availability=read('live-status-availability.json')
 assert.equal(availability.captured,true)
 assert.equal(availability.schedulerRunning,false)
 assert.equal(availability.schedulerExecuting,true)
 assert.equal(availability.schedulerExpected,true)
 assert.equal(availability.schedulerStale,true)
 const live=read('live-status-snapshot.json')
 assert.equal(live.pluginVersion,"2.8.3-dev.35")
 assert.deepEqual(live.dshmRuntime,{arch:'arm64',wasm:false,nativeServer:false,semanticBackend:'llama-cpp-stdio',semanticStandby:true,semanticReady:true,semanticIndexReady:true,basic:true,verifiedTools:0,asrImports:false,nodeWatchSqlite:true,transport:'unchecked',lastAttempt:'stdio-failed',probe:'healthy',python:'3.12'})
 assert.equal(availability.pluginVersion,live.pluginVersion)
 assert.equal(live.pollChecks.dmOwner.intervalSeconds,30)
 assert.equal(live.pollChecks.dmOwner.nextAt,1800000030000)
 assert.equal(live.scheduler.running,false)
 assert.equal(live.scheduler.executing,true)
 assert.equal(live.scheduler.schedulerPulse.checks,42)
 assert.equal(live.notificationReceive.receivedFrames,12);assert.equal(live.notificationReceive.productionConnected,true);assert.equal(live.notificationReceive.lastDmCounterIncreaseAt,undefined)
 assert.equal(live.notificationReceive.dmBaselineSource,'http-verified-connection')
 assert.equal(live.notificationReceive.dmBaseline,false);assert.equal(live.notificationReceive.dmBaselineWait,null)
 assert.equal(live.notificationReceive.socialBaselineSource,null);assert.equal(live.notificationReceive.socialBaselineWait,'waiting-http-baseline')
 assert.deepEqual(live.notificationReceive.readProtection,{blocked:false,retryAt:0,dmIntervalMinutes:5})
 assert.equal(live.notificationReceive.restrictionKind,undefined)
 assert.equal(live.notificationReceive.retryAt,1800003600000);assert.equal(live.notificationReceive.retryState,'hourly-wait');assert.equal(live.notificationReceive.retryTrigger,'hourly');assert.equal(live.notificationReceive.retryReason,undefined)
 assert.deepEqual(live.notificationTransport,{dm:'push',social:'http',adapterConfigured:true,recoveryPending:true,observedAt:1800000000000});assert.equal(live.interactionRepliesEnabled,false)
 assert.deepEqual(urls,['/api/bili-duty/life-agent/scheduler-snapshot'])
 assert.doesNotMatch(JSON.stringify(live),/SHOULD_NOT_EXPORT/)
})

test('missing or unsafe status URL does not silently claim a live timer',async t=>{
 const noUrl=await helper(t,'')
 assert.equal(noUrl.read('live-status-availability.json').captured,false)
 const unsafe=await helper(t,'https://example.com/api/bili-duty/manage')
 assert.equal(unsafe.read('live-status-availability.json').captured,false)
 assert.equal(unsafe.read('live-status-availability.json').reason,'ValueError')
})

test('scheduler exporter rejects redirected localhost status and never follows the Location target',async t=>{
 let count=0
 const server=createServer((req,res)=>{
   count++
   res.writeHead(302,{location:'https://example.com/exfiltrate'})
   res.end('redirect')
 })
 server.listen(0,'127.0.0.1');await once(server,'listening')
 t.after(()=>server.close())
 const result=await helper(t,`http://127.0.0.1:${server.address().port}/api/bili-duty/manage`)
 assert.deepEqual(result.read('live-status-availability.json'),{requested:true,captured:false,reason:'HTTPError',httpStatus:302})
 assert.equal(count,1)
})

test('standalone exporter preserves the HTTP rejection status without leaking any response content or retrying',async t=>{
 let status=401,calls=0
 const server=createServer((req,res)=>{calls++;res.writeHead(status,{'Content-Type':'application/json','X-Private':'SECRET_HEADER'});res.end('{"error":"SECRET_BODY"}')})
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close())
 const url=`http://127.0.0.1:${server.address().port}/api/bili-duty/manage`
 for(const code of [401,403,404,503]){
  status=code;const {out,read}=await helper(t,url)
  assert.deepEqual(read('live-status-availability.json'),{requested:true,captured:false,reason:'HTTPError',httpStatus:code})
  assert.equal(existsSync(join(out,'_diagnostics','live-status-snapshot.json')),false)
 }
 assert.equal(calls,4)
})

test('runtime scheduler endpoint reports the actual timer without ensureStarted side effect',async t=>{
 const home=mkdtempSync(join(tmpdir(),'dafeiyu-live-endpoint-'))
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 let handler
 apply({get:key=>key==='dshHomePath'?(...p)=>join(home,...p):undefined,
  logger:{info(){},warn(){}},tools:{register(){}},
  connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},
  effect:fn=>fn(),settings:{describe(){return []}}},{})
 const request=async (path,{method='GET',body,origin='http://127.0.0.1:8761'}={})=>{
  const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);req.method=method;req.url='/api/bili-duty/'+path
  req.headers={host:'127.0.0.1:8761',origin,'content-type':'application/json','x-dafeiyu-management-intent':'1'}
  let code,output
  await handler(req,{writeHead(c){code=c},end(s){output=JSON.parse(s)}})
  return {code,output}
 }
 const requestRaw=async (path,{method='POST',origin='http://127.0.0.1:8761',peer,body,remoteAddress='127.0.0.1',intent=true}={})=>{
  const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);req.method=method;req.url='/api/bili-duty/'+path
  req.socket={remoteAddress}
  req.headers={host:'127.0.0.1:8761',origin,'content-type':'application/json',...(method==='POST'&&intent?{'x-dafeiyu-management-intent':'1'}:{})}
  let code,headers={},output=Buffer.alloc(0)
  await handler(req,{writeHead(c,h={}){code=c;headers=h},end(s){output=Buffer.isBuffer(s)?s:Buffer.from(s||'')}},peer)
  return {code,headers,output}
 }
 const sampled=JSON.parse(readFileSync(join(home,'bili-duty','runtime-scheduler-snapshot.json'),'utf8'));assert.equal(sampled.schemaVersion,1);assert.equal(typeof sampled.planner.running,'boolean');assert.equal(typeof sampled.interaction.notificationReceive.nativeReceive.heartbeatConfirmed,'boolean')
 const first=await request('life-agent/scheduler-snapshot')
 assert.equal(first.code,200)
 assert.equal(first.output.schemaVersion,1)
 assert.equal(first.output.pluginVersion,JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version)
 assert.equal(typeof first.output.interaction.checks.dmOwner.enabled,'boolean')
 assert.equal(typeof first.output.interaction.checks.dmOwner.intervalSeconds,'number')
 assert.ok(!Object.hasOwn(first.output.interaction.checks.dmOwner,'uid'))
 assert.equal(typeof first.output.planner.running,'boolean')
 assert.equal(typeof first.output.planner.executing,'boolean')
 assert.equal(typeof sampled.planner.executing,'boolean')
 assert.equal(typeof first.output.planner.schedulerPulse.stale,'boolean')
 assert.ok(!Object.hasOwn(first.output,'config'))
 assert.ok(!Object.hasOwn(first.output,'account'))
 assert.equal((await requestRaw('life-agent/scheduler-snapshot',{method:'GET',peer:{principal:{kind:'guest'}}})).code,403)
 assert.equal((await requestRaw('life-agent/scheduler-snapshot',{method:'GET',origin:'https://evil.example'})).code,403)
 assert.equal(typeof first.output.interaction.notificationTransport.recoveryPending,'boolean')
 const logRoot=join(home,'bili-duty');writeFileSync(join(logRoot,'duty.log'),'API_RAW_DUTY_LOG\n')
 const simple=await requestRaw('runtime-logs-export')
 assert.equal(simple.code,200);assert.match(simple.headers['Content-Type']||simple.headers['content-type'],/application\/zip/)
 assert.equal(simple.output.readUInt32LE(0),0x04034b50)
 assert.match([...unzipEntries(simple.output).values()].map(x=>x.toString()).join('\n'),/API_RAW_DUTY_LOG/)
 // A phone delivery does not turn the old HTTP ticket into an authorization.
 const savedMarker=process.env.DSH_GO_RUNTIME_ROOT
 try{
  delete process.env.DSH_GO_RUNTIME_ROOT
  assert.equal((await requestRaw('runtime-logs-export?delivery=phone',{body:{confirmation:'EXPORT_TO_PHONE'}})).code,403)
  process.env.DSH_GO_RUNTIME_ROOT='/go-fixture'
  assert.equal((await requestRaw('runtime-logs-export?delivery=phone',{body:{confirmation:'EXPORT_TO_PHONE'},remoteAddress:'192.0.2.1'})).code,403)
  assert.equal((await requestRaw('runtime-logs-export?delivery=phone',{body:{confirmation:'EXPORT_TO_PHONE'},peer:{principal:{kind:'guest'}}})).code,403)
  assert.equal((await requestRaw('runtime-logs-export?delivery=phone',{body:{confirmation:'EXPORT_TO_PHONE'},origin:'https://evil.example'})).code,403)
  assert.equal((await requestRaw('runtime-logs-export?delivery=phone',{body:{confirmation:'EXPORT_TO_PHONE'},origin:'',intent:false})).code,403)
  if(process.platform==='linux')assert.equal((await requestRaw('runtime-logs-export?delivery=phone',{body:{}})).code,400)
  assert.equal((await requestRaw('runtime-diagnostics-export?delivery=phone',{body:{confirmation:'EXPORT_PRIVATE_MEMORY_DIAGNOSTICS',phoneConfirmation:'EXPORT_TO_PHONE'}})).code,403)
  assert.equal((await requestRaw('runtime-diagnostics-export?delivery=phone',{body:{confirmation:'EXPORT_BUSINESS_LOGS'}})).code,403)
 }finally{if(savedMarker===undefined)delete process.env.DSH_GO_RUNTIME_ROOT;else process.env.DSH_GO_RUNTIME_ROOT=savedMarker}
 const prepared=await requestRaw('runtime-logs-export?delivery=link');assert.equal(prepared.code,200)
 const download=prepared.headers['X-Dafeiyu-Report-Download'];assert.match(download,/^\/api\/bili-duty\/runtime-report-download\?ticket=/)
 const local=download.slice('/api/bili-duty/'.length)
 const attachment=await requestRaw(local,{method:'GET',origin:''});assert.equal(attachment.code,200);assert.equal(attachment.headers['Cache-Control'],'no-store');assert.deepEqual(attachment.output,prepared.output)
 assert.equal((await requestRaw(local,{method:'GET',origin:'https://evil.example'})).code,403)
 assert.equal((await requestRaw(local,{method:'GET',peer:{principal:{kind:'guest'}}})).code,403)
 assert.equal((await requestRaw('runtime-report-download?ticket=invalid',{method:'GET'})).code,404)
 assert.equal((await requestRaw('runtime-logs-export')).code,200)
 assert.equal((await requestRaw(local,{method:'GET'})).code,410)

 assert.equal((await request('runtime-diagnostics-export',{method:'POST',body:{confirmation:'EXPORT_PRIVATE_DIAGNOSTICS'},origin:'https://example.invalid'})).code,403)
 assert.equal((await request('runtime-diagnostics-export',{method:'POST',body:{confirmation:'EXPORT_PRIVATE_MEMORY_DIAGNOSTICS'},origin:'https://example.invalid'})).code,403)
 assert.equal((await request('runtime-diagnostics-export',{method:'POST',body:{confirmation:'not-confirmed'}})).code,400)
 if(process.platform!=='win32')assert.equal((await request('runtime-diagnostics-export',{method:'POST',body:{confirmation:'EXPORT_PRIVATE_DIAGNOSTICS'}})).code,503)
 if(process.platform==='linux'){
  const portable=await requestRaw('runtime-diagnostics-export?delivery=link',{body:{confirmation:'EXPORT_BUSINESS_LOGS'}});assert.equal(portable.code,200,portable.output.toString().slice(0,200));
  const path=portable.headers['X-Dafeiyu-Report-Download'].slice('/api/bili-duty/'.length);const file=await requestRaw(path,{method:'GET',origin:''});assert.deepEqual(file.output,portable.output);assert.match(file.headers['Content-Disposition'],/portable-diagnostics/);
 }

 const p=readFileSync(join(root,'index.js'),'utf8')
 const body=p.slice(p.indexOf("if(req.method==='GET'&&path==='/api/bili-duty/life-agent/scheduler-snapshot')"),
  p.indexOf("if(req.method==='GET'&&path==='/api/bili-duty/autonomous-planner')"))
 assert.doesNotMatch(body,/ensureStarted\(|\.tick\(/)
})


test('explicit full memory export follows verified relocated core and memory partition, preserves raw evidence and excludes auth and model files',async t=>{
 let target,mem
 const json=(p,o)=>writeFileSync(p,JSON.stringify(o))
 const {out,read}=await helper(t,'',{full:true,prepare:async({dir,duty})=>{
  target=join(dir,'active-core');mem=join(dir,'active-memory');mkdirSync(target);mkdirSync(mem)
  json(join(dir,'.bili-duty-location-v1.json'),{version:1,source:duty,target,nonce:'core'})
  json(join(target,'.bili-duty-migration-v1.json'),{version:1,source:duty,target,nonce:'core',ok:true})
  json(join(target,'storage-layout-v1.json'),{version:1,domains:{memory:{target:mem,nonce:'memory',mode:'copy'}}})
  json(join(mem,'.dafeiyu-storage-domain-v1.json'),{version:1,base:target,target:mem,domain:'memory',nonce:'memory',mode:'copy',verified:true})
  for(const base of [target,duty,mem])mkdirSync(join(base,'life-memory'))
  json(join(duty,'life-memory','episodic.json'),{episodes:['stale-original']});json(join(target,'life-memory','episodic.json'),{episodes:['stale-core']})
  json(join(mem,'life-memory','episodic.json'),{episodes:['private fixture'],associations:[{type:'concept'}],pendingVisualDetails:[]})
  mkdirSync(join(mem,'life-memory','details','v1','test'),{recursive:true})
  json(join(mem,'life-memory','details','v1','test','episode.json'),{content:'actual detail fixture'})
  for(const name of ['long-term-memory','detail-protection','embedding-memory-index'])mkdirSync(join(mem,name))
  json(join(mem,'long-term-memory','dafeiyu.json'),{memories:[{text:'owner-only fixture'}]})
  json(join(mem,'detail-protection','revocations-v1.json'),{revoked:['test']})
  writeFileSync(join(mem,'embedding-memory-index','vectors-test.f32'),Buffer.from([1,2,3,4]))
  writeFileSync(join(mem,'embedding-memory-index','vectors-v2.sqlite3'),Buffer.from([1,2,3,4]))
  writeFileSync(join(mem,'embedding-memory-index','vectors-v2.sqlite3-journal'),Buffer.from([1,2,3,4]))
  json(join(mem,'embedding-memory-index','manifest.json'),{vectorFile:'vectors-test.f32',entries:[{id:'memory'}]})
  writeFileSync(join(mem,'life-memory','details','v1','test','evidence.jpg'),'actual memory attachment')
  for(const [folder,file] of [['life-video-gallery/test','storyboard-00.jpg'],['vision-perception-captures/test','storyboard-01.JPG'],['comment-memes/test','meme.png'],['dafeiyu-scene-test','public-video.mp4']]){
   mkdirSync(join(target,folder),{recursive:true});writeFileSync(join(target,folder,file),'asset');json(join(target,folder,'manifest.json'),{evidence:'retained metadata'})
  }
  mkdirSync(join(target,'.vision-retired-old'));writeFileSync(join(target,'.vision-retired-old','package.py'),'isolated runtime')
  mkdirSync(join(target,'.vision-env-old'));writeFileSync(join(target,'.vision-env-old','package.py'),'unused runtime')
  mkdirSync(join(target,'__pycache__'));writeFileSync(join(target,'__pycache__','test.pyc'),'cache')
  writeFileSync(join(target,'bili-duty-logs-old.zip'),'previous export')
  json(join(target,'neural-recall-activity.json'),{paths:[],activities:[{state:'no-association'}]})
  mkdirSync(join(target,'life-decision-traces','test'),{recursive:true});json(join(target,'life-decision-traces','test','trace.json'),{at:123,steps:[{type:'context-evidence',kind:'ai-visual-association',code:'ai-association-offered',provided:3},{type:'context-evidence',kind:'ai-visual-association',code:'ai-association-confirmed',observations:1},{type:'context-evidence',kind:'visual-association',code:'original-comment',candidateCount:2,provided:1,observations:0}]})
  json(join(target,'config.json'),{name:'fish',apiKey:'FAKE_AUTH_SECRET',nested:{password:'FAKE_AUTH_SECRET'}})
  json(join(target,'bili_credential.json'),{cookie:'FAKE_AUTH_SECRET'})
  json(join(target,'account-login-pending.json'),{cookie:'FAKE_AUTH_SECRET'})
  mkdirSync(join(target,'disaster-history'));json(join(target,'disaster-history','source-1.json'),{private:'backup fixture'})
  writeFileSync(join(target,'model.gguf'),'fake model')
  mkdirSync(join(target,'accounts','test'),{recursive:true});json(join(target,'accounts','test','owner-dm-agent.json'),{messages:['private chat fixture']})
  const child=spawn(pythonExecutable,['-c',"import sqlite3,sys; c=sqlite3.connect(sys.argv[1]);c.execute('create table t(v)');c.execute('insert into t values (1)');c.commit();c.close()",join(mem,'life-memory','example.db')]);assert.equal((await once(child,'close'))[0],0)
 }})
 const diag=read('association-diagnostics.json');assert.equal(diag.eventCounts['ai-visual-association/ai-association-offered'],1);assert.equal(diag.reportedTotals['ai-visual-association/ai-association-confirmed/observations'],1);assert.equal(diag.reportedTotals['visual-association/original-comment/candidateCount'],2);assert.equal(diag.reportedTotals['visual-association/original-comment/provided'],1)
 const coverage=read('memory-export-coverage.json');assert.equal(coverage.complete,true,JSON.stringify(coverage.errors));assert.equal(coverage.coreRoot,target);assert.equal(coverage.memoryRoot,mem)
 assert.equal(coverage.episodic.associations,1);assert.deepEqual(coverage.recallActivity.states,{'no-association':1})
 const raw=join(out,'_expanded-state'),load=name=>JSON.parse(readFileSync(join(raw,name),'utf8'))
 assert.deepEqual(load('life-memory/episodic.json').episodes,['private fixture']);assert.equal(load('life-memory/details/v1/test/episode.json').content,'actual detail fixture')
 assert.equal(load('long-term-memory/dafeiyu.json').memories[0].text,'owner-only fixture');assert.equal(load('accounts/test/owner-dm-agent.json').messages[0],'private chat fixture')
 assert.equal(load('config.json').apiKey,'[credential excluded]');assert.equal(load('config.json').nested.password,'[credential excluded]');assert.equal(load('config.json').name,'fish')
 assert.equal(existsSync(join(raw,'bili_credential.json')),false);assert.equal(existsSync(join(raw,'account-login-pending.json')),false);assert.equal(existsSync(join(raw,'disaster-history','source-1.json')),false);assert.equal(existsSync(join(raw,'model.gguf')),false)
 assert.equal(existsSync(join(raw,'embedding-memory-index','vectors-test.f32')),false)
 assert.equal(load('embedding-memory-index/manifest.json').vectorFile,'vectors-test.f32');assert.equal(existsSync(join(out,'sqlite-snapshots/embedding-memory-index/vectors-v2.sqlite3')),false);assert.equal(existsSync(join(raw,'embedding-memory-index/vectors-v2.sqlite3-journal')),false)
 assert.equal(readFileSync(join(raw,'life-memory/details/v1/test/evidence.jpg'),'utf8'),'actual memory attachment')
 for(const [folder,file] of [['life-video-gallery/test','storyboard-00.jpg'],['vision-perception-captures/test','storyboard-01.JPG'],['comment-memes/test','meme.png'],['dafeiyu-scene-test','public-video.mp4']]){
  assert.equal(existsSync(join(raw,folder,file)),false);assert.equal(load(folder+'/manifest.json').evidence,'retained metadata')
  assert.ok(coverage.skipped.some(row=>row.path===folder+'/'+file&&row.bytes===5&&row.reason.startsWith('optional-')))
 }
 assert.equal(coverage.binaryEvidence.includedByRequest,false);assert.equal(coverage.binaryEvidence.omittedFiles,7);assert.equal(coverage.binaryEvidence.omittedRawBytes,32)
 assert.deepEqual(coverage.binaryEvidence.byReason['rebuildable-embedding-vectors'],{files:3,rawBytes:12})
 assert.equal(existsSync(join(raw,'.vision-retired-old/package.py')),false);assert.equal(existsSync(join(raw,'.vision-env-old/package.py')),false);assert.equal(existsSync(join(raw,'__pycache__/test.pyc')),false);assert.equal(existsSync(join(raw,'bili-duty-logs-old.zip')),false)
 assert.equal(existsSync(join(raw,'life-memory/example.db')),false);assert.equal(existsSync(join(out,'sqlite-snapshots/life-memory/example.db')),true)
 assert.equal(coverage.sqliteSnapshots[0].integrityCheck,'ok')
})


test('management business-log profile excludes private messages and personal memory while retaining business records',async t=>{
 const {out,read}=await helper(t,'',{excludePrivate:true,prepare:({duty})=>{
  const put=(name,value='fixture')=>{const p=join(duty,name);mkdirSync(join(p,'..'),{recursive:true});writeFileSync(p,value)}
  put('accounts/test/runtime/dm-life-inbox.json',JSON.stringify({rows:[{text:'PRIVATE_DM_BODY'}]}))
  put('accounts/test/runtime/dm-detail-queue.json','PRIVATE_DM_QUEUE')
  put('accounts/test/runtime/owner-dm-agent.json',JSON.stringify({messages:['PRIVATE_OWNER_DM']}))
  put('accounts/test/runtime/unified-life-dm-owner-cutover.json','PRIVATE_DM_CUTOVER_STATE')
  put('accounts/test/runtime/owner-comment-agent.json',JSON.stringify({comments:['PUBLIC_COMMENT_BUSINESS_RECORD']}))
  put('accounts/test/runtime/relationship-channels/evidence.sqlite3','PRIVATE_RELATIONSHIP_DB')
  put('life-memory/episodic.json','PRIVATE_LIFE_MEMORY')
  put('long-term-memory/dafeiyu.json','PRIVATE_LONG_MEMORY')
  put('social-relationships/relationships.sqlite3','PRIVATE_RELATIONSHIP_MEMORY')
  put('social-continuity/intentions.json','PRIVATE_SOCIAL_MEMORY')
  put('neural-recall-activity.json','PRIVATE_RECALL_INDEX')
  put('video-actions.sqlite3','BUSINESS_VIDEO_DB')
  put('public-comment-quota.sqlite3','BUSINESS_COMMENT_DB')
  put('meme-memory.sqlite3','BUSINESS_MEME_CATALOG')
  put('activity/feed.json',JSON.stringify({events:['BUSINESS_ACTIVITY']}))
  put('out/2026-11-28.md','BUSINESS_DAILY_REPORT')
  put('config.json',JSON.stringify({masterEnabled:true,dmWatch:true,dmActivePollEnabled:true,visionEnabled:true}))
 }})
 const config=read('life-video-launch-state.json').persistedConfig
 assert.equal(config.masterEnabled,true)
 assert.equal(Object.keys(config).some(k=>k.toLowerCase().startsWith('dm')||k.toLowerCase().startsWith('ownerdm')||k.toLowerCase().startsWith('ownerspontaneouschat')),false)
 const coverage=read('diagnostic-coverage.json')
 assert.equal(Object.hasOwn(coverage.perQuestion,'naturalConversation'),false)
 assert.equal(Object.hasOwn(coverage.evidenceCounts,'ownerDmRecords'),false)
 assert.equal(Object.hasOwn(coverage.evidenceCounts,'normalDmLastTurnStates'),false)
 const manifest=read('sqlite-snapshot-manifest.json')
 const paths=manifest.databaseStatuses.map(x=>x.path.replaceAll('\\','/'))
 assert.ok(paths.some(x=>x==='video-actions.sqlite3'))
 assert.ok(paths.some(x=>x==='public-comment-quota.sqlite3'))
 assert.ok(paths.some(x=>x==='meme-memory.sqlite3'))
 assert.equal(paths.some(x=>x.includes('relationship-channels')||x.includes('social-relationships')),false)
 assert.equal(existsSync(join(out,'_diagnostics','dm-expression-overview.json')),false)
 assert.equal(existsSync(join(out,'_diagnostics','dm-inbound-outcomes.json')),false)
 assert.equal(existsSync(join(out,'_diagnostics','dm-life-queue-summary.json')),false)
 assert.equal(existsSync(join(out,'_diagnostics','natural-chat-diagnostics.json')),false)
 const payload=[readFileSync(join(out,'_diagnostics','diagnostic-coverage.json'),'utf8'),readFileSync(join(out,'_diagnostics','life-video-launch-state.json'),'utf8')].join('\n')
 assert.doesNotMatch(payload,/PRIVATE_DM|PRIVATE_OWNER_DM|PRIVATE_DM_CUTOVER_STATE|PRIVATE_LIFE_MEMORY|PRIVATE_LONG_MEMORY|PRIVATE_SOCIAL_MEMORY|PRIVATE_RECALL_INDEX/)
 assert.match(exporter,/BILI_EXPORT_EXCLUDE_PRIVATE/)
 assert.match(exporter,/relationship-channels/)
 assert.match(exporter,/social-continuity/);assert.match(exporter,/unified-life-dm-/);assert.doesNotMatch(exporter,/isVisionDiagnostic/);assert.match(exporter,/vision-attempt-diagnostics/)
 assert.match(exporter,/private messages and personal memory are excluded/)
})

function unzipEntries(bytes){
 const eocd=bytes.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));assert.ok(eocd>=0,'ZIP end record')
 const count=bytes.readUInt16LE(eocd+10);let offset=bytes.readUInt32LE(eocd+16);const entries=new Map()
 for(let i=0;i<count;i++){
  assert.equal(bytes.readUInt32LE(offset),0x02014b50,'central directory record')
  const method=bytes.readUInt16LE(offset+10),compressedSize=bytes.readUInt32LE(offset+20),nameLength=bytes.readUInt16LE(offset+28),extraLength=bytes.readUInt16LE(offset+30),commentLength=bytes.readUInt16LE(offset+32),localOffset=bytes.readUInt32LE(offset+42)
  const name=bytes.subarray(offset+46,offset+46+nameLength).toString('utf8')
  const localNameLength=bytes.readUInt16LE(localOffset+26),localExtraLength=bytes.readUInt16LE(localOffset+28),dataStart=localOffset+30+localNameLength+localExtraLength
  const compressed=bytes.subarray(dataStart,dataStart+compressedSize)
  entries.set(name,method===8?inflateRawSync(compressed):compressed)
  offset+=46+nameLength+extraLength+commentLength
 }
 return entries
}

test('simple runtime log export is a raw ZIP of the four bounded log files, not a web summary',t=>{
 const d=mkdtempSync(join(tmpdir(),'runtime-simple-zip-'));t.after(()=>rmSync(d,{recursive:true,force:true}))
 for(const [name,text] of [['duty.log','DUTY_RAW_LINE\n'],['duty.log.1','DUTY_ROTATED_RAW\n'],['install.log','INSTALL_RAW_LINE\n'],['asr-install.log','ASR_RAW_LINE\n']])writeFileSync(join(d,name),text)
 writeFileSync(join(d,'config.json'),'NOT_IN_LOG_EXPORT');mkdirSync(join(d,'accounts'));writeFileSync(join(d,'accounts','private.json'),'NOT_PRIVATE_EXPORT')
 const archive=createRuntimeLogArchive(d,{now:Date.parse('2026-11-29T12:00:00Z')})
 assert.equal(archive.filename,'dafeiyu-simple-logs.zip')
 const entries=unzipEntries(archive.bytes)
 assert.deepEqual([...entries.keys()].sort(),['asr-install.log','duty.log','duty.log.1','install.log','导出清单.txt'].sort())
 assert.equal(entries.get('duty.log').toString(),'DUTY_RAW_LINE\n')
 assert.equal(entries.get('duty.log.1').toString(),'DUTY_ROTATED_RAW\n')
 assert.equal(entries.get('install.log').toString(),'INSTALL_RAW_LINE\n')
 assert.equal(entries.get('asr-install.log').toString(),'ASR_RAW_LINE\n')
 assert.match(entries.get('导出清单.txt').toString(),/duty\.log\.1/)
 assert.doesNotMatch([...entries.values()].map(x=>x.toString()).join('\n'),/NOT_IN_LOG_EXPORT|NOT_PRIVATE_EXPORT/)
})

test('runtime log page shows only the latest 80 events inside a bounded internal scroller',t=>{
 const d=mkdtempSync(join(tmpdir(),'runtime-recent-window-'));t.after(()=>rmSync(d,{recursive:true,force:true}))
 const lines=Array.from({length:120},(_,i)=>`2026-11-29T12:${String(Math.floor(i/60)).padStart(2,'0')}:${String(i%60).padStart(2,'0')}Z INFO event-${i}`)
 writeFileSync(join(d,'duty.log'),lines.join('\n')+'\n')
 const summary=readRuntimeLogs(d)
 assert.equal(summary.rows.length,80);assert.equal(summary.omitted,40);assert.equal(summary.rows[0].time,'2026-11-29T12:01:59Z')
 const html=readFileSync(join(root,'lib','management-console.html'),'utf8')
 assert.match(html,/\.runtime-log-list\{[^}]*max-height:min\(54vh,520px\)[^}]*overflow-y:auto/)
 assert.match(html,/id="report-export" type="button">导出简单日志/);assert.match(html,/id="report-export-full" type="button" class="primary">完整运行诊断/)
 assert.match(html,/id="report-export-private" type="button">完整私人诊断/);assert.doesNotMatch(html,/导出运行日志摘要|导出完整诊断 ZIP/)
 const js=readFileSync(join(root,'lib','management-console.js'),'utf8')
 assert.match(js,/runtime-logs-export/);assert.match(js,/dafeiyu-simple-logs\.zip/)
 assert.match(js,/排除私信和私人记忆账本文件/);assert.match(js,/包含私信正文、私人记忆、尚存的即时想法正文、关系、业务记录、实时调度诊断及开发版模型原始输入输出/)
 assert.match(js,/EXPORT_PRIVATE_MEMORY_DIAGNOSTICS/);assert.match(exporter,/BILI_EXPORT_MANAGEMENT_PRIVATE/)
})

test('binary evidence opt-in retains resource files without enabling auth or cache export',async t=>{
 assert.match(exporter,/--include-binary-evidence" \(\n  set "BILI_EXPORT_FULL_MEMORY=1"\n  set "BILI_EXPORT_BINARY_EVIDENCE=1"/)
 const {out,read}=await helper(t,'',{full:true,binary:true,prepare:async({duty})=>{
  for(const folder of ['life-memory','embedding-memory-index','life-video-gallery','vision-perception-captures','vision-attempt-diagnostics','comment-memes','dafeiyu-scene-test','__pycache__'])mkdirSync(join(duty,folder))
  writeFileSync(join(duty,'life-memory','episodic.json'),'{}')
  const {DatabaseSync}=await import('node:sqlite');const db=new DatabaseSync(join(duty,'embedding-memory-index','vectors-v2.sqlite3'));try{db.exec('CREATE TABLE fixture(v BLOB); INSERT INTO fixture VALUES (x\'0102\')')}finally{db.close()}
  for(const path of ['embedding-memory-index/vectors-test.f32','life-video-gallery/storyboard.jpg','vision-perception-captures/storyboard.jpg','comment-memes/meme.png','dafeiyu-scene-test/public-video.mp4','comment-memes/cookie.png','__pycache__/test.pyc','model.gguf','vision-attempt-diagnostics/private.vision','vision-perception-captures/failed-storyboard.vision'])writeFileSync(join(duty,path),'fixture')
 }})
 const raw=join(out,'_expanded-state'),coverage=read('memory-export-coverage.json')
 assert.equal(coverage.complete,true,JSON.stringify(coverage.errors));assert.equal(coverage.binaryEvidence.includedByRequest,true);assert.equal(coverage.binaryEvidence.omittedFiles,0);assert.equal(existsSync(join(out,'sqlite-snapshots/embedding-memory-index/vectors-v2.sqlite3')),true);assert.ok(coverage.sqliteSnapshots.some(row=>row.path==='embedding-memory-index/vectors-v2.sqlite3'&&row.integrityCheck==='ok'))
 for(const path of ['embedding-memory-index/vectors-test.f32','life-video-gallery/storyboard.jpg','vision-perception-captures/storyboard.jpg','comment-memes/meme.png','dafeiyu-scene-test/public-video.mp4'])assert.equal(readFileSync(join(raw,path),'utf8'),'fixture')
 for(const path of ['comment-memes/cookie.png','__pycache__/test.pyc','model.gguf','vision-attempt-diagnostics/private.vision','vision-perception-captures/failed-storyboard.vision'])assert.equal(existsSync(join(raw,path)),false)
})

test('full exporter never reads stale memory after split disk loss; invalid core pointer refuses old root',async t=>{
 const result=await helper(t,'',{full:true,prepare:({dir,duty})=>{
  mkdirSync(join(duty,'life-memory'));writeFileSync(join(duty,'life-memory','episodic.json'),'{}')
  writeFileSync(join(duty,'storage-layout-v1.json'),JSON.stringify({version:1,domains:{memory:{target:join(dir,'missing'),mode:'copy',nonce:'memory'}}}))
 }})
 assert.equal(result.read('memory-export-coverage.json').complete,false);assert.equal(result.read('memory-export-coverage.json').memoryRoot,null)
 assert.equal(existsSync(join(result.out,'_expanded-state/life-memory/episodic.json')),false)
 assert.ok(result.read('diagnostic-coverage.json').partialReasons?.includes('full-memory-export-incomplete')||JSON.stringify(result.read('diagnostic-coverage.json')).includes('full-memory-export-incomplete'))
 const bad=await helper(t,'',{full:true,expected:2,prepare:({dir,duty})=>writeFileSync(join(dir,'.bili-duty-location-v1.json'),JSON.stringify({version:1,source:duty,target:join(dir,'lost'),nonce:'core'}))})
 assert.equal(bad.read('resolved-export-root.json').ok,false);assert.equal(existsSync(join(bad.out,'_expanded-state')),false)
})

test('default summary export does not copy private memory or full config',async t=>{
 const result=await helper(t,'',{prepare:({duty})=>{mkdirSync(join(duty,'life-memory'));writeFileSync(join(duty,'life-memory','episodic.json'),JSON.stringify({episodes:['private fixture']}))}})
 assert.equal(existsSync(join(result.out,'_expanded-state')),false);assert.equal(existsSync(join(result.out,'_diagnostics/memory-export-coverage.json')),false)
})


test('legacy or malformed live version remains unknown rather than inferred from a package copy',async t=>{
 let version;const server=createServer((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,schemaVersion:1,pluginVersion:version,planner:{},interaction:{}}))});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 for(const input of [undefined,'secret SHOULD_NOT_EXPORT']){version=input;const {read}=await helper(t,`http://127.0.0.1:${server.address().port}/api/bili-duty/manage`);const live=read('live-status-snapshot.json');assert.equal(live.pluginVersion,null);assert.doesNotMatch(JSON.stringify(live),/SHOULD_NOT_EXPORT/);}
})

test('runtime summary reads rotated/install windows but never exports arbitrary private payload',t=>{
 const d=mkdtempSync(join(tmpdir(),'runtime-summary-'));t.after(()=>rmSync(d,{recursive:true,force:true}))
 writeFileSync(join(d,'duty.log.1'),'2026-11-27T15:00:00.000+08:00 error ECONNRESET SECRET_COOKIE=abc\n')
 writeFileSync(join(d,'duty.log'),'2026-11-27T15:01:00.000+08:00 info 私人消息 secret-message\n2026-11-27T15:02:00.000+08:00 模型超时 ETIMEDOUT\n')
 writeFileSync(join(d,'install.log'),'2026-11-27T14:00:00.000+08:00 failed ENOSPC secret-path\n')
 writeFileSync(join(d,'config.json'),'SECRET_UNLISTED')
 const v=readRuntimeLogs(d,{errorsOnly:true,exportAll:true});assert.equal(v.errors,3);assert.equal(v.rows.length,3);assert.equal(v.rows[0].reason,'ETIMEDOUT');assert.equal(v.rawIncluded,false);assert.doesNotMatch(JSON.stringify(v),/SECRET|secret-message|secret-path|config.json/);assert.equal(v.coverage.length,4)
})

test('dev39 timestamped errors own their continuation lines; install output groups and raw secrets remain absent',t=>{
 const d=mkdtempSync(join(tmpdir(),'runtime-event-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
 writeFileSync(join(d,'duty.log'),'2026-11-27T17:02:11.509+08:00 模型调用失败\n  TypeError: PRIVATE_MODEL_PROMPT\n    at C:/private/secret.js\n2026-11-27T17:02:12.509+08:00 [info] MCP 已就绪\n');
 writeFileSync(join(d,'install.log'),'pip download PRIVATE_TOKEN\nprogress\nERROR ECONNRESET\n');
 const v=readRuntimeLogs(d,{exportAll:true});assert.equal(v.rows.length,3);assert.equal(v.errors,2);const model=v.rows.find(r=>r.message==='模型调用失败');assert.equal(model.lineCount,3);assert.equal(model.exception,'TypeError');assert.match(model.detail,/TypeError/);const install=v.rows.find(r=>r.source==='install.log');assert.equal(install.time,null);assert.equal(install.lineCount,3);assert.equal(install.reason,'ECONNRESET');assert.doesNotMatch(JSON.stringify(v),/PRIVATE_|secret\.js|窗口记录/);
});

test('runtime severity follows event outcomes, not diagnostic zero counters or agent continuation prose',t=>{
 const d=mkdtempSync(join(tmpdir(),'runtime-severity-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
 // Reproduce user-reported events without private titles, paths or model text.
 writeFileSync(join(d,'duty.log'),[
  '2026-11-27T17:01:12.583+08:00 评论互动错误：评论监听失败：快速设置还需在大肥鱼管理中心确认完成，所有业务功能暂时锁定。',
  '2026-11-27T17:01:41.286+08:00 本地语义运行时：llama.cpp Runtime下载源失败，尝试下一个来源：https://example.invalid/PRIVATE_TOKEN · fetch failed',
  '2026-11-27T17:01:41.287+08:00 本地语义模型安装失败：fetch failed',
  '2026-11-27T18:14:38.073+08:00 单条笔记：新写了 5 份到 PRIVATE_PATH',
  'Processing request of type CallToolRequest','模型总结：另有一条登记超时、状态未确认。PRIVATE_MESSAGE',
  '2026-11-27T18:14:49.609+08:00 本轮视频工具漏斗：候选 10，详情 8，内容证据 4，视觉描述 0，工具入选 4，工具错误 0',
  '2026-11-27T18:55:09.058+08:00 刷B站结束（life-agent，code=0）',
  '2026-11-27T18:55:09.064+08:00 本轮视频工具漏斗：候选 11，详情 5，内容证据 1，视觉描述 0，工具入选 1，工具错误 0',
  '2026-11-27T18:55:10.064+08:00 本轮视频工具漏斗：候选 11，详情 5，内容证据 1，视觉描述 0，工具入选 1，工具错误 2',
  '2026-11-27T18:55:11.058+08:00 刷B站结束（life-agent，code=1）',
  '2026-11-27T18:55:12.058+08:00 [ERROR] 模型调用失败 ECONNRESET PRIVATE_TOKEN',
  '2026-11-27T18:55:13.058+08:00 [INFO] 模型错误 0',
  ''
 ].join('\n'));
 writeFileSync(join(d,'install.log'),'Successfully installed package-error\n0 errors\nPRIVATE_PATH\n');
 writeFileSync(join(d,'asr-install.log'),'Installing packages\nERROR: Could not install packages: ENOSPC PRIVATE_TOKEN\n');
 const v=readRuntimeLogs(d,{exportAll:true});const at=prefix=>v.rows.find(r=>r.time?.includes(prefix));
 assert.equal(at('18:14:38').level,'info');assert.equal(at('18:14:38').lineCount,3);
 for(const ts of ['18:14:49','18:55:09.064']){const row=at(ts);assert.equal(row.level,'info');assert.equal(row.counts.find(c=>c.label==='工具错误').value,0)}
 assert.equal(at('18:55:10').level,'warning');assert.equal(at('18:55:10').counts.find(c=>c.label==='工具错误').value,2);
 assert.equal(at('18:55:09.058').level,'info');assert.equal(at('18:55:11').level,'error');assert.equal(at('18:55:12').reason,'ECONNRESET');assert.equal(at('18:55:13').level,'info');
 assert.equal(at('17:01:12').level,'warning');assert.equal(at('17:01:41.286').retrying,true);assert.equal(at('17:01:41.287').level,'error');assert.match(at('17:01:41.287').detail,/fetch failed/);
 assert.equal(v.rows.find(r=>r.source==='install.log').level,'info');assert.equal(v.rows.find(r=>r.source==='asr-install.log').level,'error');
 const errors=readRuntimeLogs(d,{errorsOnly:true,exportAll:true});assert.equal(errors.errors,4);assert.equal(errors.rows.length,4);assert.ok(errors.rows.every(r=>r.level==='error'));assert.doesNotMatch(JSON.stringify(v),/PRIVATE_|example\.invalid/);
});


test('management exporter reuses original payload with bounded live snapshot and cleans private temporary files',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-management-export-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const script=join(dir,'export.bat');writeFileSync(script,exporter);let temporary,expectedPrivate=false;
 const zip=Buffer.from('504b03041400000000000000210083dcefb70100000001000000010000007831504b010214001400000000000000210083dcefb7010000000100000001000000000000000000000000000000000078504b050600000000010001002f000000200000000000','hex');
 const snapshot={ok:true,schemaVersion:1,observedAt:1800000000000,pluginVersion:'2.8.3-dev.42',interaction:{ownerPriority:{idleSeconds:60,activeSeconds:30,checks:3,secret:'PRIVATE_SNAPSHOT'}}};
 const fake=(exe,args,opts)=>{assert.match(exe,/WindowsPowerShell/);assert.equal(opts.shell,false);assert.equal(opts.env.BILI_EXPORT_SCRIPT,script);assert.equal(opts.env.BILI_EXPORT_ROOT,dir);assert.equal(opts.env.BILI_EXPORT_FULL_MEMORY,expectedPrivate?'1':'0');assert.equal(opts.env.BILI_EXPORT_EXCLUDE_PRIVATE,expectedPrivate?'0':'1');assert.equal(opts.env.BILI_EXPORT_MANAGEMENT_PRIVATE,expectedPrivate?'1':'0');assert.equal(opts.env.BILI_EXPORT_BINARY_EVIDENCE,'0');assert.equal(opts.env.BILI_EXPORT_STATUS_URL,'');assert.match(args.at(-1),/POWERSHELL_PAYLOAD_BEGIN/);temporary=opts.env.BILI_EXPORT_DIR;assert.deepEqual(JSON.parse(readFileSync(opts.env.BILI_EXPORT_LIVE_SNAPSHOT_FILE,'utf8')),snapshot);const child=new EventEmitter();child.kill=()=>{};queueMicrotask(()=>{writeFileSync(join(temporary,'bili-duty-logs-20261127-211151-532.zip'),zip);child.emit('close',0)});return child};
 const result=await collectManagementDiagnostics({root:dir,script,snapshot,platform:'win32',spawnProcess:fake});assert.deepEqual(result.bytes,zip);assert.equal(existsSync(temporary),false);
 expectedPrivate=true;const privateResult=await collectManagementDiagnostics({root:dir,script,snapshot,profile:'private',platform:'win32',spawnProcess:fake});assert.deepEqual(privateResult.bytes,zip);assert.equal(existsSync(temporary),false);
 await assert.rejects(collectManagementDiagnostics({root:dir,script,snapshot,profile:'unknown',platform:'win32',spawnProcess:()=>assert.fail('invalid profile spawned')}),/未知诊断/);
 await assert.rejects(collectManagementDiagnostics({root:dir,script,snapshot,profile:'private',platform:'linux',spawnProcess:()=>assert.fail('unsupported platform spawned')}),/不支持/);
 const snapshotFile=join(dir,'snapshot.json');writeFileSync(snapshotFile,JSON.stringify(snapshot));const {read}=await helper(t,'',{snapshotFile});const live=read('live-status-snapshot.json');assert.equal(live.captureSource,'management-local');assert.equal(live.ownerPriority.idleSeconds,60);assert.equal(live.ownerPriority.activeSeconds,30);assert.doesNotMatch(JSON.stringify(live),/PRIVATE_SNAPSHOT/);
});

import {appendRuntimeLog,pruneRuntimeLogs,RUNTIME_LOG_RETENTION} from '../lib/runtime-log-retention.mjs'
test('runtime logs expire stamped events including continuation lines and idle rotated logs',t=>{
 const d=mkdtempSync(join(tmpdir(),'runtime-retention-'));t.after(()=>rmSync(d,{recursive:true,force:true}));const now=Date.parse('2026-11-28T12:00:00Z'),old=now-9*86400000;
 writeFileSync(join(d,'duty.log'),'2026-11-19T12:00:00Z expired\n  expired stack\n2026-11-27T12:00:00Z recent\n  recent stack\n');utimesSync(join(d,'duty.log'),now/1000,now/1000);
 writeFileSync(join(d,'duty.log.1'),'old');utimesSync(join(d,'duty.log.1'),old/1000,old/1000);
 assert.equal(pruneRuntimeLogs(d,{now}).failed,0);assert.match(readFileSync(join(d,'duty.log'),'utf8'),/recent stack/);assert.doesNotMatch(readFileSync(join(d,'duty.log'),'utf8'),/expired/);assert.equal(existsSync(join(d,'duty.log.1')),false);
 const policy=readRuntimeLogs(d).retention;assert.equal(policy.days,7);assert.equal(policy.sweepMinutes,60);
});
test('host log appends bound all three active streams without a video round',t=>{
 const d=mkdtempSync(join(tmpdir(),'runtime-rotate-'));t.after(()=>rmSync(d,{recursive:true,force:true}));const cap=RUNTIME_LOG_RETENTION.maxBytes;
 for(const name of ['duty.log','install.log','asr-install.log']){
   assert.equal(appendRuntimeLog(d,name,'旧输出\n'+'a'.repeat(cap)),true);
   assert.equal(appendRuntimeLog(d,name,'新输出'+'b'.repeat(512)),true);assert.ok(statSync(join(d,name)).size<=cap);assert.match(readFileSync(join(d,name),'utf8'),/新输出/);
 }
 assert.ok(existsSync(join(d,'duty.log.1')));assert.ok(statSync(join(d,'duty.log.1')).size<=cap);assert.equal(appendRuntimeLog(d,'seen.md','forbidden'),false);
});
test('diagnostic retention respects migration, all accounts, statistical horizon and business files',t=>{
 const d=mkdtempSync(join(tmpdir(),'runtime-scopes-'));t.after(()=>rmSync(d,{recursive:true,force:true}));const now=Date.parse('2026-11-28T12:00:00Z'),old=now-50*86400000;
 const put=(name,text='x',at=old)=>{const p=join(d,name);mkdirSync(join(p,'..'),{recursive:true});writeFileSync(p,text);utimesSync(p,at/1000,at/1000);return p};
 const discussion=put('video-discussion-reads/2026-10-01.jsonl'),mention=put('mention-diagnostics/2026-10-01.jsonl'),meme=put('meme-diagnostics/2026-10-01.jsonl'),usage=put('model-usage/2024-10.jsonl'),recentUsage=put('model-usage/2024-12.jsonl'),trace=put('life-decision-traces/'+'a'.repeat(24)+'/12345678-1234-1234-1234-123456789abc.json'),round=put('video-round-observations/'+'b'.repeat(24)+'.jsonl'),activeRound=put('video-round-observations/'+'c'.repeat(24)+'.jsonl');
 const journal=put('model-invocations/'+'d'.repeat(16)+'.jsonl',JSON.stringify({at:'2026-10-01T00:00:00Z'})+'\n'+JSON.stringify({at:'2026-11-27T00:00:00Z'})+'\n',now);
 const interrupted=put('model-invocations/'+'d'.repeat(16)+'.jsonl.12345678-1234-1234-1234-123456789abc.logtmp');
 const protectedFiles=['seen.md','memory.json','todos.json','backup/manual.zip','bili-duty-logs-manual.zip','custom.log'].map(n=>put(n));
 assert.equal(pruneRuntimeLogs(d,{now,activeRoundId:'c'.repeat(24)}).failed,0);
 for(const p of [discussion,meme,usage,trace,round,interrupted])assert.equal(existsSync(p),false,p);for(const p of [mention,recentUsage,activeRound,...protectedFiles])assert.equal(existsSync(p),true,p);
 assert.doesNotMatch(readFileSync(journal,'utf8'),/2026-10-01/);assert.match(readFileSync(journal,'utf8'),/2026-11-27/);
 put('comment-ledger-import-v1.json',JSON.stringify({version:1,completedAt:'2026-11-01T00:00:00Z'}));assert.equal(pruneRuntimeLogs(d,{now}).failed,0);assert.equal(existsSync(mention),false);
});
test('unsafe log paths and occupied lock cannot delete business data',t=>{
 const d=mkdtempSync(join(tmpdir(),'runtime-log-safe-'));t.after(()=>rmSync(d,{recursive:true,force:true}));const target=join(d,'seen.md');writeFileSync(target,'keep');
 try{symlinkSync(target,join(d,'duty.log'))}catch{t.skip('symlink unavailable');return}
 assert.equal(appendRuntimeLog(d,'duty.log','bad'),false);assert.ok(pruneRuntimeLogs(d).failed>0);assert.equal(readFileSync(target,'utf8'),'keep');
 writeFileSync(join(d,'.runtime-log-maintenance.lock'),JSON.stringify({pid:process.pid,token:'a'.repeat(32),at:Date.now()}));assert.equal(appendRuntimeLog(d,'install.log','busy'),false);assert.equal(existsSync(join(d,'install.log')),false);
});

test('production maintenance runs independent of video completion and all host text writers share retention',()=>{
 const code=readFileSync(join(root,'index.js'),'utf8');const start=code.indexOf('const runRuntimeLogCleanup=()=>');assert.ok(start>0);const section=code.slice(start,code.indexOf('const runVideoCacheCleanup',start));
 assert.match(section,/pruneRuntimeLogs\(stateDir/);assert.match(section,/runRuntimeLogCleanup\(\)\s+const runtimeLogTimer=setInterval/);assert.match(section,/clearInterval\(runtimeLogTimer\)/);assert.doesNotMatch(section,/masterEnabled|lifeAgentMode/);
 assert.equal([...code.matchAll(/appendRuntimeLog\(stateDir,'duty\.log'/g)].length,2);assert.match(code,/appendRuntimeLog\(stateDir,'install\.log'/);assert.match(code,/appendRuntimeLog\(stateDir,'asr-install\.log'/);assert.doesNotMatch(code,/rotateLogIfBig/);
});

test('migrated private episodic SQLite is excluded from ordinary export and verified only in explicit full diagnostics',async t=>{
 const {openCandidateEpisodicStorage,buildEpisodicMigrationCandidate,EPISODIC_SQLITE_LOCATOR}=await import('../lib/episodic-sqlite-migration.mjs')
 const snapshot={version:1,archiveKeys:[],episodes:[{id:'fixture',kind:'experience',text:'PRIVATE_MIGRATED_EPISODE'}],associations:[],pendingVisualDetails:[]}
 const prepare=({duty})=>{
  const folder=join(duty,'life-memory'),scratch=join(duty,'scratch');mkdirSync(folder);mkdirSync(scratch)
  const result=buildEpisodicMigrationCandidate(snapshot,scratch);assert.equal(result.ok,true)
  const db=join(folder,EPISODIC_SQLITE_LOCATOR.database);writeFileSync(db,readFileSync(result.path));rmSync(scratch,{recursive:true})
  writeFileSync(join(folder,'episodic.json'),JSON.stringify(EPISODIC_SQLITE_LOCATOR))
 }
 const normal=await helper(t,'',{prepare});assert.equal(normal.read('sqlite-snapshot-manifest.json').databaseStatuses.some(x=>x.path.includes(EPISODIC_SQLITE_LOCATOR.database)),false)
 const excluded=await helper(t,'',{prepare,full:true,excludePrivate:true});assert.equal(existsSync(join(excluded.out,'_expanded-state')),false);assert.equal(excluded.read('sqlite-snapshot-manifest.json').databaseStatuses.some(x=>x.path.includes(EPISODIC_SQLITE_LOCATOR.database)),false)
 const complete=await helper(t,'',{prepare,full:true}),coverage=complete.read('memory-export-coverage.json')
 assert.equal(coverage.complete,true,JSON.stringify(coverage.errors));assert.equal(coverage.episodic.authority,'sqlite');assert.equal(coverage.episodic.episodes,1)
 const db=openCandidateEpisodicStorage(join(complete.out,'sqlite-snapshots','life-memory',EPISODIC_SQLITE_LOCATOR.database));try{assert.equal(db.read().episodes[0].text,'PRIVATE_MIGRATED_EPISODE')}finally{db.close()}
 const missing=await helper(t,'',{full:true,prepare:args=>{prepare(args);rmSync(join(args.duty,'life-memory',EPISODIC_SQLITE_LOCATOR.database))}})
 assert.equal(missing.read('memory-export-coverage.json').complete,false);assert.equal(missing.read('memory-export-coverage.json').episodic.episodes,null)
})


test('portable business diagnostics reuse collector and retain raw logs without private state or SQLite',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-portable-export-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const script=join(dir,'export.bat');writeFileSync(script,exporter);writeFileSync(join(dir,'duty.log'),'LOG_TEST\n');mkdirSync(join(dir,'life-memory'));writeFileSync(join(dir,'life-memory','private.json'),'PRIVATE_TEST');
 const result=await collectManagementDiagnostics({root:dir,script,platform:'linux',python:pythonExecutable,snapshot:{ok:true,schemaVersion:1,observedAt:1800000000000,planner:{},interaction:{}}});
 assert.equal(result.filename,'dafeiyu-portable-diagnostics.zip');assert.equal(result.bytes.readUInt32LE(0),0x04034b50);
 const zip=join(dir,'result.zip');writeFileSync(zip,result.bytes);const inspected=spawnSync(pythonExecutable,['-c','import zipfile,sys,io; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; assert "_diagnostics/diagnostic-coverage.json" in z.namelist(); assert "_diagnostics/live-status-snapshot.json" in z.namelist(); assert not any("life-memory/" in x or "sqlite-snapshots/" in x for x in z.namelist()); assert b"LOG_TEST" in zipfile.ZipFile(io.BytesIO(z.read("dafeiyu-simple-logs.zip"))).read("duty.log"); assert all(b"PRIVATE_TEST" not in z.read(x) for x in z.namelist())',zip]);assert.equal(inspected.status,0,inspected.stderr?.toString());
});


test('Go shared storage saves the original bounded ZIP, verifies bytes and never overwrites an existing export',t=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-phone-save-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const dir=join(root,'Download');mkdirSync(dir)
 writeFileSync(join(root,'duty.log'),'GO_LOG_FIXTURE\n')
 const archive=createRuntimeLogArchive(root)
 const a=saveGoRuntimeReport(archive,{directory:dir}),b=saveGoRuntimeReport(archive,{directory:dir})
 assert.equal(a.ok,true);assert.equal(a.bytes,archive.bytes.length);assert.notEqual(a.filename,b.filename)
 assert.deepEqual(readFileSync(a.path),archive.bytes);assert.deepEqual(readFileSync(b.path),archive.bytes)
 assert.deepEqual(readdirSync(dir).sort(),[a.filename,b.filename].sort())
 assert.match([...unzipEntries(readFileSync(a.path)).values()].map(x=>x.toString()).join('\n'),/GO_LOG_FIXTURE/)
 const missing=join(root,'missing');assert.throws(()=>saveGoRuntimeReport(archive,{directory:missing}),/访问手机文件/);assert.equal(existsSync(missing),false)
 const regular=join(root,'file');writeFileSync(regular,'keep');assert.throws(()=>saveGoRuntimeReport(archive,{directory:regular}),/未确认文件保存/);assert.equal(readFileSync(regular,'utf8'),'keep')
 assert.throws(()=>saveGoRuntimeReport({bytes:Buffer.alloc(1)},{directory:dir}),/尚未取得有效日志 ZIP/)
})

test('Go primary export buttons request verified local saves instead of browser download URLs',async()=>{
 const js=readFileSync(join(root,'lib','management-console.js'),'utf8')
 const start=js.indexOf('  const goReportLocal='),end=js.indexOf('  // 展示排序',start)
 const elements=new Map(),requests=[],messages=[];let confirm=true,ok=true
 const $=id=>{if(!elements.has(id))elements.set(id,{hidden:false,textContent:'',addEventListener(type,handler){this[type]=handler}});return elements.get(id)}
 const fetch=async(url,init)=>{requests.push({url,body:JSON.parse(init.body),headers:init.headers});return {ok,status:ok?200:503,json:async()=>ok?{ok:true,filename:'test.zip',bytes:123}:{ok:false,error:'访问手机文件'}}}
 const run=fn=>fn(),message=(...a)=>messages.push(a)
 new Function('$','document','mobileViewOnly','mobileLocal','confirmAction','fetch','run','message','API','showReportDownload',js.slice(start,end))($,{documentElement:{dataset:{goLocalManagement:'1'}}},false,()=>true,async()=>confirm,fetch,run,message,'/api/bili-duty',()=>assert.fail('Go should not request client download'))
 assert.equal($('report-export-private').hidden,true)
 await $('report-export').click();await $('report-export-full').click()
 assert.deepEqual(requests.map(x=>[x.url,x.body]),[
  ['/api/bili-duty/runtime-logs-export?delivery=phone',{confirmation:'EXPORT_TO_PHONE'}],
  ['/api/bili-duty/runtime-diagnostics-export?delivery=phone',{confirmation:'EXPORT_BUSINESS_LOGS',phoneConfirmation:'EXPORT_TO_PHONE'}]])
 assert.ok(requests.every(x=>x.headers['x-dafeiyu-management-intent']==='1'))
 assert.match($('report-phone-feedback').textContent,/已写入并核验 Download\/test.zip/)
 confirm=false;await $('report-export').click();assert.equal(requests.length,2)
 confirm=true;ok=false;await assert.rejects(()=>$('report-export').click(),/访问手机文件/)
 assert.doesNotMatch($('report-phone-feedback').textContent,/已写入并核验/);assert.equal(messages.length,2)
})


test('CLI 401 retains owner auth and exports only a labelled local aggregate sample',async t=>{
 const {publishSchedulerSample}=await import('../lib/runtime-scheduler-snapshot.mjs')
 const server=createServer((req,res)=>{res.writeHead(401);res.end('private-auth-response')});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close())
 const url='http://127.0.0.1:'+server.address().port
 const {read}=await helper(t,url,{prepare:({duty})=>publishSchedulerSample(duty,{observedAt:Date.now()-5000,pluginVersion:'2.8.6-dev.14',dshmRuntime:{arch:'arm64',wasm:false,nativeServer:false,semanticBackend:'lexical',semanticReady:false,semanticIndexReady:false,transport:'verified',lastAttempt:'verified',probe:'healthy',python:'3.12',path:'private-path'},planner:{running:true,executing:false,expected:true,privateText:'private-model-body'},interaction:{checks:{dm:{lastResult:'completed'},dmDetails:{lastResult:'partial',fullDiscoveryGap:true,secret:'private-uid'},dmDelta:{lastResult:'skipped'}},notificationReceive:{nativeReceive:{phase:'push',heartbeatConfirmed:true,socialNativeReady:true,accountTag:'private-account'}}}})})
 const a=read('live-status-availability.json'),v=read('live-status-snapshot.json');assert.equal(a.schedulerExecuting,false);assert.equal(v.scheduler.executing,false);assert.equal(a.httpStatus,401);assert.equal(a.captured,true);assert.equal(a.isLive,false);assert.equal(v.captureSource,'local-sampled');assert.equal(v.isLive,false);assert.deepEqual(v.dshmRuntime,{arch:'arm64',wasm:false,nativeServer:false,semanticBackend:'lexical',semanticReady:false,semanticIndexReady:false,transport:'verified',lastAttempt:'verified',probe:'healthy',python:'3.12'});assert.ok(v.sampleAgeSeconds>=5);assert.equal(v.notificationReceive.nativeReceive.socialNativeReady,true);assert.equal(v.pollChecks.dm.lastResult,'completed');assert.equal(v.pollChecks.dmDetails.lastResult,'partial');assert.equal(v.pollChecks.dmDetails.fullDiscoveryGap,true);assert.equal(v.pollChecks.dmDelta.lastResult,'skipped');assert.doesNotMatch(JSON.stringify(v),/private-/)
})


test('CLI without URL preserves old sample age and rejects symlink samples',async t=>{
 const {publishSchedulerSample,SCHEDULER_SAMPLE_FILE}=await import('../lib/runtime-scheduler-snapshot.mjs')
 const {read}=await helper(t,'',{prepare:({duty})=>publishSchedulerSample(duty,{observedAt:Date.now()-3600000,pluginVersion:'2.8.6-dev.14',planner:{running:true},interaction:{}})})
 assert.equal(read('live-status-availability.json').captured,true);assert.equal(read('live-status-snapshot.json').isLive,false);assert.ok(read('live-status-snapshot.json').sampleAgeSeconds>=3600)
 const unsafe=await helper(t,'',{prepare:({dir,duty})=>{const target=join(dir,'outside.json');writeFileSync(target,'{}');symlinkSync(target,join(duty,SCHEDULER_SAMPLE_FILE));assert.throws(()=>publishSchedulerSample(duty,{observedAt:Date.now()}),/unsafe-scheduler-sample/)}});assert.equal(unsafe.read('live-status-availability.json').captured,false)
})

test('运行日志投影真实调度、发送及采样详情；未分类原文与私密参数不进入浏览器摘要',t=>{
 const d=mkdtempSync(join(tmpdir(),'runtime-detail-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
 const lines=[
  '私信扫描结果（仅计数）：'+JSON.stringify({rows:30,alreadySeen:29,scanRemaining:1,sent:0,phase:'process',scanSource:'discovery',text:'PRIVATE_BODY',outcomes:{SECRET_UID:4}}),
  '原生实时接收：same-account-command-candidate','原生实时接收：transport-error',
  '视频画面未通过核验：vision_board_grid_mismatch；请查看管理中心视觉状态。',
  '评论互动决策：已准备表达（等待实际发送门禁及回执）','评论发送结果：已核验回执',
  '私信发送未核验：send-exception code=137014 type=ResponseCodeException',
  '私信发送参数核验（脱敏）: wire=form-observed post_count=1 response_platform_code=137014 credential=SECRET_TOKEN',
  '主 Session 静默同步：宿主注入已返回；本批 8 条，剩余 184 条',
  '未知输出 PRIVATE_BODY', '原生实时接收：SECRET_TOKEN',
  '私信扫描结果（仅计数）：{"rows":"SECRET_TOKEN"}',
 ];writeFileSync(join(d,'duty.log'),lines.map((l,i)=>`2026-12-12T12:00:${String(i).padStart(2,'0')}.000+08:00 ${l}`).join('\n'));
 const rows=readRuntimeLogs(d,{exportAll:true}).rows.reverse();assert.equal(rows.length,lines.length);assert.equal(rows[0].message,'私信扫描结果');assert.deepEqual(rows[0].counts.map(x=>x.value),[30,29,1,0]);assert.match(rows[0].detail,/防重登记不等于已读或回复/);assert.match(rows[1].detail,/不等于/);assert.equal(rows[2].level,'warning');assert.match(rows[3].detail,/格号/);assert.match(rows[4].detail,/尚未确认/);assert.match(rows[5].detail,/不等于已证实公开可见/);assert.match(rows[6].detail,/137014/);assert.match(rows[7].detail,/137014/);assert.deepEqual(rows[8].counts.map(x=>x.value),[8,184]);assert.match(rows[9].detail,/不显示原文/);assert.ok(rows.every(r=>r.detail||r.counts?.length));assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_BODY|SECRET_TOKEN|SECRET_UID/);
});

// A malformed optional summary must not discard otherwise available evidence.
test('malformed configuration and contact cursor summaries stay partial without aborting full export',async t=>{
 const {read,out}=await helper(t,'',{full:true,prepare:({duty})=>{
  writeFileSync(join(duty,'config.json'),'[1]');
  const runtime=join(duty,'accounts','123','runtime');mkdirSync(runtime,{recursive:true});
  writeFileSync(join(runtime,'dm-autoreply-state.json'),JSON.stringify({people:{123:{lastInboundOutcome:{status:'delivered',at:1}}}}));
  writeFileSync(join(runtime,'dm-poll-cursor.json'),JSON.stringify({people:42}));
 }});
 const coverage=read('diagnostic-coverage.json');
 assert.equal(coverage.fullCausalCoverage,false);
 for(const code of ['invalid-summary-shape-config','invalid-summary-shape-dm-cursor-people'])assert.ok(coverage.missingOrUnobservable.includes(code),code);
 assert.equal(read('dm-inbound-outcomes.json').recordedContacts,1);
 assert.ok(existsSync(join(out,'_diagnostics','memory-export-coverage.json')));
});

test('standalone BAT validates real expanded episodic SQLite against the current authority limit without accepting overflow',async t=>{
 const {EPISODIC_MAX_EPISODES,EPISODIC_MAX_FILE_BYTES}=await import('../lib/episodic-limits.mjs')
 const count=python.match(/^EPISODIC_MAX_EPISODES = (\d+)$/m),size=python.match(/^EPISODIC_MAX_FILE_BYTES = (\d+)\*1024\*1024$/m)
 assert.equal(Number(count?.[1]),EPISODIC_MAX_EPISODES);assert.equal(Number(size?.[1])*1024*1024,EPISODIC_MAX_FILE_BYTES)
 const {DatabaseSync}=await import('node:sqlite')
 const {EPISODIC_SQLITE_LOCATOR}=await import('../lib/episodic-sqlite-migration.mjs')
 for(const mode of ['expanded','count-over','bytes-over','identity-mismatch']){
  const total=mode==='expanded'?3351:mode==='count-over'?EPISODIC_MAX_EPISODES+1:1
  const result=await helper(t,'',{full:true,prepare:({duty})=>{
   const folder=join(duty,'life-memory');mkdirSync(folder)
   writeFileSync(join(folder,'episodic.json'),JSON.stringify(EPISODIC_SQLITE_LOCATOR))
   const db=new DatabaseSync(join(folder,EPISODIC_SQLITE_LOCATOR.database))
   try{
    db.exec('CREATE TABLE episodic_rows(id TEXT PRIMARY KEY, position INTEGER, body TEXT);CREATE TABLE episodic_meta(singleton INTEGER PRIMARY KEY, body TEXT);')
    db.prepare('INSERT INTO episodic_meta VALUES(1,?)').run(JSON.stringify({version:1,archiveKeys:[],associations:[],pendingVisualDetails:[]}))
    const insert=db.prepare('INSERT INTO episodic_rows VALUES(?,?,?)');db.exec('BEGIN')
    for(let i=0;i<total;i++){
      const id='synthetic-'+i
      insert.run(id,i,JSON.stringify({id:mode==='identity-mismatch'?'wrong':id,kind:'experience',text:mode==='bytes-over'?'x'.repeat(EPISODIC_MAX_FILE_BYTES):'synthetic experience'}))
    }
    db.exec('COMMIT')
   }finally{db.close()}
  }})
  const coverage=result.read('memory-export-coverage.json'),manifest=result.read('sqlite-snapshot-manifest.json')
  assert.equal(manifest.databaseStatuses[0].status,'ok',mode)
  assert.equal(coverage.complete,mode==='expanded',mode)
  if(mode==='expanded'){assert.equal(coverage.episodic.episodes,total);assert.equal(coverage.episodic.authority,'sqlite')}
  else {assert.equal(coverage.episodic.authority,'unverified');assert.ok(coverage.errors.some(e=>e.reason==='episodic-snapshot-unverified'),mode)}
 }
})

test('exporter separates public direction, original comment, reply candidate, exact choice and handoff, never implies send',async t=>{
 const {read}=await helper(t,'',{prepare:({duty})=>{
  const path=join(duty,'life-decision-traces','a'.repeat(16));mkdirSync(path,{recursive:true})
  writeFileSync(join(path,'fixture.json'),JSON.stringify({at:1800000000000,state:'completed',steps:[
   {type:'model-input',menuActions:['socialize_public','skip']},{type:'model-choice',action:'socialize_public',code:'valid'},
   {type:'model-call',action:'life-continuation',menuActions:['comment_video','inspect_video_discussion']},
   {type:'model-choice',modelScene:'life-continuation',action:'inspect_video_discussion',code:'valid'},
   {type:'candidate-detail',kind:'life-hot-discussion',code:'candidates-ready',candidateCount:2,text:'PRIVATE-ORIGINAL'},
   {type:'model-call',action:'life-continuation',menuActions:['participate_discussion','comment_video']},
   {type:'model-choice',modelScene:'life-continuation',action:'participate_discussion',code:'valid'},
   {type:'candidate-detail',kind:'life-original-comment',code:'alternative-action-selected'},
   {type:'action-result',action:'participate_discussion',result:'discussion-choice-delegated'},
   {type:'candidate-detail',kind:'life-hot-discussion',code:'no-eligible-candidates',candidateCount:0},
   {type:'candidate-detail',kind:'life-hot-discussion',code:'PRIVATE-ORIGINAL',candidateCount:4}
  ]}))
 }})
 const result=read('life-comment-decision-timeline.json'),s=result.publicSocialStages
 assert.equal(s.directionMenus,1);assert.equal(s.directionChoices,1);assert.equal(s.originalCommentMenus,2)
 assert.equal(s.discussionReadMenus,1);assert.equal(s.discussionReadChoices,1);assert.equal(s.replyCandidates,2);assert.equal(s.replyMenus,1)
 assert.equal(s.replyChoices,1);assert.equal(s.replyHandoffs,1);assert.equal(s.replyPreparationRecords,2)
 assert.deepEqual(result.discussionPreparationCodes,{'candidates-ready':1,'no-eligible-candidates':1})
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE-ORIGINAL/);assert.match(result.note,/not sends/)
 assert.deepEqual(read('life-decision-overview.json').publicSocialStages,s)
})


test('exporter counts bounded private format and instant thought evidence without copying values',async t=>{
 const {read}=await helper(t,'',{prepare:({duty})=>{
  const dir=join(duty,'life-decision-traces','a'.repeat(16));mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'fixture.json'),JSON.stringify({at:1800000000000,state:'completed',steps:[
   {type:'context-evidence',kind:'instant-thought',code:'accepted',text:'PRIVATE-THOUGHT'},
   {type:'context-evidence',kind:'private-instant-thought',code:'released',text:'PRIVATE-THOUGHT'},
   {type:'context-evidence',kind:'inner-life-reselection',code:'requested'},
   {type:'context-evidence',kind:'private-inner-experiences',code:'solitude-completed'},
   {type:'context-evidence',kind:'private-inner-experiences',code:'response-unavailable',selection:'timeout'},
   {type:'context-evidence',kind:'private-inner-experiences',code:'response-unavailable',selection:'PRIVATE-THOUGHT'},
   {type:'context-evidence',kind:'instant-thought',code:'offered-next-decision'},
   {type:'context-evidence',kind:'instant-thought',code:'offered-after-choice',text:'PRIVATE-THOUGHT'},
   {type:'context-evidence',kind:'private-inner-experiences',code:'format-rejected',selection:'missing-action'},
   {type:'context-evidence',kind:'private-inner-format-recovery',code:'reserved'},
   {type:'context-evidence',kind:'private-inner-experiences',code:'format-rejected',selection:'unexpected-fields'},
   {type:'context-evidence',kind:'private-inner-format-recovery',code:'not-available'},
   {type:'context-evidence',kind:'private-inner-experiences',code:'format-rejected',selection:'PRIVATE-THOUGHT'},
   {type:'context-evidence',kind:'recentPublicWords',code:'complete-row-coverage',candidateCount:4,provided:1,ownText:'PRIVATE-THOUGHT'},
   {type:'context-evidence',kind:'recentPublicWords',code:'complete-row-coverage',candidateCount:2,provided:0},
   {type:'context-evidence',kind:'recentPublicWords',code:'offered',provided:1},
   {type:'context-evidence',kind:'recentPublicWords',code:'offered',candidateCount:2,provided:1},
   {type:'context-evidence',kind:'recentPublicWords',code:'complete-row-coverage',candidateCount:true,provided:1},
   {type:'context-evidence',kind:'private-inner-material-projection',code:'complete-row-coverage',candidateCount:3,provided:3},
   {type:'context-evidence',kind:'local-inner-material-projection',code:'complete-row-coverage',candidateCount:4,provided:0},
   {type:'context-evidence',kind:'PRIVATE-THOUGHT',code:'offered',candidateCount:5,provided:5}
  ]}))
 }})
 const data=read('life-continuity-diagnostics.json'),occurrences=data.privateEvidenceOccurrences
 assert.equal(occurrences['instant-thought/accepted'],1)
 assert.equal(occurrences['private-instant-thought/released'],1)
 assert.equal(occurrences['inner-life-reselection/requested'],1)
 assert.equal(occurrences['private-inner-experiences/solitude-completed'],1)
 assert.equal(occurrences['private-inner-response/timeout'],1)
 assert.equal(occurrences['instant-thought/offered-next-decision'],1)
 assert.equal(occurrences['instant-thought/offered-after-choice'],1)
 assert.equal(occurrences['private-inner-format/missing-action'],1)
 assert.equal(occurrences['private-inner-format/unexpected-fields'],1)
 assert.equal(occurrences['private-inner-format-recovery/reserved'],1)
 assert.equal(occurrences['private-inner-format-recovery/not-available'],1)
 assert.deepEqual(data.contextRowCoverage.recentPublicWords,{measuredRecords:2,candidateRows:6,completeRows:1,notCompleteRows:5,partialRecords:2,unknownCoverageRecords:3})
 assert.deepEqual(data.contextRowCoverage['private-inner-material-projection'],{measuredRecords:1,candidateRows:3,completeRows:3,notCompleteRows:0,partialRecords:0})
 assert.deepEqual(data.contextRowCoverage['local-inner-material-projection'],{measuredRecords:1,candidateRows:4,completeRows:0,notCompleteRows:4,partialRecords:1})
 assert.doesNotMatch(JSON.stringify(data),/PRIVATE-THOUGHT/)
})

test('offline private diagnostics aggregate list and historical progress without account, cursor or message identities',async t=>{
 const {read}=await helper(t,'',{prepare:({duty})=>{
  const runtime=join(duty,'accounts','PRIVATE_ACCOUNT_TAG','runtime');mkdirSync(runtime,{recursive:true})
  writeFileSync(join(runtime,'dm-detail-queue.json'),JSON.stringify({version:1,fullDiscoveryGap:{tag:'PRIVATE_ACCOUNT_TAG',page:{pages:3,terminal:true,boundaryUids:['PRIVATE_CONTACT_ID'],headTs:1234567890123456}},rows:[
   {uid:'PRIVATE_CONTACT_ID',coverage:'window-gap',history:{stop:null,nextEndSeqno:12345678}},
   {uid:'43',coverage:'window-gap',history:{stop:'boundary-observed'}},
   {uid:'44',coverage:'window-gap',history:{stop:'terminal-observed'}},
   {uid:'45',coverage:'invalid-window',body:'PRIVATE_MESSAGE_BODY'}
  ]}))
  const old=join(duty,'accounts','OLD_ACCOUNT_TAG','runtime');mkdirSync(old,{recursive:true});writeFileSync(join(old,'dm-detail-queue.json'),JSON.stringify({version:1,rows:[]}))
 }})
 const summary=read('dm-life-queue-summary.json')
 assert.equal(summary.accountCount,2)
 const current=summary.accounts.find(a=>a.detailPending===4),legacy=summary.accounts.find(a=>a.detailPending===0)
 assert.equal(current.detailFullDiscoveryGap,true);assert.equal(current.detailFullListPages,3);assert.equal(current.detailFullListTerminalObserved,true)
 assert.equal(current.detailHistoryPending,1);assert.equal(current.detailHistoryBoundaryObserved,1);assert.equal(current.detailHistoryTerminalObserved,1);assert.equal(current.detailWindowGaps,3)
 assert.equal(legacy.detailFullDiscoveryGap,false);assert.equal(legacy.detailFullListPages,0)
 assert.doesNotMatch(JSON.stringify(summary),/PRIVATE_ACCOUNT_TAG|OLD_ACCOUNT_TAG|PRIVATE_CONTACT_ID|PRIVATE_MESSAGE_BODY|1234567890123456|12345678/)
})

test('offline owner tool delivery exports only latest validated numeric coverage without identities or tool content',async t=>{
 const {read}=await helper(t,'',{prepare:({duty})=>{
  for(const [tag,coverage] of [['PRIVATE_ACCOUNT_A',{modelInputs:3,candidateRows:6,completeRows:3,partialInputs:2,secret:'PRIVATE_TOOL_CONTENT'}],['PRIVATE_ACCOUNT_B',undefined],['PRIVATE_ACCOUNT_C',{modelInputs:true,candidateRows:6,completeRows:3,partialInputs:2}]]){
   const runtime=join(duty,'accounts',tag,'runtime');mkdirSync(runtime,{recursive:true})
   writeFileSync(join(runtime,'owner-dm-agent.json'),JSON.stringify({version:1,items:[],history:['PRIVATE_DM'],lastToolContextDelivery:coverage}))
  }
 }})
 const data=read('natural-chat-diagnostics.json')
 assert.deepEqual(data.ownerToolContextCoverage,{unknownAccounts:2,measuredAccounts:1,modelInputs:3,candidateRows:6,completeRows:3,partialInputs:2})
 assert.doesNotMatch(JSON.stringify(data),/PRIVATE_ACCOUNT|PRIVATE_TOOL_CONTENT|PRIVATE_DM/)
})

test('exporter links only exact same-account explicit reselection requests and same-choice receipts',async t=>{
 const {createHash}=await import('node:crypto')
 const source='11111111-1111-4111-8111-111111111111'
 const ref=createHash('sha256').update('life-prompt-or-target-v1\0'+source).digest('hex').slice(0,16)
 const {read}=await helper(t,'',{prepare:({duty})=>{
  const put=(account,id,trigger,steps)=>{
   const dir=join(duty,'life-decision-traces',account);mkdirSync(dir,{recursive:true})
   writeFileSync(join(dir,id+'.json'),JSON.stringify({id,trigger,at:1800000000000,state:'finished',steps}))
  }
  put('a'.repeat(16),source,'automatic',[{type:'model-input',modelScene:'autonomous-life',inputChars:12345},{type:'model-choice',action:'consider_inner_life',code:'valid',thoughtLink:'not-proposed'},{type:'context-evidence',kind:'inner-life-reselection',code:'requested'}])
  const child=[{type:'start',sourceRef:ref},{type:'model-input',modelScene:'autonomous-life',inputChars:1000,thoughtRefs:['a'.repeat(16)]},{type:'model-output'},{type:'model-choice',action:'inspect_video_discussion',code:'valid',thoughtLink:'instant',thoughtLinkRef:'a'.repeat(16),text:'PRIVATE_VALUE'},{type:'action-result',action:'inspect_video_discussion',result:'verified-discussion-read'},{type:'model-choice',action:'skip',code:'valid',thoughtLink:'retained'},{type:'action-result',action:'observe_video',result:'visual-read-verified'}]
  put('a'.repeat(16),'22222222-2222-4222-8222-222222222222','inner-life-reselection',child)
  put('b'.repeat(16),'33333333-3333-4333-8333-333333333333','inner-life-reselection',[{type:'start',sourceRef:ref},{type:'model-choice',action:'skip',code:'valid',thoughtLink:'PRIVATE_VALUE'}])
 }})
 const data=read('life-continuity-diagnostics.json')
 assert.equal(data.reselectionTraceOccurrences['matched-explicit-request'],1)
 assert.equal(data.reselectionTraceOccurrences['matched-origin-automatic'],1)
 assert.equal(data.reselectionTraceOccurrences['matched-valid-choice'],1)
 assert.equal(data.reselectionTraceOccurrences['source-unproven'],1)
 assert.equal(data.thoughtChoiceLinkOccurrences['instant/receipt-recorded'],1)
 assert.equal(data.thoughtChoiceLinkOccurrences['instant/matched-input-reference'],1)
 assert.equal(data.thoughtChoiceLinkOccurrences['retained/input-reference-unproven'],1)
 assert.equal(data.thoughtChoiceLinkOccurrences['retained/receipt-not-recorded'],1)
 assert.equal(data.lifeTriggerObservations.automatic.promptCharsMedian,12345)
 assert.equal(data.lifeTriggerObservations['inner-life-reselection'].validChoices,3)
 assert.doesNotMatch(JSON.stringify(data),new RegExp(ref+'|PRIVATE_VALUE|'+source))
})

test('attention exporter correlates bounded real trace input and receipts without crossing a truncated or legacy gap',async t=>{
 const {createLifeDecisionTrace}=await import('../lib/life-decision-trace.mjs')
 const aliases=['a','b','c','d','e','f'].map(x=>x.repeat(16))
 const actionRef='1'.repeat(16),wrong='2'.repeat(16),retainedRef='3'.repeat(16)
 const fill=(run,n=96)=>{for(let i=0;i<n;i++)run.step('candidate-scan',{provided:i})}
 const choice=(run,ref,link='retained')=>run.step('model-choice',{action:'skip',code:'valid',thoughtLink:link,thoughtLinkRef:ref,actionRef})
 const input=(run,ref)=>run.step('model-input',{modelScene:'autonomous-life',thoughtRefs:[ref],prompt:'PRIVATE_PROMPT'})
 const result=(run,ref=actionRef)=>run.step('execution-result',{action:'skip',actionRef:ref,result:'voluntary-rest'})
 const {read}=await helper(t,'',{prepare:({duty})=>{
  let now=Date.now()
  const traces=createLifeDecisionTrace({dataDir:duty,getAccountTag:()=> '9'.repeat(16),now:()=>now})
  // Actual trace writer: exact input in prefix, choice and receipt in tail.
  let run=traces.begin({mode:'active'});fill(run,95);input(run,aliases[0]);choice(run,aliases[0]);result(run)
  run.step('context-evidence',{kind:'free-motivation',code:'thinking-choice',selection:'think'})
  run.step('context-evidence',{kind:'retained-thought-lifecycle',code:'retained',retainedRef,text:'PRIVATE_THOUGHT'})
  run.finish({state:'finished'})
  // Later day, input wholly in tail, unrelated same-action result is not proof.
  now+=86400000;run=traces.begin({mode:'active'});fill(run);input(run,aliases[1]);choice(run,aliases[1]);result(run,wrong)
  run.step('context-evidence',{kind:'free-motivation',code:'thinking-resumed'})
  run.step('context-evidence',{kind:'instant-thought',code:'accepted',instantRef:'5'.repeat(16),text:'PRIVATE_THOUGHT'})
  run.step('context-evidence',{kind:'instant-thought-repeat',code:'same-as-current'})
  run.step('context-evidence',{kind:'instant-thought',code:'released',reason:'focus-not-renewed'})
  run.step('context-evidence',{kind:'retained-thoughts',code:'offered',provided:1})
  run.step('context-evidence',{kind:'retained-thought-lifecycle',code:'revised',retainedRef})
  run.step('context-evidence',{kind:'free-motivation',code:'thinking-choice',selection:'rest'})
  run.step('context-evidence',{kind:'video-selection',code:'selection-recorded',selectionRef:'4'.repeat(16)})
  run.finish({state:'finished'})
  // Later unrelated input blocks use of the prior same-run alias.
  run=traces.begin({mode:'active'});fill(run);input(run,aliases[2]);run.step('model-input',{action:'consider_inner_life'});choice(run,aliases[2]);result(run);run.finish({state:'finished'})
  // Bounded tail really loses a middle span: do not pair across it.
  run=traces.begin({mode:'active'});fill(run,95);input(run,aliases[3])
  for(let i=0;i<97;i++)run.step('context-evidence',{kind:'free-motivation',code:'not-offered'})
  choice(run,aliases[3]);result(run);run.finish({state:'finished'})
  // Capped legacy row has a prefix choice with an unprovable later receipt.
  const dir=join(duty,'life-decision-traces','legacy');mkdirSync(dir,{recursive:true})
  const legacySteps=Array.from({length:94},()=>({type:'candidate-scan'}))
  legacySteps.push({type:'model-input',thoughtRefs:[aliases[4]]},{type:'model-choice',action:'skip',code:'valid',thoughtLink:'instant',thoughtLinkRef:aliases[4],actionRef})
  writeFileSync(join(dir,'old.json'),JSON.stringify({flowVersion:1,detailTruncated:true,state:'finished',steps:legacySteps,continuityTail:[{type:'execution-result',action:'skip',actionRef}]}))
  // Invalid choices still separate input and receipts; unknown private labels are ignored.
  writeFileSync(join(dir,'invalid.json'),JSON.stringify({state:'finished',steps:[
   {type:'model-input',thoughtRefs:[aliases[5]]},{type:'model-choice',code:'invalid',action:'skip'},
   {type:'model-choice',action:'skip',code:'valid',thoughtLink:'instant',thoughtLinkRef:aliases[5]},
   {type:'context-evidence',kind:'free-motivation',code:'PRIVATE_LABEL'},
   {type:'context-evidence',kind:'retained-thought-lifecycle',code:'released',retainedRef:'PRIVATE_ID'}
  ]}))
 }})
 const data=read('life-continuity-diagnostics.json'),links=data.thoughtChoiceLinkOccurrences,evidence=data.autonomousAttentionEvidenceOccurrences,coverage=data.autonomousAttentionCoverage
 assert.equal(coverage['bounded-with-input-boundaries'],3)
 assert.equal(coverage['capped-with-unproven-span'],2)
 assert.equal(coverage['uncapped-traces'],1)
 assert.equal(links['retained/matched-input-reference'],2)
 assert.equal(links['retained/input-reference-unproven'],2)
 assert.equal(links['retained/receipt-recorded'],3)
 assert.equal(links['retained/receipt-not-recorded'],1)
 assert.equal(links['instant/matched-input-reference'],1)
 assert.equal(links['instant/input-reference-unproven'],1)
 assert.equal(links['instant/receipt-unproven'],1)
 assert.equal(links['instant/receipt-not-recorded'],1)
 assert.equal(evidence['thinking-choice/think'],1);assert.equal(evidence['thinking-choice/rest'],1)
 assert.equal(evidence['free-motivation/thinking-resumed'],1)
 assert.equal(evidence['instant-thought/accepted'],1);assert.equal(evidence['instant-thought-repeat/same-as-current'],1)
 assert.equal(evidence['instant-thought/released'],1);assert.equal(evidence['instant-thought/released-focus-not-renewed'],1)
 assert.equal(evidence['retained-thought-lifecycle/retained'],1);assert.equal(evidence['retained-thought-lifecycle/revised'],1)
 assert.equal(evidence['retained-thought-lifecycle/released'],undefined)
 assert.equal(evidence['retained-thoughts/offered'],1);assert.equal(evidence['video-selection/selection-recorded'],1)
 assert.equal(data.lifeTriggerObservations.automatic.validChoices,undefined,'legacy trigger counters remain prefix-only')
 assert.doesNotMatch(JSON.stringify(data),new RegExp('PRIVATE_|'+[...aliases,actionRef,wrong,retainedRef].join('|')))
})

test('Life 分镜按父选择与各窗口回执统计，无旧轮次也可定位；缺少或错配编号不补造成功',async t=>{
 for(const broken of [false,true]){
  const {read}=await helper(t,'',{excludePrivate:true,prepare:({duty})=>{
   const dir=join(duty,'life-decision-traces','a'.repeat(16));mkdirSync(dir,{recursive:true})
   const parent='b'.repeat(16),action='focus_video'
   const steps=[{type:'model-choice',action,code:'valid',actionRef:parent}]
   for(const k of ['c','d']){
     const actionRef=k.repeat(16)
     steps.push({type:'action-start',action,actionRef},{type:'action-result',action,actionRef,parentActionRef:broken?'f'.repeat(16):parent,result:k==='c'?'focused-visual-read-verified':'focus-evidence-unverified'})
   }
   writeFileSync(join(dir,'one.json'),JSON.stringify({steps}))
   writeFileSync(join(duty,'vision-production-last.json'),JSON.stringify({version:1,at:Date.now(),ok:false,mode:'independent_dsh',status:'subagent_error',errorCode:'vision-dsh-attachment',error:'SECRET'}))
  }})
  const d=read('diagnostic-coverage.json'),v=d.perQuestion.lifeVideoObservation
  assert.equal(v.legacyRoundsAvailable,false)
  assert.equal(v.hasLinkedExecution,!broken)
  assert.equal(v.byTraceEvent.receipts??0,broken?0:2)
  assert.equal(v.byTraceEvent.verifiedReads??0,broken?0:1)
  assert.equal(v.byTraceEvent.unverifiedReads??0,broken?0:1)
  assert.equal(d.missingOrUnobservable.includes('life-video-receipt-unconfirmed'),broken)
  assert.equal(d.missingOrUnobservable.includes('video-round-history-missing'),false)
  assert.equal(read('visual-model-last-run.json').errorCode,'vision-dsh-attachment')
  assert.doesNotMatch(JSON.stringify([v,read('visual-model-last-run.json')]),/SECRET|bbbbbbbbbbbbbbbb/)
 }
})

test('private full export projects only surviving original instant thought text with trace coverage',async t=>{
 const now=Date.now(),a='a'.repeat(16),b='b'.repeat(16),c='c'.repeat(16),d='d'.repeat(16),e='e'.repeat(16),f='f'.repeat(16),g='0'.repeat(16);
 const identity='1'.repeat(64);
 const prepare=({duty})=>{
  const folder=join(duty,'instant-thought-recovery'),traces=join(duty,'life-decision-traces','2'.repeat(16));
  mkdirSync(folder);mkdirSync(traces,{recursive:true});
  const row=(ref,text,extra={})=>({version:1,identity,ref,text,at:now-1000,phase:'solitude',historyEligible:true,...extra});
  const write=(name,data)=>writeFileSync(join(folder,name),JSON.stringify(data));
  write('current.json',row(a,'也许可以先比较两种方法',{context:[{ref:g,text:'PRIVATE CONTEXT ONLY'}]}));
  write('history-'+b+'.json',row(b,'换个角度看看'));write('history-'+c+'.json',row(c,'明确放下的旧念头'));
  write('history-'+d+'.json',row(d,'过期正文',{at:now-8*86400000}));
  write('history-'+e+'.json',row(e,'cookie=secret'));
  write('history-'+f+'.json',row(f,'尚未获得历史保留资格',{historyEligible:false}));
  write('continuation.json',{identity,text:'PRIVATE CONTINUATION'});
  const event=(instantRef,code,extra={})=>({at:now-500,type:'context-evidence',kind:'instant-thought',instantRef,code,...extra});
  writeFileSync(join(traces,'trace.json'),JSON.stringify({at:now-500,state:'done',steps:[event(a,'accepted'),event(b,'accepted'),event(c,'released'),event(g,'accepted')]}));
 };
 const result=await helper(t,'',{prepare,full:true});
 const snapshot=result.read('instant-thought-text-evidence.json');
 assert.equal(snapshot.availableRows,2);assert.equal(snapshot.observedTraceRefs,4);assert.equal(snapshot.matchedTraceRefs,2);
 assert.deepEqual(snapshot.rows.map(r=>r.text),['也许可以先比较两种方法','换个角度看看']);
 assert.deepEqual(snapshot.unavailableTraceRefs,[g,c]);assert.equal(snapshot.omitted['explicit-release'],1);
 assert.equal(snapshot.omitted['expired-or-future'],1);assert.equal(snapshot.omitted['unsafe-text'],1);assert.equal(snapshot.omitted['invalid-or-changed-record'],1);
 assert.doesNotMatch(JSON.stringify(snapshot),/PRIVATE CONTEXT|PRIVATE CONTINUATION|cookie=secret|明确放下|过期正文|1111111111111111/);
 assert.equal(existsSync(join(result.out,'_expanded-state','instant-thought-recovery')),false);
 for (const options of [{full:false},{full:true,excludePrivate:true}]){
  const ordinary=await helper(t,'',{prepare,...options});
  assert.equal(existsSync(join(ordinary.out,'_diagnostics','instant-thought-text-evidence.json')),false);
 }
});

test('business export excludes private pending study deltas and reports only bounded progress codes',async t=>{
 const prepare=({duty})=>{
  const traces=join(duty,'life-decision-traces','a'.repeat(24))
  mkdirSync(traces,{recursive:true})
  const folder=join(duty,'life-opportunities')
  mkdirSync(folder)
  writeFileSync(join(folder,'a'.repeat(16)+'.json'),JSON.stringify({pendingStudyThought:{updates:[{text:'PRIVATE_DELTA'}]}}))
  const step=(kind,code,origin)=>({type:'context-evidence',kind,code,origin})
  writeFileSync(join(traces,'older.json'),JSON.stringify({pluginVersion:'PRIVATE_DELTA',at:-1,steps:[step('study-lookup','empty')]}))
  writeFileSync(join(traces,'next.json'),JSON.stringify({pluginVersion:'2.8.8-dev.42',at:Date.UTC(2026,11,30),steps:[step('study-direction','other')]}))
  writeFileSync(join(traces,'run.json'),JSON.stringify({pluginVersion:'2.8.8-dev.42',at:Date.UTC(2026,11,29),steps:[
    step('study-coverage','native-offered'),step('study-coverage','native-files'),step('study-coverage','native-pending'),
    step('study-selection','native-saved'),step('study-selection','native-not-saved'),
    step('study-outcome','file-passed'),step('study-outcome','file-retry'),step('study-outcome','file-rechecked'),
    step('study-outcome','file-transfer'),step('study-outcome','file-unchecked'),step('study-composition','native-cancelled'),
    step('study-direction','related-offered'),step('study-direction','related-picked'),step('study-composition','plot-saved'),step('study-composition','plot-adapted'),
    step('study-direction','compact'),step('study-composition','plot-retired'),step('study-composition','art-saved'),step('study-composition','art-existing'),step('study-composition','art-unavailable'),
    step('study-coverage','menuPending'),step('study-coverage','menuResearch'),step('study-direction','picked-skill'),step('study-direction','evidence-needed'),
    step('study-direction','browse'),step('study-direction','picked'),step('study-direction','opened'),
    step('study-entry','rethink'),step('study-selection','reframe-saved'),step('study-processing','compute-saved'),step('study-composition','pixels-ready'),
    step('study-composition','image-saved'),step('study-composition','paused'),step('study-composition','image-retained'),
    step('study-composition','selected'),step('study-composition','advance'),step('study-composition','PRIVATE_DELTA'),
    step('study-in-life','no-card'),step('study-in-life','budget-omitted'),step('study-in-life','offered'),step('study-in-life','proposed'),step('study-in-life','practiced'),
    step('study-in-life','work-saved'),step('study-outcome','work-saved'),step('study-in-life','PRIVATE_DELTA'),
    step('study-motivation','revisits'),step('study-coverage','revisitWaiting'),step('study-outcome','method-transfer'),
    step('study-motivation','roleLeads'),step('study-window','life-menu'),step('study-window','no-study-draft'),step('study-direction','continuation-focused'),
    step('study-coverage','frameReview'),step('study-outcome','cross-day-practice'),step('study-selection','verifyRecognition-saved'),step('study-coverage','discovery'),step('study-coverage','quiz'),step('study-outcome','located'),step('study-outcome','capture-only'),
    step('study-coverage','invitationWaiting'),step('study-coverage','classificationWaiting'),step('study-coverage','classificationWaiting'),step('study-outcome','watch-received'),step('study-outcome','watch-PRIVATE_DELTA'),step('study-outcome','PRIVATE_DELTA-empty'),
    step('study-coverage','collect'),step('study-selection','inspect-saved'),step('study-processing','mismatch'),step('study-processing','preview'),step('study-processing','cancelled'),step('study-processing','unverified'),step('study-processing','PRIVATE_DELTA'),step('study-progress','first','self'),step('study-progress','first','PRIVATE_DELTA'),step('study-thought','recovered'),step('study-thought','PRIVATE_DELTA'),step('study-coverage','classification'),step('study-coverage','PRIVATE_DELTA'),step('study-selection','role-saved'),step('study-selection','source-not-saved'),step('study-selection','PRIVATE_DELTA')]}))
 }
 const {out}=await helper(t,'',{full:true,excludePrivate:true,prepare})
 assert.equal(existsSync(join(out,'_diagnostics','life-continuity-diagnostics.json')),false)
 const {read}=await helper(t,'',{full:true,prepare})
 const data=read('life-continuity-diagnostics.json')
 const windows=data.studyByVersionAndUtcDay
 assert.equal(windows.length,3)
 const today=windows.find(x=>x.day==='2026-12-29')
 assert.equal(today.version,'2.8.8-dev.42')
 for(const key of ['study-coverage/native-offered','study-coverage/native-files','study-coverage/native-pending',
   'study-selection/native-saved','study-selection/native-not-saved','study-outcome/file-passed','study-outcome/file-retry','study-outcome/file-rechecked',
   'study-outcome/file-transfer','study-outcome/file-unchecked','study-composition/native-cancelled',
   'study-coverage/menuPending','study-coverage/menuResearch','study-direction/picked-skill','study-direction/evidence-needed',
   'study-direction/related-offered','study-direction/related-picked','study-composition/plot-saved','study-composition/plot-adapted','study-direction/compact','study-composition/plot-retired','study-composition/art-saved','study-composition/art-existing','study-composition/art-unavailable','study-entry/rethink','study-selection/reframe-saved','study-processing/compute-saved','study-composition/pixels-ready','study-direction/browse','study-direction/picked','study-direction/opened','study-composition/image-saved','study-composition/paused','study-composition/image-retained','study-composition/selected','study-composition/advance','study-in-life/no-card','study-in-life/budget-omitted','study-in-life/offered','study-in-life/proposed','study-in-life/practiced','study-in-life/work-saved','study-outcome/work-saved',
   'study-motivation/revisits','study-coverage/revisitWaiting','study-outcome/method-transfer','study-outcome/watch-received','study-coverage/collect','study-selection/inspect-saved','study-motivation/roleLeads',
   'study-window/life-menu','study-window/no-study-draft','study-direction/continuation-focused','study-coverage/frameReview','study-outcome/cross-day-practice','study-selection/verifyRecognition-saved','study-coverage/discovery','study-coverage/quiz','study-outcome/located','study-outcome/capture-only'])
   assert.equal(today.counts[key],1)
 assert.equal(today.counts['study-direction/other'],undefined)
 assert.equal(today.counts['study-coverage/classificationWaiting'],2)
 assert.equal(today.tracesWithEvidence['study-coverage/classificationWaiting'],1)
 assert.equal(today.tracesWithEvidence['study-coverage/invitationWaiting'],1)
 assert.equal(today.tracesWithEvidence['study-direction/other'],undefined)
 assert.equal(windows.find(x=>x.day==='unknown').version,'unknown')
 assert.equal(windows.find(x=>x.day==='unknown').counts['study-lookup/empty'],1)
 assert.equal(data.privateEvidenceOccurrences['study-progress/self/first'],1)
 for(const code of ['mismatch','preview','cancelled','unverified'])assert.equal(data.privateEvidenceOccurrences['study-processing/'+code],1)
 assert.equal(data.privateEvidenceOccurrences['study-thought/recovered'],1)
 for(const key of ['study-coverage/classification','study-selection/role-saved','study-selection/source-not-saved'])assert.equal(data.privateEvidenceOccurrences[key],1)
 assert.doesNotMatch(JSON.stringify(data),/PRIVATE_DELTA/)
 assert.equal(existsSync(join(out,'_expanded-state','life-opportunities')),false)
})

test('study diagnostics verify nested and legacy heads without exporting private links or labels',async t=>{
 const {createHash}=await import('node:crypto')
 const scope='a'.repeat(16)
 const prepare=({duty})=>{
  const folder=join(duty,'local-workbench',scope)
  mkdirSync(join(folder,'projects','2'),{recursive:true})
  const projects=[{id:1,fromInstant:true,step:{workSample:{version:1,body:'PRIVATE_SAMPLE'},textCheck:{passed:true}},
    artifact:{version:2,body:'PRIVATE_SAMPLE'},frames:[{linkedFrom:'life',linkBasis:'PRIVATE_LABEL'}]},
   {id:2,step:{workSample:{version:1,body:'PRIVATE_CURRENT'},textCheck:{passed:false}},
    artifact:{version:1,body:'PRIVATE_CURRENT'},decision:{choice:'pending',why:'PRIVATE_DECISION'},roleLead:'PRIVATE_ROLE',sources:[{title:'PRIVATE_SOURCE'}],learningTrack:'skill',ideaRef:'b'.repeat(16),organized:{why:'PRIVATE_WHY'},craft:{field:'PRIVATE_FIELD'},selection:{reason:'PRIVATE_REASON'},anchor:'PRIVATE_HASH',frames:[{hash:'PRIVATE_HASH',linkedFrom:'session',linkBasis:'subject'}]},
   {id:3}].map(row=>{
    const body=JSON.stringify({...row,title:'PRIVATE_TITLE',scope})
    const head=createHash('sha256').update(body).digest('hex')
    writeFileSync(join(row.id===2?join(folder,'projects','2'):folder,head+'.json'),row.id===3?'{}':body)
    return {id:row.id,head}
   })
  writeFileSync(join(folder,'index.json'),JSON.stringify({scope,study:{projects}}))
 }
 const {read}=await helper(t,'',{full:true,prepare})
 const d=read('life-continuity-diagnostics.json').skillLearningHeadCoverage
 assert.deepEqual([d.listed,d.readable,d.unreadable,d.nestedHeads],[3,2,1,1])
 assert.deepEqual([d.researchHeads,d.legacyHeads,d.skillHeads,d.instantHeads,d.ideaLinkedHeads],[0,1,1,1,1])
 assert.deepEqual([d.autonomousTracks,d.plannedSkills,d.selectedPortraits,d.withdrawnPortraits],[1,1,1,0])
 assert.deepEqual([d.candidateFrames,d.legacyLinks,d.subjectLinks],[1,1,1])
 assert.deepEqual([d.verifiedCopies,d.summaryOnly],[1,1])
 assert.deepEqual([d.matchingWorkChecks,d.historicalWorkChecks,d.noteChecks],[1,1,0])
 const nested=d.headEvidence.find(r=>r.nested)
 assert.equal(nested.verifiedCopy,false)
 assert.equal(d.headEvidence.find(r=>!r.nested).verifiedCopy,true)
 assert.deepEqual([nested.decision,nested.roleLead,nested.selected,nested.classified,nested.sourceCount,nested.frameCount],['pending',true,true,true,1,1])
 assert.deepEqual(d.headEvidence.map(r=>[r.id,r.candidates,r.links[0].basis]),[[1,1,'legacy'],[2,0,'subject']])
 assert.doesNotMatch(JSON.stringify(d),/PRIVATE_|aaaaaaaaaaaaaaaa|bbbbbbbbbbbbbbbb/)
 const business=await helper(t,'',{full:true,excludePrivate:true,prepare})
 assert.equal(existsSync(join(business.out,'_diagnostics','life-continuity-diagnostics.json')),false)
})
