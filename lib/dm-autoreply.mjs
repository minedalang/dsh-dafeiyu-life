import {withReadReason} from './bili-http-diagnostics.mjs';
import {modelFailureEvidence} from './model-failure-diagnostics.mjs';
/**
 * dsh-dafeiyu-life: AI-led DM autonomy with current owner/friend allow-list and explicit stranger-send consent.
 * Transport/LLM neutral: callers MUST supply authenticated Bilibili fetch/send
 * adapters and a DSH-backed generateReply adapter.
 *
 * fetchIncoming() -> [{ senderUid, messageId, timestampMs, text, incoming:true }]
 * - Return only private, user-to-account chat messages (not system notifications).
 * - messageId must be stable across polls; timestampMs must be an epoch ms integer.
 * send({uid, text}) -> {ok:true, receiptId?} or true (throws or {ok:false} on failure).
 * generateReply(...) -> legacy string or SocialAutonomyDecisionContract proposal.
 */
import { mkdir, open, readFile, rename, stat, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {verifyLifeOutbound} from './verified-life-facts.mjs';
import {validateSocialReplyText} from './social-autonomy-contract.mjs';
import {pruneDmContext, mergeDmDecisionHistory, dmOlderContextText, DM_CONTEXT_DAYS, DM_OLDER_CONTEXT_DAYS} from './dm-context-retention.mjs'
import {normalizeMessageBurst,deliverMessageBurst,isSessionPauseBeforeSend,isRecallInvalidBeforeSend,isCadenceBeforeSend,isPlatformCapabilityBeforeSend} from './message-burst.mjs'
import {createNaturalExpressionOpportunity} from './natural-expression-opportunity.mjs';
import {normalizeDmContinuation} from './dm-progressive-expression.mjs';
import {assessDmContactRecheck,dmContactRecheckMessage} from './dm-contact-recheck.mjs';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {normalizeTopicState,mayUnpromptedContinue} from './conversation-topic-state.mjs';
import {createDmLifeInbox} from './dm-life-inbox.mjs';
import {verifiedBiliImageUrl} from './incoming-image-vision.mjs';

// One-time legacy idle HTTP fallback migration. Active preferences stay intact; new active default is 30s.
export function ownerPollUpgrade(raw,effective,touched=[]){
  if(raw._ownerPollDefault120===1)return null
  const next={...raw,_ownerPollDefault80:1,_ownerPollDefault120:1}
  const keys=['dmOwnerPollSeconds']
  const changed=keys.filter(key=>Number(effective[key])<120)
  for(const key of changed)next[key]=120
  if(changed.length)next._set=[...new Set([...touched,...changed])]
  return next
}
const clamp = (n, lo, hi, fallback) => Number.isFinite(+n) ? Math.max(lo, Math.min(hi, Math.round(+n))) : fallback;
const cleanUid = (uid) => { const s = String(uid ?? '').trim(); return /^[1-9]\d{0,18}$/.test(s) ? s : ''; };
const cleanString = (value, max) => String(value ?? '').slice(0, max);
function resolveOptions(config = {}) {
  const rawList = Array.isArray(config.whitelist) ? config.whitelist : String(config.whitelist || '').split(/[\s,，;；]+/);
  const whitelist = new Set(rawList.map(cleanUid).filter(Boolean));
  return {
    enabled: config.enabled === true,
    strangerEnabled: config.strangerEnabled === true && config.approvalEnabled !== true,
    legacyStrangerOnce: config.legacyStrangerOnce === true,
    p6Enabled: config.p6Enabled !== false,
    p6MaxBubbles:clamp(config.p6MaxBubbles,1,3,3),
    strangerMaxReplies: clamp(config.strangerMaxReplies, 1, 20, 1),
    whitelist,
    approvalRetired:true,
    approvalEnabled:false,
    intervalMs: clamp(config.intervalMinutes, 1, 120, 1) * 60_000,
    maxPerPoll: clamp(config.maxPerPoll, 1, 20, 3),
    maxPerHour: clamp(config.maxPerHour, 1, 120, 60),
    maxPerDay: clamp(config.maxPerDay, 0, 1000, 0),
    ownerUid:cleanUid(config.ownerUid),
    whitelistCooldownMs: clamp(config.whitelistCooldownSeconds, 0, 600, 20) * 1000,
    historyLimit: clamp(config.historyLimit, 0, 80, 40),
  };
}
const fresh = () => ({ version: 1, initialized: false, people: {}, sentAt: [] });
const validIncoming = (row, me) => {
  if (!row || row.incoming !== true || row.system === true) return null;
  const uid = cleanUid(row.senderUid);
  if (!uid || uid === me) return null;
  const id = cleanString(row.messageId, 150);
  const time = Number(row.timestampMs);
  if (!id || !Number.isSafeInteger(time) || time <= 0) return null;
  return { uid, id, time, ...(row.imageUrl ? {imageUrl:String(row.imageUrl).slice(0,1500)} : {}), text: cleanString(row.text, 4000), nickname:cleanString(row.senderName||'',60).replace(/[<>\r\n]/g,'') };
};
const personOf = (db, uid) => (db.people[uid] ??= {seen:[], history:[], olderContext:[], lastRepliedAt:0, stranger:null});
// Last authenticated inbound TURN outcome, never text/UID/prompt or raw provider error.
// This is not a Bilibili read receipt: a model may intentionally stay silent.
// Project existing policy codes only; never retain arbitrary adapter error text.
const inboundPolicyReasons=new Set(['stranger-dm-not-authorized','recipient-opted-out','master-disabled','interaction-replies-paused','dm-watch-disabled','strict-approval-pending','legacy-stranger-reply-limit','strict-approval-reply-limit','platform-dm-send-restricted','previous-send-unresolved','dm-disabled','policy-gate-error','invalid-uid']);
const recordInboundOutcome=(person,latest,at,status,reason='',policyReason='')=>{
  const statuses=new Set(['model-skip','model-close','model-defer','delivered','send-unknown','send-blocked','model-failed','model-invalid','safety-blocked','approval-pending','permission-denied','life-admission-deferred','model-capacity-deferred','model-reply-selected','pre-send-read-blocked','pre-send-superseded']);
  if(!statuses.has(status))return;
  const reasons=new Set(['model-chose-skip','model-chose-close','model-chose-defer','confirmed','remote-outcome-unknown','operator-reviewed-delivery','operator-reviewed-not-sent','automatic-reviewed-delivery','automatic-reviewed-not-sent','preflight-failed','technical-model-error','model-decision-invalid','factual-or-safety-gate','approval-request','policy-denied','life-admission-busy','model-capacity-busy','model-chose-reply','platform-verification-unavailable','new-message-arrived']);
  person.lastInboundOutcome={at:Number(at)||0,inboundAt:Number(latest?.time)||0,status,
    reason:reasons.has(reason)?reason:'',...(inboundPolicyReasons.has(policyReason)?{policyReason}:{})};
  if(person.manualRecheck?.sourceMessageId===latest?.id && person.manualRecheck?.status==='reserved')
    person.manualRecheck.status=status;
};

const contactBoundary=(person,accountUid)=>person.dmContactBoundaries?.[accountUid]||
  (person.dmContactBoundary?.accountUid===accountUid?person.dmContactBoundary:null);
const setContactBoundary=(person,accountUid,status,msg)=>{
  const rows=person.dmContactBoundaries??={};
  rows[accountUid]={status,at:msg.time,sourceMessageId:msg.id};
  delete person.dmContactBoundary; // older development snapshots
};
/** Negative DM contact consent is not a relationship score or a learned portrait.
 * Only an authenticated inbound private message can change this account/UID fact.
 * Keep it in the existing DM transaction/state so an opted-out user is safe
 * across restarts even when nobody qualifies for a portrait.
 */
export function dmContactInstruction(text){
 const s=String(text||'').trim().slice(0,400)
 if(/^(?:现在|以后|从现在起)?(?:你)?(?:可以|允许)(?:再|继续|重新)?(?:给我发私信|私信我)(?:了|啦|吧)?[。!！\s]*$/u.test(s)||
   /^(?:我)?(?:同意|允许)(?:你)?(?:再|继续)?(?:给我发私信|私信我)(?:了|啦)?[。!！\s]*$/u.test(s)||
   /^(?:现在|以后)?(?:可以|允许)(?:重新|再|继续)?联系我(?:了|啦|吧)?[。!！\s]*$/u.test(s))return 'resume'
 if(/(?:不要|别|请勿|停止|禁止)(?:再|继续)?(?:.{0,12})?(?:给我发私信|私信我|发私信给我)/u.test(s)||
   /(?:不想再|不愿再)(?:收到|接收)(?:你|你的)?(?:私信|消息)/u.test(s)||
   /(?:不要|别|停止|请勿)(?:再|继续)?(?:给我发消息|发消息给我|联系我|再来联系我)/u.test(s)){
   // A quote or third person's request is not verified first-person consent.
   if(/(?:别人|朋友|他说|她说|有人说|引用|举例|比如)/u.test(s))return ''
   return 'stop'
 }
 return ''
}
export function dmConversationPhase(text){
 const s=String(text||'').trim()
 return /(?:^|[，,。！!\s])(?:再见|拜拜|不聊了|到此为止|不用再回复|别再回复|不用继续聊|话题结束)(?:[啦了啊哦呀哈~～。！!\s]*$)/u.test(s)?'closed':'ongoing'
}

const todayOf = (ms) => { const d=new Date(ms);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); };
// 只过滤「要求再次投喂才能聊天／帮忙」的语句；普通聊吃饭、白饭玩梗不受影响。
function repeatedInvite(sentence, phrase) {
  const text=String(sentence||'');
  const bait=/🍚|白饭|米饭|暗号|饭饭|投喂/.test(text) || (phrase && text.includes(phrase));
  return !!(bait && (
    /(?:先|再|还要|记得|继续|给|要不要|麻烦).{0,16}(?:投喂|喂|送|来).{0,12}(?:🍚|米饭|白饭|一口|一碗|饭)/.test(text) ||
    /(?:投喂|喂|送).{0,12}(?:🍚|米饭|白饭|一口|一碗|饭).{0,20}(?:才能|就|再|继续|嘛|一下|吧|呗|试试)/.test(text) ||
    /(?:还要|重新|再来|再发).{0,10}(?:申请暗号|🍚|白饭|米饭)/.test(text)
  ));
}
export function removeRepeatedApprovalInvitation(reply, phrase) {
  const text=String(reply||'').trim();
  // 分句去掉强制续聊暗号邀请，不把模型内部状态暴露给对方。
  const chunks=text.match(/[^。！？!?；;\n]+[。！？!?；;\n]*/g)||[text];
  const kept=chunks.filter(x=>!repeatedInvite(x,phrase)).join('').trim();
  // 如果整条都是索要暗号，选择不发，而非另造一句回复。
  return kept || 'SKIP';
}
/** Historical DM excerpts are short-lived raw context, not stable knowledge. */
function retainHistory(person, limit, atNow) {
  return pruneDmContext(person,{atNow,historyLimit:limit});
}

function normalizeGeneratedDecision(raw) {
  if (typeof raw === 'string') {
    const text=raw.trim();
    return text==='SKIP'?{action:'skip',messages:[]}:{action:'reply',messages:text?[text]:[]};
  }
  if (!raw || typeof raw!=='object') return {action:'invalid',messages:[]};
  const action=String(raw.action||'').toLowerCase();
  const messages=Array.isArray(raw.messages)?raw.messages.map(x=>String(x??'').trim()).filter(Boolean):[];
  return {action,messages,
    continuation:normalizeDmContinuation(raw.continuation),topicState:normalizeTopicState(raw.topicState),
    ...(typeof raw.validateRevisit==='function'?{validateRevisit:raw.validateRevisit}:{}),
    ...(typeof raw.historicalShareFact==='function'?{historicalShareFact:raw.historicalShareFact}:{}),
    ...(raw.observationShare&&typeof raw.observationShare==='object'?{observationShare:raw.observationShare}:{}),
    suppression:action==='skip'&&['safety-blocked','model-invalid'].includes(raw.suppression)?raw.suppression:null,
    reason:String(raw.reason||'').slice(0,80),nextAction:raw.nextAction&&typeof raw.nextAction==='object'?raw.nextAction:null,socialOwnerProof:raw.socialOwnerProof,lifeWillingnessProof:raw.lifeWillingnessProof};
}

// `seen` is an anti-replay ledger, NOT a platform read or reply receipt.
// Attach bounded, text-free provenance only to IDs actually retained in seen.
const seenDispositionCodes=new Set(['history-baseline','recipient-opted-out','approval-pending','permission-denied','model-skip','model-close','model-defer','safety-blocked','send-reserved','delivered','send-unknown','send-blocked','recorded-unspecified']);
function pruneSeenDispositions(person){
  if(Array.isArray(person.seenDispositions)){
    const retained=new Set(person.seen);
    person.seenDispositions=person.seenDispositions.filter(x=>x&&retained.has(x.id)&&seenDispositionCodes.has(x.status)).slice(-500);
  }
}
function markSeen(person, msg, status='',at=0,policyReason='') {
  if (!person.seen.includes(msg.id)) person.seen.push(msg.id);
  if (person.seen.length > 500) person.seen.splice(0, person.seen.length - 500);
  pruneSeenDispositions(person);
  if(seenDispositionCodes.has(status)){
    const rows=Array.isArray(person.seenDispositions)?person.seenDispositions:[];
    person.seenDispositions=[...rows.filter(x=>x.id!==msg.id),{id:msg.id,status,at:Number(at)||0,inboundAt:msg.time,
      ...(inboundPolicyReasons.has(policyReason)?{policyReason}:{})}].slice(-500);
  }
}

