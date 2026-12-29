import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, rmSync, writeFileSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'
import {createFirstStart} from '../lib/first-start.mjs'

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')

test('旧版已完成安装无需重复引导，可选查看快速设置，旧凭据与业务解锁不变',t=>{
  const dir=mkdtempSync(join(tmpdir(),'bili-281-upgrade-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const cred=join(dir,'bili_credential.json')
  writeFileSync(cred,'existing-user-credential')
  const digest=createHash('sha256').update('existing-user-credential').digest('hex')
  const stateFile=join(dir,'first-start-v1.json')
  const former={version:1,completed:true,welcomeSeen:true,quickSetupSeenRevision:4,
    biliCredentialHash:digest,skipped:['main-session'],otherLegacyState:'preserve'}
  writeFileSync(stateFile,JSON.stringify(former))
  const gate=createFirstStart({stateDir:dir,credentialPath:cred,hostVerification:()=>({available:true,verified:true})})
  assert.equal(gate.status().quickSetupRevision,5)
  assert.equal(gate.status().quickSetupSeen,false)
  assert.equal(gate.status().completed,true)
  assert.equal(gate.status().guideRequired,false)
  assert.equal(gate.isReady(),true,'新版介绍不应暂停正常运行的后台 Life')
  assert.equal(gate.status().biliVerified,true)
  gate.acknowledgeQuickSetup()
  assert.equal(gate.status().quickSetupSeen,true)
  assert.equal(gate.isReady(),true)
  assert.equal(readFileSync(cred,'utf8'),'existing-user-credential')
  const updated=JSON.parse(readFileSync(stateFile,'utf8'))
  assert.equal(updated.otherLegacyState,'preserve')
  assert.deepEqual(updated.skipped,['main-session'])
  assert.equal(updated.quickSetupSeenRevision,5)
})

test('首次配置页包含独立视觉模型流程，默认不启用、不自动安装，且复用现有模型页',()=>{
  const page=read('lib/management-console.html')
  const js=read('lib/management-console.js')
  const server=read('index.js')
  assert.match(page,/id="fs-vision-guide"/)
  assert.match(page,/id="fs-vision-state"/)
  assert.match(page,/id="models-vision-mode"/)
  assert.match(page,/自动修复视觉运行环境/)
  assert.match(page,/人工认可/)
  assert.match(page,/id="fs-wizard-video"/);assert.match(js,/moveWizardControl\(\$\('models-vision-shell'\)\)/)
  assert.match(js,/if\(!await confirmAction\(\{title:document\.documentElement\?\.dataset\?\.dshmLocalManagement==='1'\?'验证宿主视频解码？':'安装 FFmpeg？'/)
  assert.match(js,/confirmLabel:document\.documentElement\?\.dataset\?\.dshmLocalManagement==='1'\?'确认核验':'确认安装 FFmpeg'/)
  assert.match(js,/renderFirstStartVision/)
  assert.match(js,/const needsSetup=\(state\.welcomeCompleted\?\?state\.completed\)!==true/)
  assert.match(server,/visionEnabled: z\.boolean\(\)\.default\(false\)/)
  assert.doesNotMatch(js,/\/onboarding\/vision\/autoenable/)
})

test('旧用户升级但未确认新版引导时保持后台工作；只在管理页显示提醒',()=>{
  const js=read('lib/management-console.js')
  const firstStart=read('lib/first-start.mjs')
  assert.match(firstStart,/isReady:\(\)=>status\(\)\.runtimeReady/)
  assert.match(js,/notice\.hidden=state\?\.ok!==true\|\|!\(needsReview\|\|needsRepair\|\|needsWelcome\|\|firstGuidePending\)/)
  assert.match(js,/现有后台 Life 不会因此暂停/)
})

test('npm 安装包包含 2.8.1 升级指南、发布审计说明与检查单',()=>{
  const manifest=JSON.parse(read('package.json'))
  for(const path of ['docs/architecture','docs/release/README.md',
    'docs/release/2.8.1-user-upgrade-guide.md',
    'docs/release/2.8.1-release-checklist.md',
    'docs/release/RELEASE_NOTES_v2.8.1.md']){
    assert.ok(manifest.files.includes(path),`安装包遗漏 ${path}`)
  }
  assert.match(manifest.version,/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:dev|rc)\.[1-9]\d*)?$/,'版本遵循稳定版或开发候选格式')
})


test('2.8.1 快速设置入口定位 02B 且新版视觉卡片突出；模型开关位于标题和折叠外',()=>{
  const page=read('lib/management-console.html')
  const js=read('lib/management-console.js')
  assert.match(page,/href="#fs-vision-guide" data-fs-step="preferences"/)
  assert.match(page,/id="fs-vision-guide"/)
  assert.match(page,/fs-new-281-badge/)
  assert.match(page,/绿色|#47a782/)
  const vision=page.indexOf('id="models-vision-settings"')
  const content=page.indexOf('class="model-task-body" id="models-vision-settings-body"',vision)
  const toggle=page.indexOf('id="models-vision-enabled"',vision)
  assert.ok(vision>0&&content>vision&&toggle>content,'视频权限开关必须位于可展开的模型配置内，不能压在折叠标题上')
  assert.match(js,/visionSection\.dataset\.videoObservationEnabled/)
  assert.match(js,/if\(element\?\.tagName==='DETAILS'\)element\.open=true/)
  assert.match(js,/event\.preventDefault\(\)/)
  assert.match(js,/management-jump-cue/)
  assert.match(js,/revealTarget\(target\)/)
  assert.match(page,/prefers-reduced-motion:reduce/)
  assert.match(read('docs/近期版本新功能.md'),/2\.8\.2 重点优化/)
  assert.match(read('docs\/release\/RELEASE_NOTES_v2.8.1.md'),/2\.8\.1/)
})

test('顶部提示栏按三种真实用户状态展示正确动作，不让新版确认替代首次校验',()=>{
  const html=read('lib/management-console.html')
  const js=read('lib/management-console.js')
  assert.equal((html.match(/id="fs-quick-ack"/g)||[]).length,1)
  assert.equal((html.match(/id="fs-complete"/g)||[]).length,1)
  const global=html.slice(html.indexOf('<aside id="fs-warning"'),html.indexOf('<section id="panel-firststart"'))
  assert.match(global,/id="fs-warning-open"/)
  assert.match(global,/id="fs-quick-ack"/)
  assert.match(global,/id="fs-complete"/)
  const inside=html.slice(html.indexOf('<section id="panel-firststart"'),html.indexOf('<section id="panel-models"'))
  assert.doesNotMatch(inside,/id="fs-quick-ack"|id="fs-complete"|id="fs-complete-skip"/)
  assert.match(inside,/id="fs-required-overview"/)
  assert.doesNotMatch(js,/已完成 '\+Object\.values\(progress\)/)
  assert.match(js,/const current=await request\('\/onboarding\/status'\)/)
  assert.match(js,/await request\('\/onboarding\/complete',\{skipped:\[\.\.\.skipFirstStart\]\}\)/)
  assert.doesNotMatch(html,/fs-initial-social|启用新安装推荐社交能力/)
  assert.doesNotMatch(js,/fs-initial-social|initialSocialOffer|ENABLE_INITIAL_RECOMMENDATIONS/)

  // Exercise the real production render function with a minimal DOM double.
  // No independent duplicate UI policy is reimplemented inside the test.
  const begin=js.indexOf('  // UI-only dependency observation.')
  const end=js.indexOf('  // All dependency *installation*',begin)
  assert.ok(begin>=0&&end>begin)
  const nodes=new Map()
  const element=id=>{
    if(!nodes.has(id))nodes.set(id,{id,hidden:false,disabled:false,dataset:{},textContent:'',className:'',title:'',attributes:{},style:{},classList:{add(){},remove(){}},addEventListener(){},replaceChildren(){},removeAttribute(){},removeAttribute(name){delete this.attributes[name]},
      setAttribute(name,value){this.attributes[name]=String(value)},appendChild(child){child.parentElement=this},after(child){child.parentElement=null},before(child){child.parentElement=null}})
    return nodes.get(id)
  }
  let panoramaClears=0
  const context={
    resetPlanView(){},clearCognition(){},lifePanorama:{clear(){panoramaClears++}},clearLifeAttention(){},lifeInnerRead:0,renderLifeThoughtFlow(rows){assert.equal(rows.length,0)},renderLifeInnerThoughts(){},renderLifeInnerReceipt(){},renderLifeOwnerIntent(){},renderLifeChoiceCoverage(){},
    syncFavoriteNav:()=>{},syncSharedLifeBanner:()=>{},moodReadEpoch:0,applyMoodTheme(s){assert.equal(s,null)},onboarding:null,quickOptions:null,localEmbeddingEnabled:false,mobileViewOnly:false,firstNavigation:true,active:'firststart',tabNames:['firststart','models','home','life','social','life-agent','plans','backup'],
    guidePreview:false,settingDrafts:new Set(),$:element,document:{documentElement:element('html'),querySelector:selector=>element(selector)}
  }
  const policy=js.slice(js.indexOf('  const capabilityKeys='),js.indexOf('  const skipFirstStart='));
  const production=js.slice(begin,end).replace(/const mountWizardPage=stage=>\{[\s\S]*?\r?\n  \};\r?\n  const renderSetupGuide=/,'const mountWizardPage=stage=>{wizardMounted=stage};\n  const renderSetupGuide=');
  const mobilePolicy=js.match(/^  const mobileLocal=.*$/m)?.[0];
  assert.ok(mobilePolicy);
  const identity=js.slice(js.indexOf('  const skillLearningIdentity='),js.indexOf('  const resetPlanView='))
  const render=runInNewContext(mobilePolicy+'\n'+policy+identity+production+'\n({renderFirstStart,getStep:()=>wizardMounted,advance:()=>wizardAdvance(),setDefaultDone:()=>{wizardDefaultDone=true;renderSetupGuide(onboarding)},setRuntimeReady:value=>{setupMainReady=value;renderSetupGuide(onboarding)},setQuickOptions:value=>{quickOptions=value;renderSetupGuide(onboarding)},setStep:value=>{rememberWizard(value);renderSetupGuide(onboarding)},setEmbeddingPreparing:value=>{embeddingPreparing=value;renderSetupGuide(onboarding)}})',context)
  const show=state=>{render.renderFirstStart(state);return element('fs-warning')}
  const old={ok:true,welcomeCompleted:true,completed:true,requiredReady:true,quickSetupSeen:false,
    biliVerified:true,headlessVerified:true,hasCredential:true,missing:[],skipped:[],localMemoryReady:true,capabilities:{ok:true,available:true,active:{platform:true,autonomous:true,persona:true,automaticMemory:true,bridge:true},requested:{platform:true,autonomous:true,persona:true,automaticMemory:true,bridge:true},revision:0,restartRequired:false}}
  let banner=show(old)
  assert.equal(banner.hidden,false)
  assert.equal(banner.dataset.kind,'update')
  assert.equal(element('fs-quick-ack').hidden,false)
  assert.equal(element('fs-complete').hidden,true)
  assert.equal(element('fs-warning-open').dataset.openAnchor,'fs-vision-guide')
  assert.equal(element('[data-tab="life"]').hidden,false,'仅新版引导未确认，不得暂停老用户 Life')
  assert.match(element('fs-warning-text').textContent,/后台 Life 不会因此暂停/)
  banner=show({...old,quickSetupSeen:true})
  assert.equal(banner.hidden,true,'老用户确认后只需关闭通知')

  const fresh={ok:true,welcomeCompleted:false,completed:false,requiredReady:false,quickSetupSeen:false,
    biliVerified:false,headlessVerified:false,hasCredential:false,missing:['B站登录验证','Headless 模型同步与验证'],skipped:[],localMemoryReady:true,capabilities:old.capabilities}
  banner=show(fresh)
  assert.equal(banner.dataset.kind,'setup')
  assert.equal(render.getStep(),'runtime')
  render.setRuntimeReady(true)
  assert.equal(render.getStep(),'account')
  assert.equal(element('fs-guide-runtime').dataset.state,'done')
  assert.equal(element('fs-quick-ack').hidden,true)
  assert.equal(element('fs-complete').hidden,false)
  assert.equal(element('fs-complete').disabled,false)
  assert.equal(element('fs-warning-open').dataset.openAnchor,'fs-bili-state')
  assert.equal(element('[data-tab="life"]').hidden,false)
  show({...fresh,biliVerified:true,missing:['Headless 模型同步与验证']})
  assert.equal(element('fs-warning-open').dataset.openAnchor,'fs-headless-state')
  assert.equal(render.getStep(),'model')
  show({...fresh,requiredReady:true,biliVerified:true,headlessVerified:true,missing:[]})
  assert.equal(render.getStep(),'model','验证后保留同步与默认模型的同一实际面板')
  assert.equal(element('fs-wizard-step').textContent,'基础配置')
  render.setDefaultDone()
  assert.equal(render.getStep(),'model','真实保存并完成服务端准入前不进入后续步骤')
  assert.equal(element('fs-wizard-continue').hidden,true)
  assert.equal(element('fs-guide-count').textContent,'3 / 3 必要项就绪')
  const afterCore={...fresh,welcomeCompleted:true,completed:true,guideRequired:true,requiredReady:true,biliVerified:true,headlessVerified:true,missing:[]};
  render.setStep('session');show(afterCore);assert.equal(render.getStep(),'session');assert.equal(element('fs-wizard-back').hidden,false);
  render.setStep('model');show(afterCore);assert.equal(render.getStep(),'model');assert.equal(element('fs-wizard-back').hidden,false);
  render.setStep('account');show(afterCore);assert.equal(render.getStep(),'account');assert.equal(element('fs-wizard-continue').hidden,false);
  render.setStep('runtime');show(afterCore);assert.equal(render.getStep(),'runtime');assert.equal(element('fs-wizard-back').hidden,true);
  render.setStep('session');show(afterCore);render.advance();assert.equal(render.getStep(),'embedding','no separate native receive setup');render.setStep('receive');show(afterCore);assert.equal(render.getStep(),'embedding','old saved receive step resumes at embedding');
  render.setStep('embedding');show(afterCore);assert.equal(render.getStep(),'embedding');assert.equal(element('fs-wizard-skip').hidden,true);assert.equal(element('fs-wizard-continue').disabled,true);
  render.setEmbeddingPreparing(true);assert.equal(element('fs-wizard-continue').disabled,false,'允许真实后台准备期间继续');render.setEmbeddingPreparing(false);assert.equal(element('fs-wizard-continue').disabled,true,'安装停止或失败不能冒充就绪');
  context.localEmbeddingEnabled=true;show(afterCore);assert.equal(element('fs-wizard-continue').disabled,false);assert.equal(element('fs-wizard-skip').hidden,true);
  render.setStep('');show({...fresh,requiredReady:true,biliVerified:true,headlessVerified:true,missing:[]});
  show({...fresh,requiredReady:false,biliVerified:true,headlessVerified:true})
  assert.equal(render.getStep(),'model')
  assert.equal(element('fs-wizard-continue').hidden,true,'展示检查不能绕过服务端总准入')
  render.setRuntimeReady(null)
  assert.equal(render.getStep(),'runtime','依赖状态失效不能继续显示已就绪')
  render.setRuntimeReady(true)
  banner=show({...old,completed:false,requiredReady:false,quickSetupSeen:true,headlessVerified:false,missing:['Headless 模型同步与验证']})
  assert.equal(banner.dataset.kind,'repair')
  assert.equal(element('fs-complete').hidden,true)
  assert.equal(element('fs-quick-ack').hidden,true)
  assert.equal(element('[data-tab="life"]').hidden,false,'独立记忆不受模型验证失效影响')
  const local={...fresh,localMemoryReady:true,capabilities:{ok:true,available:true,active:{platform:false,autonomous:false,persona:false,automaticMemory:false,bridge:false},requested:{platform:false,autonomous:false,persona:false,automaticMemory:false,bridge:false},revision:1,restartRequired:false}}
  const beforeScopeLoss=panoramaClears
  show({...old,capabilities:local.capabilities})
  assert.ok(panoramaClears>beforeScopeLoss,'关闭平台生活能力时必须清除全景投影')
  assert.equal(element('management-shell').dataset.platform,'off')
  for(const tab of ['social','life-agent','plans','backup'])assert.equal(element(`[data-tab="${tab}"]`).hidden,true)
  for(const tab of ['home','models','life','firststart'])assert.equal(element(`[data-tab="${tab}"]`).hidden,false)
  assert.equal(element('life-system-health').hidden,true)
  show(local)
  assert.equal(element('fs-guided-setup').hidden,true)
  assert.equal(element('fs-cap-platform').checked,false)
  assert.equal(element('fs-cap-autonomous').checked,false)
  assert.equal(element('fs-integration-current').dataset.state,'active')
  assert.equal(element('fs-integration-save').disabled,true)
  element('fs-platform-setup').open=true
  show(local)
  assert.equal(element('fs-platform-setup').open,true)
  element('fs-cap-platform').checked=true
  show(local)
  assert.equal(element('fs-cap-platform').checked,true,'相同代际保留草稿')
  assert.equal(element('fs-integration-save').disabled,false)
  assert.match(element('fs-integration-state').textContent,/尚未保存/)
  assert.match(element('fs-integration-current').textContent,/当前配置已生效/)
  assert.equal(element('core-quick-links').hidden,false)
  assert.equal(element('fs-complete').hidden,true)
  assert.match(element('fs-summary').textContent,/鱼鱼的记忆/)
  show({...fresh,localMemoryReady:false,capabilities:{...old.capabilities,available:false,requested:local.capabilities.active,restartRequired:true}})
  assert.equal(element('fs-integration-save').disabled,true)
  assert.equal(element('core-quick-links').hidden,true)
  assert.match(element('fs-integration-state').textContent,/退出 DSH/)
  assert.equal(element('fs-cap-platform').disabled,true)
  assert.equal(element('fs-cap-autonomous').disabled,true)
  assert.equal(element('fs-integration-current').dataset.state,'pending')
  assert.equal(element('management-shell').dataset.platform,'checking')
  for(const tab of ['home','models','life','backup','life-agent','social'])assert.equal(element(`[data-tab="${tab}"]`).hidden,true)
  show({...fresh,capabilities:{ok:false}})
  assert.equal(element('fs-integration-current').dataset.state,'error')
  assert.equal(element('fs-integration-save').disabled,true)
  context.mobileViewOnly=true
  show(local)
  assert.equal(element('fs-cap-platform').disabled,true)
  assert.equal(element('fs-integration-save').disabled,true)
  show(fresh)
  assert.equal(element('fs-complete').disabled,true,'手机端只读不可获得写入权限')
})


test('新用户完成按钮先实时读取必需项，缺失时定位且不发送完成请求',async()=>{
  const js=read('lib/management-console.js')
  const begin=js.indexOf('  const completeFirstStart=async()=>{')
  const end=js.indexOf("  $('fs-complete').addEventListener",begin)
  assert.ok(begin>=0&&end>begin)
  const create=(status)=>{
    const calls=[],jumps=[]
    const context={
      skipFirstStart:new Set(['main-session']),active:'home',
      request:async(path,body)=>{
        calls.push([path,body]);
        if(path==='/onboarding/status')return status
        if(path==='/onboarding/complete')return {ok:true}
        throw Error('unexpected request: '+path)
      },
      renderFirstStart:()=>{},
      switchTab:async tab=>{jumps.push('tab:'+tab);context.active=tab},
      $:id=>({id}),
      revealTarget:node=>jumps.push('anchor:'+node.id),
      launchWizard:()=>jumps.push('wizard'),
      loadFirstStart:async()=>status,
      message:value=>jumps.push('message:'+value)
    }
    return {fn:runInNewContext(js.slice(begin,end)+'\ncompleteFirstStart',context),calls,jumps}
  }
  const missing=create({ok:true,welcomeCompleted:false,completed:false,requiredReady:false,biliVerified:false,
    missing:['B站登录验证','Headless 模型同步与验证']})
  await assert.rejects(missing.fn(),/B站登录验证.*Headless.*不能跳过/)
  assert.deepEqual(missing.calls.map(x=>x[0]),['/onboarding/status'])
  assert.deepEqual(missing.jumps,['tab:firststart','anchor:fs-bili-state'])
  const headless=create({ok:true,welcomeCompleted:false,completed:false,requiredReady:false,biliVerified:true,
    missing:['Headless 模型同步与验证']})
  await assert.rejects(headless.fn(),/Headless/)
  assert.deepEqual(headless.jumps,['tab:firststart','anchor:fs-headless-state'])
  const ready=create({ok:true,welcomeCompleted:false,completed:false,requiredReady:true,biliVerified:true,
    missing:[]})
  await ready.fn()
  assert.deepEqual(ready.calls.map(x=>x[0]),['/onboarding/status'])
  assert.deepEqual(ready.jumps,['tab:firststart','wizard'])
  const past=create({ok:true,welcomeCompleted:true,completed:true,requiredReady:true})
  await assert.rejects(past.fn(),/已完成首次配置/)
  assert.deepEqual(past.calls.map(x=>x[0]),['/onboarding/status'])
})


test('2.8.3 不展示其他人设记忆基座教程；原 Session 挂载状态及移动端保护保留',()=>{
  const html=read('lib/management-console.html'),js=read('lib/management-console.js'),doc=read('docs/SESSION_INTEGRATION.md'),readme=read('README.md');
  assert.doesNotMatch(html,/fs-foundation-guide-copy|fs-foundation-guide-text|作为长期记忆基座/);
  assert.doesNotMatch(js,/fs-foundation-guide-copy|fs-foundation-guide-text/);
  assert.doesNotMatch(readme,/SESSION_INTEGRATION\.md|主人分享的视频延期观察后|这里的心情、人格、意愿和生活经历|快速设置独立管理 B站/);
  assert.match(doc,/延期至 2\.9 以后/);
  for(const name of ['dafeiyu_remember','dafeiyu_memory_recall','dafeiyu_life_recall'])assert.ok(doc.includes(name)&&read('lib/long-term-memory.mjs').includes("name:'"+name+"'"));
  assert.match(html,/id="fs-foundation-mount-state"/);assert.match(html,/id="main-session-save"/);
  assert.match(js,/mobileReadOnlySelector=.*#fs-foundation-status-refresh/);
  assert.match(js,/const refreshSessionMount=async/);assert.match(js,/request\('\/main-session\/memory\?limit=1',undefined, \{pageScope\}\)/);
})


test('最新完整引导使用独立版本凭据：旧查看或基础完成不解除新版管理中心引导',t=>{
 const dir=mkdtempSync(join(tmpdir(),'bili-guide-6-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const cred=join(dir,'bili_credential.json');writeFileSync(cred,'fixture')
 const f=()=>createFirstStart({stateDir:dir,credentialPath:cred,newInstall:true,hostVerification:()=>({available:true,verified:true})})
 let gate=f();assert.equal(gate.status().guideRequired,true);gate.verifyBili();gate.complete([]);gate.acknowledgeQuickSetup()
 gate=f();assert.equal(gate.status().guideRequired,true);assert.equal(gate.isReady(),false)
 assert.throws(()=>gate.finishGuide({revision:5,confirm:'FINISH_GUIDE'}),/明确/)
 assert.throws(()=>gate.finishGuide({revision:6}),/明确/)
 assert.throws(()=>gate.finishGuide({revision:6,confirm:'FINISH_GUIDE'}),/语义回忆/);assert.equal(f().status().guideRequired,true)
 gate.finishGuide({revision:6,confirm:'FINISH_GUIDE'},{semanticReady:true});assert.equal(f().status().guideRequired,false);assert.equal(f().isReady(),true)
 const local=join(dir,'local');const l=createFirstStart({stateDir:local,credentialPath:join(local,'none'),newInstall:true,hostVerification:()=>({available:true,verified:false})})
 assert.throws(()=>l.finishGuide({revision:6,confirm:'FINISH_GUIDE'}),/核验/)
 assert.throws(()=>l.finishGuide({revision:6,confirm:'FINISH_GUIDE'},{platform:false}),/语义回忆/)
 l.finishGuide({revision:6,confirm:'FINISH_GUIDE'},{platform:false,semanticReady:true});assert.equal(l.status().guideRequired,false);assert.equal(l.isReady(),false)
})


test('dev.33 教程复用实时生活形象，导航最多两处/页、支持退出，且无配置或授权请求',()=>{
 const html=read('lib/management-console.html'),js=read('lib/management-console.js');
 const hero=html.match(/<div id="shared-life-banner"[^\r\n]+/)[0];
 const card=html.slice(html.indexOf('id="setup-tour"'),html.indexOf('id="setup-tour"')+1400);
 assert.match(hero,/src="\/api\/bili-duty\/life-character\.png"/);assert.match(card,/src="\/api\/bili-duty\/life-character\.png"/);
 const code=js.slice(js.indexOf('  const setupTourStops='),js.indexOf('  const selectedCapabilities='));
 const rows=runInNewContext(code.slice(0,code.indexOf('  const clearSetupTourTarget='))+'\nsetupTourStops');
 assert.equal(rows.length,10);assert.ok(rows.some(([,id])=>id==='fs-owner-uid-section'));assert.ok(rows.some(([,id])=>id==='skill-learning-panel'));assert.ok(rows.some(([,id])=>id==='cognition-guide-head'));const counts=new Map();for(const [tab,id] of rows){counts.set(tab,(counts.get(tab)||0)+1);assert.ok(html.includes('id="'+id+'"'))};assert.ok([...counts.values()].every(n=>n<=2));assert.deepEqual([...counts.keys()],['life-agent','plans','skills','meme','life','models','firststart']);
 assert.doesNotMatch(code,/request\(|fetch\(|persistCfg/);assert.match(code,/event.key==='Escape'/);assert.match(code,/setup-tour-replay/);assert.match(code,/switchTab\(tab,setupTourNavigation\)/);assert.match(js,/if\(setupTourIndex>=0&&authority!==setupTourNavigation\)return/);assert.match(code,/management-shell'\)\.inert=true/);assert.match(code,/management-shell'\)\.inert=false/);assert.match(code,/setupTourEpoch\+\+;setupTourIndex=-1/);assert.match(code,/setupTourDemo\?\.remove\(\)/);assert.match(html,/id="fs-wizard-launch"[^>]*>打开逐步配置引导<\/button><button id="setup-tour-replay"[^>]*>重新看教程/);for(const kind of ['action','neural','health'])assert.match(html,new RegExp('data-setup-tour-demo="'+kind+'"'));assert.match(card,/跳过教程/);assert.match(html,/128 \/ 16,000/);assert.match(html,/\.setup-demo-meter span\{display:block;width:0\.8%/);
})


test('dev.33 首次保存默认模型启用 AI 检索；老用户和已有专用路线保留',()=>{
 const js=read('lib/management-console.js');const begin=js.indexOf('  const initialMemoryModelDefaults='),end=js.indexOf('  const wizardInlineButton=',begin);
 assert.ok(begin>=0&&end>begin);const defaults=runInNewContext(js.slice(begin,end)+'\ninitialMemoryModelDefaults');
 const plain=x=>JSON.parse(JSON.stringify(x));const fresh={lifeSetupPending:true,welcomeCompleted:false};
 assert.deepEqual(plain(defaults(fresh,{},'p','m')),{mainSessionMemorySemanticEnabled:true,mainSessionMemoryModelProvider:'p',mainSessionMemoryModelId:'m'});
 for(const state of [{lifeSetupPending:false,welcomeCompleted:false},{lifeSetupPending:true,welcomeCompleted:true},{}])assert.deepEqual(plain(defaults(state,{mainSessionMemorySemanticEnabled:false},'p','m')),{});
 assert.deepEqual(plain(defaults(fresh,{mainSessionMemoryModelProvider:'existing',mainSessionMemoryModelId:'other'},'p','m')),{});
 assert.match(js,/Object.assign\(payload,initialMemoryModelDefaults\(onboarding,current,provider,model\)\)/);
})


test('首次模型引导使用原生宿主验证和保存，不恢复退役的 Headless 同步',()=>{
 const js=read('lib/management-console.js'),html=read('lib/management-console.html');
 const mount=js.slice(js.indexOf('  const mountWizardPage=stage=>{'),js.indexOf('  const renderSetupGuide='));
 const model=mount.slice(mount.indexOf("    if(stage==='model'){"),mount.indexOf("    if(stage==='session'){"));
 assert.match(model,/moveWizardControl\(\$\('wizard-default-model-panel'\)\)/);
 assert.match(model,/fs-wizard-headless-status/);
 assert.match(model,/const panel=\$\('headless-model-sync-panel'\);moveWizardControl\(panel\)/);
 assert.doesNotMatch(model,/moveWizardControl\(reflection\)/);
 assert.doesNotMatch(model,/request\('\/headless-model\/preview'/);
 assert.doesNotMatch(model,/request\('\/headless-model\/sync'/);
 assert.match(model,/hostModelAvailable!==true/);assert.match(model,/wizardModelVerified\(provider,model,reasoningEffort\)/);
 assert.match(model,/request\('\/headless-model\/verify'/);
 assert.match(model,/未取得所选模型的有效验证回执/);
 assert.match(model,/请选择当前已通过文字连接验证的默认模型/);
 assert.match(model,/saved.localVerified!==true/);
 assert.match(model,/模型回读不一致/);
 assert.match(model,/state.requiredReady!==true\|\|setupMainReady!==true/);
 assert.match(model,/request\('\/onboarding\/complete'/);
 assert.match(model,/rememberWizard\('session'\)/);
 const status=js.slice(js.indexOf('  const wizardModelVerified='),js.indexOf('  const syncWizardReflectionDefault='));
 assert.match(status,/verifiedModels\?\.includes\(model\)/);
 assert.match(status,/hostVerifiedRoutes\.some/);
 assert.match(status,/normalizedHostEffort\(effort\)/);
 assert.match(status,/const ready=wizardModelVerified\(p,m\)/);
 assert.match(status,/button.hidden=!ready/);
 assert.match(status,/button.disabled=mobileViewOnly\|\|!ready/);
 assert.match(html,/wizard-headless-status\[data-state="verified"\]/);
 assert.match(html,/fs-guide-next-title:focus-visible/);
})

test('updated tutorial selects only current local or platform thought page, honors unavailable skills',()=>{
 const js=read('lib/management-console.js');
 const code=js.slice(js.indexOf('  const setupTourStops='),js.indexOf('  const clearSetupTourTarget='));
 const context={onboarding:{},tabAvailable:tab=>tab!=='skills',localPlansAvailable:()=>true,workspaceAnchorAvailable:element=>element?.id!=='fs-owner-uid-section',$:id=>({id})};
 const local=runInNewContext(code+'\nsetupTourStops.filter(setupTourStopAvailable).map(row=>row[1])',context);
 assert.ok(local.includes('local-life-plans'));assert.ok(!local.includes('life-plan-hub'));assert.ok(!local.includes('skill-learning-panel'));assert.ok(!local.includes('fs-owner-uid-section'));
 const platform=runInNewContext(code+'\nsetupTourStops.filter(setupTourStopAvailable).map(row=>row[1])',{...context,localPlansAvailable:()=>false,tabAvailable:()=>true,workspaceAnchorAvailable:()=>true});
 assert.ok(!platform.includes('local-life-plans'));assert.ok(platform.includes('life-plan-hub'));assert.ok(platform.includes('skill-learning-panel'));assert.ok(platform.includes('cognition-guide-head'));
})

// Execute the production tour itself with controllable page reads and layout.
// No model, platform, timers for fake network completion, or real user data.
function tourFixture({pocket=false,drawer=false,local=false,reduced=true,holdTitle=false,readonly=false,draft=false}={}){
 const js=read('lib/management-console.js'),code=js.slice(js.indexOf('  const setupTourStops='),js.indexOf('  const selectedCapabilities='));
 const events=[],elements=new Map(),pending=[],observers=[],windowHandlers=new Map();
 let frameId=0,time=0;const frames=new Map();
 const win={scrollY:0,innerHeight:800,matchMedia:()=>({matches:reduced}),scrollTo({top}){this.scrollY=top;events.push(['scroll',top])},addEventListener(k,fn){windowHandlers.set(k,fn)},removeEventListener(k,fn){if(windowHandlers.get(k)===fn)windowHandlers.delete(k)}};
 const get=id=>{
  if(!elements.has(id)){
   const classes=new Set();
   const e={id,dataset:{},hidden:false,disabled:false,isConnected:true,top:1200,
    classList:{add(...names){for(const n of names){classes.add(n);events.push(['class',id,n])}},remove(...names){for(const n of names)classes.delete(n)},contains:n=>classes.has(n)},
    getClientRects:()=>[{}],getBoundingClientRect(){return {top:this.top-win.scrollY,bottom:this.top-win.scrollY+100}},
    closest(){return this},focus(){events.push(['focus',id]);doc.activeElement=this},scrollIntoView(){events.push(['title',id])},
    animate(){let finish;const finished=holdTitle?new Promise(r=>{finish=r}):Promise.resolve();events.push(['pulse',id]);return {finished,cancel(){finish?.()}}},
    addEventListener(){},remove(){this.isConnected=false}
   };elements.set(id,e);
  }return elements.get(id)
 };
 const doc={activeElement:get('original-focus'),documentElement:{scrollHeight:8000,hasAttribute:k=>pocket&&k==='data-pocket'},querySelector(selector){const tab=selector.match(/data-tab="([^"]+)"/)?.[1];return tab?get('nav-'+tab):null},querySelectorAll(selector){return [...elements.values()].filter(e=>selector.split(',').some(x=>x.startsWith('.')&&e.classList.contains(x.slice(1))))},addEventListener(){}};
 const nav={querySelector:selector=>doc.querySelector(selector),getBoundingClientRect:()=>({bottom:80})};
 const memorySubview={current:'recent'};
 const pocketController={revealMemory(target){
  events.push(['reveal',target.id]);
  if(target.id==='neural-memory-viewport')memorySubview.current='graph';
  if(target.id==='life-memory-health-panel')memorySubview.current='state';
 }};
 if(pocket)for(const [id,view] of [['neural-memory-viewport','graph'],['life-memory-health-panel','state']])
  get(id).getClientRects=()=>memorySubview.current===view?[{}]:[];
 const ctx={pocket:pocket?pocketController:null,document:doc,window:win,nav,drawerLayout:()=>drawer,drawerTrigger:get('drawer-trigger'),returnBar:null,AbortController,Promise,setTimeout,clearTimeout,
  requestAnimationFrame(fn){const id=++frameId;frames.set(id,setImmediate(()=>{frames.delete(id);fn(time+=280)}));return id},cancelAnimationFrame(id){clearImmediate(frames.get(id));frames.delete(id)},
  ResizeObserver:class{constructor(fn){this.fn=fn;this.disconnected=false;observers.push(this)}observe(){}disconnect(){this.disconnected=true}},
  $:get,active:'firststart',onboarding:{},setupTourIndex:-1,setupTourTarget:null,setupTourBusy:false,setupTourEpoch:0,setupTourDemo:null,setupTourPreviousFocus:null,setupTourMotion:null,setupTourSection:null,navExpanded:false,
  setupTourNavigation:Symbol(),mobileViewOnly:readonly,settingDrafts:new Map(draft?[['x',{}]]:[]),
  tabAvailable:t=>!local||!['life-agent'].includes(t),localPlansAvailable:()=>local,workspaceAnchorAvailable:()=>true,
  updateCompactNav(){events.push(['nav-expanded',ctx.navExpanded])},wizardIsActive:()=>false,loadRuntimeControls:async()=>{},
  switchTab(tab,authority){assert.equal(authority,ctx.setupTourNavigation);ctx.active=tab;const p=new Promise((resolve,reject)=>pending.push({tab,resolve,reject}));events.push(['navigate',tab]);return p}
 };
 const api=runInNewContext(code+'\n({startSetupTour,closeSetupTour,next:()=>{setupTourIndex++;return showSetupTour()}})',ctx);
 return {api,ctx,events,pending,observers,get,win,windowHandlers,memorySubview};
}

test('tour jumps and enables Next while old-owner and local first-user data are still pending',async()=>{
 for(const local of [false,true]){
  const f=tourFixture({local,reduced:local});const {api,ctx,events,pending,get,observers,win}=f;
  await api.startSetupTour();
  const first=local?'plans':'life-agent',anchor=local?'local-life-plans':'life-behavior-title';
  assert.equal(ctx.active,first);assert.equal(pending.length,1);assert.equal(pending[0].tab,first);
  assert.equal(get('setup-tour').dataset.phase,'arrived');assert.equal(get('setup-tour-next').disabled,false);
  assert.equal(get('management-shell').inert,true);
  assert.equal(get(anchor).classList.contains('setup-tour-highlight'),true);
  const title=events.findIndex(x=>x[0]==='title'&&x[1]==='nav-'+first),scroll=events.findIndex(x=>x[0]==='scroll');
  assert.ok(title>=0&&scroll>title,'point to the real top-level navigation first');
  assert.equal(events.some(x=>x[0]==='pulse'),!local);
  assert.equal(ctx.navExpanded,false);
  // A late layout change is corrected without waiting on data or disabling Next.
  const oldObserver=observers.at(-1);get(anchor).top+=400;
  oldObserver.fn();assert.equal(win.scrollY,1504);assert.equal(get('setup-tour-next').disabled,false);
  await api.next();assert.equal(ctx.active,local?'skills':'plans');assert.equal(pending.length,2);
  assert.equal(get('setup-tour-next').disabled,false);assert.equal(get(anchor).classList.contains('setup-tour-highlight'),false);assert.equal(oldObserver.disconnected,true);
  const position=win.scrollY;pending[0].reject(Error('old page read failed'));oldObserver.fn();await Promise.resolve();assert.equal(win.scrollY,position);assert.equal(get('setup-tour').dataset.phase,'arrived');
  const latest=observers.at(-1);f.windowHandlers.get('wheel')();assert.equal(latest.disconnected,true);win.scrollY=300;latest.fn();assert.equal(win.scrollY,300);
  api.closeSetupTour();pending[1].resolve();await Promise.resolve();assert.equal(get('management-shell').inert,false);assert.equal(get('setup-tour').hidden,true);
  assert.equal([...['life-agent','plans','skills']].some(tab=>get('nav-'+tab).classList.contains('setup-tour-section-title')),false);
 }
});

test('skipping during category pulse cancels scrolling and focus, and restricted setups do not start',async()=>{
 const f=tourFixture({reduced:false,holdTitle:true});const task=f.api.startSetupTour();
 assert.equal(f.get('setup-tour-next').disabled,true);assert.ok(f.events.some(x=>x[0]==='pulse'));
 f.api.closeSetupTour();await task;
 assert.equal(f.get('setup-tour').hidden,true);assert.equal(f.get('management-shell').inert,false);
 assert.equal(f.events.some(x=>x[0]==='scroll'),false);assert.equal(f.events.some(x=>x[0]==='focus'&&x[1]==='setup-tour-next'),false);assert.equal(f.ctx.navExpanded,false);
 f.pending[0].resolve();
 for(const opts of [{readonly:true},{draft:true}]){
  const g=tourFixture(opts);await g.api.startSetupTour();assert.equal(g.pending.length,0);assert.equal(g.ctx.setupTourIndex,-1);
 }
});


test('first-time completion still waits for authoritative readiness, but not the rest of Quick Setup data',async()=>{
 const js=read('lib/management-console.js');
 const begin=js.indexOf("if(wizardMounted==='finish'){const needsTour="),end=js.indexOf("    if(wizardMounted==='vision')",begin);
 const branch=js.slice(begin,end);
 assert.ok(begin>0&&end>begin);
 const execute=async({embedding=true,receipt=true,status=true}={})=>{
  const calls=[],ctx={wizardMounted:'finish',onboarding:{guideRequired:true,guideRevision:6},localEmbeddingEnabled:embedding,wizardPaused:false,
   renderEmbeddingStatus:async()=>calls.push('embedding'),rememberWizard:step=>calls.push('step:'+step),renderSetupGuide:()=>calls.push('render'),setOverallDraft:()=>calls.push('clear'),
   request:async(path,body)=>{assert.equal(path,'/onboarding/quick/finish');assert.equal(body.confirm,'FINISH_GUIDE');assert.equal(body.revision,6);calls.push('finish');return {guideRequired:!receipt}},
   readCapabilityState:async()=>{calls.push('status');return {guideRequired:!status}},
   renderFirstStart:s=>{ctx.onboarding=s;calls.push('capabilities')},startSetupTour:async()=>calls.push('tour'),
   loadFirstStart:()=>{throw Error('unrelated full page load must not block the tour')}
  };
  const result=runInNewContext('(async()=>{'+branch+'})()',ctx);return {calls,result};
 };
 const ready=await execute();await ready.result;
 assert.deepEqual(ready.calls,['embedding','finish','clear','status','capabilities','step:','render','tour']);
 for(const options of [{embedding:false},{receipt:false},{status:false}]){
  const f=await execute(options);await assert.rejects(f.result);assert.ok(!f.calls.includes('tour'));
 }
});

test('tour points to the actual mobile heading or drawer control',async()=>{
 for(const pocket of [true,false]){
  const f=tourFixture({drawer:true,pocket,reduced:false})
  await f.api.startSetupTour()
  assert.ok(f.events.some(([kind,id])=>kind==='title'&&id===(pocket?'pocket-heading':'drawer-trigger')))
  assert.equal(f.get('setup-tour').dataset.phase,'arrived')
  f.api.closeSetupTour();f.pending[0].resolve()
 }
})

test('mobile tour exposes both real memory subviews before checking visibility; no unavailable anchor is revealed',async()=>{
 for(const local of [false,true]){
  const f=tourFixture({pocket:true,local,reduced:false});
  const anchors=[];
  await f.api.startSetupTour();
  while(f.ctx.setupTourIndex>=0){
   const target=f.ctx.setupTourTarget;
   assert.ok(target?.classList.contains('setup-tour-highlight'));
   anchors.push(target.id);
   if(target.id==='neural-memory-viewport')assert.equal(f.memorySubview.current,'graph');
   if(target.id==='life-memory-health-panel')assert.equal(f.memorySubview.current,'state');
   await f.api.next();
  }
  assert.ok(anchors.includes('neural-memory-viewport'));
  assert.ok(anchors.includes('life-memory-health-panel'));
  assert.ok(!anchors.includes(local?'life-plan-hub':'local-life-plans'));
  assert.equal(f.get('management-shell').inert,false);
  assert.equal(f.get('setup-tour').hidden,true);
  assert.ok(!f.events.some(([kind,id])=>kind==='reveal'&&id===(local?'life-plan-hub':'local-life-plans')));
  for(const p of f.pending)p.resolve();
 }
});
