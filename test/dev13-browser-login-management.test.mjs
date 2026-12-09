import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBrowserLoginManagement} from '../lib/browser-login-management.mjs'
import {createAccountBinding} from '../lib/account-binding.mjs'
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

test('terminal receive receipt remains authoritative through late state updates and asynchronous shutdown',async t=>{
 const {opts,run}=setup(t);const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown())
 m.login();await tick();await m.stop();m.startReceive();await tick();const job=run[1];job.onReceiveState(readyReceive())
 const receipt=m.receiveSource(receiveScope)
 job.onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'platform-refused'});assert.equal(m.status().phase,'stopping');assert.equal(receipt.acknowledge(),false)
 job.onReceiveState(readyReceive());assert.equal(m.status().phase,'stopping');assert.equal(m.status().productionConnected,false)
 job.onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'login-required',reloginRequired:true});assert.equal(m.receiveStatus().stopReason,'platform-refused')
 const stopping=m.stop();assert.equal(m.schedulerSource()(receiveScope).dm.mode,'blocked');await stopping
 assert.equal(m.status().phase,'refused');assert.equal(m.status().reason,'platform-refused');assert.equal(m.schedulerSource()(receiveScope).social.mode,'blocked');assert.throws(()=>m.startReceive(),/拒绝/)
})

test('normal receiver closure cannot be projected back to connecting by a late snapshot',async t=>{
 const {opts,run}=setup(t);const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown())
 m.login();await tick();await m.stop();m.startReceive();await tick();const job=run[1];job.onReceiveState(readyReceive())
 job.onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'closed'});assert.equal(m.status().phase,'stopping')
 job.onReceiveState(readyReceive());assert.equal(m.status().phase,'stopping');assert.equal(m.status().productionConnected,false)
 await m.stop();assert.equal(m.status().phase,'saved-unverified');assert.equal(m.schedulerSource(),null);assert.equal(run.length,2)
})

test('verified terminal restriction remains visible to the scheduler while the browser is still stopping',async t=>{
 const {opts,run,setAccount}=setup(t);const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown())
 m.login();await tick();await m.stop();m.startReceive();await tick();run[1].onReceiveState(readyReceive());run[1].onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'login-required',reloginRequired:true})
 const stopping=m.stop();const restricted=m.schedulerSource();assert.equal(restricted(receiveScope).dm.mode,'blocked');await stopping;assert.equal(restricted(receiveScope).social.mode,'blocked')
 await m.verify();await tick();run[2].onReceiveState({identity:'verified'});await tick();assert.equal(m.status().phase,'verified');assert.equal(m.schedulerSource(),null);assert.equal(restricted(receiveScope),null)
 setAccount({generation:2});assert.equal(m.schedulerSource(),null)
})

test('browser task rejection after a terminal refusal does not replace the verified reason with a startup error',async t=>{
 const {opts,manager,run}=setup(t);manager.login();await tick();await manager.stop()
 let fail
 const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag,runBrowser:o=>{run.push(o);return new Promise((_,reject)=>{fail=reject})}});t.after(()=>m.shutdown())
 m.startReceive();await tick();const job=run[1];job.onReceiveState(readyReceive());job.onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'platform-refused'})
 fail(new Error('browser cleanup failed'));await tick();assert.equal(m.status().phase,'refused');assert.equal(m.status().reason,'platform-refused');assert.equal(m.schedulerSource()(receiveScope).dm.mode,'blocked');assert.throws(()=>m.loginQr(),/拒绝/)
})


// The real persisted preference is exercised through the production manager;
// only the external Chromium process/official page events are substituted.
function persistentReceive(t){
 const root=mkdtempSync(join(tmpdir(),'browser-receive-intent-'))
 const profile=join(root,'character','123'),file=join(root,'intent.json')
 mkdirSync(profile,{recursive:true});writeFileSync(join(profile,'.dafeiyu-receive-profile'),'test')
 let account={characterId:'character',activeUid:'123',generation:1,blocked:false},master=true,allowed=true,delayed=false
 const run=[]
 const opts={profileRoot:root,receiveIntentFile:file,getAccount:()=>account,getAccountTag:()=>receiveScope.tag,canStart:()=>allowed,canReceive:()=>master,readBudget:{acquire(){}},resolveBrowser:()=>'/browser',runBrowser:o=>new Promise(resolve=>{
  run.push(o);let done=false;o.exit=(reason='browser-pipe-lost',code=1)=>{if(done)return;done=true;o.onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'closed'});o.emit({kind:'managed-browser-exited',reason});resolve(code)}
  o.signal.addEventListener('abort',()=>{if(!delayed)o.exit('operator-stop',0)},{once:true})
  if(o.signal.aborted&&!delayed)o.exit('operator-stop',0)
 })}
 const managers=[];const make=(extra={})=>{const m=createBrowserLoginManagement({...opts,...extra});managers.push(m);return m}
 t.after(async()=>{delayed=false;for(const o of run)o.exit('operator-stop',0);for(const m of managers)await m.shutdown();rmSync(root,{recursive:true,force:true})})
 return {make,run,file,saved:()=>JSON.parse(readFileSync(file,'utf8')),master:v=>master=v,allow:v=>allowed=v,setAccount:a=>{account={...account,...a}},delay:v=>delayed=v}
}

test('owner long receive persists the same binding; only host maintenance resumes after actual clean shutdown',async t=>{
 const f=persistentReceive(t),m=f.make();m.maintain();m.status();await tick();assert.equal(f.run.length,0)
 m.startReceive();await tick();assert.equal(f.saved().state,'active');assert.equal(m.status().autoReceiveEnabled,true);assert.equal(m.status().productionConnected,false)
 f.run[0].onReceiveState(readyReceive());assert.equal(m.status().productionConnected,true)
 assert.equal(await m.shutdown(),true);assert.equal(f.saved().state,'resume');assert.equal(f.run[0].signal.aborted,true)
 const next=f.make();assert.equal(next.status().autoReceivePending,true);assert.equal(next.status().productionConnected,false);await tick();assert.equal(f.run.length,1)
 f.allow(false);next.maintain();await tick();assert.equal(f.run.length,1);assert.equal(next.status().autoReceivePending,true)
 f.allow(true);next.maintain();next.maintain();await tick();assert.equal(f.run.length,2);assert.equal(f.saved().state,'active');assert.equal(next.status().productionConnected,false)
 f.run[1].onReceiveState(readyReceive());assert.equal(next.receiveSource(receiveScope).catchUp,true)
 await next.stop();assert.equal(f.saved().state,'disabled');const final=f.make();final.maintain();await tick();assert.equal(f.run.length,2);assert.equal(final.status().autoReceiveEnabled,false)
})

test('one previously live browser exit recovers on maintenance, official page socket disconnect stays in same job, repeated exit stops',async t=>{
 const f=persistentReceive(t),m=f.make();m.startReceive();await tick();const first=f.run[0];first.onReceiveState(readyReceive())
 first.onReceiveState({identity:'verified',connection:'disconnected',generation:1,snapshot:{dm:null,social:null}});m.maintain();await tick();assert.equal(f.run.length,1)
 first.onReceiveState(readyReceive());first.exit();await tick();assert.equal(m.status().autoReceivePending,true);assert.equal(m.status().productionConnected,false)
 m.status();await tick();assert.equal(f.run.length,1);m.maintain();m.maintain();await tick();assert.equal(f.run.length,2)
 f.run[1].onReceiveState(readyReceive());f.run[1].exit();await tick();assert.equal(m.status().autoReceiveEnabled,false);assert.equal(f.saved().state,'disabled');m.maintain();await tick();assert.equal(f.run.length,2)
})

