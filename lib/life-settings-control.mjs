/** Unified Life Agent settings, backed by the original DSH config.
 * Video scheduling is now exclusively owned by AutonomousPlanner; old video
 * schedule fields are preserved for backups but are NEVER executable timers.
 * No preset changes model identity, account scope or outbound permissions.
 */
import {createHash} from 'node:crypto'

export const LIFE_PACE_PRESETS=Object.freeze({
  quiet:Object.freeze({minutes:30,dailyLimit:240,socialAttentionDailyLimit:60,videoAgentMinIntervalMinutes:30,videoAgentReadTargetPerRound:3,videoAgentPickTargetPerRound:3}),
  natural:Object.freeze({minutes:20,dailyLimit:480,socialAttentionDailyLimit:150,videoAgentMinIntervalMinutes:20,videoAgentReadTargetPerRound:5,videoAgentPickTargetPerRound:5}),
  lively:Object.freeze({minutes:15,dailyLimit:720,socialAttentionDailyLimit:240,videoAgentMinIntervalMinutes:15,videoAgentReadTargetPerRound:8,videoAgentPickTargetPerRound:5})
})
const PACE=LIFE_PACE_PRESETS
// Previously saved presets are preserved until the owner explicitly selects a new preset.
export const DEFAULT_LIFE_PACE=PACE.natural
const LEGACY_PACE=Object.freeze({
  'legacy-288-natural':Object.freeze({...PACE.natural,minutes:15}),
  'legacy-288-lively':Object.freeze({...PACE.lively,minutes:10}),
  'legacy-287-quiet':Object.freeze({...PACE.quiet,dailyLimit:160}),
  'legacy-287-natural':Object.freeze({...PACE.natural,minutes:15,dailyLimit:200}),
  'legacy-287-lively':Object.freeze({...PACE.lively,minutes:10,dailyLimit:300}),
  'legacy-lively-250':Object.freeze({minutes:10,dailyLimit:250}),
  'legacy-dev14-quiet':Object.freeze({minutes:60,dailyLimit:80}),
  'legacy-dev14-natural':Object.freeze({minutes:20,dailyLimit:150}),
  // The prior 2.8.2 presets stay readable without being migrated on page load.
  // Only an explicit new-preset selection + save applies the new model budget.
  'legacy-282-quiet':Object.freeze({minutes:80,dailyLimit:50}),
  'legacy-282-natural':Object.freeze({minutes:30,dailyLimit:100}),
  'legacy-282-lively':Object.freeze({minutes:10,dailyLimit:200}),
  'legacy-2026-quiet':Object.freeze({minutes:120,dailyLimit:12}),
  'legacy-2026-natural':Object.freeze({minutes:30,dailyLimit:40}),
  'legacy-2026-lively':Object.freeze({minutes:10,dailyLimit:100}),
  'legacy-quiet':Object.freeze({minutes:180,dailyLimit:4}),
  'legacy-natural':Object.freeze({minutes:60,dailyLimit:12}),
  'legacy-lively':Object.freeze({minutes:30,dailyLimit:20})
})
const MODES=new Set(['off','shadow','active','legacy']) // legacy is a paused-only request alias
const FIELDS=['masterEnabled','lifeAgentMode','peakValley','autonomousPlannerEnabled','autonomousPlannerMinutes',
  'autonomousPlannerDailyLimit','autonomousPlannerStartHour','autonomousPlannerEndHour','autonomousPlannerActivityWindows','videoAgentMinIntervalMinutes',
  'videoAgentReadTargetPerRound','videoAgentPickTargetPerRound','autonomousSocialAttentionDailyLimit']
