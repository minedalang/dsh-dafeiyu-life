import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,renameSync,existsSync,rmSync,utimesSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {claimSharedInstance,registerSharedInstanceBlocked} from '../lib/shared-instance.mjs'
import {apply} from '../index.js'
const url=new URL('../lib/shared-instance.mjs',import.meta.url).href
const code=`import {claimSharedInstance} from ${JSON.stringify(url)};const result=claimSharedInstance(process.argv[1]);console.log(JSON.stringify(result));if(result.ok&&process.argv[2]==='hold')process.stdin.resume();`
const home=t=>{const dir=mkdtempSync(join(tmpdir(),'fish-instance-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
const run=(root)=>{const result=spawnSync(process.execPath,['--input-type=module','-e',code,root],{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout)}
async function hold(t,root){
 const child=spawn(process.execPath,['--input-type=module','-e',code,root,'hold'],{stdio:['pipe','pipe','pipe'],windowsHide:true})
 const exit=once(child,'exit');t.after(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();await exit})
 const [data]=await once(child.stdout,'data');assert.equal(JSON.parse(data.toString()).ok,true)
 return {child,exit}
}
test('shared home: two real processes compete, even after live root is renamed; handover after exit',async t=>{
 const dir=home(t),root=join(dir,'bili-duty'),other=join(dir,'other-home','bili-duty')
 mkdirSync(root);writeFileSync(join(root,'config.json'),'original')
 const {child,exit}=await hold(t,root),file=root+'.instance.lock',original=readFileSync(file,'utf8')
 // No timeout expires a live owner's reservation.
 utimesSync(file,new Date(0),new Date(0));assert.equal(run(root).ok,false)
 renameSync(root,root+'-original');assert.equal(run(root).ok,false);assert.equal(existsSync(root),false)
 assert.equal(readFileSync(file,'utf8'),original);assert.equal(run(other).ok,true)
 child.stdin.end();await exit
 // The previous PID is dead; the same original home can start again.
 assert.equal(run(root).ok,true);assert.equal(readFileSync(join(root+'-original','config.json'),'utf8'),'original')
})
test('abrupt process death permits reclaim, unknown/corrupt ownership never authorizes deletion',async t=>{
 const root=join(home(t),'bili-duty'),file=root+'.instance.lock';const {child,exit}=await hold(t,root)
 child.kill('SIGKILL');await exit;assert.equal(run(root).ok,true)
 // A malformed reservation cannot be safely reclaimed.
 writeFileSync(file,'unknown');assert.equal(run(root).ok,false);assert.equal(readFileSync(file,'utf8'),'unknown')
})
test('production apply exits before business startup for occupied home; only owner status is available',async t=>{
 const dir=home(t),root=join(dir,'bili-duty');await hold(t,root)
 let route,registered=0
 const ctx={get:k=>k==='dshHomePath'?(...parts)=>join(dir,...parts):assert.fail('business service read: '+k),logger:{warn(){}},effect:f=>f(),webServer:{register(r){registered++;route=r;return {dispose(){}}}},tools:{register(){assert.fail('business tool registered')}}}
 apply(ctx,{});assert.equal(registered,1);assert.equal(route.auth,'required');assert.equal(existsSync(root),false)
 const request=async(method,path,peer={principal:{kind:'owner'}},origin='http://127.0.0.1:5429')=>{
  let status,body;await route.handler({method,url:'/api/bili-duty/'+path,headers:{host:'127.0.0.1:5429',origin},socket:{remoteAddress:'127.0.0.1'}},{writeHead(n){status=n},end(data){body=JSON.parse(data)}},peer);return {status,body}
 }
 const result=await request('GET','status?view=settings');assert.equal(result.status,200);assert.equal(result.body.instanceBlocked,true);assert.equal(result.body.config,undefined)
 assert.equal((await request('POST','config')).status,423);assert.equal((await request('POST','migration/cancel')).status,423);assert.equal((await request('POST','upgrade')).status,423)
 assert.equal((await request('GET','status',{principal:{kind:'guest'}})).status,403);assert.equal((await request('GET','status',undefined,'https://elsewhere.example')).status,403)
 assert.equal(existsSync(root),false)
})
test('duplicate activation in the same process cannot overwrite active routes',t=>{
 const root=join(home(t),'bili-duty');assert.equal(claimSharedInstance(root).ok,true)
 const next=claimSharedInstance(root);assert.equal(next.sameProcess,true)
 assert.throws(()=>registerSharedInstanceBlocked({effect(){assert.fail('overwrites routes')}},next),/完全退出 DSH/)
})

test('blocked-instance legacy rejection reports only request header presence',async()=>{
 let route
 const ctx={connection:{requestRejection(){},admit(){return {rejection:401}}},effect:f=>f(),webServer:{register(r){route=r}}}
 registerSharedInstanceBlocked(ctx,{error:'blocked'})
 let status,body
 await route.handler({method:'GET',url:'/api/bili-duty/status',headers:{host:'127.0.0.1:3080',cookie:'dsh-auth-secret=private-value'},socket:{remoteAddress:'127.0.0.1'}},{writeHead(n){status=n},end(s){body=JSON.parse(s)}})
 assert.equal(status,401);assert.equal(body.code,'host-auth-required');assert.deepEqual(body.authDiagnostic,{path:'legacy-admit',cookieHeader:'present',authorizationHeader:'absent'});assert.doesNotMatch(JSON.stringify(body),/private-value|dsh-auth-secret/)
})
