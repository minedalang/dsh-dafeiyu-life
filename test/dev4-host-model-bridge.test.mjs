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

test('native host image declaration uses revisioned settings only, preserves all sibling models and returns no credentials',async()=>{
 const {createHostModelImageSettings}=await import('../lib/host-model-image-settings.mjs')
 let revision=7,calls=0,live=false
 const value={providers:{demo:{apiKey:'PRIVATE',defaultInput:['text'],models:[{id:'vision',reasoningEfforts:{low:'low'},compat:{x:true}},{id:'other',input:['text']}]},other:{models:[{id:'vision'}]}}}
 const settings={describe:()=>[{ns:'llm-pi-ai',revision,value}],mutate:async(ns,ops,expected)=>{calls++;assert.equal(ns,'llm-pi-ai');assert.equal(expected,revision);assert.deepEqual(ops[0].path,['providers','demo','models']);assert.equal(ops.length,1);value.providers.demo.models=ops[0].value;revision++;live=true}}
 const host={listModels:async()=>[{id:'vision',inputModalities:live?['text','image']:['text']}]}
 const editor=createHostModelImageSettings({getHost:()=>host,getSettings:()=>settings})
 assert.ok(editor.editable().has(JSON.stringify(['demo','vision'])));const before=editor.preview({provider:'demo',model:'vision'});assert.equal(calls,0);assert.equal(before.changed,true);assert.doesNotMatch(JSON.stringify(before),/PRIVATE/)
 revision++;await assert.rejects(editor.apply({provider:'demo',model:'vision',previewToken:before.previewToken}),/已变化/);assert.equal(calls,0)
 const plan=editor.preview({provider:'demo',model:'vision'});const result=await editor.apply({provider:'demo',model:'vision',previewToken:plan.previewToken});assert.equal(result.liveImageInputDeclared,true);assert.equal(calls,1);assert.deepEqual(value.providers.demo.models,[{id:'vision',reasoningEfforts:{low:'low'},compat:{x:true},input:['text','image']},{id:'other',input:['text']}]);assert.equal(value.providers.demo.apiKey,'PRIVATE');assert.deepEqual(value.providers.other,{models:[{id:'vision'}]});assert.doesNotMatch(JSON.stringify(result),/PRIVATE/)
 assert.equal(editor.preview({provider:'demo',model:'vision'}).changed,false)
})
test('host capability editor refuses unavailable or unowned config and distinguishes saved from live declaration',async()=>{
 const {createHostModelImageSettings}=await import('../lib/host-model-image-settings.mjs')
 const value={providers:{demo:{models:[{id:'vision',input:['text']}]}}};let live=true,calls=0
 const host={listModels:async()=>[{id:'vision',input:['text']}]};const settings={describe:()=>[{ns:'llm-pi-ai',revision:1,value}],mutate:async(ns,ops)=>{calls++;value.providers.demo.models=ops[0].value}}
 const editor=createHostModelImageSettings({getHost:()=>live?host:null,getSettings:()=>settings});assert.throws(()=>editor.preview({provider:'missing',model:'vision'}),/没有可编辑/)
 const plan=editor.preview({provider:'demo',model:'vision'});live=false;await assert.rejects(editor.apply({provider:'demo',model:'vision',previewToken:plan.previewToken}),/没有可编辑/);assert.equal(calls,0);live=true
 const r=await editor.apply({provider:'demo',model:'vision',previewToken:plan.previewToken});assert.equal(r.imageInputDeclared,true);assert.equal(r.liveImageInputDeclared,false);assert.match(r.note,/尚未确认/)
})

