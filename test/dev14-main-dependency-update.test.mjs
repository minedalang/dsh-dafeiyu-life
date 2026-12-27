import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMainDependencyUpdateReceipt} from '../lib/main-dependency-update.mjs'

const setup=(t)=>{
  const root=mkdtempSync(join(tmpdir(),'fish-deps-update-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const requirements=join(root,'requirements.txt'),venv=join(root,'.venv')
  mkdirSync(venv);writeFileSync(requirements,'mcp>=1,<2\nqrcode[pil]>=8\n')
  let environment=venv
  const create=()=>createMainDependencyUpdateReceipt({requirements,environment:()=>environment})
  return {root,venv,requirements,create,setEnvironment:p=>{environment=p}}
}
const old={enabled:true,existing:true,installing:false}

test('missing install receipt remains diagnostic, no upgrade reinstall recommendation',t=>{
  const f=setup(t),receipt=f.create()
  assert.deepEqual(receipt.status(old),{recommended:false,installing:false,reason:'install-not-confirmed'})
  assert.equal(receipt.status({...old,existing:false}).recommended,false)
  assert.equal(receipt.status({...old,enabled:false}).recommended,false)
  assert.equal(receipt.status({...old,installing:true}).installing,true)
  assert.deepEqual(readdirSync(f.venv),[],'read checks do not install, write or acknowledge')
})
test('verified installer receipt survives restart, newline differences and normal plugin upgrades; changed requirements remain diagnostic',t=>{
  const f=setup(t),receipt=f.create()
  assert.equal(receipt.record(),true)
  assert.deepEqual(f.create().status(old),{recommended:false,installing:false,reason:'verified-install'})
  writeFileSync(f.requirements,readFileSync(f.requirements,'utf8').replaceAll('\n','\r\n'))
  assert.equal(f.create().status(old).recommended,false)
  writeFileSync(f.requirements,'mcp>=1,<2\nqrcode[pil]>=8\nnew-package>=1\n')
  assert.deepEqual(receipt.status(old),{recommended:false,installing:false,reason:'manifest-changed'})
  assert.equal(receipt.record(),true);assert.equal(receipt.status(old).recommended,false)
  assert.equal(readdirSync(f.venv).length,1,'no residual temporary files')
})
test('failed record or replaced environment cannot inherit previous install success',t=>{
  const f=setup(t),receipt=f.create()
  assert.equal(receipt.record(),true)
  f.setEnvironment(join(f.root,'replacement'));assert.equal(receipt.status(old).recommended,false)
  assert.equal(receipt.record(),false);assert.equal(receipt.status(old).recommended,false)
  mkdirSync(join(f.root,'replacement'))
  writeFileSync(join(f.root,'replacement','.dafeiyu-main-deps-receipt-v1.json'),'broken')
  assert.equal(receipt.status(old).recommended,false)
  rmSync(f.requirements);assert.equal(receipt.status(old).reason,'manifest-unavailable')
})
test('all management surfaces use the same status and existing verified installer, never an acknowledgement or an automatic install',()=>{
  const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
  const server=read('index.js'),client=read('client.js'),ui=read('lib/management-console.js'),html=read('lib/management-console.html')
  assert.equal((server.match(/mainDependencyUpdate:mainDependencyUpdateStatus\(\)/g)||[]).length,3)
  assert.equal((server.match(/mainDependencyReceipt\.record\(\)/g)||[]).length,1)
  assert.match(server,/installOutcome = installedHealthy && venvReadyNow\(\) \? 'ready' : 'failed'[\s\S]*?if\(installOutcome==='failed'\)restoreIfFailed\(\)/)
  assert.match(server,/saved.localVerified[\s\S]*?venvReadyNow\(\)[\s\S]*?prepared.finish\(true\);installOutcome='ready'/)
  assert.match(server,/finally \{\s*if\(installOutcome==='ready'\)\{\s*if\(!mainDependencyReceipt.record\(\)\)/)
  assert.doesNotMatch(client,/实时消息接收浏览器的准备/)
  assert.doesNotMatch(html,/实时消息接收浏览器准备/)
  assert.match(client,/!fails&&!statusAuthFailure&&st\.mainDependencyUpdate\?\.recommended===true/)
  assert.match(html,/id="main-dependency-update-banner"[^>]*hidden/)
  assert.match(ui,/banner\.hidden=update\?\.recommended!==true/)
  assert.match(ui,/installFailed\?'重试安装':updateRecommended\?'更新主依赖'/)
  assert.match(ui,/existing\.mainDependencyUpdate\?\.recommended===true\?'更新主依赖？'/)
  assert.match(ui,/if\(!await confirmAction\(\{title:existing\.mainDependencyUpdate[\s\S]*?\)\)return;\s*const result=await request\('\/install',\{\}\)/)
})
