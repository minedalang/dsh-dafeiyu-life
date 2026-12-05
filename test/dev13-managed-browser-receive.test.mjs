import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {mkdtempSync,rmSync,existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBrowserQrObserver,browserQrLoginPage} from '../lib/browser-login-qr.mjs'
import {createBrowserNotificationHandoff} from '../lib/browser-notification-handoff.mjs'
import {browserArgs,acquireProfile,createPipeClient,createManagedReceiver,runManagedBrowser,createBrowserTrafficSummary} from '../tools/dev13-managed-browser-receive.mjs'
const nav='https://api.bilibili.com/x/web-interface/nav',dm='https://api.vc.bilibili.com/session_svr/v1/session_svr/single_unread',social='https://api.vc.bilibili.com/x/im/web/msgfeed/unread',doc='https://message.bilibili.com/'
const flush=()=>new Promise(r=>setImmediate(r))
function commit(receiver,loader='current',url=doc){receiver.event('Page.frameNavigated',{frame:{id:'main',loaderId:loader,url}})}
function request(receiver,id,url,status=200,loader='current'){
 receiver.event('Network.requestWillBeSent',{requestId:id,frameId:'main',loaderId:loader,documentURL:doc,request:{url,method:'GET',headers:{Cookie:'DO_NOT_LOG'}}})
 receiver.event('Network.responseReceived',{requestId:id,response:{url,status}})
 receiver.event('Network.loadingFinished',{requestId:id})
}
function receiverFixture({committed=true,onReceiveState}={}){
 const calls=[],rows=[],stops=[]
 const receiver=createManagedReceiver({expectedUid:'12345',onReceiveState,call:(method,params)=>new Promise((resolve,reject)=>calls.push({method,params,resolve,reject})),emit:r=>rows.push(r),stop:r=>stops.push(r)})
 if(committed)commit(receiver)
 const answer=(i,body)=>calls[i].resolve({body:JSON.stringify(body)})
 return {receiver,calls,rows,stops,answer}
}
test('isolated launch uses pipe, no open port or security bypass; rejects non-tool profiles and concurrent sessions',()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-managed-test-')),profile=join(root,'profile')
 try{
  assert.throws(()=>acquireProfile(profile),/login-required/)
  const release=acquireProfile(profile,{allowCreate:true});assert.throws(()=>acquireProfile(profile),/EEXIST/)
  const args=browserArgs(profile,true);assert.ok(args.includes('--headless=new'));assert.ok(args.includes('--remote-debugging-pipe'));assert.ok(!args.some(a=>/no-sandbox|debugging-port|disable-web-security|user-agent|AutomationControlled/.test(a)))
  assert.ok(!browserArgs(profile,false).includes('--headless=new'));release();acquireProfile(profile)()
  const other=join(root,'other');mkdirSync(other);assert.throws(()=>acquireProfile(other,{allowCreate:true}),/invalid-isolated-profile/)
 }finally{rmSync(root,{recursive:true,force:true})}
})
test('pipe handles fragmentation, response and session events, closes pending calls',async()=>{
 const input=new PassThrough(),output=new PassThrough(),rows=[],writes=[];output.on('data',b=>writes.push(JSON.parse(b.toString().slice(0,-1))))
 const client=createPipeClient(input,output,{onEvent:e=>rows.push(e)})
 const p=client.call('Network.enable',{},'session');const data=JSON.stringify({id:writes[0].id,result:{ok:true}})+'\0'+JSON.stringify({sessionId:'session',method:'Network.webSocketCreated'})+'\0'
 input.write(data.slice(0,6));input.write(data.slice(6));assert.deepEqual(await p,{ok:true});assert.equal(rows.length,1)
 const pending=client.call('Page.enable');client.stop();await assert.rejects(pending,/pipe-closed/);await assert.rejects(client.call('Page.enable'),/pipe-closed/)
})
test('verified browser UID gates ledger; actual handshakes, received frames, counters and disconnect are projected without secrets',async()=>{
 const f=receiverFixture(),r=f.receiver
 try{
  request(r,'early',dm);assert.equal(f.calls.length,0)
  r.event('Network.webSocketCreated',{requestId:'socket',url:'wss://broadcast.chat.bilibili.com:7826/sub'})
  assert.equal(r.status().connection,'connecting')
  r.event('Network.webSocketHandshakeResponseReceived',{requestId:'socket',response:{status:101,headers:{Cookie:'DO_NOT_LOG'}}})
  r.event('Network.webSocketFrameReceived',{requestId:'socket',response:{opcode:2,payloadData:'DO_NOT_LOG'}})
  assert.equal(r.status().connection,'handshake-confirmed');assert.ok(r.status().lastReceivedAt)
  request(r,'nav',nav);f.answer(0,{code:0,data:{mid:12345,isLogin:true,uname:'DO_NOT_LOG'}});await flush();assert.equal(r.status().identity,'verified')
  request(r,'dm',dm);f.answer(1,{code:0,data:{follow_unread:3,unfollow_unread:0,dustbin_unread:0}});request(r,'social',social);f.answer(2,{code:0,data:{reply:1,at:2,recv_reply:3}});await flush()
  assert.equal(r.status().receiveLedger.dm.snapshot.followUnread,3);assert.equal(r.status().receiveLedger.social.snapshot.atCount,2)
  r.event('Network.webSocketClosed',{requestId:'socket'});assert.equal(r.status().connection,'not-observed')
  assert.doesNotMatch(JSON.stringify([r.status(),f.rows]),/DO_NOT_LOG|12345/)
 }finally{r.close()}
})
test('revalidation suspends counters and stale results; wrong UID stops, later events cannot revive',async()=>{
 const f=receiverFixture(),r=f.receiver
 try{
  request(r,'nav',nav);f.answer(0,{code:0,data:{mid:12345,isLogin:true}});await flush()
  request(r,'dm',dm);request(r,'revalidate',nav);f.answer(1,{code:0,data:{follow_unread:99}});await flush();assert.equal(r.status().identity,'unverified');assert.equal(r.status().receiveLedger.applied,0)
  f.answer(2,{code:0,data:{mid:999,isLogin:true}});await flush();assert.deepEqual(f.stops,['account-mismatch']);request(r,'ignored',dm);assert.equal(f.calls.length,3)
 }finally{r.close()}
})
test('platform throttling and expired login stop instead of retrying',async()=>{
 for(const [body,expected] of [[{code:-509},'platform-refused'],[{code:-101},'login-required']]){
  const f=receiverFixture(),r=f.receiver;try{request(r,'nav',nav);f.answer(0,{code:0,data:{mid:12345,isLogin:true}});await flush();request(r,'dm',dm);f.answer(1,body);await flush();assert.deepEqual(f.stops,[expected]);assert.equal(r.status().receiveLedger.applied,0)}finally{r.close()}
 }
 const f=receiverFixture();try{request(f.receiver,'nav',nav,403);assert.deepEqual(f.stops,['platform-or-login-refused']);assert.equal(f.calls.length,0)}finally{f.receiver.close()}
})
test('managed process launch through native pipe contract: login, restart headless, counters, exit and lock release', {timeout:10000}, async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-managed-cli-')),profile=join(root,'profile'),rows=[],commands=[],launches=[]
 let input
 function fakeSpawn(_exe,args,options){
  launches.push(args);assert.deepEqual(options.stdio,['ignore','ignore','ignore','pipe','pipe'])
  const child=new EventEmitter(),to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,null,to,from];child.kill=()=>{queueMicrotask(()=>child.emit('close',1));return true}
  let pages=args.includes('--headless=new')?[{type:'page',url:'about:blank',targetId:'blank'},{type:'page',url:doc,targetId:'p'}]:[{type:'page',url:'about:blank',targetId:'p'}]
  const send=o=>from.write(JSON.stringify(o)+'\0'),event=(method,params)=>send({sessionId:'s',method,params})
  to.on('data',chunk=>{for(const part of chunk.toString().split('\0').filter(Boolean)){
   const c=JSON.parse(part);commands.push(c.method)
   let result={};if(c.method==='Target.getTargets')result={targetInfos:pages};if(c.method==='Target.closeTarget'){assert.equal(c.params.targetId,'blank');pages=pages.filter(p=>p.targetId!==c.params.targetId);result={success:true}}if(c.method==='Target.attachToTarget'){assert.equal(c.params.targetId,'p');assert.equal(pages.length,1);result={sessionId:'s'}}
   if(c.method==='Network.getResponseBody')result={body:JSON.stringify(c.params.requestId==='nav'?{code:0,data:{mid:12345,isLogin:true}}:{code:0,data:{follow_unread:4,unfollow_unread:0,dustbin_unread:0}})}
   send({id:c.id,result})
   if(c.method==='Page.navigate'&&args.includes('--headless=new')&&c.params.url==='about:blank')setImmediate(()=>{request({event},'restored-nav',nav,200,'restored');commit({event},'blank','about:blank')})
   if(c.method==='Page.navigate'&&args.includes('--headless=new')&&c.params.url===doc)setImmediate(()=>{
    commit({event});request({event},'old-nav',nav,200,'restored');
    event('Network.webSocketCreated',{requestId:'ws',url:'wss://broadcast.chat.bilibili.com:7826/sub'});event('Network.webSocketHandshakeResponseReceived',{requestId:'ws',response:{status:101}})
    request({event},'nav',nav);setImmediate(()=>{event('Network.webSocketFrameReceived',{requestId:'ws',response:{opcode:2,payloadData:'DO_NOT_LOG'}});request({event},'dm',dm)})
   })
   if(c.method==='Browser.close')setImmediate(()=>{from.end();child.emit('close',0)})
  }})
  return child
 }
 const invoke=headless=>{input=new PassThrough();return runManagedBrowser({browser:'/fixture/chromium',profile,headless,expectedUid:'12345',input,output:new PassThrough(),spawnImpl:fakeSpawn,emit:r=>{rows.push(r);if(r.kind==='managed-login-window')setImmediate(()=>input.write('quit\n'));if(r.kind==='browser-counter-applied')setImmediate(()=>input.write('status\nquit\n'))}})}
 try{
  assert.equal(await invoke(false),0);assert.ok(!existsSync(join(profile,'.dafeiyu-receive.lock')))
  assert.equal(await invoke(true),0);assert.ok(!existsSync(join(profile,'.dafeiyu-receive.lock')))
  assert.ok(rows.some(r=>r.kind==='managed-status'&&r.identity==='verified'&&r.receiveLedger.dm.snapshot.followUnread===4))
  assert.ok(rows.some(r=>r.kind==='managed-startup-pages'&&r.count===2&&r.pageKinds.join(',')==='blank,official'));assert.ok(rows.some(r=>r.kind==='managed-startup-normalized'&&r.closedBlankPages===1&&r.count===1));assert.ok(rows.some(r=>r.kind==='managed-startup-document-reset'));assert.ok(rows.some(r=>r.kind==='managed-document-committed'));assert.ok(!rows.some(r=>r.kind==='managed-receive-stopped'));assert.equal(launches.length,2);assert.ok(launches[1].includes('--headless=new'));assert.ok(commands.every(c=>['Target.getTargets','Target.closeTarget','Target.attachToTarget','Page.enable','Network.enable','Page.navigate','Network.getResponseBody','Browser.close'].includes(c)));assert.doesNotMatch(JSON.stringify(rows),/DO_NOT_LOG/)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('pre-verification counter HTTP restriction closes receiver without reading a response body',()=>{
 const f=receiverFixture();try{request(f.receiver,'dm',dm,429);assert.deepEqual(f.stops,['platform-refused']);assert.equal(f.calls.length,0);assert.equal(f.receiver.status().identity,'unverified')}finally{f.receiver.close()}
})
test('browser-owned socket replacement is observed without a plugin retry or read call',()=>{
 const f=receiverFixture(),r=f.receiver;try{
  const connect=id=>{r.event('Network.webSocketCreated',{requestId:id,url:'wss://broadcast.chat.bilibili.com:7826/sub'});r.event('Network.webSocketHandshakeResponseReceived',{requestId:id,response:{status:101}})}
  connect('old');r.event('Network.webSocketClosed',{requestId:'old'});assert.equal(r.status().connection,'not-observed');connect('new');assert.equal(r.status().connection,'handshake-confirmed');assert.equal(r.status().observedConnections,2);assert.equal(f.calls.length,0)
 }finally{r.close()}
})


test('unexpected startup pages remain blocked with only coarse diagnostic categories',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-managed-startup-')),profile=join(root,'profile')
 try{
  acquireProfile(profile,{allowCreate:true})()
  for(const urls of [['https://example.invalid/private?token=DO_NOT_LOG'],[doc,doc],[doc,''],[doc,'about:blank','https://example.invalid/private?token=DO_NOT_LOG'],['about:blank','about:blank']]){
   const rows=[],commands=[]
   const fakeSpawn=()=>{
    const child=new EventEmitter(),to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,null,to,from];child.kill=()=>{queueMicrotask(()=>child.emit('close',1));return true}
    to.on('data',chunk=>{for(const part of chunk.toString().split('\0').filter(Boolean)){
     const c=JSON.parse(part);commands.push(c.method)
     const result=c.method==='Target.getTargets'?{targetInfos:urls.map((url,i)=>({type:'page',url,targetId:String(i)}))}:{}
     from.write(JSON.stringify({id:c.id,result})+'\0')
     if(c.method==='Browser.close')setImmediate(()=>{from.end();child.emit('close',0)})
    }});return child
   }
   assert.equal(await runManagedBrowser({browser:'/fixture/chromium',profile,headless:true,expectedUid:'12345',input:new PassThrough(),output:new PassThrough(),spawnImpl:fakeSpawn,emit:r=>rows.push(r)}),1)
   assert.deepEqual(commands,['Target.getTargets','Browser.close'])
   assert.deepEqual(rows[0],{kind:'managed-startup-pages',count:urls.length,pageKinds:urls.map(url=>url===doc?'official':url===''||url==='about:blank'?'blank':'other')})
   assert.deepEqual(rows.at(-1),{kind:'managed-browser-exited',reason:'unexpected-browser-page'})
   assert.doesNotMatch(JSON.stringify(rows),/example|DO_NOT_LOG/);assert.ok(!existsSync(join(profile,'.dafeiyu-receive.lock')))
  }
 }finally{rmSync(root,{recursive:true,force:true})}
})


