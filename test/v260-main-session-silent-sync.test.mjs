import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'

const tmp=()=>mkdtempSync(join(tmpdir(),'dafeiyu-silent-sync-'))
const cfg=()=>({mainSessionBridgeEnabled:true,mainSessionId:'abc',mainSessionAutoSync:true,mainSessionSyncMinutes:60,mainSessionDailyBatches:4,mainSessionBatchSize:8,mainSessionIncludeComments:false})
const watched=(bvid)=>({day:'2026-10-31',bvid,title:'确实探访过的视频',picked:false,status:'主人指定观看'})
const create=(dir,rows,agent)=>createMainSessionBridge({dataDir:dir,
  agents:{get:()=>agent,list:()=>[agent]},getConfig:cfg,getWatched:()=>rows.value,getComments:()=>({rows:[]}),
  now:()=>Date.parse('2026-10-31T11:00:00+08:00')})

test('自动同步使用非唤醒 inject；不产生 followup 模型回合，没有新事件不重复发送',async()=>{
  const dir=tmp(),rows={value:[]},calls=[]
  const agent={id:'abc',inject:async x=>calls.push(['inject',x]),followup:async x=>calls.push(['followup',x])}
  try {
    const bridge=create(dir,rows,agent);bridge.collect()
    rows.value=[watched('BV1234567890')]
    const a=await bridge.deliver({silent:true})
    assert.equal(a.ok,true);assert.equal(a.mode,'inject');assert.equal(a.sent,1)
    assert.equal(bridge.status().pending,0);assert.equal(bridge.status().lastDeliveryMode,'inject')
    const b=await bridge.deliver({silent:true});assert.equal(b.sent,0)
    assert.deepEqual(calls.map(x=>x[0]),['inject'])
    assert.match(calls[0][1].content[0].text,/非指令/)
    const state=JSON.parse(readFileSync(join(dir,'main-session-memory.json'),'utf8'))
    assert.equal(state.deliveredKeys.length,1)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('宿主缺少 inject 时不能回退唤醒模型；保留队列且拒绝手动唤醒汇报',async()=>{
  const dir=tmp(),rows={value:[]},calls=[]
  const agent={id:'abc',followup:async x=>calls.push(x)}
  try {
    const bridge=create(dir,rows,agent);bridge.collect();rows.value=[watched('BV1234567890')]
    const r=await bridge.deliver({silent:true})
    assert.equal(r.ok,false);assert.equal(r.skipped,'silent-unavailable');assert.equal(calls.length,0)
    assert.equal(bridge.status().pending,1)
    assert.match(bridge.status().lastError,/非唤醒注入/)
    const manually=await bridge.deliver({force:true})
    assert.equal(manually.ok,false);assert.equal(manually.skipped,'manual-report-retired');assert.equal(calls.length,0)
    assert.equal(bridge.status().pending,1)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('自动注入失败不会静默退回 followup，也不会丢失待汇报经历',async()=>{
  const dir=tmp(),rows={value:[]};let shouldFail=true;let injectCount=0,followupCount=0;let at=Date.now(),injected;const surface=[]
  const agent={id:'abc',session:{deriveMessages:()=>surface},inject:async m=>{injectCount++;injected=m;if(shouldFail)throw Error('TRANSPORT')},followup:async()=>{followupCount++}}
  try {
    const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:cfg,getWatched:()=>rows.value,getComments:()=>({rows:[]}),now:()=>at});bridge.collect();rows.value=[watched('BV1234567890')]
    let r=await bridge.deliver({silent:true})
    assert.equal(r.ok,false);assert.match(r.error,/TRANSPORT/)
    assert.equal(bridge.status().pending,1);assert.equal(followupCount,0)
    shouldFail=false;r=await bridge.deliver({silent:true});assert.equal(r.skipped,'delivery-unknown');assert.equal(injectCount,1)
    at+=3600000;const restarted=create(dir,rows,agent);r=await restarted.deliver({silent:true});assert.equal(r.skipped,'delivery-unknown');assert.equal(injectCount,1)
    surface.push(injected);r=await restarted.deliver({silent:true});assert.equal(r.ok,true);assert.equal(restarted.status().pending,0)
    assert.equal(injectCount,1);assert.equal(followupCount,0)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('并发同步不得重复发消息，且异步注入期间新收集的事件不能被旧快照覆盖',async()=>{
  const dir=tmp(),rows={value:[]},calls=[];let release=()=>{};let started=()=>{}
  const waiting=new Promise(resolve=>release=resolve)
  const entered=new Promise(resolve=>started=resolve)
  const agent={id:'abc',inject:async m=>{calls.push(m);started();await waiting},followup:async()=>{throw Error('unexpected followup')}}
  try {
    const bridge=create(dir,rows,agent);bridge.collect();rows.value=[watched('BV1234567890')]
    const inflight=bridge.deliver({silent:true});await entered
    const concurrent=await bridge.deliver({silent:true})
    assert.equal(concurrent.skipped,'busy')
    rows.value=[...rows.value,watched('BV0987654321')]
    bridge.collect()
    release();const done=await inflight;assert.equal(done.ok,true)
    assert.equal(done.pending,1);assert.equal(bridge.status().pending,1)
    const next=await bridge.deliver({silent:true});assert.equal(next.sent,1)
    assert.equal(calls.length,2);assert.equal(bridge.status().pending,0)
  }finally{release();rmSync(dir,{recursive:true,force:true})}
})

test('定时同步入口明确调用 silent 模式，不直接唤醒主 Session',()=>{
  const src=readFileSync(new URL('../lib/main-session-bridge.mjs',import.meta.url),'utf8')
  assert.match(src,/const tick=tracked\(tickAdmitted\)/)
  assert.match(src,/const tickAdmitted=async\(\)=>[\s\S]*?await deliver\(\{silent:true\}\)/)
})


test('协作模式阻断所有主 Session 自动桥接入口且保留旧队列；恢复不重复同步',async()=>{
  const dir=tmp(),rows={value:[]},calls=[];let policy={mode:'autonomous-life',revision:0},reads=0
  const agent={id:'abc',inject:async()=>calls.push('inject'),followup:async()=>calls.push('followup'),session:{deriveMessages:()=>{reads++;return []}}}
  try{
    const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:cfg,getWatched:()=>{reads++;return rows.value},getComments:()=>({rows:[]}),getSessionIntegration:()=>policy,now:()=>Date.parse('2026-10-31T11:00:00+08:00')})
    bridge.collect();rows.value=[watched('BV1234567890')];bridge.collect()
    const before=readFileSync(bridge.file),readCount=reads
    policy={mode:'memory-foundation',revision:1};bridge.refreshIntegration()
    assert.equal(bridge.status().integrationMode,'memory-foundation');assert.equal(bridge.status().pending,1)
    assert.equal(bridge.sessionDirectory().selectedId,'abc');assert.equal(bridge.recall().length,1)
    assert.equal(bridge.collect({forceQueue:true,backfillDays:7}).ok,false)
    assert.equal((await bridge.deliver({force:true})).skipped,'integration-paused')
    assert.equal((await bridge.deliver({silent:true})).skipped,'integration-paused')
    assert.equal(bridge.canShare(),false);assert.equal((await bridge.shareRecall('回忆')).ok,false)
    assert.equal(bridge.ownerChatReadiness().eligible,false);assert.equal(bridge.mainSilenceCandidate().eligible,false)
    assert.equal((await bridge.considerShortPause()).reason,'integration-paused')
    assert.equal(bridge.reserveOwnerContact({sourceKey:'1234567890abcdef:idle:2026-10-31'}).reason,'integration-paused')
    assert.equal((await bridge.initiateOwnerChat()).ok,false)
    assert.equal((await bridge.ownerDmContext()).available,false)
    assert.equal((await bridge.injectOwnerDmExperience({type:'watch',summary:'已看'})).ok,false)
    assert.equal((await bridge.test()).ok,false)
    assert.equal(reads,readCount);assert.deepEqual(calls,[]);assert.deepEqual(readFileSync(bridge.file),before)
    policy={mode:'autonomous-life',revision:-1};assert.equal(bridge.status().integrationMode,'unavailable');assert.equal((await bridge.deliver({force:true})).ok,false)
    policy={mode:'autonomous-life',revision:2};bridge.refreshIntegration()
    assert.equal((await bridge.deliver({silent:true})).sent,1);assert.equal((await bridge.deliver({silent:true})).sent,0)
    assert.deepEqual(calls,['inject']);bridge.stop()
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('私信上下文异步读取遇到模式 ABA 不返回旧主 Session 内容',async()=>{
  const dir=tmp();let policy={mode:'autonomous-life',revision:0},release
  const agent={id:'abc',followup:async()=>{},session:{deriveMessages:()=>new Promise(resolve=>release=resolve)}}
  try{
    const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:cfg,getWatched:()=>[],getComments:()=>({rows:[]}),getSessionIntegration:()=>policy})
    const waiting=bridge.ownerDmContext();policy={mode:'memory-foundation',revision:1};bridge.refreshIntegration();policy={mode:'autonomous-life',revision:2};bridge.refreshIntegration()
    release([{role:'user',content:[{type:'text',text:'私密历史'}]}]);const result=await waiting
    assert.equal(result.available,false);assert.deepEqual(result.lines,[]);assert.equal(result.reason,'session-integration-changed');bridge.stop()
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('已交给宿主的非唤醒注入允许结算，不因模式切换重放',async()=>{
  const dir=tmp(),rows={value:[]};let policy={mode:'autonomous-life',revision:0},release,calls=0
  const agent={id:'abc',followup:async()=>{},inject:()=>{calls++;return new Promise(resolve=>release=resolve)}}
  try{
    const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:cfg,getWatched:()=>rows.value,getComments:()=>({rows:[]}),getSessionIntegration:()=>policy,now:()=>Date.parse('2026-10-31T11:00:00+08:00')})
    bridge.collect();rows.value=[watched('BV1234567890')];const sending=bridge.deliver({silent:true})
    policy={mode:'memory-foundation',revision:1};bridge.refreshIntegration();assert.equal((await bridge.deliver({force:true})).ok,false)
    release();assert.equal((await sending).sent,1);assert.equal(bridge.status().pending,0)
    policy={mode:'autonomous-life',revision:2};assert.equal((await bridge.deliver({silent:true})).sent,0);assert.equal(calls,1);bridge.stop()
  }finally{rmSync(dir,{recursive:true,force:true})}
})


test('Issue #25: registered unloaded target keeps queue and resumes one silent batch on same-target activation',async t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const dir=tmp(),rows={value:[]},calls=[],logs=[];let live=true,at=Date.parse('2026-10-31T11:00:00+08:00')
  const settings={...cfg(),masterEnabled:true,lifeAgentMode:'active',ownerSpontaneousChatEnabled:true}
  const agent={id:'abc',inject:async()=>calls.push('inject'),followup:async()=>calls.push('followup')}
  const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>live?agent:null,list:()=>[]},
    getConfig:()=>settings,getWatched:()=>rows.value,getComments:()=>({rows:[]}),getAccountTag:()=> 'a'.repeat(16),
    getWorkspaceRegistry:()=>({list:()=>[{id:'w',sessionIds:['abc']}],archivedSessionIds:[]}),
    logger:{info:m=>logs.push(m)},now:()=>at})
  const advance=async ms=>{at+=ms;t.mock.timers.tick(ms);await new Promise(resolve=>setImmediate(resolve))}
  try{
    assert.equal(bridge.status().targetState,'live');assert.equal(bridge.status().targetLive,true)
    bridge.collect();rows.value=[watched('BV1234567890')];assert.equal((await bridge.deliver({silent:true})).sent,1)
    bridge.start();await advance(5000)
    live=false;rows.value.push(watched('BV0987654321'));await advance(10000)
    assert.equal(bridge.status().targetState,'not-loaded');assert.equal(bridge.status().ownerChat.readiness.targetState,'not-loaded')
    assert.equal(bridge.status().pending,1);assert.deepEqual(calls,['inject']);assert.equal(bridge.status().ownerChat.attempts.length,0)
    await advance(15000);assert.equal(logs.length,2);assert.match(logs[0],/目标在线：live/);assert.match(logs[1],/目标未就绪：not-loaded/)
    live=true;await advance(15000);assert.equal(bridge.status().pending,0);assert.deepEqual(calls,['inject','inject'])
    await advance(15000);assert.equal(calls.length,2);assert.equal(logs.length,4);assert.match(logs[2],/已恢复在线：live/);assert.match(logs[3],/宿主注入已返回.*恢复在线补投/)
  }finally{await bridge.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})

test('Issue #25: registry absence is unavailable rather than falsely missing; archive overrides direct lookup',()=>{
  const dir=tmp();let archive=[],registry=null;const agent={id:'abc',followup:async()=>{}}
  let live=false
  const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>live?agent:null,list:()=>[]},getConfig:cfg,getWatched:()=>[],getComments:()=>({rows:[]}),getWorkspaceRegistry:()=>registry})
  try{
    assert.equal(bridge.status().targetState,'unavailable');assert.equal(bridge.instantThoughtRecoveryTarget(),null);registry={list:()=>[{id:'w',sessionIds:['abc']}],get archivedSessionIds(){return archive}}
    assert.equal(bridge.status().targetState,'not-loaded');assert.equal(bridge.instantThoughtRecoveryTarget(),'abc');live=true;assert.equal(bridge.status().targetState,'live');assert.equal(bridge.instantThoughtRecoveryTarget(),'abc')
    archive=['abc'];assert.equal(bridge.instantThoughtRecoveryTarget(),false);assert.equal(bridge.status().targetState,'archived');assert.equal(bridge.status().targetLive,false)
  }finally{bridge.stop();rmSync(dir,{recursive:true,force:true})}
})


test('Issue #25: sync bridge off still observes target transitions without writes or model contact',async t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const dir=tmp(),logs=[],calls=[];let live=false,at=new Date(2026,9,31,11).getTime(),reads=0
  const settings={...cfg(),mainSessionBridgeEnabled:false,masterEnabled:true,lifeAgentMode:'active',ownerSpontaneousChatEnabled:true}
  const agent={id:'abc',inject:async()=>calls.push('inject'),followup:async()=>calls.push('followup')}
  const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>live?agent:null,list:()=>[]},getConfig:()=>settings,
    getWatched:()=>{reads++;return []},getComments:()=>({rows:[]}),getAccountTag:()=> 'a'.repeat(16),
    getWorkspaceRegistry:()=>({list:()=>[{id:'w',sessionIds:['abc']}],archivedSessionIds:[]}),logger:{info:m=>logs.push(m)},now:()=>at})
  const advance=async ms=>{at+=ms;t.mock.timers.tick(ms);await new Promise(resolve=>setImmediate(resolve))}
  try{
    bridge.start();await advance(5000);assert.equal(bridge.sessionDirectory().targetState,'not-loaded')
    assert.equal(bridge.sessionDirectory().experienceAutoSyncEnabled,false);assert.equal(bridge.sessionDirectory().mainOwnerContactBridgeBlocked,false);assert.equal(bridge.sessionDirectory().mainOwnerContactEnabled,true)
    assert.match(logs[0],/目标未就绪：not-loaded.*自动汇报已关闭.*技术状态不是 Life 意愿/)
    live=true;await advance(10000);assert.match(logs[1],/已恢复在线：live/);assert.equal(bridge.sessionDirectory().targetLive,true)
    await advance(15000);assert.equal(logs.length,2);assert.equal(reads,0);assert.deepEqual(calls,[])
    assert.equal(bridge.ownerChatReadiness().eligible,true);assert.equal(bridge.status().pending,0)
    settings.ownerSpontaneousChatEnabled=false;assert.equal(bridge.ownerChatReadiness().eligible,false)
    assert.equal(bridge.status().ownerChat.attempts.length,0)
  }finally{await bridge.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})

