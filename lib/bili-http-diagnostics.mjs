/** NET-01: passive observations of explicit HTTP client invocations, not a quota.
 * Only constant endpoint identifiers and numeric results are written; never URLs,
 * request/response bodies, exceptions, credentials or user identities. */
import {appendFileSync,openSync,closeSync,constants,readdirSync,unlinkSync,fstatSync,readSync} from 'node:fs'
import {join} from 'node:path'
import {AsyncLocalStorage} from 'node:async_hooks'
import {createHmac,randomBytes} from 'node:crypto'
import {browserReadKind} from './browser-read-admission.mjs'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
const HOUR=3600000, HISTORY=48*HOUR // same retention as shared read-budget history
const paths=Object.freeze({
 'dm-list':['api.vc.bilibili.com','/session_svr/v1/session_svr/get_sessions'],
 'dm-delta':['api.vc.bilibili.com','/session_svr/v1/session_svr/new_sessions'],
 'dm-messages':['api.vc.bilibili.com','/svr_sync/v1/svr_sync/fetch_session_msgs'],
 'dm-unread':['api.vc.bilibili.com','/session_svr/v1/session_svr/single_unread'],
 'social-unread':['api.vc.bilibili.com','/x/im/web/msgfeed/unread'],
 'uid-lookup':['api.bilibili.com','/x/web-interface/search/type'],
 'cover-metadata':['api.bilibili.com','/x/web-interface/view'],
 'cover-image':['media.bilibili','/cover-image'],
 'incoming-image':['media.bilibili','/incoming-image'],
 'public-nickname-space':['api.bilibili.com','/x/space/acc/info'],
 'public-nickname-card':['api.bilibili.com','/x/web-interface/card'],
})
// Attribution only: fixed internal call-site labels, never a grant or a request parameter.
const readReasons=new Set(['startup-baseline','push-notification','periodic-reconciliation','http-fallback','reconnect-catchup','manual-contact-check','manual-reconsider','pre-send-verification','browser-background','owner-priority-check','active-session-check','life-continuation','post-send-continuation','manual-network-check','owner-conversation-read','pending-discovery','pause-reconciliation','mixed-discovery','counter-change','direct-contact-probe'])
const readContext=new AsyncLocalStorage()
export const safeReadReason=value=>readReasons.has(value)?value:undefined
export const currentReadReason=()=>readContext.getStore()
export const withReadReason=(reason,task)=>readContext.run(safeReadReason(reason),task)
export const observedReadReason=({caller,readReason}={})=>caller==='browser'?'browser-background':safeReadReason(readReason??currentReadReason())
export const readReasonFields=options=>{const reason=observedReadReason(options);return reason?{readReason:reason}:{}}
const validBrowserEndpoint=(kind,host,path)=>{
  if(typeof host!=='string'||typeof path!=='string')return false
  try{const url=new URL('https://'+host+path);return url.hostname===host&&url.pathname===path&&!url.search&&!url.hash&&browserReadKind(url.href)===kind}catch{return false}
}
const observedEndpoint=(kind,{caller,endpoint}={})=>{
  if(caller==='browser'&&endpoint)return validBrowserEndpoint(kind,endpoint.host,endpoint.path)?[endpoint.host,endpoint.path]:null
  return Object.hasOwn(paths,kind)?paths[kind]:null
}
const numeric=v=>Number.isSafeInteger(v)?v:null
export function createHttpDiagnostics({dataDir,now=Date.now,getObservationScope=()=>null}={}){
 // Compare only the immediately preceding known target of each fixed kind in
 // this budget instance. Key and fingerprints are process-local; never persist
 // target identifiers, raw URLs, query parameters or cross-account linkages.
 let targetKey;try{targetKey=randomBytes(32)}catch{}
 const previous=new Map()
 const compareTarget=(kind,target,at)=>{
  try{
   const scope=getObservationScope(),prior=previous.get(kind)
   if(!targetKey||scope===null||scope===undefined||typeof target!=='string'||!target){previous.delete(kind);return {}}
   const digest=createHmac('sha256',targetKey).update(target).digest('hex')
   previous.set(kind,{digest,at,scope})
   return prior&&scope===prior.scope&&at>=prior.at&&at-prior.at<HISTORY?{sameTargetAsPrevious:digest===prior.digest}:{}
  }catch{previous.delete(kind);return {}}
 }
 // Files are independent from the safety ledger. Failure must never prevent reads.
 const write=row=>{try{
  validateLocalDataPath(dataDir)
  const hour=Math.floor(row.at/HOUR),file=join(dataDir,`bili-http-node-${hour}.jsonl`)
  const st=storagePathEntry(file);if(st&&(!st.isFile()||st.isSymbolicLink()))return
  const fd=openSync(file,constants.O_WRONLY|constants.O_CREAT|constants.O_APPEND|(constants.O_NOFOLLOW||0),0o600)
  try{appendFileSync(fd,JSON.stringify(row)+'\n')}finally{closeSync(fd)}
  for(const name of readdirSync(dataDir)){
   const match=/^bili-http-node-(\d+)\.jsonl$/.exec(name)
   if(!match||(+match[1]+1)*HOUR>now()-HISTORY)continue
   const old=join(dataDir,name),s=storagePathEntry(old)
   if(s?.isFile()&&!s.isSymbolicLink())unlinkSync(old)
  }
 }catch{/* diagnostic failure does not affect the request */}}
 const begin=(kind,{explicitRetry=false,target,caller,readReason,endpoint:actualEndpoint}={})=>{
  const endpoint=observedEndpoint(kind,{caller,endpoint:actualEndpoint})
  if(!endpoint)return ()=>{}
  const at=now(),comparison=compareTarget(kind,target,at),attribution=readReasonFields({caller,readReason});let ended=false
  return ({status=null,code=null}={})=>{
   if(ended)return;ended=true
   write({at,finishedAt:now(),source:'node',kind,host:endpoint[0],path:endpoint[1],status:numeric(status),code:numeric(code),...(caller==='browser'?{caller:'browser'}:{}),...comparison,...attribution,...(kind==='dm-messages'&&explicitRetry===true?{explicitRetry:true}:{})})
  }
 }
 const blocked=(kind,{caller,readReason,endpoint:actualEndpoint}={})=>{const endpoint=observedEndpoint(kind,{caller,endpoint:actualEndpoint});if(endpoint){const at=now();write({at,finishedAt:at,source:'node',kind,host:endpoint[0],path:endpoint[1],status:null,code:null,localBlock:true,...readReasonFields({caller,readReason}),...(caller==='browser'?{caller:'browser'}:{})})}}
 return {begin,blocked}
}

