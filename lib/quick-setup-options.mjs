/** Bounded quick-setup adapters over the existing single config, not a second profile store. */
import {createHash} from 'node:crypto'
import {lifeSettingsV2,planLifeSettingsV2} from './life-settings-control.mjs'

export const QUICK_MEMORY_PROFILES=Object.freeze({
  gentle:Object.freeze({mainSessionMemoryHalfLifeDays:24,mainSessionMemoryThreshold:.45,mainSessionMemoryMaxItems:5,mainSessionMemoryMaxChars:800,mainSessionReflectionMinCandidates:8,mainSessionReflectionBatchSize:16,mainSessionReflectionIntervalHours:6,mainSessionReflectionDailyBatches:4}),
  balanced:Object.freeze({mainSessionMemoryHalfLifeDays:30,mainSessionMemoryThreshold:.35,mainSessionMemoryMaxItems:8,mainSessionMemoryMaxChars:1200,mainSessionReflectionMinCandidates:6,mainSessionReflectionBatchSize:24,mainSessionReflectionIntervalHours:1,mainSessionReflectionDailyBatches:16}),
  curious:Object.freeze({mainSessionMemoryHalfLifeDays:45,mainSessionMemoryThreshold:.3,mainSessionMemoryMaxItems:10,mainSessionMemoryMaxChars:1600,mainSessionReflectionMinCandidates:4,mainSessionReflectionBatchSize:24,mainSessionReflectionIntervalHours:1,mainSessionReflectionDailyBatches:16})
})
const memoryKeys=[...Object.keys(QUICK_MEMORY_PROFILES.balanced),'mainSessionMemoryEnabled','mainSessionReflectionAuto']
const socialKeys=['dmWatch','dmStrangerAutonomyEnabled','dmApprovalEnabled','socialOutreachEnabled','socialLifeIntentEnabled','socialAutoSend','socialVideoRecommendationsAuthorizedV2','dmStrangerOnce']
const snap=(cfg,keys)=>Object.fromEntries(keys.map(k=>[k,cfg?.[k]??null]))
export const quickRevision=(cfg,kind)=>createHash('sha256').update(JSON.stringify(snap(cfg,kind==='memory'?memoryKeys:socialKeys))).digest('hex').slice(0,16)
export const quickMemoryState=cfg=>({values:snap(cfg,memoryKeys),profiles:QUICK_MEMORY_PROFILES,revision:quickRevision(cfg,'memory')})
export const quickSocialState=cfg=>{
  const values=snap(cfg,socialKeys)
  const dmChoice=values.dmStrangerOnce!==true&&values.dmApprovalEnabled===false?(values.dmWatch===false&&values.dmStrangerAutonomyEnabled===false?'paused':values.dmWatch===true&&values.dmStrangerAutonomyEnabled===true?'free':values.dmWatch===true&&values.dmStrangerAutonomyEnabled===false?'friends':'custom'):'custom'
  const shareFlags=socialKeys.slice(3,7).map(k=>values[k])
  const shareChoice=shareFlags.every(v=>v===true)?'autonomous':shareFlags.every(v=>v===false)?'paused':'custom'
  return {values,dmChoice,shareChoice,revision:quickRevision(cfg,'social')}
}
const changed=(cfg,patch)=>Object.fromEntries(Object.entries(patch).filter(([k,v])=>cfg[k]!==v).map(([k,v])=>[k,{before:cfg[k]??null,after:v}]))
export function quickMemoryPlan(cfg,body){
  if(!body||!(body.choice==='custom'||Object.hasOwn(QUICK_MEMORY_PROFILES,body.choice)))throw Error('请选择有效的记忆与反思方案')
  if(body.revision!==quickRevision(cfg,'memory'))throw Error('记忆设置已更新，请刷新后重试')
  if(body.previewOnly!==true&&body.confirm!=='APPLY_QUICK_MEMORY')throw Error('必须明确确认保存记忆设置')
  // Historical boolean arguments are intentionally ignored: these are always-on Life capabilities.
  const patch={...(body.choice==='custom'?{}:QUICK_MEMORY_PROFILES[body.choice]),mainSessionMemoryEnabled:true,mainSessionReflectionAuto:true}
  return {changed:changed(cfg,patch),patch:Object.fromEntries(Object.entries(patch).filter(([k,v])=>cfg[k]!==v)),profile:body.choice}
}
export function quickSocialPlan(cfg,body,{ready=false}={}){
  if(!body||!['dm','share'].includes(body.channel))throw Error('不支持的社交设置')
  if(body.revision!==quickRevision(cfg,'social'))throw Error('社交设置已更新，请刷新后重试')
  if(body.previewOnly!==true&&body.confirm!=='APPLY_QUICK_SOCIAL')throw Error('必须明确确认社交权限变更')
  let patch;
  if(body.channel==='dm'){
    if(!['paused','friends','free'].includes(body.choice))throw Error('不支持的私信交流方案')
    patch=body.choice==='paused'?{dmWatch:false,dmStrangerAutonomyEnabled:false,dmApprovalEnabled:false}:
      body.choice==='friends'?{dmWatch:true,dmStrangerAutonomyEnabled:false,dmApprovalEnabled:false}:
        {dmWatch:true,dmStrangerAutonomyEnabled:true,dmApprovalEnabled:false}
    if(cfg.dmStrangerOnce===true)patch.dmStrangerOnce=false // explicit preset replaces the legacy single-reply grant
  }else{
    if(!['paused','autonomous'].includes(body.choice))throw Error('不支持的自主视频分享方案')
    if(body.choice==='paused')patch={socialOutreachEnabled:false,socialLifeIntentEnabled:false,socialAutoSend:false,socialVideoRecommendationsAuthorizedV2:false}
    else{
      patch={socialOutreachEnabled:true,socialLifeIntentEnabled:true,socialAutoSend:true,socialVideoRecommendationsAuthorizedV2:true}
    }
  }
  if(!ready&&((body.channel==='dm'&&body.choice!=='paused')||(body.channel==='share'&&body.choice==='autonomous')))throw Error('先完成 B站登录与模型验证，才能启用自主社交方案')
  return {changed:changed(cfg,patch),patch:Object.fromEntries(Object.entries(patch).filter(([k,v])=>cfg[k]!==v)),channel:body.channel,choice:body.choice,permissionsChanged:true}
}

