import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createAutonomousPlanner,__test} from '../lib/autonomous-planner.mjs'
import {createPlannerRunLease,withPlannerLedgerLock} from '../lib/life-planner-atomic.mjs'
import {explicitManagementIntent} from '../lib/management-host-auth.mjs'
const at=new Date(2026,11,6,12).getTime(),day=__test.day(at),scope='a'.repeat(16)
const temp=async fn=>{const dir=mkdtempSync(join(tmpdir(),'life-budget-reset-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
function fixture(dir){
 let now=at,calls=0
 const row={...__test.blank(),willingnessBillingVersion:2,day,runs:7,lifeRuns:4,socialRuns:3,willingnessRuns:5,
   lastAt:at-60_000,lastResult:'verified',lastError:'old failure',lastAccountTag:scope,
   recent:[{at:at-60_000,accountTag:scope,action:'skip',result:'voluntary-rest'}],
   modelInputChars:120,modelOutputChars:48,modelRetryAt:at+60000,modelFailureStreak:1,modelFailureCode:'network'}
 const file=join(dir,'autonomous-planner.json')
 __test.save(dir,row)
 const create=()=>createAutonomousPlanner({dataDir:dir,getConfig:()=>({masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerDailyLimit:4,autonomousSocialAttentionDailyLimit:3,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}),getLifeAccountTag:()=>scope,now:()=>now,
   getTodos:()=>[],invokeModel:async()=>{calls++;return '{"action":"skip"}'},executeRead:async()=>({ok:false}),updateTodo:()=>{},reflect:async()=>({ok:false})})
 return {planner:create(),create,row,file,read:()=>JSON.parse(readFileSync(file,'utf8')),setTime:x=>now=x,get calls(){return calls}}
}
const reset=(planner,route,used,extra={})=>planner.resetDailyBudget({route,day,used,confirm:true,...extra})
test('owner reset clears exactly one reservation lane and shared count, preserving history, actual call diagnostics, backoff and willingness',()=>temp(dir=>{
 const f=fixture(dir)
 const before=f.read()
 const life=reset(f.planner,'life',4)
 assert.deepEqual(life,{ok:true,changed:true,route:'life',day,previous:4,runs:3,lifeRuns:0,socialRuns:3,modelCalled:false})
 assert.deepEqual(f.read(),{...before,runs:3,lifeRuns:0})
 assert.equal(f.create().status().lifeRuns,0,'persisted across planner instance')
 const social=reset(f.planner,'social',3)
 assert.deepEqual(social,{ok:true,changed:true,route:'social',day,previous:3,runs:0,lifeRuns:0,socialRuns:0,modelCalled:false})
 assert.deepEqual(f.read(),{...before,runs:0,lifeRuns:0,socialRuns:0})
 assert.equal(reset(f.planner,'social',0).changed,false)
 assert.equal(f.calls,0)
}))
test('stale usage, wrong day, invalid route or confirmation, and inconsistent ledger preserve the file',()=>temp(dir=>{
 const f=fixture(dir),original=readFileSync(f.file)
 for(const [route,used,extra,reason] of [
  ['life',3,{},'budget-reset-stale'],['life',4,{day:'2026-11-05'},'budget-reset-stale'],
  ['willingness',5,{},'invalid-budget-reset'],['life',4,{confirm:false},'invalid-budget-reset'],
  ['social','3',{},'invalid-budget-reset']]){
  assert.equal(reset(f.planner,route,used,extra).reason,reason)
  assert.deepEqual(readFileSync(f.file),original)
 }
 f.setTime(at+86400000)
 assert.equal(reset(f.planner,'life',4).reason,'budget-reset-stale')
 assert.deepEqual(readFileSync(f.file),original)
 f.setTime(at);__test.save(dir,{...f.row,runs:5})
 const inconsistent=readFileSync(f.file)
 assert.equal(reset(f.planner,'life',4).reason,'budget-ledger-inconsistent')
 assert.deepEqual(readFileSync(f.file),inconsistent)
}))
test('held run lease and ledger lock block reset, including an abandoned lease without recovery',()=>temp(dir=>{
 const f=fixture(dir),before=readFileSync(f.file)
 const other=createPlannerRunLease({dataDir:dir,now:()=>at}),active=other.acquire()
 assert.ok(active.ok)
 assert.equal(reset(f.planner,'life',4).reason,'planner-already-running')
 assert.deepEqual(readFileSync(f.file),before)
 assert.ok(other.release(active).ok)
 withPlannerLedgerLock(dir,()=>{
  assert.equal(reset(f.planner,'social',3).ok,false)
  assert.deepEqual(readFileSync(f.file),before)
 },{now:()=>at})
 const folder=join(dir,'autonomous-planner-run.lock'),owner=join(folder,'owner.json')
 mkdirSync(folder);writeFileSync(owner,JSON.stringify({version:1,kind:'autonomous-planner-run.lock',token:'123e4567-e89b-12d3-a456-426614174000',pid:2147483640,at}))
 const leaseBefore=readFileSync(owner)
 assert.equal(reset(f.planner,'life',4).reason,'planner-lock-review-required')
 assert.deepEqual(readFileSync(owner),leaseBefore)
 assert.deepEqual(readFileSync(f.file),before)
 assert.equal(f.calls,0)
}))
test('the real owner HTTP branch rejects cross-site, unconfirmed and maintenance requests and forwards only confirmed lane',()=>temp(async dir=>{
 const f=fixture(dir),source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf("    if(req.method==='POST'&&path==='/api/bili-duty/autonomous-planner/reset-budget')")
 const end=source.indexOf('    // 大肥鱼主 Session：只看',start)
 assert.ok(start>0&&end>start)
 const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor
 const invoke=new AsyncFunction('req','res','path','explicitManagementIntent','readBackupBody','instanceWork','disasterPending','migrationPending','autonomousPlanner','sendJson','log',source.slice(start,end))
 const req=(body,{origin='http://127.0.0.1:1234',maintenance=false}={})=>invoke({method:'POST',headers:{host:'127.0.0.1:1234',origin}},null,'/api/bili-duty/autonomous-planner/reset-budget',explicitManagementIntent,async(_req,max)=>{assert.equal(max,2048);return body},{isClosed:()=>false},()=>maintenance,()=>false,f.planner,(_res,status,value)=>({status,value}),()=>{})
 const body={route:'social',day,used:3,confirm:true}
 assert.equal((await req(body,{origin:'https://other.test'})).status,403)
 assert.equal((await req({...body,confirm:false})).status,400)
 assert.equal((await req(body,{maintenance:true})).status,409)
 assert.equal(f.read().socialRuns,3)
 assert.equal((await req(body)).status,200)
 assert.equal(f.read().socialRuns,0)
 assert.equal((await req(body)).status,409)
 assert.equal(f.read().lifeRuns,4)
}))
test('production console reset handler confirms, sends exact selected used and refreshes; cancel and stale response never zero UI',async()=>{
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 for(const id of ['life-reset-ordinary','life-reset-social'])assert.match(html,new RegExp('id="'+id+'"[^>]*disabled>重置'))
 const start=js.indexOf('  let lifeBudgetSnapshot=null'),end=js.indexOf('  const refreshLifeDecisionMeter=',start)
 const a=js.indexOf('  const resetLifeDailyBudget=',end),b=js.indexOf('  let lifeHoursSaved=',a)
 assert.ok(start>0&&end>start&&a>end&&b>a)
 const btns=Object.fromEntries(['life-reset-ordinary','life-reset-social'].map(id=>[id,{disabled:true,addEventListener(){}}]))
 let confirmed=false,fail=false,refreshes=0,requests=[],messages=[]
 const fn=new Function('$','confirmAction','request','message','refreshLifeDecisionMeter','mobileViewOnly','guidePreview','mobileDesktopHint',js.slice(start,end)+js.slice(a,b)+'\nreturn {resetLifeDailyBudget,setSnapshot(x){lifeBudgetSnapshot=x;paintLifeBudgetResetButtons()}}')
 let handler
 handler=fn(id=>btns[id],async()=>confirmed,async(path,body)=>{requests.push({path,body});if(fail)throw Error('budget-reset-stale');return {ok:true,route:body.route,day:body.day,changed:true}},(...args)=>messages.push(args),async()=>{refreshes++;handler.setSnapshot({day,life:4,social:2,busy:false})},false,false,'desktop-only')
 handler.setSnapshot({day,life:4,social:3,busy:false})
 assert.equal(btns['life-reset-ordinary'].disabled,false)
 await handler.resetLifeDailyBudget('social')
 assert.equal(requests.length,0);assert.equal(refreshes,0)
 confirmed=true;await handler.resetLifeDailyBudget('social')
 assert.deepEqual(requests,[{path:'/autonomous-planner/reset-budget',body:{route:'social',day,used:3,confirm:true}}])
 assert.equal(refreshes,1)
 fail=true;await handler.resetLifeDailyBudget('life')
 assert.equal(refreshes,2);assert.deepEqual(messages.at(-1),['budget-reset-stale',true])
 handler.setSnapshot({day,life:4,social:3,busy:true})
 assert.equal(btns['life-reset-social'].disabled,true)
 await handler.resetLifeDailyBudget('social');assert.equal(requests.length,2)
})

test('life meter distinguishes remaining reservations, depleted, disabled and unverified ledgers',async()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const source=js.slice(js.indexOf('  let lifeBudgetSnapshot=null'),js.indexOf("  $('life-decision-refresh').addEventListener"))
 const fields={},$=id=>fields[id]??={}
 let limit=480,used=251,broken=false
 const request=async path=>{
  if(broken)throw Error('offline')
  if(path==='/life-agent/settings-v2')return {settings:{budget:{dailyLimit:limit}}}
  if(path==='/autonomous-planner')return {ok:true,day,lifeRuns:used,runs:used,socialRuns:0,runLease:{ok:true}}
  return {daily:{available:true,behaviorDecision:253}}
 }
 const refresh=new Function('$','request','mobileViewOnly','guidePreview',source+'\nreturn refreshLifeDecisionMeter')($,request,false,false)
 for(const [n,count,expected] of [[480,251,'251 / 480 · 余 229'],[200,200,'200 / 200 · 已用尽'],[160,200,'200 / 160 · 已用尽'],[0,0,'0 / 0 · 已停用'],[null,1,'暂不可核验'],[480,null,'暂不可核验']]){
  limit=n;used=count;await refresh()
  assert.equal($('life-decision-usage').textContent,expected)
  assert.equal($('life-call-behavior').textContent,'253')
 }
 broken=true;await refresh()
 assert.equal($('life-decision-usage').textContent,'无法读取模型预约')
 assert.equal($('life-reset-ordinary').disabled,true)
})
