import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,unlinkSync,utimesSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {currentReadReason} from '../lib/bili-http-diagnostics.mjs'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'
import {createBrowserNotificationHandoff} from '../lib/browser-notification-handoff.mjs'
import {createNotificationLifecycle} from '../lib/notification-receive-lifecycle.mjs'
import {createManagedReceiver} from '../tools/dev13-managed-browser-receive.mjs'

const minute=60_000
const dmCounts=(followUnread=0)=>({followUnread,unfollowUnread:0,dustbinUnread:0,unfollowPushUnread:0,dustbinPushUnread:0,bizFollowUnread:0,bizUnfollowUnread:0,customUnread:0})
const socialCounts=(replyCount=0,atCount=0,likeCount=0)=>({mode:'split',replyCount,atCount,replyAtTotal:replyCount+atCount,likeCount})
const wait=()=>new Promise(resolve=>setTimeout(resolve,12))
function fixture({dmUnread=dmCounts(),socialUnread=socialCounts(),notificationSource,getNotificationSource,getAccountGeneration=()=>0,continuationResult=null,bootstrapResult=null,runAutomatic,config={},listFloorMinutes=5}={}){
  const dir=mkdtempSync(join(tmpdir(),'bili-sentinel-scheduler-'));let now=1_800_000_000_000
  const counts=new Map(),lastReadAtByKind={},reasons=[];let blocked=false
  const budget={
    record(kind){reasons.push({kind,reason:currentReadReason()});counts.set(kind,(counts.get(kind)||0)+1);lastReadAtByKind[kind]=now},
    status(){return {blocked,retryAt:0,minuteLimit:30,hourLimit:450,minuteUsed:0,hourUsed:0,
      byKind:[...counts].map(([kind,hour])=>({kind,hour,minute:hour})),lastReadAtByKind:{...lastReadAtByKind},
      dmUnreadIntervalMinutes:5,dmListIntervalMinutes:listFloorMinutes,dmListNextAt:lastReadAtByKind['dm-list']?lastReadAtByKind['dm-list']+listFloorMinutes*minute:0,
      dmUnreadNextAt:lastReadAtByKind['dm-unread']?lastReadAtByKind['dm-unread']+5*minute:0,
      socialUnreadNextAt:lastReadAtByKind['social-unread']?lastReadAtByKind['social-unread']+5*minute:0,socialEndpoints:{}}}
  }
  let dmValue=structuredClone(dmUnread),socialValue=structuredClone(socialUnread),continuationDue=false,needsBootstrap=false,fastUid=''
  const dmCalls=[],commentCalls=[]
  const dm={
    async poll(options={}){dmCalls.push({...options});if(options.continuationOnly&&continuationResult)return continuationResult({budget,block:()=>{blocked=true}});if(options.fastUid||options.continuationOnly)budget.record('dm-messages');else budget.record('dm-list');return {ok:true,sent:0,failed:0,ignored:0,freshIncomingContacts:0}},
    activeFastUids(){return fastUid?[fastUid]:[]},
    nextFastUid({onlyUids}={}){const value=fastUid;if(onlyUids&&!onlyUids.has(value))return null;fastUid='';return value||null},
    hasDueContinuation(){return continuationDue},
    async needsBootstrap(){return bootstrapResult?bootstrapResult({block:()=>{blocked=true},budget}):needsBootstrap},
    status(){return {fast:{enabled:true,activeCount:0,nextIntervalSeconds:60,baseIntervalSeconds:60,checks:0}}},
  }
  const comments={async poll(options={}){commentCalls.push({...options});if(options.notifications)budget.record('mcp:bili_received_replies');if(options.mentions)budget.record('mcp:bili_received_at_and_likes');return {sent:0,failed:0,ignored:0}}}
  const scheduler=createInteractionScheduler({dm,comments,readBudget:budget,dataDir:dir,getAccountTag:()=> '0123456789abcdef',getAccountGeneration,notificationSource,getNotificationSource,...(runAutomatic?{runAutomatic}:{}),
    readPrivateUnread:async()=>{budget.record('dm-unread');return structuredClone(dmValue)},
    readSocialUnread:async()=>{budget.record('social-unread');return structuredClone(socialValue)},
    getConfig:()=>({masterEnabled:true,dmWatch:true,commentWatchReplies:true,commentAtEnabled:true,
      dmActivePollEnabled:true,dmActivePollSeconds:60,dmSentinelMinutes:5,socialSentinelMinutes:5,dmReconciliationMinutes:30,...config}),now:()=>now,logger:{error:()=>{}}})
  return {dir,scheduler,budget,dmCalls,commentCalls,reasons,unblock(){blocked=false},advance(ms){now+=ms},setDm(v){dmValue=structuredClone(v)},setSocial(v){socialValue=structuredClone(v)},setContinuation(v){continuationDue=v},setNeedsBootstrap(v){needsBootstrap=v},setFast(v){fastUid=v}}
}

