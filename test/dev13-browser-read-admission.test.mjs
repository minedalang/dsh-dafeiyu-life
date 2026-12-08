import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {EventEmitter} from 'node:events'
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
function fixture(t,{schedule,body={code:0},now=()=>1800000000000,canSuppressAckPolling}={}){
 const dir=mkdtempSync(join(tmpdir(),'browser-read-admission-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let active=true;const calls=[],failures=[]
 const budget=createBiliReadBudget({dataDir:dir,now,schedule,logger:{warn(){}}})
 const call=async(method,params)=>{calls.push([method,params]);if(method==='Network.getResponseBody')return {body:JSON.stringify(body)};return {}}
 const gate=createBrowserReadAdmission({readBudget:budget,isCurrent:()=>active,call,now,canSuppressAckPolling,onFailure:reason=>failures.push(reason)})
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


for(const automaticLoginReceive of [false,true])test(`admitted browser responses and original HTTP scheduler share the real budget and retain lane-specific discovery (production=${automaticLoginReceive})`,async t=>{
 const dir=mkdtempSync(join(tmpdir(),'browser-shared-scheduler-')),scope={tag:'0123456789abcdef',generation:1}
 let clock=1800000000000;const now=()=>clock,minute=60000,bodies=new Map(),calls=[],failures=[],original={dm:0,social:0},details=[]
 const budget=createBiliReadBudget({dataDir:dir,now,logger:{warn(){}}})
 const emitter=new EventEmitter(),page={location:{origin:'https://message.bilibili.com'},__MESSAGE_NOTIFY__:emitter};page.window=page;page.top=page
 const call=async(method,params)=>{calls.push([method,params.requestId]);if(method==='Network.getResponseBody')return {body:JSON.stringify(bodies.get(params.requestId))};if(method==='Runtime.addBinding'){page[params.name]=payload=>receiver.event('Runtime.bindingCalled',{name:params.name,payload,executionContextId:7});return {}}if(method==='Runtime.evaluate')return {result:{value:runInNewContext(params.expression,page)}};return {}}
 // Only the browser process/CDP transport is simulated. The host management,
 // receiver, budget, handoff and scheduler are the actual repository modules.
 const profileRoot=join(dir,'profiles'),profile=join(profileRoot,'fixture','12345')
 mkdirSync(profile,{recursive:true});writeFileSync(join(profile,'.dafeiyu-receive-profile'),'fixture')
 let gate,receiver,exitBrowser,starts=0
 const manager=createBrowserLoginManagement({profileRoot,automaticLoginReceive,receiveIntentFile:join(dir,'receive-intent.json'),getAccount:()=>({characterId:'fixture',activeUid:'12345',generation:scope.generation}),getAccountTag:()=>scope.tag,canStart:()=>!budget.status().blocked,readBudget:budget,now,resolveBrowser:()=>'/fixture/chromium',runBrowser:async options=>{
  starts++;gate=createBrowserReadAdmission({readBudget:options.readBudget,isCurrent:options.isReadCurrent,call,now,onFailure:reason=>failures.push(reason)})
  receiver=createManagedReceiver({expectedUid:options.expectedUid,observeOfficialNotifications:options.observeOfficialNotifications,call:(method,params)=>method==='Network.getResponseBody'?gate.readBody(params.requestId):call(method,params),emit:()=>{},stop:reason=>failures.push(reason),onReceiveState:options.onReceiveState,now})
  await receiver.enableOfficialObserver()
  const reason=await new Promise(resolve=>{exitBrowser=()=>resolve('browser-pipe-lost');if(options.signal.aborted)resolve('operator-stop');else options.signal.addEventListener('abort',()=>resolve('operator-stop'),{once:true})})
  receiver.close();gate.close();options.emit({kind:'managed-browser-exited',reason});return reason==='operator-stop'?0:1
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
  await scheduler.tick();assert.deepEqual(original,{dm:0,social:automaticLoginReceive?0:1});assert.deepEqual(details,['dm','social','dm']);assert.equal(manager.receiveSource(scope).hints,null)
  // Production commits the same-connection browser baselines instead of
  // scheduling duplicate HTTP. The legacy transport retains old catch-up.
  assert.deepEqual(scheduler.status().notificationCatchUp,{dm:!automaticLoginReceive,social:false})
  assert.equal(gate.status().admitted,4);assert.equal(gate.status().deferred,1);assert.equal(gate.status().inFlight,0)
  assert.equal(calls.filter(([method,id])=>method==='Network.getResponseBody'&&id==='dm1').length,1);assert.deepEqual(failures,[])
  // Recovery must reuse the SAME durable read budget and require new identity
  // and per-connection baselines. A stale handoff cannot be acknowledged.
  const old=manager.receiveSource(scope),before=budget.status().minuteUsed
  exitBrowser();await flush();assert.equal(manager.status().autoReceivePending,true);assert.equal(old.acknowledge(),false)
  manager.maintain();manager.maintain();await flush();assert.equal(starts,2);assert.equal(manager.status().productionConnected,false)
  event('Page.frameNavigated',{frame:{id:'main',loaderId:'current',url:doc}});event('Runtime.executionContextCreated',{context:{id:7,origin:'https://message.bilibili.com',auxData:{isDefault:true,frameId:'main'}}});await request('nav-new',nav,{code:0,data:{isLogin:true,mid:12345}},{meter:false})
  event('Network.webSocketCreated',{requestId:'ws-new',url:'wss://broadcast.chat.bilibili.com/sub'});event('Network.webSocketHandshakeResponseReceived',{requestId:'ws-new',response:{status:101}});event('Network.webSocketFrameReceived',{requestId:'ws-new',response:{opcode:2}})
  assert.equal(await request('recover-too-early',dm,dmBody(7)),false);assert.equal(budget.status().minuteUsed,before);assert.equal(manager.status().productionConnected,false)
  clock+=5*minute;assert.equal(await request('recover-dm',dm,dmBody(0)),true);assert.equal(manager.status().productionConnected,false)
  assert.equal(await request('recover-social',social,socialBody),true);assert.equal(manager.status().productionConnected,true);assert.equal(manager.receiveSource(scope).catchUp,true)
  assert.equal(manager.receiveSource(scope).hints,null);assert.equal(old.acknowledge(),false);assert.deepEqual(failures,[])
  await scheduler.tick();assert.equal(scheduler.status().notificationTransport.dm,'push');assert.equal(scheduler.status().notificationTransport.social,'push')
  // Allow original connection catch-up to settle first, then observe the new
  // official generic refresh signal on the same live connection. Its later
  // browser counter responses satisfy the event without extra HTTP polling.
  clock+=5*minute;await scheduler.tick();clock+=15001;await scheduler.tick()
  assert.deepEqual(scheduler.status().notificationCatchUp,{dm:false,social:false})
  if(automaticLoginReceive)assert.deepEqual(original,{dm:0,social:0},'first/reconnect browser counters never repeated as plugin HTTP')
  assert.equal(manager.status().receive.officialObserverAttached,true)
  emitter.emit('data',{payload:{commandMsgs:[{updateTotalUnreadCommand:{}}],instantMsg:{content:'DO_NOT_LOG'}}})
  assert.deepEqual(manager.receiveSource(scope).refresh,{dm:1,social:1})
  const originalBefore={...original};
  // At this time production's floor is open (no redundant catch-up was
  // dispatched). A genuinely missing refresh may legitimately use HTTP;
  // exercise the browser winning the race before the scheduler tick.
  if(!automaticLoginReceive){await scheduler.tick();assert.deepEqual(original,originalBefore);clock+=5*minute}
  assert.equal(await request('event-dm',dm,dmBody(0)),true);assert.equal(await request('event-social',social,socialBody),true)
  assert.equal(manager.receiveSource(scope).refresh,undefined);await scheduler.tick();clock+=5*minute;await scheduler.tick()
  assert.deepEqual(original,originalBefore);assert.equal(manager.status().receive.officialUnreadRevision,1);assert.deepEqual(failures,[])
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

test('production host selector exposes real WebSocket denial to the existing scheduler throughout delayed browser cleanup',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'browser-terminal-scheduler-')),scope={tag:'0123456789abcdef',generation:1},now=()=>1800000000000
 const budget=createBiliReadBudget({dataDir:dir,now,logger:{warn(){}}}),profileRoot=join(dir,'profiles'),profile=join(profileRoot,'fixture','12345')
 mkdirSync(profile,{recursive:true});writeFileSync(join(profile,'.dafeiyu-receive-profile'),'fixture')
 let receiver,finish;const stops=[],reads=[],errors=[]
 const manager=createBrowserLoginManagement({profileRoot,getAccount:()=>({characterId:'fixture',activeUid:'12345',generation:scope.generation}),getAccountTag:()=>scope.tag,canStart:()=>!budget.status().blocked,readBudget:budget,now,resolveBrowser:()=>'/fixture/chromium',runBrowser:async options=>{
  receiver=createManagedReceiver({expectedUid:options.expectedUid,call:async()=>({body:JSON.stringify({code:0,data:{isLogin:true,mid:12345}})}),emit:()=>{},stop:reason=>stops.push(reason),onReceiveState:options.onReceiveState,now})
  await new Promise(resolve=>{finish=resolve});receiver.close();return 1
 }})
 const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=>scope.tag,getAccountGeneration:()=>scope.generation,getNotificationSource:manager.schedulerSource,readBudget:budget,now,logger:{error:reason=>errors.push(reason)},getConfig:()=>({masterEnabled:true,dmWatch:true,commentWatchReplies:true,commentAtEnabled:true}),
  readPrivateUnread:async()=>{reads.push('dm-unread');return {followUnread:0}},readSocialUnread:async()=>{reads.push('social-unread');return {mode:'split',replyCount:0,atCount:0,likeCount:0}},dm:{poll:async()=>{reads.push('dm');return {ok:true}}},comments:{poll:async()=>{reads.push('social');return {ok:true}}}})
 try{
  manager.startReceive();await flush();const documentURL='https://message.bilibili.com/',nav='https://api.bilibili.com/x/web-interface/nav'
  receiver.event('Page.frameNavigated',{frame:{id:'main',loaderId:'current',url:documentURL}})
  receiver.event('Network.requestWillBeSent',{requestId:'nav',frameId:'main',loaderId:'current',documentURL,request:{url:nav,method:'GET'}})
  receiver.event('Network.responseReceived',{requestId:'nav',response:{url:nav,status:200}});receiver.event('Network.loadingFinished',{requestId:'nav'});await flush()
  receiver.event('Network.webSocketCreated',{requestId:'ws',url:'wss://broadcast.chat.bilibili.com/sub'});receiver.event('Network.webSocketHandshakeResponseReceived',{requestId:'ws',response:{status:403}})
  assert.deepEqual(stops,['platform-refused']);assert.equal(manager.status().phase,'stopping')
  const stopping=manager.stop();assert.equal(manager.status().busy,true)
  scheduler.start();await flush();assert.equal(scheduler.status().notificationTransport.dm,'blocked');assert.equal(scheduler.status().notificationTransport.social,'blocked');assert.deepEqual(reads,[])
  finish();await stopping;await scheduler.tick();assert.equal(manager.status().phase,'refused');assert.equal(manager.status().reason,'platform-refused');assert.equal(scheduler.status().notificationTransport.dm,'blocked');assert.deepEqual(reads,[]);assert.equal(budget.status().minuteUsed,0);assert.deepEqual(errors,[])
 }finally{finish?.();await scheduler.closeAndWait();await manager.shutdown();rmSync(dir,{recursive:true,force:true})}
})

test('queued connection catch-up rechecks the real browser read budget without settling the pending obligation',async t=>{
 const f=fixture(t);const dir=mkdtempSync(join(tmpdir(),'browser-catchup-queue-'));let clock=1800000000000,release,entered,delay=true,calls=0
 const queued=new Promise(r=>{entered=r}),scope={tag:'0123456789abcdef',generation:1}
 const life=(await import('../lib/notification-receive-lifecycle.mjs')).createNotificationLifecycle({accountTag:scope.tag,generation:scope.generation})
 const lease=life.begin();life.ready(lease,{requestCatchUp:true})
 // Share the real persistent admission budget; its clock remains fixed for
 // the queue race. No actual platform traffic is generated by this fixture.
 const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=>scope.tag,getAccountGeneration:()=>scope.generation,notificationSource:life.source,readBudget:f.budget,now:()=>clock,logger:{error:()=>{}},getConfig:()=>({masterEnabled:true,dmWatch:true}),
  runAutomatic:async(_policy,task)=>{if(delay){delay=false;entered();await new Promise(r=>{release=r})}return task()},
  readPrivateUnread:async()=>{calls++;f.budget.acquire('dm-unread');return {followUnread:0,unfollowUnread:0,dustbinUnread:0}},
  dm:{poll:async()=>({ok:true})},comments:{poll:async()=>({ok:true})}})
 try{
  scheduler.start();await queued
  assert.equal(f.gate.handle(paused('browser-wins')),true);await flush()
  f.gate.event('Network.responseReceived',{requestId:'browser-wins',response:{status:200}});f.gate.event('Network.loadingFinished',{requestId:'browser-wins'});await flush()
  release();await flush()
  assert.equal(calls,0);assert.equal(f.budget.status().minuteUsed,1)
  assert.equal(scheduler.status().checks.dm.lastResult,'skipped');assert.equal(scheduler.status().checks.dm.lastError,'')
  assert.equal(scheduler.status().notificationCatchUp.dm,true);assert.equal(scheduler.status().sentinels.private.lastCheckedAt,0)
  assert.deepEqual(f.failures,[])
 }finally{release?.();await scheduler.closeAndWait();life.close();rmSync(dir,{recursive:true,force:true})}
})


test('repeated official browser DM list interval deferrals reuse the rejection without queuing or spending a token; expiry rechecks the actual shared budget',async t=>{
 let clock=1800000000000,scheduled=0;const now=()=>clock
 const f=fixture(t,{now,schedule:async(_kind,task)=>{scheduled++;return task()}})
 const list='https://api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions'
 f.budget.acquire('dm-list') // real host token, shared with browser
 for(let i=0;i<270;i++){f.gate.handle(paused('blocked-'+i,list));await flush()}
 assert.equal(scheduled,1);assert.equal(f.budget.status().hourUsed,1)
 assert.deepEqual(f.gate.status().byKind['dm-list'],{admitted:0,deferred:270,reusedDeferral:269,completed:0,failed:0})
 assert.equal(f.calls.filter(([m])=>m==='Fetch.failRequest').length,270)
 // A different endpoint is not suppressed by the list's deadline.
 f.gate.handle(paused('ack-independent',ack));await flush();assert.equal(scheduled,2);assert.equal(f.calls.at(-1)[0],'Fetch.continueRequest')
 f.gate.event('Network.loadingFailed',{requestId:'ack-independent'});await flush()
 clock+=5*60000
 // Host can claim the same next slot. Browser must acquire again, not replay an allow.
 f.budget.acquire('dm-list');f.gate.handle(paused('host-wins',list));await flush();assert.equal(scheduled,3);assert.equal(f.calls.at(-1)[0],'Fetch.failRequest')
 clock+=5*60000;f.gate.handle(paused('new-window',list));await flush();assert.equal(scheduled,4);assert.equal(f.calls.at(-1)[0],'Fetch.continueRequest')
 f.gate.event('Network.responseReceived',{requestId:'new-window',response:{status:200}});f.gate.event('Network.loadingFinished',{requestId:'new-window'});await flush()
 assert.deepEqual(f.gate.status().byKind['dm-list'],{admitted:1,deferred:271,reusedDeferral:269,completed:1,failed:0})
 clock+=5*60000;f.change();f.gate.handle(paused('wrong-account',list));await flush();assert.equal(f.calls.at(-1)[0],'Fetch.failRequest');assert.equal(f.gate.status().byKind['dm-list'].admitted,1);assert.deepEqual(f.failures,[])
})

test('adaptive DM interval after compulsory cooldown is not cached beyond the base floor; owner recovery re-enters original gate',async t=>{
 let clock=1800000000000,scheduled=0;const f=fixture(t,{now:()=>clock,schedule:async(_kind,task)=>{scheduled++;return task()}})
 const list='https://api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions'
 f.budget.acquire('dm-list');f.budget.noteError(Error('HTTP 429'),'dm-list');clock+=5*60000+1
 assert.equal(f.budget.status().dmListIntervalMinutes,10);assert.equal(f.budget.status().blocked,false)
 f.gate.handle(paused('adaptive-1',list));await flush();f.gate.handle(paused('adaptive-2',list));await flush()
 assert.equal(scheduled,2);assert.equal(f.gate.status().byKind['dm-list'].reusedDeferral,0)
 assert.equal(f.budget.clearPostLimitRecovery({expected:f.budget.status().manualRecovery.expected}).ok,true)
 f.gate.handle(paused('after-recovery',list));await flush();assert.equal(scheduled,3);assert.equal(f.calls.at(-1)[0],'Fetch.continueRequest')
 f.gate.event('Network.loadingFailed',{requestId:'after-recovery'});await flush();assert.equal(f.gate.status().byKind['dm-list'].admitted,1)
})


test('official ack state polling is cancelled only after live proof, never spends a token or fabricates a response, and resumes after proof loss',async t=>{
 let live=false,clock=1800000000000,scheduled=0
 const f=fixture(t,{now:()=>clock,canSuppressAckPolling:()=>live,schedule:async(_kind,task)=>{scheduled++;return task()}})
 const exact='https://api.vc.bilibili.com/session_svr/v1/session_svr/ack_sessions?begin_ts=0'
 f.gate.handle(paused('initial',exact));await flush();assert.equal(f.calls.at(-1)[0],'Fetch.continueRequest')
 f.gate.event('Network.responseReceived',{requestId:'initial',response:{status:200}});f.gate.event('Network.loadingFinished',{requestId:'initial'});await flush()
 live=true
 for(let i=0;i<13;i++){clock+=20000;f.gate.handle(paused('ack-'+i,exact));await flush()}
 assert.equal(scheduled,1);assert.equal(f.budget.status().hourUsed,1)
 assert.deepEqual(f.gate.status().byKind['browser-ack-sessions'],{admitted:1,deferred:0,reusedDeferral:0,completed:1,failed:0,suppressedAck:13})
 assert.equal(f.calls.filter(([m])=>m==='Fetch.failRequest').length,13);assert.ok(!f.calls.some(([m])=>m==='Fetch.fulfillRequest'))
 assert.equal(f.gate.handle(paused('write',exact,'POST')),false)
 f.gate.handle(paused('alias',ack));await flush();assert.equal(f.calls.at(-1)[0],'Fetch.continueRequest');f.gate.event('Network.loadingFailed',{requestId:'alias'});await flush()
 f.gate.handle(paused('dm',dm));await flush();assert.equal(f.calls.at(-1)[0],'Fetch.continueRequest');f.gate.event('Network.loadingFailed',{requestId:'dm'});await flush()
 live=false;clock+=20000;f.gate.handle(paused('reconnect',exact));await flush();assert.equal(f.calls.at(-1)[0],'Fetch.continueRequest');f.gate.event('Network.loadingFailed',{requestId:'reconnect'});await flush()
 live=true;f.change();clock+=20000;f.gate.handle(paused('old-account',exact));await flush();assert.equal(f.calls.at(-1)[0],'Fetch.failRequest');assert.equal(f.gate.status().byKind['browser-ack-sessions'].suppressedAck,13);assert.deepEqual(f.failures,[])
})

test('ack polling queued before socket proof is rechecked before budget use',async t=>{
 let live=false,run;const f=fixture(t,{canSuppressAckPolling:()=>live,schedule:(_kind,task)=>new Promise(resolve=>{run=()=>resolve(task())})})
 const exact='https://api.vc.bilibili.com/session_svr/v1/session_svr/ack_sessions'
 f.gate.handle(paused('queued-ack',exact));await flush();live=true;run();await flush()
 assert.equal(f.budget.status().hourUsed,0);assert.equal(f.calls.at(-1)[0],'Fetch.failRequest');assert.equal(f.gate.status().byKind['browser-ack-sessions'].suppressedAck,1)
})
