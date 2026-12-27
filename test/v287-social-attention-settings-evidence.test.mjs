import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import vm from 'node:vm'
import {DEFAULT_LIFE_PACE,lifeSettingsV2,planLifeSettingsV2,planBackupLifeSettings} from '../lib/life-settings-control.mjs'
import {overallLifePlan,overallLifeState,recommendFirstLifeSetup} from '../lib/quick-setup-options.mjs'
import {projectLifeSettings} from '../lib/life-settings-projection.mjs'
import {createLifeDecisionTrace,projectLifeChoiceCoverage,ownerContactGateEvidence} from '../lib/life-decision-trace.mjs'
const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,peakValley:false,autonomousPlannerMinutes:15,autonomousPlannerDailyLimit:200,autonomousPlannerStartHour:9,autonomousPlannerEndHour:23,videoAgentMinIntervalMinutes:20,videoAgentReadTargetPerRound:5,videoAgentPickTargetPerRound:5,autonomousSocialAttentionDailyLimit:24,socialAutoSend:false}
const plan=(c,extra={})=>{
 const {revision,pace,budget}=lifeSettingsV2(c)
 return planLifeSettingsV2(c,{schemaVersion:2,revision,mode:c.lifeAgentMode,pace,previewOnly:true,
  advanced:{minutes:budget.minutes,dailyLimit:budget.dailyLimit},schedule:{windows:budget.windows},...extra})
}
test('ordinary daily budget above 288 is accepted, projected, restored, and old saved lively values remain unchanged',()=>{
 const old={...cfg,autonomousPlannerMinutes:10,autonomousPlannerDailyLimit:250,autonomousSocialAttentionDailyLimit:240,videoAgentMinIntervalMinutes:15,videoAgentReadTargetPerRound:8}
 assert.equal(lifeSettingsV2(old).pace,'legacy-lively-250')
 assert.deepEqual(plan(old).patch,{})
 const lively=plan(old,{pace:'lively',paceSelected:true})
 assert.equal(lively.patch.autonomousPlannerDailyLimit,720)
 for(const dailyLimit of [289,300,99999,Number.MAX_SAFE_INTEGER]){
  const r=plan(cfg,{pace:'custom',advanced:{minutes:10,dailyLimit}})
  const saved={...cfg,...r.patch}
  assert.equal(r.after.budget.dailyLimit,dailyLimit)
  assert.equal(projectLifeSettings(saved).budget.decisionsPerDay,dailyLimit)
  assert.equal(planBackupLifeSettings(cfg,saved).patch.autonomousPlannerDailyLimit,dailyLimit)
 }
 for(const dailyLimit of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>plan(cfg,{pace:'custom',advanced:{minutes:10,dailyLimit}}),/每日模型额度/)
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 assert.doesNotMatch(html.match(/<input[^>]+id="life-v2-limit"[^>]*>/)[0],/\bmax=/)
})
test('existing social attention setting is projected, independently previewed and explicitly confirmed without changing old saved value',()=>{
 const before=structuredClone(cfg)
 assert.equal(lifeSettingsV2(cfg).budget.socialAttentionDailyLimit,24)
 assert.equal(projectLifeSettings(cfg).budget.socialAttentionDailyLimit,24)
 assert.deepEqual(plan(cfg).patch,{})
 const preview=plan(cfg,{socialAttentionDailyLimit:288})
 assert.deepEqual(preview.patch,{autonomousSocialAttentionDailyLimit:288})
 assert.equal(preview.after.budget.socialAttentionDailyLimit,288)
 assert.equal(preview.after.pace,'custom')
 assert.deepEqual(cfg,before)
 assert.throws(()=>plan(cfg,{socialAttentionDailyLimit:288,previewOnly:false}),/明确确认/)
 assert.deepEqual(plan(cfg,{socialAttentionDailyLimit:288,previewOnly:false,confirm:'APPLY_LIFE_SETTINGS_V2'}).patch,preview.patch)
 const saved={...cfg,...preview.patch}
 assert.notEqual(lifeSettingsV2(cfg).revision,lifeSettingsV2(saved).revision)
 assert.throws(()=>plan(saved,{revision:lifeSettingsV2(cfg).revision,socialAttentionDailyLimit:0}),/旧设置已变化/)
 for(const value of [-1,2.5,'288',null,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>plan(cfg,{socialAttentionDailyLimit:value}),/非负安全整数/)
 assert.equal(plan(cfg,{socialAttentionDailyLimit:Number.MAX_SAFE_INTEGER}).after.budget.socialAttentionDailyLimit,Number.MAX_SAFE_INTEGER)
 assert.deepEqual(plan(cfg,{socialAttentionDailyLimit:0}).patch,{autonomousSocialAttentionDailyLimit:0})
 assert.deepEqual(plan({...cfg,lifeAgentMode:'off',autonomousPlannerEnabled:false},{socialAttentionDailyLimit:288}).patch,{autonomousSocialAttentionDailyLimit:288})
 const {autonomousSocialAttentionDailyLimit,...legacy}=cfg
 assert.equal(DEFAULT_LIFE_PACE.socialAttentionDailyLimit,150)
 assert.equal(lifeSettingsV2(legacy).budget.socialAttentionDailyLimit,150)
 assert.deepEqual(plan(legacy).patch,{})
 assert.deepEqual(planBackupLifeSettings(cfg,saved).patch,{autonomousSocialAttentionDailyLimit:288})
 assert.deepEqual(planBackupLifeSettings(cfg,legacy).patch,{})
 assert.deepEqual(planBackupLifeSettings(cfg,{...saved,autonomousSocialAttentionDailyLimit:1200}).patch,{autonomousSocialAttentionDailyLimit:1200})
 assert.throws(()=>planBackupLifeSettings(cfg,{...saved,autonomousSocialAttentionDailyLimit:-1}),/非负安全整数/)
})
test('social attention budget lives beside the daily decision budget and uses preview/confirmation; blank is not zero',async()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const pace=html.indexOf('class="life-pace-cards"'),social=html.indexOf('id="life-social-attention-setting"'),hours=html.indexOf('id="life-hours-card"')
 const daily=html.indexOf('id="life-v2-limit"'),video=html.indexOf('id="life-video-agent-interval-setting"')
 assert.ok(pace>=0&&pace<hours&&hours<daily&&daily<social&&social<video,'social budget follows daily decisions in advanced settings')
 const field=html.match(/<input[^>]+id="life-v2-social-limit"[^>]*>/g)
 assert.equal(field.length,1);assert.doesNotMatch(field[0],/\bmax=/)
 assert.doesNotMatch(html,/life-v2-social-recommended|设为 288（待保存）/)
 assert.doesNotMatch(js,/life-v2-social-recommended/)
 const start=js.indexOf('  const proposedLifeSettings='),end=js.indexOf('  const describeLifeDiff=',start)
 const ids={'life-v2-mode':'active','life-v2-pace':'natural','life-v2-video-min-interval':'20','life-v2-video-read-target':'5','life-v2-video-pick-target':'5','life-v2-social-limit':'24'}
 const elements=Object.fromEntries(Object.entries(ids).map(([id,value])=>[id,{value,dataset:{revision:lifeSettingsV2(cfg).revision},disabled:false}]))
 let requests=0
 const $=id=>elements[id]
 const result=vm.runInNewContext(js.slice(start,end)+'\n;proposedLifeSettings',{$,lifePaceExplicitlySelected:false,boundedInt:(id,min,max)=>{const n=Number($(id).value);assert.ok(n>=min&&n<=max&&Number.isInteger(n));return n},readLifeHours:()=>[{startHour:9,endHour:23}],paintLifeHours:()=>true,request:(path,body)=>{assert.equal(path,'/life-agent/settings-v2');requests++;return {plan:planLifeSettingsV2(cfg,body)}}})
 $('life-v2-social-limit').value='288'
 assert.equal(requests,0)
 assert.deepEqual((await result(true)).plan.patch,{autonomousSocialAttentionDailyLimit:288})
 assert.deepEqual((await result(false)).plan.patch,{autonomousSocialAttentionDailyLimit:288})
 $('life-v2-social-limit').value=''
 await assert.rejects(result(true),/请填写/)
 assert.equal(requests,2)
 $('life-v2-social-limit').value='0'
 assert.deepEqual((await result(true)).plan.patch,{autonomousSocialAttentionDailyLimit:0})
 $('life-v2-social-limit').value='1200'
 assert.deepEqual((await result(true)).plan.patch,{autonomousSocialAttentionDailyLimit:1200})
})
test('coverage is trace evidence, not inferred decision; actual trace list applies account scope and return-window limits',()=>{
 const dir=mkdtempSync(join(tmpdir(),'choice-coverage-'))
 try{
  let account='a'.repeat(16),time=Date.UTC(2026,11,19,12)
  const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>account,now:()=>time})
  const a=trace.begin({mode:'active'})
  a.step('model-input',{menuActions:['consider_inner_life','talk_to_owner'],text:'PRIVATE',...ownerContactGateEvidence({idleEligible:false,reason:'cooldown',silenceEligible:false,silenceReason:'PRIVATE_ID'})})
  a.step('model-call',{menuActions:['consider_inner_life']})
  a.step('model-choice',{action:'consider_inner_life',code:'invalid-decision'})
  a.step('blocked',{menuActions:['talk_to_owner']})
  a.finish({state:'finished'})
  time+=1000
  const b=trace.begin({mode:'active'})
  b.step('model-choice',{action:'talk_to_owner',code:'valid'})
  b.step('model-choice',{action:'consider_inner_life',code:'valid'})
  b.finish({state:'finished'})
  const data=trace.list()
  assert.deepEqual(data.choiceCoverage,{retainedRuns:2,menuRecordRuns:1,latestOwnerGate:{at:time-1000,idle:'cooldown',silence:'unknown'},innerLife:{menuRecords:2,menuRuns:1,choiceRecords:1,choiceRuns:1},ownerContact:{menuRecords:1,menuRuns:1,choiceRecords:1,choiceRuns:1}})
  assert.equal(trace.list({limit:1}).choiceCoverage.innerLife.menuRecords,0)
  assert.equal(trace.list({limit:1}).choiceCoverage.innerLife.choiceRecords,1)
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE/)
  account='b'.repeat(16);assert.deepEqual(trace.list().choiceCoverage,projectLifeChoiceCoverage([]))
  const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
  const elems={'life-inner-coverage':{},'life-owner-coverage':{}}
  const render=vm.runInNewContext(js.slice(js.indexOf('  const renderLifeChoiceCoverage='),js.indexOf('  const renderLifeInnerReceipt='))+'\n;renderLifeChoiceCoverage',{$:id=>elems[id]})
  render(data.choiceCoverage);assert.match(elems['life-inner-coverage'].textContent,/菜单记录 2 次.*有效选择记录 1 次/);assert.match(elems['life-owner-coverage'].textContent,/自发闲聊 冷却中；自然续聊 原因未记录/)
  render(projectLifeChoiceCoverage([{steps:[{type:'model-input',menuActions:['talk_to_owner']}]}]))
  assert.match(elems['life-owner-coverage'].textContent,/未观察到有效选择，不代表拒绝/)
  render({...data.choiceCoverage,summarizedRuns:1,possiblyTruncatedRuns:2});assert.match(elems['life-inner-coverage'].textContent,/1 份长记录.*2 份旧记录可能截断/)
  render(null);assert.match(elems['life-owner-coverage'].textContent,/暂不可核验/)
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('only explicit preset selection replaces saved budget; paused and legacy callers stay compatible',()=>{
 assert.equal(lifeSettingsV2(cfg).pace,'custom')
 assert.equal(plan(cfg,{pace:'natural'}).after.budget.socialAttentionDailyLimit,24)
 for(const [pace,expected] of [['quiet',60],['natural',150],['lively',240]]){
  for(const config of [cfg,{...cfg,lifeAgentMode:'off',autonomousPlannerEnabled:false}]){
   const preview=plan(config,{pace,paceSelected:true})
   assert.equal(preview.after.pace,pace)
   assert.equal(preview.patch.autonomousSocialAttentionDailyLimit,expected)
   assert.equal(preview.after.mode,config.lifeAgentMode)
   assert.deepEqual(plan(config,{pace,paceSelected:true,previewOnly:false,confirm:'APPLY_LIFE_SETTINGS_V2'}).patch,preview.patch)
  }
 }
})

