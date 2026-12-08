import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createDmAutoReply} from '../lib/dm-autoreply.mjs';

const create = async ({ custom = {}, sendImpl, generateImpl, fetchImpl } = {}) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-dm-resume-'));
  const inbox = [], sent = [], generated = [];
  let nextId = 0;
  let tick = 1_790_000_000_000;
  const config = {enabled:true, strangerEnabled:true, strangerMaxReplies:1, strangerFirstFixed:false,
    approvalEnabled:true, approvalPhrase:'🍚', whitelist:[], whitelistCooldownSeconds:0, maxPerPoll:4,
    maxPerHour:60, maxPerDay:0, ...custom};
  const options={dataDir, now:()=>tick, selfUid:'999', getConfig:()=>config,
    fetchIncoming:fetchImpl || (async()=>inbox),
    generateReply:async x=> { generated.push(x);return generateImpl ? generateImpl(x) : '大米饭收到啦🐳'; },
    send:async x => {sent.push(x); return sendImpl ? sendImpl(x) : {ok:true};},
    logger:{warn(){},error(){}}};
  const make = () => createDmAutoReply(options);
  const push = (uid,text) => inbox.push({senderUid:uid,messageId:'msg-'+(++nextId),timestampMs:++tick,text,incoming:true});
  const state = async()=>JSON.parse(await readFile(join(dataDir,'dm-autoreply-state.json'),'utf8'));
  await make().poll(); // baseline
  return {make,push,inbox,sent,generated,state,dataDir,config,advance:ms=>{tick+=ms}};
};
async function seed(x,status,replyStatus='queued') {
  const s=await x.state();s.people['100']={seen:['old'],history:[],lastRepliedAt:0,
    approval:{status,requestedAt:1790000000000,lastMessageId:'old',reply:{status:replyStatus,text:'旧承诺',sourceMessageId:'old'}}};
  await writeFile(join(x.dataDir,'dm-autoreply-state.json'),JSON.stringify(s));
}
for(const status of ['pending','approved','rejected']){
 test(`历史 ${status} 不是权限，重启不执行旧任务`,async()=>{
  const x=await create({custom:{approvalEnabled:false,strangerEnabled:false}});await seed(x,status);
  const before=await x.state();assert.equal((await x.make().poll()).sent,0);
  x.push('100','新来信');assert.equal((await x.make().poll()).sent,0);
  assert.equal(x.generated.length,0);assert.equal(x.sent.length,0);
  assert.deepEqual((await x.state()).people['100'].approval,before.people['100'].approval);
  for(const action of ['approve','revoke','reject','resume'])assert.equal((await x.make().reviewApproval('100',action)).ok,false);
  assert.equal((await x.make().listApprovals())[0].canResume,false);
 });
}
test('当前自由交流不受旧待审批或待发承诺影响，只处理真实新来信并允许沉默',async()=>{
 const x=await create({custom:{approvalEnabled:false,strangerEnabled:true},generateImpl:()=>({action:'skip'})});await seed(x,'approved');
 assert.equal((await x.make().poll()).sent,0);assert.equal(x.generated.length,0);
 x.push('100','新来信');await x.make().poll();assert.equal(x.generated.length,1);
 assert.equal(x.generated[0].canSkip,true);assert.equal(x.generated[0].authorization,'stranger');assert.deepEqual(x.generated[0].messages,['新来信']);
 assert.equal(x.sent.length,0);await x.make().poll();assert.equal(x.generated.length,1);
 assert.equal((await x.state()).people['100'].approval.reply.status,'queued');
});
test('历史发送未知或占位仍保持冻结，当前好友或自由交流不得自动补发',async()=>{
 for(const status of ['reserved','uncertain']){
  const x=await create({custom:{approvalEnabled:false,strangerEnabled:true,whitelist:['100']}});await seed(x,'approved',status);
  x.push('100','新来信');assert.equal((await x.make().poll()).sent,0);assert.equal(x.generated.length,0);
  assert.equal((await x.state()).people['100'].approval.reply.status,status);
 }
});
test('好友白名单才授权；移除好友即失去权限，历史审批不能恢复',async()=>{
 const x=await create({custom:{approvalEnabled:false,strangerEnabled:false,whitelist:['100']}});await seed(x,'approved');
 x.push('100','你好');assert.equal((await x.make().poll()).sent,1);assert.equal(x.generated[0].authorization,'trusted');
 x.config.whitelist=[];x.advance(20000);x.push('100','再来信');assert.equal((await x.make().poll()).sent,0);assert.equal(x.sent.length,1);
});
test('真实自由交流发送结果未知时重启不重发；旧审批不能绕过防重',async()=>{
 const x=await create({custom:{approvalEnabled:false,strangerEnabled:true},sendImpl:()=>{throw Error('timeout')}});await seed(x,'approved');
 x.push('100','你好');assert.equal((await x.make().poll()).failed,1);
 assert.equal((await x.state()).people['100'].stranger.status,'uncertain');
 assert.equal((await x.make().poll()).sent,0);assert.equal(x.sent.length,1);
});
