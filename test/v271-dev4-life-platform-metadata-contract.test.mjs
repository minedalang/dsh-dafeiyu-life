import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {verifyLifePublicMetadata,lifeMetadataDiagnostics,classifyLifeMetadataFailure} from '../lib/life-public-metadata.mjs'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {classifyReadFailure} from '../lib/read-action-diagnostics.mjs'
import {createBiliReadBudget,BiliReadDeferredError} from '../lib/bili-read-budget.mjs'
const BV='BV1abcde1234'

test('Python video-info platform error remains a typed, privacy-safe read failure',()=>{
  const platform={ok:false,failureCode:'metadata-rate-limited',diagnosticOrigin:'python-bili-video-info',
    failureLayer:'platform',platformCode:-412,extra:'secret-cookie-do-not-copy'}
  const result=verifyLifePublicMetadata(BV,platform)
  assert.equal(result.ok,false)
  assert.equal(result.code,'metadata-rate-limited')
  assert.equal(result.platformCode,-412)
  assert.equal(result.diagnosticOrigin,'python-bili-video-info')
  assert.equal(result.extra,undefined)
  assert.ok(!JSON.stringify(result).includes('secret-cookie'))
  assert.equal(lifeMetadataDiagnostics(result,BV).layer,'platform')
})

test('legacy MCP errors, Python reservation errors and actual platform codes classify distinctly',()=>{
  assert.equal(classifyLifeMetadataFailure({ok:false,error:{code:-412,message:'opaque'}}),'metadata-rate-limited')
  assert.equal(classifyLifeMetadataFailure({ok:false,error:{code:-101,message:'opaque'}}),'metadata-account-unavailable')
  assert.equal(classifyLifeMetadataFailure({ok:false,status:'reservation-held'}),'metadata-read-busy')
  assert.equal(classifyLifeMetadataFailure({ok:false,status:'reservation-unavailable',error:'当前账号凭据无效'}),'metadata-account-unavailable')
  assert.equal(classifyLifeMetadataFailure(Error('MCP tools/call timeout')),'metadata-timeout')
  assert.equal(classifyLifeMetadataFailure({ok:false,failureCode:'metadata-response-invalid'}),'metadata-response-invalid')
  assert.equal(verifyLifePublicMetadata(BV,{ok:false,failureCode:'metadata-account-unavailable',platformCode:-101}).code,'metadata-account-unavailable')
  assert.equal(verifyLifePublicMetadata(BV,{bvid:BV,title:'确认过的标题'}).ok,true)
})

test('untrusted diagnosticOrigin cannot smuggle private prose into a trace, even after platform failure',()=>{
  const dir=mkdtempSync(join(tmpdir(),'metadata-trace-'))
  try{
    const tag='abcdef0123456789',trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>tag})
    const run=trace.begin({mode:'active',trigger:'manual'})
    run.step('read-result',{action:'begin_exploration',tool:'bili_video_info',state:'rejected',
      ...lifeMetadataDiagnostics(verifyLifePublicMetadata(BV,{ok:false,diagnosticOrigin:'private-UID-and-cookie',
        failureCode:'metadata-api-error',platformCode:-412,error:'A_PRIVATE_TOKEN'}),BV),
      bvid:BV,privateText:'SECRET_TEXT',platformCode:-412})
    run.finish({state:'finished'})
    const actual=trace.list().runs[0].steps.find(x=>x.type==='read-result')
    const text=JSON.stringify(actual)
    assert.equal(actual.code,'metadata-api-error')
    assert.equal(actual.origin,'response-validation')
    assert.equal(actual.platformCode,-412)
    for(const forbidden of [BV,'SECRET_TEXT','A_PRIVATE_TOKEN','cookie'])assert.equal(text.includes(forbidden),false)
  }finally{rmSync(dir,{force:true,recursive:true})}
})

