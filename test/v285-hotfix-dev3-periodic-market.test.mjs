import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInstanceTimerWork} from '../lib/instance-shutdown.mjs'
import {createAutomaticSessionScope} from '../lib/session-integration-policy.mjs'
import {createSocialInteractionCoordinator} from '../lib/social-interaction-coordinator.mjs'
import {snapshot,compare} from '../tools/check-market-handoff.mjs'
const gate=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}
const micro=()=>new Promise(r=>setImmediate(r))
const homeFor=t=>{const h=mkdtempSync(join(tmpdir(),'fish-hotfix-periodic-'));t.after(()=>rmSync(h,{recursive:true,force:true}));return h}

test('real timer work cancels delayed startup on stop, allows normal restart, and terminally waits for admitted work',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']})
 const pending=gate();let calls=0
 const periodic=createInstanceTimerWork(async()=>{calls++;await pending.promise},{intervalMs:100,initialMs:20})
 periodic.start();periodic.stop();t.mock.timers.tick(1000);assert.equal(calls,0)
 periodic.start();t.mock.timers.tick(20);assert.equal(calls,1)
 let done=false;const stop=periodic.closeAndWait().then(v=>{done=true;return v});periodic.start();t.mock.timers.tick(1000);await micro();assert.equal(calls,1);assert.equal(done,false)
 pending.resolve();assert.equal(await stop,true);assert.equal(periodic.isRunning(),false)
})
test('periodic task rejection is settled and reported, not an unhandled timer failure',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});let errors=0
 const periodic=createInstanceTimerWork(async()=>{throw Error('fixture')},{intervalMs:100,initialMs:20,onError:e=>{assert.equal(e.message,'fixture');errors++}})
 periodic.start();t.mock.timers.tick(20);await micro();assert.equal(await periodic.closeAndWait(),true);assert.equal(errors,1)
})
test('social outbox shutdown snapshot waits for admitted durable sink; it does not prohibit later verified receipts',async t=>{
 const home=homeFor(t),hold=gate(),started=gate();let calls=0
 const social=createSocialInteractionCoordinator({dataDir:home,recordPerson:async()=>{calls++;started.resolve();await hold.promise;return {ok:true}},logger:{warn(){}}})
 const active=social.record({type:'incoming',source:'dm',role:'friend',actorUid:'456',eventKey:'stop-1',at:Date.now()})
 await started.promise;let done=false;const draining=social.stopAndWaitCurrent().then(v=>{done=true;return v});await micro();assert.equal(done,false);hold.resolve();await active;assert.equal(await draining,true);assert.equal(calls,1)
 await social.record({type:'incoming',source:'dm',role:'friend',actorUid:'456',eventKey:'stop-2',at:Date.now()});assert.equal(calls,2)
})
function fixture(t){const home=homeFor(t),profile='desktop',dir=join(home,'profiles',profile,'node_modules','dsh-dafeiyu-life'),runtimeFile=join(home,'runtime.json');mkdirSync(dir,{recursive:true});const put=({version,pid=process.pid,token='a'.repeat(32),instance='11111111-1111-4111-8111-111111111111',http=200,runtimeVersion=version})=>{writeFileSync(join(dir,'package.json'),JSON.stringify({name:'dsh-dafeiyu-life',version}));writeFileSync(join(home,'bili-duty.instance.lock'),JSON.stringify({pid,token,at:1}));writeFileSync(runtimeFile,JSON.stringify({http,version:runtimeVersion,instance,protocol:2}));};let at=0;return {put,capture:()=>snapshot({home,profile,runtimeFile,now:()=>++at,probePid:()=> 'alive'})}}
test('read-only Market evidence distinguishes installed-only update, live version and same-host lease transition',t=>{
 const {put,capture}=fixture(t);put({version:'2.8.5-dev.2'});const before=capture()
 put({version:'2.8.5-dev.3',runtimeVersion:'2.8.5-dev.2'});const stale=capture();assert.equal(compare(before,stale,{expected:'2.8.5-dev.3'}).result,'FAIL_OR_UNVERIFIED')
 put({version:'2.8.5-dev.3',http:423});assert.equal(compare(before,capture(),{expected:'2.8.5-dev.3'}).checks.afterActive,false)
 put({version:'2.8.5-dev.3',token:'b'.repeat(32),instance:'22222222-2222-4222-8222-222222222222'});const after=capture();assert.equal(compare(before,after,{expected:'2.8.5-dev.3'}).result,'PASS_OBSERVED_HANDOFF');assert.equal(compare(before,after,{expected:'2.8.5-dev.3',mode:'cold'}).result,'FAIL_OR_UNVERIFIED')
 assert.doesNotMatch(JSON.stringify(after),/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb|22222222-2222-4222-8222-222222222222/)
})
test('same-version reload requires a different runtime and lease; a different PID is cold, not hot',t=>{
 const {put,capture}=fixture(t);put({version:'2.8.5-dev.3'});const before=capture();const unchanged=capture();assert.equal(compare(before,unchanged,{expected:'2.8.5-dev.3',mode:'reload'}).result,'FAIL_OR_UNVERIFIED')
 put({version:'2.8.5-dev.3',pid:process.pid+1,token:'b'.repeat(32),instance:'22222222-2222-4222-8222-222222222222'});assert.equal(compare(before,capture(),{expected:'2.8.5-dev.3',mode:'reload'}).result,'FAIL_OR_UNVERIFIED')
 put({version:'2.8.5-dev.3',token:'b'.repeat(32),instance:'22222222-2222-4222-8222-222222222222'});assert.equal(compare(before,capture(),{expected:'2.8.5-dev.3',mode:'reload'}).result,'PASS_OBSERVED_HANDOFF')
})

test('automatic scope terminal drain waits for original nested operations without renewing their authorization',async()=>{
 const scope=createAutomaticSessionScope(),hold=gate(),policy=scope.capture();let wrote=false
 const admitted=scope.run(policy,()=>scope.run(policy,async()=>{await hold.promise;assert.equal(scope.isCurrent(policy),false);wrote=true;return 'settled'}))
 assert.equal(scope.inFlight(),2);let done=false;const closing=scope.closeAndWait();assert.equal(scope.closeAndWait(),closing);void closing.then(()=>{done=true})
 assert.equal(scope.dispatch(()=>assert.fail('new automatic work admitted')).skipped,'session-integration-paused');assert.throws(()=>scope.run(policy,()=>assert.fail('old scope renewed')),/session-integration-paused/)
 await micro();assert.equal(done,false);hold.resolve();assert.equal(await admitted,'settled');assert.equal(await closing,true);assert.equal(scope.inFlight(),0);assert.equal(wrote,true)
})
