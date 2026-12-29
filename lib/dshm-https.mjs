// Network boundary for DSHM's jitless Node. No automatic redirects, even on login.
// The two credential-bearing hosts and the anonymous caption CDN are disjoint.
import {get} from 'node:https'
const api='api.bilibili.com',passport='passport.bilibili.com'
const hosts=new Set([api,passport,'aisubtitle.hdslb.com','subtitle.bilibili.com'])
export function parseBiliJson(source){
  // V8 exposes the original numeric token, including integers beyond 2^53.
  return JSON.parse(source,(_key,value,context)=>{
    if(typeof value!=='number'||!Number.isInteger(value)||Number.isSafeInteger(value))return value
    if(!/^-?\d+$/.test(context?.source||''))throw Error('B站数字精度不可核验')
    return context.source
  })
}
export async function mobileGet(url,{headers={},signal,binary=false}={}){
  const u=new URL(url)
  if(u.protocol!=='https:'||u.username||u.password||u.port||!hosts.has(u.hostname)||
    (u.hostname!==api&&Object.keys(headers).some(k=>/^(cookie|authorization)$/i.test(k))))
    throw Error('B站请求目标无效')
  const deadline=AbortSignal.timeout(15000)
  const abort=signal?AbortSignal.any([signal,deadline]):deadline
  return new Promise((resolve,reject)=>{
    let settled=false,req,res
    const finish=(error,value)=>{
      if(settled)return
      settled=true
      abort.removeEventListener('abort',cancel)
      if(error)reject(error)
      else resolve(value)
    }
    const fail=()=>finish(Error('B站接口连接失败或超时'))
    // Some host transports do not reliably emit request error after abort.
    // Settle the same existing deadline explicitly, then release the socket.
    const cancel=()=>{
      fail()
      res?.destroy()
      req?.destroy?.()
    }
    if(abort.aborted)return fail()
    abort.addEventListener('abort',cancel,{once:true})
    try{
      req=get(u.href,{headers,signal:abort},response=>{
        res=response
        if(settled||abort.aborted){res.destroy();return}
        const status=res.statusCode
        const invalid=()=>finish(Error('B站接口响应异常'+(Number.isInteger(status)?' HTTP '+status:'')))
        res.on('error',invalid)
        res.on('aborted',invalid)
        if(status!==200){invalid();res.destroy();return}
        let size=0
        const chunks=[]
        res.on('data',chunk=>{
          if(settled)return
          size+=chunk.length
          if(size>1048576){invalid();res.destroy();return}
          chunks.push(chunk)
        })
        res.on('end',()=>{
          if(!res.complete||abort.aborted)return invalid()
          let body
          if(binary){finish(null,Buffer.concat(chunks));return}
          try{body=parseBiliJson(Buffer.concat(chunks).toString('utf8'))}catch{return invalid()}
          finish(null,{ok:true,status,headers:{getSetCookie:()=>res.headers['set-cookie']||[]},json:async()=>body})
        })
      })
      req.on('error',fail)
      if(abort.aborted)req.destroy?.()
    }catch{fail()}
  })
}
