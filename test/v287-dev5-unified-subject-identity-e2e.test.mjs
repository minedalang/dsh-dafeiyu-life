import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createAccountBinding} from '../lib/account-binding.mjs'
import {createEmotionalState} from '../lib/emotional-state.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {projectLifeDecisionState} from '../lib/life-system-integration.mjs'
import {composeLifeVoiceContext} from '../lib/life-voice-context.mjs'

const A='a'.repeat(16),B='b'.repeat(16),T=Date.parse('2026-12-18T12:00:00Z')
const credential=uid=>({dedeuserid:String(uid),sessdata:'session-'+uid,bili_jct:'csrf-'+uid,buvid3:'fixture'})
const config={mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30,mainSessionMemoryMaxItems:6,mainSessionMemoryMaxChars:900,mainSessionMemoryFactsMax:3}

async function fixture(run){
 const root=mkdtempSync(join(tmpdir(),'dsh-unified-subject-'))
 let clock=T,account,tag=A,epoch=0
 try{
  writeFileSync(join(root,'bili_credential.json'),JSON.stringify(credential('10001')))
  account=createAccountBinding({dataDir:root,now:()=>clock,verifier:async c=>({uid:c.dedeuserid,username:'鱼鱼账号'+c.dedeuserid})})
  const identity=account.characterId()
  const emotion=createEmotionalState({dataDir:root,now:()=>clock})
  const life=createLifeMemoryGateway({dataDir:root,getConfig:()=>config,getAccountTag:()=>tag,now:()=>clock,logger:{warn(){}}})
  const stable=[{id:'identity-name',text:'主人平时叫我鱼鱼，我喜欢自然地聊天。',事实键:'身份.称呼',category:'stable_profile',source:'owner-approved',importance:1,createdAt:new Date(T).toISOString()}]
  const retriever=createMemoryRetriever({getMemories:()=>stable,getConfig:()=>config,getAccount:()=>account.status(),getEpisodes:(query,options)=>life.recall({query,domain:options?.domain||'main-session',role:options?.role||'owner',actorUid:options?.actorUid||'',maxItems:options?.maxItems||6,maxChars:options?.maxChars||800}) ,getEpisodeCandidates:options=>life.semanticCandidates(options),now:()=>clock,logger:{warn(){}}})
  const switchTo=async uid=>{
   account.stage(credential(uid));await account.activate({expectedUid:uid})
   account.acknowledgeRestart();account.resume({expectedUid:uid})
   epoch++
   tag=uid==='10001'?A:B
  }
  const watch=(key,accountTag,title)=>({kind:'watch',key,bvid:key.endsWith('A')?'BV1234567890':'BV1234567891',title,at:clock,accountTag,experience:{metadata:true,source:'bili-life',evidenceSchema:'life-video-evidence/v1'}})
  try{return await run({root,account,identity,emotion,life,retriever,switchTo,watch,get tag(){return tag},get epoch(){return epoch},clock:()=>clock,setClock:v=>clock=v})}
  finally{life.close?.()}
 }finally{rmSync(root,{recursive:true,force:true})}
}

test('same Life UUID, resident identity memory and emotional state survive A→B→A while experiences stay account-scoped',()=>fixture(async f=>{
 assert.equal(f.account.status().blocked,false)
 const character=f.identity
 assert.equal(f.account.characterId(),character)
 f.emotion.update({mood:'warm',intensity:2,source:'main-session'})
 const moodBefore=f.emotion.snapshot({includeHistory:false})
 assert.equal(moodBefore.mood,'warm')
 assert.equal(f.life.recordEvents([f.watch('watch-A',A,'A账号的木雕观察')]).added,1)
 const memoryBefore=f.retriever.localContext('我是谁，主人怎么称呼我','chat')
 assert.match(memoryBefore,/鱼鱼/)
 assert.equal(f.life.recall({query:'木雕',domain:'bili-explore',kinds:['watch']}).length,1)

 await f.switchTo('20002')
 assert.equal(f.account.characterId(),character,'B账号仍属于同一条鱼')
 assert.equal(f.emotion.snapshot({includeHistory:false}).mood,'warm','角色情绪状态没有被账号切换重建')
 assert.match(f.retriever.localContext('我是谁，主人怎么称呼我','chat'),/鱼鱼/,'稳定身份记忆仍由同一 Retriever 提供')
 assert.equal(f.life.recall({query:'木雕',domain:'bili-explore',kinds:['watch']}).length,0,'A账号经历不得投影到B账号公开生活范围')
 assert.equal(f.life.recordEvents([f.watch('watch-B',B,'B账号的园艺观察')]).added,1)
 assert.equal(f.life.recall({query:'园艺',domain:'bili-explore',kinds:['watch']}).length,1)

 await f.switchTo('10001')
 assert.equal(f.account.characterId(),character)
 assert.equal(f.emotion.snapshot({includeHistory:false}).mood,'warm')
 assert.equal(f.life.recall({query:'木雕',domain:'bili-explore',kinds:['watch']}).length,1,'回到A后恢复A自己的经历')
 assert.equal(f.life.recall({query:'园艺',domain:'bili-explore',kinds:['watch']}).length,0,'B经历不串入A')
 const emotionFile=readFileSync(join(f.root,'life-memory','emotional-state.json'),'utf8')
 assert.doesNotMatch(emotionFile,/10001|20002|session-10001|session-20002/,'角色情绪文件不记录账号凭据或UID')
}))

