import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDmAutoReply} from '../lib/dm-autoreply.mjs';

async function rig(configPatch={}) {
  const dataDir=await mkdtemp(join(tmpdir(),'dsh-rice-bait-'));
  const cfg={enabled:true,strangerEnabled:true,strangerMaxReplies:1,approvalEnabled:true,
    approvalPhrase:'白饭🍚',whitelist:[],whitelistCooldownSeconds:0,maxPerPoll:5,...configPatch};
  const inbox=[],sent=[],generated=[];
  let t=1_790_000_000_000,sequence=0;
  const handler=createDmAutoReply({dataDir,selfUid:'999',getConfig:()=>cfg,now:()=>++t,
    fetchIncoming:async()=>inbox,
    generateReply:async x=>{generated.push(x);return '正常回复';},
    send:async x=>{sent.push(x);return {ok:true};},
    logger:{warn(){},error(){}}});
  function add(uid,text) {
    inbox.push({senderUid:uid,messageId:`message-${++sequence}`,timestampMs:++t,text,incoming:true});
  }
  await handler.poll(); // 初次建基线，不重放旧消息
  return {handler,cfg,inbox,sent,generated,add,dataDir};
}

test('旧暗号配置即使打开也不能创建申请或放宽旧限制',async()=>{
 const x=await rig();for(const text of ['你好','🍚🍚🍚🍚','白饭🍚']){x.add('100',text);assert.equal((await x.handler.poll()).sent,0)}
 assert.equal(x.generated.length,0);assert.equal(x.sent.length,0);assert.equal((await x.handler.listApprovals()).length,0);
 const state=JSON.parse(await readFile(join(x.dataDir,'dm-autoreply-state.json'),'utf8'));assert.equal(state.people['100'].approval,undefined);
 assert.equal((await x.handler.reviewApproval('100','approve')).ok,false);
});
test('已保存自由交流中暗号只是普通来信，旧个人审批额度不再限制',async()=>{
 const x=await rig({approvalEnabled:false});for(const text of ['你好','🍚🍚🍚🍚','白饭🍚']){x.add('100',text);assert.equal((await x.handler.poll()).sent,1)}
 assert.equal(x.generated.length,3);assert.equal((await x.handler.listApprovals()).length,0);
 assert.ok(x.generated.every(req=>req.canSkip===true&&req.authorization==='stranger'));
});
test('未授权陌生人不能利用任何暗号获权；好友白名单正常交流',async()=>{
 const x=await rig({approvalEnabled:false,strangerEnabled:false,whitelist:['102']});
 x.add('101','白饭🍚');x.add('102','白饭🍚');assert.equal((await x.handler.poll()).sent,1);
 assert.equal(x.sent[0].uid,'102');assert.equal((await x.handler.listApprovals()).length,0);
});

test('旧消息初次建基线不自动补录、避免升级后历史私信被重新申请',async()=>{
  const dataDir=await mkdtemp(join(tmpdir(),'dsh-rice-baseline-'));
  const cfg={enabled:true,strangerEnabled:true,approvalEnabled:true,approvalPhrase:'白饭🍚'};
  const message={senderUid:'110',incoming:true,text:'🍚🍚🍚🍚',messageId:'historic',timestampMs:1_790_000_000_000};
  const handler=createDmAutoReply({dataDir,getConfig:()=>cfg,now:()=>1_790_000_001_000,selfUid:'999',
    fetchIncoming:async()=>[message],send:async()=>({ok:true}),generateReply:async()=> 'reply'});
  assert.equal((await handler.poll()).initialized,true);
  assert.equal((await handler.listApprovals()).length,0);
  assert.equal((await handler.poll()).sent,0);
  assert.equal((await handler.listApprovals()).length,0);
});
