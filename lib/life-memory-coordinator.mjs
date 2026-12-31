import {storageDataPath} from './storage-layout.mjs'
/** Crash-resilient, per-sink life-event journal. All records are derived public
 * life-event evidence, never raw DM transcripts. */
import {existsSync,lstatSync,mkdirSync,readFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {createHash} from 'node:crypto'
import {isSelectionOnlyWatch} from './watched.mjs'
import {recordInterestEvents} from './life-interests.mjs'
import {privateInsightSafe} from './life-private-policy.mjs'
import {prepareGeneralExperience,normalizeGeneralExperience,validEmotionImprint,mainSessionSettlementFingerprint} from './life-general-experience.mjs'
import {withDurableFileLockAsync,writeDurableCheckpoint,confirmDurableCheckpoint} from './durable-file-lock.mjs'
import {isEpisodicStorageBusy} from './episodic-sqlite-migration.mjs'
import {memoryDomainFor} from './life-autonomy-contract.mjs'
const rel='life-memory/event-outbox.json'
const OUTBOX_MAX_BYTES=2*1024*1024
const hash=v=>createHash('sha256').update(v).digest('hex').slice(0,32)
export const eventBatchId=(events,reflect)=>hash(events.map(e=>e.kind+':'+e.key).join('|')+'|'+Boolean(reflect))
const jsonPath=dir=>storageDataPath(dir,...rel.split('/'))
const failureStages={episode:'经历库写入失败',candidate:'反思候选写入失败',interest:'兴趣投影失败',settlement:'人生经历结算失败'}
export const safeLifeOutboxDiagnostic=value=>value?(Object.values(failureStages).includes(value)?value:'人生经历投影待补偿'):''
const blank=()=>({schema:1,pending:[],complete:[],lastError:'',updatedAt:0})
const serializedBytes=value=>Buffer.byteLength(JSON.stringify(value,null,2)+'\n','utf8')
const maxNextCheckpointBytes=data=>Math.max(...['',...Object.values(failureStages)].map(lastError=>serializedBytes({...data,lastError,updatedAt:Number.MAX_SAFE_INTEGER})))
function load(file){let st;try{st=lstatSync(file)}catch(e){if(e.code==='ENOENT')return blank();throw e}if(!st.isFile()||st.isSymbolicLink()||st.size>OUTBOX_MAX_BYTES)throw Error('人生经历协调日志不安全');const v=JSON.parse(readFileSync(file,'utf8'));if(v.schema!==1||!Array.isArray(v.pending)||!Array.isArray(v.complete)||v.pending.length>500)throw Error('人生经历协调日志格式无效');v.lastError=safeLifeOutboxDiagnostic(v.lastError);return v}
export function assertLifeOutboxReadable(dir){load(jsonPath(dir))}
function save(file,v,{ensureStageCapacity=false}={}){
 const text=JSON.stringify(v,null,2)+'\n',bytes=Buffer.byteLength(text,'utf8')
 const required=ensureStageCapacity?maxNextCheckpointBytes(v):bytes
 if(Math.max(bytes,required)>OUTBOX_MAX_BYTES){const error=Error('人生经历协调日志容量不足，保留原件');error.code='OUTBOX_FULL';throw error}
 mkdirSync(dirname(file),{recursive:true,mode:0o700})
 if(existsSync(file)){const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink())throw Error('拒绝写入不安全的人生经历协调日志')}
 writeDurableCheckpoint(file,text)
}
export function createLifeMemoryCoordinator({dataDir,memoryGateway,lifeReflection,getAccountTag=()=>'',getAccountEpoch=()=>0,logger=console,now=Date.now}={}){
  if(!dataDir||!memoryGateway||!lifeReflection)throw TypeError('缺少人生记忆协调器依赖')
  const file=jsonPath(dataDir);let timer=null,busy=false,periodicInFlight=false,chain=Promise.resolve()
  const scopeTag=()=>{try{const tag=getAccountTag();return /^[a-f0-9]{16}$/.test(String(tag||''))?tag:''}catch{return ''}}
  const scopeEpoch=()=>{try{const epoch=getAccountEpoch();return Number.isSafeInteger(epoch)&&epoch>=0?epoch:null}catch{return null}}
  const serialize=task=>{const step=chain.then(task,task);chain=step.catch(()=>{});return step}
  const withOutboxLock=fn=>{mkdirSync(dirname(file),{recursive:true,mode:0o700});return withDurableFileLockAsync(file+'.lock',fn,{now,staleMs:5000,waitMs:15000})}
  async function flushImpl(admission=null){if(busy)return {ok:false,busy:true,pending:load(file).pending.length};busy=true;let completed=0,detailWrite=null,storageBusy=false
    try{return await withOutboxLock(async()=>{
      const data=load(file);for(const row of [...data.pending]){
        let stage='episode'
        try{
          // Pending legacy selection-only events must not become new memories on replay.
          const events=row.events.filter(e=>!isSelectionOnlyWatch(e))
          if(!row.episode){
            // The queued account is captured at admission, not guessed from the
            // current account during replay after a restart/account switch.
            const trustedScope=/^[a-f0-9]{16}$/.test(String(row.accountTag||''))?row.accountTag:''
            const scopedEvents=events.map(event=>event.kind==='experience'||event.accountTag||!trustedScope?event:{...event,accountTag:trustedScope})
            if(scopedEvents.some(e=>e.kind==='experience'&&(!normalizeGeneralExperience(e)||e.accountTag!==trustedScope)||e.kind==='private-social'&&!validEmotionImprint(e.emotionImprint)))throw Error('经历库写入失败')
            const r=scopedEvents.length?memoryGateway.recordEvents(scopedEvents,admission?.id===row.id?{detailAdmission:admission.detailAdmission}:undefined):null;if(admission?.id===row.id)detailWrite=r?.detailWrite||null;if(r?.ok===false)throw Error('经历库写入失败');row.episode=true;save(file,data)
          }
          stage='candidate';if(row.reflect&&!row.candidate){const candidates=events.filter(e=>e.kind!=='experience');const r=candidates.length?lifeReflection.addEvents(candidates,{accountTag:row.accountTag||''}):null;if(r?.ok===false)throw Error('反思候选写入失败');row.candidate=true;save(file,data)}
          stage='interest';if(!row.interest){const interests=events.filter(e=>e.kind!=='private-social'&&e.kind!=='experience');if(interests.length)recordInterestEvents(dataDir,interests,now(),{accountTag:row.accountTag||''});row.interest=true;save(file,data)}
          stage='settlement';data.pending=data.pending.filter(x=>x.id!==row.id);data.complete.push(row.id);data.complete=data.complete.slice(-20000);if(!data.pending.length)data.lastError='';data.updatedAt=now();save(file,data);completed++
        }catch(err){data.lastError=failureStages[stage];data.updatedAt=now();save(file,data);logger.warn?.('人生经历投影待补偿：'+data.lastError)
          // The same busy authority serves the entire queue. Leave all pending
          // work intact and let the existing next flush retry, instead of
          // hammering a locked DB for every row in this pass.
          if(stage==='episode'&&isEpisodicStorageBusy(err)){storageBusy=true;break}
        }
      }
      try{if(!storageBusy)memoryGateway.recoverPendingVisualDetails?.()}catch{logger.warn?.('深层记忆恢复暂不可用')}
      return {ok:!data.pending.length,pending:data.pending.length,completed,lastError:data.lastError,...(admission?{detailWrite:detailWrite||{ok:false,reason:'no-admitted-detail'}}:{})}
    })}catch(error){if(error?.code==='LEDGER_BUSY')return {ok:false,busy:true,pending:load(file).pending.length};throw error}
    finally{busy=false}}
  async function recordEventsImpl(events=[],{reflect=true,detailAdmission=null,isCurrent=null}={},admittedAccount=''){if(!Array.isArray(events)||!events.length)return {ok:true,skipped:'empty'}
    const fresh=events.filter(x=>x?.visualObservationState!=='cached'&&!isSelectionOnlyWatch(x))
    if(!fresh.length)return {ok:true,skipped:events.some(isSelectionOnlyWatch)?'selection-only':'cached-visual',admitted:false}
    // Validate and project the new private event before any durable admission.
    if(fresh.some(e=>e?.kind==='experience'&&(!normalizeGeneralExperience(e)||e.accountTag!==admittedAccount)||e?.kind==='private-social'&&!validEmotionImprint(e.emotionImprint)))return {ok:false,reason:'invalid-events'}
    const valid=fresh.filter(x=>x&&typeof x.kind==='string'&&memoryDomainFor(x)!=='unknown'&&typeof x.key==='string'&&x.key.length<=240&&
      (x.kind!=='private-social'||(x.privacyReviewed===true&&x.sensitivity==='low'&&privateInsightSafe(x.text)&&
        /^private:(?:owner-session|owner-dm|friend-dm):[a-f0-9]{20}$/.test(x.key)))).map(e=>e.kind==='experience'?normalizeGeneralExperience(e):e)
    if(!valid.length)return {ok:false,reason:'invalid-events'}
    const id=eventBatchId(valid,reflect)
    let admission
    try{admission=await withOutboxLock(()=>{
      if(isCurrent&&!isCurrent())return {rejected:true}
      const data=load(file)
      if(data.complete.includes(id)){try{confirmDurableCheckpoint(file)}catch(error){throw Error('已接纳批次持久性待核验',{cause:error})}return {duplicate:true,pending:data.pending.length}}
      if(!data.pending.some(x=>x.id===id)){
        if(data.pending.length>=500)throw Error('人生事件待补偿队列已满')
        data.pending.push({id,events:valid,reflect:!!reflect,accountTag:admittedAccount,episode:false,candidate:false,interest:false});data.updatedAt=now();save(file,data,{ensureStageCapacity:true})
      }else try{confirmDurableCheckpoint(file)}catch(error){throw Error('已接纳批次持久性待核验',{cause:error})}
      return {duplicate:false,pending:data.pending.length}
    })}catch(error){if(error?.code==='LEDGER_BUSY')return {ok:false,reason:'outbox-busy',retryable:true};if(error?.code==='OUTBOX_FULL')return {ok:false,reason:'outbox-full',notWritten:true};throw error}
    // This exact batch either already completed or was durably queued under
    // the admission lock. Queue-wide pending/ok alone cannot prove admission.
    if(admission.rejected)return {ok:false,reason:'source-changed',admitted:false}
    if(admission.duplicate)return {ok:true,duplicate:true,pending:admission.pending,admitted:true}
    const result=await flushImpl(detailAdmission?{id,detailAdmission}:null)
    return {...result,admitted:true}
  }
  const flush=()=>serialize(flushImpl)
  const recordEvents=(events=[],opts={})=>{const admittedAccount=scopeTag();return serialize(()=>recordEventsImpl(events,opts,admittedAccount))}
  // Re-read the exact reviewed event under the existing outbox lock. A queue
  // id alone is not evidence of this summary/source being pending, and a
  // completed id alone is not evidence of a still-retained memory.
  const inspectExperienceImpl=async(event,receiptCurrent)=>{
    if(!receiptCurrent()||typeof memoryGateway.inspectGeneralExperience!=='function')return null
    try{return await withOutboxLock(()=>{
      if(!receiptCurrent())return null
      const id=eventBatchId([event],false)
      const data=load(file)
      const queued=data.pending.some(row=>{
        if(row?.id!==id||row.accountTag!==event.accountTag||row.reflect!==false||!Array.isArray(row.events)||row.events.length!==1)return false
        const pending=normalizeGeneralExperience(row.events[0])
        return pending?.key===event.key&&pending.accountTag===event.accountTag&&pending.memoryKind===event.memoryKind&&
          pending.sourceIdentity===event.sourceIdentity&&pending.text===event.text&&JSON.stringify(pending.tags||[])===JSON.stringify(event.tags||[])
      })
      // Visibility after rename is not durable evidence: a prior writer may
      // have failed its directory flush. Reconfirm under the same lock.
      if(queued)confirmDurableCheckpoint(file)
      const episode=memoryGateway.inspectGeneralExperience(event)
      return receiptCurrent()?{episode,queued}:null
    })}catch{return null}
  }
  const inspectExperienceReceipt=input=>{
    const accountTag=scopeTag(),epoch=scopeEpoch(),event=normalizeGeneralExperience(input)
    if(!event||event.accountTag!==accountTag)return Promise.resolve(null)
    return serialize(()=>inspectExperienceImpl(event,()=>epoch!==null&&scopeTag()===accountTag&&scopeEpoch()===epoch))
  }
  // Internal service boundary only. Actual authorized Session/tool producers
  // migrate in dev.7/8; generic reports are not public reflection/interest evidence.
  const recordExperience=(input,isCurrent=null)=>{
    const accountTag=scopeTag(),epoch=scopeEpoch(),event=prepareGeneralExperience({...input,accountTag,at:input?.at??now()})
    if(!event)return Promise.resolve({ok:false,reason:'invalid-events',notWritten:true})
    // Reuse the Host account generation for asynchronous delivery. An already
    // admitted event still settles under its original scope; A→B→A cannot
    // turn the earlier operation into a receipt for the new generation.
    const receiptCurrent=()=>epoch!==null&&scopeTag()===accountTag&&scopeEpoch()===epoch
    return serialize(async()=>{
      const result=await recordEventsImpl([event],{reflect:false,isCurrent:isCurrent?()=>receiptCurrent()&&isCurrent():null},accountTag)
      // `ok` is the existing queue-level settlement status, not proof of this
      // specific summary surviving in the fading store. Observe only this key
      // and its own queued row, without storing another receipt or body.
      if(result?.admitted===false||!receiptCurrent())return {...result,experienceReceipt:null}
      const experienceReceipt=await inspectExperienceImpl(event,receiptCurrent)
      const output={...result,experienceReceipt}
      // In-process exact readback for an already admitted proposal; never
      // serialize it, persist another copy, or grant another write attempt.
      if(experienceReceipt?.queued&&isCurrent){
        Object.defineProperty(output,'recheckExperienceReceipt',{value:()=>serialize(()=>inspectExperienceImpl(event,()=>receiptCurrent()&&isCurrent()))})
        const fingerprint=mainSessionSettlementFingerprint(event)
        if(fingerprint)Object.defineProperty(output,'settlementFingerprint',{value:fingerprint})
      }
      return output
    })
  }
  // Recovery-only discovery for the narrow crash window where a main-Session
  // writer durably queued an experience but the separate replay ledger did not
  // yet persist its fingerprint. Return opaque source/fingerprint pairs only;
  // never expose the queued summary or use queue presence as a memory receipt.
  const discoverPendingMainSessionSettlementReceipts=({accountTag,sourceIdentities}={})=>{
    const current=scopeTag(),epoch=scopeEpoch(),wanted=new Set(Array.isArray(sourceIdentities)?sourceIdentities.filter(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)):[])
    if(!wanted.size||typeof accountTag!=='string'||accountTag!==current||epoch===null)return Promise.resolve([])
    const currentScope=()=>scopeTag()===accountTag&&scopeEpoch()===epoch
    return serialize(()=>withOutboxLock(()=>{
      if(!currentScope())return []
      const data=load(file),found=new Map()
      for(const row of data.pending){
        // Only the existing single-event, non-reflecting writer can prove
        // admission of a particular owner Session source.
        if(row?.accountTag!==accountTag||row.reflect!==false||!Array.isArray(row.events)||row.events.length!==1)continue
        const event=normalizeGeneralExperience(row.events[0])
        if(!event||event.accountTag!==accountTag||!wanted.has(event.sourceIdentity)||row.id!==eventBatchId([event],false))continue
        const fingerprint=mainSessionSettlementFingerprint(event)
        if(fingerprint)found.set(event.sourceIdentity+'|'+fingerprint,{sourceIdentity:event.sourceIdentity,fingerprint})
      }
      if(found.size)confirmDurableCheckpoint(file)
      return currentScope()?[...found.values()]:[]
    })).catch(error=>{if(!currentScope())return [];throw Error('人生经历回执待核验',{cause:error})})
  }
  // The private buffer supplies only the original opaque batch identity.
  const confirmPrivateBatch=({accountTag,id,isCurrent}={})=>{
    const epoch=scopeEpoch(),current=()=>epoch!==null&&scopeEpoch()===epoch&&scopeTag()===accountTag&&isCurrent?.()===true
    if(!/^[a-f0-9]{16}$/.test(accountTag||'')||!/^[a-f0-9]{32}$/.test(id||'')||!current())return Promise.resolve(false)
    return serialize(()=>withOutboxLock(()=>{
      if(!current())return false
      const data=load(file)
      const found=data.complete.includes(id)||data.pending.some(r=>r.id===id&&r.accountTag===accountTag&&r.reflect===true&&r.events?.length>0&&r.events.every(e=>e.kind==='private-social'&&e.accountTag===accountTag)&&eventBatchId(r.events,true)===id)
      if(found)confirmDurableCheckpoint(file)
      return found&&current()
    }))
  }
  const status=()=>{
    const v=load(file),pendingStages={episodeUnconfirmed:0,projectionPending:0,checkpointPending:0,unknown:0}
    // These are durable outbox checkpoints, not per-turn memory receipts.
    // A failed checkpoint may follow an already committed sink. Never claim
    // that a false/missing episode flag proves the underlying write failed.
    for(const row of v.pending){
      if(!row||typeof row!=='object'||Array.isArray(row)||['episode','candidate','interest','reflect'].some(k=>row[k]!==undefined&&typeof row[k]!=='boolean')||row.episode!==true&&(row.candidate===true||row.interest===true)||row.interest===true&&row.reflect===true&&row.candidate!==true){pendingStages.unknown++;continue}
      if(row.episode!==true)pendingStages.episodeUnconfirmed++
      else if(row.reflect===true&&row.candidate!==true||row.interest!==true)pendingStages.projectionPending++
      else pendingStages.checkpointPending++
    }
    return {ok:true,pending:v.pending.length,completed:v.complete.length,lastError:v.lastError,updatedAt:v.updatedAt,pendingStages}
  }
  // Periodic maintenance has at most one queued/running attempt. Manual flush
  // remains explicit; an overdue tick never unlocks or cancels a live writer.
  const tick=()=>{if(periodicInFlight)return;periodicInFlight=true;void flush().catch(()=>logger.warn?.('人生经历补偿暂不可用')).finally(()=>{periodicInFlight=false})}
  const start=()=>{if(timer)return;tick();timer=setInterval(tick,60000);timer.unref?.()}
  const stop=()=>{if(timer)clearInterval(timer);timer=null}
  // A snapshot of the serialized tail after stopping periodic admission.
  // Already admitted upstream work can still submit a verified receipt later.
  const stopAndWaitCurrent=()=>{stop();return chain.then(()=>true)}
  return {recordEvents,confirmPrivateBatch,recordExperience,inspectExperienceReceipt,discoverPendingMainSessionSettlementReceipts,flush,status,start,stop,stopAndWaitCurrent,file}
}
