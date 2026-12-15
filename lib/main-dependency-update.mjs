// Informational install receipt, not an authorization or runtime readiness gate.
import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs'
import {join} from 'node:path'

export function createMainDependencyUpdateReceipt({requirements,environment}){
  const manifest=()=>createHash('sha256').update(readFileSync(requirements,'utf8').replace(/\r\n/g,'\n')).digest('hex')
  const file=()=>join(environment(),'.dafeiyu-main-deps-receipt-v1.json')
  const status=({enabled,existing,installing})=>{
    if(enabled!==true||existing!==true)return {recommended:false,installing:installing===true,reason:'not-applicable'}
    let current
    try{current=manifest()}catch{return {recommended:false,installing:installing===true,reason:'manifest-unavailable'}}
    let saved=null
    try{saved=JSON.parse(readFileSync(file(),'utf8'))}catch{}
    const checked=saved?.manifest===current
    // The retired browser receiver no longer requires an upgrade install.
    // Receipt identity is diagnostic only; actual readiness remains separately checked.
    return {recommended:false,installing:installing===true,reason:checked?'verified-install':saved?.manifest?'manifest-changed':'install-not-confirmed'}
  }
  // Called only after the production installer passes its existing final health checks.
  const record=()=>{
    let tmp
    try{
      const target=file();tmp=target+'.'+randomUUID()+'.tmp'
      writeFileSync(tmp,JSON.stringify({manifest:manifest()})+'\n',{mode:0o600,flag:'wx'})
      renameSync(tmp,target);return true
    }catch{return false}finally{if(tmp)try{rmSync(tmp,{force:true})}catch{}}
  }
  return {status,record}
}
