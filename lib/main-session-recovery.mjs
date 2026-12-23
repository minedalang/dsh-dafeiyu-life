/** Local safety ledger for automatic main-Session replay. Not a memory store,
 * not a compaction settlement checkpoint. A closed prefix can never be replayed.
 * An attempt is durable BEFORE model/writer admission; uncertain attempts stay
 * closed to automatic replay even if their memory was subsequently forgotten. */
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {gunzipSync,gzipSync} from 'node:zlib'
import {withDurableFileLock,writeDurableCheckpoint,confirmDurableCheckpoint} from './durable-file-lock.mjs'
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
const MAX_SCAN_JSON_BYTES=24*1024*1024,MAX_SCAN_COMPRESSED_BYTES=2.5*1024*1024,MAX_SCAN_EVENTS=PRIVATE_CONVERSATION_MAX_SEGMENTS*120*8
const SCAN_STORAGE_ENCODING='gzip-json-v1'
const empty=()=>({version:1,policy:null,scope:null,floor:0,turns:[],fences:[],scan:null,uncertain:0,closedAdmitted:0,closedNoMemory:0})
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
// Live and historical notification observation use exactly the same turn
// attribution. No raw message text, reasoning or tool payload is retained.
export const newOwnerExpression=()=>({notification:null,notificationSeq:null,invalid:false,assistantIds:new Set(),assistantSeqs:[],hasText:false,refs:[],chars:0,processingInvalid:false,processingInputs:new Map(),processingNotices:new Map()})
export const ownerExpressionEvent=e=>{
 const d=e.data,m=e.type==='user/message'?d:e.type==='assistant/message'?d?.message:null
 const text=e.type==='assistant/message'?messageText(m):null
 return {seq:e.seq,type:e.type,op:e.surfaceOp,turn:d?.turn,step:d?.step,interrupted:d?.interrupted===true,
  technicalContext:isMainSessionTechnicalContext(m),id:m?.id,role:m?.role,kind:m?.source?.kind,principal:m?.source?.principal!==undefined,
  textLength:text===null?null:text.length,hasText:text!==null&&!!text.trim(),textDigest:text===null?null:sourceTextDigest(m)}
}
export function applyOwnerExpressionEvent(x,e,turn,step){
 if(!x)return
 if(e.op?.op==='replace')x.invalid=x.processingInvalid=true
 if(e.type==='user/message'){
  if(e.op!=='append'){x.invalid=x.processingInvalid=true;return}
  if(e.technicalContext)return
  // Processing is not attribution. Accept only exact owner-chat notices and
  // native human inputs before model output; reject ambiguous provenance.
  if(x.assistantIds.size||e.role!=='user'||e.principal||!nonempty(e.id)||x.processingInputs.has(e.id)||
    !['user','dafeiyu-life-owner-chat','dafeiyu-main-short-pause'].includes(e.kind))x.processingInvalid=true
  else{
   x.processingInputs.set(e.id,e.seq)
   if(e.kind==='dafeiyu-life-owner-chat')x.processingNotices.set(e.id,e.seq)
  }
  if(!x.notification&&!x.assistantIds.size&&e.role==='user'&&!e.principal&&nonempty(e.id)&&
    ['dafeiyu-life-owner-chat','dafeiyu-main-short-pause'].includes(e.kind)){
   x.notification={notificationId:e.id,sourceKind:e.kind};x.notificationSeq=e.seq
  }else x.invalid=true
 }else if(e.type==='assistant/message'){
  if(e.op!=='append'||e.turn!==turn||step===null||e.step!==step||e.interrupted||e.role!=='assistant'||e.kind!=='model'||!nonempty(e.id)||x.assistantIds.has(e.id)||e.textLength===null){x.invalid=x.processingInvalid=true;return}
  x.assistantIds.add(e.id);x.assistantSeqs.push(e.seq)
  if(e.hasText)x.hasText=true
  if(x.notification&&x.refs){
   x.chars+=e.textLength
   if(x.refs.length>=PRIVATE_CONVERSATION_MAX_SEGMENTS||e.textLength>PRIVATE_CONVERSATION_MAX_MESSAGE_CHARS||x.chars>PRIVATE_CONVERSATION_MAX_CHARS)x.refs=null
   else x.refs.push({seq:e.seq,idDigest:createHash('sha256').update(e.id).digest('hex'),textDigest:e.textDigest})
  }
 }
}
export const ownerExpressionProof=x=>x?.notification&&!x.invalid?{...x.notification,expression:x.hasText?'text-observed':'no-text-observed',...(x.hasText&&x.refs?.length?{refs:x.refs}:{})}:null

// The complete mixed turn can prove consumption of an exact notice, not
// who authored any particular expression. Never retain or return its text.
export const ownerProcessingProofs=x=>x?.invalid&&!x.processingInvalid&&x.processingInputs.size>1?
 [...x.processingNotices].map(([notificationId,notificationSeq])=>({notificationId,notificationSeq,sourceKind:'dafeiyu-life-owner-chat',processing:'processed'})):[]

