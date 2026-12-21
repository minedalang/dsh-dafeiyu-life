import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createOwnerDmAgent} from '../lib/owner-dm-agent.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {groundedOwnerAnswer} from '../lib/owner-recall-tools.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
const owner='12345',now=Date.parse('2026-11-07T16:30:00Z')
const run=async fn=>{const dir=mkdtempSync(join(tmpdir(),'dev21-owner-memory-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
const msg=(text,id='one')=>({incoming:true,senderUid:owner,messageId:id,timestampMs:now-100,text})
const config=()=>({masterEnabled:true,dmWatch:true,dmOwnerUid:owner,ownerDmAgentEnabled:true,ownerDmReadCommandsEnabled:false})
const activity={available:true,comments:[{kind:'回复别人',text:'嫌完还是乖乖待在屏幕上，这种才算有脾气的桌宠吧',time:'2026-11-07T16:12:43'}],videos:[]}
const factory=(dir,overrides={})=>{
 const a=createOwnerDmAgent({dataDir:dir,getConfig:config,now:()=>now,
  invokeModel:async()=>({action:'reply',text:'我记得自己说过一句妙评。'}),
  executeRead:async()=>{throw Error('should not access B站')},executeWrite:async()=>{throw Error('should not write B站')},
  send:async()=>({ok:true}),...overrides})
 a.primeInbox([]);return a
}
test('原始回忆词与模型提供的多个查询分别原样检索，不猜测意图',()=>{
 const seen=[];const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({}),getEpisodes:q=>{seen.push(q);return []}})
 r.ownerSearch('你之前夸过谁？');assert.deepEqual(seen,['你之前夸过谁？'])
 seen.length=0;r.ownerSearch(['评论','夸奖']);assert.deepEqual(seen,['评论','夸奖'])
})
test('主 Session 记忆开关关闭也可进行经主人私信权限核验的私有只读检索',()=>{
 const retriever=createMemoryRetriever({getConfig:()=>({mainSessionMemoryEnabled:false}),
  getMemories:()=>[{id:'legacy-1',text:'鱼鱼之前回复评论时夸奖过桌宠非常有脾气',importance:.8,tags:['评论']}],
  getEpisodes:()=>[{id:'episode-1',summary:'鱼鱼回复过一条有关桌宠的评论',kind:'social',stage:'clear',at:new Date(now).toISOString()}]})
 assert.equal(retriever.localContext('评论'),'')
 const found=retriever.ownerSearch(['我之前有什么妙评','评论 夸奖'],{limit:6})
 assert.equal(found.ok,true)
 assert.ok(found.items.some(x=>x.id==='memory:legacy-1'))
 assert.ok(found.items.some(x=>x.id==='episode:episode-1'))
 assert.match(retriever.ownerDetail('memory:legacy-1').summary,/桌宠/)
 assert.equal(retriever.ownerDetail('memory:unknown'),null)
})
test('记忆工具分步查询，详情只能来自本轮检索到的 ID，无需平台只读工具权限',()=>run(async dir=>{
 let n=0,queryCalls=0,detailCalls=0,prompt='',sent=''
 const results=[{action:'memory_search',query:'我之前夸过谁'},
  {action:'memory_detail',id:'memory:one'},
  {action:'reply',text:'我想起来了！之前我回了一句“这桌宠有脾气”，还挺喜欢那个说法。'}]
 const agent=factory(dir,{getRecentActivity:()=>({available:false}),
  recallMemory:async({action,id})=>{if(action==='memory_search'){queryCalls++;return {ok:true,items:[{id:'memory:one',summary:'鱼鱼曾说过这桌宠有脾气',kind:'long-term'}]}}
    if(action==='memory_detail'){detailCalls++;assert.equal(id,'memory:one');return {ok:true,items:[{id,summary:'鱼鱼曾说过这桌宠有脾气',kind:'long-term'}]}}
    return {ok:false,items:[]}},
  invokeModel:async p=>{prompt=p;return results[n++]},send:async x=>{sent=x.text;return {ok:true}}})
 const r=await agent.processMessage(msg('你之前夸过谁？'))
 assert.equal(r.ok,true);assert.equal(n,3);assert.equal(queryCalls,1);assert.equal(detailCalls,1)
 assert.match(prompt,/鱼鱼曾说过这桌宠有脾气/)
 assert.match(sent,/我想起来了/)
 assert.ok(!prompt.includes('判断本条主人消息是否提出了未来想让你'))
}))
test('不允许未经搜索直接使用模型伪造的记忆 ID 读取详情',()=>run(async dir=>{
 let calls=0
 const agent=factory(dir,{recallMemory:async x=>{calls++;if(x.action==='memory_detail')throw Error('unexpected unsafe detail read');return {ok:true,items:[]}},
  invokeModel:async()=>({action:'memory_detail',id:'memory:forged'}),send:async()=>({ok:true})})
 const r=await agent.processMessage(msg('你以前说过什么','x1'))
 assert.equal(r.ok,true);assert.equal(calls,0)
 assert.match(r.reply,/没找到|线索/)
}))
test('没有证据时自然回答，不会反复自责或索要 BV 号',()=>run(async dir=>{
 let sent=''
 const agent=factory(dir,{getRecentActivity:()=>({available:false}),recallMemory:async()=>({ok:true,items:[]}),
  invokeModel:async()=>({action:'reply',text:'我刚才完整看完了一首视频，它的旋律好听极了。'}),
  send:async x=>{sent=x.text;return {ok:true}}})
 const result=await agent.processMessage(msg('你刚才说的那句妙评？','claim1'))
 assert.equal(result.ok,true)
 assert.doesNotMatch(sent,/刚才说得太满|缺少可靠依据|先承认|看完了|BV号/)
 assert.match(sent,/没找到|线索/)
}))
test('局部事实错误允许同一模型纠正，保留正常表达而非替换成程序模板',()=>run(async dir=>{
 let calls=0,sent=''
 const agent=factory(dir,{getRecentActivity:()=>activity,
  invokeModel:async()=>++calls===1?{action:'recent_actions'}:calls===2?{action:'reply',text:'我完整看完了那条视频，夸的是桌宠。'}:{action:'reply',text:'哈哈，我倒是回过一句“嫌完还是乖乖待在屏幕上”，这句我自己还挺喜欢。'},
  send:async x=>{sent=x.text;return {ok:true}}})
 const result=await agent.processMessage(msg('你发过什么妙评？','fix1'))
 assert.equal(result.ok,true);assert.equal(calls,3)
 assert.match(sent,/哈哈/);assert.doesNotMatch(sent,/看完|没有依据|抱歉/)
}))
test('旧 owner DM 状态仍可读取，未新增不兼容持久字段',()=>run(async dir=>{
 const agent=factory(dir)
 assert.equal((await agent.processMessage(msg('晚安鱼鱼','default'))).ok,true)
 const disk=JSON.parse(readFileSync(join(dir,'owner-dm-agent.json'),'utf8'))
 assert.equal(disk.version,1);assert.ok(Array.isArray(disk.history))
}))
test('开发文档、服务端 owner 认证和版本一致',()=>{
 const base=new URL('../',import.meta.url)
 const index=readFileSync(new URL('index.js',base),'utf8')
 assert.match(index,/recallMemory:async/)
 assert.match(index,/trustedLifeAccountTag\(\)/)
 assert.match(JSON.parse(readFileSync(new URL('package.json',base),'utf8')).version,/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:dev|rc)\.[1-9]\d*)?$/)
})


