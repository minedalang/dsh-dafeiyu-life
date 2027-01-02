// Host capability hints only. Never use these for manager authentication or account grants.
import {join,isAbsolute,dirname,resolve} from 'node:path'
import {existsSync,renameSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {probePythonRuntime} from './python-runtime-health.mjs'
import {spawnSync} from 'node:child_process'
import {McpClient} from './mcp.mjs'

// DSHM's shell wrapper prepends its own py-site. -I deliberately ignores
// PYTHONPATH, so restore only that location for the wrapper and native layout.
function sandboxRoot(env){
  const home=env?.DSHM_SANDBOX_HOME
  return typeof home==='string'&&isAbsolute(home)&&resolve(home)!=='/'?resolve(home):''
}
// Fixed sandbox locations only. A phone may have the signed binary but
// no /system/bin/sh for the host wrapper. Never interpret wrapper contents.
function nativeBins(env){
  const root=sandboxRoot(env)
  return root?['bin','python/bin','toolchain/python/bin','toolchains/python/bin'].map(s=>join(root,s)):[]
}
function nativeCandidates(env){
  return nativeBins(env).flatMap((dir,i)=>[
    'python3.12','python3.13','python3.11','python3.10',...(i?['python3','python']:[])
  ].map(n=>join(dir,n)))
}
function directHost(path,env){
  return typeof path==='string'&&isAbsolute(path)&&nativeCandidates(env).includes(resolve(path))
}
// Return only the plugin's actual selection. A configured missing
// runtime must fail the normal DSH probe, never select a stale venv.
export function dshmStudyPython(selected,managed){
  if(!isAbsolute(selected))return
  if(selected!==managed)return {command:selected,source:'configured'}
  if(existsSync(managed))return {command:managed,source:'managed'}
}
export function dshmPythonEnv(path,env=process.env){
  if(!directHost(path,env))return env
  // Match the host wrapper for actual MCP / QR execution. Do not inherit
  // unrelated search paths for a bare interpreter.
  return {...env,PYTHONPATH:hostSite(path,env)}
}
// Only plugin-owned workers speak the private stdio subset. Never pass this
// flag to external agent overlays, which need full FastMCP schemas.
export function dshmWorkerEnv(python,env){
  return {...dshmPythonEnv(python,env),BILI_DSHM_INTERNAL_STDIO:'1'}
}
export function hostSite(path,env){
  const home=sandboxRoot(env)
  return home&&(directHost(path,env)||['python3','python'].some(name=>resolve(path)===join(home,'bin',name)))?join(home,'py-site'):''
}

// Python -I ignores PYTHONPATH. Pass only the recognized host site as a
// separate argument; keep the probe text fixed and its original argv intact.
export function isolatedProbeArgs(python,env,source,...args){
  const site=isDshmRuntime({env})?hostSite(python,env):''
  if(!site)return ['-I','-c',source,...args]
  const setup=`import sys
pos=next((i for i,p in enumerate(sys.path) if p.endswith(('/site-packages','/dist-packages'))),len(sys.path))
sys.path.insert(pos,sys.argv.pop())
`
  return ['-I','-B','-c',setup+source,...args,site]
}

// Exact main JS adapter surface of the reviewed Python server. No calls or grants.
export const mainMcpCatalog=Object.freeze([
  'bili_login','bili_login_check','bili_check_credential','bili_search',
  'bili_home_recommendations','bili_discussion_note','bili_comments','bili_comment_thread',
  'bili_subtitle','bili_watch_video','bili_danmaku','bili_video_info',
  'bili_vision_selftest','bili_preview_vision','bili_preview_observation','bili_identity_memory_recall',
  'bili_meme_search','bili_meme_remember','bili_meme_observe','bili_creator_encounter',
  'bili_creator_relation_status','bili_follow_creator','bili_follow_dm_contact','bili_unfollow_creator',
  'bili_unfollow_dm_contact','bili_video_like','bili_video_like_manual','bili_video_collect_manual',
  'bili_follow_creator_manual','bili_unfollow_creator_manual','bili_video_info_by_aid','bili_dynamic_info',
  'bili_dynamic_comment_context','bili_dynamic_reply_inbox','bili_dynamic_comment_manual','bili_reply_manual',
  'bili_send_message_manual','bili_reply_existing_dm_manual','bili_video_collect','bili_fish_created_folders',
  'bili_favorite_folder_delete','bili_session_watch_mark','bili_ledger_read','bili_ledger_mark',
  'bili_report_read','bili_digest_append','bili_transcribe_safe','bili_comment_meme_list',
  'bili_comment_meme_search','bili_comment_consideration','bili_reply','bili_crawl',
  'bili_video_zones','bili_hot_videos','bili_hot_buzzwords','bili_weekly_hot',
  'bili_rank','bili_user_info','bili_user_videos','bili_user_dynamics',
  'bili_favorite_lists','bili_favorite_content','bili_send_message','bili_send_observation_image',
  'bili_unread_messages','bili_received_replies','bili_received_at_and_likes',
])

// An importable one-shot Python bridge need not support interactive pipes.
// No business tool runs here and no child output is returned to the UI.
export async function verifyDshmTransport({python,cwd,env,script,makeClient=opts=>new McpClient(opts)}){
  const required=mainMcpCatalog
  const client=makeClient({command:python,args:[script],cwd,
    env:{...dshmWorkerEnv(python,env),BILI_DUTY_HOME:cwd,BILI_MCP_TOOLS:'',BILI_DUTY_VIDEO_PICK_FLOW:'0',BILI_JS_MCP_ADAPTER:'1',PYTHONDONTWRITEBYTECODE:'1'}})
  let timer
  try{
    const names=await Promise.race([client.listToolNames(),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('DSHM MCP 工具目录核验超时')),60000)
    })])
    return names.length===required.length&&required.every(name=>names.includes(name))?'verified':'tools-missing'
  }catch{return 'stdio-failed'}
  finally{clearTimeout(timer);await client.stopAndWait()}
}

