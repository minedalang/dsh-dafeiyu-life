import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const readme=readFileSync(new URL('../README.md',import.meta.url),'utf8')
const workflow=readFileSync(new URL('../docs/development-workflow.md',import.meta.url),'utf8')
const interaction=readFileSync(new URL('../docs/architecture/interaction-permission-contract.md',import.meta.url),'utf8')
const releasedVersion=readme.match(/最近正式版：(\d+\.\d+\.\d+)/)?.[1]
const targetVersion=readme.match(/目标正式版：(\d+\.\d+\.\d+)/)?.[1]||releasedVersion
const releaseHeading=readme.split(/\r?\n/).find(line=>line.startsWith('## 🆕 '+targetVersion))

test('README is a complete user homepage, not just this release changelog',()=>{
  const headings=['## ✨ 鱼鱼能做什么',releaseHeading,'## 🚀 开始使用','## 🔒 让自由有边界','## 🌱 未来规划：让生活更有故事','## ❤️ 致谢']
  let prev=-1
  for(const heading of headings){const index=readme.indexOf(heading);assert.ok(index>prev,`${heading} is missing or out of order`);prev=index}
  const history=readFileSync(new URL('../docs/近期版本新功能.md',import.meta.url),'utf8');
  assert.match(readme,/近期版本新功能/);assert.doesNotMatch(readme,/^## 🆕 2\.8\.2 /m);assert.ok(history.includes('## 🆕 2.8.2 视频感知体验优化'));assert.match(history,/video-perception-current\.svg/);
  assert.equal(readme.slice(readme.indexOf(headings[4])).match(/^## /gm).length,2,'future roadmap must be the final section immediately before acknowledgements')
  assert.ok(releasedVersion && releaseHeading,'published version and its feature section must exist');
  const anchor=releaseHeading.slice(3).toLowerCase().replace(/[^\p{L}\p{N} _-]/gu,'').replaceAll(' ','-');
  assert.ok(readme.includes('](#'+anchor+')'),'release navigation must link to the actual heading');
  for(const feature of ['Life','B站','私信','评论','人物关系','记忆','兴趣','情绪','主 Session','三维神经回忆场','快速设置','DSHMarket','MIT','GitHub Issues'])
    assert.ok(readme.includes(feature),`User-facing capability or entrypoint missing: ${feature}`)
  // Official-version source is not proof that every channel has completed distribution.
  assert.ok(readme.includes('最近正式版：'+releasedVersion),
    'README identifies the latest published release independently of a development build')
  assert.ok(readme.includes('docs/release/RELEASE_NOTES_v'+targetVersion+'.md'))
  if(targetVersion!==releasedVersion)assert.match(readme,/目标正式版：[^\n]+尚未发行签认/)
  assert.doesNotMatch(readme,/当前源码：.*仍是测试版本|2\.8\.2 开发预览/)
  assert.match(readme,/以 GitHub Release、npm 和 DSHMarket 的实际版本为准/,
    'verify actual channel availability independently of source version')
})

test('AGENTS retains mandatory user README editorial rule',()=>{
  assert.match(workflow,/README 用户首页长期规范/)
  assert.match(workflow,/长期特色功能/)
  assert.match(workflow,/未来规划须固定在致谢正上方/)
  assert.match(workflow,/README 的读者是安装与使用大肥鱼的人/)
  assert.match(interaction,/DSH 原生 `\/fishforce` 强制模式/)
  assert.match(interaction,/不调用 Life 接受\/拒绝\/延期意愿投票/)
  assert.match(interaction,/旧 `\/fiat`、`\/work` 命令和 `work:` 文本前缀退役/)
})


test('2.8.3 user-facing feature introduction is honest and uses a self-contained SVG',()=>{
 if(targetVersion!=='2.8.3')return;
 const title='## 🆕 2.8.3：从独立功能走向统一生活';assert.ok(readme.indexOf(title)>readme.indexOf('## ✨ 鱼鱼能做什么'));assert.ok(readme.indexOf(title)<readme.indexOf('## 🚀 开始使用'));
 assert.match(readme,/\[🆕 2\.8\.3 版本亮点\]\(#-283从独立功能走向统一生活\)/);for(const feature of ['神经回忆场升级','看得见的视频感知','深浅双层记忆','更自然的联想回忆','分层存储与自动备份'])assert.ok(readme.includes(feature),feature);
 assert.match(readme,/聊天时也可以按意愿补看尚未看清的公开视频片段；跨聊天场景的完整体验仍待实机验收/);assert.ok(readme.length<12000, 'README remains concise while showing real user-facing dialogue examples');
 const willStart=readme.indexOf('### 💬 主 Session：直接聊天，也能一起做事');
 const willEnd=readme.indexOf('在「鱼鱼正在做」查看观察回放',willStart);
 assert.ok(willStart>readme.indexOf('## 🆕 2.8.3：从独立功能走向统一生活')&&willEnd>willStart,'Main Session examples belong to the current feature section');
 const will=readme.slice(willStart,willEnd);
 for(const phrase of ['暂时不重发这张图','暂时不继续补看','不把私下聊天带到公开评论里','真实绑定的主 Session','/fishforce','B站私信、评论、动态里的 `/fishforce` 只是普通文字','不含敏感信息的运行情况'])assert.ok(will.includes(phrase),`Main Session will/receipt boundary missing: ${phrase}`);
 assert.match(will,/不自动扩大任务权限|不是万能授权/,'/fishforce must not be presented as blanket permission');
 assert.match(readme,/不宣称真实意识/,'role autonomy must not be framed as literal consciousness')
 assert.match(will,/不再单独决定是否接受、拒绝或延期/,'/fishforce must be documented as force execution')
 assert.doesNotMatch(will,/`\/fiat`|`\/work`|`work:`/);
 assert.match(workflow,/最近已发布正式版为比较基线/)
 assert.match(will,/复杂任务可以先查公开资料，再决定是否读取私人素材或对外发布/,'ordinary mode must use progressive intention decisions');
 const largeTask=will.slice(will.indexOf('目前适合先尝试小任务'));
 assert.ok(largeTask.startsWith('目前适合先尝试小任务'));
 assert.match(largeTask,/长期学习和创作留待规划中的 2\.9\.x 自主技能学习/);
 assert.match(readme,/「鱼鱼的技能」可以保存学习方法、练习记录、复盘和可选产物/);
 assert.match(readme,/不是固定回复模板/);
 const guide=readFileSync(new URL('../docs/release/2.8.3-user-upgrade-guide.md',import.meta.url),'utf8');
 assert.match(readme,/\[离线救援操作步骤\]\(docs\/release\/2\.8\.3-user-upgrade-guide\.md#离线救援操作步骤\)/);
 assert.match(guide,/## 离线救援操作步骤[\s\S]*?bili-duty\.portable-disaster-status\.html[\s\S]*?完全退出 DSH[\s\S]*?bili-duty\.portable-disaster-rollback\.cmd/);
 const svg=readFileSync(new URL('../docs/architecture/assets/283-perception-memory.svg',import.meta.url),'utf8');assert.match(svg,/<svg[^>]+viewBox=/);assert.match(svg,/<title /);assert.match(svg,/<desc /);assert.match(svg,/非实机截图/);assert.doesNotMatch(svg,/<script|<foreignObject|<image|(?:href=|xlink:href=)["']https?:\/\//);
})


test('four-core product illustration is local and separates concrete work from unverified skill growth',()=>{
 const name='docs/architecture/assets/287-four-cores.svg'
 assert.ok(readme.includes(']('+name+')'))
 const svg=readFileSync(new URL('../'+name,import.meta.url),'utf8')
 assert.match(svg,/<svg[^>]+viewBox=/);assert.match(svg,/自主学习/);assert.doesNotMatch(svg,/文字与画布分别开启/);assert.match(svg,/非实机截图/)
 assert.doesNotMatch(svg,/<script|<foreignObject|<image|(?:href=|xlink:href=)["']https?:\/\//)
 assert.match(readme,/「鱼鱼的技能」可以保存学习方法、练习记录、复盘和可选产物/)
})


test('next-version direction opens the future roadmap without a separate section or navigation',()=>{
  const heading='## 🌱 未来规划：让生活更有故事';
  const start=readme.indexOf(heading),end=readme.indexOf('## ❤️ 致谢');
  assert.ok(start>=0&&end>start);
  const roadmap=readme.slice(start+heading.length,end).trimStart();
  assert.match(roadmap,/^\*\*下一版本 /);
  assert.doesNotMatch(readme,/^## .*下一版本预告|\]\(#[^)]*下一版本预告/m);
  assert.ok(readme.includes('](#-未来规划让生活更有故事)'));
  assert.match(workflow,/下一版本方向.*未来规划开篇/);
  assert.match(workflow,/不另设独立预告章节或顶部导航入口/);
  assert.match(roadmap,/以实际验收为准/);
  assert.match(roadmap,/下下个正式版本.*肥鱼可视化试用/)
  assert.doesNotMatch(roadmap,/下一版本 .*自主人格成长/)
  assert.match(readme,/成长性人格.*2\.8\.7 不新增/)
})

test('用户首页先给市场入口，成长与技能学习不限定媒介或公开产出',()=>{
 const intro=readme.split('## ✨')[0]
 assert.match(intro,/DSHMarket 插件市场.*dsh-dafeiyu-life/)
 assert.match(intro,/自主技能学习.*角色认知系统/)
 assert.doesNotMatch(intro,/草图|画家/)
 assert.match(readme,/任何感兴趣的技能/);assert.match(readme,/不会自动公开作品/)
 const growth=readFileSync(new URL('../docs/architecture/assets/287-four-cores.svg',import.meta.url),'utf8')
 for(const term of ['记忆','成长性人格','自主技能学习'])assert.ok(growth.includes(term))
 assert.match(readme,/B站学学怎么手绘一个奶蛙/);assert.doesNotMatch(readme,/骰子|life-learning-workbench-plan/);assert.match(readme.split('## 🌱 未来规划')[1],/DSH Skill/)
})
