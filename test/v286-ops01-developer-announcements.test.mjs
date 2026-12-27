import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {runInNewContext} from 'node:vm'
import {createEmergencyAnnouncements,ANNOUNCEMENT_SOURCE,ANNOUNCEMENT_API,ANNOUNCEMENT_MIRROR,ANNOUNCEMENT_ATOMGIT,serveEmergencyAnnouncements,ANNOUNCEMENT_PATH} from '../lib/emergency-announcements.mjs'
import {registerSharedInstanceBlocked} from '../lib/shared-instance.mjs'
const now=Date.parse('2026-12-03T08:00:00Z')
const notice=(overrides={})=>({id:'one',severity:'urgent',title:'升级说明',body:'请完全退出 DSH\n<img onerror=alert(1)>',...overrides})
const doc=(...notices)=>({schema:1,notices})
const json=(x)=>new Response(JSON.stringify(x),{headers:{'content-type':'application/json'}})
const nextTick=()=>new Promise(resolve=>setImmediate(resolve))

test('fixed public source, no personal request data, shared in-flight/cache and manual refresh; empty document retracts',async()=>{
 let calls=0,release,t=now
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.7',now:()=>t,fetchImpl:(url,options)=>{
  if(url.startsWith(ANNOUNCEMENT_ATOMGIT))return Promise.resolve(new Response('not deployed',{status:404}))
  assert.equal(ANNOUNCEMENT_SOURCE,'https://raw.githubusercontent.com/minedalang/dsh-dafeiyu-life/announcements/emergency.json');assert.equal(url,calls===1?ANNOUNCEMENT_SOURCE+'?refresh='+t:ANNOUNCEMENT_SOURCE);assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');assert.equal(options.headers,undefined);assert.equal(options.body,undefined)
  calls++;return new Promise(resolve=>{release=resolve})
 }})
 assert.equal(calls,0,'construction must not contact GitHub')
 const a=service.read(),b=service.read({refresh:true});assert.equal(a,b);await nextTick();assert.equal(calls,1)
 release(json(doc(notice())));const first=await a;assert.equal(first.state,'fresh');assert.equal(first.notices[0].body,notice().body);assert.equal(first.checkedAt,t)
 assert.deepEqual(await service.read(),first);assert.equal(calls,1)
 const fresh=service.read({refresh:true});await nextTick();release(json(doc()));assert.deepEqual((await fresh).notices,[]);assert.equal(calls,2)
 t+=600000;const later=service.read();await nextTick();assert.equal(calls,3);release(json(doc(notice())));assert.equal((await later).notices.length,1)
 await service.stop();await service.read({refresh:true});assert.equal(calls,3)
})

test('loaded version filters exact, bounds, numeric prereleases, stable versions and expiry, without leaking range metadata',async()=>{
 const rows=[notice({id:'all'}),notice({id:'exact',affectedVersions:{eq:'2.8.6-dev.7'}}),notice({id:'old',affectedVersions:{lt:'2.8.6'}}),notice({id:'future',affectedVersions:{gte:'2.8.6-dev.10'}}),notice({id:'range',affectedVersions:{gte:'2.8.5',lte:'2.8.6-dev.7'}}),notice({id:'expired',expiresAt:new Date(now).toISOString()}),notice({id:'later',expiresAt:new Date(now+1000).toISOString()})]
 let t=now
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.7',now:()=>t,fetchImpl:async()=>json(doc(...rows))})
 const first=await service.read();assert.deepEqual(first.notices.map(x=>x.id),['all','exact','old','range','later']);assert.equal(first.notices[1].affectedVersions,undefined)
 t+=1000;assert.deepEqual((await service.read()).notices.map(x=>x.id),['all','exact','old','range'])
 const stable=createEmergencyAnnouncements({version:'2.8.6',now:()=>t,fetchImpl:async()=>json(doc(...rows))})
 assert.deepEqual((await stable.read()).notices.map(x=>x.id),['all','future'])
})

test('network errors, HTTP errors, invalid UTF-8, bad schema, malformed ranges, unsafe links, duplicate IDs and oversized streams preserve last valid cache',async()=>{
 const good=notice({detailUrl:'https://github.com/minedalang/dsh-dafeiyu-life/blob/main/docs/release/2.8.5-user-upgrade-guide.md'})
 let reply=()=>json(doc(good)),t=now
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.7',now:()=>t,fetchImpl:()=>reply()})
 const first=await service.read();assert.equal(first.state,'fresh')
 const bad=[()=>{throw Error('offline')},()=>new Response('not found',{status:404}),()=>new Response('{oops'),()=>new Response(Uint8Array.from([255])),()=>json({schema:2,notices:[]}),()=>json(doc(notice({affectedVersions:{lt:'latest'}}))),()=>json(doc(notice({affectedVersions:{bad:'2.8.6'}}))),()=>json(doc(notice({detailUrl:'javascript:alert(1)'}))),()=>json(doc(notice({detailUrl:'https://github.com.evil.test/minedalang/dsh-dafeiyu-life/'}))),()=>json(doc(notice({detailUrl:'https://github.com/minedalang/dsh-dafeiyu-life/../../other/repo'}))),()=>json(doc(notice(),notice())),()=>new Response('x',{headers:{'content-length':'65537'}}),()=>new Response('x'.repeat(65537))]
 for(const make of bad){reply=make;t+=1;const stale=await service.read({refresh:true});assert.equal(stale.state,'stale');assert.equal(stale.checkedAt,first.checkedAt);assert.deepEqual(stale.notices,first.notices)}
 reply=()=>json(doc(notice({title:'恢复'})));assert.equal((await service.read({refresh:true})).notices[0].title,'恢复')
 const cold=createEmergencyAnnouncements({version:'2.8.6',fetchImpl:async()=>{throw Error('offline')}});const unknown=await cold.read();assert.equal(unknown.state,'unknown');assert.equal(unknown.checkedAt,null);assert.deepEqual(unknown.notices,[]);assert.deepEqual(unknown.diagnostics.failure,{kind:'network'});assert.equal(unknown.diagnostics.total,null)
})

