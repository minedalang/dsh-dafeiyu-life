import {hostFetch} from './host-network.mjs'
import {videoEvidenceCid} from './video-evidence-bundle.mjs'
// Private learning records never become request parameters. The skills
// resolves a term slot or a video slot before entering these adapters.
import {normalizeLifePublicTopic} from './life-opportunities.mjs'
import {generalExperienceSourceSafe,privateLabelSafe} from './life-private-policy.mjs'

export const studyTerm=x=>Boolean(x&&normalizeLifePublicTopic(x)===x&&privateLabelSafe(x)&&generalExperienceSourceSafe(x))
const video=id=>typeof id==='string'&&/^BV[0-9A-Za-z]{10}$/.test(id)
const clean=(text,n)=>{
  if(typeof text!=='string')return ''
  const part=text.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n).trimEnd()
  return generalExperienceSourceSafe(part)&&privateLabelSafe(part)?part:''
}
const ok=x=>x&&x.ok!==false&&!x.error&&(x.code===undefined||x.code===0)
export const libraryHosts={english:'en.wikipedia.org',handbook:'zh.wikibooks.org',manual:'en.wikibooks.org'}
const publicResult=url=>{
  try{
    if(typeof url!=='string'||url.length>360||/[\s\\]/.test(url))return false
    const u=new URL(url)
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&
      /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)&&!/(?:^|\.)(?:internal|localhost|local|lan|home)$/i.test(u.hostname)&&u.href===url
  }catch{return false}
}
const partNumber=p=>Number.isSafeInteger(p)&&p>=1&&p<=10000
const timeRange=s=>Array.isArray(s)&&s.length===2&&s.every(t=>Number.isSafeInteger(t)&&t>=0&&t<=43200000)&&s[1]>s[0]
const segmentValid=x=>x&&timeRange(x.timeAnchorMs)&&typeof x.text==='string'&&!!x.text&&clean(x.text,180)===x.text
export function validSource(x){
  if(!x||typeof x.title!=='string'||!x.title||clean(x.title,100)!==x.title||
    typeof x.excerpt!=='string'||clean(x.excerpt,900)!==x.excerpt)return false
  if(x.type==='internet')return publicResult(x.url)&&!!x.excerpt
  if(x.type==='books')return /^OL[1-9]\d{0,11}W$/.test(x.work)
  if(x.type==='wiki'||Object.hasOwn(libraryHosts,x.type))return Number.isSafeInteger(x.page)&&x.page>0&&!!x.excerpt
  if(x.cid!==undefined&&videoEvidenceCid(x.cid)!==x.cid||
    x.part!==undefined&&(!x.cid||!partNumber(x.part))||
    x.segments!==undefined&&(!x.cid||x.type!=='subtitle'||!Array.isArray(x.segments)||x.segments.length<1||x.segments.length>6||!x.segments.every(segmentValid))||
    x.timeAnchorMs!==undefined&&(!x.cid||x.type!=='subtitle'||!timeRange(x.timeAnchorMs)))return false
  return video(x.bvid)&&(x.type==='video'||x.type==='subtitle'&&!!x.excerpt)
}

// URLs are selected by the adapter. Result links are never fetched by Life.
async function jsonRequest(url,current,request,extra={}){
  if(!current())throw Error('revoked')
  const res=await request(url,{method:'GET',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{...extra,accept:'application/json','user-agent':'DSH-Dafeiyu-Life/Study (https://github.com/minedalang/dsh-dafeiyu-life)'}})
  if(!res.ok||res.redirected||!res.headers.get('content-type')?.includes('application/json')){
    await res.body?.cancel()
    throw Error('unavailable')
  }
  const chunks=[]
  let size=0
  for await(const chunk of res.body){
    if(!current())throw Error('revoked')
    size+=chunk.length
    if(size>131072)throw Error('incomplete')
    chunks.push(chunk)
  }
  const data=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if(!ok(data))throw Error('unavailable')
  return data
}
async function encyclopedia(provider,term,current,request){
  const host=provider==='web'?'zh.wikipedia.org':libraryHosts[provider]
  const url=new URL('https://'+host+'/w/api.php')
  url.search=new URLSearchParams({action:'query',format:'json',formatversion:'2',generator:'search',
    gsrsearch:term,gsrnamespace:'0',gsrlimit:'3',prop:'extracts',explaintext:'1',exintro:'1',exchars:'850',exlimit:'3'})
  const data=await jsonRequest(url,current,request)
  if(!data.query?.pages&&data.batchcomplete===true&&!data.warnings)return []
  return data.query.pages.slice(0,3).filter(x=>x.ns===0).sort((a,b)=>a.index-b.index).map(x=>({
    type:provider==='web'?'wiki':provider,page:x.pageid,title:clean(x.title,100),excerpt:clean(x.extract,850)
  })).filter(validSource)
}