test('restored official page is never attached if closing the extra blank fails or the page list changes',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-managed-normalize-')),profile=join(root,'profile')
 try{
  acquireProfile(profile,{allowCreate:true})()
  for(const outcome of ['refused','still-present','new-page']){
   const rows=[],commands=[]
   const fakeSpawn=()=>{
    const child=new EventEmitter(),to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,null,to,from];child.kill=()=>{queueMicrotask(()=>child.emit('close',1));return true}
    let reads=0
    const initial=[{type:'page',url:doc,targetId:'official'},{type:'page',url:'about:blank',targetId:'blank'}]
    to.on('data',chunk=>{for(const part of chunk.toString().split('\0').filter(Boolean)){
     const c=JSON.parse(part);commands.push(c.method);let result={}
     if(c.method==='Target.getTargets')result={targetInfos:++reads===1||outcome==='still-present'?initial:[initial[0],{type:'page',url:'https://example.invalid/',targetId:'new'}]}
     if(c.method==='Target.closeTarget'){assert.equal(c.params.targetId,'blank');result={success:outcome!=='refused'}}
     from.write(JSON.stringify({id:c.id,result})+'\0')
     if(c.method==='Browser.close')setImmediate(()=>{from.end();child.emit('close',0)})
    }});return child
   }
   assert.equal(await runManagedBrowser({browser:'/fixture/chromium',profile,headless:true,expectedUid:'12345',input:new PassThrough(),output:new PassThrough(),spawnImpl:fakeSpawn,emit:r=>rows.push(r)}),1)
   assert.deepEqual(commands,outcome==='refused'?['Target.getTargets','Target.closeTarget','Browser.close']:['Target.getTargets','Target.closeTarget','Target.getTargets','Browser.close'])
   assert.equal(rows.at(-1).reason,'unexpected-browser-page');assert.ok(!existsSync(join(profile,'.dafeiyu-receive.lock')))
  }
 }finally{rmSync(root,{recursive:true,force:true})}
})