test('current DSH exact-model reasoning metadata is preferred over advisory catalog and never silently changes selected effort',async()=>{
 const llm=mockLlm();llm.listModels=async()=>[{id:'flash',reasoningEfforts:['medium'],input:['text']}]
 const queries=[];llm.resolveModelInfo=async(provider,model)=>{queries.push([provider,model]);return {provider,id:model,inputModalities:['text','image'],reasoning:{efforts:[{id:'low',name:'Low'},{id:'max',name:'Max'}],defaultEffort:'low'}}}
 await assert.rejects(runHostModelText({llm,custom:{provider:'gpt',model:'flash',reasoningEffort:'medium'},prompt:'test'}),/does not support reasoning effort/)
 assert.equal(llm.requests.length,0)
 await runHostModelText({llm,custom:{provider:'gpt',model:'flash',reasoningEffort:'max'},prompt:'test',images:[{mimeType:'image/png',data:'fixture'}]})
 assert.equal(llm.requests[0].reasoningEffort,'max');assert.deepEqual(queries,[['gpt','flash'],['gpt','flash']]);assert.equal(llm.requests[0].messages[0].content[1].type,'image')
})
test('exact-model lookup failure retains older declared map and unknown metadata permits explicit string',async()=>{
 const llm=mockLlm();llm.resolveModelInfo=async()=>{throw Error('old host')};llm.listModels=async()=>[{id:'flash',reasoningEfforts:{high:'ultra'}},{id:'unknown'}]
 await assert.rejects(runHostModelText({llm,custom:{provider:'gpt',model:'flash',reasoningEffort:'ultra'},prompt:'test'}),/does not support reasoning effort/)
 await runHostModelText({llm,custom:{provider:'gpt',model:'flash',reasoningEffort:'high'},prompt:'test'});assert.equal(llm.requests.at(-1).reasoningEffort,'high')
 await runHostModelText({llm,custom:{provider:'gpt',model:'unknown',reasoningEffort:'custom_effort'},prompt:'test'});assert.equal(llm.requests.at(-1).reasoningEffort,'custom_effort')
})
test('host reasoning editor preserves wire aliases, supports replacement/removal/inheritance, and binds confirmation to exact draft and revision',async()=>{
 const {createHostModelImageSettings}=await import('../lib/host-model-image-settings.mjs')
 const model={id:'vision',input:['text','image'],reasoningEfforts:{low:'low',max:'ultra'},compat:{thinkingFormat:'deepseek'}}
 const value={providers:{demo:{apiKey:'PRIVATE',models:[model,{id:'other',reasoningEfforts:{high:'high'}}]}}};let revision=1,writes=0
 const host={listModels:async()=>[{id:'vision'}],resolveModelInfo:async(provider,id)=>({provider,id,reasoning:{efforts:Object.keys(value.providers.demo.models[0].reasoningEfforts||{}).map(id=>({id}))}})}
 const settings={describe:()=>[{ns:'llm-pi-ai',revision,value}],mutate:async(ns,ops,expected)=>{assert.equal(expected,revision);assert.deepEqual(ops[0].path,['providers','demo','models']);value.providers.demo.models=ops[0].value;revision++;writes++}}
 const editor=createHostModelImageSettings({getHost:()=>host,getSettings:()=>settings});const pair={provider:'demo',model:'vision'}
 assert.deepEqual(editor.readEfforts(pair).reasoningEfforts,{low:'low',max:'ultra'})
 const draft={...pair,reasoningEfforts:{off:null,max:'extreme'}};const plan=editor.previewEfforts(draft);assert.equal(writes,0)
 await assert.rejects(editor.applyEfforts({...draft,reasoningEfforts:{high:'high'},previewToken:plan.previewToken}),/已变化/)
 revision++;await assert.rejects(editor.applyEfforts({...draft,previewToken:plan.previewToken}),/已变化/);assert.equal(writes,0)
 const result=await editor.applyEfforts({...draft,previewToken:editor.previewEfforts(draft).previewToken});assert.equal(result.liveDeclarationConfirmed,true);assert.deepEqual(result.liveReasoningEfforts,['off','max']);assert.deepEqual(value.providers.demo.models[0],{...model,reasoningEfforts:draft.reasoningEfforts});assert.deepEqual(value.providers.demo.models[1],{id:'other',reasoningEfforts:{high:'high'}});assert.equal(value.providers.demo.apiKey,'PRIVATE')
 for(const v of [false,null]){const d={...pair,reasoningEfforts:v};await editor.applyEfforts({...d,previewToken:editor.previewEfforts(d).previewToken});assert.equal(editor.readEfforts(pair).reasoningEfforts,v)}
 assert.equal(Object.hasOwn(value.providers.demo.models[0],'reasoningEfforts'),false);assert.throws(()=>editor.previewEfforts({...pair,reasoningEfforts:{high:{budget:1}}}),/JSON 对象/);assert.doesNotMatch(JSON.stringify(result),/PRIVATE/)
})

