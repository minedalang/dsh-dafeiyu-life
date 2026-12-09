import test from 'node:test'
import assert from 'node:assert/strict'
import {checkModelEffort, effectiveModelSelection, withDefaultModelEffort} from '../lib/model-routing.mjs'
import {resolveHostModelRoute} from '../lib/host-model-call.mjs'

const route = {provider:'fixture',model:'example'}
const check = (info, effort, headless) => checkModelEffort({...route,effort,headless,
  llm:{resolveModelInfo:async () => info}})

test('精确模型可声明无思考参数，能力未知时保留兼容性', async () => {
  await assert.rejects(check({provider:'fixture',id:'example'}, 'off'), /不接受思考等级参数/)
  await check({provider:'fixture',id:'another'}, 'medium')
  await checkModelEffort({...route,effort:'medium',llm:{resolveModelInfo:async()=>{throw Error('offline')}}})
  const headless = {kind:'custom',headlessModel:{reasoningEffortsDeclared:true,reasoningEfforts:['high']}}
  await check(null, '"high"', headless)
  await assert.rejects(check(null, 'low', headless), /可用等级为 high/)
})

test('清空默认等级后，宿主和 Headless 调用均省略参数，专用等级仍可覆盖', () => {
  const config = {pluginDefaultModelProvider:route.provider,pluginDefaultModelId:route.model,pluginDefaultModelReasoningEffort:''}
  const selected = {...route,reasoningEffort:'medium'}
  const custom = withDefaultModelEffort(config,route)
  assert.equal(Object.hasOwn(resolveHostModelRoute(selected,custom),'reasoningEffort'),false)
  assert.doesNotMatch(effectiveModelSelection(selected,custom).join('\n'),/reasoningEffort/)
  assert.equal(withDefaultModelEffort(config,{...route,reasoningEffort:'high'}).reasoningEffort,'high')
})