test('startup waits for current document and ignores restored or replaced identity bodies',async()=>{
 const f=receiverFixture({committed:false}),r=f.receiver
 try{
  request(r,'restored',nav);assert.equal(f.calls.length,0)
  commit(r,'first');request(r,'old',nav,200,'first');assert.equal(f.calls.length,1)
  commit(r,'second');f.calls[0].reject(Object.assign(Error('browser-command-refused'),{cdpCode:-32000}));await flush()
  assert.deepEqual(f.stops,[]);request(r,'late',nav,200,'first');assert.equal(f.calls.length,1)
  request(r,'current',nav,200,'second');f.answer(1,{code:0,data:{mid:12345,isLogin:true}});await flush();assert.equal(r.status().identity,'verified')
  request(r,'dm',dm,200,'second');commit(r,'third');f.answer(2,{code:0,data:{follow_unread:9,unfollow_unread:0,dustbin_unread:0}});await flush()
  assert.equal(r.status().identity,'unverified');assert.equal(r.status().receiveLedger.applied,0)
 }finally{r.close()}
})
test('unavailable current identity response stays fail closed with coarse diagnostics',async()=>{
 const f=receiverFixture(),r=f.receiver
 try{
  request(r,'nav',nav);f.calls[0].reject(Object.assign(Error('browser-command-refused'),{cdpCode:-32000,detail:'DO_NOT_LOG'}));await flush()
  assert.deepEqual(f.stops,['identity-response-unavailable']);assert.ok(f.rows.some(row=>row.kind==='managed-identity-body-unavailable'&&row.reason==='command-refused'&&row.cdpCode===-32000))
  assert.equal(r.status().identity,'unverified');assert.doesNotMatch(JSON.stringify(f.rows),/DO_NOT_LOG/)
 }finally{r.close()}
})


