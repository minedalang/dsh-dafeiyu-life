/** Offline projection into the existing video ledger. Backup content is data,
 * never executable schema. No old selection, creator/folder grant or pending
 * review is reintroduced as authority. Contracts mirror _action_conn and
 * _claim_session_manual_action in vendor/bilibili-mcp/mcp_server.py.
 */
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {existsSync,lstatSync} from 'node:fs'
import {validateLocalDataPath} from './storage-location.mjs'
const require=createRequire(import.meta.url)
const VIDEO='video-actions.sqlite3'
const tables=[
  {name:'actions',schema:"uid TEXT NOT NULL,bvid TEXT NOT NULL,kind TEXT NOT NULL,day TEXT NOT NULL,status TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '',PRIMARY KEY(uid,bvid,kind)",cols:'uid,bvid,kind,day,status,detail',scope:'uid'},
  {name:'comment_receipts',schema:'account TEXT NOT NULL,bvid TEXT NOT NULL,rpid TEXT NOT NULL,day TEXT NOT NULL,PRIMARY KEY(account,bvid,rpid)',cols:'account,bvid,rpid,day',scope:'account'},
  {name:'video_comment_reviews',schema:'account TEXT NOT NULL,bvid TEXT NOT NULL,state TEXT NOT NULL,updated_at_ms INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(account,bvid)',cols:'account,bvid,state,updated_at_ms',scope:'account',defaults:{updated_at_ms:'0'},accept:r=>['passed','uncertain','verified'].includes(r.state)},
  {name:'selected_videos',schema:"account TEXT NOT NULL,bvid TEXT NOT NULL,day TEXT NOT NULL,round_id TEXT NOT NULL DEFAULT '',status TEXT NOT NULL CHECK(status='挑中'),recorded_at_ms INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(account,bvid)"},
  {name:'seen_observations',schema:"account TEXT NOT NULL,bvid TEXT NOT NULL,day TEXT NOT NULL,title TEXT NOT NULL DEFAULT '',up TEXT NOT NULL DEFAULT '',status TEXT NOT NULL,recorded_at_ms INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(account,bvid)",cols:'account,bvid,day,title,up,status,recorded_at_ms',scope:'account',defaults:{recorded_at_ms:'0'}},
  {name:'session_watch_receipts',schema:"account TEXT NOT NULL,observation_id TEXT NOT NULL,bvid TEXT NOT NULL,day TEXT NOT NULL,title TEXT NOT NULL,up TEXT NOT NULL,recorded_at_ms INTEGER NOT NULL,visual_gallery_id TEXT NOT NULL DEFAULT '',observation_kind TEXT NOT NULL DEFAULT 'watch',PRIMARY KEY(account,observation_id)",cols:'account,observation_id,bvid,day,title,up,recorded_at_ms,visual_gallery_id,observation_kind',scope:'account',defaults:{observation_kind:"'watch'"}},
  {name:'session_manual_actions',schema:"uid TEXT NOT NULL,kind TEXT NOT NULL,target TEXT NOT NULL,body_hash TEXT NOT NULL,day TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '',PRIMARY KEY(uid,kind,target,body_hash,day)",cols:'uid,kind,target,body_hash,day,status,created_at,detail',scope:'uid'},
  {name:'created_folders',schema:'uid TEXT NOT NULL,title TEXT NOT NULL,fid INTEGER NOT NULL,day TEXT NOT NULL,PRIMARY KEY(uid,title)'},
]
export function activatePortableVideoHistory(stage,businessScopes){
  const source=join(stage,'disaster-history','sqlite',VIDEO),target=join(stage,VIDEO)
  if(!existsSync(source)||!businessScopes.length)return {database:null,rows:{},reason:'no-scoped-business-video-ledger'}
  const {DatabaseSync}=require('node:sqlite')
  const input=new DatabaseSync(source,{readOnly:true}),counts={}
  let output
  try{
    input.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
    if(input.prepare('PRAGMA quick_check').get()?.quick_check!=='ok')throw Error('历史视频账本完整性检查失败')
    const actual=new Map(input.prepare('PRAGMA table_list').all().filter(r=>r.schema==='main'&&r.type==='table').map(r=>[r.name,r]))
    output=new DatabaseSync(target);output.exec('PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE')
    for(const t of tables){
      output.exec(`CREATE TABLE ${t.name} (${t.schema})`)
      if(!t.cols||!actual.has(t.name))continue
      const columns=t.cols.split(','),available=new Set(input.prepare(`PRAGMA table_info(${t.name})`).all().map(r=>r.name))
      if(columns.some(c=>!available.has(c)&&!Object.hasOwn(t.defaults||{},c)))continue
      const expressions=columns.map(c=>available.has(c)?`"${c}"`:`${t.defaults[c]} AS "${c}"`)
      const select=input.prepare(`SELECT ${expressions.join(',')} FROM ${t.name} WHERE "${t.scope}"=?`)
      select.setReadBigInts(true)
      const insert=output.prepare(`INSERT INTO ${t.name}(${t.cols}) VALUES(${columns.map(()=>'?').join(',')})`)
      counts[t.name]=0
      for(const {uid} of businessScopes)for(const row of select.iterate(uid)){
        if(row[t.scope]!==uid||columns.some(c=>c==='recorded_at_ms'||c==='updated_at_ms'?typeof row[c]!=='bigint':typeof row[c]!=='string')||(t.accept&&!t.accept(row)))continue
        insert.run(...columns.map(c=>row[c]));counts[t.name]++
      }
    }
    output.exec('COMMIT')
    if(output.prepare('PRAGMA quick_check').get()?.quick_check!=='ok')throw Error('历史视频账本接入后核验失败')
    return {database:VIDEO,rows:counts}
  }finally{try{output?.close()}finally{input.close()}}
}

