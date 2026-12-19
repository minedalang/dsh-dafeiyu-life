import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDmLifeInbox} from '../lib/dm-life-inbox.mjs';
import {createDmAutoReply} from '../lib/dm-autoreply.mjs';

const make=async()=>{
 const dataDir=await mkdtemp(join(tmpdir(),'dev3335-life-'));
 let t=1_800_000_000_000;let incoming=[],snapshots=[],sent=0,generations=0,fail=true;
 const args={dataDir,selfUid:'999',now:()=>t,getConfig:()=>({enabled:true,whitelist:['200'],whitelistCooldownSeconds:0}),
   fetchIncoming:async()=>incoming,fetchContactSnapshot:async()=>snapshots,
   send:async()=>{sent++;return {ok:true}},generateReply:async()=>{generations++;if(fail)throw Error('life-choice-queue-timeout');return '模型自然回复';},logger:{warn(){},error(){}}};
 return {args,dataDir,agent:()=>createDmAutoReply(args),time:ms=>{t+=ms},setIncoming:rows=>{incoming=rows},
   setSnapshot:rows=>{snapshots=rows},setFail:v=>{fail=v},counts:()=>({sent,generations}),
   status:()=>createDmLifeInbox({dataDir,now:()=>t}).status()};
};
const incoming=(id,text='今天的事')=>({senderUid:'200',messageId:'200:'+id,timestampMs:1_800_000_000_000,text,incoming:true});
const remote=(id,text='今天的事')=>({fromMe:false,key:id,ts:1_800_000_000,text,kind:1});

test('Life failed queue survives cursor-advanced empty polls and restart; no repeat model call before cooldown',async()=>{
 const m=await make();await m.agent().poll();m.setIncoming([incoming('m1')]);
 const first=await m.agent().poll();assert.equal(first.failed,1);assert.equal(m.status().technicalDeferred,1);
 m.setIncoming([]);m.setSnapshot([remote('m1')]);
 assert.equal((await m.agent().poll()).sent,0);assert.equal(m.counts().generations,1);
 m.time(91_000);m.setFail(false);
 const recovered=await m.agent().poll();assert.equal(recovered.sent,1);
 assert.deepEqual(m.counts(),{sent:1,generations:2});assert.equal(m.status().technicalDeferred,0);
 assert.equal((await m.agent().poll()).sent,0,'a confirmed delivery never replays');
});

test('missing original message on targeted read is review-required rather than hallucinated response',async()=>{
 const m=await make();await m.agent().poll();m.setIncoming([incoming('m1')]);await m.agent().poll();
 m.setIncoming([]);m.setSnapshot([remote('different','其他人的消息')]);m.time(91_000);
 assert.equal((await m.agent().poll()).sent,0);assert.equal(m.status().reviewRequired,1);
 assert.equal(m.counts().generations,1);
});

test('platform send with lost receipt freezes instead of retrying',async()=>{
 const m=await make();await m.agent().poll();m.setIncoming([incoming('m1')]);m.setFail(false);
 m.args.send=async()=>{throw Error('HTTP timeout after send')};
 assert.equal((await m.agent().poll()).failed,1);assert.equal(m.status().sendUnknown,1);
 m.setIncoming([]);m.setSnapshot([remote('m1')]);m.time(20*60_000);
 assert.equal((await m.agent().poll()).sent,0);assert.equal(m.counts().generations,1);
});

test('metadata ledger stores no private content and holds a crashed model lease safely',async()=>{
 const d=await mkdtemp(join(tmpdir(),'dev3335-ledger-'));let now=1_800_000_000_000;
 const l=()=>createDmLifeInbox({dataDir:d,now:()=>now});const a=l();
 a.observe([{uid:'200',id:'m1',time:now,text:'THIS_IS_PRIVATE'}]);
 assert.equal(a.claim('200','m1'),true);assert.equal(l().eligible('200','m1'),false);
 now+=5*60_000;
 assert.equal(l().eligible('200','m1'),true);
 const raw=await readFile(join(d,'dm-life-inbox.json'),'utf8');assert.equal(raw.includes('THIS_IS_PRIVATE'),false);
 assert.deepEqual(Object.keys(JSON.parse(raw).rows[0]).sort(),['at','attempts','freshness','id','retryAt','sourceAt','status','uid']);
});