test('shutdown aborts the real request signal and settles; later reads never restart the network',async()=>{
 let signal,calls=0
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.7',fetchImpl:(_url,opts)=>{calls++;signal=opts.signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))}})
 const pending=service.read();await nextTick();assert.equal(signal.aborted,false);assert.equal(await service.stop(),true);assert.equal(signal.aborted,true);assert.equal((await pending).state,'unknown');await service.read({refresh:true});assert.equal(calls,1)
})

test('read-only projection responds only to exact GET path; cache is never stored by browser',async()=>{
 let calls=0;const service={read:async opts=>{calls++;assert.equal(opts.refresh,true);return {ok:true,state:'fresh',notices:[]}}}
 const response={writeHead(code,headers){this.code=code;this.headers=headers},end(body){this.body=JSON.parse(body)}}
 const url=new URL('http://localhost'+ANNOUNCEMENT_PATH+'?refresh=1')
 assert.equal(serveEmergencyAnnouncements({method:'POST'},response,url,service),false)
 assert.equal(serveEmergencyAnnouncements({method:'GET'},response,new URL('http://localhost'+ANNOUNCEMENT_PATH+'/anything'),service),false)
 await serveEmergencyAnnouncements({method:'GET'},response,url,service);assert.equal(calls,1);assert.equal(response.code,200);assert.equal(response.headers['cache-control'],'no-store')
})

test('occupied instance only grants owner/local announcement access, all mutation and business routes remain blocked',async()=>{
 let route,calls=0
 const ctx={logger:{warn(){}},effect:f=>f(),webServer:{register(spec){route=spec;return ()=>{}}}}
 registerSharedInstanceBlocked(ctx,{error:'occupied'},{read:async()=>{calls++;return {ok:true,state:'fresh',notices:[]}}})
 const request=async(method,path,kind='owner',origin='http://127.0.0.1:5429')=>{
  const response={writeHead(code){this.code=code},end(body){this.body=JSON.parse(body)}}
  await route.handler({method,url:path,headers:{host:'127.0.0.1:5429',origin},socket:{remoteAddress:'127.0.0.1'}},response,{principal:{kind}});return response
 }
 assert.equal(route.auth,'required');assert.equal((await request('GET',ANNOUNCEMENT_PATH,'guest')).code,403);assert.equal((await request('GET',ANNOUNCEMENT_PATH,'owner','https://evil.test')).code,403);assert.equal((await request('POST',ANNOUNCEMENT_PATH)).code,423);assert.equal((await request('GET','/api/bili-duty/life-memory/status')).code,423);assert.equal(calls,0)
 assert.equal((await request('GET',ANNOUNCEMENT_PATH)).code,200);assert.equal(calls,1)
})

test('native settings announcement refresh is scoped to component lifetime and visible document; no stale setState after unmount',async()=>{
 const source=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const segment=source.slice(source.indexOf('    function DeveloperAnnouncements('),source.indexOf('    /* ────────────── 设置页正文'))
 const requests=[],updates=[];let cleanup,timer=null,listener=null
 const document={hidden:false,addEventListener(name,fn){assert.equal(name,'visibilitychange');listener=fn},removeEventListener(name,fn){assert.equal(listener,fn);listener=null}}
 const React={useState:init=>[init,v=>updates.push(v)],useRef:()=>({current:null}),useEffect:fn=>{cleanup=fn()}}
 const component=runInNewContext(segment+'\nDeveloperAnnouncements',{React,document,AbortController,h:(tag,props,...children)=>({tag,props,children}),setTimeout(fn,ms){assert.equal(ms,600000);timer=fn;return 1},clearTimeout(){timer=null},jget:(path,signal)=>new Promise(resolve=>requests.push({path,signal,resolve}))})
 assert.equal(component().props['data-bd-announcement-check'],'');assert.equal(requests.length,1);assert.equal(requests[0].path,'/announcements')
 requests[0].resolve({ok:true,state:'fresh',notices:[]});await nextTick();assert.equal(typeof timer,'function')
 document.hidden=true;listener();assert.equal(timer,null);document.hidden=false;listener();assert.equal(requests.length,2)
 document.hidden=true;listener();assert.equal(requests[1].signal.aborted,true);document.hidden=false;listener();assert.equal(requests.length,3)
 cleanup();assert.equal(requests[2].signal.aborted,true);assert.equal(listener,null);const count=updates.length;requests[1].resolve({ok:true,state:'fresh',notices:[]});requests[2].resolve({ok:true,state:'fresh',notices:[]});await nextTick();assert.equal(updates.length,count);assert.equal(timer,null)
 for(const file of ['../lib/management-console.js','../lib/management-console.html','../lib/migration-wait.js','../lib/migration-wait.html'])assert.doesNotMatch(readFileSync(new URL(file,import.meta.url),'utf8'),/DeveloperAnnouncements|data-bd-developer-announcements|\/api\/bili-duty\/announcements|开发者公告/)
})

