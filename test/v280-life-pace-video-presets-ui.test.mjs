import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
test('Life controls are collapsed above the action tree and without running diagnostics',()=>{
  assert.ok(html.indexOf('id="panel-life-agent"')<html.indexOf('id="life-now-settings"'))
  assert.ok(html.indexOf('id="life-now-settings"')<html.indexOf('id="life-behavior-title"'))
  const panel=html.slice(html.indexOf('id="panel-life-agent"'),html.indexOf('id="panel-diagnostics"'))
  assert.doesNotMatch(panel,/id="life-real-acceptance"/)
  assert.match(html.slice(html.indexOf('id="panel-diagnostics"')),/id="life-real-acceptance"/)
  assert.match(panel,/<details id="life-now-settings"/)
  assert.doesNotMatch(panel,/<details id="life-now-settings"[^>]+open/)
  assert.ok(panel.indexOf('id="life-settings-advanced"')<panel.indexOf('id="life-video-agent-interval-setting"'))
  assert.ok(panel.indexOf('id="life-video-agent-interval-setting"')<panel.indexOf('id="life-v2-preview-btn"'))
})
test('choosing each preset pre-fills Video Agent controls but numeric edits switch to custom',()=>{
  assert.match(js,/quiet:\[30,3,3\],natural:\[20,5,5\],lively:\[15,8,5\]/)
  assert.match(js,/if\(r\.checked\)chooseLifePace\(r\.value\)/)
  assert.match(js,/chooseLifePace\('custom'\)/)
  for(const id of ['life-v2-video-min-interval','life-v2-video-read-target','life-v2-video-pick-target'])
    assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1)
})

test('升级提醒只导航到生活预算，普通进入仍保持折叠，跨页锚点无效',async()=>{
 const {managementPath,managementIndexHandoffScript}=await import('../lib/management-host-auth.mjs')
 const {runInNewContext}=await import('node:vm')
 const client=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 const start=client.indexOf('st?.onboarding&&!needsSetup?')
 assert.ok(start>0)
 const view=client.slice(start,client.indexOf("h('div',{'data-bd-feature-panel':'release'",start)).trim().slice(0,-1)
 const calls=[],render=needsSetup=>runInNewContext(view,{needsSetup,st:{onboarding:{}},manageOpening:false,
   h:(tag,props,...children)=>({tag,props,children}),onOpenManage:(...args)=>calls.push(args)})
 assert.equal(render(true),null)
 const panel=render(false)
 assert.deepEqual(calls,[])
 panel.children.find(x=>x.tag==='button').props.onClick()
 assert.deepEqual(calls,[['life-agent','life-now-settings']])
 assert.equal(managementPath(...calls[0]),'/api/bili-duty/manage?tab=life-agent#life-now-settings')
 assert.equal(managementPath('home','life-now-settings'),'/api/bili-duty/manage?tab=home')
 assert.equal(managementPath('life-agent','fs-deps-card'),'/api/bili-duty/manage?tab=life-agent')
 const redirects=[]
 for(const tab of ['home','life-agent'])runInNewContext(managementIndexHandoffScript,{URL,URLSearchParams,location:{
   href:'http://localhost/#dafeiyu-manage=1&probe='+'a'.repeat(36)+'&tab='+tab+'&anchor=life-now-settings',replace:url=>redirects.push(url)}})
 assert.equal(redirects.length,1)
 assert.equal(new URL(redirects[0]).hash,'#life-now-settings')
 assert.match(html,/生活节奏与整体方案 [^]*?升级后建议复查[^]*?普通生活预约[^]*?每日上限。<\/span><\/summary>/)
 assert.match(js,/saved==='life-agent'&&url.hash==='#life-now-settings'/)
 assert.match(js,/autonomous===false\?'fs-integration-hero':'quick-overall-open'/)
 assert.match(js,/legacySettingsTarget==='life-now-settings'&&!tabAvailable\('life-agent',state\)/)
})

test('Go 只读提示按接入模式引导已完成配置的用户',async()=>{
 const {goManagementView}=await import('../lib/go-native-management.mjs')
 const view=(platform,welcomeCompleted=true)=>JSON.stringify(goManagementView(()=>({setup:{welcomeCompleted},capabilities:{ok:true,active:{platform,autonomous:true}}})))
 assert.match(view(true),/鱼鱼正在做 → 生活节奏与整体方案/)
 assert.match(view(false),/快速设置 → 选择整体生活方案/)
 assert.doesNotMatch(view(true,false),/升级后建议复查/)
})
