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
 const opts={profileRoot:root,getAccount:()=>account,canStart:()=>allowed,resolveBrowser:()=>'/browser',now:()=>123456,runBrowser:async o=>{
  run.push(o);if(!o.headless){mkdirSync(o.profile,{recursive:true});writeFileSync(join(o.profile,'.dafeiyu-receive-profile'),'test');o.emit({kind:'managed-login-window'})}else o.emit({kind:'managed-receive-started'})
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
