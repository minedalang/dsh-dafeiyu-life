// Owner-created mutable working directory; not the content-addressed project archive.
// Binding is outside the tool-visible root. No automatic adoption, relocation or deletion.
import {createHash,randomUUID} from 'node:crypto'
import {basename,dirname,isAbsolute,join,relative,sep} from 'node:path'
import {lstatSync,mkdirSync,readFileSync,writeFileSync,rmdirSync,readdirSync,renameSync,unlinkSync,accessSync,constants,statfsSync,opendirSync,linkSync} from 'node:fs'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
import {assertColdRestoreClear} from './cold-restore-fence.mjs'

const check=ok=>{if(!ok)throw Error('native-workspace-invalid')}
const within=(a,b)=>{const d=relative(a,b);return !isAbsolute(d)&&d!=='..'&&!d.startsWith('..'+sep)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
function owner(stateDir,scope){
  const state=validateLocalDataPath(stateDir)
  assertColdRestoreClear(state)
  check(/^[a-f0-9]{16}$/.test(scope))
  return {state,file:join(state,'native-workspace-'+scope+'.json')}
}
function rootIdentity(root){
  const s=lstatSync(root,{bigint:true})
  check(s.isDirectory()&&!s.isSymbolicLink()&&s.ino>0n)
  return [s.dev,s.ino,s.birthtimeNs].map(String)
}
function separate(state,root){
  check(!within(state,root)&&!within(root,state))
  // Never place a writable native directory inside an immutable project/art archive.
  for(let p=root;p!==dirname(p);p=dirname(p))
    check((p===root||!/^dsh-work-/i.test(basename(p)))&&!storagePathEntry(join(p,'project-space.json'))&&!storagePathEntry(join(p,'space-v1.json')))
}
export function openNativeWorkspace(stateDir,scope,path,generation){
  if(generation!==undefined){
    const sel=selection(stateDir,scope)
    check(sel.token===generation&&sel.base&&sel.row&&verify(sel,sel.row)===path)
    return {root:path,sessionId:sel.row.sessionId}
  }
  const {state,file}=owner(stateDir,scope)
  const root=validateLocalDataPath(path)
  separate(state,root)
  const info=readBinding(file,state,scope)
  check(info?.root===root&&sameIdentity(root,info.identity))
  return {root,sessionId:info.sessionId}
}
export function createNativeWorkspace(stateDir,scope,parent){
  const {state,file}=owner(stateDir,scope)
  check(!storagePathEntry(file))
  const sessionId=randomUUID(),root=join(validateLocalDataPath(parent),'dsh-work-'+sessionId)
  separate(state,root)
  mkdirSync(root,{mode:0o700})
  try{
    writeFileSync(file,JSON.stringify({schema:1,scope,state,root,sessionId,identity:rootIdentity(root)}),{flag:'wx',mode:0o600,flush:true})
  }catch(e){try{rmdirSync(root)}catch{};throw e}
  return openNativeWorkspace(stateDir,scope,root)
}
// Relative, portable text-file names only. Check every ancestor, reject hardlinks,
// symlinks, Windows devices/ADS, dot directories, control characters and aliases.
export function nativeFilePath(root,path){
  check(typeof path==='string'&&path.length<=240&&path.split('/').every(part=>
    /^[\p{L}\p{N}_][\p{L}\p{N}_. \-]{0,63}$/u.test(part)&&!/[. ]$/.test(part)&&
    !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i.test(part.split('.')[0].trimEnd())))
  validateLocalDataPath(root)
  const parts=path.split('/')
  let file=root
  for(let i=0;i<parts.length;i++){
    file=join(file,parts[i])
    const s=storagePathEntry(file)
    if(!s)continue
    check(!s.isSymbolicLink()&&(i<parts.length-1?s.isDirectory():s.isFile()&&s.nlink===1&&s.size<=1024*1024))
  }
  check(within(root,file)&&file!==root)
  return file
}

// Owner-side directory selection only, including offline/missing work volumes.
// A damaged external volume must not make a work Session eligible as main.
export function nativeSessionIds(stateDir){
  const ids=new Set()
  try{
    const state=validateLocalDataPath(stateDir)
    for(const name of readdirSync(state).filter(n=>/^native-workspace-[a-f0-9]{16}\.json$/.test(n))){
      try{
        const file=join(state,name),s=lstatSync(file)
        if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>maxBindingBytes)continue
        const row=JSON.parse(readFileSync(file,'utf8'))
        if(row.state===state&&name==='native-workspace-'+row.scope+'.json'){
          if(uuid.test(row.sessionId))ids.add(row.sessionId)
          if(Array.isArray(row.history))for(const old of row.history)if(uuid.test(old?.sessionId))ids.add(old.sessionId)
        }
      }catch{}
    }
  }catch{}
  return ids
}