// New installations preselect free conversation, but only an explicit save on the
// verified account creates a grant. A previous selection or account change wins.
export function recommendFirstDmSetup({pending=false,config={},touchedKeys=new Set(),nativeUser={},generation=0}={}){
  return pending===true&&generation<=1&&quickSocialState(config).dmChoice==='friends'&&
    !['dmWatch','dmStrangerAutonomyEnabled','dmStrangerOnce','dmApprovalEnabled'].some(k=>touchedKeys.has(k)||Object.hasOwn(nativeUser||{},k))
}

// A recommendation is never an implicit configuration save. Native explicit
// values and local touched keys win even on a pristine replacement data root.
const lifeChoiceFields=['lifeAgentMode','autonomousPlannerEnabled','autonomousPlannerMinutes','autonomousPlannerDailyLimit','autonomousSocialAttentionDailyLimit','autonomousPlannerStartHour','autonomousPlannerEndHour','autonomousPlannerActivityWindows','videoAgentMinIntervalMinutes','videoAgentReadTargetPerRound','videoAgentPickTargetPerRound']
export function recommendFirstLifeSetup({pending=false,config={},touchedKeys=new Set(),nativeUser={}}={}){
  return pending===true&&config.lifeAgentMode==='off'&&!lifeChoiceFields.some(k=>touchedKeys.has(k)||Object.hasOwn(nativeUser||{},k))
}

