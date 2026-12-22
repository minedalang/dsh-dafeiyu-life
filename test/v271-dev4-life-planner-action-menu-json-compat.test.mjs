import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runHostModelText} from '../lib/host-model-call.mjs'
import {LifeResourceAdmissionError} from '../lib/life-resource-scheduler.mjs'
import {systemHealthSnapshot} from '../lib/system-health-projection.mjs'
import {createAutonomousPlanner,parsePlannerDecisionObject,plannerActionMenu,validatePlannerDecision} from '../lib/autonomous-planner.mjs'

const NOW=Date.parse('2026-11-06T10:00:00Z')
const TAG='a'.repeat(16)
const TODO={id:'todo-read',type:'check_notifications',status:'open',title:'检查通知',createdAt:NOW-1000}
const config=()=>({masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerMinutes:30,
  autonomousPlannerDailyLimit:12,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24})
const inDir=async fn=>{const dir=mkdtempSync(join(tmpdir(),'dsh-action-menu-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}

function rig(dir,{model,rows=[TODO],scope=()=>TAG,opportunities=()=>[],events=()=>[],capabilities=()=>[],followups=()=>[],runFollowup=async()=>({ok:false})}={}){
  let calls=0,reads=0,updates=0
  let prompt=''
  const planner=createAutonomousPlanner({dataDir:dir,getConfig:config,getTodos:()=>rows,now:()=>NOW,
    getLifeAccountTag:scope,getLifeEvents:events,getLifeEventStatus:()=>({pending:0,videoStartsToday:0,lastVideoAt:0}),
    getLifeCapabilities:capabilities,getLifeOpportunities:opportunities,
    getTodoFollowupCandidates:followups,runTodoFollowup:runFollowup,
    invokeModel:async p=>{prompt=p;calls++;return model},executeRead:async()=>{reads++;return {ok:true}},
    updateTodo:async()=>{updates++},reflect:async()=>({ok:true})})
  return {planner,get calls(){return calls},get reads(){return reads},get updates(){return updates},get prompt(){return prompt}}
}

test('single fenced JSON is safe; prose, multiple objects and size overrun are never salvaged',()=>{
  const rows=[TODO]
  for(const content of ['{"action":"skip"}','```json\n{"action":"skip"}\n```','```\r\n{"action":"skip"}\r\n```']){
    assert.equal(validatePlannerDecision(content,rows).action,'skip')
    assert.equal(validatePlannerDecision(content,rows).invalid,undefined)
  }
  for(const text of ['Here: {"action":"skip"}','```json\n{"action":"skip"}\n```\n谢谢',
    '{"action":"skip"}{"action":"execute_read","id":"todo-read"}',
    '```json\n{"action":"skip"}\n```\n```json\n{"action":"execute_read"}\n```',
    ' '.repeat(4097)]){
    assert.equal(validatePlannerDecision(text,rows).diagnosticCode,'model-json-invalid')
  }
  assert.equal(parsePlannerDecisionObject('```json\n[]\n```').error,'model-response-shape')
  assert.equal(validatePlannerDecision('```json\n{"action":"execute_read","id":"fake"}\n```',rows).diagnosticCode,'model-target-invalid')
  assert.equal(validatePlannerDecision('```json\n{"action":"send_dm","id":"todo-read"}\n```',rows).diagnosticCode,'model-action-unknown')
})

test('menu does not advertise unrelated actions, and exact IDs/BV/capability are scoped to their own action',()=>{
  const base=plannerActionMenu({candidates:[TODO],opportunities:[{id:'op1',source:'discussion-read'}],canReflect:false})
  assert.deepEqual(base.map(x=>x.action),['skip','execute_read','defer','dismiss','inspect_opportunity'])
  assert.deepEqual(base.find(x=>x.action==='defer').ids,['todo-read','op1'])
  assert.equal(base.some(x=>x.action==='consider_social'||x.action==='use_capability'||x.action==='reflect'),false)
  const menu=plannerActionMenu({intents:[{id:'int1',status:'ready',selectedBvid:'BVabcdefghij',videos:[{bvid:'BVabcdefghij'}]}],
    lifeEvents:[{id:'social1',kind:'dm-received'},{id:'video1',kind:'manual-wake'}],
    lifeSkills:[{id:'bilibili.video-agent'}],videoEligible:true,canReflect:true})
  assert.deepEqual(menu.find(x=>x.action==='inspect_exploration').targets,[{id:'int1',bvids:['BVabcdefghij']}])
  assert.deepEqual(menu.find(x=>x.action==='consider_social').ids,['social1'])
  assert.deepEqual(menu.find(x=>x.action==='use_capability').capabilities,['bilibili.video-agent'])
  assert.ok(menu.some(x=>x.action==='reflect'))
})

test('fenced valid model choice executes one allowed read with one charged model call',()=>inDir(async dir=>{
  const x=rig(dir,{model:'```json\n{"action":"execute_read","id":"todo-read","reason":"想先看看通知"}\n```'})
  const out=await x.planner.tick({force:true})
  assert.equal(out.ok,true)
  assert.equal(out.action,'execute_read');assert.equal(out.result,'done')
  assert.equal(x.calls,1);assert.equal(x.reads,1);assert.equal(x.planner.status().runs,1)
  const menu=JSON.parse(x.prompt.split('【本轮真正允许的动作和精确目标（这些只是候选，执行仍要后端重新核验）】\n')[1].split('\n')[0])
  assert.deepEqual(menu.map(x=>x.action),['skip','execute_read','defer','dismiss'])
  assert.deepEqual(menu[1].choices,[{id:'todo-read'}]);assert.equal(menu[1].ids,undefined)
  assert.ok(!x.prompt.includes('"action":"use_capability"'))
}))

test('完成回访与普通 Life 候选共用一次 Planner 决策，执行后沿用原事务发送器',()=>inDir(async dir=>{
  const id='f'.repeat(64),privateTopic='PRIVATE_FOLLOWUP_TOPIC';let dispatched=0,dispatchArgs=null
  const x=rig(dir,{rows:[],model:JSON.stringify({action:'followup_todo',id,reason:'这次值得自然回应'}),
    followups:()=>[{id,social:true,channel:'comment',uid:'210228238',subject:privateTopic}],
    runFollowup:async args=>{dispatched++;dispatchArgs=args;return {ok:true,status:'sent'}}})
  const out=await x.planner.tick({force:true})
  assert.equal(out.action,'followup_todo');assert.equal(out.result,'todo-followup-sent')
  assert.equal(x.calls,1);assert.equal(dispatched,1);assert.equal(dispatchArgs.candidateId,id);assert.equal(dispatchArgs.isCurrent(),true)
  assert.match(x.prompt,/\"action\":\"followup_todo\"/);assert.match(x.prompt,new RegExp(id))
  assert.match(x.prompt,/其他原请求者/);assert.match(x.prompt,/评论/)
  assert.doesNotMatch(x.prompt,/210228238|PRIVATE_FOLLOWUP_TOPIC/)
}))

test('Life 选择休息时不触碰待回访账本、不消耗回访预算',()=>inDir(async dir=>{
  const id='e'.repeat(64);let dispatched=0
  const x=rig(dir,{rows:[],model:JSON.stringify({action:'skip',reason:'现在想休息'}),
    followups:()=>[{id,social:false,channel:'dm'}],
    runFollowup:async()=>{dispatched++;return {ok:true,status:'sent'}}})
  const out=await x.planner.tick({force:true})
  assert.equal(out.action,'skip');assert.equal(x.calls,1);assert.equal(dispatched,0)
  assert.match(x.prompt,new RegExp(id))
}))

test('untrusted prose and fabricated action do not execute or re-invoke the model',()=>inDir(async dir=>{
  const x=rig(dir,{model:'这个回答好像可以：{"action":"execute_read","id":"todo-read"}'})
  const out=await x.planner.tick({force:true})
  assert.equal(out.result,'invalid-decision')
  assert.equal(out.diagnosticCode,'model-json-invalid')
  assert.equal(x.calls,1);assert.equal(x.reads,0);assert.equal(x.updates,0)
  assert.equal(x.planner.status().runs,1)
}))

test('an unknown target in fenced JSON is rejected with no write or tool call',()=>inDir(async dir=>{
  const x=rig(dir,{model:'```json\n{"action":"execute_read","id":"invented"}\n```'})
  const out=await x.planner.tick({force:true})
  assert.equal(out.result,'invalid-decision');assert.equal(out.diagnosticCode,'model-target-invalid')
  assert.equal(x.reads,0);assert.equal(x.updates,0)
}))


test('自主延期兴趣仅作为原机会候选，模型可以休息而不执行或建立待办',()=>inDir(async dir=>{
 const id='0123456789abcdef01234567';const x=rig(dir,{model:'{"action":"skip"}',rows:[],opportunities:()=>[{id,source:'owner-shared-bili-link',status:'pending',kind:'video',deferredGoal:'observe_video',at:new Date(NOW-5000).toISOString()}]});
 const out=await x.planner.tick({force:true});assert.equal(out.action,'skip');assert.equal(x.calls,1);assert.equal(x.reads,0);assert.equal(x.updates,0);
 assert.match(x.prompt,/"deferredGoal":"observe_video"/);const menu=JSON.parse(x.prompt.split('【本轮真正允许的动作和精确目标（这些只是候选，执行仍要后端重新核验）】\n')[1].split('\n')[0]);
 assert.deepEqual(menu.find(v=>v.action==='inspect_shared_link').choices,[{id}]);assert.equal(menu.some(v=>v.action==='execute_read'||v.action==='talk_to_owner'),false);
}));


test('dev47 延期观察原意愿进入真实 Episode 子决策，但不强制观察、不触发外发',()=>inDir(async dir=>{
 const id='0123456789abcdef01234567',bvid='BV1abcde1234',prompts=[];let reads=0,pauses=0
 const row={id,source:'inspected-opportunity',sourceId:'friend-shared-bili-link:'+id,status:'inspected',selectedBvid:bvid,selectedTitle:'已核验公开视频',metadataAt:NOW-1000,expiresAt:NOW+60000,nextAt:NOW-1000,episodeSteps:1,episodeMaxSteps:5,visitedBvids:[bvid],deferredGoal:'observe_video'}
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>({...config(),visionEnabled:true}),getTodos:()=>[],now:()=>NOW,getLifeAccountTag:()=>TAG,
  getLifeIntentions:()=>[row],pauseLifeExploration:(target,ms,scope)=>{assert.equal(target,id);assert.equal(ms,3600000);assert.equal(scope,TAG);pauses++;return {ok:true}},canLifeObserveVideo:()=>true,executeLifeVideoObservation:async()=>{reads++;return {ok:false}},
  invokeModel:async p=>{prompts.push(p);return JSON.stringify(prompts.length===1?{action:'resume_episode',id,reason:'想继续之前的探索'}:{action:'stop',stopReasonCode:'later'})},
  executeRead:async()=>{reads++;return {ok:false}},updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick();assert.equal(result.action,'resume_episode');assert.equal(result.continuation.reason,'fish-chose-later');assert.equal(reads,0);assert.equal(pauses,1)
 assert.equal(prompts.length,2);assert.match(prompts[0],/"deferredGoal":"observe_video"/);assert.match(prompts[1],/【原自主延期意愿】/);assert.match(prompts[1],/"goal":"observe_video","bvid":"BV1abcde1234"/);assert.doesNotMatch(prompts[1],/friend-shared-bili-link:/)
}))

// Real Planner path: model chooses a public recall, then changes search or
// chooses another action based on actual output, without a new Episode step.
for(const scenario of ['repeat-miss','duplicate','revoked','private','scope-changed','disabled','episode-changed','unavailable','continue-read','last-budget'])test('dev48 Life public recall '+scenario,()=>inDir(async dir=>{
 const id='0123456789abcdef01234567',bvid='BV1abcde1234',other='BV1abcde5678',prompts=[],queries=[];let valid=true,scope=TAG,active=true,observations=0,visualCalls=0,pauses=0,creatorCalls=0
 const row={id,source:'inspected-opportunity',sourceId:'friend-shared-bili-link:'+id,status:'inspected',selectedBvid:bvid,selectedTitle:'当前公开视频',metadataAt:NOW-1000,expiresAt:NOW+60000,nextAt:NOW-1000,episodeSteps:1,episodeMaxSteps:5,visitedBvids:[bvid],deferredGoal:'observe_video'}
 const cfg=()=>({...config(),visionEnabled:true,...(scenario==='last-budget'?{autonomousPlannerDailyLimit:2}:{})})
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:cfg,getTodos:()=>[],now:()=>NOW,getLifeAccountTag:()=>scope,
  getLifeIntentions:()=>[row],canLifeRecallPublicVideo:()=>active&&scenario!=='disabled',validateLifeVideoMemory:()=>valid,
  getRecentLifeVideoMemory:async opts=>{assert.equal(opts.accountTag,TAG);assert.equal(opts.recentFallback,false);queries.push(opts.queries);if(scenario==='scope-changed')scope='b'.repeat(16);if(scenario==='episode-changed')row.status='abandoned';if(scenario==='unavailable')return null;if(queries.length===2)return [];return [{bvid:other,title:'旧观察测试证据',sceneNotes:['旧场景线索'],recallRoute:'direct',...(scenario==='private'?{visibility:'private-session'}:{})}]},
  executeCreatorSpace:async target=>{assert.equal(target,bvid);creatorCalls++;return {ok:true}},inspectLifeCreatorSpace:()=>{row.episodeSteps++;row.creatorExploredBvids=[bvid];return {ok:true}},
  observeLifeVideoMemory:()=>{observations++},pauseLifeExploration:()=>{pauses++;return {ok:true}},canLifeObserveVideo:()=>true,executeLifeVideoObservation:async()=>{visualCalls++;return {ok:false}},
  invokeModel:async p=>{prompts.push(p);if(prompts.length===1)return JSON.stringify({action:'resume_episode',id,reason:'继续探索'});
    if(prompts.length===2){if(['disabled','last-budget'].includes(scenario)){assert.doesNotMatch(p.split('当前合法行动菜单：').at(-1),/"action":"recall_public_experience"/);return JSON.stringify({action:'stop',stopReasonCode:'rest'})}return JSON.stringify({action:'recall_public_experience',id,recallQueries:['旧场景']})}
    assert.match(p,/【本次自主回忆工具回执】/);if(scenario==='unavailable'){assert.match(p,/unavailable/);assert.doesNotMatch(p,/旧观察测试证据/);return JSON.stringify({action:'stop',stopReasonCode:'later'})}assert.match(p,/旧观察测试证据/)
    if(scenario==='continue-read')return JSON.stringify({action:'inspect_creator_space',id})
    if(scenario==='revoked'){valid=false;return JSON.stringify({action:'observe_video',id,bvid,viewDepth:'standard'})}
    if(prompts.length===3)return JSON.stringify({action:'recall_public_experience',id,recallQueries:[scenario==='duplicate'?'旧场景':'另一个线索']})
    assert.match(p,/not-found/);assert.doesNotMatch(p.split('\u5f53\u524d\u5408\u6cd5\u884c\u52a8\u83dc\u5355\uff1a').at(-1),/"action":"recall_public_experience"/);return JSON.stringify({action:'stop',stopReasonCode:'later'})},
  executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick();assert.equal(result.action,'resume_episode');assert.equal(visualCalls,0);assert.equal(result.continuation.executed,scenario==='continue-read'?1:0);assert.equal(row.episodeSteps,scenario==='continue-read'?2:1)
 if(scenario==='repeat-miss'){assert.deepEqual(queries,[['旧场景'],['另一个线索']]);assert.equal(prompts.length,4);assert.equal(pauses,1);assert.equal(observations,1);assert.equal(result.continuation.reason,'fish-chose-later')}
 else if(scenario==='duplicate'){assert.equal(queries.length,1);assert.equal(result.continuation.reason,'public-recall-duplicate-or-budget')}
 else if(['disabled','last-budget'].includes(scenario)){assert.equal(queries.length,0);assert.equal(pauses,1)}
 else if(scenario==='unavailable'){assert.equal(queries.length,1);assert.equal(pauses,1);assert.equal(observations,0);assert.equal(result.continuation.reason,'fish-chose-later')}
 else if(scenario==='continue-read'){assert.equal(queries.length,1);assert.equal(creatorCalls,1);assert.equal(observations,1);assert.equal(result.continuation.reason,'no-new-public-evidence')}
 else{assert.equal(queries.length,1);assert.equal(pauses,0);assert.equal(result.continuation.reason,'public-recall-evidence-changed');if(scenario!=='revoked')assert.equal(prompts.length,2)}
}))

test('dev48 public recall validates offered exact episode and parameters without granting arbitrary scope',async()=>{
 const {parseContinuationDecision}=await import('../lib/life-continuation.mjs');const id='0123456789abcdef01234567';const menu=[{action:'recall_public_experience',id}]
 const parse=x=>parseContinuationDecision(JSON.stringify(x),menu);const base={action:'recall_public_experience',id,recallQueries:['主题']}
 assert.equal(parse(base).action,'recall_public_experience')
 for(const bad of [{id:'other'},{scope:'owner'},{bvid:'BV1abcde1234'},{recallQueries:['https://example.com']},{recallQueries:[]},{recallQueries:['aa','bb','cc','dd']},{recallQueries:{q:'topic'}}])assert.equal(parse({...base,...bad}).action,'stop')
 assert.equal(parseContinuationDecision(JSON.stringify(base),[]).action,'stop')
})

// Registered route names share a read gateway, not their authorization/domain.
test('dev49 shared read registry rejects cross-scene routes, writes and revoked scopes',async()=>{
 const {registeredLifeRead,executeRegisteredLifeRead}=await import('../lib/life-agent-read-runtime.mjs');let calls=0,current=true
 const run=(scene,actions,read=async()=>{calls++;return {ok:true}})=>executeRegisteredLifeRead({scene,actions,isCurrent:()=>current,read})
 assert.equal(registeredLifeRead('social','read_memory').kind,registeredLifeRead('episode','recall_public_experience').kind)
 assert.equal(registeredLifeRead('episode','inspect_creator_space').kind,'public_person')
 for(const [scene,actions] of [['episode',['read_owner_todos']],['social',['inspect_creator_space']],['episode',['comment_video']],['social',['read_memory','send_dm']],['episode',['inspect_creator_space','inspect_video_discussion']],['social',[]],['social',['read_memory','read_memory']],['other',['read_memory']]]){
  assert.deepEqual(await run(scene,actions),{ok:false,reason:'life-read-not-registered'})
 }
 assert.equal(calls,0);assert.deepEqual(await run('social',['read_memory','read_history']),{ok:true,value:{ok:true}})
 const changed=await run('episode',['inspect_creator_space'],async()=>{calls++;current=false;return {ok:true,private:'not delivered'}})
 assert.deepEqual(changed,{ok:false,reason:'life-read-scope-changed'});assert.equal(calls,2)
 assert.deepEqual(await run('episode',['inspect_creator_space']),{ok:false,reason:'life-read-scope-changed'});assert.equal(calls,2)
})

// Real Planner I/O changes the canonical scope/target in place before returning.
// No success OR failure receipt is allowed to settle into the changed episode.
for(const scenario of ['creator-disabled','creator-source-changed','creator-error-after-revoke','discussion-revoked','metadata-removed','home-disabled','person-revoked','creator-account-changed'])test('dev49 registered Episode read rejects stale result '+scenario,()=>inDir(async dir=>{
 const id='0123456789abcdef01234567',personId='abcdef0123456789abcdef01',bvid='BV1abcde1234',other='BV1abcde5678',prompts=[]
 let scope=TAG,enabled=true,homeEnabled=true,reads=0,settled=0
 const person={id:personId,source:'public-person-observation',personKey:'public-person',eligible:true}
 const row={id,source:scenario==='home-disabled'?'home-browse':'inspected-opportunity',sourceId:'original',status:'inspected',selectedBvid:bvid,selectedTitle:'当前公开视频',metadataAt:NOW-1000,expiresAt:NOW+60000,nextAt:NOW-1000,episodeSteps:1,episodeMaxSteps:5,visitedBvids:[bvid],videos:[{bvid:other,title:'后续视频'}],commenterPersonIds:[personId]}
 const actions={'discussion-revoked':'inspect_video_discussion','metadata-removed':'inspect_exploration','home-disabled':'browse_home_more','person-revoked':'inspect_commenter_works'}
 const action=actions[scenario]||'inspect_creator_space'
 const change=()=>{reads++;switch(scenario){case 'creator-disabled':case 'creator-error-after-revoke':enabled=false;break;case 'creator-source-changed':row.sourceId='replacement';break;case 'discussion-revoked':row.discussionReadBvids=[bvid];break;case 'metadata-removed':row.videos=[];break;case 'home-disabled':homeEnabled=false;break;case 'person-revoked':person.eligible=false;break;case 'creator-account-changed':scope='b'.repeat(16);break}if(scenario==='creator-error-after-revoke')throw Error('read failed after cancellation')}
 const settle=()=>{settled++;return {ok:true}}
 const changeWithGuard=isCurrent=>{assert.equal(typeof isCurrent,'function');assert.equal(isCurrent(),true);change();assert.equal(isCurrent(),false)}
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>({...config(),masterEnabled:enabled,homeRecommendationsEnabled:homeEnabled}),getTodos:()=>[],now:()=>NOW,getLifeAccountTag:()=>scope,getLifeIntentions:()=>[row],getLifeOpportunities:()=>[person],
  executeCreatorSpace:async(_bv,isCurrent)=>{changeWithGuard(isCurrent);return {ok:true}},inspectLifeCreatorSpace:settle,failLifeCreatorRead:settle,
  executeVideoDiscussion:async(_bv,_scope,isCurrent)=>{changeWithGuard(isCurrent);return {ok:true,verified:true,bvid,count:0,comments:[]}},inspectLifeVideoDiscussion:settle,
  executeOpportunityRead:async(_bv,isCurrent)=>{changeWithGuard(isCurrent);return {ok:true,bvid:other,title:'后续视频'}},completeLifeExploration:settle,failLifeExploration:settle,
  executeLifeHomeMore:async()=>{change();return {ok:true}},recordLifeHomeMore:settle,
  executePublicPersonPortfolio:async(_key,_scope,isCurrent)=>{changeWithGuard(isCurrent);return {ok:true,personKey:'public-person'}},beginPublicPersonExploration:settle,
  invokeModel:async p=>{prompts.push(p);if(prompts.length===1)return JSON.stringify({action:'resume_episode',id});
    assert.match(p,/【当前注册只读能力】/);const menu=JSON.parse(p.split('当前合法行动菜单：').at(-1).split('\n')[0]);assert.ok(menu.some(x=>x.action===action));
    return JSON.stringify({action,id,...(action==='inspect_exploration'?{bvid:other}:action==='inspect_video_discussion'?{bvid}:action==='inspect_commenter_works'?{personId}:{})})},
  executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
 const out=await planner.tick();assert.equal(out.action,'resume_episode');assert.equal(reads,1);assert.equal(settled,0);assert.equal(prompts.length,2);assert.equal(out.continuation.executed,0)
 assert.equal(out.continuation.reason,scenario==='creator-account-changed'?'account-changed':'life-read-scope-changed')
}))

// dev.52: the native host still owns the main Session loop; its actual read
// adapters share the registry and scope fence, not social or write authority.
test('dev52 main read inventory and gateway isolate scene, writes and stale scope',async()=>{
 const {registeredLifeRead,registeredLifeReads,executeRegisteredLifeRead}=await import('../lib/life-agent-read-runtime.mjs')
 assert.deepEqual(['social','episode','main-session'].map(s=>registeredLifeReads(s).length),[24,9,33])
 for(const scene of ['social','episode','main-session'])assert.equal(new Set(registeredLifeReads(scene).map(x=>x.action)).size,registeredLifeReads(scene).length)
 let current=true,calls=0
 const run=(actions,read=async()=>{calls++;return {verified:true}})=>executeRegisteredLifeRead({scene:'main-session',actions,isCurrent:()=>current,read})
 for(const action of ['read_memory','observe_video','bili_reply','bili_video_like','dafeiyu_share_observation','dafeiyu_remember','bili_watch_video','dafeiyu_todo_execute'])assert.equal((await run([action])).reason,'life-read-not-registered')
 assert.equal((await run(['bili_search','bili_comments'])).reason,'life-read-not-registered');assert.equal(calls,0)
 assert.deepEqual(await run(['bili_search']),{ok:true,value:{verified:true}})
 assert.equal((await run(['dafeiyu_life_recall'],async()=>{calls++;current=false;return {private:'not delivered'}})).reason,'life-read-scope-changed')
 assert.equal((await run(['dafeiyu_todo_list'])).reason,'life-read-scope-changed');assert.equal(calls,2)
 assert.equal(registeredLifeRead('episode','bili_search'),null)
 assert.ok(registeredLifeRead('main-session','bili_user_dynamics'));assert.ok(registeredLifeRead('social','read_owner_public_creator_dynamics'));assert.equal(registeredLifeRead('episode','bili_user_dynamics'),null);assert.equal(registeredLifeRead('social','bili_user_dynamics'),null)
})


test('dev53 registry groups shared semantics without granting aliases or autonomous writes in social/main scenes',async()=>{
 const {registeredLifeTool,registeredLifeTools,registeredLifeWrite,registeredLifeRead,executeRegisteredLifeWrite}=await import('../lib/life-agent-read-runtime.mjs')
 assert.deepEqual(['social','episode','main-session'].map(s=>registeredLifeTools(s).length),[24,16,33])
 for(const [social,episode,main] of [['read_memory','recall_public_experience','dafeiyu_life_recall'],['read_video','inspect_exploration','bili_video_info'],['read_hot_comments','inspect_video_discussion','bili_comments'],['read_public_person','inspect_creator_space','bili_user_videos']]){
   assert.equal(registeredLifeTool('social',social).capability,registeredLifeTool('episode',episode).capability)
   assert.equal(registeredLifeTool('social',social).capability,registeredLifeTool('main-session',main).capability)
   assert.equal(registeredLifeTool('social',main),null)
 }
 const names=['like_video','collect_video','follow_creator','comment_video','comment_meme','unfollow_creator','delete_folder']
 assert.deepEqual(registeredLifeTools('episode').filter(x=>x.risk==='write').map(x=>x.action),names)
 for(const action of names){
   assert.equal(registeredLifeRead('episode',action),null)
   assert.equal(registeredLifeWrite('main-session',action),null)
   assert.equal(registeredLifeWrite('social',action),null)
 }
 let calls=0,current=true
 const run=(scene,action,isCurrent=()=>current)=>executeRegisteredLifeWrite({scene,action,isCurrent,write:async()=>{calls++;current=false;return {ok:true,status:'verified'}}})
 assert.equal((await run('social','like_video')).code,'life-write-not-registered')
 assert.equal((await run('episode','observe_video')).code,'life-write-not-registered')
 assert.equal((await run('episode','like_video',()=>{throw Error('guard failed')})).attempted,false)
 assert.deepEqual(await run('episode','like_video'),{ok:true,status:'verified'},'already-dispatched result must settle even when authorization changes')
 assert.equal((await run('episode','like_video')).attempted,false);assert.equal(calls,1)
})

// The same role gets fresh life context even before any focus menu exists.
// Explicit memory reads remain optional; changing mood is not an action gate.
test('dev54 ordinary Episode uses fresh state and interests on each choice without automatic historical expansion',()=>inDir(async dir=>{
 const id='0123456789abcdef01234567',bvid='BV1abcde1234',other='BV1abcde5678',prompts=[],worldReads=[]
 let state={ok:true,enabled:true,mood:'curious',energy:62,sociality:49,curiosity:81,history:[{preview:'private-emotion-cause'}]},topic='第一份兴趣',reads=0,pauses=0
 const row={id,source:'inspected-opportunity',sourceId:'friend-shared-bili-link:'+id,status:'inspected',selectedBvid:bvid,selectedTitle:'当前公开视频',metadataAt:NOW-1000,expiresAt:NOW+60000,nextAt:NOW-1000,episodeSteps:1,episodeMaxSteps:5,visitedBvids:[bvid]}
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>({...config(),visionEnabled:false}),getTodos:()=>[],now:()=>NOW,getLifeAccountTag:()=>TAG,
  getLifeIntentions:()=>[row],getLifeState:()=>state,getLifeWorldEvidence:opts=>{worldReads.push(opts.includeMemories);return {interests:[{topic,stage:'growing'}],episodes:[{kind:'watch',stage:'clear',bvid:other,summary:'unrequested-history-marker'}]}},
  getLifeVoice:()=> '同一角色人格',canLifeRecallPublicVideo:()=>true,validateLifeVideoMemory:()=>true,
  getRecentLifeVideoMemory:async opts=>{if(opts.recentFallback!==false)return [];reads++;state={...state,mood:'tired',energy:9,curiosity:17};topic='更新后的兴趣';return [{bvid:other,title:'模型自主选择的旧观察',sceneNotes:['真实旧观察'],recallRoute:'direct'}]},
  observeLifeVideoMemory:()=>{},pauseLifeExploration:()=>{pauses++;return {ok:true}},
  invokeModel:async p=>{prompts.push(p);assert.doesNotMatch(p,/private-emotion-cause/);if(prompts.length===1)return JSON.stringify({action:'resume_episode',id});
    assert.doesNotMatch(p,/unrequested-history-marker/);assert.match(p,/同一角色人格/);
    if(prompts.length===2){assert.match(p,/第一份兴趣/);assert.match(p,/"energy":62/);assert.match(p,/"sociality":49/);return JSON.stringify({action:'recall_public_experience',id,recallQueries:['旧场景']})}
    assert.match(p,/更新后的兴趣/);assert.match(p,/"energy":9/);assert.match(p,/模型自主选择的旧观察/);return JSON.stringify({action:'stop',stopReasonCode:'rest'})},
  executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick();assert.equal(result.action,'resume_episode');assert.equal(result.continuation.reason,'fish-chose-rest');assert.equal(pauses,1);assert.equal(reads,1);assert.equal(row.episodeSteps,1);assert.deepEqual(worldReads,[undefined,false,false]);assert.equal(prompts.length,3)
}))

test('dev54 disabled state is not projected as actual emotion in initial or continuation decision',()=>inDir(async dir=>{
 const id='0123456789abcdef01234567',bvid='BV1abcde1234',prompts=[];let reads=0
 const row={id,source:'inspected-opportunity',sourceId:'friend-shared-bili-link:'+id,status:'inspected',selectedBvid:bvid,selectedTitle:'当前视频',metadataAt:NOW-1000,expiresAt:NOW+60000,nextAt:NOW-1000,episodeSteps:1,episodeMaxSteps:5,visitedBvids:[bvid]}
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:config,getTodos:()=>[],now:()=>NOW,getLifeAccountTag:()=>TAG,getLifeIntentions:()=>[row],getLifeState:()=>({enabled:false,energy:1,mood:'sad'}),
  canLifeObserveVideo:()=>false,executeCreatorSpace:async()=>{reads++;return {ok:true}},inspectLifeCreatorSpace:()=>{row.episodeSteps++;row.creatorExploredBvids=[bvid];return {ok:true}},
  invokeModel:async p=>{prompts.push(p);assert.match(p,/"lifeState":\{"status":"disabled"\}/);assert.doesNotMatch(p,/"energy":1|"mood":"sad"/);return JSON.stringify({action:prompts.length===1?'resume_episode':'inspect_creator_space',id})},
  executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
 const result=await planner.tick();assert.equal(result.action,'resume_episode');assert.equal(reads,1);assert.equal(row.episodeSteps,2);assert.equal(prompts.length,2)
}))

// dev.55: real planner + original opportunity ledger, no synthetic TODOs.
const {createLifeOpportunities,normalizeLifePublicTopic}=await import('../lib/life-opportunities.mjs')
function topicRig(dir,{answers=[],scenario='',rows=[],daily=12,mode='active',shouldYieldContinuation=()=>false,onSearch=()=>{},thoughts=false}={}){
 let clock=NOW,gen=0,allowed=true;const prompts=[],reads=[],memories=[],episodes=[],updates=[]
 const life=createLifeOpportunities({stateDir:dir,getCredential:()=>({}),getAccountTag:()=>TAG,now:()=>clock})
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock,getConfig:()=>({...config(),autonomousPlannerDailyLimit:daily,lifeAgentMode:mode}),getTodos:()=>rows,getLifeAccountTag:()=>TAG,getLifeAccountGeneration:()=>gen,
   ...(thoughts?{getRetainedThoughts:scope=>life.retainedThoughts(scope),updateRetainedThoughts:request=>life.updateThoughts(request)}:{}),
   shouldYieldContinuation,getLifeVoice:()=> 'PRIVATE_OUTER_MARKER',getLifeState:()=>({energy:33,mood:'curious',private:'PRIVATE_STATE_MARKER'}),getLifeIntentions:()=>life.continuations(),getActiveLifeIntentionReservations:()=>life.intentions({includeClosed:true,limit:20}),getLifeIntentionCues:()=>life.explorationCues(),
   canLifeSearchPublicTopic:()=>allowed,publicTopicAvailable:(...a)=>life.publicTopicAvailable(...a),beginLifePublicTopic:(...a)=>life.beginPublicTopicExploration(...a),refineLifePublicTopic:(...a)=>life.refinePublicTopicExploration(...a),pauseLifeExploration:(...a)=>life.pauseExploration(...a),
   executeLifePublicTopicSearch:async(topic,scope,generation,current)=>{assert.equal(scope,TAG);assert.equal(generation,gen);assert.equal(current(),true);reads.push(topic);await onSearch();if(scenario==='read-revoked')allowed=false;if(scenario==='read-generation')gen++;return {ok:scenario!=='api-error',topic:scenario==='mismatched'?'不匹配主题':topic,videos:(scenario==='empty'||scenario==='refine-empty'&&reads.length===2)?[]:[{bvid:reads.length===1?'BV1abcde1234':'BV1abcde5678',title:'真实公开候选'+reads.length}]}},
   invokeModel:async p=>{prompts.push(p);if(scenario==='model-generation'&&prompts.length===2)gen++;const answer=answers.shift();return JSON.stringify(typeof answer==='function'?await answer(life,p):answer||{action:'skip',stopReasonCode:'rest'})},
   onVerifiedRead:proof=>{memories.push(proof);return {ok:true}},onEpisodeAction:proof=>{episodes.push(proof);return {ok:true}},executeRead:async()=>({ok:false}),updateTodo:async(...a)=>{updates.push(a);return {ok:true}},reflect:async()=>({ok:false})})
 return {planner,life,prompts,reads,memories,episodes,updates,advance:ms=>{clock+=ms},clock:()=>clock,answers}
}
const entryChoice={action:'search_public_topic'},newTopic={action:'search',topic:'鸟类翅膀绘画'},later={action:'stop',stopReasonCode:'later',resumeAfterMinutes:35}
test('dev55 no existing cue: original ledger search, refine, postpone and resume with both public topics',()=>inDir(async dir=>{
 const x=topicRig(dir,{answers:[entryChoice,newTopic,(life,p)=>{assert.match(p,/鸟类翅膀绘画/);return {action:'search_public_topic',id:life.continuations()[0].id}}, {action:'search',topic:'鸟类飞行结构'},later]})
 const out=await x.planner.tick();assert.equal(out.action,'search_public_topic',JSON.stringify(out));assert.equal(out.result,'verified-search-results',JSON.stringify(out));assert.deepEqual(x.reads,['鸟类翅膀绘画','鸟类飞行结构']);assert.equal(x.updates.length,0)
 const rows=x.life.intentions({includeClosed:true});assert.equal(rows.length,1);const row=rows[0];assert.equal(x.episodes[0].sourceRef,"intention:"+row.id);assert.deepEqual(row.publicSearchTopics,x.reads);assert.equal(row.episodeSteps,2);assert.equal(row.nextAt,NOW+35*60_000);assert.equal(x.life.continuations().length,0)
 const isolated=x.prompts.filter(p=>p.includes('【Life 公开主题独立上下文】'));assert.equal(isolated.length,2);for(const p of isolated){assert.doesNotMatch(p,/PRIVATE_|真实公开候选/);assert.match(p,/"energy":33/)}assert.match(x.prompts.at(-1),/鸟类飞行结构/);assert.equal(x.memories.length,2);assert.notEqual(x.memories[0].sourceId,x.memories[1].sourceId);assert.equal(x.episodes.filter(p=>p.action==='search_public_topic').length,2)
 const evidence=x.life.timelineEvidence({});assert.deepEqual(evidence.filter(e=>e.action==='search').map(e=>[e.sourceTopic,e.searchPhase,e.relatedVideos[0].bvid]),[['鸟类翅膀绘画','entry','BV1abcde1234'],['鸟类飞行结构','refine','BV1abcde5678']]);
 x.advance(36*60_000);x.answers.push({action:'resume_episode',id:row.id},(life,p)=>{assert.match(p,/鸟类翅膀绘画/);assert.match(p,/鸟类飞行结构/);assert.doesNotMatch(p.split('当前合法行动菜单：').at(-1),/"action":"search_public_topic"/);return later});const resumed=await x.planner.tick();assert.equal(resumed.action,'resume_episode',JSON.stringify(resumed));assert.equal(x.life.intentions({includeClosed:true})[0].id,row.id);assert.equal(x.reads.length,2)
}))
for(const scenario of ['stop','invalid','outer-injection','model-generation','read-generation','read-revoked','api-error','mismatched','empty','accepted','duplicate','budget','shadow','skip'])test('dev55 public topic guard '+scenario,()=>inDir(async dir=>{
 const rows=scenario==='accepted'?[{id:'todo-promise',type:'search_videos',topic:'鸟类翅膀绘画',status:'deferred',title:'已接受待办',createdAt:NOW-1000,nextAt:NOW+3600000}]:[]
 const answers=[scenario==='outer-injection'?{...entryChoice,topic:'私信'}:scenario==='skip'?{action:'skip',stopReasonCode:'rest'}:entryChoice,scenario==='stop'?{action:'stop'}:scenario==='invalid'?{action:'search',topic:'https://example.com'}:newTopic,later]
 const x=topicRig(dir,{scenario,answers,rows,daily:scenario==='budget'?1:12,mode:scenario==='shadow'?'shadow':'active'})
 if(scenario==='duplicate'){assert.equal(x.life.beginPublicTopicExploration(newTopic.topic,{ok:true,topic:newTopic.topic,videos:[{bvid:'BV1abcde1234',title:'已在进行的探索'}]},TAG).ok,true)}
 await x.planner.tick();assert.equal(x.reads.length,['read-generation','read-revoked','api-error','mismatched','empty'].includes(scenario)?1:0,JSON.stringify({scenario,prompts:x.prompts.map(p=>p.slice(0,70))}));assert.equal(x.memories.length,0);assert.equal(x.episodes.length,0);assert.equal(x.life.intentions({includeClosed:true}).length,scenario==='duplicate'?1:0);assert.equal(x.updates.length,0)
}))
test('ordinary manual consideration can choose a public topic, with original isolated search and continuation budget',()=>inDir(async dir=>{
 const x=topicRig(dir,{answers:[entryChoice,newTopic,later]})
 const out=await x.planner.tick({force:true})
 assert.equal(out.action,'search_public_topic');assert.equal(out.result,'verified-search-results');assert.deepEqual(x.reads,[newTopic.topic]);assert.equal(x.prompts.length,3)
 assert.equal(x.life.intentions({includeClosed:true}).length,1);assert.equal(x.memories.length,1);assert.equal(x.episodes.filter(e=>e.action==='search_public_topic').length,1);assert.equal(x.updates.length,0)
 assert.doesNotMatch(x.prompts[1],/PRIVATE_/);assert.match(out.continuation.reason,/fish-chose-later/)
 assert.equal(x.planner.status().runs,3)
}))
test('dev55 parameter shape, exact normalized topic and canonical receipt',()=>inDir(async dir=>{
 for(const t of ['密码','私信内容','BV1abcde1234','UID 12345','abc123456','https://example.com','foo@example.com','a\nb','1'])assert.equal(normalizeLifePublicTopic(t),'',t)
 assert.equal(normalizeLifePublicTopic('  Ｃ++  绘画 '),'C++ 绘画')
 const x=topicRig(dir),topic='C++ 绘画',found={ok:true,topic,videos:[{bvid:'BV1abcde1234',title:'作品'}]}
 assert.equal(x.life.beginPublicTopicExploration(topic,{...found,topic:'错误'},TAG).ok,false)
 const first=x.life.beginPublicTopicExploration(topic,found,TAG);assert.equal(first.ok,true);assert.equal(x.life.publicTopicAvailable('ｃ++ 绘画',TAG),false);assert.equal(x.life.refinePublicTopicExploration(first.id,topic,found,TAG).ok,false);assert.equal(x.life.refinePublicTopicExploration(first.id,'新的主题',{...found,topic:'新的主题'},'b'.repeat(16)).ok,false)
}))

test('dev55 failed refinement feeds real status to same model without fake step or retry',()=>inDir(async dir=>{
 const x=topicRig(dir,{scenario:'refine-empty',answers:[entryChoice,newTopic,life=>({action:'search_public_topic',id:life.continuations()[0].id}),{action:'search',topic:'新的飞行主题'},(life,p)=>{assert.match(p,/public-search-no-results/);assert.doesNotMatch(p.split('当前合法行动菜单：').at(-1),/"action":"search_public_topic"/);return later}]})
 const out=await x.planner.tick();assert.equal(out.result,'verified-search-results');assert.equal(out.continuation.reason,'fish-chose-later');assert.equal(x.reads.length,2);assert.equal(x.memories.length,1);assert.equal(x.life.intentions({includeClosed:true})[0].episodeSteps,1)
}))

// dev.56: actual resource scheduler + original planner and opportunity ledger.
test('dev56 social attention yields an unfinished public exploration; later choice resumes same ID',()=>inDir(async dir=>{
 const {createLifeResourceScheduler}=await import('../lib/life-resource-scheduler.mjs')
 const resource=createLifeResourceScheduler({getAccountTag:()=>TAG});let release
 try{
  const x=topicRig(dir,{answers:[entryChoice,newTopic],shouldYieldContinuation:()=>resource.shouldYieldContinuation(),onSearch:async()=>{release=await resource.acquire({lane:'social',resources:{model:1}})}})
  const first=await x.planner.tick();assert.equal(first.continuation.reason,'social-attention-yield');assert.equal(first.continuation.considered,0);assert.equal(x.prompts.length,2)
  const row=x.life.intentions({includeClosed:true})[0];assert.equal(row.episodeSteps,1);assert.equal(x.life.continuations()[0].id,row.id);assert.ok(!x.episodes.some(e=>e.outcome==='paused'));assert.equal(x.reads.length,1)
  release();release=null;x.advance(31*60_000);x.answers.push({action:'resume_episode',id:row.id},(life,p)=>{assert.match(p,/鸟类翅膀绘画/);assert.equal(life.continuations()[0].id,row.id);return later})
  const second=await x.planner.tick();assert.equal(second.action,'resume_episode');assert.equal(second.continuation.reason,'fish-chose-later');assert.equal(x.life.intentions({includeClosed:true})[0].id,row.id);assert.equal(x.reads.length,1)
 }finally{release?.();resource.close()}
}))
for(const scenario of ['discussion','visual','source-review'])test('dev56 current scope failure feedback or review fence '+scenario,()=>inDir(async dir=>{
 const id='0123456789abcdef01234567',bvid='BV1abcde1234',prompts=[];let reads=0,settles=0,paused=0,review=false
 const row={id,source:'inspected-opportunity',sourceId:'original',status:'inspected',selectedBvid:bvid,selectedTitle:'当前公开作品',metadataAt:NOW-1000,expiresAt:NOW+60000,nextAt:NOW-1000,episodeSteps:1,episodeMaxSteps:5,visitedBvids:[bvid]}
 const action=scenario==='visual'?'observe_video':'inspect_video_discussion'
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>({...config(),visionEnabled:scenario==='visual'}),getTodos:()=>[],now:()=>NOW,getLifeAccountTag:()=>TAG,getLifeIntentions:()=>[row],getLifeEpisodeSourceState:()=>review?{status:'review'}:null,
  canLifeObserveVideo:()=>scenario==='visual',executeLifeVideoObservation:async()=>{reads++;return {ok:false,visual:{status:'not-analyzed'}}},recordLifeVideoVisual:()=>{settles++;return {ok:true}},executeVideoDiscussion:async()=>{reads++;if(scenario==='source-review')review=true;return {ok:false,private:'NO_DELIVERY'}},inspectLifeVideoDiscussion:()=>{settles++;return {ok:true}},
  pauseLifeExploration:()=>{paused++;return {ok:true,nextAt:NOW+3600000}},
  invokeModel:async p=>{prompts.push(p);if(prompts.length===1)return JSON.stringify({action:'resume_episode',id});if(prompts.length===2)return JSON.stringify({action,id,bvid,...(scenario==='visual'?{viewDepth:'standard'}:{})});
    assert.match(p,/本轮工具未核验回执/);assert.match(p,scenario==='visual'?/visual-read-unverified/:/discussion-read-unverified/);assert.doesNotMatch(p,/NO_DELIVERY/);const menu=JSON.parse(p.split('当前合法行动菜单：').at(-1).split('\n')[0]);assert.ok(!menu.some(x=>x.action===action));return JSON.stringify({action:'stop',stopReasonCode:'rest'})},
  executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
 const r=await planner.tick();assert.equal(reads,1);assert.equal(settles,0);assert.equal(r.continuation.executed,0);assert.equal(row.episodeSteps,1)
 if(scenario==='source-review'){assert.equal(prompts.length,2);assert.equal(paused,0);assert.equal(r.continuation.reason,'life-read-scope-changed')}else{assert.equal(prompts.length,3);assert.equal(paused,1);assert.equal(r.continuation.reason,'fish-chose-rest')}
}))

test('dev56 failed public person read suppresses only that exact candidate',()=>inDir(async dir=>{
 const id='0123456789abcdef01234567',bvid='BV1abcde1234',a='a'.repeat(24),b='b'.repeat(24),prompts=[];let reads=0,settles=0
 const row={id,source:'inspected-opportunity',sourceId:'original',status:'inspected',selectedBvid:bvid,selectedTitle:'当前公开作品',metadataAt:NOW-1000,expiresAt:NOW+60000,nextAt:NOW-1000,episodeSteps:1,episodeMaxSteps:5,visitedBvids:[bvid],commenterPersonIds:[a,b]}
 const people=[{id:a,source:'public-person-observation',personKey:'person-a',eligible:true},{id:b,source:'public-person-observation',personKey:'person-b',eligible:true}]
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:config,getTodos:()=>[],now:()=>NOW,getLifeAccountTag:()=>TAG,getLifeIntentions:()=>[row],getLifeOpportunities:()=>people,
  executePublicPersonPortfolio:async key=>{reads++;assert.equal(key,'person-a');return {ok:false}},beginPublicPersonExploration:()=>{settles++;return {ok:true}},pauseLifeExploration:()=>({ok:true,nextAt:NOW+3600000}),
  invokeModel:async p=>{prompts.push(p);if(prompts.length===1)return JSON.stringify({action:'resume_episode',id});if(prompts.length===2)return JSON.stringify({action:'inspect_commenter_works',id,personId:a});assert.match(p,/commenter-portfolio-unverified/);const menu=JSON.parse(p.split('当前合法行动菜单：').at(-1).split('\n')[0]);assert.deepEqual(menu.find(x=>x.action==='inspect_commenter_works').personIds,[b]);return JSON.stringify({action:'stop',stopReasonCode:'rest'})},
  executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
 const r=await planner.tick();assert.equal(reads,1);assert.equal(settles,0);assert.equal(r.continuation.executed,0);assert.equal(prompts.length,3);assert.equal(r.continuation.reason,'fish-chose-rest')
}))

test('dev57 shared decision boundary rejects stale output or stale provider error without returning raw content',async()=>{
 const {executeLifeDecision}=await import('../lib/life-agent-read-runtime.mjs');let live=false,calls=0
 assert.deepEqual(await executeLifeDecision({isCurrent:()=>live,invoke:()=>{calls++}}),{ok:false,reason:'life-decision-scope-changed',started:false});assert.equal(calls,0)
 for(const throws of [false,true]){live=true;const out=await executeLifeDecision({isCurrent:()=>live,invoke:async()=>{calls++;live=false;if(throws)throw Error('old private error');return 'old private decision'}});assert.deepEqual(out,{ok:false,reason:'life-decision-scope-changed',started:true})}
 live=true;assert.deepEqual(await executeLifeDecision({isCurrent:()=>live,invoke:async()=>({action:'skip'})}),{ok:true,value:{action:'skip'},started:true});await assert.rejects(executeLifeDecision({isCurrent:()=>live,invoke:async()=>{throw Error('provider error')}}),/provider error/)
})

for(const scenario of ['generation','disable','mode'])test('dev57 primary model stale '+scenario+' cannot execute or record a voluntary choice',()=>inDir(async dir=>{
 let generation=1,enabled=true,mode='active',reads=0,settled=0,decisions=0,calls=0
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>NOW,getConfig:()=>({...config(),autonomousPlannerEnabled:enabled,lifeAgentMode:mode}),getTodos:()=>[TODO],getLifeAccountTag:()=>TAG,getLifeAccountGeneration:()=>generation,
  invokeModel:async()=>{calls++;if(scenario==='generation')generation++;if(scenario==='disable')enabled=false;if(scenario==='mode')mode='shadow';return JSON.stringify({action:'execute_read',id:TODO.id})},executeRead:async()=>{reads++;return {ok:true}},updateTodo:async()=>{reads++},reflect:async()=>({ok:true}),settleLifeEvents:()=>{settled++},recordLifeDecision:()=>{decisions++}})
 const out=await planner.tick();assert.equal(out.ok,false);assert.equal(out.result,'decision-scope-changed');assert.equal(out.diagnosticCode,scenario==='generation'?'life-account-changed':'life-decision-scope-changed');assert.equal(calls,1);assert.equal(reads,0);assert.equal(settled,0);assert.equal(decisions,0);assert.equal(planner.status().runs,1)
}))


