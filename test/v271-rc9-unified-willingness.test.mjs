import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeWillingness,parseLifeWillingnessDecision} from '../lib/life-willingness.mjs'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
const A='a'.repeat(16),B='b'.repeat(16)
function fixture(t,{response=()=>JSON.stringify({action:'act',candidateId:'reply_dm',reason:'想聊聊'}),clock=Date.now(),opportunityWindowMs=0}={}){
 const dir=mkdtempSync(join(tmpdir(),'life-will-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let tag=A,active=true,now=clock,calls=0,world={interests:['画画'],mood:'好奇'}
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>tag,now:()=>now})
 const actor=createLifeWillingness({dataDir:dir,getAccountTag:()=>tag,now:()=>now,enabled:()=>active,
  getContext:()=>({voice:'活泼但不强求回复',world}),opportunityWindowMs,
  beginTrace:args=>trace.begin(args),invokeModel:async(p)=>{calls++;return response(p)}})
 const decide=(opts={})=>actor.decide({trigger:'dm-received',sourceKey:'verified-dm-event:123',scene:'dm',
  candidates:[{id:'reply_dm',kind:'dm_reply',label:'回应一位已核验的私信来信'}],...opts})
 return {dir,actor,decide,trace,changeTag:x=>tag=x,enable:x=>active=x,advance:x=>now+=x,
  changeWorld:x=>world=x,calls:()=>calls}
}
test('strict JSON: no invented action, wrong candidate, or extra fields',()=>{
 for(const raw of ['anything',JSON.stringify({action:'act',candidateId:'write_dynamic',reason:'x'}),
  JSON.stringify({action:'act',candidateId:'reply_dm',reason:'x',permission:true}),
  JSON.stringify({action:'act',candidateId:'reply_dm',reason:'x',style:'magic'})])
  assert.equal(parseLifeWillingnessDecision(raw,[{id:'reply_dm'}]).action,'blocked')
 assert.equal(parseLifeWillingnessDecision('```json\n{"action":"defer","reason":"稍后"}\n```').action,'defer')
})
test('Life choice produces a short lived account-bound proof and anonymous trace',async t=>{
 const x=fixture(t);const result=await x.decide()
 assert.equal(result.ok,true)
 assert.equal(x.actor.verify(result.proof,'dm_reply').ok,false) // legacy unsealed proof cannot send
 assert.equal(x.actor.verify(result.proof,'comment_reply').ok,false)
 const trace=x.trace.list().runs[0];assert.equal(trace.trigger,'dm-received')
 const stored=readFileSync(join(x.dir,'life-decision-traces',await import('node:crypto').then(m=>m.createHash('sha256').update(A).digest('hex').slice(0,24)),trace.id+'.json'),'utf8')
 for(const privateValue of ['verified-dm-event:123',A,'画画','活泼但不强求回复']) assert.equal(stored.includes(privateValue),false)
 x.actor.receipt(result.proof,{status:'verified'});assert.equal(x.actor.verify(result.proof,'dm_reply').ok,false) // legacy unsealed proof cannot send
 x.changeTag(B);assert.equal(x.actor.verify(result.proof,'dm_reply').ok,false)
})
test('time expiry, revoked settings and unknown receipt fail closed',async t=>{
 const x=fixture(t);let a=await x.decide();assert.equal(a.ok,true)
 x.actor.receipt(a.proof,{status:'uncertain'});assert.equal(x.actor.verify(a.proof,'dm_reply').ok,false)
 a=await x.decide();x.advance(10*60_000+1);assert.equal(x.actor.verify(a.proof,'dm_reply').ok,false)
 a=await x.decide();x.enable(false);assert.equal(x.actor.verify(a.proof,'dm_reply').ok,false)
})
test('model outage never grants a send or changes an already validated account scope',async t=>{
 const x=fixture(t,{response:()=>{throw Error('offline')}})
 const a=await x.decide();assert.equal(a.ok,false);assert.equal(a.action,'blocked');assert.equal(a.outcome,'unavailable');assert.equal(x.calls(),1)
 assert.equal(x.actor.verify(a.proof,'dm_reply').ok,false)
})
test('independent candidate triggers share one model contract and existing planner budget',async t=>{
 const x=fixture(t,{response:p=>JSON.stringify({action:'act',candidateId:JSON.parse(p.match(/这轮候选：([^\n]+)/)?.[1]||'[]')[0].id,reason:'想试试'})})
 for(const [kind,id] of [['comment_reply','reply_comment'],['write_dynamic','write_dynamic'],['share_video','share_video'],['followup','followup']]){
  const result=await x.decide({sourceKey:'trusted:'+id,candidates:[{id,kind,label:'真实候选'}]})
  assert.equal(result.ok,true,kind)
  assert.equal(x.actor.verify(result.proof,kind).ok,!['dm_reply','comment_reply','share_video'].includes(kind))
  x.actor.receipt(result.proof,{status:'verified'})
 }
 const ledger=JSON.parse(readFileSync(join(x.dir,'autonomous-planner.json'),'utf8'))
 assert.equal(ledger.willingnessRuns,4)
 assert.equal(ledger.runs,0) // normal social intent is outside background planner quota
 assert.equal(ledger.recent.length,0)
})
test('no verified scope, malformed source, unsupported capability or unsafe budget block before model call',async t=>{
 const x=fixture(t);x.changeTag('');assert.equal((await x.decide()).ok,false);assert.equal(x.calls(),0)
 x.changeTag(A)
 assert.equal((await x.decide({sourceKey:'x'})).ok,false)
 assert.equal((await x.decide({candidates:[{id:'do-anything',kind:'platform_write',label:'unsafe'}]})).ok,false)
 assert.equal(x.calls(),0)
 writeFileSync(join(x.dir,'autonomous-planner.json'),'corrupted')
 assert.equal((await x.decide()).ok,false);assert.equal(x.calls(),0)
})
test('dev124 local main-session memory recall still uses Life willingness without a platform account',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'life-local-read-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const local='c'.repeat(16);let calls=0,scope=local
 const trace=createLifeDecisionTrace({dataDir:dir,getAccountTag:()=>scope})
 const actor=createLifeWillingness({dataDir:dir,getAccountTag:()=>scope,isLocalReadScope:value=>value===local,
  enabled:()=>true,getContext:()=>({voice:'鱼鱼仍然是自己',world:{mood:'calm'}}),beginTrace:args=>trace.begin(args),
  invokeModel:async prompt=>{calls++;assert.match(prompt,/私人资料披露候选/);return JSON.stringify({action:'act',candidateId:'private-read',reason:'愿意回忆'})}})
 const input={scene:'main',trigger:'main-session-private-read',sourceKey:'local-session-private-read:owner-turn-1',
  candidates:[{id:'private-read',kind:'session_private_read',label:'向主人回忆自己的经历'}],
  evidence:{sessionPrivateRead:{tool:'dafeiyu_life_recall',args:{query:'以前聊过的经历'}}},isCurrent:()=>true}
 const choice=await actor.decide(input)
 assert.equal(choice.ok,true);assert.equal(calls,1)
 assert.equal(actor.verify(choice.proof,'session_private_read',{tool:'dafeiyu_life_recall',args:{query:'以前聊过的经历'}}).ok,true)
 assert.equal(actor.verify(choice.proof,'session_private_read',{tool:'bili_read_dm',uid:'123',limit:5}).ok,false)
 assert.equal(actor.receipt(choice.proof,{status:'verified'}).ok,true)
 assert.equal(trace.list().runs[0].trigger,'main-session-private-read')
 const stale=await actor.decide({...input,sourceKey:'local-session-private-read:owner-turn-2'})
 assert.equal(stale.ok,true)
 scope='f'.repeat(16) // a different selected Session / integration generation
 assert.equal(actor.verify(stale.proof,'session_private_read',{tool:'dafeiyu_life_recall',args:{query:'以前聊过的经历'}}).ok,false)
})
test('dev124 offline local memory disclosure still respects Life skip/defer before reading any private body',async t=>{
 const {executeMainSessionPrivateRead}=await import('../lib/life-agent-read-runtime.mjs')
 for(const action of ['skip','defer']){
  const dir=mkdtempSync(join(tmpdir(),'life-local-read-choice-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const local='e'.repeat(16);let reads=0,settled=null,calls=0
  const actor=createLifeWillingness({dataDir:dir,getAccountTag:()=>local,isLocalReadScope:value=>value===local,
   enabled:()=>true,getContext:()=>({voice:'魚魚仍然是自己',world:{}}),
   invokeModel:async()=>{calls++;return JSON.stringify({action,reason:'這次先不回憶'})}})
  const ownerTurn=Object.assign(()=>true,{request:'你還記得以前的經歷嗎？',claim:()=>true,settle:value=>{settled=value}})
  const result=await executeMainSessionPrivateRead({willingness:actor,isCurrent:()=>true,claim:ownerTurn.claim,
   settleClaim:ownerTurn.settle,request:ownerTurn.request,tool:'dafeiyu_life_recall',args:{query:'以前的經歷'},
   read:async()=>{reads++;return {ok:true,context:'私密经历正文'}}})
  assert.equal(result.lifeAction,action)
  assert.equal(reads,0);assert.equal(calls,1);assert.equal(settled,false)
 }
})
test('dev124 local main-session scope cannot authorize platform private reads, social choices or writes',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'life-local-read-only-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const local='d'.repeat(16);let calls=0
 const actor=createLifeWillingness({dataDir:dir,getAccountTag:()=>local,isLocalReadScope:value=>value===local,
  enabled:()=>true,getContext:()=>({voice:'鱼鱼',world:{}}),invokeModel:async()=>{calls++;return JSON.stringify({action:'act',candidateId:'reply',reason:'执行'})}})
 const social=await actor.decide({scene:'dm',trigger:'dm-received',sourceKey:'local-scope-social:1',
  candidates:[{id:'reply',kind:'dm_reply',label:'回复'}]})
 assert.equal(social.ok,false);assert.equal(social.reason,'life-local-session-read-only')
 const dm=await actor.decide({scene:'main',trigger:'main-session-private-read',sourceKey:'local-scope-private-dm:1',
  candidates:[{id:'private-read',kind:'session_private_read',label:'读取私信'}],
  evidence:{sessionPrivateRead:{tool:'bili_read_dm',uid:'123',limit:5}},isCurrent:()=>true})
 assert.equal(dm.ok,false);assert.equal(dm.reason,'life-local-session-read-only')
 const write=actor.adoptVideoDecision({sourceKey:'local-scope-write:1',kind:'video_like',target:'BV1abcde1234'})
 assert.equal(write.ok,false);assert.equal(write.reason,'life-local-session-read-only')
 assert.equal(actor.inspectSocialReadiness().ok,false)
 assert.equal(calls,0)
})
test('prior real world state is passed to the same chooser, without storing raw world in traces',async t=>{
 const prompts=[];const x=fixture(t,{response:p=>{prompts.push(p);return JSON.stringify({action:'skip',reason:'想休息'})}})
 assert.equal((await x.decide()).action,'skip')
 x.changeWorld({interests:['摄影'],mood:'平静'})
 assert.equal((await x.decide({sourceKey:'verified-dm-event:124'})).action,'skip')
 assert.match(prompts[0],/画画/);assert.match(prompts[1],/摄影/)
 assert.ok(!JSON.stringify(x.trace.list()).includes('摄影'))
})
test('old planner budget exhaustion cannot stop a verified social willingness choice',async t=>{
 const x=fixture(t),day=new Date().toLocaleDateString('en-CA')
 writeFileSync(join(x.dir,'autonomous-planner.json'),JSON.stringify({version:1,day,runs:288,lifeRuns:12,socialRuns:24,recent:[],modelInputChars:10,modelOutputChars:10}))
 const outcome=await x.decide();assert.equal(outcome.ok,true);assert.equal(x.calls(),1)
 x.actor.receipt(outcome.proof,{status:'verified'})
 const row=JSON.parse(readFileSync(join(x.dir,'autonomous-planner.json'),'utf8'))
 assert.equal(row.runs,288);assert.equal(row.lifeRuns,12);assert.equal(row.willingnessRuns,1)
})

test('malformed or invented model candidate is invalid, never voluntary silence',async t=>{
 const x=fixture(t,{response:()=>JSON.stringify({action:'act',candidateId:'publish-anything',reason:'yes'})})
 const r=await x.decide()
 assert.equal(r.ok,false);assert.equal(r.invalid,true)
 assert.equal(x.actor.verify(r.proof,'dm_reply').ok,false)
})

test('video delegated start records launch only and revokes the single use proof',async t=>{
 const x=fixture(t,{response:()=>JSON.stringify({action:'act',candidateId:'explore_video',reason:'想多看看'})})
 const a=await x.decide({sourceKey:'verified-explore:1',candidates:[{id:'explore_video',kind:'explore_video',label:'开始一次公开视频探索'}]})
 assert.equal(a.ok,true);assert.equal(x.actor.verify(a.proof,'explore_video').ok,true)
 assert.equal(x.actor.receipt(a.proof,{status:'delegated'}).result,'delegated')
 assert.equal(x.actor.verify(a.proof,'explore_video').ok,false)
})


test('a busy social day may make more than 80 legitimate willingness choices without using planner quota',async t=>{
 const x=fixture(t,{response:()=>JSON.stringify({action:'skip',reason:'自行决定本次不回复'})})
 for(let i=0;i<105;i++){
   const result=await x.decide({sourceKey:'verified-dm-'+i})
   assert.equal(result.action,'skip',`social turn ${i}: ${JSON.stringify(result)}`)
 }
 assert.equal(x.calls(),105)
 const ledger=JSON.parse(readFileSync(join(x.dir,'autonomous-planner.json'),'utf8'))
 assert.equal(ledger.willingnessRuns,105)
 assert.equal(ledger.runs,0)
 assert.equal(ledger.lifeRuns,0)
})

test('legacy shared counter is migrated once, preserving planner and social accounting',async t=>{
 const x=fixture(t,{response:()=>JSON.stringify({action:'skip',reason:'现在不聊'})})
 const today=new Date().toLocaleDateString('en-CA')
 writeFileSync(join(x.dir,'autonomous-planner.json'),JSON.stringify({version:1,day:today,runs:92,lifeRuns:7,socialRuns:5,willingnessRuns:80,recent:[]}))
 assert.equal((await x.decide({sourceKey:'verified-dm-new-1'})).action,'skip')
 let row=JSON.parse(readFileSync(join(x.dir,'autonomous-planner.json'),'utf8'))
 assert.equal(row.runs,12)
 assert.equal(row.willingnessRuns,81)
 assert.equal((await x.decide({sourceKey:'verified-dm-new-2'})).action,'skip')
 row=JSON.parse(readFileSync(join(x.dir,'autonomous-planner.json'),'utf8'))
 assert.equal(row.runs,12)
 assert.equal(row.willingnessRuns,82)
 assert.equal(row.lifeRuns,7)
 assert.equal(row.socialRuns,5)
})

test('统一意愿模型接收受信任的结构化 Episode/关系证据，但决策 trace 不保存证据正文',async t=>{
 let prompt=''
 const x=fixture(t,{response:p=>{prompt=p;return JSON.stringify({action:'skip',reason:'现在想休息'})}})
 const actor=createLifeWillingness({dataDir:x.dir,getAccountTag:()=>A,enabled:()=>true,
  getContext:async({evidence})=>({voice:'自然',world:{mood:'calm'},experience:evidence}),
  invokeModel:async p=>{prompt=p;return JSON.stringify({action:'skip',reason:'现在想休息'})}})
 await actor.decide({sourceKey:'verified-evidence:123',scene:'dm',candidates:[{id:'reply_dm',kind:'dm_reply',label:'回复'}],
  evidence:{episode:{status:'active',history:[{action:'dm_reply',outcome:'verified',channel:'dm'}]},relationship:{tier:'friend',stage:'familiar'}}})
 assert.match(prompt,/dm_reply/)
 assert.match(prompt,/familiar/)
 assert.match(prompt,/verified/)
 assert.doesNotMatch(JSON.stringify(x.trace.list()),/familiar|dm_reply/)
})

 test('original video comment sees optional historical associations in the sole Life choice; stale evidence cannot authorize a comment',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'life-association-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let valid=true,calls=0,prompt=''
  const actor=createLifeWillingness({dataDir:dir,getAccountTag:()=>A,
   getContext:()=>({voice:'鱼鱼',world:{optionalPastVideoAssociations:[{bvid:'BV1234567890',title:'皮影舞台',historicalDetail:{note:'朱红雨伞靠在玻璃门旁边。',timeAnchorMs:[1000,1000]},certainty:'historical-model-observation-not-current-video-fact'}]},validateRecall:()=>valid}),
   invokeModel:async p=>{calls++;prompt=p;valid=false;return JSON.stringify({action:'act',candidateId:'comment_on_video',reason:'有感想',publicCommentText:'光影的变化很有意思'})}})
  const result=await actor.decide({trigger:'video-comment-consideration',scene:'comment',sourceKey:'video-comment:'+ 'c'.repeat(24)+':BV0987654321',
   candidates:[{id:'comment_on_video',kind:'video_comment',label:'是否愿意评论？'}],evidence:{publicVideoComment:{evidence:'当前作品中的角色表现',draft:''}}})
  assert.equal(calls,1);assert.match(prompt,/皮影舞台/);assert.match(prompt,/朱红雨伞/);assert.match(prompt,/禁止把别的视频画面当作当前画面/)
  assert.equal(result.ok,false);assert.equal(result.reason,'video-recall-evidence-changed');assert.equal(result.proof,null)
 })


