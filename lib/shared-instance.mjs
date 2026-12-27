/** One active plugin instance per original DSH data home, independent of Profile and
 * the replaceable/relocatable business root. No business state in the lock. */
import {mkdirSync} from 'node:fs'
import {dirname} from 'node:path'
import {validateLocalDataPath} from './storage-location.mjs'
import {reserveDurableInstanceLease} from './durable-file-lock.mjs'
import {createInstanceShutdown} from './instance-shutdown.mjs'
import {managementOwnerStatus,managementAuthError} from './management-host-auth.mjs'
import {serveEmergencyAnnouncements} from './emergency-announcements.mjs'

export function claimSharedInstance(root,{managed=false}={}){
  const busy='共享资料运行权暂未取得；此端不会启动业务。'
  try{
    const base=validateLocalDataPath(root,{allowMissing:true})
    const parent=dirname(base)
    mkdirSync(parent,{recursive:true})
    validateLocalDataPath(parent)
    const file=base+'.instance.lock'
    let release
    try{release=reserveDurableInstanceLease(file)}catch(error){
      if(error?.code!=='LEDGER_BUSY')return {ok:false,error:'无法安全取得共享资料运行权；已暂停此端，原资料不会被重置。',diagnostic:{...error.instanceDiagnostic,failure:['EPERM','EACCES','ENOSPC','EROFS','EIO'].includes(error?.code)?error.code:'unconfirmed'}}
      const diagnostic=error.instanceDiagnostic||{},lock=diagnostic.lock
      // A stale PID may equal the current PID. Only an unresolved live owner
      // can be a duplicate apply; never register over the active instance.
      const sameProcess=lock?.ownerPid===process.pid&&!['owner-previous-boot','observed-reboot','pid-reused','owner-exited','owner-dead'].includes(lock.reason)
      const recovery=diagnostic.reclaimRecovery||diagnostic.reclaim||lock
      const detail=['owner-live','owner-identity-live','owner-pid-visible'].includes(recovery?.reason)?'发现仍在运行的进程。':
        recovery?.reason==='invalid-lock'||recovery?.reason==='unsafe-lock'?'锁记录异常，未修改原件。':
        recovery?.reason==='pid-namespace-different'?'进程所属运行环境不同，无法确认已退出。':'未能核实原运行实例已经退出。'
      const hint=recovery?.observation==='conflict'?' 锁与交接记录的启动标识不一致，请保留日志和原件，勿强制接管。':
        recovery?.observation==='boot-unavailable'?' 暂时无法读取设备启动标识，已保留交接记录。请完全退出旧宿主，保留日志，勿反复重启。':
        recovery?.observation==='recorded'?' 已保存锁交接证据；若确认旧宿主已退出仍被阻塞，可完整重启设备一次，系统会核验是否能自动接管。':' 请完全退出旧宿主后重启；若仍阻塞，请保留日志交由维护者分析。'
      return {ok:false,sameProcess,error:busy+detail+hint,diagnostic}
    }
    return managed?{ok:true,shutdown:createInstanceShutdown(release),isCurrent:release.isCurrent,recovery:release.recovery}:{ok:true}
  }catch{return {ok:false,error:'无法安全取得共享资料运行权；已暂停此端，原资料不会被重置。',diagnostic:{failure:'data-home-unavailable'}}}
}

/** Inactive host exposes authenticated status and public developer notices; never reads or mutates
 * the active fish's data, schedules work, or enables management commands. */
export function registerSharedInstanceBlocked(ctx,result,announcements){
  try{ctx.logger?.warn?.(result.error+(result.diagnostic?' [shared-instance] '+JSON.stringify(result.diagnostic):''))}catch{}
  if(result.sameProcess)throw Error(result.error+' 请完全退出 DSH 后重启。')
  const memoryBlocked=result.episodicMigration?.state==='blocked'
  const blocked=memoryBlocked?{episodicBlocked:true,episodicMigration:result.episodicMigration}:{instanceBlocked:true,error:result.error,...(result.diagnostic?{instanceDiagnostic:result.diagnostic}:{})}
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
    if(status!==200)return send(res,status,managementAuthError(status,{req,peer}))
    const url=new URL(req.url,'http://127.0.0.1'),path=url.pathname
    const announcementResponse=serveEmergencyAnnouncements(req,res,url,announcements)
    if(announcementResponse)return await announcementResponse
    if(req.method==='GET'&&path==='/api/bili-duty/status')return send(res,200,{ok:true,...blocked})
    if(memoryBlocked&&req.method==='GET'&&path==='/api/bili-duty/manage'){
      const r=result.episodicMigration,esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
      res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-dafeiyu-management':'1','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"})
      return res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>大肥鱼 · 记忆维护</title><style>:root{color-scheme:light dark}body{font:15px/1.65 system-ui,sans-serif;margin:24px;color:CanvasText;background:Canvas}main{max-width:680px;margin:40px auto;border:1px solid GrayText;border-radius:12px;padding:20px;overflow-wrap:anywhere}h1{font-size:20px;margin:0 0 10px}code{display:block;white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;border:1px solid GrayText;border-radius:6px;font-size:13px}</style><main role="status"><h1>${esc(r.title)}</h1><p>${esc(r.description)}</p><p>请勿清空资料或反复重启。完整退出 DSH（包括托盘），再执行只读状态检查。</p>${r.command?'<code>'+esc(r.command)+'</code>':'<p>在插件目录执行 node tools/migrate-memory.mjs --help 查看停机维护命令。</p>'}</main></html>`)
    }
    return send(res,423,{ok:false,...blocked})
  }}),'bili-duty: 共享资料占用提示')
}
