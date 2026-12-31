import {privateDiagnosticFacts} from './interaction-privacy.mjs'
import {randomUUID} from 'node:crypto'
import {isLifeResourceAdmissionError} from './life-resource-scheduler.mjs'
import {ownerWriteConfirmed} from './life-action-memory.mjs'
import {executeChosenLifeRead} from './life-willingness.mjs'
import {normalizeRecallRequest} from './recall-request.mjs'
import {normalizeVisualDetailSelection} from './active-recall-contract.mjs'
import {VIDEO_ACTION_KIND,isPrivateSessionRead,exactSessionPrivateRead,exactSessionOwnerWrite,sessionOwnerWriteKey} from './life-action-protocol.mjs'
import {AUTONOMY_AUTHORITIES,normalizeMemoryProvenance} from './life-autonomy-contract.mjs'
/** Shared turn-local read tool contract. Host capabilities are the authority;
 * the model chooses the order. No permission, scheduling or external writes
 * originate here. Only memory has a verified parameter contract for rereads. */
// Shared decision handoff, not another Agent, scheduler, prompt or budget.
// The caller owns the original scene/identity and model reservation. A model
// result is usable only while that exact authority is current on both sides.
// A stale result is not an error from the provider or a voluntary stop.
export async function executeLifeDecision({isCurrent,invoke}={}){
  const current=()=>{try{return typeof isCurrent==='function'&&isCurrent()===true}catch{return false}}
  if(!current()||typeof invoke!=='function')return {ok:false,reason:'life-decision-scope-changed',started:false}
  let value
  try{value=await invoke()}catch(error){
    // A scope change is not proof that a queued provider call started.
    // Only the existing typed admission rejection proves it never ran.
    if(!current())return {ok:false,reason:'life-decision-scope-changed',started:!isLifeResourceAdmissionError(error)}
    throw error
  }
  if(!current())return {ok:false,reason:'life-decision-scope-changed',started:true}
  return {ok:true,value,started:true}
}
export const LIFE_READ_LIMITS=Object.freeze({rounds:6,total:8,perRequest:4,memory:3})
const descriptors=Object.freeze({
  todo:'读取当前联系人相关的既有待办回执',recommendation:'读取已核验推荐入账',
  memory:'按自主 recallQueries 检索当前允许域的活体记忆，可附时间或细节范围；不同参数可再次检索',
  portrait:'读取当前联系人获准画像线索',meme:'核对当前话题的本地梗知识',
  video:'展开本评论来源的真实视频上下文',history:'展开当前会话历史',
  public_person:'查看当前真实评论者的获准公开投稿',hot_comments:'查看当前真实 BV 的公开热评',
  shared_link:'核验当前已提供的分享候选，多个候选须选择准确 ID',
  shared_original:'读取已核验分享的唯一原动态',shared_video:'观察获准分享视频的代表性画面或语音',
  recent_observations:'主人专属：查看当前账号现有观察清单',
  observation_detail:'主人专属：从已核验清单选择精确分镜，核验字节和旧描述',
  owner_todos:'主人专属：查看当前账号开放待办状态',
  owner_public_search:'主人私信：自主搜索公开主题',
  owner_public_video:'主人私信：核验本轮真实搜索候选的资料',
  owner_public_discussion:'主人私信：读取本轮已核验作品的公开讨论',
  owner_public_observe:'主人私信：观察本轮已核验作品的代表性画面与语音文字',
  owner_public_creator:'主人私信：查看本轮已核验作品的作者公开资料',
  owner_public_creator_videos:'主人私信：读取本轮已核验作者的公开投稿',
  owner_public_creator_dynamics:'主人私信：读取本轮已核验作者的公开动态',
  owner_public_focus:'主人私信：从本轮真实全局采样候选选择局部观察',
  owner_recent_actions:'主人私信：读取本账号原公开视频入选及评论发送回执'
})
// One registry of the actual read routes, not a permission source. An alias
// identifies a host adapter, not interchangeable access to its target/domain.
const episodeDescriptors=Object.freeze({
  search_public_topic:{kind:'public_search',description:'自主构思公开主题并搜索真实公开视频；仅公开隔离上下文生成参数'},
  recall_public_experience:{kind:'memory',description:'检索当前账号活体公开旧观察，不是新观看'},
  inspect_exploration:{kind:'video',description:'核验当前 Episode 提供的准确 BV 元数据'},
  inspect_creator_space:{kind:'public_person',description:'查看当前已核验作品作者的公开投稿'},
  browse_home_more:{kind:'home_feed',description:'读取当前 Episode 获准的真实首页推荐'},
  inspect_commenter_works:{kind:'public_person',description:'查看当前菜单内具备独立证据的评论者公开投稿'},
  inspect_video_discussion:{kind:'hot_comments',description:'查看当前已核验 BV 的真实公开讨论'},
  observe_video:{kind:'shared_video',description:'自主观察当前 Episode 已核验 BV 的全局代表画面，原视觉预算和证据门禁仍有效'},
  focus_video:{kind:'video_focus',description:'仅依据本次可信全局观察候选选择片段，原窗口、帧与网络预算仍有效'}
})
// Main Session uses the host's own Agent loop. Only actual read adapters
// belong here; attachment delivery, association confirmation and writes retain
// their distinct original transaction paths.
const mainDescriptors=Object.freeze({
  bili_read_dm:'指定联系人的近期私信正文',bili_whoami:'当前登录身份',bili_dm_contact_lookup:'真实已有私信联系人核验',
  bili_growth_recall:'角色成长规则',bili_experience_recall:'当前允许域的真实经历',
  bili_search:'公开视频搜索',bili_home_recommendations:'当前账号首页推荐',
  bili_subtitle:'真实字幕',bili_comments:'公开评论',bili_status:'插件运行状态',
  bili_video_info:'真实视频资料',bili_comment_thread:'公开楼中楼',bili_danmaku:'弹幕文本',
  bili_video_zones:'视频分区',bili_hot_videos:'热门视频',bili_hot_buzzwords:'热门话题',
  bili_weekly_hot:'每周必看',bili_rank:'排行榜',bili_user_info:'公开用户资料',
  bili_creator_relation_status:'当前账号创作者关系回执',bili_user_videos:'公开投稿',bili_user_dynamics:'公开动态',
  bili_favorite_lists:'收藏夹列表',bili_favorite_content:'收藏夹内容',
  bili_unread_messages:'未读消息数',bili_received_replies:'回复通知',
  bili_dynamic_comment_context:'动态公开评论上下文',bili_received_at_and_likes:'收到的@和点赞',
  dafeiyu_memory_recall:'长期记忆检索',dafeiyu_life_recall:'活体经历回忆（不含联想确认写入）',
  dafeiyu_todo_list:'当前账号待办清单',dafeiyu_recent_observations:'最近真实观察清单',
  dafeiyu_observation_detail:'准确分镜原图字节与已有描述核验'
})
// Shared capability identity is descriptive, never an alias-based dispatch or
// scope grant. E.g. memory and public_person still use their original adapters.
const reflectionDescriptors=Object.freeze({recall_detail:'读取本批已获准公开经历的既有深层采样'})
// Internal Planner adapters only: the original offered BV, evidence and budgets
// remain the authority. This inventory adds no host tool or permission.
const plannerDescriptors=Object.freeze({recall_detail:{kind:'memory',description:'展开当前已提供的公开历史观察'},revisit_video:{kind:'shared_video',description:'按原已核验缺口或历史观察自愿补看'}})
const mainCapabilities=Object.freeze({
  bili_search:'public_search',bili_video_info:'video',bili_comments:'hot_comments',bili_user_videos:'public_person',bili_user_dynamics:'public_person',
  bili_home_recommendations:'home_feed',dafeiyu_memory_recall:'memory',dafeiyu_life_recall:'memory',
  dafeiyu_recent_observations:'recent_observations',dafeiyu_observation_detail:'observation_detail',
  dafeiyu_todo_list:'owner_todos'
})
// Only already-connected Episode writes are registered. Host manual actions
// and social sends are NOT interchangeable with these autonomous capabilities.
const episodeWrites=Object.freeze({
  like_video:Object.freeze({kind:VIDEO_ACTION_KIND.like_video,executorTool:'bili_video_like',permissionFlag:'autoVideoLike',description:'点赞当前已核验视频'}),
  collect_video:Object.freeze({kind:VIDEO_ACTION_KIND.collect_video,executorTool:'bili_video_collect',permissionFlag:'autoVideoCollect',description:'收藏当前已核验视频'}),
  follow_creator:Object.freeze({kind:VIDEO_ACTION_KIND.follow_creator,executorTool:'bili_follow_creator',permissionFlag:'agentFollowEnabled',description:'关注当前已核验视频作者'}),
  comment_video:Object.freeze({kind:VIDEO_ACTION_KIND.comment_video,executorTool:'bili_reply',permissionFlag:'autoComment',description:'向当前已核验视频发表原创评论'}),
  comment_meme:Object.freeze({kind:VIDEO_ACTION_KIND.comment_meme,executorTool:'bili_reply',permissionFlag:'commentMemesEnabled',description:'选择真实梗图发表原创顶层评论'}),
  unfollow_creator:Object.freeze({kind:VIDEO_ACTION_KIND.unfollow_creator,executorTool:'bili_unfollow_creator',permissionFlag:'agentFollowEnabled',description:'取消此前自主关注的当前作者'}),
  delete_folder:Object.freeze({kind:VIDEO_ACTION_KIND.delete_folder,executorTool:'bili_favorite_folder_delete',permissionFlag:'autoFavoriteDelete',description:'删除已核验的本插件自建收藏夹'})
})
export function registeredLifeWrite(scene,action){
  return scene==='episode'&&typeof action==='string'&&Object.hasOwn(episodeWrites,action)?
    {action,...episodeWrites[action],risk:'write',capability:episodeWrites[action].kind}:null
}
export function registeredLifeWrites(scene){
  return scene==='episode'?Object.keys(episodeWrites).map(action=>registeredLifeWrite(scene,action)):[]
}
export function registeredLifeTool(scene,action){
  const read=registeredLifeRead(scene,action)
  return read?{...read,risk:'read',...(scene==='main-session'&&isPrivateSessionRead(action)?{disclosure:'private'}:{}),capability:scene==='main-session'?(mainCapabilities[action]||read.kind):read.kind}:
    registeredLifeWrite(scene,action)
}
export function registeredLifeTools(scene){
  return [...registeredLifeReads(scene).map(row=>registeredLifeTool(scene,row.action)),...registeredLifeWrites(scene)]
}
// A write cannot use the read gateway's post-I/O rejection: after dispatch
// the original sender must settle the real receipt, even if permissions change.
// Only the trusted adapter supplies the guard and the already sealed operation.
function sourceMatches(input,authority){
  if(input===undefined)return true
  const source=normalizeMemoryProvenance(input)
  return source?.authority===authority
}
const mainRecallSource=tool=>['dafeiyu_life_recall','dafeiyu_memory_recall'].includes(tool)?
  {domain:'experience',source:'main-session',authority:AUTONOMY_AUTHORITIES.memory,visibility:'private'}:undefined
