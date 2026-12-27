import {spawn} from 'node:child_process'
import {getSystemErrorName} from 'node:util'
import {basename} from 'node:path'

// Only fixed, non-secret diagnostic codes are projected from untrusted CLI
// output. Arbitrary output, URLs, arguments and environment are never saved.
const knownCodes=new Set(['ENOENT','EACCES','EPERM','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','ENOSPC','EBUSY','EEXIST','EINVAL','ERR_PNPM_FETCH_401','ERR_PNPM_FETCH_403','ERR_PNPM_FETCH_404','ERR_PNPM_META_FETCH_FAIL','ERR_PNPM_NO_MATCHING_VERSION','ERR_PNPM_UNEXPECTED_STORE','ERR_PNPM_LOCKFILE_BREAKING_CHANGE','ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND','ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION','E401','E403','E404','ETARGET'])
export function runDshUpgradeProcess(command,args,{cwd,env={},spawnImpl=spawn,baseEnv=process.env}={}){
 return new Promise(resolve=>{
  let child, settled=false, launchError='', stdoutBytes=0,stderrBytes=0
  const codes=new Set(),tails={stdout:'',stderr:''}
  const scan=(channel,chunk)=>{
   const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(String(chunk))
   if(channel==='stdout')stdoutBytes+=bytes.length;else stderrBytes+=bytes.length
   // Retain only an unfinished ASCII token in RAM, including across chunks.
   // Long tokens cannot equal a known code; keeping their final suffix must
   // not manufacture a code. Drop their entire content until a delimiter.
   const state=tails[channel], text=state+bytes.toString('latin1')
   const parts=text.split(/[^A-Za-z0-9_]+/)
   tails[channel]=parts.pop()||''
   if(tails[channel].length>128)tails[channel]='_'.repeat(129)
   for(const token of parts)if(knownCodes.has(token))codes.add(token)
  }
  const finish=(code,signal)=>{
   if(settled)return;settled=true
   for(const token of Object.values(tails))if(knownCodes.has(token))codes.add(token)
   resolve({exitCode:!launchError&&Number.isInteger(code)?code:null,signal:signal||null,launchError:launchError||null,stdoutBytes,stderrBytes,codes:[...codes]})
  }
  const failed=e=>{try{launchError=getSystemErrorName(e.errno)}catch{launchError='spawn-error'}}
  try{child=spawnImpl(command,args,{cwd,env:{...baseEnv,...env},shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']})}
  catch(e){failed(e);finish(null,null);return}
  child.stdout?.on('data',chunk=>scan('stdout',chunk))
  child.stderr?.on('data',chunk=>scan('stderr',chunk))
  child.once('error',failed)
  child.once('close',finish)
 })
}
export function describeDshUpgradeLaunch(dsh){
 // Only the executable filename and documented launcher family, no user path.
 return {launcher:dsh.source||'direct',executable:basename(String(dsh.command||'').replace(/\\/g,'/'))}
}
