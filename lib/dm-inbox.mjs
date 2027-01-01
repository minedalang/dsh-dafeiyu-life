import {classifyPollFailure} from './network-poll-backoff.mjs'
import {readUidList} from './uid-labels.mjs'
import {verifiedBiliImageUrl} from './incoming-image-vision.mjs'
/** 把项目现有 lib/dm.mjs 的会话/消息结构转成自动回复引擎的结构。
 * 不读取陌生平台接口，不给消息中的文字任何工具调用权限。
 */
const uidOf = (v) => {
  const s = String(v ?? '').trim()
  return /^[1-9]\d{0,18}$/.test(s) ? s : ''
}

export function parseDmWhitelist(text) {
  return new Set(Array.isArray(text) ? text.map(uidOf).filter(Boolean) : [...readUidList(text).keys()])
}

const epochMs = (t) => {
  const value = Number(t)
  if (!Number.isSafeInteger(value) || value <= 0) return 0
  return value < 1e11 ? value * 1000 : value
}

// A platform throttle is shared by the inbox endpoints. Continuing to read
// other conversations after one -509/429 only spends more of the same budget
// and can turn one rejected request into a burst of rejected requests.
const isPlatformReadThrottle = error => {
  if (error?.name === 'BiliReadDeferredError') return true
  const text=String(error?.message||error||'')
  return /(?:HTTP\s*(?:403|412|429)|code\s*[=:：]?\s*-?(?:352|412|429|509)|请求过于频繁|请求频繁|rate.?limit|too many requests|验证码|风控)/i.test(text)
}

// The existing page adapter uses integer sequence numbers (not message keys or
// timestamps) for an exclusive paging cursor. Legacy window rows still work
// as before when they cannot prove this anchor.
const sequenceWindow=msgs=>{
  if(!Array.isArray(msgs))return null
  const seq=msgs.map(m=>typeof m?.key==='string'&&m.key.startsWith('seq:')?Number(m.key.slice(4)):NaN)
  if(seq.some((n,i)=>!Number.isSafeInteger(n)||n<=0||msgs[i].key!=='seq:'+n||i>0&&n<=seq[i-1]))return null
  return seq
}

