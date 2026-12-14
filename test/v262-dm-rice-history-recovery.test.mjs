import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {createDmAutoReply} from '../lib/dm-autoreply.mjs';

const START=1793600000000;
async function rig(patch={}){
  const dataDir=await mkdtemp(join(tmpdir(),'dm-rice-recovery-'));
  let clock=START;
  const cfg={enabled:true,approvalEnabled:true,approvalPhrase:'白饭🍚',whitelist:['888'],...patch};
  let serverRows=[];const sent=[];let fetches=0;
  const engine=createDmAutoReply({dataDir,now:()=>clock,selfUid:'999',getConfig:()=>cfg,
    fetchIncoming:async()=>serverRows,
    fetchApprovalHistory:async uid=>{fetches++;return serverRows.filter(r=>!uid||r.senderUid===uid)},
    generateReply:async()=> '不要在恢复时生成',send:async x=>{sent.push(x);return {ok:true}}});
  function row(uid,text,id,at=clock){return {senderUid:uid,incoming:true,system:false,messageId:uid+':'+id,text,timestampMs:at};}
  return {engine,cfg,sent,row,dataDir,get serverRows(){return serverRows},set serverRows(v){serverRows=v},get fetches(){return fetches},setClock(v){clock=v}};
}

test('历史暗号预览与补录永久禁用，不调用平台、不改账本',async()=>{
 const x=await rig();x.serverRows=[x.row('123','🍚','a',START-3600000)];await x.engine.poll();
 const before=await readFile(join(x.dataDir,'dm-autoreply-state.json'),'utf8');
 for(const uid of ['','123','888','999','bad']){
  assert.equal((await x.engine.previewHistoricalApprovals(uid)).ok,false);
  assert.equal((await x.engine.recoverHistoricalApproval(uid,uid+':a')).ok,false);
  for(const action of ['approve','reject','revoke','resume'])assert.equal((await x.engine.reviewApproval(uid,action)).ok,false);
 }
 assert.equal(x.fetches,0);assert.equal(x.sent.length,0);
 assert.equal(await readFile(join(x.dataDir,'dm-autoreply-state.json'),'utf8'),before);
 assert.equal((await x.engine.listApprovals()).length,0);
});
test('真实旧配置或伪造预览均不可恢复暗号申请',async()=>{
 const x=await rig({approvalEnabled:false,strangerEnabled:true});x.serverRows=[x.row('123','芝麻开门','rice')];
 x.cfg.approvalEnabled=true;x.cfg.approvalPhrase='芝麻开门';
 assert.equal((await x.engine.previewHistoricalApprovals('123')).ok,false);
 assert.equal((await x.engine.recoverHistoricalApproval('123','123:rice')).ok,false);
 assert.equal(x.fetches,0);assert.equal(x.sent.length,0);
});
test('管理端旧写入口恒拒绝、无历史暗号读取适配器或隐藏补录按钮',()=>{
 const base=new URL('../',import.meta.url);const server=readFileSync(new URL('index.js',base),'utf8');
 const page=readFileSync(new URL('lib/management-console.html',base),'utf8');const client=readFileSync(new URL('lib/management-console.js',base),'utf8');
 for(const route of ['dm-approvals/recovery-preview','dm-approvals/recover','dm-approvals']){
  const match=server.match(new RegExp("req.method === 'POST' && path === '/api/bili-duty/"+route+"'\\) \\{([\\s\\S]*?)\\n    \\}"));
  assert.ok(match,route);assert.match(match[1],/sendJson\(res,403/);assert.doesNotMatch(match[1],/dmAutoreply\./);
 }
 assert.doesNotMatch(server,/fetchApprovalHistory:/);
 assert.doesNotMatch(page,/id="dm-recovery-search"/);assert.doesNotMatch(client,/补录到待审核/);
});
