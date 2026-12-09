// Developer-only read-only observation of official browser captures.
// No transport, SDK, credentials, host, model or memory dependencies.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Only known public endpoint labels are emitted; never emit raw URLs/queries.
const endpoints = new Map([
  ['api.vc.bilibili.com/session_svr/v1/session_svr/ack_sessions','ack_sessions'],
  ['api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions','get_sessions'],
  ['api.vc.bilibili.com/session_svr/v1/session_svr/new_sessions','new_sessions'],
  ['api.vc.bilibili.com/session_svr/v1/session_svr/fetch_session_msgs','fetch_session_msgs'],
  ['api.vc.bilibili.com/session_svr/v1/session_svr/single_unread','single_unread'],
  ['api.vc.bilibili.com/web_im/v1/web_im/ack_sessions','ack_sessions'],
  ['api.vc.bilibili.com/web_im/v1/web_im/get_sessions','get_sessions'],
  ['api.vc.bilibili.com/web_im/v1/web_im/fetch_session_msgs','fetch_session_msgs'],
  ['api.vc.bilibili.com/web_im/v1/web_im/single_unread','single_unread'],
  ['api.vc.bilibili.com/x/im/web/msgfeed/unread','msgfeed/unread'],
  ['api.bilibili.com/x/msgfeed/reply','msgfeed/reply'],
  ['api.bilibili.com/x/msgfeed/at','msgfeed/at'],
  ['api.bilibili.com/x/msgfeed/like','msgfeed/like'],
  ['api.vc.bilibili.com/x/im/web/msgfeed/reply','msgfeed/reply'],
  ['api.vc.bilibili.com/x/im/web/msgfeed/at','msgfeed/at'],
  ['api.vc.bilibili.com/x/im/web/msgfeed/like','msgfeed/like'],
  ['api.vc.bilibili.com/web_im/v1/web_im/send_msg','send_msg'],
])
const categories = new Set(['dm','reply','at','like','system'])
const round = n => Math.round(n * 1000) / 1000
const epoch = s => typeof s === 'string' ? Date.parse(s) / 1000 : NaN
export const frameKind = opcode => ({0:'continuation',1:'text',2:'binary',8:'close',9:'ping',10:'pong'})[opcode] ?? 'unknown'

export const notificationEndpointPaths=()=>[...endpoints.keys()]

export function notificationEndpointLabel(rawUrl) {
  try { const url = new URL(rawUrl); return ['https:','http:'].includes(url.protocol) ? endpoints.get(url.hostname + url.pathname) ?? null : null } catch { return null }
}

export function observeNotificationHar(har, marks = []) {
  const entries = har?.log?.entries
  if (!Array.isArray(entries)) throw Error('Invalid HAR: log.entries is required')
  const dates = entries.map(e => epoch(e?.startedDateTime)).filter(Number.isFinite)
  if (!dates.length) throw Error('HAR has no valid request timestamps')
  const start = dates.reduce((a,b)=>Math.min(a,b))
  const counts = Object.create(null), events = []
  let malformed = 0, wsConnections = 0, frameCount = 0, missingFrameTime = 0, latest = start
  const append = (time, event) => {
    if (!Number.isFinite(time)) return false
    latest = Math.max(latest,time)
    events.push({second:round(time-start),...event})
    return true
  }
  for (const e of entries) {
    const at = epoch(e?.startedDateTime)
    if (!Number.isFinite(at)) { malformed++; continue }
    latest = Math.max(latest,at)
    let url
    try { url = new URL(e?.request?.url) } catch { malformed++; continue }
    const label = notificationEndpointLabel(url.href)
    if (label && ['https:','http:'].includes(url.protocol)) {
      counts[label] = (counts[label] ?? 0) + 1
      append(at,{kind:'http',endpoint:label,status:Number.isInteger(e?.response?.status)?e.response.status:null})
    }
    if (url.protocol !== 'wss:' && url.protocol !== 'ws:') continue
    wsConnections++
    // Only classify the observed Bilibili broadcast host, never reveal arbitrary URLs.
    const source = url.hostname === 'broadcast.chat.bilibili.com' && url.pathname === '/sub' ? 'bilibili-broadcast' : 'other'
    append(at,{kind:'websocket-handshake',source,status:Number.isInteger(e?.response?.status)?e.response.status:null})
    for (const frame of Array.isArray(e._webSocketMessages)?e._webSocketMessages:[]) {
      frameCount++
      const direction = frame?.type === 'send' ? 'send' : frame?.type === 'receive' ? 'receive' : 'unknown'
      const time = typeof frame?.time === 'number' ? frame.time : NaN
      if (!append(time,{kind:'websocket-frame',source,direction,frameKind:frameKind(frame?.opcode)})) missingFrameTime++
    }
  }
  // Human observation markers are not proof of event semantics. Report only time ordering.
  for (const mark of marks) {
    if (!categories.has(mark?.kind) || !Number.isFinite(mark?.second) || mark.second < 0 || mark.second > round(latest-start)) throw Error('Invalid observation marker')
    events.push({second:mark.second,kind:'manual-marker',category:mark.kind})
  }
  events.sort((a,b)=>a.second-b.second)
  return {readOnly:true,offline:true,requestCount:entries.length,elapsedSeconds:round(latest-start),malformedEntries:malformed,knownHttpCounts:counts,wsConnections,frameCount,missingFrameTime,events,limitations:['capture metadata only','no payload decoding or causal attribution','no authorization or live push validation']}
}

async function main(){
  const [file,...args] = process.argv.slice(2)
  if (!file || args.length%2 || args.some((arg,i)=>i%2===0&&arg!=='--mark')) throw Error('Usage: node tools/dev13-notification-observer.mjs capture.har [--mark dm=seconds ...]')
  const marks=[]
  for(let i=1;i<args.length;i+=2){
    const [kind,value,...rest]=args[i].split('=')
    if(rest.length||!value?.trim())throw Error('Invalid observation marker')
    marks.push({kind,second:Number(value)})
  }
  let har
  try { har=JSON.parse(await readFile(file,'utf8')) } catch { throw Error('Cannot read HAR or invalid JSON') }
  console.log(JSON.stringify(observeNotificationHar(har,marks),null,2))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('Read-only HAR observation failed; check capture format and marker arguments.');process.exitCode=1})
