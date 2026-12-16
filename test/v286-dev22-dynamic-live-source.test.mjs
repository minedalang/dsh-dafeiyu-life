import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createDailyDynamic} from '../lib/daily-dynamic.mjs'
import {createLifeWillingness} from '../lib/life-willingness.mjs'

const A='a'.repeat(16),B='b'.repeat(16),BV='BV1234567890',DAY=86400000,T0=Date.parse('2026-12-10T12:00:00Z')
const message='今天想起那个温暖的小画面，心里忽然变得软乎乎的，真想把这份温柔留久一点。'
const videoDraft={should_post:true,text:message,source_bvids:[BV],source_memory_ids:[],evidence_claims:[{type:'selected_video',bvid:BV}]}
const SID='e-1234567890abcdefab'
const socialDraft={...videoDraft,source_bvids:[],source_memory_ids:[SID],evidence_claims:[{type:'public_conversation',id:SID}]}
const fixture=async fn=>{
 const dataDir=mkdtempSync(join(tmpdir(),'dsh-dynamic-live-'));let now=T0,account=A,posts=0,epoch=0
 const getConfig=()=>({accountTag:account,masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDraftOnly:false,dailyDynamicDailyLimit:2,mainSessionMemoryHalfLifeDays:15})
 const g=createLifeMemoryGateway({dataDir,getConfig,getAccountTag:()=>account,now:()=>now})
 const watch=(key,note,tag=account,source='bili-life')=>g.recordEvents([{kind:'watch',key,bvid:BV,title:'温柔的影像',note,at:now,accountTag:tag,...(source==='main-session'?{experience:{source,metadata:true}}:{})}])
 const engine=(opts={})=>createDailyDynamic({dataDir,getConfig,now:()=>now,getAccountEpoch:()=>epoch,
   getPublicVideos:(ids,options)=>g.publicVideoEvidence(40,{ids,...options}),getPublicSocial:ids=>g.publicSocialEvidence(24,{ids}),
   invokeModel:async()=>JSON.stringify(videoDraft),publish:async()=>{posts++;return {status:'api_accepted_unverified'}},...opts})
 try{await fn({dataDir,g,watch,engine,advance:days=>{now+=days*DAY},switchAccount:a=>{account=a;epoch++},account:()=>account,posts:()=>posts})}
 finally{g.close();rmSync(dataDir,{recursive:true,force:true})}
}

test('动态生成期间原经历衰减后，同 BV 的新经历不得冒充原来源',()=>fixture(async f=>{
 f.watch('watch-old','第一次看到时的真实感受')
 const engine=f.engine({invokeModel:async()=>{
  f.advance(240);f.watch('watch-new','完全不同的第二次感受');return JSON.stringify(videoDraft)
 }})
 await assert.rejects(engine.createDraft(),/非真实已选视频/)
 assert.deepEqual(engine.list(),[]);assert.equal(f.posts(),0)
}))

test('动态草稿重启后只接受原活体经历；同 BV 重看不能复活已遗忘内容',()=>fixture(async f=>{
 f.watch('watch-old','第一次看到时的真实感受')
 const {draft}=await f.engine().createDraft()
 f.advance(240);f.watch('watch-new','完全不同的第二次感受')
 const restarted=f.engine()
 assert.equal((await restarted.sendDraft(draft.id,{manual:true})).skipped,'evidence-expired')
 assert.equal(restarted.list()[0].status,'draft');assert.equal(f.posts(),0)
}))

test('公开记忆同一 ID 的实际正文变化后，生成和重启后的发送都拒绝旧证据',()=>fixture(async f=>{
 let ownText='一起认真倾听不同想法让我感到很开心。'
 const getPublicSocial=()=>[{id:SID,day:'2026-12-10',ownText}]
 const options={getPublicSocial,invokeModel:async()=>JSON.stringify(socialDraft)}
 const initial=f.engine(options);const {draft}=await initial.createDraft()
 ownText='后来变成了另一段不同的交流内容。'
 assert.equal((await f.engine(options).sendDraft(draft.id,{manual:true})).skipped,'evidence-expired')
 const changed=f.engine({...options,invokeModel:async()=>{ownText='模型等待期间再次变化的正文。';return JSON.stringify(socialDraft)}})
 await assert.rejects(changed.createDraft(),/不可用的公开交流记忆/)
 assert.equal(f.posts(),0)
}))

