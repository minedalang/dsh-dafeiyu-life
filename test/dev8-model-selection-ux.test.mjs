import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const server=readFileSync(new URL('../index.js',import.meta.url),'utf8')

class FakeElement {
  constructor(){this.value='';this.textContent='';this.children=[];this.events=new Map();this.disabled=false;this.parentNode=null;this.dataset={}}
  appendChild(child){
    // Real DOM re-parents existing <option> nodes instead of copying them.
    if(child.parentNode){
      const siblings=child.parentNode.children;
      const index=siblings.indexOf(child);
      if(index>=0)siblings.splice(index,1);
    }
    child.parentNode=this;this.children.push(child);return child;
  }
  replaceChildren(...children){
    for(const child of this.children)child.parentNode=null;
    this.children=[];
    for(const child of children)this.appendChild(child);
  }
  addEventListener(name,handler){this.events.set(name,handler)}
  trigger(name){this.events.get(name)?.()}
  getAttribute(){return null}
}
function ui(wizardMounted='',native=true){
  const elements=new Map(), $=id=>{if(!elements.has(id))elements.set(id,new FakeElement());return elements.get(id)}
  const modelDefs=[
    ['video','videoModelProvider','videoModelId','videoReasoningEffort'],
    ['interaction','interactionModelProvider','interactionModelId','interactionReasoningEffort'],
    ['dailyDynamic','dailyDynamicModelProvider','dailyDynamicModelId','dailyDynamicReasoningEffort'],
    ['behaviorDecision','behaviorDecisionModelProvider','behaviorDecisionModelId','behaviorDecisionReasoningEffort'],
    ['reflection','mainSessionReflectionModelProvider','mainSessionReflectionModelId','mainSessionReflectionReasoningEffort'],
    ['vision','visionModelProvider','visionModelId','visionReasoningEffort'],
    ['memeRules','memeRulesModelProvider','memeRulesModelId','memeRulesReasoningEffort'],
  ]
  const catalog=[
    {id:'claude',models:['haiku','sonnet'],kind:'custom',verifiedModels:['haiku']},
    {id:'deepseek-official',models:['flash','v4-pro'],kind:'registered',verifiedModels:[]},
  ]
  const snippet=js.slice(js.indexOf('  const modelRouteControls='),js.indexOf('  const loadInteractionContextUsage='))
  let feedback=''
  const controls=runInNewContext(`(()=>{${snippet}\nreturn {renderModelDropdowns,updateRouteDescription,previewDefaultModelChange,refreshWizardVerifiedChoices,effectiveModelForm,backgroundState,refreshModelRouteStatus,overviewJobs,overviewJobState,overviewProbes,probeKey,setVisionState:(value)=>{llamaVisionState=value}}})()`,{
    modelDefs,wizardMounted,llamaVisionState:null,hostModelAvailable:native,wizardReflectionFollowsDefault:true,headlessProviders:catalog,hostVerifiedRoutes:[{provider:'claude',model:'haiku',reasoningEffort:''},{provider:'claude',model:'haiku',reasoningEffort:'high'}],headlessCurrentCatalog:catalog,headlessDefaultModel:{provider:'claude',model:'sonnet'},mobileViewOnly:false,
    $,
    window:{addEventListener:()=>{}}, // The model-page scope now includes the Whisper install poll cleanup.
    document:{createElement:()=>new FakeElement()},
    message:text=>{feedback=text},
  })
  return {controls,$,catalog,feedback:()=>feedback}
}

test('官方 Provider 不是必做清单：仅首次设置要求一个真实连接回执',()=>{
  assert.match(js,/快速设置只需任选一个模型完成真实连接验证/)
  assert.match(js,/headlessGlobalVerified=r\.anyVerified===true/)
  assert.match(js,/const panel=\$\('headless-model-sync-panel'\);moveWizardControl\(panel\)/)
  assert.match(js,/headless-next-action/)
  assert.doesNotMatch(js,/必须点击验证，才能完成首次设置/)
  assert.match(js,/文字连接验证 · 待验证/)
  assert.match(server,/defaultModel:provider&&model\?\{provider,model\}:null/)
  assert.match(readFileSync(new URL('../lib/first-start.mjs',import.meta.url),'utf8'),/headlessSync\.hasAnyVerified\(\)/)
})

