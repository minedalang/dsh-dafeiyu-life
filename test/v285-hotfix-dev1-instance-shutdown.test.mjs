import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {claimSharedInstance} from '../lib/shared-instance.mjs'
import {createInstanceShutdown,trackChildClose} from '../lib/instance-shutdown.mjs'
import {createLifeResourceScheduler} from '../lib/life-resource-scheduler.mjs'
import {McpClient} from '../lib/mcp.mjs'

const rootFor=t=>{const dir=mkdtempSync(join(tmpdir(),'fish-hotfix-instance-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return join(dir,'bili-duty')}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}
const moduleUrl=new URL('../lib/shared-instance.mjs',import.meta.url).href
const entryUrl=new URL('../index.js',import.meta.url).href
function otherClaim(root){
 const p=spawnSync(process.execPath,['--input-type=module','-e',`import {claimSharedInstance} from ${JSON.stringify(moduleUrl)};console.log(JSON.stringify(claimSharedInstance(process.argv[1])))`,root],{encoding:'utf8',windowsHide:true,timeout:10000})
 assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout)
}

test('exact owner releases only after every sealed stop participant actually settles; duplicate PID does not take over',async t=>{
 const root=rootFor(t),file=root+'.instance.lock',a=claimSharedInstance(root,{managed:true});assert.equal(a.ok,true)
 const old=readFileSync(file,'utf8'),gate=deferred(),started=[]
 a.shutdown.register('a',()=>{started.push('a');return gate.promise})
 a.shutdown.register('b',()=>{started.push('b');return true})
 a.shutdown.seal()
 const job=a.shutdown.stop();assert.equal(a.shutdown.stop(),job);assert.deepEqual(started,['a','b'])
 assert.equal(a.shutdown.isStopping(),true);assert.throws(()=>a.shutdown.register('c',()=>true))
 assert.equal(claimSharedInstance(root).sameProcess,true);assert.equal(otherClaim(root).ok,false);assert.equal(readFileSync(file,'utf8'),old)
 gate.resolve(true);assert.deepEqual(await job,{released:true,reason:'released'});assert.equal(existsSync(file),false)
 const b=claimSharedInstance(root,{managed:true});assert.equal(b.ok,true);const newer=readFileSync(file,'utf8');assert.notEqual(newer,old)
 await a.shutdown.stop();assert.equal(readFileSync(file,'utf8'),newer,'stale disposer cannot delete the new owner')
 b.shutdown.seal();assert.equal((await b.shutdown.stop()).released,true)
})

test('unsealed production-style coverage and failed receipts preserve exact lock bytes',async t=>{
 for(const mode of ['unsealed','false','throw','reject','undefined']){
  const root=rootFor(t),file=root+'.instance.lock',a=claimSharedInstance(root,{managed:true}),old=readFileSync(file,'utf8')
  a.shutdown.register('worker',()=>{if(mode==='throw')throw Error('stop failed');if(mode==='reject')return Promise.reject(Error('stop failed'));return mode==='unsealed'?true:mode==='false'?false:undefined})
  if(mode!=='unsealed')a.shutdown.seal()
  const result=await a.shutdown.stop();assert.equal(result.released,false);assert.equal(result.reason,mode==='unsealed'?'coverage-incomplete':'stop-unconfirmed');assert.equal(readFileSync(file,'utf8'),old)
  assert.equal(claimSharedInstance(root).sameProcess,true)
 }
})

test('a timeout is never a stop receipt; late success cannot release, and foreign token is not deleted',async t=>{
 let releases=0;const gate=deferred(),s=createInstanceShutdown(()=>{releases++;return true},{timeoutMs:20})
 s.register('worker',()=>gate.promise);s.seal();assert.deepEqual(await s.stop(),{released:false,reason:'stop-timeout'});gate.resolve(true);await tick();assert.equal(releases,0)
 const root=rootFor(t),file=root+'.instance.lock',a=claimSharedInstance(root,{managed:true}),row=JSON.parse(readFileSync(file,'utf8'))
 const foreign=JSON.stringify({...row,token:'0'.repeat(32)});writeFileSync(file,foreign)
 a.shutdown.seal();assert.deepEqual(await a.shutdown.stop(),{released:false,reason:'ownership-unconfirmed'});assert.equal(readFileSync(file,'utf8'),foreign)
})

test('legacy process-lifetime owner blocks the actual reimported entry; new process reclaims only after exit',t=>{
 const root=rootFor(t),script=`import assert from 'node:assert/strict';import {readFileSync,existsSync} from 'node:fs';import {dirname,join} from 'node:path';import {claimSharedInstance} from ${JSON.stringify(moduleUrl)};import {apply} from ${JSON.stringify(entryUrl+'?hotfix-replacement')};const root=process.argv[1];assert.equal(claimSharedInstance(root).ok,true);const file=root+'.instance.lock',before=readFileSync(file,'utf8');const ctx={get:k=>k==='dshHomePath'?(...parts)=>join(dirname(root),...parts):assert.fail('business service read: '+k),effect(){assert.fail('unexpected route or effect')},tools:{register(){assert.fail('unexpected tool')}}};assert.throws(()=>apply(ctx,{}),/完全退出 DSH/);assert.equal(readFileSync(file,'utf8'),before);assert.equal(existsSync(root),false);`
 const p=spawnSync(process.execPath,['--input-type=module','-e',script,root],{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(p.status,0,p.stderr)
 assert.equal(otherClaim(root).ok,true)
})

test('scheduler closes admissions immediately and waits for all admitted leases, including empty requests',async()=>{
 const s=createLifeResourceScheduler({getAccountTag:()=> 'a'.repeat(16)})
 const hold=await s.acquire({resources:{model:1}}),empty=s.tryAcquire({resources:{}}),pending=s.run({resources:{model:1}},()=>assert.fail('queued work admitted during stop'))
 const rejected=assert.rejects(pending,/life-resource-closed/)
 let finished=false;const job=s.closeAndWait().then(v=>{finished=true;return v});await rejected
 await tick();assert.equal(finished,false);assert.equal(s.tryAcquire({resources:{}}),null)
 await assert.rejects(s.acquire(),/life-resource-closed/);hold();hold();await tick();assert.equal(finished,false)
 empty();empty();assert.equal(await job,true);assert.equal(await s.closeAndWait(),true)
})

test('a real child is not settled until close, even if a kill was requested',async t=>{
 const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true}),record=trackChildClose(child)
 t.after(async()=>{if(!record.isClosed()){child.kill();await record.done}})
 await once(child,'spawn');assert.equal(record.isClosed(),false);child.kill();assert.equal(record.isClosed(),false)
 assert.equal(await record.done,true);assert.equal(record.isClosed(),true)
})

test('shared MCP permanent shutdown observes real child close, including already-stopping workers, and prevents restart',async t=>{
 // Minimal local stdio fixture, no Python, model, or external writes.
 const fixture=`const rl=require('node:readline').createInterface({input:process.stdin});rl.on('line',line=>{const x=JSON.parse(line);if(x.id!==undefined)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:x.id,result:{}})+'\\n')});setInterval(()=>{},1000)`
 const client=new McpClient({command:process.execPath,args:['-e',fixture]});t.after(()=>client.shutdown())
 await client.start();const first=client.proc;assert.ok(first?.pid)
 const firstClosed=once(first,'close');client.stop();assert.equal(client.running,false)
 const job=client.shutdown();assert.equal(client.shutdown(),job);await firstClosed;assert.equal(await job,true)
 assert.equal(client.children.size,0);await assert.rejects(client.start(),e=>e.transportCode==='worker-closed')
})

test('production entry seals after registering main shutdown participants',()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
 assert.match(source,/claimSharedInstance\(bootRoot,\{managed:true\}\)/)
 for(const name of ['life-resource','shared-mcp','direct-children-snapshot','admitted-work','embedding-runtime'])assert.ok(source.includes(`instanceShutdown.register('${name}'`))
 assert.match(source,/instanceShutdown\.register\('direct-children-snapshot',\(\)=>instanceWork\.closeAndWait\(\)\.then\(\(\)=>instanceChildren\.waitForCurrent\(\)\)\)/)
 assert.match(source,/ctx\.effect\(\(\)=>\(\)=>instanceShutdown\.stop\(\)/)
 assert.ok(source.lastIndexOf('instanceShutdown.seal()')>source.lastIndexOf('instanceShutdown.register('))
})

test('real production startup, disposal and same-process reactivation transfer the lease',async t=>{
 const root=rootFor(t),home=join(root,'..'),file=root+'.instance.lock'
 const {apply}=await import('../index.js')
 const activate=()=>{
  const cleanups=[],tools=[];let route
  const ctx={get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,agents:{list:()=>[]},logger:{info(){},warn(){}},tools:{register(spec){tools.push(spec)}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){if(x.kind==='prefix'&&x.path==='/api/bili-duty')route=x;return {dispose(){}}}},effect:fn=>{const value=fn();if(typeof value==='function')cleanups.push(value);else if(value?.dispose)cleanups.push(()=>value.dispose());return value},settings:{describe(){return []}}}
  let stopped
  const stop=()=>stopped??=Promise.allSettled([...cleanups].reverse().map(fn=>{try{return fn()}catch(e){return Promise.reject(e)}}))
  t.after(stop)
  apply(ctx,{});assert.equal(typeof route?.handler,'function')
  const request=async()=>{let status;await route.handler({method:'GET',url:'/api/bili-duty/status',headers:{host:'127.0.0.1:8011',origin:'http://127.0.0.1:8011'},socket:{remoteAddress:'127.0.0.1'}},{writeHead(code){status=code},end(){}},{principal:{kind:'owner'}});return status}
  return {stop,request,tools}
 }
 const a=activate(),before=JSON.parse(readFileSync(file,'utf8'))
 assert.equal(await a.request(),200);assert.equal(claimSharedInstance(root).sameProcess,true)
 const results=await a.stop()
 assert.ok(results.some(row=>row.status==='fulfilled'&&row.value?.released===true),JSON.stringify(results))
 assert.equal(await a.request(),503,'late old management handler is fenced')
 assert.equal(existsSync(file),false)
 const b=activate(),after=JSON.parse(readFileSync(file,'utf8'))
 assert.equal(before.pid,after.pid);assert.notEqual(before.token,after.token)
 assert.equal(await b.request(),200);await a.stop();assert.equal(JSON.parse(readFileSync(file,'utf8')).token,after.token)
 assert.equal((await a.tools.find(x=>x.name==='bili_whoami').execute({},{})).blocked,true)
 assert.ok((await b.stop()).some(row=>row.status==='fulfilled'&&row.value?.released===true));assert.equal(existsSync(file),false)
})
