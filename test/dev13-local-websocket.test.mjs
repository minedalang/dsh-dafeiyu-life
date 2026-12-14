import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'
import {createDmAutoReply} from '../lib/dm-autoreply.mjs'
import {createNotificationLifecycle} from '../lib/notification-receive-lifecycle.mjs'

// Local-only RFC6455 fixture: server text frames and forced disconnects.
// No Bilibili URL, credentials, private protocol, client identity or production adapter.
async function localServer(){
  let peer
  const server=createServer((req,res)=>{res.writeHead(404);res.end()})
  server.on('upgrade',(req,socket)=>{
    const accept=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    peer=socket
    socket.on('error',()=>{})
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n')
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  return {url:`ws://127.0.0.1:${server.address().port}/synthetic`,
    send(value){const data=Buffer.from(JSON.stringify(value));assert.ok(data.length<65536);const header=data.length<126?Buffer.from([0x81,data.length]):Buffer.from([0x81,126,data.length>>8,data.length&255]);peer.write(Buffer.concat([header,data]))},
    drop(){peer?.destroy()},async close(){peer?.destroy();await new Promise(resolve=>server.close(resolve))}}
}
const dmCounts=(followUnread=0)=>({followUnread,unfollowUnread:0,dustbinUnread:0,unfollowPushUnread:0,dustbinPushUnread:0,bizFollowUnread:0,bizUnfollowUnread:0,customUnread:0})
const socialCounts=(atCount=0)=>({mode:'split',replyCount:0,atCount,replyAtTotal:atCount,likeCount:0})
const tag='0123456789abcdef'
const event=(socket,name)=>new Promise(resolve=>socket.addEventListener(name,resolve,{once:true}))

test('real loopback WebSocket -> scheduler -> real DM engine; disconnect HTTP fallback and reconnect without duplicate delivery',{timeout:15000},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'dev13-local-ws-'))
  const local=await localServer()
  let clock=1_800_000_000_000,count=0,ws,http=0,generation=1
  const lifecycle=createNotificationLifecycle({accountTag:tag,generation})
  const inbox=[],attempts=[],comments=[]
  const engine=createDmAutoReply({dataDir:dir,selfUid:'999',now:()=>clock,
    getConfig:()=>({enabled:true,strangerEnabled:false,whitelist:['200'],whitelistCooldownSeconds:20,p6Enabled:true,p6MaxBubbles:2}),
    fetchIncoming:async()=>structuredClone(inbox),generateReply:async()=>({action:'reply',messages:['模拟回复。','模拟补充。']}),
    send:async req=>{attempts.push(req.eventId);return {ok:true,receiptId:`synthetic-${attempts.length}`}},logger:{warn(){},error(){}}})
  const scheduler=createInteractionScheduler({dataDir:dir,dm:engine,comments:{poll:async opts=>{comments.push(opts);return {ok:true}}},
    getConfig:()=>({masterEnabled:true,dmWatch:true,dmOwnerPollEnabled:false,dmActivePollEnabled:false,commentWatchReplies:true,commentAtEnabled:true}),
    now:()=>clock,getAccountTag:()=>tag,getAccountGeneration:()=>generation,
    notificationSource:scope=>lifecycle.source(scope),
    readPrivateUnread:async()=>{http++;return dmCounts(count)},readSocialUnread:async()=>{http++;return socialCounts(count)},logger:{error(){}}})
  async function connect(){
    const lease=lifecycle.begin();ws=new WebSocket(local.url);await event(ws,'open');
    // Synthetic server only: the fixture stands in for an authorized adapter.
    // Transport open alone is not a production authentication receipt.
    ws.addEventListener('message',e=>{lifecycle.ready(lease);lifecycle.accept(lease,JSON.parse(e.data))});
    ws.addEventListener('close',()=>lifecycle.disconnect(lease));
  }
  async function push(){const received=event(ws,'message');local.send({dm:dmCounts(count),social:socialCounts(count)});await received}
  try{
    await connect();assert.equal(lifecycle.status().mode,'http');await push();assert.equal(lifecycle.status().mode,'push');scheduler.start()
    for(let i=0;i<100&&!scheduler.status().sentinels.private?.lastDetailAt;i++)await new Promise(r=>setTimeout(r,5))
    await scheduler.tick();assert.equal(attempts.length,0)
    clock+=300001;count=1;inbox.push({senderUid:'200',messageId:'synthetic-one',timestampMs:clock,incoming:true,text:'模拟新消息'})
    await push();await scheduler.tick();assert.equal(attempts.length,2);assert.equal(http,0);assert.ok(comments.some(x=>x.mentions===true))
    await push();await scheduler.tick();assert.equal(attempts.length,2);assert.equal(http,0)
    const closed=event(ws,'close');local.drop();await closed;assert.equal(lifecycle.status().mode,'http')
    clock+=600001;count=2;inbox.push({senderUid:'200',messageId:'synthetic-two',timestampMs:clock,incoming:true,text:'断线期间的新消息'})
    await scheduler.tick();clock+=15001;await scheduler.tick();assert.ok(http>0);assert.equal(attempts.length,4)
    const priorHttp=http;await connect();await push();clock+=300001;await scheduler.tick();assert.equal(http,priorHttp);assert.equal(attempts.length,4)
    // A denied channel is not a network disconnect and must not fall back.
    lifecycle.deny();clock+=300001;await scheduler.tick();assert.equal(http,priorHttp);assert.equal(attempts.length,4)
  }finally{lifecycle.close();await scheduler.closeAndWait();await local.close();await rm(dir,{recursive:true,force:true})}
})
