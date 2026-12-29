// DSHM phone backend of the existing JS read dispatcher. No commands, guest
// bridge, generic URL/tool forwarding, persistent cookies, retries or writes.
import {createHash} from 'node:crypto'
import {socialReads,readSocial,danmakuSegment} from './dshm-social-read.mjs'
import {createdFolders,creatorSnapshot,selectedToday} from './dshm-video-ledger.mjs'
import {mobileGet} from './dshm-https.mjs'
import {mobileQrPng} from './dshm-qr.mjs'

export const mobileTools=Object.freeze(['bili_check_credential','bili_search','bili_home_recommendations',
  'bili_video_info','bili_video_info_by_aid','bili_subtitle','bili_comments',
  'bili_user_videos','bili_hot_videos','bili_weekly_hot','bili_user_info','bili_comment_thread','bili_danmaku','bili_rank','bili_fish_created_folders','bili_creator_relation_status','bili_creator_encounter',...socialReads])
const bv=/^BV[0-9A-Za-z]{10}$/
const id=v=>typeof v!=='string'&&!Number.isSafeInteger(v)?'':/^[1-9]\d{0,18}$/.test(String(v))?String(v):''
const text=(v,max)=>typeof v==='string'?v.trim().slice(0,max):''
const count=v=>Number.isSafeInteger(v)&&v>=0?v:0
const limit=(n,base,max)=>Math.max(1,Math.min(max,Number.isSafeInteger(n)?n:base))
const invalid=()=>{throw Error('B站只读接口响应异常')}
let checked
export function mobileRuntimeReady(){
  if(checked===undefined){
    try{
      checked=typeof AbortSignal.any==='function'&&mobileQrPng('DSHM').readUInt32BE(0)===0x89504e47
    }catch{checked=false}
  }
  return checked
}