test('editing one model reasoning mapping revokes all of its old depth proofs and in-flight proof, not sibling routes',async()=>{
 const {mkdtempSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path')
 const {createHostModelVerification}=await import('../lib/host-model-verification.mjs');const stateDir=mkdtempSync(join(tmpdir(),'fish-effort-proof-'));const host={}
 try{
  const create=()=>createHostModelVerification({stateDir,getHost:()=>host,fingerprint:()=> 'unchanged-disk-fingerprint'})
  const v=create(),a={provider:'p',model:'a',reasoningEffort:'high'},b={...a,reasoningEffort:'low'},other={...a,model:'other'}
  for(const r of [a,b,other])await v.verify(r,async()=>{})
  let release;const pending=v.verify(a,()=>new Promise(resolve=>{release=resolve}));v.invalidatePair(a);release()
  await assert.rejects(pending,/来源配置发生变化/);assert.equal(v.has(a),false);assert.equal(v.has(b),false);assert.equal(v.has(other),true)
  const restored=create();assert.equal(restored.has(a),false);assert.equal(restored.has(other),true);await restored.verify(a,async()=>{});assert.equal(restored.has(a),true)
 }finally{rmSync(stateDir,{recursive:true,force:true})}
})


test('新版宿主固定 PNG 实测先准备真实附件引用，严格 ImageBlock 不接受旧裸 base64',async()=>{
 const {probeHostVisionImage}=await import('../lib/dsh-vision-review.mjs')
 const {hostAttachmentStore}=await import('../lib/host-model-call.mjs')
 const {getLocalVisionTestImage}=await import('../lib/local-vision-model-manager.mjs')
 const bytes=getLocalVisionTestImage();let saves=0,calls=0
 const ref={attachmentId:'sha256:'+('a'.repeat(64)),mediaType:'image/png',byteLength:bytes.length,width:64,height:64}
 const store={async saveImage(input){saves++;assert.deepEqual(input.data,bytes);assert.equal(input.mediaType,'image/png');return ref}}
 const llm={async *stream(req){calls++;assert.deepEqual(req.messages[0].content[1],{type:'image',attachment:ref});assert.deepEqual(req.tools,[]);assert.equal(req.reasoningEffort,'low');yield {type:'text-delta',text:'固定图描述'};yield {type:'finish',reason:{kind:'stop'}}}}
 const result=await probeHostVisionImage({llm,custom:{provider:'account',model:'deepseek-flash',reasoningEffort:'low'},attachmentStore:hostAttachmentStore({get:key=>key==='attachments'?store:null})})
 assert.equal(result.ok,true);assert.equal(result.diagnostics.attachmentBridge.status,'prepared');assert.equal(saves,1);assert.equal(calls,1)
})
test('附件准备失败无模型请求、无秘密错误原文；宿主错误码及 HTTP 状态独立保留',async()=>{
 const {probeHostVisionImage}=await import('../lib/dsh-vision-review.mjs');let calls=0
 const route={provider:'gpt',model:'m'};const llm={async *stream(){calls++;yield {type:'finish',reason:{kind:'error',failure:{code:'UNSUPPORTED_CONTENT',status:400,message:'fixture-secret'}}}}}
 const failed=await probeHostVisionImage({llm,custom:route,attachmentStore:{async saveImage(){throw Error('fixture-secret')}}})
 assert.equal(failed.ok,false);assert.equal(failed.diagnostics.providerApi.status,'not_run');assert.equal(failed.diagnostics.attachmentBridge.status,'failed');assert.equal(calls,0);assert.doesNotMatch(JSON.stringify(failed),/fixture-secret/)
 const result=await probeHostVisionImage({llm,custom:route});assert.equal(calls,1);assert.equal(result.ok,false);assert.match(result.error,/UNSUPPORTED_CONTENT/);assert.match(result.error,/HTTP 400/);assert.doesNotMatch(JSON.stringify(result),/fixture-secret/)
})

 test('optional host model and attachment services fail closed on older or isolated Cordis scopes',async()=>{
  const {hostAttachmentStore}=await import('../lib/host-model-call.mjs')
  for(const get of [()=>undefined,()=>{throw Error('service unavailable')}]){
    const ctx={get,get llm(){throw Error('cannot get property llm without inject')},get attachments(){throw Error('cannot get property attachments without inject')}}
    assert.equal(hostLlmService(ctx),null);assert.equal(hostAttachmentStore(ctx),null)
  }
  const llm=mockLlm(),attachments={saveImage(){}}
  const ctx={get:()=>null,llm,attachments};assert.equal(hostLlmService(ctx),llm);assert.equal(hostAttachmentStore(ctx),attachments)
  const scoped={get:key=>key==='llm'?llm:attachments,get llm(){throw Error('no injection')},get attachments(){throw Error('no injection')}}
  assert.equal(hostLlmService(scoped),llm);assert.equal(hostAttachmentStore(scoped),attachments)
 })

test('runtime registry membership matches catalog IDs without inheriting its presentation cap',async()=>{
 const {readHostModelCatalog}=await import('../lib/model-catalog.mjs')
 const llm=mockLlm();llm.listProviders=()=>({providers:[{name:'custom'},{id:'canonical',name:'display-only'},...Array.from({length:45},(_,i)=>({id:'p'+i}))]})
 llm.listModels=()=>[{id:'m',reasoningEfforts:{high:'high'}}]
 const catalog=await readHostModelCatalog(llm,{})
 assert.ok(catalog.rows.some(x=>x.id==='custom'));assert.equal(catalog.rows.length,40)
 for(const provider of ['custom','p44'])assert.equal(await runHostModelText({llm,custom:{provider,model:'m',reasoningEffort:'high'},prompt:'fixture'}),'已完成')
 await assert.rejects(runHostModelText({llm,custom:{provider:'display-only',model:'m'},prompt:'fixture'}),/NO_ADAPTER/)
 await assert.rejects(runHostModelText({llm,custom:{provider:'custom',model:'m',reasoningEffort:'low'},prompt:'fixture'}),/does not support reasoning effort/)
 assert.deepEqual(llm.requests.map(x=>x.provider),['custom','p44'])
})

test('current route diagnostic distinguishes other effort receipts without authorizing off from an empty effort',async()=>{
 const {mkdtempSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {createHostModelVerification}=await import('../lib/host-model-verification.mjs');const {createFirstStart}=await import('../lib/first-start.mjs');
 const stateDir=mkdtempSync(join(tmpdir(),'fish-other-depth-'));let host={},fingerprint='source-a';const a={provider:'deepseek-official',model:'deepseek-flash',reasoningEffort:''},b={...a,reasoningEffort:'off'};
 try{const v=createHostModelVerification({stateDir,getHost:()=>host,fingerprint:()=>fingerprint});
 const status=()=>createFirstStart({stateDir,credentialPath:join(stateDir,'fixture-credential'),hostVerification:()=>({available:!!host,verified:v.has(b),proofStatus:v.describe(b)})}).status();
 assert.equal(v.describe(b),'unverified');await v.verify(a,async()=>{});assert.equal(v.describe(a),'verified');assert.equal(v.describe(b),'other-effort');assert.equal(status().hostModelProofStatus,'other-effort');assert.equal(status().hostModelVerified,false);assert.throws(()=>v.assertReady(b));
 await assert.rejects(v.verify(b,async()=>{throw Error('test failure')}));assert.equal(v.describe(b),'other-effort');assert.equal(v.has(b),false);
 await v.verify(b,async()=>{});assert.equal(status().hostModelProofStatus,'verified');assert.equal(v.has(b),true);
 fingerprint='source-b';assert.equal(v.describe(b),'unverified');host=null;assert.equal(v.describe(b),'unavailable');assert.equal(status().hostModelProofStatus,'unavailable');
 }finally{rmSync(stateDir,{recursive:true,force:true})}
})

test('文字验证的总截止时间包含宿主目录等待；迟到的目录不能再发出模型请求',async()=>{
 const {createHostModelVerification}=await import('../lib/host-model-verification.mjs')
 const {createInstanceWork}=await import('../lib/instance-shutdown.mjs')
 const {modelTestFailure}=await import('../lib/model-failure-diagnostics.mjs')
 const {mkdtempSync,rmSync,existsSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path')
 const dir=mkdtempSync(join(tmpdir(),'fish-probe-catalog-'));let release,streamCalls=0,modelListCalls=0
 const wait=new Promise(r=>{release=r}),work=createInstanceWork()
 const host={listProviders:()=>wait,listModels:()=>{modelListCalls++;return []},async *stream(){streamCalls++;yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}}}}
 const route={provider:'google-fixture',model:'text',reasoningEffort:'high'}
 const proof=createHostModelVerification({stateDir:dir,getHost:()=>host,fingerprint:()=> 'source',probeTimeoutMs:20})
 const probe=(llm,custom,signal,probePhase)=>work.run(()=>runHostModelText({llm,custom,signal,probePhase,prompt:'probe'}),'测试')
 try{
  await assert.rejects(proof.verify(route,probe),e=>{assert.equal(e.modelTestCode,'host-probe-catalog-timeout');assert.match(modelTestFailure(e).error,/尚未发送文字请求/);return true})
  assert.equal(streamCalls,0);assert.equal(work.activeCount(),1);assert.equal(proof.has(route),false)
  assert.equal(existsSync(join(dir,'host-model-verified-v1.json')),false)
  await assert.rejects(proof.verify({...route,reasoningEffort:'low'},probe),e=>e.modelTestCode==='host-probe-pending')
  release([{id:route.provider}]);await work.closeAndWait();await new Promise(r=>setImmediate(r))
  assert.equal(modelListCalls,0,'目录迟到后必须停止，不继续进行能力检查');assert.equal(streamCalls,0);assert.equal(proof.has(route),false)
 }finally{release([]);rmSync(dir,{recursive:true,force:true})}
})

test('文字流忽略取消时只释放管理等待，迟到回执不生效，其他路线和结算后的重试可用',async()=>{
 const {createHostModelVerification}=await import('../lib/host-model-verification.mjs')
 const {createInstanceWork}=await import('../lib/instance-shutdown.mjs')
 const {modelTestFailure}=await import('../lib/model-failure-diagnostics.mjs')
 const {mkdtempSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path')
 const dir=mkdtempSync(join(tmpdir(),'fish-probe-stream-'));let release,request,lateClosed=false,calls=0
 const wait=new Promise(r=>{release=r}),work=createInstanceWork()
 const route={provider:'workbuddy-fixture',model:'text'},other={provider:'other-fixture',model:'text'}
 const host={async *stream(req){calls++;if(req.provider===route.provider){request=req;try{await wait;yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}}}finally{lateClosed=true}}else{yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}}}}}
 const proof=createHostModelVerification({stateDir:dir,getHost:()=>host,fingerprint:()=> 'source',probeTimeoutMs:20})
 const probe=(llm,custom,signal,probePhase)=>work.run(async()=>{const answer=await runHostModelText({llm,custom,signal,probePhase,prompt:'probe'});assert.equal(answer,'DAFEIYU_MODEL_TEST_OK')},'测试')
 try{
  await assert.rejects(proof.verify(route,probe),e=>{assert.equal(e.modelTestCode,'host-probe-stream-timeout');assert.match(modelTestFailure(e).error,/供应商可能尚未结束/);return true})
  assert.equal(request.signal.aborted,true);assert.equal(lateClosed,false);assert.equal(work.activeCount(),1);assert.equal(proof.has(route),false)
  await assert.rejects(proof.verify(route,probe),e=>e.modelTestCode==='host-probe-pending');assert.equal(calls,1)
  assert.equal((await proof.verify(other,probe)).verified,true);assert.equal(work.activeCount(),1);assert.equal(calls,2)
  release();await new Promise(r=>setImmediate(r));assert.equal(lateClosed,true);assert.equal(work.activeCount(),0);assert.equal(proof.has(route),false)
  assert.equal((await proof.verify(route,probe)).verified,true);assert.equal(proof.has(route),true);assert.equal(calls,3)
 }finally{release();rmSync(dir,{recursive:true,force:true})}
})

