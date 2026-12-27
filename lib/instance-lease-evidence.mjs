// Instance reservations only. Short Node/Python transaction locks do not use
// boot observations. No wall-clock expiry or host-ready.json takeover.
import {lstatSync,readFileSync,readlinkSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {uptime} from 'node:os'

const bootId=value=>typeof value==='string'&&value!=='00000000-0000-0000-0000-000000000000'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
const nsId=value=>typeof value==='string'&&/^pid:\[\d+\]$/.test(value)
const ticks=value=>typeof value==='string'&&/^\d+$/.test(value)
const pidOk=value=>Number.isSafeInteger(value)&&value>0
const tokenOk=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value)
const hash=value=>createHash('sha256').update(value).digest('hex')
const read=path=>{try{return readFileSync(path,'utf8').trim()}catch{return null}}
function procRow(pid,entry=pid){
  const raw=read('/proc/'+entry+'/stat'),end=raw?.lastIndexOf(')')??-1
  if(end<0||!raw.startsWith(pid+' ('))return null
  const fields=raw.slice(end+1).trim().split(/\s+/)
  if(!ticks(fields[19])||! /^[A-Za-z]$/.test(fields[0]))return null
  return {birth:fields[19],state:fields[0]}
}
function pidNamespace(pid){try{const value=readlinkSync('/proc/'+pid+'/ns/pid');return nsId(value)?value:null}catch{return null}}
const harmony=()=>['ohos','harmonyos','openharmony'].includes(process.platform)||
  process.platform==='linux'&&process.arch==='arm64'&&(String(process.env.DSHM_RUNTIME_ROOT||'').startsWith('/')||String(process.env.DSHM_SANDBOX_HOME||'').startsWith('/data/storage/el2/')||String(process.env.HOME||'').startsWith('/data/storage/el2/base/')||process.execPath.startsWith('/data/storage/el1/bundle/'))
export function instanceEnvironment(){
  if(!['linux','ohos','harmonyos','openharmony'].includes(process.platform))return {boot:null,ns:null,self:null,up:null}
  const boot=read('/proc/sys/kernel/random/boot_id'),self=procRow(process.pid,'self'),ns=self?pidNamespace('self'):null
  let up=null
  // On DSHM only: Node os.uptime is system uptime, not process.uptime.
  // If proc uptime is readable, reject disagreement. Never infer a reboot
  // from Date.now, lock age, host-ready PID, or the application startup time.
  if(harmony())try{
    const n=uptime(),p=read('/proc/uptime'),kernel=p===null?null:Number(p.split(/\s+/)[0])
    if(Number.isFinite(n)&&n>process.uptime()+1&&(kernel===null||Number.isFinite(kernel)&&Math.abs(kernel-n)<5))up=n
  }catch{}
  return {boot:bootId(boot)?boot.toLowerCase():null,ns,self,up}
}
const validUp=n=>typeof n==='number'&&Number.isFinite(n)&&n>0
const fullIdentity=i=>!!(i&&bootId(i.boot)&&nsId(i.ns)&&ticks(i.birth))
const validIdentity=i=>i&&(bootId(i.boot)||i.boot===null&&validUp(i.up))&&
  (i.ns===undefined&&i.birth===undefined||fullIdentity(i))&&(i.up===undefined||validUp(i.up))
