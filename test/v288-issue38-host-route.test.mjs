import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHostModelVerification,createHostSourceFingerprint,createHostSourceIdentity} from '../lib/host-model-verification.mjs'

const low={provider:'fixture',model:'chosen',reasoningEffort:'low'},high={...low,reasoningEffort:'high'}
const target={id:'chosen',reasoningEfforts:['low','high'],input:['text'],contextWindow:8192}
const other={id:'other'},extra={id:'extra'}
function fixture(t){
 const home=mkdtempSync(join(tmpdir(),'route38-')),stateDir=join(home,'proof'),host={}
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 const write=(models,changes={},profile='desktop',direct=false)=>{
  const dir=profile?join(home,'profiles',profile):home
  mkdirSync(dir,{recursive:true})
  const provider={baseURL:'https://fixture.invalid',apiKeyEnv:'FIXTURE',models,...changes}
  writeFileSync(join(dir,'cordis.patch.yml'),JSON.stringify([direct?{id:'fixture',config:provider}:{id:'llm-pi-ai',config:{providers:{fixture:provider}}}]))
 }
 const fingerprint=createHostSourceFingerprint(home),getHost=()=>host
 const open=()=>createHostModelVerification({stateDir,getHost,fingerprint})
 const identity=createHostSourceIdentity({getHost,fingerprint})
 return {home,write,open,identity,fingerprint,proof:join(stateDir,'host-model-verified-v1.json')}
}
test('38: unrelated catalog edits preserve both efforts, disk bytes and vision identity',async t=>{
 const x=fixture(t)
 x.write([target,other])
 const v=x.open()
 await v.verify(low,async()=>{})
 assert.equal(v.describe(high),'other-effort')
 await v.verify(high,async()=>{})
 const id=x.identity(low),bytes=readFileSync(x.proof)
 const results=[[target,other,extra],[target],[other,target]].map(models=>{
  x.write(models)
  return [v.has(low),x.open().has(high),id===x.identity(low)]
 })
 assert.deepEqual(results,Array.from({length:3},()=>[true,true,true]))
 assert.deepEqual(readFileSync(x.proof),bytes)
 assert.notEqual(id,x.identity(high))
 assert.equal(v.list().length,2)
})
test('38: target fields and adapter settings still invalidate every matching proof',async t=>{
 const x=fixture(t),v=x.open()
 x.write([target,other])
 await v.verify(low,async()=>{})
 const before=x.identity(low)
 for(const patch of [{input:['image']},{reasoningEfforts:['low']},{contextWindow:10},{custom:{v:1}}]){
  x.write([{...target,...patch},other]);assert.equal(v.has(low),false);assert.notEqual(x.identity(low),before)
 }
 for(const patch of [{baseURL:'https://changed.invalid'},{apiKeyEnv:'CHANGED'},{api:'other'},{unknown:true}]){
  x.write([target,other],patch);assert.equal(v.has(low),false)
 }
})
test('38: missing, malformed or ambiguous explicit routes cannot issue a service proof',async t=>{
 const x=fixture(t),v=x.open()
 x.write([target]);await v.verify(low,async()=>{})
 for(const models of [[],[other],[target,target],[{id:1}],null,{chosen:target}]){
  x.write(models)
  assert.equal(v.has(low),false)
  await assert.rejects(v.verify(low,async()=>assert.fail('invalid route was called')),/模型清单/)
  assert.equal(v.list().length,0)
 }
})
test('38: mixed catalogs across profiles, direct adapter and changes during probe',async t=>{
 const x=fixture(t),v=x.open()
 x.write([other],{openaiCompatModels:[target,extra]})
 x.write([target,extra],{},'web',true)
 x.write(undefined,{api:'compat'},'')
 await v.verify(low,async()=>{x.write([extra],{openaiCompatModels:[other,target]});x.write([target],{},'web',true)})
 assert(v.has(low))
 x.write([extra],{openaiCompatModels:[{...target,input:['image']}]})
 assert(!v.has(low))
 await assert.rejects(v.verify(high,async()=>x.write([other],{},'web',true)),{modelTestCode:'host-proof-source-changed'})
 assert(!v.has(high))
 x.write([other])
 await assert.rejects(v.verify(low,async()=>{}),/模型清单/)
})
test('38: vision review survives unrelated sync but never accepts a missing selected model',async t=>{
 const {createDshVisionReview}=await import('../lib/dsh-vision-review.mjs')
 const x=fixture(t);let probes=0
 const review=createDshVisionReview({getRoute:()=>({...low,hostInstance:x.identity(low)}),probe:async()=>{probes++;return {ok:true,answer:'fixture'}}})
 x.write([target,other])
 const {reviewId}=await review.verify()
 x.write([extra,target])
 assert.equal(review.review({reviewId,accepted:true}).verified,true)
 x.write([other])
 assert.equal(review.status().verified,false)
 assert.throws(()=>review.review({reviewId,accepted:true}),/失效/)
 await assert.rejects(review.verify(),/模型清单/)
 assert.equal(probes,1)
})
test('38: production onboarding/status stays ready on sync and pauses when the target disappears',async t=>{
 const {apply}=await import('./helpers/ready-host.mjs')
 const {Readable}=await import('node:stream')
 const home=mkdtempSync(join(tmpdir(),'issue38-route-'))
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 const dir=join(home,'profiles','desktop')
 mkdirSync(dir,{recursive:true})
 const write=models=>writeFileSync(join(dir,'cordis.patch.yml'),JSON.stringify([{id:'llm-pi-ai',config:{providers:{fixture:{models}}}}]))
 write([other,target])
 mkdirSync(join(home,"bili-duty"),{recursive:true})
 writeFileSync(join(home,"bili-duty","config.json"),JSON.stringify({pluginDefaultModelProvider:"fixture",pluginDefaultModelId:"chosen",pluginDefaultModelReasoningEffort:"low"}))
 let route
 apply({get:k=>k==='dshHomePath'?(...parts)=>join(home,...parts):k==='agentDefaultModel'?{currentSelection:()=>low}:undefined,
  tools:{register(){}},settings:{describe(){return []}},logger:{info(){},warn(){}},effect:f=>f(),
  webServer:{register(x){if(x.path==='/api/bili-duty')route=x;return {dispose(){}}}}},{pluginDefaultModelProvider:'fixture',pluginDefaultModelId:'chosen',pluginDefaultModelReasoningEffort:'low'})
 const status=async()=>{
  const req=Object.assign(Readable.from([]),{method:'GET',url:'/api/bili-duty/onboarding/status',headers:{host:'127.0.0.1:3080'},socket:{remoteAddress:'127.0.0.1'}})
  let code,out
  await route.handler(req,{writeHead(n){code=n},end(s){out=JSON.parse(String(s))}},{principal:{kind:'owner'}})
  assert.equal(code,200)
  return [out.hostModelVerified,out.requiredReady,out.runtimeReady]
 }
 assert.deepEqual(await status(),[true,true,true])
 write([target,extra])
 assert.deepEqual(await status(),[true,true,true])
 write([extra])
 assert.deepEqual(await status(),[false,false,false])
})
test('38: existing v1 list proof is not upgraded without a probe, while catalog-free proofs remain covered by issue 32',async t=>{
 const {createHash}=await import('node:crypto')
 const x=fixture(t),v=x.open()
 const provider={baseURL:'https://fixture.invalid',apiKeyEnv:'FIXTURE',models:[target]}
 x.write([target])
 const previous=['host-source-v1',low,[null,[{id:'llm-pi-ai',config:{provider}}],null]]
 const raw=JSON.stringify(previous,(_,value)=>value&&typeof value==='object'&&!Array.isArray(value)
   ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b,'en'))):value)
 const fingerprint=createHash('sha256').update(raw).digest('hex')
 mkdirSync(join(x.home,'proof'),{recursive:true})
 const proof=JSON.stringify({version:1,verified:[{...low,fingerprint}]})
 writeFileSync(x.proof,proof)
 assert.equal(v.has(low),false)
 assert.equal(readFileSync(x.proof,'utf8'),proof)
 await v.verify(low,async()=>{})
 x.write([other,target])
 assert.equal(x.open().has(low),true)
})
