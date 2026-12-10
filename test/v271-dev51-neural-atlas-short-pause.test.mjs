import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
import {createSessionMessageBurstController} from '../lib/message-burst.mjs'
import {memoryNeuralProjection} from '../lib/memory-neural-projection.mjs'
import {createEmbeddingMemoryIndex} from '../lib/embedding-memory-index.mjs'

const scope='1234567890abcdef'
const at=()=>new Date('2026-11-10T12:00:00').getTime()
const withDir=async fn=>{const dir=mkdtempSync(join(tmpdir(),'dsh-dev51-'));try{await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
function shortPauseHarness(dir,{choice='act',seconds=90,onDecide=()=>{},getSessionIntegration}={}){
  let t=at(),requests=0,decisions=0,receipts=[]
  const handlers=new Map(),calls=[]
  const agent={id:'main',status:'idle',followup:async message=>{requests++;calls.push(message)},ctx:{on:(event,fn)=>{handlers.set(event,fn);return ()=>handlers.delete(event)}}}
  const cfg={masterEnabled:true,lifeAgentMode:'active',mainSessionBridgeEnabled:false,mainSessionId:'main',mainSessionShortPauseEnabled:true,
    mainSessionShortPauseSeconds:seconds,ownerContactPreset:'natural',ownerSpontaneousChatEnabled:false}
  const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:()=>cfg,
    getSessionIntegration,getAccountTag:()=>scope,getWatched:()=>[],getComments:()=>({rows:[]}),now:()=>t,
    shouldShortPause:async()=>{decisions++;await onDecide({handlers});return {ok:choice==='act',action:choice,settle:status=>receipts.push(status)}},logger:{warn(){}}})
  bridge.shortPauseReadiness()
  const incoming=id=>handlers.get('agent/inbox/inserted')({message:{role:'user',id,source:{kind:'dsh-chat'}}})
  const answered=()=>handlers.get('session/event')(null,{type:'assistant/message'})
  return {bridge,cfg,calls,agent,incoming,answered,receipts,tick:delta=>{t+=delta},get callsMade(){return requests},get decisions(){return decisions}}
}

test('short pause is NOT life long-idle outreach: 90 seconds, once, and no shared 4h/daily contact quota',async()=>withDir(async dir=>{
 const h=shortPauseHarness(dir)
 assert.equal(h.bridge.shortPauseReadiness().reason,'no-completed-owner-turn')
 h.incoming('human-turn-1');h.answered();h.tick(89_000)
 assert.equal(h.bridge.shortPauseReadiness().reason,'waiting-for-brief-pause')
 h.tick(1000)
 assert.equal(h.bridge.shortPauseReadiness().eligible,true)
 const r=await h.bridge.considerShortPause()
 assert.equal(r.ok,true);assert.equal(r.queued,true);assert.equal(r.delivered,false)
 assert.equal(h.callsMade,1);assert.equal(h.decisions,1)
 assert.equal(h.calls[0].source.kind,'dafeiyu-main-short-pause')
 assert.deepEqual(h.receipts,['delegated'])
 assert.equal(h.bridge.shortPauseReadiness().reason,'already-considered-this-turn')
 h.tick(5*3600000)
 assert.equal((await h.bridge.considerShortPause()).ok,false)
 const state=JSON.parse(readFileSync(join(dir,'main-session-memory.json'),'utf8'))
 assert.equal(state.ownerChatAttempts.length,0);assert.equal(state.shortPauseAttempts[0].status,'queued')
 assert.equal(JSON.stringify(state).includes('human-turn-1'),false)
 h.bridge.stop()
}))

test('Life can choose silence without awakening main Session; the same turn is not replayed',async()=>withDir(async dir=>{
 const h=shortPauseHarness(dir,{choice:'skip'});h.incoming('turn-2');h.answered();h.tick(91_000)
 const r=await h.bridge.considerShortPause()
 assert.equal(r.ok,false);assert.equal(r.reason,'life-chose-silence')
 assert.equal(h.callsMade,0);assert.equal(h.decisions,1)
 assert.equal(h.bridge.shortPauseReadiness().reason,'already-considered-this-turn')
 const state=JSON.parse(readFileSync(join(dir,'main-session-memory.json'),'utf8'))
 assert.equal(state.shortPauseAttempts[0].status,'skipped')
 h.bridge.stop()
}))