export async function executeRegisteredLifeWrite({scene,action,isCurrent,write,memoryProvenance}={}){
  if(!sourceMatches(memoryProvenance,AUTONOMY_AUTHORITIES.host))return {ok:false,status:'blocked',code:'life-memory-provenance-invalid',attempted:false}
  if(!registeredLifeWrite(scene,action))return {ok:false,status:'blocked',code:'life-write-not-registered',attempted:false}
  let current=false
  try{current=typeof isCurrent==='function'&&isCurrent()===true}catch{}
  if(!current||typeof write!=='function')return {ok:false,status:'blocked',code:'authorization-changed-after-queue',attempted:false}
  return write()
}
/** Static inventory for inspection; never use it as a permission grant. */
export function registeredLifeReads(scene){
  const actions=scene==='social'?Object.keys(descriptors).map(k=>'read_'+k):
    scene==='episode'?Object.keys(episodeDescriptors):scene==='main-session'?Object.keys(mainDescriptors):scene==='reflection'?Object.keys(reflectionDescriptors):scene==='planner'?Object.keys(plannerDescriptors):[]
  return actions.map(action=>registeredLifeRead(scene,action))
}
/** The social model has already made its read choice. This is a deterministic
 * source/permission check, not a second intention model or a write credential.
 * Its inputs come from the authenticated host, never model-supplied UID/BV. */