export function instanceIdentity(env){
  if(env.boot)return {boot:env.boot,...(env.ns&&env.self?{ns:env.ns,birth:env.self.birth}:{}),...(validUp(env.up)?{up:env.up}:{})}
  return validUp(env.up)?{boot:null,up:env.up}:null
}
function probe(pid){
  if(!pidOk(pid))return 'invalid-pid'
  try{process.kill(pid,0);return 'alive'}catch(e){return ['ESRCH','EPERM','EACCES'].includes(e?.code)?e.code:'unknown'}
}
function stamp(st){return [st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs].join(':')}
function snapshot(file,guard){
  try{
    const st=lstatSync(file)
    if(!st.isFile()||st.isSymbolicLink()||st.size>4096)return {state:'unsafe-lock'}
    const raw=readFileSync(file,'utf8'),after=lstatSync(file)
    if(!after.isFile()||after.isSymbolicLink()||stamp(after)!==stamp(st))return {state:'lock-changed'}
    // The old reclaim guard was created empty. It has no owner; only an
    // unchanged observation across a proven reboot can retire it.
    const empty=guard&&raw==='',row=empty?null:JSON.parse(raw)
    if(!empty&&(!pidOk(row?.pid)||!tokenOk(row?.token)||!Number.isFinite(row.at)||
      Object.hasOwn(row,'identity')&&!validIdentity(row.identity)))return {state:'invalid-lock'}
    return {state:'valid',row,fingerprint:hash(raw+'\0'+stamp(st)),mtime:st.mtimeMs}
  }catch(e){return {state:e?.code==='ENOENT'?'missing-lock':'invalid-lock'}}
}
function previousObservation(file,fingerprint){
  try{
    const st=lstatSync(file)
    if(!st.isFile()||st.isSymbolicLink()||st.size>4096)return null
    const row=JSON.parse(readFileSync(file,'utf8'))
    if(row?.v===1&&row.fingerprint===fingerprint&&(row.boot===null||bootId(row.boot))&&
      (row.up===null||validUp(row.up)))return row
  }catch{}
  return null
}
function rebooted(previous,current){
  if(!previous)return false
  if(previous.boot&&current.boot)return previous.boot.toLowerCase()!==current.boot.toLowerCase()
  // Only DSHM observations without a boot ID on either read. A decreasing
  // system uptime is not an elapsed lease deadline. Same boot ID always wins.
  return previous.boot===null&&current.boot===null&&validUp(previous.up)&&validUp(current.up)&&current.up+1<previous.up
}
export function inspectInstanceLease(file,{guard=false,record}={}){
  const env=instanceEnvironment(),seen=snapshot(file,guard)
  const diagnostic={reason:seen.state,ownerPid:seen.row?.pid??null,lockAt:seen.row?.at??null,mtime:seen.mtime??null,
    currentPid:process.pid,currentStartedAt:Math.floor(Date.now()-process.uptime()*1000),
    bootIdentityAvailable:!!env.boot,processIdentityAvailable:fullIdentity(instanceIdentity(env)),systemUptimeAvailable:validUp(env.up),
    probe:'not-run',observation:'none'}
  if(seen.state!=='valid')return {diagnostic,dead:false}
  const row=seen.row,id=row?.identity
  const observed=previousObservation(file+'.observed',seen.fingerprint)
  diagnostic.probe=row?probe(row.pid):'no-owner'
  let reason=null
  // A trusted kernel boot identifier is stronger than a numeric PID. A
  // different PID namespace in the same boot is not evidence of death.
  if(id&&rebooted(id,env))reason='owner-previous-boot'
  else if(fullIdentity(id)&&env.boot===id.boot?.toLowerCase()&&env.ns&&id.ns!==env.ns)diagnostic.reason='pid-namespace-different'
  // The lease's own matching boot ID outranks a conflicting sidecar.
  // Continue with the independent PID/birth probes in this case.
  else if(!(id?.boot&&env.boot)&&rebooted(observed,env))reason='observed-reboot'
  else if(fullIdentity(id)&&env.boot===id.boot?.toLowerCase()&&env.ns===id.ns){
    const target=procRow(row.pid),targetNs=pidNamespace(row.pid)
    if(target&&targetNs===id.ns){
      if(target.birth!==id.birth)reason='pid-reused'
      else if(['Z','X','x'].includes(target.state))reason='owner-exited'
      else diagnostic.reason='owner-identity-live'
    }
  }else if(!fullIdentity(id)&&row&&env.ns){
    const target=procRow(row.pid)
    if(target&&pidNamespace(row.pid)===env.ns){
      if(['Z','X','x'].includes(target.state))reason='owner-exited'
      else diagnostic.reason='owner-pid-visible'
    }
  }
  if(!reason&&!['pid-namespace-different','owner-identity-live','owner-pid-visible'].includes(diagnostic.reason)&&diagnostic.probe==='ESRCH'&&(!fullIdentity(id)||env.boot===id.boot?.toLowerCase()&&env.ns===id.ns))reason='owner-dead'
  if(reason){diagnostic.reason=reason;diagnostic.observation=reason==='observed-reboot'?'reboot-confirmed':observed?'recorded':'none';return {diagnostic,dead:true,fingerprint:seen.fingerprint}}
  if(diagnostic.reason==='valid')diagnostic.reason=diagnostic.probe==='alive'?'owner-live':row?'owner-unconfirmed':'guard-unconfirmed'
  // Evidence only, never a lease. A concurrent observer can at worst replace
  // this hint and defer recovery. The lock itself is rechecked before unlink.
  // A first read without boot_id cannot be compared with any later boot_id.
  // Start that comparison now. Never downgrade an existing boot observation.
  if(observed?.boot&&!env.boot){
    diagnostic.observation='boot-unavailable'
  }else if(observed?.boot&&id?.boot&&observed.boot.toLowerCase()!==id.boot.toLowerCase()){
    diagnostic.observation='conflict'
  }else if(observed&&!(observed.boot===null&&env.boot)){
    diagnostic.observation=observed.boot||validUp(env.up)?'recorded':'unavailable'
  }else if(record&&(env.boot||validUp(env.up))){
    const path=file+'.observed'
    try{
      try{const st=lstatSync(path);if(!st.isFile()||st.isSymbolicLink()||st.size>4096)throw Error('unsafe observation')}catch(e){if(e?.code!=='ENOENT')throw e}
      record(path,JSON.stringify({v:1,fingerprint:seen.fingerprint,boot:env.boot,up:env.up}))
    }catch{} // A directory flush error can follow a successful replacement.
    const saved=previousObservation(path,seen.fingerprint)
    diagnostic.observation=saved&&saved.boot===env.boot&&(env.boot||validUp(saved.up))?'recorded':'unavailable'
  }
  return {diagnostic,dead:false,fingerprint:seen.fingerprint}
}
