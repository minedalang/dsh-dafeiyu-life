// Developer-only simulator. No host, credentials, real Bilibili transport,
// model API, or real memory gateway. All events and receipts are synthetic.
import { createServer } from '../lib/host-network.mjs'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline'
import { createInteractionScheduler } from '../lib/interaction-scheduler.mjs'
import { createNotificationLifecycle } from '../lib/notification-receive-lifecycle.mjs'

const tag='0123456789abcdef'
const dmCounts=followUnread=>({followUnread,unfollowUnread:0,dustbinUnread:0,unfollowPushUnread:0,dustbinPushUnread:0,bizFollowUnread:0,bizUnfollowUnread:0,customUnread:0})
const socialCounts=(replyCount,atCount)=>({mode:'split',replyCount,atCount,replyAtTotal:replyCount+atCount,likeCount:0})
const waitEvent=(target,name)=>new Promise((resolve,reject)=>{
  const controller=new AbortController();const options={once:true,signal:controller.signal}
  const timeout=setTimeout(()=>{controller.abort();reject(Error(`synthetic WebSocket ${name} timed out`))},5000)
  target.addEventListener(name,e=>{clearTimeout(timeout);controller.abort();resolve(e)},options)
  if(name!=='close'&&name!=='error')target.addEventListener('error',()=>{clearTimeout(timeout);controller.abort();reject(Error('synthetic WebSocket error'))},options)
})