export function authorizeRegisteredCommentReads({row,readKinds,enabled=false,accountTag='',accountUid=''}={}){
  if(enabled!==true||row?.kind!=='comment'||row.verifiedCommentSource!==true||row.privacyGuard===true||
    !/^[a-f0-9]{16}$/.test(String(accountTag))||!/^[1-9]\d{0,18}$/.test(String(accountUid))||
    !/^BV[0-9A-Za-z]{10}$/.test(String(row.bvid||''))||!/^[1-9]\d{0,19}$/.test(String(row.incomingRpid||row.rpid||''))||
    !Array.isArray(readKinds))return {ok:false,allowedReadKinds:[],reason:'not-offered'}
  const allowedReadKinds=[...new Set(readKinds)].filter(k=>k==='hot_comments'||k==='public_person'&&
    /^[1-9]\d{0,18}$/.test(String(row.uid||''))&&Number.isSafeInteger(Number(row.uid))&&String(row.uid)!==String(accountUid))
  return {ok:allowedReadKinds.length>0,allowedReadKinds,reason:allowedReadKinds.length?'life-selected':'not-offered'}
}
export function registeredLifeRead(scene,action){
  if(typeof action!=='string')return null
  if(scene==='social'&&action.startsWith('read_')){
    const kind=action.slice(5)
    return Object.hasOwn(descriptors,kind)?{action,kind,description:descriptors[kind]}:null
  }
  if(scene==='main-session'&&Object.hasOwn(mainDescriptors,action))return {action,kind:action,description:mainDescriptors[action]}
  if(scene==='reflection'&&Object.hasOwn(reflectionDescriptors,action))return {action,kind:'memory',description:reflectionDescriptors[action]}
  if(scene==='planner'&&Object.hasOwn(plannerDescriptors,action))return {action,...plannerDescriptors[action]}
  return scene==='episode'&&Object.hasOwn(episodeDescriptors,action)?{action,...episodeDescriptors[action]}:null
}
/** Only host-validated actions reach this gateway. Registration is not a
 * capability grant; the original adapter still owns permissions and receipts.
 * Scope is checked on both sides of I/O by the existing willingness helper. */
