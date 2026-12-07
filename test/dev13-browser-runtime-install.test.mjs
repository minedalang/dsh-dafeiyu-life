import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {installManagedChromium,managedChromium,CHROMIUM_INSTALLER,CHROMIUM_MIRROR,chromiumDownloadDiagnostic} from '../lib/browser-runtime-install.mjs'

test('managed browser installation verifies launch before publishing executable marker',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-browser-'))
  try{
    const root=join(dir,'runtime'),exe=join(root,'chromium','chrome.exe'),calls=[],phases=[]
    const result=await installManagedChromium({root,python:'fixture-python',platform:'win32',arch:'x64',environment:{},onPhase:p=>phases.push(p),run:async(cmd,args,{env,onOutput})=>{
      assert.equal(cmd,'fixture-python');assert.equal(env.PLAYWRIGHT_BROWSERS_PATH,root);calls.push(args)
      assert.equal(managedChromium(root),null)
      if(args[1]==='playwright'){mkdirSync(join(root,'chromium'));writeFileSync(exe,'synthetic executable')}
      if(args[0]==='-c')onOutput('DAFEIYU_CHROMIUM='+JSON.stringify(exe)+'\n')
      return 0
    }})
    assert.deepEqual(result,{ok:true,reason:null});assert.equal(managedChromium(root),exe)
    assert.deepEqual(phases,['packages','download','verifying']);assert.ok(calls[0].includes(CHROMIUM_INSTALLER));assert.deepEqual(calls[1],['-m','playwright','install','chromium','--no-shell']);assert.match(calls[2][1],/chromium_sandbox=True/)
    rmSync(exe);assert.equal(managedChromium(root),null)
  }finally{rmSync(dir,{recursive:true,force:true})}
})
test('managed browser package, download, launch and invalid path failures never publish readiness',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-browser-fail-'))
  try{
    for(const [fail,reason] of [[1,'browser-package-install-failed'],[2,'browser-download-failed'],[3,'browser-launch-check-failed'],[4,'browser-install-or-check-failed']]){
      const root=join(dir,String(fail));let calls=0
      const result=await installManagedChromium({root,python:'fixture-python',platform:'win32',arch:'x64',environment:{PLAYWRIGHT_DOWNLOAD_HOST:'https://configured.example'},run:async(_cmd,_args,{onOutput})=>{calls++;if(calls===fail)return 1;if(calls===3)onOutput('DAFEIYU_CHROMIUM='+JSON.stringify(join(dir,'outside.exe'))+'\n');return 0}})
      assert.equal(result.ok,false);assert.equal(result.reason,reason);if(reason==='browser-download-failed')assert.equal(result.source,'configured');assert.equal(managedChromium(root),null)
    }
    const unsupported=await installManagedChromium({root:join(dir,'unsupported'),platform:'freebsd',arch:'x64',run:()=>assert.fail('unsupported host must not install')})
    assert.equal(unsupported.reason,'unsupported-host')
  }finally{rmSync(dir,{recursive:true,force:true})}
})

 test('mirror failure falls back to official source; only final verified launch publishes marker',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-browser-mirror-'))
  try{
    const root=join(dir,'runtime'),exe=join(root,'chromium','chrome'),sources=[],phases=[]
    const result=await installManagedChromium({root,python:'fixture',environment:{HTTPS_PROXY:'http://SECRET_PROXY'},onPhase:(phase,info)=>phases.push({phase,...info}),run:async(_cmd,args,{env,onOutput})=>{
      if(args[1]==='playwright'){
        sources.push(env.PLAYWRIGHT_DOWNLOAD_HOST||'official');assert.equal(managedChromium(root),null)
        if(env.PLAYWRIGHT_DOWNLOAD_HOST){onOutput('ETIMEDOUT');return 1}
        mkdirSync(join(root,'chromium'));writeFileSync(exe,'fixture')
      }
      if(args[0]==='-c')onOutput('DAFEIYU_CHROMIUM='+JSON.stringify(exe))
      return 0
    }})
    assert.deepEqual(sources,[CHROMIUM_MIRROR,'official']);assert.equal(result.ok,true);assert.equal(managedChromium(root),exe)
    assert.equal(phases.at(-1).source,'official');assert.equal(phases.at(-1).proxyConfigured,true);assert.doesNotMatch(JSON.stringify(phases),/SECRET_PROXY/)
  }finally{rmSync(dir,{recursive:true,force:true})}
})
 test('both download sources failing expose only categorized failure without credentials',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-browser-failure-'))
  try{
    const result=await installManagedChromium({root:join(dir,'runtime'),python:'fixture',environment:{},run:async(_cmd,args,{onOutput})=>{
      if(args[1]==='pip')return 0
      if(args[1]==='playwright'){onOutput('getaddrinfo ENOTFOUND https://user:SECRET@some.example');return 1}
      assert.fail('failed download must not smoke test')
    }})
    assert.deepEqual(result,{ok:false,reason:'browser-download-failed',diagnostic:'dns',source:'official',proxyConfigured:false,platform:process.platform,arch:process.arch,attempts:[{source:'mirror',exitCode:1,diagnostic:'dns'},{source:'official',exitCode:1,diagnostic:'dns'}]});assert.doesNotMatch(JSON.stringify(result),/SECRET/)
    for(const [text,category] of [['ENOSPC','disk-space'],['EACCES','permission'],['407 Proxy Authentication','proxy-auth'],['CERT_HAS_EXPIRED','certificate'],['timeout','timeout'],['unrecognized','unknown']])assert.equal(chromiumDownloadDiagnostic(text),category)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('Linux ARM64 installer preserves distinct failed attempts and launch stage evidence',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-browser-arm-'))
  try{
    const result=await installManagedChromium({root:join(dir,'runtime'),python:'fixture',platform:'linux',arch:'arm64',environment:{},run:async(_cmd,args,{env,onOutput})=>{
      if(args[1]==='pip')return 0
      if(args[2]==='--version'){onOutput('Version '+CHROMIUM_INSTALLER.split('==')[1]);return 0}
      if(args[1]==='playwright'&&env.PLAYWRIGHT_DOWNLOAD_HOST){onOutput('getaddrinfo ENOTFOUND secret-mirror');return 1}
      if(args[1]==='playwright')return 0
      onOutput('permission denied secret-local-path');return 126
    }})
    assert.equal(result.reason,'browser-launch-check-failed');assert.equal(result.platform,'linux');assert.equal(result.arch,'arm64')
    assert.equal(result.exitCode,126);assert.equal(result.diagnostic,'permission');assert.deepEqual(result.attempts,[{source:'mirror',exitCode:1,diagnostic:'dns'}])
    assert.doesNotMatch(JSON.stringify(result),/secret-/);assert.equal(managedChromium(join(dir,'runtime')),null)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('installer process timeout is preserved even without English downloader output',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-browser-timeout-'))
  try{
    const result=await installManagedChromium({root:join(dir,'runtime'),python:'fixture',environment:{},run:async(_cmd,args)=>args[1]==='pip'?0:124})
    assert.equal(result.reason,'browser-download-failed');assert.equal(result.diagnostic,'timeout');assert.deepEqual(result.attempts.map(x=>[x.exitCode,x.diagnostic]),[[124,'timeout'],[124,'timeout']])
  }finally{rmSync(dir,{recursive:true,force:true})}
})


test('Go ARM64 driver exit 127 recovers through verified host Node before download and sandbox smoke',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-go-driver-'))
  try{
    const root=join(dir,'runtime'),exe=join(root,'chromium'),hostNode='/fixture/bin/node',calls=[]
    const result=await installManagedChromium({root,python:'fixture',platform:'linux',arch:'arm64',hostNode,environment:{},run:async(_cmd,args,{env,onOutput})=>{
      calls.push([args[2],env.PLAYWRIGHT_NODEJS_PATH||null])
      if(args[1]==='pip')return 0
      if(args[2]==='--version'){if(!env.PLAYWRIGHT_NODEJS_PATH){onOutput('loader error secret-path');return 127}onOutput('Version '+CHROMIUM_INSTALLER.split('==')[1]);return 0}
      assert.equal(env.PLAYWRIGHT_NODEJS_PATH,hostNode)
      if(args[2]==='install'){writeFileSync(exe,'fixture');return 0}
      assert.match(args[1],/chromium_sandbox=True/);assert.equal(managedChromium(root),null);onOutput('DAFEIYU_CHROMIUM='+JSON.stringify(exe));return 0
    }})
    assert.equal(result.ok,true);assert.equal(managedChromium(root),exe)
    assert.deepEqual(calls.slice(1),[['--version',null],['--version',hostNode],['install',hostNode],[undefined,hostNode]])
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('Go driver failure is separated from CDN failure; explicit driver is not replaced',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-go-driver-fail-'))
  try{
    for(const environment of [{},{PLAYWRIGHT_NODEJS_PATH:'/fixture/custom-node'}]){
      const root=join(dir,environment.PLAYWRIGHT_NODEJS_PATH?'custom':'default'),calls=[]
      const r=await installManagedChromium({root,python:'fixture',platform:'linux',arch:'arm64',hostNode:'/fixture/bin/node',environment,run:async(_cmd,args,{env,onOutput})=>{
        if(args[1]==='pip')return 0
        assert.equal(args[2],'--version');calls.push(env.PLAYWRIGHT_NODEJS_PATH||null);onOutput('secret-path');return 127
      }})
      assert.equal(r.reason,'browser-driver-check-failed');assert.equal(r.diagnostic,'process-exit-127')
      assert.deepEqual(calls,environment.PLAYWRIGHT_NODEJS_PATH?['/fixture/custom-node']:[null,'/fixture/bin/node'])
      assert.equal(r.driverAttempts.length,calls.length);assert.doesNotMatch(JSON.stringify(r),/secret|fixture/);assert.equal(managedChromium(root),null)
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('Go downloaded Chromium missing libglib is classified as a launch dependency failure; explicit retry installs deps before cached browser check',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-go-system-libs-'))
  try{
    const root=join(dir,'runtime'),exe=join(root,'chrome'),calls=[],phases=[]
    let repaired=false,failRepair=false
    const run=async(_cmd,args,{env,onOutput})=>{
      calls.push(args[2]||args[0]);if(args[1]==='pip')return 0
      if(args[2]==='--version'){onOutput('Version '+CHROMIUM_INSTALLER.split('==')[1]);return 0}
      if(args[2]==='install-deps'){assert.equal(env.PLAYWRIGHT_NODEJS_PATH,'/fixture/node');if(failRepair){onOutput('permission denied secret-path');return 1}repaired=true;return 0}
      if(args[2]==='install'){writeFileSync(exe,'fixture');return 0}
      assert.match(args[1],/chromium_sandbox=True/);assert.equal(managedChromium(root),null)
      if(!repaired){onOutput('/secret/chrome: error while loading shared libraries: libglib-2.0.so.0: cannot open shared object file: No such file or directory');return 1}
      onOutput('DAFEIYU_CHROMIUM='+JSON.stringify(exe));return 0
    }
    const base={root,python:'fixture',platform:'linux',arch:'arm64',environment:{PLAYWRIGHT_NODEJS_PATH:'/fixture/node'},onPhase:p=>phases.push(p),run}
    let result=await installManagedChromium(base)
    assert.equal(result.reason,'browser-launch-check-failed');assert.equal(result.diagnostic,'system-libraries-missing');assert.equal(managedChromium(root),null);assert.ok(!calls.includes('install-deps'));assert.doesNotMatch(JSON.stringify(result),/secret|fixture/)
    failRepair=true;calls.length=0;result=await installManagedChromium({...base,repairSystemDependencies:true})
    assert.equal(result.reason,'browser-system-dependencies-failed');assert.equal(result.diagnostic,'permission');assert.ok(!calls.includes('install'));assert.equal(managedChromium(root),null)
    failRepair=false;calls.length=0;phases.length=0;result=await installManagedChromium({...base,repairSystemDependencies:true})
    assert.equal(result.ok,true);assert.deepEqual(phases,['packages','packages','system-dependencies','download','verifying']);assert.deepEqual(calls,['--isolated','--version','install-deps','install','-c']);assert.equal(managedChromium(root),exe)
  }finally{rmSync(dir,{recursive:true,force:true})}
})


test('browser download status uses reported single-file progress across output chunks, never raw log text',async()=>{
 const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-browser-progress-'))
 try{
  const root=join(dir,'runtime'),exe=join(root,'chrome'),phases=[]
  const result=await installManagedChromium({root,python:'fixture',platform:'win32',arch:'x64',environment:{},onPhase:(phase,details)=>phases.push({phase,...details}),run:async(_cmd,args,{onOutput})=>{
   if(args[1]==='playwright'){onOutput('secret-url | 60% of 198 ');onOutput('MiB\n');onOutput('| 70% of 198 MiB\n');writeFileSync(exe,'fixture')}
   if(args[0]==='-c')onOutput('DAFEIYU_CHROMIUM='+JSON.stringify(exe));return 0
  }})
  assert.equal(result.ok,true);assert.deepEqual(phases.filter(x=>x.downloadProgress).map(x=>x.downloadProgress),[{percent:60,size:198,unit:'MiB'},{percent:70,size:198,unit:'MiB'}]);assert.equal(phases.at(-1).phase,'verifying');assert.equal(phases.at(-1).downloadProgress,undefined);assert.doesNotMatch(JSON.stringify(phases),/secret-url/)
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('Go system packages succeed but root sandbox launch fails; no readiness marker or sandbox downgrade',async()=>{
 const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-go-root-'))
 try{
  const root=join(dir,'runtime'),calls=[]
  const r=await installManagedChromium({root,python:'fixture',platform:'linux',arch:'arm64',repairSystemDependencies:true,hostNode:'/fixture/node',environment:{},run:async(_cmd,args,{env,onOutput})=>{
   calls.push(args[2]||args[0]);if(args[1]==='pip')return 0
   if(args[2]==='--version'){if(!env.PLAYWRIGHT_NODEJS_PATH){onOutput('error while loading shared libraries: libfixture');return 127}onOutput('Version '+CHROMIUM_INSTALLER.split('==')[1]);return 0}
   if(args[2]==='install-deps'||args[2]==='install')return 0
   assert.match(args[1],/chromium_sandbox=True/);assert.doesNotMatch(args[1],/--no-sandbox/)
   onOutput('Running as root without --no-sandbox is not supported. See https://crbug.com/638180.');return 1
  }})
  assert.equal(r.reason,'browser-launch-check-failed');assert.equal(r.diagnostic,'root-sandbox-required');assert.equal(r.driverSource,'host-node');assert.equal(managedChromium(root),null)
  assert.deepEqual(calls,['--isolated','--version','--version','install-deps','install','-c'])
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('approved Go ARM64 root compatibility revalidates existing cache without pip, apt or download and never leaks to other runtimes',async()=>{
 const {goChromiumCompatibility}=await import('../lib/browser-runtime-install.mjs')
 const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-go-approved-'))
 try{
  const root=join(dir,'runtime'),exe=join(root,'chrome'),runtime={platform:'linux',arch:'arm64',uid:0,environment:{DSH_GO_RUNTIME_ROOT:'/fixture/go'}},calls=[]
  mkdirSync(root);writeFileSync(exe,'fixture')
  for(const variant of [{platform:'win32'},{arch:'x64'},{uid:1000},{environment:{}}])assert.equal(goChromiumCompatibility({...runtime,...variant}),false)
  assert.equal(goChromiumCompatibility(runtime),true)
  const result=await installManagedChromium({...runtime,root,python:'fixture',cachedOnly:true,repairSystemDependencies:true,hostNode:'/fixture/node',run:async(_cmd,args,{env,onOutput})=>{
   calls.push(args[2]||args[0]);if(args[2]==='--version'){if(!env.PLAYWRIGHT_NODEJS_PATH)return 127;onOutput('Version '+CHROMIUM_INSTALLER.split('==')[1]);return 0}
   assert.equal(args[0],'-c');assert.match(args[1],/chromium_sandbox=False/);onOutput('DAFEIYU_CHROMIUM='+JSON.stringify(exe));return 0
  }})
  assert.equal(result.ok,true);assert.deepEqual(calls,['--version','--version','-c']);assert.equal(managedChromium(root,runtime),exe);assert.equal(managedChromium(root,{...runtime,uid:1000}),null)
 }finally{rmSync(dir,{recursive:true,force:true})}
})
test('download and missing executable diagnostics distinguish observed network and archive failures',()=>{
 for(const [text,expected] of [['connect ECONNREFUSED','connection-failed'],['server returned code: 503','http-download-error'],['zip invalid','download-integrity'],["Executable doesn't exist",'browser-executable-missing']])assert.equal(chromiumDownloadDiagnostic(text,1),expected)
})
