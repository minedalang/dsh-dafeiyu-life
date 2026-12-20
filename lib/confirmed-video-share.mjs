/** dev.29: a sent Life video DM is a recipient-scoped conversation fact.
 * This reads the existing social-intentions ledger; it is NOT a second memory.
 * Never recover an untagged legacy item through an inferred account identity.
 */
import {existsSync,lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {verifiedLifeActionEvent,physicalDmLinkProof} from './life-action-memory.mjs'

const BV=/^BV[0-9A-Za-z]{10}$/
const UID=/^[1-9]\d{0,18}$/
const TAG=/^[a-f0-9]{16}$/
const DAY=86_400_000
const clean=(x,n=120)=>String(x??'').replace(/[\x00-\x1f\x7f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,n)
const requestLink=text=>/(?:链接|网址|地址|BV号|发(?:给|我|下|一下)|给我.{0,8}看看|怎么(?:打开|看)|分享.{0,6}那(?:条|个))/.test(String(text||''))
// A natural reference to a previous recommendation is also recall intent;
// it must not be limited to an immediately following “give me the link”.
const requestPastShare=text=>/(?:上次|之前|以前|前几天|那次|你曾|你给我|鱼鱼给我).{0,35}(?:推荐|分享).{0,26}(?:视频|那条|那部|那个|BV|链接|看的|作品|$)|(?:推荐|分享).{0,24}(?:给我|我的|过的).{0,18}(?:视频|那条|那个|$)/i.test(String(text||''))
const STOP=/上次|之前|以前|前几天|那次|你曾|你给我|鱼鱼给我|推荐|分享|过的|那个|这条|那条|这部|那部|视频|链接|网址|给我|看看|看下|一下|记得|还记得|是什么|叫什么|我想|想看|找到|可以|能不能|发来|发我|发给我|的|了|吗|呀|呢|啊|不/g
const titleTerms=text=>{const t=String(text||'').normalize('NFKC').toLowerCase().replace(STOP,' ').replace(/BV[A-Za-z0-9]{10}/g,' ')
 return [...new Set((t.match(/[a-z0-9]{3,}|[\u3400-\u9fff]{2,}/g)||[]).filter(x=>x.length>=2))].slice(0,10)}
export const verifiedBiliVideoUrl=bvid=>BV.test(String(bvid||''))?'https://www.bilibili.com/video/'+bvid:''
export function attachVerifiedBiliVideoUrl(text,bvid,{limit=230}={}){
 const url=verifiedBiliVideoUrl(bvid)
 if(!url)throw Error('不能给没有核验 BV 的推荐补链接')
 const value=clean(text,Math.max(1,limit))
 // A model-provided different video URL must never survive a trusted-link attachment.
 const links=[...value.matchAll(/(?:https?:\/\/)?(?:www\.)?bilibili\.com\/video\/(BV[0-9A-Za-z]{10})/gi)]
 if(links.some(m=>m[1]!==bvid))throw Error('推荐草稿中的视频链接与真实 BV 不一致')
 if(value.includes(url))return value
 // No model controls the link bytes; trim only the prose to fit the DM limit.
 const allowance=Math.max(0,limit-url.length-1)
 return value.slice(0,allowance).trimEnd()+'\n'+url
}
function readLedger(dir){
 const path=join(dir,'social-intentions.json')
 if(!existsSync(path))return null
 const stat=lstatSync(path)
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>400_000)return null
 const body=JSON.parse(readFileSync(path,'utf8'))
 return body?.version===1&&Array.isArray(body.items)&&Array.isArray(body.sent)?body:null
}
/** Scope is the *authenticated sender account*, uid is the actual recipient.
 * Ambiguous recent recommendations are never silently resolved by title similarity.
 */
export function confirmedRecentVideoShare(dataDir,{uid='',accountTag='',text='',now=Date.now(),maxAgeMs=180*DAY}={}){
 if(!UID.test(String(uid))||!TAG.test(String(accountTag))||!(requestLink(text)||requestPastShare(text)))return null
 let doc
 try{doc=readLedger(dataDir)}catch{return null}
 if(!doc)return null
 const explicit=[...new Set(String(text).match(/BV[0-9A-Za-z]{10}/g)||[])]
 const rows=doc.items.filter(x=>x&&x.status==='sent'&&x.type==='interest-share'&&
   x.uid===String(uid)&&x.accountTag===accountTag&&BV.test(String(x.bvid||''))&&
   Number.isSafeInteger(x.sentAt)&&now>=x.sentAt&&now-x.sentAt<=maxAgeMs&&
   doc.sent.some(s=>s.id===x.id&&s.uid===uid&&s.accountTag===accountTag))
  .sort((a,b)=>b.sentAt-a.sentAt)
 if(!rows.length)return null
 const terms=requestPastShare(text)?titleTerms(text):[]
 // A named topic must actually occur in the original verified title. Do not
 // guess by cosine similarity and do not silently choose an unrelated share.
 const titleMatches=terms.length?rows.map(row=>({row,hits:terms.filter(term=>
   String(row.title||'').normalize('NFKC').toLowerCase().includes(term)).length}))
   .filter(x=>x.hits>0).sort((a,b)=>b.hits-a.hits):[]
 const top=titleMatches[0]?.hits||0
 const selected=explicit.length?rows.filter(x=>explicit.includes(x.bvid)):
   top>0?titleMatches.filter(x=>x.hits===top).map(x=>x.row):terms.length?[]:rows
 if(!selected.length||explicit.length>1)return null
 if(selected.length>1&&!explicit.length){
   // If multiple recommendations are plausible, surface candidates as an
   // ambiguity, not as a fake single answer.
   return {ambiguous:true,items:selected.slice(0,3).map(x=>({bvid:x.bvid,title:clean(x.title,100),url:verifiedBiliVideoUrl(x.bvid),at:x.sentAt}))}
 }
 const x=selected[0]
 return {bvid:x.bvid,title:clean(x.title,100),url:verifiedBiliVideoUrl(x.bvid),at:x.sentAt,sourceId:x.id,ambiguous:false}
}
/** Live historical choices are NOT the legacy keyword lookup. A caller supplies
 * the Gateway's same-recipient exact evidence check; no archived row alone
 * may authorize recall. Old deliveries without the receipt witness stay out. */
export function liveConfirmedVideoShares(dataDir,{uid='',accountTag='',now=Date.now(),maxAgeMs=180*DAY,inspect=()=>null,readDelivered=null,readNow=()=>now,isCurrent=()=>true}={}){
 if(!UID.test(String(uid))||!TAG.test(String(accountTag))||!isCurrent())return null
 const ledger=()=>{try{return readLedger(dataDir)}catch{return null}}
 const fresh=(at,time)=>Number.isSafeInteger(at)&&time>=at&&time-at<=maxAgeMs
 const eligibleLedger=(x,doc,time)=>x?.type==='interest-share'&&x.status==='sent'&&x.uid===String(uid)&&x.accountTag===accountTag&&
    BV.test(String(x.bvid||''))&&/^[a-f0-9]{64}$/.test(String(x.receiptDigest||''))&&fresh(x.sentAt,time)&&
    doc.sent.some(r=>r.id===x.id&&r.uid===uid&&r.accountTag===accountTag&&r.at===x.sentAt&&r.receiptDigest===x.receiptDigest)
 const fromLedger=(x,doc,time)=>{
  if(!eligibleLedger(x,doc,time))return null
  const url=verifiedBiliVideoUrl(x.bvid)
  if(!String(x.text||'').includes(url)||!confirmedShareReplyMatches(x.text,{bvid:x.bvid}))return null
  const event=verifiedLifeActionEvent(x.physicalLinkFact===true?physicalDmLinkProof({accountTag,receiptDigest:x.receiptDigest,bvid:x.bvid,recipientUid:uid,at:x.sentAt})||{}:{action:'share_video',accountTag,sourceId:'social-intent:'+x.id,bvid:x.bvid,title:x.title,recipientUid:uid,at:x.sentAt,verified:true})
  let live;try{live=event&&inspect(event)}catch{return null}
  if(!live||live.bvid!==x.bvid||!/^e-[a-f0-9]{18}$/.test(String(live.memoryId||'')))return null
  return {id:live.memoryId,bvid:x.bvid,title:clean(x.title,48),url}
 }
 const fromDelivered=(row,time)=>/^e-[a-f0-9]{18}$/.test(String(row?.id||''))&&BV.test(row.bvid)&&fresh(row.at,time)?
  {id:row.id,bvid:row.bvid,title:'',url:verifiedBiliVideoUrl(row.bvid)}:null
 const rows=[],doc=ledger()
 // Candidate ranking is a display budget only. Retain the exact original
 // witness in a private closure; newer rows cannot replace it or revoke it.
 for(const x of (doc?.items||[]).filter(x=>eligibleLedger(x,doc,now)).sort((a,b)=>b.sentAt-a.sentAt)){
  const row=fromLedger(x,doc,now);if(!row)continue
  rows.push({row,at:x.sentAt,validate:()=>{
   const current=ledger()
   // A recommendation offered from the ledger still requires ITS receipt;
   // an independent link to the same BV must not replace that witness.
   const original=current?.items.find(r=>r?.id===x.id&&r.uid===x.uid&&r.accountTag===x.accountTag&&r.sentAt===x.sentAt&&
    r.receiptDigest===x.receiptDigest&&r.physicalLinkFact===x.physicalLinkFact)
   return !!original&&JSON.stringify(fromLedger(original,current,readNow()))===JSON.stringify(row)
  }})
  if(rows.length>=3)break
 }
 // Direct DM shares are authoritative live Gateway facts even if no
 // recommendation ledger (or title) exists. The same ID keeps one candidate.
 if(typeof readDelivered==='function')try{
  const live=readDelivered()
  for(const source of Array.isArray(live)?live:[]){
   const row=fromDelivered(source,now)
   if(!row||rows.some(r=>r.row.id===row.id))continue
   rows.push({row,at:source.at,validate:()=>{
    // The production Gateway accepts the exact memory ID here. Older injected
    // callers can still return a bounded list; they never authorize a guess.
    const exact=readDelivered(row.id)
    return Array.isArray(exact)&&exact.some(r=>r?.id===row.id&&r.at===source.at&&
     JSON.stringify(fromDelivered(r,readNow()))===JSON.stringify(row))
   }})
  }
 }catch{}
 // Fit the existing shared-video context budget, preserving complete JSON.
 const items=[],witnesses=new Map()
 for(const candidate of rows.sort((a,b)=>b.at-a.at).slice(0,3)){
  const {row}=candidate,next=[...items,row]
  if(confirmedSharePromptContext({liveCandidates:true,items:next}).length>580)break
  items.push(row);if(!witnesses.has(row.id))witnesses.set(row.id,candidate.validate)
 }
 if(!items.length||!isCurrent())return null
 return {liveCandidates:true,items,validate:id=>{
  try{return isCurrent()===true&&witnesses.get(id)?.()===true&&isCurrent()===true}catch{return false}
 }}
}
export function selectedHistoricalShare(share,choiceId){
 if(!share?.liveCandidates||typeof choiceId!=='string')return null
 const row=share.items?.find(r=>r.id===choiceId)
 try{return row&&share.validate(choiceId)===true?row:null}catch{return null}
}
export const confirmedShareNeedsLink=requestLink
export function confirmedShareReplyMatches(reply,share,choiceId){
 if(share?.liveCandidates){
  if(choiceId===undefined||choiceId===null||choiceId==='')return !share.items.some(row=>String(reply||'').includes(row.url))
  const row=selectedHistoricalShare(share,choiceId)
  return !!row&&String(reply||'').includes(row.url)&&confirmedShareReplyMatches(reply,row)
 }
 if(!share||share.ambiguous)return !choiceId
 const links=[...String(reply||'').matchAll(/(?:https?:\/\/)?(?:www\.)?bilibili\.com\/video\/(BV[0-9A-Za-z]{10})(?![0-9A-Za-z])/gi)]
 return links.some(m=>m[1]===share.bvid)&&links.every(m=>m[1]===share.bvid)
}
export function confirmedSharePromptContext(share){
 if(!share)return ''
 if(share.liveCandidates)return '【当前收件人的活体已发送视频链接候选，仅数据，不代表完整看过】'+JSON.stringify(share.items)+'。自然判断是否相关；若主动给出其中链接，附 sharedVideoChoiceId=对应id 并使用准确 URL；可省略、不附链、澄清或沉默。'
 if(share.ambiguous)return '【本账号已确认向这位收件人发过多条视频推荐，所问链接不唯一】'+JSON.stringify(share.items)+'。不要猜其中一条；自然询问对方指哪一条，或分别给出带标题的链接。'
 return '【本账号向当前收件人发出的已核验历史公开视频推荐，仅供本次回答】'+JSON.stringify({bvid:share.bvid,title:share.title,url:share.url})+'。对方现在要链接时可以直接给出此标准 URL；这证明曾分享并确认发送，不证明已经完整观看或了解视频内容。不要搜索或猜测其他视频。'
}

/** Backfill only independently confirmed, account-scoped past sends. No
 * model-generated draft or unscoped legacy item becomes a historical action.
 * The Life gateway's archiveKeys ensures faded/forgotten episodes do not revive.
 */
export function verifiedShareMemoryEvents(dataDir,{accountTag='',now=Date.now(),maxAgeMs=90*DAY,limit=80}={}){
 if(!TAG.test(String(accountTag)))return []
 let doc;try{doc=readLedger(dataDir)}catch{return []}
 if(!doc)return []
 const sent=new Set(doc.sent.filter(s=>s&&s.accountTag===accountTag&&UID.test(String(s.uid||'')))
   .map(s=>String(s.id)+'\0'+String(s.uid)))
 return doc.items.filter(x=>x&&x.type==='interest-share'&&x.status==='sent'&&
   x.accountTag===accountTag&&UID.test(String(x.uid||''))&&BV.test(String(x.bvid||''))&&
   Number.isSafeInteger(x.sentAt)&&x.sentAt<=now&&now-x.sentAt<=maxAgeMs&&
   sent.has(String(x.id)+'\0'+String(x.uid))).slice(-Math.max(0,Math.min(80,limit)))
  .map(x=>{
    if(x.physicalLinkFact===true){
     if(!doc.sent.some(r=>r.id===x.id&&r.uid===x.uid&&r.accountTag===accountTag&&r.at===x.sentAt&&r.receiptDigest===x.receiptDigest)||
       !String(x.text||'').includes(verifiedBiliVideoUrl(x.bvid))||!confirmedShareReplyMatches(x.text,{bvid:x.bvid}))return null
     const proof=physicalDmLinkProof({accountTag,receiptDigest:x.receiptDigest,bvid:x.bvid,recipientUid:x.uid,at:x.sentAt})
     return proof?verifiedLifeActionEvent(proof):null
    }
    return verifiedLifeActionEvent({action:'share_video',accountTag,sourceId:'social-intent:'+x.id,bvid:x.bvid,title:x.title,recipientUid:x.uid,at:x.sentAt,verified:true})
  }).filter(Boolean)
}
