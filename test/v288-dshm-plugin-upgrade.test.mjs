import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {runDshmPluginInstall,readDshmPluginReceipt} from '../lib/dshm-plugin-upgrade.mjs'
import {createPluginUpgrade} from '../lib/plugin-upgrade.mjs'
const name='dsh-dafeiyu-life',current='2.8.8-dev.7',target='2.8.8'
function fixture(t){
 const home=mkdtempSync(join(tmpdir(),'dshm-upgrade-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 const profileDir=join(home,'profiles','ondevice'),pluginDir=join(profileDir,'node_modules',name),stateDir=join(home,'bili-duty'),queue=join(home,'install-queue')
 for(const p of [pluginDir,stateDir,queue])mkdirSync(p,{recursive:true})
 const put=v=>writeFileSync(join(pluginDir,'package.json'),JSON.stringify({name,version:v}))
 put(current);writeFileSync(join(stateDir,'test-data'),'preserve')
 const make=extra=>createPluginUpgrade({home,pluginDir,stateDir,current,dshm:true,launch:()=>assert.fail('never spawn desktop CLI'),...extra})
 return {home,profileDir,pluginDir,stateDir,queue,put,make}
}
test('DSHM owner-confirmed install submits exact native queue, host receipt and installed version; requires restart',async t=>{
 const f=fixture(t);let count=0
 const run=f.make({hostInstall:input=>runDshmPluginInstall({...input,wait:async()=>{
  const req=readdirSync(f.queue).find(x=>x.endsWith('.req'));assert.ok(req)
  const base=join(f.queue,req.slice(0,-4))
  assert.equal(readFileSync(base+'.dir','utf8'),f.profileDir)
  assert.equal(readFileSync(base+'.req','utf8'),'npm install '+name+'@'+target+' --registry https://registry.npmjs.org --save-exact')
  count++;f.put(target);writeFileSync(base+'.done',JSON.stringify({ok:true,name,version:target}));rmSync(base+'.req');rmSync(base+'.dir')
 }})})
 assert.equal(run.start({source:'npm',target}).reason,'confirmation-required');assert.equal(readdirSync(f.queue).length,0)
 assert.equal(run.start({source:'github',target,confirmedTarget:target}).reason,'dshm-installer-unavailable')
 assert.equal(run.start({source:'npm',target,confirmedTarget:target}).phase,'installing');await run.closeAndWait()
 assert.equal(count,1);assert.equal(run.status().phase,'restart-required');assert.equal(run.status().installed,target)
 assert.equal(f.make({current:target}).status().phase,'idle')
 assert.equal(readFileSync(join(f.stateDir,'test-data'),'utf8'),'preserve')
})
test('missing host queue, prerelease target, unexpected receipt and failure deny false success',async t=>{
 const f=fixture(t),requestId='dafeiyu-'+randomUUID(),base=join(f.queue,requestId)
 assert.equal(f.make().start({source:'npm',target:'2.8.8-dev.8'}).reason,'dshm-installer-unavailable')
 const result=await runDshmPluginInstall({home:f.home,profileDir:f.profileDir,target,requestId,wait:async()=>writeFileSync(base+'.done',JSON.stringify({ok:true,name,version:'2.8.7',secret:'never expose'}))})
 assert.deepEqual(result,{ok:false,reason:'version-mismatch'})
 rmSync(base+'.done');writeFileSync(base+'.fail',JSON.stringify({ok:false,error:'private'}))
 assert.deepEqual(readDshmPluginReceipt(f.home,requestId,target),{ok:false,reason:'dshm-install-failed'})
 rmSync(f.queue,{recursive:true})
 assert.equal(f.make().start({source:'npm',target,confirmedTarget:target}).reason,'dshm-installer-unavailable')
})
test('timeout waits for late host receipt without resubmission; verifies runtime and disk separately',async t=>{
 const f=fixture(t),run=f.make({hostInstall:i=>runDshmPluginInstall({...i,timeoutMs:0})})
 run.start({source:'npm',target,confirmedTarget:target});await run.closeAndWait()
 assert.equal(run.status().reason,'dshm-result-unknown')
 const resumed=f.make()
 assert.equal(resumed.start({source:'npm',target,confirmedTarget:target}).reason,'dshm-result-unknown')
 assert.equal(resumed.reconcileUnavailable({latest:'2.8.7',hasNew:false,source:'npm'}),false)
 const req=readdirSync(f.queue).find(x=>x.endsWith('.req')),base=join(f.queue,req.slice(0,-4))
 writeFileSync(base+'.fail',JSON.stringify({ok:false,error:'network'}))
 assert.equal(resumed.status().reason,'dshm-install-failed')
 assert.equal(readdirSync(f.queue).filter(x=>x.endsWith('.req')).length,1)
})
