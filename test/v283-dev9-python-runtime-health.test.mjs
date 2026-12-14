import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {inspectPythonVenvBase,probePythonRuntime,createCachedPythonRuntimeProbe,probeSQLitePythonCandidates} from '../lib/python-runtime-health.mjs'

const healthy=modules=>({status:0,error:null,stdout:`DSH_PYTHON_HEALTH:${JSON.stringify({version:[3,12],sqlite:'3.45.1',missing:[]})}\n`})

test('dev179 detects a present uv trampoline whose pyvenv.cfg base interpreter is missing without spawning or repairing it',()=>{
 const root=fs.mkdtempSync(join(tmpdir(),'dsh-python-health-')),venv=join(root,'.venv'),python=join(venv,'Scripts','python.exe'),home=join(root,'uv-python','cpython-3.12-windows-x86_64-none')
 try{
  fs.mkdirSync(join(venv,'Scripts'),{recursive:true});fs.writeFileSync(python,'uv trampoline fixture');fs.writeFileSync(join(venv,'pyvenv.cfg'),`home = ${home}\nimplementation = CPython\nversion_info = 3.12\n`)
  let calls=0
  const base=inspectPythonVenvBase(python,{platform:'win32'})
  assert.equal(base.ok,false);assert.equal(base.reason,'base-interpreter-missing')
  const result=probePythonRuntime(python,{platform:'win32',requiredModules:['bilibili_api','mcp','qrcode'],spawnImpl:()=>{calls++;return healthy()}})
  assert.equal(result.ok,false);assert.equal(result.reason,'base-interpreter-missing');assert.equal(calls,0)
  assert.equal(fs.readFileSync(python,'utf8'),'uv trampoline fixture')
 }finally{fs.rmSync(root,{recursive:true,force:true})}
})

test('dev179 probes a real process and required modules rather than trusting site-packages directories',()=>{
 const root=fs.mkdtempSync(join(tmpdir(),'dsh-python-probe-')),python=join(root,'python.exe')
 try{
  fs.writeFileSync(python,'fixture executable')
  const calls=[]
  const ok=probePythonRuntime(python,{platform:'win32',requiredModules:['bilibili_api','mcp','qrcode'],cwd:root,spawnImpl:(command,args,options)=>{calls.push({command,args,options});return healthy()}})
  assert.equal(ok.ok,true);assert.equal(ok.sqliteVersion,'3.45.1');assert.equal(calls.length,1);assert.equal(calls[0].args[0],'-B');assert.equal(calls[0].args[1],'-I');assert.match(calls[0].args[3],/sqlite3/)
  const missing=probePythonRuntime(python,{platform:'win32',requiredModules:['mcp'],spawnImpl:()=>({status:42,stdout:'',error:null})})
  assert.equal(missing.ok,false);assert.equal(missing.reason,'python-runtime-or-dependency-check-failed')
 }finally{fs.rmSync(root,{recursive:true,force:true})}
})

test('missing-module exit 42 keeps the exact receipt and cannot report a healthy interpreter',()=>{
 const options={exists:()=>true,requiredModules:['mcp','qrcode']}
 const probe=(status,missing)=>probePythonRuntime('/fixture/python3',{...options,spawnImpl:()=>({status,stdout:'DSH_PYTHON_HEALTH:'+JSON.stringify({version:[3,12],sqlite:'3.45.1',missing})+'\n'})})
 const missing=probe(42,['qrcode']);assert.equal(missing.ok,false);assert.equal(missing.reason,'python-modules-missing');assert.deepEqual(missing.missingModules,['qrcode'])
 for(const result of [probe(42,[]),probe(42,['unexpected']),probe(1,['qrcode'])]){assert.equal(result.ok,false);assert.equal(result.reason,'python-runtime-or-dependency-check-failed')}
 assert.equal(probe(0,[]).ok,true)
})

test('dev179 SQLite helper selects an already-installed fallback interpreter without changing the managed venv',()=>{
 const calls=[]
 const result=probeSQLitePythonCandidates([
  {command:'C:/dsh/.venv/Scripts/python.exe',source:'managed-venv'},
  {command:'C:/Conda/python.exe',source:'configured-python'},
  {command:'py',args:['-3'],source:'windows-launcher'},
 ],{spawnImpl:(command,args)=>{
  calls.push({command,args})
  if(command.includes('.venv'))return {status:1,error:{code:'ENOENT'},stdout:''}
  if(command.includes('Conda'))return {status:0,error:null,stdout:'DSH_SQLITE_PYTHON:3.12:3.45.1\n'}
  return {status:1,error:{code:'ENOENT'},stdout:''}
 }})
 assert.equal(result.ok,true);assert.equal(result.command,'C:/Conda/python.exe');assert.equal(result.source,'configured-python');assert.equal(result.version,'3.12');assert.equal(calls.length,2)
})

test('dev179 cached readiness probe expires and can be explicitly invalidated',()=>{
 const probe=createCachedPythonRuntimeProbe({ttlMs:60000,requiredModules:['mcp']});let calls=0
 const spawnImpl=()=>{calls++;return healthy()}
 assert.equal(probe('python.exe',{platform:'linux',exists:()=>true,spawnImpl}).ok,true)
 assert.equal(probe('python.exe',{platform:'linux',exists:()=>true,spawnImpl}).ok,true);assert.equal(calls,1)
 probe.clear();assert.equal(probe('python.exe',{platform:'linux',exists:()=>true,spawnImpl}).ok,true);assert.equal(calls,2)
})

test('dev179 production routes use actual Python health and fallback SQLite interpreter probing',()=>{
 const source=fs.readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const consoleSource=fs.readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const nativeSource=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8')
 assert.match(source,/createCachedPythonRuntimeProbe/);assert.match(source,/venvRuntimeHealth\(\)\.ok===true/)
 assert.match(source,/probeSQLitePythonCandidates/);assert.match(source,/windows-python-launcher/)
 assert.match(source,/spawn\(python\.command, \[\.\.\.python\.args, '-B', '-I', sqliteHelper/)
 assert.match(source,/没有修改、重装或替换任何本机运行环境/)
 assert.match(consoleSource,/基础 Python（uv-python）不存在/)
 assert.match(nativeSource,/venvRuntimeHealth\?\.ok===false/)
})
