// Autonomous collection uses the existing local sticker inventory. No URLs,
// model paths, private messages, owner uploads, or outgoing actions.
import {createHash,randomUUID} from 'node:crypto'
import {closeSync,fsyncSync,linkSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {generalExperienceSourceSafe,privateLabelSafe} from './life-private-policy.mjs'
import {validEffects} from './study-image-program.mjs'
import {validLocation} from './study-recognition.mjs'
import {relatedSkills} from './skill-directory.mjs'
import {listCommentMemes,getCommentMemePreview} from './comment-meme-library.mjs'
import {assertColdRestoreClear} from './cold-restore-fence.mjs'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const jpeg=bytes=>Buffer.isBuffer(bytes)&&bytes.length>=4&&bytes.length<=600000&&bytes.readUInt16BE(0)===0xffd8&&bytes.readUInt16BE(bytes.length-2)===0xffd9
export const safeLabel=value=>typeof value==='string'&&value.trim()===value&&value.length>=2&&value.length<=24&&
  !/[\\/\x00-\x1f<>:"|?*]/.test(value)&&generalExperienceSourceSafe(value)&&privateLabelSafe(value)
// A draft is a recipe pinned to an immutable frame and to the exact
// rendered pixels reviewed. No filename or private chat text in the recipe.
export function validExpression(d,frames){
  const f=frames.find(x=>x.hash===d?.source)
  return !!f&&Number.isSafeInteger(d.version)&&d.version>0&&safeLabel(d.label)&&
    (d.effects===undefined||validEffects(d.effects))&&(d.caption===undefined||safeLabel(d.caption))&&validLocation(d,f)&&
    typeof d.digest==='string'&&/^[a-f0-9]{64}$/.test(d.digest)&&
    ['draft','revise','ready','saved','duplicate'].includes(d.stage)&&
    (d.stage!=='saved'||typeof d.created==='string'&&/^[0-9a-f]{64}$/.test(d.created))&&
    (d.review===undefined||typeof d.review==='string'&&d.review.trim()&&d.review.length<=160&&
      generalExperienceSourceSafe(d.review)&&privateLabelSafe(d.review))
}
export function expressionView(d,frames){
  if(!d)return
  const {version,stage,caption,label,cell,box,review}=d
  return {version,stage,caption,label,cell,box,review,...(d.effects?{effects:d.effects}:{}),frame:frames.findIndex(x=>x.hash===d.source)+1}
}
const bv=value=>typeof value==='string'&&/^BV[0-9A-Za-z]{10}$/.test(value)
const stat=path=>{try{return lstatSync(path)}catch(e){if(e.code!=='ENOENT')throw e}}
export function expressionSelection(report,frame){
  if(!report||typeof report!=='object'||Array.isArray(report)||report.usable!==true||
    !Object.keys(report).every(k=>['usable','label','box','cell'].includes(k))||!safeLabel(report.label)||!validLocation(report,frame))return null
  return {label:report.label,box:report.box,cell:report.cell}
}
// The shared comment inventory is the only public asset source. Keep file
// names and paths host-side. A lookup does not make an asset a project work.
export function inventoryLabel(name){
  const generated=/^自主收集\/(.+)-BV[a-zA-Z0-9]{10}-([0-9a-f]{28})$/.exec(name)
  const label=generated?.[1]||name.split('/').at(-1)
  return label&&label.trim()===label&&label.length<=64&&generalExperienceSourceSafe(label)&&privateLabelSafe(label)?label:''
}
function mediaType(b){
  if(b.length>=4&&b.readUInt16BE()===0xffd8&&b.readUInt16BE(b.length-2)===0xffd9)return 'image/jpeg'
  if(b.length>=24&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&b.subarray(-8).toString('hex')==='49454e44ae426082')return 'image/png'
  if(['GIF87a','GIF89a'].includes(b.subarray(0,6).toString())&&b.at(-1)===59)return 'image/gif'
  if(b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP'&&b.readUInt32LE(4)===b.length-8)return 'image/webp'
}
function inventoryImage(root,name){
  const file=getCommentMemePreview(root,name)
  if(!file)return
  const s=stat(file.location)
  if(!s?.isFile()||s.nlink!==1)return
  const bytes=readFileSync(file.location)
  if(bytes.length!==s.size||mediaType(bytes)!==file.mime)return
  const digest=hash(bytes)
  if(name.startsWith('自主收集/')&&!name.endsWith('-'+digest.slice(0,28)))return
  return {bytes,digest,stamp:stamp(s),mime:file.mime,at:Math.floor(s.mtimeMs)}
}
export function inventoryChoices(stateDir,query,exclude=new Set(),browse=false){
  const root=join(stateDir,'comment-memes')
  const inventory=listCommentMemes(root,{limit:1200,allowLarge:true,balanced:true})
  if(!inventory.ok||inventory.truncated)return []
  const choices=[],seen=new Set(exclude)
  const names=inventory.names.filter(inventoryLabel)
  const ranked=relatedSkills(names,query,n=>[inventoryLabel(n),...n.split('/').slice(0,-1)],!browse)
  for(const name of ranked.slice(0,8))try{
    const image=inventoryImage(root,name)
    if(!image||seen.has(image.digest))continue
    seen.add(image.digest)
    const {digest,stamp,at}=image
    choices.push({summary:'表情素材 · '+inventoryLabel(name),at,asset:{name,digest,stamp}})
    if(choices.length===3)break
  }catch{/* Removed while enumerating. */}
  return choices
}
export function inventoryFrame(stateDir,asset,current){
  try{
    if(!current()||typeof asset?.name!=='string'||!inventoryLabel(asset.name))return
    const image=inventoryImage(join(stateDir,'comment-memes'),asset.name)
    if(!image||image.stamp!==asset.stamp||image.digest!==asset.digest||!current())return
    return {ok:true,bytes:image.bytes,receipt:{kind:'study-sticker',label:inventoryLabel(asset.name),mime:image.mime}}
  }catch{return}
}
const stemFor=(label,bvid,full)=>label.slice(0,16)+'-'+bvid+'-'+full.slice(0,28)
// Only the exact asset minted by this project may be withdrawn. A duplicate
// is never ownership. The verified source and recipe remain for republication.
const stamp=s=>hash(JSON.stringify([s.dev,s.ino,s.birthtimeMs,s.mtimeMs]))
export function ownedExpression(stateDir,d,frames){
  if(d?.stage!=='saved'||!validExpression(d,frames))return
  const f=frames.find(x=>x.hash===d.source)
  if(!bv(f.bvid))return
  const root=join(stateDir,'comment-memes'),folder=join(root,'自主收集')
  if(![stateDir,root,folder].every(p=>stat(p)?.isDirectory()))return
  const path=join(folder,stemFor(d.label,f.bvid,d.digest)+'.jpg'),s=stat(path)
  if(s?.isFile()&&s.nlink===1&&stamp(s)===d.created&&s.size<=600000&&hash(readFileSync(path))===d.digest)return path
}
export function withdrawExpression(stateDir,d,frames,bytes,current){
  assertColdRestoreClear(stateDir)
  const path=ownedExpression(stateDir,d,frames)
  if(!path||!jpeg(bytes)||hash(bytes)!==d.digest||!current())return {ok:false,status:'unavailable'}
  unlinkSync(path)
  return {ok:true,status:'received'}
}
export function saveExpressionMaterial(stateDir,{bytes,bvid,label},current){
  if(!jpeg(bytes)||!bv(bvid)||!safeLabel(label))return {ok:false,status:'unavailable'}
  assertColdRestoreClear(stateDir)
  if(!current())return {ok:false,status:'unavailable'}
  const original=join(stateDir,'comment-memes'),folder=join(original,'自主收集')
  for(const dir of [stateDir,original,folder]){
    if(!stat(dir)){if(dir===stateDir)return {ok:false,status:'unavailable'};mkdirSync(dir,{mode:0o700})}
    if(!stat(dir)?.isDirectory())return {ok:false,status:'unavailable'}
  }
  const full=hash(bytes),suffix='-'+full.slice(0,28)+'.jpg'
  for(const file of readdirSync(folder)){
    if(!file.endsWith(suffix))continue
    const path=join(folder,file),s=stat(path)
    if(s?.isFile()&&s.nlink===1&&s.size===bytes.length&&hash(readFileSync(path))===full)
      return current()?{ok:true,status:'duplicate',name:'自主收集/'+file.slice(0,-4)}:{ok:false,status:'unavailable'}
    return {ok:false,status:'unavailable'}
  }
  let duplicate
  const inventory=listCommentMemes(original,{limit:1200,allowLarge:true,sameSize:{bytes:bytes.length,match(name,file){
    const path=join(original,...name.split('/').slice(0,-1),file)
    const s=stat(path)
    if(!s?.isFile()||s.nlink!==1||s.size!==bytes.length||hash(readFileSync(path))!==full)return false
    duplicate=name
    return true
  }}})
  if(duplicate)return current()?{ok:true,status:'duplicate'}:{ok:false,status:'unavailable'}
  if(!inventory.ok||inventory.truncated||inventory.total>=1200)return {ok:false,status:inventory.ok?'full':'unavailable'}
  // Source BV and cropped-byte digest survive export. Name is a visual label
  // chosen from the actual public frame, never an instruction or identity.
  const stem=stemFor(label,bvid,full),path=join(folder,stem+'.jpg'),tmp=join(folder,'.collect-'+randomUUID())
  const fd=openSync(tmp,'wx',0o600)
  try{
    try{writeFileSync(fd,bytes);fsyncSync(fd)}finally{closeSync(fd)}
    assertColdRestoreClear(stateDir)
    if(!current()||!stat(original)?.isDirectory()||!stat(folder)?.isDirectory())return {ok:false,status:'unavailable'}
    // Exclusive publication; never overwrite a user image.
    linkSync(tmp,path)
    if(hash(readFileSync(path))!==full)throw Error('expression-readback')
    return {ok:true,status:'received',name:'自主收集/'+stem,created:stamp(lstatSync(path))}
  }finally{try{unlinkSync(tmp)}catch{}}
}
