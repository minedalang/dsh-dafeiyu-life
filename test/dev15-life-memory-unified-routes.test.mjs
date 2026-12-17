import {EPISODIC_MAX_EPISODES} from '../lib/episodic-limits.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createEmotionRecall} from '../lib/emotion-recall.mjs'

const ACCOUNT_TAG='a'.repeat(16) // Verified current account for public-model fixture
const T=Date.parse('2026-10-28T12:00:00Z')
const video='BV1Q541167Qp',second='BV1Q541167Qg'
const key='watch:2026-10-10:'+video
const candidate={id:'c-123456789abcdef012',key,kind:'watch',bvid:video,day:'2026-10-10',title:'这是一套非常特别的系列影片第一集'}
const memory={id:'m-old',source:'life-reflection',memoryKind:'experience',text:'我从这个视频的系列中学到值得认真观看。',evidenceKeys:[candidate.id],importance:0.9}
const fresh={kind:'watch',bvid:second,day:'2026-10-28',title:'这是一套非常特别的系列影片第二集'}
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'dsh-unified-gateway-'))
 let time=T
 const cfg={mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30,mainSessionMemoryThreshold:.25}
 const gateway=createLifeMemoryGateway({getAccountTag:()=>ACCOUNT_TAG,dataDir:dir,getConfig:()=>cfg,now:()=>time,logger:{warn(){}}})
 gateway.recordEvents([{accountTag:ACCOUNT_TAG,kind:'watch',key,bvid:video,title:candidate.title,day:'2026-10-10'}])
 return {dir,gateway,cfg,setTime:t=>{time=t},now:()=>time,cleanup:()=>{gateway.close();rmSync(dir,{recursive:true,force:true})}}
}

test('情绪回忆旧候选只提供索引 ID；当前清晰副本投影原始可用证据，模糊后不恢复 BV/标题',()=>{
 const f=fixture()
 try{
  const clear=f.gateway.emotionEvidence([candidate]);assert.equal(clear.length,1)
  assert.equal(clear[0].bvid,video)
  assert.match(clear[0].title,/系列影片第一集/)
  f.setTime(T+90*86400000)
  assert.deepEqual(f.gateway.emotionEvidence([candidate]),[])
  assert.deepEqual(f.gateway.recall({query:video,domain:'bili-explore'}),[])
  assert.deepEqual(f.gateway.reflectionEvidence([key]),[])
 }finally{f.cleanup()}
})

test('视频探索只使用自己的公开视频经历；社交回忆可查公开留言，不冒充私密经历',()=>{
 const f=fixture()
 try{
  f.gateway.recordEvents([{accountTag:ACCOUNT_TAG,kind:'social',key:'social:123:'+video+':12345',bvid:video,uid:'123',text:'公开讨论星空',at:T}])
  const watches=f.gateway.recall({query:'系列影片',domain:'bili-explore',maxItems:4})
  assert.equal(watches.length,1);assert.equal(watches[0].kind,'watch')
  assert.ok(f.gateway.recall({query:'公开讨论星空',domain:'bili-life',role:'stranger',actorUid:'456'}).some(e=>/另一位观众.*公开讨论星空/.test(e.summary)))
  assert.ok(f.gateway.recall({query:'系列影片',domain:'bili-life',role:'friend',actorUid:'123'}).some(e=>e.kind==='watch'))
  const retriever=createMemoryRetriever({getMemories:()=>[{id:'private',category:'stable_profile',text:'主人的私人住址',事实键:'主人.地址'}],getConfig:()=>({...f.cfg,mainSessionMemoryMaxItems:3}),
    getEpisodes:(q,o)=>f.gateway.recall({query:q,...o}),getEpisodeCandidates:()=>[]})
  const context=retriever.localContext('系列影片','video')
  assert.match(context,/系列影片/)
  assert.doesNotMatch(context,/私人住址/)
 }finally{f.cleanup()}
})