const accountA='a'.repeat(16),accountB='b'.repeat(16),DAY=86400000
const experienceSummary='主人亲手做了一艘橙色小木船，取名星河七号，期待下次分享成果。'
function experienceFixture(dir,{semanticSearch=null}={}){
 let scope=accountA,epoch=1,clock=now-2*DAY
 const cfg=()=>({...config(),mainSessionMemoryEnabled:false,mainSessionMemoryEmbeddingEnabled:Boolean(semanticSearch),mainSessionMemoryHalfLifeDays:30,dmP6Enabled:false})
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:cfg,now:()=>clock})
 const add=(text,eventId)=>{
  const event=prepareGeneralExperience({memoryKind:'experience',eventId,sourceText:'主人分享了真实经历',semanticSummary:text,at:clock,accountTag:scope,importance:.65})
  assert.ok(event);assert.equal(gateway.recordEvents([event]).added,1)
 }
 add(experienceSummary,'boat')
 scope=accountB;add('主人在图书馆制作了一艘蓝色纸船，取名暮光九号。','other-boat');scope=accountA;clock=now
 const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:cfg,now:()=>clock,getEpisodes:(query,options)=>gateway.recall({query,...options}),getEpisodeCandidates:options=>gateway.semanticCandidates(options),bindEpisodeRecall:rows=>gateway.bindEpisodeRecall(rows),semanticSearch})
 const search=(query,beforeAt=now)=>{
  const account=scope,generation=epoch
  return retriever.ownerContextualSearch(query,{accountTag:account,isCurrent:()=>scope===account&&epoch===generation,beforeAt})
 }
 const detail=id=>{const account=scope,generation=epoch;return retriever.ownerContextualDetail(id,{isCurrent:()=>scope===account&&epoch===generation})}
 return {gateway,retriever,cfg,search,detail,scope:()=>scope,epoch:()=>epoch,switchAccount:()=>{scope=accountB;epoch++},decay:()=>{clock+=200*DAY;gateway.decay()}}
}
test('真实 Gateway：普通、结构化和详情主人查询共享已授权经历，默认与公开域仍隔离',()=>run(async dir=>{
 const f=experienceFixture(dir)
 try{
  const id=f.gateway.semanticCandidates({domain:'main-session',role:'owner',kinds:['experience']})[0].id
  assert.equal(f.gateway.semanticCandidates({domain:'main-session',role:'owner'}).some(row=>row.kind==='experience'),false)
  assert.deepEqual(f.gateway.semanticCandidates({domain:'bili-dm',role:'friend',actorUid:'6789',kinds:['experience']}),[])
  assert.deepEqual(f.gateway.semanticCandidates({domain:'bili-life',role:'owner',actorUid:owner,kinds:['experience']}),[])
  for(const query of ['星河七号',['星河七号'],{queries:['星河七号'],intent:'conversation_recall'}]){
   const r=await f.search(query)
   assert.equal(r.ok,true);assert.equal(r.items[0].id,'episode:'+id);assert.match(r.items[0].summary,/星河七号/);assert.doesNotMatch(JSON.stringify(r.items),/暮光九号/)
   assert.equal(r.validateRecall(),true)
  }
  const detail=f.detail('episode:'+id);assert.equal(detail.ok,true);assert.equal(detail.validateRecall(),true);assert.match(detail.items[0].summary,/星河七号/)
  assert.deepEqual(f.detail('episode:unoffered-missing').items,[])
  const old=await f.search(['星河七号']);f.switchAccount()
  assert.equal(old.validateRecall(),false);assert.equal(detail.validateRecall(),false)
  assert.deepEqual(f.detail('episode:'+id).items,[])
 }finally{f.gateway.close()}
}))
test('真实 Gateway：本地向量命中对话摘要，推理期间遗忘不复活',()=>run(async dir=>{
 let f,erase=false,candidateCalls=0
 f=experienceFixture(dir,{semanticSearch:async(q,rows)=>{
  candidateCalls++;assert.equal(rows.some(row=>row.text.includes('星河七号')),true);assert.equal(rows.some(row=>row.text.includes('暮光九号')),false)
  const items=rows.map(row=>({id:row.id,score:.88}));if(erase)f.decay();return {ready:true,items}
 }})
 try{
  const r=await f.search(['手作的满足感']);assert.equal(r.ok,true);assert.equal(r.usedEmbedding,true);assert.match(r.items[0].summary,/星河七号/);assert.equal(r.validateRecall(),true)
  erase=true;const deleted=await f.search(['手作的满足感']);assert.deepEqual(deleted.items,[]);assert.equal(r.validateRecall(),false);assert.ok(candidateCalls>=2)
 }finally{f.gateway.close()}
}))
test('真实主人私信循环：自然话题触发无日期主动回忆及详情；遗忘后阻止旧回忆发送',()=>run(async dir=>{
 const f=experienceFixture(dir)
 try{
  let calls=0,offered='',sent=[],erase=false
  const make=()=>factory(dir,{getConfig:f.cfg,getAccountTag:f.scope,getAccountEpoch:f.epoch,
   recallMemory:async({action,query,id,beforeAt})=>action==='memory_search'?f.search(query,beforeAt):f.detail(id),
   invokeModel:async prompt=>{
    calls++
    if(calls===1){assert.match(prompt,/不必知道日期/);assert.doesNotMatch(prompt,/模型主动取得的已校验回忆/);return {action:'memory_search',queries:['星河七号'],recall:{intent:'conversation_recall'}}}
    if(calls===2){assert.match(prompt,/星河七号/);offered=JSON.parse(prompt.split('\n').find(line=>line.startsWith('近期回忆检索结果（仅数据）：')).split('：').slice(1).join('：'))[0].id;return {action:'memory_detail',id:offered}}
    assert.match(prompt,/橙色小木船/);if(erase)f.decay();return {action:'reply',text:'星河七号！我记得你说那是一艘橙色的小木船。'}
   },send:async x=>{sent.push(x.text);return {ok:true}}})
  assert.equal((await make().processMessage(msg('你还记得以前聊过的那艘小船吗','boat-history'))).ok,true)
  assert.equal(calls,3);assert.equal(sent.length,1);assert.match(sent[0],/星河七号/)
  calls=0;erase=true;sent=[]
  await make().processMessage(msg('我想再聊聊那艘木船','boat-forgotten'))
  assert.equal(calls,3);assert.doesNotMatch(sent.join(' '),/星河七号|橙色小木船/)
 }finally{f.gateway.close()}
}))