test('six-second timeout aborts a stalled request and permits a later refresh',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let signal,reply=false
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.7',fetchImpl:(_url,opts)=>{
  signal=opts.signal
  if(reply)return Promise.resolve(json(doc(notice())))
  return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
 }})
 const waiting=service.read();await nextTick();t.mock.timers.tick(5999);assert.equal(signal.aborted,false);t.mock.timers.tick(1);assert.equal(signal.aborted,true);await nextTick();assert.equal(signal.aborted,false);t.mock.timers.tick(6000);await nextTick();assert.equal(signal.aborted,false);t.mock.timers.tick(6000);await nextTick();assert.equal(signal.aborted,false);t.mock.timers.tick(6000);assert.equal((await waiting).state,'unknown')
 reply=true;assert.equal((await service.read({refresh:true})).state,'fresh')
})

test('retained but hidden settings DOM cancels polling, reopening resumes without background scheduler',async()=>{
 const source=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const segment=source.slice(source.indexOf('    function DeveloperAnnouncements('),source.indexOf('    /* ────────────── 设置页正文'))
 const requests=[];let cleanup,callback,timer,shown=false,disconnected=false
 const root={getClientRects:()=>shown?[{}]:[],checkVisibility:()=>shown}
 const document={hidden:false,addEventListener(){},removeEventListener(){}}
 const React={useState:init=>[init,()=>{}],useRef:()=>({current:null}),useEffect:fn=>{cleanup=fn()}}
 const component=runInNewContext(segment+'\nDeveloperAnnouncements',{React,document,AbortController,h:(tag,props,...children)=>({tag,props,children}),IntersectionObserver:class{constructor(fn){callback=fn}observe(target){assert.equal(target,root)}disconnect(){disconnected=true}},setTimeout(fn){timer=fn;return 1},clearTimeout(){timer=null},jget:(path,signal)=>new Promise(resolve=>requests.push({path,signal,resolve}))})
 assert.equal(component({pageRef:{current:root}}).props['data-bd-announcement-check'],'');assert.equal(requests.length,0)
 shown=true;callback();assert.equal(requests.length,1);shown=false;callback();assert.equal(requests[0].signal.aborted,true);assert.equal(timer,null)
 shown=true;callback();assert.equal(requests.length,2);requests[1].resolve({ok:true,state:'fresh',notices:[]});await nextTick();assert.equal(typeof timer,'function');cleanup();assert.equal(disconnected,true);assert.equal(timer,null)
})

test('permanent and temporary records coexist with independent version ranges; offline cache expires at the absolute deadline',async()=>{
 let t=now,offline=false,calls=0
 const rows=[notice({id:'permanent',affectedVersions:{gte:'2.8.6-dev.7'}}),notice({id:'temporary',publishedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+1000).toISOString(),affectedVersions:{eq:'2.8.6-dev.7'}}),notice({id:'stable-only',affectedVersions:{eq:'2.8.6'}})]
 const fetchImpl=async()=>{calls++;if(offline)throw Error('offline');return json(doc(...rows))}
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.7',now:()=>t,fetchImpl})
 const stable=createEmergencyAnnouncements({version:'2.8.6',now:()=>t,fetchImpl})
 assert.deepEqual((await service.read()).notices.map(x=>x.id),['permanent','temporary'])
 assert.deepEqual((await stable.read()).notices.map(x=>x.id),['permanent','stable-only'])
 offline=true;t+=999;assert.equal((await service.read({refresh:true})).state,'stale')
 assert.deepEqual((await service.read()).notices.map(x=>x.id),['permanent','temporary'])
 t++;assert.deepEqual((await service.read()).notices.map(x=>x.id),['permanent']);assert.equal(calls,4)
 assert.equal((await service.read({refresh:true})).state,'stale');assert.deepEqual((await service.read()).notices.map(x=>x.id),['permanent'])
})

