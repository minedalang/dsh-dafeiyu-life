/** Developer-maintained, public, read-only operations notice. No business data,
 * model input, persistent writes, update execution or autonomous scheduling. */
export const ANNOUNCEMENT_PATH='/api/bili-duty/announcements'
export const ANNOUNCEMENT_SOURCE='https://raw.githubusercontent.com/minedalang/dsh-dafeiyu-life/announcements/emergency.json'
// Public, fixed paths to the same publisher/repository/branch. The CDN is
// only a best-effort fallback; it can retain older branch content.
export const ANNOUNCEMENT_API='https://api.github.com/repos/minedalang/dsh-dafeiyu-life/contents/emergency.json?ref=announcements'
export const ANNOUNCEMENT_MIRROR='https://cdn.jsdelivr.net/gh/minedalang/dsh-dafeiyu-life@announcements/emergency.json'
// Dedicated public mirror, not an authoritative snapshot until deployment is verified.
export const ANNOUNCEMENT_ATOMGIT='https://api.atomgit.com/api/v5/repos/qq_43337593/dsh-dafeiyu-announcements/raw/emergency.json?ref=announcements'
const REFRESH_MS=600_000, MAX_BYTES=64*1024, TIMEOUT_MS=6000
const PRESSURE_MS=60*60_000, MAX_BACKOFF_MS=60*60_000
const isGithub=name=>name==='github-raw'||name==='github-api'
const canFallback=result=>['network','timeout','http','rate-limited'].includes(result?.failure?.kind)
const numberHeader=(headers,key)=>{const v=headers.get(key);return v!==null&&/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null}
function serverRetryAt(headers,at){
 const retry=headers.get('retry-after'),seconds=numberHeader(headers,'retry-after'),reset=numberHeader(headers,'x-ratelimit-reset')
 const date=seconds!==null?at+seconds*1000:retry?Date.parse(retry):NaN
 return Math.max(at,Number.isSafeInteger(date)?date:at,reset!==null&&Number.isSafeInteger(reset*1000)?reset*1000:at)
}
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
export function createEmergencyAnnouncements({version,fetchImpl=globalThis.fetch,now=Date.now,random=Math.random}={}){
 let cache=null,checkedAt=null,lastAttempt=null,failure=null,flight=null,stopped=false,source=null,authoritative=false,revalidationFailed=false,attempts=[]
 const controllers=new Set(),limits=new Map()
 let githubPressureUntil=0,officialDeferred=false
 const cooling=name=>(limits.get(name)?.until||0)>now()
 const rateState=(name,response)=>{
  const at=now(),headers=response.headers,remaining=numberHeader(headers,'x-ratelimit-remaining'),quota=numberHeader(headers,'x-ratelimit-limit')
  const limited=response.status===429||response.status===403&&(remaining===0||headers.has('retry-after'))||response.ok&&remaining===0
  const pressured=isGithub(name)&&(limited||response.ok&&remaining!==null&&remaining<=Math.max(5,quota===null?0:Math.floor(quota*0.1)))
  if(pressured)githubPressureUntil=Math.max(githubPressureUntil,at+PRESSURE_MS)
  if(limited){
   const strikes=Math.min(4,(limits.get(name)?.strikes||0)+1),backoff=Math.min(MAX_BACKOFF_MS,REFRESH_MS*2**(strikes-1))
   const until=Math.max(at+backoff,serverRetryAt(headers,at))
   limits.set(name,{until,strikes});if(isGithub(name))githubPressureUntil=Math.max(githubPressureUntil,until+PRESSURE_MS)
   return until
  }
  if(response.ok)limits.delete(name)
  return null
 }
 const snapshot=()=>{
  const valid=Boolean(parts(version)),at=now()
  const versionRows=valid&&cache?cache.filter(row=>matches(version,row.affectedVersions)):[]
  const activeRows=versionRows.filter(row=>row.expiresAt===undefined||Date.parse(row.expiresAt)>at)
  const deadlines=versionRows.filter(row=>row.expiresAt!==undefined).map(row=>Date.parse(row.expiresAt))
  return {ok:true,state:cache===null?'unknown':failure||revalidationFailed||source==='cdn'||source==='atomgit'?'stale':'fresh',checkedAt,
   notices:activeRows.map(({id,severity,title,body,publishedAt,expiresAt,detailUrl})=>({id,severity,title,body,publishedAt,expiresAt,detailUrl})),
   // Local, owner-only diagnostics; no remote response body or raw exception text.
   diagnostics:{version:valid?version:null,lastAttempt,total:cache?.length??null,versionMatched:cache===null?null:versionRows.length,expired:cache===null?null:versionRows.length-activeRows.length,
    source,attempts:attempts.map(item=>({...item})),githubPressure:githubPressureUntil>at,cooldowns:Object.fromEntries([...limits].filter(([,v])=>v.until>at).map(([k,v])=>[k,v.until])),evaluatedAt:at,latestExpiry:deadlines.length?Math.max(...deadlines):null,revalidationFailed,
    failure:stopped?{kind:'stopped'}:!valid?{kind:'invalid-version'}:failure}}
 }
 async function fetchRows(name,url,{api=false,active=new AbortController()}={}){
  if(stopped)return {failure:{kind:'stopped'}}
  controllers.add(active)
  const timer=setTimeout(()=>active.abort('timeout'),TIMEOUT_MS);timer.unref?.()
  let stage='network',status=null
  try{
   const response=await fetchImpl(url,{method:'GET',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:active.signal,...(api?{headers:{Accept:'application/vnd.github.raw+json'}}:{})})
   if(stopped||active.signal.aborted){await response.body?.cancel().catch(()=>{});return {failure:{kind:stopped?'stopped':'timeout'}}}
   stage=response.ok?'document':'http';status=response.status
   const retryAt=rateState(name,response)
   if(!response.ok&&retryAt!==null){await response.body?.cancel().catch(()=>{});return {failure:{kind:'rate-limited',status,retryAt}}}
   const rows=await boundedDocument(response)
   if(!stopped&&!active.signal.aborted)return {rows}
   return {failure:{kind:stopped?'stopped':active.signal.reason==='superseded'?'cancelled':'timeout'}}
  }catch{return {failure:{kind:stopped?'stopped':active.signal.aborted?(active.signal.reason==='superseded'?'cancelled':'timeout'):stage,...(stage==='http'&&Number.isInteger(status)?{status}:{})}}}
  finally{clearTimeout(timer);controllers.delete(active)}
 }
 const accept=(rows,nextSource)=>{if(stopped)return;cache=rows;checkedAt=now();source=nextSource;failure=null;if(nextSource==='github-raw'||nextSource==='github-api')authoritative=true}
 const attempt=async(name,url,opts)=>{
  if(cooling(name)){
   const failure={kind:'rate-limited',retryAt:limits.get(name).until}
   attempts.push({source:name,state:'skipped',...failure});return {failure}
  }
  const entry={source:name,state:'pending'};attempts.push(entry);const result=await fetchRows(name,url,opts)
  Object.assign(entry,result.rows?{state:'ok'}:{state:result.failure.kind==='cancelled'?'cancelled':'failed',...result.failure});return result
 }
 const allMatchedExpired=rows=>{const matched=rows.filter(row=>matches(version,row.affectedVersions));return matched.length>0&&matched.every(row=>row.expiresAt!==undefined&&Date.parse(row.expiresAt)<=now())}
 function read({refresh=false}={}){
  if(stopped||!parts(version))return Promise.resolve(snapshot())
  if(flight)return flight
  if(!refresh&&lastAttempt!==null&&now()-lastAttempt<REFRESH_MS)return Promise.resolve(snapshot())
  lastAttempt=now()
  flight=Promise.resolve().then(async()=>{
   revalidationFailed=false;attempts=[]
   // Do not let a corrected API snapshot fall back to an older Raw copy.
   const preferred=source==='github-api'?'github-api':'github-raw'
   const raw=()=>attempt('github-raw',ANNOUNCEMENT_SOURCE+(refresh?'?refresh='+lastAttempt:''))
   const api=()=>attempt('github-api',ANNOUNCEMENT_API,{api:true})
   const primary=()=>preferred==='github-api'?api():raw()
   let domesticResult=null
   const domestic=async()=>domesticResult??=await attempt('atomgit',ANNOUNCEMENT_ATOMGIT+(refresh?'&refresh='+lastAttempt:''))
   const temporary=rows=>rows.filter(row=>row.expiresAt!==undefined)
   // Healthy GitHub: exactly one request on the normal path. Under recently
   // observed GitHub pressure, distribute eligible first attempts. A mirror
   // can never replace an already-observed official snapshot (even empty).
   // With an official snapshot, a mirror-first check can only defer the
   // official read when its full document agrees, and remains explicitly stale.
   const underPressure=githubPressureUntil>now()
   const mirrorFirst=underPressure&&!cooling('atomgit')&&(!authoritative&&cooling(preferred)||!cooling(preferred)&&!officialDeferred&&random()<0.5)
   const tryDomestic=async()=>{
    const result=await domestic()
    if(!result.rows)return false
    if(!authoritative){accept(temporary(result.rows),'atomgit');return true}
    if(JSON.stringify(result.rows)===JSON.stringify(cache)){
     failure={kind:'official-revalidation-deferred'};return true
    }
    return false
   }
   if(mirrorFirst&&await tryDomestic()){officialDeferred=true;return snapshot()}
   if(!cooling(preferred))officialDeferred=false
   const first=await primary()
   if(first.rows){
    if(preferred==='github-raw'&&allMatchedExpired(first.rows)&&!stopped){
     const latest=await api()
     if(latest.rows)accept(latest.rows,'github-api')
     else {accept(first.rows,'github-raw');revalidationFailed=true}
    }else accept(first.rows,preferred)
    return snapshot()
   }
   failure=first.failure
   if(stopped||!canFallback(first))return snapshot()
   // On explicit rate limiting, try the domestic mirror before spending a
   // second GitHub route request, provided it is allowed to supply content.
   if(!authoritative&&first.failure.kind==='rate-limited'&&await tryDomestic())return snapshot()
   if(preferred==='github-raw'&&!stopped){
    const alternate=await api()
    if(alternate.rows){accept(alternate.rows,'github-api');return snapshot()}
    if(!canFallback(alternate))return snapshot()
   }
   if(stopped||authoritative)return snapshot()
   if(await tryDomestic())return snapshot()
   // A CDN may lag behind the dedicated mirror (including its withdrawals).
   if(stopped||source==='atomgit')return snapshot()
   const mirror=await attempt('cdn',ANNOUNCEMENT_MIRROR)
   if(mirror.rows)accept(temporary(mirror.rows),'cdn')
   return snapshot()
  }).finally(()=>{flight=null})
  return flight
 }
 return {read,stop(){stopped=true;for(const active of controllers)active.abort('stopped');return Promise.resolve(flight).then(()=>true)}}
}
// Called only after the caller's existing local-origin and owner checks.
export function serveEmergencyAnnouncements(req,res,url,service){
 if(!service||req.method!=='GET'||url.pathname!==ANNOUNCEMENT_PATH)return false
 return service.read({refresh:url.searchParams.get('refresh')==='1'}).then(body=>{
  res.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'})
  res.end(JSON.stringify(body))
 })
}