test('原草稿已遗忘时不再把其正文重新注入模型上下文',()=>fixture(async f=>{
 f.watch('watch-old','第一次看到时的真实感受')
 const {draft}=await f.engine().createDraft()
 f.advance(240);f.watch('watch-new','全新的真实感受')
 let prompt=''
 const next=f.engine({invokeModel:async p=>{prompt=p;return JSON.stringify({should_post:false})}})
 assert.equal((await next.createDraft()).skipped,'ai-silence')
 assert.ok(!prompt.includes(draft.text));assert.equal(f.posts(),0)
}))

test('同 BV 更新但原经历仍清晰时，精确回查不被最新候选替代；原账号与隐私边界保留',()=>fixture(async f=>{
 f.watch('watch-old','第一次看到时的真实感受')
 const original=f.g.publicVideoEvidence()[0]
 const {draft}=await f.engine().createDraft()
 f.advance(1);f.watch('watch-new','全新的真实感受')
 f.watch('watch-private','主会话私人来源',A,'main-session')
 f.watch('watch-other','另一个账号的来源',B)
 assert.notEqual(f.g.publicVideoEvidence()[0].id,original.id)
 assert.deepEqual(f.g.publicVideoEvidence(40,{ids:[original.id]}),[original])
 const ledger=readFileSync(join(f.dataDir,'daily-dynamic','drafts.json'),'utf8')
 assert.match(ledger,/sourceProof/);assert.ok(original.experience);assert.ok(!ledger.includes(original.experience))
 f.switchAccount(B)
 assert.deepEqual(f.g.publicVideoEvidence(40,{ids:[original.id]}),[])
 assert.equal((await f.engine().sendDraft(draft.id,{manual:true})).skipped,'account-changed')
 f.switchAccount(A)
 assert.equal((await f.engine().sendDraft(draft.id,{manual:true})).ok,true)
 assert.equal(f.posts(),1)
 assert.equal((await f.engine().sendDraft(draft.id,{manual:true})).ok,false)
}))


test('existing exact owner draft requires a live one-use permission at final Node publisher launch',()=>fixture(async f=>{
 f.watch('watch-owner-draft','真实感受');const e=f.engine(),{draft}=await e.createDraft();let consumed=0
 assert.deepEqual(e.ownerDraftTargets('not requested'),[]);assert.deepEqual(e.ownerDraftTargets(draft.id),[{id:draft.id,text:draft.text}])
 const a={text:draft.text,current:()=>true,consume:()=>{consumed++;return false}}
 assert.equal((await e.sendDraft(draft.id,{manual:true,ownerDraftAdmission:{...a,text:'wrong'}})).status,'not-sent');assert.equal(consumed,0)
 assert.equal((await e.sendDraft(draft.id,{manual:true,ownerDraftAdmission:a})).status,'not-sent');assert.equal(consumed,1);assert.equal(f.posts(),0)
 assert.equal((await e.sendDraft(draft.id,{manual:true,ownerDraftAdmission:{...a,consume:()=>true}})).status,'published');assert.equal(f.posts(),1)
}))

test('owner draft menu does not expose forgotten draft text or replace its source with a later same-BV watch',()=>fixture(async f=>{
 f.watch('watch-menu-old','第一次真实感受');const e=f.engine(),{draft}=await e.createDraft()
 assert.deepEqual(e.ownerDraftTargets(draft.id),[{id:draft.id,text:draft.text}]);f.advance(1);f.watch('watch-menu-new','新的真实感受')
 assert.deepEqual(e.ownerDraftTargets(draft.id),[{id:draft.id,text:draft.text}]);f.advance(240);f.watch('watch-menu-recent','更新的观看经历')
 assert.deepEqual(e.ownerDraftTargets(draft.id),[]);assert.equal(e.list()[0].status,'draft');assert.equal(f.posts(),0)
}))