test('settings local expiry timer reprojects cached notices without requests, stops when hidden, resumes and handles long deadlines',async()=>{
 const source=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const segment=source.slice(source.indexOf('    function DeveloperAnnouncements('),source.indexOf('    /* ────────────── 设置页正文'))
 const requests=[],timers=new Map();let cleanup,listener,latest,t=now,seq=0
 const document={hidden:false,addEventListener(_name,fn){listener=fn},removeEventListener(){listener=null}}
 const React={useState:init=>[init,v=>{if(v&&Array.isArray(v.notices))latest=v}],useRef:()=>({current:null}),useEffect:fn=>{cleanup=fn()}}
 const component=runInNewContext(segment+'\nDeveloperAnnouncements',{React,document,AbortController,h:(tag,props,...children)=>({tag,props,children}),Date:class extends Date{static now(){return t}},setTimeout(fn,ms){timers.set(++seq,{fn,ms});return seq},clearTimeout(id){timers.delete(id)},jget:(path,signal)=>new Promise((resolve,reject)=>requests.push({path,signal,resolve,reject}))})
 const delays=()=>[...timers.values()].map(x=>x.ms).sort((a,b)=>a-b)
 const fire=ms=>{const found=[...timers].find(([,x])=>x.ms===ms);assert.ok(found,`timer ${ms} missing`);timers.delete(found[0]);found[1].fn()}
 const result=(...notices)=>({ok:true,state:'fresh',notices})
 const ids=()=>Array.from(latest.notices,x=>x.id)
 const temp=(id,expires)=>notice({id,expiresAt:new Date(expires).toISOString()})
 const permanent=notice({id:'permanent'})
 component();requests[0].resolve(result(permanent,temp('short',t+1000),temp('long',t+2147483647+10000)));await nextTick()
 assert.deepEqual(ids(),['permanent','short','long']);assert.deepEqual(delays(),[1000,600000])
 t+=1000;fire(1000);assert.deepEqual(ids(),['permanent','long']);assert.deepEqual(delays(),[600000,2147483647]);assert.equal(requests.length,1)
 // A failed refresh retains the valid snapshot but does not extend expiry.
 fire(600000);requests[1].reject(Error('offline'));await nextTick();assert.equal(latest.state,'stale')
 document.hidden=true;listener();assert.deepEqual(delays(),[])
 t=now+2147483647+10000;document.hidden=false;listener();assert.deepEqual(ids(),['permanent']);assert.equal(requests.length,3);assert.deepEqual(delays(),[])
 requests[2].resolve(result(permanent));await nextTick();assert.deepEqual(delays(),[600000],'no expiry timer for permanent notices')
 cleanup();assert.deepEqual(delays(),[]);assert.equal(listener,null)
})