test('manual metadata probe is retired while production keeps the guarded reader',()=>{
  const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  assert.match(src,/executeOpportunityRead:readLifeVideoMetadata/)
  assert.doesNotMatch(src,/life-agent\/metadata-probe/)
  assert.match(src,/const integrity=mcpIntegrity\(\{stateDir,pluginDir\}\)\s*if\(integrity\.matched\)return true/)
  assert.doesNotMatch(src,/body\?\.bvid[\s\S]{0,150}readLifeVideoMetadata/)
  const consoleHtml=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
  assert.doesNotMatch(consoleHtml,/life-metadata-probe/)
  assert.doesNotMatch(readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),/life-metadata-probe|life-agent\/metadata-probe/)
  const sync=readFileSync(new URL('../lib/state.mjs',import.meta.url),'utf8')
  assert.match(sync,/life_metadata_diagnostics\.py/)
  const repair=readFileSync(new URL('../lib/mcp-reviewed-repair.mjs',import.meta.url),'utf8')
  assert.match(repair,/life_metadata_diagnostics\.py/)
})

test('typed Python platform and account failures reach read receipts without sensitive text',()=>{
  const cases=[
    [{ok:false,failureCode:'metadata-rate-limited',platformCode:-412,error:'PRIVATE_UID'},'platform-rate-limit'],
    [{ok:false,failureCode:'metadata-account-unavailable',platformCode:-101},'account-auth'],
    [{ok:false,failureCode:'metadata-timeout'},'platform-timeout'],
    [{ok:false,failureCode:'metadata-read-busy'},'reservation-held'],
    [{ok:false,platformCode:-412},'platform-rate-limit'],
    [{ok:false,failureCode:'metadata-response-invalid'},'invalid-response'],
  ]
  for(const [body,expected] of cases){
    assert.equal(classifyReadFailure(body).code,expected)
    assert.equal(classifyReadFailure(body).failed,true)
    assert.doesNotMatch(JSON.stringify(classifyReadFailure(body)),/PRIVATE_UID/)
  }
})

test('typed rate-limit starts existing read cooldown and stops immediate repeated platform calls',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'metadata-budget-'))
  try{
    const guard=createBiliReadBudget({dataDir:dir,logger:{warn(){}}})
    let dispatched=0
    const result=await guard.guard('mcp:bili_video_info',async()=>{
      dispatched++
      return {ok:false,failureCode:'metadata-rate-limited',diagnosticOrigin:'python-bili-video-info',platformCode:-412}
    })
    assert.equal(result.platformCode,-412)
    assert.equal(guard.status().reason,'platform-cooldown')
    assert.equal(guard.status().backoffCount,1)
    await assert.rejects(()=>guard.guard('mcp:bili_video_info',async()=>{dispatched++;return {ok:true}}),BiliReadDeferredError)
    assert.equal(dispatched,1)
    const restarted=createBiliReadBudget({dataDir:dir,logger:{warn(){}}})
    assert.equal(restarted.status().reason,'platform-cooldown','cooldown survives process restart')
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('typed account failure starts the existing 15-minute credential cooldown',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'metadata-budget-auth-'))
  try{
    const guard=createBiliReadBudget({dataDir:dir,logger:{warn(){}}})
    await guard.guard('mcp:bili_video_info',async()=>({ok:false,failureCode:'metadata-account-unavailable',platformCode:-101}))
    assert.equal(guard.status().reason,'platform-cooldown')
    assert.match(guard.status().lastReason,/登录态/)
    assert.throws(()=>guard.acquire('mcp:bili_video_info'),BiliReadDeferredError)
  }finally{rmSync(dir,{recursive:true,force:true})}
})


