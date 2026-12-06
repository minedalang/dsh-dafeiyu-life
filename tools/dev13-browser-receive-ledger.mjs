// Explicitly isolated browser-backed receive experiment. The official page
// owns platform auth/transport. Only already completed unread counter responses
// are queried over local CDP. No platform requests, user identity, body history,
// real account directory, automatic reply engine or model is available here.
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {normalizePrivateUnreadCounts,normalizeInteractionUnreadCounts} from '../lib/dm.mjs'
import {createNotificationSentinelState} from '../lib/notification-sentinel-state.mjs'
import {notificationEndpointLabel} from './dev13-notification-observer.mjs'

function laneFor(raw){
  try{
    const u=new URL(raw)
    if(u.origin!=='https://api.vc.bilibili.com'||u.username||u.password)return null
    const label=notificationEndpointLabel(raw)
    return label==='single_unread'?'dm':label==='msgfeed/unread'?'social':null
  }catch{return null}
}
function officialDocument(raw){try{return new URL(raw).origin==='https://message.bilibili.com'}catch{return false}}

export function createBrowserReceiveLedger({send,emit,now=Date.now,onUnavailable=()=>{},getRefreshRevision=()=>undefined}){
  const dir=mkdtempSync(join(tmpdir(),'dafeiyu-browser-receive-'))
  const tag=randomBytes(8).toString('hex')
  const ledger=createNotificationSentinelState({dataDir:dir,getAccountTag:()=>tag,now})
  const tracked=new Map(),waiting=new Map(),latest={dm:0,social:0}
  let seq=0,command=1,closed=false,applied=0,rejected=0
  const reject=(lane,reason,detail={})=>{rejected++;emit({kind:'browser-counter-unavailable',lane,reason});onUnavailable({lane,reason,...detail})}
  return {
    event(method,p={}){
      if(closed)return
      const id=p.requestId
      if(method==='Network.requestWillBeSent'){
        tracked.delete(id)
        const lane=laneFor(p.request?.url)
        if(typeof id==='string'&&lane&&p.request?.method==='GET'&&officialDocument(p.documentURL))tracked.set(id,{lane,sequence:++seq,ok:false,refreshRevision:getRefreshRevision()})
      }else if(method==='Network.responseReceived'&&tracked.has(id)){
        const item=tracked.get(id)
        if(laneFor(p.response?.url)!==item.lane||p.response?.status!==200){tracked.delete(id);reject(item.lane,'http-unavailable',{status:p.response?.status});return}
        item.ok=true
      }else if(method==='Network.loadingFailed'){tracked.delete(id)}
      else if(method==='Network.loadingFinished'&&tracked.has(id)){
        const item=tracked.get(id);tracked.delete(id)
        if(!item.ok)return
        // Order by completion, not by CDP reply arrival. Never apply an older
        // completed response after a newer one has already been processed.
        const call=++command;item.sequence=++seq;waiting.set(call,item)
        try{send({id:call,method:'Network.getResponseBody',params:{requestId:id}})}catch{waiting.delete(call);reject(item.lane,'local-body-unavailable')}
      }
    },
    response(message){
      if(closed||!waiting.has(message?.id))return false
      const item=waiting.get(message.id);waiting.delete(message.id)
      const lane=item.lane
      if(item.sequence<latest[lane])return true
      latest[lane]=item.sequence
      try{
        if(message.error||typeof message.result?.body!=='string')throw Error('unavailable')
        const body=message.result.base64Encoded?Buffer.from(message.result.body,'base64').toString('utf8'):message.result.body
        const value=JSON.parse(body)
        if(value?.code!==0||!value.data||typeof value.data!=='object'||Array.isArray(value.data)){reject(lane,'platform-response-unavailable',{code:value?.code});return true}
        const result=lane==='dm'?ledger.recordDm(normalizePrivateUnreadCounts(value.data)):ledger.recordSocial(normalizeInteractionUnreadCounts(value.data))
        applied++
        emit({kind:'browser-counter-applied',lane,first:result.first,
          ...(lane==='dm'?{increased:result.increased,pending:result.pending}:{changed:result.changed,pendingCategories:result.pendingCategories}),snapshot:result.snapshot,...(Number.isSafeInteger(item.refreshRevision)?{refreshRevision:item.refreshRevision}:{})})
      }catch{reject(lane,'counter-body-unavailable-or-invalid')}
      return true
    },
    discardPending(){tracked.clear();waiting.clear()},
    resetBaseline(){
      tracked.clear();waiting.clear()
      // This is the receiver's own mkdtemp ledger, never the host account file.
      // Invalidate the old snapshot alongside the in-memory document state.
      rmSync(ledger.fileForCurrentAccount(),{force:true})
      latest.dm=latest.social=0
    },
    status(){const state=ledger.status();return {mode:'browser-read-only',applied,rejected,dm:state.dm,social:state.social}},
    close(){if(closed)return;closed=true;tracked.clear();waiting.clear();rmSync(dir,{recursive:true,force:true})},
  }
}