test('offline maintainer validator accepts shipped seed and examples, rejects malformed document with nonzero exit',()=>{
 const script=fileURLToPath(new URL('../scripts/validate-announcements.mjs',import.meta.url))
 const validate=path=>spawnSync(process.execPath,[script,path],{encoding:'utf8'})
 for(const file of ['../docs/announcements/emergency.json','../docs/announcements/examples/lifecycle.json']){
  const result=validate(fileURLToPath(new URL(file,import.meta.url)));assert.equal(result.status,0,result.stderr)
 }
 const dir=mkdtempSync(join(tmpdir(),'dsh-announcement-validator-'))
 try{
  const path=join(dir,'emergency.json');writeFileSync(path,JSON.stringify(doc(notice({expiresAt:'not-a-date'}))))
  const result=validate(path);assert.equal(result.status,1);assert.match(result.stderr,/invalid announcement date/)
  writeFileSync(path,Buffer.alloc(65537,32));assert.equal(validate(path).status,1)
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('reported announcement matches dev.7; a cached empty response can be refreshed, diagnostics distinguish expiry and version',async()=>{
 const reported={id:'notice-20261203092111271-yqpln',title:'测试1',body:'测试2',severity:'urgent',affectedVersions:{gte:'2.8.6-dev.1',lt:'2.8.6-dev.20'},publishedAt:'2026-12-03T17:22:18.161+08:00',expiresAt:'2026-12-04T17:22:18.161+08:00'}
 let t=Date.parse(reported.publishedAt),reply=()=>json(doc()),calls=0
 const fetchImpl=async()=>{calls++;return reply()}
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.7',now:()=>t,fetchImpl})
 assert.equal((await service.read()).diagnostics.total,0)
 reply=()=>json(doc(reported));assert.deepEqual((await service.read()).notices,[]);assert.equal(calls,1)
 const found=await service.read({refresh:true});assert.equal(calls,2);assert.equal(found.notices[0].title,'测试1');assert.equal(found.diagnostics.version,'2.8.6-dev.7');assert.equal(found.diagnostics.versionMatched,1);assert.equal(found.diagnostics.expired,0)
 const stable=createEmergencyAnnouncements({version:'2.8.6',now:()=>t,fetchImpl});const unmatched=await stable.read();assert.deepEqual(unmatched.notices,[]);assert.equal(unmatched.diagnostics.total,1);assert.equal(unmatched.diagnostics.versionMatched,0)
 t=Date.parse(reported.expiresAt);const expired=await service.read();assert.deepEqual(expired.notices,[]);assert.equal(expired.diagnostics.expired,1)
})

test('local diagnostics distinguish HTTP, document, network and invalid version without leaking raw exceptions or remote contents',async()=>{
 let reply=()=>new Response('private remote body',{status:404})
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.7',fetchImpl:async()=>reply()})
 assert.deepEqual((await service.read()).diagnostics.failure,{kind:'http',status:404})
 reply=()=>new Response('{invalid private body');const bad=await service.read({refresh:true});assert.deepEqual(bad.diagnostics.failure,{kind:'document'});assert.doesNotMatch(JSON.stringify(bad),/private/)
 reply=()=>{throw Error('private exception')};const offline=await service.read({refresh:true});assert.deepEqual(offline.diagnostics.failure,{kind:'network'});assert.doesNotMatch(JSON.stringify(offline),/private/)
 const invalid=createEmergencyAnnouncements({version:'',fetchImpl:()=>{assert.fail('invalid loaded version must not fetch')}});assert.deepEqual((await invalid.read()).diagnostics.failure,{kind:'invalid-version'})
})


test('no notice card still offers manual check after an empty response and invokes the existing force-refresh route',async()=>{
 const source=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const segment=source.slice(source.indexOf('    function DeveloperAnnouncements('),source.indexOf('    /* ────────────── 设置页正文'))
 const requests=[];let cleanup,timer=null
 const document={hidden:false,addEventListener(){},removeEventListener(){}}
 const React={useState:init=>[init,()=>{}],useRef:()=>({current:null}),useEffect:fn=>{cleanup=fn()}}
 const component=runInNewContext(segment+'\nDeveloperAnnouncements',{React,document,AbortController,h:(tag,props,...children)=>({tag,props,children}),setTimeout(fn){timer=fn;return 1},clearTimeout(){timer=null},jget:(path,signal)=>new Promise(resolve=>requests.push({path,signal,resolve}))})
 const view=component();assert.equal(view.props['data-bd-announcement-check'],'');assert.equal(view.children[0].tag,'button')
 requests[0].resolve({ok:true,state:'fresh',notices:[]});await nextTick();assert.equal(typeof timer,'function')
 view.children[0].props.onClick();assert.equal(requests.length,2);assert.equal(requests[1].path,'/announcements?refresh=1');cleanup();assert.equal(requests[1].signal.aborted,true)
})


test('expired Raw deadline is checked against official API, manual refresh bypasses URL cache, and corrected deadline survives ordinary refresh',async()=>{
 let t=Date.parse('2026-12-07T12:00:00+08:00'),apiOnline=false;const calls=[]
 const old=notice({affectedVersions:{gte:'2.8.6-dev.1',lt:'2.8.6-dev.20'},publishedAt:'2026-12-03T17:22:18.161+08:00',expiresAt:'2026-12-04T17:22:18.161+08:00'})
 const updated={...old,expiresAt:'2026-12-10T17:22:18.161+08:00'}
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.13',now:()=>t,fetchImpl:async(url,opts)=>{calls.push(url);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');if(url===ANNOUNCEMENT_API){assert.equal(opts.headers.Accept,'application/vnd.github.raw+json');if(!apiOnline)throw Error('offline');return json(doc(updated))}return json(doc(old))}})
 const initial=await service.read();assert.equal(initial.state,'stale');assert.equal(initial.diagnostics.expired,1);assert.equal(initial.diagnostics.revalidationFailed,true)
 apiOnline=true;const result=await service.read({refresh:true});assert.deepEqual(calls,[ANNOUNCEMENT_SOURCE,ANNOUNCEMENT_API,ANNOUNCEMENT_SOURCE+'?refresh='+t,ANNOUNCEMENT_API]);assert.equal(result.notices[0].expiresAt,updated.expiresAt);assert.equal(result.diagnostics.expired,0);assert.equal(result.diagnostics.source,'github-api');assert.equal(result.diagnostics.latestExpiry,Date.parse(updated.expiresAt))
 t+=600000;apiOnline=false;const stale=await service.read();assert.equal(stale.state,'stale');assert.equal(stale.notices[0].expiresAt,updated.expiresAt);assert.equal(calls.at(-1),ANNOUNCEMENT_API);assert.equal(calls.length,5)
 apiOnline=true;t+=600000;assert.equal((await service.read()).state,'fresh');assert.equal(calls.at(-1),ANNOUNCEMENT_API)
})

test('official alternate empty document withdraws; CDN is a labeled temporary-only fallback and cannot resurrect after authoritative read',async()=>{
 const calls=[];let online=false,withdraw=false
 const future=notice({id:'future',expiresAt:new Date(now+1000).toISOString()})
 const old=notice({id:'past',expiresAt:new Date(now-1).toISOString()})
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.13',now:()=>now,fetchImpl:async(url,options)=>{calls.push(url);assert.equal(options.credentials,'omit');if(url===ANNOUNCEMENT_MIRROR)return json(doc(future,old,notice({id:'permanent'})));if(online){if(url===ANNOUNCEMENT_API)return json(withdraw?doc():doc(future));return new Response('unavailable',{status:503})}throw Error('offline')}})
 const fallback=await service.read();assert.equal(fallback.state,'stale');assert.equal(fallback.diagnostics.source,'cdn');assert.deepEqual(fallback.notices.map(x=>x.id),['future']);assert.deepEqual(calls,[ANNOUNCEMENT_SOURCE,ANNOUNCEMENT_API,ANNOUNCEMENT_ATOMGIT,ANNOUNCEMENT_MIRROR]);online=true;withdraw=true
 const authoritative=await service.read({refresh:true});assert.equal(authoritative.state,'fresh');assert.equal(authoritative.diagnostics.source,'github-api');assert.deepEqual(authoritative.notices,[])
 online=false;calls.length=0;const stale=await service.read({refresh:true});assert.equal(stale.state,'stale');assert.deepEqual(stale.notices,[]);assert.equal(calls.includes(ANNOUNCEMENT_MIRROR),false)
})

