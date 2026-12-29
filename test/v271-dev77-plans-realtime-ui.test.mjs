import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {runInNewContext} from 'node:vm'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeManagementEvents} from '../lib/life-management-events.mjs'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {createLiveLifeActivity} from '../lib/live-life-activity.mjs'
import {createOwnerTodoEngine} from '../lib/owner-todos.mjs'

const ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const host=readFileSync(new URL('../index.js',import.meta.url),'utf8')

test('Life changes use same-origin, payload-free SSE and close safely',()=>{
 const stream=createLifeManagementEvents({heartbeatMs:60000})
 class MockRes extends EventEmitter{
  headers=null;chunks=[];finished=false
  writeHead(status,headers){this.status=status;this.headers=headers}
  write(value){this.chunks.push(value);return true}
  end(){this.finished=true;this.emit('close')}
 }
 const req=new EventEmitter(),res=new MockRes()
 stream.subscribe(req,res)
 assert.equal(res.status,200)
 assert.match(res.headers['content-type'],/text\/event-stream/)
 assert.match(res.headers['cache-control'],/no-cache/)
 assert.equal(stream.connected,1)
 stream.publish('life');stream.publish('plans');stream.publish('timeline');stream.publish('memory-recall');stream.publish('secret')
 const text=res.chunks.join('')
 assert.equal((text.match(/event: life-change/g)||[]).length,4)
 assert.match(text,/"kind":"memory-recall"/)
 assert.doesNotMatch(text,/secret|\bUID\b|cookie|password/i)
 assert.match(text,/"kind":"plans"/)
 req.emit('aborted');assert.equal(stream.connected,0)
 stream.close()
 assert.equal(stream.connected,0)
})

