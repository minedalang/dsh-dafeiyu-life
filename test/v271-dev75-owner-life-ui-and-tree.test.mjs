import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const planner=readFileSync(new URL('../lib/autonomous-planner.mjs',import.meta.url),'utf8')
const once=id=>assert.equal((html.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,`single ${id}`)
const within=(panel,id)=>{
  const a=html.indexOf(`<section id="panel-${panel}"`),b=html.indexOf('<section id="panel-',a+1)
  assert.ok(a>=0&&b>a,`panel ${panel}`)
  assert.ok(html.slice(a,b).includes(`id="${id}"`),`${id} located in ${panel}`)
}
test('life plans retain real todo/source tools without the obsolete duplicate flow',()=>{
  for(const id of ['panel-plans','life-plan-hub-grid','life-plan-admin','life-todo-section','owner-todo-list','life-opportunities-section'])once(id)
  for(const id of ['life-todo-section','life-opportunities-section'])within('plans',id)
  assert.doesNotMatch(html,/class="life-source-flow"/)
  assert.match(html,/data-life-plan-tool="todo"/)
  assert.match(html,/data-life-plan-tool="source"/)
  assert.match(js,/showLifePlanTool/)
  assert.match(js,/if\(tab==='todos'\)tab='plans'/)
  assert.match(js,/plans:s=>localPlansAvailable\(onboarding\)\?loadLocalLifePlans\(undefined,s\):Promise\.all\(\[loadOwnerTodos\(undefined,s\),loadLifeOpportunities\(undefined,s\),renderInterests\(s\),refreshVisibleLifeThoughts\(s\)\]\)/)
})
test('life timeline is contained in behavior map and pace remains collapsed by default',()=>{
  once('life-now-settings');once('life-timeline-section');once('life-behavior-tree')
  assert.ok(html.indexOf('id="life-behavior-tree"')<html.indexOf('id="life-timeline-list"'))
  assert.ok(html.indexOf('id="life-timeline-list"')<html.indexOf('id="life-now-recent"'))
  assert.match(html, /class="life-now-timeline life-behavior-timeline"/)
  assert.match(html,/<details id="life-now-settings" class="life-now-settings">/)
})
test('behavior map follows real read-only decision traces, not a fake autoplay or write action',()=>{
  assert.match(js,/const loadLifeBehaviorTree=async\(\{background=false\}=\{\},pageScope=null\)=>/)
  const start=js.indexOf('const loadLifeBehaviorTree=async({background=false}={},pageScope=null)=>')
  const end=js.indexOf("const loadLifeDecisionTraces=",start)
  const segment=js.slice(start,end)
  assert.match(segment,/request\('\/life-agent\/decision-traces',undefined,\{background,pageScope\}\)/)
  assert.match(segment,/type==='execution-plan'/)
  assert.match(segment,/type==='execution-result'/)
  assert.match(segment,/life-tree-edge/)
  assert.doesNotMatch(segment,/request\('\/(?:bili|comment|dm|life-agent\/wake)'\s*,\s*\{/)
  assert.match(html,/prefers-reduced-motion:reduce/)
})
test('tree shows genuinely wired Life branches and clearly distinguishes professional actions',()=>{
  for(const action of ['execute_read','inspect_exploration','inspect_creator_space','inspect_public_person','browse_home','consider_social','reflect','reach_out_friend']){
    assert.ok(planner.includes(`'${action}'`),`supported by planner: ${action}`)
    assert.ok(js.includes(`'${action}'`),`shown in map: ${action}`)
  }
  // dev150 removes the explanatory paragraph, not the actual professional branch or execution boundary.
  assert.doesNotMatch(html,/行为树展示的是源码支持的动作类别/);assert.match(js,/title:'专业协助',ids:\['use_capability'\]/);assert.match(html,/专业执行和回执/)
})
test('Headless explicit verification path is separate from preview-then-confirm sync',()=>{
  assert.match(js,/同步全部模型到 Headless →/)
  const source=js.slice(js.indexOf('  const renderHeadlessBoard='),js.indexOf('    if(!targets.length)',js.indexOf('  const renderHeadlessBoard=')))
  assert.equal((source.match(/syncHeadlessProvider\(p\)/g)||[]).length,1,'only one Provider sync entry')
  assert.ok(source.indexOf('card.appendChild(providerActions)')<source.indexOf('for(const model of p.models)'), 'sync belongs above model rows')
  assert.doesNotMatch(source,/同步此 Provider →/)
  assert.match(source,/已同步':detail.headless\?'后台配置不同 · 需要重新同步':'此模型尚未同步/)
  assert.match(js,/包括此前取消同步的来源模型/)
  assert.match(html,/同步成功 ≠ 验证成功/)
  assert.match(html,/id="headless-target-list"/)
  assert.match(js,/request\('\/headless-model\/preview'/)
  assert.match(js,/request\('\/headless-model\/sync'/)
  assert.match(js,/request\('\/headless-model\/verify'/)
  assert.match(js,/request\('\/headless-model\/capabilities-preview'/)
  assert.match(js,/request\('\/headless-model\/capabilities'/)
})
test('owner friendly DM and memories do not expose raw errors by default',()=>{
  assert.match(html,/聊天内容的保留与清理/)
  assert.match(js,/最近一次连接有异常，详情请打开「开发者工具」/)
  assert.match(js,/过期内容可清理/)
  assert.match(html,/id="memory-now-title">此刻还记得的事/)
  assert.match(html,/根据真实入选视频积累/)
})


test('shared observation history is separate from independent selection curiosity and accepted todos',()=>{
 const segment=js.slice(js.indexOf('const renderUnifiedLifePlans='),js.indexOf('const renderUnifiedLifePlans=')+6500)
 assert.match(segment,/selection-curiosity.*public-person-observation.*cue/)
 assert.match(segment,/来自自主选片或观察的好奇线索/)
 assert.match(segment,/sharedBiliLinksHistory/)
 assert.match(segment,/已复用核验画面.*已观察采样画面.*部分视觉观察.*已读取字幕或转写/)
 assert.match(segment,/不代表完整播放/)
 assert.match(segment,/不会自动生成补看任务/)
})
