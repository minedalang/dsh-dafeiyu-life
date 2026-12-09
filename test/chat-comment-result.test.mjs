import test from 'node:test'
import assert from 'node:assert/strict'
import {chatCommentResult} from '../lib/owner-comment-receipt.mjs'

const bvid = 'BV1aaaaaaaaa'
const args = {bvid, rpid:0, root:0}
const accepted = {ok:true,action:'comment',bvid,receipt:{success:true,rpid_str:'12345678901234567890'}}

test('顶层和楼中楼链接使用平台回执，保留完整字符串 ID', () => {
  const top = chatCommentResult(JSON.stringify(accepted),args)
  assert.equal(top.commentStatus,'accepted')
  assert.equal(top.commentUrl,'https://www.bilibili.com/video/'+bvid+'/?comment_on=1&comment_root_id=12345678901234567890#reply12345678901234567890')
  const reply = chatCommentResult({...accepted,action:'reply'},{bvid,rpid:123457,root:123456})
  assert.match(reply.commentUrl,/comment_root_id=123456&comment_secondary_id=12345678901234567890#reply12345678901234567890$/)
  for (const receipt of [{success:true}, {success:true,rpid:Number.MAX_SAFE_INTEGER+1}]) {
    const partial = chatCommentResult({...accepted,receipt,commentUrl:'untrusted'},args)
    assert.equal(partial.commentStatus,'accepted')
    assert.equal(partial.commentUrl,null)
  }
})

test('错误目标、错误动作、未知回执及过期会话不产生评论链接', () => {
  for (const result of [null, {...accepted,bvid:'BV1bbbbbbbbb'}, {...accepted,action:'reply'}, {ok:false,no_retry:true}]) {
    const outcome = chatCommentResult(result,args)
    assert.equal(outcome.ok,false)
    assert.equal(outcome.commentStatus,'unconfirmed')
    assert.equal(outcome.commentUrl,null)
  }
  const stale = chatCommentResult({ok:false,reason:'life-owner-write-scope-changed',receiptStatus:'verified'},args)
  assert.equal(stale.commentStatus,'scope-changed')
  assert.equal(stale.bvid,undefined)
})
