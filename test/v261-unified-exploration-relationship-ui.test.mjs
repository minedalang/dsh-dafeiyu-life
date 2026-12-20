import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createOwnerTodoEngine} from '../lib/owner-todos.mjs'
import {createAutonomousPlanner,rankAcceptedTodos} from '../lib/autonomous-planner.mjs'
import {todoParentId,childOf,sameRequest,consistentChildGroup} from '../lib/todo-lineage.mjs'
import {createOwnerTodoFollowup} from '../lib/owner-todo-followup.mjs'

const HERE=new URL('../',import.meta.url)
const source=(file)=>readFileSync(new URL(file,HERE),'utf8')
const at=Date.parse('2026-11-02T13:00:00Z'),BV=['BV1abc234567','BV1abc234568','BV1abc234569']
const origin={kind:'bilibili-dm',uid:'10023',messageId:'real-msg-001',at}
const withDir=async fn=>{const dir=mkdtempSync(join(tmpdir(),'fish-explore-'));try{await fn(dir)}finally{rmSync(dir,{force:true,recursive:true})}}

test('普通用户搜索可关联视频子待办，旧 owner-ai-watch 不丢失',()=>withDir(async dir=>{
 const todos=createOwnerTodoEngine({dataDir:dir,now:()=>at})
 const parent=todos.add({type:'search_videos',topic:'方大同',origin,sourceKey:'social-ai-read:verified'},{source:'recommendation'}).item
 const children=BV.map(bvid=>todos.add({type:'watch_video',bvid,topic:'方大同',origin,parentTodoId:parent.id,sourceKey:`explore-watch:${parent.id}:${bvid}`},{source:'recommendation'}).item)
 assert.equal(children[0].source,'recommendation')
 assert.equal(children[0].parentTodoId,parent.id)
 assert.ok(children.every(x=>childOf(x,parent.id)))
 assert.equal(todoParentId({...children[0],parentTodoId:''}),parent.id)
 assert.equal(childOf({type:'watch_video',sourceKey:`owner-ai-watch:${parent.id}:${BV[0]}`},parent.id),true)
 assert.equal(sameRequest(children[0],children[1]),true)
 assert.equal(sameRequest(children[0],{...children[1],origin:{...origin,uid:'999'}}),false)
 let calls=0,executed=0
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,getConfig:()=>({masterEnabled:true,autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:4}),getTodos:()=>todos.list({includeClosed:true,limit:500}),invokeModel:async()=>{calls++;return calls===1?JSON.stringify({action:'execute_read',id:children[0].id}):JSON.stringify({action:'skip'})},executeRead:async id=>{executed++;todos.update(id,'done');return {ok:true}},updateTodo:(id,action,options)=>todos.update(id,action,options),recheckWillingness:()=>({decision:'allow'}),reflect:async()=>({ok:true})})
 const outcome=await planner.considerChildren(parent.id)
 assert.equal(outcome.considered,2);assert.equal(executed,1);assert.equal(planner.status().runs,2)
}))

test('同一父ID混入不同 UID 或消息的子任务拒绝连续自主执行',()=>withDir(async dir=>{
 const todos=createOwnerTodoEngine({dataDir:dir,now:()=>at})
 const parent=todos.add({type:'search_videos',topic:'方大同',origin,sourceKey:'social-ai-read:verified'},{source:'recommendation'}).item
 const rows=BV.slice(0,2).map((bvid,i)=>todos.add({type:'watch_video',bvid,parentTodoId:parent.id,sourceKey:`explore-watch:${parent.id}:${bvid}`,origin:i===0?origin:{...origin,uid:'77777'}},{source:'recommendation'}).item)
 assert.equal(consistentChildGroup(rows),false)
 let modelCalls=0,actions=0
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,getConfig:()=>({masterEnabled:true,autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:4}),getTodos:()=>todos.list({includeClosed:true,limit:500}),invokeModel:async()=>{modelCalls++;return JSON.stringify({action:'execute_read',id:rows[0].id})},executeRead:async()=>{actions++;return {ok:true}},updateTodo:(id,action,opts)=>todos.update(id,action,opts),reflect:async()=>({ok:true})})
 const result=await planner.considerChildren(parent.id)
 assert.equal(result.reason,'mixed-provenance');assert.equal(modelCalls,0);assert.equal(actions,0)
}))