test('initial startup failure and terminal restriction never arm automatic recovery or a later clean restart',async t=>{
 for(const reason of ['browser-pipe-lost','platform-refused','login-required']){
  const f=persistentReceive(t),m=f.make();m.startReceive();await tick();const first=f.run[0]
  if(reason!=='browser-pipe-lost'){first.onReceiveState(readyReceive());first.onReceiveState({identity:'unverified',connection:'not-observed',stopReason:reason,reloginRequired:reason==='login-required'})}
  first.exit(reason);await tick();assert.equal(m.status().autoReceiveEnabled,false);assert.equal(f.saved().state,'disabled')
  if(reason!=='browser-pipe-lost')assert.equal(m.schedulerSource()(receiveScope).dm.mode,'blocked')
  m.maintain();await m.shutdown();const next=f.make();next.maintain();await tick();assert.equal(f.run.length,1)
 }
})

test('pending recovery can be stopped, and master disable or account generation change cancels durable intent',async t=>{
 for(const cancel of ['stop','master','account','read-block']){
  const f=persistentReceive(t),m=f.make();m.startReceive();await tick();f.run[0].onReceiveState(readyReceive())
  if(cancel==='stop'){f.run[0].exit();await tick();assert.equal(m.status().autoReceivePending,true);await m.stop()}
  if(cancel==='master'){f.master(false);m.maintain();await tick();f.master(true)}
  if(cancel==='account'){f.setAccount({generation:2});m.maintain();await tick();f.setAccount({generation:1})}
  if(cancel==='read-block'){f.allow(false);m.maintain();await tick();f.allow(true)}
  m.maintain();await tick();assert.equal(f.run.length,1);assert.equal(f.saved().state,'disabled');assert.equal(m.status().autoReceiveEnabled,false)
 }
})

test('an unconfirmed previous host exit is not a restart receipt and an explicit stop during shutdown wins',async t=>{
 const f=persistentReceive(t);writeFileSync(f.file,JSON.stringify({state:'active',key:'character:123:1'}));const m=f.make();m.maintain();await tick();assert.equal(f.run.length,0)
 m.startReceive();await tick();f.run[0].onReceiveState(readyReceive());f.delay(true)
 const closing=m.shutdown();const stopped=m.stop();f.run[0].exit('operator-stop',0);await Promise.all([closing,stopped]);assert.equal(f.saved().state,'disabled')
 const next=f.make();next.maintain();await tick();assert.equal(f.run.length,1)
})

test('corrupt preference refuses to start rather than claiming a saved owner choice',async t=>{
 const f=persistentReceive(t);writeFileSync(f.file,'{broken');const m=f.make();assert.equal(m.status().autoReceiveError,'receive-preference-unavailable');m.maintain();assert.throws(()=>m.startReceive(),/无法保存长期接收设置/);await tick();assert.equal(f.run.length,0);assert.equal(readFileSync(f.file,'utf8'),'{broken')
})


// Production automatic policy: no owner-enable preference is needed, and a
// profile marker never counts as identity or transport readiness.
test('production QR confirms identity then automatically starts on the original maintenance tick once backend is ready',async t=>{
 const {opts,run}=setup(t);let ready=false
 const m=createBrowserLoginManagement({...opts,automaticLoginReceive:true,canReceive:()=>ready,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown())
 m.maintain();assert.equal(run.length,0);m.loginQr();await tick();run[0].onLoginState({phase:'qr-confirmed'});run[0].finishQr();await tick();assert.equal(run.length,2);assert.equal(m.status().phase,'verifying');run[1].onReceiveState({identity:'verified'});await tick();assert.equal(m.status().phase,'verified');m.maintain();await tick();assert.equal(run.length,2,'onboarding/runtime gate remains authoritative')
 ready=true;m.status();await tick();assert.equal(run.length,2,'status reads do not launch');m.maintain();await tick();assert.equal(run.length,3);assert.equal(run[2].observeOfficialNotifications,true);assert.equal(m.status().productionConnected,false);run[2].onReceiveState(readyReceive());assert.equal(m.status().productionConnected,true);assert.equal(m.schedulerSource()(receiveScope).dm.mode,'push');await m.shutdown()
})

test('saved profile automatically starts without legacy preference; transport loss returns to HTTP and recovery is bounded',async t=>{
 const f=persistentReceive(t);writeFileSync(f.file,JSON.stringify({state:'disabled',key:null}));const m=f.make({automaticLoginReceive:true,receiveIntentFile:null});assert.equal(m.status().productionConnected,false);assert.equal(m.schedulerSource(),null);m.maintain();await tick();assert.equal(f.run.length,1);assert.equal(m.schedulerSource()(receiveScope).dm.mode,'http');f.run[0].onReceiveState(readyReceive());assert.equal(m.schedulerSource()(receiveScope).dm.mode,'push');f.run[0].onReceiveState({identity:'verified',connection:'not-observed',generation:1});assert.equal(m.schedulerSource()(receiveScope).dm.mode,'http');f.run[0].onReceiveState(readyReceive());f.run[0].exit();await tick();assert.equal(m.schedulerSource(),null);m.maintain();await tick();assert.equal(f.run.length,2);f.run[1].onReceiveState(readyReceive());f.run[1].exit();await tick();m.maintain();await tick();assert.equal(f.run.length,2);assert.equal(m.schedulerSource(),null);assert.equal(f.saved().state,'disabled','obsolete preference untouched')
})

test('production technical failures use normal HTTP fallback, but verified platform refusal and auth mismatch remain blocked',async t=>{
 for(const [reason,blocked] of [['identity-response-invalid',false],['identity-response-unavailable',false],['page-left-official-origin',false],['browser-resource-control-failed',false],['browser-read-admission-failed',false],['browser-read-budget-unavailable',true],['platform-refused',true],['account-mismatch',true],['login-required',false]]){
  const f=persistentReceive(t);const m=f.make({automaticLoginReceive:true,receiveIntentFile:null});m.maintain();await tick();f.run[0].onReceiveState(readyReceive());f.run[0].onReceiveState({identity:'unverified',connection:'not-observed',stopReason:reason,reloginRequired:reason==='login-required'});assert.equal(m.schedulerSource()(receiveScope).dm.mode,blocked?'blocked':'http');f.run[0].exit(reason);await tick();assert.equal(Boolean(m.schedulerSource()),blocked);m.maintain();await tick();assert.equal(f.run.length,1);await m.shutdown()
 }
})

test('production diagnostic separates raw frames, official hints and counter increases; retains evidence after exit but not account change',async t=>{
 const f=persistentReceive(t);const m=f.make({automaticLoginReceive:true,receiveIntentFile:null});m.maintain();await tick();const j=f.run[0];j.onReceiveState({...readyReceive(),receivedFrames:3,lastReceivedAt:100,officialObserverAttached:true});j.onReceiveState({...readyReceive(),receivedFrames:3,lastReceivedAt:100,officialObserverAttached:true});let d=m.diagnostics();assert.equal(d.receivedFrames,3);assert.equal(d.lastFrameAt,100);assert.equal(d.officialHints,undefined);assert.equal(d.lastDmCounterIncreaseAt,undefined);assert.equal(d.observerAttached,true)
 j.emit({kind:'managed-official-notify-hint',unread:true,dm:true,privateText:'must-not-appear'});j.emit({kind:'browser-counter-applied',lane:'dm',first:true,increased:true});assert.equal(m.diagnostics().lastDmCounterIncreaseAt,undefined);j.emit({kind:'browser-counter-applied',lane:'dm',first:false,increased:true});j.emit({kind:'browser-counter-applied',lane:'social',first:false,changed:['replies','mentions']});d=m.diagnostics();assert.equal(d.officialHints,1);assert.ok(d.lastOfficialDmHintAt);assert.ok(d.lastUnreadHintAt);assert.ok(d.lastDmCounterIncreaseAt);assert.ok(d.lastReplyCounterIncreaseAt);assert.ok(d.lastMentionCounterIncreaseAt);assert.doesNotMatch(JSON.stringify(d),/must-not-appear|0123456789abcdef|123:/)
 j.exit();await tick();assert.equal(m.diagnostics().receivedFrames,3);assert.equal(m.diagnostics().productionConnected,false);f.setAccount({generation:2});assert.equal(m.diagnostics().receivedFrames,undefined);assert.equal(m.diagnostics().lastOfficialDmHintAt,undefined);j.emit({kind:'managed-official-notify-hint',dm:true});assert.equal(m.diagnostics().officialHints,undefined);f.setAccount({blocked:true});assert.equal(m.diagnostics().phase,'unknown')
})

test('production rechecks after a temporary shared protection clears, and master disable never causes an auto start while disabled',async t=>{
 const f=persistentReceive(t);const m=f.make({automaticLoginReceive:true,receiveIntentFile:null});m.maintain();await tick();f.run[0].onReceiveState(readyReceive());f.allow(false);m.maintain();await tick();assert.equal(f.run[0].signal.aborted,true);m.maintain();await tick();assert.equal(f.run.length,1);f.allow(true);m.maintain();await tick();assert.equal(f.run.length,2);f.master(false);m.maintain();await tick();assert.equal(f.run[1].signal.aborted,true);m.maintain();await tick();assert.equal(f.run.length,2);f.master(true);m.maintain();await tick();assert.equal(f.run.length,3)
})


test('production refusal remains blocked across host restart while legacy disabled preference no longer gates saved session',async t=>{
 const f=persistentReceive(t);writeFileSync(f.file,JSON.stringify({state:'disabled',key:null}));const m=f.make({automaticLoginReceive:true});m.maintain();await tick();assert.equal(f.run.length,1);f.run[0].onReceiveState(readyReceive());f.run[0].onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'platform-refused'});f.run[0].exit('platform-refused');await tick();assert.equal(f.saved().state,'restricted');await m.shutdown();const next=f.make({automaticLoginReceive:true});next.maintain();await tick();assert.equal(f.run.length,1);assert.equal(next.status().phase,'refused');assert.equal(next.schedulerSource()(receiveScope).dm.mode,'blocked');assert.throws(()=>next.loginQr(),/拒绝/);assert.equal(f.saved().state,'restricted')
})