test('verified managed receiver hands only current counter pairs to original lifecycle; login stop is explicit',async()=>{
 const scope={tag:'0123456789abcdef',generation:7},bridge=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation})
 const f=receiverFixture({onReceiveState:bridge.observe}),r=f.receiver
 const connect=id=>{r.event('Network.webSocketCreated',{requestId:id,url:'wss://broadcast.chat.bilibili.com:7826/sub'});r.event('Network.webSocketHandshakeResponseReceived',{requestId:id,response:{status:101}})}
 const receive=id=>r.event('Network.webSocketFrameReceived',{requestId:id,response:{opcode:2,payloadData:'DO_NOT_LOG'}})
 const answerDm=async(id,count)=>{request(r,id,dm);f.answer(f.calls.length-1,{code:0,data:{follow_unread:count,unfollow_unread:0,dustbin_unread:0}});await flush()}
 const answerSocial=async id=>{request(r,id,social);f.answer(f.calls.length-1,{code:0,data:{reply:0,at:0,like:0}});await flush()}
 try{
  connect('first');receive('first');assert.equal(bridge.source(scope).dm.mode,'http')
  request(r,'nav',nav);f.answer(0,{code:0,data:{mid:12345,isLogin:true}});await flush()
  await answerDm('dm',4);assert.equal(bridge.source(scope).dm.mode,'http')
  await answerSocial('social');assert.equal(bridge.source(scope).dm.mode,'push')
  const old=bridge.source(scope);assert.equal(old.dm.snapshot.followUnread,4);assert.equal(bridge.source({...scope,generation:8}),null)
  await answerDm('dm2',5);assert.equal(old.acknowledge(),false);assert.equal(bridge.source(scope).dm.snapshot.followUnread,5)
  assert.equal(bridge.source(scope).acknowledge(),true);receive('first');assert.equal(bridge.source(scope).dm.snapshot,null)
  r.event('Network.webSocketClosed',{requestId:'first'});connect('second');receive('second');assert.equal(bridge.source(scope).dm.mode,'http')
  await answerDm('dm3',6);await answerSocial('social2');assert.equal(bridge.source(scope).dm.mode,'push')
  request(r,'nav2',nav);f.answer(f.calls.length-1,{code:0,data:{isLogin:false}});await flush()
  assert.equal(bridge.status().reloginRequired,true);assert.equal(bridge.source(scope).dm.mode,'blocked');assert.deepEqual(f.stops,['login-required'])
 }finally{r.close();bridge.close()}
})


