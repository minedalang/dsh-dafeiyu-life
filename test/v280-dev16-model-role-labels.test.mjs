import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {configuredTaskModelRoute} from '../lib/model-routing.mjs'

const root=new URL('../',import.meta.url)
const html=readFileSync(new URL('lib/management-console.html',root),'utf8')
const index=readFileSync(new URL('index.js',root),'utf8')
const ui=readFileSync(new URL('lib/management-console.js',root),'utf8')

test('Life 决策拥有真实独立模型路由，仍兼容原互动模型',()=>{
  assert.match(index,/behaviorDecisionModelProvider: z\.string\(\)/)
  assert.deepEqual(configuredTaskModelRoute({interactionModelProvider:'p',interactionModelId:'m',interactionReasoningEffort:'low'},'behaviorDecision'),{provider:'p',model:'m',reasoningEffort:'low'})
  assert.deepEqual(configuredTaskModelRoute({interactionModelProvider:'p',interactionModelId:'m',interactionReasoningEffort:'low',behaviorDecisionModelProvider:'other',behaviorDecisionModelId:'other-model'},'behaviorDecision'),{provider:'other',model:'other-model',reasoningEffort:''})
  assert.match(index,/configuredTaskModelRoute\(cfg,modelRoute\)/)
  assert.match(index,/modelRoute:'behaviorDecision'/)
  assert.match(index,/return hostText\(native,promptText,actual,maxChars,120_000,\{cancelOnPause:requireMasterEnabled,resolvedRoute:true,debugScene:modelRoute/)
  assert.match(index,/recordModelTask\(stateDir,modelRoute==='videoSummary'\?'video':modelRoute\)/)
  assert.match(index,/cfg\.interactionModelProvider\|\|cfg\.pluginDefaultModelProvider/)
  assert.deepEqual(configuredTaskModelRoute({pluginDefaultModelProvider:'p',pluginDefaultModelId:'m'},'video'),{provider:'p',model:'m',reasoningEffort:undefined})
})
