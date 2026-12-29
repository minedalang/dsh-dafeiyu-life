// Same account database and transaction keys as _action_conn in mcp_server.py.
// Only the two host-internal watch actions are accepted here. No network writes.
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {lstatSync} from 'node:fs'
const require=createRequire(import.meta.url)
export const localWatchTools=Object.freeze(['bili_ledger_mark','bili_session_watch_mark'])
const validBv=b=>typeof b==='string'&&/^BV[0-9A-Za-z]{10}$/.test(b)
const ref=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v)
const line=(x,n)=>Array.from(String(x||'').replaceAll('|','／').replace(/[\r\n]/g,' ').trim()).slice(0,n).join('')
const columns=(db,table)=>db.prepare('PRAGMA table_info('+table+')').all().map(x=>x.name)
const schema=`
CREATE TABLE IF NOT EXISTS comment_receipts (
        account TEXT NOT NULL, bvid TEXT NOT NULL, rpid TEXT NOT NULL,
        day TEXT NOT NULL, PRIMARY KEY(account,bvid,rpid));
CREATE TABLE IF NOT EXISTS video_comment_reviews (
        account TEXT NOT NULL, bvid TEXT NOT NULL, state TEXT NOT NULL,
        updated_at_ms INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(account,bvid));
CREATE TABLE IF NOT EXISTS selected_videos (
        account TEXT NOT NULL, bvid TEXT NOT NULL, day TEXT NOT NULL,
        round_id TEXT NOT NULL DEFAULT '', status TEXT NOT NULL CHECK(status='挑中'),
        recorded_at_ms INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(account,bvid));
CREATE TABLE IF NOT EXISTS seen_observations (
        account TEXT NOT NULL, bvid TEXT NOT NULL, day TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '', up TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
        recorded_at_ms INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(account,bvid));
CREATE TABLE IF NOT EXISTS session_watch_receipts (
        account TEXT NOT NULL, observation_id TEXT NOT NULL, bvid TEXT NOT NULL,
        day TEXT NOT NULL, title TEXT NOT NULL, up TEXT NOT NULL,
        recorded_at_ms INTEGER NOT NULL, visual_gallery_id TEXT NOT NULL DEFAULT '',
        observation_kind TEXT NOT NULL DEFAULT 'watch',
        PRIMARY KEY(account,observation_id));
`
export function hasWatchSqlite(){
  try{return typeof require('node:sqlite').DatabaseSync==='function'}catch{return false}
}
function transaction(home,uid,write,fn){
  if(!/^[1-9]\d{0,18}$/.test(uid))throw Error('账号未就绪')
  const path=join(home,'video-actions.sqlite3')
  for(const suffix of ['','-wal','-shm','-journal']){
    const s=lstatSync(path+suffix,{throwIfNoEntry:false})
    if(s&&(!s.isFile()||s.size>100000000))throw Error('视频账本不可用')
  }
  const {DatabaseSync}=require('node:sqlite')
  const db=new DatabaseSync(path,{readOnly:!write})
  try{
    db.exec('PRAGMA trusted_schema=OFF')
    db.exec(write?'BEGIN IMMEDIATE':'BEGIN')
    if(write){
      db.exec(schema)
      for(const table of ['selected_videos','seen_observations'])
        if(!columns(db,table).includes('recorded_at_ms'))db.exec('ALTER TABLE '+table+' ADD COLUMN recorded_at_ms INTEGER NOT NULL DEFAULT 0')
      if(!columns(db,'session_watch_receipts').includes('observation_kind'))
        db.exec("ALTER TABLE session_watch_receipts ADD COLUMN observation_kind TEXT NOT NULL DEFAULT 'watch'")
    }
    const result=fn(db)
    db.exec('COMMIT')
    return result
  }finally{db.close()}
}

