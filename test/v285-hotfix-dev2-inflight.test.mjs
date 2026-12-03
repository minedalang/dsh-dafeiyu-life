import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInstanceWork,createInstanceChildObserver,createInstanceShutdown} from '../lib/instance-shutdown.mjs'
import {createPluginUpgrade} from '../lib/plugin-upgrade.mjs'
import {claimSharedInstance} from '../lib/shared-instance.mjs'

const gate=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}
const tick=()=>new Promise(r=>setImmediate(r))
const homeFor=t=>{const home=mkdtempSync(join(tmpdir(),'fish-hotfix-inflight-'));t.after(()=>rmSync(home,{recursive:true,force:true}));return home}

test('admitted operations drain through actual success or failure; new calls never run after closure',async()=>{
 const work=createInstanceWork(),hold=gate(),failed=gate(),left=work.enter(),ran=[]
 const first=work.run(async()=>{await hold.promise;ran.push('write-finished');return 7})
 const second=work.run(async()=>{await failed.promise;throw Error('operation failed')})
 const rejection=assert.rejects(second,/operation failed/)
 let done=false;const drain=work.closeAndWait();assert.equal(work.closeAndWait(),drain);void drain.then(()=>{done=true})
 assert.equal(work.enter(),null);await assert.rejects(work.run(()=>assert.fail('late task admitted')),/安全停止/)
 left();left();hold.resolve();assert.equal(await first,7);await tick();assert.equal(done,false)
 failed.resolve();await rejection;assert.equal(await drain,true);assert.deepEqual(ran,['write-finished'])
})

test('direct child observation awaits actual close, not caller result or kill request',async t=>{
 const children=createInstanceChildObserver(spawn)
 const c=children.start(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true})
 const closed=once(c,'close');t.after(async()=>{if(c.exitCode===null&&!c.killed)c.kill();await closed})
 await once(c,'spawn');let settled=false;const wait=children.waitForCurrent().then(v=>{settled=true;return v})
 await tick();assert.equal(settled,false);c.kill();assert.equal(settled,false);await closed;assert.equal(await wait,true)
 // Snapshot is not a claim that no future unreviewed child can start.
 const next=children.start(process.execPath,['-e',''],{stdio:'ignore',windowsHide:true});await once(next,'close');assert.equal(await children.waitForCurrent(),true)
})

for(const profile of ['desktop','web'])test('2.8.4-style npm install in '+profile+' settles final receipt before shutdown, without hot activation',async t=>{
 const home=homeFor(t),root=join(home,'bili-duty'),pluginDir=join(home,'profiles',profile,'node_modules','dsh-dafeiyu-life')
 mkdirSync(root);mkdirSync(pluginDir,{recursive:true})
 const manifest=join(pluginDir,'package.json'),put=version=>writeFileSync(manifest,JSON.stringify({name:'dsh-dafeiyu-life',version}))
 put('2.8.4');const pending=gate(),owner=claimSharedInstance(root,{managed:true}),before=readFileSync(root+'.instance.lock','utf8')
 let calls=0
 const options={home,pluginDir,stateDir:root,current:'2.8.4',launch:()=>({command:'fixture-dsh',args:['cli']}),spawnTo:async(cmd,args)=>{calls++;assert.equal(cmd,'fixture-dsh');assert.deepEqual(args,['cli','plugin','--profile',profile,'add','dsh-dafeiyu-life@2.8.5']);await pending.promise;put('2.8.5');return 0}}
 const upgrade=createPluginUpgrade(options)
 owner.shutdown.register('installer',()=>upgrade.closeAndWait())
 assert.equal(upgrade.start({target:'2.8.5',source:'npm'}).phase,'installing')
 let stopped=false;const stop=owner.shutdown.stop().then(result=>{stopped=true;return result})
 assert.equal(upgrade.start({target:'2.8.5',source:'npm'}).ok,false);await tick();assert.equal(stopped,false)
 assert.equal(claimSharedInstance(root).sameProcess,true);pending.resolve();assert.equal((await stop).reason,'coverage-incomplete');assert.equal(calls,1)
 const file=join(root,'plugin-upgrade-'+profile+'.json');assert.equal(JSON.parse(readFileSync(file,'utf8')).phase,'restart-required')
 assert.equal(readFileSync(root+'.instance.lock','utf8'),before)
 assert.equal(createPluginUpgrade({...options,current:'2.8.5'}).status().phase,'idle')
 assert.equal(JSON.parse(readFileSync(file,'utf8')).phase,'applied')
})