export async function executeRegisteredLifeRead({scene,actions,isCurrent,read,memoryProvenance}={}){
  if(!sourceMatches(memoryProvenance,AUTONOMY_AUTHORITIES.memory))return {ok:false,reason:'life-memory-provenance-invalid'}
  if(!Array.isArray(actions)||!actions.length||new Set(actions).size!==actions.length||
    actions.some(action=>!registeredLifeRead(scene,action))||scene!=='social'&&actions.length!==1)
    return {ok:false,reason:'life-read-not-registered'}
  return executeChosenLifeRead({chosen:true,isCurrent,read})
}
/** Drive the original scene's model -> selected read -> result -> next model
 * sequence. Effects are supplied by trusted JS adapters, never model JSON.
 * Keep each scene's existing menu, parameter validation, budgets and result
 * projection in its generator; the driver owns only sequential execution and
 * returns failures to the originating adapter. No host loop or write replay.
 * Nested specialized reads (e.g. visual lease) use the same executor. */
export async function runLifeToolCycle({scene,steps}={}){
  const execute=async effect=>{
    if(effect?.kind==='decision')return executeLifeDecision(effect)
    if(effect?.kind==='read')return executeRegisteredLifeRead({...effect,scene})
    throw Error('life-tool-cycle-invalid-effect')
  }
  const iterator=steps(execute)
  let next=await iterator.next()
  while(!next.done){
    let result
    try{result=await execute(next.value)}catch(error){next=await iterator.throw(error);continue}
    next=await iterator.next(result)
  }
  return next.value
}
/** Private disclosure in ordinary mode requires a separate, scoped Life
 * decision. A trusted /fishforce turn skips that voluntary decision but must pass
 * the same exact registered adapter. The bound main Agent owns read intent. */
const adapterReadFailed=result=>!result||typeof result!=='object'||Array.isArray(result)||result.ok===false||result.ok===undefined&&Object.hasOwn(result,'error')
export async function executeMainSessionPrivateRead({willingness,isCurrent,claim,request,uid,limit,tool='bili_read_dm',args,settleClaim,ownerTurn,dmSemanticContext,read}={}){
  const current=()=>{try{return isCurrent?.()===true}catch{return false}}
  const workMode=ownerTurn?.mode==='work'
  const unavailable=()=>workMode?({ok:false,blocked:true,reason:'owner-work-read-unavailable',error:'当前工作任务的读取工具、账号或技术门禁未通过。'}):({ok:false,reason:'life-private-read-unavailable',lifeAction:'blocked'})
  if(!current()||typeof claim!=='function'||typeof read!=='function'||
    (!workMode&&(!willingness?.decide||!willingness?.verify||!willingness?.receipt)))return unavailable()
  const target=exactSessionPrivateRead(tool==='bili_read_dm'?{tool,uid,limit}:{tool,args:args??{}})
  const descriptor=registeredLifeRead('main-session',tool)
  if(!target||!descriptor)return unavailable()
  if(workMode&&(typeof ownerTurn!=='function'||ownerTurn()!==true||typeof request!=='string'||!request.trim()))return unavailable()
  if(claim(target)!==true)return workMode?{ok:false,blocked:true,reason:'owner-work-read-already-attempted'}:{ok:false,reason:'life-private-read-already-considered',lifeAction:'blocked'}
  let delivered=false
  try{
    if(!workMode&&tool==='dafeiyu_life_recall'&&typeof ownerTurn==='function'&&ownerTurn.consumeRecallContinuation?.(target)===true){
      try{
        const execution=await executeRegisteredLifeRead({scene:'main-session',actions:[tool],memoryProvenance:mainRecallSource(tool),isCurrent:()=>current()&&ownerTurn()===true,read:()=>read(target.args)})
        if(!execution.ok||!current()||!ownerTurn()||execution.value==null)return unavailable()
        const result=normalizePrivateReadResult(execution.value)
        try{ownerTurn.advanceRecallContinuation?.(target,result)}catch{}
        delivered=!adapterReadFailed(result)
        return result
      }catch{return unavailable()}
    }
    if(!workMode&&tool==='dafeiyu_observation_detail'&&typeof ownerTurn==='function'&&ownerTurn.consumeObservationPhase?.(target)===true){
      try{
        const execution=await executeRegisteredLifeRead({scene:'main-session',actions:[tool],memoryProvenance:mainRecallSource(tool),isCurrent:()=>current()&&ownerTurn()===true,read:()=>read(target.args)})
        if(!execution.ok||!current()||!ownerTurn()||execution.value==null)return unavailable()
        const result=normalizePrivateReadResult(execution.value)
        delivered=!adapterReadFailed(result)
        return result
      }catch{return unavailable()}
    }
    if(workMode){
      if(typeof ownerTurn!=='function'||ownerTurn()!==true||typeof request!=='string'||!request.trim())
        return {ok:false,blocked:true,reason:'owner-work-read-unavailable',error:'当前工作任务来源已失效，未读取私人资料。'}
      try{
        const execution=await executeRegisteredLifeRead({scene:'main-session',actions:[tool],memoryProvenance:mainRecallSource(tool),isCurrent:()=>current()&&ownerTurn()===true,read:()=>read(target.args)})
        if(!execution.ok||!current()||!ownerTurn()||execution.value==null)return unavailable()
        const result=normalizePrivateReadResult(execution.value)
        try{ownerTurn.recordWorkEvidence?.(tool,target,result)}catch{}
        delivered=!adapterReadFailed(result)
        return result
      }catch{return unavailable()}
    }
    let choice
    try{choice=await willingness.decide({scene:'main',trigger:'main-session-private-read',sourceKey:'main-private-read:'+randomUUID(),isCurrent:current,
      candidates:[{id:'private-read',kind:'session_private_read',label:'同意向当前主人披露：'+descriptor.description}],
      evidence:{sessionPrivateRead:{...target,request:String(request||'').slice(0,2000),...(tool==='bili_read_dm'&&dmSemanticContext?{dmSemanticContext}: {})}}},{queueIfBusy:true})}catch{return unavailable()}
    if(choice?.ok!==true){
      if(!current())return {ok:false,reason:'session-or-account-not-current'}
      if(choice?.reason==='owner-turn-target-required')return {ok:false,reason:choice.reason}
      const action=choice?.voluntary===true&&['skip','defer'].includes(choice.action)?choice.action:'blocked'
      return {ok:false,reason:action==='skip'?'life-private-read-declined':action==='defer'?'life-private-read-deferred':'life-private-read-unavailable',lifeAction:action,message:action==='skip'?'鱼鱼本次不愿披露所请求的私人资料，未读取私密内容；请尊重其选择，不要在本轮改用其他工具获取。':action==='defer'?'鱼鱼本次选择延期，未读取私密内容。':'本次未获得有效 Life 意愿批准，未读取私密内容。'}
    }
    let settled=false
    try{
      if(!current()||choice.candidateId!=='private-read'||willingness.verify(choice.proof,'session_private_read',target)?.ok!==true)return unavailable()
      if(!current())return unavailable()
      const execution=await executeRegisteredLifeRead({scene:'main-session',actions:[tool],memoryProvenance:mainRecallSource(tool),isCurrent:current,read:()=>read(target.args)})
      if(!execution.ok)return unavailable()
      const result=normalizePrivateReadResult(execution.value)
      if(!current()||result===undefined||result===null)return {ok:false,reason:'session-or-account-not-current'}
      const successful=!adapterReadFailed(result)
      settled=willingness.receipt(choice.proof,{status:successful?'verified':'failed'})?.ok===true
      const authorized=settled&&current()
      delivered=authorized&&successful
      if(delivered&&tool==='dafeiyu_recent_observations')try{ownerTurn?.grantObservationPhase?.(tool,result)}catch{}
      if(delivered&&tool==='dafeiyu_life_recall')try{ownerTurn?.grantRecallContinuation?.(tool,target,result)}catch{}
      return authorized?result:unavailable()
    }catch{return unavailable()}
    finally{if(!settled)try{willingness.receipt(choice.proof,{status:'not-sent'})}catch{}}
  }finally{try{settleClaim?.(delivered)}catch{}}
}
/** Original host owns the real turn, original sender owns the platform
 * transaction. This helper seals only the proposed operation, not its result. */
