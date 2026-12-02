import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { makeSafeDshLaunch } from '../lib/dsh-launcher.mjs'
import { createPluginUpgrade } from '../lib/plugin-upgrade.mjs'
import { EventEmitter } from 'node:events'

function fakeDesktop() {
  const root=mkdtempSync(join(tmpdir(),'fish-dsh-windows-'))
  const bin=join(root,'resources','runtime','cli','bin')
  const asar=join(root,'resources','app.asar')
  const entry=join(asar,'dsh','node_modules','@deepseek-ai','dsh-desktop-host','lib','cli.js')
  mkdirSync(bin,{recursive:true})
  mkdirSync(join(entry,'..'),{recursive:true})
  const shim=join(bin,'dsh.cmd')
  const exe=join(root,'DeepSeek Harness.exe')
  writeFileSync(shim,'@echo off\r\n')
  writeFileSync(exe,'placeholder')
  writeFileSync(entry,'// stub')
  return {root,shim,exe,entry}
}

test('Windows Desktop dsh.cmd must be resolved to native Electron CLI rather than spawned as a .cmd',()=>{
  const fx=fakeDesktop()
  try{
    const launch=makeSafeDshLaunch(fx.shim,{platform:'win32'})
    assert.equal(launch.missing,undefined)
    assert.equal(launch.command,fx.exe)
    assert.deepEqual(launch.args,['--expose-internals',fx.entry])
    assert.equal(launch.shell,false)
    assert.equal(launch.env.ELECTRON_RUN_AS_NODE,'1')
    // External text stays an argument, never part of a cmd.exe command string.
    const unsafe='有人评论：“你们 & del /q * | echo 偷偷执行”'
    const argv=[...launch.args,'--profile','headless',unsafe]
    assert.equal(argv.at(-1),unsafe)
    assert.ok(!argv.some(x=>x==='cmd.exe'||x==='/c'))
  }finally{rmSync(fx.root,{recursive:true,force:true})}
})

test('auto-discovered Desktop core bin.js resolves to the same tested Desktop Host launcher as dsh.cmd',()=>{
  const fx=fakeDesktop()
  try{
    const core=join(fx.root,'resources','app.asar','dsh','node_modules','@deepseek-ai','dsh','lib','bin.js')
    const byShim=makeSafeDshLaunch(fx.shim,{platform:'win32'})
    const byCore=makeSafeDshLaunch(core,{platform:'win32'})
    assert.deepEqual(byCore,byShim)
    assert.equal(byCore.command,fx.exe)
    assert.deepEqual(byCore.args,['--expose-internals',fx.entry])
    assert.equal(byCore.shell,false)
    assert.equal(byCore.env.ELECTRON_RUN_AS_NODE,'1')
    const unavailable=makeSafeDshLaunch(core,{platform:'win32',pathExists:()=>false})
    assert.equal(unavailable.missing,true)
  }finally{rmSync(fx.root,{recursive:true,force:true})}
})

test('unrecognized .cmd/.bat fails closed, rather than silently re-enabling shell command injection',()=>{
  for(const f of ['C:\\temp\\dsh.cmd','C:\\temp\\dsh.bat']){
    const launch=makeSafeDshLaunch(f,{platform:'win32'})
    assert.equal(launch.missing,true)
    assert.match(launch.hint,/shell:true|批处理/)
  }
  assert.equal(makeSafeDshLaunch('C:\\x\\headless.ps1',{platform:'win32'}).missing,true)
  assert.equal(makeSafeDshLaunch('C:\\x\\dsh',{platform:'win32'}).missing,true)
})

test('normal executable and JS CLI preserve direct non-shell behavior',()=>{
  assert.deepEqual(makeSafeDshLaunch('C:\\dsh.exe',{platform:'win32'}),{command:'C:\\dsh.exe',args:[],shell:false})
  assert.deepEqual(makeSafeDshLaunch('C:\\cli.js',{platform:'win32',nodeExecutable:'C:\\node.exe'}),{command:'C:\\node.exe',args:['C:\\cli.js'],shell:false})
  assert.deepEqual(makeSafeDshLaunch('/usr/local/bin/dsh',{platform:'linux'}),{command:'/usr/local/bin/dsh',args:[],shell:false})
})