const manualBV='BV1abcde1234',manualBody='独立的精确正文',manualArgs={bvid:manualBV,text:manualBody,rpid:0,root:0,confirm:true}
const ownerTool='bili_reply_manual'
const ownerDecision=(action='act',requestMatches=true)=>JSON.stringify({action,...(action==='act'?{candidateId:'owner-write'}:{}),reason:'独立决定',requestMatches})
function manualTurn(){let live=true,busy=false,closed=false;const keys=new Set();return Object.assign(()=>live,{writeRequest:'给 '+manualBV+' 评论：'+manualBody,claimWrite(key){if(!live||busy||closed||keys.has(key))return false;keys.add(key);busy=true;return true},settleWrite(ok){busy=false;if(!ok)closed=true},revoke(){live=false}})}
async function runManual(x,turn,dispatch,args=manualArgs,tool=ownerTool){const {executeMainSessionOwnerWrite}=await import('../lib/life-agent-read-runtime.mjs');return executeMainSessionOwnerWrite({willingness:x.actor,ownerTurn:turn,isCurrent:turn,tool,args,dispatch})}
const goodManualReceipt=()=>({ok:true,bvid:manualBV,receipt:{success:true,rpid_str:'123'}})
test('dev100 exact owner write uses one Life decision, consumes at real dispatch, and does not replay',async t=>{
 const x=fixture(t,{response:p=>{assert.ok(p.includes(manualBody));assert.ok(p.includes('独立判断主人本轮'));return ownerDecision()}}),turn=manualTurn();let sends=0
 const dispatch=async(tool,args,{beforeDispatch})=>{assert.equal(beforeDispatch(tool,{...args,text:'changed'}),false);assert.equal(beforeDispatch(tool,{...args,bvid:'BV1abcde9999'}),false);assert.equal(beforeDispatch(tool,args),true);assert.equal(beforeDispatch(tool,args),false);sends++;return goodManualReceipt()}
 assert.equal((await runManual(x,turn,dispatch)).ok,true);assert.equal((await runManual(x,turn,dispatch)).ok,false);assert.equal(sends,1);assert.equal(x.calls(),1)
 assert.doesNotMatch(JSON.stringify(x.trace.list()),/独立的精确正文|BV1abcde1234/)
})
test('dev100 mismatch, malformed decision, voluntary refusal or defer never dispatch',async t=>{
 for(const response of [()=>ownerDecision('act',false),()=>JSON.stringify({action:'act',candidateId:'owner-write',reason:'yes'}),()=>ownerDecision('skip'),()=>ownerDecision('defer')]){
  const x=fixture(t,{response}),turn=manualTurn();let sends=0
  const result=await runManual(x,turn,()=>{sends++});assert.equal(result.ok,false);assert.equal(sends,0);assert.equal(x.calls(),1)
 }
})
test('dev100 revoked scope before dispatch or while the model decides cannot send',async t=>{
 const turn=manualTurn(),x=fixture(t,{response:()=>{turn.revoke();return ownerDecision()}});let sends=0
 assert.equal((await runManual(x,turn,()=>{sends++})).ok,false);assert.equal(sends,0)
 const turn2=manualTurn(),y=fixture(t,{response:()=>ownerDecision()})
 const result=await runManual(y,turn2,async(tool,args,{beforeDispatch})=>{turn2.revoke();assert.equal(beforeDispatch(tool,args),false);return goodManualReceipt()});assert.equal(result.ok,false)
})
test('dev100 unknown or mismatched receipt is not success; dispatched old account settles without replay',async t=>{
 for(const receipt of [{ok:true,bvid:'BV1abcde9999',receipt:{success:true}},null]){
  const x=fixture(t,{response:()=>ownerDecision()}),turn=manualTurn();let sends=0
  const dispatch=async(tool,args,{beforeDispatch})=>{assert.ok(beforeDispatch(tool,args));sends++;return receipt}
  const result=await runManual(x,turn,dispatch);assert.equal(result.ok,false);assert.equal(result.no_retry,true);assert.equal((await runManual(x,turn,dispatch)).ok,false);assert.equal(sends,1)
 }
 const x=fixture(t,{response:()=>ownerDecision()}),turn=manualTurn()
 const r=await runManual(x,turn,async(tool,args,{beforeDispatch})=>{assert.ok(beforeDispatch(tool,args));turn.revoke();x.changeTag(B);return goodManualReceipt()});assert.equal(r.ok,false);assert.equal(r.receiptStatus,'verified');assert.equal(r.no_retry,true);assert.equal(r.bvid,undefined)
})
test('dev100 only exact manual payload shapes and no arbitrary/autonomous sender',async()=>{
 const {exactSessionOwnerWrite,sessionOwnerWriteKey}=await import('../lib/life-action-protocol.mjs')
 const examples={bili_video_like_manual:{bvid:manualBV,reason:'a'},bili_video_collect_manual:{bvid:manualBV,folder_title:'原收藏夹',create_folder:false,reason:'a',confirm:true},bili_follow_creator_manual:{bvid:manualBV,reason:'a',confirm:true},bili_unfollow_creator_manual:{uid:123,reason:'a',confirm:true},bili_reply_manual:manualArgs,bili_dynamic_comment_manual:{dynamic_id:'1234567890123456789',target_rpid:'12',root:'12',text:'yes',confirm:true},bili_send_message_manual:{receiver_uid:42,text:'hi',confirm:true},bili_reply_existing_dm_manual:{receiver_uid:'42',receiver_name:'朋友',source_message_id:'inbound123',text:'hi',confirm:true}}
 for(const [tool,args] of Object.entries(examples)){const value={tool,args};assert.deepEqual(exactSessionOwnerWrite(value),value);assert.equal(exactSessionOwnerWrite({tool,args:{...args,extra:true}}),null);assert.ok(sessionOwnerWriteKey(value))}
 assert.equal(exactSessionOwnerWrite({tool:'bili_reply',args:manualArgs}),null)
 assert.equal(exactSessionOwnerWrite({tool:ownerTool,args:{...manualArgs,text:' padded '}}),null)
 assert.equal(exactSessionOwnerWrite({tool:ownerTool,args:{...manualArgs,rpid:'0'}}),null)
 assert.equal(sessionOwnerWriteKey({tool:'bili_video_like_manual',args:examples.bili_video_like_manual}),sessionOwnerWriteKey({tool:'bili_video_like_manual',args:{...examples.bili_video_like_manual,reason:'changed'}}))
})

