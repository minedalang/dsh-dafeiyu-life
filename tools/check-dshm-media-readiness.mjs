// Controlled installation and readiness against the actual production routes.
// No real account, external platform requests, model downloads or paid calls.
// Usage: node --jitless tools/check-dshm-media-readiness.mjs /absolute/python
// Requires an existing compatible Python fixture with platform/PyAV/ASR deps.
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,isAbsolute} from 'node:path'
import {Readable} from 'node:stream'
import {apply} from '../index.js'
import {stateDirOf} from '../lib/state.mjs'

const python=process.argv[2]
assert.ok(python&&isAbsolute(python),'Provide an absolute Python path (keep venv symlinks intact)')
const home=mkdtempSync(join(tmpdir(),'dshm-media-route-'))
const platform=Object.getOwnPropertyDescriptor(process,'platform')
const savedPath=process.env.PATH,savedPython=process.env.DSHM_PYTHON
let route
const ctx={get:k=>k==='dshHomePath'?(...parts)=>join(home,...parts):undefined,
 logger:{info(){},warn(){}},tools:{register(){}},
 webServer:{register(x){if(x.path==='/api/bili-duty')route=x;return{dispose(){}}}},
 effect:f=>f(),settings:{describe(){return[]}}}
const request=async(path,body,owner=true)=>{
 const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
 Object.assign(req,{method:body?'POST':'GET',url:'/api/bili-duty/'+path,
  headers:{host:'127.0.0.1:3080','x-dafeiyu-management-intent':'1'},socket:{remoteAddress:'127.0.0.1'}})
 let status,response
 await route.handler(req,{writeHead(code){status=code},end(buf){response=JSON.parse(String(buf??'{}'))}},{principal:{kind:owner?'owner':'device'}})
 return {status,response}
}
try{
 Object.defineProperty(process,'platform',{value:'ohos',configurable:true})
 process.env.PATH=join(home,'absent-bin')
 process.env.DSHM_PYTHON=python
 apply(ctx,{})
 const state=stateDirOf(ctx)
 mkdirSync(join(state,'.venv-asr','bin'),{recursive:true})
 writeFileSync(join(state,'.venv-asr','bin','python'),'broken',{mode:0o700})
 assert.equal((await request('video-dependencies/status')).response.ffmpeg.decodeTest.ok,false)
 assert.equal((await request('video-dependencies/ffmpeg/install',{},false)).status,403)
 assert.equal((await request('install',{})).response.started,true)
 let status
 for(let i=0;i<100;i++){
   await new Promise(r=>setTimeout(r,300))
   status=(await request('status')).response
   if(status.venvReady===true)break
 }
 assert.equal(status.venvReady,true)
 assert.equal(status.dshmCapabilities.verifiedTools,67)
 assert.equal(status.asrReady,true)
 let decoder=(await request('video-dependencies/status')).response
 assert.deepEqual(decoder.ffmpeg.decodeTest,{ok:true,backend:'pyav',indexed:true,decoded:true,focused:true})
 assert.equal(decoder.whisper.environmentReady,true)
 assert.equal((await request('video-dependencies/ffmpeg/test',{})).response.test.ok,true)
 assert.equal((await request('video-dependencies/ffmpeg/install',{})).status,200)
 // Tampering must invalidate even a cached positive status.
 const file=join(state,'adaptive_video.py'),original=readFileSync(file)
 writeFileSync(file,Buffer.concat([original,Buffer.from('\n# fixture mutation\n')]))
 try{assert.equal((await request('video-dependencies/status')).response.ffmpeg.decodeTest.ok,false)}
 finally{writeFileSync(file,original)}
 console.log('Actual Harmony route: internal catalog 67, no FFmpeg CLI, PyAV index/overview/focus, stale ASR recovery, unauthorized install and script integrity passed.')
}finally{
 Object.defineProperty(process,'platform',platform)
 for(const [key,value] of Object.entries({PATH:savedPath,DSHM_PYTHON:savedPython})){if(value===undefined)delete process.env[key];else process.env[key]=value}
 rmSync(home,{recursive:true,force:true})
}
process.exit(0)
