import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'
import {browserReadKind,createBrowserReadAdmission} from '../lib/browser-read-admission.mjs'
import {createBrowserTrafficSummary} from '../tools/dev13-managed-browser-receive.mjs'

const flush=()=>new Promise(resolve=>setImmediate(resolve))
const dm='https://api.vc.bilibili.com/session_svr/v1/session_svr/single_unread?fixture=private'
const social='https://api.vc.bilibili.com/x/im/web/msgfeed/unread'
const ack='https://api.vc.bilibili.com/web_im/v1/web_im/ack_sessions'
const paused=(id,url=dm,method='GET')=>({requestId:'fetch-'+id,networkId:id,request:{url,method},resourceType:'XHR'})
function fixture(t,{schedule,body={code:0}}={}){
 const dir=mkdtempSync(join(tmpdir(),'browser-read-admission-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let active=true;const calls=[],failures=[]
 const budget=createBiliReadBudget({dataDir:dir,now:()=>1800000000000,schedule,logger:{warn(){}}})
 const call=async(method,params)=>{calls.push([method,params]);if(method==='Network.getResponseBody')return {body:JSON.stringify(body)};return {}}
 const gate=createBrowserReadAdmission({readBudget:budget,isCurrent:()=>active,call,onFailure:reason=>failures.push(reason)})
 t.after(()=>gate.close());return {budget,gate,calls,failures,call,change:()=>{active=false}}
}
test('known read endpoints reuse the existing budget keys, no arbitrary URL or write matching',()=>{
 assert.equal(browserReadKind(dm),'dm-unread');assert.equal(browserReadKind(social),'social-unread');assert.equal(browserReadKind(ack),'browser-ack-sessions')
 assert.equal(browserReadKind('https://api.vc.bilibili.com/svr_sync/v1/svr_sync/fetch_session_msgs'),'dm-messages')
 for(const url of [dm.replace('https:','http:'),dm.replace('api.vc.bilibili.com','example.test'),dm.replace('single_unread','single_unread_extra'),dm.replace('api.vc.bilibili.com','api.vc.bilibili.com:9000'), 'https://api.vc.bilibili.com/web_im/v1/web_im/send_msg'])assert.equal(browserReadKind(url),null)
})
test('browser dispatch consumes the same durable dm-unread token as original HTTP; later duplicate is locally deferred',async t=>{
 const f=fixture(t);assert.equal(f.gate.handle(paused('first')),true);await flush();assert.equal(f.budget.status().minuteUsed,1);assert.equal(f.calls[0][0],'Fetch.continueRequest')
 f.gate.event('Network.responseReceived',{requestId:'first',response:{status:200}});f.gate.event('Network.loadingFinished',{requestId:'first'});await flush()
 assert.throws(()=>f.budget.acquire('dm-unread'),{name:'BiliReadDeferredError'})
 f.gate.handle(paused('second'));await flush();assert.equal(f.calls.at(-1)[0],'Fetch.failRequest');assert.equal(f.budget.status().minuteUsed,1);assert.equal(f.gate.status().deferred,1)
 assert.equal(f.gate.handle(paused('write',dm,'POST')),false);assert.deepEqual(f.failures,[])
})
test('budget deferral from existing HTTP blocks browser dispatch; cancelled account while queued consumes no token',async t=>{
 let proceed;const f=fixture(t,{schedule:(_kind,task)=>new Promise(resolve=>{proceed=()=>resolve(task())})})
 f.gate.handle(paused('queued'));await flush();f.change();proceed();await flush();assert.equal(f.budget.status().minuteUsed,0);assert.equal(f.calls[0][0],'Fetch.failRequest')
})
test('HTTP restriction and business -509 from a real observed response enter the original shared cooldown',async t=>{
 const f=fixture(t,{body:{code:-509,data:{private:'DO_NOT_LOG'}}});f.gate.handle(paused('social',social));await flush();f.gate.event('Network.responseReceived',{requestId:'social',response:{status:200}});f.gate.event('Network.loadingFinished',{requestId:'social'});await flush();assert.equal(f.budget.status().blocked,true);assert.equal(f.budget.status().lastRateLimitKind,'social-unread')
 assert.doesNotMatch(JSON.stringify(f.gate.status()),/DO_NOT_LOG/)
 const g=fixture(t);g.gate.handle(paused('ack',ack));await flush();g.gate.event('Network.responseReceived',{requestId:'ack',response:{status:429}});assert.equal(g.budget.status().blocked,true);g.gate.event('Network.loadingFailed',{requestId:'ack'});await flush();assert.equal(g.gate.status().inFlight,0)
})
test('the managed traffic layer installs a single merged Fetch controller and does not intercept WebSocket traffic',async t=>{
 const f=fixture(t);const traffic=createBrowserTrafficSummary({lightweight:true,call:f.call,readAdmission:f.gate});await traffic.enable();const patterns=f.calls[0][1].patterns;assert.ok(patterns.some(p=>p.urlPattern?.includes('single_unread')));assert.ok(patterns.some(p=>p.resourceType==='Image'));assert.ok(!patterns.some(p=>p.urlPattern?.includes('send_msg')||p.resourceType==='WebSocket'));traffic.event('Fetch.requestPaused',paused('dm'));await flush();assert.equal(f.calls.at(-1)[0],'Fetch.continueRequest');traffic.close();assert.equal(f.gate.status().inFlight,0)
})


test('receiver and budget share one CDP body read; real restriction is persisted before receiver stop',async t=>{
 const f=fixture(t,{body:{code:-509}});f.gate.handle(paused('dm'));await flush();f.gate.event('Network.responseReceived',{requestId:'dm',response:{status:200}});f.gate.event('Network.loadingFinished',{requestId:'dm'});const body=await f.gate.readBody('dm');assert.equal(JSON.parse(body.body).code,-509);assert.equal(f.calls.filter(([m])=>m==='Network.getResponseBody').length,1);assert.equal(f.budget.status().blocked,true);assert.deepEqual(f.failures,['platform-refused']);assert.equal(f.gate.status().inFlight,0)
})

test('normal resource queue deferral is not a platform refusal or a request attempt',async t=>{
 const f=fixture(t,{schedule:async()=>{throw Object.assign(Error('life-resource-wait-timeout'),{name:'LifeResourceAdmissionError',workNotStarted:true})}});f.gate.handle(paused('dm'));await flush();assert.equal(f.calls[0][0],'Fetch.failRequest');assert.equal(f.budget.status().minuteUsed,0);assert.equal(f.gate.status().deferred,1);assert.deepEqual(f.failures,[])
})