const toInt=(v,fall)=>Number.isSafeInteger(Number(v))?Number(v):fall
// Keep saved nonnegative budgets (including zero) without migration.
// Ordinary Life uses the configured nonnegative safe integer, including legacy 0=disabled.
// There is no product-level upper quota. Invalid values retain the historical fallback.
export const lifeDecisionDailyLimit=config=>Math.max(0,toInt(config?.autonomousPlannerDailyLimit,24))
// Missing or invalid values use the natural preset; ordinary Life has a separate limit.
export const lifeSocialAttentionLimit=config=>{
  const raw=config?.autonomousSocialAttentionDailyLimit
  const value=typeof raw==='number'?raw:typeof raw==='string'&&raw.trim()?Number(raw):NaN
  return Number.isSafeInteger(value)&&value>=0?value:DEFAULT_LIFE_PACE.socialAttentionDailyLimit
}
// Empty serialized windows retain the single-window legacy config. A corrupt
// explicit multi-window configuration must not widen automatic activity.
export function validateLifeActivityWindows(windows){
  if(!Array.isArray(windows)||windows.length<1||windows.length>3)throw Error('请选择 1～3 个活动时段')
  const hours=new Set()
  return windows.map(w=>{
    const startHour=safeInt(w?.startHour,0,23,'开始时间'),endHour=safeInt(w?.endHour,1,24,'结束时间')
    if(startHour===endHour)throw Error('开始与结束时间不能相同；如需全天请选择 00:00–24:00')
    for(let h=0;h<24;h++)if(startHour<endHour?h>=startHour&&h<endHour:h>=startHour||h<endHour){
      if(hours.has(h))throw Error('活动时段不能重叠');hours.add(h)
    }
    return {startHour,endHour}
  })
}
export function lifeActivityWindows(config={}){
  try{
    const raw=config.autonomousPlannerActivityWindows
    const windows=raw==null||raw===''?[]:JSON.parse(raw)
    if(!Array.isArray(windows))return []
    if(windows.length)return validateLifeActivityWindows(windows)
    const startHour=Math.max(0,Math.min(23,toInt(config.autonomousPlannerStartHour,9))),endHour=Math.max(1,Math.min(24,toInt(config.autonomousPlannerEndHour,23)))
    return [{startHour,endHour}]
  }catch{return []}
}
export function inLifeActivityWindow(config,at){
  const hour=new Date(at).getHours()
  return lifeActivityWindows(config).some(({startHour:start,endHour:end})=>start<end?hour>=start&&hour<end:hour>=start||hour<end)
}
export function nextLifeActivityWindow(config,at){
  if(inLifeActivityWindow(config,at))return at
  const starts=lifeActivityWindows(config).map(({startHour})=>{
    const next=new Date(at);next.setHours(startHour,0,0,0)
    if(next.getTime()<=at)next.setDate(next.getDate()+1)
    return next.getTime()
  })
  return starts.length?Math.min(...starts):null
}
const videoIntervalFrom=c=>{const n=toInt(c?.videoAgentMinIntervalMinutes,DEFAULT_LIFE_PACE.videoAgentMinIntervalMinutes);return n>=1&&n<=1440?n:DEFAULT_LIFE_PACE.videoAgentMinIntervalMinutes}
const snapshot=c=>Object.fromEntries(FIELDS.map(k=>[k,c?.[k]??null]))
const revision=c=>createHash('sha256').update(JSON.stringify(snapshot(c))).digest('hex').slice(0,16)
const modeFrom=c=>c?.lifeAgentMode==='active'?'active':c?.lifeAgentMode==='shadow'?'shadow':'off'

