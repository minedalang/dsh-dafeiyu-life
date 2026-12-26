import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { effectiveModelSelection, withDefaultModelEffort, configuredTaskModelRoute } from '../lib/model-routing.mjs'

test('主人私信实际宿主调用与普通互动使用现有独立路线，默认档位动态继承',async()=>{
 const server=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 assert.match(server,/invokeModel:\(prompt,maxChars\)=>invokeInteractionPrompt\(prompt,maxChars,\{modelRoute:'ownerDmAgent'\}\)/);
 const begin=server.indexOf('  async function invokeInteractionPromptRaw('),end=server.indexOf('  const replyIdentityContext',begin);assert.ok(begin>0&&end>begin);
 const {resolveHostModelRoute,runHostModelText}=await import('../lib/host-model-call.mjs');
 const {taskModelEffortSource}=await import('../lib/model-routing.mjs');
 const cfg={masterEnabled:true,pluginDefaultModelProvider:'p',pluginDefaultModelId:'m',pluginDefaultModelReasoningEffort:'low'};const requests=[];
 const llm={async *stream(req){requests.push(req);yield {type:'text-delta',text:'fixture'};yield {type:'finish',reason:{kind:'stop'}}}};
 const deps={cfg,refreshCfg:()=>{},hostModel:()=>llm,hostSelection:()=>({provider:'host',model:'other',reasoningEffort:'medium'}),configuredTaskModelRoute,withDefaultModelEffort,resolveHostModelRoute,recordModelTask:()=>{},stateDir:'fixture',taskModelEffortSource,hostText:(native,prompt,custom)=>runHostModelText({llm:native,prompt,custom}),hostUnavailable:()=>Error('unavailable')};
 const invoke=new Function(...Object.keys(deps),server.slice(begin,end)+'\nreturn invokeInteractionPromptRaw')(...Object.values(deps));
 cfg.masterEnabled=false
 let paused=0
 await assert.rejects(invoke('fixture',100,{modelRoute:'reflection',onDispatchPaused:()=>paused++}),/已暂停/)
 assert.equal(paused,1);assert.equal(requests.length,0)
 cfg.masterEnabled=true
 for(const level of ['low','high']){cfg.pluginDefaultModelReasoningEffort=level;for(const modelRoute of ['interaction','behaviorDecision','ownerDmAgent','dailyDynamic','reflection','videoSummary','memeRules']){await invoke('fixture',100,{modelRoute});assert.equal(requests.at(-1).reasoningEffort,level,modelRoute);}}
 cfg.interactionReasoningEffort='off';await invoke('fixture',100,{modelRoute:'interaction'});assert.equal(requests.at(-1).reasoningEffort,'off');await invoke('fixture',100,{modelRoute:'behaviorDecision'});assert.equal(requests.at(-1).reasoningEffort,'off');
 cfg.ownerDmAgentModelProvider='p2';cfg.ownerDmAgentModelId='m2';await invoke('fixture',100,{modelRoute:'ownerDmAgent'});assert.equal(requests.at(-1).model,'m2');assert.equal(Object.hasOwn(requests.at(-1),'reasoningEffort'),false);
 cfg.dailyDynamicModelProvider='p3';cfg.dailyDynamicModelId='m3';cfg.dailyDynamicReasoningEffort='medium';await invoke('fixture',100,{modelRoute:'dailyDynamic'});assert.equal(requests.at(-1).model,'m3');assert.equal(requests.at(-1).reasoningEffort,'medium');
 assert.ok(requests.every(x=>x.tools.length===0));
});

test('默认文字模型思考档位只沿实际默认模型继承，显式任务档位优先',()=>{
 const cfg={pluginDefaultModelProvider:'p',pluginDefaultModelId:'m'};
 const route={provider:'p',model:'m',reasoningEffort:''};
 assert.equal(withDefaultModelEffort(cfg,route).reasoningEffort,'');
 const high=withDefaultModelEffort({...cfg,pluginDefaultModelReasoningEffort:'high'},route);
 assert.equal(high.reasoningEffort,'high');assert.match(effectiveModelSelection({},high).join('\n'),/reasoningEffort: "high"/);
 assert.equal(withDefaultModelEffort(cfg,{...route,reasoningEffort:'low'}).reasoningEffort,'low');
 assert.equal(withDefaultModelEffort(cfg,{...route,model:'other'}).reasoningEffort,'');
 assert.equal(withDefaultModelEffort({},route).reasoningEffort,'');
});

test('decision and reflection task routes inherit only the actual configured model pair',()=>{
 const cfg={pluginDefaultModelProvider:'p',pluginDefaultModelId:'m',pluginDefaultModelReasoningEffort:'low',interactionModelProvider:'other',interactionModelId:'other-m',interactionReasoningEffort:'medium',behaviorDecisionModelProvider:'p',behaviorDecisionModelId:'m'};
 assert.deepEqual(withDefaultModelEffort(cfg,configuredTaskModelRoute(cfg,'behaviorDecision')),{provider:'p',model:'m',reasoningEffort:'low'});
 assert.equal(configuredTaskModelRoute({...cfg,behaviorDecisionModelProvider:'other',behaviorDecisionModelId:'other-m'},'behaviorDecision').reasoningEffort,'medium');
 assert.equal(configuredTaskModelRoute({...cfg,mainSessionReflectionReasoningEffort:'high'},'reflection').reasoningEffort,'high');
});
