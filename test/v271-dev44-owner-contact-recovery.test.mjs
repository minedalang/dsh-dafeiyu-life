import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {checkOwnerContact,ownerContactPolicy,ownerContactPresetFields,ownerContactPresetUpgrade,resolveOwnerContactPresetPatch} from '../lib/owner-contact-policy.mjs'
import {classifyPollFailure,createNetworkPollBackoff} from '../lib/network-poll-backoff.mjs'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
const tag='1234567890abcdef'
const date=(hour,min=0)=>new Date(2026,10,9,hour,min,0,0).getTime()
const withDir=async callback=>{const dir=mkdtempSync(join(tmpdir(),'dsh-dev44-'));try{await callback(dir)}finally{rmSync(dir,{force:true,recursive:true})}}
test('contact preset cards express access limits, not compulsory personality',()=>{
 assert.deepEqual(ownerContactPolicy({ownerContactPreset:'quiet'}),{preset:'quiet',startHour:8,endHour:23,cooldownMinutes:90,dailyLimit:0,silenceMinutes:60})
 assert.equal(ownerContactPolicy({ownerContactPreset:'lively'}).dailyLimit,0)
 assert.equal(ownerContactPolicy({ownerContactPreset:'custom',ownerContactStartHour:21,ownerContactEndHour:6,ownerContactSilenceMinutes:70}).silenceMinutes,70)
 assert.equal(checkOwnerContact({config:{ownerContactPreset:'natural'},now:date(23)}).reason,'quiet-hours')
 assert.equal(checkOwnerContact({config:{ownerContactPreset:'lively'},now:date(8)}).eligible,true)
 assert.equal(checkOwnerContact({config:{ownerContactPreset:'custom',ownerContactStartHour:22,ownerContactEndHour:6},now:date(23)}).eligible,true)
 assert.equal(checkOwnerContact({config:{ownerContactPreset:'natural'},now:date(12),attempts:[{at:date(11,45)}]}).reason,'cooldown')
 const attempts=[{at:date(8)},{at:date(10)},{at:date(12)},{at:date(14)}]
 assert.equal(checkOwnerContact({config:{ownerContactPreset:'quiet'},now:date(19),attempts}).eligible,true)
 assert.equal(checkOwnerContact({config:{ownerContactPreset:'quiet'},now:date(15,29),attempts}).reason,'cooldown')
 assert.equal(checkOwnerContact({config:{ownerContactPreset:'quiet'},now:date(15,30),attempts}).eligible,true)
 assert.equal(checkOwnerContact({config:{ownerContactPreset:'custom',ownerContactStartHour:8,ownerContactEndHour:23,ownerContactDailyLimit:4,ownerContactCooldownMinutes:90},now:date(19),attempts}).reason,'daily-limit')
})
test('all three named presets migrate actual stale persisted values, preserving selection and authorization',()=>{
 const raw={ownerContactStartHour:9,ownerContactEndHour:22,ownerContactCooldownMinutes:240,ownerContactDailyLimit:2,ownerContactSilenceMinutes:45,ownerSpontaneousChatEnabled:false,mainSessionSilenceFollowupEnabled:false,unrelated:'keep',_set:['ownerContactPreset','ownerSpontaneousChatEnabled']}
 for(const [preset,cooldown,daily,silence] of [['quiet',90,0,60],['natural',30,0,20],['lively',15,0,10]]){
  const old={...raw,ownerContactPreset:preset},next=ownerContactPresetUpgrade(old,old)
  assert.deepEqual(next,{...old,ownerContactStartHour:8,ownerContactEndHour:23,ownerContactCooldownMinutes:cooldown,ownerContactDailyLimit:daily,ownerContactSilenceMinutes:silence})
  assert.equal(ownerContactPresetUpgrade(next,next),null)
  assert.deepEqual(resolveOwnerContactPresetPatch(old,{ownerContactPreset:preset}),{ownerContactPreset:preset,...ownerContactPresetFields(next)})
 }
 const custom={...raw,ownerContactPreset:'custom'};assert.equal(ownerContactPresetUpgrade(custom,custom),null)
 assert.deepEqual(resolveOwnerContactPresetPatch(custom,{ownerContactCooldownMinutes:12}),{ownerContactCooldownMinutes:12})
 assert.deepEqual(resolveOwnerContactPresetPatch(raw,{ownerSpontaneousChatEnabled:false}),{ownerSpontaneousChatEnabled:false})
})
test('lively contact allows repeated opportunities only after 15 minutes and does not bypass permission',()=>{
 const config={ownerContactPreset:'lively'},attempts=[{at:date(9)},{at:date(10)},{at:date(11)},{at:date(12)}]
 assert.equal(checkOwnerContact({config,attempts,now:date(12,14)}).reason,'cooldown')
 assert.equal(checkOwnerContact({config,attempts,now:date(12,15)}).eligible,true)
 assert.equal(checkOwnerContact({config,attempts,now:date(12,15),permission:false}).reason,'not-authorized')
})
test('Bilibili failure classification covers -509, DNS, timeout and connection reset',()=>{
 for(const message of ['HTTP 200 code=-509 请求过于频繁','HTTP 429 rate limit'])assert.equal(classifyPollFailure(message),'rate-limit')
 for(const message of ['ENOTFOUND api.vc.bilibili.com','getaddrinfo failed','ETIMEDOUT','ECONNRESET'])assert.equal(classifyPollFailure(message),'network')
 assert.equal(classifyPollFailure(''), '')
})
test('persistent network backoff survives restart and is isolated by account and lanes',async()=>withDir(async dir=>{
 let now=date(12),scope=tag
 const make=()=>createNetworkPollBackoff({dataDir:dir,getAccountTag:()=>scope,now:()=>now})
 let a=make();a.settle('dm','code=-509')
 assert.equal(make().check('dm').allowed,false)
 assert.equal(make().check('replies').allowed,true)
 assert.equal(make().check('dm').remainingMs,900000) // DM -509 protection: 15 minutes, not the old 5-minute retry
 now+=900000;a=make();assert.equal(a.check('dm').allowed,true)
 a.settle('dm','ENOTFOUND');assert.equal(make().check('dm').remainingMs,10*60_000) // DNS cannot prove -509 recovery
 scope='fedcba9876543210';assert.equal(make().check('dm').allowed,true)
 scope=tag;now+=10*60_000;a.settle('dm','');assert.equal(make().check('dm').recoverySuccesses,1);assert.equal(make().check('dm').allowed,false)
}))
test('ordinary network backoff is capped at five-minute recovery probes and manual recovery clears only CAS-matched network lanes',async()=>withDir(async dir=>{
 let now=date(12),scope=tag
 const backoff=createNetworkPollBackoff({dataDir:dir,getAccountTag:()=>scope,now:()=>now})
 for(let i=0;i<5;i++)backoff.settle('replies','getaddrinfo failed')
 const status=backoff.status()
 assert.equal(status.replies.streak,5)
 assert.equal(status.replies.remainingMs,5*60_000)
 backoff.settle('mentions','ENOTFOUND')
 backoff.settle('dm','HTTP 200 code=-509')
 const before=backoff.status()
 const result=backoff.clearNetwork({replies:before.replies.nextAt,mentions:before.mentions.nextAt,dm:before.dm.nextAt})
 assert.equal(result.ok,true)
 assert.deepEqual(result.cleared,['replies','mentions'])
 assert.equal(backoff.check('replies').allowed,true)
 assert.equal(backoff.check('mentions').allowed,true)
 assert.equal(backoff.check('dm').category,'rate-limit')
 assert.equal(backoff.check('dm').allowed,false)
 assert.equal(backoff.clearNetwork({dm:before.dm.nextAt}).ok,false)
}))
test('legacy 40-minute network backoff gets one immediate recovery probe while rate-limit remains intact',async()=>withDir(async dir=>{
 let now=date(12)
 writeFileSync(join(dir,'interaction-network-backoff.json'),JSON.stringify({version:1,scope:tag,lanes:{
  replies:{category:'network',streak:5,nextAt:now+40*60_000},
  mentions:{category:'network',streak:5,nextAt:now+40*60_000},
  dm:{category:'rate-limit',streak:5,nextAt:now+180*60_000},
 }}))
 const backoff=createNetworkPollBackoff({dataDir:dir,getAccountTag:()=>tag,now:()=>now})
 assert.equal(backoff.check('replies').allowed,true)
 assert.equal(backoff.check('mentions').allowed,true)
 assert.equal(backoff.check('dm').allowed,false)
 assert.equal(backoff.check('dm').nextAt,now+180*60_000)
 const migrated=JSON.parse(readFileSync(join(dir,'interaction-network-backoff.json'),'utf8'))
 assert.equal(migrated.version,2)
 assert.equal(migrated.lanes.replies.nextAt,now)
 assert.equal(migrated.lanes.mentions.nextAt,now)
 assert.equal(migrated.lanes.dm.category,'rate-limit')
 backoff.settle('replies','ENOTFOUND')
 assert.equal(backoff.check('replies').remainingMs,5*60_000)
}))

