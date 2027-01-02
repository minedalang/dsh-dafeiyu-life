import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDmAutoReply } from '../lib/dm-autoreply.mjs';
const mk = async (args = {}) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'plus-dm-test-'));
  const inbox = [];
  const sent = [];
  let clock = 1_790_000_000_000;
  const config = { enabled:true, strangerEnabled:true, whitelist:['200'], whitelistCooldownSeconds:0, ...args.config };
  const historyCalls = [];
  const params = {dataDir, selfUid:'999', now:()=>clock, logger:{warn(){}, error(){}},
    getConfig:()=>config, fetchIncoming:async()=>inbox,
    send: async (item) => { sent.push(item); return {ok:true}; },
    generateReply: async (req) => { historyCalls.push(req); return 'AI:' + req.text; },
  };
  return { inbox, sent, config, params, historyCalls,
    make: (override={})=>createDmAutoReply({...params,...override}),
    clockForward:(ms)=>{clock+=ms},
    path:dataDir };
};
const msg = (senderUid, messageId, text, extra={}) => ({senderUid, messageId, text, timestampMs:1_790_000_000_000, incoming:true, ...extra});

test('first poll baselines history; stranger may continue autonomously when strict approval is off', async()=>{
  const m=await mk(); const agent=m.make();
  m.inbox.push(msg('100','old','之前发的'));
  assert.deepEqual(await agent.poll(), {initialized:true,baselined:1,sent:0});
  m.inbox.push(msg('100','2','你好'));
  assert.equal((await agent.poll()).sent,1);
  m.inbox.push(msg('100','3','在吗'));
  assert.equal((await m.make().poll()).sent,1);
  assert.equal(m.sent.length,2);
  const state=JSON.parse(await readFile(join(m.path,'dm-autoreply-state.json'),'utf8'));
  assert.equal(state.people['100'].stranger.status,'sent');
  assert.equal(state.people['100'].stranger.count,2);
});

test('turning off optional strict approval means an old pending code request no longer blocks an explicitly authorized DM conversation',async()=>{
  const m=await mk({config:{whitelist:[],approvalEnabled:false,strangerMaxReplies:1}});const agent=m.make();
  await agent.poll();
  const file=join(m.path,'dm-autoreply-state.json');
  const state=JSON.parse(await readFile(file,'utf8'));
  state.people['200']={nickname:'',seen:[],history:[],olderContext:[],lastRepliedAt:0,
    approval:{status:'pending',requestedAt:m.params.now(),lastText:'🍚'}};
  await writeFile(file,JSON.stringify(state));
  m.inbox.push(msg('200','1','我们继续聊刚才的话题'));
  assert.equal((await agent.poll()).sent,1);
  assert.equal((await agent.listApprovals())[0].status,'pending','historical approval record remains visible, but is not a gate while strict mode is off');
});

test('DM sender uses the central SocialPolicyGate callback and does not generate when it denies permission',async()=>{
  const m=await mk();let generated=0,gateCalls=0;
  const agent=m.make({canSendDm:()=>{gateCalls++;return {allowed:false,reason:'test-policy-denied'};},
    generateReply:async()=>{generated++;return '不应生成';}});
  await agent.poll();m.inbox.push(msg('200','1','你好'));
  assert.equal((await agent.poll()).sent,0);
  assert.equal(generated,0);
  assert.equal(gateCalls,1);
});

test('a DM permission revoked after generation but before the first send restores the previous stranger state',async()=>{
  const m=await mk();let gateCalls=0,sendCalls=0;
  const agent=m.make({canSendDm:()=>({allowed:++gateCalls===1,reason:'test'}),
    generateReply:async()=> '这条不应发出去',send:async item=>{sendCalls++;m.sent.push(item);return {ok:true};}});
  await agent.poll();m.inbox.push(msg('200','1','你好'));
  assert.equal((await agent.poll()).sent,0);
  assert.equal(sendCalls,0);
  const state=JSON.parse(await readFile(join(m.path,'dm-autoreply-state.json'),'utf8'));
  assert.equal(state.people['200'].stranger,null,'permission denial before a remote send must not leave a stuck pending/uncertain marker');
});

