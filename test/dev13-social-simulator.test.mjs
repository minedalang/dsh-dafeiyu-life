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
    s=await sim.run('comment');assert.deepEqual(s.commentDispatches.at(-1),{notifications:true,mentions:false});assert.equal(s.commentConfirmed.length,1);assert.equal(s.commentConfirmed[0].kind,'notice');assert.equal(s.replyReads,2);assert.equal(s.mentionReads,1)
    s=await sim.run('at');assert.deepEqual(s.commentDispatches.at(-1),{notifications:false,mentions:true});assert.equal(s.commentConfirmed.length,2);assert.equal(s.commentConfirmed[1].kind,'at');assert.equal(s.replyReads,2);assert.equal(s.mentionReads,2)
    await sim.run('deny-send');s=await sim.run('dm synthetic restricted message')
    assert.equal(s.dmSendRestricted,true);assert.equal(s.generatedReplies,2);assert.equal(s.attempts.length,4)
    await sim.run('block-source');s=await sim.run('tick');assert.equal(s.mode,'blocked');assert.equal(s.httpCounterReads,http);assert.deepEqual(s.errors,[]);await assert.rejects(sim.run('connect'),/explicitly blocked/);assert.equal(sim.status().mode,'blocked')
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

// A real comment-engine uncertain receipt is not a successful send and cannot be replayed by notification reconciliation.
test('comment simulator keeps unknown public receipt separate from confirmed receipt across duplicate and reconnect',{timeout:15000},async()=>{
  const sim=await createSocialSimulator()
  try{
    await sim.run('unknown-comment-next');let s=await sim.run('comment')
    assert.equal(s.commentAttempts.length,1);assert.equal(s.commentConfirmed.length,0)
    s=await sim.run('duplicate');assert.equal(s.commentAttempts.length,1)
    await sim.run('drop');s=await sim.run('tick');assert.equal(s.commentAttempts.length,1)
    s=await sim.run('connect');assert.equal(s.commentAttempts.length,1)
    const priorReads=s.replyReads
    for(let i=0;i<6;i++)s=await sim.run('tick')
    assert.ok(s.replyReads>priorReads,'ordinary reconciliation really re-read the original notice')
    assert.equal(s.commentAttempts.length,1);assert.equal(s.commentConfirmed.length,0)
    await sim.run('deny-send');s=await sim.run('at');assert.equal(s.commentConfirmed.length,1);assert.equal(s.commentConfirmed[0].kind,'at');assert.equal(s.dmSendRestricted,true);assert.equal(s.attempts.length,0)
  }finally{await sim.close()}
})

test('receive-only simulator observes real local push and fallback without any reply or body retention',{timeout:15000},async()=>{
  const sim=await createSocialSimulator({receiveOnly:true})
  try{
    let s=await sim.run('dm PRIVATE_BODY_SENTINEL')
    assert.equal(s.receiveOnly,true);assert.equal(s.observedDm,1);assert.equal(s.httpCounterReads,0)
    const reads=s.dmDetailReads
    s=await sim.run('duplicate');assert.equal(s.dmDetailReads,reads)
    s=await sim.run('comment PRIVATE_BODY_SENTINEL');assert.equal(s.observedReplies,1);assert.equal(s.observedMentions,0)
    const replyReads=s.replyReads
    s=await sim.run('at');assert.equal(s.observedMentions,1);assert.equal(s.replyReads,replyReads)
    await sim.run('drop');s=await sim.run('dm PRIVATE_BODY_SENTINEL');assert.equal(s.mode,'http');assert.equal(s.observedDm,2);assert.ok(s.httpCounterReads>0)
    const http=s.httpCounterReads
    s=await sim.run('connect');assert.equal(s.mode,'push');assert.equal(s.httpCounterReads,http);assert.equal(s.observedDm,2)
    await sim.run('deny-send');s=await sim.run('dm PRIVATE_BODY_SENTINEL');assert.equal(s.observedDm,3)
    await assert.rejects(sim.run('unknown-next'),/no outbound transport/)
    await assert.rejects(sim.run('unknown-comment-next'),/no outbound transport/)
    await sim.run('block-source');s=await sim.run('tick');assert.equal(s.mode,'blocked');assert.equal(s.httpCounterReads,http)
    assert.equal(s.generatedReplies,0);assert.equal(s.commentGenerated,0);assert.deepEqual(s.attempts,[]);assert.deepEqual(s.commentAttempts,[]);assert.deepEqual(s.confirmed,[]);assert.deepEqual(s.commentConfirmed,[]);assert.deepEqual(s.errors,[])
    assert.doesNotMatch(JSON.stringify(s),/PRIVATE_BODY_SENTINEL/)
  }finally{await sim.close()}
})

test('expired synthetic authentication blocks both transports until verified recovery; no outbound in receive-only',{timeout:15000},async()=>{
  const sim=await createSocialSimulator({receiveOnly:true})
  try{
    await sim.run('dm first');let s=await sim.run('expire-auth');assert.equal(s.mode,'blocked');assert.equal(s.credential,'expired')
    await sim.run('dm while expired');s=await sim.run('at');assert.equal(s.observedDm,1);assert.equal(s.observedMentions,0);assert.equal(s.httpCounterReads,0)
    await assert.rejects(sim.run('connect'),/explicitly blocked/)
    s=await sim.run('reverify-auth');assert.equal(s.mode,'push');assert.equal(s.observedDm,2);assert.equal(s.observedMentions,1);assert.equal(s.httpCounterReads,0);assert.equal(s.attempts.length,0)
    await sim.run('block-source');await assert.rejects(sim.run('reverify-auth'),/recovery unavailable/)
  }finally{await sim.close()}
})

test('paused synthetic replies retain incoming work for later resume without real sends',{timeout:15000},async()=>{
 const sim=await createSocialSimulator()
 try{
  let s=await sim.run('pause-replies');assert.equal(s.repliesPaused,true)
  s=await sim.run('dm paused incoming');assert.equal(s.inbound,1);assert.equal(s.generatedReplies,0);assert.equal(s.attempts.length,0)
  s=await sim.run('resume-replies');assert.equal(s.repliesPaused,false);assert.equal(s.generatedReplies,1);assert.equal(s.confirmed.length,2)
  s=await sim.run('duplicate');assert.equal(s.confirmed.length,2)
 }finally{await sim.close()}
})
