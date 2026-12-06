import test from 'node:test'
import assert from 'node:assert/strict'
import {hostLlmService,resolveHostModelRoute,runHostModelText} from '../lib/host-model-call.mjs'

function mockLlm({providers=['claude','gpt'],chunks=[{type:'text-delta',text:'已完成'},{type:'finish',reason:{kind:'stop'}}]}={}){
  const requests=[]
  return {requests,listProviders:()=>providers.map(id=>({id})),async *stream(req){requests.push(req);for(const c of chunks)yield c}}
}
test('优先复用宿主 LLM 服务，不启动 headless',()=>{
  const llm=mockLlm();assert.equal(hostLlmService({get:key=>key==='llm'?llm:null}),llm)
  assert.equal(hostLlmService({get:()=>null}),null)
})
test('使用选定的自定义 provider/model，无工具、无 API key 或额外配置透传',async()=>{
  const llm=mockLlm()
  const text=await runHostModelText({llm,selection:{provider:'claude',model:'claude-haiku-5-5'},custom:{provider:'gpt',model:'gpt-6.1-terra'},prompt:'测试私密交流',maxChars:400})
  assert.equal(text,'已完成')
  assert.equal(llm.requests[0].provider,'gpt')
  assert.equal(llm.requests[0].model,'gpt-6.1-terra')
  assert.deepEqual(llm.requests[0].tools,[])
  assert.equal(llm.requests[0].messages[0].content[0].text,'测试私密交流')
  assert.equal('apiKey' in llm.requests[0],false)
  assert.equal('toolHistory' in llm.requests[0],false)
})
test('未注册 provider 立即报告 NO_ADAPTER，不偷偷用其他付费模型',async()=>{
  const llm=mockLlm({providers:['claude']})
  await assert.rejects(runHostModelText({llm,selection:{provider:'gpt',model:'gpt-6.1-terra'},prompt:'hello'}),/NO_ADAPTER/)
  assert.equal(llm.requests.length,0)
})
test('没有合法的默认路由时明确拒绝，不猜测模型',()=>{
  assert.throws(()=>resolveHostModelRoute(null,{}),/没有可用的默认 Provider/)
  assert.throws(()=>resolveHostModelRoute({provider:'gpt'},{}),/没有可用的默认 Provider/)
})
test('仅使用可见文本，不将 reasoning-delta 暴露到业务正文',async()=>{
  const llm=mockLlm({chunks:[{type:'reasoning-delta',text:'内部分析'},{type:'text-delta',text:'公开回答'},{type:'finish',reason:{kind:'stop'}}]})
  assert.equal(await runHostModelText({llm,selection:{provider:'gpt',model:'model'},prompt:'hi'}),'公开回答')
})
test('模型输出工具调用、错误、截断、空输出均拒绝',async()=>{
  const cases=[
    {chunks:[{type:'tool-call-delta',name:'tool-bash'}, {type:'finish',reason:{kind:'tool-calls'}}],error:/工具调用/},
    {chunks:[{type:'finish',reason:{kind:'error',failure:{message:'unsupported'}}}],error:/unsupported/},
    {chunks:[{type:'text-delta',text:'incomplete'},{type:'finish',reason:{kind:'max-tokens'}}],error:/token 上限/},
    {chunks:[{type:'finish',reason:{kind:'stop'}}],error:/返回空内容/},
  ]
  for(const {chunks,error} of cases)await assert.rejects(runHostModelText({llm:mockLlm({chunks}),selection:{provider:'gpt',model:'m'},prompt:'hi'}),error)
})
test('默认继承 DSH 当前选定模型，思考深度支持字符串档位',()=>{
  assert.deepEqual(resolveHostModelRoute({provider:'claude',model:'sonnet',reasoningEffort:'medium'},{}),{provider:'claude',model:'sonnet',reasoningEffort:'medium'})
  assert.throws(()=>resolveHostModelRoute({provider:'gpt',model:'m'},{reasoningEffort:'{"budget":3000}'}),/只支持字符串/)
})