test('B站公开记忆总数上限包含公开知识及相关公开经历，不混淆人物',()=>{
 const f=fixture()
 try{
  const r1='social:123:'+video+':12345',r2='social:123:'+second+':54321'
  f.gateway.recordEvents([{accountTag:ACCOUNT_TAG,kind:'social',key:r1,bvid:video,uid:'123',text:'你还记得我吗',day:'2026-10-27'},
   {accountTag:ACCOUNT_TAG,kind:'social',key:r2,bvid:second,uid:'123',text:'你好我又回来啦',day:'2026-10-28'},
   {accountTag:ACCOUNT_TAG,kind:'social',key:'social:789:'+second+':33333',bvid:second,uid:'789',text:'公开讨论的风筝比赛',at:T}])
  const approved=Array.from({length:5},(_,i)=>({id:'pub'+i,text:'聊天与记忆的公开经验 '+i,source:'owner-public-approved',visibility:'public',publicApproved:true}))
  const retriever=createMemoryRetriever({getMemories:()=>approved,getConfig:()=>({...f.cfg,mainSessionMemoryMaxItems:6}),getEpisodes:(q,o)=>f.gateway.recall({query:q,...o}),getEpisodeCandidates:()=>[]})
  const actual=retriever.socialContext('你好我又回来啦',{actorUid:'123',role:'friend',maxItems:2,maxChars:1000})
  assert.ok(actual.split('\n').filter(s=>s.startsWith('- ')).length<=2,actual)
  assert.match(actual,/回来/)
  assert.doesNotMatch(actual,/风筝比赛/)
  assert.match(retriever.socialContext('风筝比赛',{actorUid:'456',role:'stranger'}),/另一位观众.*风筝比赛/)
 }finally{f.cleanup()}
})

test('情绪回忆在 AI 决策过程中遗忘，则不外发旧候选细节',async()=>{
 const f=fixture()
 let called=0,sent=0
 try{
  mkdirSync(join(f.dir,'life-memory'),{recursive:true})
  writeFileSync(join(f.dir,'life-memory','candidates.json'),JSON.stringify({candidates:[candidate]}))
  const engine=createEmotionRecall({dataDir:f.dir,getConfig:()=>({...f.cfg,masterEnabled:true,emotionSystemEnabled:true,emotionRecallEnabled:true,
   emotionRecallMainEnabled:true,emotionRecallDmEnabled:false,emotionRecallStartHour:0,emotionRecallEndHour:24,
   emotionRecallDailyLimit:1,emotionRecallRecentDays:3,emotionRecallMinAgeDays:2}),
   getEmotion:()=>({enabled:true,mood:'curious',intensity:60,updatedAt:new Date(f.now()-120000).toISOString()}),
   getRecentEvents:()=>[fresh],getMemories:()=>[memory],getEvidenceRows:rows=>f.gateway.emotionEvidence(rows),
   canMain:()=>true,now:f.now,invokeModel:async(prompt)=>{called++;const x=JSON.parse(prompt.split('<verified_candidates>')[1].split('</verified_candidates>')[0]);
    f.setTime(T+90*86400000);return JSON.stringify({action:'share',key:x[0].key,memory_id:x[0].memoryId,channel:'main'})},
   sendMain:async()=>{sent++;return {ok:true}},sendDm:async()=>{sent++;return {ok:true}},logger:{warn(){}}})
  const result=await engine.tick()
  assert.equal(called,1)
  assert.equal(sent,0)
  assert.equal(result.skipped,'memory-no-longer-available')
 }finally{f.cleanup()}
})

test('主 Session 主动回忆共用一次动态召回结果，不再叠加无配额的经历列表',async()=>{
 const {createLongTermMemory}=await import('../lib/long-term-memory.mjs')
 const dir=mkdtempSync(join(tmpdir(),'dsh-unified-session-'))
 const tools=[]
 const agent={id:'test-room',sessionId:'test-room',session:{snapshotEvents:()=>[]},ctx:{
  on(){return ()=>{}},systemPrompt:{section(){return ()=>{}},context(){return ()=>{}}},
  tools:{register(t){tools.push(t);return ()=>{}}}
 }}
 let calls=0,sideChannel=0
 const retriever={localContext:()=>'',retrieve:async()=>{calls++;return {context:'【统一配额】\n- 一条事实\n- 一次经历',episodes:[{id:'event-1',kind:'watch',summary:'一次经历'}]}}}
 const mem=createLongTermMemory({dataDir:dir,dshHome:dir,agents:{get:()=>agent,list:()=>[agent]},
  getConfig:()=>({mainSessionId:'test-room',mainSessionMemoryEnabled:true}),defineTool:x=>x,
  getRetriever:()=>retriever,getExperienceRecall:()=>{sideChannel++;return Array.from({length:15},(_,i)=>({summary:'未计配额经历 '+i}))},logger:{warn(){}}})
 try{
  mem.start()
  const result=await tools.find(x=>x.name==='dafeiyu_life_recall').execute({query:'上次聊什么',limit:20})
  assert.equal(calls,1)
  assert.equal(sideChannel,0)
  assert.equal(result.experiences.length,1)
  assert.doesNotMatch(JSON.stringify(result),/未计配额经历/)
 }finally{mem.stop();rmSync(dir,{recursive:true,force:true})}
})