test('all conversational and Life decision scenes render the same role identity and current emotion',()=>fixture(f=>{
 f.emotion.update({mood:'curious',intensity:2,source:'comment'})
 const emotion=f.emotion.ownerContext()
 for(const scene of ['main','owner-dm','dm','comment','todo-followup','social-share','dynamic','planner']){
  const maxChars=scene==='planner'?1900:scene==='comment'?2700:2900
  const voice=composeLifeVoiceContext({scene,persona:'同一条大肥鱼',lore:'共同世界观',growth:'共同成长风格',personality:'当前成长人格',emotion,relationship:scene==='dm'?'当前对象关系':'',maxChars})
  assert.match(voice,/同一条大肥鱼/,scene)
  assert.match(voice,/当前连续情绪/,scene)
  assert.match(voice,/好奇心/,scene)
  assert.ok(voice.length<=maxChars,`${scene} exceeded its existing prompt budget`)
 }
}))

test('paired Voice explains only supplied fields, never reads another state; unpaired voice stays full',()=>fixture(f=>{
 let reads=0,enabled=true
 const e=createEmotionalState({dataDir:f.root,isEnabled:()=>enabled,now:()=>{reads++;return T}})
 let projection=projectLifeDecisionState(e.snapshot({includeHistory:false}))
 assert.match(e.ownerContext({decisionState:projection}),/尚未记录新的即时感受或长期心境/)
 assert.ok(e.update({mood:'curious',intensity:2,additionalFeelings:[{mood:'sad',intensity:1}],summary:'PRIVATE-FEELING-SOURCE'}).ok)
 projection=projectLifeDecisionState(e.snapshot({includeHistory:false}))
 const before=reads,voice=e.ownerContext({decisionState:projection})
 assert.equal(reads,before)
 assert.match(voice,/longTermMood.*shortTermValence.*feelings/)
 assert.match(voice,/energy\/curiosity\/sociality/)
 assert.match(voice,/结合当前语境自由表达，可以同时有不同感受，不必迎合单一标签。它是会衰减的角色状态，不是生理测量；不要编造原因，不要把状态归因给某个人，也不要为了符合状态而违背真实内容或隐私边界。/)
 assert.doesNotMatch(voice,/长期心境正负度=|即时综合正负度=|活力 \d|PRIVATE-FEELING-SOURCE/)
 for(const state of [{status:'unavailable'},{status:'disabled'},null]){
  const short=e.ownerContext({decisionState:state})
  assert.match(short,state?.status==='disabled'?/情绪系统已关闭/:/不可用，不推测当前心情/)
 }
 assert.equal(reads,before)
 const full=e.ownerContext()
 assert.ok(reads>before)
 assert.match(full,/独立长期心境正负度=-?\d+.*即时综合正负度=-?\d+/)
 assert.match(full,/活力 \d+\/100、好奇心 \d+\/100、社交意愿 \d+\/100/)
 assert.equal(e.ownerContext({decisionState:undefined}),full)
 enabled=false;assert.equal(e.ownerContext(),'【情绪系统已关闭】')
}))

test('production composition uses one shared identity/emotion/retrieval/gateway authority, not per-channel copies',()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 assert.equal((source.match(/createEmotionalState\(/g)||[]).length,1)
 assert.equal((source.match(/createMemoryRetriever\(/g)||[]).length,1)
 assert.equal((source.match(/createLifeMemoryGateway\(/g)||[]).length,1)
 assert.match(source,/getHistoryIdentity:\(\)=>accountBinding\.characterId\(\)/)
 assert.match(source,/getRetriever:\s*\(\)\s*=>\s*memoryRetriever/)
 assert.match(source,/getIdentityPrompt:\s*\(\)\s*=>\s*\{\s*const voice=lifeVoiceContext\(\{scene:'main'/)
 assert.match(source,/getLifeVoice:\(\{maxChars=1900,decisionState\}=\{\}\)=>lifeVoiceContext\(\{scene:'planner',maxChars,decisionState\}\)/)
 assert.match(source,/if\(scene==='planner'\)\{\s*try\{emotion=emotionalState\.ownerContext\(\{decisionState\}\)/)
 assert.match(source,/getPersona:batch=>buildInteractionPersona\(batch\)/)
 assert.match(source,/const buildInteractionPersona=.*?lifeVoiceContext\(\{scene,uid,query/s)
 assert.match(source,/const lifeVoiceContext=\(/)
 assert.match(source,/emotionalState\.ownerContext\(\)/)
 assert.match(source,/getLifeWorldEvidence:\(\{query='',includeMemories=true\}\)=>/)
})
