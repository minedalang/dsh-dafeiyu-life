import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync,mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {createFirstStart} from '../lib/first-start.mjs'
import {quickMemoryState,quickSocialState,quickMemoryPlan,quickSocialPlan,recommendFirstDmSetup} from '../lib/quick-setup-options.mjs'
import {apply} from '../index.js'
import {SESSION_INTEGRATION_FILE} from '../lib/session-integration-policy.mjs'
import {hostSourceFingerprint} from '../lib/host-model-verification.mjs'
import {createHash} from 'node:crypto'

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
for(const legacy of [false,true])test('真实 HTTP：记忆方案不越权，旧配置兼容 '+legacy,async t=>{
  const home=mkdtempSync(join(tmpdir(),'quick-v4-http-'))
  // Exercise an actual setting change and a legacy profile, not a no-op.
  if(legacy){mkdirSync(join(home,'bili-duty'));writeFileSync(join(home,'bili-duty','config.json'),JSON.stringify({mainSessionMemoryHalfLifeDays:55,mainSessionReflectionMinCandidates:30,mainSessionReflectionBatchSize:4}))}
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
  assert.ok(before.data.overall.revision)
  const overall={profile:'free',revision:before.data.overall.revision,previewOnly:true}
  assert.equal((await call('POST','onboarding/quick/overall',overall)).status,400)
  assert.equal((await call('POST','onboarding/quick/overall',overall,'https://evil.example')).status,403)
  assert.equal(before.data.social.values.dmStrangerAutonomyEnabled!==undefined,true)
  assert.equal(before.data.social.recommendDm,!legacy)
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
  if(legacy){assert.equal(saved.data.host.ok,false);assert.equal(saved.data.host.role,'optional-native-mirror')}
  else assert.deepEqual(saved.data.host,{ok:true})
  const after=await call('GET','onboarding/quick/options')
  assert.equal(after.data.memory.values.mainSessionMemoryHalfLifeDays,30)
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

test('整体生活方案复用原规划；预览无写入，真实授权明确确认且绑定账号代际',async()=>{
 const {overallLifeState,overallLifePlan}=await import('../lib/quick-setup-options.mjs')
 const cfg={masterEnabled:false,lifeAgentMode:'off',dmStrangerAutonomyEnabled:false,lifeProactiveFriendDmEnabled:false,lifeNaturalDmOutreachEnabled:false,mainSessionId:'original',friendDirectory:'[]',mainSessionMemorySemanticEnabled:false,mainSessionMemoryModelId:'old',ownerContactPreset:'custom',ownerContactDailyLimit:0,ownerContactCooldownMinutes:1}
 const before=structuredClone(cfg),ctx={platform:true,scope:'fixture:1',capabilityRevision:3,ready:true,autonomous:true,bridge:true},state=overallLifeState(cfg,ctx)
 const body={profile:'free',revision:state.revision,previewOnly:true}
 const plan=overallLifePlan(cfg,body,ctx);assert.deepEqual(cfg,before);assert.equal(plan.patch.masterEnabled,true);assert.equal(plan.patch.autonomousPlannerMinutes,15);assert.equal(plan.patch.mainSessionMemoryHalfLifeDays,30);assert.equal(plan.patch.autoComment,true);assert.equal(plan.patch.dmStrangerAutonomyEnabled,true);assert.equal(plan.patch.lifeProactiveFriendDmEnabled,true);assert.equal(plan.needsFriendConfirmation,true);assert.equal(plan.patch.ownerContactPreset,'lively');assert.equal(plan.patch.mainSessionAutoSync,true)
 for(const k of ['lifeNaturalDmOutreachEnabled','mainSessionId','friendDirectory','mainSessionMemorySemanticEnabled','mainSessionMemoryModelId','ownerContactDailyLimit','ownerContactCooldownMinutes','commentAtEnabled'])assert.equal(Object.hasOwn(plan.patch,k),false,k)
 assert.throws(()=>overallLifePlan(cfg,{...body,previewOnly:false,confirm:'APPLY_OVERALL_LIFE'},ctx),/独立明确确认/)
 assert.deepEqual(overallLifePlan(cfg,{...body,previewOnly:false,confirm:'APPLY_OVERALL_LIFE',confirmFriendDm:'ENABLE_LIFE_FRIEND_CHAT'},ctx).patch,plan.patch)
 const adjusted=overallLifePlan(cfg,{...body,selections:{owner:'quiet'}},ctx)
 assert.deepEqual(adjusted.selections,{...plan.selections,owner:'quiet'});assert.deepEqual(adjusted.patch,{...plan.patch,ownerContactPreset:'quiet'});assert.equal(adjusted.needsFriendConfirmation,true)
 assert.throws(()=>overallLifePlan(cfg,{...body,selections:{owner:'quiet'},previewOnly:false,confirm:'APPLY_OVERALL_LIFE'},ctx),/独立明确确认/)
 const noFriend=overallLifePlan(cfg,{...body,selections:{owner:'quiet',friend:'off'}},ctx);assert.equal(noFriend.needsFriendConfirmation,false);assert.equal(noFriend.patch.mainSessionAutoSync,true)
 assert.throws(()=>overallLifePlan(cfg,{...body,selections:{owner:'invalid'}},ctx),/不支持/);assert.throws(()=>overallLifePlan(cfg,{...body,selections:{platform:'free'}},ctx),/不支持/)

 for(const changedContext of [{scope:'fixture:2'},{capabilityRevision:4},{ready:false},{autonomous:false}])assert.throws(()=>overallLifePlan(cfg,body,{...ctx,...changedContext}))
 assert.throws(()=>overallLifePlan({...cfg,ownerContactCooldownMinutes:2},body,ctx),/变化/)
 const quiet=overallLifePlan({...cfg,lifeNaturalDmOutreachEnabled:true},{profile:'quiet',previewOnly:true,revision:overallLifeState({...cfg,lifeNaturalDmOutreachEnabled:true},ctx).revision},ctx);assert.equal(quiet.patch.lifeNaturalDmOutreachEnabled,false);assert.equal(quiet.patch.dmWatch,false);assert.equal(quiet.patch.autoVideoLike,false)
 const custom={profile:'custom',revision:state.revision,previewOnly:true,selections:Object.fromEntries(state.groups.map(k=>[k,'keep']))};assert.deepEqual(overallLifePlan(cfg,custom,ctx).patch,{});assert.throws(()=>overallLifePlan(cfg,{...custom,selections:{memory:'balanced'}},ctx),/不完整/)
 const local={platform:false,scope:'',capabilityRevision:4,localOwnerContactReady:true,localOwnerContactBlockers:[],localOwnerContactGranted:false},localState=overallLifeState(cfg,local);assert.deepEqual(localState.groups,['life','memory','owner']);assert.equal(localState.choices.owner.includes('off'),false);assert.equal(overallLifeState(cfg,{platform:true,scope:'fixture:1',ready:true}).choices.owner.includes('off'),false);
 const localBody={profile:'free',revision:localState.revision,previewOnly:true,allowLocalOwnerContact:true};const l=overallLifePlan(cfg,localBody,local);assert.equal(l.patch.mainSessionMemoryHalfLifeDays,30);assert.equal(l.patch.lifeAgentMode,'active');assert.equal(l.patch.autonomousPlannerEnabled,true);assert.equal(l.patch.masterEnabled,true);assert.equal(l.patch.ownerContactPreset,'lively');assert.equal(l.patch.ownerSpontaneousChatEnabled,true);for(const k of ['dmWatch','lifeProactiveFriendDmEnabled','mainSessionAutoSync','socialAutoSend'])assert.equal(Object.hasOwn(l.patch,k),false,k);
 const localNoGrant=overallLifePlan(cfg,{...localBody,allowLocalOwnerContact:false},local);assert.equal(localNoGrant.patch.ownerSpontaneousChatEnabled,false);
 const savedGrant={...local,localOwnerContactReady:false,localOwnerContactGranted:true,localOwnerContactBlockers:['配置并验证独立记忆模型']},savedGrantState=overallLifeState(cfg,savedGrant);assert.equal(overallLifePlan(cfg,{...localBody,revision:savedGrantState.revision,allowLocalOwnerContact:true},savedGrant).patch.ownerSpontaneousChatEnabled,true,'已保存的许可可在暂时缺少运行条件时保留，但不会形成新的授权');
 const savedGrantPaused={...local,localOwnerContactGranted:true,localOwnerContactReady:false,localOwnerContactBlockers:['自主生活当前暂停']},savedGrantPausedState=overallLifeState(cfg,savedGrantPaused);const pausedSelections={...localBody.selections,life:'off'};assert.equal(overallLifePlan(cfg,{...localBody,revision:savedGrantPausedState.revision,selections:pausedSelections,allowLocalOwnerContact:true},savedGrantPaused).patch.ownerSpontaneousChatEnabled,true,'暂停 Life 不会抹掉既有许可；运行时仍由 Life scope 门禁拦截');
 const notReady={...local,localOwnerContactReady:false,localOwnerContactBlockers:['配置并验证独立记忆模型']},notReadyState=overallLifeState(cfg,notReady);assert.throws(()=>overallLifePlan(cfg,{...localBody,revision:notReadyState.revision,allowLocalOwnerContact:true},notReady),/独立记忆模型/);
 assert.throws(()=>overallLifePlan(cfg,{...localBody,selections:{owner:'off'}},local),/不支持/);
 assert.throws(()=>overallLifePlan(cfg,{...localBody,selections:{life:'off'}},local),/先开启自主生活/);
 const pausedMasterCfg={...cfg,lifeAgentMode:'active'},pausedMasterState=overallLifeState(pausedMasterCfg,local),keepAll={profile:'custom',revision:pausedMasterState.revision,previewOnly:true,allowLocalOwnerContact:true,selections:Object.fromEntries(pausedMasterState.groups.map(k=>[k,'keep']))};assert.throws(()=>overallLifePlan(pausedMasterCfg,keepAll,local),/总开关目前关闭/);
 assert.throws(()=>overallLifePlan(cfg,{profile:'free',revision:localState.revision,previewOnly:true},local),/明确选择/);
 const localCustom={profile:'custom',revision:localState.revision,previewOnly:true,allowLocalOwnerContact:false,selections:Object.fromEntries(localState.groups.map(k=>[k,'keep']))};assert.equal(overallLifePlan(cfg,localCustom,local).patch.ownerSpontaneousChatEnabled,false);assert.throws(()=>overallLifePlan(cfg,{...localCustom,selections:{memory:'balanced',dm:'free'}},local),/不支持/)
})


test('整体方案真实保存入口：本地 Life、记忆与主人联系许可分开预览和明确保存',async t=>{
 const home=mkdtempSync(join(tmpdir(),'overall-local-'));t.after(()=>rmSync(home,{recursive:true,force:true}));const dir=join(home,'bili-duty');mkdirSync(dir,{recursive:true});
 writeFileSync(join(dir,SESSION_INTEGRATION_FILE),JSON.stringify({version:2,capabilities:{platform:false,autonomous:true,persona:true,automaticMemory:false,bridge:true},revision:1,pending:null}));writeFileSync(join(dir,'first-start-v1.json'),JSON.stringify({version:1,lifeSetupPending:true,firstGuidePending:true}));let handler;
 apply({get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}},{masterEnabled:true});
 const call=async(path,body)=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=body?'POST':'GET';req.url='/api/bili-duty/'+path;req.headers={host:'localhost',origin:'http://localhost','x-dafeiyu-management-intent':'1'};let status,data;await handler(req,{writeHead(n){status=n},end(x){data=JSON.parse(String(x))}});return {status,data}};
 const before=(await call('onboarding/quick/options')).data;assert.deepEqual(before.overall.groups,['life','memory','owner']);assert.equal(before.overall.localOwnerContactReady,false);assert.equal(before.overall.localOwnerMasterEnabled,true);assert.ok(before.overall.localOwnerContactBlockers.includes('配置并验证独立记忆模型'));
 const snapshot=()=>existsSync(join(dir,'config.json'))?readFileSync(join(dir,'config.json'),'utf8'):null;const file=snapshot();const b={profile:'free',revision:before.overall.revision,allowLocalOwnerContact:false};
 const preview=await call('onboarding/quick/overall',{...b,previewOnly:true});assert.equal(preview.status,200,JSON.stringify(preview.data));assert.equal(snapshot(),file);assert.equal(preview.data.changed.mainSessionReflectionMinCandidates,undefined);assert.equal(preview.data.changed.lifeAgentMode.after,'active');assert.equal(preview.data.changed.ownerSpontaneousChatEnabled.after,false);assert.equal(preview.data.needsFriendConfirmation,false);
 assert.equal((await call('onboarding/quick/overall',{profile:'free',revision:before.overall.revision,previewOnly:true})).status,400,'必须明确提供本地主人联系选择');
 assert.equal((await call('onboarding/quick/overall',{...b,allowLocalOwnerContact:true,previewOnly:true})).status,400,'未完成独立模型验证不能新授予主人联系');
 assert.equal((await call('onboarding/quick/overall',b)).status,400);assert.equal(snapshot(),file);assert.equal((await call('onboarding/quick/overall',{...b,profile:'custom',selections:{memory:'curious',dm:'free'}})).status,400);
 const saved=await call('onboarding/quick/overall',{...b,confirm:'APPLY_OVERALL_LIFE'});assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.localVerified,true);const after=(await call('onboarding/quick/options')).data;assert.equal(after.memory.values.mainSessionMemoryHalfLifeDays,30);assert.deepEqual(after.social.values,before.social.values);assert.equal(after.overall.localOwnerContactGranted,false);assert.equal((await call('config')).data.config.lifeAgentMode,'active');assert.equal((await call('config')).data.config.ownerSpontaneousChatEnabled,false);
 assert.equal((await call('onboarding/quick/overall',{...b,confirm:'APPLY_OVERALL_LIFE'})).status,400);
})


