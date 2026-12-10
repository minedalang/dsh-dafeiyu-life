import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createOwnerTodoFollowup} from '../lib/owner-todo-followup.mjs'

const T=Date.parse('2026-11-03T13:00:00Z'),UID='210228238',BV='BV1abc234567'
const defaults=()=>({masterEnabled:true,ownerTodoCompletionFollowupEnabled:true,dmOwnerUid:UID,
  ownerTodoFollowupQuietEnabled:false,ownerTodoFollowupCooldownMinutes:0,ownerTodoFollowupMinIntervalMinutes:0})
const task=(id,mid)=>({id,type:'watch_video',bvid:BV,title:'大肥鱼翻唱的视频资料',sourceKey:`manual:${id}`,
  origin:{kind:'owner-dm',uid:UID,messageId:mid}})
const space=async(fn)=>{const dir=mkdtempSync(join(tmpdir(),'dsh-followup-debug-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
const ledger=dir=>JSON.parse(readFileSync(join(dir,'owner-todo-followups.json'),'utf8'))

test('正常检查遵守延期，DEBUG 单条直接重新询问：选择联系后真实发送一次，重复调试不会重发',()=>space(async dir=>{
 let calls=0,sent=[]
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>T,hourOf:()=>13,
   chooseReply:()=>{calls++;return calls===1?{decision:'defer',voluntary:true}:{decision:'reply',text:'我找到了一些和你提到的歌曲有关的公开资料。'}},
   send:async row=>{sent.push(row);return {ok:true}}})
 assert.equal(f.queue(task('one','msg1'),{ok:true}).queued,true)
 assert.equal((await f.tick()).skipped,'鱼鱼选择延期');assert.equal(calls,1)
 assert.ok(f.status().recent[0].nextEligibleAt>T)
 assert.equal((await f.tick()).skipped,'鱼鱼选择延期，等待下次考虑');assert.equal(calls,1)
 const key=f.status().recent[0].key
 const res=await f.debugReconsider(key)
 assert.equal(res.status,'sent');assert.equal(res.debug,true);assert.equal(res.targetKey,key)
 assert.equal(res.decision,'reply');assert.equal(calls,2);assert.equal(sent.length,1)
 assert.equal(f.status().recent[0].lastDecisionMode,'debug')
 assert.match((await f.debugReconsider(key)).skipped,/不是可处理的 pending/)
 assert.equal(sent.length,1)
}))

test('DEBUG 连续延期不增加普通轮次的 attempts，也不永久跳过 pending',()=>space(async dir=>{
 let calls=0
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>T,hourOf:()=>13,
   chooseReply:()=>{calls++;return {decision:'defer',modelInvoked:true,voluntary:true}},send:()=>{throw Error('no send expected')}})
 f.queue(task('a','m1'),{ok:true})
 assert.equal((await f.tick()).skipped,'鱼鱼选择延期')
 const before=ledger(dir).items[0].attempts
 for(let i=0;i<4;i++){
   const r=await f.debugReconsider(f.status().recent[0].key)
   assert.equal(r.decision,'defer');assert.equal(r.modelInvoked,true)
   assert.equal(f.status().recent[0].status,'pending')
 }
 assert.equal(calls,5);assert.equal(ledger(dir).items[0].attempts,before)
 assert.ok(f.status().recent[0].nextEligibleAt>=T+6*3600_000)
}))

test('DEBUG 只考虑指定原请求；目标不存在/不是 pending 不会转而触发另一条',()=>space(async dir=>{
 const tried=[],sent=[]
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>T,hourOf:()=>13,
  chooseReply:row=>{tried.push(row.taskId);return {decision:'reply',text:'我已经查阅了公开视频的公开资料。'}},
  send:async row=>{sent.push(row);return {ok:true}}})
 f.queue(task('a','m1'),{ok:true});f.queue(task('b','m2'),{ok:true})
 assert.match((await f.debugReconsider('')).skipped,/多条待回访/)
 assert.match((await f.debugReconsider('missing-key')).skipped,/不是可处理的 pending/)
 assert.equal(sent.length,0)
 const rowB=f.status().recent.find(x=>x.taskId==='b')
 assert.equal((await f.debugReconsider(rowB.key)).status,'sent')
 assert.deepEqual(tried,['b']);assert.equal(sent.length,1)
 assert.equal(f.status().recent.find(x=>x.taskId==='a').status,'pending')
}))