// Same WBI request format as vendor/bilibili-mcp/home_recommendations.py.
// Keep only the published file stems, never follow URLs from nav.
function signed(nav,params){
  const stem=url=>text(url,512).split('/').pop().split('.')[0]
  const key=stem(nav.wbi_img?.img_url)+stem(nav.wbi_img?.sub_url)
  if(!/^[a-zA-Z0-9]{64}$/.test(key))throw Error('B站未返回有效请求参数')
  const mix=[46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13].map(i=>key[i]).join('')
  const query={...params,wts:Math.floor(Date.now()/1000)}
  const encoded=Object.keys(query).sort().map(k=>k+'='+encodeURIComponent(String(query[k]).replace(/[!'()*]/g,''))).join('&')
  return encoded+'&w_rid='+createHash('md5').update(encoded+mix).digest('hex')
}

function candidates(data,home,args){
  const entries=home?data.item:data.result
  if(!Array.isArray(entries))invalid()
  const videos=[],seen=new Set()
  for(const x of entries){
    if(typeof x?.bvid!=='string'||!bv.test(x.bvid)||seen.has(x.bvid)||x.is_ad||x.ad_info||x.business_info||home&&x.goto&&x.goto!=='av')continue
    const title=text(x.title,512).replace(/<[^>]*>/g,'').trim().slice(0,160)
    if(!title)continue
    seen.add(x.bvid)
    const stat=home?x.stat:x
    videos.push({bvid:x.bvid,title,author:text(x.owner?.name||x.author,80),play:count(home?stat?.view:x.play),
      review:count(home?stat?.reply:x.review),danmaku:count(home?stat?.danmaku:x.video_review),
      ...(home?{source:'homepage_recommend',reason:text(x.rcmd_reason?.content,100),duration:count(x.duration),
        url:'https://www.bilibili.com/video/'+x.bvid}:{aid:count(x.aid),duration:text(x.duration,25),description:text(x.description,200)})})
    if(videos.length>=(home?12:limit(args.num,10,50)))break
  }
  return {ok:true,...(home?{source:'homepage_recommend',api:'wbi_home_feed'}:{keyword:args.keyword}),count:videos.length,videos}
}

function metadata(data,{aid,bvid}){
  if(typeof data.bvid!=='string'||!bv.test(data.bvid)||!text(data.title,300)||!id(data.aid)||
    (aid?String(data.aid)!==aid:data.bvid!==bvid))throw Error('视频元数据与请求不一致')
  const author=text(data.owner?.name,80),uid=id(data.owner?.mid)
  if(aid)return {ok:true,aid,bvid:data.bvid,title:text(data.title,100),description:text(data.desc,420),authorName:author.slice(0,50),authorUid:uid}
  return {bvid,aid:data.aid,title:text(data.title,300),description:text(data.desc,4096),author,author_uid:uid,
    duration:count(data.duration),pages:Array.isArray(data.pages)?data.pages.length:0,
    tags:Array.isArray(data.tag)?data.tag.slice(0,50).map(t=>text(t?.tag_name,80)).filter(Boolean):[],
    stat:Object.fromEntries(['view','danmaku','reply','favorite','coin','like','share'].map(k=>[k,count(data.stat?.[k])]))}
}

// Fixed public catalog endpoints only. Never forward upstream URLs, raw cards
// or arbitrary query fields to callers. A broken page is not an empty result.
async function mobileCatalog(name,args,api,nav){
  const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max
  const creator=name==='bili_user_videos',weekly=name==='bili_weekly_hot'
  const {pn=1,ps=creator?30:20,week=0,uid,order='pubdate',keyword=''}=args
  let data,items
  if(weekly){
    if(!integer(week,0,99999))invalid()
    data=await api('web-interface/popular/series/'+(week?'one':'list'),week?'number='+week:'')
    if(!Array.isArray(data.list))invalid()
    if(!week){
      const list=data.list.slice(0,50).map(x=>{
        if(!integer(x?.number,1,99999)||!text(x.name,100))invalid()
        return {number:x.number,name:text(x.name,100),subject:text(x.subject,160)}
      })
      return {list,truncated:list.length<data.list.length}
    }
    if(data.config?.number!==week)invalid()
    items=data.list
  }else{
    if(!integer(pn,1,10000)||!integer(ps,1,creator?100:50))invalid()
    if(creator){
      if(!integer(uid,1,Number.MAX_SAFE_INTEGER)||!['pubdate','click','stow'].includes(order)||
        typeof keyword!=='string'||keyword.length>300||/[!'()*]/.test(keyword))throw Error('投稿查询参数无效')
      const query=signed(await nav(),{mid:uid,pn,ps,order,keyword,tid:0})
      data=await api('space/wbi/arc/search',query)
      if(data.page?.pn!==pn||!integer(data.page.count,0,Number.MAX_SAFE_INTEGER)||
        (data.page.ps!=null&&data.page.ps!==ps))invalid()
      items=data.list?.vlist
    }else{
      data=await api('web-interface/popular','pn='+pn+'&ps='+ps)
      items=data.list
    }
  }
  if(!Array.isArray(items)||(!weekly&&items.length>ps))invalid()
  const seen=new Set(),videos=[]
  for(const x of items.slice(0,weekly?50:ps)){
    if(x?.is_ad||x?.ad_info||x?.business_info)continue
    if(creator&&id(x?.mid)!==String(uid))throw Error('投稿作者与请求不一致')
    const title=text(x?.title,512).replace(/<[^>]*>/g,'').trim().slice(0,160)
    if(typeof x?.bvid!=='string'||!bv.test(x.bvid)||!title)invalid()
    if(seen.has(x.bvid))continue
    seen.add(x.bvid)
    const stat=x.stat
    videos.push(creator?{bvid:x.bvid,title,play:count(x.play),comment:count(x.comment),
      created:count(x.created),length:text(x.length,32),description:text(x.description,100)}:
      {bvid:x.bvid,title,author:text(x.owner?.name,80),play:count(stat?.view),like:count(stat?.like),
        danmaku:count(stat?.danmaku),reply:count(stat?.reply),desc:text(x.desc,100),
        duration:count(x.duration),tname:text(x.tname,60),...(weekly?{rcmd_reason:text(x.rcmd_reason,160)}:{})})
  }
  if(weekly)return {config:{number:week,name:text(data.config.name,100)},list:videos,truncated:items.length>50}
  return {page:pn,...(creator?{uid,total:data.page.count}:{}),count:videos.length,videos}
}

// Match the existing public thread shape. Keep anonymous verification
// separate from account reads, including the initial BV lookup.
async function thread(api,info,args){
  const root=id(args.root),target=args.target_rpid?id(args.target_rpid):'',size=limit(args.num,20,20)
  const anonymous=args.public_view===true
  const rows=[],seen=new Set()
  let parent=null,observed=null,exhausted=false,pages=0
  function item(raw,isRoot){
    const rpid=id(raw?.rpid_str||raw?.rpid),mid=id(raw?.member?.mid)
    if(!rpid||!mid||(isRoot?rpid!==root:rpid===root||id(raw.root_str||raw.root)!==root)||
      raw.oid!=null&&id(raw.oid)!==String(info.aid))invalid()
    if(rpid===target)observed={rpid,mid,invisible:Boolean(raw.invisible)}
    return {rpid,mid,name:text(raw.member.uname,60),content:text(raw.content?.message,300),pictures:[]}
  }
  for(let page=1;page<=3;page++){
    const data=await api('v2/reply/reply','type=1&oid='+info.aid+'&root='+root+'&pn='+page+'&ps='+size)
    if(!data.root||data.replies!==null&&!Array.isArray(data.replies))invalid()
    const current=item(data.root,true)
    if(parent&&current.mid!==parent.mid)invalid()
    parent=current
    const replies=data.replies||[]
    if(replies.length>size)invalid()
    for(const raw of replies){
      const row=item(raw,false)
      if(!seen.has(row.rpid)){seen.add(row.rpid);rows.push(row)}
    }
    pages=page
    // A small page alone is not proof of absence when the API clamps
    // the requested size, repeats a page or omits its pagination metadata.
    const meta=data.page
    if(meta?.num!=null&&Number(meta.num)!==page)invalid()
    const total=meta?.count
    exhausted=!observed&&Number.isSafeInteger(total)&&total>=0&&seen.size===total
    if(observed||exhausted||!target||!replies.length)break
  }
  if(anonymous)return {view:'anonymous-public',bvid:info.bvid,root,target_rpid:target,found:!!observed,
    observed,pages_read:pages,coverage:exhausted?'complete':'partial'}
  return {bvid:info.bvid,root,root_comment:parent,replies:rows,pages_read:pages,
    target_found:!!observed&&target!==root,coverage:exhausted?'complete':'partial'}
}

async function read(name,args,{scope,request,home,check}){
  const isThread=name==='bili_comment_thread'
  if(isThread&&(!id(args.root)||args.target_rpid!=null&&args.target_rpid!==0&&!id(args.target_rpid)||
      args.public_view!==undefined&&typeof args.public_view!=='boolean'||args.public_view&&!id(args.target_rpid)))invalid()
  const anonymous=name==='bili_user_dynamics'||isThread&&args.public_view===true
  const api=async(path,query='')=>{
    const body=await request('https://api.bilibili.com/x/'+path+(query?'?'+query:''),anonymous?undefined:scope.cookie)
    if(!Number.isSafeInteger(body?.code))invalid()
    if(body.code===-101)throw Object.assign(Error('B站登录已失效 code=-101'),{mobileAuthExpired:true})
    if(body.code!==0)throw Error('B站读取失败 code='+body.code)
    if(!body.data||typeof body.data!=='object'||Array.isArray(body.data))invalid()
    return body.data
  }
  const nav=async()=>{
    const data=await api('web-interface/nav')
    if(data.isLogin!==true||id(data.mid)!==scope.uid)throw Error('B站登录身份不一致')
    return data
  }
  if(name==='bili_fish_created_folders'){
    const uid=scope.uid
    const known=createdFolders(home,uid)
    if(!known.length)return {ok:true,accountUid:uid,folders:[]}
    await nav()
    const data=await api('v3/fav/folder/created/list-all','up_mid='+uid)
    if(!Array.isArray(data.list))invalid()
    const byId=new Map(data.list.map(x=>[id(x?.id),x]))
    const folders=[]
    // Re-read provenance after the network boundary. Do not infer ownership
    // from a matching title alone or silently round a long integer.
    for(const row of createdFolders(home,uid)){
      const item=byId.get(id(row.fid))
      if(!item||!id(row.fid)||item.title!==row.title||item.mid!=null&&id(item.mid)!==uid||
          item.attr!=null&&(!Number.isSafeInteger(item.attr)||!(item.attr&1)))continue
      folders.push({fid:Number.isSafeInteger(+row.fid)?+row.fid:row.fid,fidStr:row.fid,createdDay:row.day,
        origin:row.origin,title:row.title,count:count(item.media_count)})
      if(folders.length===12)break
    }
    return {ok:true,accountUid:uid,folders}
  }
  const recordEncounter=name==='bili_creator_encounter'
  if(recordEncounter||name==='bili_creator_relation_status'){
    const uid=scope.uid,bvid=args.bvid
    if(typeof bvid!=='string'||!bv.test(bvid))invalid()
    if(recordEncounter&&!selectedToday(home,uid,bvid))throw Error('没有今日入选来源')
    await nav()
    const target=metadata(await api('web-interface/view','bvid='+bvid),{bvid}).author_uid
    if(!target||target===uid)invalid()
    let current='unknown'
    try{
      const relation=await api('relation','fid='+target)
      if(relation.mid==null||id(relation.mid)===target){
        const attr=relation.attribute
        current=[2,6].includes(attr)?'following':attr===0?'not-following':'restricted-or-unknown'
      }
    }catch(error){
      // Never mask a budget refusal, scope change or authentication failure.
      if(!error?.relationUnavailable)throw error
    }
    return creatorSnapshot({home,uid,bvid,target,track:recordEncounter,current,check})
  }
  if(socialReads.includes(name))return readSocial(name,args,{api,nav,uid:scope.uid})
  if(name==='bili_user_info'){
    if(!Number.isSafeInteger(args.uid)||args.uid<1)invalid()
    const profile=await api('space/wbi/acc/info',signed(await nav(),{mid:args.uid}))
    if(id(profile.mid)!==String(args.uid)||!text(profile.name,80))invalid()
    return {uid:args.uid,name:text(profile.name,80),sign:text(profile.sign,300),
      ...(Number.isSafeInteger(profile.level)?{level:profile.level}:{}),partial:true}
  }
  if(name==='bili_check_credential'){
    const proof=await nav()
    return {logged_in:true,uid:scope.uid,username:text(proof.uname,70)}
  }
  if(name==='bili_search'||name==='bili_home_recommendations'){
    const home=name==='bili_home_recommendations'
    if(!home&&(!text(args.keyword,300)||args.keyword.length>300))throw Error('搜索词无效')
    const params=home?{fresh_type:4,ps:12,fresh_idx:1,fresh_idx_1h:1,brush:1,feed_version:'V8',homepage_ver:1,web_location:1430650}:
      {search_type:'video',page:1,keyword:args.keyword,order:['totalrank','click','pubdate','dm'].includes(args.order)?args.order:'totalrank'}
    const query=signed(await nav(),params)
    return candidates(await api('web-interface/wbi/'+(home?'index/top/feed/rcmd':'search/type'),query),home,args)
  }
  if(['bili_user_videos','bili_hot_videos','bili_weekly_hot'].includes(name))return mobileCatalog(name,args,api,nav)
  if(name==='bili_rank'){
    // Same public V2 partition IDs as bilibili-api-python 17.4.2.
    const partitions={all:0,original:0,rookie:0,douga:1005,music:1003,dance:1004,game:1008,
      knowledge:1010,technology:1012,sports:1018,car:1013,life:160,food:1020,animal:1024,fashion:1014,ent:1002,cinephile:1001}
    const category=String(args.category??'all').toLowerCase(),day=args.day??3
    if(!Object.hasOwn(partitions,category)||![3,7].includes(day))invalid()
    const type=category==='original'?'origin':category==='rookie'?'rookie':'all'
    const query=signed(await nav(),{rid:partitions[category],type,web_location:'333.934'})
    const data=await api('web-interface/ranking/v2',query)
    if(!Array.isArray(data.list))invalid()
    const videos=data.list.slice(0,100).map(x=>{
      if(!bv.test(x?.bvid)||!text(x.title,160))invalid()
      return {bvid:x.bvid,title:text(x.title,160),author:text(x.owner?.name,80),play:count(x.stat?.view),
        like:count(x.stat?.like),coin:count(x.stat?.coin),score:count(x.score),tname:text(x.tname,60)}
    })
    // V2 does not confirm a user-selected day range.
    return {category,day,dayVerified:false,count:videos.length,videos,truncated:data.list.length>videos.length}
  }
  const aid=name==='bili_video_info_by_aid'?String(args.aid):'',bvid=args.bvid
  if(name==='bili_video_info_by_aid'?!/^[1-9]\d{0,14}$/.test(aid):typeof bvid!=='string'||!bv.test(bvid))throw Error('视频标识无效')
  const info=await api('web-interface/view',aid?'aid='+aid:'bvid='+bvid)
  const result=metadata(info,{aid,bvid})
  if(name==='bili_video_info'||name==='bili_video_info_by_aid')return result
  if(isThread)return thread(api,info,args)
  if(name==='bili_comments'){
    const data=await api('v2/reply','type=1&sort=2&pn=1&oid='+info.aid)
    if(data.replies!==null&&!Array.isArray(data.replies))invalid()
    const comments=(data.replies||[]).slice(0,limit(args.num,20,20)).filter(x=>id(x?.rpid_str||x?.rpid)&&id(x.member?.mid)&&text(x.content?.message,2000))
      .map(x=>({rpid:x.rpid_str||x.rpid,mid:x.member.mid,user:text(x.member.uname,80),content:text(x.content.message,2000),
        like:count(x.like),reply_count:count(x.rcount),time:count(x.ctime)}))
    return {bvid,count:comments.length,comments,firstPageOnly:true}
  }
  if(name!=='bili_subtitle'&&name!=='bili_danmaku')throw Error('不支持此读取')
  let cid=id(info.cid||info.pages?.[0]?.cid),part
  const pages=Array.isArray(info.pages)?info.pages:[]
  if(name==='bili_subtitle'&&args.part!==undefined){
    if(!Number.isSafeInteger(args.part)||args.part<1||args.part>10000||args.auto_vision_on_missing===true)invalid()
    const selected=pages.filter(p=>p?.page===args.part)
    if(selected.length!==1)invalid()
    cid=id(selected[0].cid)
  }
  if(!cid)invalid()
  const matching=pages.filter(p=>id(p?.cid)===cid)
  if(matching.length===1&&Number.isSafeInteger(matching[0].page)&&matching[0].page>=1&&matching[0].page<=10000)part=matching[0].page
  if(name==='bili_subtitle'&&args.part!==undefined&&part!==args.part)invalid()
  if(name==='bili_danmaku'){
    const body=await request('https://api.bilibili.com/x/v2/dm/web/seg.so?type=1&oid='+cid+'&segment_index=1',scope.cookie,true)
    return danmakuSegment(bvid,body,limit(args.num,100,100))
  }
  const player=await api('player/v2','bvid='+bvid+'&cid='+cid)
  if((player.cid!=null&&String(player.cid)!==cid)||(player.aid!=null&&String(player.aid)!==String(info.aid)))invalid()
  const tracks=player.subtitle?.subtitles
  if(!Array.isArray(tracks))invalid()
  const noText={bvid,subtitle_evidence:'none',visual_evidence:'none',visual_fallback:'not_attempted',
    can_claim_full_video_watched:false,can_claim_audio_listened:false}
  if(!tracks.length)return {...noText,message:'该视频没有字幕'}
  const track=tracks.find(s=>['zh','zh-CN','ai-zh'].includes(s?.lan))||tracks[0]
  const raw=text(track?.subtitle_url,4096)
  let url
  try{url=new URL(raw.startsWith('//')?'https:'+raw:raw)}catch{invalid()}
  if(!['aisubtitle.hdslb.com','subtitle.bilibili.com'].includes(url.hostname)||url.protocol!=='https:'||url.port||url.username||url.password)invalid()
  const captions=await request(url.href,'')
  if(!Array.isArray(captions?.body))invalid()
  const rows=captions.body.slice(0,2500).filter(x=>typeof x?.content==='string')
  const body=rows.map(x=>x.content).join('\n').trim()
  if(!body||/^字幕\s*by.{0,40}$/i.test(body))return {...noText,message:'字幕轨内容不可用'}
  const timed=rows.filter(x=>Number.isFinite(x.from)&&Number.isFinite(x.to)&&x.from>=0&&x.from<x.to&&x.to<=43200&&x.content.trim())
    .map(x=>({startSeconds:x.from,endSeconds:x.to,text:text(x.content,180)}))
  return {...noText,subtitle_evidence:'caption_text',cid,...(part?{part}:{}),title:result.title,language:text(track.lan_doc,60),
    segments:rows.length,text:body,timed_segments:timed.length<=160?timed:Array.from({length:160},(_,i)=>timed[Math.round(i*(timed.length-1)/159)])}
}

export function createMobileReads({binding,active,acquire,get=mobileGet,home,config=()=>({})}){
  const stop=new AbortController(),jobs=new Set()
  const run=async(name,args,{signal,timeoutMs=30000,beforeRequest,isCurrent}={})=>{
    if(!mobileTools.includes(name))throw Error('鸿蒙基础模式仅支持指定读取，此操作需要完整 Python MCP，未提交')
    const scope=binding.mobileReadScope()
    const deadline=AbortSignal.timeout(Math.min(30000,Math.max(1,Math.trunc(timeoutMs)||30000)))
    const cancel=AbortSignal.any([stop.signal,deadline,...(signal?[signal]:[])])
    const check=()=>{
      if(cancel.aborted||!active()||(isCurrent&&isCurrent()!==true))throw Error('鸿蒙读取超时或原授权已失效')
      scope.check()
      if(name==='bili_creator_encounter'&&config().agentFollowEnabled!==true||
         name==='bili_fish_created_folders'&&config().autoFavoriteDelete!==true)throw Error('当前自主操作未授权')
    }
    check()
    if(beforeRequest&&beforeRequest(name,args)!==true)throw Error('原请求已失效，未提交')
    let first=true
    const request=async(url,cookie,binary=false)=>{
      check()
      if(!first)acquire('mcp:'+name)
      first=false
      const headers={'User-Agent':'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',Referer:'https://www.bilibili.com/',Accept:'application/json',...(cookie?{Cookie:cookie}:{})}
      let response
      try{response=await get(url,{headers,signal:cancel,binary})}
      catch(error){
        check()
        if(new URL(url).pathname==='/x/relation')throw Object.assign(Error('当前关系未知'),{relationUnavailable:true})
        throw error
      }
      const data=binary?response:await response.json()
      check()
      return data
    }
    try{
      const result=await read(name,args,{request,scope,home,check})
      check()
      return result
    }catch(error){
      check()
      // Typed auth failure uses the original read budget's login cooldown.
      if(error?.mobileAuthExpired)return {ok:false,code:-101,error:'B站登录已失效'}
      throw error
    }
  }
  return {mobile:true,get running(){return !stop.signal.aborted},
    call(name,args={},options){
      const job=run(name,args,options)
      jobs.add(job)
      const done=()=>jobs.delete(job)
      job.then(done,done)
      return job
    },
    async shutdown(){stop.abort();await Promise.allSettled([...jobs])}}
}