test('本地整体方案：只有当前主 Session、能力与独立记忆模型验证齐全时才授予主动联系',async t=>{
 const home=mkdtempSync(join(tmpdir(),'overall-local-grant-'));t.after(()=>rmSync(home,{recursive:true,force:true}));const dir=join(home,'bili-duty');mkdirSync(dir,{recursive:true});
 writeFileSync(join(dir,SESSION_INTEGRATION_FILE),JSON.stringify({version:2,capabilities:{platform:false,autonomous:true,persona:true,automaticMemory:false,bridge:true},revision:7,pending:null}));
 writeFileSync(join(dir,'first-start-v1.json'),JSON.stringify({version:1,lifeSetupPending:true,firstGuidePending:true}));
 const config={masterEnabled:true,mainSessionId:'fixture-main-session',lifeAgentMode:'off',mainSessionMemorySemanticEnabled:true,mainSessionMemoryModelProvider:'fixture',mainSessionMemoryModelId:'memory-model',pluginDefaultModelProvider:'fixture',pluginDefaultModelId:'memory-model'};
 const route={provider:'fixture',model:'memory-model',reasoningEffort:''},fingerprint=hostSourceFingerprint(home,route);
 writeFileSync(join(dir,'host-model-verified-v1.json'),JSON.stringify({version:1,verified:[{...route,checkedAt:'2026-12-11T00:00:00.000Z',fingerprint}]}));
 const llm={async *stream(){yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}}}};let handler;
 apply({get:k=>k==='dshHomePath'?(...p)=>join(home,...p):k==='llm'?llm:k==='agentDefaultModel'?{currentSelection:()=>({provider:'fixture',model:'memory-model'})}:undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}},config);
 writeFileSync(join(dir,'config.json'),JSON.stringify({...config,ownerSpontaneousChatEnabled:false,_set:[]}));
 const call=async(path,body)=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=body?'POST':'GET';req.url='/api/bili-duty/'+path;req.headers={host:'localhost',origin:'http://localhost','x-dafeiyu-management-intent':'1'};let status,data;await handler(req,{writeHead(n){status=n},end(x){data=JSON.parse(String(x))}});return {status,data}};
 const before=(await call('onboarding/quick/options')).data;assert.equal(before.overall.localOwnerContactReady,true,JSON.stringify(before.overall));assert.deepEqual(before.overall.localOwnerContactBlockers,[]);assert.equal(before.overall.localOwnerMasterEnabled,true);assert.equal(before.overall.localOwnerContactGranted,false);
 const body={profile:'natural',revision:before.overall.revision,allowLocalOwnerContact:true};const preview=await call('onboarding/quick/overall',{...body,previewOnly:true});assert.equal(preview.status,200,JSON.stringify(preview.data));assert.equal(preview.data.changed.ownerSpontaneousChatEnabled.after,true);assert.equal(preview.data.changed.lifeAgentMode.after,'active');assert.equal(preview.data.changed.autonomousPlannerEnabled.after,true);
 const saved=await call('onboarding/quick/overall',{...body,confirm:'APPLY_OVERALL_LIFE'});assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.localVerified,true);
 const after=(await call('onboarding/quick/options')).data;assert.equal(after.overall.localOwnerContactReady,true);assert.equal(after.overall.localOwnerContactGranted,true);const persisted=(await call('config')).data.config;assert.equal(persisted.ownerSpontaneousChatEnabled,true);assert.equal(persisted.lifeAgentMode,'active');assert.equal(persisted.autonomousPlannerEnabled,true);assert.equal(persisted.ownerContactPreset,'natural');
})