test('failed expiry revalidation reports received deadline rather than extending it',async()=>{
 const expired=notice({expiresAt:new Date(now-1).toISOString()})
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.13',now:()=>now,fetchImpl:async url=>{if(url===ANNOUNCEMENT_API)throw Error('offline');return json(doc(expired))}})
 const result=await service.read({refresh:true});assert.equal(result.state,'stale');assert.equal(result.diagnostics.revalidationFailed,true);assert.equal(result.diagnostics.latestExpiry,now-1);assert.equal(result.diagnostics.evaluatedAt,now);assert.deepEqual(result.notices,[])
})


test('native notices use severity cards and plain selectable text without clipboard controls',()=>{
 const source=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const segment=source.slice(source.indexOf('    function DeveloperAnnouncements('),source.indexOf('    /* ────────────── 设置页正文'))
 const notices=[notice({id:'urgent',expiresAt:new Date(now+1000).toISOString()}),notice({id:'warning',severity:'warning'}),notice({id:'info',severity:'info',detailUrl:'https://github.com/minedalang/dsh-dafeiyu-life/'})]
 const React={useState:init=>[init===null?{notices,state:'fresh'}:init,()=>{}],useRef:()=>({current:null}),useEffect:()=>{}}
 const component=runInNewContext(segment+'\nDeveloperAnnouncements',{React,Date:class extends Date{static now(){return now}},h:(tag,props,...children)=>({tag,props,children})})
 const tree=component(),nodes=[];const walk=node=>{if(node&&typeof node==='object'){nodes.push(node);for(const child of node.children||[])walk(child)}};walk(tree)
 const cards=nodes.filter(n=>n.tag==='details');assert.deepEqual(cards.map(n=>n.props['data-bd-announcement-card']),['urgent','warning','info']);assert.equal(cards[0].props.open,true);assert.equal(cards[1].props.open,undefined)
 assert.equal(nodes.filter(n=>n.tag==='button').length,1);assert.doesNotMatch(segment,/navigator\.clipboard|复制正文/)
 const bodies=nodes.filter(n=>n.props?.['data-bd-announcement-body']!==undefined);assert.equal(bodies[0].children[0],notices[0].body);assert.equal(nodes.some(n=>n.tag==='img'),false)
 const link=nodes.find(n=>n.tag==='a');assert.equal(link.props.rel,'noopener noreferrer');assert.equal(link.props.href,notices[2].detailUrl)
})


test('AtomGit is reached after official failures and cannot override official withdrawal',async()=>{
 const calls=[];let mode='mirror'
 const temp=notice({expiresAt:new Date(now+60000).toISOString()})
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.14',now:()=>now,fetchImpl:async(url,opts)=>{
  calls.push(url);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error')
  if(mode==='official'&&url.startsWith(ANNOUNCEMENT_SOURCE))return json(doc())
  if(mode==='mirror'&&url.startsWith(ANNOUNCEMENT_ATOMGIT))return json(doc(temp,notice({id:'permanent'})))
  throw Error('offline')
 }})
 const first=await service.read();assert.equal(first.state,'stale');assert.equal(first.diagnostics.source,'atomgit');assert.equal(first.diagnostics.failure,null);assert.deepEqual(first.notices.map(x=>x.id),['one']);assert.deepEqual(calls,[ANNOUNCEMENT_SOURCE,ANNOUNCEMENT_API,ANNOUNCEMENT_ATOMGIT]);assert.deepEqual(first.diagnostics.attempts.map(a=>[a.source,a.state]),[['github-raw','failed'],['github-api','failed'],['atomgit','ok']])
 mode='official';assert.deepEqual((await service.read({refresh:true})).notices,[])
 mode='mirror';calls.length=0;const later=await service.read({refresh:true});assert.deepEqual(later.notices,[]);assert.equal(calls.some(url=>url.startsWith(ANNOUNCEMENT_ATOMGIT)),false)
})

test('AtomGit withdrawal is not overwritten by CDN on a subsequent domestic outage',async()=>{
 let mode='domestic';const calls=[]
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.14',now:()=>now,fetchImpl:async(url)=>{calls.push(url);if(url.startsWith(ANNOUNCEMENT_ATOMGIT)&&mode==='domestic')return json(doc());if(url===ANNOUNCEMENT_MIRROR)return json(doc(notice({expiresAt:new Date(now+60000).toISOString()})));throw Error('offline')}})
 assert.equal((await service.read()).diagnostics.source,'atomgit');mode='offline';calls.length=0;const next=await service.read({refresh:true});assert.deepEqual(next.notices,[]);assert.equal(calls.includes(ANNOUNCEMENT_MIRROR),false)
})


test('healthy GitHub withdrawal never contacts AtomGit or API',async()=>{
 const requests=[]
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.14',now:()=>now,fetchImpl:async url=>{requests.push(url);if(url===ANNOUNCEMENT_SOURCE)return json(doc());assert.fail('unexpected request')}})
 const result=await service.read();assert.deepEqual(requests,[ANNOUNCEMENT_SOURCE]);assert.equal(result.state,'fresh');assert.deepEqual(result.notices,[]);assert.equal(result.diagnostics.source,'github-raw');assert.deepEqual(result.diagnostics.attempts,[{source:'github-raw',state:'ok'}])
})

