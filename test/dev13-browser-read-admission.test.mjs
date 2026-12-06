import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'
import {browserReadKind,createBrowserReadAdmission} from '../lib/browser-read-admission.mjs'
import {createBrowserTrafficSummary,createManagedReceiver} from '../tools/dev13-managed-browser-receive.mjs'
import {createBrowserLoginManagement} from '../lib/browser-login-management.mjs'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'

const flush=()=>new Promise(resolve=>setImmediate(resolve))
const dm='https://api.vc.bilibili.com/session_svr/v1/session_svr/single_unread?fixture=private'
const social='https://api.vc.bilibili.com/x/im/web/msgfeed/unread'
const ack='https://api.vc.bilibili.com/web_im/v1/web_im/ack_sessions'
const paused=(id,url=dm,method='GET')=>({requestId:'fetch-'+id,networkId:id,request:{url,method},resourceType:'XHR'})
function fixture(t,{schedule,body={code:0}}={}){
 const dir=mkdtempSync(join(tmpdir(),'browser-read-admission-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let active=true;const calls=[],failures=[]
 const budget=createBiliReadBudget({dataDir:dir,now:()=>1800000000000,schedule,logger:{warn(){}}})
 const call=async(method,params)=>{calls.push([method,params]);if(method==='Network.getResponseBody')return {body:JSON.stringify(body)};return {}}
 const gate=createBrowserReadAdmission({readBudget:budget,isCurrent:()=>active,call,onFailure:reason=>failures.push(reason)})
 t.after(()=>gate.close());return {budget,gate,calls,failures,call,change:()=>{active=false}}
}
test('known read endpoints reuse the existing budget keys, no arbitrary URL or write matching',()=>{
 assert.equal(browserReadKind(dm),'dm-unread');assert.equal(browserReadKind(social),'social-unread');assert.equal(browserReadKind(ack),'browser-ack-sessions')
 assert.equal(browserReadKind('https://api.vc.bilibili.com/svr_sync/v1/svr_sync/fetch_session_msgs'),'dm-messages')
 for(const url of [dm.replace('https:','http:'),dm.replace('api.vc.bilibili.com','example.test'),dm.replace('single_unread','single_unread_extra'),dm.replace('api.vc.bilibili.com','api.vc.bilibili.com:9000'), 'https://api.vc.bilibili.com/web_im/v1/web_im/send_msg'])assert.equal(browserReadKind(url),null)
})
test('browser dispatch consumes the same durable dm-unread token as original HTTP; later duplicate is locally deferred',async t=>{
 const f=fixture(t);assert.equal(f.gate.handle(paused('first')),true);await flush();assert.equal(f.budget.status().minuteUsed,1);assert.equal(f.calls[0][0],'Fetch.continueRequest')
 f.gate.event('Network.responseReceived',{requestId:'first',response:{status:200}});f.gate.event('Network.loadingFinished',{requestId:'first'});await flush()
 assert.throws(()=>f.budget.acquire('dm-unread'),{name:'BiliReadDeferredError'})
 f.gate.handle(paused('second'));await flush();assert.equal(f.calls.at(-1)[0],'Fetch.failRequest');assert.equal(f.budget.status().minuteUsed,1);assert.equal(f.gate.status().deferred,1)
 assert.equal(f.gate.handle(paused('write',dm,'POST')),false);assert.deepEqual(f.failures,[])
})
test('budget deferral from existing HTTP blocks browser dispatch; cancelled account while queued consumes no token',async t=>{
 let proceed;const f=fixture(t,{schedule:(_kind,task)=>new Promise(resolve=>{proceed=()=>resolve(task())})})
 f.gate.handle(paused('queued'));await flush();f.change();proceed();await flush();assert.equal(f.budget.status().minuteUsed,0);assert.equal(f.calls[0][0],'Fetch.failRequest')
})
test('HTTP restriction and business -509 from a real observed response enter the original shared cooldown',async t=>{
 const f=fixture(t,{body:{code:-509,data:{private:'DO_NOT_LOG'}}});f.gate.handle(paused('social',social));await flush();f.gate.event('Network.responseReceived',{requestId:'social',response:{status:200}});f.gate.event('Network.loadingFinished',{requestId:'social'});await flush();assert.equal(f.budget.status().blocked,true);assert.equal(f.budget.status().lastRateLimitKind,'social-unread')
 assert.doesNotMatch(JSON.stringify(f.gate.status()),/DO_NOT_LOG/)
 const g=fixture(t);g.gate.handle(paused('ack',ack));await flush();g.gate.event('Network.responseReceived',{requestId:'ack',response:{status:429}});assert.equal(g.budget.status().blocked,true);g.gate.event('Network.loadingFailed',{requestId:'ack'});await flush();assert.equal(g.gate.status().inFlight,0)
})
test('the managed traffic layer installs a single merged Fetch controller and does not intercept WebSocket traffic',async t=>{
 const f=fixture(t);const traffic=createBrowserTrafficSummary({lightweight:true,call:f.call,readAdmission:f.gate});await traffic.enable();const patterns=f.calls[0][1].patterns;assert.ok(patterns.some(p=>p.urlPattern?.includes('single_unread')));assert.ok(patterns.some(p=>p.resourceType==='Image'));assert.ok(!patterns.some(p=>p.urlPattern?.includes('send_msg')||p.resourceType==='WebSocket'));traffic.event('Fetch.requestPaused',paused('dm'));await flush();assert.equal(f.calls.at(-1)[0],'Fetch.continueRequest');traffic.close();assert.equal(f.gate.status().inFlight,0)
})


test('receiver and budget share one CDP body read; real restriction is persisted before receiver stop',async t=>{
 const f=fixture(t,{body:{code:-509}});f.gate.handle(paused('dm'));await flush();f.gate.event('Network.responseReceived',{requestId:'dm',response:{status:200}});f.gate.event('Network.loadingFinished',{requestId:'dm'});const body=await f.gate.readBody('dm');assert.equal(JSON.parse(body.body).code,-509);assert.equal(f.calls.filter(([m])=>m==='Network.getResponseBody').length,1);assert.equal(f.budget.status().blocked,true);assert.deepEqual(f.failures,['platform-refused']);assert.equal(f.gate.status().inFlight,0)
})

test('normal resource queue deferral is not a platform refusal or a request attempt',async t=>{
 const f=fixture(t,{schedule:async()=>{throw Object.assign(Error('life-resource-wait-timeout'),{name:'LifeResourceAdmissionError',workNotStarted:true})}});f.gate.handle(paused('dm'));await flush();assert.equal(f.calls[0][0],'Fetch.failRequest');assert.equal(f.budget.status().minuteUsed,0);assert.equal(f.gate.status().deferred,1);assert.deepEqual(f.failures,[])
})


test('admitted browser responses and original HTTP scheduler share the real budget and retain lane-specific discovery',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'browser-shared-scheduler-')),scope={tag:'0123456789abcdef',generation:1}
 let clock=1800000000000;const now=()=>clock,minute=60000,bodies=new Map(),calls=[],failures=[],original={dm:0,social:0},details=[]
 const budget=createBiliReadBudget({dataDir:dir,now,logger:{warn(){}}})
 const call=async(method,params)=>{calls.push([method,params.requestId]);if(method==='Network.getResponseBody')return {body:JSON.stringify(bodies.get(params.requestId))};return {}}
 // Only the browser process/CDP transport is simulated. The host management,
 // receiver, budget, handoff and scheduler are the actual repository modules.
 const profileRoot=join(dir,'profiles'),profile=join(profileRoot,'fixture','12345')
 mkdirSync(profile,{recursive:true});writeFileSync(join(profile,'.dafeiyu-receive-profile'),'fixture')
 let gate,receiver
 const manager=createBrowserLoginManagement({profileRoot,getAccount:()=>({characterId:'fixture',activeUid:'12345',generation:scope.generation}),getAccountTag:()=>scope.tag,canStart:()=>!budget.status().blocked,readBudget:budget,now,resolveBrowser:()=>'/fixture/chromium',runBrowser:async options=>{
  gate=createBrowserReadAdmission({readBudget:options.readBudget,isCurrent:options.isReadCurrent,call,onFailure:reason=>failures.push(reason)})
  receiver=createManagedReceiver({expectedUid:options.expectedUid,call:(method,params)=>method==='Network.getResponseBody'?gate.readBody(params.requestId):call(method,params),emit:()=>{},stop:reason=>failures.push(reason),onReceiveState:options.onReceiveState,now})
  await new Promise(resolve=>{if(options.signal.aborted)resolve();else options.signal.addEventListener('abort',resolve,{once:true})})
  receiver.close();gate.close();return 0
 }})
 manager.startReceive();await flush()
 const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=>scope.tag,getAccountGeneration:()=>scope.generation,getNotificationSource:()=>manager.schedulerSource(),readBudget:budget,now,logger:{error:reason=>failures.push(reason)},getConfig:()=>({masterEnabled:true,dmWatch:true,commentWatchReplies:true,commentAtEnabled:true}),
  readPrivateUnread:async()=>{budget.acquire('dm-unread');original.dm++;return {followUnread:0,unfollowUnread:0,dustbinUnread:0}},
  readSocialUnread:async()=>{budget.acquire('social-unread');original.social++;return {mode:'split',replyCount:0,atCount:0,likeCount:0}},
  dm:{poll:async()=>{budget.acquire('dm-list');details.push('dm');return {ok:true}}},comments:{poll:async({notifications,mentions})=>{if(notifications)budget.acquire('mcp:bili_received_replies');if(mentions)budget.acquire('mcp:bili_received_at_and_likes');details.push('social');return {ok:true}}}})
 const doc='https://message.bilibili.com/',nav='https://api.bilibili.com/x/web-interface/nav'
 const event=(method,p)=>{gate.event(method,p);receiver.event(method,p)}
 const request=async(id,url,body,{meter=true}={})=>{
  bodies.set(id,body);event('Network.requestWillBeSent',{requestId:id,frameId:'main',loaderId:'current',documentURL:doc,request:{url,method:'GET'}})
  if(meter){gate.handle(paused(id,url));await flush();if(calls.at(-1)[0]==='Fetch.failRequest'){event('Network.loadingFailed',{requestId:id});return false}}
  event('Network.responseReceived',{requestId:id,response:{url,status:200}});event('Network.loadingFinished',{requestId:id});await flush();return true
 }
 const dmBody=n=>({code:0,data:{follow_unread:n,unfollow_unread:0,dustbin_unread:0}})
 const socialBody={code:0,data:{reply:0,at:0,like:0}}
 try{
  event('Page.frameNavigated',{frame:{id:'main',loaderId:'current',url:doc}});await request('nav',nav,{code:0,data:{isLogin:true,mid:12345}},{meter:false})
  event('Network.webSocketCreated',{requestId:'ws',url:'wss://broadcast.chat.bilibili.com/sub'});event('Network.webSocketHandshakeResponseReceived',{requestId:'ws',response:{status:101}});event('Network.webSocketFrameReceived',{requestId:'ws',response:{opcode:2}})
  assert.equal(await request('dm0',dm,dmBody(0)),true);assert.equal(await request('social0',social,socialBody),true)
  scheduler.start();await flush();assert.deepEqual(details,['dm','social']);assert.deepEqual(original,{dm:0,social:0})
  clock+=1000;assert.equal(await request('too-early',dm,dmBody(99)),false);assert.equal(manager.receiveSource(scope).hints,null)
  clock+=5*minute;assert.equal(await request('dm1',dm,dmBody(1)),true)
  clock+=5*minute;assert.equal(await request('dm2',dm,dmBody(0)),true)
  assert.deepEqual(manager.receiveSource(scope).hints,{dm:true});assert.equal(manager.receiveSource(scope).social.snapshot,null)
  await scheduler.tick();assert.deepEqual(original,{dm:0,social:1});assert.deepEqual(details,['dm','social','dm']);assert.equal(manager.receiveSource(scope).hints,null)
  // The social catch-up was not postponed by DM-only responses. The DM
  // HTTP catch-up still waits for its own already-approved read floor.
  assert.deepEqual(scheduler.status().notificationCatchUp,{dm:true,social:false})
  assert.equal(gate.status().admitted,4);assert.equal(gate.status().deferred,1);assert.equal(gate.status().inFlight,0)
  assert.equal(calls.filter(([method,id])=>method==='Network.getResponseBody'&&id==='dm1').length,1);assert.deepEqual(failures,[])
 }finally{await scheduler.closeAndWait();await manager.shutdown();rmSync(dir,{recursive:true,force:true})}
})