test('Issue #25: unavailable silent host logs blocked receipt once, retains queue and never wakes model',async t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const dir=tmp(),logs=[],rows={value:[]},calls=[];let at=Date.parse('2026-10-31T11:00:00+08:00')
  const agent={id:'abc',followup:async()=>calls.push('followup')}
  const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:cfg,getWatched:()=>rows.value,getComments:()=>({rows:[]}),logger:{info:m=>logs.push(m)},now:()=>at})
  const advance=async ms=>{at+=ms;t.mock.timers.tick(ms);await new Promise(resolve=>setImmediate(resolve))}
  try{bridge.collect();rows.value=[watched('BV1234567890')];bridge.start();await advance(5000);assert.equal(bridge.status().pending,1)
    assert.match(logs[1],/静默同步未完成：silent-unavailable/);await advance(10000);await advance(15000)
    assert.equal(logs.length,2);assert.equal(bridge.status().pending,1);assert.deepEqual(calls,[])
    agent.inject=async()=>calls.push('inject');await advance(15000);assert.equal(bridge.status().pending,0);assert.deepEqual(calls,['inject']);assert.match(logs[2],/宿主注入已返回/)
  }finally{await bridge.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})


test('default successful automatic batches remain bounded and compaction never requeues delivered life events',async t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const dir=tmp(),rows=[],calls=[];let at=new Date().setHours(9,0,0,0),tokens=150000,native=0
  const day=new Date(at),d=[day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-')
  const agent={id:'abc',status:'idle',session:{seq:0},inject:async m=>{calls.push(m);agent.session.seq++},followup:async()=>assert.fail('automatic sync must not wake model')}
  const {createMainSessionCompactor}=await import('../lib/main-session-compaction.mjs')
  const policy={id:'abc',allowed:true,memorySettlementRequired:false}
  const compactor=createMainSessionCompactor({getPolicy:()=>policy,getAgent:()=>agent,getServices:()=>({tokenMeter:{measure:()=>({totalTokens:tokens})},compaction:{compactNow:()=>{native++;agent.session.seq++;tokens=29000;return {summary:'fixture native'}}}}),now:()=>at})
  const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:cfg,getWatched:()=>rows,getComments:()=>({rows:[]}),now:()=>at,logger:{info(){}}})
  try{
    bridge.collect();for(let i=0;i<40;i++)rows.push({...watched('BV'+String(i).padStart(10,'0')),day:d,title:'PRIVATE-LIFE-EVENT-'+i,why:'private event body'})
    bridge.start();for(let i=0;i<4;i++){t.mock.timers.tick(i===0?5000:15000);await new Promise(resolve=>setImmediate(resolve));assert.equal(calls.length,i+1);at+=3600000}
    assert.equal((await bridge.deliver({silent:true})).skipped,'daily-limit');assert.equal(bridge.status().pending,8);assert.equal(calls.length,4)
    for(const m of calls){assert.equal(m.source.kind,'plugin:dsh-dafeiyu-life');assert.match(m.content[0].text,/8 件真实事件/);assert.doesNotMatch(m.content[0].text,/PRIVATE-LIFE-EVENT|private event body|BV000/)}
    await compactor.check();assert.equal(native,1);assert.equal(compactor.status().tokens,29000)
    bridge.collect();assert.equal(bridge.status().pending,8);await compactor.check();assert.equal(native,1);assert.equal(calls.length,4)
    const reopened=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:cfg,getWatched:()=>rows,getComments:()=>({rows:[]}),now:()=>at});reopened.collect();assert.equal(reopened.status().pending,8);reopened.stop()
  }finally{compactor.stop();await bridge.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})


