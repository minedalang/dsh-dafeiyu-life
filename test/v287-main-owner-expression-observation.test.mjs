import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createMainSessionRecovery} from '../lib/main-session-recovery.mjs'
import {createMainSessionSource} from '../lib/main-session-source.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {buildLifeTimeline} from '../lib/life-timeline.mjs'
import {createEmotionalState} from '../lib/emotional-state.mjs'
import {projectLifeDecisionState} from '../lib/life-system-integration.mjs'

const stamp=new Date(2026,11,18,12).getTime(),scope='0123456789abcdef',local='fedcba9876543210'
const make=({getOwnerProgress,getAttachmentService,mode='autonomous-life',followup,legacy=false,shortPause=false,history=false,historyChange=null}={})=>{
 const dir=mkdtempSync(join(tmpdir(),'owner-expression-')),session={id:'home',seq:20,header:{id:'home',createdAt:stamp,origin:'human',isSeeded:false},inheritedEventCount:0}
 if(legacy)delete session.header
 let account=mode==='autonomous-life'?scope:'',epoch=1,currentMode=mode,clock=stamp,sourceAllowed=true
 const listeners=new Set(),inboxListeners=new Set(),messages=[],surface=[],events=[];let muted=false,historyReads=0
 session.deriveMessages=async()=>surface
 const config={masterEnabled:true,lifeAgentMode:'active',ownerSpontaneousChatEnabled:true,mainSessionId:'home',mainSessionShortPauseEnabled:shortPause,mainSessionShortPauseSeconds:60}
 const agent={id:'session-home',status:'idle',session,ctx:{on(event,handler){const set=event==='session/event'?listeners:inboxListeners;set.add(handler);return ()=>set.delete(handler)}},
  followup:async msg=>{messages.push(msg);if(followup)await followup(msg,emit)}}
 const emit=(type,data,surfaceOp)=>{const e={type,data,seq:session.seq++,time:clock+session.seq,...(surfaceOp===undefined?{}:{surfaceOp})};if(surfaceOp==='append'&&type==='user/message')surface.push(data);if(surfaceOp==='append'&&type==='assistant/message')surface.push(data.message);events.push(e);if(!muted)for(const l of listeners)l(session,e);return e}
 let bridge
 const source=createMainSessionSource({getPolicy:()=>({id:'home',allowed:sourceAllowed,revision:0,epoch,accountTag:account,characterId:'fixture-character'}),recovery:createMainSessionRecovery({dataDir:dir}),getAgent:()=>agent,onOwnerExpression:proof=>bridge.observeOwnerExpression(proof),...(history?{readHistoryPage:async request=>{historyReads++;historyChange?.({session,events,config,change:()=>{epoch++}});const rows=events.filter(e=>e.seq<request.beforeSeq&&e.seq<=request.throughSeq).slice(-3);return {cursor:request.throughSeq,hasMore:events.some(e=>e.seq<rows[0]?.seq),records:rows.map(event=>({type:'event',event}))}}}:{})})
 bridge=createMainSessionBridge({getOwnerProgress,getAttachmentService,sourceObserver:source,dataDir:dir,agents:{list:()=>[agent]},getConfig:()=>config,getWatched:()=>[],getComments:()=>[],
  getAccountTag:()=>account,getLocalOwnerContactScope:()=>local,getRecoveryGeneration:()=>epoch,getCharacterId:()=> 'fixture-character',getSessionIntegration:()=>({mode:currentMode,revision:0}),now:()=>clock,shouldShortPause:async()=>({ok:true,action:'act',settle:()=>{}}),logger:{}})
 const request=(extra={})=>bridge.initiateOwnerChat({sourceKey:bridge.idleContactCandidate(mode==='autonomous-life'?scope:local).sourceKey,eventKind:'self-initiated',...extra})
 const ledger=()=>JSON.parse(readFileSync(join(dir,'main-session-memory.json'),'utf8'))
 return {dir,source,bridge,session,agent,emit,messages,surface,config,request,ledger,events,mute:()=>{muted=true},historyReads:()=>historyReads,getEpoch:()=>epoch,bumpEpoch:()=>{epoch++},getAccount:()=>account,disableSource:()=>{sourceAllowed=false},advance:(ms=120000)=>{clock+=ms},inbox:message=>{for(const l of inboxListeners)l({message})},change:()=>{account='aaaaaaaaaaaaaaaa';epoch++},close:()=>{source.stop();bridge.stop();rmSync(dir,{recursive:true,force:true})}}
}
const begin=(emit,msg)=>{emit('turn/start',{turn:4});emit('user/message',msg,'append');emit('step/start',{turn:4,step:2})}
const assistant=(emit,text='真实的自主表达',interrupted=false)=>emit('assistant/message',{turn:4,step:2,interrupted,message:{id:'reply-'+text,role:'assistant',source:{kind:'model'},content:[{type:'text',text}]}},'append')
const end=emit=>{emit('step/end',{turn:4,step:2});emit('turn/end',{turn:4,reason:{kind:'completed'}})}

for(const mode of ['autonomous-life','memory-foundation'])test('exact live host expression joins the original claim without delivery or owner-memory promotion: '+mode,async()=>{
 const x=make({mode,followup:(msg,emit)=>{begin(emit,msg);assistant(emit);end(emit)}})
 try{
  const r=await x.request();assert.equal(r.queued,true,JSON.stringify(r));assert.equal(r.delivered,false)
  const row=x.ledger().ownerChatAttempts[0];assert.equal(row.status,'queued');assert.equal(row.expression.status,'text-observed')
  assert.equal(row.notificationId,x.messages[0].id);assert.ok(!JSON.stringify(x.ledger()).includes('真实的自主表达'))
  assert.equal(x.bridge.status().ownerChat.attempts[0].expression,'text-observed')
  assert.equal(x.source.nextPendingTurn()?.sources.some(s=>s.kind==='user')??false,false)
  assert.equal(x.messages.length,1)
 }finally{x.close()}
})
for(const variant of ['no-text','wrong-notification','human-mixed','two-notices','mixed-short-pause','gap','interruption','replacement','aborted','account-change','legacy','unrelated'])test('observation is conservative, leaves original no-retry classification: '+variant,async()=>{
 const x=make({legacy:variant==='legacy'})
 try{
  const r=await x.request();assert.equal(r.queued,true,JSON.stringify(r))
  const msg=x.messages[0],e=x.emit
  begin(e,variant==='wrong-notification'?{...msg,id:'other'}:variant==='unrelated'?{...msg,source:{kind:'user'}}:msg)
  if(variant==='human-mixed')e('user/message',{id:'human',role:'user',source:{kind:'user'},content:[{type:'text',text:'owner'}]},'append')
  if(variant==='two-notices')e('user/message',{...msg,id:'other'},'append')
  if(variant==='mixed-short-pause')e('user/message',{...msg,id:'other',source:{kind:'dafeiyu-main-short-pause'}},'append')
  if(variant==='gap')x.session.seq++
  if(variant==='replacement')e('user/message',msg,{op:'replace',startSeq:0,endSeq:1})
  if(variant==='account-change')x.change()
  assistant(e,variant==='no-text'?'   ':undefined,variant==='interruption')
  if(variant==='aborted')e('turn/end',{turn:4,reason:{kind:'aborted'}});else end(e)
  const row=x.ledger().ownerChatAttempts[0];assert.equal(row.status,'queued')
  assert.equal(row.expression?.status,variant==='no-text'?'no-text-observed':undefined)
  assert.equal(row.processing?.status,['human-mixed','two-notices','mixed-short-pause'].includes(variant)?'processed':undefined)
  if(row.processing){x.advance(31*60000);assert.equal(x.bridge.idleContactCandidate().eligible,true);assert.equal((await readExpression(x)).ok,false)}
  assert.equal(x.messages.length,1)
 }finally{x.close()}
})
test('owner never needs to reply: completed text or silent host turns allow new independent idle opportunities',async()=>{
 const x=make({followup:(msg,emit)=>{begin(emit,msg);if(msg.id===x.messages[0].id)assistant(emit);end(emit)}})
 try{
  const first=await x.request();assert.equal(first.queued,true)
  const original=x.ledger().ownerChatAttempts[0];assert.equal(original.expression.status,'text-observed')
  x.advance(31*60_000)
  const next=x.bridge.idleContactCandidate();assert.equal(next.eligible,true);assert.notEqual(next.sourceKey,original.sourceKey)
  assert.equal((await x.request()).queued,true)
  const rows=x.ledger().ownerChatAttempts;assert.equal(rows[1].expression.status,'no-text-observed')
  x.advance(31*60_000);assert.equal(x.bridge.idleContactCandidate().eligible,true)
  assert.equal(x.bridge.mainSilenceCandidate().eligible,false)
  assert.equal(x.messages.length,2)
  assert.equal(x.source.nextPendingTurn()?.sources.some(s=>s.kind==='user')??false,false)
 }finally{x.close()}
})
test('unknown transport after a proven live model expression never upgrades delivery or repeats',async()=>{
 const x=make({followup:(msg,emit)=>{begin(emit,msg);assistant(emit);end(emit);throw Error('unknown')}})
 try{const r=await x.request();assert.equal(r.uncertain,true);const row=x.ledger().ownerChatAttempts[0];assert.equal(row.status,'unknown');assert.equal(row.expression.status,'text-observed')
  assert.deepEqual(await readExpression(x),{ok:true,messages:['真实的自主表达']})
  assert.equal((await x.request()).ok,false);assert.equal(x.messages.length,1)
 }finally{x.close()}
})
test('legacy accepted rows have no inferred expression or mutation',async()=>{
 const x=make()
 try{await x.request();const before=x.ledger();delete before.ownerChatAttempts[0].notificationId;delete before.ownerChatAttempts[0].observationScope;writeFileSync(join(x.dir,'main-session-memory.json'),JSON.stringify(before))
  begin(x.emit,x.messages[0]);assistant(x.emit);end(x.emit)
  assert.deepEqual(x.ledger(),before)
 }finally{x.close()}
})

