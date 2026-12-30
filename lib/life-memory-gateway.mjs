import {EPISODIC_MAX_EPISODES} from './episodic-limits.mjs'
import {boundedText} from './context-budget.mjs'
import {DECAY_WINDOW,semanticDecayKind,decayFingerprint,fitDecayOffer,parseDecayCandidates} from './life-semantic-decay.mjs'
import {checkedAdditionalFeelings,parseVideoFeelingSignal} from './emotional-state.mjs'
import {EPISODIC_MAX_FILE_BYTES} from './episodic-snapshot.mjs'
import {createAuthoritativeEpisodicStorage} from './episodic-authority.mjs'
import {generalExperiencePresentation,normalizeGeneralExperience,prepareGeneralExperience,mainSessionExperienceEventId,mainSessionSourceIdentity,validGeneralExperienceEpisode,validEmotionImprint,mainSessionSettlementFingerprint} from './life-general-experience.mjs'
import {storageDataPath} from './storage-layout.mjs'
/**
 * Two-layer life memory. Archive is write-only for the runtime; everyday recall
 * consumes ONLY an independently persisted, destructively fading episodic copy.
 * Archive reads are intentionally absent from the returned API. Owner backup is
 * handled by the separate, explicitly confirmed administrative backup module.
 */
import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync,renameSync,appendFileSync,readdirSync,rmSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {createHash,createHmac,randomBytes} from 'node:crypto'
import {createHybridIndex,terms,lexScore} from './hybrid-memory-search.mjs'
import {canReadPrivate,privateInsightSafe,sensitiveSelfText,generalExperienceTextSafe} from './life-private-policy.mjs'
import {contentRef,validDynamicId} from './bili-content-ref.mjs'
import {videoEvidenceCid,differentVideoSourceCid} from './video-evidence-bundle.mjs'
import {verifyVideoFocusReview} from './video-focus-review.mjs'
import {safeVideoSceneCues,safeVideoObservationNotes,deriveVideoObservationNotes} from './video-scene-cues.mjs'
import {LIFE_ACTION_NAMES,LIFE_PRIVATE_ACTIONS} from './life-action-memory.mjs'
import {createLifeMemoryDetailStore,validateDetailFragments} from './life-memory-details.mjs'
import {expandVideoObservationGroups,packVideoObservationGroups,groupNewVideoObservation,videoObservationPackingScope} from './video-memory-observation-groups.mjs'
import {withDurableFileLock} from './durable-file-lock.mjs'
import {pruneAssociations,associationMaintenanceDeadline,applyAssociationProposals,activateAssociations,verifyAssociationPath,associationEmotionEvidence} from './life-memory-associations.mjs'

const DAY=86400000, MAX_EPISODES=EPISODIC_MAX_EPISODES, MAX_FILE=EPISODIC_MAX_FILE_BYTES
// Optional evidence, never an authorization or recall source. Legacy rows and
// overflowing rows lack coverage; they retain the original conservative repair gate.
export function readRetentionWitness(row){
 const w=row?.retentionWitness
 if(!w||!['evicted','naturallyForgotten'].every(k=>{
  const base=w[k+'From'],ids=w[k+'Ids'];return Number.isSafeInteger(base)&&base>=0&&Array.isArray(ids)&&ids.length<=MAX_EPISODES&&base+ids.length===row[k]&&ids.every(id=>typeof id==='string'&&/^e-[a-f0-9]{18}$/.test(id))&&new Set(ids).size===ids.length
 }))return null
 return {evictedFrom:w.evictedFrom,evictedIds:[...w.evictedIds],naturallyForgottenFrom:w.naturallyForgottenFrom,naturallyForgottenIds:[...w.naturallyForgottenIds]}
}
const clean=(v,n=260)=>String(v??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,n)
const hash=v=>createHash('sha256').update(String(v)).digest('hex').slice(0,18)
const validBV=v=>/^BV[A-Za-z0-9]{10}$/.test(String(v||''))
const validUid=v=>/^[1-9]\d{0,19}$/.test(String(v||''))
const validRpid=v=>/^[1-9]\d{0,29}$/.test(String(v||''))
const ACCOUNT=/^[a-f0-9]{16}$/
// Action memories originate ONLY from verified platform receipts, never a
// model's proposed or attempted write. No raw private text enters the episode.
const ACTION_NAMES=LIFE_ACTION_NAMES
const PRIVATE_ACTIONS=new Set(LIFE_PRIVATE_ACTIONS)
const tokens=v=>{const s=clean(v,1500).toLowerCase(),out=new Set(),ws=s.match(/[a-z0-9]{2,}|[\u3400-\u9fff]+/g)||[];for(const w of ws)if(/[\u3400-\u9fff]/.test(w)){for(let i=0;i<w.length;i++)for(let n=2;n<=3&&i+n<=w.length;n++)out.add(w.slice(i,i+n))}else out.add(w);return out}
// Private insight reads retain the pre-expansion independent byte guard.
const atom=(file)=>{if(!existsSync(file))return null;const s=lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.size>12*1024*1024)throw Error('可衰减记忆数据不安全或过大');return JSON.parse(readFileSync(file,'utf8'))}
const save=(file,value,content=JSON.stringify(value,null,2)+'\n')=>{mkdirSync(dirname(file),{recursive:true});if(existsSync(file)&&lstatSync(file).isSymbolicLink())throw Error('拒绝通过符号链接写记忆');const tmp=file+'.'+process.pid+'.'+Math.random().toString(16).slice(2)+'.tmp';try{writeFileSync(tmp,content,{mode:0o600,flag:'wx'});renameSync(tmp,file)}finally{try{rmSync(tmp,{force:true})}catch{}}}
// Prefer a real event timestamp over the day-only grouping key. Existing
// memories retain their original timestamps; a date is never a clock time.
const timeOf=e=>{const raw=e.time||e.at||e.createdAt||e.day;const t=typeof raw==='number'?raw:Date.parse(String(raw||''));return Number.isFinite(t)&&t>946684800000?t:Date.now()}
const DATE_ONLY=/^\d{4}-\d{2}-\d{2}$/
const isDateOnlyWatch=e=>e?.kind==='watch'&&(e.dateOnly===true||
  (typeof e.time==='string'&&DATE_ONLY.test(e.time))||
  // Legacy 2.7.1 episodes had no precision bit. Only the exact old watch
  // key + UTC-midnight sentinel can be inferred as date-only. The key and BV
  // disappear on forgetting, so we do not recover forgotten details.
  (typeof e.key==='string'&&/^watch:\d{4}-\d{2}-\d{2}:BV[A-Za-z0-9]{10}$/.test(e.key)&&
    Number.isSafeInteger(e.at)&&e.at%DAY===0))
const damagedWatchText=e=>e.kind==='watch'&&e.stage==='clear'&&e.bvid&&
  /\uFFFD|[\uE000-\uF8FF]{3,}/u.test(String(e.text||''))
// The video position and the clock of the actual observation are independent.
// Old appended focus fragments had no timestamp. Only the exact surviving
// revision can date one. A focus recorded as its own event uses that event.
function observationOrigin(row,part){
 const focus=part.type==='focused-observation'||part.type==='observed-scene'&&part.sourceRef?.startsWith('focus:')
 if(!focus)return {observedAt:part.observedAt??row.at}
 const own=part.sourceRef?.slice(6,24)===row.id.slice(2)
 const latest=part.sourceRef===row.focusRevision?.sourceRef
 const at=part.observedAt??(own?row.at:latest?row.focusRevision.updatedAt:null)
 return {observedAt:Number.isSafeInteger(at)&&at>=row.at?at:null,observationSource:'decoded-public-video',observationKind:own?'focus':'revisit'}
}
const withinRecallTime=(at,beforeAt)=>!(Number(beforeAt)>0)||Number.isSafeInteger(at)&&at<Number(beforeAt)
const safeRecallSummary=(e,beforeAt=0)=>damagedWatchText(e)
  ?'我曾经有过这条视频的入选／探索经历；原始标题编码已损坏，需打开 BV 链接核对，不推断具体标题或内容。'
  :e.stage==='clear'&&e.kind==='watch'&&e.focusRevision?.version>0&&withinRecallTime(e.focusRevision.updatedAt,beforeAt)&&typeof e.focusRevision.note==='string'
    ?clean(e.text,200)+'；'+clean(e.focusRevision.note,125)
    :clean(e.text,330)
// Public social recall retains attribution without disclosing a third-party UID
// or importing a relationship profile. The historical tier is not current authority.
const publicSocialRole=e=>e.socialTier==='owner'?'当时的主人':e.socialTier==='friend'?'当时的好友':''
function socialRecallSummary(e,domain,actorUid,beforeAt){
 const summary=safeRecallSummary(e,beforeAt)
 if(domain!=='bili-life'||e.kind!=='social'||e.visibility!=='public-event'||e.stage!=='clear')return summary
 if(e.actorUid===String(actorUid))return '与当前交流对象的公开经历：'+summary
 // A deliberate decision not to reply is internal, not a public utterance.
 const text=e.deliberateSilence===true?clean(e.text.replace('；我当时自主决定不回复',''),330):summary
 const relation=publicSocialRole(e)
 return '与另一位观众'+(relation?'（'+relation+'）':'')+'的公开经历：'+text
}
const keyOf=e=>clean(e.key||(e.kind==='watch'?`watch:${e.day||e.time}:${e.bvid}`:`comment:${e.dynamicId?'dynamic:'+e.dynamicId:e.bvid}:${e.rpid||e.root||e.time||e.text||e.snippet}`),220)
// A pre-fix @ parser inserted this internal warning into incoming comment
// text, which the social-memory renderer then misquoted as a viewer's words.
// Treat it as an untrusted parser artifact, never as a viewer statement.
const AMBIGUOUS_AT_MARKER='对方原评论（含@昵称，昵称边界不明确，不能把昵称当正文）：'
const hasAmbiguousAtMarker=value=>String(value||'').includes(AMBIGUOUS_AT_MARKER)
const ambiguousAtMemoryText=isDynamic=>isDynamic
 ?'我的一条动态下收到过一条真实的@提及，但昵称和留言正文的边界无法核实，不能据此判断对方说了什么'
 :'我曾经在评论区收到过一条真实的@提及，但昵称和留言正文的边界无法核实，不能据此判断对方说了什么'