// Only explicit installation may switch interpreters. A stale configured
// interpreter can pass every import but fail interactive RPC. Try the actual
// sandbox wrapper and installed native commands, without rebuilding or publishing an unverified path.
export async function confirmDshmPython({prepared,explicit,version,cwd,env,script,integrity,
  stamp,verify=verifyDshmTransport,probe=probePythonRuntime,inspect=probeDshmModules}){
  const exchange=async path=>{
    const before=stamp(path)
    const transport=integrity()?await verify({python:path,cwd,env,script}):'integrity-failed'
    if(stamp(path)!==before)throw Error('DSHM 运行环境在通信核验期间变化，请重试安装。')
    return {path,transport,stamp:before}
  }
  const original=await exchange(prepared.path)
  const {transport}=original
  const home=sandboxRoot(env)
  const wrapper=home&&join(home,'bin','python3')
  if(!explicit&&prepared.source==='host'&&wrapper&&
    (transport==='stdio-failed'||transport==='tools-missing')){
    for(const path of [wrapper,...nativeCandidates(env).filter(p=>existsSync(p))]){
      if(resolve(prepared.path)===path)continue
      const candidate=dshmPython({explicit:path,version,cwd,env,probe})
      if(!candidate.ok||!inspect(path,{cwd,env}).ok)continue
      const alternative=await exchange(path)
      if(alternative.transport==='verified')return alternative
      if(alternative.transport==='integrity-failed')return {...original,transport:alternative.transport}
    }
  }
  return original
}

export function isDshmRuntime({platform=process.platform,arch=process.arch,env=process.env,execPath=process.execPath}={}){
  if(platform==='ohos'||platform==='harmonyos'||platform==='openharmony')return true
  return platform==='linux'&&arch==='arm64'&&
    (String(env.DSHM_RUNTIME_ROOT||'').startsWith('/')||sandboxRoot(env).startsWith('/data/storage/el2/')||execPath.startsWith('/data/storage/el1/bundle/')||
      String(env.HOME||'').startsWith('/data/storage/el2/base/'))
}