// Host-native attachment identity is source evidence, not attachment content.
// Preserve a digest only; never fetch bytes or project the descriptor/model args.
export const sourceAttachmentDigest=m=>{
 const refs=Array.isArray(m?.content)?m.content.filter(p=>nonempty(p?.attachment?.attachmentId)&&nonempty(p.attachment.mediaType)).map(p=>[typeof p.type==='string'?p.type:null,p.attachment.attachmentId,p.attachment.mediaType,...['bytes','width','height'].map(k=>seq(p.attachment[k])?p.attachment[k]:null)]):[]
 return refs.length?digest(refs):undefined
}
const sourceIds=b=>b.sources.filter(s=>s.kind==='user').map(s=>mainSessionSourceIdentity(s.accountTag,s.sessionId,s.messageId))
const turnKey=b=>digest([b.fromSeq,b.throughSeq,b.turn,sourceIds(b)])
function validReducedEvent(e){
 const validOp=e?.op===undefined||e.op===null||e.op==='append'||e.op&&typeof e.op==='object'&&e.op.op==='replace'&&seq(e.op.startSeq)&&seq(e.op.endSeq)
 const validMsg=e?.msg==null||typeof e.msg==='object'&&nonempty(e.msg.id)&&e.msg.id.length<=300&&nonempty(e.msg.role)&&e.msg.role.length<=40&&
  (e.msg.kind===undefined||typeof e.msg.kind==='string'&&e.msg.kind.length<=80)&&typeof e.msg.owner==='boolean'&&typeof e.msg.technicalContext==='boolean'&&
  (e.msg.textDigest===null||isDigest(e.msg.textDigest))&&(e.msg.attachmentDigest===undefined||isDigest(e.msg.attachmentDigest))
 const validCall=e?.toolCall==null||nonempty(e.toolCall.callId)&&e.toolCall.callId.length<=300&&nonempty(e.toolCall.name)&&e.toolCall.name.length<=200
 const validResult=e?.toolResult==null||nonempty(e.toolResult.id)&&e.toolResult.id.length<=300&&['tool','user'].includes(e.toolResult.role)&&e.toolResult.kind==='tool'&&nonempty(e.toolResult.callId)&&e.toolResult.callId.length<=300&&
  (e.toolResult.toolCallId===undefined||typeof e.toolResult.toolCallId==='string'&&e.toolResult.toolCallId.length<=300)&&(e.toolResult.reportedError===null||typeof e.toolResult.reportedError==='boolean')&&
  (e.toolResult.attachmentDigest===undefined||isDigest(e.toolResult.attachmentDigest))
 return !!e&&typeof e==='object'&&seq(e.seq)&&seq(e.time)&&nonempty(e.type)&&e.type.length<=100&&validOp&&validMsg&&validCall&&validResult&&
  (e.turn===undefined||seq(e.turn))&&(e.step===undefined||seq(e.step))&&(e.reason===undefined||typeof e.reason==='string'&&e.reason.length<=100)&&
  typeof e.interrupted==='boolean'&&typeof e.inherited==='boolean'&&(e.compactId===undefined||typeof e.compactId==='string'&&e.compactId.length<=300)&&
  (e.compactRange===undefined||e.compactRange===null||seq(e.compactRange.start)&&seq(e.compactRange.end)&&e.compactRange.end>=e.compactRange.start)&&
  (e.compactSeqs===undefined||e.compactSeqs===null||Array.isArray(e.compactSeqs)&&e.compactSeqs.length<=PRIVATE_CONVERSATION_MAX_SEGMENTS*120&&e.compactSeqs.every(seq))&&typeof e.compactError==='boolean'
}
function validScan(scan,d=null){
 const legacy=scan?.complete===undefined,complete=scan?.complete===true
 if(!scan||typeof scan!=='object'||(!legacy&&typeof scan.complete!=='boolean')||!isDigest(scan.policy)||!isDigest(scan.scope)||!seq(scan.floor)||!seq(scan.cut)||!seq(scan.before)||
  (complete?scan.before!==scan.floor:scan.before<=scan.floor)||scan.before>scan.cut||
  !Array.isArray(scan.events)||!scan.events.length||scan.events.length>MAX_SCAN_EVENTS||!Array.isArray(scan.pages)||!scan.pages.length||scan.pages.length>MAX_SCAN_EVENTS||!isDigest(scan.digest)||
  scan.events.some((e,i)=>!validReducedEvent(e)||e.seq!==scan.before+i)||scan.events.at(-1)?.seq!==scan.cut)return false
 if(d&&(scan.policy!==d.policy||scan.scope!==d.scope||scan.floor!==d.floor))return false
 let next=scan.before,offset=0
 for(const page of scan.pages){
  if(!page||!seq(page.firstSeq)||!seq(page.beforeSeq)||!seq(page.count)||page.firstSeq!==next||page.beforeSeq<=page.firstSeq||page.count!==page.beforeSeq-page.firstSeq||page.count>PRIVATE_CONVERSATION_MAX_SEGMENTS*120||!isDigest(page.digest))return false
  const rows=scan.events.slice(offset,offset+page.count)
  if(rows.length!==page.count||digest([scan.cut,page.beforeSeq,rows])!==page.digest)return false
  offset+=page.count;next=page.beforeSeq
 }
 const expected=legacy?digest([scan.policy,scan.scope,scan.floor,scan.cut,scan.before,scan.events,scan.pages]):digest([scan.policy,scan.scope,scan.floor,scan.cut,scan.before,scan.events,scan.pages,scan.complete])
 return offset===scan.events.length&&next===scan.cut+1&&scan.pages[0].firstSeq===scan.before&&
  Buffer.byteLength(JSON.stringify(scan),'utf8')<=MAX_SCAN_JSON_BYTES&&scan.digest===expected
}
function valid(d){
 return d?.version===1&&(d.policy===null&&d.scope===null||isDigest(d.policy)&&isDigest(d.scope))&&seq(d.floor)&&seq(d.uncertain)&&seq(d.closedAdmitted)&&seq(d.closedNoMemory)&&Array.isArray(d.turns)&&Array.isArray(d.fences)&&
  (d.scan===undefined||d.scan===null||validScan(d.scan,d))&&
  d.turns.every(r=>isDigest(r.key)&&seq(r.from)&&seq(r.through)&&r.from>=d.floor&&r.through>=r.from&&outcomes.includes(r.state)&&Array.isArray(r.sources)&&r.sources.every(isDigest)&&(r.proofs===undefined||r.state==='queued'&&validProofs(r.proofs))&&(r.receipts===undefined||r.state==='attempted'&&validProofs(r.receipts)))&&
  (d.closedQueued===undefined||Array.isArray(d.closedQueued)&&d.closedQueued.length<=d.uncertain&&d.closedQueued.every(r=>isDigest(r.key)&&validProofs(r.proofs))&&new Set(d.closedQueued.map(r=>r.key)).size===d.closedQueued.length)&&
  (d.closedReceipts===undefined||Array.isArray(d.closedReceipts)&&d.closedReceipts.length<=d.uncertain&&d.closedReceipts.every(r=>isDigest(r.key)&&validProofs(r.proofs))&&new Set(d.closedReceipts.map(r=>r.key)).size===d.closedReceipts.length)&&
  d.fences.every(r=>isDigest(r.source)&&seq(r.until)&&r.until>=d.floor)&&new Set(d.turns.map(r=>r.key)).size===d.turns.length&&new Set(d.fences.map(r=>r.source)).size===d.fences.length
}
export function createMainSessionRecovery({dataDir}={}){
 const file=join(dataDir,MAIN_SESSION_RECOVERY_FILE)
 const decode=raw=>{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('history-ledger-invalid')
  if(raw.scanStorage===undefined)return raw // v1 plain JSON remains readable
  const stored=raw.scanStorage
  // The marker makes pre-compression readers reject the ledger rather than
  // silently treating a compressed, non-null scan as an empty checkpoint.
  if(raw.scan?.encoding!==SCAN_STORAGE_ENCODING||Object.keys(raw.scan).length!==1||stored?.encoding!==SCAN_STORAGE_ENCODING||typeof stored.data!=='string'||stored.data.length>Math.ceil(MAX_SCAN_COMPRESSED_BYTES*4/3)||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(stored.data))throw Error('history-ledger-invalid')
  try{
   const packed=Buffer.from(stored.data,'base64')
   if(!packed.length||packed.length>MAX_SCAN_COMPRESSED_BYTES||packed.toString('base64')!==stored.data)throw Error('history-ledger-invalid')
   const json=gunzipSync(packed,{maxOutputLength:MAX_SCAN_JSON_BYTES}).toString('utf8')
   const scan=JSON.parse(json)
   const d={...raw,scan};delete d.scanStorage
   return d
  }catch(error){throw Error('history-ledger-invalid',{cause:error})}
 }
 const encode=d=>{
  if(!d.scan)return d
  const json=JSON.stringify(d.scan),raw=Buffer.from(json,'utf8')
  if(raw.length>MAX_SCAN_JSON_BYTES)throw Error('history-ledger-full')
  const packed=gzipSync(raw,{level:6,mtime:0})
  if(packed.length>MAX_SCAN_COMPRESSED_BYTES)throw Error('history-ledger-full')
  const {scan,...rest}=d
  return {...rest,scan:{encoding:SCAN_STORAGE_ENCODING},scanStorage:{encoding:SCAN_STORAGE_ENCODING,data:packed.toString('base64')}}
 }
 // A newly opened ledger may be the visible replacement from an interrupted
 // writer. Confirm on the first transaction and after our own post-rename IO
 // failure, never by rewriting an already visible checkpoint.
 let needsConfirmation=true,replacedUnconfirmed=false
 const ioFailure=error=>Object.assign(Error('history-ledger-write-unavailable',{cause:error}),{code:'HISTORY_LEDGER_IO_RETRY',checkpointReplaced:error?.checkpointReplaced===true})
 const readSnapshot=()=>{let st;try{st=lstatSync(file)}catch(e){if(e?.code==='ENOENT')return {data:empty(),exists:false};throw e}
  if(!st.isFile()||st.isSymbolicLink()||st.size>MAX_BYTES)throw Error('history-ledger-unsafe')
  const d=decode(JSON.parse(readFileSync(file,'utf8')));if(!valid(d))throw Error('history-ledger-invalid');return {data:d,exists:true}}
 const save=d=>{if(!valid(d))throw Error('history-ledger-invalid');const text=JSON.stringify(encode(d))+'\n';if(Buffer.byteLength(text)>MAX_BYTES)throw Error('history-ledger-full')
  try{writeDurableCheckpoint(file,text);needsConfirmation=false;replacedUnconfirmed=false}
  catch(error){if(error?.checkpointReplaced===true){needsConfirmation=true;replacedUnconfirmed=true}throw ioFailure(error)}}
 const transact=fn=>{assertColdRestoreClear(dataDir);return withDurableFileLock(file+'.lock',()=>{
  const {data:d,exists}=readSnapshot()
  if(needsConfirmation){
   if(!exists&&replacedUnconfirmed)throw ioFailure(Error('history-ledger-missing-replacement'))
   if(exists)try{confirmDurableCheckpoint(file)}catch(error){throw ioFailure(error)}
   needsConfirmation=false;replacedUnconfirmed=false
  }
  const next=fn(d);if(next&&next!==d)save(next);return next||d
 })}
 const same=(d,k)=>Boolean(k&&d.policy===k.policy&&d.scope===k.scope)
 const mutate=(k,fn)=>transact(d=>{if(!same(d,k))throw Error('history-scope-changed');return fn(d)})
 const bind=(k,at)=>transact(d=>{if(same(d,k)){if(at<d.floor||d.scan&&at<d.scan.cut+1||d.turns.some(r=>r.through>=at)||d.fences.some(r=>r.until>at))throw Error('history-sequence-regressed');return d}return {...empty(),...k,floor:at}})
 const invalidate=policy=>transact(d=>d.scope===null||policy&&d.policy===policy?d:empty())
 // Inspection stays read-only, and cannot grant a receipt while the last
 // replacement has not been confirmed by a serialized transaction.
 const confirm=k=>{if(needsConfirmation)mutate(k,d=>d)}
 const inspect=k=>{if(needsConfirmation)throw ioFailure(Error('history-ledger-confirmation-pending'));const {data:d}=readSnapshot();if(!same(d,k))throw Error('history-scope-changed');return d}
 const saveCheckpoint=(k,scan)=>mutate(k,d=>{
  if(!validScan(scan,d))throw Error('history-checkpoint-invalid')
  if(d.scan){
   if(scan.cut!==d.scan.cut||scan.floor!==d.scan.floor||scan.before>=d.scan.before||scan.events.length<=d.scan.events.length)throw Error('history-checkpoint-regressed')
   const oldEvents=scan.events.slice(-d.scan.events.length),oldPages=scan.pages.slice(-d.scan.pages.length)
   if(digest(oldEvents)!==digest(d.scan.events)||digest(oldPages)!==digest(d.scan.pages))throw Error('history-checkpoint-forked')
  }
  return {...d,scan}
 })
 const clearCheckpoint=(k,cut)=>mutate(k,d=>d.scan?.cut===cut?{...d,scan:null}:d)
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
 const finish=(k,batches,states,proofs=[])=>mutate(k,d=>{
  const keys=new Map(batches.map((b,i)=>[turnKey(b),{state:states[i]||'unknown',proofs:proofs[i]}]));let changed=false
  const turns=d.turns.map(r=>{
   if(!keys.has(r.key)||r.state!=='attempted')return r
   const result=keys.get(r.key),{receipts:prior,...row}=r
   if(result.state==='queued'&&validProofs(result.proofs)){changed=true;return {...row,state:'queued',proofs:result.proofs}}
   // Reuse the existing attempted/partial receipt representation for an
   // orderly mixed outcome as well as the crash window.
   if(['unknown','queued','attempted'].includes(result.state)){
    const receipts=[...new Set([...(prior||[]),...(validProofs(result.proofs)?result.proofs:[])])]
    if(receipts.length){if(receipts.length===(prior||[]).length)return r;changed=true;return {...row,state:'attempted',receipts}}
   }
   if(result.state===r.state&&prior===undefined)return r
   changed=true;return {...row,state:result.state}
  })
  return changed?{...d,turns}:d
 })
 // A crash can occur after the shared memory outbox durably admits one or
 // more exact proposals but before this replay ledger stores the final turn
 // outcome. Attach only opaque, source-matched fingerprints; keep the turn
 // attempted/uncertain so partial receipts never certify the whole turn.
 const attachReceipts=(k,key,proofs)=>mutate(k,d=>{
  if(!isDigest(key)||!validProofs(proofs))throw Error('history-receipt-invalid')
  let changed=false
  const turns=d.turns.map(r=>{
   if(r.key!==key||r.state!=='attempted')return r
   const merged=[...new Set([...(r.receipts||[]),...proofs])]
   if(merged.length===(r.receipts||[]).length)return r
   changed=true;return {...r,receipts:merged}
  })
  return changed?{...d,turns}:d
 })
 const retry=(k,batches)=>mutate(k,d=>{const keys=new Set(batches.map(turnKey));if(batches.some(b=>!d.turns.some(r=>r.key===turnKey(b)&&r.state==='attempted')))throw Error('history-attempt-changed');return {...d,turns:d.turns.filter(r=>!keys.has(r.key)||r.key===turnKey(batches[0])).map(r=>r.key===turnKey(batches[0])?{...r,state:'retry-single'}:r)}})
 // Only a verified contiguous prefix may be closed. Fences are no longer
 // needed once the prefix is permanently below the replay floor.
 const advance=(k,floor)=>mutate(k,d=>{if(!seq(floor)||floor<d.floor||d.turns.some(r=>r.from<floor&&r.through>=floor))throw Error('history-floor-invalid');if(floor===d.floor)return d
  let scan=d.scan||null
  if(scan){
   if(!scan.complete)throw Error('history-floor-invalid')
   const kept=scan.events.filter(e=>e.seq>=floor)
   if(!kept.length||floor>scan.cut)scan=null
   else{
    let offset=0;const pages=[]
    for(const page of scan.pages){
     const rows=scan.events.slice(offset,offset+page.count);offset+=page.count
     const retained=rows.filter(e=>e.seq>=floor)
     if(retained.length)pages.push({...page,firstSeq:retained[0].seq,count:retained.length,digest:digest([scan.cut,page.beforeSeq,retained])})
    }
    const next={...scan,floor,before:kept[0].seq,events:kept,pages}
    next.digest=digest([next.policy,next.scope,next.floor,next.cut,next.before,next.events,next.pages,next.complete])
    if(!validScan(next,{...d,floor}))throw Error('history-checkpoint-invalid')
    scan=next
   }
  }
  const old=d.turns.filter(r=>r.through<floor),queued=old.filter(r=>r.state==='queued'&&validProofs(r.proofs)).map(({key,proofs})=>({key,proofs})),receipts=old.filter(r=>r.state==='attempted'&&validProofs(r.receipts)).map(({key,receipts})=>({key,proofs:receipts}))
  return {...d,floor,scan,turns:d.turns.filter(r=>r.through>=floor),fences:d.fences.filter(r=>r.until>=floor),uncertain:d.uncertain+old.filter(r=>['attempted','unknown','queued','retry-single'].includes(r.state)).length,closedAdmitted:d.closedAdmitted+old.filter(r=>r.state==='admitted').length,closedNoMemory:d.closedNoMemory+old.filter(r=>r.state==='no-memory').length,...(queued.length?{closedQueued:[...(d.closedQueued||[]),...queued]}:{}),...(receipts.length?{closedReceipts:[...(d.closedReceipts||[]),...receipts]}:{})}
 })
 // Preserve each exact confirmed write as a historical receipt, not a
 // surviving memory. The remaining fingerprints are the unresolved set.
 // No replay floor moves backwards and no unknown becomes admitted without
 // all of its original queued proposals having been positively confirmed.
 const confirmClosedQueued=(k,fingerprints)=>mutate(k,d=>{
  const confirmed=new Set(fingerprints),rows=d.closedQueued||[],remaining=[],partial=d.closedReceipts||[]
  let changed=false,count=0
  for(const row of rows){
   const proofs=row.proofs.filter(p=>!confirmed.has(p))
   if(proofs.length!==row.proofs.length)changed=true
   if(!proofs.length)count++
   else remaining.push(proofs.length===row.proofs.length?row:{...row,proofs})
  }
  const closedReceipts=partial.flatMap(row=>{const proofs=row.proofs.filter(p=>!confirmed.has(p));if(proofs.length!==row.proofs.length)changed=true;return proofs.length?[proofs.length===row.proofs.length?row:{...row,proofs}]:[]})
  // The same exact receipt can settle an open queued row before its replay
  // floor advances. Partial receipts attached to attempted rows are cleared
  // independently, but never turn an uncertain turn into an admitted one.
  const turns=d.turns.map(r=>{
   if(r.state==='attempted'&&validProofs(r.receipts)){
    const receipts=r.receipts.filter(p=>!confirmed.has(p));if(receipts.length===r.receipts.length)return r
    changed=true;const {receipts:_,...row}=r;return receipts.length?{...r,receipts}:{...row}
   }
   if(r.state!=='queued'||!validProofs(r.proofs))return r
   const proofs=r.proofs.filter(p=>!confirmed.has(p))
   if(proofs.length===r.proofs.length)return r
   changed=true;if(proofs.length)return {...r,proofs}
   const {proofs:_,...row}=r;return {...row,state:'admitted'}
  })
  if(count>d.uncertain)throw Error('history-settlement-invalid')
  if(!changed)return d
  return {...d,turns,closedQueued:remaining,closedReceipts,uncertain:d.uncertain-count,closedAdmitted:d.closedAdmitted+count}
 })
 const fence=(k,source,until)=>mutate(k,d=>{if(!isDigest(source)||!seq(until)||until<d.floor)throw Error('history-source-invalid');return {...d,fences:[...d.fences.filter(r=>r.source!==source),{source,until:Math.max(until,d.fences.find(r=>r.source===source)?.until||0)}]}})
 return {file,bind,invalidate,inspect,confirm,saveCheckpoint,clearCheckpoint,blocked,hasFence,isRetry,claim,exclude,finish,attachReceipts,retry,advance,fence,confirmClosedQueued}
}

