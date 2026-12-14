import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
const ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const py=readFileSync(new URL('../vendor/bilibili-mcp/mcp_server.py',import.meta.url),'utf8')
const charter=readFileSync(new URL('../prompts/duty.md',import.meta.url),'utf8')
test('comment decision has AI-facing short explanation field in SAME tool call',()=>{
  assert.match(index,/no_mention_reason: \{type:'string'/)
  assert.match(py,/no_mention_reason if mention_reason == "ai_declined" else ""/)
  assert.match(index,/args\.should_mention===true\|\|args\.mention_names/)
  assert.match(index,/sync_to_dynamic\s*:\s*false/)
  assert.match(charter,/no_mention_reason/)
  assert.match(index,/no_mention_reason: \{type:'string', description:'旧接口兼容字段；本手动入口不使用，请省略。'/)
  assert.match(index,/当前手动委托仅支持精确纯文字评论；附图、@ 与动态需要独立授权，未提交。/)
  assert.match(py,/"ai_reason": no_mention_reason if mention_reason == "ai_declined" else ""/)
})
test('python persists only self-declared explanation for AI decline, never returns it',()=>{
  assert.match(py,/no_mention_reason: str = ""/)
  assert.match(py,/"ai_reason": no_mention_reason if mention_reason == "ai_declined" else ""/)
  assert.match(py,/diagnostic\.get\("reason"\) == "ai_declined"/)
  assert.match(py,/"ai_reason": _public_no_mention_reason/)
  assert.match(py,/AI说明=/)
  assert.doesNotMatch(py,/return json\.dumps\(\{\s*"mention_diagnostic"/)
})
test('settings shows reason in existing daily mention panel, no extra model calls',()=>{
  assert.match(ui,/AI说明：/)
  assert.match(ui,/x\.reason==='ai_declined'&&x\.ai_reason/)
  assert.match(ui,/mention-diagnostics/)
  assert.match(ui,/今天还没有 @ 诊断记录/)
})
