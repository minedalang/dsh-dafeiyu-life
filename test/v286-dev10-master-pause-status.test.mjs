import test from 'node:test'
import assert from 'node:assert/strict'
import {projectMasterPause} from '../lib/runtime-controls.mjs'
import {createInstanceWork,createInstanceChildObserver} from '../lib/instance-shutdown.mjs'
import {createPauseableHostModelWork} from '../lib/host-model-call.mjs'
import {EventEmitter} from 'node:events'
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}
test('pause waits for actual model and instance settlement even after cancellation',async()=>{
  const models=createPauseableHostModelWork(), work=createInstanceWork(),release=deferred()
  const snapshot=(masterEnabled=false,pauseConfirmed=true)=>projectMasterPause({masterEnabled,pauseConfirmed,observations:[{label:'model',read:models.activeCount},{label:'work',read:work.activeCount}]})
  let signal
  const pending=work.run(()=>models.run(s=>{signal=s;return release.promise}))
  assert.equal(snapshot(true).phase,'running');models.abort();assert.equal(signal.aborted,true)
  assert.equal(snapshot().phase,'stopping');assert.deepEqual(snapshot().rows.map(r=>r.active),[1,1])
  release.resolve();await pending;assert.equal(snapshot().phase,'observed-idle')
  assert.equal(snapshot(false,false).phase,'unknown')
})
test('killed child is still counted until close; no false safety receipt',async()=>{
  const child=new EventEmitter();child.exitCode=null;child.signalCode=null
  const observer=createInstanceChildObserver(()=>child);observer.start();child.killed=true
  assert.equal(observer.activeCount(),1);child.emit('exit',null,'SIGTERM');assert.equal(observer.activeCount(),1)
  child.emit('close',null,'SIGTERM');await observer.waitForCurrent();assert.equal(observer.activeCount(),0)
})
test('unreadable, missing or invalid observations do not imply idle',()=>{
 for(const observations of [[],[{label:'missing',read:()=>undefined}],[{label:'error',read:()=>{throw Error('unknown')}}]])assert.equal(projectMasterPause({masterEnabled:false,pauseConfirmed:true,observations}).phase,'unknown')
})

test('status polling does not count itself but remains tracked for plugin shutdown',async()=>{
 const work=createInstanceWork(),leave=work.enter('状态查询'),release=deferred()
 const state=()=>projectMasterPause({masterEnabled:false,pauseConfirmed:true,observations:[{label:'实例在途工作',read:()=>work.pauseDetails().reduce((n,r)=>n+r.active,0),details:work.pauseDetails}]})
 assert.equal(work.activeCount(),1);assert.equal(state().phase,'observed-idle');assert.deepEqual(state().rows[0].details,[])
 const pending=work.run(()=>release.promise,'语义索引同步');assert.equal(state().phase,'stopping');assert.deepEqual(state().rows[0].details,[{label:'语义索引同步',active:1}]);
 release.resolve();await pending;assert.equal(state().phase,'observed-idle');let closed=false;const closing=work.closeAndWait().then(()=>{closed=true});await Promise.resolve();assert.equal(closed,false);leave();await closing;assert.equal(closed,true)
})
