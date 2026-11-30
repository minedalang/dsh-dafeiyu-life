/** Local-only management change hints. No state, identifiers or private content in the stream. */
const VALID=new Set(['life','plans','timeline','memory-recall'])
export function createLifeManagementEvents({heartbeatMs=25000}={}){
  let revision=0,closed=false
  const clients=new Map()
  const publish=(kind='life')=>{
    if(closed||!VALID.has(kind))return
    revision++
    const event=`id: ${revision}\nevent: life-change\ndata: ${JSON.stringify({kind})}\n\n`
    for(const [res,disconnect] of clients){try{if(res.write(event)===false)disconnect()}catch{disconnect()}}
  }
  const subscribe=(req,res)=>{
    if(closed){res.writeHead(503);res.end();return}
    if(clients.size>=8){res.writeHead(429);res.end();return}
    res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-cache, no-transform','connection':'keep-alive','x-accel-buffering':'no','x-content-type-options':'nosniff'})
    const heartbeat=setInterval(()=>{try{if(res.write(': alive\n\n')===false)disconnect()}catch{disconnect()}},heartbeatMs)
    heartbeat.unref?.()
    let cleaned=false
    function cleanup(){if(cleaned)return;cleaned=true;clearInterval(heartbeat);clients.delete(res);req.removeListener?.('aborted',cleanup);res.removeListener?.('close',cleanup);res.removeListener?.('error',cleanup)}
    function disconnect(){cleanup();try{if(typeof res.destroy==='function')res.destroy();else res.end()}catch{}}
    clients.set(res,disconnect)
    // IncomingMessage 'close' can fire when GET body completes, before an SSE
    // response closes. Listen for actual abort/response close instead.
    req.on('aborted',cleanup);res.on('close',cleanup);res.on('error',cleanup)
    try{if(res.write(`retry: 2500\nevent: ready\ndata: {}\n\n`)===false)disconnect()}catch{disconnect()}
  }
  const close=()=>{closed=true;for(const disconnect of clients.values())disconnect();clients.clear()}
  return {publish,subscribe,close,get connected(){return clients.size}}
}
