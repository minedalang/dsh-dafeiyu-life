import test from 'node:test'
import assert from 'node:assert/strict'
import {createPauseableHostModelWork} from '../lib/host-model-call.mjs'

const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}

test('后台模型停止状态区分取消请求与实际流结束',async()=>{
  const work=createPauseableHostModelWork(),gate=deferred(),started=deferred()
  const pending=work.run(async signal=>{
    started.resolve(signal)
    await gate.promise
    signal.throwIfAborted()
  })
  const signal=await started.promise
  assert.deepEqual(work.status().active,1)
  assert.equal(work.status().cancelRequested,0)
  assert.equal(work.abort(),1)
  assert.equal(signal.aborted,true)
  assert.equal(work.status().active,1)
  assert.equal(work.status().cancelRequested,1)
  const idle=work.waitForIdle(1000)
  gate.resolve()
  await assert.rejects(pending)
  assert.deepEqual(await idle,{idle:true,active:0,cancelRequested:0})
  assert.deepEqual(work.status(),{active:0,cancelRequested:0,oldestAgeMs:0,oldestCancelAgeMs:0})
})

test('忽略取消的提供方在真实关闭前保持 stopping，等待超时不伪报已停止',async()=>{
  const work=createPauseableHostModelWork(),gate=deferred(),started=deferred()
  const pending=work.run(async signal=>{
    started.resolve(signal)
    await gate.promise
    return 'closed'
  })
  await started.promise
  work.abort()
  const timed=await work.waitForIdle(5)
  assert.equal(timed.idle,false)
  assert.equal(timed.active,1)
  assert.equal(timed.cancelRequested,1)
  gate.resolve()
  assert.equal(await pending,'closed')
  assert.equal((await work.waitForIdle(0)).idle,true)
})

test('连续暂停不会重复请求同一活动，也不会影响之后的新活动',async()=>{
  const work=createPauseableHostModelWork(),first=deferred(),second=deferred(),signals=[]
  const a=work.run(async signal=>{signals.push(signal);await first.promise;signal.throwIfAborted()})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(work.abort(),1)
  assert.equal(work.abort(),0)
  first.resolve()
  await assert.rejects(a)
  const b=work.run(async signal=>{signals.push(signal);await second.promise;return signal.aborted?'aborted':'ok'})
  assert.equal(work.status().active,1)
  second.resolve()
  assert.equal(await b,'ok')
  assert.equal(signals.length,2)
})
