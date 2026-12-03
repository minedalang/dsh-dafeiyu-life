import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLongTermMemory,__test as memory,DEFAULT_MEMORY_POLICY} from '../lib/long-term-memory.mjs'

const blank=()=>({policy:{...DEFAULT_MEMORY_POLICY},memories:[],traces:[],deleted:[]})
const open=dir=>createLongTermMemory({dataDir:dir,getConfig:()=>({mainSessionId:'owner',mainSessionMemoryEnabled:true}),defineTool:x=>x})
const at=Date.UTC(2026,0,1)

test('explicit identity category is independent of importance and retains its existing recall lifecycle',()=>{
 const data=blank()
 const fact=memory.addClassifiedMemoryToStore(data,{text:'主人明确自述长期偏好无糖气泡水',category:'stable_profile',importance:.2,at})
 const event=memory.addClassifiedMemoryToStore(data,{text:'和主人完成难忘的天文观测',category:'event',importance:1,at})
 assert.equal(fact.ok,true);assert.equal(event.ok,true)
 assert.deepEqual(data.memories.map(m=>[m.category,m.importance]),[['stable_profile',.2],['event',1]])
 const later=at+120*86400000
 assert.equal(memory.recall(data,'主人明确自述长期偏好无糖气泡水',later).scored.find(x=>x.m.id===fact.id).A,1)
 assert.ok(memory.recall(data,'和主人完成难忘的天文观测',later).scored.find(x=>x.m.id===event.id).A<1)
})

test('untyped legacy writers keep their original category behavior pending explicit semantic protocol approval',()=>{
 const data=blank()
 for(const [text,importance,category] of [['旧接口测试稳定资料',.95,'stable_profile'],['旧接口测试普通事件',.94,'event']]){
  const r=memory.addMemoryToStore(data,{text,importance});assert.equal(r.ok,true)
  assert.equal(data.memories.find(m=>m.id===r.id).category,category)
 }
})

test('actual identity consolidation cannot turn high importance into a new resident fact; source evidence survives reload',()=>{
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-dev3-category-'))
 try{
  const store=open(dir)
  const rows=['冬天','夏天','秋天'].map((s,i)=>({id:'source-'+i,source:'main-session-ai',category:'event',importance:.6,text:`${s}与主人交流天文观测心得`,createdAt:new Date(at+i*86400000).toISOString(),tags:[]}))
  const prior={id:'stable-legacy',category:'stable_profile',importance:.99,source:'owner-manual',text:'主人自述长期喜欢无糖茶',createdAt:new Date(at).toISOString()}
  store.restoreBackup({version:3,memories:[prior,...rows],traces:[],deleted:[]})
  const before=store.exportBackup().memory.memories.find(m=>m.id===prior.id)
  const r=store.consolidate({sourceIds:rows.map(x=>x.id),sourceSnapshots:rows.map(({id,text,importance})=>({id,text,importance})),text:'数次交流留下了天文观测的共同认识',importance:1})
  assert.equal(r.ok,true)
  const reloaded=open(dir).exportBackup().memory.memories
  const summary=reloaded.find(m=>m.id===r.id)
  assert.equal(summary.category,'event');assert.equal(summary.importance,1)
  assert.equal(summary.source,'memory-consolidation');assert.deepEqual(summary.evidenceKeys,rows.map(x=>x.id))
  assert.ok(rows.every(x=>reloaded.find(m=>m.id===x.id).已被取代.by===r.id))
  assert.deepEqual(reloaded.find(m=>m.id===prior.id),before)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('existing reflected insight stays event, not a stable fact or public permission derived from importance',()=>{
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-dev3-reflection-'))
 try{
  const store=open(dir),r=store.addReflectedMemories([{text:'从真实经历中逐渐认识到好奇心的重要性',kind:'experience',importance:1,candidateIds:['real-source'],sourceKey:'reflection-fixture'}])
  assert.equal(r.added,1)
  const row=store.exportBackup().memory.memories.find(x=>x.id===r.rows[0].id)
  assert.equal(row.category,'event');assert.equal(row.memoryKind,'experience');assert.equal(row.source,'life-reflection')
  assert.deepEqual(row.evidenceKeys,['real-source']);assert.equal(row.importance,.88)
  assert.equal(row.publicApproved,undefined)
  const old=readFileSync(join(store.storeDir,'dafeiyu.json'),'utf8')
  open(dir).exportBackup();assert.equal(readFileSync(join(store.storeDir,'dafeiyu.json'),'utf8'),old)
 }finally{rmSync(dir,{recursive:true,force:true})}
})
