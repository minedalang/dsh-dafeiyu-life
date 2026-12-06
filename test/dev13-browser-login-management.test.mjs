import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBrowserLoginManagement} from '../lib/browser-login-management.mjs'
const tick=()=>new Promise(r=>setImmediate(r))
function setup(t){
 const root=mkdtempSync(join(tmpdir(),'browser-login-ui-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 let account={characterId:'character',activeUid:'123',generation:1,blocked:false},allowed=true,run=[]
 const opts={renderQr:async()=> 'data:image/png;base64,fixture',profileRoot:root,getAccount:()=>account,canStart:()=>allowed,resolveBrowser:()=>'/browser',now:()=>123456,runBrowser:async o=>{
  run.push(o);if(o.loginQr){mkdirSync(o.profile,{recursive:true});writeFileSync(join(o.profile,'.dafeiyu-receive-profile'),'test');o.emit({kind:'managed-qr-started'});await new Promise(r=>{o.finishQr=r;if(o.signal.aborted)r();else o.signal.addEventListener('abort',r,{once:true})});o.emit({kind:'managed-browser-exited',reason:o.signal.aborted?'operator-stop':'qr-confirmed'});return 0}if(!o.headless){mkdirSync(o.profile,{recursive:true});writeFileSync(join(o.profile,'.dafeiyu-receive-profile'),'test');o.emit({kind:'managed-login-window'})}else o.emit({kind:'managed-receive-started'})
  if(!o.signal.aborted)await new Promise(r=>o.signal.addEventListener('abort',r,{once:true}));o.emit({kind:'managed-browser-exited',reason:'operator-stop'});return 0
 }}
 const manager=createBrowserLoginManagement(opts);t.after(()=>manager.shutdown());return {manager,opts,run,setAccount:a=>{account={...account,...a}},allow:v=>allowed=v}
}
test('UI login persists only profile; close and explicit verified same UID, restart never claims live connection',async t=>{
 const {manager:m,opts,run}=setup(t);assert.equal(m.status().phase,'not-configured');await assert.rejects(m.verify(),/扫码/);assert.equal(m.login().phase,'opening');await tick();assert.equal(m.status().phase,'login-window');assert.equal(m.status().profileSaved,true);assert.throws(()=>m.login(),/尚未结束/);await m.verify();await tick();assert.equal(run.length,2);assert.equal(run[0].signal.aborted,true);assert.equal(run[1].expectedUid,'123');assert.equal(m.status().phase,'verifying');run[1].onReceiveState({identity:'verified'});await tick();assert.equal(m.status().phase,'verified');assert.equal(m.status().verifiedAt,123456);assert.equal(m.status().productionConnected,false);const restarted=createBrowserLoginManagement(opts);assert.equal(restarted.status().phase,'saved-unverified');assert.equal(restarted.status().profileSaved,true);await restarted.shutdown() 
})

test('account change aborts live job; old proof cannot verify another account',async t=>{
 const {manager:m,run,setAccount}=setup(t);m.login();await tick();setAccount({activeUid:'456',generation:2});m.reconcile();await tick();assert.equal(run[0].signal.aborted,true);assert.equal(m.status().phase,'not-configured');assert.equal(m.status().profileSaved,false);m.login();await tick();assert.notEqual(run[0].profile,run[1].profile);await m.stop();
})
test('login expiry and refusal are separate; refusal does not allow restart through login button',async t=>{
 const {manager:m,run}=setup(t);m.login();await tick();await m.stop();await m.verify();await tick();run[1].onReceiveState({identity:'unverified',stopReason:'login-required'});await m.stop();assert.equal(m.status().phase,'login-required');m.login();await tick();await m.stop();await m.verify();await tick();run[3].onReceiveState({identity:'unverified',stopReason:'platform-refused'});await m.stop();assert.equal(m.status().phase,'refused');assert.throws(()=>m.login(),/拒绝/)
})
test('read protection changes stop in-flight login, no passive status launches browser',async t=>{
 const {manager:m,run,allow}=setup(t);m.status();assert.equal(run.length,0);allow(false);assert.throws(()=>m.login(),/读取保护/);allow(true);m.login();await tick();allow(false);m.reconcile();await tick();assert.equal(run[0].signal.aborted,true);assert.equal(m.status().available,false);assert.equal(m.status().productionConnected,false)
})

test('embedded QR is transient, only exposed with explicit permission, and confirmation verifies the same UID',async t=>{
 const {manager:m,run}=setup(t);assert.equal(m.loginQr().phase,'opening-qr');await tick();assert.equal(run[0].headless,true);assert.equal(run[0].loginQr,true);
 run[0].onLoginState({phase:'qr-waiting',url:'fixture'});await tick();assert.equal(m.status().qr,undefined);assert.equal(m.status({includeQr:true}).qr,'data:image/png;base64,fixture');
 run[0].onLoginState({phase:'qr-scanned'});assert.equal(m.status({includeQr:true}).qr,undefined);assert.equal(m.status().phase,'qr-scanned');
 run[0].onLoginState({phase:'qr-confirmed'});run[0].finishQr();await tick();assert.equal(run.length,2);assert.equal(run[1].expectedUid,'123');assert.equal(run[1].loginQr,false);assert.equal(m.status().phase,'verifying');run[1].onReceiveState({identity:'verified'});await tick();assert.equal(m.status().phase,'verified');assert.equal(m.status().productionConnected,false)
})
test('account change invalidates QR and prevents confirmation from starting another browser',async t=>{
 const {manager:m,run,setAccount}=setup(t);m.loginQr();await tick();run[0].onLoginState({phase:'qr-waiting',url:'fixture'});await tick();assert.ok(m.status({includeQr:true}).qr);setAccount({activeUid:'456',generation:2});m.reconcile();run[0].onLoginState({phase:'qr-confirmed'});await tick();assert.equal(m.status({includeQr:true}).qr,undefined);assert.equal(run.length,1);assert.equal(m.status().phase,'not-configured')
})
test('QR refusal stops the experiment, while user cancellation clears pending QR',async t=>{
 const {manager:m,run}=setup(t);m.loginQr();await tick();run[0].onLoginState({phase:'qr-waiting',url:'fixture'});await tick();await m.stop();assert.equal(m.status({includeQr:true}).qr,undefined);m.loginQr();await tick();run[1].onLoginState({phase:'platform-refused'});run[1].finishQr();await tick();assert.equal(m.status().phase,'refused');assert.throws(()=>m.loginQr(),/拒绝/)
})

test('fresh QR from a saved profile clears only browser session and follows official post-scan redirect into identity verification',async t=>{
 const {manager:m,run}=setup(t);m.loginQr();await tick();assert.equal(run[0].resetLogin,false);await m.stop();m.loginQr();await tick();assert.equal(run[1].resetLogin,true);assert.equal(run[1].profile,run[0].profile);run[1].onLoginState({phase:'qr-redirect-verify'});run[1].finishQr();await tick();assert.equal(run.length,3);assert.equal(run[2].resetLogin,false);assert.equal(m.status().phase,'verifying');run[2].onReceiveState({identity:'unverified',stopReason:'account-mismatch'});await m.stop();assert.equal(m.status().phase,'account-mismatch');assert.equal(m.status().productionConnected,false)
})


test('host identity verification uses the shared read budget with the current job and account; QR login is unchanged',async t=>{
 const {opts,run,setAccount}=setup(t);const budget={acquire(){}};const m=createBrowserLoginManagement({...opts,readBudget:budget});t.after(()=>m.shutdown());
 m.login();await tick();assert.equal(run[0].readBudget,undefined);await m.stop();await m.verify();await tick();assert.equal(run[1].readBudget,budget);assert.equal(run[1].isReadCurrent(),true);
 setAccount({generation:2});assert.equal(run[1].isReadCurrent(),false);m.reconcile();await tick();assert.equal(run[1].signal.aborted,true);assert.equal(m.status().productionConnected,false)
})

test('QR diagnostics are scoped to the active login and survive an unsuccessful attempt without exposing the challenge',async t=>{
 const {manager:m,run}=setup(t);m.loginQr();await tick();run[0].onQrDiagnostic('generate-body-unavailable');assert.equal(m.status().qrDiagnostic,'generate-body-unavailable');run[0].onLoginState({phase:'qr-page-left-login'});run[0].finishQr();await tick();assert.equal(m.status().qrDiagnostic,'generate-body-unavailable');assert.equal(m.status().phase,'error');assert.equal(m.status().qr,undefined);m.loginQr();await tick();assert.equal(m.status().qrDiagnostic,null);run[0].onQrDiagnostic('generate-invalid');assert.equal(m.status().qrDiagnostic,null);await m.stop()
})


const receiveScope={tag:'0123456789abcdef',generation:1}
const readyReceive=()=>({identity:'verified',connection:'receiving',generation:1,counterRevisions:{dm:1,social:2},snapshot:{dm:{followUnread:2,unfollowUnread:0,dustbinUnread:0},social:{mode:'split',replyCount:1,atCount:0,likeCount:0}}})

test('explicit host receive shares the setup job and budget, retains live source until stopped, and never autostarts',async t=>{
 const {opts,run}=setup(t),budget={acquire(){}}
 const m=createBrowserLoginManagement({...opts,readBudget:budget,getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown())
 assert.equal(m.receiveSource(receiveScope),null);assert.equal(m.receiveStatus(),null);assert.throws(()=>m.startReceive(),/扫码/);assert.equal(run.length,0)
 m.login();await tick();await m.stop();assert.equal(m.status().profileSaved,true)
 m.startReceive();await tick();const job=run[1];assert.equal(job.expectedUid,'123');assert.equal(job.profile,run[0].profile);assert.equal(job.readBudget,budget);assert.equal(job.isReadCurrent(),true)
 assert.equal(m.receiveSource(receiveScope).dm.mode,'http');assert.equal(m.status().phase,'receive-starting');assert.equal(m.status().productionConnected,false)
 job.onReceiveState(readyReceive());assert.equal(job.signal.aborted,false);assert.equal(m.receiveStatus().transport.mode,'push');assert.equal(m.status().phase,'receiving');assert.equal(m.status().productionConnected,true);assert.equal(m.status().receive.transport.mode,'push')
 const source=m.receiveSource(receiveScope);assert.equal(source.dm.snapshot.followUnread,2);assert.equal(source.social.snapshot.replyCount,1);assert.equal(source.catchUp,true)
 assert.equal(m.receiveSource({...receiveScope,generation:2}),null);assert.throws(()=>m.loginQr(),/尚未结束/);await assert.rejects(m.verify(),/尚未结束/)
 const stopping=m.stop();assert.equal(job.isReadCurrent(),false);assert.equal(m.receiveSource(receiveScope),null);assert.equal(source.acknowledge(),false);await stopping
 job.onReceiveState(readyReceive());assert.equal(m.receiveStatus(),null);assert.equal(m.status().phase,'saved-unverified');assert.equal(run.length,2)
})

test('receive requires the original budget and account tag; account changes invalidate even a retained source receipt',async t=>{
 const {manager,opts,run,setAccount}=setup(t);manager.login();await tick();await manager.stop()
 assert.throws(()=>manager.startReceive(),/binding-unavailable/)
 let tag=receiveScope.tag
 const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>tag});t.after(()=>m.shutdown())
 m.startReceive();await tick();const job=run[1];job.onReceiveState(readyReceive());const source=m.receiveSource(receiveScope)
 tag='fedcba9876543210';assert.equal(m.receiveSource(receiveScope),null);assert.equal(source.acknowledge(),false);await tick();assert.equal(job.signal.aborted,true)
 tag=receiveScope.tag;m.startReceive();setAccount({generation:2});m.reconcile();await tick();assert.equal(run.length,2,'cancelled job must not launch a new browser');assert.equal(m.receiveStatus(),null)
})

test('explicit receive refusal cannot be revived by a late snapshot or by starting setup again',async t=>{
 const {opts,run}=setup(t);const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown())
 m.login();await tick();await m.stop();m.startReceive();await tick();const job=run[1];job.onReceiveState(readyReceive())
 job.onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'platform-refused'});assert.equal(m.receiveSource(receiveScope).dm.mode,'blocked');job.onReceiveState(readyReceive());assert.equal(m.receiveSource(receiveScope).dm.mode,'blocked')
 await m.stop();assert.equal(m.status().phase,'refused');assert.equal(m.receiveSource(receiveScope),null);assert.throws(()=>m.startReceive(),/拒绝/);assert.throws(()=>m.loginQr(),/拒绝/);assert.equal(run.length,2)
})


