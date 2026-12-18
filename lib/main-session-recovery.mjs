/** Local safety ledger for automatic main-Session replay. Not a memory store,
 * not a compaction settlement checkpoint. A closed prefix can never be replayed.
 * An attempt is durable BEFORE model/writer admission; uncertain attempts stay
 * closed to automatic replay even if their memory was subsequently forgotten. */
import {createHash,randomUUID} from 'node:crypto'
import {closeSync,fsyncSync,lstatSync,openSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {withDurableFileLock} from './durable-file-lock.mjs'
import {assertColdRestoreClear} from './cold-restore-fence.mjs'
import {mainSessionSourceIdentity} from './life-general-experience.mjs'
import {PRIVATE_CONVERSATION_MAX_SEGMENTS,PRIVATE_CONVERSATION_MAX_TURNS,PRIVATE_CONVERSATION_MAX_CHARS,PRIVATE_CONVERSATION_MAX_MESSAGE_CHARS} from './private-conversation-limits.mjs'

export const MAIN_SESSION_RECOVERY_FILE='main-session-recovery-v1.json'
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const isDigest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const seq=x=>Number.isSafeInteger(x)&&x>=0
const nonempty=value=>typeof value==='string'&&value.length>0
const outcomes=['attempted','admitted','no-memory','unknown','queued','retry-single']
const validProofs=p=>Array.isArray(p)&&p.length>0&&p.every(isDigest)&&new Set(p).size===p.length
const MAX_BYTES=4*1024*1024 // existing private buffer file ceiling; never evict a live fence to fit
const empty=()=>({version:1,policy:null,scope:null,floor:0,turns:[],fences:[],uncertain:0,closedAdmitted:0,closedNoMemory:0})
export function recoveryPolicyKey(p){
 if(typeof p?.characterId!=='string'||!p.characterId||typeof p.id!=='string'||!p.id||!seq(p.epoch)||!seq(p.revision)||typeof p.accountTag!=='string')return null
 return digest(['main-session-recovery',p.characterId,p.id,p.accountTag,p.epoch,p.revision])
}
export function recoveryScope(p){
 const policy=recoveryPolicyKey(p),s=p.session,h=s?.header
 if(!policy||!seq(h?.createdAt)||h.createdAt===0||h.origin==='subagent'||h.id!==s.id||typeof h.isSeeded!=='boolean'||!seq(s.inheritedEventCount)||s.inheritedEventCount>s.seq||(!h.isSeeded&&s.inheritedEventCount!==0))return null
 return {policy,scope:digest([policy,h.id,h.createdAt,h.isSeeded,s.inheritedEventCount])}
}
// Only exact DSH-owned technical sources and this plugin's original injection
// source, on a trusted bound Session event. Never classify by message text or
// by a generic plugin prefix. A principal (even on a known kind) is not exempt.
// These are context, not owner evidence and never grant a memory write.
export const isMainSessionTechnicalContext=m=>Boolean(m?.role==='user'&&nonempty(m.id)&&m.source?.principal===undefined&&(
 m.source?.kind==='runtime-context'||m.source?.kind==='time-context'||m.source?.kind==='model-selection'||m.source?.kind==='plugin:dsh-dafeiyu-life'))
export const messageText=m=>Array.isArray(m?.content)?m.content.filter(p=>p?.type==='text'&&typeof p.text==='string').map(p=>p.text).join('\n'):null
export const sourceTextDigest=m=>{const text=messageText(m);return text===null?null:digest(text)}
// Host-native attachment identity is source evidence, not attachment content.
// Preserve a digest only; never fetch bytes or project the descriptor/model args.
export const sourceAttachmentDigest=m=>{
 const refs=Array.isArray(m?.content)?m.content.filter(p=>nonempty(p?.attachment?.attachmentId)&&nonempty(p.attachment.mediaType)).map(p=>[typeof p.type==='string'?p.type:null,p.attachment.attachmentId,p.attachment.mediaType,...['bytes','width','height'].map(k=>seq(p.attachment[k])?p.attachment[k]:null)]):[]
 return refs.length?digest(refs):undefined
}
const sourceIds=b=>b.sources.filter(s=>s.kind==='user').map(s=>mainSessionSourceIdentity(s.accountTag,s.sessionId,s.messageId))
const turnKey=b=>digest([b.fromSeq,b.throughSeq,b.turn,sourceIds(b)])
function valid(d){
 return d?.version===1&&(d.policy===null&&d.scope===null||isDigest(d.policy)&&isDigest(d.scope))&&seq(d.floor)&&seq(d.uncertain)&&seq(d.closedAdmitted)&&seq(d.closedNoMemory)&&Array.isArray(d.turns)&&Array.isArray(d.fences)&&
  d.turns.every(r=>isDigest(r.key)&&seq(r.from)&&seq(r.through)&&r.from>=d.floor&&r.through>=r.from&&outcomes.includes(r.state)&&Array.isArray(r.sources)&&r.sources.every(isDigest)&&(r.proofs===undefined||r.state==='queued'&&validProofs(r.proofs)))&&
  (d.closedQueued===undefined||Array.isArray(d.closedQueued)&&d.closedQueued.length<=d.uncertain&&d.closedQueued.every(r=>isDigest(r.key)&&validProofs(r.proofs))&&new Set(d.closedQueued.map(r=>r.key)).size===d.closedQueued.length)&&
  d.fences.every(r=>isDigest(r.source)&&seq(r.until)&&r.until>=d.floor)&&new Set(d.turns.map(r=>r.key)).size===d.turns.length&&new Set(d.fences.map(r=>r.source)).size===d.fences.length
}
export function createMainSessionRecovery({dataDir}={}){
 const file=join(dataDir,MAIN_SESSION_RECOVERY_FILE)
 const read=()=>{let st;try{st=lstatSync(file)}catch(e){if(e?.code==='ENOENT')return empty();throw e}
  if(!st.isFile()||st.isSymbolicLink()||st.size>MAX_BYTES)throw Error('history-ledger-unsafe')
  const d=JSON.parse(readFileSync(file,'utf8'));if(!valid(d))throw Error('history-ledger-invalid');return d}
 const save=d=>{if(!valid(d))throw Error('history-ledger-invalid');const text=JSON.stringify(d)+'\n';if(Buffer.byteLength(text)>MAX_BYTES)throw Error('history-ledger-full')
  const tmp=file+'.'+randomUUID()+'.tmp';try{const fd=openSync(tmp,'wx',0o600);try{writeFileSync(fd,text);fsyncSync(fd)}finally{closeSync(fd)}renameSync(tmp,file);if(process.platform!=='win32'){const dir=openSync(dataDir,'r');try{fsyncSync(dir)}finally{closeSync(dir)}}}finally{try{unlinkSync(tmp)}catch{}}}
 const transact=fn=>{assertColdRestoreClear(dataDir);return withDurableFileLock(file+'.lock',()=>{const d=read(),next=fn(d);if(next&&next!==d)save(next);return next||d})}
 const same=(d,k)=>Boolean(k&&d.policy===k.policy&&d.scope===k.scope)
 const mutate=(k,fn)=>transact(d=>{if(!same(d,k))throw Error('history-scope-changed');return fn(d)})
 const bind=(k,at)=>transact(d=>{if(same(d,k)){if(at<d.floor||d.turns.some(r=>r.through>=at)||d.fences.some(r=>r.until>at))throw Error('history-sequence-regressed');return d}return {...empty(),...k,floor:at}})
 const invalidate=policy=>transact(d=>d.scope===null||policy&&d.policy===policy?d:empty())
 const inspect=k=>{const d=read();if(!same(d,k))throw Error('history-scope-changed');return d}
 const hasFence=(d,b)=>d.fences.some(r=>sourceIds(b).includes(r.source))
 const isRetry=(d,b)=>d.turns.some(r=>r.key===turnKey(b)&&r.state==='retry-single')
 const blocked=(d,b,{historical=false}={})=>b.fromSeq<d.floor||d.turns.some(r=>!(r.state==='retry-single'&&r.key===turnKey(b))&&(r.from<=b.throughSeq&&r.through>=b.fromSeq||historical&&r.sources.some(s=>sourceIds(b).includes(s))))||historical&&hasFence(d,b)
 const claim=(k,batches)=>mutate(k,d=>{
  if(batches.some(b=>blocked(d,b,{historical:b.historical===true})||sourceIds(b).some(s=>!s)))throw Error('history-already-closed')
  return {...d,turns:[...d.turns.filter(r=>!batches.some(b=>r.key===turnKey(b)&&r.state==='retry-single')),...batches.map(b=>({key:turnKey(b),from:b.fromSeq,through:b.throughSeq,sources:sourceIds(b),state:'attempted'}))]}
 })
 const exclude=(k,ranges)=>mutate(k,d=>{
  const rows=[]
  for(const b of ranges){
   // An overlapping settled/attempted range does not prove the uncovered
   // portion. Preserve only the still-unclassified intervals as unknown.
   let from=Math.max(d.floor,b.fromSeq),through=b.throughSeq
   const covered=[...d.turns,...rows].filter(r=>r.from<=through&&r.through>=from).sort((a,b)=>a.from-b.from)
   const add=(start,end)=>{if(start<=end)rows.push({key:digest(['excluded',start,end]),from:start,through:end,sources:[],state:'unknown'})}
   for(const row of covered){if(row.from>from)add(from,row.from-1);from=Math.max(from,row.through+1);if(from>through)break}
   add(from,through)
  }
  return rows.length?{...d,turns:[...d.turns,...rows]}:d
 })
 const finish=(k,batches,states,proofs=[])=>mutate(k,d=>{const keys=new Map(batches.map((b,i)=>[turnKey(b),{state:states[i]||'unknown',proofs:proofs[i]}]));return {...d,turns:d.turns.map(r=>{
  if(!keys.has(r.key)||r.state!=='attempted')return r
  const result=keys.get(r.key);return {...r,state:result.state,...(result.state==='queued'&&validProofs(result.proofs)?{proofs:result.proofs}:{})}
 })}})
 const retry=(k,batches)=>mutate(k,d=>{const keys=new Set(batches.map(turnKey));if(batches.some(b=>!d.turns.some(r=>r.key===turnKey(b)&&r.state==='attempted')))throw Error('history-attempt-changed');return {...d,turns:d.turns.filter(r=>!keys.has(r.key)||r.key===turnKey(batches[0])).map(r=>r.key===turnKey(batches[0])?{...r,state:'retry-single'}:r)}})
 // Only a verified contiguous prefix may be closed. Fences are no longer
 // needed once the prefix is permanently below the replay floor.
 const advance=(k,floor)=>mutate(k,d=>{if(!seq(floor)||floor<d.floor||d.turns.some(r=>r.from<floor&&r.through>=floor))throw Error('history-floor-invalid');if(floor===d.floor)return d
  const old=d.turns.filter(r=>r.through<floor),queued=old.filter(r=>r.state==='queued'&&validProofs(r.proofs)).map(({key,proofs})=>({key,proofs}))
  return {...d,floor,turns:d.turns.filter(r=>r.through>=floor),fences:d.fences.filter(r=>r.until>=floor),uncertain:d.uncertain+old.filter(r=>['attempted','unknown','queued','retry-single'].includes(r.state)).length,closedAdmitted:d.closedAdmitted+old.filter(r=>r.state==='admitted').length,closedNoMemory:d.closedNoMemory+old.filter(r=>r.state==='no-memory').length,...(queued.length?{closedQueued:[...(d.closedQueued||[]),...queued]}:{})}})
 // Preserve each exact confirmed write as a historical receipt, not a
 // surviving memory. The remaining fingerprints are the unresolved set.
 // No replay floor moves backwards and no unknown becomes admitted without
 // all of its original queued proposals having been positively confirmed.
 const confirmClosedQueued=(k,fingerprints)=>mutate(k,d=>{
  const confirmed=new Set(fingerprints),rows=d.closedQueued||[],remaining=[]
  let changed=false,count=0
  for(const row of rows){
   const proofs=row.proofs.filter(p=>!confirmed.has(p))
   if(proofs.length!==row.proofs.length)changed=true
   if(!proofs.length)count++
   else remaining.push(proofs.length===row.proofs.length?row:{...row,proofs})
  }
  if(count>d.uncertain)throw Error('history-settlement-invalid')
  // The same exact receipt can settle an open queued row before its replay
  // floor advances. Never release an attempted/unknown row for replay.
  const turns=d.turns.map(r=>{if(r.state!=='queued'||!validProofs(r.proofs))return r
   const proofs=r.proofs.filter(p=>!confirmed.has(p))
   if(proofs.length===r.proofs.length)return r
   changed=true;if(proofs.length)return {...r,proofs}
   const {proofs:_,...row}=r;return {...row,state:'admitted'}
  })
  if(!changed)return d
  return {...d,turns,closedQueued:remaining,uncertain:d.uncertain-count,closedAdmitted:d.closedAdmitted+count}
 })
 const fence=(k,source,until)=>mutate(k,d=>{if(!isDigest(source)||!seq(until)||until<d.floor)throw Error('history-source-invalid');return {...d,fences:[...d.fences.filter(r=>r.source!==source),{source,until:Math.max(until,d.fences.find(r=>r.source===source)?.until||0)}]}})
 return {file,bind,invalidate,inspect,blocked,hasFence,isRetry,claim,exclude,finish,retry,advance,fence,confirmClosedQueued}
}

/** Host controller exposes backwards pages pinned to one inclusive cursor.
 * Validate every sequence before deriving minimal references. Keep at most
 * one existing segment window; oversized/unavailable history stays unknown. */
export async function readMainSessionRecovery({binding,floor,cut,readPage,isCurrent,signal,captureBatch=null,captureReport=null}){
 const fail=reason=>({ok:false,reason})
 if(typeof readPage!=='function'||!seq(floor)||!seq(cut)||floor<binding.session.inheritedEventCount)return fail('history-unavailable')
 if(cut<floor)return {ok:true,batches:[],excluded:[],safeFloor:floor}
 const pages=[];let before=cut+1,events=0
 // Only an already-admitted exact pending turn may request ephemeral text.
 // Ordinary recovery retains digests/references only, as before.
 const refs=captureBatch?.sources.filter(s=>s.kind==='user'||s.kind==='assistant')||[]
 const wanted=new Map(refs.map(s=>[s.seq,s])),captured=new Map(),reportMatches=[];let chars=0
 if(refs.length>PRIVATE_CONVERSATION_MAX_TURNS||wanted.size!==refs.length)return fail('source-unavailable')
 for(let i=0;before>floor&&i<PRIVATE_CONVERSATION_MAX_SEGMENTS;i++){
  if(!isCurrent()||signal?.aborted)return fail('history-scope-changed')
  let page;try{page=await readPage({address:{kind:'session',sessionId:binding.session.id},throughSeq:cut,beforeSeq:before,maxMessages:50},signal)}catch{return fail('history-unavailable')}
  if(!isCurrent()||signal?.aborted)return fail('history-scope-changed')
  if(page?.cursor!==cut||typeof page.hasMore!=='boolean'||!Array.isArray(page.records)||!page.records.length||page.records.length>PRIVATE_CONVERSATION_MAX_SEGMENTS*120)return fail('history-gap')
  let expected=before-page.records.length
  if(expected<0)return fail('history-gap')
  const reduced=[]
  for(const record of page.records){
   const e=record?.event;if(record?.type!=='event'||!seq(e?.seq)||e.seq!==expected++||!seq(e.time)||typeof e.type!=='string')return fail('history-gap')
   if(e.seq<floor)continue
   const d=e.data,m=e.type==='user/message'?d:e.type==='assistant/message'?d?.message:null
   // Never retain tool arguments/results, reasoning, attachments or message body.
   const msg=m&&typeof m.id==='string'?{id:m.id,role:m.role,kind:m.source?.kind,owner:m.source?.principal===undefined,technicalContext:isMainSessionTechnicalContext(m),textDigest:sourceTextDigest(m),attachmentDigest:sourceAttachmentDigest(m)}:null
   if(captureReport&&msg?.id===captureReport.id)reportMatches.push({seq:e.seq,exact:e.type==='user/message'&&e.surfaceOp==='append'&&msg.role==='user'&&msg.kind===captureReport.sourceKind&&msg.textDigest===captureReport.digest})
   const ref=wanted.get(e.seq)
   if(ref&&msg?.id===ref.messageId&&msg.role===ref.kind&&msg.kind===(ref.kind==='user'?'user':'model')&&(ref.kind!=='user'||msg.owner)&&e.surfaceOp==='append'&&msg.textDigest===ref.textDigest&&msg.attachmentDigest===ref.attachmentDigest&&e.time===ref.time){
    const text=messageText(m);chars+=text.length
    if(text.length>PRIVATE_CONVERSATION_MAX_MESSAGE_CHARS||chars>PRIVATE_CONVERSATION_MAX_CHARS)return fail('source-unavailable')
    captured.set(e.seq,{source:ref,role:ref.kind,text})
   }
   const tool=d?.message
   const toolCall=e.type==='tool/call'&&nonempty(d?.callId)&&nonempty(d?.name)?{callId:d.callId,name:d.name}:null
   const toolResult=e.type==='tool/result'&&nonempty(tool?.id)&&tool.source?.kind==='tool'&&nonempty(tool.source.callId)&&(tool.role==='tool'&&tool.toolCallId===tool.source.callId||tool.role==='user'&&tool.toolCallId===undefined)?{id:tool.id,role:tool.role,kind:'tool',callId:tool.source.callId,toolCallId:tool.toolCallId,reportedError:typeof tool.isError==='boolean'?tool.isError:null,attachmentDigest:sourceAttachmentDigest(tool)}:null
   reduced.push({seq:e.seq,time:e.time,type:e.type,op:e.surfaceOp,turn:d?.turn,step:d?.step,reason:d?.reason?.kind,interrupted:d?.interrupted===true,inherited:d?.inherited===true,msg,toolCall,toolResult,
    compactId:e.type==='user/message'&&m?.source?.kind==='compact-checkpoint'?m.source.compactionId:d?.compactionId,
    compactRange:e.type==='compaction/summary'?d?.shadowedRange:null,
    compactSeqs:e.type==='compaction/summary'&&Array.isArray(d?.shadowedSeqs)&&d.shadowedSeqs.length<=PRIVATE_CONVERSATION_MAX_SEGMENTS*120?d.shadowedSeqs:null,
    compactError:e.type==='compaction/end'&&d?.error!==undefined})
  }
  if(expected!==before)return fail('history-gap')
  before=page.records[0].event.seq;events+=reduced.length
  if(events>PRIVATE_CONVERSATION_MAX_SEGMENTS*120)return fail('history-window-too-large')
  pages.push(reduced)
  if(before>floor&&!page.hasMore)return fail('history-gap')
 }
 if(before>floor)return fail('history-window-too-large')
 const batches=[],replaced=new Set(),nativeShadowed=new Set(),lineage=new Map(),surface=[],prefixReplacements=new Set(),excluded=[],calls=new Map();let turn=null,step=null,safeFloor=cut+1
 const ordered=pages.reverse().flat(),native=new Map(),open=new Map()
 // Only closed native compaction transactions with the adjacent checkpoint
 // and the exact host-reported range may preserve shadowed text eligibility.
 // Generic edits, failed attempts and legacy/ambiguous replacements do not.
 for(let i=0;i<ordered.length;i++){
  const e=ordered[i],id=e.compactId
  if(!nonempty(id))continue
  if(e.type==='compaction/start'){open.set(id,open.has(id)?null:{turn:e.turn});continue}
  const tx=open.get(id)
  if(!tx)continue
  if(e.type==='compaction/summary'){
   const next=ordered[i+1],list=e.compactSeqs,range=e.compactRange
   if(!tx.summary&&next?.type==='user/message'&&next.msg?.kind==='compact-checkpoint'&&next.compactId===id&&next.op?.op==='replace'&&range?.start===next.op.startSeq&&range?.end===next.op.endSeq&&list?.length&&list[0]===range.start&&list.at(-1)===range.end&&list.every(n=>seq(n)&&n<next.seq)&&new Set(list).size===list.length){tx.summary={seq:next.seq,list}}
   else open.set(id,null)
  }else if(e.type==='compaction/end'){
   if(!e.compactError&&tx.turn===e.turn&&tx.summary)native.set(tx.summary.seq,tx.summary.list)
   open.delete(id)
  }
 }
 const shadow=(e,ids)=>{
  const list=native.get(e.seq),known=list?.filter(n=>ids.includes(n)||surface.includes(n)&&n!==e.seq)
  const verified=Boolean(list&&known.length===ids.length&&ids.every((n,i)=>known[i]===n))
  const ancestors=[]
  for(const n of ids){
   const originals=[n,...(lineage.get(n)||[])];lineage.delete(n)
   if(verified){for(const k of originals){nativeShadowed.add(k);ancestors.push(k)}}
   else for(const k of originals){replaced.add(k);nativeShadowed.delete(k)}
  }
  if(verified)lineage.set(e.seq,ancestors)
 }
 for(const e of ordered){
  if(e.type==='session/end-seed'&&e.inherited)return fail('history-inherited-prefix')
  if(e.op==='append')surface.push(e.seq)
  if(e.op&&typeof e.op==='object'&&e.op.op==='replace'){
   const {startSeq,endSeq}=e.op
   if(!seq(startSeq)||!seq(endSeq)||startSeq>=e.seq||endSeq>=e.seq)return fail('history-gap')
   const first=surface.indexOf(startSeq),last=surface.indexOf(endSeq)
   // A summary has a new high seq but occupies an earlier surface position.
   // Do not infer membership from a numeric interval between its boundaries.
   const inPrefix=id=>!replaced.has(id)&&!nativeShadowed.has(id)&&(id<floor||prefixReplacements.has(id))
   if(first>=0&&last>=first){shadow(e,surface.splice(first,last-first+1,e.seq))}
   else if(inPrefix(startSeq)&&last>=0){
    // An unseen pre-baseline node still precedes the tracked suffix. Every
    // tracked node through the known end is shadowed, not the later suffix.
    shadow(e,surface.splice(0,last+1,e.seq))
    prefixReplacements.clear();replaced.add(startSeq)
   }else if(inPrefix(startSeq)&&inPrefix(endSeq)){
    // No tracked suffix node is in a wholly pre-baseline replacement.
    // Its new summary remains in the unknown prefix, not at the tail.
    prefixReplacements.add(e.seq);replaced.add(startSeq);replaced.add(endSeq)
   }else if(startSeq===endSeq&&!replaced.has(startSeq)){
    // Older envelopes may name a single non-surface tool call. Only this
    // exact reference can be invalidated; do not invent a span.
    replaced.add(startSeq)
   }else return fail('history-gap')
  }
  if(e.type==='turn/start'){
   if(turn||!seq(e.turn))return fail('history-gap')
   turn={fromSeq:e.seq,turn:e.turn,sources:[],invalid:false};step=null;calls.clear();continue
  }
  if(!turn)continue // initial floor may bisect a pre-upgrade turn
  if(e.type==='turn/end'){
   if(e.turn!==turn.turn)return fail('history-gap')
   if(e.reason==='completed'&&!turn.invalid&&turn.sources.some(r=>r.kind==='user')&&turn.sources.some(r=>r.kind==='assistant')){
    const {invalid,...batch}=turn;batches.push(Object.freeze({...batch,throughSeq:e.seq,historical:true,sources:Object.freeze(batch.sources)}))
   }else if(e.reason==='completed')excluded.push({fromSeq:turn.fromSeq,throughSeq:e.seq})
   turn=null;step=null;continue
  }
  if(e.type==='step/start'&&e.turn===turn.turn&&seq(e.step)){step=e.step;calls.clear();continue}
  if(e.type==='step/end'&&e.turn===turn.turn&&e.step===step){step=null;calls.clear();continue}
  // Match the live observer: a tool request alone is not a result. Retain
  // only correlated host references, never tool arguments, results or media.
  if(e.turn===turn.turn&&step!==null&&e.step===step){
   if(e.type==='tool/call'&&nonempty(e.toolCall?.callId)&&nonempty(e.toolCall?.name)){
    const {callId,name}=e.toolCall;calls.set(callId,calls.has(callId)?null:{seq:e.seq,name});continue
   }
   const m=e.toolResult
   if(e.type==='tool/result'&&e.op==='append'&&nonempty(m?.id)&&m.kind==='tool'&&nonempty(m.callId)&&(m.role==='tool'&&m.toolCallId===m.callId||m.role==='user'&&m.toolCallId===undefined)){
    const call=calls.get(m.callId)
    if(call){calls.set(m.callId,null);turn.sources.push(Object.freeze({sessionId:binding.id,accountTag:binding.accountTag,epoch:binding.epoch,revision:binding.revision,seq:e.seq,time:e.time,turn:turn.turn,kind:'tool-result',messageId:m.id,step,callSeq:call.seq,toolName:call.name,reportedError:m.reportedError,...(m.attachmentDigest?{attachmentDigest:m.attachmentDigest}:{})}))}
    continue
   }
  }
  const m=e.msg
  if(e.type==='user/message'&&e.op==='append'){
   if(m?.technicalContext)continue
   if(m?.role!=='user'||m.kind!=='user'||!m.owner||!m.id||!m.textDigest){turn.invalid=true;continue}
  }else if(e.type==='assistant/message'&&e.op==='append'&&!e.interrupted){
   if(e.turn!==turn.turn||step===null||e.step!==step||m?.role!=='assistant'||m.kind!=='model'||!m.id||!m.textDigest){turn.invalid=true;continue}
  }else continue
  if(turn.sources.some(r=>r.kind!=='tool-result'&&r.messageId===m.id)){turn.invalid=true;continue}
  turn.sources.push(Object.freeze({sessionId:binding.id,accountTag:binding.accountTag,epoch:binding.epoch,revision:binding.revision,seq:e.seq,time:e.time,turn:turn.turn,kind:m.role==='user'?'user':'assistant',messageId:m.id,textDigest:m.textDigest,...(m.attachmentDigest?{attachmentDigest:m.attachmentDigest}:{})}))
 }
 if(turn)safeFloor=turn.fromSeq // never close an incomplete tail
 // The segment limit bounds transport pages, not recovered turns. Keep the
 // fully verified reference-only suffix within the existing event/page budget;
 // the consumer still admits only its original per-call turn/group limits.
 const isReplaced=r=>replaced.has(r.seq)||r.kind==='tool-result'&&replaced.has(r.callSeq)
 const retained=[]
 for(const b of batches){
  if(b.sources.some(r=>r.kind!=='tool-result'&&isReplaced(r))){excluded.push({fromSeq:b.fromSeq,throughSeq:b.throughSeq});continue}
  // A removed tool reference cannot be treated as current evidence, but it
  // never grants or blocks the existing text-only memory projection.
  retained.push(Object.freeze({...b,sources:Object.freeze(b.sources.filter(r=>!isReplaced(r)))}))
 }
 if(captureReport){
  // Only an original exact append shadowed by a verified native checkpoint
  // proves this previously attempted delivery. A generic edit or ambiguous
  // match can never release an uncertain external transaction.
  const match=reportMatches[0]
  return {ok:true,reportConfirmed:reportMatches.length===1&&match.exact&&nativeShadowed.has(match.seq)&&!replaced.has(match.seq)}
 }
 if(captureBatch){
  const match=retained.find(b=>b.fromSeq===captureBatch.fromSeq&&b.throughSeq===captureBatch.throughSeq&&b.turn===captureBatch.turn)
  const textRefs=match?.sources.filter(s=>s.kind==='user'||s.kind==='assistant')||[]
  if(!match||textRefs.length!==refs.length||!refs.every((ref,i)=>textRefs[i].seq===ref.seq&&textRefs[i].messageId===ref.messageId&&textRefs[i].textDigest===ref.textDigest&&textRefs[i].attachmentDigest===ref.attachmentDigest&&captured.has(ref.seq))||!refs.some(ref=>nativeShadowed.has(ref.seq)))return fail('source-unavailable')
  return {ok:true,messages:refs.map(ref=>captured.get(ref.seq)),shadowed:refs.filter(ref=>nativeShadowed.has(ref.seq)).map(ref=>ref.seq)}
 }
 return {ok:true,safeFloor,batches:retained,excluded}
}