test('亲密度只是自主考虑加权，不授予任务执行或发送权限',()=>{
 const rows=[{id:'owner',source:'owner',createdAt:at,origin:{uid:'987'}},{id:'friend',source:'recommendation',createdAt:at,origin:{uid:'123'}},{id:'stranger',source:'recommendation',createdAt:at,origin:{uid:'456'}}]
 const ranked=rankAcceptedTodos(rows,{now:at,relationshipHint:uid=>({score:uid==='123'?88:uid==='456'?11:100,stage:'familiar'})})
 const friend=ranked.find(x=>x.id==='friend'),stranger=ranked.find(x=>x.id==='stranger')
 assert.equal(friend.relationshipScore,88);assert.ok(friend.relationshipContribution>stranger.relationshipContribution)
 assert.equal(friend.relationshipContribution,Math.round(88*.42))
 assert.ok(ranked.every(x=>x.ownerAuthorized!==true));assert.equal(ranked.find(x=>x.id==='owner').identityContribution,12)
})

test('普通人同源子待办只汇总回访一次，不混入其他人的内容',()=>withDir(async dir=>{
 const todos=createOwnerTodoEngine({dataDir:dir,now:()=>at})
 const parent=todos.add({type:'search_videos',topic:'方大同',origin,sourceKey:'social-ai-read:verified'},{source:'recommendation'}).item
 const children=BV.map(bvid=>todos.add({type:'watch_video',bvid,topic:'方大同',origin,parentTodoId:parent.id,sourceKey:`explore-watch:${parent.id}:${bvid}`},{source:'recommendation'}).item)
 let sent=0
 const follow=createOwnerTodoFollowup({dataDir:dir,now:()=>at,hourOf:()=>12,getTodos:()=>todos.list({includeClosed:true,limit:500}),getConfig:()=>({masterEnabled:true,socialTodoCompletionFollowupEnabled:true,ownerTodoFollowupQuietEnabled:false,ownerTodoFollowupCooldownMinutes:0,ownerTodoFollowupMinIntervalMinutes:0}),chooseReply:()=>({decision:'reply',text:'我找到了几首作品，已经了解其中部分公开资料。'}),send:async()=>{sent++;return {ok:true}}})
 todos.update(children[0].id,'done');follow.queue(children[0],{ok:true,data:{info:{title:'方大同音乐专辑'}}})
 assert.equal(sent,0);assert.match((await follow.tick()).skipped,/等待同一原请求/)
 todos.update(children[1].id,'dismiss');todos.update(children[2].id,'dismiss')
 assert.equal((await follow.tick()).status,'sent');assert.equal(sent,1)
}))

