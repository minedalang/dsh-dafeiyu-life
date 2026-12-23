/** Live DSH event provenance and exact completed-turn text projection.
 * No transcript persistence, semantic decision, tool execution or compaction
 * settlement. Optional bounded history recovery uses durable replay fences.
 * The DSH Session remains the authoritative source of message content. */
import {createHash} from 'node:crypto'
import {PRIVATE_CONVERSATION_MAX_SEGMENTS,PRIVATE_CONVERSATION_MAX_CHARS,PRIVATE_CONVERSATION_MAX_MESSAGE_CHARS} from './private-conversation-limits.mjs'
import {recoveryPolicyKey,recoveryScope,readMainSessionRecovery,sourceTextDigest,sourceAttachmentDigest,isMainSessionTechnicalContext,messageText,newOwnerExpression,ownerExpressionEvent,applyOwnerExpressionEvent,ownerExpressionProof,ownerProcessingProofs} from './main-session-recovery.mjs'
import {mainSessionSourceIdentity} from './life-general-experience.mjs'

const idOf=value=>typeof value==='string'?value.trim().replace(/^session-/,''):''
const nonempty=value=>typeof value==='string'&&value.length>0
const seqOf=value=>Number.isSafeInteger(value)&&value>=0
const idDigest=id=>createHash('sha256').update(id).digest('hex')
const digestOf=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
// References contain neither message content nor raw model-provided message IDs.
// Reuse the existing private-conversation capacity and exact source range.
export const validOwnerExpressionRefs=(refs,from,through)=>Array.isArray(refs)&&refs.length>0&&refs.length<=PRIVATE_CONVERSATION_MAX_SEGMENTS&&
 seqOf(from)&&seqOf(through)&&through>from&&refs.every((r,i)=>seqOf(r?.seq)&&r.seq>from&&r.seq<through&&(!i||r.seq>refs[i-1].seq)&&digestOf(r.idDigest)&&digestOf(r.textDigest))&&
 new Set(refs.map(r=>r.idDigest)).size===refs.length
const retryableLedger=error=>['LEDGER_BUSY','HISTORY_LEDGER_IO_RETRY'].includes(error?.code)
const fresh=()=>({phase:'waiting',coverage:'live-only',settlement:'not-implemented',fromSeq:null,throughSeq:null,gapDetected:false,receivedEvents:0,invalidEventEnvelopes:0,sequenceGaps:0,observerErrors:0,unverifiedUserMessages:0,unverifiedAssistantMessages:0,users:0,assistantMessages:0,interruptedMessages:0,toolResults:0,toolErrors:0,completedTurns:0,otherEndedTurns:0,pendingCompletedTurns:0,suspendedCompletedTurns:0,resumedCompletedTurns:0,droppedCompletedTurns:0,admittedCompletedTurns:0,noMemoryCompletedTurns:0,unsettledCompletedTurns:0})