for(const variant of ['text','no-text','tool-only','mixed','mixed-interrupted','mixed-duplicate-id','mixed-replacement','mixed-delegated','mixed-unknown-source','interrupted','gap','incomplete','wrong-id','duplicate-id','replacement','revoked','advanced','unsupported','legacy'])test('exact missed host receipt recovery is read-only until proven: '+variant,async()=>{
 const valid=['text','no-text','tool-only'].includes(variant)
 const x=make({history:variant!=='unsupported',legacy:variant==='legacy',historyChange:({session,change})=>{if(variant==='revoked')change();if(variant==='advanced')session.seq++}})
 try{
  assert.equal((await x.request()).queued,true);x.mute()
  const msg=x.messages[0];begin(x.emit,variant==='wrong-id'?{...msg,id:'wrong'}:msg)
  if(variant.startsWith('mixed'))x.emit('user/message',{id:'human',role:'user',source:{kind:variant==='mixed-unknown-source'?'unknown':'user',...(variant==='mixed-delegated'?{principal:'delegated'}:{})},content:[{type:'text',text:'owner'}]},'append')
  if(variant==='tool-only')x.emit('tool/call',{turn:4,step:2,callId:'t',name:'tool'})
  else assistant(x.emit,variant==='no-text'?'   ':'RECOVERED PRIVATE EXPRESSION',['interrupted','mixed-interrupted'].includes(variant))
  if(variant==='gap')x.session.seq++
  if(variant!=='incomplete')end(x.emit)
  if(['duplicate-id','mixed-duplicate-id'].includes(variant)){begin(x.emit,msg);end(x.emit)}
  if(['replacement','mixed-replacement'].includes(variant))x.emit('user/message',{...msg,id:'replacement'},{op:'replace',startSeq:x.events[1].seq,endSeq:x.events[3].seq})
  const before=x.ledger();assert.equal(before.ownerChatAttempts[0].expression,undefined)
  x.advance(31*60000)
  assert.equal(x.bridge.idleContactCandidate().eligible,true,variant)
  const result=await x.bridge.recoverOwnerContactExpressions()
  const row=x.ledger().ownerChatAttempts[0]
  assert.equal(row.status,'queued')
  assert.equal(row.expression?.status,valid?(variant==='text'?'text-observed':'no-text-observed'):undefined,JSON.stringify(result))
  assert.equal(x.messages.length,1)
  if(valid){
   assert.equal(result.recovered,1);assert.ok(x.historyReads()>1)
   assert.equal(row.expression.at,x.events.at(-1).time);assert.equal(x.bridge.idleContactCandidate().eligible,true)
   assert.doesNotMatch(JSON.stringify(x.ledger()),/RECOVERED PRIVATE EXPRESSION/)
   if(variant==='text')assert.deepEqual(await readExpression(x),{ok:true,messages:['RECOVERED PRIVATE EXPRESSION']})
   const reads=x.historyReads();assert.equal((await x.bridge.recoverOwnerContactExpressions()).recovered,0);assert.equal(x.historyReads(),reads)
  }else if(variant==='mixed'){
   assert.equal(result.processed,1);assert.equal(result.recovered,0)
   assert.equal(row.processing.status,'processed');assert.equal(row.expression,undefined)
   assert.equal(x.bridge.idleContactCandidate().eligible,true)
   assert.equal((await readExpression(x)).ok,false)
   assert.equal(x.bridge.status().ownerChat.contactEvidence.processedUnverified,1)
   assert.doesNotMatch(JSON.stringify(x.ledger()),/RECOVERED PRIVATE EXPRESSION/)
   const reads=x.historyReads();assert.equal((await x.bridge.recoverOwnerContactExpressions()).recovered,0);assert.equal(x.historyReads(),reads)
  }else assert.deepEqual(x.ledger(),before)
 }finally{x.close()}
})

test('multiple pending claims share one exact history scan; a retained unknown does not block recovery of proven siblings',async()=>{
 const x=make({history:true})
 try{
  await x.request();x.mute()
  const first=x.messages[0];begin(x.emit,first);assistant(x.emit,'FIRST EXPRESSION');end(x.emit)
  const st=x.ledger(),prior=st.ownerChatAttempts[0],nextSeq=x.session.seq
  // Fixtures model previously booked claims with independent receipt states.
  for(const [suffix,id] of [['second','next-notice'],['third','unseen-notice']])st.ownerChatAttempts.push({...prior,sourceKey:prior.sourceKey+':'+suffix,notificationId:id,notificationFromSeq:nextSeq})
  writeFileSync(join(x.dir,'main-session-memory.json'),JSON.stringify(st))
  begin(x.emit,{...first,id:'next-notice'});end(x.emit)
  x.advance(31*60_000)
  const result=await x.bridge.recoverOwnerContactExpressions()
  assert.deepEqual(result,{ok:true,recovered:2,checked:3})
  assert.deepEqual(x.ledger().ownerChatAttempts.map(r=>r.expression?.status),['text-observed','no-text-observed',undefined])
  assert.equal(x.bridge.idleContactCandidate().eligible,true);assert.equal(x.messages.length,1)
 }finally{x.close()}
})
test('two exact mixed notifications settle independently without consuming an unseen third or inventing expression',async()=>{
 const x=make({history:true})
 try{
  await x.request();x.mute()
  const first=x.messages[0],st=x.ledger(),prior=st.ownerChatAttempts[0]
  for(const [suffix,id] of [['second','next-notice'],['third','unseen-notice']])st.ownerChatAttempts.push({...prior,sourceKey:prior.sourceKey+':'+suffix,notificationId:id})
  writeFileSync(join(x.dir,'main-session-memory.json'),JSON.stringify(st))
  begin(x.emit,first);x.emit('user/message',{...first,id:'next-notice'},'append');assistant(x.emit,'UNATTRIBUTED PRIVATE EXPRESSION');end(x.emit)
  x.advance(31*60000)
  assert.deepEqual(await x.bridge.recoverOwnerContactExpressions(),{ok:true,recovered:0,checked:3,processed:2})
  const rows=x.ledger().ownerChatAttempts
  assert.deepEqual(rows.map(r=>r.processing?.status),['processed','processed',undefined])
  assert.ok(rows.every(r=>r.expression===undefined&&r.status==='queued'))
  assert.equal(x.bridge.idleContactCandidate().eligible,true)
  assert.equal((await x.bridge.recoverOwnerContactExpressions()).checked,1)
  assert.equal(x.messages.length,1);assert.equal(x.bridge.ownerExpressionEvidence({scope}).length,0)
 }finally{x.close()}
})
test('verified native compaction preserves historical observation but cannot replace private expression text',async()=>{
 const x=make({history:true})
 try{
  await x.request();x.mute();begin(x.emit,x.messages[0]);assistant(x.emit,'ORIGINAL EXPRESSION');end(x.emit)
  const id='native',start=x.events[1].seq,endSeq=x.events[3].seq
  x.emit('compaction/start',{compactionId:id,turn:null})
  x.emit('compaction/summary',{compactionId:id,shadowedRange:{start,end:endSeq},shadowedSeqs:[start,endSeq]})
  const summary={id,role:'user',source:{kind:'compact-checkpoint',compactionId:id},content:[{type:'text',text:'SUMMARY IS NOT EXPRESSION'}]}
  x.emit('user/message',summary,{op:'replace',startSeq:start,endSeq})
  x.emit('compaction/end',{compactionId:id,turn:null})
  x.surface.splice(0,x.surface.length,summary)
  assert.equal((await x.bridge.recoverOwnerContactExpressions()).recovered,1)
  assert.equal(x.ledger().ownerChatAttempts[0].expression.status,'text-observed')
  assert.equal((await readExpression(x)).ok,false);assert.equal(x.messages.length,1)
 }finally{x.close()}
})

const readExpression=(x,overrides={})=>x.bridge.readOwnerExpression({
 sourceKey:x.ledger().ownerChatAttempts[0].sourceKey,
 scope:x.ledger().ownerChatAttempts[0].sourceKey.split(':')[0],isCurrent:()=>true,...overrides})
