import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,existsSync,symlinkSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {recordModelTask,readModelTaskUsage,MODEL_TASKS} from '../lib/model-task-usage.mjs'
import {HEADLESS_DENY_TOOLS,writeSecureHeadlessOverlay,assertSafeHeadlessLaunch} from './fixtures/retired-headless/headless-security.mjs'
import {allowedPath} from '../lib/data-backup.mjs'
import {resolveHostModelRoute} from '../lib/host-model-call.mjs'
import {withDefaultModelEffort,configuredTaskModelRoute} from '../lib/model-routing.mjs'
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')

test('六种模型任务写入独立计数，重复任务多次计数，未产生过的任务显示暂无记录',()=>{
  const dir=mkdtempSync(join(tmpdir(),'dafeiyu-v2488-'))
  try{
    const now=new Date(2026,9,27,10,0,0)
    for(const task of MODEL_TASKS)assert.equal(recordModelTask(dir,task,now),true)
    recordModelTask(dir,'video',new Date(2026,9,27,10,5,0))
    const r=readModelTaskUsage(dir,new Date(2026,9,27,11,0,0))
    assert.equal(r.tasks.video.today,2)
    assert.equal(r.tasks.reflection.today,1)
    assert.equal(r.tasks.memory.today,1)
    assert.equal(r.tasks.video.lastAt,new Date(2026,9,27,10,5,0).toISOString())
    assert.throws(()=>recordModelTask(dir,'unsupported',now),/未知模型任务/)
    assert.equal(readModelTaskUsage(mkdtempSync(join(tmpdir(),'dafeiyu-empty-')),now).tasks.video.today,0)
    assert.ok(!readFileSync(join(dir,'model-usage','2026-10.jsonl'),'utf8').includes('secret'))
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('跨天自动归零、跨月保留上次调用时间、跨年也可回溯',()=>{
  const dir=mkdtempSync(join(tmpdir(),'dafeiyu-v2488-'))
  try{
    recordModelTask(dir,'interaction',new Date(2025,11,31,23,59,0))
    recordModelTask(dir,'video',new Date(2026,0,1,8,0,0))
    const r=readModelTaskUsage(dir,new Date(2026,0,1,9,0,0))
    assert.equal(r.day,'2026-01-01')
    assert.equal(r.tasks.interaction.today,0)
    assert.equal(r.tasks.interaction.lastAt,new Date(2025,11,31,23,59,0).toISOString())
    assert.equal(r.tasks.video.today,1)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('拒绝将统计写入符号链接，业务备份包含统计账本但不允许任意路径',()=>{
  const dir=mkdtempSync(join(tmpdir(),'dafeiyu-v2488-'))
  try {
    const target=mkdtempSync(join(tmpdir(),'dafeiyu-v2488-target-'))
    try {
      symlinkSync(target,join(dir,'model-usage'),process.platform==='win32'?'junction':'dir')
      assert.equal(recordModelTask(dir,'video'),false)
      assert.equal(existsSync(join(target,'2026-10.jsonl')),false)
    } finally {rmSync(target,{recursive:true,force:true})}
    assert.equal(allowedPath('model-usage/2026-10.jsonl'),true)
    assert.equal(allowedPath('model-usage/../../config.json'),false)
    assert.equal(allowedPath('model-usage/secret.json'),false)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('模型测试的安全 overlay 禁止全部文件、Shell、B站和其他 MCP 工具',()=>{
  const dir=mkdtempSync(join(tmpdir(),'dafeiyu-v2488-'))
  try {
    const text=[...HEADLESS_DENY_TOOLS.flatMap(id=>['- id: '+id,'  disabled: true','']),...['credentials','authorization','deepseek-account'].flatMap(id=>['- id: '+id,'  disabled: false',''])].join('\n')
    const path=join(dir,'headless-model-test-overlay.yml')
    writeSecureHeadlessOverlay(path,text,{kind:'model-test',stateDir:dir})
    assertSafeHeadlessLaunch(['dsh','--profile','headless','--patch',path],path,{kind:'model-test',stateDir:dir})
    assert.throws(()=>writeSecureHeadlessOverlay(path,text+'\n- insert:\n    - id: mcp-bili-duty\n',{kind:'model-test',stateDir:dir}),/不应挂载任何 MCP 工具|插入了非预期插件/)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('页面每个当前模型都有调用统计和独立测试按钮，旧路由统计仅作历史兼容',()=>{
  const html=read('lib/management-console.html'),ui=read('lib/management-console.js'),server=read('index.js')
  for(const t of MODEL_TASKS.filter(t=>t!=='ownerDmAgent')){
    assert.match(html,new RegExp('id="models-'+t+'-usage"'))
    assert.match(html,new RegExp('id="models-'+t+'-test"'))
    assert.match(html,new RegExp('id="models-'+t+'-test-result"'))
  }
  assert.doesNotMatch(html,/id="models-ownerDmAgent-test"/)
  assert.match(server,/task==='ownerDmAgent'\) throw Error\('该独立模型路由已退役/)
  assert.match(ui,/await request\('\/model-usage',undefined, \{pageScope\}\)/)
  assert.match(ui,/await request\('\/model-test',\{task,expectedRoute:formRoute\}\)/)
  assert.match(server,/path === '\/api\/bili-duty\/model-test'/)
  assert.match(server,/path === '\/api\/bili-duty\/model-usage'/)
  const start=server.indexOf('async function testConfiguredModel('),end=server.indexOf('async function invokeMemoryPrompt(',start)
  const testing=server.slice(start,end)
  assert.doesNotMatch(testing,/recordModelTask\(/)
  assert.doesNotMatch(testing,/modelTestNextAt/)
  assert.match(testing,/hostVerification\.verify\(route,async\(llm,actual,probeSignal,probePhase\)=>/)
  assert.match(testing,/hostText\(llm,'这是一个只读模型连接自检。不要调用任何工具/)
  assert.match(testing,/throw hostUnavailable\(\)/)
  assert.doesNotMatch(testing,/assertVerifiedHeadless|spawn\(|execFile\(/)
  assert.match(testing,/DAFEIYU_MODEL_TEST_OK/)
  assert.match(html,/连接测试只检查能否访问模型，图片理解是否正确请用下方原图验收/)
  assert.match(html,/手动连接测试会真实调用 AI 模型，可能产生供应商费用；不计入插件日常调用统计不代表免费/)
})

test('同一模型两次顺序连接测试不设隐藏冷却，仍拒绝并行测试',()=>{
  const server=read('index.js'),ui=read('lib/management-console.js')
  const start=server.indexOf('async function testConfiguredModel('),end=server.indexOf('async function invokeMemoryPrompt(',start)
  const connectionTest=server.slice(start,end)
  assert.ok(start>=0 && end>start)
  assert.doesNotMatch(connectionTest,/modelTestNextAt|至少间隔 60 秒|Date\.now\(\)\s*<\s*next/)
  assert.match(connectionTest,/if \(modelTestBusy\) throw Error\('已有模型测试在运行/)
  assert.match(connectionTest,/finally \{ modelTestBusy=false \}/)
  assert.match(ui,/finally \{button\.disabled=mobileViewOnly\|\|/)
})

test('真实连接测试可连续成功两次，未完成时仍拒绝第二次并行调用',async()=>{
  const source=read('index.js')
  const start=source.indexOf('async function testConfiguredModel(')
  const end=source.indexOf('// Host-only model-call telemetry.',start)
  assert.ok(start>=0&&end>start)
  const functionSource=source.slice(start,end)
  const create=new Function('deps',`const {MODEL_TASKS,refreshCfg,hostModel,hostText,cfg,resolveHostModelRoute,withDefaultModelEffort,configuredTaskModelRoute,hostSelection,resolveDsh}=deps; let modelTestBusy=false; const firstStart={recordHostMigration:()=>{}}; const hostVerification={verify:(route,probe)=>probe(hostModel(),route)}; ${functionSource};return testConfiguredModel;`)
  let calls=0
  const testModel=create({resolveHostModelRoute,withDefaultModelEffort,configuredTaskModelRoute,hostSelection:()=>({provider:'demo',model:'text'}),MODEL_TASKS:['interaction'],refreshCfg:()=>{},hostModel:()=>({}),cfg:{},hostText:async()=>{
    calls++;return 'DAFEIYU_MODEL_TEST_OK'
  }})
  assert.equal((await testModel('interaction')).routeKind,'host')
  assert.equal((await testModel('interaction')).provider,'demo')
  assert.equal(calls,2,'第二次必须实际发出新的模型调用，而不是命中冷却或缓存')
  await assert.rejects(testModel('interaction',{provider:'demo',model:'different'}),/本次未发起请求/)
  await assert.rejects(testModel('interaction',{provider:'demo',model:'text',reasoningEffort:'high'}),/本次未发起请求/)
  assert.equal(calls,2,'配置变化不能消耗用户未确认的模型请求')
  assert.equal((await testModel('interaction',{provider:'demo',model:'text',reasoningEffort:''})).ok,true)
  assert.equal(calls,3)
  let finish
  const waiting=new Promise(resolve=>{finish=resolve})
  const busyModel=create({resolveHostModelRoute,withDefaultModelEffort,configuredTaskModelRoute,hostSelection:()=>({provider:'demo',model:'text'}),MODEL_TASKS:['interaction'],refreshCfg:()=>{},hostModel:()=>({}),cfg:{},hostText:()=>waiting})
  const pending=busyModel('interaction')
  await assert.rejects(busyModel('interaction'),/已有模型测试在运行/)
  finish('DAFEIYU_MODEL_TEST_OK')
  assert.equal((await pending).ok,true)
  assert.equal((await busyModel('interaction')).ok,true)
  let attempts=0
  const retryAfterError=create({resolveHostModelRoute,withDefaultModelEffort,configuredTaskModelRoute,hostSelection:()=>({provider:'demo',model:'text'}),MODEL_TASKS:['interaction'],refreshCfg:()=>{},hostModel:()=>({}),cfg:{},hostText:async()=>{
    if(++attempts===1)throw Error('502 Bad Gateway')
    return 'DAFEIYU_MODEL_TEST_OK'
  }})
  await assert.rejects(retryAfterError('interaction'),/502/)
  assert.equal((await retryAfterError('interaction')).ok,true)
  assert.equal(attempts,2,'首次失败后不得隐性冷却，必须允许用户主动重试')
})

test('远程视觉与视频文字复测使用实际宿主路由，不启动旧 CLI',async()=>{
 const source=read('index.js');const functionSource=source.slice(source.indexOf('async function testConfiguredModel('),source.indexOf('// Host-only model-call telemetry.'));
 const {resolveVisionModelRoute}=await import('../lib/vision-model-route.mjs');
 const create=new Function('deps',`const {MODEL_TASKS,refreshCfg,hostModel,hostText,cfg,resolveDsh,resolveHostModelRoute,withDefaultModelEffort,configuredTaskModelRoute,resolveVisionModelRoute,hostSelection,hostUnavailable}=deps;let modelTestBusy=false;const firstStart={recordHostMigration:()=>{}}; const hostVerification={verify:(route,probe)=>probe(hostModel(),route)};${functionSource};return testConfiguredModel;`);
 const routes=[];const llm={};const hostUnavailable=new Function('return '+source.match(/const hostUnavailable=([^\r\n]+)/)[1])();const deps={hostUnavailable,MODEL_TASKS:['video','vision'],refreshCfg:()=>{},hostModel:()=>llm,hostText:async(_llm,_prompt,route)=>{routes.push(route);return 'DAFEIYU_MODEL_TEST_OK'},cfg:{visionModelProvider:'visual',visionModelId:'image',visionReasoningEffort:'high',videoModelProvider:'text',videoModelId:'model',videoReasoningEffort:'medium'},resolveDsh:()=>({missing:true}),resolveHostModelRoute,withDefaultModelEffort,configuredTaskModelRoute,resolveVisionModelRoute,hostSelection:()=>({provider:'host',model:'model'})};
 const run=create(deps);const result=await run('vision');assert.equal(result.routeKind,'host');assert.match(result.note,/图片理解仍需原图验收/);assert.deepEqual(routes,[{provider:'visual',model:'image',reasoningEffort:'high'}]);
 assert.equal((await run('video')).routeKind,'host');assert.deepEqual(routes[1],{provider:'text',model:'model',reasoningEffort:'medium'});
 await assert.rejects(create({...deps,hostModel:()=>null})('vision'),e=>e.modelTestCode==='host-model-unavailable'&&/DSH 宿主模型服务暂不可用/.test(e.message));assert.equal(routes.length,2);
});

test('原生视频、Life 决策、互动、反思、记忆检索独立记录；保留历史 Python 检索统计',()=>{
  const server=read('index.js'),mcp=read('vendor/bilibili-mcp/mcp_server.py'),vision=read('lib/vision_dsh.py')
  for(const expr of ["recordModelTask(stateDir,'vision')","recordModelTask(stateDir,route)","recordModelTask(stateDir,modelRoute==='videoSummary'?'video':modelRoute)"])assert.ok(server.includes(expr))
  assert.match(server,/const route=consolidation&&!standalone\?'reflection':'memory'/)
  assert.match(server,/modelRoute:'behaviorDecision'/)
  assert.match(mcp,/_record_model_launch\(home, 'memory'\)/)
  assert.match(server,/modelRoute:'videoSummary'/)
  assert.match(server,/recordModelTask\(stateDir,'vision'\)\s*return pauseableHostModels\.run/)
  assert.doesNotMatch(vision,/_record_model_launch\(home, 'vision'\)/)
  assert.match(server,/readModelTaskUsage\(stateDir\)/)
})
