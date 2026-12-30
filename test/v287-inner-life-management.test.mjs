import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import vm from 'node:vm'
import {thoughtActivity,createLifeDecisionTrace,projectInnerLifeReceipt} from '../lib/life-decision-trace.mjs'
import {createInstantThoughtRecovery,recentInstantThoughts} from '../lib/instant-thought-recovery.mjs'
import {createLifeOpportunities,retainedThoughtReference} from '../lib/life-opportunities.mjs'
const A='a'.repeat(16),B='b'.repeat(16),T=Date.UTC(2026,11,18,12)
const temp=async(fn)=>{const dir=mkdtempSync(join(tmpdir(),'inner-life-management-'));try{await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
const choice={type:'model-choice',action:'consider_inner_life',code:'valid',modelScene:'life-continuation',at:T}
const result={type:'action-result',action:'consider_inner_life',result:'inner-life-considered',delivery:'none'}
const evidence=(kind,code,observations)=>({type:'context-evidence',kind,code,observations})
test('solitude projection is local, distinguishes real choice, current attempt, optional persistence and interrupted private stage',()=>{
 const previous={type:'action-start',action:'observe_video'}
 assert.equal(projectInnerLifeReceipt({steps:[previous,{...choice,code:'invalid-decision'}]}),null)
 assert.deepEqual(projectInnerLifeReceipt({steps:[previous,choice]}),{at:T,latestChoice:true,state:'chosen',persistence:'unrecorded'})
 const earlier=evidence('retained-thoughts','recorded',3)
 assert.deepEqual(projectInnerLifeReceipt({steps:[earlier,previous,choice,evidence('inner-life-persistence','not-requested'),result]}),
  {at:T,latestChoice:true,state:'considered',persistence:'not-requested'})
 for(const [code,expected] of [['saved','saved'],['rejected','rejected'],['unknown','unknown'],['not-attempted','not-attempted']]){
  const r=projectInnerLifeReceipt({steps:[choice,evidence('inner-life-persistence',code,1),result]})
  assert.equal(r.persistence,expected);assert.equal(r.state,'considered');assert.equal(r.changed,code==='saved'?1:undefined)
 }
 const interrupted=projectInnerLifeReceipt({steps:[choice,evidence('private-inner-experiences','scope-changed'),evidence('inner-life-persistence','not-attempted'),result]})
 assert.equal(interrupted.state,'interrupted');assert.equal(interrupted.persistence,'not-attempted')
 assert.equal(projectInnerLifeReceipt({steps:[choice,result,{type:'model-choice',action:'skip',code:'valid'}]}).latestChoice,false)
 // Old primary quiet traces settled the sidecar just before recording choice.
 assert.equal(projectInnerLifeReceipt({steps:[earlier,{...choice,modelScene:undefined},result]}).changed,3)
})
test('actual trace list preserves scope isolation and does not carry retained prose',()=>temp(dir=>{
 let account=A
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>account,now:()=>T})
 const run=trace.begin({mode:'active'});run.step('model-choice',{...choice,text:'私密想法原文'})
 run.step('context-evidence',{kind:'inner-life-persistence',code:'saved',observations:1,text:'私密想法原文'})
 run.step('action-result',result);run.finish({state:'finished'})
 const data=trace.list();assert.equal(data.runs[0].innerLife.state,'considered')
 assert.equal(data.runs[0].innerLife.changed,1);assert.doesNotMatch(JSON.stringify(data),/私密想法原文/)
 account=B;assert.deepEqual(trace.list().runs,[])
}))
test('narrow management route reads the same ledger, does not mutate it, is same-origin and fences scope changes',()=>temp(dir=>{
 let account=A,generation=0,allowed=true,ready=true,changeDuringRead=false,instantReads=0,historyReads=0,now=T,session='a'.repeat(64)
 const recovery=createInstantThoughtRecovery({dataDir:dir,getIdentity:()=>session,now:()=>now})
 const ref='a'.repeat(16),text='同主会话的一条即时想法'
 assert.ok(recovery.save({ref,text,at:T,phase:'choice'},{archivePrevious:true}))
 assert.ok(recovery.save({ref:'b'.repeat(16),text:'后一个即时想法',at:T,phase:'choice'},{archivePrevious:true}))
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>null,getAccountTag:()=>account,getThoughtScope:()=>account,now:()=>T})
 assert.equal(store.updateThoughts({accountTag:A,offered:[],updates:[{op:'retain',text:'<img onerror=alert(1)>几天后仍想思考'}],isCurrent:()=>true}).ok,true)
 const file=join(dir,'life-opportunities',A+'.json'),before=readFileSync(file)
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf("      const thoughtView=url.searchParams.get('view')"),end=source.indexOf('      if(!platformReady()){',start)
 assert.ok(start>0&&end>start)
 const read=vm.runInNewContext('(url,req,res)=>{'+source.slice(start,end)+'}',{
  thoughtActivity,lifeDecisionTrace:{list:()=>({runs:[{thoughtFlow:{incomplete:true,events:[
   {type:'context-evidence',kind:'retained-thought-lifecycle',code:'released',retainedRef:A,text:'PRIVATE_RELEASE'},
   {type:'context-evidence',kind:'retained-thought-lifecycle',code:'revised',retainedRef:'bad'},
   {type:'context-evidence',kind:'retained-thoughts',code:'recorded',observations:5}]}}]})},
  retainedThoughtReference,explicitManagementIntent:()=>allowed,refreshCfg:()=>{},trustedLifeAccountTag:()=>account,platformReady:()=>ready,
  accountBinding:{generation:()=>generation,status:()=>({blocked:false})},
  lifeOpportunities:{retainedThoughts:scope=>{const rows=store.retainedThoughts(scope);if(changeDuringRead){account=B;generation++}return rows}},
  autonomousPlanner:{inspectInstantThoughtHistory:ref=>{historyReads++;return recovery.readHistory(ref)},inspectInstantThought:()=>{instantReads++;return {state:'current',text:'本机即时念头',at:T,phase:'motivation',receipt:'accepted'}}},
  sendJson:(_res,status,body,headers)=>({status,body,headers})
 })
 const request=()=>read(new URL('http://localhost/life-opportunities?view=thoughts'),{},{}),first=request()
 assert.equal(first.status,200);assert.equal(first.headers['cache-control'],'no-store')
 assert.equal(first.body.retainedThoughts[0].text,store.retainedThoughts(A)[0].text)
 assert.equal(first.body.retainedThoughts[0].ref,retainedThoughtReference(A,store.retainedThoughts(A)[0].id))
 assert.notEqual(retainedThoughtReference(A,store.retainedThoughts(A)[0].id),retainedThoughtReference(B,store.retainedThoughts(A)[0].id))
 assert.equal(first.body.instantThought.state,'unavailable');assert.equal(instantReads,0)
 const local=read(new URL('http://localhost/life-opportunities?view=thoughts'),{socket:{remoteAddress:'127.0.0.1'}},{})
 assert.equal(local.body.instantThought.text,'本机即时念头');assert.equal(instantReads,1)
 const remote=read(new URL('http://localhost/life-opportunities?view=thoughts'),{socket:{remoteAddress:'10.2.3.4'}},{})
 assert.equal(remote.body.instantThought.state,'unavailable');assert.equal(instantReads,1)
 assert.equal(remote.body.activity,null)
 assert.deepEqual(local.body.activity,{runs:1,partial:true,retained:0,revised:0,released:1})
 assert.doesNotMatch(JSON.stringify(local.body),/PRIVATE_RELEASE/)
 const history=(id,remoteAddress='127.0.0.1')=>read(new URL('http://localhost/life-opportunities?view=thought-history&ref='+id),{socket:{remoteAddress}},{});
 assert.equal(history(ref,'10.2.3.4').status,403);assert.equal(historyReads,0)
 assert.equal(history('bad-ref').status,400);assert.equal(historyReads,0)
 const archived=history(ref);
 assert.equal(archived.headers['cache-control'],'no-store');assert.equal(archived.body.thought.text,text)
 session='b'.repeat(64);assert.equal(history(ref).body.thought,null)
 session='a'.repeat(64);now=T+7*86400000;assert.equal(history(ref).body.thought,null)
 allowed=false;assert.equal(history(ref).status,403);allowed=true
 assert.deepEqual(readFileSync(file),before)
 allowed=false;assert.equal(request().status,403);allowed=true
 ready=false;assert.equal(request().status,409);ready=true
 changeDuringRead=true;assert.equal(request().status,409);changeDuringRead=false
 assert.equal(request().body.retainedThoughts.length,0)
 account=A;writeFileSync(file,'broken');const failed=request();assert.equal(failed.status,500);assert.equal(failed.body.retainedThoughts,undefined)
}))
test('real console projection renders plain private text, revised times, clears on failure and ignores superseded requests',async()=>{
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const start=src.indexOf('  let lifeInnerRead=0,'),end=src.indexOf('  const loadLifeBehaviorTree=',start)
 assert.ok(start>0&&end>start)
 const make=()=>({textContent:'',className:'',children:[],replaceChildren(){this.children=[]},append(...rows){this.children.push(...rows)},appendChild(row){this.children.push(row)}})
 const elems=Object.fromEntries(['life-inner-thought-status','life-inner-thought-list','life-inner-receipt'].map(x=>[x,make()]))
 const pending=[],flow=[]
 const ctx={lifePanorama:{setThoughts:(rows,view)=>flow.push({rows,view})},document:{createElement:make},$:id=>elems[id],active:'life-agent',onboarding:{},platformUIReady:()=>true,request:(path)=>new Promise((resolve,reject)=>pending.push({path,resolve,reject}))}
 const {loadLifeInnerThoughts,renderLifeInnerReceipt}=vm.runInNewContext(src.slice(start,end)+'\n;({loadLifeInnerThoughts,renderLifeInnerReceipt})',ctx)
 const scope={check(){}},row={id:'r',text:'<img onerror=alert(1)>原始想法',createdAt:T,updatedAt:T+1000}
 const first=loadLifeInnerThoughts({},scope);assert.equal(pending[0].path,'/life-opportunities?view=thoughts')
 pending[0].resolve({retainedThoughts:[row],instantThought:{state:'current',text:'<img onerror=alert(2)>此刻的念头',at:T,phase:'motivation',receipt:'accepted'}});await first
 assert.equal(flow.length,1);assert.equal(flow.at(-1).view.text,'<img onerror=alert(2)>此刻的念头');assert.equal(flow.at(-1).view.at,T);assert.equal(flow.at(-1).view.phase,'motivation')
 assert.equal(elems['life-inner-thought-list'].children[0].children[0].textContent,row.text)
 assert.match(elems['life-inner-thought-list'].children[0].children[1].textContent,/最近修订/)
 const old=loadLifeInnerThoughts({},scope),latest=loadLifeInnerThoughts({},scope)
 pending[2].resolve({retainedThoughts:[],instantThought:{state:'released'}});await latest;pending[1].resolve({retainedThoughts:[row],instantThought:{state:'current',text:'过期念头',at:T}});await old
 assert.equal(flow.length,2);assert.equal(flow.at(-1).view.state,'released');assert.equal(flow.at(-1).view.text,undefined)
 assert.equal(elems['life-inner-thought-list'].children.length,0)
 const again=loadLifeInnerThoughts({},scope);pending[3].resolve({retainedThoughts:[row],instantThought:{state:'current',text:'再次出现',at:T,phase:'experience',receipt:'not-proposed-carried'}});await again
 assert.equal(flow.at(-1).view.phase,'experience');assert.equal(flow.at(-1).view.receipt,'not-proposed-carried')
 const failure=loadLifeInnerThoughts({},scope);pending[4].reject(Error('unavailable'));await failure
 assert.equal(elems['life-inner-thought-list'].children.length,0);assert.match(elems['life-inner-thought-status'].textContent,/暂时无法读取/);assert.equal(flow.at(-1).rows,null);assert.equal(flow.at(-1).view,undefined)
 renderLifeInnerReceipt([{innerLife:{at:T,state:'considered',persistence:'saved',changed:1}}]);assert.match(elems['life-inner-receipt'].textContent,/已保存 1 项变更/)
 renderLifeInnerReceipt([{innerLife:{at:T,state:'considered',phase:'private-returned',materialCount:10,thoughtCount:0,persistence:'not-requested',persistenceCode:'not-proposed'}}]);assert.match(elems['life-inner-receipt'].textContent,/提供 10 条私域材料.*已有想法 0 条.*未提出想法变更.*未包含想法更新字段/)
 renderLifeInnerReceipt([{innerLife:{at:T,state:'considered',phase:'not-expanded',persistence:'not-attempted'}}]);assert.match(elems['life-inner-receipt'].textContent,/进一步私域思考未展开.*未进入有效保存步骤/)
 renderLifeInnerReceipt([{innerLife:{at:T,state:'considered',phase:'private-completed',persistence:'not-requested',instantThought:'accepted',privateInstantThought:'released',reselectRequested:true}}]);assert.match(elems['life-inner-receipt'].textContent,/接纳即时念头.*主动放下即时念头.*自愿请求再次选择生活方向/)
 renderLifeInnerReceipt([{detailMayBeIncomplete:true,innerLife:null}]);assert.match(elems['life-inner-receipt'].textContent,/可能截断/)
 renderLifeInnerReceipt([],true);assert.match(elems['life-inner-receipt'].textContent,/暂不可用/)
})

