import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {createFirstStart} from '../lib/first-start.mjs'
import {quickMemoryState,quickSocialState,quickMemoryPlan,quickSocialPlan,recommendFirstDmSetup} from '../lib/quick-setup-options.mjs'
import {apply} from '../index.js'

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
test('快速设置实际可保存、原页参数保持同一配置键，模型仍独立配置',()=>{
  const html=read('lib/management-console.html'),js=read('lib/management-console.js'),server=read('index.js')
  for(const id of ['quick-life-section','quick-memory-section','quick-social-section','quick-life-save','quick-memory-save','quick-dm-save','quick-share-save'])
    assert.match(html,new RegExp('id="'+id+'"'))
  assert.doesNotMatch(html,/id="quick-memory-enabled"|id="quick-reflection-enabled"/)
  assert.match(js,/quickConfirmSave\('memory'/)
  assert.match(js,/quickConfirmSave\('life'/)
  assert.match(js,/quickConfirmSave\('social'/)
  assert.match(server,/path\.endsWith\('\/quick\/save'\)/)
  assert.match(html,/data-open-tab="models"/)
  assert.match(html,/id="main-memory-save"/)
  assert.match(html,/id="life-v2-save-btn"/)
  assert.doesNotMatch(html,/id="fs-life-settings"/)
  assert.match(html,/顶部|快速设置/)
})
test('记忆方案只改记忆字段，不影响生活节奏、聊天授权和自定义参数',()=>{
  const cfg={mainSessionMemoryEnabled:false,mainSessionReflectionAuto:false,mainSessionMemoryHalfLifeDays:55,autonomousPlannerMinutes:99,dmStrangerAutonomyEnabled:true}
  const revision=quickMemoryState(cfg).revision
  const plan=quickMemoryPlan(cfg,{choice:'balanced',revision,previewOnly:true,memoryEnabled:true,reflectionEnabled:true})
  assert.equal(plan.patch.mainSessionMemoryHalfLifeDays,30)
  assert.equal(plan.patch.mainSessionMemoryEnabled,true)
  assert.equal(plan.patch.autonomousPlannerMinutes,undefined)
  assert.equal(plan.patch.dmStrangerAutonomyEnabled,undefined)
  const custom=quickMemoryPlan(cfg,{choice:'custom',revision,previewOnly:true,memoryEnabled:true,reflectionEnabled:false})
  assert.deepEqual(custom.patch,{mainSessionMemoryEnabled:true,mainSessionReflectionAuto:true})
  assert.throws(()=>quickMemoryPlan(cfg,{choice:'balanced',revision,previewOnly:false,memoryEnabled:true,reflectionEnabled:true}),/明确确认/)
  assert.throws(()=>quickMemoryPlan(cfg,{choice:'__proto__',revision,previewOnly:true,memoryEnabled:true,reflectionEnabled:true}),/有效/)
})
test('未验证安装不能增加社交许可；保存时必须有同版本快照和明确确认',()=>{
  const cfg={dmWatch:false,dmStrangerAutonomyEnabled:false,dmApprovalEnabled:false,socialOutreachEnabled:false,socialLifeIntentEnabled:false,socialAutoSend:false,socialVideoRecommendationsAuthorizedV2:false,socialOutreachDailyLimit:1}
  const revision=quickSocialState(cfg).revision
  assert.throws(()=>quickSocialPlan(cfg,{channel:'dm',choice:'free',revision,previewOnly:true},{ready:false}),/先完成/)
  assert.throws(()=>quickSocialPlan(cfg,{channel:'share',choice:'autonomous',dailyLimit:100,revision,previewOnly:true},{ready:false}),/先完成/)
  assert.equal(quickSocialPlan(cfg,{channel:'share',choice:'autonomous',revision,previewOnly:true},{ready:true}).patch.socialOutreachDailyLimit,undefined)
  assert.throws(()=>quickSocialPlan(cfg,{channel:'dm',choice:'friends',revision:'stale',previewOnly:true},{ready:true}),/更新/)
  assert.throws(()=>quickSocialPlan(cfg,{channel:'dm',choice:'friends',revision,previewOnly:false},{ready:true}),/明确确认/)
  const safe=quickSocialPlan(cfg,{channel:'share',choice:'paused',revision,previewOnly:true},{ready:false})
  assert.deepEqual(safe.patch,{})
  const plan=quickSocialPlan(cfg,{channel:'share',choice:'autonomous',dailyLimit:100,revision,previewOnly:true},{ready:true})
  assert.equal(plan.patch.socialAutoSend,true)
  assert.equal(plan.patch.socialVideoRecommendationsAuthorizedV2,true)
  assert.equal(plan.patch.dmStrangerAutonomyEnabled,undefined)
})
test('新版快速设置提示升级仅一次，老用户运行和凭据不被重置',t=>{
  const stateDir=mkdtempSync(join(tmpdir(),'quick-v4-'))
  t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
  const f=createFirstStart({stateDir,credentialPath:join(stateDir,'not-exists'),headlessSync:{hasAnyVerified:()=>false}})
  assert.equal(f.status().quickSetupRevision,5)
  assert.equal(f.status().quickSetupSeen,false)
  f.acknowledgeQuickSetup()
  assert.equal(f.status().quickSetupSeen,true)
  assert.equal(f.isReady(),false)
})
test('真实 HTTP：首次设置可保存非外发配置，新增社交和自主生活权限仍须完成验证',async t=>{
  const home=mkdtempSync(join(tmpdir(),'quick-v4-http-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  let handle
  apply({get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,
    logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handle=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}},{})
  const call=async(method,path,body,origin='http://127.0.0.1:8011')=>{
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
    req.method=method;req.url='/api/bili-duty/'+path;req.headers={host:'127.0.0.1:8011',origin}
    let status=0,payload=''
    await handle(req,{writeHead(code){status=code},end(x){payload=String(x||'')}})
    return {status,data:JSON.parse(payload)}
  }
  const before=await call('GET','onboarding/quick/options')
  assert.equal(before.status,200)
  assert.equal(before.data.requiredReady,false)
  assert.equal(before.data.social.values.dmStrangerAutonomyEnabled!==undefined,true)
  assert.equal(before.data.social.recommendDm,true)
  assert.equal(before.data.social.values.dmStrangerAutonomyEnabled,false)
  assert.equal(before.data.memory.profiles.balanced.mainSessionMemoryHalfLifeDays,30)
  const memReq={kind:'memory',choice:'curious',revision:before.data.memory.revision,memoryEnabled:!before.data.memory.values.mainSessionMemoryEnabled,reflectionEnabled:!before.data.memory.values.mainSessionReflectionAuto}
  assert.equal((await call('POST','onboarding/quick/save',{...memReq,previewOnly:true})).status,200)
  assert.equal((await call('POST','onboarding/quick/save',{...memReq,previewOnly:false})).status,400)
  const saved=await call('POST','onboarding/quick/save',{...memReq,previewOnly:false,confirm:'APPLY_QUICK_MEMORY'})
  assert.equal(saved.status,200)
  assert.equal(saved.data.localVerified,true)
  // Mock DSH has no writable native settings form: local authoritative config
  // must still read back correctly, without pretending native sync succeeded.
  assert.equal(saved.data.host.ok,false)
  assert.equal(saved.data.host.role,'optional-native-mirror')
  const after=await call('GET','onboarding/quick/options')
  assert.equal(after.data.memory.values.mainSessionMemoryHalfLifeDays,45)
  const socialReq={kind:'social',channel:'share',choice:'autonomous',dailyLimit:100,revision:after.data.social.revision,previewOnly:false,confirm:'APPLY_QUICK_SOCIAL'}
  assert.equal((await call('POST','onboarding/quick/save',socialReq)).status,400)
  assert.equal((await call('POST','onboarding/quick/save',{kind:'life',mode:'active',pace:'lively',revision:after.data.life.revision,enableMaster:true,previewOnly:true})).status,400)
  assert.equal((await call('POST','onboarding/quick/save',{...memReq,previewOnly:true},'https://evil.example')).status,403)
  assert.equal((await call('GET','life-memory/status')).status,423)
})

test('快速社交卡只将完整匹配的权限组合显示为预设，不修改旧授权',()=>{
 const c={dmWatch:true,dmStrangerAutonomyEnabled:true,dmApprovalEnabled:true,socialOutreachEnabled:true,socialLifeIntentEnabled:true,socialAutoSend:false,socialVideoRecommendationsAuthorizedV2:true};
 const original={...c};const s=quickSocialState(c);
 assert.equal(s.dmChoice,'custom');assert.equal(s.shareChoice,'custom');assert.deepEqual(c,original);
 assert.equal(quickSocialState({...c,dmApprovalEnabled:false}).dmChoice,'free');
 assert.equal(quickSocialState({...c,socialAutoSend:true}).shareChoice,'autonomous');
 assert.equal(quickSocialState({}).shareChoice,'custom');
 assert.equal(quickSocialState({dmWatch:false,dmStrangerAutonomyEnabled:false,dmApprovalEnabled:false}).dmChoice,'paused');
 assert.throws(()=>quickSocialPlan(c,{channel:'share',choice:'custom',revision:s.revision,previewOnly:true},{ready:true}),/不支持/);
})


test('new install recommends free DM without granting it, across restart and explicit selection',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-dm-recommend-'));try{
 const args={stateDir:dir,credentialPath:join(dir,'credential'),headlessSync:{hasAnyVerified:()=>false}};
 const cfg={dmWatch:true,dmStrangerAutonomyEnabled:false,dmStrangerOnce:false,dmApprovalEnabled:false};
 const opts={pending:createFirstStart({...args,newInstall:true}).status().dmSetupPending,config:cfg};
 assert.equal(recommendFirstDmSetup(opts),true);assert.equal(quickSocialState(cfg).dmChoice,'friends');
 assert.equal(recommendFirstDmSetup({...opts,generation:2}),false);assert.equal(recommendFirstDmSetup({...opts,touchedKeys:new Set(['dmStrangerAutonomyEnabled'])}),false);
 assert.equal(recommendFirstDmSetup({...opts,nativeUser:{dmWatch:true}}),false);assert.equal(recommendFirstDmSetup({...opts,config:{...cfg,dmWatch:false}}),false);
 const reboot=createFirstStart(args);reboot.finishLifeSetup();assert.equal(reboot.status().dmSetupPending,true);reboot.finishDmSetup();assert.equal(createFirstStart(args).status().dmSetupPending,false);
 assert.equal(cfg.dmStrangerAutonomyEnabled,false);
 }finally{rmSync(dir,{recursive:true,force:true})}
})
test('legacy single reply permission is custom until explicitly selecting the restricted DM preset',()=>{
 const cfg={dmWatch:true,dmStrangerAutonomyEnabled:false,dmStrangerOnce:true,dmApprovalEnabled:false};const state=quickSocialState(cfg);
 assert.equal(state.dmChoice,'custom');assert.equal(recommendFirstDmSetup({pending:true,config:cfg}),false);
 const plan=quickSocialPlan(cfg,{channel:'dm',choice:'friends',revision:state.revision,previewOnly:true},{ready:true});assert.deepEqual(plan.patch,{dmStrangerOnce:false});assert.equal(cfg.dmStrangerOnce,true);
})

test('自由交流统一推荐文案，首次默认预选但保留既有选择和保存授权门禁',()=>{
 const html=read('lib/management-console.html'),js=read('lib/management-console.js');
 assert.match(html,/name="quick-dm-choice" value="free"[^\n]*自由交流（推荐）/);
 assert.match(html,/name="dm-conversation-choice" value="free"[^\n]*自由交流（推荐）/);
 assert.doesNotMatch(html,/自由交流（新用户推荐）|新用户推荐自由交流|新用户推荐；允许考虑回复新朋友/);
 assert.match(js,/quickSetSelected\('quick-dm-choice',data.social\?\.recommendDm===true\?'free':dmChoice\)/);
 assert.match(js,/const dmPreset=dmRecommendationPending\?'free':/);
 const cfg={dmWatch:true,dmStrangerAutonomyEnabled:false,dmStrangerOnce:false,dmApprovalEnabled:false};
 const choice={channel:'dm',choice:'free',revision:quickSocialState(cfg).revision};
 assert.equal(recommendFirstDmSetup({pending:true,config:cfg}),true);
 assert.equal(recommendFirstDmSetup({pending:false,config:cfg}),false);
 assert.throws(()=>quickSocialPlan(cfg,choice,{ready:true}),/明确确认/);
 assert.throws(()=>quickSocialPlan(cfg,{...choice,confirm:'APPLY_QUICK_SOCIAL'},{ready:false}),/先完成/);
 const plan=quickSocialPlan(cfg,{...choice,confirm:'APPLY_QUICK_SOCIAL'},{ready:true});
 assert.deepEqual(plan.patch,{dmStrangerAutonomyEnabled:true});
 assert.equal(cfg.dmStrangerAutonomyEnabled,false);
 assert.equal(quickSocialState({...cfg,...plan.patch}).dmChoice,'free');
})
