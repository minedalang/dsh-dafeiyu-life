// Optional real Chromium offline smoke. Only a loopback synthetic page and
// synthetic cookie are used. Does not access the Bilibili site or account.
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {browserArgs,createPipeClient,findBrowser} from './dev13-managed-browser-receive.mjs'

const profile=mkdtempSync(join(tmpdir(),'dafeiyu-managed-smoke-'))
const sockets=new Set()
let persisted=false
const server=createServer((req,res)=>{
  if(req.url==='/first')res.setHeader('Set-Cookie','fixture=ok; Max-Age=3600; Path=/; SameSite=Lax')
  if(req.url==='/second')persisted=(req.headers.cookie??'').split(';').some(v=>v.trim()==='fixture=ok')
  if(req.url==='/counter'){res.setHeader('Content-Type','application/json');res.end('{"synthetic":2}');return}
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><script>const s=new WebSocket("ws://"+location.host+"/socket"); s.onmessage=()=>fetch("/counter");</script>')
})
server.on('upgrade',(req,socket)=>{
  sockets.add(socket);socket.on('error',()=>{});socket.on('close',()=>sockets.delete(socket))
  const accept=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n')
  socket.write(Buffer.from([0x82,0x02,0x01,0x02]))
})
async function round(browser,path,pipeOnly=false){
  const child=spawn(browser,[...browserArgs(profile,true),'--disable-background-networking'],{stdio:['ignore','ignore','ignore','pipe','pipe'],windowsHide:true})
  let session,requestId,handshake=false,received=false,client,resolveDone,rejectDone,timer
  const done=new Promise((resolve,reject)=>{resolveDone=resolve;rejectDone=reject});done.catch(()=>{})
  const exited=once(child,'close');exited.catch(()=>{})
  try{
    client=createPipeClient(child.stdio[4],child.stdio[3],{onLost:()=>rejectDone(Error('pipe closed')),onEvent:msg=>{
      if(msg.sessionId!==session)return
      const p=msg.params??{}
      if(msg.method==='Network.webSocketHandshakeResponseReceived'&&p.response?.status===101)handshake=true
      if(msg.method==='Network.webSocketFrameReceived'&&p.response?.opcode===2)received=true
      if(msg.method==='Network.responseReceived'&&p.response?.url===`http://127.0.0.1:${server.address().port}/counter`)requestId=p.requestId
      if(msg.method==='Network.loadingFinished'&&requestId&&p.requestId===requestId)client.call('Network.getResponseBody',{requestId},session).then(result=>{
        if(handshake&&received&&JSON.parse(result.body).synthetic===2)resolveDone();else rejectDone(Error('missing smoke evidence'))
      },rejectDone)
    }})
    if(pipeOnly){const version=await client.call('Browser.getVersion');await client.call('Target.getTargets');if(!version.product)throw Error('browser version unavailable');await client.call('Browser.close').catch(()=>{});await exited;return {pipe:true,product:version.product}}
    const {targetInfos}=await client.call('Target.getTargets'),pages=targetInfos.filter(t=>t.type==='page')
    if(pages.length>1||pages.some(t=>!['about:blank',''].includes(t.url)))throw Error('unexpected browser page')
    const targetId=pages[0]?.targetId??(await client.call('Target.createTarget',{url:'about:blank'})).targetId
    session=(await client.call('Target.attachToTarget',{targetId,flatten:true})).sessionId
    await client.call('Page.enable',{},session);await client.call('Network.enable',{},session)
    const result=await client.call('Page.navigate',{url:`http://127.0.0.1:${server.address().port}${path}`},session)
    if(result.errorText)throw Error('loopback navigation refused: '+result.errorText) // synthetic local URL only
    timer=setTimeout(()=>rejectDone(Error('loopback event timeout')),10000)
    await done
    await client.call('Browser.close').catch(()=>{})
    await exited
    return {handshake,received,counter:true}
  }finally{clearTimeout(timer);client?.stop();if(child.exitCode===null&&child.signalCode===null)child.kill();await exited.catch(()=>{})}
}
try{
  const argv=process.argv.slice(2),pipeOnly=argv.includes('--pipe-only')
  if(pipeOnly)argv.splice(argv.indexOf('--pipe-only'),1)
  if(argv.length&&!(argv.length===2&&argv[0]==='--browser'))throw Error('Usage: [--pipe-only] [--browser absolute-path]')
  const browser=findBrowser(argv[1]);server.listen(0,'127.0.0.1');await once(server,'listening')
  const first=await round(browser,'/first',pipeOnly),second=await round(browser,'/second',pipeOnly)
  if(!pipeOnly&&!persisted)throw Error('synthetic browser session did not persist')
  console.log(JSON.stringify({kind:'offline-chromium-smoke',first,second,profilePersistence:pipeOnly?null:true}))
}catch(error){console.error('Offline Chromium smoke failed:',error.message);process.exitCode=1}
finally{for(const s of sockets)s.destroy();if(server.listening)await new Promise(r=>server.close(r));rmSync(profile,{recursive:true,force:true})}
