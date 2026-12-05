import test from 'node:test'
import assert from 'node:assert/strict'
import {selectBrowserTarget,createLiveNotificationProjection} from '../tools/dev13-browser-notification-live.mjs'
const tab={type:'page',url:'https://message.bilibili.com/#/whisper',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/page/fixture'}
test('requires a unique official tab and local debugger; refuses foreign endpoints',()=>{
  assert.equal(selectBrowserTarget([tab],9222),tab.webSocketDebuggerUrl)
  for(const bad of [[],[tab,tab],[{...tab,url:'https://message.bilibili.com.example.test'}],[{...tab,webSocketDebuggerUrl:'ws://example.test:9222/devtools/page/fixture'}],[{...tab,webSocketDebuggerUrl:'ws://127.0.0.1:9223/devtools/page/fixture'}]])assert.throws(()=>selectBrowserTarget(bad,9222))
})
test('live projector emits only known browser metadata; ignores unrelated frames and stops cleanly',()=>{
  let clock=0;const rows=[];const p=createLiveNotificationProjection({emit:x=>rows.push(x),now:()=>clock})
  p.event('Network.webSocketFrameReceived',{requestId:'unknown',response:{opcode:2,payloadData:'SECRET'}})
  p.event('Network.webSocketCreated',{requestId:'private-id',url:'wss://broadcast.chat.bilibili.com:7826/sub?token=SECRET'})
  p.event('Network.webSocketHandshakeResponseReceived',{requestId:'private-id',response:{status:101,headers:{Cookie:'SECRET'}}})
  clock=1234;p.event('Network.webSocketFrameReceived',{requestId:'private-id',response:{opcode:2,payloadData:'SECRET'}})
  p.mark('at');p.event('Network.requestWillBeSent',{requestId:'http-id',request:{url:'https://api.vc.bilibili.com/x/im/web/msgfeed/unread?uid=SECRET',headers:{Cookie:'SECRET'}}})
  p.event('Network.responseReceived',{requestId:'http-id',response:{status:200,url:'SECRET'}})
  p.event('Network.loadingFinished',{requestId:'http-id'});p.event('Network.webSocketClosed',{requestId:'private-id'})
  assert.equal(rows.find(x=>x.kind==='websocket-frame').second,1.234);assert.equal(p.status().received,1);assert.equal(p.status().unattributedFrames,1);assert.equal(p.status().activeConnections,0)
  assert.doesNotMatch(JSON.stringify(rows),/SECRET|private-id|http-id|payloadData/)
  const n=rows.length;p.stop();p.event('Network.webSocketCreated',{requestId:'another',url:'wss://broadcast.chat.bilibili.com/sub'});assert.equal(rows.length,n)
})

test('CLI attaches to local DevTools fixture, requests Network.enable only and prints redacted live event',{timeout:10000},async()=>{
  const {createServer}=await import('node:http');const {createHash}=await import('node:crypto');const {spawn}=await import('node:child_process');const {once}=await import('node:events');const {fileURLToPath}=await import('node:url')
  let peer,child,received=[],stdout='',stderr=''
  const server=createServer((_req,res)=>{const port=server.address().port;res.setHeader('Content-Type','application/json');res.end(JSON.stringify([{...tab,webSocketDebuggerUrl:`ws://127.0.0.1:${port}/devtools/page/fixture`}]))})
  const send=value=>{const b=Buffer.from(JSON.stringify(value));peer.write(Buffer.concat([b.length<126?Buffer.from([0x81,b.length]):Buffer.from([0x81,126,b.length>>8,b.length&255]),b]))}
  server.on('upgrade',(req,socket)=>{
    peer=socket;socket.on('error',()=>{});const accept=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n')
    let pending=Buffer.alloc(0)
    socket.on('data',chunk=>{pending=Buffer.concat([pending,chunk]);while(pending.length>=6){const opcode=pending[0]&15,len=pending[1]&127;if(len>=126||pending.length<6+len)return;const mask=pending.subarray(2,6),b=Buffer.from(pending.subarray(6,6+len));pending=pending.subarray(6+len);for(let i=0;i<b.length;i++)b[i]^=mask[i%4];if(opcode===8){socket.end(Buffer.from([0x88,0]));return}if(opcode!==1)continue;const call=JSON.parse(b.toString());received.push(call);send({id:1,result:{}});send({method:'Network.webSocketCreated',params:{requestId:'PRIVATE',url:'wss://broadcast.chat.bilibili.com/sub?token=SECRET'}});send({method:'Network.webSocketFrameReceived',params:{requestId:'PRIVATE',response:{opcode:2,payloadData:'SECRET'}}})}})
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  try{
    child=spawn(process.execPath,[fileURLToPath(new URL('../tools/dev13-browser-notification-live.mjs',import.meta.url)),'--port',String(server.address().port)],{stdio:['pipe','pipe','pipe']})
    child.stdout.on('data',b=>{stdout+=b;if(stdout.includes('"direction":"receive"')&&!child.stdin.destroyed)child.stdin.end('status\nquit\n')});child.stderr.on('data',b=>stderr+=b)
    const [code]=await once(child,'close');assert.equal(code,0,stderr+stdout+JSON.stringify(received));assert.deepEqual(received,[{id:1,method:'Network.enable'}]);assert.match(stdout,/"received":1/);assert.doesNotMatch(stdout,/PRIVATE|SECRET/)
  }finally{child?.kill();peer?.destroy();await new Promise(r=>server.close(r))}
})

test('receive-ledger CLI consumes an existing official-page counter response via local CDP only',{timeout:10000},async()=>{
  const {createServer}=await import('node:http');const {createHash}=await import('node:crypto');const {spawn}=await import('node:child_process');const {once}=await import('node:events');const {fileURLToPath}=await import('node:url')
  let peer,child,received=[],stdout='',stderr='',quit=false
  const url='https://api.vc.bilibili.com/x/im/web/msgfeed/unread'
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify([{...tab,webSocketDebuggerUrl:`ws://127.0.0.1:${server.address().port}/devtools/page/fixture`}]))})
  const send=value=>{const b=Buffer.from(JSON.stringify(value));peer.write(Buffer.concat([b.length<126?Buffer.from([0x81,b.length]):Buffer.from([0x81,126,b.length>>8,b.length&255]),b]))}
  const event=(method,params)=>send({method,params})
  server.on('upgrade',(req,socket)=>{
    peer=socket;socket.on('error',()=>{});const accept=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n')
    let pending=Buffer.alloc(0)
    socket.on('data',chunk=>{pending=Buffer.concat([pending,chunk]);while(pending.length>=6){const opcode=pending[0]&15,len=pending[1]&127;if(len>=126||pending.length<6+len)return;const mask=pending.subarray(2,6),b=Buffer.from(pending.subarray(6,6+len));pending=pending.subarray(6+len);for(let i=0;i<b.length;i++)b[i]^=mask[i%4];if(opcode===8){socket.end(Buffer.from([0x88,0]));return}if(opcode!==1)continue;const call=JSON.parse(b.toString());received.push(call)
      if(call.method==='Network.enable'){
        send({id:call.id,result:{}});event('Network.webSocketCreated',{requestId:'ws',url:'wss://broadcast.chat.bilibili.com:7826/sub'});event('Network.webSocketHandshakeResponseReceived',{requestId:'ws',response:{status:101}});event('Network.webSocketFrameReceived',{requestId:'ws',response:{opcode:2,payloadData:'SECRET'}})
        event('Network.requestWillBeSent',{requestId:'s',documentURL:'https://message.bilibili.com/',request:{method:'GET',url}});event('Network.responseReceived',{requestId:'s',response:{url,status:200}});event('Network.loadingFinished',{requestId:'s'})
      }else if(call.method==='Network.getResponseBody')send({id:call.id,result:{body:JSON.stringify({code:0,data:{reply:2,at:1,private:'SECRET'}})}})
    }})
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  try{
    child=spawn(process.execPath,[fileURLToPath(new URL('../tools/dev13-browser-notification-live.mjs',import.meta.url)),'--port',String(server.address().port),'--receive-ledger'],{stdio:['pipe','pipe','pipe']})
    child.stdout.on('data',b=>{stdout+=b;if(!quit&&stdout.includes('browser-counter-applied')){quit=true;child.stdin.end('status\nquit\n')}});child.stderr.on('data',b=>stderr+=b)
    const [code]=await once(child,'close');assert.equal(code,0,stderr+stdout);assert.deepEqual(received,[{id:1,method:'Network.enable'},{id:2,method:'Network.getResponseBody',params:{requestId:'s'}}]);assert.match(stdout,/"replyCount":2/);assert.match(stdout,/"atCount":1/);assert.match(stdout,/"mode":"browser-read-only"/);assert.doesNotMatch(stdout,/SECRET|payloadData/)
  }finally{child?.kill();peer?.destroy();await new Promise(r=>server.close(r))}
})