test('owner speaks again before scheduled short pause, cancelling prior opportunity',async()=>withDir(async dir=>{
 const h=shortPauseHarness(dir);h.incoming('turn-3');h.answered();h.tick(90_000)
 assert.equal(h.bridge.shortPauseReadiness().eligible,true)
 h.incoming('turn-4')
 assert.equal(h.bridge.shortPauseReadiness().reason,'no-completed-owner-turn')
 assert.equal((await h.bridge.considerShortPause()).ok,false)
 assert.equal(h.callsMade,0)
 h.bridge.stop()
}))

test('new owner input DURING Life deliberation revokes the old pause, without followup or quota consumption',async()=>withDir(async dir=>{
 const h=shortPauseHarness(dir,{onDecide:async({handlers})=>{
   handlers.get('agent/inbox/inserted')({message:{role:'user',id:'newer-human-turn',source:{kind:'dsh-chat'}}})
 }});
 h.incoming('old-human-turn');h.answered();h.tick(90_000)
 const result=await h.bridge.considerShortPause()
 assert.equal(result.ok,false);assert.equal(result.reason,'owner-replied-during-life-choice')
 assert.equal(h.callsMade,0);assert.equal(h.receipts[0],'not-sent')
 assert.equal(h.bridge.shortPauseReadiness().reason,'no-completed-owner-turn')
 h.bridge.stop()
}))

test('running main Session is never interrupted by a short-pause followup',async()=>withDir(async dir=>{
 const h=shortPauseHarness(dir);h.incoming('turn-5');h.answered();h.tick(100_000);h.agent.status='running'
 assert.equal(h.bridge.shortPauseReadiness().reason,'session-still-responding')
 assert.equal(h.callsMade,0);h.bridge.stop()
}))

test('whole-memory search keeps unmatched memories as dark background, and only shared evidence creates edges',()=>{
 const m=memoryNeuralProjection({gardenRows:[
  {id:'one',text:'养猫的经历',gardenKind:'experience',sourceIds:['source-cat']},
  {id:'two',text:'关于猫的兴趣',gardenKind:'interest',sourceIds:['source-cat']},
  {id:'three',text:'游戏评论',gardenKind:'experience',sourceIds:['other-source']}
 ],query:'猫',limit:1000,showAll:true})
 assert.equal(m.nodes.length,3);assert.equal(m.matched,2);assert.equal(m.nonmatching,1)
 assert.equal(m.nodes.find(x=>x.title==='游戏评论').matched,false)
 assert.equal(m.edges.length,1);assert.equal(m.edgeCounts.interest,1)
 assert.equal(JSON.stringify(m).includes('source-cat'),false)
 const legacy=memoryNeuralProjection({gardenRows:[{id:'one',text:'养猫的经历'},{id:'other',text:'游戏评论'}],query:'猫'})
 assert.equal(legacy.nodes.length,1)
})

test('large atlas supports 10k WITHOUT quadratic edges; forgot/deleted memories remain excluded',()=>{
 const rows=Array.from({length:10002},(_,i)=>({id:'m-'+i,text:'真实可回忆经历-'+i,gardenKind:'experience'}))
 rows[9999].deletedAt='2026-11-01';rows[9998].stage='forgotten'
 const projection=memoryNeuralProjection({gardenRows:rows,limit:10000,showAll:true,query:'真实可回忆经历-9997'})
 assert.equal(projection.nodes.length,10000)
 assert.equal(projection.matched,1)
 assert.equal(projection.edges.length,0)
 assert.equal(projection.nodes.some(m=>m.title==='真实可回忆经历-9999'),false)
})

test('indexed coordinates scale beyond old 80-node PCA cap with no extra embedding calls',async()=>withDir(async dir=>{
 let embedded=0
 const idx=createEmbeddingMemoryIndex({dataDir:dir,dimension:4,modelId:'dev51-pca',provider:{
  embedDocuments:async texts=>{embedded+=texts.length;return texts.map((text,i)=>[i+1,text.length%13,Math.sin(i+1),Math.cos(i+1)])},
  embedQuery:async()=>{throw Error('project must not query model')}
 }})
 const corpus=Array.from({length:210},(_,i)=>({id:'memory:'+i,text:'独立话题_'+i}))
 assert.equal((await idx.sync(corpus)).ok,true)
 const before=embedded
 const rows=corpus.map((x,i)=>({nodeId:i.toString(16).padStart(16,'0'),corpusId:x.id,text:x.text}))
 const p=idx.projectPoints(rows)
 assert.equal(p.mode,'embedding-pca-3d');assert.equal(p.matched,210)
 assert.equal(Object.keys(p.coordinates).length,210);assert.equal(embedded,before)
}))