test('explicit routes do not inherit thinking from another selected model or guess a default',()=>{
 const selection={provider:'claude',model:'sonnet',reasoningEffort:'medium'}
 assert.deepEqual(resolveHostModelRoute(selection,{provider:'gpt',model:'m'}),{provider:'gpt',model:'m'})
 assert.deepEqual(resolveHostModelRoute(selection,{provider:'claude',model:'sonnet',reasoningEffort:''}),{provider:'claude',model:'sonnet'})
 assert.deepEqual(resolveHostModelRoute(selection,{provider:'gpt',model:'m',reasoningEffort:'high'}),{provider:'gpt',model:'m',reasoningEffort:'high'})
})
test('host bridge preserves all supplied images in order and awaits provider registry',async()=>{
 const llm=mockLlm();llm.listProviders=async()=>[{id:'gpt'}]
 const images=[{mimeType:'image/jpeg',data:'first'},{mimeType:'image/png',data:'second'}]
 await runHostModelText({llm,selection:{provider:'gpt',model:'m'},prompt:'compare',images})
 assert.deepEqual(llm.requests[0].messages[0].content,[{type:'text',text:'compare'},...images.map(x=>({type:'image',...x}))])
 assert.deepEqual(llm.requests[0].tools,[])
 await assert.rejects(runHostModelText({llm,selection:{provider:'claude',model:'m'},prompt:'hi'}),/NO_ADAPTER/)
 assert.equal(llm.requests.length,1)
})

test('宿主能力声明拒绝明确不支持的思考档位，不替主人选档',async()=>{
 const llm=mockLlm();llm.listModels=async()=>({models:[{id:'flash',reasoningEfforts:{off:{},low:{},high:{},max:{}}}]})
 await assert.rejects(runHostModelText({llm,custom:{provider:'gpt',model:'flash',reasoningEffort:'medium'},prompt:'hi'}),/does not support reasoning effort/)
 assert.equal(llm.requests.length,0)
 await runHostModelText({llm,custom:{provider:'gpt',model:'flash'},prompt:'hi'})
 assert.equal('reasoningEffort' in llm.requests[0],false)
 await runHostModelText({llm,custom:{provider:'gpt',model:'flash',reasoningEffort:'high'},prompt:'hi'})
 assert.equal(llm.requests[1].reasoningEffort,'high')
})
test('宿主模型明确不支持图片时提前拒绝，未声明能力时交给真实模型调用',async()=>{
 const llm=mockLlm();llm.listModels=async()=>[{id:'text',input:['text']},{id:'unknown'}]
 const images=[{mimeType:'image/png',data:'fixture'}]
 await assert.rejects(runHostModelText({llm,custom:{provider:'gpt',model:'text'},images,prompt:'hi'}),/does not support image input/)
 assert.equal(llm.requests.length,0)
 await runHostModelText({llm,custom:{provider:'gpt',model:'unknown'},images,prompt:'hi'})
 assert.equal(llm.requests.length,1)
})

