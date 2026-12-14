import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'

function fixture(dir,quota=30){
 const tools=new Map(),listeners=new Map(),sections=new Map();let selected='main',text='主人明确表达了自己的偏好',limit=quota
 const agent={id:'main',session:{snapshotEvents:()=>[{type:'user/message',data:{message:{content:text}}}]},ctx:{on(n,f){listeners.set(n,f);return ()=>listeners.delete(n)},systemPrompt:{section(s){sections.set(s.name,s);return ()=>sections.delete(s.name)},context(){return ()=>{}}},tools:{register(s){tools.set(s.name,s);return ()=>tools.delete(s.name)}}}}
 const memory=createLongTermMemory({dataDir:dir,agents:{get:id=>id==='main'?agent:null},getConfig:()=>({mainSessionId:selected,mainSessionMemoryDailyQuota:limit}),defineTool:x=>x,logger:{warn(){}}})
 memory.start();return {memory,remember:tools.get('dafeiyu_remember'),sections,select:v=>{selected=v},quota:v=>{limit=v},message:v=>{text=v;listeners.get('agent/inbox/inserted')?.({message:{role:'user',content:v}})}}
}
const temp=()=>mkdtempSync(join(tmpdir(),'dafeiyu-dev5-'))
const key='主人.偏好.饮料'
const fact=(text,importance=.2,extra={})=>({text,memory_category:'stable_profile',importance,fact_key:key,...extra})
const row=(f,id)=>f.memory.exportBackup().memory.memories.find(m=>m.id===id)
const bytes=f=>readFileSync(join(f.memory.storeDir,'dafeiyu.json'),'utf8')

test('mounted tool uses explicit semantic category, safe omitted event and no additional model request',async()=>{
 const dir=temp();let f
 try{
  f=fixture(dir);assert.ok(f.remember.parameters.memory_category);assert.notEqual(f.remember.parameters.memory_category.required,true)
  const hint=f.sections.get('dafeiyu-memory-hint').text();assert.match(hint,/memory_category/);assert.doesNotMatch(hint,/0\.95/)
  const a=await f.remember.execute(fact('主人明确喜欢喝可乐'))
  const b=await f.remember.execute({text:'今天主人喝了可乐',memory_category:'event',importance:1})
  const c=await f.remember.execute({text:'今天想喝气泡水',importance:1})
  const d=await f.remember.execute({text:'另一次交流留下印象',memory_category:'',importance:1})
  assert.ok([a,b,c,d].every(x=>x.ok));assert.deepEqual([a,b,c,d].map(x=>row(f,x.id).category),['stable_profile','event','event','event'])
  assert.equal(row(f,a.id).importance,.2);assert.equal(row(f,b.id).importance,1)
  const manual=f.memory.addManual('手工未分类资料',1);assert.equal(row(f,manual.id).category,'event')
  const before=bytes(f)
  for(const args of [{text:'未知类别',memory_category:'unknown'},{text:'未知类别',memory_category:null},{text:'未经分类的事实更新',fact_key:key,importance:1},{text:'临时经历不能取代偏好',memory_category:'event',fact_key:key},{text:'临时经历不能取代偏好',memory_category:'event',supersedes:a.id},{text:'自主经历',memory_kind:'experience',memory_category:'stable_profile'}])assert.equal((await f.remember.execute(args)).ok,false,JSON.stringify(args))
  assert.equal(bytes(f),before)
  const self=await f.remember.execute({text:'我体验了一次阅读',memory_kind:'experience',memory_category:'event'});assert.equal(self.ok,true);assert.equal(row(f,self.id).visibility,'private-session');assert.equal(row(f,self.id).publicApproved,false)
  f.message('你还记得我喜欢什么吗？');assert.equal((await f.remember.execute(fact('主人喜欢喝红茶'))).ok,false)
  f.select('other');assert.equal((await f.remember.execute(fact('主人喜欢喝绿茶'))).ok,false)
 }finally{f?.memory.stop();rmSync(dir,{recursive:true,force:true})}
})

test('same fact key updates even if new text contains old text; exact duplicate reinforces, event cannot erase fact',async()=>{
 const dir=temp();let f
 try{
  f=fixture(dir,2)
  const a=await f.remember.execute(fact('主人明确表示喜欢无糖乌龙茶'))
  const event=await f.remember.execute({text:'主人明确表示喜欢无糖乌龙茶',memory_category:'event',importance:1});assert.notEqual(event.id,a.id)
  const b=await f.remember.execute(fact('主人明确表示喜欢无糖乌龙茶的说法已经不再适用，现在喜欢白茶',.1));assert.equal(b.ok,true);assert.deepEqual(b.replaced,[a.id]);assert.equal(row(f,a.id).已被取代.by,b.id);assert.equal(row(f,event.id).已被取代,undefined)
  const dup=await f.remember.execute(fact(row(f,b.id).text,.9));assert.equal(dup.duplicate,true);assert.equal(dup.id,b.id)
  const before=bytes(f);assert.equal((await f.remember.execute(fact('另一个事实',.5,{supersedes:'不存在的旧记忆'}))).ok,false);assert.equal(bytes(f),before)
  const c=await f.remember.execute({text:'主人现在明确喜欢红茶',memory_category:'stable_profile',supersedes:b.id,importance:.1});assert.equal(c.ok,true);assert.equal(row(f,c.id).事实键,key);assert.equal(row(f,b.id).已被取代.by,c.id)
  assert.equal(f.memory.activeMemories().length,2)
  f.memory.stop();f=fixture(dir);assert.equal(row(f,c.id).category,'stable_profile');assert.equal(row(f,a.id).已被取代.by,b.id)
 }finally{f?.memory.stop();rmSync(dir,{recursive:true,force:true})}
})