test('a long real trace preserves exact choice coverage and latest inner receipt after its original detail cap, without private text',()=>temp(dir=>{
 let account=A,clock=T
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>account,now:()=>clock++})
 const run=trace.begin({mode:'active'})
 const all=[]
 const emit=(type,fields={})=>{const at=clock;run.step(type,fields);all.push({type,at,...fields})}
 // First solitude before the cap is superseded by an actual later choice.
 emit('model-input',{menuActions:['consider_inner_life','talk_to_owner'],ownerIdleGate:'cooldown',ownerSilenceGate:'not-checked'})
 emit('model-choice',{action:'consider_inner_life',code:'valid'})
 emit('context-evidence',{kind:'inner-life-persistence',code:'not-requested'})
 emit('action-result',{action:'consider_inner_life',result:'inner-life-considered'})
 for(let i=0;i<92;i++)emit('candidate-detail',{kind:'video-observation-menu',code:'offered'})
 const prefix=trace.list()
 assert.equal(prefix.runs[0].steps.length,96)
 assert.equal(prefix.choiceCoverage.possiblyTruncatedRuns,1)
 emit('model-input',{menuActions:['consider_inner_life','talk_to_owner','consider_inner_life'],ownerIdleGate:'eligible',ownerSilenceGate:'unknown',reason:'PRIVATE REASON'})
 emit('model-choice',{action:'talk_to_owner',code:'invalid-decision'})
 emit('model-choice',{action:'talk_to_owner',code:'valid'})
 emit('context-evidence',{kind:'retained-thoughts',code:'recorded',observations:2,text:'PRIVATE THOUGHT'})
 emit('model-choice',{action:'consider_inner_life',code:'valid',modelScene:'local-owner-only'})
 emit('context-evidence',{kind:'inner-life-persistence',code:'saved',observations:2})
 emit('execution-result',{action:'consider_inner_life',result:'inner-life-considered'})
 const fullExpected=projectInnerLifeReceipt({steps:all})
 const read=trace.list()
 assert.equal(read.runs[0].steps.length,96)
 assert.equal(read.runs[0].detailTruncated,true)
 assert.equal(read.runs[0].detailMayBeIncomplete,true)
 assert.equal(read.choiceCoverage.summarizedRuns,1)
 assert.equal(read.choiceCoverage.possiblyTruncatedRuns,undefined)
 assert.deepEqual(read.choiceCoverage.innerLife,{menuRecords:2,menuRuns:1,choiceRecords:2,choiceRuns:1})
 assert.deepEqual(read.choiceCoverage.ownerContact,{menuRecords:2,menuRuns:1,choiceRecords:1,choiceRuns:1})
 assert.equal(read.choiceCoverage.latestOwnerGate.idle,'eligible')
 assert.deepEqual(read.runs[0].innerLife,fullExpected)
 assert.equal(read.runs[0].innerLife.changed,2)
 assert.doesNotMatch(JSON.stringify(read),/PRIVATE/)
 emit('model-choice',{action:'skip',code:'valid'})
 assert.equal(trace.list().runs[0].innerLife.latestChoice,false)
 run.finish({state:'finished'})
 const again=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>account,now:()=>clock})
 assert.deepEqual(again.list().runs[0].innerLife,projectInnerLifeReceipt({steps:all}))
 assert.equal(again.list().choiceCoverage.innerLife.choiceRecords,2)
 account=B;assert.deepEqual(again.list().runs,[])
 assert.throws(()=>run.step('model-choice',{action:'consider_inner_life',code:'valid'}),/账号已切换/)
}))