function hostBinDirs(env,cwd,venv='',python=false){
  return [...new Set([sandboxRoot(env)&&join(sandboxRoot(env),'bin'),env.DSHM_RUNTIME_ROOT&&join(env.DSHM_RUNTIME_ROOT,'bin'),
    env.PYTHONHOME&&isAbsolute(env.PYTHONHOME)&&join(env.PYTHONHOME,'bin'),...(python?nativeBins(env):[]),...(env.PATH||'').split(':')]
    .filter(d=>d&&isAbsolute(d)&&resolve(d)!==resolve(cwd)&&(!venv||resolve(d)!==dirname(venv))).map(d=>resolve(d)))]
}

// Prefer the signed interpreter supplied by DSHM, including versioned commands.
// Never download or copy an interpreter, or search the project cwd.
export function dshmPython({explicit='',version='',configured='',venv='',cwd=process.cwd(),env=process.env,probe=probePythonRuntime}){
  const candidates=explicit?[explicit]:[env.DSHM_PYTHON,configured,...hostBinDirs(env,cwd,venv,true).flatMap(d=>['python3','python','python3.12','python3.13','python3.11','python3.10'].map(n=>join(d,n)))]
  const failures=new Set(),starts=new Set()
  let reason='python-executable-missing'
  for(const path of new Set(candidates)){
    if(typeof path!=='string'||!isAbsolute(path)||(venv&&resolve(path)===resolve(venv))||dirname(resolve(path))===resolve(cwd))continue
    const r=probe(path,{cwd,env,timeoutMs:8000})
    if(r.ok&&(!version||r.version?.join('.')===version.split('.').slice(0,2).join('.')))return {ok:true,path,version:r.version}
    if(['EACCES','EPERM','ENOENT','ENOEXEC'].includes(r.startCode)){
      const root=sandboxRoot(env)
      const label=root&&[...nativeCandidates(env),join(root,'bin','python'),join(root,'bin','python3')].includes(resolve(path))
        ?resolve(path).slice(root.length+1):'other'
      starts.add(label+'='+r.startCode)
    }
    if(r.startCode==='ENOENT')failures.add('loader-missing')
    if(['EACCES','EPERM'].includes(r.startCode))failures.add('exec-denied')
    if(r.startCode==='ENOEXEC')failures.add('exec-format')
    if(r.ok)reason='python-version-unsupported'
    else if(reason==='python-executable-missing'&&r.reason)reason=r.reason
  }
  return {ok:false,reason,...(failures.size?{failures:[...failures],starts:[...starts]}:{})}
}

