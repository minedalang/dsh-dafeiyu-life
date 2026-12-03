#!/usr/bin/env node
// Maintainer-only, read-only evidence collector. Never installs, kills,
// releases a lease, reads memories/config/credentials or calls an API.
import {readFileSync,lstatSync,statSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const name='dsh-dafeiyu-life',versionPattern=/^\d+\.\d+\.\d+(?:-(?:dev|rc)\.\d+)?$/
const hash=value=>createHash('sha256').update(value).digest('hex')
const validVersion=v=>typeof v==='string'&&versionPattern.test(v)
const validHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
function readJson(file,{limit=65536,allowLink=false}={}){
 const st=allowLink?statSync(file):lstatSync(file)
 if(!st.isFile()||st.size>limit)throw Error('unsupported evidence file')
 return JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
}
const pidState=pid=>{try{process.kill(pid,0);return 'alive'}catch(e){return e?.code==='ESRCH'?'dead':'unknown'}}
export function snapshot({home,profile,runtimeFile,now=Date.now,probePid=pidState}){
 if(typeof home!=='string'||!home.trim()||!['desktop','web'].includes(profile)||!runtimeFile)throw Error('explicit home, profile and runtime-file required')
 const root=resolve(home)
 let installed=null,lease=null,runtime=null
 try{const pkg=readJson(join(root,'profiles',profile,'node_modules',name,'package.json'),{allowLink:true});if(pkg.name===name&&validVersion(pkg.version))installed=pkg.version}catch{}
 try{
  const row=readJson(join(root,'bili-duty.instance.lock'),{limit:4096})
  if(Number.isSafeInteger(row.pid)&&row.pid>0&&typeof row.token==='string'&&/^[a-f0-9]{32}$/.test(row.token)){
   lease={pid:row.pid,owner:hash(row.token),state:probePid(row.pid)}
  }
 }catch{}
 try{
  const row=readJson(runtimeFile)
  if(row.http===200&&row.protocol===2&&validVersion(row.version)&&typeof row.instance==='string'&&/^[a-f0-9-]{36}$/i.test(row.instance))runtime={http:200,version:row.version,instance:hash(row.instance)}
  else if(Number.isInteger(row.http)&&row.http>=100&&row.http<=599)runtime={http:row.http,version:null,instance:null}
 }catch{}
 return {schema:1,home:hash(process.platform==='win32'?root.toLowerCase():root),profile,capturedAt:now(),installed,lease,runtime}
}
function active(s){return s?.schema===1&&validHash(s.home)&&['desktop','web'].includes(s.profile)&&Number.isFinite(s.capturedAt)&&validVersion(s.installed)&&s.runtime?.http===200&&s.installed===s.runtime.version&&validHash(s.runtime.instance)&&s.lease?.state==='alive'&&Number.isSafeInteger(s.lease.pid)&&s.lease.pid>0&&validHash(s.lease.owner)}
export function compare(before,after,{expected,mode='hot'}={}){
 if(!validVersion(expected)||!['hot','cold','reload'].includes(mode))throw Error('explicit expected version and supported mode required')
 const checks={beforeActive:active(before),afterActive:active(after),sameHomeAndProfile:validHash(before?.home)&&before.home===after?.home&&before.profile===after?.profile,
  ordered:Number.isFinite(before?.capturedAt)&&Number.isFinite(after?.capturedAt)&&after.capturedAt>before.capturedAt,
  expectedVersion:after?.installed===expected&&after?.runtime?.version===expected,
  versionTransition:mode==='reload'?before?.installed===expected:before?.installed!==expected,
  pidTransition:mode==='cold'?before?.lease?.pid!==after?.lease?.pid:before?.lease?.pid===after?.lease?.pid,
  newLease:validHash(before?.lease?.owner)&&validHash(after?.lease?.owner)&&before.lease.owner!==after.lease.owner,
  newRuntime:validHash(before?.runtime?.instance)&&validHash(after?.runtime?.instance)&&before.runtime.instance!==after.runtime.instance}
 return {schema:1,mode,expected,checks,result:Object.values(checks).every(Boolean)?'PASS_OBSERVED_HANDOFF':'FAIL_OR_UNVERIFIED',
  limitation:'Only observed identity/version/lease transition; does not prove Market operation, no process restart, all tasks stopped, data integrity, or release readiness.'}
}
function parseArgs(argv,keys){if(argv.length%2)throw Error('use --key value pairs');const result={};for(let i=0;i<argv.length;i+=2){const key=argv[i];if(!keys.includes(key)||Object.hasOwn(result,key)||!argv[i+1])throw Error('invalid or duplicate option');result[key]=argv[i+1]}return result}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [command,...args]=process.argv.slice(2)
  let result
  if(command==='snapshot'){
   const a=parseArgs(args,['--home','--profile','--runtime-file']);result=snapshot({home:a['--home'],profile:a['--profile'],runtimeFile:a['--runtime-file']})
  }else if(command==='compare'){
   const a=parseArgs(args,['--before','--after','--expected','--mode']);result=compare(readJson(a['--before']),readJson(a['--after']),{expected:a['--expected'],mode:a['--mode']})
  }else throw Error('use snapshot or compare')
  console.log(JSON.stringify(result,null,2))
  if(command==='compare'&&result.result!=='PASS_OBSERVED_HANDOFF')process.exitCode=1
  if(command==='snapshot'&&!active(result))process.exitCode=1
 }catch{console.error('Invalid or unreadable evidence. See the maintainer Market acceptance guide.');process.exitCode=2}
}