test('capped continuation summary preserves original receipt semantics and legacy missing evidence remains explicit',()=>temp(dir=>{
 let clock=T
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>A,now:()=>clock++})
 const run=trace.begin({mode:'active'}),all=[]
 const emit=(type,fields={})=>{const at=clock;run.step(type,fields);all.push({type,at,...fields})}
 for(let i=0;i<96;i++)emit('candidate-detail',{kind:'video-observation-menu',code:'offered'})
 // A continuation must not inherit the earlier pre-choice write.
 emit('context-evidence',{kind:'retained-thoughts',code:'recorded',observations:9})
 emit('model-choice',{action:'consider_inner_life',code:'valid',modelScene:'life-continuation'})
 emit('context-evidence',{kind:'private-inner-experiences',code:'not-expanded-budget-or-scope'})
 assert.deepEqual(trace.list().runs[0].innerLife,projectInnerLifeReceipt({steps:all}))
 assert.equal(trace.list().runs[0].innerLife.persistence,'not-attempted')
 emit('blocked',{code:'life-decision-scope-changed'})
 assert.equal(trace.list().runs[0].innerLife.state,'interrupted')
 emit('model-choice',{action:'consider_inner_life',code:'invalid-decision'})
 assert.equal(trace.list().runs[0].innerLife.latestChoice,false)
 assert.equal(trace.list().choiceCoverage.innerLife.choiceRecords,1)
 run.finish({state:'finished'})
 const row=trace.get(run.id).run
 delete row.choiceSummary;delete row.detailTruncated
 writeFileSync(join(dir,'life-decision-traces',createHash('sha256').update(A).digest('hex').slice(0,24),run.id+'.json'),JSON.stringify(row))
 assert.equal(trace.list().choiceCoverage.possiblyTruncatedRuns,1)
 assert.equal(trace.list().runs[0].innerLife,null)
}))