export function markMobileWatch({home,uid,tool,args,check}){
  const {bvid,title,up,status,observation_id:obs,visual_gallery_id:gallery='',observation_kind:kind='watch'}=args
  const watch=tool==='bili_session_watch_mark'
  if(!localWatchTools.includes(tool)||!validBv(bvid)||args.comment_decision||
    (watch?args.expected_account!==uid||!ref(obs)||gallery!==''&&!ref(gallery)||!['watch','focus'].includes(kind)
      :!['挑中','主 Session 指定观看'].includes(status)))throw Error('视频账本请求无效')
  check()
  return transaction(home,uid,true,db=>{
    const now=new Date(),day=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
    const at=now.getTime(),values=[uid,bvid,day,line(title,130),line(up,60)]
    if(watch){
      db.prepare(`INSERT INTO session_watch_receipts(account,bvid,day,title,up,observation_id,recorded_at_ms,visual_gallery_id,observation_kind)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(account,observation_id) DO NOTHING`).run(...values,obs,at,gallery,kind)
      const row=db.prepare('SELECT * FROM session_watch_receipts WHERE account=? AND observation_id=?').get(uid,obs)
      if(row?.bvid!==bvid||row.visual_gallery_id!==gallery||row.observation_kind!==kind)throw Error('观看回执冲突')
      check()
      return {ok:true,recorded:true,bvid,observationId:obs}
    }
    const exists=table=>Boolean(db.prepare('SELECT 1 FROM '+table+' WHERE account=? AND bvid=?').get(uid,bvid))
    const picked=exists('selected_videos'),already_seen=picked||exists('seen_observations')
    const recorded_selection=status==='挑中'&&!picked&&!exists('comment_receipts')
    if(recorded_selection){
      db.prepare("INSERT INTO selected_videos(account,bvid,day,status,recorded_at_ms) VALUES(?,?,?,'挑中',?)").run(uid,bvid,day,at)
      db.prepare("INSERT OR IGNORE INTO video_comment_reviews(account,bvid,state,updated_at_ms) VALUES(?,?,'pending',?)").run(uid,bvid,at)
    }
    db.prepare(`INSERT INTO seen_observations(account,bvid,day,title,up,status,recorded_at_ms) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(account,bvid) DO UPDATE SET day=excluded.day,title=excluded.title,up=excluded.up,status=excluded.status,
      recorded_at_ms=excluded.recorded_at_ms`).run(...values,status,at)
    check()
    return {ok:true,already_seen,recorded_selection}
  })
}

export function mobileWatchSnapshot({home,uid,includeOwnerWatches=false}){
  try{return transaction(home,uid,false,db=>{
    const rows=new Map()
    for(const table of ['selected_videos','seen_observations']){
      const stamp=columns(db,table).includes('recorded_at_ms')?'recorded_at_ms':'0'
      const pick=table==='selected_videos'
      const records=db.prepare(`SELECT *,${stamp} AS at FROM ${table} WHERE account=? ${pick?"AND status='挑中'":''}
        ORDER BY day DESC,at DESC,bvid LIMIT 2000`).all(uid)
      for(const x of records){
        if(!validBv(x.bvid))continue
        const row=rows.get(x.bvid)||{bvid:x.bvid,day:x.day,roundId:pick?x.round_id:'',picked:pick,
          observedAt:x.at,autonomousSelected:pick,delivered:false,commented:false,reviewState:'',
          selectedAt:pick?x.at:0,title:'',up:'',status:x.status,url:'https://www.bilibili.com/video/'+x.bvid}
        if(!pick){row.title=x.title.slice(0,160);row.up=x.up.slice(0,90);row.observedAt||=x.at}
        rows.set(x.bvid,row)
      }
    }
    const sent=db.prepare('SELECT 1 FROM comment_receipts WHERE account=? AND bvid=?')
    const review=columns(db,'video_comment_reviews').length?db.prepare('SELECT state FROM video_comment_reviews WHERE account=? AND bvid=?'):null
    const result={ok:true,rows:[...rows.values()].slice(0,2000)}
    for(const r of result.rows){
      r.commented=r.delivered=Boolean(sent.get(uid,r.bvid))
      r.reviewState=review?.get(uid,r.bvid)?.state||''
    }
    if(includeOwnerWatches&&columns(db,'session_watch_receipts').length){
      const watches=db.prepare('SELECT * FROM session_watch_receipts WHERE account=? ORDER BY recorded_at_ms DESC LIMIT 160').all(uid)
        .filter(x=>ref(x.observation_id)&&validBv(x.bvid)).map(x=>({observationId:x.observation_id,bvid:x.bvid,day:x.day,
          title:x.title.slice(0,160),up:x.up.slice(0,90),observedAt:x.recorded_at_ms,observationKind:x.observation_kind==='focus'?'focus':'watch',
          visualGalleryId:ref(x.visual_gallery_id)?x.visual_gallery_id:''}))
      if(watches.length)result.ownerWatches=watches
    }
    return result
  })}catch{return {ok:false,code:'selection-ledger-unavailable',rows:[]}}
}
