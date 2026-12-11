import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createOwnerTodoEngine} from '../lib/owner-todos.mjs'
import {createOwnerTodoFollowup} from '../lib/owner-todo-followup.mjs'
import {intakeAiReadProposal} from '../lib/social-todo-intake.mjs'
import {receiveRecommendations} from '../lib/video-recommendations.mjs'
const BV='BV1abc234567',UID='123456789',UID2='222333444',T=Date.parse('2026-11-02T12:00:00Z')
const conf=()=>({masterEnabled:true,dmWatch:true,dmMode:'both',ownerTodoCompletionFollowupEnabled:true,socialTodoCompletionFollowupEnabled:true,dmOwnerUid:'999888777'})
const space=async fn=>{const dir=mkdtempSync(join(tmpdir(),'df-unified-followup-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
const task=(id,channel,uid=UID)=>({id,type:'watch_video',bvid:BV,title:'已核实的视频',sourceKey:'recommendation:'+BV,
  origin:{kind:channel==='comment'?'bilibili-comment':'bilibili-dm',uid,messageId:uid+':req-'+id,
    commentBvid:channel==='comment'?BV:'',commentRpid:channel==='comment'?123456:0,commentRoot:0}})
test('普通私信提出并被接受的视频任务：原私信回访，不能改到公开评论',()=>space(async dir=>{
  const sent=[],f=createOwnerTodoFollowup({chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。'}),dataDir:dir,getConfig:conf,now:()=>T,hourOf:()=>12,
    chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。',channel:'comment',familiar:true}),send:async r=>{sent.push(r);return {ok:true}}})
  assert.equal(f.queue(task('A','dm'),{ok:true}).queued,true)
  assert.equal((await f.tick()).status,'sent');assert.equal(sent.length,1);assert.equal(sent[0].channel,'dm')
  assert.equal((await f.tick()).skipped,'empty')
}))
test('评论请求在原楼层回复之前必须再次核实原作者UID',()=>space(async dir=>{
  let calls=0
  const f=createOwnerTodoFollowup({chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。'}),dataDir:dir,getConfig:conf,now:()=>T,hourOf:()=>12,
    verifyComment:async()=>false,send:async()=>{calls++;return {ok:true}}})
  f.queue(task('A','comment'),{ok:true})
  assert.equal((await f.tick()).skipped,'原评论核验失败');assert.equal(calls,0)
  assert.equal(f.status().recent[0].status,'blocked')
}))
test('评论区请求保持原地回访；熟人仅获独立许可后才能转私信',()=>space(async dir=>{
  const send=[];let verified=0
  const f=createOwnerTodoFollowup({chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。'}),dataDir:dir,getConfig:conf,now:()=>T,hourOf:()=>12,
    chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。',channel:'dm',familiar:true}),
    canContact:r=>r.crossChannel?{blocked:true,reason:'没有私信许可'}:{blocked:false},
    verifyComment:async()=>{verified++;return true},send:async r=>{send.push(r);return {ok:true}}})
  f.queue(task('A','comment'),{ok:true})
  assert.equal((await f.tick()).status,'sent');assert.equal(send[0].channel,'comment')
  assert.equal(send[0].commentBvid,BV);assert.equal(send[0].commentRpid,123456);assert.equal(verified,1)
}))
test('评论区熟人已有独立私信授权，鱼鱼可自主选择私信',()=>space(async dir=>{
  const sent=[],f=createOwnerTodoFollowup({chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。'}),dataDir:dir,getConfig:conf,now:()=>T,hourOf:()=>12,
    chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。',channel:'dm',familiar:true}),
    canContact:()=>({blocked:false}),verifyComment:()=>{throw Error('私信无须读评论发送，但不能失去原消息凭证')},
    send:async r=>{sent.push(r);return {ok:true}}})
  f.queue(task('A','comment'),{ok:true})
  assert.equal((await f.tick()).status,'sent');assert.equal(sent[0].channel,'dm')
}))
test('同一个公开视频由两位不同 UID 推荐：两个来源都保留，分日可分别回访',()=>space(async dir=>{
  const e=createOwnerTodoEngine({dataDir:dir,now:()=>T}),sent=[]
  e.syncRecommendations([{bvid:BV,uid:UID,messageId:'one',at:T,source:'B站私信分享',accepted:true},
    {bvid:BV,uid:UID2,messageId:'two',at:T,source:'B站私信分享',accepted:true}],{requireAccepted:true})
  const item=e.list()[0]
  assert.equal(item.recommendationSources.length,2)
  let t=T
  const f=createOwnerTodoFollowup({chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。'}),dataDir:dir,getConfig:conf,now:()=>t,hourOf:()=>12,send:async r=>{sent.push(r.uid);return {ok:true}}})
  assert.equal(f.queue(item,{ok:true}).added,2)
  await f.tick();t+=DAY;await f.tick()
  assert.deepEqual(new Set(sent),new Set([UID,UID2]))
}))
test('社交 AI 接受的公开视频搜索待办仍需统一意愿 gate，并保留评论原定位',()=>space(async dir=>{
  const e=createOwnerTodoEngine({dataDir:dir,now:()=>T})
  const text='我最近对无人机挺有兴趣，鱼鱼有空可以了解一下'
  const row={incoming:true,senderUid:UID,messageId:'123:c101',timestampMs:T,text,bvid:BV,rpid:998877,root:0}
  const suggestedTodo={type:'search_videos',topic:'无人机',evidence:text}
  assert.equal(intakeAiReadProposal({row,channel:'comment',todoDisposition:'accept',suggestedTodo,currentMessages:[text],decide:()=>({decision:'refuse'}),todos:e,now:()=>T}).accepted,false)
  assert.equal(e.list().length,0)
  assert.equal(intakeAiReadProposal({row,channel:'comment',todoDisposition:'accept',suggestedTodo,currentMessages:[text],decide:()=>({decision:'allow'}),todos:e,now:()=>T}).accepted,true)
  assert.equal(e.list()[0].origin.commentRpid,998877)
  assert.equal(e.list()[0].origin.commentBvid,BV)
}))
test('评论缺少原评论ID时不得创建任意公开回访',()=>space(async dir=>{
  const f=createOwnerTodoFollowup({chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。'}),dataDir:dir,getConfig:conf,now:()=>T,hourOf:()=>12,send:()=>{throw Error('not sent')}})
  const original=task('A','comment');delete original.origin.commentRpid
  assert.equal(f.queue(original,{ok:true}).queued,false)
  assert.equal(f.status().pending,0)
}))
test('平台回执不确定必须冻结，不得自动重发',()=>space(async dir=>{
  let attempts=0
  const f=createOwnerTodoFollowup({chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。'}),dataDir:dir,getConfig:conf,now:()=>T,hourOf:()=>12,send:()=>{attempts++;return {ok:false}}})
  f.queue(task('A','dm'),{ok:true})
  assert.equal((await f.tick()).status,'uncertain')
  assert.equal((await f.tick()).skipped,'empty');assert.equal(attempts,1)
}))
test('旧版本 pending 回访记录保持原始 UID，不猜测评论来源',()=>space(async dir=>{
  writeFileSync(join(dir,'owner-todo-followups.json'),JSON.stringify({version:1,items:[{taskId:'old',uid:'999888777',bvid:BV,title:'旧视频',topic:'',at:T,status:'pending',reason:''}],lastSentAt:0}))
  let actual=[];const f=createOwnerTodoFollowup({chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。'}),dataDir:dir,getConfig:conf,now:()=>T,hourOf:()=>12,send:async r=>{actual.push(r);return {ok:true}}})
  assert.equal((await f.tick()).status,'sent');assert.equal(actual[0].channel,'dm')
  assert.equal(f.status().recent[0].status,'sent')
}))
test('鱼鱼有权延期或拒绝回访，任务成功不代表必须发送',()=>space(async dir=>{
  let attempts=0,t=T
  const f=createOwnerTodoFollowup({chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。'}),dataDir:dir,getConfig:conf,now:()=>t,hourOf:()=>12,
    chooseReply:()=>({decision:'defer',voluntary:true}),send:()=>{attempts++;return {ok:true}}})
  f.queue(task('A','dm'),{ok:true})
  assert.equal((await f.tick()).skipped,'鱼鱼选择延期')
  assert.equal(f.status().pending,1)
  assert.equal((await f.tick()).skipped,'鱼鱼选择延期，等待下次考虑')
  t+=6*3600_000;assert.equal((await f.tick()).skipped,'鱼鱼选择延期')
  assert.equal(attempts,0)
}))
const DAY=86400000

for(const changed of ['account','owner','evidence','source','contact'])test('回访派发前 '+changed+' 失效不发送并释放原意愿',()=>space(async dir=>{
 let cfg={...conf(),accountTag:'a',accountEpoch:1},live=true,sends=0,released=0
 const proof={id:'one'},original=task('A','dm')
 const file=join(dir,'owner-todo-followups.json')
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:()=>cfg,now:()=>T,hourOf:()=>12,
  chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。',lifeWillingnessProof:proof,validateEvidence:()=>live}),
  canContact:()=>{if(changed==='account')cfg={...cfg,accountEpoch:2};if(changed==='owner')cfg={...cfg,dmOwnerUid:'777'};if(changed==='evidence')live=false;
   if(changed==='source'){const d=JSON.parse(readFileSync(file,'utf8'));d.items[0].uid=UID2;writeFileSync(file,JSON.stringify(d))}
   return changed==='contact'?{blocked:true}:true},
  releaseDecision:p=>{assert.equal(p,proof);released++},send:()=>{sends++;return {ok:true}}})
 f.queue(original,{ok:true});await f.tick();assert.equal(sends,0);assert.equal(released,1)
}))
test('已提交回访换号仍结算真实旧回执，不向新账号投影或重复发送',()=>space(async dir=>{
 let cfg={...conf(),accountTag:'a',accountEpoch:1},sends=0,projected=0
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:()=>cfg,now:()=>T,hourOf:()=>12,
  chooseReply:()=>({decision:'reply',text:'我发现了一些相关公开视频资料，还有几处细节想慢慢弄清楚。'}),
  send:({isCurrent})=>{assert.equal(isCurrent(),true);sends++;cfg={...cfg,accountEpoch:2};assert.equal(isCurrent(),false);return {ok:true}},onSent:()=>projected++})
 f.queue(task('A','dm'),{ok:true});assert.equal((await f.tick()).status,'sent');assert.equal(projected,0)
 assert.equal((await f.tick()).skipped,'empty');assert.equal(sends,1)
}))


test('统一候选预检枚举全部到期来源，不调用模型、不记延期、不改账本、不暴露私下来源',()=>space(async dir=>{
  let cfg={...conf(),accountTag:'a',accountEpoch:1},calls=0,sends=0
  const f=createOwnerTodoFollowup({dataDir:dir,getConfig:()=>cfg,now:()=>T,hourOf:()=>12,
    chooseReply:()=>{calls++;return {decision:'reply',text:'真实资料已经查到。'}},send:()=>{sends++;return {ok:false}}})
  f.queue(task('A','dm',UID),{ok:true});f.queue(task('B','comment',UID2),{ok:true})
  const file=join(dir,'owner-todo-followups.json'),before=readFileSync(file)
  const candidates=f.listCandidates();assert.equal(candidates.length,2);assert.equal(new Set(candidates.map(x=>x.id)).size,2)
  for(const row of candidates){assert.deepEqual(Object.keys(row).sort(),['channel','id','social']);assert.match(row.id,/^[a-f0-9]{64}$/)}
  assert.deepEqual(f.listCandidates(),candidates);assert.deepEqual(readFileSync(file),before);assert.equal(calls,0);assert.equal(sends,0)
  cfg={...cfg,socialTodoCompletionFollowupEnabled:false};assert.deepEqual(f.listCandidates(),[])
  cfg={...cfg,socialTodoCompletionFollowupEnabled:true,accountEpoch:2};assert.notDeepEqual(f.listCandidates().map(x=>x.id),candidates.map(x=>x.id))
  assert.equal((await f.tick()).status,'uncertain');assert.equal(sends,1)
  assert.equal(f.listCandidates().length,1);assert.equal(calls,1)
  const after=readFileSync(file);f.listCandidates();assert.deepEqual(readFileSync(file),after)
}))

test('统一候选预检保持自主延期、技术等待、静默、锁和未知外发原门禁',()=>space(async dir=>{
  let cfg={...conf(),accountTag:'a',accountEpoch:1},t=T,hour=12
  const f=createOwnerTodoFollowup({dataDir:dir,getConfig:()=>cfg,now:()=>t,hourOf:()=>hour,
    chooseReply:()=>({decision:'defer',voluntary:true}),send:()=>{throw Error('not sent')}})
  f.queue(task('A','dm'),{ok:true});assert.equal(f.listCandidates().length,1)
  assert.equal((await f.tick()).skipped,'鱼鱼选择延期');assert.equal(f.listCandidates().length,0)
  t+=6*3600_000;assert.equal(f.listCandidates().length,1)
  hour=23;assert.deepEqual(f.listCandidates(),[]);hour=12
  writeFileSync(join(dir,'owner-todo-followup.lock'),'held');assert.deepEqual(f.listCandidates(),[])
  rmSync(join(dir,'owner-todo-followup.lock'));assert.equal(f.listCandidates().length,1)
  const file=join(dir,'owner-todo-followups.json'),d=JSON.parse(readFileSync(file,'utf8'));d.items[0].status='sending';writeFileSync(file,JSON.stringify(d))
  const before=readFileSync(file);assert.deepEqual(f.listCandidates(),[]);assert.deepEqual(readFileSync(file),before)
}))


test('selected opaque candidate resolves exact row, stale context cannot fall through to another contact',()=>space(async dir=>{
 let cfg={...conf(),accountTag:'a',accountEpoch:1},chosen=[],calls=0
 const f=createOwnerTodoFollowup({dataDir:dir,getConfig:()=>cfg,now:()=>T,hourOf:()=>12,
   chooseReply:({uid})=>{chosen.push(uid);return {decision:'defer',voluntary:true}},send:()=>{calls++;throw Error('not sent')}})
 f.queue(task('A','dm',UID),{ok:true});f.queue(task('B','comment',UID2),{ok:true})
 const first=f.listCandidates(),target=first.find(x=>x.channel==='comment')
 assert.ok(target);const file=join(dir,'owner-todo-followups.json'),before=readFileSync(file)
 cfg={...cfg,accountEpoch:2};assert.equal((await f.tick({candidateId:target.id})).skipped,'life-read-scope-changed')
 assert.deepEqual(readFileSync(file),before);assert.deepEqual(chosen,[])
 const current=f.listCandidates().find(x=>x.channel==='comment');assert.notEqual(current.id,target.id)
 const d=JSON.parse(readFileSync(file,'utf8'));d.items.find(x=>x.channel==='comment').title='不同的原请求';writeFileSync(file,JSON.stringify(d))
 assert.equal((await f.tick({candidateId:current.id})).skipped,'life-read-scope-changed');assert.deepEqual(chosen,[])
 let next=f.listCandidates().find(x=>x.channel==='comment');assert.notEqual(next.id,current.id)
 const changed=JSON.parse(readFileSync(file,'utf8'));changed.items.find(x=>x.channel==='comment').commentRpid=98765;writeFileSync(file,JSON.stringify(changed))
 assert.equal((await f.tick({candidateId:next.id})).skipped,'life-read-scope-changed');assert.deepEqual(chosen,[])
 next=f.listCandidates().find(x=>x.channel==='comment')
 assert.equal((await f.tick({candidateId:next.id})).skipped,'鱼鱼选择延期');assert.deepEqual(chosen,[UID2]);assert.equal(calls,0)
 assert.equal(f.listCandidates().length,1)
}))

test('普通 Life Planner 选中的回访候选精确进入原事务；不再另起意愿投票',()=>space(async dir=>{
  let captured=null,sends=0
  const f=createOwnerTodoFollowup({dataDir:dir,getConfig:conf,now:()=>T,hourOf:()=>12,
    chooseReply:args=>{captured=args;return {decision:'defer',voluntary:false,modelInvoked:false}},
    send:async()=>{sends++;return {ok:true}}})
  f.queue(task('shared','dm'),{ok:true})
  const candidate=f.listCandidates()[0]
  assert.ok(candidate)
  const result=await f.tick({candidateId:candidate.id,plannerSelected:true,plannerReason:'同一次生活选择',isCurrent:()=>true})
  assert.equal(result.decision,'defer')
  assert.equal(captured.plannerSelected,true)
  assert.equal(captured.candidateId,candidate.id)
  assert.equal(captured.plannerReason,'同一次生活选择')
  assert.equal(sends,0)
  assert.equal(f.status().recent[0].lastDecisionMode,'shared-planner')
}))

test('Planner 选择过期时不调用回访表达模型、不改变原待回访记录',()=>space(async dir=>{
  let chosen=0,sends=0
  const f=createOwnerTodoFollowup({dataDir:dir,getConfig:conf,now:()=>T,hourOf:()=>12,
    chooseReply:()=>{chosen++;return {decision:'reply',text:'不应调用'}},send:async()=>{sends++;return {ok:true}}})
  f.queue(task('stale','dm'),{ok:true})
  const candidate=f.listCandidates()[0],before=readFileSync(join(dir,'owner-todo-followups.json'))
  const result=await f.tick({candidateId:candidate.id,plannerSelected:true,isCurrent:()=>false})
  assert.equal(result.skipped,'life-read-scope-changed')
  assert.equal(chosen,0);assert.equal(sends,0)
  assert.deepEqual(readFileSync(join(dir,'owner-todo-followups.json')),before)
}))