export async function executeMainSessionOwnerWrite({willingness,ownerTurn,isCurrent,tool,args,dispatch,boundOwnerUid,onVerified}={}){
  const current=()=>{try{return isCurrent?.()===true&&ownerTurn?.()===true}catch{return false}}
  const workMode=ownerTurn?.mode==='work'
  const denied=(reason=workMode?'owner-work-scope-mismatch':'life-owner-write-unavailable')=>({ok:false,blocked:true,needsConfirmation:true,reason,
    error:workMode?'该操作未通过当前 /fishforce 任务范围核验，或原有平台权限不可用；未提交。':'未取得当前主人精确委托与 Life 意愿，未提交；请自然澄清或尊重鱼鱼的选择。'})
  const target=exactSessionOwnerWrite({tool,args}),request=ownerTurn?.writeRequest
  if(!current()||!target||typeof request!=='string'||!request.trim()||!ownerTurn?.claimWrite||!ownerTurn?.settleWrite||typeof dispatch!=='function'||
    (workMode?typeof willingness?.verifyOwnerWorkScope!=='function':(!willingness?.decide||!willingness?.verify||!willingness?.receipt)))return denied()
  // Identity evidence is supplied by the authenticated host, never by model tool args.
  const ownerIdentity=boundOwnerUid?{uid:String(boundOwnerUid)}:null
  const key=sessionOwnerWriteKey(target)
  if(!key||ownerTurn.claimWrite(key)!==true)return denied('life-owner-write-already-considered')
  let proof,consumed=false,completed=false,status='not-sent',receiptAttempted=false,receiptSettled=false,executionId=''
  const notifyVerified=row=>{if(completed&&current()&&executionId)try{onVerified?.({target,row,executionId})}catch{}}
  const settleReceipt=()=>{
    if(!proof||receiptAttempted)return
    receiptAttempted=true
    try{receiptSettled=willingness.receipt(proof,{status})?.ok===true}catch{}
  }
  try{
    if(workMode){
      let matches=false
      try{matches=await willingness.verifyOwnerWorkScope({request,action:{kind:'external-write',tool:target.tool,target:target.args},
        evidence:ownerTurn.workEvidence?.()||[],ownerIdentity,isCurrent:current})===true}catch{}
      if(!matches||!current())return denied('owner-work-scope-mismatch')
      const consume=(actualTool,actualArgs)=>{
        if(consumed||!current())return false
        const actual=exactSessionOwnerWrite({tool:actualTool,args:actualArgs})
        if(!actual||JSON.stringify(actual)!==JSON.stringify(target)||!current())return false
        consumed=true;executionId=randomUUID();status='uncertain';return true
      }
      const result=await dispatch(target.tool,target.args,{isCurrent:current,beforeDispatch:consume})
      if(!consumed)return denied()
      let row=result
      if(typeof row==='string')try{row=JSON.parse(row)}catch{row=null}
      completed=ownerWriteConfirmed(target,row)
      status=completed?'verified':'uncertain'
      if(!current())return {ok:false,submitted:true,no_retry:true,reason:'owner-work-scope-changed',receiptStatus:status}
      notifyVerified(row)
      return completed?result:(row&&typeof row==='object'?{...row,ok:false,no_retry:true}:{ok:false,no_retry:true,reason:'owner-work-write-unconfirmed'})
    }
    const choice=await willingness.decide({scene:'main',trigger:'main-session-owner-write',sourceKey:'main-owner-write:'+randomUUID(),isCurrent:current,
      candidates:[{id:'owner-write',kind:'session_owner_write',label:'当前主人精确委托的单项平台操作'}],evidence:{sessionOwnerWrite:{...target,request,ownerIdentity}}},{queueIfBusy:true})
    proof=choice?.proof
    if(choice?.ok!==true)return choice?.voluntary===true?{ok:false,blocked:true,reason:'life-owner-write-'+choice.action,lifeAction:choice.action,error:'鱼鱼本轮选择不执行，未提交。'}:denied()
    if(!current()||choice.candidateId!=='owner-write'||!proof)return denied()
    const consume=(actualTool,actualArgs)=>{
      if(consumed||!current()||willingness.verify(proof,'session_owner_write',{tool:actualTool,args:actualArgs})?.ok!==true||!current())return false
      consumed=true;executionId=proof.id;status='uncertain';return true
    }
    const result=await dispatch(target.tool,target.args,{isCurrent:current,beforeDispatch:consume})
    if(!consumed)return denied()
    let row=result
    if(typeof row==='string')try{row=JSON.parse(row)}catch{row=null}
    completed=ownerWriteConfirmed(target,row)
    status=completed?'verified':'uncertain'
    settleReceipt()
    if(!current())return {ok:false,submitted:true,no_retry:true,reason:'life-owner-write-scope-changed',receiptStatus:status}
    notifyVerified(row)
    return completed?result:(row&&typeof row==='object'?{...row,ok:false,no_retry:true}:{ok:false,no_retry:true,reason:'life-owner-write-unconfirmed'})
  }catch{return consumed?{ok:false,submitted:true,no_retry:true,reason:'life-owner-write-unconfirmed',error:'已交付原发送器，结果未确认，请勿自动重试。'}:denied()}
  finally{if(!workMode)settleReceipt();try{ownerTurn.settleWrite(completed&&(workMode||receiptSettled))}catch{}}
}
export const isLifeReadKind=kind=>typeof kind==='string'&&Object.hasOwn(descriptors,kind)
export const lifeReadDescription=kind=>isLifeReadKind(kind)?registeredLifeRead('social','read_'+kind).description:''
export function lifeReadKinds(value){return Array.isArray(value)?[...new Set(value.filter(isLifeReadKind))]:[]}
export function validateLifeReadRequest(requested,menu){
  if(!Array.isArray(requested)||!Array.isArray(menu)||requested.length>LIFE_READ_LIMITS.perRequest)return null
  const offered=new Set(menu.filter(x=>x.risk==='read').map(x=>x.action))
  if(requested.some(kind=>!isLifeReadKind(kind)||!offered.has('read_'+kind)))return null
  return lifeReadKinds(requested)
}
/** Project unused current capabilities, not static workflows. Budget is per
 * conversation item; the existing host still checks shared platform budgets. */