test('root sandbox launch blocker is reported separately from missing browser; no browser job is started',async t=>{
 const {opts,run}=setup(t),m=createBrowserLoginManagement({...opts,resolveBrowser:()=>{throw Error('root-sandbox-required')}})
 t.after(()=>m.shutdown());const status=m.loginQr();assert.equal(status.reason,'root-sandbox-required');assert.equal(status.productionConnected,false);assert.equal(run.length,0)
})

test('verified cached runtime resumes only a saved current account and never clears a platform restriction',async t=>{
 const f=persistentReceive(t);let ready=false
 const m=f.make({automaticLoginReceive:true,receiveIntentFile:null,resolveBrowser:()=>{if(!ready)throw Error('browser-not-found');return '/browser'}})
 m.maintain();await tick();assert.equal(m.status().reason,'browser-not-found');assert.equal(f.run.length,0)
 ready=true;m.maintain();await tick();assert.equal(f.run.length,0,'failed attempt stays settled until verification')
 m.browserRuntimeReady();assert.equal(f.run.length,0,'no new scheduler or status-driven launch');m.maintain();await tick();assert.equal(f.run.length,1);assert.equal(m.status().productionConnected,false)
 f.run[0].onReceiveState(readyReceive());assert.equal(m.status().productionConnected,true)
 f.run[0].onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'platform-refused'});f.run[0].exit('platform-refused');await tick();m.browserRuntimeReady();m.maintain();await tick();assert.equal(f.run.length,1);assert.equal(m.status().phase,'refused')
})

test('explicit QR replacement waits for receive exit, revokes old receipt, and does not let maintenance race it',async t=>{
 const {opts,run}=setup(t);let release;const m=createBrowserLoginManagement({...opts,automaticLoginReceive:true,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag,runBrowser:async o=>{
   if(o.observeOfficialNotifications){run.push(o);await new Promise(r=>{release=r});return 0}return opts.runBrowser(o)
 }});t.after(()=>m.shutdown());m.login();await tick();await m.stop();m.startReceive();await tick();run[1].onReceiveState(readyReceive());const receipt=m.receiveSource(receiveScope);assert.ok(receipt)
 const replacement=m.restartQr();assert.equal(m.status().phase,'stopping');assert.equal(run[1].signal.aborted,true);assert.equal(receipt.acknowledge(),false);m.maintain();assert.equal(run.length,2);await assert.rejects(m.restartQr(),/重复/);release();assert.equal((await replacement).phase,'opening-qr');await tick();assert.equal(run.length,3);assert.equal(run[2].resetLogin,true);run[2].onLoginState({phase:'qr-waiting',url:'fixture'});await tick();assert.ok(m.status({includeQr:true}).qr);await m.stop()
})
test('account switch while waiting for receiver exit cancels replacement without launching QR',async t=>{
 const {opts,run,setAccount}=setup(t);let release;const m=createBrowserLoginManagement({...opts,automaticLoginReceive:true,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag,runBrowser:async o=>{if(o.observeOfficialNotifications){run.push(o);await new Promise(r=>{release=r});return 0}return opts.runBrowser(o)}});t.after(()=>m.shutdown());m.login();await tick();await m.stop();m.startReceive();await tick();const p=m.restartQr();setAccount({generation:2});release();await assert.rejects(p,/账号/);await tick();assert.equal(run.length,2)
})
test('saved profile lock failure reports a safe category without deleting or exposing the profile',async t=>{
 const {opts}=setup(t);const m=createBrowserLoginManagement({...opts,runBrowser:async()=>{throw Object.assign(Error('private/path'),{code:'EEXIST'})}});t.after(()=>m.shutdown());await m.restartQr();await tick();const status=m.status();assert.equal(status.reason,'profile-lock-or-already-exists');assert.doesNotMatch(JSON.stringify(status),/private\/path/)
})