const pythonPaths=new Set(['/x/web-interface/nav','/x/web-interface/wbi/index/top/feed/rcmd','/x/web-interface/index/top/rcmd'])
const previewPaths=new Set(['/x/web-interface/view','/x/player/videoshot','/x/player/playurl','/x/player/wbi/playurl'])
const mediaPaths=Object.freeze({'video-cdn':'/video','preview-image':'/preview-image','preview-index':'/preview-index','subtitle':'/subtitle','asr-ytdlp':'/asr-ytdlp'})
const validPython=r=>r.host==='api.bilibili.com'&&(r.kind==='home-recommendations'&&pythonPaths.has(r.path)||r.kind==='preview-metadata'&&previewPaths.has(r.path))||r.host==='media.bilibili'&&Object.hasOwn(mediaPaths,r.kind)&&mediaPaths[r.kind]===r.path||r.kind==='sdk-read-http'&&r.host==='sdk.bilibili'&&r.path==='/client-request'
// Half-open client intervals; same-millisecond completion/dispatch is not overlap.
// Only completed observed calls, not sockets, active downloads or actual concurrency.
function peakOverlap(rows,start,end){
 const points=[]
 for(const r of rows){if(r.localBlock)continue;const a=Math.max(start,r.at),b=Math.min(end,r.finishedAt);if(a<b)points.push([a,1],[b,-1])}
 points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);let active=0,peak=0
 for(const [,change] of points){active+=change;peak=Math.max(peak,active)}
 return peak
}
// Read-only maintainer projection. Accept only known static source/path pairs;
// never relay arbitrary text in a corrupted diagnostic file.
function readDiagnosticEvents(dataDir,now){
 validateLocalDataPath(dataDir)
 const events=[];let unreadableFiles=0,invalidRows=0,bytesRead=0
 // Bound the on-demand management read; prefer recent buckets if old logs
 // are oversized. Skipped files are explicitly reported, never counted as zero.
 const maxFile=4*1024*1024,maxTotal=24*1024*1024
 const names=readdirSync(dataDir).filter(name=>/^bili-http-(node|python)-\d+\.jsonl$/.test(name)).sort((a,b)=>Number(b.match(/\d+(?=\.jsonl$)/)[0])-Number(a.match(/\d+(?=\.jsonl$)/)[0]))
 for(const name of names){
  const m=/^bili-http-(node|python)-(\d+)\.jsonl$/.exec(name)
  if(!m||(+m[2]+1)*HOUR<=now-HISTORY||+m[2]*HOUR>now)continue
  const file=join(dataDir,name)
  try{
   const st=storagePathEntry(file);if(!st?.isFile()||st.isSymbolicLink()||st.size>maxFile||bytesRead+st.size>maxTotal){unreadableFiles++;continue}
   const fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));let content
   try{
    const opened=fstatSync(fd);if(!opened.isFile()||opened.size>maxFile||bytesRead+opened.size>maxTotal){unreadableFiles++;continue}
    const buffer=Buffer.alloc(opened.size);let offset=0
    while(offset<buffer.length){const n=readSync(fd,buffer,offset,buffer.length-offset,offset);if(!n)break;offset+=n}
    bytesRead+=offset;content=buffer.subarray(0,offset).toString('utf8')
   }finally{closeSync(fd)}
   for(const line of content.split('\n')){
    if(!line.trim())continue
    try{
     const r=JSON.parse(line)
     if(!r||typeof r.kind!=='string'||typeof r.host!=='string'||typeof r.path!=='string'){invalidRows++;continue}
     const pair=Object.hasOwn(paths,r.kind)?paths[r.kind]:null
     const valid=r.source===m[1]&&(r.source==='node'?(pair&&r.host===pair[0]&&r.path===pair[1]||r.caller==='browser'&&validBrowserEndpoint(r.kind,r.host,r.path)):validPython(r))
     if(!valid||!Number.isSafeInteger(r.at)||Math.floor(r.at/HOUR)!==+m[2]||r.at>now||!Number.isSafeInteger(r.finishedAt)||r.finishedAt<r.at||r.finishedAt>now){invalidRows++;continue}
     if(r.at<now-HISTORY)continue
     events.push({at:r.at,finishedAt:r.finishedAt,source:r.source,kind:r.kind,host:r.host,path:r.path,status:numeric(r.status),code:numeric(r.code),localBlock:r.localBlock===true,...(safeReadReason(r.readReason)?{readReason:r.readReason}:{}),...(r.source==='node'&&r.caller==='browser'?{caller:'browser'}:{}),explicitRetry:r.source==='node'&&r.kind==='dm-messages'&&r.explicitRetry===true,...(r.source==='node'&&typeof r.sameTargetAsPrevious==='boolean'?{sameTargetAsPrevious:r.sameTargetAsPrevious}:{})})
    }catch{invalidRows++}
   }
  }catch{unreadableFiles++}
 }
 return {events,unreadableFiles,invalidRows}
}
function projectHttpDiagnostics({events,unreadableFiles,invalidRows},now,beforeLatest509){
 const last509=events.filter(r=>!r.localBlock&&r.code===-509).sort((a,b)=>b.finishedAt-a.finishedAt)[0]||null
 const anchor=beforeLatest509?last509?.at??null:now
 // Only report explicit HTTP/business success in the retained observation window.
 // This does not prove inbox parsing, platform-wide availability or a recovery grant.
 const lastObservedSuccessByKind={}
 for(const r of events){
  if(anchor===null||r.finishedAt>anchor||(beforeLatest509&&r.finishedAt>=anchor)||r.localBlock||r.source!=='node'||r.status!==200||r.code!==0)continue
  lastObservedSuccessByKind[r.kind]=Math.max(lastObservedSuccessByKind[r.kind]||0,r.finishedAt)
 }
 const windows=anchor===null?null:Object.fromEntries([1,5,15,60].map(minutes=>{
  const rows=events.filter(r=>r.at>=anchor-minutes*60000&&(beforeLatest509?r.at<anchor:r.at<=anchor))
  const byEndpoint={},byReadReason={};let attempts=0,localBlocks=0,unknownStatus=0,code509=0,redirectResponses=0,explicitRetries=0,targetComparisons=0,sameTargetAsPrevious=0,sameTargetNonRetry=0
  for(const r of rows){
   const k=(r.caller==='browser'?'browser':r.source)+' '+r.host+r.path
   const v=byEndpoint[k]??={attempts:0,localBlocks:0,code509:0,unknownStatus:0,explicitRetries:0,targetComparisons:0,sameTargetAsPrevious:0,sameTargetNonRetry:0}
   const reason=r.readReason||'unknown',why=byReadReason[reason]??={attempts:0,localBlocks:0}
   const endpointWhy=(v.byReadReason??={})[reason]??={attempts:0,localBlocks:0}
   if(r.localBlock){v.localBlocks++;localBlocks++;why.localBlocks++;endpointWhy.localBlocks++;continue}why.attempts++;endpointWhy.attempts++;
   v.attempts++;attempts++;if(typeof r.sameTargetAsPrevious==='boolean'){v.targetComparisons++;targetComparisons++;if(r.sameTargetAsPrevious){v.sameTargetAsPrevious++;sameTargetAsPrevious++;if(!r.explicitRetry){v.sameTargetNonRetry++;sameTargetNonRetry++}}}if(r.explicitRetry){v.explicitRetries++;explicitRetries++}if(r.code===-509){v.code509++;code509++}if(r.status>=300&&r.status<400)redirectResponses++;if(r.status===null){v.unknownStatus++;unknownStatus++}
  }
  return [minutes,{attempts,localBlocks,unknownStatus,code509,redirectResponses,explicitRetries,targetComparisons,sameTargetAsPrevious,sameTargetNonRetry,
   peakObservedOverlap:peakOverlap(events,anchor-minutes*60000,anchor),byEndpoint,byReadReason}]
 }))
 return {anchor,mode:beforeLatest509?'before-latest-509-dispatch':'current',last509,windows,unreadableFiles,invalidRows,lastObservedSuccessByKind,
  earliestObservation:events.length?events.reduce((min,r)=>Math.min(min,r.at),now):null,
  coverage:'partial: observed known managed-browser message GET client attempts (actual validated endpoint for new rows; legacy canonical endpoint classes; missing response remains unknown), completed Node DM/UID/public nickname/cover metadata and image/incoming image, Python home/preview/subtitle client calls, video CDN HTTPS handler hops (headers only) and managed ASR yt-dlp HTTP(S) urlopen calls (not backend hops; code unknown); optional scoped SDK read client calls (runtime capability probe, no backend-hop or platform-code proof); unobserved SDK clients, other CDN, implicit redirects outside video CDN, in-flight and other local guards not covered; explicitRetries counts known DM message retry dispatches only (legacy rows lack the marker); target comparisons cover the immediately preceding known exact request target per Node kind and instance within 48h, not SDK, cross-process or historical targets; repeated targets are not proof of redundant business reads; endpoint repetition is not proof of duplicate reads; overlap is observed client intervals only; missing observations are unknown; browser-marked admitted client observations and local blocks are distinct from legacy Node-labelled observations; suppressed redundant browser reads are counted in live receive diagnostics, not as HTTP calls; readReason is call-site attribution only, unknown for legacy/uninstrumented requests; browser-background identifies page-origin requests, not proof of a timer; reused browser interval denials are counted in live receive diagnostics, not as additional durable HTTP rows'}
}

export function summarizeHttpDiagnostics(dataDir,{now=Date.now(),beforeLatest509=false}={}){
 return projectHttpDiagnostics(readDiagnosticEvents(dataDir,now),now,beforeLatest509)
}
// Current and incident windows share a single read of the existing account ledger.
// The host supplies the fixed startup runtime and a fresh verified scope, never a caller path.
export function readScopedHttpDiagnostics({dataDir,getScope,expectedScope,now=Date.now()}={}){
 try{
  if(typeof getScope!=='function'||!expectedScope||getScope()!==expectedScope)return {ok:false,reason:'account-unavailable'}
  const rows=readDiagnosticEvents(dataDir,now),report=projectHttpDiagnostics(rows,now,false)
  const beforeLatest509=report.last509?projectHttpDiagnostics(rows,now,true):null
  if(getScope()!==expectedScope)return {ok:false,reason:'account-changed'}
  return {ok:true,report,beforeLatest509}
 }catch{return {ok:false,reason:'diagnostics-unavailable'}}
}
