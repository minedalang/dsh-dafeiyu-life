// Observe the official login page's existing QR transaction. No credential
// import, new polling, cookie reads, or replay of the page's login requests.
export const browserQrLoginPage='https://passport.bilibili.com/login'
export function isBrowserQrLoginDocument(raw){
  try{const u=new URL(raw);return u.origin==='https://passport.bilibili.com'&&['/login','/login/'].includes(u.pathname)&&!u.username&&!u.password}catch{return false}
}
function endpoint(raw){
  try{const u=new URL(raw);if(u.origin!=='https://passport.bilibili.com'||u.username||u.password)return null
    const kind={'/x/passport-login/web/qrcode/generate':'generate','/x/passport-login/web/qrcode/poll':'poll'}[u.pathname]
    return kind?{kind,key:u.searchParams.get('qrcode_key')}:null
  }catch{return null}
}
function safeQrUrl(raw,key){
  try{const u=new URL(raw);return u.origin==='https://passport.bilibili.com'&&!u.username&&!u.password&&u.searchParams.get('qrcode_key')===key&&typeof key==='string'&&key.length>0?u.href:null}catch{return null}
}
export function createBrowserQrObserver({call,onState,stop}={}){
  let document=null,epoch=0,closed=false,terminal=false,challenge=null,serial=0
  const pending=new Map()
  const halt=(reason)=>{if(closed||terminal)return;terminal=true;challenge=null;pending.clear();onState?.({phase:reason});stop(reason)}
  return {
    event(method,p={}){
      if(closed||terminal)return
      if(method==='Page.frameNavigated'&&!p.frame?.parentId){
        const frame=p.frame
        if(isBrowserQrLoginDocument(frame?.url)){document={frame:frame.id,loader:frame.loaderId};epoch++;challenge=null;pending.clear();onState?.({phase:'opening-qr'});return}
        if(frame?.url==='about:blank'){document=null;epoch++;challenge=null;pending.clear();return}
        // A redirect after a challenge is not identity proof. A known official
        // destination can start a separate UID verification, never claim login.
        let official=false;try{official=['https://www.bilibili.com','https://message.bilibili.com'].includes(new URL(frame?.url).origin)}catch{}
        const hadChallenge=!!challenge;document=null;epoch++;challenge=null;pending.clear();halt(official&&hadChallenge?'qr-redirect-verify':'qr-page-left-login');return
      }
      const id=p.requestId
      if(method==='Network.requestWillBeSent'){
        pending.delete(id);const e=endpoint(p.request?.url)
        if(document&&e&&p.frameId===document.frame&&(!document.loader||p.loaderId===document.loader)&&isBrowserQrLoginDocument(p.documentURL)&&p.request?.method==='GET')pending.set(id,{...e,epoch,ok:false,serial:++serial})
      }else if(method==='Network.responseReceived'&&pending.has(id)){
        const item=pending.get(id),e=endpoint(p.response?.url)
        if([401,403,412,429].includes(p.response?.status)){halt('platform-refused');return}
        if(e?.kind===item.kind&&e.key===item.key&&p.response?.status===200)item.ok=true;else pending.delete(id)
      }else if(method==='Network.loadingFailed')pending.delete(id)
      else if(method==='Network.loadingFinished'&&pending.has(id)){
        const item=pending.get(id);pending.delete(id);if(!item.ok)return
        Promise.resolve().then(()=>call('Network.getResponseBody',{requestId:id})).then(result=>{
          if(closed||terminal||epoch!==item.epoch)return
          let data;try{data=JSON.parse(result.base64Encoded?Buffer.from(result.body,'base64').toString('utf8'):result.body)}catch{return}
          if([-101,-412,-352,-509,429].includes(data?.code)){halt('platform-refused');return}
          if(data?.code!==0)return
          if(item.kind==='generate'){
            const key=data.data?.qrcode_key,url=safeQrUrl(data.data?.url,key)
            if(!url||challenge&&item.serial<challenge.serial)return
            challenge={key,serial:item.serial};onState?.({phase:'qr-waiting',url});return
          }
          if(!challenge||item.key!==challenge.key||item.serial<challenge.serial)return
          if(data.data?.code===0){halt('qr-confirmed');return}
          if(data.data?.code===86038){halt('qr-expired');return}
          if(data.data?.code===86090)onState?.({phase:'qr-scanned'})
        },()=>{/* body unavailable is not a login failure or successful scan */})
      }
    },
    close(){closed=true;challenge=null;pending.clear()},
  }
}