test('冷启动只建立两类计数基线并各做一次安全详情基线',async()=>{
  const f=fixture();try{f.scheduler.start();await wait()
    assert.equal(f.budget.status().lastReadAtByKind['dm-unread']>0,true)
    assert.equal(f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length,1)
    assert.equal(f.budget.status().lastReadAtByKind['social-unread']||0,0)
    f.advance(15_001);await f.scheduler.tick()
    assert.equal(f.budget.status().lastReadAtByKind['social-unread']>0,true)
    assert.equal(f.commentCalls.length,1)
    assert.deepEqual(f.commentCalls[0],{notifications:true,mentions:true,top:false})
  }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('未读计数不变时不重复读取会话列表、评论回复或 @ 详情',async()=>{
  const f=fixture();try{
    f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick()
    const lists=f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length,comments=f.commentCalls.length
    f.advance(5*minute);await f.scheduler.tick();f.advance(15_001);await f.scheduler.tick()
    assert.equal(f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length,lists)
    assert.equal(f.commentCalls.length,comments)
    assert.equal(f.budget.status().byKind.find(x=>x.kind==='dm-unread').hour,2)
    assert.equal(f.budget.status().byKind.find(x=>x.kind==='social-unread').hour,2)
  }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('私信计数增加保留发现义务直到共享列表间隔；互动类别增加只读取对应详情',async()=>{
  const f=fixture({listFloorMinutes:10});try{
    f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick()
    const beforeDm=f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length
    f.setDm(dmCounts(1));f.advance(5*minute);await f.scheduler.tick()
    assert.equal(f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length,beforeDm)
    assert.equal(f.scheduler.status().sentinels.private.pending,true)
    const beforeComments=f.commentCalls.length
    f.setSocial(socialCounts(1,0,0));f.advance(5*minute);await f.scheduler.tick()
    f.advance(15_001);await f.scheduler.tick()
    assert.equal(f.commentCalls.length,beforeComments+1)
    assert.deepEqual(f.commentCalls.at(-1),{notifications:true,mentions:false,top:false})
    f.advance(25*minute);await f.scheduler.tick();assert.equal(f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length,beforeDm+1)
  }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('活跃私信定向检查与 Life 技术续办不触发全量会话列表',async()=>{
  const f=fixture();try{
    f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick()
    const listBefore=f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length
    f.setContinuation(true);await f.scheduler.tick()
    assert.equal(f.dmCalls.at(-1).continuationOnly,true)
    assert.equal(f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length,listBefore)
    f.setContinuation(false);f.setFast('123456')
    await f.scheduler.tick()
    assert.equal(f.dmCalls.at(-1).fastUid,'123456')
    assert.equal(f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length,listBefore)
  }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('哨兵读取失败时不会把计数当作零，也不会退回完整列表轮询',async()=>{
  const f=fixture();try{
    const scheduler=createInteractionScheduler({dm:{poll:async()=>{throw Error('should-not-run')},nextFastUid:()=>null,hasDueContinuation:()=>false},
      comments:{poll:async()=>{throw Error('should-not-run')}},readBudget:f.budget,dataDir:f.dir,getAccountTag:()=> '0123456789abcdef',
      readPrivateUnread:async()=>{f.budget.record('dm-unread');throw Error('HTTP 200 code=-509')},
      readSocialUnread:async()=>{f.budget.record('social-unread');throw Error('HTTP 200 code=-509')},
      getConfig:()=>({masterEnabled:true,dmWatch:true,commentWatchReplies:true,commentAtEnabled:true,dmActivePollEnabled:false}),
      now:()=>1_800_000_000_000,logger:{error:()=>{}}})
    scheduler.start();await wait();scheduler.stop()
    assert.equal(scheduler.status().sentinels.private.unread,null)
    assert.equal(scheduler.status().sentinels.private.pending,false)
    assert.equal(scheduler.status().checks.dm.lastResult,'error')
  }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('30 分钟一致性核对会在计数未变化时安排一次详情读取',async()=>{
  const f=fixture();try{f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick()
    const before=f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length
    f.advance(30*minute);await f.scheduler.tick()
    assert.equal(f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length,before+1)
  }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('30 分钟一致性核对同时覆盖互动通知详情，即使两个哨兵计数未变化',async()=>{
  const f=fixture();try{f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick()
    const before=f.commentCalls.length
    f.advance(30*minute);await f.scheduler.tick()
    f.advance(15_001);await f.scheduler.tick()
    assert.equal(f.commentCalls.length,before+1)
    assert.deepEqual(f.commentCalls.at(-1),{notifications:true,mentions:true,top:false})
  }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('Life 手动检查复用最近哨兵快照，不绕过五分钟计数请求下限',async()=>{
  const f=fixture();try{f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick()
    const beforeDm=f.budget.status().byKind.find(x=>x.kind==='dm-unread').hour
    const beforeSocial=f.budget.status().byKind.find(x=>x.kind==='social-unread').hour
    const result=await f.scheduler.checkNow()
    assert.equal(result.ok,true)
    assert.equal(f.budget.status().byKind.find(x=>x.kind==='dm-unread').hour,beforeDm)
    assert.equal(f.budget.status().byKind.find(x=>x.kind==='social-unread').hour,beforeSocial)
    assert.ok(result.sentinels.private)
    assert.ok(result.sentinels.interaction)
  }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('DM 收件箱账本缺失时，在有计数基线/待续办证据后重新建立安全基线',async()=>{
  const f=fixture();try{f.scheduler.start();await wait()
    const before=f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length
    f.setNeedsBootstrap(true);f.setContinuation(true);f.advance(5*minute);await f.scheduler.tick()
    assert.equal(f.dmCalls.filter(x=>!x.fastUid&&!x.continuationOnly).length,before+1)
    assert.equal(f.dmCalls.at(-1).continuationOnly,undefined)
  }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})


test('协作模式和无效宿主策略禁止通知、详情、快速及手动哨兵派发；恢复不清空原快照',async()=>{
  const f=fixture();let policy={mode:'memory-foundation',revision:1},reads=0,details=0
  const s=createInteractionScheduler({dataDir:f.dir,getAccountTag:()=> '0123456789abcdef',
    getSessionIntegration:()=>policy,getConfig:()=>({masterEnabled:true,dmWatch:true,commentWatchReplies:true}),
    readPrivateUnread:async()=>{reads++;return dmCounts()},readSocialUnread:async()=>{reads++;return socialCounts()},
    dm:{poll:async()=>{details++;return {ok:true}},nextFastUid:()=> '123',hasDueContinuation:()=>true},
    comments:{poll:async()=>{details++;return {ok:true}}},logger:{error:()=>{}},now:()=>1_800_000_000_000})
  try{s.start();await s.tick();assert.equal((await s.checkNow()).skipped,'session-integration-paused')
    assert.equal(s.status().checks.dm.enabled,false);assert.equal(reads+details,0)
    policy={mode:'autonomous-life',revision:-1};await s.tick();assert.equal(reads+details,0)
    policy={mode:'autonomous-life',revision:2};await s.tick();assert.equal(reads,1);assert.ok(details>0)
    const snapshot=s.status().sentinels.private.unread;policy={mode:'memory-foundation',revision:3};await s.tick()
    assert.equal(s.status().sentinels.private.unread,snapshot)
  }finally{s.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('在途哨兵可结算真实计数，但切走再切回不允许旧轮派发详情',async()=>{
  const f=fixture();let policy={mode:'autonomous-life',revision:0},finish,reads=0,details=0
  const pending=new Promise(resolve=>{finish=resolve})
  const s=createInteractionScheduler({dataDir:f.dir,getAccountTag:()=> '0123456789abcdef',
    getSessionIntegration:()=>policy,getConfig:()=>({masterEnabled:true,dmWatch:true,commentWatchReplies:true}),
    readPrivateUnread:async()=>{reads++;return pending},readSocialUnread:async()=>{reads++;return socialCounts()},
    dm:{poll:async()=>{details++;return {ok:true}},nextFastUid:()=> '123'},comments:{poll:async()=>{details++;return {ok:true}}},
    logger:{error:()=>{}},now:()=>1_800_000_000_000})
  try{s.start();assert.equal(reads,1);policy={mode:'memory-foundation',revision:1};policy={mode:'autonomous-life',revision:2}
    finish(dmCounts(4));await wait();assert.equal(reads,1);assert.equal(details,0)
    assert.equal(s.status().sentinels.private.unread,4);assert.equal(s.status().sentinels.private.pending,true)
    await s.tick();assert.ok(details>0);assert.equal(reads,1)
  }finally{s.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('owner-only discovery waits for ordinary baseline and dispatches separately without changing the five-minute sentinel',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'owner-priority-scheduler-'));let time=1_800_000_000_000,ownerReady=true,blocked=false;const calls=[];let unreadCalls=0;
 const cfg={masterEnabled:true,dmWatch:true,dmOwnerPollEnabled:true,dmActivePollEnabled:false,dmSentinelMinutes:5};
 const dm={poll:async args=>{calls.push(args||{});return {ok:true,sent:0}},pollOwner:async fastUid=>{calls.push({fastUid,ownerPriority:true});return {ok:true,sent:0}},nextOwnerUid:()=>ownerReady?'12345':'',nextFastUid:()=>'',status:()=>({ownerPriority:{enabled:true,intervalSeconds:150,nextAt:time+150000}})};
 const scheduler=createInteractionScheduler({dm,comments:{poll:async()=>({})},dataDir:dir,getAccountTag:()=> '0123456789abcdef',getConfig:()=>cfg,now:()=>time,readPrivateUnread:async()=>{unreadCalls++;return dmCounts()},readBudget:{status:()=>({blocked,minuteLimit:30,hourLimit:450})},logger:{error(){}}});
 try{scheduler.start();await wait();assert.deepEqual(calls,[{}]);time+=150_000;await scheduler.tick();assert.deepEqual(calls.at(-1),{fastUid:'12345',ownerPriority:true});assert.equal(unreadCalls,1);assert.equal(scheduler.status().checks.dmOwner.lastResult,'completed');
 blocked=true;time+=150_000;await scheduler.tick();assert.equal(calls.length,2);blocked=false;ownerReady=false;await scheduler.tick();assert.equal(unreadCalls,2);
 }finally{scheduler.stop();rmSync(dir,{recursive:true,force:true})}
})

test('全量发现受列表门禁延期时允许已知主人定向检查，门禁到期优先完成发现',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'shared-discovery-'));let t=1_800_000_000_000, unread=0,listFloor=0;const calls=[];
 const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=> '0123456789abcdef',now:()=>t,
  getConfig:()=>({masterEnabled:true,dmWatch:true,dmOwnerPollEnabled:true,dmActivePollEnabled:true}),
  readPrivateUnread:async()=>dmCounts(unread),readBudget:{status:()=>({blocked:false,dmListNextAt:listFloor})},
  dm:{poll:async(args={})=>{calls.push(args);return {ok:true}},pollOwner:async uid=>{calls.push({owner:uid});return {ok:true}},nextOwnerUid:()=> '12345',nextFastUid:()=> '34567'},
  comments:{poll:async()=>({})},logger:{error(){}}})
 try{scheduler.start();await wait();assert.deepEqual(calls,[{}]);
  unread=1;t+=10*minute;listFloor=t+20*minute;await scheduler.tick();assert.deepEqual(calls,[{},{owner:'12345'}]);assert.equal(scheduler.status().sentinels.private.pending,true);
  t+=50*minute;await scheduler.tick();assert.deepEqual(calls,[{},{owner:'12345'},{}]);assert.equal(scheduler.status().sentinels.private.pending,false);
  await scheduler.tick();assert.deepEqual(calls.at(-1),{owner:'12345'});
 }finally{await scheduler.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})

test('评论详情在途时切换账号不结算新账号的待核对状态',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'social-account-switch-'));let scope='0123456789abcdef',t=1_800_000_000_000, finish,entered=false;
 const gate=new Promise(resolve=>{finish=resolve});
 const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=>scope,now:()=>t,
  getConfig:()=>({masterEnabled:true,commentWatchReplies:true,commentAtEnabled:true}),
  readSocialUnread:async()=>socialCounts(1),dm:{poll:async()=>({})},comments:{poll:async()=>{entered=true;return gate}},logger:{error(){}}})
 try{scheduler.start();await wait();assert.equal(entered,true);scope='fedcba9876543210';finish({ok:true});await wait();
  assert.equal(scheduler.status().sentinels.interaction.bootstrapped.replies,false);
  assert.equal(scheduler.status().sentinels.interaction.bootstrapped.mentions,false);
  scope='0123456789abcdef';assert.deepEqual(scheduler.status().sentinels.interaction.pendingCategories,['replies','mentions']);
 }finally{finish({ok:true});await scheduler.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})


test('trusted push snapshots retain quiet idle and allow only hinted active conversation checks; explicit HTTP fallback retains floor',async()=>{
 let mode='push',dmSnapshot=dmCounts(),socialSnapshot=socialCounts(),hints=null
 const f=fixture({config:{socialReconciliationMinutes:120},notificationSource:({tag,generation})=>{
   const dm=dmSnapshot,social=socialSnapshot
   return {accountTag:tag,generation,dm:{mode,snapshot:dm},social:{mode,snapshot:social},hints,acknowledge(){if(dmSnapshot!==dm||socialSnapshot!==social)return false;dmSnapshot=socialSnapshot=hints=null;return true}}
 }})
 try{f.scheduler.start();await wait();assert.equal(f.dmCalls.length,1);assert.equal(f.commentCalls.length,1)
   assert.equal(f.budget.status().lastReadAtByKind['dm-unread'],undefined)
   assert.equal(f.budget.status().lastReadAtByKind['social-unread'],undefined)
   f.setFast('123456');await f.scheduler.tick();assert.equal(f.dmCalls.length,1,'healthy push must not poll an idle active contact')
   hints={dm:true};await f.scheduler.tick();assert.equal(f.dmCalls.length,2);assert.deepEqual(f.dmCalls.at(-1),{fastUid:'123456'})
   await f.scheduler.tick();assert.equal(f.dmCalls.length,2)
   f.advance(30*minute);dmSnapshot=dmCounts(1);socialSnapshot=socialCounts(0,1,0)
   await f.scheduler.tick();assert.equal(f.dmCalls.length,3);assert.equal(f.commentCalls.length,2)
   assert.deepEqual(f.commentCalls.at(-1),{notifications:false,mentions:true,top:false})
   mode='http';await f.scheduler.tick();assert.equal(f.budget.status().lastReadAtByKind['dm-unread'],undefined)
   f.advance(5*minute);await f.scheduler.tick();assert.ok(f.budget.status().lastReadAtByKind['dm-unread'])
   f.advance(15_001);await f.scheduler.tick();assert.ok(f.budget.status().lastReadAtByKind['social-unread'])
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('dev13 push denial never falls back to HTTP, and stale generation cannot inject snapshots',async()=>{
 let state='blocked',generation=1,reportedGeneration=1
 const f=fixture({getAccountGeneration:()=>generation,notificationSource:({tag})=>({accountTag:tag,generation:reportedGeneration,dm:{mode:state,snapshot:dmCounts(1)},social:{mode:state,snapshot:socialCounts(1)}})})
 try{f.setFast('123456');f.scheduler.start();await wait();assert.equal(f.dmCalls.length,0);assert.equal(f.commentCalls.length,0);assert.deepEqual(f.budget.status().byKind,[])
   generation=2;state='push';await f.scheduler.tick();assert.equal(f.dmCalls.length,0);assert.equal(f.commentCalls.length,0)
   reportedGeneration=2;await f.scheduler.tick();assert.equal(f.dmCalls.length,1);assert.equal(f.commentCalls.length,1)
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('dev13 stale sentinel completion after same account rebind does not settle fresh generation',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'sentinel-generation-'));let generation=1,finish,entered=false
 const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=> '0123456789abcdef',getAccountGeneration:()=>generation,
  now:()=>1_800_000_000_000,getConfig:()=>({masterEnabled:true,dmWatch:true,dmActivePollEnabled:false}),logger:{error(){}},
  dm:{poll:async()=>{throw Error('unexpected detail')}},comments:{},readPrivateUnread:()=>{entered=true;return new Promise(r=>{finish=r})}})
 try{scheduler.start();await wait();assert.ok(entered);generation=3;finish(dmCounts(2));await wait();assert.equal(scheduler.status().sentinels.private.unread,null)}
 finally{await scheduler.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})


test('dev13 a failed continuation that already read DM detail does not stack a fast read in the same tick',async()=>{
 const f=fixture({continuationResult:({budget})=>{budget.record('dm-messages');return {ok:false,reason:'continuation-not-completed'}}})
 try{f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick()
   f.setContinuation(true);f.setFast('123456');const before=f.dmCalls.length
   await f.scheduler.tick();assert.deepEqual(f.dmCalls.slice(before),[{continuationOnly:true}])
   f.setContinuation(false);await f.scheduler.tick();assert.deepEqual(f.dmCalls.at(-1),{fastUid:'123456'})
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('dev13 a continuation can activate shared budget protection before fast lane dispatch',async()=>{
 const f=fixture({continuationResult:({block})=>{block();return {skipped:'read-budget-deferred'}}})
 try{f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick()
   f.setContinuation(true);f.setFast('123456');const before=f.dmCalls.length
   await f.scheduler.tick();assert.deepEqual(f.dmCalls.slice(before),[{continuationOnly:true}])
   assert.equal(f.scheduler.status().fastLane.reason,'read-budget-blocked')
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('dev13 transport diagnostics do not consume a snapshot or reuse a prior account generation',async()=>{
 let generation=1,mode='push',reads=0,reportedGeneration=1
 const f=fixture({getAccountGeneration:()=>generation,notificationSource:({tag})=>{reads++;return {accountTag:tag,generation:reportedGeneration,dm:{mode,snapshot:dmCounts()},social:{mode,snapshot:socialCounts()}}}})
 try{assert.equal(f.scheduler.status().notificationTransport.dm,'unknown');assert.equal(reads,0)
   f.scheduler.start();await wait();let beforeStatus=reads,s=f.scheduler.status()
   assert.ok(beforeStatus>0);assert.equal(s.notificationTransport.dm,'push');assert.equal(s.sentinels.private.nextAt,null);assert.equal(s.sentinels.interaction.nextAt,null)
   assert.equal(s.fastLane.reason,'regular-dm-processed');assert.equal(reads,beforeStatus)
   assert.equal(s.notificationTransport.adapterConfigured,true);assert.equal(s.checks.dmFast.enabled,true);assert.equal(s.checks.dmOwner.nextAt,null)
   mode='http';await f.scheduler.tick();s=f.scheduler.status();assert.equal(s.notificationTransport.dm,'http');assert.ok(s.sentinels.private.nextAt>0);assert.equal(s.checks.dmFast.enabled,true)
   mode='blocked';await f.scheduler.tick();s=f.scheduler.status();assert.equal(s.notificationTransport.dm,'blocked');assert.equal(s.sentinels.private.nextAt,null);assert.equal(s.checks.dmFast.enabled,false)
   beforeStatus=reads;generation=2;assert.equal(f.scheduler.status().notificationTransport.dm,'unknown');assert.equal(reads,beforeStatus)
   await f.scheduler.tick();assert.equal(f.scheduler.status().notificationTransport.dm,'unknown')
   reportedGeneration=2;mode='push';await f.scheduler.tick();assert.equal(f.scheduler.status().notificationTransport.dm,'push')
   f.scheduler.stop();assert.equal(f.scheduler.status().notificationTransport.dm,'unknown');assert.equal(f.scheduler.status().checks.dmFast.enabled,false)
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})


test('dev13 asynchronous DM baseline check respects newly blocked read budget and resumes normally',async()=>{
 let blockOnce=true
 const f=fixture({bootstrapResult:({block})=>{if(blockOnce){blockOnce=false;block()}return true}})
 try{f.scheduler.start();await wait()
   assert.equal(f.dmCalls.length,0)
   assert.equal(f.scheduler.status().sentinels.private.pending,true)
   assert.equal(f.scheduler.status().fastLane.reason,'read-budget-blocked')
   f.unblock();await f.scheduler.tick()
   assert.deepEqual(f.dmCalls,[{}]);assert.equal(f.scheduler.status().sentinels.private.pending,false)
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('dev13 asynchronous DM baseline check respects a newly consumed list interval',async()=>{
 let recordOnce=true
 const f=fixture({bootstrapResult:({budget})=>{if(recordOnce){recordOnce=false;budget.record('dm-list')}return true}})
 try{f.scheduler.start();await wait();assert.equal(f.dmCalls.length,0)
   assert.equal(f.scheduler.status().sentinels.private.pending,true)
   f.advance(5*minute);await f.scheduler.tick()
   assert.deepEqual(f.dmCalls,[{}]);assert.equal(f.scheduler.status().sentinels.private.pending,false)
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})


test('dev13 retaining push adapter retries a busy ledger without a new frame or HTTP counter request',async()=>{
 const life=createNotificationLifecycle({accountTag:'0123456789abcdef',generation:0}),lease=life.begin()
 life.ready(lease);life.accept(lease,{dm:dmCounts(1),social:socialCounts(1,1)})
 const f=fixture({notificationSource:scope=>life.source(scope)})
 const lock=join(f.dir,'bili-notification-sentinels-0123456789abcdef.json.lock')
 try{
   writeFileSync(lock,'busy');utimesSync(lock,1_800_000_000,1_800_000_000)
   f.scheduler.start();await wait()
   assert.deepEqual(f.dmCalls,[]);assert.deepEqual(f.commentCalls,[])
   assert.ok(life.source({tag:'0123456789abcdef',generation:0}).dm.snapshot)
   unlinkSync(lock);await f.scheduler.tick()
   assert.equal(f.dmCalls.length,1);assert.equal(f.commentCalls.length,1)
   assert.equal(life.source({tag:'0123456789abcdef',generation:0}).dm.snapshot,null)
   await f.scheduler.tick();assert.equal(f.dmCalls.length,1);assert.equal(f.commentCalls.length,1)
   assert.equal(f.budget.status().lastReadAtByKind['dm-unread'],undefined)
   assert.equal(f.budget.status().lastReadAtByKind['social-unread'],undefined)
 }finally{await f.scheduler.closeAndWait();life.close();rmSync(f.dir,{recursive:true,force:true})}
})

test('dev13 verified category hints discover new events without counter changes or another counter request',async()=>{
 const life=createNotificationLifecycle({accountTag:'0123456789abcdef',generation:0}),lease=life.begin()
 life.ready(lease);life.accept(lease,{dm:dmCounts(),social:socialCounts()})
 const f=fixture({config:{socialReconciliationMinutes:120},notificationSource:scope=>life.source(scope)})
 try{
   f.scheduler.start();await wait();assert.equal(f.dmCalls.length,1);assert.equal(f.commentCalls.length,1)
   life.acceptHint(lease,'replies');life.acceptHint(lease,'replies');life.acceptHint(lease,'dm')
   // Existing list budget still applies, but comments can proceed independently.
   await f.scheduler.tick();assert.equal(f.dmCalls.length,1);assert.equal(f.scheduler.status().sentinels.private.pending,true)
   assert.deepEqual(f.commentCalls.at(-1),{notifications:true,mentions:false,top:false});assert.equal(f.commentCalls.length,2)
   life.acceptHint(lease,'mentions');await f.scheduler.tick();assert.deepEqual(f.commentCalls.at(-1),{notifications:false,mentions:true,top:false})
   f.advance(30*minute);await f.scheduler.tick();assert.equal(f.dmCalls.length,2)
   await f.scheduler.tick();assert.equal(f.dmCalls.length,2);assert.equal(f.commentCalls.length,3)
   assert.equal(f.budget.status().lastReadAtByKind['dm-unread'],undefined);assert.equal(f.budget.status().lastReadAtByKind['social-unread'],undefined)
 }finally{await f.scheduler.closeAndWait();life.close();rmSync(f.dir,{recursive:true,force:true})}
})

test('dev13 hint-only source preserves discovery when the ledger is busy and has no counter baseline',async()=>{
 const life=createNotificationLifecycle({accountTag:'0123456789abcdef',generation:0}),lease=life.begin();life.ready(lease);life.acceptHint(lease,'mentions')
 const f=fixture({notificationSource:scope=>life.source(scope)}),lock=join(f.dir,'bili-notification-sentinels-0123456789abcdef.json.lock')
 try{
   writeFileSync(lock,'busy');utimesSync(lock,1_800_000_000,1_800_000_000)
   f.scheduler.start();await wait();assert.equal(f.commentCalls.length,0);assert.deepEqual(life.source({tag:'0123456789abcdef',generation:0}).hints,{mentions:true})
   unlinkSync(lock);await f.scheduler.tick();assert.deepEqual(f.commentCalls,[{notifications:false,mentions:true,top:false}]);assert.equal(f.dmCalls.length,0)
   assert.equal(life.source({tag:'0123456789abcdef',generation:0}).hints,null)
   await f.scheduler.tick();assert.equal(f.commentCalls.length,1)
   f.advance(30*minute);await f.scheduler.tick();assert.equal(f.commentCalls.length,2)
   assert.deepEqual(f.commentCalls.at(-1),{notifications:false,mentions:true,top:false});assert.equal(f.dmCalls.length,0)
   assert.equal(f.budget.status().lastReadAtByKind['social-unread'],undefined)
 }finally{await f.scheduler.closeAndWait();life.close();rmSync(f.dir,{recursive:true,force:true})}
})


test('browser handoff drives existing scheduler only after verified receipt and both baselines',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},handoff=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation})
 const current={identity:'verified',connection:'receiving',generation:1,counterRevision:2,snapshot:{dm:dmCounts(4),social:socialCounts(0,1)}}
 const f=fixture({notificationSource:handoff.source})
 try{
  assert.equal(handoff.observe(current),true);f.scheduler.start();await wait()
  assert.equal(f.scheduler.status().notificationTransport.dm,'push');assert.equal(f.scheduler.status().notificationTransport.social,'push')
  assert.equal(f.budget.status().lastReadAtByKind['dm-unread']||0,0);assert.equal(f.budget.status().lastReadAtByKind['social-unread']||0,0)
  assert.equal(f.scheduler.status().sentinels.private.unread,4);assert.equal(handoff.source(scope).dm.snapshot,null)
  handoff.observe({...current,counterRevision:3,snapshot:{dm:dmCounts(5),social:socialCounts(0,1)}})
  f.advance(5*minute);await f.scheduler.tick();assert.equal(f.scheduler.status().sentinels.private.unread,5)
  handoff.observe({...current,identity:'unverified',stopReason:'platform-refused'});f.advance(5*minute);await f.scheduler.tick()
  assert.equal(f.scheduler.status().notificationTransport.dm,'blocked');assert.equal(f.budget.status().lastReadAtByKind['dm-unread']||0,0)
  assert.equal(handoff.observe(current),false)
 }finally{f.scheduler.stop();handoff.close();rmSync(f.dir,{recursive:true,force:true})}
})

test('关闭互动回复后已授权计数继续，详情未消费；重启保留待办及最早暂停边界',async()=>{
 const f=fixture();let enabled=true,release,entered,clock=1800000000000,reads=0,details=[],socialDetails=[];
 const waiting=new Promise(r=>entered=r),queue=new Promise(r=>release=r);
 const build=runAutomatic=>createInteractionScheduler({dm:{poll:async options=>{details.push(options);return {ok:true}}},comments:{poll:async options=>{socialDetails.push(options);return {ok:true}}},dataDir:f.dir,getAccountTag:()=> '0123456789abcdef',getConfig:()=>({masterEnabled:true,interactionRepliesEnabled:enabled,dmWatch:true,commentWatchReplies:true,commentAtEnabled:true}),readPrivateUnread:async()=>{reads++;return dmCounts(1)},readSocialUnread:async()=>{reads++;return socialCounts(1,1)},...(runAutomatic?{runAutomatic}:{}),now:()=>clock,logger:{error:()=>{}}});
 let scheduler=build(async(_policy,task)=>{entered();await queue;return task()});
 try{scheduler.start();await waiting;enabled=false;release();await wait();assert.equal(reads,1);assert.equal(details.length,0);assert.equal(scheduler.status().checks.dm.enabled,true);assert.equal(scheduler.status().checks.dmDetails.enabled,false);assert.equal(scheduler.status().sentinels.private.pending,true);assert.equal(scheduler.status().sentinels.private.bootstrapped,false);const since=scheduler.status().sentinels.private.deferredSince;assert.equal(since,clock);
 clock+=15001;await scheduler.tick();assert.equal(reads,2);assert.equal(socialDetails.length,0);assert.deepEqual(scheduler.status().sentinels.interaction.pendingCategories,['replies','mentions']);await scheduler.closeAndWait();
 clock+=300001;scheduler=build();scheduler.start();await wait();assert.equal(scheduler.status().sentinels.private.deferredSince,since);assert.equal(details.length,0);assert.equal(socialDetails.length,0);
 enabled=true;await scheduler.tick();assert.deepEqual(details,[{deferredSince:since}]);assert.equal(scheduler.status().sentinels.private.pending,false);assert.equal(scheduler.status().sentinels.private.deferredSince,0);assert.equal(socialDetails.length,1);assert.deepEqual(socialDetails[0].deferredSince,{replies:since,mentions:since});assert.deepEqual(scheduler.status().sentinels.interaction.pendingCategories,[]);
 }finally{await scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})


test('dev13 first push connection and reconnect perform one coalesced HTTP catch-up within original floors',async()=>{
 const life=createNotificationLifecycle({accountTag:'0123456789abcdef',generation:0});let lease=life.begin();life.ready(lease,{requestCatchUp:true})
 const f=fixture({notificationSource:scope=>life.source(scope),config:{dmSentinelMinutes:120,socialSentinelMinutes:120,dmReconciliationMinutes:120,socialReconciliationMinutes:120}})
 const reads=kind=>f.budget.status().byKind.find(x=>x.kind===kind)?.hour||0
 try{
  f.scheduler.start();await wait();assert.equal(reads('dm-unread'),1);assert.equal(reads('social-unread'),0);assert.deepEqual(f.scheduler.status().notificationCatchUp,{dm:false,social:true});
  f.advance(15_001);await f.scheduler.tick();assert.equal(reads('social-unread'),1);assert.deepEqual(f.scheduler.status().notificationCatchUp,{dm:false,social:false});
  // Offline arrivals: reconnect before the old budget floor; no extra read.
  life.disconnect(lease);lease=life.begin();life.ready(lease,{requestCatchUp:true});f.setDm(dmCounts(2));f.setSocial(socialCounts(1,1));await f.scheduler.tick();
  assert.deepEqual(f.scheduler.status().notificationCatchUp,{dm:true,social:true});assert.equal(reads('dm-unread'),1);assert.equal(reads('social-unread'),1);
  life.disconnect(lease);lease=life.begin();life.ready(lease,{requestCatchUp:true});f.advance(5*minute);await f.scheduler.tick();assert.equal(reads('dm-unread'),2);assert.equal(f.scheduler.status().sentinels.private.unread,2)
  f.advance(15_001);await f.scheduler.tick();assert.equal(reads('social-unread'),2);assert.deepEqual(f.scheduler.status().notificationCatchUp,{dm:false,social:false});assert.equal(f.commentCalls.length,2)
  // No ordinary 5m polling while healthy; only the existing periodic detail reconciliation.
  f.advance(5*minute);await f.scheduler.tick();assert.equal(reads('dm-unread'),2);assert.equal(reads('social-unread'),2)
  life.acceptHint(lease,'dm');await f.scheduler.tick();assert.equal(reads('dm-unread'),2);assert.equal(f.dmCalls.length,3);assert.equal(f.scheduler.status().sentinels.private.pending,false)
  life.disconnect(lease);lease=life.begin();life.ready(lease,{requestCatchUp:true});life.deny();f.advance(5*minute);await f.scheduler.tick();assert.equal(reads('dm-unread'),2);assert.equal(reads('social-unread'),2)
 }finally{await f.scheduler.closeAndWait();life.close();rmSync(f.dir,{recursive:true,force:true})}
})


test('managed receiver to original scheduler: independent freshness, transient counter increase and retained ledger receipt',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},handoff=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation})
 const f=fixture({notificationSource:handoff.source}),doc='https://message.bilibili.com/',nav='https://api.bilibili.com/x/web-interface/nav',dm='https://api.vc.bilibili.com/session_svr/v1/session_svr/single_unread',social='https://api.vc.bilibili.com/x/im/web/msgfeed/unread'
 const bodies=new Map(),r=createManagedReceiver({expectedUid:'12345',call:async(_method,{requestId})=>({body:JSON.stringify(bodies.get(requestId))}),emit:()=>{},stop:()=>{},onReceiveState:handoff.observe})
 const read=async(id,url,body)=>{
  bodies.set(id,body);r.event('Network.requestWillBeSent',{requestId:id,frameId:'main',loaderId:'current',documentURL:doc,request:{url,method:'GET'}})
  r.event('Network.responseReceived',{requestId:id,response:{url,status:200}});r.event('Network.loadingFinished',{requestId:id});await new Promise(resolve=>setImmediate(resolve))
 }
 const state=()=>JSON.parse(readFileSync(join(f.dir,'bili-notification-sentinels-'+scope.tag+'.json'),'utf8'))
 const dmBody=n=>({code:0,data:{follow_unread:n,unfollow_unread:0,dustbin_unread:0}})
 const socialBody=n=>({code:0,data:{reply:n,at:0,like:0}})
 try{
  r.event('Page.frameNavigated',{frame:{id:'main',loaderId:'current',url:doc}})
  await read('nav',nav,{code:0,data:{mid:12345,isLogin:true}})
  r.event('Network.webSocketCreated',{requestId:'ws',url:'wss://broadcast.chat.bilibili.com/sub'});r.event('Network.webSocketHandshakeResponseReceived',{requestId:'ws',response:{status:101}});r.event('Network.webSocketFrameReceived',{requestId:'ws',response:{opcode:2}})
  f.budget.record('dm-unread');await read('dm0',dm,dmBody(0));f.budget.record('social-unread');await read('social0',social,socialBody(0))
  f.scheduler.start();await wait();const initial=state();assert.equal(f.dmCalls.length,1);assert.equal(f.commentCalls.length,1)
  // These are synthetic counter-delivery events, not budget admission.
  // The real admission + scheduler integration is in dev13-browser-read-admission.
  f.advance(minute);await read('dm1',dm,dmBody(1));await read('dm2',dm,dmBody(0));await f.scheduler.tick()
  const after=state();assert.equal(after.dm.snapshot.followUnread,0);assert.equal(after.dm.pending,true);assert.ok(after.dm.lastCheckedAt>initial.dm.lastCheckedAt);assert.equal(after.social.lastCheckedAt,initial.social.lastCheckedAt)
  assert.equal(f.dmCalls.length,1);assert.equal(f.commentCalls.length,1)
  // A genuine social counter change must survive a busy original ledger and
  // a subsequent decrease; the acknowledged count alone would miss it.
  const lock=join(f.dir,'bili-notification-sentinels-'+scope.tag+'.json.lock')
  writeFileSync(lock,'busy');utimesSync(lock,1800000060,1800000060)
  await read('social1',social,socialBody(1));await read('social2',social,socialBody(0));await f.scheduler.tick();assert.deepEqual(handoff.source(scope).hints,{replies:true})
  unlinkSync(lock);await f.scheduler.tick();assert.deepEqual(f.commentCalls.at(-1),{notifications:true,mentions:false,top:false});assert.equal(f.commentCalls.length,2)
  assert.equal(state().dm.lastCheckedAt,after.dm.lastCheckedAt);assert.equal(handoff.source(scope).hints,null)
  await f.scheduler.tick();assert.equal(f.commentCalls.length,2)
  assert.equal(f.budget.status().byKind.find(x=>x.kind==='dm-unread').hour,1);assert.equal(f.budget.status().byKind.find(x=>x.kind==='social-unread').hour,1)
 }finally{r.close();handoff.close();await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('one retained push receipt is atomic across both counters and hints before acknowledgement',async()=>{
 const scope={tag:'0123456789abcdef',generation:0};let valid=false,acknowledged=0
 const f=fixture({notificationSource:()=>({accountTag:scope.tag,generation:scope.generation,dm:{mode:'push',snapshot:dmCounts(2)},social:{mode:'push',snapshot:valid?socialCounts(1,0):{}},hints:{mentions:true},acknowledge(){acknowledged++}})})
 const file=join(f.dir,'bili-notification-sentinels-'+scope.tag+'.json')
 try{
  f.scheduler.start();await wait()
  // A broken lane must not commit the other lane or consume the receipt.
  assert.throws(()=>readFileSync(file,'utf8'),{code:'ENOENT'})
  assert.equal(acknowledged,0);assert.equal(f.dmCalls.length,0);assert.equal(f.commentCalls.length,0)
  valid=true;f.advance(1000);await f.scheduler.tick()
  const state=JSON.parse(readFileSync(file,'utf8'))
  assert.equal(state.dm.snapshot.followUnread,2);assert.equal(state.social.snapshot.replyCount,1)
  assert.equal(state.dm.lastCheckedAt,state.social.lastCheckedAt);assert.equal(acknowledged,1)
  assert.equal(f.dmCalls.length,1);assert.equal(f.commentCalls.length,1)
  assert.deepEqual(f.commentCalls[0],{notifications:true,mentions:true,top:false})
  assert.equal(f.budget.status().lastReadAtByKind['dm-unread']||0,0)
  assert.equal(f.budget.status().lastReadAtByKind['social-unread']||0,0)
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('dynamic production adapter defers unverified sources and uses the same scheduler for verified or blocked transport',async()=>{
 let source=null;const f=fixture({getNotificationSource:()=>source})
 try{
  source=()=>null;f.scheduler.start();await wait()
  assert.equal(f.scheduler.status().notificationTransport.adapterConfigured,true)
  assert.equal(f.scheduler.status().notificationTransport.dm,'unknown');assert.equal(f.dmCalls.length,0)
  source=scope=>({accountTag:scope.tag,generation:scope.generation,dm:{mode:'blocked'},social:{mode:'blocked'}})
  f.advance(15_001);await f.scheduler.tick();assert.equal(f.scheduler.status().notificationTransport.dm,'blocked');assert.equal(f.dmCalls.length,0)
  source=null;f.advance(15_001);await f.scheduler.tick();assert.equal(f.scheduler.status().notificationTransport.adapterConfigured,false);assert.equal(f.scheduler.status().notificationTransport.dm,'http');assert.equal(f.dmCalls.length,1)
 }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})


test('a queued HTTP counter cannot start after the receive adapter reports platform denial',async()=>{
 let source=null,release,entered
 const queued=new Promise(r=>{entered=r})
 let delay=true
 const f=fixture({getNotificationSource:()=>source,runAutomatic:async(_policy,task)=>{if(delay){delay=false;entered();await new Promise(r=>{release=r})}return task()}})
 try{
  f.scheduler.start();await queued
  source=scope=>({accountTag:scope.tag,generation:scope.generation,dm:{mode:'blocked'},social:{mode:'blocked'}})
  release();await wait()
  assert.equal(f.budget.status().lastReadAtByKind['dm-unread']||0,0)
  assert.equal(f.dmCalls.length,0);assert.equal(f.commentCalls.length,0)
  assert.equal(f.scheduler.status().notificationTransport.dm,'blocked')
 }finally{release?.();await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('a platform denial during local inbox bootstrap prevents subsequent detail and social reads',async()=>{
 let mode='push',release,entered
 const queued=new Promise(r=>{entered=r})
 const source=scope=>({accountTag:scope.tag,generation:scope.generation,dm:{mode,snapshot:dmCounts(2)},social:{mode,snapshot:socialCounts(1,0)}})
 const f=fixture({getNotificationSource:()=>source,bootstrapResult:async()=>{entered();await new Promise(r=>{release=r});return true}})
 try{
  f.scheduler.start();await queued;mode='blocked';release();await wait()
  assert.equal(f.dmCalls.length,0);assert.equal(f.commentCalls.length,0)
  assert.equal(f.scheduler.status().sentinels.private.pending,true)
  assert.deepEqual(f.scheduler.status().sentinels.interaction.pendingCategories,['replies','mentions'])
  await f.scheduler.tick();assert.equal(f.scheduler.status().notificationTransport.dm,'blocked')
 }finally{release?.();await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('connection transition to verified push while a counter waits defers the obsolete HTTP attempt',async()=>{
 let source=null,release,entered
 const queued=new Promise(r=>{entered=r})
 let delay=true
 const f=fixture({getNotificationSource:()=>source,runAutomatic:async(_policy,task)=>{if(delay){delay=false;entered();await new Promise(r=>{release=r})}return task()}})
 try{
  f.scheduler.start();await queued
  const scope={tag:'0123456789abcdef',generation:0},life=createNotificationLifecycle({accountTag:scope.tag,generation:scope.generation})
  const lease=life.begin();life.ready(lease);life.accept(lease,{dm:dmCounts(1),social:socialCounts(0,0)});source=life.source
  release();await wait();assert.equal(f.budget.status().lastReadAtByKind['dm-unread']||0,0)
  assert.equal(life.source(scope).dm.snapshot.followUnread,1,'dispatch check must not consume a new receipt')
  await f.scheduler.tick();assert.equal(f.scheduler.status().notificationTransport.dm,'push');assert.equal(f.dmCalls.length,1)
  assert.equal(life.source(scope).dm.snapshot,null,'normal ledger commit acknowledges the retained receipt')
  assert.equal(f.budget.status().lastReadAtByKind['dm-unread']||0,0)
 }finally{release?.();await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

for(const lane of ['dm','social'])test(`dev13 ${lane} counter dispatch reuses current read floor after queue wait`,async()=>{
 let release,entered,delay=lane==='dm';let queued=new Promise(r=>{entered=r})
 const f=fixture({runAutomatic:async(_policy,task)=>{if(delay){delay=false;entered();await new Promise(r=>{release=r})}return task()}})
 const kind=lane==='dm'?'dm-unread':'social-unread'
 const reads=()=>f.budget.status().byKind.find(x=>x.kind===kind)?.hour||0
 try{
  f.scheduler.start()
  let tick
  if(lane==='social'){
   await wait();f.advance(15_001);delay=true;tick=f.scheduler.tick()
  }
  await queued
  // The official browser spent this lane's token while the original task waited.
  // The transport mode itself did not change. Do not invoke another counter read.
  f.budget.record(kind);release();await tick;await wait()
  assert.equal(reads(),1)
  const row=f.scheduler.status().checks[lane==='dm'?'dm':'replies']
  assert.equal(row.lastResult,'skipped');assert.equal(row.lastDetails.skipped,'read-budget-deferred')
  assert.equal(f.scheduler.status().sentinels[lane==='dm'?'private':'interaction'].lastCheckedAt,0)
  f.advance(5*minute+15_001);await f.scheduler.tick();f.advance(15_001);await f.scheduler.tick()
  assert.equal(reads(),2)
  assert.ok(f.scheduler.status().sentinels[lane==='dm'?'private':'interaction'].lastCheckedAt>0)
 }finally{release?.();await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('official unread refresh only requests missing counters under the original budget, without inventing categories',async()=>{
 const life=createNotificationLifecycle({accountTag:'0123456789abcdef',generation:0}),lease=life.begin();life.ready(lease)
 life.accept(lease,{dm:dmCounts(),social:socialCounts()})
 const f=fixture({notificationSource:scope=>life.source(scope)}),scope={tag:'0123456789abcdef',generation:0}
 const reads=k=>f.budget.status().byKind.find(x=>x.kind===k)?.hour||0
 try{
  f.scheduler.start();await wait();life.requestRefresh(lease,1);await f.scheduler.tick();assert.equal(reads('dm-unread'),0);assert.equal(reads('social-unread'),0)
  // Browser's verified DM count satisfies only its new event obligation.
  life.accept(lease,{dm:dmCounts()});life.completeRefresh(lease,'dm',1);f.advance(5*minute);await f.scheduler.tick()
  assert.equal(reads('dm-unread'),0);assert.equal(reads('social-unread'),1);assert.equal(life.source(scope).refresh,undefined)
  const details=f.commentCalls.length;f.advance(5*minute);await f.scheduler.tick();assert.equal(reads('social-unread'),1);assert.equal(f.commentCalls.length,details)
  life.requestRefresh(lease,2);life.deny();f.advance(5*minute);await f.scheduler.tick();assert.equal(reads('dm-unread'),0);assert.equal(reads('social-unread'),1)
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('official DM hint reaches the original paused scheduler before both browser counter baselines',async()=>{
 const f=fixture(),scope={tag:'0123456789abcdef',generation:0},handoff=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation});let details=0;
 const scheduler=createInteractionScheduler({dm:{poll:async()=>{details++;return {ok:true}}},comments:{poll:async()=>{details++;return {ok:true}}},dataDir:f.dir,getAccountTag:()=>scope.tag,getConfig:()=>({masterEnabled:true,interactionRepliesEnabled:false,dmWatch:true}),getNotificationSource:()=>handoff.source,now:()=>1800000000000,logger:{error:()=>{}}});
 try{handoff.observe({identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,snapshot:{dm:null,social:null},changeRevisions:{dm:1}});assert.deepEqual(handoff.source(scope).hints,{dm:true});scheduler.start();await wait();const status=scheduler.status();assert.equal(status.notificationTransport.adapterConfigured,true);assert.equal(status.notificationTransport.dm,'http');assert.equal(status.sentinels.private.pending,true);assert.equal(status.sentinels.private.bootstrapped,false);assert.equal(details,0);assert.equal(handoff.source(scope).hints,null);}
 finally{await scheduler.closeAndWait();handoff.close();rmSync(f.dir,{recursive:true,force:true})}
});

for(const first of ['dm','social'])test(`verified browser ${first} baseline admits only its lane, without promoting the missing baseline`,()=>{
 const scope={tag:'0123456789abcdef',generation:0},handoff=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation,independentLanes:true});
 const second=first==='dm'?'social':'dm',snap={dm:dmCounts(2),social:socialCounts(1,1)};
 const initial={identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,snapshot:{[first]:snap[first]},counterRevisions:{[first]:1}};
 try{
  assert.equal(handoff.observe(initial),true);let r=handoff.source(scope);assert.equal(r[first].mode,'push');assert.equal(r[second].mode,'http');assert.deepEqual(r.catchUpLanes,{[first]:true});assert.equal(r.acknowledge(),true);
  assert.equal(handoff.observe({...initial,snapshot:snap,counterRevisions:{dm:1,social:1}}),true);r=handoff.source(scope);assert.equal(r.dm.mode,'push');assert.equal(r.social.mode,'push');assert.deepEqual(r.catchUpLanes,{[second]:true});assert.equal(r.acknowledge(),true);
  handoff.observe({...initial,connection:'disconnected'});r=handoff.source(scope);assert.equal(r.dm.mode,'http');assert.equal(r.social.mode,'http');
  handoff.observe({...initial,stopReason:'platform-refused'});r=handoff.source(scope);assert.equal(r.dm.mode,'blocked');assert.equal(r.social.mode,'blocked');
 }finally{handoff.close()}
})

test('independent HTTP fallback counters honor long intervals, live config, original reconciliation and budget floor',async()=>{
 const config={dmSentinelMinutes:120,socialSentinelMinutes:15},f=fixture({config});try{
  f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick()
  const count=k=>f.budget.status().byKind.find(x=>x.kind===k)?.hour||0
  const before=f.dmCalls.length
  const first=f.scheduler.status();assert.equal(first.sentinels.private.configuredIntervalMinutes,120);assert.equal(first.sentinels.interaction.intervalMinutes,15)
  f.advance(15*minute);await f.scheduler.tick();assert.equal(count('dm-unread'),1);assert.equal(count('social-unread'),2)
  f.advance(15*minute);await f.scheduler.tick();assert.equal(count('dm-unread'),1);assert.equal(count('social-unread'),3);assert.ok(f.dmCalls.length>before,'independent 30-minute reconciliation remains')
  config.dmSentinelMinutes=5;await f.scheduler.tick();assert.equal(count('dm-unread'),2)
  config.dmSentinelMinutes=120;await f.scheduler.checkNow();assert.equal(count('dm-unread'),2)
  assert.equal(f.scheduler.status().checks.dm.configuredIntervalMinutes,120)
  const last=f.scheduler.status().sentinels.private.lastCheckedAt
  assert.equal(f.scheduler.status().sentinels.private.nextAt,last+120*minute)
  f.advance(120*minute-1);await f.scheduler.tick();assert.equal(count('dm-unread'),2)
  f.advance(1);await f.scheduler.tick();assert.equal(count('dm-unread'),3)
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('independent reconciliation periods retain first baseline and changes before periodic deadline',async()=>{
 const config={dmSentinelMinutes:120,socialSentinelMinutes:120,dmReconciliationMinutes:120,socialReconciliationMinutes:60},f=fixture({config});try{
  f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick()
  const dm=f.dmCalls.length,social=f.commentCalls.length
  assert.equal(dm,1);assert.equal(social,1)
  f.advance(30*minute);await f.scheduler.tick();assert.equal(f.dmCalls.length,dm);assert.equal(f.commentCalls.length,social)
  f.advance(30*minute);await f.scheduler.tick();assert.equal(f.dmCalls.length,dm);assert.equal(f.commentCalls.length,social+1)
  assert.equal(f.scheduler.status().sentinels.private.reconciliationMinutes,120);assert.equal(f.scheduler.status().sentinels.interaction.reconciliationMinutes,60)
  config.dmSentinelMinutes=5;f.setDm(dmCounts(1));await f.scheduler.tick();assert.equal(f.dmCalls.length,dm+1,'counter change uses the shared list floor, not idle reconciliation');assert.equal(f.scheduler.status().sentinels.private.pending,false)
  config.dmReconciliationMinutes=30;config.dmSentinelMinutes=120;f.advance(30*minute);await f.scheduler.tick();assert.equal(f.dmCalls.length,dm+2,'live period change uses latest success time')
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

// Production independent-lane handoff, not the legacy generic adapter.
test('production browser baselines settle first/reconnect counter catch-up only after ledger commit',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},handoff=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation,independentLanes:true})
 const f=fixture({notificationSource:handoff.source});const reads=k=>f.budget.status().byKind.find(x=>x.kind===k)?.hour||0
 const observe=(generation,snapshot,counterRevisions)=>handoff.observe({identity:'verified',connection:'receiving',generation,officialObserverAttached:true,snapshot,counterRevisions})
 try{
  observe(1,{dm:dmCounts(0),social:socialCounts(0,0)},{dm:1,social:1});f.budget.record('dm-unread');f.budget.record('social-unread')
  const lock=join(f.dir,'bili-notification-sentinels-'+scope.tag+'.json.lock');writeFileSync(lock,'busy');utimesSync(lock,1800000000,1800000000)
  f.scheduler.start();await wait();assert.equal(handoff.source(scope).catchUp,true);assert.equal(handoff.source(scope).dm.snapshot.followUnread,0)
  unlinkSync(lock);await f.scheduler.tick();assert.deepEqual(f.scheduler.status().notificationCatchUp,{dm:false,social:false});assert.equal(handoff.source(scope).dm.snapshot,null)
  f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(reads('dm-unread'),1);assert.equal(reads('social-unread'),1)
  assert.equal(f.dmCalls.length,1);assert.equal(f.commentCalls.length,1)
  handoff.observe({identity:'verified',connection:'not-observed',generation:1});observe(2,{dm:dmCounts(2)},{dm:1});f.budget.record('dm-unread')
  f.advance(15_001);await f.scheduler.tick();assert.equal(f.scheduler.status().notificationCatchUp.dm,false);assert.equal(reads('dm-unread'),2);assert.equal(reads('social-unread'),2,'missing social baseline retains HTTP fallback');assert.equal(f.scheduler.status().sentinels.private.unread,2)
  f.advance(5*minute+15_001);observe(2,{dm:dmCounts(2),social:socialCounts(1,0)},{dm:1,social:1});f.budget.record('social-unread');await f.scheduler.tick();assert.deepEqual(f.scheduler.status().notificationCatchUp,{dm:false,social:false});assert.equal(reads('dm-unread'),2);assert.equal(reads('social-unread'),3)
  f.advance(30*minute+15_001);await f.scheduler.tick();assert.equal(reads('dm-unread'),2);assert.equal(reads('social-unread'),3);assert.ok(f.dmCalls.length>=2);assert.ok(f.commentCalls.length>=2)
 }finally{await f.scheduler.closeAndWait();handoff.close();rmSync(f.dir,{recursive:true,force:true})}
})

test('a fresh browser lane receipt during a queued legacy catch-up defers the old HTTP without consuming the receipt',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},life=createNotificationLifecycle({accountTag:scope.tag,generation:scope.generation}),lease=life.begin();life.ready(lease,{requestCatchUp:true})
 const handoff=createBrowserNotificationHandoff({accountTag:scope.tag,generation:scope.generation,independentLanes:true});let source=life.source,release,entered,delay=true
 const queued=new Promise(r=>{entered=r});const f=fixture({getNotificationSource:()=>source,runAutomatic:async(_policy,task)=>{if(delay){delay=false;entered();await new Promise(r=>{release=r})}return task()}})
 try{f.scheduler.start();await queued
  handoff.observe({identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,snapshot:{dm:dmCounts(2)},counterRevisions:{dm:1}});source=handoff.source
  release();await wait();assert.equal(f.budget.status().lastReadAtByKind['dm-unread']||0,0);assert.equal(handoff.source(scope).dm.snapshot.followUnread,2)
  await f.scheduler.tick();assert.equal(handoff.source(scope).dm.snapshot,null);assert.equal(f.scheduler.status().notificationCatchUp.dm,false);assert.equal(f.scheduler.status().sentinels.private.unread,2)
 }finally{release?.();await f.scheduler.closeAndWait();handoff.close();life.close();rmSync(f.dir,{recursive:true,force:true})}
})


test('a late counter on the same reattached lane settles its previously acknowledged catch-up without another HTTP read',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},handoff=createBrowserNotificationHandoff({accountTag:scope.tag,generation:0,independentLanes:true})
 const f=fixture({notificationSource:handoff.source}),reads=k=>f.budget.status().byKind.find(x=>x.kind===k)?.hour||0
 const observe=(attached,revision,count)=>handoff.observe({identity:'verified',connection:'receiving',generation:1,officialObserverAttached:attached,snapshot:{dm:dmCounts(count)},counterRevisions:{dm:revision}})
 try{
  observe(true,1,0);f.budget.record('dm-unread');f.scheduler.start();await wait();assert.equal(f.scheduler.status().notificationCatchUp.dm,false)
  observe(false,1,0);await f.scheduler.tick();observe(true,1,0);await f.scheduler.tick()
  assert.equal(handoff.source(scope).catchUp,undefined);assert.equal(f.scheduler.status().notificationCatchUp.dm,true)
  f.advance(5*minute+15_001);observe(true,2,1);f.budget.record('dm-unread');await f.scheduler.tick()
  assert.equal(f.scheduler.status().sentinels.private.unread,1);assert.equal(f.scheduler.status().notificationCatchUp.dm,false)
  f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(reads('dm-unread'),2)
 }finally{await f.scheduler.closeAndWait();handoff.close();rmSync(f.dir,{recursive:true,force:true})}
})


test('queued refresh from a disconnected lease cannot consume the next connection revision with the same number',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},life=createNotificationLifecycle({accountTag:scope.tag,generation:0});let lease=life.begin(),delay=false,release,entered
 life.ready(lease);life.accept(lease,{dm:dmCounts(),social:socialCounts()})
 const f=fixture({notificationSource:life.source,runAutomatic:async(_policy,task)=>{if(delay){delay=false;entered();await new Promise(r=>{release=r})}return task()}})
 const reads=k=>f.budget.status().byKind.find(x=>x.kind===k)?.hour||0
 try{
  f.scheduler.start();await wait();f.advance(5*minute+15_001);life.requestRefresh(lease,1)
  const queued=new Promise(r=>{entered=r});delay=true;const tick=f.scheduler.tick();await queued
  life.disconnect(lease);lease=life.begin();life.ready(lease);life.accept(lease,{dm:dmCounts(2),social:socialCounts()});life.requestRefresh(lease,1)
  release();await tick
  assert.equal(reads('dm-unread'),0);assert.equal(reads('social-unread'),0)
  assert.equal(life.source(scope).dm.snapshot.followUnread,2);assert.deepEqual(life.source(scope).refresh,{dm:1,social:1})
  f.advance(15_001);await f.scheduler.tick();assert.equal(f.scheduler.status().sentinels.private.unread,2)
  // The newly committed counters still enforce the existing five-minute floor.
  f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(reads('dm-unread'),1)
  f.advance(15_001);await f.scheduler.tick();assert.equal(reads('social-unread'),1);assert.equal(life.source(scope).refresh,undefined)
 }finally{release?.();await f.scheduler.closeAndWait();life.close();rmSync(f.dir,{recursive:true,force:true})}
})

// Log-reproduced shape: live official DM hint, social baseline, no browser DM
// count, successful existing HTTP DM counter. No extra counter or detail loop.
test('live DM hint plus committed HTTP compensation completes independent DM handoff',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},handoff=createBrowserNotificationHandoff({accountTag:scope.tag,generation:0,independentLanes:true})
 const f=fixture({notificationSource:handoff.source,dmUnread:dmCounts(2)}),reads=k=>f.budget.status().byKind.find(x=>x.kind===k)?.hour||0
 const observe=(extra={})=>handoff.observe({identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,snapshot:{social:socialCounts(0,0)},counterRevisions:{social:1},...extra})
 try{
  observe();assert.equal(handoff.source(scope).confirmDmHttpBaseline,undefined)
  f.scheduler.start();await wait();assert.equal(reads('dm-unread'),1);assert.equal(handoff.source(scope).dm.mode,'http')
  observe({officialDmRevision:1,changeRevisions:{dm:1}});assert.equal(handoff.status().dmBaselineWait,'waiting-http-baseline')
  f.advance(5*minute+15_001);await f.scheduler.tick()
  assert.equal(reads('dm-unread'),2);assert.equal(handoff.source(scope).dm.mode,'push');assert.equal(handoff.source(scope).social.mode,'push')
  assert.equal(handoff.status().dmBaseline,false,'not a browser count');assert.equal(handoff.status().dmBaselineSource,'http-assisted');assert.equal(handoff.status().transport.mode,'push')
  assert.equal(f.scheduler.status().sentinels.private.unread,2);assert.equal(handoff.source(scope).catchUp,undefined)
  f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(reads('dm-unread'),2)
  observe({officialDmRevision:1,changeRevisions:{dm:1}});assert.equal(handoff.source(scope).dm.mode,'push')
  observe({officialDmRevision:1,changeRevisions:{dm:1},refreshRevision:1});f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(reads('dm-unread'),3,'real unread instruction retains compensation')
  observe({officialDmRevision:1,officialObserverAttached:false});assert.equal(handoff.source(scope).dm.mode,'http');assert.equal(handoff.status().transport.mode,'http');assert.equal(handoff.status().dmBaselineSource,null)
  observe({officialDmRevision:1});assert.equal(handoff.source(scope).confirmDmHttpBaseline,undefined,'old observer hint cannot qualify reattachment')
 }finally{await f.scheduler.closeAndWait();handoff.close();rmSync(f.dir,{recursive:true,force:true})}
})

test('DM HTTP proof receipt cannot cross reconnect, observer replacement, account or terminal denial',()=>{
 const scope={tag:'0123456789abcdef',generation:0},h=createBrowserNotificationHandoff({accountTag:scope.tag,generation:0,independentLanes:true})
 const observe=(extra={})=>h.observe({identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,officialDmRevision:1,snapshot:{social:socialCounts()},counterRevisions:{social:1},...extra})
 try{
  observe();const first=h.source(scope);assert.equal(typeof first.confirmDmHttpBaseline,'function');assert.equal(h.source({...scope,generation:1}),null)
  observe({officialObserverAttached:false});observe();assert.equal(first.confirmDmHttpBaseline(),false);assert.equal(h.source(scope).confirmDmHttpBaseline,undefined)
  observe({officialDmRevision:2});const second=h.source(scope);observe({connection:'not-observed',officialObserverAttached:false,officialDmRevision:0,snapshot:{}})
  observe();assert.equal(second.confirmDmHttpBaseline(),false);const third=h.source(scope);assert.equal(typeof third.confirmDmHttpBaseline,'function')
  observe({stopReason:'platform-refused'});assert.equal(third.confirmDmHttpBaseline(),false);assert.equal(h.source(scope).dm.mode,'blocked')
 }finally{h.close()}
})

test('DM HTTP baseline promotion requires successful ledger commit and fresh live receipt',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},h=createBrowserNotificationHandoff({accountTag:scope.tag,generation:0,independentLanes:true})
 const f=fixture({notificationSource:h.source,dmUnread:{followUnread:2}})
 try{
  h.observe({identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,officialDmRevision:1,changeRevisions:{dm:1},snapshot:{social:socialCounts()},counterRevisions:{social:1}})
  f.scheduler.start();await wait();assert.equal(h.source(scope).dm.mode,'http','invalid counter not committed');assert.equal(h.status().dmBaselineSource,null)
  f.setDm(dmCounts(2));f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(h.source(scope).dm.mode,'push')
 }finally{await f.scheduler.closeAndWait();h.close();rmSync(f.dir,{recursive:true,force:true})}
})


test('a browser list token won during queued host detail dispatch retains the original pending discovery without invoking the DM engine',async()=>{
 let count=0,entered,release;const queued=new Promise(r=>{entered=r})
 const f=fixture({runAutomatic:async(_policy,task)=>{if(++count===2){entered();await new Promise(r=>{release=r})}return task()}})
 try{
  f.scheduler.start();await queued
  f.budget.record('dm-list');release();await wait()
  assert.equal(f.dmCalls.length,0)
  assert.equal(f.scheduler.status().sentinels.private.pending,true)
  assert.equal(f.scheduler.status().checks.dmDetails.lastDetails.skipped,'read-budget-deferred')
  f.advance(5*minute);await f.scheduler.tick();assert.equal(f.dmCalls.length,1)
  assert.equal(f.scheduler.status().sentinels.private.pending,false)
 }finally{release?.();await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

// Actual 2026-12-08 observation: generic official notifications arrive,
// browser DM counter is starved by shared reads, no specific DM hint.
// They qualify listener delivery, never manufacture a DM discovery event.
test('generic official unread hint plus fresh HTTP DM count completes handoff without a DM-specific event',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},h=createBrowserNotificationHandoff({accountTag:scope.tag,generation:0,independentLanes:true})
 const f=fixture({notificationSource:h.source,dmUnread:dmCounts(2)}),reads=k=>f.budget.status().byKind.find(x=>x.kind===k)?.hour||0
 const observe=(extra={})=>h.observe({identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,officialDmRevision:0,officialUnreadRevision:0,snapshot:{social:socialCounts()},counterRevisions:{social:1},...extra})
 try{
  observe();assert.equal(h.source(scope).confirmDmHttpBaseline,undefined,'heartbeat and attached alone are not sufficient')
  f.scheduler.start();await wait();assert.equal(reads('dm-unread'),1);assert.equal(h.source(scope).dm.mode,'http')
  observe({officialUnreadRevision:4,refreshRevision:4});assert.equal(h.source(scope).hints,null);assert.equal(h.status().dmBaselineWait,'waiting-http-baseline')
  const proof=h.source(scope);assert.equal(typeof proof.confirmDmHttpBaseline,'function')
  f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(reads('dm-unread'),2);assert.equal(h.source(scope).dm.mode,'push');assert.equal(h.status().dmBaselineSource,'http-assisted');assert.equal(h.source(scope).hints,null)
  f.advance(15_001);await f.scheduler.tick();f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(reads('dm-unread'),2,'no repeated DM polling during quiet push')
  observe({officialUnreadRevision:4,refreshRevision:4,officialObserverAttached:false});assert.equal(h.source(scope).dm.mode,'http');assert.equal(proof.confirmDmHttpBaseline(),false)
  observe({officialUnreadRevision:4,refreshRevision:4});assert.equal(h.source(scope).confirmDmHttpBaseline,undefined,'previous observer generic hint cannot qualify')
  observe({officialUnreadRevision:5,refreshRevision:5});const next=h.source(scope);assert.equal(typeof next.confirmDmHttpBaseline,'function')
  observe({connection:'not-observed',officialObserverAttached:false,snapshot:{}});assert.equal(next.confirmDmHttpBaseline(),false)
 }finally{await f.scheduler.closeAndWait();h.close();rmSync(f.dir,{recursive:true,force:true})}
})


test('generic official unread hint plus committed HTTP counts independently promotes both lanes without browser requests',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},h=createBrowserNotificationHandoff({accountTag:scope.tag,generation:0,independentLanes:true})
 const f=fixture({notificationSource:h.source,dmUnread:dmCounts(2),socialUnread:socialCounts(0,0)}),reads=k=>f.budget.status().byKind.find(x=>x.kind===k)?.hour||0
 const observe=(extra={})=>h.observe({identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,officialUnreadRevision:1,refreshRevision:1,snapshot:{},counterRevisions:{},...extra})
 try{
  observe({officialUnreadRevision:0,refreshRevision:0});assert.equal(h.source(scope).confirmSocialHttpBaseline,undefined)
  observe();const old=h.source(scope);assert.equal(typeof old.confirmSocialHttpBaseline,'function');assert.equal(old.hints,null)
  f.scheduler.start();await wait();assert.equal(h.source(scope).dm.mode,'push');assert.equal(h.source(scope).social.mode,'http')
  f.advance(15_001);await f.scheduler.tick();assert.equal(h.source(scope).social.mode,'push');assert.equal(h.status().socialBaselineSource,'http-assisted');assert.equal(h.status().socialBaseline,false);assert.equal(h.status().transport.mode,'push')
  f.advance(15_001);await f.scheduler.tick();f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(reads('dm-unread'),1);assert.equal(reads('social-unread'),1)
  observe({officialObserverAttached:false});assert.equal(h.source(scope).social.mode,'http');assert.equal(old.confirmSocialHttpBaseline(),false)
  observe();assert.equal(h.source(scope).confirmSocialHttpBaseline,undefined)
  observe({officialUnreadRevision:2,refreshRevision:2});const receipt=h.source(scope);assert.equal(typeof receipt.confirmSocialHttpBaseline,'function')
  observe({connection:'not-observed',officialObserverAttached:false});assert.equal(receipt.confirmSocialHttpBaseline(),false)
 }finally{await f.scheduler.closeAndWait();h.close();rmSync(f.dir,{recursive:true,force:true})}
})

test('invalid interaction counter cannot promote the HTTP-assisted social lane',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},h=createBrowserNotificationHandoff({accountTag:scope.tag,generation:0,independentLanes:true})
 const f=fixture({notificationSource:h.source,socialUnread:{mode:'split',replyCount:0}})
 try{h.observe({identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,officialUnreadRevision:1,refreshRevision:1,snapshot:{dm:dmCounts()},counterRevisions:{dm:1}})
 f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick();assert.equal(h.source(scope).social.mode,'http');assert.equal(h.status().socialBaselineSource,null)
 f.setSocial(socialCounts());f.advance(5*minute+15_001);await f.scheduler.tick();f.advance(15_001);await f.scheduler.tick();assert.equal(h.source(scope).social.mode,'push')
 }finally{await f.scheduler.closeAndWait();h.close();rmSync(f.dir,{recursive:true,force:true})}
})

test('push active conversation can use existing detail lane while full-list reconciliation is waiting for its original floor',async()=>{
 let snapshot=dmCounts(),hints=null
 const f=fixture({notificationSource:({tag,generation})=>({accountTag:tag,generation,dm:{mode:'push',snapshot},social:{mode:'push'},hints,acknowledge(){snapshot=null;hints=null;return true}})})
 try{f.scheduler.start();await wait();assert.deepEqual(f.dmCalls,[{}]);f.advance(minute);hints={dm:true};f.setFast('123456');await f.scheduler.tick()
 assert.deepEqual(f.dmCalls,[{},{fastUid:'123456'}]);assert.equal(f.scheduler.status().sentinels.private.pending,true)
 f.advance(29*minute);await f.scheduler.tick();assert.deepEqual(f.dmCalls,[{},{fastUid:'123456'},{}]);assert.equal(f.scheduler.status().sentinels.private.pending,false)
 assert.equal(f.budget.status().byKind.find(r=>r.kind==='dm-unread'),undefined)
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})


test('push event prioritizes active detail once even when list is available; pending unknown sender cannot starve',async()=>{
 let snapshot=dmCounts(),hints=null,key={}
 const f=fixture({notificationSource:({tag,generation})=>({accountTag:tag,generation,dm:{mode:'push',snapshot,catchUpKey:key},social:{mode:'push'},hints,acknowledge(){snapshot=null;hints=null;return true}})})
 try{f.scheduler.start();await wait();assert.deepEqual(f.dmCalls,[{}]);f.advance(30*minute)
 f.setFast('123456');hints={dm:true};await f.scheduler.tick()
 assert.deepEqual(f.dmCalls,[{},{fastUid:'123456'}]);assert.equal(f.scheduler.status().sentinels.private.pending,true)
 // A fresh hint must not postpone a now-due list forever.
 f.setFast('234567');hints={dm:true};await f.scheduler.tick()
 assert.deepEqual(f.dmCalls,[{},{fastUid:'123456'},{}]);assert.equal(f.scheduler.status().sentinels.private.pending,false)
 await f.scheduler.tick();assert.equal(f.dmCalls.length,3)
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('old-connection active hint is not reused on reconnect; durable unknown discovery is retained',async()=>{
 let snapshot=dmCounts(),hints=null,key={};let hold=false
 const f=fixture({notificationSource:({tag,generation})=>({accountTag:tag,generation,dm:{mode:'push',snapshot,catchUpKey:key},social:{mode:'push'},hints,acknowledge(){snapshot=null;hints=null;return true}}),runAutomatic:async(_policy,task)=>{if(hold){key={};hold=false}return task()}})
 try{f.scheduler.start();await wait();f.advance(minute);f.setFast('123456');hints={dm:true};hold=true;await f.scheduler.tick()
 assert.deepEqual(f.dmCalls,[{}]);assert.equal(f.scheduler.status().sentinels.private.pending,true)
 f.setFast('123456');await f.scheduler.tick();assert.deepEqual(f.dmCalls,[{}]);f.advance(29*minute);await f.scheduler.tick()
 assert.deepEqual(f.dmCalls,[{},{}]);assert.equal(f.scheduler.status().sentinels.private.pending,false)
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('实际调度读取携带启动、备用哨兵和周期核对业务来源',async()=>{
 const f=fixture();try{f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick();
 assert.deepEqual(f.reasons.filter(r=>r.kind==='dm-unread'||r.kind==='dm-list'),[{kind:'dm-unread',reason:'startup-baseline'},{kind:'dm-list',reason:'startup-baseline'}]);
 f.advance(5*minute);await f.scheduler.tick();assert.equal(f.reasons.filter(r=>r.kind==='dm-unread').at(-1).reason,'http-fallback');
 f.advance(30*minute);await f.scheduler.tick();assert.equal(f.reasons.filter(r=>r.kind==='dm-list').at(-1).reason,'periodic-reconciliation');
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('quiet current verified connection completes DM handoff with committed count; paused replies never run',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},h=createBrowserNotificationHandoff({accountTag:scope.tag,generation:0,independentLanes:true});const f=fixture({notificationSource:h.source,config:{interactionRepliesEnabled:false}}),reads=k=>f.budget.status().byKind.find(x=>x.kind===k)?.hour||0
 const state={identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,verifiedAt:1799999999999,lastReceivedAt:1800000000000,receivedFrames:1,snapshot:{social:socialCounts()},counterRevisions:{social:1}}
 try{
  h.observe(state);assert.equal(h.source(scope).hints,null);assert.equal(h.source(scope).dm.mode,'http');assert.equal(typeof h.source(scope).confirmDmHttpBaseline,'function')
  f.scheduler.start();await wait();assert.equal(reads('dm-unread'),1);assert.equal(h.source(scope).dm.mode,'push');assert.equal(h.source(scope).social.mode,'push');assert.equal(h.status().dmBaselineSource,'http-verified-connection');assert.equal(h.source(scope).hints,null)
  const socialReads=reads('social-unread');for(let i=0;i<3;i++){f.advance(5*minute+15_001);await f.scheduler.tick()}
  assert.equal(reads('dm-unread'),1);assert.equal(reads('social-unread'),socialReads);assert.equal(f.dmCalls.length,0);assert.equal(f.commentCalls.length,0)
  h.observe({...state,officialUnreadRevision:1,refreshRevision:1});f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(reads('dm-unread'),2);assert.equal(f.dmCalls.length,0);assert.equal(f.commentCalls.length,0)
  h.observe({...state,connection:'not-observed',lastReceivedAt:null});assert.equal(h.source(scope)?.dm.mode??'http','http');assert.equal(h.status().dmBaselineSource,null)
 }finally{await f.scheduler.closeAndWait();h.close();rmSync(f.dir,{recursive:true,force:true})}
})

test('notification result telemetry never carries previous account generation into current health',async()=>{
 let generation=0;const f=fixture({getAccountGeneration:()=>generation,config:{interactionRepliesEnabled:false}})
 try{f.scheduler.start();await wait();assert.equal(f.scheduler.status().checks.dm.lastResult,'completed');generation++;const s=f.scheduler.status();assert.equal(s.checks.dm.lastResult,'');assert.equal(s.checks.dm.lastFinishedAt,0);assert.equal(s.checks.dm.polling,false)}finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})


test('committed previous count does not mislabel a fresh quiet WebSocket handoff as steady HTTP fallback',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},h=createBrowserNotificationHandoff({accountTag:scope.tag,generation:0,independentLanes:true});const f=fixture({notificationSource:h.source,config:{interactionRepliesEnabled:false}})
 const state={identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,verifiedAt:1799999999999,lastReceivedAt:1800000000000,receivedFrames:1,snapshot:{social:socialCounts()},counterRevisions:{social:1}}
 try{
  f.scheduler.start();await wait();assert.equal(f.reasons.filter(r=>r.kind==='dm-unread').length,1)
  h.observe(state);f.advance(15_001);await f.scheduler.tick();assert.equal(f.reasons.filter(r=>r.kind==='dm-unread').length,1,'respect prior interval')
  f.advance(5*minute);await f.scheduler.tick();assert.equal(f.reasons.filter(r=>r.kind==='dm-unread').at(-1).reason,'reconnect-catchup');assert.equal(h.source(scope).dm.mode,'push')
  const n=f.reasons.filter(r=>r.kind==='dm-unread').length;f.advance(5*minute+15_001);await f.scheduler.tick();assert.equal(f.reasons.filter(r=>r.kind==='dm-unread').length,n)
 }finally{await f.scheduler.closeAndWait();h.close();rmSync(f.dir,{recursive:true,force:true})}
})


test('committed interaction count catches up on a quiet verified connection without steady HTTP polling',async()=>{
 const scope={tag:'0123456789abcdef',generation:0},h=createBrowserNotificationHandoff({accountTag:scope.tag,generation:0,independentLanes:true});const f=fixture({notificationSource:h.source,config:{interactionRepliesEnabled:false}})
 const state={identity:'verified',connection:'receiving',generation:1,officialObserverAttached:true,verifiedAt:1799999999999,lastReceivedAt:1800000000000,receivedFrames:1,snapshot:{dm:dmCounts()},counterRevisions:{dm:1}}
 const reasons=()=>f.reasons.filter(r=>r.kind==='social-unread').map(r=>r.reason)
 try{
  f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick();assert.deepEqual(reasons(),['startup-baseline'])
  h.observe(state);assert.equal(h.source(scope).social.mode,'http');assert.equal(typeof h.source(scope).confirmSocialHttpBaseline,'function')
  f.advance(15_001);await f.scheduler.tick();assert.deepEqual(reasons(),['startup-baseline'],'respect prior interval')
  f.advance(5*minute);await f.scheduler.tick();assert.deepEqual(reasons(),['startup-baseline','reconnect-catchup']);assert.equal(h.source(scope).social.mode,'push');assert.equal(h.status().socialBaselineSource,'http-verified-connection')
  f.advance(5*minute+15_001);await f.scheduler.tick();assert.deepEqual(reasons(),['startup-baseline','reconnect-catchup']);assert.equal(f.commentCalls.length,0);assert.equal(f.dmCalls.length,0)
 }finally{await f.scheduler.closeAndWait();h.close();rmSync(f.dir,{recursive:true,force:true})}
})


test('fresh HTTP fallback defaults to ten minutes for both unread counters',async()=>{
 const f=fixture({config:{dmSentinelMinutes:undefined,socialSentinelMinutes:undefined}});try{
  f.scheduler.start();await wait();f.advance(15001);await f.scheduler.tick();
  assert.equal(f.scheduler.status().sentinels.private.intervalMinutes,10);assert.equal(f.scheduler.status().sentinels.interaction.intervalMinutes,10);
  f.advance(5*minute);await f.scheduler.tick();assert.equal(f.budget.status().byKind.find(x=>x.kind==='dm-unread').hour,1);
  f.advance(5*minute);await f.scheduler.tick();assert.equal(f.budget.status().byKind.find(x=>x.kind==='dm-unread').hour,2);
 }finally{f.scheduler.stop();rmSync(f.dir,{recursive:true,force:true})}
})

test('default 60 minute idle reconciliation does not delay real changes beyond list floor',async()=>{
 const f=fixture({config:{dmReconciliationMinutes:undefined},listFloorMinutes:10});try{
 f.scheduler.start();await wait();f.advance(15_001);await f.scheduler.tick();const n=f.dmCalls.length;
 f.setDm(dmCounts(1));f.advance(5*minute);await f.scheduler.tick();assert.equal(f.dmCalls.length,n);assert.equal(f.scheduler.status().sentinels.private.pending,true);
 f.setFast('123456');await f.scheduler.tick();assert.equal(f.dmCalls.at(-1).fastUid,'123456');assert.equal(f.scheduler.status().sentinels.private.pending,true);
 f.advance(5*minute);await f.scheduler.tick();assert.equal(f.dmCalls.length,n+2);assert.equal(f.scheduler.status().sentinels.private.pending,false);
 f.advance(50*minute);await f.scheduler.tick();assert.equal(f.dmCalls.length,n+2);
 f.advance(10*minute);await f.scheduler.tick();assert.equal(f.dmCalls.length,n+3);
 }finally{await f.scheduler.closeAndWait();rmSync(f.dir,{recursive:true,force:true})}
})

test('cached list drains at existing sentinel cadence without list gate bypass or newer discovery acknowledgement',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'dm-cache-scheduler-'));let t=1_800_000_000_000,unread=0,lists=0,reads=0,cache=null,floor=0,fast='';
 const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=> '0123456789abcdef',now:()=>t,
 getConfig:()=>({masterEnabled:true,dmWatch:true,dmSentinelMinutes:10}),readPrivateUnread:async()=>dmCounts(unread),
 readBudget:{status:()=>({blocked:false,dmListNextAt:floor})},comments:{poll:async()=>({})},logger:{error(){}},
 dm:{hasDiscoverySnapshot:()=>cache!==null,nextFastUid:()=>{const v=fast;fast='';return v},poll:async opts=>{
 if(opts.fastUid)return {ok:true};if(!cache){assert.ok(t>=floor);lists++;floor=t+30*minute;cache={revision:opts.discoveryRevision,remaining:2}}
 reads++;const revision=cache.revision;cache.remaining--;const remaining=cache.remaining;if(!remaining)cache=null;return {ok:true,discoveryRevision:revision,scanRemaining:remaining};}}})
 try{scheduler.start();await wait();assert.equal(lists,1);assert.equal(reads,1);t+=5*minute;await scheduler.tick();assert.equal(reads,1);
 unread=1;t+=5*minute;await scheduler.tick();assert.equal(reads,2);assert.equal(lists,1);assert.equal(scheduler.status().sentinels.private.pending,true);
 t+=20*minute;await scheduler.tick();assert.equal(lists,2);assert.equal(reads,3);
 }finally{await scheduler.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})