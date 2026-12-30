import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,existsSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {createInstantThoughtRecovery,focusLineage} from '../lib/instant-thought-recovery.mjs'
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
test('new superseded text is readable by one verified scope for seven days, while a release is never archived',t=>{
  const dataDir=fixture(t),formed=Date.now()
  let now=formed,key='a'.repeat(64)
  const recovery=createInstantThoughtRecovery({dataDir,getIdentity:()=>key,now:()=>now})
  const row=(ref,text)=>({ref:ref.repeat(16),text,at:now,phase:'choice'})
  const old=row('1','这条来自升级之前');
  assert.ok(recovery.save(old))
  now+=1000
  const first=row('2','形成了第一个念头');assert.ok(recovery.save(first,{archivePrevious:true}))
  now+=1000
  const released=row('3','这是后来放下的想法');assert.ok(recovery.save(released,{archivePrevious:true}))
  assert.equal(recovery.readHistory(old.ref),null)
  assert.deepEqual(recovery.readHistory(first.ref),{text:first.text,at:first.at,expiresAt:first.at+7*86400000})
  assert.ok(recovery.remove());assert.equal(recovery.readHistory(released.ref),null)
  key=null;assert.equal(recovery.readHistory(first.ref),null)
  key='b'.repeat(64);assert.equal(recovery.readHistory(first.ref),null)
  key='a'.repeat(64);now=first.at+7*86400000-1;assert.ok(recovery.readHistory(first.ref))
  now+=1;assert.equal(recovery.readHistory(first.ref),null)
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
 run.step('context-evidence',{kind:'instant-thought',code:'accepted',phase:'choice',instantRef,previousInstantRef,semanticInstantRef:previousInstantRef,text:'private prose'});run.finish({state:'finished'});
 const row=traces.list().runs[0];assert.ok(row.thoughtFlow.events.some(e=>e.instantRef===instantRef&&e.previousInstantRef===previousInstantRef&&e.semanticInstantRef===previousInstantRef));assert.doesNotMatch(JSON.stringify(row),/private prose/);
});

test('committed retained lifecycle evidence survives the bounded tail without ledger identifiers or prose',t=>{
 const traces=createLifeDecisionTrace({dataDir:fixture(t),getAccountTag:()=> 'a'.repeat(16),now:()=>Date.now()});
 const run=traces.begin({mode:'active'});for(let i=0;i<96;i++)run.step('candidate-scan',{provided:i});
 const retainedRef='3'.repeat(16);
 for(const code of ['retained','revised','released'])run.step('context-evidence',{kind:'retained-thought-lifecycle',code,retainedRef,text:'private prose',id:'private ledger id'});
 run.finish({state:'finished'});const row=traces.list().runs[0];
 assert.deepEqual(row.thoughtFlow.events.filter(e=>e.retainedRef===retainedRef).map(e=>e.code),['retained','revised','released']);
 assert.doesNotMatch(JSON.stringify(row),/private prose|private ledger id/);
});

