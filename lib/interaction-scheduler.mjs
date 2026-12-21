import {withReadReason,safeReadReason} from './bili-http-diagnostics.mjs'
import {resolve} from 'node:path'
import {createInstanceWork} from './instance-shutdown.mjs'
import {createNetworkPollBackoff,classifyPollFailure} from './network-poll-backoff.mjs'
import {createNotificationSentinelState,reconciliationMinutes} from './notification-sentinel-state.mjs'
import {readSessionIntegration,sameAutonomousLifeSessionIntegration,autonomousLifeSessionIntegration} from './session-integration-policy.mjs'
import {projectReadAvailability} from './read-availability-projection.mjs'

/**
 * Unified Bilibili notification scheduler.
 * Two counter-only sentinels discover new private messages and social notices.
 * Full inbox/detail reads are demand-driven, with configurable periodic reconciliation
 * safety net. Active DM conversations retain their targeted adaptive lane.
 */
const MINUTE=60_000
const SENTINEL_INTERVAL_MS=5*MINUTE
const configuredMinutes=value=>Number.isSafeInteger(value)&&value>=5&&value<=120?value:10
const SCHEDULE_TICK_MS=5_000
const SENTINEL_STAGGER_MS=15_000
const runRow=()=>({lastStartedAt:0,lastFinishedAt:0,lastResult:'',lastError:'',lastDetails:null,lastHttpRequests:null,polling:false})
const countReads=readBudget=>{
  const rows=readBudget?.status?.()?.byKind||[]
  return Object.fromEntries(rows.filter(x=>typeof x?.kind==='string').map(x=>[x.kind,Number(x.hour)||0]))
}
const readDelta=(before,after)=>Object.fromEntries(Object.keys(after).map(kind=>[kind,Math.max(0,after[kind]-(before[kind]||0))]).filter(([,n])=>n>0))
const sum=object=>Object.values(object||{}).reduce((a,b)=>a+(Number(b)||0),0)
const isDeferred=value=>value?.skipped==='platform-read-protected'||value?.skipped==='read-budget-deferred'
const isSuccessful=value=>!!value&&typeof value==='object'&&value.ok!==false&&!value.error&&!value.skipped

