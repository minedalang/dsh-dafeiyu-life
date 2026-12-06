import {randomBytes} from 'node:crypto'

const ORIGIN='https://message.bilibili.com'
// The official message component emits both socket and storage-synchronized
// notifications. A hint is not a message, identity proof or read permission.
// Subscribe to its documented-in-the-captured-source emitter, not BSocket internals.
export function officialNotifyExpression(binding,token){
  return `(()=>{try{
    if(window.top!==window||location.origin!==${JSON.stringify(ORIGIN)})return false;
    const emitter=window.__MESSAGE_NOTIFY__,send=window[${JSON.stringify(binding)}];
    if(!emitter||typeof emitter.on!=='function'||typeof emitter.off!=='function'||typeof send!=='function')return false;
    const key=${JSON.stringify(binding+'Listener')},previous=window[key];
    if(previous&&previous.emitter===emitter&&previous.token===${JSON.stringify(token)})return true;
    if(previous)previous.emitter.off('data',previous.listener);
    const listener=event=>{try{
      const payload=event?.payload;if(!payload)return;
      const commands=Array.isArray(payload.commandMsgs)?payload.commandMsgs:[];
      const unread=commands.some(command=>Boolean(command?.updateTotalUnreadCommand));
      // The captured official consumer refreshes USER/SYSTEM sessions for
      // sessionType 1. No talker ID or message content leaves the page.
      const dm=Boolean(payload.notifyInfo?.sessionType===1&&payload.notifyInfo?.talkerId>1);
      if(unread||dm)send(JSON.stringify({token:${JSON.stringify(token)},unread,dm}));
    }catch{}};
    emitter.on('data',listener);window[key]={emitter,listener,token:${JSON.stringify(token)}};return true;
  }catch{return false}})()`
}

// Observe only the default execution context of the verified main document.
// A context/navigation/verification/connection change invalidates the old token.
// Optional observation failures leave the original counter/HTTP path intact.
export function createOfficialNotifyObserver({call,emit=()=>{},onHint,onState=()=>{}}){
  const binding='__dafeiyuNotify_'+randomBytes(12).toString('hex')
  let enabled=false,closed=false,context=null,frame=null,token=null,attached=false,attempt=null
  function invalidate(){token=null;attached=false;attempt=null}
  function document(frameId){invalidate();frame=frameId??null;context=null}
  function verify(){invalidate();token=randomBytes(16).toString('hex');ensure()}
  function ensure(){
    if(!enabled||closed||!token||!context||attached||attempt)return
    const current={context,token};attempt=current
    Promise.resolve().then(()=>{
      if(closed||attempt!==current)return null
      return call('Runtime.evaluate',{expression:officialNotifyExpression(binding,current.token),contextId:current.context,returnByValue:true})
    }).then(result=>{
      if(closed||attempt!==current)return
      attached=result?.result?.value===true&&!result.exceptionDetails
      if(attached){emit({kind:'managed-official-notify-observer-ready'});onState()}
    },()=>{}).finally(()=>{if(attempt===current)attempt=null})
  }
  return {
    async enable(){try{await call('Runtime.addBinding',{name:binding});await call('Runtime.enable',{});enabled=true;ensure();return true}catch{emit({kind:'managed-official-notify-observer-unavailable'});return false}},
    document,verify,invalidate,ensure,resume(){if(!token)verify();else ensure()},
    status:()=>enabled&&attached,
    event(method,p={}){
      if(closed)return
      if(method==='Runtime.executionContextCreated'){
        const c=p.context
        if(frame&&c?.origin===ORIGIN&&c.auxData?.isDefault===true&&c.auxData.frameId===frame&&Number.isInteger(c.id)){
          if(context!==c.id){const wasAttached=attached;context=c.id;attached=false;attempt=null;if(token)token=randomBytes(16).toString('hex');if(wasAttached)onState()}
          ensure()
        }
      }else if(method==='Runtime.executionContextsCleared'||method==='Runtime.executionContextDestroyed'&&p.executionContextId===context){
        const wasAttached=attached;context=null;attached=false;attempt=null;if(token)token=randomBytes(16).toString('hex');if(wasAttached)onState()
      }else if(method==='Runtime.bindingCalled'&&enabled&&token&&context!==null&&p.executionContextId===context&&p.name===binding){
        // The page is not an authorization boundary. Only accept these two
        // coarse observations; actual reads remain under host permissions.
        let data;try{data=JSON.parse(p.payload)}catch{return}
        if(data?.token!==token||typeof data.unread!=='boolean'||typeof data.dm!=='boolean'||(!data.unread&&!data.dm))return
        onHint({unread:data.unread,dm:data.dm})
      }else if(method==='Page.loadEventFired'||method==='Network.webSocketFrameReceived')ensure()
    },
    close(){closed=true;invalidate();context=null;frame=null},
  }
}