test('管理中心双列折叠、关系权重和不可见按钮已设置可读颜色',()=>{
 const html=source('lib/management-console.html'),js=source('lib/management-console.js'),host=source('index.js')
 assert.match(html,/#panel-relationships #friend-relationships-list\{display:grid;grid-template-columns:repeat\(2/)
 assert.match(js,/relation-details/);assert.match(js,/relation-dimensions/)
 assert.match(js,/relationshipContribution/);assert.match(js,/waitingContribution/)
 assert.match(host,/relationshipContribution:ranked.relationshipContribution/)
 assert.match(html,/#owner-todo-followup-check\{background:/)
 assert.match(html,/#owner-todo-prev,#panel-life #owner-todo-next\{background:/)
 assert.match(html,/max-width:730px/)
})

for(const scenario of ['generation-model','generation-willingness','changed-child','read-return-generation'])test('dev57 child continuation '+scenario,()=>withDir(async dir=>{
 const todos=createOwnerTodoEngine({dataDir:dir,now:()=>at});const parent=todos.add({type:'search_videos',topic:'方大同',origin,sourceKey:'social-ai-read:verified'},{source:'recommendation'}).item
 const child=todos.add({type:'watch_video',bvid:BV[0],topic:'方大同',origin,parentTodoId:parent.id,sourceKey:`explore-watch:${parent.id}:${BV[0]}`},{source:'recommendation'}).item
 let generation=1,calls=0,reads=0,mutations=0,willingness=0
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,getConfig:()=>({masterEnabled:true,autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:4}),getLifeAccountTag:()=>'a'.repeat(16),getLifeAccountGeneration:()=>generation,getTodos:()=>todos.list({includeClosed:true,limit:500}),
  invokeModel:async()=>{calls++;if(scenario==='generation-model')generation++;return JSON.stringify({action:'execute_read',id:child.id})},
  recheckWillingness:async()=>{willingness++;if(scenario==='generation-willingness')generation++;if(scenario==='changed-child')todos.update(child.id,'dismiss');return {decision:'allow'}},
  executeRead:async()=>{reads++;if(scenario==='read-return-generation')generation++;return {ok:false}},updateTodo:async()=>{mutations++},reflect:async()=>({ok:true})})
 const result=await planner.considerChildren(parent.id);assert.equal(calls,1);assert.equal(reads,scenario==='read-return-generation'?1:0);assert.equal(willingness,scenario==='generation-model'?0:1);assert.equal(mutations,0);assert.equal(result.reason,scenario==='changed-child'?'child-changed':'life-decision-scope-changed')
}))

for(const scenario of ['model-edit','admission-edit','late-failure','ordinary-failure'])test('dev107 child original version '+scenario,()=>withDir(async dir=>{
 const todos=createOwnerTodoEngine({dataDir:dir,now:()=>at}),parent=todos.add({type:'search_videos',topic:'音乐',origin,sourceKey:'social-ai-read:verified'},{source:'recommendation'}).item
 const child=todos.add({type:'watch_video',bvid:BV[0],topic:'音乐',origin,parentTodoId:parent.id,sourceKey:`explore-watch:${parent.id}:${BV[0]}`},{source:'recommendation'}).item
 let calls=0,executed=0,willingness=0
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,getConfig:()=>({masterEnabled:true,autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:4}),getLifeAccountTag:()=>'a'.repeat(16),getTodos:()=>todos.list({includeClosed:true,limit:500}),
  invokeModel:async()=>{calls++;if(scenario==='model-edit')todos.update(child.id,'defer',{dueAt:at+60000,note:'主人新安排'});return JSON.stringify({action:'execute_read',id:child.id})},
  recheckWillingness:()=>{willingness++;return {decision:'allow'}},executeRead:async(id,{guard})=>{
   if(scenario==='admission-edit')todos.update(id,'defer',{dueAt:at+60000,note:'主人新安排'})
   const r=await todos.run(id,async()=>{executed++;return {ok:false,error:'fixture failed'}},{guard})
   if(scenario==='late-failure')todos.update(id,'dismiss')
   return r
  },updateTodo:(...args)=>todos.update(...args),reflect:async()=>({ok:true})})
 const result=await planner.considerChildren(parent.id),live=todos.list({includeClosed:true}).find(x=>x.id===child.id)
 assert.equal(calls,1);assert.equal(executed,scenario.endsWith('failure')?1:0)
 if(scenario.endsWith('edit')){assert.equal(result.reason,'child-changed');assert.equal(live.note,'主人新安排');assert.equal(live.attempts,0)}
 if(scenario==='model-edit')assert.equal(willingness,0)
 if(scenario==='late-failure')assert.equal(live.status,'dismissed')
 if(scenario==='ordinary-failure')assert.equal(live.status,'deferred')
}))

