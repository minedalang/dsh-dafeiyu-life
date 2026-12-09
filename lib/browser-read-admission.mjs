// Budget known official message GETs before the browser dispatches them.
// This is an attached-page admission component, not a whole-process firewall.
// Do not count a WebSocket frame as a read or manufacture HTTP success.
import {notificationEndpointLabel} from '../tools/dev13-notification-observer.mjs'

const kinds=Object.freeze({
  single_unread:'dm-unread','msgfeed/unread':'social-unread',get_sessions:'dm-list',new_sessions:'dm-delta',
  fetch_session_msgs:'dm-messages',ack_sessions:'browser-ack-sessions',
  'msgfeed/reply':'mcp:bili_received_replies','msgfeed/at':'mcp:bili_received_at_and_likes','msgfeed/like':'mcp:bili_received_at_and_likes',
})
export function browserReadKind(raw){
  try{const url=new URL(raw);if(url.protocol!=='https:'||url.port||url.username||url.password)return null
    // Reuse the observer's established exact endpoint identities. The actual
    // historical DM endpoint is also the one used by lib/dm.mjs.
    if(url.origin==='https://api.vc.bilibili.com'&&url.pathname==='/svr_sync/v1/svr_sync/fetch_session_msgs')return 'dm-messages'
    const label=notificationEndpointLabel(raw);return Object.hasOwn(kinds,label)?kinds[label]:null
  }catch{return null}
}
export function createBrowserReadAdmission({readBudget,isCurrent,call,onFailure=()=>{},now=Date.now,suppressAckPolling=false,suppressDmList=()=>false,onDmListSuppressed=()=>{},suppressBackgroundRead=()=>false}){
  if(typeof readBudget?.acquire!=='function'||typeof isCurrent!=='function'||typeof call!=='function')throw Error('browser-read-admission-unavailable')
  let closed=false,admitted=0,deferred=0,unavailable=0
  const pending=new Map(),paused=new Map(),intervalDeferrals=new Map(),byKind=new Map()
  const rowFor=kind=>{if(!byKind.has(kind))byKind.set(kind,{admitted:0,deferred:0,reusedDeferral:0,completed:0,failed:0});return byKind.get(kind)}
  const defer=(kind,reused=false)=>{deferred++;const row=rowFor(kind);row.deferred++;if(reused)row.reusedDeferral++}
  // Only reuse an actual shared endpoint-interval rejection, never an allow
  // decision. No new polling interval, timer, or independent token pool.
  const rememberInterval=(kind,error)=>{if(error?.name==='BiliReadDeferredError'&&error.reason===kind+'-interval'&&Number.isSafeInteger(error.baseRetryAt)&&error.baseRetryAt>now())intervalDeferrals.set(kind,error.baseRetryAt)}
  const intervalStillClosed=kind=>{const until=intervalDeferrals.get(kind);if(until>now())return true;intervalDeferrals.delete(kind);return false}
  const current=()=>{try{return !closed&&isCurrent()===true}catch{return false}}
  const fail=(id)=>call('Fetch.failRequest',{requestId:id,errorReason:'BlockedByClient'})
  // Only the exact GET observed in the official message-page HAR. Never
  // intercept a write, synthesize a response, or change the shared budget.
  const optionalAck=p=>{try{const u=new URL(p.request.url);return u.origin==='https://api.vc.bilibili.com'&&u.pathname==='/session_svr/v1/session_svr/ack_sessions'&&current()&&suppressAckPolling===true}catch{return false}}
  // The owning host proves that the current DM lane is ready. Browser list
  // responses are not handed to the DM engine; the host owns actual discovery.
  // Keep original admission during initialization, disconnect and recovery.
  const optionalDmList=kind=>{try{return kind==='dm-list'&&current()&&suppressDmList()===true}catch{return false}}
  const optionalBackground=kind=>{try{return current()&&suppressBackgroundRead(kind)===true}catch{return false}}
  const suppression=(p,kind)=>optionalAck(p)?'suppressedAck':optionalDmList(kind)?'suppressedDmList':optionalBackground(kind)?'suppressedBackground':null
  const suppress=async(id,kind,key)=>{await fail(id);const row=rowFor(kind);row[key]=(row[key]??0)+1;if(key==='suppressedDmList'&&row[key]===1){try{onDmListSuppressed()}catch{}}}

  const settle=(id,result)=>{const item=pending.get(id);if(!item)return;pending.delete(id);item.observe?.({status:item.status,code:item.code??null});item.done(result)}
  const restricted=(status,code)=>[403,412,429].includes(status)||[-412,-352,-509,429].includes(code)
  const report=(item,status,code)=>{
    if(item.reported||!current())return
    if(restricted(status,code)){item.reported=true;readBudget.noteError?.(Error(`HTTP ${status??0} code=${code??0}`),item.kind,{caller:'browser'});onFailure('platform-refused',{kind:item.kind,status:Number.isSafeInteger(status)?status:null,code:Number.isSafeInteger(code)?code:null})}
    else if(status===200&&code===0){item.reported=true;readBudget.noteSuccess?.(item.kind)}
  }
  // Match only known read endpoints. The wrapper installs these patterns
  // together with any display-resource patterns, before official navigation.
  const matches=p=>p.request?.method==='GET'&&browserReadKind(p.request?.url)!==null
  const handle=p=>{
    if(!matches(p))return false
    const id=p.requestId,networkId=p.networkId,kind=browserReadKind(p.request.url)
    const url=new URL(p.request.url),endpoint={host:url.hostname,path:url.pathname}
    if(paused.has(id))return true
    const entry={networkId,cancelled:false};paused.set(id,entry)
    const task=async()=>{
      // Loading failure can arrive while the original resource queue is
      // waiting, before this request has acquired its shared read token.
      if(closed||entry.cancelled)return
      const suppressKey=suppression(p,kind);if(suppressKey){await suppress(id,kind,suppressKey);return}
      // Recheck cached denial before expensive owner/budget status and again
      // inside the existing queue. A denial cannot authorize an old account.
      if(intervalStillClosed(kind)){defer(kind,true);await fail(id);return}
      if(!current()||!networkId||pending.has(networkId)){defer(kind);await fail(id);return}
      try{readBudget.acquire(kind,{caller:'browser',endpoint})}catch(e){
        rememberInterval(kind,e);defer(kind);await fail(id)
        if(e?.name!=='BiliReadDeferredError')onFailure('browser-read-budget-unavailable')
        return
      }
      if(!current()){defer(kind);await fail(id);return}
      let done;const completion=new Promise(r=>{done=r})
      const item={kind,done,status:null,reported:false,observe:readBudget.beginHttpObservation?.(kind,{caller:'browser',endpoint})};pending.set(networkId,item)
      try{await call('Fetch.continueRequest',{requestId:id});admitted++;rowFor(kind).admitted++;await completion}
      catch(e){settle(networkId);throw e}
    }
    // Queue before spending a token; recheck the account again inside the queue.
    Promise.resolve().then(()=>{
      if(!closed&&!entry.cancelled){const suppressKey=suppression(p,kind);if(suppressKey)return suppress(id,kind,suppressKey)}
      // If the deadline passes while a denial is being delivered, the next
      // request must re-enter the normal queue; never dispatch on this path.
      if(intervalStillClosed(kind)){if(!closed&&!entry.cancelled){defer(kind,true);return fail(id)}return}
      return typeof readBudget.schedule==='function'?readBudget.schedule(kind,task):task()
    }).catch(async error=>{
      if(closed||entry.cancelled)return
      try{await fail(id)}catch{onFailure('browser-read-admission-failed');return}
      if(error?.name==='LifeResourceAdmissionError'&&error.workNotStarted===true){defer(kind);return}
      onFailure('browser-read-admission-failed')
    }).finally(()=>paused.delete(id))
    return true
  }
  // The receiver also needs some of these completed response bodies. Share
  // the local CDP read and settle the budget before the receiver can close.
  // No extra platform request, content persistence or credential handling.
  const readBody=id=>{
    const item=pending.get(id)
    if(!item)return call('Network.getResponseBody',{requestId:id})
    if(!item.bodyPromise)item.bodyPromise=Promise.resolve().then(()=>call('Network.getResponseBody',{requestId:id})).then(result=>{
      if(current()){
        let body
        try{body=JSON.parse(result.base64Encoded?Buffer.from(result.body,'base64').toString('utf8'):result.body)}catch{unavailable++;return result}
        item.code=Number.isSafeInteger(body?.code)?body.code:null
        try{report(item,item.status,item.code)}catch{onFailure('browser-read-budget-unavailable')}
      }
      return result
    },error=>{if(!closed)unavailable++;throw error}).finally(()=>settle(id))
    return item.bodyPromise
  }
  return {
    handle,readBody,
    event(method,p={}){
      if(closed)return
      if(method==='Network.loadingFailed'){
        for(const entry of paused.values())if(entry.networkId===p.requestId)entry.cancelled=true
      }
      const item=pending.get(p.requestId);if(!item)return
      if(method==='Network.responseReceived'){
        item.status=p.response?.status
        try{report(item,item.status,null)}catch{onFailure('browser-read-budget-unavailable')}
      }else if(method==='Network.loadingFailed'){rowFor(item.kind).failed++;settle(p.requestId)}
      else if(method==='Network.loadingFinished'){
        // Reuse the same response-body promise as the receiver; a failed
        // local CDP read is not a platform success.
        if(!item.finished){item.finished=true;rowFor(item.kind).completed++}
        void readBody(p.requestId).catch(()=>{})
      }
    },
    status:()=>({admitted,deferred,unavailable,inFlight:pending.size,byKind:Object.fromEntries([...byKind].map(([kind,row])=>[kind,{...row}]))}),
    close(){closed=true;for(const entry of paused.values())entry.cancelled=true;for(const id of pending.keys())settle(id);paused.clear();intervalDeferrals.clear()},
  }
}