function healthFixture(){
 const dir=mkdtempSync(join(tmpdir(),'dsh-life-memory-health-'))
 let time=Date.parse('2026-11-01T12:00:00Z')
 const gateway=createLifeMemoryGateway({
  getAccountTag:()=>ACCOUNT_TAG,
  dataDir:dir,
  getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30,mainSessionMemoryThreshold:.25}),
  now:()=>time,
  logger:{warn(){}},
 })
 return {gateway,setTime:t=>{time=t},cleanup:()=>{gateway.close();rmSync(dir,{recursive:true,force:true})}}
}

test('life-memory status exposes capacity and occupancy health metrics',()=>{
 const f=healthFixture()
 try{
  f.gateway.recordEvents([
   {accountTag:ACCOUNT_TAG,kind:'watch',key:'watch:2026-11-01:BV1Q541167Qp',bvid:'BV1Q541167Qp',day:'2026-11-01',title:'清晰视频一'},
   {accountTag:ACCOUNT_TAG,kind:'social',key:'social:123:BV1Q541167Qp:11',bvid:'BV1Q541167Qp',uid:'123',text:'你好呀',day:'2026-11-01'},
   {accountTag:ACCOUNT_TAG,kind:'comment',key:'comment:BV1Q541167Qp:99',bvid:'BV1Q541167Qp',rpid:'99',text:'我当时写了评论',day:'2026-11-01'},
   {accountTag:ACCOUNT_TAG,kind:'action',verified:true,action:'video_like',bvid:'BV1Q541167Qp',title:'清晰视频一',key:`life-action:${ACCOUNT_TAG}:video_like:1`,at:Date.parse('2026-11-01T12:01:00Z')}
  ])
  const status=f.gateway.status()
  assert.equal(status.ok,true)
  assert.equal(status.health.capacity.limit,EPISODIC_MAX_EPISODES)
  assert.equal(status.health.capacity.used,4)
  assert.equal(status.health.capacity.remaining,EPISODIC_MAX_EPISODES-4)
  assert.equal(status.health.byKind.find(x=>x.key==='watch')?.count,1)
  assert.equal(status.health.byKind.find(x=>x.key==='action')?.count,1)
  assert.equal(status.health.byVisibility.find(x=>x.key==='public-event')?.count,4)
  assert.ok(status.health.topOccupants.some(x=>x.key==='social-public'&&x.count===2))
  assert.equal(status.health.topOccupants.reduce((n,r)=>n+r.count,0),status.total)
  f.setTime(Date.parse('2027-05-01T12:00:00Z'))
  const faded=f.gateway.status();assert.equal(faded.counts.forgotten,4);assert.equal(faded.health.topOccupants.reduce((n,r)=>n+r.count,0),4);assert.equal(faded.health.actions.length,0)
 }
 finally{f.cleanup()}
})

test('capacity trimming preserves meaningful clear experiences before routine actions',()=>{
 const f=healthFixture()
 try{
  const anchorBvid='BV1Q541167Qp'
  f.gateway.recordEvents([{accountTag:ACCOUNT_TAG,kind:'watch',key:`watch:2026-11-01:${anchorBvid}`,bvid:anchorBvid,day:'2026-11-01',title:'要保留的重要视频'}])
  const actions=[]
  for(let i=0;i<EPISODIC_MAX_EPISODES;i++)actions.push({
   accountTag:ACCOUNT_TAG,
   kind:'action',
   verified:true,
   action:'video_like',
   bvid:'BV1Q541167Qg',
   title:'日常点赞',
   key:`life-action:${ACCOUNT_TAG}:video_like:${i}`,
   at:Date.parse('2026-11-01T12:00:00Z')+i
  })
  f.gateway.recordEvents(actions)
  const status=f.gateway.status()
  assert.equal(status.total,EPISODIC_MAX_EPISODES)
  assert.equal(status.health.capacity.used,EPISODIC_MAX_EPISODES)
  assert.equal(status.health.byKind.find(x=>x.key==='watch')?.count,1)
  assert.equal(status.health.byKind.find(x=>x.key==='action')?.count,EPISODIC_MAX_EPISODES-1)
  const days=status.health.eventsByDay;assert.equal(days.reduce((n,x)=>n+x.added,0),EPISODIC_MAX_EPISODES+1);assert.equal(days.reduce((n,x)=>n+x.evicted,0),1);assert.equal(days.reduce((n,x)=>n+x.byKind.action,0),1);assert.equal(days.reduce((n,x)=>n+x.naturallyForgotten,0),0);assert.equal(days.reduce((n,x)=>n+x.evictedByStage.clear,0),1);assert.equal(days.reduce((n,x)=>n+x.evictedByStage.unknown,0),0)
  const recalled=f.gateway.recall({query:anchorBvid,domain:'main-session',maxItems:4,maxChars:1200})
  assert.ok(recalled.some(row=>row.bvid===anchorBvid&&row.kind==='watch'))
 }
 finally{f.cleanup()}
})