test('owner intent projection distinguishes valid choice from missing reason and clears on unavailable scope',()=>{
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const el={textContent:''}
 const render=vm.runInNewContext(src.slice(src.indexOf('  const renderLifeOwnerIntent='),src.indexOf('  const renderLifeInnerReceipt='))+'\n;renderLifeOwnerIntent',{$:()=>el})
 const step={type:'model-choice',action:'talk_to_owner',code:'valid',at:T,reasonProvided:false}
 render([{steps:[step,{...step,at:T+1,code:'invalid-decision'}]}]);assert.match(el.textContent,/未填写具体缘由/)
 render([{steps:[{...step,reasonProvided:true}]}]);assert.match(el.textContent,/不展示正文/)
 render([],true);assert.match(el.textContent,/暂不可核验/)
 render([]);assert.match(el.textContent,/未观察到/)
})

test('owner intent distinguishes verified detailed choices from anonymous overflow counts and clears on unavailable',()=>{
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const start=src.indexOf('  const renderLifeOwnerIntent='),end=src.indexOf('  const renderLifeInnerReceipt=',start)
 const el={textContent:''},render=vm.runInNewContext(src.slice(start,end)+'\n;renderLifeOwnerIntent',{$:()=>el})
 const step={type:'model-choice',action:'talk_to_owner',code:'model-accepted',at:T,reasonProvided:false}
 render([{steps:[step],choiceSummary:{ownerContact:{choiceRecords:2}}}]);assert.match(el.textContent,/选择联系主人/);assert.match(el.textContent,/匿名摘要确认另有主动联系选择/);assert.match(el.textContent,/不能确定最近一次/)
 render([{steps:[],choiceSummary:{ownerContact:{choiceRecords:1}}}]);assert.match(el.textContent,/匿名摘要确认另有主动联系选择/);assert.doesNotMatch(el.textContent,/最近有时间的自主意愿/)
 render([{steps:[{...step,code:'invalid-decision'}],detailMayBeIncomplete:true}]);assert.match(el.textContent,/未观察到主动联系意愿/);assert.match(el.textContent,/旧记录可能截断/)
 render([],true);assert.equal(el.textContent,'主动联系意愿暂不可核验。')
})

