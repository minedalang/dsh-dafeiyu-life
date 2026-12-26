import test from 'node:test'
import assert from 'node:assert/strict'
import {feedbackForm,feedbackLink} from '../lib/feedback-form.mjs'
import {readFileSync} from 'node:fs'

test('反馈预填仅携带表单上可确定的公开信息，保留飞书最终确认',()=>{
  for(const [platform,host,os] of [['ohos','DSHM','HarmonyOS'],['linux',null,'Linux'],['win32',null,'Windows'],['unknown',null,null]]){
    const link=feedbackLink('2.8.7-dev.22',{platform,env:{SECRET:'private'},uid:'private',logs:'private'})
    const u=new URL(link.href)
    assert.equal(u.origin+u.pathname,feedbackForm)
    assert.equal(u.searchParams.get('prefill_平台'),host)
    assert.equal(u.searchParams.get('prefill_操作系统'),os)
    assert.equal(u.searchParams.get('prefill_插件版本'),'2.8.7-dev.22')
    assert.equal(u.searchParams.get('prefill_反馈来源'),'插件内表单')
    assert.doesNotMatch(decodeURIComponent(link.href)+link.preview,/private|状态|修复版本|问题类型|已确认|联系方式|日志/)
  }
  const a=feedbackLink(undefined,{platform:'linux',arch:'arm64',env:{DSHA_MANAGED_PACKAGE_PROOFS_SHA256:'f'.repeat(64)}})
  assert.match(a.preview,/DSHA.*Android/);assert.doesNotMatch(a.href,/undefined|ffffffff/)
})
test('管理中心与原生设置共享固定收集地址，外链不带来源页',()=>{
  for(const f of ['client.js','lib/management-console.html']){
    const src=readFileSync(new URL('../'+f,import.meta.url),'utf8')
    assert.ok(src.includes(feedbackForm));assert.match(src,/noopener noreferrer/)
  }
})

test('五种运行平台与桌面歧义，路径、包证明与日志不入链接',()=>{
 const root='/private/data'
 for(const [host,runtime] of [
  ['DSH',{platform:'win32',entry:'C:\\private\\dsh\\bin.js'}],
  ['DSH-NEXT',{platform:'win32',executable:'C:/private/DSH-NEXT.exe'}],
  ['DSH-GO',{platform:'linux',env:{DSH_GO_RUNTIME_ROOT:root}}],
  ['DSHA',{platform:'linux',arch:'arm64',env:{DSHA_MANAGED_PACKAGE_PROOFS_SHA256:'e'.repeat(64)}}],
  ['DSHM',{platform:'ohos'}],[null,{platform:'darwin',entry:'/private/dsh-next-old/index.js'}],
  [null,{platform:'linux',arch:'arm64',env:{DSH_GO_RUNTIME_ROOT:root,DSHA_MANAGED_PACKAGE_PROOFS_SHA256:'e'.repeat(64)}}]
 ]){
   const link=feedbackLink('2.8.7-dev.23',runtime),u=new URL(link.href)
   assert.equal(u.searchParams.get('prefill_平台'),host)
   assert.equal(link.platforms.length,5)
   assert.doesNotMatch(JSON.stringify(link),/private|eeeeeeee/)
 }
})

test('原生设置覆盖和取消预填不改变版本系统来源，管理页同样处理',async()=>{
 const {runInNewContext}=await import('node:vm')
 const feedback=feedbackLink('2.8.7-dev.23',{platform:'win32',entry:'C:/DSH-NEXT/server.js'})
 const native=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const code=native.slice(native.indexOf('      const formTarget='),native.indexOf('      const wasOn='))
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const ui=src.slice(src.indexOf("      const form=$('feedback-open')"),src.indexOf('      // Do not mount stale guide steps'))
 const nodes={'feedback-open':{href:feedbackForm},'feedback-platform':{replaceChildren(){}},'feedback-preview':{},'feedback-platform-label':{}}
 runInNewContext(ui,{$:id=>nodes[id],URL,state:{feedback},node:()=>({})})
 for(const host of [null,...feedback.platforms,'']){
   if(host!==null){nodes['feedback-platform'].value=host;nodes['feedback-platform'].onchange()}
   const target=runInNewContext(code+';formTarget()',{feedback,feedbackHost:host,URL})
   const u=new URL(target.href)
   assert.equal(u.searchParams.get('prefill_平台'),(host??'DSH-NEXT')||null)
   assert.equal(u.searchParams.get('prefill_操作系统'),'Windows')
   assert.equal(u.searchParams.get('prefill_插件版本'),'2.8.7-dev.23')
   assert.equal(u.searchParams.get('prefill_反馈来源'),'插件内表单')
   assert.equal(target.href,nodes['feedback-open'].href)
   assert.ok(nodes['feedback-preview'].textContent.endsWith(target.preview))
 }
})