test('实际模型目录生成明确的默认模型与独立任务下拉框',()=>{
 const {$,controls}=ui();controls.renderModelDropdowns({})
 assert.equal($('models-default-provider').value,'claude')
 assert.equal($('models-default-model').value,'sonnet')
 assert.equal($('models-default-effort').value,'')
 assert.equal($('model-videoModelProvider').value,'')
 assert.equal($('model-videoModelId').value,'')
 assert.equal(controls.effectiveModelForm('video').model,'sonnet')
 const ids=['models-default-provider','model-videoModelProvider','model-interactionModelProvider',
   'model-dailyDynamicModelProvider','model-behaviorDecisionModelProvider',
   'model-mainSessionReflectionModelProvider','model-visionModelProvider',
   'model-memeRulesModelProvider','main-memory-model-provider'];
 for(const id of ids){
   assert.deepEqual($(id).children.map(x=>x.value),['','claude','deepseek-official'],id+' should retain its own Provider option nodes');
   assert.equal($(id).children.length,3,id);
   assert.equal($(id).children.every(x=>x.parentNode===$(id)),true,id+' nodes should belong to this select');
 }
 // Shared option DOM nodes would end up only in the last select.
 assert.equal(new Set(ids.flatMap(id=>$(id).children)).size,ids.length*3);
})

test('历史 Provider 回填在默认及全部任务下拉中均保持可见，不冒充已验证',()=>{
 const {$,controls}=ui();controls.renderModelDropdowns({
   pluginDefaultModelProvider:'old-gateway',pluginDefaultModelId:'old-model',
   interactionModelProvider:'backup-gateway',interactionModelId:'backup-model',
 });
 const ids=['models-default-provider','model-videoModelProvider','model-interactionModelProvider',
   'model-dailyDynamicModelProvider','model-behaviorDecisionModelProvider',
   'model-mainSessionReflectionModelProvider','model-visionModelProvider',
   'model-memeRulesModelProvider','main-memory-model-provider'];
 for(const id of ids){
   assert.deepEqual($(id).children.map(x=>x.value),['','claude','deepseek-official','old-gateway','backup-gateway'],id);
   assert.match($(id).children.find(x=>x.value==='old-gateway').textContent,/未验证/,id);
 }
 assert.equal($('models-default-provider').value,'old-gateway');
 assert.equal($('model-interactionModelProvider').value,'backup-gateway');
 assert.equal($('model-interactionModelId').value,'backup-model');
})
test('更改默认模型只影响继承项，保留独立任务和思考设置',()=>{
 const {$,controls}=ui();controls.renderModelDropdowns({videoModelProvider:'claude',videoModelId:'haiku',interactionModelProvider:'claude',interactionModelId:'sonnet'});
 $('model-videoReasoningEffort').value='high';$('models-vision-mode').value='independent_native';
 $('models-default-provider').value='deepseek-official';$('models-default-provider').trigger('change')
 $('models-default-model').value='v4-pro';$('models-default-model').trigger('change')
 assert.equal(controls.effectiveModelForm('video').model,'haiku');assert.equal($('model-videoReasoningEffort').value,'high');
 assert.equal(controls.effectiveModelForm('behaviorDecision').model,'sonnet');assert.equal(controls.effectiveModelForm('reflection').model,'v4-pro');
 assert.equal(controls.effectiveModelForm('memory').model,'v4-pro');assert.equal($('main-memory-model-provider').value,'');
 assert.equal($('models-vision-mode').value,'independent_native');
 assert.equal($('model-default-preview-rows').children.length,8);
});
test('后台状态按实际模型区分，历史目录不冒充验证',()=>{
 const {controls,catalog}=ui();catalog[0].synced=true;catalog[0].modelDetails=[{id:'sonnet',routeSynced:false}];
 assert.equal(controls.backgroundState('claude','haiku'),'后台文字已验证');
 assert.equal(controls.backgroundState('claude','sonnet'),'未同步或后台配置不同');
 assert.equal(controls.backgroundState('deepseek-official','flash'),'后台文字待验证');
 assert.match(controls.backgroundState('legacy','foo'),/未验证/);
});

test('首次默认模型可先选择待准备路线，未验证不可保存，历史独立配置保留',()=>{
 const {$,controls}=ui('model');controls.renderModelDropdowns({videoModelProvider:'legacy',videoModelId:'old-video'});
 assert.deepEqual($('models-default-provider').children.map(x=>x.value),['','claude','deepseek-official','legacy']);
 $('models-default-provider').value='claude';$('models-default-provider').trigger('change');
 assert.deepEqual($('models-default-model').children.map(x=>x.value),['','haiku','sonnet']);
 $('models-default-model').value='sonnet';$('models-default-model').trigger('change');assert.equal($('fs-wizard-default-save').hidden,true);assert.equal($('fs-wizard-default-save').disabled,true);
 $('models-default-model').value='haiku';$('models-default-model').trigger('change');
 assert.equal($('model-videoModelProvider').value,'legacy');assert.equal($('model-videoModelId').value,'old-video');
 assert.equal($('fs-wizard-default-save').hidden,false);assert.equal($('fs-wizard-default-save').disabled,false);
})

