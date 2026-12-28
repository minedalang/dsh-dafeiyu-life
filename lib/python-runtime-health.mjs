import {spawnSync} from 'node:child_process'
import {existsSync,statSync,readFileSync} from 'node:fs'
import {dirname,join,basename} from 'node:path'

const safeModules=rows=>[...new Set((Array.isArray(rows)?rows:[]).filter(x=>typeof x==='string'&&/^[A-Za-z_][A-Za-z0-9_.]{0,80}$/.test(x)))].slice(0,16)

/**
 * Inspect the base interpreter recorded by a managed venv without changing it.
 * A uv trampoline can exist as a file while its `home` interpreter is gone.
 */
export function inspectPythonVenvBase(python,{platform=process.platform,exists=existsSync,read=readFileSync}={}){
  const p=String(python||'')
  const expected=platform==='win32'?['python.exe','pythonw.exe']:['python']
  if(!expected.includes(basename(p).toLowerCase()))return {ok:true,checked:false,reason:'not-a-standard-venv-python-path'}
  const venvRoot=dirname(dirname(p)),cfg=join(venvRoot,'pyvenv.cfg')
  if(!exists(cfg))return {ok:true,checked:false,reason:'venv-config-not-found'}
  let content
  try{content=String(read(cfg,'utf8'))}catch{return {ok:false,checked:true,reason:'venv-config-unreadable'}}
  const home=/^\s*home\s*=\s*(.+?)\s*$/im.exec(content)?.[1]
  if(!home)return {ok:true,checked:true,reason:'base-home-not-declared'}
  const version=/^\s*version\s*=\s*(3\.(?:10|11|12|13))(?:\.\d+)?\s*$/im.exec(content)?.[1]
  const candidates=platform==='win32'?[join(home,'python.exe')]:[join(home,'python'),join(home,'python3'),...(version?[join(home,'python'+version)]:[])]
  if(candidates.some(exists))return {ok:true,checked:true,reason:'base-interpreter-present'}
  return {ok:false,checked:true,reason:'base-interpreter-missing'}
}

const sourceFor=modules=>{
  const names=JSON.stringify(modules)
  return `import sys,sqlite3,importlib.util,json\nmods=${names}\nmissing=[]\nfor name in mods:\n try:\n  if importlib.util.find_spec(name) is None: missing.append(name)\n except (ImportError,ValueError,AttributeError): missing.append(name)\nout={'version':[sys.version_info.major,sys.version_info.minor],'sqlite':sqlite3.sqlite_version,'missing':missing}\nprint('DSH_PYTHON_HEALTH:'+json.dumps(out,separators=(',',':')))\nsys.exit(0 if not missing else 42)\n`
}

