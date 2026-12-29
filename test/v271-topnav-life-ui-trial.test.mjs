import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join, dirname} from 'node:path';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const read=f=>readFileSync(join(root,f),'utf8');
const fullHtml=read('lib/management-console.html');
const html=fullHtml;
const js=read('lib/management-console.js');
const server=read('index.js');

test('顶部与左侧共用唯一真实导航节点，四组分类及页签 ID 保留',()=>{
  assert.match(html,/<nav id="management-nav" class="tabs" aria-label="管理分类">/);
  const start=html.indexOf('<nav id="management-nav" class="tabs" aria-label="管理分类">');
  const end=html.indexOf('</nav>',start);
  const tabs=html.slice(start,end);
  assert.equal((tabs.match(/class="tab-cluster"/g)||[]).length,4);
  for(const id of ['home','life-agent','life','relationships','personality','bili','social','comments','dm','dynamic','models','backup'])
    assert.match(tabs,new RegExp(`data-tab="${id}"`));
  assert.equal((html.match(/<nav id="management-nav"/g)||[]).length,1);
  assert.match(html,/id="management-drawer-trigger" aria-controls="management-nav"/);
  assert.doesNotMatch(html,/<aside class="sidebar"|class="mobile-nav"/);
});

test('角色来自本地素材，同源静态资源明确纳入首次设置访问路径',()=>{
  const image=readFileSync(join(root,'lib/assets/deepseek-girl-front.png'));
  assert.deepEqual(image.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));
  // Only the canonical shared stage, left navigation brand and onboarding illustration.
  const shared=fullHtml.match(/<div id="shared-life-banner"[^\r\n]+/)[0];
  assert.equal((shared.match(/src="\/api\/bili-duty\/life-character\.png"/g)||[]).length,1);
  const brand=fullHtml.match(/<div class="desk-brand"[^\r\n]+/)[0];
  assert.equal((brand.match(/src="\/api\/bili-duty\/life-character\.png"/g)||[]).length,1);
  const html=fullHtml.replace(shared,'').replace(brand,'');
  // Normal pages no longer embed their own mascot banners.
  assert.equal((html.match(/src="\/api\/bili-duty\/life-character\.png"/g)||[]).length,1);
  const tour=html.slice(html.indexOf('<aside id="setup-tour"'),html.indexOf('</aside>',html.indexOf('<aside id="setup-tour"')));
  assert.equal((tour.match(/src="\/api\/bili-duty\/life-character\.png"/g)||[]).length,1,'one remaining image belongs to the approved tutorial');
  assert.match(server,/path==='\/api\/bili-duty\/life-character\.png'/);
  assert.match(server,/join\(pluginDir,'lib','assets','deepseek-girl-front\.png'\)/);
  assert.match(server,/'content-type':'image\/png'/);
});

test('首进 Life 页面即读取时间线，展开和切换范围可再次加载',()=>{
  assert.doesNotMatch(js,/lifeNowTimelineDetails\?\.addEventListener\('toggle'/);
  assert.match(js,/reconcileVisibleLife/);
  assert.match(js,/tasks\.push\(loadLifeBehaviorTree\(\{background:true\},scope\),loadLifeNowTimeline\(\{background:true\},scope\)\)/);
  assert.match(js,/tasks\.push\(refreshVisibleLifeThoughts\(scope\)\)/);
  assert.match(js,/tab==='life-agent'\?loadLifeInnerThoughts:loadLifeAttention/);
  assert.match(js,/life-timeline-days'\)\.addEventListener\('change'/);
  assert.match(js,/时间线读取失败，将随行动树自动重试/);
  assert.match(js,/renderLifeTimeline=async\(\{background=false\}=\{\},pageScope=null\)=>/);
});

test('心情五条曲线和重置按钮作用于真正的 Life 页面，同时遵守低动态偏好',()=>{
  assert.match(html,/#panel-life-agent \.emotion-trend \.trend-line\{fill:none;stroke:var\(--trend-color/);
  assert.match(html,/#panel-life-agent button\.life-amber,#panel-life-agent #emotion-reset/);
  assert.match(html,/@media\(prefers-reduced-motion:reduce\)/);
  assert.match(html,/\.shared-life-banner img\{[^}]*object-fit:contain/);
});