test('dev116: original owner turn revoked synchronously during proof verification cannot dispatch',async()=>{
 const turn=manualTurn();let sends=0,receipt
 const actor={decide:async()=>({ok:true,candidateId:'owner-write',proof:{id:'test'}}),verify:()=>{turn.revoke();return {ok:true}},receipt:(_proof,r)=>{receipt=r.status;return {ok:true}}}
 const result=await runManual({actor},turn,async(tool,args,{beforeDispatch})=>{if(beforeDispatch(tool,args)){sends++;return goodManualReceipt()}return {ok:false}})
 assert.equal(sends,0);assert.equal(result.ok,false);assert.equal(receipt,'not-sent')
})


test('dev130 verified platform write with failed admission settlement closes this owner turn',async()=>{
 const turn=manualTurn();let sends=0,receipts=0
 const actor={decide:async()=>({ok:true,candidateId:'owner-write',proof:{id:'test'}}),verify:()=>({ok:true}),receipt:(_p,r)=>{receipts++;assert.equal(r.status,'verified');return {ok:false,reason:'life-admission-release-failed'}}}
 const dispatch=async(tool,args,{beforeDispatch})=>{assert.equal(beforeDispatch(tool,args),true);sends++;return goodManualReceipt()}
 assert.equal((await runManual({actor},turn,dispatch)).ok,true,'real platform receipt remains true')
 assert.equal((await runManual({actor},turn,dispatch,{...manualArgs,text:'another comment'})).ok,false)
 assert.equal(sends,1);assert.equal(receipts,1)
})

