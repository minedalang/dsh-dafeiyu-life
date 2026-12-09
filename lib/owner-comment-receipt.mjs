import {commentUrlForRecord} from './recent-comments.mjs'

/**
 * The bundled Python bili_reply_manual tool reports a confirmed acceptance as
 * {ok:true, action:'reply'|'comment', receipt:{success:true, rpid|rpid_str}}.
 * It does NOT return a top-level `sent` flag. Keep acknowledgement validation
 * strict: only an explicit positive platform receipt can mark a send as sent.
 */
export function confirmedOwnerCommentReceipt(value, action) {
  const expected = action === 'reply' ? 'reply' : 'comment'
  if (!value || typeof value !== 'object' || value.ok !== true || value.action !== expected ||
      value.receipt?.success !== true) return {ok:false, rpid:''}
  const receipt = value.receipt
  const rawId = receipt.rpid_str || receipt.rpid || value.rpid_str || value.rpid
  const id = String(rawId ?? '').trim()
  return {ok:true, rpid:/^[1-9]\d{0,29}$/.test(id)?id:''}
}

/** Present only facts from the current manual video-comment attempt. */
export function chatCommentResult(value, args) {
  let row = value
  if (typeof row === 'string') {
    try { row = JSON.parse(row) } catch { row = null }
  }
  const kind = Number(args?.rpid) > 0 ? 'reply' : 'comment'
  const receipt = confirmedOwnerCommentReceipt(row, kind)
  if (receipt.ok && row.bvid === args?.bvid && /^BV[0-9A-Za-z]{10}$/.test(row.bvid)) {
    const rawId = row.receipt.rpid_str || row.receipt.rpid || row.rpid_str || row.rpid
    const root = row.receipt.root || args.root || args.rpid
    const precise = id => typeof id !== 'number' || Number.isSafeInteger(id)
    const link = receipt.rpid && precise(rawId) && (kind !== 'reply' || precise(root))
      ? commentUrlForRecord({bvid:row.bvid,kind,rpid:receipt.rpid,root}) : ''
    return {...row, commentStatus:'accepted', message:'B站已接受这条' + (kind === 'reply' ? '回复。' : '评论。'),
      commentUrl:link.includes('#reply') ? link : null}
  }
  const incomplete = (commentStatus, message) => ({...row,ok:false,commentStatus,message,error:message,commentUrl:null})
  switch (row?.reason) {
    case 'owner-turn-target-required':
      return incomplete('needs-details','尚未提交。请指明要评论的视频或回复对象，以及正文，也可以明确委托大肥鱼拟写。')
    case 'life-owner-write-defer': return incomplete('deferred','大肥鱼决定稍后考虑，本次未提交评论。')
    case 'life-owner-write-skip': return incomplete('skipped','大肥鱼决定跳过，本次未提交评论。')
    case 'life-owner-write-already-considered': return incomplete('already-considered','本轮已经考虑过这项操作，本次未重复提交。')
    case 'life-owner-write-scope-changed':
    case 'owner-work-scope-changed': return incomplete('scope-changed','会话或账号已变化，请在原会话核对评论结果。')
  }
  if (row?.already || row?.limit) return incomplete('not-submitted', row.error)
  if (row?.ok === true || row?.no_retry || row?.submitted || !row)
    return incomplete('unconfirmed','评论结果未确认。请先在 B站核对，避免重复发送。')
  return incomplete('not-submitted',row.error || '未取得评论结果。')
}