test('nav business restriction is not presented as a browser rescan requirement',async()=>{
 const states=[],f=receiverFixture({onReceiveState:s=>states.push(s)})
 try{request(f.receiver,'nav-denied',nav);f.answer(0,{code:-509});await flush();assert.deepEqual(f.stops,['platform-refused']);assert.equal(states.at(-1).reloginRequired,false)}finally{f.receiver.close()}
})


test('lightweight experiment intercepts only display resources and counts traffic without URLs or bodies',async()=>{
 const calls=[],errors=[],traffic=createBrowserTrafficSummary({lightweight:true,call:async(method,params)=>{calls.push({method,params})},onFailure:r=>errors.push(r)})
 assert.equal(await traffic.enable(),true)
 assert.deepEqual(calls[0].params.patterns.map(p=>p.resourceType),['Image','Media','Font'])
 for(const [id,resourceType,url,method] of [
  ['img','Image','https://i.example.invalid/avatar?secret=DO_NOT_LOG','GET'],['font','Font','https://i.example.invalid/font','GET'],['media','Media','https://i.example.invalid/video','GET'],
  ['dm','XHR',dm,'GET'],['social','Fetch',social,'GET'],['nav','Image',nav,'GET'],['api','Image','https://api.vc.bilibili.com/other','GET'],['post','Image','https://i.example.invalid/other','POST'],['ws','WebSocket','wss://broadcast.chat.bilibili.com:7826/sub','GET'],['script','Script','https://i.example.invalid/main.js','GET']]){
  traffic.event('Network.requestWillBeSent',{type:resourceType,request:{url,method}})
  traffic.event('Fetch.requestPaused',{requestId:id,resourceType,request:{url,method,headers:{Cookie:'DO_NOT_LOG'}}})
 }
 traffic.event('Network.requestWillBeSent',{type:'XHR',request:{url:'https://api.vc.bilibili.com/session_svr/v1/session_svr/ack_sessions'}})
 traffic.event('Network.loadingFinished',{encodedDataLength:123});traffic.event('Network.loadingFailed',{})
 await flush();assert.deepEqual(calls.filter(c=>c.method==='Fetch.failRequest').map(c=>c.params.requestId),['img','font','media']);assert.equal(calls.filter(c=>c.method==='Fetch.continueRequest').length,7)
 const status=traffic.status();assert.deepEqual(status.blocked,{Image:1,Font:1,Media:1});assert.equal(status.endpoints.ack_sessions,1);assert.equal(status.endpoints.nav,1);assert.equal(status.transferredBytes,123);assert.doesNotMatch(JSON.stringify(status),/DO_NOT_LOG|example.invalid/);assert.deepEqual(errors,[])
 traffic.close();traffic.event('Fetch.requestPaused',{requestId:'late'});await flush();assert.equal(calls.length,11)
})

test('ordinary mode never intercepts; interception command failure is reported without false success',async()=>{
 const calls=[],errors=[],normal=createBrowserTrafficSummary({call:async(...args)=>calls.push(args)})
 assert.equal(await normal.enable(),false);normal.event('Fetch.requestPaused',{requestId:'img',resourceType:'Image'});await flush();assert.equal(calls.length,0)
 const light=createBrowserTrafficSummary({lightweight:true,call:async(method)=>{if(method==='Fetch.failRequest')throw Error('DO_NOT_LOG')},onFailure:r=>errors.push(r)})
 await light.enable();light.event('Fetch.requestPaused',{requestId:'img',resourceType:'Image',request:{url:'https://i.example.invalid/avatar',method:'GET'}});await flush();assert.deepEqual(errors,['browser-resource-control-failed']);assert.deepEqual(light.status().blocked,{})
})

