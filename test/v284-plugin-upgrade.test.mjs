import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Readable} from 'node:stream'
import {createPluginUpgrade,findUpgradeProfile,evaluatePluginUpdate,selectPluginUpdate} from '../lib/plugin-upgrade.mjs'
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
 const restarted=f.make(()=>assert.fail(),{current:target});assert.equal(restarted.status().phase,'idle');assert.equal(restarted.status().current,target);assert.equal(restarted.status().installed,target)
 const receiptFile=join(f.stateDir,'plugin-upgrade-'+profile+'.json'),verified=readFileSync(receiptFile,'utf8')
 assert.equal(JSON.parse(verified).phase,'applied');assert.ok(JSON.parse(verified).appliedInstance);assert.equal(JSON.parse(verified).completed,3)
 assert.equal(restarted.status().phase,'idle');assert.equal(readFileSync(receiptFile,'utf8'),verified,'polling must not rewrite the receipt')
 const reopened=f.make(()=>assert.fail(),{current:target});assert.equal(reopened.status().phase,'idle');assert.equal(reopened.status().current,target);assert.equal(reopened.status().installed,target)
 assert.equal(f.make(()=>assert.fail(),{current:target}).status().phase,'idle');assert.equal(readFileSync(receiptFile,'utf8'),verified,'historical receipt is preserved')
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

test('legacy successful receipts are reconciled once; a subsequent upgrade replaces the historical receipt',async t=>{
 const f=fixture(t),receiptFile=join(f.stateDir,'plugin-upgrade-desktop.json'),next='2.8.5'
 f.put('desktop',target)
 writeFileSync(receiptFile,JSON.stringify({phase:'restart-required',target,from:old,instance:'old-host',completed:3,exitCode:0}))
 const first=f.make(()=>assert.fail(),{current:target});assert.equal(first.status().phase,'idle')
 const second=f.make(async()=>{f.put('desktop',next);return 0},{current:target});assert.equal(second.status().phase,'idle')
 second.start({target:next,source:'npm'});await settle();assert.equal(second.status().phase,'restart-required')
 const third=f.make(()=>assert.fail(),{current:next});assert.equal(third.status().phase,'idle');assert.equal(third.status().current,next);assert.equal(JSON.parse(readFileSync(receiptFile,'utf8')).target,next)
 assert.equal(f.make(()=>assert.fail(),{current:next}).status().phase,'idle')
})
test('failed and unverified restart receipts are not hidden by repeated launches',async t=>{
 const f=fixture(t),run=f.make(async()=>{f.put('desktop',target);return 0});run.start({target,source:'npm'});await settle()
 for(let i=0;i<2;i++){const s=f.make(()=>assert.fail()).status();assert.equal(s.phase,'failed');assert.equal(s.reason,'restart-not-applied')}
 const first=f.make(()=>assert.fail(),{current:target});assert.equal(first.status().phase,'idle')
 // A later external installation does not resurrect a historical success or failure.
 f.put('desktop','2.8.5');assert.equal(f.make(()=>assert.fail(),{current:'2.8.5'}).status().phase,'idle')
})

test('already verified historical receipt from the previous candidate stays idle; a newer target is still installable',async t=>{
 const f=fixture(t),receiptFile=join(f.stateDir,'plugin-upgrade-desktop.json'),next='2.8.5'
 f.put('desktop',target)
 const historical=JSON.stringify({phase:'applied',target,from:old,appliedInstance:'previous-host',completed:3,exitCode:0})
 writeFileSync(receiptFile,historical)
 const run=f.make(async()=>{f.put('desktop',next);return 0},{current:target})
 assert.equal(run.status().phase,'idle');assert.equal(readFileSync(receiptFile,'utf8'),historical)
 run.start({target:next,source:'npm'});await settle();assert.equal(run.status().phase,'restart-required')
 assert.equal(f.make(()=>assert.fail(),{current:next}).status().phase,'idle')
})


