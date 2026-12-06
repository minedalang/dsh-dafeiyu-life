import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {installManagedChromium,managedChromium,CHROMIUM_INSTALLER} from '../lib/browser-runtime-install.mjs'

test('managed browser installation verifies launch before publishing executable marker',async()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'fish-browser-'))
  try{
    const root=join(dir,'runtime'),exe=join(root,'chromium','chrome.exe'),calls=[],phases=[]
    const result=await installManagedChromium({root,python:'fixture-python',platform:'win32',arch:'x64',onPhase:p=>phases.push(p),run:async(cmd,args,{env,onOutput})=>{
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
      const result=await installManagedChromium({root,python:'fixture-python',platform:'win32',arch:'x64',run:async(_cmd,_args,{onOutput})=>{calls++;if(calls===fail)return 1;if(calls===3)onOutput('DAFEIYU_CHROMIUM='+JSON.stringify(join(dir,'outside.exe'))+'\n');return 0}})
      assert.deepEqual(result,{ok:false,reason});assert.equal(managedChromium(root),null)
    }
    const unsupported=await installManagedChromium({root:join(dir,'unsupported'),platform:'freebsd',arch:'x64',run:()=>assert.fail('unsupported host must not install')})
    assert.equal(unsupported.reason,'unsupported-host')
  }finally{rmSync(dir,{recursive:true,force:true})}
})
