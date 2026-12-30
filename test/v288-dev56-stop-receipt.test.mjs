import test from 'node:test'
import assert from 'node:assert/strict'
import {createLifeScheduledPulse} from '../lib/autonomous-planner.mjs'

const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}

test('scheduler stop reports an in-flight decision until the real tick settles',async()=>{
  let now=0,seq=0
  const timers=new Map()
  const pending=deferred()
  const pulse=createLifeScheduledPulse({now:()=>now,
    setTimer:(fn,delay)=>{const id=++seq;timers.set(id,{fn,due:now+delay});return id},
    clearTimer:id=>timers.delete(id),
    tick:()=>pending.promise})
  assert.equal(pulse.start(),true)
  const scheduled=[...timers.values()][0];now=scheduled.due;timers.clear();scheduled.fn()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(pulse.status().executing,true)
  const requested=pulse.stop()
  assert.deepEqual(requested,{requested:true,running:false,executing:true})
  assert.equal(pulse.status().running,false)
  assert.equal(pulse.status().executing,true)
  const waiting=pulse.waitForIdle(1000)
  pending.resolve({ok:true})
  const receipt=await waiting
  assert.deepEqual(receipt,{idle:true,executing:false})
  assert.equal(pulse.status().executing,false)
})

test('stopAndWait distinguishes an idle scheduler from a pending decision',async()=>{
  let now=0,seq=0
  const timers=new Map()
  const pulse=createLifeScheduledPulse({now:()=>now,setTimer:(fn,delay)=>{const id=++seq;timers.set(id,{fn,due:now+delay});return id},clearTimer:id=>timers.delete(id),tick:async()=>{}})
  pulse.start();const [id,row]=timers.entries().next().value;timers.delete(id);now=row.due;row.fn();await new Promise(resolve=>setImmediate(resolve));
  const requested=pulse.stop();const idle=await pulse.waitForIdle(1000);const receipt={...requested,idle:idle.idle,executing:idle.executing}
  assert.equal(receipt.requested,true);assert.equal(receipt.running,false);assert.equal(receipt.idle,true);assert.equal(receipt.executing,false)
})

test('production pause path owns a real planner cancellation and shutdown waiter',async()=>{
  const {readFileSync}=await import('node:fs')
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  assert.match(source,/cancelActiveDuty=\(\)=>\{try\{return autonomousPlanner\.stop\(\)\}/)
  assert.match(source,/instanceShutdown\.register\('autonomous-planner',\(\)=>autonomousPlanner\.stopAndWait\(\)\)/)
  assert.match(source,/{label:'Life 调度器',read:\(\)=>autonomousPlanner\?\.status\?\.\(\)\.executing===true\?1:0}/)
})
