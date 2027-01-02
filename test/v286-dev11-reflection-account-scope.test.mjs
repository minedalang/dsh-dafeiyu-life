import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {preparePrivateLifeEvent} from '../lib/life-private-policy.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'

const A='a'.repeat(16),B='b'.repeat(16),T=Date.parse('2026-11-01T00:00:00Z')
const config=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryAutoBili:true,mainSessionReflectionAuto:true,mainSessionReflectionMinCandidates:2,mainSessionMemoryHalfLifeDays:30})
const evt=(tag,id,subject='owner')=>preparePrivateLifeEvent({source:subject==='owner'?'owner-dm':'friend-dm',role:subject==='owner'?'owner':'friend',uid:subject==='owner'?'123':subject,accountTag:tag,eventId:id,text:'最近聊起了一件值得思考的事情',semanticSummary:'对方提起'+id+'相关的学习经历，我认为可以留意不同的交流方式。',at:T})
const payload=prompt=>JSON.parse(prompt.match(/<candidate_data>\s*([\s\S]*?)\s*<\/candidate_data>/)[1])
const response=rows=>JSON.stringify({memories:[{candidate_ids:rows.map(r=>r.id),insight:'我发现认真了解不同的学习经历有助于理解对方',behavior:'以后我会耐心倾听对方描述的学习经历',kind:'experience',importance:.65,tags:[]}],note:'',mood_update:{mood:'neutral',intensity:0}})
async function fixture(run){
 const dataDir=mkdtempSync(join(tmpdir(),'dsh-reflection-account-'));let account=A,epoch=0,model=async p=>response(payload(p));const prompts=[]
 const getAccountTag=()=>account,getAccountEpoch=()=>epoch,logger={warn(){}}
 const gateway=createLifeMemoryGateway({dataDir,getConfig:config,getAccountTag,now:()=>T,logger})
 const reflection=createLifeReflection({dataDir,getConfig:config,getAccountTag,getAccountEpoch,memoryGateway:gateway,now:()=>T,logger,commitMemories:()=>{throw Error('private input must not reach public memory')},invokeModel:async p=>{prompts.push(payload(p));return model(p)}})
 const coordinator=createLifeMemoryCoordinator({dataDir,memoryGateway:gateway,lifeReflection:reflection,getAccountTag,getAccountEpoch,now:()=>T,logger})
 try{return await run({gateway,reflection,coordinator,prompts,account:v=>{account=v;epoch++},model:v=>model=v})}finally{coordinator.stop();gateway.close();rmSync(dataDir,{recursive:true,force:true})}
}
test('foreign account private and public candidates remain pending, then become available on original account',()=>fixture(async f=>{
 const a=evt(A,'甲组'),b=evt(B,'乙组'),w={kind:'watch',accountTag:B,key:'watch:foreign',bvid:'BV1234567890',title:'异账号公开经历',at:T}
 f.gateway.recordEvents([b,w,a]);f.reflection.addEvents([b,w,a]);
 assert.equal(f.gateway.reflectionEvidence([b.key],{visibility:'owner-private',subjectUid:'owner'}).length,0)
 assert.equal(f.gateway.reflectionSourceAccounts([a.key,b.key,w.key]).get(b.key),B)
 assert.equal(f.reflection.status().canAutoReflect,true);assert.deepEqual(f.reflection.opportunities().map(x=>x.count),[1],'only one local candidate is eligible')
 const r=await f.reflection.reflect({force:true});assert.equal(r.created,1);assert.equal(f.prompts.length,1);assert.equal(f.prompts[0].length,1);assert.match(f.prompts[0][0].text,/甲组/)
 let candidates=JSON.parse(readFileSync(f.reflection.file,'utf8')).candidates
 assert.equal(candidates.find(x=>x.key===b.key).status,'pending');assert.equal(candidates.find(x=>x.key===w.key).status,'pending')
 assert.equal(f.reflection.status().canAutoReflect,false)
 const deferred=await f.reflection.reflect({force:true});assert.equal(deferred.skipped,'account-scope-unavailable');assert.equal(f.prompts.length,1)
 f.account(B);assert.equal(f.gateway.privateInsights({query:'学习'}).length,0)
 const resumed=await f.reflection.reflect({force:true});assert.equal(resumed.created,1);assert.match(f.prompts[1][0].text,/乙组/)
 assert.equal(f.gateway.privateInsights({query:'学习'}).length,1)
 f.account('');assert.equal(f.gateway.privateInsights({query:'学习'}).length,0)
 f.account(A);assert.equal(f.gateway.privateInsights({query:'学习'}).length,1)
}))
test('private candidate pointer does not persist the admitted summary; same-account reflection uses live Gateway evidence',()=>fixture(async f=>{
 const a=evt(A,'银河学习');assert.equal((await f.coordinator.recordEvents([a])).ok,true)
 const candidates=JSON.parse(readFileSync(f.reflection.file,'utf8')).candidates
 assert.equal(candidates[0].text,'');assert.ok(!JSON.stringify(candidates).includes('银河学习'))
 assert.equal((await f.reflection.reflect({force:true})).created,1);assert.match(f.prompts[0][0].text,/银河学习/)
}))
test('mixed-account and legacy/tagged private insight evidence rejected, legacy row still separately usable',()=>fixture(async f=>{
 const a=evt(A,'甲组'),b=evt(B,'乙组'),legacy=evt('','旧组');f.gateway.recordEvents([a,b,legacy]);f.reflection.addEvents([legacy,a,b])
 const item={sourceKey:a.key,visibility:a.visibility,subjectUid:a.subjectUid,text:'我发现听取学习经历有助于理解对方'}
 assert.equal(f.gateway.recordPrivateInsights([{...item,evidenceKeys:[a.key,b.key]}]).added,0)
 assert.equal(f.gateway.recordPrivateInsights([{...item,evidenceKeys:[a.key,legacy.key]}]).added,0)
 assert.equal(f.gateway.recordPrivateInsights([{...item,sourceKey:b.key,evidenceKeys:[b.key]}]).added,0)
 assert.equal((await f.reflection.reflect({force:true})).created,1);assert.equal(f.prompts[0].length,1);assert.match(f.prompts[0][0].text,/旧组/)
 assert.equal((await f.reflection.reflect({force:true})).created,1);assert.equal(f.prompts[1].length,1);assert.match(f.prompts[1][0].text,/甲组/)
}))
test('account switch and switch back while reflecting rejects stale proposal, preserves pending candidate',()=>fixture(async f=>{
 const a=evt(A,'甲组');f.gateway.recordEvents([a]);f.reflection.addEvents([a]);f.model(async p=>{f.account(B);f.account(A);return response(payload(p))})
 const r=await f.reflection.reflect({force:true});assert.equal(r.ok,false);assert.equal(f.gateway.privateInsights({query:'学习'}).length,0)
 assert.equal(f.reflection.status().pending,1)
}))

