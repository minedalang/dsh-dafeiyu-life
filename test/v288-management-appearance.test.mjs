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
const prefs={theme:'sakura',placement:'left',colorMode:'dark'}
test('saved appearance survives a fresh process, rejects unrelated fields and preserves damaged state',t=>{
 const dir=home(t)
 assert.equal(renderAppearance(page,dir),page)
 for(const theme of ['system','journal','club','grove','sakura']){
  assert.match(page,new RegExp('data-look="theme" value="'+theme+'"'))
  assert.deepEqual(saveAppearance(dir,{...prefs,theme}),{ok:true,...prefs,theme})
 }
 for(const bad of [null,[],{}, {...prefs,extra:true},{...prefs,theme:'"><script>'},{...prefs,placement:'right'},{...prefs,colorMode:'auto'}])
  assert.equal(saveAppearance(dir,bad).ok,false)
 const url=new URL('../lib/management-appearance.mjs',import.meta.url)
 const child=spawnSync(process.execPath,['--input-type=module','-e',
  'import {renderAppearance} from '+JSON.stringify(url.href)+';console.log(renderAppearance(\'<html lang="zh-CN">\',process.argv[1]))',dir],{encoding:'utf8'})
 assert.equal(child.status,0,child.stderr)
 assert.match(child.stdout,/data-theme="sakura" data-placement="left".*data-color-mode="dark"/)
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
 assert.match(renderAppearance(page,dir),/data-theme="sakura"/)
})
function ui(persist,dataset={},preview=false){
 const mode={dataset:{look:'navigation'},setAttribute(k,v){this[k]=v},addEventListener(_,f){this.click=()=>f({target:{closest:()=>this}})}}
 const color={...mode,dataset:{look:'colorMode'}}
 const root={dataset,querySelector:id=>id==='#desk-nav-mode'?mode:id==='#desk-color-mode'?color:null},status={}
 let click
 const bar={querySelectorAll:()=>[],querySelector:()=>status,addEventListener:(_,f)=>click=f}
 install(root,bar,()=>{throw Error('temporary webview')},preview,persist)
 return {mode,color,dataset,status,choose:(look,value)=>click({target:{closest:()=>({dataset:{look},value})}})}
}
const settle=()=>new Promise(resolve=>setImmediate(resolve))
test('no storage defaults to top, fast changes persist in order, preview is isolated',async()=>{
 const calls=[],gate=Promise.withResolvers()
 const persist=async p=>{calls.push(p);await gate.promise;return {ok:true,...p}}
 const {dataset,status,choose,color}=ui(persist)
 assert.deepEqual(dataset,{theme:'system',placement:'top',navigation:'groups',colorMode:'light'})
 choose('theme','grove');assert.equal(dataset.colorMode,'light');color.click()
 choose('placement','left');choose('theme','sakura')
 assert.equal(dataset.colorMode,'dark');assert.equal(calls.length,1)
 gate.resolve();await settle()
 assert.deepEqual(calls,[{theme:'grove',placement:'top',navigation:'groups',colorMode:'light'},{...prefs,navigation:'groups'}])
 assert.match(status.textContent,/已保存/)
 const restored=ui(persist,{...prefs})
 assert.deepEqual(restored.dataset,{...prefs,navigation:'groups'})
 const preview=ui(persist,{},true);preview.choose('theme','club');assert.equal(calls.length,2)
 const failed=ui(async()=>{throw Error()});failed.choose('theme','sakura');await settle()
 assert.match(failed.status.textContent,/未保存/);assert.equal(failed.dataset.theme,'sakura')
})

test('removed colors fall back without dropping placement and full navigation persists',t=>{
 const dir=home(t),file=join(dir,'management-appearance-v1.json')
 for(const theme of ['night','amber']){
   writeFileSync(file,JSON.stringify({theme,placement:'left'}))
   assert.match(renderAppearance(page,dir),/data-theme="system" data-placement="left"/)
   assert.match(renderAppearance(page,dir),new RegExp('data-color-mode="'+(theme==='night'?'dark':'light')+'"'))
   assert.equal(saveAppearance(dir,{theme,placement:'top'}).ok,false)
 }
 const chosen={theme:'sakura',placement:'top',navigation:'all'}
 assert.deepEqual(saveAppearance(dir,chosen),{ok:true,...chosen})
 assert.match(renderAppearance(page,dir),/data-navigation="all"/)
 assert.equal(saveAppearance(dir,{...chosen,navigation:'unknown'}).ok,false)
 assert.equal(ui(null).dataset.colorMode,'light')
 assert.doesNotMatch(page,/prefers-color-scheme/)
 assert.match(page,/data-color-mode=dark/)
})

test('top navigation toggle switches both ways and isolates preview',async()=>{
 const calls=[],persist=async prefs=>{calls.push(prefs.navigation);return {ok:true,...prefs}}
 const {mode,dataset}=ui(persist)
 mode.click();await settle()
 assert.equal(mode['aria-pressed'],'true');assert.equal(dataset.navigation,'all')
 mode.click();await settle()
 assert.equal(mode['aria-pressed'],'false');assert.equal(dataset.navigation,'groups')
 ui(persist,{},true).mode.click();await settle()
 assert.deepEqual(calls,['all','groups'])
})

test('all-navigation preserves category containers while compact role banner treatment is shared',()=>{
 assert.match(page,/data-navigation=all[^\r\n]+\.tab-cluster:not\(\[hidden\]\)\{\s*display:flex/)
 assert.match(page,/data-navigation=all[^\r\n]+\.tab-cluster-label\{display:block/)
 assert.match(page,/#management-shell #shared-life-banner\{min-height:0/)
 assert.match(page,/人格成长（重构中）/)
 assert.match(page,/行为与表达改进（重构中）/)
 assert.doesNotMatch(page,/历史即时 \/ 修订|查看全部自主想法/)
 assert.match(page,/id="life-panorama-instant-status"/)
 assert.match(page,/aria-label="生活流关系图例"/)
})

test('a temporary WebView restores the last narrow layout independently of theme and invalid input',t=>{
 const dir=home(t),file=join(dir,'management-layout-v1.json')
 assert.ok(saveAppearance(dir,{narrowLayout:'original'}).ok)
 assert.ok(saveAppearance(dir,prefs).ok)
 assert.match(renderAppearance(page,dir),/data-theme="sakura".*data-narrow-layout="original"/)
 for(const input of [{narrowLayout:'unknown'},{...prefs,narrowLayout:'mobile'},{narrowLayout:'mobile',admin:true}])
   assert.equal(saveAppearance(dir,input).ok,false)
 assert.deepEqual(saveAppearance(dir,{narrowLayout:'mobile'}),{ok:true,narrowLayout:'mobile'})
 assert.match(renderAppearance(page,dir),/data-color-mode="dark".*data-narrow-layout="mobile"/)
 writeFileSync(file,'{')
 assert.equal(saveAppearance(dir,{narrowLayout:'original'}).ok,false)
 assert.equal(readFileSync(file,'utf8'),'{')
 assert.match(renderAppearance(page,dir),/data-theme="sakura"/)
 assert.doesNotMatch(renderAppearance(page,dir),/data-narrow-layout=/)
})