// Ordinary Life's accepted search has an existing internal, read-only child
// decision. It must not lose the independently retained thoughts of its fish.
for(const scenario of ['normal','generation','changed-child','invalid','bad-thought','stale-thought','legacy-reflect','disabled','restricted','legacy-receipt'])test('ordinary choice may read thoughts but verified search child loop never reads or updates them: '+scenario,()=>withDir(async dir=>{
 const {createLifeOpportunities}=await import('../lib/life-opportunities.mjs')
 const {discussionAccountTag}=await import('../lib/video-discussion-diagnostics.mjs')
 const cred={dedeuserid:'1234567',sessdata:'test'},account=discussionAccountTag(cred)
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>at})
 const original='我想了解不同乐器的音色',marker='以后想听听低音提琴'
 assert.equal(store.updateThoughts({accountTag:account,offered:[],updates:[{op:'retain',text:original}],isCurrent:()=>true}).ok,true)
 const old=store.retainedThoughts(account)[0]
 const todos=createOwnerTodoEngine({dataDir:dir,now:()=>at}),parent=todos.add({type:'search_videos',topic:'音乐',title:'了解音乐'},{source:'owner'}).item
 const config={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerDailyLimit:8,autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
 let children=[],calls=0,reads=0,generation=1,thoughtReads=0,childThoughtReads=null
 const prompts=[]
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>at,getConfig:()=>config,getLifeAccountTag:()=>account,getLifeAccountGeneration:()=>generation,getTodos:()=>todos.list({includeClosed:true,limit:500}),
  getRetainedThoughts:scope=>{thoughtReads++;return store.retainedThoughts(scope)},updateRetainedThoughts:request=>store.updateThoughts(request),
  executeRead:async(id,options)=>{const result=await todos.run(id,async()=>{
   reads++
   if(id===parent.id){children=BV.slice(0,2).map(bvid=>todos.add({type:'watch_video',bvid,topic:'音乐',title:'音乐作品',parentTodoId:parent.id,sourceKey:`explore-watch:${parent.id}:${bvid}`},{source:'owner'}).item);return {ok:true,data:{videos:children.map(x=>({bvid:x.bvid,title:x.title}))}}}
   assert.equal(id,children[0].id);return {ok:true,data:{bvid:children[0].bvid,viewDepth:'skim',info:{bvid:children[0].bvid,title:'音乐作品'}}}
  },options);return scenario==='legacy-receipt'&&id===parent.id?{ok:true}:result},updateTodo:(...args)=>todos.update(...args),recheckWillingness:()=>({decision:'allow'}),reflect:async()=>({ok:false}),
  invokeModel:async prompt=>{
   calls++;prompts.push(prompt)
   if(calls===1)return JSON.stringify({action:'execute_read',id:parent.id})
   if(calls===2)childThoughtReads=thoughtReads
   if(['restricted','legacy-receipt'].includes(scenario)){return JSON.stringify({action:'skip',intention_updates:[{op:'release',id:old.id}]})}
   if(calls===2){const updates=[{op:'retain',text:marker}]
    if(scenario==='generation')generation++
    if(scenario==='disabled')config.lifeAgentMode='shadow'
    if(scenario==='changed-child')todos.update(children[0].id,'dismiss')
    if(scenario==='bad-thought')updates.push({op:'release',id:'unoffered'})
    if(scenario==='stale-thought')store.updateThoughts({accountTag:account,offered:[old],updates:[{op:'revise',id:old.id,text:'暂时想了解木管乐器'}],isCurrent:()=>true})
    if(scenario==='legacy-reflect')return JSON.stringify({action:'reflect',intention_updates:updates})
    return JSON.stringify({action:'execute_read',id:scenario==='invalid'?'unoffered':children[0].id,intention_updates:updates})
   }
   assert.equal(calls,3)
   if(scenario==='normal'){return JSON.stringify({action:'skip',intention_updates:[{op:'revise',id:old.id,text:'我想先了解弦乐的声音'},{op:'release',id:'unoffered'}]})}
   return JSON.stringify({action:'skip'})
  }})
 const result=await planner.tick({force:true,...(scenario==='restricted'?{todosOnly:true}:{})})
 assert.equal(result.result,'done',JSON.stringify(result))
 const saved=store.retainedThoughts(account)
 assert.ok(prompts.length>=2)
 assert.equal(thoughtReads,childThoughtReads)
 assert.equal(thoughtReads>0,scenario!=='restricted')
 for(const [i,prompt] of prompts.entries()){assert.ok(!prompt.includes(marker));if(i===0&&scenario!=='restricted'){assert.ok(prompt.includes(original)&&prompt.includes(old.id));assert.match(prompt,/仅内部生活理解/)}else{assert.ok(!prompt.includes(original)&&!prompt.includes(old.id));assert.doesNotMatch(prompt,/intention_updates/)}}
 if(scenario==='disabled'){assert.equal(calls,3);assert.equal(reads,2)}
 if(scenario==='normal'){assert.equal(calls,3);assert.equal(reads,2);assert.deepEqual(saved.map(x=>x.text),[original]);assert.deepEqual(createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>at}).retainedThoughts(account),saved)}
 else{assert.deepEqual(saved.map(x=>x.text),[scenario==='stale-thought'?'暂时想了解木管乐器':original]);if(['generation','changed-child','invalid','restricted','legacy-receipt','legacy-reflect'].includes(scenario)){assert.equal(calls,2);assert.equal(reads,1)}else if(['bad-thought','stale-thought'].includes(scenario)){assert.equal(calls,3);assert.equal(reads,2)}}
}))
