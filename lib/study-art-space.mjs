// An opt-in private export, never a source of memory, authority or instructions.
import {createHash,randomUUID} from 'node:crypto'
import {basename,dirname,join,relative,isAbsolute,sep} from 'node:path'
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,writeFileSync,statfsSync} from 'node:fs'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
import {assertColdRestoreClear} from './cold-restore-fence.mjs'
import {sketchPng} from './study-sketch.mjs'
import {availableSkill} from './skill-directory.mjs'

const hash=(...parts)=>parts.reduce((h,b)=>h.update(b),createHash('sha256')).digest('hex')
const requireOk=value=>{if(!value)throw Error('art-space-invalid')}
const within=(base,p)=>{
  const path=relative(base,p)
  return !isAbsolute(path)&&path!=='..'&&!path.startsWith('..'+sep)
}
const local=raw=>{
  if(process.platform==='win32')requireOk(typeof raw==='string'&&/^[a-z]:[\\/]/i.test(raw.trim()))
  return validateLocalDataPath(raw)
}
function bound(stateDir,scope,dir){
  const state=local(stateDir)
  assertColdRestoreClear(state)
  requireOk(/^[0-9a-f]{16}$/.test(scope)&&(!dir||!within(state,dir)&&!within(dir,state)))
  return hash(JSON.stringify([state,scope]))
}
function read(file){
  const stat=lstatSync(file)
  requireOk(stat.isFile()&&stat.nlink===1&&stat.size>0&&stat.size<=98304)
  return readFileSync(file)
}
const write=(file,bytes)=>writeFileSync(file,bytes,{mode:0o600,flag:'wx',flush:true})
const marker='space-v1.json'
function openSpace(stateDir,scope,path){
  const dir=local(path),owner=bound(stateDir,scope,dir)
  const bytes=read(join(dir,marker))
  requireOk(basename(dir)==='art-'+hash(bytes).slice(0,32))
  const info=JSON.parse(bytes)
  requireOk(info.version===1&&info.owner===owner)
  return dir
}
export function createArtSpace(stateDir,scope,parent){
  const base=local(parent)
  for(let p=base;p!==dirname(p);p=dirname(p))requireOk(!storagePathEntry(join(p,marker)))
  const owner=bound(stateDir,scope)
  const bytes=JSON.stringify({version:1,owner,nonce:randomUUID()})
  const dir=join(base,'art-'+hash(bytes).slice(0,32))
  bound(stateDir,scope,dir)
  validateLocalDataPath(dir,{allowMissing:true})
  mkdirSync(dir,{mode:0o700})
  write(join(dir,marker),bytes)
  return openSpace(stateDir,scope,dir)
}
function readPair(dir){
  const names=readdirSync(local(dir))
  requireOk(names.length===2&&names.includes('work.png')&&names.includes('drawing.json'))
  const png=read(join(dir,'work.png')),data=read(join(dir,'drawing.json'))
  return {png,data,key:hash(data,png),size:png.length+data.length}
}
function put(dir,name,{png,data},current){
  const target=join(dir,name)
  if(storagePathEntry(target)){
    requireOk(readPair(target).key===hash(data,png)&&current())
    return 'art-existing'
  }
  const tmp=mkdtempSync(join(dir,'.pending-'))
  try{
    write(join(tmp,'work.png'),png)
    write(join(tmp,'drawing.json'),data)
    requireOk(readPair(tmp).key===hash(data,png)&&current()&&!storagePathEntry(target))
    renameSync(tmp,target)
    requireOk(readPair(target).key===hash(data,png))
    return 'art-saved'
  }finally{
    if(storagePathEntry(tmp))rmSync(tmp,{recursive:true,force:true})
  }
}
export function exportableDrawing(state,row){
  return Boolean(state.enabled&&state.sketch&&row?.artifact?.lines&&availableSkill(row)&&!row.mergedInto&&
    !row.fromSession&&!row.sessionSupplement&&!row.ownerPicture&&!row.artifact.draftOrigin)
}
export function exportDrawing({stateDir,scope,path,state,row,current}){
  if(!exportableDrawing(state,row))return
  try{
    requireOk(current()===true)
    const dir=openSpace(stateDir,scope,path)
    const {lines,entry,version}=row.artifact
    const program=row.plotMethod?.entry===entry?row.plotMethod.program:undefined
    const data=Buffer.from(JSON.stringify({version:1,lines,program}))
    const png=sketchPng(lines)
    const name='p'+row.id+'-v'+version+'-'+hash(data,png)
    return put(dir,name,{png,data},()=>current()===true&&openSpace(stateDir,scope,path)===dir)
  }catch{return 'art-unavailable'}
}
// Migration takes a verified copy into a new namespace. Never prune the source.
export function auditArtSpace(stateDir,scope,path,copyParent){
  const dir=openSpace(stateDir,scope,path)
  let bytes=0
  const names=readdirSync(dir).filter(n=>n!==marker).sort()
  function checked(name){
    requireOk(/^p[1-9]\d*-v[1-9]\d*-[a-f0-9]{64}$/.test(name))
    const pair=readPair(join(dir,name))
    requireOk(name.endsWith('-'+pair.key))
    return pair
  }
  for(const name of names)bytes+=checked(name).size
  const {bavail,bsize}=statfsSync(dir)
  if(copyParent!==undefined){
    requireOk(!within(dir,local(copyParent)))
    const copy=createArtSpace(stateDir,scope,copyParent)
    for(const name of names)put(copy,name,checked(name),()=>openSpace(stateDir,scope,copy)===copy)
    const result=auditArtSpace(stateDir,scope,copy)
    requireOk(result.bytes===bytes&&result.count===names.length)
    return {...result,path:copy}
  }
  return {count:names.length,bytes,availableBytes:bavail*bsize}
}
