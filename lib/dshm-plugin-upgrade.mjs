// DSHM owns actual package installation. Its native SettingsPlugins uses
// $DSH_HOME/install-queue/<id>.req -> .done/.fail, with optional .dir selecting
// the resolved profile. No shell, desktop CLI, extraction or data deletion.
import {lstatSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
const NAME='dsh-dafeiyu-life'
const validId=id=>typeof id==='string'&&/^dafeiyu-[0-9a-f-]{36}$/.test(id)
const validVersion=v=>typeof v==='string'&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v)
const queue=home=>join(home,'install-queue')
export function dshmInstallQueueReady(home){
 try{return lstatSync(queue(home)).isDirectory()}catch{return false}
}
export function readDshmPluginReceipt(home,id,target){
 if(!validId(id)||!validVersion(target)||!dshmInstallQueueReady(home))return null
 for(const ext of ['.done','.fail']){
  const file=join(queue(home),id+ext)
  try{
   const stat=lstatSync(file)
   if(!stat.isFile()||stat.size>1024*1024)continue
   const row=JSON.parse(readFileSync(file,'utf8'))
   if(ext==='.fail'&&row.ok===false)return {ok:false,reason:'dshm-install-failed'}
   if(ext==='.done'&&row.ok===true&&row.name===NAME&&row.version===target)return {ok:true}
   if(ext==='.done'&&row.ok===true)return {ok:false,reason:'version-mismatch'}
  }catch{}
 }
 return null
}
export async function runDshmPluginInstall({home,profileDir,target,requestId,wait=delay,timeoutMs=180000,now=Date.now}){
 if(!validId(requestId)||!validVersion(target)||!dshmInstallQueueReady(home))return {ok:false,reason:'dshm-installer-unavailable'}
 const base=join(queue(home),requestId),tmp=base+'.tmp',dir=base+'.dir',req=base+'.req'
 let submitted=false,ownDir=false,ownTmp=false
 try{
  writeFileSync(dir,profileDir,{flag:'wx',mode:0o600});ownDir=true
  // Exact version, official registry (a lagging mirror may fall back to an
  // old latest for absent prereleases). The host verifies tarball integrity.
  writeFileSync(tmp,'npm install '+NAME+'@'+target+' --registry https://registry.npmjs.org --save-exact',{flag:'wx',mode:0o600});ownTmp=true
  renameSync(tmp,req);submitted=true
 }catch{
  if(!submitted){try{if(ownTmp)rmSync(tmp,{force:true});if(ownDir)rmSync(dir,{force:true})}catch{}}
  return {ok:false,reason:'dshm-installer-unavailable'}
 }
 const end=now()+timeoutMs
 do{
  const result=readDshmPluginReceipt(home,requestId,target)
  if(result)return result
  if(now()>=end)break
  await wait(1000)
 }while(true)
 return {ok:false,reason:'dshm-result-unknown'}
}
