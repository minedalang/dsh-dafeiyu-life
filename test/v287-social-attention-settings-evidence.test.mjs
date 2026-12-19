import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import vm from 'node:vm'
import {lifeSettingsV2,planLifeSettingsV2,planBackupLifeSettings} from '../lib/life-settings-control.mjs'
import {projectLifeSettings} from '../lib/life-settings-projection.mjs'
import {createLifeDecisionTrace,projectLifeChoiceCoverage,ownerContactGateEvidence} from '../lib/life-decision-trace.mjs'
const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,peakValley:false,autonomousPlannerMinutes:15,autonomousPlannerDailyLimit:200,autonomousPlannerStartHour:9,autonomousPlannerEndHour:23,videoAgentMinIntervalMinutes:20,videoAgentReadTargetPerRound:5,videoAgentPickTargetPerRound:5,autonomousSocialAttentionDailyLimit:24,socialAutoSend:false}
const plan=(c,extra={})=>planLifeSettingsV2(c,{schemaVersion:2,revision:lifeSettingsV2(c).revision,mode:c.lifeAgentMode,pace:lifeSettingsV2(c).pace,previewOnly:true,...extra})
test('existing social attention setting is projected, independently previewed and explicitly confirmed without changing old saved value',()=>{
 const before=structuredClone(cfg)
 assert.equal(lifeSettingsV2(cfg).budget.socialAttentionDailyLimit,24)
 assert.equal(projectLifeSettings(cfg).budget.socialAttentionDailyLimit,24)
 assert.deepEqual(plan(cfg).patch,{})
 const preview=plan(cfg,{socialAttentionDailyLimit:288})
 assert.deepEqual(preview.patch,{autonomousSocialAttentionDailyLimit:288})
 assert.equal(preview.after.budget.socialAttentionDailyLimit,288)
 assert.equal(preview.after.pace,'natural')
 assert.deepEqual(cfg,before)
 assert.throws(()=>plan(cfg,{socialAttentionDailyLimit:288,previewOnly:false}),/明确确认/)
 assert.deepEqual(plan(cfg,{socialAttentionDailyLimit:288,previewOnly:false,confirm:'APPLY_LIFE_SETTINGS_V2'}).patch,preview.patch)
 const saved={...cfg,...preview.patch}
 assert.notEqual(lifeSettingsV2(cfg).revision,lifeSettingsV2(saved).revision)
 assert.throws(()=>plan(saved,{revision:lifeSettingsV2(cfg).revision,socialAttentionDailyLimit:0}),/旧设置已变化/)
 for(const value of [-1,289,2.5,'288',null])assert.throws(()=>plan(cfg,{socialAttentionDailyLimit:value}),/0～288/)
 assert.deepEqual(plan(cfg,{socialAttentionDailyLimit:0}).patch,{autonomousSocialAttentionDailyLimit:0})
 assert.deepEqual(plan({...cfg,lifeAgentMode:'off',autonomousPlannerEnabled:false},{socialAttentionDailyLimit:288}).patch,{autonomousSocialAttentionDailyLimit:288})
 const {autonomousSocialAttentionDailyLimit,...legacy}=cfg
 assert.equal(lifeSettingsV2(legacy).budget.socialAttentionDailyLimit,24)
 assert.deepEqual(plan(legacy).patch,{})
 assert.deepEqual(planBackupLifeSettings(cfg,saved).patch,{autonomousSocialAttentionDailyLimit:288})
 assert.deepEqual(planBackupLifeSettings(cfg,legacy).patch,{})
 assert.throws(()=>planBackupLifeSettings(cfg,{...saved,autonomousSocialAttentionDailyLimit:289}),/0～288/)
})
test('social attention budget is edited in advanced life settings and saved through the existing preview/confirmation flow; blank is not zero',async()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const advanced=html.indexOf('id="life-settings-advanced"'),social=html.indexOf('id="life-social-attention-setting"'),runtime=html.indexOf('class="life-runtime-meter"')
 assert.ok(advanced>=0&&social>advanced&&runtime<social,'social budget belongs in advanced life settings, outside the runtime meter')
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
  render(null);assert.match(elems['life-owner-coverage'].textContent,/暂不可核验/)
 }finally{rmSync(dir,{recursive:true,force:true})}
})
