/**
 * Resolve a DSH executable without passing external prompts through a shell.
 *
 * Windows Desktop's dsh.cmd is a batch shim, not a Win32 executable. Node's
 * spawn(..., {shell:false}) fails with EINVAL on recent Windows/Node versions.
 * Never set shell:true: prompts can contain untrusted Bilibili text.
 * Instead use the documented Desktop native Electron + CLI dispatcher entry.
 */
import { existsSync } from 'node:fs'
import { dirname, extname, join, resolve, win32 } from 'node:path'

// Use native path semantics on Windows, also for Windows paths in tests.
const pathOps = input => /^[A-Za-z]:[\\/]|^\\\\/.test(input) ? win32 : {dirname,join,resolve}
const normalizedPath = value => String(value || '').replace(/\\/g,'/').toLowerCase()
const CORE_SUFFIX = '/node_modules/@deepseek-ai/dsh/lib/bin.js'

// Host-owned archive discovery before global Node/npm/PATH discovery. The
// existing explicit user override still takes precedence at the call site.
export function findCurrentDesktopDshCli({platform=process.platform, nodeExecutable=process.execPath, electron=process.versions.electron, pathExists=existsSync}={}) {
  if (platform!=='win32' || !electron || !nodeExecutable) return ''
  const ops=pathOps(nodeExecutable), asar=ops.join(ops.dirname(nodeExecutable),'resources','app.asar')
  for(const prefix of ['dsh','']) {
    const core=ops.join(asar,prefix,'node_modules','@deepseek-ai','dsh','lib','bin.js')
    if(pathExists(core))return core
  }
  return ''
}

export function makeSafeDshLaunch(file, {
  platform = process.platform,
  nodeExecutable = process.execPath,
  pathExists = existsSync,
} = {}) {
  const input = String(file || '').trim()
  if (!input) return { missing: true, hint: 'DSH CLI 路径为空' }
  const ext = extname(input).toLowerCase()
  if (platform === 'win32' && (ext === '.cmd' || ext === '.bat')) {
    const norm = input.replace(/\\/g, '/').toLowerCase()
    if (!norm.endsWith('/resources/runtime/cli/bin/dsh.cmd')) {
      return { missing: true, hint: '不能把 .cmd/.bat 作为 Node 子进程直接执行；请配置 DSH 的原生 .exe 或实际 .js 入口。禁止用 shell:true 传递视频或聊天文本。' }
    }
    // Official Desktop layout: <install>/resources/runtime/cli/bin/dsh.cmd
    const ops=pathOps(input)
    const root = ops.resolve(ops.dirname(input), '..', '..', '..', '..')
    const current=normalizedPath(ops.dirname(nodeExecutable))===normalizedPath(root)&&pathExists(nodeExecutable)
    const exe = current ? nodeExecutable : ops.join(root, 'DeepSeek Harness.exe')
    const resource = ops.join(root, 'resources')
    const asar = ops.join(resource, 'app.asar')
    const entry = ops.join(asar, 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js')
    // From the Electron Host, existsSync() supports ASAR paths; checking the
    // archive itself also supports environments without ASAR filesystem hooks.
    if (!pathExists(exe) || !(pathExists(entry) || pathExists(asar))) {
      return { missing: true, hint: '已找到 Desktop dsh.cmd，但未能确认匹配的 Electron 程序或 CLI 入口：' + exe + ' / ' + entry + '。请检查 Desktop 安装或升级。' }
    }
    return {
      command: exe,
      args: ['--expose-internals', entry],
      shell: false,
      env: { ELECTRON_RUN_AS_NODE: '1' },
      source: 'desktop-native',
    }
  }
  // Auto-discovered Desktop core bin.js is NOT the Desktop Host CLI. The
  // official dsh.cmd dispatches to dsh-desktop-host/lib/cli.js with
  // --expose-internals. Reuse that exact route without a shell, including
  // for vision subprocesses and the default-config probes.
  if (platform === 'win32' && (ext === '.js' || ext === '.mjs' || ext === '.cjs')) {
    const normalized=input.replace(/\\/g,'/'), lower=normalized.toLowerCase()
    const official='/resources/app.asar/dsh'+CORE_SUFFIX, next='/resources/app.asar'+CORE_SUFFIX
    const suffix=lower.endsWith(official)?official:lower.endsWith(next)?next:''
    if (suffix) {
      const root=normalized.slice(0,-suffix.length),ops=pathOps(input)
      const asar=ops.join(root,'resources','app.asar')
      const isNext=suffix===next
      const current=normalizedPath(ops.dirname(nodeExecutable))===normalizedPath(root)&&pathExists(nodeExecutable)
      // NEXT distributes its own desktop-cli.js, not the upstream Host CLI.
      // The real archive member must be visible; never substitute core bin.js
      // or the executable of a different installed Desktop edition.
      const exe=current?nodeExecutable:!isNext?ops.join(root,'DeepSeek Harness.exe'):''
      const entry=isNext?ops.join(asar,'lib','desktop-cli.js'):ops.join(asar,'dsh','node_modules','@deepseek-ai','dsh-desktop-host','lib','cli.js')
      if (!exe || !pathExists(exe) || !(pathExists(entry) || !isNext&&pathExists(asar)))
        return { missing:true,hint:'Desktop 内置 DSH CLI 未找到同一安装的 Electron / CLI 分发入口，请使用当前宿主插件管理。' }
      return { command:exe,args:['--expose-internals',entry],shell:false,
        env:{ELECTRON_RUN_AS_NODE:'1'},source:isNext?'desktop-next-native':'desktop-native' }
    }
  }
  if (ext === '.exe') return { command: input, args: [], shell: false }
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
    return { command: nodeExecutable, args: [input], shell: false }
  }
  if (platform === 'win32' && (ext === '.ps1' || ext === '.com')) {
    return { missing: true, hint: 'DSH CLI 需要可直接执行的 .exe 或 JS 入口，不支持将 PowerShell/批处理脚本当作可执行文件' }
  }
  if (platform === 'win32') {
    return { missing: true, hint: 'Windows 上未识别的 DSH CLI 入口：' + input + '。请使用 Desktop 自带的 dsh.cmd 或真实 .exe/.js。' }
  }
  // POSIX CLI scripts can be executable directly (shebang).
  return { command: input, args: [], shell: false }
}
