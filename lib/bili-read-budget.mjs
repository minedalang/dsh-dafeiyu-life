/**
 * Shared, account-scoped budget for background Bilibili read calls.
 * This is deliberately a local safety guard, NOT an assertion of a platform quota.
 * Pending requests are counted at dispatch, including network failures; rate-limit
 * responses trigger exponential cooldown. Nothing here grants a write permission.
 */
import {readFileSync,writeFileSync,renameSync,unlinkSync,mkdirSync,openSync,closeSync,statSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {randomUUID} from 'node:crypto'
import {classifyReadFailure} from './read-action-diagnostics.mjs'
import {withDurableFileLock} from './durable-file-lock.mjs'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
import {createHttpDiagnostics,currentReadReason,withReadReason,readReasonFields,safeReadReason} from './bili-http-diagnostics.mjs'

const WINDOW_MIN=60_000,WINDOW_HOUR=60*60_000
const HISTORY_BIN_MS=5*60_000,HISTORY_AGE_MS=48*60*60_000,MAX_RATE_EVENTS=16
const ADAPTIVE_DECAY_MS=2*60*60_000
const LEGACY_OBSERVATION_MS=6*60*60_000
const DM_INTERVALS_MINUTES=[5,10,20,30]
// Expensive full session discovery has its own durable minimum. Counter and
// targeted message reads must not inherit this floor.
const DM_LIST_MIN_MS=10*60_000
const DM_LIST_PROTECTED_MIN_MS=30*60_000
const SOCIAL_INBOX_TOOLS=new Set(['social-unread','mcp:bili_unread_messages','mcp:bili_received_replies','mcp:bili_received_at_and_likes','mcp:bili_dynamic_reply_inbox'])
const SOCIAL_SLOW_MS=5*60_000 // Per-notification minimum during the two-hour observation window
// Old ledgers stored an absolute six-hour deadline. Convert once in memory;
// the existing locked save persists the policy marker, without erasing history.
const socialDeadline=json=>{
  const until=Number.isSafeInteger(json.socialSafeUntil)?json.socialSafeUntil:0
  return json.socialObservationMs==null?Math.max(0,until-(LEGACY_OBSERVATION_MS-ADAPTIVE_DECAY_MS)):until
}
const clamp=(n,min,max,fallback)=>Number.isFinite(Number(n))?Math.max(min,Math.min(max,Math.floor(Number(n)))):fallback
const restrictionSignal=error=>{
  const message=String(error?.message||error||'').slice(0,300)
  if(/(?:code|错误码)\s*[=:：]?\s*-?509/i.test(message))return 'bili-509'
  if(/(?:code|错误码)\s*[=:：]?\s*-?412/i.test(message))return 'bili-412'
  if(/(?:code|错误码)\s*[=:：]?\s*-?352/i.test(message))return 'bili-352'
  if(/HTTP\s*403/i.test(message))return 'http-403'
  if(/HTTP\s*429/i.test(message))return 'http-429'
  return 'rate-limited-or-verification'
}
const restricted=error=>{
  const text=String(error?.message||error||'').slice(0,300)
  return /(?:HTTP\s*(?:403|412|429)|(?:code|错误码)\s*[=:：]?\s*-?(?:352|412|429|509)|rate\s*limit|too\s*many\s*requests|请求过于频繁|请求频繁|风控|验证码|访问被拒绝)/i.test(text)
}
export class BiliReadDeferredError extends Error {
  constructor(reason,retryAt){super(`B站后台读取已暂停（${reason}），下次最早尝试：${new Date(retryAt).toLocaleString()}`);this.name='BiliReadDeferredError';this.reason=reason;this.retryAt=retryAt}
}
export function createBiliReadBudget({dataDir,now=Date.now,minuteLimit=30,hourLimit=450,getLimits=()=>({}),getObservationScope=()=>null,schedule=null,logger=console}={}){
  if(!dataDir)throw TypeError('read budget dataDir required')
  const httpDiagnostics=createHttpDiagnostics({dataDir,now,getObservationScope})
  const file=join(dataDir,'bili-read-budget.json')
  const lockFile=file+'.read-lock'
  const limits=()=>{
    const selected=getLimits()||{}
    const min=clamp(selected.minuteLimit??minuteLimit,5,180,30)
    return {min,hour:clamp(selected.hourLimit??hourLimit,min,6000,450)}
  }
  const empty=()=>({version:1,attempts:[],blockedUntil:0,backoffCount:0,lastReason:'',lastErrorAt:0,
    lastDmListAttemptAt:0,lastDmMessagesAttemptAt:0,dmListRateLevel:0,lastDmRateLimitAt:0,lastDmRateDecayAt:0,
    socialProtectionUntil:0,socialSafeUntil:0,socialObservationMs:ADAPTIVE_DECAY_MS,lastReadAtByKind:{},historyBins:[],rateLimitEvents:[]})
  const parseLedger=(json)=>{
    if(json?.version!==1||!Array.isArray(json.attempts)||json.attempts.length>10000||
       !Number.isSafeInteger(json.blockedUntil)||!Number.isInteger(json.backoffCount))throw Error('format')
    return {...empty(),...json,attempts:json.attempts.filter(x=>Number.isSafeInteger(x?.at)&&typeof x?.kind==='string'),
      lastDmListAttemptAt:Number.isSafeInteger(json.lastDmListAttemptAt)?json.lastDmListAttemptAt:0,
      lastDmMessagesAttemptAt:Number.isSafeInteger(json.lastDmMessagesAttemptAt)?json.lastDmMessagesAttemptAt:0,
      socialProtectionUntil:0,
      socialSafeUntil:socialDeadline(json),socialObservationMs:ADAPTIVE_DECAY_MS,
      lastReadAtByKind:Object.fromEntries(Object.entries(json.lastReadAtByKind&&typeof json.lastReadAtByKind==='object'&&!Array.isArray(json.lastReadAtByKind)?json.lastReadAtByKind:{})
        .filter(([k,v])=>/^[a-z][a-z0-9:_-]{0,55}$/.test(k)&&Number.isSafeInteger(v)&&v>0).slice(0,60)),
      historyBins:(Array.isArray(json.historyBins)?json.historyBins:[]).filter(x=>
        Number.isSafeInteger(x?.start)&&x.start>=0&&x.start%HISTORY_BIN_MS===0&&
        x.byKind&&typeof x.byKind==='object'&&!Array.isArray(x.byKind)&&
        Object.keys(x.byKind).length<=80&&Object.values(x.byKind).every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000))
        .slice(-Math.ceil(HISTORY_AGE_MS/HISTORY_BIN_MS)),
      rateLimitEvents:(Array.isArray(json.rateLimitEvents)?json.rateLimitEvents:[]).filter(x=>
        Number.isSafeInteger(x?.at)&&x.at>=0&&typeof x?.kind==='string'&&
        x.last15Minutes&&typeof x.last15Minutes==='object'&&
        x.last60Minutes&&typeof x.last60Minutes==='object').slice(-MAX_RATE_EVENTS),
      dmListRateLevel:clamp(json.dmListRateLevel,0,3,0),
      lastDmRateLimitAt:Number.isSafeInteger(json.lastDmRateLimitAt)?json.lastDmRateLimitAt:0,
      lastDmRateDecayAt:Number.isSafeInteger(json.lastDmRateDecayAt)?json.lastDmRateDecayAt:0}
  }
  let db=empty()
  const refresh=()=>{
    try{
      validateLocalDataPath(dirname(file),{allowMissing:true})
      const st=storagePathEntry(file)
      if(!st){db=empty();return}
      if(!st.isFile()||st.isSymbolicLink())throw Error('unsafe ledger')
      db=parseLedger(JSON.parse(readFileSync(file,'utf8')))
    }catch{throw Error('B站后台请求预算账本损坏，已暂停后台读取，不会清空限流记录')}
  }
  refresh()
  // Atomic lock keeps two hosts from consuming the same token or clobbering
  // each other's cooldown. It is held only for short synchronous JSON writes,
  // never around an HTTP request or a model call.
  const withLedgerLock=fn=>{
    mkdirSync(dirname(file),{recursive:true,mode:0o700})
    try{return withDurableFileLock(lockFile,()=>{refresh();return fn()},{now})}
    catch(error){
      if(error?.code==='LEDGER_BUSY')throw new BiliReadDeferredError('ledger-busy',now()+5_000)
      throw error
    }
  }

  const keep=()=>{const t=now();db.attempts=db.attempts.filter(x=>x.at>t-WINDOW_HOUR&&x.at<=t+60_000).slice(-6000)}
  // Five-minute aggregate history persists independently of the 1-hour token
  // ledger. It contains only static endpoint classes and counts, no URL,
  // recipient, message, cookie, hostname, request body or raw Bilibili errors.
  const pruneHistory=()=>{
    const cutoff=now()-HISTORY_AGE_MS
    db.historyBins=db.historyBins.filter(x=>x.start>=cutoff).slice(-Math.ceil(HISTORY_AGE_MS/HISTORY_BIN_MS))
    db.rateLimitEvents=db.rateLimitEvents.slice(-MAX_RATE_EVENTS)
  }
  const recordAttempt=(kind,t)=>{
    pruneHistory()
    const start=Math.floor(t/HISTORY_BIN_MS)*HISTORY_BIN_MS
    let bin=db.historyBins.find(x=>x.start===start)
    if(!bin){bin={start,byKind:{}};db.historyBins.push(bin)}
    bin.byKind[kind]=(bin.byKind[kind]||0)+1
  }
  const countKinds=items=>{
    const byKind={},browserByKind={},byReadReason={},byKindAndReason=Object.create(null)
    for(const row of items){byKind[row.kind]=(byKind[row.kind]||0)+1;if(row.caller==='browser')browserByKind[row.kind]=(browserByKind[row.kind]||0)+1;const reason=safeReadReason(row.readReason)||'unknown';byReadReason[reason]=(byReadReason[reason]||0)+1;const reasons=byKindAndReason[row.kind]??={};reasons[reason]=(reasons[reason]||0)+1}
    return {total:items.length,byKind,...(Object.keys(browserByKind).length?{browserByKind}:{}),...(Object.keys(byReadReason).some(k=>k!=='unknown')?{byReadReason,byKindAndReason}:{})}
  }
  const recentSnapshot=(t,ms)=>countKinds(db.attempts.filter(x=>x.at>=t-ms&&x.at<=t))
  const save=()=>{
    mkdirSync(dirname(file),{recursive:true,mode:0o700})
    const tmp=file+'.'+process.pid+'.'+randomUUID()+'.tmp'
    try{writeFileSync(tmp,JSON.stringify(db)+'\n',{mode:0o600,flag:'wx'});renameSync(tmp,file)}
    finally{try{unlinkSync(tmp)}catch{}}
  }
  const retryAt=()=>{
    keep();const t=now(),recent=db.attempts.filter(x=>x.at>t-WINDOW_MIN)
    const {min,hour}=limits()
    const byMinute=recent.length>=min?recent[0]?.at+WINDOW_MIN:0
    const byHour=db.attempts.length>=hour?db.attempts[0]?.at+WINDOW_HOUR:0
    return {at:Math.max(db.blockedUntil,byMinute,byHour),reason:db.blockedUntil>t?'platform-cooldown':byMinute>t?'minute-budget':byHour>t?'hour-budget':''}
  }
  const dmUnreadIntervalMs=()=>DM_INTERVALS_MINUTES[db.dmListRateLevel]*60_000
  const dmListIntervalMs=()=>Math.max(db.dmListRateLevel>0?DM_LIST_PROTECTED_MIN_MS:DM_LIST_MIN_MS,dmUnreadIntervalMs())
  // Shared with the diagnostic projection: observe two hours from the most
  // recent DM restriction, not from the last successful downgrade. Subsequent
  // normal list successes each lower one level; no extra probe is scheduled.
  const dmListDecayEligibleAt=()=>db.dmListRateLevel>0?db.lastDmRateLimitAt+ADAPTIVE_DECAY_MS:0
  const dmListNextAt=(intervalMs=dmListIntervalMs())=>{
    const persisted=Math.max(0,db.lastDmListAttemptAt||0)
    const old=Math.max(0,...db.attempts.filter(x=>x.kind==='dm-list').map(x=>x.at))
    const last=Math.max(persisted,old,Number(db.lastDmRateLimitAt)||0)
    return last?last+intervalMs:0
  }
  const dmUnreadNextAt=(intervalMs=dmUnreadIntervalMs())=>{
    const last=Math.max(Number(db.lastReadAtByKind['dm-unread'])||0,
      ...db.attempts.filter(x=>x.kind==='dm-unread').map(x=>x.at),0)
    return last?last+intervalMs:0
  }
  const socialUnreadNextAt=()=>{
    const last=Math.max(Number(db.lastReadAtByKind['social-unread'])||0,
      ...db.attempts.filter(x=>x.kind==='social-unread').map(x=>x.at),0)
    return Math.max(last?last+5*60_000:0,socialNextAt('social-unread'))
  }
  const socialNextAt=kind=>{
    if(!SOCIAL_INBOX_TOOLS.has(kind))return 0
    const t=now()
    if(db.socialSafeUntil<=t)return 0
    // The shared cooldown is checked first; no extra social-only pause.
    // Persist endpoint spacing across host restarts.
    const last=Math.max(Number(db.lastReadAtByKind[kind])||0,
      ...db.attempts.filter(x=>x.kind===kind).map(x=>x.at),0)
    return last?last+SOCIAL_SLOW_MS:0
  }
  const acquireImpl=(kind,caller,readReason)=>withLedgerLock(()=>{
    const pause=retryAt(),t=now(),endpoint=String(kind||'read').slice(0,35)
    if(pause.at>t)throw new BiliReadDeferredError(pause.reason,pause.at)
    // The browser may reuse only the immutable base floor in a local
    // denial. Adaptive deadlines and owner-approved recovery are not cached.
    const intervalError=(reason,until,baseUntil)=>Object.assign(new BiliReadDeferredError(reason,until),{baseRetryAt:Math.min(until,baseUntil)})
    const baseInterval=DM_INTERVALS_MINUTES[0]*60_000
    if(endpoint==='dm-list'&&dmListNextAt()>t)
      throw intervalError('dm-list-interval',dmListNextAt(),dmListNextAt(db.dmListRateLevel>0?DM_LIST_PROTECTED_MIN_MS:DM_LIST_MIN_MS))
    if(endpoint==='dm-unread'&&dmUnreadNextAt()>t)
      throw intervalError('dm-unread-interval',dmUnreadNextAt(),dmUnreadNextAt(baseInterval))
    if(endpoint==='social-unread'&&socialUnreadNextAt()>t){
      const last=Math.max(Number(db.lastReadAtByKind['social-unread'])||0,...db.attempts.filter(x=>x.kind==='social-unread').map(x=>x.at),0)
      throw intervalError('social-unread-interval',socialUnreadNextAt(),last?last+5*60_000:0)
    }
    const socialAt=socialNextAt(endpoint)
    if(socialAt>t)throw new BiliReadDeferredError('social-rate-protection',socialAt)
    db.attempts.push({kind:endpoint,at:t,...readReasonFields({caller,readReason}),...(caller==='browser'?{caller:'browser'}:{})})
    recordAttempt(endpoint,t)
    if(endpoint==='dm-list')db.lastDmListAttemptAt=t
    if(endpoint==='dm-messages')db.lastDmMessagesAttemptAt=t
    // Record only endpoint names/times and a browser caller label: no account identifiers, recipients or
    // private text. Recent per-kind snapshots survive attempt-window pruning.
    if(endpoint==='dm-list'||endpoint==='dm-delta'||endpoint==='dm-messages'||endpoint==='dm-unread'||SOCIAL_INBOX_TOOLS.has(endpoint))
      db.lastReadAtByKind[endpoint]=t
    save()
    return true
  })
  const acquire=(kind,{caller,readReason,endpoint}={})=>{try{return acquireImpl(kind,caller,readReason)}catch(error){if(error instanceof BiliReadDeferredError)httpDiagnostics.blocked(kind,{caller,readReason,endpoint});throw error}}
  const noteError=(error,kind='',{caller,readReason}={})=>{
    if(!restricted(error))return false
    return withLedgerLock(()=>{
      db.backoffCount=Math.min(7,db.backoffCount+1)
      db.lastRateLimitKind=String(kind||'').slice(0,35)
      // Persist a lossless-at-this-moment request-count snapshot before the
      // hourly token ledger rolls over. This is a count of gated dispatches,
      // NOT of all physical Bilibili requests or an official quota.
      const eventAt=now()
      db.rateLimitEvents.push({at:eventAt,kind:db.lastRateLimitKind,signal:restrictionSignal(error),...readReasonFields({caller,readReason}),...(caller==='browser'?{caller:'browser'}:{}),
        last15Minutes:recentSnapshot(eventAt,15*60_000),
        last60Minutes:recentSnapshot(eventAt,WINDOW_HOUR)})
      pruneHistory()
      // Do not let comment/@ notifications resume at their old 2-minute
      // frequency immediately after a DM -509. The long observation window
      // only reduces polling, it does not block urgent send preflight reads.
      db.socialProtectionUntil=0
      db.socialSafeUntil=Math.max(db.socialSafeUntil,now()+ADAPTIVE_DECAY_MS)
      db.blockedUntil=Math.max(db.blockedUntil,now()+Math.min(30*60_000,5*60_000*2**(db.backoffCount-1)))
      if(['dm-list','dm-delta','dm-messages','dm-unread'].includes(db.lastRateLimitKind)){
        db.dmListRateLevel=Math.min(3,db.dmListRateLevel+1)
        db.lastDmRateLimitAt=now()
        db.lastDmRateDecayAt=0
      }
      db.lastReason='B站拒绝请求或要求验证';db.lastErrorAt=now();save()
      logger.warn?.('B站只读请求出现限流/验证信号（'+db.lastRateLimitKind+' / '+restrictionSignal(error)+(caller==='browser'?' / browser':'')+(readReasonFields({caller,readReason}).readReason?' / '+readReasonFields({caller,readReason}).readReason:'')+'），后台冷却到 '+new Date(db.blockedUntil).toLocaleString())
      return true
    })
  }
  const noteSuccess=(kind='')=>withLedgerLock(()=>{
    // A success from an unrelated endpoint cannot clear the last restricted
    // endpoint, nor prematurely erase the independent two-hour adaptive read floor.
    const endpoint=String(kind||'').slice(0,35)
    let changed=false
    if(endpoint==='dm-list'&&db.dmListRateLevel>0&&
       now()>=dmListDecayEligibleAt()){
      db.dmListRateLevel--
      db.lastDmRateDecayAt=now()
      changed=true
    }
    const dmClass=k=>['dm-list','dm-delta','dm-messages','dm-unread'].includes(k)
    const socialClass=k=>SOCIAL_INBOX_TOOLS.has(k)
    const sameProtectedClass=!endpoint||!db.lastRateLimitKind||db.lastRateLimitKind===endpoint||
      (dmClass(db.lastRateLimitKind)&&dmClass(endpoint))||
      (socialClass(db.lastRateLimitKind)&&socialClass(endpoint))
    if(db.backoffCount>0&&now()>=db.blockedUntil&&sameProtectedClass){
      db.backoffCount=0;db.lastReason='';db.lastRateLimitKind='';changed=true
    }
    if(changed)save()
  })
  const rawGuard=async(kind,task)=>{
    acquire(kind)
    try{
      const result=await task()
      const raw=typeof result==='string'?(()=>{try{return JSON.parse(result)}catch{return {}}})():result
      const rejected=classifyReadFailure(raw)
      if(rejected.code==='account-auth'){
        // A login failure is not a model's choice or a read receipt. Repeated
        // background inbox polls should not hit the same invalid credential
        // every two minutes. Manual relogin remains possible independently.
        withLedgerLock(()=>{db.blockedUntil=Math.max(db.blockedUntil,now()+15*60_000)
          db.lastReason='B站登录态需要检查';db.lastErrorAt=now();save()})
      }else if(rejected.code==='platform-rate-limit'){
        // Typed Python errors deliberately omit all raw platform prose. The
        // failure category itself must still trigger the existing cooldown.
        noteError(new Error('rate limit'),kind)
      }else if(raw && (raw.code===-412||raw.code===-352||raw.code===-509||raw.code===429||raw.status===403||raw.status===429||raw.status===412||
        (typeof raw.error==='string'&&restricted(raw.error))))
        noteError(Error('code='+raw.code+' HTTP '+raw.status+' '+String(raw.error||'').slice(0,120)),kind)
      else if(!rejected.failed)noteSuccess(kind)
      return result
    }catch(e){noteError(e,kind);throw e}
  }
  // Schedule BEFORE consuming a platform request token. The scheduler is
  // never allowed to erase cooldowns, reinterpret -509, or write receipts.
  const admitted=(kind,task)=>{
    // A queued callback may be drained by another request's async context.
    // Capture attribution at submission, including an explicitly absent label.
    const reason=currentReadReason()
    return typeof schedule==='function'?schedule(kind,()=>withReadReason(reason,task)):task()
  }
  const guard=(kind,task)=>admitted(kind,()=>rawGuard(kind,task))
  // Owner-confirmed early end of post-limit observation only. The current
  // snapshot is compared under the same cross-language ledger lock as reads.
  // No active cooldown, base spacing, request tokens or incident history is reset.
  const recoverySnapshot=()=>({lastErrorAt:db.lastErrorAt,blockedUntil:db.blockedUntil,
    backoffCount:db.backoffCount,dmLevel:db.dmListRateLevel,lastDmRateLimitAt:db.lastDmRateLimitAt,
    socialUntil:db.socialSafeUntil})
  const recoveryState=()=>({available:db.blockedUntil<=now()&&(db.dmListRateLevel>0||db.socialSafeUntil>now()),
    expected:recoverySnapshot()})
  const clearPostLimitRecovery=({expected}={})=>withLedgerLock(()=>{
    const current=recoveryState()
    if(!expected||Object.keys(current.expected).some(k=>expected[k]!==current.expected[k]))
      return {ok:false,reason:'stale-protection',error:'保护状态已变化，请刷新后重新确认。'}
    if(!current.available)return {ok:false,reason:'not-clearable',error:'当前仍在强制冷却或没有可解除的限流后降频。'}
    db.dmListRateLevel=0;db.socialSafeUntil=0
    save()
    return {ok:true}
  })
  const status=()=>{
    refresh()
    const t=now(),pause=retryAt(),groups=new Map()
    const {min,hour}=limits()
    for(const attempt of db.attempts){
      const row=groups.get(attempt.kind)||{kind:attempt.kind,minute:0,hour:0}
      row.hour++
      if(attempt.at>t-WINDOW_MIN)row.minute++
      groups.set(attempt.kind,row)
    }
    const rankedKinds=[...groups.values()].sort((a,b)=>b.hour-a.hour||a.kind.localeCompare(b.kind))
    const byKind=rankedKinds.slice(0,40)
    const dmDelta=groups.get('dm-delta')
    // Preserve this endpoint's actual reservation count in the bounded projection.
    // No additional allowance: the category remains part of the shared total.
    if(dmDelta&&!byKind.includes(dmDelta))byKind[byKind.length-1]=dmDelta
    const dmDeltaUsage={minute:dmDelta?.minute??0,hour:dmDelta?.hour??0}
    const history24h=db.historyBins.filter(x=>x.start>t-24*WINDOW_HOUR)
    const historyByKind={}
    for(const bin of history24h)for(const [kind,n] of Object.entries(bin.byKind))historyByKind[kind]=(historyByKind[kind]||0)+n
    const rateLimitEvents=db.rateLimitEvents.slice(-MAX_RATE_EVENTS).map(x=>({...x}))
    const socialEndpoints=Object.fromEntries([...SOCIAL_INBOX_TOOLS].map(kind=>[kind,socialNextAt(kind)>t?socialNextAt(kind):0]))
    // Diagnostic projection ONLY: do not change retryAt()/acquire() gating.
    // Several independent guards may overlap; expose all active known reasons
    // instead of suggesting that the first reason explains the whole delay.
    const minuteAttempts=db.attempts.filter(x=>x.at>t-WINDOW_MIN)
    const activeBlocks=[
      ...(db.blockedUntil>t?[{code:db.lastReason==='B站登录态需要检查'?'account-auth':'platform-cooldown',retryAt:db.blockedUntil}]:[]),
      ...(minuteAttempts.length>=min?[{code:'minute-budget',retryAt:minuteAttempts[0].at+WINDOW_MIN}]:[]),
      ...(db.attempts.length>=hour?[{code:'hour-budget',retryAt:db.attempts[0].at+WINDOW_HOUR}]:[]),
    ]
    return {minuteLimit:min,hourLimit:hour,minuteUsed:minuteAttempts.length,
      activeBlocks,manualRecovery:recoveryState(),
      rateProtection:{observedAt:t,observationMinutes:ADAPTIVE_DECAY_MS/60_000,
        cooldownMinutes:[5,10,20,30],globalCooldownUntil:db.blockedUntil>t&&db.lastReason!=='B站登录态需要检查'?db.blockedUntil:0,
        dmIntervalsMinutes:[...DM_INTERVALS_MINUTES],dmLevel:db.dmListRateLevel,dmEligibleAt:dmListDecayEligibleAt(),
        socialIntervalMinutes:SOCIAL_SLOW_MS/60_000,socialUntil:db.socialSafeUntil>t?db.socialSafeUntil:0},
      hourUsed:db.attempts.length,byKind,dmDeltaUsage,byReadReason:countKinds(db.attempts).byReadReason||{},blocked:pause.at>t,reason:pause.reason,retryAt:pause.at>t?pause.at:0,
      backoffCount:db.backoffCount,lastErrorAt:db.lastErrorAt,lastReason:db.lastReason,lastRateLimitKind:db.lastRateLimitKind||'',
      dmListNextAt:dmListNextAt()>t?dmListNextAt():0,dmListIntervalMinutes:dmListIntervalMs()/60_000,dmUnreadIntervalMinutes:dmUnreadIntervalMs()/60_000,
      dmUnreadNextAt:dmUnreadNextAt()>t?dmUnreadNextAt():0,
      socialUnreadNextAt:socialUnreadNextAt()>t?socialUnreadNextAt():0,
      lastReadAtByKind:{...db.lastReadAtByKind},
      dmListRateLevel:db.dmListRateLevel,lastDmRateLimitAt:db.lastDmRateLimitAt,
      dmListDecayEligibleAt:dmListDecayEligibleAt(),dmListLastDecayAt:db.lastDmRateDecayAt,
      lastDmListAttemptAt:db.lastDmListAttemptAt,lastDmMessagesAttemptAt:db.lastDmMessagesAttemptAt,
      socialSafeUntil:db.socialSafeUntil>t?db.socialSafeUntil:0,
      socialProtectionUntil:db.socialProtectionUntil>t?db.socialProtectionUntil:0,
      socialEndpoints,
      // 48-hour bounded bucket history and per-incident 15m/60m snapshots
      // survive pruning of the live hourly rate-limit ledger.
      history24h:{total:Object.values(historyByKind).reduce((a,b)=>a+b,0),byKind:historyByKind},
      rateLimitEvents,
      note:'只统计已接入共享门禁的请求派发，不代表所有实际 HTTP 请求、未接入的 Python 入口或 B站官方配额'}
  }
  return {acquire,noteError,noteSuccess,guard,schedule:admitted,status,clearPostLimitRecovery,beginHttpObservation:httpDiagnostics.begin}
}