test('browser-owned reconnect requests the original catch-up once, while read protection invalidates the source and stops the job',async t=>{
 const {opts,run,allow}=setup(t);const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown())
 m.login();await tick();await m.stop();m.startReceive();await tick();const job=run[1];job.onReceiveState(readyReceive());const first=m.receiveSource(receiveScope);assert.equal(first.catchUp,true);assert.equal(first.acknowledge(),true)
 job.onReceiveState({identity:'verified',connection:'not-observed',generation:1,snapshot:{dm:null,social:null}});assert.equal(m.receiveSource(receiveScope).dm.mode,'http');assert.equal(job.signal.aborted,false)
 job.onReceiveState(readyReceive());const next=m.receiveSource(receiveScope);assert.equal(next.catchUp,true);assert.equal(next.acknowledge(),true);job.onReceiveState(readyReceive());assert.equal(m.receiveSource(receiveScope).catchUp,undefined)
 allow(false);assert.equal(m.receiveSource(receiveScope),null);assert.equal(job.signal.aborted,true);job.onReceiveState(readyReceive());await tick();assert.equal(m.receiveStatus(),null);assert.equal(run.length,2)
})

test('queued setup and verification cannot launch after cancellation, account switch or read protection',async t=>{
 const {manager:m,run,setAccount,allow}=setup(t)
 m.loginQr();await m.stop();assert.equal(run.length,0,'cancelled QR must not launch')
 m.login();setAccount({generation:2});await tick();assert.equal(run.length,0,'obsolete visible login must not launch');assert.equal(m.status().busy,false)
 m.login();await tick();await m.stop();assert.equal(run.length,1)
 const verify=m.verify();allow(false);await verify;await tick();assert.equal(run.length,1,'verification must not launch after read protection');assert.equal(m.status().busy,false)
})

