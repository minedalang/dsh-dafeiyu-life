import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'

const read = file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')

test('原生日常页底部：项目仓库、第三方声明、作者主页、开源致谢依次展示',()=>{
  const ui=read('client.js')
  const origin=ui.indexOf("'开源信息'")
  const links=["'项目仓库 ↗'","'第三方声明 ↗'","'作者的 B站主页'","'长条动物'","'开源来源与致谢'"]
  assert.ok(origin>0)
  for(const x of links){const i=ui.indexOf(x,origin);assert.ok(i>origin||ui.includes(x.replace(/^'|'$/g,'')),`${x} must exist in the attribution section`)}
  assert.ok(ui.indexOf("'项目仓库 ↗'",origin)<ui.indexOf("'开源来源与致谢'",origin))
  assert.match(ui,/https:\/\/github\.com\/minedalang\/dsh-dafeiyu-life\/blob\/main\/THIRD_PARTY_NOTICES\.md/)
})

test('统一模型页所访问的 checked DOM 都存在，旧自动模式安全回退且兼容视觉 Debug',()=>{
  const html=read('lib/management-console.html'),js=read('lib/management-console.js')
  const region=js.slice(js.indexOf('const loadModels='),js.indexOf('const biliFields='))
  for(const [,id] of region.matchAll(/\$\('([^']+)'\)\.checked/g)){
    assert.ok(html.includes('id="'+id+'"'),`${id} is missing in the HTML`)
  }
  for(const id of ['models-vision-enabled','models-vision-debug','models-vision-mode'])assert.ok(html.includes('id="'+id+'"'))
  assert.match(html,/<option value="independent_dsh">/);assert.match(html,/<option value="independent_local">/);assert.doesNotMatch(html.slice(html.indexOf('id="models-vision-mode"'),html.indexOf('</select>',html.indexOf('id="models-vision-mode"'))),/<option value="auto">/)
  assert.doesNotMatch(region,/payload\.visionEnabled=.*\n\s*payload\.visionMode=.*\n\s*payload\.visionEnabled=/)
})

test('真实模拟打开模型页刷新时不会因缺失 DOM 的 checked 属性报错',async()=>{
  const html=read('lib/management-console.html'),script=read('lib/management-console.js')
  const htmlIds=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]))
  const registry=new Map(),listeners=new Map()
  class Element{
    constructor(){this.value='';this.textContent='';this.style={};this.dataset={};this.hidden=false;this.checked=false;this.parentElement=this;this.children=[];this.classList={toggle(){},add(){},remove(){},contains(){return false}}}
    set id(value){this._id=value;registry.set(value,this)}get id(){return this._id}
    addEventListener(name,fn){if(this.id)listeners.set(this.id+':'+name,fn)}
    appendChild(child){child.parentElement=this;this.children.push(child);return child}
    append(...nodes){for(const node of nodes)this.appendChild(node)}
    replaceChildren(...nodes){this.children=[];for(const node of nodes)this.appendChild(node)}
    get options(){return this.children} // HTMLSelectElement.options is live and iterable
    get selectedOptions(){return this.children.filter(x=>x.value===this.value)}
    querySelectorAll(){return []}
    querySelector(){return new Element()}
    closest(){return this.parentElement}
    getBoundingClientRect(){return {top:0,height:0,width:0}}
    getClientRects(){return []}
    setAttribute(){}
    removeAttribute(){}
  }
  for(const id of htmlIds){const e=new Element();e.id=id;Object.assign(e.style,{setProperty(){},removeProperty(){}})}
  // The real browser initializes range/select values from the HTML before JS runs.
  for(const id of ['life-hours-count','life-v2-start','life-v2-end']){
    const tag=html.slice(html.indexOf('id="'+id+'"'))
    registry.get(id).value=tag.match(/value="([^"]+)"/)[1]
  }
  // The existing panorama hover node is mounted on document.body during startup.
  const document={body:new Element(),documentElement:new Element(),styleSheets:[],getElementById:id=>registry.get(id)||null,createElement:()=>new Element(),querySelectorAll:()=>[],querySelector:()=>new Element(),addEventListener(){}}
  const fetchCalls=[]
  const caps={platform:true,autonomous:true,persona:true,automaticMemory:true,bridge:true}
  const onboarding={ok:true,localMemoryReady:true,requiredReady:true,welcomeCompleted:true,completed:true,quickSetupSeen:true,welcomeSeen:true,biliVerified:true,headlessVerified:true,capabilities:{ok:true,available:true,restartRequired:false,active:caps,requested:caps}}
  const fetch=async(path,options={})=>{fetchCalls.push({path,options});return {ok:true,status:200,json:async()=>path.endsWith('/onboarding/status')?onboarding:({ok:true,localVerified:true,config:{visionEnabled:true,visionDebug:true,visionMode:'auto',mainSessionMemoryModelId:'retriever',mainSessionReflectionModelProvider:'reflect-provider',mainSessionReflectionModelId:'reflect-model',mainSessionReflectionReasoningEffort:'high'}})}}
  runInNewContext(script,{document,window:{addEventListener(){},scrollY:0,innerHeight:800,matchMedia:()=>({matches:false})},fetch,console,setTimeout:(fn,ms)=>{const timer=setTimeout(fn,ms);if(ms>1000)timer.unref();return timer},clearTimeout,setInterval:(fn,ms)=>{const timer=setInterval(fn,ms);timer.unref();return timer},clearInterval,requestAnimationFrame:fn=>setTimeout(()=>fn(Date.now()),0),cancelAnimationFrame:clearTimeout,getComputedStyle:()=>({top:"0",marginTop:"0"}),confirm:()=>true,Date,URL,Blob,TextDecoder,Uint8Array}, {timeout:1500})
  const refresh=listeners.get('models-refresh:click');assert.equal(typeof refresh,'function')
  refresh()
  await new Promise(resolve=>setTimeout(resolve,15))
  assert.equal(registry.get('models-vision-enabled').checked,true)
  assert.equal(registry.get('models-vision-debug').checked,true)
  assert.equal(registry.get('models-vision-mode').value,'independent_native')
  assert.equal(registry.get('main-memory-model-id').value,'retriever')
  assert.equal(registry.get('model-mainSessionReflectionModelProvider').value,'reflect-provider')
  assert.equal(registry.get('model-mainSessionReflectionModelId').value,'reflect-model')
  assert.equal(registry.get('model-mainSessionReflectionReasoningEffort').value,'high')
  const save=listeners.get('models-save:click');assert.equal(typeof save,'function');save()
  await new Promise(resolve=>setTimeout(resolve,15))
  const post=fetchCalls.find(x=>x.options.method==='POST'&&x.path.endsWith('/config'))
  assert.ok(post,'saving model page must POST config')
  const payload=JSON.parse(post.options.body)
  assert.equal(payload.mainSessionReflectionModelProvider,'reflect-provider')
  assert.equal(payload.mainSessionReflectionModelId,'reflect-model')
  assert.equal(payload.mainSessionReflectionReasoningEffort,'high')
  assert.notEqual(registry.get('message').style.color,'var(--bad)')
})