test('宿主 finish 结构化故障经实际 stream 传递脱敏类型及请求 ID，长消息不截断证据',async()=>{
 const {modelFailureEvidence,modelTestFailure}=await import('../lib/model-failure-diagnostics.mjs')
 const fixture={code:'TRANSPORT',status:503,type:'server_error',requestId:'req_fixture_abcdef12',message:'fixture-secret '+ 'x'.repeat(400)}
 const llm=mockLlm({chunks:[{type:'finish',reason:{kind:'error',failure:fixture}}]})
 await assert.rejects(runHostModelText({llm,custom:{provider:'gpt',model:'model'},prompt:'test'}),error=>{
  const report=modelTestFailure(error)
  assert.deepEqual(modelFailureEvidence(error),{category:'upstream-gateway',httpStatus:503,hostCode:'TRANSPORT',transportCode:'',providerErrorType:'server_error',requestId:'req_fixture_abcdef12'})
  assert.match(report.error,/req_fixture_abcdef12/)
  assert.doesNotMatch(JSON.stringify(report),/fixture-secret/)
  assert.equal(error.failure,undefined)
  return true
 })
 const invalid=mockLlm({chunks:[{type:'finish',reason:{kind:'error',failure:{code:'TRANSPORT',type:'https://private.invalid',requestId:'private value',message:'transport failed'}}}]})
 await assert.rejects(runHostModelText({llm:invalid,custom:{provider:'gpt',model:'model'},prompt:'test'}),error=>{
  assert.equal(modelFailureEvidence(error).providerErrorType,'')
  assert.equal(modelFailureEvidence(error).requestId,'')
  assert.doesNotMatch(JSON.stringify(error),/private.invalid|private value/)
  return true
 })
})
