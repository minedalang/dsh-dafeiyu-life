import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,renameSync,mkdirSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDmAutoReply} from '../lib/dm-autoreply.mjs';
import {createSocialSendTransaction} from '../lib/social-send-transaction.mjs';
import {systemHealthSnapshot} from '../lib/system-health-projection.mjs';
const A='a'.repeat(16),B='b'.repeat(16),ME='7777777',PEER='123456',SOURCE=PEER+':source-123';
const T=Date.UTC(2026,11,12,10),IN=T-7*86400000,ATT=T-2*86400000,FIN=ATT+19500;
const first={key:'source-123',fromMe:false,ts:IN/1000,kind:1,text:'PRIVATE_INCOMING'};
const key=`dm:${PEER}:${SOURCE}:bubble:1`;
const fail={ok:false,failureEvidence:{source:'dm-post',platformCode:137014,messagePresent:true},failureDiagnostic:{failure_stage:'send-exception',platform_code:137014,error_type:'ResponseCodeException'}};
const outgoing={key:'platform-reply-secret',fromMe:true,ts:(ATT+1000)/1000,kind:1,text:'PRIVATE_OUTGOING'};
async function fixture(t,{withPost=true,sendAck={ok:true,receiptId:'NEW-RECEIPT'},outgoingRows=[],stranger=true}={}){
 const dir=mkdtempSync(join(tmpdir(),'dsh-dm-manual-settlement-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let clock=ATT,scope=A,revision=1,rows=[first,...outgoingRows],consent=true,model=0,network=0,readCount=0,afterSettle=null;
 const makeTx=()=>createSocialSendTransaction({dataDir:dir,getAccountTag:()=>scope,now:()=>clock});
 const tx=makeTx();
 await tx.execute({channel:'dm',eventKey:key,expectedScope:A},async()=>{clock=FIN;return withPost?fail:{ok:false}});
 clock=T;
 const stateFile=join(dir,'dm-autoreply-state.json'),inboxFile=join(dir,'dm-life-inbox.json');
 const writePerson=p=>writeFileSync(stateFile,JSON.stringify({version:1,initialized:true,people:{[PEER]:p},sentAt:[]}));
 const readPerson=()=>JSON.parse(readFileSync(stateFile,'utf8')).people[PEER];
 writePerson({seen:[SOURCE],history:[],olderContext:[],lastRepliedAt:0,seenDispositions:[{id:SOURCE,status:'send-unknown',at:FIN+10,inboundAt:IN}],lastInboundOutcome:{status:'send-unknown',inboundAt:IN,at:FIN+10},...(stranger?{stranger:{status:'uncertain',count:1,reservedAt:ATT,sourceMessageId:SOURCE}}:{})});
 writeFileSync(inboxFile,JSON.stringify({version:1,rows:[{uid:PEER,id:SOURCE,sourceAt:IN,at:ATT,status:'send-unknown',retryAt:0,attempts:1}]}));
 const eventKey=({uid,eventBase})=>`dm:${uid}:${eventBase}:bubble:1`;
 const make=()=>createDmAutoReply({dataDir:dir,selfUid:ME,now:()=>clock,getConfig:()=>({enabled:true,strangerEnabled:consent,whitelist:stranger?[]:[PEER],p6MaxBubbles:1,whitelistCooldownSeconds:0}),fetchIncoming:async()=>[ {senderUid:PEER,messageId:SOURCE,timestampMs:IN,text:first.text,incoming:true}],fetchContactSnapshot:async()=>{readCount++;return rows},
   captureSendReceiptInspection:()=>({uid,sourceMessageId})=>tx.inspectEvent({channel:'dm',eventKey:eventKey({uid,eventBase:sourceMessageId}),expectedScope:A}),
   captureSendReceiptReview:()=>{const g=revision,s=scope;const current=()=>g===revision&&s===scope&&scope===A;return {revision:g,inspect:args=>current()?tx.inspectEvent({channel:'dm',eventKey:eventKey(args),expectedScope:s}):null,settle:args=>{if(!current())return null;const result=tx.reviewEvent({channel:'dm',eventKey:eventKey(args),expectedScope:s,expectedFinishedAt:args.expectedFinishedAt,resolution:args.resolution,platformMessageKey:args.platformMessageKey,confirmed:args.confirmed});afterSettle?.(result);return result}}},
   generateReply:async()=>{model++;return {action:'reply',messages:['new autonomous answer']}},send:async({uid,eventId})=>tx.execute({channel:'dm',eventKey:`dm:${uid}:${eventId}`,expectedScope:A},async()=>{network++;return sendAck}),logger:{warn(){},error(){},info(){}}});
 const check=async inst=>inst.inspectContact(PEER);
 const confirm=async(inst,preview)=>inst.settleContactSend(PEER,preview.manualSendReview.token,preview.manualSendReview.resolution);
 return {dir,tx,make,check,confirm,readPerson,writePerson,stateFile,inboxFile,stats:()=>({model,network,readCount}),rows:v=>rows=v,scope:v=>scope=v,rev:()=>revision++,consent:v=>consent=v,afterSettle:v=>afterSettle=v};
}
test('旧 POST 失败精确核实仅结算原事务；重启后需单独确认原 Life 重新考虑，不自动发送',async t=>{
 const x=await fixture(t);let e=x.make();const preview=await x.check(e);
 assert.equal(preview.state,'outcome-unknown');assert.equal(preview.manualSendReview.resolution,'reviewed-not-sent');assert.equal(preview.token,undefined);assert.doesNotMatch(JSON.stringify(preview),/PRIVATE_|source-123/);
 const before=x.readPerson();assert.deepEqual((await e.settleContactSend(PEER,'0'.repeat(64),'reviewed-not-sent')).ok,false);assert.deepEqual(x.readPerson(),before);
 assert.equal((await x.confirm(e,preview)).state,'reviewed-not-sent');assert.equal(x.stats().network,0);assert.equal(x.stats().model,0);
 assert.equal(x.tx.inspectEvent({channel:'dm',eventKey:key}).state,'reviewed-not-sent');assert.equal(x.tx.inspect().channels.dm.uncertain,0);assert.equal(x.tx.inspect().channels.dm.reviewedNotSent,1);
 const p=x.readPerson();assert.deepEqual(p.seen,[SOURCE]);assert.equal(p.stranger.count,1);assert.equal(p.stranger.status,'reviewed-not-sent');assert.equal(p.lastRepliedAt,0);assert.equal(p.lastInboundOutcome.reason,'operator-reviewed-not-sent');assert.equal(JSON.parse(readFileSync(x.inboxFile)).rows.length,0);
 assert.equal((await x.tx.execute({channel:'dm',eventKey:key},async()=>{assert.fail('old reservation released')})).no_retry,true);
 e=x.make();await e.poll();assert.equal(x.stats().model,0);assert.equal(x.stats().network,0);
 assert.equal((await x.confirm(e,preview)).ok,false,'stale review cannot be repeated');
 const next=await x.check(e);assert.equal(next.state,'eligible');assert.equal(next.manualSendReview,undefined);
 const result=await e.poll({manualUid:PEER,manualToken:next.token});assert.equal(result.manualStatus,'delivered');assert.equal(x.stats().model,1);assert.equal(x.stats().network,1);assert.equal(x.tx.inspect().channels.dm.confirmed,1);
 assert.equal((await x.check(e)).state,'local-replied');await e.poll({manualUid:PEER,manualToken:next.token});assert.equal(x.stats().network,1);
 assert.equal(systemHealthSnapshot({send:x.tx.inspect()}).issues.some(i=>i.id==='send'),false);
});
test('已在平台核实对应原回复：只人工结算、没有虚构 SDK 回执或重复发送',async t=>{
 const x=await fixture(t,{withPost:false,outgoingRows:[outgoing],stranger:false});const e=x.make();const preview=await x.check(e);
 assert.equal(preview.state,'platform-replied');assert.equal(preview.manualSendReview.resolution,'reviewed-delivered');assert.doesNotMatch(JSON.stringify(preview),/platform-reply-secret|PRIVATE_OUTGOING/);
 assert.equal((await x.confirm(e,preview)).state,'reviewed-delivered');const p=x.readPerson();assert.equal(p.lastRepliedAt,ATT+1000);assert.equal(p.lastInboundOutcome.reason,'operator-reviewed-delivery');assert.equal(p.lastInboundOutcome.status,'delivered');
 assert.equal(x.tx.inspect().channels.dm.confirmed,0);assert.equal(x.tx.inspect().channels.dm.reviewedDelivered,1);assert.equal(x.tx.inspect().channels.dm.uncertain,0);
 assert.equal(x.stats().model,0);assert.equal(x.stats().network,0);assert.equal((await x.check(x.make())).state,'platform-replied');
 const scopeDir=join(x.dir,'social-send-transactions',readdirSync(join(x.dir,'social-send-transactions'))[0],'dm');const raw=readFileSync(join(scopeDir,readdirSync(scopeDir)[0],'state.json'),'utf8');assert.doesNotMatch(raw,/platform-reply-secret|PRIVATE_|source-123|receiptHash/);
});
test('证据不足、更新回复、多个未知来源不允许人工释放',async t=>{
 const x=await fixture(t,{withPost:false});const e=x.make();assert.equal((await x.check(e)).manualSendReview,undefined);
 x.rows([first,{...outgoing,ts:T/1000}]);assert.equal((await x.check(e)).manualSendReview,undefined,'后续手工回复不冒充原事务');
 x.rows([first,outgoing,{...outgoing,key:'another'}]);assert.equal((await x.check(e)).manualSendReview,undefined,'歧义证据保持冻结');
 x.rows([first,outgoing]);const p=x.readPerson();p.seen.push('another-source');p.seenDispositions.push({id:'another-source',status:'send-unknown'});x.writePerson(p);assert.equal((await x.check(e)).manualSendReview,undefined);
 assert.equal(x.tx.inspect().channels.dm.uncertain,1);assert.equal(x.stats().network,0);
});
test('确认前新来信或账号换代令凭据失效；原失败仍冻结，撤权后不能重新考虑',async t=>{
 const x=await fixture(t);const e=x.make();const a=await x.check(e);x.rows([first,{...first,key:'new-source',ts:(T-1000)/1000}]);assert.equal((await x.confirm(e,a)).ok,false);
 x.rows([first]);const b=await x.check(e);x.rev();assert.equal((await x.confirm(e,b)).ok,false);const c=await x.check(e);x.scope(B);assert.equal((await x.confirm(e,c)).ok,false);x.scope(A);x.rev();assert.equal(x.tx.inspect().channels.dm.uncertain,1);
 const d=await x.check(e);x.consent(false);assert.equal((await x.confirm(e,d)).state,'reviewed-not-sent','结算历史回执不是新的外发授权');assert.equal((await x.check(e)).state,'permission-denied');assert.equal(x.stats().network,0);
});
test('原事务已核实但私信账本提交失败，重启后仅幂等补结算',async t=>{
 const x=await fixture(t);let e=x.make();const a=await x.check(e),bak=x.stateFile+'.bak';
 x.afterSettle(result=>{if(result.ok){renameSync(x.stateFile,bak);mkdirSync(x.stateFile);}});
 await assert.rejects(x.confirm(e,a));rmSync(x.stateFile,{recursive:true});renameSync(bak,x.stateFile);x.afterSettle(null);
 assert.equal(x.readPerson().lastInboundOutcome.status,'send-unknown');assert.equal(x.tx.inspect().channels.dm.reviewedNotSent,1);
 e=x.make();const pending=await x.check(e);assert.equal(pending.manualSendReview.resolution,'reviewed-not-sent');assert.equal((await x.confirm(e,pending)).state,'reviewed-not-sent');
 assert.equal(x.tx.inspect().channels.dm.reviewedNotSent,1);assert.equal(x.stats().network,0);assert.equal(x.stats().model,0);
});
test('再次自主发送未知时，精确定位新事务而非旧 137014，并仍禁止自动重播',async t=>{
 const x=await fixture(t,{sendAck:{ok:false,failureEvidence:{source:'dm-post',platformCode:1234}}});let e=x.make();await x.confirm(e,await x.check(e));const a=await x.check(e);assert.equal((await e.poll({manualUid:PEER,manualToken:a.token})).manualStatus,'send-unknown');
 const b=await x.check(x.make());assert.equal(b.sendEvidence.postCode,1234);assert.equal(b.manualSendReview.resolution,'reviewed-not-sent');assert.equal(x.tx.inspect().channels.dm.uncertain,1);assert.equal(x.stats().network,1);
 await x.make().poll();assert.equal(x.stats().network,1);
});
test('后台历史告警显示原时间，不冒充当前封禁；核实后仅清对应记录',async t=>{
 const x=await fixture(t);const e=x.make();let health=systemHealthSnapshot({send:x.tx.inspect(),now:T,scheduler:{running:true},dmRestriction:{blocked:false}});const issue=health.issues.find(i=>i.id==='send');
 assert.equal(issue.title,'历史发送回执待人工核实');assert.equal(issue.severity,'warning');assert.match(issue.detail,/2026\/12\/10/);assert.match(issue.detail,/不代表当前账号受限/);assert.equal(health.issues.some(i=>i.id==='platform-dm-send'),false);
 await x.confirm(e,await x.check(e));health=systemHealthSnapshot({send:x.tx.inspect(),now:T,dmRestriction:{blocked:true,observed:true,platformCode:137014}});assert.equal(health.issues.some(i=>i.id==='send'),false);assert.equal(health.issues.some(i=>i.id==='platform-dm-send'),true,'历史结算不能解除真实账号能力限制');
});
test('生产路由保留本机主人认证、明确确认与代际复核；管理界面二次确认',()=>{
 const index=readFileSync(new URL('../index.js',import.meta.url),'utf8'),ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');
 const route=index.slice(index.indexOf("path==='/api/bili-duty/dm-contact-check'||"),index.indexOf("if (req.method === 'GET' && path === '/api/bili-duty/dm-recent')"));
 assert.match(route,/explicitManagementIntent\(req\)/);assert.match(route,/127\.0\.0\.1/);assert.match(route,/body\?\.confirm!==true/);assert.match(route,/enterPlatformOperation\(\)/);assert.match(route,/dmAutoreply\.settleContactSend/);assert.match(index,/captureSendReceiptReview:accountUid=>/);assert.match(ui,/confirmAction\(\{title:label\+'？'/);assert.match(ui,/request\('\/dm-contact-settle'/);assert.match(ui,/action\.disabled=mobileViewOnly/);
});