test('old local candidate upgrade receipt retires only after a confirmed registry check, with history preserved',async t=>{
 const f=fixture(t),current='2.8.4-rc.1',candidate='2.8.4-rc.2',older='2.8.3-rc.1',receiptFile=join(f.stateDir,'plugin-upgrade-desktop.json')
 f.put('desktop',current)
 // Old updater did not persist its successful runtime observation; after
 // manually reinstalling rc.1 the old rc.2 receipt appears as a failure.
 writeFileSync(receiptFile,JSON.stringify({phase:'restart-required',target:candidate,from:current,instance:'old-host',completed:3,exitCode:0}))
 const run=f.make(async()=>{f.put('desktop',candidate);return 0},{current})
 assert.equal(run.status().phase,'failed');assert.equal(run.status().reason,'version-mismatch')
 const unchanged=readFileSync(receiptFile,'utf8')
 for(const check of [{latest:'',hasNew:false,source:'npm'},{latest:candidate,hasNew:true,source:'npm'},{latest:older,hasNew:false,source:'github'}])assert.equal(run.reconcileUnavailable(check),false)
 assert.equal(readFileSync(receiptFile,'utf8'),unchanged)
 assert.equal(run.reconcileUnavailable({latest:older,hasNew:false,source:'npm'}),true)
 assert.equal(run.status().phase,'idle')
 const retired=JSON.parse(readFileSync(receiptFile,'utf8'))
 assert.equal(retired.phase,'dismissed');assert.equal(retired.previousPhase,'restart-required');assert.equal(retired.reason,'version-mismatch');assert.equal(retired.target,candidate);assert.equal(retired.exitCode,0);assert.equal(retired.checkedLatest,older);assert.equal(retired.appliedInstance,undefined)
 assert.equal(f.make(()=>assert.fail(),{current}).status().phase,'idle')
 run.start({target:candidate,source:'npm'});await settle();assert.equal(run.status().phase,'restart-required');assert.equal(f.make(()=>assert.fail(),{current:candidate}).status().phase,'idle')
})

test('registry check cannot retire a live upgrade, a disk mismatch, or a GitHub receipt',async t=>{
 const f=fixture(t),receiptFile=join(f.stateDir,'plugin-upgrade-desktop.json'),check={latest:old,hasNew:false,source:'npm'}
 let release
 const run=f.make(async()=>{await new Promise(r=>release=r);return 0})
 run.start({target,source:'npm'});assert.equal(run.reconcileUnavailable(check),false);release();await settle()
 assert.equal(run.status().phase,'failed');assert.equal(run.reconcileUnavailable(check),false,'same instance failure stays visible')
 f.put('desktop',target)
 const mismatch=f.make(()=>assert.fail());assert.equal(mismatch.reconcileUnavailable(check),false);assert.equal(mismatch.status().phase,'failed')
 f.put('desktop',old)
 writeFileSync(receiptFile,JSON.stringify({phase:'failed',target,from:old,source:'github',reason:'cli-exit',instance:'old-host'}))
 const github=f.make(()=>assert.fail());assert.equal(github.reconcileUnavailable(check),false);assert.equal(github.status().phase,'failed')
})

