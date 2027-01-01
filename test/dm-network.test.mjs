import test from 'node:test';
import assert from 'node:assert/strict';
import { listSessions, fetchMsgs, fetchMsgsPage, readNewSessions, readPrivateUnreadCounts, readInteractionUnreadCounts, readOwnerConversation } from '../lib/dm.mjs';
import {executeMainSessionPrivateRead,executeMainSessionOwnerWrite,projectPrivateReadForRole,projectBoundPrivateReadForRole} from '../lib/life-agent-read-runtime.mjs';
import {createLifeWillingness} from '../lib/life-willingness.mjs';
import {resolveSessionDmTarget} from '../lib/manual-dm-contact.mjs';
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('私信只读请求遇到瞬时网络失败会重试一次', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) {
      const cause = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      throw new TypeError('fetch failed', { cause });
    }
    return { status: 200, json: async () => ({ code: 0, data: { session_list: [] } }) };
  };
  try {
    const rows = await listSessions({ sessdata: 'test', bili_jct: 'test', buvid3: 'test', dedeuserid: 1 });
    assert.deepEqual(rows, []);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = original; }
});

test('私信网络错误包含目标主机与底层错误码，不再只显示 fetch failed', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    const cause = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:7890'), { code: 'ECONNREFUSED' });
    throw new TypeError('fetch failed', { cause });
  };
  try {
    await assert.rejects(
      listSessions({ sessdata: 'test', bili_jct: 'test', buvid3: 'test', dedeuserid: 1 }),
      /host=api\.vc\.bilibili\.com.*ECONNREFUSED/
    );
  } finally { globalThis.fetch = original; }
});


test('主人指定私信读取复用真实正文解析，返回方向且不暴露凭据',async()=>{
 const original=globalThis.fetch;let calls=0
 globalThis.fetch=async(url,opts)=>{calls++;assert.match(url,/talker_id=42&session_type=1&size=10/);assert.equal(opts.method,undefined);return {status:200,json:async()=>({code:0,data:{messages:[{msg_type:1,sender_uid:42,timestamp:2,msg_key:2,content:JSON.stringify({content:'老大的真实中文私信'})},{msg_type:1,sender_uid:7,timestamp:1,msg_key:1,content:JSON.stringify({content:'鱼鱼你好'})}]}})}}
 try{const cred={sessdata:'private-test',dedeuserid:7};const args={talker_uid:'42',confirm:true};const deps={accountUid:'7',isCurrent:()=>true,chooseRead:({read})=>read(),readConversation:(uid,limit)=>fetchMsgs(cred,uid,limit)}
 const result=await readOwnerConversation(args,deps);assert.equal(result.ok,true);assert.deepEqual(result.messages.map(x=>[x.direction,x.text]),[['outgoing','鱼鱼你好'],['incoming','老大的真实中文私信']]);assert.doesNotMatch(JSON.stringify(result),/private-test/);assert.equal(calls,1)
 for(const bad of [{talker_uid:'42'},{...args,talker_uid:'7'},{...args,talker_uid:'9007199254740993'},{...args,limit:21}])assert.equal((await readOwnerConversation(bad,deps)).ok,false)
 assert.equal((await readOwnerConversation(args,{...deps,isCurrent:()=>false})).ok,false);assert.equal(calls,1)
 let current=true;const stale=await readOwnerConversation(args,{...deps,isCurrent:()=>current,readConversation:async()=>{current=false;return result.messages}});assert.equal(stale.ok,false);assert.equal(stale.messages,undefined)
 const deferred=await readOwnerConversation(args,{...deps,readConversation:async()=>{throw Object.assign(Error('private'),{name:'BiliReadDeferredError',retryAt:123})}});assert.equal(deferred.deferred,true);assert.equal(deferred.retryAt,123);assert.equal(deferred.messages,undefined)
 }finally{globalThis.fetch=original}
})

