import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDmAutoReply} from '../lib/dm-autoreply.mjs';
import {createSocialSendTransaction} from '../lib/social-send-transaction.mjs';
import {readFileSync as readSource} from 'node:fs';

const A='a'.repeat(16),ME='7777777',PEER='123456',SOURCE=PEER+':source-123';
const T=Date.UTC(2026,11,19,10,56),IN=T-60_000,ATT=T-30_000,FIN=ATT+5_000;
const incoming={key:'source-123',fromMe:false,ts:IN/1000,kind:1,text:'PRIVATE_INCOMING'};
const outgoing={key:'platform-reply-key',fromMe:true,ts:(ATT+1000)/1000,kind:1,text:'PRIVATE_OUTGOING'};
const eventKey=`dm:${PEER}:${SOURCE}:bubble:1`;
const failed={ok:false,failureEvidence:{source:'dm-post',platformCode:12345,messagePresent:true},failureDiagnostic:{failure_stage:'send-exception',platform_code:12345,error_type:'ResponseCodeException'}};

async function fixture(t,{withPost=true,remoteRows=[incoming],gate=true,fetchFails=false,cacheSnapshot=false,cacheIncompleteSnapshot=false,multipleUnknown=false,twoContacts=false,assertMarkerBeforeRead=false,automatic=false,dmBody,replyAction="reply",independent=false,reservationCrash=false,confirmedTx=false,banFailure=false,observeDelivered=null}={}){
 const dir=mkdtempSync(join(tmpdir(),'dsh-auto-unknown-check-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let clock=ATT,account=ME,revision=1,reads=0,models=0,sends=0,gateAllowed=gate,enabled=true;const sentEvents=[];
 const tx=createSocialSendTransaction({dataDir:dir,getAccountTag:()=>A,now:()=>clock});
 await tx.execute({channel:'dm',eventKey,expectedScope:A,dmBody},async()=>{clock=FIN;return confirmedTx?{ok:true,receiptId:'platform-stable-receipt'}:withPost?(banFailure?{...failed,failureEvidence:{...failed.failureEvidence,platformCode:137014}}:failed):{ok:false}});clock=T;
 const stateFile=join(dir,'dm-autoreply-state.json'),inboxFile=join(dir,'dm-life-inbox.json');
 const person={seen:[SOURCE],history:[],olderContext:[],lastRepliedAt:0,
   seenDispositions:[{id:SOURCE,status:'send-unknown',at:FIN+10,inboundAt:IN}],
   lastInboundOutcome:{status:'send-unknown',inboundAt:IN,at:FIN+10},
   stranger:{status:'uncertain',count:1,reservedAt:ATT,sourceMessageId:SOURCE}};
 if(reservationCrash){person.seenDispositions[0]={id:SOURCE,status:'send-reserved',at:ATT-1,inboundAt:IN};person.lastInboundOutcome={status:'model-reply-selected',inboundAt:IN,at:ATT-1};person.stranger.status='pending'}
 if(multipleUnknown){person.seen.push(PEER+':other');person.seenDispositions.push({id:PEER+':other',status:'send-reserved',at:FIN+11,inboundAt:IN-1})}
 if(independent){
   const oldAt=IN-120000,oldEnd=IN-90000,oldSource=PEER+':older-source';
   clock=oldAt+10000;
   await tx.execute({channel:'dm',eventKey:`dm:${PEER}:${oldSource}:bubble:1`,expectedScope:A},async()=>{clock=oldEnd;return failed});clock=T;
   person.seen.push(oldSource);person.seenDispositions.push({id:oldSource,status:'send-unknown',at:oldEnd+1,inboundAt:oldAt});
   remoteRows=[{key:'older-source',fromMe:false,ts:oldAt/1000,kind:1,text:'older'},...remoteRows];
 }
 const secondUid='654321',secondSource=secondUid+':second-source';
 const secondPerson={seen:[secondSource],history:[],olderContext:[],lastRepliedAt:0,seenDispositions:[{id:secondSource,status:'send-unknown',at:FIN+20,inboundAt:IN-2000}],lastInboundOutcome:{status:'send-unknown',inboundAt:IN-2000,at:FIN+20},stranger:{status:'uncertain',count:1,reservedAt:ATT,sourceMessageId:secondSource}};
 const people=twoContacts?{[PEER]:person,[secondUid]:secondPerson}:{[PEER]:person}
 writeFileSync(stateFile,JSON.stringify({version:1,initialized:true,people,sentAt:[]}));
 writeFileSync(inboxFile,JSON.stringify({version:1,rows:[{uid:PEER,id:SOURCE,sourceAt:IN,at:ATT,status:'send-unknown',retryAt:0,attempts:1}]}));
 const key=({uid,eventBase})=>`dm:${uid}:${eventBase}:bubble:1`;
 const make=()=>createDmAutoReply({dataDir:dir,selfUid:()=>account,now:()=>clock,
   getConfig:()=>({enabled,ownerUid:ME,whitelist:twoContacts?[PEER,secondUid]:[PEER],strangerEnabled:true,p6MaxBubbles:1,whitelistCooldownSeconds:0}),
   fetchIncoming:async({onConversation}={})=>{if(cacheSnapshot||cacheIncompleteSnapshot)onConversation?.(PEER,remoteRows,{complete:cacheSnapshot});return []},
   fetchContactSnapshot:async()=>{reads++;if(assertMarkerBeforeRead){const current=JSON.parse(readFileSync(stateFile,'utf8')).people[PEER].automaticSendCheck;assert.equal(current.status,'attempted');assert.equal(current.sourceMessageId,SOURCE);assert.equal(current.body,undefined);assert.equal(current.platformMessageKey,undefined)}if(fetchFails)throw Error('private platform failure');return remoteRows},
   captureSendReceiptReview:()=>{const captured=revision,scope=A;const current=()=>captured===revision&&account===ME&&scope===A;return {revision:captured,
     inspect:args=>current()?tx.inspectEvent({channel:'dm',eventKey:key(args),expectedScope:scope}):null,
     ...(observeDelivered?{observeDelivered:async row=>{assert.equal(tx.inspectEvent({channel:'dm',eventKey,expectedScope:scope}).state,'reviewed-delivered');return observeDelivered(row)}}:{}),
     ...(automatic?{settleAutomatic:args=>current()?tx.reconcileDmEvent({channel:'dm',eventKey:key(args),expectedScope:scope,expectedFinishedAt:args.expectedFinishedAt,resolution:args.resolution,platformMessageKey:args.platformMessageKey,platformText:args.platformText}):null}:{}),
     settle:args=>current()?tx.reviewEvent({channel:'dm',eventKey:key(args),expectedScope:scope,expectedFinishedAt:args.expectedFinishedAt,resolution:args.resolution,platformMessageKey:args.platformMessageKey,confirmed:args.confirmed}):null}},
   getAutomaticSendCheckReadGate:()=>({allowed:gateAllowed}),
   generateReply:async()=>{models++;return {action:replyAction,messages:['not used']}},send:async({eventId})=>{sends++;sentEvents.push(eventId);return {ok:true}},
   logger:{warn(){},error(){},info(){}}});
 return {dir,stateFile,make,tx,stats:()=>({reads,models,sends}),gate:v=>gateAllowed=v,remote:v=>remoteRows=v,account:v=>account=v,revision:()=>revision++,advance:ms=>clock+=ms,disable:()=>enabled=false,sentEvents};
}
const readPerson=x=>JSON.parse(readFileSync(x.stateFile,'utf8')).people[PEER];

test('明确 POST 失败且快照没有己方气泡：自动只读核实一次，保留主人确认，不自动重发',async t=>{
 const x=await fixture(t);const e=x.make();await e.poll();
 assert.equal(readPerson(x).automaticSendCheck.status,'evidence-not-sent');
 assert.equal(x.stats().reads,1);assert.equal(x.stats().models,0);assert.equal(x.stats().sends,0);
 await e.poll();assert.equal(x.stats().reads,1,'同一来源不能再次自动读取');
 const restarted=x.make();await restarted.poll();assert.equal(x.stats().reads,1,'重启后也不能重复消耗自动核实机会');
 const recent=await e.listRecentConversations();assert.equal(recent.find(row=>row.uid===PEER).automaticSendCheckStatus,'evidence-not-sent');
 x.account('8888888');const switched=await e.listRecentConversations();assert.equal(switched.find(row=>row.uid===PEER).automaticSendCheckStatus,'');
});

test('唯一匹配的己方气泡：自动核实只形成待主人确认的送达证据',async t=>{
 const x=await fixture(t,{withPost:false,remoteRows:[incoming,outgoing]});const e=x.make();await e.poll();
 assert.equal(readPerson(x).automaticSendCheck.status,'evidence-delivered');
 assert.equal(x.stats().reads,1);assert.equal(x.stats().models,0);assert.equal(x.stats().sends,0);
 assert.equal(x.tx.inspect().channels.dm.confirmed,0,'自动核实不结算平台事务');
});

test('无精确平台证据：一次核实后继续冻结',async t=>{
 const x=await fixture(t,{withPost:false});const e=x.make();await e.poll();
 assert.equal(readPerson(x).automaticSendCheck.status,'inconclusive');
 await e.poll();assert.equal(x.stats().reads,1);assert.equal(x.tx.inspect().channels.dm.uncertain,1);
});

test('共享读门禁关闭不消耗核实机会；读取失败至多再试一次',async t=>{
 const x=await fixture(t,{gate:false,fetchFails:true});const e=x.make();await e.poll();
 assert.equal(readPerson(x).automaticSendCheck,undefined);assert.equal(x.stats().reads,0);
 x.gate(true);await e.poll();assert.equal(readPerson(x).automaticSendCheck.status,'read-failed');assert.equal(x.stats().reads,1);
 x.gate(false);await e.poll();assert.equal(x.stats().reads,1);
 x.gate(true);await e.poll();assert.equal(x.stats().reads,2);assert.equal(readPerson(x).automaticSendCheck.attempts,2);
 await x.make().poll();assert.equal(x.stats().reads,2);
});

test('复用本轮同账号完整联系人快照，不额外请求平台',async t=>{
 const x=await fixture(t,{cacheSnapshot:true});const e=x.make();await e.poll();
 assert.equal(readPerson(x).automaticSendCheck.status,'evidence-not-sent');assert.equal(x.stats().reads,0);
});

test('不完整的本轮详情快照不能用于否定发送；改用原定向读取',async t=>{
 const x=await fixture(t,{cacheIncompleteSnapshot:true});const e=x.make();await e.poll();
 assert.equal(readPerson(x).automaticSendCheck.status,'evidence-not-sent');assert.equal(x.stats().reads,1);
});

test('一次普通扫描最多核实一个联系人；后续扫描公平处理下一个未知事务',async t=>{
 const x=await fixture(t,{twoContacts:true});const e=x.make();await e.poll();
 assert.equal(readPerson(x).automaticSendCheck.status,'evidence-not-sent');
 let state=JSON.parse(readFileSync(x.stateFile,'utf8'));assert.equal(state.people['654321'].automaticSendCheck,undefined);assert.equal(x.stats().reads,1);
 await e.poll();state=JSON.parse(readFileSync(x.stateFile,'utf8'));assert.equal(state.people['654321'].automaticSendCheck.status,'inconclusive');assert.equal(x.stats().reads,2);
 await e.poll();assert.equal(x.stats().reads,2);
});

test('一次性尝试标记必须先落盘再发起平台读取',async t=>{
 const x=await fixture(t,{assertMarkerBeforeRead:true});const e=x.make();await e.poll();assert.equal(x.stats().reads,1);
});

test('同一联系人存在多个未知来源时不猜测、不自动核实',async t=>{
 const x=await fixture(t,{multipleUnknown:true});const e=x.make();await e.poll();
 assert.equal(readPerson(x).automaticSendCheck,undefined);assert.equal(x.stats().reads,0);assert.equal(x.tx.inspect().channels.dm.uncertain,1);
});

test('自动核实只按当前账号及原来信时间投影，诊断和管理界面不暴露消息正文',()=>{
 const ui=readSource(new URL('../lib/management-console.js',import.meta.url),'utf8');
 const diagnostics=readSource(new URL('../lib/bili-http-diagnostics.mjs',import.meta.url),'utf8');
 assert.match(ui,/自动核实找到可能对应的原回复，等待主人确认/);
 assert.match(ui,/自动核实取得明确未送达证据，等待主人确认/);
 assert.match(diagnostics,/automatic-send-reconciliation/);
 const html=readSource(new URL('../lib/management-console.html',import.meta.url),'utf8');
 assert.match(html,/未知发送结果会在正常私信扫描中自动只读核实一次/);
 assert.doesNotMatch(ui,/PRIVATE_INCOMING|platform-reply-key/);
});

test('真实事务正文指纹匹配：自动结算原送达，重启不投递第二条',async t=>{
 const x=await fixture(t,{automatic:true,withPost:false,remoteRows:[incoming,outgoing],dmBody:outgoing.text});
 await x.make().poll();
 assert.equal(readPerson(x).automaticSendCheck.status,'auto-delivered');
 assert.equal(readPerson(x).seenDispositions[0].status,'delivered');
 assert.equal(x.tx.inspectEvent({channel:'dm',eventKey,expectedScope:A}).state,'reviewed-delivered');
 assert.ok(!readFileSync(x.stateFile,'utf8').includes(outgoing.text));
 await x.make().poll();assert.deepEqual(x.stats(),{reads:1,models:0,sends:0});
});
test('时间相近但正文不同或旧事务无指纹仍等待人工确认',async t=>{
 for(const dmBody of [undefined,'different text']){
  const x=await fixture(t,{automatic:true,withPost:false,remoteRows:[incoming,outgoing],dmBody});
  await x.make().poll();assert.equal(readPerson(x).automaticSendCheck.status,'evidence-delivered');
  assert.equal(x.tx.inspectEvent({channel:'dm',eventKey,expectedScope:A}).state,'uncertain');
  assert.equal(x.stats().sends,0);
 }
});
test('明确原失败先结算并持久化续办，随后重启由原 Life 重新决定',async t=>{
 const x=await fixture(t,{automatic:true});
 await x.make().poll();
 assert.equal(readPerson(x).automaticSendCheck.status,'auto-not-sent-recovery');
 assert.equal(readPerson(x).automaticRecovery.status,'pending');
 assert.equal(x.tx.inspectEvent({channel:'dm',eventKey,expectedScope:A}).state,'reviewed-not-sent');
 assert.deepEqual(x.stats(),{reads:1,models:0,sends:0});
 x.advance(91_000);await x.make().poll();
 assert.equal(x.stats().models,1);assert.equal(x.stats().sends,1);
 assert.match(x.sentEvents[0],/^review:[a-f0-9]{64}:bubble:1$/);
 await x.make().poll();assert.equal(x.stats().sends,1);
});
test('恢复续办仍由 Life 自主静默，不直接重发',async t=>{
 const x=await fixture(t,{automatic:true,replyAction:'skip'});
 await x.make().poll();x.advance(91_000);await x.make().poll();
 assert.equal(x.stats().models,1);assert.equal(x.stats().sends,0);
 assert.equal(readPerson(x).lastInboundOutcome.status,'model-skip');
 await x.make().poll();assert.equal(x.stats().models,1);
});
test('恢复期间出现新的己方回复则冻结旧续办',async t=>{
 const x=await fixture(t,{automatic:true});
 await x.make().poll();x.remote([incoming,outgoing]);x.advance(91_000);await x.make().poll();
 assert.equal(x.stats().models,0);assert.equal(x.stats().sends,0);
 assert.equal(readPerson(x).automaticRecovery.status,'held');
});
test('同联系人两个独立、无重叠的明确失败原事务使用一次快照分别结算',async t=>{
 const x=await fixture(t,{automatic:true,independent:true});
 await x.make().poll();
 const p=readPerson(x);assert.equal(p.automaticSendChecks.length,2);
 assert.ok(p.seenDispositions.every(d=>d.status==='send-blocked'));
 assert.equal(p.automaticRecovery.sourceMessageId,SOURCE);
 assert.deepEqual(x.stats(),{reads:1,models:0,sends:0});
});

test('进程中断留下 attempted，重启只允许一次读失败后续核实',async t=>{
 const x=await fixture(t,{fetchFails:true});
 const state=JSON.parse(readFileSync(x.stateFile,'utf8'));
 state.people[PEER].automaticSendCheck={accountUid:ME,sourceMessageId:SOURCE,sourceAt:IN,attemptedAt:T,attempts:1,status:'attempted'};
 writeFileSync(x.stateFile,JSON.stringify(state));
 await x.make().poll();assert.equal(readPerson(x).automaticSendCheck.attempts,2);
 assert.equal(readPerson(x).automaticSendCheck.status,'read-failed');
 await x.make().poll();assert.equal(x.stats().reads,1);
});
test('同联系人多笔事务读取失败的重试机会按原来源持久化，不无限读取',async t=>{
 const x=await fixture(t,{automatic:true,independent:true,fetchFails:true});
 await x.make().poll();await x.make().poll();await x.make().poll();
 assert.equal(x.stats().reads,2);
 assert.ok(readPerson(x).automaticSendChecks.every(c=>c.status==='read-failed'&&c.attempts===2));
 assert.equal(x.stats().sends,0);
});
test('明确失败后关闭私信，恢复时不调用模型或发送',async t=>{
 const x=await fixture(t,{automatic:true});
 await x.make().poll();x.disable();x.advance(91_000);await x.make().poll();
 assert.equal(x.stats().models,0);assert.equal(x.stats().sends,0);
});

test('事务账本已确认而入站占位仍未结算：重启修复原来源，不调用模型或发送',async t=>{
 const x=await fixture(t,{automatic:true,reservationCrash:true,confirmedTx:true});
 await x.make().poll();
 assert.equal(readPerson(x).seenDispositions[0].status,'delivered');
 assert.equal(readPerson(x).lastInboundOutcome.status,'delivered');
 assert.deepEqual(x.stats(),{reads:0,models:0,sends:0});
});
test('事务已记录确切失败而入站仍是发送占位：重启修复并回到正常核实',async t=>{
 const x=await fixture(t,{automatic:true,reservationCrash:true});
 await x.make().poll();
 assert.equal(readPerson(x).automaticSendCheck.status,'auto-not-sent-recovery');
 assert.equal(readPerson(x).automaticRecovery.status,'pending');assert.equal(x.stats().sends,0);
});

test('historical platform ban is settled without Life continuation or resend',async t=>{
 const x=await fixture(t,{automatic:true,banFailure:true});
 await x.make().poll();
 assert.equal(readPerson(x).automaticSendCheck.status,'auto-not-sent');
 assert.equal(readPerson(x).automaticRecovery,undefined);
 x.advance(91000);await x.make().poll();
 assert.deepEqual(x.stats(),{reads:1,models:0,sends:0});
});

for(const automatic of [true,false])test('确证送达的原气泡进入经历交接，核实预览和重复启动不重写：'+automatic,async t=>{
 const handoffs=[],x=await fixture(t,{automatic,withPost:false,remoteRows:[incoming,outgoing],dmBody:outgoing.text,observeDelivered:async row=>handoffs.push(row)});
 const engine=x.make();
 if(automatic)await engine.poll()
 else{
  const preview=await engine.inspectContact(PEER);assert.equal(handoffs.length,0)
  assert.equal((await engine.settleContactSend(PEER,preview.manualSendReview.token,preview.manualSendReview.resolution)).ok,true)
 }
 assert.deepEqual(handoffs,[{uid:PEER,receiptId:outgoing.key,text:outgoing.text,at:outgoing.ts*1000}])
 await x.make().poll();assert.equal(handoffs.length,1);assert.equal(x.stats().sends,0);assert.equal(x.stats().models,0)
});
test('核实送达后的经历投影异常不改结算、不重发；无确证送达不提供经历',async t=>{
 let calls=0;
 const x=await fixture(t,{automatic:true,withPost:false,remoteRows:[incoming,outgoing],dmBody:outgoing.text,observeDelivered:async()=>{calls++;throw Error('buffer unavailable')}})
 await x.make().poll();assert.equal(calls,1);assert.equal(readPerson(x).automaticSendCheck.status,'auto-delivered')
 await x.make().poll();assert.equal(calls,1);assert.equal(x.stats().sends,0)
 const y=await fixture(t,{automatic:true,withPost:false,remoteRows:[incoming,outgoing],dmBody:'wrong body',observeDelivered:async()=>assert.fail('ambiguous evidence must not project')})
 await y.make().poll();assert.equal(readPerson(y).automaticSendCheck.status,'evidence-delivered')
});