// Kept as an explicit migration guard for older plugins/settings/read-only UI.
// A stale peakValley=true can no longer schedule ANY automatic video round.
export const legacyVideoTimerAllowed=()=>false
export function lifeDriverOwnership(config={}){
  const mode=modeFrom(config)
  const agent=config?.masterEnabled===true&&config?.autonomousPlannerEnabled===true&&mode!=='off'
  return Object.freeze({mode,videoWakeOwner:agent?'life-agent':'none',
    lifeAgentDecisionEnabled:agent,legacyTimerMayRun:false,
    legacyTimerSuppressed:config?.peakValley===true,legacyTimerRetired:true,
    socialReplyOwner:'life-agent',outboundPermissionsUnchanged:true})
}
// Legacy whole-form saves may echo an unchanged, retired value; they cannot
// turn it on anew, even if Life Agent is paused. The runtime always ignores it.
export function assertLegacyVideoPatchCompatible(current={},patch={}){
  if(patch.peakValley===true&&current.peakValley!==true)
    throw Error('旧视频定时驱动已退役，无法重新开启；请使用统一生活设置')
  return true
}
export function assertLegacyLifeSettingsPatchCompatible(current={},patch={}){
  if(Object.hasOwn(patch,'videoAgentMinIntervalMinutes')&&patch.videoAgentMinIntervalMinutes!==current.videoAgentMinIntervalMinutes)
    throw Error('视频 Agent 启动间隔已由统一生活设置管理，请使用 Life 自主生活设置页预览并保存')
  for(const field of ['videoAgentReadTargetPerRound','videoAgentPickTargetPerRound'])
    if(Object.hasOwn(patch,field)&&patch[field]!==current[field])
      throw Error('视频 Agent 每轮参考数量已由统一生活设置管理：'+field)
  if(Object.hasOwn(patch,'lifeAgentMode')&&patch.lifeAgentMode!==current.lifeAgentMode)
    throw Error('生活模式已由统一生活设置管理，请使用预览／确认入口')
  if(Object.hasOwn(patch,'autonomousPlannerActivityWindows')&&patch.autonomousPlannerActivityWindows!==current.autonomousPlannerActivityWindows)
    throw Error('多个活动时段已由统一生活设置管理')
  if(['shadow','active'].includes(current.lifeAgentMode))for(const field of
    ['autonomousPlannerEnabled','autonomousPlannerMinutes','autonomousPlannerDailyLimit',
      'autonomousPlannerStartHour','autonomousPlannerEndHour','autonomousPlannerActivityWindows']){
    if(Object.hasOwn(patch,field)&&patch[field]!==current[field])
      throw Error('Life Agent 的调度参数已由统一生活设置管理：'+field)
  }
  return true
}
const paceFrom=c=>{
  const minutes=toInt(c?.autonomousPlannerMinutes,30),dailyLimit=lifeDecisionDailyLimit(c)
  const socialLimit=lifeSocialAttentionLimit(c)
  const matches=([,v])=>v.minutes===minutes&&v.dailyLimit===dailyLimit&&
    v.videoAgentMinIntervalMinutes===videoIntervalFrom(c)&&
    v.videoAgentReadTargetPerRound===toInt(c?.videoAgentReadTargetPerRound,5)&&
    v.videoAgentPickTargetPerRound===toInt(c?.videoAgentPickTargetPerRound,5)&&
    v.socialAttentionDailyLimit===socialLimit
  return Object.entries(PACE).find(matches)?.[0]||
    Object.entries(LEGACY_PACE).find(([key,v])=>v.socialAttentionDailyLimit!==undefined
      ?matches([key,v]):v.minutes===minutes&&v.dailyLimit===dailyLimit)?.[0]||'custom'
}
export function lifeSettingsV2(config={}){
  const c=config&&typeof config==='object'?config:{},mode=modeFrom(c),ownership=lifeDriverOwnership(c)
  return {schemaVersion:2,revision:revision(c),readOnly:false,mode,pace:paceFrom(c),
    masterEnabled:c.masterEnabled===true,plannerEnabled:c.autonomousPlannerEnabled===true,
    legacyVideoTimerEnabled:false,legacyVideoTimerSuppressed:c.peakValley===true,
    legacyVideoTimerRetired:true,driverOwnership:ownership,socialReplyOwner:'life-agent',
    // This is the target architecture; runtime ownership must be read from SocialHandoffFence.
    socialContextConsentUnchanged:true,legacyManagedFields:['lifeAgentMode','autonomousPlannerEnabled',
      'autonomousPlannerMinutes','autonomousPlannerDailyLimit','autonomousPlannerStartHour','autonomousPlannerEndHour','autonomousPlannerActivityWindows'],
    budget:{minutes:toInt(c.autonomousPlannerMinutes,30),dailyLimit:lifeDecisionDailyLimit(c),socialAttentionDailyLimit:lifeSocialAttentionLimit(c),
      startHour:toInt(c.autonomousPlannerStartHour,9),endHour:toInt(c.autonomousPlannerEndHour,23),windows:lifeActivityWindows(c),
      videoAgentMinIntervalMinutes:videoIntervalFrom(c),
      videoAgentReadTargetPerRound:toInt(c.videoAgentReadTargetPerRound,5),
      videoAgentPickTargetPerRound:toInt(c.videoAgentPickTargetPerRound,5)},
    note:'旧视频定时驱动已退役；旧数据保留但不再自动启动。只有明确保存后才改变 Life Agent 状态和节奏；不会授予平台外发权限。'}
}
const safeInt=(n,min,max,label)=>{
  if(typeof n!=='number'||!Number.isSafeInteger(n)||n<min||n>max)
    throw Error('高级设置「'+label+'」必须为 '+min+'～'+max+' 的整数')
  return n
}
export function planLifeSettingsV2(config={},input={}){
  if(!input||input.schemaVersion!==2||!MODES.has(input.mode)||
    !['quiet','natural','lively','custom',...Object.keys(LEGACY_PACE)].includes(input.pace))throw Error('生活设置版本、模式或活跃度不支持')
  if(typeof input.revision!=='string'||input.revision!==revision(config))throw Error('旧设置已变化，请刷新后重新查看差异')
  const preview=input.previewOnly===true
  if(!preview&&input.confirm!=='APPLY_LIFE_SETTINGS_V2')throw Error('修改生活驱动需要明确确认')
  const mode=input.mode==='legacy'?'off':input.mode
  if(mode!=='off'&&config.masterEnabled!==true)throw Error('总开关未开启；不能启用 Life Agent')
  const patch={lifeAgentMode:mode,peakValley:false,autonomousPlannerEnabled:mode!=='off'}
  // An explicit number is accepted even while paused. Older clients that send
  // neither a number nor an explicit preset choice keep the saved value.
  if(input.socialAttentionDailyLimit!==undefined){
    const value=input.socialAttentionDailyLimit
    if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)
      throw Error('社交契机考虑预算必须为非负安全整数')
    patch.autonomousSocialAttentionDailyLimit=value
  }
  // Daily window is independent of pace and must be editable even while Life is paused.
  // Absent schedule keeps legacy callers and the quick-setup wizard unchanged.
  let schedule=null
  if(input.schedule!==undefined){
    if(!input.schedule||typeof input.schedule!=='object'||Array.isArray(input.schedule))throw Error('每日活动时段格式不正确')
    schedule=validateLifeActivityWindows(input.schedule.windows??[input.schedule])
  }

  // Video Agent settings belong to the same Life pace plan. Standalone numbers
  // are editable only in custom mode; regular/quick setup clients share one policy.
  const customVideo={}
  if(input.videoAgentMinIntervalMinutes!==undefined)
    customVideo.videoAgentMinIntervalMinutes=safeInt(input.videoAgentMinIntervalMinutes,1,1440,'视频 Agent 最短启动间隔')
  if(input.videoAgentReadTargetPerRound!==undefined)
    customVideo.videoAgentReadTargetPerRound=safeInt(input.videoAgentReadTargetPerRound,1,30,'每轮期望深入阅读视频数')
  if(input.videoAgentPickTargetPerRound!==undefined)
    customVideo.videoAgentPickTargetPerRound=safeInt(input.videoAgentPickTargetPerRound,0,12,'每轮期望挑选视频数')
  // Legacy saved presets do not silently overwrite any Video Agent tuning.
  if(input.pace==='custom')Object.assign(patch,customVideo)
  // While paused, a NEW preset may be saved only after an explicit owner choice;
  // simply saving the activity hours must not silently migrate old users.
  if(mode!=='off'||(input.paceSelected===true&&Object.hasOwn(PACE,input.pace))){
    if(input.pace==='custom'){
      if(!input.advanced||typeof input.advanced!=='object'||Array.isArray(input.advanced))throw Error('自定义活跃度需要完整高级设置')
      patch.autonomousPlannerMinutes=safeInt(input.advanced.minutes,5,1440,'考虑间隔')
      patch.autonomousPlannerDailyLimit=safeInt(input.advanced.dailyLimit,1,Number.MAX_SAFE_INTEGER,'每日模型额度')
      // Backward compatibility: old clients still send hours inside advanced.
      // New clients send them separately as schedule and never change pace to edit hours.
      if(!schedule){
        patch.autonomousPlannerStartHour=safeInt(input.advanced.startHour,0,23,'开始时间')
        patch.autonomousPlannerEndHour=safeInt(input.advanced.endHour,1,24,'结束时间')
        if(patch.autonomousPlannerStartHour===patch.autonomousPlannerEndHour)
          throw Error('开始与结束时间不能相同；如需全天请选择 00:00–24:00')
        if(config.autonomousPlannerActivityWindows&&config.autonomousPlannerActivityWindows!=='[]'&&(patch.autonomousPlannerStartHour!==config.autonomousPlannerStartHour||patch.autonomousPlannerEndHour!==config.autonomousPlannerEndHour))
          throw Error('已有多个活动时段，请使用完整时段编辑器修改')
      }else if(input.advanced.startHour!==undefined||input.advanced.endHour!==undefined){
        if(input.advanced.startHour!==schedule[0].startHour||input.advanced.endHour!==schedule[0].endHour)
          throw Error('独立活动时段与旧高级字段不一致，请刷新设置')
      }
    }else{
      // An already-open old console may still post its original card name on
      // an hours-only save. Such a draft must not increase its daily ceiling.
      const former=['legacy-288-','legacy-287-'].map(prefix=>LEGACY_PACE[prefix+input.pace]).find(v=>v&&v.minutes===Number(config.autonomousPlannerMinutes)&&v.dailyLimit===lifeDecisionDailyLimit(config))
      const keep=input.paceSelected!==true&&Boolean(former)
      const chosen=keep?former:PACE[input.pace]||LEGACY_PACE[input.pace]
      // Old presets are explicit keep-existing choices, never a way to
      // silently migrate to the new (more expensive) model quota.
      if(LEGACY_PACE[input.pace]&&paceFrom(config)!==input.pace)
        throw Error('旧版活跃度只允许保留当前已保存的旧设置；请选择新版档位或自定义')
      patch.autonomousPlannerMinutes=chosen.minutes
      patch.autonomousPlannerDailyLimit=chosen.dailyLimit
      if(PACE[input.pace]&&input.paceSelected===true&&input.socialAttentionDailyLimit===undefined)patch.autonomousSocialAttentionDailyLimit=chosen.socialAttentionDailyLimit
      // Selecting a NEW preset changes both Life activity and Video Agent rhythm.
      // Old legacy-pace values remain exactly as previously configured.
      if(!keep&&PACE[input.pace])for(const field of ['videoAgentMinIntervalMinutes','videoAgentReadTargetPerRound','videoAgentPickTargetPerRound'])
        patch[field]=chosen[field]
    }
  }
  if(schedule){
    patch.autonomousPlannerStartHour=schedule[0].startHour
    patch.autonomousPlannerEndHour=schedule[0].endHour
    if(schedule.length>1||config.autonomousPlannerActivityWindows&&config.autonomousPlannerActivityWindows!=='[]')
      patch.autonomousPlannerActivityWindows=JSON.stringify(schedule.length>1?schedule:[])
  }
  const changed=Object.fromEntries(Object.entries(patch).filter(([k,v])=>config[k]!==v)
    .map(([k,v])=>[k,{before:config[k]??null,after:v}]))
  return {schemaVersion:2,preview,patch:Object.fromEntries(Object.entries(changed).map(([k,v])=>[k,v.after])),changed,
    after:lifeSettingsV2({...config,...patch}),
    note:'统一生活调度；保留旧历史设置和原视频工具。停止只会暂停新自主调度；不会授予、撤销任何既有社交发送权限，也不会清空数据。'}
}
export const __test={PACE,LEGACY_PACE,FIELDS}