// One overall choice composes the original setting plans. No saved profile,
// secondary scheduler, implicit account grants or model selection.
export const QUICK_VIDEO_INTERACTION_PROFILES=Object.freeze({
  free:Object.freeze({autoComment:true,autoVideoLike:true,autoVideoCollect:true,agentFollowEnabled:true,autoFavoriteDelete:true}),
  balanced:Object.freeze({autoComment:false,autoVideoLike:true,autoVideoCollect:true,agentFollowEnabled:false,autoFavoriteDelete:false}),
  observe:Object.freeze({autoComment:false,autoVideoLike:false,autoVideoCollect:false,agentFollowEnabled:false,autoFavoriteDelete:false})
})
export const OVERALL_LIFE_PROFILES=Object.freeze({
  free:Object.freeze({life:'lively',memory:'curious',video:'free',dm:'free',friend:'allow',share:'autonomous',owner:'lively'}),
  natural:Object.freeze({life:'natural',memory:'balanced',video:'balanced',dm:'friends',friend:'allow',share:'autonomous',owner:'natural'}),
  quiet:Object.freeze({life:'quiet',memory:'balanced',video:'observe',dm:'paused',friend:'off',share:'paused',owner:'quiet'})
})
const localGroups=['life','memory','owner']
const platformGroups=['life','memory','video','dm','friend','share','owner']
const choicesFor={life:['quiet','natural','lively','off','keep'],memory:['gentle','balanced','curious','keep'],video:['free','balanced','observe','keep'],dm:['paused','friends','free','keep'],friend:['allow','off','keep'],share:['paused','autonomous','keep'],owner:['quiet','natural','lively','keep']}
export function overallLifeState(cfg,{platform=false,scope='',capabilityRevision=0,localOwnerContactReady=false,localOwnerContactBlockers=[],localOwnerContactGranted=false,localOwnerMasterEnabled=false,localLifeActive=false}={}){
  // Revision includes actual current choices and the local-owner prerequisites;
  // a changed host capability or verified route invalidates an old preview.
  const fields=[...memoryKeys,...socialKeys,...Object.keys(QUICK_VIDEO_INTERACTION_PROFILES.free),'lifeProactiveFriendDmEnabled','lifeNaturalDmOutreachEnabled','ownerContactPreset','ownerContactStartHour','ownerContactEndHour','ownerContactCooldownMinutes','ownerContactDailyLimit','ownerContactSilenceMinutes','ownerSpontaneousChatEnabled','mainSessionBridgeEnabled','mainSessionAutoSync','mainSessionAutoCompactEnabled']
  const groups=platform?platformGroups:localGroups
  const revision=createHash('sha256').update(JSON.stringify([platform,scope,capabilityRevision,lifeSettingsV2(cfg).revision,snap(cfg,fields),
    platform?null:{localOwnerContactReady:localOwnerContactReady===true,localOwnerContactBlockers,localOwnerContactGranted:localOwnerContactGranted===true,localOwnerMasterEnabled:localOwnerMasterEnabled===true,localLifeActive:localLifeActive===true}])).digest('hex')
  const choices=Object.fromEntries(groups.map(k=>[k,platform&&k==='owner'?choicesFor.owner.filter(value=>value!=='off'):choicesFor[k]]))
  return {revision,platform,groups,choices,profiles:Object.fromEntries(Object.entries(OVERALL_LIFE_PROFILES).map(([id,p])=>[id,Object.fromEntries(groups.map(k=>[k,p[k]]))])),
    ...(platform?{}:{localOwnerContactReady:localOwnerContactReady===true,localOwnerContactBlockers:[...localOwnerContactBlockers],localOwnerContactGranted:localOwnerContactGranted===true,localOwnerMasterEnabled:localOwnerMasterEnabled===true,localLifeActive:localLifeActive===true}),videoProfiles:QUICK_VIDEO_INTERACTION_PROFILES}
}
export function overallLifePlan(cfg,body,{platform=false,scope='',capabilityRevision=0,ready=false,autonomous=false,bridge=false,
  localOwnerContactReady=false,localOwnerContactBlockers=[],localOwnerContactGranted=false,localOwnerMasterEnabled=false,localLifeActive=false}={}){
  const state=overallLifeState(cfg,{platform,scope,capabilityRevision,localOwnerContactReady,localOwnerContactBlockers,localOwnerContactGranted,localOwnerMasterEnabled,localLifeActive})
  if(body?.revision!==state.revision)throw Error('生活方案、能力或账号已变化，请重新查看差异')
  if(platform&&(!ready||!scope))throw Error('先完成当前 B站账号和模型验证，再保存生活方案')
  const profile=body?.profile
  if(profile!=='custom'&&!Object.hasOwn(state.profiles,profile))throw Error('请选择整体生活方案')
  // A reviewed preset can adjust individual existing groups without changing its
  // other selections or its automatic report/compaction defaults. The same
  // revision, explicit save and independent friend permission gates still apply.
  const overrides=body?.selections??{}
  if(typeof overrides!=='object'||Array.isArray(overrides)||Object.keys(overrides).some(k=>!state.groups.includes(k)||!state.choices[k].includes(overrides[k])))throw Error('生活方案选择不完整或包含当前分支不支持的权限')
  const selections=profile==='custom'?body.selections:{...state.profiles[profile],...overrides}
  if(!selections||typeof selections!=='object'||Array.isArray(selections)||Object.keys(selections).some(k=>!state.groups.includes(k))||state.groups.some(k=>!state.choices[k].includes(selections[k])))throw Error('生活方案选择不完整或包含当前分支不支持的权限')
  const patch={}
  if(platform&&selections.life!=='keep'){
    const mode=selections.life==='off'?'off':'active'
    if(mode==='active'&&!autonomous)throw Error('请先开启自主生活能力并重启')
    const effective=mode==='active'?{...cfg,masterEnabled:true}:cfg
    Object.assign(patch,mode==='active'?{masterEnabled:true}:{},planLifeSettingsV2(effective,{schemaVersion:2,revision:lifeSettingsV2(effective).revision,mode,pace:mode==='off'?'natural':selections.life,previewOnly:true,paceSelected:mode==='active'}).patch)
  }
  if(selections.memory!=='keep')Object.assign(patch,quickMemoryPlan(cfg,{choice:selections.memory,revision:quickRevision(cfg,'memory'),previewOnly:true}).patch)
  if(!platform){
    if(typeof body.allowLocalOwnerContact!=='boolean')throw Error('必须明确选择是否允许鱼鱼在本地主 Session 主动联系你')
    if(selections.life!=='keep'){
      const mode=selections.life==='off'?'off':'active'
      const enableMaster=mode==='active'&&cfg.masterEnabled!==true
      const effective=enableMaster?{...cfg,masterEnabled:true}:cfg
      const lifePlan=planLifeSettingsV2(effective,{schemaVersion:2,mode,pace:mode==='off'?lifeSettingsV2(effective).pace:selections.life,
        revision:lifeSettingsV2(effective).revision,previewOnly:true,...(mode==='off'?{}:{paceSelected:true})})
      if(enableMaster)patch.masterEnabled=true
      Object.assign(patch,lifePlan.patch)
    }
    if(selections.owner!=='keep'&&selections.owner!=='off')patch.ownerContactPreset=selections.owner
    if(body.allowLocalOwnerContact===true&&localOwnerContactGranted!==true){
      const lifeWillBeActive=selections.life==='keep'?cfg.lifeAgentMode==='active':selections.life!=='off'
      const masterWillBeEnabled=cfg.masterEnabled===true||(selections.life!=='keep'&&selections.life!=='off')
      if(!lifeWillBeActive)throw Error('先开启自主生活，才能允许鱼鱼主动联系主人')
      if(!masterWillBeEnabled)throw Error('大肥鱼总开关目前关闭；先开启自主生活或总开关，才能新授予主人联系许可')
      if(localOwnerContactReady!==true)throw Error('本地主人联系尚未就绪：'+(localOwnerContactBlockers.join('、')||'请先完成主 Session、能力与独立记忆模型验证'))
    }
    // This is a separate, explicit owner permission. The schema default is not
    // a grant; an unchecked box is saved as an explicit opt-out.
    patch.ownerSpontaneousChatEnabled=body.allowLocalOwnerContact===true
  }
  if(platform){
    if(selections.video!=='keep')Object.assign(patch,QUICK_VIDEO_INTERACTION_PROFILES[selections.video])
    for(const channel of ['dm','share'])if(selections[channel]!=='keep')Object.assign(patch,quickSocialPlan(cfg,{channel,choice:selections[channel],revision:quickRevision(cfg,'social'),previewOnly:true},{ready}).patch)
    if(selections.friend!=='keep'){
      patch.lifeProactiveFriendDmEnabled=selections.friend==='allow'
      // A quiet plan also closes the independent non-whitelist outreach grant.
      // The other plans never create that separate grant.
      if(selections.friend==='off'||profile==='natural')patch.lifeNaturalDmOutreachEnabled=false
    }
    if(selections.owner!=='keep')patch.ownerContactPreset=selections.owner
    if(profile!=='custom'&&bridge)Object.assign(patch,{mainSessionBridgeEnabled:true,mainSessionAutoSync:true})
  }
  if(profile!=='custom')patch.mainSessionAutoCompactEnabled=true
  const changes=changed(cfg,patch)
  const needsFriendConfirmation=changes.lifeProactiveFriendDmEnabled?.after===true
  if(body.previewOnly!==true){
    if(body.confirm!=='APPLY_OVERALL_LIFE')throw Error('必须明确确认保存整体生活方案')
    if(needsFriendConfirmation&&body.confirmFriendDm!=='ENABLE_LIFE_FRIEND_CHAT')throw Error('熟人主动私信需要独立明确确认')
  }
  return {profile,selections,changed:changes,patch:Object.fromEntries(Object.keys(changes).map(k=>[k,patch[k]])),needsFriendConfirmation}
}