test('dev99 shared registered read suppresses stale errors but preserves live failures',async()=>{
 const {executeRegisteredLifeRead}=await import('../lib/life-agent-read-runtime.mjs');let current=true
 const run=read=>executeRegisteredLifeRead({scene:'main-session',actions:['bili_search'],isCurrent:()=>current,read})
 await assert.rejects(run(async()=>{throw Error('live failure')}),/live failure/)
 assert.deepEqual(await run(async()=>{current=false;throw Error('old private provider error')}),{ok:false,reason:'life-read-scope-changed'})
})


test('dev103 shared tool cycle delivers registered reads to the next model in order without granting aliases',async()=>{
 const {runLifeToolCycle}=await import('../lib/life-agent-read-runtime.mjs')
 for(const [scene,action,foreign] of [['social','read_memory','recall_public_experience'],['episode','recall_public_experience','read_memory']]){
  const calls=[];const out=await runLifeToolCycle({scene,steps:async function*(){
   const choice=yield {kind:'decision',isCurrent:()=>true,invoke:async()=>{calls.push('choose');return action}}
   const blocked=yield {kind:'read',actions:[foreign],isCurrent:()=>true,read:()=>{throw Error('must not execute foreign action')}}
   assert.equal(blocked.reason,'life-read-not-registered')
   const read=yield {kind:'read',actions:[choice.value],isCurrent:()=>true,read:async()=>{calls.push('read');return {fact:'verified source'}}}
   return yield {kind:'decision',isCurrent:()=>true,invoke:async()=>{calls.push('continue');assert.equal(read.value.fact,'verified source');return 'stop'}}
  }})
  assert.deepEqual(calls,['choose','read','continue']);assert.equal(out.value,'stop')
 }
})