test('overall platform and local selections use the same preset, while keep and pause preserve the budget',()=>{
 for(const context of [{platform:true,autonomous:true,scope:'test-account',ready:true},{}]){
  const revision=overallLifeState(cfg,context).revision
  const body={profile:'natural',revision,previewOnly:true,allowLocalOwnerContact:false}
  assert.equal(overallLifePlan(cfg,body,context).patch.autonomousSocialAttentionDailyLimit,150)
  for(const life of ['keep','off'])assert.equal(overallLifePlan(cfg,{...body,selections:{life}},context).patch.autonomousSocialAttentionDailyLimit,undefined)
 }
 assert.equal(recommendFirstLifeSetup({pending:true,config:{lifeAgentMode:'off'},nativeUser:{autonomousSocialAttentionDailyLimit:24}}),false)
})

test('production pace control prefills a draft, then manual edit switches to custom without folding away the field',async()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const radios=[...html.matchAll(/<input type="radio" name="life-pace-card" value="(quiet|natural|lively)" data-social-limit="(\d+)">/g)]
 const map=Object.fromEntries(radios.map(([,value,socialLimit])=>[value,{value,dataset:{socialLimit}}]))
 const elements={};const $=id=>elements[id]??={value:'',dataset:{},addEventListener(name,fn){this[name]=fn}}
 $('life-v2-mode').value='active';$('life-v2-mode').dataset.revision=lifeSettingsV2(cfg).revision
 const start=js.indexOf('  const proposedLifeSettings=')
 const end=js.indexOf("  for(const id of ['life-v2-minutes'",start)
 const {chooseLifePace,proposedLifeSettings,describeLifeDiff}=vm.runInNewContext('let lifePaceExplicitlySelected=false;\n'+js.slice(start,end)+'\n;({chooseLifePace,proposedLifeSettings,describeLifeDiff})',{
  $,document:{querySelector(selector){return map[selector.match(/value="([a-z]+)"/)[1]]},querySelectorAll(){return []}},
  boundedInt:id=>Number($(id).value),readLifeHours:()=>[{startHour:9,endHour:23}],paintLifeHours:()=>true,
  request:(path,body)=>{assert.equal(path,'/life-agent/settings-v2');return {body,plan:planLifeSettingsV2(cfg,body)}}})
 for(const [pace,amount] of [['quiet',60],['natural',150],['lively',240]]){
  chooseLifePace(pace)
  assert.equal($('life-v2-social-limit').value,String(amount))
  const result=await proposedLifeSettings(true)
  assert.equal(result.body.socialAttentionDailyLimit,undefined,'preset values are chosen by the server')
  assert.equal(result.plan.patch.autonomousSocialAttentionDailyLimit,amount)
 }
 $('life-v2-social-limit').value='1200';$('life-v2-social-limit').input()
 assert.equal($('life-v2-pace').value,'custom')
 assert.equal($('life-settings-advanced').open,false)
 const {body,plan}=await proposedLifeSettings(false)
 assert.equal(body.confirm,'APPLY_LIFE_SETTINGS_V2')
 assert.equal(plan.after.budget.socialAttentionDailyLimit,1200)
 assert.match(describeLifeDiff(plan.changed),/社交契机考虑预算：24 → 1200 次\/日/)
})

