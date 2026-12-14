import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../' + f, import.meta.url),'utf8')

test('video Agent can freely read verified discussion threads under shared pacing, never widens writing gate',()=>{
 const src=read('index.js')
 const py=read('vendor/bilibili-mcp/mcp_server.py')
 assert.match(src,/readTool\(\{name:'bili_comment_thread'/)
 assert.match(src,/'bili_comments','bili_comment_thread','bili_subtitle','bili_danmaku'/)
 assert.match(py,/@_gate_read\('bili_comments'\)/)
 assert.match(read('lib/read-action-execution-gate.mjs'),/name==='bili_comments'\|\|name==='bili_comment_thread'/)
 assert.match(read('lib/read-action-execution-gate.mjs'),/楼中楼只读动作缺少根评论 ID/)
 assert.match(src,/读取指定视频某条评论下的楼中楼回复。只读，不会发言。/)
 assert.match(py,/async def bili_discussion_note\(/)
 assert.match(py,/async def bili_comment_thread\(/)
 assert.doesNotMatch(py,/_DISCUSSION_MAX_THREADS\s*=/)
 assert.doesNotMatch(py,/_DISCUSSION_MAX_VIDEOS\s*=/)
 assert.match(py,/str\(root\) not in _DISCUSSION_ROOTS\.get\(bvid, set\(\)\)/)
 assert.match(py,/externally_verified': False/)
 assert.doesNotMatch(src,/bili_discussion_note.*(?:ownerTodos\.add|bili_send_message)/)
})

test('optional follow-up note is visible on successful nonempty reads but is never mandatory',()=>{
 const py=read('vendor/bilibili-mcp/mcp_server.py')
 assert.match(py,/out\['optional_reflection'\]/)
 assert.match(py,/provisional_note_rejected/)
 const ui=read('lib/management-console.js')
 assert.match(ui,/noteRejections/)
})

test('retired report append stays absent; legacy optional note keeps independent guard',()=>{
 const src=read('index.js'),py=read('vendor/bilibili-mcp/mcp_server.py')
 assert.doesNotMatch(src,/bili_report_append/)
 assert.doesNotMatch(py,/async def bili_report_append\(/)
 assert.match(py,/_discussion_store_provisional\(bvid, reaction, question\)/)
 assert.match(py,/_guard\('bili_discussion_note'\)/)
 assert.match(py,/_discussion_report_without_note_receipts/)
 assert.match(read('lib/management-console.js'),/noteNotProvided/)
})