test('宿主验证凭证独立于 Headless、精确档位、重启回读及来源配置变更',async()=>{
 const {createHostModelVerification,hostSourceFingerprint}=await import('../lib/host-model-verification.mjs')
 const {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path')
 const home=mkdtempSync(join(tmpdir(),'host-proof-'));const stateDir=join(home,'state');let host={stream(){}},calls=0
 const route={provider:'custom',model:'text',reasoningEffort:'high'}
 const create=()=>createHostModelVerification({stateDir,getHost:()=>host,fingerprint:r=>hostSourceFingerprint(home,r)})
 const source=join(home,'profiles','desktop','cordis.patch.yml');mkdirSync(join(home,'profiles','desktop'),{recursive:true})
 const config=endpoint=>`- id: llm-pi-ai\n  config:\n    providers:\n      custom:\n        api: openai-completions\n        baseURL: ${endpoint}\n        models: [{id: text}]\n`
 try{
  writeFileSync(source,config('https://model.invalid'))
  const proof=create();assert.equal(proof.has(route),false)
  await assert.rejects(proof.verify(route,async()=>{throw Error('provider failure')}),/provider failure/);assert.equal(proof.has(route),false)
  await proof.verify(route,async(actualHost,actualRoute)=>{assert.equal(actualHost,host);assert.deepEqual(actualRoute,route);calls++})
  assert.equal(calls,1);assert.equal(create().has(route),true);assert.equal(create().has({...route,reasoningEffort:'low'}),false)
  writeFileSync(source,config('https://model.invalid')+'- id: dsh-dafeiyu-life\n  config: {masterEnabled: true}\n');assert.equal(create().has(route),true)
  assert.equal(readFileSync(join(stateDir,'host-model-verified-v1.json'),'utf8').includes('https://'),false)
  mkdirSync(join(home,'profiles','headless'),{recursive:true});writeFileSync(join(home,'profiles','headless','cordis.patch.yml'),'unrelated');assert.equal(create().has(route),true)
  await assert.rejects(proof.verify(route,async()=>{writeFileSync(source,config('https://changed.invalid'))}),/发生变化/);assert.equal(create().has(route),false)
  await proof.verify(route,async()=>{});assert.equal(create().has(route),true)
  // The persisted receipt's identity is the known source, not a transient
  // JS wrapper. A new wrapper (even across process restarts) must not fail.
  await proof.verify(route,async()=>{host={stream(){}}});assert.equal(create().has(route),true)
  await assert.rejects(proof.verify(route,async()=>{host=null}),e=>e.modelTestCode==='host-proof-service-unavailable')
  assert.equal(create().has(route),false)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('来源配置不可读时允许真实宿主验证，但不冒充跨重启凭证',async()=>{
 const {createHostModelVerification}=await import('../lib/host-model-verification.mjs')
 const {mkdtempSync,existsSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path')
 const dir=mkdtempSync(join(tmpdir(),'host-opaque-'));let host={stream(){}},fingerprint='';const route={provider:'native',model:'text'}
 const create=()=>createHostModelVerification({stateDir:dir,getHost:()=>host,fingerprint:()=>fingerprint})
 try{const proof=create();const result=await proof.verify(route,async()=>{});assert.equal(result.proofScope,'current-service');assert.equal(proof.has(route),true);assert.equal(create().has(route),false);assert.equal(existsSync(join(dir,'host-model-verified-v1.json')),false);fingerprint='known-source';assert.equal(proof.has(route),false);await proof.verify(route,async()=>{});assert.equal(create().has(route),true)}finally{rmSync(dir,{recursive:true,force:true})}
})

 test('同一宿主服务的不同代理引用不应使真实连接证明失效；多个档位可同时验证',async()=>{
 const {createHostModelVerification}=await import('../lib/host-model-verification.mjs')
 const {mkdtempSync,rmSync,readFileSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path')
 const dir=mkdtempSync(join(tmpdir(),'host-proxy-proof-'));const llm=mockLlm();let fingerprint='unchanged-source'
 const create=()=>createHostModelVerification({stateDir:dir,getHost:()=>new Proxy(llm,{}),fingerprint:()=>fingerprint})
 const route={provider:'gpt',model:'text'};const proof=create()
 try{
  for(const reasoningEffort of ['low','high','']){
   const actual={...route,reasoningEffort};await proof.verify(actual,async(host,resolved)=>{assert.equal(await runHostModelText({llm:host,custom:resolved,prompt:'test'}),'已完成')})
  }
  assert.equal(llm.requests.length,3);assert.deepEqual(create().list().map(x=>x.reasoningEffort),['low','high',''])
  assert.ok(['low','high',''].every(reasoningEffort=>create().has({...route,reasoningEffort})))
  assert.equal(create().has({...route,reasoningEffort:'max'}),false)
  await assert.rejects(proof.verify(route,async()=>{fingerprint='changed-source'}),e=>e.modelTestCode==='host-proof-source-changed')
  assert.equal(create().list().length,0)
  assert.doesNotMatch(readFileSync(join(dir,'host-model-verified-v1.json'),'utf8'),/已完成/)
 }finally{rmSync(dir,{recursive:true,force:true})}
})
 test('不透明模型来源仍不把失去服务身份的结果持久化',async()=>{
 const {createHostModelVerification}=await import('../lib/host-model-verification.mjs')
 const {mkdtempSync,rmSync,existsSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path')
 const dir=mkdtempSync(join(tmpdir(),'host-opaque-proxy-'));let host={stream(){}}
 try{const proof=createHostModelVerification({stateDir:dir,getHost:()=>host,fingerprint:()=>''});await assert.rejects(proof.verify({provider:'p',model:'m'},async()=>{host={stream(){}}}),e=>e.modelTestCode==='host-proof-service-unconfirmed');assert.equal(proof.list().length,0);assert.equal(existsSync(join(dir,'host-model-verified-v1.json')),false)}finally{rmSync(dir,{recursive:true,force:true})}
})

test('宿主视觉执行及人工图片认可使用同一来源身份，不因 Context 代理对象更新作废',async()=>{
 const {createHostSourceIdentity}=await import('../lib/host-model-verification.mjs')
 const {createDshVisionReview,probeHostVisionImage}=await import('../lib/dsh-vision-review.mjs')
 const llm=mockLlm();let source='same-config',available=true,route={provider:'gpt',model:'text',reasoningEffort:'high',execution:'host',complete:true}
 const getHost=()=>available?new Proxy(llm,{}):null
 const identity=createHostSourceIdentity({getHost,fingerprint:r=>source+':'+r.provider+':'+r.model+':'+r.reasoningEffort})
 const initial=identity(route,getHost())
 assert.equal(identity(route),initial);assert.equal(identity(route),initial)
 const review=createDshVisionReview({getRoute:()=>({...route,hostInstance:identity(route)}),probe:()=>probeHostVisionImage({llm:getHost(),custom:route})})
 const result=await review.verify();assert.equal(result.awaitingReview,true);assert.equal(llm.requests.length,1)
 assert.equal(review.review({reviewId:result.reviewId,accepted:true}).verified,true)
 assert.equal(review.isVerified(),true)
 source='changed-config';assert.notEqual(identity(route),initial);assert.equal(review.isVerified(),false)
 const next=await review.verify();route={...route,reasoningEffort:'low'}
 assert.throws(()=>review.review({reviewId:next.reviewId,accepted:true}),/失效/)
 available=false;assert.equal(identity(route),null)
})

test('宿主视觉来源不可核实时仍保持当前服务身份边界',async()=>{
 const {createHostSourceIdentity}=await import('../lib/host-model-verification.mjs')
 let host={stream(){}};const identity=createHostSourceIdentity({getHost:()=>host,fingerprint:()=>{throw Error('opaque')}})
 const route={provider:'p',model:'m'};const initial=identity(route)
 assert.equal(identity(route),initial);host={stream(){}};assert.notEqual(identity(route),initial)
 host=null;assert.equal(identity(route),null)
})

 test('宿主 finish 的 GLM INVALID_REQUEST 类型不被 message 覆盖，不泄漏原始供应商内容',async()=>{
 const {modelFailureEvidence,modelTestFailure}=await import('../lib/model-failure-diagnostics.mjs')
 const llm={async *stream(){yield {type:'finish',reason:{kind:'error',failure:{code:'INVALID_REQUEST',message:'该模型始终思考，不支持关闭思考；请使用 low、high 或 max。 fixture-secret'}}}}}
 await assert.rejects(runHostModelText({llm,custom:{provider:'glm',model:'glm-5.3-flash'},prompt:'test'}),e=>{assert.equal(modelFailureEvidence(e).category,'invalid-request');assert.doesNotMatch(JSON.stringify(modelTestFailure(e)),/fixture-secret/);return true})
 const reported=Error('INVALID_REQUEST: 400: {"code":"1210","message":"fixture-secret"}')
 assert.equal(modelFailureEvidence(reported).httpStatus,400);assert.equal(modelFailureEvidence(reported).category,'invalid-request')
})

test('数组形式的宿主思考能力声明和映射形式遵循相同验证契约',async()=>{
 const llm=mockLlm();llm.listModels=async()=>[{id:'flash',reasoningEfforts:['low','high','max']}]
 for(const effort of ['medium','off'])await assert.rejects(runHostModelText({llm,custom:{provider:'gpt',model:'flash',reasoningEffort:effort},prompt:'hi'}),/does not support reasoning effort/)
 assert.equal(llm.requests.length,0)
 await runHostModelText({llm,custom:{provider:'gpt',model:'flash',reasoningEffort:'low'},prompt:'hi'})
 assert.equal(llm.requests[0].reasoningEffort,'low')
 await runHostModelText({llm,custom:{provider:'gpt',model:'flash'},prompt:'hi'})
 assert.equal('reasoningEffort' in llm.requests[1],false)
})


test('explicit effort without an explicit pair keeps blank and opaque string values instead of inheriting session effort',async()=>{
 const selection={provider:'gpt',model:'m',reasoningEffort:'medium'},llm=mockLlm()
 for(const value of ['',null,'   ']){
  await runHostModelText({llm,selection,custom:{reasoningEffort:value},prompt:'test'})
  assert.equal('reasoningEffort' in llm.requests.at(-1),false)
 }
 for(const value of ['high','custom_effort','0','false']){
  await runHostModelText({llm,selection,custom:{reasoningEffort:value},prompt:'test'})
  assert.equal(llm.requests.at(-1).reasoningEffort,value)
 }
 assert.equal(resolveHostModelRoute(selection,{reasoningEffort:undefined}).reasoningEffort,'medium')
 assert.equal(resolveHostModelRoute(selection,{}).reasoningEffort,'medium')
})