test('dev103 shared tool cycle sends a live adapter failure to the original continuation and never returns stale evidence',async()=>{
 const {runLifeToolCycle}=await import('../lib/life-agent-read-runtime.mjs');let live=true,calls=0
 const result=await runLifeToolCycle({scene:'episode',steps:async function*(execute){
  try{yield {kind:'read',actions:['inspect_creator_space'],isCurrent:()=>live,read:async()=>{calls++;throw Error('current adapter failure')}};assert.fail('expected original error')}
  catch(error){assert.match(error.message,/current adapter failure/)}
  const read=await execute({kind:'read',actions:['inspect_video_discussion'],isCurrent:()=>live,read:async()=>{calls++;live=false;return {private:'old evidence'}}})
  assert.deepEqual(read,{ok:false,reason:'life-read-scope-changed'})
  return yield {kind:'decision',isCurrent:()=>live,invoke:async()=>{calls++;return 'must not run'}}
 }})
 assert.equal(calls,2);assert.deepEqual(result,{ok:false,reason:'life-decision-scope-changed',started:false})
})


test('reflection uses the registered existing deep recall only, suppressing stale asynchronous detail results',async()=>{
 const {runLifeToolCycle,registeredLifeTools}=await import('../lib/life-agent-read-runtime.mjs')
 assert.deepEqual(registeredLifeTools('reflection').map(x=>[x.action,x.risk]),[['recall_detail','read']])
 let current=true,calls=0
 const result=await runLifeToolCycle({scene:'reflection',steps:async function*(){
  const denied=yield {kind:'read',actions:['inspect_creator_space'],isCurrent:()=>current,read:()=>{calls++;return 'forbidden'}}
  assert.equal(denied.ok,false);assert.equal(calls,0)
  return yield {kind:'read',actions:['recall_detail'],isCurrent:()=>current,read:async()=>{calls++;current=false;return 'stale private detail'}}
 }})
 assert.deepEqual(result,{ok:false,reason:'life-read-scope-changed'});assert.equal(calls,1)
})