test('整体方案平台分支：真实保存路由在已验证夹具中要求单独熟人授权，保留首引导业务门禁',async t=>{
 const home=mkdtempSync(join(tmpdir(),'overall-platform-'));t.after(()=>rmSync(home,{recursive:true,force:true}));const dir=join(home,'bili-duty');mkdirSync(dir,{recursive:true});
 const credential=JSON.stringify({dedeuserid:'10001',sessdata:'fixture-only',bili_jct:'fixture-only'});writeFileSync(join(dir,'bili_credential.json'),credential);
 writeFileSync(join(dir,'first-start-v1.json'),JSON.stringify({version:1,completed:true,firstGuidePending:true,lifeSetupPending:true,dmSetupPending:true,guidePlatformChoice:true,biliCredentialHash:createHash('sha256').update(credential).digest('hex')}));
 let handler;const requests=[];const llm={listProviders:()=>[{id:'fixture'}],listModels:()=>[{id:'fixture-model',input:['text']}],resolveModelInfo:async(provider,id)=>({provider,id}),async *stream(req){requests.push(req);yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}}}};
 apply({get:k=>k==='llm'?llm:k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>f(),settings:{describe(){return []}}},{pluginDefaultModelProvider:'fixture',pluginDefaultModelId:'fixture-model',pluginDefaultModelReasoningEffort:''});
 const call=async(path,body)=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=body?'POST':'GET';req.url='/api/bili-duty/'+path;req.headers={host:'localhost',origin:'http://localhost','x-dafeiyu-management-intent':'1'};let status,data;await handler(req,{writeHead(n){status=n},end(x){data=JSON.parse(String(x))}});return {status,data}};
 const verified=await call('headless-model/verify',{provider:'fixture',model:'fixture-model',reasoningEffort:''});assert.equal(verified.status,200,JSON.stringify(verified.data));assert.equal((await call('config',{pluginDefaultModelProvider:'fixture',pluginDefaultModelId:'fixture-model',pluginDefaultModelReasoningEffort:''})).status,200);
 const status=(await call('onboarding/status')).data;assert.equal(status.requiredReady,true,JSON.stringify(status));assert.equal(status.firstGuidePending,true);assert.equal((await call('life-memory/status')).status,423);
 const before=(await call('onboarding/quick/options')).data;const body={profile:'free',revision:before.overall.revision};const file=readFileSync(join(dir,'config.json'),'utf8');const preview=await call('onboarding/quick/overall',{...body,previewOnly:true});assert.equal(preview.status,200,JSON.stringify(preview.data));assert.equal(preview.data.needsFriendConfirmation,true);assert.equal(readFileSync(join(dir,'config.json'),'utf8'),file);
 assert.equal((await call('onboarding/quick/overall',{...body,confirm:'APPLY_OVERALL_LIFE'})).status,400);assert.equal(readFileSync(join(dir,'config.json'),'utf8'),file);
 const adjusted=await call('onboarding/quick/overall',{...body,selections:{owner:'quiet'},previewOnly:true});assert.equal(adjusted.status,200,JSON.stringify(adjusted.data));assert.deepEqual(adjusted.data.selections,{...preview.data.selections,owner:'quiet'});assert.equal(readFileSync(join(dir,'config.json'),'utf8'),file);assert.equal((await call('onboarding/quick/overall',{...body,selections:{owner:'quiet'},confirm:'APPLY_OVERALL_LIFE'})).status,400);
 const saved=await call('onboarding/quick/overall',{...body,selections:{owner:'quiet'},confirm:'APPLY_OVERALL_LIFE',confirmFriendDm:'ENABLE_LIFE_FRIEND_CHAT'});assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.localVerified,true);assert.equal((await call('config')).data.config.ownerContactPreset,'quiet');const after=(await call('onboarding/quick/options')).data;assert.equal(after.social.dmChoice,'free');assert.equal(after.social.shareChoice,'autonomous');assert.equal((await call('life-memory/status')).status,423);assert.equal(requests.length,1);
})