/** Normalize the effective recall parameters, never a model-supplied scope.
 * Order/case changes alone cannot manufacture a new search. */
export function lifeMemoryReadKey(queries,recall={},now=Date.now()){
  const extra=recall&&typeof recall==='object'&&!Array.isArray(recall)?recall:{}
  const normalized=normalizeRecallRequest({queries,intent:extra.intent,time:extra.time,kinds:extra.kinds},{now})
  const detail=normalizeVisualDetailSelection(extra.detail)
  if(!normalized||detail===false||detail&&(normalized.time||normalized.kinds.length||normalized.intent!=='topic_recall'))return null
  return JSON.stringify({queries:normalized.queries.map(q=>q.toLowerCase()).sort(),intent:normalized.intent,
    kinds:[...normalized.kinds].sort(),time:normalized.time?{fromDay:normalized.time.fromDay,toDay:normalized.time.toDay}:null,detail})
}
export function remainingLifeReads(offered,used=[],rounds=0,{total=new Set(used).size,memoryCount=0,allowMemoryRepeat=false,repeatableKinds=[]}={}){
  const consumed=new Set(used)
  if(rounds>=LIFE_READ_LIMITS.rounds||total>=LIFE_READ_LIMITS.total)return []
  return lifeReadKinds(offered).filter(kind=>!consumed.has(kind)||repeatableKinds.includes(kind)||kind==='memory'&&allowMemoryRepeat&&memoryCount<LIFE_READ_LIMITS.memory)
}
export function createLifeReadRuntime({allowMemoryRepeat=false,repeatableKinds=[]}={}){
  const used=new Set(),memoryKeys=new Set();let rounds=0,total=0
  return {
    get used(){return [...used]},get rounds(){return rounds},get total(){return total},get memoryCount(){return memoryKeys.size},
    available:offered=>remainingLifeReads(offered,used,rounds,{total,memoryCount:memoryKeys.size,allowMemoryRepeat,repeatableKinds}),
    validate(requested,menu,{memoryKey=null}={}){
      const kinds=validateLifeReadRequest(requested,menu)
      if(!kinds?.length||rounds>=LIFE_READ_LIMITS.rounds||total+kinds.length>LIFE_READ_LIMITS.total||kinds.some(k=>used.has(k)&&k!=='memory'&&!repeatableKinds.includes(k)))return null
      if(kinds.includes('memory')&&(!memoryKey||used.has('memory')&&(!allowMemoryRepeat||memoryKeys.has(memoryKey)||memoryKeys.size>=LIFE_READ_LIMITS.memory)))return null
      return kinds
    },
    record(kinds,{memoryKey=null}={}){for(const k of kinds)used.add(k);if(kinds.includes('memory'))memoryKeys.add(memoryKey);total+=kinds.length;rounds++}
  }
}