test('verified trace steps and in-flight activities emit change hints without granting writes',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-dev77-'))
 try{
  const traceEvents=[],lifeEvents=[]
  const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=> 'a'.repeat(16),onChange:type=>traceEvents.push(type)})
  const run=trace.begin({mode:'willingness'})
  run.step('model-call',{action:'life-willingness'})
  run.step('execution-plan',{action:'act',kind:'video_comment',delivery:'approval-only'})
  run.finish({state:'finished',result:'not-sent'})
  assert.ok(traceEvents.includes('begin'))
  assert.ok(traceEvents.includes('execution-plan'))
  assert.ok(traceEvents.includes('finish'))
  const live=createLiveLifeActivity({onChange:()=>lifeEvents.push('changed')})
  const done=live.start('life','account-1')
  assert.equal(live.snapshot('account-1').active.length,1)
  assert.equal(live.snapshot('account-2').active.length,0)
  done()
  assert.equal(live.snapshot('account-1').active.length,0)
  assert.equal(lifeEvents.length,2)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('todo writes notify the management view without exposing private text',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-dev77-todo-'))
 try{
  let changes=0
  const todos=createOwnerTodoEngine({dataDir:dir,onChange:()=>{changes++}})
  const result=todos.add({type:'search_videos',topic:'海洋科普',title:'探索海洋科普'},{source:'owner'})
  assert.equal(result.ok,true)
  assert.ok(changes>=1)
  const row=todos.list()[0]
  assert.equal(row.title,'探索海洋科普')
  const changed=todos.update(row.id,'defer',{dueAt:Date.now()+86400000})
  assert.equal(changed.ok,true)
  assert.ok(changes>=2)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('owner Life dashboard has current name, verified source URLs and status-specific descriptions',()=>{
 assert.match(html,/🐟 鱼鱼正在做/)
 assert.doesNotMatch(html,/每 4 秒核对实际状态/)
 assert.match(ui,/planOpportunityState/)
 for(const s of ['已决定核实','公开证据已复核','鱼鱼已经放下','延期已过','来源评论所在视频','暂无可核实的原始链接'])assert.ok(ui.includes(s),s)
 assert.match(ui,/\^BV\[0-9A-Za-z\]\{10\}\$/)
 assert.match(ui,/noopener noreferrer/)
 assert.doesNotMatch(ui,/目前不在合格动作菜单；可以保留作为经历/)
})

test('SSE replaces frequent refresh timers, leaves explicit refresh and legacy view IDs intact',()=>{
 assert.match(host,/path==='\/api\/bili-duty\/life-management\/stream'/)
 assert.match(ui,/new EventSource\(API\+'\/life-management\/stream'/)
 assert.doesNotMatch(ui,/setInterval\(\(\)=>\{if\(!document.hidden&&active==='life-agent'\)/)
 for(const id of ['life-behavior-tree','life-timeline-list','life-plan-hub-grid','owner-todo-list','life-opportunities-list'])assert.ok(html.includes(`id="${id}"`),id)
 for(const name of ['is-thinking','is-executing','is-completed'])assert.ok(ui.includes(name)||html.includes(name),name)
 assert.match(html,/prefers-reduced-motion/)
})

test('dev147 SSE 背压停止客户端和心跳，不无限累积消息',()=>{
 const stream=createLifeManagementEvents({heartbeatMs:60000}),req=new EventEmitter()
 class Res extends EventEmitter{writeHead(){}write(){return !this.slow}end(){this.ended=true;this.emit('close')}}
 const res=new Res();stream.subscribe(req,res);assert.equal(stream.connected,1);res.slow=true;stream.publish('life');assert.equal(stream.connected,0);assert.equal(res.ended,true);assert.equal(req.listenerCount('aborted'),0);stream.close()
})

// Exercise the actual local page controller without Bilibili/DSH I/O.
test('A10 local plans read the exact private view, never invoke platform loaders, and clear on revoked scope',async()=>{
 const js=ui.replace(/\r\n/g,'\n'),from=js.indexOf('  const capabilityKeys='),to=js.indexOf('  const skipFirstStart=',from)
 const caps={platform:false,autonomous:true,persona:true,automaticMemory:true,bridge:true}
 const state={ok:true,localMemoryReady:true,platformReady:false,localLifePlansReady:true,localLifePlansRevision:'old',capabilities:{ok:true,available:true,active:caps,requested:caps,restartRequired:false}}
 const mk=(tag='div',textContent='',cls='')=>({tag,textContent,cls,children:[],dataset:{},hidden:false,appendChild(x){this.children.push(x)},replaceChildren(){this.children=[]},addEventListener(){}})
 const elements=Object.fromEntries(['local-life-plans-list','local-life-plans-status','local-life-plans-refresh','panel-plans','local-life-plans'].map(id=>[id,mk()])),button=mk('button'),requests=[],routes=[]
 let response={ok:true,accountReady:false,localOnly:true,localLifePlansRevision:'old',retainedThoughts:[{id:'t-1',text:'合成本地想法',createdAt:1000,updatedAt:2000}]}
 const env={tabNames:['firststart','plans','skills','meme','life-agent','life','home'],onboarding:state,$:id=>elements[id],node:mk,add:(p,...rows)=>rows.forEach(x=>p.appendChild(x)),formatLocalTime:String,request:async(path,body)=>{requests.push([path,body]);return response},document:{querySelector:()=>button},syncFavoriteNav(){},switchTab:tab=>routes.push(tab),active:'plans'}
 const a=js.indexOf('  let localPlanRead=0;'),b=js.indexOf('  const loadLifeOpportunities=',a)
 const loader=js.match(/plans:s=>localPlansAvailable\(onboarding\)\?loadLocalLifePlans\(undefined,s\):Promise\.all\(\[loadOwnerTodos\(undefined,s\),loadLifeOpportunities\(undefined,s\),renderInterests\(s\),refreshVisibleLifeThoughts\(s\)\]\)/)[0].slice(6)
 const skills=js.slice(js.indexOf('  const resetPlanView='),js.indexOf('  let skillLearningEpoch='))
 const resets=[]
 Object.assign(env,{Event,lifePlansFilter:'todo',lifePlansSource:{},lastOwnerTodos:{},lifePlansSourceState:'ready',lifePlansTodoState:'ready',renderUnifiedLifePlans(){},clearCognition(){resets.push('cognition-reset')}})
 for(const id of ['skill-learning-panel','plans-search','plans-matches','panel-skills'])elements[id]=mk()
 elements['skill-learning-panel'].dispatchEvent=e=>resets.push(e.type)
 elements['skill-learning-panel'].parentElement=elements['panel-skills']
 elements['plans-search'].value='旧的查询'
 const {allowed,load,control}=runInNewContext(js.slice(from,to)+skills+js.slice(a,b)+`\n({allowed:tabAvailable,load:${loader},control:syncLocalPlanControl})`,env)
 assert.equal(allowed('plans',state),true);assert.equal(allowed('life-agent',state),false);assert.equal(allowed('plans',{...state,localLifePlansReady:false}),false)
 await load({check(){}});assert.deepEqual(requests,[['/life-opportunities',undefined]]);assert.equal(elements['local-life-plans-list'].children.find(x=>x.dataset.kind==='thought').children[0].textContent,'合成本地想法')
 response={ok:true,accountReady:true,localOnly:false,retainedThoughts:[{id:'old',text:'不应显示的平台记录'}]}
 await load({check(){}});assert.deepEqual(elements['local-life-plans-list'].children,[]);assert.match(elements['local-life-plans-status'].textContent,/暂不可用/)
 response={ok:true,accountReady:false,localOnly:true,localLifePlansRevision:'old',retainedThoughts:[{id:'t-2',text:'当前 Session 的想法',createdAt:1000,updatedAt:2000}]};await load({check(){}})
 control({localLifePlansReady:true,localLifePlansRevision:'new'});assert.deepEqual(elements['local-life-plans-list'].children,[]);assert.deepEqual(routes,['plans'])
 assert.equal(elements['skill-learning-panel'].parentElement,elements['panel-skills']);assert.equal(allowed('skills',state),true);assert.equal(allowed('meme',state),true)
 assert.equal(elements['plans-search'].value,'')
 assert.deepEqual(resets,['skill-learning-reset','cognition-reset'])
 await load({check(){}});assert.deepEqual(elements['local-life-plans-list'].children,[],'old-scope response must not reappear');
 control({localLifePlansReady:false,localLifePlansRevision:''});assert.equal(button.hidden,true);assert.equal(elements['local-life-plans'].hidden,true);assert.equal(routes.at(-1),'firststart')
 assert.deepEqual(resets,['skill-learning-reset','cognition-reset','skill-learning-reset','cognition-reset'])
 assert.equal(elements['skill-learning-panel'].parentElement,elements['panel-skills']);assert.equal(allowed('skills',{...state,localLifePlansReady:false}),false)
 assert.match(html,/panel-plans\[data-local-only="true"\]>:not\(#local-life-plans\)\{display:none!important\}/)
 assert.match(host,/getThoughtReadScope:localOwnerThoughtReadScope/);assert.match(host,/Boolean\(localOwnerThoughtReadScope\(\)\)&&explicitManagementIntent\(req\)/)
})

// Exercise the real stream scheduling and narrow thought projection coordination,
// including a hint arriving during an unrelated in-flight Life reconciliation.
test('instant thought refresh is not starved by continuous hints or a busy full-life snapshot',async()=>{
 const from=ui.indexOf('  let lifeStream=null,lifeStreamDebounce=null;'),to=ui.indexOf('  const lifeReconcileTimer=',from)
 assert.ok(from>0&&to>from)
 const timers=[],thoughts=[],broad=[]
 const scope={cancelled:false,loading:false},env={
  navigationScope:scope,active:'life-agent',onboarding:{capabilities:{active:{persona:false}}},document:{hidden:false},
  platformUIReady:()=>true,setTimeout:fn=>{timers.push(fn);return timers.length},
  refreshLiveNow:()=>new Promise(resolve=>broad.push(resolve)),
  loadLifeBehaviorTree:async()=>{},loadLifeNowTimeline:async()=>{},loadLifeVideoGallery:async()=>{},
  loadLifeInnerThoughts:(_opt,owner)=>new Promise(resolve=>thoughts.push({owner,resolve}))
 }
 const api=runInNewContext(ui.slice(from,to)+'\n;({reconcileVisibleLife,scheduleLifeChange,flushLifeChanges,refreshVisibleLifeThoughts})',env)
 const spin=()=>new Promise(resolve=>setImmediate(resolve))
 const running=api.reconcileVisibleLife(scope)
 assert.equal(thoughts.length,1);assert.equal(broad.length,1)
 api.scheduleLifeChange('life');api.scheduleLifeChange('life');api.scheduleLifeChange('timeline')
 assert.equal(timers.length,1,'same existing batching window, no restarting on every trace step')
 timers.shift()();await spin();assert.equal(thoughts.length,1,'do not overlap reads')
 thoughts[0].resolve();await spin();assert.equal(thoughts.length,2,'a new hint while the full refresh is busy causes an immediate coalesced reread')
 assert.equal(broad.length,1,'do not repeat the broader snapshot')
 thoughts[1].resolve();broad[0]();await running;await spin()
 const pending=api.refreshVisibleLifeThoughts(scope);assert.equal(thoughts.length,3)
 api.refreshVisibleLifeThoughts(scope);scope.cancelled=true;thoughts[2].resolve();await pending;await spin();assert.equal(thoughts.length,3,'a revoked navigation scope may not reread')
 env.document.hidden=true;await api.refreshVisibleLifeThoughts(scope);assert.equal(thoughts.length,3)
})
