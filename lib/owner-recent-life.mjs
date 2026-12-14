import {validDynamicId} from './bili-content-ref.mjs'

/** Current owner-only public-life recall for conversational questions, not an
 * action planner, archive search, or proof of full audio/video playback.
 * Callers must independently verify account binding before supplying rows.
 */
const BV=/^BV[0-9A-Za-z]{10}$/
const clean=(s,n=150)=>String(s??'').replace(/[\x00-\x1f\x7f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,n)
const day=t=>{const d=new Date(t);return Number.isFinite(d.getTime())?`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`:''}
export function ownerRecentLifeSnapshot({watched=[],comments=[],dynamics=[],accountVerified=false,now=Date.now(),maxDays=3,oldestAt=0}={}){
  if(accountVerified!==true)return {available:false,reason:'account-not-verified'}
  const today=day(now),start=day(now-Math.max(1,Math.min(maxDays,7))*86400_000)
  // Global historical tables are not reliably UID-scoped. After a B站 account
  // switch, a day-only video row on the cutover day cannot be attributed to
  // either account. Discard such rows; precise comment rows must be newer.
  const cut=Number(oldestAt)>0&&Number.isFinite(Number(oldestAt))?Number(oldestAt):0
  const cutDay=cut?day(cut):''
  const videos=(Array.isArray(watched)?watched:[]).filter(x=>x?.picked===true&&BV.test(String(x.bvid))&&
    /^20\d\d-\d\d-\d\d$/.test(String(x.day||''))&&x.day>=start&&x.day<=today&&(!cut||x.day>cutDay))
    .sort((a,b)=>String(b.day).localeCompare(String(a.day)))
    .slice(0,5).map(x=>({day:x.day,bvid:x.bvid,title:clean(x.title||'',90),
      meaning:'视频入选记录；不证明看完、听过或自己发布'}))
  const replies=(Array.isArray(comments)?comments:[]).filter(x=>x?.hasReceipt===true&&
    BV.test(String(x.bvid||''))&&['top','reply'].includes(x.kind)&&
    /^20\d\d-\d\d-\d\d/.test(String(x.time||''))&&String(x.time).slice(0,10)>=start&&String(x.time).slice(0,10)<=today&&(!cut||Number.isFinite(Date.parse(x.time))&&Date.parse(x.time)>=cut))
    .sort((a,b)=>String(b.time).localeCompare(String(a.time))).slice(0,5)
    .map(x=>({time:clean(x.time,32),bvid:x.bvid,kind:x.kind==='top'?'原创顶层评论':'回复别人',
      text:clean(x.snippet,160),meaning:'本地真实发送回执；未在本轮回查平台可见性'}))
  const posts=(Array.isArray(dynamics)?dynamics:[]).filter(x=>validDynamicId(x?.dynamicId)&&Number.isFinite(Date.parse(x.time))&&
    day(Date.parse(x.time))>=start&&day(Date.parse(x.time))<=today&&(!cut||Date.parse(x.time)>=cut))
    .sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)).slice(0,5)
    .map(x=>({time:clean(x.time,32),dynamicId:String(x.dynamicId),text:clean(x.text,160),meaning:'已独立回查确认的本人公开动态；未在本轮回查当前可见性'}))
  return {available:true,day:today,videos,comments:replies,...(posts.length?{dynamics:posts}:{}),source:'当前已核验 B站账号的本地公开视频、评论及已确认动态账本'}
}
