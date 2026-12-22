/**
 * Public comment visibility is observation, NOT submission, send failure,
 * permission to retry, or proof the recipient received a notification.
 * Read-only checks use the existing MCP read reservation and shared budget.
 * The former direct Cookie/fetch CLI was not account-scoped or budgeted.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { validateLocalDataPath, storagePathEntry } from './storage-location.mjs'
const BV=/^BV[0-9A-Za-z]{10}$/, ID=/^[1-9]\d{0,29}$/, SCOPE=/^[a-f0-9]{16}$/
const FILE='verify-state.json', MAX_BYTES=2*1024*1024
const statuses=new Set(['public-observed','not-found','not-public','identity-mismatch','unavailable'])
const exact=value=>ID.test(String(value||''))&&Number.isSafeInteger(Number(value))?String(value):''
export function commentVisibilityCoordinates(row){
  const bvid=String(row?.bvid||''),rpid=exact(row?.rpid),root=row?.kind==='reply'?exact(row?.root):row?.kind==='top'?rpid:''
  return BV.test(bvid)&&rpid&&root?{bvid,rpid,root}:null
}
const keyOf=row=>JSON.stringify([row.bvid,row.root,row.rpid])
const validIdentity=value=>SCOPE.test(String(value?.accountTag||''))&&ID.test(String(value?.uid||''))&&Number.isSafeInteger(value?.generation)
const sameIdentity=(a,b)=>validIdentity(a)&&validIdentity(b)&&a.accountTag===b.accountTag&&a.uid===b.uid&&a.generation===b.generation
function safeFile(dir){
  validateLocalDataPath(dir,{allowMissing:true})
  const path=join(dir,FILE),st=storagePathEntry(path)
  if(st&&(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>MAX_BYTES))throw Error('评论可见性账本不安全')
  return path
}
function load(dir,identity){
  const empty=()=>({version:2,identity,records:{}})
  try{
    const path=safeFile(dir),raw=JSON.parse(readFileSync(path,'utf8'))
    if(raw?.version!==2||!sameIdentity(raw.identity,identity)||!raw.records||typeof raw.records!=='object'||Array.isArray(raw.records))return empty()
    return raw
  }catch{return empty()}
}
const project=value=>{
  if(!statuses.has(value?.status)||!Number.isSafeInteger(value.at)||value.at<=0)return null
  return {status:value.status,at:value.at,...(Number.isSafeInteger(value.pages)&&value.pages>=0&&value.pages<=3?{pages:value.pages}:{}),...(value.coverage==='complete'||value.coverage==='partial'?{coverage:value.coverage}:{})}
}
export function commentVisibilitySnapshot(accountRuntimeDir,identity){
  if(!accountRuntimeDir||!validIdentity(identity))return ()=>null
  const ledger=load(accountRuntimeDir,identity)
  return row=>{const coords=commentVisibilityCoordinates(row);return coords?project(ledger.records[keyOf(coords)]):null}
}
function save(dir,ledger){
  const path=safeFile(dir);mkdirSync(dir,{recursive:true,mode:0o700});safeFile(dir)
  let raw=JSON.stringify(ledger)+'\n'
  // Keep the most recent exact observations inside the existing local file-size
  // ceiling; older absent entries fall back to unknown, never to success.
  if(Buffer.byteLength(raw)>MAX_BYTES){
    const ordered=Object.keys(ledger.records).sort((a,b)=>(ledger.records[a]?.at||0)-(ledger.records[b]?.at||0))
    for(const k of ordered){delete ledger.records[k];raw=JSON.stringify(ledger)+'\n';if(Buffer.byteLength(raw)<=MAX_BYTES)break}
  }
  const tmp=path+'.'+randomUUID()+'.tmp'
  try{writeFileSync(tmp,raw,{flag:'wx',mode:0o600});renameSync(tmp,path)}finally{rmSync(tmp,{force:true})}
}
export function classifyCommentVisibility(coords,wire,expectedUid,at=Date.now()){
  const unavailable={status:'unavailable',at}
  if(!coords||!wire||wire.view!=='anonymous-public'||wire.bvid!==coords.bvid||String(wire.root)!==coords.root||String(wire.target_rpid)!==coords.rpid||
     !Number.isInteger(wire.pages_read)||wire.pages_read<1||wire.pages_read>3||!['complete','partial'].includes(wire.coverage))return unavailable
  const base={at,pages:wire.pages_read,coverage:wire.coverage}
  if(wire.found===false)return {...base,status:'not-found'}
  if(wire.found!==true||String(wire.observed?.rpid)!==coords.rpid||!ID.test(String(wire.observed?.mid||'')))return unavailable
  if(String(wire.observed.mid)!==String(expectedUid))return {...base,status:'identity-mismatch'}
  if(wire.observed.invisible===true)return {...base,status:'not-public'}
  if(wire.observed.invisible!==false)return unavailable
  return {...base,status:'public-observed'}
}
export async function verifyRecent(accountRuntimeDir,{identity,rows=[],readPublic,isCurrent=()=>false,now=Date.now,max=6,force=false,log=()=>{}}={}){
  if(!validIdentity(identity)||typeof readPublic!=='function'||!isCurrent())return {ok:false,checked:[],skipped:0,error:'当前账号或读取作用域不可核验'}
  const ledger=load(accountRuntimeDir,identity),checked=[],keys=new Set();let skipped=0
  for(const row of rows){
    if(checked.length>=Math.max(1,Math.min(6,max)))break
    const coords=commentVisibilityCoordinates(row)
    if(!coords||row.hasReceipt!==true){skipped++;continue}
    const key=keyOf(coords);if(keys.has(key))continue;keys.add(key)
    const prev=project(ledger.records[key])
    if(!force&&prev&&now()-prev.at<7*86400000){skipped++;continue}
    if(!isCurrent())break
    let result
    try{result=classifyCommentVisibility(coords,await readPublic(coords),identity.uid,now())}catch{result={status:'unavailable',at:now()}}
    if(!isCurrent())break
    ledger.records[key]=result
    try{save(accountRuntimeDir,ledger)}catch{return {ok:false,checked,skipped,error:'公开复核账本写入失败，未重发评论'}}
    checked.push({...coords,...result})
    log('评论公开复核：'+result.status+'（独立只读；不改变发送判重）')
  }
  return {ok:isCurrent(),checked,skipped,text:'接口提交与公开可见是不同状态；未查到不等于提交失败，禁止自动重发。'}
}
