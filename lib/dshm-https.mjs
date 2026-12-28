// Network boundary for DSHM's jitless Node. No automatic redirects, even on login.
// The two credential-bearing hosts and the anonymous caption CDN are disjoint.
import {get} from 'node:https'
const api='api.bilibili.com',passport='passport.bilibili.com'
const hosts=new Set([api,passport,'aisubtitle.hdslb.com','subtitle.bilibili.com'])
export async function mobileGet(url,{headers={},signal}={}){
  const u=new URL(url)
  if(u.protocol!=='https:'||u.username||u.password||u.port||!hosts.has(u.hostname)||
    (u.hostname!==api&&Object.keys(headers).some(k=>/^(cookie|authorization)$/i.test(k))))
    throw Error('B站请求目标无效')
  const deadline=AbortSignal.timeout(15000)
  const abort=signal?AbortSignal.any([signal,deadline]):deadline
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(Error('B站接口连接失败或超时'))
    if(abort.aborted)return fail()
    try{
      const req=get(u.href,{headers,signal:abort},res=>{
        const status=res.statusCode
        const invalid=()=>reject(Error('B站接口响应异常'+(Number.isInteger(status)?' HTTP '+status:'')))
        res.on('error',invalid)
        res.on('aborted',invalid)
        if(status!==200){invalid();res.destroy();return}
        let size=0
        const chunks=[]
        res.on('data',chunk=>{
          size+=chunk.length
          if(size>1048576){invalid();res.destroy();return}
          chunks.push(chunk)
        })
        res.on('end',()=>{
          if(!res.complete||abort.aborted)return invalid()
          let body
          try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return invalid()}
          resolve({ok:true,status,headers:{getSetCookie:()=>res.headers['set-cookie']||[]},json:async()=>body})
        })
      })
      req.on('error',fail)
    }catch{fail()}
  })
}