test('host-owned abort stops a browser without stdin or global signal handlers and releases the profile',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-managed-host-')),profile=join(root,'profile'),rows=[],calls=[],controller=new AbortController()
 try{
  acquireProfile(profile,{allowCreate:true})()
  const sigint=process.listenerCount('SIGINT'),sigterm=process.listenerCount('SIGTERM')
  const spawnImpl=()=>{
   const child=new EventEmitter(),to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,null,to,from];child.kill=()=>{queueMicrotask(()=>child.emit('close',1));return true}
   const send=o=>from.write(JSON.stringify(o)+'\0');const event=(method,params)=>send({sessionId:'s',method,params})
   to.on('data',chunk=>{for(const part of chunk.toString().split('\0').filter(Boolean)){
    const c=JSON.parse(part);calls.push(c.method)
    const result=c.method==='Target.getTargets'?{targetInfos:[{type:'page',url:'about:blank',targetId:'p'}]}:c.method==='Target.attachToTarget'?{sessionId:'s'}:c.method==='Network.getResponseBody'?{body:JSON.stringify(c.params.requestId==='nav'?{code:0,data:{mid:12345,isLogin:true}}:c.params.requestId==='dm'?{code:0,data:{follow_unread:4,unfollow_unread:0,dustbin_unread:0}}:{code:0,data:{reply:0,at:0,like:0}})}:{}
    send({id:c.id,result})
    if(c.method==='Page.navigate')setImmediate(()=>{commit({event});request({event},'nav',nav);setImmediate(()=>{event('Network.webSocketCreated',{requestId:'ws',url:'wss://broadcast.chat.bilibili.com:7826/sub'});event('Network.webSocketHandshakeResponseReceived',{requestId:'ws',response:{status:101}});event('Network.webSocketFrameReceived',{requestId:'ws',response:{opcode:2,payloadData:'DO_NOT_LOG'}});request({event},'dm',dm);request({event},'social',social);event('Fetch.requestPaused',{requestId:'img',resourceType:'Image',request:{url:'https://i.example.invalid/avatar',method:'GET'}})})})
    if(c.method==='Browser.close')setImmediate(()=>{from.end();child.emit('close',0)})
   }});return child
  }
  const scope={tag:'host-test',generation:1},bridge=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation})
  const code=await runManagedBrowser({browser:'/fixture/chromium',profile,headless:true,expectedUid:'12345',input:null,signal:controller.signal,lightweight:true,spawnImpl,emit:r=>rows.push(r),onReceiveState:state=>{bridge.observe(state);if(bridge.source(scope)?.dm.mode==='push'){assert.equal(state.snapshot.dm.followUnread,4);assert.equal(state.traffic.lightweight,true);assert.equal(process.listenerCount('SIGINT'),sigint);assert.equal(process.listenerCount('SIGTERM'),sigterm);setImmediate(()=>controller.abort())}}})
  assert.equal(code,0);assert.equal(bridge.source(scope).dm.mode,'http');assert.equal(rows.at(-1).reason,'operator-stop');assert.ok(calls.indexOf('Fetch.enable')<calls.indexOf('Page.navigate'));assert.ok(calls.includes('Fetch.failRequest'));assert.ok(!existsSync(join(profile,'.dafeiyu-receive.lock')));assert.doesNotMatch(JSON.stringify(rows),/DO_NOT_LOG|12345/)
  assert.equal(await runManagedBrowser({headless:true,expectedUid:'12345',input:null,signal:controller.signal,spawnImpl:()=>{throw Error('unexpected spawn')}}),0)
  await assert.rejects(runManagedBrowser({headless:true,expectedUid:'12345',input:null}),/managed-stop-signal-required/)
 }finally{rmSync(root,{recursive:true,force:true})}
})

function qrFixture(){
 const states=[],stops=[],calls=[],diagnostics=[],observer=createBrowserQrObserver({call:(method,params)=>new Promise(resolve=>calls.push({method,params,resolve})),onState:s=>states.push(s),onDiagnostic:d=>diagnostics.push(d),stop:r=>stops.push(r)})
 const generate='https://passport.bilibili.com/x/passport-login/web/qrcode/generate',poll=key=>'https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key='+key
 const send=(id,url,status=200,loader='current',documentURL=browserQrLoginPage)=>{
  observer.event('Network.requestWillBeSent',{requestId:id,frameId:'main',loaderId:loader,documentURL,request:{url,method:'GET'}});observer.event('Network.responseReceived',{requestId:id,response:{url,status}});observer.event('Network.loadingFinished',{requestId:id})
 }
 const page=(url=browserQrLoginPage,loader='current')=>observer.event('Page.frameNavigated',{frame:{id:'main',loaderId:loader,url}})
 const answer=(i,body)=>calls[i].resolve({body:JSON.stringify(body)})
 const qr=key=>({code:0,data:{qrcode_key:key,url:'https://passport.bilibili.com/h5-app/passport/login/scan?qrcode_key='+key}})
 return {observer,states,stops,calls,diagnostics,send,page,answer,generate,poll,qr}
}
test('official QR observation accepts only current document and current challenge; does not replay requests',async()=>{
 const f=qrFixture();f.page();f.send('old',f.generate,200,'old');f.send('external',f.generate,200,'current','https://outside.invalid/');assert.equal(f.calls.length,0)
 f.send('g',f.generate);await flush();f.answer(0,f.qr('first'));await flush();assert.equal(f.states.at(-1).phase,'qr-waiting')
 f.send('g2',f.generate);await flush();f.answer(1,f.qr('second'));await flush();f.send('stale',f.poll('first'));await flush();f.answer(2,{code:0,data:{code:0}});await flush();assert.deepEqual(f.stops,[])
 f.send('scan',f.poll('second'));await flush();f.answer(3,{code:0,data:{code:86090}});await flush();assert.deepEqual(f.states.at(-1),{phase:'qr-scanned'})
 f.send('confirmed',f.poll('second'));await flush();f.answer(4,{code:0,data:{code:0,refresh_token:'NEVER_EXPORT'}});await flush();assert.deepEqual(f.stops,['qr-confirmed']);assert.deepEqual(f.states.at(-1),{phase:'qr-confirmed'});assert.ok(f.calls.every(c=>c.method==='Network.getResponseBody'));assert.doesNotMatch(JSON.stringify(f.states),/NEVER_EXPORT/);f.observer.close()
})
test('QR rejection, expiration, bad URL, and stale body remain isolated',async()=>{
 for(const [response,reason] of [[{code:0,data:{code:86038}},'qr-expired'],[{code:-509},'platform-refused']]){const f=qrFixture();f.page();f.send('g',f.generate);await flush();f.answer(0,f.qr('first'));await flush();f.send('p',f.poll('first'));await flush();f.answer(1,response);await flush();assert.deepEqual(f.stops,[reason]);f.observer.close()}
 const f=qrFixture();f.page();f.send('bad',f.generate);await flush();f.answer(0,{code:0,data:{url:'https://outside.invalid/?qrcode_key=first',qrcode_key:'first'}});await flush();assert.equal(f.states.at(-1).phase,'opening-qr');f.send('stale',f.generate);await flush();f.page(browserQrLoginPage,'new');f.answer(1,f.qr('old'));await flush();assert.equal(f.states.at(-1).phase,'opening-qr');f.send('denied',f.generate,429,'new');assert.deepEqual(f.stops,['platform-refused']);f.observer.close()
})