test('三个记忆方案共享完整的推荐召回组，保留自定义值与检索预算，旧预览不可覆盖新修改',async()=>{
 const {RECOMMENDED_EXPERIENCE_GROUPS:groups}=await import('../lib/recommended-experience-settings.mjs')
 const cfg={mainSessionMemoryFactsMax:5,mainSessionMemoryCandidates:57,mainSessionMemorySearchDailyLimit:7}
 const {revision,profiles}=quickMemoryState(cfg)
 for(const choice of ['gentle','balanced','curious']){
   const {patch}=quickMemoryPlan(cfg,{choice,revision,previewOnly:true})
   for(const [k,v] of Object.entries(groups.recall)){assert.equal(profiles[choice][k],v);assert.equal(patch[k],v)}
   for(const k of Object.keys(groups.retrieval))assert.ok(!(k in patch))
 }
 assert.ok(Object.values(profiles).every(v=>!Object.keys(v).some(k=>k.startsWith('mainSessionReflection'))))
 assert.equal(quickMemoryPlan(cfg,{choice:'custom',revision,previewOnly:true}).patch.mainSessionMemoryFactsMax,undefined)
 assert.throws(()=>quickMemoryPlan({...cfg,mainSessionMemoryFactsMax:1},{choice:'balanced',revision,previewOnly:true}),/已更新/)
})
