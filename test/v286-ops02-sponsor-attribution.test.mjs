import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const client=read('client.js')
const asset='assets/sponsor/afdian.webp'
const url='https://afdian.com/u/b1012432ea5011f1961252540025c377'

test('支持入口仅在原生设置页致谢之前，默认折叠，保留所有开源署名和外链',()=>{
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
  assert.doesNotMatch(support,/自愿|付款前请核对收款人/)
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
  const readme=read('README.md'), section=readme.slice(readme.indexOf('### 💜 支持'))
  assert.ok(readme.indexOf('### 💜 支持')>readme.indexOf('## ❤️ 致谢'))
  assert.ok(section.includes('src="'+asset+'"') && section.includes('href="'+url+'"'))
  assert.ok(JSON.parse(read('package.json')).files.includes(asset))
  const invitation='如果你喜欢这个项目，欢迎支持项目的后续开发与维护。'
  assert.ok(section.includes(invitation)&&client.includes(invitation))
  for(const key of ['wechat','alipay']){
    const path='assets/sponsor/'+key+'.webp',symbol=key.toUpperCase()+'_IMAGE'
    assert.equal(existsSync(new URL('../'+path,import.meta.url)),false)
    assert.ok(!client.includes(symbol)&&!section.includes(path))
    assert.ok(!JSON.parse(read('package.json')).files.includes(path))
  }
})

test('恢复公开赞赏人致谢，技术贡献及第三方声明独立保留',()=>{
 const readme=read('README.md'),section=readme.split('### 💜 支持')[1]
 assert.match(section,/\[同行者致谢\]\(SUPPORTERS\.md\)/)
 assert.match(client,/blob\/dev\/SUPPORTERS\.md/)
 const list=read('SUPPORTERS.md')
 assert.doesNotMatch(section,/长按分享图|保存原图/)
 assert.doesNotMatch(list,/## 感谢同行|陪伴本身就是一种支持|支持完全自愿/)
 assert.match(list,/CONTRIBUTORS\.md/)
 assert.match(list,/- 爱发电用户_eb57f/)
 assert.ok(list.includes('[**爱发电用户_eef92**](https://afdian.com/u/eef92e1e034c11f28ff252540083324c)'))
 assert.ok(JSON.parse(read('package.json')).files.includes('SUPPORTERS.md'))
 assert.match(readme,/\[贡献者\]\(CONTRIBUTORS\.md\)/)
 assert.doesNotMatch(read('CONTRIBUTORS.md'),/爱发电用户_/)
 assert.ok(read('THIRD_PARTY_NOTICES.md').startsWith('# Third-Party Notices'))
 assert.match(read('THIRD_PARTY_NOTICES.md'),/## 历史第三方声明补充[\s\S]*### 2\.8\.1-dev\.3b\.4/)
})

test('移动端原图开放原生长按，并可直接下载同一份 WebP',()=>{
 assert.match(client,/-webkit-touch-callout:default/)
 assert.match(client,/href:SPONSOR_IMAGE,download:'afdian.webp'/)
 assert.match(client,/长按图片可保存二维码/)
 assert.equal((client.match(/src:SPONSOR_IMAGE,alt:[^,]+,width:1280,height:1760/g)||[]).length,2)
})