test('DEBUG 不绕过全局发送频率、授权开关、静默期和回执不确定的冻结',()=>space(async dir=>{
 let at=T,quiet=false,enabled=true,sends=0
 const f=createOwnerTodoFollowup({dataDir:dir,now:()=>at,hourOf:()=>quiet?23:13,
  getConfig:()=>({...defaults(),ownerTodoCompletionFollowupEnabled:enabled,ownerTodoFollowupQuietEnabled:quiet,
    ownerTodoFollowupDailyLimit:1}),
  chooseReply:()=>({decision:'reply',text:'我找到了一点公开视频资料。'}),
  send:async()=>{sends++;return {ok:sends!==1}}})
 f.queue(task('a','m1'),{ok:true})
 enabled=false;assert.equal((await f.debugReconsider('')).skipped,'disabled');assert.equal(sends,0)
 enabled=true;quiet=true;assert.equal((await f.debugReconsider('')).skipped,'quiet-hours');assert.equal(sends,0)
 quiet=false;assert.equal((await f.debugReconsider('')).status,'uncertain');assert.equal(sends,1)
 assert.equal((await f.debugReconsider('')).skipped,'empty');assert.equal(sends,1)
 // An independently completed request can still be checked. A separate confirmed
 // send fills the global quota, which DEBUG must preserve.
 f.queue(task('b','m2'),{ok:true})
 assert.equal((await f.debugReconsider('')).status,'sent');assert.equal(sends,2)
 f.queue(task('c','m3'),{ok:true})
 assert.equal((await f.debugReconsider('')).skipped,'全局24小时回访额度已用完');assert.equal(sends,2)
}))

test('DEBUG 没有可核验事实时不能被催成发送，同时应显示模型未实际运行',()=>space(async dir=>{
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>T,hourOf:()=>13,
  chooseReply:()=>({decision:'defer',modelInvoked:false,diagnosticReason:'缺少可核实的完成回执与可读经历；未调用模型'}),
  send:()=>{throw Error('cannot send without evidence')}})
 f.queue(task('a','m1'),{ok:true})
 const r=await f.debugReconsider(f.status().recent[0].key)
 assert.equal(r.decision,'defer');assert.equal(r.modelInvoked,false)
 assert.match(r.diagnosticReason,/未调用模型/)
 assert.equal(f.status().recent[0].lastModelInvoked,false)
 assert.match(f.status().recent[0].lastCheckReason,/缺少可核实/)
}))

test('管理中心有显式手动重新考虑入口、一次一条和确认，不改原到期检查',()=>{
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const ui=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 assert.match(host,/body\?\.action==='debug-reconsider'/)
 assert.match(host,/ownerTodoFollowup\.debugReconsider/)
 assert.match(ui,/id="owner-todo-followup-reconsider"/)
 assert.match(ui,/检查到期回访（不跳过延期）/)
 assert.match(js,/action:'debug-reconsider',key:row\.key/)
 assert.match(js,/action:'debug-reconsider'\}/)
 assert.match(js,/if\(!await confirmAction\(\{title:'请确认操作',description:'这会跳过延期时间/)
 assert.doesNotMatch(ui,/DEBUG/)
 assert.doesNotMatch(js,/DEBUG：|DEBUG 此条/)
})


test('dev.24 协作禁止回访与 DEBUG；旧代际的意愿不消费待办或发消息',()=>space(async dir=>{
 let mode={mode:'memory-foundation',revision:1},calls=0,sends=0,released=[]
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>T,hourOf:()=>13,
   getSessionIntegration:()=>mode,releaseDecision:p=>released.push(p),
   chooseReply:async()=>{calls++;if(calls===1){mode={mode:'memory-foundation',revision:3};mode={mode:'autonomous-life',revision:4}}
     return {decision:'reply',text:'我找到了一点公开视频资料。',lifeWillingnessProof:'proof'}},
   send:async()=>{sends++;return {ok:true}}})
 f.queue(task('a','m1'),{ok:true})
 assert.equal((await f.tick()).skipped,'session-integration-paused')
 assert.equal((await f.debugReconsider(f.status().recent[0].key)).skipped,'session-integration-paused')
 assert.equal(calls,0)
 mode={mode:'autonomous-life',revision:2}
 const before=ledger(dir).items[0]
 assert.equal((await f.tick()).skipped,'session-integration-paused')
 const after=ledger(dir).items[0]
 assert.equal(after.status,'pending');assert.equal(after.attempts,before.attempts)
 assert.equal(after.lastDecision,before.lastDecision);assert.deepEqual(released,['proof']);assert.equal(sends,0)
 assert.equal((await f.tick()).status,'sent');assert.equal(sends,1)
}))

test('dev.24 回访权限异步核验期间切换不消费待办、不误记未授权',()=>space(async dir=>{
 let mode={mode:'autonomous-life',revision:0},sends=0,released=0
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>T,hourOf:()=>13,
   getSessionIntegration:()=>mode,releaseDecision:()=>released++,
   chooseReply:()=>({decision:'reply',text:'我找到了一点公开视频资料。',lifeWillingnessProof:'proof'}),
   canContact:async()=>{mode={mode:'memory-foundation',revision:1};return false},send:async()=>{sends++;return {ok:true}}})
 f.queue(task('a','m1'),{ok:true})
 assert.equal((await f.tick()).skipped,'session-integration-paused')
 assert.equal(f.status().pending,1);assert.equal(sends,0);assert.equal(released,1)
}))