const modules=['sqlite3','ssl','bilibili_api','bilibili_api.login_v2','bilibili_api.utils.picture','bilibili_api.video_uploader','qrcode','PIL.Image','aiohttp']
const checkSource=`
import importlib, io, json, sys
if len(sys.argv)>1 and sys.argv[1]:
 # Match the wrapper's precedence over installed packages, never over stdlib.
 pos=next((i for i,p in enumerate(sys.path) if p.endswith(('/site-packages','/dist-packages'))),len(sys.path))
 sys.path.insert(pos,sys.argv[1])
mods=${JSON.stringify(modules)}
for name in mods:
 try: importlib.import_module(name)
 except Exception as exc:
  print("DSHM_IMPORT_FAILED:"+json.dumps({"module":name,"type":type(exc).__name__}))
  sys.exit(42)
try:
 import sqlite3, ssl, qrcode
 from bilibili_api import video, search, comment, Credential, dynamic, opus, hot, rank, user, session, favorite_list
 from bilibili_api.login_v2 import QrCodeLogin, QrCodeLoginEvents
 from bilibili_api.utils.picture import Picture
 from bilibili_api.video_uploader import VideoUploader, VideoUploaderPage, VideoMeta, Lines
 with sqlite3.connect(":memory:") as db:
  assert db.execute("select 1").fetchone()==(1,)
 ssl.create_default_context()
 buf=io.BytesIO()
 qrcode.make("DSHM offline probe").save(buf,format="PNG")
 assert buf.getvalue().startswith(b"\\x89PNG")
except Exception as exc:
 print("DSHM_IMPORT_FAILED:"+json.dumps({"module":"runtime-smoke","type":type(exc).__name__}))
 sys.exit(43)
print("DSHM_IMPORT_OK")
`
// Actual imports and offline operations catch unsigned/incompatible extensions.
// Report only known module names and exception class, not filesystem or secrets.
export function probeDshmModules(path,{cwd,env,run=spawnSync}={}){
  try{
    const site=hostSite(path,env||process.env)
    const result=run(path,['-I','-B','-c',checkSource,...(site?[site]:[])],{cwd,env,windowsHide:true,shell:false,encoding:'utf8',timeout:15000,maxBuffer:65536})
    if(!result.error&&result.status===0&&String(result.stdout||'').trim().endsWith('DSHM_IMPORT_OK'))return {ok:true,reason:'healthy'}
    const row=String(result.stdout||'').match(/^DSHM_IMPORT_FAILED:(\{[^\r\n]{1,200}\})$/m)
    if(row){
      const {module,type}=JSON.parse(row[1])
      if([...modules,'runtime-smoke'].includes(module)&&typeof type==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,48}$/.test(type))
        return {ok:false,reason:'dshm-import-failed',module,type}
    }
    return {ok:false,reason:result.error?.code==='EACCES'||result.error?.code==='EPERM'?'dshm-exec-denied':result.error?.code==='ETIMEDOUT'?'dshm-probe-timeout':'dshm-import-failed'}
  }catch{return {ok:false,reason:'dshm-import-failed'}}
}
export const verifyDshmModules=(path,opts)=>probeDshmModules(path,opts).ok

// A wrapper that always uses the host prefix must never receive pip install.
// Even when the signed base is linked, require Python itself to prove isolation.
export function verifyDshmVenv(path,root,{cwd,env,run=spawnSync}={}){
  try{
    const r=run(path,['-I','-B','-c','import os,sys; print("DSHM_VENV_OK" if sys.prefix!=sys.base_prefix and os.path.realpath(sys.prefix)==os.path.realpath(sys.argv[1]) else "DSHM_VENV_BAD")',root],
      {cwd,env,windowsHide:true,shell:false,encoding:'utf8',timeout:8000,maxBuffer:4096})
    return !r.error&&r.status===0&&String(r.stdout||'').trim()==='DSHM_VENV_OK'
  }catch{return false}
}

