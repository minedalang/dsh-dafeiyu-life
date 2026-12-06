import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { effectiveModelSelection, withDefaultModelEffort, configuredTaskModelRoute } from '../lib/model-routing.mjs'

test('主人私信 Agent 运行路由与连接测试一致：未单独配置时使用默认模型', () => {
  const server = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  const begin = server.indexOf('const ensureOverlay =')
  const end = server.indexOf('const mainOverlayAtBoot', begin)
  assert.ok(begin > 0 && end > begin)
  const runtime = server.slice(begin, end)
  assert.match(runtime, /prefix === 'ownerDmAgent'/)
  assert.match(runtime, /cfg\.ownerDmAgentModelProvider\s*\|\|\s*cfg\.pluginDefaultModelProvider/)
  assert.match(runtime, /cfg\.ownerDmAgentModelId\s*\|\|\s*cfg\.pluginDefaultModelId/)
  assert.doesNotMatch(runtime,/cfg\.ownerDmAgentReasoningEffort\s*\|\|\s*cfg\.interactionReasoningEffort/)
  const rows = effectiveModelSelection(null, { provider: 'configured-interaction-provider', model: 'configured-interaction-model' })
  assert.ok(rows.includes('    provider: "configured-interaction-provider"'))
  assert.ok(rows.includes('    model: "configured-interaction-model"'))
})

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