test('legacy collect-only preference stays off; reporting on/off does not erase memory or wake host',async()=>{
 const dir=tmp(),rows={value:[]},settings={...cfg(),mainSessionAutoSync:false},calls=[],observed=[]
 const agent={id:'abc',inject:async m=>calls.push(m),followup:async()=>assert.fail('manual report wakes model')}
 try{
  const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:()=>settings,getWatched:()=>rows.value,getComments:()=>({rows:[]}),onNewEvents:(_id,events)=>observed.push(...events)})
  bridge.collect();rows.value=[watched('BV1234567890')];bridge.collect();assert.equal(bridge.status().config.enabled,false);assert.equal(bridge.status().pending,0);assert.equal(observed.length,1);assert.equal((await bridge.deliver({force:true})).skipped,'manual-report-retired');assert.equal((await bridge.deliver({silent:true})).skipped,'disabled')
  settings.mainSessionAutoSync=true;rows.value.push(watched('BV2234567890'));bridge.collect();assert.equal(bridge.status().pending,1)
  settings.mainSessionBridgeEnabled=false;assert.equal((await bridge.deliver({silent:true})).skipped,'disabled');assert.equal(bridge.status().pending,1);assert.equal(calls.length,0)
  settings.mainSessionBridgeEnabled=true;assert.equal((await bridge.deliver({silent:true})).sent,1);assert.equal(calls.length,1);assert.equal(observed.length,2);assert.equal(bridge.status().history,2);assert.equal((await bridge.deliver({silent:true})).sent,0)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

for(const scenario of ['native','native-twice','legacy-native','changed-character','changed-content','changed-incarnation','changed-account','changed-generation','changed-revision','changed-character-during-read','changed-principal','changed-attachment','duplicate','gap','generic-edit','visible-changed-incarnation','visible-changed-principal','visible-changed-attachment','visible'])test(`unknown inject history proof (${scenario}) never resends`,async()=>{
 const dir=tmp(),rows={value:[]},surface=[],events=[];let calls=0,reads=0,epoch=1,revision=0,account='account-A',character='character-A',at=Date.parse('2026-10-31T11:00:00+08:00')
 const session={id:'abc',seq:0,header:{id:'abc',createdAt:at,isSeeded:false},inheritedEventCount:0,deriveMessages:()=>surface}
 const append=(type,data,surfaceOp)=>{const event={seq:session.seq++,time:at,type,data,surfaceOp};events.push(event);return event}
 const agent={id:'abc',session,followup:async()=>assert.fail('no wake or resend'),inject:async m=>{calls++;append('user/message',m,'append');surface.push(m);throw Error('host accepted then transport lost')}}
 const create=()=>createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:cfg,getWatched:()=>rows.value,getComments:()=>({rows:[]}),getAccountTag:()=>account,getRecoveryGeneration:()=>epoch,getCharacterId:()=>character,getSessionIntegration:()=>({mode:'autonomous-life',revision}),getSessionController:()=>({events:async req=>{reads++;const from=Math.max(0,req.beforeSeq-2);const records=events.slice(from,req.beforeSeq).map(event=>({type:'event',event}));if(scenario==='changed-character-during-read'&&events.at(-1).type==='compaction/end')character='character-B';if(scenario==='gap'&&events.at(-1).type==='compaction/end')records.pop();return {cursor:req.throughSeq,hasMore:from>0,records}}}),now:()=>at})
 try{
  let bridge=create();bridge.collect();rows.value=[watched('BV1234567890')];assert.equal((await bridge.deliver({silent:true})).ok,false)
  const pendingFile=join(dir,'main-session-memory.json'),original=JSON.parse(readFileSync(pendingFile)).pendingReport
  assert.ok(original.historyScope);assert.equal(original.historyFromSeq,0)
  if(scenario==='legacy-native'){
   // Restore the exact originally persisted pre-character-scope hash.
   original.historyScope=createHash('sha256').update(JSON.stringify([session.id,session.header.createdAt,session.header.isSeeded,session.inheritedEventCount,epoch,revision])).digest('hex')
   const state=JSON.parse(readFileSync(pendingFile));state.pendingReport=original;writeFileSync(pendingFile,JSON.stringify(state))
  }
  if(scenario.startsWith('visible')){
   if(scenario==='visible-changed-incarnation')session.header.createdAt++
   if(scenario==='visible-changed-principal')surface[0]={...surface[0],source:{...surface[0].source,principal:'other'}}
   if(scenario==='visible-changed-attachment')surface[0]={...surface[0],content:[...surface[0].content,{type:'image',attachment:{attachmentId:'other',mediaType:'image/png'}}]}
   bridge=create();const visible=await bridge.deliver({silent:true})
   assert.equal(calls,1);assert.equal(reads,0)
   if(scenario==='visible')assert.equal(visible.sent,1)
   else {assert.equal(visible.skipped,'delivery-unknown');assert.deepEqual(JSON.parse(readFileSync(pendingFile)).pendingReport,original)}
   return
  }
  const id='compaction-1',checkpoint={id:'checkpoint',role:'user',source:{kind:'compact-checkpoint',compactionId:id},content:[{type:'text',text:'summary'}]};append('compaction/start',{compactionId:id,turn:null});append('compaction/summary',{compactionId:id,shadowedRange:{start:0,end:0},shadowedSeqs:[0]});append('user/message',checkpoint,{op:'replace',startSeq:0,endSeq:0});surface.splice(0,1,checkpoint)
  // An incomplete compaction cannot prove delivery and must not resend.
  bridge=create();assert.equal((await bridge.deliver({silent:true})).skipped,'delivery-unknown');assert.equal(calls,1)
  append('compaction/end',{compactionId:id,turn:null})
  if(scenario==='native-twice'){
   const id2='compaction-2',next={id:'checkpoint2',role:'user',source:{kind:'compact-checkpoint',compactionId:id2},content:[{type:'text',text:'summary2'}]}
   append('compaction/start',{compactionId:id2,turn:null});append('compaction/summary',{compactionId:id2,shadowedRange:{start:3,end:3},shadowedSeqs:[3]});append('user/message',next,{op:'replace',startSeq:3,endSeq:3});surface.splice(0,1,next);append('compaction/end',{compactionId:id2,turn:null})
  }
  if(scenario==='changed-account')account='account-B'
  if(scenario==='changed-character')character='character-B'
  if(scenario==='changed-generation')epoch++
  if(scenario==='changed-revision')revision++
  if(scenario==='changed-principal')events[0].data={...events[0].data,source:{...events[0].data.source,principal:'other'}}
  if(scenario==='changed-attachment')events[0].data={...events[0].data,content:[...events[0].data.content,{type:'image',attachment:{attachmentId:'other',mediaType:'image/png'}}]}
  if(scenario==='duplicate')append('user/message',events[0].data,'append')
  if(scenario==='changed-content')events[0].data={...events[0].data,content:[{type:'text',text:'edited original'}]}
  if(scenario==='changed-incarnation')session.header.createdAt++
  if(scenario==='generic-edit'){append('fixture-replace',{}, {op:'replace',startSeq:3,endSeq:3});surface.length=0}
  bridge=create();const settled=await bridge.deliver({silent:true});assert.equal(calls,1)
  if(['native','native-twice','legacy-native'].includes(scenario)){
   assert.equal(settled.sent,1);assert.equal(bridge.status().pending,0);assert.equal((await bridge.deliver({silent:true})).sent,0)
   const state=JSON.parse(readFileSync(pendingFile));assert.equal(state.pendingReport,undefined);assert.deepEqual(state.deliveredKeys,original.keys)
   bridge=create();assert.equal((await bridge.deliver({silent:true})).sent,0);assert.equal(calls,1)
  }else {assert.equal(settled.skipped,'delivery-unknown');assert.equal(bridge.status().pending,1);assert.deepEqual(JSON.parse(readFileSync(pendingFile)).pendingReport,original)}
 }finally{rmSync(dir,{recursive:true,force:true})}
})


