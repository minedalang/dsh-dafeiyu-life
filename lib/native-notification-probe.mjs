// Shared native protocol for the one-shot probe and host-owned receive lifecycle.
// No captured frames, browser impersonation, message writes or browser profile.
import {randomUUID} from 'node:crypto'
import {safeCredential} from './account-binding.mjs'
export const nativeNotificationEndpoint='wss://broadcast.chat.bilibili.com:7826/sub'
export function nativeSocketOptions(credential){
  const c=safeCredential(credential)
  if(/[;\x00-\x20\x7f]/.test(c.sessdata))throw Error('invalid-session-cookie')
  return {protocols:['proto'],headers:{Cookie:`SESSDATA=${c.sessdata}; DedeUserID=${c.dedeuserid}`}}
}

const service='/bilibili.broadcast.v1.Broadcast'
const auth=service+'/Auth', subscribe=service+'/Subscribe', heartbeat=service+'/Heartbeat'
const watch='/bilibili.broadcast.message.im.Notify/WatchNotify'
const namespace='/bilibili.broadcast.v1.'
const maxFrame=1024*1024
const bytes=(n,b)=>Buffer.concat([varint(BigInt(n*8+2)),varint(BigInt(b.length)),b])
const text=(n,s)=>bytes(n,Buffer.from(s,'utf8'))
const number=(n,v)=>Buffer.concat([varint(BigInt(n*8)),varint(BigInt(v))])
function varint(v){
  if(v<0n||v>0xffffffffffffffffn)throw Error('invalid protobuf integer')
  const a=[];while(v>127n){a.push(Number(v&127n)|128);v>>=7n}a.push(Number(v));return Buffer.from(a)
}
// Only read the fields needed for connection proof. Never decode private text.
function fields(buffer){
  if(!(buffer instanceof Uint8Array)||buffer.length>maxFrame)throw Error('invalid protobuf frame')
  const b=Buffer.from(buffer),rows=new Map();let i=0
  const read=()=>{let v=0n;for(let shift=0n;shift<70n;shift+=7n){if(i>=b.length)throw Error('truncated protobuf');const x=b[i++];v|=BigInt(x&127)<<shift;if(!(x&128)){if(v>0xffffffffffffffffn)throw Error('protobuf overflow');return v}}throw Error('protobuf overflow')}
  while(i<b.length){const key=read(),id=Number(key>>3n),wire=Number(key&7n);if(id<1||id>536870911)throw Error('invalid protobuf field');let value
    if(wire===0)value=read()
    else if(wire===2){const n=read();if(n>BigInt(b.length-i))throw Error('truncated protobuf');value=b.subarray(i,i+Number(n));i+=Number(n)}
    else if(wire===1||wire===5){const n=wire===1?8:4;if(i+n>b.length)throw Error('truncated protobuf');i+=n;continue}
    else throw Error('unsupported protobuf wire')
    const entries=rows.get(id)||[];entries.push(value);rows.set(id,entries)
  }return rows
}
function single(row,id,type){const a=row.get(id);if(!a)return undefined;if(a.length!==1||typeof a[0]!==type)throw Error('ambiguous protobuf field');return a[0]}
const obj=(r,n)=>{const b=single(r,n,'object');return b===undefined?new Map():fields(b)}
const str=(r,n)=>single(r,n,'object')?.toString('utf8')??''
const uint=(r,n)=>single(r,n,'bigint')??0n
function frame(path,seq,type,body){return Buffer.concat([bytes(1,number(2,seq)),text(2,path),bytes(3,Buffer.concat([text(1,'type.googleapis.com'+type),bytes(2,body)]))])}