// Real Gateway + Life willingness + dynamic drafting. The simulated model
// and local receipt are not a platform publish or actual autonomous speech.
for(const mode of ['retain-original','forgotten-before-draft','forgotten-during-draft','account-changed-before-draft','account-roundtrip-before-draft','account-roundtrip-during-draft','skip']){
 test('Life 动态意愿沿用精确原公开材料：'+mode,()=>fixture(async f=>{
  f.watch('watch-intent-old','原始观察带来的温暖感受')
  const original=f.g.publicVideoEvidence()[0];let decisionCalls=0,draftCalls=0,draftPrompt='',receipts=[],selected=null
  const life=createLifeWillingness({dataDir:f.dataDir,getAccountTag:()=>A,getContext:()=>({}),invokeModel:async prompt=>{
    decisionCalls++;assert.match(prompt,/原始观察带来的温暖感受/);return JSON.stringify(mode==='skip'?{action:'skip',reason:'想休息'}:{action:'act',candidateId:'write_dynamic',style:'feeling',reason:'想分享当时的感受'})
  }})
  const engine=f.engine({chooseLife:async params=>{
    const choice=await life.decide({...params,scene:'dynamic'},{queueIfBusy:true})
    selected=choice
    if(mode==='skip'||!choice.ok)return choice
    if(mode==='account-changed-before-draft'){f.switchAccount(B);return choice}
    if(mode==='account-roundtrip-before-draft'){f.switchAccount(B);f.switchAccount(A);return choice}
    if(mode!=='forgotten-during-draft'){f.advance(mode==='forgotten-before-draft'?240:1);f.watch('watch-intent-new','后来的另一段观察不能替换原来的生活动机')}
    return choice
  },verifyLife:(proof,kind)=>life.verify(proof,kind),recordLife:(proof,row)=>{receipts.push(row.status);life.receipt(proof,row)},invokeModel:async prompt=>{
    draftCalls++;draftPrompt=prompt
    if(mode==='account-roundtrip-during-draft'){f.switchAccount(B);f.switchAccount(A)}
    if(mode==='forgotten-during-draft'){f.advance(240);f.watch('watch-intent-new','后来的另一段观察不能替换原来的生活动机')}
    return JSON.stringify(videoDraft)
  },publish:async()=>assert.fail('offline fixture must not publish'),getConfig:()=>({accountTag:f.account(),masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDraftOnly:true,dailyDynamicDailyLimit:2})})
  await engine.tick();assert.equal(decisionCalls,1);assert.equal(f.posts(),0);assert.equal(selected?.ok,mode!=='skip',JSON.stringify(selected))
  if(mode==='skip')assert.equal(selected.action,'skip')
  if(mode==='retain-original'){
   assert.equal(draftCalls,1);assert.match(draftPrompt,/原始观察带来的温暖感受/);assert.doesNotMatch(draftPrompt,/后来的另一段观察/)
   assert.equal(engine.list()[0].sourceProof.videos[0].episodeId,original.id);assert.deepEqual(receipts,['not-sent'])
  }else{
   assert.equal(draftCalls,['forgotten-during-draft','account-roundtrip-during-draft'].includes(mode)?1:0);assert.deepEqual(engine.list(),[])
   if(mode!=='skip')assert.deepEqual(receipts,['not-sent'])
   if(mode==='forgotten-before-draft'||mode==='forgotten-during-draft')assert.equal(engine.status().lastAutomaticOutcome.code,'evidence-expired')
  }
 }))
}

// A clock opening without a public source is not a real opportunity. It may
// later become one, without manufacturing a new timer or spending a model call.
for(const mode of ['empty','read-error'])test('无可用动态材料不消耗原考虑额度：'+mode,()=>fixture(async f=>{
 let fail=mode==='read-error',choices=0,drafts=0
 const engine=f.engine({getPublicVideos:ids=>{if(fail)throw Error('temporary source failure');return f.g.publicVideoEvidence(40,{ids})},
  chooseLife:async()=>{choices++;return {ok:true,style:'feeling',proof:{id:'approved'}}},
  recordLife:()=>{},verifyLife:()=>({ok:true}),invokeModel:async()=>{drafts++;return JSON.stringify(videoDraft)},
  getConfig:()=>({accountTag:f.account(),masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDraftOnly:true,dailyDynamicDailyLimit:1})})
 await engine.tick();fail=false
 assert.equal(engine.status().lastAutomaticCheck.code,mode==='empty'?'no-public-events':'source-read-unavailable')
 assert.equal(engine.status().autoAttemptsToday,0);assert.equal(choices,0);assert.equal(drafts,0)
 f.watch('watch-later','实际公开经历终于产生')
 await engine.tick();assert.equal(choices,1);assert.equal(drafts,1);assert.equal(engine.status().autoAttemptsToday,1)
 assert.equal(engine.list().length,1);assert.equal(f.posts(),0)
 await engine.tick();assert.equal(choices,1);assert.equal(engine.status().lastAutomaticCheck.code,'decision-quota')
}))

