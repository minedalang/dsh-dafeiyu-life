// Only return fields consumed by the shared adapters. Keep message bodies
// inside the original account-bound call, never log or cache the API packet.
export const socialReads=Object.freeze(['bili_user_dynamics','bili_dynamic_comment_context','bili_dynamic_info','bili_favorite_lists',
  'bili_favorite_content','bili_unread_messages','bili_received_replies','bili_received_at_and_likes'])
const check=value=>{if(!value)throw Error('B站读取数据或目标不一致')}
const id=x=>typeof x==='string'&&/^[1-9]\d{0,19}$/.test(x)||Number.isSafeInteger(x)&&x>0?String(x):''
const str=(s,n)=>typeof s==='string'?s.trim().slice(0,n):''
const num=n=>Number.isSafeInteger(n)&&n>=0?n:0
const fields=(o,keys)=>Object.fromEntries(keys.split(' ').filter(k=>Object.hasOwn(o,k)&&
  (typeof o[k]==='string'||Number.isSafeInteger(o[k]))).map(k=>[k,typeof o[k]==='string'?o[k].slice(0,4096):o[k]]))

function dynamic(row){
  const author=row?.modules?.module_author,module=row?.modules?.module_dynamic
  const dynamicId=id(row?.id_str||row?.id),authorUid=id(author?.mid)
  check(dynamicId.length>=6&&authorUid&&module&&(!row.id||id(row.id)===dynamicId))
  const major=module.major||{}
  return {dynamicId,authorUid,kind:str(row.type,60),text:str(module.desc?.text||major.opus?.summary?.text,1000),
    title:str(major.archive?.title||major.opus?.title,100)}
}

function notices(data){
  check(Array.isArray(data.items)&&data.items.length<=100)
  const items=data.items.map(row=>{
    check(row?.item&&row.user&&id(row.id))
    const item=fields(row.item,'uri native_uri bvid business business_id type subject_id source_id root_id target_id aid source_content message target_reply_content root_reply_content source_time ctime title')
    for(const k of ['subject_id','source_id','root_id','target_id','aid'])if(item[k]!=null)item[k]=String(item[k])
    if(row.item.at_details!=null){
      check(Array.isArray(row.item.at_details))
      item.at_details=row.item.at_details.map(a=>({mid:id(a.mid),nickname:str(a.nickname,80),name:str(a.name,80)}))
    }
    if(Array.isArray(row.item.pictures))item.pictures=row.item.pictures.slice(0,9).map(p=>fields(p,'img_src img_width img_height'))
    return {...fields(row,'reply_time at_time ctime'),id:id(row.id),item,
      user:{mid:id(row.user.mid||row.user.uid),...fields(row.user,'uname nickname name')}}
  })
  return {items}
}

