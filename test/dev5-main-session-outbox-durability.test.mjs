import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator,eventBatchId} from '../lib/life-memory-coordinator.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {mainSessionSourceIdentity,mainSessionExperienceEventId,prepareGeneralExperience,mainSessionSettlementFingerprint} from '../lib/life-general-experience.mjs'

const A='a'.repeat(16),B='b'.repeat(16),T=1800000000000
const semanticSummary='我与主人讨论了星空观测方法',sessionId='s',messageId='1'
const input={memoryKind:'learning',eventId:mainSessionExperienceEventId(sessionId,messageId,'learning',semanticSummary),mainSessionSource:{sessionId,messageId},sourceText:'原始观察',semanticSummary,importance:.6}
const fixture=(t,{tag=A,blocked=true}={})=>{
 const d=fs.mkdtempSync(join(tmpdir(),'dsh-session-confirm-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}))
 let epoch=1,writes=0
 const deps={dataDir:d,getConfig:()=>({mainSessionMemoryEnabled:true}),getAccountTag:()=>tag,getAccountEpoch:()=>epoch,now:()=>T,logger:{warn(){}}}
 const gateway=createLifeMemoryGateway(deps);t.after(()=>gateway.close())
 const reflection=createLifeReflection({...deps,memoryGateway:gateway,invokeModel:async()=>assert.fail('no reflection model'),commitMemories:()=>assert.fail('no long term write')})
 const create=()=>createLifeMemoryCoordinator({...deps,memoryGateway:{...gateway,recordEvents:(...args)=>{writes++;if(blocked)throw Error('fixture sink unavailable');return gateway.recordEvents(...args)}},lifeReflection:reflection})
 const c=create(),event=prepareGeneralExperience({...input,accountTag:tag,at:T})
 const args={accountTag:tag,sourceIdentities:[mainSessionSourceIdentity(tag,sessionId,messageId)]}
 return {c,create,event,args,writes:()=>writes,scope:v=>{tag=v;epoch++},unblock:()=>blocked=false,discover:()=>[{sourceIdentity:args.sourceIdentities[0],fingerprint:mainSessionSettlementFingerprint(event)}]}
}
// Real file-descriptor faults; no successful write or receipt is mocked.
function fault(t,match){
 const open=fs.openSync,sync=fs.fsyncSync,close=fs.closeSync,rename=fs.renameSync
 const paths=new Map();let active=false,lastRename='',failures=0,replacements=0
 fs.openSync=function(path,...args){const fd=open.call(this,path,...args);paths.set(fd,String(path));return fd}
 fs.closeSync=function(fd){paths.delete(fd);return close.call(this,fd)}
 fs.renameSync=function(a,b){const r=rename.call(this,a,b);lastRename=String(b);replacements++;return r}
 fs.fsyncSync=function(fd){if(active&&match(paths.get(fd),lastRename)){failures++;throw Object.assign(Error('fixture flush failure'),{code:'EIO'})}return sync.call(this,fd)}
 syncBuiltinESMExports()
 t.after(()=>{fs.openSync=open;fs.fsyncSync=sync;fs.closeSync=close;fs.renameSync=rename;syncBuiltinESMExports()})
 return {enable:()=>active=true,disable:()=>active=false,count:()=>failures,replacements:()=>replacements}
}
test('pending Session proof and retry cannot bypass a file flush failure; good readback does not rewrite the body',async t=>{
 const f=fixture(t),{c,event,args}=f
 assert.equal((await c.recordExperience(input)).experienceReceipt.queued,true)
 const raw=fs.readFileSync(c.file),prior=f.writes(),io=fault(t,p=>p===c.file)
 io.enable()
 assert.equal(await c.inspectExperienceReceipt(event),null)
 await assert.rejects(c.discoverPendingMainSessionSettlementReceipts(args),/回执待核验/)
 await assert.rejects(c.recordExperience(input),/持久性待核验/)
 assert.equal(f.writes(),prior);assert.equal(io.count(),3)
 io.disable()
 assert.equal((await c.inspectExperienceReceipt(event)).queued,true)
 assert.deepEqual(await c.discoverPendingMainSessionSettlementReceipts(args),f.discover())
 assert.equal(io.replacements(),0);assert.deepEqual(fs.readFileSync(c.file),raw)
 f.unblock();assert.equal((await c.flush()).ok,true)
 assert.equal((await c.inspectExperienceReceipt(event)).episode.sameSummary,true)
 assert.equal(c.status().completed,1)
})
test('a real post-rename directory failure remains unknown across coordinator reopen until reconfirmed',{skip:process.platform==='win32'},async t=>{
 const f=fixture(t),{c,event,args}=f
 const io=fault(t,(p,last)=>p===dirname(c.file)&&last===c.file)
 io.enable();await assert.rejects(c.recordExperience(input),/fixture flush failure/)
 assert.equal(c.status().pending,1);assert.equal(f.writes(),0)
 const reopened=f.create()
 assert.equal(await reopened.inspectExperienceReceipt(event),null)
 await assert.rejects(reopened.discoverPendingMainSessionSettlementReceipts(args),/回执待核验/)
 await assert.rejects(reopened.recordExperience(input),/持久性待核验/)
 assert.equal(f.writes(),0)
 io.disable()
 assert.deepEqual(await reopened.discoverPendingMainSessionSettlementReceipts(args),f.discover())
 f.unblock();assert.equal((await reopened.flush()).ok,true)
 assert.equal(f.writes(),1);assert.equal(reopened.status().completed,1)
 assert.equal((await reopened.inspectExperienceReceipt(event)).episode.sameSummary,true)
})
test('completed duplicate does not grant admission while its original outbox cannot be confirmed',async t=>{
 const f=fixture(t,{blocked:false}),{c,event}=f
 assert.equal((await c.recordExperience(input)).admitted,true)
 const prior=f.writes(),raw=fs.readFileSync(c.file),io=fault(t,p=>p===c.file)
 io.enable();await assert.rejects(c.recordExperience(input),/持久性待核验/)
 assert.equal(f.writes(),prior);assert.equal(io.count(),1)
 io.disable()
 const duplicate=await c.recordExperience(input);assert.equal(duplicate.duplicate,true);assert.equal(duplicate.admitted,true);assert.equal(duplicate.experienceReceipt.episode.sameSummary,true)
 assert.equal(io.replacements(),0);assert.deepEqual(fs.readFileSync(c.file),raw)
 // Independent authoritative episode confirmation does not need a queue readback.
 assert.equal((await c.inspectExperienceReceipt(event)).episode.sameSummary,true)
})
test('discovery and exact receipt do not cross an A-B-A generation; local scope remains explicit',async t=>{
 const f=fixture(t,{tag:''}),{c,event,args}=f
 assert.equal((await c.recordExperience(input)).experienceReceipt.queued,true)
 const pending=c.discoverPendingMainSessionSettlementReceipts(args),exact=c.inspectExperienceReceipt(event)
 f.scope(B);f.scope('')
 assert.deepEqual(await pending,[]);assert.equal(await exact,null)
 assert.deepEqual(await c.discoverPendingMainSessionSettlementReceipts({...args,accountTag:A}),[])
 assert.deepEqual(await c.discoverPendingMainSessionSettlementReceipts(args),f.discover())
})
test('source discovery rejects wrong batch, account, reflecting or multi-event rows even with an identical event',async t=>{
 const f=fixture(t),{c,event,args}=f
 await c.recordExperience(input)
 const original=JSON.parse(fs.readFileSync(c.file,'utf8')),row=original.pending[0]
 for(const change of [{id:'0'.repeat(32)},{accountTag:B},{reflect:true},{events:[event,event]}]){
   fs.writeFileSync(c.file,JSON.stringify({...original,pending:[{...row,...change}]}))
   assert.deepEqual(await c.discoverPendingMainSessionSettlementReceipts(args),[])
   assert.equal((await c.inspectExperienceReceipt(event)).queued,false)
 }
 fs.writeFileSync(c.file,JSON.stringify(original))
 assert.deepEqual(await c.discoverPendingMainSessionSettlementReceipts(args),f.discover())
})

test('private batch proof survives coordinator recreation, confirms pending and completed without writing again',async t=>{
 const f=fixture(t),event={kind:'private-social',key:'private:friend-dm:'+'a'.repeat(20),source:'friend-dm',visibility:'friend-private',subjectUid:'123',accountTag:A,sensitivity:'low',privacyReviewed:true,text:'对方在本次交流中提到了关于绘画的个人兴趣。',at:T}
 const request={accountTag:A,id:eventBatchId([event],true),isCurrent:()=>true}
 assert.equal(await f.c.confirmPrivateBatch(request),false)
 assert.equal((await f.c.recordEvents([event])).admitted,true)
 const c=f.create(),before=f.writes()
 assert.equal(await c.confirmPrivateBatch(request),true)
 assert.equal(f.writes(),before)
 f.unblock();await c.flush();assert.equal(await f.create().confirmPrivateBatch(request),true)
 assert.equal(await c.confirmPrivateBatch({...request,id:'b'.repeat(32)}),false)
 f.scope(B);assert.equal(await c.confirmPrivateBatch(request),false)
})
