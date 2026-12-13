import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

test('人生反思拥有独立模型配置并通过原生无工具模型路由', () => {
  const html = read('lib/management-console.html')
  const ui = read('lib/management-console.js')
  const index = read('index.js')
  assert.match(html, /id="models-reflection"/)
  assert.match(html, /人生反思与经历提炼/)
  assert.match(ui, /\['reflection','mainSessionReflectionModelProvider','mainSessionReflectionModelId','mainSessionReflectionReasoningEffort'\]/)
  for (const key of ['mainSessionReflectionModelProvider','mainSessionReflectionModelId','mainSessionReflectionReasoningEffort']) {
    assert.match(index, new RegExp(key))
  }
  assert.match(index, /invokeInteractionPrompt\(prompt,maxChars,\{\.\.\.opt,modelRoute:'reflection'\}\)/)
  assert.match(index, /const custom=configuredTaskModelRoute\(cfg,modelRoute\)/)
  assert.match(index, /const actual=resolveHostModelRoute\(hostSelection\(\),withDefaultModelEffort\(cfg,custom\)\)/)
  assert.match(index, /return hostText\(native,promptText,actual,maxChars,120_000,/)
  const native = read('lib/host-model-call.mjs')
  assert.match(native, /tools: \[\]/)
  assert.match(native, /无工具模型请求返回了工具调用，已拒绝执行/)
  // Actual independent provider/model/effort and no-tools behavior are exercised
  // by v285-dev4-memory-reflection-routing.test.mjs using production callbacks.
})

test('当前附加到提示词的只读预览不再显示搜索框或绑定搜索逻辑', () => {
  const html = read('lib/management-console.html')
  const js = read('lib/management-console.js')
  assert.match(html, /当前附加到提示词的内容（只读）/)
  assert.doesNotMatch(html, /growth-preview-query|growth-preview-apply|growth-preview-reset/)
  assert.doesNotMatch(js, /growthPreviewQuery|growth-preview-query|growth-preview-apply|growth-preview-reset/)
  assert.match(js, /const data=await request\('\/persona-growth',undefined, \{pageScope\}\)/)
})

test('记忆流向简明呈现，反思和汇报各自独立且不干扰可用记忆', () => {
  const html = read('lib/management-console.html')
  const js = read('lib/management-console.js')
  assert.match(html, /一段经历，怎样变成鱼鱼的记忆/)
  assert.match(html, /真实发生/)
  assert.match(html, /现在还记得/)
  assert.match(html, /留下体会/)
  assert.match(html, /原始记录独立封存/)
  assert.match(html, /<details class="memory-reflection-details"/)
  assert.match(html, /id="main-reflection-status"/)
  assert.match(html, /id="main-session-queue-status"/)
  assert.match(js, /等待告诉主 Session/)
  assert.match(html, /独立记忆与反思不受此设置影响/)
  assert.match(html, /反思只使用鱼鱼<strong>目前还记得的经历<\/strong>/)
  assert.match(html, /每批只注入一条数量提醒，不注入逐条原文/)
  assert.match(js, /待反思 .* 已关联长期记忆/)
  assert.match(js, /累计评估后未沉淀/)
  assert.match(js, /因经历已遗忘跳过/)
})