for(const mode of ['autonomous-life','memory-foundation'])test('private exact expression readback is source-scoped, text-only and never rewrites the attempt: '+mode,async()=>{
 const x=make({mode,followup:(msg,emit)=>{
  begin(emit,msg)
  assistant(emit,'FIRST PRIVATE EXPRESSION')
  emit('assistant/message',{turn:4,step:2,message:{id:'SECOND PRIVATE ID',role:'assistant',source:{kind:'model'},
   content:[{type:'reasoning',text:'HIDDEN REASONING'},{type:'text',text:'SECOND PRIVATE EXPRESSION'},{type:'tool-call',arguments:'HIDDEN ARGUMENTS'}]}},'append')
  end(emit)
 }})
 try{
  await x.request()
  const before=x.ledger(),expr=before.ownerChatAttempts[0].expression
  assert.equal(expr.refs.length,2)
  assert.deepEqual(Object.keys(expr.refs[0]).sort(),['idDigest','seq','textDigest'])
  assert.doesNotMatch(JSON.stringify(before),/PRIVATE EXPRESSION|PRIVATE ID|HIDDEN REASONING|HIDDEN ARGUMENTS/)
  assert.deepEqual(await readExpression(x),{ok:true,messages:['FIRST PRIVATE EXPRESSION','SECOND PRIVATE EXPRESSION']})
  assert.deepEqual(x.ledger(),before)
  assert.equal(x.messages.length,1)
  assert.doesNotMatch(JSON.stringify(x.bridge.status()),/PRIVATE EXPRESSION|idDigest|textDigest/)
  assert.equal(x.source.nextPendingTurn()?.sources.some(s=>s.kind==='user')??false,false)
 }finally{x.close()}
})
for(const variant of ['wrong-scope','wrong-key','no-caller-proof','revoked','master-off','source-revoked','account-change','new-incarnation','missing-assistant','missing-notification','mutated-text','duplicate-id','reordered','legacy-observation','duplicate-claim','read-failure','late-revocation','late-ledger-change','late-surface-replacement'])test('expression readback does not guess or disclose when proof is unavailable: '+variant,async()=>{
 const x=make({followup:(msg,emit)=>{begin(emit,msg);assistant(emit,'PRIVATE EXPRESSION');assistant(emit,'NEXT PRIVATE EXPRESSION');end(emit)}})
 try{
  await x.request()
  let reads=0,overrides={},expectedReads=1
  const read=x.session.deriveMessages
  x.session.deriveMessages=async()=>{reads++;return read()}
  const state=x.ledger(),row=state.ownerChatAttempts[0],save=()=>writeFileSync(join(x.dir,'main-session-memory.json'),JSON.stringify(state))
  if(variant==='wrong-scope'){overrides.scope='aaaaaaaaaaaaaaaa';expectedReads=0}
  if(variant==='wrong-key'){overrides.sourceKey=scope+':wrong';expectedReads=0}
  if(variant==='no-caller-proof'){overrides.isCurrent=undefined;expectedReads=0}
  if(variant==='revoked'){x.config.ownerSpontaneousChatEnabled=false;expectedReads=0}
  if(variant==='master-off'){x.config.masterEnabled=false;expectedReads=0}
  if(variant==='source-revoked'){x.disableSource();expectedReads=0}
  if(variant==='account-change'){x.change();expectedReads=0}
  if(variant==='new-incarnation'){x.session.header.createdAt++;expectedReads=0}
  if(variant==='missing-assistant')x.surface.pop()
  if(variant==='missing-notification')x.surface.shift()
  if(variant==='mutated-text')x.surface[1].content[0].text='unrelated text'
  if(variant==='duplicate-id')x.surface.push({...x.surface[1]})
  if(variant==='reordered')x.surface.reverse()
  if(variant==='legacy-observation'){delete row.expression.refs;save();expectedReads=0}
  if(variant==='duplicate-claim'){state.ownerChatAttempts.push({...row,sourceKey:scope+':other'});save();expectedReads=0}
  if(variant==='read-failure')x.session.deriveMessages=async()=>{reads++;throw Error('PRIVATE ERROR')}
  if(variant==='late-revocation')x.session.deriveMessages=async()=>{reads++;x.config.ownerSpontaneousChatEnabled=false;return read()}
  if(variant==='late-ledger-change')x.session.deriveMessages=async()=>{reads++;delete row.expression.refs;save();return read()}
  if(variant==='late-surface-replacement')x.session.deriveMessages=async()=>{reads++;x.emit('user/message',x.messages[0],{op:'replace',startSeq:0,endSeq:1});return read()}
  assert.deepEqual(await readExpression(x,overrides),{ok:false,reason:'expression-unavailable'})
  assert.equal(reads,expectedReads)
  assert.equal(x.messages.length,1)
  assert.equal(x.ledger().ownerChatAttempts[0].status,'queued')
 }finally{x.close()}
})
for(const variant of ['account','surface','permission','ledger','caller'])test('guarded private read rechecks after host projection before a later consumer commits: '+variant,async()=>{
 const x=make({followup:(msg,emit)=>{begin(emit,msg);assistant(emit,'GUARDED PRIVATE EXPRESSION');end(emit)}})
 let live=true
 try{
  await x.request()
  const result=await readExpression(x,{guarded:true,isCurrent:()=>live})
  assert.equal(result.ok,true)
  assert.deepEqual(result.messages,['GUARDED PRIVATE EXPRESSION'])
  assert.equal(result.isCurrent(),true)
  if(variant==='account')x.change()
  if(variant==='surface')x.emit('user/message',x.messages[0],{op:'replace',startSeq:0,endSeq:1})
  if(variant==='permission')x.config.ownerSpontaneousChatEnabled=false
  if(variant==='ledger'){const st=x.ledger();delete st.ownerChatAttempts[0].expression.refs;writeFileSync(join(x.dir,'main-session-memory.json'),JSON.stringify(st))}
  if(variant==='caller')live=false
  assert.equal(result.isCurrent(),false)
  assert.equal(x.messages.length,1)
 }finally{x.close()}
})

test('a new observer and bridge can resolve the same incarnation from durable refs without contacting the owner again',async()=>{
 const x=make({followup:(msg,emit)=>{begin(emit,msg);assistant(emit,'RESTART PRIVATE EXPRESSION');end(emit)}})
 let replacementSource,replacementBridge
 try{
  await x.request()
  const before=x.ledger(),key=before.ownerChatAttempts[0].sourceKey
  x.source.stop();x.bridge.stop()
  replacementSource=createMainSessionSource({getPolicy:()=>({id:'home',allowed:true,revision:0,epoch:1,accountTag:scope,characterId:'fixture-character'}),
   getAgent:()=>x.agent,recovery:createMainSessionRecovery({dataDir:x.dir})})
  replacementBridge=createMainSessionBridge({sourceObserver:replacementSource,dataDir:x.dir,agents:{list:()=>[x.agent]},getConfig:()=>x.config,getWatched:()=>[],getComments:()=>[],
   getAccountTag:()=>scope,getRecoveryGeneration:()=>1,getCharacterId:()=> 'fixture-character',getSessionIntegration:()=>({mode:'autonomous-life',revision:0}),now:()=>stamp,logger:{}})
  replacementSource.refresh()
  assert.deepEqual(await replacementBridge.readOwnerExpression({sourceKey:key,scope,isCurrent:()=>true}),{ok:true,messages:['RESTART PRIVATE EXPRESSION']})
  assert.deepEqual(x.ledger(),before)
  assert.equal(x.messages.length,1)
 }finally{replacementSource?.stop();replacementBridge?.stop();x.close()}
})

test('oversized expression remains observed, without storing a partial recollection or extra delivery',async()=>{
 const x=make({followup:(msg,emit)=>{begin(emit,msg);assistant(emit,'x'.repeat(4001));end(emit)}})
 try{
  await x.request()
  const row=x.ledger().ownerChatAttempts[0]
  assert.equal(row.expression.status,'text-observed')
  assert.equal(row.expression.refs,undefined)
  assert.equal(row.status,'queued')
  assert.equal((await readExpression(x)).ok,false)
 }finally{x.close()}
})

test('ledger capacity preflight preserves the old observation when optional refs do not fit',async()=>{
 const x=make()
 try{
  await x.request()
  const state=x.ledger();state.padding=''
  const cap=2*1024*1024
  state.padding='x'.repeat(cap-Buffer.byteLength(JSON.stringify(state,null,2)+'\n')-220)
  writeFileSync(join(x.dir,'main-session-memory.json'),JSON.stringify(state,null,2)+'\n')
  begin(x.emit,x.messages[0]);assistant(x.emit);end(x.emit)
  const row=x.ledger().ownerChatAttempts[0]
  assert.equal(row.expression.status,'text-observed')
  assert.equal(row.expression.refs,undefined)
  assert.equal(row.status,'queued')
 }finally{x.close()}
})

test('latest exact expression can be recalled again without changing the original claim',async()=>{
 const x=make()
 try{
  await x.request();begin(x.emit,x.messages[0]);assistant(x.emit,'FIRST EXPRESSION');end(x.emit)
  Object.assign(x.config,{ownerContactPreset:'custom',ownerContactCooldownMinutes:1,ownerContactStartHour:0,ownerContactEndHour:24})
  x.advance();await x.request();begin(x.emit,x.messages[1]);assistant(x.emit,'SECOND EXPRESSION');end(x.emit)
  const before=x.ledger()
  for(let i=0;i<2;i++){
   const offer=await x.bridge.offerOwnerExpressionRecall({scope,isCurrent:()=>true})
   assert.deepEqual(offer?.messages,['SECOND EXPRESSION']);assert.equal(offer.isCurrent(),true)
  }
  assert.deepEqual(x.ledger(),before);assert.equal(x.messages.length,2)
 }finally{x.close()}
})

