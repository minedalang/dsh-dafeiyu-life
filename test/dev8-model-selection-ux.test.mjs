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
  trigger(name){return this.events.get(name)?.()}
  getAttribute(){return null}
}
function ui(wizardMounted='',native=true,opts={}){
  const {verifiedRoutes:proofs=[{provider:'claude',model:'haiku',reasoningEffort:''},{provider:'claude',model:'haiku',reasoningEffort:'high'}],confirm=true,mobile=false,platform=true,draftProbe=null}=Array.isArray(opts)?{verifiedRoutes:opts}:opts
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
  let feedback='';const calls=[];let controls
  controls=runInNewContext(`(()=>{${snippet}\nreturn {renderModelDropdowns,updateRouteDescription,previewDefaultModelChange,refreshWizardVerifiedChoices,effectiveModelForm,taskModelTestRoute,backgroundState,refreshModelRouteStatus,overviewJobs,overviewJobState,overviewJobConfig,overviewProbes,probeKey,verifyEditedHostRoute,defaultModelTestRoute,editedRouteProof,setVisionState:(value)=>{llamaVisionState=value}}})()`,{
    modelDefs,wizardMounted,llamaVisionState:null,hostModelAvailable:native,wizardReflectionFollowsDefault:true,headlessProviders:catalog,hostVerifiedRoutes:proofs,headlessCurrentCatalog:catalog,headlessDefaultModel:{provider:'claude',model:'sonnet'},mobileViewOnly:mobile,platformSettingsUnavailable:()=>!platform,
    $,
    window:{addEventListener:()=>{}}, // The model-page scope now includes the Whisper install poll cleanup.
    document:{createElement:()=>new FakeElement()},
    message:text=>{feedback=text},run:async fn=>fn(),confirmAction:async()=>typeof confirm==='function'?confirm($):confirm,headlessProfile:()=> 'desktop',loadHeadlessModels:async()=>{controls.refreshModelRouteStatus()},
    request:async(path,body)=>{calls.push({path,body});if(draftProbe&&path==='/headless-model/verify'&&!body.expectedSavedDefault)return draftProbe({body,proofs,$});const job=controls.overviewJobs().find(j=>j.task===body.task)||{pair:body};return {...job.pair,routeKind:native?'host':'headless'}},
  })
  return {controls,$,catalog,calls,feedback:()=>feedback}
}