test('dev130 scope revoked during receipt settlement cannot deliver old-account write result',async()=>{
 const turn=manualTurn();let receipts=0
 const actor={decide:async()=>({ok:true,candidateId:'owner-write',proof:{id:'test'}}),verify:()=>({ok:true}),receipt:()=>{receipts++;turn.revoke();return {ok:true}}}
 const r=await runManual({actor},turn,async(tool,args,{beforeDispatch})=>{assert.ok(beforeDispatch(tool,args));return goodManualReceipt()})
 assert.equal(r.ok,false);assert.equal(r.receiptStatus,'verified');assert.equal(r.no_retry,true);assert.equal(r.bvid,undefined);assert.equal(receipts,1)
})


test('dev13 natural owner DM reference receives trusted identity without bypassing the semantic decision',async t=>{
 const {executeMainSessionOwnerWrite}=await import('../lib/life-agent-read-runtime.mjs')
 for(const matches of [true,false]){
   const x=fixture(t,{response:p=>{assert.match(p,/当前已核验的主人 B 站身份/);assert.match(p,/"uid":"42"/);return ownerDecision('act',matches)}})
   const turn=manualTurn();turn.writeRequest='给我发条私信，内容你定';let sends=0
   const result=await executeMainSessionOwnerWrite({willingness:x.actor,ownerTurn:turn,isCurrent:turn,boundOwnerUid:'42',tool:'bili_send_message_manual',args:{receiver_uid:42,text:'测试消息',confirm:true},dispatch:async(tool,args,{beforeDispatch})=>{assert.ok(beforeDispatch(tool,args));sends++;return {ok:true,receiver_uid:42,receipt:{success:true}}}})
   assert.equal(result.ok,matches);assert.equal(sends,Number(matches));assert.equal(x.calls(),1)
 }
})