export async function readSocial(name,args,{api,nav,uid}){
  if(name==='bili_user_dynamics'){
    const mid=id(args.uid)
    check(mid)
    const data=await api('polymer/web-dynamic/v1/feed/space','host_mid='+mid)
    check(Array.isArray(data.items))
    const dynamics=data.items.slice(0,8).map(dynamic)
    check(dynamics.every(x=>x.authorUid===mid)&&new Set(dynamics.map(x=>x.dynamicId)).size===dynamics.length)
    return {ok:true,uid:mid,count:dynamics.length,dynamics:dynamics.map(x=>({...x,text:x.text.slice(0,420)})),
      visibility:'anonymous-public',sourceCount:data.items.length,hasMore:typeof data.has_more==='boolean'?data.has_more:null,
      hasOffset:Boolean(data.offset||data.next_offset),...(!dynamics.length?{status:'empty-unverified'}:{})}
  }
  if(name==='bili_dynamic_info'||name==='bili_dynamic_comment_context'){
    const did=id(args.dynamic_id)
    check(did.length>=6)
    const {item}=await api('polymer/web-dynamic/v1/detail','id='+did)
    const row=dynamic(item)
    check(row.dynamicId===did)
    if(name==='bili_dynamic_comment_context')return dynamicComments(item,row,args,api)
    const major=item.modules.module_dynamic.major,images=new Set(),related=[]
    for(const picture of (major?.draw?.items||[]).slice(0,9)){
      try{
        const u=new URL(picture.src||picture.url)
        if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/^i\d\.hdslb\.com$/.test(u.hostname)&&u.pathname.startsWith('/bfs/'))
          images.add(u.origin+u.pathname)
      }catch{}
    }
    if(/^BV[0-9a-zA-Z]{10}$/.test(major?.archive?.bvid))related.push({kind:'video',bvid:major.archive.bvid,relation:'embedded-video'})
    related.push({kind:'profile',uid:row.authorUid,relation:'author-profile'})
    const type=Number(item.basic?.comment_type)
    return {ok:true,...row,title:row.title||row.text.slice(0,100)||'B站图文动态',related,imageUrls:[...images],
      authorName:str(item.modules.module_author.name,50),commentable:row.kind==='DYNAMIC_TYPE_DRAW'&&type===11||row.kind==='DYNAMIC_TYPE_WORD'&&type===17}
  }
  // Verify current credential before private reads. No account is selected by a notice.
  await nav()
  if(name==='bili_favorite_lists'){
    const mid=args.uid===undefined||args.uid===0?uid:id(args.uid)
    check(mid)
    const data=await api('v3/fav/folder/created/list-all','up_mid='+mid)
    check(Array.isArray(data.list))
    const lists=data.list.map(x=>{
      check(id(x.id)&&(!x.mid||id(x.mid)===mid))
      return {id:x.id,title:str(x.title,160),media_count:num(x.media_count),fav_state:num(x.fav_state)}
    })
    return {uid:Number.isSafeInteger(+mid)?+mid:mid,count:lists.length,lists}
  }
  if(name==='bili_favorite_content'){
    const {media_id,page=1,keyword=''}=args
    check(id(media_id)&&Number.isSafeInteger(page)&&page>=1&&typeof keyword==='string'&&keyword.length<=300)
    const data=await api('v3/fav/resource/list',new URLSearchParams({media_id,pn:page,ps:20,keyword,order:'mtime',type:0}))
    check(id(data.info?.id)===String(media_id)&&Array.isArray(data.medias)&&data.medias.length<=20)
    const medias=data.medias.map(x=>({bvid:str(x.bvid,20),title:str(x.title,160),play:num(x.cnt_info?.play),
      collect:num(x.cnt_info?.collect),author:str(x.upper?.name,80),duration:num(x.duration),fav_time:num(x.fav_time)}))
    return {media_id,page,has_more:data.has_more===true,count:medias.length,medias}
  }
  if(name==='bili_unread_messages'){
    const result=fields(await api('msgfeed/unread'),'at reply like sys system up assistant chat')
    check(Object.keys(result).length&&Object.values(result).every(n=>Number.isSafeInteger(n)&&n>=0))
    return result
  }
  if(name==='bili_received_replies')return notices(await api('msgfeed/reply'))
  check(name==='bili_received_at_and_likes')
  const at=notices(await api('msgfeed/at'))
  const likes=await api('msgfeed/like')
  const rows=likes.total?.items??likes.items
  check(Array.isArray(rows)&&rows.length<=100)
  const items=rows.map(x=>({...fields(x,'id like_time counts'),item:fields(x.item||{},'title business business_id uri') }))
  return {at,likes:likes.total?{total:{items}}:{items}}
}

