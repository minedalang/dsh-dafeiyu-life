// Content-addressed, offline copies. Never execute files from a user volume.
import {createHash,randomUUID} from 'node:crypto'
import {basename,dirname,join,relative,isAbsolute,sep} from 'node:path'
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,writeFileSync,statfsSync} from 'node:fs'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
import {assertColdRestoreClear} from './cold-restore-fence.mjs'
import {programAllowed} from './study-project.mjs'

const hash=x=>createHash('sha256').update(x).digest('hex')
const check=v=>{if(!v)throw Error('workspace-invalid')}
const marker='project-space.json'
const write=(file,data)=>writeFileSync(file,data,{flag:'wx',mode:0o600,flush:true})
const local=raw=>{
  if(process.platform==='win32')check(typeof raw==='string'&&/^[a-z]:[\\/]/i.test(raw.trim()))
  return validateLocalDataPath(raw)
}
function within(a,b){
  const d=relative(a,b)
  return !isAbsolute(d)&&d!=='..'&&!d.startsWith('..'+sep)
}
function read(path){
  const s=lstatSync(path)
  check(s.isFile()&&s.nlink===1&&s.size>0&&s.size<=98304)
  return readFileSync(path)
}
function owner(stateDir,scope,dir){
  const state=local(stateDir)
  assertColdRestoreClear(state)
  check(/^[a-f0-9]{16}$/.test(scope)&&(!dir||!within(state,dir)&&!within(dir,state)))
  return hash(JSON.stringify([state,scope]))
}
export function openWorkspace(stateDir,scope,path){
  const dir=local(path),data=read(join(dir,marker))
  check(basename(dir)==='fish-'+hash(data).slice(0,24))
  const info=JSON.parse(data)
  check(info.version===1&&info.owner===owner(stateDir,scope,dir))
  return dir
}
export function createWorkspace(stateDir,scope,parent){
  const base=local(parent)
  for(let p=base;p!==dirname(p);p=dirname(p))
    check(!storagePathEntry(join(p,marker))&&!storagePathEntry(join(p,'space-v1.json')))
  const data=JSON.stringify({version:1,owner:owner(stateDir,scope),nonce:randomUUID()})
  const dir=join(base,'fish-'+hash(data).slice(0,24))
  owner(stateDir,scope,dir)
  mkdirSync(dir,{mode:0o700})
  write(join(dir,marker),data)
  return openWorkspace(stateDir,scope,dir)
}
const fixed=['main.py','materials.json','outputs.json','result.txt','skill.py','receipt.json']
const digest=files=>hash(JSON.stringify(fixed.filter(k=>files[k]).map(k=>[k,hash(files[k])])))
function load(dir){
  const names=readdirSync(local(dir))
  check(names.every(k=>fixed.includes(k))&&['main.py','materials.json','receipt.json'].every(k=>names.includes(k)))
  return Object.fromEntries(names.map(k=>[k,read(join(dir,k))]))
}
function put(root,name,files,current){
  const target=join(root,name),key=digest(files)
  check(name.endsWith('-'+key)&&current())
  if(storagePathEntry(target)){
    check(digest(load(target))===key)
    return 'workspace-existing'
  }
  const tmp=mkdtempSync(join(root,'.pending-'))
  try{
    for(const [k,v] of Object.entries(files))write(join(tmp,k),v)
    check(digest(load(tmp))===key&&current()&&!storagePathEntry(target))
    renameSync(tmp,target)
    check(digest(load(target))===key)
    return 'workspace-saved'
  }finally{if(storagePathEntry(tmp))rmSync(tmp,{recursive:true,force:true})}
}
export function exportProject({stateDir,scope,path,state,row,current}){
  if(!row?.program||!programAllowed(row,state))return
  try{
    const root=openWorkspace(stateDir,scope,path)
    const {code,files:materials,output,outputs,...run}=row.program
    const {code:skill,...record}=row.pythonSkill||{}
    const receipt={id:row.id,number:row.number,run,skill:skill?record:null,
      review:row.insight?.basis==='program'?row.insight:undefined}
    const files={'main.py':code,'materials.json':JSON.stringify(materials,null,2),'receipt.json':JSON.stringify(receipt,null,2),
      ...(outputs?{'outputs.json':JSON.stringify(outputs,null,2)}:{}),
      ...(output?{'result.txt':output}:{}),...(skill?{'skill.py':skill}:{})}
    return put(root,'p'+row.id+'-v'+row.number+'-'+digest(files),files,
      ()=>current()===true&&openWorkspace(stateDir,scope,path)===root)
  }catch{return 'workspace-unavailable'}
}
export function auditWorkspace(stateDir,scope,path,parent){
  const root=openWorkspace(stateDir,scope,path)
  const names=readdirSync(root).filter(n=>n!==marker).sort()
  function verified(name){
    check(/^p[1-9]\d*-v[1-9]\d*-[a-f0-9]{64}$/.test(name))
    const files=load(join(root,name))
    check(name.endsWith('-'+digest(files)))
    const {id,number}=JSON.parse(files['receipt.json'])
    check(name.startsWith('p'+id+'-v'+number+'-'))
    return files
  }
  let bytes=0
  for(const name of names)for(const b of Object.values(verified(name)))bytes+=b.length
  const {bavail,bsize}=statfsSync(root)
  if(parent===undefined)return {count:names.length,bytes,availableBytes:bavail*bsize}
  check(!within(root,local(parent)))
  const copy=createWorkspace(stateDir,scope,parent)
  for(const name of names)put(copy,name,verified(name),()=>openWorkspace(stateDir,scope,path)===root&&openWorkspace(stateDir,scope,copy)===copy)
  const result=auditWorkspace(stateDir,scope,copy)
  check(result.count===names.length&&result.bytes===bytes)
  return {...result,path:copy}
}

// Probe with the same Node identity, no ledger mutation or executable files.
export function probeWorkspace(stateDir,scope,path){
  const root=openWorkspace(stateDir,scope,path)
  const tmp=mkdtempSync(join(root,'.probe-'))
  try{
    const nonce=randomUUID(),file=join(tmp,'a'),next=join(tmp,'b')
    write(file,nonce)
    renameSync(file,next)
    check(read(next).toString()===nonce&&openWorkspace(stateDir,scope,path)===root)
    rmSync(next)
  }finally{rmSync(tmp,{recursive:true,force:true})}
  check(!storagePathEntry(tmp))
  return {nodeWrite:true,rename:true,readback:true,cleanup:true}
}