test('GitHub 429 prioritizes AtomGit and honors Retry-After even for manual refresh; both cooldowns skip requests',async()=>{
 let t=now;const calls=[];let atomLimited=false
 const temp=notice({expiresAt:new Date(now+7200000).toISOString()})
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.14',now:()=>t,random:()=>0.8,fetchImpl:async url=>{calls.push(url);if(url.startsWith(ANNOUNCEMENT_SOURCE))return new Response('',{status:429,headers:{'retry-after':'1800'}});if(url.startsWith(ANNOUNCEMENT_ATOMGIT))return atomLimited?new Response('',{status:429,headers:{'retry-after':'3600'}}):json(doc(temp));if(url===ANNOUNCEMENT_API)return new Response('',{status:403,headers:{'x-ratelimit-remaining':'0','x-ratelimit-reset':String((now+7200000)/1000)}});assert.fail('CDN cannot replace AtomGit')}})
 const result=await service.read();assert.deepEqual(calls,[ANNOUNCEMENT_SOURCE,ANNOUNCEMENT_ATOMGIT]);assert.equal(result.state,'stale');assert.equal(result.diagnostics.cooldowns['github-raw'],now+1800000);assert.equal(result.diagnostics.githubPressure,true)
 atomLimited=true;t+=1000;calls.length=0;const next=await service.read({refresh:true});assert.deepEqual(calls,[ANNOUNCEMENT_ATOMGIT+'&refresh='+t,ANNOUNCEMENT_API]);assert.equal(next.diagnostics.cooldowns.atomgit,t+3600000);assert.equal(next.diagnostics.cooldowns['github-api'],now+7200000);assert.deepEqual(next.notices,result.notices)
 calls.length=0;const skipped=await service.read({refresh:true});assert.deepEqual(calls,[]);assert.equal(skipped.state,'stale');assert.ok(skipped.diagnostics.attempts.every(a=>a.state==='skipped'&&a.kind==='rate-limited'))
})

test('recent GitHub pressure randomizes eligible first channel; an official withdrawal cannot be resurrected and official recheck is not starved',async()=>{
 let t=now,roll=0.1,mode='low',calls=[]
 const temp=notice({expiresAt:new Date(now+7200000).toISOString()})
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.14',now:()=>t,random:()=>roll,fetchImpl:async url=>{
  calls.push(url)
  if(url.startsWith(ANNOUNCEMENT_ATOMGIT))return json(mode==='old'?doc(temp):doc())
  if(url.startsWith(ANNOUNCEMENT_SOURCE))return mode==='offline'?new Response('',{status:503}):new Response(JSON.stringify(doc()),{headers:mode==='low'?{'x-ratelimit-remaining':'2','x-ratelimit-limit':'60'}:{}})
  if(url===ANNOUNCEMENT_API)return new Response('',{status:503})
  assert.fail('unexpected channel')
 }})
 const first=await service.read();assert.equal(first.state,'fresh');assert.deepEqual(calls,[ANNOUNCEMENT_SOURCE]);assert.equal(first.diagnostics.githubPressure,true)
 t+=600000;calls=[];mode='same';const deferred=await service.read();assert.deepEqual(calls,[ANNOUNCEMENT_ATOMGIT]);assert.equal(deferred.state,'stale');assert.equal(deferred.checkedAt,first.checkedAt);assert.equal(deferred.diagnostics.failure.kind,'official-revalidation-deferred')
 t+=600000;calls=[];assert.equal((await service.read()).state,'fresh');assert.deepEqual(calls,[ANNOUNCEMENT_SOURCE],'matching mirror cannot indefinitely defer official checking')
 t+=600000;calls=[];mode='old';const old=await service.read();assert.deepEqual(calls,[ANNOUNCEMENT_ATOMGIT,ANNOUNCEMENT_SOURCE]);assert.deepEqual(old.notices,[]);assert.equal(old.state,'fresh')
 t+=600000;calls=[];roll=0.9;assert.equal((await service.read()).state,'fresh');assert.deepEqual(calls,[ANNOUNCEMENT_SOURCE])
 t=now+7200000;calls=[];roll=0.1;assert.equal((await service.read()).diagnostics.githubPressure,false);assert.deepEqual(calls,[ANNOUNCEMENT_SOURCE])
})

test('shutdown cancels the one in-flight source and never starts a fallback',async()=>{
 const signals=[];const service=createEmergencyAnnouncements({version:'2.8.6-dev.14',now:()=>now,fetchImpl:(_url,opts)=>{signals.push(opts.signal);return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}))}})
 const result=service.read();await nextTick();assert.equal(signals.length,1);assert.ok(signals.every(s=>!s.aborted));await service.stop();assert.ok(signals.every(s=>s.aborted));assert.equal((await result).state,'unknown');await service.read({refresh:true});assert.equal(signals.length,1)
})