test('private pause context and verified share draft stay in their own willingness prompts',async t=>{
 const prompts=[],x=fixture(t,{opportunityWindowMs:25,response:p=>{prompts.push(p);return JSON.stringify({action:'skip',reason:'暂时休息'})}})
 const pause={scene:'main',trigger:'main-conversation-short-pause',sourceKey:'pause:trusted-context',candidates:[{id:'pause_followon',kind:'owner_care',label:'真实停顿'}],evidence:{mainConversation:{status:'verified-current-exchange',current:{owner:'PRIVATE_OWNER_WORDS',assistant:'PRIVATE_ASSISTANT_WORDS'},previous:{owner:'PRIVATE_PRIOR',assistant:'PRIVATE_PRIOR_REPLY'}}},isCurrent:()=>true}
 const share={scene:'social-share',trigger:'video-selected',sourceKey:'share:trusted-draft',candidates:[{id:'share_video',kind:'share_video',label:'已核验分享'}],evidence:{candidateEvidence:{bvid:'BV1TxK2zCEir',draft:'PRIVATE_SHARE_DRAFT'}},isCurrent:()=>true}
 await Promise.all([pause,share,{scene:'video',trigger:'video-comment-consideration',sourceKey:'public:trusted-comment',candidates:[{id:'comment',kind:'video_comment',label:'公开评论'}]}].map(input=>x.actor.decide(input,{queueIfBusy:true})))
 assert.equal(prompts.length,3);assert.match(prompts[0],/PRIVATE_OWNER_WORDS/);assert.match(prompts[0],/PRIVATE_ASSISTANT_WORDS/);assert.match(prompts[0],/PRIVATE_PRIOR/);assert.doesNotMatch(prompts[0],/PRIVATE_SHARE_DRAFT/);assert.match(prompts[1],/PRIVATE_SHARE_DRAFT/);assert.doesNotMatch(prompts[1],/PRIVATE_OWNER_WORDS/);assert.doesNotMatch(prompts[2],/PRIVATE_/)
 const traces=JSON.stringify(x.trace.list());assert.match(traces,/main-short-pause-conversation/);assert.match(traces,/verified-share-draft/);assert.doesNotMatch(traces,/PRIVATE_/)
})


