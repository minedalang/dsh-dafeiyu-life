import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {join} from 'node:path'
import {syncBuiltinESMExports} from 'node:module'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {claimSharedInstance,registerSharedInstanceBlocked} from '../lib/shared-instance.mjs'
import {reserveDurableInstanceLease,withDurableFileLock} from '../lib/durable-file-lock.mjs'
import {inspectInstanceLease,instanceEnvironment,instanceIdentity} from '../lib/instance-lease-evidence.mjs'

const fakePid=2147483000,bootA='11111111-1111-4111-8111-111111111111',bootB='22222222-2222-2222-2222-222222222222'
function fixture(t){
  const dir=fs.mkdtempSync(join(os.tmpdir(),'fish-instance-recovery-')),root=join(dir,'bili-duty'),file=root+'.instance.lock'
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return {root,file,put:(extra={})=>fs.writeFileSync(file,JSON.stringify({pid:fakePid,token:'a'.repeat(32),at:Date.now(),...extra}))}
}
// Simulate only unavailable kernel probes in an isolated directory. The
// exclusive creation, evidence persistence, contention and recovery are real.
function kernel(t,{boot=bootA,kill='EPERM',up=5000,hideProc=false}={}){
  const savedRead=fs.readFileSync,savedLink=fs.readlinkSync,savedKill=process.kill,savedUp=os.uptime,platform=Object.getOwnPropertyDescriptor(process,'platform')
  Object.defineProperty(process,'platform',{...platform,value:'ohos'})
  fs.readFileSync=(path,...args)=>{
    if(path==='/proc/sys/kernel/random/boot_id'){if(boot)return boot;throw Object.assign(Error('unavailable'),{code:'EACCES'})}
    if(path==='/proc/uptime'){if(hideProc)throw Object.assign(Error('unavailable'),{code:'EACCES'});return up+' 0'}
    if(hideProc&&typeof path==='string'&&path.startsWith('/proc/'))throw Object.assign(Error('unavailable'),{code:'EACCES'})
    if(path==='/proc/self/stat'||path==='/proc/'+process.pid+'/stat')return process.pid+' (fixture node) S '+Array(18).fill('0').join(' ')+' 1234 0'
    return savedRead(path,...args)
  }
  fs.readlinkSync=(path,...args)=>{if(hideProc&&typeof path==='string'&&path.startsWith('/proc/'))throw Error('unavailable');if(path==='/proc/self/ns/pid'||path==='/proc/'+process.pid+'/ns/pid')return 'pid:[456]';return savedLink(path,...args)}
  process.kill=(pid,signal)=>{if(pid!==fakePid)return savedKill.call(process,pid,signal);assert.equal(signal,0);if(kill==='alive')return true;throw Object.assign(Error('probe'),{code:kill})}
  os.uptime=()=>up
  syncBuiltinESMExports()
  t.after(()=>{fs.readFileSync=savedRead;fs.readlinkSync=savedLink;process.kill=savedKill;os.uptime=savedUp;Object.defineProperty(process,'platform',platform);syncBuiltinESMExports()})
  return {boot:value=>{boot=value},kill:value=>{kill=value},uptime:value=>{up=value}}
}
test('legacy EPERM / EACCES: only unchanged lock across observed kernel reboot is recovered',t=>{
  const k=kernel(t),{root,file,put}=fixture(t);put()
  const bytes=fs.readFileSync(file)
  let blocked=claimSharedInstance(root)
  assert.equal(blocked.ok,false);assert.equal(blocked.diagnostic.lock.probe,'EPERM');assert.equal(blocked.diagnostic.lock.observation,'recorded')
  assert.deepEqual(fs.readFileSync(file),bytes);assert.equal(fs.existsSync(root),false)
  k.kill('EACCES');k.uptime(1)
  blocked=claimSharedInstance(root);assert.equal(blocked.ok,false);assert.equal(blocked.diagnostic.lock.probe,'EACCES')
  assert.deepEqual(fs.readFileSync(file),bytes)
  k.boot(bootB);k.kill('alive') // numeric PID reused; original owner cannot survive reboot
  const a=claimSharedInstance(root,{managed:true});assert.equal(a.ok,true)
  assert.deepEqual(a.recovery,[{kind:'lock',reason:'observed-reboot'}])
  assert.notDeepEqual(fs.readFileSync(file),bytes);assert.equal(claimSharedInstance(root).sameProcess,true)
  a.shutdown.seal();return a.shutdown.stop().then(r=>assert.equal(r.released,true))
})
test('DSHM with hidden procfs: decreasing system uptime only for unchanged observed lock',t=>{
  const k=kernel(t,{boot:null,hideProc:true}),{root,file,put}=fixture(t);put()
  assert.equal(claimSharedInstance(root).diagnostic.lock.observation,'recorded')
  k.uptime(8000);assert.equal(claimSharedInstance(root).ok,false)
  k.uptime(30)
  const a=claimSharedInstance(root,{managed:true});assert.equal(a.ok,true);assert.equal(a.recovery[0].reason,'observed-reboot')
  a.shutdown.seal();return a.shutdown.stop()
})
test('a changed lock cannot inherit the previous reboot observation',t=>{
  const k=kernel(t),{root,file,put}=fixture(t);put();assert.equal(claimSharedInstance(root).ok,false)
  k.boot(bootB);put({token:'b'.repeat(32)});const before=fs.readFileSync(file)
  assert.equal(claimSharedInstance(root).ok,false);assert.deepEqual(fs.readFileSync(file),before)
})
test('an empty legacy reclaim guard is observed along with the old primary lock, then retired under a second guard',t=>{
  const k=kernel(t),{root,file,put}=fixture(t);put();fs.writeFileSync(file+'.reclaim','')
  const initial=claimSharedInstance(root);assert.equal(initial.ok,false);assert.equal(initial.diagnostic.pendingGuard.observation,'recorded')
  k.boot(bootB)
  const a=claimSharedInstance(root,{managed:true});assert.equal(a.ok,true)
  assert.deepEqual(a.recovery,[{kind:'reclaim',reason:'observed-reboot'},{kind:'lock',reason:'observed-reboot'}])
  assert.equal(fs.existsSync(file+'.reclaim'),false);assert.equal(fs.existsSync(file+'.reclaim.reclaim'),false)
  a.shutdown.seal();return a.shutdown.stop()
})
test('new instance metadata proves previous boot independently of old PID or clock; namespace mismatch does not',t=>{
  const k=kernel(t),{root,file,put}=fixture(t)
  put({identity:{boot:bootA,ns:'pid:[123]',birth:'1'}});k.kill('ESRCH')
  const blocked=claimSharedInstance(root);assert.equal(blocked.ok,false);assert.equal(blocked.diagnostic.lock.reason,'pid-namespace-different')
  k.boot(bootB);k.kill('EPERM')
  const a=claimSharedInstance(root,{managed:true});assert.equal(a.ok,true);assert.equal(a.recovery[0].reason,'owner-previous-boot')
  a.shutdown.seal();return a.shutdown.stop()
})
test('actual self identity makes same-process lease live and synthetic earlier birth demonstrates PID reuse',t=>{
  const {root,file,put}=fixture(t),identity=instanceIdentity(instanceEnvironment())
  if(!identity?.birth){const lease=reserveDurableInstanceLease(file);assert.equal(claimSharedInstance(root).sameProcess,true);lease();return}
  put({pid:process.pid,identity:{...identity,birth:(BigInt(identity.birth)+1n).toString()}})
  const a=claimSharedInstance(root,{managed:true});assert.equal(a.ok,true);assert.equal(a.recovery[0].reason,'pid-reused')
  assert.equal(claimSharedInstance(root).sameProcess,true)
  a.shutdown.seal();return a.shutdown.stop()
})
test('corruption and transaction locks cannot be reclaimed on boot observations',t=>{
  const k=kernel(t),{root,file,put}=fixture(t)
  fs.writeFileSync(file,'corrupt');assert.equal(claimSharedInstance(root).ok,false);assert.equal(fs.existsSync(file+'.observed'),false)
  k.boot(bootB);assert.equal(claimSharedInstance(root).ok,false);assert.equal(fs.readFileSync(file,'utf8'),'corrupt')
  put();assert.equal(claimSharedInstance(root).ok,false);k.boot(bootA)
  fs.utimesSync(file,new Date(0),new Date(0))
  assert.throws(()=>withDurableFileLock(file,()=>assert.fail('never enter'),{staleMs:0}),{code:'LEDGER_BUSY'})
})
test('blocked status exposes safe evidence only to local owner and no recovery write endpoint',async t=>{
  kernel(t);const {root,put}=fixture(t);put()
  const blocked=claimSharedInstance(root);let route,log
  registerSharedInstanceBlocked({effect:f=>f(),webServer:{register:r=>{route=r}},logger:{warn:s=>{log=s}}},blocked)
  assert.match(log,/EPERM/);assert.doesNotMatch(log,/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|fish-instance-recovery-/)
  const request=async(method,path,kind='owner')=>{
    let code,data
    await route.handler({method,url:'/api/bili-duty/'+path,headers:{host:'localhost'},socket:{remoteAddress:'127.0.0.1'}},{writeHead:n=>{code=n},end:b=>{data=JSON.parse(b)}},{principal:{kind}})
    return {code,data}
  }
  const r=await request('GET','status');assert.equal(r.code,200);assert.equal(r.data.instanceDiagnostic.lock.probe,'EPERM')
  assert.equal((await request('GET','status','guest')).code,403);assert.equal((await request('POST','instance-recover')).code,423)
  assert.doesNotMatch(JSON.stringify(r),/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|fish-instance-recovery-/)
})