export async function createSocialSimulator({receiveOnly=false,generateDm=null,generateComment=null}={}){
  const dir=await mkdtemp(join(tmpdir(),'dafeiyu-dev13-simulator-'))
  let peer,ws,scheduler,closed=false
  const server=createServer((_req,res)=>{res.writeHead(404);res.end()})
  server.on('upgrade',(req,socket)=>{
    const key=req.headers['sec-websocket-key']
    if(req.url!=='/synthetic'||typeof key!=='string'){socket.destroy();return}
    peer?.destroy();peer=socket;socket.on('error',()=>{})
    const accept=createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n')
  })
  const lifecycle=createNotificationLifecycle({accountTag:tag,generation:1})
  const mode=()=>lifecycle.status().mode
  let clock=1_800_000_000_000,dmCount=0,replyCount=0,atCount=0,denied=false,repliesPaused=false,unknownNext=false,reads=0,generated=0
  const inbox=[],attempts=[],confirmed=[],comments=[],errors=[],decisions=[],received=[]
  const replies=[],mentions=[],commentAttempts=[],commentConfirmed=[]
  let commentGenerated=0,commentUnknownNext=false,replyReads=0,mentionReads=0
  const syntheticBv='BV17x411w7KC'
  let observedDm=0,observedReplies=0,observedMentions=0,dmDetailReads=0
  const report=()=>({synthetic:true,receiveOnly,repliesPaused,...lifecycle.status(),observedDm,observedReplies,observedMentions,dmDetailReads,dmSendRestricted:denied,httpCounterReads:reads,generatedReplies:generated,
    inbound:dmCount,replyNotifications:replyCount,mentionNotifications:atCount,attempts:attempts.slice(),confirmed:confirmed.slice(),commentDispatches:comments.slice(),commentGenerated,replyReads,mentionReads,commentAttempts:commentAttempts.slice(),commentConfirmed:commentConfirmed.slice(),errors:errors.slice(),...(generateDm||generateComment?{decisions:structuredClone(decisions),received:structuredClone(received)}:{})})
  const close=async()=>{
    if(closed)return;closed=true;lifecycle.close()
    try{await scheduler?.closeAndWait()}finally{
      peer?.destroy();ws?.close();if(server.listening)await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true})
    }
  }
  try{
    server.listen(0,'127.0.0.1');await once(server,'listening')
    const url=`ws://127.0.0.1:${server.address().port}/synthetic`
    // The receive-only branch has no reply engines, outbound callbacks, model or memory.
    // It only acknowledges synthetic counter/detail observations in the original ledger.
    let engine,commentEngine
    if(receiveOnly){
      engine={poll:async()=>{dmDetailReads++;observedDm=dmCount;return {ok:true}}}
      commentEngine={poll:async opts=>{
        if(opts.notifications){replyReads++;observedReplies=replyCount}
        if(opts.mentions){mentionReads++;observedMentions=atCount}
        return {ok:true}
      }}
    }else{
      const {createDmAutoReply}=await import('../lib/dm-autoreply.mjs')
      const {createCommentInteract}=await import('../lib/comment-interact.mjs')
      engine=createDmAutoReply({dataDir:dir,selfUid:'999',now:()=>clock,
        getConfig:()=>({enabled:true,strangerEnabled:false,whitelist:['200'],whitelistCooldownSeconds:20,p6Enabled:true,p6MaxBubbles:2}),
        fetchIncoming:async()=>structuredClone(inbox),
        canSendDm:()=>denied?{allowed:false,reason:'platform-dm-send-restricted'}:{allowed:true},
        generateReply:async req=>{generated++;const result=generateDm?await generateDm(req):{action:'reply',messages:['模拟回复。','模拟补充。']};if(generateDm)decisions.push({kind:'dm',result:structuredClone(result)});return result},
        send:async({text,eventId})=>{attempts.push({text,eventId});if(unknownNext){unknownNext=false;throw Error('synthetic unknown delivery')}return {ok:true,receiptId:`synthetic-${attempts.length}`}},
        onConfirmedMessage:async({text})=>confirmed.push(text),logger:{warn(){},error(e){errors.push(String(e))}}})
      commentEngine=createCommentInteract({dataDir:dir,selfUid:()=> '999',now:()=>clock,
        getConfig:()=>({watchReplies:true,watchAt:true,replyAt:true,watchTop:false,replyPerPoll:5,replyPerDay:20,globalDailyLimit:100,ownTopPerUser:10}),
        getNotifications:async()=>{replyReads++;return {data:{items:structuredClone(replies)}}},
        getAtNotifications:async()=>{mentionReads++;return {at:{data:{items:structuredClone(mentions)}}}},
        getOwnComments:()=>({top:['123456789012'],nested:[]}),
        getAtSource:async x=>({ok:true,uid:x.uid,rpid:x.rpid,bvid:x.bvid,text:mentions.find(m=>String(m.item.source_id)===String(x.rpid))?.item.source_content||'@模拟鱼 测试提及'}),
        getVideoContext:async()=>({usable:true,text:'合成视频上下文（不代表真实视频）'}),
        generateReply:async req=>{commentGenerated++;const result=generateComment?await generateComment(req):'模拟评论回复。';if(generateComment)decisions.push({kind:req.kind||'comment',result:structuredClone(result)});return result},
        send:async req=>{const row={kind:req.kind,rpid:req.rpid,text:req.text};commentAttempts.push(row);
          if(commentUnknownNext){commentUnknownNext=false;throw Error('synthetic unknown delivery')}
          const rpid=String(800000+commentAttempts.length);commentConfirmed.push({...row,receiptId:rpid});return {ok:true,rpid}},
        logger:{warn(){},error(e){errors.push(String(e))}}})
    }
    scheduler=createInteractionScheduler({dataDir:dir,dm:engine,
      comments:{poll:async opts=>{comments.push({notifications:opts.notifications,mentions:opts.mentions});return commentEngine.poll(opts)}},
      getConfig:()=>({masterEnabled:true,interactionRepliesEnabled:!repliesPaused,dmWatch:true,dmOwnerPollEnabled:false,dmActivePollEnabled:false,commentWatchReplies:true,commentAtEnabled:true}),
      now:()=>clock,getAccountTag:()=>tag,getAccountGeneration:()=>1,
      notificationSource:scope=>lifecycle.source(scope),
      readPrivateUnread:async()=>{reads++;return dmCounts(dmCount)},readSocialUnread:async()=>{reads++;return socialCounts(replyCount,atCount)},logger:{error(e){errors.push(String(e))}}})
    async function connect(){
      if(mode()==='push')return
      const lease=lifecycle.begin()
      const socket=new WebSocket(url);ws=socket
      socket.addEventListener('message',e=>{if(ws===socket)lifecycle.accept(lease,JSON.parse(e.data))})
      socket.addEventListener('close',()=>lifecycle.disconnect(lease))
      try{await waitEvent(socket,'open');lifecycle.ready(lease)}catch(e){lifecycle.disconnect(lease);socket.close();throw e}
    }
    async function push(){
      if(mode()!=='push')return
      const received=waitEvent(ws,'message'),data=Buffer.from(JSON.stringify({dm:dmCounts(dmCount),social:socialCounts(replyCount,atCount)}))
      const header=data.length<126?Buffer.from([0x81,data.length]):Buffer.from([0x81,126,data.length>>8,data.length&255]);peer.write(Buffer.concat([header,data]));await received
    }
    async function drop(){if(mode()!=='push')return;const event=waitEvent(ws,'close');peer.destroy();await event}
    async function idle(){for(let i=0;i<1000&&scheduler.status().working;i++)await new Promise(r=>setTimeout(r,5));if(scheduler.status().working)throw Error('synthetic scheduler did not settle')}
    async function step({advance=true}={}){
      await idle()
      // Virtual time follows the scheduler's configured HTTP cadence, not the
      // legacy five-minute fallback. Push retains its original fixture step.
      const status=scheduler.status()
      const minutes=mode()==='http'?Math.max(status.sentinels.private.intervalMinutes,status.sentinels.interaction.intervalMinutes):5
      if(advance)clock+=minutes*60_000+1
      await push();await scheduler.tick()
      if(mode()==='http'){clock+=15_001;await scheduler.tick()}
      await idle()
    }
    await connect();await push();scheduler.start();await idle();await step({advance:false})
    const run=async(line)=>{
      if(closed)throw Error('simulator closed')
      const [command,...args]=typeof line==='object'&&line!==null?[line.command,line.text||'']:String(line).trim().split(/\s+/);const text=args.join(' ')
      switch(command){
        case 'dm': clock+=1;dmCount++;if(generateDm)received.push({kind:'dm',text:text||'模拟来信'});if(!receiveOnly)inbox.push({senderUid:'200',messageId:`synthetic-${dmCount}`,timestampMs:clock,incoming:true,text:text||'模拟来信'});await step();break
        case 'comment': replyCount++;if(generateComment)received.push({kind:'comment',text:text||'模拟评论来信'});if(!receiveOnly)replies.push({user:{mid:'201'},item:{business_id:1,subject_id:'170001',source_id:String(300000+replyCount),target_id:'123456789012',root_id:'123456789012',source_content:text||'模拟评论来信',source_time:Math.floor(clock/1000),target_reply_content:'合成原评论'}});await step();break
        case 'at': atCount++;if(generateComment)received.push({kind:'at',text:text||'@模拟鱼 测试提及'});if(!receiveOnly)mentions.push({id:String(atCount),at_time:Math.floor(clock/1000),user:{mid:'202',nickname:'模拟用户'},item:{business_id:1,subject_id:'170001',source_id:String(400000+atCount),root_id:'0',source_content:text||'@模拟鱼 测试提及',uri:`https://www.bilibili.com/video/${syntheticBv}`,at_details:[{mid:'999',uname:'模拟鱼'}]}});await step();break
        case 'duplicate': await step({advance:false});break
        case 'drop': await drop();break
        case 'connect': await connect();await step();break
        case 'deny-send': denied=true;break
        case 'pause-replies': repliesPaused=true;await step();break
        case 'resume-replies': repliesPaused=false;await step();break
        case 'unknown-next': if(receiveOnly)throw Error('receive-only: no outbound transport');unknownNext=true;break
        case 'unknown-comment-next': if(receiveOnly)throw Error('receive-only: no outbound transport');commentUnknownNext=true;break
        case 'block-source': await drop();lifecycle.deny();await step();break
        case 'expire-auth': await drop();lifecycle.expire();await step();break
        case 'reverify-auth': if(!lifecycle.reverify({accountTag:tag,generation:1,verified:true}))throw Error('synthetic credential recovery unavailable');await connect();await step();break
        case 'tick': await step();break
        case 'status': break
        default: throw Error('Commands: dm <text>, comment, at, duplicate, drop, connect, pause-replies, resume-replies, deny-send, unknown-next, unknown-comment-next, block-source, expire-auth, reverify-auth, tick, status, quit')
      }
      return report()
    }
    return {run,close,status:report}
  }catch(e){await close();throw e}
}

