/** One active plugin instance per original DSH data home, independent of Profile and
 * the replaceable/relocatable business root. No business state in the lock. */
import {mkdirSync,lstatSync,readFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {validateLocalDataPath} from './storage-location.mjs'
import {reserveDurableInstanceLease} from './durable-file-lock.mjs'
import {createInstanceShutdown} from './instance-shutdown.mjs'
import {managementOwnerStatus,managementAuthError} from './management-host-auth.mjs'
import {serveEmergencyAnnouncements} from './emergency-announcements.mjs'

export function claimSharedInstance(root,{managed=false}={}){
  const busy='共享资料已被其他大肥鱼实例占用，或上次运行尚未安全退出；此端不会启动业务。'
  try{
    const base=validateLocalDataPath(root,{allowMissing:true})
    const parent=dirname(base)
    mkdirSync(parent,{recursive:true})
    validateLocalDataPath(parent)
    const file=base+'.instance.lock'
    let release
    try{release=reserveDurableInstanceLease(file)}catch(error){
      if(error?.code!=='LEDGER_BUSY')throw error
      // A duplicate apply within the same host must not register routes over
      // the active instance. Reject rather than assume disposal settled work.
      let sameProcess=false
      try{const st=lstatSync(file);sameProcess=st.isFile()&&!st.isSymbolicLink()&&st.size<=4096&&JSON.parse(readFileSync(file,'utf8')).pid===process.pid}catch{}
      return {ok:false,sameProcess,error:busy}
    }
    return managed?{ok:true,shutdown:createInstanceShutdown(release),isCurrent:release.isCurrent}:{ok:true}
  }catch{return {ok:false,error:'无法安全取得共享资料运行权；已暂停此端，原资料不会被重置。'}}
}

/** Inactive host exposes authenticated status and public developer notices; never reads or mutates
 * the active fish's data, schedules work, or enables management commands. */
export function registerSharedInstanceBlocked(ctx,result,announcements){
  if(result.sameProcess)throw Error(result.error+' 请完全退出 DSH 后重启。')
  ctx.logger?.warn?.(result.error)
  const send=(res,status,body)=>{
    res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'})
    res.end(JSON.stringify(body))
  }
  ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:'/api/bili-duty',auth:'required',handler:async(req,res,peer)=>{
    const headers=req.headers||{},host=String(headers.host||''),origin=String(headers.origin||'')
    if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(String(req.socket?.remoteAddress||''))||
      !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host)||
      String(headers['sec-fetch-site']||'').toLowerCase()==='cross-site'||
      (origin&&!['http://'+host,'https://'+host].includes(origin)))return send(res,403,{ok:false,error:'仅允许本机同源管理'})
    const status=await managementOwnerStatus(ctx,req,peer)
    if(status!==200)return send(res,status,managementAuthError(status))
    const url=new URL(req.url,'http://127.0.0.1'),path=url.pathname
    const announcementResponse=serveEmergencyAnnouncements(req,res,url,announcements)
    if(announcementResponse)return await announcementResponse
    if(req.method==='GET'&&path==='/api/bili-duty/status')return send(res,200,{ok:true,instanceBlocked:true,error:result.error})
    return send(res,423,{ok:false,instanceBlocked:true,error:result.error})
  }}),'bili-duty: 共享资料占用提示')
}
