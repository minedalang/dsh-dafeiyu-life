import {openNotificationSocket} from "../lib/host-network.mjs"
import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHash,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {observeNativeNotification} from '../lib/native-notification-probe.mjs'
import {nativeSocketOptions,runLocalNativeProbe} from '../tools/dev14-native-notification-probe.mjs'
import {reserveDurableInstanceLease} from '../lib/durable-file-lock.mjs'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'

// Independent synthetic messages from the public schema. No real HAR data.
const auth='/bilibili.broadcast.v1.Broadcast/Auth',sub='/bilibili.broadcast.v1.Broadcast/Subscribe',watch='/bilibili.broadcast.message.im.Notify/WatchNotify'
const v=n=>{let x=BigInt(n),a=[];while(x>127n){a.push(Number(x&127n)|128);x>>=7n}a.push(Number(x));return Buffer.from(a)}
const n=(k,x)=>Buffer.concat([v(k*8),v(x)])
const b=(k,x)=>{x=Buffer.from(x);return Buffer.concat([v(k*8+2),v(x.length),x])}
const cat=(...x)=>Buffer.concat(x)
const reply=(path,seq,type,body=Buffer.alloc(0),code=0)=>cat(b(1,cat(n(2,seq),...(code?[b(4,n(1,code))]:[]))),b(2,path),b(3,cat(b(1,'type.googleapis.com/'+type),b(2,body))))
const notice=(uid='999',cmd=1)=>reply(watch,5,'bilibili.broadcast.message.im.NotifyRsp',cat(n(1,uid),n(2,cmd),b(3,b(3,cat(n(2,200),n(3,1))))))
const cred={sessdata:'synthetic-session',bili_jct:'synthetic-csrf',buvid3:'synthetic-device',dedeuserid:'999'}
const steps=(kind='ok')=>[reply(auth,1,'bilibili.broadcast.v1.AuthResp',Buffer.alloc(0),kind==='reject'?509:0),reply(sub,2,'google.protobuf.Empty'),notice(kind==='wrong'?'998':'999',kind==='kick'?2:1)]
class Socket extends EventTarget{
  protocol='proto';readyState=0;sent=[]
  constructor(kind='ok'){super();this.kind=kind;queueMicrotask(()=>{this.readyState=1;this.dispatchEvent(new Event('open'))})}
  send(data){this.sent.push(Buffer.from(data));let list=steps(this.kind),i=this.sent.length-1;queueMicrotask(()=>{if(this.readyState!==1)return;if(i===0||i===1){this.dispatchEvent(new MessageEvent('message',{data:list[i]}));if(i===1&&this.kind!=='idle')this.dispatchEvent(new MessageEvent('message',{data:list[2]}))}})}
  close(){this.readyState=3;queueMicrotask(()=>this.dispatchEvent(new Event('close')))}
}
for(const [kind,reason,subscribed,success] of [['ok','verified-notification',true,true],['wrong','account-notification-mismatch',true,false],['kick','platform-kick-out',true,false],['reject','platform-rejected',false,false],['idle','no-notification-observed',true,false]])test(`native probe keeps ${kind} distinct`,async()=>{
  const socket=new Socket(kind),result=await observeNativeNotification({socket,expectedUid:'999',timeoutMs:30})
  assert.equal(result.reason,reason);assert.equal(result.subscription,subscribed);assert.equal(result.sameAccountNotification,success);assert.equal(result.closed,true)
  assert.equal(socket.sent.length,subscribed?2:1);assert.equal(JSON.stringify(result).includes('999'),false);assert.equal(JSON.stringify(result).includes('200'),false)
  if(kind==='reject')assert.equal(result.platformCode,509)
})
test('changed identity prevents transport sends',async()=>{
  const socket=new Socket();const result=await observeNativeNotification({socket,expectedUid:'999',isCurrent:()=>false,timeoutMs:50});assert.equal(result.reason,'account-binding-changed');assert.equal(socket.sent.length,0)
})
function fixture(){
  const root=mkdtempSync(join(tmpdir(),'native-probe-')),id=randomUUID();const runtime=join(root,'accounts','999','runtime');mkdirSync(runtime,{recursive:true})
  for(const [name,data] of [['character-identity.json',{version:1,id,createdAt:1}],['account-binding.json',{version:1,characterId:id,activeUid:'999',generation:1,accounts:[{uid:'999'}],reviewRequired:false,restartRequired:false}],['bili_credential.json',cred]])writeFileSync(join(root,name),JSON.stringify(data))
  return {root,runtime,clean(){rmSync(root,{recursive:true,force:true});rmSync(root+'.instance.lock',{force:true})}}
}
const verified=async(url,options)=>{assert.equal(url,'https://api.bilibili.com/x/web-interface/nav');assert.equal(options.redirect,'error');return {ok:true,json:async()=>({code:0,data:{isLogin:true,mid:999}})}}
test('local entry reuses existing account and budget without writing identity or passing unnecessary credentials',async()=>{
  const f=fixture();try{
    const before=readFileSync(join(f.root,'account-binding.json'));let calls=0
    const result=await runLocalNativeProbe({bootRoot:f.root},{fetchImpl:verified,openSocket:(url,options)=>{calls++;assert.equal(url,'wss://broadcast.chat.bilibili.com:7826/sub');assert.deepEqual(options,nativeSocketOptions(cred));assert.equal(JSON.stringify(options).includes('synthetic-csrf'),false);assert.equal(JSON.stringify(options).includes('synthetic-device'),false);return new Socket()}})
    assert.equal(calls,1);assert.equal(result.sameAccountNotification,true);assert.equal(existsSync(f.root+'.instance.lock'),false);assert.deepEqual(readFileSync(join(f.root,'account-binding.json')),before)
    const ledger=JSON.parse(readFileSync(join(f.runtime,'bili-read-budget.json'),'utf8'));assert.deepEqual(ledger.attempts.map(x=>x.kind),['account-nav','notification-ws'])
  }finally{f.clean()}
})
test('active instance and platform cooldown prevent any network',async()=>{
  const f=fixture();try{const lease=reserveDurableInstanceLease(f.root+'.instance.lock');const no=()=>{throw Error('network should not run')};let calls=0;const deps={fetchImpl:()=>{calls++;return no()},openSocket:()=>{calls++;return no()}}
    assert.equal((await runLocalNativeProbe({bootRoot:f.root},deps)).reason,'instance-busy');lease()
    createBiliReadBudget({dataDir:f.runtime,logger:{warn(){}}}).noteError(Error('code=-509'),'dm-list')
    assert.equal((await runLocalNativeProbe({bootRoot:f.root},deps)).reason,'shared-read-protection');assert.equal(calls,0)
  }finally{f.clean()}
})
test('wrong verified account prevents connection; explicit business rejection records existing shared protection',async()=>{
  const f=fixture();try{let calls=0;const result=await runLocalNativeProbe({bootRoot:f.root},{fetchImpl:async()=>({ok:true,json:async()=>({code:0,data:{isLogin:true,mid:998}})}),openSocket:()=>{calls++;return new Socket()}});assert.equal(result.reason,'account-verification-failed');assert.equal(calls,0)
    const denied=await runLocalNativeProbe({bootRoot:f.root},{fetchImpl:verified,openSocket:()=>new Socket('reject')});assert.equal(denied.reason,'platform-rejected');assert.ok(JSON.parse(readFileSync(join(f.runtime,'bili-read-budget.json'),'utf8')).blockedUntil>Date.now())
  }finally{f.clean()}
})
test('real Node WebSocket accepts header options and negotiated proto on loopback',{timeout:5000},async()=>{
  const server=createServer(),sockets=new Set();let received=false
  server.on('upgrade',(req,socket)=>{
    sockets.add(socket);socket.on('error',()=>{});socket.on('close',()=>sockets.delete(socket))
    received=req.headers.cookie==='SESSDATA=synthetic-session; DedeUserID=999'&&req.headers['sec-websocket-protocol']==='proto'
    const hash=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+hash+'\r\nSec-WebSocket-Protocol: proto\r\n\r\n')
    let i=0
    const send=data=>{const head=data.length<126?Buffer.from([0x82,data.length]):Buffer.from([0x82,126,data.length>>8,data.length&255]);socket.write(cat(head,data))}
    // Each probe request is sent only after a prior response. The fixture never
    // reads or records request contents; it observes transport data arrival.
    socket.on('data',data=>{if((data[0]&15)===8){socket.end(Buffer.from([0x88,0]));return}if((data[0]&15)!==2)return;const list=steps();if(i<2){send(list[i++]);if(i===2)send(list[2])}})
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  try{const socket=openNotificationSocket(`ws://127.0.0.1:${server.address().port}/synthetic`,nativeSocketOptions(cred));const r=await observeNativeNotification({socket,expectedUid:'999',timeoutMs:1000});assert.equal(received,true);assert.equal(r.sameAccountNotification,true);assert.equal(r.closed,true)}finally{for(const s of sockets)s.destroy();await new Promise(r=>server.close(r))}
})
test('a denied nav response preserves shared platform protection without attempting WebSocket',async()=>{
  const f=fixture();try{let calls=0;const result=await runLocalNativeProbe({bootRoot:f.root},{fetchImpl:async()=>({ok:true,json:async()=>({code:-509})}),openSocket:()=>{calls++;return new Socket()}});assert.equal(result.reason,'account-verification-failed');assert.equal(calls,0);assert.ok(JSON.parse(readFileSync(join(f.runtime,'bili-read-budget.json'),'utf8')).blockedUntil>Date.now())}finally{f.clean()}
})
test('native WebSocket handshake does not follow redirects carrying session cookie',{timeout:5000},async()=>{
  let reached=0;const other=createServer((req,res)=>{reached++;res.end()});other.on('upgrade',(_req,socket)=>{reached++;socket.destroy()});other.listen(0,'127.0.0.1');await once(other,'listening')
  const server=createServer();server.on('upgrade',(_req,socket)=>socket.end(`HTTP/1.1 302 Found\r\nLocation: ws://127.0.0.1:${other.address().port}/other\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`));server.listen(0,'127.0.0.1');await once(server,'listening')
  try{const socket=openNotificationSocket(`ws://127.0.0.1:${server.address().port}/synthetic`,nativeSocketOptions(cred));const result=await observeNativeNotification({socket,expectedUid:'999',timeoutMs:500});assert.equal(result.transport,false);assert.equal(result.sameAccountNotification,false);assert.equal(reached,0)}finally{await Promise.all([new Promise(r=>server.close(r)),new Promise(r=>other.close(r))])}
})

// Deliberately retain all verification gates while explaining an idle result.
test('idle probe reports heartbeat, ignored notifications and other traffic without exposing any data',async()=>{
  const socket=new Socket('idle');const beat='/bilibili.broadcast.v1.Broadcast/Heartbeat'
  const transmit=socket.send.bind(socket);socket.send=data=>{
    transmit(data)
    if(socket.sent.length===2)queueMicrotask(()=>{
      for(const msg of [cat(b(1,cat(n(2,3),n(3,1))),b(2,'/synthetic-private-path'),b(3,cat(b(1,'synthetic-private-type'),b(2,'private-content')))),reply(watch,4,'bilibili.broadcast.message.im.NotifyRsp',cat(n(1,999),n(2,1),n(4,2))),reply(watch,5,'bilibili.broadcast.message.im.NotifyRsp',cat(n(1,999),n(2,1))),reply(watch,6,'bilibili.broadcast.message.im.NotifyRsp',cat(n(1,999),n(2,0)))])socket.dispatchEvent(new MessageEvent('message',{data:msg}))
    })
    if(socket.sent.length>2)queueMicrotask(()=>socket.dispatchEvent(new MessageEvent('message',{data:reply(beat,socket.sent.length,'bilibili.broadcast.v1.HeartbeatResp')})))
  }
  const result=await observeNativeNotification({socket,expectedUid:'999',timeoutMs:45,heartbeatMs:5})
  assert.equal(result.reason,'no-notification-observed');assert.equal(result.sameAccountNotification,false)
  const d=result.diagnostics;assert.equal(d.watchFrames,3);assert.equal(d.matchedAccountFrames,3);assert.equal(d.unsupportedPayloadFrames,1);assert.equal(d.emptyPayloadFrames,1);assert.equal(d.nonMessageCommandFrames,1);assert.equal(d.otherFrames,1);assert.equal(d.ackRequestedFrames,1);assert.ok(d.heartbeatRequests>0);assert.equal(d.heartbeatFrames,d.heartbeatRequests);assert.equal(d.receivedFrames,d.postSubscriptionFrames+2);assert.equal(d.authStatusPresent,false);assert.equal(d.subscriptionStatusPresent,false)
  assert.doesNotMatch(JSON.stringify(result),/synthetic-private|private-content|999/)
})

// The public schema's BASE64 enum is a tag on the same structured message.
// It does not authorize interpreting arbitrary bytes or private content.
for(const [name,body,success,reason,hint] of [
  ['tagged structured contact',cat(n(1,999),n(2,1),b(3,b(3,cat(n(2,200),n(3,1)))),n(4,1)),true,'verified-notification',true],
  ['tagged structured command',cat(n(1,999),n(2,1),b(3,b(4,b(1,Buffer.alloc(0)))),n(4,1)),true,'verified-notification',false],
  ['tagged empty payload',cat(n(1,999),n(2,1),n(4,1)),false,'no-notification-observed',false],
  ['unknown tag despite contact',cat(n(1,999),n(2,1),b(3,b(3,cat(n(2,200),n(3,1)))),n(4,2)),false,'no-notification-observed',false],
  ['tagged wrong account',cat(n(1,998),n(2,1),b(3,b(3,cat(n(2,200),n(3,1)))),n(4,1)),false,'account-notification-mismatch',false],
  ['tagged malformed payload',cat(n(1,999),n(2,1),b(3,Buffer.from([0xff])),n(4,1)),false,'protocol-unrecognized',false],
])test(`native probe handles ${name} without changing account proof`,async()=>{
  const socket=new Socket('idle'),send=socket.send.bind(socket)
  socket.send=data=>{send(data);if(socket.sent.length===2)queueMicrotask(()=>socket.dispatchEvent(new MessageEvent('message',{data:reply(watch,5,'bilibili.broadcast.message.im.NotifyRsp',body)})))}
  const result=await observeNativeNotification({socket,expectedUid:'999',timeoutMs:40})
  assert.equal(result.sameAccountNotification,success);assert.equal(result.reason,reason);assert.equal(result.contactHint,hint);assert.equal(result.closed,true)
  assert.equal(result.diagnostics.base64TaggedPayloadFrames,name.includes('unknown')||name.includes('wrong account')?0:1)
  assert.doesNotMatch(JSON.stringify(result),/999|200/)
})

test('continuous notification transport delivers multiple same-account contacts and closes on abort',async()=>{
 const socket=new Socket('idle'),controller=new AbortController(),contacts=[]
 const running=observeNativeNotification({socket,expectedUid:'999',continuous:true,signal:controller.signal,onNotification:n=>contacts.push(n.contactUid),timeoutMs:100,heartbeatMs:10})
 await new Promise(r=>setImmediate(r));socket.dispatchEvent(new MessageEvent('message',{data:notice()}));socket.dispatchEvent(new MessageEvent('message',{data:notice()}))
 assert.deepEqual(contacts,['200','200']);controller.abort();const r=await running;assert.equal(r.sameAccountNotification,true);assert.equal(r.closed,true);assert.equal(r.reason,'cancelled')
})
test('continuous idle transport confirms only a correlated heartbeat and closes on missing heartbeat',async()=>{
 const socket=new Socket('idle');let heartbeats=0,responded=false
 const original=socket.send.bind(socket);socket.send=data=>{original(data);if(socket.sent.length===3&&!responded){responded=true;queueMicrotask(()=>socket.dispatchEvent(new MessageEvent('message',{data:reply('/bilibili.broadcast.v1.Broadcast/Heartbeat',3,'bilibili.broadcast.v1.HeartbeatResp')})))}}
 const result=await observeNativeNotification({socket,expectedUid:'999',continuous:true,onHeartbeat:()=>heartbeats++,timeoutMs:30,heartbeatMs:10})
 assert.equal(heartbeats,1);assert.equal(result.reason,'heartbeat-timeout');assert.equal(result.sameAccountNotification,false);assert.equal(result.closed,true)
})
test('continuous receive rejects an unsupported ACK obligation rather than claiming delivery',async()=>{
 const socket=new Socket('idle');let received=0
 const running=observeNativeNotification({socket,expectedUid:'999',continuous:true,onNotification:()=>received++,timeoutMs:100,heartbeatMs:10})
 await new Promise(r=>setImmediate(r));socket.dispatchEvent(new MessageEvent('message',{data:cat(b(1,cat(n(2,5),n(3,1))),b(2,watch),b(3,cat(b(1,'type.googleapis.com/bilibili.broadcast.message.im.NotifyRsp'),b(2,cat(n(1,999),n(2,1),b(3,b(3,cat(n(2,200),n(3,1)))))))))}))
 const r=await running;assert.equal(r.reason,'notification-ack-unsupported');assert.equal(received,0);assert.equal(r.closed,true)
})

 test('same-account structured command shape is diagnostic only, not a contact or category proof',async()=>{
 const socket=new Socket('idle'),controller=new AbortController(),seen=[]
 const running=observeNativeNotification({socket,expectedUid:'999',continuous:true,signal:controller.signal,onNotification:n=>seen.push(n),timeoutMs:100})
 await new Promise(r=>setImmediate(r));socket.dispatchEvent(new MessageEvent('message',{data:reply(watch,5,'bilibili.broadcast.message.im.NotifyRsp',cat(n(1,999),n(2,1),b(3,b(4,b(1,Buffer.alloc(0)))),n(4,1)))}))
 assert.deepEqual(seen,[{contactUid:null,commandShapeCandidate:true,commandOnly:true}]);controller.abort();await running
 })

test('mixed refresh and contact payload preserves both hints; unknown command is not a pure refresh',async()=>{
 const socket=new Socket('idle'),controller=new AbortController(),seen=[]
 const running=observeNativeNotification({socket,expectedUid:'999',continuous:true,signal:controller.signal,onNotification:n=>seen.push(n),timeoutMs:100})
 await new Promise(r=>setImmediate(r))
 for(const payload of [cat(b(4,b(1,Buffer.alloc(0))),b(3,cat(n(2,200),n(3,1)))),cat(b(4,b(1,Buffer.alloc(0))),b(4,b(2,Buffer.alloc(0))))])
   socket.dispatchEvent(new MessageEvent('message',{data:reply(watch,5,'bilibili.broadcast.message.im.NotifyRsp',cat(n(1,999),n(2,1),b(3,payload)))}))
 assert.deepEqual(seen,[{contactUid:'200',commandShapeCandidate:true,commandOnly:false},{contactUid:null,commandShapeCandidate:true,commandOnly:false}])
 controller.abort();await running
})