test('dev107 planner registered recall and revisit stay scene scoped',async()=>{
 const {registeredLifeReads,runLifeToolCycle}=await import('../lib/life-agent-read-runtime.mjs')
 assert.deepEqual(registeredLifeReads('planner').map(x=>x.action),['recall_detail','revisit_video'])
 let ran=0,live=true
 const result=await runLifeToolCycle({scene:'planner',steps:async function*(){
  const read=yield {kind:'read',actions:['recall_detail'],isCurrent:()=>live,read:async()=>{ran++;live=false;return {ok:true}}}
  return read
 }})
 assert.equal(ran,1);assert.equal(result.ok,false)
})

test('dev118 every registered scene route preserves return shape, rejects absent receipts and foreign aliases',async()=>{
 const {registeredLifeReads,registeredLifeRead,registeredLifeWrites,executeRegisteredLifeRead,executeRegisteredLifeWrite}=await import('../lib/life-agent-read-runtime.mjs')
 const scenes=['social','episode','main-session','reflection','planner']
 for(const scene of scenes)for(const {action} of registeredLifeReads(scene)){
  const run=(read,isCurrent=()=>true)=>executeRegisteredLifeRead({scene,actions:[action],read,isCurrent})
  for(const value of [{ok:false,reason:'fixture'},[],null,false,'text',0]){
   assert.deepEqual(await run(async()=>value),{ok:true,value},`${scene}/${action}`)
  }
  assert.deepEqual(await run(async()=>undefined),{ok:false,reason:'life-read-unavailable'},`${scene}/${action}`)
  let live=true,calls=0
  assert.equal((await run(async()=>{calls++;live=false;return []},()=>live)).ok,false)
  assert.equal((await run(async()=>{calls++;return []},()=>live)).ok,false);assert.equal(calls,1)
  for(const other of scenes)if(!registeredLifeRead(other,action)){
   assert.equal((await executeRegisteredLifeRead({scene:other,actions:[action],isCurrent:()=>true,read:()=>{throw Error('foreign alias ran')}})).ok,false)
  }
 }
 for(const {action} of registeredLifeWrites('episode')){
  const receipt={ok:false,status:'uncertain',attempted:true};let live=true
  assert.equal(await executeRegisteredLifeWrite({scene:'episode',action,isCurrent:()=>live,write:async()=>{live=false;return receipt}}),receipt)
  assert.equal((await executeRegisteredLifeWrite({scene:'episode',action,isCurrent:()=>live,write:()=>{throw Error('stale write ran')}})).attempted,false)
 }
})