test('a skipped five-minute unread probe does not clear a stored network failure',async()=>withDir(async dir=>{
 let now=date(11),calls=0,reads=0
 const cfg={masterEnabled:true,dmWatch:true,commentWatchReplies:false,commentAtEnabled:false}
 const backoff=createNetworkPollBackoff({dataDir:dir,getAccountTag:()=>tag,now:()=>now})
 backoff.settle('dm','ENOTFOUND')
 now+=2*60_000
 const scheduler=createInteractionScheduler({dataDir:dir,getAccountTag:()=>tag,now:()=>now,getConfig:()=>cfg,
  dm:{poll:async()=>{throw Error('unexpected full inbox scan')},nextFastUid:()=>null},comments:{poll:async()=>({sent:0})},
  readPrivateUnread:async()=>{calls++;return {skipped:'busy'}},
  readBudget:{status:()=>({blocked:false,byKind:[],retryAt:0})},logger:{error(){}}})
 try{
  scheduler.start();await new Promise(resolve=>setTimeout(resolve,12));await scheduler.tick()
  assert.ok(calls>=1) // A skipped local probe need not consume a Bilibili request budget.
  assert.equal(backoff.check('dm').category,'network')
 }finally{scheduler.stop()}
}))

test('five-minute sentinel suppresses all DM read requests during a persisted -509 cooldown',async()=>withDir(async dir=>{
 let now=date(11),calls=0,attempts=0,lastAt=0
 const cfg={masterEnabled:true,dmWatch:true,commentWatchReplies:false,commentAtEnabled:false}
 const budget={status:()=>({blocked:false,retryAt:0,byKind:[{kind:'dm-unread',hour:attempts}],
  lastReadAtByKind:lastAt?{'dm-unread':lastAt}:{},dmListIntervalMinutes:5,dmUnreadNextAt:lastAt?lastAt+5*60_000:0})}
 const setup=()=>createInteractionScheduler({dataDir:dir,getAccountTag:()=>tag,now:()=>now,getConfig:()=>cfg,readBudget:budget,
  readPrivateUnread:async()=>{calls++;attempts++;lastAt=now;if(calls===1)throw Error('HTTP 200 code=-509');
    return {followUnread:0,unfollowUnread:0,dustbinUnread:0}},
  dm:{poll:async()=>({ok:true,sent:0}),nextFastUid:()=>null},comments:{poll:async()=>({sent:0})},logger:{error(){}}})
 let scheduler=setup()
 try{
  scheduler.start();await new Promise(resolve=>setTimeout(resolve,12));await scheduler.tick()
  assert.equal(calls,1)
  assert.equal(createNetworkPollBackoff({dataDir:dir,getAccountTag:()=>tag,now:()=>now}).check('dm').category,'rate-limit')
  now+=60_000;await scheduler.tick();assert.equal(calls,1)
  scheduler.stop();scheduler=setup();scheduler.start();await new Promise(resolve=>setTimeout(resolve,12));await scheduler.tick();assert.equal(calls,1)
  now+=15*60_000;await scheduler.tick();assert.equal(calls,2)
 }finally{scheduler.stop()}
}))
test('main and Bstation owner DM share one durable contact quota and ID replay gate',async()=>withDir(async dir=>{
 const agent={id:'main',followup:async()=>{}}
 const config={masterEnabled:true,lifeAgentMode:'active',mainSessionBridgeEnabled:true,mainSessionId:'main',ownerSpontaneousChatEnabled:true,
  ownerDmAgentEnabled:true,ownerDmSilenceFollowupEnabled:true,dmWatch:true,dmOwnerUid:'123',ownerContactPreset:'quiet'}
 let clock=date(12)
 const make=()=>createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:()=>config,getAccountTag:()=>tag,
   getWatched:()=>[],getComments:()=>({rows:[]}),now:()=>clock})
 const bridge=make(), source=tag+':dm-silence:'+'a'.repeat(24)
 assert.equal(bridge.reserveOwnerContact({channel:'owner-dm',sourceKey:source}).ok,true)
 assert.equal(bridge.settleOwnerContact({sourceKey:source,status:'confirmed'}).ok,true)
 const next=tag+':idle:2026-11-09'
 clock=date(13,29)
 assert.equal(make().ownerChatReadiness({sourceKey:next}).reason,'cooldown')
 clock=date(13,30)
 assert.equal(make().ownerChatReadiness({sourceKey:next}).eligible,true)
 assert.equal(make().reserveOwnerContact({channel:'owner-dm',sourceKey:source}).reason,'source-used')
 const ledger=JSON.parse(readFileSync(join(dir,'main-session-memory.json'),'utf8'))
 assert.equal(ledger.ownerChatAttempts.length,1)
}))
test('UI provides contact cards, silence toggles, scheduler heartbeats and removes obsolete native button',()=>{
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const native=readFileSync(new URL('../client.js',import.meta.url),'utf8')
 for(const name of ['quiet','natural','lively','custom'])assert.match(html,new RegExp('name="owner-contact-choice" value="'+name+'"'))
 for(const id of ['main-session-silence-enabled','owner-dm-silence-enabled','owner-contact-silence'])assert.ok(html.includes('id="'+id+'"'))
 assert.match(ui,/sched\.schedulerPulse/)
 assert.match(ui,/ownerContactSilenceMinutes:boundedInt/)
 assert.doesNotMatch(native,/h\('button',[^\n]+现在跑一轮/)
})
test('main Session observes only authentic owner turn and cancels stale silence on new owner input',async()=>withDir(async dir=>{
  const handlers=new Map(),followups=[]
  const agent={id:'main',ctx:{on:(event,fn)=>{handlers.set(event,fn);return ()=>handlers.delete(event)}},followup:async m=>followups.push(m)}
  const cfg={masterEnabled:true,lifeAgentMode:'active',ownerSpontaneousChatEnabled:true,mainSessionSilenceFollowupEnabled:true,
    mainSessionBridgeEnabled:false,mainSessionId:'main',ownerContactPreset:'lively'}
  let t=date(12),bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},
   getConfig:()=>cfg,getAccountTag:()=>tag,getWatched:()=>[],getComments:()=>({rows:[]}),now:()=>t})
  assert.equal(bridge.mainSilenceCandidate().eligible,false)
  handlers.get('agent/inbox/inserted')({role:'user',id:'real-u1',source:{kind:'dsh-chat'}})
  handlers.get('session/event')(null,{type:'assistant/message'})
  assert.equal(bridge.mainSilenceCandidate().eligible,false)
  t+=21*60_000
  const candidate=bridge.mainSilenceCandidate()
  assert.equal(candidate.eligible,true)
  assert.match(candidate.sourceKey,new RegExp('^'+tag+':main-silence:'))
  handlers.get('agent/inbox/inserted')({role:'user',id:'new-u2',source:{kind:'dsh-chat'}})
  assert.equal(bridge.mainSilenceCandidate().eligible,false)
  assert.equal((await bridge.initiateOwnerChat({sourceKey:candidate.sourceKey,eventKind:'owner-silence'})).ok,false)
  assert.equal(followups.length,0)
  bridge.stop()
  assert.equal(handlers.size,0)
}))

