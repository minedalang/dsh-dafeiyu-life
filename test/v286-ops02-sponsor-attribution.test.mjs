import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const client=read('client.js')
const asset='assets/sponsor/afdian.webp'
const url='https://afdian.com/u/b1012432ea5011f1961252540025c377'

test('自愿支持入口仅在原生设置页致谢之前，默认折叠，保留所有开源署名和外链',()=>{
  const about=client.slice(client.indexOf("h('section', { 'data-bd-sec': '', 'data-bd-group': 'daily', 'data-bd-about'"))
  assert.match(about,/aria-label':'开源信息'/)
  assert.equal((about.match(/data-bd-credit-tone/g)||[]).length,4)
  const start=about.indexOf("h('details', {'data-bd-about-support':''}")
  const end=about.indexOf("'开源来源与致谢'")
  assert.ok(start>=0 && end>start)
  const support=about.slice(start,end)
  assert.doesNotMatch(support,/\bopen\s*:/)
  assert.match(support,/src:SPONSOR_IMAGE/)
  assert.match(support,/扫码不清晰？放大二维码/)
  assert.match(support,/data-bd-scan-window/)
  assert.match(support,/href:SPONSOR_URL,target:'_blank',rel:'noopener noreferrer'/)
  assert.match(support,/赞助完全自愿，不影响任何功能与使用权限/)
  assert.doesNotMatch(support,/\b(fetch|jget|jpost|onClick)\s*[(=:]/)
  for(const repo of ['c1overzz/dsh-bili-scroll','adoresever/bilibili-mcp','Yuuyuko-uu/dsh-fish-memory','Yuuyuko-uu/dsh-bili-subagent']){
    assert.ok(about.slice(end).includes('https://github.com/'+repo))
  }
  for(const name of ['NOTICE.md','THIRD_PARTY_NOTICES.md','CONTRIBUTORS.md','LICENSE'])assert.ok(about.includes(name))
  for(const name of ['lib/management-console.html','lib/management-console.js','lib/migration-wait.html','lib/migration-wait.js','index.js']){
    assert.ok(!read(name).includes(url),name)
  }
})

test('README 底部分享图与原生设置内嵌素材逐字节一致，npm 包包含真实本地素材',()=>{
  const raw=readFileSync(new URL('../'+asset,import.meta.url))
  const data=client.match(/const SPONSOR_IMAGE = 'data:image\/webp;base64,([A-Za-z0-9+/=]+)'/)
  assert.ok(data);assert.deepEqual(Buffer.from(data[1],'base64'),raw)
  assert.equal(raw.toString('ascii',8,12),'WEBP')
  assert.ok(client.includes("const SPONSOR_URL = '"+url+"'"))
  const readme=read('README.md'), section=readme.slice(readme.indexOf('### 💜 陪伴与支持'))
  assert.ok(readme.indexOf('### 💜 陪伴与支持')>readme.indexOf('## ❤️ 致谢'))
  assert.ok(section.includes('src="'+asset+'"') && section.includes('href="'+url+'"'))
  assert.ok(JSON.parse(read('package.json')).files.includes(asset))
  const invitation='如果你喜欢这个项目，欢迎支持项目的后续开发与维护。'
  assert.ok(section.includes(invitation)&&client.includes(invitation))
  for(const [key,label] of [['wechat','微信支付'],['alipay','支付宝']]){
    const path='assets/sponsor/'+key+'.webp',symbol=key.toUpperCase()+'_IMAGE'
    const encoded=client.split("const "+symbol+" = 'data:image/webp;base64,")[1].split("'")[0]
    assert.deepEqual(Buffer.from(encoded,'base64'),readFileSync(new URL('../'+path,import.meta.url)))
    assert.ok(client.includes("['"+label+"',"+symbol+","))
    assert.ok(section.includes('src="'+path+'"')&&section.includes('href="'+path+'"'))
    assert.ok(JSON.parse(read('package.json')).files.includes(path))
  }
})


test('同行者独立于技术贡献者，保留自愿支持及匿名选择',()=>{
 const readme=read('README.md'),support=read('SUPPORTERS.md'),contributors=read('CONTRIBUTORS.md')
 assert.ok(readme.includes('[同行者致谢](SUPPORTERS.md)'))
 assert.ok(support.split(/\r?\n/).includes('- 爱发电用户_eb57f'))
 assert.deepEqual(support.split(/\r?\n/).filter(line=>line.includes('爱发电用户_eb57f')),['- 爱发电用户_eb57f'])
 assert.doesNotMatch(support,/经同意公开的用户名可附主页链接|不分金额、不设等级或排名/)
 assert.doesNotMatch(readme,/不展示金额、不设等级或排名/)
 assert.match(read('docs/development-workflow.md'),/仅按支持时间先后顺序记录/)
 assert.ok(!contributors.includes('爱发电用户_eb57f'))
 assert.match(support,/没有留下名字的朋友，也同样感谢/)
 assert.doesNotMatch(support,/第一位|首位|[￥¥$]\s*\d|\d+元/)
 assert.ok(JSON.parse(read('package.json')).files.includes('SUPPORTERS.md'))
 assert.ok(read('THIRD_PARTY_NOTICES.md').startsWith('# Third-Party Notices'))
 assert.match(read('THIRD_PARTY_NOTICES.md'),/## 历史第三方声明补充[\s\S]*### 2\.8\.1-dev\.3b\.4/)
})
