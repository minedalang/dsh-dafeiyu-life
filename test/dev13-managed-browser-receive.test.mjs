import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {runInNewContext} from 'node:vm'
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
test('unexpected pipe close or writable finish settles pending CDP calls exactly once',async()=>{
 for(const end of [(_in,out)=>out.destroy(),(input)=>input.destroy(),(_in,out)=>{out.resume();out.end()}]){
  const input=new PassThrough(),output=new PassThrough();let lost=0
  const client=createPipeClient(input,output,{onLost:()=>lost++})
  const first=client.call('Page.enable'),second=client.call('Network.enable')
  const settled=Promise.all([assert.rejects(first,/pipe-closed/),assert.rejects(second,/pipe-closed/)])
  end(input,output);await settled;client.stop();input.destroy();output.destroy();await flush()
  assert.equal(lost,1);await assert.rejects(client.call('Browser.getVersion'),/pipe-closed/)
 }
})
test('verified browser UID gates ledger; actual handshakes, received frames, counters and disconnect are projected without secrets',async()=>{
 const f=receiverFixture(),r=f.receiver
 try{
  request(r,'early',dm);assert.equal(f.calls.length,0)
  r.event('Network.webSocketCreated',{requestId:'socket',url:'wss://broadcast.chat.bilibili.com:7826/sub'})
  assert.equal(r.status().connection,'connecting')
  r.event('Network.webSocketHandshakeResponseReceived',{requestId:'socket',response:{status:101,headers:{Cookie:'DO_NOT_LOG'}}})
  r.event('Network.webSocketFrameReceived',{requestId:'socket',response:{opcode:2,payloadData:'DO_NOT_LOG'}})
  assert.equal(r.status().connection,'receiving');assert.ok(r.status().lastReceivedAt);assert.equal(r.status().receivedFrames,0)
  request(r,'nav',nav);f.answer(0,{code:0,data:{mid:12345,isLogin:true,uname:'DO_NOT_LOG'}});await flush();assert.equal(r.status().identity,'verified')
  r.event('Network.webSocketFrameReceived',{requestId:'socket',response:{opcode:2,payloadData:'DO_NOT_LOG'}});assert.equal(r.status().receivedFrames,1)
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
  launches.push(args);assert.deepEqual(options.stdio,['ignore','ignore','pipe','pipe','pipe'])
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


test('receive diagnostics agree with handoff, do not treat handshake or partial baseline as scheduler push, and clear on stop',async()=>{
 const scope={tag:'0123456789abcdef',generation:1},bridge=createBrowserNotificationHandoff({accountTag:scope.tag,generation:1})
 const f=receiverFixture({onReceiveState:bridge.observe}),r=f.receiver
 try{
  request(r,'nav',nav);f.answer(0,{code:0,data:{mid:12345,isLogin:true}});await flush()
  r.event('Network.webSocketCreated',{requestId:'socket',url:'wss://broadcast.chat.bilibili.com/sub'})
  r.event('Network.webSocketHandshakeResponseReceived',{requestId:'socket',response:{status:101}})
  assert.equal(r.status().connection,'handshake-confirmed');assert.equal(bridge.status().lastReceivedAt,null);assert.equal(bridge.source(scope).dm.mode,'http')
  r.event('Network.webSocketFrameReceived',{requestId:'socket',response:{opcode:2,payloadData:'DO_NOT_LOG'}})
  assert.equal(r.status().connection,'receiving');assert.equal(bridge.status().connection,'receiving');assert.equal(bridge.status().lastReceivedAt,r.status().lastReceivedAt);assert.ok(bridge.status().verifiedAt)
  request(r,'dm',dm);f.answer(1,{code:0,data:{follow_unread:3,unfollow_unread:0,dustbin_unread:0}});await flush()
  assert.equal(bridge.status().dmBaseline,true);assert.equal(bridge.status().socialBaseline,false);assert.equal(bridge.source(scope).dm.mode,'http')
  request(r,'social',social);f.answer(2,{code:0,data:{reply:0,at:0,like:0}});await flush()
  assert.equal(bridge.status().socialBaseline,true);assert.equal(bridge.source(scope).dm.mode,'push');assert.equal(bridge.source(scope).catchUp,true)
  r.fail('platform-refused');assert.equal(r.status().connection,'not-observed');assert.equal(bridge.status().connection,'not-observed');assert.equal(bridge.status().lastReceivedAt,null);assert.equal(bridge.status().verifiedAt,null);assert.equal(bridge.status().dmBaseline,false);assert.equal(bridge.source(scope).dm.mode,'blocked')
  bridge.close();assert.equal(bridge.status().stopReason,'platform-refused');assert.equal(bridge.status().transport.mode,'blocked');assert.doesNotMatch(JSON.stringify(bridge.status()),/DO_NOT_LOG|12345/)
 }finally{r.close();bridge.close()}
})

test('closing the handoff itself cannot leave stale online or verified diagnostics',()=>{
 const scope={tag:'0123456789abcdef',generation:2},bridge=createBrowserNotificationHandoff({accountTag:scope.tag,generation:2})
 bridge.observe({identity:'verified',connection:'receiving',generation:1,counterRevision:2,verifiedAt:1,lastReceivedAt:2,snapshot:{dm:{followUnread:3},social:{replyCount:1}}})
 assert.equal(bridge.status().transport.mode,'push');bridge.close();assert.equal(bridge.status().connection,'not-observed');assert.equal(bridge.status().identity,'unverified');assert.equal(bridge.status().lastReceivedAt,null);assert.equal(bridge.source(scope),null)
})

test('verified counter updates retain real changes even when counts fall before a tick, without replaying the other lane',async()=>{
 const scope={tag:'0123456789abcdef',generation:1},bridge=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation})
 const f=receiverFixture({onReceiveState:bridge.observe}),r=f.receiver
 const dmBody=n=>({code:0,data:{follow_unread:n,unfollow_unread:0,dustbin_unread:0}})
 const socialBody=(reply,at)=>({code:0,data:{reply,at,like:0}})
 const read=async(id,url,body)=>{request(r,id,url);f.answer(f.calls.length-1,body);await flush()}
 const socket=id=>{r.event('Network.webSocketCreated',{requestId:id,url:'wss://broadcast.chat.bilibili.com/sub'});r.event('Network.webSocketHandshakeResponseReceived',{requestId:id,response:{status:101}});r.event('Network.webSocketFrameReceived',{requestId:id,response:{opcode:2,payloadData:'DO_NOT_LOG'}})}
 try{
  await read('nav',nav,{code:0,data:{mid:12345,isLogin:true}});socket('one')
  await read('dm-base',dm,dmBody(0));await read('social-base',social,socialBody(0,0))
  const baseline=bridge.source(scope);assert.equal(baseline.hints,null);assert.equal(baseline.acknowledge(),true)
  await read('dm-up',dm,dmBody(1));const old=bridge.source(scope);assert.equal(old.social.snapshot,null);assert.deepEqual(old.hints,{dm:true})
  await read('dm-down',dm,dmBody(0));assert.equal(old.acknowledge(),false)
  await read('social-up',social,socialBody(1,1));await read('social-down',social,socialBody(0,0))
  const receipt=bridge.source(scope);assert.equal(receipt.dm.snapshot.followUnread,0);assert.equal(receipt.social.snapshot.replyCount,0);assert.deepEqual(receipt.hints,{dm:true,replies:true,mentions:true});assert.equal(receipt.acknowledge(),true)
  r.event('Network.webSocketFrameReceived',{requestId:'one',response:{opcode:2,payloadData:'DO_NOT_LOG'}})
  assert.equal(bridge.source(scope).hints,null);assert.equal(bridge.source(scope).dm.snapshot,null);assert.equal(bridge.source(scope).social.snapshot,null)
  await read('social-only',social,socialBody(0,0));assert.equal(bridge.source(scope).dm.snapshot,null);assert.equal(bridge.source(scope).hints,null)
  r.event('Network.webSocketClosed',{requestId:'one'});assert.equal(bridge.source(scope).social.snapshot,null);assert.equal(bridge.source(scope).dm.mode,'http')
  socket('two');await read('new-dm',dm,dmBody(0));await read('new-social',social,socialBody(0,0));assert.equal(bridge.source(scope).hints,null);assert.equal(bridge.source(scope).catchUp,true)
 }finally{r.close();bridge.close()}
})

test('unexpected child exit cancels a pending CDP startup command without waiting for timeout or issuing another command',{timeout:3000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-child-exit-')),profile=join(root,'profile'),controller=new AbortController(),rows=[],commands=[]
 try{
  acquireProfile(profile,{allowCreate:true})()
  const code=await runManagedBrowser({browser:'/fixture/chromium',profile,headless:true,expectedUid:'12345',input:null,signal:controller.signal,emit:r=>rows.push(r),spawnImpl:()=>{
   const child=new EventEmitter(),to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,null,to,from];child.kill=()=>assert.fail('already exited')
   to.on('data',chunk=>{commands.push(JSON.parse(chunk.toString().split('\0')[0]).method);setImmediate(()=>child.emit('close',1))})
   return child
  }})
  assert.equal(code,1);assert.deepEqual(commands,['Target.getTargets']);assert.equal(rows.at(-1).reason,'browser-exited');assert.equal(existsSync(join(profile,'.dafeiyu-receive.lock')),false)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('real missing browser executable preserves launch failure and releases the dedicated profile',{timeout:3000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-missing-browser-')),profile=join(root,'profile'),controller=new AbortController(),rows=[]
 try{
  acquireProfile(profile,{allowCreate:true})()
  const code=await runManagedBrowser({browser:join(root,'nonexistent-browser'),profile,headless:true,expectedUid:'12345',input:null,signal:controller.signal,emit:r=>rows.push(r)})
  assert.equal(code,1);assert.equal(rows.at(-1).reason,'browser-launch-failed');assert.equal(existsSync(join(profile,'.dafeiyu-receive.lock')),false)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('child exit while waiting for restored document reset releases the profile without waiting for navigation timeout',{timeout:3000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-reset-exit-')),profile=join(root,'profile'),controller=new AbortController(),rows=[],commands=[]
 try{
  acquireProfile(profile,{allowCreate:true})()
  const code=await runManagedBrowser({browser:'/fixture/chromium',profile,headless:true,expectedUid:'12345',input:null,signal:controller.signal,emit:r=>rows.push(r),spawnImpl:()=>{
   const child=new EventEmitter(),to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,null,to,from];child.kill=()=>assert.fail('already exited')
   to.on('data',chunk=>{const c=JSON.parse(chunk.toString().split('\0')[0]);commands.push(c.method)
    const result=c.method==='Target.getTargets'?{targetInfos:[{type:'page',url:doc,targetId:'p'}]}:c.method==='Target.attachToTarget'?{sessionId:'s'}:{}
    from.write(JSON.stringify({id:c.id,result})+'\0')
    if(c.method==='Page.navigate'){assert.equal(c.params.url,'about:blank');setImmediate(()=>child.emit('close',1))}
   });return child
  }})
  assert.equal(code,1);assert.deepEqual(commands,['Target.getTargets','Target.attachToTarget','Page.enable','Page.navigate']);assert.equal(rows.at(-1).reason,'browser-exited');assert.equal(existsSync(join(profile,'.dafeiyu-receive.lock')),false)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('abrupt exit of a receiving browser revokes the handoff and pending receipt before profile release',{timeout:3000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-live-exit-')),profile=join(root,'profile'),controller=new AbortController(),rows=[]
 const scope={tag:'host-test',generation:1},bridge=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation});let receipt,child
 try{
  acquireProfile(profile,{allowCreate:true})()
  const code=await runManagedBrowser({browser:'/fixture/chromium',profile,headless:true,expectedUid:'12345',input:null,signal:controller.signal,emit:r=>rows.push(r),onReceiveState:state=>{
   bridge.observe(state);const source=bridge.source(scope)
   if(source?.dm.mode==='push'&&!receipt){receipt=source;setImmediate(()=>{child.emit('close',1);assert.equal(bridge.source(scope).dm.mode,'http');assert.equal(receipt.acknowledge(),false)})}
  },spawnImpl:()=>{
   child=new EventEmitter();const to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,null,to,from];child.kill=()=>assert.fail('already exited')
   const send=o=>from.write(JSON.stringify(o)+'\0'),event=(method,params)=>send({sessionId:'s',method,params})
   to.on('data',chunk=>{const c=JSON.parse(chunk.toString().split('\0')[0]);const result=c.method==='Target.getTargets'?{targetInfos:[{type:'page',url:'about:blank',targetId:'p'}]}:c.method==='Target.attachToTarget'?{sessionId:'s'}:c.method==='Network.getResponseBody'?{body:JSON.stringify(c.params.requestId==='nav'?{code:0,data:{mid:12345,isLogin:true}}:c.params.requestId==='dm'?{code:0,data:{follow_unread:1,unfollow_unread:0,dustbin_unread:0}}:{code:0,data:{reply:0,at:0,like:0}})}:{}
    send({id:c.id,result});if(c.method==='Page.navigate')setImmediate(()=>{commit({event});request({event},'nav',nav);setImmediate(()=>{event('Network.webSocketCreated',{requestId:'ws',url:'wss://broadcast.chat.bilibili.com:7826/sub'});event('Network.webSocketHandshakeResponseReceived',{requestId:'ws',response:{status:101}});event('Network.webSocketFrameReceived',{requestId:'ws',response:{opcode:2,payloadData:'DO_NOT_LOG'}});request({event},'dm',dm);request({event},'social',social)})})
   });return child
  }})
  assert.ok(receipt);assert.equal(code,1);assert.equal(rows.at(-1).reason,'browser-exited');assert.equal(bridge.status().connection,'not-observed');assert.equal(existsSync(join(profile,'.dafeiyu-receive.lock')),false)
 }finally{bridge.close();rmSync(root,{recursive:true,force:true})}
})

// A reconnect starts a fresh observation baseline, not a new notification.
test('reconnect and identity revalidation reset the isolated counter baseline and discard late body replies',async()=>{
 const states=[],f=receiverFixture({onReceiveState:s=>states.push(s)}),r=f.receiver
 const connect=id=>{r.event('Network.webSocketCreated',{requestId:id,url:'wss://broadcast.chat.bilibili.com:7826/sub'});r.event('Network.webSocketHandshakeResponseReceived',{requestId:id,response:{status:101}});r.event('Network.webSocketFrameReceived',{requestId:id,response:{opcode:2,payloadData:'DO_NOT_LOG'}})}
 const identity={code:0,data:{mid:12345,isLogin:true}},dmBody=n=>({code:0,data:{follow_unread:n,unfollow_unread:0,dustbin_unread:0}}),socialBody=n=>({code:0,data:{reply:n,at:0,recv_reply:n}})
 const answer=async(id,url,body)=>{request(r,id,url);f.answer(f.calls.length-1,body);await flush()}
 try{
  await answer('nav',nav,identity);connect('old');await answer('dm-1',dm,dmBody(1));await answer('social-1',social,socialBody(1))
  request(r,'late',dm);const late=f.calls.length-1
  r.event('Network.webSocketClosed',{requestId:'old'});assert.equal(r.status().receiveLedger.dm.snapshot,null);assert.equal(r.status().receiveLedger.social.snapshot,null)
  connect('new');f.answer(late,dmBody(99));await flush();assert.equal(states.at(-1).snapshot.dm,null)
  await answer('dm-2',dm,dmBody(4));await answer('social-2',social,socialBody(5));assert.deepEqual(states.at(-1).changeRevisions,{dm:0,replies:0,mentions:0})
  await answer('dm-3',dm,dmBody(6));assert.ok(states.at(-1).changeRevisions.dm>0)
  request(r,'revalidate',nav);assert.equal(r.status().receiveLedger.dm.snapshot,null);f.answer(f.calls.length-1,identity);await flush()
  await answer('dm-4',dm,dmBody(8));assert.equal(states.at(-1).changeRevisions.dm,0);assert.equal(f.stops.length,0)
 }finally{r.close()}
})

test('malformed CDP message closes the existing pipe and rejects all pending commands without throwing out of the data listener',async()=>{
 const input=new PassThrough(),output=new PassThrough();let lost=0
 const client=createPipeClient(input,output,{onLost:()=>lost++})
 try{
  const one=client.call('Page.enable'),two=client.call('Network.enable')
  const settled=Promise.all([assert.rejects(one,/pipe-closed/),assert.rejects(two,/pipe-closed/)])
  assert.doesNotThrow(()=>input.write('null\0'))
  await settled;assert.equal(lost,1);await assert.rejects(client.call('Browser.getVersion'),/pipe-closed/)
 }finally{client.stop();input.destroy();output.destroy()}
})

test('CDP writer failure rejects every pending command and enters existing transport loss path immediately',async()=>{
 for(const failure of ['throw','callback']){
  const input=new PassThrough(),output=new PassThrough();let lost=0,writes=0
  const originalWrite=output.write.bind(output)
  output.write=(data,callback)=>{
   if(++writes===1)return originalWrite(data,callback)
   const error=Error('fixture-write-failure')
   if(failure==='throw')throw error
   queueMicrotask(()=>callback?.(error));return false
  }
  const client=createPipeClient(input,output,{onLost:()=>lost++,timeout:200})
  try{
   const first=client.call('Page.enable'),second=client.call('Network.enable')
   const receipts=await Promise.allSettled([first,second])
   assert.deepEqual(receipts.map(x=>[x.status,x.reason?.message]),[['rejected','browser-pipe-closed'],['rejected','browser-pipe-closed']])
   assert.equal(lost,1);await assert.rejects(client.call('Browser.getVersion'),/pipe-closed/);assert.equal(writes,2)
  }finally{client.stop();input.destroy();output.destroy()}
 }
})

test('socket closed before first received frame cannot lend its counter baseline to a replacement socket',async()=>{
 const scope={tag:'0123456789abcdef',generation:1},bridge=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation})
 const f=receiverFixture({onReceiveState:s=>bridge.observe(s)}),r=f.receiver
 const identity={code:0,data:{mid:12345,isLogin:true}},dmBody=n=>({code:0,data:{follow_unread:n,unfollow_unread:0,dustbin_unread:0}}),socialBody=n=>({code:0,data:{reply:n,at:0,recv_reply:n}})
 const answer=async(id,url,body)=>{request(r,id,url);f.answer(f.calls.length-1,body);await flush()}
 const handshake=id=>{r.event('Network.webSocketCreated',{requestId:id,url:'wss://broadcast.chat.bilibili.com/sub'});r.event('Network.webSocketHandshakeResponseReceived',{requestId:id,response:{status:101}})}
 try{
  await answer('nav',nav,identity);handshake('old');await answer('dm-old',dm,dmBody(1));await answer('social-old',social,socialBody(1));assert.equal(bridge.source(scope).dm.mode,'http')
  request(r,'late',dm);const late=f.calls.length-1
  r.event('Network.webSocketClosed',{requestId:'old'});assert.equal(r.status().receiveLedger.dm.snapshot,null);assert.equal(r.status().receiveLedger.social.snapshot,null)
  handshake('new');r.event('Network.webSocketFrameReceived',{requestId:'new',response:{opcode:2,payloadData:'DO_NOT_LOG'}})
  f.answer(late,dmBody(99));await flush();assert.equal(bridge.source(scope).dm.mode,'http');assert.equal(bridge.source(scope).dm.snapshot,null)
  await answer('dm-new',dm,dmBody(2));assert.equal(bridge.source(scope).dm.mode,'http')
  await answer('social-new',social,socialBody(2));const ready=bridge.source(scope);assert.equal(ready.dm.mode,'push');assert.equal(ready.dm.snapshot.followUnread,2);assert.equal(ready.social.snapshot.replyCount,2);assert.equal(ready.hints,null);assert.equal(ready.catchUp,true);assert.deepEqual(f.stops,[])
 }finally{r.close();bridge.close()}
})

test('closing an unused parallel handshake leaves the currently receiving socket and its baseline intact',async()=>{
 const scope={tag:'0123456789abcdef',generation:1},bridge=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation})
 const f=receiverFixture({onReceiveState:s=>bridge.observe(s)}),r=f.receiver
 const answer=async(id,url,body)=>{request(r,id,url);f.answer(f.calls.length-1,body);await flush()}
 const handshake=id=>{r.event('Network.webSocketCreated',{requestId:id,url:'wss://broadcast.chat.bilibili.com/sub'});r.event('Network.webSocketHandshakeResponseReceived',{requestId:id,response:{status:101}})}
 try{
  await answer('nav',nav,{code:0,data:{mid:12345,isLogin:true}});handshake('active');r.event('Network.webSocketFrameReceived',{requestId:'active',response:{opcode:2}})
  await answer('dm',dm,{code:0,data:{follow_unread:1,unfollow_unread:0,dustbin_unread:0}});await answer('social',social,{code:0,data:{reply:1,at:0,recv_reply:1}})
  assert.equal(bridge.source(scope).acknowledge(),true);handshake('parallel');r.event('Network.webSocketClosed',{requestId:'parallel'})
  assert.equal(r.status().connection,'receiving');assert.equal(r.status().receiveLedger.dm.snapshot.followUnread,1);assert.equal(bridge.source(scope).dm.mode,'push');assert.equal(bridge.source(scope).catchUp,undefined);assert.equal(bridge.source(scope).hints,null)
 }finally{r.close();bridge.close()}
})

test('official parsed event observer projects only coarse hints, binds main context and counts initiated after the hint',async()=>{
 const scope={tag:'0123456789abcdef',generation:1},bridge=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation})
 const emitter=new EventEmitter(),rows=[],calls=[],deferred=new Map(),context={location:{origin:'https://message.bilibili.com'}}
 context.window=context;context.top=context;context.__MESSAGE_NOTIFY__=emitter
 let receiver,binding,oldListener
 const body=(id,value)=>{const done=deferred.get(id);assert.ok(done);done({body:JSON.stringify(value)})}
 receiver=createManagedReceiver({expectedUid:'12345',observeOfficialNotifications:true,onReceiveState:s=>bridge.observe(s),emit:r=>rows.push(r),stop:()=>{},call:async(method,params)=>{
  calls.push(method)
  if(method==='Runtime.addBinding'){binding=params.name;context[binding]=payload=>receiver.event('Runtime.bindingCalled',{name:binding,payload,executionContextId:7});return {}}
  if(method==='Runtime.enable')return {}
  if(method==='Runtime.evaluate'){assert.equal(params.contextId,7);return {result:{value:runInNewContext(params.expression,context)}}}
  assert.equal(method,'Network.getResponseBody');return new Promise(resolve=>deferred.set(params.requestId,resolve))
 }})
 try{
  await receiver.enableOfficialObserver();commit(receiver)
  receiver.event('Runtime.executionContextCreated',{context:{id:8,origin:'https://message.bilibili.com',auxData:{isDefault:true,frameId:'other'}}})
  receiver.event('Runtime.executionContextCreated',{context:{id:7,origin:'https://message.bilibili.com',auxData:{isDefault:true,frameId:'main'}}})
  request(receiver,'nav',nav);body('nav',{code:0,data:{mid:12345,isLogin:true}});await flush();await flush();assert.equal(emitter.listenerCount('data'),1)
  const notify=(payload)=>emitter.emit('data',{payload});const unread={commandMsgs:[{updateTotalUnreadCommand:{}}],instantMsg:{content:'DO_NOT_LOG'}}
  notify(unread);assert.equal(receiver.status().officialUnreadRevision,0)
  receiver.event('Network.webSocketCreated',{requestId:'ws',url:'wss://broadcast.chat.bilibili.com:7826/sub'})
  receiver.event('Network.webSocketHandshakeResponseReceived',{requestId:'ws',response:{status:101}})
  receiver.event('Network.webSocketFrameReceived',{requestId:'ws',response:{opcode:2,payloadData:'DO_NOT_LOG'}})
  request(receiver,'d0',dm);body('d0',{code:0,data:{follow_unread:0,unfollow_unread:0,dustbin_unread:0}});request(receiver,'s0',social);body('s0',{code:0,data:{reply:0,at:0,like:0}});await flush()
  assert.equal(bridge.source(scope).dm.mode,'push');bridge.source(scope).acknowledge()
  request(receiver,'old-dm',dm);notify({commandMsgs:[{unknownCommand:{}}]});assert.equal(bridge.source(scope).refresh,undefined)
  notify(unread);assert.deepEqual(bridge.source(scope).refresh,{dm:1,social:1});assert.equal(bridge.source(scope).hints,null)
  body('old-dm',{code:0,data:{follow_unread:0,unfollow_unread:0,dustbin_unread:0}});await flush();assert.deepEqual(bridge.source(scope).refresh,{dm:1,social:1})
  request(receiver,'new-dm',dm);body('new-dm',{code:0,data:{follow_unread:0,unfollow_unread:0,dustbin_unread:0}});await flush();assert.deepEqual(bridge.source(scope).refresh,{dm:null,social:1})
  notify({notifyInfo:{sessionType:1,talkerId:54321},instantMsg:{content:'DO_NOT_LOG'}});assert.deepEqual(bridge.source(scope).hints,{dm:true});assert.equal(receiver.status().officialDmRevision,1)
  request(receiver,'new-social',social);body('new-social',{code:0,data:{reply:0,at:0,like:0}});await flush();assert.equal(bridge.source(scope).refresh,undefined)
  oldListener=emitter.listeners('data')[0];receiver.event('Network.webSocketClosed',{requestId:'ws'});oldListener({payload:unread});assert.equal(bridge.source(scope).refresh,undefined)
  receiver.event('Network.webSocketCreated',{requestId:'next',url:'wss://broadcast.chat.bilibili.com:7826/sub'});receiver.event('Network.webSocketHandshakeResponseReceived',{requestId:'next',response:{status:101}});receiver.event('Network.webSocketFrameReceived',{requestId:'next',response:{opcode:2,payloadData:'DO_NOT_LOG'}});await flush();await flush()
  assert.equal(emitter.listenerCount('data'),1);oldListener({payload:unread});assert.equal(receiver.status().officialUnreadRevision,0)
  notify(unread);assert.equal(receiver.status().officialUnreadRevision,1);assert.doesNotMatch(JSON.stringify(rows),/DO_NOT_LOG|54321|12345/)
 }finally{receiver.close();bridge.close()}
})


