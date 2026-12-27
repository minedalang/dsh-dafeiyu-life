import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {lifeSettingsV2,planLifeSettingsV2,inLifeActivityWindow,nextLifeActivityWindow,planBackupLifeSettings,assertLegacyLifeSettingsPatchCompatible} from '../lib/life-settings-control.mjs'
const config=()=>({masterEnabled:true,lifeAgentMode:'active',peakValley:false,autonomousPlannerEnabled:true,
  autonomousPlannerMinutes:15,autonomousPlannerDailyLimit:720,autonomousPlannerStartHour:9,autonomousPlannerEndHour:23,
  videoAgentMinIntervalMinutes:15,videoAgentReadTargetPerRound:8,videoAgentPickTargetPerRound:5,autonomousSocialAttentionDailyLimit:240,socialAutoSend:true})
const plan=(cfg,rest={})=>planLifeSettingsV2(cfg,{schemaVersion:2,mode:'active',pace:'lively',revision:lifeSettingsV2(cfg).revision,previewOnly:true,...rest})
test('independent hours change leaves lively pace and Video Agent unchanged',()=>{
 const c=config(),before=structuredClone(c)
 const r=plan(c,{schedule:{startHour:7,endHour:21}})
 assert.deepEqual(r.patch,{autonomousPlannerStartHour:7,autonomousPlannerEndHour:21})
 assert.equal(r.after.pace,'lively')
 assert.deepEqual(c,before)
})
test('saved legacy 250-call pace retains its exact cap when only hours change',()=>{
 const c={...config(),autonomousPlannerMinutes:10,autonomousPlannerDailyLimit:250},before=structuredClone(c)
 const current=lifeSettingsV2(c)
 assert.equal(current.pace,'legacy-lively-250')
 const r=plan(c,{pace:current.pace,schedule:{startHour:7,endHour:21}})
 assert.deepEqual(r.patch,{autonomousPlannerStartHour:7,autonomousPlannerEndHour:21})
 assert.equal(r.after.pace,'legacy-lively-250')
 assert.equal(r.after.budget.dailyLimit,250)
 assert.deepEqual(c,before)
})
test('quiet/natural/lively preset changes never overwrite the owner-chosen hours',()=>{
 const c=config()
 for(const pace of ['quiet','natural','lively']){
   const r=plan(c,{pace,paceSelected:true,schedule:{startHour:7,endHour:21}})
   assert.equal(r.patch.autonomousPlannerStartHour,7)
   assert.equal(r.patch.autonomousPlannerEndHour,21)
   assert.equal(r.after.pace,pace)
 }
})
test('overnight window and full-day are supported while ambiguous equal hours are refused',()=>{
 const c=config()
 assert.deepEqual(plan(c,{schedule:{startHour:20,endHour:2}}).patch,{
  autonomousPlannerStartHour:20,autonomousPlannerEndHour:2})
 assert.deepEqual(plan(c,{schedule:{startHour:0,endHour:24}}).patch,{
  autonomousPlannerStartHour:0,autonomousPlannerEndHour:24})
 assert.throws(()=>plan(c,{schedule:{startHour:9,endHour:9}}),/不能相同/)
})
test('schedule can be saved even while Life is paused; not activating or granting permissions',()=>{
 const c=config()
 const r=plan(c,{mode:'off',schedule:{startHour:11,endHour:20}})
 assert.deepEqual(r.patch,{lifeAgentMode:'off',autonomousPlannerEnabled:false,
  autonomousPlannerStartHour:11,autonomousPlannerEndHour:20})
 assert.equal(Object.hasOwn(r.patch,'socialAutoSend'),false)
})
test('legacy callers without schedule retain existing time; old custom advanced still works',()=>{
 const c=config()
 assert.equal(Object.hasOwn(plan(c,{pace:'quiet'}).patch,'autonomousPlannerStartHour'),false)
 const r=plan(c,{pace:'custom',advanced:{minutes:80,dailyLimit:15,startHour:3,endHour:22}})
 assert.deepEqual([r.patch.autonomousPlannerStartHour,r.patch.autonomousPlannerEndHour],[3,22])
})
test('custom mode accepts separate window and rejects contradictory legacy window',()=>{
 const c=config()
 const advanced={minutes:70,dailyLimit:20}
 const r=plan(c,{pace:'custom',advanced,schedule:{startHour:5,endHour:20}})
 assert.equal(r.patch.autonomousPlannerStartHour,5)
 assert.equal(r.patch.autonomousPlannerEndHour,20)
 assert.throws(()=>plan(c,{pace:'custom',advanced:{...advanced,startHour:8,endHour:20},schedule:{startHour:5,endHour:20}}),/不一致/)
})
test('time input strict validation and revision/explicit confirmation remain in force',()=>{
 const c=config()
 for(const schedule of [null,{},[],{startHour:'7',endHour:22},{startHour:-1,endHour:23},{startHour:9,endHour:25}])
  assert.throws(()=>plan(c,{schedule}),/格式|整数/)
 assert.throws(()=>plan(c,{schedule:{startHour:2,endHour:3},revision:'stale'}),/旧设置已变化/)
 assert.throws(()=>plan(c,{schedule:{startHour:2,endHour:3},previewOnly:false}),/明确确认/)
 assert.deepEqual(plan(c,{schedule:{startHour:2,endHour:3},previewOnly:false,confirm:'APPLY_LIFE_SETTINGS_V2'}).patch,
  {autonomousPlannerStartHour:2,autonomousPlannerEndHour:3})
})
test('UI controls are below all pace cards, above advanced panel, and one each',()=>{
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 assert.ok(html.indexOf('class="life-pace-cards"')<html.indexOf('id="life-hours-card"'))
 assert.ok(html.indexOf('id="life-hours-card"')<html.indexOf('id="life-settings-advanced"'))
 for(const id of ['life-v2-start','life-v2-end','life-hours-display','life-hours-timeline','life-hours-pending'])
  assert.equal((html.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,id)
 assert.match(js,/schedule:\{windows:readLifeHours\(\)\}/)
 assert.match(js,/life-hours-count.*life-hours-start-3.*addEventListener\('input',paintLifeHours\)/)
 assert.match(js,/for\(const id of \['life-v2-minutes','life-v2-limit'\]\)/)
 assert.doesNotMatch(js,/\['life-v2-minutes','life-v2-limit','life-v2-start','life-v2-end'\]/)
})

test('部分匹配生活预设须显示自定义；保存时段不覆盖已保存的视频参数',()=>{
 for(const [key,value] of [['videoAgentMinIntervalMinutes',17],['videoAgentReadTargetPerRound',7],['videoAgentPickTargetPerRound',4]]){
  const c={...config(),[key]:value},v=lifeSettingsV2(c);
  assert.equal(v.pace,'custom');
  const r=plan(c,{pace:v.pace,advanced:{minutes:v.budget.minutes,dailyLimit:v.budget.dailyLimit},
    videoAgentMinIntervalMinutes:v.budget.videoAgentMinIntervalMinutes,videoAgentReadTargetPerRound:v.budget.videoAgentReadTargetPerRound,videoAgentPickTargetPerRound:v.budget.videoAgentPickTargetPerRound,
    schedule:{startHour:7,endHour:21}});
  assert.deepEqual(r.patch,{autonomousPlannerStartHour:7,autonomousPlannerEndHour:21});
  assert.equal(r.after.pace,'custom');assert.equal(c[key],value);
 }
})

test('three daily windows round-trip, respect gaps and overnight, retain legacy single-window compatibility',()=>{
 const c=config(),windows=[{startHour:8,endHour:10},{startHour:12,endHour:14},{startHour:21,endHour:2}];
 const r=plan(c,{schedule:{windows}}),saved={...c,...r.patch};
 assert.deepEqual(r.after.budget.windows,windows);
 for(const h of [0,1,8,9,12,13,21,23])assert.equal(inLifeActivityWindow(saved,new Date(2026,11,9,h).getTime()),true,h);
 for(const h of [2,7,10,11,14,20])assert.equal(inLifeActivityWindow(saved,new Date(2026,11,9,h).getTime()),false,h);
 assert.equal(nextLifeActivityWindow(saved,new Date(2026,11,9,10,30).getTime()),new Date(2026,11,9,12).getTime());
 assert.equal(nextLifeActivityWindow(saved,new Date(2026,11,9,2).getTime()),new Date(2026,11,9,8).getTime());
 assert.equal(planBackupLifeSettings(c,saved).patch.autonomousPlannerActivityWindows,JSON.stringify(windows));
 assert.equal(planBackupLifeSettings(saved,c).patch.autonomousPlannerActivityWindows,'[]');
 assert.equal(plan(saved,{schedule:{startHour:9,endHour:23}}).patch.autonomousPlannerActivityWindows,'[]');
 assert.throws(()=>assertLegacyLifeSettingsPatchCompatible({...saved,lifeAgentMode:'off'},{autonomousPlannerActivityWindows:'bad'}),/统一生活设置/);
 assert.equal(inLifeActivityWindow({...saved,autonomousPlannerActivityWindows:'bad'},new Date(2026,11,9,9).getTime()),false);
});
test('reject more than three windows, overlap including midnight, and inconsistent old fields',()=>{
 const c=config(),a={startHour:8,endHour:10},b={startHour:12,endHour:14},d={startHour:21,endHour:2};
 for(const windows of [[],[a,b,d,{startHour:16,endHour:18}],[a,{startHour:9,endHour:11}],[d,{startHour:1,endHour:3}]])assert.throws(()=>plan(c,{schedule:{windows}}),/时段/);
 const r=plan(c,{pace:'custom',advanced:{minutes:10,dailyLimit:250,startHour:8,endHour:10},schedule:{windows:[a,b,d]}});
 assert.deepEqual(r.after.budget.windows,[a,b,d]);
});


test('all three activity windows use matching range inputs and live output labels; quota details are folded',()=>{
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8');
 for(const n of [2,3])for(const edge of ['start','end']){assert.match(html,new RegExp(`id="life-hours-${edge}-${n}" type="range"`));assert.match(html,new RegExp(`id="life-hours-${edge}-value-${n}" for="life-hours-${edge}-${n}"`))}
 assert.match(html,/<details class="life-usage-details">/);assert.match(html,/id="life-decision-social-progress"/);
})
