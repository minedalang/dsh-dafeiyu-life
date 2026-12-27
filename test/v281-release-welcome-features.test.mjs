import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')

test('DSH 原生设置页保留 2.8.6 核心能力，首页展示当前正式版与历史说明',()=>{
 const client=read('client.js'),start=client.indexOf('🐳 大肥鱼 · DSH 生活系统');assert.ok(start>0);
 const next=client.slice(start,client.indexOf("'data-bd-feature-panel':'core'",start));
 for(const phrase of ['记忆换芯，生活接续，运行减负','人生记忆换芯','情绪印记','主会话记忆接续','延续自己的兴趣','经历成为聊天话题','原生实时接收','仍待实机验收','记忆容量暂不变'])assert.ok(next.includes(phrase),phrase);
 assert.match(next,/原生实时接收：新增 WebSocket 消息提醒/);assert.doesNotMatch(next,/替代内置浏览器接收/);
 assert.doesNotMatch(next,/2\.8\.4 Hotfix|2\.8\.3 版本亮点|100,000 Token/);assert.match(next,/暂缓插件主动压缩；DSH 自身策略不变/);
 const readme=read('README.md'),history=read('docs/近期版本新功能.md');
 const version=JSON.parse(read('package.json')).version;
 const released=readme.match(/最近正式版：(\d+\.\d+\.\d+)/)?.[1];assert.ok(released,'README must identify a formal release');
 if(!version.includes('-'))assert.equal(released,version,'formal source and README version must agree');
 const hotfix=readme.includes('## 🆕 2.8.7：')?readme:history;
 assert.match(hotfix,/2\.8\.7：业务备份热修/);assert.match(hotfix,/主会话情绪记录导致手动或每日业务备份失败/);
 assert.match(hotfix,/release\/2\.8\.7-user-upgrade-guide\.md/);
 assert.match(history,/2\.8\.6：记忆换芯/);assert.doesNotMatch(readme,/^## 🆕 2\.8\.6(?:：|\s)/m);
 assert.doesNotMatch(readme,/2\.8\.5 Hotfix|开发版预览/);assert.match(history,/2\.8\.5 Hotfix/);assert.match(history,/2\.8\.4 Hotfix/);assert.match(history,/2\.8\.3：从独立功能走向统一生活/);assert.match(history,/architecture\/assets\/283-perception-memory\.svg/);
 for(const file of ['286-memory-continuity','286-emotion-imprint','286-experience-social']){assert.ok(history.includes(file+'.svg'));const svg=read('docs/architecture/assets/'+file+'.svg');assert.match(svg,/<title /);assert.match(svg,/<desc /);assert.match(svg,file==='286-emotion-imprint'?/非实测曲线/:/非实机截图/);assert.doesNotMatch(svg,/<script|<foreignObject|<image|(?:href=|xlink:href=)["']https?:\/\//);}
 assert.match(client,/大肥鱼的核心能力/);assert.match(client,/首次使用：点击打开管理中心/);assert.match(readme,/先看全貌，再看细节/);assert.match(readme,/看过哪些画面，有时间和记录可查/);
});

test('管理中心不再出现重复 2.8.2 宣传弹窗，快速设置入口和视觉引导保留',()=>{
  const html=read('lib/management-console.html'),ui=read('lib/management-console.js')
  assert.doesNotMatch(html,/release-281-dialog|release-281-feature|release-281-top|release-281-actions/)
  assert.doesNotMatch(ui,/release281|release-281|intro-dismissed|showRelease281IfNeeded/)
  assert.match(html,/id="fs-vision-guide"/)
  assert.match(html,/id="fs-wizard-video"/)
  assert.match(html,/配置视频感知与语音/)
  // The informational update notice cannot force an already-unlocked owner
  // back through first installation; real verification failures remain separate.
  assert.match(ui,/const needsSetup=\(state\.welcomeCompleted\?\?state\.completed\)!==true/)
  assert.match(ui,/const needsRepair=unlocked&&!ready/)
  assert.match(ui,/const mustReview=state\.guideRequired===true&&!mobileViewOnly/)
  assert.match(ui,/switchTab\(mustReview\|\|!capabilitiesReady\(state\)\?'firststart':initialTab&&tabAvailable\(initialTab,state\)\?initialTab:platformEnabled\(state\)&&\(needsSetup\|\|!platformUIReady\(state\)\)\?'firststart':tabAvailable\('life-agent',state\)\?'life-agent':'home'\)/)
  assert.match(ui,/if\(state\.guideRequired===false\)\{rememberWizard\(''\);setOverallDraft\(null\);wizardPaused=true;\}\s*renderFirstStart\(state\)/)
  assert.match(ui,/if\(!state\.welcomeSeen&&state\.guideRequired!==false\)await request\('\/onboarding\/welcome'/)
})

test('删弹窗不影响设置授权、手机只读与首次配置确认',()=>{
  const ui=read('lib/management-console.js'),html=read('lib/management-console.html')
  assert.match(ui,/const mobileReadOnlySelector=/)
  assert.doesNotMatch(ui,/mobileReadOnlySelector='[^']*,\s*'/)
  assert.match(ui,/quickSetupSeen/)
  assert.match(ui,/renderFirstStart/)
  assert.match(html,/id="fs-vision-guide"/)
  assert.match(html,/id="fs-headless-state"/)
  assert.match(html,/id="models-vision-enabled"/)
  assert.match(html,/id="action-confirm-dialog"/)
})


test('2.8.6 收口特性在历史页、原生设置及发行资料一致，不承诺手机全链路已验',()=>{
  const docs=[read('docs/近期版本新功能.md'),read('client.js'),read('docs/release/RELEASE_NOTES_v2.8.6.md')];
  for(const doc of docs)for(const phrase of ['DSH Go','DSHA','Headless','原生 Android','梗图评论'])assert.ok(doc.includes(phrase),phrase);
  const notes=docs[2],guide=read('docs/release/2.8.6-user-upgrade-guide.md');
  for(const phrase of ['同源回环','DSHA 全链路','原生 Android','手机新配置','3200','PR #26','未知'])assert.ok(notes.includes(phrase),phrase);
  for(const phrase of ['双向切换图标','DSHA 本机引擎','手机连接远程 DSH','不以桌面全量代替移动端通过'])assert.ok(guide.includes(phrase),phrase);
  assert.match(notes,/实际渠道发布时间以发布结果为准/);assert.match(read('docs/release/2.8.6-release-checklist.md'),/^\*\*状态：releaseReady:(?:false|true)。\*\*$/m);
});
