import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {createMemoryConsolidator} from '../lib/memory-consolidation.mjs'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {createLifeReflection,__test as reflection} from '../lib/life-reflection.mjs'
import {createBackup,validateBackup,restoreBackupFiles} from '../lib/data-backup.mjs'
import {createNaturalExpressionOpportunity} from '../lib/natural-expression-opportunity.mjs'
const dir=t=>{const p=mkdtempSync(join(tmpdir(),'dev91-'));t.after(()=>rmSync(p,{recursive:true,force:true}));return p}
const stamp=Date.parse('2026-12-15T12:00:00Z')
const rows=n=>Array.from({length:n},(_,i)=>({id:'chat-'+String(i).padStart(4,'0'),source:'main-session-ai',category:'event',importance:.6,
  createdAt:'2026-12-01T00:00:00Z',text:'Owner enjoys astronomy telescope observations and night sky photography during season '+i,tags:[]}))
const config=()=>({masterEnabled:true,mainSessionId:'owner',mainSessionMemoryEnabled:true,mainSessionMemoryConsolidationEnabled:true})
const response=(reviewed_ids,proposals=[])=>JSON.stringify({reviewed_ids,proposals})
test('one, two and zero freely reviewed; two can form a real traceable summary without a scheduled threshold',async t=>{
  const home=dir(t),store=createLongTermMemory({dataDir:home,getConfig:config,defineTool:x=>x})
  const source=rows(4)
  store.restoreBackup({version:3,memories:source,traces:[],deleted:[]})
  let calls=0
  const options={dataDir:home,getConfig:config,now:()=>stamp,getMemories:()=>store.activeMemories(),commit:x=>store.consolidate(x),
    invokeModel:async()=>{calls++;return calls===1?response(['m1']):calls===2?response(['m1','m2'],[{source_ids:['m1','m2'],text:'Owner enjoys telescope astronomy and night sky photography'}]):response([])}}
  const c=createMemoryConsolidator(options)
  assert.equal(c.opportunity().count,4);assert.equal(calls,0)
  const first=await c.opportunity().run(()=>true)
  assert.equal(first.reviewed,1);assert.equal(first.added,0);assert.match(first.receiptId,/^reflection-run:/)
  const second=await c.opportunity().run(()=>true)
  assert.equal(second.reviewed,2);assert.equal(second.added,1)
  const all=store.exportBackup().memory.memories,summary=all.find(m=>m.source==='memory-consolidation')
  assert.deepEqual(summary.evidenceKeys,source.slice(0,2).map(m=>m.id));assert.equal(all.length,5)
  assert.ok(source.slice(0,2).every(m=>all.find(x=>x.id===m.id)?.已被取代.by===summary.id))
  const reopened=createMemoryConsolidator(options)
  assert.equal(reopened.status().lastRun,stamp)
  const pass=await reopened.opportunity().run(()=>true)
  assert.equal(pass.reviewed,0);assert.equal(pass.skipped,'voluntary-pass');assert.equal(pass.receiptId,undefined)
  assert.equal(calls,3)
})
test('view rotation reaches beyond the old 300 source window; no model call is caused by counts',async t=>{
  const source=rows(330),seen=new Set()
  const c=createMemoryConsolidator({dataDir:dir(t),getMemories:()=>source,getConfig:config,commit:()=>assert.fail('pass cannot write'),
    invokeModel:async p=>{for(const s of p.split('\n'))if(s.startsWith('{"id":"m'))seen.add(JSON.parse(s).text);return response([])}})
  assert.equal(c.opportunity().count,330);assert.equal(seen.size,0)
  for(let i=0;i<7;i++)await c.opportunity().run(()=>true)
  assert.equal(seen.size,330)
})
test('invalid, duplicate, or unselected source IDs cannot commit; current scope must still be real',async t=>{
  let live=true,answer=response(['m1','m3']),calls=0,commits=0
  const c=createMemoryConsolidator({dataDir:dir(t),getMemories:()=>rows(2),getConfig:config,commit:()=>{commits++;return {ok:true}},
    invokeModel:async()=>{calls++;return typeof answer==='function'?answer():answer}})
  for(const value of [response(['m1','m3']),response(['m1','m1']),response(['m1'],[{source_ids:['m1','m2'],text:'invalid'}])]){
    answer=value;assert.equal((await c.run()).reason,'invalid-selection')
  }
  answer=()=>{live=false;return response(['m1','m2'],[{source_ids:['m1','m2'],text:'Owner enjoys telescope astronomy and night sky photography'}])}
  assert.equal((await c.opportunity().run(()=>live)).skipped,'scope-changed')
  assert.equal(commits,0);assert.equal(calls,4)
})
test('over 2500 old pointers remain accessible and survive verified backup restore',t=>{
  const home=dir(t),target=dir(t),cfg=config()
  const life=createLifeReflection({dataDir:home,getConfig:()=>cfg,now:()=>stamp,invokeModel:()=>assert.fail(),commitMemories:()=>assert.fail(),logger:{warn(){}}})
  // Seed old real-format pointers including a protected reflected link.
  const event=i=>({kind:'watch',key:'watch:fixture:'+i,bvid:'BV'+String(i).padStart(10,'0'),title:'公开观察',at:stamp})
  const old=Array.from({length:2500},(_,i)=>reflection.normalizeCandidate(event(i),stamp))
  old[1].status='reflected';old[1].memoryIds=['saved-reflection'];old[1].reviewedAt=new Date(stamp).toISOString()
  mkdirSync(dirname(life.file),{recursive:true});writeFileSync(life.file,JSON.stringify({version:1,candidates:old,runs:[],lastReflectionAt:0,lastError:''}))
  assert.equal(life.addEvents([event(2500)]).added,1)
  const actual=JSON.parse(readFileSync(life.file))
  assert.equal(actual.candidates.length,2501);assert.equal(actual.candidates[0].id,old[0].id)
  assert.equal(actual.candidates[0].status,'pending');assert.deepEqual(actual.candidates[1].memoryIds,['saved-reflection'])
  assert.equal(life.status().pending,2500)
  const bundle=createBackup({root:home,config:{},version:'2.8.8-dev.91'})
  validateBackup(bundle);restoreBackupFiles(target,bundle)
  assert.deepEqual(JSON.parse(readFileSync(join(target,'life-memory/candidates.json'))).candidates,actual.candidates)
})
test('explicit natural continuation ignores lottery but retains relation cooldown and explicit opt-out',t=>{
  let clock=stamp,chance=25,draws=0
  const c=createNaturalExpressionOpportunity({dataDir:dir(t),now:()=>clock,random:()=>{draws++;throw Error('must never sample')},
    getPolicy:()=>({naturalThoughtChancePercent:chance,naturalThoughtOwnerMinutes:2})})
  const input={account:'fixture-account',peer:'fixture-owner',stage:'owner',autonomousIntent:true}
  const first=c.prepare(input);assert.equal(first.ok,true);assert.equal(first.commit().ok,true)
  assert.equal(c.prepare(input).reason,'cooldown');clock+=120000;chance=0
  assert.equal(c.prepare(input).reason,'not-eligible');chance=25
  const again=c.prepare(input);assert.equal(again.ok,true);chance=0;assert.equal(again.commit().reason,'not-eligible')
  assert.equal(draws,0)
})
