/** Live DSH event provenance and exact completed-turn text projection.
 * No transcript persistence, history replay, semantic decision, tool execution
 * or memory settlement. Only current-scope observed references are retained.
 * The DSH Session remains the authoritative source of message content. */
import {PRIVATE_CONVERSATION_MAX_SEGMENTS} from './private-conversation-limits.mjs'

const idOf=value=>typeof value==='string'?value.trim().replace(/^session-/,''):''
const nonempty=value=>typeof value==='string'&&value.length>0
const seqOf=value=>Number.isSafeInteger(value)&&value>=0
const fresh=()=>({phase:'waiting',coverage:'live-only',settlement:'not-implemented',fromSeq:null,throughSeq:null,gapDetected:false,users:0,assistantMessages:0,interruptedMessages:0,toolResults:0,toolErrors:0,completedTurns:0,otherEndedTurns:0,pendingCompletedTurns:0,suspendedCompletedTurns:0,resumedCompletedTurns:0,droppedCompletedTurns:0,admittedCompletedTurns:0,noMemoryCompletedTurns:0,unsettledCompletedTurns:0})

// getPolicy is the existing effective automatic-memory/account admission.
// No account or Session identity is inferred from any event's message text.
export function createMainSessionSource({getPolicy,getAgent,onSource}={}){
 let closed=false,bound=null,suspended=null,unsupported=null,view=fresh()
 const attempted=new WeakSet(),individualRetry=new WeakSet()
 const target=(refreshConfig=true)=>{
  try{
   const p=getPolicy({refreshConfig}),id=idOf(p?.id)
   const recoverablePause=p?.allowed!==true&&p?.pausedByMaster===true
   if(p?.allowed!==true&&!recoverablePause)return {phase:'paused'}
   if(!id)return {phase:'unbound'}
   const agent=getAgent(),session=agent?.session
   if(!agent||!session||idOf(session.id)!==id)return {phase:'offline'}
   if(!seqOf(session.seq)||typeof agent.ctx?.on!=='function'||!seqOf(p.revision)||!seqOf(p.epoch)||typeof p.accountTag!=='string')return {phase:'unavailable'}
   return {phase:recoverablePause?'paused':'observing',recoverablePause,id,agent,session,revision:p.revision,epoch:p.epoch,accountTag:p.accountTag}
  }catch{return {phase:'unavailable'}}
 }
 const sameScope=(a,b)=>Boolean(a&&a.id===b.id&&a.agent===b.agent&&a.session===b.session&&a.revision===b.revision&&a.epoch===b.epoch&&a.accountTag===b.accountTag)
 const same=(a,b)=>b.phase==='observing'&&sameScope(a,b)
 const disconnect=phase=>{
  const prior=bound;bound=null
  prior?.calls.clear();prior?.latest.clear()
  if(prior){prior.current=null;prior.completed=null;prior.pending.length=0}
  try{prior?.off?.()}catch{}
  view={...fresh(),phase}
 }
 // Pause keeps only verified references not marked as attempted in memory.
 // The old binding and its in-flight handles are revoked, not reactivated.
 const pauseOrDisconnect=p=>{
  if(p.recoverablePause&&sameScope(bound,p)&&p.session.seq>=bound.next){
   const pending=bound.pending.filter(turn=>!attempted.has(turn))
   suspended={id:bound.id,agent:bound.agent,session:bound.session,revision:bound.revision,epoch:bound.epoch,accountTag:bound.accountTag,next:bound.next,pending,gapDetected:view.gapDetected||bound.turn!==null,dropped:view.droppedCompletedTurns+bound.pending.length-pending.length}
  }else if(!(p.recoverablePause&&sameScope(suspended,p)&&p.session.seq>=suspended.next))suspended=null
  disconnect(p.phase==='observing'?'waiting':p.phase)
  if(suspended){view.suspendedCompletedTurns=suspended.pending.length;view.droppedCompletedTurns=suspended.dropped}
 }
 const loseTurn=b=>{b.turn=null;b.step=null;b.calls.clear();b.current=null}
 const loseCoverage=b=>{b.latest.clear();b.completed=null;view.droppedCompletedTurns+=b.pending.length;b.pending.length=0;view.pendingCompletedTurns=0;loseTurn(b)}
 const receive=(b,session,event)=>{
  if(closed||bound!==b||session!==b.session)return
  const p=target()
  if(!same(b,p)){pauseOrDisconnect(p);return}
  if(!seqOf(event?.seq)||!seqOf(event.time)||event.seq>=session.seq){view.gapDetected=true;loseCoverage(b);return}
  // A replayed callback never advances progress, and a missing event cannot
  // silently bridge an incomplete turn. This is observation, not settlement.
  if(event.seq<b.next)return
  if(event.seq!==b.next){view.gapDetected=true;loseCoverage(b)}
  b.next=event.seq+1;view.throughSeq=event.seq
  const d=event.data
  if(event.type==='turn/start'){
   loseTurn(b);if(seqOf(d?.turn)){b.turn=d.turn;b.current={fromSeq:event.seq,sources:[]}};return
  }
  if(b.turn===null)return
  if(event.type==='turn/end'&&d?.turn===b.turn){
   if(d.reason?.kind==='completed'){
    view.completedTurns++
    if(b.current?.sources.length){
     b.completed=Object.freeze({fromSeq:b.current.fromSeq,throughSeq:event.seq,turn:b.turn,sources:Object.freeze(b.current.sources)})
     // Retain only references, never the conversation payload. Keep admitted
     // pending turns in order, including the one already being extracted.
     // Overflow is observation loss, not a completed memory settlement.
     if(b.pending.length<PRIVATE_CONVERSATION_MAX_SEGMENTS)b.pending.push(b.completed)
     else view.droppedCompletedTurns++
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
   const source=Object.freeze({sessionId:b.id,accountTag:b.accountTag,epoch:b.epoch,revision:b.revision,seq:event.seq,time:event.time,turn:b.turn,kind,messageId:message.id,...extra})
   b.latest.set(kind,source)
   b.current?.sources.push(source)
   try{onSource?.(source)}catch{/* observation is not a memory write */}
  }
  if(event.type==='user/message'&&event.surfaceOp==='append'&&d?.role==='user'&&d.source?.kind==='user'&&nonempty(d.id)){
   view.users++;emit('user',d);return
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
 function refresh(refreshConfig=true){
  if(closed)return
  const p=target(refreshConfig)
  if(p.phase!=='observing'){if(bound||suspended||view.phase!==p.phase)pauseOrDisconnect(p);return}
  if(same(bound,p)){
   if(p.session.seq<bound.next){disconnect('unavailable');return}
   // A silent gap (e.g. listener stopped receiving events) is not full coverage.
   if(p.session.seq>bound.next){view.gapDetected=true;loseCoverage(bound);bound.next=p.session.seq}
   return
  }
  if(unsupported?.agent===p.agent&&unsupported.session===p.session&&unsupported.ctx===p.agent.ctx){disconnect('unavailable');return}
  unsupported=null
  const resume=sameScope(suspended,p)&&p.session.seq>=suspended.next?suspended:null
  suspended=null
  disconnect('waiting')
  const b={...p,next:p.session.seq,turn:null,step:null,calls:new Map(),latest:new Map(),current:null,completed:null,pending:[],off:null}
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
  try{
   const off=p.agent.ctx.on('session/event',(session,event)=>{
    try{receive(b,session,event)}catch{if(bound===b){view.gapDetected=true;loseCoverage(b)}}
   })
   if(typeof off!=='function'){unsupported={agent:p.agent,session:p.session,ctx:p.agent.ctx};disconnect('unavailable');return}
   b.off=off
  }catch{unsupported={agent:p.agent,session:p.session,ctx:p.agent.ctx};disconnect('unavailable')}
 }
 const status=()=>{
  if(!bound){
   if(suspended){const p=target(false);if(!p.recoverablePause||!sameScope(suspended,p)||p.session.seq<suspended.next)return {...fresh(),phase:p.phase==='observing'?'waiting':p.phase}}
   return {...view}
  }
  const p=target(false)
  return same(bound,p)?{...view,gapDetected:view.gapDetected||p.session.seq!==bound.next}:{...fresh(),phase:p.phase==='observing'?'waiting':p.phase}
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
 // Latest observed completed turn, not a proof of complete history.
 // A consumer must re-resolve content in the current host scope.
 const latestCompletedTurn=()=>currentBound()?bound.completed:null
 // Internal consumer reads one exact, currently retained completed turn.
 // The host projection may already have replaced its surface (compaction),
 // so missing/ambiguous IDs cannot be filled from earlier history or disk.
 const nextPendingTurn=()=>currentBound()?bound.pending[0]||null:null
 const isPendingTurn=batch=>Boolean(batch&&nextPendingTurn()===batch)
 // Snapshots contain only the existing live reference queue. A later append
 // may extend it, but a gap, rebind or another consumer invalidates the prefix.
 const pendingTurns=()=>currentBound()?[...bound.pending]:[]
 const isPendingPrefix=batches=>Array.isArray(batches)&&batches.length>0&&Boolean(currentBound()&&batches.every((batch,i)=>bound.pending[i]===batch))
 const markPendingAttempt=batches=>{
  if(!isPendingPrefix(batches))return false
  for(const batch of batches)attempted.add(batch)
  return true
 }
 // The existing group-to-single fallback happens before any writer is called.
 // Release that attempt only for the exact current prefix. A revoked or
 // replaced binding must never gain new permission through a late result.
 const retryPendingIndividually=batches=>{
  if(!isPendingPrefix(batches))return false
  for(const batch of batches)attempted.delete(batch)
  individualRetry.add(batches[0])
  return true
 }
 const isIndividualRetry=batch=>isPendingTurn(batch)&&individualRetry.has(batch)
 const readQueuedTurn=batch=>projectCompletedTurn(batch,turn=>pendingTurns().includes(turn))
 const finishPendingTurns=(batches,outcomes)=>{
  if(!isPendingPrefix(batches)||outcomes.length!==batches.length)return false
  for(let i=0;i<batches.length;i++){
   if(outcomes[i]==='admitted')view.admittedCompletedTurns++
   else if(outcomes[i]==='no-memory')view.noMemoryCompletedTurns++
   else view.unsettledCompletedTurns++
  }
  bound.pending.splice(0,batches.length);view.pendingCompletedTurns=bound.pending.length;return true
 }
 const finishPendingTurn=(batch,outcome)=>{
  if(!isPendingTurn(batch))return false
  // Removing a reference is not evidence of admission or a durable checkpoint.
  // Only the exact current consumer can report a completed decision.
  if(outcome==='admitted')view.admittedCompletedTurns++
  else if(outcome==='no-memory')view.noMemoryCompletedTurns++
  else view.unsettledCompletedTurns++
  bound.pending.shift();view.pendingCompletedTurns=bound.pending.length;return true
 }
 async function projectCompletedTurn(batch,isCurrent){
  const b=bound
  const current=()=>Boolean(b&&bound===b&&batch&&isCurrent(batch))
  const unavailable=reason=>({ok:false,reason,messages:[]})
  if(!current())return unavailable('source-changed')
  if(typeof b.session.deriveMessages!=='function')return unavailable('host-read-unavailable')
  let rows
  try{rows=await b.session.deriveMessages()}catch{return unavailable('host-read-unavailable')}
  if(!current())return unavailable('source-changed')
  if(!Array.isArray(rows))return unavailable('host-read-unavailable')
  const refs=batch.sources.filter(s=>s.kind==='user'||s.kind==='assistant')
  const wanted=new Set(refs.map(s=>s.messageId)),byId=new Map()
  for(const msg of rows){
   if(!wanted.has(msg?.id))continue
   byId.set(msg.id,byId.has(msg.id)?null:msg)
  }
  if(wanted.size!==refs.length)return unavailable('source-unavailable')
  const messages=[]
  for(const source of refs){
   const msg=byId.get(source.messageId),role=source.kind==='user'?'user':'assistant'
   if(!msg||msg.role!==role||msg.source?.kind!==(role==='user'?'user':'model')||!Array.isArray(msg.content))return unavailable('source-unavailable')
   // No reasoning, tool arguments, tool results, media, or adapter metadata.
   const text=msg.content.filter(part=>part?.type==='text'&&typeof part.text==='string').map(part=>part.text).join('\n')
   messages.push({source,role,text})
  }
  if(!current())return unavailable('source-changed')
  return {ok:true,fromSeq:batch.fromSeq,throughSeq:batch.throughSeq,turn:batch.turn,messages}
 }
 const readCompletedTurn=batch=>projectCompletedTurn(batch,turn=>latestCompletedTurn()===turn)
 const readPendingTurn=batch=>projectCompletedTurn(batch,isPendingTurn)
 return {refresh,status,latestSources,latestCompletedTurn,readCompletedTurn,nextPendingTurn,isPendingTurn,readPendingTurn,finishPendingTurn,pendingTurns,isPendingPrefix,readQueuedTurn,finishPendingTurns,markPendingAttempt,retryPendingIndividually,isIndividualRetry,stop(){closed=true;unsupported=null;suspended=null;disconnect('stopped')}}
}