test('whitelist receives ongoing AI replies with persistent context', async()=>{
  const m=await mk(); const agent=m.make(); await agent.poll();
  m.inbox.push(msg('200','1','第一句'));
  assert.equal((await agent.poll()).sent,1);
  m.inbox.push(msg('200','2','第二句'));
  assert.equal((await m.make().poll()).sent,1);
  assert.equal(m.sent.length,2);
  assert.deepEqual(m.historyCalls[1].history.map(x=>x.text), ['第一句','AI:第一句']);
});

test('ignores outgoing / self messages / system and does not loop', async()=>{
  const m=await mk(); await m.make().poll();
  m.inbox.push(msg('200','1','我自己的', {incoming:false}),msg('999','2','自己', {incoming:true}),msg('300','3','系统',{system:true}));
  assert.equal((await m.make().poll()).sent,0);
  assert.equal(m.sent.length,0);
});

test('stranger failed send is reserved; no automatic repeat', async()=>{
  const m=await mk(); await m.make().poll(); m.inbox.push(msg('101','1','hi'));
  const failing=m.make({send:async()=>{throw new Error('timeout');}});
  assert.equal((await failing.poll()).failed,1);
  assert.equal((await m.make().poll()).sent,0);
  const state=JSON.parse(await readFile(join(m.path,'dm-autoreply-state.json'),'utf8'));
  assert.equal(state.people['101'].stranger.status,'uncertain');
});

test('disabled mode sends nothing, first enable establishes baseline', async()=>{
  const m=await mk({config:{enabled:false}}); m.inbox.push(msg('100','1','老消息'));
  assert.equal((await m.make().poll()).skipped,'disabled');
  m.config.enabled=true;
  assert.equal((await m.make().poll()).baselined,1);
  assert.equal(m.sent.length,0);
});

test('lock prevents a second instance from replying concurrently', async()=>{
  const m=await mk(); await m.make().poll(); m.inbox.push(msg('100','1','hi'));
  let release; let entered;
  const waiting=new Promise(r=>{release=r});
  const gotIn=new Promise(r=>{entered=r});
  const one=m.make({send:async(item)=>{entered(); await waiting; m.sent.push(item); return true;}});
  const pending=one.poll(); await gotIn;
  assert.equal((await m.make().poll()).skipped,'locked');
  release(); await pending;
  assert.equal(m.sent.length,1);
});

test('rate limit defers whitelist without consuming incoming message',async()=>{
  const m=await mk({config:{maxPerPoll:1}}); await m.make().poll();
  m.inbox.push(msg('200','1','a'),msg('201','1','b'));
  m.config.whitelist=['200','201'];
  assert.equal((await m.make().poll()).sent,1);
  assert.equal((await m.make().poll()).sent,1);
  assert.deepEqual(m.sent.map(x=>x.uid),['200','201']);
});

test('stranger daily cap is respected without consuming deferred messages', async()=>{
  const m=await mk({config:{maxPerDay:1,whitelist:[],strangerMaxReplies:2}})
  await m.make().poll()
  m.inbox.push(msg('200','1','A'),msg('201','1','B'))
  assert.equal((await m.make().poll()).sent,1)
  assert.equal((await m.make().poll()).sent,0)
  m.clockForward(86400_001)
  assert.equal((await m.make().poll()).sent,1)
})

test('new incoming stranger messages get a new AI decision once; repeated polls never resend the same IDs', async()=>{
  const m=await mk({config:{whitelist:[]}})
  await m.make().poll()
  m.inbox.push(msg('300','2','你好'))
  assert.equal((await m.make().poll()).sent,1)
  m.inbox.push(msg('300','3','还在吗'),msg('300','4','ping'))
  assert.equal((await m.make().poll()).sent,1)
  for(let i=0;i<3;i++) assert.equal((await m.make().poll()).sent,0)
  assert.equal(m.sent.length,2)
})


