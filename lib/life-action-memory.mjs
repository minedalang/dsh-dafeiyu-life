/** dev.30: verified actions become ordinary fading Life episodes, never a
 * parallel permanent 'recommended videos' memory or an outbound permission.
 * A callback must only run AFTER the canonical source verified its result.
 */
import {createHash} from 'node:crypto'
import {extractBiliDmReceiptId} from './dm-send-receipt.mjs'
import {verifyLifePublicMetadata} from './life-public-metadata.mjs'
import {confirmedOwnerCommentReceipt} from './owner-comment-receipt.mjs'
const SCOPE=/^[a-f0-9]{16}$/
const UID=/^[1-9]\d{0,18}$/
const RPID=/^[1-9]\d{0,29}$/
const DYNAMIC=/^[1-9]\d{5,19}$/
const BV=/^BV[0-9A-Za-z]{10}$/
/** One vocabulary for verified Life experiences, wake receipts and fading
 * episodes. This is a descriptive contract, NOT a platform send authority. */
export const LIFE_ACTION_NAMES=Object.freeze({
 share_video:'向已授权的收件人推荐公开视频',video_like:'给视频点赞',dynamic_like:'给好友分享的动态点赞',dynamic_comment:'评论好友分享的动态',
 video_collect:'收藏视频',video_follow:'关注视频作者',video_unfollow:'取关视频作者',
 video_folder_delete:'删除自己创建的收藏夹',video_comment:'发表原创主评论',
 dm_reply:'回复私信',dm_follow:'自主关注私信联系人',dm_unfollow:'自主取关私信联系人',comment_reply:'回复公开评论',followup:'完成待办回访',
 owner_care:'主动关心主人',friend_outreach:'联系已授权好友',dynamic_post:'发表生活动态',
 read_public_search:'检索公开作品并获得真实结果',read_video_metadata:'核实公开视频的元数据',
 inspect_creator_space:'查看视频作者的公开投稿',inspect_public_person:'查看已核验交流对象的公开作品',
 review_public:'复核已有公开互动证据',todo_read:'处理一个已接受的只读待办'
})
export const LIFE_VERIFIED_WRITE_ACTIONS=Object.freeze([
 'dm_reply','dm_follow','dm_unfollow','comment_reply','share_video','video_like','video_collect','video_follow',
 'video_unfollow','video_folder_delete','video_comment','dynamic_like','dynamic_comment','followup','owner_care','friend_outreach','dynamic_post'
])
export const LIFE_PRIVATE_ACTIONS=Object.freeze(['share_video','dm_reply','dm_follow','dm_unfollow','followup','owner_care','friend_outreach'])
const ACTIONS=new Set(Object.keys(LIFE_ACTION_NAMES))
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,max)

