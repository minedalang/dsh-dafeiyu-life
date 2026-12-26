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
const safeLabel=value=>typeof value==='string'&&value.trim()===value&&value.length>=2&&value.length<=24&&
  !/[\\/\x00-\x1f<>:"|?*]/.test(value)&&generalExperienceSourceSafe(value)&&privateLabelSafe(value)
const bv=value=>typeof value==='string'&&/^BV[0-9A-Za-z]{10}$/.test(value)
const stat=path=>{try{return lstatSync(path)}catch(e){if(e.code!=='ENOENT')throw e}}
export function expressionSelection(report,frame){
  if(!report||typeof report!=='object'||Array.isArray(report)||report.usable!==true||
    !Object.keys(report).every(k=>['usable','label','box','cell'].includes(k))||!safeLabel(report.label)||!validLocation(report,frame))return null
  return {label:report.label,box:report.box,cell:report.cell}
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
  const stem=label.slice(0,16)+'-'+bvid+'-'+full.slice(0,28),path=join(folder,stem+'.jpg'),tmp=join(folder,'.collect-'+randomUUID())
  const fd=openSync(tmp,'wx',0o600)
  try{
    try{writeFileSync(fd,bytes);fsyncSync(fd)}finally{closeSync(fd)}
    assertColdRestoreClear(stateDir)
    if(!current()||!stat(original)?.isDirectory()||!stat(folder)?.isDirectory())return {ok:false,status:'unavailable'}
    // Exclusive publication; never overwrite a user image.
    linkSync(tmp,path)
    if(hash(readFileSync(path))!==full)throw Error('expression-readback')
    return {ok:true,status:'received',name:'自主收集/'+stem}
  }finally{try{unlinkSync(tmp)}catch{}}
}