test('recent conversation list returns only bounded local snippets', async()=>{
  const m=await mk();const agent=m.make();await agent.poll();
  m.inbox.push(msg('200','1','最近一条消息'));
  assert.equal((await agent.poll()).sent,1);
  const rows=await agent.listRecentConversations(10);
  assert.equal(rows.length,1);
  assert.equal(rows[0].uid,'200');
  assert.equal(rows[0].recent.at(-1).role,'assistant');
  assert.match(rows[0].recent.at(-1).text,/AI:最近一条消息/);
  assert.equal(rows[0].strangerRepliesLimit,null,'strict approval disabled means no fixed stranger reply cap');
});

test('one DM turn sends independent bubbles without reserving a delayed supplement',async()=>{
  const m=await mk();const agent=m.make({generateReply:async req=>{
    assert.equal(req.socialAutonomy,true);assert.equal(req.trigger,'incoming');assert.equal(req.threadKey,'dm:200');
    return {action:'reply',messages:['第一句','第二句'],followUpMinutes:5};
  },send:async item=>{m.sent.push(item);return {ok:true,receiptId:'platform-'+m.sent.length};}});
  await agent.poll();m.inbox.push(msg('200','1','今天有点开心'));
  assert.equal((await agent.poll()).sent,2);
  assert.deepEqual(m.sent.map(x=>x.text),['第一句','第二句']);
  const {existsSync}=await import('node:fs');
  assert.equal(existsSync(join(m.path,'social-continuity','intentions.json')),false);
});

test('a newer message arriving between bubbles stops the remaining burst and is handled next poll',async()=>{
  const m=await mk();let injected=false,turn=0;
  const agent=m.make({generateReply:async()=>{turn++;return {action:'reply',messages:turn===1?['先说一句','准备补充第二句','还有第三句']:['接住新问题']};},
    send:async item=>{m.sent.push(item);if(!injected){injected=true;m.inbox.push(msg('200','2','我刚刚又想到一个问题'));}return {ok:true,receiptId:'bubble-'+m.sent.length};}});
  await agent.poll();m.inbox.push(msg('200','1','有个问题想聊'));
  assert.equal((await agent.poll()).sent,1);
  assert.deepEqual(m.sent.map(x=>x.text),['先说一句']);
  assert.equal((await agent.poll()).sent,1,'the new message is handled as a fresh turn on the next poll');
  assert.equal(m.sent.length,2);
});

test('a newer message arriving while the model is thinking cancels the stale draft before the first send',async()=>{
  const m=await mk();let calls=0;
  const agent=m.make({generateReply:async()=>{
    calls++;
    if(calls===1){m.inbox.push(msg('200','2','等等，我补充一下'));return '基于旧上下文的回复';}
    return '把你刚补充的也一起接住';
  }});
  await agent.poll();m.inbox.push(msg('200','1','我想问你一个问题'));
  assert.equal((await agent.poll()).sent,0);
  assert.equal(m.sent.length,0);
  assert.equal((await agent.poll()).sent,1);
  assert.equal(m.sent[0].text,'把你刚补充的也一起接住');
  assert.equal(calls,2);
});

test('DM defer means no reply this turn; elapsed time alone cannot schedule a reply',async()=>{
  const m=await mk();let calls=0;
  const agent=m.make({generateReply:async()=>{calls++;return {action:'defer'};}})
  await agent.poll();m.inbox.push(msg('200','1','刚才想问你一个问题'));
  assert.equal((await agent.poll()).sent,0)
  m.clockForward(8*60_000)
  assert.equal((await agent.poll()).sent,0)
  assert.equal(calls,1)
  const {existsSync}=await import('node:fs')
  assert.equal(existsSync(join(m.path,'social-continuity','intentions.json')),false)
})

test('a new incoming DM after defer creates a fresh reply, never replays the earlier one',async()=>{
  const m=await mk();let calls=0
  const agent=m.make({generateReply:async()=>++calls===1?{action:'defer'}:'接住你刚刚的新话题'})
  await agent.poll();m.inbox.push(msg('200','1','先前的话题'))
  assert.equal((await agent.poll()).sent,0)
  m.clockForward(5*60_000+1)
  m.inbox.push(msg('200','2','我换个问题'))
  assert.equal((await agent.poll()).sent,1)
  assert.equal(calls,2)
  assert.equal(m.sent.length,1)
  const {existsSync}=await import('node:fs')
  assert.equal(existsSync(join(m.path,'social-continuity','intentions.json')),false)
})