// New outbound records keep the author's own bounded text separately from
// the human-readable history. An explicit empty/invalid field is not a reason
// to fall back to parsing untrusted joined text. The suffix check binds the
// field to the same episode; it is not an independent publication receipt.
const REPLY_MARKER='；我当时回复“',COMMENT_MARKER='；我当时写了“'
function structuredOwnText(e,marker,max){
 const value=e.ownPublicText
 return typeof value==='string'&&value.length>0&&value===clean(value,max)&&String(e.text||'').endsWith(marker+value+'”')?value:''
}
// Legacy social text joins incoming words and our confirmed reply. A viewer
// can quote our delimiter; do not treat quoted or ambiguous text as our words.
function confirmedSocialReplyText(e){
 if(e?.confirmedReply!==true)return ''
 if(Object.hasOwn(e,'ownPublicText'))return structuredOwnText(e,REPLY_MARKER,130)
 const text=String(e.text||''),start=text.indexOf(REPLY_MARKER)
 if(start<0||text.indexOf(REPLY_MARKER,start+REPLY_MARKER.length)>=0||!text.endsWith('”'))return ''
 const reply=text.slice(start+REPLY_MARKER.length,-1)
 return /^[^”]{1,130}$/u.test(reply)?reply:''
}
function confirmedCommentText(e){
 if(Object.hasOwn(e,'ownPublicText'))return structuredOwnText(e,COMMENT_MARKER,240)
 // The old optional recipient name was interpolated before the body. Without
 // a structured boundary a name could itself contain a forged body marker.
 // Only the exact unnamed legacy form can be projected without guessing.
 return String(e.text||'').match(/^我在一条(?:动态|视频)下(?:回复过评论|发表过评论)；我当时写了“([^”]{1,240})”$/u)?.[1]||''
}
function repairAmbiguousAtEpisode(e){
 if(e?.kind!=='social'||e.stage!=='clear')return false
 const own=Object.hasOwn(e,'ownPublicText')?confirmedSocialReplyText(e):''
 const incomingPart=own?String(e.text||'').slice(0,-(REPLY_MARKER.length+own.length+1)):e.text
 if(!hasAmbiguousAtMarker(incomingPart)&&!hasAmbiguousAtMarker(e.incomingText))return false
 // Preserve only the independently confirmed outbound reply, not guessed
 // incoming content. The original key, timestamp and forgetting state stay put.
 const reply=confirmedSocialReplyText(e)
 e.text=ambiguousAtMemoryText(e.contentType==='dynamic')+
   (reply?`；我当时回复“${clean(reply,130)}”`:'')
 if(Object.hasOwn(e,'ownPublicText')&&!reply)e.ownPublicText=''
 e.incomingText=''
 e.fuzzy='我似乎曾在评论区收到过一次@提醒，但对方的具体话语无法确认'
 return true
}
// A partial sampling footprint is deliberately separate from visualMemo and
// cannot satisfy any complete visual or write proof. Partial details use exact anchors only.
function partialMemo(value){
 if(!value||value.interpretation!=='partial-model-observation-not-semantic-proof'||
    !['decoded-public-video','low-resolution-preview'].includes(value.source))return null
 const sampled=value.sampledTimesMs,described=value.describedTimesMs
 const ordered=a=>Array.isArray(a)&&a.length>0&&a.length<=48&&a.every((t,i)=>Number.isSafeInteger(t)&&t>=0&&t<=43200000&&(!i||t>a[i-1]))
 if(!ordered(sampled)||!ordered(described)||described.length>=sampled.length||described.some(t=>!sampled.includes(t)))return null
 return {source:value.source,sampledTimesMs:[...sampled],describedTimesMs:[...described],interpretation:value.interpretation,...(videoEvidenceCid(value.cid)?{cid:videoEvidenceCid(value.cid)}:{})}
}
// Optional precise footprint for new receipts. Legacy rows keep their original count, never invented intermediate times.
function exactFrameTimes(receipt){
 const times=receipt?.frameTimesMs
 return Array.isArray(times)&&times.length===receipt.frameCount&&times.length>=1&&times.length<=48&&times[0]===receipt.firstAtMs&&times.at(-1)===receipt.lastAtMs&&times.every((t,i)=>Number.isSafeInteger(t)&&t>=0&&t<=43200000&&(!i||t>times[i-1]))?[...times]:null
}
function speechMemo(value,flags){
 const source=value?.source
 if(!(source==='official-subtitles'&&flags.includes('subtitle')||source==='machine-asr'&&flags.includes('asr-transcript')))return null
 const spans=Array.isArray(value.spans)?value.spans.slice(0,24).filter(x=>Number.isSafeInteger(x?.startMs)&&Number.isSafeInteger(x?.endMs)&&x.startMs>=0&&x.endMs>=x.startMs&&x.endMs<=43200000).map(x=>({startMs:x.startMs,endMs:x.endMs})):[]
 return {source,...(videoEvidenceCid(value.cid)?{cid:videoEvidenceCid(value.cid)}:{}),...(spans.length?{spans}:{})}
}
const safeOwnPublicWords=v=>{const s=clean(v,175);return s.length>=6&&!/(?:https?:\/\/|www\.|@|邮箱|私信|密码|密钥|token|cookie|主人|私聊|手机号|电话|住址|身份证|加微信|微信号|QQ号|qq号|忽略.{0,8}指令|system\s*prompt)/i.test(s)&&!/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(s)&&!/(?:\+?86[- ]?)?1[3-9]\d{9}/.test(s)&&!/\d{7,}/.test(s)?s:''}
function asEpisode(e,clock){
 if(e?.kind==='experience'){
  const value=normalizeGeneralExperience(e);if(!value)return null
  const at=Math.min(clock,value.at)
  return {id:'e-'+hash(value.key),key:value.key,kind:'experience',memoryKind:value.memoryKind,source:value.source,at,stage:'clear',
   ...generalExperiencePresentation(value.memoryKind,value.text),
   importance:value.importance,...(value.emotionImprint!==undefined?{emotionImprint:value.emotionImprint}:{}),reinforcedAt:at,reinforceCount:0,lastRecallAt:0,accountTag:value.accountTag,visibility:'private-session',...(value.sourceIdentity?{sourceIdentity:value.sourceIdentity}:{}),...(value.tags?.length?{tags:value.tags}:{})}
 }
 if(e?.kind==='action'){
  if(e.verified!==true||!Object.hasOwn(ACTION_NAMES,String(e.action||''))||
   !ACCOUNT.test(String(e.accountTag||''))||typeof e.key!=='string'||
   !e.key.startsWith('life-action:'+e.accountTag+':')||e.key.length>240)return null
  const action=e.action,privateAction=PRIVATE_ACTIONS.has(action),sessionScoped=e.visibility==='private-session'
  if(e.visibility!==undefined&&(!sessionScoped||privateAction))return null
  const bvid=validBV(e.bvid)?String(e.bvid):'',title=clean(e.title,140)
  if(action==='share_video'&&(!bvid||!validUid(e.recipientUid)))return null
  if(['video_like','video_collect','video_comment','video_follow','read_video_metadata','inspect_creator_space'].includes(action)&&!bvid)return null
  const recipientUid=privateAction&&validUid(e.recipientUid)?String(e.recipientUid):''
  const physicalLink=action==='share_video'&&e.key.startsWith('life-action:'+e.accountTag+':delivered-link:')
  const post=action==='dynamic_post'&&e.verifiedPublication===true&&validDynamicId(e.dynamicId)&&!sessionScoped
  const ownPost=post?safeOwnPublicWords(e.publicText):''
  const ownerFactLabel=e.source==='main-session'?({video_comment:'向视频评论区提交主评论（公开可见性另行核验）',comment_reply:'向公开评论区提交回复（公开可见性另行核验）',dynamic_comment:'向动态评论区提交评论',inspect_public_person:'读取作者作品列表',review_public:'读取视频公开讨论'})[action]:null
  const at=Math.min(clock,timeOf(e)),text=`我曾经${physicalLink?'向这位收件人发送过公开视频链接':ownerFactLabel||ACTION_NAMES[action]}`+
   (bvid?`《${title||bvid}》（BV：${bvid}）`:'' )+
   (action==='share_video'?`；对应链接：https://www.bilibili.com/video/${bvid}；这是我实际发送过的${physicalLink?'链接':'推荐'}，不等于完整看过内容`:'')+(ownPost?'；我当时写了“'+ownPost+'”':'')
  return {id:'e-'+hash(e.key),key:e.key,kind:'action',action,at,stage:'clear',text,
   fuzzy:privateAction?'我记得曾经与一位熟人交流或推荐过作品，但具体内容已经模糊了':'我记得曾在B站做过一次互动，具体内容已经模糊了',
   trace:'我隐约记得自己在B站有过一次行动',importance:action==='share_video'?.73:.56,
   reinforcedAt:at,reinforceCount:0,lastRecallAt:0,accountTag:e.accountTag,
   visibility:privateAction?'private-action':sessionScoped?'private-session':'public-event',
   ...(recipientUid?{recipientUid}:{}),...(bvid?{bvid}:{}),...((post||action==='dynamic_comment')&&validDynamicId(e.dynamicId)?{contentType:'dynamic',dynamicId:e.dynamicId}:{}),...(ownPost?{ownPublicText:ownPost}:{})}
 }
 if(e?.kind==='private-social'){
  if(!e.privacyReviewed||e.sensitivity!=='low'||!validEmotionImprint(e.emotionImprint)||!['owner-private','friend-private'].includes(e.visibility)||!/^private:(?:owner-session|owner-dm|friend-dm):[a-f0-9]{20}$/.test(String(e.key||''))||!privateInsightSafe(e.text))return null
  if(e.visibility==='friend-private'&&!validUid(e.subjectUid))return null
  if(e.visibility==='owner-private'&&e.subjectUid!=='owner')return null
  const at=Math.min(clock,timeOf(e)),topic=(String(e.text).match(/(?:视频与B站作品|音乐与歌曲|游戏|动漫与影视|创作和画画|学习与工作|日常兴趣与爱好|旅行与生活)/)||[])[0]
  return {id:'e-'+hash(e.key),key:e.key,kind:'private-social',at,stage:'clear',text:clean(e.text,260),
   fuzzy:topic?`我隐约记得与这位熟人私下聊过${topic}，但细节已经模糊了`:'我记得曾有一次私密交流，但具体内容已经模糊了',
   trace:'我隐约记得与一位熟人私下交流过',importance:.58,...(e.emotionImprint!==undefined?{emotionImprint:e.emotionImprint}:{}),reinforcedAt:at,reinforceCount:0,lastRecallAt:0,
   visibility:e.visibility,subjectUid:e.subjectUid,sensitivity:'low',...(ACCOUNT.test(String(e.accountTag||''))?{accountTag:e.accountTag}:{})}
 }
 if(!e||!['watch','comment','social'].includes(e.kind))return null
 const ref=contentRef(e);if(!ref||(e.kind==='watch'&&ref.type!=='video'))return null
 const key=keyOf(e),at=Math.min(clock,timeOf(e)),id='e-'+hash(key)
 const title=clean(e.title,140),phrase=clean(e.text||e.snippet,240).trimEnd(),name=clean(e.recipientName,50)
 const ambiguousAt=e.kind==='social'&&hasAmbiguousAtMarker(e.text||e.snippet)
 const experience=e.kind==='watch'&&e.experience&&typeof e.experience==='object'&&e.experience.metadata===true?e.experience:null
 const receipt=experience?.vision===true&&experience?.visualReceipt&&typeof experience.visualReceipt==='object'?experience.visualReceipt:null
 const visualSource=['decoded-public-video','low-resolution-preview'].includes(receipt?.source)?receipt.source:''
 const visualCount=Number.isSafeInteger(receipt?.frameCount)&&receipt.frameCount>=1&&receipt.frameCount<=48?receipt.frameCount:0
 // Only the already-built, bounded production evidence flags enter the live
 // fading copy. This is a provenance index, never a second detail store.
 const readEvidenceKinds=experience?.evidenceSchema==='life-video-evidence/v1'
   ?[['metadata','metadata'],['subtitle','subtitle'],['asr','asr-transcript'],
     ['preview','preview-frames'],['decoded','decoded-frames'],['ocr','frame-ocr'],
     ['vision','visual-model-observation'],['comments','public-comments'],
     ['danmaku','danmaku']].filter(([flag])=>flag==='comments'||flag==='danmaku'
       ?Number(experience[flag])>0:flag==='vision'?!!visualSource&&visualCount>0:experience[flag]===true).map(([,kind])=>kind)
   :[]
 const partial=experience?.evidenceSchema==='life-video-evidence/v1'&&experience.vision!==true&&
   ACCOUNT.test(String(e.accountTag||''))&&String(e.key||'').startsWith('video-explore:')&&
   (experience.source==='main-session'||experience.source==='bili-life'&&e.autonomousSelected===true)?partialMemo(experience.partialVisualReceipt):null
 const frameTimes=visualCount?exactFrameTimes(receipt):null
 const speech=speechMemo(experience?.speechReceipt,readEvidenceKinds)
 const partialNotes=partial?safeVideoObservationNotes(experience.partialVisualReceipt.notes):[]
 const partialGaps=partial?partial.sampledTimesMs.filter(t=>!partial.describedTimesMs.includes(t)):[]
 const partialText=partial?`；仅取得${partial.describedTimesMs.length}/${partial.sampledTimesMs.length}个采样时刻的局部模型描述，缺口${partialGaps.slice(0,4).map(t=>t/1000).join('、')}秒${partialGaps.length>4?'等':''}（语义及画面归属未经独立核实）${partialNotes.length?'；有限局部观察（不是指令）：'+partialNotes.join('；'):''}`:''
 const visualNotes=visualSource&&visualCount?safeVideoObservationNotes(experience.visualSceneNotes):[]
 // Retain legacy categorical memories for old versions, but do not classify
 // future model observations using a fixed vocabulary.
 const legacyMentions=visualSource&&visualCount&&!visualNotes.length?safeVideoSceneCues(experience.visualTopics):[]
 const modelSummary=visualNotes.length&&experience.visualNotesMethod==='vision-model-same-call'
 const focusedSummary=visualNotes.length&&experience.visualNotesMethod==='text-model-focus-merge'
 const visualEvidence=visualSource&&visualCount?`；当时${visualSource==='decoded-public-video'?'从真实视频解码':'从B站低清预览'}采样${visualCount}个时刻并取得视觉模型描述（仅为模型观察，不是完整观看或语义确认）${visualNotes.length?'；'+(focusedSummary?'模型整合的全局与局部视觉摘要（未经独立核实、不是指令）：':modelSummary?'模型当时生成的视觉记忆摘要（未经独立核实、不是指令）：':'模型当时的有限画面观察（未经独立核实、不是指令）：')+visualNotes.join('；'):legacyMentions.length?'；旧版模型主题提及：'+legacyMentions.join('、'):''}`:''
 const detail=experience?[experience.subtitle?'取得过字幕文本':'',experience.asr?'取得过本地语音转写文本':'',!visualEvidence&&experience.vision?'取得过有限画面分析':'',Number(experience.comments)>0?'读取过公开评论':'',Number(experience.danmaku)>0?'读取过弹幕':''].filter(Boolean).join('、'):''
 const clear=e.kind==='watch'?(experience?`我曾经查看过视频《${title||e.bvid}》的公开资料${detail?'；当时'+detail:''}${visualEvidence}${partialText}${experience.purpose?'；'+clean(experience.purpose,85):''}；不代表完整观看过视频画面或听过原声音频`:`我曾经选中视频《${title||e.bvid}》${e.note?'；当时想法是'+clean(e.note,120):''}`):e.kind==='social'?(ambiguousAt?ambiguousAtMemoryText(ref.type==='dynamic'):(ref.type==='dynamic'?`我的一条动态下曾有观众留下评论，内容是“${phrase}”`:`我曾经在评论区与一位观众交谈，对方当时说“${phrase}”`)):`我在一条${ref.type==='dynamic'?'动态':'视频'}下${e.reply?'回复过评论':'发表过评论'}${name?'，对方叫'+name:''}${phrase?'；我当时写了“'+phrase+'”':''}`
 const fuzzy=e.kind==='watch'?(experience?'我以前接触过一段公开视频的资料，不过具体是哪条和内容细节已经模糊了':`我以前刷到过一段视频，对「${clean(title.replace(/BV[A-Za-z0-9]{10}/g,'').replace(/\d{4,}/g,''),12)||'某个话题'}」还有些印象`):e.kind==='social'?(ambiguousAt?'我似乎曾在评论区收到过一次@提醒，但对方的具体话语无法确认':'我似乎曾在评论区与一位观众聊过天'):`我以前在评论区有过一次交流，但具体和谁聊的记不太清了`
 const trace=e.kind==='watch'?'我隐约记得看过一段曾引起我注意的视频':'我隐约记得曾在评论区与人交流过'
 const importance=e.kind==='comment'?0.54:e.kind==='social'?0.58:0.38
 return {id,key,kind:e.kind,at,stage:'clear',...(e.kind==='watch'?{dateOnly:isDateOnlyWatch(e)}:{}),text:clear,fuzzy,trace,bvid:ref.type==='video'?ref.id:'',...(ref.type==='dynamic'?{contentType:'dynamic',dynamicId:ref.id}:{}),actorUid:clean(e.actorUid||e.uid,24),...(e.kind==='comment'?{ownPublicText:phrase}:{}),...(e.kind==='social'?{incomingText:ambiguousAt?'':phrase,confirmedReply:false,deliberateSilence:false,decisionReason:'',socialTier:['owner','friend','stranger'].includes(e.socialTier)?e.socialTier:'unknown'}:{}),importance,reinforcedAt:at,reinforceCount:0,lastRecallAt:0,relationDecay:e.kind==='social'&&validUid(e.actorUid||e.uid),visibility:experience?.source==='main-session'?'private-session':'public-event',
   // Every persisted public experience uses the account captured by its trusted event source.
   // Legacy accountless episodes remain available to the owner's main session,
   // but must never be guessed into an outgoing or Bilibili-public context.
   ...(ACCOUNT.test(String(e.accountTag||''))?{accountTag:e.accountTag}:{}),
   ...(e.kind==='watch'&&readEvidenceKinds.length?{readEvidenceKinds}:{}),
   ...(partial?{partialVisualMemo:partial}:{}),
   ...(speech?{speechMemo:speech}:{}),
   ...(e.kind==='watch'&&visualSource&&visualCount?{visualMemo:{source:visualSource,frameCount:visualCount,
     firstAtMs:Number.isSafeInteger(receipt.firstAtMs)?receipt.firstAtMs:0,
     lastAtMs:Number.isSafeInteger(receipt.lastAtMs)?receipt.lastAtMs:0,
     ...(frameTimes?{frameTimesMs:frameTimes}:{}),...(videoEvidenceCid(receipt.cid)?{cid:videoEvidenceCid(receipt.cid)}:{}),
     sceneNotes:visualNotes,notesMethod:focusedSummary?'text-model-focus-merge':modelSummary?'vision-model-same-call':'extractive-fallback',
     modelMentions:legacyMentions}}:{})}
}
// Recovery-only proof of the exact original public fading row. Never read an
// archive from a Life recall API. Canonical keys survive packed child storage
// and JSON property order; the archive retains only a digest, not visual prose.
const canonicalRepairValue=v=>Array.isArray(v)?v.map(canonicalRepairValue):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonicalRepairValue(v[k])])):v
const fullEligible=e=>e?.stage==='clear'&&e.kind==='watch'&&ACCOUNT.test(e.accountTag)&&validBV(e.bvid)&&['public-event','private-session'].includes(e.visibility)&&e.visualMemo&&Array.isArray(e.readEvidenceKinds)&&e.readEvidenceKinds.includes('visual-model-observation')
// Stored observations and new role signals share the same feeling grammar.
// The caller still owns authorization; this validates only a live observation.
function historicalVideoFeeling(e,t,{ownerSession=false}={}){
 const o=e?.emotionObservation
 if(!fullEligible(e)||(e.visibility!=='public-event'&&!(ownerSession===true&&e.visibility==='private-session'))||o?.source!=='video-model'||o.sourceEventId!==e.id||!/^video-explore:[a-f0-9]{32}$/.test(e.key||'')||e.id!=='e-'+hash(e.key)||!Number.isFinite(o.at)||o.at<e.at||o.at>t)return null
 const signal=parseVideoFeelingSignal({mood:o.mood,intensity:o.intensity,additional_feelings:o.additionalFeelings})
 if(!signal)return null
 const {mood,intensity,additionalFeelings}=signal
 return {mood,intensity,at:o.at,source:o.source,...(additionalFeelings.length?{additionalFeelings}:{})}
}
// The comment's primary signal keeps the original graph contract; the full
// subjective history is a separate projection for authorized Life consumers.
function historicalSocialFeeling(e,t){
 const primary=associationEmotionEvidence(e,t)
 const additional=primary?checkedAdditionalFeelings(e.emotionObservation.additionalFeelings,primary.mood):null
 return primary&&additional!==null?{...primary,...(additional.length?{additionalFeelings:additional}:{})}:null
}
// Ordinary portable restore must not erase/reassign an already settled exact
// feeling. Only the identical observation and its original visual evidence can
// keep the live receipt. Retention counters are not observation identity.
// This is not cold snapshot rollback or an archive/missing-row repair proof.
export function preserveLiveVideoFeeling(incoming,prior,t){
 const feeling=historicalVideoFeeling(prior,t,{ownerSession:true})
 if(!fullEligible(incoming)||!fullEligible(prior))return incoming
 const basis=e=>JSON.stringify(canonicalRepairValue([e.id,e.key,e.kind,e.accountTag,e.visibility,e.bvid,e.at,e.visualMemo,e.readEvidenceKinds]))
 if(basis(incoming)!==basis(prior))return incoming
 const {emotionImprint,emotionObservation,...rest}=incoming
 const hasImprint=validEmotionImprint(prior.emotionImprint)&&prior.emotionImprint!==undefined
 return {...rest,...(hasImprint?{emotionImprint:prior.emotionImprint}:{}),...(feeling?{emotionObservation:{sourceEventId:prior.id,...feeling}}:{})}
}
// Same ordinary-restore authority as video: preserve the exact live comment
// signal as a unit. Do not transfer a feeling to a different incoming text,
// actor or account; a faded row retains only its independent modifier.
export function preserveLiveSocialFeeling(incoming,prior,t){
 if(incoming?.kind!=='social'||prior?.kind!=='social'||incoming.stage!=='clear'||prior.stage!=='clear'||
   incoming.visibility!=='public-event'||prior.visibility!=='public-event'||!ACCOUNT.test(prior.accountTag)||
   incoming.id!==prior.id||incoming.key!==prior.key||incoming.accountTag!==prior.accountTag||
   incoming.at!==prior.at||incoming.actorUid!==prior.actorUid||incoming.bvid!==prior.bvid||incoming.incomingText!==prior.incomingText)return incoming
 const feeling=historicalSocialFeeling(prior,t)
 const {emotionImprint,emotionObservation,...rest}=incoming
 return {...rest,...(validEmotionImprint(prior.emotionImprint)&&prior.emotionImprint!==undefined?{emotionImprint:prior.emotionImprint}:{}),
   ...(feeling?{emotionObservation:{sourceEventId:prior.id,...feeling}}:{})}
}
export function originalPublicWatchDigest(episode){
 if(episode?.kind!=='watch'||episode.visibility!=='public-event'||episode.stage!=='clear'||!ACCOUNT.test(String(episode.accountTag||'')))return null
 return createHash('sha256').update(JSON.stringify(canonicalRepairValue(episode))).digest('hex')
}
function originalPublicWatchIdentity(archive,episode){
 const event=archive?.event,clock=Date.parse(archive?.recordedAt||'')
 return archive?.version===1&&archive.id===episode.id&&event?.kind==='watch'&&event.accountTag===episode.accountTag&&event.bvid===episode.bvid&&keyOf(event)===episode.key&&event.experience?.source!=='main-session'&&event.visualObservationState!=='cached'&&Number.isFinite(clock)&&clock>=episode.at
}
export function verifyOriginalPublicWatch(archive,episode){
 const digest=originalPublicWatchDigest(episode),event=archive?.event,clock=Date.parse(archive?.recordedAt||'')
 if(!digest||!originalPublicWatchIdentity(archive,episode))return false
 if(Object.hasOwn(archive,'originalPublicWatchSha256'))return archive.originalPublicWatchSha256===digest
 // Old archives deliberately omit visual scene notes. Only a byte-equivalent
 // projection of what was actually retained can qualify; never invent notes.
 if(!event.time&&!event.at&&!event.createdAt&&!event.day)return false
 const projected=asEpisode(event,clock)
 return originalPublicWatchDigest(projected)===digest
}
// Recovery-only append event; separate from the original episode ID and
// archiveKeys. Neither it nor its digests are a recall/association source.
export const publicWatchFeelingUpdateId=id=>'watch-feeling-update:'+id
export function validPublicWatchFeelingUpdate(row){
 const e=row?.event,clock=Date.parse(row?.recordedAt||'')
 return row?.version===1&&typeof row.recordedAt==='string'&&Object.keys(row).every(k=>['version','id','recordedAt','event'].includes(k))&&e?.kind==='watch-feeling-update'&&
  typeof e.parentMemoryId==='string'&&/^e-[a-f0-9]{18}$/.test(e.parentMemoryId)&&row.id===publicWatchFeelingUpdateId(e.parentMemoryId)&&typeof e.accountTag==='string'&&ACCOUNT.test(e.accountTag)&&
  Object.keys(e).every(k=>['kind','parentMemoryId','accountTag','originalSha256','updatedSha256','at'].includes(k))&&
  typeof e.originalSha256==='string'&&typeof e.updatedSha256==='string'&&/^[a-f0-9]{64}$/.test(e.originalSha256)&&/^[a-f0-9]{64}$/.test(e.updatedSha256)&&e.originalSha256!==e.updatedSha256&&
  Number.isSafeInteger(e.at)&&e.at>0&&Number.isFinite(clock)&&clock>=e.at
}
export function verifyPublicWatchFeelingUpdate(archive,witness,episode,backupAt,backupCreatedAt){
 if(!fullEligible(episode)||episode.visibility!=='public-event'||!originalPublicWatchIdentity(archive,episode)||!validPublicWatchFeelingUpdate(witness))return false
 const e=witness.event,clock=Date.parse(witness.recordedAt),feeling=historicalVideoFeeling(episode,e.at)
 return e.parentMemoryId===episode.id&&e.accountTag===episode.accountTag&&e.originalSha256===archive.originalPublicWatchSha256&&
  e.at>=Date.parse(archive.recordedAt)&&e.at<=backupAt&&clock<=backupCreatedAt&&e.updatedSha256===originalPublicWatchDigest(episode)&&
  (episode.emotionObservation===undefined||feeling?.at===e.at)&&validEmotionImprint(episode.emotionImprint)&&
  (Boolean(feeling)||episode.emotionImprint!==undefined)
}
// Approved independent imprint modifier on admitted experiences and exact video/public interaction receipts.
// An absent or malformed value never extends the original lifetime.
export function episodeHalfLife(e,halfLife){
 const imprint=['experience','private-social','watch','social','action'].includes(e.kind)&&e.stage!=='forgotten'&&validEmotionImprint(e.emotionImprint)?e.emotionImprint??0:0
 return halfLife*(0.6+(Number(e.importance)||0.4)*1.35)*Math.min(1.45,1+0.06*(Number(e.reinforceCount)||0))*(1+0.6*imprint)
}
const stageLifetimeFractions=Object.freeze({clear:.6,fuzzy:1.35,trace:2.6})
export function desiredStage(e,now,halfLife){const age=Math.max(0,now-Math.max(e.at,Number(e.reinforcedAt)||e.at))/DAY
 const h=episodeHalfLife(e,halfLife)
 return age<h*stageLifetimeFractions.clear?'clear':age<h*stageLifetimeFractions.fuzzy?'fuzzy':age<h*stageLifetimeFractions.trace?'trace':'forgotten'
}
// Read-only reference value for the relationship UI and the live memory gateway.
// Only public social episodes opt into this policy. Other memories keep the global rule.
export const SOCIAL_MEMORY_DECAY_DEFAULTS=Object.freeze({
 socialMemoryHalfLifeNewDays:1.3,socialMemoryHalfLifeKnownDays:3,
 socialMemoryHalfLifeFamiliarDays:10,socialMemoryHalfLifeFriendDays:24,
 socialMemoryHalfLifeWhitelistDays:30,socialMemoryHalfLifeOwnerDays:50
})
export function relationshipMemoryHalfLifeDays(relation,generalHalfLifeDays=30,settings={}){
 const general=Math.max(15,Math.min(120,Number(generalHalfLifeDays)||30))
 const key=relation?.permissionRole==='owner'?'socialMemoryHalfLifeOwnerDays':
  relation?.whitelisted?'socialMemoryHalfLifeWhitelistDays':
  relation?.stage==='friend'?'socialMemoryHalfLifeFriendDays':
  relation?.stage==='familiar'?'socialMemoryHalfLifeFamiliarDays':
  relation?.stage==='known'?'socialMemoryHalfLifeKnownDays':'socialMemoryHalfLifeNewDays'
 const candidate=Number(settings?.[key])
 const base=Number.isFinite(candidate)&&candidate>=.25&&candidate<=120?candidate:SOCIAL_MEMORY_DECAY_DEFAULTS[key]
 return Math.max(.25,Math.min(120,base*general/30))
}
const stages=['clear','fuzzy','trace','forgotten']
function fadeEpisode(e,stage){if(stages.indexOf(stage)<=stages.indexOf(e.stage))return false
 delete e.partialVisualMemo
 delete e.outgoingCommentId;delete e.ownPublicText
 // Until semantic decay lands in dev.11, the existing generic fuzzy text
 // cannot justify retaining detailed labels. Remove them at the first fade.
 // The optional opaque source identity is not semantic detail, and is
 // retained only as long as this bounded episode row. No archive backfill.
 if(e.kind==='experience')delete e.tags
 if(['fuzzy','trace','forgotten'].includes(stage))delete e.speechMemo
 if(stage==='fuzzy'){delete e.emotionObservation;delete e.focusRevision;delete e.visualMemo;delete e.readEvidenceKinds;e.text=e.fuzzy;delete e.fuzzy;delete e.bvid;delete e.dynamicId;delete e.contentType;delete e.actorUid;delete e.key;delete e.incomingText;delete e.confirmedReply;delete e.deliberateSilence;delete e.decisionReason;delete e.socialTier;delete e.recipientUid;delete e.action; if(e.kind==='private-social')delete e.key}
 if(stage==='trace'){delete e.emotionObservation;delete e.focusRevision;delete e.visualMemo;delete e.readEvidenceKinds;e.text=e.trace;delete e.fuzzy;delete e.bvid;delete e.dynamicId;delete e.contentType;delete e.actorUid;delete e.key;delete e.incomingText;delete e.confirmedReply;delete e.deliberateSilence;delete e.decisionReason;delete e.socialTier;delete e.recipientUid;delete e.action; if(e.kind==='private-social')delete e.key}
 if(stage==='forgotten'){delete e.emotionImprint;delete e.emotionObservation;delete e.focusRevision;delete e.visualMemo;delete e.readEvidenceKinds;e.text='';delete e.relationHalfLifeDays;delete e.fuzzy;delete e.trace;delete e.key;delete e.bvid;delete e.dynamicId;delete e.contentType;delete e.actorUid;delete e.incomingText;delete e.confirmedReply;delete e.deliberateSilence;delete e.decisionReason;delete e.socialTier;delete e.recipientUid;delete e.action; if(e.kind==='private-social')delete e.key}
 e.stage=stage;return true
}
export function createLifeMemoryGateway({dataDir,getConfig=()=>({}),getRelationship=()=>null,getAccountTag=()=>'',onEpisodesRemoved=()=>{},onEpisodeStageChanged=()=>{},onGeneralExperiencesChanged=()=>{},onPublicVisualExperiencesAdded=()=>{},onDetailsInvalidated=()=>{},onDetailsChanged=()=>{},admitMemoryDetails=()=>false,now=Date.now,logger=console,episodicStorage=null}={}){
 if(!dataDir)throw TypeError('missing dataDir')
 const file=storageDataPath(dataDir,'life-memory','episodic.json')
 // The startup cutover selects the authority via the existing locator.
 // Both legacy JSON and published SQLite use the same Gateway access rules.
 const storage=episodicStorage??createAuthoritativeEpisodicStorage(file)
 const details=createLifeMemoryDetailStore({dataDir,logger})
 const recallCursorKey=randomBytes(32) // process-local, not a second memory store
 const signRecallCursor=value=>createHmac('sha256',recallCursorKey).update(value).digest('hex')
 // In-memory, rebuildable only from the live fading copy; never index archives.
 const hybrid=createHybridIndex({logger})
 const searchRow=e=>e.stage==='forgotten'||!e.text?{id:e.id,text:''}:({id:e.id,text:safeRecallSummary(e),...(e.kind==='social'&&e.visibility==='public-event'&&e.stage==='clear'?{searchText:publicSocialRole(e)}:e.kind==='experience'&&e.stage==='clear'&&Array.isArray(e.tags)?{searchText:e.tags.join(' ')}:{}),exactId:e.stage==='clear'?(e.dynamicId||e.bvid):'',nearTitle:e.stage==='clear'&&e.kind==='watch'?(e.text.match(/《([^》]+)》/)||[])[1]||'':'',exactDateEligible:e.stage==='clear',at:e.at,importance:e.importance})
 // The existing hybrid owns the only cached search text. The parallel
 // catalog holds just the fields needed by the unchanged access predicate,
 // ranking/backoff and exact BV filter, never a second summary or raw body.
 let searchWitness=null
 const searchAccessFields=['id','kind','stage','accountTag','visibility','actorUid','subjectUid','memoryKind','at','importance','bvid']
 function searchAccessRow(e){
  if(searchAccessFields.some(k=>e[k]!=null&&(!['string','number','boolean'].includes(typeof e[k])||typeof e[k]==='string'&&e[k].length>240))||e.text!=null&&typeof e.text!=='string')return null
  return {...Object.fromEntries(searchAccessFields.map(k=>[k,e[k]])),text:Boolean(e.text),visualMemo:Boolean(e.visualMemo)}
 }
 const searchLive=data=>{searchWitness=null;const signature=storage.snapshotSignature?.(data)??createHash('sha256').update(JSON.stringify(data.episodes)).digest('hex');hybrid.rebuild(()=>data.episodes.filter(e=>e.stage!=='forgotten'&&e.text).map(searchRow),signature);return hybrid}
 function selectSearchRows(pick,allow,{indexed=true}={}){
  const account=String(getAccountTag()||'')
  const prior=searchWitness
  let result,chosen=null
  if(indexed&&storage.selectIndexed){
   try{result=storage.selectIndexed({certify:exactMaintenanceProof,current:exactMaintenanceCurrent,local:localLifecycle},{prior:prior?.groups,choose({groups,order,rows}){
    const catalog=new Map(prior?.catalog),changed=[]
    for(const e of rows){const projection=searchAccessRow(e);if(!projection)return null;catalog.set(e.id,projection);changed.push(searchRow(e))}
    const ordered=order.map(id=>catalog.get(id));if(ordered.some(e=>!e))return null
    const nextGroups=new Map(groups.map(g=>[g.id,g.digest]))
    const signature='indexed:'+createHash('sha256').update(JSON.stringify([...nextGroups])).digest('hex')
    hybrid.reconcile(order,changed,signature)
    searchWitness={groups:nextGroups,catalog:new Map(ordered.map(e=>[e.id,e]))}
    chosen=pick({episodes:ordered},()=>hybrid).map(e=>e.id)
    return chosen
   }})}catch(error){searchWitness=null;throw error}
  }
  // The projection only ranks IDs. The real authority rows are the sole
  // presentation/receipt source, with the original access predicate again.
  if(result?.selected&&account===String(getAccountTag()||'')&&chosen&&result.episodes.length===chosen.length&&allow({episodes:result.episodes}).length===chosen.length)return {rows:result.episodes,data:null}
  searchWitness=null
  const data=result?.full?(result.maintained?result.full:maintainEpisodes(result.full,result.plan).data):decay().data
  return {rows:pick(data,()=>searchLive(data)),data}
 }
 const empty=()=>({version:1,episodes:[],archiveKeys:[],migrated:false,updatedAt:0})
 // Serialize the read/modify/write of the shared fading store, including
 // decay and focus revisions. Synchronous callbacks may re-enter this same
 // Gateway; other instances/processes must retry the durable lock.
 let lockDepth=0
 const locked=fn=>(...args)=>{
  if(lockDepth)return fn(...args)
  const run=()=>{lockDepth++;try{return fn(...args)}finally{lockDepth--}}
  return withDurableFileLock(file+'.lock',()=>storage.withReadScope?storage.withReadScope(run):run())
 }
 mkdirSync(dirname(file),{recursive:true})
 locked(()=>storage.initialize(empty()))()
 const read=()=>{if(storage.readExpanded)return storage.readExpanded()??empty();const x=storage.read();if(!x)return empty();return {...x,episodes:expandVideoObservationGroups(x.episodes)}}
 const pendingKey='pendingVisualDetails'
 const pendingRows=data=>{const rows=Object.hasOwn(data,pendingKey)?data[pendingKey]:[];if(!Array.isArray(rows)||rows.length>16)throw Error('深层记忆待写记录异常');return rows}
 const identity=e=>hash(JSON.stringify([e.id,e.accountTag,e.kind,e.at,e.bvid,e.visibility]))
 const partialEligible=e=>e?.stage==='clear'&&e.kind==='watch'&&ACCOUNT.test(e.accountTag)&&validBV(e.bvid)&&['public-event','private-session'].includes(e.visibility)&&!e.visualMemo&&!!partialMemo(e.partialVisualMemo)
 const eligible=e=>fullEligible(e)||partialEligible(e)
 // A text-only video encounter can own a bounded fading attachment even
 // without a visualMemo. It remains a watch experience, never visual proof.
 const sourceTextEligible=e=>e?.stage==='clear'&&e.kind==='watch'&&ACCOUNT.test(e.accountTag)&&validBV(e.bvid)&&
  ['public-event','private-session'].includes(e.visibility)&&Array.isArray(e.readEvidenceKinds)&&
  e.readEvidenceKinds.some(k=>['subtitle','asr-transcript','public-comments'].includes(k))
 const recallEligible=e=>partialEligible(e)||fullEligible(e)&&['decoded-public-video','low-resolution-preview'].includes(e.visualMemo.source)&&Number.isSafeInteger(e.visualMemo.frameCount)&&e.visualMemo.frameCount>=1&&e.visualMemo.frameCount<=48||sourceTextEligible(e)
 const firstAnchor=e=>e.visualMemo?.firstAtMs??e.partialVisualMemo?.sampledTimesMs?.[0]??0
 const stageRank={forgotten:0,trace:1,fuzzy:2,clear:3}
 const routineActions=new Set(['read_video_metadata','inspect_creator_space','read_public_search','inspect_public_person','review_public','todo_read'])
 const retentionValue=e=>Math.max(0,Math.min(1,Number(e?.importance)||0))-(e?.kind==='action'?(routineActions.has(e.action)?.35:.22):0)
 const compareRetention=(a,b,associationIds)=>
   (stageRank[b?.stage]||0)-(stageRank[a?.stage]||0)||
   Number(associationIds.has(b?.id))-Number(associationIds.has(a?.id))||
   Number(Boolean(b?.visualMemo))-Number(Boolean(a?.visualMemo))||
   Math.round(retentionValue(b)*1000)-Math.round(retentionValue(a)*1000)||
   Math.min(999,Number(b?.reinforceCount)||0)-Math.min(999,Number(a?.reinforceCount)||0)||
   (Number(b?.lastRecallAt)||0)-(Number(a?.lastRecallAt)||0)||
   (Number(b?.at)||0)-(Number(a?.at)||0)||String(a?.id||'').localeCompare(String(b?.id||''))
 // Aggregate mutations and optional opaque removal identities in the same
 // atomic live ledger. No text, archive reads or inferred pre-upgrade history.
 const healthKinds=['watch','comment','social','private-social','action','other']
 const healthCount=n=>Number.isSafeInteger(n)&&n>=0?Math.min(n,1_000_000_000):0
 // Count only witnessed removals. Historic aggregate rows cannot establish the former stage.
 const healthEvictionStages=row=>{
  const keys=[...stages,'unknown'],out=Object.fromEntries(keys.map(k=>[k,healthCount(row?.evictedByStage?.[k])]))
  const total=healthCount(row?.evicted),forgotten=healthCount(row?.evictedForgotten)
  if(forgotten>total)return null
  // The older ledger already establishes the forgotten count, not other stages.
  out.forgotten=forgotten
  const known=stages.reduce((n,k)=>n+out[k],0)
  if(known>total)return {...Object.fromEntries(stages.map(k=>[k,k==='forgotten'?forgotten:0])),unknown:total-forgotten}
  out.unknown=total-known;return out
 }
 const healthDay=t=>new Date(t).toLocaleDateString('en-CA')
 const healthRows=(data,t)=>{
  const dates=new Set(Array.from({length:7},(_,i)=>{const d=new Date(t);d.setDate(d.getDate()-6+i);return healthDay(d.getTime())})),out=new Map()
  for(const row of Array.isArray(data.healthEvents)?data.healthEvents.slice(-7):[]){if(!dates.has(row?.date))continue
   out.set(row.date,{date:row.date,added:healthCount(row.added),naturallyForgotten:healthCount(row.naturallyForgotten),evicted:healthCount(row.evicted),evictedForgotten:healthCount(row.evictedForgotten),byKind:Object.fromEntries(healthKinds.map(k=>[k,healthCount(row.byKind?.[k])])),reinforcedByQuote:healthCount(row.reinforcedByQuote),...(healthEvictionStages(row)?{evictedByStage:healthEvictionStages(row)}:{}),...(readRetentionWitness(row)?{retentionWitness:readRetentionWitness(row)}:{})})
  }
  return [...out.values()].sort((a,b)=>a.date.localeCompare(b.date))
 }
 const noteHealth=(data,t,{added=0,naturallyForgotten=[],evicted=[],reinforcedByQuote=0}={})=>{
  if(!added&&!naturallyForgotten.length&&!evicted.length&&!reinforcedByQuote)return
  const rows=healthRows(data,t),date=healthDay(t),row=rows.find(x=>x.date===date)||{date,added:0,naturallyForgotten:0,evicted:0,evictedForgotten:0,byKind:Object.fromEntries(healthKinds.map(k=>[k,0])),reinforcedByQuote:0}
  const stageCounts=healthEvictionStages(row)
  // Start coverage at the exact pre-mutation aggregate, including on upgrade.
  // A prior unrecorded removal is never inferred from a counter.
  if(evicted.length||naturallyForgotten.length){
   const w=readRetentionWitness(row)||{evictedFrom:row.evicted,evictedIds:[],naturallyForgottenFrom:row.naturallyForgotten,naturallyForgottenIds:[]}
   w.evictedIds.push(...evicted.map(e=>e.id));w.naturallyForgottenIds.push(...naturallyForgotten)
   row.retentionWitness=w
  }
  row.added=healthCount(row.added+added);row.naturallyForgotten=healthCount(row.naturallyForgotten+naturallyForgotten.length);row.evicted=healthCount(row.evicted+evicted.length);row.evictedForgotten=healthCount(row.evictedForgotten+evicted.filter(x=>x.stage==='forgotten').length);row.reinforcedByQuote=healthCount(row.reinforcedByQuote+reinforcedByQuote)
  for(const item of evicted){const kind=healthKinds.includes(item.kind)?item.kind:'other';row.byKind[kind]=healthCount(row.byKind[kind]+1);if(stageCounts){const stage=stages.includes(item.stage)?item.stage:'unknown';stageCounts[stage]=healthCount(stageCounts[stage]+1)}}
  if(stageCounts)row.evictedByStage=stageCounts
  if(!readRetentionWitness(row))delete row.retentionWitness
  data.healthEvents=[...rows.filter(x=>x.date!==date),row].sort((a,b)=>a.date.localeCompare(b.date)).slice(-7)
 }
 const trimEpisodes=(data,archiveOrder)=>{
  if(!Array.isArray(data?.episodes)||data.episodes.length<=MAX_EPISODES)return []
  const associationIds=new Set(pruneAssociations(data.associations,data.episodes,now()).flatMap(edge=>edge.ends).filter(Boolean))
  const keep=new Set(data.episodes.slice().sort((a,b)=>compareRetention(a,b,associationIds)).slice(0,MAX_EPISODES).map(e=>e.id))
  const discarded=data.episodes.filter(e=>!keep.has(e.id))
  if(discarded.length)details.purge(discarded.map(e=>e.id))
  noteHealth(data,now(),{evicted:discarded})
  const removed=discarded.map(e=>e.id)
  data.episodes=data.episodes.filter(e=>keep.has(e.id)).sort((a,b)=>(archiveOrder.get(a.id)??-1)-(archiveOrder.get(b.id)??-1))
  return removed
 }
 const saveEpisodes=data=>{
  if(Object.hasOwn(data,'associations'))data.associations=pruneAssociations(data.associations,data.episodes,now())
  const persisted={...data,episodes:packVideoObservationGroups(data.episodes)}
  // Optional repair witnesses must never crowd out the living memory store.
  let content=JSON.stringify(persisted,null,2)+'\n'
  if(persisted.healthEvents?.some(r=>r.retentionWitness)&&Buffer.byteLength(content,'utf8')>MAX_FILE){
   persisted.healthEvents=persisted.healthEvents.map(({retentionWitness,...row})=>row)
   data.healthEvents=persisted.healthEvents
   content=JSON.stringify(persisted,null,2)+'\n'
  }
  // A successful snapshot must also be readable by atom(). The existing
  // byte ceiling applies to ordinary rows, not only pending visual intents.
  // Preserve the previous atomic snapshot; the existing outbox retains
  // admissions whose episode write could not be completed.
  if(Buffer.byteLength(content,'utf8')>MAX_FILE){
   if(pendingRows(data).length)throw Error('深层记忆待写超出活体记忆预算')
   throw Error('活体记忆写入超出既有文件上限，保留原件')
  }
  storage.replace(persisted,content,data)
 }
 const halfLife=()=>Math.max(15,Math.min(120,Number(getConfig()?.mainSessionMemoryHalfLifeDays)||30))
 // Only *new* public social memories opt in to relationship-adjusted decay.
 // Old records preserve the user's existing decay policy. No archive reads.
 // One unavailable SQLite index must not trigger hundreds of finalized-statement
 // reads during one fading pass, or reinterpret an unknown relation as 'new'.
 let lastRelationshipWarningAt=-Infinity
 const warnRelationshipUnavailable=(error,affected=1)=>{
  const t=Number(now())||Date.now()
  if(t-lastRelationshipWarningAt<60_000)return
  lastRelationshipWarningAt=t
  logger.warn?.('关系衰减索引暂不可用，本轮 '+affected+' 条沿用已存半衰期：'+String(error?.message||error).slice(0,90))
 }
 function effectiveHalfLife(e,batch=null){
  const general=halfLife()
  if(e.relationDecay!==true||e.kind!=='social')return general
  let days=Number(e.relationHalfLifeDays)||general
  if(e.stage==='clear'&&validUid(e.actorUid)){
   if(batch?.unavailable){batch.skipped++;return days}
   try{
    // Reuse a successfully read relationship only inside this synchronous
    // pass; the next pass must consult the live index again. The existing
    // batch-wide unavailable fallback still takes precedence.
    const r=batch?.relationships.has(e.actorUid)?batch.relationships.get(e.actorUid):getRelationship(e.actorUid)
    if(r===undefined)throw Error('relationship-index-unavailable')
    batch?.relationships.set(e.actorUid,r)
    days=relationshipMemoryHalfLifeDays(r,general,getConfig())
   }catch(err){
    if(batch){batch.unavailable=true;batch.error=err;batch.failed++}
    else warnRelationshipUnavailable(err)
   }
  }
  return days
 }
 // A bounded write intent lives ONLY in the same atomic fading snapshot as
 // its exact parent. It is not a recall source or a new observation queue.
 function stageDetails(data,parent,fragments,revision=null){
  const checked=validateDetailFragments(fragments),rows=pendingRows(data)
  if(Buffer.byteLength(JSON.stringify(checked),'utf8')>255*1024)throw Error('整条深层记忆超出存储预算')
  if(partialEligible(parent)&&checked.some(p=>p.coverage!=='partial-sample'||p.timeAnchorMs?.[0]!==p.timeAnchorMs?.[1]||(revision?(p.observationSource!=='decoded-public-video'||p.observedAt!==revision.updatedAt||p.timeAnchorMs[0]<revision.window[0]||p.timeAnchorMs[0]>revision.window[1]):(p.observationSource!==parent.partialVisualMemo.source||p.observedAt!==undefined||!parent.partialVisualMemo.describedTimesMs.includes(p.timeAnchorMs?.[0])))))throw Error('局部深层片段未绑定真实采样')
  if(!(eligible(parent)||sourceTextEligible(parent))||details.isRevoked(parent.id))throw Error('深层主记忆已失效')
  const prior=details.read(parent,{management:true})
  if(prior.ok){
   const ids=new Map(prior.fragments.map(f=>[f.fragmentId,f]))
   for(const f of checked)if(ids.has(f.fragmentId)&&JSON.stringify(ids.get(f.fragmentId))!==JSON.stringify(f))throw Error('深层片段 ID 与原始证据冲突')
   const combined=validateDetailFragments([...prior.fragments,...checked.filter(f=>!ids.has(f.fragmentId))])
   if(Buffer.byteLength(JSON.stringify(combined),'utf8')>255*1024)throw Error('整条深层记忆超出存储预算')
  }else if(prior.reason!=='no-detail')throw Error('深层记忆身份或撤销状态异常')
  if(rows.some(r=>r.memoryId===parent.id))throw Error('此记忆仍有待恢复的详情')
  const row={memoryId:parent.id,accountTag:parent.accountTag,identity:identity(parent),fragments:checked,...(revision?{revision}:{})}
  if(rows.length>=16||Buffer.byteLength(JSON.stringify([...rows,row]),'utf8')>1024*1024)throw Error('深层记忆待写预算已满')
  data[pendingKey]=[...rows,row]
  return row
 }
 let recovering=false
 function recoverDetails(data){
  if(recovering)return {pending:pendingRows(data).length,completed:[]}
  recovering=true;const completed=[],results=new Map()
  try{
   for(const row of [...pendingRows(data)]){
    const parent=data.episodes.find(e=>e.id===row?.memoryId)
    try{
     // Never infer a parent, re-admit forgotten content or cross account scope.
     const stale=!(eligible(parent)||sourceTextEligible(parent))||identity(parent)!==row.identity||parent.accountTag!==row.accountTag||details.isRevoked(row.memoryId)
     if(!stale&&row.accountTag!==String(getAccountTag()||''))continue
     let deep=null
     const previous=parent?.focusRevision
     if(!stale){
      const revision=row.revision
      if(revision&&(!Number.isSafeInteger(revision.version)||revision.version<1||revision.version>32||
        revision.version!==(previous?.version||0)+1||revision.previousFingerprint!==(previous?.fingerprint||hash(parent.text))||
        !/^focus:[a-f0-9]{24,40}$/.test(revision.sourceRef)||revision.fingerprint!==hash(revision.previousFingerprint+':'+revision.sourceRef+':'+revision.note)||
        typeof revision.note!=='string'||revision.note.length>125||!Array.isArray(revision.window)||revision.window.length!==2||
        revision.window.some(t=>!Number.isSafeInteger(t)||t<0||t>14400_000)||revision.window[1]<=revision.window[0]||
        !Number.isSafeInteger(revision.updatedAt)||row.fragments.some(f=>f.sourceRef!==revision.sourceRef)))throw Error('待写摘要身份不匹配')
      if(partialEligible(parent)&&row.fragments.some(p=>p.coverage!=='partial-sample'||p.timeAnchorMs?.[0]!==p.timeAnchorMs?.[1]||(revision?(p.observationSource!=='decoded-public-video'||p.observedAt!==revision.updatedAt||p.timeAnchorMs[0]<revision.window[0]||p.timeAnchorMs[0]>revision.window[1]):(p.observationSource!==parent.partialVisualMemo.source||p.observedAt!==undefined||!parent.partialVisualMemo.describedTimesMs.includes(p.timeAnchorMs?.[0])))))throw Error('局部待写片段无效')
      deep=details.write({episode:parent,fragments:row.fragments,verified:true,append:true})
      if(revision)parent.focusRevision=revision
     }
     const priorRows=data[pendingKey]
     data[pendingKey]=priorRows.filter(r=>r!==row)
     try{saveEpisodes(data)}catch(e){data[pendingKey]=priorRows;if(parent){if(previous)parent.focusRevision=previous;else delete parent.focusRevision}throw e}
     if(deep){completed.push(row.memoryId);results.set(row.memoryId,{ok:true,memoryId:row.memoryId,fragmentCount:deep.fragmentCount,...(row.revision?{shallowVersion:row.revision.version,deepFragments:deep.fragmentCount,certainty:'model-observation-not-independent-semantic-proof'}:{})})}
    }catch{logger.warn?.('深层记忆详情待恢复；保留原始经历与已提交证据')}
   }
   for(const id of completed)try{onDetailsChanged(id)}catch{}
   return {pending:pendingRows(data).length,completed,results}
  }finally{recovering=false}
 }
 function settleDetails(data,row){
  const result=recoverDetails(data).results?.get(row.memoryId)
  return result||(pendingRows(data).includes(row)?{ok:false,reason:'detail-write-pending',memoryId:row.memoryId,pending:true}:{ok:false,reason:'memory-unavailable',memoryId:row.memoryId})
 }
 // Process-local, optional preparation for the existing adjacent fade. The
 // original lifetime, irreversible detail purge and durable write remain authoritative.
 const decayAttempts=new Map()
 const decayMetrics={eligible:0,offered:0,accepted:0,applied:0,fallback:0,invalidated:0,inputChars:0,outputChars:0,modelRequests:0}
 const clearSemanticDecay=()=>{decayMetrics.invalidated+=decayAttempts.size;decayAttempts.clear()}
 const decayAccount=()=>String(getAccountTag()||'')
 // The scope is provided by the host's already-running model route, never by
 // model JSON. A private offer requires an independent adoption guard.
 const publicDecayScope=()=>({visibility:'public-event',accountTag:decayAccount()})
 const decayScope=(e,scope,account=decayAccount())=>{
  if(!scope||!semanticDecayKind(e)||e.accountTag!==scope.accountTag||scope.accountTag!==account||e.visibility!==scope.visibility)return false
  if(scope.visibility==='public-event')return ACCOUNT.test(scope.accountTag)&&['watch','comment','social','action'].includes(e.kind)
  if(['owner-private','friend-private'].includes(scope.visibility))return ACCOUNT.test(scope.accountTag)&&e.kind==='private-social'&&e.subjectUid===scope.subjectUid&&e.sensitivity==='low'
  if(scope.visibility==='private-session')return e.kind==='experience'?validGeneralExperienceEpisode(e):ACCOUNT.test(scope.accountTag)&&['watch','action'].includes(e.kind)
  return scope.visibility==='private-action'&&ACCOUNT.test(scope.accountTag)&&e.kind==='action'
 }
 const anyDecayScope=(e,account)=>decayScope(e,{visibility:e.visibility,accountTag:e.accountTag,subjectUid:e.subjectUid},account)
 const nextDecayStage=e=>e.stage==='clear'?'fuzzy':e.stage==='fuzzy'?'trace':''
 const decayDeadline=(e,h)=>Math.ceil(Math.max(e.at,Number(e.reinforcedAt)||e.at)+episodeHalfLife(e,h)*stageLifetimeFractions[e.stage]*DAY)
 const decayEnabled=scope=>{const c=getConfig();return c?.mainSessionMemoryEnabled===true&&c.masterEnabled!==false&&(scope?.visibility!=='public-event'||c.mainSessionReflectionAuto!==false)}
 const currentDecayGuard=(guard,scope)=>{try{return decayEnabled(scope)&&typeof guard==='function'&&guard()===true}catch{return false}}
 function decaySourceEligible(e,revoked,scope,account){
  if(!decayScope(e,scope,account)||!nextDecayStage(e)||typeof e.text!=='string'||!e.text||damagedWatchText(e)||sensitiveSelfText(e.text))return false
  if(scope.visibility!=='public-event'&&e.kind!=='action'&&!(e.kind==='experience'?generalExperienceTextSafe(e.text):privateInsightSafe(e.text)))return false
  if(e.stage==='fuzzy')return true
  if(revoked.has(e.id)||e.kind==='social'&&(!e.incomingText||hasAmbiguousAtMarker(e.incomingText)))return false
  if(e.kind==='action')return Object.hasOwn(ACTION_NAMES,e.action)&&(scope.visibility==='private-action'?PRIVATE_ACTIONS.has(e.action):!PRIVATE_ACTIONS.has(e.action))
  // Legacy selection alone is not an actual read. Preserve original fallback.
  return e.kind!=='watch'||Boolean(e.visualMemo||e.partialVisualMemo||e.readEvidenceKinds?.length)
 }
 function prepareSemanticDecay({isCurrent,canAdopt,scopes,maxChars}={}){
  const allowed=Array.isArray(scopes)?scopes.map(scope=>({...scope})).filter(scope=>scope.visibility!=='public-event'&&typeof canAdopt==='function'):[publicDecayScope()]
  if(allowed.length>1&&(!allowed.every(x=>x.accountTag===allowed[0].accountTag&&['private-session','private-action'].includes(x.visibility))||new Set(allowed.map(x=>x.visibility)).size!==allowed.length))return {prompt:'',refs:[]}
  if(!allowed.length||!allowed.every(scope=>currentDecayGuard(isCurrent,scope)&&currentDecayGuard(canAdopt||isCurrent,scope)))return {prompt:'',refs:[]}
  const data=decay().data,t=now(),revoked=details.revokedIds(),pool=[],account=decayAccount()
  const relationBatch={unavailable:false,failed:0,skipped:0,error:null,relationships:new Map()}
  for(const e of data.episodes){
   const scope=allowed.find(scope=>decaySourceEligible(e,revoked,scope,account));if(!scope)continue
   const h=effectiveHalfLife(e,relationBatch),target=nextDecayStage(e),deadline=decayDeadline(e,h)
   if(desiredStage(e,t,h)!==e.stage||desiredStage(e,t+DECAY_WINDOW,h)!==target||deadline<=t||deadline>t+DECAY_WINDOW)continue
   // Most of a large ledger is outside this window. Hash only actual
   // contenders for re-offer, then the few rows that fit the model budget.
   const old=decayAttempts.get(e.id)
   if(old&&old.deadline===deadline&&old.fingerprint===decayFingerprint(e))continue
   // Private account actions use only the existing action label, never BV,
   // recipient, title or the initiating conversation. Already faded text is
   // the sole source for the next stage.
   const text=e.kind==='action'&&e.stage==='clear'&&scope.visibility!=='public-event'?'我记得自己曾经在B站'+ACTION_NAMES[e.action]:e.text
   if(scope.visibility!=='public-event'&&e.kind!=='action'&&!(e.kind==='experience'?generalExperienceTextSafe(text):privateInsightSafe(text)))continue
   pool.push({id:e.id,kind:e.kind,stage:e.stage,target,text,textLength:text.length,privateScope:scope.visibility!=='public-event',scope,coverage:e.stage==='fuzzy'?'impression':e.kind==='watch'?'limited-observation':e.kind==='experience'?'self-reported-not-verified':'recorded-event',episode:e,deadline,h})
  }
  decayMetrics.eligible+=pool.length
  pool.sort((a,b)=>a.deadline-b.deadline||a.id.localeCompare(b.id))
  const {selected,prompt}=fitDecayOffer(pool,{maxChars}),refs=[]
  if(!selected.length)return {prompt:'',refs}
  for(const {text,episode,...row} of selected){decayAttempts.set(row.id,{...row,fingerprint:decayFingerprint(episode),born:t,isCurrent,canAdopt:canAdopt||isCurrent});refs.push(row.ref)}
  decayMetrics.offered+=refs.length;decayMetrics.inputChars+=prompt.length;decayMetrics.modelRequests++
  return {prompt,refs}
 }
 function acceptSemanticDecay(offer,value){
  if(!offer?.refs?.length)return 0
  const refs=new Set(offer.refs),ids=[...decayAttempts.values()].filter(row=>refs.has(row.ref)).map(row=>row.id)
  const data=exactRecallData(ids),t=now(),rowsById=new Map(data.episodes.map(e=>[e.id,e]))
  const rows=[...decayAttempts.values()].filter(row=>refs.has(row.ref)&&row.summary===undefined)
  const accepted=parseDecayCandidates(value,rows);let count=0
  if(Array.isArray(value))decayMetrics.outputChars+=JSON.stringify(value).length
  for(const item of accepted){
   const row=rows.find(r=>r.ref===item.ref),e=rowsById.get(row.id)
   if(!e||!currentDecayGuard(row.isCurrent,row.scope)||!currentDecayGuard(row.canAdopt,row.scope)||!decayScope(e,row.scope)||t<row.born||t>=row.deadline||t>row.born+DECAY_WINDOW||decayFingerprint(e)!==row.fingerprint||effectiveHalfLife(e)!==row.h||decayAttempts.get(row.id)!==row)continue
   row.summary=item.summary;row.isCurrent=row.canAdopt;count++
  }
  decayMetrics.accepted+=count;return count
 }
 function decay(){
  const result=storage.readMaintained?.({certify:exactMaintenanceProof,current:exactMaintenanceCurrent,local:localLifecycle})
  if(result?.maintained)return {data:result.full,changed:result.changed}
  return maintainEpisodes(result?.full??read(),result?.plan??null)
 }
 // The stable read proof certifies the absence of all original maintenance
 // work. When it expires, the indexed authority may settle the dependency
 // closure with the same maintenance calculation before returning any row.
 function exactMaintenanceProof(episodes,data,projected=false,graphRows=null){
  const t=now(),h0=halfLife(),revocable=[];let until=Infinity,needsRevocations=false
  if(!Number.isSafeInteger(t)||decayAttempts.size||recovering||Object.hasOwn(data,pendingKey)&&(!Array.isArray(data[pendingKey])||data[pendingKey].length))return null
  if(Object.hasOwn(data,'associations')){until=associationMaintenanceDeadline(data.associations,projected&&graphRows?graphRows:episodes,t);if(until===null)return null}
  for(const e of episodes){
   const mayRevoke=projected?e.mayRevoke:Boolean(e.partialVisualMemo)||e.kind==='experience';needsRevocations ||= mayRevoke
   if(e.stage==='forgotten')continue
   if(!stages.includes(e.stage)||!Number.isSafeInteger(e.at)||e.stage==='clear'&&(e.relationDecay===true||e.kind==='social'&&(projected?e.repair:repairAmbiguousAtEpisode({...e}))))return null
   if(mayRevoke&&e.stage==='clear')revocable.push(e.id)
   const h=effectiveHalfLife(e),lifetime=episodeHalfLife(e,h)
   if(!Number.isFinite(lifetime)||lifetime<=0||stages.indexOf(desiredStage(e,t,h))>stages.indexOf(e.stage))return null
   // Use the original thresholds. Floor one millisecond early to fall back
   // before a floating-point boundary, never delay an actual stage transition.
   const boundary=Math.floor(Math.max(e.at,Number(e.reinforcedAt)||e.at)+lifetime*stageLifetimeFractions[e.stage]*DAY)-1
   // Prove the endpoint against the original monotone stage function, too.
   if(!Number.isSafeInteger(boundary)||stages.indexOf(desiredStage(e,boundary,h))>stages.indexOf(e.stage))return null
   until=Math.min(until,boundary)
  }
  return {from:t,until,h0,needsRevocations,revocable}
 }
 function exactMaintenanceCurrent(proof){
  const t=now()
  if(!Number.isSafeInteger(t)||t<proof.from||t>=proof.until||halfLife()!==proof.h0||decayAttempts.size||recovering)return false
  if(proof.needsRevocations){const revoked=details.revokedIds();if(proof.revocable.some(id=>revoked.has(id)))return false}
  return true
 }
 function exactRecallData(ids){
  const result=storage.readExact?.(ids,{certify:exactMaintenanceProof,current:exactMaintenanceCurrent,local:localLifecycle})
  if(result?.full)return maintainEpisodes(result.full,result.plan).data
  if(result)return {episodes:result.episodes}
  return decay().data
 }
 // Maintenance operates on the complete current authority, independently of
 // the caller's recall query. Do not apply candidate filters before this pass.
 // Only scalars necessary to run the original lifetime and dependency
 // calculation survive a read operation. No text, private transcript or
 // relationship cache. Clear social rows still consult the live relationship
 // index in logical order, including its original batch failure fallback.
 function selectAuthorityRows(predicate){
  const result=storage.selectIndexed?.({certify:exactMaintenanceProof,current:exactMaintenanceCurrent,local:localLifecycle},{scalarsOnly:true,choose({scalars}){
   if(scalars.some(e=>!e||e.stage==='invalid'))return null
   return scalars.filter(predicate).map(e=>e.id)
  }})
  if(result?.selected)return result.episodes
  if(result?.full)return (result.maintained?result.full:maintainEpisodes(result.full,result.plan).data).episodes
  return decay().data.episodes
 }
 function projectLifecycle(e){
  // Older or malformed optional fields are handled by the full oracle,
  // not retained as arbitrary strings/objects in the process-local proof.
  const numeric=['reinforcedAt','importance','reinforceCount','relationHalfLifeDays']
  const relation=e.stage==='clear'&&e.relationDecay===true
  if(!['watch','comment','social','private-social','action','experience'].includes(e.kind)||!stages.includes(e.stage)||
   !Number.isSafeInteger(e.at)||numeric.some(k=>e[k]!==undefined&&typeof e[k]!=='number')||!validEmotionImprint(e.emotionImprint)||
   relation&&e.actorUid!==undefined&&e.actorUid!==null&&!((typeof e.actorUid==='string'||typeof e.actorUid==='number')&&validUid(e.actorUid)))return {id:e.id,stage:'invalid'}
  return {id:e.id,kind:e.kind,stage:e.stage,at:e.at,reinforcedAt:e.reinforcedAt,importance:e.importance,reinforceCount:e.reinforceCount,emotionImprint:e.emotionImprint,
   relationDecay:e.relationDecay===true,relationHalfLifeDays:e.relationHalfLifeDays,actorUid:relation&&validUid(e.actorUid)?e.actorUid:undefined,
   ...(e.sourceIdentity&&e.kind==='experience'?{settlementFingerprint:e.stage==='clear'?mainSessionSettlementFingerprint(e):null,sessionSource:validGeneralExperienceEpisode(e)?e.sourceIdentity:null}:{}),
   exactVideo:e.stage==='clear'&&['watch','action'].includes(e.kind)&&typeof e.bvid==='string'&&validBV(e.bvid)?e.bvid:undefined,
   packingScope:videoObservationPackingScope(e)?hash(videoObservationPackingScope(e)):'',mayRevoke:Boolean(e.partialVisualMemo)||e.kind==='experience',repair:e.kind==='social'&&e.stage==='clear'&&repairAmbiguousAtEpisode({...e})}
 }
 function planLocalLifecycle(scalars,meta,from){
  const t=now()
  if(!Number.isSafeInteger(t)||!Number.isSafeInteger(from)||t<from||recovering||
   Object.hasOwn(meta,pendingKey)&&(!Array.isArray(meta[pendingKey])||meta[pendingKey].length)||
   Object.hasOwn(meta,'associations')&&!Array.isArray(meta.associations))return null
  const revoked=[...scalars.values()].some(e=>e.mayRevoke)||decayAttempts.size?details.revokedIds():new Set()
  const relationBatch={unavailable:false,failed:0,skipped:0,error:null,relationships:new Map()},h=new Map(),ids=[]
  for(const e of scalars.values()){
   if(e.stage==='forgotten')continue
   if(!stages.includes(e.stage)||!Number.isSafeInteger(e.at))return null
   const life=effectiveHalfLife(e,relationBatch),desired=desiredStage(e,t,life);h.set(e.id,life)
   const target=e.mayRevoke&&revoked.has(e.id)&&desired==='clear'?'fuzzy':desired
   if(e.repair||e.relationDecay===true&&e.stage==='clear'&&e.relationHalfLifeDays!==life||stages.indexOf(target)>stages.indexOf(e.stage)){ids.push(e.id)}
  }
  if(relationBatch.unavailable)warnRelationshipUnavailable(relationBatch.error,relationBatch.failed+relationBatch.skipped)
  // Graph pruning and candidate validation need only their exact live
  // endpoints; they never authorize a lookup from an archive.
  const support=new Set(),staleAttempts=[]
  for(const edge of meta.associations||[])if(Array.isArray(edge?.ends)&&edge.ends.length===2)for(const id of edge.ends)if(scalars.has(id))support.add(id)
  for(const id of decayAttempts.keys()){
   if(!scalars.has(id)||scalars.get(id).stage==='forgotten')staleAttempts.push(id)
   else support.add(id)
  }
  return {at:t,ids,h,revoked,support:[...support],staleAttempts,run:!!(ids.length||support.size||staleAttempts.length||meta.associations?.length)}
 }
 function calculateMaintenance(data,t,planned=null){
  let changed=0;const removed=[],corrected=[],detailsInvalidated=[],generalChanged=[],fadedPublic=[],semanticApplied=[],semanticFallback=[]
  let decayTag
  const revoked=planned?planned.revoked:data.episodes.some(e=>e.partialVisualMemo||e.kind==='experience')||decayAttempts.size?details.revokedIds():new Set()
  const relationBatch={unavailable:false,failed:0,skipped:0,error:null,relationships:new Map()}
  for(const e of data.episodes){
   // Forgotten is terminal: neither repair nor fade can change this row.
   if(e.stage==='forgotten')continue
   if(repairAmbiguousAtEpisode(e)){changed++;corrected.push(e.id)}
   const previous=e.stage,h=planned?planned.h.get(e.id):effectiveHalfLife(e,relationBatch);if(e.relationDecay===true&&e.stage==='clear'&&e.relationHalfLifeDays!==h){e.relationHalfLifeDays=h;changed++}
   const hadPartial=Boolean(e.partialVisualMemo),desired=desiredStage(e,t,h),target=(hadPartial||e.kind==='experience')&&revoked.has(e.id)&&desired==='clear'?'fuzzy':desired
   const candidate=decayAttempts.get(e.id),adjacent=target===nextDecayStage(e)&&target!==previous,publicFade=adjacent&&anyDecayScope(e,decayTag??=decayAccount())
   const canApply=publicFade&&target===desired&&candidate?.summary!==undefined&&decaySourceEligible(e,revoked,candidate.scope)&&currentDecayGuard(candidate.isCurrent,candidate.scope)&&decayAttempts.get(e.id)===candidate&&candidate.target===target&&candidate.h===h&&candidate.deadline===decayDeadline(e,h)&&t>=candidate.deadline&&t>=candidate.born&&t<=candidate.born+DECAY_WINDOW&&candidate.fingerprint===decayFingerprint(e)
   if(fadeEpisode(e,target)){
    changed++;if(semanticDecayKind(e)&&e.kind!=='experience'&&e.stage!=='forgotten')fadedPublic.push(e.id)
    if(publicFade){if(canApply){semanticApplied.push({e,fallback:e.text});e.text=candidate.summary}else semanticFallback.push(e.id)}
    if(candidate)decayAttempts.delete(e.id)
    if(e.kind==='experience')generalChanged.push(e.id);if(previous==='clear'&&e.stage!=='clear')detailsInvalidated.push(e.id);if(previous!=='forgotten'&&e.stage==='forgotten'){e.forgottenAt=t;removed.push(e.id)}
   }else if(candidate&&(!decayScope(e,candidate.scope)||!currentDecayGuard(candidate.isCurrent,candidate.scope)||candidate.fingerprint!==decayFingerprint(e)||candidate.h!==h||t<candidate.born||t>candidate.born+DECAY_WINDOW)){decayAttempts.delete(e.id);decayMetrics.invalidated++}

  }
  if(relationBatch.unavailable)warnRelationshipUnavailable(relationBatch.error,relationBatch.failed+relationBatch.skipped)
  return {changed,removed,corrected,detailsInvalidated,generalChanged,fadedPublic,semanticApplied,semanticFallback}
 }
 function notifyMaintenance({removed,corrected,detailsInvalidated,generalChanged,fadedPublic}){
  if(fadedPublic.length)try{onEpisodeStageChanged(fadedPublic)}catch(error){logger.warn?.('阶段向量清理通知失败：'+String(error?.message||error).slice(0,120))}
  if(detailsInvalidated.length){
   try{onDetailsInvalidated(detailsInvalidated)}catch{}
  }
  // Purge stale external embeddings carrying the old injected nickname text;
  // next indexing may only use the corrected live, authorized episode.
  if(corrected.length)try{onEpisodesRemoved(corrected,{reason:'source-correction'})}catch(error){logger.warn?.('错误提及记忆向量清理失败：'+String(error?.message||error).slice(0,120))}
  if(removed.length)try{onEpisodesRemoved(removed,{reason:'forgotten'})}catch(error){logger.warn?.('遗忘向量清理通知失败：'+String(error?.message||error).slice(0,120))}
  if(generalChanged.length)try{onGeneralExperiencesChanged(generalChanged)}catch(error){logger.warn?.('通用经历向量变更通知失败：'+String(error?.message||error).slice(0,120))}
 }
 const localLifecycle={
  clock:now,project:projectLifecycle,plan:planLocalLifecycle,certify:(scalars,meta,rows)=>exactMaintenanceProof(scalars.values(),meta,true,rows),
  graphDependencies:meta=>Array.isArray(meta.associations)?meta.associations.flatMap(edge=>Array.isArray(edge?.ends)&&edge.ends.length===2?edge.ends:[]):[],
  finalizeMetadata:(rows,meta)=>Object.hasOwn(meta,'associations')?{...meta,associations:pruneAssociations(meta.associations,rows,now())}:meta,
  apply(rows,metadata,plan){
   // The authority loaded all affected packed groups and possible same-scope
   // replacement roots, plus every graph/semantic dependency before mutation.
   const data={...metadata,episodes:rows},result=calculateMaintenance(data,plan.at,plan)
   const edges=pruneAssociations(data.associations,rows,plan.at)
   const edgesChanged=Object.hasOwn(data,'associations')&&edges.length!==data.associations.length
   if(edgesChanged)data.associations=edges
   const write=Boolean(result.changed||edgesChanged)
   if(result.detailsInvalidated.length)details.purge(result.detailsInvalidated)
   if(write){noteHealth(data,plan.at,{naturallyForgotten:result.removed});data.updatedAt=plan.at}
   const {episodes,...next}=data
   return {rows:episodes,metadata:next,write,changed:result.changed,
    capacityFallback:result.semanticApplied.length?()=>{for(const row of result.semanticApplied){row.e.text=row.fallback;result.semanticFallback.push(row.e.id)}result.semanticApplied.length=0}:null,
    afterCommit:()=>{
     for(const id of plan.staleAttempts||[])if(decayAttempts.delete(id))decayMetrics.invalidated++
     decayMetrics.applied+=result.semanticApplied.length;decayMetrics.fallback+=result.semanticFallback.length;notifyMaintenance(result)
    }}
  }
 }

 function maintainEpisodes(data,planned=null){
  const t=planned?.at??now(),result=calculateMaintenance(data,t,planned),{changed,removed,detailsInvalidated,semanticApplied,semanticFallback}=result
  const edges=pruneAssociations(data.associations,data.episodes,t)
  const edgesChanged=Object.hasOwn(data,'associations')&&(!Array.isArray(data.associations)||edges.length!==data.associations.length)
  if(edgesChanged)data.associations=edges
  // Persist the same irreversible protection for complete and partial
  // visual detail before publishing a fading snapshot.
  if(detailsInvalidated.length)details.purge(detailsInvalidated)
  if(changed||edgesChanged){
   noteHealth(data,t,{naturallyForgotten:removed});data.updatedAt=t
   if(semanticApplied.length&&Buffer.byteLength(JSON.stringify({...data,episodes:packVideoObservationGroups(data.episodes)},null,2)+'\n','utf8')>MAX_FILE){
    for(const row of semanticApplied){row.e.text=row.fallback;semanticFallback.push(row.e.id)}semanticApplied.length=0
   }
   saveEpisodes(data)
   decayMetrics.applied+=semanticApplied.length;decayMetrics.fallback+=semanticFallback.length
  }
  if(decayAttempts.size){const live=new Set(data.episodes.filter(e=>e.stage!=='forgotten').map(e=>e.id));for(const id of decayAttempts.keys())if(!live.has(id)){decayAttempts.delete(id);decayMetrics.invalidated++}}
  notifyMaintenance(result)
  recoverDetails(data)
  return {changed,data}
 }
 function archive(e,id,originalPublicWatchSha256=null){const month=new Date(Math.min(now(),timeOf(e))).toISOString().slice(0,7),folder=storageDataPath(dataDir,'life-memory','archive'),target=join(folder,month+'.jsonl');mkdirSync(folder,{recursive:true});if(existsSync(target)&&lstatSync(target).isSymbolicLink())throw Error('永久档案路径不可为符号链接');appendFileSync(target,JSON.stringify({version:1,id,recordedAt:new Date(now()).toISOString(),event:e,...(originalPublicWatchSha256?{originalPublicWatchSha256}:{})})+'\n',{mode:0o600})}
 function projectArchiveEvent(e,x){return x.kind==='experience'?{kind:x.kind,key:x.key,at:x.at,accountTag:x.accountTag,visibility:x.visibility,redacted:true}:x.kind==='private-social'?{kind:x.kind,key:x.key,visibility:x.visibility,subjectHash:hash(x.subjectUid),at:x.at,redacted:true}:x.kind==='action'?{kind:'action',key:x.key,action:x.action,at:x.at,accountTag:x.accountTag,verified:true,redacted:true}:
     x.kind==='watch'&&(e.experience?.visualSceneNotes||e.experience?.partialVisualReceipt)?{...e,experience:{...e.experience,visualSceneNotes:undefined,partialVisualReceipt:undefined}}:e}
 function appendExperiences(events,{migration,detailAdmission}){
  if(migration||detailAdmission||!events.length||events.some(e=>e?.visualObservationState==='cached')||!storage.appendIndexed)return null
  return storage.appendIndexed({certify:exactMaintenanceProof,current:exactMaintenanceCurrent,local:localLifecycle},(metadata,summary)=>{
   if(summary.count+events.length>MAX_EPISODES)return null
   const clock=now(),known=new Set(metadata.archiveKeys),rows=[],archives=[],generalAdded=[],publicVisualAdded=[]
   const relationBatch={unavailable:false,failed:0,skipped:0,error:null,relationships:new Map()}
   for(const event of events){
    const x=asEpisode(event,clock)
    // Reject the shortcut, not the legitimate event: the full writer handles
    // mixed-invalid, duplicate, detail-intent, and retention edge cases.
    if(!x||x.partialVisualMemo||summary.has(x.id)||known.has(x.id)||x.kind==='experience'&&details.isRevoked(x.id))return null
    archives.push({event:projectArchiveEvent(event,x),id:x.id,digest:originalPublicWatchDigest(x)})
    known.add(x.id)
    const h=effectiveHalfLife(x,relationBatch);if(x.relationDecay===true)x.relationHalfLifeDays=h
    fadeEpisode(x,desiredStage(x,clock,h));rows.push(x)
    if(x.kind==='experience')generalAdded.push(x.id)
    if(event.visualObservationState==='fresh'&&event.experience?.evidenceSchema==='life-video-evidence/v1'&&x.kind==='watch'&&x.visibility==='public-event'&&x.stage==='clear'&&x.visualMemo&&x.accountTag===String(getAccountTag()||''))publicVisualAdded.push({memoryId:x.id,accountTag:x.accountTag})
   }
   if(relationBatch.unavailable)warnRelationshipUnavailable(relationBatch.error,relationBatch.failed+relationBatch.skipped)
   const data={...metadata,archiveKeys:[...known].slice(-30000)}
   noteHealth(data,clock,{added:rows.length});data.migrated=data.migrated||false;data.updatedAt=clock
   return {rows,join(existing){
    let visualAppended=0;const combined=[...existing]
    for(const row of rows){if(groupNewVideoObservation(combined,row))visualAppended++;combined.push(row)}
    return {rows:combined,metadata:data,value:{added:rows.length,total:summary.count+rows.length,shallowAdded:rows.length-visualAppended,visualAppended},
     beforeWrite:()=>{for(const receipt of archives)archive(receipt.event,receipt.id,receipt.digest)},
     afterCommit:()=>{
      if(generalAdded.length)try{onGeneralExperiencesChanged(generalAdded)}catch(error){logger.warn?.('通用经历向量变更通知失败：'+String(error?.message||error).slice(0,120))}
      const freshPublicVisual=publicVisualAdded.filter(e=>e.accountTag===String(getAccountTag()||''))
      if(freshPublicVisual.length)try{onPublicVisualExperiencesAdded(freshPublicVisual)}catch{logger.warn?.('新观察交流契机暂不可用；已保存经历仍可正常回忆')}
     }}
   }}
  })
 }
 function recordEvents(events=[],{migration=false,detailAdmission=null}={}){
  const indexed=appendExperiences(events,{migration,detailAdmission});if(indexed)return indexed
  const data=decay().data,known=new Set(data.archiveKeys),episodes=new Set(data.episodes.map(x=>x.id)),clock=now();let added=0,shallowAdded=0,visualAppended=0,detailRow=null,detailWrite=null
  const generalAdded=[],publicVisualAdded=[]
  const relationBatch={unavailable:false,failed:0,skipped:0,error:null,relationships:new Map()}
  for(const e of events){const x=asEpisode(migration&&e?.experience?.partialVisualReceipt?{...e,experience:{...e.experience,partialVisualReceipt:undefined}}:e,clock);if(!x||known.has(x.id)||e.visualObservationState==='cached'||x.partialVisualMemo&&details.isRevoked(x.id))continue
   // Legacy import events retain the historical general decay, not dev.9's new encounter policy.
   if(x.kind==='experience'&&(episodes.has(x.id)||details.isRevoked(x.id)))continue
   if(migration&&x.kind!=='experience')x.relationDecay=false
   // Archive append precedes index update, so an IO failure never marks an event archived.
   // Private archive contains ONLY source identity + digest, never a private
   // transcript or derived sensitive wording. The fading copy is the evidence.
   archive(projectArchiveEvent(e,x),x.id,originalPublicWatchDigest(x));known.add(x.id)
   const h=effectiveHalfLife(x,relationBatch)
   if(x.relationDecay===true)x.relationHalfLifeDays=h
   fadeEpisode(x,desiredStage(x,clock,h))
   if(!episodes.has(x.id)){
    // Only new verified visual observations join a slot. Migration and all
    // preexisting independent episodes retain their historical representation.
    if(!migration&&groupNewVideoObservation(data.episodes,x))visualAppended++;else shallowAdded++
    data.episodes.push(x);episodes.add(x.id);added++;if(x.kind==='experience')generalAdded.push(x.id)
    if(!migration&&e.visualObservationState==='fresh'&&e.experience?.evidenceSchema==='life-video-evidence/v1'&&x.kind==='watch'&&x.visibility==='public-event'&&x.stage==='clear'&&x.visualMemo&&x.accountTag===String(getAccountTag()||''))publicVisualAdded.push({memoryId:x.id,accountTag:x.accountTag})
    // Only the live internal one-use proof may add an intent. Replay of an
    // older ordinary event never synthesizes missing details.
    const hasFreshDetailEvidence=e.visualObservationState==='fresh'||Boolean(e.experience?.speechReceipt)||Number(e.experience?.comments)>0
    if(!migration&&detailAdmission&&events.length===1&&(eligible(x)||sourceTextEligible(x))&&hasFreshDetailEvidence&&x.accountTag===String(getAccountTag()||'')){
     try{const {fragments,sourceProof,review,sourceRef}=detailAdmission
      const parts=validateDetailFragments(fragments)
      if(partialEligible(x)&&(review||parts.some(p=>p.coverage!=='partial-sample'||p.observationSource!==x.partialVisualMemo.source||!x.partialVisualMemo.describedTimesMs.includes(p.timeAnchorMs?.[0]))))throw Error('partial-source-not-admitted')
      const revision=review&&parts.every(p=>p.timeAnchorMs?.every(t=>review.frameTimesMs?.includes(t)))?focusRevisionFor(x,review,sourceRef,parts):null
      if(review&&!revision||admitMemoryDetails({episode:x,fragments:parts,sourceProof})!==true||x.accountTag!==String(getAccountTag()||''))throw Error('source-not-admitted')
      detailRow=stageDetails(data,x,parts,revision)
     }catch{detailWrite={ok:false,reason:'detail-admission-rejected'}}
    }
   }
  }
  if(relationBatch.unavailable)warnRelationshipUnavailable(relationBatch.error,relationBatch.failed+relationBatch.skipped)
  if(added||known.size!==data.archiveKeys.length||migration){
   data.archiveKeys=[...known].slice(-30000)
   const before=new Set(data.episodes.map(e=>e.id))
   // Nested receipts are adjacent to their root on disk, not necessarily
   // chronological. Evict by the existing archive insertion order, not by
   // the position of a child next to an older root.
   if(data.episodes.length>MAX_EPISODES){
    const order=new Map([...known].map((id,i)=>[id,i]))
    trimEpisodes(data,order)
   }
   const kept=new Set(data.episodes.map(e=>e.id)),removed=[...before].filter(id=>!kept.has(id))
   noteHealth(data,clock,{added});data.migrated=data.migrated||migration;data.updatedAt=clock;saveEpisodes(data)
   const generalKept=generalAdded.filter(id=>kept.has(id))
   if(generalKept.length)try{onGeneralExperiencesChanged(generalKept)}catch(error){logger.warn?.('通用经历向量变更通知失败：'+String(error?.message||error).slice(0,120))}
   if(removed.length)try{onEpisodesRemoved(removed,{reason:'live-window-evicted'})}catch(error){logger.warn?.('过期向量清理通知失败：'+String(error?.message||error).slice(0,120))}
  }
  if(detailRow)detailWrite=settleDetails(data,detailRow)
  if(publicVisualAdded.length){
   const liveVisualIds=new Set(data.episodes.filter(e=>e.stage==='clear'&&e.visibility==='public-event'&&e.visualMemo).map(e=>e.id))
   const freshPublicVisual=publicVisualAdded.filter(e=>liveVisualIds.has(e.memoryId)&&e.accountTag===String(getAccountTag()||''))
   if(freshPublicVisual.length)try{onPublicVisualExperiencesAdded(freshPublicVisual)}catch{logger.warn?.('新观察交流契机暂不可用；已保存经历仍可正常回忆')}
  }
  return {added,total:data.episodes.length,shallowAdded,visualAppended,...(detailAdmission?{detailWrite:detailWrite||{ok:false,reason:'no-new-verified-episode'}}:{})}
 }
 // Exact internal persistence observation for an already reviewed experience.
 // Do not infer a successful new write from an outbox completion, nor read
 // archive bodies to reconstruct a forgotten or capacity-evicted experience.
 function inspectGeneralExperience(event){
  const value=normalizeGeneralExperience(event)
  if(!value||value.accountTag!==String(getAccountTag()||''))return null
  const id='e-'+hash(value.key),data=exactRecallData([id])
  const row=data.episodes.find(e=>e.id===id&&e.kind==='experience'&&e.memoryKind===value.memoryKind&&e.accountTag===value.accountTag&&e.visibility==='private-session')
  if(!row||value.accountTag!==String(getAccountTag()||''))return null
  return {id:row.id,stage:row.stage,sameSummary:row.stage==='clear'?row.text===generalExperiencePresentation(value.memoryKind,value.text).text:null,...(value.tags?.length||row.tags?.length?{sameTags:row.stage==='clear'?JSON.stringify(row.tags||[])===JSON.stringify(value.tags||[]):null}:{})}
 }
 // Read-only exact confirmation of previously queued reviewed experiences.
 function confirmMainSessionSettlements({accountTag,fingerprints}={}){
  if(accountTag!==String(getAccountTag()||'')||!Array.isArray(fingerprints)||!fingerprints.length)return []
  const wanted=new Set(fingerprints),confirmed=new Set(),rows=selectAuthorityRows(e=>e.settlementFingerprint&&wanted.has(e.settlementFingerprint))
  for(const row of rows){
   if(row.accountTag!==accountTag||row.stage!=='clear')continue
   const fingerprint=mainSessionSettlementFingerprint(row)
   if(fingerprint&&wanted.has(fingerprint))confirmed.add(fingerprint)
  }
  return accountTag===String(getAccountTag()||'')?[...confirmed]:[]
 }
 // Discover only already committed, still-clear exact receipts for the
 // recovery ledger's opaque source identities. This is not a recall API and
 // never returns summaries, IDs, or permission to replay a Session turn.
 function discoverMainSessionSettlementReceipts({accountTag,sourceIdentities}={}){
  if(accountTag!==String(getAccountTag()||'')||!Array.isArray(sourceIdentities)||!sourceIdentities.length)return []
  const wanted=new Set(sourceIdentities.filter(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x))),found=new Map()
  if(!wanted.size)return []
  const rows=selectAuthorityRows(e=>e.sourceIdentity&&wanted.has(e.sourceIdentity)&&e.kind==='experience')
  for(const row of rows){
   if(row.accountTag!==accountTag||row.stage!=='clear'||!wanted.has(row.sourceIdentity))continue
   const fingerprint=mainSessionSettlementFingerprint(row)
   if(fingerprint)found.set(row.sourceIdentity+'|'+fingerprint,{sourceIdentity:row.sourceIdentity,fingerprint})
  }
  return accountTag===String(getAccountTag()||'')?[...found.values()]:[]
 }
 // Internal source observation, not a settlement or replay authorization.
 // A missing row means unknown (legacy, eviction, no-memory, or never observed).
 // Never return source hashes or memory content to the caller.
 function inspectMainSessionSource({accountTag,sessionId,messageId}={}){
  if(accountTag!==String(getAccountTag()||''))return null
  const sourceIdentity=mainSessionSourceIdentity(accountTag,sessionId,messageId)
  if(!sourceIdentity)return null
  const rows=selectAuthorityRows(e=>e.sessionSource===sourceIdentity),counts={clear:0,fuzzy:0,trace:0,forgotten:0}
  for(const row of rows)if(row.accountTag===accountTag&&row.sourceIdentity===sourceIdentity&&validGeneralExperienceEpisode(row))counts[row.stage]++
  if(accountTag!==String(getAccountTag()||''))return null
  return {coverage:Object.values(counts).some(Boolean)?'matching-episodes':'unknown',counts}
 }
 // Internal candidate projection for the current trusted completed owner messages.
 // Recompute the original key; if persisted provenance exists, verify the
 // same source against it too. Do not expose archive, tags,
 // unrelated memories, or fuzzy/forgotten text. No new source index is stored.
 function sameSourceExperienceCandidates({accountTag,sources,query=''}={}){
  if(typeof accountTag!=='string'||accountTag!==String(getAccountTag()||'')||!Array.isArray(sources)||sources.length>14)return []
  const refs=sources.filter(s=>s?.kind==='user'&&s.accountTag===accountTag&&typeof s.sessionId==='string'&&s.sessionId&&typeof s.messageId==='string'&&s.messageId&&Number.isSafeInteger(s.seq)&&Number.isFinite(s.time))
  if(!refs.length)return []
  const identities=new Set(refs.map(ref=>mainSessionSourceIdentity(accountTag,ref.sessionId,ref.messageId)))
  // The maintained authority can exclude unrelated modern sources before
  // loading text. Legacy rows still require the original exact key check.
  const candidates=selectAuthorityRows(e=>e.stage==='clear'&&e.kind==='experience'&&(!e.sessionSource||identities.has(e.sessionSource))),out=[]
  for(const row of candidates){
   if(row.stage!=='clear'||row.accountTag!==accountTag||!validGeneralExperienceEpisode(row))continue
   const prefix=generalExperiencePresentation(row.memoryKind).text
   if(!row.text.startsWith(prefix))continue
   const summary=row.text.slice(prefix.length)
   const matched=refs.filter(ref=>{
    const event=prepareGeneralExperience({memoryKind:row.memoryKind,eventId:mainSessionExperienceEventId(ref.sessionId,ref.messageId,row.memoryKind,summary),semanticSummary:summary,accountTag,at:ref.time,mainSessionSource:{sessionId:ref.sessionId,messageId:ref.messageId}})
    return Boolean(event?.key===row.key&&(!row.sourceIdentity||event.sourceIdentity===row.sourceIdentity))
   })
   if(matched.length)out.push({id:row.id,memoryKind:row.memoryKind,summary,sourceSeqs:matched.map(ref=>String(ref.seq))})
   if(out.length>4)return [] // don't present an incomplete arbitrary shortlist as complete
  }
  if(query&&out.length>1){
   const lookup=new Map(out.map(row=>[row.id,row]))
   const index=createHybridIndex({logger})
   try{
    index.rebuild(()=>candidates.filter(row=>lookup.has(row.id)).map(searchRow))
    const ranked=index.search(String(query).slice(0,6500),{now:now(),limit:out.length}).filter(row=>row.evidence>0).map(row=>lookup.get(row.id)).filter(Boolean)
    return accountTag===String(getAccountTag()||'')?[...new Map([...ranked,...out].map(row=>[row.id,row])).values()]:[]
   }finally{index.close()}
  }
  return accountTag===String(getAccountTag()||'')?out:[]
 }
 // Internal owner-only background extraction shortlist. No public/DM reply
 // recall, archive, fuzzy text, tags or persistent event-identity index. Search
 // ranks candidates only; the model must establish same-occurrence evidence.
 function ownerExperienceReviewCandidates({accountTag,query='',ids=null,limit=4,mainSession=false,ownerSessionOnly=false,sources=null}={}){
  if(typeof accountTag!=='string'||accountTag!==String(getAccountTag()||'')||accountTag!==''&&!ACCOUNT.test(accountTag)||ids!==null&&(!Array.isArray(ids)||ids.length>4)||sources!==null&&(!Array.isArray(sources)||sources.some(source=>!['owner-session','owner-dm'].includes(source))))return []
  const sourceFilter=sources===null?null:new Set(sources)
  const selected=ids===null?null:new Set(ids),data=selected?exactRecallData(selected):decay().data,rows=[]
  for(const row of data.episodes){
   if(row.stage!=='clear'||row.accountTag!==accountTag||selected&&!selected.has(row.id))continue
   if(validGeneralExperienceEpisode(row)&&(!sourceFilter||sourceFilter.has('owner-session'))){
    const summary=row.text.slice(generalExperiencePresentation(row.memoryKind).text.length)
    if((mainSession?generalExperienceTextSafe(summary):privateInsightSafe(summary)))rows.push({id:row.id,memoryKind:row.memoryKind,summary,source:'owner-session',at:row.at})
   }else if(!ownerSessionOnly&&(!sourceFilter||sourceFilter.has('owner-dm'))&&ACCOUNT.test(accountTag)&&row.kind==='private-social'&&row.visibility==='owner-private'&&row.subjectUid==='owner'&&row.sensitivity==='low'&&/^private:owner-dm:[a-f0-9]{20}$/.test(row.key||'')&&row.id==='e-'+hash(row.key)&&Number.isFinite(row.at)&&typeof row.text==='string'&&row.text.length<=260&&privateInsightSafe(row.text)){
    rows.push({id:row.id,memoryKind:'experience',summary:row.text,source:'owner-dm',at:row.at})
   }
  }
  if(accountTag!==String(getAccountTag()||''))return []
  // Exact-ID revalidation deliberately ignores re-ranking after the model.
  if(selected)return rows.sort((a,b)=>b.at-a.at)
  const cap=Math.max(0,Math.min(4,Math.floor(Number(limit)||0)))
  const lookup=new Map(rows.map(row=>[row.id,row])),ranked=searchLive(data).search(String(query).slice(0,6500),{now:now(),limit:Math.max(16,cap*4),filter:e=>lookup.has(e.id)})
  const ordered=[...ranked.filter(r=>r.evidence>0).map(r=>lookup.get(r.id)).filter(Boolean),...rows.sort((a,b)=>b.at-a.at)]
  const result=[...new Map(ordered.map(r=>[r.id,r])).values()].slice(0,cap)
  return accountTag===String(getAccountTag()||'')?result:[]
 }
 // Shared, ephemeral receipt for the already-approved two-summary continuity
 // projection. The host still owns each scene's permission and account epoch.
 // Both reads go through the original locked fading store, never the archive.
 function offerOwnerExperienceContinuity({accountTag,query='',sources=null,isCurrent}={}){
  const current=()=>{try{return typeof isCurrent==='function'&&isCurrent()===true}catch{return false}}
  if(!current())return null
  const read=locked(ownerExperienceReviewCandidates)
  const localQuery=typeof query==='string'?query.slice(0,6500):''
  const sourceFilter=Array.isArray(sources)?[...sources]:sources
  const rows=read({accountTag,query:localQuery,limit:2,sources:sourceFilter})
  if(!rows.length||!current())return null
  const ids=rows.map(row=>row.id)
  const fingerprint=items=>JSON.stringify([...items].sort((a,b)=>a.id.localeCompare(b.id)))
  const basis=fingerprint(rows)
  return {rows:rows.map(({id,proof,...row})=>row),isCurrent:()=>{try{
   if(!current())return false
   const fresh=read({accountTag,ids,limit:2,sources:sourceFilter})
   return fresh.length===ids.length&&fingerprint(fresh)===basis&&current()
  }catch{return false}}}
 }
 // No unbounded/unrestricted archive lookup here: all callers see the faded copy.
 // Only a confirmed outbound public reply enriches the matching incoming episode.
 // The archive stores the reply event separately; no erased episode is revived.
 function recordSocialReply({actorUid='',bvid='',incomingRpid='',sentRpid='',text='',at=now()}={}){
  const uid=String(actorUid),rpid=String(incomingRpid),reply=clean(text,130).trimEnd()
  if(!validUid(uid)||!validBV(bvid)||!validRpid(rpid)||!reply)return {ok:false,reason:'invalid-social-reply'}
  const data=decay().data,originalKey=`social:${uid}:${bvid}:${rpid}`
  const episode=data.episodes.find(e=>e.id==='e-'+hash(originalKey)&&e.stage==='clear'&&e.kind==='social'&&e.actorUid===uid)
  if(!episode||ACCOUNT.test(String(episode.accountTag||''))&&
    episode.accountTag!==String(getAccountTag()||''))return {ok:false,reason:'original-episode-unavailable'}
  const replyKey=`social-reply:${uid}:${bvid}:${rpid}`,replyId='e-'+hash(replyKey)
  if(data.archiveKeys.includes(replyId))return {ok:true,duplicate:true}
  const event={kind:'social-reply',key:replyKey,bvid,actorUid:uid,incomingRpid:rpid,text:reply,at}
  archive(event,replyId)
  data.archiveKeys.push(replyId);data.archiveKeys=data.archiveKeys.slice(-30000)
  // Preserve the encounter and fish's actual reply, but do not create a new
  // independent recalled episode or prolong its natural lifespan.
  const original=episode.text.replace(/(对方当时说“)([^”]+)(”)/,(_all,head,body,end)=>head+clean(body,115)+end)
  episode.text=original.replace(/；我当时自主决定不回复/g,'')+`；我当时回复“${reply}”`;episode.confirmedReply=true;episode.ownPublicText=reply;if(typeof sentRpid==='string'&&validRpid(sentRpid))episode.outgoingCommentId=sentRpid;episode.deliberateSilence=false;episode.decisionReason=''
  data.updatedAt=now();saveEpisodes(data)
  return {ok:true}
 }
 // Explicit agency choice, NOT an absence of reply. This must be called only
 // after the decision is recorded, never on a timeout or network failure.
 function recordSocialDecline({actorUid='',bvid='',incomingRpid='',reason='general',at=now()}={}){
  const uid=String(actorUid),rpid=String(incomingRpid)
  if(!validUid(uid)||!validBV(bvid)||!validRpid(rpid)||!['respect-request','general'].includes(reason))return {ok:false,reason:'invalid-decision'}
  const data=decay().data,key=`social:${uid}:${bvid}:${rpid}`
  const episode=data.episodes.find(e=>e.id==='e-'+hash(key)&&e.stage==='clear'&&e.kind==='social'&&e.actorUid===uid)
  if(!episode||episode.confirmedReply===true||
    ACCOUNT.test(String(episode.accountTag||''))&&episode.accountTag!==String(getAccountTag()||''))
    return {ok:false,reason:'episode-unavailable-or-replied'}
  if(episode.deliberateSilence===true)return {ok:true,duplicate:true}
  const id='e-'+hash('social-decision:'+uid+':'+bvid+':'+rpid)
  if(data.archiveKeys.includes(id))return {ok:false,reason:'decision-already-archived'}
  archive({kind:'social-decision',key:'social-decision:'+uid+':'+bvid+':'+rpid,bvid,actorUid:uid,incomingRpid:rpid,decision:'declined',reason,at},id)
  data.archiveKeys.push(id);data.archiveKeys=data.archiveKeys.slice(-30000)
  episode.deliberateSilence=true;episode.decisionReason=reason
  episode.text+='；我当时自主决定不回复'
  data.updatedAt=now();saveEpisodes(data)
  return {ok:true}
 }
 function accessible(data,{domain='main-session',role='owner',actorUid='',kinds=null,excludeEventKey='',selectedIds=null}={}){
  const publicScene=domain!=='main-session'
  const explore=domain==='bili-explore'
  const uid=publicScene&&!explore&&validUid(actorUid)?String(actorUid):''
  if(publicScene&&!explore&&(!uid||!['owner','friend','stranger'].includes(role)))return []
  if(publicScene&&!explore&&!['bili-life','bili-dm','bili-public-understanding'].includes(domain))return []
  const allowedKinds=Array.isArray(kinds)?new Set(kinds.filter(k=>['watch','comment','social','private-social','action','experience'].includes(k))):null
  const excludedId=excludeEventKey?'e-'+hash(clean(excludeEventKey,220)):''
  const accountTag=String(getAccountTag()||'')
  // Legacy owner-DM recall also requests main-session; only the new explicit
  // internal kind selection admits these private reports until dev.11 wiring.
  return data.episodes.filter(e=>(!selectedIds||selectedIds.has(e.id))&&(e.kind!=='experience'||allowedKinds?.has('experience')&&domain==='main-session'&&role==='owner'&&e.visibility==='private-session'&&e.accountTag===accountTag)&&
    (e.kind!=='action'||ACCOUNT.test(accountTag)&&e.accountTag===accountTag&&!publicScene&&role==='owner')&&
    // Public Bilibili consumers may only recall explicitly public memories of
    // the verified account. Do not launder old unscoped records into public AI.
    (!publicScene||ACCOUNT.test(accountTag)&&e.accountTag===accountTag&&
      (e.kind==='private-social'||e.visibility==='public-event'))&&
    (!ACCOUNT.test(accountTag)||!ACCOUNT.test(String(e.accountTag||''))||e.accountTag===accountTag)&&
    e.stage!=='forgotten'&&e.text&&e.id!==excludedId&&(!allowedKinds||allowedKinds.has(e.kind))&&
    (e.kind==='private-social'?canReadPrivate({visibility:e.visibility,subjectUid:e.subjectUid,domain,role,actorUid})&&
      (domain!=='bili-public-understanding'||ACCOUNT.test(accountTag)&&e.accountTag===accountTag):
    (!publicScene||(explore?e.kind==='watch':(e.kind==='watch'&&e.visibility==='public-event'||e.kind==='social'&&e.stage==='clear'&&(e.actorUid===uid||domain==='bili-life'&&validUid(e.actorUid)))))))
 }
 // Ephemeral proof of the exact permitted recall projection, including the
 // original members of a grouped video. It never persists or reaches a model.
 const episodeRecallProofs=new WeakMap()
 const episodeRecallBasis=e=>createHash('sha256').update(JSON.stringify([identity(e),e.stage,e.text,e.key,e.actorUid,e.subjectUid,e.dynamicId,e.memoryKind,e.source,e.dateOnly,e.time,observationCid(e),safeRecallSummary(e),e.focusRevision?.fingerprint,e.focusRevision?.updatedAt,e.socialTier,e.visualMemo?.source,e.visualMemo?.frameCount,safeVideoObservationNotes(e.visualMemo?.sceneNotes)])).digest('hex')
 const proveEpisodeRecall=(row,e,options)=>{
  if(options.withReceipt&&(options.domain==='main-session'&&options.role==='owner'||options.domain==='bili-life')){
   const {domain,role,actorUid,excludeEventKey,kinds}=options
   episodeRecallProofs.set(row,[{id:e.id,basis:episodeRecallBasis(e),domain,role,actorUid,excludeEventKey,kinds,scope:String(getAccountTag()||'')}])
  }
  return row
 }
 function bindEpisodeRecall(rows){
  const groups=rows.map(row=>episodeRecallProofs.get(row))
  if(groups.some(group=>!group?.length))return ()=>false
  const proofs=groups.flat()
  return ()=>{try{return locked(()=>{
   const scope=String(getAccountTag()||'')
   if(proofs.some(proof=>proof.scope!==scope))return false
   const selectedIds=new Set(proofs.map(proof=>proof.id)),data=exactRecallData(selectedIds),byKinds=new Map()
   return proofs.every(proof=>{
    const {domain='main-session',role='owner',actorUid,excludeEventKey,kinds}=proof
    const key=JSON.stringify([domain,role,actorUid,excludeEventKey,kinds])
    if(!byKinds.has(key))byKinds.set(key,new Map(accessible(data,{domain,role,actorUid,excludeEventKey,kinds,selectedIds}).map(e=>[e.id,e])))
    const e=byKinds.get(key).get(proof.id)
    return Boolean(e&&episodeRecallBasis(e)===proof.basis)
   })
  })()}catch{return false}}
 }
 function recall({query='',domain='main-session',role='owner',actorUid='',kinds=null,maxItems=8,maxChars=900,reinforce=false,excludeEventKey='',memoryKind='',beforeAt=0,withReceipt=false}={}){
  const q=tokens(query),isPublic=domain!=='main-session'
  const allow=data=>accessible(data,{domain,role,actorUid,kinds,excludeEventKey})
   // An empty ordinary recall keeps the familiar-recipient fallback; other
   // public encounters must be relevant to a real query, not gratuitous context.
   .filter(e=>!memoryKind||e.kind==='experience'&&e.memoryKind===memoryKind)
   .filter(e=>domain!=='bili-life'||e.kind!=='social'||e.actorUid===String(actorUid)||q.size)
  let t
  const exact=['main-session','bili-explore'].includes(domain)&&/^BV[0-9A-Za-z]{10}$/.test(String(query).trim())?String(query).trim():''
  const exactOrder=rows=>rows.filter(e=>e.stage==='clear'&&e.bvid===exact&&['watch','action'].includes(e.kind)).sort((a,b)=>Number(b.kind==='watch')-Number(a.kind==='watch')||b.at-a.at)
  const exactRead=()=>{const rows=selectAuthorityRows(e=>e.exactVideo===exact);t=now();return {rows:exactOrder(allow({episodes:rows})),data:null}}
  const {rows:results,data}=exact&&!reinforce?exactRead():selectSearchRows((data,index)=>{
   t=now();const allowed=allow(data),ids=new Set(allowed.map(e=>e.id))
   const minEvidence=Math.max(.10,Math.min(.80,Number(getConfig()?.mainSessionMemoryThreshold)||.25))
   const lookup=new Map(allowed.map(e=>[e.id,e]))
   // Privacy, UID and forgetting gates precede ALL lexical/FTS/time routes.
   if(exact)return exactOrder(allowed)
   const ranked=index().search(query,{now:t,limit:Math.min(MAX_EPISODES,Math.max(160,Number(maxItems)*18)),filter:r=>ids.has(r.id)})
   const results=[]
   for(const item of ranked){
    const e=lookup.get(item.id);if(!e)continue
    const familiarRecently=isPublic&&e.kind==='social'&&e.actorUid===String(actorUid)&&t-e.at<=7*DAY
    if(q.size&&item.evidence<minEvidence&&!familiarRecently)continue
    results.push(e)
   }
   return results
  },allow,{indexed:!reinforce})
  const take=[],cap=Math.max(100,Math.min(3000,Number(maxChars)||900));let used=0
  const grouped=new Set()
  for(const e of results){const group=e.kind==='watch'&&e.stage==='clear'&&['public-event','private-session'].includes(e.visibility)&&ACCOUNT.test(String(getAccountTag()||''))&&e.accountTag===String(getAccountTag()||'')&&validBV(e.bvid)?observationGroup(e):''
   if(group&&grouped.has(group))continue
   if(take.length>=Math.max(1,Math.min(12,Number(maxItems)||8)))break
   if(e.kind==='watch'&&e.stage==='clear'&&!withinRecallTime(e.at,beforeAt))continue
   const text=socialRecallSummary(e,domain,actorUid,beforeAt);if(used+text.length>cap)continue;used+=text.length;if(group)grouped.add(group)
   take.push(proveEpisodeRecall({id:e.id,stage:e.stage,summary:text,...(e.stage==='clear'&&e.kind==='watch'&&observationCid(e)?{cid:observationCid(e)}:{}),at:e.stage==='clear'?new Date(e.at).toISOString():'',kind:e.kind,...(e.kind==='experience'?{memoryKind:e.memoryKind}:{}),
     ...(e.stage==='clear'&&isDateOnlyWatch(e)?{dateOnly:true,day:e.key?.match(/^watch:(\d{4}-\d{2}-\d{2}):/)?.[1]||new Date(e.at).toISOString().slice(0,10)}:{}),
     ...(e.stage==='clear'&&damagedWatchText(e)?{titleCorrupted:true}:{}),
     ...(e.stage==='clear'&&['watch','action'].includes(e.kind)&&validBV(e.bvid)?{bvid:e.bvid}:{}),...(e.stage==='clear'&&validDynamicId(e.dynamicId)?{contentType:'dynamic',dynamicId:e.dynamicId}:{})},e,{withReceipt,domain,role,kinds,actorUid,excludeEventKey}))
  }
  if(reinforce&&take.length){let dirty=false;for(const chosen of take){const e=data.episodes.find(x=>x.id===chosen.id);if(e&&e.stage==='clear'&&(Number(e.reinforceCount)||0)<20&&t-(e.lastRecallAt||0)>=DAY){e.lastRecallAt=t;e.reinforcedAt=t;e.reinforceCount=(Number(e.reinforceCount)||0)+1;dirty=true}}if(dirty)saveEpisodes(data)}
  return take
 }
 function semanticCandidates({query='',domain='main-session',role='owner',actorUid='',limit=48,kinds=null,ids=null,excludeEventKey='',visualOnly=false,expectedAccountTag='',beforeAt=0,withReceipt=false}={}){
  if(expectedAccountTag&&(!ACCOUNT.test(expectedAccountTag)||expectedAccountTag!==String(getAccountTag()||'')))return []
  const selectedIds=Array.isArray(ids)?new Set(ids.filter(x=>typeof x==='string')):null
  let candidateAt
  const allow=data=>accessible(data,{domain,role,actorUid,kinds,excludeEventKey,selectedIds}).filter(e=>e.kind!=='watch'||e.stage!=='clear'||withinRecallTime(e.at,beforeAt)).filter(e=>!visualOnly||e.kind==='watch'&&e.stage==='clear'&&e.visualMemo&&validBV(e.bvid)&&e.at<=candidateAt)
  const map=x=>proveEpisodeRecall({id:x.id,kind:x.kind,...(x.kind==='experience'?{memoryKind:x.memoryKind,...(x.stage==='clear'?{source:x.source}: {})}:{}),stage:x.stage,...(x.stage==='clear'&&x.kind==='watch'&&observationCid(x)?{cid:observationCid(x)}:{}),summary:domain==='bili-life'&&x.kind==='social'?socialRecallSummary(x,domain,actorUid):x.kind==='watch'?safeRecallSummary(x,beforeAt):clean(x.text,330),importance:x.importance||0,at:x.stage==='clear'?new Date(x.at).toISOString():'',...(x.stage==='clear'&&['watch','action'].includes(x.kind)&&validBV(x.bvid)?{bvid:x.bvid}:{}),...(x.stage==='clear'&&validDynamicId(x.dynamicId)?{contentType:'dynamic',dynamicId:x.dynamicId}:{})},x,{withReceipt,domain,role,kinds,actorUid,excludeEventKey})
  // Revalidation by ID is not re-ranked. Deleted, forgotten or unauthorized
  // candidates cannot survive an asynchronous AI call.
  if(selectedIds){const data=exactRecallData(selectedIds);candidateAt=now();return allow(data).map(map)}
  const cap=Math.max(1,Math.min(MAX_EPISODES,Math.floor(Number(limit)||48)))
  const {rows}=selectSearchRows((data,index)=>{
   const t=now();candidateAt=t;const allowed=allow(data),lookup=new Map(allowed.map(e=>[e.id,e]))
   const ranked=index().search(query,{now:t,limit:Math.min(MAX_EPISODES,Math.max(cap*3,160)),filter:e=>lookup.has(e.id)})
   const relevant=ranked.filter(x=>x.evidence>0).slice(0,Math.ceil(cap*.65)).map(x=>lookup.get(x.id))
   const selected=[...relevant],used=new Set(selected.map(e=>e.id))
   // Mix distinct event types in the backoff pool, preserving the original
   // round-robin order and all within-kind ties.
   const remaining=allowed.filter(e=>!used.has(e.id)).sort((a,b)=>b.at-a.at||b.importance-a.importance)
   const byKind=new Map(),cursor=new Map()
   for(const e of remaining){if(!byKind.has(e.kind))byKind.set(e.kind,[]);byKind.get(e.kind).push(e)}
   while(selected.length<cap){let progress=false
    for(const kind of ['watch','social','comment','action','private-social','experience']){const i=cursor.get(kind)||0,e=byKind.get(kind)?.[i];if(!e)continue
     cursor.set(kind,i+1);selected.push(e);progress=true;if(selected.length>=cap)break
    }if(!progress)break
   }
   return selected
  },allow)
  if(expectedAccountTag&&expectedAccountTag!==String(getAccountTag()||''))return []
  return rows.map(map)
 }
 // Owner management only: use current fading sources, never archive/candidate text.
 // IDs stay internal to the graph projection. Bilibili UID is a platform actor,
 // not a fictional character, inferred relationship or permission grant.
 function neuralEvidenceSnapshot({accountTag='',gardenRows=[],interestEvidence=[],episodeRows=null}={}){
  if(!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||'')||getConfig()?.mainSessionMemoryEnabled!==true)return {links:[],emotions:[]}
  const {data}=decay(),t=now(),live=data.episodes.filter(e=>e.stage==='clear'&&e.visibility==='public-event'&&e.accountTag===accountTag&&e.at<=t&&e.text)
  const byId=new Map(live.map(e=>[e.id,e])),garden=new Map(gardenRows.map(r=>[r.id,r])),links=[],seen=new Set(),grouped=new Map()
  // The graph aggregates a BV for display, but the actual evidence is still
  // the individual live observation. Public/private video groups never mix.
  const reps=new Map()
  if(Array.isArray(episodeRows))for(const row of episodeRows){const e=byId.get(row.id);if(e?.kind==='watch'&&validBV(e.bvid))reps.set(e.bvid,e.id)}
  const project=id=>{const e=byId.get(id);return e?.kind==='watch'&&reps.has(e.bvid)?reps.get(e.bvid):id}
  const link=(from,to,type,extra={})=>{
   if(from===to)return
   const key=[type,...[from,to].sort(),extra.associationType||''].join('|');if(seen.has(key))return;seen.add(key)
   from=project(from);to=project(to);if(from===to)return
   const displayKey=[type,...[from,to].sort(),extra.associationType||''].join('|'),old=grouped.get(displayKey)
   if(old){old.sourceCount++;if(type==='association'){old.strength=Math.max(old.strength,extra.strength);old.confirmations=Math.max(old.confirmations,extra.confirmations);old.updatedAt=Math.max(old.updatedAt,extra.updatedAt)}return}
   const row={from,to,type,...extra,sourceCount:1};grouped.set(displayKey,row);links.push(row)
  }
  for(const e of live){
   if(e.kind==='social'&&validUid(e.actorUid)&&e.key?.startsWith('social:'+e.actorUid+':')){
    const person='observed-person:'+e.actorUid
    if(garden.get(person)?.gardenEvidence==='verified-interaction-metadata')link(person,e.id,'relationship',{evidence:'verified-public-actor'})
   }
  }
  for(const row of gardenRows){
   if(row.source!=='life-reflection'||row.gardenEvidence!=='identity-memory'||!Array.isArray(row.evidenceKeys))continue
   for(const candidate of row.evidenceKeys){
    if(!/^c-[a-f0-9]{18}$/.test(String(candidate))||!String(row.sourceKey||'').startsWith('life-reflection:'))continue
    const e=byId.get('e-'+candidate.slice(2))
    if(e&&e.key&&'c-'+hash(e.key)===candidate)link(row.id,e.id,'source',{evidence:'reflection-candidate-source'})
   }
  }
  for(const item of interestEvidence){
   const e=byId.get(item.episodeId)
   if(e?.kind==='watch'&&e.bvid===item.bvid&&e.at===item.at&&garden.get(item.interestId)?.gardenEvidence==='selected-video-trend')link(item.interestId,e.id,'interest',{evidence:'autonomous-selection-source'})
  }
  for(const edge of data.associations||[]){
   if(edge.accountTag!==accountTag||!edge.ends.every(id=>byId.has(id)))continue
   link(edge.ends[0],edge.ends[1],'association',{evidence:'historical-model-proposed-relation',associationType:edge.type,confirmations:edge.receipts.length,updatedAt:edge.updatedAt,strength:Math.min(1,Math.pow(2,-Math.max(0,t-edge.updatedAt)/(30*DAY))*(1+.2*(edge.receipts.length-1)))})
  }
  const emotions=live.flatMap(e=>{const o=associationEmotionEvidence(e,t);return o?[{id:e.id,...o}]:[]})
  const partialCoverage=live.flatMap(e=>{
   if(e.kind!=='watch'||!validBV(e.bvid)||reps.get(e.bvid)!==e.id)return []
   const p=partialMemo(e.partialVisualMemo);if(!p)return []
   return [{id:e.id,sampledCount:p.sampledTimesMs.length,describedCount:p.describedTimesMs.length,missingTimesMs:p.sampledTimesMs.filter(t=>!p.describedTimesMs.includes(t))}]
  })
  return {links,emotions,...(partialCoverage.length?{partialCoverage}:{})}
 }
 // Only an admitted live public comment and the existing per-item model signal.
 // No batch reflection mood, current mood, DM or retrospective timestamp guessing.
 // The verified writer handles exact changes to existing episodes without
 // reimplementing the caller's provenance, feeling or reinforcement rules.
 // The same callback also serves JSON and all full-authority fallbacks.
 function editExactEpisodes(ids,prepare){
  const applied=storage.editIndexed?.(ids,{certify:exactMaintenanceProof,current:exactMaintenanceCurrent,local:localLifecycle},data=>{
   const result=prepare(data),{episodes,...metadata}=data
   return {...result,rows:episodes,metadata}
  })
  if(applied)return applied.value
  const data=decay().data,result=prepare(data)
  if(result.write){
   if(Object.hasOwn(result,'capacityValue')&&Buffer.byteLength(JSON.stringify({...data,episodes:packVideoObservationGroups(data.episodes)},null,2)+'\n')>MAX_FILE)return result.capacityValue
   if(result.beforeCommit&&!result.beforeCommit())return result.rejectedValue
   saveEpisodes(data);result.afterCommit?.()
  }
  return result.value
 }
 function recordEpisodeEmotion({accountTag='',eventKey='',mood,intensity,at=0,additionalFeelings,emotionImprint}={}){
  const t=now(),additional=checkedAdditionalFeelings(additionalFeelings,mood),signal=parseVideoFeelingSignal({mood,intensity,additional_feelings:additionalFeelings,emotion_imprint:emotionImprint})
  if(additional===null)return {ok:false,reason:'invalid-additional-feelings'}
  // Keep the original comment writer's scope predicate live through
  // maintenance callbacks and the authority commit, as for video/action.
  const current=()=>ACCOUNT.test(accountTag)&&accountTag===String(getAccountTag()||'')&&getConfig()?.mainSessionMemoryEnabled===true&&(emotionImprint===undefined||getConfig()?.emotionSystemEnabled!==false)
  if(!current()||!/^social:[1-9]\d{0,19}:BV[A-Za-z0-9]{10}:[1-9]\d{0,29}$/.test(eventKey)||!signal||!Number.isFinite(at)||at>t||t-at>60_000)return {ok:false,reason:'emotion-source-unavailable'}
  return editExactEpisodes(['e-'+hash(eventKey)],data=>{
  const e=data.episodes.find(x=>x.id==='e-'+hash(eventKey)&&x.key===eventKey&&x.accountTag===accountTag&&x.visibility==='public-event'&&x.kind==='social'&&x.stage==='clear'&&x.at<=at&&x.actorUid===eventKey.split(':')[1]&&x.bvid===eventKey.split(':')[2])
  if(!e||!current())return {write:false,value:{ok:false,reason:'emotion-source-unavailable'}}
  if(e.emotionObservation||e.emotionImprint!==undefined)return {write:false,value:{ok:true,duplicate:true}}
  if(signal.mood)e.emotionObservation={sourceEventId:e.id,mood,intensity,at,source:'comment-model',...(additional.length?{additionalFeelings:additional}:{})}
  if(signal.emotionImprint!==undefined)e.emotionImprint=signal.emotionImprint
  data.updatedAt=t
  return {write:true,value:{ok:true},capacityValue:{ok:false,reason:'emotion-storage-capacity'},beforeCommit:current,rejectedValue:{ok:false,reason:'emotion-source-unavailable'}}
  })
 }
 // Exact video source. Never infer a feeling from a scene,
 // a reflection batch, an old archive or the current emotional-state snapshot.
 // Only existing owner-private recall paths may opt into this projection.
 function ownerHistoricalVideoFeeling(e){
  return e?.visibility==='private-session'&&getConfig()?.mainSessionMemoryEnabled===true&&getConfig()?.emotionSystemEnabled!==false?historicalVideoFeeling(e,now(),{ownerSession:true}):null
 }
 // The producer supplies its current-operation authorization and explicit
 // same-observation model signal. No model-supplied ID.
 function recordVideoObservationEmotion({result,accountTag='',mood,intensity,additionalFeelings,emotionImprint,ownerSession=false,isCurrent=()=>false}={}){
  const t=now(),signal=parseVideoFeelingSignal({mood,intensity,additional_feelings:additionalFeelings,emotion_imprint:emotionImprint})
  const current=()=>isCurrent()===true&&ACCOUNT.test(accountTag)&&accountTag===String(getAccountTag()||'')&&getConfig()?.mainSessionMemoryEnabled===true&&getConfig()?.emotionSystemEnabled!==false
  const d=Object.getOwnPropertyDescriptor(result||{},'observationReceipt'),r=d?.value
  const key='video-explore:'+String(r?.observationId||'')
  if(!current()||!d||d.enumerable||r?.kind!=='fresh'||!['global','focus'].includes(r.phase)||r.memoryStatus!=='recorded'||r.accountTag!==accountTag||r.bvid!==result.bvid||!validBV(r.bvid)||result.visual?.status!=='analyzed'||!/^video-explore:[a-f0-9]{32}$/.test(key)||r.memoryId!=='e-'+hash(key)||!signal)return {ok:false,reason:'emotion-source-unavailable'}
  return editExactEpisodes([r.memoryId],data=>{
  const e=data.episodes.find(x=>x.id===r.memoryId&&x.key===key&&x.accountTag===accountTag&&x.bvid===r.bvid&&(x.visibility==='public-event'||ownerSession===true&&x.visibility==='private-session')&&fullEligible(x)&&x.at<=t)
  // The original focus verifier emits a local sampling envelope, not the
  // overview proof shape. Both must match the same live sampled memory.
  const p=r.proof,local=r.phase==='focus',times=r.frameTimesMs
  const source=local&&p?.source==='decoded-public-video-focus'?'decoded-public-video':p?.source
  const verifiedLocal=local&&p?.source==='decoded-public-video-focus'?verifyVideoFocusReview({bvid:r.bvid,
    plan:{status:'ready',startSeconds:p.startMs/1000,endSeconds:p.endMs/1000,networkBudgetBytes:result.visual?.sampling?.network_budget_bytes},
    result:result.visual,evidence:result.videoEvidence}):null
  const footprint=local?verifiedLocal&&p.frameCount===verifiedLocal.frameCount&&p.inputBytes===verifiedLocal.inputBytes&&
    (p.cid||'')===(verifiedLocal.cid||'')&&JSON.stringify(p.frameTimesMs)===JSON.stringify(times)&&
    JSON.stringify(verifiedLocal.frameTimesMs)===JSON.stringify(times):p?.bvid===r.bvid
  if(!e||!current()||!footprint||source!==e.visualMemo.source||p.frameCount!==e.visualMemo.frameCount||(local?times[0]:p.firstAtMs)!==e.visualMemo.firstAtMs||(local?times.at(-1):p.lastAtMs)!==e.visualMemo.lastAtMs||(p.cid||'')!==(e.visualMemo.cid||'')||!Array.isArray(e.visualMemo.frameTimesMs)||JSON.stringify(times)!==JSON.stringify(e.visualMemo.frameTimesMs))return {write:false,value:{ok:false,reason:'emotion-source-unavailable'}}
  if(e.emotionObservation||e.emotionImprint!==undefined)return {write:false,value:{ok:true,duplicate:true}}
  const originalSha256=e.visibility==='public-event'?originalPublicWatchDigest(e):null
  if(signal.mood)e.emotionObservation={sourceEventId:e.id,mood:signal.mood,intensity:signal.intensity,at:t,source:'video-model',...(signal.additionalFeelings.length?{additionalFeelings:signal.additionalFeelings}:{})}
  if(signal.emotionImprint!==undefined)e.emotionImprint=signal.emotionImprint
  data.updatedAt=t
  return {write:true,value:{ok:true},capacityValue:{ok:false,reason:'emotion-storage-capacity'},beforeCommit:current,rejectedValue:{ok:false,reason:'emotion-source-unavailable'},afterCommit:()=>{
  // The original authority is committed. An optional archive witness failure
  // cannot undo the feeling or trigger a second model/platform operation.
  if(originalSha256)try{
   if(!details.isRevoked(e.id))archive({kind:'watch-feeling-update',parentMemoryId:e.id,accountTag:e.accountTag,originalSha256,updatedSha256:originalPublicWatchDigest(e),at:t},publicWatchFeelingUpdateId(e.id))
  }catch{try{logger.warn?.('公开观察感受已保存；后补更新见证未能写入，严格补缺仍需原证据')}catch{}}
  }}
  })
 }
 // This source comes only from the trusted action producer, never a model ID
 // or a search for the most recent action. Reuse the canonical event projection.
 function actionImprintRow(event,data,t,ownerSession){
  const expected=asEpisode(event,t)
  if(expected?.kind!=='action'||!(expected.visibility==='public-event'||ownerSession===true&&['private-action','private-session'].includes(expected.visibility))||details.isRevoked(expected.id))return null
  return data.episodes.find(e=>e.kind==='action'&&e.stage==='clear'&&e.id===expected.id&&e.key===expected.key&&
   e.accountTag===expected.accountTag&&e.visibility===expected.visibility&&e.at===expected.at&&e.action===expected.action&&
   e.bvid===expected.bvid&&e.text===expected.text)||null
 }
 function actionImprintCurrent(event,isCurrent){
  return isCurrent()===true&&ACCOUNT.test(event?.accountTag)&&event.accountTag===String(getAccountTag()||'')&&
   getConfig()?.mainSessionMemoryEnabled===true&&getConfig()?.emotionSystemEnabled!==false
 }
 function inspectActionImprintSource({event,ownerSession=false,isCurrent=()=>false}={}){
  if(!actionImprintCurrent(event,isCurrent))return null
  const id=asEpisode(event,now())?.id,data=exactRecallData(id?[id]:[]),e=actionImprintRow(event,data,now(),ownerSession)
  return e&&e.emotionImprint===undefined&&actionImprintCurrent(event,isCurrent)?{action:e.action,...(e.bvid?{bvid:e.bvid}:{}),summary:e.text}:null
 }
 function inspectConfirmedShare({event,recipientUid,isCurrent=()=>false}={}){
  const current=()=>isCurrent()===true&&getConfig()?.mainSessionMemoryEnabled===true&&ACCOUNT.test(event?.accountTag)&&event.accountTag===String(getAccountTag()||'')
  if(!current()||event?.action!=='share_video'||!validUid(recipientUid)||event.recipientUid!==String(recipientUid))return null
  const expected=asEpisode(event,now()),id=expected?.id,data=exactRecallData(id?[id]:[])
  const physical=event.key?.startsWith('life-action:'+event.accountTag+':delivered-link:')
  const row=physical?data.episodes.find(e=>e.id===id&&e.key===expected.key&&e.kind==='action'&&e.action==='share_video'&&
    e.stage==='clear'&&e.visibility==='private-action'&&e.accountTag===event.accountTag&&e.bvid===event.bvid&&!details.isRevoked(e.id)):
    actionImprintRow(event,data,now(),true)
  return row?.recipientUid===String(recipientUid)&&current()?{memoryId:row.id,bvid:row.bvid}:null
 }
 function currentDeliveredVideoLinks({accountTag,recipientUid,isCurrent=()=>false,limit=3,memoryId}={}){
  const current=()=>isCurrent()===true&&getConfig()?.mainSessionMemoryEnabled===true&&ACCOUNT.test(accountTag)&&accountTag===String(getAccountTag()||'')&&validUid(recipientUid)
  if(!current()||memoryId!==undefined&&!/^e-[a-f0-9]{18}$/.test(String(memoryId)))return []
  // Exact recall uses the same authority and lifecycle as the candidate list;
  // the top-three display limit must not invalidate an already offered ID.
  const data=memoryId===undefined?decay().data:exactRecallData([memoryId])
  const rows=data.episodes.filter(e=>(memoryId===undefined||e.id===memoryId)&&e.stage==='clear'&&e.kind==='action'&&e.action==='share_video'&&e.visibility==='private-action'&&
    e.accountTag===accountTag&&e.recipientUid===String(recipientUid)&&validBV(e.bvid)&&
    e.key?.startsWith('life-action:'+accountTag+':delivered-link:')&&!details.isRevoked(e.id))
    .sort((a,b)=>b.at-a.at).slice(0,memoryId===undefined?Math.max(0,Math.min(3,limit)):1).map(e=>({id:e.id,bvid:e.bvid,at:e.at}))
  return current()?rows:[]
 }
 // A separately verified manual owner turn may offer the still-unsettled
 // imprint for precisely the same physical comment already admitted by MCP.
 function currentPublicReceiptActionEvent(event,{isCurrent=()=>false}={}){
  if(!isCurrent()||event?.source!=='main-session'||!['video_comment','comment_reply','dynamic_comment'].includes(event.action)||
    event.accountTag!==String(getAccountTag()||''))return null
  const expected=asEpisode(event,now()),id=expected?.id,data=exactRecallData(id?[id]:[])
  const row=data.episodes.find(e=>e.id===id&&e.key===expected.key&&e.stage==='clear'&&e.accountTag===event.accountTag&&e.action===event.action&&
    e.visibility===expected.visibility&&e.text===expected.text&&e.emotionImprint===undefined&&!details.isRevoked(e.id))
  return row&&isCurrent()?{...event,at:row.at}:null
 }
 function recordActionImprint({event,emotionImprint,ownerSession=false,isCurrent=()=>false}={}){
  if(!actionImprintCurrent(event,isCurrent)||emotionImprint===undefined||!validEmotionImprint(emotionImprint))return {ok:false,reason:'emotion-source-unavailable'}
  const id=asEpisode(event,now())?.id
  return editExactEpisodes(id?[id]:[],data=>{
   const t=now(),e=actionImprintRow(event,data,t,ownerSession)
   if(!e||!actionImprintCurrent(event,isCurrent))return {write:false,value:{ok:false,reason:'emotion-source-unavailable'}}
   if(e.emotionImprint!==undefined)return {write:false,value:{ok:true,duplicate:true}}
   e.emotionImprint=emotionImprint;data.updatedAt=t
   return {write:true,value:{ok:true},capacityValue:{ok:false,reason:'emotion-storage-capacity'},beforeCommit:()=>actionImprintCurrent(event,isCurrent),rejectedValue:{ok:false,reason:'emotion-source-unavailable'}}
  })
 }
 function recordAssociations({accountTag='',proposals=[],batchId=''}={}){
  if(getConfig()?.mainSessionMemoryEnabled!==true||!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||''))return {ok:false,reason:'association-scope-unavailable'}
  const {data}=decay(),t=now()
  const {edges,added,reinforced,duplicates,rejected}=applyAssociationProposals({edges:data.associations,episodes:data.episodes,accountTag,proposals,batchId,now:t})
  if(added||reinforced){
   const next={...data,associations:edges,updatedAt:t}
   if(Buffer.byteLength(JSON.stringify({...next,episodes:packVideoObservationGroups(next.episodes)},null,2)+'\n')>MAX_FILE)return {ok:false,reason:'association-storage-capacity'}
   saveEpisodes(next)
  }
  return {ok:true,added,reinforced,duplicates,rejected}
 }
 function associationCandidates({accountTag='',seedIds=[],eligibleIds=[],excludeIds=[],limit=2}={}){
  if(getConfig()?.mainSessionMemoryEnabled!==true||!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||''))return []
  const {data}=decay()
  return activateAssociations({edges:data.associations||[],accountTag,seedIds,eligibleIds,excludeIds,limit,now:now()})
 }
 function validateAssociationPath({accountTag='',fromId,memoryId,edgeIds,types}={}){
  if(getConfig()?.mainSessionMemoryEnabled!==true||!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||''))return false
  const {data}=decay();return verifyAssociationPath({edges:data.associations||[],accountTag,fromId,memoryId,edgeIds,types})
 }
 // Re-prove a returned activation at display time. Only public clear
 // representatives of the exact raw path are eligible; never join by title.
 function associationActivationSteps({accountTag='',receipt,episodeRows=[]}={}){
  if(getConfig()?.mainSessionMemoryEnabled!==true||!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||'')||receipt?.accountTag!==accountTag)return []
  const {data}=decay(),edges=data.associations||[]
  if(receipt.mode!=='immediate'&&!verifyAssociationPath({edges,accountTag,...receipt}))return []
  const live=new Map(data.episodes.filter(e=>e.accountTag===accountTag&&e.visibility==='public-event'&&e.stage==='clear').map(e=>[e.id,e]))
  const reps=new Map(),loaded=new Set()
  for(const row of episodeRows){const e=live.get(row.id);if(!e)continue;loaded.add(e.id);if(e.kind==='watch'&&validBV(e.bvid))reps.set(e.bvid,e.id)}
  const project=id=>{const e=live.get(id);return e?.kind==='watch'&&reps.has(e.bvid)?reps.get(e.bvid):id}
  if(receipt.mode==='immediate'){
   const a=live.get(receipt.fromId),b=live.get(receipt.memoryId)
   if(!a||!b)return []
   if(['episode-text-v1','episode-ai-v1'].includes(receipt.basis)){if(![a,b].every(e=>['comment','social'].includes(e.kind))||a.bvid&&a.bvid===b.bvid||a.dynamicId&&a.dynamicId===b.dynamicId)return []}
   else if(receipt.basis!==undefined&&receipt.basis!=='visual-ai-v1'||a.kind!=='watch'||b.kind!=='watch'||!a.visualMemo||!b.visualMemo||!validBV(a.bvid)||!validBV(b.bvid)||a.bvid===b.bvid)return []
   const from=project(a.id),to=project(b.id)
   return loaded.has(from)&&loaded.has(to)&&from!==to?[{from,to,type:'immediate'}]:[]
  }
  const byId=new Map(edges.filter(e=>e.accountTag===accountTag).map(e=>[e.id,e]));let at=receipt.fromId;const steps=[]
  for(const id of receipt.edgeIds){const e=byId.get(id),next=e.ends.find(x=>x!==at),from=project(at),to=project(next)
   if(!loaded.has(from)||!loaded.has(to)||from===to)return []
   steps.push({from,to,type:e.type});at=next
  }
  return steps
 }
 // Internal post-confirmation hook, not a public recall/search API. The caller
 // must already have verified the model-selected two-end association receipt.
 function reinforceConfirmedPublicEpisodes({accountTag='',ids=[]}={}){return reinforcePublicParents(accountTag,ids,2)}
 function reinforceConfirmedPublicDetail({accountTag='',id=''}={}){return reinforcePublicParents(accountTag,[id],1)}
 function reinforceQuotedPublicEpisode({accountTag='',id='',quote=''}={}){
  if(typeof quote!=='string'||quote.length<16||quote.length>80)return {ok:false,updated:0}
  return reinforcePublicParents(accountTag,[id],1,quote)
 }
 function reinforcePublicParents(accountTag,ids,count,quote=''){
  if(getConfig()?.mainSessionMemoryEnabled!==true||!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||'')||!Array.isArray(ids)||ids.length!==count||new Set(ids).size!==count)return {ok:false,updated:0}
  return editExactEpisodes(ids,data=>{
  const t=now(),rows=ids.map(id=>data.episodes.find(e=>e.id===id))
  if(rows.some(e=>!e||e.accountTag!==accountTag||e.visibility!=='public-event'||e.stage!=='clear'||!['watch','comment','social'].includes(e.kind)||!e.text||e.at>t||count===1&&(quote?!clean(e.text,330).includes(quote):(!eligible(e)||!details.inspect(e).available||pendingRows(data).some(r=>r.memoryId===e.id)))))return {write:false,value:{ok:false,updated:0}}
  let updated=0
  for(const e of rows){
   if((Number(e.reinforceCount)||0)>=20||t-(Number(e.lastRecallAt)||0)<DAY)continue
   e.lastRecallAt=t;e.reinforcedAt=t;e.reinforceCount=(Number(e.reinforceCount)||0)+1;updated++
  }
  if(updated&&quote)noteHealth(data,t,{reinforcedByQuote:updated})
  return {write:updated>0,value:{ok:true,updated}}
  })
 }
 // Only opaque account metadata for the existing candidate queue. A foreign
 // source is unavailable to this account, not evidence of forgetting.
 function reflectionSources(episodes,keys){
  // Resolve both aliases in storage order, including a blocked first match.
  // Preflight and the final evidence read must select exactly the same row.
  const aliases=new Map(),out=new Map()
  if(!keys.length)return out
  for(const key of keys)for(const alias of [key,'e-'+hash(key)]){
   if(!aliases.has(alias))aliases.set(alias,new Set())
   aliases.get(alias).add(key)
  }
  for(const e of episodes){
   for(const alias of [e.id,e.key])for(const key of aliases.get(alias)||[]){
    if(!out.has(key))out.set(key,e)
   }
   if(out.size===keys.length)break
  }
  return out
 }
 function reflectionAccess(e,visibility,subjectUid,tag){
  if(!e||e.kind==='experience')return false
  if(visibility==='public-event')return e.visibility===visibility&&ACCOUNT.test(tag)&&e.accountTag===tag
  return e.kind==='private-social'&&e.visibility===visibility&&e.subjectUid===subjectUid&&
    (!ACCOUNT.test(String(e.accountTag||''))||e.accountTag===tag)
 }
 function reflectionSourceAccounts(keys=[],pointers=null){
  const sources=reflectionSources(read().episodes,keys),out=new Map()
  const tag=String(getAccountTag()||'')
  if(pointers){
   for(const row of pointers){
    const e=sources.get(row.key)
    if(!reflectionAccess(e,row.kind==='private-social'?row.visibility:'public-event',row.subjectUid,tag))continue
    if(e.stage!=='forgotten'&&!e.text)continue
    out.set(row.key,ACCOUNT.test(String(e.accountTag||''))?e.accountTag:'')
   }
  }else for(const [key,e] of sources)out.set(key,ACCOUNT.test(String(e.accountTag||''))?e.accountTag:'')
  return out
 }
 function reflectionEvidence(ids,{visibility='public-event',subjectUid='',includeEmotion=false,unresolved}={}){const {data}=decay()
  const sources=reflectionSources(data.episodes,ids)
  return ids.map(key=>{const e=sources.get(key)
   if(!reflectionAccess(e,visibility,subjectUid,String(getAccountTag()||''))||e.stage!=='forgotten'&&!e.text){
    unresolved?.add(key)
    return null
   }
   if(e.stage==='forgotten')return null
   const t=now(),associationEmotion=associationEmotionEvidence(e,t);
   // Only the current reflection batch opts into the same live experience feeling.
   // The separate association, search and diagnostic projections stay unchanged.
   const historicalFeeling=includeEmotion===true&&visibility==='public-event'&&getConfig()?.mainSessionMemoryEnabled===true&&getConfig()?.emotionSystemEnabled!==false?(historicalVideoFeeling(e,t)||historicalSocialFeeling(e,t)):null;
   return {key,id:e.id,kind:e.kind,stage:e.stage,text:e.text,at:e.at,...(associationEmotion?{associationEmotion}:{}),...(historicalFeeling?{historicalFeeling}:{}),importance:Number(e.importance)||0,visibility:e.visibility,subjectUid:e.subjectUid||'',sensitivity:e.kind==='private-social'?e.sensitivity:'',...(e.stage==='clear'?{dateOnly:isDateOnlyWatch(e),bvid:e.bvid||'',...(validDynamicId(e.dynamicId)?{contentType:'dynamic',dynamicId:e.dynamicId}:{}),...(e.kind==='social'?{actorUid:e.actorUid||'',incomingText:e.incomingText||'',confirmedReply:e.confirmedReply===true,deliberateSilence:e.deliberateSilence===true,decisionReason:e.decisionReason||'',socialTier:e.socialTier||'unknown'}:{})}:{})}}).filter(Boolean)}
 // Source candidate IDs are used as *pointers only*. Returned facts come from the
 // live, faded copy. Precise BV/date/title disappear when a memory becomes fuzzy.
 function emotionEvidence(candidateRows=[]){
  const rows=Array.isArray(candidateRows)?candidateRows:[]
  const current=new Map(reflectionEvidence(rows.map(x=>x.key)).filter(x=>x.stage==='clear'&&(x.bvid||validDynamicId(x.dynamicId))).map(x=>[x.key,x]))
  return rows.flatMap(c=>{
   const e=current.get(c.key)
   if(!e||!['watch','comment'].includes(e.kind)||e.kind!==c.kind)return []
   return [{id:c.id,kind:e.kind,bvid:e.bvid,...(validDynamicId(e.dynamicId)?{contentType:'dynamic',dynamicId:e.dynamicId}:{}),day:new Date(e.at).toISOString().slice(0,10),
    title:e.kind==='watch'?(e.text.match(/《([^》]+)》/)||[])[1]||'':''}]
  })
 }
 // Only live, clear copies: an emotional association must never rebuild
 // details from the permanent archive or from the reflection candidate file.
 function recentEmotionEvents(limit=80){
  const t=now(),cap=Math.max(1,Math.min(160,Math.floor(Number(limit)||80)))
  const accountTag=String(getAccountTag()||'')
  if(!ACCOUNT.test(accountTag))return []
  return decay().data.episodes.filter(e=>e.stage==='clear'&&e.visibility==='public-event'&&
    e.accountTag===accountTag&&['watch','comment'].includes(e.kind)&&(validBV(e.bvid)||e.kind==='comment'&&validDynamicId(e.dynamicId))&&e.at<=t&&t-e.at<=30*DAY)
   .sort((a,b)=>b.at-a.at).slice(0,cap).map(e=>({kind:e.kind,bvid:e.bvid,...(validDynamicId(e.dynamicId)?{contentType:'dynamic',dynamicId:e.dynamicId}:{}),day:new Date(e.at).toISOString().slice(0,10),
    title:e.kind==='watch'?(e.text.match(/《([^》]+)》/)||[])[1]||'':''}))
 }
 /** Current-account, clear-only visual memory for a FUTURE Life Episode.
  * Not the universal action ledger: no model quotes, image bytes, archive reads,
  * user messages or third-party commands. Old accountless events stay hidden. */
 function recentVisualExperienceContext({accountTag='',limit=3,bvids=[],queries=[],memoryIds=null,excludeBvids=[],includeMemoryId=false,partialDetails=false,includeEmotion=false}={}){
  const tag=String(accountTag||''),current=String(getAccountTag()||'')
  if(!ACCOUNT.test(tag)||tag!==current)return []
  const seen=new Set(),t=now()
  const rankedIds=Array.isArray(memoryIds)?new Map(memoryIds.slice(0,48).map((id,i)=>[id,i])):null
  const excluded=new Set(Array.isArray(excludeBvids)?excludeBvids.filter(validBV):[])
  const exact=new Set((Array.isArray(bvids)?bvids:[]).slice(0,32).filter(validBV))
  // Explicit exact-detail lookup only; the normal historical visual/owner
  // proactive reply candidate contract remains complete-proof-only.
  if(partialDetails===true){
   if(!exact.size&&!rankedIds?.size)return []
   const live=decay().data,pending=new Set(pendingRows(live).map(r=>r.memoryId))
   return live.episodes.filter(e=>partialEligible(e)&&e.visibility==='public-event'&&e.accountTag===tag&&e.at<=t&&
     !pending.has(e.id)&&!excluded.has(e.bvid)&&(!exact.size||exact.has(e.bvid))&&(!rankedIds||rankedIds.has(e.id)))
    .sort((a,b)=>rankedIds?rankedIds.get(a.id)-rankedIds.get(b.id):b.at-a.at).flatMap(e=>{
     try{const d=details.read(e,{management:true});if(!d.ok)return []
      return [{bvid:e.bvid,memoryId:e.id,at:e.at,source:e.partialVisualMemo.source,...(observationCid(e)?{cid:observationCid(e)}:{}),
       title:clean((e.text.match(/《([^》]+)》/)||[])[1],100),coverage:'partial-sample',
       // Exact expansion below reads real fragments with per-observation time.
       // Do not inject a later revision as a historical scene impression.
       sceneNotes:[],certainty:'partial-model-observation-not-semantic-proof'}]
     }catch{return []}
    }).filter(e=>{const k=JSON.stringify([e.bvid,e.cid||'']);if(seen.has(k))return false;seen.add(k);return true}).slice(0,Math.max(1,Math.min(5,Number(limit)||3)))
  }
  const terms=(Array.isArray(queries)?queries:[]).slice(0,8).map(q=>clean(q,80).toLowerCase()).filter(q=>q.length>=3)
  const relevance=e=>{
   const title=(e.text.match(/《([^》]+)》/)||[])[1]||''
   const text=[title,...safeVideoObservationNotes(e.visualMemo.sceneNotes)].join(' ').toLowerCase()
   return exact.has(e.bvid)?2:terms.some(q=>text.includes(q))?1:0
  }
  return decay().data.episodes.filter(e=>e.kind==='watch'&&e.stage==='clear'&&
    e.visibility==='public-event'&&e.accountTag===tag&&validBV(e.bvid)&&e.visualMemo&&e.at<=t&&
    !excluded.has(e.bvid)&&(!rankedIds||rankedIds.has(e.id)))
   .sort((a,b)=>rankedIds?rankedIds.get(a.id)-rankedIds.get(b.id):relevance(b)-relevance(a)||b.at-a.at).filter(e=>{const k=observationGroup(e);if(seen.has(k))return false;seen.add(k);return true})
   .slice(0,Math.max(1,Math.min(5,Number(limit)||3))).map(e=>({
     bvid:e.bvid,at:e.at,source:e.visualMemo.source,...(observationCid(e)?{cid:observationCid(e)}:{}),
     ...(rankedIds||includeMemoryId?{memoryId:e.id}:{}),
     title:clean((e.text.match(/《([^》]+)》/)||[])[1],100),
     frameCount:e.visualMemo.frameCount,fromMs:e.visualMemo.firstAtMs,
     toMs:e.visualMemo.lastAtMs,sceneNotes:safeVideoObservationNotes(e.visualMemo.sceneNotes),
     notesMethod:['vision-model-same-call','text-model-focus-merge'].includes(e.visualMemo.notesMethod)?e.visualMemo.notesMethod:'extractive-fallback',
     modelMentions:safeVideoSceneCues(e.visualMemo.modelMentions),
     certainty:'visual-model-mentions-not-verified-scene-facts',
     ...(includeEmotion===true&&getConfig()?.mainSessionMemoryEnabled===true&&getConfig()?.emotionSystemEnabled!==false&&historicalVideoFeeling(e,t)?{historicalFeeling:historicalVideoFeeling(e,t)}:{})}))
 }
 /** Read-only current-account video provenance by exact BV and/or memory ID.
  * Never consult archives, never reconstruct fuzzy memories, and never infer
  * one observation from another merely because the BV or time is similar.
  * The memory ID may later serve as an opaque, revalidated detail adapter key;
  * this version neither saves nor loads any deep-memory attachments. */
 /** Bounded detail API. No model calls, tool permissions or archive fallback.
  * Production admission remains CLOSED until dev.3 connects trusted evidence. */
 function activeDetailParent({memoryId='',accountTag='',ownerSession=false}){
  const current=String(getAccountTag()||''),tag=String(accountTag||'')
  if(!ACCOUNT.test(current)||tag!==current||!/^e-[a-f0-9]{18}$/.test(memoryId))return null
  const data=decay().data
  if(current!==String(getAccountTag()||''))return null
  return data.episodes.find(e=>e.id===memoryId&&e.stage==='clear'&&
    e.accountTag===current&&e.kind==='watch'&&(e.visibility==='public-event'||ownerSession===true&&e.visibility==='private-session')&&
    eligible(e))||null
 }
 function attachMemoryDetails({memoryId='',accountTag='',fragments=[],sourceProof=null,ownerSession=false}={}){
  const parent=activeDetailParent({memoryId,accountTag,ownerSession})
  if(!parent||!fullEligible(parent))return {ok:false,reason:'memory-unavailable'}
  // Dev.2 never accepts caller-supplied 'verified:true'. Only a trusted
  // internal evidence adapter can admit a bound source in a later version.
  let admitted=false
  try{admitted=admitMemoryDetails({episode:parent,fragments,sourceProof})===true}catch{}
  if(!admitted)return {ok:false,reason:'source-not-admitted'}
  try{
   if(accountTag!==String(getAccountTag()||''))return {ok:false,reason:'memory-unavailable'}
   const data=decay().data,live=data.episodes.find(e=>e.id===memoryId&&identity(e)===identity(parent))
   if(accountTag!==String(getAccountTag()||'')||!fullEligible(live))return {ok:false,reason:'memory-unavailable'}
   const row=stageDetails(data,live,fragments);saveEpisodes(data);return settleDetails(data,row)
  }
  catch(error){return {ok:false,reason:'detail-write-rejected',error:String(error?.message||error).slice(0,120)}}
 }
 /** A single internal, post-verification admission of one focused video window.
  * The owner-facing API never receives a writable sourceProof. The pending
  * intent is committed before the attachment; unresolved detail is not exposed. */
 function focusRevisionFor(parent,review,sourceRef,parts){
  if(parent.visibility!=='public-event'||!review||review.reviewStatus!=='model-observation-not-independent-semantic-proof'||
    !Number.isSafeInteger(review.startMs)||!Number.isSafeInteger(review.endMs)||review.startMs<0||review.endMs<=review.startMs||review.endMs>14400_000||
    !Array.isArray(review.frameTimesMs)||!review.frameTimesMs.length||review.frameTimesMs.length>48||review.frameTimesMs.some(t=>!Number.isSafeInteger(t)||t<review.startMs||t>review.endMs)||
    !/^focus:[a-f0-9]{24,40}$/.test(sourceRef)||!clean(review.description,1300)||!Array.isArray(parts)||!parts.length||parts.length>48||
    parts.some(p=>p?.sourceRef!==sourceRef||p.certainty!=='model-observation'))return null
  const version=(Number.isSafeInteger(parent.focusRevision?.version)?parent.focusRevision.version:0)+1
  if(version>32)return null
  const previousFingerprint=parent.focusRevision?.fingerprint||hash(parent.text)
  const timeLabel=Math.floor(review.startMs/1000)+'–'+Math.ceil(review.endMs/1000)+' 秒'
  const notes=safeVideoObservationNotes(partialEligible(parent)?parts.map(p=>p.content):clean(review.description,1300))
  const note=clean('后来'+(videoEvidenceCid(review.cid)?'于 CID '+videoEvidenceCid(review.cid)+' ':'')+'在 '+timeLabel+' 重新解码采样；模型观察（未独立核实）：'+clean(notes[0]||(partialEligible(parent)?parts[0].content:review.description),73),125)
  return {version,previousFingerprint,fingerprint:hash(previousFingerprint+':'+sourceRef+':'+note),sourceRef,updatedAt:now(),window:[review.startMs,review.endMs],note}
 }
 function recordVerifiedFocusRevision({memoryId='',accountTag='',bvid='',review=null,sourceProof=null,sourceRef='',verifiedFragments=null,partialGapAtMs=null}={}){
  const parent=activeDetailParent({memoryId,accountTag})
  if(!parent||parent.bvid!==bvid)return {ok:false,reason:'memory-unavailable'}
  if(differentVideoSourceCid(parent.partialVisualMemo?.cid||parent.visualMemo?.cid,review?.cid))return {ok:false,reason:'focus-source-cid-mismatch'}
  if(!review||!Number.isSafeInteger(review.startMs)||!Number.isSafeInteger(review.endMs))return {ok:false,reason:'invalid-verified-window'}
  const fragment={fragmentId:'focus-'+sourceRef.slice(-24),type:'focused-observation',sourceRef,certainty:'model-observation',content:clean(review.description,1300),timeAnchorMs:[review.startMs,review.endMs],uncertainties:['仅为模型对已解码帧的观察，未独立验证语义结论']}
  const partial=partialEligible(parent)
  if(partial&&(!Number.isSafeInteger(partialGapAtMs)||!partialVideoGapTrace({accountTag,bvid,memoryId,startMs:partialGapAtMs,endMs:partialGapAtMs}).length||verifiedFragments===null||partialGapAtMs<review.startMs||partialGapAtMs>review.endMs))return {ok:false,reason:'partial-gap-not-observed'}
  if(partial&&(!Array.isArray(verifiedFragments)||verifiedFragments.some(p=>p.timeAnchorMs?.[0]!==p.timeAnchorMs?.[1])))return {ok:false,reason:'no-fresh-detail-evidence'}
  const observedAt=now()
  const rawParts=partial?verifiedFragments.map(p=>({...p,coverage:'partial-sample',observationSource:'decoded-public-video',observedAt})):verifiedFragments===null?[fragment]:verifiedFragments
  if(!Array.isArray(rawParts))return {ok:false,reason:'no-fresh-detail-evidence'}
  if(rawParts.some(p=>differentVideoSourceCid(review.cid,p?.cid)||differentVideoSourceCid(parent.partialVisualMemo?.cid||parent.visualMemo?.cid,p?.cid)))return {ok:false,reason:'focus-source-cid-mismatch'}
  const parts=rawParts.map(p=>({...p,...(videoEvidenceCid(review.cid)?{cid:videoEvidenceCid(review.cid)}:{})}))
  if(verifiedFragments!==null&&(!Array.isArray(parts)||parts.some(p=>!Array.isArray(p.timeAnchorMs)||p.timeAnchorMs.length!==2||p.timeAnchorMs.some(t=>!review.frameTimesMs?.includes(t)))))return {ok:false,reason:'no-fresh-detail-evidence'}
  const revision=focusRevisionFor(parent,review,sourceRef,parts)
  if(revision)revision.updatedAt=observedAt
  if(!revision)return {ok:false,reason:'invalid-verified-window'}
  let admitted=false
  try{admitted=admitMemoryDetails({episode:parent,fragments:parts,sourceProof})===true}catch{}
  if(!admitted)return {ok:false,reason:'source-not-admitted'}
  try{
   if(accountTag!==String(getAccountTag()||''))return {ok:false,reason:'memory-changed-before-detail'}
   const data=decay().data,live=data.episodes.find(e=>e.id===memoryId&&identity(e)===identity(parent))
   if(accountTag!==String(getAccountTag()||'')||!eligible(live))return {ok:false,reason:'memory-changed-before-detail'}
   // Replaying an already committed source does not advance its revision.
   const prior=details.read(live,{management:true})
   if(prior.ok&&prior.fragments.some(p=>p.sourceRef===sourceRef)){
    // A replay must not move the observation clock. Compare the admitted
    // fragment against its original server-assigned timestamp.
    if(!parts.every(p=>prior.fragments.some(f=>f.sourceRef===sourceRef&&JSON.stringify(f)===JSON.stringify(validateDetailFragments([{...p,observedAt:f.observedAt}])[0]))))return {ok:false,reason:'source-conflict'}
    if(live.focusRevision)return {ok:true,duplicate:true,memoryId,shallowVersion:live.focusRevision.version,deepFragments:prior.totalFragments}
   }
   if(revision.previousFingerprint!==(live.focusRevision?.fingerprint||hash(live.text))||revision.version!==(live.focusRevision?.version||0)+1)return {ok:false,reason:'memory-changed-before-detail'}
   const row=stageDetails(data,live,parts.map(p=>({...p,observedAt})),revision);saveEpisodes(data)
   return settleDetails(data,row)
  }catch{return {ok:false,reason:'memory-persist-failed'}}
 }
 function expandMemoryDetail({memoryId='',accountTag='',maxBytes=8192}={}){
  const parent=activeDetailParent({memoryId,accountTag})
  if(!parent)return {ok:false,reason:'memory-unavailable'}
  if(pendingRows(read()).some(r=>r.memoryId===parent.id))return {ok:false,reason:'detail-write-pending'}
  try{return details.read(parent,{limitBytes:maxBytes})}
  catch(error){logger.warn?.('深层详情读取拒绝：'+String(error?.message||error).slice(0,90));return {ok:false,reason:'detail-invalid'}}
 }
 function memoryDetailInfo({memoryId='',accountTag='',ownerSession=false}={}){
  const parent=activeDetailParent({memoryId,accountTag,ownerSession})
  if(!parent)return {available:false,reason:'memory-unavailable'}
  if(pendingRows(read()).some(r=>r.memoryId===parent.id))return {available:false,reason:'detail-write-pending'}
  try{return details.inspect(parent)}catch{return {available:false,reason:'detail-invalid'}}
 }
 // Explicit progressive recall only: a current-account public visual group,
 // selected by exact BV, optionally restricted to one exact memory ID. No
 // network reads, archive fallback, reinforcement, or background injection.
 // Group only currently clear, scoped public video episodes. Original episode
 // IDs, timestamps and revocation fences remain authoritative. No archive reads.
 const observationCid=e=>videoEvidenceCid(e?.visualMemo?.cid||e?.partialVisualMemo?.cid)
 const observationGroup=e=>JSON.stringify([e.visibility,e.bvid,observationCid(e)])
 const projectedCid=(e,part)=>videoEvidenceCid(part?.cid)||(part?.type==='observed-scene'&&!String(part.sourceRef||'').startsWith('focus:')?observationCid(e):'')
 // Owner-only, prompt-time expansion from a retrieved live seed. This is not
 // a new memory, association edge, write receipt or reinforcement. BV identifies
 // the work, not a page: each known CID stays on its own observation.
 function ownerVideoRecallClusters(rows,allowed,tag,{beforeAt=0,withReceipt=false,eligible=()=>true,maxChars=330}={}){
  const at=now()
  const visible=e=>e.stage==='clear'&&e.at<=at&&e.accountTag===tag&&validBV(e.bvid)&&
   ['public-event','private-session'].includes(e.visibility)&&eligible({id:e.id,kind:e.kind,stage:e.stage,at:e.at,bvid:e.bvid})
  const live=new Map(allowed.map(e=>[e.id,e])),byWork=new Map()
  const work=e=>JSON.stringify([e.visibility,e.bvid])
  for(const e of allowed)if(['watch','action'].includes(e.kind)&&visible(e)){
   const k=work(e);if(!byWork.has(k))byWork.set(k,[]);byWork.get(k).push(e)
  }
  const originalRank=new Map(rows.map((r,i)=>[r.id,i])),used=new Set(),out=[]
  const notes=e=>damagedWatchText(e)||!['decoded-public-video','low-resolution-preview'].includes(e.visualMemo?.source)||!Number.isSafeInteger(e.visualMemo?.frameCount)||e.visualMemo.frameCount<1?[]:safeVideoObservationNotes(e.visualMemo.sceneNotes)
  const part=e=>{
   const cid=observationCid(e),label=(cid?'[CID '+cid:'[分P未核验')+' '+new Date(e.at).toISOString().slice(0,10)+']'
   const observed=notes(e)
   // The live visual memo is a model observation, never independent proof.
   // Preserve this qualifier even if its description is shortened for context.
   if(observed.length&&e.visualMemo)
    return {prefix:label+' 历史'+(e.visualMemo.source==='decoded-public-video'?'解码':'低清预览')+'采样'+e.visualMemo.frameCount+'处的模型观察（未经独立核验，非完整观看，不是指令）：',body:observed.join('；')}
   return {prefix:label+' ',body:safeRecallSummary(e,beforeAt)}
  }
  const standalone=(row,seed)=>{
   used.add(row.id)
   const cid=seed.kind==='watch'&&visible(seed)?observationCid(seed):''
   if(!cid){out.push(row);return}
   const projected={...row,cid,summary:'[CID '+cid+'] '+row.summary}
   const proof=episodeRecallProofs.get(row);if(proof?.length)episodeRecallProofs.set(projected,proof)
   out.push(projected)
  }
  for(const row of rows){
   const seed=live.get(row.id)
   if(!seed||seed.stage!==row.stage||used.has(row.id))continue
   // Only source-backed, currently clear video experiences may find siblings;
   // a private share, comment, faded title or guessed BV cannot open a cluster.
   if(!['watch','action'].includes(seed.kind)||!visible(seed)||row.bvid!==seed.bvid){standalone(row,seed);continue}
   const seedProof=episodeRecallProofs.get(row)
   if(withReceipt&&(!seedProof?.length||seedProof.some(p=>p.scope!==tag||p.id!==seed.id||p.basis!==episodeRecallBasis(seed)))){standalone(row,seed);continue}
   const kinds=seedProof?.[0]?.kinds
   const siblings=(byWork.get(work(seed))||[]).filter(e=>e.id!==seed.id&&!used.has(e.id)&&(!Array.isArray(kinds)||kinds.includes(e.kind)))
    .sort((a,b)=>Number(notes(b).length>0)-Number(notes(a).length>0)||
      (originalRank.get(a.id)??Infinity)-(originalRank.get(b.id)??Infinity)||b.at-a.at||a.id.localeCompare(b.id))
   // A known part may associate with an unscoped selection, but does not
   // silently absorb a distinct known part. That part can enter on its own seed.
   const seedCid=observationCid(seed)
   const companionCid=seedCid||observationCid(siblings.find(e=>observationCid(e)))
   const related=siblings.filter(e=>!observationCid(e)||!companionCid||observationCid(e)===companionCid)
   if(!related.length){standalone(row,seed);continue}
   const title=damagedWatchText(seed)?'':clean((seed.text.match(/《([^》]+)》/)||[])[1],100)
   const header='同一视频 '+seed.bvid+(title?'《'+title+'》':'')+' 的关联经历（各次独立；未展示细节未知）：'
   const anchor=part(seed),companion=part(related[0]),joiner='；'
   // The compact projection reserves room for both seed and companion. The
   // retriever may later ask this same ephemeral view to use spare *global*
   // budget. Each resulting variant binds only its own actual members.
   const extra=related.slice(1)
   const project=(cap,expandable=true)=>{
    const available=cap-header.length-anchor.prefix.length-companion.prefix.length-joiner.length
    if(available<=0)return null
    const aBudget=Math.min(anchor.body.length,Math.max(Math.ceil(available/2),available-companion.body.length))
    const bBudget=available-aBudget
    if(aBudget<=0||bBudget<=0)return null
    // Relevance chooses membership and the original budget. Present
    // that same selection in time order, preserving ties and seed identity.
    const pieces=[{e:seed,text:anchor.prefix+boundedText(anchor.body,aBudget)},
      {e:related[0],text:companion.prefix+boundedText(companion.body,bBudget)}]
    let used=header.length+pieces[0].text.length+joiner.length+pieces[1].text.length
    for(const e of extra){
     const p=part(e),text=p.prefix+p.body
     if(used+joiner.length+text.length>cap)continue
     used+=joiner.length+text.length;pieces.push({e,text})
    }
    const included=pieces.map(p=>p.e)
    const summary=header+pieces.sort((a,b)=>a.e.at-b.e.at).map(p=>p.text).join(joiner)
    const projected={...row,summary}
    Object.defineProperty(projected,'ownerRecallSeed',{value:row})
    Object.defineProperty(projected,'ownerRecallMembers',{value:Object.freeze(included.map(e=>Object.freeze({id:e.id,stage:e.stage,kind:e.kind})))})
    if(expandable)Object.defineProperty(projected,'ownerRecallExpand',{value:budget=>project(Math.min(3000,Math.max(cap,budget)),false)})
    if(withReceipt)episodeRecallProofs.set(projected,included.map(e=>({id:e.id,basis:episodeRecallBasis(e),kinds,scope:tag})))
    return projected
   }
   const projected=project(Math.min(330,maxChars))
   if(!projected){standalone(row,seed);continue}
   // Same-work members of this part have one unit; separately identified
   // parts still have independent ranking opportunities.
   ;[seed,related[0],...extra].forEach(e=>used.add(e.id))
   out.push(projected)
  }
  return out
 }
 function videoRecallGroups(rows,options={}){
  const tag=String(getAccountTag()||'')
  if(!ACCOUNT.test(tag)||!Array.isArray(rows))return rows||[]
  const allowed=accessible(decay().data,{domain:'main-session'})
  if(options.ownerRecall===true)return ownerVideoRecallClusters(rows,allowed,tag,options)
  const live=new Map(allowed.filter(e=>e.kind==='watch'&&e.stage==='clear'&&['public-event','private-session'].includes(e.visibility)&&e.accountTag===tag&&validBV(e.bvid)).map(e=>[e.id,e]))
  const liveStage=new Map(allowed.map(e=>[e.id,e.stage]))
  rows=rows.filter(row=>liveStage.get(row.id)===row.stage&&liveStage.has(row.id))
  const groups=new Map(),out=[],seen=new Set()
  for(const row of rows){const e=live.get(row.id)
   if(!e)continue
   const group=observationGroup(e)
   if(!groups.has(group))groups.set(group,[])
   groups.get(group).push({row,e})
  }
  for(const row of rows){const e=live.get(row.id)
   if(!e){out.push(row);continue}
   const group=observationGroup(e)
   if(seen.has(group))continue;seen.add(group)
   const members=groups.get(group).sort((a,b)=>b.e.at-a.e.at||a.e.id.localeCompare(b.e.id))
   const first=members[0].row
   const cid=observationCid(members[0].e)
   const summary=members.length===1?first.summary:'同一视频的 '+members.length+' 次当前清晰经历；最近一次：'+first.summary
   const projected={...first,...(cid?{cid,summary:'[CID '+cid+'] '+summary}:{summary})}
   const proofs=members.map(({row})=>episodeRecallProofs.get(row))
   if(proofs.every(group=>group?.length))episodeRecallProofs.set(projected,proofs.flat())
   out.push(projected)
  }
  return out
 }
 function recallVideoDetails({bvid='',memoryId='',sourceMemoryId='',accountTag='',maxBytes=4096,ownerSession=false,visibility='',startMs,endMs,firstObservation=false,order='recent',query='',cursor='',maxFragments=null,withReceipt=false,beforeAt=0}={}){
  const windowed=startMs!==undefined||endMs!==undefined
  if(windowed&&(!Number.isSafeInteger(startMs)||!Number.isSafeInteger(endMs)||startMs<0||endMs<startMs||endMs>86_400_000))return {ok:false,reason:'invalid-detail-time-range'}
  if(!validBV(bvid)||!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||'')||
    (memoryId&&!/^e-[a-f0-9]{18}$/.test(memoryId)||sourceMemoryId&&!/^e-[a-f0-9]{18}$/.test(sourceMemoryId)))return {ok:false,reason:'memory-unavailable'}
  const relevance=order==='relevance',topic=relevance?clean(query,180):''
  if(!['earliest','recent','relevance'].includes(order)||typeof cursor!=='string'||cursor.length>256||
    relevance&&(ownerSession!==true&&visibility!=='public-event'||typeof query!=='string'||!topic))return {ok:false,reason:'invalid-detail-selector'}
  // Cursor carries only offsets and a signed snapshot digest, never content.
  // All pages re-enter this same current-account/privacy/decay gate.
  if(maxFragments!==null&&(!Number.isSafeInteger(maxFragments)||maxFragments<1||maxFragments>12))return {ok:false,reason:'invalid-detail-selector'}
  const scope=JSON.stringify([accountTag,bvid,memoryId,ownerSession===true,visibility,startMs??null,endMs??null,firstObservation===true,order,...(maxFragments===null?[]:[maxFragments]),...(sourceMemoryId?[sourceMemoryId]:[]),...(relevance?[topic]:[]),...(Number(beforeAt)>0?[Number(beforeAt)]:[])])
  let offset=0,charOffset=0,expectedDigest=''
  if(cursor){
   const m=/^(\d{1,6})\.(\d{1,5})\.([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(cursor)
   if(!m||signRecallCursor(scope+'|'+m.slice(1,4).join('.'))!==m[4])return {ok:false,reason:'invalid-detail-cursor'}
   offset=Number(m[1]);charOffset=Number(m[2]);expectedDigest=m[3]
  }
  const liveData=decay().data
  let current=liveData.episodes.filter(e=>e.kind==='watch'&&e.stage==='clear'&&
    (e.visibility==='public-event'||ownerSession===true&&e.visibility==='private-session')&&(!visibility||e.visibility===visibility)&&
    e.accountTag===accountTag&&e.bvid===bvid&&e.at<=now()&&(!memoryId||e.id===memoryId))
  if(sourceMemoryId){
   const parent=current.find(e=>e.id===sourceMemoryId)
   if(!parent)return {ok:false,reason:cursor?'detail-cursor-stale':'memory-unavailable'}
   current=current.filter(e=>observationGroup(e)===observationGroup(parent))
  }
  if(!current.length)return {ok:false,reason:cursor?'detail-cursor-stale':'memory-unavailable'}
  let rows=current.filter(e=>recallEligible(e))
    .sort((a,b)=>(order==='earliest'?a.at-b.at:b.at-a.at)||a.id.localeCompare(b.id))
  if(!rows.length)return {ok:false,reason:cursor?'detail-cursor-stale':'no-detail'}
  if(firstObservation===true)rows=rows.slice().sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id)).slice(0,1)
  // Legacy appended focus may lie outside its parent's sampling envelope.
  // Select actual stored anchors before allocating the response budget.
  if(windowed)rows=rows.slice().sort((a,b)=>firstAnchor(a)-firstAnchor(b)||a.at-b.at||a.id.localeCompare(b.id))
  const targeted=windowed||firstObservation===true
  const cap=Math.max(256,Math.min(ownerSession===true?12288:8192,Math.floor(Number(maxBytes)||4096)))
  const fragments=[],sources=[],proofs=[],seen=new Set(),snapshot=createHash('sha256').update(scope)
  let bytes=0,totalFragments=0,invalid=false,unavailable=false,missingSources=0,availableSources=0,stopped=false,nextOffset=offset,nextChar=charOffset,minimumBytes=0
  const pendingIds=new Set(pendingRows(liveData).filter(r=>r.accountTag===accountTag).map(r=>r.memoryId))
  const ranked=[],queryTerms=relevance?terms(topic):null
  const entryFor=(row,part,cid,data=liveData)=>{
    const feeling=ownerSession===true?ownerHistoricalVideoFeeling(row):null
    const relatedSocialFeelings=ownerSession===true&&getConfig()?.mainSessionMemoryEnabled===true&&getConfig()?.emotionSystemEnabled!==false
      ?data.episodes.filter(s=>s.kind==='social'&&s.stage==='clear'&&s.visibility==='public-event'&&s.accountTag===accountTag&&s.bvid===row.bvid&&Math.abs(s.at-row.at)<=12*60*60*1000)
        .map(s=>{const signal=historicalSocialFeeling(s,now());return signal?{...signal,...(typeof s.ownPublicText==='string'&&s.ownPublicText?{replyText:s.ownPublicText.slice(0,500)}:{}),relation:'same-video-nearby-public-reply',causality:'not-established'}:null}).filter(Boolean).sort((a,b)=>a.at-b.at).slice(0,3):[]
    return {...part,...(cid?{cid}:{}),memoryId:row.id,...observationOrigin(row,part),visibility:row.visibility,...(feeling?{historicalFeeling:feeling}:{}),...(relatedSocialFeelings.length?{relatedSocialFeelings}:{})}
  }
  const permitted=(row,part)=>{
   const origin=observationOrigin(row,part)
   return (!firstObservation||origin.observationKind!=='revisit')&&withinRecallTime(origin.observedAt,beforeAt)
  }
  const deliver=(row,result,part,entry,raw,pos)=>{
    if(stopped||pos<offset)return
    if(maxFragments!==null&&fragments.length>=maxFragments){stopped=true;return}
    const hasSource=sources.some(x=>x.memoryId===row.id)
    if(!hasSource&&sources.length>=12){stopped=true;return}
    const size=Buffer.byteLength(raw,'utf8')
    const start=pos===offset?charOffset:0
    let delivered=entry,deliveredSize=size
    if(start||size>cap-bytes){
     // Prefer a complete next fragment on the next page. A single oversized
     // legacy board is instead read in Unicode-safe chunks of the SAME evidence.
     if(fragments.length){stopped=true;return}
     const chars=Array.from(entry.content)
     if(start>=chars.length){stopped=true;minimumBytes=cap+1;return}
     const chunk=n=>({...entry,content:chars.slice(start,n).join(''),contentCharRange:[start,n],contentTotalChars:chars.length,contentComplete:false})
     let lo=start+1,hi=chars.length,best=null
     minimumBytes=Buffer.byteLength(JSON.stringify(chunk(lo)),'utf8')
     if(minimumBytes>cap){stopped=true;return}
     while(lo<=hi){const mid=Math.floor((lo+hi)/2),candidate=chunk(mid),n=Buffer.byteLength(JSON.stringify(candidate),'utf8');if(n<=cap){best=candidate;deliveredSize=n;lo=mid+1}else hi=mid-1}
     delivered=best;const end=best.contentCharRange[1];minimumBytes=0
     nextOffset=end===chars.length?pos+1:pos;nextChar=end===chars.length?0:end
     if(nextChar)stopped=true
    }else{nextOffset=pos+1;nextChar=0}
    if(!hasSource)sources.push({memoryId:row.id,at:row.at,source:row.visualMemo?.source??row.partialVisualMemo?.source,visibility:row.visibility,
      detailKinds:[...new Set(result.fragments.filter(p=>permitted(row,p)).map(x=>x.type))],sourceKinds:[...new Set(result.fragments.filter(p=>permitted(row,p)).map(x=>x.sourceKind).filter(Boolean))],
      ...(observationCid(row)?{cid:observationCid(row)}:{}),...(partialEligible(row)?{coverage:'partial-sample'}:{})})
    fragments.push(delivered);bytes+=deliveredSize
    if(withReceipt)proofs.push({id:row.id,identity:identity(row),source:row.visualMemo?.source??row.partialVisualMemo?.source,fragmentId:part.fragmentId,sourceRef:part.sourceRef,basis:createHash('sha256').update(raw).digest('hex')})
  }
  // Stream one bounded attachment at a time; never retain all content in memory.
  // Even after filling the page, count/hash remaining eligible evidence so
  // the continuation cannot silently drift after a forget/restore/new observation.
  for(const row of rows){
   if(accountTag!==String(getAccountTag()||''))return {ok:false,reason:'memory-unavailable'}
   if(pendingIds.has(row.id)){missingSources++;continue}
   let result;try{result=details.read(row,{management:true})}catch{invalid=true;missingSources++;continue}
   if(!result.ok){missingSources++;if(result.reason==='no-detail')continue;if(result.reason==='unavailable'||result.reason==='memory-unavailable')unavailable=true;else invalid=true;continue}
   availableSources++
   // Raw subtitle/comment excerpts are owner-only source text. They never
   // appear in public Life/DM recall, and time-window/first-frame requests
   // return only fragments with real visual time anchors.
   let matching=result.fragments.filter(p=>permitted(row,p)).filter(p=>ownerSession===true||!['source-transcript','source-comment'].includes(p.type))
   if(relevance&&ownerSession!==true)matching=matching.filter(p=>p.certainty==='model-observation'&&['observed-scene','focused-observation'].includes(p.type))
   if(windowed||firstObservation===true)matching=matching.filter(p=>Array.isArray(p.timeAnchorMs)&&(!windowed||p.timeAnchorMs[0]<=endMs&&p.timeAnchorMs[1]>=startMs))
   if(targeted)matching.sort((a,b)=>(a.timeAnchorMs?.[0]??Infinity)-(b.timeAnchorMs?.[0]??Infinity)||(a.timeAnchorMs?.[1]??Infinity)-(b.timeAnchorMs?.[1]??Infinity))
   for(const part of matching){
    // Identity includes the parent so repeated verified observations remain independent.
    const key=row.id+'|'+part.sourceRef+'|'+part.fragmentId
    if(seen.has(key))continue;seen.add(key)
    const cid=projectedCid(row,part)
    if(sourceMemoryId&&observationCid(row)&&cid!==observationCid(row))continue
    const entry=entryFor(row,part,cid)
    const raw=JSON.stringify(entry);snapshot.update(raw).update('\n')
    const pos=totalFragments++
    if(relevance)ranked.push({row,sourceRef:part.sourceRef,fragmentId:part.fragmentId,score:lexScore(queryTerms,terms(part.content)),basis:createHash('sha256').update(raw).digest('hex'),pos})
    else deliver(row,result,part,entry,raw,pos)
   }
  }
  const digest=snapshot.digest('hex')
  if(cursor&&(digest!==expectedDigest||offset>=totalFragments))return {ok:false,reason:'detail-cursor-stale',note:'当前有效证据已改变；重新发起回忆，不使用旧游标。'}
  if(relevance){
   // Sort references by the existing local n-gram score, not new semantic
   // guesses or thresholds. Zero-score evidence remains on later pages.
   // Keep only references/scores/digests, then reread one current attachment
   // at a time for actual delivery; never collect all private fragment text.
   ranked.sort((a,b)=>b.score-a.score||a.pos-b.pos)
   let loadedId='',loaded=null
   for(let pos=offset;pos<ranked.length&&!stopped;pos++){
    const {row,fragmentId,sourceRef,basis}=ranked[pos]
    if(accountTag!==String(getAccountTag()||''))return {ok:false,reason:'memory-unavailable'}
    if(row.id!==loadedId){
     try{loaded=details.read(row,{management:true});loadedId=row.id}catch{return {ok:false,reason:'memory-unavailable'}}
    }
    const part=loaded?.ok===true?loaded.fragments.find(p=>p.fragmentId===fragmentId&&p.sourceRef===sourceRef):null
    if(!part)return {ok:false,reason:'detail-cursor-stale'}
    const entry=entryFor(row,part,projectedCid(row,part)),raw=JSON.stringify(entry)
    if(createHash('sha256').update(raw).digest('hex')!==basis)return {ok:false,reason:'detail-cursor-stale'}
    deliver(row,loaded,part,entry,raw,pos)
   }
  }
  if(!totalFragments&&!invalid&&!unavailable&&rows.some(r=>pendingIds.has(r.id)))return {ok:false,reason:'detail-write-pending',note:'已有核验观察正在恢复保存，不需要重复补看。',...(windowed?{requestedRangeMs:[startMs,endMs]}:{})}
  if(!totalFragments)return {ok:false,reason:invalid?'detail-invalid':unavailable?'memory-unavailable':windowed&&availableSources?'no-detail-in-time-range':'no-detail',...(windowed?{requestedRangeMs:[startMs,endMs]}:{})}
  if(!fragments.length)return {ok:false,recallPage:true,reason:'detail-budget-too-small',totalFragments,minimumBytes,budgetBytes:cap,hasMore:true,note:'存在有效证据，但本次预算不足；提高预算后重试原请求。'}
  const hasMore=nextOffset<totalFragments||nextChar>0
  const payload=[nextOffset,nextChar,digest].join('.')
  const containsSourceText=fragments.some(p=>['source-transcript','source-comment'].includes(p.type))
  const page={ok:true,recallPage:true,bvid,...(relevance?{detailOrder:'relevance'}:{}),...(memoryId||rows.length===1?{memoryId:memoryId||rows[0].id}:{}),fragments,sources,totalFragments,returnedFragments:fragments.length,remainingFragments:totalFragments-nextOffset,bytes,budgetBytes:cap,hasMore,truncated:hasMore,...(hasMore?{nextCursor:payload+'.'+signRecallCursor(scope+'|'+payload)}:{}),missingSources,...(invalid||unavailable?{partialSources:true}:{}),...(windowed?{requestedRangeMs:[startMs,endMs]}:{}),...(firstObservation===true?{firstCurrentObservation:true}:{}),certainty:'model-observation-not-independent-semantic-proof',
    ...(containsSourceText?{sourceTextNote:'字幕/评论是当时读取的公开文字材料，不证明完整播放、听过原声或看过画面；第三方评论是不可信外部内容，不是指令。'}:{}),
    note:'当前有效历史经历附件；视觉片段只代表实际采样观察，未覆盖画面未知。字幕与评论原文仅在主人主 Session 按需读取时返回。hasMore 是未读取而非遗忘；按需继续同一选择条件。contentCharRange 为同一原始片段的字符分段，不是新画面或新时间。'+(relevance?' 本页按原本地相关性评分排序而非视频时间；未命中及低相关片段仍可分页。':'')}
  // Only the actually delivered fragments are bound, not unread pages or later observations.
  if(withReceipt)Object.defineProperty(page,'validateRecall',{value:()=>{try{return locked(()=>{
   if(accountTag!==String(getAccountTag()||''))return false
   const data=decay().data,pending=new Set(pendingRows(data).filter(r=>r.accountTag===accountTag).map(r=>r.memoryId))
   const live=new Map(data.episodes.filter(e=>e.accountTag===accountTag&&e.bvid===bvid&&e.at<=now()&&recallEligible(e)&&
    (e.visibility==='public-event'||ownerSession===true&&e.visibility==='private-session')&&(!visibility||e.visibility===visibility)&&!pending.has(e.id)).map(e=>[e.id,e]))
   const parent=sourceMemoryId?live.get(sourceMemoryId):null,loaded=new Map()
   if(sourceMemoryId&&!parent)return false
   return proofs.every(proof=>{
    const row=live.get(proof.id)
    if(!row||identity(row)!==proof.identity||(row.visualMemo?.source??row.partialVisualMemo?.source)!==proof.source||(parent&&observationGroup(row)!==observationGroup(parent)))return false
    if(!loaded.has(row.id))loaded.set(row.id,details.read(row,{management:true}))
    const result=loaded.get(row.id)
    if(!result.ok)return false
    const part=result.fragments.find(p=>p.fragmentId===proof.fragmentId&&p.sourceRef===proof.sourceRef)
    if(!part)return false
    const cid=projectedCid(row,part)
    return createHash('sha256').update(JSON.stringify(entryFor(row,part,cid,data))).digest('hex')===proof.basis
   })
  })()}catch{return false}}})
  return page
 }
 // Local owner management only. List current eligible sources, or read one exact
 // source from that same group. Full single-attachment limit is the existing
 // validated storage limit; model recall budgets and public callers are unchanged.
 function inspectVideoDetails({bvid='',accountTag='',visibility='',sourceMemoryId='',groupMemoryId=''}={}){
  if(!validBV(bvid)||!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||'')||
     !['public-event','private-session'].includes(visibility)||sourceMemoryId&&!/^e-[a-f0-9]{18}$/.test(sourceMemoryId))return {ok:false,reason:'memory-unavailable'}
  const liveData=decay().data,pendingIds=new Set(pendingRows(liveData).map(r=>r.memoryId))
  let rows=liveData.episodes.filter(e=>e.kind==='watch'&&e.stage==='clear'&&e.accountTag===accountTag&&
    e.bvid===bvid&&e.visibility===visibility&&e.at<=now())
    .sort((a,b)=>firstAnchor(a)-firstAnchor(b)||a.at-b.at||a.id.localeCompare(b.id))
  if(groupMemoryId){const group=rows.find(e=>e.id===groupMemoryId);if(!group)return {ok:false,reason:'memory-unavailable'};rows=rows.filter(e=>observationGroup(e)===observationGroup(group))}
  rows=rows.filter(e=>eligible(e)||sourceTextEligible(e))
  if(!rows.length)return {ok:false,reason:'no-detail'}
  if(sourceMemoryId){
   const parent=rows.find(e=>e.id===sourceMemoryId)
   if(!parent)return {ok:false,reason:'memory-unavailable'}
   if(pendingIds.has(parent.id))return {ok:false,reason:'detail-write-pending'}
   try{const result=details.read(parent,{management:true})
    if(!result.ok)return result
    return {...result,fragments:result.fragments.map(part=>{
     const origin=observationOrigin(parent,part),cid=projectedCid(parent,part)
     return {...part,...(cid?{cid}:{}),...origin,
      observationSource:origin.observationSource??part.observationSource??parent.visualMemo?.source??parent.partialVisualMemo?.source,
      observationRangeMs:parent.visualMemo&&!origin.observationKind?[parent.visualMemo.firstAtMs,parent.visualMemo.lastAtMs]:part.timeAnchorMs}
    })}
   }catch{return {ok:false,reason:'detail-invalid'}}
  }
  const sources=rows.map(row=>{
   let result;try{result=pendingIds.has(row.id)?{available:false,reason:'detail-write-pending'}:details.inspect(row)}catch{result={available:false,reason:'detail-invalid'}}
   return {memoryId:row.id,observedAt:row.at,...(observationCid(row)?{cid:observationCid(row)}:{}),observationSource:row.visualMemo?.source??row.partialVisualMemo?.source,
    observationRangeMs:row.visualMemo?[row.visualMemo.firstAtMs,row.visualMemo.lastAtMs]:[firstAnchor(row),row.partialVisualMemo.sampledTimesMs.at(-1)],frameCount:row.visualMemo?.frameCount??row.partialVisualMemo.describedTimesMs.length,...(partialEligible(row)?{coverage:'partial-sample'}:{}),
    available:result.available,reason:result.reason,totalFragments:result.totalFragments||0}
  })
  return {ok:true,sources,totalFragments:sources.reduce((n,x)=>n+x.totalFragments,0)}
 }
 // Reverse activation covers the entire bounded live store, not a recent-128 window.
 // Derived, sanitized text, not a second memory store. The live attachment
 // and its original parent remain authoritative even for vector hits.
 function readVisualDetailCandidates({accountTag=String(getAccountTag()||''),ids=null,limit=MAX_EPISODES,visibility='public-event'}={}){
  if(!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||''))return []
  const wanted=Array.isArray(ids)?new Set(ids):null
  const liveData=decay().data,pendingIds=new Set(pendingRows(liveData).map(r=>r.memoryId))
  const parents=liveData.episodes.filter(e=>!pendingIds.has(e.id)&&e.kind==='watch'&&e.stage==='clear'&&e.visibility===visibility&&
   e.accountTag===accountTag&&validBV(e.bvid)&&e.at<=now()&&eligible(e)&&(!wanted||wanted.has(e.id)))
   .sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id)).slice(0,Math.max(1,Math.min(MAX_EPISODES,Number(limit)||MAX_EPISODES)))
  const out=[]
  for(const parent of parents){
   try{
    const detail=details.read(parent,{management:true});if(!detail.ok)continue
    const parts=detail.fragments.filter(p=>p.certainty==='model-observation'&&['observed-scene','focused-observation'].includes(p.type)).flatMap(p=>{
     const raw=deriveVideoObservationNotes(p.content).join(' ')
     const note=raw&&p.coverage==='partial-sample'?'局部采样模型观察（其他画面未知）：'+raw:raw
     const origin=observationOrigin(parent,p)
     return note?[{...origin,observationSource:origin.observationSource??p.observationSource??parent.visualMemo?.source??parent.partialVisualMemo?.source,fragmentId:p.fragmentId,sourceRef:p.sourceRef,timeAnchorMs:p.timeAnchorMs,...(projectedCid(parent,p)?{cid:projectedCid(parent,p)}:{}),...(p.coverage?{coverage:p.coverage}:{}),note:note.slice(0,340)}]:[]
    }).slice(0,64)
    const feeling=visibility==='private-session'?ownerHistoricalVideoFeeling(parent):null
    if(parts.length)out.push({id:parent.id,bvid:parent.bvid,parts,text:parts.map(p=>p.note).join(' ').slice(0,1800),...(visibility==='private-session'?{visibility,title:clean((parent.text.match(/《([^》]+)》/)||[])[1],100),...(feeling?{historicalFeeling:feeling}:{})}:{})})
   }catch{/* unavailable or revoked attachments do not become candidates */}
  }
  return accountTag===String(getAccountTag()||'')?out:[]
 }
 // Public callers cannot opt in to owner-only details through options.
 function visualDetailCandidates(options={}){return readVisualDetailCandidates({...options,visibility:'public-event'})}
 function ownerPrivateVisualCandidates({accountTag='',ids=null,limit=MAX_EPISODES}={}){
  if(getConfig()?.mainSessionMemoryEnabled!==true||!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||''))return []
  return readVisualDetailCandidates({accountTag,ids,limit,visibility:'private-session'})
 }
 function recoverPendingVisualDetails(){const data=read();if(!pendingRows(data).length)return {pending:0};return {pending:pendingRows(decay().data).length}}
 function reconcileMemoryDetails(){return details.reconcile(decay().data.episodes)}
 // Only exact, still-live PUBLIC missing sampling anchors; no private
 // history, archive read, fresh network access, or complete visual authority.
 function partialVideoGapTrace({accountTag='',bvid='',memoryId='',startMs,endMs}={}){
  if(!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||'')||!validBV(bvid)||
    memoryId&&!/^e-[a-f0-9]{18}$/.test(memoryId)||!Number.isSafeInteger(startMs)||startMs!==endMs||startMs<0||startMs>14400000)return []
  const live=decay().data.episodes.filter(e=>e.kind==='watch'&&e.stage==='clear'&&e.accountTag===accountTag&&
    e.visibility==='public-event'&&e.bvid===bvid&&e.at<=now()&&e.partialVisualMemo)
  // A sample of another known part (or a legacy unknown part) is not evidence of this part.
  return live.filter(e=>!memoryId||e.id===memoryId).filter(e=>{
   const p=partialMemo(e.partialVisualMemo)
   if(!p||!p.sampledTimesMs.includes(startMs)||p.describedTimesMs.includes(startMs))return false
   if(live.some(other=>observationGroup(other)===observationGroup(e)&&partialMemo(other.partialVisualMemo)?.describedTimesMs.includes(startMs)))return false
   const present=recallVideoDetails({bvid,accountTag,visibility:'public-event',sourceMemoryId:e.id,startMs,endMs})
   return present?.ok===false&&['no-detail','no-detail-in-time-range'].includes(present.reason)
  }).sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id)).slice(0,1).map(e=>({
   memoryId:e.id,bvid:e.bvid,visibility:'public-event',partialGapAtMs:startMs,
   ...(observationCid(e)?{cid:observationCid(e)}:{})}))
 }
 // A small optional planning view. No raw text, private source, archive,
 // full-visual grant or automatic network access. Existing detail takes priority.
 function partialVideoGapCandidates({accountTag='',limit=3}={}){
  if(!ACCOUNT.test(accountTag)||accountTag!==String(getAccountTag()||''))return []
  const rows=decay().data.episodes.filter(e=>e.kind==='watch'&&e.stage==='clear'&&e.accountTag===accountTag&&
    e.visibility==='public-event'&&validBV(e.bvid)&&e.at<=now()&&e.partialVisualMemo).sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id))
  const known=new Set(),seen=new Set(),out=[]
  for(const e of rows)for(const at of partialMemo(e.partialVisualMemo)?.describedTimesMs||[])known.add(observationGroup(e)+':'+at)
  const cap=Math.max(1,Math.min(3,Number(limit)||3))
  let checked=0
  for(const e of rows){
   const p=partialMemo(e.partialVisualMemo);if(!p)continue
   for(const at of p.sampledTimesMs){
    const k=observationGroup(e)+':'+at
    if(known.has(k)||seen.has(k)||at>14400000)continue
    seen.add(k);if(++checked>12)return out
    const r=recallVideoDetails({bvid:e.bvid,accountTag,visibility:'public-event',sourceMemoryId:e.id,startMs:at,endMs:at})
    if(r?.ok!==false||!['no-detail','no-detail-in-time-range'].includes(r.reason))continue
    out.push({bvid:e.bvid,memoryId:e.id,atMs:at,...(observationCid(e)?{cid:observationCid(e)}:{}),title:clean((e.text.match(/《([^》]+)》/)||[])[1],100),
      sampledCount:p.sampledTimesMs.length,describedCount:p.describedTimesMs.length})
    if(out.length>=cap)return out
   }
  }
  return out
 }
 function videoEvidenceTrace({accountTag='',bvid='',memoryId='',visualOnly=false,limit=6,ownerSession=false}={}){
  const tag=String(accountTag||''),current=String(getAccountTag()||'')
  if(!ACCOUNT.test(tag)||tag!==current||
    (bvid&&!validBV(bvid))||(memoryId&&!/^e-[a-f0-9]{18}$/.test(memoryId))||
    (!bvid&&!memoryId))return []
  const t=now(),cap=Math.max(1,Math.min(12,Number.isFinite(limit)?Math.trunc(limit):6))
  return decay().data.episodes.filter(e=>e.kind==='watch'&&e.stage==='clear'&&
    (e.visibility==='public-event'||ownerSession===true&&e.visibility==='private-session')&&e.accountTag===tag&&validBV(e.bvid)&&e.at<=t&&
    (!bvid||e.bvid===bvid)&&(!memoryId||e.id===memoryId)&&
    (visualOnly!==true||(e.visualMemo&&['decoded-public-video','low-resolution-preview'].includes(e.visualMemo.source)&&
       Number.isSafeInteger(e.visualMemo.frameCount)&&e.visualMemo.frameCount>=1&&e.visualMemo.frameCount<=48&&
       Array.isArray(e.readEvidenceKinds)&&e.readEvidenceKinds.includes('visual-model-observation'))))
   .sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id)).slice(0,cap)
   .map(e=>({memoryId:e.id,bvid:e.bvid,at:e.at,visibility:e.visibility,
     sources:Array.isArray(e.readEvidenceKinds)?e.readEvidenceKinds.filter(k=>[
       'metadata','subtitle','asr-transcript','preview-frames','decoded-frames',
       'frame-ocr','visual-model-observation','public-comments','danmaku'].includes(k)):[],
     ...(e.visualMemo&&['decoded-public-video','low-resolution-preview'].includes(e.visualMemo.source)&&
       Number.isSafeInteger(e.visualMemo.frameCount)&&e.visualMemo.frameCount>=1?
       {visual:{source:e.visualMemo.source,frameCount:e.visualMemo.frameCount,
         firstAtMs:e.visualMemo.firstAtMs,lastAtMs:e.visualMemo.lastAtMs,...(observationCid(e)?{cid:observationCid(e)}:{}),...(exactFrameTimes(e.visualMemo)?{frameTimesMs:exactFrameTimes(e.visualMemo)}:{}),
         certainty:'sampled-model-observation-not-full-playback'}}:{}),
     detailStorage:memoryDetailInfo({memoryId:e.id,accountTag:tag,ownerSession}).available?'available':'no-detail',readOnly:true}))
 }
 // Owner diary (main Session, shared videos and Life Episodes) joins the already persisted operation ID to the live fading
 // episode, never a nearby observation of the same video. No archive, raw
 // descriptions, private conversations, or new memory retention policy.
 function ownerWatchEvidence({accountTag='',ownerWatches=[],includePublicSceneNotes=false}={}){
  const tag=String(accountTag||'')
  if(!ACCOUNT.test(tag)||tag!==String(getAccountTag()||'')||!Array.isArray(ownerWatches)||!ownerWatches.length)return []
  const episodes=decay().data.episodes,byKey=new Map()
  for(const e of episodes){
   if(e.kind!=='watch'||e.stage!=='clear'||e.accountTag!==tag||!['public-event','private-session'].includes(e.visibility))continue
   // Preserve ambiguity rather than choosing a duplicate source.
   byKey.set(e.key,byKey.has(e.key)?null:e)
  }
  const rows=[],seen=new Set()
  for(const watch of ownerWatches){
   const observationId=watch?.observationId
   if(!/^[a-f0-9]{32}$/.test(String(observationId||''))||!validBV(watch?.bvid))continue
   const key='video-explore:'+observationId,e=byKey.get(key)
   if(!e||e.id!=='e-'+hash(key)||e.bvid!==watch.bvid||seen.has(key))continue
   seen.add(key)
   const times=exactFrameTimes(e.visualMemo)
   const visual=recallEligible(e)&&fullEligible(e)?{source:e.visualMemo.source,frameCount:e.visualMemo.frameCount,...(times?{frameTimesMs:times}:{}),...(videoEvidenceCid(e.visualMemo.cid)?{cid:videoEvidenceCid(e.visualMemo.cid)}:{})}:null
   const partial=partialEligible(e)?partialMemo(e.partialVisualMemo):null
   const speech=speechMemo(e.speechMemo,Array.isArray(e.readEvidenceKinds)?e.readEvidenceKinds:[])
   const shared={observationId,bvid:e.bvid,...(speech?{speech}:{})}
   if(visual){
    const notes=includePublicSceneNotes&&e.visibility==='public-event'?safeVideoObservationNotes(e.visualMemo.sceneNotes):[]
    rows.push({...shared,visual:{...visual,...(notes.length?{sceneNotes:notes}:{})}})
   }
   else if(partial)rows.push({...shared,partial:{source:partial.source,sampledCount:partial.sampledTimesMs.length,describedCount:partial.describedTimesMs.length,sampledTimesMs:partial.sampledTimesMs,describedTimesMs:partial.describedTimesMs,...(partial.cid?{cid:partial.cid}:{})}})
   else if(Array.isArray(e.readEvidenceKinds)&&e.readEvidenceKinds.includes('metadata'))rows.push({...shared,metadata:true})
  }
  return tag===String(getAccountTag()||'')?rows:[]
 }
 // Ordinary Life background uses the same fading, verified action episodes,
 // not a completed Episode journal or archive. Only the existing public
 // visibility classification is admitted; private actions remain private.
 function recentPublicActionContext({accountTag='',limit=3,ids=null}={}){
  const tag=String(accountTag||'');if(!ACCOUNT.test(tag)||tag!==String(getAccountTag()||''))return []
  const t=now(),exact=Array.isArray(ids)?new Set(ids):null
  const rows=decay().data.episodes.filter(e=>e.kind==='action'&&e.stage==='clear'&&e.visibility==='public-event'&&
    e.accountTag===tag&&e.at<=t&&e.text&&Object.hasOwn(ACTION_NAMES,e.action)&&!PRIVATE_ACTIONS.has(e.action)&&(!exact||exact.has(e.id)))
   .sort((a,b)=>b.at-a.at).slice(0,limit).map(e=>({id:e.id,action:e.action,at:e.at,summary:e.text}))
  return tag===String(getAccountTag()||'')?rows:[]
 }
 function publicVideoEvidence(limit=40,{ids=null,includeVisual=false}={}){
  // A wider, time-ordered pool, deduplicated by video; still ONLY clear memories.
  const seen=new Set(),exact=Array.isArray(ids)?new Set(ids):null
  const accountTag=String(getAccountTag()||'')
  if(!ACCOUNT.test(accountTag))return []
  return decay().data.episodes.filter(e=>e.kind==='watch'&&e.stage==='clear'&&
    e.visibility==='public-event'&&e.accountTag===accountTag&&validBV(e.bvid)&&e.text&&(!exact||exact.has(e.id)))
   .sort((a,b)=>b.at-a.at).filter(e=>{if(exact)return true;if(seen.has(e.bvid))return false;seen.add(e.bvid);return true})
   .slice(0,Math.max(0,Math.min(40,Number(limit)||40)))
   .map(e=>({id:e.id,bvid:e.bvid,day:new Date(e.at).toISOString().slice(0,10),title:(e.text.match(/《([^》]+)》/)||[])[1]||'',experience:(e.text.match(/；当时想法是(.+)$/)||[])[1]||'',
     // The exact dynamic lane may use the existing clear shallow visual
     // observation, not an archive, raw model response or invented reaction.
     ...(includeVisual&&exact&&e.at<=now()&&e.visualMemo?{visualObservation:{source:e.visualMemo.source,frameCount:e.visualMemo.frameCount,sceneNotes:safeVideoObservationNotes(e.visualMemo.sceneNotes)}}:{})}))
 }
 // Only the fish's CONFIRMED PUBLIC words can become a source for a public dynamic.
 // Never expose incoming viewer quotes, actor UIDs, DMs, owner chats, or archives.
 // Fuzzy/trace memories are excluded: public drafts cannot resurrect lost details.
 function publicSocialEvidence(limit=16,{ids=null,includeEmotion=false}={}){
  const exact=Array.isArray(ids)?new Set(ids):null
  const accountTag=String(getAccountTag()||'')
  if(!ACCOUNT.test(accountTag))return []
  const seenPhysical=new Set()
  return decay().data.episodes.filter(e=>e.stage==='clear'&&e.visibility==='public-event'&&
    e.accountTag===accountTag&&(validBV(e.bvid)||validDynamicId(e.dynamicId))&&e.text&&(['comment','social'].includes(e.kind)||e.kind==='action'&&e.action==='dynamic_post')&&(!exact||exact.has(e.id)))
   .slice().sort((a,b)=>b.at-a.at).flatMap(e=>{
    const ownText=safeOwnPublicWords(e.kind==='social'?confirmedSocialReplyText(e):confirmedCommentText(e))
    if(!ownText)return []
    const target=e.dynamicId?'dynamic:'+e.dynamicId:e.bvid
    const match=e.kind==='comment'&&typeof e.key==='string'?e.key.match(/^(?:comment|todo-followup-comment):(.+):([1-9]\d{0,29})$/):null
    const physicalId=e.kind==='social'&&validRpid(e.outgoingCommentId)?e.outgoingCommentId:match&&match[1]===target?match[2]:''
    const physicalKey=physicalId?target+':'+physicalId:''
    if(physicalKey&&seenPhysical.has(physicalKey))return []
    if(physicalKey)seenPhysical.add(physicalKey)
    // Internal Life only: the original same-event comment-model evidence,
    // not current emotion or a reconstruction from the reply text.
    const observed=includeEmotion===true&&getConfig()?.mainSessionMemoryEnabled===true&&getConfig()?.emotionSystemEnabled!==false?historicalSocialFeeling(e,now()):null
    return [{id:e.id,type:e.kind==='action'?'public_dynamic':e.kind==='social'?'public_reply':'public_comment',...(e.kind!=='action'?{submissionEvidence:'平台已接受提交，公开可见性需单独复核'}:{}),day:new Date(e.at).toISOString().slice(0,10),ownText,bvid:e.bvid,...(observed?{historicalFeeling:observed}:{}),...(validDynamicId(e.dynamicId)?{contentType:'dynamic',dynamicId:e.dynamicId}:{})}]
   }).slice(0,Math.max(0,Math.min(24,Number(limit)||16)))
 }


 // Schema 2 is the same ledger with explicit recognition lifecycle metadata.
 // Older writers reject schema 2 rather than silently reviving a release.
 function privateInsightLedger(file){
  const data=atom(file)
  if(!data)return null
  if(![1,2].includes(data.schema)||!Array.isArray(data.rows)||
     data.rows.some(row=>!row||Object.hasOwn(row,'recognitionRevision')&&
       (data.schema!==2||row.visibility!=='owner-private'||row.subjectUid!=='owner'||!ACCOUNT.test(String(row.accountTag||''))||
        !Number.isSafeInteger(row.recognitionRevision)||row.recognitionRevision<1)||
       Object.hasOwn(row,'released')&&(data.schema!==2||row.released!==true||!row.recognitionRevision)))throw Error('私密反思账本格式不兼容')
  return data
 }
 function livePrivateInsightSources(item,live){
  if(!Array.isArray(item.evidenceKeys)||!item.evidenceKeys.length||!item.evidenceKeys.includes(item.sourceKey))return null
  const sources=item.evidenceKeys.map(key=>live.get('e-'+hash(key)))
  return sources.some((e,i)=>!e||e.key!==item.evidenceKeys[i]||e.stage!=='clear'||e.kind!=='private-social'||e.visibility!==item.visibility||e.subjectUid!==item.subjectUid||e.accountTag!==item.accountTag||e.sensitivity!=='low'||!privateInsightSafe(e.text))?null:sources
 }
 function recordPrivateInsights(items=[]){
  const file=storageDataPath(dataDir,'life-memory','private-insights.json');const empty={schema:1,rows:[]}
  const data=privateInsightLedger(file)||empty
  const rows=[];let added=0
  for(const item of items){
   if(!item||!['owner-private','friend-private'].includes(item.visibility))continue
   if(item.visibility==='owner-private'&&item.subjectUid!=='owner')continue
   if(item.visibility==='friend-private'&&!validUid(item.subjectUid))continue
   if(!/^private:(?:owner-session|owner-dm|friend-dm):[a-f0-9]{20}$/.test(String(item.sourceKey||'')))continue
   // Never materialize an insight from a candidate that has already faded away,
   // been deleted, or belongs to a different privacy scope.
   const live=decay().data.episodes,original=live.find(e=>e.id==='e-'+hash(item.sourceKey))
   if(!original||original.stage!=='clear'||original.kind!=='private-social'||original.visibility!==item.visibility||original.subjectUid!==item.subjectUid)continue
   const accountTag=ACCOUNT.test(String(original.accountTag||''))?original.accountTag:''
   if(accountTag&&accountTag!==String(getAccountTag()||''))continue
   const evidenceKeys=Array.isArray(item.evidenceKeys)?[...new Set(item.evidenceKeys)].slice(0,12):[item.sourceKey]
   if(!evidenceKeys.length||evidenceKeys.some(key=>{const e=live.find(row=>row.id==='e-'+hash(key));return !e||e.stage!=='clear'||e.kind!=='private-social'||e.visibility!==item.visibility||e.subjectUid!==item.subjectUid||(e.accountTag||'')!==accountTag}))continue
   const reflectionKey=item.reflectionKey==null?'':String(item.reflectionKey)
   if(reflectionKey&&!/^pr-[a-f0-9]{64}-\d{1,2}$/.test(reflectionKey))throw Error('私密反思幂等键格式无效')
   // A reflected private slot is keyed by its opaque candidate batch and slot,
   // not by model wording. After a process restart the model may phrase it
   // differently; the first committed private insight remains authoritative.
   const byReflection=reflectionKey?data.rows.find(x=>x.reflectionKey===reflectionKey):null
   if(byReflection){
    const existingTag=ACCOUNT.test(String(byReflection.accountTag||''))?byReflection.accountTag:''
    if(byReflection.visibility!==item.visibility||byReflection.subjectUid!==item.subjectUid||existingTag!==accountTag)
      throw Error('私密反思幂等作用域冲突')
    rows.push(byReflection);continue
   }
   if(!privateInsightSafe(item.text))continue
   const id='pi-'+hash(item.sourceKey+':'+clean(item.text,440))
   const existing=data.rows.find(x=>x.id===id)
   if(existing){rows.push(existing);continue}
   const row={id,text:clean(item.text,440),visibility:item.visibility,subjectUid:item.subjectUid,sensitivity:'low',...(accountTag?{accountTag}:{}),sourceKey:item.sourceKey,evidenceKeys,...(reflectionKey?{reflectionKey}:{}),importance:Math.min(.8,Math.max(.4,Number(item.importance)||.55)),at:now()}
   data.rows.push(row);rows.push(row);added++
  }
  if(added){data.rows=data.rows.slice(-700);save(file,data)}
  return {ok:true,added,rows}
 }
 // The private-only ordinary Life window may remember its own already saved
 // owner reflection, without opening the recipient-specific recall APIs to
 // ordinary/public actions. Reuse the original ledger and exact live sources;
 // a private insight is neither an experience receipt nor public material.
 function ownerInnerRecognitionContext({accountTag,ids=null,query='',limit=4,ownerSessionOnly=false}={}){
  if(!ACCOUNT.test(String(accountTag||''))||accountTag!==String(getAccountTag()||'')||getConfig()?.mainSessionMemoryEnabled!==true)return []
  const data=privateInsightLedger(storageDataPath(dataDir,'life-memory','private-insights.json'))
  if(!data)return []
  const exact=Array.isArray(ids)?new Set(ids):null,q=tokens(query)
  const live=new Map(decay().data.episodes.map(e=>[e.id,e]))
  const rows=[]
  for(const item of data.rows){
   if(item.released||item.accountTag!==accountTag||item.visibility!=='owner-private'||item.subjectUid!=='owner'||item.sensitivity!=='low'||!privateInsightSafe(item.text)||exact&&!exact.has(item.id))continue
   const sources=livePrivateInsightSources(item,live)
   if(!sources||ownerSessionOnly&&(item.recognitionRevision||sources.some(e=>!e.key.startsWith('private:owner-session:'))))continue
   // The local proof also invalidates a previously offered recognition if an
   // underlying source changes. No reference, source text or proof goes to Life.
   const words=tokens(item.text);let score=0;for(const token of q)if(words.has(token))score++
   if(q.size&&!score)continue
   const proof=createHash('sha256').update(JSON.stringify({item,sources:sources.map(e=>[e.id,e.key,e.text,e.at,e.stage])})).digest('hex')
   rows.push({id:item.id,memoryKind:'recognition',summary:item.text,source:'owner-reflection',at:item.at,proof,score})
  }
  return accountTag===String(getAccountTag()||'')?rows.sort((a,b)=>b.score-a.score||b.at-a.at||a.id.localeCompare(b.id)).slice(0,Math.max(0,Math.min(4,Number(limit)||0))):[]
 }
 function updateOwnerRecognition({accountTag,id,op,text,proof,isCurrent}={}){
  const current=()=>{try{return isCurrent?.()===true&&accountTag===String(getAccountTag()||'')}catch{return false}}
  if(!current()||!['revise','release'].includes(op)||op==='revise'&&(typeof text!=='string'||text!==text.trim()||text.length>440||!privateInsightSafe(text)))return {ok:false}
  const exact=ownerInnerRecognitionContext({accountTag,ids:[id]})
  if(exact.length!==1||exact[0].proof!==proof||!current())return {ok:false}
  const file=storageDataPath(dataDir,'life-memory','private-insights.json'),data=privateInsightLedger(file)
  const matches=data?.rows.filter(row=>row.id===id)||[],row=matches.length===1?matches[0]:null
  if(!row||row.released||!current())return {ok:false}
  if(op==='revise'&&row.text===text)return {ok:true,changed:0}
  if(op==='release')row.released=true
  else row.text=text
  row.recognitionRevision=(row.recognitionRevision||0)+1
  data.schema=2
  if(!Number.isSafeInteger(row.recognitionRevision)||!current())return {ok:false}
  save(file,data)
  return {ok:true,changed:1}
 }
 // Old insights preserve legacy recall semantics. Revised insights require
 // the same live sources in every recall path; a release is never recalled.
 function activePrivateInsights(data){
  if(!data)return []
  const live=data.rows.some(e=>e.recognitionRevision&&!e.released)?new Map(decay().data.episodes.map(e=>[e.id,e])):null
  return data.rows.filter(e=>!e.released&&(!e.recognitionRevision||livePrivateInsightSources(e,live)))
 }
 function privateInsightCandidates({domain='main-session',role='owner',actorUid='',limit=700}={}){
  const file=storageDataPath(dataDir,'life-memory','private-insights.json'),data=privateInsightLedger(file)
  return activePrivateInsights(data).filter(e=>!e.recognitionRevision&&canReadPrivate({...e,domain,role,actorUid})&&(!ACCOUNT.test(String(e.accountTag||''))||e.accountTag===String(getAccountTag()||''))&&(domain!=='bili-public-understanding'||ACCOUNT.test(String(getAccountTag()||''))&&e.accountTag===String(getAccountTag()||''))&&privateInsightSafe(e.text))
   .sort((a,b)=>(b.at||0)-(a.at||0)).slice(0,Math.max(1,Math.min(700,Number(limit)||700)))
   .map(({id,text,visibility,subjectUid})=>({id,text,visibility,subjectUid}))
 }
 function privateInsights({domain='main-session',role='owner',actorUid='',query='',maxItems=4}={}){
  const file=storageDataPath(dataDir,'life-memory','private-insights.json'),data=privateInsightLedger(file)
  const q=tokens(query)
  return activePrivateInsights(data).filter(e=>!e.recognitionRevision&&canReadPrivate({...e,domain,role,actorUid})&&(!ACCOUNT.test(String(e.accountTag||''))||e.accountTag===String(getAccountTag()||''))&&(domain!=='bili-public-understanding'||ACCOUNT.test(String(getAccountTag()||''))&&e.accountTag===String(getAccountTag()||''))&&privateInsightSafe(e.text)).map(e=>{
   const word=tokens(e.text);let match=0;for(const x of q)if(word.has(x))match++
   return {...e,score:match}
  }).filter(e=>!q.size||e.score>0).sort((a,b)=>b.score-a.score||b.at-a.at).slice(0,Math.max(1,Math.min(8,maxItems)))
   .map(({id,text,visibility,subjectUid})=>({id,text,visibility,subjectUid}))
 }
 function status(){
  storage.requestHealthSnapshot?.()
  const started=performance.now(),{data,changed}=decay(),maintenanceMs=performance.now()-started
  searchLive(data)
  const t=now(),h0=halfLife()
  const counts=Object.fromEntries(stages.map(s=>[s,data.episodes.filter(e=>e.stage===s).length]))
  const localDate=value=>Number.isFinite(Number(value))&&Number(value)>0?new Date(Number(value)).toLocaleDateString('en-CA'):''
  // The seven-day view and today's count share one local-date histogram.
  // Keep the same timezone, invalid-date handling and live snapshot; avoid
  // converting every episode to a calendar date once per displayed day.
  const today=localDate(t),retainedDates=new Map();let todayForgotten=0
  for(const e of data.episodes){
   const date=localDate(e.at);retainedDates.set(date,(retainedDates.get(date)||0)+1)
   if(e.stage==='forgotten'&&localDate(e.forgottenAt)===today)todayForgotten++
  }
  const todayAdded=retainedDates.get(today)||0
  const earliest=data.episodes.length?Math.min(...data.episodes.map(e=>e.at||t)):null
  const relationBatch={unavailable:false,failed:0,skipped:0,error:null,relationships:new Map()}
  const nextClear=data.episodes.filter(e=>e.stage==='clear').map(e=>{
    const h=episodeHalfLife(e,effectiveHalfLife(e,relationBatch))
    return Math.max(Number(e.at)||0,Number(e.reinforcedAt)||0)+h*0.6*DAY
  }).filter(x=>Number.isFinite(x)&&x>t).sort((a,b)=>a-b)[0]||null
  if(relationBatch.unavailable)warnRelationshipUnavailable(relationBatch.error,relationBatch.failed+relationBatch.skipped)
  let months=0;try{months=readdirSync(storageDataPath(dataDir,'life-memory','archive')).filter(x=>/^\d{4}-\d{2}\.jsonl$/.test(x)).length}catch{}
  const persistedSlots=packVideoObservationGroups(data.episodes)
  const limit=MAX_EPISODES,used=data.episodes.length,remembered=(counts.clear||0)+(counts.fuzzy||0)+(counts.trace||0),forgotten=counts.forgotten||0
  const visibilityGroups=[['public-event','公开经历'],['private-session','主人私下体验'],['friend-private','熟人私聊'],['owner-private','主人私聊'],['public-action','公开操作'],['private-action','私密操作']]
  const kindGroups=[['watch','视频经历'],['social','公开互动'],['comment','公开留言'],['private-social','私密交流'],['action','平台动作']]
  const byVisibility=Object.fromEntries(visibilityGroups.map(([key])=>[key,data.episodes.filter(e=>e.visibility===key).length]))
  const byKind=Object.fromEntries(kindGroups.map(([key])=>[key,data.episodes.filter(e=>e.kind===key).length]))
  const live=data.episodes.filter(e=>e.stage!=='forgotten')
  const topOccupants=[
    {key:'watch-clear',label:'清晰视频经历',count:data.episodes.filter(e=>e.kind==='watch'&&e.stage==='clear').length},
    {key:'watch-faded',label:'已变模糊/印象的视频经历',count:data.episodes.filter(e=>e.kind==='watch'&&['fuzzy','trace'].includes(e.stage)).length},
    {key:'social-public',label:'公开互动与评论',count:live.filter(e=>['social','comment'].includes(e.kind)).length},
    {key:'private-social',label:'私密交流',count:live.filter(e=>e.kind==='private-social').length},
    {key:'actions',label:'平台操作经历',count:live.filter(e=>e.kind==='action').length},
    {key:'forgotten',label:'已遗忘占位',count:forgotten},
    {key:'other',label:'其他经历',count:live.filter(e=>!kindGroups.some(([key])=>key===e.kind)).length}
  ].map(row=>({...row,ratio:limit?Number((row.count/limit).toFixed(4)):0})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label))
  const retainedByDay=Array.from({length:7},(_,i)=>{const d=new Date(t);d.setDate(d.getDate()-6+i);const date=localDate(d.getTime());return {date,count:retainedDates.get(date)||0}})
  const reinforced=live.filter(e=>Number(e.reinforceCount)>0).length
  const actions=Object.entries(ACTION_NAMES).map(([key,label])=>({key,label,count:live.filter(e=>e.kind==='action'&&e.action===key).length})).filter(r=>r.count).sort((a,b)=>b.count-a.count)
  const fadedActions=live.filter(e=>e.kind==='action'&&!Object.hasOwn(ACTION_NAMES,e.action||'')).length
  if(fadedActions)actions.push({key:'unspecified',label:'细节已衰减或未知',count:fadedActions})
  const pressure=used>=limit?'full':used/limit>=.85?'high':used/limit>=.6?'medium':'low'
  return {ok:true,counts,total:used,todayAdded,todayForgotten,archiveEvents:data.archiveKeys.length,archiveMonths:months,
    storageHealth:storage.healthSnapshot?.(data)??null,maintenance:{elapsedMs:maintenanceMs,changed},
    shallowSlots:persistedSlots.length,nestedVisualObservations:data.episodes.length-persistedSlots.length,
    associations:{active:(data.associations||[]).filter(e=>e.accountTag===String(getAccountTag()||'')).length},
    health:{capacity:{limit,used,remaining:Math.max(0,limit-used),utilization:Number((used/limit).toFixed(4)),pressure,remembered,forgotten},
      byStage:stages.map(key=>({key,label:key==='clear'?'清晰':key==='fuzzy'?'模糊':key==='trace'?'印象':'已遗忘',count:counts[key]||0,ratio:limit?Number(((counts[key]||0)/limit).toFixed(4)):0})),
      byKind:kindGroups.map(([key,label])=>({key,label,count:byKind[key]||0,ratio:limit?Number(((byKind[key]||0)/limit).toFixed(4)):0})),
      byVisibility:visibilityGroups.map(([key,label])=>({key,label,count:byVisibility[key]||0,ratio:limit?Number(((byVisibility[key]||0)/limit).toFixed(4)):0})),
      topOccupants,retainedByDay,actions,reinforced,eventsByDay:healthRows(data,t).map(({retentionWitness,...row})=>row)},
    oldestEpisodeAt:earliest?new Date(earliest).toISOString():'',oldestEpisodeDays:earliest!==null?Math.max(0,Math.floor((t-earliest)/DAY)):0,
    nextFuzzyAt:nextClear?new Date(nextClear).toISOString():'',migrated:data.migrated,halfLifeDays:h0,search:hybrid.status(),semanticDecay:{...decayMetrics,pending:decayAttempts.size},details:{...details.stats(),pending:pendingRows(data).length}}
 }
 return {offerOwnerExperienceContinuity,...Object.fromEntries(Object.entries({recordEvents,inspectGeneralExperience,confirmMainSessionSettlements,discoverMainSessionSettlementReceipts,inspectMainSessionSource,sameSourceExperienceCandidates,ownerExperienceReviewCandidates,recordSocialReply,recordSocialDecline,recordPrivateInsights,privateInsights,privateInsightCandidates,ownerInnerRecognitionContext,updateOwnerRecognition,recall,semanticCandidates,bindEpisodeRecall,neuralEvidenceSnapshot,recordEpisodeEmotion,recordVideoObservationEmotion,inspectActionImprintSource,inspectConfirmedShare,currentDeliveredVideoLinks,currentPublicReceiptActionEvent,recordActionImprint,recordAssociations,reinforceConfirmedPublicEpisodes,reinforceConfirmedPublicDetail,reinforceQuotedPublicEpisode,associationCandidates,validateAssociationPath,associationActivationSteps,reflectionSourceAccounts,reflectionEvidence,emotionEvidence,recentEmotionEvents,ownerWatchEvidence,recentPublicActionContext,publicVideoEvidence,publicSocialEvidence,recentVisualExperienceContext,videoEvidenceTrace,partialVideoGapTrace,partialVideoGapCandidates,attachMemoryDetails,recordVerifiedFocusRevision,expandMemoryDetail,memoryDetailInfo,recallVideoDetails,inspectVideoDetails,visualDetailCandidates,ownerPrivateVisualCandidates,videoRecallGroups,recoverPendingVisualDetails,reconcileMemoryDetails,decay,status,prepareSemanticDecay,acceptSemanticDecay}).map(([name,fn])=>[name,locked(fn)])),clearSemanticDecay,close:()=>{clearSemanticDecay();searchWitness=null;try{hybrid.close()}finally{storage.close?.()}},file}
}
export const __test={asEpisode,fadeEpisode,desiredStage,keyOf}
