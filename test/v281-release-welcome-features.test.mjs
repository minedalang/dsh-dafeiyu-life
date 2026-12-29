import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')

test('DSH 原生设置页展示真实 2.8.8 版本差异，保留长期核心能力与历史说明',()=>{
 const client=read('client.js'),start=client.indexOf('🐳 大肥鱼 · DSH 生活系统');assert.ok(start>0);
 const next=client.slice(start,client.indexOf("'data-bd-feature-panel':'core'",start));
 for(const phrase of ['自主想法、认知与技能学习','自主想法驱动行为','认知系统','自主技能学习（鱼鱼的技能）','完整的生活流图','梗知识库和表情包管理重构','记忆容量扩充','自主关注','仍待实机验收','自主技能学习默认关闭','预选取材来源和主会话权限','旧设置保留','可能计费','16,000','3,200','24 MiB'])assert.ok(next.includes(phrase),phrase);
 assert.match(next,/两种模式单独授权/);assert.doesNotMatch(next,/自主独处|经历影响未来/);assert.doesNotMatch(next,/替代内置浏览器接收/);
 assert.doesNotMatch(next,/2\.8\.4 Hotfix|2\.8\.3 版本亮点|100,000 Token/);assert.match(next,/暂缓插件主动压缩；DSH 自身策略不变/);
 const readme=read('README.md'),history=read('docs/近期版本新功能.md');
 assert.match(readme,/最近正式版：2\.8\.7/);assert.match(readme,/目标正式版：2\.8\.8/);assert.match(readme,/2\.8\.8：自主想法、认知与技能学习/);
 for(const term of ['2.8.6：记忆换芯','人生记忆换芯','情绪印记','主会话记忆接续','原生实时接收','WebSocket'])assert.ok(history.includes(term),term);
 assert.doesNotMatch(readme,/2\.8\.5 Hotfix|开发版预览/);assert.match(history,/2\.8\.5 Hotfix/);assert.match(history,/2\.8\.4 Hotfix/);assert.match(history,/2\.8\.3：从独立功能走向统一生活/);assert.match(history,/architecture\/assets\/283-perception-memory\.svg/);
 for(const file of ['286-memory-continuity','286-experience-social']){assert.ok(history.includes(file+'.svg'));const svg=read('docs/architecture/assets/'+file+'.svg');assert.match(svg,/<title /);assert.match(svg,/<desc /);assert.match(svg,/非实机截图/);assert.doesNotMatch(svg,/<script|<foreignObject|<image|(?:href=|xlink:href=)["']https?:\/\//);}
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


test('2.8.6 收口特性在首页、原生设置及发行资料一致，不承诺手机全链路已验',()=>{
  const docs=[read('README.md'),read('client.js'),read('docs/release/RELEASE_NOTES_v2.8.6.md')];
  for(const doc of docs.slice(1))for(const phrase of ['DSH Go','DSHA','Headless','原生 Android','梗图评论'])assert.ok(doc.includes(phrase),phrase);
  for(const phrase of ['DSH Go','DSHA','原生 Android','评论'])assert.ok(docs[0].includes(phrase),phrase)
  const notes=docs[2],guide=read('docs/release/2.8.6-user-upgrade-guide.md');
  for(const phrase of ['同源回环','DSHA 全链路','原生 Android','手机新配置','3200','PR #26','未知'])assert.ok(notes.includes(phrase),phrase);
  for(const phrase of ['双向切换图标','DSHA 本机引擎','手机连接远程 DSH','不以桌面全量代替移动端通过'])assert.ok(guide.includes(phrase),phrase);
  assert.match(notes,/实际渠道发布时间以发布结果为准/);assert.match(read('docs/release/2.8.6-release-checklist.md'),/^\*\*状态：releaseReady:(?:false|true)。\*\*$/m);
});

test('target-version homepage explains the strategic shift, existing skills and capacity without claiming host acceptance',()=>{
 const readme=read('README.md'),notes=read('docs/release/RELEASE_NOTES_v2.8.8.md'),guide=read('docs/release/2.8.7-user-upgrade-guide.md')
 for(const doc of [readme,notes,guide]){
  assert.match(doc,/3,200/);assert.match(doc,/16,000/);assert.match(doc,/24 MiB/)
  assert.match(doc,/跨日|跨次/);assert.match(doc,/待验收|待验证|需要宿主验证/)
 }
 assert.match(readme,/## 🌊 大肥鱼的新方向\s+> B站收紧了对大肥鱼账号评论的管控/)
 assert.doesNotMatch(readme,/作者动态|HarmonyOS 7|WebGL|\d+\.\d+\.\d+-dev\./)
 for(const term of ['只使用 DSH 本地生活','鱼鱼的技能','生活流','鱼鱼的认知','表达素材库','独立程序','普通生活预约'])assert.ok(readme.includes(term),term)
 for(const doc of [readme,notes,read('client.js'),read('docs/近期版本新功能.md'),read('docs/release/2.8.8-user-upgrade-guide.md')]){
   assert.match(doc,/移动端 UI 重做/);assert.match(doc,/DSHM 鸿蒙客户端/);assert.match(doc,/签名设备.*待/)
 }
 assert.match(notes,/## 本版剩余工作/);assert.match(notes,/多项目作品管理、主人学习材料和反馈、专业工具实操/)
 const checklist=read('docs/release/2.8.7-release-checklist.md')
 if(JSON.parse(read('package.json')).version.includes('-'))assert.match(readme,/目标正式版：2\.8\.8（开发中，尚未发行签认）/)
})


test('2.8.8 six release highlights are ordered consistently, without inventing standalone skill pages',()=>{
 const labels=['自主想法驱动行为','认知系统','自主技能学习','完整的生活流图','梗知识库和表情包管理重构','记忆容量扩充'];
 const readme=read('README.md'),client=read('client.js'),notes=read('docs/release/RELEASE_NOTES_v2.8.8.md'),guide=read('docs/release/2.8.7-user-upgrade-guide.md'),changelog=read('CHANGELOG.md');
 const sections=[readme.slice(readme.indexOf('## 🆕 2.8.8：'),readme.indexOf('## 💬 主 Session')),client.slice(client.indexOf("'data-bd-281-intro':''",client.indexOf("'data-bd-feature-panel':'release'")),client.indexOf("'data-bd-feature-panel':'core'")),notes,guide.slice(0,guide.indexOf('## dev.27')),changelog.slice(0,changelog.indexOf('**想法与学习**'))];
 for(const section of sections){let after=-1;for(const label of labels){const at=section.indexOf(label,after+1);assert.ok(at>after,label);after=at;}assert.doesNotMatch(section,/自主独处|经历影响未来/);}
 assert.match(readme,/\[2\.8\.8 新功能\]\(#-288自主想法认知与技能学习\)/);
 assert.doesNotMatch(sections[0],/到「历程」|到「学习记录与档案」|学习与取材指南|完整停机快照/);
 assert.match(guide,/已有课题并选中后才出现/);
 assert.match(read('lib/management-console.js'),/\['progress','学习进展'\]/);
 assert.match(sections[0],/不会自动公开/);assert.match(notes,/模型与联网可能计费/);
});
