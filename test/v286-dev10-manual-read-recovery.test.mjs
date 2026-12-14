import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'
import {createNetworkPollBackoff} from '../lib/network-poll-backoff.mjs'
import {systemHealthSnapshot} from '../lib/system-health-projection.mjs'
const M=60_000,T=1_800_000_000_000
const fixture=fn=>{const dir=mkdtempSync(join(tmpdir(),'dsh-manual-recovery-'));let t=T
 try{return fn({dir,make:()=>createBiliReadBudget({dataDir:dir,now:()=>t,logger:{warn(){}}}),clock:ms=>{t+=ms},now:()=>t})}finally{rmSync(dir,{recursive:true,force:true})}}
test('manual early end preserves active cooldown, history, quotas, base spacing and separate channel protection',()=>fixture(({dir,make,clock,now})=>{
 const b=make(),lane=createNetworkPollBackoff({dataDir:dir,getAccountTag:()=> 'a'.repeat(16),now})
 b.acquire('dm-list');b.noteError(Error('code=-509'),'dm-list');lane.settle('dm',Error('code=-509'))
 const initial=b.status();assert.equal(initial.manualRecovery.available,false)
 assert.equal(b.clearPostLimitRecovery({expected:initial.manualRecovery.expected}).ok,false)
 clock(5*M);b.acquire('dm-unread');b.acquire('mcp:bili_received_replies')
 const before=b.status();assert.equal(before.manualRecovery.available,true);assert.equal(before.dmListRateLevel,1)
 const oldLane=lane.status();assert.equal(make().clearPostLimitRecovery({expected:before.manualRecovery.expected}).ok,true)
 const after=b.status();assert.equal(after.dmListRateLevel,0);assert.equal(after.socialSafeUntil,0)
 assert.equal(after.backoffCount,before.backoffCount);assert.equal(after.lastDmRateLimitAt,before.lastDmRateLimitAt)
 assert.deepEqual(after.rateLimitEvents,before.rateLimitEvents);assert.deepEqual(after.history24h,before.history24h)
 assert.deepEqual(after.byKind,before.byKind);assert.equal(after.minuteUsed,before.minuteUsed);assert.equal(after.hourUsed,before.hourUsed)
 assert.deepEqual(lane.status(),oldLane);assert.equal(after.dmUnreadNextAt,now()+5*M)
 assert.throws(()=>b.acquire('dm-unread'),/dm-unread-interval/)
 assert.equal(b.clearPostLimitRecovery({expected:before.manualRecovery.expected}).ok,false)
 b.noteError(Error('code=-509'),'dm-list');assert.equal(make().status().dmListRateLevel,1)
 assert.equal(make().status().manualRecovery.available,false)
}))
test('stale confirmation cannot erase a newly recorded restriction even after cooldown',()=>fixture(({make,clock})=>{
 const b=make();b.noteError(Error('code=-509'),'dm-list');clock(5*M);const expected=b.status().manualRecovery.expected
 make().noteError(Error('code=-509'),'dm-list');clock(10*M)
 assert.equal(b.clearPostLimitRecovery({expected}).ok,false);assert.equal(b.status().dmListRateLevel,2)
 assert.equal(b.clearPostLimitRecovery({}).ok,false)
}))
test('manual end of observation does not free exhausted request budget',()=>fixture(({make,clock})=>{
 const b=make();b.noteError(Error('code=-509'),'social-unread');clock(5*M)
 for(let i=0;i<30;i++)b.acquire('cover-metadata')
 const s=b.status();assert.equal(s.reason,'minute-budget');assert.equal(s.manualRecovery.available,true)
 assert.equal(b.clearPostLimitRecovery({expected:s.manualRecovery.expected}).ok,true)
 assert.equal(b.status().reason,'minute-budget');assert.throws(()=>b.acquire('cover-metadata'),/minute-budget/)
}))
test('network clear UI uses exact DNS timer rather than later adaptive floor',()=>{
 const s=systemHealthSnapshot({now:T,scheduler:{running:true,readBudget:{blocked:false,dmListRateLevel:2,dmUnreadNextAt:T+20*M},networkBackoff:{dm:{category:'network',nextAt:T+2*M,streak:1}}}})
 const dm=s.issues.find(i=>i.id==='network').channels[0];assert.equal(dm.canClear,true);assert.equal(dm.retryAt,T+20*M);assert.equal(dm.networkRetryAt,T+2*M)
})
test('new write route requires authenticated local intent, account scope, explicit confirmation and exact ledger state',()=>{
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8');const start=src.indexOf("path === '/api/bili-duty/read-protection/end-observation'");assert.ok(start>0)
 const route=src.slice(start,src.indexOf("path === '/api/bili-duty/runtime-net01-diagnostics'",start));assert.match(route,/explicitManagementIntent\(req\)/);assert.match(route,/remoteAddress/);assert.match(route,/body\?\.confirm!==true/);assert.match(route,/scope!==body.scope/);assert.match(route,/biliReadBudget.clearPostLimitRecovery\(\{expected:body.expected\}\)/)
 assert.doesNotMatch(route,/checkNow\(|\.acquire\(|\.noteSuccess\(/)
})