test('real authenticated update route retires the old receipt only after a successful fresh no-update check',async t=>{
 const f=fixture(t),root=fileURLToPath(new URL('../',import.meta.url)),current=JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version,suffix=current.match(/-(dev|rc)\./)?.[1],candidate=suffix?'99.0.0-'+suffix+'.1':'99.0.0',older=suffix?'0.0.1-'+suffix+'.1':'0.0.1'
 rmSync(f.dir('desktop'),{recursive:true});symlinkSync(root,f.dir('desktop'),process.platform==='win32'?'junction':'dir')
 const receiptFile=join(f.stateDir,'plugin-upgrade-desktop.json')
 writeFileSync(receiptFile,JSON.stringify({phase:'restart-required',target:candidate,from:current,instance:'old-host',completed:3,exitCode:0}))
 let remote='',handler,fetches=0;const cleanups=[],originalFetch=globalThis.fetch
 globalThis.fetch=async url=>{assert.ok(['https://registry.npmjs.org/dsh-dafeiyu-life/latest','https://registry.npmmirror.com/dsh-dafeiyu-life/latest'].includes(String(url)));fetches++;if(!remote)throw Error('offline');return {ok:true,json:async()=>({version:remote})}}
 t.after(()=>{for(const fn of cleanups.reverse())try{fn()}catch{};globalThis.fetch=originalFetch})
 const {apply}=await import('../index.js')
 apply({get:k=>k==='dshHomePath'?(...p)=>join(f.home,...p):undefined,agents:{list:()=>[]},logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:fn=>{const r=fn();if(typeof r==='function')cleanups.push(r);else if(r?.dispose)cleanups.push(()=>r.dispose());return r},settings:{describe(){return []}}},{})
 const call=async(path,origin='http://127.0.0.1:8011',body)=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=body?'POST':'GET';req.url='/api/bili-duty/'+path;req.headers={host:'127.0.0.1:8011',origin,'content-type':'application/json'};let status=200,payload='';await handler(req,{writeHead(x){status=x},end(x){payload=String(x||'')}});return {status,data:JSON.parse(payload)}}
 assert.equal((await call('upgrade')).data.phase,'failed')
 assert.equal((await call('update?source=npm&refresh=1','https://outside.invalid')).status,403);assert.equal(fetches,0)
 assert.equal((await call('update?source=npm')).data.ok,false);assert.equal((await call('upgrade')).data.phase,'failed')
 if(suffix){
  remote=current.split('-')[0];
  const blocked=(await call('update?source=npm&refresh=1')).data;
  assert.equal(blocked.ok,true);assert.equal(blocked.latest,remote);assert.equal(blocked.hasNew,suffix==='dev');assert.equal(blocked.blockedReason,suffix==='dev'?'':'channel-mismatch');if(suffix==='dev')assert.equal(blocked.requiresConfirmation,true);
  assert.equal((await call('upgrade')).data.phase,'failed','cross-channel observation cannot hide same-channel failure');
  const denied=(await call('upgrade','http://127.0.0.1:8011',{source:'npm',expectedLatest:remote})).data;
  assert.equal(denied.ok,false);assert.equal(denied.reason,suffix==='dev'?'confirmation-required':'channel-mismatch');
  assert.equal(JSON.parse(readFileSync(receiptFile,'utf8')).target,candidate);
 }
 remote=candidate;assert.equal((await call('update?source=npm&refresh=1')).data.hasNew,true);assert.equal((await call('upgrade')).data.phase,'failed')
 remote=older;assert.equal((await call('update?source=npm')).data.hasNew,true,'cached higher version cannot clear receipt');assert.equal((await call('upgrade')).data.phase,'failed')
 assert.equal((await call('update?source=npm&refresh=1')).data.hasNew,false);assert.equal((await call('upgrade')).data.phase,'idle')
 assert.equal(JSON.parse(readFileSync(receiptFile,'utf8')).phase,'dismissed')
})

// Make the receipt path a directory: unlike permission bits this fails even
// when the test runs as Administrator/root, without touching real user data.
test('unwritable first receipt never advertises a transaction or starts installation',t=>{
 const f=fixture(t),receiptFile=join(f.stateDir,'plugin-upgrade-desktop.json')
 mkdirSync(receiptFile)
 const run=f.make(()=>assert.fail('must not start installation without a receipt'))
 assert.equal(run.start({target,source:'npm'}).ok,false)
 assert.equal(run.status().phase,'idle')
 assert.equal(run.status().installed,old)
})
test('failed receipt replacement preserves previous failure until durable write succeeds',t=>{
 const f=fixture(t),receiptFile=join(f.stateDir,'plugin-upgrade-desktop.json')
 writeFileSync(receiptFile,JSON.stringify({phase:'failed',target,from:old,source:'npm',reason:'cli-exit',instance:'previous',completed:1,exitCode:7}))
 const run=f.make(()=>assert.fail('must not start installation without a receipt'))
 rmSync(receiptFile);mkdirSync(receiptFile)
 const before=run.status()
 assert.equal(run.reconcileUnavailable({latest:old,hasNew:false,source:'npm'}),false)
 assert.deepEqual(run.status(),before,'failed dismissal must not hide evidence')
 assert.equal(run.start({target:'2.8.5',source:'npm'}).ok,false)
 assert.deepEqual(run.status(),before,'failed preparation must not replace old evidence')
 rmSync(receiptFile,{recursive:true})
 assert.equal(run.reconcileUnavailable({latest:old,hasNew:false,source:'npm'}),true)
 assert.equal(run.status().phase,'idle')
 assert.equal(JSON.parse(readFileSync(receiptFile,'utf8')).phase,'dismissed')
})