test('verified share decision seals exact final text, recipient and original source once',async t=>{
 const x=fixture(t,{response:()=>JSON.stringify({action:'act',candidateId:'share_video',reason:'想分享'})})
 const uid='42',bvid='BV1TxK2zCEir',sourceKey='share:'+uid+':'+bvid+':life-share:'+uid+':'+bvid
 const text='这条想分享给你\nhttps://www.bilibili.com/video/'+bvid
 const decision=await x.actor.decide({scene:'social-share',trigger:'video-selected',uid,sourceKey,
  candidates:[{id:'share_video',kind:'share_video',label:'已核验分享'}],evidence:{candidateEvidence:{bvid,draft:text}},isCurrent:()=>true})
 assert.equal(decision.ok,true)
 const payload={uid,targetKey:sourceKey,text}
 for(const bad of [{...payload,uid:'43'},{...payload,targetKey:sourceKey+'x'},{...payload,text:text+'!'},undefined])
   assert.equal(x.actor.verify(decision.proof,'share_video',bad).ok,false)
 assert.equal(x.actor.verify(decision.proof,'share_video',payload).ok,true)
 assert.equal(x.actor.verify(decision.proof,'share_video',payload).ok,false)
 assert.equal(x.calls(),1)
 x.actor.receipt(decision.proof,{status:'verified',receiptId:'test-share-receipt'})
 assert.equal(x.actor.verify(decision.proof,'share_video',payload).ok,false)
})