// Restore an explicitly selected, complete Life preference set, not permission
// grants, master switch, capability state or a retired video timer. Reuse the
// interactive planner's validation and revision, including while paused.
export function planBackupLifeSettings(current={},saved={}){
  const mode=saved.lifeAgentMode
  if(!['off','shadow','active'].includes(mode)||(typeof saved.autonomousPlannerEnabled!=='boolean'||(mode!=='off'&&!saved.autonomousPlannerEnabled)))
    throw Error('备份缺少一致的自主生活模式和计划员状态')
  const minutes=safeInt(saved.autonomousPlannerMinutes,5,1440,'考虑间隔')
  const dailyLimit=safeInt(saved.autonomousPlannerDailyLimit,1,Number.MAX_SAFE_INTEGER,'每日模型额度')
  const startHour=safeInt(saved.autonomousPlannerStartHour,0,23,'开始时间')
  const endHour=safeInt(saved.autonomousPlannerEndHour,1,24,'结束时间')
  const videoAgentMinIntervalMinutes=safeInt(saved.videoAgentMinIntervalMinutes,1,1440,'视频 Agent 最短启动间隔')
  const videoAgentReadTargetPerRound=safeInt(saved.videoAgentReadTargetPerRound,1,30,'每轮期望深入阅读视频数')
  const videoAgentPickTargetPerRound=safeInt(saved.videoAgentPickTargetPerRound,0,12,'每轮期望挑选视频数')
  const plan=planLifeSettingsV2(current,{schemaVersion:2,mode,pace:'custom',revision:revision(current),previewOnly:true,
    advanced:{minutes,dailyLimit},...(Object.hasOwn(saved,'autonomousSocialAttentionDailyLimit')?{socialAttentionDailyLimit:saved.autonomousSocialAttentionDailyLimit}:{}),schedule:saved.autonomousPlannerActivityWindows&&saved.autonomousPlannerActivityWindows!=='[]'?{windows:validateLifeActivityWindows(JSON.parse(saved.autonomousPlannerActivityWindows))}:{startHour,endHour},videoAgentMinIntervalMinutes,videoAgentReadTargetPerRound,videoAgentPickTargetPerRound})
  // The paused interactive editor intentionally does not update cadence unless
  // the user chooses it. Here the whole saved plan was explicitly selected.
  const desired={...plan.patch,autonomousPlannerMinutes:minutes,autonomousPlannerDailyLimit:dailyLimit}
  delete desired.peakValley // Never restore or alter the retired timer here.
  const changed=Object.fromEntries(Object.entries(desired).filter(([k,v])=>current[k]!==v).map(([k,v])=>[k,{before:current[k]??null,after:v}]))
  return {revision:revision(current),mode,changed,patch:Object.fromEntries(Object.entries(changed).map(([k,v])=>[k,v.after]))}
}