test('native upgrade presentation requires a real transaction phase and retains confirmed progress on disconnect',()=>{
 const source=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const start=source.indexOf('      const upgradePanel=()=>{'),end=source.indexOf('      // A permanent, diagnosable npm version status.',start)
 assert.ok(start>=0&&end>start)
 // Evaluate the actual presentation closure with a minimal element factory;
 // this is a logic regression, not a React or Chromium render test.
 const make=new Function('upgradeState','upgradeConnection','h','st','newVer','upgradeActive','busy','upgradeLocked','onCheckUpdate',source.slice(start,end)+'\nreturn upgradePanel()')
 const render=(state,connection='')=>make(state,connection,(tag,props,...children)=>({tag,props,children}),{version:old},'',state?.phase==='installing','',!!connection,()=>{})
 for(const phase of [undefined,'idle','applied'])assert.equal(render(phase?{phase,current:old}:null,'升级状态暂时无法读取'),null)
 const active=render({phase:'installing',target,completed:1,current:old},'正在重新连接')
 assert.equal(active.props['data-bd-upgrade'],'');assert.ok(JSON.stringify(active).includes('目标：v'+target));assert.ok(JSON.stringify(active).includes('正在重新连接'));assert.ok(active.children.some(n=>n?.tag==='progress'&&n.props.value===1))
 for(const phase of ['restart-required','failed'])assert.ok(render({phase,target,current:old},'正在重新连接'))
 assert.match(JSON.stringify(render({phase:'failed',reason:'cli-launch-failed',target,current:old})),/无法启动.*duty\.log/)
 assert.match(JSON.stringify(render({phase:'failed',reason:'cli-exit',target,current:old})),/安装命令失败.*duty\.log/)
})

import {runDshUpgradeProcess} from '../lib/dsh-upgrade-process.mjs'
import {EventEmitter} from 'node:events'

test('independent DSH process preserves host env, shell-free argv and only projects known diagnostic codes',async t=>{
 const f=fixture(t),logs=[],secret='https://user:private-token@registry.example/private-chat'
 const calls=[],spawnImpl=(command,args,opts)=>{
  calls.push({command,args,opts});const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter()
  setImmediate(()=>{child.stdout.emit('data',Buffer.from(secret));child.stderr.emit('data',Buffer.from('ERR_PNPM_FE'));child.stderr.emit('data',Buffer.from('TCH_403 '+secret+' ENOTFOUND'));child.emit('close',1,null)})
  return child
 }
 const run=f.make((cmd,args,opts)=>runDshUpgradeProcess(cmd,args,{...opts,spawnImpl,baseEnv:{PATH:'host-path',DSH_HOST:'host-value'}}),{logDiagnostic:d=>logs.push(d)})
 run.start({target,source:'npm'});await run.closeAndWait()
 const receipt=JSON.parse(readFileSync(join(f.stateDir,'plugin-upgrade-desktop.json'),'utf8'))
 assert.equal(receipt.reason,'cli-exit');assert.equal(receipt.exitCode,1);assert.deepEqual(receipt.diagnostic.codes,['ERR_PNPM_FETCH_403','ENOTFOUND']);assert.ok(receipt.diagnostic.stderrBytes>0)
 assert.equal(calls[0].opts.shell,false);assert.equal(calls[0].opts.cwd,f.stateDir);assert.equal(calls[0].opts.env.DSH_HOME,f.home);assert.equal(calls[0].opts.env.PATH,'host-path');assert.equal(calls[0].opts.env.DSH_HOST,'host-value');assert.equal(calls[0].opts.env.UV_CACHE_DIR,undefined)
 for(const data of [JSON.stringify(receipt),JSON.stringify(logs)]){assert.doesNotMatch(data,/private-token|private-chat|registry\.example|host-value/)}
 assert.equal(run.status().installed,old)
})

test('real spawn failure is distinct from child CLI nonzero exit; real child output stays private',async t=>{
 const f=fixture(t),run=f.make((_,args,opts)=>runDshUpgradeProcess(join(f.home,'nonexistent-command'),args,opts))
 run.start({target,source:'npm'});await run.closeAndWait();assert.equal(run.status().reason,'cli-launch-failed');assert.equal(run.status().exitCode,null)
 const receipt=JSON.parse(readFileSync(join(f.stateDir,'plugin-upgrade-desktop.json'),'utf8'));assert.equal(receipt.diagnostic.launchError,'ENOENT')
 const actual=await runDshUpgradeProcess(process.execPath,['-e',"process.stderr.write('secret=private-content ERR_PNPM_FETCH_404');process.exitCode=7"],{cwd:f.stateDir})
 assert.equal(actual.exitCode,7);assert.equal(actual.launchError,null);assert.deepEqual(actual.codes,['ERR_PNPM_FETCH_404']);assert.doesNotMatch(JSON.stringify(actual),/private-content/)
})

test('spawn error cannot become success on close, and an incomplete diagnostic write cannot expose output',async()=>{
 const out=await runDshUpgradeProcess('fixture',[],{spawnImpl(){const c=new EventEmitter();setImmediate(()=>{c.emit('error',Object.assign(Error('secret message'),{errno:-2}));c.emit('close',0,null)});return c}})
 assert.equal(out.launchError,'ENOENT');assert.doesNotMatch(JSON.stringify(out),/secret message/)
})