async function books(term,current,request){
  const url=new URL('https://openlibrary.org/search.json')
  url.search=new URLSearchParams({q:term,limit:'3',fields:'key,title,author_name,first_publish_year'})
  const data=await jsonRequest(url,current,request)
  return data.docs.slice(0,3).filter(x=>/^\/works\/OL[1-9]\d{0,11}W$/.test(x.key)).map(x=>({
    type:'books',work:x.key.slice(7),title:clean(x.title,100),
    excerpt:clean([x.author_name?.[0],x.first_publish_year].filter(Boolean).join(' · '),180)
  })).filter(validSource)
}
export const internetReady=()=>Boolean(process.env.DSH_LIFE_BRAVE_SEARCH_KEY?.trim())
async function internet(term,current,request){
  if(!internetReady())throw Error('unconfigured')
  const url=new URL('https://api.search.brave.com/res/v1/web/search')
  url.search=new URLSearchParams({q:term,count:'5',safesearch:'strict',text_decorations:'false'})
  const data=await jsonRequest(url,current,request,{'X-Subscription-Token':process.env.DSH_LIFE_BRAVE_SEARCH_KEY.trim()})
  if(!data.web&&data.query?.original===term)return []
  return data.web.results.slice(0,5).map(x=>({
    type:'internet',url:x.url,title:clean(x.title,100),excerpt:clean(x.description,600)
  })).filter(validSource).slice(0,3)
}
export async function readStudySource({provider,term,source,part,current,readBili,request=hostFetch}){
  const unavailable={status:'unavailable',items:[]}
  try{
    if(!current())return unavailable
    let items
    if(provider==='subtitle'){
      if(!['video','subtitle'].includes(source?.type)||!validSource(source)||
        (part!==undefined&&!partNumber(part)))return unavailable
      const data=await readBili('bili_subtitle',{bvid:source.bvid,auto_vision_on_missing:false,...(part?{part}:{})},current)
      if(!ok(data)||data.bvid!==source.bvid||data.subtitle_evidence!=='caption_text')return unavailable
      const cid=videoEvidenceCid(data.cid),number=partNumber(data.part)?data.part:undefined
      if(part!==undefined&&(!cid||number!==part||source.part===part&&source.cid!==cid))return unavailable
      const trimmed=Array.isArray(data.timed_segments)?data.timed_segments.slice(0,160).filter(s=>s&&
        Number.isFinite(s.startSeconds)&&Number.isFinite(s.endSeconds)&&s.startSeconds>=0&&s.endSeconds<=43200)
        .map(s=>({timeAnchorMs:[Math.round(s.startSeconds*1000),Math.round(s.endSeconds*1000)],text:clean(s.text,180)}))
        .filter(segmentValid):[]
      const segments=cid&&trimmed.length?trimmed.length<=6?trimmed:Array.from({length:6},(_,i)=>trimmed[Math.round(i*(trimmed.length-1)/5)]):null
      items=[{type:'subtitle',title:source.title,bvid:source.bvid,excerpt:clean(data.text,900),
        ...(cid?{cid,...(number?{part:number}:{}),...(segments?{segments}:{})}:{})}].filter(validSource)
      if(!items.length)return unavailable
    }else if(studyTerm(term)){
      if(provider==='web'||Object.hasOwn(libraryHosts,provider))items=await encyclopedia(provider,term,current,request)
      if(provider==='books')items=await books(term,current,request)
      if(provider==='internet')items=await internet(term,current,request)
      if(provider==='bili'){
        const data=await readBili('bili_search',{keyword:term,num:5,order:'totalrank'},current)
        if(!ok(data)||data.keyword!==term||!Array.isArray(data.videos))return unavailable
        items=data.videos.slice(0,5).map(x=>({type:'video',bvid:x.bvid,title:clean(x.title,100),excerpt:clean(x.description,200)})).filter(validSource)
      }
    }
    if(!items||!current())return unavailable
    return {status:items.length?'received':'empty',items}
  }catch{return unavailable}
}