// Real observer -> durable reference -> the actual host adapter -> real
// Planner and original retained-thought store. Model/host events are isolated.
for(const mode of ['autonomous-life','memory-foundation'])for(const variant of ['retain-repeat','skip','contact','budget','no-source','late-revoked','late-replaced','quiet',...(mode==='autonomous-life'?['recognition','practice','practice-revoked','study']:[])])test('owner expression in an existing private Planner step: '+mode+'/'+variant,async()=>{
 const secret='我以前自主表达过一个蓝色雨伞的奇思，想着慢慢理解雨中的声音。',summary='有空继续留意雨声的变化。'
 const x=make({mode,followup:(msg,emit)=>{begin(emit,msg);assistant(emit,secret);end(emit)}})
 try{
  await x.request()
  const tag=mode==='autonomous-life'?scope:local,original=x.ledger(),cfg=x.config
  Object.assign(cfg,{autonomousPlannerEnabled:true,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,autonomousPlannerMinutes:5,
   autonomousPlannerDailyLimit:variant==='budget'?1:24,autonomousSocialAttentionDailyLimit:0,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,
   interactionRepliesEnabled:false,homeRecommendationsEnabled:false,ownerContactPreset:'custom',ownerContactCooldownMinutes:1,ownerContactStartHour:0,ownerContactEndHour:24})
  x.advance()
  let clock=stamp+120000,reads=0,modelCount=0,privateCount=0,external=0,ownerCalls=0,recognitionWrites=0
  const originalRead=x.session.deriveMessages
  x.session.deriveMessages=async()=>{reads++;if(variant==='no-source')throw Error('unavailable');return originalRead()}
  const store=createLifeOpportunities({stateDir:x.dir,getCredential:()=>null,getAccountTag:()=>mode==='autonomous-life'?x.getAccount():'',getThoughtScope:()=>tag,now:()=>clock})
  const seed='原来就有的独处想法。'
  const work=createLifeSkillLearning({stateDir:x.dir}),practice=variant.startsWith('practice'),draft={kind:'text',title:'风声',body:'风吹过稻田。'}
  if(!practice&&variant!=='study')assert.ok(work.manage(tag,{op:'studyPermission',key:'autonomy',enabled:false,revision:0},()=>true).ok)
  if(variant==='study')assert.ok(work.manage(tag,{op:'studyPermission',key:'enabled',enabled:true,revision:0},()=>true).ok)
  if(variant==='study')assert.ok(work.manage(tag,{op:'suggest',title:'研究雨声',goal:'区分落点',revision:1},()=>true).ok)
  if(practice)assert.ok(work.manage(tag,{kind:'text',op:'permission',enabled:true,revision:0},()=>true).ok)
  assert.ok(store.updateThoughts({accountTag:tag,offered:[],updates:[{op:'retain',text:seed}],isCurrent:()=>true}).ok)
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),a=host.indexOf('    getLifeOwnerExpressionRecall:'),b=host.indexOf('    getLocalInnerExperiences:',a)
  assert.ok(a>=0&&b>a)
  const adapter=new Function('accountBinding','cfg','refreshCfg','platformReady','trustedLifeAccountTag','automaticSession','isLocalOwnerContactScope','mainSessionBridge','return ({'+host.slice(a,b)+'})')(
   {generation:x.getEpoch,status:()=>({blocked:false})},cfg,()=>{},()=>mode==='autonomous-life',x.getAccount,{current:()=>true},s=>s===local&&mode==='memory-foundation',x.bridge)
  const forbidden=()=>{external++;throw Error('unexpected external action')}
  const traces=[]
  const planner=createAutonomousPlanner({dataDir:x.dir,getConfig:()=>cfg,now:()=>clock,getTodos:()=>[],
   getLifeAccountTag:()=>tag,getLifeAccountGeneration:x.getEpoch,
   isLocalOwnerMode:()=>mode==='memory-foundation',getLocalOwnerScope:()=>local,isLocalOwnerSessionCurrent:s=>s===local&&mode==='memory-foundation',
   getOwnerChatReadiness:()=>variant==='quiet'?{eligible:false}:{eligible:true,idleEligible:true,mainAvailable:true,idleSourceKey:x.bridge.idleContactCandidate(tag).sourceKey},
   canLifeSearchPublicTopic:()=>mode==='autonomous-life'&&variant!=='quiet',
   getRetainedThoughts:s=>store.retainedThoughts(s),hasRetainedThoughts:s=>store.hasRetainedThoughts(s),updateRetainedThoughts:r=>store.updateThoughts(r),
   getPlatformPractice:(s,options)=>work.offer(s,{...options,platform:true}),
   ...adapter,executeRead:forbidden,updateTodo:forbidden,reflect:forbidden,
   runOwnerChat:async()=>{ownerCalls++;return {ok:true,queued:true,delivered:false}},runLifeCapability:forbidden,
   ...(variant==='recognition'?{getLifeQuietOwnerExperiences:()=>({rows:[{summary:'原来获准的认识'}],recognitionOffers:[{id:'existing-recognition',text:'原来获准的认识'}],isCurrent:()=>true,
     updateRecognition:({id},guard)=>{assert.equal(id,'existing-recognition');assert.ok(guard());recognitionWrites++;return {ok:true,changed:1}}})}:{}),
   beginDecisionTrace:()=>({id:'recall-trace',step:(type,fields)=>traces.push({type,...fields}),finish:()=>{}}),
   invokeModel:async prompt=>{
    modelCount++
    const privateStep=prompt.startsWith('【Life 自主选择后的私域独处】')
    assert.equal(prompt.includes('【自主技能学习】'),(practice||variant==='study')&&privateStep)
    if(!privateStep){assert.ok(!prompt.includes(secret));return JSON.stringify(variant==='contact'?{action:'talk_to_owner',id:'owner-idle'}:{action:variant==='skip'?'skip':'consider_inner_life',...(variant==='skip'?{}:{deepen_inner_life:true})})}
    privateCount++
    assert.equal(prompt.includes(secret),!['no-source','recognition'].includes(variant))
    if(variant==='practice-revoked')assert.ok(work.manage(tag,{kind:'text',op:'permission',enabled:false,revision:1},()=>true).ok)
    if(variant==='late-revoked')cfg.ownerSpontaneousChatEnabled=false
    if(variant==='late-replaced')x.emit('user/message',x.messages[0],{op:'replace',startSeq:0,endSeq:1})
    return JSON.stringify({action:'consider_inner_life',...(practice?{practice:draft}:{}),...(variant==='study'?{practice:{kind:'study',id:work.inspect(tag).study.projects[0].id,note:'窗台和水面听起来不一样',next:'尝试比较节奏'}}:{}),...(variant==='recognition'?{recognition_update:{op:'revise',id:'existing-recognition',text:'自己的新理解'}}:{}),...(privateCount===1?{intention_updates:[{op:'retain',text:summary}]}:{})})
   }})
  const first=await planner.tick()
  const expanded=!['skip','contact','budget','quiet'].includes(variant)
  assert.equal(privateCount,expanded?1:0,JSON.stringify(first))
  assert.equal(modelCount,expanded?2:1)
  assert.equal(reads,expanded&&variant!=='recognition'?1:0)
  assert.equal(ownerCalls,variant==='contact'?1:0);assert.equal(recognitionWrites,variant==='recognition'?1:0)
  assert.equal(external,0)
  assert.equal(store.retainedThoughts(tag).some(r=>r.text===summary),expanded&&!['late-revoked','late-replaced','practice-revoked'].includes(variant))
  if(variant==='study'){
   assert.equal(work.inspect(tag).study.projects[0].step.note,'窗台和水面听起来不一样')
   assert.doesNotMatch(JSON.stringify(traces),/窗台和水面|研究雨声/)
  }
  if(practice){
   assert.equal(work.inspect(tag).works[0].latest?.body,variant==='practice'?draft.body:undefined)
   assert.ok(!JSON.stringify(traces).includes(draft.body))
   assert.ok(!JSON.stringify(planner.status()).includes(draft.body))
  }
  if(variant==='retain-repeat'){
   clock+=600000
   const second=await planner.tick()
   assert.equal(second.result,'inner-life-considered',JSON.stringify(second))
   assert.equal(privateCount,2);assert.equal(modelCount,4);assert.equal(reads,2)
  }
  assert.deepEqual(x.ledger(),original)
  assert.equal(x.messages.length,1)
  assert.doesNotMatch(JSON.stringify(store.retainedThoughts(tag)),/蓝色雨伞/)
  assert.doesNotMatch(JSON.stringify(traces),/蓝色雨伞/)
  assert.doesNotMatch(JSON.stringify(planner.status()),/蓝色雨伞/)
 }finally{x.close()}
})