// Real Life willingness engine, fake model and transport; no live platform I/O.
test('主 Session 私信披露必须先取得原 Life 的一次性意愿，拒绝与技术失败不读取正文',async t=>{
 const home=mkdtempSync(join(tmpdir(),'main-private-choice-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 let current=true,chosen=false,reads=0,models=0,completed=0,answer='skip',prompt='',onModel=()=>{},onRead=()=>{}
 const actor=createLifeWillingness({dataDir:home,getAccountTag:()=> 'a'.repeat(16),getContext:()=>({voice:'鱼鱼可以拒绝',world:{},experience:{}}),
   invokeModel:async p=>{models++;prompt=p;onModel();if(answer==='error')throw Error('offline');return JSON.stringify({action:answer,candidateId:'private-read',reason:'自己的决定'})},
   onVerifiedAction:()=>completed++})
 const claim=()=>{if(chosen)return false;chosen=true;return true}
 const readConversation=async()=>{reads++;onRead();return [{fromMe:false,text:'第三方私密正文',ts:1}]}
 const request='请把 UID 42 的私信告诉我';const args={talker_uid:'42',limit:10,confirm:true}
 const deps={isCurrent:()=>current,accountUid:'7',readConversation,chooseRead:({uid,limit,read})=>executeMainSessionPrivateRead({willingness:actor,isCurrent:()=>current,claim,request,uid,limit,read})}
 assert.equal((await readOwnerConversation(args,{...deps,chooseRead:undefined})).reason,'life-private-read-unavailable')
 assert.equal((await readOwnerConversation({...args,confirm:false},deps)).ok,false);assert.equal(models,0)
 const refused=await readOwnerConversation(args,deps);assert.equal(refused.reason,'life-private-read-declined');assert.equal(refused.lifeAction,'skip');assert.equal(refused.messages,undefined);assert.equal(reads,0);assert.match(prompt,/隐私/);assert.ok(prompt.includes(request));assert.doesNotMatch(prompt,/第三方私密正文/)
 assert.equal((await readOwnerConversation({...args,limit:20},deps)).reason,'life-private-read-already-considered');assert.equal(models,1)
 chosen=false;answer='defer';assert.equal((await readOwnerConversation(args,deps)).reason,'life-private-read-deferred');assert.equal(reads,0)
 chosen=false;answer='error';assert.equal((await readOwnerConversation(args,deps)).reason,'life-private-read-unavailable');assert.equal(reads,0)
 chosen=false;answer='act';onModel=()=>{current=false};assert.equal((await readOwnerConversation(args,deps)).ok,false);assert.equal(reads,0)
 current=true;chosen=false;onModel=()=>{};onRead=()=>{current=false};assert.equal((await readOwnerConversation(args,deps)).messages,undefined);assert.equal(reads,1)
 current=true;chosen=false;onRead=()=>{};const accepted=await readOwnerConversation(args,deps);assert.equal(accepted.ok,true);assert.equal(accepted.messages[0].text,'第三方私密正文');assert.equal(reads,2);assert.equal(completed,0,'私信读取不可生成社交发送经历或继续行动')
 for(const f of readdirSync(home).filter(x=>x.endsWith('.json'))){const stored=readFileSync(join(home,f),'utf8');assert.ok(!stored.includes(request));assert.ok(!stored.includes('第三方私密正文'))}
})

test('私信意愿票据绑定准确联系人和范围、一次使用，不能混入其他 Life 机会',async t=>{
 const home=mkdtempSync(join(tmpdir(),'main-private-proof-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 const prompts=[];const actor=createLifeWillingness({dataDir:home,getAccountTag:()=> 'a'.repeat(16),getContext:()=>({voice:'鱼鱼',world:{}}),opportunityWindowMs:15,
   invokeModel:async p=>{prompts.push(p);return JSON.stringify({action:'act',candidateId:JSON.parse(p.match(/这轮候选：([^\n]+)/)[1])[0].id,reason:'愿意'})}})
 const target={tool:'bili_read_dm',uid:'42',limit:10}
 const a=actor.decide({scene:'main',trigger:'main-session-private-read',sourceKey:'private:one',isCurrent:()=>true,candidates:[{id:'private-read',kind:'session_private_read',label:'只读指定私信'}],evidence:{sessionPrivateRead:{...target,request:'私密主人请求'}}},{queueIfBusy:true})
 const b=actor.decide({scene:'main',trigger:'public-video',sourceKey:'public:one',candidates:[{id:'public-read',kind:'explore_video',label:'公开观察'}]},{queueIfBusy:true})
 const choice=await a;assert.equal(choice.ok,true);assert.equal(actor.verify(choice.proof,'session_private_read',{...target,uid:'43'}).ok,false);assert.equal(actor.verify(choice.proof,'session_private_read',{...target,limit:20}).ok,false);assert.equal(actor.verify(choice.proof,'explore_video').ok,false)
 assert.equal(actor.verify(choice.proof,'session_private_read',target).ok,true);assert.equal(actor.verify(choice.proof,'session_private_read',target).ok,false);actor.receipt(choice.proof,{status:'verified'});assert.equal(actor.verify(choice.proof,'session_private_read',target).ok,false)
 const other=await b;assert.equal(other.ok,true);actor.receipt(other.proof,{status:'not-sent'});assert.equal(prompts.length,2);assert.doesNotMatch(prompts[1],/私密主人请求/)
})


test('切换账号撤销私信读取，原只读意愿安全释放，不将旧正文交付新账号',async t=>{
 const home=mkdtempSync(join(tmpdir(),'main-private-switch-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 let scope='a'.repeat(16),reads=0;const first=scope
 const actor=createLifeWillingness({dataDir:home,getAccountTag:()=>scope,getContext:()=>({voice:'鱼鱼'}),invokeModel:async()=>JSON.stringify({action:'act',candidateId:'private-read',reason:'愿意'})})
 const result=await executeMainSessionPrivateRead({willingness:actor,isCurrent:()=>scope===first,claim:()=>true,request:'查看 UID 42 的私信',uid:'42',limit:10,read:async()=>{reads++;scope='b'.repeat(16);return {ok:true,messages:['旧账号私信']}}})
 assert.equal(result.ok,false);assert.equal(result.messages,undefined);assert.equal(reads,1)
 scope=first;assert.equal(actor.status().admission.held,false)
 const denied=await executeMainSessionPrivateRead({willingness:{decide:async()=>({ok:true,candidateId:'private-read',proof:{}}),verify:()=>({ok:true}),receipt:()=>({ok:false})},isCurrent:()=>true,claim:()=>true,uid:'42',limit:10,read:async()=>({ok:true,messages:['不应交付']})})
 assert.equal(denied.ok,false);assert.equal(denied.messages,undefined)
})

// Generic disclosure retains the same exact, process-local, one-use proof as DM.
test('dev70 generic private target binds tool and exact parameters, disallows aliases and unregistered targets',async t=>{
 const {registeredLifeTool}=await import('../lib/life-agent-read-runtime.mjs')
 const home=mkdtempSync(join(tmpdir(),'generic-private-proof-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 const actor=createLifeWillingness({dataDir:home,getAccountTag:()=> 'a'.repeat(16),getContext:()=>({voice:'鱼鱼'}),invokeModel:async()=>JSON.stringify({action:'act',candidateId:'private-read',reason:'愿意'})})
 assert.equal(registeredLifeTool('main-session','bili_read_dm').disclosure,'private');assert.equal(registeredLifeTool('main-session','bili_search').disclosure,undefined);assert.equal(registeredLifeTool('social','bili_read_dm'),null)
 const target={tool:'dafeiyu_life_recall',args:{query:'视频细节',detail_start_ms:0,detail_end_ms:20000}}
 const choice=await actor.decide({scene:'main',trigger:'main-session-private-read',sourceKey:'private:exact',isCurrent:()=>true,candidates:[{id:'private-read',kind:'session_private_read',label:'同意读取具体回忆'}],evidence:{sessionPrivateRead:target}},{queueIfBusy:true})
 assert.equal(choice.ok,true)
 for(const changed of [{...target,args:{...target.args,detail_end_ms:30000}},{...target,tool:'dafeiyu_memory_recall'},{...target,tool:'bili_search'}])assert.equal(actor.verify(choice.proof,'session_private_read',changed).ok,false)
 assert.equal(actor.verify(choice.proof,'session_private_read',{tool:target.tool,args:{detail_end_ms:20000,query:'视频细节',detail_start_ms:0}}).ok,true)
 assert.equal(actor.verify(choice.proof,'session_private_read',target).ok,false);actor.receipt(choice.proof,{status:'verified'})
 let reads=0;const read=async args=>{reads++;assert.deepEqual(args,{media_id:123,page:2});return {medias:['原接口未带 ok 字段的正常返回']}}
 const result=await executeMainSessionPrivateRead({willingness:actor,isCurrent:()=>true,claim:()=>true,tool:'bili_favorite_content',args:{page:2,media_id:123},read})
 assert.equal(result.medias.length,1);assert.equal(reads,1)
 assert.equal((await executeMainSessionPrivateRead({willingness:actor,isCurrent:()=>true,claim:()=>true,tool:'bili_search',args:{keyword:'公开'},read})).ok,false);assert.equal(reads,1)
 const blocked=await executeMainSessionPrivateRead({willingness:{decide:async()=>({ok:true,candidateId:'private-read',proof:{}}),verify:()=>({ok:true}),receipt:()=>({ok:false})},isCurrent:()=>true,claim:()=>true,tool:'bili_received_replies',args:{},read:async()=>({error:'不应交付的正文'})})
 assert.equal(blocked.ok,false);assert.doesNotMatch(JSON.stringify(blocked),/不应交付/)
})


test('dev78 role presentation retains genuine choice but omits internal reason and arbitrary prose',()=>{
 const raw={ok:false,reason:'life-private-read-declined',lifeAction:'skip',message:'内部检查',private:'secret'}
 const view=projectPrivateReadForRole(raw);assert.equal(view.choice,'prefer-not-to-share');assert.doesNotMatch(JSON.stringify(view),/life-private-read|内部检查|secret/)
 assert.equal(projectPrivateReadForRole(raw,'work').choice,'unavailable');assert.doesNotMatch(JSON.stringify(projectPrivateReadForRole(raw,'work')),/内部检查|secret/)
 assert.equal(projectPrivateReadForRole({ok:false,reason:'life-private-read-deferred',lifeAction:'defer'}).choice,'not-now')
 assert.equal(projectPrivateReadForRole({ok:false,reason:'life-private-read-declined',lifeAction:'blocked'}).choice,'unavailable')
 assert.equal(projectPrivateReadForRole({ok:false,reason:'dm-read-failed',error:'401'}).choice,'unavailable')
 assert.equal(projectPrivateReadForRole({ok:false,reason:'contact-needs-clarification',suggestedName:'老大'}).suggestedName,'老大')
 assert.equal(projectPrivateReadForRole({ok:false,reason:'invalid-detail-selector'}).reason,'invalid-detail-selector')
 const success={ok:true,messages:[{text:'实际正文'}]};assert.equal(projectPrivateReadForRole(success),success)
 assert.equal(projectPrivateReadForRole({ok:false,reason:'life-private-read-declined',lifeAction:'skip'},'life').choice,'prefer-not-to-share')
})


test('dev78 resolved owner and configured alias enter the original precise willingness gate; work is not a bypass',async t=>{
 const home=mkdtempSync(join(tmpdir(),'dev78-private-resolved-'));t.after(()=>rmSync(home,{recursive:true,force:true}));let reads=0,models=0,answer='skip',current=true,request='查看我和你的私信'
 const actor=createLifeWillingness({dataDir:home,getAccountTag:()=> 'a'.repeat(16),getContext:()=>({voice:'鱼鱼'}),invokeModel:async()=>{models++;return JSON.stringify({action:answer,candidateId:'private-read',reason:'自主选择'})}})
 const resolve=contact=>resolveSessionDmTarget({request,contact,ownerUid:'42',accountUid:'7',runtimeDir:home,roster:[{uid:'43',name:'老大'}]})
 const run=async contact=>{const target=resolve(contact);if(!target.ok)return target;return readOwnerConversation({talker_uid:target.uid,limit:10,confirm:true},{accountUid:'7',isCurrent:()=>current&&resolve(contact).uid===target.uid,readConversation:async uid=>{reads++;return [{fromMe:false,text:'仅在同意后读取 '+uid}]},chooseRead:({uid,limit,read})=>executeMainSessionPrivateRead({willingness:actor,isCurrent:()=>current&&resolve(contact).uid===target.uid,claim:()=>true,request,uid,limit,read})})}
 const refusal=await run('owner');assert.equal(refusal.lifeAction,'skip');assert.equal(models,1);assert.equal(reads,0);assert.equal(projectPrivateReadForRole(refusal,'life').choice,'prefer-not-to-share')
 request='看看老大的私信';answer='act';const result=await run('老大');assert.equal(result.ok,true);assert.equal(result.talker_uid,'43');assert.equal(reads,1)
 request='看看陌生人的私信';assert.equal((await run('陌生人')).ok,false);assert.equal(models,2);assert.equal(reads,1)
 current=false;request='看看我和你的私信';assert.equal((await run('owner')).ok,false);assert.equal(reads,1)
})


test('dev144 both current owner modes receive role facts and bounded diagnostics, never raw failure receipts',()=>{
 const raw={ok:false,reason:'life-private-read-declined',lifeAction:'skip',message:'PRIVATE_DEV79_INTERNAL'}
 let live=true;const turn=Object.assign(()=>live,{mode:'work'})
 assert.equal(projectBoundPrivateReadForRole(raw,turn).choice,'unavailable');assert.equal(projectBoundPrivateReadForRole(raw,turn).ownerDiagnostic.reason,'life-private-read-declined');assert.doesNotMatch(JSON.stringify(projectBoundPrivateReadForRole(raw,turn)),/PRIVATE_DEV79_INTERNAL/)
 live=false;const stale=projectBoundPrivateReadForRole(raw,turn);assert.equal(stale.choice,'unavailable');assert.doesNotMatch(JSON.stringify(stale),/PRIVATE_DEV79_INTERNAL|life-private-read/)
 const missing=projectBoundPrivateReadForRole(raw,null);assert.equal(missing.choice,'prefer-not-to-share');assert.doesNotMatch(JSON.stringify(missing),/PRIVATE_DEV79_INTERNAL/)
 const throwing=Object.assign(()=>{throw Error('stale')},{mode:'work'});assert.equal(projectBoundPrivateReadForRole(raw,throwing).choice,'unavailable')
 const life=Object.assign(()=>true,{mode:'life'});assert.equal(projectBoundPrivateReadForRole(raw,life).choice,'prefer-not-to-share')
})


test('dev81 current ordinary owner receives bounded diagnostic without rejected body; stale and unverified do not',()=>{
 const raw={ok:false,reason:'life-private-read-declined',lifeAction:'skip',message:'PRIVATE_DEV81_ERROR',body:'PRIVATE_DEV81_BODY',cookie:'SECRET_DEV81'}
 let active=true;const turn=Object.assign(()=>active,{mode:'life'})
 const view=projectBoundPrivateReadForRole(raw,turn)
 assert.deepEqual(view.ownerDiagnostic,{status:'not-completed',reason:'life-private-read-declined',lifeAction:'skip'})
 assert.doesNotMatch(JSON.stringify(view),/PRIVATE_DEV81|SECRET_DEV81/)
 assert.equal(projectBoundPrivateReadForRole({...raw,reason:'ARBITRARY_SECRET'},turn).ownerDiagnostic.reason,'unclassified')
 const invalid=projectBoundPrivateReadForRole({ok:false,reason:'invalid-association-request'},turn);assert.equal(invalid.choice,'unavailable');assert.deepEqual(invalid.ownerDiagnostic,{status:'not-completed',reason:'invalid-association-request'});
 for(const reason of ['invalid-detail-target','invalid-detail-selector'])assert.equal(projectBoundPrivateReadForRole({ok:false,reason},turn).ownerDiagnostic.reason,reason)
 active=false;assert.equal(projectBoundPrivateReadForRole(raw,turn).ownerDiagnostic,undefined)
 assert.equal(projectBoundPrivateReadForRole(raw,null).ownerDiagnostic,undefined)
})


test('dev82 semantic DM admission: the actual Life model confirms target before issuing any disclosure proof',async t=>{
 const home=mkdtempSync(join(tmpdir(),'dev82-semantic-'));t.after(()=>rmSync(home,{recursive:true,force:true}));let reads=0,models=0,prompt='',answer={},live=true
 const actor=createLifeWillingness({dataDir:home,getAccountTag:()=> 'a'.repeat(16),getContext:()=>({voice:'鱼鱼'}),invokeModel:async p=>{models++;prompt=p;return JSON.stringify(answer)}})
 const run=async(request,contact='owner',previousRequest='')=>{
  const target=resolveSessionDmTarget({request,contact,ownerUid:'42',accountUid:'7',runtimeDir:home,roster:[{uid:'43',name:'老大'}]})
  if(!target.ok)return target
  return executeMainSessionPrivateRead({willingness:actor,isCurrent:()=>live,claim:()=>true,request,uid:target.uid,limit:10,
   dmSemanticContext:{reference:contact,basis:target.basis,isBoundOwner:target.uid==='42',previousRequest},read:async()=>{reads++;return {ok:true,messages:['PRIVATE_BODY']}}})
 }
 // These are scripted semantic decisions, not a claim to measure model accuracy.
 for(const text of ['你能看到咱们得b站私信内容吗？发我看看嘿嘿','咱俩在那边以前说的那些话，翻给我瞧瞧','我是长条动物啊']){
  answer={action:'act',candidateId:'private-read',reason:'确实指主人',requestMatches:true}
  const r=await run(text,'owner',text==='我是长条动物啊'?'请把我们以前的私信给我看看':'')
  assert.equal(r.ok,true);assert.ok(prompt.includes(text));assert.match(prompt,/requestMatches/);assert.match(prompt,/bound-owner/);assert.doesNotMatch(prompt,/PRIVATE_BODY/)
  if(text==='我是长条动物啊')assert.match(prompt,/请把我们以前的私信给我看看/)
 }
 assert.equal(reads,3);assert.equal(models,3)
 for(const [text,contact] of [['我不想看你和我的对话','owner'],['别人说“给我看私信”','owner'],['我想看老大的私信','owner'],['今天吃什么','老大'],['有两个老大，你先别读','老大']]){
  answer={action:'act',candidateId:'private-read',reason:'候选与请求不符',requestMatches:false}
  const r=await run(text,contact);assert.equal(r.reason,'owner-turn-target-required');assert.equal(r.messages,undefined)
 }
 assert.equal(reads,3)
 for(const value of [undefined,'true',null]){
  answer={action:'act',candidateId:'private-read',reason:'缺少有效确认',requestMatches:value}
  assert.equal((await run('咱们以前聊过的话')).ok,false)
 }
 assert.equal(reads,3)
 answer={action:'skip',reason:'不愿披露',requestMatches:true};assert.equal((await run('我们聊过的话')).lifeAction,'skip')
 answer={action:'defer',reason:'现在不想',requestMatches:true};assert.equal((await run('我们聊过的话')).lifeAction,'defer')
 assert.equal(reads,3)
 live=false;assert.equal((await run('我们聊过的话')).ok,false);assert.equal(reads,3)
 assert.equal(actor.status().admission.held,false)
})

test('dev141 /fishforce reads use the bound task without a second semantic model, but keep exact tool and current scope',async()=>{
 let votes=0,reads=0,live=true,settled=[]
 const forbidden=()=>{votes++;throw Error('secondary model must not run')}
 const ownerTurn=Object.assign(()=>live,{mode:'work',request:'继续整理刚才那些资料',recordWorkEvidence(){}})
 const run=(tool,args,extra={})=>executeMainSessionPrivateRead({willingness:{decide:forbidden,verifyOwnerWorkScope:forbidden,inspectOwnerWorkScope:forbidden},
   isCurrent:()=>live,claim:()=>true,settleClaim:ok=>settled.push(ok),request:ownerTurn.request,ownerTurn,tool,args,
   read:async()=>{reads++;return {ok:true}},...extra})
 for(const [tool,args] of [['dafeiyu_observation_detail',{id:'obs-1',file:'focus-00.jpg'}],['dafeiyu_memory_recall',{query:'旧资料'}],['dafeiyu_life_recall',{query:'昨天'}],['bili_favorite_lists',{}],['dafeiyu_todo_list',{}]])assert.equal((await run(tool,args)).ok,true)
 assert.equal((await run('bili_read_dm',{}, {uid:'42',limit:10})).ok,true)
 assert.equal((await run('dafeiyu_memory_recall',{query:'旧资料'},{willingness:null})).ok,true)
 assert.equal(votes,0);assert.equal(reads,7);assert.deepEqual(settled,Array(7).fill(true))
 assert.equal((await run('bili_video_like_manual',{})).ok,false)
 assert.equal((await run('bili_read_dm',{},{uid:'invalid',limit:10})).ok,false)
 assert.equal((await run('dafeiyu_memory_recall',{query:'旧资料'},{ownerTurn:Object.assign(()=>false,{mode:'work'})})).ok,false)
 assert.equal((await run('dafeiyu_memory_recall',{query:'旧资料'},{claim:()=>false})).ok,false)
 assert.equal(reads,7)
 const stale=await run('dafeiyu_memory_recall',{query:'旧资料'},{read:async()=>{reads++;live=false;return {ok:true,context:'PRIVATE'}}})
 assert.equal(stale.ok,false);assert.equal(stale.context,undefined);assert.equal(settled.at(-1),false)
 assert.equal((await run('dafeiyu_memory_recall',{query:'旧资料'})).ok,false);assert.equal(reads,8);assert.equal(votes,0)
})

test('dev135 ordinary mode makes one Life decision for a selected observation phase, then reuses it only for one exact detail',async t=>{
 let decisions=0,reads=0,phaseTargets=new Set(),phaseUsed=new Set(),live=true,secondAction='defer'
 const ownerTurn=Object.assign(()=>live,{mode:'life',request:'把刚刚那张图片重新发给我',
  grantObservationPhase:(tool,result)=>{if(tool!=='dafeiyu_recent_observations'||result?.ok!==true)return false;for(const row of result.rows||[])for(const image of row.images||[])phaseTargets.add(JSON.stringify([row.id,image.file]));return phaseTargets.size>0},
  consumeObservationPhase:target=>{const key=JSON.stringify([target?.args?.id||'',target?.args?.file||'']);if(phaseUsed.size||!phaseTargets.has(key)||!live)return false;phaseUsed.add(key);return true}})
 const willingness={decide:async()=>{decisions++;return decisions===1?{ok:true,candidateId:'private-read',proof:'proof-1'}:{ok:false,voluntary:true,action:secondAction}},
  verify:()=>({ok:true}),receipt:()=>({ok:true})}
 const list=await executeMainSessionPrivateRead({willingness,isCurrent:()=>live,claim:()=>true,settleClaim:()=>{},request:ownerTurn.request,ownerTurn,
  tool:'dafeiyu_recent_observations',args:{limit:4},read:async()=>{reads++;return {ok:true,rows:[{id:'obs-1',images:[{file:'focus-00.jpg'}]}]}}})
 assert.equal(list.ok,true);assert.equal(decisions,1);assert.equal(reads,1)
 const detail=await executeMainSessionPrivateRead({willingness,isCurrent:()=>live,claim:()=>true,settleClaim:()=>{},request:ownerTurn.request,ownerTurn,
  tool:'dafeiyu_observation_detail',args:{id:'obs-1',file:'focus-00.jpg'},read:async args=>{reads++;assert.equal(args.id,'obs-1');return {ok:true,id:args.id,file:args.file}}})
 assert.equal(detail.ok,true);assert.equal(decisions,1);assert.equal(reads,2)
 secondAction='defer'
 const other=await executeMainSessionPrivateRead({willingness,isCurrent:()=>live,claim:()=>true,settleClaim:()=>{},request:ownerTurn.request,ownerTurn,
  tool:'dafeiyu_observation_detail',args:{id:'obs-2',file:'focus-01.jpg'},read:async()=>{reads++;return {ok:true}}})
 assert.equal(other.lifeAction,'defer');assert.equal(decisions,2);assert.equal(reads,2)
})

test('dev135 ordinary Life-approved video-detail cursor pages reuse one exact private-read phase',async t=>{
 let decisions=0,reads=0,live=true,continuation=null
 const base={query:'回忆刚才的视频画面',detail_bvid:'BV1234567890',detail_start_ms:0,detail_end_ms:8000,detail_budget_bytes:4096}
 const withoutCursor=args=>{const row={...args};delete row.detail_cursor;delete row.detail_budget_bytes;return row}
 const ownerTurn=Object.assign(()=>live,{mode:'life',request:'回忆刚才的视频画面',
  grantRecallContinuation:(tool,target,result)=>{if(tool!=='dafeiyu_life_recall'||result?.ok!==true||!result.hasMore||!result.nextCursor)return false;continuation={base:withoutCursor(target.args),expected:result.nextCursor,pending:false,pages:0};return true},
  consumeRecallContinuation:target=>{if(!live||target?.tool!=='dafeiyu_life_recall'||!continuation||continuation.pending||continuation.pages>=12||target.args.detail_cursor!==continuation.expected||JSON.stringify(withoutCursor(target.args))!==JSON.stringify(continuation.base))return false;continuation.pending=true;return true},
  advanceRecallContinuation:(target,result)=>{if(!continuation?.pending)return false;continuation.pending=false;if(result?.ok&&result.hasMore&&result.nextCursor){continuation.expected=result.nextCursor;continuation.pages++;return true}continuation=null;return result?.ok===true}})
 const willingness={decide:async()=>{decisions++;return decisions===1?{ok:true,candidateId:'private-read',proof:'recall-proof'}:{ok:false,voluntary:true,action:'defer'}},verify:()=>({ok:true}),receipt:()=>({ok:true})}
 const first=await executeMainSessionPrivateRead({willingness,isCurrent:()=>live,claim:()=>true,settleClaim:()=>{},request:ownerTurn.request,ownerTurn,
  tool:'dafeiyu_life_recall',args:base,read:async args=>{reads++;assert.deepEqual(args,base);return {ok:true,recallPage:true,hasMore:true,nextCursor:'signed-cursor-1',fragments:[{content:'第一页'}]}}})
 assert.equal(first.ok,true);assert.equal(decisions,1);assert.equal(reads,1)
 const nextArgs={...base,detail_budget_bytes:8192,detail_cursor:'signed-cursor-1'}
 const second=await executeMainSessionPrivateRead({willingness,isCurrent:()=>live,claim:()=>true,settleClaim:()=>{},request:ownerTurn.request,ownerTurn,
  tool:'dafeiyu_life_recall',args:nextArgs,read:async args=>{reads++;assert.equal(args.detail_cursor,'signed-cursor-1');return {ok:true,recallPage:true,hasMore:false,fragments:[{content:'第二页'}]}}})
 assert.equal(second.ok,true);assert.equal(decisions,1);assert.equal(reads,2)
 const wrong=await executeMainSessionPrivateRead({willingness,isCurrent:()=>live,claim:()=>true,settleClaim:()=>{},request:ownerTurn.request,ownerTurn,
  tool:'dafeiyu_life_recall',args:{...base,detail_cursor:'unrelated-cursor'},read:async()=>{reads++;return {ok:true}}})
 assert.equal(wrong.lifeAction,'defer');assert.equal(decisions,2);assert.equal(reads,2)
})

test('dev135 /fishforce external writes skip Life willingness but verify exact task scope and actual dispatch receipt',async t=>{
 const home=mkdtempSync(join(tmpdir(),'dev135-work-write-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 let lifeVotes=0,scopeChecks=0,dispatches=0,live=true,match=true,settled=[]
 const actor=createLifeWillingness({dataDir:home,getAccountTag:()=> 'b'.repeat(16),getContext:()=>({voice:'鱼鱼'}),invokeModel:async prompt=>{
   scopeChecks++;assert.match(prompt,/外部写入必须核对动作、目标、接收者/);return JSON.stringify({matches:match})
 }})
 const args={bvid:'BV19SJi6VEj1',reason:'主人要求点赞'}
 const ownerTurn=Object.assign(()=>live,{mode:'work',writeRequest:'/fishforce 给 BV19SJi6VEj1 点赞',workEvidence:()=>[],claimWrite:()=>true,settleWrite:ok=>settled.push(ok)})
 const result=await executeMainSessionOwnerWrite({willingness:{...actor,decide:async()=>{lifeVotes++;throw Error('Life vote must not run')},verify:()=>{lifeVotes++;throw Error('Life proof must not run')},receipt:()=>{lifeVotes++;throw Error('Life receipt must not run')}},
  ownerTurn,isCurrent:()=>live,tool:'bili_video_like_manual',args,dispatch:async(tool,payload,{beforeDispatch})=>{
   assert.equal(tool,'bili_video_like_manual');assert.deepEqual(payload,args);assert.equal(beforeDispatch(tool,payload),true);dispatches++;return {ok:true,liked:true,bvid:args.bvid}
  }})
 assert.equal(result.ok,true);assert.equal(dispatches,1);assert.equal(scopeChecks,1);assert.equal(lifeVotes,0);assert.deepEqual(settled,[true])
 match=false;settled=[]
 const denied=await executeMainSessionOwnerWrite({willingness:actor,ownerTurn,isCurrent:()=>live,tool:'bili_video_like_manual',args,
  dispatch:async()=>{dispatches++;return {ok:true,liked:true,bvid:args.bvid}}})
 assert.equal(denied.reason,'owner-work-scope-mismatch');assert.equal(dispatches,1);assert.deepEqual(settled,[false])
})

test('dev135 work-scope verifier is not a Life vote and fails closed on malformed or stale output',async t=>{
 const home=mkdtempSync(join(tmpdir(),'dev135-work-scope-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 let answer='{"matches":true}',live=true,calls=0
 const actor=createLifeWillingness({dataDir:home,getAccountTag:()=> 'c'.repeat(16),getContext:()=>({}),invokeModel:async()=>{calls++;return answer}})
 const input={request:'给指定视频点赞',action:{kind:'external-write',tool:'bili_video_like_manual',target:{bvid:'BV19SJi6VEj1'}},evidence:[],isCurrent:()=>live}
 assert.equal(await actor.verifyOwnerWorkScope({...input,action:{kind:'private-read',tool:'dafeiyu_memory_recall'}}),false);assert.equal(calls,0)
 assert.equal(await actor.verifyOwnerWorkScope(input),true)
 answer='{"matches":true,"reason":"maybe"}';assert.equal(await actor.verifyOwnerWorkScope(input),false)
 answer='not json';assert.equal(await actor.verifyOwnerWorkScope(input),false)
 answer='{"matches":true}';live=false;assert.equal(await actor.verifyOwnerWorkScope(input),false)
 assert.equal(calls,3);assert.equal(actor.status().admission.held,false)
})

// The real HTTP adapter must keep the original owner scope through the shared
// read lane and retry delay. A post-I/O disclosure gate alone is insufficient.
test('dev113 owner DM scope is rechecked at each actual HTTP dispatch, including queued and retry requests',async()=>{
 const original=globalThis.fetch,cred={sessdata:'fixture',bili_jct:'fixture',dedeuserid:7}
 let live=true,calls=0,acquires=0,errors=0,mode='normal'
 const budget={schedule:async(_kind,run)=>{if(mode==='queue-revoked')live=false;return run()},acquire(){acquires++;if(mode==='acquire-revoked')live=false},noteError(){errors++},noteSuccess(){}}
 const args={talker_uid:'42',limit:5,confirm:true}
 const read=()=>readOwnerConversation(args,{accountUid:'7',isCurrent:()=>live,chooseRead:({read})=>read(),readConversation:(uid,limit)=>fetchMsgs(cred,uid,limit,{readBudget:budget,isCurrent:()=>live})})
 globalThis.fetch=async()=>{calls++;if(mode==='retry-revoked'){live=false;throw new TypeError('fetch failed',{cause:Object.assign(Error('fixture reset'),{code:'ECONNRESET'})})}return {status:200,json:async()=>({code:0,data:{messages:[{msg_type:1,sender_uid:42,timestamp:1,msg_key:1,content:JSON.stringify({content:'真实夹具私信'})}]}})}}
 try{
  mode='queue-revoked';const queued=await read();assert.equal(queued.reason,'session-or-account-not-current');assert.equal(queued.messages,undefined);assert.equal(calls,0);assert.equal(acquires,0);assert.equal(errors,0)
  live=true;mode='acquire-revoked';const admitted=await read();assert.equal(admitted.reason,'session-or-account-not-current');assert.equal(admitted.messages,undefined);assert.equal(calls,0);assert.equal(acquires,1);assert.equal(errors,0)
  live=true;mode='retry-revoked';const retry=await read();assert.equal(retry.reason,'session-or-account-not-current');assert.equal(retry.messages,undefined);assert.equal(calls,1);assert.equal(acquires,2);assert.equal(errors,1)
  live=true;mode='normal';const result=await read();assert.equal(result.ok,true);assert.equal(result.messages[0].text,'真实夹具私信');assert.equal(calls,2);assert.equal(acquires,3)
 }finally{globalThis.fetch=original}
})

test('dev118 role projection never passes adapter error prose or arbitrary detail fields; pagination remains usable',()=>{
 const current=Object.assign(()=>true,{mode:'life'}),work=Object.assign(()=>true,{mode:'work'})
 const raw={ok:false,reason:'detail-budget-too-small',minimumBytes:5000,totalFragments:2,budgetBytes:4096,recallPage:true,hasMore:true,error:'PRIVATE_DEV118_RAW',body:'PRIVATE_DEV118_BODY',note:'PRIVATE_DEV118_NOTE'}
 const view=projectBoundPrivateReadForRole(raw,current)
 assert.equal(view.minimumBytes,5000);assert.equal(view.hasMore,true);assert.equal(view.reason,'detail-budget-too-small');assert.doesNotMatch(JSON.stringify(view),/PRIVATE_DEV118/)
 assert.equal(projectBoundPrivateReadForRole(raw,work).minimumBytes,5000);assert.doesNotMatch(JSON.stringify(projectBoundPrivateReadForRole(raw,work)),/PRIVATE_DEV118/)
 const adapter={error:'PRIVATE_DEV118_UPSTREAM_ERROR'}
 const failure=projectBoundPrivateReadForRole(adapter,current)
 assert.equal(failure.choice,'unavailable');assert.equal(failure.ownerDiagnostic.status,'not-completed');assert.doesNotMatch(JSON.stringify(failure),/PRIVATE_DEV118/)
 assert.equal(projectPrivateReadForRole({ok:false,reason:'detail-PRIVATE_DEV118_SECRET'}).choice,'unavailable')
 const actualEmpty={medias:[]};assert.equal(projectPrivateReadForRole(actualEmpty),actualEmpty)
})

test('dev118 explicit failed private adapter does not settle a successful disclosure',async()=>{
 const receipts=[],claims=[];const proof={id:'fixture'}
 const actor={decide:async()=>({ok:true,candidateId:'private-read',proof}),verify:()=>({ok:true}),receipt:(_p,r)=>{receipts.push(r.status);return {ok:true}}}
 const run=value=>executeMainSessionPrivateRead({willingness:actor,isCurrent:()=>true,claim:()=>true,settleClaim:delivered=>claims.push(delivered),request:'查指定收藏夹',tool:'bili_favorite_content',args:{media_id:123},read:async()=>value})
 for(const value of [{ok:false,reason:'fixture'},{error:'fixture'}])assert.deepEqual(await run(value),value)
 const empty={medias:[]};assert.deepEqual(await run(empty),empty)
 assert.deepEqual(receipts,['failed','failed','verified']);assert.deepEqual(claims,[false,false,true])
})


test('dev144 successful authorized private content remains available in both modes, without unrelated receipt fields',()=>{
 const rows=[
  ['bili_read_dm',{ok:true,talker_uid:'42',messages:[{text:'主人可见的真实私信'}],count:1},'messages'],
  ['dafeiyu_memory_recall',{ok:true,context:'主人可见记忆',source:'local-self-report'},'context'],
  ['dafeiyu_life_recall',{ok:true,recallPage:true,fragments:[{content:'真实细节'}],nextCursor:'original-signed-cursor',hasMore:true},'fragments'],
  ['dafeiyu_todo_list',{ok:true,items:[{id:'task',status:'open',updatedAt:42}]},'items'],
  ['dafeiyu_observation_detail',{ok:true,id:'observation',file:'focus-00.jpg',imageBytesVerified:true,previousDescriptions:[{text:'真实画面'}]},'previousDescriptions'],
  ['dafeiyu_life_recall',{ok:true,privateRecognitions:[{summary:'自制表情',stickerRef:'本轮引用'}]},'privateRecognitions'],
  ['dafeiyu_share_sticker',{ok:true,attachmentPrepared:true,deliveryConfirmed:false,attachment:{attachmentId:'sticker',mediaType:'image/jpeg',bytes:42,width:1,height:1}},'attachment'],
  ['dafeiyu_share_observation',{ok:true,attachmentPrepared:true,deliveryConfirmed:false,attachment:{attachmentId:'host',mediaType:'image/jpeg',bytes:42,width:1,height:1}},'attachment'],
  ['bili_favorite_content',{media_id:123,has_more:true,medias:[{bvid:'BV1WW411h7dP'}]},'medias'],
  ['bili_home_recommendations',{ok:true,source:'homepage_recommend',videos:[{title:'真实推荐'}],api:'internal'},'videos']
 ]
 for(const mode of ['life','work'])for(const [tool,facts,key] of rows){
  const turn=Object.assign(()=>true,{mode}),raw={...facts,debug:'INTERNAL_DEV144',cookie:'SECRET_DEV144'}
  const view=projectBoundPrivateReadForRole(raw,turn,tool)
  assert.deepEqual(view[key],facts[key]);assert.doesNotMatch(JSON.stringify(view),/INTERNAL_DEV144|SECRET_DEV144/)
  assert.equal(raw.debug,'INTERNAL_DEV144');assert.equal(projectBoundPrivateReadForRole(raw,Object.assign(()=>false,{mode}),tool)[key],undefined)
  if(facts.nextCursor)assert.equal(view.nextCursor,facts.nextCursor)
  if(tool==='dafeiyu_share_observation')assert.equal(view.deliveryConfirmed,false)
 }
 const work=Object.assign(()=>true,{mode:'work'})
 const partial=projectBoundPrivateReadForRole({at:{data:{items:[{text:'真实通知'}]}},likes_error:'PRIVATE_RAW'},work,'bili_received_at_and_likes')
 assert.equal(partial.at.data.items[0].text,'真实通知');assert.equal(partial.likesUnavailable,true);assert.doesNotMatch(JSON.stringify(partial),/PRIVATE_RAW/)
 const gap={ok:false,reason:'no-detail-in-time-range',revisitCandidate:{tool:'bili_video_revisit_moment',args:{bvid:'BV1WW411h7dP'}}}
 assert.deepEqual(projectBoundPrivateReadForRole(gap,work,'dafeiyu_life_recall').revisitCandidate,gap.revisitCandidate)
 assert.equal(projectBoundPrivateReadForRole(JSON.stringify({ok:false,error:'PRIVATE_RAW'}),work,'bili_read_dm').choice,'unavailable')
})


test('dev153 private read settlement and role projection agree on MCP payloads in both modes',async()=>{
 const receipts=[],claims=[]
 const actor={decide:async()=>({ok:true,candidateId:'private-read',proof:'fixture'}),verify:()=>({ok:true}),receipt:(_p,r)=>{receipts.push(r.status);return {ok:true}}}
 for(const mode of ['life','work']){
  const turn=Object.assign(()=>true,{mode,request:'查看收藏夹'})
  const run=value=>executeMainSessionPrivateRead({willingness:actor,isCurrent:()=>true,claim:()=>true,settleClaim:delivered=>claims.push(delivered),request:turn.request,ownerTurn:turn,tool:'bili_favorite_content',args:{media_id:123},read:async()=>value})
  receipts.length=0;claims.length=0
  const invalid=await run('unstructured response');assert.equal(invalid.ok,false);assert.equal(projectBoundPrivateReadForRole(invalid,turn,'bili_favorite_content').choice,'unavailable')
  const failed=await run(JSON.stringify({ok:false,error:'adapter failure'}));assert.equal(failed.ok,false)
  const array=await run([]);assert.equal(projectBoundPrivateReadForRole(array,turn,'bili_favorite_content').choice,'unavailable')
  const valid=await run({media_id:123,medias:[],has_more:false});assert.deepEqual(projectBoundPrivateReadForRole(valid,turn,'bili_favorite_content').medias,[])
  const json=await run(JSON.stringify({media_id:123,medias:[{title:'真实条目'}]}));assert.equal(projectBoundPrivateReadForRole(json,turn,'bili_favorite_content').medias[0].title,'真实条目')
  assert.deepEqual(claims,[false,false,false,true,true]);assert.deepEqual(receipts,mode==='life'?['failed','failed','failed','verified','verified']:[])
 }
})


test('DM body errors and missing platform status are distinguishable without exposing body or replaying',async()=>{
 const original=globalThis.fetch,cred={sessdata:'secret',dedeuserid:1};let calls=0,errors=[],observations=[];const budget={acquire(){},beginHttpObservation(){return v=>observations.push(v)},noteError(e){errors.push(e.message)}};
 try{
  globalThis.fetch=async()=>{calls++;return {status:200,json:async()=>{throw new SyntaxError('SECRET_BODY')}}};
  await assert.rejects(listSessions(cred,{readBudget:budget}),e=>/不是有效 JSON/.test(e.message)&&!e.message.includes('SECRET_BODY'));assert.equal(calls,1);assert.equal(observations[0].status,200);
  globalThis.fetch=async()=>({status:200,json:async()=>({data:{session_list:[],has_more:0}})});await assert.rejects(listSessions(cred,{readBudget:budget}),/缺少有效平台状态码/);
  globalThis.fetch=async()=>({status:429,json:async()=>{throw new SyntaxError('SECRET_BODY')}});await assert.rejects(listSessions(cred,{readBudget:budget}),/HTTP 429/);assert.ok(errors.includes('HTTP 429'));
  globalThis.fetch=async()=>({status:200,json:async()=>{throw Object.assign(Error('terminated'),{code:'UND_ERR_SOCKET'})}});await assert.rejects(listSessions(cred,{readBudget:budget}),/UND_ERR_SOCKET/);assert.ok(errors.includes('terminated'));
 }finally{globalThis.fetch=original}
})

test('DM adapter failure diagnostic retains structured stage only, never raw message or fabricated receipt',async()=>{
 const {dmSendFailureDiagnostic}=await import('../lib/dm-send-receipt.mjs');assert.equal(dmSendFailureDiagnostic({success:false,failure_stage:'platform-code',platform_code:-509,error:'secret'}),'platform-code code=-509');assert.equal(dmSendFailureDiagnostic({success:false,failure_stage:'send-exception',error_type:'TimeoutError',error:'secret'}),'send-exception type=TimeoutError');assert.equal(dmSendFailureDiagnostic({success:false,failure_stage:'secret',error_type:'secret'}),'adapter-unconfirmed');assert.equal(dmSendFailureDiagnostic({success:true}),'receipt-missing')
})


test('DM SDK wire evidence retains only typed fields; it cannot alter delivery or leak request content',async()=>{
 const {dmSendWireDiagnostic,dmSendFailureDiagnostic}=await import('../lib/dm-send-receipt.mjs')
 const result={success:false,failure_stage:'send-exception',platform_code:137014,error_type:'ResponseCodeException',error:'PRIVATE_BODY',send_diagnostic:{wire:'form-observed',sdk_version:'17.4.1',post_count:1,text_utf8_bytes:90,http_status:200,sender_matches:true,receiver_matches:false,content_matches:true,csrf_present:true,csrf_matches:true,credential_session_present:true,private:'SECRET',sender_uid:12345678}}
 assert.equal(dmSendFailureDiagnostic(result),'send-exception code=137014 type=ResponseCodeException')
 const diagnostic=dmSendWireDiagnostic(result)
 assert.match(diagnostic,/wire=form-observed sdk=17.4.1 post_count=1/)
 assert.match(diagnostic,/receiver_matches=0/)
 assert.doesNotMatch(diagnostic,/SECRET|PRIVATE_BODY|12345678/)
 assert.equal(dmSendWireDiagnostic({send_diagnostic:{wire:'SECRET',sdk_version:'SECRET',post_count:'SECRET',receiver_matches:'SECRET'}}),'')
 assert.equal(dmSendWireDiagnostic({}), '')
})


test('dev13 actual POST error evidence cannot be inferred from SDK exception or leak platform prose',async()=>{
 const {dmSendFailureEvidence}=await import('../lib/dm-send-receipt.mjs')
 const r={success:false,platform_code:137014,error:'PRIVATE_BODY',send_diagnostic:{post_count:1,response_platform_code:137014,response_message_present:true}}
 assert.deepEqual(dmSendFailureEvidence(r),{source:'dm-post',platformCode:137014,messagePresent:true})
 for(const row of [{...r,success:true},{...r,platform_code:-509},{...r,send_diagnostic:{post_count:0}},{...r,send_diagnostic:{...r.send_diagnostic,post_count:2}}])assert.equal(dmSendFailureEvidence(row),null)
})

test('dev13 /fishforce owner write receives identity context but preserves scope verifier',async t=>{
 const home=mkdtempSync(join(tmpdir(),'dev13-work-identity-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 let answer=false,calls=0,dispatches=0
 const actor=createLifeWillingness({dataDir:home,getAccountTag:()=> 'c'.repeat(16),getContext:()=>({}),invokeModel:async prompt=>{
   calls++;assert.match(prompt,/当前已核验的主人 B 站身份/);assert.match(prompt,/"uid":"42"/);return JSON.stringify({matches:answer})
 }})
 const ownerTurn=Object.assign(()=>true,{mode:'work',writeRequest:'给我的私信发一条测试消息，内容你定',workEvidence:()=>[],claimWrite:()=>true,settleWrite:()=>{}})
 const run=()=>executeMainSessionOwnerWrite({willingness:actor,ownerTurn,isCurrent:()=>true,boundOwnerUid:'42',tool:'bili_send_message_manual',args:{receiver_uid:42,text:'测试',confirm:true},dispatch:async(tool,args,{beforeDispatch})=>{assert.ok(beforeDispatch(tool,args));dispatches++;return {ok:true,receiver_uid:42,receipt:{success:true}}}})
 assert.equal((await run()).ok,false);assert.equal(dispatches,0);answer=true;assert.equal((await run()).ok,true);assert.equal(dispatches,1);assert.equal(calls,2)
})

test('完整发现失败仅报告字段类别，不结算读取或推进游标', async()=>{
 const original=globalThis.fetch,valid={talker_id:42,unread_count:0,session_ts:123,last_msg:{timestamp:1,content:'PRIVATE'}}
 try{
  for(const [rows,field] of [[[{...valid,talker_id:'PRIVATE_UID'}],'talker_id'],[[{...valid,unread_count:'0'}],'unread_count'],[[valid,valid],'duplicate_talker_id'],[[{...valid,last_msg:{timestamp:'PRIVATE_TS'}}],'last_msg.timestamp']]){
   let success=0,cursor=0
   globalThis.fetch=async()=>({status:200,json:async()=>({code:0,data:{session_list:rows}})})
   await assert.rejects(listSessions({sessdata:'PRIVATE_COOKIE'},{readBudget:{acquire(){},noteSuccess(){success++}},onSessionCursor(){cursor++}}),e=>e.message.endsWith('校验失败='+field)&&!e.message.includes('PRIVATE'))
   assert.equal(success,0);assert.equal(cursor,0)
  }
  for(const [wire,shape,format,precision] of [[undefined,'undefined',false,true],[null,'null',false,true],[0,'number',false,true],['PRIVATE_UID','string',false,false],[9007199254740992,'number',true,false],['9007199254740992','string',true,false]]){
   let success=0,cursor=0
   globalThis.fetch=async()=>({status:200,json:async()=>({code:0,data:{session_list:[{...valid,talker_id:wire},valid]}})})
   await assert.rejects(listSessions({sessdata:'PRIVATE_COOKIE'},{readBudget:{acquire(){},noteSuccess(){success++}},onSessionCursor(){cursor++}}),e=>{
    assert.ok(e.message.includes('talker_id类型='+shape+', 格式有效='+format+', 安全整数='+precision))
    assert.ok(e.message.endsWith('校验失败=talker_id'))
    assert.doesNotMatch(e.message,/PRIVATE|9007199254740992/)
    return true
   })
   assert.equal(success,0);assert.equal(cursor,0)
  }
  let success=0,cursor=0
  globalThis.fetch=async()=>({status:200,json:async()=>({code:0,data:{session_list:[valid],has_more:0}})})
  assert.equal((await listSessions({sessdata:'PRIVATE_COOKIE'},{readBudget:{acquire(){},noteSuccess(){success++}},onSessionCursor(ts){cursor=ts}})).length,1)
  assert.equal(success,1);assert.equal(cursor,123)
 }finally{globalThis.fetch=original}
})


test('私信消息身份优先使用稳定 msg_seqno，并与旧 msg_key 命名空间隔离',async()=>{
 const original=globalThis.fetch
 globalThis.fetch=async()=>({status:200,json:async()=>({code:0,data:{messages:[
  {msg_type:1,sender_uid:42,timestamp:1800000001,msg_key:7701519727313144000,msg_seqno:2686738485997569,content:JSON.stringify({content:'seq'})},
  {msg_type:1,sender_uid:42,timestamp:1800000000,msg_key:'legacy-string-key',content:JSON.stringify({content:'key'})},
 ]}})})
 try{
  const rows=await fetchMsgs({sessdata:'test',dedeuserid:7},42,10)
  assert.equal(rows.find(r=>r.text==='seq').key,'seq:2686738485997569')
  assert.equal(rows.find(r=>r.text==='key').key,'key:legacy-string-key')
 }finally{globalThis.fetch=original}
})


test('all shared authenticated DM/count reads require HTTP 200 and business code zero before reporting success', async t=>{
 const previous=globalThis.fetch
 t.after(()=>{globalThis.fetch=previous})
 const credential={sessdata:'PRIVATE_COOKIE',dedeuserid:7}
 const row={talker_id:42,session_type:1,unread_count:1,session_ts:2000,
  last_msg:{sender_uid:42,receiver_id:7,timestamp:1,content:'PRIVATE_BODY'}}
 const msg={sender_uid:42,msg_seqno:3,msg_type:1,timestamp:1,content:'{"content":"PRIVATE_BODY"}'}
 const cases=[
  ['dm-list',{session_list:[row],has_more:0},opts=>listSessions(credential,opts)],
  ['dm-delta',{session_list:[row],has_more:0},opts=>readNewSessions(credential,1000,opts)],
  ['dm-messages',{messages:[msg],has_more:0},opts=>fetchMsgs(credential,42,50,opts)],
  ['dm-messages',{messages:[msg],has_more:0},opts=>fetchMsgsPage(credential,42,50,opts)],
  ['dm-unread',{follow_unread:1,unfollow_unread:0,dustbin_unread:0},opts=>readPrivateUnreadCounts(credential,opts)],
  ['social-unread',{reply:1,at:0,recv_like:0},opts=>readInteractionUnreadCounts(credential,opts)]
 ]
 for(const [kind,data,read] of cases){
  let success=0,coverage=0,cursor=0,calls=0,errors=[],observations=[]
  const options={readBudget:{acquire:k=>assert.equal(k,kind),noteSuccess:()=>success++,noteError:e=>errors.push(e.message),
   beginHttpObservation:()=>o=>observations.push(o)},onListCoverage:()=>coverage++,onSessionCursor:()=>cursor++}
  for(const status of [201,403,429,503]){
   globalThis.fetch=async()=>{calls++;return {status,json:async()=>({code:0,data})}}
   await assert.rejects(read(options),e=>e.platformStatus===status&&e.platformCode===0&&!/PRIVATE/.test(e.message))
   assert.equal(success,0);assert.equal(coverage,0);assert.equal(cursor,0)
  }
  assert.deepEqual(observations.map(o=>o.status),[201,403,429,503]);assert.equal(calls,4)
  assert.ok(errors.some(e=>e.includes('HTTP 403')));assert.ok(errors.some(e=>e.includes('HTTP 429')))
  globalThis.fetch=async()=>({status:200,json:async()=>({code:0,data})})
  await read(options);assert.equal(success,1)
  assert.equal(cursor,kind==='dm-list'?1:0);assert.equal(coverage,kind==='dm-list'?1:0)
 }
})

test('私信详情重置记录有限尝试和阶段，保留退避分类，不回显底层异常',async t=>{
  const {classifyPollFailure}=await import('../lib/network-poll-backoff.mjs')
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  const cred={sessdata:'fixture',dedeuserid:7}
  let calls=0
  const cause=Object.assign(Error('private-host SESSDATA=secret'),{code:'ECONNRESET'})
  globalThis.fetch=async()=>{calls++;throw new TypeError('fetch failed',{cause})}
  await assert.rejects(fetchMsgs(cred,'42',10),e=>{
    assert.match(e.message,/host=api\.vc\.bilibili\.com code=ECONNRESET phase=request attempts=2/)
    assert.doesNotMatch(e.message,/private-host|secret|SESSDATA/)
    assert.equal(classifyPollFailure(e),'network')
    return true
  })
  assert.equal(calls,2)
  globalThis.fetch=async()=>({status:200,json:async()=>{throw Object.assign(Error('HTTP 429 private-host'),{code:'private-code'})}})
  await assert.rejects(fetchMsgs(cred,'42',10),e=>{
    assert.match(e.message,/phase=body attempts=1/)
    assert.doesNotMatch(e.message,/private-host|private-code/)
    assert.equal(classifyPollFailure(e),'rate-limit')
    return true
  })
})
