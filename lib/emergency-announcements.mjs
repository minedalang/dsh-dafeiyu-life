/** Developer-maintained, public, read-only operations notice. No business data,
 * model input, persistent writes, update execution or autonomous scheduling. */
export const ANNOUNCEMENT_PATH='/api/bili-duty/announcements'
export const ANNOUNCEMENT_SOURCE='https://raw.githubusercontent.com/minedalang/dsh-dafeiyu-life/announcements/emergency.json'
// Public, fixed paths to the same publisher/repository/branch. The CDN is
// only a best-effort fallback; it can retain older branch content.
export const ANNOUNCEMENT_API='https://api.github.com/repos/minedalang/dsh-dafeiyu-life/contents/emergency.json?ref=announcements'
export const ANNOUNCEMENT_MIRROR='https://cdn.jsdelivr.net/gh/minedalang/dsh-dafeiyu-life@announcements/emergency.json'
const REFRESH_MS=600_000, MAX_BYTES=64*1024, TIMEOUT_MS=6000
// Same numeric/prerelease ordering as the existing update check, but reject
// malformed range endpoints rather than treating them as equal.
const parts=v=>typeof v==='string'&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(v)
function compare(a,b){
 const x=parts(a),y=parts(b)
 if(!x||!y)throw Error('invalid version')
 for(let i=1;i<=3;i++){const p=BigInt(x[i]),q=BigInt(y[i]);if(p!==q)return p<q?-1:1}
 if(!x[4]||!y[4])return x[4]? -1:y[4]?1:0
 const p=x[4].split('.'),q=y[4].split('.')
 for(let i=0;i<Math.max(p.length,q.length);i++){
  if(p[i]===undefined)return -1
  if(q[i]===undefined)return 1
  if(p[i]===q[i])continue
  const pn=/^\d+$/.test(p[i]),qn=/^\d+$/.test(q[i])
  if(pn&&qn){const a=BigInt(p[i]),b=BigInt(q[i]);if(a!==b)return a<b?-1:1;continue}
  if(pn!==qn)return pn?-1:1
  return p[i]<q[i]?-1:1
 }
 return 0
}
const matches=(v,range)=>Object.entries(range||{}).every(([op,target])=>{
 const c=compare(v,target)
 return ({eq:c===0,lt:c<0,lte:c<=0,gt:c>0,gte:c>=0})[op]===true
})
const plainObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
function detailLink(value){
 if(value===undefined)return undefined
 if(typeof value!=='string')throw Error('invalid detail URL')
 const url=new URL(value)
 if(url.origin!=='https://github.com'||url.username||url.password||!url.pathname.startsWith('/minedalang/dsh-dafeiyu-life/'))throw Error('invalid detail URL')
 return url.href
}
function parseDocument(doc){
 if(!plainObject(doc)||doc.schema!==1||!Array.isArray(doc.notices))throw Error('invalid announcement document')
 const ids=new Set()
 return doc.notices.map(row=>{
  if(!plainObject(row)||!['id','title','body'].every(k=>typeof row[k]==='string'&&row[k].trim())||ids.has(row.id)||!['info','warning','urgent'].includes(row.severity))throw Error('invalid announcement')
  ids.add(row.id)
  const range=row.affectedVersions
  if(range!==undefined&&(!plainObject(range)||!Object.entries(range).every(([op,v])=>['eq','lt','lte','gt','gte'].includes(op)&&parts(v))))throw Error('invalid version range')
  for(const key of ['publishedAt','expiresAt'])if(row[key]!==undefined&&(typeof row[key]!=='string'||!Number.isFinite(Date.parse(row[key]))))throw Error('invalid announcement date')
  const detailUrl=detailLink(row.detailUrl)
  return {id:row.id,severity:row.severity,title:row.title,body:row.body,affectedVersions:range,publishedAt:row.publishedAt,expiresAt:row.expiresAt,detailUrl}
 })
}
// Shared by the production reader and the maintainer's offline validator.
export function decodeAnnouncementDocument(bytes){
 if(bytes.byteLength>MAX_BYTES)throw Error('announcement too large')
 return parseDocument(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))
}
async function boundedDocument(response){
 if(!response.ok||!response.body||Number(response.headers.get('content-length'))>MAX_BYTES){await response.body?.cancel();throw Error('announcement unavailable')}
 const reader=response.body.getReader(),chunks=[];let size=0
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)throw Error('announcement too large');chunks.push(Buffer.from(value))}
  return decodeAnnouncementDocument(Buffer.concat(chunks,size))
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export function createEmergencyAnnouncements({version,fetchImpl=globalThis.fetch,now=Date.now}={}){
 let cache=null,checkedAt=null,lastAttempt=null,failure=null,flight=null,controller=null,stopped=false,source=null,authoritative=false,revalidationFailed=false
 const snapshot=()=>{
  const valid=Boolean(parts(version)),at=now()
  const versionRows=valid&&cache?cache.filter(row=>matches(version,row.affectedVersions)):[]
  const activeRows=versionRows.filter(row=>row.expiresAt===undefined||Date.parse(row.expiresAt)>at)
  const deadlines=versionRows.filter(row=>row.expiresAt!==undefined).map(row=>Date.parse(row.expiresAt))
  return {ok:true,state:cache===null?'unknown':failure||source==='cdn'?'stale':'fresh',checkedAt,
   notices:activeRows.map(({id,severity,title,body,publishedAt,expiresAt,detailUrl})=>({id,severity,title,body,publishedAt,expiresAt,detailUrl})),
   // Local, owner-only diagnostics; no remote response body or raw exception text.
   diagnostics:{version:valid?version:null,lastAttempt,total:cache?.length??null,versionMatched:cache===null?null:versionRows.length,expired:cache===null?null:versionRows.length-activeRows.length,
    source,evaluatedAt:at,latestExpiry:deadlines.length?Math.max(...deadlines):null,revalidationFailed,
    failure:stopped?{kind:'stopped'}:!valid?{kind:'invalid-version'}:failure}}
 }
 async function fetchRows(url,{api=false}={}){
  if(stopped)return {failure:{kind:'stopped'}}
  const active=new AbortController();controller=active
  const timer=setTimeout(()=>active.abort(),TIMEOUT_MS);timer.unref?.()
  let stage='network',status=null
  try{
   const response=await fetchImpl(url,{method:'GET',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:active.signal,...(api?{headers:{Accept:'application/vnd.github.raw+json'}}:{})})
   stage=response.ok?'document':'http';status=response.status
   const rows=await boundedDocument(response)
   if(!stopped&&!active.signal.aborted)return {rows}
   return {failure:{kind:stopped?'stopped':'timeout'}}
  }catch{return {failure:{kind:stopped?'stopped':active.signal.aborted?'timeout':stage,...(stage==='http'&&Number.isInteger(status)?{status}:{})}}}
  finally{clearTimeout(timer);if(controller===active)controller=null}
 }
 const accept=(rows,nextSource)=>{if(stopped)return;cache=rows;checkedAt=now();source=nextSource;failure=null;if(nextSource!=='cdn')authoritative=true}
 const allMatchedExpired=rows=>{const matched=rows.filter(row=>matches(version,row.affectedVersions));return matched.length>0&&matched.every(row=>row.expiresAt!==undefined&&Date.parse(row.expiresAt)<=now())}
 function read({refresh=false}={}){
  if(stopped||!parts(version))return Promise.resolve(snapshot())
  if(flight)return flight
  if(!refresh&&lastAttempt!==null&&now()-lastAttempt<REFRESH_MS)return Promise.resolve(snapshot())
  lastAttempt=now()
  flight=Promise.resolve().then(async()=>{
   revalidationFailed=false
   // Once the official API corrected a stale or unavailable Raw response,
   // keep using that official route for this run. Otherwise the next ordinary
   // ten-minute refresh can overwrite the corrected deadline with old Raw data.
   if(source==='github-api'){
    const latest=await fetchRows(ANNOUNCEMENT_API,{api:true})
    if(latest.rows)accept(latest.rows,'github-api')
    else failure=latest.failure
    return snapshot()
   }
   // The force-refresh route must bypass intermediary URL-keyed caches as well
   // as the existing ten-minute in-process cache. No user data in the query.
   const primary=await fetchRows(ANNOUNCEMENT_SOURCE+(refresh?'?refresh='+lastAttempt:''))
   if(primary.rows){
    if(allMatchedExpired(primary.rows)&&!stopped){
     // A stale Raw copy can report a notice expired after its deadline was edited.
     // Prefer a successfully validated official Contents API response, including
     // an empty document (a withdrawal); never merge different snapshots.
     const latest=await fetchRows(ANNOUNCEMENT_API,{api:true})
     if(latest.rows)accept(latest.rows,'github-api')
     else {accept(primary.rows,'github-raw');revalidationFailed=true}
    }else accept(primary.rows,'github-raw')
   }else{
    failure=primary.failure
    if(!stopped&&['network','timeout','http'].includes(failure?.kind)){
     const alternate=await fetchRows(ANNOUNCEMENT_API,{api:true})
     if(alternate.rows)accept(alternate.rows,'github-api')
     else if(!stopped&&!authoritative&&['network','timeout','http'].includes(alternate.failure?.kind)){
      const mirror=await fetchRows(ANNOUNCEMENT_MIRROR)
      // Cached branches can be out of date. Only show still-unexpired temporary
      // notices, never resurrect a notice after an authoritative snapshot has
      // been observed in this process, and never claim this is current upstream.
      if(mirror.rows){accept(mirror.rows.filter(row=>row.expiresAt!==undefined),'cdn');failure=primary.failure}
     }
    }
   }
   return snapshot()
  }).finally(()=>{flight=null})
  return flight
 }
 return {read,stop(){stopped=true;controller?.abort();return Promise.resolve(flight).then(()=>true)}}
}
// Called only after the caller's existing local-origin and owner checks.
export function serveEmergencyAnnouncements(req,res,url,service){
 if(!service||req.method!=='GET'||url.pathname!==ANNOUNCEMENT_PATH)return false
 return service.read({refresh:url.searchParams.get('refresh')==='1'}).then(body=>{
  res.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'})
  res.end(JSON.stringify(body))
 })
}