test('same channel version ordering and eligible source choice are independent of SemVer cross-channel precedence',()=>{
 for(const [current,target,hasNew,reason] of [
  ['2.8.7-dev.35','2.8.6',false,'channel-mismatch'],
  ['2.8.8-dev.1','9.0.0',false,'channel-mismatch'],
  ['2.8.7','2.8.8-dev.1',false,'channel-mismatch'],
  ['2.8.8-rc.1','2.8.8',false,'channel-mismatch'],
  ['2.8.8-dev.1','2.8.8-rc.1',false,'channel-mismatch'],
  ['2.8.7','2.8.8',true,''],
  ['2.8.8','2.8.7',false,''],
  ['2.8.8-dev.2','2.8.8-dev.10',true,''],
  ['2.8.8-dev.10','2.8.8-dev.2',false,''],
  ['2.8.8-dev.1','2.8.8-dev.1',false,''],
  ['2.8.8-dev.1','2.8.8-custom.1',false,'invalid-version'],
 ])assert.deepEqual(evaluatePluginUpdate(current,target),{hasNew,blockedReason:reason});
 assert.deepEqual(evaluatePluginUpdate('2.8.7-dev.35','2.8.7'),{hasNew:true,blockedReason:'',requiresConfirmation:true});
 assert.deepEqual(selectPluginUpdate('2.8.7-dev.35','2.8.7','2.8.8-dev.1'),{latest:'2.8.8-dev.1',source:'github',hasNew:true,blockedReason:''});
 assert.deepEqual(selectPluginUpdate('2.8.7','2.8.8','2.8.8'),{latest:'2.8.8',source:'npm',hasNew:true,blockedReason:''});
});

test('cross-channel and older requests cannot reach installer from either source, even with a cached exact target',t=>{
 const f=fixture(t),current='2.8.7-dev.35';
 f.put('desktop',current);
 const run=f.make(()=>assert.fail('must not launch'),{current});
 for(const source of ['npm','github']){
  assert.equal(run.start({source,target:'2.8.6'}).reason,'channel-mismatch');
  assert.equal(run.start({source,target:'2.8.7-dev.34'}).reason,'not-newer');
  assert.equal(run.start({source,target:'2.8.8-rc.1'}).reason,'channel-mismatch');
 }
 assert.equal(run.status().phase,'idle');
 f.put('desktop','2.8.7');
 assert.equal(run.start({source:'npm',target:'2.8.8-dev.1'}).reason,'installed-version-mismatch');
 assert.equal(run.status().phase,'idle');
});

test('manual return to a development version retains and retires only the exact stale cross-channel receipt',t=>{
 const f=fixture(t),current='2.8.7-dev.35',target='2.8.6',receiptFile=join(f.stateDir,'plugin-upgrade-desktop.json');
 f.put('desktop',current);writeFileSync(receiptFile,JSON.stringify({phase:'restart-required',target,instance:'old-host',from:current,source:'npm',completed:3}));
 const run=f.make(()=>assert.fail(),{current});
 assert.equal(run.status().phase,'failed');
 assert.equal(run.reconcileUnavailable({latest:'2.8.8',hasNew:false,source:'npm'}),false);
 assert.equal(run.reconcileUnavailable({latest:target,hasNew:false,source:'npm'}),true);
 assert.equal(run.status().phase,'idle');
 assert.equal(JSON.parse(readFileSync(receiptFile,'utf8')).dismissedReason,'manual-channel-restored');
});

test('release age rejection retains a distinct safe diagnostic and never retries or changes policy',async t=>{
 const f=fixture(t),calls=[];
 const run=f.make((cmd,args,opts)=>runDshUpgradeProcess(cmd,args,{...opts,spawnImpl(){calls.push(args);const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();setImmediate(()=>{child.stderr.emit('data','ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION opaque output');child.emit('close',1,null)});return child}}));
 run.start({target,source:'npm'});await run.closeAndWait();
 assert.equal(run.status().reason,'release-age-policy');assert.equal(calls.length,1);assert.equal(run.status().installed,old);
 const receipt=JSON.parse(readFileSync(join(f.stateDir,'plugin-upgrade-desktop.json'),'utf8'));
 assert.deepEqual(receipt.diagnostic.codes,['ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION']);assert.doesNotMatch(JSON.stringify(receipt),/opaque output/);
});