test('guard ownership must be proved independently; a live guard is never stolen',t=>{
  const k=kernel(t,{kill:'ESRCH'}),{root,file,put}=fixture(t);put()
  const guard=file+'.reclaim',old=JSON.stringify({pid:process.pid,token:'b'.repeat(32),at:1})
  fs.writeFileSync(guard,old)
  assert.equal(claimSharedInstance(root).ok,false)
  assert.equal(fs.readFileSync(guard,'utf8'),old)
  assert.equal(fs.existsSync(root),false)
})
test('real concurrent claimants on one dead owner allow at most one active instance',async t=>{
  const {root,file,put}=fixture(t)
  const old=spawnSync(process.execPath,['-e','console.log(process.pid)'],{encoding:'utf8',timeout:10000})
  assert.equal(old.status,0);const pid=Number(old.stdout.trim())
  put({pid})
  const url=new URL('../lib/shared-instance.mjs',import.meta.url).href
  const code=`import {claimSharedInstance} from ${JSON.stringify(url)};const a=claimSharedInstance(process.argv[1]);console.log(JSON.stringify(a));process.stdin.resume()`
  const children=[0,1].map(()=>spawn(process.execPath,['--input-type=module','-e',code,root],{stdio:['pipe','pipe','pipe'],windowsHide:true}))
  const exits=children.map(c=>once(c,'exit'))
  t.after(async()=>{for(const c of children)c.stdin.end();await Promise.all(exits)})
  const results=await Promise.all(children.map(async c=>JSON.parse(String((await once(c.stdout,'data'))[0]))))
  const successes=results.filter(r=>r.ok)
  let dead=false;try{process.kill(pid,0)}catch(e){dead=e.code==='ESRCH'}
  assert.equal(successes.length,dead?1:0);assert.equal(results.filter(r=>!r.ok).length,dead?1:2)
})