for(const mode of ['normal','file-failure',...(process.platform==='win32'?[]:['directory-failure'])])test('silent report reserves and flushes its original receipt before host admission: '+mode,async()=>{
 const dir=tmp(),rows={value:[]},file=join(dir,'main-session-memory.json')
 let fileFlush=0,directoryFlush=0,calls=0
 const agent={id:'abc',inject:async m=>{
  calls++
  // The claim and its queue were both flushed before the external call.
  assert.ok(fileFlush>=2);if(process.platform!=='win32')assert.ok(directoryFlush>=2)
  assert.equal(JSON.parse(readFileSync(file,'utf8')).pendingReport.id,m.id)
 },followup:async()=>assert.fail('never wake the model')}
 const bridge=create(dir,rows,agent);bridge.collect();rows.value=[watched('BV1234567890')]
 const original=fs.fsyncSync
 try{
  fs.fsyncSync=fd=>{
   if(fs.fstatSync(fd).isDirectory()){
    if(++directoryFlush===2&&mode==='directory-failure')throw Error('synthetic directory flush failure')
   }else if(++fileFlush===2&&mode==='file-failure')throw Error('synthetic file flush failure')
   return original(fd)
  };syncBuiltinESMExports()
  const result=await bridge.deliver({silent:true}),state=JSON.parse(readFileSync(file,'utf8'))
  if(mode==='normal'){assert.equal(result.sent,1);assert.equal(calls,1);assert.equal(state.pendingReport,undefined)}
  else{
   assert.equal(result.ok,false);assert.equal(calls,0);assert.equal(state.queue.length,1)
   if(mode==='file-failure')assert.equal(state.pendingReport,undefined)
   else{assert.ok(state.pendingReport);assert.equal((await create(dir,rows,agent).deliver({silent:true})).skipped,'delivery-unknown');assert.equal(calls,0)}
  }
  assert.ok(!fs.readdirSync(dir).some(name=>name.endsWith('.tmp')))
 }finally{fs.fsyncSync=original;syncBuiltinESMExports();rmSync(dir,{recursive:true,force:true})}
})

test('corrupt live bridge pauses automatic work once and preserves original bytes',async t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const dir=tmp(),warnings=[],calls=[],rows={value:[]}
  const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>({id:'abc',inject:async x=>calls.push(x)}),list:()=>[]},getConfig:cfg,getWatched:()=>rows.value,getComments:()=>({rows:[]}),logger:{info(){},warn:x=>warnings.push(x)},now:()=>Date.parse('2026-10-31T11:00:00+08:00')})
  try{
    bridge.collect();const file=join(dir,'main-session-memory.json'),broken=Buffer.from('\0corrupt-state')
    writeFileSync(file,broken);rows.value=[watched('BV1234567890')];bridge.start()
    for(const ms of [5000,15000,15000]){t.mock.timers.tick(ms);await new Promise(resolve=>setImmediate(resolve))}
    assert.equal(warnings.filter(x=>x.includes('状态无法安全读取')).length,1)
    assert.deepEqual(readFileSync(file),broken);assert.equal(calls.length,0)
    assert.throws(()=>bridge.collect(),{code:'MAIN_SESSION_STATE_UNREADABLE'})
  }finally{await bridge.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})
