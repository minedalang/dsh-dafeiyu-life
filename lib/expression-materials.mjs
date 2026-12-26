// Autonomous collection uses the existing local sticker inventory. No URLs,
// model paths, private messages, owner uploads, or outgoing actions.
import {createHash,randomUUID} from 'node:crypto'
import {closeSync,fsyncSync,linkSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {generalExperienceSourceSafe,privateLabelSafe} from './life-private-policy.mjs'
import {validLocation} from './study-recognition.mjs'
import {listCommentMemes} from './comment-meme-library.mjs'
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
    (d.caption===undefined||safeLabel(d.caption))&&validLocation(d,f)&&
    typeof d.digest==='string'&&/^[a-f0-9]{64}$/.test(d.digest)&&
    ['draft','revise','ready','saved','duplicate'].includes(d.stage)&&
    (d.stage!=='saved'||typeof d.created==='string'&&/^[0-9a-f]{64}$/.test(d.created))&&
    (d.review===undefined||typeof d.review==='string'&&d.review.trim()&&d.review.length<=160&&
      generalExperienceSourceSafe(d.review)&&privateLabelSafe(d.review))
}
export function expressionView(d,frames){
  if(!d)return
  const {version,stage,caption,label,cell,box,review}=d
  return {version,stage,caption,label,cell,box,review,frame:frames.findIndex(x=>x.hash===d.source)+1}
}
const bv=value=>typeof value==='string'&&/^BV[0-9A-Za-z]{10}$/.test(value)
const stat=path=>{try{return lstatSync(path)}catch(e){if(e.code!=='ENOENT')throw e}}
export function expressionSelection(report,frame){
  if(!report||typeof report!=='object'||Array.isArray(report)||report.usable!==true||
    !Object.keys(report).every(k=>['usable','label','box','cell'].includes(k))||!safeLabel(report.label)||!validLocation(report,frame))return null
  return {label:report.label,box:report.box,cell:report.cell}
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
  const inventory=listCommentMemes(original,{limit:1200,allowLarge:true})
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