test('官方 Provider 不是必做清单：仅首次设置要求一个真实连接回执',()=>{
  assert.match(js,/快速设置只需任选一个模型完成真实连接验证/)
  assert.match(js,/headlessGlobalVerified=r\.anyVerified===true/)
  assert.match(js,/const panel=\$\('headless-model-sync-panel'\);moveWizardControl\(panel\)/)
  assert.match(js,/headless-next-action/)
  assert.doesNotMatch(js,/必须点击验证，才能完成首次设置/)
  assert.match(js,/文字连接验证 · 待验证/)
  assert.match(server,/defaultModel:provider&&model\?\{provider,model\}:null/)
  assert.match(readFileSync(new URL('../lib/first-start.mjs',import.meta.url),'utf8'),/native\?\.available===true&&native\.verified===true/)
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
 assert.equal($('model-default-preview-rows').children.length,7);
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
 assert.deepEqual($('model-default-preview-rows').children.map(row=>row.children[2].dataset.modelDialogOpen).sort(),groups.filter(g=>g!=='video').sort());
 });

 test('旧宿主画面摘要只可新选已验证后台路线，旧失效配置仍可见且不可重选',()=>{
 const {$,controls,catalog}=ui('',false);controls.renderModelDropdowns({videoModelProvider:'claude',videoModelId:'sonnet'});
 assert.deepEqual($('model-videoModelId').children.map(o=>[o.value,o.disabled]),[['',false],['haiku',false],['sonnet',true]]);
 assert.equal($('model-videoModelId').value,'sonnet');
 $('model-videoModelProvider').value='deepseek-official';$('model-videoModelProvider').trigger('change');
 assert.deepEqual($('model-videoModelId').children.map(o=>o.value),['']);
 $('model-videoModelProvider').value='claude';$('model-videoModelProvider').trigger('change');
 assert.deepEqual($('model-videoModelId').children.map(o=>o.value),['','haiku']);
 catalog[0].verifiedModels.push('sonnet');controls.refreshModelRouteStatus();assert.ok($('model-videoModelId').children.some(o=>o.value==='sonnet'&&!o.disabled));
 });
 test('总览自动识别已保存配置，不把草稿或未测路线冒充连接成功',()=>{
 const {$,controls}=ui('',true,[]);controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',visionEnabled:false});controls.refreshModelRouteStatus();
 assert.equal($('model-ready-video-badge').dataset.tone,'good');assert.match($('model-ready-video-badge').textContent,/配置已识别/);assert.equal($('model-ready-host-badge').dataset.tone,'good');assert.match($('model-ready-video-routes').children[0].children[2].textContent,/尚未测试/);
 assert.equal($('model-ready-vision-badge').dataset.tone,'off');
 $('models-default-model').value='sonnet';$('models-default-model').trigger('change');
 assert.equal($('model-ready-video-badge').dataset.tone,'good');assert.match($('model-ready-note').textContent,/未保存/);assert.match($('model-ready-note').textContent,/手动测试可能计费/);
 const part=html.slice(html.indexOf('id="model-readiness-overview"'),html.indexOf('id="wizard-default-model-panel"'));assert.equal((part.match(/<button/g)||[]).length,2);assert.match(part,/id="model-ready-test-all"/);assert.match(part,/data-model-dialog-open="video" id="video-summary-edit"/);assert.doesNotMatch(part,/视频 Agent|data-open-tab/);
 });

 test('保存默认档位时核验实际宿主默认与视频路线，未验证则拒绝，不影响无关保存',()=>{
 const start=server.indexOf('      // Configuration UX: do not replace a working video route');
 const end=server.indexOf('      // ⭐ 范围钳制',start);assert.ok(start>=0&&end>start);
 const body=server.slice(start,end),cfg={pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',pluginDefaultModelReasoningEffort:'low'};
 const route=c=>({provider:c.pluginDefaultModelProvider,model:c.pluginDefaultModelId,reasoningEffort:c.pluginDefaultModelReasoningEffort});
 const execute=(patch,{platform=true,host=true,ready=true}={})=>{const checked=[];const result=runInNewContext(`(()=>{${body}\nreturn 'saved'})()`,{cfg,patch,hostModel:()=>host?{}:null,hostUnavailable:()=>Error('宿主不可用'),hostDefaultRoute:route,hostTaskRoute:(_task,c)=>({provider:c.videoModelProvider||c.pluginDefaultModelProvider,model:c.videoModelId||c.pluginDefaultModelId,reasoningEffort:c.videoReasoningEffort||c.pluginDefaultModelReasoningEffort}),hostVerification:{assertReady:r=>{checked.push(r);if(!ready)throw Error('未验证')}},sessionIntegration:{getCapabilities:()=>({platform})},res:{},sendJson:(_res,status,data)=>({status,error:data.error})});return {result,checked}};
 assert.equal(execute({interactionModelId:'other'},{ready:false}).result,'saved');
 assert.equal(execute({pluginDefaultModelReasoningEffort:'low'}).checked.length,0);
 assert.equal(execute({pluginDefaultModelReasoningEffort:'high'},{ready:false}).result.status,400);
 const accepted=execute({pluginDefaultModelReasoningEffort:'high'});assert.equal(accepted.result,'saved');assert.deepEqual(accepted.checked.map(x=>x.reasoningEffort),['high','high']);
 assert.equal(execute({pluginDefaultModelId:'sonnet'},{host:false}).result.status,503);
 assert.equal(execute({pluginDefaultModelId:'sonnet'},{host:false,platform:false}).result,'saved');
 });

 test('宿主一键测试不重复启动独立后台记忆验证，旧宿主仍保留后台验证',()=>{
 const {$,controls,catalog}=ui('',true,[]);controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',interactionModelProvider:'claude',interactionModelId:'sonnet',mainSessionMemorySemanticEnabled:true,mainSessionMemoryModelProvider:'claude',mainSessionMemoryModelId:'haiku'});
 const jobs=controls.overviewJobs();assert.equal(jobs.length,2);
 const host=jobs.find(j=>j.route==='host'&&j.pair.model==='haiku'&&j.tasks.includes('reflection'));assert.ok(host);const memory=jobs.find(j=>j.tasks.includes('memory'));assert.equal(memory.key,host.key);assert.ok(host.tasks.includes('video'));
 const other=jobs.find(j=>j.route==='host'&&j.pair.model==='sonnet');assert.ok(other.tasks.includes('behaviorDecision'));assert.ok(other.tasks.includes('interaction'));
 assert.equal(jobs.some(j=>j.route==='headless'),false);
 controls.overviewProbes.set(host.key,'ok');assert.equal(controls.overviewJobState(host),'ok');assert.equal(controls.overviewJobState(other),'unknown');
 const legacy=ui('',false);legacy.controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',mainSessionMemorySemanticEnabled:true});
 const back=legacy.controls.overviewJobs().find(j=>j.route==='headless');assert.ok(back.tasks.includes('memory'));assert.equal(legacy.controls.overviewJobState(back),'ok');
 $('models-default-model').value='sonnet';$('models-default-model').trigger('change');assert.equal(controls.overviewJobs().length,2);
 });
 test('已启用的内置视觉重启后没有进程内验收记录，资源齐全仍然就绪；缺文件不能显示就绪',()=>{
 const {$,controls}=ui();controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',visionMode:'independent_native',visionEnabled:true,visionLocalModel:'qwen3.5-2b'});
 const state={visionEnabled:true,active:'qwen3.5-2b',runtime:{installed:true},models:[{id:'qwen3.5-2b',filesPresent:true,result:null}]};controls.setVisionState(state);controls.refreshModelRouteStatus();assert.equal($('model-ready-vision-badge').dataset.tone,'good');
 state.models[0].filesPresent=false;controls.refreshModelRouteStatus();assert.equal($('model-ready-vision-badge').dataset.tone,'bad');
 });

 test('一键测试使用服务端实际任务路线，同模型不同思考深度独立验证',()=>{
 const {$,controls}=ui('',true,[]);const pair={provider:'claude',model:'haiku'};
 controls.renderModelDropdowns({pluginDefaultModelProvider:pair.provider,pluginDefaultModelId:pair.model,pluginDefaultModelReasoningEffort:'low'},
 {behaviorDecision:{...pair,reasoningEffort:'high'},interaction:{...pair,reasoningEffort:'low'},reflection:{...pair,reasoningEffort:'low'},dailyDynamic:{...pair,reasoningEffort:'low'},memeRules:{...pair,reasoningEffort:'low'}})
 const jobs=controls.overviewJobs();assert.equal(jobs.length,2);
 const low=jobs.find(j=>j.pair.reasoningEffort==='low'),high=jobs.find(j=>j.pair.reasoningEffort==='high');assert.ok(low&&high);assert.notEqual(low.key,high.key);assert.ok(low.tasks.includes('interaction'));assert.equal(high.tasks.join(','),'behaviorDecision');
 controls.overviewProbes.set(low.key,'ok');assert.equal(controls.overviewJobState(low),'ok');assert.equal(controls.overviewJobState(high),'unknown');
 controls.refreshModelRouteStatus();const titles=$('model-ready-host-routes').children.map(row=>row.children[0].textContent);assert.ok(titles.some(s=>s.includes('high'))&&titles.some(s=>s.includes('low')));
 assert.match(js,/normalizedHostEffort\(r.reasoningEffort\)!==normalizedHostEffort\(job.pair.reasoningEffort\)/);
 assert.match(server,/hostTaskRoutes=hostModel\(\)\?Object.fromEntries/);
})

 test('一键连接测试包含全部启用的宿主路线，复用记忆/视频/视觉，同档位仅发一次请求',async()=>{
  const {$,controls,calls}=ui('',true,{verifiedRoutes:[]});
  const low={provider:'claude',model:'haiku',reasoningEffort:'low'},high={...low,reasoningEffort:'high'},vision={provider:'deepseek-official',model:'flash'},defaultRoute={provider:'claude',model:'sonnet'};
  controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'sonnet',mainSessionMemorySemanticEnabled:true,visionEnabled:true,visionMode:'independent_dsh'},
    {default:defaultRoute,behaviorDecision:high,interaction:low,reflection:low,dailyDynamic:low,memeRules:low,video:low,memory:low,vision});
  controls.refreshModelRouteStatus();assert.equal(calls.length,0);const jobs=controls.overviewJobs();assert.equal(jobs.length,4);assert.ok(jobs.find(j=>j.tasks.includes('memory')).tasks.includes('video'));
  assert.ok(jobs.some(j=>j.tasks.includes('vision')));assert.ok(jobs.some(j=>j.task==='default'));
  await $('model-ready-test-all').trigger('click');assert.equal(calls.length,4);assert.equal(calls.filter(c=>c.path==='/model-test').length,3);assert.equal(calls.filter(c=>c.path==='/headless-model/verify').length,1);assert.match($('model-ready-test-feedback').textContent,/通过 4，失败 0/);
 });
 test('无声自动检查不把目录识别冒充连接；声明档位不兼容不请求，未声明不拒绝',async()=>{
  const {$,controls,catalog,calls}=ui('',true,{verifiedRoutes:[]});
  catalog[0].modelDetails=[{id:'haiku',source:{textInputDeclared:true,reasoningEfforts:['high']}}];
  const low={provider:'claude',model:'haiku',reasoningEffort:'low'},other={provider:'deepseek-official',model:'flash',reasoningEffort:'low'};
  controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku'},{default:low,behaviorDecision:low,interaction:other,reflection:low,dailyDynamic:low,memeRules:low,video:low});controls.refreshModelRouteStatus();
  assert.equal(controls.overviewJobConfig(controls.overviewJobs().find(j=>j.pair.provider==='claude')),'invalid');assert.equal(controls.overviewJobConfig(controls.overviewJobs().find(j=>j.pair.provider==='deepseek-official')),'partial');assert.equal(calls.length,0);
  await $('model-ready-test-all').trigger('click');assert.equal(calls.length,1);assert.match($('model-ready-test-feedback').textContent,/跳过 1/);
 });
 test('取消手动连接测试、只读客户端及关闭平台时不会额外请求模型',async()=>{
  for(const opts of [{confirm:false},{mobile:true}]){const {$,controls,calls}=ui('',true,opts);controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku'});controls.refreshModelRouteStatus();await $('model-ready-test-all').trigger('click');assert.equal(calls.length,0)}
  const {$,controls,calls}=ui('',true,{platform:false});controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',mainSessionMemorySemanticEnabled:true,visionMode:'independent_dsh',visionEnabled:true});assert.equal(controls.overviewJobs().length,1);assert.equal(controls.overviewJobs()[0].task,'memory');await $('model-ready-test-all').trigger('click');assert.equal(calls.length,1);
 });
 test('既有同档位真实回执自动回读，但新失败优先显示且不改变配置已识别状态',()=>{
  const {$,controls,calls}=ui('',true,{verifiedRoutes:[{provider:'claude',model:'haiku',reasoningEffort:''}]});controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku'});const job=controls.overviewJobs()[0];assert.equal(controls.overviewJobState(job),'ok');controls.overviewProbes.set(job.key,'failed');controls.refreshModelRouteStatus();assert.equal(controls.overviewJobState(job),'failed');assert.equal($('model-ready-host-badge').textContent,'配置已识别');assert.match($('model-ready-host-routes').children[0].children[2].textContent,/连接测试失败/);assert.equal(calls.length,0);
 });


test('effort suggestions follow exact selected route and inherited tasks while keeping manually entered value',()=>{
 const {$,controls,catalog}=ui();catalog[0].modelDetails=[{id:'haiku',source:{reasoningEfforts:['low','max']}},{id:'sonnet',source:{reasoningEfforts:['high']}}];catalog[1].modelDetails=[{id:'flash',source:{reasoningEfforts:['off','high']}}];
 controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',pluginDefaultModelReasoningEffort:'custom_effort'});
 assert.deepEqual($('models-default-effort-options').children.map(x=>x.value),['low','max']);assert.equal($('models-default-effort').value,'custom_effort');assert.deepEqual($('model-visionReasoningEffort-options').children.map(x=>x.value),['low','max']);
 $('models-default-model').value='sonnet';$('models-default-model').trigger('change');assert.deepEqual($('models-default-effort-options').children.map(x=>x.value),['high']);assert.equal($('models-default-effort').value,'custom_effort');
 $('model-visionModelProvider').value='deepseek-official';$('model-visionModelProvider').trigger('change');$('model-visionModelId').value='flash';$('model-visionModelId').trigger('change');assert.deepEqual($('model-visionReasoningEffort-options').children.map(x=>x.value),['off','high']);
})

test('默认档位实时预览、独立档位和异模型隔离：留空不写入继承值',()=>{
 const {$,controls,calls}=ui();const cfg={pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',pluginDefaultModelReasoningEffort:'low',mainSessionReflectionReasoningEffort:'off',videoModelProvider:'deepseek-official',videoModelId:'flash',videoReasoningEffort:'max'};
 controls.renderModelDropdowns(cfg);$('models-vision-mode').value='independent_dsh';controls.refreshModelRouteStatus();
 assert.match($('models-interaction-effective').textContent,/low（继承默认模型）/);assert.equal($('model-interactionReasoningEffort').value,'');
 $('models-default-effort').value='high';$('models-default-effort').trigger('input');
 for(const g of ['interaction','behaviorDecision','memory','dailyDynamic','memeRules','vision'])assert.equal(controls.taskModelTestRoute(g).reasoningEffort,'high',g);
 assert.match($('models-interaction-effective').textContent,/high（继承默认模型）.*待保存.*当前已保存.*low/);assert.match($('model-ready-note').textContent,/未保存/);
 assert.equal(controls.taskModelTestRoute('video').reasoningEffort,'max');assert.equal(controls.taskModelTestRoute('reflection').reasoningEffort,'off');
 $('model-interactionReasoningEffort').value='low';$('model-interactionReasoningEffort').trigger('input');assert.equal(controls.taskModelTestRoute('behaviorDecision').reasoningEffort,'low');
 $('model-interactionReasoningEffort').value='';$('model-interactionReasoningEffort').trigger('input');assert.equal(controls.taskModelTestRoute('behaviorDecision').reasoningEffort,'high');
 $('models-vision-mode').value='independent_native';controls.refreshModelRouteStatus();assert.match($('models-vision-effective').textContent,/本地视觉.*不随默认/);
 controls.renderModelDropdowns({...cfg,pluginDefaultModelReasoningEffort:'high'});
 assert.match($('models-interaction-effective').textContent,/high（继承默认模型）.*已保存有效路线/);
 assert.equal($('model-interactionReasoningEffort').value,'');assert.equal(calls.length,0);
});

test('a different verified effort is displayed as pending rather than failed or authorized',()=>{
 const pair={provider:'deepseek-official',model:'flash'},{$,controls}=ui('',true,{verifiedRoutes:[{...pair,reasoningEffort:''}]});
 controls.renderModelDropdowns({pluginDefaultModelProvider:pair.provider,pluginDefaultModelId:pair.model,pluginDefaultModelReasoningEffort:'off'});
 const job=controls.overviewJobs().find(x=>x.pair.reasoningEffort==='off');assert.ok(job);assert.equal(controls.overviewJobState(job),'unknown');controls.refreshModelRouteStatus();
 assert.match($('model-ready-host-routes').children[0].children[2].textContent,/其他档位已验证 · 当前档位待验证/);
 controls.overviewProbes.set(job.key,'failed');controls.refreshModelRouteStatus();assert.match($('model-ready-host-routes').children[0].children[2].textContent,/连接测试失败/);
})


test('编辑中的默认档位可直接验证，不先保存，不丢弃独立任务草稿',async()=>{
 const {$,controls,calls}=ui('',true,{verifiedRoutes:[{provider:'claude',model:'haiku',reasoningEffort:''}],draftProbe:({body,proofs})=>{const r={...body,routeKind:'host',verified:true};proofs.push(r);return r}});
 controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku'});
 $('models-default-effort').value='high';$('models-default-effort').trigger('input');
 $('model-interactionReasoningEffort').value='off';$('model-interactionReasoningEffort').trigger('input');
 assert.match($('models-default-proof').textContent,/其他档位已验证.*待验证/);
 await $('models-default-test').trigger('click');
 assert.equal(calls.length,1);assert.equal(calls[0].path,'/headless-model/verify');assert.equal(calls[0].body.reasoningEffort,'high');assert.equal(calls[0].body.expectedSavedDefault,undefined);
 assert.match($('models-default-proof').textContent,/当前路线文字连接已验证/);
 assert.equal($('model-interactionReasoningEffort').value,'off');assert.match($('models-default-summary').textContent,/待保存/);
 assert.ok(controls.overviewJobs().every(j=>j.pair.reasoningEffort!== 'high'));
 $('models-default-effort').value='medium';$('models-default-effort').trigger('input');assert.match($('models-default-proof').textContent,/当前档位待验证/);assert.equal(calls.length,1);
});

test('编辑路线取消或确认期间改变，不发模型请求',async()=>{
 for(const confirm of [false,$=>{$('models-default-effort').value='off';return true}]){
  const {$,controls,calls}=ui('',true,{confirm});controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',pluginDefaultModelReasoningEffort:'high'});
  const pending=controls.verifyEditedHostRoute(controls.defaultModelTestRoute);
  if(confirm===false)assert.equal(await pending,null);else await assert.rejects(pending,/本次未发起请求/);
  assert.equal(calls.length,0);
 }
});

test('编辑中验证拒绝不一致回执、失效凭据和执行期间改变的路线',async()=>{
 for(const mode of ['wrong','missing','changed']){
  const {$,controls,calls}=ui('',true,{verifiedRoutes:[],draftProbe:({body,proofs,$})=>{const r={...body,routeKind:'host',verified:true};if(mode==='wrong')r.reasoningEffort='other';if(mode==='changed'){proofs.push(r);$('models-default-effort').value='medium'}return r}});
  controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku',pluginDefaultModelReasoningEffort:'high'});
  await assert.rejects(controls.verifyEditedHostRoute(controls.defaultModelTestRoute),/不一致|不可核验|已变化/);
  assert.equal(calls.length,1);assert.doesNotMatch(controls.editedRouteProof(controls.defaultModelTestRoute()),/^当前路线文字连接已验证$/);
 }
});

test('只读手机及不可用宿主不发编辑中验证请求',async()=>{
 for(const [native,mobile] of [[true,true],[false,false]]){
  const {$,controls,calls}=ui('',native,{mobile});controls.renderModelDropdowns({pluginDefaultModelProvider:'claude',pluginDefaultModelId:'haiku'});controls.refreshModelRouteStatus();
  assert.equal($('models-default-test').disabled,true);await assert.rejects(controls.verifyEditedHostRoute(controls.defaultModelTestRoute),/不可用/);assert.equal(calls.length,0);
 }
});
