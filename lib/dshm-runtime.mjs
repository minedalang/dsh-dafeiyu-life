// Host capability hint only. Never use this for manager authentication or account grants.
import {join,isAbsolute,dirname,resolve} from 'node:path'
import {probePythonRuntime} from './python-runtime-health.mjs'
import {spawnSync} from 'node:child_process'

export function isDshmRuntime({platform=process.platform,arch=process.arch,env=process.env,execPath=process.execPath}={}){
  if(platform==='ohos'||platform==='harmonyos')return true
  return platform==='linux'&&arch==='arm64'&&
    (String(env.DSHM_RUNTIME_ROOT||'').startsWith('/')||execPath.startsWith('/data/storage/el1/bundle/')||
      String(env.HOME||'').startsWith('/data/storage/el2/base/'))
}

// Do not download desktop Linux executables into a Harmony application sandbox.
// Try only explicitly selected or host-provided interpreters, never the project cwd.
export function dshmPython({explicit='',version='',configured='',venv,cwd,env=process.env,probe=probePythonRuntime}){
  const dirs=[env.DSHM_RUNTIME_ROOT&&join(env.DSHM_RUNTIME_ROOT,'bin'),...(env.PATH||'').split(':')]
    .filter(d=>d&&isAbsolute(d)&&resolve(d)!==resolve(cwd)&&resolve(d)!==dirname(venv))
  const candidates=explicit?[explicit]:[configured,...dirs.flatMap(d=>['python3','python'].map(n=>join(d,n)))]
  let reason='python-executable-missing'
  for(const path of new Set(candidates)){
    if(!isAbsolute(path)||path===venv)continue
    const r=probe(path,{cwd,env,timeoutMs:8000})
    if(r.ok&&(!version||r.version.join('.')===version.split('.').slice(0,2).join('.')))return {ok:true,path}
    if(r.ok||r.reason!=='python-executable-missing')reason=r.ok?'python-version-unsupported':r.reason
  }
  return {ok:false,reason}
}

// Real imports also catch native wheels present on disk but unloadable on OHOS.
export function verifyDshmModules(path,{cwd,env,run=spawnSync}={}){
  try{
    const result=run(path,['-I','-B','-c','import sqlite3, bilibili_api, mcp.server, qrcode, PIL.Image, aiohttp; print("DSHM_IMPORT_OK")'],
      {cwd,env,windowsHide:true,shell:false,encoding:'utf8',timeout:15000,maxBuffer:65536})
    return !result.error&&result.status===0&&result.stdout.trim().endsWith('DSHM_IMPORT_OK')
  }catch{return false}
}
