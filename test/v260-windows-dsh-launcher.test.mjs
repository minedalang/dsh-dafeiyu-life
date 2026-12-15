import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { makeSafeDshLaunch, findCurrentDesktopDshCli } from '../lib/dsh-launcher.mjs'
import { createPluginUpgrade } from '../lib/plugin-upgrade.mjs'
import { runDshUpgradeProcess } from '../lib/dsh-upgrade-process.mjs'
import { win32 } from 'node:path'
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
  assert.match(index,/launch:\s*\(\)=>resolveDsh\(\),logDiagnostic:/) // updater uses the shared resolver and independent default runner
  assert.ok(index.indexOf('const currentDesktopCli=findCurrentDesktopDshCli()') < index.indexOf('const req = createRequire(import.meta.url)',index.indexOf('const findDshCli =')))
  const spawnCount=(index.match(/spawn\(dsh\.command,\s*args/g)||[]).length
  // The six former Headless launches were retired. The surviving updater
  // is exercised against the real resolver in the following test.
  assert.equal(spawnCount,0,'do not resurrect the retired direct Headless launch paths')
})

// Exercise the extracted updater through the real native-route resolver and the
// production DSH upgrade process implementation. Only the external process is a fixture.
test('extracted updater forwards the native Electron route, exact profile and environment to spawn',async t=>{
  const fx=fakeDesktop();t.after(()=>rmSync(fx.root,{recursive:true,force:true}))
  const home=join(fx.root,'test-home'),stateDir=join(home,'bili-duty')
  const name='dsh-dafeiyu-life',current='2.8.3',target='2.8.4'
  const dir=join(home,'profiles','desktop','node_modules',name)
  const web=join(home,'profiles','web','node_modules',name)
  const put=(path,version)=>{mkdirSync(path,{recursive:true});writeFileSync(join(path,'package.json'),JSON.stringify({name,version}))}
  mkdirSync(stateDir,{recursive:true});put(dir,current);put(web,current)
  const calls=[]
  const spawn=(command,args,options)=>{
    calls.push({command,args,options})
    const child=new EventEmitter()
    setImmediate(()=>{put(dir,target);child.emit('close',0)})
    return child
  }
  const spawnTo=(cmd,args,opts)=>runDshUpgradeProcess(cmd,args,{...opts,spawnImpl:spawn,baseEnv:{TEST_INHERITED:'1'}})
  const run=createPluginUpgrade({home,pluginDir:dir,stateDir,current,launch:()=>makeSafeDshLaunch(fx.shim,{platform:'win32'}),spawnTo})
  assert.equal(run.start({target,source:'npm'}).phase,'installing')
  await run.closeAndWait()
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


test('NEXT uses its own actual Electron and verified flat archive dispatcher, not RC5 or bare core',()=>{
 const root='G:\\DshNext\\DSH NEXT',exe=win32.join(root,'DSH NEXT.exe')
 const archive=win32.join(root,'resources','app.asar'),core=win32.join(archive,'node_modules','@deepseek-ai','dsh','lib','bin.js'),entry=win32.join(archive,'lib','desktop-cli.js')
 const rc5='G:\\dsh_rc5\\DeepSeek Harness.exe'
 const files=new Set([exe,core,entry,archive,rc5]),pathExists=x=>files.has(x)
 assert.equal(findCurrentDesktopDshCli({platform:'win32',nodeExecutable:exe,electron:'43.0.0',pathExists}),core)
 const launch=makeSafeDshLaunch(core,{platform:'win32',nodeExecutable:exe,pathExists})
 assert.deepEqual(launch,{command:exe,args:['--expose-internals',entry],shell:false,env:{ELECTRON_RUN_AS_NODE:'1'},source:'desktop-next-native'})
 assert.equal(makeSafeDshLaunch(core,{platform:'win32',nodeExecutable:rc5,pathExists}).missing,true)
 files.delete(entry)
 assert.equal(makeSafeDshLaunch(core,{platform:'win32',nodeExecutable:exe,pathExists}).missing,true,'archive existence is not NEXT dispatcher proof')
 assert.equal(findCurrentDesktopDshCli({platform:'win32',nodeExecutable:exe,electron:false,pathExists}),'')
})

test('current official host may have a renamed executable, retaining the official dispatcher',()=>{
 const fx=fakeDesktop()
 try{
  const executable=join(fx.root,'renamed desktop.exe');writeFileSync(executable,'fixture')
  const core=join(fx.root,'resources','app.asar','dsh','node_modules','@deepseek-ai','dsh','lib','bin.js');mkdirSync(join(core,'..'),{recursive:true});writeFileSync(core,'fixture')
  assert.equal(findCurrentDesktopDshCli({platform:'win32',nodeExecutable:executable,electron:'43.0.0'}),core)
  const actual=makeSafeDshLaunch(core,{platform:'win32',nodeExecutable:executable})
  assert.equal(actual.command,executable);assert.deepEqual(actual.args,['--expose-internals',fx.entry]);assert.equal(actual.shell,false)
 }finally{rmSync(fx.root,{recursive:true,force:true})}
})
