import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {createAccountBinding} from '../lib/account-binding.mjs'
import {createEmotionalState} from '../lib/emotional-state.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createCandidateEpisodicStore,openCandidateEpisodicStorage} from '../lib/episodic-sqlite-migration.mjs'

let DatabaseSync
try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{}
const sqliteOnly={skip:DatabaseSync?false:'当前 Node 未提供 node:sqlite；JSON 权威及 SQLite 引擎另有独立回归'}
const A='a'.repeat(16),B='b'.repeat(16),T=Date.parse('2026-12-18T12:00:00Z')
const credential=uid=>({dedeuserid:String(uid),sessdata:'session-'+uid,bili_jct:'csrf-'+uid,buvid3:'fixture'})
const config={mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30,mainSessionMemoryMaxItems:6,mainSessionMemoryMaxChars:900,mainSessionMemoryFactsMax:3}

function openRuntime(root,clock,initialTag){
 const scope={tag:initialTag}
 const account=createAccountBinding({dataDir:root,now:()=>clock,verifier:async c=>({uid:c.dedeuserid,username:'鱼鱼账号'+c.dedeuserid})})
 const emotion=createEmotionalState({dataDir:root,now:()=>clock})
 const episodicStorage=openCandidateEpisodicStorage(join(root,'life-memory','episodic.sqlite3'))
 const life=createLifeMemoryGateway({dataDir:root,getConfig:()=>config,getAccountTag:()=>scope.tag,now:()=>clock,episodicStorage,logger:{warn(){}}})
 const stable=[{id:'identity-name',text:'主人平时叫我鱼鱼，我喜欢自然地聊天。',事实键:'身份.称呼',category:'stable_profile',source:'owner-approved',importance:1,createdAt:new Date(T).toISOString()}]
 const retriever=createMemoryRetriever({getMemories:()=>stable,getConfig:()=>config,getAccount:()=>account.status(),getEpisodes:(query,options)=>life.recall({query,domain:options?.domain||'main-session',role:options?.role||'owner',actorUid:options?.actorUid||'',maxItems:options?.maxItems||6,maxChars:options?.maxChars||800}),getEpisodeCandidates:options=>life.semanticCandidates(options),now:()=>clock,logger:{warn(){}}})
 return {account,emotion,life,retriever,setScope:value=>{scope.tag=value}}
}
function watch(key,accountTag,title,clock){return {kind:'watch',key,bvid:key.endsWith('A')?'BV1234567890':'BV1234567891',title,at:clock,accountTag,experience:{metadata:true,source:'bili-life',evidenceSchema:'life-video-evidence/v1'}}}

async function switchTo(runtime,uid,tag){
 await runtime.account.stage(credential(uid));await runtime.account.activate({expectedUid:uid})
 runtime.account.acknowledgeRestart();runtime.account.resume({expectedUid:uid});runtime.setScope(tag)
}

test('SQLite authority preserves one Life identity, emotion and account-scoped experiences through A→B→A and process-style reopen',sqliteOnly,async t=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-unified-subject-sqlite-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 mkdirSync(join(root,'life-memory'),{recursive:true})
 writeFileSync(join(root,'bili_credential.json'),JSON.stringify(credential('10001')))
 const db=new DatabaseSync(join(root,'life-memory','episodic.sqlite3'))
 try{createCandidateEpisodicStore(db).replace({version:1,episodes:[],archiveKeys:[],updatedAt:0,migrated:false})}finally{db.close()}
 let runtime=openRuntime(root,T,A),identity=runtime.account.characterId()
 try{
  assert.equal(runtime.account.status().blocked,false)
  runtime.emotion.update({mood:'warm',intensity:2,source:'main-session'})
  assert.equal(runtime.life.recordEvents([watch('watch-A',A,'A账号的木雕观察',T)]).added,1)
  await switchTo(runtime,'20002',B)
  assert.equal(runtime.account.characterId(),identity)
  assert.equal(runtime.life.recall({query:'木雕',domain:'bili-explore',kinds:['watch']}).length,0)
  assert.equal(runtime.life.recordEvents([watch('watch-B',B,'B账号的园艺观察',T)]).added,1)
 }finally{runtime.life.close?.()}

 // Re-open every authority with B active; the SQLite snapshot must not merge A's experiences.
 runtime=openRuntime(root,T,B)
 try{
  assert.equal(runtime.account.status().blocked,false)
  assert.equal(runtime.account.characterId(),identity,'character UUID survives a complete binding reload')
  assert.equal(runtime.emotion.snapshot({includeHistory:false}).mood,'warm','character emotion survives reload independently of platform UID')
  assert.match(runtime.retriever.localContext('我是谁，主人怎么称呼我','chat'),/鱼鱼/)
  assert.equal(runtime.life.recall({query:'园艺',domain:'bili-explore',kinds:['watch']}).length,1,'B scoped experience survives SQLite re-open')
  assert.equal(runtime.life.recall({query:'木雕',domain:'bili-explore',kinds:['watch']}).length,0,'A scoped experience remains excluded while B is active')
  await switchTo(runtime,'10001',A)
  assert.equal(runtime.life.recall({query:'木雕',domain:'bili-explore',kinds:['watch']}).length,1)
  assert.equal(runtime.life.recall({query:'园艺',domain:'bili-explore',kinds:['watch']}).length,0)
 }finally{runtime.life.close?.()}

 // Re-open once more with A active; no in-memory cache is reused.
 runtime=openRuntime(root,T,A)
 try{
  assert.equal(runtime.account.status().blocked,false)
  assert.equal(runtime.account.characterId(),identity)
  assert.equal(runtime.emotion.snapshot({includeHistory:false}).mood,'warm')
  assert.match(runtime.retriever.localContext('我是谁，主人怎么称呼我','chat'),/鱼鱼/)
  assert.equal(runtime.life.recall({query:'木雕',domain:'bili-explore',kinds:['watch']}).length,1)
  assert.equal(runtime.life.recall({query:'园艺',domain:'bili-explore',kinds:['watch']}).length,0)
  const emotionFile=readFileSync(join(root,'life-memory','emotional-state.json'),'utf8')
  assert.doesNotMatch(emotionFile,/10001|20002|session-10001|session-20002/)
 }finally{runtime.life.close?.()}
})
