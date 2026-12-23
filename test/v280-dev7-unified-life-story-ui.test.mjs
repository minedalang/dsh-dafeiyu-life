import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const count=id=>(html.match(new RegExp('id="'+id+'"','g'))||[]).length
const panel=html.slice(html.indexOf('<section id="panel-life-agent"'),html.indexOf('<section id="panel-plans"'))
const plans=html.slice(html.indexOf('<section id="panel-plans"'),html.indexOf('</section>',html.indexOf('<section id="panel-plans"')))

test('action tree and mood share one row with real chronology below',()=>{
  const card=panel.slice(panel.indexOf('<section class="life-behavior-card"'),panel.indexOf('<div id="life-now-recent"'))
  assert.match(panel,/class="life-ocean-grid"/)
  assert.ok(panel.indexOf('id="life-behavior-tree"')<panel.indexOf('id="emotion-current"'))
  assert.ok(panel.indexOf('id="emotion-current"')<panel.indexOf('id="life-timeline-list"'))
  assert.match(card,/id="life-behavior-tree"/)
  assert.match(card,/class="life-now-timeline life-behavior-timeline"/)
  assert.match(card,/id="life-timeline-list"/)
  assert.ok(card.indexOf('id="life-behavior-tree"')<card.indexOf('id="life-timeline-list"'))
  assert.ok(panel.indexOf('id="life-timeline-list"')<panel.indexOf('id="life-now-recent"'))
  assert.equal(count('life-timeline-list'),1)
  assert.equal(count('life-timeline-days'),1)
  assert.equal(count('life-timeline-refresh'),0)
  assert.equal(count('life-behavior-refresh'),0)
  assert.equal(count('life-behavior-tree'),1)
  assert.equal((panel.match(/class="life-now-timeline/g)||[]).length,1)
})

test('timeline and tree share one reconciliation path using existing read-only business endpoint and SSE',()=>{
  assert.match(js,/request\('\/life-timeline\?days='/)
  assert.match(js,/\$\('life-timeline-days'\)\.addEventListener\('change'/)
  assert.match(js,/tasks\.push\(reconcileVisibleLife\(scope\),loadLifeVideoGallery\(\{background:true\},scope\)\)/)
  assert.match(js,/const loadLifeNowTimeline=\(\{background=false\}=\{\},pageScope=null\)=>/)
  assert.match(js,/EventSource/)
  assert.doesNotMatch(panel,/href="#life-timeline-section"/,'用户要求删除重复的标题与时间线跳转')
  assert.match(js,/setInterval\(\(\)=>\{if\(!navigationScope\?\.loading\)void reconcileVisibleLife\(\);void refreshPluginStatus\(\{background:true\}\);if\(active==='backup'&&!document\.hidden\)void pollStorageCancellation\(\)\},4000\)/)
})

test('life records are parallel, compact selectable categories, not a funnel',()=>{
  assert.match(plans,/class="life-plan-overview" role="group"/)
  assert.doesNotMatch(plans,/<svg class="life-plan-flow-svg"/)
  assert.doesNotMatch(plans,/0[123] · (生活线索|生活契机|已接待办)/)
  for(const kind of ['thought','intention','materials','todo']){
    assert.match(plans,new RegExp('data-life-plan-overview="'+kind+'"[^>]*aria-controls="life-plan-hub-grid"'))
    assert.match(plans,new RegExp('data-life-plan-filter="'+kind+'"'))
  }
  for(const text of ['从已有经历中','已经明确接下','彼此独立、可以并存'])
    assert.match(plans,new RegExp(text))
  assert.doesNotMatch(plans,/life-plan-overview-origin/, '卡片不再重复展示过长的来源解释')
  assert.match(html,/#panel-plans \.life-plan-overview-card::before\{display:none!important\}/)
  assert.match(html,/#panel-plans \.life-plan-overview-card\{min-height:0/)

  for(const id of ['life-flow-thoughts','life-flow-intentions','life-flow-materials','life-flow-todos'])assert.equal(count(id),1)
  assert.match(js,/button\.dataset\.lifePlanOverview/)
  assert.match(js,/life-flow-intentions',available,current\.filter/);assert.match(js,/life-flow-materials',available,items\.filter\(material\)/)
  assert.match(html,/#panel-plans \.life-plan-overview-card\[aria-pressed="true"\]/)
  assert.match(html,/@media\(prefers-reduced-motion:reduce\)/)
})

test('action tree evidence follows a progressive route with live stage merged into one place',()=>{
  assert.match(js,/const activeActionKey=focusedAction/)
  assert.match(js,/edge\.getTotalLength/)
  assert.match(js,/--life-edge-delay/)
  assert.match(js,/class:'life-tree-active-branch'/)
  assert.match(js,/class:'life-tree-active-leaf'/)
  assert.match(js,/retiringAction\.classList\.add\('is-leaving'\)/)
  assert.match(js,/life-tree-video-target'\)\?\.dataset\.galleryId/)
  assert.doesNotMatch(panel,/id="life-timeline-live-activity"/)
  assert.doesNotMatch(panel,/id="life-release-evidence-section"/)
  assert.match(panel,/id="life-video-attempt-panel"[^>]+hidden/)
  assert.match(html,/@keyframes life-edge-grow/)
})

test('existing timeline cards retain identity and animate reordering while memory nodes appear in evidence-backed batches',()=>{
  assert.match(js,/oldRects=new Map\(/)
  assert.match(js,/card\.animate\(\[\{transform:/)
  assert.match(js,/priorNodes=new Map/)
  assert.match(js,/target\.insertBefore\(el,cursor\)/)
  assert.match(js,/if\(!retained\.has\(el\)\)el\.remove\(\)/)
  assert.match(js,/galleryForTimelineButton\(open\)/)
  assert.match(js,/neuralStarBirths=new Map\(\)/)
  assert.match(js,/neuralCanvasStarStart=performance\.now\(\)/)
  assert.match(js,/age<1800/)
  assert.match(js,/neural-star-bloom|is-appearing/)
  assert.match(html,/@keyframes neural-star-bloom/)
  assert.match(html,/<details class="neural-guidance">/)
  assert.match(html,/@media\(prefers-reduced-motion:reduce\)/)
})


test('background read is quiet, foreground and writes still show communication state',async()=>{
  const body=js.slice(js.indexOf('  const request=async'),js.indexOf('  // A save assistant'));
  const indicator={hidden:true};let resolveFetch;
  const ctx=vm.createContext({$ :()=>indicator,pendingRequests:0,saveWriteCount:0,guidePreview:false,mobileViewOnly:false,API:'',setTimeout,clearTimeout,AbortController,fetch:()=>new Promise(r=>{resolveFetch=r})});
  vm.runInContext(body+'\n globalThis.req=request;',ctx);
  const finish=()=>resolveFetch({ok:true,status:200,json:async()=>({ok:true})});
  let p=ctx.req('/live-activity',undefined,{background:true});assert.equal(indicator.hidden,true);finish();await p;
  p=ctx.req('/live-activity');assert.equal(indicator.hidden,false);finish();await p;assert.equal(indicator.hidden,true);
  p=ctx.req('/config',{enabled:true},{background:true});assert.equal(indicator.hidden,false);finish();await p;assert.equal(indicator.hidden,true);
});

test('a non-list timeline response marks the journal unavailable instead of synchronizing an empty diary',async()=>{
  const code=js.slice(js.indexOf('  let lifeTimelineFirstRead='),js.indexOf('  const socialHalfLifeFields='));
  for(const response of [{ok:true},{ok:true,rows:{}},null]){
    const rows=[];
    const ctx={$:()=>({value:'7'}),request:async()=>response,active:'life-agent',
      lifePanorama:{setDiary: value=>rows.push(value)}};
    const read=vm.runInNewContext(code+'\nrenderLifeTimeline',ctx);
    await assert.rejects(read(),/缺少记录列表/);
    assert.deepEqual(rows,[null]);
  }
});