test('management QR replacement acknowledges stopping without waiting for the old process, then exposes the QR',async t=>{
 const {opts,run}=setup(t);let release;const m=createBrowserLoginManagement({...opts,automaticLoginReceive:true,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag,runBrowser:async o=>{if(o.observeOfficialNotifications){run.push(o);await new Promise(r=>{release=r});return 0}return opts.runBrowser(o)}});t.after(async()=>{release?.();await m.shutdown()})
 m.login();await tick();await m.stop();m.startReceive();await tick();run[1].onReceiveState(readyReceive())
 const response=await m.restartQr({waitForExit:false});assert.equal(response.phase,'stopping');assert.equal(response.busy,true);assert.equal(run.length,2);assert.equal(run[1].signal.aborted,true)
 m.maintain();await assert.rejects(m.restartQr({waitForExit:false}),/重复/);release();await tick();assert.equal(run.length,3);assert.equal(run[2].resetLogin,true)
 run[2].onLoginState({phase:'qr-waiting',url:'fixture'});await tick();assert.ok(m.status({includeQr:true}).qr);assert.equal(m.status().qr,undefined);await m.stop()
})

test('nonzero browser exit without an emitted reason remains diagnosable, and a later QR attempt can start',async t=>{
 const {opts,run}=setup(t);let first=true;const m=createBrowserLoginManagement({...opts,runBrowser:async o=>{if(first){first=false;return 1}return opts.runBrowser(o)}});t.after(()=>m.shutdown())
 await m.restartQr({waitForExit:false});await tick();assert.equal(m.status().phase,'error');assert.equal(m.status().reason,'browser-start-failed');assert.equal(m.diagnostics().reason,'browser-start-failed')
 await m.restartQr({waitForExit:false});await tick();assert.equal(run.length,1);run[0].onLoginState({phase:'qr-waiting',url:'fixture'});await tick();assert.ok(m.status({includeQr:true}).qr);await m.stop()
})

test('QR permission changes report the interruption without exposing or retaining a challenge',async t=>{
 const {manager:m,run,allow}=setup(t);m.loginQr();await tick();run[0].onLoginState({phase:'qr-waiting',url:'fixture'});await tick();allow(false);m.reconcile();await tick();assert.equal(m.status({includeQr:true}).qr,undefined);assert.equal(m.status().reason,'login-setup-no-longer-allowed');assert.equal(m.status().phase,'error')
})


test('identity receipt survives a later receive startup failure but does not imply a current connection or cross account generation',async t=>{
 const {opts,run,setAccount}=setup(t);const m=createBrowserLoginManagement({...opts,automaticLoginReceive:true,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag,runBrowser:async o=>{if(o.observeOfficialNotifications){run.push(o);throw Object.assign(Error('fixture'),{code:'EACCES'})}return opts.runBrowser(o)}});t.after(()=>m.shutdown())
 m.loginQr();await tick();run[0].onLoginState({phase:'qr-confirmed'});run[0].finishQr();await tick();assert.equal(m.status().operation,'verify');run[1].onReceiveState({identity:'verified'});await tick();assert.equal(m.status().phase,'verified');assert.equal(m.diagnostics().lastIdentityVerifiedAt,123456)
 m.maintain();await tick();const failed=m.status();assert.equal(failed.phase,'error');assert.equal(failed.operation,'receive');assert.equal(failed.reason,'browser-start-failed');assert.equal(failed.browserDiagnostic,'permission');assert.equal(failed.diagnostics.operation,'receive');assert.equal(failed.diagnostics.browserDiagnostic,'permission');assert.equal(failed.verifiedAt,null);assert.equal(failed.diagnostics.lastIdentityVerifiedAt,123456);assert.equal(failed.diagnostics.identity,'unverified');assert.equal(failed.productionConnected,false);assert.equal(m.schedulerSource(),null)
 setAccount({blocked:true});m.reconcile();assert.equal(m.diagnostics().lastIdentityVerifiedAt,undefined);setAccount({activeUid:'456',generation:2,blocked:false});m.reconcile();assert.equal(m.status().phase,'not-configured');assert.equal(m.diagnostics().lastIdentityVerifiedAt,undefined);assert.equal(m.status().productionConnected,false)
})

test('QR completion followed by failed browser exit must not be misclassified as startup or trigger another browser',async t=>{
 const {opts,run}=setup(t);const m=createBrowserLoginManagement({...opts,runBrowser:async o=>{const code=await opts.runBrowser(o);return o.loginQr?1:code}});t.after(()=>m.shutdown())
 m.loginQr();await tick();run[0].onLoginState({phase:'qr-confirmed'});run[0].finishQr();await tick();assert.equal(run.length,1);assert.equal(m.status().operation,'qr');assert.equal(m.status().phase,'error');assert.equal(m.status().reason,'browser-close-failed-after-qr');assert.equal(m.status().productionConnected,false);assert.equal(m.diagnostics().lastIdentityVerifiedAt,undefined)
})

test('verification proof followed by failed browser exit retains historical proof only and does not auto start receive',async t=>{
 const {opts,run}=setup(t);const m=createBrowserLoginManagement({...opts,automaticLoginReceive:true,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag,runBrowser:async o=>{const code=await opts.runBrowser(o);return o.headless&&!o.loginQr&&!o.observeOfficialNotifications?1:code}});t.after(()=>m.shutdown())
 m.loginQr();await tick();run[0].onLoginState({phase:'qr-confirmed'});run[0].finishQr();await tick();run[1].onReceiveState({identity:'verified'});await tick();assert.equal(m.status().phase,'error');assert.equal(m.status().operation,'verify');assert.equal(m.status().reason,'browser-close-failed-after-verification');assert.equal(m.diagnostics().lastIdentityVerifiedAt,123456);assert.equal(m.status().verifiedAt,null);m.maintain();await tick();assert.equal(run.length,2);assert.equal(m.status().productionConnected,false)
})


