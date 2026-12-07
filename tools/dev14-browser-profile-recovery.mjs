// Offline inspection/recovery uses the SAME kernel proof as managed startup.
// Legacy PID-only files cannot prove that a browser has stopped. No ps-name
// heuristics, process signals, cookie edits, or changes to Chromium locks.
import {readdirSync,lstatSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {readProfileLockEntry,recoverProvenProfileLock} from '../lib/browser-profile-lock-proof.mjs'
const lockName='.dafeiyu-receive.lock',markerName='.dafeiyu-receive-profile'
export function inspectProfileLocks(root=join(homedir(),'.dafeiyu-browser-receive-profiles')){
 if(!lstatSync(root).isDirectory())throw Error('profile-root-invalid')
 const rows=[]
 for(const character of readdirSync(root,{withFileTypes:true})){
  if(!character.isDirectory())continue
  for(const uid of readdirSync(join(root,character.name),{withFileTypes:true})){
   if(!uid.isDirectory())continue
   const profile=join(root,character.name,uid.name),marker=join(profile,markerName),lock=join(profile,lockName)
   try{lstatSync(lock)}catch(e){if(e.code==='ENOENT')continue;throw e}
   try{if(!lstatSync(marker).isFile()||readFileSync(marker,'utf8')!=='isolated-browser-receive-v1\n')throw Error('profile-marker-invalid');rows.push({profile,lock,...readProfileLockEntry(lock)})}catch{throw Error('profile-lock-unverified')}
  }
 }
 return rows
}
export function recoverProfileLock({root=join(homedir(),'.dafeiyu-browser-receive-profiles'),confirmed=false}={}){
 if(!confirmed)throw Error('explicit-stopped-confirmation-required')
 const rows=inspectProfileLocks(root);if(rows.length!==1)throw Error('expected-exactly-one-verified-lock')
 if(!recoverProvenProfileLock(rows[0].profile))throw Error('old-owner-or-browser-not-proven-stopped')
 return {ok:true,recovered:1,backupPreserved:true}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{const args=process.argv.slice(2);if(args.length===1&&args[0]==='--inspect'){const rows=inspectProfileLocks();console.log(JSON.stringify({ok:true,locks:rows.length,proofVersions:rows.map(r=>r.record.version),runtimeStopped:null}))}else if(args.length===2&&args[0]==='--recover'&&args[1]==='--confirm-stopped'){console.log(JSON.stringify(recoverProfileLock({confirmed:true})))}else throw Error('usage: --inspect | --recover --confirm-stopped')}
 catch(e){console.error(JSON.stringify({ok:false,reason:['lock-invalid','profile-root-invalid','profile-lock-unverified','explicit-stopped-confirmation-required','expected-exactly-one-verified-lock','old-owner-or-browser-not-proven-stopped'].includes(e.message)?e.message:'recovery-unavailable'}));process.exitCode=1}
}
