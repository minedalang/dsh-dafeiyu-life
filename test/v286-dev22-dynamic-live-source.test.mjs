import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createDailyDynamic} from '../lib/daily-dynamic.mjs'

const A='a'.repeat(16),B='b'.repeat(16),BV='BV1234567890',DAY=86400000,T0=Date.parse('2026-12-10T12:00:00Z')
const message='今天想起那个温暖的小画面，心里忽然变得软乎乎的，真想把这份温柔留久一点。'
const videoDraft={should_post:true,text:message,source_bvids:[BV],source_memory_ids:[],evidence_claims:[{type:'selected_video',bvid:BV}]}
const SID='e-1234567890abcdefab'
const socialDraft={...videoDraft,source_bvids:[],source_memory_ids:[SID],evidence_claims:[{type:'public_conversation',id:SID}]}
const fixture=async fn=>{
 const dataDir=mkdtempSync(join(tmpdir(),'dsh-dynamic-live-'));let now=T0,account=A,posts=0
 const getConfig=()=>({accountTag:account,masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDraftOnly:false,dailyDynamicDailyLimit:2,mainSessionMemoryHalfLifeDays:15})
 const g=createLifeMemoryGateway({dataDir,getConfig,getAccountTag:()=>account,now:()=>now})
 const watch=(key,note,tag=account,source='bili-life')=>g.recordEvents([{kind:'watch',key,bvid:BV,title:'温柔的影像',note,at:now,accountTag:tag,...(source==='main-session'?{experience:{source,metadata:true}}:{})}])
 const engine=(opts={})=>createDailyDynamic({dataDir,getConfig,now:()=>now,
   getPublicVideos:ids=>g.publicVideoEvidence(40,{ids}),getPublicSocial:ids=>g.publicSocialEvidence(24,{ids}),
   invokeModel:async()=>JSON.stringify(videoDraft),publish:async()=>{posts++;return {status:'api_accepted_unverified'}},...opts})
 try{await fn({dataDir,g,watch,engine,advance:days=>{now+=days*DAY},switchAccount:a=>{account=a},posts:()=>posts})}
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