// Only call from the explicit installation job. Reuse host-installed native
// packages in place; otherwise install missing packages into a linked,
// isolated venv. The old venv is preserved until the new path is verified.
export async function prepareDshmMainPython({explicit='',version='',configured='',venvRoot,cwd,env,requirements,mirrors,spawn,stage,log,
  probe=probePythonRuntime,inspect=probeDshmModules,isolated=verifyDshmVenv,exists=existsSync,rename=renameSync}){
  const venv=join(venvRoot,'bin','python'),options={cwd,env,timeoutMs:8000}
  let base=dshmPython({explicit,version,configured,venv,cwd,env,probe})
  const describe=r=>[r.reason,r.module,r.type].filter(Boolean).join(' / ')
  const check=path=>{
    const r=probe(path,options)
    return r.ok?inspect(path,options):r
  }
  const accepted=(path,source)=>({ok:true,path,source,finish:()=>{}})
  stage('environment',1)
  if(base.ok){
    const host=check(base.path)
    if(host.ok){
      log('DSHM：宿主 Python 及 B站 / SQLite / TLS / 二维码实际检查通过，直接使用宿主环境。\n')
      stage('packages',2);stage('verifying',3)
      return accepted(base.path,'host')
    }
    log('DSHM 宿主依赖检查：'+describe(host)+'。尝试复用原生模块并隔离安装缺失包。\n')
    // The old configured Python may still start after a host update, but lack
    // the new sandbox packages. Try the host's own wrapper before rebuilding.
    const wrapper=sandboxRoot(env)&&join(sandboxRoot(env),'bin','python3')
    if(!explicit&&wrapper&&wrapper!==base.path&&exists(wrapper)){
      const candidate=dshmPython({explicit:wrapper,version,venv,cwd,env,probe})
      if(candidate.ok){
        if(check(wrapper).ok){
          log('DSHM：宿主新工具链实际检查通过，保留旧环境。\n')
          stage('packages',2);stage('verifying',3)
          return accepted(wrapper,'host')
        }
        base=candidate
      }
    }
  }
  // A command bridge may answer the stdlib probe but lack native packages.
  // Prefer an already complete native environment before modifying a venv.
  if(base.ok&&!explicit){
    for(const path of nativeCandidates(env)){
      if(path===base.path||!exists(path))continue
      const candidate=dshmPython({explicit:path,version,venv,cwd,env,probe})
      if(candidate.ok&&inspect(path,options).ok){
        stage('packages',2);stage('verifying',3)
        return accepted(path,'host')
      }
    }
  }
  if(!explicit&&!version&&exists(venv)&&isolated(venv,venvRoot,options)&&check(venv).ok){
    stage('packages',2);stage('verifying',3)
    return accepted(venv,'venv')
  }
  if(!base.ok){
    const hints={'loader-missing':'文件存在但启动时找不到解释器或加载器，请核对包装器所需的 shell 和工具链。',
      'exec-denied':'系统拒绝启动候选程序，请核对宿主原生 Python 的签名与执行权限。',
      'exec-format':'候选程序格式不可执行，请核对设备架构和工具链。'}
    const detail=(base.failures||[]).map(k=>k+'：'+hints[k]).join(' ')
    if(base.starts?.length)log('DSHM 启动诊断（沙箱相对位置） '+base.starts.join(' / ')+'。\n')
    return {ok:false,reason:'DSHM 未找到可执行的宿主 Python 3.10–3.13 与 SQLite（'+base.reason+'）。'+detail+
      '完整 MCP 需要双向通信，单次命令桥不能代替。若页面显示鸿蒙基础模式，可直接扫码，无需重复安装。'}
  }
  let backup='',creating=false,settled=false
  const finish=success=>{
    if(settled)return
    settled=true
    if(success)return
    try{
      if(creating&&exists(venvRoot))rename(venvRoot,venvRoot+'.failed-'+randomUUID())
      if(backup)rename(backup,venvRoot)
    }catch{log('DSHM 原虚拟环境备份仍保留，需停机检查恢复。\n')}
  }
  const fail=reason=>{finish(false);return {ok:false,reason}}
  try{
    if(exists(venvRoot)){
      const saved=venvRoot+'.previous-'+randomUUID()
      rename(venvRoot,saved);backup=saved
    }
    creating=true
    // A copied OHOS executable can lose its trusted installation context.
    const code=await spawn(base.path,['-m','venv','--symlinks','--system-site-packages','--without-pip',venvRoot])
    if(code!==0||!exists(venv)||!isolated(venv,venvRoot,options))return fail('DSHM 隔离环境创建或前缀校验失败；需要宿主提供可用 venv 或完整签名依赖。')
    stage('packages',2)
    let health=check(venv)
    if(!health.ok){
      // ensurepip runs only inside the verified isolated prefix.
      if(await spawn(venv,['-m','pip','--version'])!==0&&await spawn(venv,['-m','ensurepip','--default-pip'])!==0)
        return fail('DSHM 缺少可用 pip / ensurepip；请由宿主随签名 Python 提供。')
      if(!isolated(venv,venvRoot,options))return fail('DSHM 虚拟环境前缀已变化，停止安装。')
      const args=['-m','pip','install','--only-binary=:all:','--disable-pip-version-check','--timeout','30','--retries','1','-r',requirements]
      const wheelhouse=String(env.DSHM_BILI_WHEELHOUSE||'')
      if(wheelhouse&&!isAbsolute(wheelhouse))return fail('DSHM_BILI_WHEELHOUSE 必须是宿主提供的绝对路径。')
      const sources=wheelhouse?[['--no-index','--find-links',wheelhouse]]:mirrors.map(m=>['-i',m])
      let packagesInstalled=false
      for(const source of sources){
        const result=await spawn(venv,[...args,...source])
        if(result===124)break
        health=check(venv)
        if(result===0&&health.ok){packagesInstalled=true;break}
        log('DSHM 安装后检查：'+describe(health)+'。\n')
      }
      if(!packagesInstalled)return fail('DSHM 依赖安装或实际导入失败（'+describe(health)+'）。请由宿主补齐签名模块及完整离线 wheel 包（包括 qrcode-terminal 纯 Python wheel）。')
    }
    stage('verifying',3)
    health=check(venv)
    if(!isolated(venv,venvRoot,options)||!health.ok)return fail('DSHM 依赖未通过实际运行校验（'+describe(health)+'）。鸿蒙原生扩展必须由宿主提供可加载的签名版本；请查看工具链诊断。')
    return {ok:true,path:venv,source:'venv',finish}
  }catch(error){finish(false);throw error}
}