export function createInteractionScheduler({dm,comments,readPrivateUnread,readSocialUnread,getConfig,readBudget=null,dmCursor=null,
  dataDir='',getAccountTag=()=>'',getAccountGeneration=()=>0,logger=console,now=Date.now,
  getSessionIntegration=autonomousLifeSessionIntegration,runAutomatic=(_policy,task)=>task(),notificationSource=null,getNotificationSource=()=>notificationSource,getNotificationTransportStatus=null,outboundTest=null}){
  let stopped=true,timer,working=false,lastSentinelDispatchAt=0,sentinelStateError=''
  const work=createInstanceWork()
  let fastLaneReason='not-evaluated',fastLaneCheckedAt=0,lastTransport=null,catchUp=null,activeHint=null
  const networkBackoff=dataDir?createNetworkPollBackoff({dataDir,getAccountTag,now}):null
  // Test detail completion may settle only the test sentinel ledger. Keep the
  // existing shared network backoff and read budget; preserve real discovery
  // obligations before reading or acknowledging any retained browser receipt.
  const productionSentinel=dataDir?createNotificationSentinelState({dataDir,getAccountTag,now}):null
  const testAccount=outboundTest?String(getAccountTag()||''):''
  const testGeneration=outboundTest?getAccountGeneration():null
  if(outboundTest&&(!dataDir||!outboundTest.stateDir||resolve(dataDir)===resolve(outboundTest.stateDir)||!/^[a-f0-9]{16}$/.test(testAccount)))throw Error('outbound test scheduler requires separate account state')
  const sentinelState=outboundTest?createNotificationSentinelState({dataDir:outboundTest.stateDir,getAccountTag:()=>testAccount,now}):productionSentinel
  const runKeys=['dmDelta','dmSentinel','socialSentinel','dm','replies','mentions','dmFast','dmOwner','dmContinuation']
  const runs=Object.fromEntries(runKeys.map(k=>[k,runRow()]))
  const runScopes={}
  let deltaAttempt=null
  const scopedRun=key=>runScopes[key]&&sameAccount(runScopes[key])?runs[key]:runRow()

  const currentPolicy=()=>readSessionIntegration(getSessionIntegration)
  const captureAccount=()=>({tag:String(getAccountTag()||''),generation:getAccountGeneration()})
  const sameAccount=scope=>(!outboundTest||scope.tag===testAccount&&scope.generation===testGeneration)&&String(getAccountTag()||'')===scope.tag&&getAccountGeneration()===scope.generation
  const repliesAllowed=()=>getConfig().interactionRepliesEnabled!==false
  const enabledFor=cfg=>({
    dm:cfg.masterEnabled!==false&&cfg.dmWatch===true,
    replies:cfg.masterEnabled!==false&&(cfg.commentWatchReplies===true||cfg.ownerCommentAgentEnabled===true),
    mentions:cfg.masterEnabled!==false&&(cfg.commentAtEnabled===true||cfg.friendAtFeedbackEnabled===true||cfg.ownerCommentAgentEnabled===true),
  })
  const currentEnabled=()=>enabledFor(getConfig())
  const anyEnabled=()=>Object.values(currentEnabled()).some(Boolean)
  const maxAt=(...values)=>Math.max(0,...values.map(x=>Number(x)||0))
  const budgetStatus=()=>readBudget?.status?.()||{}
  const networkStatus=()=>networkBackoff?.status?.()||{}
  const socialBackoffAllowed=()=>!networkBackoff||
    (networkBackoff.check('replies').allowed===true&&networkBackoff.check('mentions').allowed===true)
  // Discovery is distinct from unread sensing. A genuine change has unknown
  // sender identity, so it cannot safely be delayed as a stranger. Coalesce
  // hints under the shared list admission floor; idle reconciliation is slower.
  const dmDiscoveryMinutes=(cfg=getConfig())=>reconciliationMinutes(cfg.dmReconciliationMinutes??60)
  const cachedDiscovery=()=>dm.hasDiscoverySnapshot?.()===true
  const fullDiscoveryGap=()=>dm.hasFullDiscoveryGap?.()===true
  const contactHintDue=()=>!outboundTest&&Number(dm.latestContactHintAt?.()||0)>scopedRun('dm').lastStartedAt
  const cachedDiscoveryDue=()=>cachedDiscovery()&&(contactHintDue()||dm.hasHostIncrementalSnapshot?.()===true&&scopedRun('dmDelta').lastFinishedAt>scopedRun('dm').lastFinishedAt||now()>=scopedRun('dm').lastFinishedAt+laneMinutes('dm')*MINUTE)
  const discoveryDue=(state,budget)=>cachedDiscovery()?cachedDiscoveryDue():(!(budget.dmListNextAt>now())&&
    (fullDiscoveryGap()||!state.dm.bootstrapped||!state.dm.lastDetailAt||state.dm.pending&&state.dm.pendingReason!=='periodic-reconciliation'||now()>=state.dm.lastDetailAt+dmDiscoveryMinutes()*MINUTE))
  const laneMinutes=(lane,cfg=getConfig())=>configuredMinutes(lane==='dm'?cfg.dmSentinelMinutes:cfg.socialSentinelMinutes)
  const intervalMs=(lane,mode)=>mode==='push'?SENTINEL_INTERVAL_MS:laneMinutes(lane)*MINUTE
  const nextDmSentinelAt=(state,budget,mode='http')=>maxAt(
    state.dm.lastCheckedAt?state.dm.lastCheckedAt+intervalMs('dm',mode):0,
    budget.lastReadAtByKind?.['dm-unread']?budget.lastReadAtByKind['dm-unread']+(Number(budget.dmUnreadIntervalMinutes??budget.dmListIntervalMinutes)||5)*MINUTE:0,
    budget.dmUnreadNextAt,budget.retryAt,networkBackoff?.check('dm')?.nextAt)
  const nextSocialSentinelAt=(state,budget,mode='http')=>maxAt(
    state.social.lastCheckedAt?state.social.lastCheckedAt+intervalMs('social',mode):0,
    budget.lastReadAtByKind?.['social-unread']?budget.lastReadAtByKind['social-unread']+5*MINUTE:0,
    budget.socialUnreadNextAt,budget.retryAt,networkBackoff?.check('replies')?.nextAt,networkBackoff?.check('mentions')?.nextAt)
  const dueSentinel=(lane,enabled,state,budget,at,mode='http')=>{
    if(!enabled||budget.blocked)return false
    if(lane==='dm'&&(!readPrivateUnread||!networkBackoff?.check('dm')?.allowed&&networkBackoff))return false
    if(lane==='social'&&(!readSocialUnread||!socialBackoffAllowed()))return false
    return at>=(lane==='dm'?nextDmSentinelAt(state,budget,mode):nextSocialSentinelAt(state,budget,mode))
  }

  async function execute(keys,task,{backoffKey='',policy,sourceCurrent}={}){
    if(stopped||!sameAutonomousLifeSessionIntegration(policy,currentPolicy()))return {value:{skipped:'session-integration-paused'},error:'',attempted:false}
    const started=now(),before=countReads(readBudget),accountScope=captureAccount()
    for(const key of keys){if(!runScopes[key]||!sameAccount(runScopes[key]))runs[key]=runRow();runScopes[key]=accountScope;runs[key].lastStartedAt=started;runs[key].polling=true}
    let value,error=''
    try{value=await runAutomatic(policy,()=>{const e=currentEnabled();const allowed=keys.every(k=>k==='socialSentinel'?e.replies||e.mentions:['replies','mentions'].includes(k)?e[k]:e.dm);if(!allowed||!sameAccount(accountScope)||(!keys.every(k=>k==='dmSentinel'||k==='socialSentinel')&&!repliesAllowed()))return {skipped:'interaction-replies-paused'};if(sourceCurrent&&!sourceCurrent())return {skipped:'notification-source-changed'};return task()});if(value?.error)error=String(value.error)
      else if(value?.ok===false&&!value?.skipped)error=String(value.reason||'poll-returned-not-ok').slice(0,240)}
    catch(e){if(e?.code==='session-integration-paused')value={skipped:'session-integration-paused'}
      else{error=String(e?.message||e);if(!/BiliReadDeferredError|B站后台读取已暂停/.test(error))logger.error?.('后台通知调度执行错误：'+error)}}
    const finished=now(),after=countReads(readBudget),delta=readDelta(before,after)
    const budgetDeferred=/BiliReadDeferredError|B站后台读取已暂停/.test(error)||isDeferred(value)
    const sourceChanged=value?.skipped==='notification-source-changed'
    const attempted=!sourceChanged&&sum(delta)>0
    if(networkBackoff&&backoffKey&&!sourceChanged&&!budgetDeferred&&sameAccount(accountScope)){
      const confirmed=backoffKey==='dm'
        ?sum({'dm-unread':delta['dm-unread']||0,'dm-list':delta['dm-list']||0,'dm-delta':delta['dm-delta']||0,'dm-messages':delta['dm-messages']||0})>0
        :sum({'social-unread':delta['social-unread']||0,'replies':delta['mcp:bili_received_replies']||0,'mentions':delta['mcp:bili_received_at_and_likes']||0})>0
      if(error&&classifyPollFailure(error))try{
        // The request may fail before the shared budget records an HTTP call
        // (DNS, TCP, TLS, timeout). A real poll attempt still requires backoff.
        networkBackoff.settle(backoffKey,error)
      }catch(e){logger.error?.('网络退避状态保存失败：'+String(e?.message||e).slice(0,100))}
      else if(!error&&confirmed&&!value?.listIncomplete)try{networkBackoff.settle(backoffKey,'')}catch(e){logger.error?.('网络恢复观察保存失败：'+String(e?.message||e).slice(0,100))}
    }
    const details=value&&typeof value==='object'?{
      sent:Number(value.sent)||0,failed:Number(value.failed)||0,ignored:Number(value.ignored)||0,
      skipped:String(value.skipped||'').slice(0,80),
      changedCategories:Array.isArray(value.changedCategories)?value.changedCategories.slice(0,2):undefined,
      scanRemaining:Number.isSafeInteger(value.scanRemaining)&&value.scanRemaining>0?value.scanRemaining:undefined,
      ...(value.listIncomplete===true?{listIncomplete:true}:{}),
      ...(typeof value.complete==='boolean'?{incrementalComplete:value.complete,identified:Number(value.identified)||0}:{}),
    }:null
    for(const key of keys){Object.assign(runs[key],{
      lastFinishedAt:finished,polling:false,lastResult:budgetDeferred||value?.skipped?'skipped':error?'error':value?.listIncomplete?'partial':'completed',
      lastError:error,lastHttpRequests:{estimatedTotal:sum(delta),dmUnread:delta['dm-unread']||0,
        socialUnread:delta['social-unread']||0,dmList:delta['dm-list']||0,...(delta['dm-delta']?{dmDelta:delta['dm-delta']} : {}),dmMessages:delta['dm-messages']||0,
        replies:delta['mcp:bili_received_replies']||0,mentions:delta['mcp:bili_received_at_and_likes']||0},
      lastDetails:details,
    })}
    return {value,error,budgetDeferred,attempted,delta}
  }

  async function readDmSentinel(policy,sourceCurrent,mode,reason){
    const scope=captureAccount()
    const result=await execute(['dmSentinel'],()=>{
      // The official page can spend the same shared token while this task waits.
      // Reuse the original due predicate at dispatch, not a new polling policy.
      if(!dueSentinel('dm',currentEnabled().dm,sentinelState.status(),budgetStatus(),now(),mode))return {skipped:'read-budget-deferred'}
      return withReadReason(reason,()=>readPrivateUnread())
    },{backoffKey:'dm',policy,sourceCurrent})
    if(isSuccessful(result.value)&&!result.error&&sameAccount(scope)){
      try{result.dmCount=sentinelState.recordDm(result.value,reason==='push-notification'?reason:undefined);result.recorded=true}catch(e){logger.error?.('私信未读计数快照未能安全保存，保持待核对：'+String(e?.message||e).slice(0,100))}
    }
    return result
  }
  async function readSocialSentinel(policy,sourceCurrent,mode,reason){
    const scope=captureAccount()
    const result=await execute(['socialSentinel'],()=>{
      const enabled=currentEnabled()
      if(!dueSentinel('social',enabled.replies||enabled.mentions,sentinelState.status(),budgetStatus(),now(),mode))return {skipped:'read-budget-deferred'}
      return withReadReason(reason,()=>readSocialUnread())
    },{backoffKey:'replies',policy,sourceCurrent})
    if(isSuccessful(result.value)&&!result.error&&sameAccount(scope)){
      try{const before=sentinelState.status().social.snapshot,saved=sentinelState.recordSocial(result.value,reason==='push-notification'?reason:undefined);result.recorded=true;result.socialBaselineComplete=saved.snapshot.mode==='split'?saved.snapshot.replyCount!==null&&saved.snapshot.atCount!==null:saved.snapshot.replyAtTotal!==null
        // A cold start, changed API shape or likes alone is not evidence of the
        // generic reply/@ notification path. Compare the committed counter values.
        const after=saved.snapshot,keys=after.mode==='split'?['replyCount','atCount']:['replyAtTotal']
        result.socialObservedChange=Boolean(before?.mode===after.mode&&keys.every(k=>Number.isSafeInteger(before[k])&&Number.isSafeInteger(after[k]))&&keys.some(k=>after[k]>before[k]))}catch(e){logger.error?.('互动未读计数快照未能安全保存，保持待核对：'+String(e?.message||e).slice(0,100))}
    }
    return result
  }
  async function processDmDetails(state,budget,enabled,policy,sourceCurrent){
    const scope=captureAccount()
    if(!repliesAllowed()||!enabled.dm||!sourceCurrent()||budget.blocked||!networkBackoff?.check('dm')?.allowed&&networkBackoff)return false
    const continuationDue=typeof dm.hasDueContinuation==='function'&&dm.hasDueContinuation()
    const pendingWork=state.dm.pending||cachedDiscovery()||fullDiscoveryGap()
    const needsBootstrap=(pendingWork||state.dm.snapshot&&continuationDue)&&typeof dm.needsBootstrap==='function'?await dm.needsBootstrap():false
    if(stopped||!sameAutonomousLifeSessionIntegration(policy,currentPolicy())||!sameAccount(scope)||!currentEnabled().dm||!repliesAllowed()||!sourceCurrent())return false
    // Loading the local inbox baseline can await disk I/O. Use the current
    // shared budget and backoff after that wait, not the pre-await snapshot.
    budget=budgetStatus()
    if(budget.blocked||networkBackoff&&!networkBackoff.check('dm').allowed)return false
    const revision=state.dm.discoveryRevision||0
    const fullDue=fullDiscoveryGap()||!state.dm.bootstrapped||!state.dm.lastDetailAt||now()>=state.dm.lastDetailAt+dmDiscoveryMinutes()*MINUTE
    // A previously verified baseline can still identify real contacts while
    // a partial full list is waiting for its original admission floor. Never
    // substitute a delta for a due full read or for initial bootstrap.
    const gapDelta=fullDiscoveryGap()&&state.dm.bootstrapped&&budget.dmListNextAt>now()
    // A durably paged full-list snapshot is not a reason to postpone a new
    // unidentified push until the entire older list drains. Reuse the same
    // revision-limited delta opportunity while its original list floor holds.
    // Exact contact hints keep priority; initial baseline and due list reads
    // remain unchanged, and the delta cannot certify full coverage.
    const waitingPagedList=gapDelta&&dm.hasFullListPage?.()===true
    const deltaEligible=!outboundTest&&!contactHintDue()&&!needsBootstrap&&(!fullDue||gapDelta)&&state.dm.pending&&!state.dm.deferredSince&&
      (!cachedDiscovery()||dm.hasIncrementalDiscoverySnapshot?.()===true||waitingPagedList)&&
      ['push-notification','counter-change','mixed-discovery'].includes(state.dm.pendingReason)&&typeof dm.readIncremental==='function'&&dm.hasIncrementalCursor?.()===true
    if(deltaAttempt&&!sameAccount(deltaAttempt.scope))deltaAttempt=null
    if(deltaAttempt?.loginRequired)return true
    if(deltaEligible&&deltaAttempt?.revision!==revision){
      const result=await execute(['dmDelta'],()=>{
        if(gapDelta&&!(budgetStatus().dmListNextAt>now()))return {skipped:'read-budget-deferred'}
        return withReadReason(state.dm.pendingReason,()=>dm.readIncremental())
      },{backoffKey:'dm',policy,sourceCurrent})
      if(sameAccount(scope)&&!result.value?.skipped&&!result.budgetDeferred){
        deltaAttempt={scope,revision,loginRequired:result.value?.loginRequired===true||/HTTP 401|code=-101/.test(result.error||'')}
        // An exact, complete response is persisted before settling only this
        // notification revision. Full reconciliation has its own clock.
        if(isSuccessful(result.value)&&result.value.complete===true&&!fullDiscoveryGap()&&repliesAllowed()&&sourceCurrent())try{sentinelState.markDmIncrementalSuccess(revision)}catch(e){logger.error?.('私信增量核对状态保存失败：'+String(e?.message||e).slice(0,100))}
      }
      return true
    }
    // A browser request can take the same list slot while the host waits
    // for automatic dispatch. Reuse the existing floor immediately before
    // starting the DM engine; the durable acquire remains authoritative.
    // execute() records lastStartedAt before calling the task. Preserve the
    // already-due cached contact obligation across that bookkeeping update;
    // all current account, source and shared budget gates still apply.
    const cachedWasDue=cachedDiscoveryDue()
    const pollFull=()=>{
      const latest=budgetStatus()
      const incremental=dm.hasIncrementalDiscoverySnapshot?.()===true
      // A stream of deltas must not starve original initial/periodic full
      // reconciliation. Only the existing list floor and interval authorize it.
      const fullDue=fullDiscoveryGap()||!state.dm.bootstrapped||!state.dm.lastDetailAt||now()>=state.dm.lastDetailAt+dmDiscoveryMinutes()*MINUTE
      const forceFullDiscovery=incremental&&fullDue&&!(latest.dmListNextAt>now())
      if(needsBootstrap&&incremental&&latest.dmListNextAt>now())return {skipped:'read-budget-deferred'}
      if(latest.blocked||(cachedDiscovery()?!cachedWasDue&&!cachedDiscoveryDue():latest.dmListNextAt>now()||!needsBootstrap&&!discoveryDue(state,latest))||networkBackoff&&!networkBackoff.check('dm').allowed)return {skipped:'read-budget-deferred'}
      return withReadReason(safeReadReason(state.dm.pendingReason)||(needsBootstrap?'startup-baseline':'pending-discovery'),()=>dm.poll({...state.dm.deferredSince?{deferredSince:state.dm.deferredSince}:{},...(typeof dm.hasDiscoverySnapshot==='function'?{discoveryRevision:state.dm.discoveryRevision||0}:{}) ,...(forceFullDiscovery?{forceFullDiscovery:true}:{})}))
    }
    if(needsBootstrap){
      if(cachedDiscovery()?!cachedDiscoveryDue():budget.dmListNextAt>now())return true // keep the bootstrap pending until its persisted list floor expires
      const result=await execute(['dm'],pollFull,{backoffKey:'dm',policy,sourceCurrent})
      if(repliesAllowed()&&sameAutonomousLifeSessionIntegration(policy,currentPolicy())&&isSuccessful(result.value)&&!result.value.scanRemaining&&!result.value.incrementalDiscovery&&!result.value.listIncomplete&&!fullDiscoveryGap()&&!result.error&&sameAccount(scope))try{sentinelState.markDmDetailSuccess(result.value.discoveryRevision??state.dm.discoveryRevision??0)}catch(e){logger.error?.('私信基线完成状态未能保存：'+String(e?.message||e).slice(0,100))}
      return true
    }
    if(pendingWork&&discoveryDue(state,budget)){
      const result=await execute(['dm'],pollFull,{backoffKey:'dm',policy,sourceCurrent})
      if(repliesAllowed()&&sameAutonomousLifeSessionIntegration(policy,currentPolicy())&&isSuccessful(result.value)&&!result.value.scanRemaining&&!result.value.incrementalDiscovery&&!result.value.listIncomplete&&!fullDiscoveryGap()&&!result.error&&sameAccount(scope))try{sentinelState.markDmDetailSuccess(result.value.discoveryRevision??state.dm.discoveryRevision??0)}catch(e){logger.error?.('私信核对完成状态未能保存：'+String(e?.message||e).slice(0,100))}
      return true // a full-scan attempt was dispatched; do not stack another DM lane this tick
    }
    if(continuationDue){
      const result=await execute(['dmContinuation'],()=>withReadReason('life-continuation',()=>dm.poll({continuationOnly:true})),{backoffKey:'dm',policy,sourceCurrent})
      // A continuation that spent a read already owns this tick, even when
      // the reply engine did not complete. Do not stack a second DM read.
      return isSuccessful(result.value)||result.attempted
    }
    return false
  }
  async function processSocialDetails(state,budget,enabled,policy,sourceCurrent){
    if(stopped||!repliesAllowed()||!sameAutonomousLifeSessionIntegration(policy,currentPolicy())||!sourceCurrent()||budget.blocked||!socialBackoffAllowed())return false
    const scope=captureAccount()
    const current=currentEnabled()
    const categories=sentinelState.pendingSocialCategories({repliesEnabled:enabled.replies&&current.replies,mentionsEnabled:enabled.mentions&&current.mentions})
    if(!categories.length)return false
    const keys=categories
    const causes=new Set(categories.map(k=>safeReadReason(state.social.pendingReasons?.[k])||'pending-discovery'))
    const reason=causes.size===1?[...causes][0]:'mixed-discovery'
    const result=await execute(keys,()=>withReadReason(reason,()=>comments.poll({notifications:categories.includes('replies'),
      mentions:categories.includes('mentions'),top:false,...(Object.values(state.social.deferredSince||{}).some(Boolean)?{deferredSince:state.social.deferredSince}:{})})),{backoffKey:'replies',policy,sourceCurrent})
    if(repliesAllowed()&&sameAutonomousLifeSessionIntegration(policy,currentPolicy())&&sameAccount(scope)&&!result.error&&(isSuccessful(result.value)||result.value?.observedFeedback===true)){
      try{sentinelState.markSocialDetailSuccess(categories);return true}
      catch(e){logger.error?.('互动通知核对完成状态未能保存：'+String(e?.message||e).slice(0,100))}
    }
    return false
  }

  async function tick(){
    if(work.isClosed()||stopped||working)return
    return work.run(tickAdmitted)
  }
  async function tickAdmitted(){
    const policy=currentPolicy()
    if(policy.mode!=='autonomous-life')return
    let accountScope=null
    const active=()=>!stopped&&sameAutonomousLifeSessionIntegration(policy,currentPolicy())&&accountScope!==null&&sameAccount(accountScope)&&anyEnabled()
    working=true
    try{
      const cfg=getConfig();if(cfg.masterEnabled===false)return
      if(!sentinelState){const message='B站通知哨兵缺少持久化目录，已暂停后台读取';if(sentinelStateError!==message){logger.error?.(message);sentinelStateError=message}return}
      try{accountScope=captureAccount()}catch{}
      if(!/^[a-f0-9]{16}$/.test(accountScope?.tag||'')||!sameAccount(accountScope))return // No bound Bilibili account: wait silently.
      if(catchUp&&!sameAccount(catchUp.scope))catchUp=null
      const enabled=enabledFor(cfg),at=now(),budget=budgetStatus()
      if(!Object.values(enabled).some(Boolean))return
      // A test is a pause in production processing, not a successful scan.
      // Persist the earliest boundary even if counts decrease or the browser
      // later acknowledges the receipt. Failure stops before any test read.
      if(outboundTest){
        const pending=productionSentinel.status()
        const dmEnabled=enabled.dm&&(!pending.dm.pending||!pending.dm.deferredSince)
        const repliesEnabled=enabled.replies&&(!pending.social.pendingCategories.includes('replies')||!pending.social.deferredSince?.replies)
        const mentionsEnabled=enabled.mentions&&(!pending.social.pendingCategories.includes('mentions')||!pending.social.deferredSince?.mentions)
        if(dmEnabled||repliesEnabled||mentionsEnabled)productionSentinel.deferDetails({dmEnabled,repliesEnabled,mentionsEnabled})
      }
      if(!repliesAllowed())sentinelState.deferDetails({dmEnabled:enabled.dm,repliesEnabled:enabled.replies,mentionsEnabled:enabled.mentions})
      // Trusted host adapter only: a source exposes newly queued counter snapshots,
      // not a model proposal or a network operation. HTTP is the default when
      // no authorized push adapter is installed. Explicit denial never falls
      // back to HTTP. Unknown adapter state defers until it can be verified.
      let dmTransport='http',socialTransport='http',refreshReceipt=null,dmConnection=null
      const notePushDmChange=()=>{
        if(dmTransport!=='push'||outboundTest||!enabled.dm||!repliesAllowed()||!dmConnection||typeof dm.activeFastUids!=='function')return
        // Verified incremental metadata identifies a real target. Do not
        // guess among recent contacts while its existing queue is pending.
        if(dm.hasIncrementalDiscoverySnapshot?.()===true||dm.hasIncrementalCursor?.()===true){activeHint=null;return}
        const targets=dm.activeFastUids({includeOwner:true})
        if(!targets.length)return
        // A category hint has no sender identity. Preserve the durable inbox
        // obligation; this process-local batch only prioritizes recent contacts.
        activeHint??={scope:accountScope,key:dmConnection,targets:new Set(),prioritySpent:false}
        for(const uid of targets)activeHint.targets.add(uid)
      }
      lastTransport=null
      const activeSource=getNotificationSource()
      if(activeSource){
        lastTransport={scope:accountScope,dm:'unknown',social:'unknown',at:0,adapterConfigured:true}
        const source=activeSource(accountScope)
        if(!active()||source?.accountTag!==accountScope.tag||source?.generation!==accountScope.generation){activeHint=null;return}
        dmTransport=source.dm?.mode;socialTransport=source.social?.mode
        refreshReceipt=source
        if(!['http','push','blocked'].includes(dmTransport)||!['http','push','blocked'].includes(socialTransport)){activeHint=null;return}
        dmConnection=dmTransport==='push'?(source.dm.catchUpKey??activeSource):null
        if(activeHint&&(!sameAccount(activeHint.scope)||activeHint.key!==dmConnection||!enabled.dm||!repliesAllowed()))activeHint=null
        if(dmTransport==='blocked')enabled.dm=false
        if(socialTransport==='blocked'){enabled.replies=false;enabled.mentions=false}
        // The existing account-scoped counter ledger remains the sole inbox
        // discovery state. No second timer, memory store or message engine.
        const dmSnapshot=enabled.dm&&dmTransport!=='blocked'?source.dm.snapshot:null
        const socialSnapshot=(enabled.replies||enabled.mentions)&&socialTransport!=='blocked'?source.social.snapshot:null
        // A verified category hint is distinct from a counter snapshot. It may
        // represent a new message even when another device read one meanwhile.
        const hints=source.hints
        const dm=enabled.dm&&dmTransport!=='blocked'&&hints?.dm===true
        const replies=enabled.replies&&socialTransport!=='blocked'&&hints?.replies===true
        const mentions=enabled.mentions&&socialTransport!=='blocked'&&hints?.mentions===true
        // Commit the exact receipt in one existing account-ledger transaction.
        // Failed writes leave every lane and hint pending for the next tick.
        if(dmSnapshot||socialSnapshot||dm||replies||mentions){
          const committed=sentinelState.recordReceiveBatch({dm:dmSnapshot,social:socialSnapshot,hints:{dm,replies,mentions}})
          if(dm||committed?.dm?.increased&&!committed.dm.first)notePushDmChange()
        }
        // The production handoff binds each lane's catch-up to its current
        // verified connection. A snapshot in that same receipt has just been
        // committed above; do not spend another HTTP counter token for it.
        // An absent snapshot, a legacy transport without lane evidence, or a
        // failed ledger write retains the original compensation path.
        if(source.catchUp===true&&(dmTransport==='push'||socialTransport==='push')){
          catchUp??={scope:accountScope,dm:false,social:false,keys:{}}
          for(const [lane,mode,snapshot] of [['dm',dmTransport,dmSnapshot],['social',socialTransport,socialSnapshot]]){
            if(mode!=='push'||source.catchUpLanes&&source.catchUpLanes[lane]!==true)continue
            catchUp[lane]=!(source.catchUpLanes?.[lane]===true&&snapshot)
            catchUp.keys[lane]=source.catchUpLanes?.[lane]===true?source[lane].catchUpKey:undefined
          }
        }
        // A later receipt may arrive after the lane-only catch-up was acknowledged.
        // Settle only after the same lane's actual counter has committed above;
        // opaque adapter identity prevents a prior attachment clearing this one.
        for(const [lane,mode,snapshot] of [['dm',dmTransport,dmSnapshot],['social',socialTransport,socialSnapshot]]){
          if(mode==='push'&&snapshot&&catchUp?.[lane]&&catchUp.keys[lane]&&source[lane].catchUpKey===catchUp.keys[lane])catchUp[lane]=false
        }
        // Optional receipt for a retaining adapter. A failed ledger write throws
        // before acknowledgement, allowing the next tick to retry locally.
        if(active()&&typeof source.acknowledge==='function')source.acknowledge()
      }
      if(dmTransport!=='push'||!activeSource)activeHint=null
      lastTransport={scope:accountScope,dm:dmTransport,social:socialTransport,at:now(),adapterConfigured:Boolean(activeSource)}
      // A tick may await a local bootstrap or shared resource queue. The
      // adapter can disconnect, become verified or be denied in that wait.
      // Reuse the current host source at dispatch; don't consume its receipt
      // here or turn a stale transport choice into an additional HTTP read.
      const sourceCurrent=(lane,mode)=>()=>{
        if(!active())return false
        const selected=getNotificationSource()
        if(!active())return false
        if(!selected){lastTransport={scope:accountScope,dm:'http',social:'http',at:now(),adapterConfigured:false};return mode==='http'}
        const snapshot=selected(accountScope)
        if(!active())return false
        const valid=snapshot?.accountTag===accountScope.tag&&snapshot?.generation===accountScope.generation&&['http','push','blocked'].includes(snapshot.dm?.mode)&&['http','push','blocked'].includes(snapshot.social?.mode)
        lastTransport={scope:accountScope,dm:valid?snapshot.dm.mode:'unknown',social:valid?snapshot.social.mode:'unknown',at:valid?now():0,adapterConfigured:true}
        return valid&&snapshot[lane].mode===mode
      }
      const dmCurrent=sourceCurrent('dm',dmTransport),socialCurrent=sourceCurrent('social',socialTransport)
      const dmHintCurrent=()=>{
        if(!dmCurrent())return false
        const selected=getNotificationSource(),latest=selected?.(accountScope)
        return active()&&latest?.accountTag===accountScope.tag&&latest?.generation===accountScope.generation&&latest.dm?.mode==='push'&&(latest.dm.catchUpKey??selected)===dmConnection
      }
      // A revision is local to one connection; a reconnect can reuse the same number.
      const needsRefresh=(lane)=>{
        const revision=refreshReceipt?.refresh?.[lane]
        if(!active()||!Number.isSafeInteger(revision)||revision<=0)return false
        const source=getNotificationSource()?.(accountScope)
        return source?.accountTag===accountScope.tag&&source?.generation===accountScope.generation&&source[lane]?.mode===(lane==='dm'?dmTransport:socialTransport)&&source.refresh?.[lane]===revision&&(!refreshReceipt.refreshKey||source.refreshKey===refreshReceipt.refreshKey)
      }
      const counterReason=(lane,mode,state)=>!state[lane].snapshot?'startup-baseline':needsRefresh(lane)?'push-notification':mode==='http'?
        (typeof (lane==='dm'?refreshReceipt?.confirmDmHttpBaseline:refreshReceipt?.confirmSocialHttpBaseline)==='function'?'reconnect-catchup':'http-fallback'):
        'reconnect-catchup'
      const needsCounter=(lane,mode)=>mode==='http'||mode==='push'&&(catchUp?.[lane]||needsRefresh(lane))
      const counterCurrent=(lane,mode,current)=>()=>{
        if(!current()||!needsCounter(lane,mode))return false
        if(mode==='push'&&catchUp?.[lane]&&!needsRefresh(lane)){
          const latest=getNotificationSource()?.(accountScope)
          // The next tick must persist the new connection's receipt first;
          // a queue recheck is not an acknowledgement or a ledger write.
          if(latest?.accountTag===accountScope.tag&&latest?.generation===accountScope.generation&&latest[lane]?.mode==='push'&&(latest.catchUpLanes?.[lane]===true||catchUp.keys[lane]&&latest[lane].catchUpKey===catchUp.keys[lane])&&latest[lane].snapshot)return false
        }
        return true
      }
      let state
      try{state=sentinelState.status()}catch(e){const message=String(e?.message||e).slice(0,120);if(sentinelStateError!==message){logger.error?.('B站通知哨兵账本不可用，已暂停自动读取：'+message);sentinelStateError=message}return}
      try{
        const dmMinutes=dmDiscoveryMinutes(cfg),socialMinutes=reconciliationMinutes(cfg.socialReconciliationMinutes)
        const t=now()
        const dmReconcile=enabled.dm&&(state.dm.snapshot||state.dm.bootstrapped)&&!state.dm.pending&&
          (!state.dm.bootstrapped||!state.dm.lastDetailAt||t-state.dm.lastDetailAt>=dmMinutes*MINUTE)
        const socialReconcile=['replies','mentions'].some(category=>
          enabled[category]&&(state.social.snapshot||state.social.bootstrapped[category])&&!state.social.pendingCategories.includes(category)&&
          (!state.social.bootstrapped[category]||!state.social.lastDetailAt[category]||t-state.social.lastDetailAt[category]>=socialMinutes*MINUTE))
        if(dmReconcile||socialReconcile){
          sentinelState.requestReconciliation({dmEnabled:enabled.dm,repliesEnabled:enabled.replies,mentionsEnabled:enabled.mentions,dmMinutes,socialMinutes})
          state=sentinelState.status()
        }
        sentinelStateError=''
      }catch(e){const message=String(e?.message||e).slice(0,100);if(sentinelStateError!==message){logger.error?.('通知一致性核对状态不可用，已暂停自动读取：'+message);sentinelStateError=message}return}

      // Keep the two counter probes apart so a cold start does not burst both APIs.
      if(needsCounter('dm',dmTransport)&&dueSentinel('dm',enabled.dm,state,budget,at,dmTransport)){
        const result=await readDmSentinel(policy,counterCurrent('dm',dmTransport,dmCurrent),dmTransport,counterReason('dm',dmTransport,state));if(result.value?.skipped!=='notification-source-changed')lastSentinelDispatchAt=now()
        if(result.recorded){
          if(catchUp&&sameAccount(catchUp.scope))catchUp.dm=false
          if(result.dmCount?.increased&&!result.dmCount.first&&dmTransport==='push'&&dmHintCurrent())notePushDmChange()
          refreshReceipt?.completeRefresh?.('dm')
          // Reuse the normal budgeted counter read only after durable ledger
          // commit, and only for the live receipt that requested this tick.
          // The next tick uses the new lane; old HTTP dispatch cannot read details.
          if(!outboundTest&&dmTransport==='http'&&active()&&currentEnabled().dm&&dmCurrent())refreshReceipt?.confirmDmHttpBaseline?.()
        }
      }
      if(!active())return
      const refreshedBudget=budgetStatus()
      state=sentinelState.status()
      if(!lastSentinelDispatchAt||now()-lastSentinelDispatchAt>=SENTINEL_STAGGER_MS){
        if(needsCounter('social',socialTransport)&&dueSentinel('social',enabled.replies||enabled.mentions,state,refreshedBudget,now(),socialTransport)){
          const result=await readSocialSentinel(policy,counterCurrent('social',socialTransport,socialCurrent),socialTransport,counterReason('social',socialTransport,state));if(result.value?.skipped!=='notification-source-changed')lastSentinelDispatchAt=now()
          if(result.recorded){
            if(catchUp&&sameAccount(catchUp.scope))catchUp.social=false
            if(result.socialBaselineComplete&&!outboundTest&&socialTransport==='http'&&active()&&(currentEnabled().replies||currentEnabled().mentions)&&socialCurrent())refreshReceipt?.confirmSocialHttpBaseline?.()
            if(result.socialBaselineComplete)refreshReceipt?.completeRefresh?.('social',{observedChange:result.socialObservedChange})
          }
        }
      }

      if(!active())return
      // A pause is not a completed scan. Persist a reconciliation obligation
      // before returning, even when counts have not changed or another device read them.
      if(!repliesAllowed()){
        sentinelState.deferDetails({dmEnabled:enabled.dm,repliesEnabled:enabled.replies,mentionsEnabled:enabled.mentions})
        return
      }
      const currentState=sentinelState.status()
      // A due DM full scan only follows a counter increase, one-time baseline,
      // or periodic reconciliation. Local Life continuation remains a
      // separate targeted path and never forces get_sessions.
      // In push mode prefer a bounded targeted read for a verified change,
      // never an idle timer. The durable unknown-contact discovery survives
      // even when this read finds a new message. If the full list is due,
      // at most one targeted read may precede it; another hint cannot starve it.
      const sharedDiscoveryPending=enabled.dm&&(currentState.dm.pending||cachedDiscovery()||fullDiscoveryGap())
      if(activeHint){
        const currentTargets=new Set(dm.activeFastUids?.({includeOwner:true})||[])
        for(const uid of activeHint.targets)if(!currentTargets.has(uid))activeHint.targets.delete(uid)
      }
      let eventDispatched=false
      if(activeHint?.targets.size&&currentState.dm.bootstrapped&&dmTransport==='push'&&enabled.dm&&cfg.dmActivePollEnabled!==false&&!budgetStatus().blocked&&
        (!networkBackoff||networkBackoff.check('dm').allowed)&&dmHintCurrent()&&typeof dm.nextFastUid==='function'&&
        !dm.hasDueContinuation?.()&&(!sharedDiscoveryPending||!discoveryDue(currentState,budgetStatus())||!activeHint.prioritySpent)){
        const batch=activeHint,uid=dm.nextFastUid({includeOwner:true,onlyUids:batch.targets,eventDriven:true})
        if(uid){
          fastLaneCheckedAt=now();batch.prioritySpent=true;eventDispatched=true
          const result=await execute(['dmFast'],()=>{
            if(getConfig().dmActivePollEnabled===false||budgetStatus().blocked||networkBackoff&&!networkBackoff.check('dm').allowed)return {skipped:'read-budget-deferred'}
            return withReadReason('push-notification',()=>dm.poll({fastUid:uid}))
          },{backoffKey:'dm',policy,sourceCurrent:dmHintCurrent})
          if(isSuccessful(result.value)&&!result.error)batch.targets.delete(uid)
          fastLaneReason=result.value?.skipped==='notification-source-changed'?'notification-source-changed':result.budgetDeferred?'read-budget-blocked':isSuccessful(result.value)&&!result.error?'push-event-checked':'push-event-deferred'
        }
      }
      if(!active())return
      const fullDmProcessed=eventDispatched?false:await processDmDetails(currentState,budgetStatus(),enabled,policy,dmCurrent)
      if(fullDmProcessed&&!sentinelState.status().dm.pending&&!fullDiscoveryGap())activeHint=null
      if(!active())return
      // A pending full discovery blocked by the durable list floor must not
      // silence already-known conversations. The due full scan still wins.
      const discoveryBlocksTargeted=sharedDiscoveryPending&&discoveryDue(currentState,budgetStatus())
      const ownerUid=dmTransport==='http'&&dmCurrent()&&!fullDmProcessed&&!discoveryBlocksTargeted&&enabled.dm&&cfg.dmOwnerPollEnabled===true&&currentState.dm.bootstrapped&&!budgetStatus().blocked&&
        (!networkBackoff||networkBackoff.check('dm').allowed)&&typeof dm.nextOwnerUid==='function'&&typeof dm.pollOwner==='function'?dm.nextOwnerUid():''
      let ownerDispatched=false
      if(ownerUid){
        ownerDispatched=true
        await execute(['dmOwner'],()=>withReadReason('owner-priority-check',()=>dm.pollOwner(ownerUid)),{backoffKey:'dm',policy,sourceCurrent:dmCurrent})
      }
      if(!active())return
      const fullDmDone=fullDmProcessed||discoveryBlocksTargeted||ownerDispatched||eventDispatched
      const currentBudget=budgetStatus()
      if(dmTransport==='http'&&dmCurrent()&&!fullDmDone&&enabled.dm&&!currentBudget.blocked&&
        (!networkBackoff||networkBackoff.check('dm').allowed)&&
        cfg.dmActivePollEnabled!==false&&typeof dm.nextFastUid==='function'){
        fastLaneCheckedAt=now();fastLaneReason='not-eligible'
        const active=dm.nextFastUid({includeOwner:false})
        if(active){const result=await execute(['dmFast'],()=>{if(getConfig().dmActivePollEnabled===false||budgetStatus().blocked||networkBackoff&&!networkBackoff.check('dm').allowed)return {skipped:'read-budget-deferred'};return withReadReason('active-session-check',()=>dm.poll({fastUid:active}))},{backoffKey:'dm',policy,sourceCurrent:dmCurrent});fastLaneReason=result.value?.skipped==='notification-source-changed'?'notification-source-changed':'fast-polled'}
        else fastLaneReason='no-eligible-active-session'
      }else if(!eventDispatched){
        fastLaneCheckedAt=now()
        fastLaneReason=!enabled.dm||cfg.dmActivePollEnabled===false?'disabled':currentBudget.blocked?'read-budget-blocked':
          networkBackoff&&!networkBackoff.check('dm').allowed?'network-backoff':fullDmDone?'regular-dm-processed':dmTransport==='push'?'waiting-push-change':'no-eligible-active-session'
      }
      if(active())await processSocialDetails(sentinelState.status(),budgetStatus(),enabled,policy,socialCurrent)
    }catch(e){logger.error?.('后台通知哨兵调度错误：'+String(e?.message||e))}
    finally{working=false}
  }
  function start(){if(work.isClosed()||!stopped)return;stopped=false;void tick();timer=setInterval(()=>{void tick()},SCHEDULE_TICK_MS);timer.unref?.()}
  function stop(){stopped=true;activeHint=null;clearInterval(timer);timer=undefined}
  function closeAndWait(){stop();return work.closeAndWait()}
  const nextAt=(key,enabled,current,budget)=>{
    if(!enabled||stopped)return null
    const back=key==='dm'?networkBackoff?.check('dm')?.nextAt:maxAt(networkBackoff?.check('replies')?.nextAt,networkBackoff?.check('mentions')?.nextAt)
    const due=key==='dm'?nextDmSentinelAt(current,budget):nextSocialSentinelAt(current,budget)
    return Math.max(due,Number(back)||0,Number(budget.retryAt)||0)
  }
  function status(){
    const cfg=getConfig(),current=now(),budget=budgetStatus(),state=(()=>{try{return sentinelState.status()}catch{return null}})()
    const policy=currentPolicy()
    const enabled=enabledFor(policy.mode==='autonomous-life'?cfg:{...cfg,masterEnabled:false}),back=networkStatus()
    // Never call the source here: status readers must not consume snapshots.
    // This is the last observed transport, not a live handshake or permission.
    let transport={dm:notificationSource?'unknown':'http',social:notificationSource?'unknown':'http',observedAt:0,adapterConfigured:Boolean(notificationSource)}
    if(!stopped&&lastTransport&&sameAccount(lastTransport.scope))transport={dm:lastTransport.dm,social:lastTransport.social,observedAt:lastTransport.at,adapterConfigured:lastTransport.adapterConfigured}
    // Current protection is authoritative even before the first tick. The
    // transport status callback is read-only and never consumes notification receipts.
    if(!stopped&&getNotificationTransportStatus){try{const live=getNotificationTransportStatus(captureAccount());if(live&&['http','push','blocked','unknown'].includes(live.dm)&&['http','push','blocked','unknown'].includes(live.social)){
      const observed=transport.observedAt&&transport.dm===live.dm&&transport.social===live.social&&transport.adapterConfigured===live.adapterConfigured;
      transport={dm:live.dm,social:live.social,adapterConfigured:live.adapterConfigured,observedAt:observed?transport.observedAt:0,...(live.recoveryPending?{recoveryPending:true}:{})}
      // A configured HTTP fallback is not a claim that a poll has already run.
      if(!observed)for(const lane of ['dm','social'])if(transport[lane]==='http')transport[lane]='unknown'
    }}catch{transport={dm:'unknown',social:'unknown',observedAt:0,adapterConfigured:true}}}
    const dmStatus=dm.status?.({includeOwner:transport.dm==='push'})||{},owner=dmStatus.ownerPriority||null,fast=dmStatus.fast||null
    const incrementalPending=enabled.dm&&dm.hasIncrementalDiscoverySnapshot?.()===true
    const discoveryGap=fullDiscoveryGap()
    const dmNext=state&&transport.dm==='http'?nextAt('dm',enabled.dm,state,budget):null
    const socialNext=state&&transport.social==='http'?nextAt('social',enabled.replies||enabled.mentions,state,budget):null
    const dmConfiguredMinutes=laneMinutes('dm',cfg),socialConfiguredMinutes=laneMinutes('social',cfg)
    const dmIntervalMinutes=Math.max(dmConfiguredMinutes,Number(budget.dmUnreadIntervalMinutes??budget.dmListIntervalMinutes)||0)
    const dmRow={enabled:enabled.dm,intervalMinutes:dmIntervalMinutes,configuredIntervalMinutes:dmConfiguredMinutes,...scopedRun('dmSentinel'),
      nextAt:dmNext,lastDetails:{...(scopedRun('dmSentinel').lastDetails||{}),pending:state?.dm.pending===true||discoveryGap,incrementalPending,deferredSince:state?.dm.deferredSince||0,
        bootstrapped:state?.dm.bootstrapped===true,lastDetailAt:state?.dm.lastDetailAt||0}}
    const socialBase={enabled:enabled.replies||enabled.mentions,intervalMinutes:socialConfiguredMinutes,configuredIntervalMinutes:socialConfiguredMinutes,...scopedRun('socialSentinel'),
      nextAt:socialNext,lastDetails:{...(scopedRun('socialSentinel').lastDetails||{}),pendingCategories:state?.social.pendingCategories||[],
        lastDetailAt:state?.social.lastDetailAt||{replies:0,mentions:0}}}
    const targetedActive=!stopped&&repliesAllowed()&&transport.dm==='http'&&enabled.dm
    const conversationActive=targetedActive||!stopped&&!outboundTest&&repliesAllowed()&&transport.dm==='push'&&enabled.dm&&state?.dm.bootstrapped===true
    const checks={
      dm:dmRow,
      dmDetails:{enabled:enabled.dm&&repliesAllowed(),...scopedRun('dm'),fullDiscoveryGap:discoveryGap},
      ...(typeof dm.readIncremental==='function'?{dmDelta:{enabled:enabled.dm&&repliesAllowed(),cursorReady:state?.dm.bootstrapped===true&&dm.hasIncrementalCursor?.()===true,...scopedRun('dmDelta')}}:{}),
      replies:{...socialBase,enabled:enabled.replies,lastDetails:{...socialBase.lastDetails,category:'replies'}},
      mentions:{...socialBase,enabled:enabled.mentions,lastDetails:{...socialBase.lastDetails,category:'mentions'}},
      dmFast:{enabled:conversationActive&&cfg.dmActivePollEnabled!==false,
        intervalSeconds:Math.max(10,Math.min(180,Number(fast?.nextIntervalSeconds)||Number(cfg.dmActivePollSeconds)||60)),
        baseIntervalSeconds:Math.max(10,Math.min(60,Number(cfg.dmActivePollSeconds)||60)),adaptive:transport.dm==='http'&&fast?.adaptive===true,eventDriven:transport.dm==='push',
        ...scopedRun('dmFast'),nextAt:null},
      dmOwner:{enabled:targetedActive&&cfg.dmOwnerPollEnabled===true,...scopedRun('dmOwner'),nextAt:targetedActive&&cfg.dmOwnerPollEnabled===true?owner?.nextAt||null:null},
      dmContinuation:{enabled:enabled.dm&&repliesAllowed(),...scopedRun('dmContinuation'),nextAt:null},
    }
    return {running:!stopped,expected:/^[a-f0-9]{16}$/.test(captureAccount().tag)&&Object.values(enabled).some(Boolean),working,repliesPaused:!repliesAllowed(),checkedAt:current,integrationMode:policy.mode,notificationTransport:transport,
      notificationCatchUp:!stopped&&catchUp&&sameAccount(catchUp.scope)?{dm:catchUp.dm,social:catchUp.social}:{dm:false,social:false},
      dmAdaptive:{sentinelIntervalMinutes:dmConfiguredMinutes,effectiveSentinelIntervalMinutes:dmIntervalMinutes,reconciliationMinutes:dmDiscoveryMinutes(cfg)},
      fastLane:{checkedAt:fastLaneCheckedAt,reason:fastLaneReason,pendingTargets:conversationActive&&transport.dm==='push'&&activeHint&&sameAccount(activeHint.scope)?activeHint.targets.size:0},activeDm:fast,ownerPriority:owner,
      sentinels:state?{private:{enabled:enabled.dm,intervalMinutes:dmIntervalMinutes,configuredIntervalMinutes:dmConfiguredMinutes,reconciliationMinutes:dmDiscoveryMinutes(cfg),lastCheckedAt:state.dm.lastCheckedAt,
        lastDetailAt:state.dm.lastDetailAt,pending:state.dm.pending||discoveryGap,...(discoveryGap?{fullDiscoveryGap:true}:{}),incrementalPending,deferredSince:state.dm.deferredSince||0,bootstrapped:state.dm.bootstrapped,
        unread:state.dm.snapshot?['followUnread','unfollowUnread','dustbinUnread'].reduce((n,k)=>n+(Number(state.dm.snapshot[k])||0),0):null,nextAt:dmNext},
        interaction:{enabled:enabled.replies||enabled.mentions,intervalMinutes:socialConfiguredMinutes,configuredIntervalMinutes:socialConfiguredMinutes,reconciliationMinutes:reconciliationMinutes(cfg.socialReconciliationMinutes),lastCheckedAt:state.social.lastCheckedAt,
          lastDetailAt:state.social.lastDetailAt,deferredSince:state.social.deferredSince,pendingCategories:state.social.pendingCategories,
          bootstrapped:state.social.bootstrapped,snapshot:state.social.snapshot,nextAt:socialNext},
        reconciliationMinutes:dmDiscoveryMinutes(cfg)}:null,
      readBudget:readBudget?budget:null,dmCursor:(outboundTest?outboundTest.dmReadState?.cursor:dmCursor)?.status?.()||null,
      networkBackoff:back,
      readAvailability:projectReadAvailability({budget,networkBackoff:back,running:!stopped,receiveModes:transport,
        enabled:{dm:enabled.dm,replies:enabled.replies,mentions:enabled.mentions},
        accountReady:/^[a-f0-9]{16}$/.test(String(getAccountTag()||'')),now:current}),
      checks}
  }
  const checkNow=async()=>{
    if(stopped)return {ok:false,error:'通知哨兵调度尚未启动',sentinels:status().sentinels}
    if(currentPolicy().mode!=='autonomous-life')return {ok:true,skipped:'session-integration-paused',sentinels:status().sentinels,checks:status().checks}
    if(!working)await tick()
    return {ok:true,skipped:working?'scheduler-busy':'',sentinels:status().sentinels,checks:status().checks}
  }
  const recoveryReadGate=()=>{
    try{if(getNotificationTransportStatus?.(captureAccount())?.dm==='blocked')return {allowed:false,retryAt:0,reason:'receive-protected'}
      const lane=networkBackoff?.check('dm'),budget=budgetStatus()
      return {allowed:(lane?lane.allowed===true:true)&&budget.blocked!==true,
        retryAt:maxAt(lane?.nextAt,budget.retryAt)}
    }catch{return {allowed:false,retryAt:0}}
  }
  const clearNetworkBackoff=({expected}={})=>networkBackoff?networkBackoff.clearNetwork(expected):{ok:false,reason:'unavailable'}
  return {start,stop,closeAndWait,tick,status,checkNow,recoveryReadGate,clearNetworkBackoff,recordVerifiedDmHint(scope){if(stopped||outboundTest||!sameAccount(scope)||!currentEnabled().dm)return false;sentinelState.recordNotificationHints({dm:true});return true}}
}