test('UI no longer duplicates short-pause controls, graph cap and evidence view remain available',()=>{
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 for(const text of ['neural-show-all','neural-node-limit','value="1000"','value="2000"','value="10000"','neural-memory-canvas','neural-evidence-explanation'])assert.ok(html.includes(text),text)
 assert.doesNotMatch(html,/id="main-session-short-pause-enabled"|id="main-session-short-pause-seconds"/)
 assert.match(js,/focusNeuralHits/);assert.match(js,/neuralCanvas\.getContext/)
 assert.match(index,/shouldShortPause:async/)
 assert.match(index,/mainSessionShortPauseSeconds: z\.natural\(\)\.default\(90\)/)
})


test('短暂停顿在 Life 意愿等待期间切换代际，旧观察器与续聊均失效',async()=>withDir(async dir=>{
 let policy={mode:'autonomous-life',revision:0};let oldInbox,oldEvent
 const h=shortPauseHarness(dir,{getSessionIntegration:()=>policy,onDecide:async({handlers})=>{
   oldInbox=handlers.get('agent/inbox/inserted');oldEvent=handlers.get('session/event')
   policy={mode:'memory-foundation',revision:1};h.bridge.refreshIntegration()
   policy={mode:'autonomous-life',revision:2};h.bridge.refreshIntegration()
   oldInbox({message:{role:'user',id:'stale',source:{kind:'dsh-chat'}}});oldEvent(null,{type:'assistant/message'})
 }})
 h.incoming('previous');h.answered();h.tick(90_000)
 const result=await h.bridge.considerShortPause()
 assert.equal(result.reason,'integration-paused');assert.equal(h.callsMade,0);assert.deepEqual(h.receipts,['not-sent'])
 assert.equal(h.bridge.shortPauseReadiness().reason,'no-completed-owner-turn')
 const state=JSON.parse(readFileSync(join(dir,'main-session-memory.json'),'utf8'))
 assert.equal(state.shortPauseAttempts[0].status,'blocked');h.bridge.stop()
}))


test('short pause independently authorized with bridge and long contact off; revoking its own switch during decision prevents host followup',async()=>withDir(async dir=>{
 let h;h=shortPauseHarness(dir,{onDecide:()=>{h.cfg.mainSessionShortPauseEnabled=false}})
 assert.equal(h.cfg.mainSessionBridgeEnabled,false);assert.equal(h.cfg.ownerSpontaneousChatEnabled,false)
 h.incoming('real-owner');h.answered();h.tick(90_000);assert.equal(h.bridge.shortPauseReadiness().eligible,true)
 const result=await h.bridge.considerShortPause();assert.equal(result.ok,false);assert.equal(h.callsMade,0);assert.deepEqual(h.receipts,['not-sent']);h.bridge.stop()
}))

// A human explicitly arms the next real turn, not a synthetic owner message.
test('one-shot developer short-pause test uses the next actual turn and existing willingness, not a second send',async()=>withDir(async dir=>{
 const h=shortPauseHarness(dir);h.incoming('old');h.answered();h.tick(90000);
 assert.equal(h.bridge.armShortPauseTest().ok,true);assert.equal(h.bridge.armShortPauseTest().ok,false);
 assert.equal((await h.bridge.considerShortPause()).ok,true);assert.equal(h.bridge.shortPauseTestStatus().phase,'armed');
 h.incoming('next');h.answered();h.tick(89000);assert.equal((await h.bridge.considerShortPause()).reason,'waiting-for-brief-pause');assert.equal(h.decisions,1);
 h.tick(1000);assert.equal((await h.bridge.considerShortPause()).ok,true);assert.equal(h.bridge.shortPauseTestStatus().phase,'completed');assert.equal(h.bridge.shortPauseTestStatus().reason,'queued');assert.equal(h.callsMade,2);assert.equal(h.decisions,2);
 assert.equal((await h.bridge.considerShortPause()).ok,false);assert.equal(h.callsMade,2);assert.doesNotMatch(JSON.stringify(h.bridge.shortPauseTestStatus()),/1234567890abcdef|next/);h.bridge.stop()
}))
test('developer test can settle as voluntary silence, and cancellation/revocation does not authorize extra activity',async()=>withDir(async dir=>{
 const h=shortPauseHarness(dir,{choice:'skip'});assert.equal(h.bridge.armShortPauseTest().ok,true);h.incoming('real');h.answered();h.tick(91000);await h.bridge.considerShortPause();assert.equal(h.bridge.shortPauseTestStatus().reason,'skipped');assert.equal(h.callsMade,0);
 assert.equal(h.bridge.armShortPauseTest().ok,true);assert.equal(h.bridge.cancelShortPauseTest().test.phase,'cancelled');assert.equal(h.bridge.armShortPauseTest().ok,true);h.cfg.mainSessionShortPauseEnabled=false;assert.equal(h.bridge.shortPauseTestStatus().phase,'cancelled');assert.equal(h.bridge.armShortPauseTest().ok,false);assert.equal(h.decisions,1);h.cfg.mainSessionShortPauseEnabled=true;assert.equal(h.bridge.armShortPauseTest().ok,true);h.bridge.stop();assert.equal(h.bridge.shortPauseTestStatus().phase,'cancelled')
}))