test('a rejected install still writes failure evidence before its stop receipt; no retry after close',async t=>{
 const home=homeFor(t),root=join(home,'bili-duty'),pluginDir=join(home,'profiles','desktop','node_modules','dsh-dafeiyu-life');mkdirSync(root);mkdirSync(pluginDir,{recursive:true});writeFileSync(join(pluginDir,'package.json'),JSON.stringify({name:'dsh-dafeiyu-life',version:'2.8.4'}))
 const gateInstall=gate(),upgrade=createPluginUpgrade({home,pluginDir,stateDir:root,current:'2.8.4',launch:()=>({command:'fixture'}),spawnTo:async()=>{await gateInstall.promise;throw Error('install error')}})
 upgrade.start({target:'2.8.5',source:'npm'});const stop=upgrade.closeAndWait();assert.equal(upgrade.closeAndWait(),stop);gateInstall.resolve();assert.equal(await stop,true)
 assert.equal(upgrade.status().phase,'failed');assert.equal(upgrade.status().reason,'upgrade-error');assert.equal(upgrade.start({target:'2.8.5',source:'npm'}).ok,false)
})

test('production apply waits for an authenticated in-flight update query; rejects new requests and tools, then releases lease',async t=>{
 const home=homeFor(t),root=join(home,'bili-duty'),cleanups=[],tools=[];let route
 const originalFetch=globalThis.fetch,fetchStarted=gate(),fetchFinish=gate();let requests=0
 globalThis.fetch=async url=>{assert.equal(String(url),'https://registry.npmjs.org/dsh-dafeiyu-life/latest');requests++;fetchStarted.resolve();await fetchFinish.promise;return {ok:true,json:async()=>({version:'2.8.5'})}}
 t.after(()=>{globalThis.fetch=originalFetch;fetchFinish.resolve()})
 const {apply}=await import('../index.js')
 const ctx={get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,agents:{list:()=>[]},logger:{info(){},warn(){}},tools:{register(spec){tools.push(spec)}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){if(x.kind==='prefix'&&x.path==='/api/bili-duty')route=x;return {dispose(){}}}},effect:fn=>{const value=fn();if(typeof value==='function')cleanups.push(value);else if(value?.dispose)cleanups.push(()=>value.dispose());return value},settings:{describe(){return []}}}
 let stopJob;const stop=()=>stopJob??=Promise.allSettled([...cleanups].reverse().map(fn=>{try{return fn()}catch(e){return Promise.reject(e)}}))
 t.after(async()=>{fetchFinish.resolve();await stop()})
 apply(ctx,{});assert.ok(route);assert.ok(tools.length)
 const before=readFileSync(root+'.instance.lock','utf8')
 const request=async path=>{let status,payload;await route.handler({method:'GET',url:'/api/bili-duty/'+path,headers:{host:'127.0.0.1:8011',origin:'http://127.0.0.1:8011'},socket:{remoteAddress:'127.0.0.1'}},{writeHead(code){status=code},end(s){payload=s}},{principal:{kind:'owner'}});return {status,payload:JSON.parse(payload)}}
 const active=request('update?source=npm&refresh=1');await fetchStarted.promise
 let done=false;const stopping=stop().then(v=>{done=true;return v});await tick();assert.equal(done,false)
 assert.equal((await request('update?source=npm&refresh=1')).status,503);assert.equal(requests,1)
 const tool=tools.find(x=>x.name==='bili_whoami');assert.ok(tool);const result=await tool.execute({},{});assert.equal(result.blocked,true)
 assert.equal(readFileSync(root+'.instance.lock','utf8'),before)
 fetchFinish.resolve();assert.equal((await active).status,200)
 const results=await stopping;assert.ok(results.some(row=>row.status==='fulfilled'&&row.value?.released===true),JSON.stringify(results))
 assert.equal(existsSync(root+'.instance.lock'),false)
})