test('official observer context destruction immediately clears the handoff diagnostic and rejects stale events',async()=>{
 const scope={tag:'0123456789abcdef',generation:1},bridge=createBrowserNotificationHandoff({accountTag:scope.tag,generation:1,independentLanes:true})
 const emitter=new EventEmitter(),context={location:{origin:doc.slice(0,-1)}}
 context.window=context;context.top=context;context.__MESSAGE_NOTIFY__=emitter
 let receiver,binding,contextId=7
 receiver=createManagedReceiver({expectedUid:'12345',observeOfficialNotifications:true,onReceiveState:s=>bridge.observe(s),stop:()=>{},emit:()=>{},call:async(method,params)=>{
  if(method==='Runtime.addBinding'){binding=params.name;context[binding]=payload=>receiver.event('Runtime.bindingCalled',{name:binding,payload,executionContextId:contextId});return {}}
  if(method==='Runtime.enable')return {}
  if(method==='Runtime.evaluate')return {result:{value:runInNewContext(params.expression,context)}}
  assert.equal(method,'Network.getResponseBody')
  return {body:JSON.stringify(params.requestId==='nav'?{code:0,data:{mid:12345,isLogin:true}}:{code:0,data:{follow_unread:0,unfollow_unread:0,dustbin_unread:0}})}
 }})
 const createContext=()=>receiver.event('Runtime.executionContextCreated',{context:{id:contextId,origin:context.location.origin,auxData:{isDefault:true,frameId:'main'}}})
 try{
  await receiver.enableOfficialObserver();commit(receiver);createContext();request(receiver,'nav',nav);await flush();await flush()
  receiver.event('Network.webSocketCreated',{requestId:'ws',url:'wss://broadcast.chat.bilibili.com/sub'})
  receiver.event('Network.webSocketHandshakeResponseReceived',{requestId:'ws',response:{status:101}})
  receiver.event('Network.webSocketFrameReceived',{requestId:'ws',response:{opcode:2}})
  request(receiver,'dm',dm);await flush();await flush()
  assert.equal(bridge.status().officialObserverAttached,true);assert.equal(bridge.source(scope).dm.mode,'push')
  assert.equal(bridge.source(scope).acknowledge(),true);assert.equal(bridge.source(scope).catchUp,undefined)
  const stale=emitter.listeners('data')[0]
  receiver.event('Runtime.executionContextDestroyed',{executionContextId:7})
  assert.equal(bridge.status().officialObserverAttached,false);assert.equal(bridge.source(scope).dm.mode,'http')
  stale({payload:{commandMsgs:[{updateTotalUnreadCommand:{}}]}});assert.equal(receiver.status().officialUnreadRevision,0)
  contextId=8;createContext();await flush();await flush()
  assert.equal(bridge.status().officialObserverAttached,true);assert.equal(bridge.source(scope).dm.mode,'push')
  const recovery=bridge.source(scope);assert.equal(recovery.dm.snapshot,null);assert.deepEqual(recovery.catchUpLanes,{dm:true})
  assert.equal(recovery.acknowledge(),true);assert.equal(recovery.acknowledge(),false);assert.equal(bridge.source(scope).catchUp,undefined)
  stale({payload:{commandMsgs:[{updateTotalUnreadCommand:{}}]}});assert.equal(receiver.status().officialUnreadRevision,0)
  emitter.emit('data',{payload:{commandMsgs:[{updateTotalUnreadCommand:{}}]}});assert.equal(receiver.status().officialUnreadRevision,1)
 }finally{receiver.close();bridge.close()}
})

