// Use the host's fetch (including DSHM's shim) whenever possible. Decide before
// sending anything. A failed POST or a credentialed read must never be replayed.
import http from 'node:http'
import https from 'node:https'
import {Readable} from 'node:stream'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)

export function hostFetch(input,options){
  const impl=globalThis.fetch
  if(typeof impl==='function'&&(typeof WebAssembly!=='undefined'||
    !Function.prototype.toString.call(impl).includes('internal/deps/undici')))return impl(input,options)
  return streamFetch(input,options)
}

// Restricted to the request shapes actually used by Life. Preserve caller
// deadlines, streaming size checks and manual Location inspection.
export async function streamFetch(input,{method='GET',headers={},body,signal,redirect='follow'}={},depth=0){
  const url=new URL(input)
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||
    !['GET','POST','HEAD'].includes(method)||body!=null&&typeof body!=='string'&&!Buffer.isBuffer(body))
    throw TypeError('Unsupported HTTP request')
  const h=new Headers(headers)
  h.set('accept-encoding','identity')
  const deadline=signal||AbortSignal.timeout(30000)
  deadline.throwIfAborted()
  const msg=await new Promise((resolve,reject)=>{
    const req=(url.protocol==='https:'?https:http).request(url,{method,headers:Object.fromEntries(h),signal:deadline},resolve)
    req.once('error',reject)
    req.end(body)
  })
  const status=msg.statusCode
  const out=new Headers()
  for(let i=0;i<msg.rawHeaders.length;i+=2)out.append(msg.rawHeaders[i],msg.rawHeaders[i+1])
  if([301,302,303,307,308].includes(status)&&out.has('location')&&redirect!=='manual'){
    msg.destroy()
    const next=new URL(out.get('location'),url)
    if(redirect!=='follow'||depth>=5||next.origin!==url.origin||method==='POST')throw TypeError('HTTP redirect refused')
    return streamFetch(next,{method,headers:h,signal:deadline,redirect},depth+1)
  }
  const empty=method==='HEAD'||[204,205,304].includes(status)
  if(empty)msg.resume()
  const res=new Response(empty?null:Readable.toWeb(msg),{status,headers:out})
  Object.defineProperties(res,{url:{value:url.href},redirected:{value:depth>0}})
  return res
}

export function openNotificationSocket(url,{protocols,headers}){
  if(typeof WebAssembly!=='undefined'&&typeof globalThis.WebSocket==='function')return new WebSocket(url,{protocols,headers})
  const Socket=require('ws')
  return new Socket(url,protocols,{headers,followRedirects:false,maxPayload:1024*1024,
    handshakeTimeout:15000,perMessageDeflate:false})
}
