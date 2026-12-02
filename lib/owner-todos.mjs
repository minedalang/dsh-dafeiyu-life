/**
 * Unified, backward-compatible Bilibili accepted-TODO ledger.
 * All channels share one lifecycle. Received suggestions are NOT accepted tasks;
 * external writes still require independently authenticated owner authorization.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync, rmSync, openSync, closeSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'

const FILE='owner-todos.json'
const VERSION=1
const MAX_FILE=1_000_000
const MAX_ITEMS=500
const CLOSED=new Set(['done','dismissed'])
const ACTIVE=new Set(['open','deferred','running','uncertain','blocked'])
const cleanEvent=(from,to,at,reason='')=>({from:clean(from,24),to:clean(to,24),at,reason:clean(reason,100)})
const logTransition=(row,to,at,reason='')=>{row.history=Array.isArray(row.history)?row.history.slice(-5):[];row.history.push(cleanEvent(row.status,to,at,reason));row.status=to}
const publicTask=row=>{const safe={...row};delete safe.text;if(safe.origin&&safe.origin.kind!=='owner-dm'&&safe.origin.kind!=='owner-session'){safe.origin={...safe.origin,quotedText:''}}return safe}
const DAY=86400000
const BV=/^BV[0-9A-Za-z]{10}$/
const UID=/^[1-9]\d{0,18}$/
const commentId=v=>{const n=Number(v);return Number.isSafeInteger(n)&&n>0?n:0}
export const OWNER_TODO_TYPES=new Set(['watch_video','like_video','inspect_my_space','inspect_creator_videos','search_videos','check_notifications','collect_video','follow_creator','unfollow_creator','comment_video','dm_friend'])
export const WRITE_TODO_TYPES=new Set(['like_video','collect_video','follow_creator','unfollow_creator','comment_video','dm_friend'])
const TYPES=OWNER_TODO_TYPES
export const READ_TODO_TYPES=new Set([...OWNER_TODO_TYPES].filter(type=>!WRITE_TODO_TYPES.has(type)))
const WRITE_TYPES=WRITE_TODO_TYPES
const clean=(v,n=180)=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n)
const safeInt=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>{const n=Number(v);return Number.isSafeInteger(n)?Math.max(min,Math.min(max,n)):min}
const fileOf=dir=>join(dir,FILE)
const LOCKFILE='.owner-todos-write.lock'
const sleepMs=milliseconds=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,milliseconds)
/** Shared across Node processes. Only the JSON read/modify/atomic-rename
 * transaction is guarded; never hold this lock across Bilibili network calls.
 * On crash, leave the lock for explicit review rather than silently guessing
 * whether a previous write was committed.
 */