test('dev.24 回访明确本地拒绝才可恢复 pending；矛盾及未知回执冻结，已发送仍结算',async()=>{
 for(const [receipt,expected] of [
  [{ok:false,notAttempted:true,reason:'session-integration-paused'},'pending'],
  [{ok:false,notAttempted:true,reason:'session-integration-paused',receiptId:'contradiction'},'uncertain'],
  [{ok:false,notAttempted:true,reason:'session-integration-paused',attempted:true},'uncertain'],
  [{ok:false},'uncertain'],[{ok:true,receiptId:'verified'},'sent']])await space(async dir=>{
   let mode={mode:'autonomous-life',revision:0},sends=0,settled=0
   const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>T,hourOf:()=>13,
     getSessionIntegration:()=>mode,chooseReply:()=>({decision:'reply',text:'我找到了一点公开视频资料。'}),
     send:async()=>{sends++;mode={mode:'memory-foundation',revision:1};return receipt},onSent:()=>settled++})
   f.queue(task('a','m1'),{ok:true});await f.tick()
   assert.equal(ledger(dir).items[0].status,expected)
   assert.equal(settled,expected==='sent'?1:0)
   if(expected==='pending'){assert.equal(ledger(dir).items[0].startedAt,undefined);assert.equal(ledger(dir).items[0].lastDecision,undefined)}
   else{mode={mode:'autonomous-life',revision:2};await f.tick();assert.equal(sends,1)}
 })
})

// Independent budgets keep the original per-category ceiling. Neither a system
// defer nor a mixed sequence is evidence of repeated voluntary refusal.
for(const sequence of ['technical','expression','mixed'])test('回访结算：'+sequence+' 不冒充自主拒绝，保留原次数与等待边界',()=>space(async dir=>{
 let at=T,calls=0,sends=0
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>at,hourOf:()=>13,
  chooseReply:()=>{calls++
    if(sequence==='expression')return {decision:'defer',voluntary:false,modelInvoked:true,diagnosticReason:'未取得有依据的表达'}
    if(sequence==='mixed'&&calls===3)return {decision:'defer',voluntary:true,modelInvoked:true}
    throw Error('fixture-private-text')
  },send:()=>{sends++;return {ok:true}}})
 f.queue(task('a','m1'),{ok:true})
 const total=sequence==='mixed'?4:3
 for(let i=0;i<total;i++){
   const result=await f.tick(),row=ledger(dir).items[0]
   assert.equal(row.attempts,i+1);assert.equal(row.lastDecisionVoluntary,sequence==='mixed'&&i===2)
   assert.equal(row.technicalAttempts,sequence==='mixed'&&i>=2?i:i+1);assert.equal(row.voluntaryDeferrals||0,sequence==='mixed'&&i>=2?1:0)
   if(i<2)assert.equal(row.technicalRecovery.retryAt,at+6*3600_000)
   assert.equal(row.status,i===total-1?'skipped':'pending')
   assert.doesNotMatch(row.reason,/多次选择不联系|保持沉默|fixture-private-text/)
   assert.equal(result.voluntary,sequence==='mixed'&&i===2)
   if(i<total-1){assert.equal(row.nextAt,at+6*3600_000);assert.match((await f.tick()).skipped,sequence==='mixed'&&i===2?/鱼鱼选择延期/:/不代表自主延期/);assert.equal(calls,i+1);at+=6*3600_000}
   else assert.match(row.reason,/技术恢复次数上限/)
 }
 assert.equal((await f.tick()).skipped,'empty');assert.equal(calls,total);assert.equal(sends,0)
 assert.doesNotMatch(JSON.stringify(ledger(dir)),/fixture-private-text/)
}))