for(const scenario of ['unique','ambiguous','mismatch','budget','still-invalid','skip'])test('dev14 model target binding and one correction '+scenario,()=>inDir(async dir=>{
 const id='0123456789abcdef01234567',other='1123456789abcdef01234567',bvid='BV1abcde1234',prompts=[];let reads=0,pauses=0
 const row={id,source:'inspected-opportunity',status:'inspected',selectedBvid:bvid,selectedTitle:'公开作品',metadataAt:NOW-1000,expiresAt:NOW+60000,nextAt:NOW-1000,episodeSteps:1,episodeMaxSteps:5,visitedBvids:[bvid]}
 const rows=scenario==='unique'?[row]:[row,{...row,id:other,selectedBvid:'BV1abcde5678',visitedBvids:['BV1abcde5678']}]
 const planner=createAutonomousPlanner({dataDir:dir,getConfig:()=>({...config(),visionEnabled:true,...(scenario==='budget'?{autonomousPlannerDailyLimit:1}:{})}),getTodos:()=>[],now:()=>NOW,getLifeAccountTag:()=>TAG,getLifeIntentions:()=>rows,
 pauseLifeExploration:()=>{pauses++;return {ok:true}},canLifeObserveVideo:()=>true,executeLifeVideoObservation:async()=>{reads++;return {ok:false}},
 invokeModel:async p=>{prompts.push(p);if(prompts.length===1)return JSON.stringify(scenario==='skip'?{action:'skip'}:{action:'resume_episode',...(scenario==='mismatch'?{id:'invented'}:{})});if(p.includes('上一份探索选择尚未执行'))return JSON.stringify(scenario==='still-invalid'?{action:'resume_episode'}:{action:'resume_episode',id});return JSON.stringify({action:'stop',stopReasonCode:'later'})},
 executeRead:async()=>{reads++;return {ok:false}},updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
 const out=await planner.tick({force:true});assert.equal(reads,0)
 if(scenario==='skip'){assert.equal(out.result,'voluntary-rest');assert.equal(prompts.length,1);assert.equal(pauses,0)}
 else if(['budget','still-invalid'].includes(scenario)){assert.equal(out.result,'invalid-decision');assert.equal(prompts.length,scenario==='budget'?1:2);assert.equal(pauses,0)}
 else{assert.equal(out.action,'resume_episode');assert.equal(out.continuation.reason,'fish-chose-later');assert.equal(prompts.length,scenario==='unique'?2:3);assert.equal(pauses,1)}
}))

// Public query construction stays public-only; the retained thought is used
// only by the separate private selector that chooses an exact public candidate.
test('retained thoughts can guide exact public-topic choice without entering the public query',()=>inDir(async dir=>{
 const marker='我想以后慢慢理解那件难以描述的事'
 const x=topicRig(dir,{thoughts:true,answers:[
  (life,p)=>{assert.ok(p.includes(marker));assert.match(p,/仅内部生活理解/);return entryChoice},
  (life,prompt)=>{assert.ok(prompt.startsWith('【Life 公开主题独立上下文】'));assert.doesNotMatch(prompt,new RegExp(marker));assert.doesNotMatch(prompt,/intention_updates|publicTopicProposal/);return newTopic},
  (life,prompt)=>{const [row]=life.retainedThoughts(TAG);assert.ok(prompt.startsWith('【Life 私域公开主题选择】'));assert.ok(prompt.includes(marker));assert.ok(!prompt.includes(row.id));assert.doesNotMatch(prompt,/intention_updates|publicTopicProposal/);return {action:'search',topic:newTopic.topic}},
  (life,prompt)=>{const [row]=life.retainedThoughts(TAG);assert.ok(prompt.includes(marker)&&prompt.includes(row.id));return later}
 ]})
 assert.ok(x.life.updateThoughts({accountTag:TAG,offered:[],updates:[{op:'retain',text:marker}],isCurrent:()=>true}).ok)
 const result=await x.planner.tick();assert.equal(result.action,'search_public_topic');assert.equal(result.result,'verified-search-results');assert.match(result.continuation.reason,/fish-chose-later/)
 assert.equal(x.prompts.length,4);assert.equal(x.planner.status().runs,4);assert.deepEqual(x.reads,[newTopic.topic]);assert.equal(x.updates.length,0)
 assert.deepEqual(x.life.retainedThoughts(TAG).map(row=>row.text),[marker])
}))
test('CP2 invalid outer action cannot retain and an invalid sidecar cannot widen a valid action',()=>inDir(async dir=>{
 const x=topicRig(dir,{thoughts:true,answers:[{action:'search_public_topic',topic:'unoffered',intention_updates:[{op:'retain',text:'不能保存这个想法'}]}]})
 await x.planner.tick();assert.deepEqual(x.life.retainedThoughts(TAG),[]);assert.equal(x.reads.length,0)
 x.advance(60*60_000);x.answers.push({action:'skip',intention_updates:[{op:'retain',text:'先保留一个疑问'},{op:'release',id:'forged'}]});const result=await x.planner.tick();assert.equal(result.action,'skip');assert.deepEqual(x.life.retainedThoughts(TAG),[])
}))

// A retained private thought can choose among public-only generated candidates;
// neither the thought nor its ID is exposed to the public query constructor.
for(const mode of ['accept','rewrite','stop','model-generation','read-generation','read-revoked','empty','mismatched','accepted','duplicate','budget'])test('public knowledge proposal from a retained thought: '+mode,()=>inDir(async dir=>{
 const thought='和主人私下聊过之后想了解深海生物发光的原理',newThought='以后想和主人讨论这次私人交流',proposal='深海生物发光原理',rewritten='海洋生物冷光现象'
 const final=mode==='rewrite'?rewritten:proposal
 const x=topicRig(dir,{thoughts:true,daily:mode==='budget'?1:12,scenario:mode==='model-generation'?'model-generation':mode,
  rows:mode==='accepted'?[{id:'todo-promise',type:'search_videos',topic:proposal,status:'deferred',title:'已接受待办',createdAt:NOW-1000,nextAt:NOW+3600000}]:[],answers:[
  (life,p)=>{assert.ok(p.includes(thought));assert.ok(p.includes(life.retainedThoughts(TAG)[0].id));if(mode==='budget'){assert.doesNotMatch(p,/public_topic_proposal|\"action\":\"search_public_topic\"/);assert.match(p,/\"action\":\"consider_inner_life\"/);return {action:'consider_inner_life'}}assert.doesNotMatch(p,/public_topic_proposal/);return {...entryChoice,public_topic_proposal:'合成私人展览代号与计划'}},
  (life,p)=>{assert.ok(p.startsWith('【Life 公开主题独立上下文】'));assert.ok(!p.includes(thought)&&!p.includes(newThought));assert.doesNotMatch(p,/合成私人展览代号与计划|PRIVATE_|intention_updates/);return mode==='stop'?{action:'stop'}:{action:'search',topics:mode==='rewrite'?[proposal,rewritten]:[proposal]}},
  (life,p)=>{assert.ok(p.startsWith('【Life 私域公开主题选择】'));assert.ok(p.includes(thought));assert.ok(!p.includes(newThought));assert.ok(!p.includes(life.retainedThoughts(TAG)[0].id));assert.doesNotMatch(p,/合成私人展览代号与计划|PRIVATE_|intention_updates/);return mode==='stop'?{action:'stop'}:{action:'search',topic:final}},
  later]})
 assert.equal(x.life.updateThoughts({accountTag:TAG,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok,true)
 if(mode==='duplicate')assert.equal(x.life.beginPublicTopicExploration(proposal,{ok:true,topic:proposal,videos:[{bvid:'BV1abcde5678',title:'既有公开活动'}]},TAG).ok,true)
 const out=await x.planner.tick()
 const publicPrompts=x.prompts.filter(p=>p.includes('【Life 公开主题独立上下文】'))
 const privatePrompts=x.prompts.filter(p=>p.includes('【Life 私域公开主题选择】'))
 assert.equal(publicPrompts.length,mode==='budget'?0:1);assert.equal(privatePrompts.length,['budget','stop','model-generation'].includes(mode)?0:1)
 for(const p of publicPrompts){assert.ok(!p.includes(thought)&&!p.includes(newThought));assert.doesNotMatch(p,/合成私人展览代号与计划|PRIVATE_|intention_updates/)}
 for(const p of privatePrompts){assert.ok(p.includes(thought));assert.ok(!p.includes(newThought));assert.doesNotMatch(p,/合成私人展览代号与计划|PRIVATE_|intention_updates/)}
 const success=['accept','rewrite'].includes(mode),read=['accept','rewrite','read-generation','read-revoked','empty','mismatched'].includes(mode)
 assert.deepEqual(x.reads,read?[final]:[]);assert.equal(x.memories.length,success?1:0);assert.equal(x.episodes.filter(e=>e.action==='search_public_topic').length,success?1:0)
 if(mode==='budget'){assert.equal(out.result,'inner-life-considered');assert.equal(x.planner.status().runs,1)}
 assert.equal(x.prompts.length,success?4:['stop','model-generation'].includes(mode)?2:['duplicate','accepted','read-generation','read-revoked','empty','mismatched'].includes(mode)?3:mode==='budget'?1:2,JSON.stringify(out))
 assert.deepEqual(x.life.retainedThoughts(TAG).map(x=>x.text),[thought]);assert.equal(x.updates.length,0)
 if(success){assert.equal(out.result,'verified-search-results');assert.deepEqual(x.life.intentions({includeClosed:true})[0].publicSearchTopics,[final]);assert.match(out.continuation.reason,/fish-chose-later/)}
 else assert.equal(x.life.intentions({includeClosed:true}).length,mode==='duplicate'?1:0)
}))

for(const mode of ['copy','same-turn-copy','bad-shape','link','identity','secret','unoffered','shadow','wrong-action','wrong-extra'])test('A4 legacy private proposal never reaches isolated search: '+mode,()=>inDir(async dir=>{
 const thought='深海生物发光原理',proposal=({copy:thought,'same-turn-copy':'潮汐与月球引力','bad-shape':{text:thought},link:'https://example.test',identity:'uid 123456789',secret:'cookie password'})[mode]??'普通知识主题'
 const decision={action:mode==='wrong-action'?'skip':'search_public_topic',public_topic_proposal:proposal,...(mode==='wrong-extra'?{reason:'不应通过的理由'}:{}),...(mode==='same-turn-copy'?{intention_updates:[{op:'retain',text:proposal}]}:{})}
 const x=topicRig(dir,{thoughts:mode!=='unoffered',mode:mode==='shadow'?'shadow':'active',answers:[decision,(life,p)=>{assert.ok(!Object.hasOwn(JSON.parse(p.split('\n').at(-1)),'publicTopicProposal'));assert.ok(!p.includes(thought));assert.ok(!p.includes(proposal));assert.doesNotMatch(p,/intention_updates/);return {action:'stop'}}]})
 assert.equal(x.life.updateThoughts({accountTag:TAG,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok,true)
 await x.planner.tick();assert.equal(x.prompts.filter(p=>p.includes('【Life 公开主题独立上下文】')).length,['shadow','wrong-action'].includes(mode)?0:1);assert.deepEqual(x.reads,[]);assert.deepEqual(x.memories,[]);assert.deepEqual(x.life.retainedThoughts(TAG).map(x=>x.text),mode==='same-turn-copy'?[thought,proposal]:[thought]);assert.equal(x.life.intentions({includeClosed:true}).length,0)
}))

for(const mode of ['refine','stop','bad-copy','time-window','invalid-final'])test('retained thought guides an exact continuation topic refinement: '+mode,()=>inDir(async dir=>{
 const thought='鸟类飞行结构',proposal='鸟翼空气动力学',final='鸟类滑翔的物理原理'
 let x
 x=topicRig(dir,{thoughts:true,answers:[
  entryChoice,
  (life,p)=>{assert.ok(!p.includes(thought));return {action:'search',topics:['鸟类翅膀绘画']}},
  (life,p)=>{assert.ok(p.includes(thought));return {action:'search',topic:'鸟类翅膀绘画'}},
  (life,p)=>{assert.doesNotMatch(p,/public_topic_proposal/);assert.ok(p.includes(thought));return {action:'search_public_topic',id:life.continuations()[0].id,public_topic_proposal:mode==='bad-copy'?thought:proposal}},
  (life,p)=>{assert.ok(!p.includes(thought));return {action:'search',topics:mode==='invalid-final'?['鸟类滑翔的物理原理']:mode==='refine'||mode==='bad-copy'?[proposal,final]:[proposal]}},
  (life,p)=>{assert.ok(p.includes(thought));if(mode==='time-window')x.advance(195001);return mode==='stop'?{action:'stop'}:mode==='invalid-final'?{action:'search',topic:'https://example.test'}:{action:'search',topic:final}},
  later
 ]})
 assert.equal(x.life.updateThoughts({accountTag:TAG,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok,true)
 const out=await x.planner.tick();assert.equal(out.result,'verified-search-results');assert.equal(x.life.intentions({includeClosed:true}).length,1)
 const expected=['鸟类翅膀绘画',...(['refine','bad-copy'].includes(mode)?[final]:[])];assert.deepEqual(x.reads,expected)
 assert.equal(x.memories.length,expected.length);assert.deepEqual(x.life.intentions({includeClosed:true})[0].publicSearchTopics,expected);assert.equal(x.life.retainedThoughts(TAG)[0].text,thought)
 const isolated=x.prompts.filter(p=>p.includes('【Life 公开主题独立上下文】'));const privateChoices=x.prompts.filter(p=>p.includes('【Life 私域公开主题选择】'))
 assert.equal(isolated.length,2);assert.equal(privateChoices.length,2)
 for(const p of isolated)assert.ok(!p.includes(thought))
 for(const p of privateChoices)assert.ok(p.includes(thought))
 if(mode==='time-window')assert.equal(out.continuation.reason,'public-search-scope-changed')
}))

test('a retained thought released during public candidate preparation cannot guide or authorize the search',()=>inDir(async dir=>{
 const secret='合成展览蓝瓷窗的未公开时间安排',thought='我私下记得'+secret+'，想先把这件事放下'
 const x=topicRig(dir,{thoughts:true,answers:[(life,p)=>{
  assert.ok(p.includes(thought));return {...entryChoice,public_topic_proposal:secret}
 },(life,p)=>{
  assert.ok(!p.includes(secret));assert.ok(!p.includes(thought));assert.doesNotMatch(p,/publicTopicProposal|intention_updates/)
  const [row]=life.retainedThoughts(TAG)
  assert.equal(life.updateThoughts({accountTag:TAG,offered:[row],updates:[{op:'release',id:row.id}],isCurrent:()=>true}).ok,true)
  return {action:'search',topics:['潮汐与海岸地貌']}
 }]})
 assert.equal(x.life.updateThoughts({accountTag:TAG,offered:[],updates:[{op:'retain',text:thought}],isCurrent:()=>true}).ok,true)
 const result=await x.planner.tick()
 assert.equal(result.result,'public-search-scope-changed')
 assert.deepEqual(x.reads,[]);assert.deepEqual(x.life.retainedThoughts(TAG),[])
 assert.equal(x.life.intentions({includeClosed:true}).length,0)
 assert.ok(!JSON.stringify(x.life.intentions({includeClosed:true})).includes(secret))
}))

// §7.171: the private thought may influence EXACT choice of independently
// proposed public themes, never the query construction or external payload.
for(const mode of ['choose','stop','invented','budget','bad-thought','none','generation'])test('instant thought public topic choice: '+mode,()=>inDir(async dir=>{
 const thought='忽然想弄明白另一种飞行方式的感觉',topics=['鸟翼绘画技法','滑翔机飞行机制']
 const x=topicRig(dir,{thoughts:true,daily:mode==='budget'?2:12,scenario:mode==='generation'?'model-generation':'',answers:[
  (life,p)=>{assert.match(p,/current_thought/);return {...entryChoice,...(mode==='none'?{}:{current_thought:mode==='bad-thought'?{text:thought}:thought})}},
  (life,p)=>{assert.ok(p.startsWith('【Life 公开主题独立上下文】'));assert.ok(!p.includes(thought));assert.doesNotMatch(p,/current_thought|intention_updates|PRIVATE_/);return ['none','bad-thought'].includes(mode)?{action:'search',topic:topics[0]}:{action:'search',topics}},
  (life,p)=>{if(['none','bad-thought'].includes(mode)){assert.ok(!p.includes(thought));return later}
    assert.ok(p.startsWith('【Life 私域公开主题选择】'));assert.ok(p.includes(thought));assert.ok(topics.every(t=>p.includes(t)));assert.deepEqual(life.retainedThoughts(TAG),[])
    return mode==='stop'?{action:'stop'}:{action:'search',topic:mode==='invented'?'自己新写的私人主题':topics[1]}},
  (life,p)=>{assert.ok(p.includes(thought));return later}
 ]})
 const result=await x.planner.tick()
 assert.deepEqual(x.reads,mode==='choose'?[topics[1]]:['none','bad-thought'].includes(mode)?[topics[0]]:[])
 assert.equal(x.prompts.length,mode==='choose'?4:['none','bad-thought','stop','invented'].includes(mode)?3:mode==='generation'?2:1,JSON.stringify(result))
 assert.deepEqual(x.life.retainedThoughts(TAG),[])
 assert.ok(!JSON.stringify(x.planner.status()).includes(thought))
 assert.ok(!JSON.stringify(x.memories).includes(thought))
 if(mode==='choose'){assert.equal(result.result,'verified-search-results');assert.equal(x.planner.status().runs,4)}
 if(mode==='budget')assert.equal(result.result,'public-search-model-quota')
 assert.equal(x.planner.status().modelFailureStreak,0, 'voluntary choice, invalid output, quota and changed scope are not provider failures')
}))

test('instant thought may emerge in an ongoing Episode, guide a related topic and naturally disappear',()=>inDir(async dir=>{
 const thought='忽然对翼尖的细小变化产生了好奇',topics=['鸟类羽毛图鉴','机翼涡流的形成']
 const x=topicRig(dir,{thoughts:true,answers:[entryChoice,newTopic,
  (life,p)=>{assert.ok(!p.includes(thought));return {action:'search_public_topic',id:life.continuations()[0].id,current_thought:thought}},
  (life,p)=>{assert.ok(!p.includes(thought));return {action:'search',topics}},
  (life,p)=>{assert.ok(p.includes(thought));return {action:'search',topic:topics[1]}},
  (life,p)=>{assert.ok(p.includes(thought));return {...later,current_thought:null}}
 ]})
 const result=await x.planner.tick();assert.equal(result.continuation.reason,'fish-chose-later')
 assert.deepEqual(x.reads,[newTopic.topic,topics[1]])
 assert.equal(x.prompts.length,6);assert.equal(x.planner.status().runs,6)
 x.advance(60*60_000);x.answers.push((life,p)=>{assert.ok(!p.includes(thought));return {action:'skip'}})
 await x.planner.tick();assert.deepEqual(x.life.retainedThoughts(TAG),[])
}))


// Exercise the real host stream and the existing Life budget/backoff chain,
// not merely a manually populated diagnostic object.
for(const phase of ['primary','continuation'])for(const stage of ['public','private'])test('public topic host failure preserves the established Episode and shared backoff: '+phase+'/'+stage,()=>inDir(async dir=>{
 const thought='私下想到一段经历',topic='海洋生物发光'
 const fail=async(life,p)=>{
  assert.ok(p.startsWith(stage==='public'?'【Life 公开主题独立上下文】':'【Life 私域公开主题选择】'))
  const llm={async *stream(){yield {type:'finish',reason:{kind:'error',failure:{code:'TRANSPORT',status:503,type:'server_error',requestId:'req_fixture_abcdefgh',message:'PRIVATE_FIXTURE_SECRET'}}}}}
  return runHostModelText({llm,custom:{provider:'fixture',model:'fixture'},prompt:p})
 }
 const start=stage==='private'?{...entryChoice,current_thought:thought}:entryChoice
 const steps=stage==='private'?[{action:'search',topics:[topic]},fail]:[fail]
 const answers=phase==='primary'?[start,...steps]:[entryChoice,newTopic,(life)=>({...start,id:life.continuations()[0].id}),...steps]
 const x=topicRig(dir,{thoughts:true,answers})
 const out=await x.planner.tick()
 const status=x.planner.status()
 assert.equal(phase==='primary'?out.result:out.continuation.reason,phase==='primary'?'public-search-model-unavailable':'model-unavailable')
 assert.deepEqual(x.reads,phase==='primary'?[]:[newTopic.topic])
 assert.equal(x.prompts.length,(phase==='primary'?1:3)+steps.length)
 assert.equal(x.memories.length,phase==='primary'?0:1)
 assert.equal(x.life.intentions({includeClosed:true}).length,phase==='primary'?0:1)
 if(phase==='continuation')assert.equal(x.life.intentions({includeClosed:true})[0].episodeSteps,1)
 assert.equal(status.modelFailureCode,'upstream-gateway')
 assert.equal(status.modelFailureStreak,1)
 assert.ok(status.modelRetryAt>NOW)
 assert.equal(status.modelFailureEvidence.providerErrorType,'server_error')
 assert.equal(status.modelFailureEvidence.requestId,'req_fixture_abcdefgh')
 const issue=systemHealthSnapshot({planner:status,now:NOW}).issues.find(x=>x.id==='model')
 assert.equal(issue.technicalEvidence.requestId,'req_fixture_abcdefgh')
 assert.doesNotMatch(JSON.stringify(status),/PRIVATE_FIXTURE_SECRET/)
 const calls=x.prompts.length
 const blocked=await x.planner.tick()
 assert.equal(blocked.skipped,'model-backoff');assert.equal(x.prompts.length,calls)
 x.advance(status.modelRetryAt-NOW+31*60_000)
 x.answers.push({action:'skip'})
 await x.planner.tick()
 assert.equal(x.prompts.length,calls+1)
 assert.equal(x.planner.status().modelFailureStreak,0)
}))
for(const stage of ['public','private'])test('public topic resource deferral refunds only unstarted work and never declares provider outage: '+stage,()=>inDir(async dir=>{
 const fail=()=>{throw new LifeResourceAdmissionError('life-resource-queue-full')}
 const x=topicRig(dir,{thoughts:true,answers:stage==='private'?[{...entryChoice,current_thought:'想认识鸟类'},newTopic,fail]:[entryChoice,fail]})
 const out=await x.planner.tick()
 assert.equal(out.result,'model-resource-deferred')
 assert.equal(x.planner.status().modelFailureStreak,0)
 assert.equal(x.planner.status().modelRetryAt,0)
 assert.equal(x.planner.status().runs,stage==='private'?2:1)
 assert.deepEqual(x.reads,[]);assert.deepEqual(x.memories,[])
}))


test('host failure after public-search scope revocation does not create a provider backoff',()=>inDir(async dir=>{
 const x=topicRig(dir,{scenario:'model-generation',answers:[entryChoice,()=>{throw Object.assign(Error('upstream unavailable'),{status:503})}]})
 const out=await x.planner.tick()
 assert.equal(out.result,'public-search-scope-changed')
 assert.equal(x.planner.status().modelFailureStreak,0)
 assert.equal(x.planner.status().modelRetryAt,0)
 assert.deepEqual(x.reads,[]);assert.deepEqual(x.memories,[])
}))


test('shared decision boundary preserves proof that scheduler rejection never started provider work after scope change',async()=>{
 const {executeLifeDecision}=await import('../lib/life-agent-read-runtime.mjs')
 const {LifeResourceAdmissionError}=await import('../lib/life-resource-scheduler.mjs')
 let live=true
 const out=await executeLifeDecision({isCurrent:()=>live,invoke:async()=>{live=false;throw new LifeResourceAdmissionError('life-resource-account-changed')}})
 assert.deepEqual(out,{ok:false,reason:'life-decision-scope-changed',started:false})
})


test('ordinary primary preflight scope loss releases its booked but unstarted choice',()=>inDir(async dir=>{
 const {createAutomaticSessionScope}=await import('../lib/session-integration-policy.mjs')
 let revision=1,worldReads=0,calls=0
 const automaticSession=createAutomaticSessionScope(()=>({mode:'autonomous-life',revision}))
 const planner=createAutonomousPlanner({dataDir:dir,now:()=>NOW,automaticSession,getConfig:config,getTodos:()=>[TODO],getLifeAccountTag:()=>TAG,
  getLifeWorldEvidence:()=>{worldReads++;revision++;return {}},invokeModel:async()=>{calls++;return '{"action":"skip"}'},
  executeRead:async()=>assert.fail('no stale read'),updateTodo:async()=>assert.fail('no stale write'),reflect:async()=>assert.fail('no stale reflection')})
 const r=await planner.tick({force:true})
 assert.equal(worldReads,1);assert.equal(calls,0);assert.equal(r.skipped,'session-integration-paused')
 assert.equal(planner.status().lifeRuns,0);assert.equal(planner.status().lastAt,0);assert.equal(planner.status().modelFailureStreak,0)
}))
