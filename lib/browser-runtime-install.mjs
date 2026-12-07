// Optional local receiver runtime. No elevation, global browser replacement,
// credential import, or installation from a background maintenance tick.
import {lstatSync,readFileSync,writeFileSync,renameSync,unlinkSync,mkdirSync} from 'node:fs'
import {join,dirname,relative,isAbsolute,basename} from 'node:path'
import {randomUUID} from 'node:crypto'
import {validateLocalDataPath} from './storage-location.mjs'
import {ASR_INSTALL_TIMEOUT_EXIT_CODE} from './asr-install.mjs'
import {isGoLocalEngineRuntime} from './management-host-auth.mjs'
// Maintainer-approved compatibility only for the actual Go local ARM64 root runtime.
// No configuration, request header, or browser argument can opt other hosts in.
export function goChromiumCompatibility({platform=process.platform,arch=process.arch,environment=process.env,uid=process.getuid?.()}={}){
  return arch==='arm64'&&uid===0&&isGoLocalEngineRuntime({platform,env:environment})
}
export const CHROMIUM_INSTALLER='playwright==1.65.3'
export const CHROMIUM_MIRROR='https://cdn.npmmirror.com/binaries/playwright'
// Return categories only; raw downloader output (URLs, proxy credentials, paths)
// remains in the existing local installer log, not the management status API.
export function chromiumDownloadDiagnostic(output,exitCode){
  if(exitCode===ASR_INSTALL_TIMEOUT_EXIT_CODE)return 'timeout'
  // POSIX 127 can also come from a loader/dependency failure, not just PATH.
  // Do not describe it as a CDN failure without evidence.
  const text=String(output||'')
  if(/Running as root without --no-sandbox is not supported/i.test(text))return 'root-sandbox-required'
  if(/error while loading shared libraries:|Host system is missing dependencies to run browsers/i.test(text))return 'system-libraries-missing'
  if(exitCode===127)return 'process-exit-127'
  if(/ENOSPC|no space left|disk full/i.test(text))return 'disk-space'
  if(/EACCES|EPERM|permission denied/i.test(text))return 'permission'
  if(/\b407\b|proxy authentication/i.test(text))return 'proxy-auth'
  if(/CERT_|certificate|self.signed/i.test(text))return 'certificate'
  if(/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(text))return 'dns'
  if(/ETIMEDOUT|timed out|timeout/i.test(text))return 'timeout'
  if(/ECONNRESET|ECONNREFUSED|EPIPE|socket hang up|network is unreachable/i.test(text))return 'connection-failed'
  if(/(?:HTTP(?: status)?|status code|server returned|response code|code:)\s*[:=]?\s*(?:403|404|429|5\d\d)\b/i.test(text))return 'http-download-error'
  if(/unexpected end of (?:file|data)|end of central directory|zip.*(?:invalid|corrupt)|size mismatch|checksum mismatch/i.test(text))return 'download-integrity'
  if(/Executable doesn.t exist|executable.*not found/i.test(text))return 'browser-executable-missing'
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
export function managedChromium(root,runtime){
  try{const path=marker(validateLocalDataPath(root)),st=lstatSync(path);if(!st.isFile()||st.isSymbolicLink()||st.size>4096)return null
    const row=JSON.parse(readFileSync(path,'utf8'));if(row.installer!==CHROMIUM_INSTALLER||typeof row.executable!=='string'||(row.sandbox===false)!==goChromiumCompatibility(runtime))return null
    return checkedExecutable(root,row.executable)
  }catch{return null}
}
export const chromiumSupported=(platform=process.platform,arch=process.arch)=>['win32','linux','darwin'].includes(platform)&&['x64','arm64'].includes(arch)
const smoke=sandbox=>`import json\nfrom playwright.sync_api import sync_playwright\nwith sync_playwright() as p:\n b=p.chromium.launch(executable_path=p.chromium.executable_path,headless=True,chromium_sandbox=${sandbox?'True':'False'})\n try:\n  page=b.new_page(); page.set_content('<title>receiver-runtime-check</title>'); assert page.title()=='receiver-runtime-check'\n finally:\n  b.close()\n print('DAFEIYU_CHROMIUM='+json.dumps(p.chromium.executable_path))`
export async function installManagedChromium({root,python,run,platform=process.platform,arch=process.arch,onPhase=()=>{},environment=process.env,uid=process.getuid?.(),cachedOnly=false,repairSystemDependencies=false,hostNode=process.release?.name==='node'&&!process.versions.electron&&['node','nodejs'].includes(basename(process.execPath))?process.execPath:null}){
  if(!chromiumSupported(platform,arch))return {ok:false,reason:'unsupported-host'}
  const compatibility=goChromiumCompatibility({platform,arch,environment,uid})
  try{
    root=validateLocalDataPath(root,{allowMissing:true});mkdirSync(root,{recursive:true});validateLocalDataPath(root)
    const env={PLAYWRIGHT_BROWSERS_PATH:root}
    onPhase('packages')
    let packageOutput=''
    const packageExit=cachedOnly?0:await run(python,['-m','pip','--isolated','install','--index-url','https://pypi.org/simple',CHROMIUM_INSTALLER],{env,onOutput:chunk=>{packageOutput=(packageOutput+chunk).slice(-8192)}})
    if(packageExit!==0)return {ok:false,reason:'browser-package-install-failed',diagnostic:chromiumDownloadDiagnostic(packageOutput,packageExit),exitCode:packageExit,platform,arch}
    // Go runs Linux ARM64 inside the mobile host. The Python wheel includes a
    // separate native Node driver; pip success does not prove that driver can
    // start. Playwright officially supports PLAYWRIGHT_NODEJS_PATH. Reuse the
    // running host's executable only after its CLI actually passes the probe.
    // Do not replace an explicit operator choice.
    let driverSource=null,driverAttempts=[]
    if(platform==='linux'&&arch==='arm64'){
      if(environment.PLAYWRIGHT_NODEJS_PATH)env.PLAYWRIGHT_NODEJS_PATH=environment.PLAYWRIGHT_NODEJS_PATH
      const probe=async()=>{
        let output=''
        const exitCode=await run(python,['-m','playwright','--version'],{env,onOutput:chunk=>{output=(output+chunk).slice(-8192)}})
        const verified=exitCode===0&&output.split(/\r?\n/).some(line=>line.trim()==='Version '+CHROMIUM_INSTALLER.split('==')[1])
        return {exitCode,diagnostic:verified?null:exitCode===0?'driver-version-unverified':chromiumDownloadDiagnostic(output,exitCode)}
      }
      driverSource=environment.PLAYWRIGHT_NODEJS_PATH?'configured':'bundled'
      onPhase('packages',{driverSource,driverChecking:true})
      let result=await probe()
      driverAttempts=[{source:driverSource,...result}]
      if(result.diagnostic!==null&&!environment.PLAYWRIGHT_NODEJS_PATH&&typeof hostNode==='string'&&isAbsolute(hostNode)){
        env.PLAYWRIGHT_NODEJS_PATH=hostNode
        driverSource='host-node';onPhase('packages',{driverSource,driverChecking:true})
        result=await probe();driverAttempts.push({source:driverSource,...result})
      }
      if(result.diagnostic!==null)return {ok:false,reason:'browser-driver-check-failed',...result,platform,arch,driverSource,driverAttempts}
    }
    // Only an explicit local owner install/repair on supported Go may opt
    // into system packages. Background maintenance and tool calls do not.
    // Playwright chooses its own distro-specific package list. No sudo or
    // additional elevation is supplied by the plugin.
    if(!cachedOnly&&repairSystemDependencies===true){
      if(platform!=='linux'||arch!=='arm64')return {ok:false,reason:'browser-system-dependencies-unsupported'}
      const details=driverSource?{driverSource,driverAttempts}:{}
      onPhase('system-dependencies',details);let output=''
      const exitCode=await run(python,['-m','playwright','install-deps','chromium'],{env,onOutput:chunk=>{output=(output+chunk).slice(-8192)}})
      if(exitCode!==0)return {ok:false,reason:'browser-system-dependencies-failed',diagnostic:chromiumDownloadDiagnostic(output,exitCode),exitCode,platform,arch,...details}
    }
    const custom=Boolean(environment.PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST||environment.PLAYWRIGHT_DOWNLOAD_HOST)
    const proxyConfigured=Boolean(environment.HTTPS_PROXY||environment.https_proxy||environment.HTTP_PROXY||environment.http_proxy||environment.ALL_PROXY||environment.all_proxy)
    // An explicitly configured source is authoritative. Otherwise try the
    // documented community mirror first, then the official Playwright default.
    // No version downgrade or TLS bypass.
    const sources=custom?[['configured',{}]]:[['mirror',{PLAYWRIGHT_DOWNLOAD_HOST:CHROMIUM_MIRROR}],['official',{}]]
    let downloaded=cachedOnly,diagnostic='unknown',source=cachedOnly?'cache':null
    const attempts=[]
    for(const [name,override] of cachedOnly?[]:sources){
      source=name;let output='',lastProgress=''
      const details={source,proxyConfigured,...(driverSource?{driverSource,driverAttempts}:{})}
      onPhase('download',details)
      const code=await run(python,['-m','playwright','install','chromium','--no-shell'],{env:{...env,...override},onOutput:chunk=>{
        output=(output+chunk).slice(-8192)
        // Only the official CLI's reported per-file transfer, not an estimated
        // total installation percentage. Never expose arbitrary log fragments.
        const match=[...output.matchAll(/(?:^|[\s|])(\d{1,3})% of (\d+(?:\.\d+)?) (MiB|GiB|KiB|B)(?=[\s\r\n]|$)/g)].at(-1)
        if(match&&Number(match[1])<=100&&Number.isFinite(Number(match[2]))&&lastProgress!==match[0]){
          lastProgress=match[0];onPhase('download',{...details,downloadProgress:{percent:Number(match[1]),size:Number(match[2]),unit:match[3]}})
        }
      }})
      if(code===0){downloaded=true;break}
      diagnostic=chromiumDownloadDiagnostic(output,code)
      attempts.push({source:name,exitCode:code,diagnostic})
    }
    if(!downloaded)return {ok:false,reason:'browser-download-failed',diagnostic,source,proxyConfigured,platform,arch,attempts,...(driverSource?{driverSource,driverAttempts}:{})}
    onPhase('verifying',{source,proxyConfigured,...(driverSource?{driverSource,driverAttempts}:{})});let output=''
    const launchExit=await run(python,['-c',smoke(!compatibility)],{env,onOutput:chunk=>{output=(output+chunk).slice(-8192)}})
    if(launchExit!==0)return {ok:false,reason:'browser-launch-check-failed',diagnostic:chromiumDownloadDiagnostic(output,launchExit),exitCode:launchExit,source,proxyConfigured,platform,arch,attempts,...(driverSource?{driverSource,driverAttempts}:{})}
    const line=output.split(/\r?\n/).find(x=>x.startsWith('DAFEIYU_CHROMIUM='));if(!line)return {ok:false,reason:'browser-launch-check-failed'}
    const executable=checkedExecutable(root,JSON.parse(line.slice('DAFEIYU_CHROMIUM='.length)))
    const temp=marker(root)+'.'+randomUUID()+'.tmp';try{writeFileSync(temp,JSON.stringify({installer:CHROMIUM_INSTALLER,executable,sandbox:!compatibility}),{flag:'wx',mode:0o600});renameSync(temp,marker(root))}finally{try{unlinkSync(temp)}catch{}}
    return {ok:true,reason:null}
  }catch{return {ok:false,reason:'browser-install-or-check-failed'}}
}