test('real account binding logout and A→B→A cutovers invalidate old browser receipts and require current profile verification',async t=>{
 const {opts,run}=setup(t),dataDir=mkdtempSync(join(tmpdir(),'browser-account-cutover-'));t.after(()=>rmSync(dataDir,{recursive:true,force:true}));
 const cred=uid=>({dedeuserid:uid,sessdata:'mock-session-'+uid,bili_jct:'mock-jct',buvid3:'mock-buvid'});writeFileSync(join(dataDir,'bili_credential.json'),JSON.stringify(cred('123')));
 const binding=createAccountBinding({dataDir,verifier:async c=>({uid:c.dedeuserid})}),character=binding.characterId();const tag=()=>binding.accountUid()==='123'?'0123456789abcdef':'fedcba9876543210';const scope=()=>({tag:tag(),generation:binding.generation()});
 const m=createBrowserLoginManagement({...opts,getAccount:()=>binding.status(),getAccountTag:tag,readBudget:{acquire(){}},automaticLoginReceive:true});t.after(()=>m.shutdown());
 const qrVerify=async()=>{m.loginQr();await tick();const qr=run.at(-1);qr.onLoginState({phase:'qr-confirmed'});qr.finishQr();await tick();const verify=run.at(-1);assert.notEqual(verify,qr);assert.equal(verify.expectedUid,binding.accountUid());verify.onReceiveState({identity:'verified'});await tick();assert.equal(m.status().phase,'verified');m.maintain();await tick();const receiver=run.at(-1);assert.equal(receiver.observeOfficialNotifications,true);receiver.onReceiveState({...readyReceive(),verifiedAt:123456});assert.equal(m.status().productionConnected,true);return receiver};
 const a=await qrVerify(),oldScope=scope(),oldReceipt=m.receiveSource(oldScope);assert.ok(oldReceipt);
 binding.logout({expectedUid:'123'});m.reconcile();await m.stop();assert.equal(a.signal.aborted,true);assert.equal(oldReceipt.acknowledge(),false);assert.equal(m.status().productionConnected,false);assert.equal(m.diagnostics().lastIdentityVerifiedAt,undefined);assert.equal(binding.characterId(),character);
 binding.stage(cred('456'));await binding.activate({expectedUid:'456'});assert.equal(binding.status().restartRequired,true);m.maintain();await tick();assert.equal(run.at(-1),a);binding.acknowledgeRestart();binding.resume({expectedUid:'456'});
 assert.equal(m.status().profileSaved,false);const b=await qrVerify();assert.notEqual(b.profile,a.profile);assert.equal(b.expectedUid,'456');assert.equal(m.receiveSource(oldScope),null);const bReceipt=m.receiveSource(scope());assert.ok(bReceipt);
 binding.stage(cred('123'));m.reconcile();await m.stop();assert.equal(bReceipt.acknowledge(),false);await binding.activate({expectedUid:'123'});binding.acknowledgeRestart();binding.resume({expectedUid:'123'});
 assert.equal(binding.characterId(),character);assert.equal(m.status().profileSaved,true);assert.equal(m.status().productionConnected,false);assert.equal(m.diagnostics().lastIdentityVerifiedAt,undefined);m.maintain();await tick();const returned=run.at(-1);assert.equal(returned.profile,a.profile);assert.equal(returned.expectedUid,'123');assert.equal(returned.observeOfficialNotifications,true);assert.equal(m.status().productionConnected,false);assert.equal(m.receiveSource(oldScope),null);assert.equal(oldReceipt.acknowledge(),false);assert.equal(bReceipt.acknowledge(),false);await m.stop()
})

test('production manager fences HTTP-assisted DM proof by current binding and browser job',async t=>{
 const f=persistentReceive(t),m=f.make({automaticLoginReceive:true,receiveIntentFile:null});m.maintain();await tick();const j=f.run[0];const base=readyReceive()
 const partial={...base,officialObserverAttached:true,officialDmRevision:1,snapshot:{social:base.snapshot.social},counterRevisions:{social:1}}
 j.onReceiveState(partial);const receipt=m.schedulerSource()(receiveScope);assert.equal(receipt.dm.mode,'http');assert.equal(m.diagnostics().dmBaselineWait,'waiting-http-baseline')
 assert.equal(receipt.confirmDmHttpBaseline(),true);assert.equal(m.status().productionConnected,true);assert.equal(m.status().phase,'receiving');assert.equal(m.diagnostics().dmBaseline,false);assert.equal(m.diagnostics().dmBaselineSource,'http-assisted')
 j.onReceiveState({...partial,connection:'not-observed',officialObserverAttached:false,officialDmRevision:0,snapshot:{}});assert.equal(m.status().productionConnected,false);assert.equal(receipt.confirmDmHttpBaseline(),false)
 j.onReceiveState(partial);const old=m.schedulerSource()(receiveScope);f.setAccount({generation:2});m.reconcile();assert.equal(old.confirmDmHttpBaseline(),false);assert.equal(m.status().productionConnected,false)
})


test('browser read diagnostics expose fixed numeric endpoint totals only and disappear with the account-owned job',async t=>{
 const {opts,run,setAccount}=setup(t);const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag});t.after(()=>m.shutdown())
 m.login();await tick();await m.stop();m.startReceive();await tick();const j=run[1]
 j.onReceiveState({...readyReceive(),traffic:{sharedReadAdmission:{byKind:{'dm-list':{admitted:1,deferred:270,reusedDeferral:269,completed:1,failed:0,private:'DO_NOT_LOG'},'browser-ack-sessions':{admitted:13,suppressedAck:25},'private-url':{admitted:999}}}}})
 assert.deepEqual(m.diagnostics().browserReads,{'dm-list':{admitted:1,deferred:270,reusedDeferral:269,completed:1,failed:0},'browser-ack-sessions':{admitted:13,deferred:0,reusedDeferral:0,completed:0,failed:0,suppressedAck:25}})
 assert.doesNotMatch(JSON.stringify(m.diagnostics()),/DO_NOT_LOG|private-url/)
 setAccount({generation:2});m.reconcile();assert.equal(m.diagnostics().browserReads,null);j.onReceiveState(readyReceive());assert.equal(m.diagnostics().browserReads,null)
})


test('production manager independently confirms social HTTP proof and rejects replaced job receipts',async t=>{
 const f=persistentReceive(t),m=f.make({automaticLoginReceive:true,receiveIntentFile:null});m.maintain();await tick();const j=f.run[0];const base=readyReceive()
 const partial={...base,officialObserverAttached:true,officialUnreadRevision:1,refreshRevision:1,snapshot:{dm:base.snapshot.dm},counterRevisions:{dm:1}}
 j.onReceiveState(partial);const receipt=m.schedulerSource()(receiveScope);assert.equal(receipt.social.mode,'http');assert.equal(m.diagnostics().socialBaselineWait,'waiting-http-baseline')
 assert.equal(receipt.confirmSocialHttpBaseline(),true);assert.equal(m.status().productionConnected,true);assert.equal(m.diagnostics().socialBaseline,false);assert.equal(m.diagnostics().socialBaselineSource,'http-assisted')
 j.onReceiveState({...partial,connection:'not-observed',officialObserverAttached:false,officialUnreadRevision:0,snapshot:{}});assert.equal(m.status().productionConnected,false);assert.equal(receipt.confirmSocialHttpBaseline(),false)
 j.onReceiveState(partial);const old=m.schedulerSource()(receiveScope);f.setAccount({generation:2});m.reconcile();assert.equal(old.confirmSocialHttpBaseline(),false);assert.equal(m.status().productionConnected,false)
})


test('legacy platform refusal restores an unknown historical event, keeps HTTP blocked and reports elapsed shared cooldown separately',async t=>{
 const f=persistentReceive(t);const legacy={state:'restricted',key:'character:123:1',tag:receiveScope.tag,reason:'platform-denied',stopReason:'platform-refused'};writeFileSync(f.file,JSON.stringify(legacy));const m=f.make({automaticLoginReceive:true,readBudget:{acquire(){},status:()=>({blocked:false,retryAt:0,dmListIntervalMinutes:10})}});
 assert.deepEqual(m.diagnostics().receiveRestriction,{restored:true,at:null,detail:null});assert.equal(m.diagnostics().readProtection.blocked,false);m.maintain();await tick();assert.equal(f.run.length,0);assert.equal(m.schedulerSource()(receiveScope).dm.mode,'blocked');await assert.rejects(m.verify(),/拒绝/);assert.deepEqual(f.saved(),legacy)
})
test('browser refusal records actual safe source and time before the current job exits, survives restart without automatic retry',async t=>{
 const f=persistentReceive(t),messages=[],now=()=>1800000000000;const m=f.make({automaticLoginReceive:true,now,onReceiveDiagnostic:v=>messages.push(v)});m.maintain();await tick();const j=f.run[0];j.onReceiveState(readyReceive());j.emit({kind:'managed-browser-read-refused',detail:{kind:'dm-list',status:200,code:-509,private:'must-not-appear'}});j.onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'platform-refused'});j.exit('platform-refused');await tick();const detail={kind:'dm-list',status:200,code:-509};assert.deepEqual(m.diagnostics().receiveRestriction,{restored:false,at:now(),detail});assert.deepEqual(f.saved().detail,detail);assert.equal(f.saved().at,now());assert.match(messages.join(' '),/dm-list.*-509/);assert.doesNotMatch(JSON.stringify(f.saved()),/must-not-appear/);await m.shutdown();const next=f.make({automaticLoginReceive:true});next.maintain();await tick();assert.equal(f.run.length,1);assert.deepEqual(next.diagnostics().receiveRestriction,{restored:true,at:now(),detail});assert.equal(next.schedulerSource()(receiveScope).social.mode,'blocked')
})