export function createTodoTransaction({dataDir,now=Date.now}={}){
  if(!dataDir)throw TypeError('待办事务目录不能为空')
  const path=join(dataDir,LOCKFILE)
  let depth=0
  const info=()=>{
    try{
      const st=lstatSync(path)
      if(!st.isFile()||st.isSymbolicLink()||st.size>4096)throw Error('待办事务锁不安全')
      let pid=0
      try{pid=Number(JSON.parse(readFileSync(path,'utf8')).pid)||0}catch{}
      return {held:true,pid,ageMs:Math.max(0,Date.now()-st.mtimeMs)}
    }catch(e){if(e?.code==='ENOENT')return {held:false};throw e}
  }
  const withLock=fn=>{
    if(depth>0)return fn()
    mkdirSync(dataDir,{recursive:true,mode:0o700})
    // Windows antivirus and slow storage can delay a short critical section;
    // keep fail-closed behavior for an abandoned lock, but allow a bounded wait.
    const deadline=Date.now()+6000
    let fd
    while(fd===undefined){
      try{fd=openSync(path,'wx',0o600);writeFileSync(fd,JSON.stringify({pid:process.pid,at:Date.now()})+'\n')}
      catch(e){
        if(fd!==undefined){try{closeSync(fd)}catch{}fd=undefined}
        if(e?.code!=='EEXIST')throw e
        if(Date.now()>deadline)throw Error('待办账本正由另一进程修改或上次中断，未覆盖现有状态；请在运行诊断核对')
        sleepMs(15)
      }
    }
    depth++
    try{return fn()}
    finally{depth--;try{closeSync(fd)}finally{rmSync(path,{force:true})}}
  }
  const recover=({confirm=false}={})=>{
    if(confirm!==true)return {ok:false,error:'需要明确确认'}
    const lock=info()
    if(!lock.held)return {ok:true,recovered:false}
    if(lock.ageMs<30000)return {ok:false,error:'事务锁刚建立，禁止解除'}
    if(lock.pid>0){try{process.kill(lock.pid,0);return {ok:false,error:'锁所属进程仍在运行'}}catch(e){if(e?.code!=='ESRCH')return {ok:false,error:'无法确认锁所属进程已结束'}}}
    // File rename is atomic; only one reviewer can claim the stale lock.
    const tombstone=path+'.review-'+randomUUID()
    try{renameSync(path,tombstone)}catch(e){return {ok:false,error:'锁已被其它恢复流程处理：'+String(e?.code||'unknown')}}
    rmSync(tombstone,{force:true})
    return {ok:true,recovered:true,note:'仅解除待办读改写事务锁，不修改任何已接受待办或平台回执'}
  }
  return {withLock,info,recover}
}
function blank(){return {version:VERSION,items:[],lastUpdatedAt:0,lastAutoReviewAt:0}}
function read(dir){
  const file=fileOf(dir)
  try{
    validateLocalDataPath(dir,{allowMissing:true})
    const st=storagePathEntry(file)
    if(!st)return blank()
    if(!st.isFile()||st.isSymbolicLink()||st.size>MAX_FILE)throw Error('待办文件不安全或过大')
    const x=JSON.parse(readFileSync(file,'utf8'))
    if(x?.version!==VERSION||!Array.isArray(x.items))throw Error('待办文件版本不兼容')
    return {...blank(),...x,items:x.items.filter(x=>x&&typeof x.id==='string').slice(-MAX_ITEMS)}
  }catch(e){throw e}
}
function write(dir,data,now=Date.now()){
  mkdirSync(dir,{recursive:true});const file=fileOf(dir)
  if(storagePathEntry(file)?.isSymbolicLink())throw Error('待办文件是符号链接，拒绝写入')
  const out={version:VERSION,lastUpdatedAt:now,lastAutoReviewAt:safeInt(data.lastAutoReviewAt,0,8.64e15),items:(data.items||[]).slice(-MAX_ITEMS)}
  const tmp=file+`.${process.pid}.${randomUUID()}.tmp`
  const content=JSON.stringify(out)+'\n';if(Buffer.byteLength(content,'utf8')>MAX_FILE)throw Error('待办写入超过安全容量，保留原件');writeFileSync(tmp,content,{encoding:'utf8',mode:0o600});renameSync(tmp,file);return out
}
function validate(input,{source='owner',now=Date.now()}={}){
  const type=String(input?.type||'')
  if(!TYPES.has(type))return {ok:false,error:'不支持的待办类型'}
  const bvid=String(input?.bvid||'').trim()
  const uid=String(input?.uid||'').trim()
  const topic=clean(input?.topic||'',120)
  if(['watch_video','like_video','collect_video','follow_creator','comment_video'].includes(type)&&!BV.test(bvid))return {ok:false,error:'此待办需要一个真实 BV 号'}
  if(['inspect_creator_videos','unfollow_creator','dm_friend'].includes(type)&&!UID.test(uid))return {ok:false,error:'此待办需要有效 UID'}
  if(type==='search_videos'&&!topic)return {ok:false,error:'搜索待办需要关键词'}
  if(type==='collect_video'&&!clean(input?.folderTitle||'',40))return {ok:false,error:'收藏待办需要指定收藏夹名称'}
  if(['comment_video','dm_friend'].includes(type)&&!clean(input?.text||'',2000))return {ok:false,error:'评论/私信待办需要明确正文，不能在后台凭空生成或改写外发内容'}
  if(type==='comment_video'&&String(input?.text||'').length>2000)return {ok:false,error:'评论正文不能超过 2000 字'}
  if(type==='dm_friend'&&String(input?.text||'').length>450)return {ok:false,error:'私信正文不能超过 450 字'}
  const write=WRITE_TYPES.has(type)
  return {ok:true,item:{
    id:randomUUID(),type,title:clean(input?.title||defaultTitle(type,input),120)||defaultTitle(type,input),
    bvid:BV.test(bvid)?bvid:'',uid:UID.test(uid)?uid:'',topic,
    searchGoal:['music','general'].includes(input?.searchGoal)?input.searchGoal:'general',
    folderTitle:clean(input?.folderTitle||'',40),createFolder:input?.createFolder===true,
    text:clean(input?.text||'',2000),rpid:safeInt(input?.rpid,0,Number.MAX_SAFE_INTEGER),root:safeInt(input?.root,0,Number.MAX_SAFE_INTEGER),
    note:clean(input?.note||'',220),source:source==='recommendation'?'recommendation':'owner',recommendationSources:[],
    acceptance:{kind:source==='recommendation'?'social-willingness':clean(input?.acceptance?.kind||'explicit-owner',40),
      timing:source==='recommendation'&&input?.acceptance?.timing==='now'?'now':'later',at:now},history:[],
    origin:{kind:source==='recommendation'?['bilibili-comment','bilibili-dm'].includes(input?.origin?.kind)?input.origin.kind:'bilibili-dm':['owner-session','owner-dm','owner','friend','stranger','bilibili-comment','bilibili-dm'].includes(input?.origin?.kind)?input.origin.kind:'owner',uid:UID.test(String(input?.origin?.uid||''))?String(input.origin.uid):'',senderName:clean(input?.origin?.senderName||'',60),messageId:clean(input?.origin?.messageId||'',150),quotedText:clean(input?.origin?.quotedText||'',700),commentBvid:BV.test(String(input?.origin?.commentBvid||''))?String(input.origin.commentBvid):'',commentRpid:commentId(input?.origin?.commentRpid),commentRoot:commentId(input?.origin?.commentRoot),at:safeInt(input?.origin?.at,0,8.64e15)},
    sourceKey:clean(input?.sourceKey||'',240),parentTodoId:/^[0-9a-f-]{36}$/i.test(String(input?.parentTodoId||''))?String(input.parentTodoId):'',ownerAuthorized:write&&input?.ownerAuthorized===true,
    status:'open',createdAt:now,updatedAt:now,dueAt:safeInt(input?.dueAt,0,8.64e15),
    attempts:0,lastError:'',resultSummary:'',attemptAt:0,completedAt:0,
  }}
}
function defaultTitle(type,input={}){
  const bvid=String(input?.bvid||'').trim(),uid=String(input?.uid||'').trim(),topic=clean(input?.topic||'',80)
  return ({watch_video:`看看视频 ${bvid}`,like_video:`给视频 ${bvid} 点赞`,inspect_my_space:'看看我自己的空间投稿',inspect_creator_videos:`看看 UID ${uid} 的投稿`,search_videos:`搜索视频：${topic}`,check_notifications:'检查 B 站通知',collect_video:`收藏视频 ${bvid}`,follow_creator:`关注视频 ${bvid} 的 UP 主`,unfollow_creator:`取关 UID ${uid}`,comment_video:`评论视频 ${bvid}`,dm_friend:`给 UID ${uid} 发私信`})[type]||'大肥鱼待办'
}
export function createOwnerTodoEngine({dataDir,now=Date.now,getAccountUid=()=>'',onChange=()=>{}}={}){
  if(!dataDir)throw TypeError('owner TODO dataDir missing')
  const transaction=createTodoTransaction({dataDir,now})
  const list=({includeClosed=false,limit=80}={})=>{
    const d=read(dataDir);let rows=d.items.filter(x=>x.restoredHistory!==true).sort((a,b)=>Number(b.createdAt)-Number(a.createdAt))
    if(!includeClosed)rows=rows.filter(x=>['open','deferred','running','uncertain','blocked'].includes(x.status))
    return rows.slice(0,Math.max(1,Math.min(500,Number(limit)||80))).map(x=>({...x}))
  }
  const addRaw=(input,options={})=>{
    const source=options.source||'owner',d=read(dataDir),checked=validate(input,{source,now:now()})
    if(!checked.ok)return checked
    const row=checked.item
    const accountUid=String(getAccountUid()||'')
    if(accountUid)row.accountUid=accountUid
    const sameAccount=x=>x.restoredHistory!==true&&(!accountUid||String(x.accountUid||'')===accountUid)
    if(row.sourceKey&&d.items.some(x=>sameAccount(x)&&x.sourceKey===row.sourceKey&&x.status!=='dismissed'))return {ok:true,created:false,duplicate:true,item:d.items.find(x=>sameAccount(x)&&x.sourceKey===row.sourceKey)}
    if(source==='recommendation'){
      const same=d.items.find(x=>sameAccount(x)&&x.source==='recommendation'&&x.bvid===row.bvid&&x.sourceKey===row.sourceKey&&x.status!=='dismissed')
      if(same)return {ok:true,created:false,duplicate:true,item:same}
    }
    // Never evict accepted unfinished commitments silently. Discard oldest closed
    // history only when the bounded legacy JSON file reaches its capacity.
    while(d.items.length>=MAX_ITEMS){const removable=d.items.filter(x=>x.restoredHistory===true||CLOSED.has(x.status)).sort((a,b)=>Number(a.updatedAt||a.createdAt)-Number(b.updatedAt||b.createdAt))[0];if(!removable)return {ok:false,error:'待办容量已满，不能静默丢弃仍未完成的事'};d.items.splice(d.items.indexOf(removable),1)}
    d.items.push(row);write(dataDir,d,now());return {ok:true,created:true,item:row}
  }
  const syncRecommendationsRaw=(entries=[],{requireAccepted=false}={})=>{
    let added=0,duplicates=0
    for(const e of (Array.isArray(entries)?entries:[]).slice(-50)){
      if(requireAccepted&&e?.accepted!==true)continue
      const bvid=String(e?.bvid||e?.bv_id||'')
      const at=Number(e?.at||e?.timestampMs||0)
      if(!BV.test(bvid)||!Number.isFinite(at)||at>now()+60000||now()-at>7*DAY)continue
      const uid=UID.test(String(e?.uid||''))?String(e.uid):''
      // One read-only optional task per BV, regardless of who recommended it.
      // Preserve provenance without creating N duplicate tasks or reopening a
      // task the fish already chose to dismiss or finish.
      const state=read(dataDir)
      const accountUid=String(getAccountUid()||'')
      const existing=state.items.find(x=>(!accountUid||String(x.accountUid||'')===accountUid)&&x.source==='recommendation'&&x.type==='watch_video'&&x.bvid===bvid)
      const sender={uid,channel:e?.source==='B站评论分享'?'comment':'dm',messageId:clean(e?.messageId,150),commentBvid:BV.test(String(e?.commentBvid||''))?String(e.commentBvid):'',commentRpid:commentId(e?.commentRpid),commentRoot:commentId(e?.commentRoot),at}
      if(existing){
        duplicates++
        existing.recommendationSources=Array.isArray(existing.recommendationSources)?existing.recommendationSources.slice(-11):[]
        if(!existing.recommendationSources.some(s=>s.uid===uid&&s.channel===sender.channel&&s.messageId===sender.messageId)){
          existing.recommendationSources.push(sender);write(dataDir,state,now())
        }
        continue
      }
      const sourceKey=`recommendation:${bvid}`
      const r=addRaw({type:'watch_video',bvid,title:`考虑看看别人推荐的视频 ${bvid}`,
        note:requireAccepted?'已通过生活域意愿判断，鱼鱼愿意把这条推荐列为待办。':'收到 B 站视频推荐；由大肥鱼决定现在看、稍后看或跳过。',
        origin:{uid,senderName:e?.senderName,messageId:e?.messageId,commentBvid:sender.commentBvid,commentRpid:sender.commentRpid,commentRoot:sender.commentRoot,quotedText:'',at},dueAt:0,sourceKey,acceptance:{kind:'social-willingness'}},{source:'recommendation'})
      if(r.created){added++;const s=read(dataDir),row=s.items.find(x=>x.id===r.item.id);if(row){row.recommendationSources=[sender];row.origin.kind=sender.channel==='comment'?'bilibili-comment':'bilibili-dm';write(dataDir,s,now())}}
      else if(r.duplicate)duplicates++
    }
    return {added,duplicates}
  }
  const updateRaw=(id,action,{dueAt=0,note='',guard=null}={})=>{
    const d=read(dataDir),row=d.items.find(x=>x.id===String(id))
    if(!row)return {ok:false,error:'没有找到这条待办'}
    if(row.restoredHistory===true)return {ok:false,error:'恢复的历史待办仅供查阅，不可重新执行；请另建当前待办'}
    if(typeof guard==='function'&&!guard(row))return {ok:false,error:'待办身份或状态已经变化'}
    if(action==='dismiss'){if(['done','dismissed'].includes(row.status))return {ok:false,error:'这条待办已经结束'};logTransition(row,'dismissed',now(),'自主放弃')}
    else if(action==='defer'){if(!['open','deferred','blocked'].includes(row.status))return {ok:false,error:'当前状态不能延期'};logTransition(row,'deferred',now(),'重新考虑时间');row.dueAt=safeInt(dueAt,now()+60_000,now()+365*DAY)}
    else if(action==='reopen'){if(!['done','dismissed','blocked','uncertain'].includes(row.status))return {ok:false,error:'当前状态无需重新打开'};logTransition(row,'open',now(),'人工重新开启');row.dueAt=0;row.lastError='';row.attemptAt=0}
    else if(action==='done'){if(row.status==='uncertain')return {ok:false,error:'结果不确定的外部操作不能直接标记完成，请先核实 B 站实际状态'};logTransition(row,'done',now(),'已人工标记完成');row.completedAt=now()}
    else return {ok:false,error:'未知待办操作'}
    if(note)row.note=clean(note,220);row.updatedAt=now();write(dataDir,d,now());return {ok:true,item:{...row}}
  }
  const beginRaw=(id,{guard=null}={})=>{
    const d=read(dataDir),row=d.items.find(x=>x.id===String(id))
    if(!row)return {ok:false,error:'没有找到这条待办'}
    if(row.restoredHistory===true)return {ok:false,error:'恢复的历史待办仅供查阅，不可重新执行；请另建当前待办'}
    if(typeof guard==='function'&&!guard(row))return {ok:false,stale:true,error:'待办身份或状态已经变化'}
    if(!['open','deferred'].includes(row.status))return {ok:false,error:row.status==='uncertain'?'上次操作结果不确定，先核实平台状态，不会重试':'这条待办当前不能执行'}
    if(row.dueAt&&row.dueAt>now())return {ok:false,error:'这条待办还没到计划时间'}
    logTransition(row,'running',now(),'开始执行');row.attemptId=randomUUID();row.attempts=safeInt(row.attempts,0,100000)+1;row.attemptAt=now();row.updatedAt=now();row.lastError='';write(dataDir,d,now());return {ok:true,item:{...row}}
  }
  const finishRaw=(id,result={},expectedAttemptId='')=>{
    const d=read(dataDir),row=d.items.find(x=>x.id===String(id));if(!row)return {ok:false,error:'没有找到这条待办'}
    if(row.restoredHistory===true)return {ok:false,error:'恢复的历史待办仅供查阅，不可重新执行；请另建当前待办'}
    if(expectedAttemptId&&(row.status!=='running'||row.attemptId!==expectedAttemptId))
      return {ok:false,stale:true,error:'旧尝试回执已过期，不允许覆盖新的待办状态',item:{...row}}

    const ok=result?.ok===true
    logTransition(row,ok?'done':result?.uncertain===true?'uncertain':'open',now(),ok?'收到成功回执':result?.uncertain===true?'执行结果不确定':'执行未完成')
    row.completedAt=ok?now():0;row.lastError=ok?'':clean(result?.error||'执行失败',220)
    row.resultSummary=clean(result?.summary||result?.message||'',420);row.updatedAt=now();write(dataDir,d,now())
    return {ok,status:row.status,item:{...row}}
  }
  const add=(...args)=>{const result=transaction.withLock(()=>addRaw(...args));if(result?.ok!==false)try{onChange()}catch{};return result}
  const syncRecommendations=(...args)=>{const result=transaction.withLock(()=>syncRecommendationsRaw(...args));if(result?.ok!==false)try{onChange()}catch{};return result}
  const update=(...args)=>{const result=transaction.withLock(()=>updateRaw(...args));if(result?.ok!==false)try{onChange()}catch{};return result}
  const begin=(...args)=>{const result=transaction.withLock(()=>beginRaw(...args));if(result?.ok!==false)try{onChange()}catch{};return result}
  const finish=(...args)=>{const result=transaction.withLock(()=>finishRaw(...args));if(result?.ok!==false)try{onChange()}catch{};return result}
  const recoverInterrupted=(...args)=>{const result=transaction.withLock(()=>recoverInterruptedRaw(...args));if(result?.ok!==false)try{onChange()}catch{};return result}
  const markAutoReview=(...args)=>{const result=transaction.withLock(()=>markAutoReviewRaw(...args));if(result?.ok!==false)try{onChange()}catch{};return result}
  // Revalidate the exact already-authorized running attempt; this does not
  // create authorization or repeat a Life willingness decision.
  const isCurrentAttempt=task=>{try{
    if(task?.restoredHistory===true||!task?.attemptId||task.status!=='running'||task.ownerAuthorized!==true||!WRITE_TYPES.has(task.type))return false
    const row=read(dataDir).items.find(x=>x.id===task.id)
    return !!row&&JSON.stringify(row)===JSON.stringify(task)
  }catch{return false}}
  const run=async(id,executor,options)=>{
    if(typeof executor!=='function')throw TypeError('todo executor missing')
    const started=begin(id,options);if(!started.ok)return started
    const task=started.item
    try{const result=await executor(task);const final=finish(task.id,result||{ok:false,error:'执行器没有返回结果'},task.attemptId);return {...final,result:result||null}}
    catch(e){const result={ok:false,uncertain:task.ownerAuthorized&&WRITE_TYPES.has(task.type),error:String(e?.message||e).slice(0,220)};return {...finish(task.id,result,task.attemptId),result}}
  }
  /** Deterministic, bounded cursor pagination over accepted tasks. No OFFSET scan on the client. */
  const page=({filter='active',cursor='',limit=25}={})=>{
    if(!['active','finished','all'].includes(filter))return {ok:false,error:'无效待办筛选'}
    const size=Math.max(1,Math.min(50,Number.isSafeInteger(Number(limit))?Number(limit):25))
    const rows=read(dataDir).items.slice()
    const active=x=>x.restoredHistory!==true&&ACTIVE.has(x.status),finished=x=>x.restoredHistory===true||CLOSED.has(x.status)
    const counts={active:rows.filter(active).length,finished:rows.filter(finished).length,uncertain:rows.filter(x=>active(x)&&x.status==='uncertain').length,open:rows.filter(x=>active(x)&&x.status==='open').length,deferred:rows.filter(x=>active(x)&&x.status==='deferred').length}
    let boundary=null
    if(cursor){try{if(cursor.length>300)throw Error('oversize');boundary=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'));if(boundary?.filter!==filter||!Number.isSafeInteger(boundary.at)||typeof boundary.id!=='string'||boundary.id.length>80||!/^[0-9a-f-]{36}$/.test(boundary.id))throw Error('invalid')}catch{return {ok:false,error:'分页游标无效'}}}
    const applicable=rows.filter(x=>filter==='all'||(filter==='active'?active:finished)(x)).sort((a,b)=>Number(b.createdAt)-Number(a.createdAt)||String(b.id).localeCompare(String(a.id)))
    const after=boundary?applicable.filter(x=>Number(x.createdAt)<boundary.at||(Number(x.createdAt)===boundary.at&&String(x.id)<boundary.id)):applicable
    const batch=after.slice(0,size),last=batch.at(-1)
    return {ok:true,filter,limit:size,counts,total:applicable.length,items:batch.map(publicTask),nextCursor:after.length>size&&last?Buffer.from(JSON.stringify({filter,at:Number(last.createdAt),id:last.id})).toString('base64url'):null}
  }
  /** No automatic replay of interrupted external writes after a host restart. */
  const recoverInterruptedRaw=()=>{
    const d=read(dataDir),interrupted=d.items.filter(x=>x.restoredHistory!==true&&x.status==='running')
    if(!interrupted.length)return {ok:true,recovered:0}
    for(const task of interrupted){const write=WRITE_TYPES.has(task.type);logTransition(task,write?'uncertain':'blocked',now(),'插件中断，需人工核实');task.updatedAt=now();task.lastError=write?'外部操作可能已发生，请核对平台，不会自动重试':'上次只读检查被中断，请确认后重新打开'}
    write(dataDir,d,now());return {ok:true,recovered:interrupted.length}
  }
  const markAutoReviewRaw=()=>{const d=read(dataDir);d.lastAutoReviewAt=now();write(dataDir,d,now());return d.lastAutoReviewAt}
  const lastAutoReviewAt=()=>read(dataDir).lastAutoReviewAt||0
  const context=(limit=8)=>{const d=read(dataDir);return d.items.slice().sort((a,b)=>Number(b.createdAt)-Number(a.createdAt)).filter(x=>x.restoredHistory!==true&&(x.status==='open'||(x.status==='deferred'&&(!x.dueAt||x.dueAt<=now())))).slice(0,Math.max(1,Math.min(12,limit))).map(x=>({id:x.id,type:x.type,status:x.status,title:x.title,bvid:x.bvid,uid:x.uid,topic:x.topic,source:x.source,origin:x.origin,dueAt:x.dueAt,ownerAuthorized:x.ownerAuthorized,note:x.note}))}
  const status=()=>({ok:true,transaction:((x)=>({held:x.held,needsReview:x.held&&x.ageMs>=30000}))(transaction.info()),open:list({limit:500}).filter(x=>x.status==='open').length,deferred:list({limit:500}).filter(x=>x.status==='deferred').length,uncertain:list({limit:500}).filter(x=>x.status==='uncertain').length,items:list({includeClosed:true,limit:100}).map(publicTask)})
  return {list,add,syncRecommendations,update,begin,finish,run,isCurrentAttempt,context,status,page,recoverInterrupted,markAutoReview,recoverTransactionLock:transaction.recover,lastAutoReviewAt,file:fileOf(dataDir)}
}

export const __test={validate,defaultTitle,FILE,VERSION,TYPES,WRITE_TYPES}

/** Model-facing owner controls; do not expose unrelated private origin/receipt text. */
export function listChosenOwnerTodos(engine,allowed,{limit=20,includeClosed=false}={}){
 return (engine?.list({limit:500,includeClosed})||[]).filter(allowed).slice(0,Math.max(1,Math.min(80,Math.floor(Number(limit)||20))))
  .map(({id,type,bvid,status,dueAt,updatedAt})=>({id,type,bvid,status,dueAt,updatedAt}))
}
export function updateChosenOwnerTodo(engine,allowed,{id,action,hours,updatedAt}={},now=Date.now()){
 if(!engine||typeof id!=='string'||!['defer','dismiss'].includes(action))return {ok:false,reason:'unsupported-owner-action'}
 const guard=row=>allowed(row)&&['open','deferred'].includes(row.status)&&row.updatedAt===updatedAt
 const delay=Math.min(8760,Math.max(1,Math.floor(Number(hours)||24)))
 const result=engine.update(id,action,{dueAt:now+delay*3600000,guard})
 return result?.ok?{ok:true,item:{id:result.item.id,status:result.item.status,dueAt:result.item.dueAt}}:{ok:false,reason:'todo-unavailable-or-changed'}
}