// Receipts are intentionally separate from Life/scheduler state. A successful
// handshake or subscription does not establish ownership of a notification.
export function observeNativeNotification({socket,expectedUid,onStage=()=>{},isCurrent=()=>true,signal,timeoutMs=60_000,heartbeatMs=20_000,continuous=false,onNotification=()=>{},onHeartbeat=()=>{}}){
  if(!/^[1-9]\d{0,18}$/.test(String(expectedUid)))throw Error('invalid expected account')
  return new Promise(resolve=>{
    let stage='connecting',finished=false,seq=0n,beat=null,timer=null,waitingSeq=0n,heartbeatPending=null,lastHeartbeatAt=0
    const receipt={transport:false,authentication:false,subscription:false,sameAccountNotification:false,contactHint:false}
    // Numeric counters only: do not expose arbitrary paths, type URLs, IDs,
    // payload lengths, raw bytes or server text. No protocol/admission changes.
    const diagnostics={receivedFrames:0,postSubscriptionFrames:0,heartbeatRequests:0,heartbeatFrames:0,watchFrames:0,otherFrames:0,ackRequestedFrames:0,matchedAccountFrames:0,unsupportedPayloadFrames:0,base64TaggedPayloadFrames:0,nonMessageCommandFrames:0,emptyPayloadFrames:0,unrecognizedFrames:0,authStatusPresent:false,subscriptionStatusPresent:false}
    const announce=value=>{stage=value;onStage(value)}
    const finish=(reason,platformCode=null)=>{
      if(finished)return;finished=true;clearInterval(beat);clearTimeout(timer);signal?.removeEventListener('abort',cancel)
      const result={...receipt,diagnostics:{...diagnostics},stage,reason,...(platformCode!==null?{platformCode}:{})}
      let closeTimer
      const settled=closed=>{clearTimeout(closeTimer);resolve({...result,closed})}
      if(socket.readyState===3)return settled(true)
      socket.addEventListener('close',()=>settled(true),{once:true})
      closeTimer=setTimeout(()=>settled(false),3000)
      try{socket.close()}catch{settled(false)}
    }
    const cancel=()=>finish('cancelled')
    const checkCurrent=()=>{try{if(isCurrent()===true)return true}catch{}finish('account-binding-changed');return false}
    const send=(path,type,data)=>{if(!checkCurrent())return;waitingSeq=++seq;socket.send(frame(path,waitingSeq,type,data))}
    const opened=()=>{if(finished||!checkCurrent())return;try{if(socket.protocol!=='proto')return finish('subprotocol-not-confirmed');receipt.transport=true;announce('authenticating');send(auth,namespace+'AuthReq',text(1,randomUUID()))}catch{finish('transport-send-failed')}}
    socket.binaryType='arraybuffer'
    socket.addEventListener('open',opened,{once:true})
    socket.addEventListener('error',()=>finish('transport-error'),{once:true})
    socket.addEventListener('close',()=>finish('transport-closed'),{once:true})
    socket.addEventListener('message',event=>{
      if(finished||!checkCurrent())return
      try{
        diagnostics.receivedFrames++
        if(receipt.subscription)diagnostics.postSubscriptionFrames++
        if(!(event.data instanceof ArrayBuffer)&&!(event.data instanceof Uint8Array))return finish('non-binary-frame')
        const row=fields(new Uint8Array(event.data)),options=obj(row,1),path=str(row,2),status=obj(options,4),code=BigInt.asIntN(32,uint(status,1))
        if(uint(options,3)!==0n)diagnostics.ackRequestedFrames++
        if(path===watch)diagnostics.watchFrames++
        else if(path===heartbeat)diagnostics.heartbeatFrames++
        else if(path!==auth&&path!==subscribe)diagnostics.otherFrames++
        if(code!==0n)return finish('platform-rejected',Number(code))
        // A server frame requiring a new protocol acknowledgement is not silently
        // treated as delivered; keep the existing fallback until supported.
        if(continuous&&uint(options,3)!==0n)return finish('notification-ack-unsupported')
        const correlation=uint(options,2)
        if(stage==='authenticating'&&path===auth&&correlation===waitingSeq){
          if(str(obj(row,3),1)!=='type.googleapis.com/bilibili.broadcast.v1.AuthResp')return finish('authentication-response-unconfirmed')
          diagnostics.authStatusPresent=options.has(4)
          receipt.authentication=true;announce('subscribing');send(subscribe,namespace+'TargetPath',text(1,watch));return
        }
        if(stage==='subscribing'&&path===subscribe&&correlation===waitingSeq){
          if(str(obj(row,3),1)!=='type.googleapis.com/google.protobuf.Empty')return finish('subscription-response-unconfirmed')
          diagnostics.subscriptionStatusPresent=options.has(4)
          receipt.subscription=true;announce('waiting-notification')
          if(continuous){clearTimeout(timer);timer=null}
          beat=setInterval(()=>{if(finished)return;try{
            if(continuous&&heartbeatPending!==null&&Date.now()-lastHeartbeatAt>=timeoutMs)return finish('heartbeat-timeout')
            if(continuous&&heartbeatPending!==null)return
            send(heartbeat,namespace+'HeartbeatResp',Buffer.alloc(0));if(!finished){diagnostics.heartbeatRequests++;heartbeatPending=waitingSeq;lastHeartbeatAt=Date.now()}
          }catch{finish('heartbeat-failed')}},heartbeatMs);return
        }
        if(continuous&&receipt.subscription&&path===heartbeat&&correlation===heartbeatPending&&str(obj(row,3),1)==='type.googleapis.com/bilibili.broadcast.v1.HeartbeatResp'){heartbeatPending=null;onHeartbeat();return}
        if((stage!=='waiting-notification'&&!(continuous&&stage==='verified-notification'))||path!==watch)return
        const any=obj(row,3),type=str(any,1)
        if(type!=='type.googleapis.com/bilibili.broadcast.message.im.NotifyRsp')return finish('notification-type-unconfirmed')
        const note=obj(any,2),uid=uint(note,1),cmd=uint(note,2)
        if(uid!==BigInt(expectedUid))return finish('account-notification-mismatch')
        diagnostics.matchedAccountFrames++
        if(cmd===2n)return finish('platform-kick-out')
        if(cmd!==1n){diagnostics.nonMessageCommandFrames++;return}
        // The public schema defines NORMAL=0 and BASE64=1. The official
        // message page consumes the structured protobuf payload for either
        // tag; the tag alone is not evidence of an opaque encoded body.
        // Keep unknown tags unsupported and validate the actual body below.
        const payloadType=uint(note,4)
        if(payloadType!==0n&&payloadType!==1n){diagnostics.unsupportedPayloadFrames++;return}
        if(payloadType===1n)diagnostics.base64TaggedPayloadFrames++
        const payload=obj(note,3),info=obj(payload,3)
        if(!payload.size||![2,3,4].some(k=>payload.has(k))){diagnostics.emptyPayloadFrames++;return}
        const contactHint=uint(info,3)===1n&&uint(info,2)>1n
        // Field 4 was exercised by the original structured-command fixture.
        // Do not infer a comment/@ category from its presence. The host can
        // request generic refresh and corroborate with its existing counter ledger.
        // Count only the existing fixture shape; no raw frame or content retained.
        let recognizedCommands=0
        const commands=payload.get(4)||[]
        for(const entry of commands){
          if(!(entry instanceof Uint8Array))continue
          try{const command=fields(entry);if(command.size===1&&command.get(1)?.length===1&&command.get(1)[0] instanceof Uint8Array&&command.get(1)[0].length===0)recognizedCommands++}catch{/* unknown command shape */}
        }
        const commandShapeCandidate=recognizedCommands>0
        const commandOnly=commandShapeCandidate&&recognizedCommands===commands.length&&payload.size===1
        receipt.sameAccountNotification=true;receipt.contactHint=contactHint
        announce('verified-notification');if(continuous){onNotification({contactUid:contactHint?String(uint(info,2)):null,commandShapeCandidate,commandOnly});return}
        finish('verified-notification')
      }catch{diagnostics.unrecognizedFrames++;finish('protocol-unrecognized')}
    })
    signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)return cancel()
    timer=setTimeout(()=>finish(receipt.subscription?'no-notification-observed':'connection-verification-timeout'),timeoutMs)
  })
}
