import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createPluginUpgrade,findUpgradeProfile} from '../lib/plugin-upgrade.mjs'
const name='dsh-dafeiyu-life',old='2.8.3',target='2.8.4'
const settle=()=>new Promise(resolve=>setImmediate(resolve))
function fixture(t,profile='desktop'){
 const home=mkdtempSync(join(tmpdir(),'dsh-upgrade-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 const stateDir=join(home,'bili-duty');mkdirSync(stateDir)
 const dir=p=>join(home,'profiles',p,'node_modules',name)
 const put=(p,v)=>{const d=dir(p);mkdirSync(d,{recursive:true});writeFileSync(join(d,'package.json'),JSON.stringify({name,version:v}))}
 put('desktop',old);put('web',old)
 const opts={home,pluginDir:dir(profile),stateDir,current:old,launch:()=>({command:'fixture-dsh',args:['cli'],env:{ELECTRON_RUN_AS_NODE:'1'}})}
 return {home,stateDir,dir,put,opts,make:(spawnTo,extra={})=>createPluginUpgrade({...opts,spawnTo,...extra})}
}
for(const profile of ['desktop','web'])test('pins target and actual '+profile+' profile; verifies disk and restart separately',async t=>{
 const f=fixture(t,profile);let release,calls=0
 const run=f.make(async(cmd,args,options)=>{calls++;assert.equal(cmd,'fixture-dsh');assert.deepEqual(args,['cli','plugin','--profile',profile,'add',name+'@'+target]);assert.equal(options.env.DSH_HOME,f.home);assert.equal(options.env.ELECTRON_RUN_AS_NODE,'1');await new Promise(r=>release=r);f.put(profile,target);return 0})
 assert.equal(run.start({target,source:'npm'}).phase,'installing');assert.equal(run.start({target,source:'npm'}).busy,true);assert.equal(calls,1)
 release();await settle();assert.equal(run.status().phase,'restart-required');assert.equal(run.status().current,old);assert.equal(run.status().installed,target)
 assert.equal(run.start({target,source:'npm'}).phase,'restart-required');assert.equal(calls,1)
 const stillOld=f.make(()=>assert.fail(),{current:old});assert.equal(stillOld.status().phase,'failed');assert.equal(stillOld.status().reason,'restart-not-applied')
 const restarted=f.make(()=>assert.fail(),{current:target});assert.equal(restarted.status().phase,'applied');assert.equal(restarted.status().completed,3)
 assert.equal(JSON.parse(readFileSync(join(f.dir(profile==='desktop'?'web':'desktop'),'package.json'))).version,old)
})
test('exit zero / Already up to date does not imply installed target',async t=>{
 const f=fixture(t),run=f.make(async()=>0);run.start({target,source:'npm'});await settle();assert.equal(run.status().phase,'failed');assert.equal(run.status().reason,'version-mismatch');assert.equal(run.status().exitCode,0);assert.equal(run.status().installed,old)
})
test('nonzero exit, missing CLI and unknown profile never report success',async t=>{
 const f=fixture(t),run=f.make(async()=>7);run.start({target,source:'npm'});await settle();assert.equal(run.status().reason,'cli-exit');assert.equal(run.status().exitCode,7)
 const missing=f.make(()=>assert.fail(),{launch:()=>({missing:true})});missing.start({target,source:'npm'});assert.equal(missing.status().reason,'cli-unavailable')
 const unknown=f.make(()=>assert.fail(),{pluginDir:f.home});assert.equal(unknown.start({target,source:'npm'}).ok,false)
})
test('pnpm real path link identifies the profile; ambiguous shared store is not guessed',t=>{
 const f=fixture(t),store=join(f.home,'store');mkdirSync(store);writeFileSync(join(store,'package.json'),JSON.stringify({name,version:old}))
 for(const p of ['desktop','web']){rmSync(f.dir(p),{recursive:true});symlinkSync(store,f.dir(p),process.platform==='win32'?'junction':'dir');if(p==='desktop')assert.equal(findUpgradeProfile(f.home,store).name,'desktop')}
 assert.equal(findUpgradeProfile(f.home,store),null);assert.equal(findUpgradeProfile(f.home,f.dir('desktop')).name,'desktop')
 // A canonical store under desktop still cannot prove desktop owns the process.
 const nested=join(f.home,'profiles','desktop','store');mkdirSync(nested);writeFileSync(join(nested,'package.json'),JSON.stringify({name,version:old}))
 for(const p of ['desktop','web']){rmSync(f.dir(p),{recursive:true});symlinkSync(nested,f.dir(p),process.platform==='win32'?'junction':'dir')}
 assert.equal(findUpgradeProfile(f.home,nested),null)
})
test('an interrupted install is not a success and exact GitHub artifact is pinned',async t=>{
 const f=fixture(t),run=f.make(async(cmd,args)=>{assert.equal(args.at(-1),`https://github.com/minedalang/dsh-dafeiyu-life/releases/download/v2.8.4/dsh-dafeiyu-life-${process.platform}-${process.arch}.tgz`);return 1})
 run.start({target,source:'github'});const restarted=f.make(()=>assert.fail());assert.equal(restarted.status().reason,'interrupted');await settle();assert.equal(run.status().phase,'failed')
})
