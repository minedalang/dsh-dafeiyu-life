import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {mkdtempSync,rmSync,existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {browserArgs,acquireProfile,createPipeClient,createManagedReceiver,runManagedBrowser} from '../tools/dev13-managed-browser-receive.mjs'
const nav='https://api.bilibili.com/x/web-interface/nav',dm='https://api.vc.bilibili.com/session_svr/v1/session_svr/single_unread',social='https://api.vc.bilibili.com/x/im/web/msgfeed/unread',doc='https://message.bilibili.com/'
const flush=()=>new Promise(r=>setImmediate(r))
function commit(receiver,loader='current',url=doc){receiver.event('Page.frameNavigated',{frame:{id:'main',loaderId:loader,url}})}
function request(receiver,id,url,status=200,loader='current'){
 receiver.event('Network.requestWillBeSent',{requestId:id,frameId:'main',loaderId:loader,documentURL:doc,request:{url,method:'GET',headers:{Cookie:'DO_NOT_LOG'}}})
 receiver.event('Network.responseReceived',{requestId:id,response:{url,status}})
 receiver.event('Network.loadingFinished',{requestId:id})
}
function receiverFixture({committed=true}={}){
 const calls=[],rows=[],stops=[]
 const receiver=createManagedReceiver({expectedUid:'12345',call:(method,params)=>new Promise((resolve,reject)=>calls.push({method,params,resolve,reject})),emit:r=>rows.push(r),stop:r=>stops.push(r)})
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