test('old queued categories survive restart; no new daily quota queue; stale or deleted candidates cannot replace newer facts',async()=>{
 const dir=temp();let f
 try{
  f=fixture(dir,1);const a=await f.remember.execute(fact('主人喜欢无糖乌龙茶'))
  const event=await f.remember.execute({text:'一次重要的天文观测',memory_category:'event',importance:1});assert.equal(event.ok,true);assert.equal(event.queued,undefined)
  const stable=await f.remember.execute({text:'主人长期使用中文文档',memory_category:'stable_profile',importance:.1});assert.equal(stable.ok,true);assert.equal(stable.queued,undefined)
  const pending=f.memory.exportBackup();assert.deepEqual(pending.memory.pendingCandidates,[])
  pending.memory.pendingCandidates.push({text:'旧队列的真实天文观测经历',category:'event',importance:1,queuedAt:1},{text:'旧队列中的稳定认识',category:'stable_profile',importance:.2,queuedAt:1})
  // Preserve a deletion receipt for an independent old candidate.
  const gone=f.memory.addManual('已经明确删除的旧候选资料');assert.equal(f.memory.remove(gone.id),true)
  pending.memory.deleted=f.memory.exportBackup().memory.deleted
  pending.memory.pendingCandidates.push({text:'已经明确删除的旧候选资料',category:'event',importance:.7,queuedAt:1})
  pending.memory.pendingCandidates.unshift({text:'旧候选原本属于稳定资料',importance:1,queuedAt:1},{text:'旧候选中的过期饮料偏好',importance:1,fact_key:key,queuedAt:1})
  f.memory.restoreBackup(pending);f.memory.stop();f=fixture(dir,10)
  assert.equal(f.memory.status().pendingCandidates,0)
  assert.equal(f.memory.list('天文观测')[0].category,'event');assert.equal(f.memory.list('中文文档')[0].category,'stable_profile');assert.equal(f.memory.list('旧候选原本')[0].category,'stable_profile')
  assert.equal(f.memory.list('过期饮料').length,0);assert.equal(f.memory.list('已经明确删除').length,0);assert.equal(f.memory.list('旧队列的真实天文')[0].category,'event');assert.equal(f.memory.list('旧队列中的稳定')[0].category,'stable_profile');assert.equal(row(f,a.id).已被取代,undefined)
 }finally{f?.memory.stop();rmSync(dir,{recursive:true,force:true})}
})

test('owner DM uses the same explicit classification and correction, exact quote, receipt replay and scope protection',async()=>{
 const dir=temp();let f
 try{
  f=fixture(dir);const a=await f.remember.execute(fact('主人喜欢无糖乌龙茶'))
  const input={sourceText:'我现在更喜欢喝白茶',proposal:{quote:'现在更喜欢喝白茶',memory_category:'stable_profile',fact_key:key,importance:.1},eventKey:'owner-dm:aaaaaaaaaaaaaaaa:event1',isCurrent:()=>true}
  const before=bytes(f);for(const bad of [{...input,isCurrent:()=>false},{...input,proposal:{...input.proposal,quote:'虚构事实内容'}},{...input,proposal:{...input.proposal,memory_category:'event'}},{...input,proposal:{...input.proposal,memory_category:undefined}},{...input,proposal:{...input.proposal,visibility:'public'}}])assert.equal(f.memory.rememberOwnerDmFact(bad).ok,false)
  assert.equal(bytes(f),before);assert.equal(f.memory.rememberOwnerDmFact(input).ok,true);assert.equal(f.memory.rememberOwnerDmFact(input).duplicate,true)
  const b=f.memory.list('白茶')[0];assert.equal(b.category,'stable_profile');assert.equal(b.importance,.1);assert.equal(row(f,a.id).已被取代.by,b.id);assert.equal(b.sourceKey,input.eventKey)
  const event={...input,eventKey:'owner-dm:aaaaaaaaaaaaaaaa:event2',sourceText:'今天喝了两杯可乐',proposal:{quote:'今天喝了两杯可乐',importance:1}};assert.equal(f.memory.rememberOwnerDmFact(event).ok,true);assert.equal(f.memory.list('两杯可乐')[0].category,'event')
  assert.equal(f.memory.rememberOwnerDmFact({...event,proposal:{...event.proposal,memory_category:'stable_profile'}}).ok,false)
 }finally{f?.memory.stop();rmSync(dir,{recursive:true,force:true})}
})