/** Read-only interpreter execution probe. It never installs, edits or repairs a runtime. */
export function probePythonRuntime(python,{requiredModules=[],cwd,env=process.env,timeoutMs=2500,spawnImpl=spawnSync,platform=process.platform,exists=existsSync}={}){
  const path=String(python||'').trim(),modules=safeModules(requiredModules)
  if(!path)return {ok:false,reason:'python-path-missing',missingModules:modules}
  if(!exists(path))return {ok:false,reason:'python-executable-missing',missingModules:modules}
  const base=inspectPythonVenvBase(path,{platform,exists})
  if(!base.ok)return {ok:false,reason:base.reason,missingModules:modules}
  try{
    const result=spawnImpl(path,['-B','-I','-c',sourceFor(modules)],{cwd,env:{...env,PYTHONDONTWRITEBYTECODE:'1'},encoding:'utf8',shell:false,windowsHide:true,timeout:timeoutMs,maxBuffer:8192})
    if(result?.error)return {ok:false,reason:result.error.code==='ETIMEDOUT'?'python-probe-timeout':'python-process-start-failed',missingModules:modules,
      ...(['ENOENT','EACCES','EPERM','ENOEXEC'].includes(result.error.code)?{startCode:result.error.code}:{})}
    const match=/^DSH_PYTHON_HEALTH:(\{[^\r\n]{1,4096}\})$/m.exec(String(result?.stdout||''))
    // The probe itself uses exit 42 for a valid missing-module receipt.
    // Preserve that diagnostic instead of blaming every requested dependency.
    if(!match||![0,42].includes(result?.status))return {ok:false,reason:'python-runtime-or-dependency-check-failed',missingModules:modules}
    const receipt=JSON.parse(match[1]),version=receipt.version
    if(!Array.isArray(version)||version[0]!==3||version[1]<10||version[1]>13)return {ok:false,reason:'python-version-unsupported',version,missingModules:modules}
    if(!Array.isArray(receipt.missing)||receipt.missing.some(name=>!modules.includes(name))||(result.status===42&&!receipt.missing.length))return {ok:false,reason:'python-runtime-or-dependency-check-failed',missingModules:modules}
    if(receipt.missing.length)return {ok:false,reason:'python-modules-missing',version,missingModules:receipt.missing}
    return {ok:true,reason:'healthy',version,sqliteVersion:String(receipt.sqlite||'')}
  }catch{return {ok:false,reason:'python-runtime-probe-failed',missingModules:modules}}
}

/** Small TTL cache for synchronous readiness APIs; callers can explicitly clear it after installs. */
export function createCachedPythonRuntimeProbe({ttlMs=15000,requiredModules=[]}={}){
  let cached=null
  const probe=(python,options={})=>{
    const path=String(python||''),modules=safeModules(options.requiredModules??requiredModules)
    let signature=''
    try{const st=statSync(path);signature=[st.size,st.mtimeMs].join(':')}catch{}
    const key=JSON.stringify([path,signature,modules,options.cwd||'',options.cacheKey||''])
    if(cached&&cached.key===key&&Date.now()-cached.at<ttlMs)return cached.result
    const result=probePythonRuntime(path,{...options,requiredModules:modules})
    cached={key,at:Date.now(),result}
    return result
  }
  probe.clear=()=>{cached=null}
  return probe
}

/** Select an already-installed interpreter for the stdlib-only SQLite snapshot helper. */
export function probeSQLitePythonCandidates(candidates,{cwd,env=process.env,spawnImpl=spawnSync,timeoutMs=2500}={}){
  const checked=[],seen=new Set()
  const code="import sys,sqlite3; print('DSH_SQLITE_PYTHON:'+str(sys.version_info.major)+'.'+str(sys.version_info.minor)+':'+sqlite3.sqlite_version); sys.exit(0 if sys.version_info.major==3 and 10<=sys.version_info.minor<=13 else 43)"
  for(const raw of Array.isArray(candidates)?candidates:[]){
    const command=String(raw?.command||'').trim(),args=Array.isArray(raw?.args)?raw.args.filter(x=>typeof x==='string').slice(0,4):[],source=String(raw?.source||'candidate')
    const key=JSON.stringify([command,args]);if(!command||seen.has(key))continue;seen.add(key)
    try{
      const result=spawnImpl(command,[...args,'-B','-I','-c',code],{cwd,env:{...env,PYTHONDONTWRITEBYTECODE:'1'},encoding:'utf8',shell:false,windowsHide:true,timeout:timeoutMs,maxBuffer:2048})
      const match=/^DSH_SQLITE_PYTHON:(3\.\d{1,2}):([^\r\n]{1,80})$/m.exec(String(result?.stdout||''))
      if(!result?.error&&result?.status===0&&match)return {ok:true,command,args,source,version:match[1],sqliteVersion:match[2]}
      checked.push({source,reason:result?.error?.code==='ETIMEDOUT'?'timeout':result?.error?.code==='ENOENT'?'not-found':'not-usable'})
    }catch{checked.push({source,reason:'not-usable'})}
  }
  return {ok:false,reason:'no-usable-python-for-sqlite',checked}
}
