// Observe metadata from the user's already-open official browser tab.
// The only outbound transport is to the browser's local DevTools interface.
// Never output cookies, credentials, headers, response bodies or frame contents.
// The optional receive ledger reads only completed unread-counter responses via CDP.
import { createInterface } from 'node:readline'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { notificationEndpointLabel, frameKind } from './dev13-notification-observer.mjs'
import { createBrowserReceiveLedger } from './dev13-browser-receive-ledger.mjs'

const isMessagePage = raw => {
  try { const u = new URL(raw); return u.origin === 'https://message.bilibili.com' && !u.username && !u.password } catch { return false }
}
const isBroadcast = raw => {
  try { const u = new URL(raw); return u.protocol === 'wss:' && u.hostname === 'broadcast.chat.bilibili.com' && u.pathname === '/sub' } catch { return false }
}
export function selectBrowserTarget(targets, port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('invalid local debugging port')
  const eligible = Array.isArray(targets) ? targets.filter(t => t?.type === 'page' && isMessagePage(t.url)) : []
  if (eligible.length !== 1) throw Error('Open exactly one official message.bilibili.com tab in the isolated browser')
  const endpoint = new URL(eligible[0].webSocketDebuggerUrl)
  if (endpoint.protocol !== 'ws:' || endpoint.hostname !== '127.0.0.1' || endpoint.port !== String(port) || !/^\/devtools\/page\/[^/]+$/.test(endpoint.pathname) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw Error('invalid local browser debugging endpoint')
  return endpoint.href
}

export function createLiveNotificationProjection({ emit, now = () => performance.now() }) {
  const start = now(), sockets = new Map(), requests = new Map()
  let serial = 0, stopped = false, received = 0, sent = 0, unknownFrames = 0
  const record = (kind, fields = {}) => { if (!stopped) emit({second: Math.round((now() - start)) / 1000, kind, ...fields}) }
  return {
    event(method, p = {}) {
      if (stopped) return
      const id = p.requestId
      if (method === 'Network.webSocketCreated') {
        if (!isBroadcast(p.url)) return
        sockets.set(id, ++serial); record('websocket-created', {connection: serial})
      } else if (method === 'Network.webSocketHandshakeResponseReceived' && sockets.has(id)) {
        record('websocket-handshake', {connection: sockets.get(id), status: Number.isInteger(p.response?.status) ? p.response.status : null})
      } else if (method === 'Network.webSocketFrameReceived' || method === 'Network.webSocketFrameSent') {
        // CDP may attach after the page established a socket. Do not attribute unknown IDs to Bilibili.
        if (!sockets.has(id)) { unknownFrames++; return }
        const direction = method.endsWith('Received') ? 'receive' : 'send'
        if (direction === 'receive') received++; else sent++
        record('websocket-frame', {connection: sockets.get(id), direction, frameKind: frameKind(p.response?.opcode)})
      } else if (method === 'Network.webSocketClosed' && sockets.has(id)) {
        record('websocket-closed', {connection: sockets.get(id)}); sockets.delete(id)
      } else if (method === 'Network.requestWillBeSent') {
        requests.delete(id)
        const endpoint = notificationEndpointLabel(p.request?.url)
        if (endpoint) { requests.set(id, endpoint); record('http-request', {endpoint}) }
      } else if (method === 'Network.responseReceived' && requests.has(id)) {
        record('http-response', {endpoint: requests.get(id), status: Number.isInteger(p.response?.status) ? p.response.status : null})
      } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') requests.delete(id)
    },
    mark(category) { if (['dm','reply','at'].includes(category)) record('manual-marker',{category}); else throw Error('Use mark dm, mark reply or mark at') },
    status() { return {observedConnections:serial, activeConnections:sockets.size, received, sent, unattributedFrames:unknownFrames} },
    resetDocument() { requests.clear(); sockets.clear() },
    stop() { stopped = true; requests.clear(); sockets.clear() },
  }
}

async function main() {
  const args = process.argv.slice(2)
  if (![2,3].includes(args.length) || args[0] !== '--port' || !/^\d+$/.test(args[1]) || (args.length===3&&args[2]!=='--receive-ledger')) throw Error('Usage: node tools/dev13-browser-notification-live.mjs --port 9222 [--receive-ledger]')
  const receiveLedger=args.includes('--receive-ledger')
  const port = Number(args[1]); if (port < 1 || port > 65535) throw Error('invalid port')
  const result = await fetch(`http://127.0.0.1:${port}/json/list`, {redirect:'error',signal:AbortSignal.timeout(5000)})
  if (!result.ok) throw Error('local debugger unavailable')
  const endpoint = selectBrowserTarget(await result.json(), port)
  const projection = createLiveNotificationProjection({emit:row=>console.log(JSON.stringify(row))})
  const ws = new WebSocket(endpoint)
  let closing = false, ready = false, rl
  const ledger=receiveLedger?createBrowserReceiveLedger({send:message=>ws.send(JSON.stringify(message)),emit:row=>console.log(JSON.stringify(row))}):null
  const finish = () => { if (closing) return; closing = true; projection.stop(); ledger?.close(); clearTimeout(timer); rl?.close(); ws.close(); process.removeListener('SIGINT',finish) }
  const timer = setTimeout(()=>{console.error('Local DevTools attachment timed out.');process.exitCode=1;finish()},5000)
  ws.addEventListener('open',()=>ws.send(JSON.stringify({id:1,method:'Network.enable'})),{once:true})
  ws.addEventListener('message',event=>{
    let data; try { data=JSON.parse(event.data) } catch { return }
    if (data.id === 1) {
      if (data.error) {console.error('Network observation was refused.');process.exitCode=1;finish();return}
      clearTimeout(timer); ready=true
      console.log('LIVE BROWSER METADATA ONLY — refresh the official page manually to observe its new socket. mark dm / mark reply / mark at / status / quit')
      if(ledger)console.log('BROWSER RECEIVE LEDGER — official page owns WebSocket/auth; only existing unread responses; no DSH binding, no reply or model.')
      rl=createInterface({input:process.stdin,output:process.stdout})
      rl.on('line',line=>{ const input=line.trim(); if(input==='quit'){finish();return} if(input==='status'){console.log(JSON.stringify(ledger?{...projection.status(),receiveLedger:ledger.status()}:projection.status()));return} if(input.startsWith('mark ')){try{projection.mark(input.slice(5))}catch{console.error('Use mark dm, mark reply or mark at')}} })
      rl.on('close',finish)
      return
    }
    if (ready && ledger?.response(data))return
    if (ready && typeof data.method === 'string'){projection.event(data.method,data.params);ledger?.event(data.method,data.params)}
  })
  ws.addEventListener('error',()=>{if(!closing){console.error('Local browser observation failed.');process.exitCode=1;finish()}})
  ws.addEventListener('close',finish)
  process.on('SIGINT',finish)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('Cannot start local observation. Check isolated browser, port and official message tab.');process.exitCode=1})
