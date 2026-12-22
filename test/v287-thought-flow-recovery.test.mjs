import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,existsSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {createInstantThoughtRecovery} from '../lib/instant-thought-recovery.mjs'
import {buildLifeTimeline} from '../lib/life-timeline.mjs'

function fixture(t){const dir=mkdtempSync(join(tmpdir(),'life-flow-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
test('restart checkpoint restores a single current thought only for exact verified identity, expires and deletes',t=>{
  const dataDir=fixture(t),path=join(dataDir,'instant-thought-recovery','current.json')
  let now=Date.now(),key='a'.repeat(64)
  const create=()=>createInstantThoughtRecovery({dataDir,getIdentity:()=>key,now:()=>now})
  const first={text:'想看看最近讨论的新角度',ref:'1'.repeat(16),at:now,phase:'experience'}
  assert.equal(create().save(first),true)
  assert.deepEqual(create().read(),{...first,recoveryIdentity:key})
  key=null;assert.equal(create().read(),null);assert.equal(existsSync(path),true)
  key='b'.repeat(64);assert.equal(create().read(),null);assert.equal(existsSync(path),false)
  assert.equal(create().save({...first,ref:'2'.repeat(16)}),true)
  now+=7*86400000;assert.equal(create().read(),null);assert.equal(existsSync(path),false)
  now=first.at;assert.equal(create().save(first),true)
  key=false;assert.equal(create().read(),null);assert.equal(existsSync(path),false)
  key='a'.repeat(64);assert.equal(create().save(first),true)
  assert.equal(create().remove(),true);assert.equal(existsSync(path),false)
})
test('late choice, delegation and receipt remain visible without private prose or changing the first 96 steps',t=>{
  const dataDir=fixture(t),now=Date.now(),tag='a'.repeat(16)
  const traces=createLifeDecisionTrace({dataDir,getAccountTag:()=>tag,now:()=>now})
  const run=traces.begin({mode:'active'})
  for(let i=0;i<96;i++)run.step('candidate-scan',{provided:i})
  const instantRef='1'.repeat(16),actionRef='2'.repeat(16)
  run.step('context-evidence',{kind:'instant-thought',code:'accepted',phase:'experience',instantRef,text:'禁止保存的私人正文'})
  run.step('model-choice',{action:'participate_discussion',code:'valid',thoughtLink:'instant',instantRef})
  run.step('action-result',{action:'participate_discussion',result:'discussion-choice-delegated',actionRef})
  run.finish({state:'finished'})
  const later=traces.begin({mode:'active',trigger:'comment-confirmed'})
  later.step('execution-result',{action:'participate_discussion',result:'verified',delivery:'platform-confirmed',actionRef})
  later.finish({state:'finished'})
  const rows=traces.list().runs,old=rows.find(x=>x.id===run.id),confirmation=rows.find(x=>x.id===later.id)
  assert.equal(old.steps.length,96)
  assert.equal(old.thoughtFlow.incomplete,false)
  assert.ok(old.thoughtFlow.events.some(x=>x.instantRef===instantRef&&x.phase==='experience'))
  assert.ok(old.thoughtFlow.events.some(x=>x.actionRef===actionRef&&x.result==='discussion-choice-delegated'))
  assert.ok(confirmation.thoughtFlow.events.some(x=>x.actionRef===actionRef&&x.delivery==='platform-confirmed'))
  assert.ok(!JSON.stringify(rows).includes('禁止保存的私人正文'))
})
test('public reply diary exposes exact comment coordinates, not inferred root',()=>{
  const now=Date.now(),row={bvid:'BV1B3UjzSEdZ',kind:'reply',rpid:'327812345408',root:'323696602097',snippet:'公开回复',time:new Date(now).toISOString()}
  const response=buildLifeTimeline({comments:[row],now})
  const serialized=JSON.stringify(response)
  assert.match(serialized,/"commentRpid":"327812345408"/)
  assert.match(serialized,/"commentRoot":"323696602097"/)
  assert.doesNotMatch(JSON.stringify(buildLifeTimeline({comments:[{...row,root:''}],now})),/"commentRoot":/)
})

test('replacement evidence survives trace compaction without private text',t=>{
 const traces=createLifeDecisionTrace({dataDir:fixture(t),getAccountTag:()=> 'a'.repeat(16),now:()=>Date.now()});
 const run=traces.begin({mode:'active'});for(let i=0;i<96;i++)run.step('candidate-scan',{provided:i});
 const previousInstantRef='1'.repeat(16),instantRef='2'.repeat(16);
 run.step('context-evidence',{kind:'instant-thought',code:'accepted',phase:'choice',instantRef,previousInstantRef,text:'private prose'});run.finish({state:'finished'});
 const row=traces.list().runs[0];assert.ok(row.thoughtFlow.events.some(e=>e.instantRef===instantRef&&e.previousInstantRef===previousInstantRef));assert.doesNotMatch(JSON.stringify(row),/private prose/);
});
