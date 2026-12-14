import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readdirSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'
import {listSessions,fetchMsgs} from '../lib/dm.mjs'
import {createHttpDiagnostics} from '../lib/bili-http-diagnostics.mjs'
const cred={sessdata:'secret-cookie',bili_jct:'secret-csrf',buvid3:'secret-device'}
const rows=dir=>readdirSync(dir).filter(n=>n.startsWith('bili-http-node-')).flatMap(n=>readFileSync(join(dir,n),'utf8').trim().split('\n').map(JSON.parse))
test('actual DM request and HTTP 200/-509 are recorded once; local cooldown never becomes HTTP',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'net01-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));let now=Date.now(),calls=0
 const budget=createBiliReadBudget({dataDir:dir,now:()=>now});const original=globalThis.fetch;t.after(()=>globalThis.fetch=original)
 globalThis.fetch=async()=>{calls++;return {status:200,json:async()=>({code:-509,message:'private-raw-error'})}}
 await assert.rejects(listSessions(cred,{readBudget:budget}),/code=-509/)
 const before=rows(dir);assert.equal(before.length,1);assert.equal(before[0].code,-509);assert.equal(before[0].status,200);assert.equal(before[0].path,'/session_svr/v1/session_svr/get_sessions')
 const reloaded=createBiliReadBudget({dataDir:dir,now:()=>now});assert.equal(reloaded.status().blocked,true)
 await assert.rejects(listSessions(cred,{readBudget:reloaded}),{name:'BiliReadDeferredError'});assert.equal(calls,1)
 assert.equal(rows(dir).length,2);assert.equal(rows(dir)[1].localBlock,true)
 assert.doesNotMatch(JSON.stringify(rows(dir)),/secret|private-raw-error|\?/)
})
test('a failed fetch and retry are individually observed; no UID or response text reaches logs',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'net01-retry-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));let calls=0
 const budget=createBiliReadBudget({dataDir:dir});const original=globalThis.fetch;t.after(()=>globalThis.fetch=original)
 globalThis.fetch=async()=>{if(++calls===1)throw Error('fetch failed secret-cookie');return {status:200,json:async()=>({code:0,data:{messages:[]}})}}
 await fetchMsgs(cred,'123456789123456789',10,{readBudget:budget})
 assert.equal(calls,2);const got=rows(dir);assert.equal(got.length,2);assert.equal(got[0].status,null);assert.equal(got[1].code,0);assert.equal(got[0].explicitRetry,undefined);assert.equal(got[1].explicitRetry,true);const {summarizeHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs');assert.equal(summarizeHttpDiagnostics(dir).windows[1].explicitRetries,1);assert.doesNotMatch(JSON.stringify(got),/123456789123456789|secret-cookie/)
})
test('diagnostic failure is optional and retention only deletes own expired regular files',t=>{
 const dir=mkdtempSync(join(tmpdir(),'net01-retention-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const now=Date.now(),hour=Math.floor(now/3600000)
 writeFileSync(join(dir,`bili-http-node-${hour-50}.jsonl`),'old');writeFileSync(join(dir,'unrelated.jsonl'),'keep')
 const observer=createHttpDiagnostics({dataDir:dir,now:()=>now});observer.begin('dm-list')({status:200,code:0});assert.ok(!readdirSync(dir).includes(`bili-http-node-${hour-50}.jsonl`));assert.ok(readdirSync(dir).includes('unrelated.jsonl'))
 const dir2=join(dir,'missing');assert.doesNotThrow(()=>createHttpDiagnostics({dataDir:dir2}).begin('dm-list')({status:200,code:0}))
})

test('offline projection keeps platform response separate from local blocks and marks incomplete coverage',async t=>{
 const {summarizeHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs')
 const dir=mkdtempSync(join(tmpdir(),'net01-report-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));let now=Date.now()-120000
 const obs=createHttpDiagnostics({dataDir:dir,now:()=>now})
 obs.begin('dm-list')({status:200,code:0});now+=30000;obs.begin('dm-list')({status:200,code:-509});now+=1000;obs.blocked('dm-list')
 const summary=summarizeHttpDiagnostics(dir,{now});assert.equal(summary.windows[1].attempts,2);assert.equal(summary.windows[1].localBlocks,1);assert.equal(summary.last509.code,-509);assert.match(summary.coverage,/partial/)
 const before=summarizeHttpDiagnostics(dir,{now,beforeLatest509:true});assert.equal(before.windows[1].attempts,1);assert.equal(before.windows[1].localBlocks,0)
})

test('media observations are grouped without URLs and overlap excludes local blocks and touching intervals',async t=>{
 const {summarizeHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs')
 const dir=mkdtempSync(join(tmpdir(),'net01-media-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const now=Date.now(),a=now-30000
 const row=(kind,path,at,finishedAt,status,code=null,host='media.bilibili')=>({source:'python',kind,path,host,at,finishedAt,status,code})
 const records=[row('video-cdn','/video',a,a+10000,302),row('video-cdn','/video',a+10000,a+20000,206),row('preview-metadata','/x/player/videoshot',a+5000,a+15000,200,-509,'api.bilibili.com'),row('subtitle','/subtitle',a+20000,a+21000,200),row('video-cdn','/secret-signed-url',a,a+1,200),row(['video-cdn'],'/video',a,a+1,200)]
 for(const r of records){const name=`bili-http-python-${Math.floor(r.at/3600000)}.jsonl`,file=join(dir,name);writeFileSync(file,JSON.stringify(r)+'\n',{flag:'a'})}
 const obs=createHttpDiagnostics({dataDir:dir,now:()=>a+6000});obs.blocked('dm-list')
 const result=summarizeHttpDiagnostics(dir,{now}),w=result.windows[1]
 assert.equal(w.attempts,4);assert.equal(w.localBlocks,1);assert.equal(w.peakObservedOverlap,2);assert.equal(w.code509,1);assert.equal(w.redirectResponses,1);assert.equal(w.byEndpoint['python media.bilibili/video'].attempts,2);assert.equal(result.invalidRows,2);assert.doesNotMatch(JSON.stringify(result),/secret-signed-url/)
 const before=summarizeHttpDiagnostics(dir,{now,beforeLatest509:true});assert.equal(before.windows[1].attempts,1);assert.equal(before.windows[1].peakObservedOverlap,1)
})


test('ASR client observations and exact DM retry dispatches are additive, never inferred from endpoint repetition',async t=>{
 const {summarizeHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs')
 const dir=mkdtempSync(join(tmpdir(),'net01-asr-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const now=Date.now(),a=now-1000
 const obs=createHttpDiagnostics({dataDir:dir,now:()=>a});obs.begin('dm-messages')({status:200,code:0});obs.begin('dm-messages')({status:200,code:0});obs.begin('dm-messages',{explicitRetry:true})({status:429});obs.blocked('dm-messages')
 const row={source:'python',kind:'asr-ytdlp',host:'media.bilibili',path:'/asr-ytdlp',at:a,finishedAt:now,status:206,code:null,explicitRetry:true}
 writeFileSync(join(dir,`bili-http-python-${Math.floor(a/3600000)}.jsonl`),JSON.stringify(row)+'\n'+JSON.stringify({...row,path:'/secret-signed-url'})+'\n')
 const result=summarizeHttpDiagnostics(dir,{now}),w=result.windows[1]
 assert.equal(w.attempts,4);assert.equal(w.localBlocks,1);assert.equal(w.explicitRetries,1);assert.equal(w.byEndpoint['node api.vc.bilibili.com/svr_sync/v1/svr_sync/fetch_session_msgs'].explicitRetries,1);assert.equal(w.byEndpoint['python media.bilibili/asr-ytdlp'].attempts,1);assert.equal(w.byEndpoint['python media.bilibili/asr-ytdlp'].explicitRetries,0);assert.equal(result.invalidRows,1);assert.doesNotMatch(JSON.stringify(result),/secret-signed-url/);assert.match(result.coverage,/legacy rows lack the marker/)
})

test('exact target comparisons are instance and account-generation scoped, nonpersistent, and separate from retries',async t=>{
 const {summarizeHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs');const dir=mkdtempSync(join(tmpdir(),'net01-target-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));let scope=1;const now=Date.now()-1000
 const o=createHttpDiagnostics({dataDir:dir,now:()=>now,getObservationScope:()=>scope});const emit=(target,explicitRetry=false)=>o.begin('dm-messages',{target,explicitRetry})({status:200});emit('https://example.invalid/?secret=alpha');emit('https://example.invalid/?secret=alpha',true);emit('https://example.invalid/?secret=alpha');emit('https://example.invalid/?secret=beta');scope++;emit('https://example.invalid/?secret=beta');scope++;emit('https://example.invalid/?secret=alpha');emit(undefined);emit('https://example.invalid/?secret=alpha');scope=null;emit('https://example.invalid/?secret=alpha')
 const got=rows(dir);assert.deepEqual(got.map(x=>x.sameTargetAsPrevious),[undefined,true,true,false,undefined,undefined,undefined,undefined,undefined]);assert.doesNotMatch(JSON.stringify(got),/secret|alpha|beta|digest|example.invalid/);const w=summarizeHttpDiagnostics(dir).windows[1];assert.equal(w.attempts,9);assert.equal(w.targetComparisons,3);assert.equal(w.sameTargetAsPrevious,2);assert.equal(w.sameTargetNonRetry,1);assert.equal(w.explicitRetries,1)
})

test('cover and incoming image client calls share the existing diagnostic stream without image URLs',async t=>{
 const {fetchBiliCover}=await import('../lib/bili-cover-proxy.mjs');const {readBiliImageForModel}=await import('../lib/incoming-image-vision.mjs');const dir=mkdtempSync(join(tmpdir(),'net01-images-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const budget=createBiliReadBudget({dataDir:dir,getObservationScope:()=>1})
 const image='https://i0.hdslb.com/bfs/archive/private-image.png',bytes=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(64)]),img=()=>new Response(bytes,{status:200,headers:{'content-type':'image/png'}})
 const cover=await fetchBiliCover('BV1xx411c7mD',{readBudget:budget,fetchImpl:async url=>url.startsWith('https://api.bilibili.com/')?new Response(JSON.stringify({code:0,data:{pic:image}}),{status:200}):img()});assert.ok(cover)
 await readBiliImageForModel(image,{beginHttpObservation:budget.beginHttpObservation,fetchImpl:async()=>img()});await assert.rejects(readBiliImageForModel(image,{beginHttpObservation:budget.beginHttpObservation,fetchImpl:async()=>{throw Error('private-image')}}),/private-image/)
 assert.deepEqual(rows(dir).map(r=>[r.kind,r.status]),[['cover-metadata',200],['cover-image',200],['incoming-image',200],['incoming-image',null]]);assert.doesNotMatch(JSON.stringify(rows(dir)),/private-image|BV1xx411c7mD|hdslb/)
})

test('optional scoped SDK observations remain client-level and accept only the synthetic path',async t=>{
 const {summarizeHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs');const dir=mkdtempSync(join(tmpdir(),'net01-sdk-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const now=Date.now(),a=now-1000
 const row={source:'python',kind:'sdk-read-http',host:'sdk.bilibili',path:'/client-request',at:a,finishedAt:now,status:200,code:null}
 writeFileSync(join(dir,`bili-http-python-${Math.floor(a/3600000)}.jsonl`),JSON.stringify(row)+'\n'+JSON.stringify({...row,path:'/private-token'})+'\n')
 const r=summarizeHttpDiagnostics(dir,{now});assert.equal(r.windows[1].attempts,1);assert.equal(r.windows[1].byEndpoint['python sdk.bilibili/client-request'].attempts,1);assert.equal(r.invalidRows,1);assert.doesNotMatch(JSON.stringify(r),/private-token/);assert.match(r.coverage,/optional scoped SDK/)
})

test('owner-scoped local report reads one ledger, suppresses results on scope change and discloses skipped files',async t=>{
 const {readScopedHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs');const dir=mkdtempSync(join(tmpdir(),'net01-scope-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));let now=Date.now()-3000
 const obs=createHttpDiagnostics({dataDir:dir,now:()=>now});obs.begin('dm-list')({status:200,code:0});now+=1000;obs.begin('dm-list')({status:200,code:-509});now+=1000;obs.blocked('dm-list')
 writeFileSync(join(dir,`bili-http-python-${Math.floor(now/3600000)}.jsonl`),Buffer.alloc(4*1024*1024+1,32))
 const opts={dataDir:dir,expectedScope:'epoch:account',now,getScope:()=> 'epoch:account'}
 const r=readScopedHttpDiagnostics(opts);assert.equal(r.ok,true);assert.equal(r.report.windows[1].attempts,2);assert.equal(r.report.windows[1].localBlocks,1);assert.equal(r.beforeLatest509.windows[1].attempts,1);assert.equal(r.report.unreadableFiles,1)
 let n=0;assert.deepEqual(readScopedHttpDiagnostics({...opts,getScope:()=>++n===1?'epoch:account':'different'}),{ok:false,reason:'account-changed'})
 assert.deepEqual(readScopedHttpDiagnostics({...opts,getScope:()=>null}),{ok:false,reason:'account-unavailable'})
 const route=readFileSync(new URL('../index.js',import.meta.url),'utf8').split("path === '/api/bili-duty/runtime-net01-diagnostics'")[1].split("if (req.method")[0];assert.match(route,/explicitManagementIntent\(req\)/);assert.match(route,/Cache-Control','no-store/);assert.match(route,/disasterPending\(\)\|\|migrationPending\(\)/);assert.match(route,/dataDir:accountRuntimeDir/)
})


test('new browser-marked local blocks are distinguishable from Node-labelled legacy observations, with no change to HTTP counts',async t=>{
 const {summarizeHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs');const dir=mkdtempSync(join(tmpdir(),'net01-browser-caller-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));let now=Date.now()
 const b=createBiliReadBudget({dataDir:dir,now:()=>now});b.acquire('dm-list');assert.throws(()=>b.acquire('dm-list',{caller:'browser'}),{name:'BiliReadDeferredError'});assert.throws(()=>b.acquire('dm-list'),{name:'BiliReadDeferredError'});b.beginHttpObservation('dm-list')({status:200,code:0})
 assert.deepEqual(rows(dir).map(x=>x.caller),['browser',undefined,undefined]);const w=summarizeHttpDiagnostics(dir,{now}).windows[1];assert.equal(w.attempts,1);assert.equal(w.localBlocks,2);assert.equal(w.byEndpoint['browser api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions'].localBlocks,1);assert.equal(w.byEndpoint['node api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions'].localBlocks,1)
})


test('admitted browser responses are grouped separately from host observations and retain numeric platform codes',async t=>{
 const {summarizeHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs');const dir=mkdtempSync(join(tmpdir(),'net01-browser-response-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const now=Date.now()
 const obs=createHttpDiagnostics({dataDir:dir,now:()=>now});obs.begin('dm-list')({status:200,code:0});obs.begin('dm-list',{caller:'browser'})({status:200,code:-509})
 const r=summarizeHttpDiagnostics(dir,{now});assert.equal(r.last509.caller,'browser');assert.equal(r.windows[1].attempts,2);assert.equal(r.windows[1].byEndpoint['browser api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions'].code509,1);assert.equal(r.windows[1].byEndpoint['node api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions'].attempts,1)
})

test('read reason is captured at queue submission, dispatch and completion; no caller-context crossover',async t=>{
 const {withReadReason,summarizeHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs');const dir=mkdtempSync(join(tmpdir(),'net01-reason-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const clock=Date.now(),queued=[]
 const budget=createBiliReadBudget({dataDir:dir,now:()=>clock,schedule:(_kind,task)=>new Promise((resolve,reject)=>queued.push(()=>Promise.resolve().then(task).then(resolve,reject))),logger:{warn(){}}})
 const submit=reason=>withReadReason(reason,()=>budget.schedule('dm-messages',()=>{budget.acquire('dm-messages');const finish=budget.beginHttpObservation('dm-messages');finish({status:200,code:0})}))
 const a=submit('manual-contact-check'),b=submit('owner-priority-check'),c=submit('untrusted secret reason');await withReadReason('http-fallback',async()=>{for(const task of queued)await task()});await Promise.all([a,b,c]);
 const ledger=JSON.parse(readFileSync(join(dir,'bili-read-budget.json'),'utf8'));assert.deepEqual(ledger.attempts.map(x=>x.readReason),['manual-contact-check','owner-priority-check',undefined]);assert.deepEqual(rows(dir).map(x=>x.readReason),['manual-contact-check','owner-priority-check',undefined]);
 const report=summarizeHttpDiagnostics(dir,{now:clock});assert.deepEqual(report.windows[1].byReadReason,{'manual-contact-check':{attempts:1,localBlocks:0},'owner-priority-check':{attempts:1,localBlocks:0},unknown:{attempts:1,localBlocks:0}});assert.doesNotMatch(JSON.stringify(report),/untrusted secret reason/)
})

test('admission, platform 509 and local block preserve distinct business causes in incident and HTTP logs',async t=>{
 const {withReadReason,summarizeHttpDiagnostics}=await import('../lib/bili-http-diagnostics.mjs');const dir=mkdtempSync(join(tmpdir(),'net01-incident-reason-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));let clock=Date.now();const logs=[]
 const budget=createBiliReadBudget({dataDir:dir,now:()=>clock,logger:{warn:m=>logs.push(m)}})
 await withReadReason('http-fallback',async()=>{budget.acquire('dm-unread');budget.beginHttpObservation('dm-unread')({status:200,code:0})});clock++
 await withReadReason('periodic-reconciliation',async()=>{budget.acquire('dm-list');budget.beginHttpObservation('dm-list')({status:200,code:-509});budget.noteError(Error('HTTP 200 code=-509'),'dm-list')});clock++
 assert.throws(()=>withReadReason('push-notification',()=>budget.acquire('dm-messages')),{name:'BiliReadDeferredError'});
 const event=budget.status().rateLimitEvents.at(-1);assert.equal(event.readReason,'periodic-reconciliation');assert.equal(event.last60Minutes.total,2);assert.equal(event.last60Minutes.byKindAndReason['dm-unread']['http-fallback'],1);assert.equal(event.last60Minutes.byKindAndReason['dm-list']['periodic-reconciliation'],1);assert.match(logs[0],/periodic-reconciliation/)
 const r=summarizeHttpDiagnostics(dir,{now:clock});assert.equal(r.last509.readReason,'periodic-reconciliation');assert.equal(r.windows[1].byReadReason['push-notification'].localBlocks,1);assert.equal(r.windows[1].attempts,2)
})
