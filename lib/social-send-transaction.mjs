/**
 * Phase 6i/6j: additional cross-process, per-source write barrier for LEGACY social sends.
 * It does not select a decision maker or replace a platform receipt. A write which
 * may have reached Bilibili retains its original reservation permanently.
 * A typed, current invocation comment quota denial before POST may release only its own reservation.
 * Explicit single-source DM review settles history, never reuses that key.
 * No raw account, UID, source key, conversation, draft or platform receipt is stored.
 */
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {lstatSync,mkdirSync,readdirSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync,rmSync,rmdirSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {outboundTestBlocked,outboundTestDenial} from './outbound-test-journal.mjs'
import {dmSendFailureFacts} from './dm-send-receipt.mjs'

const ACCOUNT=/^[a-f0-9]{16}$/
const CHANNELS=new Set(['dm','comment'])
const STATES=new Set(['prepared','attempted','confirmed','uncertain','reviewed-delivered','reviewed-not-sent'])
const REVIEW_STATES=new Set(['reviewed-delivered','reviewed-not-sent'])
const ROOT='social-send-transactions'
const sha=s=>createHash('sha256').update(s).digest('hex')
const scopeId=s=>sha('social-send-scope-v1\0'+s).slice(0,24)
const eventId=(s,c,k)=>sha('social-send-event-v1\0'+s+'\0'+c+'\0'+k)
function statOrNull(p){
  try{return lstatSync(p)}catch(e){if(e?.code==='ENOENT')return null;throw e}
}
function safeDir(p){
  const st=statOrNull(p)
  if(!st)return false
  if(!st.isDirectory()||st.isSymbolicLink())throw Error('unsafe transaction directory')
  return true
}
function safeFile(p){
  const st=statOrNull(p)
  if(!st)return false
  if(!st.isFile()||st.isSymbolicLink()||st.size>2048)throw Error('unsafe transaction record')
  return true
}
function syncDirectoryPath(path,syncDirectory){
  if(typeof syncDirectory!=='function')return
  if(process.platform==='win32'){syncDirectory(undefined);return}
  let fd
  try{fd=openSync(path,'r');syncDirectory(fd);closeSync(fd);fd=undefined}
  finally{if(fd!==undefined)closeSync(fd)}
}
function writeDurable(file,obj,{create=false,syncDirectory=fsyncSync}={}){
  const path=create?file:file+'.tmp-'+process.pid+'-'+Math.random().toString(16).slice(2)
  let fd
  try{
    fd=openSync(path,'wx',0o600)
    writeSync(fd,JSON.stringify(obj)+'\n')
    fsyncSync(fd)
  }finally{if(fd!==undefined)closeSync(fd)}
  if(!create)renameSync(path,file)
  try{syncDirectoryPath(dirname(file),syncDirectory)}catch{
    const error=new Error('social-transaction-durability-unknown')
    error.code='SOCIAL_TRANSACTION_DURABILITY_UNKNOWN'
    throw error
  }
}
const alive=pid=>{
  if(!Number.isSafeInteger(pid)||pid<=0)return true
  try{process.kill(pid,0);return true}catch(e){return e?.code!=='ESRCH'}
}
const safeKey=k=>typeof k==='string'&&k.length>=3&&k.length<=300&&!/[\u0000-\u001f]/.test(k)
// Advisory read of the original Python hard-quota ledger, BEFORE an opaque
// send reservation. The real atomic Python reserve is still mandatory. Older
// Node runtimes, unreadable statistics and concurrent changes fall through
// to that original authority; none of them are evidence of non-delivery.
const require=createRequire(import.meta.url)
function knownCommentQuotaDenial(dataDir,limit,at){
  if(!Number.isSafeInteger(limit)||limit<0)return null
  limit=Math.min(limit,1000) // existing Python quota clamp
  if(limit===0)return {ok:false,notAttempted:true,reason:'global-quota-exhausted',error:'公开评论已被每日硬上限禁用'}
  let db
  try{
    const path=join(dataDir,'public-comment-quota.sqlite3'),st=statOrNull(path)
    if(!st?.isFile()||st.isSymbolicLink())return null
    const date=new Date(at),day=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
    const {DatabaseSync}=require('node:sqlite')
    db=new DatabaseSync(path,{readOnly:true});db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=0')
    const used=db.prepare('SELECT COUNT(*) AS used FROM public_comment_attempt WHERE day=?').get(day)?.used
    if(Number.isSafeInteger(used)&&used>=limit)return {ok:false,notAttempted:true,reason:'global-quota-exhausted',error:`本日公开评论/回复已达到硬上限 ${limit}`}
  }catch{/* advisory only; retain the original Python gate */}
  finally{try{db?.close()}catch{}}
  return null
}

// Only trusted host adapters project this exact structured result from the
// shipped Python comment tool. Do not infer it from error text, blocked, or
// a missing receipt; older tools remain conservative.
export function commentQuotaNotSent(raw){
  return raw?.notAttempted===true&&raw?.platformAttempted===false&&
    raw?.reason==='comment-quota-not-reserved'&&raw?.no_retry!==true&&raw?.attempted!==true&&
    (raw?.ok===false||raw?.success===false)&&raw?.ok!==true&&raw?.success!==true&&
    !raw?.rpid&&!raw?.rpid_str&&!raw?.receiptId&&!raw?.receipt&&!raw?.data&&!raw?.sentRpid
    ?{ok:false,notAttempted:true,platformAttempted:false,reason:raw.reason,error:String(raw.error||'评论配额未占用，未发送').slice(0,200)}:null
}

export function createSocialSendTransaction({dataDir,getAccountTag,getAccountGeneration=()=>0,now=Date.now,canStart=()=>true,getCommentDailyLimit=()=>undefined,syncDirectory=process.platform==='win32'?null:fsyncSync}={}){
  if(typeof dataDir!=='string'||!dataDir||typeof getAccountTag!=='function')
    throw TypeError('social transaction requires a state directory and trusted account provider')
  const root=join(dataDir,ROOT)
  const account=()=>String(getAccountTag()||'')
  const validate=(channel,eventKey,expectedScope)=>{
    if(!CHANNELS.has(channel))return {ok:false,reason:'unsupported-social-channel'}
    if(!safeKey(eventKey))return {ok:false,reason:'missing-stable-social-source'}
    const scope=account()
    if(!ACCOUNT.test(scope))return {ok:false,reason:'account-scope-unavailable'}
    if(expectedScope!==undefined&&scope!==expectedScope)return {ok:false,reason:'account-changed'}
    return {ok:true,scope}
  }
  const paths=(s,c,k)=>{
    const id=eventId(s,c,k)
    const base=join(root,scopeId(s),c)
    const dir=join(base,id)
    return {id,base,dir,file:join(dir,'state.json')}
  }
  const ensure=(s,c)=>{
    const dirs=[dataDir,root,join(root,scopeId(s)),join(root,scopeId(s),c)]
    for(let i=0;i<dirs.length;i++){
      const dir=dirs[i],existed=safeDir(dir)
      if(!existed)mkdirSync(dir,{mode:0o700})
      // Re-sync even an already-visible directory: a previous attempt may
      // have created it but failed before its parent entry was durable.
      if(i>0||!existed)syncDirectoryPath(dirname(dir),syncDirectory)
    }
  }
  const parse=(file,id,channel)=>{
    if(!safeFile(file))return null
    const r=JSON.parse(readFileSync(file,'utf8'))
    if(r?.version!==1||r.id!==id||r.channel!==channel||!STATES.has(r.state)||
       !Number.isSafeInteger(r.at)||r.at<1||
       (r.state==='confirmed'&&!/^[a-f0-9]{64}$/.test(r.receiptHash||''))||
       (REVIEW_STATES.has(r.state)&&(channel!=='dm'||!Number.isSafeInteger(r.finishedAt)||r.finishedAt<r.at||!Number.isSafeInteger(r.reviewedAt)||r.reviewedAt<r.finishedAt||! /^[a-f0-9]{64}$/.test(r.reviewId||''))))throw Error('invalid transaction record')
    return r
  }
  // `send` is the EXISTING policy-gated platform adapter. This wrapper MUST
  // be called after the original permission checks and immediately before it.
  const execute=async({channel,eventKey,expectedScope,dmBody}={},send)=>{
    let admitted=false
    try{admitted=canStart()===true}catch{}
    if(!admitted)return {ok:false,notAttempted:true,reason:'session-integration-paused',error:'协作模式已暂停该自主发送，未调用平台'}
    const bound=validate(channel,eventKey,expectedScope)
    if(!bound.ok)return {ok:false,no_retry:true,reason:bound.reason,error:'社交发送事务身份或来源校验未通过：'+bound.reason}
    if(typeof send!=='function')return {ok:false,no_retry:true,reason:'no-platform-adapter'}
    // Development interlock: do not create a production reservation for a test.
    if(outboundTestBlocked(dataDir))return outboundTestDenial()
    const {scope}=bound,{id,base,dir,file}=paths(scope,channel,eventKey)
    const generation=getAccountGeneration()
    try{
      ensure(scope,channel)
      // Existing reservations take precedence over a new attempt's quota.
      // Do not relabel an earlier unknown/confirmed write as never attempted.
      if(channel==='comment'&&!statOrNull(dir)){
        let quota=null
        try{quota=knownCommentQuotaDenial(dataDir,getCommentDailyLimit(),now())}catch{}
        if(quota){
          if(account()!==scope)return {ok:false,no_retry:true,reason:'account-changed'}
          if(!statOrNull(dir))return quota
        }
      }
      try{mkdirSync(dir,{mode:0o700});syncDirectoryPath(base,syncDirectory)}
      catch(e){if(e?.code==='EEXIST')return {ok:false,no_retry:true,reason:'social-send-already-reserved',error:'该消息已有发送事务（已完成或结果待复核），禁止重复发送'};throw e}
    }catch{return {ok:false,no_retry:true,reason:'social-transaction-storage-unsafe',error:'发送事务存储不可用，停止发送'}}
    let state={version:1,id,channel,state:'prepared',at:now(),pid:process.pid,
      ...(channel==='dm'&&typeof dmBody==='string'&&dmBody.length>0&&dmBody.length<=450?
        {dmBodyHash:sha('dm-body-v1\0'+id+'\0'+dmBody)}:{})}
    try{
      // If this write is interrupted, the opaque directory remains a lock.
      writeDurable(file,state,{create:true,syncDirectory})
      if(account()!==scope)return {ok:false,no_retry:true,reason:'account-changed'}
      state={...state,state:'attempted',attemptAt:now()}
      writeDurable(file,state,{syncDirectory})
    }catch{return {ok:false,no_retry:true,reason:'social-transaction-preflight-incomplete',error:'发送前事务占位未能持久化，未调用平台'}}
    // Exceptions, timeouts and missing receipts are UNKNOWN. Only the exact
    // current typed pre-POST quota denial below is a release authority.
    try{
      const result=await send()
      const notSent=channel==='comment'?commentQuotaNotSent(result):null
      if(notSent&&account()===scope&&getAccountGeneration()===generation){
        // The directory is still exclusively reserved by this invocation.
        // If deletion is interrupted, the remaining directory is still a
        // barrier. Never remove an older or unrelated reservation.
        rmSync(file);rmdirSync(dir)
        return notSent
      }
      const receipt=channel==='dm'?String(result?.receiptId||''):String(result?.rpid||result?.rpid_str||'')
      const verified=channel==='dm'?receipt.length>0&&receipt.length<=160:
        /^\d{1,20}$/.test(receipt)&&receipt!=='0'
      if(result?.ok!==true||!verified){
        // Preserve only typed POST evidence. This does NOT prove non-delivery,
        // lift a previous reservation or change the existing replay protection.
        const e=result?.failureEvidence
        const failureEvidence=channel==='dm'&&e?.source==='dm-post'&&Number.isSafeInteger(e.platformCode)&&e.platformCode!==0
          ?{source:'dm-post',platformCode:e.platformCode,messagePresent:e.messagePresent===true}:null
        const failureDiagnostic=channel==='dm'&&result?.failureDiagnostic?dmSendFailureFacts(result.failureDiagnostic):null
        try{writeDurable(file,{...state,state:'uncertain',finishedAt:now(),...(failureEvidence?{failureEvidence}:{}),...(failureDiagnostic?{failureDiagnostic}:{})},{syncDirectory})}catch{}
        return {ok:false,no_retry:true,reason:'social-send-result-uncertain',error:'发送结果或平台回执不确定，禁止自动重试',...(failureEvidence?{failureEvidence}:{})}
      }
      // The receipt is hashed, NEVER recorded in plaintext, and is not itself
      // authorization to let Life Agent or another processor take ownership.
      writeDurable(file,{...state,state:'confirmed',receiptHash:sha('receipt\0'+receipt),finishedAt:now()},{syncDirectory})
      if(account()!==scope)return {ok:false,no_retry:true,reason:'account-changed-after-send',error:'发送后账号变化；已有平台回执，不可重发'}
      return result
    }catch{
      try{writeDurable(file,{...state,state:'uncertain',finishedAt:now()},{syncDirectory})}catch{}
      return {ok:false,no_retry:true,reason:'social-send-result-uncertain',error:'社交发送调用或回执持久化失败，结果待核实，禁止自动重试'}
    }
  }
  // Exact source receipt, for an authenticated management diagnosis only.
  // No path, key, UID, draft, receipt hash or raw error leaves this projection.
  const inspectEvent=({channel,eventKey,expectedScope}={})=>{
    const bound=validate(channel,eventKey,expectedScope)
    if(!bound.ok)return null
    try{
      const {id,base,dir,file}=paths(bound.scope,channel,eventKey)
      if(![dataDir,root,join(root,scopeId(bound.scope)),base,dir].every(safeDir))return null
      const row=parse(file,id,channel)
      if(!row||account()!==bound.scope)return null
      const evidence=row.failureEvidence
      const postCode=(row.state==='uncertain'||REVIEW_STATES.has(row.state))&&evidence?.source==='dm-post'&&Number.isSafeInteger(evidence.platformCode)&&evidence.platformCode!==0?evidence.platformCode:null
      return {state:row.state,at:row.at,...(Number.isSafeInteger(row.finishedAt)&&row.finishedAt>=row.at?{finishedAt:row.finishedAt}:{}),...(postCode!==null?{postCode}:{}),...(REVIEW_STATES.has(row.state)?{reviewedAt:row.reviewedAt,reviewId:row.reviewId}:{}),
        ...(Number.isSafeInteger(row.attemptAt)?{attemptAt:row.attemptAt}:{})}
    }catch{return null}
  }
  // Explicit owner settlement of an exact completed DM attempt, called only
  // under the existing account DM lock after fresh platform snapshot and human
  // confirmation. The old reservation is NEVER removed or reusable. A reviewed
  // delivery is not an invented SDK receipt. A verified failure authorizes no
  // sending here; a separate original Life reconsideration must be requested.
  const settleReviewedEvent=({channel,eventKey,expectedScope,expectedFinishedAt,resolution,platformMessageKey='',confirmed=false,platformText=''}={},automatic=false)=>{
    if(channel!=='dm'||(!automatic&&confirmed!==true)||!ACCOUNT.test(expectedScope||'')||!REVIEW_STATES.has(resolution))return {ok:false,reason:'explicit-dm-review-required'}
    const bound=validate(channel,eventKey,expectedScope)
    if(!bound.ok)return bound
    try{
      const {id,base,dir,file}=paths(bound.scope,channel,eventKey)
      if(![dataDir,root,join(root,scopeId(bound.scope)),base,dir].every(safeDir))return {ok:false,reason:'transaction-review-required'}
      const row=parse(file,id,channel)
      if(!row||!Number.isSafeInteger(expectedFinishedAt)||expectedFinishedAt!==row.finishedAt||row.finishedAt<row.at)
        return {ok:false,reason:'transaction-review-stale'}
      const e=row.failureEvidence
      if(resolution==='reviewed-not-sent'&&!(e?.source==='dm-post'&&Number.isSafeInteger(e.platformCode)&&e.platformCode!==0))
        return {ok:false,reason:'explicit-post-failure-required'}
      if(resolution==='reviewed-delivered'&&(!safeKey(platformMessageKey)||platformMessageKey==='0'))return {ok:false,reason:'platform-message-required'}
      // Automatically confirmed delivery requires the exact body fingerprint
      // of this real transport attempt. Historical timestamp-only candidates
      // remain owner-reviewable; never upgrade them to actual delivery.
      if(automatic&&resolution==='reviewed-delivered'&&
        (!/^[a-f0-9]{64}$/.test(row.dmBodyHash||'')||typeof platformText!=='string'||
        row.dmBodyHash!==sha('dm-body-v1\0'+id+'\0'+platformText)))return {ok:false,reason:'exact-dm-body-proof-required'}
      const reviewId=sha('manual-dm-review-v1\0'+id+'\0'+row.finishedAt+'\0'+resolution+'\0'+platformMessageKey)
      if(account()!==bound.scope)return {ok:false,reason:'account-changed'}
      if(row.state===resolution&&row.reviewId===reviewId)return {ok:true,state:resolution,reviewId,reviewedAt:row.reviewedAt}
      if(row.state!=='uncertain')return {ok:false,reason:'transaction-review-stale'}
      const reviewedAt=now();if(!Number.isSafeInteger(reviewedAt)||reviewedAt<row.finishedAt)return {ok:false,reason:'transaction-review-stale'}
      writeDurable(file,{...row,state:resolution,reviewId,reviewedAt},{syncDirectory})
      return {ok:true,state:resolution,reviewId,reviewedAt}
    }catch{return {ok:false,reason:'transaction-review-required'}}
  }
  const reviewEvent=args=>settleReviewedEvent(args,false)
  const reconcileDmEvent=args=>settleReviewedEvent(args,true)
  // Read-only aggregate. An unreadable directory is never auto removed.
  const inspect=()=>{
    const s=account()
    if(!ACCOUNT.test(s))return {ok:true,accountReady:false,mode:'legacy-write-guard',channels:{dm:{},comment:{}},lifeSocialEnabled:false}
    const channels={}
    try{
      safeDir(dataDir)
      if(safeDir(root))safeDir(join(root,scopeId(s)))
      for(const c of CHANNELS){
        const counts={confirmed:0,uncertain:0,incomplete:0,attempted:0}
        const dir=join(root,scopeId(s),c)
        if(safeDir(dir))for(const id of readdirSync(dir)){
          if(!/^[a-f0-9]{64}$/.test(id)){counts.incomplete++;continue}
          try{
            const entry=join(dir,id)
            if(!safeDir(entry)){counts.incomplete++;continue}
            const row=parse(join(entry,'state.json'),id,c),state=row?.state
            if(state==='confirmed')counts.confirmed++
            else if(state==='uncertain'){
              counts.uncertain++
              // Local diagnostic only. The SDK exception is not proof of POST or account-wide restriction.
              if(c==='dm'){
                const at=Number.isSafeInteger(row.finishedAt)&&row.finishedAt>=row.at?row.finishedAt:row.at
                const e=row.failureEvidence
                const post=e?.source==='dm-post'&&Number.isSafeInteger(e.platformCode)&&e.platformCode!==0
                const diagnostic=row.failureDiagnostic?dmSendFailureFacts(row.failureDiagnostic):null
                if((post||diagnostic)&&(!counts.latestFailure||at>=counts.latestFailure.at))counts.latestFailure={at,
                  ...(diagnostic?{diagnostic}:{}),...(post?{postCode:e.platformCode}:{})}
              }
            }
            else if(state==='reviewed-delivered')counts.reviewedDelivered=(counts.reviewedDelivered||0)+1
            else if(state==='reviewed-not-sent')counts.reviewedNotSent=(counts.reviewedNotSent||0)+1
            else if(state==='attempted')counts.attempted++
            else counts.incomplete++
          }catch{counts.incomplete++}
        }
        channels[c]=counts
      }
      return {ok:true,accountReady:true,mode:'legacy-write-guard',channels,lifeSocialEnabled:false}
    }catch{return {ok:false,reason:'social-transaction-storage-unsafe',lifeSocialEnabled:false}}
  }
  // No-attempt removal cannot resolve any attempted or uncertain platform send. A preparatory
  // record may only be removed after the original process has exited AND an
  // offline operator independently confirms the adapter was never entered.
  const reviewNoAttempt=({channel,eventKey,expectedScope,confirmation}={})=>{
    if(confirmation!=='我已停机核实此消息从未开始平台发送')return {ok:false,reason:'explicit-no-attempt-confirmation-required'}
    const bound=validate(channel,eventKey,expectedScope)
    if(!bound.ok)return bound
    try{
      const {id,dir,file}=paths(bound.scope,channel,eventKey)
      if(!safeDir(dir)||!safeFile(file))return {ok:false,reason:'transaction-incomplete-or-missing'}
      const row=parse(file,id,channel)
      if(row?.state!=='prepared')return {ok:false,reason:'platform-attempt-cannot-be-cleared'}
      if(alive(row.pid))return {ok:false,reason:'transaction-process-still-alive'}
      rmSync(file);rmdirSync(dir)
      return {ok:true,released:true,reason:'operator-verified-no-platform-attempt'}
    }catch{return {ok:false,reason:'transaction-review-required'}}
  }
  return {execute,inspect,inspectEvent,reviewEvent,reconcileDmEvent,reviewNoAttempt}
}
