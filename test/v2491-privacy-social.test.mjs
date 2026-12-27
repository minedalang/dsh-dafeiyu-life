import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {observeFriendInterest,friendInterestSummary,learnedFriendContext,clearFriendLearning,listFriendLearning} from '../lib/friend-learning.mjs'
import {createSocialIntentEngine} from '../lib/social-intentions.mjs'
import {receiveRecommendations} from '../lib/video-recommendations.mjs'
import {collectLocalLifeEvents} from '../lib/local-life-source.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
const src=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')
const mk=()=>mkdtempSync(join(tmpdir(),'dafeiyu-v2491-'))
const FRIENDS=JSON.stringify([{uid:'11111',name:'小A',dm:true},{uid:'22222',name:'小B',dm:true}])
const BV='BV19SJi6VEj1'

test('隐私：不同 UID 绝不放在同一次模型请求；私信与评论也不串线',async()=>{
 const calls=[]
 const batcher=createInteractionBatcher({delayMs:2,batchSize:8,getPersona:()=>'',invoke:async p=>{
   calls.push(p)
   const input=JSON.parse(p.slice(p.lastIndexOf('消息：')+3))
   assert.ok(input.every(x=>x.uid===input[0].uid&&x.kind===input[0].kind))
   return JSON.stringify({items:input.map(x=>({id:x.id,action:'reply',reply:'收到'}))})
 }})
 try{
   const result=await Promise.all([
     batcher.generate({kind:'dm',uid:'11111',text:'我喜欢猫咪，私密记录A',identityContext:'秘密A'}),
     batcher.generate({kind:'dm',uid:'22222',text:'我喜欢猫咪，私密记录B',identityContext:'秘密B'}),
     batcher.generate({kind:'comment',uid:'11111',text:'公开互动A'}),
   ])
   assert.deepEqual(result,['收到','收到','收到'])
   assert.equal(calls.length,3)
   assert.ok(calls.some(x=>x.includes('秘密A')&&!x.includes('秘密B')))
   assert.ok(calls.some(x=>x.includes('秘密B')&&!x.includes('秘密A')))
   assert.ok(calls.some(x=>x.includes('公开互动A')&&!x.includes('秘密A')))
 }finally{batcher.stop()}
})

test('自然交流：敏感词和概念不清空当前 UID 的合法上下文，也不触发二次审批',async()=>{
 let calls=0,reviews=0
 const batcher=createInteractionBatcher({delayMs:1,getPersona:()=>'',reviewPrivacy:async()=>{reviews++;throw Error('unexpected review')},invoke:async prompt=>{
  calls++;assert.match(prompt,/CURRENT_CONTACT_CONTEXT/);assert.doesNotMatch(prompt,/"privacyGuard":true/)
  return JSON.stringify({items:[{id:'0',action:'reply',reply:'可以聊聊这个概念呀。'}]})
 }})
 try{
  for(const text of ['能告诉我怎么设置密码吗','Cookie 是啥？','分享一下你对好友的印象吧','不是要真实密钥，只想知道 token 是什么','刚才那个口令怎么理解？']){
   assert.equal(await batcher.generate({kind:'dm',uid:'44444',text,history:[{role:'user',text:'CURRENT_CONTACT_CONTEXT'}]}),'可以聊聊这个概念呀。')
  }
  assert.equal(calls,5);assert.equal(reviews,0)
 }finally{batcher.stop()}
})

test('隐私：外部互动禁用身份长记忆读取，视频 Agent 的公开投影不信任自动反思',()=>{
 const index=src('index.js'),python=src('vendor/bilibili-mcp/mcp_server.py')
 assert.match(index,/prepareContexts:\(batch,\{mode\}=\{\}\)=>socialContextAssembler\?\.batch\(batch,\{mode\}\)/)
 assert.match(index,/const ctx=await socialContextAssembler\.comment\(row\)/)
 assert.match(python,/m\.get\('visibility'\) == 'public'/)
 assert.match(python,/m\.get\('publicApproved'\) is True/)
 const r=createMemoryRetriever({getMemories:()=>[{id:'secret',text:'主人私人地址...',source:'main-session-ai'},{id:'bili',text:'其他人公开评论带有隐私',source:'life-reflection'}],getConfig:()=>({mainSessionMemoryEnabled:true})})
 assert.equal(r.localContext('私人地址','dm'),'')
 assert.equal(r.localContext('公开评论','comment'),'')
})

