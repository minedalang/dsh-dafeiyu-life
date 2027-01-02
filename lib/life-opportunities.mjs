/**
 * 2.7.1-dev.3: bounded read-only life cues and fish-elected intentions. A provisional reaction
 * remains a SUBJECTIVE observation, not a fact, preference or accepted TODO.
 * Reuse the existing autonomous-planner's model budget; no new timer, no send.
 */
import {privateLabelSafe} from './life-private-policy.mjs'
import {sameEpisodeWrite} from './life-extended-write.mjs'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,readdirSync,readFileSync,renameSync,writeFileSync,rmSync,openSync,closeSync,fsyncSync} from 'node:fs'
import {join} from 'node:path'
import {discussionAccountTag,readVideoDiscussionDiagnostics} from './video-discussion-diagnostics.mjs'
import {withLifeOpportunityLedgerLock} from './life-planner-atomic.mjs'
import {isOpenLifeIntention,isReadyLifeIntention,verifiedVideoObservation} from './life-action-protocol.mjs'
import {isContinuationStopReason} from './life-continuation.mjs'
import {dayKey} from './state.mjs'
import {recoverableCommentCandidates} from './video-owned-ledger.mjs'

// Derived from the existing private ledger scope and random ID, never thought text.
// Same domain as the already shipped anonymous lifecycle trace.
export const retainedThoughtReference=(scope,id)=>createHash('sha256').update('life-prompt-or-target-v1\0retained-thought\0'+scope+'\0'+id).digest('hex').slice(0,16)