// getPolicy is the existing effective automatic-memory/account admission.
// No account or Session identity is inferred from any event's message text.
export function createMainSessionSource({getPolicy,getAgent,getEventContext=null,onSource,onOwnerExpression,recovery=null,readHistoryPage=null,confirmQueuedReceipts=null,discoverQueuedReceipts=null}={}){
 let closed=false,bound=null,suspended=null,unsupported=null,view=fresh()
 const attempted=new WeakSet(),individualRetry=new WeakSet()
 const target=(refreshConfig=true)=>{
  try{
   const p=getPolicy({refreshConfig}),id=idOf(p?.id)
   if(p?.preserveRecovery===true)return {phase:'paused',preserveRecovery:true}
   const recoverablePause=p?.allowed!==true&&p?.pausedByMaster===true
   if(p?.allowed!==true&&!recoverablePause)return {phase:'paused',revoked:true}
   if(!id)return {phase:'unbound',revoked:true}
   const policyKey=recoveryPolicyKey({...p,id})
   const agent=getAgent(),session=agent?.session
   if(!agent||!session||idOf(session.id)!==id)return {phase:'offline',policyKey}
   const eventContext=getEventContext?.()??agent.ctx
   if(!seqOf(session.seq)||typeof eventContext?.on!=='function'||!seqOf(p.revision)||!seqOf(p.epoch)||typeof p.accountTag!=='string')return {phase:'unavailable'}
   return {phase:recoverablePause?'paused':'observing',recoverablePause,id,agent,session,eventContext,revision:p.revision,epoch:p.epoch,accountTag:p.accountTag,characterId:p.characterId,policyKey}
  }catch{return {phase:'unavailable'}}
 }
 const sameScope=(a,b)=>Boolean(a&&a.id===b.id&&a.agent===b.agent&&a.session===b.session&&a.revision===b.revision&&a.epoch===b.epoch&&a.accountTag===b.accountTag&&a.characterId===b.characterId&&(!a.recoveryKey||recoveryScope(b)?.scope===a.recoveryKey.scope))
 const same=(a,b)=>b.phase==='observing'&&sameScope(a,b)&&a.eventContext===b.eventContext
 const disconnect=phase=>{
  const prior=bound;bound=null
  prior?.historyAbort?.abort();prior?.calls.clear();prior?.latest.clear()
  if(prior){prior.current=null;prior.completed=null;prior.pending.length=0}
  try{prior?.off?.()}catch{}
  view={...fresh(),phase}
 }
 // Pause keeps only verified references not marked as attempted in memory.
 // The old binding and its in-flight handles are revoked, not reactivated.
 const invalidateRecovery=p=>{
  if(!recovery||p.preserveRecovery||p.phase==='observing')return
  try{recovery.invalidate(p.revoked?null:p.policyKey||null)}catch{/* unreadable ledger never grants replay */}
 }
 const pauseOrDisconnect=p=>{
  invalidateRecovery(p)
  if(p.recoverablePause&&sameScope(bound,p)&&p.session.seq>=bound.next){
   const pending=bound.pending.filter(turn=>!attempted.has(turn))
   suspended={id:bound.id,agent:bound.agent,session:bound.session,revision:bound.revision,epoch:bound.epoch,accountTag:bound.accountTag,characterId:bound.characterId,recoveryKey:bound.recoveryKey,recoveryBindAt:bound.recoveryBindAt,next:bound.next,pending,gapDetected:view.gapDetected||bound.turn!==null,dropped:view.droppedCompletedTurns+bound.pending.length-pending.length}
  }else if(!(p.recoverablePause&&sameScope(suspended,p)&&p.session.seq>=suspended.next))suspended=null
  disconnect(p.phase==='observing'?'waiting':p.phase)
  if(suspended){view.suspendedCompletedTurns=suspended.pending.length;view.droppedCompletedTurns=suspended.dropped;view.gapDetected=suspended.gapDetected||p.session.seq!==suspended.next}
 }
 const loseTurn=b=>{b.turn=null;b.step=null;b.calls.clear();b.current=null}
 const loseCoverage=b=>{b.covered=false;b.historyNeeded=true;b.latest.clear();b.recoveredOwnerSources=[];b.completed=null;view.droppedCompletedTurns+=b.pending.length;b.pending.length=0;view.pendingCompletedTurns=0;loseTurn(b)}
 const receive=(b,session,event)=>{
  if(closed||bound!==b||session!==b.session)return
  // Event observation uses the already effective configuration. Live scope,
  // identity and sequence checks still run; maintenance and actual memory
  // reads/settlement retain their fresh policy checks.
  const p=target(false)
  if(!same(b,p)){pauseOrDisconnect(p);return}
  view.receivedEvents++
  if(!seqOf(event?.seq)||!seqOf(event.time)||event.seq>=session.seq){view.invalidEventEnvelopes++;view.gapDetected=true;loseCoverage(b);return}
  // A replayed callback never advances progress, and a missing event cannot
  // silently bridge an incomplete turn. This is observation, not settlement.
  if(event.seq<b.next)return
  if(event.seq!==b.next){view.sequenceGaps++;view.gapDetected=true;loseCoverage(b)}
  b.next=event.seq+1;view.throughSeq=event.seq
  // A host replacement changes the surface independently of pending turn identity.
  if(event.surfaceOp?.op==='replace'){b.surfaceRevision++;if(b.current?.expression)b.current.expression.invalid=b.current.expression.processingInvalid=true}
  const d=event.data
  if(event.type==='turn/start'){
   loseTurn(b);if(seqOf(d?.turn)){b.turn=d.turn;b.current={fromSeq:event.seq,sources:[],expression:newOwnerExpression()}};return
  }
  if(b.turn===null)return
  if(event.type==='turn/end'&&d?.turn===b.turn){
   if(d.reason?.kind==='completed'){
    view.completedTurns++
    // A host-appended model message is expression evidence, not a delivery
    // receipt or an owner exchange. Only this live contiguous turn is used.
    const proof=ownerExpressionProof(b.current?.expression)
    const proofs=proof?[proof]:ownerProcessingProofs(b.current?.expression)
    if(proofs.length&&onOwnerExpression)try{
     // This exceptional completed notification can persist a receipt. Do not
     // let an observation snapshot authorize that write.
     const live=target()
     if(!same(b,live)){pauseOrDisconnect(live);return}
     for(const proof of proofs)onOwnerExpression?.({session:b.session,sessionId:b.id,accountTag:b.accountTag,epoch:b.epoch,revision:b.revision,characterId:b.characterId,
      ...proof,turn:b.turn,fromSeq:b.current.fromSeq,throughSeq:event.seq,observedAt:event.time})
    }catch{/* independent diagnostic; never block the original turn consumer */}
    if(b.current&&(!b.current.invalid&&b.current.sources.length||b.recoveryKey)){
     const completed=Object.freeze({fromSeq:b.current.fromSeq,throughSeq:event.seq,turn:b.turn,sources:Object.freeze(b.current.invalid?[]:b.current.sources)})
     // Keep a source-less completed range in the existing bounded queue so
     // the original no-conversation path records unknown before closing it.
     // It is not a readable completed conversation or a new memory candidate.
     b.completed=completed.sources.length?completed:null
     // Retain only references, never the conversation payload. Keep admitted
     // pending turns in order, including the one already being extracted.
     // Overflow is observation loss, not a completed memory settlement.
     if(b.pending.length<PRIVATE_CONVERSATION_MAX_SEGMENTS)b.pending.push(completed)
     else {view.droppedCompletedTurns++;b.covered=false;b.historyNeeded=true}
     view.pendingCompletedTurns=b.pending.length
    }else b.completed=null
   }else view.otherEndedTurns++
   loseTurn(b);return
  }
  if(event.type==='step/start'&&d?.turn===b.turn&&seqOf(d.step)){b.step=d.step;b.calls.clear();return}
  if(event.type==='step/end'&&d?.turn===b.turn&&d.step===b.step){b.step=null;b.calls.clear();return}
  const emit=(kind,message,extra={})=>{
   // Internal references carry only host identifiers. Never retain payload,
   // arguments, reasoning, attachment data, or tool-private metadata.
   const attachmentDigest=b.recoveryKey?sourceAttachmentDigest(message):undefined
   const source=Object.freeze({sessionId:b.id,accountTag:b.accountTag,epoch:b.epoch,revision:b.revision,seq:event.seq,time:event.time,turn:b.turn,kind,messageId:message.id,...(b.recoveryKey&&(kind==='user'||kind==='assistant')?{textDigest:sourceTextDigest(message)}:{}),...(attachmentDigest?{attachmentDigest}:{}),...extra})
   b.latest.set(kind,source)
   b.current?.sources.push(source)
   try{onSource?.(source)}catch{/* observation is not a memory write */}
  }
  if(event.type==='user/message'||event.type==='assistant/message')
   applyOwnerExpressionEvent(b.current?.expression,ownerExpressionEvent(event),b.turn,b.step)
  if(event.type==='user/message'&&event.surfaceOp==='append'){
   if(isMainSessionTechnicalContext(d))return
   // Same owner provenance as historical recovery and conversation evidence.
   // A delegated principal is not the bound human; keep its range unknown.
   if(d?.role!=='user'||d.source?.kind!=='user'||!nonempty(d.id)||d.source.principal!==undefined||b.recoveryKey&&!sourceTextDigest(d)){view.unverifiedUserMessages++;if(b.current&&(b.recoveryKey||d?.source?.principal!==undefined))b.current.invalid=true;return}
   view.users++;emit('user',d);return
  }
  // Match the historical recovery provenance check for non-interrupted
  // assistant appends. A partial projection cannot close a mixed turn.
  if(b.recoveryKey&&b.current&&event.type==='assistant/message'&&event.surfaceOp==='append'&&d?.interrupted!==true){
   const m=d?.message
   if(d?.turn!==b.turn||b.step===null||d.step!==b.step||m?.role!=='assistant'||m.source?.kind!=='model'||!nonempty(m.id)||!sourceTextDigest(m)){view.unverifiedAssistantMessages++;b.current.invalid=true;return}
  }
  if(d?.turn!==b.turn||b.step===null||d.step!==b.step)return
  if(event.type==='tool/call'&&nonempty(d.callId)&&nonempty(d.name)){
   // Call records prove a request only. Duplicate identities cannot prove a result.
   b.calls.set(d.callId,b.calls.has(d.callId)?null:{seq:event.seq,name:d.name});return
  }
  const m=d.message
  if(event.surfaceOp!=='append'||!nonempty(m?.id))return
  if(event.type==='assistant/message'&&m.role==='assistant'&&m.source?.kind==='model'){
   if(d.interrupted===true){view.interruptedMessages++;return}
   view.assistantMessages++;emit('assistant',m,{step:b.step});return
  }
  if(event.type!=='tool/result'||m.source?.kind!=='tool')return
  // V4 has tool-role results with toolCallId; the older tool-source result
  // envelope used by the existing attachment projection carries source.callId.
  const callId=m.source.callId
  if(!nonempty(callId)||!(m.role==='tool'&&m.toolCallId===callId||m.role==='user'&&m.toolCallId===undefined))return
  const call=b.calls.get(callId)
  if(!call)return
  b.calls.set(callId,null)
  view.toolResults++;if(m.isError===true)view.toolErrors++
  emit('tool-result',m,{step:b.step,callSeq:call.seq,toolName:call.name,reportedError:typeof m.isError==='boolean'?m.isError:null})
 }
 // Retry only the already selected binding/initial observation boundary.
 // Do not silently move a failed baseline to the latest host sequence.
 function bindRecovery(b){
  try{
   const d=recovery.bind(b.recoveryKey,b.recoveryBindAt)
   b.recoveryBindAt=null;view.coverage='live+bounded-history'
   b.covered=d.floor===b.next;b.historyNeeded=d.floor<b.next
   b.recoveryCut=d.scan?.complete?d.scan.cut:null;b.historyScanPending=b.historyNeeded&&!d.scan?.complete
   if(b.historyNeeded)b.pending=b.pending.map(old=>{const batch=Object.freeze({...old,historical:true});if(individualRetry.has(old))individualRetry.add(batch);return batch})
   b.recoveryError=null;return true
  }catch(error){b.recoveryError='history-ledger-unavailable';if(!retryableLedger(error))b.recoveryBlocked=true;return false}
 }
 function refresh(refreshConfig=true){
  if(closed)return
  const p=target(refreshConfig)
  if(p.phase!=='observing'){if(bound||suspended||view.phase!==p.phase)pauseOrDisconnect(p);else invalidateRecovery(p);return}
  if(same(bound,p)){
   if(p.session.seq<bound.next){bound.recoveryBlocked=true;bound.recoveryError='history-sequence-regressed';return}
   // A silent gap (e.g. listener stopped receiving events) is not full coverage.
   // DSH commits a batch before publishing its individual events. A reentrant
   // maintenance read during publication must not advance beyond undelivered
   // callbacks; ordinary gaps are still reconciled through scoped history.
   if(p.session.currentBatchPublication)return
   if(p.session.seq>bound.next){view.sequenceGaps++;view.gapDetected=true;loseCoverage(bound);bound.next=p.session.seq}
   if(bound.recoveryBindAt!==null&&!bound.recoveryBlocked&&!bindRecovery(bound))return
   if(bound.recoveryKey&&!bound.recoveryBlocked)try{recovery.confirm(bound.recoveryKey)}catch(error){bound.recoveryError='history-ledger-unavailable';if(!retryableLedger(error))bound.recoveryBlocked=true;return}
   advanceRecovery(bound)
   return
  }
  if(unsupported?.agent===p.agent&&unsupported.session===p.session&&unsupported.ctx===p.eventContext){disconnect('unavailable');return}
  unsupported=null
  const resume=sameScope(suspended,p)&&p.session.seq>=suspended.next?suspended:null
  suspended=null
  disconnect('waiting')
  const b={...p,next:p.session.seq,surfaceRevision:0,turn:null,step:null,calls:new Map(),latest:new Map(),recoveredOwnerSources:[],current:null,completed:null,pending:[],off:null,recoveryKey:null,recoveryBindAt:null,covered:false,historyNeeded:false,historyAbort:null,recoveryError:null,pendingSettlement:null,historyScanPending:false,recoveryCut:null,receiptDiscoveryFloor:null}
  bound=b;view={...fresh(),phase:'observing',fromSeq:b.next}
  if(resume){
   // New objects ensure a model/reader started before pause can never
   // acquire permission merely because the same Session becomes active.
   b.pending=resume.pending.map(turn=>{
    const restored=Object.freeze({...turn,sources:Object.freeze(turn.sources.map(ref=>Object.freeze({...ref})))})
    if(individualRetry.has(turn))individualRetry.add(restored)
    return restored
   })
   view.pendingCompletedTurns=b.pending.length
   view.resumedCompletedTurns=b.pending.length
   view.droppedCompletedTurns=resume.dropped
   view.gapDetected=resume.gapDetected||b.next!==resume.next
  }
  if(recovery){
   try{
    const key=recoveryScope(p)
    if(key){b.recoveryKey=key;b.recoveryBindAt=resume?.recoveryBindAt??b.next;bindRecovery(b)}
    else {recovery.invalidate(null);b.recoveryError='history-unavailable'}
   }catch{b.recoveryError='history-ledger-unavailable';b.recoveryBlocked=true}
  }
  try{
   const off=p.eventContext.on('session/event',(session,event)=>{
    try{receive(b,session,event)}catch{if(bound===b){view.observerErrors++;view.gapDetected=true;loseCoverage(b)}}
   })
   if(typeof off!=='function'){unsupported={agent:p.agent,session:p.session,ctx:p.eventContext};disconnect('unavailable');return}
   b.off=off
  }catch{unsupported={agent:p.agent,session:p.session,ctx:p.eventContext};disconnect('unavailable')}
 }
 // Close only the prefix actually covered by live observation or a validated
 // history cut. Unknown/attempted entries remain suppressed, not settled.
 function advanceRecovery(b){
  if(!recovery||!b?.recoveryKey||b.recoveryBindAt!==null||!b.covered||bound!==b||b.recoveryBlocked)return
  try{
   let floor=Math.min(b.next,b.current?.fromSeq??b.next,...b.pending.map(x=>x.fromSeq))
   if(b.recoveryCut!==null)floor=Math.min(floor,b.recoveryCut+1)
   if(b.receiptDiscoveryFloor!==null)floor=Math.min(floor,b.receiptDiscoveryFloor)
   recovery.advance(b.recoveryKey,floor)
   const d=recovery.inspect(b.recoveryKey)
   if(b.recoveryCut!==null&&(!d.scan||d.floor>=b.recoveryCut+1)){
    b.recoveryCut=null;b.historyNeeded=d.floor<b.next;b.historyScanPending=b.historyNeeded;b.covered=!b.historyNeeded
   }
   if(!b.pendingSettlement&&b.recoveryError==='history-ledger-unavailable')b.recoveryError=null
  }catch(error){b.recoveryError='history-ledger-unavailable';if(!retryableLedger(error))b.recoveryBlocked=true}
 }
 const recoveryStatus=b=>{
  if(!recovery)return {}
  if(!b?.recoveryKey||b.recoveryBindAt!==null)return {historyRecovery:b?.recoveryError||'inactive'}
  try{
   const d=recovery.inspect(b.recoveryKey)
   const count=state=>d.turns.filter(r=>r.state===state).length
   const open={attempted:count('attempted'),queued:count('queued'),unknown:count('unknown'),retrySingle:count('retry-single'),admitted:count('admitted'),noMemory:count('no-memory')}
   const unresolved=d.uncertain+open.attempted+open.unknown+open.queued+open.retrySingle
   // Scope-local diagnostic only. A replay floor is not a durable settlement
   // receipt; do not certify unknown/fenced history, pre-baseline history, or
   // generic tool/attachment contents. The native token meter is independent.
   const pending=b.pending.length,scopeClosed=b.covered&&!b.historyNeeded&&!b.current&&!pending&&!b.pendingSettlement&&b.session.seq===b.next&&d.floor===b.next
   const settlement=b.recoveryBlocked||b.recoveryError?'unavailable':!scopeClosed?'pending':unresolved||d.fences.length?'uncertain':'settled'
   const queuedReceiptProofsPending=[...(d.closedQueued||[]),...(d.closedReceipts||[]),...d.turns.filter(r=>r.state==='queued'&&r.proofs?.length),...d.turns.filter(r=>r.state==='attempted'&&r.receipts?.length)].reduce((n,r)=>n+(r.proofs||r.receipts||[]).length,0)
   return {historyRecovery:b.recoveryError||(b.historyNeeded?'pending':'covered'),recoveryFloor:d.floor,recoveryAdmitted:d.closedAdmitted,recoveryNoMemory:d.closedNoMemory,recoveryUncertain:unresolved,
    recoveryScan:d.scan?{cut:d.scan.cut,nextBefore:d.scan.before,scannedEvents:d.scan.events.length,scannedPages:d.scan.pages.length}:null,
    recoveryEvidence:{closedUncertain:d.uncertain,closedQueued:(d.closedQueued||[]).length,open,explicitFences:d.fences.length,queuedReceiptProofsPending,scopedSettlement:settlement,pendingCompletedTurns:pending,checkpointPending:b.pendingSettlement!=null}}
  }
  catch{return {historyRecovery:'history-ledger-unavailable'}}
 }
 async function recoverPending(isCurrent=()=>true){
  // The existing idle consumer must reconcile the cursor before trying to
  // read pending turns, even when its tick precedes Bridge maintenance.
  if(!isCurrent())return
  refresh()
  const b=currentBound()
  if(!b?.recoveryKey||b.recoveryBindAt!==null||b.historyAbort||b.recoveryBlocked||!isCurrent())return
  try{
   // A completed decision whose bookkeeping lock was temporarily busy must
   // settle its original receipts before normal replay suppression. Never
   // invoke the semantic model or writer again for this in-memory attempt.
   if(b.pendingSettlement){
    if(!finishPendingTurns(...b.pendingSettlement))return
   }
   let d=recovery.inspect(b.recoveryKey)
   // Reconcile the crash window between the shared memory outbox's durable
   // admission and this separate replay ledger's final turn checkpoint. The
   // lookup returns only opaque source/fingerprint pairs. Partial discoveries
   // stay attached to an attempted turn and can never release it for replay or
   // certify the whole turn as admitted.
   const attempted=d.turns.filter(r=>r.state==='attempted'&&r.sources.length)
   if(attempted.length&&typeof discoverQueuedReceipts==='function'){
    const sourceIdentities=[...new Set(attempted.flatMap(r=>r.sources))]
    // A temporarily unavailable receipt authority is not an empty receipt
    // set. Protect the existing source identities during the await and until
    // the next successful discovery/attachment. Other work retains the original
    // fixed-cut and replay fences; no new persistent state is needed.
    b.receiptDiscoveryFloor=Math.min(...attempted.map(r=>r.from))
    let discovered=null,attached=true
    try{discovered=await discoverQueuedReceipts({accountTag:b.accountTag,sourceIdentities})}catch{/* retry proof, never the model */}
    if(!isCurrent()||bound!==b||currentBound()!==b)return
    if(Array.isArray(discovered)){
     for(const row of attempted){
      const proofs=discovered.filter(x=>row.sources.includes(x?.sourceIdentity)).map(x=>x?.fingerprint).filter(x=>typeof x==='string')
      if(proofs.length)try{recovery.attachReceipts(b.recoveryKey,row.key,[...new Set(proofs)])}catch{attached=false}
     }
     if(attached)b.receiptDiscoveryFloor=null
    }
    d=recovery.inspect(b.recoveryKey)
   }else b.receiptDiscoveryFloor=null
   const queued=[...(d.closedQueued||[]),...d.turns.filter(r=>r.state==='queued'&&r.proofs?.length)]
   const partial=[...(d.closedReceipts||[]),...d.turns.filter(r=>r.state==='attempted'&&r.receipts?.length)]
   if((queued.length||partial.length)&&typeof confirmQueuedReceipts==='function'){
    const fingerprints=[...new Set([...queued,...partial].flatMap(r=>r.proofs||r.receipts||[]))]
    let confirmed=[]
    try{confirmed=await confirmQueuedReceipts({accountTag:b.accountTag,fingerprints})}catch{/* keep original unresolved evidence; do not block new turns */}
    if(!isCurrent()||bound!==b||currentBound()!==b)return
    if(Array.isArray(confirmed)&&confirmed.length)d=recovery.confirmClosedQueued(b.recoveryKey,confirmed.filter(p=>fingerprints.includes(p)))
   }
   d=recovery.inspect(b.recoveryKey)
   // A replay veto is not a settlement receipt. Preserve any uncovered
   // interval of suppressed candidates; exclude retains existing ledger rows.
   const suppressed=b.pending.filter(batch=>recovery.blocked(d,batch,{historical:batch.historical===true}))
   if(suppressed.length)d=recovery.exclude(b.recoveryKey,suppressed)
   b.pending=b.pending.filter(batch=>!recovery.blocked(d,batch,{historical:batch.historical===true}))
   for(const batch of b.pending)if(recovery.isRetry(d,batch))individualRetry.add(batch)
   view.pendingCompletedTurns=b.pending.length;advanceRecovery(b)
  }catch(error){b.recoveryError='history-ledger-unavailable';if(!retryableLedger(error))b.recoveryBlocked=true;return}
  if(b.recoveryCut!==null&&b.pending.some(batch=>batch.throughSeq<=b.recoveryCut))return
  if(!b.historyNeeded){b.historyScanPending=false;return}
  b.historyScanPending=true
  const current=()=>isCurrent()&&bound===b&&Boolean(currentBound())
  const cut=b.next-1,controller=new AbortController();b.historyAbort=controller
  try{
   const d=recovery.inspect(b.recoveryKey),cut=d.scan?.cut??b.next-1,checkpoint=d.scan||null
   const result=await readMainSessionRecovery({binding:b,floor:d.floor,cut,checkpoint,readPage:readHistoryPage,
    onCheckpoint:scan=>{try{recovery.saveCheckpoint(b.recoveryKey,scan);return true}catch{return false}},
    isCurrent:()=>current()&&b.next>=cut+1,signal:controller.signal})
   if(!current()||b.next<cut+1)return
   if(!result.ok){
    b.recoveryError=result.reason
    // Hosts without the optional history reader retain the historical live-only
    // behavior. A real gap, oversized window or invalid checkpoint remains gated.
    b.historyScanPending=result.reason!=='history-unavailable'
    if(['history-checkpoint-invalid','history-checkpoint-full'].includes(result.reason))b.recoveryBlocked=true
    return
   }
   const latest=recovery.inspect(b.recoveryKey)
   const live=recovery.exclude(b.recoveryKey,[...result.excluded,...result.batches.filter(batch=>recovery.blocked(latest,batch,{historical:true}))])
   // Rebuild only from the verified fixed-cut slice. Preserve turns that
   // completed after the cut while the paginated scan was in flight.
   const recovered=result.batches.filter(batch=>!recovery.blocked(live,batch,{historical:true}))
   const liveAfterCut=b.pending.filter(batch=>result.unsupported?batch.fromSeq>=cut+1:batch.throughSeq>cut)
   const merged=new Map()
   for(const batch of [...recovered,...liveAfterCut])merged.set(`${batch.fromSeq}:${batch.throughSeq}:${batch.turn}`,batch)
   const pending=[...merged.values()].sort((a,b)=>a.fromSeq-b.fromSeq||a.throughSeq-b.throughSeq)
   for(const batch of recovered)if(recovery.isRetry(live,batch)||b.pending.some(old=>old.fromSeq===batch.fromSeq&&individualRetry.has(old)))individualRetry.add(batch)
   if(latest.scan?.cut===cut&&result.safeFloor!==cut+1)recovery.clearCheckpoint(b.recoveryKey,cut)
   const floor=Math.min(result.safeFloor,b.receiptDiscoveryFloor??result.safeFloor,...pending.map(x=>x.fromSeq))
   recovery.advance(b.recoveryKey,floor)
   b.pending=pending;view.pendingCompletedTurns=pending.length
   b.recoveryCut=result.safeFloor>d.floor?result.safeFloor-1:null
   b.historyNeeded=result.safeFloor!==cut+1||b.next!==cut+1;b.covered=result.safeFloor>d.floor;b.historyScanPending=!b.covered;b.recoveryError=result.unsupported?'history-unavailable':null
   if(b.recoveryCut!==null){const after=recovery.inspect(b.recoveryKey);if(!after.scan||after.floor>=b.recoveryCut+1)b.recoveryCut=null}
   view.gapDetected=b.historyNeeded||result.excluded.length>0;view.resumedCompletedTurns+=recovered.length
   // Keep an incomplete tail open even if the current live observer did not
   // witness its start. Only close the validated prefix before that tail.
  }catch{b.recoveryError='history-ledger-unavailable'}
  finally{if(b.historyAbort===controller)b.historyAbort=null}
 }
 // Native compaction may shadow pending text, not destroy its authoritative
 // history. Prove the entire still-open replay interval, not only its tail.
 // This read neither advances the replay floor nor confirms a memory write.
 async function verifyCompactionHistory(session,signal){
  refresh()
  const b=currentBound()
  if(!b?.recoveryKey||b.recoveryBindAt!==null||b.recoveryBlocked||b.pendingSettlement||b.historyAbort||b.session!==session||signal?.aborted||typeof readHistoryPage!=='function')return false
  const cut=b.next-1
  if(!seqOf(cut))return false
  const controller=new AbortController();b.historyAbort=controller
  const abort=()=>controller.abort()
  signal?.addEventListener('abort',abort,{once:true})
  // A completed memory write can leave only bookkeeping pending while the
  // host page is in flight. An unchanged durable ledger alone is not proof
  // that this same in-memory settlement boundary is still safe to compact.
  const valid=()=>!controller.signal.aborted&&!signal?.aborted&&currentBound()===b&&b.session===session&&b.historyAbort===controller&&!b.recoveryBlocked&&!b.pendingSettlement&&b.next===cut+1&&recoveryScope(b)?.scope===b.recoveryKey.scope
  try{
   const d=recovery.inspect(b.recoveryKey),floor=Math.min(d.floor,cut),pending=[...b.pending]
   const checkpoint=d.scan?.complete===true&&d.scan.floor===floor&&d.scan.cut<=cut?d.scan:null
   const textRefs=batch=>batch.sources.filter(r=>r.kind==='user'||r.kind==='assistant')
   const captureBatches=checkpoint?pending.filter(batch=>textRefs(batch).length):null
   const result=await readMainSessionRecovery({binding:b,floor,cut,checkpoint,captureBatches,captureText:false,readPage:readHistoryPage,isCurrent:valid,signal:controller.signal})
   if(!valid()||!result.ok||result.safeFloor!==cut+1||JSON.stringify(recovery.inspect(b.recoveryKey))!==JSON.stringify(d))return false
   // Reuse the durable full scan when available, but re-read the exact host
   // pages containing pending source messages. This proves they remain
   // retrievable without rescanning thousands of already-verified events.
   if(checkpoint){
    const captures=new Map((result.captures||[]).map(row=>[`${row.fromSeq}:${row.throughSeq}:${row.turn}`,row]))
    return pending.every(batch=>{
     const refs=textRefs(batch);if(!refs.length)return true
     const row=captures.get(`${batch.fromSeq}:${batch.throughSeq}:${batch.turn}`),actual=row?.messages.map(message=>message.source)||[]
     return refs.length===actual.length&&refs.every((r,i)=>r.seq===actual[i].seq&&r.time===actual[i].time&&r.kind===actual[i].kind&&r.messageId===actual[i].messageId&&r.textDigest===actual[i].textDigest&&r.attachmentDigest===actual[i].attachmentDigest)
    })
   }
   // Without a completed checkpoint, verify the entire bounded raw window in
   // one pass. Never claim coverage merely because the pending tail matches.
   return pending.every(batch=>{
    const refs=textRefs(batch);if(!refs.length)return true
    const original=result.batches.find(r=>r.fromSeq===batch.fromSeq&&r.throughSeq===batch.throughSeq&&r.turn===batch.turn)
    const actual=original?textRefs(original):[]
    return refs.length===actual.length&&refs.every((r,i)=>r.seq===actual[i].seq&&r.time===actual[i].time&&r.kind===actual[i].kind&&r.messageId===actual[i].messageId&&r.textDigest===actual[i].textDigest&&r.attachmentDigest===actual[i].attachmentDigest)
   })
  }catch{return false}
  finally{signal?.removeEventListener('abort',abort);if(b.historyAbort===controller)b.historyAbort=null}
 }
 // Explicit current-turn writes may occur while automatic memory is paused.
 // A source fence is committed before the original writer, not after its
 // possibly lost receipt. It only suppresses automatic historical replay.
 function guardExplicitExperience({sessionId,messageId}={}){
  if(!recovery)return true
  try{
   const p=target(),key=recoveryScope(p)
   if(p.preserveRecovery)return false
   if(!key||p.id!==sessionId){recovery.invalidate(null);return true}
   // An explicit fence may coexist with a failed first automatic binding.
   // Establish that original baseline first, never silently skip its arrivals.
   if(sameScope(bound,p)&&bound.recoveryBindAt!==null){
    if(bound.recoveryBlocked||!bindRecovery(bound))return false
   }else if(sameScope(suspended,p)&&suspended.recoveryBindAt!==null){
    recovery.bind(key,suspended.recoveryBindAt);suspended.recoveryBindAt=null
   }
   const d=recovery.bind(key,p.session.seq)
   const id=mainSessionSourceIdentity(p.accountTag,sessionId,messageId)
   if(!id)return false
   recovery.fence(key,id,Math.max(d.floor,p.session.seq));return true
  }catch{return false}
 }
 const status=()=>{
  if(!bound){
   if(suspended){
    const p=target(false)
    if(!p.recoverablePause||!sameScope(suspended,p)||p.session.seq<suspended.next)return {...fresh(),phase:p.phase==='observing'?'waiting':p.phase}
    // The paused listener is detached; advancing the host cursor is a
    // coverage gap, not evidence that these turns were processed.
    return {...view,gapDetected:suspended.gapDetected||p.session.seq!==suspended.next}
   }
   return {...view}
  }
  const p=target(false)
  return same(bound,p)?{...view,...recoveryStatus(bound),gapDetected:view.gapDetected||p.session.seq!==bound.next}:{...fresh(),phase:p.phase==='observing'?'waiting':p.phase}
 }
 // Any observed operational revocation also invalidates old handles even
 // when no event or maintenance tick has arrived. Status remains read-only.
 const currentBound=()=>{
  if(!bound)return null
  const p=target()
  if(!same(bound,p)){pauseOrDisconnect(p);return null}
  return bound.session.seq===bound.next?bound:null
 }
 // Internal-only, minimal latest source handles; the future consumer must
 // retrieve exact content with host authorization and recheck the scope.
 const latestSources=()=>currentBound()?[...bound.latest.values()]:[]
 const recoveredOwnerSources=()=>currentBound()?[...bound.recoveredOwnerSources]:[]
 // Latest observed completed turn, not a proof of complete history.
 // A consumer must re-resolve content in the current host scope.
 const latestCompletedTurn=()=>currentBound()?bound.completed:null
 // Internal consumer reads one exact, currently retained completed turn.
 // The host projection may already have replaced its surface (compaction),
 // only a verified native checkpoint may permit bounded original-event recovery.
 const withinRecoveryCut=(b,batch)=>b.recoveryCut===null||batch.throughSeq<=b.recoveryCut
 const nextPendingTurn=()=>{if(!currentBound()||bound.recoveryBindAt!==null||bound.pendingSettlement||bound.historyScanPending)return null;const batch=bound.pending[0]||null;return batch&&withinRecoveryCut(bound,batch)?batch:null}
 const permit=batch=>{
  if(!bound?.recoveryKey)return !bound?.recoveryBlocked
  if(bound.recoveryBlocked)return false
  try{return !batch.historical||!recovery.hasFence(recovery.inspect(bound.recoveryKey),batch)}catch{return false}
 }
 const isPendingTurn=batch=>Boolean(batch&&nextPendingTurn()===batch&&permit(batch))
 // Snapshots contain only the existing live reference queue. A later append
 // may extend it, but a gap, rebind or another consumer invalidates the prefix.
 const pendingTurns=()=>currentBound()?[...bound.pending]:[]
 const isPendingPrefix=batches=>{
  const b=currentBound()
  if(!b||b.recoveryBindAt!==null||b.historyScanPending||b.recoveryBlocked||!Array.isArray(batches)||!batches.length||!batches.every((batch,i)=>b.pending[i]===batch&&withinRecoveryCut(b,batch)))return false
  // One synchronous scope-local snapshot for the whole prefix, rather than
  // decompressing and validating the same ledger once per historical turn.
  // Claim/finish still re-read under the existing durable writer lock.
  const historical=batches.filter(batch=>batch.historical)
  if(!b.recoveryKey||!historical.length)return true
  try{const d=recovery.inspect(b.recoveryKey);return historical.every(batch=>!recovery.hasFence(d,batch))}catch{return false}
 }
 const markPendingAttempt=batches=>{
  if(!isPendingPrefix(batches)||bound.recoveryBlocked||bound.pendingSettlement)return false
  if(bound.recoveryKey)try{recovery.claim(bound.recoveryKey,batches)}catch{bound.recoveryError='history-ledger-unavailable';return false}
  for(const batch of batches)attempted.add(batch)
  return true
 }
 // The existing group-to-single fallback happens before any writer is called.
 // Release that attempt only for the exact current prefix. A revoked or
 // replaced binding must never gain new permission through a late result.
 const retryPendingIndividually=batches=>{
  if(!isPendingPrefix(batches))return false
  if(bound.recoveryKey)try{recovery.retry(bound.recoveryKey,batches)}catch{return false}
  for(const batch of batches)attempted.delete(batch)
  individualRetry.add(batches[0])
  return true
 }
 const isIndividualRetry=batch=>isPendingTurn(batch)&&individualRetry.has(batch)
 // The grouped consumer may look ahead only inside the same verified cut.
 // Reject the next slice before reading its text or adding it to the group;
 // otherwise the last valid prefix can never settle.
 const readQueuedTurn=batch=>projectCompletedTurn(batch,turn=>{
  const b=currentBound()
  return Boolean(b&&!b.historyScanPending&&b.pending.includes(turn)&&withinRecoveryCut(b,turn)&&permit(turn))
 })
 const finishPendingTurns=(batches,outcomes,durableOutcomes=outcomes,proofs=[])=>{
  if(!isPendingPrefix(batches)||outcomes.length!==batches.length)return false
  if(bound.recoveryKey)try{
   const missing=batches.filter(b=>!attempted.has(b))
   if(missing.length){
    // These paths ended before any model/writer attempt. A visible claim
    // replacement may need reconfirmation; only the original final result
    // may continue, never a new model call.
    try{recovery.claim(bound.recoveryKey,missing)}catch(error){if(error?.checkpointReplaced===true)for(const batch of missing)attempted.add(batch);throw error}
    for(const batch of missing)attempted.add(batch)
   }
   recovery.finish(bound.recoveryKey,batches,durableOutcomes,proofs)
  }catch(error){
   bound.recoveryError='history-ledger-unavailable'
   if(retryableLedger(error))bound.pendingSettlement=[batches,outcomes,durableOutcomes,proofs]
   else bound.recoveryBlocked=true
   return false
  }
  bound.pendingSettlement=null;bound.recoveryError=null
  for(let i=0;i<batches.length;i++){
   if(durableOutcomes[i]==='admitted'&&batches[i].historical===true){
    // Only already settled historical references, not recovered message bodies.
    bound.recoveredOwnerSources=[...new Map([...bound.recoveredOwnerSources,...batches[i].sources.filter(ref=>ref.kind==='user')].map(ref=>[ref.messageId,ref])).values()].slice(-14)
   }
   if(outcomes[i]==='admitted')view.admittedCompletedTurns++
   else if(outcomes[i]==='no-memory')view.noMemoryCompletedTurns++
   else view.unsettledCompletedTurns++
  }
  bound.pending.splice(0,batches.length);view.pendingCompletedTurns=bound.pending.length;advanceRecovery(bound);return true
 }
 const finishPendingTurn=(batch,outcome,durableOutcome=outcome,proofs)=>finishPendingTurns([batch],[outcome],[durableOutcome],[proofs])
 async function projectCompletedTurn(batch,isCurrent,allowNativeHistory=true){
  const b=bound
  const current=()=>Boolean(b&&bound===b&&batch&&isCurrent(batch))
  const unavailable=reason=>({ok:false,reason,messages:[]})
  if(!current())return unavailable('source-changed')
  // An observed empty range needs no host transcript read to preserve unknown.
  if(!batch.sources.length)return {ok:true,fromSeq:batch.fromSeq,throughSeq:batch.throughSeq,turn:batch.turn,messages:[]}
  if(typeof b.session.deriveMessages!=='function')return unavailable('host-read-unavailable')
  const surfaceRevision=b.surfaceRevision
  let rows
  try{rows=await b.session.deriveMessages()}catch{return unavailable('host-read-unavailable')}
  // Reject a snapshot taken before a concurrent native replacement. A normal
  // append still leaves the original exact source eligible for verification.
  if(!current()||b.surfaceRevision!==surfaceRevision)return unavailable('source-changed')
  if(!Array.isArray(rows))return unavailable('host-read-unavailable')
  const refs=batch.sources.filter(s=>s.kind==='user'||s.kind==='assistant')
  const wanted=new Set(refs.map(s=>s.messageId)),byId=new Map()
  for(const msg of rows){
   if(!wanted.has(msg?.id))continue
   byId.set(msg.id,byId.has(msg.id)?null:msg)
  }
  if(wanted.size!==refs.length)return unavailable('source-unavailable')
  // The live surface may shadow original messages after native compaction.
  // Never substitute summary text. Reuse the bounded, scoped event reader;
  // only exact original refs shadowed by a closed native checkpoint qualify.
  const missing=refs.filter(ref=>!byId.has(ref.messageId))
  if(allowNativeHistory&&missing.length&&b.recoveryKey&&(b.surfaceRevision>0||batch.historical)&&typeof readHistoryPage==='function'){
   if(b.historyAbort)return unavailable('host-read-unavailable')
   const cut=b.next-1,controller=new AbortController();b.historyAbort=controller
   const valid=()=>current()&&b.surfaceRevision===surfaceRevision&&b.next===cut+1
   try{
    let checkpoint=null,floor=batch.fromSeq
    try{const d=recovery.inspect(b.recoveryKey);if(d.scan?.complete===true&&d.scan.floor<=batch.fromSeq&&d.scan.cut<=cut){checkpoint=d.scan;floor=d.scan.floor}}catch{return unavailable('host-read-unavailable')}
    const original=await readMainSessionRecovery({binding:b,floor,cut,checkpoint,readPage:readHistoryPage,isCurrent:valid,signal:controller.signal,captureBatch:batch})
    if(!valid())return unavailable('source-changed')
    if(original.ok&&missing.every(ref=>original.shadowed.includes(ref.seq))&&refs.every(ref=>!byId.has(ref.messageId)||sourceTextDigest(byId.get(ref.messageId))===ref.textDigest&&sourceAttachmentDigest(byId.get(ref.messageId))===ref.attachmentDigest&&byId.get(ref.messageId)?.role===ref.kind&&byId.get(ref.messageId)?.source?.kind===(ref.kind==='user'?'user':'model')&&(ref.kind!=='user'||byId.get(ref.messageId)?.source?.principal===undefined)))return {ok:true,fromSeq:batch.fromSeq,throughSeq:batch.throughSeq,turn:batch.turn,messages:original.messages}
    if(!original.ok&&original.reason!=='source-unavailable')return unavailable('host-read-unavailable')
   }finally{if(b.historyAbort===controller)b.historyAbort=null}
  }
  const messages=[]
  for(const source of refs){
   const msg=byId.get(source.messageId),role=source.kind==='user'?'user':'assistant'
   if(!msg||msg.role!==role||msg.source?.kind!==(role==='user'?'user':'model')||role==='user'&&msg.source?.principal!==undefined||!Array.isArray(msg.content))return unavailable('source-unavailable')
   // No reasoning, tool arguments, tool results, media, or adapter metadata.
   const text=msg.content.filter(part=>part?.type==='text'&&typeof part.text==='string').map(part=>part.text).join('\n')
   if(source.textDigest&&(sourceTextDigest(msg)!==source.textDigest||sourceAttachmentDigest(msg)!==source.attachmentDigest))return unavailable('source-unavailable')
   messages.push({source,role,text})
  }
  if(!current())return unavailable('source-changed')
  return {ok:true,fromSeq:batch.fromSeq,throughSeq:batch.throughSeq,turn:batch.turn,messages}
 }
 // Private bridge-only read of a proven expression. The current host surface
 // is the sole text authority: missing or replaced original messages stay
 // unavailable, never substituted with a summary or raw historical transcript.
 const readOwnerExpression=async({session,observationScope,notificationId,expression,isCurrent}={})=>{
  const unavailable=()=>({ok:false,reason:'expression-unavailable'})
  try{
   const b=currentBound()
   if(!b||b.session!==session||!digestOf(observationScope)||recoveryScope(b)?.scope!==observationScope||
    !nonempty(notificationId)||expression?.status!=='text-observed'||
    !validOwnerExpressionRefs(expression.refs,expression.fromSeq,expression.throughSeq)||
    expression.throughSeq>=b.next||expression.fromSeq<session.inheritedEventCount||
    typeof isCurrent!=='function'||isCurrent()!==true||typeof session.deriveMessages!=='function')return unavailable()
   const revision=b.surfaceRevision
   const current=()=>currentBound()===b&&b.surfaceRevision===revision&&isCurrent()===true
   const rows=await session.deriveMessages()
   if(!current()||!Array.isArray(rows))return unavailable()
   const wanted=new Set(expression.refs.map(r=>r.idDigest)),matches=new Map()
   let notificationIndex=-1
   for(let i=0;i<rows.length;i++){
    const m=rows[i]
    if(!nonempty(m?.id))continue
    if(m.id===notificationId){
     if(notificationIndex!==-1||m.role!=='user'||m.source?.kind!=='dafeiyu-life-owner-chat'||m.source.principal!==undefined)return unavailable()
     notificationIndex=i
    }
    const key=idDigest(m.id)
    if(!wanted.has(key))continue
    if(matches.has(key))return unavailable()
    matches.set(key,{m,i})
   }
   const messages=[]
   let last=notificationIndex,chars=0
   if(last<0)return unavailable()
   for(const ref of expression.refs){
    const hit=matches.get(ref.idDigest),m=hit?.m
    if(!hit||hit.i<=last||m.role!=='assistant'||m.source?.kind!=='model'||sourceTextDigest(m)!==ref.textDigest)return unavailable()
    const text=messageText(m);last=hit.i;chars+=text.length
    if(text.length>PRIVATE_CONVERSATION_MAX_MESSAGE_CHARS||chars>PRIVATE_CONVERSATION_MAX_CHARS)return unavailable()
    if(text.trim())messages.push(text)
   }
   // Expose only a narrow in-process recheck to the original bridge. A
   // subsequent private model response must not become memory after a
   // replacement, revocation or source/ledger change during its execution.
   return current()&&messages.length?{ok:true,messages,isCurrent:current}:unavailable()
  }catch{return unavailable()}
 }
 // Resolve only exact original pending notifications. No model call, memory
 // transaction, report replay, resume, wake, or raw transcript leaves here.
 const recoverOwnerExpressions=async({session,observationScope,claims,isCurrent}={})=>{
  const unavailable=()=>({ok:false,reason:'expression-history-unavailable'})
  const b=currentBound()
  if(!b||b.session!==session||recoveryScope(b)?.scope!==observationScope||b.historyAbort||
    typeof readHistoryPage!=='function'||typeof isCurrent!=='function'||!isCurrent()||!Array.isArray(claims)||!claims.length)return unavailable()
  const cut=b.next-1,revision=b.surfaceRevision,controller=new AbortController()
  const floor=Math.min(...claims.map(r=>r.notificationFromSeq))
  if(!seqOf(floor)||floor>cut||floor<session.inheritedEventCount)return unavailable()
  b.historyAbort=controller
  const current=()=>!controller.signal.aborted&&currentBound()===b&&b.next===cut+1&&b.surfaceRevision===revision&&
   b.historyAbort===controller&&recoveryScope(b)?.scope===observationScope&&isCurrent()
  try{
   const result=await readMainSessionRecovery({binding:b,floor,cut,readPage:readHistoryPage,isCurrent:current,
    signal:controller.signal,captureOwnerExpressions:claims,captureText:false})
   if(!current()||!result.ok)return unavailable()
   let recovered=0,processed=0
   for(const proof of result.expressions||[]){
    if(!current())break
    if(onOwnerExpression?.({session:b.session,sessionId:b.id,accountTag:b.accountTag,epoch:b.epoch,revision:b.revision,characterId:b.characterId,...proof})===true){if(proof.processing==='processed')processed++;else recovered++}
   }
   return {ok:true,recovered,checked:claims.length,...(processed?{processed}:{})}
  }catch{return unavailable()}
  finally{if(b.historyAbort===controller)b.historyAbort=null}
 }
 const readCompletedTurn=batch=>projectCompletedTurn(batch,turn=>latestCompletedTurn()===turn,false)
 const readPendingTurn=batch=>projectCompletedTurn(batch,isPendingTurn)
 return {refresh,status,recoverPending,verifyCompactionHistory,readOwnerExpression,recoverOwnerExpressions,guardExplicitExperience,latestSources,recoveredOwnerSources,latestCompletedTurn,readCompletedTurn,nextPendingTurn,isPendingTurn,readPendingTurn,finishPendingTurn,pendingTurns,isPendingPrefix,readQueuedTurn,finishPendingTurns,markPendingAttempt,retryPendingIndividually,isIndividualRetry,stop(){closed=true;unsupported=null;suspended=null;disconnect('stopped')}}
}
