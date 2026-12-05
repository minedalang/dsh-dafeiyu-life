import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createDmAutoReply} from '../lib/dm-autoreply.mjs'

// Developer-only fixture: no credentials, host, real account data or network
// adapters. The real DM engine uses an isolated temporary state directory and
// a deterministic synthetic clock. A receipt below is NOT a Bilibili receipt.
async function simulate({maxBubbles=3, failFirst=false, interruptAfterFirst=false}, verify){
  const dataDir=await mkdtemp(join(tmpdir(),'dafeiyu-offline-dm-'))
  try{
    let clock=1790000000000
    const inbox=[], attempts=[], confirmed=[]
    const config={enabled:true,strangerEnabled:false,whitelist:['200'],
      whitelistCooldownSeconds:20,p6Enabled:true,p6MaxBubbles:maxBubbles}
    const engine=createDmAutoReply({dataDir,getConfig:()=>config,selfUid:'999',now:()=>clock,
      fetchIncoming:async()=>inbox,
      generateReply:async()=>({action:'reply',messages:maxBubbles===1?['回答和补充都在这条消息里。']:['回答。','补充。']}),
      send:async({text,eventId})=>{
        attempts.push({text,eventId,at:clock})
        clock+=650 // synthetic transport duration, NOT a production interval
        if(failFirst)throw Error('simulated transport result unknown')
        return {ok:true,receiptId:`synthetic-receipt-${attempts.length}`}
      },
      onConfirmedMessage:async({text})=>{
        confirmed.push(text)
        if(interruptAfterFirst&&confirmed.length===1){
          inbox.push({senderUid:'200',messageId:'synthetic-inbound-2',timestampMs:clock,incoming:true,text:'等一下，我有补充'})
        }
      },logger:{warn(){},error(){}}})
    await engine.poll() // baseline only
    inbox.push({senderUid:'200',messageId:'synthetic-inbound-1',timestampMs:clock,incoming:true,text:'虚拟来信'})
    const result=await engine.poll()
    await verify({engine,result,attempts,confirmed})
  }finally{await rm(dataDir,{recursive:true,force:true})}
}

test('offline DM: legacy burst can emit consecutive remote attempts inside the existing recipient cooldown',async()=>{
  await simulate({},({result,attempts,confirmed})=>{
    assert.equal(result.sent,2)
    assert.equal(attempts.length,2)
    assert.equal(attempts[1].at-attempts[0].at,650)
    assert.equal(attempts[0].eventId.replace(/:bubble:1$/,''),attempts[1].eventId.replace(/:bubble:2$/,''))
    assert.notEqual(attempts[0].eventId,attempts[1].eventId)
    assert.deepEqual(confirmed,['回答。','补充。'])
  })
})

test('offline DM: existing single-bubble configuration permits a complete single response',async()=>{
  await simulate({maxBubbles:1},({result,attempts,confirmed})=>{
    assert.equal(result.sent,1)
    assert.equal(attempts.length,1)
    assert.deepEqual(confirmed,['回答和补充都在这条消息里。'])
  })
})

test('offline DM: unknown first delivery stops the burst and does not replay the same inbound',async()=>{
  await simulate({failFirst:true},async({engine,result,attempts,confirmed})=>{
    assert.equal(result.sent,0)
    assert.equal(attempts.length,1)
    assert.deepEqual(confirmed,[])
    await engine.poll()
    assert.equal(attempts.length,1)
  })
})


test('offline DM: newer inbound after first confirmed bubble cancels the remaining original burst',async()=>{
  await simulate({interruptAfterFirst:true},({result,attempts,confirmed})=>{
    assert.equal(result.sent,1)
    assert.equal(attempts.length,1)
    assert.deepEqual(confirmed,['回答。'])
  })
})
