import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createInstanceShutdown,isPositiveStopReceipt} from '../lib/instance-shutdown.mjs'
import {createLiveLifeActivity} from '../lib/live-life-activity.mjs'
import {createStudyActivity} from '../lib/study-session-activity.mjs'

const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}

test('structured lifecycle receipts are accepted only after positive quiescence',async()=>{
  assert.equal(isPositiveStopReceipt(true),true)
  assert.equal(isPositiveStopReceipt({ok:true,idle:true,executing:false}),true)
  assert.equal(isPositiveStopReceipt({ok:true,idle:false}),false)
  assert.equal(isPositiveStopReceipt({ok:true,running:true}),false)
  assert.equal(isPositiveStopReceipt({ok:false,idle:true}),false)
  let releases=0
  const shutdown=createInstanceShutdown(()=>{releases++;return true},{timeoutMs:100})
  shutdown.register('planner',async()=>({ok:true,running:false,executing:false,idle:true}))
  shutdown.seal()
  assert.deepEqual(await shutdown.stop(),{released:true,reason:'released'})
  assert.equal(releases,1)
})

test('life activity stop request remains observable until the operation actually ends',()=>{
  const activity=createLiveLifeActivity(),scope='a'.repeat(16)
  const stop=activity.start('life',scope)
  assert.equal(activity.requestStopAll('master-paused'),1)
  assert.deepEqual(activity.activeDetails(),[{label:'仍在运行',active:1},{label:'已请求停止',active:1}])
  assert.equal(activity.snapshot(scope).active[0].stopRequested,true)
  assert.equal(activity.requestStopAll('master-paused'),0)
  stop()
  assert.deepEqual(activity.activeDetails(),[{label:'仍在运行',active:0},{label:'已请求停止',active:0}])
})

test('study activity separates cancellation request from actual settlement',async()=>{
  const activity=createStudyActivity(),pending=deferred()
  const work=activity.track({name:'bili_search',current:()=>true,identity:()=>'scope'},()=>pending.promise)
  assert.equal(activity.requestStopAll('account-switch'),1)
  assert.deepEqual(activity.activeDetails(),[{label:'仍在运行',active:1},{label:'已请求停止',active:1}])
  pending.resolve({ok:true,videos:[]})
  await work
  assert.deepEqual(activity.activeDetails(),[{label:'仍在运行',active:0},{label:'已请求停止',active:0}])
})

test('production wiring exposes scheduler execution and resume paths',()=>{
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
  const planner=readFileSync(new URL('../lib/autonomous-planner.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n')
  assert.match(planner,/schedulerPulse:\{\.\.\.schedulerPulse,running:pulseState\.running,executing:pulseState\.executing/)
  assert.match(index,/let ensureActiveDuty = \(\) =>/)
  assert.match(index,/if\(clean\.masterEnabled===true\)\{\s*try\{ensureActiveDuty\(\)\}/)
  assert.match(index,/studyActivity\.requestStopAll\?\.\('master-paused'\)/)
  assert.match(index,/if\(result\?\.ok!==false\)ensureActiveDuty\(\)/)
})
