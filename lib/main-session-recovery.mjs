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
import {PRIVATE_CONVERSATION_MAX_SEGMENTS} from './private-conversation-limits.mjs'

export const MAIN_SESSION_RECOVERY_FILE='main-session-recovery-v1.json'
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const isDigest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const seq=x=>Number.isSafeInteger(x)&&x>=0
const nonempty=value=>typeof value==='string'&&value.length>0
const outcomes=['attempted','admitted','no-memory','unknown','queued','retry-single']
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
export const messageText=m=>Array.isArray(m?.content)?m.content.filter(p=>p?.type==='text'&&typeof p.text==='string').map(p=>p.text).join('\n'):null
export const sourceTextDigest=m=>{const text=messageText(m);return text===null?null:digest(text)}
const sourceIds=b=>b.sources.filter(s=>s.kind==='user').map(s=>mainSessionSourceIdentity(s.accountTag,s.sessionId,s.messageId))
const turnKey=b=>digest([b.fromSeq,b.throughSeq,b.turn,sourceIds(b)])
function valid(d){
 return d?.version===1&&(d.policy===null&&d.scope===null||isDigest(d.policy)&&isDigest(d.scope))&&seq(d.floor)&&seq(d.uncertain)&&seq(d.closedAdmitted)&&seq(d.closedNoMemory)&&Array.isArray(d.turns)&&Array.isArray(d.fences)&&
  d.turns.every(r=>isDigest(r.key)&&seq(r.from)&&seq(r.through)&&r.from>=d.floor&&r.through>=r.from&&outcomes.includes(r.state)&&Array.isArray(r.sources)&&r.sources.every(isDigest))&&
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
  const rows=ranges.filter(b=>b.fromSeq>=d.floor&&!d.turns.some(r=>r.from<=b.throughSeq&&r.through>=b.fromSeq))
  return rows.length?{...d,turns:[...d.turns,...rows.map(b=>({key:digest(['excluded',b.fromSeq,b.throughSeq]),from:b.fromSeq,through:b.throughSeq,sources:[],state:'unknown'}))]}:d
 })
 const finish=(k,batches,states)=>mutate(k,d=>{const keys=new Map(batches.map((b,i)=>[turnKey(b),states[i]||'unknown']));return {...d,turns:d.turns.map(r=>keys.has(r.key)&&r.state==='attempted'?{...r,state:keys.get(r.key)}:r)}})
 const retry=(k,batches)=>mutate(k,d=>{const keys=new Set(batches.map(turnKey));if(batches.some(b=>!d.turns.some(r=>r.key===turnKey(b)&&r.state==='attempted')))throw Error('history-attempt-changed');return {...d,turns:d.turns.filter(r=>!keys.has(r.key)||r.key===turnKey(batches[0])).map(r=>r.key===turnKey(batches[0])?{...r,state:'retry-single'}:r)}})
 // Only a verified contiguous prefix may be closed. Fences are no longer
 // needed once the prefix is permanently below the replay floor.
 const advance=(k,floor)=>mutate(k,d=>{if(!seq(floor)||floor<d.floor||d.turns.some(r=>r.from<floor&&r.through>=floor))throw Error('history-floor-invalid');if(floor===d.floor)return d
  const old=d.turns.filter(r=>r.through<floor);return {...d,floor,turns:d.turns.filter(r=>r.through>=floor),fences:d.fences.filter(r=>r.until>=floor),uncertain:d.uncertain+old.filter(r=>['attempted','unknown','queued','retry-single'].includes(r.state)).length,closedAdmitted:d.closedAdmitted+old.filter(r=>r.state==='admitted').length,closedNoMemory:d.closedNoMemory+old.filter(r=>r.state==='no-memory').length}})
 const fence=(k,source,until)=>mutate(k,d=>{if(!isDigest(source)||!seq(until)||until<d.floor)throw Error('history-source-invalid');return {...d,fences:[...d.fences.filter(r=>r.source!==source),{source,until:Math.max(until,d.fences.find(r=>r.source===source)?.until||0)}]}})
 return {file,bind,invalidate,inspect,blocked,hasFence,isRetry,claim,exclude,finish,retry,advance,fence}
}

/** Host controller exposes backwards pages pinned to one inclusive cursor.
 * Validate every sequence before deriving minimal references. Keep at most
 * one existing segment window; oversized/unavailable history stays unknown. */