test('legacy one-shot stranger permission does not silently become ongoing chat on 2.7.0 upgrade',async()=>{
  const m=await mk({config:{whitelist:[],strangerEnabled:true,legacyStrangerOnce:true,strangerMaxReplies:1,approvalEnabled:false}});
  const legacyGate=({trusted,approved,strangerEnabled,legacyStrangerOnce,strangerReplies,strangerMaxReplies})=>({
    allowed:trusted||approved||(strangerEnabled&&(!legacyStrangerOnce||strangerReplies<strangerMaxReplies))
  });
  await m.make({canSendDm:legacyGate}).poll();
  m.inbox.push(msg('321','a','第一次和鱼鱼聊天'));
  assert.equal((await m.make({canSendDm:legacyGate}).poll()).sent,1);
  m.inbox.push(msg('321','b','第二次来问候'));
  assert.equal((await m.make({canSendDm:legacyGate}).poll()).sent,0);
  assert.equal(m.sent.length,1);
  assert.equal((await m.make({canSendDm:legacyGate}).listRecentConversations())[0].strangerRepliesRemaining,0);
  m.config.legacyStrangerOnce=false; // explicit new opt-in, not an automatic migration
  m.inbox.push(msg('321','c','现在主人允许持续自主交流'));
  assert.equal((await m.make({canSendDm:legacyGate}).poll()).sent,1);
});


test('legacy one-shot consent does not allow multi-bubble sends, delayed supplements or deferred wakeups',async()=>{
  const m=await mk({config:{whitelist:[],strangerEnabled:true,legacyStrangerOnce:true,strangerMaxReplies:2}});
  let n=0;
  const agent=m.make({generateReply:async()=>{n++;return n===1
    ?{action:'reply',messages:['老版首句','不可按新 P6 额外连发'],followUpMinutes:5}
    :{action:'defer',notBefore:m.params.now()+5*60_000};}});
  await agent.poll();m.inbox.push(msg('100','1','第一次来信'));
  assert.equal((await agent.poll()).sent,1);
  assert.equal(m.sent.length,1);
  m.inbox.push(msg('100','2','第二次来信'));
  assert.equal((await agent.poll()).sent,0);
  m.clockForward(6*60_000);
  assert.equal((await agent.poll()).sent,0);
  assert.equal(m.sent.length,1);
  assert.equal(n,2,'legacy mode must never wake up to generate a scheduled outbound DM');
  const {existsSync}=await import('node:fs');
  assert.equal(existsSync(join(m.path,'social-continuity','intentions.json')),false);
});


test('DM configurable P6 max bubbles is respected without changing stranger authorization',async()=>{
  const m=await mk({config:{p6Enabled:true,p6MaxBubbles:1,whitelist:['200']}});
  const agent=m.make({generateReply:async()=>({action:'reply',messages:['允许的一段','不允许的第二段'],followUpMinutes:0})});
  await agent.poll();m.inbox.push(msg('200','p6cap-1','测试每轮限制'));
  assert.equal((await agent.poll()).sent,1);
  assert.equal(m.sent.length,1);assert.equal(m.sent[0].text,'允许的一段');
});

test('DM configured delay range rejects a too-soon defer without reserving a future send',async()=>{
  const m=await mk({config:{p6Enabled:true,delayMinMinutes:30,delayMaxMinutes:60,whitelist:['200']}});
  const agent=m.make({generateReply:async()=>({action:'defer',notBefore:m.params.now()+5*60_000})});
  await agent.poll();m.inbox.push(msg('200','p6delay-1','时间尚未到'));
  assert.equal((await agent.poll()).sent,0);
  const {existsSync}=await import('node:fs');
  assert.equal(existsSync(join(m.path,'social-continuity','intentions.json')),false);
});