const historicalRefusal=()=>({state:'restricted',key:'character:123:1',tag:receiveScope.tag,reason:'platform-denied',stopReason:'platform-refused'})
const freshRecoveryProof=()=>({...readyReceive(),verifiedAt:123456,lastReceivedAt:123457,receivedFrames:1,officialObserverAttached:true})
test('explicit historical refusal recovery is single owner-confirmed job; durable protection clears only on fresh complete evidence',async t=>{
 const f=persistentReceive(t),legacy=historicalRefusal();writeFileSync(f.file,JSON.stringify(legacy));const m=f.make({automaticLoginReceive:true});const id=m.status().recoveryId
 assert.ok(id);assert.equal(m.status().recoveryAvailable,true);assert.equal(m.transportStatus(receiveScope).dm,'blocked');assert.throws(()=>m.recover({recoveryId:id}),/确认/);assert.throws(()=>m.recover({confirmed:true,recoveryId:'stale'}),/变化/)
 f.allow(false);assert.equal(m.status().recoveryAvailable,false);assert.throws(()=>m.recover({confirmed:true,recoveryId:id}),/不允许/);f.allow(true);f.master(false);assert.throws(()=>m.recover({confirmed:true,recoveryId:id}),/不允许/);f.master(true)
 m.recover({confirmed:true,recoveryId:id});await tick();assert.equal(f.run.length,1);assert.equal(m.status().recovering,true);assert.throws(()=>m.recover({confirmed:true,recoveryId:id}),/不允许/)
 const j=f.run[0],proof=freshRecoveryProof();for(const partial of [{...proof,connection:'handshake'},{...proof,officialObserverAttached:false},{...proof,receivedFrames:0}]){j.onReceiveState(partial);assert.deepEqual(f.saved(),legacy);assert.equal(m.transportStatus(receiveScope).dm,'blocked');assert.equal(m.receiveSource(receiveScope),null);assert.equal(m.status().productionConnected,false)}
 j.onReceiveState(proof);assert.equal(f.saved().state,'verified');assert.equal(f.saved().lastRestriction.reason,'platform-denied');assert.equal(m.status().recovering,false);assert.equal(m.status().productionConnected,true);assert.equal(m.transportStatus(receiveScope).dm,'push');assert.equal(f.run.length,1);await m.shutdown();const next=f.make({automaticLoginReceive:true});assert.equal(next.status().recoveryAvailable,false);assert.equal(next.status().phase,'saved-unverified');next.maintain();await tick();assert.equal(f.run.length,2);assert.equal(f.saved().lastRestriction.reason,'platform-denied')
})
test('failed explicit recovery preserves new refusal evidence and original evidence; no automatic retry',async t=>{
 const f=persistentReceive(t),legacy=historicalRefusal();writeFileSync(f.file,JSON.stringify(legacy));const m=f.make({automaticLoginReceive:true});const id=m.status().recoveryId;m.recover({confirmed:true,recoveryId:id});await tick();const j=f.run[0];j.emit({kind:'managed-browser-read-refused',detail:{kind:'dm-list',status:200,code:-509}});j.onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'platform-refused'});j.exit('platform-refused');await tick();assert.equal(f.saved().state,'restricted');assert.equal(f.saved().detail.code,-509);assert.equal(f.saved().previousRestriction.reason,'platform-denied');assert.equal(m.diagnostics().restrictionKind,'rate-limit');assert.equal(m.status().recoveryFailed,true);assert.notEqual(m.status().recoveryId,id);assert.throws(()=>m.recover({confirmed:true,recoveryId:id}),/变化/);m.maintain();await m.shutdown();const next=f.make({automaticLoginReceive:true});next.maintain();await tick();assert.equal(f.run.length,1);assert.equal(next.transportStatus(receiveScope).social,'blocked')
})
test('explicit recovery cancellation and permission loss reject late evidence without clearing protection',async t=>{
 for(const mode of ['stop','master','account','budget','qr-master']){
  const f=persistentReceive(t),legacy=historicalRefusal();writeFileSync(f.file,JSON.stringify(legacy));const m=f.make({automaticLoginReceive:true,renderQr:async()=> 'data:image/png;base64,fixture'});m.recover({confirmed:true,mode:mode==='qr-master'?'qr':'saved',recoveryId:m.status().recoveryId});await tick();const j=f.run[0];if(mode==='stop')await m.stop();else{if(mode==='account')f.setAccount({generation:2});else if(mode==='budget')f.allow(false);else f.master(false);m.reconcile();await tick()}
  j.onReceiveState(freshRecoveryProof());if(mode==='qr-master')j.onLoginState({phase:'qr-confirmed'});await tick();assert.equal(j.signal.aborted,true);assert.deepEqual(f.saved(),legacy);assert.equal(f.run.length,1);assert.equal(m.status().productionConnected,false)
 }
})
test('explicit QR recovery stays protected across QR confirmation, then enters the same receiver without duplicate verify job',async t=>{
 const f=persistentReceive(t),legacy=historicalRefusal();writeFileSync(f.file,JSON.stringify(legacy));const m=f.make({automaticLoginReceive:true,renderQr:async()=> 'data:image/png;base64,fixture'});m.recover({confirmed:true,mode:'qr',recoveryId:m.status().recoveryId});await tick();const qr=f.run[0];assert.equal(qr.loginQr,true);qr.onLoginState({phase:'qr-waiting',url:'fixture'});await tick();assert.ok(m.status({includeQr:true}).qr);qr.onLoginState({phase:'qr-confirmed'});qr.exit('qr-confirmed',0);await tick();assert.equal(f.run.length,2);assert.equal(f.run[1].observeOfficialNotifications,true);assert.equal(m.transportStatus(receiveScope).dm,'blocked');assert.deepEqual(f.saved(),legacy);f.run[1].onReceiveState(freshRecoveryProof());assert.equal(f.saved().state,'verified');assert.equal(m.status().productionConnected,true)
})
test('recovery cannot grant receive when the durable commit fails',async t=>{
 const f=persistentReceive(t);writeFileSync(f.file,JSON.stringify(historicalRefusal()));const m=f.make({automaticLoginReceive:true});m.recover({confirmed:true,recoveryId:m.status().recoveryId});await tick();writeFileSync(f.file,'{broken');f.run[0].onReceiveState(freshRecoveryProof());await tick();assert.equal(m.status().productionConnected,false);assert.equal(m.status().autoReceiveError,'receive-preference-unavailable');assert.equal(m.transportStatus(receiveScope).dm,'blocked');assert.equal(readFileSync(f.file,'utf8'),'{broken');assert.equal(f.run.length,1)
})

