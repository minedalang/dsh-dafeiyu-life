import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'

const DAY=86400000
const ACCOUNT='a'.repeat(16)
const BV='BV1234567890'
const T0=Date.parse('2026-10-29T12:00:00Z')
const config=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:30,mainSessionMemoryThreshold:.35})
const temp=()=>mkdtempSync(join(tmpdir(),'dafeiyu-stranger-nextday-'))
const comment=(uid,rpid,text,at)=>({kind:'social',accountTag:ACCOUNT,key:`social:${uid}:${BV}:${rpid}`,actorUid:uid,bvid:BV,text,at})
function system(dir,clock){
 const gate=createLifeMemoryGateway({dataDir:dir,getConfig:config,getAccountTag:()=>ACCOUNT,now:()=>clock.value})
 const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:config,getEpisodes:(query,opts)=>gate.recall({query,...opts})})
 return {gate,retriever}
}

test('陌生人第二天回来：仅凭平台 UID 找到仍清晰的昨天互动；不靠相同关键词',()=>{
 const dir=temp(),clock={value:T0}
 try{
  const {gate,retriever}=system(dir,clock)
  gate.recordEvents([comment('101','1001','我叫小鱼干，明天会记得我吗？',T0)])
  clock.value+=DAY
  gate.recordEvents([comment('101','1002','鱼鱼，我又来了！',clock.value)])
  const query='鱼鱼，我又来了！',excludeEventKey=`social:101:${BV}:1002`
  const context=retriever.socialContext(query,{role:'stranger',actorUid:'101',excludeEventKey})
  assert.match(context,/小鱼干/)
  assert.match(context,/与当前交流对象的公开经历/)
  assert.doesNotMatch(context,/我又来了/,'当前消息不能伪装成回忆')
  assert.equal(gate.recall({query,domain:'bili-life',role:'stranger',actorUid:'101',excludeEventKey}).length,1)
  assert.equal(retriever.socialContext(query,{role:'stranger',actorUid:'202',excludeEventKey}),'')
  assert.equal(retriever.socialContext(query,{role:'stranger',actorUid:'小鱼干'}),'')
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('第一次见面的陌生人：当前这条消息不能被当成过去经历',()=>{
 const dir=temp(),clock={value:T0}
 try{
  const {gate,retriever}=system(dir,clock)
  gate.recordEvents([comment('101','1001','你好鱼鱼，第一次见面',T0)])
  assert.equal(retriever.socialContext('你好',{role:'stranger',actorUid:'101',excludeEventKey:`social:101:${BV}:1001`}), '')
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('无查询不主动交付其他人的公开经历，身份无效拒绝',()=>{
 const dir=temp(),clock={value:T0}
 try{
  const {gate}=system(dir,clock)
  gate.recordEvents([comment('101','1001','我们的猫咪秘密暗号是小灯笼',T0),comment('202','1002','我们聊的是红烧鱼',T0)])
  for(const role of ['stranger','friend','owner']){
   const first=gate.recall({query:'',domain:'bili-life',role,actorUid:'101'})
   assert.equal(first.length,1)
   assert.match(first[0].summary,/小灯笼/)
   assert.doesNotMatch(first[0].summary,/红烧鱼/)
  }
  assert.deepEqual(gate.recall({query:'',domain:'bili-life',role:'stranger',actorUid:''}),[])
  assert.deepEqual(gate.recall({query:'',domain:'bili-life',role:'stranger',actorUid:'101 OR 1=1'}),[])
  assert.deepEqual(gate.recall({query:'',domain:'bili-life',role:'unverified',actorUid:'101'}),[])
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('只有真实发送回执才能追加我说过的话；重复通知不重复归档',()=>{
 const dir=temp(),clock={value:T0}
 try{
  const {gate}=system(dir,clock)
  gate.recordEvents([comment('101','1001','明天你还记得我吗',T0)])
  assert.equal(gate.recordSocialReply({actorUid:'202',bvid:BV,incomingRpid:'1001',text:'冒充回复'}).ok,false)
  const initial=gate.recall({query:'',domain:'bili-life',role:'stranger',actorUid:'101'})
  assert.doesNotMatch(initial[0].summary,/我当时回复/)
  assert.equal(gate.recordSocialReply({actorUid:'101',bvid:BV,incomingRpid:'1001',text:'鱼鱼会努力记住你的'}).ok,true)
  const updated=gate.recall({query:'',domain:'bili-life',role:'stranger',actorUid:'101'})
  assert.match(updated[0].summary,/我当时回复“鱼鱼会努力记住你的”/)
  assert.equal(gate.recordSocialReply({actorUid:'101',bvid:BV,incomingRpid:'1001',text:'重复'}).duplicate,true)
  const archives=readFileSync(join(dir,'life-memory','archive','2026-10.jsonl'),'utf8').trim().split('\n')
  assert.equal(archives.length,2,'原始来信与实际发送回复各一条永久事实记录')
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('自然遗忘后不能靠同 UID、相似文字或新回复从永久档案找回',()=>{
 const dir=temp(),clock={value:T0}
 try{
  const {gate,retriever}=system(dir,clock)
  gate.recordEvents([comment('101','1001','我是小鱼干，记得我的专属暗号吧',T0)])
  clock.value+=48*DAY
  assert.equal(gate.recall({query:'鱼鱼我又来了',domain:'bili-life',role:'stranger',actorUid:'101'}).length,0)
  assert.equal(gate.recordSocialReply({actorUid:'101',bvid:BV,incomingRpid:'1001',text:'我记得秘密暗号'}).ok,false)
  assert.equal(retriever.socialContext('专属暗号',{role:'stranger',actorUid:'101'}),'')
  const after=JSON.parse(readFileSync(gate.file,'utf8')).episodes[0]
  assert.equal(after.actorUid,undefined)
  assert.doesNotMatch(JSON.stringify(after),/小鱼干|专属暗号/)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('真实社交记忆经过 ContextAssembler 注入评论且有 UID 权限隔离',()=>{
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const ctx=readFileSync(new URL('../lib/social-context-assembler.mjs',import.meta.url),'utf8')
 assert.match(src,/prepareContexts:\(batch,\{mode\}=\{\}\)=>socialContextAssembler\?\.batch\(batch,\{mode\}\)/)
 assert.match(ctx,/memoryRetriever\?\.socialContext\(search/)
 assert.match(ctx,/policy\.canViewIdentity/)
 assert.match(src,/recordReply:async/)
})

test('跨联系人公开回忆：主人历史留言及确认回复可进入好友私信和陌生人评论；实际私密、旧账号及无归属记录不可见',async()=>{
 const {preparePrivateLifeEvent}=await import('../lib/life-private-policy.mjs')
 const {createSocialContextAssembler}=await import('../lib/social-context-assembler.mjs')
 const dir=temp(),clock={value:T0};let active=ACCOUNT,observed=[]
 const gate=createLifeMemoryGateway({dataDir:dir,getConfig:config,getAccountTag:()=>active,now:()=>clock.value})
 try{
  const publicEvent={...comment('101','1001','我们来聊星露谷的联机农场吧',T0),socialTier:'owner'}
  const ownerPrivate=preparePrivateLifeEvent({source:'owner-dm',role:'owner',uid:'101',eventId:'o',text:'上次那件事还记得吗',semanticSummary:'主人私下表达偏好独自布置紫藤农场，细节未核实。',at:T0,accountTag:ACCOUNT})
  const friendPrivate=preparePrivateLifeEvent({source:'friend-dm',role:'friend',uid:'303',eventId:'f',text:'上回的计划',semanticSummary:'好友私下讨论蜜桃农场的创作计划，细节未核实。',at:T0,accountTag:ACCOUNT})
  assert.ok(ownerPrivate&&friendPrivate)
  gate.recordEvents([publicEvent,ownerPrivate,friendPrivate,{...comment('404','1002','旧账号的银月农场',T0),accountTag:'b'.repeat(16)},{...comment('505','1003','无归属的晨雾农场',T0),accountTag:undefined},comment('606','1004','聊聊花园农场',T0)])
  assert.equal(gate.recordSocialReply({actorUid:'101',bvid:BV,incomingRpid:'1001',text:'我也喜欢联机农场！'}).ok,true)
  assert.equal(gate.recordSocialDecline({actorUid:'606',bvid:BV,incomingRpid:'1004'}).ok,true)
  const options={domain:'bili-life',role:'friend',actorUid:'202'}
  const cross=gate.recall({...options,query:'联机农场'})
  assert.ok(cross.some(x=>/另一位观众（当时的主人）.*联机农场.*我当时回复/.test(x.summary)))
  assert.ok(!cross.some(x=>/紫藤|蜜桃|银月|晨雾/.test(x.summary)))
  assert.doesNotMatch(gate.semanticCandidates({...options}).map(x=>x.summary).join('\n'),/紫藤|蜜桃|银月|晨雾|自主决定不回复/)
  assert.ok(!gate.recall({...options,query:'',kinds:['social']}).length)
  assert.ok(!gate.recall({...options,query:'!'}).length)
  assert.match(gate.recall({...options,actorUid:'101',role:'owner',query:'联机农场'})[0].summary,/当前交流对象/)
  // Run the same assembler used by production for both social channels, with
  // a semantic selector fixture instead of a real model or platform write.
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({...config(),mainSessionMemoryEmbeddingEnabled:true}),getEpisodes:(query,opts)=>gate.recall({query,...opts}),getEpisodeCandidates:opts=>gate.semanticCandidates(opts),bindEpisodeRecall:rows=>gate.bindEpisodeRecall(rows),semanticSearch:async(q,rows)=>{observed=rows;return {ready:true,items:rows.filter(x=>x.text.includes('联机农场')).map(x=>({id:x.id,score:.95}))}}})
  const policy={actor:uid=>({role:uid==='202'?'friend':'stranger'}),memoryScope:()=> 'public',canViewIdentity:()=>false,canViewRelationship:()=>false}
  const assembler=createSocialContextAssembler({policy,memoryRetriever:retriever,getAccountTag:()=>active})
  for(const input of [{kind:'dm',uid:'202'},{kind:'comment',uid:'707'}]){
   const ctx=await assembler.message({...input,text:'昨天你是不是和主人聊过游戏里的农场？',recallQueries:['联机农场']},{mode:'compact',requested:['memory']})
   assert.equal(ctx.ok,true);assert.equal(ctx.validateRecall(),true);assert.match(ctx.memoryContext,/当时的主人.*联机农场/);assert.doesNotMatch(ctx.memoryContext,/紫藤|蜜桃|银月|晨雾/)
   assert.doesNotMatch(observed.map(x=>x.text).join('\n'),/紫藤|蜜桃|银月|晨雾/)
  }
  const ids=gate.semanticCandidates({...options}).map(x=>x.id)
  active='b'.repeat(16)
  assert.deepEqual(gate.semanticCandidates({...options,ids}),[])
  active=ACCOUNT;clock.value+=300*DAY
  assert.deepEqual(gate.semanticCandidates({...options,ids}),[])
  assert.equal(retriever.socialContext('联机农场',{role:'friend',actorUid:'202'}),'')
 }finally{gate.close();rmSync(dir,{recursive:true,force:true})}
})

test('跨联系人语义召回期间真实遗忘，不返回推理前的旧词法回退',async()=>{
 const dir=temp(),clock={value:T0};const {gate}=system(dir,clock)
 try{
  gate.recordEvents([{...comment('101','1001','一起聊过独立游戏星光农场',T0),socialTier:'owner'}])
  const options={role:'friend',actorUid:'202'}
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({...config(),mainSessionMemoryEmbeddingEnabled:true}),getEpisodes:(query,opts)=>gate.recall({query,...opts}),getEpisodeCandidates:opts=>gate.semanticCandidates(opts),semanticSearch:async(q,rows)=>{clock.value+=300*DAY;return {ready:true,items:rows.map(x=>({id:x.id,score:.95}))}}})
  assert.match(retriever.socialContext('星光农场',options),/星光农场/)
  assert.equal(await retriever.socialContextAsync('星光农场',options),'')
 }finally{gate.close();rmSync(dir,{recursive:true,force:true})}
})
