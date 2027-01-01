// Owner-created mutable working directory; not the content-addressed project archive.
// Binding is outside the tool-visible root. No automatic adoption, relocation or deletion.
import {createHash,randomUUID} from 'node:crypto'
import {basename,dirname,isAbsolute,join,relative,sep,parse} from 'node:path'
import {lstatSync,mkdirSync,readFileSync,writeFileSync,rmdirSync,readdirSync,renameSync,unlinkSync,accessSync,constants,statfsSync,opendirSync,linkSync} from 'node:fs'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
import {withDurableFileLockAsync} from './durable-file-lock.mjs'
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
// Cooperating hosts serialize provider activity and binding changes. Keep
// this outside the mutable work tree and separate from the short journal CAS.
export function withNativeOperation(stateDir,scope,run){
  const {file}=owner(stateDir,scope)
  return withDurableFileLockAsync(file+'.lock',run)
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
    check(sel.token===generation&&sel.mode!=='legacy'&&sel.row&&verify(sel,sel.row)===path)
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
export function nativeRelativePath(path){
  return typeof path==='string'&&path.length<=240&&path.split('/').every(part=>
    /^[\p{L}\p{N}_][\p{L}\p{N}_. \-]{0,63}$/u.test(part)&&!/[. ]$/.test(part)&&
    !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i.test(part.split('.')[0].trimEnd()))
}
export function nativeFilePath(root,path){
  check(nativeRelativePath(path))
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
    [2,3].includes(row.schema)&&uuid.test(row.generation)&&Array.isArray(row.history)))
  const seen=new Set()
  for(const r of [row,...row.history||[]]){
    check(uuid.test(r.sessionId)&&!seen.has(r.sessionId)&&isAbsolute(r.root)&&basename(r.root)==='dsh-work-'+r.sessionId&&
      Array.isArray(r.identity)&&r.identity.length===3&&r.identity.every(n=>typeof n==='string'))
    seen.add(r.sessionId)
  }
  return row
}
function local(path,allowMissing=false){
  check(typeof path==='string'&&path===path.trim()&&!/[/\\]{2}/.test(path)&&
    !path.split(/[/\\]/).some(p=>p==='.'||p==='..'||/[. ]$/.test(p)))
  if(process.platform==='win32')check(/^[a-z]:[/\\]/i.test(path)&&!path.slice(2).includes(':'))
  return validateLocalDataPath(path,{allowMissing})
}
function selection(stateDir,scope){
  const {state,file}=owner(stateDir,scope)
  const row=readBinding(file,state,scope)
  const matching=process.env.DAFEIYU_PROGRAM_SCOPE===scope
  // An explicit owner UI binding is authoritative for this scope only;
  // older environment settings remain a compatibility path until adopted.
  const ui=row?.schema===3
  const fixed=!ui&&matching&&process.env.DAFEIYU_DSH_WORKSPACE||undefined
  const configured=!ui&&!fixed&&matching&&process.env.DAFEIYU_DSH_WORKSPACE_PARENT||undefined
  let base
  if(ui)base=dirname(row.root)
  else if(configured){
    try{base=parentDirectory(state,configured).path}catch{}
  }
  const mode=ui?'ui':fixed&&row?'fixed':configured?'managed':row?'legacy':'new'
  const token=digest([scope,row,mode,fixed,configured,base])
  return {state,file,row,base,fixed,mode,token}
}
function verifyRecord(state,r){
  const root=local(r.root)
  check(root===r.root&&sameIdentity(root,r.identity))
  separate(state,root)
  return root
}
function verify(sel,r){
  const root=verifyRecord(sel.state,r)
  if(sel.mode==='fixed')check(root===local(sel.fixed))
  if(sel.mode==='managed')check(sel.base&&within(sel.base,root)&&root!==sel.base)
  return root
}
// Absent selections preserve the old Python path. A broken registered
// binding remains selected and can never trigger an automatic fallback.
export function managedNativeGrant(stateDir,scope){
  if(!stateDir||!scope)return
  let sel
  try{sel=selection(stateDir,scope)}catch{
    try{
      if(storagePathEntry(owner(stateDir,scope).file)||process.env.DAFEIYU_PROGRAM_SCOPE===scope&&
         (process.env.DAFEIYU_DSH_WORKSPACE||process.env.DAFEIYU_DSH_WORKSPACE_PARENT))return {generation:'unavailable'}
    }catch{
      // With an inaccessible core, preserve a denied bound selection.
      return {generation:'unavailable'}
    }
    return
  }
  if(sel.mode==='legacy'||sel.mode==='new'&&!sel.fixed)return
  try{return {path:sel.row&&verify(sel,sel.row),generation:sel.token,ownerSelected:sel.mode==='ui'}}
  catch{
    // Retain the legacy fixed-path diagnostic, which will reject at binding.
    return {path:sel.fixed,generation:sel.token}
  }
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
// An absolute parent is provided only by the local owner management route.
// Permit a new final folder, but never create arbitrary ancestor chains.
function parentDirectory(state,raw){
  const path=local(raw,true)
  check(path.length+47<=420&&!/^dsh-work-/i.test(basename(path)))
  separate(state,path)
  const exists=!!storagePathEntry(path)
  const parent=dirname(path)
  const anchor=exists?local(path):parent===parse(path).root?parent:local(parent)
  return {path,exists,anchor,identity:rootIdentity(anchor)}
}
function candidate(sel,relativePath,parent,inspect=true){
  const base=parent===undefined?sel.base:parent
  check(base&&typeof relativePath==='string'&&relativePath.length<=420)
  const p=parentDirectory(sel.state,base)
  const parts=relativePath?relativePath.split('/'):[]
  check(parts.every(n=>n&&n===n.trim()&&!n.startsWith('.')&&!/[:\\]/.test(n)&&!/^dsh-work-/i.test(n)))
  check(p.exists||!parts.length)
  const raw=join(p.path,...parts)
  const target=parentDirectory(sel.state,raw)
  check(within(p.path,target.path)&&(target.exists||!parts.length))
  if(!inspect)return
  return {path:target.path,parent:p.path,exists:target.exists,
    proof:digest([sel.token,p.path,p.identity,target.path,target.exists,target.identity]),
    ...permissions(target.anchor)}
}
function browse(sel,relativePath,parent){
  const item=candidate(sel,relativePath,parent)
  const children=[]
  let partial=false
  if(item.exists){
    const dir=opendirSync(item.path)
    try{
      for(let i=0;;i++){
        const entry=dir.readSync()
        if(!entry)break
        if(i>=512||children.length>=100){partial=true;break}
        if(!entry.isDirectory()||entry.isSymbolicLink())continue
        try{candidate(sel,[relativePath,entry.name].filter(Boolean).join('/'),parent,false);children.push(entry.name)}catch{}
      }
    }finally{dir.closeSync()}
  }
  return {...item,relativePath,children:children.sort(),partial}
}
export function workspaceStatus(stateDir,scope){
  let view={mode:'new',scope}
  try{
    const sel=selection(stateDir,scope),r=sel.row
    view={mode:sel.mode,scope}
    const suggestedParent=sel.base|| (r?dirname(r.root):join(dirname(sel.state),'dafeiyu-workspaces'))
    if(!r)return {...view,status:'empty',token:sel.token,suggestedParent}
    const history=(r.history||[]).map(v=>({root:v.root,id:v.sessionId}))
    let root
    try{root=verify(sel,r)}catch{
      try{
        check(r.schema!==3)
        root=verifyRecord(sel.state,r)
        view={mode:'legacy',scope}
      }catch{
        // A valid ledger remains authoritative even when the volume or
        // directory identity is absent. Only a verified retired binding
        // can be explicitly restored; no adoption of a same-name directory.
        return {...view,status:'unavailable',token:sel.token,suggestedParent,
          registeredRoot:r.root,history,updated:r.updated,operation:r.operation}
      }
    }
    return {...view,status:'verified',token:sel.token,root,session:r.sessionId.slice(0,8),
      suggestedParent,history,updated:r.updated,operation:r.operation,...permissions(root)}
  }catch{return {...view,status:'unavailable'}}
}
export function workspaceBrowse(stateDir,scope,path,parent){
  const sel=selection(stateDir,scope)
  if(sel.row)verify(sel,sel.row)
  // Fixed/unselected legacy bindings require an explicit owner takeover.
  check(!['fixed','legacy'].includes(sel.mode))
  return browse(sel,path,parent)
}
function publishBinding(sel,row,current){
  const content=JSON.stringify(row)
  check(Buffer.byteLength(content)<=maxBindingBytes)
  const tmp=sel.file+'.'+randomUUID()+'.tmp'
  writeFileSync(tmp,content,{mode:0o600,flag:'wx',flush:true})
  try{
    check(current()&&selection(sel.state,row.scope).token===sel.token)
    if(row.schema===3)verifyRecord(sel.state,row)
    else verify(sel,row)
    if(sel.row)renameSync(tmp,sel.file)
    else linkSync(tmp,sel.file)
  }finally{try{unlinkSync(tmp)}catch{}}
}

// Preparation and copy happen outside the planner lock. Only the final CAS
// runs under that lock. Never recursively remove a failed or unverified copy.
export async function prepareWorkspace(stateDir,scope,body,live){
  check(live())
  const sel=selection(stateDir,scope),old=sel.row
  check(sel.token===body.token)
  const {action}=body
  if(old&&action!=='restore')(action==='adopt'?verifyRecord(sel.state,old):verify(sel,old))
  let next,history=old?.history||[],schema=old?.schema===3||body.parent!==undefined||action==='adopt'?3:2
  if(action==='adopt'){
    check(old&&['fixed','legacy','managed'].includes(sel.mode))
    next=record(old)
  }else{
    check(['new','managed','ui'].includes(sel.mode))
    if(action==='restore'){
      next=history.find(x=>x.sessionId===body.id)
      check(next&&permissions(verify(sel,next)).writable)
      history=history.filter(x=>x!==next)
    }else{
      check(action==='initialize'?!old:old&&['switch','migrate'].includes(action))
      const target=candidate(sel,body.path,body.parent)
      check(target.proof===body.proof&&target.readable&&target.writable)
      const sessionId=randomUUID(),root=join(target.path,'dsh-work-'+sessionId)
      separate(sel.state,root)
      if(action==='migrate'){
        const {checkCopySource}=await import('./study-native-transfer.mjs')
        await checkCopySource(old.root,()=>live()&&verify(sel,old))
      }
      check(live()&&candidate(sel,body.path,body.parent).proof===body.proof&&selection(stateDir,scope).token===body.token)
      if(!target.exists)mkdirSync(target.path,{mode:0o700})
      mkdirSync(root,{mode:0o700})
      next={root,sessionId,identity:rootIdentity(root)}
      if(schema===3)verifyRecord(sel.state,next)
      else verify(sel,next)
      if(action==='migrate'){
        const {copyWorkspace}=await import('./study-native-transfer.mjs')
        await copyWorkspace(old.root,root,()=>live()&&verify(sel,old)&&verifyRecord(sel.state,next))
      }
    }
    if(old)history=[record(old),...history]
  }
  const row={schema,state:sel.state,scope,...record(next),history,generation:randomUUID(),updated:Date.now(),operation:action}
  return ()=>{
    check(live())
    if(old&&action!=='restore')(action==='adopt'?verifyRecord(sel.state,old):verify(sel,old))
    publishBinding(sel,row,live)
    return row.sessionId
  }
}