/** Host controller exposes backwards pages pinned to one inclusive cursor.
 * Validate every sequence before deriving minimal references. Keep at most
 * one existing segment window; oversized/unavailable history stays unknown. */
export async function readMainSessionRecovery({binding,floor,cut,readPage,isCurrent,signal,captureBatch=null,captureBatches=null,captureReport=null,captureText=true,checkpoint=null,onCheckpoint=null,captureOwnerExpressions=null}){
 const fail=reason=>({ok:false,reason})
 if(typeof readPage!=='function'||!seq(floor)||!seq(cut)||floor<binding.session.inheritedEventCount)return fail('history-unavailable')
 if(cut<floor)return {ok:true,batches:[],excluded:[],safeFloor:floor}
 const scope=recoveryScope(binding)
 if(captureBatch&&captureBatches!==null||captureBatches!==null&&!Array.isArray(captureBatches))return fail('source-unavailable')
 const captureRows=captureBatch?[captureBatch]:Array.isArray(captureBatches)?captureBatches:[]
 // Notification recovery is an exact read-only claim lookup, not a memory
 // replay or checkpoint advancement. Never use reduced legacy checkpoints
 // which lack the original text-presence fact.
 const ownerCapture=Array.isArray(captureOwnerExpressions)?captureOwnerExpressions:null
 if(captureOwnerExpressions!==null&&(!ownerCapture?.length||checkpoint||captureBatch||captureBatches||captureReport||
   ownerCapture.some(r=>!nonempty(r?.notificationId)||!seq(r.notificationFromSeq)||r.notificationFromSeq<floor||r.notificationFromSeq>cut)||
   new Set(ownerCapture.map(r=>r.notificationId)).size!==ownerCapture.length))return fail('source-unavailable')
 const ownerInputs=new Map(),ownerMatches=new Map(),ownerProofs=[]
 const ownerWanted=new Map((ownerCapture||[]).map(r=>[r.notificationId,r]))

 const checkpointCanServeCapture=Boolean(checkpoint?.complete&&!captureReport)
 if(!scope||checkpoint&&(!validScan(checkpoint)||checkpoint.policy!==scope.policy||checkpoint.scope!==scope.scope||checkpoint.floor!==floor||checkpoint.cut>cut||checkpoint.cut!==cut&&!checkpointCanServeCapture||!checkpoint.complete&&(captureRows.length||captureReport)))return fail('history-checkpoint-invalid')
 const pages=[];const pageMeta=[];let before=checkpoint?.complete?floor:checkpoint?.before??cut+1,events=0
 // Only exact already-admitted turns may request ephemeral source text.
 // A completed digest-only scan can be reused: read only pages containing
 // those exact source references, plus the small tail appended after its cut.
 const refsByBatch=captureRows.map(batch=>Array.isArray(batch?.sources)?batch.sources.filter(s=>s.kind==='user'||s.kind==='assistant'):[])
 const refs=refsByBatch.flat(),wanted=new Map()
 for(let batchIndex=0;batchIndex<refsByBatch.length;batchIndex++)for(const source of refsByBatch[batchIndex])wanted.set(source.seq,{source,batchIndex})
 const captured=new Map(),reportMatches=[];const charsByBatch=refsByBatch.map(()=>0)
 if(refsByBatch.some(rows=>rows.length>PRIVATE_CONVERSATION_MAX_TURNS)||wanted.size!==refs.length)return fail('source-unavailable')
 const reduceEvent=e=>{
  const d=e.data,m=e.type==='user/message'?d:e.type==='assistant/message'?d?.message:null
  const msg=m&&typeof m.id==='string'?{id:m.id,role:m.role,kind:m.source?.kind,owner:m.source?.principal===undefined,technicalContext:isMainSessionTechnicalContext(m),textDigest:sourceTextDigest(m),attachmentDigest:sourceAttachmentDigest(m)}:null
  const tool=d?.message
  const toolCall=e.type==='tool/call'&&nonempty(d?.callId)&&nonempty(d?.name)?{callId:d.callId,name:d.name}:null
  const toolResult=e.type==='tool/result'&&nonempty(tool?.id)&&tool.source?.kind==='tool'&&nonempty(tool.source.callId)&&(tool.role==='tool'&&tool.toolCallId===tool.source.callId||tool.role==='user'&&tool.toolCallId===undefined)?{id:tool.id,role:tool.role,kind:'tool',callId:tool.source.callId,toolCallId:tool.toolCallId,reportedError:typeof tool.isError==='boolean'?tool.isError:null,attachmentDigest:sourceAttachmentDigest(tool)}:null
  return {seq:e.seq,time:e.time,type:e.type,op:e.surfaceOp,...(seq(d?.turn)?{turn:d.turn}:{}),...(seq(d?.step)?{step:d.step}:{}),reason:d?.reason?.kind,interrupted:d?.interrupted===true,inherited:d?.inherited===true,msg,toolCall,toolResult,
   compactId:e.type==='user/message'&&m?.source?.kind==='compact-checkpoint'?m.source.compactionId:d?.compactionId,
   compactRange:e.type==='compaction/summary'?d?.shadowedRange:null,
   compactSeqs:e.type==='compaction/summary'&&Array.isArray(d?.shadowedSeqs)&&d.shadowedSeqs.length<=PRIVATE_CONVERSATION_MAX_SEGMENTS*120?d.shadowedSeqs:null,
   compactError:e.type==='compaction/end'&&d?.error!==undefined}
 }
 const captureEvent=e=>{
  const m=e.type==='user/message'?e.data:e.type==='assistant/message'?e.data?.message:null
  if(ownerCapture&&(e.type==='user/message'||e.type==='assistant/message')){
   ownerInputs.set(e.seq,ownerExpressionEvent(e))
   if(ownerWanted.has(m?.id))ownerMatches.set(m.id,(ownerMatches.get(m.id)||0)+1)
  }
  if(!m)return true
  const reduced=reduceEvent(e),msg=reduced.msg
  if(captureReport&&msg?.id===captureReport.id)reportMatches.push({seq:e.seq,exact:e.type==='user/message'&&e.surfaceOp==='append'&&msg.technicalContext&&msg.kind===captureReport.sourceKind&&msg.textDigest===captureReport.digest&&msg.attachmentDigest===undefined})
  const wantedRow=wanted.get(e.seq),ref=wantedRow?.source
  if(ref&&msg?.id===ref.messageId&&msg.role===ref.kind&&msg.kind===(ref.kind==='user'?'user':'model')&&(ref.kind!=='user'||msg.owner)&&e.surfaceOp==='append'&&msg.textDigest===ref.textDigest&&msg.attachmentDigest===ref.attachmentDigest&&e.time===ref.time){
   if(captureText){const text=messageText(m),batchIndex=wantedRow.batchIndex;charsByBatch[batchIndex]+=text.length
    if(text.length>PRIVATE_CONVERSATION_MAX_MESSAGE_CHARS||charsByBatch[batchIndex]>PRIVATE_CONVERSATION_MAX_CHARS)return false
    captured.set(e.seq,{source:ref,role:ref.kind,text})
   }else captured.set(e.seq,{source:ref,role:ref.kind})
  }
  return true
 }
 // A completed scan is a durable proof of the older fixed range. When newer
 // native-compaction events have been appended, extend that proof from the
 // old cut only; never restart a long scan from its beginning.
 const checkpointTailPages=new Map()
 if(checkpoint?.complete){
  if(checkpoint.cut<cut){
   const oldCut=checkpoint.cut,tailPagesDescending=[];let tailBefore=cut+1,tailPageCount=0
   while(tailBefore>oldCut+1&&tailPageCount<PRIVATE_CONVERSATION_MAX_SEGMENTS){
    if(!isCurrent()||signal?.aborted)return fail('history-scope-changed')
    let page;try{page=await readPage({address:{kind:'session',sessionId:binding.session.id},throughSeq:cut,beforeSeq:tailBefore,maxMessages:50},signal)}catch{return fail('history-unavailable')}
    if(!isCurrent()||signal?.aborted)return fail('history-scope-changed')
    if(page?.cursor!==cut||typeof page.hasMore!=='boolean'||!Array.isArray(page.records)||!page.records.length||page.records.length>PRIVATE_CONVERSATION_MAX_SEGMENTS*120)return fail('history-gap')
    const pageBefore=tailBefore;let expected=tailBefore-page.records.length
    if(expected<0)return fail('history-gap')
    const reduced=[]
    for(const record of page.records){
     const e=record?.event;if(record?.type!=='event'||!seq(e?.seq)||e.seq!==expected++||!seq(e.time)||typeof e.type!=='string')return fail('history-gap')
     if(e.seq>oldCut)reduced.push(reduceEvent(e))
    }
    if(expected!==pageBefore)return fail('history-gap')
    if(reduced.length){
     const firstSeq=reduced[0].seq
     if(pageBefore-firstSeq!==reduced.length)return fail('history-gap')
     const meta={firstSeq,beforeSeq:pageBefore,count:reduced.length,digest:digest([cut,pageBefore,reduced])}
     tailPagesDescending.push({meta,records:page.records})
     checkpointTailPages.set(pageBefore,page.records)
    }
    const nextBefore=page.records[0].event.seq
    if(nextBefore>=tailBefore)return fail('history-gap')
    tailBefore=nextBefore;tailPageCount++
    if(tailBefore>oldCut+1&&!page.hasMore)return fail('history-gap')
   }
   if(tailBefore>oldCut+1)return fail('history-window-too-large')
   const tailPages=tailPagesDescending.reverse(),tailEvents=tailPages.flatMap(row=>row.meta.count?row.records.map(r=>r.event).filter(e=>e.seq>oldCut).map(reduceEvent):[])
   if(tailEvents.length!==cut-oldCut||tailEvents[0]?.seq!==oldCut+1||tailEvents.at(-1)?.seq!==cut)return fail('history-gap')
   const oldPages=[];let offset=0
   for(const meta of checkpoint.pages){
    const rows=checkpoint.events.slice(offset,offset+meta.count);offset+=meta.count
    oldPages.push({...meta,digest:digest([cut,meta.beforeSeq,rows])})
   }
   const extended={...checkpoint,cut,events:[...checkpoint.events,...tailEvents],pages:[...oldPages,...tailPages.map(row=>row.meta)]}
   extended.digest=digest([extended.policy,extended.scope,extended.floor,extended.cut,extended.before,extended.events,extended.pages,extended.complete])
   if(!validScan(extended))return fail('history-checkpoint-invalid')
   checkpoint=extended
  }
  before=floor
  // A completed checkpoint contains only digests and references. Fetch the
  // exact original host pages needed for the admitted source text, verify each
  // page against that checkpoint, and expose text only to this caller.
  if(captureRows.length){
   const needed=new Map()
   for(const ref of refs){
    const meta=checkpoint.pages.find(row=>ref.seq>=row.firstSeq&&ref.seq<row.beforeSeq)
    if(!meta)return fail('source-unavailable')
    needed.set(meta.beforeSeq,meta)
   }
   for(const [pageBefore,meta] of needed){
    if(!isCurrent()||signal?.aborted)return fail('history-scope-changed')
    let records=checkpointTailPages.get(pageBefore)
    if(!records){
     let page;try{page=await readPage({address:{kind:'session',sessionId:binding.session.id},throughSeq:cut,beforeSeq:pageBefore,maxMessages:50},signal)}catch{return fail('history-unavailable')}
     if(!isCurrent()||signal?.aborted)return fail('history-scope-changed')
     if(page?.cursor!==cut||typeof page.hasMore!=='boolean'||!Array.isArray(page.records)||!page.records.length)return fail('history-gap')
     records=page.records
    }
    let expected=pageBefore-records.length
    if(expected<0)return fail('history-gap')
    const reduced=[]
    for(const record of records){
     const e=record?.event;if(record?.type!=='event'||!seq(e?.seq)||e.seq!==expected++||!seq(e.time)||typeof e.type!=='string')return fail('history-gap')
     // A host page may straddle the previous cut (or a trimmed floor).
     // Compare only the checked page's exact interval; the older overlap
     // already has its own independent digest and is not tail evidence.
     if(e.seq>=meta.firstSeq&&e.seq<pageBefore){reduced.push(reduceEvent(e));if(!captureEvent(e))return fail('source-unavailable')}
    }
    if(expected!==pageBefore||reduced.length!==meta.count||reduced[0]?.seq!==meta.firstSeq||digest([cut,pageBefore,reduced])!==meta.digest)return fail('history-gap')
   }
  }
 }
 for(let i=0;before>floor&&i<PRIVATE_CONVERSATION_MAX_SEGMENTS;i++){
  if(!isCurrent()||signal?.aborted)return fail('history-scope-changed')
  let page;try{page=await readPage({address:{kind:'session',sessionId:binding.session.id},throughSeq:cut,beforeSeq:before,maxMessages:50},signal)}catch(error){
   if(!checkpoint&&!captureRows.length&&!captureReport&&!ownerCapture&&/unsupported|not supported/i.test(String(error?.message||'')))return {ok:true,batches:[],excluded:[],safeFloor:cut+1,unsupported:true}
   return fail('history-unavailable')
  }
  if(!isCurrent()||signal?.aborted)return fail('history-scope-changed')
  if(page?.unsupported===true||page?.error==='unsupported'){
   if(!checkpoint&&!captureRows.length&&!captureReport&&!ownerCapture)return {ok:true,batches:[],excluded:[],safeFloor:cut+1,unsupported:true}
   return fail('history-unavailable')
  }
  if(page?.cursor!==cut||typeof page.hasMore!=='boolean'||!Array.isArray(page.records)||!page.records.length||page.records.length>PRIVATE_CONVERSATION_MAX_SEGMENTS*120)return fail('history-gap')
  const pageBefore=before;let expected=before-page.records.length
  if(expected<0)return fail('history-gap')
  const reduced=[]
  for(const record of page.records){
   const e=record?.event;if(record?.type!=='event'||!seq(e?.seq)||e.seq!==expected++||!seq(e.time)||typeof e.type!=='string')return fail('history-gap')
   if(e.seq<floor)continue
   if(!captureEvent(e))return fail('source-unavailable')
   reduced.push(reduceEvent(e))
  }
  if(expected!==before)return fail('history-gap')
  if(reduced.length){const firstSeq=reduced[0].seq;if(pageBefore-firstSeq!==reduced.length)return fail('history-gap');pageMeta.push({firstSeq,beforeSeq:pageBefore,count:reduced.length,digest:digest([cut,pageBefore,reduced])})}
  before=page.records[0].event.seq;events+=reduced.length
  if(events>PRIVATE_CONVERSATION_MAX_SEGMENTS*120)return fail('history-window-too-large')
  pages.push(reduced)
  if(before>floor&&!page.hasMore)return fail('history-gap')
 }
 if(before>floor){
  if(captureRows.length||captureReport||ownerCapture||typeof onCheckpoint!=='function')return fail('history-window-too-large')
  const olderEvents=pages.reverse().flat(),olderPages=pageMeta.reverse()
  const next={policy:scope.policy,scope:scope.scope,floor,cut,before,complete:false,events:[...olderEvents,...(checkpoint?.events||[])],pages:[...olderPages,...(checkpoint?.pages||[])]}
  next.digest=digest([next.policy,next.scope,next.floor,next.cut,next.before,next.events,next.pages,next.complete])
  if(!validScan(next)||onCheckpoint(next)!==true)return fail('history-checkpoint-full')
  return {ok:false,reason:'history-scan-pending',checkpointSaved:true,scannedPages:pageMeta.length,scannedEvents:events,nextBefore:before,cut}
 }
 const batches=[],replaced=new Set(),nativeShadowed=new Set(),lineage=new Map(),surface=[],prefixReplacements=new Set(),excluded=[],calls=new Map();let turn=null,step=null,safeFloor=cut+1
 const ordered=checkpoint?.complete?checkpoint.events:[...pages.slice().reverse().flat(),...(checkpoint?.events||[])],native=new Map(),open=new Map()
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
   turn={fromSeq:e.seq,turn:e.turn,sources:[],invalid:false,...(ownerCapture?{ownerExpression:newOwnerExpression()}:{})};step=null;calls.clear();continue
  }
  if(!turn)continue // initial floor may bisect a pre-upgrade turn
  if(ownerCapture&&e.op?.op==='replace')turn.ownerExpression.invalid=turn.ownerExpression.processingInvalid=true
  if(e.type==='turn/end'){
   if(e.turn!==turn.turn)return fail('history-gap')
   if(ownerCapture&&e.reason==='completed'){
    const x=turn.ownerExpression,expression=ownerExpressionProof(x)
    const proofs=expression?[{...expression,notificationSeq:x.notificationSeq}]:ownerProcessingProofs(x)
    for(const proof of proofs){
     const claim=ownerWanted.get(proof.notificationId)
     if(claim&&proof.sourceKind==='dafeiyu-life-owner-chat'&&turn.fromSeq>=claim.notificationFromSeq)
      ownerProofs.push({...proof,notificationFromSeq:claim.notificationFromSeq,turn:turn.turn,fromSeq:turn.fromSeq,throughSeq:e.seq,observedAt:e.time,
       assistantSeqs:x.assistantSeqs,processingSeqs:proof.processing?[...x.processingInputs.values()]:[]})
    }
   }
   if(e.reason==='completed'&&!turn.invalid&&turn.sources.some(r=>r.kind==='user')&&turn.sources.some(r=>r.kind==='assistant')){
    const {invalid,ownerExpression,...batch}=turn;batches.push(Object.freeze({...batch,throughSeq:e.seq,historical:true,sources:Object.freeze(batch.sources)}))
   }else if(e.reason==='completed')excluded.push({fromSeq:turn.fromSeq,throughSeq:e.seq})
   turn=null;step=null;continue
  }
  if(ownerCapture)applyOwnerExpressionEvent(turn.ownerExpression,ownerInputs.get(e.seq)||e,turn.turn,step)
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
 if(checkpoint&&!checkpoint.complete&&safeFloor===cut+1&&typeof onCheckpoint==='function'){
  const allEvents=[...[...pages].reverse().flat(),...checkpoint.events],allPages=[...[...pageMeta].reverse(),...checkpoint.pages]
  const complete={policy:scope.policy,scope:scope.scope,floor,cut,before:floor,complete:true,events:allEvents,pages:allPages}
  complete.digest=digest([complete.policy,complete.scope,complete.floor,complete.cut,complete.before,complete.events,complete.pages,complete.complete])
  if(!onCheckpoint(complete))return fail('history-checkpoint-full')
 }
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
 if(ownerCapture){
  // A duplicate ID, generic replacement or incomplete turn cannot settle
  // the original claim. A mixed turn can only prove processing. Native compaction alone does not erase an
  // observed historical fact; subsequent recollection still uses the live
  // surface recheck, not historical message text.
  const expressions=ownerProofs.filter(p=>ownerMatches.get(p.notificationId)===1&&
   !replaced.has(p.notificationSeq)&&!p.assistantSeqs.some(n=>replaced.has(n))&&!p.processingSeqs.some(n=>replaced.has(n)))
   .map(({notificationSeq,assistantSeqs,processingSeqs,...proof})=>proof.processing?{...proof,notificationSeq}:proof)
  return {ok:true,expressions}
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
  const batchRefs=refsByBatch[0]||[],textRefs=match?.sources.filter(s=>s.kind==='user'||s.kind==='assistant')||[]
  if(!match||textRefs.length!==batchRefs.length||!batchRefs.every((ref,i)=>textRefs[i].seq===ref.seq&&textRefs[i].messageId===ref.messageId&&textRefs[i].textDigest===ref.textDigest&&textRefs[i].attachmentDigest===ref.attachmentDigest&&captured.has(ref.seq))||!batchRefs.some(ref=>nativeShadowed.has(ref.seq)))return fail('source-unavailable')
  return {ok:true,safeFloor,batches:retained,messages:batchRefs.map(ref=>captured.get(ref.seq)),shadowed:batchRefs.filter(ref=>nativeShadowed.has(ref.seq)).map(ref=>ref.seq)}
 }
 if(captureBatches){
  const captures=[]
  for(let i=0;i<captureBatches.length;i++){
   const batch=captureBatches[i],batchRefs=refsByBatch[i]||[]
   const match=retained.find(row=>row.fromSeq===batch.fromSeq&&row.throughSeq===batch.throughSeq&&row.turn===batch.turn)
   const textRefs=match?.sources.filter(source=>source.kind==='user'||source.kind==='assistant')||[]
   if(!match||textRefs.length!==batchRefs.length||!batchRefs.every((ref,j)=>textRefs[j]?.seq===ref.seq&&textRefs[j]?.messageId===ref.messageId&&textRefs[j]?.textDigest===ref.textDigest&&textRefs[j]?.attachmentDigest===ref.attachmentDigest&&captured.has(ref.seq)))return fail('source-unavailable')
   captures.push({fromSeq:batch.fromSeq,throughSeq:batch.throughSeq,turn:batch.turn,messages:batchRefs.map(ref=>captured.get(ref.seq)),shadowed:batchRefs.filter(ref=>nativeShadowed.has(ref.seq)).map(ref=>ref.seq)})
  }
  return {ok:true,safeFloor,batches:retained,captures,excluded}
 }
 return {ok:true,safeFloor,batches:retained,excluded}
}