test('network cancellation while a browser read waits for the shared queue never spends a token or dispatches a dead request',async t=>{
 let proceed;const f=fixture(t,{schedule:(_kind,task)=>new Promise(resolve=>{proceed=()=>resolve(task())})})
 assert.equal(f.gate.handle(paused('cancelled')),true);await flush()
 f.gate.event('Network.loadingFailed',{requestId:'cancelled'});proceed();await flush()
 assert.equal(f.budget.status().minuteUsed,0);assert.deepEqual(f.calls,[]);assert.deepEqual(f.failures,[]);assert.equal(f.gate.status().inFlight,0)
 // The cancellation is scoped to the original request, not the whole queue.
 f.gate.handle(paused('live'));await flush();f.gate.event('Network.loadingFailed',{requestId:'unrelated'});proceed();await flush()
 assert.equal(f.budget.status().minuteUsed,1);assert.equal(f.calls.at(-1)[0],'Fetch.continueRequest')
 f.gate.event('Network.loadingFailed',{requestId:'live'});await flush();assert.equal(f.gate.status().inFlight,0)
})

test('a queued read cancelled by the browser does not produce a spurious admission failure if its queue later rejects',async t=>{
 let rejectQueue;const f=fixture(t,{schedule:()=>new Promise((_resolve,reject)=>{rejectQueue=reject})})
 f.gate.handle(paused('cancelled'));await flush();f.gate.event('Network.loadingFailed',{requestId:'cancelled'})
 rejectQueue(Error('queue stopped'));await flush()
 assert.equal(f.budget.status().minuteUsed,0);assert.deepEqual(f.calls,[]);assert.deepEqual(f.failures,[])
})

test('closing the entire admission controller while queued prevents late budget use and CDP commands',async t=>{
 let proceed;const f=fixture(t,{schedule:(_kind,task)=>new Promise(resolve=>{proceed=()=>resolve(task())})})
 f.gate.handle(paused('closing'));await flush();f.gate.close();proceed();await flush()
 assert.equal(f.budget.status().minuteUsed,0);assert.deepEqual(f.calls,[]);assert.deepEqual(f.failures,[]);assert.equal(f.gate.status().inFlight,0)
})
