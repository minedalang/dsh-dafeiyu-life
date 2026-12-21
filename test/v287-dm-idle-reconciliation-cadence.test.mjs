import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'

const MINUTE=60_000
const flush=()=>new Promise(resolve=>setTimeout(resolve,20))

test('push-mode DM keeps get_sessions on the 60-minute idle reconciliation clock',async()=>{
 const dataDir=mkdtempSync(join(tmpdir(),'dafeiyu-dm-idle-reconcile-'))
 let now=1_800_000_000_000,lists=0,delta=0,acks=0
 const scope={tag:'0123456789abcdef',generation:1}
 const source=()=>({accountTag:scope.tag,generation:scope.generation,
   dm:{mode:'push',snapshot:{followUnread:0,unfollowUnread:0,dustbinUnread:0}},
   social:{mode:'push'},acknowledge(){acks++;return true}})
 const dm={
  poll:async()=>{lists++;return {ok:true,sent:0,failed:0,ignored:0}},
  needsBootstrap:async()=>false,hasFullDiscoveryGap:()=>false,hasDiscoverySnapshot:()=>false,
  hasIncrementalDiscoverySnapshot:()=>false,hasHostIncrementalSnapshot:()=>false,
  hasDueContinuation:()=>false,nextFastUid:()=>null,status:()=>({}),
  readIncremental:async()=>{delta++;return {ok:true,complete:true,identified:0}}
 }
 const budget={status:()=>({blocked:false,retryAt:0,dmListNextAt:0,dmUnreadNextAt:0,socialUnreadNextAt:0,
   byKind:[],lastReadAtByKind:{},dmListIntervalMinutes:10,dmUnreadIntervalMinutes:10})}
 const scheduler=createInteractionScheduler({dataDir,getAccountTag:()=>scope.tag,getAccountGeneration:()=>scope.generation,
   now:()=>now,getConfig:()=>({masterEnabled:true,dmWatch:true,dmSentinelMinutes:10,dmReconciliationMinutes:60,dmActivePollEnabled:false,dmOwnerPollEnabled:false}),
   readBudget:budget,dm,comments:{poll:async()=>({ok:true})},notificationSource:source,logger:{error(){}}})
 try{
  scheduler.start();await flush()
  assert.equal(lists,1,'initial safe baseline is allowed')
  assert.equal(scheduler.status().dmAdaptive.reconciliationMinutes,60)
  now+=59*MINUTE;await scheduler.tick()
  assert.equal(lists,1,'quiet push mode does not add get_sessions before 60 minutes')
  assert.equal(delta,0,'no synthetic incremental request without a real hint')
  now+=MINUTE;await scheduler.tick()
  assert.equal(lists,2,'the existing idle reconciliation runs at 60 minutes')
  await scheduler.tick()
  assert.equal(lists,2,'one due reconciliation does not fan out into repeated list requests')
  assert.equal(acks>=1,true,'push lifecycle remains independently acknowledged')
 }finally{await scheduler.closeAndWait();rmSync(dataDir,{recursive:true,force:true})}
})
