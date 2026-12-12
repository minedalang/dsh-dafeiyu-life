import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assessDmContactRecheck} from '../lib/dm-contact-recheck.mjs';
import {createDmAutoReply} from '../lib/dm-autoreply.mjs';
import {currentDmConsent} from '../lib/social-policy-gate.mjs';
import {readFileSync} from 'node:fs';
const T=1900000000000;
const UID='202573574',SELF='7777777',ID=UID+':evt-1';
const remote=()=>[{key:'evt-1',ts:(T-10000)/1000,fromMe:false,kind:1,text:'嗨，你最近怎么样？'}];
const person=()=>({seen:[ID],history:[{role:'user',text:'嗨，你最近怎么样？',at:T-10000}],olderContext:[],lastRepliedAt:T-86400000,
  approval:{status:'approved',reply:{status:'sent'}},stranger:{status:'sent',count:4}});
const config=()=>({enabled:true,whitelist:[UID],p6Enabled:true,p6MaxBubbles:1,whitelistCooldownSeconds:0,maxPerHour:40,maxPerPoll:3});
const classify=(override={})=>assessDmContactRecheck({uid:UID,accountUid:SELF,person:person(),rawMessages:remote(),now:T,...override});
const dirRun=async cb=>{const dir=await mkdtemp(join(tmpdir(),'dm-recheck-'));try{return await cb(dir)}finally{await rm(dir,{force:true,recursive:true})}};
const writeDb=async(dir,p=person())=>writeFile(join(dir,'dm-autoreply-state.json'),JSON.stringify({version:1,initialized:true,people:{[UID]:p},sentAt:[]}), 'utf8');
const engine=(dir,extras={})=>createDmAutoReply({dataDir:dir,selfUid:SELF,now:()=>T,getConfig:config,
  fetchIncoming:async()=>[],fetchContactSnapshot:async()=>remote(),
  generateReply:async()=>({action:'reply',messages:['你好呀，刚看到消息。']}),
  send:async()=>({ok:true,receiptId:'receipt-1'}),logger:{warn(){},error(){}},...extras});

test('平台未读不等于未处理；人工复核无固定年龄限制，同账号同人及真实回执仍有效',()=>{
 assert.equal(classify().state,'eligible');
 assert.equal(classify().alreadySeen,true);
 assert.equal(classify({rawMessages:[...remote(),{key:'self',ts:T/1000,fromMe:true,kind:1,text:'已经回复'}]}).state,'platform-replied');
 assert.equal(classify({person:{...person(),lastRepliedAt:T}}).state,'local-replied');
 assert.equal(classify({person:{...person(),lastInboundOutcome:{inboundAt:T-10000,status:'send-unknown'}}}).state,'outcome-unknown');
 assert.equal(classify({person:{...person(),manualRecheck:{accountUid:SELF,sourceMessageId:ID,status:'model-skip'}}}).state,'already-reviewed');
 assert.equal(classify({person:{...person(),dmContactBoundaries:{[SELF]:{status:'stop'}}}}).state,'opted-out');
 const old=[{...remote()[0],ts:(T-73*3600000)/1000}];
 assert.equal(classify({rawMessages:old,person:{...person(),lastRepliedAt:0}}).state,'eligible');
 assert.equal(classify({rawMessages:old}).state,'local-replied');
 assert.equal(classify({rawMessages:old,person:{...person(),lastRepliedAt:0,seenDispositions:[{id:ID,status:'send-unknown'}]}}).state,'outcome-unknown');
 assert.equal(classify({rawMessages:old,person:{...person(),lastRepliedAt:0,seenDispositions:[{id:ID,status:'delivered'}]}}).state,'local-replied');
 assert.equal(classify({permissionAllowed:false}).state,'permission-denied');
 assert.equal(classify({rawMessages:[...remote(),{key:'evt-2',ts:T/1000,fromMe:false,kind:9,text:'[非文字消息]'}]}).state,'unsupported-latest');
 assert.equal(classify({accountUid:UID}).state,'invalid');
 assert.equal(classify({rawMessages:[{...remote()[0],kind:2,text:'[收到图片]'}]}).state,'unsupported-latest');
});