// Keep the binding outside model-writable storage. A single atomic pointer holds
// the active directory and retired IDs, including when a disk is absent.
const maxBindingBytes=1024*1024
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const sameIdentity=(path,id)=>JSON.stringify(rootIdentity(path))===JSON.stringify(id)
const record=({root,sessionId,identity})=>({root,sessionId,identity})
function readBinding(file,state,scope){
  const s=storagePathEntry(file)
  if(!s)return
  check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=maxBindingBytes)
  const row=JSON.parse(readFileSync(file,'utf8'))
  check(row.scope===scope&&row.state===state&&(row.schema===1&&row.history===undefined&&row.generation===undefined||
    row.schema===2&&uuid.test(row.generation)&&Array.isArray(row.history)))
  const seen=new Set()
  for(const r of [row,...row.history||[]]){
    check(uuid.test(r.sessionId)&&!seen.has(r.sessionId)&&isAbsolute(r.root)&&basename(r.root)==='dsh-work-'+r.sessionId&&
      Array.isArray(r.identity)&&r.identity.length===3&&r.identity.every(n=>typeof n==='string'))
    seen.add(r.sessionId)
  }
  return row
}
function local(path){
  check(typeof path==='string'&&path===path.trim()&&!/[/\\]{2}/.test(path)&&
    !path.split(/[/\\]/).some(p=>p==='.'||p==='..'||/[. ]$/.test(p)))
  if(process.platform==='win32')check(/^[a-z]:[/\\]/i.test(path)&&!path.slice(2).includes(':'))
  return validateLocalDataPath(path)
}
function selection(stateDir,scope){
  const {state,file}=owner(stateDir,scope)
  const row=readBinding(file,state,scope)
  const fixed=process.env.DAFEIYU_DSH_WORKSPACE
  const base=fixed?undefined:local(process.env.DAFEIYU_DSH_WORKSPACE_PARENT)
  if(base){check(!/^dsh-work-/i.test(basename(base)));separate(state,base)}
  const token=digest([scope,row,fixed,base,base&&rootIdentity(base)])
  return {state,file,row,base,fixed,token}
}
function verify(sel,r){
  const root=local(r.root)
  check(root===r.root&&sameIdentity(root,r.identity))
  separate(sel.state,root)
  check(sel.fixed?root===local(sel.fixed):within(sel.base,root)&&root!==sel.base)
  return root
}
// Explicitly selecting managed mode suppresses legacy execution even before
// initialization or when its volume, permission or binding is unavailable.
export function managedNativeGrant(stateDir,scope){
  try{
    const sel=selection(stateDir,scope)
    return {path:sel.row&&verify(sel,sel.row),generation:sel.token}
  }catch{return {generation:'unavailable'}}
}
function permissions(path){
  const has=mode=>{try{accessSync(path,mode|constants.X_OK);return true}catch{return false}}
  const result={readable:has(constants.R_OK),writable:has(constants.W_OK)}
  try{
    const s=statfsSync(path)
    result.free=s.bavail*s.bsize
    result.total=s.blocks*s.bsize
  }catch{}
  return result
}
function candidate(sel,relativePath,inspect=true){
  check(sel.base&&typeof relativePath==='string'&&relativePath.length<=420)
  const parts=relativePath?relativePath.split('/'):[]
  check(parts.every(n=>n&&n===n.trim()&&!n.startsWith('.')&&!/[:\\]/.test(n)&&!/^dsh-work-/i.test(n)))
  const path=local(join(sel.base,...parts))
  check(within(sel.base,path)&&path.length+47<=420)
  separate(sel.state,path)
  if(!inspect)return
  return {path,proof:digest([sel.token,path,rootIdentity(path)]),...permissions(path)}
}
function browse(sel,relativePath){
  const item=candidate(sel,relativePath)
  const children=[]
  const dir=opendirSync(item.path)
  let partial=false
  try{
    for(let i=0;;i++){
      const entry=dir.readSync()
      if(!entry)break
      if(i>=512||children.length>=100){partial=true;break}
      if(!entry.isDirectory()||entry.isSymbolicLink())continue
      try{candidate(sel,[relativePath,entry.name].filter(Boolean).join('/'),false);children.push(entry.name)}catch{}
    }
  }finally{dir.closeSync()}
  return {...item,relativePath,children:children.sort(),partial}
}
export function workspaceStatus(stateDir,scope){
  const fixed=!!process.env.DAFEIYU_DSH_WORKSPACE
  const mode=process.env.DAFEIYU_PROGRAM_SCOPE!==scope?'scope':fixed?'fixed':process.env.DAFEIYU_DSH_WORKSPACE_PARENT?'managed':'disabled'
  const view={mode,scope}
  if(mode==='scope'||mode==='disabled')return {...view,status:'disabled'}
  try{
    const sel=selection(stateDir,scope),r=sel.row
    if(!r)return {...view,status:fixed?'unavailable':'empty',token:fixed?undefined:sel.token}
    const root=verify(sel,r)
    const history=(r.history||[]).map(v=>({root:v.root,id:v.sessionId}))
    return {...view,status:'verified',token:sel.token,root,session:r.sessionId.slice(0,8),
      history,updated:r.updated,operation:r.operation,...permissions(root)}
  }catch{return {...view,status:'unavailable'}}
}
export function workspaceBrowse(stateDir,scope,path){
  check(process.env.DAFEIYU_PROGRAM_SCOPE===scope)
  const sel=selection(stateDir,scope)
  if(sel.row)verify(sel,sel.row)
  return browse(sel,path)
}
function publishBinding(sel,row,current){
  const content=JSON.stringify(row)
  check(Buffer.byteLength(content)<=maxBindingBytes)
  const tmp=sel.file+'.'+randomUUID()+'.tmp'
  writeFileSync(tmp,content,{mode:0o600,flag:'wx',flush:true})
  try{
    check(current()&&selection(sel.state,row.scope).token===sel.token)
    verify(sel,row)
    if(sel.row)renameSync(tmp,sel.file)
    else linkSync(tmp,sel.file)
  }finally{try{unlinkSync(tmp)}catch{}}
}