// DmSegMobileReply.elems -> DanmakuElem.progress (ms) and content only.
function* fieldsOf(buffer){
  let pos=0
  function integer(){
    let n=0
    for(let i=0;i<10&&pos<buffer.length;i++){
      const byte=buffer[pos++]
      n+=(byte&127)*2**(7*i)
      if(byte<128)return n
    }
    check(false)
  }
  while(pos<buffer.length){
    const key=integer(),wire=key%8,field=Math.floor(key/8)
    check(field>0&&field<2**29)
    if(!wire){yield [field,integer()];continue}
    const size=wire===2?integer():wire===5?4:wire===1?8:-1
    check(size>=0&&pos+size<=buffer.length)
    if(wire===2)yield [field,buffer.subarray(pos,pos+size)]
    pos+=size
  }
}

export function danmakuSegment(bvid,body,limit){
  const danmakus=[]
  for(const [key,row] of fieldsOf(body)){
    if(key!==1)continue
    check(Buffer.isBuffer(row))
    let time=0,text=''
    for(const [k,val] of fieldsOf(row)){
      if(k===2){check(Number.isInteger(val)&&val>=0&&val<=360000);time=val/1000}
      if(k===7){check(Buffer.isBuffer(val));text=str(new TextDecoder('utf8',{fatal:true}).decode(val),400)}
    }
    if(text)danmakus.push({text,time})
    if(danmakus.length>=limit)break
  }
  return {bvid,count:danmakus.length,danmakus,coverage:'first-segment'}
}

// Bind the comment area to typed dynamic metadata, never to notification prose.
async function dynamicComments(item,row,args,api){
  const oid=id(item.basic?.comment_id_str||item.basic?.rid_str),commentType=Number(item.basic?.comment_type)
  check(oid&&(row.kind==='DYNAMIC_TYPE_DRAW'&&commentType===11||row.kind==='DYNAMIC_TYPE_WORD'&&commentType===17))
  const base={ok:true,dynamicId:row.dynamicId,authorUid:row.authorUid,oid,commentType,url:'https://t.bilibili.com/'+row.dynamicId}
  const root=args.root&&args.root!=='0'?id(args.root):'',target=args.target_rpid?id(args.target_rpid):''
  check((!args.root||args.root==='0'||root&&target)&&(!args.target_rpid||target))
  const parse=(x,head)=>{
    const rpid=id(x?.rpid_str||x?.rpid),uid=id(x?.member?.mid)
    check(rpid&&uid&&(!x.oid||id(x.oid)===oid)&&(x.type==null||Number(x.type)===commentType))
    const parent=id(x.parent_str||x.parent),thread=id(x.root_str||x.root)
    check(head?!thread&&(!root||rpid===root):thread===root&&rpid!==root)
    return {rpid,uid,root:thread,parent,name:str(x.member.uname,60),content:str(x.content?.message,320)}
  }
  const found=new Map()
  for(let page=1;page<=3;page++){
    const data=await api(root?'v2/reply/reply':'v2/reply',new URLSearchParams({
      oid,type:commentType,pn:page,ps:20,...(root?{root}:{sort:0})}))
    check((data.page?.num==null||Number(data.page.num)===page)&&(data.replies===null||Array.isArray(data.replies)))
    const rows=data.replies||[]
    check(rows.length<=20)
    const add=x=>{
      const prior=found.get(x.rpid)
      check(!prior||prior.uid===x.uid&&prior.parent===x.parent)
      found.set(x.rpid,x)
    }
    if(root)add(parse(data.root,true))
    for(const x of rows)add(parse(x,!root))
    if(!target)return {...base,comments:[...found.values()].slice(0,args.num||20)}
    const hit=found.get(target)
    if(hit){
      const parent=hit.parent&&hit.parent!==hit.rpid?found.get(hit.parent):null
      return {...base,target:hit,root:root||target,rootComment:found.get(root||target),parentComment:parent||null,
        replyToUid:parent?.uid||'',replyToRpid:parent?.rpid||'',
        threadReplies:root?[...found.values()].filter(x=>x.rpid!==root).slice(-6):[]}
    }
    if(!rows.length)break
  }
  throw Error('已读取页面未核验目标动态评论')
}