// Host-owned signed llama-server, never a desktop Linux archive. The OS
// enforces code signing; --version only proves this process can execute it.
export function dshmLlamaServer({cwd,env=process.env,run=spawnSync,exists=existsSync}){
  const explicit=String(env.DSHM_LLAMA_SERVER||'')
  const candidates=explicit?[explicit]:hostBinDirs(env,cwd).map(d=>join(d,'llama-server'))
  for(const path of new Set(candidates)){
    if(!isAbsolute(path)||dirname(resolve(path))===resolve(cwd)||!exists(path))continue
    try{
      const cleanEnv=Object.fromEntries(Object.entries(env).filter(([k])=>!k.toUpperCase().startsWith('LLAMA_ARG_')))
      const r=run(path,['--version'],{cwd:dirname(path),env:cleanEnv,encoding:'utf8',shell:false,windowsHide:true,timeout:5000,maxBuffer:65536})
      if(!r.error&&r.status===0&&/version/i.test(String(r.stdout||'')+' '+String(r.stderr||'')))return path
    }catch{}
  }
  return ''
}

// Unlike find_spec, this rejects a present but unloadable native extension.
export function probeHostAsr(python,{cwd,env=process.env}={}){
  const modules=['faster_whisper','ctranslate2','av','yt_dlp']
  try{
    const result=spawnSync(python,['-I','-B','-c',`
import sys, importlib
if sys.argv[1]:
 pos=next((i for i,p in enumerate(sys.path) if p.endswith(('/site-packages','/dist-packages'))),len(sys.path))
 sys.path.insert(pos,sys.argv[1])
for name in ${JSON.stringify(modules)}:
 try:importlib.import_module(name)
 except Exception:
  print('ASR_MISSING:'+name)
  sys.exit(42)
from faster_whisper import WhisperModel
print('ASR_READY')
`,hostSite(python,env)],{env,cwd,timeout:15000,maxBuffer:65536,encoding:'utf8',windowsHide:true})
    if(!result.error&&result.status===0&&result.stdout.trim().endsWith('ASR_READY'))
      return {ok:true,reason:'healthy',missingModules:[]}
    const missing=modules.filter(name=>result.stdout?.trim().endsWith('ASR_MISSING:'+name))
    return {ok:false,reason:'dshm-asr-import-failed',missingModules:missing}
  }catch{return {ok:false,reason:'dshm-asr-unavailable',missingModules:[]}}
}