test('owner Bstation DM model may skip silence without sending and without replaying the same owner turn',async()=>withDir(async dir=>{
  const {createOwnerDmAgent}=await import('../lib/owner-dm-agent.mjs')
  let t=date(12),sent=[],probes=0,modelCalls=0
  const cfg={masterEnabled:true,lifeAgentMode:'active',ownerSpontaneousChatEnabled:true,
    ownerDmSilenceFollowupEnabled:true,ownerDmAgentEnabled:true,dmWatch:true,dmOwnerUid:'123',ownerContactPreset:'lively',dmP6Enabled:true,dmP6MaxBubbles:3}
  const client=createOwnerDmAgent({dataDir:dir,now:()=>t,getConfig:()=>cfg,getAccountTag:()=>tag,reconsiderRandom:()=>1,
    getPersona:()=> '大肥鱼长期人格（不包含固定语气强制）',probeOwnerIncoming:async()=>{probes++;return []},
    reserveOwnerContact:()=>{throw Error('skip must never reserve')},
    invokeModel:async prompt=>{modelCalls++;return JSON.stringify({action:modelCalls===1?'reply':'skip',text:'刚刚看到的真有趣',messages:modelCalls===1?['刚刚看到的真有趣']:[]})},
    executeRead:async()=>({ok:true}),executeWrite:async()=>({ok:true}),send:async msg=>{sent.push(msg);return {ok:true,receiptId:'verified-'+sent.length}},logger:{warn(){}}})
  client.primeInbox([])
  const row={incoming:true,senderUid:'123',messageId:'message-one',timestampMs:t,text:'鱼鱼在吗'}
  const original=await client.processMessage(row)
  assert.equal(original.ok,true);assert.equal(sent.length,1)
  t+=22*60_000
  const r=await client.considerSilence()
  assert.equal(r.chosen,'silent')
  assert.equal(sent.length,1)
  assert.equal(modelCalls,2)
  assert.equal((await client.considerSilence()).reason,'already-considered')
  assert.ok(probes>=1)
}))