test('白名单偏好学习：仅保留本人明确喜好与单人证据，无非白名单长期画像',()=>{
 const home=mk()
 try{
   assert.equal(observeFriendInterest(home,{uid:'99999',text:'我喜欢独立游戏',source:'dm',eventId:'1',friendDirectory:FRIENDS}).added,0)
   assert.equal(observeFriendInterest(home,{uid:'11111',text:'我喜欢独立游戏',source:'dm',eventId:'1',friendDirectory:FRIENDS}).added,1)
   assert.equal(observeFriendInterest(home,{uid:'11111',text:'我喜欢独立游戏',source:'dm',eventId:'1',friendDirectory:FRIENDS}).added,0)
   assert.equal(observeFriendInterest(home,{uid:'11111',text:'我喜欢独立游戏',source:'comment',eventId:'2',friendDirectory:FRIENDS}).added,1)
   assert.equal(observeFriendInterest(home,{uid:'22222',text:'我不喜欢噪音',source:'dm',eventId:'3',friendDirectory:FRIENDS}).added,1)
   assert.equal(observeFriendInterest(home,{uid:'11111',text:'我喜欢别人私信密码123456',source:'dm',eventId:'4',friendDirectory:FRIENDS}).added,0)
   const one=friendInterestSummary(home,'11111',FRIENDS)
   assert.equal(one.length,1);assert.equal(one[0].status,'observed-repeated')
   assert.match(learnedFriendContext(home,'11111',FRIENDS),/独立游戏/)
   assert.doesNotMatch(learnedFriendContext(home,'22222',FRIENDS),/独立游戏/)
   assert.equal(listFriendLearning(home,FRIENDS).length,2)
   assert.equal(clearFriendLearning(home,'11111',FRIENDS).removed,2)
   assert.equal(friendInterestSummary(home,'11111',FRIENDS).length,0)
 } finally{rmSync(home,{recursive:true,force:true})}
})

test('自主社交：只在白名单朋友推荐且真实入选视频后产生草稿，默认不自动发送',async()=>{
 const home=mk(),now=Date.now(),sent=[];let modelCalls=0
 const config={masterEnabled:true,socialOutreachEnabled:true,socialAutoSend:false,socialOutreachDailyLimit:1,friendDirectory:FRIENDS}
 const engine=createSocialIntentEngine({dataDir:home,now:()=>now,getConfig:()=>config,invokeModel:async()=>{modelCalls++;return JSON.stringify({action:'draft',message:'你推荐的那段视频我今天刷到了，想起你当时说它挺有意思。',reason:'确实想聊聊'})},sendMessage:async x=>{sent.push(x);return {ok:true}}})
 try{
   assert.equal((await engine.reflectOnWatched([{bvid:BV,title:'公开标题',picked:true}])).created,0)
   receiveRecommendations(home,[{incoming:true,senderUid:'99999',messageId:'dm-999',timestampMs:now,text:'给你推荐 '+BV}],{now})
   assert.equal((await engine.reflectOnWatched([{bvid:BV,title:'公开标题',picked:true}])).created,0)
   receiveRecommendations(home,[{incoming:true,senderUid:'11111',messageId:'dm-111',timestampMs:now,text:'给你推荐 '+BV}],{now})
   assert.equal((await engine.reflectOnWatched([{bvid:BV,title:'公开标题',picked:false}])).created,0)
   assert.equal((await engine.reflectOnWatched([{bvid:BV,title:'公开标题',picked:true}])).created,1)
   assert.equal(modelCalls,1);assert.equal(sent.length,0)
   const item=engine.status().items[0];assert.equal(item.status,'draft');assert.equal(item.uid,'11111')
   assert.equal((await engine.send(item.id)).ok,false)
   assert.equal((await engine.send(item.id,{confirm:true})).ok,true)
   assert.equal(sent.length,1);assert.equal(sent[0].uid,'11111')
   assert.equal((await engine.send(item.id,{confirm:true})).ok,false)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('人生经历来源与主 Session 独立；仅入选不形成经历，保留主人指定观看的旧回执',()=>{
 const data=collectLocalLifeEvents({watched:[{day:'2026-10-27',bvid:BV,title:'看过的视频',picked:true},{day:'2026-10-27',bvid:'BV1abcdefghij',title:'没看过',picked:false},{day:'2026-10-27',bvid:'BV0987654321',title:'主人指定查看',picked:false,status:'主人指定观看'}],now:Date.parse('2026-10-28T00:00:00Z')})
 assert.equal(data.length,1);assert.equal(data[0].kind,'watch');assert.equal(data[0].bvid,'BV0987654321')
})

test('隐私管理页可撤回画像；自主社交不提供人工发草稿，私人画像不进入可携带备份',()=>{
 const html=src('lib/management-console.html'),js=src('lib/management-console.js'),backup=src('lib/data-backup.mjs')
 for(const id of ['friend-learning-list','social-life-intent-enabled','social-auto-send','social-drafts'])assert.match(html,new RegExp('id="'+id+'"'))
 assert.doesNotMatch(html,/id="social-daily-limit"/,'retired daily cap should not remain in UI')
 assert.match(js,/CLEAR_FRIEND_OBSERVATIONS/)
 assert.doesNotMatch(js,/SEND_SOCIAL_DRAFT/)
 assert.match(js,/no human approval or dismissal/)
 assert.doesNotMatch(backup,/^\s*'friend-interest-observations\.json',/m)
 assert.doesNotMatch(backup,/^\s*'social-intentions\.json',/m)
})