async function main(){
  const args=process.argv.slice(2)
  if(args.some(arg=>!['--demo','--receive-only'].includes(arg))||new Set(args).size!==args.length)throw Error('Usage: node tools/dev13-social-simulator.mjs [--demo] [--receive-only]')
  const receiveOnly=args.includes('--receive-only')
  const sim=await createSocialSimulator({receiveOnly})
  try{
    console.log('OFFLINE / SYNTHETIC ONLY — no Bilibili, model API or real memory. All receipts are simulated.')
    if(receiveOnly)console.log('RECEIVE ONLY — no reply engines, outbound transport or message body retention.')
    if(args.includes('--demo')){
      for(const cmd of ['dm 模拟来信','duplicate','drop','dm 断线来信','connect','comment','at','deny-send','dm 封禁后模拟来信','block-source','tick'])console.log(JSON.stringify({command:cmd,...await sim.run(cmd)}))
    }else{
      console.log('Commands: dm <text>, comment, at, duplicate, drop, connect, pause-replies, resume-replies, deny-send, unknown-next, unknown-comment-next, block-source, expire-auth, reverify-auth, tick, status, quit')
      const rl=createInterface({input:process.stdin,output:process.stdout,terminal:process.stdin.isTTY})
      try{for await(const line of rl){if(line.trim()==='quit')break;try{console.log(JSON.stringify(await sim.run(line)))}catch(e){console.error(e.message)}}}finally{rl.close()}
    }
  }finally{await sim.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error(e);process.exitCode=1})