test('旧手动回填不能绕过关闭汇报；不删除本地经历',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'dafeiyu-v2486-backfill-'))
  const calls=[]
  try{
    const cfg={mainSessionBridgeEnabled:false,mainSessionAutoSync:false,mainSessionId:'abc',mainSessionIncludeComments:false}
    const watched=[{day:'2026-10-24',bvid:'BV1234567890',title:'本周记录',picked:false,status:'主人指定观看'}]
    const agent={id:'abc',followup:async msg=>calls.push(msg)}
    const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:()=>cfg,getWatched:()=>watched,getComments:()=>({rows:[]}),now:()=>Date.parse('2026-10-27T14:00:00')})
    bridge.collect()
    assert.equal(bridge.status().pending,0)
    const r=bridge.collect({backfillDays:7,forceQueue:true})
    assert.equal(r.added,0)
    assert.equal(bridge.status().pending,0)
    assert.equal(calls.length,0)
    const repeat=bridge.collect({backfillDays:7,forceQueue:true})
    assert.equal(repeat.added,0)
    assert.equal(bridge.status().pending,0)
    assert.equal((await bridge.deliver()).skipped,'disabled')
    assert.equal(calls.length,0)
    const sent=await bridge.deliver({force:true})
    assert.equal(sent.ok,false)
    assert.equal(sent.skipped,'manual-report-retired')
    assert.equal(calls.length,0)
    assert.equal(bridge.status().history,1)
    assert.equal(bridge.status().pending,0)
  }finally{rmSync(dir,{recursive:true,force:true})}
  const html=read('lib/management-console.html'),js=read('lib/management-console.js'),index=read('index.js')
  assert.doesNotMatch(html,/id="main-session-(?:sync|backfill)"/)
  assert.match(html,/自动汇报生活经历/)
  assert.doesNotMatch(js,/request\('\/main-session\/(?:sync|backfill)'/)
  assert.match(index,/手动生活汇报及历史补投已退役/)
  assert.match(index,/sendJson\(res,410,\{ok:false,error:'手动生活汇报/)
})
