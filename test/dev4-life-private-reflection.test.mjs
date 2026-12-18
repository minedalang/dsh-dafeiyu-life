import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {preparePrivateLifeEvent,canReadPrivate} from '../lib/life-private-policy.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createSocialInteractionCoordinator} from '../lib/social-interaction-coordinator.mjs'

const ACCOUNT_TAG='a'.repeat(16)
const at=Date.parse('2026-11-01T00:00:00.000Z')
const mk=()=>mkdtempSync(join(tmpdir(),'dafeiyu-private-life-'))
const config=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryAutoBili:true,mainSessionReflectionAuto:true,mainSessionReflectionMinCandidates:2,mainSessionMemoryHalfLifeDays:30})

test('私信过滤：敏感内容、陌生人身份和未经验证内容不得进入候选，实际文本不落盘',()=>{
 assert.equal(preparePrivateLifeEvent({source:'friend-dm',role:'stranger',uid:'456',accountTag:ACCOUNT_TAG,eventId:'a',text:'我喜欢游戏',at}),null)
 assert.equal(preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',accountTag:ACCOUNT_TAG,eventId:'a',text:'我的验证码是123456',at}),null)
 assert.equal(preparePrivateLifeEvent({source:'owner-dm',role:'owner',uid:'123',eventId:'a',text:'联系我13800000000',at}),null)
 assert.equal(preparePrivateLifeEvent({source:'owner-session',role:'owner',eventId:'a',text:'你为什么这么说',at}),null)
 const e=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',accountTag:ACCOUNT_TAG,eventId:'a',text:'我不想你主动给我发私信了，谢谢',semanticSummary:'对方明确表达减少主动联系的边界；应尊重这一请求。',at})
 assert.equal(e.visibility,'friend-private');assert.equal(e.subjectUid,'456')
 assert.doesNotMatch(JSON.stringify(e),/我不想你主动给我发私信了/)
 assert.match(e.text,/尊重/)
})

test('双层记忆隔离：主人与好友各自可回忆，公开评论/别的好友不可；私密档案仅留脱敏元数据',()=>{
 const dir=mk()
 try{
  const mem=createLifeMemoryGateway({dataDir:dir,getConfig:config,now:()=>at,getAccountTag:()=>ACCOUNT_TAG})
  const owner=preparePrivateLifeEvent({source:'owner-dm',role:'owner',uid:'123',eventId:'o1',text:'我最近累了，今天想轻松聊天',semanticSummary:'对方希望当下进行轻松交流；应尊重这一交流选择。',at})
  const friend=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',accountTag:ACCOUNT_TAG,eventId:'f1',text:'我不想你主动发私信',semanticSummary:'对方明确表达减少主动联系的边界；应尊重这一请求。',at})
  assert.equal(mem.recordEvents([owner,friend]).added,2)
  assert.ok(mem.recall({query:'轻松',domain:'main-session',role:'owner'}).some(e=>e.kind==='private-social'))
  assert.ok(mem.recall({query:'边界',domain:'bili-dm',role:'friend',actorUid:'456'}).some(e=>e.kind==='private-social'))
  assert.equal(mem.recall({query:'边界',domain:'bili-life',role:'friend',actorUid:'456'}).length,0)
  assert.equal(mem.recall({query:'边界',domain:'bili-dm',role:'friend',actorUid:'999'}).length,0)
  assert.equal(mem.recall({query:'轻松',domain:'bili-dm',role:'stranger',actorUid:'789'}).length,0)
  assert.equal(mem.reflectionEvidence([owner.key,friend.key]).length,0)
  assert.equal(mem.reflectionEvidence([friend.key],{visibility:'friend-private',subjectUid:'456'}).length,1)
  assert.equal(mem.reflectionEvidence([friend.key],{visibility:'owner-private',subjectUid:'owner'}).length,0)
  const archive=join(dir,'life-memory','archive',readdirSync(join(dir,'life-memory','archive'))[0])
  const record=readFileSync(archive,'utf8');assert.doesNotMatch(record,/我最近累了|我不想你主动/)
  assert.doesNotMatch(record,/尊重这项请求|更轻松的交流方式/)
  assert.doesNotMatch(record,/\"subjectUid\":\"456\"/,'永久档案不得保留好友明文 UID')
  mem.close()
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('分域反思：私密批次不能与公开混合，不能写入公开长期认识；伪造人格候选不能生效',async()=>{
 const dir=mk();const prompts=[],publicWrites=[],personality=[],emotions=[]
 try{
  const memory=createLifeMemoryGateway({dataDir:dir,getConfig:config,now:()=>at,getAccountTag:()=>ACCOUNT_TAG})
  const reflection=createLifeReflection({dataDir:dir,getConfig:config,memoryGateway:memory,now:()=>at,getAccountTag:()=>ACCOUNT_TAG,
    commitMemories:x=>{publicWrites.push(...x);return {added:x.length,rows:[]}},
    invokeModel:async prompt=>{prompts.push(prompt);return JSON.stringify({memories:[{candidate_ids:[JSON.parse(prompt.match(/<candidate_data>(.*?)<\/candidate_data>/s)[1])[0].id],insight:'我发现倾听对方明确表达的交流边界很重要',behavior:'以后我应该在交流中尊重这些边界',kind:'relationship',importance:.7}],trait_proposals:[{trait:'social_openness',direction:1,candidate_ids:['fake']}],mood_update:{mood:'warm',intensity:2,additional_feelings:[{mood:'sad',intensity:1}]}})},
    onEmotion:x=>emotions.push(x),onPersonalityProposals:x=>personality.push(...x),logger:{warn:()=>{}},getPersonalityEnabled:()=>true})
  const life=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:memory,lifeReflection:reflection,now:()=>at,logger:{warn:()=>{}}})
  const friend=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',accountTag:ACCOUNT_TAG,eventId:'a',text:'我不想你主动给我发私信',semanticSummary:'对方明确表达减少主动联系的边界；应尊重这一请求。',at})
  assert.equal((await life.recordEvents([friend],{reflect:true})).ok,true)
  const result=await reflection.reflect({force:true})
  assert.equal(result.ok,true);assert.equal(result.created,1)
  assert.equal(publicWrites.length,0);assert.equal(personality.length,0);assert.equal(emotions.length,0)
  assert.match(prompts[0],/私密经历/)
  assert.equal(memory.privateInsights({domain:'bili-life',role:'friend',actorUid:'456',query:'尊重'}).length,0)
  assert.equal(memory.privateInsights({domain:'bili-dm',role:'friend',actorUid:'999',query:'尊重'}).length,0)
  assert.equal(memory.privateInsights({domain:'bili-dm',role:'friend',actorUid:'456',query:'尊重'}).length,1)
  assert.equal(memory.privateInsights({domain:'main-session',role:'owner',query:'尊重'}).length,0)
  memory.close()
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('社交协调器可补偿好友私信派生经历，不在 outbox 保存原始消息',async()=>{
 const dir=mk()
 try{
  const memory=createLifeMemoryGateway({dataDir:dir,getConfig:config,now:()=>at,getAccountTag:()=>ACCOUNT_TAG})
  let failed=true
  const social=createSocialInteractionCoordinator({dataDir:dir,recordLifeEvent:()=>{if(failed){failed=false;return {ok:false,reason:'retry'}}return {ok:true}},logger:{warn:()=>{}}})
  const event=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',eventId:'m1',text:'我不想你主动联系我',semanticSummary:'对方明确表达减少主动联系的边界；应尊重这一请求。',at})
  assert.equal((await social.record({type:'incoming',source:'dm',role:'friend',actorUid:'456',eventKey:'m1',at,lifeEvent:event})).ok,false)
  const raw=readFileSync(social.file,'utf8')
  assert.doesNotMatch(raw,/我不想你主动联系我/)
  assert.equal((await social.flush()).pending,0)
  assert.equal((await social.record({type:'incoming',source:'dm',role:'friend',actorUid:'456',eventKey:'m1',at,lifeEvent:event})).duplicate,true)
  memory.close()
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev116: social projection read failure cannot permanently latch busy',async()=>{
 const dir=mk();try{
  let fail=true,writes=0;const social=createSocialInteractionCoordinator({dataDir:dir,recordLifeEvent:()=>{writes++;return {ok:!fail}},logger:{warn(){}}})
  const event=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',accountTag:ACCOUNT_TAG,eventId:'m1',text:'我不想你主动联系我',semanticSummary:'对方明确表达减少主动联系的边界；应尊重这一请求。',at})
  assert.equal((await social.record({type:'incoming',source:'dm',role:'friend',actorUid:'456',eventKey:'m1',at,lifeEvent:event})).ok,false)
  const original=readFileSync(social.file,'utf8');writeFileSync(social.file,'{broken');await assert.rejects(social.flush());writeFileSync(social.file,original);fail=false
  assert.equal((await social.flush()).pending,0);assert.equal(writes,2)
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('dev117: concurrent reflection instances share one durable claim and only one model call',async()=>{
 const dir=mk(),memory=createLifeMemoryGateway({dataDir:dir,getConfig:config,now:()=>at,getAccountTag:()=>ACCOUNT_TAG})
 const one=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',accountTag:ACCOUNT_TAG,eventId:'parallel-one',text:'我们以前一起玩游戏',semanticSummary:'对方提到以前共同参与游戏；这是其陈述，未核实具体经历。',at})
 const two=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',accountTag:ACCOUNT_TAG,eventId:'parallel-two',text:'我们之前一起讨论过游戏',semanticSummary:'对方提到此前共同讨论游戏；这是其陈述，未核实具体经历。',at:at+1})
 let calls=0
 const make=()=>createLifeReflection({dataDir:dir,getConfig:config,memoryGateway:memory,now:()=>at+10,getAccountTag:()=>ACCOUNT_TAG,commitMemories:()=>({added:0,rows:[]}),
  invokeModel:async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,30));return JSON.stringify({memories:[],note:'完成本轮评估',mood_update:{mood:'neutral',intensity:0}})},logger:{warn(){}}})
 try{
  memory.recordEvents([one,two]);const a=make(),b=make();a.addEvents([one,two],{accountTag:ACCOUNT_TAG});b.addEvents([one,two],{accountTag:ACCOUNT_TAG})
  const [first,second]=await Promise.all([a.reflect({force:true}),b.reflect({force:true})])
  assert.equal(first.ok,true);assert.equal(second.skipped,'busy');assert.equal(calls,1)
  assert.equal(a.list().filter(x=>x.status==='pending').length,0)
 }finally{memory.close();rmSync(dir,{recursive:true,force:true})}
})

test('dev117: private reflection replay after a committed-write interruption is idempotent across instances',async()=>{
 const dir=mk(),memory=createLifeMemoryGateway({dataDir:dir,getConfig:config,now:()=>at,getAccountTag:()=>ACCOUNT_TAG})
 const first=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',accountTag:ACCOUNT_TAG,eventId:'crash-one',text:'我们以前一起玩游戏',semanticSummary:'对方提到以前共同参与游戏；这是其陈述，未核实具体经历。',at})
 const second=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',accountTag:ACCOUNT_TAG,eventId:'crash-two',text:'我们之前一起讨论过游戏',semanticSummary:'对方提到此前共同讨论游戏；这是其陈述，未核实具体经历。',at:at+1})
 let modelCalls=0,interrupt=true
 const original=memory.recordPrivateInsights.bind(memory)
 memory.recordPrivateInsights=items=>{const result=original(items);if(interrupt){interrupt=false;throw Error('simulated-process-loss-after-private-commit')}return result}
 const make=()=>createLifeReflection({dataDir:dir,getConfig:config,memoryGateway:memory,now:()=>at+10,getAccountTag:()=>ACCOUNT_TAG,
  commitMemories:()=>{throw Error('private insights must never enter public identity memory')},
  invokeModel:async prompt=>{modelCalls++;const rows=JSON.parse(prompt.match(/<candidate_data>(.*?)<\/candidate_data>/s)[1]);return JSON.stringify({memories:[{candidate_ids:rows.map(x=>x.id),kind:'shared-experience',insight:modelCalls===1?'我记得对方曾与我一起讨论游戏，这是第一次提交的认识':'我发现对方曾与我一起玩游戏，这是重启后的不同表述',behavior:'',importance:.62,tags:[]}],note:'',mood_update:{mood:'neutral',intensity:0}})},logger:{warn(){}}})
 try{
  memory.recordEvents([first,second])
  const a=make();a.addEvents([first,second],{accountTag:ACCOUNT_TAG})
  const interrupted=await a.reflect({force:true});assert.equal(interrupted.ok,false);assert.equal(interrupted.failureCode,'reflection-storage-failed')
  assert.equal(memory.privateInsights({domain:'bili-dm',role:'friend',actorUid:'456',query:'游戏'}).length,1)
  const b=make();b.addEvents([first,second],{accountTag:ACCOUNT_TAG})
  const recovered=await b.reflect({force:true});assert.equal(recovered.ok,true);assert.equal(modelCalls,2)
  const insights=memory.privateInsights({domain:'bili-dm',role:'friend',actorUid:'456',query:'游戏'})
  assert.equal(insights.length,1);assert.match(insights[0].text,/第一次提交/);assert.doesNotMatch(insights[0].text,/重启后的不同表述/)
  const stored=JSON.parse(readFileSync(join(dir,'life-memory','private-insights.json'),'utf8'))
  assert.equal(stored.rows.filter(x=>x.reflectionKey).length,1)
 }finally{memory.close();rmSync(dir,{recursive:true,force:true})}
})

test('dev117: reflection status reports an unavailable candidate ledger instead of a false empty success',()=>{
 const dir=mk(),memory=createLifeMemoryGateway({dataDir:dir,getConfig:config,now:()=>at,getAccountTag:()=>ACCOUNT_TAG})
 const reflection=createLifeReflection({dataDir:dir,getConfig:config,memoryGateway:memory,commitMemories:()=>({added:0,rows:[]}),invokeModel:async()=>{throw Error('model must not be called')},now:()=>at,logger:{warn(){}}})
 try{
  writeFileSync(reflection.file,'{"schema":1,"candidates":{}}\\n')
  const before=readFileSync(reflection.file,'utf8'),status=reflection.status()
  assert.equal(status.ok,false);assert.equal(status.ledgerAvailable,false);assert.equal(status.reason,'candidate-ledger-unavailable');assert.equal(status.pending,null)
  assert.equal(readFileSync(reflection.file,'utf8'),before,'diagnostics must not replace the unreadable ledger')
  assert.match(readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),/data\.ledgerAvailable===false/,'the UI must not present an unreadable ledger as an empty queue')
 }finally{memory.close();rmSync(dir,{recursive:true,force:true})}
})

test('dev147 原始否定、引用或偏好句子不能触发固定私人认知，保留已提炼语义的 ACL',()=>{
 const base={source:'owner-session',role:'owner',eventId:'dev147',at,accountTag:ACCOUNT_TAG}
 for(const text of ['我没有说我讨厌音乐。','她说不要联系我','我喜欢游戏'])assert.equal(preparePrivateLifeEvent({...base,text}),null)
 const text='我没有说我讨厌音乐。',semanticSummary='对方澄清之前没有表达对音乐的厌恶。'
 assert.equal(preparePrivateLifeEvent({...base,text,semanticSummary}).text,semanticSummary)
 assert.equal(preparePrivateLifeEvent({...base,text:'我的验证码是123456',semanticSummary}),null)
 assert.equal(preparePrivateLifeEvent({...base,role:'stranger',text,semanticSummary}),null)
})


test('CP5-B actual owner reflection is recalled from exact live same-account sources only',async()=>{
 const dir=mk();let clock=at+10,tag=ACCOUNT_TAG,modelCalls=0
 const memory=createLifeMemoryGateway({dataDir:dir,getConfig:config,now:()=>clock,getAccountTag:()=>tag})
 const one=preparePrivateLifeEvent({source:'owner-dm',role:'owner',uid:'123',accountTag:ACCOUNT_TAG,eventId:'owner-reflection-one',text:'我想慢慢学习',semanticSummary:'主人提到学习时希望保留耐心和自由。',at})
 const two=preparePrivateLifeEvent({source:'owner-session',role:'owner',accountTag:ACCOUNT_TAG,eventId:'owner-reflection-two',text:'可以慢慢理解',semanticSummary:'主人交流中提到理解复杂问题需要时间。',at:at+1})
 const friend=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'456',accountTag:ACCOUNT_TAG,eventId:'friend-reflection',text:'我喜欢游戏',semanticSummary:'对方提及游戏相关兴趣与交流。',at})
 const recognition='我发现耐心倾听比急着得出结论更重要'
 const reflection=createLifeReflection({dataDir:dir,getConfig:config,memoryGateway:memory,now:()=>clock,getAccountTag:()=>tag,commitMemories:()=>{throw Error('private must not be public')},
  invokeModel:async prompt=>{modelCalls++;const rows=JSON.parse(prompt.match(/<candidate_data>(.*?)<\/candidate_data>/s)[1]);return JSON.stringify({memories:[{candidate_ids:rows.map(x=>x.id),kind:'relationship',insight:recognition,behavior:'以后我会多留意交流中的真实感受',importance:.7}],mood_update:{mood:'neutral',intensity:0}})},logger:{warn(){}}})
 try{
  assert.ok(one&&two&&friend);assert.equal(memory.recordEvents([one,two,friend]).added,3)
  reflection.addEvents([one,two],{accountTag:tag});const result=await reflection.reflect({force:true});assert.equal(result.created,1,JSON.stringify(result));assert.equal(modelCalls,1)
  const rows=memory.ownerInnerRecognitionContext({accountTag:tag});assert.equal(rows.length,1);assert.match(rows[0].summary,new RegExp(recognition));assert.equal(rows[0].source,'owner-reflection')
  assert.deepEqual(memory.ownerInnerRecognitionContext({accountTag:tag,ids:[rows[0].id]}),rows)
  assert.equal(memory.publicSocialEvidence().length,0)
  assert.equal(memory.recordPrivateInsights([{text:'我记得对方讨论游戏中的一些问题',visibility:'friend-private',subjectUid:'456',sourceKey:friend.key}]).added,1)
  assert.deepEqual(memory.ownerInnerRecognitionContext({accountTag:tag}),rows)
  tag='b'.repeat(16);assert.deepEqual(memory.ownerInnerRecognitionContext({accountTag:tag}),[]);assert.deepEqual(memory.ownerInnerRecognitionContext({accountTag:ACCOUNT_TAG}),[])
  tag=ACCOUNT_TAG;clock+=200*86400000;assert.deepEqual(memory.ownerInnerRecognitionContext({accountTag:tag,ids:[rows[0].id]}),[])
 }finally{memory.close();rmSync(dir,{recursive:true,force:true})}
})


test('authorized owner-Session recognition source filter and private lifecycle preserve source/replay identity',()=>{
 const dir=mkdtempSync(join(tmpdir(),'life-private-recognition-revision-'))
 let tag=ACCOUNT_TAG,clock=Date.now(),allowed=true
 const memory=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>tag,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15}),now:()=>clock})
 const text='我逐渐意识到认真倾听能让讨论变得更有意义。',revised='我重新体会到理解一个观点需要留出思考空间。'
 function source(kind,id){return {kind:'private-social',key:'private:'+kind+':'+String(id).padStart(20,'0'),source:kind,visibility:'owner-private',subjectUid:'owner',accountTag:tag,sensitivity:'low',privacyReviewed:true,text:'我与主人交流过学习方法和讨论经验。',at:clock}}
 const session=source('owner-session',1),dm=source('owner-dm',2)
 try{
  assert.equal(memory.recordEvents([session,dm]).added,2)
  const item={text,visibility:'owner-private',subjectUid:'owner',sourceKey:session.key,evidenceKeys:[session.key],reflectionKey:'pr-'+'a'.repeat(64)+'-0'}
  const id=memory.recordPrivateInsights([item]).rows[0].id
  assert.equal(memory.recordPrivateInsights([{...item,sourceKey:dm.key,evidenceKeys:[dm.key],reflectionKey:'pr-'+'b'.repeat(64)+'-0'}, {...item,text:revised,evidenceKeys:[session.key,dm.key],reflectionKey:'pr-'+'c'.repeat(64)+'-0'}]).added,2)
  const read=()=>memory.ownerInnerRecognitionContext({accountTag:tag,ownerSessionOnly:true})
  const privateRead=()=>memory.ownerInnerRecognitionContext({accountTag:tag,ids:[id]})
  const first=read();assert.equal(first.length,1);assert.equal(first[0].id,id)
  const update=(op,text,proof=first[0].proof)=>memory.updateOwnerRecognition({accountTag:tag,id,op,text,proof,isCurrent:()=>allowed})
  allowed=false;assert.equal(update('revise',revised).ok,false);allowed=true
  assert.equal(update('revise',revised).ok,true)
  assert.deepEqual(read(),[]);assert.equal(privateRead()[0].summary,revised);assert.notEqual(privateRead()[0].proof,first[0].proof)
  assert.ok(memory.privateInsightCandidates({domain:'main-session',role:'owner'}).every(r=>r.id!==id))
  assert.ok(memory.privateInsights({domain:'bili-public-understanding',role:'owner'}).every(r=>r.id!==id))
  assert.equal(update('release',undefined).ok,false)
  assert.equal(memory.recordPrivateInsights([item]).added,0)
  const current=privateRead()[0];assert.equal(update('release',undefined,current.proof).ok,true)
  assert.deepEqual(read(),[])
  assert.ok(memory.privateInsightCandidates({domain:'main-session',role:'owner'}).every(r=>r.id!==id))
  assert.equal(memory.recordPrivateInsights([item]).added,0)
  const ledger=JSON.parse(readFileSync(join(dir,'life-memory','private-insights.json'),'utf8'))
  assert.equal(ledger.schema,2);assert.equal(ledger.rows.find(r=>r.id===id).released,true)
  assert.deepEqual(ledger.rows.find(r=>r.id===id).evidenceKeys,[session.key])
  memory.close()
  const reopened=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>tag,getConfig:()=>({mainSessionMemoryEnabled:true}),now:()=>clock})
  try{assert.deepEqual(reopened.ownerInnerRecognitionContext({accountTag:tag,ownerSessionOnly:true}),[]);assert.equal(reopened.recordPrivateInsights([item]).added,0)}finally{reopened.close()}
 }finally{memory.close();rmSync(dir,{recursive:true,force:true})}
})