test('platform refusal is account-owned across credential generations, isolated between accounts, and survives restart',async t=>{
 const f=persistentReceive(t),legacy=historicalRefusal();writeFileSync(f.file,JSON.stringify(legacy));let m=f.make({automaticLoginReceive:true});const oldId=m.status().recoveryId,oldSource=m.schedulerSource();
 f.setAccount({generation:2});const a2={...receiveScope,generation:2};assert.equal(m.transportStatus(a2).dm,'blocked');assert.notEqual(m.status().recoveryId,oldId);assert.equal(oldSource(a2),null);assert.throws(()=>m.recover({confirmed:true,recoveryId:oldId}),/变化/)
 // Another bound account is not held by the first account's refusal.
 f.setAccount({activeUid:'456',generation:3});const b3={...receiveScope,generation:3};assert.equal(m.transportStatus(b3).dm,'http');assert.equal(m.status().recoveryAvailable,false);assert.deepEqual(f.saved(),legacy)
 // A later independent refusal on B must not overwrite A's unresolved protection.
 const root=join(f.file,'..','character','456');mkdirSync(root,{recursive:true});writeFileSync(join(root,'.dafeiyu-receive-profile'),'test');m.maintain();await tick();assert.equal(f.run.length,1);f.run[0].onReceiveState({identity:'unverified',connection:'not-observed',stopReason:'platform-refused'});f.run[0].exit('platform-refused');await tick();assert.equal(f.saved().state,'restricted');assert.equal(f.saved().otherPlatformRestrictions[0].key,legacy.key);await m.shutdown()
 f.setAccount({activeUid:'123',generation:4});const a4={...receiveScope,generation:4};m=f.make({automaticLoginReceive:true});assert.equal(m.transportStatus(a4).dm,'blocked');m.maintain();await tick();assert.equal(f.run.length,1);m.recover({confirmed:true,recoveryId:m.status().recoveryId});await tick();f.run[1].onReceiveState(freshRecoveryProof());assert.equal(f.saved().state,'verified');assert.equal(f.saved().lastRestriction.key,legacy.key);assert.equal(f.saved().otherPlatformRestrictions[0].key,'character:456:3');assert.equal(m.transportStatus(a4).dm,'push');await m.shutdown()
 f.setAccount({activeUid:'456',generation:5});const next=f.make({automaticLoginReceive:true});assert.equal(next.transportStatus({...receiveScope,generation:5}).dm,'blocked');next.maintain();await tick();assert.equal(f.run.length,2)
})

test('single confirmed recovery without sufficient receive evidence times out and cannot auto retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=persistentReceive(t),legacy=historicalRefusal();writeFileSync(f.file,JSON.stringify(legacy));const m=f.make({automaticLoginReceive:true});m.recover({confirmed:true,recoveryId:m.status().recoveryId});await tick();const j=f.run[0];j.emit({kind:'managed-receive-started'});j.onReceiveState({...freshRecoveryProof(),officialObserverAttached:false});t.mock.timers.tick(30001);await tick();assert.equal(j.signal.aborted,true);assert.equal(m.status().recoveryFailed,true);assert.equal(m.status().reason,'receive-recovery-unverified');assert.deepEqual(f.saved(),legacy);m.maintain();await tick();assert.equal(f.run.length,1);assert.equal(m.transportStatus(receiveScope).dm,'blocked')
})

test('temporary shared budget pause reserves WebSocket recovery before routine HTTP; explicit stop is not recovery',async t=>{
 const f=persistentReceive(t);let blocked=false;const m=f.make({automaticLoginReceive:true,readBudget:{acquire(){},status:()=>({blocked,retryAt:blocked?1800000000000:0})}})
 m.maintain();await tick();const a=f.run[0];a.onReceiveState(freshRecoveryProof());assert.equal(m.transportStatus(receiveScope).dm,'push')
 blocked=true;f.allow(false);m.reconcile();await tick();assert.equal(a.signal.aborted,true);assert.equal(m.transportStatus(receiveScope).recoveryPending,true);assert.equal(m.schedulerSource()(receiveScope).dm.mode,'blocked')
 blocked=false;f.allow(true);assert.equal(m.transportStatus(receiveScope).dm,'blocked');m.maintain();await tick();assert.equal(f.run.length,2);const b=f.run[1];assert.equal(m.transportStatus(receiveScope).recoveryPending,true)
 b.onReceiveState({...freshRecoveryProof(),lastReceivedAt:null,receivedFrames:0});assert.equal(m.transportStatus(receiveScope).dm,'blocked')
 b.onReceiveState(freshRecoveryProof());assert.equal(m.transportStatus(receiveScope).dm,'push');assert.equal(m.transportStatus(receiveScope).recoveryPending,undefined);m.maintain();await tick();assert.equal(f.run.length,2)
 await m.stop();assert.equal(m.transportStatus(receiveScope).recoveryPending,undefined);m.maintain();await tick();assert.equal(f.run.length,2)
})

test('saved profile during temporary startup cooldown owns recovery until account cutover',async t=>{
 const f=persistentReceive(t);let blocked=true;f.allow(false);const m=f.make({automaticLoginReceive:true,readBudget:{acquire(){},status:()=>({blocked})}})
 assert.equal(m.transportStatus(receiveScope).recoveryPending,true);assert.equal(m.status().recoveryPending,true);m.maintain();await tick();assert.equal(f.run.length,0)
 blocked=false;f.allow(true);m.maintain();await tick();assert.equal(f.run.length,1);const old=m.schedulerSource();assert.equal(old(receiveScope).dm.mode,'blocked')
 f.setAccount({activeUid:'456',generation:2});m.reconcile();await tick();assert.equal(old(receiveScope),null);assert.equal(m.transportStatus({...receiveScope,generation:2}).dm,'http');assert.equal(m.status().recoveryPending,false)
})

// Real manager lifecycle with a deterministic clock and simulated browser exit.
const retryHour=60*60_000
const retryStart=1800000000000

test('production CDP timeout wakes once on a fresh same-account HTTP counter, then retries hourly on technical failure',async t=>{
 const f=persistentReceive(t);let at=retryStart;const m=f.make({automaticLoginReceive:true,now:()=>at});m.maintain();await tick()
 f.run[0].exit('browser-command-timeout');await tick();assert.equal(m.diagnostics().retryState,'waiting-http-evidence');assert.equal(m.diagnostics().retryAt,at+retryHour);assert.equal(m.transportStatus(receiveScope).dm,'http')
 assert.equal(m.noteHttpSuccess(receiveScope,at-1),false);assert.equal(m.noteHttpSuccess({...receiveScope,generation:2},at),false);assert.equal(m.noteHttpSuccess({...receiveScope,tag:'ffffffffffffffff'},at),false)
 at+=60000;assert.equal(m.noteHttpSuccess(receiveScope,at),true);m.status();await tick();assert.equal(f.run.length,1,'no launch from receipt or status')
 m.maintain();m.maintain();await tick();assert.equal(f.run.length,2);assert.equal(m.transportStatus(receiveScope).recoveryPending,true)
 f.run[1].exit('browser-command-timeout');await tick();assert.equal(m.transportStatus(receiveScope).dm,'http');assert.equal(m.diagnostics().retryState,'hourly-wait');assert.equal(m.noteHttpSuccess(receiveScope,at),false)
 at+=retryHour-1;m.maintain();await tick();assert.equal(f.run.length,2)
 at++;m.maintain();m.maintain();await tick();assert.equal(f.run.length,3);assert.equal(m.transportStatus(receiveScope).dm,'http')
 f.run[2].onReceiveState(readyReceive());assert.equal(m.diagnostics().retryAt,undefined);assert.equal(m.transportStatus(receiveScope).dm,'push');at+=2*retryHour;m.maintain();await tick();assert.equal(f.run.length,3)
})