test('new DSHM leases remember boot even without PID metadata, and uptime where procfs is hidden',t=>{
  const k=kernel(t,{hideProc:true}),{root,file}=fixture(t)
  const first=reserveDurableInstanceLease(file)
  assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).identity.boot,bootA)
  k.boot(bootB)
  const second=reserveDurableInstanceLease(file)
  assert.equal(second.recovery[0].reason,'owner-previous-boot');assert.equal(first(),false);assert.equal(second(),true)
  k.boot(null);k.uptime(5000)
  const third=reserveDurableInstanceLease(file);assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).identity.up,5000)
  k.uptime(30);const fourth=reserveDurableInstanceLease(file)
  assert.equal(fourth.recovery[0].reason,'owner-previous-boot');assert.equal(third(),false);assert.equal(fourth(),true)
})

test('production apply moves from restricted old lease to normal DSHM routes after proved reboot',async t=>{
  const {apply}=await import('../index.js'),k=kernel(t),{root,file,put}=fixture(t);put()
  const originalFetch=globalThis.fetch;globalThis.fetch=async()=>{throw Error('offline fixture')}
  const logs=[],home=join(root,'..')
  let stop=async()=>[]
  const start=()=>{
    const cleanups=[],tools=[];let route
    const ctx={get:key=>key==='dshHomePath'?(...parts)=>join(home,...parts):undefined,agents:{list:()=>[]},
      logger:{info:s=>logs.push(s),warn:s=>logs.push(s)},tools:{register:x=>tools.push(x)},
      webServer:{register:r=>{if(r.path==='/api/bili-duty')route=r;return {dispose(){}}}},
      effect:fn=>{const value=fn();if(typeof value==='function')cleanups.push(value);else if(value?.dispose)cleanups.push(()=>value.dispose());return value},settings:{describe(){return []}}}
    stop=()=>Promise.allSettled(cleanups.splice(0).reverse().map(fn=>{try{return fn()}catch(e){return Promise.reject(e)}}))
    apply(ctx,{})
    return {tools,call:async path=>{let code,body;await route.handler({method:'GET',url:'/api/bili-duty/'+path,headers:{host:'127.0.0.1:3080'},socket:{remoteAddress:'127.0.0.1'}},{writeHead:n=>{code=n},end:b=>{body=JSON.parse(b)}},{principal:{kind:'owner'}});return {code,body}}}
  }
  try{
    const first=start()
    assert.equal(first.tools.length,0);assert.equal(fs.existsSync(root),false)
    assert.equal((await first.call('status')).body.instanceBlocked,true)
    await stop();k.boot(bootB)
    const current=start()
    assert.ok(current.tools.length>0);assert.equal((await current.call('status')).code,200)
    assert.equal((await current.call('status')).body.instanceBlocked,undefined)
    assert.equal((await current.call('embedding/status')).body.compatibility,'dshm-lexical')
    assert.ok(logs.some(x=>String(x).includes('共享资料运行权已恢复')&&String(x).includes('observed-reboot')))
    assert.ok((await stop()).some(row=>row.status==='fulfilled'&&row.value?.released===true))
    assert.equal(fs.existsSync(file),false)
  }finally{await stop();globalThis.fetch=originalFetch}
})