const DAY=86_400_000,MAX=1024*1024,VALID_BV=/^BV[0-9A-Za-z]{10}$/
const EPISODE_HISTORY_LIMIT=5,EPISODE_MAX_VIDEOS=5
const ORDINARY_INTENTIONS_MAX=20
const WRITE_ACTIONS=['like_video','collect_video','follow_creator','comment_video','comment_meme','unfollow_creator','delete_folder']
const bytes=value=>Buffer.byteLength(JSON.stringify(value),'utf8')
// A reservation is part of the existing durable writeBundle marker. Its
// remaining headroom cannot be borrowed by a concurrent thought/other write.
const reservedReceiptBytes=rows=>rows.reduce((total,row)=>{
  if(!row.writeBundle||row.writeBundle.unknownAction||row.status==='review'||row.episodeStatus==='review')return total
  const max=row.writeBundle.maxReceiptEntryBytes,current=bytes(row)
  if(!Number.isSafeInteger(max)||max<=0||max>MAX||max<current)
    throw Error('生活契机回执预约格式不合法')
  return total+max-current
},0)
function syncDirectoryPath(path,syncDirectory){
  if(typeof syncDirectory!=='function')return
  if(process.platform==='win32'){syncDirectory(undefined);return}
  let fd
  try{fd=openSync(path,'r');syncDirectory(fd);closeSync(fd);fd=undefined}
  finally{if(fd!==undefined)closeSync(fd)}
}
// Technical review/in-flight continuity is not a source of new motivation.
const protectedIntention=x=>x.status==='review'||x.episodeStatus==='review'||!!x.writeBundle
// Preserve original order and every protected receipt on both read and write.
function retainIntentions(rows){
  let ordinary=0
  return rows.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)).reverse().filter(x=>protectedIntention(x)||ordinary++<ORDINARY_INTENTIONS_MAX).reverse()
}
const VISUAL_HISTORY_MAX=256 // Account-scoped verified receipts only; bounded daily anti-repeat index, no model text or frames
const VISUAL_RETRY_GUARD_MS=24*60*60_000 // One-day technical anti-repeat guard; not memory retention or proof of recall
const ERROR_CODES=new Set(['search-api-error','metadata-api-error','metadata-timeout','metadata-read-busy','metadata-rate-limited','metadata-account-unavailable','metadata-response-invalid','metadata-bvid-mismatch','metadata-title-missing'])
const ERROR_RETRY_MS=[15*60_000,60*60_000,6*60*60_000]
const ACTIONS=new Set(['inspect','review','defer','dismiss','skip','error'])
// Cue failures are independent of opportunity completion: a previously
// inspected public observation may still inspire an optional new exploration.
// Never overwrite its verified read/closed decision with an exploration error.
const CUE_RETRY_LIMIT=3
// Only an immutable opening receipt (or a still-exact legacy opening receipt)
// may identify a retained home step. Subsequent mutable receipts are not proof.
const homeStepReceipt=(entry,step)=>{
  if(step.action==='browse-home-more')return 'verified-home-candidates'
  if(step.action!=='browse-home')return ''
  const receipt=step.homeReceipt||entry.receipt
  return ['verified-home-picks','verified-home-candidates'].includes(receipt)?receipt:''
}
const unsafePublicTopic=x=>/(?:\d{8,}|\b(?:token|cookie|api.?key|password)\b|私信|聊天记录|手机号|身份证|家庭住址|验证码|密码|邮箱)/i.test(String(x||''))
const clean=(x,n=100)=>String(x??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n)
const validUid=x=>/^[1-9]\d{0,18}$/.test(String(x||''))
const boundedTime=x=>{const ms=Date.parse(String(x||''));return Number.isFinite(ms)?ms:0}
export const validLifeExplorationGoal=x=>{const s=clean(x,120);return s.length>=4&&!/(?:https?:\/\/|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\d{8,}|私信|聊天记录|手机号|家庭住址|身份证|cookie|token|api.?key|验证码|密码)/i.test(s)}
// Input shape and privacy guard, not an intent/topic classifier. The model is
// free to invent public subjects in a separate, public-only decision context.
export function normalizeLifePublicTopic(value){
  if(typeof value!=='string'||value.length>80||/[\u0000-\u001f\u007f]/.test(value))return ''
  const topic=value.normalize('NFKC').replace(/\s+/g,' ').trim()
  return topic.length>=2&&topic.length<=40&&/^[\p{L}\p{N} +.#·_-]+$/u.test(topic)&&
    /\p{L}/u.test(topic)&&!unsafePublicTopic(topic)&&!/(?:https?|www\.|\bBV[0-9A-Za-z]{10}\b|\b(?:uid|mid)\s*\d|\d{6,})/i.test(topic)?topic:''
}
export const lifePublicTopicKey=value=>normalizeLifePublicTopic(value).toLowerCase()
 // Search receipts attest to the platform read, not to what the query
 // model saw. Only topics produced after source isolation get this marker.
 // Old entries remain intact and still reserve their original action identity.
export function isolatedPublicSearchTopics(row){
 if(row?.source!=='self-public-search'||!Array.isArray(row.publicSearchTopics)||!Array.isArray(row.publicSearchVerifiedTopics))return []
 return row.publicSearchTopics.filter(topic=>normalizeLifePublicTopic(topic)===topic&&row.publicSearchVerifiedTopics.includes(topic)).slice(0,2)
}

function pathFor(dir,account){
  if(!/^[a-f0-9]{16}$/.test(account))throw Error('无法确定当前 B站账号的生活契机隔离键')
  const folder=join(dir,'life-opportunities')
  if(existsSync(folder)){const st=lstatSync(folder);if(!st.isDirectory()||st.isSymbolicLink())throw Error('生活契机目录不安全')}
  return join(folder,account+'.json')
}
// Keep subjective intentions separate from verified activities and receipts.
export const thoughtTextSafe=text=>typeof text==='string'&&text===text.trim()&&text.length<=480&&!/[\u0000-\u001f\u007f]/.test(text)&&privateLabelSafe(text)
const thoughtRowSafe=x=>x&&/^[a-f0-9-]{36}$/.test(x.id||'')&&thoughtTextSafe(x.text)&&Number.isSafeInteger(x.createdAt)&&Number.isSafeInteger(x.updatedAt)&&x.updatedAt>=x.createdAt
function readThoughts(raw){
  if(raw.version!==3){if(Object.hasOwn(raw,'thoughts'))throw Error('自主想法缺少账本版本，保留原件');return []}
  if(!Array.isArray(raw.thoughts)||!raw.thoughts.every(thoughtRowSafe)||new Set(raw.thoughts.map(x=>x.id)).size!==raw.thoughts.length)throw Error('自主想法账本格式不兼容，保留原件')
  return raw.thoughts.map(({id,text,createdAt,updatedAt})=>({id,text,createdAt,updatedAt}))
}
const thoughtDigest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
function read(dir,account){
  const file=pathFor(dir,account)
  let stat
  try{stat=lstatSync(file)}catch(e){if(e?.code==='ENOENT')return {version:1,decisions:[],intentions:[],cueFailures:[],visualReads:[],thoughts:[]};throw e}
  if(!stat.isFile()||stat.isSymbolicLink())throw Error('生活契机账本不是安全的普通文件')
  if(stat.size>MAX)throw Error(`生活契机账本超过安全容量（${stat.size}/${MAX} 字节），保留原件`)
  let raw
  try{raw=JSON.parse(readFileSync(file,'utf8'))}catch(e){if(e instanceof SyntaxError)throw Error('生活契机账本 JSON 损坏，保留原件');throw e}
  if(![1,2,3].includes(raw?.version)||!Array.isArray(raw.decisions))throw Error('生活契机账本格式不兼容')
  return {version:raw.version,thoughts:readThoughts(raw),
    ...(Object.hasOwn(raw,'pendingStudyThought')?{pendingStudyThought:raw.pendingStudyThought}:{}),decisions:raw.decisions.slice(-100).map(d=>d?.action==='defer'&&d?.result==='metadata-read-failed'?
    {...d,action:'error',failureCode:'metadata-api-error',failures:1,nextAt:Math.min(Number(d.nextAt||Infinity),Number(d.at||0)+ERROR_RETRY_MS[0])}:d),intentions:Array.isArray(raw.intentions)?retainIntentions(raw.intentions)
      .map(x=>x.status==='paused'&&Number(x.metadataFailures)>=3&&ERROR_CODES.has(String(x.metadataFailureCode||''))&&
        Number.isFinite(Number(x.nextAt))?{...x,status:'ready'}:x):[],
    cueFailures:Array.isArray(raw.cueFailures)?raw.cueFailures.filter(x=>/^[a-f0-9]{24}$/.test(String(x?.id||''))&&Number.isSafeInteger(x.failures)&&x.failures>=1&&x.failures<=CUE_RETRY_LIMIT&&Number.isSafeInteger(x.nextAt)).slice(-40):[],
    visualReads:Array.isArray(raw.visualReads)?raw.visualReads.filter(x=>VALID_BV.test(String(x?.bvid||''))&&
      Number.isSafeInteger(x.at)&&x.at>0&&Number.isSafeInteger(x.frameCount)&&x.frameCount>=1&&x.frameCount<=48&&
      ['decoded-public-video','low-resolution-preview'].includes(x.source)).slice(-VISUAL_HISTORY_MAX):[]}
}
// Portable private memory is a projection, never an activity ledger. Reuse
// its native row validator, identity, size ceiling and writer lock.
export const RETAINED_THOUGHT_BACKUP_FILE='life-memory/retained-thoughts-v1.json'
const thoughtLedgerContent=thoughts=>{
  const content=JSON.stringify({version:3,thoughts,decisions:[],intentions:[],cueFailures:[],visualReads:[]})+'\n'
  if(Buffer.byteLength(content,'utf8')>MAX)throw Error('自主想法备份超过原账本容量')
  return content
}
export function parseRetainedThoughtBackup(content){
  let value
  try{value=JSON.parse(content)}catch{throw Error('自主想法备份 JSON 无效')}
  if(value?.version!==1||!Array.isArray(value.scopes)||Object.keys(value).some(k=>!['version','scopes'].includes(k)))throw Error('自主想法备份结构无效')
  const seen=new Set()
  return value.scopes.map(row=>{
    if(!row||typeof row.accountTag!=='string'||!/^[a-f0-9]{16}$/.test(row.accountTag)||seen.has(row.accountTag)||Object.keys(row).some(k=>!['accountTag','thoughts'].includes(k))||!Array.isArray(row.thoughts)||!row.thoughts.every(x=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===4&&Object.keys(x).every(k=>['id','text','createdAt','updatedAt'].includes(k))))throw Error('自主想法备份作用域或字段无效')
    seen.add(row.accountTag)
    const thoughts=readThoughts({version:3,thoughts:row.thoughts})
    thoughtLedgerContent(thoughts)
    return {accountTag:row.accountTag,thoughts}
  })
}
export function exportRetainedThoughtBackup(dir,{maxBytes=Infinity}={}){
  const folder=join(dir,'life-opportunities')
  const result=withLifeOpportunityLedgerLock(dir,()=>{
    let st;try{st=lstatSync(folder)}catch(e){if(e.code==='ENOENT')return {version:1,scopes:[]};throw e}
    if(!st.isDirectory()||st.isSymbolicLink())throw Error('生活契机目录不安全')
    const scopes=[];let size=bytes({version:1,scopes:[]})+1
    for(const name of readdirSync(folder).sort()){
      if(!/^[a-f0-9]{16}\.json$/.test(name))continue
      const file=lstatSync(join(folder,name))
      if(!file.isFile()||file.isSymbolicLink()||file.nlink!==1)throw Error('生活契机账本不是安全的普通文件')
      const accountTag=name.slice(0,-5),ledger=read(dir,accountTag)
      // A v3 empty scope is an explicit empty current snapshot. Legacy
      // activity-only scopes have no private thought content to export.
      if(ledger.version!==3)continue
      const row={accountTag,thoughts:ledger.thoughts}
      size+=bytes(row)+(scopes.length?1:0)
      if(size>maxBytes)throw Error('自主想法超过现有便携备份文件容量，未进行不完整备份')
      scopes.push(row)
    }
    return {version:1,scopes}
  })
  if(result?.ok===false)throw Error('自主想法账本正在写入或需要复核，请稍后重新备份')
  const content=JSON.stringify(result)+'\n'
  parseRetainedThoughtBackup(content)
  return content
}
export function retainedThoughtLedgerFiles(content){
  return Object.fromEntries(parseRetainedThoughtBackup(content).map(({accountTag,thoughts})=>['life-opportunities/'+accountTag+'.json',thoughtLedgerContent(thoughts)]))
}
export function assertLifeOpportunityStorageReadable(dir){
 const folder=join(dir,'life-opportunities')
 let s;try{s=lstatSync(folder)}catch(e){if(e.code==='ENOENT')return;throw e}
 if(!s.isDirectory()||s.isSymbolicLink())throw Error('生活契机目录不安全')
 for(const name of readdirSync(folder))if(/^[a-f0-9]{16}\.json$/.test(name))read(dir,name.slice(0,-5))
}
function write(dir,account,record,{syncDirectory=process.platform==='win32'?null:fsyncSync}={}){
  const folder=join(dir,'life-opportunities');mkdirSync(folder,{recursive:true})
  if(!lstatSync(folder).isDirectory()||lstatSync(folder).isSymbolicLink())throw Error('生活契机目录不安全')
  // Heal a prior directory-entry sync failure even when the folder is now visible.
  // The state directory itself is host-owned and must already exist.
  syncDirectoryPath(dir,syncDirectory)
  const file=pathFor(dir,account)
  if(existsSync(file)&&(!lstatSync(file).isFile()||lstatSync(file).isSymbolicLink()))throw Error('生活契机账本不是普通文件')
  const temp=file+'.'+process.pid+'.'+Math.random().toString(36).slice(2)+'.tmp'
  // Legacy pretty JSON above 96 KB remains readable. Compact encoding keeps
  // every retained row and receipt; check the exact UTF-8 bytes before replacing.
  const retained=retainIntentions(record.intentions||[])
  const v3=record.version===3||record.thoughts?.length>0
  const content=JSON.stringify({version:v3?3:record.version===2||retained.length>20?2:1,...(v3?{thoughts:record.thoughts||[]}:{}),
    pendingStudyThought:record.pendingStudyThought,decisions:record.decisions.slice(-100),intentions:retained,cueFailures:(record.cueFailures||[]).slice(-40),
    visualReads:(record.visualReads||[]).slice(-VISUAL_HISTORY_MAX)})+'\n'
  if(Buffer.byteLength(content,'utf8')+reservedReceiptBytes(retained)>MAX)throw Error('生活契机账本写入超过安全容量，保留原件')
  try{
    const fd=openSync(temp,'wx',0o600)
    try{writeFileSync(fd,content);fsyncSync(fd)}finally{closeSync(fd)}
    renameSync(temp,file)
    try{syncDirectoryPath(folder,syncDirectory)}
    catch{const failure=new Error('生活契机回执替换后目录持久性未知');failure.code='LIFE_OPPORTUNITY_DURABILITY_UNKNOWN';throw failure}
  }finally{rmSync(temp,{force:true})}
}
const ident=(bvid,at)=>createHash('sha256').update('discussion:'+bvid+':'+at).digest('hex').slice(0,24)
/** Distill actual read receipts only; do not import the provisional text as a fact. */
export function deriveDiscussionOpportunities(events=[],now=Date.now()){
  const valid=Array.isArray(events)?events:[]
  const sorted=[...valid].sort((a,b)=>boundedTime(a.at)-boundedTime(b.at))
  const reads=new Map(),rows=[]
  for(const event of sorted){
    const at=boundedTime(event?.at),bv=String(event?.bvid||'')
    if(!VALID_BV.test(bv)||!at||at>now+60_000||now-at>7*DAY)continue
    if(event.kind==='comment_list_read'&&event.status==='read'&&event.verified===true&&Number(event.count)>0){
      reads.set(bv,at);continue
    }
    if(event.kind!=='provisional_fish_reaction'||event.subjective!==true||!reads.has(bv)||reads.get(bv)>at||at-reads.get(bv)>60*60_000)continue
    if(!['curious','amused','skeptical','neutral','none'].includes(event.reaction)||event.reaction==='none')continue
    // The initial observation was generated by a tool after verified reading;
    // never claim that the model's subjective question is a verified fact.
    rows.push({id:ident(bv,event.at),bvid:bv,at:event.at,source:'discussion-read',
      reaction:event.reaction,question:clean(event.question,80),verifiedRead:true,subjective:true})
  }
  return rows.slice(-24).reverse()
}
export function createLifeOpportunities({stateDir,getCredential,getAccountTag=null,getThoughtScope=null,getThoughtReadScope=null,getInterestEvidence=()=>[],getPublicPersonEvidence=()=>[],
  getCurrentVisualMemoryEvidence=()=>[],getFriendInvitationReceipt=()=>null,now=Date.now,onChange=()=>{},syncDirectory=process.platform==='win32'?null:fsyncSync}={}){
  if(!stateDir||typeof getCredential!=='function')throw TypeError('生活契机依赖缺失')
  const account=()=>typeof getAccountTag==='function'?getAccountTag():discussionAccountTag(getCredential())
  let ensureReceiptReservations=()=>{}
  const persist=(key,store)=>{ensureReceiptReservations(store);return write(stateDir,key,store,{syncDirectory})}
  let sourceWarnings=[]
  // All writes below are synchronized on the SAME v1 ledger. A collision
  // returns an explicit technical failure; it is not a voluntary defer or a
  // successful platform read. The caller may retry only after checking state.
  const mutate=fn=>{
    const result=withLifeOpportunityLedgerLock(stateDir,fn,{now})
    return result?.ok===false&&typeof result.reason==='string'
      ?{ok:false,error:result.reason}:result
  }
  const sourceRows=(getter,key,label)=>{
    try{const rows=getter(key);if(!Array.isArray(rows))throw Error('not-an-array');return rows}
    catch{sourceWarnings.push(label+' 资料不可用');return []}
  }
  const observations=(recoverySnapshot=null)=>{
    sourceWarnings=[]
    const key=account();if(!key)return []
    const r=readVideoDiscussionDiagnostics({stateDir,credential:getCredential(),now:new Date(now()),limit:100,days:7})
    // The diagnostic reader returns only verified, account-filtered metadata.
    if(!r.accountReady)return []
    const discussion=deriveDiscussionOpportunities(r.events,now())
    const sourcedInterests=sourceRows(getInterestEvidence,key,'兴趣')
    const interest=sourcedInterests.filter(x=>x?.source==='interest-milestone'&&
      /^[\p{L}\p{N}／ _-]{2,36}$/u.test(String(x.topic||''))&&!unsafePublicTopic(x.topic)&&VALID_BV.test(x.bvid)&&
      ['emerging','growing','stable'].includes(x.stage)&&Number(x.evidenceCount)>=3&&Number(x.evidenceDays)>=2&&
      boundedTime(x.at)>now()-14*DAY&&boundedTime(x.at)<=now()).slice(0,8)
      .map(x=>({id:createHash('sha256').update('interest:'+x.topic+':'+x.stage).digest('hex').slice(0,24),
        source:x.source,topic:x.topic,stage:x.stage,at:x.at,bvid:x.bvid,evidenceCount:x.evidenceCount,
        evidenceDays:x.evidenceDays,verifiedRead:false,subjective:false}))
    const curiosity=sourcedInterests.filter(x=>x?.source==='selection-curiosity'&&
      /^[\p{L}\p{N}／ _-]{3,40}$/u.test(String(x.topic||''))&&!unsafePublicTopic(x.topic)&&
      VALID_BV.test(x.bvid)&&x.stage==='curious'&&
      boundedTime(x.at)>now()-14*DAY&&boundedTime(x.at)<=now()).slice(0,8)
      .map(x=>({id:createHash('sha256').update('curiosity:'+x.bvid+':'+x.at).digest('hex').slice(0,24),
        source:'selection-curiosity',topic:x.topic,at:x.at,bvid:x.bvid,
        verifiedRead:false,subjective:true}))
    const people=sourceRows(getPublicPersonEvidence,key,'公开交流').filter(x=>x?.source==='public-person-observation'&&
      /^[a-f0-9]{24}$/.test(String(x.personKey||''))&&Number(x.evidenceCount)>=2&&Number(x.evidenceDays)>=2&&
      Number.isFinite(x.at)&&x.at>now()-14*DAY&&x.at<=now()).slice(0,6)
      .map(x=>({id:createHash('sha256').update('person:'+x.personKey).digest('hex').slice(0,24),
        personKey:x.personKey,source:x.source,at:new Date(x.at).toISOString(),bvid:'',
        evidenceCount:x.evidenceCount,evidenceDays:x.evidenceDays,verifiedRead:false,subjective:false}))
    // Legacy eligibility is supplied only by the current host's account-bound
    // SQLite read. No old draft, send grant, or watching evidence is imported.
    const recovery=recoverySnapshot?.accountTag===key?
      recoverableCommentCandidates(recoverySnapshot,{now:now(),limit:2}).filter(x=>VALID_BV.test(x.bvid)).map(x=>({
        id:createHash('sha256').update('legacy-comment-recovery:'+key+':'+x.bvid+':'+x.selectedAt).digest('hex').slice(0,24),
        source:'legacy-comment-recovery',bvid:x.bvid,at:new Date(x.selectedAt).toISOString(),
        verifiedRead:false,subjective:false})):[]
    return [...discussion,...interest,...curiosity,...people,...recovery].sort((a,b)=>boundedTime(b.at)-boundedTime(a.at)).slice(0,30)
  }
  const list=({includeClosed=false,limit=6,recoverySnapshot=null}={})=>{
    const key=account();if(!key)return []
    const prior=read(stateDir,key)
    const last=new Map(prior.decisions.map(d=>[d.id,d]))
    const out=observations(recoverySnapshot).map(o=>{
      const d=last.get(o.id),nextAt=Number(d?.nextAt)||0
      return {...o,status:d?.action||'pending',result:d?.result||'',reason:d?.reason||'',
        title:d?.title||'',lastAt:d?.at||0,nextAt,failures:d?.failures||0,failureCode:d?.failureCode||'',
        eligible:!d||((d.action==='skip'||d.action==='defer'||d.action==='error')&&nextAt<=now())}
    })
    return (includeClosed?out:out.filter(x=>x.eligible)).slice(0,Math.max(1,Math.min(30,limit)))
  }
  const decide=(id,action,{reason='',result='',title='',failureCode='',recoverySnapshot=null,recoveryProof=null,actionRef=''}={})=>mutate(()=>{
    const key=account()
    if(!key)return {ok:false,error:'当前账号未就绪'}
    if(!ACTIONS.has(action))return {ok:false,error:'无效的生活契机动作'}
    const current=observations(recoverySnapshot).find(x=>x.id===id)
    if(!current)return {ok:false,error:'生活契机不存在或证据已过期'}
    const prior=read(stateDir,key),before=prior.decisions.find(x=>x.id===id)
    if(before&&['inspect','review','dismiss'].includes(before.action))return {ok:false,error:'该生活契机已经结束'}
    if(before&&Number(before.nextAt)>now())return {ok:false,error:'尚未到下一次考虑时间'}
    const failures=action==='error'?Math.min(3,Math.max(0,Number(before?.failures)||0)+1):0
    const delay=action==='error'?ERROR_RETRY_MS[failures-1]:action==='defer'?2*DAY:action==='skip'?DAY:0
    const row={id,source:current.source,bvid:current.bvid,topic:current.topic||'',at:now(),action,result:clean(result,36),
      reason:clean(reason,100),title:clean(title,100),nextAt:delay?now()+delay:0,
      ...(action==='inspect'&&result==='verified-metadata'&&/^[a-f0-9]{16}$/.test(actionRef)?{actionRef}:{}),
      ...(action==='error'?{failures,failureCode:ERROR_CODES.has(failureCode)?failureCode:'metadata-api-error'}:{})}
    prior.decisions=[...prior.decisions.filter(x=>x.id!==id),row].slice(-100)
    if(current.source==='legacy-comment-recovery'&&action==='inspect'&&result==='verified-metadata'){
      // Commit the inspection and its optional native Episode together. A
      // crash must not close the sole legacy opportunity before it can continue.
      if(recoveryProof?.ok!==true||recoveryProof.bvid!==current.bvid||
        !clean(recoveryProof.title,85)||clean(recoveryProof.title,85)!==clean(title,85))
        return {ok:false,error:'缺少同一旧评论契机的公开资料回执'}
      const continuation=registerVideoEpisode(prior,key,{source:'inspected-opportunity',sourceId:id,
        bvid:current.bvid,title:recoveryProof.title,goal:'重新了解这条以前尚未完成评论考虑的公开视频；按现在的兴趣选择观察、表达或结束',
        idSalt:'fish-inspected-opportunity:',recoveryReview:{bvid:current.bvid,selectedAt:boundedTime(current.at)}})
      if(continuation.ok!==true)return continuation
      return {ok:true,...row,episodeId:continuation.id}
    }
    persist(key,prior);try{onChange()}catch{}
    return {ok:true,...row}
  })
  const recentReads=({limit=3}={})=>{
    const key=account();if(!key)return []
    const cutoff=now()-7*DAY,ledger=read(stateDir,key)
    const observed=ledger.decisions.filter(x=>x.action==='inspect'&&x.result==='verified-metadata'&&
      x.at>=cutoff&&VALID_BV.test(x.bvid)&&x.title)
      .map(x=>({bvid:x.bvid,title:x.title,topic:x.topic||'',at:x.at,source:x.source,scope:'video-metadata-only'}))
    const explored=ledger.intentions.filter(x=>
      Number(x.metadataAt||((x.status==='inspected'&&x.receipt==='verified-metadata')?x.lastAt:0))>=cutoff&&
      VALID_BV.test(x.selectedBvid)&&x.selectedTitle)
      .map(x=>({bvid:x.selectedBvid,title:x.selectedTitle,topic:x.topic,
        at:Number(x.metadataAt||x.lastAt),source:'fish-life-intent',scope:'video-metadata-only'}))
    return [...observed,...explored].sort((a,b)=>b.at-a.at).slice(0,Math.max(1,Math.min(3,limit)))
  }
  // Interest evidence is a source of information, not a pre-assigned task.
  // A dismissed source stays dismissed; a recently explored source cools down.
  const explorationCues=({limit=4}={})=>{
    const key=account();if(!key)return []
    const ledger=read(stateDir,key),dismissed=new Set(ledger.decisions.filter(x=>x.action==='dismiss').map(x=>x.id))
    const blockedErrors=new Set(ledger.decisions.filter(x=>
      (x.action==='error'&&Number(x.nextAt)>now())||
      (['defer','skip'].includes(x.action)&&Number(x.nextAt)>now())).map(x=>x.id))
    const cooledCues=new Set(ledger.cueFailures.filter(x=>Number(x.nextAt)>now()).map(x=>x.id))
    const recent=new Set(ledger.intentions.filter(x=>Number(x.at)>now()-3*DAY).map(x=>x.sourceId))
    // A stage change changes the cue ID, not the identity of an already open
    // interest exploration. Keep that topic out of NEW search candidates for
    // the full active lifetime; its existing continuation remains available.
    const activeInterestTopics=new Set(ledger.intentions.filter(x=>['interest-milestone','self-public-search'].includes(x.source)&&
      ['ready','inspected'].includes(x.status)&&x.expiresAt>now()).flatMap(x=>[x.topic,...(Array.isArray(x.publicSearchTopics)?x.publicSearchTopics:[])].map(t=>lifePublicTopicKey(t)||String(t||'').trim().toLowerCase())))
    return observations().filter(x=>!dismissed.has(x.id)&&!blockedErrors.has(x.id)&&!cooledCues.has(x.id)&&!recent.has(x.id)&&
      !(x.source==='interest-milestone'&&activeInterestTopics.has(lifePublicTopicKey(x.topic)||String(x.topic||'').trim().toLowerCase()))&&
      (x.source==='interest-milestone'||x.source==='selection-curiosity'||(x.source==='discussion-read'&&
      ['curious','skeptical'].includes(x.reaction)&&x.question?.length>=4)))
      .slice(0,Math.max(1,Math.min(6,limit))).map(x=>({id:x.id,source:x.source,topic:x.topic||'',
        bvid:['discussion-read','selection-curiosity'].includes(x.source)?x.bvid:'',reaction:x.reaction||'',stage:x.stage,
        // Keep the actual subjective question and source time, not just a BV
        // ticket. Already verified public-read provenance is not a new grant.
        at:x.at,question:x.question||'',verifiedRead:x.verifiedRead===true,subjective:x.subjective===true,
        evidenceCount:x.evidenceCount,evidenceDays:x.evidenceDays}))
  }
  // One account-scoped continuation ledger for model-elected public exploration.
  // It is NOT a TODO, a friendship record or permission to send anything.
  // The five-video candidate window is not a lifetime anti-repeat window.
  // A continuing intention retains all verified BV sets, independently of
  // the bounded candidate and recent receipt windows.
  // Candidate pools, ledger capacity, lifetime and global budgets stay bounded.
  const episodeReadBvids=(entry,rows)=>{
    const valid=[...new Set((Array.isArray(rows)?rows:[]).filter(v=>VALID_BV.test(String(v||''))))]
    return valid
  }
  // Retain the original revocable public-person source even after the rolling
  // ledger evicts older parents. Legacy children can recover it from retained
  // canonical parent links; no inferred identity or permission is introduced.
  const publicPersonOrigin=(store,entry)=>{
    const seen=new Set()
    while(entry&&!seen.has(entry.id)){
      seen.add(entry.id)
      if(entry.source==='public-person-observation')return entry.sourceId
      if(entry.source!=='episode-carryover')break
      if(entry.publicPersonSourceId)return entry.publicPersonSourceId
      const child=entry
      entry=store.intentions.find(x=>x.id===child.sourceId&&x.carryForwardId===child.id)
    }
    return ''
  }
  // A pause changes only the next bounded projection. Keep the most recent
  // receipt visible alongside a page of earlier steps. Management and full
  // reservation reads keep their original projections.
  const pageIndex=x=>Number.isSafeInteger(x.resumePage)&&x.resumePage>0?x.resumePage:0
  const choiceHistory=(rows,page)=>{
    if(!page||rows.length<=EPISODE_HISTORY_LIMIT)return rows.slice(-EPISODE_HISTORY_LIMIT)
    const size=EPISODE_HISTORY_LIMIT-1
    const end=rows.length-1-page%Math.ceil((rows.length-1)/size)*size
    return [...rows.slice(Math.max(0,end-size),end),rows.at(-1)]
  }
  const choiceCreators=x=>{
    const visited=new Set(x.visitedBvids||[])
    const options=(x.creatorVideos||[]).filter(v=>!visited.has(v.bvid))
    const start=pageIndex(x)%Math.max(1,Math.ceil(options.length/EPISODE_MAX_VIDEOS))*EPISODE_MAX_VIDEOS
    return options.slice(start,start+EPISODE_MAX_VIDEOS)
  }
  const episodeView=(x,{fullHistory=false,choice=false}={})=>({...x,creatorUid:undefined,publicPersonSourceId:undefined,
    episodeSteps:Math.max(1,Number.isSafeInteger(x.episodeSteps)?x.episodeSteps:1),
    episodeMaxSteps:undefined,
    // Every action is source-backed; these are bounded receipts, never arbitrary chat text.
    episodeHistory:(rows=>fullHistory?rows:choiceHistory(rows,choice?pageIndex(x):0))((Array.isArray(x.episodeHistory)?x.episodeHistory:[]).filter(y=>
      y&&['browse-home','search','inspect-public-person','inspect-video','inspect-creator-space','inspect-video-discussion','browse-home-more','observe-video','life-write-verified','life-write-bundle-verified','life-write-bundle-partial'].includes(y.action)&&
      Number.isFinite(Number(y.at))&&Number(y.at)>0)).map(y=>({action:y.action,at:Number(y.at),
        ...(VALID_BV.test(String(y.bvid||''))?{bvid:y.bvid}:{}),
        ...(homeStepReceipt(x,y)?{homeReceipt:homeStepReceipt(x,y)}:{}),
        ...(y.action==='observe-video'&&Number.isSafeInteger(y.frameCount)&&y.frameCount>0&&y.frameCount<=48
          ?{frameCount:y.frameCount,viewDepth:y.viewDepth,visualSource:y.visualSource,...(['official-subtitles','machine-asr'].includes(y.speechSource)?{speechSource:y.speechSource}:{})}:{}),...(fullHistory&&y.action==='observe-video'&&/^e-[a-f0-9]{18}$/.test(String(y.experienceMemoryId||''))?{experienceMemoryId:y.experienceMemoryId}:{}),...(typeof y.writeAction==='string'&&
        ['like_video','collect_video','follow_creator','comment_video','comment_meme','unfollow_creator','delete_folder'].includes(y.writeAction)?{writeAction:y.writeAction}:{})})),
    homeRefreshCount:Number.isSafeInteger(x.homeRefreshCount)?Math.min(1,Math.max(0,x.homeRefreshCount)):0,
    writeAftercare:['read-or-rest','resting','read-verified'].includes(x.writeAftercare)?x.writeAftercare:'none',
    writeNextEligibleAt:Number.isFinite(Number(x.writeNextEligibleAt))?Math.max(0,Number(x.writeNextEligibleAt)):0,
    visitedBvids:episodeReadBvids(x,x.visitedBvids),
    discussionReadBvids:episodeReadBvids(x,x.discussionReadBvids),
    observedVideoBvids:episodeReadBvids(x,x.observedVideoBvids),
    creatorExploredBvids:episodeReadBvids(x,x.creatorExploredBvids),
    commenterPersonIds:(Array.isArray(x.commenterPersonIds)?x.commenterPersonIds:[]).filter(v=>/^[a-f0-9]{24}$/.test(String(v))).slice(0,3),
    videos:(x.videos||[]).map(v=>({...v})),creatorVideos:(choice?choiceCreators(x):x.creatorVideos||[]).map(v=>({...v}))})
  const intentions=({includeClosed=false,limit=6,fullHistory=false}={})=>{
    const key=account();if(!key)return []
    const data=read(stateDir,key)
    return data.intentions.filter(x=>Number(x.expiresAt)>now()&&
      (includeClosed||isReadyLifeIntention(x,now()))).sort((a,b)=>b.at-a.at)
      .slice(0,Math.max(1,Math.min(20,limit))).map(x=>episodeView(x,{fullHistory}))
  }
  // Internal exact continuity/reservation lookup; never a model menu.
  const reservationIntentions=()=>{
    const key=account();if(!key)return []
    return read(stateDir,key).intentions.filter(x=>Number(x.expiresAt)>now())
      .sort((a,b)=>b.at-a.at).map(x=>episodeView(x,{fullHistory:true}))
  }
  // A verified video does not end the possibility of exploring its creator.
  // The model may ignore it; the UID is never surfaced to the model or UI.
  const continuations=({limit=6}={})=>{
    const key=account();if(!key)return []
    // Revoking a person's public evidence also removes any downstream Life
    // exploration from the active menu, without resurrecting their UID.
    const activePublicSources=new Set(observations().filter(x=>x.source==='public-person-observation').map(x=>x.id))
    const store=read(stateDir,key)
    return store.intentions.filter(x=>
      (!publicPersonOrigin(store,x)||activePublicSources.has(publicPersonOrigin(store,x)))&&
      isReadyLifeIntention(x,now()))
      .sort((a,b)=>b.at-a.at).slice(0,Math.max(1,Math.min(20,limit)))
      .map(x=>({...episodeView(x,{choice:true}),
        // Never disclose a stored creator identifier to the planning model.
        creatorUid:undefined}))
  }
  const inAccount=expected=>!expected||expected===account()
  const sourceCooling=(store,sourceId)=>store.intentions.some(x=>x.sourceId===sourceId&&Number(x.at)>now()-3*DAY)
  const videoRows=rows=>[...new Map((Array.isArray(rows)?rows:[]).filter(x=>VALID_BV.test(x?.bvid)&&clean(x?.title,85))
    .slice(0,10).map(x=>[x.bvid,{bvid:x.bvid,title:clean(x.title,85)}])).values()].slice(0,5)
  const initializeEpisode=(entry,{steps=1,visited=[]}={})=>{
    entry.episodeSteps=Math.max(1,Number.isSafeInteger(steps)?steps:1)
    delete entry.episodeMaxSteps
    entry.episodeStatus='active'
    entry.episodeStartedAt=Number(entry.at)||now()
    entry.episodeLastAt=Number(entry.lastAt)||now()
    entry.visitedBvids=episodeReadBvids(entry,visited)
    entry.creatorExploredBvids=[]
    entry.discussionReadBvids=[]
    entry.commenterPersonIds=[]
    entry.homeRefreshCount=0
    entry.writeAftercare='none'
    entry.writeNextEligibleAt=0
    entry.chapterDepth=Number(entry.chapterDepth)||0
    entry.evidenceYield={video:0,discussion:0,creator:0,home:0}
    entry.episodeHistory=[{action:entry.lastAction||'browse-home',at:now(),
      ...(VALID_BV.test(String(entry.selectedBvid||''))?{bvid:entry.selectedBvid}:{}),
      ...(clean(entry.selectedTitle,85)?{title:clean(entry.selectedTitle,85)}:{})}]
    return entry
  }
  const addEpisodeStep=(entry,action,{bvid='',title='',creatorUid='',writeAction='',actionRef=''}={},at=now())=>{
    entry.episodeHistory=[...(Array.isArray(entry.episodeHistory)?entry.episodeHistory:[]),{action,at,
      ...(VALID_BV.test(String(bvid||''))?{bvid}:{}),
      ...(clean(title,85)?{title:clean(title,85)}:{}),
      ...(/^[a-f0-9]{16}$/.test(actionRef)?{actionRef}:{}),
      ...(validUid(creatorUid)?{creatorUid:String(creatorUid)}:{}),
      ...(['like_video','collect_video','follow_creator','comment_video','comment_meme','unfollow_creator','delete_folder'].includes(writeAction)?{writeAction}:{})}]
    // A VERIFIED read is the only same-Episode way to regain future write
    // eligibility without a separately recorded, time-bounded voluntary rest.
    if(entry.writeAftercare==='read-or-rest'&&['inspect-video','inspect-creator-space','inspect-video-discussion','browse-home-more'].includes(action))
      entry.writeAftercare='read-verified'
    delete entry.episodeMaxSteps
    entry.episodeSteps=Math.max(1,Number(entry.episodeSteps)||1)+1
    entry.episodeLastAt=at;entry.lastAt=at;entry.lastAction=action
  }
  // Retain live continuation before old closed/expired entries. Never evict
  // an uncertain or in-flight write simply to create another opportunity.
  const appendIntention=(store,entry)=>{
    if(store.intentions.filter(x=>!protectedIntention(x)).length>=ORDINARY_INTENTIONS_MAX){
      const removable=x=>!protectedIntention(x)
      let index=store.intentions.findIndex(x=>removable(x)&&(x.episodeStatus==='completed'||['completed','abandoned'].includes(x.status)||Number(x.expiresAt)<=now()))
      // Retain the existing bounded rolling window when all remaining entries
      // are ordinary live intentions; this is not an unbounded task queue.
      if(index<0)index=store.intentions.findIndex(removable)
      if(index<0)return false
      store.intentions.splice(index,1)
    }
    store.intentions.push(entry);return true
  }
  const recordYield=(entry,kind,count=0)=>{
    if(!entry||!['video','discussion','creator','home'].includes(kind)||!Number.isSafeInteger(count)||count<1)return
    if(!entry.evidenceYield||typeof entry.evidenceYield!=='object')entry.evidenceYield={video:0,discussion:0,creator:0,home:0}
    entry.evidenceYield[kind]=Math.min(30,Math.max(0,Number(entry.evidenceYield[kind])||0)+count)
  }
  // Comment reactions remain subjective; only the same already-read BV's public
  // metadata may supply facts. This does not turn a question into a task.
  const beginVideoExploration=(sourceId,goal,verified,expectedAccount='',{actionRef=''}={})=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const source=explorationCues({limit:6}).find(x=>x.id===sourceId&&['discussion-read','selection-curiosity'].includes(x.source))
    if(!source||(goal!==undefined&&!validLifeExplorationGoal(goal)))return {ok:false,error:'评论来源或自主意愿不合规'}
    if(verified?.ok!==true||verified.bvid!==source.bvid||!clean(verified.title,85))return {ok:false,error:'未核实同 BV 公开资料'}
    const store=read(stateDir,key)
    if(sourceCooling(store,source.id))return {ok:false,error:'相同评论线索仍在冷却'}
    const at=now(),id=createHash('sha256').update('fish-comment-exploration:'+source.id+':'+at).digest('hex').slice(0,24)
    const entry=initializeEpisode({id,sourceId:source.id,source:source.source,topic:source.source==='selection-curiosity'?source.topic:'',goal:clean(goal,100),status:'ready',at,nextAt:at,
      expiresAt:at+14*DAY,videos:[{bvid:source.bvid,title:clean(verified.title,85)}],receipt:'verified-metadata',
      lastAction:'inspect-video',lastAt:at,metadataAt:at,selectedBvid:source.bvid,selectedTitle:clean(verified.title,85),
      creatorExplored:false,creatorVideos:[]},{steps:1,visited:[source.bvid]})
    if(/^[a-f0-9]{16}$/.test(actionRef))entry.episodeHistory[0].actionRef=actionRef
    if(!appendIntention(store,entry))return {ok:false,error:'生活契机账本的待复核记录已满，保留原件'}
    store.cueFailures=store.cueFailures.filter(x=>x.id!==sourceId)
    persist(key,store);try{onChange()}catch{}
    return {ok:true,id,receipt:entry.receipt,videoCount:1}
  })
  // All video-entry producers share this exact account-bound Episode writer.
  // Source-specific authenticated receipts are validated BEFORE reaching it.
  function registerVideoEpisode(store,key,{source,sourceId,bvid,title,goal,idSalt,recoveryReview=null}){
    const observation=verifiedVideoObservation({source:source==='inspected-opportunity'?'life-opportunity':
      source==='completed-video-todo'?'life-todo':source,
      sourceId,bvid,title,accountTag:key,at:now()})
    if(!observation.ok)return {ok:false,error:'视频观察证据不合规'}
    const existing=store.intentions.find(x=>x.source===source&&x.sourceId===sourceId)
    if(existing){
      if(recoveryReview){
        if(existing.recoveryReview?.bvid!==recoveryReview.bvid||existing.recoveryReview?.selectedAt!==recoveryReview.selectedAt)
          return {ok:false,error:'旧评论契机身份不一致'}
        persist(key,store);try{onChange()}catch{}
      }
      return {ok:true,id:existing.id,created:false,receipt:existing.receipt}
    }
    // Different entrypoints observing the SAME verified BV within a short
    // active Episode should not spawn parallel model loops for identical facts.
    const active=store.intentions.find(x=>!recoveryReview&&!x.recoveryReview&&x.source===source&&!['comment-reply-receipt','comment-interest'].includes(source)&&x.selectedBvid===bvid&&
      ['ready','inspected'].includes(x.status)&&x.episodeStatus==='active'&&
      Number(x.expiresAt)>now()&&now()-Number(x.metadataAt||0)<30*60_000)
    if(active)return {ok:true,id:active.id,created:false,receipt:active.receipt,merged:true}
    const at=now(),id=createHash('sha256').update(idSalt+key+':'+sourceId).digest('hex').slice(0,24)
    const entry=initializeEpisode({id,sourceId,source,topic:'',goal,status:'ready',at,nextAt:at,
      ...(recoveryReview?{recoveryReview:{...recoveryReview}}:{}),
      expiresAt:at+14*DAY,videos:[{bvid,title:clean(title,85)}],receipt:'verified-metadata',
      lastAction:'inspect-video',lastAt:at,metadataAt:at,selectedBvid:bvid,
      selectedTitle:clean(title,85),creatorExplored:false,creatorVideos:[]},
      {steps:1,visited:[bvid]})
    if(!appendIntention(store,entry))return {ok:false,error:'生活契机账本的待复核记录已满，保留原件'}
    persist(key,store);try{onChange()}catch{}
    return {ok:true,id,created:true,receipt:entry.receipt}
  }
  // A first-model choice to read a specific video outside the generic TODO
  // entrypoint is equally eligible, but only after the actual read is proven.
  const beginVideoObservation=(observation,expectedAccount='')=>mutate(()=>{
    const key=account()
    if(!key||!inAccount(expectedAccount)||observation?.accountTag!==key||
      !['social-read-now','owner-dm-read','comment-reply-receipt','comment-interest'].includes(observation?.source)||
      observation?.ok!==true||now()-observation.at>10*60_000||observation.at>now()+60_000)
      return {ok:false,error:'视频读取来源、账号或时间未核验'}
    return registerVideoEpisode(read(stateDir,key),key,{source:observation.source,
      sourceId:createHash('sha256').update('verified-video:'+key+':'+observation.source+':'+observation.sourceId).digest('hex').slice(0,24),
      bvid:observation.bvid,title:observation.title,
      goal:observation.source==='comment-interest'?'刚才在公开交流中自主想继续了解这个已核验的视频；可选择后续阅读、观看或结束':observation.source==='comment-reply-receipt'?'刚才有一次经确认的公开交流；可自由决定继续了解视频、作者、讨论或其他已授权行为，也可以结束':'接着刚才自主选择了解的公开视频继续考虑',idSalt:'fish-unified-observation:'})
  })
  // A Life-elected inspection is not merely a wake signal: its canonical
  // VERIFIED opportunity decision can seed the existing optional continuation
  // menu. No further external action occurs without another Life model choice.
  const beginInspectedOpportunity=(sourceId,proof,expectedAccount='')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const source=observations().find(x=>x.id===sourceId&&x.source!=='public-person-observation')
    const store=read(stateDir,key),decision=store.decisions.find(x=>x.id===sourceId)
    if(!source){
      const invitation=getFriendInvitationReceipt(sourceId)
      if(!invitation||invitation.accountTag!==key||invitation.id!==sourceId||proof?.ok!==true||proof.bvid!==invitation.bvid||
        !clean(proof.title,85)||clean(proof.title,85)!==clean(invitation.title,85)||!Number.isSafeInteger(invitation.at)||
        invitation.at>now()+60_000||now()-invitation.at>10*60_000)return {ok:false,error:'缺少好友邀请的真实公开资料回执'}
      return registerVideoEpisode(store,key,{source:'inspected-opportunity',sourceId,bvid:proof.bvid,title:proof.title,
        goal:'沿着刚才自主核实的公开视频继续了解，或自由结束',idSalt:'fish-inspected-opportunity:'})
    }
    if(!source||decision?.action!=='inspect'||decision.result!=='verified-metadata'||
      !VALID_BV.test(String(source.bvid||''))||decision.bvid!==source.bvid||
      proof?.ok!==true||proof.bvid!==source.bvid||!clean(proof.title,85)||
      clean(proof.title,85)!==clean(decision.title,85)||
      !Number.isSafeInteger(decision.at)||decision.at<=0||
      decision.at>now()+60_000||now()-decision.at>10*60_000)return {ok:false,error:'缺少同账号本次公开资料核验回执'}
    return registerVideoEpisode(store,key,{source:'inspected-opportunity',sourceId,
      bvid:source.bvid,title:proof.title,goal:'沿着本轮主动核实的公开视频继续了解',
      idSalt:'fish-inspected-opportunity:'})
  })
  // A safe Bilibili video link shared by an approved friend becomes an
  // ordinary voluntary Life Episode only after Life chose to inspect it and
  // the exact public video metadata was verified. The private DM body/UID is
  // not copied into the Episode source.
  const beginSharedVideoExploration=(sourceId,proof,expectedAccount='')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const id=String(sourceId||'')
    if(!/^[a-f0-9]{24}$/.test(id)||proof?.ok!==true||!VALID_BV.test(String(proof.bvid||''))||
      !clean(proof.title,85)||proof.sourceId!==id||proof.accountTag!==key||
      !Number.isSafeInteger(proof.at)||proof.at>now()+60_000||now()-proof.at>10*60_000)
      return {ok:false,error:'分享视频缺少同账号的真实公开元数据回执'}
    return registerVideoEpisode(read(stateDir,key),key,{source:'inspected-opportunity',
      sourceId:'friend-shared-bili-link:'+id,bvid:proof.bvid,title:proof.title,
      goal:'沿着已核验分享的公开视频自由了解；可以观看、探索作者，也可以随时休息',
      idSalt:'fish-friend-shared-bili-link:'})
  })
  // Only a completed LIFE-CHOSEN read-only watch TODO with an exact video
  // receipt may offer a further decision. TODO success alone (or merely a BV
  // in the task) is not evidence of a video read.
  const beginCompletedVideoTodo=(todo,proof,expectedAccount='')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    if(!todo||todo.type!=='watch_video'||typeof todo.id!=='string'||
      !/^[0-9a-f-]{36}$/i.test(todo.id)||!VALID_BV.test(String(todo.bvid||''))||
      proof?.ok!==true||proof.bvid!==todo.bvid||!clean(proof.title,85)||
      !Number.isSafeInteger(proof.completedAt)||proof.completedAt<=0||
      proof.completedAt>now()+60_000||now()-proof.completedAt>10*60_000)
      return {ok:false,error:'没有同待办的可信视频完成与读取回执'}
    const store=read(stateDir,key)
    const sourceId=createHash('sha256').update('fish-life-todo:'+key+':'+todo.id).digest('hex').slice(0,24)
    return registerVideoEpisode(store,key,{source:'completed-video-todo',sourceId,
      bvid:proof.bvid,title:proof.title,goal:'接着本轮自主完成的视频了解继续考虑',
      idSalt:'fish-completed-video-todo:'})
  })
  // A failed metadata read during a *new voluntary exploration* is not
  // the result of the earlier opportunity inspection. The two decisions have
  // separate lifecycles in the SAME account-scoped v1 ledger. This is important
  // for previously inspected observations that are still valid life cues.
  const failExplorationCueRead=(sourceId,failureCode,expectedAccount='')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const source=observations().find(x=>x.id===sourceId&&
      (x.source==='interest-milestone'||x.source==='selection-curiosity'||x.source==='discussion-read'&&
      ['curious','skeptical'].includes(x.reaction)&&x.question?.length>=4))
    if(!source)return {ok:false,error:'原评论证据已经过期，不登记新的错误'}
    const store=read(stateDir,key),prior=store.cueFailures.find(x=>x.id===sourceId)
    if(prior&&Number(prior.nextAt)>now())
      return {ok:false,error:'这条探索来源尚在读取冷却期'}
    if(sourceCooling(store,sourceId))return {ok:false,error:'已有同来源自主探索，不重复读取'}
    const failures=Math.min(CUE_RETRY_LIMIT,(prior?.failures||0)+1)
    const row={id:sourceId,at:now(),failures,
      nextAt:now()+ERROR_RETRY_MS[failures-1],
      failureCode:ERROR_CODES.has(failureCode)?failureCode:'metadata-api-error'}
    store.cueFailures=[...store.cueFailures.filter(x=>x.id!==sourceId),row].slice(-40)
    persist(key,store);try{onChange()}catch{}
    return {ok:true,failures,nextAt:row.nextAt,paused:false,code:row.failureCode}
  })
  // Only an existing, account-proven interest topic may be used as a public
  // search keyword. The model supplies its *purpose*, never an untrusted query.
  const beginExploration=(sourceId,goal,searchResult,expectedAccount='',{actionRef=''}={})=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const source=explorationCues({limit:6}).find(x=>x.id===sourceId&&x.source==='interest-milestone')
    if(!source)return {ok:false,error:'缺少当前账号可信兴趣证据'}
    const purpose=clean(goal,100)
    if(goal!==undefined&&!validLifeExplorationGoal(purpose))return {ok:false,error:'探索意愿含敏感内容或不完整'}
    if(searchResult?.ok!==true||searchResult.topic!==source.topic)return {ok:false,error:'搜索无匹配的真实回执'}
    const videos=(Array.isArray(searchResult.videos)?searchResult.videos:[]).filter(x=>VALID_BV.test(x?.bvid))
      .slice(0,5).map(x=>({bvid:x.bvid,title:clean(x.title,85)}))
    if(!videos.length)return {ok:false,error:'公开搜索没有可信 BV 结果'}
    const store=read(stateDir,key)
    if(store.intentions.some(x=>x.topic===source.topic&&x.source==='interest-milestone'&&['ready','inspected'].includes(x.status)&&x.expiresAt>now()))return {ok:false,error:'同一线索已有未完成的自主探索'}
    const at=now(),id=createHash('sha256').update('fish-exploration:'+sourceId+':'+at).digest('hex').slice(0,24)
    const entry=initializeEpisode({id,sourceId,source:source.source,topic:source.topic,goal:purpose,status:'ready',
      at,nextAt:at,expiresAt:at+14*DAY,videos,receipt:'verified-search-results',
      lastAction:'search',lastAt:at,selectedBvid:'',selectedTitle:''})
    entry.episodeHistory[0].videos=videos
    if(/^[a-f0-9]{16}$/.test(actionRef))entry.episodeHistory[0].actionRef=actionRef
    if(!appendIntention(store,entry))return {ok:false,error:'生活契机账本的待复核记录已满，保留原件'};persist(key,store);try{onChange()}catch{}
    return {ok:true,id,receipt:entry.receipt,videoCount:videos.length}
  })
  // Same account-scoped intention ledger and step budget. No TODO, fabricated
  // interest milestone, independent scheduler or raw private goal.
  const publicTopicAvailable=(topic,expectedAccount='')=>{
    const key=account(),normalized=lifePublicTopicKey(topic)
    if(!key||!inAccount(expectedAccount)||!normalized)return false
    const store=read(stateDir,key)
    return !store.intentions.some(x=>['interest-milestone','self-public-search'].includes(x.source)&&['ready','inspected'].includes(x.status)&&x.expiresAt>now()&&
      [x.topic,...(Array.isArray(x.publicSearchTopics)?x.publicSearchTopics:[])].some(t=>lifePublicTopicKey(t)===normalized))
  }
  const beginPublicTopicExploration=(topic,result,expectedAccount='',isolated=false,{actionRef=''}={})=>mutate(()=>{
    const key=account(),query=normalizeLifePublicTopic(topic)
    if(!key||!expectedAccount||!inAccount(expectedAccount)||!query||!publicTopicAvailable(query,expectedAccount))return {ok:false,error:'公开主题无效或已有活动'}
    if(result?.ok!==true||result.topic!==query)return {ok:false,error:'缺少匹配搜索回执'}
    const videos=videoRows(result.videos)
    if(!videos.length)return {ok:false,error:'没有可信公开搜索结果'}
    const store=read(stateDir,key),at=now(),id=createHash('sha256').update('life-public-search:'+key+':'+randomUUID()).digest('hex').slice(0,24)
    const entry=initializeEpisode({id,sourceId:id,source:'self-public-search',topic:query,publicSearchTopics:[query],...(isolated===true?{publicSearchVerifiedTopics:[query]}:{}),
      goal:'自主了解公开主题',status:'ready',at,nextAt:at,expiresAt:at+14*DAY,videos,receipt:'verified-search-results',
      lastAction:'search',lastAt:at,selectedBvid:'',selectedTitle:''})
    entry.episodeHistory[0].videos=videos;entry.episodeHistory[0].publicTopic=query
    if(/^[a-f0-9]{16}$/.test(actionRef))entry.episodeHistory[0].actionRef=actionRef
    if(!appendIntention(store,entry))return {ok:false,error:'生活契机账本的待复核记录已满，保留原件'};persist(key,store);try{onChange()}catch{}
    return {ok:true,id,receipt:entry.receipt,videoCount:videos.length}
  })
  const refinePublicTopicExploration=(id,topic,result,expectedAccount='',isolated=false,{actionRef=''}={})=>mutate(()=>{
    const key=account(),query=normalizeLifePublicTopic(topic)
    if(!key||!expectedAccount||!inAccount(expectedAccount)||!query||!publicTopicAvailable(query,expectedAccount))return {ok:false,error:'公开主题无效或重复'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&x.source==='self-public-search'&&isReadyLifeIntention(x,now()))
    if(!entry||!Array.isArray(entry.publicSearchTopics)||entry.publicSearchTopics.length!==1||result?.ok!==true||result.topic!==query)return {ok:false,error:'探索续接资格或搜索回执无效'}
    const videos=videoRows(result.videos)
    if(!videos.length)return {ok:false,error:'没有可信公开搜索结果'}
    const known=new Set([...(entry.videos||[]),...(entry.creatorVideos||[])].map(v=>v.bvid))
    const added=videos.filter(v=>!known.has(v.bvid)&&!(entry.visitedBvids||[]).includes(v.bvid)).length
    if(isolated===true)entry.publicSearchVerifiedTopics=[...isolatedPublicSearchTopics(entry),query]
    entry.publicSearchTopics.push(query)
    // Keep the prior verified batch available even when the next one is full.
    entry.videos=[...(entry.videos||[]),...videos.filter(v=>!known.has(v.bvid))]
    addEpisodeStep(entry,'search',{actionRef});entry.episodeHistory.at(-1).videos=videos;entry.episodeHistory.at(-1).publicTopic=query
    entry.receipt='verified-search-results'

    persist(key,store);try{onChange()}catch{}
    return {ok:true,id,receipt:entry.receipt,videoCount:videos.length,added,verifiedVideos:videos}
  })
  // Both the legacy picked-video receipt and the host homepage read seed
  // the SAME intention ledger. Candidate discovery is neither selection nor watching.
  const openHomeExploration=(roundId,rows,expectedAccount,receipt,actionRef='')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    if(!/^[a-f0-9]{24}$/.test(String(roundId||''))||!Array.isArray(rows))return {ok:false,error:'首页轮次或候选格式无效'}
    const videos=videoRows(rows)
    if(!videos.length)return {ok:false,error:receipt==='verified-home-picks'?'本轮没有真实入选的视频':'本轮没有可信首页候选'}
    const store=read(stateDir,key),existing=store.intentions.find(x=>x.source==='home-browse'&&x.sourceId===roundId)
    if(existing)return {ok:true,id:existing.id,created:false,receipt:existing.receipt,videoCount:existing.videos?.length||0}
    const at=now(),id=createHash('sha256').update('fish-home-episode:'+roundId).digest('hex').slice(0,24)
    const entry=initializeEpisode({id,sourceId:roundId,source:'home-browse',topic:'',goal:'沿着刚才首页偶然刷到的作品继续了解',
      status:'ready',at,nextAt:at,expiresAt:at+14*DAY,videos,receipt,
      lastAction:'browse-home',lastAt:at,selectedBvid:'',selectedTitle:'',creatorExplored:false,creatorVideos:[]})
    entry.episodeHistory[0].videos=videos
    entry.episodeHistory[0].homeReceipt=receipt
    if(/^[a-f0-9]{16}$/.test(actionRef))entry.episodeHistory[0].actionRef=actionRef
    if(!appendIntention(store,entry))return {ok:false,error:'生活契机账本的待复核记录已满，保留原件'};persist(key,store);try{onChange()}catch{}
    return {ok:true,id,created:true,receipt:entry.receipt,videoCount:videos.length,episodeSteps:entry.episodeSteps}
  })
  // Preserve the exact legacy picked receipt contract for old rounds.
  const beginHomeExploration=(roundId,pickedVideos,expectedAccount='')=>
    openHomeExploration(roundId,Array.isArray(pickedVideos)?pickedVideos.filter(x=>x?.picked===true):null,expectedAccount,'verified-home-picks')
  const beginHomeDiscovery=(readId,proof,expectedAccount='',{actionRef=''}={})=>{
    if(!expectedAccount||proof?.ok!==true||proof?.verified!==true||!Array.isArray(proof.videos))return {ok:false,error:'首页读取未取得可信回执'}
    return openHomeExploration(readId,proof.videos,expectedAccount,'verified-home-candidates',actionRef)
  }
  // Reuse this account's existing intentions and opportunity decisions.
  // No second person graph, no stored UID, and no implied right to contact.
  const beginPublicPersonExploration=(sourceId,portfolio,expectedAccount='',reason='',{actionRef=''}={})=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const source=observations().find(x=>x.id===sourceId&&x.source==='public-person-observation')
    if(!source||portfolio?.ok!==true||portfolio.personKey!==source.personKey)
      return {ok:false,error:'公开人物契机或身份核验已失效'}
    const videos=videoRows(portfolio.videos)
    if(!videos.length)return {ok:false,error:'人物公开投稿没有可信 BV'}
    const store=read(stateDir,key),prior=store.decisions.find(x=>x.id===sourceId)
    if(prior&&(['inspect','review','dismiss'].includes(prior.action)||Number(prior.nextAt)>now()))
      return {ok:false,error:'契机已处理或仍在冷却'}
    if(sourceCooling(store,sourceId))return {ok:false,error:'同一公开人物契机已经在探索'}
    const at=now(),id=createHash('sha256').update('fish-public-person:'+sourceId+':'+at).digest('hex').slice(0,24)
    const entry=initializeEpisode({id,sourceId,source:'public-person-observation',topic:'',
      goal:'了解真实公开互动中遇到的人的公开作品',status:'ready',at,nextAt:at,
      expiresAt:at+14*DAY,videos,receipt:'verified-public-portfolio',lastAction:'inspect-public-person',
      lastAt:at,selectedBvid:'',selectedTitle:'',creatorExplored:false,creatorVideos:[]})
    entry.episodeHistory[0].videos=videos
    if(/^[a-f0-9]{16}$/.test(actionRef))entry.episodeHistory[0].actionRef=actionRef
    if(!appendIntention(store,entry))return {ok:false,error:'生活契机账本的待复核记录已满，保留原件'}
    store.decisions=[...store.decisions.filter(x=>x.id!==sourceId),
      {id:sourceId,source:source.source,bvid:'',topic:'',at,action:'inspect',
       result:'verified-public-portfolio',reason:clean(reason,100),title:'',nextAt:0}].slice(-100)
    persist(key,store);try{onChange()}catch{}
    return {ok:true,id,receipt:entry.receipt,videoCount:videos.length}
  })
  const completeExploration=(id,bvid,result,expectedAccount='',{actionRef=''}={})=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&isOpenLifeIntention(x)&&x.expiresAt>now())
    const visited=new Set(Array.isArray(entry?.visitedBvids)?entry.visitedBvids:[])
    if(!isReadyLifeIntention(entry,now())||
      publicPersonOrigin(store,entry)&&!observations().some(x=>x.id===publicPersonOrigin(store,entry)&&x.source==='public-person-observation')||
      ![...(entry.videos||[]),...(entry.creatorVideos||[])].some(x=>x.bvid===bvid)||visited.has(bvid))
      return {ok:false,error:'自主探索的候选证据不存在、已读或公开人物证据已撤销'}
    if(result?.ok!==true||result.bvid!==bvid||!clean(result.title,100))return {ok:false,error:'没有取得同一 BV 的真实核实回执'}
    entry.selectedBvid=bvid;entry.selectedTitle=clean(result.title,100);entry.metadataAt=now()
    entry.visitedBvids=episodeReadBvids(entry,[...visited,bvid])
    entry.creatorExplored=Array.isArray(entry.creatorExploredBvids)&&entry.creatorExploredBvids.includes(bvid)
    addEpisodeStep(entry,'inspect-video',{bvid,title:entry.selectedTitle,actionRef});recordYield(entry,'video',1);entry.receipt='verified-metadata'

    if(entry.status!=='completed')entry.status='inspected'
    persist(key,store);try{onChange()}catch{}
    return {ok:true,id,receipt:entry.receipt}
  })
  const failExplorationRead=(id,bvid,expectedAccount='',failureCode='')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&isOpenLifeIntention(x)&&x.expiresAt>now())
    if(!entry||![...(entry.videos||[]),...(entry.creatorVideos||[])].some(x=>x.bvid===bvid))return {ok:false,error:'意愿或视频证据不存在'}
    entry.receipt='metadata-read-failed';entry.lastAction='inspect-failed';entry.lastAt=now()
    entry.metadataFailures=Math.min(3,Math.max(0,Number(entry.metadataFailures)||0)+1)
    entry.metadataFailureCode=ERROR_CODES.has(failureCode)?failureCode:'metadata-api-error'
    entry.nextAt=now()+ERROR_RETRY_MS[entry.metadataFailures-1]
    // The third failed read is a six-hour cooling period, never a terminal
    // state. A healthy platform may recover without a manual ledger edit.
    persist(key,store);try{onChange()}catch{}
    return {ok:true,id,receipt:entry.receipt}
  })
  const abandonExploration=(id,reason='',expectedAccount='')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&isOpenLifeIntention(x)&&x.expiresAt>now())
    if(!entry)return {ok:false,error:'自主探索不存在或已结束'}
    entry.status='abandoned';entry.episodeStatus='completed';entry.receipt='fish-chose-to-stop';entry.lastAction='abandon';entry.lastAt=now();entry.episodeLastAt=now();entry.reason=clean(reason,100)
    persist(key,store);try{onChange()}catch{};return {ok:true,id,receipt:entry.receipt}
  })
  const pauseExploration=(id,delayMs=60*60_000,expectedAccount='',stopCode='fish-chose-rest')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&isOpenLifeIntention(x)&&x.expiresAt>now())
    if(!entry)return {ok:false,error:'自主探索不存在或已结束'}
    const delay=Math.max(15*60_000,Math.min(6*60*60_000,Number(delayMs)||60*60_000))
    entry.resumePage=pageIndex(entry)+1
    entry.nextAt=now()+delay;entry.lastAt=now();entry.episodeLastAt=now();entry.lastAction='episode-rest';entry.receipt=isContinuationStopReason(stopCode)||stopCode==='model-stop-reason-missing'?stopCode:'fish-chose-rest'
    if(entry.writeAftercare==='read-or-rest'){
      // Rest is explicit and durable, not an implicit permission to post.
      entry.writeAftercare='resting'
      entry.writeNextEligibleAt=Math.max(Number(entry.writeNextEligibleAt||0),entry.nextAt)
    }
    persist(key,store);try{onChange()}catch{};return {ok:true,id,nextAt:entry.nextAt}
  })
  const inspectCreatorSpace=(id,proof,expectedAccount='',{actionRef=''}={})=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&
      isReadyLifeIntention(x,now())&&x.selectedBvid&&
      !(Array.isArray(x.creatorExploredBvids)?x.creatorExploredBvids.includes(x.selectedBvid):x.creatorExplored===true))
    if(!entry)return {ok:false,error:'没有可继续了解的已核实视频'}
    const uid=String(proof?.creatorUid||'')
    if(proof?.ok!==true||proof.bvid!==entry.selectedBvid||!(/^[1-9]\d{0,18}$/.test(uid))||
       String(proof.accountUid)!==String(getCredential()?.dedeuserid||''))return {ok:false,error:'公开作者归属核验不一致'}
    const videos=videoRows(proof.videos)
    if(!videos.length)return {ok:false,error:'没有获得可信的公开投稿 BV'}
    const known=new Set([...(entry.videos||[]),...(entry.creatorVideos||[])].map(v=>v.bvid))
    const newVideoCount=videos.filter(v=>!known.has(v.bvid)&&!entry.visitedBvids?.includes(v.bvid)).length
    entry.creatorExploredBvids=episodeReadBvids(entry,[...(Array.isArray(entry.creatorExploredBvids)?entry.creatorExploredBvids:[]),entry.selectedBvid])
    entry.creatorExplored=true;entry.creatorUid=uid
    entry.creatorVideos=[...new Map([...videos,...(entry.creatorVideos||[])].map(v=>[v.bvid,v])).values()]
    entry.resumePage=0
    addEpisodeStep(entry,'inspect-creator-space',{bvid:entry.selectedBvid,title:entry.selectedTitle,creatorUid:uid,actionRef});entry.episodeHistory.at(-1).videos=videos;recordYield(entry,'creator',newVideoCount);if(entry.status!=='completed')entry.status='ready';entry.nextAt=now()

    entry.receipt='verified-creator-videos'
    // UID is stored only for the owner's local diary; model-facing episodeView strips it.
    // Never use it to grant DM or follow authorization.
    persist(key,store);try{onChange()}catch{}
    return {ok:true,id,receipt:entry.receipt,videoCount:videos.length,verifiedVideos:videos}
  })
  // Persist only action class + verified/uncertain status in the existing
  // account-bound intention ledger. Platform proof and dedup stay in their
  // original Python/host stores; never store comment text, UID or model prose.
  const writeEligible=(entry,bvid,actions,at)=>entry&&isReadyLifeIntention(entry,at)&&entry.selectedBvid===bvid&&
    ['read-verified','resting','none'].includes(entry.writeAftercare||'none')&&at>=Number(entry.writeNextEligibleAt||0)&&
    !actions.some(action=>(entry.writeOutcomes||[]).some(x=>sameEpisodeWrite(x.action,action)&&x.bvid===bvid))
  const settleSingle=(entry,action,bvid,status,at)=>{
    if(status==='blocked'){entry.writeBundle=null;return}
    entry.writeOutcomes=[...(entry.writeOutcomes||[]),{action,bvid,status,at}]
    if(status==='uncertain'){
      entry.status='review';entry.episodeStatus='review';entry.receipt='write-unverified';entry.lastAt=at;entry.lastAction='life-write-uncertain'
    }else{
      addEpisodeStep(entry,'life-write-verified',{bvid,writeAction:action},at)
      entry.writeAftercare='read-or-rest';entry.writeNextEligibleAt=at+30_000
      entry.receipt='verified-platform-write'
      if(entry.status!=='completed')entry.status='inspected'
    }
    if(entry.writeBundle?.single)entry.writeBundle=null
  }
  const settleBundle=(entry,action,bvid,status,at)=>{
    const bundle=entry.writeBundle,completed=bundle.next
    if(status==='uncertain'){
      entry.episodeStatus='review';entry.status='review';entry.lastAction='life-bundle-unknown'
      entry.receipt='write-unverified';entry.writeBundle={...bundle,unknownAction:action}
      delete entry.writeBundle.maxReceiptEntryBytes
    }else if(status==='blocked'){
      if(completed){addEpisodeStep(entry,'life-write-bundle-partial',{bvid},at)
        entry.writeAftercare='read-or-rest';entry.writeNextEligibleAt=at+30_000}
      else entry.writeAftercare='none'
      entry.writeBundle=null;entry.receipt=completed?'verified-partial-bundle':'bundle-not-sent'
    }else{
      entry.writeOutcomes=[...(entry.writeOutcomes||[]),{action,bvid,status:'verified',at}]
      bundle.next++
      if(bundle.next===bundle.actions.length){
        addEpisodeStep(entry,'life-write-bundle-verified',{bvid},at)
        entry.writeAftercare='read-or-rest';entry.writeNextEligibleAt=at+30_000
        entry.writeBundle=null;entry.receipt='verified-platform-bundle'
      }
    }
    return status==='verified'&&bundle.next===bundle.actions.length
  }
  // Use the same settlement transformations, not an estimated character count.
  // Longest safe timestamp representation and all reachable terminal paths
  // (including partial bundle/unknown) bound entry bytes until settlement.
  const reserveReceipt=(entry)=>{
    const bundle=entry?.writeBundle
    if(!bundle||!Array.isArray(bundle.actions)||bundle.actions.length<(bundle.single?1:2)||
      bundle.actions.length>(bundle.single?1:4)||new Set(bundle.actions).size!==bundle.actions.length||
      !VALID_BV.test(String(bundle.bvid||''))||!Number.isSafeInteger(bundle.next)||bundle.next<0||bundle.next>=bundle.actions.length)
      throw Error('生活契机回执预约格式不合法')
    delete bundle.maxReceiptEntryBytes
    let max=bytes(entry)
    const at=Number.MAX_SAFE_INTEGER,copy=structuredClone(entry)
    const transition=bundle.single?settleSingle:settleBundle
    for(let index=bundle.next;index<bundle.actions.length;index++){
      const action=bundle.actions[index]
      for(const status of ['uncertain','blocked']){
        const candidate=structuredClone(copy);transition(candidate,action,bundle.bvid,status,at)
        max=Math.max(max,bytes(candidate))
      }
      transition(copy,action,bundle.bvid,'verified',at);max=Math.max(max,bytes(copy))
    }
    if(max>MAX)throw Error('生活契机回执预约超过账本容量')
    entry.writeBundle.maxReceiptEntryBytes=max
  }
  // Older in-flight markers predate the explicit byte reservation. Upgrade
  // them under the same ledger lock before ANY unrelated write can consume space.
  // If their exact terminal receipt cannot fit, the write is rejected and the
  // original marker remains available for review.
  ensureReceiptReservations=store=>{
    for(const entry of retainIntentions(store.intentions||[]))if(entry?.writeBundle&&
      !entry.writeBundle.unknownAction&&entry.status!=='review'&&entry.episodeStatus!=='review')reserveReceipt(entry)
  }
  const startWriteReservation=(id,bvid,actions,expectedAccount='',single=false)=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount)||!VALID_BV.test(String(bvid||''))||
      !Array.isArray(actions)||(single?actions.length!==1:actions.length<2||actions.length>4)||
      new Set(actions).size!==actions.length||
      actions.some(a=>!(single?WRITE_ACTIONS:WRITE_ACTIONS.slice(0,4)).includes(a)))
      return {ok:false,reason:'invalid-bundle'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id)
    if(!writeEligible(entry,bvid,actions,now()))return {ok:false,reason:'bundle-no-longer-eligible'}
    const bundleId=randomUUID();entry.writeBundle={id:bundleId,bvid,actions,next:0,at:now(),...(single?{single:true}:{}),maxReceiptEntryBytes:MAX}
    if(!single)entry.writeAftercare='bundle-inflight'
    try{reserveReceipt(entry);persist(key,store)}catch{return {ok:false,reason:'receipt-capacity-or-storage-unavailable'}}
    return {ok:true,bundleId}
  })
  const startWriteBundle=(id,bvid,actions,expectedAccount='')=>startWriteReservation(id,bvid,actions,expectedAccount)
  const startSingleWrite=(id,bvid,action,expectedAccount='')=>startWriteReservation(id,bvid,[action],expectedAccount,true)
  // Only the exact invocation's internal writer may see an in-flight entry.
  // Ordinary continuations remain frozen across crashes/restarts.
  const writeIntention=(id,bundleId)=>{
    const key=account();if(!key||!bundleId)return null
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&x.writeBundle?.id===bundleId)
    if(!entry||entry.episodeStatus==='review'||entry.status==='review'||entry.expiresAt<=now()||entry.nextAt>now())return null
    const source=publicPersonOrigin(store,entry)
    if(source&&!observations().some(x=>x.id===source))return null
    const row=episodeView(entry)
    if(entry.writeBundle.single)delete row.writeBundle
    return row
  }
  const recordExplorationWrite=(id,action,bvid,status,expectedAccount='',bundleId='')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    if(!WRITE_ACTIONS.includes(action)||!VALID_BV.test(String(bvid||''))||!['verified','uncertain','blocked'].includes(status))
      return {ok:false,error:'外部动作回执无效'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id)
    // Legacy direct callers may settle an already verified receipt; production
    // uses the reservation ID, including after expiry, never a fresh action.
    if(bundleId){
      const marker=entry?.writeBundle
      if(!marker?.single||marker.id!==bundleId||marker.bvid!==bvid||marker.actions[0]!==action||marker.next!==0||entry.episodeStatus==='review')
        return {ok:false,reason:'receipt-reservation-not-current'}
    }else if(status==='blocked'||!writeEligible(entry,bvid,[action],now()))return {ok:false,error:'意愿已失效或当前需要休息'}
    settleSingle(entry,action,bvid,status,now())
    try{persist(key,store)}catch(error){
      if(error?.code!=='LIFE_OPPORTUNITY_DURABILITY_UNKNOWN')throw error
      try{onChange()}catch{}
      return {ok:false,id,error:'receipt-durability-unknown',status}
    }
    try{onChange()}catch{}
    return {ok:true,id,receipt:status==='verified'?'verified-platform-write':status==='uncertain'?'write-unverified':'write-blocked'}
  })
  const recordWriteBundleChild=(id,bundleId,action,bvid,status,expectedAccount='')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount)||!['verified','uncertain','blocked'].includes(status))return {ok:false,reason:'bundle-account-or-status'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id)
    const bundle=entry?.writeBundle
    if(!bundle||bundle.single||bundle.id!==bundleId||bundle.bvid!==bvid||bundle.actions[bundle.next]!==action||entry.episodeStatus==='review')
      return {ok:false,reason:'bundle-not-current'}
    const completed=settleBundle(entry,action,bvid,status,now())
    try{persist(key,store)}catch(error){
      if(error?.code!=='LIFE_OPPORTUNITY_DURABILITY_UNKNOWN')throw error
      try{onChange()}catch{}
      return {ok:false,error:'receipt-durability-unknown',status}
    }
    try{onChange()}catch{}
    return {ok:true,status,completed}
  })
  const hasVisualReadInStore=(store,bvid)=>VALID_BV.test(String(bvid||''))&&(
    (store.visualReads||[]).some(x=>x.bvid===bvid&&Number(x.at)>now()-VISUAL_RETRY_GUARD_MS&&Number(x.at)<=now())||
    // Backward compatibility with verified dev.3b.14 Episode receipts
    (store.intentions||[]).some(x=>(x.episodeHistory||[]).some(step=>step.action==='observe-video'&&
      step.bvid===bvid&&Number.isSafeInteger(step.frameCount)&&step.frameCount>0&&
      Number(step.at)>now()-VISUAL_RETRY_GUARD_MS&&Number(step.at)<=now())))
  // Historical visualReads/episodeHistory are only a 24-hour technical retry guard.
  // After it expires, *clear current memory* is the sole source for whether
  // Life still remembers seeing this BV; expired rows are not a blacklist.
  // A crash or a legacy code path may have saved a verified visual Life
  // experience without updating the smaller opportunity ledger. Consult ONLY
  // the currently clear, account-scoped public memory projection. Never read
  // archives, fuzzy/forgotten events, titles or raw media as proof of a view.
  const hasCurrentVisualMemory=(bvid,key)=>{
    if(!VALID_BV.test(String(bvid||''))||!/^[a-f0-9]{16}$/.test(String(key||'')))return false
    let rows
    try{rows=getCurrentVisualMemoryEvidence({accountTag:key,bvid,visualOnly:true,limit:12})}catch{return false}
    if(!Array.isArray(rows))return false
    return rows.some(x=>x?.readOnly===true&&x?.bvid===bvid&&
      Array.isArray(x.sources)&&x.sources.includes('visual-model-observation')&&
      ['decoded-public-video','low-resolution-preview'].includes(x.visual?.source)&&
      Number.isSafeInteger(x.visual?.frameCount)&&x.visual.frameCount>=1&&x.visual.frameCount<=48)
  }
  const hasVerifiedVideoVisual=(bvid,expectedAccount='')=>{
    const key=account()
    return !!key&&inAccount(expectedAccount)&&(
      hasVisualReadInStore(read(stateDir,key),bvid)||hasCurrentVisualMemory(bvid,key))
  }
  const appendVerifiedVisual=(store,proof,at)=>{
    if(hasVisualReadInStore(store,proof.bvid))return false
    store.visualReads=[...(store.visualReads||[]),{bvid:proof.bvid,at,frameCount:proof.frameCount,
      depth:proof.depth,source:proof.source}].slice(-VISUAL_HISTORY_MAX)
    return true
  }
  // Other existing Life viewing routes share this dedup record, but must supply
  // a separately validated REAL visual-model frame receipt. Pure metadata
  // reads and user Debug do not populate it.
  const rememberVerifiedVideoVisual=(proof,expectedAccount='')=>mutate(()=>{
    const key=account(),at=now()
    if(!key||!inAccount(expectedAccount)||proof?.ok!==true||!VALID_BV.test(String(proof.bvid||''))||
      !['standard','deep'].includes(proof.depth)||
      !['decoded-public-video','low-resolution-preview'].includes(proof.source)||
      !Number.isSafeInteger(proof.frameCount)||proof.frameCount<1||proof.frameCount>48)
      return {ok:false,reason:'video-visual-proof-invalid'}
    const store=read(stateDir,key)
    if(hasCurrentVisualMemory(proof.bvid,key)||!appendVerifiedVisual(store,proof,at))return {ok:true,alreadySeen:true}
    persist(key,store);return {ok:true,recorded:true}
  })
  // Reading a verified BV's public discussion is a valid Life step even
  // without an intention to publish. Persist only BV and count, never texts,
  // authors, rpid or inferred attitudes. Failure/partial response does not
  // manufacture a completed read and cannot unlock a second write.
  // Preserve only a compact, BV-bound visual receipt. Never store model text,
  // JPEG, subtitles or whole Life Debug payload in the durable intention ledger.
  const recordVideoVisual=(id,proof,expectedAccount='')=>mutate(()=>{
    const key=account(),at=now()
    if(!key||!inAccount(expectedAccount)||proof?.ok!==true||!VALID_BV.test(String(proof.bvid||''))||
       !['standard','deep'].includes(proof.depth)||!['decoded-public-video','low-resolution-preview'].includes(proof.source)||
       !Number.isSafeInteger(proof.frameCount)||proof.frameCount<1||proof.frameCount>48)
      return {ok:false,reason:'video-visual-proof-invalid'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&
      isReadyLifeIntention(x,at)&&
      x.selectedBvid===proof.bvid&&clean(x.selectedTitle,85)&&
      Number(x.metadataAt||0)>0&&at>=x.metadataAt&&at-x.metadataAt<24*3600_000&&
      !(Array.isArray(x.observedVideoBvids)?x.observedVideoBvids:[]).includes(proof.bvid))
    if(!entry)return {ok:false,reason:'video-visual-episode-changed'}
    // The real sampler can commit the CURRENT visual experience to LifeMemoryGateway
    // before this Episode receipt is committed. That newly clear memory is NOT
    // evidence of a previous observation and must not reject its own receipt.
    // The same-account cross-process lease and pre-sampling check already
    // exclude earlier confirmed observations; the ledger still rejects a
    // genuinely duplicate receipt. Never infer a proof from memory alone.
    if(hasVisualReadInStore(store,proof.bvid))return {ok:false,reason:'video-already-observed'}
    appendVerifiedVisual(store,proof,at)
    entry.observedVideoBvids=episodeReadBvids(entry,[...(entry.observedVideoBvids||[]),proof.bvid])
    addEpisodeStep(entry,'observe-video',{bvid:proof.bvid,title:entry.selectedTitle,
      actionRef:proof.actionRef})
    entry.episodeHistory[entry.episodeHistory.length-1].frameCount=proof.frameCount
    entry.episodeHistory[entry.episodeHistory.length-1].viewDepth=proof.depth
    entry.episodeHistory[entry.episodeHistory.length-1].visualSource=proof.source
    // Opaque pointer to the exact fresh observation committed by the same host read.
    if(/^e-[a-f0-9]{18}$/.test(String(proof.experienceMemoryId||'')))entry.episodeHistory.at(-1).experienceMemoryId=proof.experienceMemoryId
    if(['official-subtitles','machine-asr'].includes(proof.speechSource))entry.episodeHistory.at(-1).speechSource=proof.speechSource
    if(/^[a-f0-9]{32}$/.test(String(proof.observationId||'')))entry.episodeHistory.at(-1).observationId=proof.observationId
    if(/^[a-f0-9]{32}$/.test(String(proof.visualGalleryId||'')))entry.episodeHistory.at(-1).visualGalleryId=proof.visualGalleryId
    entry.receipt='verified-visual-samples'
    // A real first observation adds evidence to the same intention, not a new chapter or retry.

    if(entry.status!=='completed')entry.status='inspected'
    persist(key,store);try{onChange()}catch{}
    return {ok:true,id,receipt:entry.receipt,frameCount:proof.frameCount}
  })
  // Diary projection of an already verified native focus read. Do not update
  // the intention's scheduling/decision fields or visual dedup index.
  const recordVideoFocus=(id,proof,expectedAccount='')=>mutate(()=>{
    const key=account(),at=now()
    if(!key||!inAccount(expectedAccount)||!VALID_BV.test(String(proof?.bvid||''))||
       proof.source!=='decoded-public-video-focus'||!Number.isSafeInteger(proof.frameCount)||proof.frameCount<1||proof.frameCount>48||
       !Number.isSafeInteger(proof.startMs)||!Number.isSafeInteger(proof.endMs)||proof.startMs<0||proof.endMs<=proof.startMs||
       !/^[a-f0-9]{32}$/.test(String(proof.operationId||'')))return {ok:false,reason:'video-visual-proof-invalid'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&isReadyLifeIntention(x,at)&&
      x.selectedBvid===proof.bvid&&clean(x.selectedTitle,85))
    if(!entry)return {ok:false,reason:'video-visual-episode-changed'}
    if((entry.episodeHistory||[]).some(x=>x.action==='focus-video'&&x.operationId===proof.operationId))return {ok:true,duplicate:true}
    if(!Array.isArray(entry.episodeHistory))entry.episodeHistory=[]
    entry.episodeHistory.push({action:'focus-video',at,bvid:proof.bvid,title:entry.selectedTitle,
      operationId:proof.operationId,frameCount:proof.frameCount,visualSource:'decoded-public-video',
      ...(/^[a-f0-9]{16}$/.test(proof.actionRef||'')?{actionRef:proof.actionRef}:{}),
      focusStartMs:proof.startMs,focusEndMs:proof.endMs,
      ...(proof.observationId===proof.operationId?{observationId:proof.observationId}:{}),
      ...(/^[a-f0-9]{32}$/.test(String(proof.visualGalleryId||''))?{visualGalleryId:proof.visualGalleryId}:{})})
    persist(key,store);try{onChange()}catch{}
    return {ok:true}
  })
  // Partial observation is diary evidence only, never a completed view, an
  // additional decision step, a dedup entry or a platform write permission.
  const recordVideoPartial=(id,proof,expectedAccount='')=>mutate(()=>{
    const key=account(),at=now()
    if(!key||!inAccount(expectedAccount)||!VALID_BV.test(String(proof?.bvid||''))||
       !['decoded-public-video','low-resolution-preview'].includes(proof.source)||
       !Number.isSafeInteger(proof.sampledCount)||proof.sampledCount>48||
       !Number.isSafeInteger(proof.describedCount)||proof.describedCount<1||proof.describedCount>=proof.sampledCount||
       !/^[a-f0-9]{32}$/.test(String(proof.operationId||'')))return {ok:false,reason:'video-visual-proof-invalid'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&isReadyLifeIntention(x,at)&&
      x.selectedBvid===proof.bvid&&clean(x.selectedTitle,85))
    if(!entry)return {ok:false,reason:'video-visual-episode-changed'}
    if((entry.episodeHistory||[]).some(x=>x.action==='partial-video'&&x.operationId===proof.operationId))return {ok:true,duplicate:true}
    if(!Array.isArray(entry.episodeHistory))entry.episodeHistory=[]
    entry.episodeHistory.push({action:'partial-video',at,bvid:proof.bvid,title:entry.selectedTitle,
      operationId:proof.operationId,sampledCount:proof.sampledCount,describedCount:proof.describedCount,visualSource:proof.source,
      ...(proof.observationId===proof.operationId?{observationId:proof.observationId}:{})})
    persist(key,store);try{onChange()}catch{}
    return {ok:true}
  })
  // Text evidence already verified by the same-video handoff, independent of
  // an unsuccessful visual observation. This is report provenance only; no
  // Episode step, observed BV, yield, new authorization, or durable excerpt.
  const recordVideoSpeechReceipt=(id,proof,expectedAccount='')=>mutate(()=>{
    const key=account(),at=now()
    if(!key||!inAccount(expectedAccount)||!VALID_BV.test(String(proof?.bvid||''))||
       !['official-subtitles','machine-asr'].includes(proof?.source))return {ok:false,reason:'video-speech-proof-invalid'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&
      isReadyLifeIntention(x,at)&&x.selectedBvid===proof.bvid&&clean(x.selectedTitle,85)&&
      Number(x.metadataAt||0)>0&&at>=x.metadataAt&&at-x.metadataAt<24*3600_000)
    if(!entry)return {ok:false,reason:'video-speech-episode-changed'}
    entry.speechReceipts=[...(Array.isArray(entry.speechReceipts)?entry.speechReceipts:[]),{at,bvid:proof.bvid,source:proof.source,...(/^[a-f0-9]{32}$/.test(String(proof.observationId||''))?{observationId:proof.observationId}:{})}]
    persist(key,store)
    return {ok:true}
  })
  const inspectVideoDiscussion=(id,receipt,expectedAccount='',{allowRevisit=false,actionRef=''}={})=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&
      isReadyLifeIntention(x,now())&&entryCanReadDiscussion(x,now(),allowRevisit))
    if(!entry)return {ok:false,error:'没有可核实的可读视频评论区'}
    if(receipt?.ok!==true||receipt?.verified!==true||receipt.bvid!==entry.selectedBvid||
      !Number.isSafeInteger(receipt.count)||receipt.count<0||receipt.count>10)
      return {ok:false,error:'评论区真实读取回执不完整'}
    const bv=entry.selectedBvid
    // The host already intersected ACTUAL comment authors with the current
    // account's revocable public-person proof. The ledger checks the opaque
    // IDs against the same current source and never persists the comment UID.
    const eligiblePeople=new Set(observations().filter(x=>x.source==='public-person-observation').map(x=>x.id))
    entry.commenterPersonIds=[...new Set((Array.isArray(receipt.publicPersonIds)?receipt.publicPersonIds:[])
      .filter(x=>eligiblePeople.has(String(x))))].slice(0,3)
    entry.discussionReadBvids=episodeReadBvids(entry,[...(Array.isArray(entry.discussionReadBvids)?entry.discussionReadBvids:[]),bv])
    addEpisodeStep(entry,'inspect-video-discussion',{bvid:bv,title:entry.selectedTitle,actionRef})
    entry.episodeHistory.at(-1).discussionCount=receipt.count
    recordYield(entry,'discussion',receipt.count)
    entry.receipt='verified-discussion-read'

    if(entry.status!=='completed')entry.status='inspected'
    persist(key,store);try{onChange()}catch{}
    return {ok:true,id,receipt:entry.receipt,count:receipt.count}
  })
  const entryCanReadDiscussion=(entry,time,allowRevisit)=>VALID_BV.test(String(entry.selectedBvid||''))&&
    Number(entry.metadataAt||0)>0&&time>=Number(entry.metadataAt)&&time-Number(entry.metadataAt)<24*3600_000&&
    (allowRevisit===true||!(Array.isArray(entry.discussionReadBvids)?entry.discussionReadBvids:[]).includes(entry.selectedBvid))&&
    Number(entry.nextAt||0)<=time&&entry.episodeStatus!=='review'
  // At most ONE extra real homepage read per home-origin Episode. This is
  // distinct from the original video Agent's one-read-per-round cap: it is a
  // separately model-chosen READ-only step, never a new video selection or
  // a write/communication grant. Unknown/failure never creates new candidates.
  const browseHomeMore=(id,result,expectedAccount='',{actionRef=''}={})=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&
      x.source==='home-browse'&&['ready','inspected'].includes(x.status)&&
      Number(x.homeRefreshCount||0)<1&&
      entryAgeValid(x,now()))
    if(!entry)return {ok:false,error:'首页补充候选不在当前有效 Episode 中'}
    // Store a consumed read attempt even if the platform failed. This avoids
    // silent auto retry/looping; the user can browse in a future real round.
    entry.homeRefreshCount=1
    const existing=new Set([...(entry.videos||[]),...(entry.creatorVideos||[])].map(x=>x.bvid))
    const fresh=result?.ok===true&&result?.verified===true?
      videoRows(Array.isArray(result.videos)?result.videos.slice(0,10).filter(x=>!existing.has(x?.bvid)):[]):[]
    if(!fresh.length){
      entry.lastAt=now();entry.lastAction='browse-home-more-unavailable';entry.receipt='home-more-no-new-candidates'
      entry.nextAt=now()+30*60_000
      persist(key,store);try{onChange()}catch{};return {ok:true,id,receipt:entry.receipt,added:0}
    }
    entry.videos=[...(entry.videos||[]),...fresh]
    addEpisodeStep(entry,'browse-home-more',{actionRef})
    // Preserve the exact newly retained candidates, not the merged menu.
    entry.episodeHistory.at(-1).videos=fresh
    recordYield(entry,'home',fresh.length)
    entry.receipt='verified-home-more'

    if(entry.status!=='completed')entry.status='ready'
    persist(key,store);try{onChange()}catch{};return {ok:true,id,receipt:entry.receipt,added:fresh.length,verifiedVideos:fresh}
  })
  const entryAgeValid=isReadyLifeIntention
  const failCreatorRead=(id,expectedAccount='')=>mutate(()=>{
    const key=account();if(!key||!inAccount(expectedAccount))return {ok:false,error:'账号已变化或未就绪'}
    const store=read(stateDir,key),entry=store.intentions.find(x=>x.id===id&&
      isReadyLifeIntention(x,now())&&x.selectedBvid&&
      !(Array.isArray(x.creatorExploredBvids)?x.creatorExploredBvids.includes(x.selectedBvid):x.creatorExplored===true))
    if(!entry)return {ok:false,error:'自主意愿无法核实'}
    entry.lastAction='creator-read-failed';entry.receipt='creator-read-failed';entry.lastAt=now();entry.nextAt=now()+DAY
    persist(key,store);try{onChange()}catch{};return {ok:true,id,receipt:entry.receipt}
  })
  // Owner-only evidence projection; keep UID out of episodeView()/continuations().
  const timelineEvidence=({limit=160,days=90,day,includeReportReceipts=false,includeObservationRefs=false}={})=>{
    const key=account();if(!key)return []
    const span=Math.max(1,Math.min(90,Number(days)||90))*DAY,cutoff=now()-span,rows=[]
    const store=read(stateDir,key),verifiedCreatorByBvid=new Map(),conflicts=new Set()
    // A selected BV and cumulative creator menu can change independently of
    // the last creator UID. Bind identities only to exact retained receipts.
    for(const entry of store.intentions||[]){
      for(const step of Array.isArray(entry.episodeHistory)?entry.episodeHistory:[]){
        if(step?.action!=='inspect-creator-space'||!validUid(step.creatorUid)||
          !Number.isSafeInteger(step.at)||step.at<=0||step.at>now())continue
        const uid=String(step.creatorUid)
        for(const value of [step.bvid,...videoRows(step.videos).map(v=>v.bvid)]){
          const bv=String(value||'');if(!VALID_BV.test(bv)||conflicts.has(bv))continue
          const prior=verifiedCreatorByBvid.get(bv)
          if(prior&&prior!==uid){verifiedCreatorByBvid.delete(bv);conflicts.add(bv)}
          else verifiedCreatorByBvid.set(bv,uid)
        }
      }
    }
    for(const decision of store.decisions||[]){
      const at=Number(decision?.at),bvid=VALID_BV.test(String(decision?.bvid||''))?String(decision.bvid):''
      if(decision?.action!=='inspect'||decision?.result!=='verified-metadata'||!bvid||!Number.isSafeInteger(at)||at<cutoff||at>now())continue
      const uid=verifiedCreatorByBvid.get(bvid)||''
      rows.push({at,action:'inspect-opportunity',...(includeObservationRefs&&/^[a-f0-9]{16}$/.test(decision.actionRef||'')?{actionRef:decision.actionRef}:{}),cueRef:createHash('sha256').update('life-continuation\0'+decision.id).digest('hex').slice(0,16),
        bvid,title:clean(decision.title,85),url:'https://www.bilibili.com/video/'+bvid,
        ...(uid?{creatorUid:uid,creatorUrl:'https://space.bilibili.com/'+uid}:{})})
    }
    for(const entry of store.intentions||[]){
      const candidateVideos=videoRows(entry.videos)
      // Report-only: use canonical per-action settlement, including bundle
      // children, not the enclosing Episode step. The diary is unchanged.
      // An unknown bundle marker lacks an exact settlement time.
      if(includeReportReceipts)for(const outcome of Array.isArray(entry.writeOutcomes)?entry.writeOutcomes:[]){
        const at=outcome?.at,bvid=outcome?.bvid
        if(!Number.isSafeInteger(at)||at<cutoff||at>now()||!VALID_BV.test(String(bvid||''))||
          !['like_video','collect_video','follow_creator','comment_video','comment_meme','unfollow_creator','delete_folder'].includes(outcome.action)||!['verified','uncertain'].includes(outcome.status))continue
        rows.push({at,action:'life-write-outcome',bvid,writeAction:outcome.action,writeStatus:outcome.status})
      }
      if(includeReportReceipts||includeObservationRefs)for(const receipt of Array.isArray(entry.speechReceipts)?entry.speechReceipts:[]){
        const {at,bvid,source}=receipt||{}
        if(!Number.isSafeInteger(at)||at<cutoff||at>now()||!VALID_BV.test(String(bvid||''))||
           !['official-subtitles','machine-asr'].includes(source))continue
        const observationId=/^[a-f0-9]{32}$/.test(String(receipt.observationId||''))?receipt.observationId:''
        if(includeReportReceipts||observationId)rows.push({at,action:'video-speech-receipt',bvid,speechSource:source,...(includeObservationRefs&&observationId?{observationId}:{})})
      }
      for(const step of Array.isArray(entry.episodeHistory)?entry.episodeHistory:[]){
        const at=Number(step?.at),action=String(step?.action||'')
        if(includeReportReceipts&&['life-write-verified','focus-video','partial-video'].includes(action))continue
        if(!Number.isSafeInteger(at)||at<cutoff||at>now()||
           !['search','browse-home','inspect-public-person','inspect-video','inspect-creator-space','inspect-video-discussion','life-write-verified','browse-home-more','observe-video','focus-video','partial-video'].includes(action))continue
        const bvid=VALID_BV.test(String(step.bvid||''))?String(step.bvid):''
        const uid=action==='inspect-creator-space'?(validUid(step.creatorUid)?String(step.creatorUid):''):bvid?(verifiedCreatorByBvid.get(bvid)||''):''
        // A mutable continuation menu is not the original read receipt. Legacy
        // rows without a snapshot can only use an unmodified opening menu.
        const relatedVideos=['inspect-creator-space','inspect-public-person','search','browse-home','browse-home-more'].includes(action)&&Array.isArray(step.videos)?videoRows(step.videos):
          action==='browse-home'&&!entry.episodeHistory.some(x=>x.action==='browse-home-more')?candidateVideos:
          action==='search'&&(!Array.isArray(entry.publicSearchTopics)||entry.publicSearchTopics.length<=1)?candidateVideos:[]
        // Bind an exploration's public topic to its exact source cue, never to
        // a merely nearby decision or a private conversation. Only verified
        // interest-milestone searches expose a topic in the owner diary.
        const isPublicInterest=['interest-milestone','selection-curiosity'].includes(entry.source)
        const selfTopic=entry.source==='self-public-search'&&action==='search'?normalizeLifePublicTopic(step.publicTopic):''
        const publicSearchTopic=action==='search'&&isPublicInterest&&
          /^[\p{L}\p{N}／ _-]{2,40}$/u.test(String(entry.topic||''))&&
          !unsafePublicTopic(entry.topic)?clean(entry.topic,40):''
        // The opening receipt distinguishes old selected videos from native
        // homepage candidates. Old rows without an immutable receipt remain unknown.
        const homeReceipt=homeStepReceipt(entry,step)
        rows.push({at,action,...(homeReceipt?{homeReceipt}:{}),
          ...(includeObservationRefs&&/^[a-f0-9]{16}$/.test(step.actionRef||'')?{actionRef:step.actionRef}:{}),
          ...(includeObservationRefs?{traceEpisodeRef:createHash('sha256').update('life-prompt-or-target-v1\0'+entry.id).digest('hex').slice(0,16)}:{}),
          ...(action==='inspect-video-discussion'&&Number.isSafeInteger(step.discussionCount)&&step.discussionCount>=0&&step.discussionCount<=10?{discussionCount:step.discussionCount}:{}),...(['inspect-video','observe-video','focus-video','partial-video','inspect-creator-space','inspect-video-discussion'].includes(action)?{episodeRef:createHash('sha256').update('life-continuation\0'+entry.id).digest('hex').slice(0,16)}:{}),...(['inspect-video','inspect-public-person'].includes(action)&&entry.sourceId?{cueRef:createHash('sha256').update('life-continuation\0'+entry.sourceId).digest('hex').slice(0,16)}:{}),
          ...(selfTopic?{cueRef:createHash('sha256').update('life-continuation\0'+entry.sourceId).digest('hex').slice(0,16),sourceTopic:selfTopic,sourceKind:'self-public-search',searchPhase:selfTopic===entry.publicSearchTopics?.[0]?'entry':'refine'}:{}),
          ...(publicSearchTopic?{cueRef:createHash('sha256').update('life-continuation\0'+entry.sourceId).digest('hex').slice(0,16),sourceTopic:publicSearchTopic,sourceKind:entry.source}:{}),
          ...(bvid?{bvid,url:'https://www.bilibili.com/video/'+bvid}:{}),
          ...(clean(step.title,85)?{title:clean(step.title,85)}:bvid===entry.selectedBvid&&clean(entry.selectedTitle,85)?{title:clean(entry.selectedTitle,85)}:{}),
          ...(uid?{creatorUid:uid,creatorUrl:'https://space.bilibili.com/'+uid}:{}),
          ...(relatedVideos.length?{relatedVideos:relatedVideos.map(v=>({bvid:v.bvid,title:v.title,url:'https://www.bilibili.com/video/'+v.bvid}))}:{}),
          ...(includeObservationRefs&&['observe-video','focus-video','partial-video'].includes(action)&&/^[a-f0-9]{32}$/.test(String(step.observationId||''))?{observationId:step.observationId}:{}),
          ...(action==='partial-video'?{sampledCount:step.sampledCount,describedCount:step.describedCount,visualSource:step.visualSource,partialRef:createHash('sha256').update('partial:'+String(step.operationId||'')).digest('hex').slice(0,16)}:{}),
          ...(action==='focus-video'&&Number.isSafeInteger(step.focusStartMs)&&Number.isSafeInteger(step.focusEndMs)&&step.focusEndMs>step.focusStartMs?{focusStartMs:step.focusStartMs,focusEndMs:step.focusEndMs,focusRef:createHash('sha256').update('focus:'+String(step.operationId||'')).digest('hex').slice(0,16)}:{}),
          ...(['observe-video','focus-video'].includes(action)&&Number.isSafeInteger(step.frameCount)&&step.frameCount>0&&step.frameCount<=48
            ?{frameCount:step.frameCount,viewDepth:step.viewDepth,visualSource:step.visualSource,...(['official-subtitles','machine-asr'].includes(step.speechSource)?{speechSource:step.speechSource}:{}),...(/^[a-f0-9]{32}$/.test(step.visualGalleryId||'')?{visualGalleryId:step.visualGalleryId}:{})}:{})})
      }
    }
    // A report for a specific local day must select that day before the
    // shared bounded timeline window, not after newer days have displaced it.
    return (day===undefined?rows:rows.filter(row=>dayKey(new Date(row.at))===day)).sort((a,b)=>a.at-b.at).slice(-Math.max(1,Math.min(300,Number(limit)||160)))
  }
  // Only thought operations may use the trusted local Session scope. All
  // platform opportunity operations still resolve the real account above.
  const thoughtScope=()=>typeof getThoughtScope==='function'?getThoughtScope():account()
  const retainedThoughts=expectedAccount=>{
    const key=thoughtScope();if(!key||key!==expectedAccount)return null
    return read(stateDir,key).thoughts
  }
  // Existence-only admission for a mixed local life window; the authoritative
  // JSON ledger is parsed in this module, never projected into a model menu.
  const hasRetainedThoughts=expectedAccount=>{
    const key=thoughtScope();if(!key||key!==expectedAccount)return false
    return read(stateDir,key).thoughts.length>0&&thoughtScope()===key
  }
  // Only this private entry point can stage a validated delta. The ordinary
  // thought writer and recovery share validation, deduplication and limits.
  const editThoughts=({accountTag,offered,updates,isCurrent,onRetained,onCommittedOffer}={},stage,recovery)=>mutate(()=>{
    const key=thoughtScope(),current=()=>!!key&&key===accountTag&&thoughtScope()===key&&isCurrent?.()===true
    if(!current())return {ok:false,reason:'thought-scope-or-format'}
    const store=read(stateDir,key)
    if(recovery){
      const item=store.pendingStudyThought
      if(item===undefined)return {ok:true,status:'absent'}
      if(item?.version!==1||item.account!==key||!Number.isSafeInteger(item.at)||item.at<=0||
         !Array.isArray(item.updates)||!item.updates.length)return {ok:false,reason:'damaged'}
      if(item.authority!==recovery.authority||item.before!==thoughtDigest(store.thoughts)||
         recovery.verify(item.receipt,thoughtDigest(item))!==true)return {ok:false,reason:'stale'}
      offered=store.thoughts
      updates=item.updates
    }
    if(!Array.isArray(offered)||!Array.isArray(updates))return {ok:false,reason:'thought-scope-or-format'}
    if(!updates.length)return {ok:true,changed:0}
    const rows=new Map(store.thoughts.map(x=>[x.id,x])),seen=new Set(),retained=[],at=recovery?store.pendingStudyThought.at:now()
    if(offered.some(ref=>!ref||!rows.has(ref.id)||['text','createdAt','updatedAt'].some(k=>rows.get(ref.id)[k]!==ref[k])))return {ok:false,reason:'thought-reference-changed'}
    let changed=0
    const freshIndices=[],copies=new Map()
    const count=text=>copies.get(text)||0
    for(const {text} of rows.values())copies.set(text,count(text)+1)
    for(const [index,update] of updates.entries()){
      if(!update||typeof update!=='object'||Array.isArray(update))return {ok:false,reason:'thought-format'}
      const {op,id,text}=update
      if(op==='retain'&&Object.keys(update).every(k=>['op','text'].includes(k))&&thoughtTextSafe(text)){
        if(count(text))continue
        copies.set(text,1)
        changed++;freshIndices.push(index)
        const row={id:randomUUID(),text,createdAt:at,updatedAt:at};rows.set(row.id,row);retained.push(row);continue
      }
      if(!['revise','release'].includes(op)||seen.has(id)||!Object.keys(update).every(k=>op==='revise'?['op','id','text'].includes(k):['op','id'].includes(k)))return {ok:false,reason:'thought-format'}
      const old=rows.get(id),ref=offered.find(x=>x.id===id)
      if(!old||!ref||old.text!==ref.text||old.createdAt!==ref.createdAt||old.updatedAt!==ref.updatedAt)return {ok:false,reason:'thought-reference-changed'}
      seen.add(id)
      if(op==='revise'&&count(text))continue
      copies.set(old.text,count(old.text)-1)
      if(op==='revise')copies.set(text,1)
      changed++
      if(op==='release')rows.delete(id)
      else if(thoughtTextSafe(text))rows.set(id,{...old,text,updatedAt:at})
      else return {ok:false,reason:'thought-format'}
    }
    if(!current())return {ok:false,reason:'thought-scope-or-format'}
    if(!changed)return {ok:true,changed:0}
    if(stage){
      if(store.pendingStudyThought!==undefined)return {ok:false,reason:'already-pending'}
      const item={version:1,account:key,operation:randomUUID(),at,authority:stage.authority,
        before:thoughtDigest(store.thoughts),receipt:stage.receipt,updates}
      store.pendingStudyThought=item
      persist(key,store)
      return {ok:true,link:thoughtDigest(item)}
    }
    // A new authoritative edit supersedes the old snapshot. Consume the
    // pending delta in the very same rename as the resulting thoughts.
    delete store.pendingStudyThought
    store.thoughts=[...rows.values()];store.version=3
    persist(key,store);try{onChange()}catch{}
    // Hand off only this write's committed rows in process. No private text
    // or IDs in the serializable receipt, including on partial validation.
    try{onCommittedOffer?.(offered.map(ref=>rows.get(ref.id)).filter(Boolean))}catch{}
    if(retained.length)try{onRetained?.(retained,freshIndices)}catch{}
    return {ok:true,changed}
  })
  const status=({localOnly=false}={})=>{
    const platformScope=account()
    if(localOnly||!platformScope&&thoughtScope()){
      const key=typeof getThoughtReadScope==='function'?getThoughtReadScope():thoughtScope()
      return {ok:true,accountReady:false,localOnly:true,opportunities:[],intentions:[],currentIntentions:[],protectedIntentions:[],
        retainedThoughts:key?read(stateDir,key).thoughts:[],sourceWarnings:[],recentReadMetadata:[],explorationReadFailures:[],
        sharedBiliLinks:[],sharedBiliLinksHistory:[],privateLifeAffinity:[],publicInteractionPermission:{enabled:false,commentDailyLimit:0},
        note:'仅当前本地主人 Session 的自主想法；不读取平台生活记录。'}
    }
    const opportunities=list({includeClosed:true,limit:20})
    const key=account(),at=now(),ledger=key?read(stateDir,key):null,stored=ledger?.intentions||[]
    // The old recent-history window can be filled by newer protected writes.
    // Project the already approved ordinary window independently, without
    // changing retention, scheduling, or offering any new execution target.
    const live=stored.filter(x=>Number(x.expiresAt)>at).sort((a,b)=>b.at-a.at)
    const currentIntentions=live.filter(x=>!protectedIntention(x)&&x.episodeStatus!=='completed'&&['ready','inspected','paused'].includes(x.status)).map(x=>episodeView(x))
    // Review/in-flight rows are deliberately retained beyond ordinary expiry.
    // Expose their minimal receipt state to the owner management view, not as
    // new candidates, a resume token or a claim that an executor is still live.
    const protectedIntentions=stored.filter(protectedIntention).sort((a,b)=>b.at-a.at).map(x=>({
      id:x.id,status:x.status,episodeStatus:x.episodeStatus,selectedBvid:x.selectedBvid,selectedTitle:x.selectedTitle,
      at:x.at,lastAt:x.lastAt,expiresAt:x.expiresAt,
      ...(x.writeBundle?{writeBundle:{single:x.writeBundle.single===true,next:x.writeBundle.next,actions:x.writeBundle.actions,at:x.writeBundle.at}}:{}),
      ...(Array.isArray(x.writeOutcomes)?{writeOutcomes:x.writeOutcomes.filter(r=>r&&WRITE_ACTIONS.includes(r.action)&&VALID_BV.test(String(r.bvid||''))&&['verified','uncertain','blocked'].includes(r.status)&&Number.isSafeInteger(r.at)).map(({action,bvid,status,at})=>({action,bvid,status,at}))}:{})}))
    return {ok:true,accountReady:!!key,opportunities,intentions:live.slice(0,12).map(x=>episodeView(x)),currentIntentions,protectedIntentions,retainedThoughts:ledger?.thoughts||[],sourceWarnings:[...sourceWarnings],
    recentReadMetadata:recentReads({limit:3}),
    verifiedExplorationYield:(()=>{const recent=(account()?read(stateDir,account()).intentions:[])
      .filter(x=>Number(x.episodeLastAt||0)>=now()-7*DAY)
      return {episodes:recent.length,video:recent.reduce((n,x)=>n+Number(x.evidenceYield?.video||0),0),
        discussion:recent.reduce((n,x)=>n+Number(x.evidenceYield?.discussion||0),0),
        creator:recent.reduce((n,x)=>n+Number(x.evidenceYield?.creator||0),0),
        home:recent.reduce((n,x)=>n+Number(x.evidenceYield?.home||0),0),
        note:'仅统计可核验的新读取与候选，不代表观看、喜爱或人格变化'} })(),
    explorationReadFailures:(account()?read(stateDir,account()).cueFailures:[]).slice(-12).map(x=>({
      failures:x.failures,nextAt:x.nextAt,failureCode:x.failureCode,paused:false})),
    note:'来源包括本账号评论区真实阅读、已核验的公开交流和分享线索。历史选片统计不再产生新契机。仅允许只读核实或内部复核，不代表已观看/喜爱、关系亲密或外发许可。旧版缺少账号证据的兴趣不参与。'}
  }
  const updateThoughts=request=>editThoughts(request)
  const prepareStudyThought=(request,stage)=>editThoughts(request,stage)
  const recoverStudyThought=(request,recovery)=>editThoughts(request,null,recovery)
  const pendingStudyLink=key=>{
    if(!key||key!==thoughtScope())return null
    const item=read(stateDir,key).pendingStudyThought
    return item===undefined?null:thoughtDigest(item)
  }
  const cancelStudyThought=(key,link)=>mutate(()=>{
    if(!key||thoughtScope()!==key||!link)return {ok:false}
    const store=read(stateDir,key)
    if(store.pendingStudyThought===undefined||thoughtDigest(store.pendingStudyThought)!==link)return {ok:false}
    delete store.pendingStudyThought
    persist(key,store)
    return {ok:true}
  })
  return {prepareStudyThought,recoverStudyThought,pendingStudyLink,cancelStudyThought,list,decide,recentReads,status,retainedThoughts,hasRetainedThoughts,updateThoughts,timelineEvidence,explorationCues,intentions,reservationIntentions,continuations,failExplorationCueRead,beginExploration,publicTopicAvailable,beginPublicTopicExploration,refinePublicTopicExploration,beginVideoExploration,beginInspectedOpportunity,beginSharedVideoExploration,beginCompletedVideoTodo,beginVideoObservation,beginHomeExploration,beginHomeDiscovery,beginPublicPersonExploration,completeExploration,failExplorationRead,inspectCreatorSpace,inspectVideoDiscussion,recordVideoVisual,recordVideoFocus,recordVideoPartial,recordVideoSpeechReceipt,hasVerifiedVideoVisual,rememberVerifiedVideoVisual,browseHomeMore,failCreatorRead,pauseExploration,abandonExploration,recordExplorationWrite,startSingleWrite,writeIntention,startWriteBundle,recordWriteBundleChild}
}
export const __test={read,pathFor,ident}