// Preparation and copy happen outside the planner lock. Only the final CAS
// runs under that lock. Never recursively remove a failed or unverified copy.
export async function prepareWorkspace(stateDir,scope,body,live){
  check(live()&&process.env.DAFEIYU_PROGRAM_SCOPE===scope)
  const sel=selection(stateDir,scope),old=sel.row
  check(sel.base&&sel.token===body.token)
  if(old)verify(sel,old)
  const {action}=body
  let next,history=old?.history||[]
  if(action==='restore'){
    next=history.find(x=>x.sessionId===body.id)
    check(next&&permissions(verify(sel,next)).writable)
    history=history.filter(x=>x!==next)
  }else{
    check(action==='initialize'?!old:old&&['switch','migrate'].includes(action))
    const target=candidate(sel,body.path)
    check(target.proof===body.proof&&target.readable&&target.writable)
    const sessionId=randomUUID(),root=join(target.path,'dsh-work-'+sessionId)
    separate(sel.state,root)
    if(action==='migrate'){
      const {checkCopySource}=await import('./study-native-transfer.mjs')
      await checkCopySource(old.root,()=>live()&&verify(sel,old))
      check(live()&&candidate(sel,body.path).proof===body.proof&&selection(stateDir,scope).token===body.token)
    }
    mkdirSync(root,{mode:0o700})
    next={root,sessionId,identity:rootIdentity(root)}
    verify(sel,next)
    if(action==='migrate'){
      const {copyWorkspace}=await import('./study-native-transfer.mjs')
      await copyWorkspace(old.root,root,()=>live()&&verify(sel,old)&&verify(sel,next))
    }
  }
  if(old)history=[record(old),...history]
  const row={schema:2,state:sel.state,scope,...record(next),history,generation:randomUUID(),updated:Date.now(),operation:action}
  return ()=>{
    check(live()&&process.env.DAFEIYU_PROGRAM_SCOPE===scope)
    if(old)verify(sel,old)
    publishBinding(sel,row,live)
    return row.sessionId
  }
}
