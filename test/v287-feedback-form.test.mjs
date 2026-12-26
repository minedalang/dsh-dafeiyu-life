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

test('原生与管理页直接打开同一反馈表单，保留自动识别，不再展示平台选择或预填摘要',async()=>{
 const {runInNewContext}=await import('node:vm')
 const native=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 assert.doesNotMatch(native+html+src,/feedbackHost|feedback-platform|feedback-preview|打开飞书时预填|不预填，在飞书选择/)
 const link=native.slice(native.indexOf('st.feedback?.href &&'),native.indexOf(" : null,",native.indexOf('st.feedback?.href &&')))
 const ui=src.slice(src.indexOf("      const form=$('feedback-open')"),src.indexOf('      // Do not mount stale guide steps'))
 for(const feedback of [feedbackLink('2.8.7-dev.30',{platform:'win32',entry:'C:/DSH-NEXT/server.js'}),{href:'https://invalid.example/?x=1'}]){
   const form={href:feedbackForm}
   runInNewContext(ui,{$:()=>form,state:{feedback}})
   const btn=runInNewContext(link+' : null',{st:{feedback},h:(tag,props,text)=>({tag,props,text})})
   if(!feedback.host){assert.equal(btn,null);assert.equal(form.href,feedbackForm);continue}
   assert.equal(btn.tag,'a');assert.equal(btn.props.href,form.href)
   assert.equal(btn.text,'问题反馈 ↗');assert.equal(btn.props.rel,'noopener noreferrer')
   const url=new URL(form.href)
   assert.equal(url.searchParams.get('prefill_平台'),'DSH-NEXT')
   assert.equal(url.searchParams.get('prefill_操作系统'),'Windows')
   assert.equal(url.searchParams.get('prefill_插件版本'),'2.8.7-dev.30')
   assert.equal(url.searchParams.get('prefill_反馈来源'),'插件内表单')
 }
})