test('Go approved launch flag is shared by visible login and headless receive, scoped to Go ARM64 root',()=>{
 const runtime={platform:'linux',arch:'arm64',uid:0,environment:{DSH_GO_RUNTIME_ROOT:'/fixture/go'}}
 for(const headless of [false,true]){
  const args=browserArgs('/fixture/profile',headless,{runtime,withoutStartupPage:true});assert.ok(args.includes('--no-sandbox'));assert.ok(args.includes('--remote-debugging-pipe'));assert.ok(!args.some(a=>/debugging-port|disable-web-security/.test(a)))
  for(const other of [{platform:'win32'},{arch:'x64'},{uid:1000},{environment:{}}])assert.ok(!browserArgs('/fixture/profile',headless,{runtime:{...runtime,...other}}).includes('--no-sandbox'))
 }
})

test('Chromium startup stderr produces a safe runtime category without leaking process output',{timeout:3000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-browser-stderr-')),profile=join(root,'profile'),controller=new AbortController(),rows=[]
 try{
  acquireProfile(profile,{allowCreate:true})()
  const code=await runManagedBrowser({browser:'/fixture/chromium',profile,headless:true,expectedUid:'12345',input:null,signal:controller.signal,emit:r=>rows.push(r),spawnImpl:()=>{
   const child=new EventEmitter(),err=new PassThrough(),to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,err,to,from];child.kill=()=>assert.fail('already exited')
   to.on('data',()=>setImmediate(()=>{err.write('error while loading shared libraries: /private/local/secret-profile/lib.so');child.emit('close',127)}));return child
  }})
  assert.equal(code,1);assert.deepEqual(rows.at(-2),{kind:'managed-browser-diagnostic',diagnostic:'system-libraries-missing'});assert.doesNotMatch(JSON.stringify(rows),/secret-profile/);assert.equal(existsSync(join(profile,'.dafeiyu-receive.lock')),false)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('legacy PID-only locks and incomplete proof are never recovered by either entry',async()=>{
 const {writeFileSync,readFileSync}=await import('node:fs');const {recoverProfileLock,inspectProfileLocks}=await import('../tools/dev14-browser-profile-recovery.mjs');const {newProfileLock}=await import('../lib/browser-profile-lock-proof.mjs');const root=mkdtempSync(join(tmpdir(),'fish-lock-recovery-')),profile=join(root,'character','12345');
 try{acquireProfile(profile,{allowCreate:true})();const lock=join(profile,'.dafeiyu-receive.lock');writeFileSync(join(profile,'Cookies'),'fixture-cookie');
  const records=['12345\n'];const proof=newProfileLock();if(proof)records.push(JSON.stringify(proof)+'\n');
  for(const raw of records){writeFileSync(lock,raw);assert.equal(inspectProfileLocks(root).length,1);assert.throws(()=>recoverProfileLock({root}),/confirmation/);assert.throws(()=>recoverProfileLock({root,confirmed:true}),/not-proven/);assert.throws(()=>acquireProfile(profile,{recoverStale:true}),/EEXIST/);assert.equal(readFileSync(lock,'utf8'),raw)}
  assert.equal(readFileSync(join(profile,'Cookies'),'utf8'),'fixture-cookie')
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('real Linux lock owner death does not permit recovery while its recorded browser or profile process remains alive',{skip:process.platform!=='linux',timeout:10000},async()=>{
 const {spawn}=await import('node:child_process');const {once}=await import('node:events');const {writeFileSync,readFileSync,readdirSync,symlinkSync,unlinkSync}=await import('node:fs');const {recoverProfileLock}=await import('../tools/dev14-browser-profile-recovery.mjs');const {newProfileLock,readProfileLockEntry}=await import('../lib/browser-profile-lock-proof.mjs');assert.ok(newProfileLock(),'test requires visible kernel process identities');const root=mkdtempSync(join(tmpdir(),'fish-lock-killed-')),profile=join(root,'character','12345');const children=[];
 const start=async(args)=>{const child=spawn(process.execPath,args,{stdio:['ignore','pipe','inherit']});children.push(child);await once(child.stdout,'data');return child};
 const stop=async(child)=>{if(child.exitCode!==null||child.signalCode!==null)return;const exited=once(child,'exit');child.kill('SIGKILL');await exited};
 try{
  const browser=await start(['-e',"console.log('ready');setInterval(()=>{},1000)",'--',`--user-data-dir=${profile}`]);
  const url=new URL('../tools/dev13-managed-browser-receive.mjs',import.meta.url).href;
  const owner=await start(['--input-type=module','-e',`import {acquireProfile} from ${JSON.stringify(url)};const release=acquireProfile(process.argv[1],{allowCreate:true});if(!release.bindBrowser(Number(process.argv[2])))throw Error('proof missing');console.log('locked');setInterval(()=>{},1000)`,profile,String(browser.pid)]);
  const lock=join(profile,'.dafeiyu-receive.lock'),raw=readFileSync(lock,'utf8');writeFileSync(join(profile,'Cookies'),'fixture-cookie');
  assert.equal(readProfileLockEntry(lock).record.browser.pid,browser.pid);assert.throws(()=>acquireProfile(profile,{recoverStale:true}),/EEXIST/);await stop(owner);
  assert.throws(()=>acquireProfile(profile,{recoverStale:true}),/EEXIST/);assert.throws(()=>recoverProfileLock({root,confirmed:true}),/not-proven/);await stop(browser);
  const other=await start(['-e',"console.log('ready');setInterval(()=>{},1000)",'--',`--user-data-dir=${profile}`]);assert.throws(()=>acquireProfile(profile,{recoverStale:true}),/EEXIST/);await stop(other);
  const singleton=join(profile,'SingletonLock');symlinkSync('foreign-host-12345',singleton);assert.throws(()=>acquireProfile(profile,{recoverStale:true}),/EEXIST/);unlinkSync(singleton);
  // Same-kernel proof only. A stale file from another boot or namespace is not enough.
  const original=JSON.parse(raw);writeFileSync(lock,JSON.stringify({...original,namespace:'pid:[1]'})+'\n');assert.throws(()=>acquireProfile(profile,{recoverStale:true}),/EEXIST/);writeFileSync(lock,raw);
  assert.throws(()=>acquireProfile(profile),/EEXIST/);const release=acquireProfile(profile,{recoverStale:true});assert.throws(()=>acquireProfile(profile,{recoverStale:true}),/EEXIST/);
  const backups=readdirSync(profile).filter(n=>n.startsWith('.dafeiyu-receive.lock.recovered-'));assert.equal(backups.length,1);assert.equal(readFileSync(join(profile,backups[0]),'utf8'),raw);assert.equal(readFileSync(join(profile,'Cookies'),'utf8'),'fixture-cookie');release();assert.equal(existsSync(lock),false)
 }finally{for(const child of children)await stop(child);rmSync(root,{recursive:true,force:true})}
})

test('an old profile release cannot remove a replaced lock entry',async()=>{
 const {renameSync,writeFileSync,readFileSync}=await import('node:fs');const root=mkdtempSync(join(tmpdir(),'fish-lock-replaced-')),profile=join(root,'profile');
 try{const release=acquireProfile(profile,{allowCreate:true});const lock=join(profile,'.dafeiyu-receive.lock');renameSync(lock,lock+'.old');writeFileSync(lock,'12345\n');assert.throws(release,/profile-lock-ownership-changed/);assert.equal(readFileSync(lock,'utf8'),'12345\n')}finally{rmSync(root,{recursive:true,force:true})}
})


test('ack polling suppression needs a verified fresh socket frame and current official observer, resets on disconnect, revalidation and stale frames',async()=>{
 let clock=1800000000000,receiver,contextId=7;const emitter=new EventEmitter(),page={location:{origin:'https://message.bilibili.com'},__MESSAGE_NOTIFY__:emitter};page.window=page;page.top=page
 const call=async(method,params)=>{if(method==='Runtime.addBinding'){page[params.name]=payload=>receiver.event('Runtime.bindingCalled',{name:params.name,payload,executionContextId:contextId});return {}}if(method==='Runtime.enable')return {};if(method==='Runtime.evaluate')return {result:{value:runInNewContext(params.expression,page)}};return {body:JSON.stringify({code:0,data:{mid:12345,isLogin:true}})}}
 receiver=createManagedReceiver({expectedUid:'12345',observeOfficialNotifications:true,call,now:()=>clock,emit:()=>{},stop:()=>{}})
 const context=()=>receiver.event('Runtime.executionContextCreated',{context:{id:contextId,origin:page.location.origin,auxData:{isDefault:true,frameId:'main'}}})
 const open=id=>{receiver.event('Network.webSocketCreated',{requestId:id,url:'wss://broadcast.chat.bilibili.com:7826/sub'});receiver.event('Network.webSocketHandshakeResponseReceived',{requestId:id,response:{status:101}})}
 const frame=id=>receiver.event('Network.webSocketFrameReceived',{requestId:id,response:{opcode:2}})
 try{
  await receiver.enableOfficialObserver();commit(receiver);context();open('ws');frame('ws');assert.equal(receiver.canSuppressAckPolling(),false)
  request(receiver,'nav',nav);await flush();await flush();assert.equal(receiver.status().officialObserverAttached,true);assert.equal(receiver.canSuppressAckPolling(),false)
  frame('ws');assert.equal(receiver.canSuppressAckPolling(),true);assert.equal(receiver.status().dmBaseline,false);assert.equal(receiver.status().socialBaseline,false)
  clock+=90001;assert.equal(receiver.canSuppressAckPolling(),false);frame('ws');assert.equal(receiver.canSuppressAckPolling(),true)
  receiver.event('Runtime.executionContextDestroyed',{executionContextId:contextId});assert.equal(receiver.canSuppressAckPolling(),false)
  contextId++;context();await flush();await flush();assert.equal(receiver.canSuppressAckPolling(),true)
  receiver.event('Network.webSocketClosed',{requestId:'ws'});assert.equal(receiver.canSuppressAckPolling(),false)
  open('new');assert.equal(receiver.canSuppressAckPolling(),false);frame('new');await flush();await flush();assert.equal(receiver.canSuppressAckPolling(),true)
  request(receiver,'nav2',nav);await flush();await flush();assert.equal(receiver.canSuppressAckPolling(),false);frame('new');assert.equal(receiver.canSuppressAckPolling(),true)
  commit(receiver,'other');assert.equal(receiver.canSuppressAckPolling(),false)
 }finally{receiver.close()}
})

// The production CDP wrapper, not just a standalone guard fixture, must wire
// the scoped optional ACK policy before navigation. No live platform calls.
test('production native-pipe receive cancels only steady-state ack GETs and resumes normal admission on disconnect', {timeout:5000}, async()=>{
 const root=mkdtempSync(join(tmpdir(),'dafeiyu-managed-ack-')),profile=join(root,'profile'),controller=new AbortController(),tokens=[],commands=[],rows=[]
 const ack='https://api.vc.bilibili.com/session_svr/v1/session_svr/ack_sessions?begin_ts=0';let stage='initial',next
 const readBudget={acquire:kind=>tokens.push(kind),schedule:async(_kind,task)=>task()}
 function fakeSpawn(){
  const child=new EventEmitter(),to=new PassThrough(),from=new PassThrough();child.stdio=[null,null,null,to,from];child.kill=()=>{queueMicrotask(()=>child.emit('close',1));return true}
  const send=o=>from.write(JSON.stringify(o)+'\0'),event=(method,params)=>send({sessionId:'s',method,params}),pause=id=>event('Fetch.requestPaused',{requestId:'fetch-'+id,networkId:id,request:{url:ack,method:'GET'},resourceType:'XHR'}),frame=id=>event('Network.webSocketFrameReceived',{requestId:id,response:{opcode:2}})
  const open=id=>{event('Network.webSocketCreated',{requestId:id,url:'wss://broadcast.chat.bilibili.com:7826/sub'});event('Network.webSocketHandshakeResponseReceived',{requestId:id,response:{status:101}})}
  next=()=>{if(stage==='initial'){stage='live';pause('steady')}else if(stage==='live'){stage='disconnected';event('Network.webSocketClosed',{requestId:'ws'});pause('recovery')}}
  to.on('data',chunk=>{for(const part of chunk.toString().split('\0').filter(Boolean)){
   const c=JSON.parse(part);commands.push([c.method,c.params]);let result={}
   if(c.method==='Target.getTargets')result={targetInfos:[]};if(c.method==='Target.createTarget')result={targetId:'blank'};if(c.method==='Target.attachToTarget')result={sessionId:'s'}
   if(c.method==='Network.getResponseBody')result={body:JSON.stringify(c.params.requestId==='nav'?{code:0,data:{mid:12345,isLogin:true}}:{code:0,data:{session_list:null}})}
   if(c.method==='Runtime.evaluate')result={result:{value:true}}
   send({id:c.id,result})
   if(c.method==='Page.navigate')setImmediate(()=>{commit({event});event('Runtime.executionContextCreated',{context:{id:7,origin:'https://message.bilibili.com',auxData:{isDefault:true,frameId:'main'}}});pause('initial')})
   if(c.method==='Fetch.continueRequest'&&c.params.requestId==='fetch-initial')setImmediate(()=>{request({event},'initial',ack);request({event},'nav',nav);open('ws')})
   if(c.method==='Runtime.evaluate'&&stage==='initial')setImmediate(()=>frame('ws'))
   if(c.method==='Fetch.failRequest'&&c.params.requestId==='fetch-steady')setImmediate(()=>{frame('ws');setImmediate(()=>next())})
   if(c.method==='Fetch.continueRequest'&&c.params.requestId==='fetch-recovery')setImmediate(()=>{request({event},'recovery',ack);controller.abort()})
   if(c.method==='Browser.close')setImmediate(()=>{from.end();child.emit('close',0)})
  }})
  return child
 }
 const deadline=setTimeout(()=>controller.abort(),2500)
 try{
  acquireProfile(profile,{allowCreate:true})();const result=await runManagedBrowser({browser:'/fixture/chromium',profile,headless:true,expectedUid:'12345',input:null,signal:controller.signal,spawnImpl:fakeSpawn,readBudget,isReadCurrent:()=>!controller.signal.aborted,observeOfficialNotifications:true,emit:r=>rows.push(r),onReceiveState:s=>{
   if(stage==='initial'&&s.identity==='verified'&&s.officialObserverAttached&&s.receivedFrames>0)next()
   if(stage==='live'&&s.traffic.sharedReadAdmission?.byKind?.['browser-ack-sessions']?.suppressedAck===1)rows.push({kind:'test-suppression-observed'})
  }})
  assert.equal(result,0);assert.equal(stage,'disconnected');assert.deepEqual(tokens,['browser-ack-sessions','browser-ack-sessions']);assert.ok(rows.some(r=>r.kind==='test-suppression-observed'));assert.ok(!commands.some(([m])=>m==='Fetch.fulfillRequest'));assert.ok(commands.some(([m,p])=>m==='Fetch.failRequest'&&p.requestId==='fetch-steady'));assert.ok(!existsSync(join(profile,'.dafeiyu-receive.lock')))
 }finally{clearTimeout(deadline);controller.abort();rmSync(root,{recursive:true,force:true})}
})