test('文字模型引导继续验证第二个 Provider 后保留待保存默认选择与思考等级',()=>{
 const {$,controls,catalog}=ui('model');controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',pluginDefaultModelReasoningEffort:'high'});
 catalog[1].verifiedModels.push('v4-pro');controls.refreshWizardVerifiedChoices();
 assert.deepEqual($('models-default-provider').children.map(x=>x.value),['','claude','deepseek-official']);
 assert.equal($('models-default-model').value,'haiku');assert.equal($('models-default-effort').value,'high');
 $('models-default-provider').value='deepseek-official';$('models-default-provider').trigger('change');assert.deepEqual($('models-default-model').children.map(x=>x.value),['','flash','v4-pro']);
});

 test('专用模型弹窗保留原表单唯一性及快捷跳转，配置按钮按任务定位',()=>{
 const groups=['behaviorDecision','video','interaction','dailyDynamic','reflection','vision','memeRules','memory'];
 for(const g of groups){
  const start=html.indexOf('id="model-dialog-'+g+'"');assert.ok(start>0,g);
  const end=html.indexOf('</dialog>',start);const body=html.slice(start,end);
  assert.ok(body.includes('id="models-'+g+'"'),g);assert.ok(body.includes('data-model-dialog-save'),g);
  assert.equal(html.split('id="models-'+g+'"').length,2,g);
 }
 assert.match(js,/const dialog=element\.closest\?\.\('\.model-config-dialog'\)/);
 assert.match(js,/destination==='models'&&destination===active\?undefined:switchTab\(destination\)/);
 assert.match(js,/\$\('models-save'\)\.click\(\)/);
 assert.match(js,/data-model-dialog-status/);
 const {$,controls}=ui();controls.renderModelDropdowns({});controls.refreshModelRouteStatus();
 assert.deepEqual($('model-default-preview-rows').children.map(row=>row.children[2].dataset.modelDialogOpen).sort(),groups.sort());
 });

 test('视频专用模型只可新选已验证后台路线，旧失效配置仍可见且不可重选',()=>{
 const {$,controls,catalog}=ui();controls.renderModelDropdowns({videoModelProvider:'claude',videoModelId:'sonnet'});
 assert.deepEqual($('model-videoModelId').children.map(o=>[o.value,o.disabled]),[['',false],['haiku',false],['sonnet',true]]);
 assert.equal($('model-videoModelId').value,'sonnet');
 $('model-videoModelProvider').value='deepseek-official';$('model-videoModelProvider').trigger('change');
 assert.deepEqual($('model-videoModelId').children.map(o=>o.value),['']);
 $('model-videoModelProvider').value='claude';$('model-videoModelProvider').trigger('change');
 assert.deepEqual($('model-videoModelId').children.map(o=>o.value),['','haiku']);
 catalog[0].verifiedModels.push('sonnet');controls.refreshModelRouteStatus();assert.ok($('model-videoModelId').children.some(o=>o.value==='sonnet'&&!o.disabled));
 });
 test('总览投影已保存路线，不把新草稿或未测宿主作为已就绪',()=>{
 const {$,controls}=ui();controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',visionEnabled:false});controls.refreshModelRouteStatus();
 assert.equal($('model-ready-video-badge').dataset.tone,'pending');assert.match($('model-ready-video-badge').textContent,/宿主文字待测试/);assert.equal($('model-ready-host-badge').dataset.tone,'pending');
 assert.equal($('model-ready-vision-badge').dataset.tone,'off');
 $('models-default-model').value='sonnet';$('models-default-model').trigger('change');
 assert.equal($('model-ready-video-badge').dataset.tone,'pending');assert.match($('model-ready-note').textContent,/未保存/);
 const part=html.slice(html.indexOf('id="model-readiness-overview"'),html.indexOf('id="wizard-default-model-panel"'));assert.equal((part.match(/<button/g)||[]).length,1);assert.match(part,/id="model-ready-test-all"/);assert.doesNotMatch(part,/data-model-dialog-open|data-open-tab/);
 });

 test('服务端保存变更的视频有效路由必须复用后台验证，旧失效路线不影响无关保存',()=>{
 const start=server.indexOf('      // Configuration UX: do not replace a working video route');
 const end=server.indexOf('      // ⭐ 范围钳制',start);assert.ok(start>=0&&end>start);
 const body=server.slice(start,end);
 const cfg={pluginDefaultModelProvider:'claude',pluginDefaultModelId:'old'};
 const execute=(patch,platform=true)=>{const checked=[];const result=runInNewContext(`(()=>{${body}\nreturn 'saved'})()`,{cfg,patch,hostModel:()=>null,sessionIntegration:{getCapabilities:()=>({platform})},headlessSelection:(_task,c=cfg)=>({provider:c.videoModelProvider||c.pluginDefaultModelProvider,model:c.videoModelId||c.pluginDefaultModelId}),headlessSync:{assertReady:route=>{checked.push(route.model);if(route.model!=='haiku')throw Error('未验证')}},res:{},sendJson:(_res,status,data)=>({status,error:data.error})});return {result,checked}};
 assert.equal(execute({interactionModelId:'other'}).result,'saved');
 assert.equal(execute({pluginDefaultModelId:'old'}).checked.length,0);
 assert.equal(execute({pluginDefaultModelId:'sonnet'}).result.status,400);
 assert.equal(execute({videoModelProvider:'claude',videoModelId:'haiku'}).result,'saved');
 assert.equal(execute({pluginDefaultModelId:'sonnet'},false).result,'saved');
 });

 test('宿主一键测试不重复启动独立后台记忆验证，旧宿主仍保留后台验证',()=>{
 const {$,controls,catalog}=ui();controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',interactionModelProvider:'claude',interactionModelId:'sonnet',mainSessionMemorySemanticEnabled:true,mainSessionMemoryModelProvider:'claude',mainSessionMemoryModelId:'haiku'});
 const jobs=controls.overviewJobs();assert.equal(jobs.length,3);
 const host=jobs.find(j=>j.route==='host'&&j.pair.model==='haiku'&&j.tasks.includes('reflection'));assert.ok(host);const memory=jobs.find(j=>j.tasks.includes('memory'));assert.equal(memory.task,'memory');assert.notEqual(memory.key,host.key);
 const other=jobs.find(j=>j.route==='host'&&j.pair.model==='sonnet');assert.ok(other.tasks.includes('behaviorDecision'));assert.ok(other.tasks.includes('interaction'));
 assert.equal(jobs.some(j=>j.route==='headless'),false);
 controls.overviewProbes.set(host.key,'ok');assert.equal(controls.overviewJobState(host),'ok');assert.equal(controls.overviewJobState(other),'unknown');
 const legacy=ui('',false);legacy.controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',mainSessionMemorySemanticEnabled:true});
 const back=legacy.controls.overviewJobs().find(j=>j.route==='headless');assert.ok(back.tasks.includes('memory'));assert.equal(legacy.controls.overviewJobState(back),'ok');
 $('models-default-model').value='sonnet';$('models-default-model').trigger('change');assert.equal(controls.overviewJobs().length,3);
 });
 test('已启用的内置视觉重启后没有进程内验收记录，资源齐全仍然就绪；缺文件不能显示就绪',()=>{
 const {$,controls}=ui();controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',visionMode:'independent_native',visionEnabled:true,visionLocalModel:'qwen3.5-2b'});
 const state={visionEnabled:true,active:'qwen3.5-2b',runtime:{installed:true},models:[{id:'qwen3.5-2b',filesPresent:true,result:null}]};controls.setVisionState(state);controls.refreshModelRouteStatus();assert.equal($('model-ready-vision-badge').dataset.tone,'good');
 state.models[0].filesPresent=false;controls.refreshModelRouteStatus();assert.equal($('model-ready-vision-badge').dataset.tone,'bad');
 });

 test('一键测试使用服务端实际任务路线，同模型不同思考深度独立验证',()=>{
 const {$,controls}=ui();const pair={provider:'claude',model:'haiku'};
 controls.renderModelDropdowns({pluginDefaultModelProvider:pair.provider,pluginDefaultModelId:pair.model,pluginDefaultModelReasoningEffort:'low'},
 {behaviorDecision:{...pair,reasoningEffort:'high'},interaction:{...pair,reasoningEffort:'low'},reflection:{...pair,reasoningEffort:'low'},dailyDynamic:{...pair,reasoningEffort:'low'},memeRules:{...pair,reasoningEffort:'low'}})
 const jobs=controls.overviewJobs();assert.equal(jobs.length,2);
 const low=jobs.find(j=>j.pair.reasoningEffort==='low'),high=jobs.find(j=>j.pair.reasoningEffort==='high');assert.ok(low&&high);assert.notEqual(low.key,high.key);assert.ok(low.tasks.includes('interaction'));assert.equal(high.tasks.join(','),'behaviorDecision');
 controls.overviewProbes.set(low.key,'ok');assert.equal(controls.overviewJobState(low),'ok');assert.equal(controls.overviewJobState(high),'unknown');
 controls.refreshModelRouteStatus();const titles=$('model-ready-host-routes').children.map(row=>row.children[0].textContent);assert.ok(titles.some(s=>s.includes('high'))&&titles.some(s=>s.includes('low')));
 assert.match(js,/normalizedHostEffort\(r.reasoningEffort\)!==normalizedHostEffort\(job.pair.reasoningEffort\)/);
 assert.match(server,/hostTaskRoutes=hostModel\(\)\?Object.fromEntries/);
})