test('real planner accepts, restores across new Node processes, carries into model, then releases the checkpoint',async t=>{
 const {spawnSync}=await import('node:child_process')
 const dataDir=fixture(t),path=join(dataDir,'instant-thought-recovery','current.json')
 const now=Date.now(),scope='a'.repeat(16),identity='b'.repeat(64),text='想安静看看不同的作品'
 const program=`
 import assert from 'node:assert/strict'
 import {createAutonomousPlanner} from './lib/autonomous-planner.mjs'
 import {createLifeAgentEvents} from './lib/life-agent-events.mjs'
 import {buildLifeTimeline} from './lib/life-timeline.mjs'
 import {createLifeDecisionTrace} from './lib/life-decision-trace.mjs'
 import {createLifeOpportunities,retainedThoughtReference} from './lib/life-opportunities.mjs'
 const [dataDir,stage,stamp,scope,identity,text]=process.argv.slice(1),now=()=>Number(stamp)
 const ledger=createLifeOpportunities({stateDir:dataDir,getAccountTag:()=>scope,getThoughtScope:()=>scope,getCredential:()=>null,now})
 if(stage==='create')assert.ok(ledger.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:'以后想了解不同的作品'}],isCurrent:()=>true}).ok)
 let calls=0;const events=createLifeAgentEvents({stateDir:dataDir,getAccountTag:()=>scope,now});
 const traces=createLifeDecisionTrace({dataDir,getAccountTag:()=>scope,now});
 const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:12,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true}
 const planner=createAutonomousPlanner({dataDir,now,getConfig:()=>cfg,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>1,getInstantThoughtRecoveryScope:()=>identity,
 beginDecisionTrace:traces.begin,recordLifeDecision:events.recordDecision,
 getLifeVoice:()=> '同一角色',getRetainedThoughts:ledger.retainedThoughts,hasRetainedThoughts:ledger.hasRetainedThoughts,updateRetainedThoughts:ledger.updateThoughts,getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],
 reflectionStatus:()=>({canAutoReflect:false,pending:0}),executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false}),
 invokeModel:async p=>{calls++;assert.match(p,/current_thought/);if(stage==='fail')throw Error('request timeout')
 if(stage==='create')return JSON.stringify({action:'consider_inner_life',current_thought:text,current_thought_from:retainedThoughtReference(scope,ledger.retainedThoughts(scope)[0].id)})
 if(['carry','repeat','extend','follow'].includes(stage))assert.match(p,/明确由此生发的念头/)
 if(stage==='extend'){
   const from=planner.inspectInstantThought({includeReference:true}).ref
   assert.ok(p.includes(from))
   return JSON.stringify({action:'consider_inner_life',current_thought:'明暗变化能让同一幅画有不同感觉',current_thought_from:from})
 }
 if(stage==='follow'){
   assert.ok(p.includes('你当时明确接续的念头引用')&&p.includes(text))
   return JSON.stringify({action:'consider_inner_life'})
 }
 if(['carry','repeat','release'].includes(stage))assert.ok(p.includes(text));return JSON.stringify({action:'consider_inner_life',...(stage==='carry'?{}:{current_thought:stage==='release'?null:text})})}})
 const before=planner.inspectInstantThought({includeReference:true})
 if(stage==='inspect'||stage==='after-release'){console.log(JSON.stringify(before));process.exit(0)}
 const result=await planner.tick({force:true});
 const journal=events.status({includeDiaryRefs:true}).timeline;
 if(stage==='fail'){
   assert.equal(result.result,'model-or-execution-error')
   assert.equal(journal[0]?.action,'unavailable')
   assert.equal(journal[0]?.actionRef,undefined)
   console.log(JSON.stringify(result));process.exit(0)
 }
 const receipt=traces.list().runs[0]?.steps.find(e=>e.type==='execution-result'&&e.action==='consider_inner_life')
 assert.match(receipt?.actionRef??'',/^[a-f0-9]{16}$/)
 assert.equal(journal[0]?.actionRef,receipt.actionRef)
 assert.ok(buildLifeTimeline({lifeDecisions:journal,now:now()+1}).some(row=>row.type==='life-consider'&&row.label==='独处与思考'&&row.actionRef===receipt.actionRef))
 assert.equal(result.result,'inner-life-considered',JSON.stringify(result));assert.equal(calls,1);
 console.log(JSON.stringify(planner.inspectInstantThought({includeReference:true})))
 `
 const run=(stage,at=now,key=identity)=>{const r=spawnSync(process.execPath,['--input-type=module','-e',program,dataDir,stage,String(at),scope,key,text],{cwd:new URL('..',import.meta.url),encoding:'utf8'});assert.equal(r.status,0,r.stderr+'\n'+r.stdout);return JSON.parse(r.stdout.trim().split('\n').at(-1))}
 const created=run('create');assert.equal(created.state,'current');assert.equal(created.text,text);assert.equal(created.restartSaved,true);assert.ok(existsSync(path))
 const restored=run('inspect',now+60000);assert.equal(restored.receipt,'restored');assert.equal(restored.ref,created.ref);assert.equal(restored.at,created.at);assert.equal(restored.restartSaved,true)
 const carried=run('carry',now+360000);assert.equal(carried.ref,created.ref);assert.equal(carried.at,created.at);assert.equal(carried.receipt,'not-proposed-carried')
 const repeated=run('repeat',now+720000);assert.equal(repeated.ref,created.ref);assert.equal(repeated.at,created.at);assert.equal(repeated.restartSaved,true)
 const extended=run('extend',now+850000)
 assert.deepEqual(JSON.parse(readFileSync(path)).lineage,[created.ref])
 assert.match(JSON.parse(readFileSync(path)).originProof,/^[a-f0-9]{64}$/)
 assert.doesNotMatch(readFileSync(path,'utf8'),/以后想了解不同的作品/)
 assert.doesNotMatch(readFileSync(join(dataDir,'instant-thought-recovery','history-'+created.ref+'.json'),'utf8'),/originProof/)
 assert.equal(run('follow',now+970000).ref,extended.ref)
 assert.equal(run('release',now+1080000).state,'released');assert.equal(existsSync(path),false)
 assert.equal(run('after-release',now+1140000).state,'none')
 assert.equal(run('fail',now+1500000).action,'unavailable')
})