test('observed silence belongs to the original account; bridge-off observer cannot reuse the turn after account change',async()=>withDir(async dir=>{
 const handlers=new Map(),agent={id:'main',followup:async()=>{throw Error('unexpected followup')},ctx:{on:(event,fn)=>{handlers.set(event,fn);return ()=>handlers.delete(event)}}}
 let t=date(12),scope=tag;const cfg={masterEnabled:true,lifeAgentMode:'active',ownerSpontaneousChatEnabled:true,mainSessionSilenceFollowupEnabled:true,mainSessionBridgeEnabled:false,mainSessionId:'main',ownerContactPreset:'lively'}
 const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:()=>cfg,getAccountTag:()=>scope,getWatched:()=>[],getComments:()=>({rows:[]}),now:()=>t})
 try{bridge.mainSilenceCandidate();handlers.get('agent/inbox/inserted')({role:'user',id:'old-owner-turn',source:{kind:'dsh-chat'}});handlers.get('session/event')(null,{type:'assistant/message'});t+=21*60_000
 assert.equal(bridge.mainSilenceCandidate().eligible,true);scope='b'.repeat(16);assert.equal(bridge.mainSilenceCandidate().eligible,false);assert.equal(bridge.mainSilenceCandidate().reason,'no-confirmed-chat-turn')
 }finally{bridge.stop()}
}))

