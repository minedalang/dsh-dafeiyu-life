import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {effectiveModelSelection,configuredTaskModelRoute,withDefaultModelEffort,taskModelEffortSource} from '../lib/model-routing.mjs'
import {resolveHostModelRoute,runHostModelText} from '../lib/host-model-call.mjs'
import {createBackup,allowedPath,validateBackup} from '../lib/data-backup.mjs'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const h=read('lib/management-console.html'),j=read('lib/management-console.js')
const index=read('index.js'),client=read('client.js'),pkg=JSON.parse(read('package.json'))

test('检索模型思考深度沿现行独立无工具宿主路由实际传递',async()=>{
 for(const text of [h,j,index])assert.match(text,/main-memory-model-effort|mainSessionMemoryReasoningEffort/)
 const source=index.replace(/\r\n/g,'\n')
 const slice=(a,b)=>{const i=source.indexOf(a),k=source.indexOf(b,i);assert.ok(i>=0&&k>i);return source.slice(i,k)}
 const cfg={masterEnabled:true,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,
  pluginDefaultModelProvider:'qwen',pluginDefaultModelId:'default',pluginDefaultModelReasoningEffort:'high',
  mainSessionMemoryModelProvider:'qwen',mainSessionMemoryModelId:'cheap-retriever',mainSessionMemoryReasoningEffort:'low'}
 const requests=[];let tool=false,ready=true
 const llm={listProviders:()=>[{id:'qwen'}],async *stream(req){requests.push(req);if(tool){yield {type:'tool-call-delta'};return}yield {type:'text-delta',text:'fixture result'};yield {type:'finish',reason:{kind:'stop'}}}}
 const deps={cfg,refreshCfg:()=>{},automaticSession:{},standaloneMemoryModelReady:()=>ready,
  hostModel:()=>llm,hostSelection:()=>({provider:'qwen',model:'host-default',reasoningEffort:'medium'}),
  configuredTaskModelRoute,withDefaultModelEffort,resolveHostModelRoute,taskModelEffortSource,runHostModelText,
  rawModelDebug:{observer:()=>null},trustedLifeAccountTag:()=>'',instanceWork:{run:f=>f()},platformReady:()=>false,
  recordModelTask:()=>{},stateDir:'fixture',boundedText:s=>s,hostUnavailable:()=>Error('host unavailable')}
 const code=slice('  const hostText =','  // UI model connection checks:')+slice('  async function invokeMemoryPromptRaw(','  async function invokeInteractionPrompt(')+'\nreturn invokeMemoryPromptRaw'
 const call=new Function(...Object.keys(deps),code)(...Object.values(deps))
 const run=()=>call('fixture',4200,{standalone:true})
 assert.equal(await run(),'fixture result');assert.equal(requests.at(-1).model,'cheap-retriever');assert.equal(requests.at(-1).reasoningEffort,'low')
 cfg.mainSessionMemoryReasoningEffort='';await run();assert.ok(!Object.hasOwn(requests.at(-1),'reasoningEffort'))
 cfg.mainSessionMemoryModelId='default';await run();assert.equal(requests.at(-1).reasoningEffort,'high')
 cfg.mainSessionMemoryReasoningEffort='off';await run();assert.equal(requests.at(-1).reasoningEffort,'off')
 cfg.mainSessionMemoryReasoningEffort='[bad';await assert.rejects(run(),/只支持字符串思考深度/);assert.equal(requests.length,4)
 ready=false;await assert.rejects(run(),/独立记忆模型尚未验证/);assert.equal(requests.length,4);ready=true
 cfg.mainSessionMemoryReasoningEffort='low';tool=true;await assert.rejects(run(),/工具调用/)
 for(const req of requests){assert.equal(req.provider,'qwen');assert.deepEqual(req.tools,[]);assert.equal('apiKey' in req,false)}
 // Historical overlay parser compatibility remains independently tested.
 const r=effectiveModelSelection({}, {provider:'qwen',model:'cheap-retriever',reasoningEffort:'low'},JSON.stringify)
 assert.match(r.join('\n'),/reasoningEffort: "low"/)
 const r2=effectiveModelSelection({}, {provider:'qwen',model:'cheap-retriever',reasoningEffort:''},JSON.stringify)
 assert.doesNotMatch(r2.join('\n'),/reasoningEffort/)
 assert.throws(()=>effectiveModelSelection({}, {provider:'qwen',model:'cheap-retriever',reasoningEffort:'[bad'},JSON.stringify),/JSON/)
})
test('梗知识审批与释义证据分别标注，待核实仍不能当成确定事实',()=>{
 assert.match(h,/释义证据/)
 assert.match(h,/待核实.*大肥鱼不能当成确定事实/)
 assert.match(j,/证据：/)
 assert.match(read('lib/interaction-meme-memory.mjs'),/待核实的释义不得当作事实/)
 assert.match(read('lib/meme-memory-admin.py'),/review_status='approved'/)
})
test('学习状态反映配置，关闭状态不能展示正在收集',()=>{
 for(const id of ['meme-reflection-status','life-learning-status','interest-learning-status','reflection-learning-status'])assert.ok(h.includes('id="'+id+'"'),id)
 assert.match(j,/const setLearningState=/)
 assert.match(j,/classList\.toggle\('paused',!enabled\)/)
 assert.match(j,/request\('\/meme-learning',undefined, \{pageScope\}\)/)
 assert.match(j,/cfg\.config\?\.mainSessionMemoryAutoBili/)
})
test('主 Session 仅保留自动汇报及本地状态',()=>{
 for(const txt of ['把新经历告诉大肥鱼的频率','自动汇报生活经历','主 Session 自动汇报状态','等待告诉主 Session'])assert.ok(h.includes(txt)||j.includes(txt),txt)
 assert.doesNotMatch(h,/>经历同步频率</)
 assert.doesNotMatch(h,/>当前队列与历史</)
 assert.doesNotMatch(h,/id="main-session-(?:auto|sync|backfill)"/)
})
test('完整备份包含表情包规则 JSON，但不会混入表情包素材目录',()=>{
 assert.equal(allowedPath('comment-meme-rules.json'),true)
 assert.equal(allowedPath('comment-memes/demo.png'),false)
 const dir=mkdtempSync(join(tmpdir(),'v2483-backup-'))
 try{
  writeFileSync(join(dir,'comment-meme-rules.json'),JSON.stringify({schema:1,rules:[{id:'fixture',label:'测试',enabled:true,triggers:['测试'],targets:['测试']}]} ));mkdirSync(join(dir,'comment-memes'));writeFileSync(join(dir,'comment-memes','demo.png'),'fixture')
  const backup=createBackup({root:dir,config:{},version:'2.4.84',sqlite:{}})
  assert.equal(validateBackup(backup).count,1);assert.equal(validateBackup(backup).memeRules,1);assert.ok(Object.hasOwn(backup.files,'comment-meme-rules.json'));assert.ok(!Object.hasOwn(backup.files,'comment-memes/demo.png'))
 }finally{rmSync(dir,{recursive:true,force:true})}
 assert.match(h,/完整业务资料备份/)
 assert.match(h,/表情包图片可在「表达素材库」导出/)
})
test('关于页作者姓名直接可点，不显示冗余访问字样',()=>{
 assert.match(client,/data-bd-author-link/)
 assert.match(client,/href:'https:\/\/space\.bilibili\.com\/210228238'.*'长条动物'/)
 assert.doesNotMatch(client,/访问「长条动物」的 B站主页/)
})
test('全局 UI 与人生记忆独立导航兼顾窄屏及暗色',()=>{
 assert.match(h,/\.life-jump/)
 assert.match(h,/href="#life-others"/)
 assert.match(h,/id="life-recall-section"/)
 assert.doesNotMatch(h,/href="#life-recall-section"/)
 assert.match(h,/\.interest-meter-fill/)
 assert.match(h,/@media\(prefers-color-scheme:dark\)/)
 assert.match(h,/@media\(max-width:620px\)/)
 assert.match(client,/data-bd-sec\]\{padding:15px/)
})
