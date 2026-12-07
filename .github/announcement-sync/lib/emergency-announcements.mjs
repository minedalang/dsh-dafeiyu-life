// Deployment-only snapshot of dev.14 decoder; keep in sync when schema changes.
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