test('legacy trace reports actual returned private call and provided count without inferring new thought text',()=>{
 const legacy=projectInnerLifeReceipt({steps:[choice,evidence('private-inner-experiences','offered-after-choice',10),
  {type:'context-evidence',kind:'private-inner-experiences',code:'offered-after-choice',provided:10},
  {type:'context-evidence',kind:'owner-expression-recall',code:'offered-after-choice',provided:1},
  {type:'model-output',action:'consider_inner_life',outputChars:32},
  evidence('inner-life-persistence','not-requested'),result]})
 assert.equal(legacy.phase,'private-returned');assert.equal(legacy.materialCount,10);assert.equal(legacy.persistence,'not-requested')
 assert.equal(legacy.thoughtCount,undefined);assert.equal(legacy.ownerExpressionCount,1)
})

test('capped trace retains phase, material count and no-proposal evidence without raw thought text',()=>temp(dir=>{
 let clock=T
 const traces=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>A,now:()=>clock++})
 const run=traces.begin({mode:'active'})
 for(let i=0;i<96;i++)run.step('candidate-scan')
 run.step('model-choice',{action:'consider_inner_life',code:'valid'})
 run.step('context-evidence',{kind:'private-inner-experiences',code:'completed',provided:10,candidateCount:0,text:'PRIVATE BODY'})
 run.step('context-evidence',{kind:'retained-thoughts',code:'not-proposed'})
 run.step('context-evidence',{kind:'inner-life-persistence',code:'not-requested'})
 run.step('execution-result',{action:'consider_inner_life',result:'inner-life-considered'})
 const live=run.innerLifeReceipt(),persisted=traces.list().runs[0].innerLife
 assert.deepEqual(live,persisted)
 assert.equal(persisted.phase,'private-completed');assert.equal(persisted.materialCount,10);assert.equal(persisted.thoughtCount,0)
 assert.equal(persisted.persistenceCode,'not-proposed')
 assert.doesNotMatch(JSON.stringify(traces.list()),/PRIVATE BODY/)
}))


