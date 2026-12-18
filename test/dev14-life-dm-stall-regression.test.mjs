import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {createDmAutoReply} from '../lib/dm-autoreply.mjs'

const NOW=Date.parse('2026-12-08T12:00:00Z'),TAG='a'.repeat(16),BV='BV1abcde1234',BV2='BV1abcde1235'
const sandbox=async fn=>{const dir=mkdtempSync(join(tmpdir(),'fish-dev14-stall-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
const cfg=()=>({masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerMinutes:20,autonomousPlannerDailyLimit:12,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24})
const make=(dir,opts)=>createAutonomousPlanner({dataDir:dir,now:()=>NOW,getConfig:cfg,getTodos:()=>[],getLifeAccountTag:()=>TAG,invokeModel:async()=>'{"action":"skip","restReasonCode":"not-now"}',executeRead:async()=>{throw Error('unexpected read')},updateTodo:async()=>{throw Error('unexpected write')},reflect:async()=>{throw Error('unexpected reflection')},...opts})
const intent={id:'public-episode',source:'self-public-search',status:'inspected',topic:'公开游戏音乐',selectedBvid:BV,selectedTitle:'已核验的公开游戏音乐',observedVideoBvids:[BV],videos:[{bvid:BV,title:'已核验的公开游戏音乐'}],episodeSteps:2,episodeMaxSteps:5,expiresAt:NOW+3600000,nextAt:NOW-1}

test('only an existing exploration: public recall sees its topic, observations reach model, genuine rest is unchanged',()=>sandbox(async dir=>{
  const queries=[],world=[],prompts=[]
  const trace=createLifeDecisionTrace({dataDir:dir,now:()=>NOW,getAccountTag:()=>TAG})
  const planner=make(dir,{getLifeIntentions:()=>[intent],getRecentLifeVideoMemory:async r=>{queries.push(r);return []},getLifeWorldEvidence:r=>{world.push(r);return {}},beginDecisionTrace:args=>trace.begin(args),invokeModel:async p=>{prompts.push(p);return '{"action":"skip","restReasonCode":"not-now"}'}})
  const out=await planner.tick({force:true})
  assert.equal(out.action,'skip');assert.equal(prompts.length,1)
  assert.ok(queries[0].queries.includes(intent.topic));assert.ok(world.some(x=>x.query===intent.topic))
  assert.match(prompts[0],/"selectedTitle":"已核验的公开游戏音乐"/)
  assert.match(prompts[0],/"observedVideoBvids":\["BV1abcde1234"\]/)
  assert.doesNotMatch(prompts[0],/主动联系熟人无需先看视频|talk_to_owner 仅在/)
  assert.ok(trace.list().runs[0].steps.find(x=>x.type==='model-input').contextSources.includes('life-intentions'))
}))

test('a private shared exploration goal is not promoted into a public recall query',()=>sandbox(async dir=>{
  const queries=[],world=[]
  const planner=make(dir,{getLifeIntentions:()=>[{...intent,source:'friend-shared-bili-link',topic:'private-marker',goal:'private-goal-marker'}],getRecentLifeVideoMemory:async r=>{queries.push(r);return []},getLifeWorldEvidence:r=>{world.push(r);return {}}})
  assert.equal((await planner.tick({force:true})).action,'skip')
  assert.deepEqual(queries[0].queries,[]);assert.ok(world.every(x=>!x.query))
}))

test('duplicate first four opportunities cannot hide the fifth eligible one',()=>sandbox(async dir=>{
  let prompt=''
  const rows=[...Array.from({length:4},(_,i)=>({id:'held-'+i,source:'discussion-read',bvid:BV,eligible:true})),{id:'new-fifth',source:'discussion-read',bvid:BV2,eligible:true}]
  const planner=make(dir,{getLifeOpportunities:()=>rows,getActiveLifeIntentionReservations:()=>[intent],invokeModel:async p=>{prompt=p;return '{"action":"skip"}'}})
  assert.equal((await planner.tick({force:true})).action,'skip')
  assert.deepEqual(JSON.parse(prompt.split('\n').find(line=>line.startsWith('\u005b{"action":"skip"'))).find(x=>x.action==='inspect_opportunity').choices,[{id:'new-fifth'}])
  assert.doesNotMatch(prompt,/held-0/)
}))

test('trace reports actual prompt lengths without storing content',()=>sandbox(async dir=>{
  const trace=createLifeDecisionTrace({dataDir:dir,now:()=>NOW,getAccountTag:()=>TAG})
  const run=trace.begin({mode:'active',trigger:'manual'});run.step('model-input',{inputChars:17342,outputChars:12345,prompt:'private raw content'});run.finish({state:'finished'})
  const step=trace.list().runs[0].steps[0]
  assert.equal(step.inputChars,17342);assert.equal(step.outputChars,12345);assert.equal(step.prompt,undefined)
}))

const uid='202573574'
const incoming={senderUid:uid,messageId:uid+':1',timestampMs:NOW+1000,text:'一条离线测试消息',incoming:true}
for(const [name,first,expected] of [
  ['contract-invalid',{action:'reply',reply:'',messages:['@陌生人 来看看']},'model-invalid'],
  ['privacy-suppressed',{action:'reply',reply:'一条不应外发的草稿',messages:['一条不应外发的草稿']},'safety-blocked'],
  ['genuine-skip',{action:'skip',reply:'',messages:[],suppression:'safety-blocked'},'model-skip']
])test('real batcher → DM inbox: '+name,()=>sandbox(async dir=>{
  let now=NOW,rows=[],calls=0,sends=0
  const batch=createInteractionBatcher({delayMs:0,now:()=>now,getPersona:()=>'Life Voice offline fixture',reviewPrivacy:async()=>false,invoke:async()=>JSON.stringify({items:[{id:'0',...(calls===1?first:{action:'skip',reply:'',messages:[]})}]}),logger:{warn(){},error(){}}})
  const engine=createDmAutoReply({dataDir:dir,selfUid:'999',now:()=>now,getConfig:()=>({enabled:true,whitelist:[uid],whitelistCooldownSeconds:0,p6Enabled:true}),fetchIncoming:async()=>rows,generateReply:async req=>{calls++;return batch.generate({...req,kind:'dm',socialAutonomy:true,threadKey:'dm:'+uid,canSkip:true,privacyGuard:name==='privacy-suppressed'})},send:async()=>{sends++;return {ok:true}},logger:{warn(){},error(){},info(){}}})
  try{
    await engine.poll();rows=[incoming];await engine.poll()
    const state=()=>JSON.parse(readFileSync(join(dir,'dm-autoreply-state.json'),'utf8')).people[uid]
    assert.equal(state().lastInboundOutcome.status,expected);assert.equal(sends,0);assert.equal(calls,1)
    assert.equal(state().seen.length,expected==='model-skip'?1:0)
    if(expected!=='model-skip'){
      const queue=JSON.parse(readFileSync(join(dir,'dm-life-inbox.json'),'utf8')).rows
      assert.equal(queue[0].status,'technical-deferred');assert.equal(queue[0].attempts,1)
    }
    now+=120000;await engine.poll()
    assert.equal(calls,expected==='model-skip'?1:2);assert.equal(state().lastInboundOutcome.status,'model-skip');assert.equal(state().seen.length,1);assert.equal(sends,0)
  }finally{batch.stop()}
}))

test('suppressed draft is never sent; a fresh valid decision may deliver once through the original DM gates',()=>sandbox(async dir=>{
  let now=NOW,rows=[],calls=0,sends=0
  const batch=createInteractionBatcher({delayMs:0,now:()=>now,getPersona:()=>'Life Voice offline fixture',invoke:async()=>JSON.stringify({items:[{id:'0',action:'reply',reply:'',messages:[calls===1?'@陌生人 来看看':'你好呀']}]}),logger:{warn(){},error(){}}})
  const engine=createDmAutoReply({dataDir:dir,selfUid:'999',now:()=>now,getConfig:()=>({enabled:true,whitelist:[uid],whitelistCooldownSeconds:0,p6Enabled:true}),fetchIncoming:async()=>rows,generateReply:async req=>{calls++;return batch.generate({...req,kind:'dm',socialAutonomy:true,threadKey:'dm:'+uid,canSkip:true})},send:async({text})=>{sends++;assert.equal(text,'你好呀');return {ok:true,receiptId:'offline-receipt'}},logger:{warn(){},error(){},info(){}}})
  try{
    await engine.poll();rows=[incoming];await engine.poll();assert.equal(sends,0)
    now+=120000;await engine.poll();assert.equal(sends,1)
    const state=()=>JSON.parse(readFileSync(join(dir,'dm-autoreply-state.json'),'utf8')).people[uid]
    assert.equal(state().lastInboundOutcome.status,'delivered');assert.equal(state().seen.length,1)
    now+=120000;await engine.poll();assert.equal(sends,1);assert.equal(calls,2)
  }finally{batch.stop()}
}))

test('held cues do not occupy the four model slots; original sixth-row lookup stays within existing six-row bound',()=>sandbox(async dir=>{
  let prompt='',limit=0
  const held=Array.from({length:4},(_,i)=>({id:'held-'+i,source:'interest-milestone',topic:'held topic '+i}))
  const fresh={id:'fresh-cue',source:'interest-milestone',topic:'fresh topic'}
  const planner=make(dir,{getLifeIntentionCues:opts=>{limit=opts.limit;return [...held,fresh]},getAcceptedActionReservations:()=>held.map(x=>({id:'todo-'+x.id,type:'search_videos',status:'open',topic:x.topic})),invokeModel:async p=>{prompt=p;return '{"action":"skip"}'}})
  assert.equal((await planner.tick({force:true})).action,'skip');assert.equal(limit,6)
  assert.deepEqual(JSON.parse(prompt.split('\n').find(line=>line.startsWith('\u005b{"action":"skip"'))).find(x=>x.action==='begin_exploration').choices,[{id:'fresh-cue'}]);assert.doesNotMatch(prompt,/"id":"held-0"/)
}))

test('public search sees existing public topics but never private share goals; held topic diagnosed without a read',()=>sandbox(async dir=>{
 const trace=createLifeDecisionTrace({dataDir:dir,now:()=>NOW,getAccountTag:()=>TAG})
 const prompts=[];let reads=0
 const planner=make(dir,{getLifeIntentions:()=>[intent],getActiveLifeIntentionReservations:()=>[{...intent,publicSearchTopics:[intent.topic],publicSearchVerifiedTopics:[intent.topic]},{...intent,id:'legacy',topic:'旧私域主题合成代号',publicSearchTopics:['旧私域主题合成代号']},{...intent,id:'private',source:'friend-shared-bili-link',topic:'private marker',goal:'secret goal'}],
  canLifeSearchPublicTopic:()=>true,publicTopicAvailable:()=>false,executeLifePublicTopicSearch:async()=>{reads++;return {ok:true}},
  beginDecisionTrace:a=>trace.begin(a),invokeModel:async p=>{prompts.push(p);return prompts.length===1?' {"action":"search_public_topic"}':JSON.stringify({action:'search',topic:intent.topic})}})
 const out=await planner.tick();assert.equal(out.result,'public-search-held-or-revoked');assert.equal(reads,0)
 assert.match(prompts[1],/"activePublicTopics":\["公开游戏音乐"\]/);assert.doesNotMatch(prompts[1],/private marker|secret goal|旧私域主题合成代号/)
 assert.ok(trace.list().runs[0].steps.some(x=>x.type==='preflight'&&x.code==='public-search-topic-unavailable'))
}))

test('legacy invitation suppression is an unattempted technical failure, not consumed inbound',()=>sandbox(async dir=>{
 let now=NOW,rows=[],sends=0,calls=0
 const engine=createDmAutoReply({dataDir:dir,selfUid:'999',now:()=>now,getConfig:()=>({enabled:true,whitelist:[uid],whitelistCooldownSeconds:0,p6Enabled:true}),fetchIncoming:async()=>rows,
  generateReply:async()=>({action:'reply',messages:[++calls===1?'再发申请暗号':'你好呀']}),send:async()=>{sends++;return {ok:true}},logger:{warn(){},error(){},info(){}}})
 await engine.poll();rows=[incoming];await engine.poll()
 const state=()=>JSON.parse(readFileSync(join(dir,'dm-autoreply-state.json'),'utf8')).people[uid]
 assert.equal(state().lastInboundOutcome.status,'safety-blocked');assert.equal(state().seen.length,0);assert.equal(sends,0)
 now+=120000;await engine.poll();assert.equal(sends,1);assert.equal(state().lastInboundOutcome.status,'delivered')
}))

test('planner identity budget retains role state; chat-only disclosure wording does not crowd normal and fast decisions',async()=>{
 const {composeLifeVoiceContext,ROLE_DISCLOSURE_EXPRESSION}=await import('../lib/life-voice-context.mjs')
 const input={persona:'核心角色的自然生活偏好。'.repeat(110),lore:'持续世界背景。'.repeat(45),growth:'已经认可的成长风格',personality:'好奇且独立',emotion:'当前平静，活力56，好奇心45',accountIdentity:{activeUid:'12345678',credentialUid:'12345678',activeUsername:'鱼鱼'}}
 const chat=composeLifeVoiceContext({...input,scene:'main',maxChars:1900})
 const ordinary=composeLifeVoiceContext({...input,scene:'planner',maxChars:1900})
 const fast=composeLifeVoiceContext({...input,scene:'planner',maxChars:1100})
 assert.ok(chat.includes(ROLE_DISCLOSURE_EXPRESSION));assert.ok(ordinary.length<=1900);assert.ok(fast.length<=1100)
 for(const voice of [ordinary,fast]){
   for(const marker of ['核心角色','持续世界背景','已经认可的成长风格','好奇且独立','当前平静，活力56，好奇心45','不泄露私密内容','不能授予权限'])assert.ok(voice.includes(marker),marker)
   assert.ok(!voice.includes(ROLE_DISCLOSURE_EXPRESSION))
 }
 const personaSection=x=>x.split('【核心人设（主人设置）】\n')[1].split('【世界观与角色背景】')[0].length
 assert.ok(personaSection(ordinary)>personaSection(chat))
})

test('ordinary Life supplies actual choice-specific instructions and preserves explicit voluntary rest',()=>sandbox(async dir=>{
 let prompt='',budget=0
 const planner=make(dir,{getLifeIntentions:()=>[intent],getLifeVoice:opts=>{budget=opts.maxChars;return '同一角色人格'},getLifeState:()=>({energy:56,curiosity:45}),invokeModel:async p=>{prompt=p;return '{"action":"skip","restReasonCode":"not-now"}'}})
 const result=await planner.tick();assert.equal(budget,1900);assert.equal(result.result,'voluntary-rest')
 assert.match(prompt,/resume_episode 表示进入同一段已有探索的后续决策/)
 assert.match(prompt,/"energy":56,"curiosity":45/)
 assert.doesNotMatch(prompt,/inspect_shared_link 是经当前私信权限核验|inspect_public_person 可自主选择核验|execute_read 仅用于已有只读待办/)
}))

test('planner reuses short-section surplus rather than losing core persona inside the existing limit',async()=>{
 const {composeLifeVoiceContext}=await import('../lib/life-voice-context.mjs')
 const input={scene:'planner',persona:'甲'.repeat(1400),lore:'背景',personality:'好奇',emotion:'平静'}
 for(const maxChars of [1100,1900]){
   const prompt=composeLifeVoiceContext({...input,maxChars})
   const core=prompt.split('【核心人设（主人设置）】\n')[1].split('\n【世界观与角色背景】')[0]
   assert.ok(prompt.length<=maxChars)
   for(const v of ['背景','好奇','平静'])assert.ok(prompt.includes(v))
   assert.ok(core.length>Math.min(1100,maxChars-350),`core allocation ${core.length}`)
 }
})

test('Life trace records only the actual structured decision state, never private history, and permits natural rest',()=>sandbox(async dir=>{
 const trace=createLifeDecisionTrace({dataDir:dir,now:()=>NOW,getAccountTag:()=>TAG})
 let prompt='',reads=0
 const planner=make(dir,{getLifeIntentions:()=>[intent],getLifeVoice:()=> '同一角色',getLifeState:()=>{reads++;return {energy:27,curiosity:28,sociality:31,mood:'tired',valence:-99,intensity:90,layers:{status:'current',longTermMood:-20,shortTermValence:10,feelings:[{mood:'joyful',intensity:54},{mood:'sad',intensity:27,cause:'private-marker'}]},history:[{preview:'private-marker'}]}},beginDecisionTrace:a=>trace.begin(a),invokeModel:async p=>{prompt=p;return '{"action":"skip","restReasonCode":"not-now"}'}})
 assert.equal((await planner.tick()).result,'voluntary-rest')
 const step=trace.list().runs[0].steps.find(x=>x.type==='model-input')
 assert.deepEqual(step.lifeState,{status:'current',energy:27,curiosity:28,sociality:31,layers:{status:'current',longTermMood:-20,shortTermValence:10,feelings:[{mood:'joyful',intensity:54},{mood:'sad',intensity:27}]}})
 assert.equal(step.voiceChars,4);assert.match(prompt,/"lifeState":\{"status":"current","energy":27,"curiosity":28/)
 assert.doesNotMatch(prompt+JSON.stringify(step),/private-marker|"valence":|"mood":"tired"/)
 assert.equal(reads,1)
}))

test('unavailable optional simulated state does not prevent the normal planner from making a choice',()=>sandbox(async dir=>{
 const trace=createLifeDecisionTrace({dataDir:dir,now:()=>NOW,getAccountTag:()=>TAG})
 const planner=make(dir,{getLifeIntentions:()=>[intent],getLifeVoice:()=> '同一角色',getLifeState:()=>{throw Error('private-state-file-error')},beginDecisionTrace:a=>trace.begin(a),invokeModel:async p=>{assert.match(p,/同一角色/);assert.match(p,/"lifeState":\{"status":"unavailable"\}/);return '{"action":"skip"}'}})
 assert.equal((await planner.tick()).result,'voluntary-rest')
 const step=trace.list().runs[0].steps.find(x=>x.type==='model-input')
 assert.deepEqual(step.lifeState,{status:'unavailable'});assert.doesNotMatch(JSON.stringify(step),/private-state-file-error/)
}))


test('ordinary Life gets explicit comment-versus-exploration scope outside the persona budget, with genuine rest unchanged',()=>sandbox(async dir=>{
 const {composeLifeVoiceContext}=await import('../lib/life-voice-context.mjs')
 const persona='喜欢音乐和了解新事物。评论决策：信息不足、没看清就跳过。发出前检查：没有真想说的话就划走。'
 let prompt='',calls=0
 const planner=make(dir,{getLifeIntentions:()=>[intent],getLifeVoice:({maxChars})=>composeLifeVoiceContext({scene:'planner',persona,maxChars}),invokeModel:async p=>{calls++;prompt=p;return '{"action":"skip","restReasonCode":"not-now"}'}})
 assert.equal((await planner.tick()).result,'voluntary-rest');assert.equal(calls,1)
 assert.match(prompt,/评论决策：信息不足、没看清就跳过。/)
 assert.match(prompt,/没有真想说的话就划走。/)
 assert.match(prompt,/它们不代表探索、浏览、观察和回忆的前置条件。/)
 assert.match(prompt,/是否开始探索、继续探索或休息，仍由你结合自己的兴趣、当前状态和真实候选自主决定。/)
 assert.match(prompt,/"action":"resume_episode"/)
 assert.ok(prompt.indexOf('它们不代表探索')>prompt.indexOf('没有真想说的话就划走'))
}))

test('simulated emotion naturally decays toward baseline without any planner-induced state writes',()=>sandbox(async dir=>{
 const {createEmotionalState}=await import('../lib/emotional-state.mjs')
 let now=NOW;const state=createEmotionalState({dataDir:dir,now:()=>now})
 state.update({mood:'tired',intensity:3,source:'life-reflection'})
 const initial=state.snapshot({includeHistory:false})
 assert.ok(initial.energy<56);assert.ok(initial.curiosity<45)
 now+=72*3600000;const later=state.snapshot({includeHistory:false})
 assert.equal(later.mood,'neutral');assert.ok(later.energy>initial.energy);assert.ok(later.curiosity>initial.curiosity)
 assert.equal(later.lastChange,initial.lastChange)
}))
