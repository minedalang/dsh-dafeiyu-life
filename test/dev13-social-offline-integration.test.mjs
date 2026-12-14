import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'
import {createDmAutoReply} from '../lib/dm-autoreply.mjs'

// Developer fixture, not a production mode: no host, login, real transport,
// model or memory gateway. Only synthetic input and receipts reach the engines.
const dmCounts=(followUnread=0)=>({followUnread,unfollowUnread:0,dustbinUnread:0,unfollowPushUnread:0,dustbinPushUnread:0,bizFollowUnread:0,bizUnfollowUnread:0,customUnread:0})
const socialCounts=(replyCount=0,atCount=0)=>({mode:'split',replyCount,atCount,replyAtTotal:replyCount+atCount,likeCount:0})

for(const uncertain of [false,true])test(`offline scheduler + real DM engine: ${uncertain?'unknown delivery freezes':'confirmed delivery is not repeated'}`,async()=>{
  const dir=await mkdtemp(join(tmpdir(),'dev13-social-offline-'))
  let clock=1_800_000_000_000, mode='push', count=0, generation=1, pending=true
  const inbox=[],attempts=[],confirmed=[],readCalls=[],commentCalls=[]
  const config={masterEnabled:true,dmWatch:true,dmOwnerPollEnabled:false,dmActivePollEnabled:false,commentWatchReplies:true,commentAtEnabled:true}
  const engine=createDmAutoReply({dataDir:dir,selfUid:'999',now:()=>clock,
    getConfig:()=>({enabled:true,strangerEnabled:false,whitelist:['200'],whitelistCooldownSeconds:20,p6Enabled:true,p6MaxBubbles:2}),
    fetchIncoming:async options=>{readCalls.push(options);return structuredClone(inbox)},
    generateReply:async()=>({action:'reply',messages:['模拟回复。','模拟补充。']}),
    send:async({text,eventId})=>{attempts.push({text,eventId});if(uncertain)throw Error('synthetic unknown delivery');return {ok:true,receiptId:`offline-${attempts.length}`}},
    onConfirmedMessage:async({text})=>confirmed.push(text),logger:{warn(){},error(){}}})
  let http=0
  const scheduler=createInteractionScheduler({dataDir:dir,dm:engine,comments:{poll:async opts=>{commentCalls.push(opts);return {ok:true}}},
    getConfig:()=>config,now:()=>clock,getAccountTag:()=> '0123456789abcdef',getAccountGeneration:()=>generation,
    notificationSource:({tag})=>{const observedCount=count,observedGeneration=generation,observedMode=mode;const snapshot=pending?dmCounts(count):null;const social=pending?socialCounts(0,count):null;return {accountTag:tag,generation,dm:{mode,snapshot},social:{mode,snapshot:social},acknowledge(){if(count!==observedCount||generation!==observedGeneration||mode!==observedMode)return false;pending=false;return true}}},
    readPrivateUnread:async()=>{http++;return dmCounts(count)},readSocialUnread:async()=>{http++;return socialCounts(0,count)},logger:{error(){}}})
  try{
    scheduler.start()
    // Wait for initial async filesystem work, then drive ticks with virtual time.
    for(let i=0;i<100&&!scheduler.status().sentinels.private?.lastDetailAt;i++)await new Promise(r=>setTimeout(r,5))
    await scheduler.tick()
    assert.equal(attempts.length,0)
    assert.ok(readCalls.length>0,'real inbox baseline must be read')
    clock+=300_001;count=1;pending=true
    inbox.push({senderUid:'200',messageId:'offline-inbound-1',timestampMs:clock,incoming:true,text:'模拟来信'})
    await scheduler.tick()
    assert.equal(attempts.length,uncertain?1:2)
    assert.equal(confirmed.length,uncertain?0:2)
    assert.ok(commentCalls.some(x=>x.mentions===true))
    assert.equal(http,0)
    pending=true;await scheduler.tick();assert.equal(attempts.length,uncertain?1:2)
    // A normal disconnect selects HTTP; the same inbound ID must not resend.
    mode='http';clock+=Math.max(scheduler.status().sentinels.private.intervalMinutes,scheduler.status().sentinels.interaction.intervalMinutes)*60_000+1;await scheduler.tick();clock+=15_001;await scheduler.tick()
    assert.ok(http>0)
    assert.equal(attempts.length,uncertain?1:2)
  }finally{await scheduler.closeAndWait();await rm(dir,{recursive:true,force:true})}
})
