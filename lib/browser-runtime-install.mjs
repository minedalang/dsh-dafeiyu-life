// Optional local receiver runtime. No elevation, global browser replacement,
// credential import, or installation from a background maintenance tick.
import {lstatSync,readFileSync,writeFileSync,renameSync,unlinkSync,mkdirSync} from 'node:fs'
import {join,dirname,relative,isAbsolute} from 'node:path'
import {randomUUID} from 'node:crypto'
import {validateLocalDataPath} from './storage-location.mjs'
import {ASR_INSTALL_TIMEOUT_EXIT_CODE} from './asr-install.mjs'
export const CHROMIUM_INSTALLER='playwright==1.65.3'
export const CHROMIUM_MIRROR='https://cdn.npmmirror.com/binaries/playwright'
// Return categories only; raw downloader output (URLs, proxy credentials, paths)
// remains in the existing local installer log, not the management status API.
export function chromiumDownloadDiagnostic(output,exitCode){
  if(exitCode===ASR_INSTALL_TIMEOUT_EXIT_CODE)return 'timeout'
  const text=String(output||'')
  if(/ENOSPC|no space left|disk full/i.test(text))return 'disk-space'
  if(/EACCES|EPERM|permission denied/i.test(text))return 'permission'
  if(/\b407\b|proxy authentication/i.test(text))return 'proxy-auth'
  if(/CERT_|certificate|self.signed/i.test(text))return 'certificate'
  if(/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(text))return 'dns'
  if(/ETIMEDOUT|timed out|timeout/i.test(text))return 'timeout'
  return 'unknown'
}
const marker=root=>join(root,'verified-executable.json')
function checkedExecutable(root,exe){
  const r=validateLocalDataPath(root),rel=relative(r,exe)
  if(!isAbsolute(exe)||!rel||isAbsolute(rel)||rel==='..'||rel.startsWith('..'+(process.platform==='win32'?'\\':'/')))throw Error('browser-path-outside-managed-root')
  validateLocalDataPath(dirname(exe));const st=lstatSync(exe)
  if(!st.isFile()||st.isSymbolicLink())throw Error('browser-executable-invalid')
  return exe
}
export function managedChromium(root){
  try{const path=marker(validateLocalDataPath(root)),st=lstatSync(path);if(!st.isFile()||st.isSymbolicLink()||st.size>4096)return null
    const row=JSON.parse(readFileSync(path,'utf8'));if(row.installer!==CHROMIUM_INSTALLER||typeof row.executable!=='string')return null
    return checkedExecutable(root,row.executable)
  }catch{return null}
}
export const chromiumSupported=(platform=process.platform,arch=process.arch)=>['win32','linux','darwin'].includes(platform)&&['x64','arm64'].includes(arch)
const smoke=`import json\nfrom playwright.sync_api import sync_playwright\nwith sync_playwright() as p:\n b=p.chromium.launch(executable_path=p.chromium.executable_path,headless=True,chromium_sandbox=True)\n try:\n  page=b.new_page(); page.set_content('<title>receiver-runtime-check</title>'); assert page.title()=='receiver-runtime-check'\n finally:\n  b.close()\n print('DAFEIYU_CHROMIUM='+json.dumps(p.chromium.executable_path))`
export async function installManagedChromium({root,python,run,platform=process.platform,arch=process.arch,onPhase=()=>{},environment=process.env}){
  if(!chromiumSupported(platform,arch))return {ok:false,reason:'unsupported-host'}
  try{
    root=validateLocalDataPath(root,{allowMissing:true});mkdirSync(root,{recursive:true});validateLocalDataPath(root)
    const env={PLAYWRIGHT_BROWSERS_PATH:root}
    onPhase('packages')
    let packageOutput=''
    const packageExit=await run(python,['-m','pip','--isolated','install','--index-url','https://pypi.org/simple',CHROMIUM_INSTALLER],{env,onOutput:chunk=>{packageOutput=(packageOutput+chunk).slice(-8192)}})
    if(packageExit!==0)return {ok:false,reason:'browser-package-install-failed',diagnostic:chromiumDownloadDiagnostic(packageOutput,packageExit),exitCode:packageExit,platform,arch}
    const custom=Boolean(environment.PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST||environment.PLAYWRIGHT_DOWNLOAD_HOST)
    const proxyConfigured=Boolean(environment.HTTPS_PROXY||environment.https_proxy||environment.HTTP_PROXY||environment.http_proxy||environment.ALL_PROXY||environment.all_proxy)
    // An explicitly configured source is authoritative. Otherwise try the
    // documented community mirror first, then the official Playwright default.
    // No version downgrade, TLS bypass or browser sandbox change.
    const sources=custom?[['configured',{}]]:[['mirror',{PLAYWRIGHT_DOWNLOAD_HOST:CHROMIUM_MIRROR}],['official',{}]]
    let downloaded=false,diagnostic='unknown',source=null
    const attempts=[]
    for(const [name,override] of sources){
      source=name;let output=''
      onPhase('download',{source,proxyConfigured})
      const code=await run(python,['-m','playwright','install','chromium','--no-shell'],{env:{...env,...override},onOutput:chunk=>{output=(output+chunk).slice(-8192)}})
      if(code===0){downloaded=true;break}
      diagnostic=chromiumDownloadDiagnostic(output,code)
      attempts.push({source:name,exitCode:code,diagnostic})
    }
    if(!downloaded)return {ok:false,reason:'browser-download-failed',diagnostic,source,proxyConfigured,platform,arch,attempts}
    onPhase('verifying',{source,proxyConfigured});let output=''
    const launchExit=await run(python,['-c',smoke],{env,onOutput:chunk=>{output=(output+chunk).slice(-8192)}})
    if(launchExit!==0)return {ok:false,reason:'browser-launch-check-failed',diagnostic:chromiumDownloadDiagnostic(output,launchExit),exitCode:launchExit,source,proxyConfigured,platform,arch,attempts}
    const line=output.split(/\r?\n/).find(x=>x.startsWith('DAFEIYU_CHROMIUM='));if(!line)return {ok:false,reason:'browser-launch-check-failed'}
    const executable=checkedExecutable(root,JSON.parse(line.slice('DAFEIYU_CHROMIUM='.length)))
    const temp=marker(root)+'.'+randomUUID()+'.tmp';try{writeFileSync(temp,JSON.stringify({installer:CHROMIUM_INSTALLER,executable}),{flag:'wx',mode:0o600});renameSync(temp,marker(root))}finally{try{unlinkSync(temp)}catch{}}
    return {ok:true,reason:null}
  }catch{return {ok:false,reason:'browser-install-or-check-failed'}}
}