test('solitude receipt and later deep failure remain distinct; unknown response classifications are not copied',()=>{
 const plain=projectInnerLifeReceipt({steps:[choice,evidence('private-inner-experiences','solitude-completed'),evidence('inner-life-persistence','not-requested'),result]})
 assert.equal(plain.state,'considered');assert.equal(plain.phase,'solitude-completed')
 const failure=projectInnerLifeReceipt({steps:[choice,{...evidence('private-inner-experiences','response-unavailable'),selection:'timeout',httpStatus:408},result]})
 assert.equal(failure.state,'considered');assert.equal(failure.phase,'response-unavailable');assert.equal(failure.responseCode,'timeout');assert.equal(failure.httpStatus,408)
 const untrusted=projectInnerLifeReceipt({steps:[choice,{...evidence('private-inner-experiences','response-unavailable'),selection:'PRIVATE THOUGHT',httpStatus:900},result]})
 assert.equal(untrusted.responseCode,undefined);assert.equal(untrusted.httpStatus,undefined)
})

test('capped receipt keeps choice and deeper instant-thought statuses and voluntary reselect without private prose',()=>temp(dir=>{
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>A,now:()=>T})
 const run=trace.begin({mode:'active'})
 for(let i=0;i<96;i++)run.step('candidate-scan')
 run.step('model-choice',{...choice,instantThought:'accepted',text:'PRIVATE BODY'})
 run.step('context-evidence',{kind:'private-instant-thought',code:'released',text:'PRIVATE BODY'})
 run.step('context-evidence',{kind:'inner-life-reselection',code:'requested'})
 run.step('action-result',result)
 run.finish({state:'finished'})
 const item=trace.list().runs[0].innerLife
 assert.equal(item.instantThought,'accepted');assert.equal(item.privateInstantThought,'released');assert.equal(item.reselectRequested,true)
 assert.doesNotMatch(JSON.stringify(trace.list()),/PRIVATE BODY/)
 assert.equal(projectInnerLifeReceipt({steps:[{...choice,instantThought:'PRIVATE BODY'},result]}).instantThought,undefined)
}))