// Production Planner-owned lane. The old independent willingness must never
// run, and the only external effect is the simulated publisher below.
for(const mode of ['draft','publish','unknown','invalid','skip','forgotten','roundtrip','during','other-source'])test('统一动态精确选择及结算：'+mode,()=>fixture(async f=>{
 f.watch('planner-original','原始观察带来的温暖感受')
 const original=f.g.publicVideoEvidence()[0];let calls=0,prompt='',receipts=[]
 const life=createLifeWillingness({dataDir:f.dataDir,getAccountTag:f.account,getContext:()=>({}),invokeModel:async()=>assert.fail('second willingness')})
 const e=f.engine({plannerIntegrated:true,adoptPlannerDraft:p=>life.adoptOwnerDraftDecision(p),chooseLife:async()=>assert.fail('legacy willingness'),
  verifyLife:(proof,kind,payload)=>life.verify(proof,kind,payload),recordLife:(proof,row)=>{receipts.push(row.status);life.receipt(proof,row)},
  getPublicSocial:()=>[{id:SID,day:'2026-12-10',ownText:'另外一段无关公开交流'}],
  getConfig:()=>({accountTag:f.account(),masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDraftOnly:mode!=='publish'&&mode!=='unknown',dailyDynamicDailyLimit:2}),
  invokeModel:async p=>{calls++;prompt=p;if(mode==='during'){f.switchAccount(B);f.switchAccount(A)}return JSON.stringify(mode==='other-source'?socialDraft:videoDraft)},
  ...(mode==='unknown'?{publish:async()=>{throw Error('simulated uncertain result')}}:{})})
 assert.equal((await e.tick()).skipped,'planner-owned-expression');assert.equal(e.status().autoAttemptsToday,0)
 const candidate=e.preparePlannerExpression();assert.ok(candidate?.isCurrent());assert.equal(candidate.rows.length,2)
 assert.equal(candidate.rows[0].id,original.id)
 if(mode==='skip'){assert.equal(calls,0);assert.equal(e.status().autoAttemptsToday,0);return}
 if(mode==='forgotten'){f.advance(240);f.watch('planner-new','同 BV 新经历不可代替原始来源')}
 if(mode==='roundtrip'){f.switchAccount(B);f.switchAccount(A)}
 const result=await candidate.execute(mode==='invalid'?['invented-id']:[original.id],'feeling',()=>true)
 if(['forgotten','roundtrip','invalid'].includes(mode)){assert.equal(result.ok,false);assert.equal(calls,0);assert.equal(e.status().autoAttemptsToday,0);return}
 assert.equal(calls,1);assert.match(prompt,/原始观察带来的温暖感受/);assert.doesNotMatch(prompt,/另外一段无关公开交流/)
 assert.equal(e.status().autoAttemptsToday,1)
 if(mode==='during'||mode==='other-source'){assert.equal(result.ok,false);assert.deepEqual(e.list(),[]);assert.equal(f.posts(),0)}
 else if(mode==='draft'){assert.equal(result.status,'draft');assert.equal(f.posts(),0);assert.equal(e.list()[0].sourceProof.videos[0].episodeId,original.id)}
 else if(mode==='publish'){assert.equal(result.status,'published',JSON.stringify(result));assert.equal(f.posts(),1);assert.deepEqual(receipts,['accepted-unverified'])}
 else {assert.equal(result.status,'uncertain');assert.deepEqual(receipts,['uncertain']);assert.equal(e.list()[0].status,'uncertain')}
 assert.equal((await candidate.execute([original.id],'feeling',()=>true)).ok,false)
 assert.equal(calls,1)
}))