test('native settings query clears a stale update button on cross-channel observation; handler cannot start a blocked update',async()=>{
 const code=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const readStart=code.indexOf('      const readNpmVersion = async'),readEnd=code.indexOf('      React.useEffect',readStart)
 const actionStart=code.indexOf('      const onUpgrade = async'),actionEnd=code.indexOf('      const upgradePanel=',actionStart)
 assert.ok(readStart>=0&&readEnd>readStart&&actionStart>=0&&actionEnd>actionStart)
 let projection,newVer='2.8.7',source,posts=0
 const build=new Function('jget','setNpmUpdateState','setNewVerSource','setNewVer',code.slice(readStart,readEnd)+'\nreturn readNpmVersion')
 const reader=build(async()=>({ok:true,source:'npm',latest:'2.8.7',current:'2.8.7-dev.35',hasNew:false,blockedReason:'channel-mismatch'}),x=>projection=x,x=>source=x,x=>newVer=x)
 await reader({fresh:true})
 assert.equal(projection.status,'blocked');assert.equal(newVer,'');assert.equal(source,'npm')
 const action=new Function('upgradeLocked','upgradePending','upgradeEpoch','newVer','newVerSource','npmUpdateState','setBusy','setUpgradeConnection','setUpgradeState','st','jpost','setUpgradeConfirm',code.slice(actionStart,actionEnd)+'\nreturn onUpgrade')
 const invoke=(ver,status)=>action(false,{current:false},{current:0},ver,'npm',{status},()=>{},()=>{},()=>{},{version:'2.8.7-dev.35'},async(path,body)=>{posts++;assert.equal(path,'/upgrade');assert.equal(body.expectedLatest,ver);return {ok:true}},()=>{})()
 await invoke('2.8.7','blocked')
 await invoke('2.8.8-dev.1','checking')
 assert.equal(posts,0)
 await invoke('2.8.8-dev.1','available')
 assert.equal(posts,1)
})


test('matching dev-to-stable needs exact second confirmation; valid approval reaches pinned installer',async t=>{
 const f=fixture(t),current='2.8.8-dev.7',target='2.8.8';f.put('desktop',current);let starts=0;
 const run=f.make(async(cmd,args)=>{starts++;assert.equal(args.at(-1),name+'@'+target);f.put('desktop',target);return 0},{current});
 for(const confirmedTarget of [undefined,true,'2.8.7','2.8.9']){
  assert.equal(run.start({source:'npm',target,confirmedTarget}).reason,'confirmation-required');assert.equal(run.status().phase,'idle')
 }
 assert.equal(starts,0);assert.equal(run.start({source:'npm',target,confirmedTarget:target}).phase,'installing');await run.closeAndWait()
 assert.equal(starts,1);assert.equal(run.status().phase,'restart-required');assert.equal(f.make(()=>assert.fail(),{current:target}).status().phase,'idle')
 for(const [from,to] of [['2.8.8','2.8.8-dev.7'],['2.8.8-dev.7','2.8.7'],['2.8.8-dev.7','2.8.9'],['2.8.8-rc.1','2.8.8']])assert.equal(evaluatePluginUpdate(from,to).hasNew,false)
})
test('native second confirmation does not post until exact observed target is confirmed',async()=>{
 const code=readFileSync(new URL('../client.js',import.meta.url),'utf8'),a=code.indexOf('      const onUpgrade = async'),b=code.indexOf('      const upgradePanel=',a)
 const make=new Function('upgradeLocked','upgradePending','upgradeEpoch','newVer','newVerSource','npmUpdateState','setBusy','setUpgradeConnection','setUpgradeState','st','jpost','setUpgradeConfirm',code.slice(a,b)+'\nreturn onUpgrade')
 let posts=0,confirm
 const fn=make(false,{current:false},{current:0},'2.8.8','npm',{status:'available',current:'2.8.8-dev.7',requiresConfirmation:true},()=>{},()=>{},()=>{},{version:'2.8.8-dev.7'},async(path,body)=>{posts++;assert.deepEqual(body,{source:'npm',expectedLatest:'2.8.8',confirmedTarget:'2.8.8'});return {ok:true}},v=>confirm=v)
 await fn();assert.equal(posts,0);assert.deepEqual(confirm,{target:'2.8.8',current:'2.8.8-dev.7'})
 await fn('2.8.7');assert.equal(posts,0);await fn(confirm.target);assert.equal(posts,1);assert.equal(confirm,null)
 assert.match(code,/取消'\),\s*h\('button'[^\n]*前往数据备份/)
})