// A real ordinary decision creates the first thought, the bound host emits
// its own text, then fresh planners/ledgers on later days may freely revise,
// keep or release the thought. Only the provider and host events are fixtures.
for(const mode of ['autonomous-life','memory-foundation'])test('ordinary retained thought survives cross-day private recollection and voluntary revision/release: '+mode,async()=>{
 const firstText='想继续理解雨声为何让自己感到安静。',revised='想起雨声时也会想到别人的不同体验。',secret='合成主人交流表达：那天我提到蓝色雨伞与屋檐。'
 const x=make({mode,followup:(msg,emit)=>{begin(emit,msg);assistant(emit,secret);end(emit)}})
 const tag=mode==='autonomous-life'?scope:local,cfg=x.config
 let clock=stamp,bridge=x.bridge,restartedSource,restartedBridge,external=0,reads=0,enabled=true,stateUnavailable=false,onRecall=()=>{}
 const beforeRead=x.session.deriveMessages
 x.session.deriveMessages=async()=>{reads++;onRecall();return beforeRead()}
 const forbidden=()=>{external++;throw Error('unexpected external action')}
 Object.assign(cfg,{autonomousPlannerEnabled:true,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:true,autonomousPlannerMinutes:5,
  autonomousPlannerDailyLimit:24,autonomousSocialAttentionDailyLimit:0,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,
  interactionRepliesEnabled:false,homeRecommendationsEnabled:false,ownerContactPreset:'custom',ownerContactCooldownMinutes:1,ownerContactStartHour:0,ownerContactEndHour:24})
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const slice=(a,b)=>host.slice(host.indexOf(a),host.indexOf(b,host.indexOf(a)))
 const recallCode=slice('    getLifeOwnerExpressionRecall:','    getLocalInnerExperiences:')
 const contactCode=slice('    runOwnerChat:async','    // The planner can prioritize a real ongoing episode')
 const accountBinding={generation:x.getEpoch,status:()=>({blocked:false})},isLocal=s=>s===local&&mode==='memory-foundation'
 const makeLedger=()=>createLifeOpportunities({stateDir:x.dir,getCredential:()=>null,getAccountTag:x.getAccount,getThoughtScope:()=>tag,now:()=>clock})
 const emotion=()=>createEmotionalState({dataDir:x.dir,isEnabled:()=>enabled,now:()=>clock})
 const trace=()=>createLifeDecisionTrace({dataDir:x.dir,getAccountTag:()=>tag,now:()=>clock})
 const advance=()=>{clock+=86400000;x.advance(86400000)}
 const makePlanner=(answer,{contact=true}={})=>{
  const store=makeLedger(),state=emotion(),traces=trace(),prompts=[]
  const adapter=new Function('accountBinding','cfg','refreshCfg','platformReady','trustedLifeAccountTag','automaticSession','isLocalOwnerContactScope','localOwnerContactScope','mainSessionBridge','return ({'+recallCode+contactCode+'})')(
    accountBinding,cfg,()=>{},()=>mode==='autonomous-life',x.getAccount,{current:()=>true},isLocal,()=>mode==='memory-foundation'?local:'',bridge)
  const planner=createAutonomousPlanner({dataDir:x.dir,getConfig:()=>cfg,now:()=>clock,getTodos:()=>[],
   getLifeAccountTag:()=>tag,getLifeAccountGeneration:x.getEpoch,isLocalOwnerMode:()=>mode==='memory-foundation',getLocalOwnerScope:()=>local,isLocalOwnerSessionCurrent:isLocal,
   getOwnerChatReadiness:()=>{const idle=bridge.idleContactCandidate(tag);return contact?{...idle,eligible:idle.eligible,mainAvailable:idle.eligible,idleEligible:idle.eligible,idleSourceKey:idle.sourceKey}:{eligible:false}},
   getLifeVoice:({decisionState})=> '同一角色语境 '+state.ownerContext({decisionState}),getLifeState:()=>{if(stateUnavailable)throw Error('历史原文不应出现');return state.snapshot({includeHistory:true})},
   getRetainedThoughts:s=>store.retainedThoughts(s),hasRetainedThoughts:s=>store.hasRetainedThoughts(s),updateRetainedThoughts:r=>store.updateThoughts(r),
   ...adapter,executeRead:forbidden,updateTodo:forbidden,reflect:forbidden,runLifeCapability:forbidden,
   beginDecisionTrace:args=>traces.begin(args),invokeModel:async prompt=>{prompts.push(prompt);return JSON.stringify(answer(prompt,store,state))}})
  return {planner,store,traces,prompts}
 }
 try{
  assert.equal(emotion().update({mood:'warm',intensity:2,source:'life-reflection',additionalFeelings:[{mood:'curious',intensity:1}],summary:'合成私域情绪来源，不应进入结构化状态'}).ok,true)
  let round=makePlanner(p=>{
   if(p.includes('【Life 主 Session 自主联系 · 重新考虑】')){assert.ok(p.includes(firstText)&&!p.includes(secret));assert.doesNotMatch(p,/"createdAt"|"updatedAt"/);return {action:'continue'}}
   assert.match(p,/仅新增，不提供已有想法或引用/);assert.ok(!p.includes(secret))
   return {action:'talk_to_owner',id:'owner-idle',intention_updates:[{op:'retain',text:firstText}]}
  })
  const first=await round.planner.tick()
  assert.equal(first.result,'owner-chat-queued',JSON.stringify(first));assert.equal(first.thoughtReceipt.status,'saved');assert.equal(round.prompts.length,2)
  const saved=makeLedger().retainedThoughts(tag)[0]
  assert.equal(saved.text,firstText);assert.equal(saved.createdAt,stamp);assert.equal(saved.updatedAt,stamp)
  const original=x.ledger();assert.equal(original.ownerChatAttempts[0].expression.status,'text-observed')
  assert.equal(original.ownerChatAttempts[0].status,'queued');assert.equal(x.messages.length,1)
  const choice=round.traces.list().runs[0].thoughtFlow.events.find(e=>e.type==='model-choice'&&e.action==='talk_to_owner')
  assert.match(choice?.actionRef||'',/^[a-f0-9]{16}$/)
  assert.equal(original.ownerChatAttempts[0].actionRef,choice.actionRef)
  const ownerRows=bridge.ownerExpressionEvidence({scope:tag});assert.equal(ownerRows.length,1);assert.equal(ownerRows[0].actionRef,choice.actionRef)
  const diary=buildLifeTimeline({now:stamp+1000,ownerExpressionEvidence:ownerRows,lifeDecisions:[{at:stamp,mode:'active',action:'talk_to_owner',result:'owner-chat-queued',actionRef:choice.actionRef}]})
  assert.equal(diary.length,1);assert.equal(diary[0].label,'自主表达');assert.equal(diary[0].actionRef,choice.actionRef)
  assert.doesNotMatch(JSON.stringify(diary),/蓝色雨伞|notificationId|sourceKey|idDigest|textDigest/)
  assert.ok(!JSON.stringify(x.messages).includes(firstText));assert.equal(reads,1)
  // Recreate the exact same bound host incarnation, not a new contact or
  // a historical reconstruction. Each subsequent round uses a fresh Planner.
  x.source.stop();x.bridge.stop()
  restartedSource=createMainSessionSource({getPolicy:()=>({id:'home',allowed:true,revision:0,epoch:x.getEpoch(),accountTag:x.getAccount(),characterId:'fixture-character'}),
   getAgent:()=>x.agent,recovery:createMainSessionRecovery({dataDir:x.dir})})
  restartedBridge=createMainSessionBridge({sourceObserver:restartedSource,dataDir:x.dir,agents:{list:()=>[x.agent]},getConfig:()=>cfg,getWatched:()=>[],getComments:()=>[],
   getAccountTag:x.getAccount,getLocalOwnerContactScope:()=>local,getRecoveryGeneration:x.getEpoch,getCharacterId:()=> 'fixture-character',getSessionIntegration:()=>({mode,revision:0}),now:()=>clock,logger:{}})
  bridge=restartedBridge;restartedSource.refresh()
  for(const phase of ['revise','keep','release']){
   advance()
   enabled=phase!=='keep';stateUnavailable=phase==='release'
   // The private step must receive a fresh rather than a cached main
   // decision state, and the original disabled/unavailable states degrade.
   onRecall=phase==='revise'?()=>{assert.equal(emotion().update({mood:'sad',intensity:2,source:'life-reflection',additionalFeelings:[{mood:'warm',intensity:3}],summary:'新状态的合成私域来源'}).ok,true)}:()=>{}
   let privateState
   round=makePlanner((p,store,state)=>{
    const privateStep=p.startsWith('【Life 自主选择后的私域独处】')
    const row=store.retainedThoughts(tag)[0]
    assert.ok(row)
    if(!privateStep){
     assert.ok(!p.includes(secret)&&p.includes(row.text)&&p.includes(row.id))
     return {action:'consider_inner_life',deepen_inner_life:true}
    }
    assert.ok(p.includes(secret)&&p.includes(row.text)&&p.includes(row.id))
    privateState=stateUnavailable?{status:'unavailable'}:projectLifeDecisionState(state.snapshot({includeHistory:true}))
    assert.doesNotMatch(p,/合成私域情绪来源|新状态的合成私域来源|历史原文不应出现/)
    return {action:'consider_inner_life',...(phase==='keep'?{}:{intention_updates:[phase==='revise'?{op:'revise',id:row.id,text:revised}:{op:'release',id:row.id}]})}
   })
   const result=await round.planner.tick()
   assert.equal(result.result,'inner-life-considered',JSON.stringify(result))
   assert.equal(round.prompts.length,2)
   assert.ok(round.prompts[1].includes('当前模拟状态（不是行为指标）：'+JSON.stringify({lifeState:privateState})),'private model should receive the same current-state projection as the ordinary planner')
   assert.match(round.prompts[1],/同一角色语境/)
   assert.doesNotMatch(round.prompts[1],/独立长期心境正负度=|活力 \d+\/100/)
   assert.match(round.prompts[1],privateState.status==='unavailable'?/当前状态不可用，不推测当前心情/:privateState.status==='disabled'?/情绪系统已关闭/:/longTermMood.*shortTermValence/)
   assert.equal(result.thoughtReceipt.status,phase==='keep'?'not-requested':'saved')
   const run=round.traces.list().runs[0],input=run.steps.find(step=>step.type==='model-input'&&step.action==='consider_inner_life')
   assert.deepEqual(input?.lifeState,privateState);assert.equal(input?.inputChars,round.prompts[1].length)
   assert.equal(run.innerLife.persistence,phase==='keep'?'not-requested':'saved')
   const rows=makeLedger().retainedThoughts(tag)
   if(phase==='release')assert.deepEqual(rows,[])
   else{assert.equal(rows[0].id,saved.id);assert.equal(rows[0].createdAt,saved.createdAt);assert.equal(rows[0].text,revised);assert.equal(rows[0].updatedAt,stamp+86400000)}
   assert.doesNotMatch(JSON.stringify(run),/蓝色雨伞|雨声|合成私域情绪来源|新状态的合成私域来源/)
  }
  // One further ordinary rest must not read the old expression or turn a
  // released thought into a task, action, or restored memory.
  advance();stateUnavailable=false;enabled=true
  round=makePlanner(p=>{assert.ok(!p.includes(firstText)&&!p.includes(revised)&&!p.includes(secret));return {action:'skip'}})
  assert.equal((await round.planner.tick()).result,'voluntary-rest');assert.equal(round.prompts.length,1)
  assert.equal(reads,4);assert.equal(x.messages.length,1);assert.deepEqual(x.ledger(),original)
  assert.deepEqual(makeLedger().retainedThoughts(tag),[]);assert.equal(external,0)
  // Rest is an independent choice, not a prohibition on thought updates.
  advance();const restStore=makeLedger()
  assert.equal(restStore.updateThoughts({accountTag:tag,offered:[],updates:[{op:'retain',text:firstText}],isCurrent:()=>true}).ok,true)
  const restRow=restStore.retainedThoughts(tag)[0]
  round=makePlanner(p=>{assert.ok(p.includes(restRow.id));return {action:'skip',intention_updates:[{op:'revise',id:restRow.id,text:revised}]}})
  const revisedRest=await round.planner.tick();assert.equal(revisedRest.result,'voluntary-rest');assert.equal(revisedRest.thoughtReceipt.status,'saved');assert.equal(restStore.retainedThoughts(tag)[0].text,revised)
  const revisedEvent=round.traces.list().runs.flatMap(r=>r.thoughtFlow.events).find(e=>e.kind==='retained-thought-lifecycle'&&e.code==='revised');assert.match(revisedEvent?.retainedRef||'',/^[a-f0-9]{16}$/);
  advance();round=makePlanner(p=>{assert.ok(p.includes(revised));return {action:'skip',intention_updates:[{op:'release',id:restRow.id}]}})
  const releasedRest=await round.planner.tick();assert.equal(releasedRest.result,'voluntary-rest');assert.equal(releasedRest.thoughtReceipt.status,'saved');assert.deepEqual(restStore.retainedThoughts(tag),[])
  const releasedEvent=round.traces.list().runs.flatMap(r=>r.thoughtFlow.events).find(e=>e.kind==='retained-thought-lifecycle'&&e.code==='released'&&e.retainedRef===revisedEvent.retainedRef);assert.ok(releasedEvent);assert.ok(!JSON.stringify(releasedEvent).includes(restRow.id));assert.ok(!JSON.stringify(releasedEvent).includes(revised));
 }finally{restartedSource?.stop();restartedBridge?.stop();x.close()}
})