test('invalid or missing AtomGit document does not block the official source or expose its body',async()=>{
 for(const response of [()=>new Response('not deployed',{status:404}),()=>new Response('private malformed mirror')]){
  const service=createEmergencyAnnouncements({version:'2.8.6-dev.14',now:()=>now,fetchImpl:async url=>url===ANNOUNCEMENT_ATOMGIT?response():url===ANNOUNCEMENT_SOURCE?new Response('',{status:429}):json(doc(notice()))})
  const result=await service.read();assert.equal(result.state,'fresh');assert.equal(result.notices.length,1);assert.equal(result.diagnostics.source,'github-api');assert.doesNotMatch(JSON.stringify(result),/private malformed mirror/)
 }
})


test('AtomGit independent limit does not randomize healthy GitHub, honors date and increases backoff on repeated 429',async()=>{
 let t=now,calls=[],healthy=false,atomCount=0
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.14',now:()=>t,random:()=>0,fetchImpl:async url=>{
  calls.push(url)
  if(url.startsWith(ANNOUNCEMENT_SOURCE))return healthy?json(doc()):new Response('',{status:503})
  if(url===ANNOUNCEMENT_API)return new Response('',{status:503})
  if(url.startsWith(ANNOUNCEMENT_ATOMGIT)){atomCount++;return new Response('',{status:429,headers:atomCount===1?{'retry-after':new Date(now+900000).toUTCString()}:{}})}
  return new Response('',{status:503})
 }})
 let result=await service.read();assert.equal(result.diagnostics.githubPressure,false);assert.equal(result.diagnostics.cooldowns.atomgit,now+900000)
 t+=600000;calls=[];result=await service.read();assert.equal(calls.some(url=>url.startsWith(ANNOUNCEMENT_ATOMGIT)),false);assert.equal(result.diagnostics.attempts.find(a=>a.source==='atomgit').state,'skipped')
 t=now+900000;result=await service.read({refresh:true});assert.equal(result.diagnostics.cooldowns.atomgit,t+1200000);assert.equal(atomCount,2)
 healthy=true;calls=[];result=await service.read({refresh:true});assert.equal(result.state,'fresh');assert.equal(calls.length,1);assert.ok(calls[0].startsWith(ANNOUNCEMENT_SOURCE));assert.equal(result.diagnostics.githubPressure,false)
})

test('GitHub rate-limited official snapshot stays authoritative even when an older mirror is available',async()=>{
 let t=now,mode='withdrawn',calls=[]
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.14',now:()=>t,random:()=>0,fetchImpl:async url=>{
  calls.push(url);if(url.startsWith(ANNOUNCEMENT_SOURCE))return mode==='withdrawn'?json(doc()):new Response('',{status:429});if(url===ANNOUNCEMENT_API)return new Response('',{status:429});return json(doc(notice({expiresAt:new Date(now+7200000).toISOString()})))
 }})
 const first=await service.read();mode='limited';t+=600000;calls=[];const stale=await service.read();assert.deepEqual(calls,[ANNOUNCEMENT_SOURCE,ANNOUNCEMENT_API]);assert.equal(stale.state,'stale');assert.deepEqual(stale.notices,[]);assert.equal(stale.checkedAt,first.checkedAt)
 calls=[];await service.read({refresh:true});assert.deepEqual(calls,[],'when the authoritative routes cool, do not spend traffic on a mirror that cannot replace the official record')
 t+=600000;calls=[];const retry=await service.read();assert.deepEqual(calls,[ANNOUNCEMENT_ATOMGIT,ANNOUNCEMENT_SOURCE,ANNOUNCEMENT_API]);assert.deepEqual(retry.notices,[]);assert.equal(retry.checkedAt,first.checkedAt)
})


test('native announcement diagnostic distinguishes successful AtomGit comparison from unreachable sources',()=>{
 const src=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const segment=src.slice(src.indexOf('    function DeveloperAnnouncements('),src.indexOf('    /* ────────────── 设置页正文'))
 let n=0;const state=[{state:'stale',notices:[],diagnostics:{source:'github-api',version:'2.8.6-dev.17',failure:{kind:'official-revalidation-deferred'},attempts:[{source:'atomgit',state:'ok'}]}},false,true]
 const React={useState:init=>[state[n++]??init,()=>{}],useRef:()=>({current:null}),useEffect:()=>{}}
 const component=runInNewContext(segment+'\nDeveloperAnnouncements',{React,h:(tag,props,...children)=>({tag,props,children}),Date})
 const text=JSON.stringify(component());assert.match(text,/AtomGit 国内镜像读取成功/);assert.match(text,/GitHub 尚未重新核验/);assert.doesNotMatch(text,/公告源暂不可达/)
})

test('备份热修两阶段公告只匹配 2.8.6 正式包，不覆盖开发版和已修复用户',async()=>{
 for(const stage of ['warning','update']){
  const raw=readFileSync(new URL('../docs/announcements/examples/backup-286-'+stage+'.json',import.meta.url),'utf8')
  for(const version of ['2.8.5','2.8.6-rc.1','2.8.6','2.8.7-dev.35','2.8.7']){
   const service=createEmergencyAnnouncements({version,fetchImpl:async()=>json(JSON.parse(raw))})
   try{
    const result=await service.read()
    assert.deepEqual(result.notices.map(n=>n.id),version==='2.8.6'?['backup-main-session-286']:[])
   }finally{await service.stop()}
  }
 }
})