// This is a logical export, not a second live ledger. Only the original
// account-scoped watch receipt table is memory-related; mixed write tables
// must never enter an independent memory export.
export const WATCH_HISTORY_FILE='session-watch-receipts-v1.json'
const watch=tables.find(t=>t.name==='session_watch_receipts'),watchColumns=watch.cols.split(',')
const checkedWatch=(r,known)=>r&&known.has(r.account)&&typeof r.observation_id==='string'&&/^[a-f0-9]{32}$/.test(r.observation_id)&&typeof r.bvid==='string'&&/^BV[0-9A-Za-z]{10}$/.test(r.bvid)&&
  typeof r.day==='string'&&typeof r.title==='string'&&typeof r.up==='string'&&Number.isSafeInteger(r.recorded_at_ms)&&r.recorded_at_ms>=0&&
  typeof r.visual_gallery_id==='string'&&(r.visual_gallery_id===''||/^[a-f0-9]{32}$/.test(r.visual_gallery_id))&&['watch','focus'].includes(r.observation_kind)
export function validatePortableWatchHistory(content,scopes){
  const x=JSON.parse(content),known=new Set(scopes.map(r=>r.uid)),ids=new Set()
  if(x?.version!==1||!known.size||!Array.isArray(x.rows))throw Error('观看回执备份缺少明确账号归属')
  for(const r of x.rows){
    if(!checkedWatch(r,known)||Object.keys(r).length!==watchColumns.length||watchColumns.some(c=>!Object.hasOwn(r,c)))throw Error('观看回执备份结构不合法')
    const id=r.account+':'+r.observation_id;if(ids.has(id))throw Error('观看回执备份包含重复观察');ids.add(id)
  }
  return x.rows
}
export function exportPortableWatchHistory(root,scopes,maxBytes){
  if(!scopes.length)return null
  validateLocalDataPath(root)
  const path=join(root,VIDEO),rows=[],known=new Set(scopes.map(r=>r.uid))
  let bytes=Buffer.byteLength('{"version":1,"rows":[]}\n')
  for(const suffix of ['', '-wal','-shm','-journal']){
    let info;try{info=lstatSync(path+suffix)}catch(e){if(e.code==='ENOENT')continue;throw e}
    if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1)throw Error('观看回执备份存在链接或非普通文件：'+VIDEO+suffix)
  }
  if(existsSync(path)){
    const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(path,{readOnly:true})
    try{
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA busy_timeout=2000; BEGIN')
      const table=db.prepare('PRAGMA table_list').all().find(r=>r.schema==='main'&&r.name===watch.name)
      if(table){
        if(table.type!=='table')throw Error('观看回执账本不是普通数据表')
        const actual=new Set(db.prepare(`PRAGMA table_info(${watch.name})`).all().map(r=>r.name))
        if(watchColumns.some(c=>!actual.has(c)&&!Object.hasOwn(watch.defaults,c)))throw Error('观看回执账本格式不兼容')
        const select=db.prepare(`SELECT ${watchColumns.map(c=>actual.has(c)?`"${c}"`:`${watch.defaults[c]} AS "${c}"`).join(',')} FROM ${watch.name} WHERE account=? ORDER BY observation_id`)
        for(const {uid} of scopes)for(const row of select.iterate(uid)){
          if(!checkedWatch(row,known))throw Error('观看回执账本结构不合法')
          bytes+=Buffer.byteLength(JSON.stringify(row))+(rows.length?1:0)
          if(bytes>maxBytes)throw Error('观看回执超过原单文件备份上限，未生成不完整备份')
          rows.push(row)
        }
      }
      db.exec('COMMIT')
    }finally{db.close()}
  }
  const content=JSON.stringify({version:1,rows})+'\n';validatePortableWatchHistory(content,scopes);return content
}
export function activatePortableWatchHistory(stage,content,scopes){
  if(!content)return {rows:0}
  const rows=validatePortableWatchHistory(content,scopes),path=join(stage,VIDEO)
  const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(path)
  let inserted=0
  try{
    db.exec('PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE')
    for(const t of tables)db.exec(`CREATE TABLE IF NOT EXISTS ${t.name} (${t.schema})`)
    const find=db.prepare(`SELECT ${watch.cols} FROM ${watch.name} WHERE account=? AND observation_id=?`)
    const insert=db.prepare(`INSERT INTO ${watch.name}(${watch.cols}) VALUES(${watchColumns.map(()=>'?').join(',')})`)
    for(const r of rows){
      const prior=find.get(r.account,r.observation_id)
      if(prior){if(watchColumns.some(c=>prior[c]!==r[c]))throw Error('两份备份的同一观看回执存在冲突；原资料不切换');continue}
      insert.run(...watchColumns.map(c=>r[c]));inserted++
    }
    db.exec('COMMIT')
    if(db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok')throw Error('观看回执恢复后核验失败')
    return {rows:rows.length,inserted}
  }finally{db.close()}
}
