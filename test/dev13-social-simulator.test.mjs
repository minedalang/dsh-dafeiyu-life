import test from 'node:test'
import assert from 'node:assert/strict'
import {createSocialSimulator} from '../tools/dev13-social-simulator.mjs'

test('interactive developer simulator uses real loopback, real scheduler and real DM engine without platform access',{timeout:15000},async()=>{
  const sim=await createSocialSimulator()
  try{
    let s=await sim.run('dm synthetic owner message')
    assert.equal(s.synthetic,true);assert.equal(s.mode,'push');assert.equal(s.httpCounterReads,0)
    assert.equal(s.generatedReplies,1);assert.equal(s.attempts.length,2);assert.equal(s.confirmed.length,2)
    s=await sim.run('duplicate');assert.equal(s.attempts.length,2)
    s=await sim.run('drop');assert.equal(s.mode,'http')
    s=await sim.run('dm synthetic disconnected message');assert.equal(s.attempts.length,4);assert.ok(s.httpCounterReads>0)
    const http=s.httpCounterReads
    s=await sim.run('connect');assert.equal(s.mode,'push');assert.equal(s.httpCounterReads,http);assert.equal(s.attempts.length,4)
    s=await sim.run('comment');assert.deepEqual(s.commentDispatches.at(-1),{notifications:true,mentions:false})
    s=await sim.run('at');assert.deepEqual(s.commentDispatches.at(-1),{notifications:false,mentions:true})
    await sim.run('deny-send');s=await sim.run('dm synthetic restricted message')
    assert.equal(s.dmSendRestricted,true);assert.equal(s.generatedReplies,2);assert.equal(s.attempts.length,4)
    await sim.run('block-source');s=await sim.run('tick');assert.equal(s.mode,'blocked');assert.equal(s.httpCounterReads,http);assert.deepEqual(s.errors,[])
  }finally{await sim.close()}
})

test('interactive developer simulator unknown delivery stops remaining bubbles and replay',{timeout:15000},async()=>{
  const sim=await createSocialSimulator()
  try{
    await sim.run('unknown-next');let s=await sim.run('dm synthetic unknown message')
    assert.equal(s.attempts.length,1);assert.equal(s.confirmed.length,0)
    s=await sim.run('duplicate');assert.equal(s.attempts.length,1)
    await sim.run('drop');s=await sim.run('tick');assert.equal(s.attempts.length,1)
    s=await sim.run('connect');assert.equal(s.attempts.length,1)
  }finally{await sim.close()}
})