test('只读检查不改变 seen/history，不调用模型或外发，也不推进普通游标',()=>dirRun(async dir=>{
 await writeDb(dir);let generated=0,sent=0,scanned=0;
 const inst=engine(dir,{generateReply:async()=>{generated++;return {action:'skip'}},send:async()=>{sent++},onScanSettled:()=>scanned++});
 const before=await readFile(join(dir,'dm-autoreply-state.json'),'utf8');
 const v=await inst.inspectContact(UID);
 assert.equal(v.state,'eligible');assert.match(v.token,/^[a-f0-9]{64}$/);assert.ok(!JSON.stringify(v).includes('你最近怎么样'));
 assert.equal(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'),before);
 assert.equal(generated,0);assert.equal(sent,0);assert.equal(scanned,0);
}));

test('已 seen 且未回复可由主人确认后交给模型一次；平台确认后不重发',()=>dirRun(async dir=>{
 await writeDb(dir);let sent=0,generated=0,scanned=0;
 const inst=engine(dir,{generateReply:async()=>{generated++;return {action:'reply',messages:['你好呀，刚看到消息。']}},
   send:async()=>{sent++;return {ok:true,receiptId:'receipt-'+sent}},onScanSettled:()=>scanned++});
 const preview=await inst.inspectContact(UID);
 const bad=await inst.poll({manualUid:UID,manualToken:'0'.repeat(64)});
 assert.equal(bad.state,'preview-stale');assert.equal(sent,0);
 const outcome=await inst.poll({manualUid:UID,manualToken:preview.token});
 assert.equal(outcome.sent,1);assert.equal(outcome.manualStatus,'delivered');assert.equal(generated,1);
 assert.equal(scanned,0,'不能提交普通后台私信的会话游标');
 const after=JSON.parse(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'));
 assert.equal(after.people[UID].history.filter(x=>x.role==='user').length,1,'旧入站正文不可重复写历史');
 assert.equal(after.people[UID].manualRecheck.status,'delivered');
 assert.equal((await inst.inspectContact(UID)).state,'local-replied');
 assert.equal((await inst.poll({manualUid:UID,manualToken:preview.token})).state,'local-replied');
 assert.equal(sent,1);
}));

test('模型思考时若有人已通过平台回复，则发信前二次核验阻止重复',()=>dirRun(async dir=>{
 await writeDb(dir);let remoteNow=remote(),sent=0;
 const inst=engine(dir,{fetchContactSnapshot:async()=>remoteNow,
   generateReply:async()=>{remoteNow=[...remote(),{key:'response',ts:T/1000,fromMe:true,kind:1,text:'刚才已经回过'}];
     return {action:'reply',messages:['你好呀']}},
   send:async()=>{sent++;return {ok:true,receiptId:'should-not-send'}}});
 const preview=await inst.inspectContact(UID);
 const result=await inst.poll({manualUid:UID,manualToken:preview.token});
 assert.equal(result.sent,0);assert.equal(sent,0);
 assert.equal(result.manualStatus,'send-blocked');
 const after=JSON.parse(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'));
 assert.ok(after.people[UID].seen.includes(ID),'failed manual preflight must not erase old seen marker');
}));

test('模型思考期间发生账号切换时不发送',()=>dirRun(async dir=>{
 await writeDb(dir);let account=SELF,sent=0;
 const inst=engine(dir,{selfUid:()=>account,generateReply:async()=>{account='99999';
   return {action:'reply',messages:['刚看到啦']};},send:async()=>{sent++;return {ok:true,receiptId:'invalid'}}});
 const preview=await inst.inspectContact(UID);
 const res=await inst.poll({manualUid:UID,manualToken:preview.token});
 assert.equal(res.sent,0);assert.equal(sent,0);assert.equal(res.manualStatus,'send-blocked');
}));

test('模型主动沉默保持原决定且相同消息不允许重复请求',()=>dirRun(async dir=>{
 await writeDb(dir);let called=0;
 const inst=engine(dir,{generateReply:async()=>{called++;return {action:'skip'}},send:async()=>{throw Error('must not send')}});
 const p=await inst.inspectContact(UID);
 const outcome=await inst.poll({manualUid:UID,manualToken:p.token});
 assert.equal(outcome.sent,0);assert.equal(outcome.manualStatus,'model-skip');
 assert.equal((await inst.inspectContact(UID)).state,'already-reviewed');assert.equal(called,1);
}));

test('账号切换或平台限流读取错误绝不能产生手动发信',()=>dirRun(async dir=>{
 await writeDb(dir);let account=SELF,sent=0;
 const changed=engine(dir,{selfUid:()=>account,fetchContactSnapshot:async()=>{account='8888888';return remote()},send:async()=>{sent++}});
 assert.equal((await changed.inspectContact(UID)).state,'account-changed');
 account=SELF;
 const throttled=engine(dir,{fetchContactSnapshot:async()=>{throw Error('HTTP 200 code=-509')},send:async()=>{sent++}});
 await assert.rejects(throttled.inspectContact(UID),/-509/);
 assert.equal(sent,0);
}));

test('自由交流使用同一发送许可复核；未授权和旧严格模式仍禁止陌生人补发',()=>dirRun(async dir=>{
 const p=person();delete p.approval;await writeDb(dir,p);
 const inst=engine(dir,{getConfig:()=>({...config(),whitelist:[],strangerEnabled:true})});
 const free=await inst.inspectContact(UID);assert.equal(free.state,'eligible');assert.match(free.token,/^[a-f0-9]{64}$/);
 const unauthorized=engine(dir,{getConfig:()=>({...config(),whitelist:[],strangerEnabled:false})});
 assert.equal((await unauthorized.inspectContact(UID)).state,'permission-denied');
 const legacy=engine(dir,{getConfig:()=>({...config(),whitelist:[],strangerEnabled:true,legacyStrangerOnce:true,strangerMaxReplies:20})});
 assert.equal((await legacy.inspectContact(UID)).state,'manual-review-restricted');
 const strict=engine(dir,{getConfig:()=>({...config(),whitelist:[],strangerEnabled:true,approvalEnabled:true,strangerMaxReplies:20})});
 assert.equal((await strict.inspectContact(UID)).state,'permission-denied');
 const owner=engine(dir,{getConfig:()=>({...config(),ownerUid:UID,whitelist:[UID]})});
 const preview=await owner.inspectContact(UID);
 assert.equal(preview.state,'eligible');assert.match(preview.token,/^[a-f0-9]{64}$/);
 const after=JSON.parse(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'));
 assert.equal(after.people[UID].manualRecheck,undefined,'预览不能提前生成发送占位');
}));

test('已退役审批不产生新申请、不恢复旧承诺；自由交流仅使用当前许可',()=>dirRun(async dir=>{
 const p=person();p.approval={status:'pending',requestedAt:T-100000};await writeDb(dir,p);
 const current={dmStrangerAutonomyEnabled:true,dmApprovalEnabled:false};
 assert.equal(currentDmConsent(current).strangerEnabled,true);
 assert.equal(currentDmConsent({...current,dmApprovalEnabled:true}).strangerEnabled,false);
 assert.equal(currentDmConsent({dmStrangerOnce:true}).legacyStrangerOnce,true);
 let decisions=0,sends=0;const inst=engine(dir,{getConfig:()=>({...config(),whitelist:[],...currentDmConsent(current)}),
   generateReply:async req=>{decisions++;assert.equal(req.canSkip,true);assert.notEqual(req.mode,'approval-resume');return {action:'skip'}},send:async()=>{sends++}});
 const v=await inst.inspectContact(UID);assert.equal(v.state,'eligible');assert.equal((await inst.poll({manualUid:UID,manualToken:v.token})).manualStatus,'model-skip');
 assert.equal(decisions,1);assert.equal(sends,0);
 const q=person();q.approval={status:'approved',reply:{status:'queued',text:'旧承诺',sourceMessageId:ID}};await writeDb(dir,q);
 const live=engine(dir,{getConfig:()=>({...config(),whitelist:[],...currentDmConsent(current)}),generateReply:async()=>{throw Error('old promise must not run')},send:async()=>{sends++}});
 assert.equal((await live.poll()).sent,0);assert.equal(sends,0);assert.equal((await live.inspectContact(UID)).state,'eligible');
 const stored=JSON.parse(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'));assert.equal(stored.people[UID].approval.reply.status,'queued');
 const pending={...person(),approval:{status:'pending',requestedAt:T-100000}};await writeDb(dir,pending);
 const fresh={senderUid:UID,messageId:UID+':fresh',timestampMs:T-1000,incoming:true,text:'白饭🍚'};
 const normal=engine(dir,{getConfig:()=>({...config(),whitelist:[],...currentDmConsent(current)}),fetchIncoming:async()=>[fresh],
   generateReply:async req=>{decisions++;assert.equal(req.canSkip,true);assert.notEqual(req.mode,'approval-resume');return {action:'skip'}},send:async()=>{sends++}});
 await normal.poll();assert.equal(decisions,2);assert.equal(sends,0);
 const after=JSON.parse(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'));assert.equal(after.people[UID].approval.requestedAt,pending.approval.requestedAt);assert.ok(after.people[UID].seen.includes(fresh.messageId));
 const legacyUid='456789';const legacyIncoming={...fresh,senderUid:legacyUid,messageId:legacyUid+':fresh'};
 const legacy=engine(dir,{getConfig:()=>({...config(),whitelist:[],...currentDmConsent({...current,dmApprovalEnabled:true})}),fetchIncoming:async()=>[legacyIncoming],
   generateReply:async()=>{throw Error('legacy settings must not expand consent')},send:async()=>{sends++}});
 await legacy.poll();const old=JSON.parse(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'));assert.equal(old.people[legacyUid].approval,undefined);assert.equal(old.people[legacyUid].seenDispositions[0].status,'permission-denied');assert.equal(sends,0);
 q.approval.reply.status='uncertain';await writeDb(dir,q);assert.equal((await live.inspectContact(UID)).state,'outcome-unknown');
}));

test('统一 Life 的主人手动复核仍须两次核验，不自动发送，成功后原回执阻止重复',()=>dirRun(async dir=>{
 const p=person();delete p.approval;await writeDb(dir,p);
 let sends=0,decisions=0;
 const owner=engine(dir,{getConfig:()=>({...config(),ownerUid:UID,whitelist:[UID]}),
   generateReply:async()=>{decisions++;return {action:'reply',messages:['看到啦']};},
   send:async()=>{sends++;return {ok:true,receiptId:'owner-reviewed-'+sends}}});
 const preview=await owner.inspectContact(UID);
 assert.equal(preview.state,'eligible');assert.equal(sends,0);assert.equal(decisions,0);
 const result=await owner.poll({manualUid:UID,manualToken:preview.token});
 assert.equal(result.manualStatus,'delivered');assert.equal(sends,1);assert.equal(decisions,1);
 assert.equal((await owner.inspectContact(UID)).state,'local-replied');
 assert.equal((await owner.poll({manualUid:UID,manualToken:preview.token})).state,'local-replied');
 assert.equal(sends,1,'不能因第二次点击而重复发送');
}));

test('用户界面需有逐联系人按钮、二次确认、服务端单人限流/同源保护',()=>{
 const root=new URL('../',import.meta.url);
 const ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');
 const server=readFileSync(new URL('../index.js',import.meta.url),'utf8');
 assert.match(ui,/检查遗漏私信/);assert.match(ui,/dm-contact-check/);assert.match(ui,/dm-contact-reconsider/);
 assert.match(ui,/confirmAction\(/);assert.match(server,/fetchDmContactSnapshot\(uid\)/);
 assert.match(server,/readDmDetail\(cred,target,50\)/);
 assert.match(server,/readBudget:biliReadBudget/);
 assert.match(server,/accountBinding\.enterPlatformOperation\(\)/);
});

test('manual recheck accepts verified Bilibili dynamic share-card kinds',()=>{
 const dynamic={...remote()[0],kind:7,text:'[分享动态] 今天做的饭 https://t.bilibili.com/1234567890123456'}
 assert.equal(classify({rawMessages:[dynamic]}).state,'eligible')
 const webpage={...remote()[0],kind:13,text:'[网页卡片] 好友动态 https://t.bilibili.com/1234567890123456'}
 assert.equal(classify({rawMessages:[webpage]}).state,'eligible')
})


test('已获复核范围的联系人仍须重查实际授权、真实回执与一次性确认；不自动重放',()=>dirRun(async dir=>{
 const p=person();delete p.approval;p.seenDispositions=[{id:ID,status:'permission-denied',at:T-10000,inboundAt:T-10000}];await writeDb(dir,p);
 let allowed=true,sends=0,models=0;
 const inst=engine(dir,{getConfig:()=>({...config(),whitelist:[UID],strangerEnabled:true}),canSendDm:()=>({allowed,reason:allowed?'trusted-dm':'stranger-dm-not-authorized'}),
   generateReply:async()=>{models++;return {action:'reply',messages:['看到啦']}},send:async()=>{sends++;return {ok:true,receiptId:'free-reviewed'}}});
 const preview=await inst.inspectContact(UID);assert.equal(preview.state,'eligible');assert.equal(preview.seenDisposition,'permission-denied');
 allowed=false;const denied=await inst.poll({manualUid:UID,manualToken:preview.token});assert.equal(denied.state,'permission-denied');assert.equal(models,0);assert.equal(sends,0);
 assert.equal((await inst.inspectContact(UID)).permissionReason,'stranger-dm-not-authorized');
 allowed=true;const valid=await inst.inspectContact(UID);assert.equal((await inst.poll({manualUid:UID,manualToken:valid.token})).sent,1);
 assert.equal(sends,1);assert.equal(models,1);assert.equal((await inst.inspectContact(UID)).state,'local-replied');
}));

test('未确认发送占位或续办账本未知结果，复核绝不提供重发入口',()=>dirRun(async dir=>{
 const p=person();delete p.approval;p.seenDispositions=[{id:ID,status:'send-reserved',at:T-10000,inboundAt:T-10000}];await writeDb(dir,p);
 const e=engine(dir,{getConfig:()=>({...config(),whitelist:[UID],strangerEnabled:true})});assert.equal((await e.inspectContact(UID)).state,'outcome-unknown');
 delete p.seenDispositions;await writeDb(dir,p);
 await writeFile(join(dir,'dm-life-inbox.json'),JSON.stringify({version:1,rows:[{uid:UID,id:ID,sourceAt:T-10000,at:T-10000,status:'send-unknown',retryAt:0,attempts:1}]}));
 const legacy=engine(dir,{getConfig:()=>({...config(),whitelist:[UID],strangerEnabled:true})});assert.equal((await legacy.inspectContact(UID)).state,'outcome-unknown');
}));

test('首次历史基线和授权拒绝具有独立防重原因，不虚构模型选择或发送回执',()=>dirRun(async dir=>{
 const old={senderUid:UID,messageId:ID,timestampMs:T-10000,incoming:true,text:'PRIVATE BASELINE'};
 const next={...old,messageId:UID+':new',timestampMs:T-5000,text:'PRIVATE DENIED'};
 let rows=[old],allowed=false,models=0,sends=0;const logs=[];
 const inst=engine(dir,{fetchIncoming:async()=>rows,getConfig:()=>({...config(),strangerEnabled:allowed}),
   canSendDm:()=>({allowed,reason:allowed?'stranger-autonomy-consented':'stranger-dm-not-authorized'}),
   generateReply:async()=>{models++;return {action:'skip'}},send:async()=>{sends++},logger:{warn(){},error(){},info(s){logs.push(s)}}});
 await inst.poll();rows=[old,next];await inst.poll();allowed=true;await inst.poll();
 assert.equal(models,0);assert.equal(sends,0);
 const db=JSON.parse(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'));
 assert.deepEqual(db.people[UID].seenDispositions.map(x=>x.status),['history-baseline','permission-denied']);
 assert.equal(db.people[UID].seenDispositions[1].policyReason,'stranger-dm-not-authorized');
 assert.equal(db.people[UID].lastInboundOutcome.status,'permission-denied');
 assert.doesNotMatch(JSON.stringify(db.people[UID].seenDispositions),/PRIVATE/);
 assert.match(logs.at(-1),/"history-baseline":1/);assert.match(logs.at(-1),/"permission-denied":1/);assert.doesNotMatch(logs.at(-1),/PRIVATE|202573574/);
}));


test('手动复核发送前权限变化，保留原历史防重原因且不自动重放',()=>dirRun(async dir=>{
 const p=person();p.seenDispositions=[{id:ID,status:'history-baseline',at:T-10000,inboundAt:T-10000}];await writeDb(dir,p);
 let allowed=true,models=0,sent=0;
 const inst=engine(dir,{canSendDm:()=>({allowed,reason:allowed?'approved':'interaction-replies-paused'}),
   generateReply:async()=>{models++;allowed=false;return {action:'reply',messages:['看到啦']}},send:async()=>{sent++;return {ok:true,receiptId:'invalid'}}});
 const preview=await inst.inspectContact(UID);assert.equal(preview.state,'eligible');
 const res=await inst.poll({manualUid:UID,manualToken:preview.token});assert.equal(res.sent,0);assert.equal(res.manualStatus,'send-blocked');
 const after=JSON.parse(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'));
 assert.deepEqual(after.people[UID].seen,[ID]);assert.deepEqual(after.people[UID].seenDispositions,p.seenDispositions);
 assert.equal(models,1);assert.equal(sent,0);
}));

test('手动复核选择沉默仅有两次业务读取，没有发送前或送达后探测',()=>dirRun(async dir=>{
 const {currentReadReason}=await import('../lib/bili-http-diagnostics.mjs');await writeDb(dir);const reasons=[];let sent=0,generated=0;
 const inst=engine(dir,{fetchContactSnapshot:async()=>{reasons.push(currentReadReason());return remote()},fetchIncoming:async()=>{reasons.push(currentReadReason());return []},generateReply:async()=>{generated++;return {action:'skip'}},send:async()=>{sent++;throw Error('must not send')}});
 const preview=await inst.inspectContact(UID);const result=await inst.poll({manualUid:UID,manualToken:preview.token});assert.equal(result.manualStatus,'model-skip');assert.equal(sent,0);assert.equal(generated,1);assert.deepEqual(reasons,['manual-contact-check','manual-reconsider']);
}));

 test('超过72小时的遗漏来信仅在当前平台快照存在且双确认后进入原 Life；未知发送仍冻结',()=>dirRun(async dir=>{
 const p=person();p.lastRepliedAt=0;delete p.approval;delete p.stranger;await writeDb(dir,p);
 const old=[{...remote()[0],ts:(T-10*86400000)/1000}];let decisions=0,sends=0,reads=0;
 const inst=engine(dir,{fetchContactSnapshot:async()=>{reads++;return old},generateReply:async()=>{decisions++;return {action:'reply',messages:['刚看到你的消息']}},send:async()=>{sends++;return {ok:true,receiptId:'old-verified'}}});
 const preview=await inst.inspectContact(UID);assert.equal(preview.state,'eligible');assert.equal(sends,0);assert.equal(decisions,0);
 assert.equal((await inst.poll({manualUid:UID,manualToken:preview.token})).manualStatus,'delivered');assert.equal(sends,1);assert.equal(decisions,1);assert.ok(reads>=3);
 assert.equal((await inst.inspectContact(UID)).state,'local-replied');
 await writeDb(dir,{...p,seenDispositions:[{id:ID,status:'send-unknown'}]});const frozen=engine(dir,{fetchContactSnapshot:async()=>old,send:async()=>{sends++}});const uncertain=await frozen.inspectContact(UID);assert.equal(uncertain.state,'outcome-unknown');assert.ok(!uncertain.token);assert.equal(sends,1);
 }));

test('人工复核未知发送精确读取原事务 POST 证据，不暴露来源或重发',()=>dirRun(async dir=>{
 const {createSocialSendTransaction}=await import('../lib/social-send-transaction.mjs');const scope='a'.repeat(16);let current=scope,generated=0,sent=0;
 const tx=createSocialSendTransaction({dataDir:dir,getAccountTag:()=>current,now:()=>T-1000});
 const eventKey=`dm:${UID}:${ID}:bubble:1`;
 await tx.execute({channel:'dm',eventKey},async()=>({ok:false,failureEvidence:{source:'dm-post',platformCode:137014,messagePresent:true}}));
 const p={...person(),lastRepliedAt:0,stranger:{status:'uncertain',count:1,sourceMessageId:ID},seenDispositions:[{id:ID,status:'send-unknown'}],lastInboundOutcome:{status:'send-unknown',at:T,inboundAt:T-10000}};
 await writeDb(dir,p);const before=await readFile(join(dir,'dm-autoreply-state.json'),'utf8');
 const inst=engine(dir,{captureSendReceiptInspection:()=>({uid,sourceMessageId})=>tx.inspectEvent({channel:'dm',eventKey:`dm:${uid}:${sourceMessageId}:bubble:1`,expectedScope:scope}),generateReply:async()=>{generated++},send:async()=>{sent++}});
 const checked=await inst.inspectContact(UID);assert.equal(checked.state,'outcome-unknown');assert.deepEqual(checked.sendEvidence,{state:'uncertain',postCode:137014,at:T-1000});assert.equal(checked.token,undefined);assert.equal(checked.sourceMessageId,undefined);assert.doesNotMatch(JSON.stringify(checked),/evt-1|最近怎么样/);
 assert.equal((await inst.listRecentConversations())[0].strangerRepliesUsed,1);assert.equal((await inst.listRecentConversations())[0].lastRepliedAt,0);
 current='b'.repeat(16);assert.equal((await inst.inspectContact(UID)).sendEvidence,undefined);
 current=scope;assert.equal(tx.inspectEvent({channel:'dm',eventKey:eventKey+'-wrong'}),null);assert.equal((await tx.execute({channel:'dm',eventKey},async()=>{sent++})).no_retry,true);
 assert.equal(await readFile(join(dir,'dm-autoreply-state.json'),'utf8'),before);assert.equal(generated,0);assert.equal(sent,0);
}));