test('跨日草稿按实际发布尝试日计入原发布额度',()=>fixture(async f=>{
 f.watch('cross-day','真实感受');const e=f.engine(),{draft}=await e.createDraft();f.advance(1)
 assert.equal(e.status().usedToday,0);assert.equal((await e.sendDraft(draft.id,{manual:true})).status,'published');assert.equal(e.status().usedToday,1)
 f.advance(1);assert.equal(e.status().usedToday,0)
}))

// Old drafts were sealed without visual notes. New exact Episode drafts seal
// the actual bounded visual projection and cannot silently fall back to it.
for(const mode of ['legacy','visual-changed','forgotten','empty-visual'])test('精确视觉动态凭证兼容和失效：'+mode,()=>fixture(async f=>{
 const scene='画面展示木雕小鸟的制作过程'
 assert.equal(f.g.recordEvents([{kind:'watch',key:'video-explore:visual-proof',bvid:BV,title:'手工制作片段',at:T0,accountTag:A,visualObservationState:'fresh',experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:[scene]}}]).added,1)
 const original=f.g.publicVideoEvidence()[0],visual=f.g.publicVideoEvidence(40,{ids:[original.id],includeVisual:true})[0]
 assert.deepEqual(visual.visualObservation.sceneNotes,[scene]);assert.equal(original.visualObservation,undefined)
 let changed=false
 const life=createLifeWillingness({dataDir:f.dataDir,getAccountTag:f.account,getContext:()=>({}),invokeModel:async()=>assert.fail('second willingness')})
 const options={plannerIntegrated:true,adoptPlannerDraft:p=>life.adoptOwnerDraftDecision(p),getConfig:()=>({accountTag:f.account(),masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDraftOnly:true,dailyDynamicDailyLimit:2}),getPublicVideos:(ids,opts)=>f.g.publicVideoEvidence(40,{ids,...opts}).map(row=>changed&&row.visualObservation?{...row,visualObservation:{...row.visualObservation,sceneNotes:['模拟回查的不同视觉投影']}}:row)}
 const e=f.engine(options)
 if(mode==='empty-visual'){
  const withoutNotes=f.engine({...options,getPublicVideos:(ids,opts)=>f.g.publicVideoEvidence(40,{ids,...opts}).map(row=>row.visualObservation?{...row,visualObservation:{...row.visualObservation,sceneNotes:[]}}:row)})
  assert.equal(withoutNotes.preparePlannerExpression({observation:{memoryId:original.id,bvid:BV}}),null);assert.equal(withoutNotes.status().autoAttemptsToday,0);assert.equal(f.posts(),0);return
 }
 if(mode==='legacy'){
  const {draft}=await e.createDraft();assert.equal((await f.engine(options).sendDraft(draft.id,{manual:true})).ok,true);assert.equal(f.posts(),1);return
 }
 const prepared=e.preparePlannerExpression({observation:{memoryId:original.id,bvid:BV}})
 assert.ok(prepared.isCurrent());assert.deepEqual(prepared.rows[0].visualObservation.sceneNotes,[scene]);assert.equal((await prepared.execute([original.id],'feeling',()=>true)).status,'draft')
 const draft=e.list()[0];assert.equal(draft.sourceProof.videos[0].episodeId,original.id)
 if(mode==='visual-changed')changed=true
 else {f.advance(240);f.watch('same-bv-later','新的同 BV 观察')}
 assert.equal((await f.engine(options).sendDraft(draft.id,{manual:true})).skipped,'evidence-expired');assert.equal(f.posts(),0)
}))