test('network failure and subsequent fresh counter re-arm recovery after an earlier technical failure without extending hourly deadline',async t=>{
 const f=persistentReceive(t);let at=retryStart;const m=f.make({automaticLoginReceive:true,now:()=>at});m.maintain();await tick();f.run[0].exit('browser-start-failed');await tick()
 const deadline=at+retryHour;at+=60000;assert.equal(m.noteHttpNetworkFailure(receiveScope,at),true);at+=60000;assert.equal(m.noteHttpNetworkFailure(receiveScope,at),true);assert.equal(m.diagnostics().retryAt,deadline)
 assert.equal(m.noteHttpSuccess(receiveScope,at-1),false);assert.equal(m.noteHttpSuccess(receiveScope,at),true);m.maintain();await tick();assert.equal(f.run.length,2)
 f.run[1].emit({kind:'managed-receive-started'});at+=30000;m.maintain();await tick();assert.equal(f.run[1].signal.aborted,true);assert.equal(m.transportStatus(receiveScope).dm,'http');assert.equal(m.diagnostics().retryState,'hourly-wait');assert.equal(m.status().reason,'receive-retry-unverified');assert.equal(m.diagnostics().retryAt,at+retryHour)
})

test('live socket loss gives official reconnect priority; host replaces only a stalled job after actual exit',async t=>{
 const f=persistentReceive(t);let at=retryStart;const m=f.make({automaticLoginReceive:true,now:()=>at});m.maintain();await tick();const first=f.run[0];first.onReceiveState(readyReceive())
 first.onReceiveState({identity:'verified',connection:'not-observed',generation:1});assert.equal(m.diagnostics().retryState,'waiting-http-evidence');at++;assert.equal(m.noteHttpSuccess(receiveScope,at),true)
 first.onReceiveState(readyReceive());m.maintain();await tick();assert.equal(f.run.length,1);assert.equal(m.diagnostics().retryAt,undefined)
 first.onReceiveState({identity:'verified',connection:'not-observed',generation:1});at++;assert.equal(m.noteHttpSuccess(receiveScope,at),true);f.delay(true);m.maintain();await tick();assert.equal(first.signal.aborted,true);m.maintain();await tick();assert.equal(f.run.length,1)
 first.exit('operator-stop',0);await tick();f.delay(false);m.maintain();await tick();assert.equal(f.run.length,2);assert.equal(m.transportStatus(receiveScope).recoveryPending,true)
})

test('hourly retry never overrides durable refusal, login invalidation, owner stop, or current account/read gates',async t=>{
 for(const reason of ['platform-refused','account-mismatch','login-required']){
  const f=persistentReceive(t);let at=retryStart;const m=f.make({automaticLoginReceive:true,now:()=>at});m.maintain();await tick();f.run[0].onReceiveState({identity:'unverified',connection:'not-observed',stopReason:reason,reloginRequired:reason==='login-required'});f.run[0].exit(reason);await tick();at+=2*retryHour;assert.equal(m.noteHttpSuccess(receiveScope,at),false);assert.equal(m.noteHttpNetworkFailure(receiveScope,at),false);m.maintain();await tick();assert.equal(f.run.length,1);assert.equal(m.diagnostics().retryAt,undefined);if(reason==='platform-refused')assert.equal(m.transportStatus(receiveScope).dm,'blocked')
 }
 const f=persistentReceive(t);let at=retryStart;const m=f.make({automaticLoginReceive:true,now:()=>at});m.maintain();await tick();f.run[0].exit('browser-command-timeout');await tick();at+=retryHour;f.allow(false);m.maintain();await tick();assert.equal(f.run.length,1);f.allow(true);m.maintain();await tick();assert.equal(f.run.length,2);f.run[1].exit('browser-command-timeout');await tick();await m.stop();at+=2*retryHour;m.maintain();await tick();assert.equal(f.run.length,2)
})

test('successful network-priority retry releases only after fresh connection proof and normal handoff',async t=>{
 const f=persistentReceive(t);let at=retryStart;const m=f.make({automaticLoginReceive:true,now:()=>at});m.maintain();await tick();f.run[0].exit('browser-command-timeout');await tick();at++;assert.equal(m.noteHttpSuccess(receiveScope,at),true);m.maintain();await tick();assert.equal(f.run.length,2)
 const replacement=f.run[1];replacement.emit({kind:'managed-receive-started'});assert.equal(m.transportStatus(receiveScope).dm,'blocked');replacement.onReceiveState({identity:'verified',connection:'handshake-confirmed',generation:1,verifiedAt:at,officialObserverAttached:true,receivedFrames:0});assert.equal(m.transportStatus(receiveScope).dm,'blocked')
 replacement.onReceiveState({...readyReceive(),verifiedAt:at,receivedFrames:1,lastReceivedAt:at,officialObserverAttached:true});assert.equal(m.transportStatus(receiveScope).dm,'push');assert.equal(m.transportStatus(receiveScope).social,'push');assert.equal(m.diagnostics().retryAt,undefined);at+=retryHour;m.maintain();await tick();assert.equal(f.run.length,2)
})

test('scheduled fallback retry cannot follow another account or stale receipt',async t=>{
 const f=persistentReceive(t);let at=retryStart;const m=f.make({automaticLoginReceive:true,now:()=>at});m.maintain();await tick();f.run[0].exit('browser-command-timeout');await tick();f.setAccount({activeUid:'456',generation:2});at+=retryHour;assert.equal(m.noteHttpSuccess(receiveScope,at),false);assert.equal(m.diagnostics().retryAt,undefined);m.maintain();await tick();assert.equal(f.run.length,1)
})

test('production host owns incremental HTTP; managed receive suppresses page delta even before readiness',async t=>{
 const {opts,run}=setup(t);const m=createBrowserLoginManagement({...opts,readBudget:{acquire(){}},getAccountTag:()=>receiveScope.tag,hostOwnsDmDelta:true});t.after(()=>m.shutdown())
 m.login();await tick();await m.stop();m.startReceive();await tick();const job=run[1]
 assert.equal(job.onDmDelta,undefined);assert.equal(job.suppressBackgroundRead('dm-delta'),true)
 assert.equal(job.suppressBackgroundRead('dm-unread'),false)
 job.onReceiveState(readyReceive());assert.equal(job.suppressBackgroundRead('dm-delta'),true)
 await m.stop()
})
