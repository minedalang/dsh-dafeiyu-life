// Owner-created mutable working directory; not the content-addressed project archive.
// Binding is outside the tool-visible root. No automatic adoption, relocation or deletion.
import {randomUUID} from 'node:crypto'
import {basename,dirname,isAbsolute,join,relative,sep} from 'node:path'
import {lstatSync,mkdirSync,readFileSync,writeFileSync,rmdirSync,readdirSync} from 'node:fs'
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
    check(!storagePathEntry(join(p,'project-space.json'))&&!storagePathEntry(join(p,'space-v1.json')))
}
export function openNativeWorkspace(stateDir,scope,path){
  const {state,file}=owner(stateDir,scope)
  const root=validateLocalDataPath(path)
  separate(state,root)
  const s=lstatSync(file)
  check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=4096)
  const info=JSON.parse(readFileSync(file,'utf8'))
  check(info.schema===1&&info.scope===scope&&info.state===state&&info.root===root&&uuid.test(info.sessionId)&&
    basename(root)==='dsh-work-'+info.sessionId&&JSON.stringify(info.identity)===JSON.stringify(rootIdentity(root)))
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
        if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>4096)continue
        const row=JSON.parse(readFileSync(file,'utf8'))
        if(row.schema===1&&row.state===state&&name==='native-workspace-'+row.scope+'.json'&&uuid.test(row.sessionId))ids.add(row.sessionId)
      }catch{}
    }
  }catch{}
  return ids
}
