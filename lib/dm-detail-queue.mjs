/** Account-scoped FIFO of conversation IDs awaiting a normal detail fetch.
 * No message text, message IDs, cookies, or platform content is stored.
 * Queue changes are written atomically before making any detail requests.
 */
import {readFileSync,mkdirSync} from 'node:fs'
import {writeDurableCheckpoint} from './durable-file-lock.mjs'
import {join} from 'node:path'
const clean=v=>/^[1-9]\d{0,18}$/.test(String(v??''))?String(v):''
const validDelta=d=>d&&typeof d.tag==='string'&&d.tag.length>0&&Number.isSafeInteger(d.generation)&&d.generation>=0&&Number.isSafeInteger(d.lastTs)&&d.lastTs>0&&Number.isSafeInteger(d.unread)&&d.unread>=0
const validHint=h=>h&&typeof h.tag==='string'&&h.tag.length>0&&Number.isSafeInteger(h.generation)&&h.generation>=0&&Number.isSafeInteger(h.observedAt)&&h.observedAt>=0
const matchesHint=(h,scope)=>validHint(h)&&h.tag===scope.tag&&h.generation===scope.generation
const matchesDelta=(d,scope)=>validDelta(d)&&d.tag===scope.tag&&d.generation===scope.generation
export function createDmDetailQueue({dataDir,now=Date.now}={}){
  if(!dataDir)throw TypeError('DM queue needs an account-scoped data directory')
  const file=join(dataDir,'dm-detail-queue.json')
  let db={version:1,rows:[]}
  try{
    const v=JSON.parse(readFileSync(file,'utf8'))
    if(v?.version!==1||!Array.isArray(v.rows)||v.rows.length>4000||
      v.rows.some(x=>!clean(x?.uid)||!Number.isSafeInteger(x.enqueuedAt)||x.enqueuedAt<0||(x.delta!==undefined&&!validDelta(x.delta))||(x.hint!==undefined&&!validHint(x.hint)))||
      new Set(v.rows.map(x=>x.uid)).size!==v.rows.length||
      (v.fullDiscoveryGap!==undefined&&(!v.fullDiscoveryGap||typeof v.fullDiscoveryGap.tag!=='string'||!v.fullDiscoveryGap.tag)))throw Error('invalid')
    db=v
  }catch(e){
    if(e.code!=='ENOENT')throw Error('私信待扫描队列损坏，停止扫描以防漏处理')
  }
  let needsFlush=false
  const store=()=>{
    mkdirSync(dataDir,{recursive:true,mode:0o700})
    writeDurableCheckpoint(file,JSON.stringify(db)+'\n')
    needsFlush=false
  }
  const ensure=()=>{if(needsFlush)store()}
  // Never overwrite a newly visible discovery with the pre-replacement snapshot
  // after a directory sync error. Reflush before relying on it, including no-op
  // incremental merges and discovery-cursor advancement.
  const storeChange=previous=>{
    try{store()}catch(error){
      if(error?.checkpointReplaced){needsFlush=true;snapshot=null}
      else db=previous
      throw error
    }
  }
  const select=(candidates,limit,{priorityUids=[],scope=null}={})=>{
    ensure()
    const available=new Map(candidates.map(s=>[clean(s?.uid),s]).filter(([id])=>id))
    const rows=[...db.rows]
    const existing=new Map(rows.map((r,i)=>[r.uid,i]))
    let changed=false
    for(const [id,session] of available){
      const idx=existing.get(id),old=idx===undefined?null:rows[idx]
      const candidate={tag:scope?.tag,generation:scope?.generation,lastTs:session.lastTs,unread:session.unread}
      // The original FIFO also carries verified full-list hints, not just
      // new_sessions hints. A restart can recover queued details even when
      // the contact is no longer recent or the next list omits it.
      const valid=validDelta(candidate)
      const current=old&&scope&&matchesDelta(old.delta,scope)?old.delta:null
      const newer=valid&&(!current||candidate.lastTs>current.lastTs||
        candidate.lastTs===current.lastTs&&candidate.unread>current.unread)
      if(old&&!newer)continue
      if(!old&&rows.length>=4000)throw Error('私信待扫描队列过长，停止读取以防丢失未处理会话')
      const entry={...(old??{uid:id,enqueuedAt:Math.max(0,Math.trunc(now()))}),...(newer?{delta:candidate}:{})}
      if(old)rows[idx]=entry;else{existing.set(id,rows.length);rows.push(entry)}
      changed=true
    }
    // Keep original arrival order across restarts, not the fluctuating unread score.
    if(changed){
      const previous=db;db={...db,rows}
      storeChange(previous)
    }
    const pending=db.rows.filter(r=>available.has(r.uid))
    const priority=priorityUids.find(id=>pending.some(r=>r.uid===id))
    // Promote one eligible familiar/owner conversation in this scan; the
    // caller tracks attempts within the snapshot, so failed contacts cannot
    // permanently jump ahead. Leave durable arrival order intact.
    const ordered=priority?[pending.find(r=>r.uid===priority),...pending.filter(r=>r.uid!==priority)]:pending
    return ordered.slice(0,limit).map(r=>available.get(r.uid))
  }
  const currentDelta=row=>snapshot&&matchesDelta(row?.delta,snapshot)?row.delta:null
  const readToken=id=>{ensure();const row=db.rows.find(r=>r.uid===clean(id));return row&&(currentDelta(row)||snapshot&&matchesHint(row.hint,snapshot))?row:null}
  const canComplete=(row,session,token,scope)=>{
    const delta=scope&&matchesDelta(row?.delta,scope)?row.delta:null
    // A newer browser delta may arrive while this detail read is in flight.
    // Never remove its durable work using the older list metadata.
    const hint=scope&&matchesHint(row.hint,scope)
    if((hint||delta)&&token!==undefined&&row!==token)return false
    if(hint&&session?.hintOnly&&session.unread===undefined)return true
    return !(delta&&(session&&(delta.lastTs>Number(session.lastTs)||delta.lastTs===Number(session.lastTs)&&delta.unread>Number(session.unread))))
  }
  const complete=(id,session,token)=>{
    ensure()
    id=clean(id);if(!id)return
    const idx=db.rows.findIndex(r=>r.uid===id)
    if(idx<0)return
    if(!canComplete(db.rows[idx],session,token,snapshot))return false
    const previous=db;db={...db,rows:db.rows.filter((_,i)=>i!==idx)}
    storeChange(previous)
    return true
  }
  // The production inbox commits its durable Life records and read cursor
  // before dropping discovery work. A crash or failed settlement before then
  // leaves the original FIFO intact. This batch is process-local, not a new ledger.
  let completionScope=null,staged=new Map()
  const beginCompletionBatch=scope=>{completionScope={tag:scope.tag,generation:scope.generation};staged.clear()}
  const completionCurrent=scope=>completionScope!==null&&completionScope.tag===scope.tag&&completionScope.generation===scope.generation
  const discardCompleted=()=>{staged.clear();completionScope=null}
  const stageComplete=(id,session,token)=>{
    ensure()
    id=clean(id);const row=db.rows.find(r=>r.uid===id)
    if(!completionScope)throw Error('私信详情结算缺少当前扫描作用域')
    if(!row)return
    if(!canComplete(row,session,token,completionScope))return false
    staged.set(id,{session:{lastTs:session?.lastTs,unread:session?.unread,hintOnly:session?.hintOnly===true},token})
    return true
  }
  const commitCompleted=scope=>{
    ensure()
    if(!completionCurrent(scope))throw Error('私信详情结算账号已变化')
    const remaining=db.rows.filter(row=>{
      const entry=staged.get(row.uid)
      return !entry||!canComplete(row,entry.session,entry.token,scope)
    })
    if(remaining.length!==db.rows.length){
      const previous=db;db={...db,rows:remaining}
      storeChange(previous)
    }
    discardCompleted()
  }
  const defer=(id,{coverage}={})=>{
    ensure()
    id=clean(id);const idx=db.rows.findIndex(r=>r.uid===id)
    if(idx<0)return
    // A single broken conversation must not starve later correspondents.
    const previous=db,rows=[...db.rows]
    const [row]=rows.splice(idx,1)
    const gap=['window-gap','invalid-window','read-failed'].includes(coverage)?coverage:null
    const {lastFailure,...previousRow}=row
    rows.push(gap?(row.coverage==='window-gap'&&gap!=='window-gap'?{...previousRow,lastFailure:gap}:{...previousRow,coverage:gap}):row);db={...db,rows}
    storeChange(previous)
  }
  // Full list coverage is ephemeral. Verified incremental hints can be
  // recovered from the existing FIFO after restart without another list read.
  // Only the same account and generation may reuse their metadata.
  let snapshot=null,version=0
  const getSnapshot=scope=>{
    ensure()
    if(snapshot&&(snapshot.tag!==scope.tag||snapshot.generation!==scope.generation))snapshot=null
    if(!snapshot){
      const sessions=db.rows.filter(row=>matchesDelta(row.delta,scope)||matchesHint(row.hint,scope)).map(({uid,delta,hint})=>matchesDelta(delta,scope)&&!matchesHint(hint,scope)?{uid,lastTs:delta.lastTs,unread:delta.unread}:{uid,hintOnly:true,...(matchesDelta(delta,scope)?{lastTs:delta.lastTs,unread:delta.unread}:{})})
      if(sessions.length)snapshot={tag:scope.tag,generation:scope.generation,revision:0,version:++version,sessions,priorityTried:new Map(),incremental:true}
    }
    return snapshot
  }
  const setSnapshot=(scope,revision,sessions,{incomplete=false,excludedUids=[]}={})=>{
    const prior=getSnapshot(scope),excluded=new Set(excludedUids)
    const metadata=sessions.filter(row=>!excluded.has(clean(row.uid))).map(({uid,nickname,unread,lastTs,sessionTs,hintOnly})=>({uid,nickname,unread,lastTs,...(Number.isSafeInteger(sessionTs)&&sessionTs>0?{sessionTs}:{}),...(hintOnly?{hintOnly:true}:{})}))
    // Full-list refresh can race either an incremental hint OR an earlier
    // full-list detail obligation. Preserve the newer verified pending
    // metadata (same account and generation) instead of settling from a
    // stale response. Never reinstate a quarantined UID.
    const isNewer=(a,b)=>a&&(Number(a.lastTs)>Number(b.lastTs)||Number(a.lastTs)===Number(b.lastTs)&&Number(a.unread)>Number(b.unread))
    const priorByUid=new Map((prior?.sessions??[]).map(r=>[clean(r.uid),r]))
    const pendingByUid=new Map(db.rows.filter(r=>matchesDelta(r.delta,scope)).map(r=>[r.uid,r.delta]))
    for(let i=0;i<metadata.length;i++){
      const current=metadata[i],id=clean(current.uid),pending=pendingByUid.get(id)
      const previous=priorByUid.get(id)
      if(prior?.incremental&&isNewer(previous,current))metadata[i]={...previous,nickname:current.nickname||previous.nickname}
      if(isNewer(pending,metadata[i]))metadata[i]={...metadata[i],lastTs:pending.lastTs,unread:pending.unread}
    }
    for(const row of metadata)if(db.rows.some(r=>r.uid===clean(row.uid)&&matchesHint(r.hint,scope)))row.hintOnly=true
    const current=new Set(metadata.map(x=>String(x.uid)))
    if(prior)metadata.push(...prior.sessions.filter(x=>!excluded.has(clean(x.uid))&&!current.has(String(x.uid))&&(prior.incremental===true||db.rows.some(r=>r.uid===clean(x.uid)))))
    // A newer list cannot erase already queued detail work. Preserve one
    // priority attempt per unchanged row, not an unbounded repeated jump.
    const tried=new Map()
    for(const row of metadata){const id=clean(row.uid),key=JSON.stringify([row.lastTs,row.unread]);if(prior?.priorityTried.get(id)===key)tried.set(id,key)}
    snapshot={tag:scope.tag,generation:scope.generation,revision,version:++version,sessions:metadata,priorityTried:tried,...(incomplete?{incomplete:true}:{})}
    return snapshot
  }
  // Incremental results share the original snapshot and FIFO. They cannot
  // certify the completeness of a full list or clear a discovery revision.
  // Preserve pending contacts across overlapping browser and host reads.
  const mergeIncremental=(scope,rows)=>{
    const prior=getSnapshot(scope),merged=new Map((prior?.sessions??[]).map(row=>[clean(row.uid),row]))
    const changedRows=[]
    for(const row of rows){
      const id=clean(row.uid);if(!id||!validDelta({...row,tag:scope.tag,generation:scope.generation}))continue
      const old=merged.get(id)
      if(old&&(Number(old.lastTs)>row.lastTs||Number(old.lastTs)===row.lastTs&&Number(old.unread)===row.unread))continue
      const metadata={uid:id,nickname:old?.nickname??'',lastTs:row.lastTs,unread:row.unread}
      merged.set(id,metadata);changedRows.push(metadata)
    }
    if(!changedRows.length)return false
    // Atomically persist only verified changed session metadata in the existing
    // FIFO. No separate discovery store, no private content or signed cursor.
    const previous=db,rowsByUid=new Map(db.rows.map(row=>[row.uid,row]))
    for(const row of changedRows){
      const entry={...(rowsByUid.get(row.uid)??{uid:row.uid,enqueuedAt:Math.max(0,Math.trunc(now()))})}
      entry.delta={tag:scope.tag,generation:scope.generation,lastTs:row.lastTs,unread:row.unread}
      rowsByUid.set(row.uid,entry)
    }
    if(rowsByUid.size>4000)throw Error('私信待扫描队列过长，停止读取以防丢失未处理会话')
    db={...db,rows:[...rowsByUid.values()]}
    storeChange(previous)
    const next=setSnapshot(scope,prior?.revision??0,[...merged.values()]);next.incremental=true
    return true
  }
  // An authenticated push can prove a contact without proving a count or
  // platform timestamp. Keep that obligation in the SAME FIFO; do not invent
  // a session cursor. Repeated notices replace the in-flight settlement token.
  const mergeContactHint=(scope,uid)=>{
    uid=clean(uid);const hint={tag:scope?.tag,generation:scope?.generation,observedAt:Math.max(0,Math.trunc(now()))}
    if(!uid||!validHint(hint))return false
    const prior=getSnapshot(scope),old=db.rows.find(r=>r.uid===uid),previous=db
    if(!old&&db.rows.length>=4000)throw Error('私信待扫描队列已满')
    const entry={...old,uid,enqueuedAt:old?.enqueuedAt??hint.observedAt,hint}
    db={...db,rows:old?db.rows.map(r=>r===old?entry:r):[...db.rows,entry]}
    storeChange(previous)
    const sessions=new Map((prior?.sessions??[]).map(row=>[clean(row.uid),row]))
    sessions.set(uid,{...sessions.get(uid),uid,hintOnly:true})
    const next=setSnapshot(scope,prior?.revision??0,[...sessions.values()]);next.incremental=true
    // A new notice must be eligible even after an earlier attempt at the same UID.
    next.priorityTried.delete(uid)
    return true
  }
  const latestContactHintAt=scope=>db.rows.reduce((t,row)=>matchesHint(row.hint,scope)?Math.max(t,row.hint.observedAt):t,0)
  const readDiscoveryCursor=scope=>{
    ensure()
    const c=db.discoveryCursor
    return c?.tag===scope.tag&&c?.generation===scope.generation&&Number.isSafeInteger(c.ts)&&c.ts>0?c.ts:null
  }
  const hasFullDiscoveryGap=scope=>{ensure();return Boolean(scope?.tag&&db.fullDiscoveryGap?.tag===scope.tag)}
  const markFullDiscoveryGap=scope=>{
    ensure()
    if(!scope?.tag||!Number.isSafeInteger(scope.generation))throw Error('私信发现缺少账号作用域')
    if(!hasFullDiscoveryGap(scope)){
      const previous=db;db={...db,fullDiscoveryGap:{tag:scope.tag}};storeChange(previous)
    }
    // A previous cached list is not completeness evidence for a newer gap.
    if(snapshot?.tag===scope.tag&&snapshot.generation===scope.generation){
      snapshot.incomplete=true;snapshot.listCursor=null
    }
  }
  // Only the drained, exact complete list snapshot can resolve this gap.
  // The gap and global cursor share the original durable queue replacement.
  const finishFullDiscovery=(scope,revision,expectedVersion)=>{
    ensure()
    const current=getSnapshot(scope)
    if(!current||current.revision!==revision||current.version!==expectedVersion||current.incremental||current.incomplete)return false
    const ids=new Set(current.sessions.map(row=>clean(row.uid)))
    if(db.rows.some(row=>ids.has(row.uid)))return false
    const previous=db,ts=current.listCursor
    const advance=Number.isSafeInteger(ts)&&ts>0&&ts>(readDiscoveryCursor(scope)??0)
    if(advance||hasFullDiscoveryGap(scope)){
      db={...db,...(advance?{discoveryCursor:{tag:scope.tag,generation:scope.generation,ts}}:{})}
      if(hasFullDiscoveryGap(scope))delete db.fullDiscoveryGap
      storeChange(previous)
    }
    return true
  }
  const commitDiscoveryCursor=(scope,ts)=>{
    ensure()
    if(!scope?.tag||!Number.isSafeInteger(scope.generation)||!Number.isSafeInteger(ts)||ts<=0)throw Error('私信增量游标无效')
    if(hasFullDiscoveryGap(scope))return false
    if(ts<=(readDiscoveryCursor(scope)??0))return false
    const previous=db;db={...db,discoveryCursor:{tag:scope.tag,generation:scope.generation,ts}}
    storeChange(previous)
    return true
  }
  const clearSnapshot=()=>{snapshot=null}
  return {mergeContactHint,latestContactHintAt,readDiscoveryCursor,commitDiscoveryCursor,hasFullDiscoveryGap,markFullDiscoveryGap,finishFullDiscovery,select,readToken,complete,beginCompletionBatch,completionCurrent,stageComplete,commitCompleted,discardCompleted,defer,getSnapshot,setSnapshot,mergeIncremental,clearSnapshot,hasPending:id=>{ensure();return db.rows.some(r=>r.uid===clean(id))},status:()=>({pending:db.rows.length,windowGaps:db.rows.filter(r=>r.coverage==='window-gap').length,
    invalidWindows:db.rows.filter(r=>r.coverage==='invalid-window'||r.lastFailure==='invalid-window').length,readFailed:db.rows.filter(r=>r.coverage==='read-failed'||r.lastFailure==='read-failed').length})}
}
