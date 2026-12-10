import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
const gate=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}
const turn=()=>new Promise(r=>setImmediate(r))
const dir=t=>{const p=mkdtempSync(join(tmpdir(),'fish-drain-'));t.after(()=>rmSync(p,{recursive:true,force:true}));return p}
const logger={info(){},warn(){},error(){}}

test('interaction batch terminal stop waits for running model and rejects queued/new work',async()=>{
 const started=gate(),hold=gate();let calls=0
 const batch=createInteractionBatcher({logger,batchSize:1,getPersona:()=>'',invoke:async()=>{calls++;started.resolve();await hold.promise;return JSON.stringify({items:[{id:'0',action:'reply',reply:'fixture'}]})}})
 const current=batch.generate({kind:'dm',uid:'1',text:'fixture'});const settled=current.catch(e=>e)
 await started.promise
 const queued=batch.generate({kind:'dm',uid:'2',text:'queued'});const rejected=assert.rejects(queued,/插件正在退出/)
 const stop=batch.closeAndWait();let done=false;void stop.then(()=>done=true)
 await rejected;await assert.rejects(batch.generate({kind:'dm',uid:'3',text:'late'}),/插件正在退出/)
 await turn();assert.equal(done,false);hold.resolve();await settled;assert.equal(await stop,true);assert.equal(calls,1)
})

test('notification scheduler waits for counter request before terminal completion; no follow-on polling',async t=>{
 const started=gate(),hold=gate();let reads=0,details=0
 const scheduler=createInteractionScheduler({dataDir:dir(t),getAccountTag:()=> '0123456789abcdef',getConfig:()=>({masterEnabled:true,dmWatch:true,commentWatchReplies:true}),dm:{poll:async()=>{details++;return {ok:true}}},comments:{poll:async()=>{details++;return {ok:true}}},readPrivateUnread:async()=>{reads++;started.resolve();await hold.promise;return {followUnread:0,unfollowUnread:0,dustbinUnread:0,unfollowPushUnread:0,dustbinPushUnread:0,bizFollowUnread:0,bizUnfollowUnread:0,customUnread:0}},readSocialUnread:async()=>{reads++;return {mode:'split',replyCount:0,atCount:0,likeCount:0,replyAtTotal:0}},logger})
 scheduler.start();await started.promise
 const stop=scheduler.closeAndWait();let done=false;void stop.then(()=>done=true)
 scheduler.start();await scheduler.tick();await turn();assert.equal(done,false)
 hold.resolve();assert.equal(await stop,true);assert.equal(reads,1);assert.equal(details,0);assert.equal(scheduler.status().running,false)
})

test('main Session terminal close waits for actual Host followup, refuses new work and observer restart',async t=>{
 const started=gate(),hold=gate();let calls=0,registered=0,removed=0
 const agent={id:'abc',ctx:{on(){registered++;return ()=>removed++}},followup:async()=>{calls++;started.resolve();await hold.promise}}
 const bridge=createMainSessionBridge({dataDir:dir(t),agents:{list:()=>[agent]},getConfig:()=>({mainSessionId:'abc',mainSessionBridgeEnabled:false,ownerSpontaneousChatEnabled:true}),getWatched:()=>[],getComments:()=>({rows:[]}),logger})
 bridge.refreshIntegration();assert.equal(registered,2)
 const pending=bridge.test();await started.promise
 const stop=bridge.closeAndWait();let done=false;void stop.then(()=>done=true);bridge.start();bridge.refreshIntegration()
 assert.equal(removed,2);assert.equal(registered,2);assert.equal((await bridge.test()).ok,false);await turn();assert.equal(done,false)
 hold.resolve();assert.equal((await pending).ok,true);assert.equal(await stop,true);assert.equal(calls,1)
})

test('main Session close cancels delayed startup, including restart of ordinary stop',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});let maintenance=0
 const bridge=createMainSessionBridge({dataDir:dir(t),agents:{list:()=>[]},getConfig:()=>({}),getWatched:()=>[],getComments:()=>({rows:[]}),onMaintenanceTick:()=>maintenance++,logger})
 bridge.start();bridge.stop();bridge.start();t.mock.timers.tick(5000);assert.equal(maintenance,1)
 await bridge.closeAndWait();bridge.start();t.mock.timers.tick(60000);assert.equal(maintenance,1)
})

import {createLifeVideoActionBridge} from '../lib/life-video-action-bridge.mjs'
const videoBridge=options=>createLifeVideoActionBridge({getAccountUid:()=> '1234',getAccountTag:()=> '0123456789abcdef',choose:async()=>({ok:false}),verify:()=>({ok:true}),receipt:()=>{},...options})
test('video gateway stop during listen waits and cannot reopen',async()=>{
 const bridge=videoBridge();const starting=bridge.start();const rejected=assert.rejects(starting,/video-bridge-closed/)
 assert.equal(await bridge.closeAndWait(),true);await rejected;assert.equal(bridge.status().ready,false);assert.deepEqual(bridge.env(),{});await assert.rejects(bridge.start(),/video-bridge-closed/)
})
test('video gateway terminal drain waits for HTTP decision and never issues a late grant',async t=>{
 const entered=gate(),hold=gate(),receipts=[]
 const bridge=videoBridge({choose:async()=>{entered.resolve();await hold.promise;return {ok:true,proof:{id:'fixture'}}},receipt:(_proof,result)=>receipts.push(result)})
 t.after(()=>bridge.closeAndWait());await bridge.start();const env=bridge.env()
 const response=fetch(env.BILI_LIFE_ACTION_URL+'/life-action',{method:'POST',headers:{authorization:'Bearer '+env.BILI_LIFE_ACTION_TOKEN,'content-type':'application/json'},body:JSON.stringify({uid:'1234',tool:'bili_video_like',target:'BV1234567890',reason:'fixture'})})
 await entered.promise;const stop=bridge.closeAndWait();let done=false;void stop.then(()=>done=true);await turn();assert.equal(done,false);assert.deepEqual(bridge.env(),{})
 hold.resolve();const res=await response;assert.equal(res.status,409);assert.equal((await res.json()).grant,undefined);assert.equal(await stop,true);assert.deepEqual(receipts,[{status:'not-sent'}]);assert.equal(bridge.status().pending,0)
})