test('dev.74: provider 429 stays a retryable technical failure, never an autonomous skip',async()=>{
  const m=await mk();await m.make().poll();m.inbox.push(msg('200','retry-429','你还在吗'));
  const failedAgent=m.make({generateReply:async()=>{throw Error('provider 429')}});
  assert.equal((await failedAgent.poll()).sent,0);
  let state=JSON.parse(await readFile(join(m.path,'dm-autoreply-state.json'),'utf8'));
  assert.equal(state.p6LastTurn.status,'technical-failure');
  assert.equal(state.people['200'].seen.includes('retry-429'),false);
  assert.equal((await m.make().poll()).sent,0,'Life technical failure must not immediately spin');
  m.clockForward(91_000);
  const resumed=await m.make().poll();assert.equal(resumed.sent,1);
  state=JSON.parse(await readFile(join(m.path,'dm-autoreply-state.json'),'utf8'));
  assert.equal(state.people['200'].seen.includes('retry-429'),true);
});

test('known platform DM restriction retains incoming history without model or send, and does not replay the blocked turn',async()=>{
  const m=await mk();let blocked=true,observations=0,generated=0
  const agent=m.make({canSendDm:()=>blocked?{allowed:false,reason:'platform-dm-send-restricted'}:{allowed:true},
    onIncoming:async()=>{observations++},generateReply:async()=>{generated++;return 'reply'}})
  await agent.poll();m.inbox.push(msg('200','restriction-test','收到的消息'))
  assert.equal((await agent.poll()).sent,0)
  assert.equal(generated,0);assert.equal(m.sent.length,0);assert.equal(observations,1)
  const state=JSON.parse(await readFile(join(m.path,'dm-autoreply-state.json'),'utf8'))
  assert.equal(state.people['200'].lastInboundOutcome.status,'send-blocked')
  assert.equal(state.people['200'].history.at(-1).text,'收到的消息')
  blocked=false;assert.equal((await agent.poll()).sent,0);assert.equal(generated,0)
})

test('first detail scan after a reply pause does not baseline away incoming messages during the pause',async()=>{
 const m=await mk();const pauseAt=m.params.now();m.inbox.push(msg('200','old','旧历史',{timestampMs:pauseAt-1000}),msg('200','new','暂停期间的私信',{timestampMs:pauseAt+1000}));m.clockForward(2000);
 const result=await m.make().poll({deferredSince:pauseAt});assert.equal(result.sent,1);assert.equal(m.sent.length,1);assert.equal(m.historyCalls[0].text,'暂停期间的私信');
 assert.equal((await m.make().poll()).sent,0);assert.equal(m.sent.length,1);
});

test('outcome-only unauthorized contacts remain visible without saving their incoming text', async()=>{
  const m=await mk({config:{whitelist:[],strangerEnabled:false}});
  const agent=m.make({canSendDm:()=>({allowed:false,reason:'stranger-dm-not-authorized'})});
  await agent.poll();m.inbox.push(msg('301','1','private body must not appear'));
  assert.equal((await agent.poll()).sent,0);
  assert.equal(m.historyCalls.length,0);
  const rows=await agent.listRecentConversations();
  assert.equal(rows.length,1);assert.equal(rows[0].lastInboundOutcome.status,'permission-denied');
  assert.equal(rows[0].lastInboundOutcome.policyReason,'stranger-dm-not-authorized');
  assert.deepEqual(rows[0].recent,[]);
  assert.doesNotMatch(JSON.stringify(rows),/private body/);
});

test('recent DM diagnostics prioritize latest inbound evidence over an old confirmed reply', async()=>{
  const m=await mk({config:{whitelist:['200'],strangerEnabled:false}});const agent=m.make();
  await agent.poll();m.inbox.push(msg('200','1','old permitted'));assert.equal((await agent.poll()).sent,1);
  m.clockForward(1000);m.inbox.push(msg('300','2','new unauthorized'));assert.equal((await agent.poll()).sent,0);
  const rows=await agent.listRecentConversations(1);
  assert.equal(rows[0].uid,'300');assert.equal(rows[0].lastInboundOutcome.status,'permission-denied');
});