export async function readMainSessionRecovery({binding,floor,cut,readPage,isCurrent,signal}){
 const fail=reason=>({ok:false,reason})
 if(typeof readPage!=='function'||!seq(floor)||!seq(cut)||floor<binding.session.inheritedEventCount)return fail('history-unavailable')
 if(cut<floor)return {ok:true,batches:[],excluded:[],safeFloor:floor}
 const pages=[];let before=cut+1,events=0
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
   const msg=m&&typeof m.id==='string'?{id:m.id,role:m.role,kind:m.source?.kind,owner:m.source?.principal===undefined,textDigest:sourceTextDigest(m)}:null
   const tool=d?.message
   const toolCall=e.type==='tool/call'&&nonempty(d?.callId)&&nonempty(d?.name)?{callId:d.callId,name:d.name}:null
   const toolResult=e.type==='tool/result'&&nonempty(tool?.id)&&tool.source?.kind==='tool'&&nonempty(tool.source.callId)&&(tool.role==='tool'&&tool.toolCallId===tool.source.callId||tool.role==='user'&&tool.toolCallId===undefined)?{id:tool.id,role:tool.role,kind:'tool',callId:tool.source.callId,toolCallId:tool.toolCallId,reportedError:typeof tool.isError==='boolean'?tool.isError:null}:null
   reduced.push({seq:e.seq,time:e.time,type:e.type,op:e.surfaceOp,turn:d?.turn,step:d?.step,reason:d?.reason?.kind,interrupted:d?.interrupted===true,inherited:d?.inherited===true,msg,toolCall,toolResult})
  }
  if(expected!==before)return fail('history-gap')
  before=page.records[0].event.seq;events+=reduced.length
  if(events>PRIVATE_CONVERSATION_MAX_SEGMENTS*120)return fail('history-window-too-large')
  pages.push(reduced)
  if(before>floor&&!page.hasMore)return fail('history-gap')
 }
 if(before>floor)return fail('history-window-too-large')
 const batches=[],replaced=[],excluded=[],calls=new Map();let turn=null,step=null,safeFloor=cut+1
 for(const e of pages.reverse().flat()){
  if(e.type==='session/end-seed'&&e.inherited)return fail('history-inherited-prefix')
  if(e.op&&typeof e.op==='object'&&e.op.op==='replace'){
   if(!seq(e.op.startSeq)||!seq(e.op.endSeq))return fail('history-gap')
   replaced.push([Math.min(e.op.startSeq,e.op.endSeq),Math.max(e.op.startSeq,e.op.endSeq)])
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
    if(call){calls.set(m.callId,null);turn.sources.push(Object.freeze({sessionId:binding.id,accountTag:binding.accountTag,epoch:binding.epoch,revision:binding.revision,seq:e.seq,time:e.time,turn:turn.turn,kind:'tool-result',messageId:m.id,step,callSeq:call.seq,toolName:call.name,reportedError:m.reportedError}))}
    continue
   }
  }
  const m=e.msg
  if(e.type==='user/message'&&e.op==='append'){
   if(m?.role!=='user'||m.kind!=='user'||!m.owner||!m.id||!m.textDigest){turn.invalid=true;continue}
  }else if(e.type==='assistant/message'&&e.op==='append'&&!e.interrupted){
   if(e.turn!==turn.turn||step===null||e.step!==step||m?.role!=='assistant'||m.kind!=='model'||!m.id||!m.textDigest){turn.invalid=true;continue}
  }else continue
  if(turn.sources.some(r=>r.kind!=='tool-result'&&r.messageId===m.id)){turn.invalid=true;continue}
  turn.sources.push(Object.freeze({sessionId:binding.id,accountTag:binding.accountTag,epoch:binding.epoch,revision:binding.revision,seq:e.seq,time:e.time,turn:turn.turn,kind:m.role==='user'?'user':'assistant',messageId:m.id,textDigest:m.textDigest}))
 }
 if(turn)safeFloor=turn.fromSeq // never close an incomplete tail
 if(batches.length>PRIVATE_CONVERSATION_MAX_SEGMENTS)return fail('history-window-too-large')
 const isReplaced=r=>replaced.some(([a,z])=>r.seq>=a&&r.seq<=z||r.kind==='tool-result'&&r.callSeq>=a&&r.callSeq<=z)
 const retained=[]
 for(const b of batches){
  if(b.sources.some(r=>r.kind!=='tool-result'&&isReplaced(r))){excluded.push({fromSeq:b.fromSeq,throughSeq:b.throughSeq});continue}
  // A removed tool reference cannot be treated as current evidence, but it
  // never grants or blocks the existing text-only memory projection.
  retained.push(Object.freeze({...b,sources:Object.freeze(b.sources.filter(r=>!isReplaced(r)))}))
 }
 return {ok:true,safeFloor,batches:retained,excluded}
}
