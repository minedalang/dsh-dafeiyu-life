import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');
const panel=(name)=>html.split(`<section id="panel-${name}"`)[1]?.split(/<section id="panel-[a-z-]+"/)[0]||'';

test('dev.15 家 / 人生记忆就地设置，B站各功能归同一领域，全部配置 ID 唯一',()=>{
  for(const name of ['home','life','bili','dynamic','social','models','comments','dm'])assert.match(html,new RegExp(`data-tab="${name}"`));
  const home=panel('home'),life=panel('life'),todos=panel('plans'),activity=panel('life-agent');
  assert.ok(!html.includes('id="panel-settings"'),'no separate plugin settings page');
  for(const id of ['main-session-id','main-session-save'])assert.ok(home.includes(`id="${id}"`),id);
  for(const id of ['home-overview-memory','home-overview-mood','home-overview-social'])assert.ok(!home.includes(`id="${id}"`),id);
  assert.doesNotMatch(js,/loadHomeOverview/);
  for(const id of ['main-memory-half-life','main-reflection-daily']){
    assert.ok(life.includes(`id="${id}"`),id);
    assert.ok(!home.includes(`id="${id}"`),`memory control ${id} was left in house`);
  }
  assert.ok(panel('models').includes('id="main-memory-semantic"'));assert.ok(!life.includes('id="main-memory-semantic"'));
  assert.ok(!life.includes('id="main-memory-enabled"'),'身份级记忆固定开启，不再暴露旧开关');
  for(const id of ['main-session-minutes','main-session-sync-save'])assert.ok(home.includes(`id="${id}"`),id);
  assert.ok(todos.includes('id="owner-todo-settings-save"'));
  assert.ok(!life.includes('id="owner-todo-settings-save"'));
  assert.match(life,/id="life-memory-settings" class="contextual-settings"/);
  assert.match(home,/id="home-sync-settings" class="contextual-settings"/);
  assert.match(todos,/id="settings-todo"/);
  for(const id of ['main-session-history','main-memory-list'])assert.ok(life.includes(`id="${id}"`),id);
  for(const id of ['emotion-current','life-timeline-list'])assert.ok(activity.includes(`id="${id}"`),id);
  assert.ok(todos.includes('id="owner-todo-list"'));
  assert.ok(!life.includes('id="owner-todo-list"'));
  assert.ok(!life.includes('id="emotion-current"'));
  assert.ok(!life.includes('id="life-timeline-list"'));
  const ids=[...html.matchAll(/\bid="([\w-]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length,'do not duplicate original DOM settings or access controls');
  assert.match(html,/tab-cluster-label">🏠 生活与成长/);
  assert.match(html,/tab-cluster-label">📺 B站生活/);
  assert.match(html,/tab-cluster-label">🎭 角色与系统/);
  assert.match(html,/tab-cluster-label">🗂️ 知识与维护/);
});

test('高风险权限移动到社交页但默认禁用且保存控件独立',()=>{
  const social=panel('social'),life=panel('life');
  for(const id of ['emotion-recall-enabled','emotion-recall-main','emotion-recall-dm','emotion-recall-save','owner-dm-agent-enabled','owner-comment-publish']){
    assert.ok(social.includes(`id="${id}"`),id);
    assert.ok(!life.includes(`id="${id}"`),`outbound capability ${id} remains in life view`);
  }
  for(const id of ['emotion-recall-enabled','emotion-recall-main','emotion-recall-dm'])assert.match(social,new RegExp(`id="${id}" type="checkbox"|type="checkbox" id="${id}"`));
  assert.match(js,/const loadSocial=async\(pageScope=null\)=>\{pageScope\?\.check\(\);await Promise\.all\(\[loadSocialFriends\(pageScope\),loadSocialIntents\(pageScope\),loadOwnerDmAgentSettings\(pageScope\),loadCommentSettings\(pageScope\),renderEmotion\(pageScope\)\]\)\}/);
  assert.match(js,/emotionRecallDmEnabled/);
  assert.match(js,/ownerCommentAgentEnabled/);
});

test('保存当前房间时不会越过页面边界覆盖同步频率；同步配置有独立保存',()=>{
  const homeSave=js.split("$('main-session-save').addEventListener('click'")[1].split("$('main-session-sync-save').addEventListener")[0];
  assert.match(homeSave,/mainSessionBridgeEnabled/);
  assert.doesNotMatch(homeSave,/mainSessionSyncMinutes|mainSessionDailyBatches|mainSessionBatchSize|mainSessionIncludeComments/);
  const syncSave=js.split("$('main-session-sync-save').addEventListener('click'")[1].split("$('main-session-test').addEventListener")[0];
  for(const field of ['mainSessionSyncMinutes','mainSessionDailyBatches','mainSessionBatchSize','mainSessionIncludeComments'])assert.ok(syncSave.includes(field),field);
  assert.doesNotMatch(syncSave,/mainSessionId|mainSessionBridgeEnabled|mainSessionAutoSync/);
  assert.doesNotMatch(js,/settings:loadPluginSettings/);
  assert.match(js,/home:loadHome/);
  assert.match(js,/['"]life-agent['"]:s=>Promise\.all/);
  assert.match(js,/life:loadLifeMemory/);
  assert.match(js,/home:loadHome/);
});

test('评论/私信提供记录、审批、规则分区；模型输入框只搬移不复制',()=>{
  const c=panel('comments'),dm=panel('dm');
  for(const id of ['comments-configuration','comments-records','comments-settings-save'])assert.ok(c.includes(`id="${id}"`),id);
  for(const id of ['dm-settings-section','dm-requests','dm-recent-conversations','dm-settings-save'])assert.ok(dm.includes(`id="${id}"`),id);
  assert.match(js,/for\(const id of \['main-memory-model-provider','main-memory-model-id','main-memory-model-effort'\]\)/);
  assert.match(html,/data-tab="diagnostics" aria-selected="false">🛠️ 开发者工具/);
});

test('系统状态与日志导出各自按需读取，控件不重复',()=>{
  for(const [tab,title,icon] of [['reports','系统状态','🩺'],['logs','日志导出页','📋']]){
    assert.match(html,new RegExp('data-tab="'+tab+'"[^>]*>'+icon+' '+title+'</button>'))
    assert.ok(panel(tab).includes('<h2>'+title+'</h2>'))
  }
  assert.ok(panel('reports').includes('id="plugin-refresh"'))
  for(const id of ['report-load','report-level','report-export-full']){
    assert.ok(panel('logs').includes(`id="${id}"`),id)
    assert.ok(!panel('reports').includes(`id="${id}"`),id)
  }
  assert.match(js,/reports:\(\)=>refreshPluginStatus\(\),logs:loadReport/)
  assert.match(js,/请检查「系统状态」/)
});

test('all first-level management routes have an icon and the memory title agrees with its route',()=>{
 const tabs=[...html.matchAll(/<button data-tab="([^"]+)"[^>]*>([^<]+)/g)]
 assert.equal(tabs.length,25)
 for(const [,tab,label] of tabs)assert.match(label,/^\p{Extended_Pictographic}/u,tab)
 assert.match(panel('life'),/<h2>鱼鱼的记忆<\/h2>/)
})