test('verification waiting for a visible login to close cannot follow a new account generation',async t=>{
 const {manager:m,run,setAccount}=setup(t)
 m.login();await tick();assert.equal(m.status().phase,'login-window')
 const verifying=m.verify();setAccount({generation:2});await assert.rejects(verifying,/账号/);await tick()
 assert.equal(run.length,1);assert.equal(m.status().phase,'saved-unverified');assert.equal(m.status().verifiedAt,null)
})

test('late identity proof after an operator stop cannot produce a verified setup receipt',async t=>{
 const {manager:m,run}=setup(t)
 m.login();await tick();await m.stop();await m.verify();await tick()
 const job=run[1],stopping=m.stop();job.onReceiveState({identity:'verified'});await stopping
 assert.equal(m.status().phase,'saved-unverified');assert.equal(m.status().verifiedAt,null)
})

test('retained scheduler receipt rechecks the current host binding and read protection even without another status poll',async t=>{
 const {opts,run,setAccount,allow}=setup(t)
 const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown())
 m.login();await tick();await m.stop();m.startReceive();await tick();run[1].onReceiveState(readyReceive())
 const initial=m.receiveSource(receiveScope);assert.equal(initial.acknowledge(),true)
 run[1].onReceiveState({...readyReceive(),counterRevisions:{dm:3,social:2}})
 const pending=m.receiveSource(receiveScope);allow(false)
 assert.equal(pending.acknowledge(),false);assert.equal(run[1].signal.aborted,true);await tick()
 allow(true);m.startReceive();await tick();run[2].onReceiveState(readyReceive())
 const old=m.receiveSource(receiveScope);setAccount({generation:2})
 assert.equal(old.acknowledge(),false);assert.equal(run[2].signal.aborted,true);await tick()
})