test('unmatched public pointers stay pending without spending a retry or blocking valid evidence',()=>fixture(async f=>{
 const missing={kind:'watch',accountTag:A,key:'watch:unmatched',bvid:'BV1234567890',title:'尚未核实的来源',at:T}
 f.reflection.addEvents([missing])
 const before=readFileSync(f.reflection.file,'utf8')
 const result=await f.reflection.reflect({force:true})
 assert.equal(result.skipped,'account-scope-unavailable')
 assert.equal(readFileSync(f.reflection.file,'utf8'),before)
 assert.equal(f.reflection.status().forgotten,0)
 const own=evt(A,'可用')
 f.gateway.recordEvents([own])
 f.reflection.addEvents([own])
 assert.equal((await f.reflection.reflect({force:true})).created,1)
 assert.equal(f.prompts.length,1)
 assert.equal(f.reflection.status().pending,1)
 assert.equal(f.reflection.list('pending')[0].retryCount,0)
}))

test('a change after reflection preflight is neither a forgotten source nor a model failure',()=>fixture(async f=>{
 const own=evt(A,'候选来源')
 f.gateway.recordEvents([own])
 f.reflection.addEvents([own])
 const before=readFileSync(f.reflection.file,'utf8')
 const read=f.gateway.reflectionEvidence
 // Exercise the actual Gateway with a now unavailable reference.
 f.gateway.reflectionEvidence=(_,options)=>read(['removed-pointer'],options)
 const result=await f.reflection.reflect({force:true})
 assert.equal(result.skipped,'evidence-unavailable')
 assert.equal(result.modelCalled,false)
 assert.equal(f.prompts.length,0)
 assert.equal(readFileSync(f.reflection.file,'utf8'),before)
 f.gateway.reflectionEvidence=read
 assert.equal((await f.reflection.reflect({force:true})).created,1)
}))