test('custom one-minute interval and unlimited daily quota retain real permission and source gates across restart',async()=>withDir(async dir=>{
 const agent={id:'main',followup:async()=>{throw Error('must not send')}}
 const config={masterEnabled:true,lifeAgentMode:'active',mainSessionBridgeEnabled:true,mainSessionId:'main',ownerSpontaneousChatEnabled:true,ownerDmAgentEnabled:true,ownerDmSilenceFollowupEnabled:true,dmWatch:true,dmOwnerUid:'123',ownerContactPreset:'custom',ownerContactStartHour:0,ownerContactEndHour:24,ownerContactCooldownMinutes:1,ownerContactDailyLimit:0}
 let clock=date(10)
 const make=()=>createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:()=>config,getAccountTag:()=>tag,getWatched:()=>[],getComments:()=>({rows:[]}),now:()=>clock})
 const source=i=>tag+':dm-silence:'+i.toString(16).padStart(24,'0')
 for(let i=0;i<70;i++){
   const bridge=make();assert.equal(bridge.reserveOwnerContact({channel:'owner-dm',sourceKey:source(i)}).ok,true)
   assert.equal(bridge.settleOwnerContact({sourceKey:source(i),status:i===0?'unknown':'confirmed'}).ok,true)
   assert.equal(bridge.ownerChatReadiness({sourceKey:source(i+1)}).reason,'cooldown');clock+=60_000
 }
 assert.equal(make().reserveOwnerContact({channel:'owner-dm',sourceKey:source(1)}).reason,'source-used')
 assert.equal(make().ownerChatReadiness({sourceKey:source(70)}).eligible,true)
 config.ownerContactDailyLimit=24;assert.equal(make().ownerChatReadiness({sourceKey:source(70)}).reason,'daily-limit')
 config.ownerContactDailyLimit=0;config.ownerSpontaneousChatEnabled=false;assert.equal(make().ownerChatReadiness({sourceKey:source(70)}).reason,'not-authorized')
 config.ownerSpontaneousChatEnabled=true;config.ownerContactStartHour=18;assert.equal(make().ownerChatReadiness({sourceKey:source(70)}).reason,'quiet-hours')
 assert.equal(JSON.parse(readFileSync(join(dir,'main-session-memory.json'),'utf8')).ownerChatAttempts.length,70)
 config.ownerContactStartHour=0;clock=date(23)+120*60_000
 for(let i=70;i<135;i++){const b=make();assert.equal(b.reserveOwnerContact({channel:'owner-dm',sourceKey:source(i)}).ok,true);assert.equal(b.settleOwnerContact({sourceKey:source(i),status:'confirmed'}).ok,true);clock+=60_000}
 assert.equal(make().reserveOwnerContact({channel:'owner-dm',sourceKey:source(0)}).reason,'source-used','unknown prior-day send remains frozen')
}))
test('missing, empty and boolean daily limits cannot become unlimited by coercion',()=>{
 for(const value of [null,undefined,'',false,true,'  '])assert.equal(ownerContactPolicy({ownerContactPreset:'custom',ownerContactDailyLimit:value}).dailyLimit,2)
 assert.equal(ownerContactPolicy({ownerContactPreset:'custom',ownerContactDailyLimit:0}).dailyLimit,0)
 assert.equal(ownerContactPolicy({ownerContactPreset:'custom',ownerContactCooldownMinutes:1}).cooldownMinutes,1)
 assert.equal(ownerContactPolicy({ownerContactPreset:'custom',ownerContactCooldownMinutes:0}).cooldownMinutes,240)
})