test('health records observed transitions without inventing prior days or counting recall as adoption',()=>{
 const f=fixture();try{
 const before=f.gateway.status().health.eventsByDay;assert.equal(before.reduce((n,x)=>n+x.added,0),1)
 const e={accountTag:ACCOUNT_TAG,kind:'watch',key:'watch:fresh-health',bvid:second,title:'我看到一只长耳兔在窗边耐心等待雨停下来',at:T}
 f.gateway.recordEvents([e]);f.gateway.recordEvents([e]);const row=f.gateway.recall({query:second,domain:'main-session',role:'owner'})[0];assert.ok(row)
 assert.equal(f.gateway.status().health.eventsByDay.reduce((n,x)=>n+x.added,0),2)
 assert.equal(f.gateway.reinforceQuotedPublicEpisode({accountTag:ACCOUNT_TAG,id:row.id,quote:'编造的记忆正文不可用于实际采用证明'}).updated,0)
 assert.equal(f.gateway.reinforceQuotedPublicEpisode({accountTag:ACCOUNT_TAG,id:row.id,quote:e.title}).updated,1)
 assert.equal(f.gateway.reinforceQuotedPublicEpisode({accountTag:ACCOUNT_TAG,id:row.id,quote:e.title}).updated,0)
 assert.equal(f.gateway.status().health.eventsByDay.reduce((n,x)=>n+x.reinforcedByQuote,0),1)
 f.setTime(T+200*86400000);const after=f.gateway.status().health.eventsByDay;assert.ok(after.some(x=>x.naturallyForgotten>0));assert.equal(after.reduce((n,x)=>n+x.evicted,0),0)
 }finally{f.cleanup()}
})

test('legacy eviction stage counts distinguish known forgotten and unknown historical stages',()=>{
 const f=fixture();try{
  const d=JSON.parse(readFileSync(f.gateway.file,'utf8')),date=new Date(T).toLocaleDateString('en-CA');d.healthEvents=[{date,evicted:10,evictedForgotten:3,added:10}];writeFileSync(f.gateway.file,JSON.stringify(d));
  const row=f.gateway.status().health.eventsByDay[0];assert.deepEqual(row.evictedByStage,{clear:0,fuzzy:0,trace:0,forgotten:3,unknown:7});assert.equal(row.evicted,10);assert.equal(row.evictedForgotten,3)
 }finally{f.cleanup()}
})

test('capacity stage diagnostics record actual fuzzy eviction without modifying the legacy ranking',()=>{
 const f=healthFixture();try{
  const at=Date.parse('2026-11-01T12:00:00Z'),key='watch:eviction-fuzzy'
  f.gateway.recordEvents([{accountTag:ACCOUNT_TAG,kind:'watch',key,bvid:video,title:'旧视频',at}]);f.setTime(at+35*86400000)
  assert.equal(f.gateway.status().counts.fuzzy,1)
  const freshAt=at+35*86400000;f.gateway.recordEvents(Array.from({length:EPISODIC_MAX_EPISODES},(_,i)=>({accountTag:ACCOUNT_TAG,kind:'action',verified:true,action:'video_like',bvid:second,title:'新动作',key:`life-action:${ACCOUNT_TAG}:video_like:${i}`,at:freshAt})))
  const status=f.gateway.status();assert.equal(status.total,EPISODIC_MAX_EPISODES);assert.equal(status.counts.fuzzy,0);assert.equal(status.health.eventsByDay.reduce((n,row)=>n+row.evictedByStage.fuzzy,0),1);assert.equal(status.health.eventsByDay.reduce((n,row)=>n+row.evictedByStage.clear,0),0)
 }finally{f.cleanup()}
})