// Host-shaped events and current surface read, not the legacy timing fixture.
function surfacePause(dir,{alter=false}={}){
 let t=at(),rows=[],prompts=[],decisions=0,turn=0
 const handlers=new Map(),session={id:'main',seq:0,deriveMessages:async()=>rows}
 const agent={id:'main',session,status:'idle',followup:async()=>assert.fail('silent decision must not send'),ctx:{on:(event,fn)=>{handlers.set(event,fn);return ()=>handlers.delete(event)}}}
 const cfg={masterEnabled:true,lifeAgentMode:'active',mainSessionBridgeEnabled:false,mainSessionId:'main',mainSessionShortPauseEnabled:true,mainSessionShortPauseSeconds:90}
 const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:()=>cfg,getAccountTag:()=>scope,getWatched:()=>[],getComments:()=>({rows:[]}),now:()=>t,
  shouldShortPause:async({conversation,isCurrent})=>{assert.equal(isCurrent(),true);decisions++;prompts.push(conversation);return {action:'skip'}},logger:{warn(){}}})
 bridge.shortPauseReadiness()
 const send=(type,data,surfaceOp)=>{session.seq++;handlers.get('session/event')(session,{type,data,surfaceOp,seq:session.seq-1})}
 const exchange=(owner,assistant)=>{turn++;const u={id:'u'+turn,role:'user',source:{kind:'user'},content:[{type:'text',text:owner}]},a={id:'a'+turn,role:'assistant',source:{kind:'model'},content:[{type:'reasoning',text:'PRIVATE_REASONING'},{type:'text',text:assistant}]};handlers.get('agent/inbox/inserted')({message:u});send('turn/start',{turn});send('user/message',u,'append');send('assistant/message',{turn,message:a},'append');send('turn/end',{turn,reason:{kind:'completed'}});rows.push(u,a);t+=1000}
 exchange('先谈养花','我喜欢兰花');exchange('多和我说说话','刚刚说到兰花');rows.push({id:'tool',role:'tool',content:[{type:'text',text:'PRIVATE_TOOL'}]});if(alter)rows[2]={...rows[2],content:[{type:'text',text:'CHANGED'}]};t+=91000
 return {bridge,prompts,session,exchange,tick:delta=>{t+=delta},get decisions(){return decisions}}
}
test('short pause reads current and previous verified owner exchange, not tool or reasoning bodies',async()=>withDir(async dir=>{
 const h=surfacePause(dir);try{const r=await h.bridge.considerShortPause();assert.equal(r.reason,'life-chose-silence');assert.deepEqual(h.prompts,[{status:'verified-current-exchange',current:{owner:'多和我说说话',assistant:'刚刚说到兰花'},previous:{owner:'先谈养花',assistant:'我喜欢兰花'}}]);assert.doesNotMatch(readFileSync(join(dir,'main-session-memory.json'),'utf8'),/兰花|多和我说说话|PRIVATE_/)}finally{h.bridge.stop()}
}))
test('changed current surface is a technical context block rather than voluntary silence',async()=>withDir(async dir=>{
 const h=surfacePause(dir,{alter:true});try{const r=await h.bridge.considerShortPause();assert.equal(r.reason,'conversation-context-unavailable');assert.equal(h.decisions,0)}finally{h.bridge.stop()}
}))
test('new owner turn during surface read invalidates the old decision',async()=>withDir(async dir=>{
 const h=surfacePause(dir);const read=h.session.deriveMessages;h.session.deriveMessages=async()=>{const rows=await read();h.exchange('新消息','新的回复');return rows};try{assert.equal((await h.bridge.considerShortPause()).reason,'owner-turn-changed');assert.equal(h.decisions,0)}finally{h.bridge.stop()}
}))


