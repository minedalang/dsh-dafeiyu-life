// Local technical evidence only. Never infer a stopped browser from its name,
// lock age, or a PID reported by a different process namespace.
import {lstatSync,statSync,readFileSync,readlinkSync,readdirSync,openSync,closeSync,unlinkSync,renameSync} from 'node:fs'
import {hostname} from 'node:os'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'

const procPath=(pid,name)=>`/proc/${pid}/${name}`
function procIdentity(pid){
  const stat=readFileSync(procPath(pid,'stat'),'utf8'),end=stat.lastIndexOf(')')
  const fields=stat.slice(end+2).split(' '),id=Number(stat.slice(0,stat.indexOf(' ')))
  if(end<0||id!==pid||!/^\d+$/.test(fields[19]??''))throw Error('process-identity-unavailable')
  return {pid,start:fields[19],state:fields[0]}
}
function kernelContext(){
  if(process.platform!=='linux')return null
  try{
    const owner=procIdentity(process.pid),self=readFileSync('/proc/self/stat','utf8')
    const namespace=readlinkSync('/proc/self/ns/pid'),boot=readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim()
    if(Number(self.slice(0,self.indexOf(' ')))!==process.pid||!/^pid:\[\d+\]$/.test(namespace)||!/^[-a-f0-9]{36}$/i.test(boot))return null
    if(readlinkSync(procPath(process.pid,'ns/pid'))!==namespace)return null
    return {boot,namespace,uid:statSync('/proc/self').uid,owner:{pid:owner.pid,start:owner.start}}
  }catch{return null}
}
function identity(pid){
  try{const p=procIdentity(pid);return {pid:p.pid,start:p.start}}catch{return null}
}
function gone(pid){
  try{process.kill(pid,0);return false}catch(e){if(e.code!=='ESRCH')return false}
  try{lstatSync(`/proc/${pid}`);return false}catch(e){return e.code==='ENOENT'}
}
// The browser is spawned with the exact profile argument. Check all visible
// processes of the actual kernel UID, not PRoot's emulated UID or comm names.
function profileIdle(profile,ctx){
  try{
    const path=resolve(profile)
    for(const entry of readdirSync('/proc')){
      if(!/^\d+$/.test(entry))continue
      const pid=Number(entry);if(pid===process.pid)continue
      try{
        if(lstatSync(`/proc/${pid}`).uid!==ctx.uid)continue
        const args=readFileSync(procPath(pid,'cmdline')).toString('utf8').split('\0')
        if(args.some((arg,i)=>arg===`--user-data-dir=${path}`||arg==='--user-data-dir'&&args[i+1]===path))return false
        if(!args[0]&&procIdentity(pid).state!=='Z')return false
      }catch(e){if(e.code!=='ENOENT'||!gone(pid))return false}
    }
    // Chromium's own singleton remains untouched, even after recovery. A live
    // or foreign singleton owner is independent evidence against recovery.
    const singleton=join(profile,'SingletonLock')
    try{
      const target=readlinkSync(singleton),prefix=hostname()+'-'
      if(!target.startsWith(prefix)||!/^\d+$/.test(target.slice(prefix.length)))return false
      const pid=Number(target.slice(prefix.length));if(!Number.isSafeInteger(pid)||pid<=0||!gone(pid))return false
    }catch(e){if(e.code!=='ENOENT')return false}
    return true
  }catch{return false}
}
const validIdentity=x=>Number.isSafeInteger(x?.pid)&&x.pid>0&&typeof x.start==='string'&&/^\d+$/.test(x.start)
export function parseProfileLock(raw){
  if(typeof raw!=='string'||raw.length>4096)return null
  const pid=Number(raw.trim())
  if(Number.isSafeInteger(pid)&&pid>0&&raw===String(pid)+'\n')return {version:1,owner:{pid}}
  try{
    const r=JSON.parse(raw)
    if(r.version!==2||!validIdentity(r.owner)||typeof r.boot!=='string'||!/^[-a-f0-9]{36}$/i.test(r.boot)||typeof r.namespace!=='string'||!/^pid:\[\d+\]$/.test(r.namespace)||!Number.isSafeInteger(r.uid)||r.uid<0||typeof r.token!=='string'||!/^[-a-f0-9]{36}$/i.test(r.token)||!(r.browser===null||validIdentity(r.browser)))return null
    return r
  }catch{return null}
}
export function newProfileLock(){
  const ctx=kernelContext()
  return ctx?{version:2,...ctx,token:randomUUID(),browser:null}:null
}
export function bindProfileBrowser(record,pid){
  if(!record||!Number.isSafeInteger(pid)||pid<=0)return null
  const browser=identity(pid);return browser?{...record,browser}:null
}
export function readProfileLockEntry(lock){
  const st=lstatSync(lock);if(!st.isFile()||st.size>4096)throw Error('lock-invalid')
  const raw=readFileSync(lock,'utf8'),after=lstatSync(lock)
  if(!after.isFile()||after.dev!==st.dev||after.ino!==st.ino||after.size!==st.size)throw Error('lock-changed')
  const record=parseProfileLock(raw);if(!record)throw Error('lock-invalid')
  return {raw,record,dev:st.dev,ino:st.ino}
}
const same=(a,b)=>a.raw===b.raw&&a.dev===b.dev&&a.ino===b.ino
// Serialize recovery with the existing offline guard. Ordinary acquisition
// still uses O_EXCL; if another starter wins after rename it remains exclusive.
export function recoverProvenProfileLock(profile){
  const lock=join(profile,'.dafeiyu-receive.lock'),guard=lock+'.recovery';let fd
  try{
    const marker=join(profile,'.dafeiyu-receive-profile')
    if(!lstatSync(profile).isDirectory()||!lstatSync(marker).isFile()||readFileSync(marker,'utf8')!=='isolated-browser-receive-v1\n')return false
    fd=openSync(guard,'wx',0o600)
    const old=readProfileLockEntry(lock),r=old.record,ctx=kernelContext()
    if(!ctx||r.version!==2||!r.browser||ctx.boot!==r.boot||ctx.namespace!==r.namespace||ctx.uid!==r.uid||!gone(r.owner.pid)||!gone(r.browser.pid)||!profileIdle(profile,ctx))return false
    const current=readProfileLockEntry(lock)
    if(!same(old,current)||!gone(r.owner.pid)||!gone(r.browser.pid))return false
    renameSync(lock,lock+'.recovered-'+randomUUID())
    return true
  }catch{return false}
  finally{if(fd!==undefined){closeSync(fd);try{unlinkSync(guard)}catch{}}}
}