export function createDmAutoReply({ dataDir, fetchIncoming, fetchContactSnapshot=null, captureSendReceiptInspection=null, captureSendReceiptReview=null, send, generateReply, generateContinuation=null, canSendDm=null, canContinue=()=>true, canProcess=()=>true, lookupNickname, onIncoming, onConfirmedMessage=async()=>{}, onConversationSettled=async()=>{}, onScanSettled, getConfig, getRecoveryReadGate=()=>({allowed:true}), getAutomaticSendCheckReadGate=()=>({allowed:true}), getInboundFreshnessBoundary=null, onUnsentLifeDecision=null, selfUid = '', getVerifiedFacts=()=>[], getRelationshipStage=()=> 'new', reconsiderRandom=Math.random, onVerifiedReply=null, onPendingAction=()=>{}, logger = console, now = Date.now, outboundTest=null }) {
  if (!dataDir || typeof fetchIncoming !== 'function' || typeof send !== 'function' || typeof getConfig !== 'function') {
    throw new TypeError('dataDir, fetchIncoming, send, getConfig are required');
  }
  if(outboundTest){
    if(!outboundTest.stateDir||resolve(outboundTest.stateDir)===resolve(dataDir)||typeof outboundTest.record!=='function')throw Error('outbound test requires separate social processing state');
    dataDir=outboundTest.stateDir;
    // Alternate send branches cannot escape the test adapter.
    send=async()=>({ok:false,notAttempted:true,reason:'outbound-test-blocked'});
    onIncoming=null;onConfirmedMessage=async()=>{};onConversationSettled=async()=>{};onVerifiedReply=null;onPendingAction=()=>{};
    // The read adapter receives only this journal's cursor/FIFO, never the production one.
    const read=fetchIncoming;fetchIncoming=options=>read(options,outboundTest.dmReadState);
    onScanSettled=async()=>{if(outboundTest.current(await (typeof selfUid==='function'?selfUid():selfUid)))outboundTest.dmReadState.cursor.commit();else outboundTest.dmReadState.cursor.discard()};
  }
  const file = join(dataDir, 'dm-autoreply-state.json');
  const lifeInbox=createDmLifeInbox({dataDir,now});
  const lockFile = join(dataDir, 'dm-autoreply.lock');
  const recheckSecret=randomBytes(32); // per-process preview token; never persisted or logged
  let polling = false;
  let stopped = true;
  let timer;
  let lastError = '';
  let lastPollAt = 0;
  let lock = null;
  const activeSessions=new Map() // process-local, never raw chat history
  let lastFastAt=0,fastChecks=0
  // One owner-only discovery lane, using the same poll lock, ledger and transport.
  // A scope change starts a new conservative discovery window. Old unknown
  // messages stay with ordinary inbox reconciliation; never replay a backlog.
  let ownerLane=null
  const ownerInterval=(cfg,row)=>row.activeAt>0&&now()-row.activeAt<activeWindow()
    ?clamp(cfg.dmOwnerActivePollSeconds,30,300,30)*(1+Math.max(0,Math.min(2,Number(row.quietChecks)||0)))*1000:clamp(cfg.dmOwnerPollSeconds,90,3600,120)*1000
  const ownerScope=(create=true)=>{
    const cfg=getConfig()||{},account=cleanUid(typeof selfUid==='function'?selfUid():selfUid),uid=cleanUid(cfg.ownerUid)
    if(cfg.dmOwnerPollEnabled!==true||cfg.enabled!==true||!account||!uid||uid===account){if(create)ownerLane=null;return null}
    if(!ownerLane||ownerLane.account!==account||ownerLane.uid!==uid){if(!create)return null;ownerLane={account,uid,since:Math.floor(now()/1000)*1000,checkedAt:now(),activeAt:0,quietChecks:0,cooldownUntil:0,checks:0,lastCheckedAt:0}}
    return ownerLane
  }
  const nextOwnerUid=()=>{
    const row=ownerScope();if(!row||polling)return ''
    return now()>=Math.max(row.checkedAt+ownerInterval(getConfig(),row),row.cooldownUntil)?row.uid:''
  }
  const activeWindow=()=>Math.max(60,Math.min(600,Number(getConfig()?.dmActiveWindowSeconds)||180))*1000
  const fastBaseInterval=()=>Math.max(10,Math.min(60,Number(getConfig()?.dmActivePollSeconds)||60))*1000
  // A fresh conversation starts responsive, then backs off when targeted
  // checks repeatedly find nothing new. The ceiling is 300% of the
  // configured base (60 → 120 → 180 seconds for the natural default). A new inbound resets.
  const fastIntervalFor=row=>{
    const base=fastBaseInterval(),step=Math.max(0,Math.min(2,Number(row?.quietChecks)||0))
    return base*[1,2,3][step]
  }
  const noteActive=(uid,{preserveOwnerCheck=false}={})=>{
    uid=cleanUid(uid);if(!uid)return
    const account=cleanUid(typeof selfUid==='function'?selfUid():selfUid)
    if(!account||account===uid)return
    if(activeAccountUid&&activeAccountUid!==account)activeSessions.clear()
    activeAccountUid=account
    const owner=ownerScope();if(owner?.uid===uid){owner.activeAt=now();owner.quietChecks=0;if(!preserveOwnerCheck)owner.checkedAt=now()}
    // A just-confirmed outgoing bubble already proves the conversation is
    // current. Do not spend another HTTP request until the configured gap.
    activeSessions.set(uid,{at:now(),checkedAt:now(),cooldownUntil:0,quietChecks:0})
    if(activeSessions.size>2){const oldest=[...activeSessions].sort((a,b)=>a[1].at-b[1].at)[0];if(oldest)activeSessions.delete(oldest[0])}
  }
  // Only real, current-account activity can enter the existing short window.
  // The scheduler snapshots these IDs at a verified change; no historical
  // contact list or private identity is exposed to status or diagnostics.
  const activeFastUids=({includeOwner=false}={})=>{
    const cfg=getConfig()||{}
    if(cfg.dmActivePollEnabled===false||cfg.enabled===false||polling)return []
    const account=cleanUid(typeof selfUid==='function'?selfUid():selfUid)
    if(!account||account!==activeAccountUid){activeSessions.clear();return []}
    for(const [id,v] of activeSessions)if(now()-v.at>=activeWindow())activeSessions.delete(id)
    const owner=ownerScope()
    return [...activeSessions.keys()].filter(id=>includeOwner||id!==owner?.uid)
  }
  const nextFastUid=({includeOwner=false,onlyUids=null,eventDriven=false}={})=>{
    const candidates=activeFastUids({includeOwner})
    const ready=candidates.filter(id=>!onlyUids||onlyUids.has(id)).map(id=>[id,activeSessions.get(id)])
      .filter(([,v])=>now()-v.checkedAt>=(eventDriven?fastBaseInterval():fastIntervalFor(v))&&now()>=(v.cooldownUntil||0))
      .sort((a,b)=>a[1].checkedAt-b[1].checkedAt)
    return ready[0]?.[0]||''
  }
  const nicknameNextCheck = new Map();
  let activeAccountUid='';
  const naturalThought = createNaturalExpressionOpportunity({dataDir,now,random:reconsiderRandom,getPolicy:()=>getConfig()});
  let p6LastTurn=null,p6LastAccountUid=''; // no UID, text or message IDs in diagnostics
  const appendIncomingHistory=(person,messages,limit)=>{
    person.history.push(...messages.filter(m=>!person.history.some(h=>h.role==='user'&&Number(h.at)===m.time&&h.text===m.text)).map(m=>({role:'user',text:m.text,at:m.time})));
    retainHistory(person,limit,now());
  };
  const markMessagesSeen=(person,messages,status='recorded-unspecified')=>{for(const msg of messages)markSeen(person,msg,status,now());};
  const completedLife=(messages)=>{for(const m of messages)lifeInbox.complete(m.uid,m.id)};
  const seenDisposition=(person,id)=>person?.seenDispositions?.find(x=>x.id===id);
  const recoveryFor=(person,id,at,account)=>{
    const r=person?.automaticRecovery
    return r?.accountUid===account&&r.sourceMessageId===id&&r.sourceAt===at&&r.status==='pending'&&
      /^review:[a-f0-9]{64}$/.test(r.retryBase||'')&&seenDisposition(person,id)?.status==='send-blocked'?r:null
  };
  const reconcileSeenLife=async(db,account)=>{
    // Crash after the transport checkpoint, before the inbound checkpoint:
    // inspect only a single, exact source. Never reconstruct a grouped key or
    // an incomplete transaction. A confirmed receipt must never be resent.
    let adapter
    if(!outboundTest&&typeof captureSendReceiptReview==='function')try{adapter=captureSendReceiptReview(account)}catch{}
    if(adapter&&typeof adapter.inspect==='function'){
      let changed=false
      for(const [uid,person] of Object.entries(db.people||{})){
        const unresolved=(person.seenDispositions||[]).filter(d=>['send-reserved','send-unknown'].includes(d?.status))
        if(unresolved.length!==1)continue
        const d=unresolved[0]
        if(d.status!=='send-reserved'||!person.seen?.includes(d.id)||typeof d.id!=='string'||d.id.length>80||d.id.includes('|')||
          !Number.isSafeInteger(d.at)||!Number.isSafeInteger(d.inboundAt)||['reserved','uncertain'].includes(person.approval?.reply?.status))continue
        if(person.stranger?.status==='pending'&&person.stranger.sourceMessageId!==d.id)continue
        const retry=person.manualSendReview
        const eventBase=retry?.sourceMessageId===d.id&&retry?.sourceAt===d.inboundAt&&/^review:[a-f0-9]{64}$/.test(retry.retryBase||'')?retry.retryBase:d.id
        let row;try{row=adapter.inspect({uid,eventBase})}catch{continue}
        if(!row||!['confirmed','uncertain'].includes(row.state)||!Number.isSafeInteger(row.finishedAt)||
          row.at<d.at||row.at<d.inboundAt||row.finishedAt<row.at||row.finishedAt>now())continue
        const delivered=row.state==='confirmed',msg={uid,id:d.id,time:d.inboundAt}
        markSeen(person,msg,delivered?'delivered':'send-unknown',now())
        if(delivered){
          person.lastRepliedAt=Math.max(Number(person.lastRepliedAt)||0,row.finishedAt)
          const seen=seenDisposition(person,d.id);if(seen)seen.reviewed=true
        }
        if(person.automaticRecovery?.sourceMessageId===d.id&&person.automaticRecovery.status==='sending')person.automaticRecovery.status='finished'
        if(person.stranger?.sourceMessageId===d.id&&person.stranger.status==='pending')person.stranger.status=delivered?'sent':'uncertain'
        if(person.lastInboundOutcome?.inboundAt===d.inboundAt)
          recordInboundOutcome(person,msg,now(),delivered?'delivered':'send-unknown',delivered?'confirmed':'remote-outcome-unknown')
        changed=true
      }
      if(changed)await persist(db)
    }
    for(const [uid,person] of Object.entries(db.people||{})){
      const r=person?.automaticRecovery
      if(r?.status==='pending'&&seenDisposition(person,r.sourceMessageId)?.status!=='send-blocked')r.status='finished'
      if(r&&recoveryFor(person,r.sourceMessageId,r.sourceAt,account))
        lifeInbox.reopenReviewed(uid,r.sourceMessageId,r.sourceAt,r.at)
    }
    // A crash can leave the ordinary reservation ahead of the continuation
    // ledger. Retain uncertain sends, and repair only already-terminal rows.
    for(const task of lifeInbox.entries()){
      const person=db.people?.[task.uid]
      if(!person?.seen?.includes(task.id)||recoveryFor(person,task.id,task.sourceAt,account))continue
      const disposition=seenDisposition(person,task.id)
      if(['send-reserved','send-unknown'].includes(disposition?.status)){
        if(task.status!=='send-unknown')lifeInbox.uncertain(task.uid,task.id)
      }else if(task.status!=='review-required'&&(task.status!=='send-unknown'||disposition?.reviewed===true)){
        lifeInbox.complete(task.uid,task.id)
      }
    }
  };
  const deferredLife=(messages)=>{for(const m of messages)lifeInbox.defer(m.uid,m.id)};
  const uncertainLife=(messages)=>{for(const m of messages)lifeInbox.uncertain(m.uid,m.id)};
  // Same authenticated platform snapshot adapter as manual-only recheck;
  // no new read endpoint, no alternate send path or cached private text.
  const snapshotMessage=(uid,m,me)=>{
    if(m?.fromMe!==false||!m.key||!Number(m.ts)||![1,2,7,13,14].includes(Number(m.kind)||1))return null;
    const ts=Number(m.ts),imageUrl=Number(m.kind)===2?verifiedBiliImageUrl(m.imageUrl):'';
    return validIncoming({senderUid:uid,messageId:uid+':'+String(m.key).slice(0,100),
      timestampMs:ts<1e11?ts*1000:ts,text:String(m.text||'').slice(0,4000),incoming:true,
      ...(imageUrl?{imageUrl}:{})},me);
  };
  // `seen` is a delivery/handling marker, NOT an arrival timestamp. Under
  // unified Life continuation, review-required and technical-deferred old DMs
  // remain unseen and can be returned by EVERY pre-send platform snapshot.
  // Only a turn that arrived after this decision began may supersede its reply.
  // Bilibili timestamps can be second-granular: unknown IDs in the decision's
  // starting second are conservatively treated as new, but already-observed
  // IDs are never mistaken for a new arrival.
  const decisionSnapshot=(rows,uid,startedAt)=>{
    const known=new Set(rows.filter(m=>m.uid===uid).map(m=>m.id));
    const latest=Math.max(0,...rows.filter(m=>m.uid===uid).map(m=>m.time));
    return {known,cutoffSecond:Math.floor(Math.max(startedAt,latest)/1000)*1000};
  };
  const hasNewArrival=(raw,uid,me,person,decision)=>{
    if(!Array.isArray(raw))throw TypeError('DM pre-send platform snapshot incomplete');
    return raw.map(x=>validIncoming(x,me)).some(x=>x&&x.uid===uid&&
      !decision.known.has(x.id)&&!person.seen.includes(x.id)&&
      x.time>=decision.cutoffSecond);
  };
  const journalPending=(uid,pending,state)=>{
    if(!pending||pending.intentProtocol!==2||!['follow_dm_contact','unfollow_dm_contact'].includes(pending.action)||
      !String(pending.sourceMessageId||'').trim())return
    try{const unfollow=pending.action==='unfollow_dm_contact';onPendingAction({decisionId:(unfollow?'dm-unfollow:':'dm-follow:')+uid+':'+pending.sourceMessageId,
      kind:unfollow?'dm_unfollow':'dm_follow',state,source:'authenticated-incoming-dm'})}catch{}
  };
  const dmPermission=(uid,person,opts,{checkUnresolved=true,strangerRepliesOverride=null}={})=>{
    const trusted=opts.whitelist.has(uid)||uid===opts.ownerUid,approved=false;
    const count=Number.isSafeInteger(strangerRepliesOverride)?strangerRepliesOverride:
      (Number.isInteger(person.stranger?.count)?person.stranger.count:(person.stranger?1:0));
    const unresolved=(!trusted&&person.stranger&&['pending','uncertain'].includes(person.stranger.status))||['reserved','uncertain'].includes(person.approval?.reply?.status);
    if(contactBoundary(person,activeAccountUid)?.status==='stop')
      return {allowed:false,reason:'recipient-opted-out',trusted,approved,count};
    if(!opts.enabled)return {allowed:false,reason:'dm-disabled',trusted,approved,count};
    let gate;
    if(typeof canSendDm==='function'){
      try{gate=canSendDm({uid,trusted,strangerEnabled:opts.strangerEnabled,contactOptedOut:contactBoundary(person,activeAccountUid)?.status==='stop',strangerReplies:count,strangerMaxReplies:opts.strangerMaxReplies,
        legacyStrangerOnce:opts.legacyStrangerOnce===true})}
      catch{return {allowed:false,reason:'policy-gate-error',trusted,approved,count};}
    }else{
      const limit=opts.legacyStrangerOnce&&count>=opts.strangerMaxReplies;
      gate={allowed:trusted||(!limit&&opts.strangerEnabled),reason:trusted?'trusted-dm':limit?'legacy-stranger-reply-limit':opts.strangerEnabled?'stranger-autonomy-consented':'stranger-dm-not-authorized'};
    }
    return {allowed:gate?.allowed===true&&!(checkUnresolved&&unresolved),reason:checkUnresolved&&unresolved?'previous-send-unresolved':String(gate?.reason||'policy-denied'),
      trusted,approved,count,role:String(gate?.role||'')};
  };

  const persist = async (db) => {
    const tmp = join(dataDir, `dm-autoreply-state.${randomUUID()}.tmp`);
    let fd=null,owned=false,replaced=false;
    try {
      fd=await open(tmp,'wx',0o600);owned=true;
      await fd.writeFile(JSON.stringify(db, null, 2)+'\n');
      await fd.sync();await fd.close();fd=null;
      await rename(tmp,file);replaced=true;
      if(process.platform!=='win32'){
        const directory=await open(dataDir,'r');
        try{await directory.sync()}finally{await directory.close()}
      }
    } finally {
      if(fd)await fd.close().catch(()=>{});
      if(owned&&!replaced)await unlink(tmp).catch(()=>{});
    }
  };
  const load = async () => {
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      if (parsed?.version === 1 && parsed.people && Array.isArray(parsed.sentAt)) {
        // dev.5: 历史临时视频心愿永久归档，保留原记录供备份和审计；不得重新激活旧的公开 @ 路径。
        let migrated=false;
        for (const person of Object.values(parsed.people)) {
          for (const wish of Array.isArray(person?.videoWishes)?person.videoWishes:[]) {
            if (['active','pending_review','rejected'].includes(wish.status)) {
              wish.status='legacy_archived';
              wish.archiveReason='dev.5 已移除旧临时视频心愿的公开 @ 执行路径';
              migrated=true;
            }
          }
        }
        if (migrated) await persist(parsed);
        return parsed;
      }
      throw new Error('unknown state format');
    } catch (e) {
      if (e.code === 'ENOENT') return fresh();
      throw e; // never reset on corruption: could cause duplicate stranger replies
    }
  };
  const pruneAllConversationContext=(db,opt)=>{
    const atNow=now();let historyRemoved=0,olderRemoved=0,changed=false;
    for(const person of Object.values(db.people||{})){
      if(!person || typeof person!=='object')continue;
      const r=pruneDmContext(person,{atNow,historyLimit:opt.historyLimit});
      changed ||= r.changed;historyRemoved+=r.historyRemoved;olderRemoved+=r.olderRemoved;
    }
    return {changed,historyRemoved,olderRemoved};
  };
  const enterLock = async () => {
    try { lock = await open(lockFile, 'wx', 0o600); await lock.writeFile(`${process.pid}\n`); return true; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // Recover only *clearly stale* locks. Never remove a live process' lock:
      // otherwise two DSH instances could send the same first reply.
      const age = await stat(lockFile).then(s => now() - s.mtimeMs).catch(() => 0);
      const pid = Number((await readFile(lockFile, 'utf8').catch(() => '')).trim());
      let alive = true;
      if (Number.isInteger(pid) && pid > 0) {
        try { process.kill(pid, 0); } catch (err) { alive = err?.code !== 'ESRCH'; }
      }
      if (age > 10 * 60_000 && Number.isInteger(pid) && pid > 0 && !alive) {
        logger.warn?.('DM stale lock from exited process detected, retrying ownership');
        // Guard against another process having already replaced the lock.
        const check = Number((await readFile(lockFile, 'utf8').catch(() => '')).trim());
        if (check === pid) {
          await unlink(lockFile).catch(() => {});
          return enterLock();
        }
      }
      logger.warn?.(`DM poll skipped: lock exists (${Math.round(age / 1000)}s old): ${lockFile}`);
      return false;
    }
  };
  const leaveLock = async () => {
    try { await lock?.close(); } finally { lock = null; await unlink(lockFile).catch(() => {}); }
  };

  const makeRecheckToken=(account,uid,source,at)=>createHmac('sha256',recheckSecret)
    .update(`${account}|${uid}|${source}|${at}`).digest('hex');
  const manualRoleAllowed=(uid,opt)=>uid===opt.ownerUid||opt.whitelist.has(uid)||
    (opt.strangerEnabled&&!opt.legacyStrangerOnce);
  const assessRecheck=(db,uid,account,remote)=>{
    const person=db.people?.[uid],opt=resolveOptions(getConfig());
    const permission=person?dmPermission(uid,person,opt):{allowed:false};
    // Since the unified-Life migration, the owner follows the same DM Life
    // decision path. This only enables a read-only, two-step *manual* review;
    // it does not authorize sends, bypass platform state or release unknowns.
    // Free-chat consent already permits ordinary incoming replies. A single
    // owner-confirmed review uses the same gate, not retired per-user approval.
    // Legacy limited modes cannot broaden the scope of historical review.
    const reviewRole=manualRoleAllowed(uid,opt);
    const result=assessDmContactRecheck({uid,accountUid:account,person,
      rawMessages:remote,now:now(),enabled:opt.enabled,permissionAllowed:reviewRole&&permission.allowed,
      permissionReason:!permission.allowed?(inboundPolicyReasons.has(permission.reason)?permission.reason:'policy-denied'):
        !reviewRole?'manual-review-restricted':''});
    if(result.state==='eligible'&&lifeInbox.isUncertain(uid,result.candidate.id))
      return {...result,state:'outcome-unknown',message:dmContactRecheckMessage('outcome-unknown'),candidate:null};
    return result;
  };
  // Only the exact latest, single-source unresolved inbound turn is eligible.
  // A legacy multi-source/bubble transaction, unsupported history or a newer
  // outgoing message without a matching attempt is not guessed into a receipt.
  const reviewPlan=(db,uid,account,remote,assessment,adapter)=>{
    if(outboundTest||!adapter||typeof adapter.inspect!=='function'||typeof adapter.settle!=='function'||!['outcome-unknown','platform-replied'].includes(assessment.state))return null;
    const p=db.people?.[uid],source=assessment.sourceMessageId,sourceAt=assessment.latestAt;
    const outcome=p?.lastInboundOutcome;
    if(!source||source.length>80||outcome?.status!=='send-unknown'||outcome.inboundAt!==sourceAt||Number(p.lastRepliedAt)>=sourceAt||
       ['reserved','uncertain'].includes(p.approval?.reply?.status)||!p.seen?.includes(source))return null;
    if(['pending','uncertain'].includes(p.stranger?.status)&&p.stranger.sourceMessageId!==source)return null;
    const unknowns=(p.seenDispositions||[]).filter(x=>['send-reserved','send-unknown'].includes(x?.status));
    if(unknowns.length!==1||unknowns[0].id!==source||unknowns[0].status!=='send-unknown')return null;
    if(p.manualRecheck?.sourceMessageId===source&&p.manualRecheck.status!=='send-unknown')return null;
    const eventBase=p.manualSendReview?.sourceMessageId===source&&p.manualSendReview?.sourceAt===sourceAt&&
      /^review:[a-f0-9]{64}$/.test(p.manualSendReview.retryBase||'')?p.manualSendReview.retryBase:source;
    const row=adapter.inspect({uid,eventBase});
    if(!row||!['uncertain','reviewed-delivered','reviewed-not-sent'].includes(row.state)||!Number.isSafeInteger(row.finishedAt)||
       row.finishedAt>outcome.at||row.at<sourceAt||row.finishedAt<row.at)return null;
    const timestamp=m=>{const n=Number(m?.ts);return Number.isSafeInteger(n)&&n>0?(n<1e11?n*1000:n):0};
    const keys=new Set()
    if(remote.some(m=>typeof m?.fromMe!=='boolean'||!timestamp(m)||!m.key||
      keys.has(String(m.key))||!keys.add(String(m.key))))return null;
    const outgoing=remote.filter(m=>m.fromMe===true&&timestamp(m)>=sourceAt);
    const matching=outgoing.filter(m=>typeof m.key==='string'&&m.key.length>=3&&m.key.length<=300&&
      timestamp(m)>=Math.floor((row.attemptAt||row.at)/1000)*1000&&timestamp(m)<=row.finishedAt);
    let resolution='',platformMessageKey='',outgoingAt=0;
    // The human confirms this one platform message is the original reply. A
    // timestamp alone is never treated as proof of the original delivery.
    if(assessment.state==='platform-replied'&&outgoing.length===1&&matching.length===1){
      resolution='reviewed-delivered';platformMessageKey=matching[0].key;outgoingAt=timestamp(matching[0]);
    }else if(assessment.state==='outcome-unknown'&&!outgoing.length&&Number.isSafeInteger(row.postCode)&&row.postCode!==0){
      resolution='reviewed-not-sent';
    }
    if(!resolution||(row.state!=='uncertain'&&row.state!==resolution))return null;
    const token=createHmac('sha256',recheckSecret).update(JSON.stringify([account,adapter.revision,uid,source,sourceAt,eventBase,row.finishedAt,resolution,platformMessageKey])).digest('hex');
    return {source,sourceAt,eventBase,finishedAt:row.finishedAt,resolution,postCode:row.postCode,platformMessageKey,outgoingAt,token,platformText:resolution==='reviewed-delivered'&&Number(matching[0]?.kind)===1?String(matching[0]?.text||''):''};
  };
  // Discover independent historical single-source transactions, never
  // reconstruct a multi-message eventBase or match by time alone. When any
  // unresolved source is ambiguous, preserve the original freeze.
  const independentUnknowns=(person,uid,adapter)=>{
    const dispositions=(person?.seenDispositions||[]).filter(x=>['send-reserved','send-unknown'].includes(x?.status))
    if(!dispositions.length)return []
    const results=[]
    for(const d of dispositions){
      if(d.status!=='send-unknown'||!person.seen?.includes(d.id)||typeof d.id!=='string'||d.id.length>80||
         d.id.includes('|')||!Number.isSafeInteger(d.inboundAt)||!Number.isSafeInteger(d.at))return []
      const reviewed=person.manualSendReview
      const eventBase=reviewed?.sourceMessageId===d.id&&reviewed?.sourceAt===d.inboundAt&&
        /^review:[a-f0-9]{64}$/.test(reviewed.retryBase||'')?reviewed.retryBase:d.id
      const row=adapter.inspect({uid,eventBase})
      if(!row||!['uncertain','reviewed-delivered','reviewed-not-sent'].includes(row.state)||
         !Number.isSafeInteger(row.finishedAt)||row.finishedAt>d.at||row.at<d.inboundAt||row.finishedAt<row.at)return []
      results.push({source:d.id,sourceAt:d.inboundAt,eventBase,row,orderedAt:d.at})
    }
    // The old platform message key was never saved for an uncertain send.
    // Overlapping attempts cannot be independently assigned a candidate.
    for(const a of results)for(const b of results)if(a!==b&&
      Math.floor((a.row.attemptAt||a.row.at)/1000)*1000<=b.row.finishedAt&&
      Math.floor((b.row.attemptAt||b.row.at)/1000)*1000<=a.row.finishedAt)return []
    return results
  };
  const historicalReviewPlans=(db,uid,account,remote,adapter)=>{
    const person=db.people?.[uid]
    if(!person||!adapter||typeof adapter.inspect!=='function'||typeof adapter.settle!=='function'||
      ['reserved','uncertain'].includes(person.approval?.reply?.status))return []
    const items=independentUnknowns(person,uid,adapter)
    const timestamp=m=>{const n=Number(m?.ts);return Number.isSafeInteger(n)&&n>0?(n<1e11?n*1000:n):0}
    const keys=new Set()
    if(!Array.isArray(remote)||remote.some(m=>typeof m?.fromMe!=='boolean'||!timestamp(m)||!m.key||
      keys.has(String(m.key))||!keys.add(String(m.key))))return []
    return items.flatMap(item=>{
      const {source,sourceAt,eventBase,row}=item
      if(person.manualRecheck?.sourceMessageId===source&&person.manualRecheck.status!=='send-unknown')return []
      const incoming=remote.filter(m=>m.fromMe===false&&uid+':'+String(m.key).slice(0,100)===source&&timestamp(m)===sourceAt)
      if(incoming.length!==1)return []
      const outgoing=remote.filter(m=>m.fromMe===true&&timestamp(m)>=sourceAt&&timestamp(m)<=row.finishedAt)
      const matching=outgoing.filter(m=>typeof m.key==='string'&&m.key.length>=3&&m.key.length<=300&&
        timestamp(m)>=Math.floor((row.attemptAt||row.at)/1000)*1000)
      let resolution='',platformMessageKey='',outgoingAt=0
      if(outgoing.length===1&&matching.length===1){resolution='reviewed-delivered';platformMessageKey=matching[0].key;outgoingAt=timestamp(matching[0])}
      else if(!outgoing.length&&Number.isSafeInteger(row.postCode)&&row.postCode!==0)resolution='reviewed-not-sent'
      if(!resolution||row.state!=='uncertain'&&row.state!==resolution)return []
      const token=createHmac('sha256',recheckSecret).update(JSON.stringify(['historical',account,adapter.revision,uid,source,sourceAt,eventBase,row.finishedAt,resolution,platformMessageKey,remote.map(m=>[m.key,timestamp(m),m.fromMe])])).digest('hex')
      return [{source,sourceAt,eventBase,finishedAt:row.finishedAt,resolution,postCode:row.postCode,platformMessageKey,outgoingAt,token,platformText:resolution==='reviewed-delivered'&&Number(matching[0]?.kind)===1?String(matching[0]?.text||''):''}]
    })
  };
  const reviewPlans=(db,uid,account,remote,adapter)=>{
    const latest=reviewPlan(db,uid,account,remote,assessRecheck(db,uid,account,remote),adapter)
    if(latest)return [latest]
    return historicalReviewPlans(db,uid,account,remote,adapter)
  }
  const automaticReviewAllowed=(uid,person,opt)=>{
    const permission=dmPermission(uid,person,opt,{checkUnresolved:false})
    return manualRoleAllowed(uid,opt)&&(permission.allowed||permission.reason==='platform-dm-send-restricted')
  }
  // Use only the exact outgoing text returned by the authenticated detail and
  // accepted by the original settlement. Never reconstruct the body from
  // an intent or an unknown transaction. Buffer failure is not send failure.
  const projectReviewedDelivery=async(adapter,uid,plan)=>{
    if(plan.resolution!=='reviewed-delivered'||!plan.platformText||!plan.platformMessageKey||
       typeof adapter?.observeDelivered!=='function')return false
    try{await adapter.observeDelivered({uid,receiptId:plan.platformMessageKey,text:plan.platformText,at:plan.outgoingAt})}
    catch{logger.warn?.('已核实私信的经历交接失败（不含正文）')}
    return true
  }
  const applyAutomaticPlan=async(db,uid,account,remote,adapter,plan)=>{
    if(typeof adapter?.settleAutomatic!=='function'||!plan||!processingAllowed()||
       cleanUid(typeof selfUid==='function'?await selfUid():selfUid)!==account)return null
    const person=db.people[uid],opt=resolveOptions(getConfig())
    if(!automaticReviewAllowed(uid,person,opt))return null
    const result=adapter.settleAutomatic({uid,eventBase:plan.eventBase,expectedFinishedAt:plan.finishedAt,
      resolution:plan.resolution,platformMessageKey:plan.platformMessageKey,platformText:plan.platformText})
    if(result?.ok!==true||! /^[a-f0-9]{64}$/.test(result.reviewId||'')||!Number.isSafeInteger(result.reviewedAt))return null
    const delivered=plan.resolution==='reviewed-delivered'
    const latest=person.lastInboundOutcome?.status==='send-unknown'&&person.lastInboundOutcome.inboundAt===plan.sourceAt
    const msg={uid,id:plan.source,time:plan.sourceAt}
    if(person.stranger?.sourceMessageId===plan.source&&['pending','uncertain'].includes(person.stranger.status))person.stranger.status=delivered?'sent':'reviewed-not-sent'
    if(person.manualRecheck?.sourceMessageId===plan.source&&person.manualRecheck.status==='send-unknown')delete person.manualRecheck
    if(delivered)person.lastRepliedAt=Math.max(Number(person.lastRepliedAt)||0,plan.outgoingAt)
    markSeen(person,msg,delivered?'delivered':'send-blocked',now())
    const seen=seenDisposition(person,plan.source);if(seen)seen.reviewed=true
    if(latest){
      person.manualSendReview={sourceMessageId:plan.source,sourceAt:plan.sourceAt,at:result.reviewedAt,resolution:plan.resolution,
        retryBase:delivered?'':'review:'+result.reviewId,automatic:true}
      recordInboundOutcome(person,msg,now(),delivered?'delivered':'send-blocked',
        delivered?'automatic-reviewed-delivery':'automatic-reviewed-not-sent')
    }
    const current=assessDmContactRecheck({uid,accountUid:account,person,rawMessages:remote,now:now(),
      enabled:opt.enabled,permissionAllowed:dmPermission(uid,person,opt).allowed})
    // Never reopen superseded turns; a new Life decision and new send key
    // are required. A second unknown retry does not start an endless chain.
    const canRecover=!delivered&&plan.postCode!==137014&&latest&&current.state==='eligible'&&current.candidate?.id===plan.source&&
      current.candidate.time===plan.sourceAt&&dmContactInstruction(current.candidate.text)!=='stop'&&
      !plan.eventBase.startsWith('review:')&&person.automaticRecovery?.sourceMessageId!==plan.source
    if(canRecover)person.automaticRecovery={accountUid:account,sourceMessageId:plan.source,sourceAt:plan.sourceAt,
      at:result.reviewedAt,retryBase:'review:'+result.reviewId,status:'pending'}
    // Checkpoint before releasing any existing source hold. A restart
    // reconstructs the continuation from this exact original disposition.
    await persist(db)
    if(canRecover)lifeInbox.reopenReviewed(uid,plan.source,plan.sourceAt,result.reviewedAt)
    else lifeInbox.complete(uid,plan.source)
    // Complete the original send/source settlement first; the optional private
    // projection cannot delay or change its authority. Its adapter rechecks scope.
    if(delivered)await projectReviewedDelivery(adapter,uid,plan)
    return delivered?'auto-delivered':canRecover?'auto-not-sent-recovery':'auto-not-sent'
  }
  // One automatic reconciliation per exact source, with one further read
  // only after a failed/interrupted attempt and the original read gate.
  // The marker is persisted BEFORE the platform read, so a process restart cannot
  // turn an interrupted check into an unbounded polling loop. Settlement
  // requires exact evidence; the only retry path is the ordinary Life queue.
  async function automaticallyCheckOneUnknownSend(db,account,conversationSnapshots){
    if(outboundTest||!account||typeof fetchContactSnapshot!=='function'||typeof captureSendReceiptReview!=='function')return null;
    const opt=resolveOptions(getConfig());if(!opt.enabled)return null;
    const eligibleCheck=c=>!c||(['attempted','read-failed'].includes(c.status)&&(Number(c.attempts)||1)<2)
    const priorCheck=(person,source,sourceAt)=>[person.automaticSendCheck,...(Array.isArray(person.automaticSendChecks)?person.automaticSendChecks:[])]
      .filter(c=>c?.accountUid===account&&c.sourceMessageId===source&&c.sourceAt===sourceAt)
      .sort((a,b)=>(Number(b.attempts)||1)-(Number(a.attempts)||1)||Number(b.checkedAt||b.attemptedAt)-Number(a.checkedAt||a.attemptedAt))[0]
    const historical=[]
    const candidates=Object.entries(db.people||{}).flatMap(([uid,person])=>{
      const outcome=person?.lastInboundOutcome;
      if(!cleanUid(uid)||uid===account)return [];
      const unknowns=(person.seenDispositions||[]).filter(x=>['send-reserved','send-unknown'].includes(x?.status));
      if(unknowns.length!==1||outcome?.status!=='send-unknown'||!Number.isSafeInteger(outcome.inboundAt)||
         unknowns[0].status!=='send-unknown'||unknowns[0].inboundAt!==outcome.inboundAt||!person.seen?.includes(unknowns[0].id)){
        if(unknowns.length&&automaticReviewAllowed(uid,person,opt)){
          let adapter;try{adapter=captureSendReceiptReview(account)}catch{}
          if(typeof adapter?.inspect==='function'){
            const items=independentUnknowns(person,uid,adapter).filter(x=>eligibleCheck(priorCheck(person,x.source,x.sourceAt)))
            if(items.length)historical.push({uid,person,adapter,items,orderedAt:Math.min(...items.map(x=>x.orderedAt))})
          }
        }
        return []
      }
      const source=unknowns[0].id;
      if(person.manualSendReview?.sourceMessageId===source||
        person.manualRecheck?.sourceMessageId===source&&person.manualRecheck.status!=='send-unknown')return [];
      if(!eligibleCheck(priorCheck(person,source,outcome.inboundAt)))return [];
      if(!automaticReviewAllowed(uid,person,opt))return [];
      return [{uid,person,source,sourceAt:outcome.inboundAt,orderedAt:Number(outcome.at)||outcome.inboundAt}];
    }).sort((a,b)=>a.orderedAt-b.orderedAt||a.uid.localeCompare(b.uid));
    historical.sort((a,b)=>a.orderedAt-b.orderedAt||a.uid.localeCompare(b.uid))
    if(historical.length&&(!candidates.length||historical[0].orderedAt<candidates[0].orderedAt)){
      const {uid,person,adapter,items}=historical[0]
      const cached=conversationSnapshots?.get(uid)
      const canReuse=Array.isArray(cached)&&conversationSnapshots?.complete?.has(uid)
      if(!canReuse){let gate;try{gate=getAutomaticSendCheckReadGate()}catch{gate={allowed:false}}
        if(gate?.allowed!==true)return {status:'deferred'}}
      const attemptedAt=Math.max(0,Math.trunc(now()))
      const prior=Array.isArray(person.automaticSendChecks)?person.automaticSendChecks:[]
      const retained=prior.filter(c=>person.seen?.includes(c?.sourceMessageId)&&!items.some(x=>x.source===c.sourceMessageId&&x.sourceAt===c.sourceAt))
      const markers=items.map(x=>{const old=priorCheck(person,x.source,x.sourceAt)
        return {accountUid:account,sourceMessageId:x.source,sourceAt:x.sourceAt,attemptedAt,attempts:old?(Number(old.attempts)||1)+1:1,status:'attempted'}})
      person.automaticSendChecks=[...retained,...markers]
      await persist(db)
      try{
        const remote=canReuse?cached:await withReadReason('automatic-send-reconciliation',()=>fetchContactSnapshot(uid))
        if(!processingAllowed()||cleanUid(typeof selfUid==='function'?await selfUid():selfUid)!==account||!Array.isArray(remote))throw Error('account-or-snapshot-changed')
        const plans=historicalReviewPlans(db,uid,account,remote,adapter)
        for(const marker of markers){
          const plan=plans.find(p=>p.source===marker.sourceMessageId&&p.sourceAt===marker.sourceAt)
          marker.checkedAt=Math.max(0,Math.trunc(now()))
          marker.status=plan?.resolution==='reviewed-delivered'?'evidence-delivered':plan?.resolution==='reviewed-not-sent'?'evidence-not-sent':'inconclusive'
          if(plan){marker.evidenceAt=plan.finishedAt;const settled=await applyAutomaticPlan(db,uid,account,remote,adapter,plan);if(settled)marker.status=settled}
        }
        await persist(db);return {status:'checked-historical'}
      }catch{
        for(const marker of markers){if(marker.status==='attempted'){marker.status='read-failed';marker.checkedAt=Math.max(0,Math.trunc(now()))}}
        await persist(db).catch(()=>{});return {status:'read-failed'}
      }
    }
    for(const candidate of candidates){
      const {uid,person,source,sourceAt}=candidate;
      const cached=conversationSnapshots?.get(uid);
      const canReuse=Array.isArray(cached)&&conversationSnapshots?.complete?.has(uid);
      if(!canReuse){let gate;try{gate=getAutomaticSendCheckReadGate()}catch{gate={allowed:false}}
        if(gate?.allowed!==true)return {status:'deferred'};}
      let adapter;try{adapter=captureSendReceiptReview(account)}catch{}
      if(!adapter||typeof adapter.inspect!=='function')continue;
      const attemptedAt=Math.max(0,Math.trunc(now()));
      const old=priorCheck(person,source,sourceAt)
      const attempts=old?(Number(old.attempts)||1)+1:1
      person.automaticSendCheck={accountUid:account,sourceMessageId:source,sourceAt,attemptedAt,attempts,status:'attempted'};
      // If this write fails, no network read is issued. If it succeeds, the
      // attempt is consumed even if the process dies before/while reading.
      await persist(db);
      try{
        const remote=canReuse?cached:await withReadReason('automatic-send-reconciliation',()=>fetchContactSnapshot(uid));
        const currentAccount=cleanUid(typeof selfUid==='function'?await selfUid():selfUid);
        if(!processingAllowed()||currentAccount!==account||!Array.isArray(remote))throw Error('account-or-snapshot-changed');
        const assessment=assessRecheck(db,uid,account,remote);
        const plan=reviewPlan(db,uid,account,remote,assessment,adapter)||historicalReviewPlans(db,uid,account,remote,adapter).find(p=>p.source===source&&p.sourceAt===sourceAt);
        let status=plan?.resolution==='reviewed-delivered'?'evidence-delivered':
          plan?.resolution==='reviewed-not-sent'?'evidence-not-sent':'inconclusive';
        if(plan){const settled=await applyAutomaticPlan(db,uid,account,remote,adapter,plan);if(settled)status=settled}
        person.automaticSendCheck={accountUid:account,sourceMessageId:source,sourceAt,attemptedAt,
          checkedAt:Math.max(0,Math.trunc(now())),attempts,status,...(plan?{evidenceAt:plan.finishedAt}:{})};
        await persist(db);
        return {status};
      }catch(error){
        // The persisted attempted marker is deliberately not cleared: a failed
        // read consumes one opportunity; only one bounded retry is permitted.
        person.automaticSendCheck={accountUid:account,sourceMessageId:source,sourceAt,attemptedAt,
          checkedAt:Math.max(0,Math.trunc(now())),attempts,status:'read-failed'};
        await persist(db).catch(()=>{});
        logger.warn?.('私信未知发送结果自动核实失败（不含正文或平台错误）');
        return {status:'read-failed'};
      }
    }
    return null;
  }
  async function settleContactSend(uid,token,resolution){
    const unavailable=message=>({ok:false,state:'review-unavailable',message});
    uid=cleanUid(uid);
    if(!uid||! /^[a-f0-9]{64}$/.test(token||'')||!['reviewed-delivered','reviewed-not-sent'].includes(resolution)||outboundTest||typeof captureSendReceiptReview!=='function')return unavailable('请先检查原事务，再确认核实结果');
    if(polling)return unavailable('私信账本正在处理，请稍后重新检查');
    polling=true;
    try{
      await mkdir(dataDir,{recursive:true});if(!await enterLock())return unavailable('私信账本暂时被占用，请重新检查');
      try{
        const account=cleanUid(typeof selfUid==='function'?await selfUid():selfUid),adapter=captureSendReceiptReview(account);
        if(!account||account===uid||!adapter)return unavailable('当前账号不可核验');
        const remote=await withReadReason('manual-contact-check',()=>fetchContactSnapshot(uid));
        if(!Array.isArray(remote)||cleanUid(typeof selfUid==='function'?await selfUid():selfUid)!==account)return unavailable('账号或平台会话已变化');
        const db=await load(),plan=reviewPlans(db,uid,account,remote,adapter).find(x=>x.token===token&&x.resolution===resolution);
        if(!plan)return unavailable('原事务或平台会话已变化，请重新检查；未发起回复');
        const result=adapter.settle({uid,eventBase:plan.eventBase,expectedFinishedAt:plan.finishedAt,resolution,platformMessageKey:plan.platformMessageKey,confirmed:true});
        if(result?.ok!==true||! /^[a-f0-9]{64}$/.test(result.reviewId||''))return unavailable('原事务核实未完成，继续冻结');
        const person=db.people[uid],msg={uid,id:plan.source,time:plan.sourceAt};
        // The source is already durable in seen. Complete only its old queue
        // reservation; never clear seen or reopen an ordinary automatic replay.
        const delivered=resolution==='reviewed-delivered';
        const latest=person.lastInboundOutcome?.status==='send-unknown'&&person.lastInboundOutcome.inboundAt===plan.sourceAt
        if(latest)person.manualSendReview={sourceMessageId:plan.source,sourceAt:plan.sourceAt,at:result.reviewedAt,resolution,
          retryBase:delivered?'':'review:'+result.reviewId};
        if(person.stranger?.sourceMessageId===plan.source&&['pending','uncertain'].includes(person.stranger.status))person.stranger.status=delivered?'sent':'reviewed-not-sent';
        if(person.manualRecheck?.sourceMessageId===plan.source&&person.manualRecheck.status==='send-unknown')delete person.manualRecheck;
        if(delivered)person.lastRepliedAt=Math.max(Number(person.lastRepliedAt)||0,plan.outgoingAt);
        markSeen(person,msg,delivered?'delivered':'send-blocked',now());
        const seen=seenDisposition(person,plan.source);if(seen)seen.reviewed=true
        if(latest)recordInboundOutcome(person,msg,now(),delivered?'delivered':'send-blocked',delivered?'operator-reviewed-delivery':'operator-reviewed-not-sent');
        await persist(db);
        lifeInbox.complete(uid,plan.source);
        if(delivered)await projectReviewedDelivery(adapter,uid,plan);
        return {ok:true,state:resolution,message:delivered?'已人工核实原平台回复，原事务已结算；未重复发送。':'原失败事务已人工结算，未发送私信。可再次检查遗漏私信，由鱼鱼按原权限自主考虑。'};
      }finally{await leaveLock();}
    }finally{polling=false;}
  }
  // Read-only preview. It has NO side effects on inbox cursor, seen IDs,
  // sender approvals, model decisions or platform writes.
  async function inspectContact(uid){
    uid=cleanUid(uid);
    if(!uid||typeof fetchContactSnapshot!=='function')return {ok:false,state:'invalid',message:dmContactRecheckMessage('invalid')};
    if(polling)return {ok:false,state:'busy',message:'私信引擎正在工作，请稍后检查'};
    const account=cleanUid(typeof selfUid==='function'?await selfUid():selfUid);
    if(!account||account===uid)return {ok:false,state:'invalid',message:dmContactRecheckMessage('invalid')};
    // The account adapter checks Bilibili binding and the shared read budget.
    let inspectSendReceipt,reviewAdapter;try{inspectSendReceipt=captureSendReceiptInspection?.(account);reviewAdapter=captureSendReceiptReview?.(account)}catch{}
    const raw=await withReadReason('manual-contact-check',()=>fetchContactSnapshot(uid));
    const newAccount=cleanUid(typeof selfUid==='function'?await selfUid():selfUid);
    if(newAccount!==account) return {ok:false,state:'account-changed',message:'账号已切换，请重新检查'};
    if(!Array.isArray(raw))throw Error('私信平台读取结果不完整');
    const db=await load(),state=assessRecheck(db,uid,account,raw);
    let sendEvidence=null;
    if(state.state==='outcome-unknown'&&state.sourceMessageId&&typeof inspectSendReceipt==='function'){
      try{
        const reviewedBase=db.people?.[uid]?.manualSendReview?.sourceMessageId===state.sourceMessageId?db.people[uid].manualSendReview.retryBase:'';
        const row=reviewedBase&&reviewAdapter?reviewAdapter.inspect({uid,eventBase:reviewedBase}):inspectSendReceipt({uid,sourceMessageId:state.sourceMessageId});
        const outcome=db.people?.[uid]?.lastInboundOutcome;
        // Exact historical source only; a different message or a later failure
        // must not be used to explain this particular incoming message.
        if(row?.state==='uncertain'&&outcome?.status==='send-unknown'&&outcome.inboundAt===state.latestAt&&Number.isSafeInteger(row.finishedAt)&&row.finishedAt<=outcome.at&&Number.isSafeInteger(row.postCode)&&row.postCode!==0)
          sendEvidence={state:'uncertain',postCode:row.postCode,at:row.finishedAt};
      }catch{}
    }
    const reviews=reviewPlans(db,uid,account,raw,reviewAdapter);
    const publicReviews=reviews.map(review=>({resolution:review.resolution,token:review.token,at:review.finishedAt}))
    return {ok:true,state:state.state,message:state.message,latestAt:state.latestAt||0,
      ...(publicReviews.length?{manualSendReview:publicReviews[0],manualSendReviews:publicReviews}:{}),
      alreadySeen:state.alreadySeen,checkedAt:state.checkedAt,
      ...(state.seenDisposition?{seenDisposition:state.seenDisposition}:{}),
      ...(sendEvidence?{sendEvidence}:{}),
      ...(state.permissionReason?{permissionReason:state.permissionReason}:{}),
      ...(state.state==='eligible'?{token:makeRecheckToken(account,uid,state.candidate.id,state.candidate.time)}:{})};
  }

  const processingAllowed=()=>{try{return canProcess()===true}catch{return false}};
  async function poll({fastUid='',manualUid='',manualToken='',continuationOnly=false,ownerPriority=false,deferredSince=0,discoveryRevision=undefined,forceFullDiscovery=false}={}) {
    if(!processingAllowed())return {skipped:'session-integration-paused'};
    fastUid=cleanUid(fastUid)
    continuationOnly=continuationOnly===true
    manualUid=cleanUid(manualUid);
    if((manualUid&&(!/^[a-f0-9]{64}$/.test(manualToken)||typeof fetchContactSnapshot!=='function'||fastUid||continuationOnly))||
      (continuationOnly&&(fastUid||manualUid||typeof fetchContactSnapshot!=='function')))
      return {ok:false,state:'invalid',message:'请先检查该联系人，再确认重新考虑'};
    const ownerTurn=ownerPriority===true&&fastUid&&nextOwnerUid()===fastUid?ownerLane:null
    let ownerCheckStarted=false
    if(ownerPriority&&!ownerTurn)return {skipped:'inactive-owner-priority'}
    if(fastUid&&!ownerTurn&&(getConfig()?.dmActivePollEnabled===false||!activeSessions.has(fastUid)||now()-activeSessions.get(fastUid).at>=activeWindow()))return {skipped:'inactive-session'}
    if (polling) return { skipped: 'busy' };
    const opt = resolveOptions(getConfig());
    if (!opt.enabled) return { skipped: 'disabled' };
    polling = true;
    try {
      await mkdir(dataDir, { recursive: true });
      if (!await enterLock()) return { skipped: 'locked' };
      try {
        const db = await load();
        // Under the existing DM lock: erase expired raw text before generating
        // any reply. Keep deduplication, no-contact and approval facts intact.
        const retention = pruneAllConversationContext(db,opt);
        if(retention.changed) await persist(db);
        const me = cleanUid(typeof selfUid === 'function' ? await selfUid() : selfUid);
        if(!processingAllowed())return {skipped:'session-integration-paused'};
        if (!me) throw new Error('未能确认 B站登录账号 UID，停止回复以避免回复自己');
        if(outboundTest&&!outboundTest.current(me))return {skipped:'outbound-test-account-changed'};
        // A targeted poll belongs to the account that opened the active
        // conversation. Switching B站 accounts must invalidate the lane.
        if(activeAccountUid&&activeAccountUid!==me){
          activeSessions.clear();activeAccountUid=me;
          return {skipped:'active-account-changed'};
        }
        activeAccountUid=me;
        p6LastAccountUid=me;p6LastTurn=db.p6LastTurn||null;
        if(ownerTurn){
          if(!db.initialized||ownerScope()!==ownerTurn||ownerTurn.account!==me)return {skipped:'owner-priority-scope-or-baseline'}
          ownerTurn.checkedAt=now();ownerTurn.lastCheckedAt=now();ownerTurn.checks++;ownerCheckStarted=true;
        }else if(fastUid){const row=activeSessions.get(fastUid);if(!db.initialized||getConfig()?.dmActivePollEnabled===false||!row||now()-row.at>=activeWindow())return {skipped:'inactive-session'};row.checkedAt=now();lastFastAt=now();fastChecks++}
        let manual=null;
        let raw,scanRemaining=0,scannedRevision=discoveryRevision,snapshotVersion,incrementalDiscovery=false,listIncomplete=false;
        const conversationSnapshots=new Map();
        conversationSnapshots.complete=new Set();
        const onConversation=(uid,rows,meta)=>{if(Array.isArray(rows)){conversationSnapshots.set(uid,rows);if(meta?.complete===true)conversationSnapshots.complete.add(uid);else conversationSnapshots.complete.delete(uid)}};
        const automaticReady=new Set()
        if(manualUid){
          if(!db.initialized)return {ok:false,state:'baseline',message:'私信账本尚未建立基础记录，不能重播旧消息'};
          const platform=await withReadReason('manual-reconsider',()=>fetchContactSnapshot(manualUid));
          if(!Array.isArray(platform))throw TypeError('定向消息读取无效');
          const stillMe=cleanUid(typeof selfUid==='function'?await selfUid():selfUid);
          if(stillMe!==me)return {ok:false,state:'account-changed',message:'账号切换，已停止手动复核'};
          onConversation(manualUid,platform);
          manual=assessRecheck(db,manualUid,me,platform);
          if(manual.state!=='eligible')return {ok:false,state:manual.state,message:manual.message};
          const token=makeRecheckToken(me,manualUid,manual.candidate.id,manual.candidate.time);
          if(token!==manualToken)return {ok:false,state:'preview-stale',message:'最新消息或本地状态有变化，请重新检查'};
          raw=[{senderUid:manualUid,messageId:manual.candidate.id,timestampMs:manual.candidate.time,
            text:manual.candidate.text,incoming:true,
            ...(manual.candidate.imageUrl?{imageUrl:manual.candidate.imageUrl}:{})}];
        }else if(continuationOnly){
          if(!lifeInbox.due(1).length)return {skipped:'no-due-continuation'}
          raw=[]
        }else raw=await fetchIncoming(fastUid?{fastUid,onConversation}:{initializing:!db.initialized,discoveryRevision,forceFullDiscovery,knownContactUids:Object.entries(db.people||{}).filter(([,person])=>Number(person?.lastRepliedAt)>0).map(([uid])=>uid),onConversation,onScanProgress:progress=>{
          if(!Number.isSafeInteger(progress?.remaining)||progress.remaining<0)throw Error('私信扫描进度无效');
          scanRemaining=progress.remaining;
          if(Number.isSafeInteger(progress.discoveryRevision))scannedRevision=progress.discoveryRevision;
          if(Number.isSafeInteger(progress.snapshotVersion))snapshotVersion=progress.snapshotVersion;
          incrementalDiscovery=progress.incrementalDiscovery===true;
          listIncomplete=progress.listIncomplete===true;
        }});
        if(!processingAllowed())return {skipped:'session-integration-paused'};
        if (!Array.isArray(raw)) throw new TypeError('fetchIncoming must return an array');
        // Retrieve only bounded, due Life tasks with an authenticated read.
        // A cursor may already have moved; a previously fetched DM must not
        // depend on Bilibili announcing another unread event to be retried.
        if(ownerTurn&&ownerScope()!==ownerTurn)return {skipped:'owner-priority-scope-changed'}
        const verified=raw.map(x=>validIncoming(x,me)).filter(Boolean);
        // Do not let a fresh priority read overtake an unseen historical stop
        // instruction. Leave that conversation to the ordinary reconciliation.
        if(ownerTurn&&verified.some(m=>m.uid===ownerTurn.uid&&m.time<ownerTurn.since&&!db.people?.[m.uid]?.seen?.includes(m.id)&&!lifeInbox.has(m.uid,m.id)&&dmContactInstruction(m.text)==='stop'))return {skipped:'owner-history-boundary-pending'};
        const normalized=verified.filter(m=>!ownerTurn||(m.uid===ownerTurn.uid&&(m.time>=ownerTurn.since||lifeInbox.has(m.uid,m.id))));
        if(db.initialized&&!fastUid&&!manualUid)await reconcileSeenLife(db,me)
        if(db.initialized&&!manualUid&&!outboundTest&&typeof getInboundFreshnessBoundary==='function'){
          // A legacy task may have been queued under a lossy message key.
          // Compare its source time with the durable session boundary before
          // any continuation read/model call. Unknown boundaries fail closed.
          for(const task of lifeInbox.entries()){
            if(task.status==='send-unknown'||task.status==='review-required'||task.freshness==='session-boundary-v1')continue
            let boundary=null
            try{boundary=typeof getInboundFreshnessBoundary==='function'?getInboundFreshnessBoundary(task.uid):null}catch{}
            const known=boundary?.known===true&&Number.isSafeInteger(boundary.timestampMs)&&boundary.timestampMs>0
            // Legacy rows have no proof they crossed the durable arrival
            // boundary. Even when a timestamp looks recent, do not infer that
            // a changed message key represents a new turn.
            if(!known||task.sourceAt<=boundary.timestampMs)lifeInbox.quarantineHistorical(task.uid,task.id)
          }
        }
        if(db.initialized&&!fastUid&&!manualUid&&typeof fetchContactSnapshot==='function'){
          const already=new Set(normalized.map(x=>x.uid+'\0'+x.id));
          // One authenticated detail response can verify several queued
          // messages from the same contact; avoid repeated B站 reads here.
          // Only cache in RAM for this poll: never persist private content.
          const recoverySnapshots=new Map()
          for(const task of lifeInbox.due(2)){
            if(!processingAllowed())break;
            const person=db.people?.[task.uid],recover=recoveryFor(person,task.id,task.sourceAt,me)
            if(person?.seen?.includes(task.id)&&!recover)continue
            if(!recover&&already.has(task.uid+'\0'+task.id))continue;
            // Reuse the ordinary scheduler and Bili read budget. A -509 or
            // exhausted read budget must never cause an extra recovery burst.
            let readGate
            try{readGate=getRecoveryReadGate()}catch{readGate={allowed:false}}
            if(readGate?.allowed!==true){
              const until=Number(readGate?.retryAt)||0
              if(until>now())lifeInbox.defer(task.uid,task.id,{delay:until-now()})
              break
            }
            try{
              let snapshot=recoverySnapshots.get(task.uid)||(conversationSnapshots.complete.has(task.uid)?conversationSnapshots.get(task.uid):null)
              if(!snapshot){
                snapshot=await withReadReason('life-continuation',()=>fetchContactSnapshot(task.uid))
                if(!processingAllowed())break;
                if(!Array.isArray(snapshot))throw Error('invalid-snapshot')
                recoverySnapshots.set(task.uid,snapshot)
                onConversation(task.uid,snapshot)
              }
              const match=snapshot.map(m=>snapshotMessage(task.uid,m,me)).find(m=>m?.id===task.id&&m.time===task.sourceAt);
              if(!match){if(recover){recover.status='held';await persist(db)}lifeInbox.review(task.uid,task.id);continue}
              if(recover){
                const checked=assessDmContactRecheck({uid:task.uid,accountUid:me,person,rawMessages:snapshot,now:now(),
                  enabled:opt.enabled,permissionAllowed:dmPermission(task.uid,person,opt).allowed})
                if(checked.state!=='eligible'||checked.candidate?.id!==task.id||checked.candidate.time!==task.sourceAt||!manualRoleAllowed(task.uid,opt)){
                  recover.status='held';await persist(db);lifeInbox.review(task.uid,task.id);continue
                }
                automaticReady.add(task.uid+'\0'+task.id)
              }
              if(!already.has(task.uid+'\0'+task.id)){normalized.push(match);already.add(task.uid+'\0'+task.id)}
            }catch(e){
              if(e?.code==='session-integration-paused'||!processingAllowed())break;
              // A failed targeted platform read may be a shared -509/backoff;
              // do not burst additional contacts in this same sweep.
              let gate={allowed:false}
              try{gate=getRecoveryReadGate()}catch{}
              const retryAt=Math.max(Number(e?.retryAt)||0,Number(gate?.retryAt)||0)
              lifeInbox.defer(task.uid,task.id,{delay:Math.max(5*60_000,retryAt-now())});break
            }
          }
        }
        if(!processingAllowed())return {skipped:'session-integration-paused'};
        const rows = normalized.sort((a,b) => a.time - b.time || a.id.localeCompare(b.id));
        const seenRows=rows.filter(m=>db.people?.[m.uid]?.seen?.includes(m.id)).length;
        const seenReasons=Object.create(null);
        for(const m of rows){
          const person=db.people?.[m.uid];if(!person?.seen?.includes(m.id))continue;
          const status=Array.isArray(person.seenDispositions)?person.seenDispositions.find(x=>x?.id===m.id)?.status:null;
          const code=seenDispositionCodes.has(status)?status:'legacy-unknown';
          seenReasons[code]=(seenReasons[code]||0)+1;
        }
        const scanOutcomes=new Map();
        const noteInboundOutcome=(person,...args)=>{
          recordInboundOutcome(person,...args);
          if(person.lastInboundOutcome?.status)scanOutcomes.set(person,person.lastInboundOutcome.status);
        };
        const logScan=(fields)=>{
          if(outboundTest)return;
          // Only aggregate counters and existing enumerated outcome codes. No
          // UID, message ID, body, model explanation or raw provider error.
          const outcomes=Object.create(null);
          for(const status of scanOutcomes.values())outcomes[status]=(outcomes[status]||0)+1;
          logger.info?.('私信扫描结果（仅计数）：'+JSON.stringify({rows:rows.length,alreadySeen:seenRows,
            scanRemaining,...(listIncomplete?{listIncomplete:true}:{}),...(incrementalDiscovery?{incrementalDiscovery:true}:{}),scanSource:manualUid?'manual':ownerTurn?'owner-priority':fastUid?'targeted':continuationOnly?'continuation':'discovery',...fields,outcomes,seenReasons}));
        };
        lastPollAt = now();
        if (!db.initialized) {
          if(continuationOnly)return {skipped:'dm-inbox-not-initialized'}
          // Baseline existing inbox without replying. Avoid accidental mass replies on first startup.
          for (const msg of rows) {
            if(Number.isSafeInteger(deferredSince)&&deferredSince>0&&msg.time>=deferredSince)continue;
            const person=personOf(db,msg.uid)
            const instruction=dmContactInstruction(msg.text)
            // A pre-existing stop request is still a negative consent fact;
            // baselining means no reply, not forgetting the person's boundary.
            if(instruction)setContactBoundary(person,me,instruction==='stop'?'stop':'resumed',msg)
            if(!person.seen.includes(msg.id))markSeen(person,msg,'history-baseline',now())
          }
          // Partial first scan is not an inbox baseline. Persist seen rows,
          // but keep baselining old messages until all eligible sessions settle.
          db.initialized = scanRemaining===0&&!incrementalDiscovery&&!listIncomplete;
          await persist(db);
          if(!(Number.isSafeInteger(deferredSince)&&deferredSince>0)){
            if(!fastUid&&!manualUid&&!continuationOnly&&typeof onScanSettled==='function')await onScanSettled();
            lastError = '';
            logScan({phase:'baseline',initialized:db.initialized,sent:0});
            return { initialized: db.initialized, baselined: rows.length, sent: 0, ...(scannedRevision!==undefined?{discoveryRevision:scannedRevision}:{}),
          ...(snapshotVersion!==undefined?{snapshotVersion}:{}),...(incrementalDiscovery?{incrementalDiscovery:true}:{}),...(listIncomplete?{listIncomplete:true}:{}), ...(scanRemaining?{scanRemaining}:{}) };
          }
          // The pause boundary is trusted local metadata, not a replay grant.
          // New rows still enter the ordinary inbox and all original gates.
        }
        // Reconcile at most one exact unknown outbound transaction during an
        // ordinary authenticated inbox sweep. Reuse a full detail snapshot from
        // this same poll when available; otherwise use the existing 50-message
        // authenticated contact read and shared platform budget.
        if(db.initialized&&!manualUid&&!continuationOnly&&!fastUid){
          try{await automaticallyCheckOneUnknownSend(db,me,conversationSnapshots)}
          catch{logger.warn?.('私信未知发送结果自动核实未能保存检查状态；本轮未继续读取或发送')}
        }
        // Durable Life task metadata is written BEFORE the ordinary scan cursor
        // is allowed to commit. No plaintext conversation is stored here.
        const freshRows=rows.filter(m=>!db.people?.[m.uid]?.seen?.includes(m.id)&&
          !lifeInbox.has(m.uid,m.id));
        const freshSenders=new Set(freshRows.map(m=>m.uid));
        // Reliable old Life retries can remain unprocessed for hours. They
        // must not reset the ordinary inbox's adaptive quiet clock as if
        // another authenticated message had just arrived.
        const freshIncomingContacts=freshSenders.size;
        if(!manualUid)lifeInbox.observe(rows.filter(m=>!db.people?.[m.uid]?.seen?.includes(m.id)));
        // A genuinely new turn may join older deferred turns from the same
        // sender instead of artificially hiding the earlier context.
        if(freshSenders.size)lifeInbox.wakeForNewMessage(freshSenders);
        // Keep a 24h sliding window for the legacy daily cap, and a 1h subset for rate limiting.
        db.sentAt = db.sentAt.filter(t => Number.isFinite(t) && t > now() - 86400_000);
        const unprocessed = new Map();
        let queuedNotEligibleRows=0;
        for (const msg of rows) {
          const person = personOf(db, msg.uid);
          if ((!person.seen.includes(msg.id)||(manual&&manual.candidate?.id===msg.id)||automaticReady.has(msg.uid+'\0'+msg.id)) &&
              (manual || lifeInbox.eligible(msg.uid,msg.id))) {
            if (!unprocessed.has(msg.uid)) unprocessed.set(msg.uid, []);
            unprocessed.get(msg.uid).push(msg);
          }else if(!person.seen.includes(msg.id))queuedNotEligibleRows++;
        }
        // Historical approval rows are evidence only, never inbound work.
        let sent = 0, failed = 0, ignored = 0, deferred = 0;
        for (const [uid, grouped] of unprocessed) {
          if(!processingAllowed())break;
          const person = personOf(db, uid);
          let messages=grouped;
          if(grouped.length>1&&grouped.some(m=>automaticReady.has(uid+'\0'+m.id))){
            for(const m of grouped.filter(m=>automaticReady.has(uid+'\0'+m.id))){
              const r=recoveryFor(person,m.id,m.time,me)
              if(r){r.status='held';await persist(db);lifeInbox.review(uid,m.id)}
            }
            messages=grouped.filter(m=>!automaticReady.has(uid+'\0'+m.id))
            if(!messages.length)continue
          }
          const latestName=messages.findLast(x=>x.nickname)?.nickname || '';
          if(latestName)person.nickname=latestName;
          if(!person.nickname && typeof lookupNickname==='function' && (nicknameNextCheck.get(uid)||0)<=now()) {
            nicknameNextCheck.set(uid,now()+10*60_000); // absent names retry in 10 minutes, not 6h
            try {const name=cleanString(await lookupNickname(uid),60).replace(/[<>\r\n]/g,'');if(name){person.nickname=name;nicknameNextCheck.set(uid,now()+6*3600_000);}}catch{}
          }
          // An explicit request to stop DM contact wins before model generation,
          // approval resumes or sending. Mark seen and persist before continuing.
          // Later authenticated opt-in only clears the negative boundary; it
          // never grants any new stranger/whitelist write permission.
          let contactChanged=false;
          for(const msg of messages){
            const instruction=dmContactInstruction(msg.text);
            if(!instruction)continue;
            setContactBoundary(person,me,instruction==='stop'?'stop':'resumed',msg);
            contactChanged=true;
          }
          if(contactChanged){
            await persist(db);
            if(contactBoundary(person,me)?.status==='stop'){
              for(const msg of messages)markSeen(person,msg,'recipient-opted-out',now(),'recipient-opted-out');
              appendIncomingHistory(person,messages,opt.historyLimit);
              await persist(db);completedLife(messages);
              ignored+=messages.length;
              continue;
            }
          }
          // Capture only verified, newly incoming messages; no assistant reply / old inbox baseline.
          if(typeof onIncoming==='function')for(const msg of messages){
            if(automaticReady.has(msg.uid+'\0'+msg.id))continue
            try{await onIncoming({uid,text:msg.text,messageId:msg.id,time:msg.time})}
            catch(e){logger.warn?.('白名单好友爱好观察失败：'+String(e?.message||e).slice(0,100))}
          }
          const trusted = opt.whitelist.has(uid)||uid===opt.ownerUid;
          const isOwner=uid===opt.ownerUid;
          const stranger = !trusted;
          const count = Number.isInteger(person.stranger?.count) ? person.stranger.count : (person.stranger ? 1 : 0);
          // 唯一 SocialPolicyGate 裁决 DM 写权限；关系阶段/人格意愿不能授予发送权。
          // 未确认的上一条发送由 DM 状态本身额外阻断，防止丢回执后自动重发。
          const permission=dmPermission(uid,person,opt);
          const allowed=permission.allowed;
          if (!allowed) {
            // A known capability restriction is a technical preflight block, not a Life choice.
            const platformBlocked=permission.reason==='platform-dm-send-restricted';
            noteInboundOutcome(person,messages.at(-1),now(),platformBlocked?'send-blocked':'permission-denied',platformBlocked?'preflight-failed':'policy-denied',permission.reason);
            if(platformBlocked)appendIncomingHistory(person,messages,opt.historyLimit);
            // Do not silently present a policy-denied turn as an AI decision
            // or delivery. Keep anti-replay; no retrospective automatic send
            // when owner grants new consent. Explicit recheck uses current gates.
            for (const msg of messages) markSeen(person,msg,platformBlocked?'send-blocked':'permission-denied',now(),permission.reason);
            ignored += messages.length;
            await persist(db);completedLife(messages);
            continue;
          }
          // A newly authenticated, permitted inbound turn opens the short
          // read-only fast lane even when the model later stays silent or fails.
          // Do not create fast sessions from unverified inbox listings.
          // An OLD technical retry is not new conversation activity. Reopening
          // the fast lane on each unsuccessful retry could poll this same
          // contact indefinitely (even though no fresh message arrived).
          if(freshSenders.has(uid))noteActive(uid,{preserveOwnerCheck:!!ownerTurn});
          // Limit global sends; do not consume message IDs while deferred.
          // 兼容旧白名单语义：全局自动私信限额只约束普通用户；
          // 信任白名单仍不受此配额影响，但照常遵守发送冷却。
          if (sent >= opt.maxPerPoll) { deferred += messages.length; continue; }
          if (!trusted && !isOwner && (db.sentAt.filter(t => t > now() - 3600_000).length >= opt.maxPerHour
            || (opt.maxPerDay > 0 && db.sentAt.length >= opt.maxPerDay))) { for(const m of messages)lifeInbox.defer(m.uid,m.id,{delay:10*60_000});deferred += messages.length; continue; }
          if (now() - person.lastRepliedAt < opt.whitelistCooldownMs) { for(const m of messages)lifeInbox.defer(m.uid,m.id,{delay:Math.max(90_000,opt.whitelistCooldownMs)});deferred += messages.length; continue; }
          const latest = messages[messages.length - 1];
          const automaticRetry=messages.length===1&&automaticReady.has(uid+'\0'+latest.id)?recoveryFor(person,latest.id,latest.time,me):null
          // Claim under the ordinary DM lock before invoking any model. An
          // interrupted/manual attempt is never replayed blindly on restart.
          if(manual&&manual.candidate?.id===latest.id){
            person.manualRecheck={accountUid:me,sourceMessageId:latest.id,at:now(),status:'reserved'};
            await persist(db);
          }
          const localHistory=person.history.filter(h=>!(h.role==='user'&&messages.some(m=>Number(h.at)===m.time&&h.text===m.text)));
          const history=mergeDmDecisionHistory(localHistory,conversationSnapshots.get(uid),{messages,uid,atNow:now(),historyLimit:opt.historyLimit});
          const olderContext = opt.historyLimit ? dmOlderContextText(person) : '';
          // Snapshot the *arrival boundary* before the potentially lengthy Life
          // model decision, not the mutable set of messages handled so far.
          const arrivalBoundary=decisionSnapshot(rows,uid,now());
          let generated;
          // Every authorized DM turn uses the same AI decision call. It also returns any read-only
          // TODO proposal; there is no second intent-extraction model request.
          if(!manualUid){
            if(!messages.every(m=>lifeInbox.eligible(m.uid,m.id))){deferred+=messages.length;continue}
            if(!messages.every(m=>lifeInbox.claim(m.uid,m.id))){deferred+=messages.length;continue}
          }
          if (typeof generateReply !== 'function') { deferredLife(messages);failed++; logger.warn?.('DM AI adapter is not configured'); continue; }
          try { const request={ uid, messageId:latest.id, text: latest.text, ...(latest.imageUrl?{imageUrl:latest.imageUrl}:{}), imageUrls:[...new Set(messages.map(m=>m.imageUrl).filter(Boolean))].slice(0,3), messages: messages.map(m => m.text),
            messageIds:messages.map(m=>m.id),timestampMs:latest.time,senderName:person.nickname,history,olderContext,stranger,
            canSkip:true,authorization:trusted?'trusted':'stranger',
            socialAutonomy:true,threadKey:`dm:${uid}`,trigger:'incoming',continuity:{phase:dmConversationPhase(latest.text)} };
            generated=await generateReply(outboundTest?outboundTest.modelRequest(me,'dm',request):request); }
          catch (e) {
            // Failed provider requests are technical failures, NEVER a voluntary
            // social skip. Preserve unread incoming IDs for safe later polling.
            if(e?.code==='session-integration-paused'||!processingAllowed()){
              for(const msg of messages)lifeInbox.defer(msg.uid,msg.id,{delay:90_000,unattempted:true});
              deferred+=messages.length;break;
            }
            const admissionBusy=e?.code==='life-admission-preflight-deferred'
            // Queue/resource rejection before any model request is not a Life
            // choice or an actual provider attempt. Preserve the bounded
            // attempt allowance instead of stranding an unread DM in review.
            const capacityBusy=!admissionBusy&&e?.workNotStarted===true&&
              /^life-resource-/.test(String(e?.code||''))
            const unstarted=admissionBusy||capacityBusy
            noteInboundOutcome(person,latest,now(),admissionBusy?'life-admission-deferred':capacityBusy?'model-capacity-deferred':'model-failed',
              admissionBusy?'life-admission-busy':capacityBusy?'model-capacity-busy':'technical-model-error');
            p6LastTurn={at:now(),status:unstarted?'technical-deferred':'technical-failure',proposed:0,planned:0,confirmed:0,
              reason:admissionBusy?'life-admission-busy':capacityBusy?'model-capacity-busy':'model-unavailable'}
            db.p6LastTurn=p6LastTurn;await persist(db)
            if(unstarted){
              const next=Number(e?.retryAt)||0
              // A live holder can settle well BEFORE its maximum claim TTL.
              // Recheck soon instead of treating the TTL as a release deadline.
              // A review-required or unknown send remains blocked by the real
              // admission fence; this only schedules another read-only check.
              const delay=capacityBusy||e?.admissionReason==='life-choice-in-progress' ? 60_000 :
                next>now()?Math.max(90_000,Math.min(30*60_000,next-now()+3000)):90_000
              for(const msg of messages)lifeInbox.defer(msg.uid,msg.id,{delay,unattempted:true})
              deferred+=messages.length
              const reason=['life-choice-in-progress','life-choice-review-required',
                'life-cross-channel-rest','life-admission-storage-unavailable'].includes(e?.admissionReason)?e.admissionReason:'other'
              const channel=['dm','comment','video','other'].includes(e?.admissionChannel)?e.admissionChannel:'unknown'
              const stage=['considering','approved'].includes(e?.admissionStage)?e.admissionStage:'unknown'
              const age=Number.isFinite(e?.admissionAgeBucket)?Math.max(0,Math.min(600,Math.trunc(e.admissionAgeBucket))):'unknown'
              logger.warn?.(`DM model not started; deferred without consuming a decision attempt; reason=${capacityBusy?'model-capacity-busy':reason} holder=${channel}/${stage} ageBucketSeconds=${age}`)
            }else{
              deferredLife(messages);failed++;
              // No contact identifiers or raw provider/model text in routine logs.
              const reason=e?.code==='social-decision-invalid-json'?'invalid-json':modelFailureEvidence(e).category;
              logger.warn?.(`DM AI generation failed (technical, not skipped); reason=${reason}; messages=${messages.length}; continuation=deferred`)
            }
            continue;
          }
          let decision=normalizeGeneratedDecision(generated);
          // The host sealed one Life choice BEFORE the platform pre-send
          // snapshot. When that snapshot or a LOCAL policy gate rejects the
          // reply, the send() callback never runs and cannot settle its
          // approved cross-process claim. Release ONLY while no remote send
          // was attempted. A used/unknown send must remain frozen.
          let unsentSettled=false;
          const settleUnsentLifeDecision=async()=>{
            if(unsentSettled||!decision.lifeWillingnessProof)return;
            unsentSettled=true;
            try{
              const result=typeof onUnsentLifeDecision==='function'
                ?await onUnsentLifeDecision(decision.lifeWillingnessProof)
                :{ok:false};
              if(result?.ok!==true)logger.warn?.('DM unused Life approval was not settled; retaining admission fence for safety');
            }catch{logger.warn?.('DM unused Life approval settlement failed; retaining admission fence for safety')}
          };
          if(!processingAllowed()){
            await settleUnsentLifeDecision();
            for(const msg of messages)lifeInbox.defer(msg.uid,msg.id,{delay:90_000,unattempted:true});
            deferred+=messages.length;break;
          }
          if(outboundTest&&!outboundTest.current(await (typeof selfUid==='function'?selfUid():selfUid))){await settleUnsentLifeDecision();return {skipped:'outbound-test-account-changed'};}
          const evidenceCurrent=()=>{try{return !decision.validateRevisit||decision.validateRevisit()===true}catch{return false}}
          if(!evidenceCurrent()){await settleUnsentLifeDecision();deferredLife(messages);failed++;continue;}
          if(opt.p6Enabled===false){
            if(decision.action==='defer')decision={action:'skip',messages:[]};
            if(decision.action==='reply')decision={...decision,messages:decision.messages.slice(0,1)};
          }
          // Program suppression is not the model's voluntary silence. No send
          // was attempted; retain the original bounded inbox retry/review path.
          if(decision.suppression==='safety-blocked'){
            await settleUnsentLifeDecision();
            noteInboundOutcome(person,latest,now(),'safety-blocked','factual-or-safety-gate');
            p6LastTurn={at:now(),status:'error',proposed:0,planned:0,confirmed:0,reason:'factual-or-safety-gate'};
            db.p6LastTurn=p6LastTurn;await persist(db);deferredLife(messages);failed++;continue;
          }
          if(decision.action==='invalid'||decision.suppression==='model-invalid'){
            await settleUnsentLifeDecision();
            noteInboundOutcome(person,latest,now(),'model-invalid','model-decision-invalid');
            p6LastTurn={at:now(),status:'invalid',proposed:0,planned:0,confirmed:0,reason:'model-decision-invalid'};
            db.p6LastTurn=p6LastTurn;await persist(db);deferredLife(messages);
            failed++;logger.warn?.(`DM AI returned an invalid autonomy decision for uid=${uid}`);continue;
          }
          // Test decisions never produce a platform receipt or production history.
          if(outboundTest&&['skip','close','defer'].includes(decision.action)){
            await settleUnsentLifeDecision();
            outboundTest.record({account:me,channel:'dm',sourceIds:messages.map(m=>String(uid)+':'+String(m.id)),action:decision.action,actorUid:uid,threadKey:`dm:${uid}`,incoming:messages.map(m=>m.text)});
            markMessagesSeen(person,messages);await persist(db);completedLife(messages);ignored+=messages.length;continue;
          }
          if (decision.action === 'skip'||decision.action==='close') {
            await settleUnsentLifeDecision();
            // 真正静默：仅确认已读并保留同一用户的上下文；不占发送次数、冷却或陌生人配额。
            noteInboundOutcome(person,latest,now(),decision.action==='close'?'model-close':'model-skip','model-chose-'+decision.action);
            if(decision.action==='close')person.lastTopicState='settled';
            p6LastTurn={at:now(),status:'skipped',proposed:0,planned:0,confirmed:0,reason:'model-chose-'+decision.action};db.p6LastTurn=p6LastTurn;
            markMessagesSeen(person,messages,decision.action==='close'?'model-close':'model-skip');
            appendIncomingHistory(person,messages,opt.historyLimit);
            // A Life choice to remain silent does not cancel a separately
            // chosen action. Never treat an unverified/legacy proposal as a
            // write authorization; the later original tool verifies again.
            if(decision.nextAction&&typeof onVerifiedReply==='function'){
              person.pendingLifeAction={action:decision.nextAction.action,
                reason:String(decision.nextAction.reason||'').slice(0,160),
                sourceMessageId:String(latest.id).slice(0,150),intentProtocol:2,
                dueAt:now()+75_000,expiresAt:now()+24*3600_000,
                attempts:0,status:'pending',expressed:false};
            }
            await persist(db);completedLife(messages);
            journalPending(uid,person.pendingLifeAction,'queued');
            // A genuine close is a safe occasion to summarize the conversation.
            if(decision.action==='close'||decision.topicState==='settled')try{await onConversationSettled({uid})}
            catch{logger.warn?.('私信话题结束经历标记失败（不记录正文）')}
            ignored += messages.length;
            continue;
          }
          if(decision.action==='defer'){
            await settleUnsentLifeDecision();
            noteInboundOutcome(person,latest,now(),'model-defer','model-chose-defer');
            // Retired P6 timers cannot reopen a conversation without new input.
            p6LastTurn={at:now(),status:'deferred',proposed:0,planned:0,confirmed:0,
              reason:'model-chose-defer-no-appointment'};db.p6LastTurn=p6LastTurn;
            markMessagesSeen(person,messages,'model-defer');
            appendIncomingHistory(person,messages,opt.historyLimit);
            await persist(db);completedLife(messages);deferred+=messages.length;continue;
          }
          if(decision.action!=='reply'||!decision.messages.length||decision.messages.length>3){await settleUnsentLifeDecision();deferredLife(messages);failed++;logger.warn?.(`DM AI returned an invalid reply-bubble count for uid=${uid}`);continue;}
          if(decision.observationShare){
            const image=decision.observationShare
            if(!isOwner||typeof decision.validateRevisit!=='function'||!/^[a-f0-9]{32}$/.test(String(image.id||''))||!/^(storyboard|focus)-\d{2}\.jpg$/.test(String(image.file||''))||!/^[a-f0-9]{64}$/.test(String(image.digest||''))||decision.messages.length!==1||decision.messages[0]!==`[observation-image:${image.digest}]`){await settleUnsentLifeDecision();deferredLife(messages);failed++;continue;}
          }else if(decision.messages.some(x=>/\[observation-image:/i.test(x))){await settleUnsentLifeDecision();deferredLife(messages);failed++;continue;}
          let replyMessages=normalizeMessageBurst(decision.messages,{maxMessages:opt.p6Enabled?opt.p6MaxBubbles:1,maxChars:450,minMessages:1});
          // Legacy stranger consent was a single response per incoming turn, not a burst.
          if(stranger&&opt.legacyStrangerOnce)replyMessages=replyMessages.slice(0,1);
          p6LastTurn={at:now(),status:'prepared',proposed:decision.messages.length,planned:replyMessages.length,confirmed:0,
            reason:opt.p6Enabled===false?'p6-disabled':stranger&&opt.legacyStrangerOnce?'legacy-single-reply':decision.messages.length>replyMessages.length?'configured-cap':'model-chosen-count'};
          db.p6LastTurn=p6LastTurn;
          // 发送前最后一道授权状态保护，避免模型模仿历史话术反复索要申请暗号。
          {
            replyMessages=replyMessages.map(text=>/(暗号|审批|审核|才能)/u.test(text)?removeRepeatedApprovalInvitation(text):text).filter(text=>text!=='SKIP');
            if(!replyMessages.length){await settleUnsentLifeDecision();noteInboundOutcome(person,latest,now(),'safety-blocked','factual-or-safety-gate');p6LastTurn={...p6LastTurn,status:'error',reason:'factual-or-safety-gate'};db.p6LastTurn=p6LastTurn;await persist(db);deferredLife(messages);failed++;continue;}
          }
          // No programmatic appending of invitations/catchphrases to model text.
          // Shared per-recipient factual claims gate, BEFORE reserving a send.
          // A rejected draft is not an attempted platform send and never changes
          // the inbox cursor into an uncertain remote receipt.
          let factualFailure='';
          for(const reply of replyMessages){
            if(reply.length>450||!validateSocialReplyText(reply).ok){factualFailure='回复超过长度限制或包含未经授权的主动@';break;}
            // Reuse the exact selected share's live fact, not just a fresh
            // top-three ranking. No model output can manufacture this closure.
            let selectedShare
            try{selectedShare=decision.historicalShareFact?.({uid})}catch{}
            if(decision.historicalShareFact&&!selectedShare){factualFailure='historical-share-source-changed';break;}
            const recentFacts=getVerifiedFacts({uid,channel:'dm'});
            const factual=verifyLifeOutbound(reply,{channel:'dm',uid,
              events:[...(selectedShare?[selectedShare]:[]),...(Array.isArray(recentFacts)?recentFacts:[])],ownerText:messages.map(m=>m.text).join(' '),at:now()});
            if(!factual.ok){factualFailure=factual.reason;break;}
          }
          if(factualFailure){
            await settleUnsentLifeDecision();
            noteInboundOutcome(person,latest,now(),'safety-blocked','factual-or-safety-gate');
            p6LastTurn={...p6LastTurn,status:'error',reason:'factual-or-safety-gate'};db.p6LastTurn=p6LastTurn;await persist(db);
            deferredLife(messages);failed++;logger.warn?.('DM 回复未通过发送前核验：'+factualFailure);continue;
          }
          if(outboundTest){
            await settleUnsentLifeDecision();
            outboundTest.record({account:me,channel:'dm',sourceIds:messages.map(m=>String(uid)+':'+String(m.id)),action:'reply',messages:replyMessages,actorUid:uid,threadKey:`dm:${uid}`,incoming:messages.map(m=>m.text)});
            markMessagesSeen(person,messages);await persist(db);completedLife(messages);ignored+=messages.length;continue;
          }
          // A valid Life reply choice is NOT a platform delivery. Record that
          // precise phase before network recheck; never persist the reply text.
          // Manual contact rechecks already hold a one-shot `reserved` token.
          // Do not turn an intermediate model choice into a completed manual
          // review: that would consume the manual token before the send's
          // two independent platform checks and confirmed receipt.
          if(!manual){
            noteInboundOutcome(person,latest,now(),'model-reply-selected','model-chose-reply');
            await persist(db);
          }
          // The model may take several seconds. If a newer message arrived
          // while it was thinking, leave this turn unseen and let the next
          // poll reconsider the combined conversation instead of sending stale text.
          try{
            const freshRaw=await withReadReason('pre-send-verification',()=>fetchIncoming({probeOnly:true,forceUid:uid}));
            if(hasNewArrival(freshRaw,uid,me,person,arrivalBoundary)){
              await settleUnsentLifeDecision();
              noteInboundOutcome(person,latest,now(),'pre-send-superseded','new-message-arrived');
              p6LastTurn={...p6LastTurn,status:'superseded',reason:'new-message-arrived',confirmed:0};
              db.p6LastTurn=p6LastTurn;await persist(db);
              deferredLife(messages);deferred+=messages.length;continue;
            }
          }catch(e){
            await settleUnsentLifeDecision();
            noteInboundOutcome(person,latest,now(),'pre-send-read-blocked','platform-verification-unavailable');
            p6LastTurn={...p6LastTurn,status:'technical-deferred',reason:'platform-verification-unavailable',confirmed:0};
            db.p6LastTurn=p6LastTurn;await persist(db);
            deferredLife(messages);failed++;
            logger.warn?.('DM 发送前无法复核最新来信，本轮不发送：'+String(e?.message||e).slice(0,100));continue;
          }
          // Mark each inbound message before sending. A crash after remote success
          // must never trigger a duplicate automated message on process restart.
          person.lastTopicState=decision.topicState;
          const previousStrangerState=person.stranger?{...person.stranger}:null;
          if (stranger) person.stranger = { status: 'pending', count: count + 1, reservedAt: now(), sourceMessageId: latest.id };
          // 远端可能已发送成功但回执丢失：发送前持久化占位，避免重启后重复私信。

          // Reserve potential remote delivery BEFORE committing the seen IDs.
          // A crash between reservation and first send freezes, never replays.
          const previouslySeen=new Set(person.seen);
          const previousDispositions=Array.isArray(person.seenDispositions)?[...person.seenDispositions]:[];
          if(automaticRetry)automaticRetry.status='sending'
          uncertainLife(messages);
          markMessagesSeen(person,messages,'send-reserved');
          appendIncomingHistory(person,messages,opt.historyLimit);
          await persist(db);
          let remoteAttempted=false,sentThisTurn=0,deliveryPartial=false,partialUnknown=false;
          const confirmedTurnHistory=[];
          let postSendStage='not-eligible'; // privacy-safe phase only; no text or UID
          try {
            const reviewed=manual&&person.manualSendReview?.sourceMessageId===latest.id&&person.manualSendReview?.sourceAt===latest.time&&
              person.manualSendReview.resolution==='reviewed-not-sent'&&/^review:[a-f0-9]{64}$/.test(person.manualSendReview.retryBase||'');
            const eventBase=automaticRetry?automaticRetry.retryBase:reviewed?person.manualSendReview.retryBase:messages.map(m=>String(m.id||'').slice(0,80)).join('|');
            // Carry the existing per-bubble policy to the actual transport boundary.
            // A delayed cadence/MCP admission must not retain a revoked permission.
            const bubblePermission=(index)=>{
              const latestOpt=resolveOptions(getConfig());
              if(index>0&&(!latestOpt.p6Enabled||index>=latestOpt.p6MaxBubbles))return {ok:false,reason:'new-message-or-config-changed'};
              const latestPermission=dmPermission(uid,person,latestOpt,{checkUnresolved:false,strangerRepliesOverride:count});
              if(!latestPermission.allowed||((manual||automaticRetry)&&!manualRoleAllowed(uid,latestOpt)))return {ok:false,reason:'发送前权限已变化，停止剩余气泡'};
              return {ok:true};
            };
            const delivery=await deliverMessageBurst({messages:replyMessages,
              // A minority of eligible, confirmed turns may receive ONE extra
              // reflection call; relation cooldown is durable and shared.
              nextMessage:!decision.observationShare&&mayUnpromptedContinue(decision.topicState)&&opt.p6Enabled&&replyMessages.length<opt.p6MaxBubbles&&
                typeof generateContinuation==='function'&&!(stranger&&opt.legacyStrangerOnce)
                ?async({previous})=>{
                  if(!evidenceCurrent())return '';
                  const currentAccount=cleanUid(typeof selfUid==='function'?selfUid():selfUid);
                  if(!currentAccount||currentAccount!==me)return '';
                  const opportunity=naturalThought.prepare({account:currentAccount,peer:uid,stage:getRelationshipStage(uid)});
                  if(!opportunity.ok){postSendStage=opportunity.reason;return '';}
                  const freshRaw=await withReadReason('post-send-continuation',()=>fetchIncoming({probeOnly:true,forceUid:uid}));
                  if(hasNewArrival(freshRaw,uid,me,person,arrivalBoundary)){postSendStage='cancelled-new-incoming';return '';}
                  if(cleanUid(typeof selfUid==='function'?selfUid():selfUid)!==currentAccount||!evidenceCurrent())return '';
                  const ticket=opportunity.commit({stage:getRelationshipStage(uid)});
                  if(!ticket.ok){postSendStage=ticket.reason;return '';}
                  postSendStage='after-last-confirmed-reconsidered';
                  const extra=await generateContinuation({uid,first:previous,thoughtCue:decision.continuation.thoughtCue,
                    recent:latest.text,history:resolveOptions(getConfig()).historyLimit?[...history,...messages.map(m=>({role:'user',text:m.text,at:m.time})),...confirmedTurnHistory].slice(-Math.min(8,resolveOptions(getConfig()).historyLimit)):[],socialOwnerProof:decision.socialOwnerProof,
                    lifeWillingnessProof:decision.lifeWillingnessProof,...(decision.validateRevisit?{validateRevisit:decision.validateRevisit}:{})});
                  if(!evidenceCurrent()||!extra||!validateSocialReplyText(extra).ok){postSendStage='stopped-or-invalid';return '';}
                  const factual=verifyLifeOutbound(extra,{channel:'dm',uid,
                    events:getVerifiedFacts({uid,channel:'dm'}),ownerText:messages.map(m=>m.text).join(' '),at:now()});
                  postSendStage=factual.ok?'after-first-confirmed-generated':'blocked-by-factual-gate';
                  return factual.ok?extra:'';
                }:undefined,
              beforeSend:async({index})=>{
                if(!evidenceCurrent())return {ok:false,reason:'video-recall-evidence-changed'};
                if(manual&&cleanUid(typeof selfUid==='function'?await selfUid():selfUid)!==me)
                  return {ok:false,reason:'account-changed-before-send'};
                const currentOpt=resolveOptions(getConfig());
                if(index>0&&(!currentOpt.p6Enabled||index>=currentOpt.p6MaxBubbles))return {ok:false,reason:'new-message-or-config-changed'};
                const currentPermission=dmPermission(uid,person,currentOpt,{checkUnresolved:false,strangerRepliesOverride:count});
                const currentTrusted=currentPermission.trusted;
                if(!currentPermission.allowed||((manual||automaticRetry)&&!manualRoleAllowed(uid,currentOpt)))return {ok:false,reason:'发送前权限已变化，停止剩余气泡'};
                if(sent>=currentOpt.maxPerPoll||(!currentTrusted&&uid!==currentOpt.ownerUid&&(db.sentAt.filter(t=>t>now()-3600_000).length>=currentOpt.maxPerHour
                  ||(currentOpt.maxPerDay>0&&db.sentAt.length>=currentOpt.maxPerDay))))return {ok:false,reason:'发送额度已达到，停止剩余气泡'};
                if(index===0&&now()-person.lastRepliedAt<currentOpt.whitelistCooldownMs)return {ok:false,reason:'收件人冷却时间尚未结束'};
                if(index===0&&(manual||automaticRetry)){
                  // A human or another DSH instance could have replied while
                  // this model was thinking. Re-check *both* remote directions
                  // immediately before any platform send. Fail closed.
                  const fresh=await withReadReason('pre-send-verification',()=>fetchContactSnapshot(uid));
                  const newest=assessDmContactRecheck({uid,accountUid:me,person:{...person,manualRecheck:null,stranger:previousStrangerState,seenDispositions:previousDispositions},
                    rawMessages:fresh,now:now(),enabled:true,permissionAllowed:true});
                  if(newest.state!=='eligible'||newest.candidate?.id!==(manual?.candidate?.id||automaticRetry?.sourceMessageId))
                    return {ok:false,reason:'new-message-or-platform-outgoing'};
                }
                if(index>0){
                  const freshRaw=await withReadReason('pre-send-verification',()=>fetchIncoming({probeOnly:true,forceUid:uid}));
                  if(hasNewArrival(freshRaw,uid,me,person,arrivalBoundary))return {ok:false,reason:'new-message-or-config-changed'};
                }
                if(!evidenceCurrent())return {ok:false,reason:'video-recall-evidence-changed'};
                // The platform read above may have waited while the owner changed settings.
                if(cleanUid(typeof selfUid==='function'?await selfUid():selfUid)!==me)return {ok:false,reason:'account-changed-before-send'};
                if(!evidenceCurrent())return {ok:false,reason:'video-recall-evidence-changed'};
                return bubblePermission(index);
              },
              send:async({text,index})=>{
                let ack;
                try{ack=await send({uid,text,eventId:`${eventBase}:bubble:${index+1}`,
                  validateSend:()=>{try{return processingAllowed()&&bubblePermission(index).ok===true}catch{return false}},
                  ...(!manual&&isOwner?{ownerIncoming:messages.map(m=>({id:m.id,at:m.time}))}:{}),socialOwnerProof:decision.socialOwnerProof,lifeWillingnessProof:decision.lifeWillingnessProof,observationShare:decision.observationShare,...(decision.validateRevisit?{validateRevisit:decision.validateRevisit}:{})});}
                catch(e){remoteAttempted=true;throw e;}
                if(!isSessionPauseBeforeSend(ack)&&!isRecallInvalidBeforeSend(ack)&&!isCadenceBeforeSend(ack)&&!isPlatformCapabilityBeforeSend(ack))remoteAttempted=true;
                return ack;
              },
              onConfirmed:async({text,result})=>{
                if(decision.observationShare)text='[已核验投递一张视频观察图片]';
                const confirmedHistoryRow={role:'assistant',text,at:now()};
                confirmedTurnHistory.push(confirmedHistoryRow);
                person.history.push(confirmedHistoryRow);
                retainHistory(person,opt.historyLimit,now());
                person.lastRepliedAt=now();if(!isOwner)db.sentAt.push(now());sent++;sentThisTurn++;
                noteInboundOutcome(person,latest,now(),'delivered','confirmed');
                markMessagesSeen(person,messages,'delivered');
                noteActive(uid,{preserveOwnerCheck:true});
                if(sentThisTurn>=2&&postSendStage==='after-first-confirmed-generated')postSendStage='post-send-confirmed';
                p6LastTurn={...p6LastTurn,confirmed:sentThisTurn,postSendStage};db.p6LastTurn=p6LastTurn;
                await persist(db);
                // Record ONLY a confirmed platform bubble, after the send ledger.
                // A memory failure cannot turn delivery into an unknown send.
                try{await onConfirmedMessage({uid,text,eventId:`${eventBase}:bubble:${sentThisTurn}`,time:now(),...(decision.observationShare?{observationImage:true}:{}),...(typeof result?.receiptId==='string'&&result.receiptId?{receiptId:result.receiptId,accountTag:result.accountTag,accountEpoch:result.accountEpoch}:{})})}
                catch{logger.warn?.('已确认私信的临时经历记录失败（不记录正文）')}
              }});
            sentThisTurn=delivery.confirmed;
            const interrupted=delivery.status==='partial';deliveryPartial=interrupted;
            if(['unknown','partial-unknown'].includes(delivery.status)){partialUnknown=delivery.status==='partial-unknown';throw new Error(delivery.stopReason||'send outcome unknown')}
            if(['blocked','failed'].includes(delivery.status))throw new Error(delivery.stopReason||'preflight failed');
            p6LastTurn={...p6LastTurn,status:delivery.status==='confirmed'?'confirmed':'partial',
              reason:delivery.stopReason||p6LastTurn.reason,confirmed:delivery.confirmed,planned:delivery.planned,postSendStage};db.p6LastTurn=p6LastTurn;
            if (stranger&&sentThisTurn>0) person.stranger.status = 'sent';
            if(automaticRetry)automaticRetry.status='finished'
            await persist(db);
            // A known partial delivery is terminal for this inbound turn. The
            // confirmed bubble is durable; an explicitly blocked or rejected
            // remainder must not leave a false unknown reservation or replay.
            if(delivery.status==='confirmed'||(delivery.status==='partial'&&delivery.confirmed>0))completedLife(messages);
            if(!deliveryPartial&&delivery.status==='confirmed'&&decision.topicState==='settled')try{await onConversationSettled({uid})}
            catch{logger.warn?.('已结束私信的经历片段标记失败（不记录正文）')}
            // The trusted reply model has already chosen the nextAction.
            // Only NEW dev.6 proposals are marked as confirmed single-intent;
            // legacy pending proposals were merely suggestions for a later AI
            // vote, and MUST NOT be upgraded into automatic platform actions.
            if(sentThisTurn>0&&!deliveryPartial&&evidenceCurrent()&&decision.nextAction&&typeof onVerifiedReply==='function'){
              // Keep a bounded follow-on intention in ORIGINAL private DM state.
              // Reevaluate only after the separate Life cross-action cooldown.
              person.pendingLifeAction={action:decision.nextAction.action,
                reason:String(decision.nextAction.reason||'').slice(0,160),
                sourceMessageId:String(latest.id).slice(0,150),intentProtocol:2,dueAt:now()+75_000,
                expiresAt:now()+24*3600_000,attempts:0,status:'pending'};
              await persist(db);
              journalPending(uid,person.pendingLifeAction,'queued');
            }
          } catch (e) {
            // If the server accepted a DM but the response was lost, retrying would duplicate it.
            if(sentThisTurn===0||partialUnknown){
              noteInboundOutcome(person,latest,now(),remoteAttempted?'send-unknown':'send-blocked',
                remoteAttempted?'remote-outcome-unknown':'preflight-failed');
              if(remoteAttempted)markMessagesSeen(person,messages,'send-unknown');
            }
            p6LastTurn={...p6LastTurn,status:'error',reason:remoteAttempted?'send-unverified-or-gated':'preflight-failed',confirmed:sentThisTurn};db.p6LastTurn=p6LastTurn;
            if (stranger&&remoteAttempted) person.stranger.status = 'uncertain';
            else if(stranger&&!remoteAttempted){if(previousStrangerState)person.stranger=previousStrangerState;else delete person.stranger;}

            if(automaticRetry)automaticRetry.status=remoteAttempted?'finished':'pending'
            if(!remoteAttempted&&sentThisTurn===0){
              await settleUnsentLifeDecision();
              const ids=new Set(messages.map(m=>m.id));
              // A failed manual reconsideration must not erase a prior
              // anti-replay marker or turn a historical message into new input.
              person.seen=person.seen.filter(id=>!ids.has(id)||previouslySeen.has(id));
              person.seenDispositions=[...(Array.isArray(person.seenDispositions)?person.seenDispositions:[]).filter(x=>x&&!ids.has(x.id)),
                ...previousDispositions.filter(x=>ids.has(x.id)&&previouslySeen.has(x.id))];
              pruneSeenDispositions(person);
            }
            await persist(db);
            if(!remoteAttempted&&sentThisTurn===0){for(const msg of messages)lifeInbox.noRemoteAttempt(msg.uid,msg.id)}
            failed++;
            logger.warn?.(`DM send uncertain/failed for uid=${uid}: ${String(e?.message || e)}`);
          }
        }
        // Cross-poll continuation is scoped to THIS verified sender. Never
        // replay an ambiguous follow after a process crash (reserved=terminal).
        if(typeof onVerifiedReply==='function')for(const [uid,person] of Object.entries(db.people)){
          if(!processingAllowed())break;
          if(ownerTurn&&uid!==ownerTurn.uid)continue;
          const pending=person?.pendingLifeAction,t=now();
          if(!pending||pending.status!=='pending'||!Number.isSafeInteger(pending.dueAt))continue;
          if(pending.expiresAt<=t||!['follow_dm_contact','unfollow_dm_contact'].includes(pending.action)||contactBoundary(person,me)?.status==='stop'){
            pending.status='cancelled';await persist(db);continue;
          }
          // An old pending nextAction was a proposal, NOT a final willingness.
          // It must never gain stronger platform authority simply by upgrading.
          if(pending.intentProtocol!==2){pending.status='cancelled';await persist(db);continue;}
          if(t<pending.dueAt||unprocessed.has(uid))continue;
          const permission=dmPermission(uid,person,resolveOptions(getConfig()),{checkUnresolved:true});
          // Do not turn the ordinary stranger DM reply quota into a follow
          // eligibility rule. Still honor revocation, stop-contact boundary,
          // previous uncertain DM delivery and the dedicated follow consent.
          if(!resolveOptions(getConfig()).enabled||
            contactBoundary(person,me)?.status==='stop'||
            permission.reason==='previous-send-unresolved'||
            (typeof canContinue==='function'&&canContinue(uid,'dm')!==true)){
            pending.status='cancelled';await persist(db);continue;
          }
          pending.status='reserved';await persist(db);
          if(!processingAllowed()){pending.status='pending';await persist(db);break;}
          let outcome;
          try{outcome=await onVerifiedReply({uid,messageId:pending.sourceMessageId,
            nextAction:{action:pending.action,reason:pending.reason},singleIntentVerified:pending.intentProtocol===2,
            history:person.history.slice(-80),optedOut:false,trusted:true,approved:permission.approved});}
          catch(e){outcome={ok:false,reason:'unknown'};logger.warn?.('私信 Episode 后续动作冻结：'+String(e?.message||e).slice(0,100));}
          if(outcome?.ok===true)pending.status='verified';
          else if(outcome?.reason==='session-integration-paused'){pending.status='pending';await persist(db);break;}
          else if(['life-cross-channel-rest','life-choice-in-progress'].includes(outcome?.reason)&&pending.attempts<2){
            pending.status='pending';pending.attempts++;pending.dueAt=t+90_000;
          }else pending.status=['platform-uncertain','unknown'].includes(outcome?.reason)?'unknown':'declined';
          await persist(db);
          journalPending(uid,pending,pending.status==='verified'?'verified':pending.status==='unknown'?'uncertain':
            pending.status==='pending'?'system_deferred':'blocked');
        }
        // A successful targeted read with no new conversation turn should
        // become progressively less frequent. Any real inbound turn calls
        // noteActive(uid) above and resets its own quiet counter to zero.
        if(fastUid&&unprocessed.size===0){
          const row=activeSessions.get(fastUid)
          if(row)row.quietChecks=Math.min(3,(Number(row.quietChecks)||0)+1)
          if(ownerTurn&&ownerScope()===ownerTurn)ownerTurn.quietChecks=Math.min(2,(Number(ownerTurn.quietChecks)||0)+1)
        }
        if(!processingAllowed())return {skipped:'session-integration-paused',sent,failed,ignored,deferred};
        if(!fastUid&&!manualUid&&!continuationOnly&&typeof onScanSettled==='function')await onScanSettled();
        // A transient model failure during active conversation must not cause
        // a fresh full-model attempt every ten seconds. Keep inbound messages
        // unprocessed for a later safe retry, without classifying as silence.
        if(ownerTurn&&failed>0)ownerTurn.cooldownUntil=Math.max(ownerTurn.cooldownUntil,now()+60_000)
        if(fastUid&&failed>0){const row=activeSessions.get(fastUid);if(row)
          row.cooldownUntil=Math.max(row.cooldownUntil||0,now()+60_000)}
        lastError = '';
        logScan({phase:'process',freshIncomingRows:freshRows.length,freshIncomingContacts,eligibleContacts:unprocessed.size,queuedNotEligibleRows,sent,failed,ignored,deferred});
        return {ok:true,sent,failed,ignored,deferred,conversations:unprocessed.size,freshIncomingContacts,
          ...(scannedRevision!==undefined?{discoveryRevision:scannedRevision}:{}),
          ...(snapshotVersion!==undefined?{snapshotVersion}:{}),...(incrementalDiscovery?{incrementalDiscovery:true}:{}),...(listIncomplete?{listIncomplete:true}:{}),
          ...(scanRemaining?{scanRemaining}:{}),
          ...(manualUid?{manualStatus:db.people?.[manualUid]?.manualRecheck?.status||'not-attempted'}:{})};
      } finally { await leaveLock(); }
    } catch (e) {
      if(e?.code==='session-integration-paused'){lastError='';return {skipped:'session-integration-paused'};}
      if(e?.name==='BiliReadDeferredError'){
        lastError=''
        logger.info?.('私信读取处于 B站请求保护期，不代表 Life 忽略消息或发送失败')
        if(ownerTurn)ownerTurn.cooldownUntil=Math.max(ownerTurn.cooldownUntil,Number(e.retryAt)||0)
        return {skipped:'platform-read-protected',retryAt:Number(e.retryAt)||0}
      }
      lastError = String(e?.message || e);
      if(ownerTurn)ownerTurn.cooldownUntil=Math.max(ownerTurn.cooldownUntil,now()+60_000)
      if(fastUid){const row=activeSessions.get(fastUid);if(row)
        row.cooldownUntil=Math.max(row.cooldownUntil||0,now()+60_000)}
      // The ordinary inbox and targeted lanes share this engine. Their
      // diagnostic outcomes must remain distinguishable even after a later success.
      const scanSource=manualUid?'manual':ownerTurn?'owner-priority':fastUid?'targeted':continuationOnly?'continuation':'discovery';
      logger.error?.(`DM poll failed: ${lastError} [scanSource=${scanSource}]`);
      return { error: lastError };
    } finally {
      if(ownerTurn&&ownerLane===ownerTurn&&ownerCheckStarted){
        // Anchor to discovery start, not model/send completion. Keep serial
        // execution and a small recovery gap; never bypass protection backoff.
        ownerTurn.lastFinishedAt=now();ownerTurn.durationMs=Math.max(0,now()-ownerTurn.lastCheckedAt);
        ownerTurn.cooldownUntil=Math.max(ownerTurn.cooldownUntil,now()+5000);
      }
      polling = false;
    }
  }

  const schedule = async () => {
    if (stopped) return;
    try { await poll(); }
    catch (e) { lastError = String(e?.message || e); logger.error?.(`DM scheduler error: ${lastError}`); }
    finally {
      if (!stopped) {
        let delay = 60_000;
        try { delay = resolveOptions(getConfig()).intervalMs; } catch (e) {
          lastError = String(e?.message || e);
        }
        timer = setTimeout(() => { void schedule(); }, delay);
        timer.unref?.(); // 后台轮询不能阻止 DSH 宿主正常退出
      }
    }
  };
  function start() {
    if (!stopped) return;
    stopped = false;
    // Start immediately to establish baseline, then poll per config.
    void schedule();
  }
  function stop() { stopped = true; if (timer) clearTimeout(timer); timer = undefined; }
  const status = ({includeOwner=false}={}) => {
    const owner=ownerScope(false),activeRows=[...activeSessions].filter(([uid,row])=>(includeOwner||uid!==owner?.uid)&&now()-row.at<activeWindow()).map(([,row])=>row)
    const nextIntervals=activeRows.map(fastIntervalFor)
    return { enabled:resolveOptions(getConfig()).enabled, p6Enabled:resolveOptions(getConfig()).p6Enabled,
      ownerPriority:{enabled:!!owner,checks:owner?.checks||0,lastCheckedAt:owner?.lastCheckedAt||0,lastFinishedAt:owner?.lastFinishedAt||0,durationMs:owner?.durationMs||0,idleSeconds:clamp(getConfig()?.dmOwnerPollSeconds,90,3600,120),activeSeconds:clamp(getConfig()?.dmOwnerActivePollSeconds,30,300,30),intervalSeconds:owner?ownerInterval(getConfig(),owner)/1000:0,nextAt:owner?Math.max(owner.checkedAt+ownerInterval(getConfig(),owner),owner.cooldownUntil):0},
      fast:{activeCount:activeRows.length,lastFastAt,checks:fastChecks,enabled:getConfig()?.dmActivePollEnabled!==false,
        baseIntervalSeconds:Math.round(fastBaseInterval()/1000),
        nextIntervalSeconds:nextIntervals.length?Math.round(Math.min(...nextIntervals)/1000):Math.round(fastBaseInterval()/1000),
        adaptive:activeRows.length>0},
      running:!stopped, polling, lastPollAt, lastError,
      p6LastTurn:p6LastAccountUid===cleanUid(typeof selfUid==='function'?selfUid():selfUid)?p6LastTurn:null,
      lifeQueue:lifeInbox.status() };
  };
  // Read-only counters from the same send ledger as the actual DM limits.
  // This is the local calendar day, NOT the rolling 24h throttle window.
  async function quotaUsage() {
    try {
      const db=await load();const day=todayOf(now());
      const todayStart=new Date(day+'T00:00:00').getTime();
      const sentToday=(db.sentAt||[]).filter(t=>Number.isFinite(t)&&t>=todayStart&&t<=now()).length;
      const sent24h=(db.sentAt||[]).filter(t=>Number.isFinite(t)&&t>now()-86400_000&&t<=now()).length;
      const approvedPeople=Object.values(db.people||{}).filter(p=>p?.approval?.status==='approved');
      return {ok:true,day,sentToday,sent24h,approvedPeople:approvedPeople.length};
    }catch{return {ok:false,error:'私信本地发送账本暂不可读'}}
  }
  // Retired methods remain inert for old callers; no reads, writes or model work.
  async function previewHistoricalApprovals(){return {ok:false,error:'旧人工私信审批已永久退役'};}
  async function recoverHistoricalApproval(){return {ok:false,error:'旧人工私信审批已永久退役'};}
  async function listApprovals() {
    const db=await load();
    return Object.entries(db.people).filter(([uid,p])=>cleanUid(uid)&&p?.approval)
      .map(([uid,p])=>({uid,nickname:String(p?.nickname||'').slice(0,60),status:p.approval.status,requestedAt:p.approval.requestedAt||0,
        approvedAt:p.approval.approvedAt||0,lastText:cleanString(p.approval.lastText||'',100),
        autoReplyStatus:String(p.approval.reply?.status||''),autoReplyAt:Number(p.approval.reply?.sentAt||0),
        canResume:false}))
      .sort((a,b)=>(b.requestedAt||0)-(a.requestedAt||0));
  }
  /** 只读身份查询的本地补齐：每次最多查少量公开资料，失败缓存6小时，不影响私信投递。 */
  async function fillNicknames(limit=2) {
    if(typeof lookupNickname!=='function')return {updated:0,skipped:true};
    await mkdir(dataDir,{recursive:true});
    if(!await enterLock())return {updated:0,skipped:true};
    try {
      const db=await load();let queried=0,updated=0;
      const people=Object.entries(db.people||{}).filter(([uid,p])=>cleanUid(uid)&&!p.nickname)
        .sort((a,b)=>Number(b[1].lastRepliedAt||0)-Number(a[1].lastRepliedAt||0));
      for(const [uid,p] of people){
        if(queried>=Math.max(1,Math.min(3,Number(limit)||2)))break;
        if((nicknameNextCheck.get(uid)||0)>now())continue;
        nicknameNextCheck.set(uid,now()+10*60_000);queried++;
        try {const name=cleanString(await lookupNickname(uid),60).replace(/[<>\r\n]/g,'');
          if(name){p.nickname=name;updated++;nicknameNextCheck.set(uid,now()+6*3600_000);}
        } catch{}
      }
      if(updated)await persist(db);
      return {updated,queried};
    }finally{await leaveLock();}
  }
  async function listRecentConversations(limit=30) {
    const db=await load(),config=getConfig(),opts=resolveOptions(config);
    const max=clamp(limit,1,50,30);
    return Object.entries(db.people||{}).map(([uid,original])=>{
      const p={...original,history:original?.history,olderContext:original?.olderContext};
      const context=pruneDmContext(p,{atNow:now(),historyLimit:opts.historyLimit});
      const history=p.history;
      const recent=history.slice(-6).map(x=>({role:x?.role==='assistant'?'assistant':'user',text:cleanString(x?.text,240)}));
      const allowance=(opts.approvalEnabled||opts.legacyStrangerOnce)?opts.strangerMaxReplies:null;
      const uidRole=cleanUid(uid)===cleanUid(config.ownerUid)?'owner':opts.whitelist.has(cleanUid(uid))?'trusted':'stranger';
      const used=Number.isInteger(p?.stranger?.count)?p.stranger.count:(p?.stranger?1:0);
      return {uid:cleanUid(uid),nickname:String(p?.nickname||'').slice(0,60),lastRepliedAt:Number(p?.lastRepliedAt||0),
        strangerStatus:String(p?.stranger?.status||''),approvalStatus:String(p?.approval?.status||''),approvalModeEnabled:opts.approvalEnabled,
        dmRole:uidRole,strangerRepliesUsed:used,strangerRepliesLimit:allowance,strangerRepliesRemaining:allowance==null?null:Math.max(0,allowance-used),
        seenCount:Array.isArray(p?.seen)?p.seen.length:0,
        lastInboundOutcome:p.lastInboundOutcome?{status:String(p.lastInboundOutcome.status||'').slice(0,32),at:Number(p.lastInboundOutcome.at)||0,inboundAt:Number(p.lastInboundOutcome.inboundAt)||0,
          ...(['operator-reviewed-delivery','operator-reviewed-not-sent','automatic-reviewed-delivery','automatic-reviewed-not-sent'].includes(p.lastInboundOutcome.reason)?{reviewed:true,automatic:p.lastInboundOutcome.reason.startsWith('automatic-')}:{}),
          ...(inboundPolicyReasons.has(p.lastInboundOutcome.policyReason)?{policyReason:p.lastInboundOutcome.policyReason}:{})}:null,
        manualRecheckStatus:String(p.manualRecheck?.status||'').slice(0,32),
        automaticSendCheckStatus:(p.lastInboundOutcome?.status==='send-unknown'||p.lastInboundOutcome?.reason?.startsWith('automatic-'))&&
          p.automaticSendCheck?.accountUid===cleanUid(typeof selfUid==='function'?selfUid():selfUid)&&
          p.automaticSendCheck?.sourceAt===p.lastInboundOutcome?.inboundAt?String(p.automaticSendCheck?.status||'').slice(0,32):'',
        automaticRecoveryStatus:p.automaticRecovery?.accountUid===cleanUid(typeof selfUid==='function'?selfUid():selfUid)?
          String(p.automaticRecovery.status||'').slice(0,32):'',
        automaticSendCheckAt:Number(p.automaticSendCheck?.checkedAt||p.automaticSendCheck?.attemptedAt)||0,
        unresolvedSendCount:(p.seenDispositions||[]).filter(x=>['send-unknown','send-reserved'].includes(x?.status)).length,
        automaticSendCheckCounts:Object.fromEntries(['attempted','evidence-delivered','evidence-not-sent','inconclusive','read-failed','auto-delivered','auto-not-sent','auto-not-sent-recovery'].map(status=>[status,
          (Array.isArray(p.automaticSendChecks)?p.automaticSendChecks:[]).filter(c=>c?.accountUid===cleanUid(typeof selfUid==='function'?selfUid():selfUid)&&c.status===status&&
            p.seenDispositions?.some(d=>d.id===c.sourceMessageId&&d.inboundAt===c.sourceAt)).length])),
        contextEntries:context.historyCount,olderContextEntries:context.olderCount,
        staleContextEntries:context.historyRemoved+context.olderRemoved,recent};
    }).filter(x=>x.uid && (x.seenCount || x.recent.length || x.approvalStatus || x.lastInboundOutcome?.at))
      .sort((a,b)=>Math.max(b.lastRepliedAt,b.lastInboundOutcome?.at||0)-Math.max(a.lastRepliedAt,a.lastInboundOutcome?.at||0)).slice(0,max);
  }
  /** On-demand administrative cleanup. Never removes message deduplication,
   * authorization, opt-outs or outbound receipts. Does not call the model/B站. */
  async function pruneExpiredContext(){
    await mkdir(dataDir,{recursive:true});
    if(!await enterLock())return {ok:false,error:'后台私信正在运行，请稍后重试'};
    try{
      const db=await load(),summary=pruneAllConversationContext(db,resolveOptions(getConfig()));
      if(summary.changed)await persist(db);
      return {ok:true,...summary,contextDays:DM_CONTEXT_DAYS,olderDays:DM_OLDER_CONTEXT_DAYS};
    }finally{await leaveLock();}
  }
  async function contextGovernance(){
    const db=await load(),opt=resolveOptions(getConfig());
    let conversations=0,historyCount=0,olderCount=0,staleCount=0;
    for(const original of Object.values(db.people||{})){
      if(!original || typeof original!=='object')continue;
      const p={history:original.history,olderContext:original.olderContext};
      const r=pruneDmContext(p,{atNow:now(),historyLimit:opt.historyLimit});
      if(r.historyCount || r.olderCount || r.historyRemoved || r.olderRemoved)conversations++;
      historyCount+=r.historyCount;olderCount+=r.olderCount;staleCount+=r.historyRemoved+r.olderRemoved;
    }
    return {ok:true,scope:'background-dm-only',contextDays:DM_CONTEXT_DAYS,olderDays:DM_OLDER_CONTEXT_DAYS,
      conversations,historyCount,olderCount,staleCount,historyLimit:opt.historyLimit};
  }
  async function reviewApproval(){return {ok:false,error:'旧人工私信审批已永久退役'};}
  return { poll, inspectContact, settleContactSend, activeFastUids, nextFastUid, nextOwnerUid, hasDueContinuation:()=>lifeInbox.due(1).length>0, needsBootstrap:async()=>!(await load()).initialized, noteActive, start, stop, status, quotaUsage, listApprovals, listRecentConversations, contextGovernance, pruneExpiredContext, fillNicknames, reviewApproval, previewHistoricalApprovals, recoverHistoricalApproval, stateFile: file };
}
