import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')

test('Ollama 面向已安装用户，检查服务而不提供启动恢复教程',()=>{
  assert.match(html,/使用已安装并运行的 Ollama 服务/)
  assert.doesNotMatch(html,/Windows 使用本地网络代理启动 Ollama 示例|检查并恢复 Ollama 服务/)
  assert.match(html,/id="local-vision-ensure">检查 Ollama 服务/)
  assert.match(js,/const checkOllama=async/)
})

test('3b33 图片验收移除三步卡片，真实 MCP 细节藏在可展开诊断内',()=>{
  const panel=html.slice(html.indexOf('id="vision-unified-probe-panel"'),html.indexOf('id="video-aux-dependencies"',html.indexOf('id="vision-unified-probe-panel"')))
  for(const id of ['vision-journey','vision-journey-next','vision-probe-image','vision-probe-answer','vision-probe-verify','vision-probe-approve','vision-probe-reject','vision-technical-diagnostics','vision-route-capabilities','vision-probe-stages','vision-probe-last-run','vision-probe-error']){
    assert.match(panel,new RegExp('id="'+id+'"'))
  }
  for(const step of ['choose','test','review'])assert.doesNotMatch(panel,new RegExp('data-step="'+step+'"'))
  assert.match(panel,/<details class="visual-advanced vision-technical-diagnostics" id="vision-technical-diagnostics">/)
  assert.ok(panel.indexOf('id="vision-technical-diagnostics"')<panel.indexOf('id="vision-probe-stages"'))
  assert.match(panel,/模型实际回答/)
  assert.match(panel,/识别正确，认可/)
  assert.match(panel,/测试使用固定图片，不会发布到 B站/)
})

