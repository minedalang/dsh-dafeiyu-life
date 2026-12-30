import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import vm from 'node:vm'

const ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const planner=readFileSync(new URL('../lib/autonomous-planner.mjs',import.meta.url),'utf8')
const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
const mcp=readFileSync(new URL('../vendor/bilibili-mcp/mcp_server.py',import.meta.url),'utf8')
// Execute only the isolated pure description function, not the DOM or API UI.
const start=ui.indexOf('  const describeLifeVideoAttempt=(run,startIndex=null)=>{')
const stop=ui.indexOf('  // Gallery evidence is read-only',start)
assert.ok(start>0&&stop>start)
const describe=vm.runInNewContext(ui.slice(start,stop)+'\ndescribeLifeVideoAttempt',Object.freeze({}))
const event=(type,extra={},at=100)=>({type,at,...extra})

test('Life metadata success must not turn an incomplete visual child into a verified watch',()=>{
  const run={at:80,state:'finished',steps:[
    event('model-choice',{action:'inspect_exploration'}),
    event('action-start',{action:'inspect_exploration'}),
    event('model-choice',{action:'observe_video'},120),
    event('action-start',{action:'observe_video'},130),
    event('blocked',{code:'visual-read-unverified',visualStatus:'vision_incomplete',visionBoardsTotal:4,visionBoardsFailed:1},145),
    event('action-result',{action:'inspect_exploration',result:'verified-metadata'},160)
  ]}
  const result=describe(run)
  assert.equal(result.success,false)
  assert.match(result.result,/分镜识图不完整/)
  assert.match(result.result,/分镜完成 3\/4/)
  assert.equal(result.type,'观察视频画面')
  assert.equal(result.at,130)
})
test('Only the matching verified visual receipt proves success; owner debug has no Life action-start',()=>{
  assert.equal(describe({at:1,steps:[event('action-start',{action:'inspect_exploration'})]}),null)
  const run={at:1,steps:[event('action-start',{action:'observe_video'}),
    event('action-result',{action:'observe_video',result:'visual-read-verified'},150)]}
  assert.equal(describe(run).success,true)
  assert.match(describe(run).result,/可信视觉回执/)
})
test('For multi-window focus show last unsuccessful window, not an older success',()=>{
  const run={at:1,state:'finished',steps:[event('action-start',{action:'focus_video'},100),
    event('action-result',{action:'focus_video',result:'focused-visual-read-verified'},120),
    event('action-start',{action:'focus_video'},130),
    event('blocked',{action:'focus_video',code:'focus-evidence-unverified',visualStatus:'vision_unavailable'},150)]}
  const result=describe(run)
  assert.equal(result.success,false)
  assert.match(result.result,/视觉模型未返回有效结果/)
})
test('Tree and timeline surface recent attempts separately from durable Life experiences',()=>{
  assert.match(html,/id="life-video-attempt-panel"[^>]+hidden/)
  assert.match(html,/id="life-video-attempt-history"/)
  assert.match(ui,/const history=\$\('life-video-attempt-history'\),panel=\$\('life-video-attempt-panel'\)/)
  assert.match(ui,/视觉子动作：/)
  assert.match(ui,/上层元数据成功不代表这次识图成功/)
  assert.match(planner,/if\(!visualObservation\|\|visualObservation\.bvid!==choice\.bvid/)
})


test('missing raw-answer message distinguishes unknown model call, no call, cache reuse and legacy records',()=>{
 const run=modelRun=>({id:'trace-raw-reason',at:100,state:'finished',steps:[
  event('action-start',{action:'focus_video'},110),
  event('video-visual-attempt',{action:'focus_video',attemptKind:'new-focus-evidence',modelRun,verification:'unverified'},120),
  event('blocked',{action:'focus_video',code:'focus-evidence-unverified',visualStatus:'vision_incomplete'},130)
 ]})
 assert.match(describe(run('unknown')).rawUnavailable,/模型是否实际调用未知/)
 assert.match(describe(run('not-invoked')).rawUnavailable,/未调用视觉模型/)
 assert.match(describe(run('cache-hit-reported')).rawUnavailable,/复用了识图缓存/)
 assert.match(describe(run('attempt-reported')).rawUnavailable,/没有取得可留存的原始正文/)
 assert.match(describe({id:'legacy',at:100,steps:[event('action-start',{action:'focus_video'},110),event('blocked',{action:'focus_video',code:'focus-evidence-unverified'},130)]}).rawUnavailable,/历史记录没有保存原始回答/)
})

test('raw model answer handoff is evaluated after host proof for overview and focus, not only parser truncation',()=>{
 assert.match(index,/let settleInitialRawAttempt=\(\)=>\{\}/)
 assert.match(index,/settleInitialRawAttempt\(!focusIsVerifiedAndNovel\)/)
 assert.match(index,/if\(!retain\).*rmSync\(current\.path/)
 assert.match(index,/settleInitialRawAttempt\(!episodeVisualProof\)/)
 assert.match(planner,/return visualDiagnosticRef=decisionTrace\?\.recordVisualRaw\(raw\)/)
 assert.match(mcp,/retain_diagnostic_raw=capture_for_gallery is True/)
 const start=index.indexOf('let initialRawAttemptCapture=null'),end=index.indexOf('settleInitialRawAttempt=retain=>',start)
 assert.ok(start>0&&end>start)
 assert.doesNotMatch(index.slice(start,end),/parsedVisual\?\.status==='vision_incomplete'/)
 const py=readFileSync(new URL('../lib/preview_vision.py',import.meta.url),'utf8')
 const local=py.indexOf('if diagnostic_attempts is not None:'),incomplete=py.indexOf("if len(receipts)!=len(frames) or any(r['status']!='analyzed' for r in receipts):",local)
 assert.ok(local>0&&incomplete>local,'raw sidecar must be written before parser completeness is decided')
 const dsh=readFileSync(new URL('../lib/vision_dsh.py',import.meta.url),'utf8')
 const dshRaw=dsh.indexOf("_save_failed_storyboard_raw(home,observed['debugCapture']"),dshIncomplete=dsh.indexOf('if not complete:',dshRaw)
 assert.ok(dshRaw>0&&dshIncomplete>dshRaw,'DSH final raw answer must also be handed to the host proof gate')
})

test('Only bounded anonymized board counts survive the trace journal sanitizer',()=>{
  const home=mkdtempSync(join(tmpdir(),'vision-attempt-'))
  try{
    const journal=createLifeDecisionTrace({dataDir:home,getAccountTag:()=> 'a'.repeat(16)})
    const row=journal.begin({mode:'active'})
    row.step('action-start',{action:'observe_video'})
    row.step('blocked',{code:'visual-read-unverified',visualStatus:'vision_incomplete',
      visionBoardsTotal:4,visionBoardsFailed:1,
      modelDescription:'UNTRUSTED PRIVATE IMAGE DESCRIPTION',bvid:'BV1NOTPUBLIC1'})
    row.finish({state:'finished',result:'verified-metadata'})
    const latest=journal.list().runs[0]
    const blocked=latest.steps.find(s=>s.type==='blocked')
    assert.equal(blocked.visionBoardsTotal,4)
    assert.equal(blocked.visionBoardsFailed,1)
    assert.equal(blocked.modelDescription,undefined)
    assert.equal(blocked.bvid,undefined)
    const shown=describe(latest)
    assert.match(shown.result,/分镜完成 3\/4/)
    assert.equal(shown.success,false)
  }finally{rmSync(home,{recursive:true,force:true})}
})

test('offline Ollama failure is explicit at actual visual start, not parent time or later unrelated failure',()=>{
 const run={at:100,state:'finished',steps:[event('action-start',{action:'inspect_exploration'},101),event('action-result',{action:'inspect_exploration',result:'verified-metadata'},102),event('action-start',{action:'observe_video'},120),event('blocked',{action:'observe_video',code:'visual-read-unverified',visualStatus:'vision_incomplete',visionFailureCode:'ollama_service_offline',visionBoardsTotal:2,visionBoardsFailed:2},132),event('action-start',{action:'inspect_video_discussion'},135),event('blocked',{code:'account-changed'},140)]}
 const r=describe(run);assert.equal(r.at,120);assert.equal(r.success,false);assert.equal(r.settled,true);assert.match(r.result,/Ollama 未启动.*分镜完成 0\/2/);assert.doesNotMatch(r.result,/账号已切换/)
})

test('social visual execution receipt explicitly distinguishes speech-only, fresh, cached and failed attempts',()=>{
 const run=(result,code,extra={})=>({at:100,state:'finished',steps:[event('action-start',{action:'observe_video'},120),event('execution-result',{action:'observe_video',result,code,...extra},140)]})
 const speech=describe(run('speech-only','shared-video-speech-read',{visualStatus:'vision_incomplete',visionFailureCode:'vision_board_time_mismatch',visionBoardsTotal:2,visionBoardsFailed:1}))
 assert.equal(speech.success,false);assert.equal(speech.settled,true);assert.match(speech.result,/分镜时间码不匹配.*分镜完成 1\/2.*仅取得字幕或转写/)
 assert.match(describe(run('speech-only','shared-video-speech-read')).result,/仅取得字幕或转写/)
 assert.equal(describe(run('verified','shared-video-visual-observed')).success,true)
 assert.match(describe(run('verified','shared-video-cached-observation')).result,/复用已有观察/)
 assert.equal(describe(run('failed','shared-video-visual-observed')).success,false)
 assert.equal(describe(run('verified','shared-video-no-evidence')).success,false)
 assert.equal(describe(run('verified','unrelated')).success,false)
})

test('local grid mismatch after a verified window retains exact last failure and anonymized counts',()=>{
 const home=mkdtempSync(join(tmpdir(),'vision-focus-attempt-'))
 try{
   const journal=createLifeDecisionTrace({dataDir:home,getAccountTag:()=> 'a'.repeat(16)})
   const row=journal.begin({mode:'active'})
   row.step('action-start',{action:'focus_video'})
   row.step('action-result',{action:'focus_video',result:'focused-visual-read-verified'})
   row.step('action-start',{action:'focus_video'})
   row.step('blocked',{action:'focus_video',code:'focus-evidence-unverified',visualStatus:'vision_incomplete',visionFailureCode:'vision_board_grid_mismatch',visionBoardsTotal:1,visionBoardsFailed:1,modelDescription:'PRIVATE MODEL TEXT'})
   row.finish({state:'finished',result:'verified-search-results'})
   const latest=journal.list().runs[0],r=describe(latest)
   assert.equal(r.success,false);assert.match(r.result,/分镜格号缺失或错误.*分镜完成 0\/1/)
   assert.equal(latest.steps.filter(s=>s.type==='action-result'&&s.action==='focus_video').length,1)
   assert.doesNotMatch(JSON.stringify(latest),/PRIVATE MODEL TEXT/)
 }finally{rmSync(home,{recursive:true,force:true})}
})


test('dev126 original answers stay outside trace, scoped to exact failed attempt and expire',async()=>{
 const {pruneRuntimeLogs}=await import('../lib/runtime-log-retention.mjs');const {existsSync,readdirSync}=await import('node:fs');
 const home=mkdtempSync(join(tmpdir(),'vision-raw-'));let account='a'.repeat(16),now=Date.now();
 try{
  const journal=createLifeDecisionTrace({dataDir:home,getAccountTag:()=>account,now:()=>now});const row=journal.begin({mode:'active'});
  const text='R1C1：<script>raw original</script>\nR9C9：不正确格号';const ref=row.recordVisualRaw({attempts:[{path:'single',boardIndices:[2],text,truncated:false,modelReceipt:{doneReason:'length',outputTokens:6144,predictBudget:6144,privateText:'must not persist'}}]});assert.ok(ref);
  assert.equal(journal.getVisualRaw(row.id,ref).ok,false,'no linked failure yet');
  row.step('action-start',{action:'observe_video'});row.step('blocked',{visualStatus:'vision_incomplete',visualDiagnosticRef:ref});
  assert.equal(journal.getVisualRaw(row.id,ref).attempts[0].text,text);assert.deepEqual(journal.getVisualRaw(row.id,ref).attempts[0].modelReceipt,{doneReason:'length',outputTokens:6144,predictBudget:6144});assert.doesNotMatch(JSON.stringify(journal.getVisualRaw(row.id,ref)),/must not persist/);assert.doesNotMatch(JSON.stringify(journal.list()),/raw original/);
  assert.equal(describe(journal.list().runs[0]).diagnosticRef,ref);assert.equal(journal.getVisualRaw(row.id,'../x').ok,false);
  account='b'.repeat(16);assert.equal(journal.getVisualRaw(row.id,ref).ok,false);assert.equal(row.recordVisualRaw({attempts:[{path:'single',boardIndices:[1],text}]}),null);
  account='a'.repeat(16);now+=8*86400000;assert.equal(journal.getVisualRaw(row.id,ref).ok,false);assert.equal(pruneRuntimeLogs(home,{now}).failed,0);
  const base=join(home,'vision-attempt-diagnostics'),dir=join(base,readdirSync(base)[0]);assert.equal(readdirSync(dir).length,0);assert.ok(existsSync(base));
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('局部补看跨过 96 步仍显示逐格失败，续记不重复详情，不串联断档前后回执',t=>{
 const home=mkdtempSync(join(tmpdir(),'focus-tail-'))
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 const journal=createLifeDecisionTrace({dataDir:home,getAccountTag:()=> 'a'.repeat(16)})
 const row=journal.begin({mode:'active'})
 for(let i=0;i<95;i++)row.step('model-input',{inputChars:80})
 row.step('action-start',{action:'focus_video'})
 row.step('blocked',{action:'focus_video',code:'focus-evidence-unverified',visualStatus:'vision_incomplete',
   visionFailureCode:'vision_board_time_mismatch',visionBoardsTotal:2,visionBoardsFailed:1,body:'PRIVATE'})
 row.step('action-result',{action:'focus_video',result:'focus-evidence-unverified'})
 row.finish({state:'finished'})
 const run=journal.list().runs[0]
 assert.equal(run.steps.length,96)
 assert.equal(describe.steps(run).length,99)
 assert.match(describe(run).result,/分镜完成 1\/2/)
 assert.doesNotMatch(JSON.stringify(run),/PRIVATE/)
 run.thoughtFlow.incomplete=true
 assert.doesNotMatch(describe(run).result,/分镜完成/)
})