// The same role-facing vocabulary applies to every channel. These are
// semantic instructions to the original Life voice, not canned replies.
export {ROLE_DISCLOSURE_EXPRESSION} from './life-voice-context.mjs'
export function roleDisclosureChoice(choice){
  const facts={
    'prefer-not-to-share':'这是你自己的选择：不分享本次私人资料。',
    'not-now':'这是你自己的选择：此刻不分享。',
    'not-authorized':'这些资料不属于当前交流可分享的范围。',
    'not-confirmed':'本次没有形成分享决定；不交付私人资料，也不替你假定主动拒绝。',
    'unavailable':'本次无法取得或交付所请求的资料；不是你主动拒绝。'
  }
  const key=Object.hasOwn(facts,choice)?choice:'unavailable'
  return {ok:false,choice:key,fact:facts[key]}
}
/** A work presentation is valid only while the ORIGINAL host turn is current.
 * Never infer it from an incoming Bilibili message or tool parameter. */
export function projectBoundPrivateReadForRole(result,turn,tool){
  let current=false;try{current=typeof turn==='function'&&turn()===true}catch{}
  const receipt=normalizePrivateReadResult(result)
  const view=projectPrivateReadForRole(turn&&!current?{ok:false,reason:'session-or-account-not-current'}:receipt,current&&turn.mode==='work'?'work':'life',tool)
  // A current authenticated owner may ask for technical facts in either mode.
  // Keep arbitrary adapter prose, secret fields and rejected bodies out.
  const diagnostic=current?privateDiagnosticFacts(receipt):null
  return diagnostic?{...view,ownerDiagnostic:diagnostic}:view
}
/** Keep the internal result unchanged; project only at the model boundary.
 * Do not supply fixed emotional reasons or turn technical failure into refusal. */
