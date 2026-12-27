import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {explicitManagementIntent} from '../lib/management-host-auth.mjs'
import {renderAppearance,saveAppearance} from '../lib/management-appearance.mjs'
const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const page=source('lib/management-console.html'),js=source('lib/management-console.js')
const install=new Function(js.slice(js.indexOf('  function installAppearance('),js.indexOf('  const appearanceToggle='))+'return installAppearance')()
const home=t=>{
 const dir=mkdtempSync(join(tmpdir(),'appearance-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 return dir
}
const prefs={theme:'amber',placement:'left'}
test('saved appearance survives a fresh process, rejects unrelated fields and preserves damaged state',t=>{
 const dir=home(t)
 assert.equal(renderAppearance(page,dir),page)
 for(const theme of ['journal','club','night','grove','system','amber']){
  assert.match(page,new RegExp('data-look="theme" value="'+theme+'"'))
  assert.deepEqual(saveAppearance(dir,{...prefs,theme}),{ok:true,...prefs,theme})
 }
 for(const bad of [null,[],{}, {...prefs,extra:true},{...prefs,theme:'"><script>'},{...prefs,placement:'right'}])
  assert.equal(saveAppearance(dir,bad).ok,false)
 const url=new URL('../lib/management-appearance.mjs',import.meta.url)
 const child=spawnSync(process.execPath,['--input-type=module','-e',
  'import {renderAppearance} from '+JSON.stringify(url.href)+';console.log(renderAppearance(\'<html lang="zh-CN">\',process.argv[1]))',dir],{encoding:'utf8'})
 assert.equal(child.status,0,child.stderr)
 assert.match(child.stdout,/data-theme="amber" data-placement="left"/)
 const file=join(dir,'management-appearance-v1.json')
 writeFileSync(file,'{broken')
 assert.equal(saveAppearance(dir,prefs).ok,false)
 assert.equal(renderAppearance(page,dir),page)
 assert.equal(readFileSync(file,'utf8'),'{broken')
})
test('management POST reuses owner route and requires explicit local intent',async t=>{
 const dir=home(t),src=source('index.js'),path='/api/bili-duty/management-appearance'
 const handler=new Function('stateDir','explicitManagementIntent','saveAppearance','readBody','sendJson',
  'return async(req,res,path)=>{'+src.slice(src.indexOf("    if(req.method==='POST'&&path==='"+path+"'"),src.indexOf("    if(path==='/api/bili-duty/local-skill-learning')"))+'}')(dir,explicitManagementIntent,saveAppearance,async r=>r.body,(_,status)=>status)
 const call=(headers={},remoteAddress='127.0.0.1',body=prefs)=>handler({method:'POST',socket:{remoteAddress},body,headers:{host:'localhost:8411','x-dafeiyu-management-intent':'1',...headers}},null,path)
 assert.equal(await call({origin:'https://example.invalid'}),403)
 assert.equal(await call({'x-dafeiyu-management-intent':undefined}),403)
 assert.equal(await call({},'192.0.2.2'),403)
 assert.equal(await call({},'::1',{}),409)
 assert.equal(await call(),200)
 assert.match(renderAppearance(page,dir),/data-theme="amber"/)
})
function ui(persist,dataset={},preview=false){
 const root={dataset},media={mediaText:'(prefers-color-scheme: dark)'},status={}
 let click
 const bar={querySelectorAll:()=>[],querySelector:()=>status,addEventListener:(_,f)=>click=f}
 install(root,bar,[{cssRules:[{media}]}],()=>{throw Error('temporary webview')},preview,persist)
 return {dataset,media,status,choose:(look,value)=>click({target:{closest:()=>({dataset:{look},value})}})}
}
const settle=()=>new Promise(resolve=>setImmediate(resolve))
test('no storage defaults to top, fast changes persist in order, preview is isolated',async()=>{
 const calls=[],gate=Promise.withResolvers()
 const persist=async p=>{calls.push(p);await gate.promise;return {ok:true,...p}}
 const {dataset,media,status,choose}=ui(persist)
 assert.deepEqual(dataset,{theme:'journal',placement:'top'})
 choose('theme','grove');assert.equal(media.mediaText,'not all')
 choose('placement','left');choose('theme','amber')
 assert.equal(media.mediaText,'all');assert.equal(calls.length,1)
 gate.resolve();await settle()
 assert.deepEqual(calls,[{theme:'grove',placement:'top'},prefs])
 assert.match(status.textContent,/已保存/)
 const restored=ui(persist,{...prefs})
 assert.deepEqual(restored.dataset,prefs)
 const preview=ui(persist,{},true);preview.choose('theme','club');assert.equal(calls.length,2)
 const failed=ui(async()=>{throw Error()});failed.choose('theme','amber');await settle()
 assert.match(failed.status.textContent,/未保存/);assert.equal(failed.dataset.theme,'amber')
})