test('approved natural preset permits another consideration after 30 minutes without a daily cap, preserving permission and source gates',()=>{
 const cfg={ownerContactPreset:'natural'},at=date(12);assert.deepEqual(ownerContactPolicy(cfg),{preset:'natural',startHour:8,endHour:23,cooldownMinutes:30,dailyLimit:0,silenceMinutes:20});
 const attempts=Array.from({length:5},(_,i)=>({at:date(8+Math.floor(i/2),i%2*30),sourceKey:'old'+i}));attempts.push({at:date(11,30),sourceKey:'last'});
 assert.equal(checkOwnerContact({config:cfg,now:at,attempts}).eligible,true);
 assert.equal(checkOwnerContact({config:cfg,now:at-1,attempts}).reason,'cooldown');
 assert.equal(checkOwnerContact({config:cfg,now:at,attempts,sourceKey:'last'}).reason,'source-used');
 assert.equal(checkOwnerContact({config:cfg,now:at,attempts,permission:false}).reason,'not-authorized');
 assert.equal(checkOwnerContact({config:cfg,now:date(7,59)}).reason,'quiet-hours');
 assert.equal(checkOwnerContact({config:cfg,now:date(23)}).reason,'quiet-hours');
 assert.equal(checkOwnerContact({config:{ownerContactPreset:'quiet'},now:date(8)}).eligible,true);
})
