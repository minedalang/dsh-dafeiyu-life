// Optional local receiver runtime. No elevation, global browser replacement,
// credential import, or installation from a background maintenance tick.
import {lstatSync,readFileSync,writeFileSync,renameSync,unlinkSync,mkdirSync} from 'node:fs'
import {join,dirname,relative,isAbsolute} from 'node:path'
import {randomUUID} from 'node:crypto'
import {validateLocalDataPath} from './storage-location.mjs'
export const CHROMIUM_INSTALLER='playwright==1.65.3'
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
export async function installManagedChromium({root,python,run,platform=process.platform,arch=process.arch,onPhase=()=>{}}){
  if(!chromiumSupported(platform,arch))return {ok:false,reason:'unsupported-host'}
  try{
    root=validateLocalDataPath(root,{allowMissing:true});mkdirSync(root,{recursive:true});validateLocalDataPath(root)
    const env={PLAYWRIGHT_BROWSERS_PATH:root}
    onPhase('packages')
    if(await run(python,['-m','pip','--isolated','install','--index-url','https://pypi.org/simple',CHROMIUM_INSTALLER],{env})!==0)return {ok:false,reason:'browser-package-install-failed'}
    onPhase('download')
    if(await run(python,['-m','playwright','install','chromium','--no-shell'],{env})!==0)return {ok:false,reason:'browser-download-failed'}
    onPhase('verifying');let output=''
    if(await run(python,['-c',smoke],{env,onOutput:chunk=>{output=(output+chunk).slice(-8192)}})!==0)return {ok:false,reason:'browser-launch-check-failed'}
    const line=output.split(/\r?\n/).find(x=>x.startsWith('DAFEIYU_CHROMIUM='));if(!line)return {ok:false,reason:'browser-launch-check-failed'}
    const executable=checkedExecutable(root,JSON.parse(line.slice('DAFEIYU_CHROMIUM='.length)))
    const temp=marker(root)+'.'+randomUUID()+'.tmp';try{writeFileSync(temp,JSON.stringify({installer:CHROMIUM_INSTALLER,executable}),{flag:'wx',mode:0o600});renameSync(temp,marker(root))}finally{try{unlinkSync(temp)}catch{}}
    return {ok:true,reason:null}
  }catch{return {ok:false,reason:'browser-install-or-check-failed'}}
}