// Real inbox adapter -> DM engine; use the same detail response, never replay
// platform history as new messages or repopulate the persisted short-term DB.
test('same-contact platform history reaches first decision, respects expiry and history disabled',async()=>{
  const {collectDmInbox}=await import('../lib/dm-inbox.mjs');
  const m=await mk();const t=m.params.now();let reads=0;
  const remote={200:[{key:'old',ts:t-2000,fromMe:false,text:'之前问过的问题',kind:1},
    {key:'manual',ts:t-1000,fromMe:true,text:'平台手动发出的回答',kind:1},
    {key:'expired',ts:t-15*86400_000,fromMe:false,text:'过期原文',kind:1}],
    300:[{key:'other',ts:t-1000,fromMe:true,text:'另一个联系人的内容',kind:1}]};
  const engine=m.make({fetchIncoming:async options=>collectDmInbox({sessions:['200','300'].map(uid=>({uid,unread:1,lastTs:m.params.now()})),ownUid:'999',now:m.params.now,
    onConversation:options.onConversation,readConversation:async uid=>{reads++;return remote[uid]},logger:{warn(){}}}),
    generateReply:async req=>{m.historyCalls.push(req);return 'SKIP'}});
  await engine.poll();m.clockForward(3000);
  remote[200].push({key:'new',ts:m.params.now(),fromMe:false,text:'那你觉得呢？',kind:1});
  await engine.poll();assert.equal(reads,4);assert.equal(m.historyCalls.length,1);
  const req=m.historyCalls[0];assert.equal(req.uid,'200');
  assert.deepEqual(req.history.map(h=>[h.text,h.source]),[['之前问过的问题','platform-contact'],['平台手动发出的回答','platform-account']]);
  assert.equal(req.text,'那你觉得呢？');assert.equal(m.sent.length,0);
  const state=JSON.parse(await readFile(join(m.path,'dm-autoreply-state.json'),'utf8'));
  assert.ok(!JSON.stringify(state.people['200'].history).includes('平台手动发出的回答'));
  m.config.historyLimit=0;m.clockForward(3000);remote[200].push({key:'next',ts:m.params.now(),fromMe:false,text:'新问题',kind:1});
  await engine.poll();assert.equal(m.historyCalls.length,2);assert.deepEqual(m.historyCalls[1].history,[]);
});

for(const historyLimit of [40,0])test('confirmed continuation reuses scoped conversation context; limit='+historyLimit,async()=>{
 const {collectDmInbox}=await import('../lib/dm-inbox.mjs');const {dmContinuationPrompt}=await import('../lib/dm-progressive-expression.mjs')
 const m=await mk({config:{historyLimit,p6Enabled:true,p6MaxBubbles:3}}),t=m.params.now();let extra=0
 const remote={200:[{key:'old',ts:t-2000,fromMe:false,text:'旧话题',kind:1},{key:'manual',ts:t-1000,fromMe:true,text:'账号手动发言',kind:1}],300:[{key:'other',ts:t-1000,fromMe:true,text:'其他联系人私信',kind:1}]}
 const engine=m.make({reconsiderRandom:()=>0,fetchIncoming:async options=>collectDmInbox({sessions:(options.forceUid?[options.forceUid]:['200','300']).map(uid=>({uid,unread:1,lastTs:m.params.now()})),ownUid:'999',now:m.params.now,onConversation:options.onConversation,readConversation:async uid=>remote[uid],logger:{warn(){}}}),
  generateReply:async()=>({action:'reply',messages:['已确认回复'],topicState:'open',continuation:{intent:'maybe',thoughtCue:'想补充'}}),generateContinuation:async req=>{extra++;const prompt=dmContinuationPrompt(req);assert.equal(m.sent.length,1);assert.doesNotMatch(prompt,/其他联系人私信/);if(historyLimit){assert.match(prompt,/账号手动发言/);assert.match(prompt,/platform-account/);assert.match(prompt,/atUTC/);assert.match(prompt,/旧话题/);assert.match(prompt,/已确认回复/)}else{assert.deepEqual(req.history,[]);assert.doesNotMatch(prompt,/账号手动发言|旧话题/)}return '自然补充'}})
 await engine.poll();m.clockForward(3000);remote[200].push({key:'new',ts:m.params.now(),fromMe:false,text:'新消息',kind:1});await engine.poll();assert.equal(extra,1);assert.equal(m.sent.length,2)
})