test('new official H5 QR URL is accepted only for the current challenge; unrelated paths and origins are rejected',async()=>{
 const f=qrFixture();f.page();const key='synthetic-private-key';const official='https://account.bilibili.com/h5/account-h5/auth/scan-web';
 for(const [i,url] of ['https://account.bilibili.com/other?qrcode_key='+key,official+'?qrcode_key=wrong','https://account.bilibili.com.evil.invalid/h5/account-h5/auth/scan-web?qrcode_key='+key].entries()){
  f.send('bad'+i,f.generate);await flush();f.answer(i,{code:0,data:{qrcode_key:key,url}});await flush();assert.equal(f.states.at(-1).phase,'opening-qr');assert.equal(f.diagnostics.at(-1),'generate-invalid')
 }
 const url=official+'?navhide=1&callback=close&qrcode_key='+key+'&from=main-fe-header';f.send('new',f.generate);await flush();f.answer(3,{code:0,data:{qrcode_key:key,url}});await flush();assert.deepEqual(f.states.at(-1),{phase:'qr-waiting',url});assert.equal(f.diagnostics.at(-1),'generate-ready');assert.doesNotMatch(JSON.stringify(f.diagnostics),/synthetic-private-key/);
 f.send('confirmed',f.poll(key));await flush();f.answer(4,{code:0,data:{code:0}});await flush();assert.deepEqual(f.stops,['qr-confirmed']);f.observer.close()
})

test('QR preparation distinguishes absent request, pending, invalid body and valid challenge without leaking it',async()=>{
 const f=qrFixture();f.page();assert.equal(f.diagnostics.at(-1),'no-generate');f.send('g',f.generate);await flush();assert.equal(f.diagnostics.at(-1),'generate-pending');f.answer(0,{code:0,data:{}});await flush();assert.equal(f.diagnostics.at(-1),'generate-invalid');f.send('g2',f.generate);await flush();f.answer(1,f.qr('synthetic-secret'));await flush();assert.equal(f.diagnostics.at(-1),'generate-ready');assert.doesNotMatch(JSON.stringify(f.diagnostics),/synthetic-secret/);f.observer.close()
})

