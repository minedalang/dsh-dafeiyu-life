import {spawn} from 'node:child_process'
import {mkdtemp,writeFile,readFile,readdir,lstat,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,win32} from 'node:path'
import {createDiagnosticZip,createRuntimeLogArchive} from './runtime-log-archive.mjs'

// Invoke the existing exporter, not a second collection policy. No caller-controlled
// path, command, URL, cookie, arbitrary environment setting or output location.
const PAYLOAD="$ErrorActionPreference='Stop'; $s=[IO.File]::ReadAllText($env:BILI_EXPORT_SCRIPT,[Text.Encoding]::UTF8); $marker='# POWERSHELL_PAYLOAD_BEGIN'; $i=$s.LastIndexOf($marker); if($i -lt 0){throw 'Missing payload marker'}; Invoke-Expression $s.Substring($i+$marker.Length)"
const ARCHIVE=/^bili-duty-logs-\d{8}-\d{6}-\d{3}\.zip$/
const MAX_BYTES=128*1024*1024
export async function collectManagementDiagnostics({root,script,python='',snapshot,profile='business',platform=process.platform,spawnProcess=spawn,systemRoot=process.env.SystemRoot||'C:\\Windows',timeoutMs=300_000}={}){
 if(!['business','private'].includes(profile))throw Error('未知诊断导出范围。')
 const privateExport=profile==='private'
 if(platform!=='win32'&&(!['linux','darwin','android'].includes(platform)||privateExport))throw Error('当前平台暂不支持完整私人诊断，请使用电脑端导出工具。')
 const scriptInfo=await lstat(script).catch(()=>null)
 if(!scriptInfo?.isFile()||scriptInfo.isSymbolicLink())throw Error('原诊断导出器缺失或不安全。')
 const temporary=await mkdtemp(join(tmpdir(),'dafeiyu-management-diagnostics-'))
 try{
  const snapshotFile=join(temporary,'live-snapshot.json'),text=JSON.stringify(snapshot||null)
  if(Buffer.byteLength(text)>65536||snapshot?.ok!==true||snapshot.schemaVersion!==1)throw Error('实时诊断状态暂不可用。')
  await writeFile(snapshotFile,text,{flag:'wx',mode:0o600})
  const env={...process.env,BILI_EXPORT_SCRIPT:script,BILI_EXPORT_ROOT:root,BILI_EXPORT_DIR:temporary,BILI_EXPORT_PYTHON_ARG:python,BILI_EXPORT_STATUS_URL:'',BILI_EXPORT_LIVE_SNAPSHOT_FILE:snapshotFile,BILI_EXPORT_FULL_MEMORY:privateExport?'1':'0',BILI_EXPORT_EXCLUDE_PRIVATE:privateExport?'0':'1',BILI_EXPORT_MANAGEMENT_PRIVATE:privateExport?'1':'0',BILI_EXPORT_BINARY_EVIDENCE:'0',BILI_EXPORT_STRICT:'0',BILI_EXPORT_NO_PAUSE:'1',BILI_EXPORT_PORTABLE_SUMMARY:platform==='win32'?'0':'1'}
  if(platform!=='win32'){
   // Reuse the original collector's business/privacy projections, not a new state-tree export policy.
   // The portable package intentionally omits raw business trees and SQLite snapshots.
   const original=await readFile(script,'utf8'),match=original.match(/\$pythonBody = @'\r?\n([\s\S]*?)\r?\n'@/)
   if(!match)throw Error('原诊断收集器缺失。')
   if(!match[1].includes('BILI_EXPORT_PORTABLE_SUMMARY'))throw Error('原诊断收集器版本不兼容。')
   const helper=join(temporary,'collector.py'),generated=join(temporary,'collected')
   await writeFile(helper,match[1],{flag:'wx',mode:0o600})
   const exe=python||'python3'
   await new Promise((resolve,reject)=>{
    const child=spawnProcess(exe,[helper,root,generated,''],{env,shell:false,stdio:'ignore'});let timedOut=false
    const timer=setTimeout(()=>{timedOut=true;try{child.kill('SIGKILL')}catch{}},timeoutMs)
    child.once('error',()=>{clearTimeout(timer);reject(Error('无法启动原诊断收集器，请先检查 Python 运行依赖。'))})
    child.once('close',code=>{clearTimeout(timer);if(timedOut)reject(Error('运行诊断收集超时。'));else if(code!==0)reject(Error('运行诊断收集失败，请先导出简单日志。'));else resolve()})
   })
   const folder=join(generated,'_diagnostics'),entries=[]
   const logs=createRuntimeLogArchive(root)
   entries.push({name:'dafeiyu-simple-logs.zip',data:logs.bytes})
   let total=logs.bytes.length
   for(const name of (await readdir(folder)).sort()){
    if(!/^[a-zA-Z0-9_-]+\.json$/.test(name))continue
    const path=join(folder,name),st=await lstat(path)
    if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw Error('诊断文件不可用。')
    total+=st.size;if(total>MAX_BYTES-65536)throw Error('运行诊断超过网页 128 MiB 上限。')
    const data=await readFile(path);if(data.length!==st.size)throw Error('诊断文件大小不一致。')
    entries.push({name:'_diagnostics/'+name,data})
   }
   if(!entries.some(x=>x.name==='_diagnostics/diagnostic-coverage.json'))throw Error('未生成诊断覆盖报告。')
   entries.push({name:'_export_readme.txt',data:Buffer.from('跨平台运行诊断（摘要）\n包含原始运行日志 ZIP、原诊断收集器的业务摘要与实时状态。\n不包含完整原始业务目录、SQLite 快照、私人诊断；不等同 Windows 完整导出。\n原始日志仍可能含敏感信息，请核查后分享。\n')})
   const bytes=createDiagnosticZip(entries)
   if(bytes.length>MAX_BYTES)throw Error('诊断 ZIP 超过网页上限。')
   return {filename:'dafeiyu-portable-diagnostics.zip',bytes}
  }
  const exe=win32.join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  await new Promise((resolve,reject)=>{
   const child=spawnProcess(exe,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',PAYLOAD],{env,windowsHide:true,shell:false,stdio:'ignore'});let timedOut=false
   const timer=setTimeout(()=>{timedOut=true;try{child.kill()}catch{}},timeoutMs)
   child.once('error',()=>{clearTimeout(timer);reject(Error('无法启动原诊断导出器。'))})
   child.once('close',code=>{clearTimeout(timer);if(timedOut)reject(Error('诊断导出超时，请用原 BAT 工具重试。'));else if(code!==0)reject(Error('原诊断导出器执行失败，请用 BAT 工具查看详情。'));else resolve()})
  })
  const files=(await readdir(temporary)).filter(x=>ARCHIVE.test(x))
  if(files.length!==1)throw Error('诊断导出未生成唯一 ZIP。')
  const filename=files[0],path=join(temporary,filename),st=await lstat(path)
  if(!st.isFile()||st.isSymbolicLink()||st.size<22||st.size>MAX_BYTES)throw Error('诊断 ZIP 不可用或超过网页 128 MiB 上限，请使用原 BAT 工具。')
  const bytes=await readFile(path);if(bytes.length!==st.size||bytes.readUInt32LE(0)!==0x04034b50)throw Error('诊断 ZIP 校验未通过。')
  return {filename,bytes}
 }finally{await rm(temporary,{recursive:true,force:true}).catch(()=>{})}
}
