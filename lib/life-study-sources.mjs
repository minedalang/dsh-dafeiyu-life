// Private learning records never become request parameters. The workbench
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
export function validSource(x){
  return x&&typeof x.title==='string'&&clean(x.title,100)===x.title&&!!x.title&&
    typeof x.excerpt==='string'&&clean(x.excerpt,900)===x.excerpt&&
    (x.type==='wiki'?Number.isSafeInteger(x.page)&&x.page>0&&!!x.excerpt:
      video(x.bvid)&&(x.type==='video'||x.type==='subtitle'&&!!x.excerpt))
}

async function encyclopedia(term,current,request){
  const url=new URL('https://zh.wikipedia.org/w/api.php')
  url.search=new URLSearchParams({action:'query',format:'json',formatversion:'2',generator:'search',
    gsrsearch:term,gsrnamespace:'0',gsrlimit:'3',prop:'extracts',explaintext:'1',exintro:'1',exchars:'850',exlimit:'3'})
  if(!current())throw Error('revoked')
  const res=await request(url,{method:'GET',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{accept:'application/json','user-agent':'DSH-Dafeiyu-Life/Study (https://github.com/minedalang/dsh-dafeiyu-life)'}})
  if(!res.ok||res.redirected||!res.headers.get('content-type')?.includes('application/json')){
    await res.body?.cancel()
    throw Error('unavailable')
  }
  const chunks=[]
  let size=0
  for await(const chunk of res.body){
    size+=chunk.length
    if(size>131072)throw Error('incomplete')
    chunks.push(chunk)
  }
  const data=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if(!ok(data))throw Error('unavailable')
  if(!data.query?.pages&&data.batchcomplete===true)return []
  return data.query.pages.slice(0,3).filter(x=>x.ns===0).sort((a,b)=>a.index-b.index).map(x=>({
    type:'wiki',page:x.pageid,title:clean(x.title,100),excerpt:clean(x.extract,850)
  })).filter(validSource)
}

export async function readStudySource({provider,term,source,current,readBili,request=globalThis.fetch}){
  const unavailable={status:'unavailable',items:[]}
  try{
    if(!current())return unavailable
    let items
    if(provider==='subtitle'){
      if(source?.type!=='video'||!validSource(source))return unavailable
      const data=await readBili('bili_subtitle',{bvid:source.bvid,auto_vision_on_missing:false},current)
      if(!ok(data)||data.bvid!==source.bvid||data.subtitle_evidence!=='caption_text')return unavailable
      items=[{type:'subtitle',title:source.title,bvid:source.bvid,excerpt:clean(data.text,900)}].filter(validSource)
      if(!items.length)return unavailable
    }else if(studyTerm(term)){
      if(provider==='web')items=await encyclopedia(term,current,request)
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