test('recent thought projection reads only local, active and unexpired originals, bounded and newest first',()=>temp(dir=>{
 let identity='a'.repeat(64),now=T
 const recovery=createInstantThoughtRecovery({dataDir:dir,getIdentity:()=>identity,now:()=>now})
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>A,now:()=>now})
 const run=trace.begin({mode:'active'})
 const refs=['a','b','c','d','e'].map(v=>v.repeat(16))
 for(const [i,ref] of refs.entries()){
   now+=1000
   assert.ok(recovery.save({text:'雨后的声音'+i,at:now,phase:'choice',ref},{archivePrevious:true}))
   run.step('context-evidence',{kind:'instant-thought',code:'accepted',instantRef:ref})
 }
 run.step('context-evidence',{kind:'instant-thought',code:'released',instantRef:refs[3]})
 run.finish({state:'finished'})
 const runs=trace.list().runs,view={state:'current',ref:refs[4],text:'雨后的声音4',at:now}
 const read=state=>recentInstantThoughts(state,runs,recovery.readHistory,now)
 const rows=read(view)
 assert.deepEqual(rows.map(r=>r.text),['雨后的声音4','雨后的声音2','雨后的声音1'])
 assert.doesNotMatch(JSON.stringify(rows),/instantRef|identity|phase|雨后的声音3/)
 assert.equal(read({state:'released',restartClearPending:true}),null)
 assert.equal(read({state:'unavailable'}),null)
 identity='b'.repeat(64);assert.deepEqual(read({state:'none'}),[])
 identity='a'.repeat(64);now+=7*86400000;assert.deepEqual(read({state:'none'}),[])
}))
test('mobile preview blocks remote history, missing intent and stale generations and does not return retained rows',()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf("      const thoughtView=url.searchParams.get('view')"),end=source.indexOf("      if(thoughtView==='thought-history')",start)
 let allowed=false,revision='one',swap=false,reads=0
 const read=vm.runInNewContext('(url,req,res)=>{'+source.slice(start,end)+'}',{
  recentInstantThoughts,explicitManagementIntent:()=>allowed,refreshCfg(){},lifePreviewRevision:()=>revision,
  lifeDecisionTrace:{list:()=>({runs:[]})},autonomousPlanner:{inspectInstantThought:()=>{
    reads++;if(swap)revision='two';return {state:'current',text:'本机想法',ref:A,at:Date.now()}}},
  sendJson:(_res,status,body,headers)=>({status,body,headers})
 })
 const call=(remoteAddress='127.0.0.1')=>read(new URL('http://localhost/life-opportunities?view=recent'),{socket:{remoteAddress}},{})
 assert.equal(call().status,403);allowed=true;assert.equal(call('10.0.0.2').status,403);assert.equal(reads,0)
 const ok=call();assert.equal(ok.status,200);assert.equal(ok.headers['cache-control'],'no-store')
 assert.equal(ok.body.rows[0].text,'本机想法');assert.equal(ok.body.retainedThoughts,undefined)
 swap=true;const changed=call();assert.equal(changed.status,409);assert.equal(changed.body.rows,undefined)
})
