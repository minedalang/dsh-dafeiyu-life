import test from 'node:test'
import assert from 'node:assert/strict'
import {feedbackForm,feedbackLink} from '../lib/feedback-form.mjs'
import {readFileSync} from 'node:fs'

test('反馈预填仅携带表单上可确定的公开信息，保留飞书最终确认',()=>{
  for(const [platform,host,os] of [['ohos','DSHM','HarmonyOS'],['linux',null,'Linux'],['win32','DSH','Windows'],['unknown',null,null]]){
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