test('durably settled messages clear leftover continuation metadata even if present in the current scan',async()=>{
 const m=await make();m.setIncoming([incoming('settled')]);await m.agent().poll();
 // Simulate interruption between durable ordinary state and continuation cleanup.
 createDmLifeInbox({dataDir:m.dataDir,now:()=>1_800_000_000_000}).observe([{uid:'200',id:'200:settled',time:1_800_000_000_000}]);
 let detailReads=0,gateChecks=0;
 m.args.fetchContactSnapshot=async()=>{detailReads++;return []};
 m.args.getRecoveryReadGate=()=>{gateChecks++;return {allowed:false}};
 await m.agent().poll();
 assert.equal(m.status().pending,0,'already settled local metadata must be reconciled before checking current raw rows');
 assert.equal(detailReads,0);assert.equal(gateChecks,0);assert.deepEqual(m.counts(),{sent:0,generations:0});
});

test('a closed recovery read gate cannot block cleanup of already settled continuation metadata',async()=>{
 const m=await make();m.setIncoming([incoming('settled')]);await m.agent().poll();m.setIncoming([]);
 createDmLifeInbox({dataDir:m.dataDir,now:()=>1_800_000_000_000}).observe([{uid:'200',id:'200:settled',time:1_800_000_000_000}]);
 let detailReads=0,gateChecks=0;
 m.args.fetchContactSnapshot=async()=>{detailReads++;return []};
 m.args.getRecoveryReadGate=()=>{gateChecks++;return {allowed:false}};
 await m.agent().poll();
 assert.equal(m.status().pending,0);assert.equal(detailReads,0);assert.equal(gateChecks,0);
 assert.deepEqual(m.counts(),{sent:0,generations:0});
});


test('malformed social decision is deferred without logging raw private model text or UID',async()=>{
 const m=await make();const logs=[];
 m.args.logger={warn:v=>logs.push(v),error:v=>logs.push(v)}
 m.args.generateReply=async()=>{throw Object.assign(Error('SECRET_PRIVATE_MODEL_OUTPUT'),{code:'social-decision-invalid-json'})}
 await m.agent().poll();m.setIncoming([incoming('m1')]);
 const r=await m.agent().poll();assert.equal(r.failed,1);assert.equal(r.sent,0);assert.equal(m.status().technicalDeferred,1)
 const text=logs.join(' ');assert.match(text,/reason=invalid-json; messages=1; continuation=deferred/);assert.doesNotMatch(text,/SECRET_PRIVATE_MODEL_OUTPUT|uid=200/)
 assert.equal((await m.agent().poll()).failed,0);assert.equal(m.status().technicalDeferred,1)
})


test('a genuinely new inbound row wakes the previous technical-deferred turn, not an empty scan',async()=>{
 const m=await make();const scans=[],requests=[];
 m.args.logger={info:v=>{if(v.startsWith('私信扫描结果（仅计数）：'))scans.push(JSON.parse(v.split('：').at(-1)))},warn(){},error(){}}
 m.args.generateReply=async req=>{requests.push(req.messageIds);if(requests.length===1)throw Error('fixture failure');return '自然回复'}
 await m.agent().poll();m.setIncoming([incoming('m1')]);assert.equal((await m.agent().poll()).failed,1)
 m.time(24_000);assert.equal((await m.agent().poll()).sent,0);assert.equal(requests.length,1)
 m.setIncoming([incoming('m1'),{...incoming('m2'),timestampMs:1_800_000_024_000}]);assert.equal((await m.agent().poll()).sent,1)
 assert.equal(requests.length,2);assert.deepEqual(requests[1],['200:m1','200:m2']);assert.equal(scans.at(-1).freshIncomingRows,1);assert.equal(scans.at(-1).freshIncomingContacts,1);assert.equal(scans.at(-1).scanSource,'discovery')
 assert.equal((await m.agent().poll()).sent,0);assert.equal(requests.length,2)
})
