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
  assert.match(prompt,/"action":"inspect_opportunity","ids":\["new-fifth"\]/)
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
  assert.match(prompt,/"action":"begin_exploration","ids":\["fresh-cue"\]/);assert.doesNotMatch(prompt,/"id":"held-0"/)
}))
