import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {createLifeAgentEvents} from '../lib/life-agent-events.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {continuationMenu,parseContinuationDecision} from '../lib/life-continuation.mjs'
import {createMemeLearning} from '../lib/meme-learning.mjs'

const start=new Date(2027,0,2,10).getTime(),minute=60000,scope='a'.repeat(16)
const bv=i=>'BV'+String(i).padStart(10,'0')
function temporary(t){
  const root=mkdtempSync(join(tmpdir(),'life-rhythm-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  return root
}
const settings=()=>({masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',
  autonomousPlannerDailyLimit:24,autonomousPlannerMinutes:20,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,memeMemoryEnabled:true})
const thought='过一阵想再看看雨后的水面'
function setup(t,{local=false,answer={},todos=[],free=false}={}){
  const root=temporary(t),cfg=settings(),calls=[]
  let time=start,account=scope,gen=1,reads=0
  const now=()=>time,getAccountTag=()=>account
  const events=createLifeAgentEvents({stateDir:root,getAccountTag,now})
  const invoke=async prompt=>{
    calls.push(prompt)
    return JSON.stringify(calls.length===1?{...(free?{next:'rest'}:{action:'skip'}),current_thought:thought,
      revisit_minutes:90,on_new_experience:true,...answer}:{action:'skip',current_thought:null})
  }
  const open=()=>createAutonomousPlanner({dataDir:root,now,getConfig:()=>cfg,getTodos:()=>todos,
    getLifeAccountTag:getAccountTag,getLifeAccountGeneration:()=>gen,getInstantThoughtRecoveryScope:()=>local?null:account.repeat(4),
    isLocalOwnerMode:()=>local,getLocalOwnerScope:getAccountTag,isLocalOwnerSessionCurrent:key=>key===account,
    getLifeEvents:()=>[],getLifeEventStatus:()=>{reads++;return events.status()},
    getRetainedThoughts:()=>[],updateRetainedThoughts:()=>assert.fail(),getLifeVoice:()=>'日常生活',
    invokeModel:invoke,invokeLocalModel:invoke,...(free?{invokeMotivation:invoke,getOwnerChatReadiness:()=>({eligible:true,idleEligible:true,idleSourceKey:'idle'})}:{}),
    executeRead:()=>assert.fail(),updateTodo:()=>assert.fail(),reflect:()=>assert.fail()})
  return {root,now,cfg,open,calls,events,at:m=>{time=start+m*minute},switchAccount:()=>{account='b'.repeat(16);gen++},reads:()=>reads}
}
test('生活选择可延后，跨进程重读时不披露，真实新经历只提前一次且不突破间隔',async t=>{
  const f=setup(t)
  const p=f.open()
  const result=await p.tick()
  assert.equal(result.result,'voluntary-rest',JSON.stringify(result))
  assert.match(f.calls[0],/revisit_minutes/)
  assert.equal(p.status().nextDecisionAt,start+90*minute)
  assert.doesNotMatch(JSON.stringify(p.status()),new RegExp(thought))
  const later=f.open()
  assert.equal(later.status().nextDecisionReason,'thought-revisit')
  f.at(4)
  const receipt={kind:'video_comment',sourceRef:'1'.repeat(16)}
  assert.ok(f.events.recordVerifiedCompletion(receipt).followupQueued)
  assert.equal(later.status().nextDecisionAt,start+90*minute)
  f.at(8)
  assert.equal(later.status().nextDecisionAt,start+20*minute)
  assert.equal((await later.tick()).skipped,'cooldown')
  f.at(20)
  assert.equal((await later.tick()).result,'voluntary-rest')
  assert.equal(f.calls.length,2)
  assert.ok(f.calls[1].includes(thought))
  assert.equal(f.events.recordVerifiedCompletion(receipt).followupQueued,false)
  assert.equal((await later.tick()).skipped,'cooldown')
  assert.equal(later.status().nextDecisionAt,start+40*minute)
})
test('自由思考可主动休息并延时，选择不让新经历提前，切号不沿用',async t=>{
  const f=setup(t,{free:true,answer:{on_new_experience:false}})
  const p=f.open()
  await p.tick()
  assert.equal(f.calls.length,1)
  assert.equal(p.status().nextDecisionAt,start+90*minute)
  f.at(5);f.events.recordVerifiedCompletion({kind:'video_comment',sourceRef:'3'.repeat(16)})
  f.at(25);assert.equal((await p.tick()).skipped,'cooldown')
  f.switchAccount();assert.equal(p.status().nextDecisionAt,f.now())
})
test('仅本地念头不读取平台，定时意愿不覆盖暂停、零预算与活动时段',async t=>{
  const f=setup(t,{local:true}),p=f.open()
  await p.tick()
  assert.equal(p.status().nextDecisionAt,start+90*minute)
  assert.doesNotMatch(f.calls[0],/on_new_experience/)
  f.at(25);assert.equal((await p.tick()).skipped,'cooldown')
  f.at(95);f.cfg.masterEnabled=false;await p.tick()
  f.cfg.masterEnabled=true;f.cfg.autonomousPlannerDailyLimit=0;await p.tick()
  f.cfg.autonomousPlannerDailyLimit=24;f.cfg.autonomousPlannerStartHour=14;await p.tick()
  assert.equal(f.calls.length,1);assert.equal(f.reads(),0)
  f.cfg.autonomousPlannerStartHour=0;await p.tick();assert.equal(f.calls.length,2)
})
test('损坏或超范围时间不缩短间隔，模型退避仍优先',async t=>{
  const f=setup(t,{answer:{revisit_minutes:'5'}}),p=f.open()
  await p.tick()
  assert.equal(p.status().nextDecisionAt,start+20*minute)
  const path=join(f.root,'autonomous-planner.json')
  const state=JSON.parse(readFileSync(path))
  writeFileSync(path,JSON.stringify({...state,modelRetryAt:start+120*minute}))
  f.at(30);assert.equal((await p.tick()).skipped,'model-backoff');assert.equal(f.calls.length,1)
})
test('八项之外的旧待办在不断新增时仍可见，未选择不改变待办',async t=>{
  const todo=i=>({id:i.toString(16).padStart(24,'a'),type:'watch_video',source:'owner',status:'open',title:'候选题目'+i+'号',createdAt:start-i*minute,bvid:bv(i)})
  const todos=Array.from({length:18},(_,i)=>todo(i+1)),before=JSON.stringify(todos)
  const f=setup(t,{todos,answer:{revisit_minutes:10}}),p=f.open()
  for(let i=0;i<3;i++){
    f.at(i*21);await p.tick();todos.unshift(todo(50+i))
  }
  assert.equal(f.calls.length,3)
  for(let i=1;i<=18;i++)assert.ok(f.calls.some(p=>p.includes('候选题目'+i+'号')),String(i))
  assert.equal(JSON.stringify(todos.slice(3)),before)
})
test('满页首页仍可主动续读，重开后两批均可选，旧账号和重复刷新被拒绝',t=>{
  const dir=temporary(t),open=()=>createLifeOpportunities({stateDir:dir,getAccountTag:()=>scope,getCredential:()=>null,now:()=>start})
  const proof=n=>({ok:true,verified:true,videos:Array.from({length:5},(_,i)=>({bvid:bv(i+n),title:'公开候选'+(i+n)}))})
  const life=open(),{id}=life.beginHomeDiscovery('b'.repeat(24),proof(1),scope)
  const menu=()=>continuationMenu(open().continuations()[0],{at:start,homeBrowseAvailable:true})
  assert.ok(menu().some(x=>x.action==='browse_home_more'))
  assert.equal(life.browseHomeMore(id,proof(6),'c'.repeat(16)).ok,false)
  assert.equal(life.browseHomeMore(id,proof(6),scope).added,5)
  assert.equal(open().browseHomeMore(id,proof(11),scope).ok,false)
  assert.equal(menu().find(x=>x.action==='inspect_exploration').videos.length,10)
  for(const i of [1,10,11]){
    const d=parseContinuationDecision(JSON.stringify({action:'inspect_exploration',id,bvid:bv(i)}),menu())
    assert.equal(d.action,i===11?'stop':'inspect_exploration')
  }
})

function sqlite(t){
  const home=temporary(t)
  const run=(file,args,input)=>JSON.parse(execFileSync(process.env.PYTHON||'python',[file,...args],{input:JSON.stringify(input),timeout:8000,encoding:'utf8'}))
  const call=(mode,payload={})=>run(fileURLToPath(new URL('../lib/meme-learning-admin.py',import.meta.url)),[home,mode],payload)
  const backup=(mode,dir,payload={})=>run(fileURLToPath(new URL('../lib/data-backup-sqlite.py',import.meta.url)),[mode,dir],payload)
  const sql=script=>execFileSync(process.env.PYTHON||'python',['-c',"import sqlite3,sys\nwith sqlite3.connect(sys.argv[1]) as c:\n "+script,join(home,'meme-memory.sqlite3')],{timeout:8000})
  assert.ok(call('observe',{videos:[]}).ok)
  const engine=invokeModel=>createMemeLearning({getConfig:settings,read:o=>call('list',o),invokeModel,commit:o=>call('commit',o)})
  return {home,call,engine,backup,sql}
}
test('满池、暂存和持续新增，主动放下仍能跨重启看完原组，备份恢复沿用进度',async t=>{
  const {home,sql,call,engine,backup}=sqlite(t)
  sql(`c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at,status) VALUES(?,?,?,'标题','2027',?)",[(f'观察{i}',f'BV{i:010d}',f'【观察{i}】','pending' if i<300 else 'parked-title') for i in range(630)])`)
  const seen=new Set()
  const pass=async p=>{
    const rows=JSON.parse(p.split('\n').at(-1))
    for(const r of rows)seen.add(r.id)
    return '{"entries":[],"considered_ids":[]}'
  }
  const status=await engine(pass).status()
  assert.equal(status.available,630);assert.ok(status.nextAfter)
  const second=await engine(pass).status(status.nextAfter)
  assert.ok(second.parkedTitleHints.some(x=>x.name==='观察629'))
  for(let i=0;i<24&&seen.size<630;i++){
    const offer=await engine(pass).opportunity()
    assert.equal((await offer.run(()=>true)).skipped,'voluntary-pass')
    const r=call('observe',{videos:[{bvid:bv(900+i),title:'【后来线索'+i+'】'}]})
    assert.equal(r.parkedNow,1)
  }
  for(let i=1;i<=630;i++)assert.ok(seen.has(i),String(i))
  assert.equal(call('list').review.reviewed,0)
  const target=sqlite(t)
  assert.ok(backup('restore',target.home,backup('export',home)).ok)
  assert.deepEqual(target.call('list',{review:true}),call('list',{review:true}))
})
test('大组跨页按原编号复核，未展示和过期来源不能结算，失败不推进',async t=>{
  const {sql,call,engine}=sqlite(t)
  sql(`c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES('天空漫步',?,?,'标题','2027')",[(f'BV{i:010d}',f'【天空漫步】{i}') for i in range(310)])`)
  const before=call('list',{review:true})
  const stale=await engine(()=>assert.fail()).opportunity()
  sql("c.execute(\"UPDATE meme_observations SET evidence='更新' WHERE id=1\")")
  assert.equal((await stale.run(()=>true)).skipped,'evidence-changed')
  assert.deepEqual(call('list',{review:true}).window,before.window)
  const invalid=await engine(async()=>'{"entries":[],"considered_ids":[310]}').reflect()
  assert.equal(invalid.ok,false)
  assert.deepEqual(call('list',{review:true}).window,before.window)
  const proposal=ids=>({name:'天空漫步',kind:'系列',meaning:'三个视频标题均出现此名称，含义待进一步核实。',observation_ids:ids})
  assert.equal(call('commit',{entries:[proposal([1,2,3])],observations:before.rows.slice(0,3)}).reviewed,0)
  assert.equal(call('commit',{entries:[proposal([1,2])]}).reviewed,0)
  assert.equal(call('commit',{entries:[proposal([302,303,304])],observations:call('list',{after:300}).rows}).reviewed,3)
  assert.equal(call('commit',{entries:[proposal([302,303,304])]}).reviewed,0)
})
test('主池和暂存同名三来源确实结算，单条不冒充认识',async t=>{
  const {sql,engine,call}=sqlite(t)
  sql(`c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at,status) VALUES('午后列车',?,'【午后列车】','标题','2027',?)",[(f'BV{i:010d}','pending' if i==1 else 'parked-title') for i in range(3)])`)
  const offer=await engine(async p=>{
    const ids=JSON.parse(p.split('\n').at(-1)).map(x=>x.id)
    assert.equal(ids.length,3)
    return JSON.stringify({considered_ids:ids,entries:[{name:'午后列车',kind:'系列',meaning:'多个视频标题均出现此名称，实际用法待进一步确认。',observation_ids:ids}]})
  }).opportunity()
  assert.equal((await offer.run(()=>true)).reviewed,3)
  assert.equal(call('list').available,0)
})

test('两批作者候选和早期步骤在自选暂停后重现，完整预约记录不变',t=>{
  let time=start
  const dir=temporary(t),open=()=>createLifeOpportunities({stateDir:dir,getAccountTag:()=>scope,getCredential:()=>({dedeuserid:'12345'}),now:()=>time})
  const life=open(),videos=n=>Array.from({length:5},(_,i)=>({bvid:bv(i+n),title:'候选'+(i+n)}))
  const {id}=life.beginHomeDiscovery('c'.repeat(24),{ok:true,verified:true,videos:videos(1)},scope)
  const read=n=>assert.ok(life.completeExploration(id,bv(n),{ok:true,bvid:bv(n),title:'核实'+n},scope).ok)
  for(const i of [1,2]){
    read(i)
    assert.ok(life.inspectCreatorSpace(id,{ok:true,bvid:bv(i),creatorUid:'13345',accountUid:'12345',videos:videos(i*10)},scope).ok)
  }
  read(3)
  assert.equal(life.continuations()[0].creatorVideos[0].bvid,bv(20))
  assert.ok(life.pauseExploration(id,60*minute,scope).ok)
  assert.equal(life.continuations().length,0)
  time+=61*minute
  const row=open().continuations()[0]
  assert.equal(row.creatorVideos[0].bvid,bv(10))
  assert.equal(row.episodeHistory[0].action,'browse-home')
  assert.equal(row.episodeHistory.at(-1).bvid,bv(3))
  assert.equal(open().reservationIntentions()[0].creatorVideos.length,10)
})