for(const voluntary of [false,true])test('回访终止事实与自主拒绝来源 '+voluntary,()=>space(async dir=>{
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>T,hourOf:()=>13,chooseReply:()=>({decision:'skip',voluntary}),send:()=>{throw Error('no send')}});
 f.queue(task('a','m1'),{ok:true});const result=await f.tick();const row=ledger(dir).items[0];assert.equal(row.status,'skipped');assert.equal(row.lastDecisionVoluntary,voluntary);assert.equal(result.voluntary,voluntary);assert.equal(row.reason.includes('鱼鱼自主决定'),voluntary);
}))

test('technical retry survives service restart, uses the original due time and settles only a real receipt',()=>space(async dir=>{
 let at=T,calls=0,sends=0
 const make=()=>createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>at,hourOf:()=>13,
   chooseReply:()=>{calls++;return calls===1?{decision:'defer',voluntary:false,modelInvoked:false,diagnosticReason:'model temporarily unavailable'}:{decision:'reply',text:'我找到了一些相关的公开视频资料。'}},
   send:async()=>{sends++;return {ok:true}}})
 let f=make();f.queue(task('a','m1'),{ok:true});await f.tick();const retry=ledger(dir).items[0].technicalRecovery.retryAt
 f=make();assert.equal(f.status().recent[0].technicalRetryAt,retry);assert.equal(f.status().recent[0].voluntaryDeferrals,0)
 at=retry-1;await f.tick();assert.equal(calls,1);assert.equal(sends,0)
 at=retry;assert.equal((await f.tick()).status,'sent');assert.equal(calls,2);assert.equal(sends,1)
 f=make();assert.equal(f.status().recent[0].technicalRetryAt,0);await f.tick();assert.equal(sends,1)
}))

test('共享 Life 竞争未选中不消耗任一恢复预算',()=>space(async dir=>{
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>T,hourOf:()=>13,chooseReply:()=>({decision:'defer',competitionDeferred:true,voluntary:false}),send:()=>{throw Error('no send')}})
 f.queue(task('a','m1'),{ok:true});const result=await f.tick(),row=ledger(dir).items[0];assert.equal(result.skipped,'life-opportunity-deferred');assert.equal(row.status,'pending');assert.equal(row.attempts||0,0);assert.equal(row.technicalAttempts||0,0);assert.equal(row.voluntaryDeferrals||0,0);assert.equal(row.technicalRecovery,undefined);assert.equal(row.nextAt,T+6*3600_000)
}))

test('两次自主延期加一次技术失败不会提前耗尽自主预算',()=>space(async dir=>{
 let at=T,calls=0
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:defaults,now:()=>at,hourOf:()=>13,chooseReply:()=>({decision:'defer',voluntary:++calls!==3}),send:()=>{throw Error('no send')}})
 f.queue(task('a','m1'),{ok:true});for(let i=0;i<4;i++){await f.tick();const row=ledger(dir).items[0];assert.equal(row.status,i===3?'skipped':'pending');assert.equal(row.technicalAttempts||0,i>=2?1:0);assert.equal(row.voluntaryDeferrals||0,i>=2?i:i+1);at+=6*3600_000}
 assert.match(ledger(dir).items[0].reason,/自主延期次数上限/)
}))