test('legacy observation upgrades to a readable boot ID without inferring a reboot on transition',async t=>{
  const k=kernel(t,{boot:null,hideProc:true}),{root,file,put}=fixture(t);put()
  fs.writeFileSync(file+'.reclaim','')
  const before=fs.readFileSync(file)
  assert.equal(claimSharedInstance(root).diagnostic.lock.observation,'recorded')
  k.boot(bootA);k.uptime(60)
  const blocked=claimSharedInstance(root)
  assert.equal(blocked.ok,false)
  assert.deepEqual(fs.readFileSync(file),before)
  for(const suffix of ['.observed','.reclaim.observed'])
    assert.equal(JSON.parse(fs.readFileSync(file+suffix)).boot,bootA)
  k.boot(null);k.uptime(20)
  const hidden=claimSharedInstance(root)
  assert.equal(hidden.ok,false)
  assert.equal(hidden.diagnostic.lock.observation,'boot-unavailable')
  assert.doesNotMatch(hidden.error,/完整重启设备一次/)
  k.boot(bootA);assert.equal(claimSharedInstance(root).ok,false)
  k.boot(bootB)
  const next=claimSharedInstance(root,{managed:true})
  assert.equal(next.ok,true)
  assert.deepEqual(next.recovery.map(x=>x.kind),['reclaim','lock'])
  next.shutdown.seal();assert.equal((await next.shutdown.stop()).released,true)
})
test('same owner boot overrides inconsistent observation, including when PID birth is visible',t=>{
  kernel(t)
  const {root,file,put}=fixture(t)
  put({pid:process.pid,identity:instanceIdentity(instanceEnvironment())})
  const before=fs.readFileSync(file)
  assert.equal(claimSharedInstance(root).ok,false)
  const observed=file+'.observed',data=JSON.parse(fs.readFileSync(observed))
  fs.writeFileSync(observed,JSON.stringify({...data,boot:bootB}))
  const blocked=claimSharedInstance(root)
  assert.equal(blocked.ok,false)
  assert.equal(blocked.diagnostic.lock.reason,'owner-identity-live')
  assert.equal(blocked.diagnostic.lock.observation,'conflict')
  assert.match(blocked.error,/不一致/)
  assert.deepEqual(fs.readFileSync(file),before)
})

test('upgrade reports failed storage without losing prior evidence or advising a false recovery',t=>{
  const k=kernel(t,{boot:null,hideProc:true}),{root,file,put}=fixture(t);put()
  assert.equal(claimSharedInstance(root).ok,false)
  const before=fs.readFileSync(file+'.observed')
  k.boot(bootA)
  const inspect=record=>inspectInstanceLease(file,{record})
  const denied=inspect(()=>{throw Error('read-only')})
  assert.equal(denied.dead,false);assert.equal(denied.diagnostic.observation,'unavailable')
  assert.deepEqual(fs.readFileSync(file+'.observed'),before)
  const flushed=inspect((p,value)=>{fs.writeFileSync(p,value);throw Error('directory flush')})
  assert.equal(flushed.dead,false);assert.equal(flushed.diagnostic.observation,'recorded')
})