test('3b33 管理页高风险维护操作/高级路径折叠，原按钮 ID 和安全回执保留',()=>{
  for(const id of ['local-vision-install','local-vision-select','local-vision-delete','local-vision-ensure','local-vision-disable','models-ffmpeg-path-save','models-whisper-path-save','models-vision-debug','headless-sync-links']){
    assert.match(html,new RegExp('id="'+id+'"'))
  }
  assert.match(html,/id="llama-vision-delete"/);assert.match(js,/DELETE_NATIVE_VISION_MODEL/)
  assert.match(html,/FFmpeg 自定义路径（高级）/)
  assert.match(html,/Whisper 使用已有模型目录（高级）/)
  assert.match(html,/查看模型大小与硬件建议/)
  assert.match(html,/按任务选择模型的建议（可选）/)
  assert.match(js,/confirmAction\(\{title:'删除 Ollama 全局模型？'/)
  assert.match(js,/reviewId:record\.reviewId,accepted/)
  assert.match(js,/visionRouteHasUnsavedChanges\(\)/)
})

test('2.8.2 收口：不复活主人私信独立模型卡片，历史配置只兼容不批量重写',()=>{
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  assert.doesNotMatch(html,/id="models-ownerDmAgent"/)
  assert.doesNotMatch(js,/\['ownerDmAgent','ownerDmAgentModelProvider'/)
  assert.doesNotMatch(js,/const modelTaskIds=\[[^\]]*'ownerDmAgent'/)
  assert.match(html,/首次配置只需选择一次默认模型；其他任务以后可单独调整。新安装启用 AI 辅助记忆检索/)
  assert.match(js,/!\['model','defaults'\]\.includes\(wizardMounted\)\)previewDefaultModelChange/)
  assert.match(html,/行为决策模型（Life 的行动选择）/)
  assert.match(html,/社交互动模型（私信与评论）/)
  assert.match(host,/ownerDmAgentModelProvider: z\.string\(\)\.default\(''\)/)
  assert.match(host,/task==='ownerDmAgent'\) throw Error\('该独立模型路由已退役/)
  assert.match(js,/for\(const key of modelFields\)/) // no removed legacy field in modelFields
})

test('3b33 视觉用户进度：MCP 预检不得代替回答和人工认可',()=>{
  const start=js.indexOf('  const updateVisionJourney=')
  const end=js.indexOf('  const setVisionStage=',start)
  assert.ok(start>=0&&end>start)
  const code=js.slice(start,end).replace('const updateVisionJourney=','var updateVisionJourney=')
  const elements=new Map()
  const steps=['choose','test','review'].map(key=>({dataset:{state:'pending'}}))
  const root={dataset:{},querySelector(selector){const key=selector.match(/data-step="([^"]+)"/)?.[1];return steps[['choose','test','review'].indexOf(key)]||null}}
  elements.set('vision-journey',root)
  elements.set('vision-journey-next',{textContent:''})
  const context={$:id=>elements.get(id)}
  vm.runInNewContext(code,context)
  context.updateVisionJourney({ready:true})
  assert.equal(root.dataset.state,'ready')
  context.updateVisionJourney({ready:true,failed:true})
  assert.equal(root.dataset.state,'failed')
  assert.match(elements.get('vision-journey-next').textContent,/未成功/)
  assert.notEqual(root.dataset.state,'approved')
  context.updateVisionJourney({ready:true,reviewable:true})
  assert.equal(root.dataset.state,'review')
  context.updateVisionJourney({ready:true,approved:true})
  assert.equal(root.dataset.state,'approved')
  context.updateVisionJourney({local:true,ready:false})
  assert.equal(root.dataset.state,'setup')
  assert.match(elements.get('vision-journey-next').textContent,/Ollama/)
})


test('2.8.2 视觉设置：快速设置介绍新 2B，旧 1B 限历史兼容',()=>{
  const guide=html.slice(html.indexOf('id="local-vision-model"'),html.indexOf('id="local-vision-thinking"'))
  assert.match(guide,/Qwen3\.5 2B · 新版推荐/)
  assert.match(guide,/Qwen3\.5 4B/)
  assert.match(guide,/MiniCPM-V 4\.7 1B · 历史兼容（不推荐 \/ 不可下载）/)
  assert.match(js,/moveWizardControl\(\$\('models-vision-shell'\)\)/)
  assert.doesNotMatch(js,/wizardMounted==='vision'&&!wizardFfmpegReady/)
  assert.match(js,/if\(stage==='voice'\)\{moveWizardControl\(\$\('models-ffmpeg-badge'\)/)
  assert.match(html,/id="fs-wizard-video"/)
})

test('2.8.2 视觉设置：下载/图片验收/启用都是普通操作，保留明确确认的删除操作',()=>{
  const base=html.indexOf('id="local-vision-controls"')
  const start=html.indexOf('class="toolbar local-vision-primary-actions"',base)
  const download=html.indexOf('id="local-vision-install"',start)
  const review=html.indexOf('id="local-vision-review-open"',start)
  const enable=html.indexOf('id="local-vision-select"',start)
  const deletion=html.indexOf('id="local-vision-delete"',enable)
  assert.ok(base>=0&&start>base&&download>start&&review>download&&enable>review&&deletion>enable&&html.indexOf('id="vision-unified-probe-panel"',deletion)>deletion)
  assert.match(html,/id="local-vision-effective"[^>]*role="status" aria-live="polite"/)
  assert.match(html,/id="local-vision-selection-note" role="status" aria-live="polite"/)
  assert.match(html,/id="local-vision-model" aria-describedby="local-vision-selection-note"/)
  assert.match(js,/确认切换并开启视频观察/)
  assert.match(js,/\$\('local-vision-ensure'\)\.addEventListener\('click',\(\)=>run\(checkOllama\)\)/);assert.doesNotMatch(html,/id=\"local-vision-refresh\"/)
  assert.match(js,/await loadLocalVisionStatus\(\)\.catch/);assert.doesNotMatch(js,/\?checkOllama\(\):loadLocalVisionStatus/)
  assert.match(js,/设置尚未保存|summarizeSaveDrafts\(\)/)
  assert.match(js,/settingDraftTracker\.committed\(\$\('models-vision-mode'\)\)/)
})

test('2.8.2 视觉设置：待选型号与后台实际启用严格分开，并区分未安装、未认可及离线',()=>{
  const start=js.indexOf('  const describeLocalVisionChoice=')
  const end=js.indexOf('  const loadLocalVisionStatus=',start)
  assert.ok(start>0&&end>start)
  const code=js.slice(start,end).replace('const describeLocalVisionChoice=','var describeLocalVisionChoice=')
  const context={}
  vm.runInNewContext(code,context)
  const models=[
    {id:'qwen3.5-4b',name:'Qwen3.5 4B',installed:true,verified:true,downloadable:true},
    {id:'qwen3.5-2b',name:'Qwen3.5 2B',installed:true,verified:true,downloadable:true},
    {id:'minicpm-v4.7-1b',name:'MiniCPM 1B',installed:false,verified:false,downloadable:false}
  ]
  const state={running:true,active:'qwen3.5-4b',visionEnabled:true,models}
  const pending=context.describeLocalVisionChoice(state,'qwen3.5-2b')
  assert.match(pending.effective,/当前后台已启用：Qwen3\.5 4B/)
  assert.match(pending.selected,/待切换到 Qwen3\.5 2B/)
  assert.equal(pending.canActivate,true)
  assert.equal(pending.ready,false)
  const active=context.describeLocalVisionChoice(state,'qwen3.5-4b')
  assert.equal(active.ready,true)
  assert.equal(active.canActivate,false)
  assert.match(active.enableLabel,/已启用/)
  const old=context.describeLocalVisionChoice(state,'minicpm-v4.7-1b')
  assert.equal(old.canInstall,false)
  assert.equal(old.canActivate,false)
  assert.match(old.selected,/历史型号不再提供下载/)
  const needReview=context.describeLocalVisionChoice({...state,models:[models[0],{...models[1],verified:false}]},'qwen3.5-2b')
  assert.equal(needReview.canActivate,false)
  assert.match(needReview.selected,/尚未人工认可/)
  const disconnected=context.describeLocalVisionChoice({...state,running:false},'qwen3.5-2b')
  assert.equal(disconnected.canActivate,false)
  assert.match(disconnected.effective,/Ollama 本地 API 无法连接/)
  const disabled=context.describeLocalVisionChoice({...state,visionEnabled:false},'qwen3.5-4b')
  assert.equal(disabled.canActivate,true)
  assert.match(disabled.effective,/视频观察开关关闭/)
  const dsh=context.describeLocalVisionChoice({...state,active:''},'qwen3.5-2b')
  assert.match(dsh.effective,/DSH 识图路线/)
})

test('2.8.2 已保存字段确认只清除自身草稿，不掩盖其他未保存模型配置',()=>{
  const start=js.indexOf('  const createSettingDraftTracker=')
  const end=js.indexOf('  const API=',start)
  assert.ok(start>=0&&end>start)
  const code=js.slice(start,end).replace('const createSettingDraftTracker=','var createSettingDraftTracker=')
  const context={WeakMap,Map,Set,JSON,String}
  vm.runInNewContext(code,context)
  const draft=context.createSettingDraftTracker()
  const save={id:'models-save'}
  const route={value:'independent_dsh'}
  const model={value:'cloud-a'}
  draft.capture(route);draft.capture(model)
  route.value='independent_local';model.value='cloud-b'
  draft.change(route,save,'models');draft.change(model,save,'models')
  assert.equal(draft.drafts.size,1)
  draft.committed(route)
  assert.equal(draft.drafts.size,1)
  assert.ok(draft.drafts.get('models-save').fields.has(model))
  assert.ok(!draft.drafts.get('models-save').fields.has(route))
  draft.committed(model)
  assert.equal(draft.drafts.size,0)
})

test('idle model task area hidden; active or pending review has a truthful status without zero count',()=>{
 const start=js.indexOf('  const renderLocalModelTaskVisibility='),end=js.indexOf('  const updateLocalModelTask=',start)
 assert.ok(start>0&&end>start)
 const elements={'local-model-tasks':{hidden:false},'local-task-vision-review':{hidden:true},'local-model-task-count':{textContent:''},'local-task-embedding-row':{},'local-task-vision-row':{}}
 const localModelTasks=new Map(),context={$:id=>elements[id],localModelTasks,localModelTaskAttention:new Set(),mobileViewOnly:false}
 vm.runInNewContext(js.slice(start,end).replace('const renderLocalModelTaskVisibility=','var renderLocalModelTaskVisibility='),context)
 context.renderLocalModelTaskVisibility();assert.equal(elements['local-model-tasks'].hidden,true)
 localModelTasks.set('embedding',true);context.renderLocalModelTaskVisibility();assert.equal(elements['local-model-tasks'].hidden,false);assert.equal(elements['local-model-task-count'].textContent,'1 项进行中')
 localModelTasks.set('embedding',false);elements['local-task-vision-review'].hidden=false;context.renderLocalModelTaskVisibility();assert.equal(elements['local-model-tasks'].hidden,false);assert.equal(elements['local-model-task-count'].textContent,'待图片验收')
 context.mobileViewOnly=true;context.renderLocalModelTaskVisibility();assert.equal(elements['local-model-tasks'].hidden,true)
 assert.match(html,/id="llama-vision-delete"/);assert.match(html,/id="llama-vision-disable"/);assert.match(html,/id="llama-vision-enable"/)
 assert.match(js,/accepted&&visionIsLocal\(\)&&\$\('local-vision-model'\)\.value===id\)await activateLocalVision\(id\)/)
})


test('actual task projection distinguishes active indexing, failed sync and unrelated idle native vision',async()=>{
 const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,{hidden:true,value:'',textContent:'',dataset:{},parentElement:{},classList:{toggle(){}},removeAttribute(){},querySelector(){return null}});return elements.get(id)}
 $('llama-vision-model').value='qwen3.5-2b'
 const data={ok:true,enabled:true,supported:true,server:{ready:true},model:{installed:true},runtime:{installed:true},progress:{phase:'ready'},index:{phase:'syncing',processed:504,total:8077,ready:false,percent:6}}
 const context={$,mobileViewOnly:false,renderLocalRuntimeMode(){},wizardMounted:'',visionIsNative:()=>false,nativeImporting:false,llamaVisionState:null,request:async()=>data,localEmbeddingEnabled:false,embeddingOverview:null,active:'',embeddingPreparing:false,renderEmbeddingWizardNext(){},syncNeuralEmbeddingMask(ready,reason){context.mask={ready,reason}},wizardIsActive:()=>false}
 const section=(start,end)=>{const a=js.indexOf(start),b=js.indexOf(end,a);assert.ok(a>=0&&b>a);return js.slice(a,b)}
 vm.runInNewContext(section('  const localModelTasks=',"  $('local-model-task-refresh')")+section('  const renderLlamaVision=','  const stopLlamaVisionPoll=')+section('  let embeddingImporting=','  const pollEmbeddingStatus=')+'\nglobalThis.renderEmbeddingStatus=renderEmbeddingStatus;globalThis.renderLlamaVision=renderLlamaVision;',context)
 await context.renderEmbeddingStatus()
 const vision={supported:true,visionMode:'independent_native',runtime:{installed:true},visionBusy:false,visionEnabled:true,active:'qwen3.5-2b',progress:{phase:'idle'},models:[{id:'qwen3.5-2b',filesPresent:true,result:{status:'approved'}}]}
 context.renderLlamaVision(vision)
 assert.equal($('local-task-embedding-row').hidden,false);assert.equal($('local-task-vision-row').hidden,true);assert.equal($('local-model-task-count').textContent,'1 项进行中')
 data.index={phase:'error',ready:false,lastError:'fetch failed'};await context.renderEmbeddingStatus()
 assert.equal($('local-model-tasks').hidden,false);assert.equal($('local-model-task-count').textContent,'有任务需要检查');assert.match($('local-task-embedding-status').textContent,/fetch failed/);assert.equal($('local-task-embedding-cancel').disabled,true);assert.match(context.mask.reason,/fetch failed/);assert.match($('embedding-install').textContent,/启动／恢复/)
 data.index.ready=true;await context.renderEmbeddingStatus();assert.equal($('local-model-tasks').hidden,false);assert.match($('local-task-embedding-status').textContent,/原有效索引仍可用/)
 data.index={phase:'missing',ready:false,rebuildRequired:true,lastError:'derived index damaged'};await context.renderEmbeddingStatus();assert.match($('embedding-status').textContent,/本地语义搜索索引需要重建；人生经历原件仍保留/);assert.match(context.mask.reason,/这不是人生经历丢失，原始经历仍保留/)
 data.index={phase:'ready',ready:true,indexed:8077};await context.renderEmbeddingStatus(null,{isCurrent:()=>false});assert.equal($('local-model-tasks').hidden,true)
 await context.renderEmbeddingStatus();assert.equal($('local-model-tasks').hidden,true)
 context.renderLlamaVision({...vision,active:'',visionEnabled:false,models:[{id:'qwen3.5-2b',filesPresent:true,result:{status:'pending'}}]});assert.equal($('local-model-task-count').textContent,'待图片验收');assert.equal($('local-task-vision-row').hidden,false);assert.equal($('local-task-embedding-row').hidden,true)
 context.renderLlamaVision({...vision,progress:{phase:'error',lastError:'fixture'}});assert.equal($('local-model-task-count').textContent,'有任务需要检查')
})

test('manual task check only reads statuses, invalidates old poll and restarts it even when a read fails',async()=>{
 let handler,polls=0,cleared=0,oldCurrent,release,visionReads=0,reads=0
 const a=js.indexOf("  $('local-model-task-refresh').addEventListener"),b=js.indexOf("  $('local-task-embedding-cancel')",a);assert.ok(a>=0&&b>a)
 const context={$:()=>({addEventListener(_event,fn){handler=fn}}),run:fn=>fn(),clearTimeout:()=>cleared++,embeddingPollTimer:1,embeddingPollGeneration:0,pollEmbeddingStatus:()=>polls++,loadLlamaVision:async()=>{visionReads++},renderEmbeddingStatus:async(_scope,{isCurrent})=>{reads++;if(reads===1){oldCurrent=isCurrent;await new Promise(r=>{release=r})}else throw Error('temporary status failure')}}
 vm.runInNewContext(js.slice(a,b),context)
 const first=handler();assert.equal(oldCurrent(),true)
 await assert.rejects(handler(),/temporary status failure/);assert.equal(oldCurrent(),false);assert.equal(polls,1)
 release();await first;assert.equal(polls,1);assert.equal(cleared,2);assert.equal(visionReads,2)
})