test('BAT diagnostic helper summarizes recorded choices and bound expression only, omits private details and honors export exclusion',async()=>{
 const {mkdirSync,existsSync}=await import('node:fs')
 const {spawnSync}=await import('node:child_process')
 const root=mkdtempSync(join(tmpdir(),'life-continuity-export-'))
 try{
  const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
  const duty=join(root,'duty'),trace=join(duty,'life-decision-traces','opaque'),opinions=join(duty,'life-opportunities')
  mkdirSync(trace,{recursive:true});mkdirSync(opinions,{recursive:true})
  const work=createLifeSkillLearning({stateDir:duty}),id='d'.repeat(16)
  for(const key of ['enabled','inbox','sessionImages'])assert.ok(work.manage(id,{op:'studyPermission',key,enabled:true,revision:work.inspect(id).revision},()=>true).ok)
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGl8AAAAASUVORK5CYII='
  assert.ok(work.fromSession(id,{title:'色彩',goal:'PRIVATE EXPRESSION',reference_label:'某角色',reference_features:'蓝色',save_image:true},'参考形象',()=>true,{data:png}).ok)
  const extra={title:'色彩',goal:'PRIVATE EXPRESSION',project_title:'色彩',save_image:true}
  const other=Buffer.concat([Buffer.from('ffd8ff','hex'),Buffer.alloc(20),Buffer.from('ffd9','hex')]).toString('base64')
  assert.equal(work.fromSession(id,extra,'补图',()=>true,{data:other}).imageState,'stored')
  assert.equal(work.fromSession(id,extra,'再试',()=>true,{issue:'attachment-unavailable'}).imageState,'unavailable')
  writeFileSync(join(duty,'duty.log'),[
    'DM poll failed: 私信会话列表结构不完整，保留上次发现位置',
    'DM poll failed: 私信会话列表结构不完整，保留上次发现位置; talker_id类型=number, 格式有效=true, 安全整数=true, UID形态=zero-number; 零UID结构=session_type:1,system_msg_type:positive,can_fold:one,unread_count:zero,last_msg:object,PRIVATE_ID:private,system_msg_type:PRIVATE_ID；校验失败=talker_id [scanSource=discovery]',
    'DM poll failed: 私信会话列表结构不完整，保留上次发现位置；校验失败=talker_id,unread_count,PRIVATE_ID',
    '私信会话列表部分覆盖：隔离 2 行，保留全量发现缺口；私信会话列表结构不完整，保留上次发现位置；校验失败=duplicate_talker_id',
    '私信会话列表已识别非联系人客服会话：1 行，不进入联系人详情',
    '私信会话列表已识别非联系人客服会话：2 行，不进入联系人详情',
    '私信会话列表已识别非联系人客服会话：PRIVATE_UID 行，不进入联系人详情',
    '安全保护：家目录 Python MCP 与当前安装包的已审脚本不同 [mcp_server.py:matches-recorded-shipped]',
    '评论互动错误：评论监听失败：Python MCP 不符合安全版本要求',
  ].join('\n'))
  writeFileSync(join(trace,'fixture.json'),JSON.stringify({at:stamp,state:'finished',steps:[
   {type:'model-input',menuActions:['consider_inner_life','talk_to_owner'],ownerIdleGate:'cooldown',ownerSilenceGate:'PRIVATE_ID'},
   {type:'model-input',menuActions:[],ownerIdleGate:'owner-contact-notification-pending',ownerDmIdleGate:'eligible'},
   {type:'model-choice',action:'consider_inner_life',code:'valid'},
   {type:'context-evidence',kind:'private-inner-experiences',code:'offered-after-choice',text:'PRIVATE NOTE'},
   {type:'context-evidence',kind:'owner-expression-recall',code:'offered-after-choice',text:'PRIVATE EXPRESSION'},
   {type:'context-evidence',kind:'owner-expression-history',code:'recovered',provided:2,text:'PRIVATE EXPRESSION'},
   {type:'context-evidence',kind:'owner-expression-history',code:'unavailable'},
   {type:'context-evidence',kind:'owner-expression-history',code:'processed-without-expression',provided:3,wanted:4,text:'PRIVATE EXPRESSION'},
   {type:'context-evidence',kind:'inner-life-persistence',code:'saved',observations:1},
   {type:'context-evidence',kind:'owner-self-thoughts',code:'offered-after-choice',text:'PRIVATE THOUGHT'},
   {type:'context-evidence',kind:'thought-draft',code:'prepared',text:'PRIVATE DRAFT'},
   {type:'context-evidence',kind:'thought-draft',code:'offered-after-choice',text:'PRIVATE DRAFT'},
   {type:'context-evidence',kind:'owner-private-feeling',code:'recorded',text:'PRIVATE MOOD'},
   {type:'context-evidence',kind:'inner-private-feeling',code:'omitted'},
   {type:'context-evidence',kind:'free-private-feeling',code:'unchanged'},
   {type:'context-evidence',kind:'continuation-private-feeling',code:'recorded'},
   {type:'context-evidence',kind:'local-practice',code:'saved'},
   {type:'context-evidence',kind:'study-window',code:'invitation-expanded'},
   {type:'context-evidence',kind:'study-decision',code:'defer'},
   {type:'context-evidence',kind:'study-entry',code:'learn'},
   {type:'context-evidence',kind:'study-memory',code:'created'},
   {type:'context-evidence',kind:'study-memory',code:'PRIVATE_IDENTIFIER'},
   {type:'context-evidence',kind:'study-decision',code:'PRIVATE_IDENTIFIER'},
   {type:'context-evidence',kind:'study-cognition',code:'offered'},
   {type:'context-evidence',kind:'instant-thought',code:'not-proposed'},
   {type:'context-evidence',kind:'instant-thought',code:'not-proposed-carried',text:'PRIVATE INSTANT'},
   {type:'context-evidence',kind:'owner-idle-consideration',code:'recorded',text:'PRIVATE DECLINE'},
   {type:'context-evidence',kind:'owner-idle-consideration',code:'not-recorded'},
   {type:'context-evidence',kind:'owner-idle-consideration',code:'PRIVATE_IDENTIFIER'},
   {type:'context-evidence',kind:'retained-thoughts',code:'PRIVATE_IDENTIFIER'}]}))
  writeFileSync(join(trace,'long.json'),JSON.stringify({at:stamp,state:'finished',detailTruncated:true,steps:[
   {type:'model-input',menuActions:['consider_inner_life','talk_to_owner']},
   {type:'model-choice',action:'consider_inner_life',code:'valid'},
   ...Array.from({length:94},()=>({type:'candidate-detail',kind:'video-observation-menu'}))],
   choiceSummary:{menuRecorded:true,innerLife:{menuRecords:3,choiceRecords:2},ownerContact:{menuRecords:2,choiceRecords:1},
     lastInnerLifeReceipt:{at:stamp,latestChoice:true,state:'considered',persistence:'saved',changed:1,raw:'PRIVATE SUMMARY'}}}))
  writeFileSync(join(trace,'legacy-capped.json'),JSON.stringify({at:stamp,state:'finished',steps:Array.from({length:96},()=>({type:'candidate-detail'}))}))
  writeFileSync(join(opinions,'private-scope.json'),JSON.stringify({version:3,thoughts:[{text:'PRIVATE NOTE'}]}))
  writeFileSync(join(duty,'main-session-memory.json'),JSON.stringify({version:1,ownerChatAttempts:[
   {channel:'main',status:'queued',notificationId:'PRIVATE ID',observationScope:'PRIVATE SCOPE',expression:{status:'text-observed'}},
   {channel:'main',status:'queued',notificationId:'PRIVATE ID',observationScope:'PRIVATE SCOPE'},
   {channel:'main',status:'queued',drawingPrepared:true},{channel:'owner-dm',status:'confirmed'}],shortPauseAttempts:[{status:'unknown',notificationId:'PRIVATE ID',observationScope:'PRIVATE SCOPE',expression:{status:'no-text-observed'}}]}))
  const bat=readFileSync(new URL('../tools/导出B站日志.bat',import.meta.url),'utf8').replace(/\r\n/g,'\n')
  const start=bat.indexOf("  $pythonBody = @'\n")+"  $pythonBody = @'\n".length,end=bat.indexOf("\n'@\n  [System.IO.File]::WriteAllText($helper",start)
  assert.ok(start>0&&end>start)
  const script=join(root,'helper.py');writeFileSync(script,bat.slice(start,end))
  for(const privateExcluded of [false,true]){
   const out=join(root,privateExcluded?'excluded':'full')
   const result=spawnSync(process.env.PYTHON||'python3',[script,duty,out,''],{env:{...process.env,BILI_EXPORT_EXCLUDE_PRIVATE:privateExcluded?'1':'0',BILI_EXPORT_FULL_MEMORY:'0',BILI_EXPORT_PORTABLE_SUMMARY:'0',BILI_EXPORT_LIVE_SNAPSHOT_FILE:''},encoding:'utf8'})
   assert.equal(result.status,0,result.stderr)
   const observations=JSON.parse(readFileSync(join(out,'_diagnostics','log-observation-counts.json'),'utf8'))
   assert.deepEqual(observations.mcpIntegrityObservations,{'gate-refused':1,'recorded-shipped-mismatch':1,'comment-listener-blocked':1})
   const file=join(out,'_diagnostics','life-continuity-diagnostics.json')
   if(privateExcluded){assert.equal(existsSync(file),false);assert.equal(observations.dmListValidationFailures,undefined);assert.equal(observations.dmListSystemSessionObservations,undefined);continue}
   assert.deepEqual(observations.dmListSystemSessionObservations,{customerServiceLines:2})
   assert.deepEqual(observations.dmListValidationFailures,{total:4,partial:1,talker_id:2,unread_count:1,duplicate_talker_id:1,'talker_id/zero-number':1,'zero-context/session_type/1':1,'zero-context/system_msg_type/positive':1,'zero-context/can_fold/one':1,'zero-context/unread_count/zero':1,'zero-context/last_msg/object':1})
   assert.doesNotMatch(JSON.stringify(observations),/PRIVATE_ID|talker_id类型/)
   const summary=JSON.parse(readFileSync(file,'utf8'))
   assert.equal(summary.privateEvidenceOccurrences['owner-expression-recall/offered-after-choice'],1)
   assert.equal(summary.skillLearningHeadCoverage.sessionSuggestions,1)
   assert.equal(summary.skillLearningHeadCoverage.storedOwnerImages,2)
   assert.equal(summary.skillLearningHeadCoverage.pendingImageRequests,1)
   assert.deepEqual(summary.skillLearningHeadCoverage.imageIssues,{'attachment-unavailable':1})
   assert.equal(summary.skillLearningHeadCoverage.missingOwnerImages,0)
   assert.equal(summary.skillLearningHeadCoverage.pendingProjectCleanup,0)
   assert.equal(summary.skillLearningHeadCoverage.awaitingDecision,1)
   assert.equal(summary.skillLearningHeadCoverage.practiced,0)
   assert.equal(summary.skillLearningHeadCoverage.withDrawing,0)
   assert.equal(summary.skillLearningHeadCoverage.withPictureObservation,0)
   assert.equal(summary.drawingClaimCoverage['prepared/queued'],1)
   assert.ok(summary.drawingClaimCoverage.unclassified>0)
   assert.deepEqual(summary.skillLearningHeadCoverage.latestLookup,{})
   assert.equal(summary.skillLearningHeadCoverage.pendingReview,1)
   assert.doesNotMatch(JSON.stringify(summary),/某角色|蓝色|iVBOR|dddddddddddddddd/)
   assert.doesNotMatch(JSON.stringify(summary),/PRIVATE EXPRESSION/)
   assert.deepEqual(summary.menuOccurrences,{'inner-life':4,'owner-contact':3})
   assert.deepEqual(summary.actualChoiceOccurrences,{consider_inner_life:3,talk_to_owner:1})
   assert.deepEqual(summary.choiceSummaryCoverage,{'retained-detail':1,summarized:1,'possibly-truncated':1})
   assert.deepEqual(summary.summarizedLatestInnerReceiptOccurrences,{'considered/saved':1})
   assert.deepEqual(summary.ownerContactGateOccurrences,{'idle/cooldown':1,'idle/owner-contact-notification-pending':1,'dm-idle/eligible':1})
   assert.deepEqual(summary.ownerExpressionHistoryOccurrences,{recovered:1,unavailable:1,'processed-without-expression':1});assert.equal(summary.ownerNotificationProcessedObservations,3)
   assert.equal(summary.ownerExpressionRecoveredObservations,2)
   assert.equal(summary.privateEvidenceOccurrences['inner-life-persistence/saved'],1)
   assert.equal(summary.privateEvidenceOccurrences['owner-self-thoughts/offered-after-choice'],1)
   assert.equal(summary.privateEvidenceOccurrences['thought-draft/prepared'],1)
   assert.equal(summary.privateEvidenceOccurrences['thought-draft/offered-after-choice'],1)
   assert.equal(summary.privateEvidenceOccurrences['owner-private-feeling/recorded'],1)
   assert.equal(summary.privateEvidenceOccurrences['inner-private-feeling/omitted'],1)
   assert.equal(summary.privateEvidenceOccurrences['free-private-feeling/unchanged'],1)
   assert.equal(summary.privateEvidenceOccurrences['continuation-private-feeling/recorded'],1)
   assert.equal(summary.privateEvidenceOccurrences['local-practice/saved'],1)
   assert.equal(summary.privateEvidenceOccurrences['study-window/invitation-expanded'],1)
   assert.equal(summary.privateEvidenceOccurrences['study-decision/defer'],1)
   assert.equal(summary.privateEvidenceOccurrences['study-entry/learn'],1)
   assert.equal(summary.privateEvidenceOccurrences['study-memory/created'],1)
   assert.equal(summary.privateEvidenceOccurrences['study-memory/PRIVATE_IDENTIFIER'],undefined)
   assert.equal(summary.privateEvidenceOccurrences['study-cognition/offered'],1)
   assert.equal(summary.privateEvidenceOccurrences['study-decision/PRIVATE_IDENTIFIER'],undefined)
   assert.equal(summary.privateEvidenceOccurrences['instant-thought/not-proposed'],1)
   assert.equal(summary.privateEvidenceOccurrences['instant-thought/not-proposed-carried'],1)
   assert.equal(summary.privateEvidenceOccurrences['owner-idle-consideration/recorded'],1)
   assert.equal(summary.privateEvidenceOccurrences['owner-idle-consideration/not-recorded'],1)
   assert.equal(summary.privateEvidenceOccurrences['owner-idle-consideration/PRIVATE_IDENTIFIER'],undefined)
   assert.doesNotMatch(JSON.stringify(summary),/PRIVATE INSTANT|PRIVATE DECLINE/)
   assert.equal(summary.retainedThoughtRows,1)
   assert.equal(summary.hostClaims['owner-contact/queued'],3)
   assert.equal(summary.hostExpressionCoverage['owner-contact/text-observed'],1)
   assert.equal(summary.hostExpressionCoverage['owner-contact/notification-bound-no-observation'],1)
   assert.equal(summary.hostExpressionCoverage['owner-contact/legacy-or-no-bound-notification'],1)
   assert.equal(summary.hostExpressionCoverage['short-pause/no-text-observed'],1)
   assert.doesNotMatch(JSON.stringify(summary),/PRIVATE|private-scope/)
  }
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('actual short-pause consent and host observation reuse its original claim without changing the independent contact quota',async()=>{
 const x=make({shortPause:true,followup:(msg,emit)=>{begin(emit,msg);assistant(emit);end(emit)}})
 try{
  x.bridge.shortPauseReadiness()
  const human={id:'human',role:'user',source:{kind:'user'},content:[{type:'text',text:'hello'}]}
  x.inbox(human);begin(x.emit,human);assistant(x.emit,'response');end(x.emit)
  x.advance()
  const r=await x.bridge.considerShortPause();assert.equal(r.queued,true,JSON.stringify(r));assert.equal(r.delivered,false)
  const row=x.ledger().shortPauseAttempts[0];assert.equal(row.status,'queued');assert.equal(row.expression.status,'text-observed')
  assert.equal(x.ledger().ownerChatAttempts.length,0)
 }finally{x.close()}
})
test('a failure while writing post-host settlement preserves the durable original reservation and returns unknown',async()=>{
 let x
 x=make({followup:()=>{const file=join(x.dir,'main-session-memory.json');renameSync(file,file+'.saved');mkdirSync(file);throw Error('transport unknown')}})
 try{
  const r=await x.request();assert.equal(r.uncertain,true)
  const file=join(x.dir,'main-session-memory.json');rmSync(file,{recursive:true});renameSync(file+'.saved',file)
  assert.equal(x.ledger().ownerChatAttempts[0].status,'reserved')
  assert.equal((await x.request()).ok,false);assert.equal(x.messages.length,1)
 }finally{x.close()}
})

test('existing bridge status separates exact scoped host acceptance from expression and legacy/unbound attempts; never creates a new contact',async()=>{
 const x=make({followup:(msg,emit)=>{begin(emit,msg);assistant(emit);end(emit)}})
 try{
  assert.equal(x.bridge.status().ownerChat.contactEvidence.idleEligible,true)
  assert.equal(x.bridge.status().ownerChat.contactEvidence.scopedAttempts,0)
  await x.request()
  const state=x.ledger(),row=state.ownerChatAttempts[0]
  state.ownerChatAttempts.push({...row,sourceKey:scope+':legacy',sessionId:undefined,expression:undefined},{...row,sourceKey:scope+':another',sessionId:'other'},{...row,sourceKey:'a'.repeat(16)+':other',sessionId:'home',expression:undefined},{...row,sourceKey:scope+':dm',channel:'owner-dm'})
  writeFileSync(join(x.dir,'main-session-memory.json'),JSON.stringify(state))
  const before=x.ledger(),e=x.bridge.status().ownerChat.contactEvidence
  assert.equal(e.idleEligible,false);assert.equal(e.scopedAttempts,1);assert.equal(e.legacyUnbound,1)
  assert.equal(e.queued,1);assert.equal(e.textObserved,1);assert.equal(e.expressionUnverified,0)
  assert.doesNotMatch(JSON.stringify(e),/fixture-character|notificationId|sourceKey|真实的自主表达/)
  assert.deepEqual(x.ledger(),before);assert.equal(x.messages.length,1)
  x.change()
  assert.equal(x.bridge.status().ownerChat.contactEvidence.textObserved,0)
  assert.equal(x.messages.length,1)
 }finally{x.close()}
})

test('eight historical queued notifications do not block a new opportunity; exact old receipt remains independent',async()=>{
 const x=make()
 try{
  assert.equal((await x.request()).queued,true)
  assert.equal(x.bridge.idleContactCandidate(scope).reason,'cooldown')
  const st=x.ledger(),first=st.ownerChatAttempts[0]
  for(let i=1;i<8;i++)st.ownerChatAttempts.push({...first,sourceKey:scope+':idle:2026-12-'+String(18-i),notificationId:'historical-'+i,at:first.at-i*86400000})
  // Preserve chronological order so the latest booking remains the true latest.
  st.ownerChatAttempts.reverse()
  writeFileSync(join(x.dir,'main-session-memory.json'),JSON.stringify(st))
  x.advance(31*60_000)
  assert.equal((await x.bridge.recoverOwnerContactExpressions()).recovered,0)
  const before=x.ledger(),next=x.bridge.idleContactCandidate(scope)
  assert.equal(next.eligible,true);assert.notEqual(next.sourceKey,first.sourceKey)
  assert.equal((await x.bridge.initiateOwnerChat({sourceKey:first.sourceKey,eventKind:'self-initiated'})).reason,'source-used')
  assert.equal((await x.request()).queued,true);assert.equal(x.messages.length,2)
  assert.deepEqual(x.ledger().ownerChatAttempts.slice(0,8),before.ownerChatAttempts)
  assert.equal(x.bridge.idleContactCandidate(scope).reason,'cooldown')
  // Only the original exact completed host turn supplies its own receipt.
  begin(x.emit,x.messages[0]);assistant(x.emit,'   ');end(x.emit)
  assert.equal(x.ledger().ownerChatAttempts.find(row=>row.sourceKey===first.sourceKey).expression.status,'no-text-observed')
  assert.equal(x.bridge.idleContactCandidate(scope).reason,'cooldown')
 }finally{x.close()}
})
for(const variant of ['skip','continue','changed','malformed'])test('main Session readback before notification allows new Life decision: '+variant,async()=>{
 const x=make()
 try{
  x.surface.push({role:'user',source:{kind:'user'},content:[{type:'text',text:'主人明确说过的话'}]},
    {role:'assistant',source:{kind:'model'},content:[{type:'text',text:'肥鱼的上一条消息'}]})
  let prepared=0
  const result=await x.bridge.initiateOwnerChat({sourceKey:x.bridge.idleContactCandidate(scope).sourceKey,eventKind:'self-initiated',
    prepareOwnerContact:async(prompt,current)=>{
      prepared++;assert.equal(current(),true);assert.match(prompt,/主人明确说过的话/);assert.match(prompt,/肥鱼的上一条消息/)
      if(variant==='changed')x.session.seq++
      return variant==='malformed'?{action:'continue',text:'不要发送'}:{action:variant==='continue'?'continue':'skip'}
    }})
  assert.equal(prepared,1)
  assert.equal(x.messages.length,variant==='continue'?1:0)
  if(variant==='skip'){assert.equal(result.skipped,true);assert.equal(result.ok,true)}
  else if(variant==='continue')assert.equal(result.queued,true)
  else assert.equal(result.ok,false)
 }finally{x.close()}
})


for(const mode of ['autonomous-life','memory-foundation'])for(const variant of ['text','no-text','unknown','no-action-ref','duplicate','revoked','new-incarnation'])test('original host expression is an independent anonymous diary receipt: '+mode+'/'+variant,async()=>{
 const x=make({mode,followup:(msg,emit)=>{begin(emit,msg);assistant(emit,variant==='no-text'?'   ':'PRIVATE EXPRESSION');end(emit);if(variant==='unknown')throw Error('unknown host outcome')}})
 const tag=mode==='autonomous-life'?scope:local,actionRef='a'.repeat(16)
 try{
  const result=await x.request(variant==='no-action-ref'?{}:{actionRef})
  assert.equal(result.uncertain===true,variant==='unknown')
  const original=x.ledger(),claim=original.ownerChatAttempts[0]
  assert.equal(claim.expression.at,x.events.at(-1).time)
  if(variant==='duplicate'){const state=x.ledger();state.ownerChatAttempts.push({...claim,sourceKey:claim.sourceKey+':other'});writeFileSync(join(x.dir,'main-session-memory.json'),JSON.stringify(state))}
  if(variant==='revoked')x.change()
  if(variant==='new-incarnation')x.session.header.createdAt++
  const before=x.ledger()
  const evidence=x.bridge.ownerExpressionEvidence({scope:tag})
  if(['duplicate','revoked','new-incarnation'].includes(variant)){assert.deepEqual(evidence,[]);assert.deepEqual(x.ledger(),before);return}
  assert.equal(evidence.length,1);assert.equal(evidence[0].actionRef,variant==='no-action-ref'?undefined:actionRef)
  const rows=buildLifeTimeline({now:stamp+1000,ownerExpressionEvidence:evidence,lifeDecisions:[{at:stamp,mode:'active',action:'talk_to_owner',result:variant==='unknown'?'owner-chat-unknown':'owner-chat-queued',actionRef,failed:true}]})
  assert.equal(rows.length,1);assert.equal(rows[0].label,variant==='no-text'?'交流处理':'自主表达')
  assert.match(rows[0].detail,/不能证明主人收到或阅读/)
  assert.equal(rows[0].at,new Date(claim.expression.at).toISOString())
  assert.doesNotMatch(JSON.stringify(rows),/PRIVATE EXPRESSION|notificationId|sourceKey|idDigest|textDigest/)
  assert.deepEqual(x.ledger(),before);assert.equal(x.messages.length,1)
 }finally{x.close()}
})

for(const variant of ['different-native','same-native','same-native-new-epoch','legacy-witness','unverifiable-native','cooldown','quota','unknown-source','reserved-crash'])test('new opportunity is independent of historical receipt but not quota, cooldown or source reuse: '+variant,async()=>{
 const x=make({followup:variant==='unknown-source'?()=>{throw Error('unconfirmed transport')}:undefined})
 try{
  const firstKey=x.bridge.idleContactCandidate(scope).sourceKey
  const result=await x.request()
  assert.equal(result.uncertain===true,variant==='unknown-source')
  const initial=x.ledger().ownerChatAttempts[0]
  assert.match(initial.notificationIncarnation,/^[a-f0-9]{64}$/)
  if(variant==='legacy-witness'||variant==='reserved-crash'){const state=x.ledger();if(variant==='legacy-witness')delete state.ownerChatAttempts[0].notificationIncarnation;else state.ownerChatAttempts[0].status='reserved';writeFileSync(join(x.dir,'main-session-memory.json'),JSON.stringify(state))}
  if(variant==='same-native'){x.session.seq++;x.source.refresh()}else if(variant==='same-native-new-epoch'){x.bumpEpoch();x.source.refresh()}else if(variant==='unverifiable-native')delete x.session.header
  else x.session.header.createdAt++
  if(variant!=='cooldown')x.advance(31*60000)
  if(variant==='quota')Object.assign(x.config,{ownerContactPreset:'custom',ownerContactStartHour:0,ownerContactEndHour:24,ownerContactCooldownMinutes:1,ownerContactDailyLimit:1})
  const before=x.ledger(),c=x.bridge.idleContactCandidate(scope)
  if(!['cooldown','quota'].includes(variant)){
   assert.equal(c.eligible,true,JSON.stringify(c));assert.notEqual(c.sourceKey,firstKey)
   assert.equal((await x.bridge.initiateOwnerChat({sourceKey:firstKey,eventKind:'self-initiated'})).ok,false,'old source cannot be replayed')
   const next=await x.request();assert.equal(variant==='unknown-source'?next.uncertain:next.queued,true,JSON.stringify(next));assert.equal(x.messages.length,2)
   assert.deepEqual(x.ledger().ownerChatAttempts[0],before.ownerChatAttempts[0])
   if(variant==='different-native')assert.notEqual(x.ledger().ownerChatAttempts[1].notificationIncarnation,initial.notificationIncarnation)
  }else{
   assert.equal(c.eligible,false)
   assert.equal(c.reason,variant==='cooldown'?'cooldown':'daily-limit')
   assert.deepEqual(x.ledger(),before);assert.equal(x.messages.length,1)
  }
 }finally{x.close()}
})

for(const mode of ['ok','changed','wrong','unsupported'])test('自主联系画稿只在当前主会话准备，保留真实回执 '+mode,async()=>{
 let valid=true,saves=0
 const x=make({getOwnerProgress:()=>({rows:[{title:'比例练习',drawing:1}],current:()=>valid,
   drawing:()=>({ok:true,bytes:Buffer.from('sample'),receipt:{kind:'study-drawing',version:1}})}),
   getAttachmentService:key=>key==='llm'?{resolveModelInfo:async()=>({inputModalities:mode==='unsupported'?[]:['image']})}:
     {saveImages:async ([image])=>{saves++;assert.equal(image.mediaType,'image/png')
       if(mode==='changed')valid=false
       return [{attachmentId:'art',bytes:6,width:257,height:257,mediaType:'image/png'}]}}})
 try{
   x.session.requestHeader=()=>({config:{provider:'fixture',model:'fixture'}})
   const r=await x.request({prepareOwnerContact:async prompt=>{
     assert.match(prompt,/比例练习/)
     return {action:'reply',text:'我想试试这个角度',showDrawing:mode==='wrong'?2:1}
   }})
   assert.equal(saves,['ok','changed'].includes(mode)?1:0)
   assert.equal(x.messages.length,mode==='ok'?1:0)
   if(mode==='ok'){
     assert.equal(r.queued,true);assert.equal(r.delivered,false);assert.equal(r.attachmentPrepared,true)
     assert.equal(x.ledger().ownerChatAttempts[0].drawingPrepared,true)
     assert.equal(x.messages[0].content[1].attachment.attachmentId,'art')
     assert.doesNotMatch(JSON.stringify(x.ledger()),/比例练习|attachmentId/)
   }else assert.equal(r.ok,false)
 }finally{x.close()}
})

for(const mode of ['ok','withdrawn','both'])test('主动联系仅在当前主会话选用有效表情 '+mode,async()=>{
 let valid=true
 const x=make({getOwnerProgress:()=>({rows:[],current:()=>true,stickers:[{position:1,label:'挥挥手'}],
   sticker:()=>valid?{ok:true,bytes:Buffer.from('sample'),receipt:{kind:'study-sticker',mime:'image/gif'}}:null}),
   getAttachmentService:key=>key==='llm'?{resolveModelInfo:async()=>({inputModalities:['image']})}:
     {saveImages:async ([img])=>{assert.equal(img.mediaType,'image/gif')
       if(mode==='withdrawn')valid=false
       return [{attachmentId:'sticker',bytes:6,width:32,height:32,mediaType:'image/gif'}]}}})
 try{
   x.session.requestHeader=()=>({config:{provider:'fixture',model:'fixture'}})
   const r=await x.request({prepareOwnerContact:async prompt=>{
     assert.match(prompt,/挥挥手/)
     return {action:'reply',text:'你好呀',showSticker:1,...(mode==='both'?{showDrawing:1}:{})}
   }})
   assert.equal(x.messages.length,mode==='ok'?1:0)
   if(mode==='ok'){
     assert.equal(r.queued,true);assert.equal(r.delivered,false)
     assert.equal(x.ledger().ownerChatAttempts[0].drawingPrepared,false)
     assert.equal(x.ledger().ownerChatAttempts[0].stickerPrepared,true)
     assert.equal(x.messages[0].content[1].attachment.attachmentId,'sticker')
   }else assert.equal(r.ok,false)
 }finally{x.close()}
})