test('short pause uses more verified exchanges when the existing prompt budget permits',async()=>withDir(async dir=>{
 const h=surfacePause(dir);try{h.exchange('第三轮','第三轮回答');h.exchange('第四轮','第四轮回答');
 // The helper advances just one second after each exchange; use the clock controlled by its fixture.
 assert.equal(h.bridge.shortPauseReadiness().reason,'waiting-for-brief-pause')
 h.tick(91000);await h.bridge.considerShortPause();assert.equal(h.prompts[0].current.owner,'第四轮');assert.equal(h.prompts[0].previous.owner,'第三轮');assert.deepEqual(h.prompts[0].earlier.map(x=>x.owner),['先谈养花','多和我说说话']);assert.ok(JSON.stringify(h.prompts[0]).length<=4200)
 }finally{h.bridge.stop()}
}))
test('real burst controller and short-pause observer share one owner exchange across separate host turns',async()=>withDir(async dir=>{
 let t=at(),seq=0,rows=[],seen=[],sends=0
 const handlers=new Map(),session={id:'main',get seq(){return seq},deriveMessages:async()=>rows}
 const emit=(event,...args)=>{for(const fn of handlers.get(event)||[])fn(...args)}
 const inbox={nextStep:[],nextTurn:[],remove(id){this.nextStep=this.nextStep.filter(m=>m.id!==id);this.nextTurn=this.nextTurn.filter(m=>m.id!==id)}}
 const agent={id:'main',session,inbox,status:'idle',steer(m){inbox.nextStep.push(m);emit('agent/inbox/inserted',{message:m})},followup(m){if(m.source.kind==='plugin:dsh-dafeiyu-life')inbox.nextTurn.push(m);else sends++;emit('agent/inbox/inserted',{message:m})},ctx:{on(event,fn){const a=handlers.get(event)||[];a.push(fn);handlers.set(event,a);return ()=>handlers.set(event,a.filter(x=>x!==fn))}}}
 const controller=createSessionMessageBurstController({agent})
 const bridge=createMainSessionBridge({dataDir:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:()=>({masterEnabled:true,lifeAgentMode:'active',mainSessionId:'main',mainSessionShortPauseEnabled:true}),getAccountTag:()=>scope,getWatched:()=>[],getComments:()=>({rows:[]}),now:()=>t,shouldShortPause:async({conversation})=>{seen.push(conversation);return {action:'skip'}},logger:{warn(){}}})
 const event=(type,data,surfaceOp)=>{seq++;emit('session/event',session,{type,data,surfaceOp})}
 const owner={id:'owner-one',role:'user',source:{kind:'user'},content:[{type:'text',text:'一个真实话题'}]}
 const assistant=(turn,text)=>{const m={id:'assistant-'+turn,role:'assistant',source:{kind:'model'},content:[{type:'text',text}]};rows.push(m);event('assistant/message',{turn,message:m},'append')}
 const end=turn=>{emit('agent/turn-stopping',{turn,signal:new AbortController().signal});event('turn/end',{turn,reason:{kind:'completed'}})}
 try{bridge.shortPauseReadiness();emit('agent/inbox/inserted',{message:owner});event('turn/start',{turn:1});rows.push(owner);event('user/message',owner,'append');assert.equal(controller.start(['第一气泡','第二气泡','第三气泡']).ok,true);inbox.remove(inbox.nextStep[0].id);assistant(1,'第一气泡');end(1);
 t+=91000;assert.equal(bridge.shortPauseReadiness().reason,'session-still-responding');
 for(const turn of [2,3]){const next=inbox.nextTurn[0];assert.ok(next);event('turn/start',{turn});inbox.remove(next.id);emit('agent/inbox/claimed',{message:next,turn});rows.push(next);event('user/message',next,'append');assistant(turn,turn===2?'第二气泡':'第三气泡');end(turn);t+=1000}
 assert.equal(bridge.shortPauseReadiness().reason,'waiting-for-brief-pause');t+=91000;assert.equal((await bridge.considerShortPause()).reason,'life-chose-silence');assert.deepEqual(seen,[{status:'verified-current-exchange',current:{owner:'一个真实话题',assistant:'第一气泡\n第二气泡\n第三气泡'}}]);assert.equal(bridge.shortPauseReadiness().reason,'already-considered-this-turn');assert.equal(sends,0)
 }finally{bridge.stop();controller.dispose()}
}))