// These are existing adapter payload contracts, not natural-language rules or
// a new access allowlist. Keep private content, provenance, exact selectors,
// pagination and native attachment descriptors; do not expose unrelated receipt
// fields. Platform API data retains its original business payload and IDs.
const privateRolePayloads=Object.freeze({
  bili_read_dm:'ok talker_uid messages count note',
  bili_dm_contact_lookup:'ok receiver_uid receiver_name incomingAt hasUnansweredInbound note',
  bili_experience_recall:'ok rows note',
  bili_home_recommendations:'ok source count videos note',
  bili_creator_relation_status:'ok accountUid creatorUid bvid selectedToday verifiedEncounters followOpportunity followCurrent followHistory videoActionHistory videoActionDates collectCurrent verifiedLifeFacts note',
  bili_favorite_lists:'ok uid count lists',
  bili_favorite_content:'ok media_id page has_more count medias',
  dafeiyu_memory_recall:'ok context source associationCandidate',
  dafeiyu_life_recall:'ok memories experiences privateRecognitions visualAssociations associationCandidate associationConfirmed relationType recallPage bvid memoryId fragments sources totalFragments returnedFragments remainingFragments bytes budgetBytes hasMore truncated nextCursor missingSources partialSources requestedRangeMs firstCurrentObservation certainty note revisitCandidate',
  dafeiyu_todo_list:'ok items',
  dafeiyu_recent_observations:'ok retentionHours imagesIncluded imageBytesVerified reason rows truncated',
  dafeiyu_observation_detail:'ok id file bvid at times imageBytesVerified previousDescriptions previousObservationSummary newVisualInference',
  dafeiyu_share_sticker:'ok attachmentPrepared deliveryConfirmed receipt attachment',
  dafeiyu_share_observation:'ok attachmentPrepared deliveryConfirmed receipt attachment'
})
function normalizePrivateReadResult(result){
  if(typeof result!=='string')return result
  try{return JSON.parse(result)}catch{return {ok:false,reason:'private-read-result-unavailable'}}
}
function privateReadFacts(result,tool){
  const fields=privateRolePayloads[tool]
  if(fields)return Object.fromEntries(fields.split(' ').filter(key=>Object.hasOwn(result,key)).map(key=>[key,result[key]]))
  // These two platform notifications and unread counts are already platform
  // payloads, not plugin diagnostic envelopes. Keep content and platform status.
  if(tool==='bili_received_at_and_likes')return {
    ...(Object.hasOwn(result,'at')?{at:result.at}:{}),...(Object.hasOwn(result,'likes')?{likes:result.likes}:{}),
    ...(Object.hasOwn(result,'at_error')?{atUnavailable:true}:{}),...(Object.hasOwn(result,'likes_error')?{likesUnavailable:true}:{})
  }
  return result
}
export function projectPrivateReadForRole(result,mode='life',tool){
  result=normalizePrivateReadResult(result)
  if(!result||typeof result!=='object'||Array.isArray(result))return roleDisclosureChoice('unavailable')
  if(!adapterReadFailed(result))return privateReadFacts(result,tool)
  if(result.ok!==false)return roleDisclosureChoice('unavailable')
  const reason=String(result.reason||'')
  // Preserve typed selection/pagination failures needed for the original recall
  // and association protocols, not an invitation to retry a privacy refusal.
  if(['invalid-detail-target','invalid-detail-time-range','invalid-detail-selector','invalid-detail-cursor',
    'detail-cursor-stale','detail-write-pending','detail-invalid','detail-unavailable','detail-budget-too-small',
    'detail-render-budget-exceeded','association-offer-unavailable','association-evidence-rejected',
    'association-observation-unavailable','association-scope-unavailable','association-storage-capacity',
    'association-render-budget-exceeded','invalid-memory-kind','budget-too-small'].includes(reason)){
    const view={ok:false,reason}
    for(const key of ['totalFragments','minimumBytes','budgetBytes'])if(Number.isSafeInteger(result[key])&&result[key]>=0)view[key]=result[key]
    for(const key of ['recallPage','hasMore','pending'])if(typeof result[key]==='boolean')view[key]=result[key]
    if(Array.isArray(result.requestedRangeMs)&&result.requestedRangeMs.length===2&&result.requestedRangeMs.every(Number.isSafeInteger))view.requestedRangeMs=[...result.requestedRangeMs]
    return view
  }
  if(tool==='dafeiyu_life_recall'&&['no-detail','no-detail-in-time-range'].includes(reason)){
    return {ok:false,reason,...(result.revisitCandidate?{revisitCandidate:result.revisitCandidate}:{})}
  }
  if(mode==='work'&&['life-private-read-declined','life-private-read-deferred','life-private-read-already-considered'].includes(reason))return roleDisclosureChoice('unavailable')
  if(reason==='life-private-read-declined'&&result.lifeAction==='skip')return {...roleDisclosureChoice('prefer-not-to-share'),fact:'你选择不分享；没有读取正文或交付所请求的私人资料。'}
  if(reason==='life-private-read-deferred'&&result.lifeAction==='defer')return {...roleDisclosureChoice('not-now'),fact:'你选择此刻不分享；没有读取正文或交付所请求的私人资料。'}
  if(reason==='life-private-read-already-considered')return {ok:false,choice:'already-settled',fact:'本轮不再尝试披露。'}
  if(reason==='owner-contact-unavailable')return {ok:false,choice:'unavailable',fact:'还没有可用的已绑定主人 B站身份；请检查主人账号绑定，没有读取正文。'}
  if(['owner-turn-target-required','contact-ambiguous','contact-needs-clarification','conflicting-contact-selectors'].includes(reason))return {ok:false,choice:'clarify-person',fact:'还不能确定要查看谁的私信；没有读取正文。',...(typeof result.suggestedName==='string'?{suggestedName:result.suggestedName}:{})}
  return roleDisclosureChoice('unavailable')
}
