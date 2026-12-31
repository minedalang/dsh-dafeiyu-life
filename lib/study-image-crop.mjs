import {validEffects} from './study-image-program.mjs'
import {jpegTask} from './mobile-preview.mjs'
import {hostSite} from './dshm-runtime.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {validateLocalDataPath} from './storage-location.mjs'
import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {validRegion} from './study-recognition.mjs'

const script=fileURLToPath(new URL('./study-image-crop.py',import.meta.url))
const jpeg=b=>Buffer.isBuffer(b)&&b.length>=4&&b.length<=600000&&b.readUInt16BE(0)===0xffd8&&b.readUInt16BE(b.length-2)===0xffd9

// The interpreter is selected by the existing vision route, not by the model.
// Fixed helper, binary stdin/stdout; no filesystem path from any observation.
export function cropStudyImage(bytes,{box,grid,cell,caption,publicMime,effects},{python,cwd,env,signal,allowNode=false,onFailure}){
  if(effects!==undefined&&(!python||publicMime!==undefined||!validEffects(effects)))return Promise.resolve(null)
  const valid=publicMime===undefined?jpeg(bytes):['image/png','image/jpeg','image/webp'].includes(publicMime)&&
    Buffer.isBuffer(bytes)&&bytes.length<=3000000&&caption===undefined&&grid===undefined&&String(box)==='0,0,1000,1000'
  if(!python&&!allowNode||caption!==undefined&&(typeof caption!=='string'||!caption.trim()||caption.length>24)||!valid||!validRegion(box)||signal?.aborted||
    (grid!==undefined?!(Array.isArray(grid)&&grid.length===2&&grid.every(n=>Number.isInteger(n)&&n>=1&&n<=4)&&
      Number.isInteger(cell)&&cell>0&&cell<=grid[0]*grid[1]):cell!==undefined))return Promise.resolve(null)
  if(!python){
    if(caption!==undefined||publicMime&&publicMime!=='image/jpeg'||bytes.length<4||bytes.readUInt16BE(0)!==0xffd8)return Promise.resolve(null)
    return jpegTask({bytes,box,grid,cell,publicMime},signal).then(raw=>{
      const result=Buffer.from(raw)
      return jpeg(result)&&!signal?.aborted?result:null
    }).catch(()=>null)
  }
  // Use a fresh directory for each invocation. Only the host configures
  // the parent. An invalid explicit location must not spill into HOME.
  const fail=code=>{try{onFailure?.(code)}catch{};return null}
  let scratch
  const root=process.env.DAFEIYU_STUDY_ROOT
  try{
    if(root!==undefined||cwd){
      if(process.platform==='win32'&&root!==undefined&&!/^[a-z]:[\\/]/i.test(root.trim()))throw Error('not-local')
      const parent=validateLocalDataPath(root??cwd)
      scratch=mkdtempSync(join(parent,'dafeiyu-render-'))
      cwd=scratch
      env={...(env??process.env)}
      // A Windows host can supply Temp and TEMP together. Node passes only
      // one spelling, so remove aliases before binding the private directory.
      if(process.platform==='win32')for(const key of Object.keys(env))
        if(['TMP','TEMP','TMPDIR'].includes(key.toUpperCase()))delete env[key]
      Object.assign(env,{TMP:scratch,TEMP:scratch,TMPDIR:scratch})
    }
  }catch{return Promise.resolve(fail('host-directory'))}
  return new Promise(resolve=>{
    try{
      // -I ignores PYTHONPATH. Restore only the vetted sandbox site for a
      // known host interpreter. Never run .pth files or user-supplied code.
      const site=hostSite(python,env||process.env)
      const launch=site?['-c',
        'import runpy,sys; sys.path.append(sys.argv[1]); sys.argv=sys.argv[2:]; runpy.run_path(sys.argv[0],run_name="__main__")',site]:[]
      const child=execFile(python,['-I','-B',...launch,script,JSON.stringify({box,grid,cell,caption,publicMime,effects}),...(scratch?['--scratch']:[])],
        {cwd,env,signal,shell:false,windowsHide:true,timeout:6000,maxBuffer:600000,encoding:'buffer'},
        (err,stdout)=>resolve(!err&&!signal?.aborted&&jpeg(stdout)?stdout:
          fail(signal?.aborted?'cancelled':err?.code===3?'python-directory':err?.killed?'timeout':'python-render')))
      child.stdin.on('error',()=>{})
      child.stdin.end(bytes)
    }catch{resolve(fail('python-start'))}
  }).finally(()=>{
    if(scratch)rmSync(scratch,{recursive:true,force:true})
  }).catch(()=>fail('host-cleanup'))
}
export async function cropStudyInput(input,crop,current){
  const images=[...input.images],subject=input.subject,ref=input.reference
  const location=subject?{box:subject.box,grid:input.grid,cell:subject.cell}:input.region?{box:input.region,grid:input.grid,cell:input.cell}:null
  const ri=input.task==='validateDrawing'?2:input.task==='verifyRecognition'||!input.review&&input.images.length>1?1:-1
  const reference=ri>=0&&ref?.region?{box:ref.region,grid:ref.grid,cell:ref.cell}:null
  if(!current())return null
  if(location){
    images[0]=await crop(images[0],location)
    if(!jpeg(images[0])||!current())return null
  }
  if(reference){
    images[ri]=await crop(images[ri],reference)
    if(!jpeg(images[ri])||!current())return null
  }
  return {...input,images,targetCropped:Boolean(location),referenceCropped:Boolean(reference)}
}