// Reuse the existing owner-comment source namespace. The physical identity is
// the authenticated account + exact target + actual outgoing comment ID, not
// the incoming comment, willingness ID, body, execution ID or caller.
const exactDecimal=value=>typeof value==='number'&&!Number.isSafeInteger(value)?'':RPID.test(String(value||''))?String(value):''
export function publicCommentReceiptProof({accountTag,bvid='',dynamicId='',receiptId,reply=false,at=Date.now()}={}){
 const id=exactDecimal(receiptId)
 if(!SCOPE.test(accountTag)||!id||!(BV.test(bvid)&&!dynamicId||DYNAMIC.test(dynamicId)&&!bvid))return null
 return {action:dynamicId?'dynamic_comment':reply?'comment_reply':'video_comment',accountTag,
  sourceId:dynamicId?'owner-dynamic-comment:'+dynamicId+':'+id:'owner-video-comment:'+bvid+':'+id,
  ...(bvid?{bvid}:{dynamicId}),at,verified:true,source:'main-session',physicalReceipt:true,commentReceiptId:id,reply:reply===true}
}
export function confirmedPublicCommentProof({tool,args,row,accountTag,at=Date.now()}={}){
 if(typeof row==='string')try{row=JSON.parse(row)}catch{return null}
 if(!args||!row)return null
 if(tool==='bili_reply_manual'){
  if(row.bvid!==args.bvid)return null
  const reply=Number(args.rpid)>0,ack=confirmedOwnerCommentReceipt(row,reply?'reply':'comment')
  return ack.ok?publicCommentReceiptProof({accountTag,bvid:args.bvid,receiptId:ack.rpid,reply,at}):null
 }
 if(tool==='bili_reply'){
  // With an explicit external aid, the Python adapter must have proved its
  // actual BV binding. No guessing from notification metadata after POST.
  if(row.success!==true||Number(args.aid||0)>0&&row.receipt_bvid!==args.bvid||
     row.receipt_bvid!==undefined&&row.receipt_bvid!==args.bvid)return null
  return publicCommentReceiptProof({accountTag,bvid:args.bvid,receiptId:row.rpid_str||row.rpid,reply:Number(args.rpid)>0,at})
 }
 if(tool==='bili_dynamic_reply_inbox'){
  if(row.ok!==true||String(row.dynamicId)!==String(args.dynamic_id))return null
  return publicCommentReceiptProof({accountTag,dynamicId:String(args.dynamic_id),receiptId:row.rpid,reply:true,at})
 }
 if(tool==='bili_dynamic_comment_manual'){
  if(!ownerWriteConfirmed({tool,args},row)||row.action!==(args.target_rpid?'dynamic-reply':'dynamic-comment'))return null
  return publicCommentReceiptProof({accountTag,dynamicId:String(args.dynamic_id),receiptId:row.sentRpid,reply:!!args.target_rpid,at})
 }
 return null
}
// The direct video adapter returns the actual post text after all mention
// handling. Dynamic text is sent verbatim by its separately verified path.
export function publicCommentWordsEvent(proof,value){
 if(proof?.physicalReceipt!==true||!SCOPE.test(proof.accountTag)||!exactDecimal(proof.commentReceiptId)||typeof value!=='string'||!value.trim())return null
 const target=proof.bvid||proof.dynamicId,id=proof.commentReceiptId
 const video=BV.test(proof.bvid||'')&&!proof.dynamicId,dynamic=DYNAMIC.test(proof.dynamicId||'')&&!proof.bvid
 if(!video&&!dynamic)return null
 return {kind:'comment',key:'comment:'+(dynamic?'dynamic:':'')+target+':'+id,accountTag:proof.accountTag,
  ...(video?{bvid:target}:{contentType:'dynamic',dynamicId:target}),rpid:id,reply:proof.reply===true,
  text:clean(value,240),at:proof.at}
}
export function confirmedCommentWords(tool,row){
 if(typeof row==='string')try{row=JSON.parse(row)}catch{return ''}
 return tool==='bili_reply_manual'?row?.receipt?.receipt_text:row?.receipt_text
}
// Exactly one physical DM link per recipient, platform bubble and BV. The
// receipt digest is the existing recommendation ledger digest; raw keys,
// message text and private motives never enter this action episode.
export function physicalDmLinkProof({accountTag,recipientUid,receiptDigest,bvid,at=Date.now()}={}){
 if(!SCOPE.test(accountTag)||!UID.test(recipientUid)||!BV.test(bvid)||! /^[a-f0-9]{64}$/.test(receiptDigest||''))return null
 return {action:'share_video',accountTag,sourceId:'bili-dm-link:'+receiptDigest+':'+bvid,bvid,recipientUid,at,verified:true,physicalLink:true}
}
export function confirmedDmLinkProofs({accountTag,uid,receiptId,text,at=Date.now()}={}){
 if(!SCOPE.test(accountTag)||!UID.test(String(uid))||typeof receiptId!=='string'||!receiptId||receiptId.length>160||typeof text!=='string')return []
 const receiptDigest=createHash('sha256').update(JSON.stringify([accountTag,String(uid),receiptId])).digest('hex')
 // Only explicit canonical Bilibili URLs. No bare BV, short-link expansion,
 // external page, private prose inference or model-generated intent.
 const links=[...text.matchAll(/(?:^|[\s（(「『【，。；：、])https:\/\/www\.bilibili\.com\/video\/(BV[0-9A-Za-z]{10})(?=$|[\s/?#)）】」』，。；：、])/g)]
 return [...new Set(links.map(m=>m[1]))].map(bvid=>physicalDmLinkProof({accountTag,recipientUid:String(uid),receiptDigest,bvid,at})).filter(Boolean)
}
export function verifiedDynamicPostProof({accountTag,dynamicId,text,verifiedAt}={}){
 const at=typeof verifiedAt==='string'?Date.parse(verifiedAt):verifiedAt
 if(!SCOPE.test(accountTag)||!DYNAMIC.test(String(dynamicId))||!Number.isSafeInteger(at)||at<946684800000||
    typeof text!=='string'||!text.trim())return null
 return {action:'dynamic_post',accountTag,sourceId:'verified-dynamic:'+String(dynamicId),dynamicId:String(dynamicId),
  publicText:text,at,verified:true,physicalReceipt:true,verifiedPublication:true}
}

export function verifiedLifeActionEvent({action='',accountTag='',sourceId='',bvid='',title='',recipientUid='',at=Date.now(),verified=false,visibility='',source='',physicalLink=false,dynamicId='',publicText='',verifiedPublication=false}={}){
 if(verified!==true||!ACTIONS.has(action)||!SCOPE.test(accountTag)||
   typeof sourceId!=='string'||sourceId.length<6||sourceId.length>200||
   !Number.isSafeInteger(at)||at<946684800000||at>Date.now()+60_000)return null
 if(visibility&& (visibility!=='private-session'||LIFE_PRIVATE_ACTIONS.includes(action)))return null
 if(action==='share_video'&&(!BV.test(bvid)||!UID.test(recipientUid)))return null
 if(['video_like','video_collect','video_follow','video_comment','read_video_metadata','inspect_creator_space'].includes(action)&&!BV.test(bvid))return null
 const digest=createHash('sha256').update(accountTag+'\0'+action+'\0'+sourceId).digest('hex').slice(0,32)
 const link=physicalLink===true&&action==='share_video'&&/^bili-dm-link:[a-f0-9]{64}:BV[0-9A-Za-z]{10}$/.test(sourceId)&&sourceId.endsWith(':'+bvid)
 const publication=verifiedPublication===true&&action==='dynamic_post'&&DYNAMIC.test(dynamicId)&&sourceId==='verified-dynamic:'+dynamicId
 return {kind:'action',key:`life-action:${accountTag}:${link?'delivered-link:':''}${digest}`,verified:true,action,accountTag,at,
   ...(publication?{dynamicId,publicText:clean(publicText,175),verifiedPublication:true}:action==='dynamic_comment'&&DYNAMIC.test(dynamicId)?{dynamicId}:{}),...(visibility?{visibility}:{}),...(source==='main-session'?{source}:{}),
   ...(BV.test(bvid)?{bvid}:{}),...(BV.test(bvid)&&title?{title:clean(title,140)}:{}),
   ...(action==='share_video'?{recipientUid}:{} )}
}

// Owner-ordered DM uses the existing private action vocabulary. No recipient,
// body, raw receipt or owner request is persisted in this memory projection.
export function verifiedOwnerDmActionProof({action,accountTag,receiverUid,result,at=Date.now()}={}){
 if(!['dm_reply','friend_outreach'].includes(action)||!SCOPE.test(accountTag)||!UID.test(String(receiverUid||''))||
   result?.ok!==true||result.receipt?.success!==true||String(result.receiver_uid)!==String(receiverUid))return null
 const receipt=extractBiliDmReceiptId(result.receipt)
 if(!receipt)return null
 const sourceId='owner-dm:'+createHash('sha256').update(JSON.stringify([String(receiverUid),receipt])).digest('hex')
 return {action,accountTag,sourceId,at,verified:true}
}

export function ownerWriteConfirmed({tool,args},row){
  if(row?.ok!==true)return false
  switch(tool){
    case 'bili_video_like_manual':return row.liked===true&&row.bvid===args.bvid
    case 'bili_video_collect_manual':return row.collected===true&&row.bvid===args.bvid&&row.folder===(args.create_folder?'大肥鱼·'+args.folder_title.replace(/^大肥鱼·/,''):args.folder_title)
    case 'bili_follow_creator_manual':return row.action==='follow'&&row.bvid===args.bvid&&Number(row.uid)>0
    case 'bili_unfollow_creator_manual':return row.action==='unfollow'&&String(row.uid)===String(args.uid)
    case 'bili_reply_manual':return row.bvid===args.bvid&&row.receipt?.success===true
    case 'bili_dynamic_comment_manual':return row.dynamicId===args.dynamic_id&&typeof row.sentRpid==='string'&&/^[1-9][0-9]{0,29}$/.test(row.sentRpid)&&String(row.targetRpid||'')===args.target_rpid&&(!args.root||String(row.root)===args.root)
    case 'bili_send_message_manual':case 'bili_reply_existing_dm_manual':return String(row.receiver_uid)===String(args.receiver_uid)&&row.receipt?.success===true
    default:return false
  }
}

// The fact of a confirmed owner-session operation is independent of its
// request/motive. Preserve the action vocabulary; a session-only result is
// not evidence that the account's action is publicly visible. No private
// text, query, folder, reason, UID or raw platform receipt enters the event.
const OWNER_PLATFORM_ACTIONS=Object.freeze({
 bili_video_like_manual:'video_like',bili_video_collect_manual:'video_collect',
 bili_follow_creator_manual:'video_follow',bili_unfollow_creator_manual:'video_unfollow',
 bili_reply_manual:'video_comment',bili_dynamic_comment_manual:'dynamic_comment'
})
export function verifiedOwnerPlatformActionProof({target,row,executionId,accountTag,at=Date.now()}={}){
 const tool=target?.tool,args=target?.args,action=OWNER_PLATFORM_ACTIONS[tool]
 if(!action||!args||!SCOPE.test(accountTag)||typeof executionId!=='string'||executionId.length<6||executionId.length>180||!ownerWriteConfirmed(target,row))return null
 if(tool==='bili_follow_creator_manual'&&(!UID.test(String(row.uid))||typeof row.uid==='number'&&!Number.isSafeInteger(row.uid)||args.expected_author_uid&&String(row.uid)!==args.expected_author_uid))return null
 let sourceId='owner-operation:'+executionId,kind=action
 if(tool==='bili_reply_manual'){
  const reply=Number(args.rpid)>0,receipt=confirmedOwnerCommentReceipt(row,reply?'reply':'comment')
  if(!receipt.ok||!receipt.rpid)return null
  return publicCommentReceiptProof({accountTag,bvid:args.bvid,receiptId:receipt.rpid,reply,at})
 }else if(tool==='bili_dynamic_comment_manual'){
  return publicCommentReceiptProof({accountTag,dynamicId:args.dynamic_id,receiptId:row.sentRpid,reply:!!args.target_rpid,at})
 }
 // A successful submission to a public comment area is a public-directed
 // action fact, not proof of its current page visibility. Keep only that
 // fact in the original public action vocabulary. Account-state operations
 // have no independently public completion evidence in this Session result.
 const publicSubmission=['bili_reply_manual','bili_dynamic_comment_manual'].includes(tool)
 return {action:kind,accountTag,sourceId,at,verified:true,...(publicSubmission?{source:'main-session'}:{visibility:'private-session'}),...(BV.test(args.bvid)?{bvid:args.bvid}:{})}
}

// A completed TODO has its own authoritative execution identity. Match the
// persisted original target, rather than a recently completed task or BV.
export function verifiedOwnerTodoActionProof({task,completed,accountTag,accountUid}={}){
 const item=completed?.item,data=completed?.result?.data
 if(!task||!SCOPE.test(accountTag)||completed?.ok!==true||completed.result?.ok!==true||item?.id!==task.id||item.type!==task.type||item.status!=='done'||!Number.isSafeInteger(item.completedAt)||item.completedAt<=0||item.completedAt===task.completedAt||typeof item.attemptId!=='string'||!item.attemptId||item.attemptId===task.attemptId)return null
 const args={bvid:task.bvid,uid:Number(task.uid),folder_title:task.folderTitle,create_folder:task.createFolder===true,rpid:Number(task.rpid)||0,root:Number(task.root)||0}
 const executionId='todo-done:'+item.id+':'+item.completedAt
 const tools={like_video:'bili_video_like_manual',collect_video:'bili_video_collect_manual',follow_creator:'bili_follow_creator_manual',unfollow_creator:'bili_unfollow_creator_manual',comment_video:'bili_reply_manual'}
 const tool=tools[task.type]
 if(tool){
  if(task.ownerAuthorized!==true||item.ownerAuthorized!==true||['bvid','uid','folderTitle','createFolder','rpid','root','text'].some(k=>item[k]!==task[k]))return null
  return verifiedOwnerPlatformActionProof({target:{tool,args},row:data,executionId,accountTag,at:item.completedAt})
 }
 // No new visual proof here: skim is handled by the original verified watch
 // TODO checker in the host. Reads with private parameters do not persist them.
 if(task.type==='search_videos'&&item.topic===task.topic&&data?.keyword===String(task.topic||'').trim().slice(0,100)&&Array.isArray(data.videos)&&data.count===data.videos.length&&data.ok!==false)return {action:'read_public_search',accountTag,sourceId:executionId,at:item.completedAt,verified:true,visibility:'private-session'}
 if(['inspect_my_space','inspect_creator_videos'].includes(task.type)&&item.uid===task.uid&&Array.isArray(data?.videos)&&data.count===data.videos.length&&data.ok!==false&&UID.test(String(data.uid||''))&&String(data.uid)===String(task.type==='inspect_my_space'?accountUid||'':task.uid))return {action:'todo_read',accountTag,sourceId:executionId,at:item.completedAt,verified:true,visibility:'private-session'}
 return null
}

// Direct Session reads reuse the actual adapter result, not a model assertion
// or a cached metadata delivery. The host calls this only for a fresh dispatch.
const OWNER_EXPERIENCE_READS=Object.freeze({
 bili_search:'read_public_search',bili_video_info:'read_video_metadata',
 bili_user_videos:'inspect_public_person',bili_user_dynamics:'inspect_public_person',
 bili_comments:'review_public',bili_comment_thread:'review_public',bili_danmaku:'review_public'
})
export const isOwnerExperienceRead=tool=>Object.hasOwn(OWNER_EXPERIENCE_READS,tool)
export function verifiedOwnerDirectReadProof({tool,args,row,executionId,accountTag,at=Date.now()}={}){
 if(!isOwnerExperienceRead(tool)||!args||!SCOPE.test(accountTag)||typeof executionId!=='string'||executionId.length<6||executionId.length>180||!row||typeof row!=='object'||Array.isArray(row)||row.ok===false||row.isError===true||row.error!==undefined||row.failureCode||typeof row.code==='number'&&row.code!==0)return null
 const list=key=>Array.isArray(row[key])&&row.count===row[key].length
 const bvid=String(args.bvid||'')
 if(tool==='bili_search'&&(typeof args.keyword!=='string'||!args.keyword.trim()||row.keyword!==args.keyword||!list('videos')))return null
 if(tool==='bili_video_info'&&!verifyLifePublicMetadata(bvid,row).ok)return null
 if(tool==='bili_user_videos'&&(!Number.isSafeInteger(args.uid)||args.uid<1||String(row.uid)!==String(args.uid)||row.page!==args.pn||!list('videos')))return null
 if(tool==='bili_user_dynamics'&&(!Number.isSafeInteger(args.uid)||args.uid<1||String(row.uid)!==String(args.uid)||row.ok!==true||row.visibility!=='anonymous-public'||!list('dynamics')||row.dynamics.length===0||row.dynamics.some(x=>String(x?.authorUid)!==String(args.uid))))return null
 if(tool==='bili_comments'&&(!BV.test(bvid)||row.bvid!==bvid||!list('comments')||row.read_evidence?.verified===false))return null
 if(tool==='bili_comment_thread'&&(!BV.test(bvid)||row.bvid!==bvid||!Number.isSafeInteger(args.root)||args.root<1||String(row.root)!==String(args.root)||!Array.isArray(row.replies)||row.read_evidence?.verified===false||row.root_comment&&String(row.root_comment.rpid)!==String(args.root)))return null
 if(tool==='bili_danmaku'&&(!BV.test(bvid)||row.bvid!==bvid||!list('danmakus')))return null
 return {action:OWNER_EXPERIENCE_READS[tool],accountTag,sourceId:'owner-read:'+executionId,at,verified:true,visibility:'private-session',source:'main-session',...(BV.test(bvid)?{bvid}:{})}
}
