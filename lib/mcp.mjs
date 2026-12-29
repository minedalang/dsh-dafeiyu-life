/**
 * lib/mcp.mjs —— 一个极小的 MCP stdio 客户端（只做我们需要的三件事）
 * ============================================================================
 * 为什么不用 `@deepseek-ai/dsh-mcp-client`：那是个"把 MCP 挂成 dsh 工具"的完整插件，
 * 而我们要的是**插件内部自己起这个 Python MCP**（用户选了 A 方案：装完就能用，
 * Python 路径和登录都在设置页里，不用去改 profile 的 patch）。
 *
 * 协议就三句话：`initialize` → `notifications/initialized` → `tools/call`，
 * stdio 上是**一行一个 JSON-RPC**。
 * ============================================================================
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import {trackChildClose} from './instance-shutdown.mjs'

// 报给对端的身份：版本号**从 package.json 读**，别手写（手写的那份永远追不上发版）
const PKG = (() => { try { return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) } catch { return {} } })()

// Local transport facts, not model text or new authorization decisions.
// Keep the existing error messages for callers; the visual adapter projects
// only the bounded transport code, never stderr or an RPC error message.
export class McpTransportError extends Error {
  constructor(transportCode,message){super(message);this.transportCode=transportCode}
}
export class McpClient {
  constructor({ command, args = [], cwd, env, log = () => {}, onStderr = null, onDisconnect = null }) {
    this.cfg = { command, args, cwd, env, log, onStderr, onDisconnect }
    this.proc = null
    this.buf = ''
    this.nextId = 1
    this.pending = new Map()
    this.stderr = ''
    this.starting = null
    this.children = new Set()
    this.closing = false
    this.shutdownJob = null
  }

  get running() { return Boolean(this.proc) }

  async start() {
    if(this.closing)throw new McpTransportError('worker-closed','MCP 已关闭，不再启动')
    if (this.starting) return this.starting
    if (this.proc) return
    this.starting = (async () => {
      const { command, args, cwd, env, log, onStderr } = this.cfg
      try{this.proc = spawn(command, args, {
        cwd,
        env: { ...process.env, ...(env || {}) },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })}catch(error){throw new McpTransportError('spawn-failed',String(error?.message||error))}
      const child=this.proc
      const tracked=trackChildClose(child);this.children.add(tracked)
      void tracked.done.then(()=>this.children.delete(tracked))
      this.buf='';this.stderr=''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk) => {if(this.proc===child)this.#onData(chunk)})
      this.proc.stderr.setEncoding('utf8')
      this.proc.stderr.on('data', (c) => {
        if(this.proc!==child)return
        this.stderr = (this.stderr + c).slice(-4000)
        // Owner Debug parses only fixed, allowlisted progress markers; never
        // expose arbitrary Python stderr or frame/model output in the UI.
        if (typeof onStderr === 'function') { try { onStderr(c) } catch {} }
      })
      const rejectPending = (reason,transportCode) => {
        for (const [id,request] of this.pending){if(request.child===child){this.pending.delete(id);request.reject(new McpTransportError(transportCode,reason))}}
        if (this.proc === child) {
          this.proc = null
          if(!this.closing)try{this.cfg.onDisconnect?.(this)}catch{}
        }
      }
      child.on('error', (e) => {
        log(`MCP 子进程启动失败：${e?.message ?? e}`)
        rejectPending(`MCP 子进程无法启动：${e?.message ?? e}`,'spawn-failed')
      })
      // A command bridge may exit or close stdin before initialize finishes.
      // Socket EPIPE is an asynchronous event, not a synchronous write throw.
      child.stdin.on('error',()=> {
        rejectPending('MCP 标准输入已关闭，通信结果未知','send-failed')
        try{child.kill()}catch{}
      })
      // Pipes can still contain the final JSON-RPC response at the `exit` event,
      // especially on Windows. `close` fires only after stdio is drained.
      child.on('close', (code) => {
        log(`MCP 子进程关闭（code=${code}）`)
        rejectPending(`MCP 子进程关闭（code=${code}）${this.stderr ? '：' + this.stderr.slice(-300) : ''}`,'worker-closed')
      })
      try{await this.#request('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: PKG.name || 'dsh-bili-scroll', version: PKG.version || '0.0.0' },
      })
      if(this.proc!==child)throw new McpTransportError('worker-closed','MCP 初始化已取消')
      this.#notify('notifications/initialized', {})
      log('MCP 已就绪')
      }catch(error){if(this.proc===child)this.stop();throw error}
    })()
    try { await this.starting } finally { this.starting = null }
  }

  stop() {
    const child=this.proc
    this.proc=null
    for(const [id,request] of this.pending){if(request.child===child){this.pending.delete(id);request.reject(new McpTransportError('worker-closed','MCP 已停止'))}}
    try { child?.kill() } catch { /* 已经没了 */ }
  }

  // Permanent instance disposal. Unlike stop(), this cannot restart and
  // includes older children whose kill was requested before close arrived.
  // The outer shutdown coordinator owns the deadline, not a fake close.
  shutdown(){
    if(this.shutdownJob)return this.shutdownJob
    this.closing=true
    this.stop()
    const children=[...this.children]
    for(const row of children)if(!row.isClosed()&&row.child.exitCode===null&&row.child.signalCode===null&&!row.child.killed){try{row.child.kill()}catch{}}
    this.shutdownJob=Promise.all(children.map(row=>row.done)).then(()=>true)
    return this.shutdownJob
  }

  // One-shot clients must release the child before callers remove their
  // temporary MCP script/overlay directories on Windows. Bounded fail-closed
  // cleanup avoids hanging a management action if the OS never signals close.
  async stopAndWait({timeoutMs=3000}={}) {
    const children=[...this.children]
    if(!children.length)return
    this.stop()
    let timer
    try{
      await Promise.race([Promise.all(children.map(row=>row.done)),new Promise(resolve=>{timer=setTimeout(resolve,timeoutMs)})])
    }finally{clearTimeout(timer)}
  }

  // Read only the advertised tools over the same initialized stdio stream.
  async listToolNames() {
    await this.start()
    const names=[],seen=new Set()
    let cursor
    do{
      const reply=await this.#request('tools/list',cursor?{cursor}:{})
      if(!Array.isArray(reply?.tools))throw new McpTransportError('rpc-error','MCP 工具目录不可读')
      names.push(...reply.tools.map(tool=>tool?.name))
      cursor=reply.nextCursor
      if(cursor!=null){
        if(typeof cursor!=='string'||!cursor||seen.has(cursor)||seen.size>=16)
          throw new McpTransportError('rpc-error','MCP 工具目录分页异常')
        seen.add(cursor)
      }
    }while(cursor)
    return names
  }

  /** 调一个 MCP 工具：能解析成 JSON 就返回对象，否则返回字符串 */
  async call(name, args = {}, { timeoutMs = 180000, beforeRequest = null } = {}) {
    await this.start()
    // A newly spawned client may still be initializing. Consume a host-owned
    // write proof only at the synchronous JSON-RPC request boundary.
    if(beforeRequest){
      if(this.starting)await this.starting
      if(!this.proc?.stdin?.writable||beforeRequest(name,args)!==true)throw Error('精确写入凭据失效，未提交')
    }
    const result = await this.#request('tools/call', { name, arguments: args }, timeoutMs)
    const text = (result?.content ?? []).map((c) => c?.text ?? '').join('\n').trim()
    if (result?.isError) throw new McpTransportError('tool-error',text || `MCP 工具 ${name} 报错`)
    try { return text ? JSON.parse(text) : {} } catch { return text }
  }

  #onData(chunk) {
    this.buf += chunk
    let idx
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, idx).trim()
      this.buf = this.buf.slice(idx + 1)
      if (!line) continue
      let msg
      try { msg = JSON.parse(line) } catch { continue }   // 非 JSON 行（有些库会往 stdout 打日志）忽略
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) p.reject(new McpTransportError('rpc-error',msg.error?.message ? String(msg.error.message) : JSON.stringify(msg.error)))
        else p.resolve(msg.result)
      }
    }
  }

  #send(obj) {
    if (!this.proc?.stdin?.writable) throw new McpTransportError('send-failed','MCP 子进程不在运行')
    this.proc.stdin.write(JSON.stringify(obj) + '\n')
  }

  #notify(method, params) { this.#send({ jsonrpc: '2.0', method, params }) }

  #request(method, params, timeoutMs = 60000) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new McpTransportError(method==='initialize'?'initialize-timeout':'request-timeout',`MCP ${method} 超时（${timeoutMs}ms）${this.stderr ? '：' + this.stderr.slice(-200) : ''}`))
      }, timeoutMs)
      this.pending.set(id, {
        child:this.proc,
        resolve: (v) => { clearTimeout(timer); resolve(v) },
        reject: (e) => { clearTimeout(timer); reject(e) },
      })
      try { this.#send({ jsonrpc: '2.0', id, method, params }) } catch (e) {
        clearTimeout(timer); this.pending.delete(id); reject(e)
      }
    })
  }
}