test('production source selector is idle by default and preserves terminal denial after the browser exits',async t=>{
 const {opts,run,setAccount}=setup(t);const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown())
 assert.equal(m.schedulerSource(),null);m.login();await tick();assert.equal(m.schedulerSource(),null);await m.stop()
 m.startReceive();await tick();run[1].onReceiveState(readyReceive());assert.equal(m.schedulerSource()(receiveScope).dm.mode,'push')
 run[1].onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'platform-refused'});await m.stop()
 const blocked=m.schedulerSource();assert.equal(blocked(receiveScope).dm.mode,'blocked');assert.equal(blocked(receiveScope).social.mode,'blocked');assert.throws(()=>m.startReceive(),/拒绝/)
 setAccount({generation:2});assert.equal(m.schedulerSource(),null);assert.equal(blocked(receiveScope),null)
})

test('explicit receive is separately gated by the master switch; setup stays available',async t=>{
 const {opts,run}=setup(t);let enabled=false;const m=createBrowserLoginManagement({...opts,canReceive:()=>enabled,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown());m.login();await tick();await m.stop();assert.equal(m.status().available,true);assert.equal(m.status().receiveAvailable,false);assert.throws(()=>m.startReceive(),/总开关/);enabled=true;assert.equal(m.status().receiveAvailable,true);m.startReceive();await tick();run[1].onReceiveState(readyReceive());assert.equal(m.status().productionConnected,true);enabled=false;m.reconcile();assert.equal(m.status().productionConnected,false);assert.equal(run[1].signal.aborted,true);await tick();assert.equal(m.status().available,true)
})