test('failed checkpoint removal cannot restore a released thought in the current process',async t=>{
 const {mkdirSync,renameSync}=await import('node:fs')
 const dataDir=fixture(t),path=join(dataDir,'instant-thought-recovery','current.json')
 const key='a'.repeat(64),at=Date.now(),recovery=createInstantThoughtRecovery({dataDir,getIdentity:()=>key,now:()=>at})
 assert.equal(recovery.save({text:'想看看树叶',at,ref:'1'.repeat(16),phase:'choice'}),true)
 // Simulate a temporarily unavailable path without chmod/root assumptions.
 renameSync(path,path+'.held');mkdirSync(path)
 assert.equal(recovery.remove(),false);assert.equal(recovery.clearPending(),true);assert.equal(recovery.read(),null)
 rmSync(path,{recursive:true});renameSync(path+'.held',path)
 assert.equal(recovery.read(),null);assert.equal(recovery.clearPending(),false);assert.equal(existsSync(path),false)
})

test('production recovery identity is stable for the verified native Session, and changes at account or mode cutover',async()=>{
 const {createHash}=await import('node:crypto')
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=host.indexOf('    getInstantThoughtRecoveryScope:()=>{'),end=host.indexOf('    isLocalOwnerMode:',start)
 assert.ok(start>=0&&end>start)
 const cfg={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',mainSessionId:'home'}
 let tag='a'.repeat(16),generation=1,target='native:home',integration={mode:'autonomous-life',revision:2},ready=true,blocked=false
 const adapter=new Function('refreshCfg','getSessionIntegration','cfg','platformReady','accountBinding','trustedLifeAccountTag','mainSessionBridge','createHash','return ({'+host.slice(start,end)+'})')(
  ()=>{},()=>integration,cfg,()=>ready,{generation:()=>generation,status:()=>({blocked})},()=>tag,{instantThoughtRecoveryTarget:()=>target},createHash)
 const identity=adapter.getInstantThoughtRecoveryScope
 const first=identity();assert.match(first,/^[a-f0-9]{64}$/);assert.equal(identity(),first)
 ready=false;assert.equal(identity(),null);ready=true;assert.equal(identity(),first)
 blocked=true;assert.equal(identity(),null);blocked=false
 target=null;assert.equal(identity(),null);target=false;assert.equal(identity(),false);target='native:home';assert.equal(identity(),first)
 generation++;assert.notEqual(identity(),first);generation--
 tag='b'.repeat(16);assert.notEqual(identity(),first);tag='a'.repeat(16)
 target='native:other';assert.notEqual(identity(),first);target='native:home'
 integration={mode:'autonomous-life',revision:3};assert.notEqual(identity(),first)
 integration={mode:'memory-foundation',revision:4};assert.equal(identity(),false)
 integration={mode:'unavailable',revision:-1};assert.equal(identity(),null)
 integration={mode:'autonomous-life',revision:2};cfg.autonomousPlannerEnabled=false;assert.equal(identity(),false)
})

test('bounded earlier focus restores only inside the exact checkpoint, expires separately, and is never copied into history',t=>{
 const dataDir=fixture(t),formed=Date.now();let now=formed,key='a'.repeat(64)
 const create=()=>createInstantThoughtRecovery({dataDir,getIdentity:()=>key,now:()=>now})
 const earlier={ref:'1'.repeat(16),text:'之前想了解声音',at:formed,phase:'choice'}
 assert.ok(create().save(earlier,{historyEligible:true}))
 now+=1000;const current={ref:'2'.repeat(16),text:'现在想弄懂振膜',at:now,phase:'choice',context:[earlier]}
 assert.ok(create().save(current,{archivePrevious:true}));assert.deepEqual(create().read().context,[earlier])
 const archived=JSON.parse(readFileSync(join(dataDir,'instant-thought-recovery','history-'+earlier.ref+'.json'),'utf8'));assert.equal(archived.context,undefined)
 key=null;assert.equal(create().read(),null);key='a'.repeat(64)
 now=formed+7*86400000;assert.equal(create().read().context,undefined);assert.ok(create().read().ref===current.ref)
 assert.ok(create().remove());assert.equal(create().read(),null)
 assert.equal(existsSync(join(dataDir,'instant-thought-recovery','current.json')),false)
})


test('committed retained origin survives compact trace without storing ledger IDs or thought prose',t=>{
 const traces=createLifeDecisionTrace({dataDir:fixture(t),getAccountTag:()=> 'a'.repeat(16),now:()=>Date.now()}),run=traces.begin({mode:'active'})
 for(let i=0;i<96;i++)run.step('candidate-scan',{provided:i})
 const instantRef='a'.repeat(16),retainedRef='b'.repeat(16)
 run.step('context-evidence',{kind:'instant-thought',code:'accepted',instantRef})
 run.step('context-evidence',{kind:'retained-thought-lifecycle',code:'retained',instantRef,retainedRef,text:'PRIVATE',id:'LEDGER_ID'})
 run.finish({state:'finished'})
 const events=traces.list().runs[0].thoughtFlow.events
 assert.ok(events.some(e=>e.kind==='retained-thought-lifecycle'&&e.instantRef===instantRef&&e.retainedRef===retainedRef))
 assert.doesNotMatch(JSON.stringify(events),/PRIVATE|LEDGER_ID/)
})

test('ending current attention keeps only previously authorized history within original retention, never recovers it as current',t=>{
 const dataDir=fixture(t),key='a'.repeat(64),stamp=Date.now()
 let now=stamp
 const recovery=createInstantThoughtRecovery({dataDir,getIdentity:()=>key,now:()=>now})
 const row={text:'随意的私人念头',ref:'4'.repeat(16),at:stamp,phase:'motivation'}
 assert.ok(recovery.save(row,{historyEligible:true}))
 assert.ok(recovery.archiveCurrent());assert.ok(recovery.remove())
 assert.equal(recovery.read(),null)
 assert.equal(recovery.readHistory(row.ref).text,row.text)
 now+=7*86400000
 assert.equal(recovery.readHistory(row.ref),null)
})

test('continuation checkpoint stores no private text, independently expires and clears across identity changes',t=>{
 const dataDir=fixture(t),p=join(dataDir,'instant-thought-recovery','continuation.json')
 let at=Date.now(),identity='a'.repeat(64)
 const create=()=>createInstantThoughtRecovery({dataDir,getIdentity:()=>identity,now:()=>at})
 const r=create()
 assert.ok(r.saveContinuation(identity,'experience'))
 assert.deepEqual(Object.keys(JSON.parse(readFileSync(p,'utf8'))).sort(),['at','identity','phase','version'])
 assert.ok(r.remove());assert.deepEqual(create().readContinuation(),{at,phase:'experience'})
 identity=null;assert.equal(create().readContinuation(),null);assert.ok(existsSync(p))
 identity='b'.repeat(64);assert.equal(create().readContinuation(),null);assert.ok(!existsSync(p))
 assert.ok(r.saveContinuation(identity,'solitude'))
 assert.ok(!r.settleContinuation('a'.repeat(64)));assert.ok(r.readContinuation())
 assert.ok(r.settleContinuation(identity));assert.equal(create().readContinuation(),null)
 assert.ok(r.saveContinuation(identity,'motivation'));at+=7*86400000
 assert.equal(create().readContinuation(),null);assert.ok(!existsSync(p))
 assert.ok(r.saveContinuation(identity,'motivation'));identity=false
 assert.equal(create().readContinuation(),null);assert.ok(!existsSync(p))
})

for(const lane of ['platform','local'])test('explicit think without a thought survives a new process, ordinary interval and rest: '+lane,async t=>{
 const {spawnSync}=await import('node:child_process')
 const dir=fixture(t),start=new Date(2026,11,11,12).getTime()
 const program=`
 import assert from 'node:assert/strict'
 import {createAutonomousPlanner} from './lib/autonomous-planner.mjs'
 import {createLifeOpportunities} from './lib/life-opportunities.mjs'
 const [dataDir,stage,stamp,lane]=process.argv.slice(1),scope='a'.repeat(16),identity='c'.repeat(64)
 let clock=Number(stamp),calls=0,yielding=false
 const now=()=>clock,local=lane==='local',cfg={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',homeRecommendationsEnabled:false,ownerSpontaneousChatEnabled:true,mainSessionId:'owner-session',autonomousPlannerDailyLimit:24,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 const ledger=createLifeOpportunities({stateDir:dataDir,getAccountTag:()=>scope,getThoughtScope:()=>scope,getCredential:()=>null,now})
 const traces=[]
 const noTool=()=>assert.fail('thinking/rest is not an action or platform read')
 const planner=createAutonomousPlanner({dataDir,now,getConfig:()=>cfg,getLifeAccountTag:()=>scope,getLifeAccountGeneration:()=>1,getInstantThoughtRecoveryScope:()=>identity,
 isLocalOwnerMode:()=>local,getLocalOwnerScope:()=>scope,isLocalOwnerSessionCurrent:s=>local&&s===scope,
 getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,mainAvailable:true,idleSourceKey:'fixture-idle'}),
 getRetainedThoughts:ledger.retainedThoughts,hasRetainedThoughts:ledger.hasRetainedThoughts,updateRetainedThoughts:ledger.updateThoughts,
 getLifeEvents:()=>[],getLifeEventStatus:()=>({}),getTodos:()=>[],executeRead:noTool,updateTodo:noTool,reflect:noTool,runOwnerChat:noTool,
 getLifeVoice:()=> '同一角色',shouldYieldContinuation:()=>yielding,beginDecisionTrace:()=>({id:'trace-test',step:(type,fields)=>traces.push({type,...fields}),finish:()=>{}}),
 invokeModel:noTool,invokeMotivation:async p=>{
  calls++
  if(stage==='create'){
   assert.doesNotMatch(p,/上次自主思考的接续/)
   clock+=30000
   if(calls===2)yielding=true
   return JSON.stringify({next:'think'})
  }
  if(stage==='rest')assert.match(p,/上次自主思考的接续/)
  else assert.doesNotMatch(p,/上次自主思考的接续/)
  return JSON.stringify({next:'rest',restReasonCode:'need-rest'})
 }})
 const result=await planner.tick()
 console.log(JSON.stringify({result,calls,lastAt:planner.status().lastAt,lifeRuns:planner.status().lifeRuns,traces}))
 `
 const run=(stage,stamp)=>{const r=spawnSync(process.execPath,['--input-type=module','-e',program,dir,stage,String(stamp),lane],{cwd:new URL('..',import.meta.url),encoding:'utf8'});assert.equal(r.status,0,r.stderr+'\n'+r.stdout);return JSON.parse(r.stdout.trim().split('\n').at(-1))}
 const first=run('create',start)
 assert.equal(first.result.result,'free-thinking-paused',JSON.stringify(first))
 assert.equal(first.calls,2);assert.equal(first.lifeRuns,2);assert.equal(first.lastAt,start+30000)
 const marker=join(dir,'instant-thought-recovery','continuation.json')
 assert.ok(existsSync(marker));assert.ok(!existsSync(join(dir,'instant-thought-recovery','current.json')))
 const early=run('early',start+300000);assert.equal(early.result.skipped,'cooldown');assert.equal(early.calls,0)
 const rest=run('rest',start+330000);assert.equal(rest.calls,1);assert.equal(rest.result.result,'voluntary-rest');assert.equal(rest.result.restReasonCode,'need-rest')
 assert.ok(rest.traces.some(x=>x.kind==='free-motivation'&&x.code==='thinking-resumed'));assert.equal(rest.lifeRuns,3);assert.ok(!existsSync(marker))
 const later=run('later',start+630000);assert.equal(later.calls,1);assert.equal(later.result.result,'voluntary-rest')
 assert.ok(!later.traces.some(x=>x.code==='thinking-resumed'))
})


test('existing retention sweeps the no-text continuation even without a planner wake',async t=>{
 const {pruneRuntimeLogs}=await import('../lib/runtime-log-retention.mjs')
 const {utimesSync}=await import('node:fs')
 const dataDir=fixture(t),at=Date.now(),key='a'.repeat(64),r=createInstantThoughtRecovery({dataDir,getIdentity:()=>key,now:()=>at})
 assert.ok(r.saveContinuation(key,'motivation'))
 assert.ok(r.save({text:'现有念头',at,ref:'1'.repeat(16),phase:'choice'}))
 const p=join(dataDir,'instant-thought-recovery','continuation.json')
 const past=new Date(at-8*86400000);utimesSync(p,past,past)
 assert.equal(pruneRuntimeLogs(dataDir,{now:at}).failed,0)
 assert.ok(!existsSync(p));assert.ok(r.read())
})


test('late free-motivation delivery, response and discarded result retain only anonymous trace metadata',t=>{
 const traces=createLifeDecisionTrace({dataDir:fixture(t),getAccountTag:()=> 'a'.repeat(16),now:()=>Date.now()}),run=traces.begin({mode:'active'})
 for(let i=0;i<96;i++)run.step('candidate-scan',{provided:i})
 const promptHash='3'.repeat(16),phase='experience'
 run.step('context-evidence',{kind:'free-motivation',code:'experience-delivered',state:'partial',provided:1,phase,promptHash,text:'private prose'})
 run.step('model-input',{modelScene:'life-motivation',phase,promptHash,inputChars:6200,prompt:'private prose'})
 run.step('model-output',{modelScene:'life-motivation',phase,promptHash,outputChars:80,text:'private prose'})
 run.step('context-evidence',{kind:'free-motivation',code:'response-discarded',reason:'scope-changed',phase,promptHash,text:'private prose'})
 run.finish({state:'finished'})
 const row=traces.list().runs[0],events=row.thoughtFlow.events
 assert.equal(row.steps.length,96)
 assert.equal(row.thoughtFlow.incomplete,false)
 assert.deepEqual(events.filter(e=>e.promptHash===promptHash).map(e=>[e.type,e.code,e.state,e.provided,e.inputChars,e.outputChars]),[
  ['context-evidence','experience-delivered','partial',1,undefined,undefined],
  ['model-input',undefined,undefined,undefined,6200,undefined],
  ['model-output',undefined,undefined,undefined,undefined,80],
  ['context-evidence','response-discarded',undefined,undefined,undefined,undefined]
 ])
 assert.doesNotMatch(JSON.stringify(row),/private prose/)
})

test('bounded attention evidence keeps exact input markers, anonymous aliases and retention outcomes after the detail cap',t=>{
 const traces=createLifeDecisionTrace({dataDir:fixture(t),getAccountTag:()=> 'a'.repeat(16),now:()=>Date.now()})
 const run=traces.begin({mode:'active'});for(let i=0;i<96;i++)run.step('candidate-scan',{provided:i})
 const ref='1'.repeat(16),retainedRef='2'.repeat(16),actionRef='3'.repeat(16)
 run.step('context-evidence',{kind:'retained-thoughts',code:'offered',provided:1,text:'PRIVATE_BODY'})
 run.step('model-input',{modelScene:'autonomous-life',thoughtRefs:[ref,'PRIVATE_BODY'],prompt:'PRIVATE_PROMPT'})
 run.step('model-choice',{action:'skip',code:'valid',thoughtLink:'retained',thoughtLinkRef:ref,retainedRef,actionRef})
 run.step('execution-result',{action:'skip',actionRef,result:'voluntary-rest'})
 run.step('model-input',{action:'consider_inner_life',prompt:'PRIVATE_PROMPT'})
 run.step('context-evidence',{kind:'retained-thoughts',code:'recorded',observations:1})
 run.finish({state:'finished'})
 const row=traces.list().runs[0],events=row.thoughtFlow.events
 assert.equal(row.steps.length,96);assert.equal(row.thoughtFlow.incomplete,false)
 const inputs=events.filter(e=>e.type==='model-input')
 assert.equal(inputs.length,2);assert.deepEqual(inputs[0].thoughtRefs,[ref]);assert.equal(inputs[1].thoughtRefs,undefined)
 assert.equal(events.find(e=>e.type==='model-choice').thoughtLinkRef,ref)
 assert.deepEqual(events.filter(e=>e.kind==='retained-thoughts').map(e=>[e.code,e.provided,e.observations]),[['offered',1,undefined],['recorded',undefined,1]])
 assert.doesNotMatch(JSON.stringify(row),/PRIVATE_BODY|PRIVATE_PROMPT/)
})

test('失效、乱序或伪造的父引用不能连上更早的历史',()=>{
 const ref='1'.repeat(16),at=10,second='2'.repeat(16)
 const context=[{ref,at},{ref:second,at:9}]
 assert.deepEqual(focusLineage([ref,second],context,11),{lineage:[ref,second]})
 assert.deepEqual(focusLineage([second,ref],context,11),{lineage:[second]})
 assert.deepEqual(focusLineage(['f'.repeat(16),ref],context,11),{})
 assert.deepEqual(focusLineage([ref],context,9),{})
})
