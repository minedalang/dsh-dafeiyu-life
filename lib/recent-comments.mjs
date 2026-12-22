/**
 * 单一评论账本：新成功评论由 Python MCP 直接追加到 seen.md。
 * 旧版按天 @ 诊断仅用于一次性迁移，不再作为最近评论页面的实时第二数据源。
 * seen/YYYY-MM.md 是主账本的月度归档，不是另一套业务数据库。
 */
import { existsSync, readFileSync, readdirSync, statSync, appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bvToAv } from './bv-to-av.mjs'
import {normalizeRecallQueries} from './active-recall-contract.mjs'
import {normalizeRecallRequest} from './recall-request.mjs'
import { readConfirmedRecipients } from './confirmed-comment-recipients.mjs'

const BV = /BV[0-9A-Za-z]{10}/
const EXACT_BV = /^BV[0-9A-Za-z]{10}$/
const ID = /^\d{6,30}$/
const DATE = /20\d{2}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?(?:[+-]\d{2}:?\d{2}|Z)?)?/
const MAX_FILE_BYTES = 6 * 1024 * 1024

function safeRead(file) {
  try { return statSync(file).size > MAX_FILE_BYTES ? '' : readFileSync(file, 'utf8') }
  catch { return '' }
}
function names(dir, pattern, max) {
  try { return readdirSync(dir).filter(n=>pattern.test(n)).sort().reverse().slice(0,max) }
  catch { return [] }
}
function isoTime(t) {
  const found = DATE.exec(String(t || ''))
  return found ? found[0].replace(' ', 'T') : ''
}
function safeSnippet(x,max=120) {return String(x||'').replace(/[\r\n\x00-\x1f|]/g,' ').trim().slice(0,max)}
function idFrom(x) {
  const t=String(x||'').trim().replace(/^`|`$/g,'')
  if (ID.test(t)) return t
  return /(?:\brpid\b|评论\s*(?:ID|id))\s*[：:=#\s]*\s*(\d{6,30})/i.exec(t)?.[1]||''
}
function keyOf(row) {
  return row.rpid ? row.bvid+':'+row.rpid : row.bvid+':'+row.time+':'+row.kind+':no-id'
}
/** B站网页端评论定位参数。楼中楼必须同时具备根评论 root 与目标回复 rpid。 */
export function commentUrlForRecord(row) {
  const bvid = EXACT_BV.test(String(row?.bvid || '')) ? String(row.bvid) : ''
  const base = 'https://www.bilibili.com/video/' + bvid + '/'
  const rpid = ID.test(String(row?.rpid || '')) ? String(row.rpid) : ''
  if (!bvid || !rpid) return base
  const isReply = row?.kind === 'reply'
  const root = ID.test(String(row?.root || '')) ? String(row.root) : ''
  // 缺少根 ID 的旧楼中楼回执不能安全地伪造定位参数，降级为视频链接。
  if (isReply && !root) return base
  const params = new URLSearchParams()
  params.set('comment_on', '1')
  params.set('comment_root_id', isReply ? root : rpid)
  if (isReply) params.set('comment_secondary_id', rpid)
  return base + '?' + params.toString() + '#reply' + rpid
}
function recordFromSeen(line, inCommentSection) {
  const match=BV.exec(line)
  if (!match) return null
  const bvid=match[0]
  let rpid='',root='',time='',snippet='',kind='top'
  if (line.trim().startsWith('|')) {
    const cells=line.split('|').map(x=>x.trim()).slice(1,-1)
    const bi=cells.findIndex(x=>EXACT_BV.test(x))
    // 仅识别 BV 作为首列的评论行，不能把视频表的数字 UP 或标题误判成 rpid。
    if (bi===0 && cells.length>=4) {
      rpid=idFrom(cells[1])
      const missingId = cells[1]==='?' && /成功回执/.test(cells.slice(4).join(' '))
      if (!rpid && !missingId) return null
      root=idFrom(cells[2])
      kind=(root || cells[2]==='?')?'reply':'top'
      time=isoTime(cells[3])
      snippet=safeSnippet(cells[4],4096)
      const uidField=String(cells[5]||'')
      const uid=/^recipient_uid=([1-9]\d{0,18})$/.exec(uidField)?.[1]||''
      const recipientName=uid&&String(cells[6]||'').startsWith('recipient_name=')
        ?safeSnippet(cells[6].slice('recipient_name='.length),60):''
      const recipientComment=uid&&String(cells[7]||'').startsWith('recipient_comment=')
        ?safeSnippet(cells[7].slice('recipient_comment='.length),180):''
      const memeNameCell=cells.find(x=>x.startsWith('meme_image_name='))||''
      const memeStatusCell=cells.find(x=>x.startsWith('meme_status='))||''
      const memeName=memeNameCell.slice('meme_image_name='.length)
      const memeStatus=memeStatusCell.slice('meme_status='.length)
      const validMeme=memeStatus==='submitted_unverified' && memeName.length<=180 &&
        !/(^[/\\.]|\.\.|[\\\r\n\x00:]|https?:\/\/)/i.test(memeName)
      return {bvid,rpid,root,time,snippet,kind,source:'判重表',hasReceipt:true,
        ...(validMeme?{memeImageName:memeName,memeStatus:'submitted_unverified'}:{}),
        ...(kind==='reply'&&uid?{receiptRecipientUid:uid,receiptRecipientName:recipientName,
          receiptRecipientComment:recipientComment}:{})}
    }
  }
  // 兼容旧版 Agent 自由文本中记录的评论 ID。
  if (inCommentSection || /(?:rpid|评论\s*(?:ID|id))\s*[=:：#\s]*\d{6,30}/i.test(line)) {
    const tail=line.slice(match.index+bvid.length)
    rpid=idFrom(tail)||/^[\s|·，,:：-]*(\d{6,30})(?:\b|\s|\|)/.exec(tail)?.[1]||''
    root=/\broot\s*[:=：]\s*(\d{6,30})/i.exec(tail)?.[1]||''
    if (rpid) return {bvid,rpid,root,time:isoTime(line),snippet:safeSnippet(/(?:正文|摘要|内容)\s*[:：]\s*(.+)/.exec(line)?.[1]||''),kind:root?'reply':'top',source:'判重表',hasReceipt:true}
  }
  return null
}
function seenEntries(text) {
  const rows=[];let inCommentSection=false
  for(const line of String(text).split(/\r?\n/)) {
    const t=line.trim()
    if(/^#{1,6}\s*评论记录/.test(t)) {inCommentSection=true;continue}
    if(/^#{1,6}\s/.test(t)) {inCommentSection=false;continue}
    const row=recordFromSeen(line,inCommentSection)
    if(row)rows.push(row)
  }
  return rows
}
function seenFiles(stateDir) {
  return [join(stateDir,'seen.md'),...names(join(stateDir,'seen'),/^20\d{2}-\d{2}\.md$/,120).map(x=>join(stateDir,'seen',x))]
}
function ledgerRows(stateDir) {
  const byKey=new Map()
  for(const f of seenFiles(stateDir)) for(const row of seenEntries(safeRead(f))) {
    const key=keyOf(row),old=byKey.get(key)
    if(!old){byKey.set(key,row);continue}
    if((row.snippet||'').length>(old.snippet||'').length)old.snippet=row.snippet
    // Duplicate receipts in monthly archives may be incomplete; never merge
    // an image marker from a different rpid (the key already includes rpid).
    if(!old.memeImageName&&row.memeImageName){old.memeImageName=row.memeImageName;old.memeStatus=row.memeStatus}
    if(!old.time&&row.time)old.time=row.time
    if(!old.root&&row.root)old.root=row.root
    if(row.kind==='reply')old.kind='reply'
    if(old.receiptRecipientUid&&row.receiptRecipientUid&&old.receiptRecipientUid!==row.receiptRecipientUid){
      old.receiptRecipientConflict=true
      delete old.receiptRecipientUid;delete old.receiptRecipientName;delete old.receiptRecipientComment
    }else if(!old.receiptRecipientConflict&&!old.receiptRecipientUid&&row.receiptRecipientUid){
      old.receiptRecipientUid=row.receiptRecipientUid
      old.receiptRecipientName=row.receiptRecipientName
      old.receiptRecipientComment=row.receiptRecipientComment
    }
  }
  return byKey
}
function diagnosticsEntries(text, filenameDay) {
  const rows=[]
  for(const line of String(text).split(/\r?\n/)) {
    if(!line||line.length>12000)continue
    let x;try{x=JSON.parse(line)}catch{continue}
    if(!x||x.success!==true||!EXACT_BV.test(String(x.bvid||'')))continue
    const kind=x.kind==='reply'?'reply':x.kind==='top'?'top':''
    if(!kind)continue
    const rpid=ID.test(String(x.rpid||''))?String(x.rpid):''
    rows.push({bvid:x.bvid,rpid,kind,time:isoTime(x.time)||isoTime(x.day)||filenameDay})
  }
  return rows
}
/**
 * 升级时执行一次：把旧版只有诊断回执的成功评论补入唯一账本。
 * 无正文/无楼中楼 root 的旧事件如实标识，不冒充 B站公开可见。
 * 标记写在追加完成之后；即使进程中途退出，下一次也会按键去重。
 */
export function migrateCommentReceipts(stateDir) {
  const marker=join(stateDir,'comment-ledger-import-v1.json')
  if(existsSync(marker))return {skipped:true,added:0}
  const seen=ledgerRows(stateDir)
  const diagDir=join(stateDir,'mention-diagnostics')
  let added=0,skipped=0;const extra=[]
  for(const filename of names(diagDir,/^20\d{2}-\d{2}-\d{2}\.jsonl$/,365)) {
    const day=filename.slice(0,10)
    for(const row of diagnosticsEntries(safeRead(join(diagDir,filename)),day)) {
      const key=keyOf(row)
      if(seen.has(key)){skipped++;continue}
      seen.set(key,row)
      const timestamp=row.time.replace('T',' ')||day
      const root=row.kind==='reply'?'?':'0'
      const note=row.rpid?'（历史成功回执，未存正文）':'[成功回执·无评论ID] （历史记录）'
      extra.push('| '+[row.bvid,row.rpid||'?',root,timestamp,note].join(' | ')+' |')
      added++
    }
  }
  if(extra.length) {
    appendFileSync(join(stateDir,'seen.md'),'\n## 评论记录（历史成功回执补全；未经公开复核）\n\n'+extra.join('\n')+'\n','utf8')
  }
  writeFileSync(marker,JSON.stringify({version:1,completedAt:new Date().toISOString(),added,skipped},null,2)+'\n','utf8')
  return {skipped:false,added}
}
/** One receipt-keyed identity view across owner/friend Agent and ordinary
 * comment interactions. No diagnostic log is a source of public comment rows.
 * Conflicting UID claims must fail closed: never associate a foreign nickname
 * or UID with a real outgoing comment, even if another file looked convincing.
 */
function replyLabels(stateDir, recipientMetadataDir=stateDir, ledger=null) {
  const map=new Map()
  function add(key,{nickname='',uid='',original=''}={},source='') {
    if(!/^BV[0-9A-Za-z]{10}:[1-9]\d{5,29}$/.test(String(key)))return
    const candidateUid=/^[1-9]\d{0,18}$/.test(String(uid||''))?String(uid):''
    const candidateName=safeSnippet(nickname,60)
    const candidateOriginal=safeSnippet(original,420)
    if(!candidateUid&&!candidateName&&!candidateOriginal)return
    const old=map.get(key)
    if(old?.identityStatus==='conflict')return
    if(old?.uid&&candidateUid&&old.uid!==candidateUid){
      // Fail closed rather than choose a UID from one of the two files.
      map.set(key,{uid:'',nickname:'',original:'',identityStatus:'conflict',identitySource:''})
      return
    }
    if(old?.uid&&!candidateUid){
      // An unbound nickname may belong to someone else: do not mix it into
      // already verified UID data just because an outgoing rpid matches.
      return
    }
    if(!old?.uid&&candidateUid){
      // Do not carry a name-only candidate into a verified UID claim.
      map.set(key,{uid:candidateUid,nickname:candidateName,original:candidateOriginal,
        identityStatus:'recorded',identitySource:source})
      return
    }
    if(old&&!old.uid&&!candidateUid&&old.nickname&&candidateName&&old.nickname!==candidateName){
      map.set(key,{uid:'',nickname:'',original:'',identityStatus:'conflict',identitySource:''})
      return
    }
    map.set(key,{
      uid:old?.uid||candidateUid,
      nickname:old?.nickname||candidateName,
      original:old?.original||candidateOriginal,
      identityStatus:'recorded',identitySource:old?.identitySource||source
    })
  }
  // Python MCP, including Headless and direct main Session calls, writes
  // platform-verified recipient fields into the canonical outgoing receipt.
  // These must be matched to that exact BV+outgoing rpid, never to a thread
  // root or a similarly named person.
  for(const row of (ledger||ledgerRows(stateDir)).values()){
    const key=row.bvid+':'+row.rpid
    if(row.receiptRecipientConflict){
      map.set(key,{uid:'',nickname:'',original:'',identityStatus:'conflict',identitySource:''})
    }else if(row.kind==='reply'&&row.receiptRecipientUid){
      add(key,{uid:row.receiptRecipientUid,nickname:row.receiptRecipientName,
        original:row.receiptRecipientComment},'发送回执·平台核验接收人')
    }
  }
  // Both Agent paths write to this durable index when B站 confirms the outgoing
  // rpid. Missing/corrupt optional metadata must not prevent listing seen.md.
  // Since v2.6.1 the transport writers live in accounts/<UID>/runtime, while
  // the public seen.md ledger lives in the root. Read both the active account's
  // index and the old root index (exact BV+outgoing-rpid keys only).
  for(const dir of [...new Set([recipientMetadataDir,stateDir])])try{
    for(const [key,row] of Object.entries(readConfirmedRecipients(dir)))
      add(key,{nickname:row.name,uid:row.uid,original:row.comment},'已确认发送回执索引')
  }catch{/* unavailable index; remaining sources are still useful */}
  for(const dir of [...new Set([recipientMetadataDir,stateDir])])try {
    const state=JSON.parse(safeRead(join(dir,'comment-interact-state.json'))||'{}')
    const rows=Array.isArray(state?.replyRecords)?state.replyRecords:[]
    for(const row of rows.slice(-12000)) {
      const bvid=EXACT_BV.test(String(row?.bvid||''))?String(row.bvid):''
      const rpid=idFrom(row?.outboundRpid||'')
      if(!bvid||!rpid)continue
      add(bvid+':'+rpid,{nickname:row.recipientName,uid:row.recipientUid||row.uid,
        original:row.recipientComment},'普通评论回复记录')
    }
    for(const [key,row] of Object.entries(state?.replyLabels||{}).slice(-30000))
      add(key,{nickname:row?.recipientName,uid:row?.recipientUid,
        original:row?.recipientComment},'普通评论持久身份表')
  }catch{/* old/corrupt generic state; never guess */}
  // Legacy owner/friend Agent entries were kept separate. Their verified UID
  // is embedded in a platform-checked incoming event key; sent + outbound rpid
  // is required before enriching an exact existing seen.md receipt.
  for(const dir of [...new Set([recipientMetadataDir,stateDir])])try {
    const owner=JSON.parse(safeRead(join(dir,'owner-comment-agent.json'))||'{}')
    for(const row of (Array.isArray(owner?.items)?owner.items:[]).slice(-250)) {
      if(row?.replyStatus!=='sent')continue
      const bvid=EXACT_BV.test(String(row.bvid||''))?String(row.bvid):''
      const rpid=idFrom(row.replyRpid||'')
      const verifiedUid=/^([1-9]\d{0,18}):/.exec(String(row.key||''))?.[1]||''
      if(!bvid||!rpid||!verifiedUid)continue
      const recordedUid=String(row.recipientUid||'')
      if(recordedUid&&recordedUid!==verifiedUid)continue
      add(bvid+':'+rpid,{nickname:row.recipientName,uid:verifiedUid,
        original:row.recipientComment},'主人／好友历史 Agent 回执')
    }
  }catch{/* missing old Agent state; never guess */}
  return map
}
/** 管理中心只认主判重表及其归档；完全不扫描诊断文件。 */
export function recentComments(stateDir,{limit=50,offset=0,day='',kind='',search='',recipientMetadataDir=stateDir,visibilityFor=()=>null}={}) {
  limit=Math.max(1,Math.min(200,Math.trunc(Number(limit))||50))
  offset=Math.max(0,Math.min(100000,Math.trunc(Number(offset))||0))
  day=/^20\d{2}-\d{2}-\d{2}$/.test(String(day||''))?String(day):''
  kind=['top','reply'].includes(String(kind||''))?String(kind):''
  const verifiedLedger=ledgerRows(stateDir)
  const all=[...verifiedLedger.values()]
  all.sort((a,b)=>(b.time||'').localeCompare(a.time||'')||b.bvid.localeCompare(a.bvid))
  const days=[...new Set(all.map(x=>x.time.slice(0,10)).filter(x=>/^20\d{2}-\d{2}-\d{2}$/.test(x)))].sort().reverse()
  const byDay=day?all.filter(x=>x.time.startsWith(day)):all
  const labels=replyLabels(stateDir,recipientMetadataDir,verifiedLedger)
  const query=String(search||'').trim().toLocaleLowerCase().slice(0,120)
  // Search BEFORE pagination over the same verified local receipt ledger.
  // Recipient metadata enriches existing confirmed receipts only; it does not
  // introduce unverified comments or mix another account's history.
  const matches=query?byDay.filter(r=>{
    const m=labels.get(r.bvid+':'+r.rpid)||{}
    return [r.bvid,r.rpid,r.root,r.snippet,r.time,r.source,r.memeImageName,
      r.kind==='reply'?m.nickname:'',r.kind==='reply'?m.uid:'',
      r.kind==='reply'?m.original:''].some(value=>String(value??'').toLocaleLowerCase().includes(query))
  }):byDay
  const filtered=kind?matches.filter(x=>x.kind===kind):matches
  const replyRows=matches.filter(x=>x.kind==='reply')
  const counts={seen:matches.length,top:matches.filter(x=>x.kind==='top').length,
    reply:replyRows.length,diagnostic:0,withoutId:filtered.filter(x=>!x.rpid).length,
    unknownRecipientUid:replyRows.filter(x=>!labels.get(x.bvid+':'+x.rpid)?.uid).length,
    identityConflicts:replyRows.filter(x=>labels.get(x.bvid+':'+x.rpid)?.identityStatus==='conflict').length}
  const visibilityCounts={observed:0,notFound:0,notPublic:0,unavailable:0,unchecked:0}
  for(const row of filtered){
    const status=visibilityFor(row)?.status
    const key=({'public-observed':'observed','not-found':'notFound','not-public':'notPublic','identity-mismatch':'unavailable','unavailable':'unavailable'})[status]||'unchecked'
    visibilityCounts[key]++
  }
  const rows=filtered.slice(offset,offset+limit).map(r=>{
    const meta=labels.get(r.bvid+':'+r.rpid)||{};
    return {...r,aid:bvToAv(r.bvid),commentVisibility:visibilityFor(r)||{status:'unchecked'},
      recipientName:r.kind==='reply'?(meta.nickname||''): '',
      recipientUid:r.kind==='reply'?(meta.uid||''): '',
      recipientComment:r.kind==='reply'?(meta.original||''): '',
      recipientIdentityStatus:r.kind==='reply'?(meta.identityStatus||'unavailable'):'not-applicable',
      recipientIdentitySource:r.kind==='reply'?(meta.identitySource||''):'',
      url:commentUrlForRecord(r),canJumpToComment:Boolean(r.rpid && (r.kind!=='reply' || ID.test(String(r.root||''))))};
  })
  return {ok:true,total:filtered.length,offset,limit,days,counts,visibilityCounts,rows,
    note:'评论主记录来自 seen.md 及其月度归档；旧成功回执升级时一次性导入。成功回执不等于 B站 已公开展示。'}
}

/** 已证实是本账号发出的评论 ID。只用本地主账本，不做线上推断。
 * 数据不完整时宁愿返回空，避免把别人的评论当成自己的。
 */
export function ownCommentTargets(stateDir) {
  const top=new Set(), nested=new Set();
  for (const x of ledgerRows(stateDir).values()) {
    if (!x.rpid || !/^\d{6,30}$/.test(x.rpid)) continue;
    if (x.kind==='reply') nested.add(x.rpid);
    else top.add(x.rpid);
  }
  return {top,nested};
}

/** dev.22 — read-only search across the SAME authoritative confirmed-comment
 * ledger (including monthly seen/ archives). Callers MUST validate the current
 * Bilibili account and owner UID before invoking; cutoff prevents old-account
 * entries from being attributed to the newly logged-in account. No DM/history,
 * audit logs, recipient metadata or archived/forgotten memory is consulted.
 * A receipt proves local platform acceptance, NOT present-day public visibility.
 */
export function searchVerifiedPublicComments(stateDir,{query='',bvid='',threadRoot='',beforeAt=Date.now(),oldestAt=0,limit=6,timeZone}={}){
  const exactBV=EXACT_BV.test(String(bvid||''))?String(bvid):''
  const root=ID.test(String(threadRoot||''))?String(threadRoot):''
  const upper=Number(beforeAt),cut=Number(oldestAt)||0
  if(!Number.isFinite(upper)||upper<=0||cut<0||cut>=upper)return {ok:false,reason:'invalid-time-scope',items:[]}
  const structured=query&&typeof query==='object'&&!Array.isArray(query)
  const request=structured?normalizeRecallRequest(query,{now:upper,timeZone}):null
  if(structured&&!request)return {ok:false,reason:'invalid-recall-request',items:[]}
  const queries=normalizeRecallQueries(structured?request.queries:query)
  // An empty string remains the legacy bounded recent-browse request. An
  // explicit model-authored array with no valid term must fail closed.
  if(Array.isArray(query)&&!queries.length)return {ok:false,reason:'memory-query-missing',items:[]}
  const wordSets=(queries.length?queries:['']).map(request=>{
    const stripped=request.toLowerCase().replace(/BV[0-9A-Za-z]{10}/gi,' ').replace(/(?:鱼鱼|大肥鱼|你|我|我们|的|吗|呢|吧|什么|哪句|那句|这句|之前|以前|曾经|最近|当时|过去|记得|还记得|说过|发过|写过|回复过|评论|妙评|神评|秒评|夸过|回复|哪条|查询|查找|帮我|看看|那条|一个|一下|到底|具体|提到|关于|有没|有没有|内容|是什么|怎么|谁|在)/g,' ')
    return [...new Set((stripped.match(/[\p{Script=Han}]{2,}|[a-z0-9]{3,}/gu)||[]).flatMap(t=>t.length>5&&/^[\p{Script=Han}]+$/u.test(t)?[t,...Array.from({length:t.length-1},(_,i)=>t.slice(i,i+2))]:[t]))].slice(0,18)
  })
  // Empty terms in one model alternative must not silently disable every
  // other alternative's filter. For explicit model query arrays, do not
  // downgrade a vague query to an all-history browse.
  const searchSets=wordSets.filter(words=>words.length)
  if(Array.isArray(query)&&!searchSets.length)return {ok:true,items:[],matched:0,scope:exactBV?'current-video':'current-account',source:'confirmed-comment-ledger'}
  const rows=[]
  for(const row of ledgerRows(stateDir).values()){
    if(row.hasReceipt!==true||!EXACT_BV.test(String(row.bvid||''))||!ID.test(String(row.rpid||''))||!['top','reply'].includes(row.kind))continue
    if(exactBV&&row.bvid!==exactBV)continue
    if(root&&row.rpid!==root&&row.root!==root)continue
    // Day-only rows on the exact account cutover day are ambiguous. Fail closed.
    const stamp=String(row.time||''),at=Date.parse(stamp)
    if(!/^20\d{2}-\d{2}-\d{2}/.test(stamp)||!Number.isFinite(at)||at>upper||at<cut||
      (cut&&stamp.length===10&&stamp===new Date(cut).toISOString().slice(0,10)))continue
    // Confirmed receipt rows retain their original calendar day; do not infer
    // an event's day from its later ledger insertion or from vector similarity.
    // Offset/Z timestamps describe a real instant: compare with the request's
    // host-selected timezone boundaries, not the first ten characters of the
    // original timestamp (those may be a different calendar day). Historical
    // timestamps without an offset have only a recorded calendar day, so
    // retain that day-level comparison without inventing a timezone.
    if(request?.time){
      const hasOffset=/[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})$/i.test(stamp)
      if(hasOffset?(at<request.time.start||at>=request.time.end):
        (stamp.slice(0,10)<request.time.fromDay||stamp.slice(0,10)>request.time.toDay))continue
    }
    const summary=safeSnippet(row.snippet,260)
    if(!summary||summary==='[成功回执·无评论ID]'||/历史成功回执，未存正文/.test(summary))continue
    const haystack=(summary+' '+row.bvid).toLowerCase()
    const scores=searchSets.map(words=>words.filter(w=>haystack.includes(w)).reduce((n,w)=>n+w.length,0))
    if(searchSets.length&&scores.every(score=>score===0)&&!request?.time)continue
    const score=Math.max(0,...scores)
    rows.push({id:'public-comment:'+row.bvid+':'+row.rpid,kind:row.kind==='top'?'public-top-comment':'public-reply',
      bvid:row.bvid,at:stamp,summary,source:'confirmed-comment-ledger',
      evidence:'本地成功回执，未在本轮回查平台可见性',_score:score})
  }
  rows.sort((a,b)=>b._score-a._score||String(b.at).localeCompare(String(a.at)))
  return {ok:true,items:rows.slice(0,Math.max(1,Math.min(8,Math.trunc(Number(limit))||6))).map(({_score,...row})=>row),
    matched:rows.length,scope:exactBV?'current-video':'current-account',source:'confirmed-comment-ledger'}
}
