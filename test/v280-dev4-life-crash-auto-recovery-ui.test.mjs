import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')

test('owner dashboard exposes orphaned run lock and completed automatic reclaim without conflating model backoff',()=>{
  const ui=read('lib/management-console.js')
  assert.match(ui,/lease\.held&&lease\.needsReview/)
  assert.match(ui,/runLease\.held&&runLease\.needsReview/)
  assert.match(ui,/autoRecovery\?\.count/)
  assert.match(ui,/planner-lock-review-required/)
  assert.match(ui,/planner-recovery-guard-orphaned/)
})

test('planner startup proactively recovers only the proven-dead run lease',()=>{
  const planner=read('lib/autonomous-planner.mjs')
  const locks=read('lib/life-planner-atomic.mjs')
  assert.match(planner,/const recovered=runLease\.recoverAbandoned\(\)/)
  assert.match(planner,/const pulse=createLifeScheduledPulse/)
  assert.ok(planner.indexOf('const recovered=runLease.recoverAbandoned()')<planner.indexOf('pulse.start();schedulerPulse.startCount++'))
  assert.match(locks,/function reclaimDeadPlannerRun/)
  assert.match(locks,/autonomous-planner-run-recovery\.lock/)
  assert.match(locks,/ownerAlive!==false/)
  assert.match(locks,/renameSync\(path,tombstone\)/)
  assert.ok(!locks.slice(locks.indexOf('function reclaimDeadPlannerRun'),locks.indexOf('export function createPlannerRunLease')).includes("const name='life-willingness-ledger.lock'"))
})

import {createLifeScheduledPulse} from '../lib/autonomous-planner.mjs'
test('one Life timer preserves both original deadlines, serializes checks and cancels on shutdown',async()=>{
 let now=0,poll=120_000,seq=0,release,active=0;const timers=new Map(),events=[]
 const pulse=createLifeScheduledPulse({now:()=>now,followupPollMs:()=>poll,
  setTimer:(fn,delay)=>{const id=++seq;timers.set(id,{fn,due:now+delay});return id},clearTimer:id=>timers.delete(id),
  tick:async()=>{assert.equal(active,0);events.push('life')},followup:async()=>{active++;events.push('followup');await new Promise(r=>release=r);active--}})
 const advance=async at=>{now=at;const due=[...timers].find(([,v])=>v.due<=now);assert.ok(due);timers.delete(due[0]);due[1].fn();await new Promise(r=>setImmediate(r))}
 assert.equal(pulse.start(),true);assert.equal(pulse.start(),false);assert.equal(timers.size,1)
 assert.equal(pulse.status().followupNextAt,5000);await advance(5000)
 assert.equal(pulse.status().followupRunning,true);assert.equal(timers.size,0)
 now=70_000;release();await new Promise(r=>setImmediate(r));assert.equal(timers.size,1)
 assert.equal(pulse.status().followupNextAt,190_000);await advance(70_000);assert.deepEqual(events,['followup','life']);assert.equal(timers.size,1)
 poll=60_000;pulse.rescheduleFollowup();assert.equal(pulse.status().followupNextAt,130_000);assert.equal(timers.size,1)
 await advance(120_000);assert.deepEqual(events,['followup','life','life']);await advance(130_000)
 pulse.stop();assert.equal(timers.size,0);release();await new Promise(r=>setImmediate(r));assert.equal(timers.size,0);assert.equal(pulse.status().running,false)
 assert.equal(pulse.start(),true);assert.equal(pulse.status().followupNextAt,135_000);pulse.stop();assert.equal(timers.size,0)
})