test('DSH launch calls share the resolved native route and carry its environment to child processes',()=>{
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  assert.match(index,/const resolveDsh = \(\) => \{/)
  assert.ok(index.includes('makeSafeDshLaunch(cli)'))
  assert.ok(index.includes('makeSafeDshLaunch(onPath)'))
  assert.match(index,/launch:\s*\(\)=>resolveDsh\(\),spawnTo:\s*\(\.\.\.args\)=>spawnTo\(\.\.\.args\)/) // updater uses the same resolver and runner after extraction
  const spawnCount=(index.match(/spawn\(dsh\.command,\s*args/g)||[]).length
  assert.equal(spawnCount,6) // new explicit headless provider verification also launches DSH
  const envCount=(index.match(/\.\.\.\(dsh\.env \|\| \{\}\)|\.\.\.\(dsh\.env\|\|\{\}\)/g)||[]).length
  assert.ok(envCount>=spawnCount,`All direct DSH spawns must inherit a verified native environment (spawns=${spawnCount}, env spreads=${envCount})`)
})

// Exercise the extracted updater through the real native-route resolver and the
// production spawnTo implementation. Only the external process is a fixture.
test('extracted updater forwards the native Electron route, exact profile and environment to spawn',async t=>{
  const fx=fakeDesktop();t.after(()=>rmSync(fx.root,{recursive:true,force:true}))
  const home=join(fx.root,'test-home'),stateDir=join(home,'bili-duty')
  const name='dsh-dafeiyu-life',current='2.8.3',target='2.8.4'
  const dir=join(home,'profiles','desktop','node_modules',name)
  const web=join(home,'profiles','web','node_modules',name)
  const put=(path,version)=>{mkdirSync(path,{recursive:true});writeFileSync(join(path,'package.json'),JSON.stringify({name,version}))}
  mkdirSync(stateDir,{recursive:true});put(dir,current);put(web,current)
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  const source=index.match(/const spawnTo = [\s\S]*?\n  \}\)/)
  assert.ok(source,'production spawnTo must be exercised')
  const calls=[]
  const spawn=(command,args,options)=>{
    calls.push({command,args,options})
    const child=new EventEmitter()
    setImmediate(()=>{put(dir,target);child.emit('close',0)})
    return child
  }
  // The isolated fixture provides the surrounding environment, not the
  // updater's environment or argv; those must be supplied by production code.
  const spawnTo=new Function('spawn','stateDir','uvEnv','appendInstall','ASR_INSTALL_TIMEOUT_EXIT_CODE',`${source[0]};return spawnTo`)(spawn,stateDir,extra=>({...extra,TEST_INHERITED:'1'}),()=>{},124)
  const run=createPluginUpgrade({home,pluginDir:dir,stateDir,current,launch:()=>makeSafeDshLaunch(fx.shim,{platform:'win32'}),spawnTo})
  assert.equal(run.start({target,source:'npm'}).phase,'installing')
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls.length,1)
  assert.equal(calls[0].command,fx.exe)
  assert.deepEqual(calls[0].args,['--expose-internals',fx.entry,'plugin','--profile','desktop','add',name+'@'+target])
  assert.equal(calls[0].options.env.ELECTRON_RUN_AS_NODE,'1')
  assert.equal(calls[0].options.env.DSH_HOME,home)
  assert.equal(calls[0].options.env.TEST_INHERITED,'1')
  assert.equal(Boolean(calls[0].options.shell),false)
  assert.equal(run.status().phase,'restart-required')
  assert.equal(run.status().installed,target)
  assert.equal(JSON.parse(readFileSync(join(web,'package.json'),'utf8')).version,current)
})
