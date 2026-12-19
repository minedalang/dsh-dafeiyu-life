/** Account-scoped DM session hints only. We never persist message text here.
 * A read cursor commits only after the reply engine has persisted its dedupe state.
 * Periodic rescans remain possible even when Bilibili omits unread markers.
 */
import {readFileSync,mkdirSync} from 'node:fs'
import {writeDurableCheckpoint} from './durable-file-lock.mjs'
import {join} from 'node:path'
const uid=v=>/^[1-9]\d{0,18}$/.test(String(v||''))?String(v):''
const timestamp=v=>Number.isFinite(Number(v))?Number(v):0
export function createDmPollCursor({dataDir,now=Date.now,quietRescanMinutes=720,unreadRescanMinutes=3,getPriority=()=> 'other'}={}){
  if(!dataDir)throw TypeError('cursor dataDir required')
  const file=join(dataDir,'dm-poll-cursor.json')
  let db={version:1,people:{}}
  try{const found=JSON.parse(readFileSync(file,'utf8'));if(found?.version!==1||!found.people||Array.isArray(found.people)||typeof found.people!=='object'||Object.entries(found.people).some(([key,row])=>!uid(key)||!row||!Number.isFinite(row.lastTs)||!Number.isSafeInteger(row.unread)||row.unread<0||!Number.isSafeInteger(row.at)))throw Error('invalid');db=found}
  catch(e){if(e.code!=='ENOENT')throw Error('私信会话游标损坏，已暂停私信读取，防止旧消息被误认为新消息')}
  let pending=new Map()
  const hasChanged=s=>{
    const id=uid(s?.uid),last=db.people[id]
    return Boolean(last&&(timestamp(s?.lastTs)!==last.lastTs||Math.max(0,Number(s?.unread)||0)!==last.unread))
  }
  const shouldRead=(s,{initializing=false}={})=>{
    const id=uid(s?.uid);if(!id)return false
    const last=db.people[id];if(!last)return true
    const ts=timestamp(s?.lastTs),unread=Math.max(0,Number(s?.unread)||0),elapsed=now()-Number(last.at||0)
    if(ts!==last.lastTs||unread!==last.unread)return true
    // During a bounded baseline/continuation, do not re-enqueue unchanged sessions
    // already durably scanned; otherwise a long FIFO may never drain.
    if(initializing)return false
    // One get_sessions response already covers all correspondents. Detailed
    // fetches depend on a real session change, or a role-aware safety rescan.
    // The owner is always examined for changes on EVERY list poll; we do NOT
    // blindly fetch the owner's full messages every minute under -509 risk.
    let tier='other';try{tier=String(getPriority(id)||'other')}catch{}
    // A changed session timestamp or unread count is always read immediately.
    // Only the unchanged, already-scanned session is subject to a slow
    // cross-device-read safety sweep. A nonzero *unchanged* unread hint is not
    // evidence of new traffic: when Life is blocked, the previous 1-minute
    // owner safety sweep fetched the same backlog on every normal poll.
    // A changed lastTs or unread still gets an immediate detail read.
    const quiet=tier==='owner'?120:tier==='friend'?360:tier==='familiar'?480:quietRescanMinutes
    const pending=tier==='owner'?5:tier==='friend'?5:tier==='familiar'?8:Math.max(10,unreadRescanMinutes)
    return elapsed>=(unread?pending:quiet)*60_000
  }
  const observed=(s,{historyCoverage='unknown'}={})=>{const id=uid(s?.uid);if(id)pending.set(id,{lastTs:timestamp(s.lastTs),unread:Math.max(0,Number(s.unread)||0),at:now(),historyCoverage:historyCoverage==='window-limit'?'window-limit':'unknown'})}
  const commit=()=>{
    if(!pending.size)return
    // Commit to disk before publishing the new cursor in memory. A full disk or
    // interrupted rename must not hide newly fetched conversations for this run.
    const people={...db.people}
    for(const [id,row] of pending)people[id]=row
    const entries=Object.entries(people).sort((a,b)=>b[1].at-a[1].at).slice(0,2500)
    const next={version:1,people:Object.fromEntries(entries)}
    mkdirSync(dataDir,{recursive:true,mode:0o700})
    writeDurableCheckpoint(file,JSON.stringify(next)+'\n')
    db=next
    pending=new Map()
  }
  const discard=()=>{pending=new Map()}
  return {shouldRead,hasChanged,coverageBoundary:s=>db.people[uid(s?.uid)]?.lastTs||0,observed,commit,discard,status:()=>({tracked:Object.keys(db.people).length,pending:pending.size,historyCoverage:'unverified-window',windowLimited:Object.values(db.people).filter(r=>r.historyCoverage==='window-limit').length})}
}