export async function collectDmInbox({ sessions, ownUid, whitelist = [], readConversation, readHistoryPage=null, maxSessions = 40, shouldRead=()=>true, onRead=()=>{}, priorityUid='', knownContactUids=[], preferKnown=false, priorityTried=null, now = Date.now, logger = console, failClosed=false, detailQueue=null, stageQueueCompletion=false, discoveryScope=null, isDiscovered=()=>false, coverageBoundary=null, onScanProgress=()=>{}, onConversation=()=>{}, spacingMs=0, wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)) }) {
  const self = uidOf(ownUid)
  if (!self) throw new Error('B站登录 UID 缺失，不能判断自己发送的消息')
  if (!Array.isArray(sessions)) throw new TypeError('私信会话列表不是数组')
  if (typeof readConversation !== 'function') throw new TypeError('缺少私信读取函数')
  const allow = parseDmWhitelist(whitelist)
  const known=new Set(knownContactUids.map(uidOf).filter(Boolean))
  // 未读、两天内活跃、白名单会话均参与扫描，减少后台请求数量。
  // 白名单和未读会话优先，旧会话没有新消息就不主动请求。
  const recent = now() - 2 * 86400_000
  const eligible = sessions.filter(s => {
    const uid = uidOf(s?.uid)
    return uid && uid !== self && (detailQueue?.hasPending?.(uid)===true ||
      (s.hintOnly!==true&&(Number(s.unread)>0||epochMs(s.lastTs)>=recent||allow.has(uid)||isDiscovered(s))))
  })
  // A bounded discovery batch must drain before unchanged safety rescans
  // re-enter it. Newly changed sessions remain eligible immediately.
  const continuing=eligible.some(s=>detailQueue?.hasPending?.(s.uid))
  const candidates=eligible.filter(s=>shouldRead(s,{continuing,queued:detailQueue?.hasPending?.(s.uid)===true})).sort((a, b) => {
    const score=s=>(uidOf(s.uid)===uidOf(priorityUid)?10:0)+((s.hintOnly===true||Number(s.unread)>0)?(known.has(uidOf(s.uid))?4:2):0)+(allow.has(uidOf(s.uid))?1:0)
    const aScore=score(a),bScore=score(b)
    return bScore - aScore || Number(b.lastTs) - Number(a.lastTs)
  })
  const limit = Math.max(1, Math.min(100, Number(maxSessions) || 40))
  if (candidates.length > limit) logger.warn?.(`私信会话数为 ${candidates.length}，本轮最多检查 ${limit} 个，其余保留待扫描`)
  const remaining=new Set(candidates.map(s=>uidOf(s.uid)))
  const selected = detailQueue ? detailQueue.select(candidates,limit,{scope:discoveryScope,priorityUids:preferKnown?candidates.filter(s=>(s.hintOnly===true||Number(s.unread)>0)&&(known.has(uidOf(s.uid))||uidOf(s.uid)===uidOf(priorityUid))&&priorityTried?.get(uidOf(s.uid))!==JSON.stringify([s.lastTs,s.unread])).map(s=>uidOf(s.uid)):[]}) : candidates.slice(0,limit)
  const interval = Math.max(0,Math.min(5000,Number(spacingMs)||0))
  const rows = []
  let failedReads=0,networkErrors=0
  for (const [index,s] of selected.entries()) {
    // Serial detail requests; the delay is between starts, not a parallel batch.
    if(index>0 && interval>0)await wait(interval)
    const uid = uidOf(s.uid)
    priorityTried?.set(uid,JSON.stringify([s.lastTs,s.unread]))
    const readToken=detailQueue?.readToken?.(uid)
    const boundary=typeof coverageBoundary==='function'?epochMs(coverageBoundary(s)):0
    const historyEnabled=stageQueueCompletion&&boundary>0&&typeof readHistoryPage==='function'
    const history=historyEnabled?detailQueue?.readHistory?.(uid,s,readToken,boundary):null
    const resumeHistory=history&&history.stop===null&&!readToken?.lastFailure
    try {
      if(resumeHistory){
        // One older page replaces (never adds to) this existing detail slot.
        // Inspection never passes old messages to onConversation / rows / onRead.
        const page=await readHistoryPage(uid,history.nextEndSeqno)
        const seq=sequenceWindow(page?.messages)
        if(!seq||typeof page.complete!=='boolean'||!page.complete&&!seq.length||
           seq.some(n=>n>=history.nextEndSeqno)||page.oldestSeqno!==(seq[0]??null)||page.newestSeqno!==(seq.at(-1)??null)||
           page.nextEndSeqno!==(page.complete?null:seq[0])||page.messages.some(m=>!epochMs(m.ts)||typeof m.fromMe!=='boolean'))
          throw Object.assign(Error('私信历史分页证据无效，保留原待查状态'),{code:'dm-detail-invalid-window'})
        const stop=page.messages.some(m=>epochMs(m.ts)<=boundary)?'boundary-observed':page.complete?'terminal-observed':null
        const staged=detailQueue.stageHistory(uid,s,readToken,boundary,{...history,nextEndSeqno:stop?null:page.nextEndSeqno,inspectedPages:history.inspectedPages+1,stop})
        if(staged&&stop)logger.warn?.('私信历史分页已观察到边界或终页；历史可见性未经核验，保留原接收缺口')
        continue
      }
      const msgs = await readConversation(uid)
      if (!Array.isArray(msgs)) throw new Error('消息接口没有返回数组')
      // The endpoint returns only a bounded recent window. If the unread
      // count exceeds that window, do not claim the session is fully checked;
      // leave it eligible for a subsequent pass and emit an explicit warning.
      // Only the separate bounded history inspection may examine older pages.
      const keys=new Set()
      const valid=msgs.every(m=>{
        const key=m?.key
        if(typeof m?.fromMe!=='boolean'||!epochMs(m.ts)||!key||
           (typeof key!=='string'&&!(Number.isSafeInteger(key)&&key>0))||String(key)==='0'||String(key).length>100||keys.has(String(key)))return false
        keys.add(String(key));return true
      })
      const incomingCount=msgs.filter(m=>m?.fromMe===false).length
      // A full window entirely newer than the last durable session boundary
      // cannot prove continuity even when another device already cleared unread.
      const hasTrustedBoundary=typeof coverageBoundary==='function'
      const gap=valid&&msgs.length>=50&&boundary>0&&Math.min(...msgs.map(m=>epochMs(m.ts)))>boundary
      const complete=valid&&!gap&&(s.hintOnly===true&&s.unread===undefined?msgs.length>0:Number(s.unread)<=incomingCount)
      // A malformed response must never become a receipt or advance coverage.
      if(!valid){if(failClosed)throw Error('私信详情身份或编号无效');detailQueue?.defer(uid,{coverage:'invalid-window'});logger.warn?.('私信详情存在不完整身份或重复消息编号；保留待查会话');continue}
      if(gap)logger.warn?.('私信最近50条未覆盖最后确认边界；保留历史缺口，未推进游标')
      else if(!complete)logger.warn?.(`私信会话报告 ${Number(s.unread)} 条未读，但本轮仅取得 ${incomingCount} 条入站消息；未推进游标，可能需要人工检查历史会话`)
      for (const m of msgs) {
        // A durable per-contact session timestamp is the arrival boundary.
        // A changed message-key representation must not turn older history
        // into fresh work. When no prior boundary exists, the first detail
        // read is a baseline only; a later poll can admit messages newer than it.
        // Ambiguous same-second messages are held too (strictly greater only).
        if (m.fromMe !== false || !m.key || !epochMs(m.ts)) continue
        if(hasTrustedBoundary&&(!boundary||epochMs(m.ts)<=boundary))continue
        if (!String(m.text || '').trim() || String(m.text) === '[非文字消息]') continue
        rows.push({
          senderUid: uid,
          senderName: String(s.nickname||'').slice(0,60),
          messageId: `${uid}:${String(m.key).slice(0, 100)}`,
          timestampMs: epochMs(m.ts),
          text: String(m.text).slice(0, 4000),
          incoming: true,
          system: ![1, 2, 7, 13, 14].includes(Number(m.kind) || 1),
          ...(Number(m.kind)===2&&verifiedBiliImageUrl(m.imageUrl)?{imageUrl:verifiedBiliImageUrl(m.imageUrl)}:{}),
        })
      }
      // Same authenticated detail response, ephemeral context only. Never feed
      // outgoing messages into the incoming/deduplication path.
      onConversation(uid,msgs,{complete})
      // Record the fetch only AFTER every supported message was normalized.
      // A malformed row must never advance either the cursor or durable queue.
      if(complete){if(!s.hintOnly||Number.isSafeInteger(s.unread)&&Number.isSafeInteger(s.lastTs))onRead(s,{historyCoverage:msgs.length>=50?'window-limit':'unknown'});const settled=stageQueueCompletion?detailQueue?.stageComplete(uid,s,readToken):detailQueue?.complete(uid,s,readToken);if(settled!==false)remaining.delete(uid)}
      else {
        // Start from the verified recent window, only when an earlier committed
        // boundary exists. Keep first-baseline and legacy array behavior intact.
        const seq=gap&&historyEnabled?sequenceWindow(msgs):null
        if(seq?.length&&Number.isSafeInteger(s.lastTs)&&s.lastTs>0&&Number.isSafeInteger(s.unread)&&s.unread>=0){
          const old=history&&history.headOldestSeqno===seq[0]&&history.headNewestSeqno===seq.at(-1)?history:null
          const staged=detailQueue?.stageHistory?.(uid,s,readToken,boundary,old||{headOldestSeqno:seq[0],headNewestSeqno:seq.at(-1),nextEndSeqno:seq[0],inspectedPages:0,stop:null})
          if(!staged&&detailQueue?.readToken?.(uid)===readToken)detailQueue?.defer(uid,{coverage:'window-gap'})
        }else detailQueue?.defer(uid,{coverage:'window-gap'})
      }
    } catch (e) {
      // A platform throttle or shared-budget deferral is not a per-contact
      // failure: stop this entire inbox sweep immediately. Ordinary transport
      // failures may still allow other sessions to be checked; the targeted
      // fast lane remains fail-closed for every error.
      if(e?.name==='BiliReadDeferredError')throw e
      if(failClosed||isPlatformReadThrottle(e))
        throw new Error('私信读取暂停：'+String(e?.message||e).slice(0,150),{cause:e})
      // Targeted failures are logged once by the poller with its scan source.
      failedReads++
      if(classifyPollFailure(e)==='network')networkErrors++
      if(!resumeHistory||detailQueue?.readToken?.(uid)===readToken)detailQueue?.defer(uid,{coverage:e?.code==='dm-detail-invalid-window'?'invalid-window':'read-failed'})
    }
  }
  if(failedReads)logger.warn?.(`本轮有 ${failedReads} 个私信会话读取未完成，保留待查${networkErrors?'（network errors: '+networkErrors+'）':''}`)
  onScanProgress({remaining:remaining.size})
  return rows
}