test('former tiers preserve every saved value on hours-only updates and require a new selection for higher ceilings',()=>{
 for(const [pace,minutes,old,limit,social,video,reads,picks] of [
   ['quiet',30,160,240,60,30,3,3],['natural',15,200,480,150,20,5,5],['lively',10,300,720,240,15,8,5]]){
  const before={...cfg,autonomousPlannerMinutes:minutes,autonomousPlannerDailyLimit:old,autonomousSocialAttentionDailyLimit:social,
   videoAgentMinIntervalMinutes:video,videoAgentReadTargetPerRound:reads,videoAgentPickTargetPerRound:picks}
  assert.equal(lifeSettingsV2(before).pace,'legacy-287-'+pace)
  for(const name of [pace,'legacy-287-'+pace]){
   assert.deepEqual(plan(before,{pace:name,paceSelected:false,schedule:{startHour:8,endHour:23}}).patch,{autonomousPlannerStartHour:8})
  }
  const selected=plan(before,{pace,paceSelected:true})
  assert.deepEqual(selected.patch,{autonomousPlannerDailyLimit:limit,...(pace==='quiet'?{}:{autonomousPlannerMinutes:minutes+5})})
  assert.equal(selected.after.pace,pace)
  assert.equal(planBackupLifeSettings({...before,...selected.patch},before).patch.autonomousPlannerDailyLimit,old)
  assert.throws(()=>plan({...before,...selected.patch},{pace:'legacy-287-'+pace}),/旧版活跃度/)
  const paused={...before,lifeAgentMode:'off',autonomousPlannerEnabled:false}
  assert.deepEqual(plan(paused,{pace,paceSelected:false}).patch,{})
  assert.deepEqual(plan(paused,{pace,paceSelected:true}).patch,{autonomousPlannerDailyLimit:limit,...(pace==='quiet'?{}:{autonomousPlannerMinutes:minutes+5})})
  assert.equal(lifeSettingsV2({...before,videoAgentMinIntervalMinutes:47}).pace,'custom')
 }
})

test('dev.8 natural and lively remain selectable only as retained settings; explicit reselect applies dev.9 minutes',()=>{
 for(const [pace,oldMinutes,newMinutes,limit,social,video,reads] of [['natural',15,20,480,150,20,5],['lively',10,15,720,240,15,8]]){
   const c={...cfg,autonomousPlannerMinutes:oldMinutes,autonomousPlannerDailyLimit:limit,autonomousSocialAttentionDailyLimit:social,videoAgentMinIntervalMinutes:video,videoAgentReadTargetPerRound:reads,videoAgentPickTargetPerRound:5}
   const former='legacy-288-'+pace
   assert.equal(lifeSettingsV2(c).pace,former)
   for(const name of [former,pace])assert.deepEqual(plan(c,{pace:name,paceSelected:false,schedule:{startHour:8,endHour:23}}).patch,{autonomousPlannerStartHour:8})
   const chosen=plan(c,{pace,paceSelected:true});assert.deepEqual(chosen.patch,{autonomousPlannerMinutes:newMinutes});assert.equal(chosen.after.pace,pace)
 }
})