test('候选顺序不能改变最终表达的归属，错误输出按技术阻断记录',async t=>{
 let output,seen
 const x=fixture(t,{response:p=>{seen=p;return JSON.stringify(output)}})
 const reply={kind:'comment_reply',id:'answer',label:'回复讨论'},explore={kind:'explore_video',id:'look',label:'继续看'}
 const evidence={socialReply:{incoming:'你也喜欢这段吗',draftMessages:['节奏很好']}}
 output={action:'act',candidateId:'answer',reason:'想接话'}
 const missing=await x.decide({scene:'comment',candidates:[explore,reply],evidence})
 assert.match(seen,/comment_reply 只写 1 条/);assert.doesNotMatch(seen,/可增加 lifeSpeech/)
 assert.equal(missing.reason,'life-speech-required');assert.equal(missing.outcome,'unavailable');assert.equal(missing.proof,null)
 assert.equal(x.trace.list().runs[0].state,'blocked')
 output.lifeSpeech=['第一句','第二句']
 assert.equal((await x.decide({scene:'comment',candidates:[reply,explore],evidence})).reason,'life-speech-invalid')
 output={action:'act',candidateId:'look',reason:'还想看'}
 const look=await x.decide({scene:'comment',candidates:[reply,explore],evidence})
 assert.ok(look.ok);assert.equal(look.proof.kind,'explore_video');assert.equal(look.lifeSpeech,undefined)
 x.actor.receipt(look.proof,{status:'not-sent'})
 output={action:'act',candidateId:'answer',reason:'想接话',lifeSpeech:['我倒是喜欢开头那一小段。']}
 const yes=await x.decide({scene:'comment',candidates:[explore,reply],evidence})
 assert.deepEqual(yes.lifeSpeech,output.lifeSpeech);assert.equal(x.actor.verify(yes.proof,'comment_reply').ok,false)
 x.actor.receipt(yes.proof,{status:'not-sent'})
 assert.equal(x.calls(),4)
 assert.doesNotMatch(JSON.stringify(x.trace.list()),/节奏很好|喜欢开头/)
})
test('普通意愿候选按原场景接受沉默和延期，不附加不相关的输出要求',async t=>{
 let action,seen
 const x=fixture(t,{response:p=>{seen=p;return JSON.stringify({action,reason:'现在不想做'})}})
 for(const kind of ['dm_reply','dm_follow','dm_unfollow','comment_reply','write_dynamic','share_video','explore_video','reflect','owner_care','followup','video_like','video_collect','video_follow','video_unfollow','video_folder_delete','video_comment','dynamic_like','dynamic_comment','video_bundle','rest','social_read']){
  for(action of ['skip','defer']){
   const answer=await x.decide({candidates:[{id:'choice',kind,label:'本轮机会'}]})
   assert.equal(answer.action,action,kind);assert.equal(answer.proof,null);assert.equal(answer.invalid,false)
   assert.equal(seen.includes('lifeSpeech'),['comment_reply','dm_reply'].includes(kind))
   assert.equal(seen.includes('publicCommentText'),kind==='video_comment')
  }
 }
 assert.equal(x.calls(),42)
})
