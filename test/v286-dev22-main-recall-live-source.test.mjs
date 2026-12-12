import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {executeMainSessionPrivateRead} from '../lib/life-agent-read-runtime.mjs'
const A='a'.repeat(16),BV='BV1234567890',NOW=Date.parse('2026-11-18T12:00:00Z'),DAY=86400000,MARK='蓝色陶瓷杯'
function fixture(t,{general=false,fallback=false}={}){
 const dir=mkdtempSync(join(tmpdir(),'main-recall-source-')),tools=new Map();let clock=NOW,rows=[{id:'fact-1',text:'主人喜欢'+MARK,category:'stable_profile',source:'main-session-ai',importance:.9}],afterRead=()=>{},afterReceipt=()=>{},settlements=[]
 const config=()=>({mainSessionId:'main',mainSessionMemoryEnabled:true,mainSessionMemoryMaxItems:6,mainSessionMemoryMaxChars:1800,mainSessionMemoryHalfLifeDays:15})
 const logger={warn(){},info(){}}
 const g=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>A,getConfig:config,now:()=>clock,logger})
 const watch=(key,at=clock)=>g.recordEvents([{kind:'watch',key:'video-explore:'+key,bvid:BV,title:MARK,at,accountTag:A,experience:{source:'bili-life',metadata:true}}])
 if(general){rows=[];g.recordEvents([prepareGeneralExperience({memoryKind:'learning',eventId:'general-1',semanticSummary:'我学习了'+MARK+'的制作过程',importance:.7,at:NOW,accountTag:A})])}else watch('old')
 const generalRead=({query,kind,limit,maxChars,withReceipt})=>g.recall({query,domain:'main-session',role:'owner',kinds:['experience'],memoryKind:kind,maxItems:limit,maxChars,withReceipt})
 const r=createMemoryRetriever({getMemories:()=>rows,getSelfMemories:()=>[],getConfig:config,now:()=>clock,getEpisodes:(query,o)=>g.recall({query,...o}),getEpisodeCandidates:o=>g.semanticCandidates(o),groupVideoEpisodes:rows=>g.videoRecallGroups(rows),bindEpisodeRecall:rows=>g.bindEpisodeRecall(rows),getOwnerExperienceRecall:generalRead,logger})
 const agent={id:'main',sessionId:'main',session:{snapshotEvents:()=>[]},ctx:{on(){return ()=>{}},systemPrompt:{section(){return ()=>{}},context(){return ()=>{}}},tools:{register(s){tools.set(s.name,s);return ()=>{}}}}}
 const willingness={decide:async()=>({ok:true,candidateId:'private-read',proof:{}}),verify:()=>({ok:true}),receipt:(_proof,receipt)=>{settlements.push(receipt.status);afterReceipt();return {ok:true}}}
 const session=createLongTermMemory({dataDir:dir,dshHome:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:config,defineTool:s=>s,getRetriever:()=>fallback?null:r,captureRecallObservation:()=>({accountTag:A,epoch:1}),getSelfExperienceRecall:generalRead,getExperienceRecall:(query,limit,o)=>g.recall({query,maxItems:limit,maxChars:3000,...o}),bindEpisodeRecall:rows=>g.bindEpisodeRecall(rows),
  authorizePrivateRead:({tool,args,isCurrent,read})=>executeMainSessionPrivateRead({willingness,tool,args,isCurrent,claim:()=>true,request:'想回忆以前的事情',read:async args=>{const result=await read(args);afterRead();return result}}),logger})
 t.after(()=>{session.stop();g.close();rmSync(dir,{recursive:true,force:true})});session.start()
 return {call:(tool,args)=>tools.get(tool).execute(args),afterRead:fn=>{afterRead=fn},afterReceipt:fn=>{afterReceipt=fn},fade:()=>{clock+=1000*DAY},edit:()=>{rows=rows.map(m=>({...m,text:'主人现在喜欢玻璃杯'}))},watch,settlements}
}
const life='dafeiyu_life_recall',memory='dafeiyu_memory_recall'
function blocked(r){assert.equal(r.ok,false,JSON.stringify(r));assert.doesNotMatch(JSON.stringify(r),new RegExp(MARK))}
test('mounted ordinary long-term recall: original fact changes before private receipt; old text is not delivered',async t=>{
 const h=fixture(t);const good=await h.call(memory,{query:MARK});assert.equal(good.ok,true);assert.match(good.context,new RegExp(MARK));h.afterRead(h.edit);blocked(await h.call(memory,{query:MARK}));assert.equal(h.settlements.at(-1),'not-sent')
})
test('mounted exact BV recall: forgetting during original receipt settlement blocks delivery even with a new observation',async t=>{
 const h=fixture(t);const good=await h.call(life,{query:BV});assert.equal(good.ok,true);assert.match(good.memories,new RegExp(MARK));h.afterReceipt(()=>{h.fade();h.watch('replacement')});blocked(await h.call(life,{query:BV}))
})
test('mounted combined private experience recall: general experience retains original live receipt',async t=>{
 const h=fixture(t,{general:true});const good=await h.call(memory,{query:MARK});assert.equal(good.ok,true);assert.match(good.context,new RegExp(MARK));h.afterRead(h.fade);blocked(await h.call(memory,{query:MARK}))
})
test('mounted classified experience recall: final guard is applied to selected original private rows',async t=>{
 const h=fixture(t,{general:true});const args={query:MARK,memory_kind:'learning'};const good=await h.call(memory,args);assert.equal(good.ok,true);assert.match(good.context,new RegExp(MARK));h.afterRead(h.fade);blocked(await h.call(memory,args))
})
test('mounted fallback experience recall preserves real date and refuses stale source',async t=>{
 const h=fixture(t,{fallback:true});const good=await h.call(life,{query:BV});assert.equal(good.ok,true);assert.ok(good.experiences[0].day);h.afterRead(h.fade);blocked(await h.call(life,{query:BV}))
})
