/** Account-scoped FIFO of conversation IDs awaiting a normal detail fetch.
 * No message text, cookies, or platform content is stored; historical inspection
 * stores only scoped numeric paging boundaries, never message bodies.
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
const positive=n=>Number.isSafeInteger(n)&&n>0
const pageIds=ids=>Array.isArray(ids)&&ids.every(id=>typeof id==='string'&&clean(id)===id)&&new Set(ids).size===ids.length
// Optional continuation belongs to the EXISTING full-discovery gap. Older
// versions delete the entire gap on full completion; an opaque cursor cannot
// survive such a rollback as an independent authority.
const validFullPage=p=>p&&typeof p.tag==='string'&&p.tag&&Number.isSafeInteger(p.generation)&&p.generation>=0&&
  Number.isSafeInteger(p.revision)&&p.revision>=0&&positive(p.headTs)&&positive(p.boundaryTs)&&p.boundaryTs<=p.headTs&&
  positive(p.pages)&&typeof p.terminal==='boolean'&&pageIds(p.boundaryUids)&&p.boundaryUids.length>0&&pageIds(p.upperUids)&&
  (p.terminal?p.nextEndTs===null:positive(p.nextEndTs)&&p.nextEndTs===p.boundaryTs+1)
const samePageScope=(p,scope)=>validFullPage(p)&&p.tag===scope?.tag&&p.generation===scope?.generation
// This is inspection progress, NOT a completed inbox receipt or a memory authorization.
const validHistory=h=>validDelta(h)&&positive(h.boundary)&&positive(h.headOldestSeqno)&&positive(h.headNewestSeqno)&&
  h.headOldestSeqno<=h.headNewestSeqno&&Number.isSafeInteger(h.inspectedPages)&&h.inspectedPages>=0&&
  (h.hintAt===null||Number.isSafeInteger(h.hintAt)&&h.hintAt>=0)&&
  (h.stop===null&&positive(h.nextEndSeqno)&&(h.inspectedPages===0?h.nextEndSeqno===h.headOldestSeqno:h.nextEndSeqno<h.headOldestSeqno)||
    h.inspectedPages>0&&['boundary-observed','terminal-observed'].includes(h.stop)&&h.nextEndSeqno===null)
const hintAt=(row,scope)=>matchesHint(row.hint,scope)?row.hint.observedAt:null
const historyMatches=(h,scope,session,boundary,row)=>validHistory(h)&&matchesDelta(h,scope)&&
  h.lastTs===session?.lastTs&&h.unread===session?.unread&&h.boundary===boundary&&h.hintAt===hintAt(row,scope)
export function createDmDetailQueue({dataDir,now=Date.now}={}){
  if(!dataDir)throw TypeError('DM queue needs an account-scoped data directory')
  const file=join(dataDir,'dm-detail-queue.json')
  let db={version:1,rows:[]}
  try{
    const v=JSON.parse(readFileSync(file,'utf8'))
    if(v?.version!==1||!Array.isArray(v.rows)||v.rows.length>4000||
      v.rows.some(x=>!clean(x?.uid)||!Number.isSafeInteger(x.enqueuedAt)||x.enqueuedAt<0||(x.delta!==undefined&&!validDelta(x.delta))||(x.hint!==undefined&&!validHint(x.hint))||(x.history!==undefined&&!validHistory(x.history)))||
      new Set(v.rows.map(x=>x.uid)).size!==v.rows.length||
      (v.fullDiscoveryGap!==undefined&&(!v.fullDiscoveryGap||typeof v.fullDiscoveryGap.tag!=='string'||!v.fullDiscoveryGap.tag||(v.fullDiscoveryGap.page!==undefined&&!validFullPage(v.fullDiscoveryGap.page)))))throw Error('invalid')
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
      if(newer)delete entry.history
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
  let completionScope=null,staged=new Map(),stagedHistory=new Map(),stagedListPage=null
  const beginCompletionBatch=scope=>{completionScope={tag:scope.tag,generation:scope.generation};staged.clear();stagedHistory.clear();stagedListPage=null}
  const completionCurrent=scope=>completionScope!==null&&completionScope.tag===scope.tag&&completionScope.generation===scope.generation
  const discardCompleted=()=>{staged.clear();stagedHistory.clear();stagedListPage=null;completionScope=null}
  const stageComplete=(id,session,token)=>{
    ensure()
    id=clean(id);const row=db.rows.find(r=>r.uid===id)
    if(!completionScope)throw Error('私信详情结算缺少当前扫描作用域')
    if(!row)return
    if(!canComplete(row,session,token,completionScope))return false
    staged.set(id,{session:{lastTs:session?.lastTs,unread:session?.unread,hintOnly:session?.hintOnly===true},token})
    return true
  }
  const readHistory=(id,session,token,boundary)=>{
    ensure()
    const row=db.rows.find(r=>r.uid===clean(id))
    return completionScope&&row&&row===token&&canComplete(row,session,token,completionScope)&&
      historyMatches(row.history,completionScope,session,boundary,row)?{...row.history}:null
  }
  // Anchor only after the NORMAL inbox receipt is durably settled. A crash,
  // failed reply-ledger commit or a newer delta/hint cannot skip that head read.
  const stageHistory=(id,session,token,boundary,progress)=>{
    ensure()
    const row=db.rows.find(r=>r.uid===clean(id))
    if(!completionScope||!row||row!==token||!canComplete(row,session,token,completionScope))return false
    const history={...completionScope,lastTs:session?.lastTs,unread:session?.unread,boundary,hintAt:hintAt(row,completionScope),
      headOldestSeqno:progress.headOldestSeqno,headNewestSeqno:progress.headNewestSeqno,
      nextEndSeqno:progress.nextEndSeqno,inspectedPages:progress.inspectedPages,stop:progress.stop}
    if(!validHistory(history))return false
    stagedHistory.set(row.uid,{token,history})
    return true
  }
  const commitCompleted=scope=>{
    ensure()
    if(!completionCurrent(scope))throw Error('私信详情结算账号已变化')
    const remaining=db.rows.filter(row=>{
      const entry=staged.get(row.uid)
      return !entry||!canComplete(row,entry.session,entry.token,scope)
    })
    const kept=[],inspected=[]
    for(const row of remaining){
      const entry=stagedHistory.get(row.uid)
      if(!entry||row!==entry.token||!matchesDelta(entry.history,scope)){kept.push(row);continue}
      const {lastFailure,...previousRow}=row
      // Keep this obligation pending and rotate exactly like a deferred detail.
      // Reaching a page boundary proves neither current visibility nor receipt.
      inspected.push({...previousRow,coverage:'window-gap',history:entry.history})
    }
    let gap=db.fullDiscoveryGap
    if(stagedListPage){
      if(readFullListPage(scope)!==stagedListPage.expected||gap?.tag!==scope.tag)throw Error('私信列表分页结算位置已变化')
      gap={...gap}
      if(stagedListPage.next)gap.page=stagedListPage.next
      else delete gap.page
    }
    if(remaining.length!==db.rows.length||inspected.length||stagedListPage){
      const previous=db;db={...db,rows:[...kept,...inspected],...(gap?{fullDiscoveryGap:gap}:{})}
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
      const page=readFullListPage(scope)
      // The page proof was itself committed alongside the original
      // receive settlement. Reconstruct only remaining same-scope detail work;
      // an active partial full page is not a completed incremental scan.
      if(page&&(page.terminal||sessions.length))snapshot={tag:scope.tag,generation:scope.generation,revision:page.revision,version:++version,sessions,priorityTried:new Map(),
        ...(page.terminal?{listCursor:page.headTs}:{incomplete:true})}
      else if(sessions.length)snapshot={tag:scope.tag,generation:scope.generation,revision:0,version:++version,sessions,priorityTried:new Map(),incremental:true}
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
      delete entry.history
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
    delete entry.history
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
  const readFullListPage=scope=>{
    ensure()
    const p=db.fullDiscoveryGap?.page
    return db.fullDiscoveryGap?.tag===scope?.tag&&samePageScope(p,scope)?p:null
  }
  // The community protocol documents an end_ts in microseconds, not whether
  // it is inclusive. Request one integer unit above the oldest timestamp to
  // overlap that boundary in either interpretation. Require every prior
  // boundary UID, no unverified newer rows, and strict progress if more pages.
  const planFullListPage=(scope,revision,previous,evidence)=>{
    const rows=evidence?.rows
    if(!evidence?.valid||![0,1].includes(evidence.hasMore)||!Array.isArray(rows)||!rows.length||
      !pageIds(rows.map(r=>r.uid))||rows.some((r,i)=>!positive(r.sessionTs)||i>0&&r.sessionTs>rows[i-1].sessionTs))return null
    if(previous){
      if(readFullListPage(scope)!==previous||previous.terminal||
        rows.some(r=>r.sessionTs>previous.nextEndTs||r.sessionTs>previous.boundaryTs&&!previous.upperUids.includes(r.uid))||
        previous.boundaryUids.some(uid=>!rows.some(r=>r.uid===uid&&r.sessionTs===previous.boundaryTs)))return null
      if(evidence.hasMore===1&&rows.at(-1).sessionTs>=previous.boundaryTs)return null
    }else if(evidence.hasMore!==1)return null
    const boundaryTs=rows.at(-1).sessionTs,terminal=evidence.hasMore===0
    const next={tag:scope.tag,generation:scope.generation,revision:previous?.revision??revision,pages:(previous?.pages??0)+1,
      headTs:previous?.headTs??rows[0].sessionTs,boundaryTs,terminal,nextEndTs:terminal?null:boundaryTs+1,
      boundaryUids:rows.filter(r=>r.sessionTs===boundaryTs).map(r=>r.uid),
      upperUids:rows.filter(r=>r.sessionTs===boundaryTs+1).map(r=>r.uid)}
    return validFullPage(next)?next:null
  }
  const stageFullListPage=(scope,expected,next)=>{
    ensure()
    if(!completionCurrent(scope)||!hasFullDiscoveryGap(scope)||readFullListPage(scope)!==expected||
        next!==null&&!samePageScope(next,scope))return false
    stagedListPage={expected,next}
    return true
  }
  // Only the drained, exact complete list snapshot can resolve this gap.
  // The gap and global cursor share the original durable queue replacement.
  const finishFullDiscovery=(scope,revision,expectedVersion)=>{
    ensure()
    const current=getSnapshot(scope)
    if(!current||current.revision!==revision||current.version!==expectedVersion||current.incremental||current.incomplete)return false
    const page=readFullListPage(scope)
    if(page&&(!page.terminal||page.revision!==revision||page.headTs!==current.listCursor||
      db.rows.some(row=>matchesDelta(row.delta,scope)||matchesHint(row.hint,scope))))return false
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
  return {mergeContactHint,latestContactHintAt,readDiscoveryCursor,commitDiscoveryCursor,hasFullDiscoveryGap,markFullDiscoveryGap,readFullListPage,planFullListPage,stageFullListPage,finishFullDiscovery,select,readToken,complete,beginCompletionBatch,completionCurrent,stageComplete,readHistory,stageHistory,commitCompleted,discardCompleted,defer,getSnapshot,setSnapshot,mergeIncremental,clearSnapshot,hasPending:id=>{ensure();return db.rows.some(r=>r.uid===clean(id))},status:()=>({pending:db.rows.length,fullListPages:db.fullDiscoveryGap?.page?.pages??0,fullListTerminalObserved:db.fullDiscoveryGap?.page?.terminal===true,windowGaps:db.rows.filter(r=>r.coverage==='window-gap').length,
    historyPending:db.rows.filter(r=>r.history?.stop===null).length,
    historyBoundaryObserved:db.rows.filter(r=>r.history?.stop==='boundary-observed').length,
    historyTerminalObserved:db.rows.filter(r=>r.history?.stop==='terminal-observed').length,
    invalidWindows:db.rows.filter(r=>r.coverage==='invalid-window'||r.lastFailure==='invalid-window').length,readFailed:db.rows.filter(r=>r.coverage==='read-failed'||r.lastFailure==='read-failed').length})}
}
