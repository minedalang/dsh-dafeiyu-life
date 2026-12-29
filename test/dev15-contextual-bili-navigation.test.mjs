import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const section=(name)=>html.split(`<section id="panel-${name}"`)[1]?.split(/<section id="panel-[a-z-]+"/)[0]||''

test('B站生活是导航分组，视频探索、好友、评论、私信和动态创作在同一组',()=>{
 const group=html.match(/<div class="tab-cluster"><span class="tab-cluster-label">📺 B站生活<\/span>(.*?)<\/div>/s)?.[1]||''
 for(const tab of ['bili','social','comments','dm','dynamic'])assert.match(group,new RegExp(`data-tab="${tab}"`))
 assert.match(group,/data-tab="bili"[^>]*>🎬 视频探索/)
 assert.match(section('bili'),/视频探索与自主行动/)
 assert.doesNotMatch(html,/data-tab="settings"/)
})

test('人生记忆、主 Session 同步、回访设置分别归属记忆、接入和想法页，配置键不复制',()=>{
 const life=section('life'),home=section('home'),todos=section('plans')
 for(const id of ['life-memory-settings','main-memory-save'])assert.ok(life.includes(`id="${id}"`),id)
 assert.ok(section('models').includes('id="main-memory-semantic"'));assert.ok(!life.includes('id="main-memory-semantic"'));
 for(const id of ['settings-todo','owner-todo-settings-save']){assert.ok(todos.includes(`id="${id}"`),id);assert.ok(!life.includes(`id="${id}"`),id);assert.ok(!section('life-agent').includes(`id="${id}"`),id)}
 for(const id of ['home-sync-settings','settings-sync','main-session-sync-save','main-session-id'])assert.ok(home.includes(`id="${id}"`),id)
 assert.ok(life.indexOf('id="life-memory-settings"')<life.indexOf('一段经历，怎样变成鱼鱼的记忆？'))
 assert.match(js,/if\(saved==='settings'\)/,'旧版设置页书签应可兼容跳转');assert.match(js,/if\(tab==='todos'\)tab='plans'/)
 for(const id of ['main-memory-semantic','main-session-sync-save','owner-todo-settings-save','bili-daily-draft']){
  assert.equal((html.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,id)
 }
})

test('动态参数属于动态创作页且单独保存，不被视频探索的保存覆盖',()=>{
 const video=section('bili'),dynamic=section('dynamic')
 for(const id of ['bili-daily-enabled','bili-daily-draft','bili-sync-comment','bili-dynamic-save']){
  assert.ok(dynamic.includes(`id="${id}"`),id)
  assert.ok(!video.includes(`id="${id}"`),`should not be in video: ${id}`)
 }
 assert.match(dynamic,/id="dynamic-publishing-settings" class="contextual-settings"/)
 assert.match(video,/id="bili-video-advanced" class="contextual-settings"/)
 const videoFields=js.split('const biliFields=[')[1].split('const biliDynamicFields=[')[0]
 const dynamicFields=js.split('const biliDynamicFields=[')[1].split('const loadBili=')[0]
 for(const name of ['commentSyncDynamic','dailyDynamicEnabled','dailyDynamicDraftOnly']){
  assert.ok(!videoFields.includes(name),`video settings should not save ${name}`)
  assert.ok(dynamicFields.includes(name))
 }
 assert.match(js,/\$\('bili-dynamic-save'\)\.addEventListener/)
 assert.match(js,/await loadDynamicConfig\(\)/)
})