// Planner admission diagnostics use the original policy, never spend budget
// or create a second willingness vote while merely inspecting opportunities.
for(const mode of ['disabled','master-or-platform-unavailable','quota-off','account-not-ready','no-public-events','source-read-unavailable','life-admission-unavailable','prepared'])test('普通 Life 动态候选诊断：'+mode,()=>fixture(async f=>{
 let readFails=mode==='source-read-unavailable',calls=0;const logs=[]
 if(mode==='prepared')f.watch('diagnostic-source','不应出现在诊断的公开经历正文')
 const e=f.engine({plannerIntegrated:mode!=='life-admission-unavailable',adoptPlannerDraft:()=>assert.fail('no choice yet'),
  getConfig:()=>({accountTag:mode==='account-not-ready'?'':f.account(),masterEnabled:mode!=='master-or-platform-unavailable',dailyDynamicEnabled:mode!=='disabled',dailyDynamicDraftOnly:true,dailyDynamicDailyLimit:mode==='quota-off'?0:2}),
  getPublicVideos:(ids,opts)=>{if(readFails)throw Error('private diagnostic text');return f.g.publicVideoEvidence(40,{ids,...opts})},
  logger:{info:s=>logs.push(s)},invokeModel:async()=>{calls++;assert.fail('admission must not invoke model')}})
 const candidate=e.preparePlannerExpression({onDiagnostic:()=>{throw Error('diagnostic unavailable')}});assert.equal(Boolean(candidate),mode==='prepared');if(candidate)assert.ok(candidate.isCurrent())
 readFails=false;const status=e.status();assert.equal(status.lastAutomaticCheck.code,mode);assert.equal(status.autoAttemptsToday,0);assert.equal(status.lastAutomaticOutcome,null);assert.equal(calls,0);assert.equal(f.posts(),0)
 assert.doesNotMatch(logs.join('\n'),/private diagnostic text|不应出现在诊断的公开经历正文|BV1234567890|aaaaaaaaaaaaaaaa/)
 if(mode==='prepared'){assert.equal(status.lastAutomaticCheck.videoCount,1);f.switchAccount(B);assert.equal(e.status().lastAutomaticCheck,null);assert.equal(candidate.isCurrent(),false);assert.equal(e.status().lastAutomaticCheck,null)}
}))

for(const mode of ['cooldown','decision-quota'])test('普通 Life 动态原额度诊断及既有回执：'+mode,()=>fixture(async f=>{
 f.watch('diagnostic-budget','真实公开观察');const id=f.g.publicVideoEvidence()[0].id
 const e=f.engine({plannerIntegrated:true,adoptPlannerDraft:()=>assert.fail('draft only'),getConfig:()=>({accountTag:f.account(),masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDraftOnly:true,dailyDynamicDailyLimit:mode==='cooldown'?2:1})})
 const candidate=e.preparePlannerExpression();assert.equal((await candidate.execute([id],'feeling',()=>true)).status,'draft')
 const old=e.status().lastAutomaticOutcome
 assert.equal(e.preparePlannerExpression(),null);const status=e.status()
 assert.equal(status.lastAutomaticCheck.code,mode);assert.deepEqual(status.lastAutomaticOutcome,old)
 assert.equal(status.autoAttemptsToday,1);assert.equal(f.posts(),0)
}))


test('发布满额仍保留原考虑额度内草稿，不取得发布意愿',()=>fixture(async f=>{
 const other='BV1234567891'
 f.g.recordEvents([{kind:'watch',key:'other-public-source',bvid:other,title:'另一段公开视频',at:T0,accountTag:A}]);
 let calls=0
 const e=f.engine({plannerIntegrated:true,adoptPlannerDraft:()=>assert.fail('no publishing proof'),invokeModel:async()=>{calls++;return JSON.stringify(calls===1?{...videoDraft,source_bvids:[other],evidence_claims:[{type:'selected_video',bvid:other}]}:{...videoDraft,text:'又遇见了不一样的小画面，好想把此刻的心情慢慢留在心里。'})},getConfig:()=>({accountTag:f.account(),masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDraftOnly:false,dailyDynamicDailyLimit:1})})
 const draft=(await e.createDraft()).draft;assert.equal((await e.sendDraft(draft.id,{manual:true})).ok,true)
 f.watch('draft-without-post','真实公开观察');const id=f.g.publicVideoEvidence().find(x=>x.bvid===BV).id
 const candidate=e.preparePlannerExpression();assert.ok(candidate);assert.equal(candidate.publishAvailable,false)
 assert.equal((await candidate.execute([id],'feeling',()=>true)).status,'draft');assert.equal(calls,2);assert.equal(f.posts(),1)
 assert.equal(e.preparePlannerExpression(),null);assert.equal(e.status().lastAutomaticCheck.code,'decision-quota')
}))