test('native Episode metadata dispatch rechecks the existing scope inside the queued MCP request',async()=>{
 const {runInNewContext}=await import('node:vm')
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const part=source.slice(source.indexOf('  const readLifeVideoMetadata=async'),source.indexOf('  // dev.27: fresh public evidence'))
 let allowed=true,generation=1,dispatched=0,offered=0,optsSeen
 const reader=runInNewContext(part+'\nreadLifeVideoMetadata',{
  readActionContext:{run:(_ctx,fn)=>fn()},accountBinding:{generation:()=>generation},
  dmCred:()=>({dedeuserid:'1234567'}),stateDir:'fixture',parseMaybeJson:x=>x,
  verifyLifePublicMetadata,classifyLifeMetadataFailure,lifeOpportunityAccountReady:()=>true,
  lifeSharedBiliLinks:{offerVerifiedPublicVideos(){offered++}},
  call:async(tool,args,opts)=>{assert.equal(tool,'bili_video_info');assert.equal(args.bvid,BV);optsSeen=opts;
   await Promise.resolve();if(opts?.beforeDispatch?.()===false)throw Error('scope changed');dispatched++;return {bvid:BV,title:'verified',owner:{mid:42}}}
 })
 const pending=reader(BV,()=>allowed);allowed=false
 const stale=await pending;assert.equal(stale.code,'life-read-scope-changed');assert.equal(dispatched,0);assert.equal(offered,0)
 allowed=true;assert.equal((await reader(BV,()=>allowed)).ok,true);assert.equal(dispatched,1);assert.equal(offered,1);assert.equal(optsSeen.isCurrent(),true)
 generation++;assert.equal(optsSeen.isCurrent(),false)
 assert.equal((await reader(BV)).ok,true);assert.equal(optsSeen,undefined,'unscoped read keeps existing coalescing path')
})

test('typed visual rate limits without raw error prose reach the existing cooldown',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'vision-budget-'))
  try{
    const guard=createBiliReadBudget({dataDir:dir,logger:{warn(){}}})
    const row={ok:false,status:'platform_rate_limited',previewFailureStage:'metadata'}
    assert.equal(classifyReadFailure(row).code,'platform-rate-limit')
    for(const platformCode of [412,-509,-352,-412,429])assert.equal(classifyLifeMetadataFailure({ok:false,platformCode}),'metadata-rate-limited')
    await guard.guard('mcp:bili_preview_frames',async()=>row)
    assert.equal(guard.status().reason,'platform-cooldown')
    assert.equal(guard.status().backoffCount,1)
    await assert.rejects(()=>guard.guard('mcp:bili_video_info',async()=>assert.fail('must not dispatch')),BiliReadDeferredError)
  }finally{rmSync(dir,{force:true,recursive:true})}
})

test('只有带活体作用域的同 BV 资料能补证，敏感简介和诊断读取不送入认知',async()=>{
 const {runInNewContext}=await import('node:vm')
 const {verifiedDescriptionObservation}=await import('../lib/meme-learning.mjs')
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const part=source.slice(source.indexOf('  const readLifeVideoMetadata=async'),source.indexOf('  // dev.27: fresh public evidence'))
 let valid=true,desc='云鸟短片系列制作札记',bv=BV
 const saved=[]
 const read=runInNewContext(part+'\nreadLifeVideoMetadata',{
   readActionContext:{run:(_,fn)=>fn()},accountBinding:{generation:()=>1},dmCred:()=>({dedeuserid:'1234567'}),
   stateDir:'fixture',parseMaybeJson:x=>x,verifyLifePublicMetadata,classifyLifeMetadataFailure,lifeOpportunityAccountReady:()=>true,
   verifiedDescriptionObservation,call:async()=>({bvid:bv,title:'云鸟短片',desc}),
   memeLearningScript:async(mode,payload,current)=>{assert.equal(mode,'observe');assert.ok(current());saved.push(payload)}
 })
 assert.ok((await read(BV)).ok);assert.equal(saved.length,0)
 assert.ok((await read(BV,()=>valid)).ok);assert.equal(saved.length,1)
 assert.equal(saved[0].videos[0].verifiedDescription,desc)
 desc='云鸟 手机号 13900000000';assert.ok((await read(BV,()=>valid)).ok)
 desc='另一个系列';bv='BV9abcde1234';assert.equal((await read(BV,()=>valid)).ok,false)
 valid=false;assert.equal((await read(BV,()=>valid)).ok,false);assert.equal(saved.length,1)
})