test('headless QR mode traverses native pipe, confirms current challenge, releases profile and never logs URL', {timeout:10000}, async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-managed-qr-')),profile=join(root,'profile'),rows=[],states=[],commands=[]
 const key='synthetic-private-challenge',generate='https://passport.bilibili.com/x/passport-login/web/qrcode/generate',poll='https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key='+key
 const controller=new AbortController()
 function fakeSpawn(_exe,args){
  assert.ok(args.includes('--headless=new'));assert.ok(args.includes('--no-startup-window'));const child=new EventEmitter(),to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,null,to,from];child.kill=()=>{queueMicrotask(()=>child.emit('close',1));return true}
  const send=o=>from.write(JSON.stringify(o)+'\0'),event=(method,params)=>send({sessionId:'s',method,params})
  function requestQr(id,url){event('Network.requestWillBeSent',{requestId:id,frameId:'main',loaderId:'qr',documentURL:browserQrLoginPage,request:{url,method:'GET'}});event('Network.responseReceived',{requestId:id,response:{url,status:200}});event('Network.loadingFinished',{requestId:id})}
  to.on('data',chunk=>{for(const part of chunk.toString().split('\0').filter(Boolean)){
   const c=JSON.parse(part);commands.push(c.method);let result={}
   if(c.method==='Target.getTargets')result={targetInfos:[]}
   if(c.method==='Target.createTarget')result={targetId:'p'}
   if(c.method==='Target.attachToTarget')result={sessionId:'s'}
   if(c.method==='Network.getResponseBody')result={body:JSON.stringify(c.params.requestId==='g'?{code:0,data:{qrcode_key:key,url:'https://passport.bilibili.com/h5-app/passport/login/scan?qrcode_key='+key}}:{code:0,data:{code:0,refresh_token:'NEVER_EXPORT'}})}
   send({id:c.id,result})
   if(c.method==='Page.navigate'){assert.equal(c.params.url,browserQrLoginPage);setImmediate(()=>{commit({event},'qr',browserQrLoginPage);requestQr('g',generate)})}
   if(c.method==='Network.getResponseBody'&&c.params.requestId==='g')setImmediate(()=>requestQr('p',poll))
   if(c.method==='Browser.close')setImmediate(()=>{from.end();child.emit('close',0)})
  }})
  return child
 }
 try{
  assert.equal(await runManagedBrowser({browser:'/fixture/chromium',profile,headless:true,loginQr:true,resetLogin:true,expectedUid:'12345',input:null,signal:controller.signal,spawnImpl:fakeSpawn,emit:r=>rows.push(r),onLoginState:s=>states.push(s)}),0)
  assert.deepEqual(states.map(s=>s.phase),['opening-qr','qr-waiting','qr-confirmed']);assert.equal(rows.at(-1).reason,'qr-confirmed');assert.ok(!existsSync(join(profile,'.dafeiyu-receive.lock')));assert.doesNotMatch(JSON.stringify(rows),/synthetic-private-challenge|NEVER_EXPORT/)
  assert.ok(commands.every(c=>['Target.getTargets','Target.createTarget','Target.attachToTarget','Page.enable','Network.enable','Network.clearBrowserCookies','Storage.clearDataForOrigin','Network.clearBrowserCache','Page.navigate','Network.getResponseBody','Browser.close'].includes(c)));assert.ok(commands.indexOf('Network.clearBrowserCookies')>=0&&commands.indexOf('Network.clearBrowserCookies')<commands.indexOf('Page.navigate'));assert.equal(commands.filter(c=>c==='Storage.clearDataForOrigin').length,3);assert.ok(commands.indexOf('Network.clearBrowserCache')<commands.indexOf('Page.navigate'))
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('official post-challenge redirect requires identity verification, external redirect never proves login',async()=>{
 for(const [url,expected] of [['https://www.bilibili.com/','qr-redirect-verify'],['https://outside.invalid/','qr-page-left-login']]){const f=qrFixture();f.page();f.send('g',f.generate);await flush();f.answer(0,f.qr('first'));await flush();f.page(url,'next');assert.deepEqual(f.stops,[expected]);f.observer.close()}
})

test('budgeted host verification opens no startup page, enables request gate before official navigation and releases the in-flight read',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-managed-budget-')),profile=join(root,'profile'),commands=[],rows=[],tokens=[];let release
 const controller=new AbortController(),readBudget={acquire:kind=>tokens.push(kind),schedule:async(_kind,task)=>{try{return await task()}finally{release=true}}}
 function fakeSpawn(_exe,args){
  assert.ok(args.includes('--no-startup-window'));assert.ok(!args.includes('about:blank'))
  const child=new EventEmitter(),to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,null,to,from];child.kill=()=>{queueMicrotask(()=>child.emit('close',1));return true}
  const send=o=>from.write(JSON.stringify(o)+'\0'),event=(method,params)=>send({sessionId:'s',method,params})
  to.on('data',chunk=>{for(const part of chunk.toString().split('\0').filter(Boolean)){
   const c=JSON.parse(part);commands.push(c.method);let result={}
   if(c.method==='Target.getTargets')result={targetInfos:[]}
   if(c.method==='Target.createTarget'){assert.equal(c.params.url,'about:blank');result={targetId:'blank'}}
   if(c.method==='Target.attachToTarget')result={sessionId:'s'}
   if(c.method==='Network.getResponseBody')result={body:JSON.stringify(c.params.requestId==='nav'?{code:0,data:{mid:12345,isLogin:true}}:{code:0,data:{follow_unread:4,unfollow_unread:0,dustbin_unread:0}})}
   send({id:c.id,result})
   if(c.method==='Page.navigate')setImmediate(()=>{commit({event});request({event},'nav',nav);setImmediate(()=>event('Fetch.requestPaused',{requestId:'f',networkId:'dm',resourceType:'XHR',request:{url:dm,method:'GET'}}))})
   if(c.method==='Fetch.continueRequest')setImmediate(()=>request({event},'dm',dm))
   if(c.method==='Browser.close')setImmediate(()=>{from.end();child.emit('close',0)})
  }})
  return child
 }
 try{
  acquireProfile(profile,{allowCreate:true})();assert.equal(await runManagedBrowser({browser:'/fixture/chromium',profile,headless:true,expectedUid:'12345',input:null,signal:controller.signal,spawnImpl:fakeSpawn,readBudget,isReadCurrent:()=>!controller.signal.aborted,emit:r=>{rows.push(r);if(r.kind==='browser-counter-applied')controller.abort()}}),0)
  assert.ok(commands.indexOf('Fetch.enable')<commands.indexOf('Page.navigate'));assert.deepEqual(tokens,['dm-unread']);assert.ok(rows.some(r=>r.kind==='managed-shared-read-admission-enabled'));assert.equal(commands.filter(c=>c==='Network.getResponseBody').length,2);assert.equal(release,true);assert.ok(!existsSync(join(profile,'.dafeiyu-receive.lock')))
 }finally{rmSync(root,{recursive:true,force:true})}
})
