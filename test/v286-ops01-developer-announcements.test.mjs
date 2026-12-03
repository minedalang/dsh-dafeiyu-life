import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {createEmergencyAnnouncements,ANNOUNCEMENT_SOURCE,serveEmergencyAnnouncements,ANNOUNCEMENT_PATH} from '../lib/emergency-announcements.mjs'
import {registerSharedInstanceBlocked} from '../lib/shared-instance.mjs'
const now=Date.parse('2026-12-03T08:00:00Z')
const notice=(overrides={})=>({id:'one',severity:'urgent',title:'升级说明',body:'请完全退出 DSH\n<img onerror=alert(1)>',...overrides})
const doc=(...notices)=>({schema:1,notices})
const json=(x)=>new Response(JSON.stringify(x),{headers:{'content-type':'application/json'}})
const nextTick=()=>new Promise(resolve=>setImmediate(resolve))

test('fixed public source, no personal request data, shared in-flight/cache and manual refresh; empty document retracts',async()=>{
 let calls=0,release,t=now
 const service=createEmergencyAnnouncements({version:'2.8.6-dev.7',now:()=>t,fetchImpl:(url,options)=>{
  assert.equal(url,ANNOUNCEMENT_SOURCE);assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');assert.equal(options.headers,undefined);assert.equal(options.body,undefined)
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
 const cold=createEmergencyAnnouncements({version:'2.8.6',fetchImpl:async()=>{throw Error('offline')}});assert.deepEqual(await cold.read(),{ok:true,state:'unknown',checkedAt:null,notices:[]})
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
 const component=runInNewContext(segment+'\nDeveloperAnnouncements',{React,document,AbortController,setTimeout(fn,ms){assert.equal(ms,600000);timer=fn;return 1},clearTimeout(){timer=null},jget:(path,signal)=>new Promise(resolve=>requests.push({path,signal,resolve}))})
 assert.equal(component(),null);assert.equal(requests.length,1);assert.equal(requests[0].path,'/announcements')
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
 const waiting=service.read();await nextTick();t.mock.timers.tick(5999);assert.equal(signal.aborted,false);t.mock.timers.tick(1);assert.equal(signal.aborted,true);assert.equal((await waiting).state,'unknown')
 reply=true;assert.equal((await service.read({refresh:true})).state,'fresh')
})

test('retained but hidden settings DOM cancels polling, reopening resumes without background scheduler',async()=>{
 const source=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const segment=source.slice(source.indexOf('    function DeveloperAnnouncements('),source.indexOf('    /* ────────────── 设置页正文'))
 const requests=[];let cleanup,callback,timer,shown=false,disconnected=false
 const root={getClientRects:()=>shown?[{}]:[],checkVisibility:()=>shown}
 const document={hidden:false,addEventListener(){},removeEventListener(){}}
 const React={useState:init=>[init,()=>{}],useRef:()=>({current:null}),useEffect:fn=>{cleanup=fn()}}
 const component=runInNewContext(segment+'\nDeveloperAnnouncements',{React,document,AbortController,IntersectionObserver:class{constructor(fn){callback=fn}observe(target){assert.equal(target,root)}disconnect(){disconnected=true}},setTimeout(fn){timer=fn;return 1},clearTimeout(){timer=null},jget:(path,signal)=>new Promise(resolve=>requests.push({path,signal,resolve}))})
 assert.equal(component({pageRef:{current:root}}),null);assert.equal(requests.length,0)
 shown=true;callback();assert.equal(requests.length,1);shown=false;callback();assert.equal(requests[0].signal.aborted,true);assert.equal(timer,null)
 shown=true;callback();assert.equal(requests.length,2);requests[1].resolve({ok:true,state:'fresh',notices:[]});await nextTick();assert.equal(typeof timer,'function');cleanup();assert.equal(disconnected,true);assert.equal(timer,null)
})
